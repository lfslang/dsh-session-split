import test from 'node:test'
import assert from 'node:assert/strict'
import { STORAGE_KEY, NARROW_QUERY, SPLIT_SOURCE, STATE_VERSION, MAX_VERTICAL, MAX_COLUMNS, MAX_HORIZONTAL, MAX_CELLS, INPUT_HEIGHT_MIN, INPUT_HEIGHT_MAX, INPUT_HEIGHT_DEFAULT, INPUT_HEIGHT_STEP, HEADER_STYLES, HEADER_STYLE_DEFAULT, MIN_FRACTION, isValidSessionId, isFraction, defaultState, parseState, serializeState, setEnabled, setInputHeight, setHeaderStyle, setStrongFocus, setHaloLevel, addVertical, moveVertical, removeVertical, addHorizontal, moveHorizontal, removeHorizontal, closeCell, setCellSession, activateCell, openSession, ensureCurrentCell, pruneSessions, resetLayout, allCells, cellCount, setVertical, dismissStarGuide, setEcoMode, paneHeroPhase } from '../src/core.mjs'

const col = (splits, sessions) => ({ splits, sessions })

test('constants', () => {
  assert.equal(STORAGE_KEY, 'dsh-session-split.v1')
  assert.equal(NARROW_QUERY, '(max-width: 1023px)')
  assert.equal(SPLIT_SOURCE, 'sessionSplit')
  assert.equal(STATE_VERSION, 2)
  assert.equal(MAX_VERTICAL, 5)
  assert.equal(MAX_COLUMNS, 6)
  assert.equal(MAX_HORIZONTAL, 5)
  assert.equal(MAX_CELLS, 36)
  assert.equal(INPUT_HEIGHT_MIN, 96)
  assert.equal(INPUT_HEIGHT_MAX, 420)
  assert.equal(INPUT_HEIGHT_DEFAULT, 140)
  assert.equal(INPUT_HEIGHT_STEP, 8)
  assert.deepEqual([...HEADER_STYLES], ['bar', 'underline', 'card', 'pill', 'minimal'])
  assert.equal(HEADER_STYLE_DEFAULT, 'bar')
})
test('isValidSessionId / isFraction', () => { assert.equal(isValidSessionId('abc'), true); assert.equal(isValidSessionId(''), false); assert.equal(isValidSessionId('a\u0001b'), false); assert.equal(isValidSessionId('x'.repeat(513)), false); assert.equal(isFraction(0.5), true); assert.equal(isFraction(0), false); assert.equal(isFraction(1), false); assert.equal(isFraction(NaN), false) })
test('defaults', () => {
  assert.deepEqual(defaultState({ narrow: false }), { version: 2, enabled: true, vertical: [0.5], columns: [{ splits: [], sessions: [null] }, { splits: [], sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar', strongFocus: true, haloLevel: 50, starGuideOff: false, ecoMode: true })
  assert.deepEqual(defaultState({ narrow: true }), { version: 2, enabled: false, vertical: [], columns: [{ splits: [], sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar', strongFocus: true, haloLevel: 50, starGuideOff: false, ecoMode: true })
})
test('parse roundtrip + invalid fallback', () => {
  const s = { version: 2, enabled: false, vertical: [0.3, 0.7], columns: [{ splits: [], sessions: ['a'] }, { splits: [0.4], sessions: ['b', 'c'] }, { splits: [], sessions: [null] }], active: { col: 1, row: 1 }, tabsSaved: true, inputHeight: 200, headerStyle: 'pill', strongFocus: true, haloLevel: 50, starGuideOff: false, ecoMode: true }
  assert.deepEqual(parseState(serializeState(s), { narrow: false }), s)
  assert.deepEqual(parseState('bad', { narrow: true }), defaultState({ narrow: true }))
  assert.deepEqual(parseState(JSON.stringify({ version: 2, vertical: [0.8, 0.2] }), { narrow: false }), defaultState({ narrow: false }))
  assert.deepEqual(parseState(JSON.stringify({ version: 2, vertical: [], columns: [{ splits: [], sessions: ['a', 'b'] }] }), { narrow: false }), defaultState({ narrow: false }))
  const dup = parseState(JSON.stringify({ version: 2, vertical: [], columns: [{ splits: [0.5], sessions: ['a', 'a'] }], active: { col: 5, row: 1 } }), { narrow: false })
  assert.deepEqual(dup.columns[0].sessions, ['a', null]); assert.deepEqual(dup.active, { col: 0, row: 0 })
})
test('parseState v1 旧存储迁移到 v2（split → splits）', () => {
  const old = { version: 1, enabled: false, vertical: [0.3], columns: [{ splits: undefined, split: null, sessions: ['a'] }, { split: 0.4, sessions: ['b', 'c'] }], active: { col: 1, row: 1 }, tabsSaved: true, inputHeight: 200, headerStyle: 'pill' }
  const raw = JSON.stringify({ version: 1, enabled: false, vertical: [0.3], columns: [{ split: null, sessions: ['a'] }, { split: 0.4, sessions: ['b', 'c'] }], active: { col: 1, row: 1 }, tabsSaved: true, inputHeight: 200, headerStyle: 'pill' })
  const migrated = parseState(raw, { narrow: false })
  assert.equal(migrated.version, 2)
  assert.deepEqual(migrated.vertical, [0.3])
  assert.deepEqual(migrated.columns, [{ splits: [], sessions: ['a'] }, { splits: [0.4], sessions: ['b', 'c'] }])
  assert.deepEqual(migrated.active, { col: 1, row: 1 })
  assert.equal(migrated.enabled, false)
  assert.equal(migrated.tabsSaved, true)
  assert.equal(migrated.inputHeight, 200)
  assert.equal(migrated.headerStyle, 'pill')
  // v1 非法结构仍回退默认
  assert.deepEqual(parseState(JSON.stringify({ version: 1, vertical: [], columns: [{ split: 0.5, sessions: ['a'] }] }), { narrow: false }), defaultState({ narrow: false }))
  assert.deepEqual(parseState(JSON.stringify({ version: 1, vertical: [], columns: [{ split: null, sessions: ['a', 'b'] }] }), { narrow: false }), defaultState({ narrow: false }))
  // v2 结构用 split 字段（旧字段）不被接受
  assert.deepEqual(parseState(JSON.stringify({ version: 2, vertical: [], columns: [{ split: null, sessions: ['a'] }] }), { narrow: false }), defaultState({ narrow: false }))
  // 旧 state 变量仅用于编译检查
  assert.equal(typeof old, 'object')
})
test('parseState v2 校验 splits：递增、上限、长度、非法回退', () => {
  const base = { version: 2, enabled: true, vertical: [], active: { col: 0, row: 0 }, tabsSaved: false }
  const parse = (splits, sessions) => parseState(JSON.stringify({ ...base, columns: [{ splits, sessions }] }), { narrow: false })
  // 合法：5 条横线（6 行）
  const ok = parse([0.1, 0.3, 0.5, 0.7, 0.9], ['a', 'b', 'c', 'd', 'e', 'f'])
  assert.deepEqual(ok.columns[0].splits, [0.1, 0.3, 0.5, 0.7, 0.9])
  assert.equal(ok.columns[0].sessions.length, 6)
  // 超过 5 条横线 → default
  assert.deepEqual(parse([0.1, 0.2, 0.3, 0.4, 0.5, 0.6], ['a', 'b', 'c', 'd', 'e', 'f', 'g']), defaultState({ narrow: false }))
  // 非递增 → default
  assert.deepEqual(parse([0.5, 0.5], ['a', 'b', 'c']), defaultState({ narrow: false }))
  assert.deepEqual(parse([0.6, 0.4], ['a', 'b', 'c']), defaultState({ narrow: false }))
  // sessions 长度 ≠ splits+1 → default
  assert.deepEqual(parse([0.5], ['a', 'b', 'c']), defaultState({ narrow: false }))
  assert.deepEqual(parse([0.5], ['a']), defaultState({ narrow: false }))
  // 非 fraction / 非数组 → default
  assert.deepEqual(parse([0], ['a', 'b']), defaultState({ narrow: false }))
  assert.deepEqual(parse('x', ['a']), defaultState({ narrow: false }))
})
test('parseState v1 仍限制竖线 ≤ 5、列 = 竖线+1', () => {
  const cols = (n) => Array.from({ length: n }, () => ({ split: null, sessions: [null] }))
  const sixCols = parseState(JSON.stringify({ version: 1, vertical: [0.1, 0.2, 0.3, 0.4, 0.5], columns: cols(6) }), { narrow: false })
  assert.equal(sixCols.version, 2)
  assert.equal(sixCols.vertical.length, 5)
  assert.equal(sixCols.columns.length, 6)
  assert.deepEqual(parseState(JSON.stringify({ version: 1, vertical: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6], columns: cols(7) }), { narrow: false }), defaultState({ narrow: false }))
  assert.deepEqual(parseState(JSON.stringify({ version: 1, vertical: [0.1], columns: cols(3) }), { narrow: false }), defaultState({ narrow: false }))
})
test('inputHeight: default, parse 缺省/非法/clamp/round, setInputHeight 同值与非法', () => {
  const base = { version: 2, enabled: true, vertical: [], columns: [{ splits: [], sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false }
  const raw = (inputHeight) => JSON.stringify({ ...base, inputHeight })
  assert.equal(parseState(JSON.stringify(base), { narrow: false }).inputHeight, 140)
  for (const bad of ['200', null, true, {}, []]) {
    assert.equal(parseState(raw(bad), { narrow: false }).inputHeight, 140, `非法 inputHeight ${JSON.stringify(bad)} → 140`)
  }
  assert.equal(parseState(raw(99.6), { narrow: false }).inputHeight, 100)
  assert.equal(parseState(raw(50), { narrow: false }).inputHeight, 96)
  assert.equal(parseState(raw(999), { narrow: false }).inputHeight, 420)
  assert.equal(parseState(raw(420), { narrow: false }).inputHeight, 420)
  assert.equal(parseState(raw(96), { narrow: false }).inputHeight, 96)

  const state = { ...base, inputHeight: 140 }
  assert.equal(setInputHeight(state, 140), state)
  assert.equal(setInputHeight(state, 140.4), state)
  assert.equal(setInputHeight(state, '200'), state)
  assert.equal(setInputHeight(state, NaN), state)
  assert.equal(setInputHeight(state, Infinity), state)
  assert.equal(setInputHeight(state, null), state)
  const up = setInputHeight(state, 200.6)
  assert.equal(up.inputHeight, 201)
  assert.equal(setInputHeight(state, 10).inputHeight, 96)
  assert.equal(setInputHeight(state, 999).inputHeight, 420)
  assert.equal(JSON.parse(serializeState(up)).inputHeight, 201)
})
test('headerStyle: default, parse 缺省/非法/合法, setHeaderStyle 同值/非法, resetLayout 保留', () => {
  const base = { version: 2, enabled: true, vertical: [], columns: [{ splits: [], sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140 }
  const raw = (headerStyle) => JSON.stringify({ ...base, headerStyle })
  assert.equal(parseState(JSON.stringify(base), { narrow: false }).headerStyle, 'bar')
  for (const bad of ['foo', '', null, 123, true, {}]) {
    assert.equal(parseState(raw(bad), { narrow: false }).headerStyle, 'bar', `非法 headerStyle ${JSON.stringify(bad)} → bar`)
  }
  for (const style of HEADER_STYLES) {
    assert.equal(parseState(raw(style), { narrow: false }).headerStyle, style)
  }
  const state = { ...base, headerStyle: 'underline' }
  assert.equal(setHeaderStyle(state, 'underline'), state)
  assert.equal(setHeaderStyle(state, 'bogus'), state)
  assert.equal(setHeaderStyle(state, null), state)
  assert.equal(setHeaderStyle(state, 1), state)
  const next = setHeaderStyle(state, 'card')
  assert.equal(next.headerStyle, 'card')
  assert.notEqual(next, state)
  assert.equal(JSON.parse(serializeState(next)).headerStyle, 'card')
  const r = resetLayout({ ...state, headerStyle: 'pill', vertical: [0.5], columns: [{ splits: [], sessions: ['a'] }, { splits: [], sessions: [null] }] }, 'a')
  assert.equal(r.headerStyle, 'pill')
})
test('addVertical 压缩既有列、右侧追加空列、继承最右列 splits、max 5 条', () => {
  let s = defaultState({ narrow: false })
  s = setCellSession(s, 0, 0, 's1')
  s = addHorizontal(s, 0, 0.4)
  s = setCellSession(s, 0, 1, 's2')
  const n = addVertical(s, 0.25)
  assert.deepEqual(n.vertical, [0.125, 0.25])
  assert.deepEqual(n.columns, [
    { splits: [0.4], sessions: [null, 's2'] },
    { splits: [], sessions: [null] },
    { splits: [], sessions: [null] },
  ])
  assert.deepEqual(n.active, { col: 0, row: 1 })
  // 加满 5 条竖线（6 列）
  let full = defaultState({ narrow: false })
  for (const f of [0.9, 0.9, 0.9, 0.9]) {
    const next = addVertical(full, f)
    assert.notEqual(next, full, '未到上限应可加')
    full = next
  }
  assert.equal(full.vertical.length, MAX_VERTICAL)
  assert.equal(full.columns.length, MAX_COLUMNS)
  assert.equal(addVertical(full, 0.5), full)
  assert.equal(addVertical(s, 1), s)
  assert.equal(addVertical(s, 0), s)
})
test('addVertical 压缩结果夹紧到 MIN_FRACTION，避免重载布局变化', () => {
  const s = defaultState({ narrow: false })
  const n = addVertical(s, 0.03)
  assert.deepEqual(n.vertical, [0.02, 0.03])
  assert.equal(n.columns.length, 3)
})
test('moveVertical respects neighbors and bounds', () => {
  let s = addVertical(defaultState({ narrow: false }), 0.3)
  s = moveVertical(s, 0, 0.2); assert.deepEqual(s.vertical, [0.2, 0.3])
  assert.equal(moveVertical(s, 0, 0.5), s)
  assert.equal(moveVertical(s, 0, 0.6), s)
  assert.equal(moveVertical(s, 0, 0), s)
  assert.equal(moveVertical(s, 5, 0.2), s)
})
test('removeVertical merges keeping left, fills empty from right', () => {
  const s = { version: 2, enabled: true, vertical: [0.25, 0.75], columns: [{ splits: [], sessions: ['a'] }, { splits: [0.5], sessions: ['b', null] }, { splits: [], sessions: [null] }], active: { col: 1, row: 1 }, tabsSaved: false }
  const n = removeVertical(s, 0)
  assert.deepEqual(n.vertical, [0.75])
  assert.deepEqual(n.columns, [{ splits: [0.5], sessions: ['a', null] }, { splits: [], sessions: [null] }])
  assert.deepEqual(n.active, { col: 0, row: 1 })
  const n2 = removeVertical(s, 1)
  assert.deepEqual(n2.vertical, [0.25])
  assert.deepEqual(n2.columns, [{ splits: [], sessions: ['a'] }, { splits: [0.5], sessions: ['b', null] }])
  assert.deepEqual(n2.active, { col: 1, row: 1 })
})

test('removeVertical 行数不对称时保留两侧全部行，合并后 splits 与行数一致', () => {
  const s = { version: 2, enabled: true, vertical: [0.5], columns: [{ splits: [], sessions: ['a'] }, { splits: [0.5], sessions: ['b', 'B'] }], active: { col: 1, row: 1 }, tabsSaved: false }
  const left = removeVertical(s, 0, 'left')
  assert.equal(left.columns.length, 1)
  assert.deepEqual(left.columns[0].sessions, ['a', 'B'])
  assert.deepEqual(left.columns[0].splits, [0.5])
  assert.deepEqual(left.active, { col: 0, row: 1 })
  const right = removeVertical(s, 0, 'right')
  assert.equal(right.columns.length, 1)
  assert.deepEqual(right.columns[0].sessions, ['b', 'B'])
  assert.deepEqual(right.columns[0].splits, [0.5])
})
test('removeVertical 多横线不对称：补足 splits 且严格递增', () => {
  const s = { version: 2, enabled: true, vertical: [0.5], columns: [{ splits: [], sessions: ['a'] }, { splits: [0.3, 0.7], sessions: ['b', 'c', 'd'] }], active: { col: 0, row: 0 }, tabsSaved: false }
  const left = removeVertical(s, 0, 'left')
  assert.deepEqual(left.columns[0].sessions, ['a', 'c', 'd'])
  assert.equal(left.columns[0].splits.length, 2)
  assert.ok(left.columns[0].splits[0] > 0 && left.columns[0].splits[0] < left.columns[0].splits[1] && left.columns[0].splits[1] < 1)
  const right = removeVertical(s, 0, 'right')
  assert.deepEqual(right.columns[0].splits, [0.3, 0.7])
  assert.deepEqual(right.columns[0].sessions, ['b', 'c', 'd'])
})
test('addHorizontal 弹性压缩既有行并顶部追加新空行（与新增列对称）', () => {
  let s = setCellSession(defaultState({ narrow: false }), 0, 0, 's1')
  s = addHorizontal(s, 0, 0.3)
  // 单行 s1：顶部新行 0.3 + 旧行压缩到下方 0.7
  assert.deepEqual(s.columns[0], { splits: [0.3], sessions: [null, 's1'] })
  assert.deepEqual(s.active, { col: 0, row: 1 })
  s = setCellSession(s, 0, 0, 's2') // 顶部新行放 s2
  // 旧行高 [0.3,0.7] 新增 f=0.6：顶部新行 0.6；旧行 ×0.4 → splits [0.6, 0.6+0.3*0.4=0.72]
  s = addHorizontal(s, 0, 0.6)
  assert.equal(s.columns[0].splits[0], 0.6)
  assert.ok(Math.abs(s.columns[0].splits[1] - 0.72) < 1e-9)
  assert.deepEqual(s.columns[0].sessions, [null, 's2', 's1'])
  // 再次 f=0.5：new top 0.5; old splits [0.6,0.72] mapped = 0.5+s*0.5 → [0.8,0.86]
  const s3 = addHorizontal(s, 0, 0.5)
  assert.equal(s3.columns[0].splits[0], 0.5)
  assert.ok(Math.abs(s3.columns[0].splits[1] - 0.8) < 1e-9 && Math.abs(s3.columns[0].splits[2] - 0.86) < 1e-9)
  assert.deepEqual(s3.columns[0].sessions, [null, null, 's2', 's1'])
  // 满 5 条横线（6 行）：f=0.2 序列
  let full = defaultState({ narrow: false })
  for (const f of [0.2, 0.2, 0.2, 0.2, 0.2]) full = addHorizontal(full, 0, f)
  assert.equal(full.columns[0].splits.length, MAX_HORIZONTAL)
  assert.equal(full.columns[0].sessions.length, 6)
  assert.equal(addHorizontal(full, 0, 0.3), full)
  // 非法 fraction / 越界 / 不存在列 / 低于 MIN_FRACTION
  assert.equal(addHorizontal(s, 0, 1), s)
  assert.equal(addHorizontal(s, 0, 0), s)
  assert.equal(addHorizontal(s, 5, 0.5), s)
  assert.equal(addHorizontal(s, 0, 0.01), s)
})
test('moveHorizontal / removeHorizontal（多横线）', () => {
  let mid = { ...defaultState({ narrow: false }), columns: [{ splits: [0.3, 0.45, 0.6], sessions: [null, null, null, null] }, { splits: [], sessions: [null] }] }
  mid = setCellSession(mid, 0, 0, 's1')
  mid = setCellSession(mid, 0, 1, 's2')
  const m = moveHorizontal(mid, 0, 1, 0.5)
  assert.deepEqual(m.columns[0].splits, [0.3, 0.5, 0.6])
  assert.equal(moveHorizontal(m, 0, 1, 0.3), m)
  assert.equal(moveHorizontal(m, 0, 1, 0.6), m)
  assert.equal(moveHorizontal(m, 0, 99, 0.5), m)
  let r = setCellSession(mid, 0, 2, 's3')
  r = activateCell(r, 0, 2)
  const rm = removeHorizontal(r, 0, 1)
  assert.deepEqual(rm.columns[0].splits, [0.3, 0.6])
  assert.deepEqual(rm.columns[0].sessions, ['s1', 's3', null])
  assert.deepEqual(rm.active, { col: 0, row: 1 })
  const rm0 = removeHorizontal(r, 0, 1, 0)
  assert.deepEqual(rm0.columns[0].sessions, ['s1', 's2', null])
  const rmFirst = removeHorizontal(r, 0, 0)
  assert.deepEqual(rmFirst.columns[0].splits, [0.45, 0.6])
  assert.deepEqual(rmFirst.active, { col: 0, row: 1 })
})
test('setCellSession uniqueness + invalid', () => {
  let s = defaultState({ narrow: false })
  s = setCellSession(s, 0, 0, 'a'); s = setCellSession(s, 1, 0, 'a')
  assert.deepEqual(s.columns.map(c => c.sessions), [[null], ['a']])
  assert.equal(setCellSession(s, 5, 0, 'x'), s)
  assert.equal(setCellSession(s, 0, 1, 'x'), s)
  assert.equal(setCellSession(s, 0, 0, ''), s)
  s = setCellSession(s, 0, 0, null); assert.deepEqual(s.columns[0].sessions, [null]); assert.equal(setCellSession(s, 0, 0, null), s)
})
test('openSession / ensureCurrentCell / pruneSessions', () => {
  let s = setCellSession(defaultState({ narrow: false }), 0, 0, 'a')
  s = setCellSession(s, 1, 0, 'b'); s = activateCell(s, 0, 0)
  const o = openSession(s, 'b'); assert.deepEqual(o.active, { col: 1, row: 0 })
  assert.equal(openSession(o, 'b'), o)
  const o2 = openSession(o, 'c'); assert.deepEqual(o2.columns[1].sessions, ['c'])
  assert.equal(ensureCurrentCell(o, 'c'), o)
  const empty = { ...o, active: { col: 0, row: 0 }, columns: [{ splits: [], sessions: [null] }, o.columns[1]] }
  assert.deepEqual(ensureCurrentCell(empty, 'x').columns[0].sessions, ['x'])
  const p = pruneSessions(s, new Set(['a']), new Set())
  assert.deepEqual(p.columns.map(c => c.sessions), [['a'], [null]])
  assert.equal(pruneSessions(s, new Set(['a', 'b']), new Set()), s)
})
test('resetLayout keeps one session and clears splits', () => {
  const s = { version: 2, enabled: true, vertical: [0.5], columns: [{ splits: [0.4], sessions: ['a', 'b'] }, { splits: [], sessions: ['c'] }], active: { col: 0, row: 1 }, tabsSaved: false, inputHeight: 260, headerStyle: 'card' }
  const r = resetLayout(s, 'b')
  assert.deepEqual(r, { version: 2, enabled: true, vertical: [], columns: [{ splits: [], sessions: ['b'] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 260, headerStyle: 'card', strongFocus: true, haloLevel: 50, starGuideOff: false, ecoMode: true })
  assert.equal(cellCount(s), 3); assert.equal(allCells(s).length, 3)
  assert.deepEqual(allCells(s)[0], { col: 0, row: 0, id: 'a' })
})

test('setEnabled 同值返回原引用/不同值新对象', () => {
  const s = defaultState({ narrow: false })
  assert.equal(s.enabled, true)
  assert.equal(setEnabled(s, true), s)
  const n = setEnabled(s, false)
  assert.notEqual(n, s)
  assert.equal(n.enabled, false)
  assert.equal(setEnabled(n, false), n)
})

test('moveVertical 同 fraction 返回原引用', () => {
  const s = defaultState({ narrow: false })
  assert.equal(moveVertical(s, 0, 0.5), s)
})

test('setCellSession 非目标列复用引用', () => {
  const s = defaultState({ narrow: false })
  const n = setCellSession(s, 0, 0, 'a')
  assert.notEqual(n.columns[0], s.columns[0])
  assert.equal(n.columns[1], s.columns[1])
})

test('removeVertical 合并结果防御去重', () => {
  const s = { version: 2, enabled: true, vertical: [0.5], columns: [{ splits: [0.4], sessions: ['a', 'a'] }, { splits: [0.4], sessions: [null, null] }], active: { col: 0, row: 0 }, tabsSaved: false }
  const n = removeVertical(s, 0)
  assert.deepEqual(n.columns[0].sessions, ['a', null])
})

test('removeHorizontal active 在其它列时 active 不变', () => {
  let s = defaultState({ narrow: false })
  s = setCellSession(s, 0, 0, 'a')
  s = setCellSession(s, 1, 0, 'b')
  s = addHorizontal(s, 0, 0.4)
  s = activateCell(s, 1, 0)
  const n = removeHorizontal(s, 0, 0)
  assert.deepEqual(n.active, { col: 1, row: 0 })
  assert.deepEqual(n.columns[0], { splits: [], sessions: ['a'] })
})

test('pruneSessions archived 参数：available 含但 archived 含 → 清空', () => {
  const s = setCellSession(defaultState({ narrow: false }), 0, 0, 'a')
  const p = pruneSessions(s, new Set(['a']), new Set(['a']))
  assert.deepEqual(p.columns[0].sessions, [null])
  assert.deepEqual(p.columns[1].sessions, [null])
})

test('resetLayout 传非法 id → sessions [null]', () => {
  const s = defaultState({ narrow: false })
  assert.deepEqual(resetLayout(s, '').columns[0].sessions, [null])
  assert.deepEqual(resetLayout(s, 123).columns[0].sessions, [null])
  assert.deepEqual(resetLayout(s, 'x'.repeat(513)).columns[0].sessions, [null])
})

test('addVertical 追加右侧新列，既有 active.col 不变', () => {
  let s = defaultState({ narrow: false }) // vertical [0.5]，2 列
  s = activateCell(s, 1, 0) // active col=1
  const n = addVertical(s, 0.25)
  assert.deepEqual(n.vertical, [0.125, 0.25])
  assert.deepEqual(n.active, { col: 1, row: 0 })
})

test('moveHorizontal 正向成功', () => {
  const s = addHorizontal(defaultState({ narrow: false }), 0, 0.3)
  const n = moveHorizontal(s, 0, 0, 0.6)
  assert.deepEqual(n.columns[0].splits, [0.6])
  assert.notEqual(n, s)
})

test('MIN_FRACTION 常量为 0.02', () => {
  assert.equal(MIN_FRACTION, 0.02)
})

test('parseState 将 vertical/splits 夹紧到 [MIN_FRACTION, 1-MIN_FRACTION] 且 serializeState 输出夹紧值', () => {
  const base = { version: 2, enabled: true, active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar' }
  const low = parseState(JSON.stringify({
    ...base,
    vertical: [0.001],
    columns: [
      { splits: [], sessions: ['a'] },
      { splits: [0.001], sessions: ['b', 'c'] },
    ],
  }), { narrow: false })
  assert.deepEqual(low.vertical, [0.02])
  assert.equal(low.columns[1].splits[0], 0.02)

  const high = parseState(JSON.stringify({
    ...base,
    vertical: [0.999],
    columns: [
      { splits: [0.999], sessions: ['a', 'b'] },
      { splits: [], sessions: ['c'] },
    ],
  }), { narrow: false })
  assert.deepEqual(high.vertical, [0.98])
  assert.equal(high.columns[0].splits[0], 0.98)

  const lowOut = JSON.parse(serializeState(low))
  assert.deepEqual(lowOut.vertical, [0.02])
  assert.equal(lowOut.columns[1].splits[0], 0.02)
  const highOut = JSON.parse(serializeState(high))
  assert.deepEqual(highOut.vertical, [0.98])
  assert.equal(highOut.columns[0].splits[0], 0.98)
})

test('parseState 夹紧后 vertical 顺序冲突回退 defaultState', () => {
  const base = { version: 2, enabled: true, active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar' }
  const columns = [
    { splits: [], sessions: [null] },
    { splits: [], sessions: [null] },
    { splits: [], sessions: [null] },
  ]
  const belowMin = parseState(JSON.stringify({ ...base, vertical: [0.005, 0.01], columns }), { narrow: false })
  assert.deepEqual(belowMin, defaultState({ narrow: false }))
  const equalAfterClamp = parseState(JSON.stringify({ ...base, vertical: [0.005, 0.02], columns }), { narrow: false })
  assert.deepEqual(equalAfterClamp, defaultState({ narrow: false }))
  const equalAfterHighClamp = parseState(JSON.stringify({ ...base, vertical: [0.98, 0.999], columns }), { narrow: false })
  assert.deepEqual(equalAfterHighClamp, defaultState({ narrow: false }))
})

test('parseState 正常比例值不受夹紧影响，非 fraction 仍回退 defaultState', () => {
  const base = { version: 2, enabled: true, active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar' }
  const normal = parseState(JSON.stringify({
    ...base,
    vertical: [0.1, 0.9],
    columns: [
      { splits: [0.5], sessions: ['a', 'b'] },
      { splits: [], sessions: ['c'] },
      { splits: [0.25], sessions: ['d', 'e'] },
    ],
  }), { narrow: false })
  assert.deepEqual(normal.vertical, [0.1, 0.9])
  assert.equal(normal.columns[0].splits[0], 0.5)
  assert.equal(normal.columns[2].splits[0], 0.25)
  const columns = [
    { splits: [], sessions: [null] },
    { splits: [], sessions: [null] },
  ]
  assert.deepEqual(parseState(JSON.stringify({ ...base, vertical: [0], columns }), { narrow: false }), defaultState({ narrow: false }))
  assert.deepEqual(parseState(JSON.stringify({ ...base, vertical: [1], columns }), { narrow: false }), defaultState({ narrow: false }))
  assert.deepEqual(parseState(JSON.stringify({
    ...base,
    vertical: [],
    columns: [{ splits: [1.2], sessions: ['a', 'b'] }],
  }), { narrow: false }), defaultState({ narrow: false }))
})

test('setVertical 多线：合法替换、非法/同值/长度不符返回原引用', () => {
  let s = defaultState({ narrow: false }) // vertical [0.5]
  assert.equal(setVertical(s, [0.5]), s)
  assert.equal(setVertical(s, [0.6, 0.8]), s) // 长度不符
  assert.equal(setVertical(s, [0]), s)
  assert.equal(setVertical(s, [0.8, 0.2]), s)
  const n = setVertical(s, [0.4])
  assert.deepEqual(n.vertical, [0.4])
  assert.notEqual(n, s)
  assert.equal(setVertical(s, 'x'), s)
})

test('36 格上限：6 列 × 每列 6 行可达，横线不超过 5 条/列', () => {
  let s = defaultState({ narrow: false })
  // 加满竖线
  while (s.vertical.length < MAX_VERTICAL) {
    const next = addVertical(s, 0.9)
    assert.notEqual(next, s)
    s = next
  }
  assert.equal(s.columns.length, 6)
  // 每列加满横线
  for (let c = 0; c < 6; c++) {
    for (const f of [0.2, 0.2, 0.2, 0.2, 0.2]) s = addHorizontal(s, c, f)
    assert.equal(s.columns[c].splits.length, 5)
    assert.equal(addHorizontal(s, c, 0.7), s)
  }
  assert.equal(cellCount(s), MAX_CELLS)
  assert.equal(cellCount(s), 36)
})

test('strongFocus：默认开启、解析仅 false 关闭、setStrongFocus 合法切换、resetLayout 保留', () => {
  const base = { version: 2, enabled: true, vertical: [], columns: [{ splits: [], sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar' }
  assert.equal(parseState(JSON.stringify(base), { narrow: false }).strongFocus, true)
  assert.equal(parseState(JSON.stringify({ ...base, strongFocus: false }), { narrow: false }).strongFocus, false)
  assert.equal(parseState(JSON.stringify({ ...base, strongFocus: 'x' }), { narrow: false }).strongFocus, true)
  const state = { ...base, strongFocus: true }
  assert.equal(setStrongFocus(state, true), state)
  assert.equal(setStrongFocus(state, 1), state)
  assert.equal(setStrongFocus(state, null), state)
  const off = setStrongFocus(state, false)
  assert.equal(off.strongFocus, false); assert.notEqual(off, state)
  assert.equal(JSON.parse(serializeState(off)).strongFocus, false)
  const r = resetLayout({ ...state, strongFocus: false, vertical: [0.5], columns: [{ splits: [], sessions: ['a'] }, { splits: [], sessions: [null] }] }, 'a')
  assert.equal(r.strongFocus, false)
})

test('拖动取消分割保留面积增加的窗格：横竖都按方向保留', () => {
  const v = { version: 2, enabled: true, vertical: [0.5], columns: [{ splits: [0.4], sessions: ['l0', 'l1'] }, { splits: [0.4], sessions: ['r0', 'r1'] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar', strongFocus: true }
  const right = removeVertical(v, 0, 'right')
  assert.deepEqual(right.columns[0].sessions, ['r0', 'r1'])
  const left = removeVertical(v, 0, 'left')
  assert.deepEqual(left.columns[0].sessions, ['l0', 'l1'])
  const h = { version: 2, enabled: true, vertical: [], columns: [{ splits: [0.4], sessions: ['top', 'bottom'] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar', strongFocus: true }
  assert.deepEqual(removeHorizontal(h, 0, 0, 1).columns[0].sessions, ['bottom'])
  assert.deepEqual(removeHorizontal(h, 0, 0, 0).columns[0].sessions, ['top'])
  // 默认省略行为仍保持兼容
  assert.deepEqual(removeVertical(v, 0).columns[0].sessions, ['l0', 'l1'])
  assert.deepEqual(removeHorizontal(h, 0, 0).columns[0].sessions, ['top'])
})

test('haloLevel：默认 50、解析 clamp/round、setHaloLevel 同值与非法、resetLayout 保留', () => {
  const base = { version: 2, enabled: true, vertical: [], columns: [{ splits: [], sessions: ['a'] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar', strongFocus: true }
  assert.equal(parseState(JSON.stringify(base), { narrow: false }).haloLevel, 50)
  assert.equal(parseState(JSON.stringify({ ...base, haloLevel: -20 }), { narrow: false }).haloLevel, 0)
  assert.equal(parseState(JSON.stringify({ ...base, haloLevel: 200 }), { narrow: false }).haloLevel, 100)
  assert.equal(parseState(JSON.stringify({ ...base, haloLevel: 63.6 }), { narrow: false }).haloLevel, 64)
  assert.equal(parseState(JSON.stringify({ ...base, haloLevel: 'x' }), { narrow: false }).haloLevel, 50)
  const state = { ...base, haloLevel: 50 }
  assert.equal(setHaloLevel(state, 50), state)
  assert.equal(setHaloLevel(state, NaN), state)
  assert.equal(setHaloLevel(state, '60'), state)
  assert.equal(setHaloLevel(state, 75).haloLevel, 75)
  const r = resetLayout({ ...state, haloLevel: 80, vertical: [0.5], columns: [{ splits: [], sessions: ['a'] }, { splits: [], sessions: [null] }] }, 'a')
  assert.equal(r.haloLevel, 80)
})

test('closeCell 单格列：删除整列，剩余列宽按原宽比例归一化', () => {
  const s = { version: 2, enabled: true, vertical: [0.2, 0.7], columns: [{ splits: [], sessions: ['a'] }, { splits: [], sessions: ['b'] }, { splits: [], sessions: ['c'] }], active: { col: 1, row: 0 }, tabsSaved: false }
  const n = closeCell(s, 0, 0)
  assert.deepEqual(n.columns.map(c => c.sessions), [['b'], ['c']])
  assert.equal(n.vertical.length, 1)
  assert.ok(Math.abs(n.vertical[0] - 0.625) < 1e-9)
  assert.deepEqual(n.active, { col: 0, row: 0 })
  const n2 = closeCell(s, 1, 0)
  assert.deepEqual(n2.columns.map(c => c.sessions), [['a'], ['c']])
  assert.ok(Math.abs(n2.vertical[0] - 0.4) < 1e-9)
  assert.deepEqual(n2.active, { col: 1, row: 0 })
  const n3 = closeCell(s, 2, 0)
  assert.deepEqual(n3.columns.map(c => c.sessions), [['a'], ['b']])
  assert.deepEqual(n3.active, { col: 1, row: 0 })
  const two = { ...s, vertical: [0.5], columns: [{ splits: [], sessions: ['a'] }, { splits: [], sessions: ['b'] }] }
  const one = closeCell(two, 0, 0)
  assert.deepEqual(one.vertical, [])
  assert.deepEqual(one.columns.map(c => c.sessions), [['b']])
})
test('closeCell 单列多行：删除该行，剩余行高按原高比例归一化', () => {
  const s = { version: 2, enabled: true, vertical: [], columns: [{ splits: [0.3, 0.7], sessions: ['a', 'b', 'c'] }], active: { col: 0, row: 1 }, tabsSaved: false }
  const n = closeCell(s, 0, 1)
  assert.deepEqual(n.columns[0].sessions, ['a', 'c'])
  assert.equal(n.columns[0].splits.length, 1)
  assert.ok(Math.abs(n.columns[0].splits[0] - 0.5) < 1e-9)
  assert.deepEqual(n.active, { col: 0, row: 1 })
  const n0 = closeCell(s, 0, 0)
  assert.deepEqual(n0.columns[0].sessions, ['b', 'c'])
  assert.ok(Math.abs(n0.columns[0].splits[0] - 4 / 7) < 1e-9)
  assert.deepEqual(n0.active, { col: 0, row: 0 })
  const n2 = closeCell(s, 0, 2)
  assert.deepEqual(n2.columns[0].sessions, ['a', 'b'])
  assert.deepEqual(n2.active, { col: 0, row: 1 })
  const sActive0 = { ...s, active: { col: 0, row: 0 } }
  assert.deepEqual(closeCell(sActive0, 0, 0).active, { col: 0, row: 0 })
})
test('closeCell 至少保留一格；非法坐标返回原引用；极端宽度回退均分', () => {
  const one = { version: 2, enabled: true, vertical: [], columns: [{ splits: [], sessions: ['a'] }], active: { col: 0, row: 0 }, tabsSaved: false }
  assert.equal(closeCell(one, 0, 0), one)
  const s = defaultState({ narrow: false })
  assert.equal(closeCell(s, 5, 0), s)
  assert.equal(closeCell(s, 0, 5), s)
  const ext = { version: 2, enabled: true, vertical: [0.0001, 0.5001], columns: [{ splits: [], sessions: ['a'] }, { splits: [], sessions: ['b'] }, { splits: [], sessions: ['c'] }], active: { col: 0, row: 0 }, tabsSaved: false }
  const e = closeCell(ext, 1, 0)
  assert.equal(e.columns.length, 2)
  assert.ok(Math.abs(e.vertical[0] - 0.5) < 1e-9, '极端比例回退均分')
})


test('审计回归：removeVertical 合并 splits 不越界，重载不丢布局', () => {
  let s = { ...defaultState({ narrow: false }), vertical: [0.5], columns: [
    { splits: [0.98], sessions: ['a', 'b'] },
    { splits: [0.1, 0.9], sessions: ['c', 'd', 'e'] },
  ], active: { col: 0, row: 0 } }
  const m = removeVertical(s, 0, 'left')
  const splits = m.columns[0].splits
  assert.ok(splits.length >= 2)
  for (const v of splits) assert.ok(v >= MIN_FRACTION && v <= 1 - MIN_FRACTION, 'split 须在 [MIN, 1-MIN]')
  for (let i = 1; i < splits.length; i++) assert.ok(splits[i - 1] < splits[i], 'split 须严格递增')
  const parsed = parseState(JSON.stringify(m), { narrow: false })
  assert.deepEqual(parsed.columns[0], m.columns[0], '重载后列布局不得回退默认')
})

test('审计回归：写入口拒绝 [MIN_FRACTION, 1-MIN_FRACTION] 之外的 fraction', () => {
  const base = defaultState({ narrow: false })
  assert.equal(setVertical(base, [0.01]), base)
  assert.equal(setVertical(base, [0.99]), base)
  assert.equal(addVertical(base, 0.01), base)
  assert.equal(addVertical(base, 0.99), base)
  const v = { ...base, vertical: [0.5] }
  assert.equal(moveVertical(v, 0, 0.01), v)
  assert.equal(moveVertical(v, 0, 0.99), v)
  const h = { ...base, columns: [{ splits: [0.5], sessions: ['a', 'b'] }, { splits: [], sessions: [null] }] }
  assert.equal(moveHorizontal(h, 0, 0, 0.01), h)
  assert.equal(moveHorizontal(h, 0, 0, 0.99), h)
})

test('Star 引导：starGuideOff 默认 false、解析容错、dismissStarGuide 纯函数、resetLayout 保留', () => {
  const s = defaultState({ narrow: false })
  assert.equal(s.starGuideOff, false)
  const parsed = parseState(JSON.stringify({ ...s, starGuideOff: true }), { narrow: false })
  assert.equal(parsed.starGuideOff, true)
  assert.equal(parseState(JSON.stringify({ ...s, starGuideOff: 'yes' }), { narrow: false }).starGuideOff, false, '非法值回退 false')
  const noField = parseState(JSON.stringify({ ...s }), { narrow: false })
  assert.equal(noField.starGuideOff, false, '旧数据缺字段回退 false')
  assert.equal(typeof dismissStarGuide, 'function')
  const off = dismissStarGuide(s)
  assert.equal(off.starGuideOff, true)
  assert.equal(s.starGuideOff, false, '纯函数不改原状态')
  assert.equal(dismissStarGuide(off), off, '已关闭时返回原引用')
  const reset = resetLayout({ ...off, starGuideOff: true }, 's1')
  assert.equal(reset.starGuideOff, true, '重置布局保留 Star 引导关闭状态')
  const round = parseState(serializeState(off), { narrow: false })
  assert.equal(round.starGuideOff, true, '序列化往返保留字段')
})

test('节能模式：ecoMode 默认开、解析容错、setEcoMode 纯函数、resetLayout 保留', () => {
  const s = defaultState({ narrow: false })
  assert.equal(s.ecoMode, true)
  assert.equal(defaultState({ narrow: true }).ecoMode, true)
  assert.equal(parseState(JSON.stringify({ ...s, ecoMode: false }), { narrow: false }).ecoMode, false)
  assert.equal(parseState(JSON.stringify({ ...s }), { narrow: false }).ecoMode, false === false ? true : true, '旧数据缺字段默认开')
  assert.equal(parseState(JSON.stringify({ ...s, ecoMode: 'no' }), { narrow: false }).ecoMode, true, '非法值默认开')
  assert.equal(typeof setEcoMode, 'function')
  assert.equal(setEcoMode(s, true), s, '同值返回原引用')
  const off = setEcoMode(s, false)
  assert.equal(off.ecoMode, false)
  assert.equal(s.ecoMode, true, '纯函数不改原状态')
  const reset = resetLayout({ ...off, ecoMode: false }, 's1')
  assert.equal(reset.ecoMode, false, '重置布局保留节能模式设置')
})

test('paneHeroPhase：复刻宿主 hero/phase 判定（空白会话显示新建页）', () => {
  assert.equal(typeof paneHeroPhase, 'function')
  const convEmpty = { activeTargets: new Set() }
  const convActive = { activeTargets: new Set(['x']) }
  // 空白会话已就绪 → hero
  assert.deepEqual(paneHeroPhase({ blank: true, openState: 'open', awaitingFirstTurn: false, running: false, promptAttempted: false }, convEmpty, true), { hero: true, phase: 'hero' })
  // 空白会话加载中且列表摘要已证空白 → 直接 hero（宿主豁免）
  assert.deepEqual(paneHeroPhase({ blank: true, openState: 'loading', awaitingFirstTurn: false, running: false, promptAttempted: false }, convEmpty, true), { hero: true, phase: 'hero' })
  // 空白会话加载中且摘要未知 → settling（非 hero）
  assert.deepEqual(paneHeroPhase({ blank: true, openState: 'loading', awaitingFirstTurn: false, running: false, promptAttempted: false }, convEmpty, undefined), { hero: false, phase: 'settling' })
  // 非空白会话 → active
  assert.deepEqual(paneHeroPhase({ blank: false, openState: 'open', awaitingFirstTurn: false, running: false, promptAttempted: false }, convEmpty, false), { hero: false, phase: 'active' })
  // 有活跃目标/运行中 → active
  assert.deepEqual(paneHeroPhase({ blank: true, openState: 'open', awaitingFirstTurn: false, running: true, promptAttempted: false }, convEmpty, true), { hero: false, phase: 'active' })
  assert.deepEqual(paneHeroPhase({ blank: true, openState: 'open', awaitingFirstTurn: false, running: false, promptAttempted: false }, convActive, true), { hero: false, phase: 'active' })
  // 快照缺失 → 非 hero、active
  assert.deepEqual(paneHeroPhase(undefined, undefined, undefined), { hero: false, phase: 'active' })
})
