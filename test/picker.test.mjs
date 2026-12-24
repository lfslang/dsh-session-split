// 会话选择器纯函数测试：过滤、行构造、键盘导航索引循环、无障碍 id。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  filterPickerOptions,
  pickerRows,
  nextPickerIndex,
  pickerOptionId,
  pickerListId,
  otherCellSessionIds,
  availableSessionOptions,
  availableWorkspaceOptions,
  filterWorkspaceOptions,
  pickerEntries,
  sortSessionOptions,
  sessionDisplayTitle,
  paneHistoryNext,
  paneHistoryBack,
  paneHistoryForward,
  paneHistoryPick,
  paneHistoryMove,
  PANE_HISTORY_LIMIT,
} from '../src/picker.mjs'

const OPTIONS = [
  { id: 's-1', label: 'Alpha 会话' },
  { id: 's-2', label: 'beta 会话' },
  { id: 's-3', label: 'Gamma 讨论' },
]

test('filterPickerOptions：空查询（空串/空白/undefined/null）返回原数组', () => {
  assert.equal(filterPickerOptions(OPTIONS, ''), OPTIONS)
  assert.equal(filterPickerOptions(OPTIONS, '   '), OPTIONS)
  assert.equal(filterPickerOptions(OPTIONS, undefined), OPTIONS)
  assert.equal(filterPickerOptions(OPTIONS, null), OPTIONS)
})

test('filterPickerOptions：按 label 大小写不敏感过滤', () => {
  assert.deepEqual(filterPickerOptions(OPTIONS, 'ALPHA'), [OPTIONS[0]])
  assert.deepEqual(filterPickerOptions(OPTIONS, 'beta'), [OPTIONS[1]])
  assert.deepEqual(filterPickerOptions(OPTIONS, '  gamma  '), [OPTIONS[2]])
})

test('filterPickerOptions：按 id 大小写不敏感过滤', () => {
  assert.deepEqual(filterPickerOptions(OPTIONS, 'S-2'), [OPTIONS[1]])
  assert.deepEqual(filterPickerOptions(OPTIONS, ' s-3 '), [OPTIONS[2]])
})

test('filterPickerOptions：无匹配返回空数组，且不修改原数组', () => {
  const copy = OPTIONS.slice()
  assert.deepEqual(filterPickerOptions(OPTIONS, '不存在'), [])
  assert.deepEqual(OPTIONS, copy)
})

test('filterPickerOptions：label/id 缺失或非字符串不抛错', () => {
  const options = [{ id: 'x', label: undefined }, { id: null, label: 'Token' }, null, { id: 'y' }]
  assert.deepEqual(filterPickerOptions(options, 'token'), [{ id: null, label: 'Token' }])
  assert.deepEqual(filterPickerOptions(options, 'x'), [{ id: 'x', label: undefined }])
})

test('pickerRows：先会话项、末尾清空项，index 连续', () => {
  const rows = pickerRows([OPTIONS[0], OPTIONS[2]], '清空该格')
  assert.deepEqual(rows, [
    { kind: 'session', id: 's-1', label: 'Alpha 会话', index: 0 },
    { kind: 'session', id: 's-3', label: 'Gamma 讨论', index: 1 },
    { kind: 'clear', id: null, label: '清空该格', index: 2 },
  ])
})

test('pickerRows：过滤结果为空时仅含清空项，index=0', () => {
  assert.deepEqual(pickerRows([], '清空'), [
    { kind: 'clear', id: null, label: '清空', index: 0 },
  ])
})

test('nextPickerIndex：length<=0 返回 -1', () => {
  for (const length of [0, -1, -5, NaN]) {
    for (const action of ['next', 'prev', 'home', 'end']) {
      assert.equal(nextPickerIndex(0, action, length), -1, `length=${length} action=${action}`)
    }
  }
})

test('nextPickerIndex：next/prev 循环', () => {
  assert.equal(nextPickerIndex(0, 'next', 3), 1)
  assert.equal(nextPickerIndex(1, 'next', 3), 2)
  assert.equal(nextPickerIndex(2, 'next', 3), 0)
  assert.equal(nextPickerIndex(0, 'prev', 3), 2)
  assert.equal(nextPickerIndex(2, 'prev', 3), 1)
  assert.equal(nextPickerIndex(1, 'prev', 3), 0)
  // 单元素列表循环回到自身
  assert.equal(nextPickerIndex(0, 'next', 1), 0)
  assert.equal(nextPickerIndex(0, 'prev', 1), 0)
})

test('nextPickerIndex：home 到 0，end 到 length-1', () => {
  assert.equal(nextPickerIndex(2, 'home', 3), 0)
  assert.equal(nextPickerIndex(0, 'home', 3), 0)
  assert.equal(nextPickerIndex(0, 'end', 3), 2)
  assert.equal(nextPickerIndex(2, 'end', 3), 2)
})

test('nextPickerIndex：非法 current 的落点', () => {
  // <0 / 越界 / 非整数/NaN
  for (const current of [-1, -0.5, 3, 99, NaN, 1.5]) {
    assert.equal(nextPickerIndex(current, 'next', 3), 0, `current=${current} next`)
    assert.equal(nextPickerIndex(current, 'home', 3), 0, `current=${current} home`)
    assert.equal(nextPickerIndex(current, 'prev', 3), 2, `current=${current} prev`)
    assert.equal(nextPickerIndex(current, 'end', 3), 2, `current=${current} end`)
  }
  // 长度为 1 时非法 current 也返回 0
  assert.equal(nextPickerIndex(-1, 'next', 1), 0)
  assert.equal(nextPickerIndex(-1, 'prev', 1), 0)
})

test('pickerOptionId/pickerListId 生成稳定 DOM id', () => {
  assert.equal(pickerOptionId(0, 0, 1), 'dss-pick-opt-0-0-1')
  assert.equal(pickerOptionId(1, 2, 0), 'dss-pick-opt-1-2-0')
  assert.equal(pickerListId(0, 1), 'dss-pick-list-0-1')
  assert.equal(pickerListId(2, 0), 'dss-pick-list-2-0')
})

test('otherCellSessionIds：返回其它格的非空 session id（同列另一行也算其它格）并去重', () => {
  const columns = [
    { splits: [], sessions: ['a', null] },
    { splits: [0.5], sessions: ['a', 'b'] },
    { splits: [], sessions: [null, undefined, '', 'c'] },
  ]
  assert.deepEqual(otherCellSessionIds(columns, 0, 0), ['a', 'b', 'c'])
  // 从 col1 row0 看：col1 row1 的 b 是其它格；col0 的 a 与 col2 的 c 也是
  assert.deepEqual(otherCellSessionIds(columns, 1, 0), ['a', 'b', 'c'])
  // 从 col1 row1 看：排除当前格 b，保留 col1 row0 的 a
  assert.deepEqual(otherCellSessionIds(columns, 1, 1), ['a', 'c'])
  // 仅当前格有会话 → 空
  assert.deepEqual(otherCellSessionIds([{ splits: [], sessions: ['x'] }], 0, 0), [])
  // 空格/非法输入
  assert.deepEqual(otherCellSessionIds([{ splits: [], sessions: [null, undefined, ''] }], 0, 0), [])
  assert.deepEqual(otherCellSessionIds([], 0, 0), [])
  assert.deepEqual(otherCellSessionIds(null, 0, 0), [])
})

test('otherCellSessionIds：重复会话 id 只返回一次', () => {
  assert.deepEqual(otherCellSessionIds([
    { splits: [], sessions: ['x'] },
    { split: null, sessions: ['x', 'x', 'y'] },
  ], 0, 0), ['x', 'y'])
})

test('availableSessionOptions：过滤 origin === subagent 的会话，普通会话保留', () => {
  const byId = {
    s1: { title: '普通会话' },
    s2: { origin: 'subagent', title: '子代理会话' },
    s3: { origin: 'subagent' },
    s4: { displayTitle: '另一个普通', title: '旧标题' },
  }
  assert.deepEqual(
    availableSessionOptions(byId, ['s1', 's2', 's3', 's4'], []),
    [
      { id: 's1', label: '普通会话' },
      { id: 's4', label: '另一个普通' },
    ],
  )
})

test('availableSessionOptions：排除 archived、保持 ids 顺序、缺失 row 跳过', () => {
  const byId = {
    a: { title: 'A' },
    b: { title: 'B' },
    c: {},
  }
  assert.deepEqual(
    availableSessionOptions(byId, ['c', 'b', 'missing', 'a'], ['b']),
    [
      { id: 'c', label: 'c' },
      { id: 'a', label: 'A' },
    ],
  )
})

test('availableSessionOptions：跳过空 id、重复 id', () => {
  const byId = { a: { title: 'A' }, '': { title: '空' } }
  assert.deepEqual(
    availableSessionOptions(byId, ['', null, undefined, 'a', 'a'], []),
    [{ id: 'a', label: 'A' }],
  )
})

test('availableSessionOptions：ids 缺省时回退 Object.keys(byId)', () => {
  const byId = { a: { title: 'A' }, b: { displayTitle: 'B' } }
  assert.deepEqual(
    availableSessionOptions(byId, undefined, undefined),
    [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ],
  )
  assert.deepEqual(
    availableSessionOptions(byId, null, 'not-array'),
    [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ],
  )
})

test('availableSessionOptions：入参容错（byId 非对象）', () => {
  assert.deepEqual(availableSessionOptions(null, ['a'], []), [])
  assert.deepEqual(availableSessionOptions(undefined, undefined, undefined), [])
  assert.deepEqual(availableSessionOptions('bad', ['a'], []), [])
})


test('availableWorkspaceOptions：按工作区快照顺序生成名称选项并过滤非法/重复', () => {
  const snapshot = { items: [
    { workspaceId: 'w-1', title: 'FDE', path: '/fde', sessionIds: [] },
    { workspaceId: 'w-1', title: '重复', path: '/dup', sessionIds: [] },
    { workspaceId: '', title: '空', path: '/empty', sessionIds: [] },
    { workspaceId: 'w-2', title: '', path: '/work', sessionIds: [] },
    { workspaceId: 'w-3', path: '/path', sessionIds: [] },
  ] }
  assert.deepEqual(availableWorkspaceOptions(snapshot), [
    { id: 'w-1', label: 'FDE' },
    { id: 'w-2', label: '/work' },
    { id: 'w-3', label: '/path' },
  ])
  assert.deepEqual(availableWorkspaceOptions(null), [])
  assert.deepEqual(availableWorkspaceOptions({ items: 'bad' }), [])
})

test('filterWorkspaceOptions：按工作区名称或 id 大小写不敏感过滤', () => {
  const opts = [{ id: 'w-1', label: 'FDE' }, { id: 'w-2', label: 'Skill_Library' }]
  assert.equal(filterWorkspaceOptions(opts, ''), opts)
  assert.deepEqual(filterWorkspaceOptions(opts, 'fde'), [opts[0]])
  assert.deepEqual(filterWorkspaceOptions(opts, 'W-2'), [opts[1]])
  assert.deepEqual(filterWorkspaceOptions(opts, '不存在'), [])
})

test('pickerEntries：工作区在前、会话在后、清空项末尾，index 连续', () => {
  const sessions = [{ id: 's-1', label: '会话 A' }]
  const workspaces = [{ id: 'w-1', label: '工作区 A' }]
  const rows = pickerEntries(sessions, workspaces, '清空')
  assert.deepEqual(rows, [
    { kind: 'workspace', id: 'w-1', label: '工作区 A', index: 0 },
    { kind: 'session', id: 's-1', label: '会话 A', index: 1 },
    { kind: 'clear', id: null, label: '清空', index: 2 },
  ])
  assert.deepEqual(pickerEntries([], [], '清空'), [{ kind: 'clear', id: null, label: '清空', index: 0 }])
})


test('sortSessionOptions：按时间倒序（updatedAt 新→旧）', () => {
  const opts = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }]
  const byId = { a: { updatedAt: 100 }, b: { updatedAt: 300 }, c: { updatedAt: 200 } }
  assert.deepEqual(sortSessionOptions(opts, 'time', { byId }).map(o => o.id), ['b', 'c', 'a'])
})

test('sortSessionOptions：按名称升序', () => {
  const opts = [{ id: 'a', label: 'Beta' }, { id: 'b', label: 'alpha' }, { id: 'c', label: '中文' }]
  assert.deepEqual(sortSessionOptions(opts, 'name', { byId: {} }).map(o => o.id), ['b', 'a', 'c'])
})

test('sortSessionOptions：按工作区归属排序，未归属会话排最后并保持原顺序', () => {
  const opts = [{ id: 'u1', label: 'U1' }, { id: 's2', label: 'S2' }, { id: 's1', label: 'S1' }, { id: 'w2a', label: 'W2A' }, { id: 'u2', label: 'U2' }]
  const workspaceItems = [
    { workspaceId: 'w1', title: 'W1', sessionIds: ['s1', 's2'] },
    { workspaceId: 'w2', title: 'W2', sessionIds: ['w2a'] },
  ]
  assert.deepEqual(sortSessionOptions(opts, 'workspace', { byId: {}, workspaceItems }).map(o => o.id), ['s1', 's2', 'w2a', 'u1', 'u2'])
})

test('sortSessionOptions：不修改原数组，非法 sort 按时间兜底', () => {
  const opts = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]
  const copy = opts.slice()
  const out = sortSessionOptions(opts, 'unknown', { byId: { a: { updatedAt: 1 }, b: { updatedAt: 2 } } })
  assert.deepEqual(out.map(o => o.id), ['b', 'a'])
  assert.deepEqual(opts, copy)
})


test('availableSessionOptions：过滤 blank 空白会话（工作区名回退标题不得出现在 V 列表）', () => {
  const byId = {
    'blank-1': { displayTitle: 'FDE', blank: true, updatedAt: 3 },
    'blank-2': { displayTitle: 'Skill_Library', blank: true, updatedAt: 2 },
    'real-1': { displayTitle: 'FDE 方案评审', blank: false, updatedAt: 2 },
    'real-2': { displayTitle: 'FDE', blank: false, updatedAt: 1 },
    'legacy': { displayTitle: '历史会话', updatedAt: 0 },
  }
  const ids = ['blank-1', 'blank-2', 'real-1', 'real-2', 'legacy']
  const out = availableSessionOptions(byId, ids, [])
  assert.deepEqual(out.map(o => o.id), ['real-1', 'real-2', 'legacy'])
})

test('sessionDisplayTitle：blank 会话显示所属工作区标题而非目录名占位', () => {
  const items = [
    { workspaceId: 'w1', title: 'FDE-2', path: '/home/liufs' },
    { workspaceId: 'w2', title: 'Skill_Library', path: '/home/liufs/Shared/common/Skill_Library' },
  ]
  assert.equal(sessionDisplayTitle({ blank: true, cwd: '/home/liufs' }, items, '新建会话', 'sid-x'), 'FDE-2')
  assert.equal(sessionDisplayTitle({ blank: true, cwd: '/home/liufs/Shared/common/Skill_Library' }, items, '新建会话', 'sid-x'), 'Skill_Library')
  // 无匹配工作区（未分组等）→ blankLabel
  assert.equal(sessionDisplayTitle({ blank: true, cwd: '/tmp/other' }, items, '新建会话', 'sid-x'), '新建会话')
  // blank 但无 cwd → blankLabel
  assert.equal(sessionDisplayTitle({ blank: true }, items, '新建会话', 'sid-x'), '新建会话')
})

test('sessionDisplayTitle：非 blank 会话沿用 displayTitle/title/fallback', () => {
  const items = [{ workspaceId: 'w1', title: 'FDE-2', path: '/home/liufs' }]
  assert.equal(sessionDisplayTitle({ blank: false, displayTitle: '真实标题', cwd: '/home/liufs' }, items, '新建会话', 'sid-x'), '真实标题')
  assert.equal(sessionDisplayTitle({ blank: false, title: '仅title', cwd: '/home/liufs' }, items, '新建会话', 'sid-x'), '仅title')
  assert.equal(sessionDisplayTitle({ blank: false, cwd: '/home/liufs' }, items, '新建会话', 'sid-x'), 'sid-x')
  assert.equal(sessionDisplayTitle(null, items, '新建会话', 'sid-x'), 'sid-x')
  assert.equal(sessionDisplayTitle(undefined, items, '新建会话', 'sid-x'), 'sid-x')
  // 工作区 title 为空字符串时回退 blankLabel
  assert.equal(sessionDisplayTitle({ blank: true, cwd: '/home/liufs' }, [{ workspaceId: 'w1', title: '', path: '/home/liufs' }], '新建会话', 'sid-x'), '新建会话')
})

test('paneHistoryNext 记录旧会话、清空前进栈并封顶步数', () => {
  let h = { back: [], forward: [] }
  h = paneHistoryNext(h, 'a', 'b')
  h = paneHistoryNext(h, 'b', 'c')
  assert.deepEqual(h.back, ['a', 'b'])
  assert.deepEqual(h.forward, [])
  const same = paneHistoryNext(h, 'c', 'c')
  assert.equal(same, h, '无变化须返回原引用')
  for (let i = 0; i < PANE_HISTORY_LIMIT + 5; i += 1) h = paneHistoryNext(h, 'x' + i, 'y' + i)
  assert.equal(h.back.length, PANE_HISTORY_LIMIT, '回退栈须封顶')
  assert.ok(!h.back.includes('a'), '最旧步须被丢弃')
})

test('paneHistoryBack/Forward 双向导航并跳过不可用会话', () => {
  const valid = new Set(['a', 'b', 'c'])
  const ok = id => valid.has(id)
  let h = { back: [], forward: [] }
  h = paneHistoryNext(h, 'a', 'b')
  h = paneHistoryNext(h, 'b', 'c')
  const r1 = paneHistoryBack(h, 'c', ok)
  assert.equal(r1.id, 'b')
  assert.deepEqual(r1.hist.back, ['a'])
  assert.deepEqual(r1.hist.forward, ['c'])
  const r2 = paneHistoryBack(r1.hist, 'b', ok)
  assert.equal(r2.id, 'a')
  const r3 = paneHistoryBack(r2.hist, 'a', ok)
  assert.equal(r3.id, null, '无步可退须返回 null')
  const f1 = paneHistoryForward(r1.hist, 'b', ok)
  assert.equal(f1.id, 'c')
  const f2 = paneHistoryForward(f1.hist, 'c', ok)
  assert.equal(f2.id, null)
  const h2 = { back: ['gone', 'a'], forward: [] }
  const r4 = paneHistoryBack(h2, 'b', ok)
  assert.equal(r4.id, 'a', '已归档/删除的会话须被跳过')
})

test('paneHistoryPick 报告被其它窗格占用的会话，再次选择时跳过', () => {
  const valid = new Set(['a', 'b', 'c'])
  const ok = id => valid.has(id)
  const inOther = id => id === 'b'
  let h = { back: [], forward: [] }
  h = paneHistoryNext(h, 'a', 'b')
  h = paneHistoryNext(h, 'b', 'c')
  const blocked = new Set()
  const p1 = paneHistoryPick(h, 'back', 'c', { blocked, isValid: ok, inOtherPane: inOther })
  assert.equal(p1.id, null)
  assert.equal(p1.blockedId, 'b')
  blocked.add('b')
  const p2 = paneHistoryPick(h, 'back', 'c', { blocked, isValid: ok, inOtherPane: inOther })
  assert.equal(p2.id, 'a')
  assert.equal(p2.blockedId, null)
})

test('paneHistoryMove 移除目标步并把当前会话压入对侧栈', () => {
  const h = { back: ['a', 'b'], forward: [] }
  const m = paneHistoryMove(h, 'back', 'b', 'c')
  assert.deepEqual(m.back, ['a'])
  assert.deepEqual(m.forward, ['c'])
  assert.equal(paneHistoryMove(h, 'forward', 'x', 'c'), h, '无该步须返回原引用')
})


test('审计回归：搜索重音不敏感；byId 原型键不生成假选项', () => {
  assert.deepEqual(filterPickerOptions([{ id: '1', label: 'Café 会议' }], 'cafe').map(o => o.id), ['1'])
  assert.deepEqual(filterWorkspaceOptions([{ id: 'w1', label: 'Résumé' }], 'resume').map(o => o.id), ['w1'])
  assert.deepEqual(availableSessionOptions({}, ['constructor', 'toString', 'normal'], []), [])
  assert.deepEqual(availableSessionOptions({ constructor: { title: 'x' }, normal: { title: 'n' } }, ['constructor', 'normal'], []).map(o => o.id), ['constructor', 'normal'])
})


test('paneHistoryMove 两侧栈长度封顶（PANE_HISTORY_LIMIT）', () => {
  let h = { back: [], forward: [] }
  for (let i = 0; i < PANE_HISTORY_LIMIT + 8; i += 1) {
    h = { ...h, forward: ['x'] }
    h = paneHistoryMove(h, 'forward', 'x', 'c' + i)
  }
  assert.ok(h.back.length <= PANE_HISTORY_LIMIT, '回退栈须封顶')
  let f = { back: [], forward: [] }
  for (let i = 0; i < PANE_HISTORY_LIMIT + 8; i += 1) {
    f = { ...f, back: ['x'] }
    f = paneHistoryMove(f, 'back', 'x', 'd' + i)
  }
  assert.ok(f.forward.length <= PANE_HISTORY_LIMIT, '前进栈须封顶')
})
