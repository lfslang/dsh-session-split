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
      notice = ''
      commit()
    }, NOTICE_TTL_MS)
    if (timer && typeof timer.unref === 'function') timer.unref()
    noticeTimer = timer
    timers.add(timer)
  }

  function commit() {
    const changed = state !== publishedState
      || notice !== publishedNotice
      || !mapsEqual(publishedRefs, refs)
    if (!changed) return
    const noticeChanged = notice !== publishedNotice
    publishedState = state
    publishedNotice = notice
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
    if (state.tabsSaved === true) {
      const snap = tabs?.snapshot?.()
      if (snap) tabs.enable(true)
      state = { ...state, tabsSaved: false }
    }
  }

  function checkTabs() {
    if (disposed) return
    if (!state.enabled) return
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
      lastMainId = currentId
    }

    // refs：仅在启用且列表就绪时保留格中存在的会话引用
    if (state.enabled && ready) {
      const targetIds = new Set()
      for (const cell of core.allCells(state)) {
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
              if (disposed) return
              notice = err?.message ? String(err.message) : '会话不可用'
              commit()
            })
          }
        } catch (err) {
          notice = err?.message ? String(err.message) : '会话不可用'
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
      notice = openError?.message ? String(openError.message) : '切换会话失败'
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
      notice = openError?.message ? String(openError.message) : '切换会话失败'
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

  function setCellSession(col, row, id) {
    doSetCellSession(col, row, id)
  }

  async function createSessionInWorkspace(col, row, workspaceId) {
    if (disposed || !workspaceId) return null
    if (!uiWorkspace || typeof uiWorkspace.connectWorkspace !== 'function') {
      notice = '工作区服务不可用'
      commit()
      return null
    }
    try {
      const id = await uiWorkspace.connectWorkspace(workspaceId)
      if (disposed) return null
      if (id === null || id === undefined) return null
      doSetCellSession(col, row, id)
      return id
    } catch (err) {
      if (disposed) return null
      notice = err?.message ? String(err.message) : '新建会话失败'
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
        notice = '会话服务不可用'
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
        notice = result && result.error && result.error.message ? String(result.error.message) : '重命名失败'
        commit()
        return false
      }
      return true
    } catch (err) {
      if (disposed) return false
      notice = err?.message ? String(err.message) : '重命名失败'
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
    const openError = syncHostMainToVisibleSession()
    sync()
    if (removed.size > 0) {
      notice = '已移除列：会话仍在左侧会话列表，可重新添加'
      commit()
    } else if (openError) {
      notice = openError?.message ? String(openError.message) : '切换会话失败'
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
    const openError = syncHostMainToVisibleSession()
    sync()
    if (removed.size > 0) {
      notice = '已关闭窗格：会话仍在左侧会话列表，可重新添加'
      commit()
    } else if (openError) {
      notice = openError?.message ? String(openError.message) : '切换会话失败'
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
    const openError = syncHostMainToVisibleSession()
    sync()
    if (openError) {
      notice = openError?.message ? String(openError.message) : '切换会话失败'
      commit()
    }
  }

  function resetLayout() {
    if (disposed) return
    let keepId = state.columns?.[state.active.col]?.sessions?.[state.active.row] ?? null
    if (keepId === null) keepId = uiMainId()
    const next = core.resetLayout(state, keepId)
    if (next !== state) state = next
    sync()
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

  function dismissNotice() {
    if (disposed || notice === '') return
    notice = ''
    commit()
  }

  function notify(message) {
    if (disposed) return
    notice = typeof message === 'string' && message !== '' ? String(message) : ''
    commit()
  }

  function enable() {
    if (disposed || state.enabled) return
    state = core.setEnabled(state, true)
    const ensured = core.ensureCurrentCell(state, uiMainId())
    if (ensured !== state) state = ensured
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
      flushPersist()
      return
    }
    state = core.setEnabled(state, false)
    internalMainId = null
    lastMainId = null
    restoreTabsIfNeeded()
    onSlotChange?.(false)
    releaseAllRefs()
    commit()
    flushPersist()
  }

  function scheduleTabsRetry() {
    for (const ms of [50, 500, 2000]) {
      const timer = setTimeout(() => {
        timers.delete(timer)
        checkTabs()
      }, ms)
      if (timer && typeof timer.unref === 'function') timer.unref()
      timers.add(timer)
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
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
    noticeTimer = null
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

  return {
    store,
    actions: {
      addVertical,
      dismissNotice,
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
