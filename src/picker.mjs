// 会话选择器纯函数：过滤、行构造、键盘导航索引循环、无障碍 DOM id。
// 不依赖 DOM/window，无副作用。

// 搜索归一化：大小写与重音不敏感（Unicode NFD 去组合符；normalize 不可用时退回小写）。
function foldSearchText(value) {
  const text = value === null || value === undefined ? '' : String(value)
  try {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  } catch {
    return text.toLowerCase()
  }
}

// options=[{ id, label }]；query 为字符串（trim + 重音/大小写折叠）。
// 空查询返回原数组（不复制）；否则按 label 或 id 重音/大小写不敏感 includes 过滤。
export function filterPickerOptions(options, query) {
  const list = Array.isArray(options) ? options : []
  const q = typeof query === 'string' ? foldSearchText(query.trim()) : ''
  if (!q) return list
  return list.filter((option) => {
    if (!option || typeof option !== 'object') return false
    const label = foldSearchText(option.label)
    const id = foldSearchText(option.id)
    return label.includes(q) || id.includes(q)
  })
}

// 会话项（带键盘导航用 index）+ 末尾清空项（index = filtered.length）。
export function pickerRows(filtered, clearLabel) {
  const list = Array.isArray(filtered) ? filtered : []
  const rows = list.map((option, index) => ({
    kind: 'session',
    id: option ? option.id : null,
    label: option ? option.label : '',
    index,
  }))
  rows.push({ kind: 'clear', id: null, label: clearLabel, index: list.length })
  return rows
}

// 键盘导航索引：action ∈ 'next' | 'prev' | 'home' | 'end'。
export function nextPickerIndex(current, action, length) {
  if (!Number.isInteger(length) || length <= 0) return -1
  const valid = Number.isInteger(current) && current >= 0 && current < length
  if (!valid) {
    if (action === 'prev' || action === 'end') return length - 1
    return 0
  }
  if (action === 'prev') return (current - 1 + length) % length
  if (action === 'home') return 0
  if (action === 'end') return length - 1
  return (current + 1) % length
}

export function pickerOptionId(col, row, index) {
  return `dss-pick-opt-${col}-${row}-${index}`
}

export function pickerListId(col, row) {
  return `dss-pick-list-${col}-${row}`
}

// 可用会话选项（供选择器展示）：按 ids 顺序生成 [{ id, label }]；
// 跳过空 id、重复 id、已归档 id、缺失 row，以及子 agent 会话（origin === 'subagent'）。
export function availableSessionOptions(byIdParam, idsParam, archivedSessionIds) {
  const byId = byIdParam && typeof byIdParam === 'object' ? byIdParam : {}
  const archived = new Set(
    Array.isArray(archivedSessionIds)
      ? archivedSessionIds
      : [],
  )
  const ids = Array.isArray(idsParam) ? idsParam : Object.keys(byId)
  const options = []
  const seen = new Set()
  for (const id of ids) {
    if (!id || seen.has(id) || archived.has(id)) continue
    const row = Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null
    if (!row) continue
    if (row.blank === true) continue
    if (row.origin === 'subagent') continue
    seen.add(id)
    const label = row.displayTitle || row.title || id
    options.push({ id, label })
  }
  return options
}

// 其它格中非空的 session id（排除 (col,row) 当前格；同列另一行也算其它格），去重保序。
export function otherCellSessionIds(columns, col, row) {
  const ids = []
  if (!Array.isArray(columns)) return ids
  const seen = new Set()
  for (let c = 0; c < columns.length; c++) {
    const column = columns[c]
    const sessions = column && Array.isArray(column.sessions) ? column.sessions : []
    for (let r = 0; r < sessions.length; r++) {
      if (c === col && r === row) continue
      const id = sessions[r]
      if (id === null || id === undefined || id === '') continue
      if (seen.has(id)) continue
      seen.add(id)
      ids.push(id)
    }
  }
  return ids
}

// 工作区选项（供选择器顶部的工作区行）：按快照顺序生成 [{ id, label }]；
// 跳过缺失/空 workspaceId/重复项；名称优先 title，其次 path，最后 workspaceId。
export function availableWorkspaceOptions(workspaceSnapshot) {
  const items = Array.isArray(workspaceSnapshot)
    ? workspaceSnapshot
    : (workspaceSnapshot && Array.isArray(workspaceSnapshot.items) ? workspaceSnapshot.items : [])
  const options = []
  const seen = new Set()
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const id = item.workspaceId
    if (!id || seen.has(id)) continue
    seen.add(id)
    const label = item.title || item.path || String(id)
    options.push({ id, label })
  }
  return options
}

// 工作区选项过滤：空查询返回原数组；否则按 label 或 id 大小写不敏感 includes。
export function filterWorkspaceOptions(options, query) {
  const list = Array.isArray(options) ? options : []
  const q = typeof query === 'string' ? foldSearchText(query.trim()) : ''
  if (!q) return list
  return list.filter((option) => {
    if (!option || typeof option !== 'object') return false
    const label = foldSearchText(option.label)
    const id = foldSearchText(option.id)
    return label.includes(q) || id.includes(q)
  })
}

// 会话选择器的统一行列表：工作区行在前、会话行在中、清空项在末尾，index 从 0 连续。
export function pickerEntries(sessionOptions, workspaceOptions, clearLabel) {
  const sessions = Array.isArray(sessionOptions) ? sessionOptions : []
  const workspaces = Array.isArray(workspaceOptions) ? workspaceOptions : []
  let index = 0
  const rows = []
  for (const option of workspaces) {
    rows.push({
      kind: 'workspace',
      id: option ? option.id : null,
      label: option ? option.label : '',
      index: index++,
    })
  }
  for (const option of sessions) {
    rows.push({
      kind: 'session',
      id: option ? option.id : null,
      label: option ? option.label : '',
      index: index++,
    })
  }
  rows.push({ kind: 'clear', id: null, label: clearLabel, index: index++ })
  return rows
}

// 会话排序：time=updatedAt 倒序；name=名称升序（localeCompare + 数字感知）；workspace=按工作区顺序与工作区内会话顺序，未归属最后；非法值按 time 兜底。
export function sortSessionOptions(options, sort, context) {
  const list = Array.isArray(options) ? options.slice() : []
  const byId = context && context.byId && typeof context.byId === 'object' ? context.byId : {}
  const workspaceItems = context && Array.isArray(context.workspaceItems) ? context.workspaceItems : []
  const indexed = list.map((option, index) => ({ option, index }))
  if (sort === 'name') {
    indexed.sort((a, b) => {
      const la = a.option && a.option.label !== undefined && a.option.label !== null ? String(a.option.label) : ''
      const lb = b.option && b.option.label !== undefined && b.option.label !== null ? String(b.option.label) : ''
      const cmp = la.localeCompare(lb, 'en', { numeric: true, sensitivity: 'base' })
      if (cmp !== 0) return cmp
      return a.index - b.index
    })
    return indexed.map(x => x.option)
  }
  if (sort === 'workspace') {
    const rank = new Map()
    for (let wi = 0; wi < workspaceItems.length; wi++) {
      const item = workspaceItems[wi]
      if (!item || typeof item !== 'object') continue
      const ids = Array.isArray(item.sessionIds) ? item.sessionIds : []
      for (let si = 0; si < ids.length; si++) {
        const id = ids[si]
        if (id && !rank.has(id)) rank.set(id, [wi, si])
      }
    }
    indexed.sort((a, b) => {
      const ra = rank.get(a.option && a.option.id)
      const rb = rank.get(b.option && b.option.id)
      const wa = ra ? ra[0] : Number.MAX_SAFE_INTEGER
      const wb = rb ? rb[0] : Number.MAX_SAFE_INTEGER
      if (wa !== wb) return wa - wb
      const sa = ra ? ra[1] : Number.MAX_SAFE_INTEGER
      const sb = rb ? rb[1] : Number.MAX_SAFE_INTEGER
      if (sa !== sb) return sa - sb
      return a.index - b.index
    })
    return indexed.map(x => x.option)
  }
  // 默认/非法值：时间倒序
  indexed.sort((a, b) => {
    const ida = a.option && a.option.id
    const idb = b.option && b.option.id
    const rowA = ida !== null && ida !== undefined && Object.prototype.hasOwnProperty.call(byId, ida) ? byId[ida] : null
    const rowB = idb !== null && idb !== undefined && Object.prototype.hasOwnProperty.call(byId, idb) ? byId[idb] : null
    const ta = Number(rowA && rowA.updatedAt)
    const tb = Number(rowB && rowB.updatedAt)
    const va = Number.isFinite(ta) ? ta : 0
    const vb = Number.isFinite(tb) ? tb : 0
    if (vb !== va) return vb - va
    return a.index - b.index
  })
  return indexed.map(x => x.option)
}

// 窗格/重命名标题：blank 空白会话显示所属工作区标题（宿主 displayTitle 对 blank 回退为 cwd 目录名，
// 会与所选工作区名冲突），无匹配工作区时用 blankLabel；非 blank 沿用 displayTitle/title，最后 fallback。
export function sessionDisplayTitle(info, workspaceItems, blankLabel, fallback) {
  if (!info || typeof info !== 'object') return fallback
  if (info.blank === true) {
    const cwd = typeof info.cwd === 'string' ? info.cwd : ''
    const items = Array.isArray(workspaceItems) ? workspaceItems : []
    for (const item of items) {
      if (!item || typeof item !== 'object') continue
      if (item.path === cwd && typeof item.title === 'string' && item.title !== '') return item.title
    }
    return blankLabel
  }
  const title = typeof info.displayTitle === 'string' && info.displayTitle !== ''
    ? info.displayTitle
    : (typeof info.title === 'string' && info.title !== '' ? info.title : '')
  return title !== '' ? title : fallback
}

// 窗格历史导航：回退/前进栈只记会话 id、不 retain 引用（每步仅几十字节），
// 导航时由控制器按需重新 retain，开销极小，因此可保存多步历史。
export const PANE_HISTORY_LIMIT = 12

export function paneHistoryNext(hist, prevId, nextId) {
  if (prevId === nextId) return hist
  const back = prevId ? [...(hist.back || []), prevId] : (hist.back || [])
  const trimmed = back.length > PANE_HISTORY_LIMIT ? back.slice(back.length - PANE_HISTORY_LIMIT) : back
  return { back: trimmed, forward: [] }
}

export function paneHistoryBack(hist, currentId, isValid) {
  const back = hist.back || []
  for (let i = back.length - 1; i >= 0; i -= 1) {
    const id = back[i]
    if (id === currentId) continue
    if (isValid && !isValid(id)) continue
    const nextBack = back.slice()
    nextBack.splice(i, 1)
    const forward = currentId ? [currentId, ...(hist.forward || [])] : (hist.forward || [])
    return { id, hist: { back: nextBack, forward } }
  }
  return { id: null, hist }
}

export function paneHistoryForward(hist, currentId, isValid) {
  const forward = hist.forward || []
  for (let i = 0; i < forward.length; i += 1) {
    const id = forward[i]
    if (id === currentId) continue
    if (isValid && !isValid(id)) continue
    const nextForward = forward.slice()
    nextForward.splice(i, 1)
    const back = currentId ? [...(hist.back || []), currentId] : (hist.back || [])
    return { id, hist: { back, forward: nextForward } }
  }
  return { id: null, hist }
}

// 历史导航选择：从栈顶跳过无效与“本轮已报告占用”的步，返回可导航 id 或被占用 id。
export function paneHistoryPick(hist, dir, currentId, opts) {
  const { blocked = null, isValid = null, inOtherPane = null } = opts || {}
  const stack = dir === 'back' ? (hist.back || []) : (hist.forward || [])
  const order = dir === 'back' ? [...stack].reverse() : [...stack]
  for (const id of order) {
    if (id === currentId) continue
    if (blocked && blocked.has(id)) continue
    if (isValid && !isValid(id)) continue
    if (inOtherPane && inOtherPane(id)) return { id: null, blockedId: id }
    return { id, blockedId: null }
  }
  return { id: null, blockedId: null }
}

// 历史导航执行：从指定栈移除 id，并把 currentId 压入对侧栈。
export function paneHistoryMove(hist, dir, id, currentId) {
  if (!id) return hist
  const back = (hist.back || []).slice()
  const forward = (hist.forward || []).slice()
  if (dir === 'back') {
    const i = back.indexOf(id)
    if (i < 0) return hist
    back.splice(i, 1)
  } else {
    const j = forward.indexOf(id)
    if (j < 0) return hist
    forward.splice(j, 1)
  }
  if (currentId) {
    if (dir === 'back') forward.push(currentId)
    else back.push(currentId)
  }
  // 两侧栈均封顶（与 paneHistoryNext 一致），避免长期来回导航导致数组无限增长
  const trimTail = (arr) => (arr.length > PANE_HISTORY_LIMIT ? arr.slice(arr.length - PANE_HISTORY_LIMIT) : arr)
  return { back: trimTail(back), forward: trimTail(forward) }
}
