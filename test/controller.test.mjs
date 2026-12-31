import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { STORAGE_KEY, SPLIT_SOURCE } from '../src/core.mjs'
import { createStore, createController, NOTICE_TTL_MS } from '../src/controller.mjs'

function makeWorld(options = {}) {
  const {
    narrow = false,
    tabsEnabled = true,
    tabsLoaded = true,
    current = 's1',
    ready = true,
    initialStorage = null,
    retainError = null,
    readyReject = null,
  } = options

  const storageData = new Map()
  if (initialStorage !== null) storageData.set(STORAGE_KEY, initialStorage)
  const storage = {
    getItem(key) {
      return storageData.has(key) ? storageData.get(key) : null
    },
    setItem(key, value) {
      storageData.set(key, value)
    },
  }

  const listListeners = new Set()
  const byId = {}
  for (const id of ['s0', 's1', 's2', 's3']) {
    byId[id] = { id, retainedBy: { mainView: id === current ? 1 : 0 } }
  }
  let listPhase = ready ? 'ready' : 'loading'
  const listSnapshot = () => ({ phase: listPhase, byId })

  function notifyList() {
    for (const fn of [...listListeners]) fn()
  }

  function setCurrent(id) {
    if (!byId[id]) byId[id] = { id, retainedBy: { mainView: 0 } }
    for (const s of Object.values(byId)) {
      s.retainedBy = { mainView: s.id === id ? 1 : 0 }
    }
    notifyList()
  }

  const retainCalls = []
  const renameCalls = []
  let renameResult = { ok: true, value: { title: '', seq: 1 } }
  const releasedIds = []
  const refsByRetain = new Map()
  const sessions = {
    list: {
      getSnapshot: listSnapshot,
      subscribe(fn) {
        listListeners.add(fn)
        return () => listListeners.delete(fn)
      },
    },
    retain(id, opts) {
      if (retainError) throw retainError
      retainCalls.push({ id, opts })
      const ref = {
        id,
        opts,
        released: false,
        ready: readyReject ? Promise.reject(readyReject) : Promise.resolve(),
        release() {
          if (ref.released) return
          ref.released = true
          releasedIds.push(id)
          if (refsByRetain.get(id) === ref) refsByRetain.delete(id)
        },
      }
      refsByRetain.set(id, ref)
      return ref
    },
    using(id, opts, operation) {
      return Promise.resolve().then(() => operation({
        binding: {
          session: {
            async rename(title) {
              renameCalls.push({ id, source: opts && opts.source, title })
              return renameResult
            },
          },
        },
      }))
    },
  }

  const wsListeners = new Set()
  let archivedSessionIds = []
  const workspaces = {
    list: {
      getSnapshot: () => ({ archivedSessionIds }),
      subscribe(fn) {
        wsListeners.add(fn)
        return () => wsListeners.delete(fn)
      },
    },
    setArchived(ids) {
      archivedSessionIds = [...ids]
      for (const fn of [...wsListeners]) fn()
    },
  }

  const openCalls = []
  const connectCalls = []
  const startSessionCalls = []
  let connectSessionId = 's4'
  let connectError = null
  let startSessionError = null
  let startSessionId = 's9'
  const uiWorkspace = {
    openSession(id) {
      openCalls.push(id)
      setCurrent(id)
    },
    async connectWorkspace(workspaceId) {
      connectCalls.push(workspaceId)
      if (connectError) throw connectError
      if (!byId[connectSessionId]) {
        byId[connectSessionId] = { id: connectSessionId, retainedBy: { mainView: 0 } }
      }
      return connectSessionId
    },
    startSession() {
      startSessionCalls.push(true)
      if (startSessionError) throw startSessionError
      if (!byId[startSessionId]) {
        byId[startSessionId] = { id: startSessionId, retainedBy: { mainView: 0 } }
      }
      setCurrent(startSessionId)
    },
  }

  let tabsStateEnabled = tabsEnabled
  let tabsLoadedState = tabsLoaded
  let tabsSnapshotCalls = 0
  const tabsEnableCalls = []
  const tabs = {
    snapshot: () => {
      tabsSnapshotCalls += 1
      return tabsLoadedState ? { enabled: tabsStateEnabled } : undefined
    },
    enable(v) {
      tabsStateEnabled = v
      tabsEnableCalls.push(v)
    },
  }

  const slotChanges = []
  const onSlotChange = (v) => {
    slotChanges.push(v)
  }

  const controller = createController({
    storage,
    isNarrow: () => narrow,
    sessions,
    uiWorkspace,
    workspaces,
    tabs,
    onSlotChange,
  })

  return {
    controller,
    actions: controller.actions,
    snap: () => controller.store.getSnapshot(),
    storageData,
    storage,
    setCurrent,
    notifyList,
    retainCalls,
    releasedIds,
    refsByRetain,
    renameCalls,
    setRenameResult(result) { renameResult = result },
    uiWorkspace,
    openCalls,
    connectCalls,
    startSessionCalls,
    setConnectSession(id) { connectSessionId = id },
    setConnectError(err) { connectError = err },
    setStartSessionError(err) { startSessionError = err },
    setStartSessionId(id) { startSessionId = id },
    tabsEnableCalls,
    get tabsSnapshotCalls() { return tabsSnapshotCalls },
    slotChanges,
    byId,
    setArchived: workspaces.setArchived,
    setTabsLoaded(v) {
      tabsLoadedState = v
    },
    setListReady(v) {
      listPhase = v ? 'ready' : 'loading'
      notifyList()
    },
    get tabsEnabled() {
      return tabsStateEnabled
    },
    get current() {
      return Object.values(byId).find(s => (s.retainedBy?.mainView ?? 0) > 0)?.id ?? null
    },
  }
}

test('createStore notifies only when snapshot object changes', () => {
  const store = createStore({ value: 1 })
  const seen = []
  const off = store.subscribe(s => seen.push(s))
  store.set(store.getSnapshot())
  assert.equal(seen.length, 0)
  const next = { value: 2 }
  store.set(next)
  assert.equal(seen.length, 1)
  assert.equal(store.getSnapshot(), next)
  assert.equal(seen[0], next)
  store.set(next)
  assert.equal(seen.length, 1)
  off()
  store.set({ value: 3 })
  assert.equal(seen.length, 1)
})

test('desktop default: enabled, split layout, first cell filled, tabs disabled', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  const snap = w.snap()
  assert.equal(snap.enabled, true)
  assert.deepEqual(snap.vertical, [0.5])
  assert.equal(snap.columns.length, 2)
  assert.deepEqual(snap.columns[0], { splits: [], sessions: ['s1'] })
  assert.deepEqual(snap.columns[1], { splits: [], sessions: [null] })
  assert.deepEqual(snap.active, { col: 0, row: 0 })
  assert.equal(snap.inputHeight, 140)
  assert.equal(snap.headerStyle, 'bar')
  assert.equal(snap.refs instanceof Map, true)
  assert.equal(snap.refs.get('s1').id, 's1')
  assert.deepEqual(w.slotChanges, [true])
  assert.equal(snap.tabsSaved, true)
  assert.equal(w.tabsEnabled, false)
  assert.deepEqual(w.tabsEnableCalls, [false])
  assert.equal(w.retainCalls.length, 1)
  assert.equal(w.retainCalls[0].id, 's1')
  assert.equal(w.retainCalls[0].opts.source, SPLIT_SOURCE)
  assert.equal(JSON.parse(w.storageData.get(STORAGE_KEY)).enabled, true)
})

test('narrow default: disabled, single empty column, no slot change or tabs exclusion', () => {
  const w = makeWorld({ narrow: true, current: 's1', tabsEnabled: true })
  w.controller.start()
  const snap = w.snap()
  assert.equal(snap.enabled, false)
  assert.deepEqual(snap.vertical, [])
  assert.equal(snap.columns.length, 1)
  assert.deepEqual(snap.columns[0], { splits: [], sessions: [null] })
  assert.equal(w.slotChanges.includes(true), false)
  assert.equal(w.tabsEnabled, true)
  assert.deepEqual(w.tabsEnableCalls, [])
  assert.equal(snap.tabsSaved, false)
  assert.equal(snap.refs.size, 0)
  assert.equal(w.retainCalls.length, 0)
})

test('left-bar session change replaces active cell and swaps refs', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  const oldRef = w.snap().refs.get('s1')
  w.setCurrent('s2')
  const snap = w.snap()
  assert.deepEqual(snap.columns[0].sessions, ['s2'])
  assert.equal(snap.refs.has('s1'), false)
  assert.equal(snap.refs.has('s2'), true)
  assert.equal(oldRef.released, true)
  assert.equal(w.releasedIds.includes('s1'), true)
  assert.equal(w.refsByRetain.get('s2').id, 's2')
  assert.equal(w.openCalls.length, 0)
})

test('session already in a cell is activated, not duplicated', () => {
  const w = makeWorld({ narrow: false, current: 's2' })
  w.controller.start()
  assert.deepEqual(w.snap().columns[0].sessions, ['s2'])
  w.actions.setCellSession(1, 0, 's1')
  assert.equal(w.current, 's1')
  assert.deepEqual(w.snap().active, { col: 1, row: 0 })
  w.actions.activateCell(0, 0)
  assert.equal(w.current, 's2')
  assert.deepEqual(w.snap().active, { col: 0, row: 0 })
  const opensBefore = w.openCalls.length
  w.setCurrent('s1')
  const snap = w.snap()
  assert.deepEqual(snap.active, { col: 1, row: 0 })
  const countS1 = snap.columns.reduce((n, c) => n + c.sessions.filter(s => s === 's1').length, 0)
  assert.equal(countS1, 1)
  assert.deepEqual(snap.columns.map(c => c.sessions), [['s2'], ['s1']])
  assert.equal(w.openCalls.length, opensBefore)
  assert.equal(snap.refs.has('s1'), true)
  assert.equal(snap.refs.has('s2'), true)
})

test('addHorizontal/addVertical preserve active and existing sessions; refs match non-empty cells', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  const before = w.snap()
  w.actions.addHorizontal(0, 0.5)
  let snap = w.snap()
  // 新增行在顶部：原 active 会话 s1 下移到 row1
  assert.deepEqual(snap.active, { col: 0, row: 1 })
  assert.notDeepEqual(snap.active, before.active)
  assert.deepEqual(snap.columns[0], { splits: [0.5], sessions: [null, 's1'] })
  assert.equal(w.current, 's1')
  assert.equal(w.openCalls.length, 0)
  w.actions.addVertical(0.25)
  snap = w.snap()
  assert.deepEqual(snap.vertical, [0.125, 0.25])
  assert.deepEqual(snap.columns, [
    { splits: [0.5], sessions: [null, 's1'] },
    { splits: [], sessions: [null] },
    { splits: [], sessions: [null] },
  ])
  assert.deepEqual(snap.active, { col: 0, row: 1 })
  assert.deepEqual([...snap.refs.keys()], ['s1'])
  assert.equal(w.openCalls.length, 0)
})

test('removeVertical releases refs of discarded sessions', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.actions.addHorizontal(0, 0.5)
  w.actions.setCellSession(0, 0, 's2')
  w.actions.addVertical(0.25)
  w.actions.setCellSession(1, 0, 's3')
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s1', 's2', 's3'])
  const refS3 = w.snap().refs.get('s3')
  w.actions.removeVertical(0)
  const snap = w.snap()
  assert.deepEqual(snap.vertical, [0.25])
  assert.deepEqual(snap.columns[0], { splits: [0.5], sessions: ['s2', 's1'] })
  assert.equal(snap.refs.has('s3'), false)
  assert.equal(refS3.released, true)
  assert.deepEqual([...snap.refs.keys()].sort(), ['s1', 's2'])
  assert.equal(w.current, 's2', '宿主主会话应切到仍可见的保留窗格会话')
  assert.ok(w.openCalls.includes('s2'))
})

test('resetLayout keeps active cell session and releases others', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 's2')
  w.actions.activateCell(0, 0)
  assert.deepEqual(w.snap().active, { col: 0, row: 0 })
  const refS2 = w.snap().refs.get('s2')
  w.actions.resetLayout()
  const snap = w.snap()
  assert.deepEqual(snap.vertical, [])
  assert.deepEqual(snap.columns, [{ splits: [], sessions: ['s1'] }])
  assert.deepEqual(snap.active, { col: 0, row: 0 })
  assert.equal(snap.refs.has('s2'), false)
  assert.equal(snap.refs.has('s1'), true)
  assert.equal(refS2.released, true)
})

test('tabs mutual exclusion restores tabs when enabled, respects originally disabled tabs', () => {
  const a = makeWorld({ narrow: true, current: 's1', tabsEnabled: true })
  a.controller.start()
  assert.equal(a.tabsEnabled, true)
  a.actions.enable()
  assert.equal(a.tabsEnabled, false)
  assert.equal(a.snap().tabsSaved, true)
  assert.deepEqual(a.tabsEnableCalls, [false])
  assert.equal(a.slotChanges.at(-1), true)
  a.actions.disable()
  assert.equal(a.tabsEnabled, true)
  assert.equal(a.snap().tabsSaved, false)
  assert.deepEqual(a.tabsEnableCalls, [false, true])
  assert.equal(a.slotChanges.at(-1), false)

  const b = makeWorld({ narrow: true, current: 's1', tabsEnabled: false })
  b.controller.start()
  b.actions.enable()
  assert.equal(b.tabsEnabled, false)
  assert.equal(b.snap().tabsSaved, false)
  assert.deepEqual(b.tabsEnableCalls, [])
  b.actions.disable()
  assert.equal(b.tabsEnabled, false)
  assert.equal(b.snap().tabsSaved, false)
  assert.deepEqual(b.tabsEnableCalls, [])
})

test('disable releases refs and slot change while retaining layout memory', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 's2')
  const before = w.snap()
  const refsBefore = [...before.refs.values()]
  assert.equal(refsBefore.length, 2)
  w.actions.disable()
  const snap = w.snap()
  assert.equal(snap.enabled, false)
  assert.deepEqual(snap.vertical, before.vertical)
  assert.deepEqual(snap.columns, before.columns)
  assert.equal(snap.refs.size, 0)
  assert.equal(refsBefore.every(r => r.released), true)
  assert.equal(w.slotChanges.at(-1), false)
  assert.equal(w.tabsEnabled, true)
  assert.equal(snap.tabsSaved, false)
})

test('dispose is idempotent, restores tabs, releases refs and notifies slot change', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  const ref = w.snap().refs.get('s1')
  w.controller.dispose()
  w.controller.dispose()
  assert.equal(ref.released, true)
  assert.equal(w.snap().refs.size, 0)
  assert.equal(w.tabsEnabled, true)
  assert.equal(w.snap().tabsSaved, false)
  assert.equal(w.tabsEnableCalls.filter(v => v === true).length, 1)
  assert.equal(w.slotChanges.filter(v => v === false).length, 1)
  assert.equal(w.slotChanges.at(-1), false)
  const columnsBefore = w.snap().columns
  w.actions.addVertical(0.25)
  w.actions.disable()
  assert.deepEqual(w.snap().columns, columnsBefore)
  assert.equal(w.snap().enabled, true)
  assert.equal(w.snap().vertical.length, 1)
  assert.equal(w.slotChanges.filter(v => v === false).length, 1)
})

test('setInputHeight updates snapshot, clamps/rounds, persists and ignores invalid', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.equal(w.snap().inputHeight, 140)
  w.actions.setInputHeight(200.4)
  assert.equal(w.snap().inputHeight, 200)
  await sleep(100)
  assert.equal(JSON.parse(w.storageData.get(STORAGE_KEY)).inputHeight, 200)
  const same = w.snap()
  w.actions.setInputHeight(200)
  assert.equal(w.snap(), same, '同值不更换快照引用')
  w.actions.setInputHeight(10)
  assert.equal(w.snap().inputHeight, 96)
  w.actions.setInputHeight(999)
  assert.equal(w.snap().inputHeight, 420)
  const clamped = w.snap()
  w.actions.setInputHeight(NaN)
  w.actions.setInputHeight('200')
  assert.equal(w.snap(), clamped, '非法值不改变状态')
  w.actions.resetLayout()
  assert.equal(w.snap().inputHeight, 420, 'resetLayout 保留 inputHeight')
})

test('setHeaderStyle updates snapshot, ignores invalid, persists and resetLayout preserves', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.equal(w.snap().headerStyle, 'bar')
  w.actions.setHeaderStyle('pill')
  assert.equal(w.snap().headerStyle, 'pill')
  await sleep(100)
  assert.equal(JSON.parse(w.storageData.get(STORAGE_KEY)).headerStyle, 'pill')
  const same = w.snap()
  w.actions.setHeaderStyle('pill')
  assert.equal(w.snap(), same, '同值不更换快照引用')
  w.actions.setHeaderStyle('bogus')
  w.actions.setHeaderStyle(null)
  assert.equal(w.snap(), same, '非法值不改变状态')
  for (const style of ['bar', 'underline', 'card', 'pill', 'minimal']) {
    w.actions.setHeaderStyle(style)
    assert.equal(w.snap().headerStyle, style)
  }
  w.actions.resetLayout()
  assert.equal(w.snap().headerStyle, 'minimal', 'resetLayout 保留 headerStyle')
})

test('setStrongFocus updates snapshot, ignores invalid, persists and resetLayout preserves', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.equal(w.snap().strongFocus, true)
  w.actions.setStrongFocus(false)
  assert.equal(w.snap().strongFocus, false)
  await sleep(100)
  assert.equal(JSON.parse(w.storageData.get(STORAGE_KEY)).strongFocus, false)
  const same = w.snap()
  w.actions.setStrongFocus(false)
  assert.equal(w.snap(), same, '同值不更换快照引用')
  w.actions.setStrongFocus('false')
  w.actions.setStrongFocus(null)
  assert.equal(w.snap(), same, '非法值不改变状态')
  w.actions.resetLayout()
  assert.equal(w.snap().strongFocus, false, 'resetLayout 保留 strongFocus')
  w.actions.setStrongFocus(true)
  assert.equal(w.snap().strongFocus, true)
})

test('setHaloLevel updates snapshot, clamps/rounds, ignores invalid, persists and resetLayout preserves', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.equal(w.snap().haloLevel, 50)
  w.actions.setHaloLevel(70.6)
  assert.equal(w.snap().haloLevel, 71)
  await sleep(100)
  assert.equal(JSON.parse(w.storageData.get(STORAGE_KEY)).haloLevel, 71)
  const same = w.snap()
  w.actions.setHaloLevel(71)
  assert.equal(w.snap(), same, '同值不更换快照引用')
  w.actions.setHaloLevel(-5)
  assert.equal(w.snap().haloLevel, 0)
  w.actions.setHaloLevel(999)
  assert.equal(w.snap().haloLevel, 100)
  const before = w.snap()
  w.actions.setHaloLevel(NaN)
  w.actions.setHaloLevel('50')
  assert.equal(w.snap(), before, '非法值不改变状态')
  w.actions.resetLayout()
  assert.equal(w.snap().haloLevel, 100, 'resetLayout 保留 haloLevel')
})

test('renameSession：用宿主 sessions.using 调用 session.rename，trim 空标题与失败处理', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.equal(await w.actions.renameSession('s1', '  新会话标题  '), true)
  assert.deepEqual(w.renameCalls, [{ id: 's1', source: SPLIT_SOURCE, title: '新会话标题' }])
  assert.equal(await w.actions.renameSession('s1', '   '), false)
  assert.equal(await w.actions.renameSession('', '标题'), false)
  assert.equal(w.renameCalls.length, 1)
  w.setRenameResult({ ok: false, error: { code: 'session/conflict', message: '名称冲突' } })
  assert.equal(await w.actions.renameSession('s1', '冲突名'), false)
  assert.equal(w.snap().notice, '名称冲突')
  w.setRenameResult({ ok: true, value: { title: '成功', seq: 2 } })
  assert.equal(await w.actions.renameSession('s1', '成功'), true)
})

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

test('setArchived 触发归档剪枝：已归档会话从格中清空并释放引用', () => {
  const initial = JSON.stringify({
    version: 1, enabled: true, vertical: [0.5],
    columns: [
      { split: null, sessions: ['s1'] },
      { split: null, sessions: ['s2'] },
    ],
    active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar',
  })
  const w = makeWorld({ narrow: false, current: 's1', initialStorage: initial })
  w.controller.start()
  assert.deepEqual(w.snap().columns[1].sessions, ['s2'])
  const refS2 = w.snap().refs.get('s2')
  assert.equal(refS2.id, 's2')
  w.setArchived(['s2'])
  const snap = w.snap()
  assert.deepEqual(snap.columns[1].sessions, [null])
  assert.equal(snap.refs.has('s2'), false)
  assert.equal(refS2.released, true)
})

test('enable 后 tabs 未加载时经重试最终被禁用', async () => {
  const w = makeWorld({ narrow: true, current: 's1', tabsEnabled: true, tabsLoaded: false })
  w.controller.start()
  w.actions.enable()
  // tabs 快照仍为 undefined，尚无法确认 → 未禁用
  assert.equal(w.tabsEnabled, true)
  assert.equal(w.snap().tabsSaved, false)
  // tabs 稍后加载为 enabled
  w.setTabsLoaded(true)
  await sleep(80)
  assert.equal(w.tabsEnabled, false)
  assert.equal(w.snap().tabsSaved, true)
  w.controller.dispose()
})

test('retain 抛错 → store notice 非空', () => {
  const w = makeWorld({ narrow: false, current: 's1', retainError: new Error('retain failed') })
  w.controller.start()
  assert.notEqual(w.snap().notice, '')
  assert.equal(w.snap().notice, 'retain failed')
})

test('ref.ready reject → notice 非空', async () => {
  const w = makeWorld({ narrow: false, current: 's1', readyReject: new Error('not available') })
  w.controller.start()
  await sleep(0)
  assert.notEqual(w.snap().notice, '')
  assert.equal(w.snap().notice, 'not available')
})

test('dispose 后 notifyList/动作无副作用且 store 不变', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.controller.dispose()
  const snap = w.snap()
  assert.doesNotThrow(() => w.notifyList())
  assert.equal(w.snap(), snap)
  assert.doesNotThrow(() => w.actions.addVertical(0.25))
  assert.doesNotThrow(() => w.actions.disable())
  assert.equal(w.snap(), snap)
})

test('disable 清理内部标记：disable→enable 后宿主 current 变化正常 openSession', () => {
  const w = makeWorld({ narrow: true, current: 's1', tabsEnabled: false })
  w.controller.start()
  w.actions.enable()
  assert.deepEqual(w.snap().columns[0].sessions, ['s1'])
  w.actions.disable()
  w.actions.enable()
  w.setCurrent('s2')
  assert.deepEqual(w.snap().columns[0].sessions, ['s2'])
  assert.deepEqual(w.snap().active, { col: 0, row: 0 })
})

function spyIntervals() {
  const live = new Map()
  const realSetInterval = globalThis.setInterval
  const realClearInterval = globalThis.clearInterval
  globalThis.setInterval = (fn, ms, ...args) => {
    const id = realSetInterval(fn, ms, ...args)
    live.set(id, ms)
    return id
  }
  globalThis.clearInterval = (id) => {
    live.delete(id)
    return realClearInterval(id)
  }
  return {
    live,
    restore() {
      globalThis.setInterval = realSetInterval
      globalThis.clearInterval = realClearInterval
    },
  }
}

test('多标签晚加载持续监控：enable 启动 2s 周期检查，初始重试结束后加载仍被禁用', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const spy = spyIntervals()
  try {
    const w = makeWorld({ narrow: true, current: 's1', tabsEnabled: true, tabsLoaded: false })
    w.controller.start()
    assert.equal(spy.live.size, 0, '未启用分屏时 start 不启动多标签监控')
    w.actions.enable()
    assert.equal(spy.live.size, 1, 'enable 启动一个持续监控 interval')
    assert.equal([...spy.live.values()][0], 2000)
    // 初始短重试（50/500/2000ms）期间 tabs 始终未加载
    mock.timers.tick(2000)
    assert.equal(w.tabsEnabled, true)
    assert.equal(w.snap().tabsSaved, false)
    // 初始重试窗口结束后才加载：需等下一个 2s 监控周期
    mock.timers.tick(1999)
    w.setTabsLoaded(true)
    mock.timers.tick(1)
    assert.equal(w.tabsEnabled, false)
    assert.equal(w.snap().tabsSaved, true)
    assert.deepEqual(w.tabsEnableCalls, [false])
    w.controller.dispose()
    assert.equal(spy.live.size, 0, 'dispose 清除持续监控 interval')
  } finally {
    spy.restore()
    mock.timers.reset()
  }
})

test('持续监控生命周期：start(enabled) 启动，disable/dispose 清除', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const spy = spyIntervals()
  try {
    const w = makeWorld({ narrow: false, current: 's1', tabsEnabled: true, tabsLoaded: false })
    w.controller.start()
    assert.equal(spy.live.size, 1, 'start 在 enabled 时启动监控 interval')
    assert.equal([...spy.live.values()][0], 2000)
    w.actions.disable()
    assert.equal(spy.live.size, 0, 'disable 清除监控 interval')
    w.actions.enable()
    assert.equal(spy.live.size, 1, '再次 enable 重新启动监控 interval')
    w.controller.dispose()
    assert.equal(spy.live.size, 0, 'dispose 清除监控 interval')
  } finally {
    spy.restore()
    mock.timers.reset()
  }
})

test('多次 enable/disable 后 dispose 清除定时器不抛错且不再触发', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  try {
    const w = makeWorld({ narrow: true, current: 's1', tabsEnabled: true, tabsLoaded: false })
    w.controller.start()
    for (let i = 0; i < 3; i++) {
      w.actions.enable()
      w.actions.disable()
    }
    mock.timers.tick(50)
    assert.doesNotThrow(() => w.controller.dispose())
    const callsAfterDispose = w.tabsEnableCalls.length
    mock.timers.tick(5000)
    assert.equal(w.tabsEnableCalls.length, callsAfterDispose, 'dispose 后残留定时器不再触发')
  } finally {
    mock.timers.reset()
  }
})

test('persist 节流：80ms 窗口内多次变更合并为一次 trailing 写入最新状态', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
  try {
    const w = makeWorld({ narrow: false, current: 's1' })
    const writes = []
    const rawSetItem = w.storage.setItem.bind(w.storage)
    w.storage.setItem = (key, value) => {
      writes.push({ key, value })
      rawSetItem(key, value)
    }
    w.controller.start()
    assert.equal(writes.length, 1, '首次落盘为 leading 立即写入')
    assert.equal(JSON.parse(writes[0].value).inputHeight, 140)
    mock.timers.tick(10)
    w.actions.setInputHeight(150)
    mock.timers.tick(10)
    w.actions.setInputHeight(160)
    mock.timers.tick(10)
    w.actions.setInputHeight(170)
    assert.equal(writes.length, 1, '窗口内连续变更不立即写入')
    mock.timers.tick(49)
    assert.equal(writes.length, 1, '未到 80ms 不写入')
    mock.timers.tick(1)
    assert.equal(writes.length, 2, 'trailing 只写一次')
    assert.equal(JSON.parse(writes[1].value).inputHeight, 170, 'trailing 写入最新状态')
    assert.equal(JSON.parse(w.storageData.get(STORAGE_KEY)).inputHeight, 170)
    mock.timers.tick(1000)
    assert.equal(writes.length, 2, 'trailing 触发后不重复写')
    w.actions.setInputHeight(200)
    assert.equal(writes.length, 3, '距上次写入 ≥80ms 后恢复 leading 立即写')
    assert.equal(JSON.parse(w.storageData.get(STORAGE_KEY)).inputHeight, 200)
    w.controller.dispose()
  } finally {
    mock.timers.reset()
  }
})

test('persist pending trailing 在 disable 时立即 flush 最终状态', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
  try {
    const w = makeWorld({ narrow: false, current: 's1' })
    const writes = []
    const rawSetItem = w.storage.setItem.bind(w.storage)
    w.storage.setItem = (key, value) => {
      writes.push(JSON.parse(value))
      rawSetItem(key, value)
    }
    w.controller.start()
    w.actions.setInputHeight(210)
    assert.equal(writes.length, 1, '窗口内变更进入 trailing 未写')
    w.actions.disable()
    assert.equal(writes.length, 2, 'disable 立即 flush 一次')
    assert.equal(writes.at(-1).enabled, false)
    assert.equal(writes.at(-1).inputHeight, 210)
    const persisted = JSON.parse(w.storageData.get(STORAGE_KEY))
    assert.equal(persisted.enabled, false)
    assert.equal(persisted.inputHeight, 210)
    mock.timers.tick(1000)
    assert.equal(writes.length, 2, 'flush 后 pending timer 已清除，不再重复写')
  } finally {
    mock.timers.reset()
  }
})

test('persist pending trailing 在 dispose 时立即 flush 最终状态', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
  try {
    const w = makeWorld({ narrow: false, current: 's1' })
    const writes = []
    const rawSetItem = w.storage.setItem.bind(w.storage)
    w.storage.setItem = (key, value) => {
      writes.push(JSON.parse(value))
      rawSetItem(key, value)
    }
    w.controller.start()
    w.actions.setInputHeight(220)
    assert.equal(writes.length, 1, '窗口内变更进入 trailing 未写')
    w.controller.dispose()
    assert.equal(writes.length, 2, 'dispose 立即 flush 一次')
    assert.equal(writes.at(-1).inputHeight, 220)
    assert.equal(JSON.parse(w.storageData.get(STORAGE_KEY)).inputHeight, 220)
    mock.timers.tick(1000)
    assert.equal(writes.length, 2, 'flush 后 pending timer 已清除，不再重复写')
  } finally {
    mock.timers.reset()
  }
})

test('列表先 loading 后就绪时仍自动填入当前主会话', () => {
  const w = makeWorld({ narrow: false, current: 's1', ready: false })
  w.controller.start()
  assert.equal(w.snap().columns[0].sessions[0], null)
  w.setListReady(true)
  assert.equal(w.snap().columns[0].sessions[0], 's1')
})

test('清空当前主会话所在激活格后保持为空，不被 ensureCurrentCell 回填', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.equal(w.snap().columns[0].sessions[0], 's1')
  w.actions.setCellSession(0, 0, null)
  assert.equal(w.snap().columns[0].sessions[0], null, '显式清空后不得立即回填')
  w.notifyList()
  assert.equal(w.snap().columns[0].sessions[0], null, '后续列表刷新也不得回填')
})

test('dismissNotice 清除 notice 并发布', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.setRenameResult({ ok: false, error: { message: '冲突名' } })
  await w.actions.renameSession('s1', '新名')
  assert.equal(w.snap().notice, '冲突名')
  w.actions.dismissNotice()
  assert.equal(w.snap().notice, '')
})

test('flushPersist 立即写盘并清除 pending timer', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
  try {
    const w = makeWorld({ narrow: false, current: 's1' })
    const writes = []
    const rawSetItem = w.storage.setItem.bind(w.storage)
    w.storage.setItem = (key, value) => {
      writes.push(JSON.parse(value))
      rawSetItem(key, value)
    }
    w.controller.start()
    w.actions.setInputHeight(200)
    assert.equal(writes.length, 1)
    w.controller.flushPersist()
    assert.equal(writes.length, 2)
    assert.equal(writes.at(-1).inputHeight, 200)
    mock.timers.tick(1000)
    assert.equal(writes.length, 2)
  } finally {
    mock.timers.reset()
  }
})

test('removeVertical 移除列中仍有会话时记录提示（会话仍在左侧列表）', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 's2')
  w.actions.removeVertical(0, 'left')
  assert.equal(w.snap().columns.length, 1)
  assert.match(w.snap().notice, /左侧.*会话列表|会话列表/)
})

test('dispose 后 createSessionInWorkspace 失败不写 notice/storage', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.setConnectError(new Error('no access'))
  const p = w.actions.createSessionInWorkspace(1, 0, 'ws-1')
  w.controller.dispose()
  const afterDispose = w.snap()
  const storageBefore = w.storageData.get(STORAGE_KEY)
  assert.equal(await p, null)
  assert.equal(w.snap(), afterDispose)
  assert.equal(w.storageData.get(STORAGE_KEY), storageBefore)
})

test('dispose 后 renameSession 失败不写 notice/storage', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.setRenameResult({ ok: false, error: { message: '冲突' } })
  const p = w.actions.renameSession('s1', '新名')
  w.controller.dispose()
  const afterDispose = w.snap()
  const storageBefore = w.storageData.get(STORAGE_KEY)
  assert.equal(await p, false)
  assert.equal(w.snap(), afterDispose)
  assert.equal(w.storageData.get(STORAGE_KEY), storageBefore)
})

// ---------------------------------------------------------------------------
// 宿主保真世界：retain/release 同步 publish list（zustand 同步通知），
// uiWorkspace.openSession 复刻宿主 replaceMain 的顺序：
//   先 retain 新会话 mainView（触发同步 sync），再 release 旧 mainView（再触发同步 sync）。
// 新旧主会话在间隙内同时 retainedBy.mainView > 0。
// ---------------------------------------------------------------------------
function makeHostWorld(options = {}) {
  const {
    narrow = false,
    initialCurrent = 'a',
    ready = true,
    retainBurstLimit = 50,
  } = options

  const storageData = new Map()
  const storage = {
    getItem(key) {
      return storageData.has(key) ? storageData.get(key) : null
    },
    setItem(key, value) {
      storageData.set(key, value)
    },
  }

  // 键顺序固定：旧主会话 a 排在后面才出现的 x/y/z 之前（模拟列表顺序）
  const byId = {}
  for (const id of ['a', 'x', 'y', 'z']) {
    byId[id] = { id, retainedBy: { mainView: 0 } }
  }
  const listListeners = new Set()
  let listSnapshot = { phase: ready ? 'ready' : 'loading', byId }
  function publishList() {
    listSnapshot = { phase: listSnapshot.phase, byId: { ...byId } }
    for (const fn of [...listListeners]) fn()
  }
  function notifyList() {
    publishList()
  }

  const retainCalls = []
  const releasedIds = []
  let liveRefs = 0
  const sessions = {
    list: {
      getSnapshot: () => listSnapshot,
      subscribe(fn) {
        listListeners.add(fn)
        return () => listListeners.delete(fn)
      },
    },
    retain(id, opts) {
      const source = opts?.source ?? 'unknown'
      const entry = byId[id] ?? (byId[id] = { id, retainedBy: {} })
      const next = (entry.retainedBy[source] ?? 0) + 1
      if (next > retainBurstLimit) {
        throw new Error(`retain storm: ${id}/${source} 未释放引用达到 ${next}`)
      }
      entry.retainedBy = { ...entry.retainedBy, [source]: next }
      retainCalls.push({ id, source })
      liveRefs += 1
      publishList()
      const ref = {
        id,
        opts,
        released: false,
        ready: Promise.resolve(),
        release() {
          if (ref.released) return
          ref.released = true
          liveRefs -= 1
          releasedIds.push(id)
          const cur = byId[id]
          if (cur) {
            cur.retainedBy = {
              ...cur.retainedBy,
              [source]: Math.max(0, (cur.retainedBy[source] ?? 0) - 1),
            }
          }
          publishList()
        },
      }
      return ref
    },
  }

  const wsListeners = new Set()
  const workspaces = {
    list: {
      getSnapshot: () => ({ archivedSessionIds: [] }),
      subscribe(fn) {
        wsListeners.add(fn)
        return () => wsListeners.delete(fn)
      },
    },
  }

  let tabsStateEnabled = false
  const tabs = {
    snapshot: () => ({ enabled: tabsStateEnabled }),
    enable(v) {
      tabsStateEnabled = v
    },
  }

  const openCalls = []
  let currentMain = initialCurrent
  let mainRef = sessions.retain(initialCurrent, { source: 'mainView' })
  let noopOpenSession = false
  let openSessionError = null
  const uiWorkspace = {
    openSession(id) {
      openCalls.push(id)
      if (openSessionError) throw openSessionError
      if (noopOpenSession) return
      const nextRef = sessions.retain(id, { source: 'mainView' })
      currentMain = id
      const prev = mainRef
      mainRef = nextRef
      prev?.release()
    },
  }

  const controller = createController({
    storage,
    isNarrow: () => narrow,
    sessions,
    uiWorkspace,
    workspaces,
    tabs,
    onSlotChange: () => {},
  })

  return {
    controller,
    actions: controller.actions,
    snap: () => controller.store.getSnapshot(),
    uiWorkspace,
    sessions,
    byId,
    storageData,
    retainCalls,
    releasedIds,
    openCalls,
    openSession: (id) => uiWorkspace.openSession(id),
    notifyList,
    setOpenSessionNoop(v) {
      noopOpenSession = v
    },
    setOpenSessionError(err) {
      openSessionError = err
    },
    get currentMain() {
      return currentMain
    },
    get liveRefs() {
      return liveRefs
    },
  }
}

test('宿主保真：同步通知下 start 不触发重入风暴（主会话只 retain 一次）', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  const splitCalls = w.retainCalls.filter(c => c.source === SPLIT_SOURCE)
  assert.equal(splitCalls.filter(c => c.id === 'a').length, 1, 'main 会话只应被 controller retain 一次')
  assert.equal(splitCalls.length, 1)
  const snap = w.snap()
  assert.deepEqual(snap.columns[0].sessions, ['a'])
  assert.equal(snap.refs.get('a').id, 'a')
  assert.equal(w.currentMain, 'a')
})

test('宿主保真：setCellSession 引入新会话时同步通知不产生重入风暴', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 'x')
  const snap = w.snap()
  assert.deepEqual(snap.columns.map(c => c.sessions), [['a'], ['x']])
  assert.equal(snap.refs.has('x'), true)
  const xSplitCalls = w.retainCalls.filter(c => c.id === 'x' && c.source === SPLIT_SOURCE)
  assert.equal(xSplitCalls.length, 1, '新会话 x 的 split 引用只应建立一次')
  assert.equal(w.currentMain, 'x')
})

test('宿主保真（竞态）：窗格选会话时 replaceMain 重叠间隙不把旧主 a 写回（bug 复现）', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  assert.deepEqual(w.snap().columns[0].sessions, ['a'])
  w.actions.setCellSession(0, 0, 'x')
  const snap = w.snap()
  assert.equal(snap.columns[0].sessions[0], 'x', '选中会话 x 不得被旧主 a 覆盖')
  assert.deepEqual(snap.active, { col: 0, row: 0 })
  assert.equal(snap.refs.has('x'), true, 'x 应被 controller 持有引用')
  assert.equal(snap.refs.has('a'), false, 'a 已不在格中应释放引用')
  assert.equal(w.currentMain, 'x')
  assert.equal(w.byId.a.retainedBy.mainView, 0)
  assert.equal(w.byId.x.retainedBy.mainView, 1)
})

test('宿主保真（侧栏路径）：宿主直接 openSession(x) 在间隙后写入激活格', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  assert.deepEqual(w.snap().columns[0].sessions, ['a'])
  w.openSession('x')
  const snap = w.snap()
  assert.equal(snap.columns[0].sessions[0], 'x')
  assert.equal(snap.refs.has('x'), true)
  assert.equal(snap.refs.has('a'), false)
  assert.deepEqual(snap.active, { col: 0, row: 0 })
  assert.equal(w.currentMain, 'x')
})

test('宿主保真：窗格快速切换 x→y 多格下不产生错格与漏引用', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 'x')
  let snap = w.snap()
  assert.deepEqual(snap.columns.map(c => c.sessions), [['a'], ['x']])
  assert.deepEqual(snap.active, { col: 1, row: 0 })
  assert.deepEqual([...snap.refs.keys()].sort(), ['a', 'x'])
  assert.equal(w.currentMain, 'x')
  w.actions.setCellSession(0, 0, 'y')
  snap = w.snap()
  assert.deepEqual(snap.columns.map(c => c.sessions), [['y'], ['x']])
  assert.deepEqual(snap.active, { col: 0, row: 0 })
  assert.deepEqual([...snap.refs.keys()].sort(), ['x', 'y'])
  assert.equal(w.currentMain, 'y')
  // 宿主连续快速切换（每次 replaceMain 都有重叠间隙）
  w.openSession('x')
  w.openSession('y')
  snap = w.snap()
  assert.deepEqual(snap.columns.map(c => c.sessions), [['y'], ['x']])
  assert.deepEqual(snap.active, { col: 0, row: 0 })
  assert.deepEqual([...snap.refs.keys()].sort(), ['x', 'y'])
  assert.equal(w.currentMain, 'y')
  assert.equal(w.byId.x.retainedBy.mainView, 0)
  assert.equal(w.byId.y.retainedBy.mainView, 1)
})

test('宿主保真：openSession 未保留目标时陈旧 internalMainId 被清除，后续宿主切主仍激活目标格', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.setOpenSessionNoop(true)
  w.actions.setCellSession(1, 0, 'x')
  assert.deepEqual(w.snap().columns.map(c => c.sessions), [['a'], ['x']])
  assert.equal(w.currentMain, 'a')
  w.setOpenSessionNoop(false)
  w.actions.activateCell(0, 0)
  assert.deepEqual(w.snap().active, { col: 0, row: 0 })
  // 宿主把 x 设为主会话：陈旧标记若残留，会走 internal 分支跳过 openSession(state, x)，
  // 导致激活格不会切到 x 所在格。
  w.openSession('x')
  const snap = w.snap()
  assert.deepEqual(snap.columns.map(c => c.sessions), [['a'], ['x']])
  assert.deepEqual(snap.active, { col: 1, row: 0 }, '宿主切到 x 后应激活 x 所在格')
  assert.equal(w.currentMain, 'x')
  assert.deepEqual([...snap.refs.keys()].sort(), ['a', 'x'])
})

test('宿主保真：openSession 抛错不裸抛，已改状态同步发布并记录 notice', async () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  const err = new Error('host open failed')
  w.setOpenSessionError(err)
  assert.doesNotThrow(() => w.actions.setCellSession(0, 0, 'x'))
  let snap = w.snap()
  assert.equal(snap.columns[0].sessions[0], 'x', '状态变更仍须同步发布')
  assert.equal(snap.refs.has('x'), true, '新格会话须被 retain')
  assert.match(snap.notice, /host open failed/)
  assert.equal(w.currentMain, 'a')
  await sleep(120)
  assert.equal(JSON.parse(w.storageData.get(STORAGE_KEY)).columns[0].sessions[0], 'x', '已改状态须落盘')
  // 宿主随后正常把 x 设为主会话，控制器应完成同步且不残留旧标记
  w.setOpenSessionError(null)
  w.openSession('x')
  snap = w.snap()
  assert.equal(snap.columns[0].sessions[0], 'x')
  assert.deepEqual(snap.active, { col: 0, row: 0 })
  assert.deepEqual([...snap.refs.keys()], ['x'])
  assert.equal(w.currentMain, 'x')
  assert.equal(w.byId.x.retainedBy.mainView, 1)
})


test('createSessionInWorkspace：调用宿主 connectWorkspace 并在当前窗格打开新会话', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.equal(w.snap().columns[1].sessions[0], null)
  const id = await w.actions.createSessionInWorkspace(1, 0, 'ws-1')
  assert.equal(id, 's4')
  assert.deepEqual(w.connectCalls, ['ws-1'])
  assert.equal(w.snap().columns[1].sessions[0], 's4')
  assert.deepEqual(w.snap().active, { col: 1, row: 0 })
  assert.ok(w.openCalls.includes('s4'), '新会话须经 uiWorkspace.openSession 打开')
  assert.ok(w.retainCalls.some(c => c.id === 's4' && c.opts.source === SPLIT_SOURCE), '新会话须 retain 引用')
})

test('createSessionInWorkspace：宿主失败时保留布局并记录 notice', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.setConnectError(new Error('no access'))
  const id = await w.actions.createSessionInWorkspace(1, 0, 'ws-1')
  assert.equal(id, null)
  assert.equal(w.snap().columns[1].sessions[0], null)
  assert.match(w.snap().notice, /no access/)
})

test('新建会话失败后，列表同步不会立刻清掉 notice（用户可读到错误）', async () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.setConnectError(new Error('session create failed: attach'))
  await w.actions.createSessionInWorkspace(1, 0, 'ws-1')
  assert.match(w.snap().notice, /attach/)
  w.notifyList()
  w.setCurrent('s2')
  assert.match(w.snap().notice, /attach/, '同步后错误提示仍应保留')
})

test('notice 在 NOTICE_TTL_MS 后自动清除', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
  try {
    const w = makeWorld({ narrow: false, current: 's1' })
    w.controller.start()
    w.setConnectError(new Error('no access'))
    await w.actions.createSessionInWorkspace(1, 0, 'ws-1')
    assert.match(w.snap().notice, /no access/)
    mock.timers.tick(NOTICE_TTL_MS - 1)
    assert.match(w.snap().notice, /no access/, 'TTL 未到前不应清除')
    mock.timers.tick(1)
    assert.equal(w.snap().notice, '')
    w.controller.dispose()
  } finally {
    mock.timers.reset()
  }
})

test('dismissNotice 取消自动清除定时器，不再重复发布', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
  try {
    const w = makeWorld({ narrow: false, current: 's1' })
    w.controller.start()
    w.setConnectError(new Error('no access'))
    await w.actions.createSessionInWorkspace(1, 0, 'ws-1')
    let publishes = 0
    w.controller.store.subscribe(() => { publishes += 1 })
    w.actions.dismissNotice()
    const afterDismiss = publishes
    assert.equal(w.snap().notice, '')
    mock.timers.tick(NOTICE_TTL_MS + 10)
    assert.equal(publishes, afterDismiss, 'dismiss 后过期定时器不应再发布')
    w.controller.dispose()
  } finally {
    mock.timers.reset()
  }
})

test('合并竖线关闭当前主会话所在列后，宿主主会话切到保留窗格的会话', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 'x')
  assert.deepEqual(w.snap().columns.map(c => c.sessions), [['a'], ['x']])
  assert.equal(w.currentMain, 'x')
  w.actions.removeVertical(0, 'left')
  const snap = w.snap()
  assert.equal(snap.columns.length, 1)
  assert.deepEqual(snap.columns[0].sessions, ['a'])
  assert.equal(w.currentMain, 'a', '宿主主会话须切到窗格中仍可见的会话')
  assert.equal(w.openCalls.at(-1), 'a')
  assert.equal(w.byId.a.retainedBy.mainView, 1)
  assert.equal(w.byId.x.retainedBy.mainView, 0)
})

test('合并横线关闭当前主会话所在行后，宿主主会话切到保留行的会话', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.actions.addHorizontal(0, 0.5)
  w.actions.setCellSession(0, 0, 'x')
  assert.deepEqual(w.snap().columns[0].sessions, ['x', 'a'])
  assert.equal(w.currentMain, 'x')
  w.actions.removeHorizontal(0, 0, 1)
  const snap = w.snap()
  assert.deepEqual(snap.columns[0].sessions, ['a'])
  assert.equal(w.currentMain, 'a')
  assert.equal(w.openCalls.at(-1), 'a')
})

test('合并关闭被宿主选中的会话后，从宿主侧栏重新选择该会话会显示到激活窗格', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 'x')
  w.actions.removeVertical(0, 'left')
  assert.equal(w.currentMain, 'a')
  w.openSession('x')
  const snap = w.snap()
  assert.deepEqual(snap.columns.map(c => c.sessions), [['x']])
  assert.equal(snap.active.col, 0)
  assert.equal(w.currentMain, 'x')
  assert.equal(w.byId.x.retainedBy.mainView, 1)
})

test('合并竖线关闭非当前主会话列时不重复切换宿主主会话', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 'x')
  w.openSession('a')
  assert.equal(w.currentMain, 'a')
  const callsBefore = w.openCalls.length
  w.actions.removeVertical(0, 'left')
  assert.equal(w.currentMain, 'a')
  assert.equal(w.openCalls.length, callsBefore, '当前主会话仍在窗格中时不应再次 openSession')
  assert.equal(w.byId.a.retainedBy.mainView, 1)
  assert.equal(w.byId.x.retainedBy.mainView, 0)
})

test('notify 写入 notice 并按 TTL 自动清除', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
  try {
    const w = makeWorld({ narrow: false, current: 's1' })
    w.controller.start()
    w.actions.notify('该会话已在其它窗格')
    assert.equal(w.snap().notice, '该会话已在其它窗格')
    mock.timers.tick(NOTICE_TTL_MS - 1)
    assert.equal(w.snap().notice, '该会话已在其它窗格')
    mock.timers.tick(1)
    assert.equal(w.snap().notice, '')
  } finally {
    mock.timers.reset()
  }
})

test('closeCell 关闭单格列：释放被关闭会话引用、同步宿主主会话并提示', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 'x')
  assert.equal(w.currentMain, 'x')
  const refX = w.snap().refs.get('x')
  w.actions.closeCell(1, 0)
  const snap = w.snap()
  assert.equal(snap.columns.length, 1)
  assert.deepEqual(snap.columns[0].sessions, ['a'])
  assert.equal(snap.refs.has('x'), false)
  assert.equal(refX.released, true)
  assert.equal(w.currentMain, 'a')
  assert.equal(w.openCalls.at(-1), 'a')
  assert.ok(String(snap.notice || '').includes('会话仍在左侧'), '关闭含会话窗格须提示会话仍在左侧列表')
})
test('closeCell 关闭多行窗格：保留同列其它行并同步主会话', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.actions.addHorizontal(0, 0.5)
  w.actions.setCellSession(0, 0, 'x')
  assert.equal(w.currentMain, 'x')
  w.actions.closeCell(0, 0)
  const snap = w.snap()
  assert.deepEqual(snap.columns[0].sessions, ['a'])
  assert.equal(snap.columns[0].splits.length, 0)
  assert.equal(w.currentMain, 'a')
  assert.equal(snap.refs.has('x'), false)
})


test('审计回归：disable 期间宿主切主会话，enable 后该会话进入分屏', () => {
  const w = makeWorld({ current: 's1' })
  w.controller.start()
  assert.deepEqual(w.snap().columns.flatMap(c => c.sessions).filter(Boolean), ['s1'])
  w.actions.disable()
  w.setCurrent('s2')
  w.actions.enable()
  const cells = w.snap().columns.flatMap(c => c.sessions).filter(Boolean)
  assert.ok(cells.includes('s2'), '重新启用须把宿主当前主会话纳入分屏')
  assert.equal(w.current, 's2')
})

test('审计回归：tabs 未加载时 disable 保留 tabsSaved，加载后自动恢复', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  try {
    const w = makeWorld({ tabsEnabled: true, tabsLoaded: true })
    w.controller.start()
    assert.equal(w.tabsEnabled, false)
    assert.equal(w.snap().tabsSaved, true)
    w.setTabsLoaded(false)
    w.actions.disable()
    assert.equal(w.snap().tabsSaved, true, 'tabs 未加载时不得清 tabsSaved')
    w.setTabsLoaded(true)
    mock.timers.tick(2100)
    assert.equal(w.tabsEnabled, true, 'tabs 重新加载后须恢复多标签')
    assert.equal(w.snap().tabsSaved, false)
  } finally {
    mock.timers.reset()
  }
})

test('审计回归：createSessionInWorkspace await 期间布局变化不静默丢失', async () => {
  const w = makeWorld({ current: 's1' })
  w.controller.start()
  const p = w.actions.createSessionInWorkspace(1, 0, 'ws-1')
  w.actions.closeCell(1, 0)
  const id = await p
  assert.equal(id, 's4')
  const cells = w.snap().columns.flatMap(c => c.sessions)
  assert.ok(cells.includes('s4'), '目标格失效时新会话应放入可用窗格')
})

test('审计回归：相同文案 notice 再次 notify 重置 TTL', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  try {
    const w = makeWorld()
    w.controller.start()
    w.actions.notify('同一错误')
    mock.timers.tick(6000)
    w.actions.notify('同一错误')
    assert.equal(w.snap().notice, '同一错误')
    mock.timers.tick(6000)
    assert.equal(w.snap().notice, '同一错误', '相同文案须重置 8s TTL')
    mock.timers.tick(3000)
    assert.equal(w.snap().notice, '')
  } finally {
    mock.timers.reset()
  }
})

test('审计回归：closeCell 宿主 openSession 失败时错误提示不被信息提示覆盖', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 'x')
  assert.equal(w.currentMain, 'x')
  w.setOpenSessionError(new Error('host open failed'))
  w.actions.closeCell(1, 0)
  assert.equal(w.currentMain, 'x')
  assert.match(String(w.snap().notice), /host open failed/)
})

test('审计回归：resetLayout 后同步宿主主会话到可见窗格', () => {
  const w = makeHostWorld({ initialCurrent: 'a' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 'x')
  assert.equal(w.currentMain, 'x')
  w.setOpenSessionError(new Error('fail'))
  w.actions.activateCell(0, 0)
  assert.equal(w.currentMain, 'x')
  w.setOpenSessionError(null)
  w.actions.resetLayout()
  assert.equal(w.currentMain, 'a')
})


test('资源回收：tabs 未加载重试有上限（约 30s 后停止轮询）', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  try {
    const w = makeWorld({ tabsEnabled: true, tabsLoaded: true })
    w.controller.start()
    w.setTabsLoaded(false)
    w.actions.disable()
    // node:test 的 tick 不执行 tick 期间新排的定时器，逐 2s 推进模拟 15 次重试
    for (let i = 0; i < 20; i += 1) mock.timers.tick(2000)
    const calls = w.tabsSnapshotCalls
    for (let i = 0; i < 10; i += 1) mock.timers.tick(2000)
    assert.equal(w.tabsSnapshotCalls, calls, '重试停止后不得继续轮询 tabs')
  } finally {
    mock.timers.reset()
  }
})

test('资源回收：disable 清理待执行的 tabs 重试与恢复定时器', () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  try {
    const w = makeWorld({ tabsEnabled: true, tabsLoaded: true })
    w.controller.start()
    w.actions.disable()
    const after = w.tabsSnapshotCalls
    mock.timers.tick(3000)
    assert.equal(w.tabsSnapshotCalls, after, '停用后原 tabs 重试定时器不得再触发')
    assert.equal(w.tabsEnabled, true, 'tabs 已加载时 disable 应立即恢复多标签')
  } finally {
    mock.timers.reset()
  }
})


test('聚焦模式只保留聚焦会话引用：释放其余会话，退出恢复', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 's2')
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s1', 's2'])
  // 聚焦 col0（s1）：UI 进入聚焦前会 activateCell(0,0)，宿主主会话切到 s1
  w.actions.activateCell(0, 0)
  w.actions.setFocusedCell(0, 0)
  assert.deepEqual([...w.snap().refs.keys()], ['s1'], '聚焦时非聚焦会话引用须释放')
  assert.ok(w.releasedIds.includes('s2'), 's2 的引用须 release（触发会话历史 teardown）')
  // 聚焦 col1（s2）
  w.actions.activateCell(1, 0)
  w.actions.setFocusedCell(1, 0)
  assert.deepEqual([...w.snap().refs.keys()], ['s2'])
  assert.ok(w.releasedIds.includes('s1'))
  w.actions.clearFocusedCell()
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s1', 's2'], '退出聚焦须重新保留全部窗格会话')
})

test('聚焦切换/非法聚焦不误清、disable 清除聚焦状态', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 's2')
  w.actions.activateCell(0, 0)
  w.actions.setFocusedCell(1, 0)
  // 聚焦 col1 的 s2：s1 释放（mainView 仍持有 s1 的情形由宿主处理）
  assert.deepEqual([...w.snap().refs.keys()], ['s2'])
  w.actions.setFocusedCell(0, 1) // 非法 row：无操作
  assert.deepEqual([...w.snap().refs.keys()], ['s2'])
  w.actions.disable()
  w.actions.enable()
  const cells = w.snap().columns.flatMap(c => c.sessions).filter(Boolean)
  assert.ok(cells.includes('s2') || cells.includes('s1'))
  // disable 后聚焦状态已清除：重新启用保留网格内会话
  assert.ok(w.snap().refs.size >= 1, '重新启用后应重新 retain 网格内会话')
})

test('聚焦空窗格（聚焦格 null）释放全部 split 引用', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  // 默认 2 列：col0 s1，col1 空
  assert.deepEqual([...w.snap().refs.keys()], ['s1'])
  w.actions.setFocusedCell(1, 0)
  assert.deepEqual([...w.snap().refs.keys()], [], '聚焦空窗格时仅保留聚焦格（无会话）→ split 引用全部释放')
  w.actions.clearFocusedCell()
  assert.deepEqual([...w.snap().refs.keys()], ['s1'])
})


test('后台标签释放：只保留 keep 集合会话引用，切回/禁用恢复', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 's2')
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s1', 's2'])
  w.actions.setBackgroundKeep(['0:0'])
  assert.deepEqual([...w.snap().refs.keys()], ['s1'], '后台释放只保留 keep 集合中的会话引用')
  assert.ok(w.releasedIds.includes('s2'), '非保留会话 s2 须 release（触发 DSH 会话历史 teardown）')
  w.actions.setBackgroundKeep(['0:0', '1:0'])
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s1', 's2'], 'keep 集合加入运行/待确认格后须重新 retain')
  w.actions.setBackgroundKeep([])
  assert.deepEqual([...w.snap().refs.keys()], [], 'keep 为空（无激活/运行会话）时 release 全部 split 引用')
  w.actions.setBackgroundKeep(['0:0', '1:0'])
  w.actions.clearBackgroundKeep()
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s1', 's2'], '回前台清后台释放须恢复全部会话引用')
  w.actions.setBackgroundKeep(['0:0'])
  assert.deepEqual([...w.snap().refs.keys()], ['s1'])
  w.actions.disable()
  w.actions.enable()
  assert.ok(w.snap().refs.size >= 1 && w.snap().refs.size <= 2)
})

test('后台释放与聚焦优先级：聚焦优先，退出聚焦回后台 keep，非法 keep 忽略', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 's2')
  w.actions.activateCell(0, 0)
  w.actions.setBackgroundKeep(['0:0', 'bad', '1:x'])
  assert.deepEqual([...w.snap().refs.keys()], ['s1'], '非法 keep 键须被忽略')
  w.actions.setFocusedCell(0, 0)
  assert.deepEqual([...w.snap().refs.keys()], ['s1'])
  w.actions.activateCell(1, 0)
  w.actions.setFocusedCell(1, 0)
  assert.deepEqual([...w.snap().refs.keys()], ['s2'], '聚焦优先于后台 keep（只保留聚焦格）')
  assert.ok(w.releasedIds.includes('s1'))
  w.actions.clearFocusedCell()
  assert.deepEqual([...w.snap().refs.keys()], ['s1'], '退出聚焦后回到后台 keep 集合（只保留 0:0）')
  w.actions.clearBackgroundKeep()
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s1', 's2'])
})

test('Star 引导：dismissStarGuide action 关闭并持久化，disable 保留字段', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.equal(w.snap().starGuideOff, false)
  assert.equal(typeof w.actions.dismissStarGuide, 'function')
  w.actions.dismissStarGuide()
  assert.equal(w.snap().starGuideOff, true)
  w.controller.flushPersist()
  const persisted = JSON.parse(w.storageData.get(STORAGE_KEY))
  assert.equal(persisted.starGuideOff, true, '关闭状态须持久化')
  w.actions.disable()
  assert.equal(w.snap().starGuideOff, true, 'disable 不得清掉引导关闭状态')
})

test('节能模式：关闭时聚焦/后台释放不生效（保留全部引用），重开恢复过滤', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  w.actions.setCellSession(1, 0, 's2')
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s1', 's2'])
  w.actions.setEcoMode(false)
  assert.equal(w.snap().ecoMode, false)
  w.actions.setFocusedCell(0, 0)
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s1', 's2'], '节能关闭时聚焦不得释放其余会话')
  w.actions.setBackgroundKeep(['0:0'])
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s1', 's2'], '节能关闭时后台 keep 不得释放会话')
  w.actions.clearFocusedCell()
  w.actions.clearBackgroundKeep()
  w.actions.setEcoMode(true)
  w.actions.setFocusedCell(0, 0)
  assert.deepEqual([...w.snap().refs.keys()], ['s1'], '节能重开后聚焦过滤恢复')
  assert.ok(w.releasedIds.includes('s2'))
})

test('+ 新建会话：startNewSession 调宿主 startSession，新空白会话落入激活格（替换旧会话）', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.deepEqual(w.snap().columns[0].sessions, ['s1'])
  w.actions.startNewSession()
  assert.deepEqual(w.startSessionCalls, [true])
  assert.deepEqual(w.snap().columns[0].sessions, ['s9'], '新空白会话须落入激活格')
  assert.ok(!w.snap().columns.some(c => c.sessions.includes('s1')), '旧会话离开分屏但仍在宿主列表')
  assert.deepEqual([...w.snap().refs.keys()].sort(), ['s9'])
})

test('+ 新建会话：uiWorkspace 无 startSession 时只写 notice 不崩', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  const saved = w.uiWorkspace.startSession
  delete w.uiWorkspace.startSession
  try {
    w.actions.startNewSession()
    assert.equal(w.snap().columns[0].sessions[0], 's1')
    assert.match(String(w.snap().notice || ''), /不可用/)
  } finally { w.uiWorkspace.startSession = saved }
})

test('方案 C：enterNative(focus) 切宿主主会话并可退出；exit 后不动布局', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.equal(w.controller.native.getSnapshot().active, false)
  w.openCalls.length = 0
  w.actions.enterNative('focus', 's2')
  assert.deepEqual(w.controller.native.getSnapshot(), { active: true, reason: 'focus', sid: 's2' })
  assert.deepEqual(w.openCalls, ['s2'], '目标非宿主主会话时须切主会话')
  w.openCalls.length = 0
  w.actions.enterNative('focus', 's2')
  assert.deepEqual(w.openCalls, [], '已是宿主主会话时不重复切换')
  w.actions.exitNative()
  assert.equal(w.controller.native.getSnapshot().active, false)
  assert.equal(w.snap().enabled, true, '退出原生不改分屏启用状态')
})

test('方案 C：多格→单格自动进入原生单会话；退出后不再立即重入；再变多格后重新布防', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  assert.equal(w.controller.native.getSnapshot().active, false, '默认多格不自动进入')
  w.actions.resetLayout('s1') // → 1 格
  const n = w.controller.native.getSnapshot()
  assert.deepEqual({ active: n.active, reason: n.reason, sid: n.sid }, { active: true, reason: 'single', sid: 's1' })
  w.actions.exitNative()
  assert.equal(w.controller.native.getSnapshot().active, false)
  // 仍一格：再触发 commit 也不自动重入
  w.actions.setInputHeight(160)
  assert.equal(w.controller.native.getSnapshot().active, false, '退出后同为一格不再自动重入')
  // 变多格（重新布防）再变回一格 → 再次自动进入
  w.actions.addVertical(0.5) // 2 格
  assert.equal(w.controller.native.getSnapshot().active, false)
  w.actions.removeVertical(0) // 合并为 1 格
  const n2 = w.controller.native.getSnapshot()
  assert.equal(n2.active, true, '多格→单格须再次自动进入')
  assert.equal(n2.reason, 'single')
})

test('方案 C：窄屏关闭启用分屏（单格）不自动进入原生单会话', () => {
  const w = makeWorld({ narrow: true, current: 's1' })
  w.controller.start()
  assert.equal(w.snap().enabled, false)
  w.actions.enable()
  assert.equal(w.snap().enabled, true)
  assert.equal(w.controller.native.getSnapshot().active, false, '启用后仍单格不自动原生')
})

test('方案 C：启动时已保存单格+会话 → 自动进入原生单会话；disable 清除原生且保留布局', () => {
  const initial = JSON.stringify({
    version: 2, enabled: true, vertical: [],
    columns: [{ splits: [], sessions: ['s1'] }],
    active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140,
    headerStyle: 'bar', strongFocus: true, haloLevel: 50,
  })
  const w = makeWorld({ narrow: false, current: 's1', initialStorage: initial })
  w.controller.start()
  const n = w.controller.native.getSnapshot()
  assert.deepEqual({ active: n.active, reason: n.reason, sid: n.sid }, { active: true, reason: 'single', sid: 's1' })
  w.actions.disable()
  assert.equal(w.controller.native.getSnapshot().active, false, 'disable 须清除原生单会话')
  assert.equal(w.snap().enabled, false)
  assert.deepEqual(w.snap().columns[0].sessions, ['s1'], 'disable 保留布局')
})

test('方案 C：单格空窗格选入会话后自动进入原生单会话', () => {
  const w = makeWorld({ narrow: false, current: 's1' })
  w.controller.start()
  // 默认 2 列：[s1] + [null]；关闭含 s1 的列 → 只剩一格空窗格
  w.actions.closeCell(0, 0)
  assert.deepEqual(w.snap().columns[0].sessions, [null], '应为单格空窗格')
  assert.equal(w.controller.native.getSnapshot().active, false, '单格空窗格无会话不进入原生')
  w.actions.setCellSession(0, 0, 's2')
  const n = w.controller.native.getSnapshot()
  assert.deepEqual({ active: n.active, reason: n.reason, sid: n.sid }, { active: true, reason: 'single', sid: 's2' })
})
