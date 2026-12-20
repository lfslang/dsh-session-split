import test from 'node:test'
import assert from 'node:assert/strict'
import { STORAGE_KEY, NARROW_QUERY, SPLIT_SOURCE, MAX_VERTICAL, MAX_COLUMNS, MAX_CELLS, INPUT_HEIGHT_MIN, INPUT_HEIGHT_MAX, INPUT_HEIGHT_DEFAULT, INPUT_HEIGHT_STEP, HEADER_STYLES, HEADER_STYLE_DEFAULT, MIN_FRACTION, isValidSessionId, isFraction, defaultState, parseState, serializeState, setEnabled, setInputHeight, setHeaderStyle, setStrongFocus, setHaloLevel, addVertical, moveVertical, removeVertical, addHorizontal, moveHorizontal, removeHorizontal, setCellSession, activateCell, openSession, ensureCurrentCell, pruneSessions, resetLayout, allCells, cellCount } from '../src/core.mjs'

test('constants', () => { assert.equal(STORAGE_KEY, 'dsh-session-split.v1'); assert.equal(NARROW_QUERY, '(max-width: 1023px)'); assert.equal(SPLIT_SOURCE, 'sessionSplit'); assert.equal(MAX_VERTICAL, 2); assert.equal(MAX_COLUMNS, 3); assert.equal(MAX_CELLS, 6); assert.equal(INPUT_HEIGHT_MIN, 96); assert.equal(INPUT_HEIGHT_MAX, 420); assert.equal(INPUT_HEIGHT_DEFAULT, 140); assert.equal(INPUT_HEIGHT_STEP, 8); assert.deepEqual([...HEADER_STYLES], ['bar', 'underline', 'card', 'pill', 'minimal']); assert.equal(HEADER_STYLE_DEFAULT, 'bar') })
test('isValidSessionId / isFraction', () => { assert.equal(isValidSessionId('abc'), true); assert.equal(isValidSessionId(''), false); assert.equal(isValidSessionId('a\u0001b'), false); assert.equal(isValidSessionId('x'.repeat(513)), false); assert.equal(isFraction(0.5), true); assert.equal(isFraction(0), false); assert.equal(isFraction(1), false); assert.equal(isFraction(NaN), false) })
test('defaults', () => {
  assert.deepEqual(defaultState({ narrow: false }), { version: 1, enabled: true, vertical: [0.5], columns: [{ split: null, sessions: [null] }, { split: null, sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar', strongFocus: true, haloLevel: 50 })
  assert.deepEqual(defaultState({ narrow: true }), { version: 1, enabled: false, vertical: [], columns: [{ split: null, sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar', strongFocus: true, haloLevel: 50 })
})
test('parse roundtrip + invalid fallback', () => {
  const s = { version: 1, enabled: false, vertical: [0.3, 0.7], columns: [{ split: null, sessions: ['a'] }, { split: 0.4, sessions: ['b', 'c'] }, { split: null, sessions: [null] }], active: { col: 1, row: 1 }, tabsSaved: true, inputHeight: 200, headerStyle: 'pill', strongFocus: true, haloLevel: 50 }
  assert.deepEqual(parseState(serializeState(s), { narrow: false }), s)
  assert.deepEqual(parseState('bad', { narrow: true }), defaultState({ narrow: true }))
  assert.deepEqual(parseState(JSON.stringify({ version: 1, vertical: [0.8, 0.2] }), { narrow: false }), defaultState({ narrow: false }))
  assert.deepEqual(parseState(JSON.stringify({ version: 1, vertical: [], columns: [{ split: null, sessions: ['a', 'b'] }] }), { narrow: false }), defaultState({ narrow: false }))
  const dup = parseState(JSON.stringify({ version: 1, vertical: [], columns: [{ split: 0.5, sessions: ['a', 'a'] }], active: { col: 5, row: 1 } }), { narrow: false })
  assert.deepEqual(dup.columns[0].sessions, ['a', null]); assert.deepEqual(dup.active, { col: 0, row: 0 })
})
test('inputHeight: default, parse 缺省/非法/clamp/round, setInputHeight 同值与非法', () => {
  const base = { version: 1, enabled: true, vertical: [], columns: [{ split: null, sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false }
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
  const base = { version: 1, enabled: true, vertical: [], columns: [{ split: null, sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140 }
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
  const r = resetLayout({ ...state, headerStyle: 'pill', vertical: [0.5], columns: [{ split: null, sessions: ['a'] }, { split: null, sessions: [null] }] }, 'a')
  assert.equal(r.headerStyle, 'pill')
})
test('addVertical 压缩既有列、右侧追加空列、继承右侧列 split、max 2', () => {
  let s = defaultState({ narrow: false })
  s = setCellSession(s, 0, 0, 's1')
  s = addHorizontal(s, 0, 0.4)
  s = setCellSession(s, 0, 1, 's2')
  const n = addVertical(s, 0.25)
  assert.deepEqual(n.vertical, [0.125, 0.25])
  assert.deepEqual(n.columns, [
    { split: 0.4, sessions: ['s1', 's2'] },
    { split: null, sessions: [null] },
    { split: null, sessions: [null] },
  ])
  assert.deepEqual(n.active, { col: 0, row: 0 })
  assert.equal(addVertical(n, 0.6), n)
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
  const s = { version: 1, enabled: true, vertical: [0.25, 0.75], columns: [{ split: null, sessions: ['a'] }, { split: 0.5, sessions: ['b', null] }, { split: null, sessions: [null] }], active: { col: 1, row: 1 }, tabsSaved: false }
  const n = removeVertical(s, 0)
  assert.deepEqual(n.vertical, [0.75])
  assert.deepEqual(n.columns, [{ split: 0.5, sessions: ['a', null] }, { split: null, sessions: [null] }])
  assert.deepEqual(n.active, { col: 0, row: 1 })
  const n2 = removeVertical(s, 1)
  assert.deepEqual(n2.vertical, [0.25])
  assert.deepEqual(n2.columns, [{ split: null, sessions: ['a'] }, { split: 0.5, sessions: ['b', null] }])
  assert.deepEqual(n2.active, { col: 1, row: 1 })
})

test('removeVertical 行数不对称时保留两侧全部行，合并后 split 与行数一致', () => {
  const s = { version: 1, enabled: true, vertical: [0.5], columns: [{ split: null, sessions: ['a'] }, { split: 0.5, sessions: ['b', 'B'] }], active: { col: 1, row: 1 }, tabsSaved: false }
  const left = removeVertical(s, 0, 'left')
  assert.equal(left.columns.length, 1)
  assert.deepEqual(left.columns[0].sessions, ['a', 'B'])
  assert.equal(left.columns[0].split, 0.5)
  assert.deepEqual(left.active, { col: 0, row: 1 })
  const right = removeVertical(s, 0, 'right')
  assert.equal(right.columns.length, 1)
  assert.deepEqual(right.columns[0].sessions, ['b', 'B'])
  assert.equal(right.columns[0].split, 0.5)
})
test('addHorizontal / moveHorizontal / removeHorizontal', () => {
  let s = setCellSession(defaultState({ narrow: false }), 0, 0, 's1')
  s = addHorizontal(s, 0, 0.3)
  assert.deepEqual(s.columns[0], { split: 0.3, sessions: ['s1', null] })
  assert.equal(addHorizontal(s, 0, 0.5), s)
  s = setCellSession(s, 0, 1, 's2')
  s = activateCell(s, 0, 1)
  const m = removeHorizontal(s, 0)
  assert.deepEqual(m.columns[0], { split: null, sessions: ['s2'] })
  assert.deepEqual(m.active, { col: 0, row: 0 })
  assert.equal(moveHorizontal(m, 0, 0.4), m)
  assert.equal(removeHorizontal(m, 0), m)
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
  const empty = { ...o, active: { col: 0, row: 0 }, columns: [{ split: null, sessions: [null] }, o.columns[1]] }
  assert.deepEqual(ensureCurrentCell(empty, 'x').columns[0].sessions, ['x'])
  const p = pruneSessions(s, new Set(['a']), new Set())
  assert.deepEqual(p.columns.map(c => c.sessions), [['a'], [null]])
  assert.equal(pruneSessions(s, new Set(['a', 'b']), new Set()), s)
})
test('resetLayout keeps one session and clears splits', () => {
  const s = { version: 1, enabled: true, vertical: [0.5], columns: [{ split: 0.4, sessions: ['a', 'b'] }, { split: null, sessions: ['c'] }], active: { col: 0, row: 1 }, tabsSaved: false, inputHeight: 260, headerStyle: 'card' }
  const r = resetLayout(s, 'b')
  assert.deepEqual(r, { version: 1, enabled: true, vertical: [], columns: [{ split: null, sessions: ['b'] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 260, headerStyle: 'card', strongFocus: true, haloLevel: 50 })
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
  const s = { version: 1, enabled: true, vertical: [0.5], columns: [{ split: 0.4, sessions: ['a', 'a'] }, { split: 0.4, sessions: [null, null] }], active: { col: 0, row: 0 }, tabsSaved: false }
  const n = removeVertical(s, 0)
  assert.deepEqual(n.columns[0].sessions, ['a', null])
})

test('removeHorizontal active 在其它列时 active 不变', () => {
  let s = defaultState({ narrow: false })
  s = setCellSession(s, 0, 0, 'a')
  s = setCellSession(s, 1, 0, 'b')
  s = addHorizontal(s, 0, 0.4)
  s = activateCell(s, 1, 0)
  const n = removeHorizontal(s, 0)
  assert.deepEqual(n.active, { col: 1, row: 0 })
  assert.deepEqual(n.columns[0], { split: null, sessions: ['a'] })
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

test('parseState split 非 null 但 sessions 长度≠2 → defaultState', () => {
  const raw = JSON.stringify({ version: 1, vertical: [], columns: [{ split: 0.5, sessions: ['a'] }] })
  assert.deepEqual(parseState(raw, { narrow: false }), defaultState({ narrow: false }))
  const raw2 = JSON.stringify({ version: 1, vertical: [], columns: [{ split: 0.5, sessions: ['a', 'b', 'c'] }] })
  assert.deepEqual(parseState(raw2, { narrow: false }), defaultState({ narrow: false }))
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
  const n = moveHorizontal(s, 0, 0.6)
  assert.deepEqual(n.columns[0].split, 0.6)
  assert.notEqual(n, s)
})

test('MIN_FRACTION 常量为 0.02', () => {
  assert.equal(MIN_FRACTION, 0.02)
})

test('parseState 将 vertical/split 夹紧到 [MIN_FRACTION, 1-MIN_FRACTION] 且 serializeState 输出夹紧值', () => {
  const base = { version: 1, enabled: true, active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar' }
  const low = parseState(JSON.stringify({
    ...base,
    vertical: [0.001],
    columns: [
      { split: null, sessions: ['a'] },
      { split: 0.001, sessions: ['b', 'c'] },
    ],
  }), { narrow: false })
  assert.deepEqual(low.vertical, [0.02])
  assert.equal(low.columns[1].split, 0.02)

  const high = parseState(JSON.stringify({
    ...base,
    vertical: [0.999],
    columns: [
      { split: 0.999, sessions: ['a', 'b'] },
      { split: null, sessions: ['c'] },
    ],
  }), { narrow: false })
  assert.deepEqual(high.vertical, [0.98])
  assert.equal(high.columns[0].split, 0.98)

  const lowOut = JSON.parse(serializeState(low))
  assert.deepEqual(lowOut.vertical, [0.02])
  assert.equal(lowOut.columns[1].split, 0.02)
  const highOut = JSON.parse(serializeState(high))
  assert.deepEqual(highOut.vertical, [0.98])
  assert.equal(highOut.columns[0].split, 0.98)
})

test('parseState 夹紧后 vertical 顺序冲突回退 defaultState', () => {
  const base = { version: 1, enabled: true, active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar' }
  const columns = [
    { split: null, sessions: [null] },
    { split: null, sessions: [null] },
    { split: null, sessions: [null] },
  ]
  const belowMin = parseState(JSON.stringify({ ...base, vertical: [0.005, 0.01], columns }), { narrow: false })
  assert.deepEqual(belowMin, defaultState({ narrow: false }))
  const equalAfterClamp = parseState(JSON.stringify({ ...base, vertical: [0.005, 0.02], columns }), { narrow: false })
  assert.deepEqual(equalAfterClamp, defaultState({ narrow: false }))
  const equalAfterHighClamp = parseState(JSON.stringify({ ...base, vertical: [0.98, 0.999], columns }), { narrow: false })
  assert.deepEqual(equalAfterHighClamp, defaultState({ narrow: false }))
})

test('parseState 正常比例值不受夹紧影响，非 fraction 仍回退 defaultState', () => {
  const base = { version: 1, enabled: true, active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar' }
  const normal = parseState(JSON.stringify({
    ...base,
    vertical: [0.1, 0.9],
    columns: [
      { split: 0.5, sessions: ['a', 'b'] },
      { split: null, sessions: ['c'] },
      { split: 0.25, sessions: ['d', 'e'] },
    ],
  }), { narrow: false })
  assert.deepEqual(normal.vertical, [0.1, 0.9])
  assert.equal(normal.columns[0].split, 0.5)
  assert.equal(normal.columns[2].split, 0.25)
  const columns = [
    { split: null, sessions: [null] },
    { split: null, sessions: [null] },
  ]
  assert.deepEqual(parseState(JSON.stringify({ ...base, vertical: [0], columns }), { narrow: false }), defaultState({ narrow: false }))
  assert.deepEqual(parseState(JSON.stringify({ ...base, vertical: [1], columns }), { narrow: false }), defaultState({ narrow: false }))
  assert.deepEqual(parseState(JSON.stringify({
    ...base,
    vertical: [],
    columns: [{ split: 1.2, sessions: ['a', 'b'] }],
  }), { narrow: false }), defaultState({ narrow: false }))
})


test('strongFocus：默认开启、解析仅 false 关闭、setStrongFocus 合法切换、resetLayout 保留', () => {
  const base = { version: 1, enabled: true, vertical: [], columns: [{ split: null, sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar' }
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
  const r = resetLayout({ ...state, strongFocus: false, vertical: [0.5], columns: [{ split: null, sessions: ['a'] }, { split: null, sessions: [null] }] }, 'a')
  assert.equal(r.strongFocus, false)
})


test('拖动取消分割保留面积增加的窗格：横竖都按方向保留', () => {
  const v = { version: 1, enabled: true, vertical: [0.5], columns: [{ split: 0.4, sessions: ['l0', 'l1'] }, { split: 0.4, sessions: ['r0', 'r1'] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar', strongFocus: true }
  const right = removeVertical(v, 0, 'right')
  assert.deepEqual(right.columns[0].sessions, ['r0', 'r1'])
  const left = removeVertical(v, 0, 'left')
  assert.deepEqual(left.columns[0].sessions, ['l0', 'l1'])
  const h = { version: 1, enabled: true, vertical: [], columns: [{ split: 0.4, sessions: ['top', 'bottom'] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar', strongFocus: true }
  assert.deepEqual(removeHorizontal(h, 0, 1).columns[0].sessions, ['bottom'])
  assert.deepEqual(removeHorizontal(h, 0, 0).columns[0].sessions, ['top'])
  // 默认省略行为仍保持兼容
  assert.deepEqual(removeVertical(v, 0).columns[0].sessions, ['l0', 'l1'])
  assert.deepEqual(removeHorizontal(h, 0).columns[0].sessions, ['top'])
})


test('haloLevel：默认 50、解析 clamp/round、setHaloLevel 同值与非法、resetLayout 保留', () => {
  const base = { version: 1, enabled: true, vertical: [], columns: [{ split: null, sessions: ['a'] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: 140, headerStyle: 'bar', strongFocus: true }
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
  const r = resetLayout({ ...state, haloLevel: 80, vertical: [0.5], columns: [{ split: null, sessions: ['a'] }, { split: null, sessions: [null] }] }, 'a')
  assert.equal(r.haloLevel, 80)
})
