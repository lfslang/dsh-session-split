// session-split 状态模型核心：全部为纯函数，无 window/localStorage 访问。
// 规则来源：docs/specs/2026-12-16-session-split-design.md §4.2 与 .workflow/task-1-brief.md。
// v2（2026-12）：竖线最多 5 条（6 列），每列横线最多 5 条（6 行），总计最多 36 格；
// 列结构升级为 { splits: number[], sessions: (string|null)[] }；parseState 兼容迁移 v1 的 { split }。

export const STORAGE_KEY = 'dsh-session-split.v1'
export const NARROW_QUERY = '(max-width: 1023px)'
export const SPLIT_SOURCE = 'sessionSplit'
export const STATE_VERSION = 2
export const MAX_VERTICAL = 5
export const MAX_COLUMNS = 6
export const MAX_HORIZONTAL = 5
export const MAX_CELLS = 36
export const INPUT_HEIGHT_MIN = 96
export const INPUT_HEIGHT_MAX = 420
export const INPUT_HEIGHT_DEFAULT = 140
export const INPUT_HEIGHT_STEP = 8
export const HALO_LEVEL_MIN = 0
export const HALO_LEVEL_MAX = 100
export const HALO_LEVEL_DEFAULT = 50
export const HALO_LEVEL_STEP = 5
export const HEADER_STYLES = ['bar', 'underline', 'card', 'pill', 'minimal']
export const HEADER_STYLE_DEFAULT = 'bar'
export const MIN_FRACTION = 0.02

const SESSION_ID_MAX = 512

function normalizeInputHeight(value) {
  return Math.min(INPUT_HEIGHT_MAX, Math.max(INPUT_HEIGHT_MIN, Math.round(value)))
}

function clampFraction(value) {
  if (Number.isNaN(value)) return MIN_FRACTION
  if (value === Infinity) return 1 - MIN_FRACTION
  if (value === -Infinity) return MIN_FRACTION
  return Math.min(1 - MIN_FRACTION, Math.max(MIN_FRACTION, value))
}

export function isValidSessionId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= SESSION_ID_MAX && !/[\u0000-\u001f\u007f]/.test(id)
}

export function isFraction(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1
}

function emptyColumn() {
  return { splits: [], sessions: [null] }
}

export function defaultState({ narrow }) {
  if (narrow) {
    return { version: STATE_VERSION, enabled: false, vertical: [], columns: [emptyColumn()], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: INPUT_HEIGHT_DEFAULT, headerStyle: HEADER_STYLE_DEFAULT, strongFocus: true, haloLevel: HALO_LEVEL_DEFAULT, starGuideOff: false, ecoMode: true }
  }
  return { version: STATE_VERSION, enabled: true, vertical: [0.5], columns: [emptyColumn(), emptyColumn()], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: INPUT_HEIGHT_DEFAULT, headerStyle: HEADER_STYLE_DEFAULT, strongFocus: true, haloLevel: HALO_LEVEL_DEFAULT, starGuideOff: false, ecoMode: true }
}

export function serializeState(state) {
  return JSON.stringify(state)
}

function isCellValid(state, col, row) {
  if (!Number.isInteger(col) || !Number.isInteger(row)) return false
  if (col < 0 || col >= state.columns.length) return false
  const c = state.columns[col]
  if (!c || !Array.isArray(c.sessions) || row < 0 || row >= c.sessions.length) return false
  return true
}

// 严格递增且全部为 fraction；clamp 后仍须严格递增。
function normalizeSplits(rawSplits, maxCount) {
  if (!Array.isArray(rawSplits) || rawSplits.length > maxCount) return null
  const out = []
  for (let i = 0; i < rawSplits.length; i++) {
    if (!isFraction(rawSplits[i])) return null
    const v = clampFraction(rawSplits[i])
    if (i > 0 && !(out[i - 1] < v)) return null
    out.push(v)
  }
  return out
}

function normalizeSessions(rawSessions, expectedLength) {
  if (!Array.isArray(rawSessions) || rawSessions.length !== expectedLength) return null
  return rawSessions.map(id => (id === null ? null : (isValidSessionId(id) ? id : null)))
}

export function parseState(raw, { narrow }) {
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    return defaultState({ narrow })
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return defaultState({ narrow })
  if (data.version !== 1 && data.version !== STATE_VERSION) return defaultState({ narrow })
  const legacy = data.version === 1
  const { vertical, columns } = data
  if (!Array.isArray(vertical) || vertical.length > MAX_VERTICAL) return defaultState({ narrow })
  const normVertical = []
  for (let i = 0; i < vertical.length; i++) {
    if (!isFraction(vertical[i])) return defaultState({ narrow })
    const v = clampFraction(vertical[i])
    if (i > 0 && !(normVertical[i - 1] < v)) return defaultState({ narrow })
    normVertical.push(v)
  }
  if (!Array.isArray(columns) || columns.length !== vertical.length + 1) return defaultState({ narrow })
  const normColumns = []
  for (const col of columns) {
    if (!col || typeof col !== 'object' || Array.isArray(col)) return defaultState({ narrow })
    let splits
    let sessions
    if (legacy) {
      // v1：列结构为 { split: number|null, sessions: [...] }
      const { split } = col
      if (split === null) {
        splits = []
        sessions = normalizeSessions(col.sessions, 1)
      } else {
        if (!isFraction(split)) return defaultState({ narrow })
        splits = [clampFraction(split)]
        sessions = normalizeSessions(col.sessions, 2)
      }
    } else {
      // v2：列结构为 { splits: number[], sessions: [...] }
      splits = normalizeSplits(col.splits, MAX_HORIZONTAL)
      if (splits === null) return defaultState({ narrow })
      sessions = normalizeSessions(col.sessions, splits.length + 1)
    }
    if (sessions === null) return defaultState({ narrow })
    normColumns.push({ splits, sessions })
  }
  // 跨列去重（后出现置 null）
  const seen = new Set()
  for (const col of normColumns) {
    col.sessions = col.sessions.map(id => {
      if (id === null) return null
      if (seen.has(id)) return null
      seen.add(id)
      return id
    })
  }
  let active = { col: 0, row: 0 }
  const a = data.active
  if (a && typeof a === 'object' && isCellValid({ columns: normColumns }, a.col, a.row)) {
    active = { col: a.col, row: a.row }
  }
  const enabled = typeof data.enabled === 'boolean' ? data.enabled : !narrow
  const tabsSaved = data.tabsSaved === true
  const inputHeight = typeof data.inputHeight === 'number' && Number.isFinite(data.inputHeight)
    ? normalizeInputHeight(data.inputHeight)
    : INPUT_HEIGHT_DEFAULT
  const headerStyle = HEADER_STYLES.includes(data.headerStyle) ? data.headerStyle : HEADER_STYLE_DEFAULT
  const strongFocus = data.strongFocus !== false
  const rawHaloLevel = typeof data.haloLevel === 'number' && Number.isFinite(data.haloLevel)
    ? Math.min(HALO_LEVEL_MAX, Math.max(HALO_LEVEL_MIN, Math.round(data.haloLevel)))
    : HALO_LEVEL_DEFAULT
  return { version: STATE_VERSION, enabled, vertical: normVertical, columns: normColumns, active, tabsSaved, inputHeight, headerStyle, strongFocus, haloLevel: rawHaloLevel, starGuideOff: data.starGuideOff === true, ecoMode: data.ecoMode !== false }
}

export function setEnabled(state, enabled) {
  if (state.enabled === enabled) return state
  return { ...state, enabled }
}

export function setInputHeight(state, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return state
  const next = normalizeInputHeight(value)
  if (state.inputHeight === next) return state
  return { ...state, inputHeight: next }
}

export function setHeaderStyle(state, style) {
  if (!HEADER_STYLES.includes(style)) return state
  if (state.headerStyle === style) return state
  return { ...state, headerStyle: style }
}

export function setStrongFocus(state, enabled) {
  if (typeof enabled !== 'boolean') return state
  if (state.strongFocus === enabled) return state
  return { ...state, strongFocus: enabled }
}

export function setHaloLevel(state, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return state
  const next = Math.min(HALO_LEVEL_MAX, Math.max(HALO_LEVEL_MIN, Math.round(value)))
  if (state.haloLevel === next) return state
  return { ...state, haloLevel: next }
}

// Star 引导卡片：关闭后持久化，不再显示
export function dismissStarGuide(state) {
  if (!state || state.starGuideOff === true) return state
  return { ...state, starGuideOff: true }
}

// 窗格 hero/phase 判定：复刻宿主 ConversationMainPanel 的规则——
// 空白会话（未发首条消息）显示宿主原生新建页（hero）；加载中且摘要未知先 settling；其余 active。
export function paneHeroPhase(session, conversation, summaryBlank) {
  const shellPhase = session === undefined || conversation === undefined
    ? 'blank'
    : ((conversation && conversation.activeTargets && conversation.activeTargets.size > 0)
      || (!session.blank && !session.awaitingFirstTurn) || session.running)
      ? 'active'
      : session.promptAttempted ? 'engaging' : 'blank'
  const openState = session === undefined ? undefined : session.openState
  const settling = shellPhase === 'blank' && openState === 'loading' && summaryBlank !== true
  const hero = shellPhase === 'blank' && (openState === 'open' || summaryBlank === true)
  return { hero, phase: settling ? 'settling' : hero ? 'hero' : 'active' }
}

// 节能模式：开＝聚焦/后台释放生效（默认）；关＝保留全部会话引用，回前台零加载
export function setEcoMode(state, enabled) {
  const value = enabled !== false
  if (!state || state.ecoMode === value) return state
  return { ...state, ecoMode: value }
}

// 新增分割线（列/行共用同一策略）：既有位置按 fraction 同比例压缩，末尾追加 fraction；
// 压缩后无法保持严格递增则返回 null（调用方返回原 state）。
function appendCompressed(positions, fraction) {
  const next = positions.map(v => clampFraction(v * fraction))
  for (let i = 1; i < next.length; i++) {
    if (!(next[i - 1] < next[i])) return null
  }
  if (next.length > 0 && !(next[next.length - 1] < fraction)) return null
  return [...next, fraction]
}

export function addVertical(state, fraction) {
  if (state.vertical.length >= MAX_VERTICAL || state.columns.length >= MAX_COLUMNS || !isFraction(fraction)) return state
  if (fraction < MIN_FRACTION || fraction > 1 - MIN_FRACTION) return state
  // 新增列：既有列整体按 fraction 同比例压缩到 [0, fraction]，右侧 [fraction, 1] 追加新空列。
  const vertical = appendCompressed(state.vertical, fraction)
  if (vertical === null) return state
  const last = state.columns[state.columns.length - 1] || emptyColumn()
  const lastSplits = Array.isArray(last.splits) ? last.splits : []
  const newCol = { splits: [...lastSplits], sessions: lastSplits.map(() => null).concat([null]) }
  const columns = [...state.columns, newCol]
  return { ...state, vertical, columns }
}

export function moveVertical(state, index, fraction) {
  if (!Number.isInteger(index) || index < 0 || index >= state.vertical.length) return state
  if (!isFraction(fraction)) return state
  if (fraction < MIN_FRACTION || fraction > 1 - MIN_FRACTION) return state
  if (state.vertical[index] === fraction) return state
  const left = index === 0 ? 0 : state.vertical[index - 1]
  const right = index === state.vertical.length - 1 ? 1 : state.vertical[index + 1]
  if (!(left < fraction && fraction < right)) return state
  const vertical = [...state.vertical]
  vertical[index] = fraction
  return { ...state, vertical }
}

// 整组替换竖线比例（用于 N 列合并重分配动画收尾）：长度须与现有竖线一致且严格递增。
export function setVertical(state, vertical) {
  if (!Array.isArray(vertical) || vertical.length !== state.vertical.length) return state
  for (let i = 0; i < vertical.length; i++) {
    if (!isFraction(vertical[i])) return state
    if (vertical[i] < MIN_FRACTION || vertical[i] > 1 - MIN_FRACTION) return state
    if (i > 0 && !(vertical[i - 1] < vertical[i])) return state
  }
  if (state.vertical.every((v, i) => v === vertical[i])) return state
  return { ...state, vertical: [...vertical] }
}

// 合并两列的 splits：行数取两侧较大值；优先保留 keep 侧分割位置，缺失位置用 other 侧同位值补足，
// 仍缺失或与前一分割线冲突时，在剩余空间内均分补齐，保证严格递增且长度 = rows - 1。
function mergeSplits(keepSplits, otherSplits, rows) {
  if (rows <= 1) return []
  const keep = Array.isArray(keepSplits) ? keepSplits : []
  const other = Array.isArray(otherSplits) ? otherSplits : []
  const out = []
  const need = rows - 1
  for (let i = 0; i < need; i++) {
    const prev = out.length > 0 ? out[out.length - 1] : 0
    const cand = typeof keep[i] === 'number' && isFraction(keep[i]) && keep[i] > prev
      ? keep[i]
      : (typeof other[i] === 'number' && isFraction(other[i]) && other[i] > prev ? other[i] : null)
    if (cand !== null) {
      out.push(Math.min(1 - MIN_FRACTION, cand))
    } else {
      const remaining = rows - i
      out.push(prev + (1 - prev) / remaining)
    }
  }
  // 最终校验：所有分割线须在 [MIN_FRACTION, 1-MIN_FRACTION] 且严格递增；
  // 不满足（回填越界/夹紧冲突）时回退均分，避免重载 parseState 整份状态回退默认。
  for (let i = 0; i < out.length; i++) {
    const v = out[i]
    if (!(v >= MIN_FRACTION && v <= 1 - MIN_FRACTION)) return evenBoundaries(rows)
    if (i > 0 && !(out[i - 1] < v)) return evenBoundaries(rows)
  }
  return out
}

export function removeVertical(state, index, keepSide = 'left') {
  if (!Number.isInteger(index) || index < 0 || index >= state.vertical.length) return state
  const left = state.columns[index]
  const right = state.columns[index + 1]
  const rows = Math.max(left.sessions.length, right.sessions.length)
  const sessions = []
  const seen = new Set()
  const keepRight = keepSide === 'right'
  for (let r = 0; r < rows; r++) {
    const id = keepRight
      ? (right.sessions[r] ?? left.sessions[r] ?? null)
      : (left.sessions[r] ?? right.sessions[r] ?? null)
    if (id !== null && seen.has(id)) {
      sessions.push(null)
    } else {
      if (id !== null) seen.add(id)
      sessions.push(id)
    }
  }
  const keepSplits = keepRight ? right.splits : left.splits
  const otherSplits = keepRight ? left.splits : right.splits
  const splits = rows > 1 ? mergeSplits(keepSplits, otherSplits, rows) : []
  const merged = { splits, sessions }
  const columns = [...state.columns.slice(0, index), merged, ...state.columns.slice(index + 2)]
  const vertical = state.vertical.filter((_, i) => i !== index)
  let active = state.active
  if (state.active.col === index || state.active.col === index + 1) {
    active = { col: index, row: Math.min(state.active.row, sessions.length - 1) }
  } else if (state.active.col > index + 1) {
    active = { col: state.active.col - 1, row: state.active.row }
  }
  return { ...state, vertical, columns, active }
}

// 新增横线（弹性分配，与新增列严格对称）：控制点在列顶部；拖到 fraction 时新行占顶部 [0, fraction]（高度 fraction），
// 既有行按原高度比例压缩到下方 [fraction, 1]（× (1 - fraction)）；既有行会话下移保留，active 在本列时 row + 1。
export function addHorizontal(state, colIndex, fraction) {
  if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= state.columns.length) return state
  if (allCells(state).length >= MAX_CELLS) return state
  const col = state.columns[colIndex]
  const splits = Array.isArray(col.splits) ? col.splits : []
  if (splits.length >= MAX_HORIZONTAL || !isFraction(fraction)) return state
  if (fraction < MIN_FRACTION || fraction > 1 - MIN_FRACTION) return state
  const mapped = splits.map(s => clampFraction(fraction + s * (1 - fraction)))
  for (let i = 1; i < mapped.length; i++) {
    if (!(mapped[i - 1] < mapped[i])) return state
  }
  if (mapped.length > 0 && !(mapped[0] > fraction)) return state
  const nextSplits = [fraction, ...mapped]
  const nextSessions = [null, ...col.sessions]
  const updated = { splits: nextSplits, sessions: nextSessions }
  const columns = [...state.columns.slice(0, colIndex), updated, ...state.columns.slice(colIndex + 1)]
  let active = state.active
  if (active.col === colIndex) active = { col: active.col, row: active.row + 1 }
  return { ...state, columns, active }
}

export function moveHorizontal(state, colIndex, splitIndex, fraction) {
  if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= state.columns.length) return state
  const col = state.columns[colIndex]
  const splits = col && Array.isArray(col.splits) ? col.splits : []
  if (!Number.isInteger(splitIndex) || splitIndex < 0 || splitIndex >= splits.length) return state
  if (!isFraction(fraction)) return state
  if (fraction < MIN_FRACTION || fraction > 1 - MIN_FRACTION) return state
  if (splits[splitIndex] === fraction) return state
  const left = splitIndex === 0 ? 0 : splits[splitIndex - 1]
  const right = splitIndex === splits.length - 1 ? 1 : splits[splitIndex + 1]
  if (!(left < fraction && fraction < right)) return state
  const nextSplits = [...splits]
  nextSplits[splitIndex] = fraction
  const updated = { ...col, splits: nextSplits }
  const columns = [...state.columns.slice(0, colIndex), updated, ...state.columns.slice(colIndex + 1)]
  return { ...state, columns }
}

// 删除一条横线，合并它上下两行；保留行优先 keepRow（0 上行 / 1 下行），否则激活行在合并范围内取激活行，否则上行。
export function removeHorizontal(state, colIndex, splitIndex, keepRow = null) {
  if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= state.columns.length) return state
  const col = state.columns[colIndex]
  const splits = Array.isArray(col.splits) ? col.splits : []
  if (!Number.isInteger(splitIndex) || splitIndex < 0 || splitIndex >= splits.length) return state
  const upper = splitIndex
  const lower = splitIndex + 1
  let preferredRow
  if (keepRow === 0 || keepRow === 1) preferredRow = splitIndex + keepRow
  else if (state.active.col === colIndex && (state.active.row === upper || state.active.row === lower)) preferredRow = state.active.row
  else preferredRow = upper
  const other = preferredRow === upper ? lower : upper
  const keepId = col.sessions[preferredRow] ?? col.sessions[other] ?? null
  const sessions = [...col.sessions.slice(0, upper), keepId, ...col.sessions.slice(lower + 1)]
  const nextSplits = splits.filter((_, i) => i !== splitIndex)
  const updated = { splits: nextSplits, sessions }
  const columns = [...state.columns.slice(0, colIndex), updated, ...state.columns.slice(colIndex + 1)]
  let active = state.active
  if (state.active.col === colIndex) {
    if (state.active.row > lower) active = { col: colIndex, row: state.active.row - 1 }
    else if (state.active.row === upper || state.active.row === lower) active = { col: colIndex, row: upper }
  }
  return { ...state, columns, active }
}

// 将剩余段长度归一化为累计边界（去掉末尾 1）；边界越界或非严格递增时返回 null（调用方回退均分）。
function normalizeProportions(values) {
  if (!Array.isArray(values) || values.length === 0) return []
  const total = values.reduce((a, b) => a + b, 0)
  if (!(total > 0)) return null
  const out = []
  let acc = 0
  for (let i = 0; i < values.length - 1; i++) {
    acc += values[i] / total
    if (!(acc > MIN_FRACTION && acc < 1 - MIN_FRACTION)) return null
    if (out.length > 0 && !(out[out.length - 1] < acc)) return null
    out.push(acc)
  }
  return out
}

function evenBoundaries(count) {
  const out = []
  for (let i = 1; i < count; i++) out.push(i / count)
  return out
}

// 关闭窗格（v0.4.x）：从分屏移除该格。
// - 本列只有一格（无横线）：删除整列，剩余列宽按各自原宽度的比例等比例分配满宽（归一化）；
// - 本列有多行：删除该行，本列剩余行高按各自原高度的比例等比例分配（归一化）；
// - 至少保留一格（单格状态返回原引用）；被关闭的会话只是从分屏移除，会话本身不结束。
export function closeCell(state, col, row) {
  if (!isCellValid(state, col, row)) return state
  if (allCells(state).length <= 1) return state
  const column = state.columns[col]
  const rows = column.sessions.length
  if (rows === 1) {
    const widths = []
    for (let i = 0; i < state.columns.length; i++) {
      const left = i === 0 ? 0 : state.vertical[i - 1]
      const right = i === state.columns.length - 1 ? 1 : state.vertical[i]
      widths.push(right - left)
    }
    const remaining = widths.filter((_, i) => i !== col)
    const vertical = normalizeProportions(remaining) ?? evenBoundaries(remaining.length)
    const columns = state.columns.filter((_, i) => i !== col)
    let active = state.active
    if (active.col > col) active = { col: active.col - 1, row: active.row }
    else if (active.col === col) active = { col: Math.min(col, columns.length - 1), row: 0 }
    return { ...state, vertical, columns, active }
  }
  const boundaries = [0, ...column.splits, 1]
  const heights = []
  for (let i = 0; i < boundaries.length - 1; i++) heights.push(boundaries[i + 1] - boundaries[i])
  const remaining = heights.filter((_, i) => i !== row)
  const splits = normalizeProportions(remaining) ?? evenBoundaries(remaining.length)
  const sessions = column.sessions.filter((_, i) => i !== row)
  const updated = { splits, sessions }
  const columns = [...state.columns.slice(0, col), updated, ...state.columns.slice(col + 1)]
  let active = state.active
  if (active.col === col) {
    if (active.row === row) active = { col, row: Math.min(row, sessions.length - 1) }
    else if (active.row > row) active = { col, row: active.row - 1 }
  }
  return { ...state, columns, active }
}

// 将 id 写入目标格；同 id 在其它格先清空。坐标/id 非法或无变化返回原 state。
function writeCell(state, col, row, id) {
  if (!isCellValid(state, col, row)) return state
  if (id !== null && !isValidSessionId(id)) return state
  const target = state.columns[col]
  const cur = target.sessions[row]
  if (cur === id) return state
  const columns = state.columns.map((c, ci) => {
    if (ci === col) {
      // 目标列：复制 sessions；目标行写 id，其它行若持有 id 则清空
      const sessions = c.sessions.map((s, ri) => {
        if (ri === row) return id
        return (id !== null && s === id) ? null : s
      })
      return { ...c, sessions }
    }
    // 非目标列：仅当持有 id 时才新建清空副本，否则复用原引用
    if (id !== null && c.sessions.includes(id)) {
      const sessions = c.sessions.map((s) => (s === id ? null : s))
      return { ...c, sessions }
    }
    return c
  })
  return { ...state, columns }
}

export function setCellSession(state, col, row, id) {
  return writeCell(state, col, row, id)
}

export function activateCell(state, col, row) {
  if (!isCellValid(state, col, row)) return state
  if (state.active.col === col && state.active.row === row) return state
  return { ...state, active: { col, row } }
}

function findCell(state, id) {
  for (let col = 0; col < state.columns.length; col++) {
    const sessions = state.columns[col].sessions
    for (let row = 0; row < sessions.length; row++) {
      if (sessions[row] === id) return { col, row }
    }
  }
  return null
}

export function openSession(state, sessionId) {
  if (!isValidSessionId(sessionId)) return state
  const found = findCell(state, sessionId)
  if (found) return activateCell(state, found.col, found.row)
  return writeCell(state, state.active.col, state.active.row, sessionId)
}

export function ensureCurrentCell(state, sessionId) {
  if (!isValidSessionId(sessionId)) return state
  if (findCell(state, sessionId)) return state
  const { col, row } = state.active
  if (!isCellValid(state, col, row)) return state
  if (state.columns[col].sessions[row] !== null) return state
  return writeCell(state, col, row, sessionId)
}

export function pruneSessions(state, available, archived) {
  let changed = false
  const columns = state.columns.map(c => {
    const sessions = c.sessions.map(id => {
      if (id === null) return null
      if (available.has(id) && !archived.has(id)) return id
      changed = true
      return null
    })
    if (c.sessions.every((s, i) => s === sessions[i])) return c
    return { ...c, sessions }
  })
  if (!changed) return state
  return { ...state, columns }
}

export function resetLayout(state, sessionId) {
  const id = isValidSessionId(sessionId) ? sessionId : null
  const inputHeight = typeof state.inputHeight === 'number' && Number.isFinite(state.inputHeight)
    ? normalizeInputHeight(state.inputHeight)
    : INPUT_HEIGHT_DEFAULT
  const headerStyle = HEADER_STYLES.includes(state.headerStyle) ? state.headerStyle : HEADER_STYLE_DEFAULT
  return { version: STATE_VERSION, enabled: state.enabled, vertical: [], columns: [{ splits: [], sessions: [id] }], active: { col: 0, row: 0 }, tabsSaved: state.tabsSaved, inputHeight, headerStyle, strongFocus: state.strongFocus !== false, haloLevel: typeof state.haloLevel === 'number' && Number.isFinite(state.haloLevel) ? Math.min(HALO_LEVEL_MAX, Math.max(HALO_LEVEL_MIN, Math.round(state.haloLevel))) : HALO_LEVEL_DEFAULT, starGuideOff: state.starGuideOff === true, ecoMode: state.ecoMode !== false }
}

export function allCells(state) {
  const cells = []
  for (let col = 0; col < state.columns.length; col++) {
    const sessions = state.columns[col].sessions
    for (let row = 0; row < sessions.length; row++) {
      cells.push({ col, row, id: sessions[row] })
    }
  }
  return cells
}

export function cellCount(state) {
  return allCells(state).length
}
