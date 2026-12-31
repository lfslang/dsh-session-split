// session-split 控制器：依赖注入式状态容器、会话引用、左栏联动、多标签互斥。
// 规则来源：docs/specs/2026-12-16-session-split-design.md §4.3/§4.5/§4.6 与 .workflow/task-2-brief.md。
// 全部状态修改经由 core.mjs 纯函数完成，本文件只负责副作用（存储/引用/宿主会话/互斥/槽位通知）。

import * as core from './core.mjs'

export const TABS_WATCH_MS = 2000
export const NOTICE_TTL_MS = 8000
export const PERSIST_MIN_INTERVAL = 80

export function createStore(initial) {
  let snapshot = initial
  const listeners = new Set()
  return {
    getSnapshot() {
      return snapshot
    },
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {}
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    set(next) {
      if (Object.is(next, snapshot)) return
      snapshot = next
      for (const fn of [...listeners]) {
        try {
          fn(snapshot)
        } catch {
          // 单个订阅者异常不影响其它订阅者
        }
      }
    },
  }
}

function mapsEqual(a, b) {
  if (a === b) return true
  if (!(a instanceof Map) || !(b instanceof Map)) return false
  if (a.size !== b.size) return false
  for (const [k, v] of a) {
    if (!b.has(k) || b.get(k) !== v) return false
  }
  return true
}

// 主视图候选：宿主 replaceMain 先 retain 新会话、再 release 旧会话，间隙内新旧主会话
// 同时 retainedBy.mainView > 0。保持 Object.values(byId) 顺序（列表顺序）。
function mainCandidates(list) {
  const byId = list?.byId ?? {}
  const candidates = []
  for (const s of Object.values(byId)) {
    if ((s?.retainedBy?.mainView ?? 0) > 0) candidates.push(s.id)
  }
  return candidates
}

// preferred 顺序优先命中候选中的 id（忽略 null/undefined）；都不在则返回第一个候选或 null。
function findMainId(list, preferred = []) {
  const candidates = mainCandidates(list)
  if (candidates.length === 0) return null
  for (const id of preferred) {
    if (id === null || id === undefined) continue
    if (candidates.includes(id)) return id
  }
  return candidates[0]
}

export function createController(deps) {
  const {
    storage,
    isNarrow,
    sessions,
    uiWorkspace,
    workspaces,
    tabs,
    onSlotChange,
  } = deps

  function safeGetItem(key) {
    try {
      return storage?.getItem?.(key) ?? null
    } catch {
      return null
    }
  }

  function writeStorageNow() {
    persistedOnce = true
    lastPersistAt = Date.now()
    try {
      storage?.setItem?.(core.STORAGE_KEY, core.serializeState(state))
    } catch {
      // 存储失败不影响内存状态
    }
  }

  function persist() {
    const now = Date.now()
    if (!persistedOnce || now - lastPersistAt >= PERSIST_MIN_INTERVAL) {
      if (persistTimer !== null) {
        clearTimeout(persistTimer)
        persistTimer = null
      }
      writeStorageNow()
      return
    }
    if (persistTimer !== null) return
    const delay = PERSIST_MIN_INTERVAL - (now - lastPersistAt)
    persistTimer = setTimeout(() => {
      persistTimer = null
      writeStorageNow()
    }, delay)
    if (persistTimer && typeof persistTimer.unref === 'function') persistTimer.unref()
  }

  function flushPersist() {
    if (persistTimer === null) return
    clearTimeout(persistTimer)
    persistTimer = null
    writeStorageNow()
  }

  // 初始化状态（仅按窄屏默认值兜底；用户已保存的偏好不被覆盖）
  let state = core.parseState(safeGetItem(core.STORAGE_KEY), { narrow: isNarrow() })
  const refs = new Map()
  let notice = ''
  let noticeTimer = null
  let lastMainId = null
  let internalMainId = null
  // 聚焦模式：只保留聚焦格会话的引用，其余窗格会话 release（触发 DSH 会话历史 teardown，降低渲染进程内存）
  let focusedCell = null
  // 后台标签释放：hidden ≥60s 时只保留 keep 集合（激活格 + running/pending）会话引用；null=未启用
  let backgroundKeep = null
  // 原生单会话模式（非持久化）：聚焦或单窗格时临时卸载分屏主槽位，改显示宿主原生单会话界面
  const nativeStore = createStore({ active: false, reason: null, sid: null })
  let singleNativeDismissed = false
  let syncing = false
  let syncAgain = false
  let wasReady = false
  let disposed = false
  let started = false
  let persistedOnce = false
  let lastPersistAt = 0
  let persistTimer = null
  let watchTimer = null
  const unsubs = []
  const timers = new Set()

  const store = createStore({ ...state, refs: new Map(), notice })
  let publishedState = state
  let publishedRefs = new Map()
  let publishedNotice = notice
  let noticeSeq = 0
  let publishedNoticeSeq = 0
  function setNotice(text) {
    notice = text
    if (text !== '') noticeSeq += 1
  }

  function clearNoticeTimer() {
    if (noticeTimer === null) return
    clearTimeout(noticeTimer)
    timers.delete(noticeTimer)
    noticeTimer = null
  }

  function syncNoticeTimer() {
    clearNoticeTimer()
    if (disposed || notice === '') return
    if (typeof setTimeout !== 'function') return
    const timer = setTimeout(() => {
      timers.delete(timer)
      if (noticeTimer === timer) noticeTimer = null
      if (disposed || notice === '') return
      setNotice('')
      commit()
    }, NOTICE_TTL_MS)
    if (timer && typeof timer.unref === 'function') timer.unref()
    noticeTimer = timer
    timers.add(timer)
  }

  function syncNativeStore(active, reason, sid) {
    const cur = nativeStore.getSnapshot()
    if (cur.active === active && cur.reason === reason && cur.sid === sid) return
    nativeStore.set({ active, reason, sid })
  }

  // 进入原生单会话：reason='focus'（聚焦入口）或 'single'（只剩一格自动）
  function enterNative(reason, sid) {
    if (disposed || !state.enabled) return false
    if (typeof sid !== 'string' || sid === '') return false
    const kind = reason === 'focus' ? 'focus' : 'single'
    syncNativeStore(true, kind, sid)
    // 仅当宿主主会话不是目标会话时才切（避免重复 openSession）
    try { if (uiMainId() !== sid) uiWorkspace?.openSession?.(sid) } catch {}
    return true
  }

  function exitNative() {
    if (disposed) return
    const cur = nativeStore.getSnapshot()
    if (!cur.active) return
    // 退出后若仍只剩一格，先不立即自动回原生（等布局变化再重新触发）
    singleNativeDismissed = core.cellCount({ columns: state.columns }) <= 1
    syncNativeStore(false, null, null)
  }

  // 单窗格自动进入原生单会话（Eco 无关）：任意时刻只要只剩一格且该格有会话、且未被用户退出抑制，
  // 就进入宿主原生单会话页面（启动恢复单格、选入会话、关闭到一格、排除退出后立即重入）。
  // 从「关闭分屏」显式启用时由 enable() 置 singleNativeDismissed，先停在分屏界面，布局变多格后重新布防。
  function evaluateNativeSingle() {
    if (disposed) return
    if (!state.enabled) {
      singleNativeDismissed = false
      if (nativeStore.getSnapshot().active) syncNativeStore(false, null, null)
      return
    }
    const count = core.cellCount({ columns: state.columns })
    if (count > 1) {
      singleNativeDismissed = false
      return
    }
    if (count === 1 && !nativeStore.getSnapshot().active && !singleNativeDismissed) {
      const cell = core.allCells(state)[0]
      if (cell && cell.id) enterNative('single', cell.id)
    }
  }

  function commit() {
    evaluateNativeSingle()
    const changed = state !== publishedState
      || notice !== publishedNotice
      || noticeSeq !== publishedNoticeSeq
      || !mapsEqual(publishedRefs, refs)
    if (!changed) return
    const noticeChanged = notice !== publishedNotice || noticeSeq !== publishedNoticeSeq
    publishedState = state
    publishedNotice = notice
    publishedNoticeSeq = noticeSeq
    publishedRefs = new Map(refs)
    store.set({ ...state, refs: new Map(refs), notice })
    persist()
    if (noticeChanged) syncNoticeTimer()
  }

  function disableTabsIfNeeded() {
    const snap = tabs?.snapshot?.()
    if (snap && snap.enabled === true) {
      if (state.tabsSaved !== true) state = { ...state, tabsSaved: true }
      tabs.enable(false)
    }
  }

  function restoreTabsIfNeeded() {
    if (state.tabsSaved !== true) return false
    const snap = tabs?.snapshot?.()
    if (!snap) return false
    tabs.enable(true)
    state = { ...state, tabsSaved: false }
    restoreRetryCount = 0
    return true
  }

  let restoreTimer = null
  let restoreRetryCount = 0
  const RESTORE_RETRY_MAX = 15
  function scheduleRestoreRetry() {
    if (restoreTimer !== null || disposed) return
    if (typeof setTimeout !== 'function') return
    if (restoreRetryCount >= RESTORE_RETRY_MAX) return
    restoreRetryCount += 1
    const timer = setTimeout(() => {
      timers.delete(timer)
      if (restoreTimer === timer) restoreTimer = null
      if (disposed) return
      checkTabs()
    }, 2000)
    if (timer && typeof timer.unref === 'function') timer.unref()
    restoreTimer = timer
    timers.add(timer)
  }

  function checkTabs() {
    if (disposed) return
    if (!state.enabled) {
      if (restoreTabsIfNeeded()) {
        commit()
        flushPersist()
      } else if (state.tabsSaved === true) {
        scheduleRestoreRetry()
      }
      return
    }
    disableTabsIfNeeded()
    commit()
  }

  function releaseRef(id, ref) {
    refs.delete(id)
    try {
      ref?.release?.()
    } catch {
      // 释放失败不影响其余引用清理
    }
  }

  function releaseAllRefs() {
    for (const [id, ref] of [...refs.entries()]) {
      releaseRef(id, ref)
    }
  }

  // 同步重入合并守卫：宿主 sessions.retain/release 会同步触发 list 通知。
  // sync 内部调用 retain 时，重入的 sync 只置 syncAgain，由外层 do-while 合并执行，
  // 避免 refs.set 之前重入再次 retain（无限递归/引用泄漏）。
  function sync() {
    if (disposed) return
    if (syncing) {
      syncAgain = true
      return
    }
    syncing = true
    try {
      do {
        syncAgain = false
        syncOnce()
      } while (syncAgain && !disposed)
    } finally {
      syncing = false
    }
  }

  function syncOnce() {
    if (disposed) return
    const list = sessions.list.getSnapshot() ?? {}
    const wsSnap = workspaces?.list?.getSnapshot?.() ?? {}
    const byId = list.byId ?? {}
    // 预期的主视图会话（internalMainId）未出现在候选里 → 清掉陈旧标记
    const candidates = mainCandidates(list)
    if (internalMainId !== null && !candidates.includes(internalMainId)) {
      internalMainId = null
    }
    const currentId = findMainId(list, [internalMainId, lastMainId])
    const archived = new Set(wsSnap.archivedSessionIds ?? [])
    const ready = list.phase === 'ready'

    if (ready && state.enabled) {
      const pruned = core.pruneSessions(state, new Set(Object.keys(byId)), archived)
      if (pruned !== state) state = pruned
      if (!wasReady) {
        const ensured = core.ensureCurrentCell(state, currentId)
        if (ensured !== state) state = ensured
      }
    }
    wasReady = ready && state.enabled

    // 当前宿主会话变化：内部发起的变化用标记跳过，避免循环
    if (currentId === internalMainId) {
      internalMainId = null
      lastMainId = currentId
    } else if (currentId !== lastMainId) {
      if (state.enabled && ready && currentId) {
        const next = core.openSession(state, currentId)
        if (next !== state) state = next
      }
      // 停用期间不更新 lastMainId：enable() 时按当前宿主主会话重新入格
      if (state.enabled) lastMainId = currentId
    }

    // 聚焦格失效（关闭/删列等）时清除聚焦，避免误释放全部引用
    if (focusedCell) {
      const fc = state.columns[focusedCell.col]
      if (!(fc && Array.isArray(fc.sessions) && focusedCell.row >= 0 && focusedCell.row < fc.sessions.length)) {
        focusedCell = null
      }
    }
    // refs：仅在启用且列表就绪时保留格中存在的会话引用；
    // 节能模式开启时：聚焦模式只保留聚焦格会话；后台标签释放只保留 keep 集合（激活格 + running/pending）会话；
    // 节能模式关闭时：保留全部会话引用（不释放）
    if (state.enabled && ready) {
      const targetIds = new Set()
      const eco = state.ecoMode !== false
      const focus = eco ? focusedCell : null
      const bg = eco && !focus ? backgroundKeep : null
      for (const cell of core.allCells(state)) {
        if (focus && (cell.col !== focus.col || cell.row !== focus.row)) continue
        if (bg && !bg.has(cell.col + ':' + cell.row)) continue
        if (cell.id !== null && Object.prototype.hasOwnProperty.call(byId, cell.id)) {
          targetIds.add(cell.id)
        }
      }
      for (const id of targetIds) {
        if (refs.has(id)) continue
        try {
          const ref = sessions.retain(id, { source: core.SPLIT_SOURCE })
          refs.set(id, ref)
          if (ref?.ready && typeof ref.ready.catch === 'function') {
            ref.ready.catch((err) => {
              if (disposed || refs.get(id) !== ref) return
              setNotice(err?.message ? String(err.message) : '会话不可用')
              commit()
            })
          }
        } catch (err) {
          setNotice(err?.message ? String(err.message) : '会话不可用')
        }
      }
      for (const [id, ref] of [...refs.entries()]) {
        if (!targetIds.has(id)) releaseRef(id, ref)
      }
    }

    commit()
  }

  function uiMainId() {
    return findMainId(sessions.list.getSnapshot(), [internalMainId, lastMainId])
  }

  function doActivateCell(col, row) {
    if (disposed) return
    let openError = null
    const next = core.activateCell(state, col, row)
    if (next !== state) {
      state = next
      const id = state.columns?.[col]?.sessions?.[row] ?? null
      if (id !== null && uiMainId() !== id) {
        // 只设 internalMainId；lastMainId 保留旧值，供 replaceMain 重叠间隙消歧。
        internalMainId = id
        try {
          uiWorkspace?.openSession?.(id)
        } catch (err) {
          internalMainId = null
          openError = err
        }
      }
    }
    sync()
    if (openError) {
      setNotice(openError?.message ? String(openError.message) : '切换会话失败')
      commit()
    }
  }

  function doSetCellSession(col, row, id) {
    if (disposed) return
    let openError = null
    const next = core.setCellSession(state, col, row, id)
    if (next !== state) {
      state = next
      const active = core.activateCell(state, col, row)
      if (active !== state) state = active
      if (id !== null) {
        const cur = uiMainId()
        if (cur !== id) {
          // 只设 internalMainId；lastMainId 保留旧值，供 replaceMain 重叠间隙消歧。
          internalMainId = id
          try {
            uiWorkspace?.openSession?.(id)
          } catch (err) {
            internalMainId = null
            openError = err
          }
        }
      }
    }
    sync()
    if (openError) {
      setNotice(openError?.message ? String(openError.message) : '切换会话失败')
      commit()
    }
  }

  function withCoreChange(fn) {
    if (disposed) return
    const next = fn(state)
    if (next !== state) {
      state = next
      sync()
    }
  }

  function activateCell(col, row) {
    doActivateCell(col, row)
  }

  //「+」新建空白会话：交给宿主 startSession（当前/最近工作区，复用或新建空白会话并切主会话）；
  // 宿主主会话变化后由 syncOnce → openSession 自动落入当前激活格（即点击 + 的那个窗格）。
  function startNewSession() {
    if (disposed) return null
    if (!uiWorkspace || typeof uiWorkspace.startSession !== 'function') {
      setNotice('工作区服务不可用')
      commit()
      return null
    }
    try {
      uiWorkspace.startSession()
    } catch (error) {
      setNotice('新建会话失败')
      commit()
    }
    return null
  }

  function setCellSession(col, row, id) {
    doSetCellSession(col, row, id)
  }

  async function createSessionInWorkspace(col, row, workspaceId) {
    if (disposed || !workspaceId) return null
    if (!uiWorkspace || typeof uiWorkspace.connectWorkspace !== 'function') {
      setNotice('工作区服务不可用')
      commit()
      return null
    }
    const targetCol = Number.isInteger(col) && col >= 0 && col < state.columns.length &&
      Number.isInteger(row) && row >= 0 && row < state.columns[col].sessions.length
      ? state.columns[col]
      : null
    try {
      const id = await uiWorkspace.connectWorkspace(workspaceId)
      if (disposed) return null
      if (id === null || id === undefined) return null
      const targetStill = targetCol !== null && state.columns[col] === targetCol &&
        Number.isInteger(row) && row >= 0 && row < targetCol.sessions.length
      if (targetStill) {
        doSetCellSession(col, row, id)
        return id
      }
      // 布局在 await 期间变化：优先放入空格，没有空格则放入当前激活格，避免静默丢失或覆盖
      let placed = false
      for (let ci = 0; ci < state.columns.length && !placed; ci++) {
        const colObj = state.columns[ci]
        const sessions = colObj && Array.isArray(colObj.sessions) ? colObj.sessions : []
        for (let ri = 0; ri < sessions.length; ri++) {
          if (sessions[ri] == null) {
            doSetCellSession(ci, ri, id)
            placed = true
            break
          }
        }
      }
      if (!placed) {
        const activeCol = state.active && Number.isInteger(state.active.col) ? state.active.col : 0
        const activeRow = state.active && Number.isInteger(state.active.row) ? state.active.row : 0
        const colObj = state.columns[activeCol]
        const rowSafe = colObj && Array.isArray(colObj.sessions) && activeRow >= 0 && activeRow < colObj.sessions.length ? activeRow : 0
        if (colObj) doSetCellSession(activeCol, rowSafe, id)
        else doSetCellSession(0, 0, id)
      }
      setNotice('窗格布局已变化，新会话已放入可用窗格')
      commit()
      return id
    } catch (err) {
      if (disposed) return null
      setNotice(err?.message ? String(err.message) : '新建会话失败')
      commit()
      return null
    }
  }

  async function renameSession(sessionId, title) {
    if (disposed) return false
    if (typeof sessionId !== 'string' || sessionId.length === 0) return false
    const clean = typeof title === 'string' ? title.trim() : ''
    if (!clean) return false
    try {
      if (!sessions || typeof sessions.using !== 'function') {
        setNotice('会话服务不可用')
        commit()
        return false
      }
      const result = await sessions.using(
        sessionId,
        { source: core.SPLIT_SOURCE },
        reference => reference.binding.session.rename(clean),
      )
      if (!result || result.ok !== true) {
        if (disposed) return false
        setNotice(result && result.error && result.error.message ? String(result.error.message) : '重命名失败')
        commit()
        return false
      }
      return true
    } catch (err) {
      if (disposed) return false
      setNotice(err?.message ? String(err.message) : '重命名失败')
      commit()
      return false
    }
  }

  function addVertical(fraction) {
    withCoreChange(s => core.addVertical(s, fraction))
  }

  function moveVertical(index, fraction) {
    withCoreChange(s => core.moveVertical(s, index, fraction))
  }

  // 整组替换竖线比例：用于多列合并重分配动画收尾（N 列兼容）。
  function setVertical(vertical) {
    withCoreChange(s => core.setVertical(s, vertical))
  }

  // 合并关闭窗格后，若宿主主会话已不在任何格中（被关闭列/行正是宿主当前会话），
  // 把宿主主会话切到仍可见的会话，避免浏览器标题/侧栏高亮停留在已关闭会话，
  // 也避免随后从左侧列表点该会话时因“主会话未变化”而无法重新显示。
  function syncHostMainToVisibleSession() {
    if (disposed) return null
    const currentId = uiMainId()
    if (currentId === null) return null
    if (core.allCells(state).some(c => c.id === currentId)) return null
    let target = state.columns?.[state.active?.col]?.sessions?.[state.active?.row] ?? null
    if (target === null) {
      const cell = core.allCells(state).find(c => c.id !== null)
      target = cell ? cell.id : null
    }
    if (target === null || target === currentId) return null
    internalMainId = target
    try {
      uiWorkspace?.openSession?.(target)
      return null
    } catch (err) {
      internalMainId = null
      return err
    }
  }

  function removeVertical(index, keepSide) {
    if (disposed) return
    const next = core.removeVertical(state, index, keepSide)
    if (next === state) return
    const removed = new Set(core.allCells(state).map(c => c.id).filter(id => id !== null))
    state = next
    for (const cell of core.allCells(state)) {
      if (cell.id !== null) removed.delete(cell.id)
    }
    const prevNotice = notice
    const openError = syncHostMainToVisibleSession()
    sync()
    const syncError = notice !== prevNotice && notice !== '' ? notice : ''
    if (openError || syncError) {
      if (openError) setNotice(openError?.message ? String(openError.message) : '切换会话失败')
      commit()
      return
    }
    if (removed.size > 0) {
      setNotice('已移除列：会话仍在左侧会话列表，可重新添加')
      commit()
    }
  }

  // 关闭窗格：从分屏移除该格（删整列或删本列一行）；释放被移除会话引用，
  // 合并后宿主主会话若已不在任何窗格则切到仍可见的会话。
  function closeCell(col, row) {
    if (disposed) return
    const next = core.closeCell(state, col, row)
    if (next === state) return
    const removed = new Set(core.allCells(state).map(c => c.id).filter(id => id !== null))
    state = next
    for (const cell of core.allCells(state)) {
      if (cell.id !== null) removed.delete(cell.id)
    }
    const prevNotice = notice
    const openError = syncHostMainToVisibleSession()
    sync()
    const syncError = notice !== prevNotice && notice !== '' ? notice : ''
    if (openError || syncError) {
      if (openError) setNotice(openError?.message ? String(openError.message) : '切换会话失败')
      commit()
      return
    }
    if (removed.size > 0) {
      setNotice('已关闭窗格：会话仍在左侧会话列表，可重新添加')
      commit()
    }
  }

  function addHorizontal(col, fraction) {
    withCoreChange(s => core.addHorizontal(s, col, fraction))
  }

  function moveHorizontal(col, splitIndex, fraction) {
    withCoreChange(s => core.moveHorizontal(s, col, splitIndex, fraction))
  }

  function removeHorizontal(col, splitIndex, keepRow) {
    if (disposed) return
    const next = core.removeHorizontal(state, col, splitIndex, keepRow)
    if (next === state) return
    state = next
    const prevNotice = notice
    const openError = syncHostMainToVisibleSession()
    sync()
    const syncError = notice !== prevNotice && notice !== '' ? notice : ''
    if (openError || syncError) {
      if (openError) setNotice(openError?.message ? String(openError.message) : '切换会话失败')
      commit()
    }
  }

  function resetLayout() {
    if (disposed) return
    let keepId = state.columns?.[state.active.col]?.sessions?.[state.active.row] ?? null
    if (keepId === null) keepId = uiMainId()
    const next = core.resetLayout(state, keepId)
    if (next !== state) state = next
    const prevNotice = notice
    const openError = syncHostMainToVisibleSession()
    sync()
    const syncError = notice !== prevNotice && notice !== '' ? notice : ''
    if (openError || syncError) {
      if (openError) setNotice(openError?.message ? String(openError.message) : '切换会话失败')
      commit()
    }
  }

  function setInputHeight(value) {
    withCoreChange(s => core.setInputHeight(s, value))
  }

  function setHeaderStyle(style) {
    withCoreChange(s => core.setHeaderStyle(s, style))
  }

  function setStrongFocus(enabled) {
    withCoreChange(s => core.setStrongFocus(s, enabled))
  }

  function setHaloLevel(value) {
    withCoreChange(s => core.setHaloLevel(s, value))
  }

  function dismissStarGuide() {
    withCoreChange(s => core.dismissStarGuide(s))
  }

  function setEcoMode(enabled) {
    withCoreChange(s => core.setEcoMode(s, enabled))
  }

  function dismissNotice() {
    if (disposed || notice === '') return
    setNotice('')
    commit()
  }

  function notify(message) {
    if (disposed) return
    setNotice(typeof message === 'string' && message !== '' ? String(message) : '')
    commit()
  }

  function enable() {
    if (disposed || state.enabled) return
    restoreRetryCount = 0
    state = core.setEnabled(state, true)
    const currentMain = uiMainId()
    if (currentMain) {
      const opened = core.openSession(state, currentMain)
      if (opened !== state) state = opened
      lastMainId = currentMain
    } else {
      const ensured = core.ensureCurrentCell(state, currentMain)
      if (ensured !== state) state = ensured
    }
    // 显式启用分屏时若已是一格：先停在分屏界面（不立刻跳原生单会话），布局变多格后再重新布防
    singleNativeDismissed = core.cellCount({ columns: state.columns }) <= 1
    disableTabsIfNeeded()
    scheduleTabsRetry()
    startWatch()
    onSlotChange?.(true)
    sync()
  }

  function disable() {
    if (disposed) return
    clearWatch()
    if (!state.enabled) {
      singleNativeDismissed = false
      if (nativeStore.getSnapshot().active) syncNativeStore(false, null, null)
      flushPersist()
      return
    }
    state = core.setEnabled(state, false)
    internalMainId = null
    lastMainId = null
    focusedCell = null
    backgroundKeep = null
    clearTabsRetry()
    restoreRetryCount = 0
    const restored = restoreTabsIfNeeded()
    if (!restored && state.tabsSaved === true) scheduleRestoreRetry()
    onSlotChange?.(false)
    releaseAllRefs()
    commit()
    flushPersist()
  }

  const tabsRetryTimers = new Set()
  function clearTabsRetry() {
    for (const timer of tabsRetryTimers) {
      try { clearTimeout(timer) } catch {}
      timers.delete(timer)
    }
    tabsRetryTimers.clear()
  }
  function scheduleTabsRetry() {
    clearTabsRetry()
    for (const ms of [50, 500, 2000]) {
      const timer = setTimeout(() => {
        tabsRetryTimers.delete(timer)
        timers.delete(timer)
        checkTabs()
      }, ms)
      if (timer && typeof timer.unref === 'function') timer.unref()
      timers.add(timer)
      tabsRetryTimers.add(timer)
    }
  }

  function startWatch() {
    if (watchTimer !== null) return
    if (typeof setInterval !== 'function') return
    watchTimer = setInterval(() => {
      if (disposed) return
      if (!state.enabled) {
        clearWatch()
        return
      }
      checkTabs()
    }, TABS_WATCH_MS)
    if (watchTimer && typeof watchTimer.unref === 'function') watchTimer.unref()
  }

  function clearWatch() {
    if (watchTimer === null) return
    if (typeof clearInterval === 'function') clearInterval(watchTimer)
    watchTimer = null
  }

  function start() {
    if (disposed || started) return
    started = true
    sync()
    if (state.enabled) {
      checkTabs()
      scheduleTabsRetry()
      startWatch()
    } else if (state.tabsSaved === true) {
      restoreRetryCount = 0
      if (restoreTabsIfNeeded()) {
        commit()
        flushPersist()
      } else {
        scheduleRestoreRetry()
      }
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    for (const off of unsubs) {
      try {
        off?.()
      } catch {
        // 取消订阅失败继续清理
      }
    }
    unsubs.length = 0
    clearWatch()
    clearTabsRetry()
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
    noticeTimer = null
    if (restoreTimer !== null) { clearTimeout(restoreTimer); timers.delete(restoreTimer); restoreTimer = null }
    if (state.tabsSaved === true) restoreTabsIfNeeded()
    releaseAllRefs()
    if (state.enabled) onSlotChange?.(false)
    commit()
    flushPersist()
  }

  // 初始化副作用：默认启用时通知槽位并禁用多标签
  if (state.enabled) {
    onSlotChange?.(true)
    disableTabsIfNeeded()
  }

  // 订阅会话列表与工作区列表（缺失 subscribe 时跳过）
  if (typeof sessions?.list?.subscribe === 'function') {
    const off = sessions.list.subscribe(() => sync())
    if (typeof off === 'function') unsubs.push(off)
    else if (off && typeof off.unsubscribe === 'function') unsubs.push(() => off.unsubscribe())
  }
  if (typeof workspaces?.list?.subscribe === 'function') {
    const off = workspaces.list.subscribe(() => sync())
    if (typeof off === 'function') unsubs.push(off)
    else if (off && typeof off.unsubscribe === 'function') unsubs.push(() => off.unsubscribe())
  }

  function setFocusedCell(col, row) {
    if (disposed) return
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0) return
    const colObj = state.columns[col]
    if (!(colObj && Array.isArray(colObj.sessions) && row < colObj.sessions.length)) return
    if (focusedCell && focusedCell.col === col && focusedCell.row === row) return
    focusedCell = { col, row }
    sync()
  }

  function clearFocusedCell() {
    if (disposed || focusedCell === null) return
    focusedCell = null
    sync()
  }

  function setBackgroundKeep(keys) {
    if (disposed) return
    const next = new Set()
    if (Array.isArray(keys)) {
      for (const k of keys) {
        if (typeof k === 'string' && /^\d+:\d+$/.test(k)) next.add(k)
      }
    }
    const prev = backgroundKeep
    if (prev && prev.size === next.size) {
      let same = true
      for (const k of next) {
        if (!prev.has(k)) { same = false; break }
      }
      if (same) return
    }
    backgroundKeep = next
    sync()
  }

  function clearBackgroundKeep() {
    if (disposed || backgroundKeep === null) return
    backgroundKeep = null
    sync()
  }

  return {
    store,
    native: nativeStore,
    actions: {
      addVertical,
      setFocusedCell,
      clearFocusedCell,
      setBackgroundKeep,
      clearBackgroundKeep,
      dismissNotice,
      dismissStarGuide,
      setEcoMode,
      notify,
      moveVertical,
      setVertical,
      removeVertical,
      addHorizontal,
      moveHorizontal,
      removeHorizontal,
      closeCell,
      setCellSession,
      createSessionInWorkspace,
      startNewSession,
      enterNative,
      exitNative,
      renameSession,
      activateCell,
      resetLayout,
      setInputHeight,
      setHeaderStyle,
      setStrongFocus,
      setHaloLevel,
      enable,
      disable,
    },
    start,
    checkTabs,
    flushPersist,
    dispose,
  }
}
