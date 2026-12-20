// session-split 状态模型核心：全部为纯函数，无 window/localStorage 访问。
// 规则来源：docs/specs/2026-12-16-session-split-design.md §4.2 与 .workflow/task-1-brief.md。

export const STORAGE_KEY = 'dsh-session-split.v1'
export const NARROW_QUERY = '(max-width: 1023px)'
export const SPLIT_SOURCE = 'sessionSplit'
export const MAX_VERTICAL = 2
export const MAX_COLUMNS = 3
export const MAX_CELLS = 6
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

export function defaultState({ narrow }) {
  if (narrow) {
    return { version: 1, enabled: false, vertical: [], columns: [{ split: null, sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: INPUT_HEIGHT_DEFAULT, headerStyle: HEADER_STYLE_DEFAULT, strongFocus: true, haloLevel: HALO_LEVEL_DEFAULT }
  }
  return { version: 1, enabled: true, vertical: [0.5], columns: [{ split: null, sessions: [null] }, { split: null, sessions: [null] }], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: INPUT_HEIGHT_DEFAULT, headerStyle: HEADER_STYLE_DEFAULT, strongFocus: true, haloLevel: HALO_LEVEL_DEFAULT }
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

export function parseState(raw, { narrow }) {
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    return defaultState({ narrow })
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return defaultState({ narrow })
  if (data.version !== 1) return defaultState({ narrow })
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
    const { split, sessions } = col
    let normSplit = null
    if (split === null) {
      if (!Array.isArray(sessions) || sessions.length !== 1) return defaultState({ narrow })
    } else {
      if (!isFraction(split)) return defaultState({ narrow })
      normSplit = clampFraction(split)
      if (!Array.isArray(sessions) || sessions.length !== 2) return defaultState({ narrow })
    }
    const normSessions = sessions.map(id => (id === null ? null : (isValidSessionId(id) ? id : null)))
    normColumns.push({ split: normSplit, sessions: normSessions })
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
  return { version: 1, enabled, vertical: normVertical, columns: normColumns, active, tabsSaved, inputHeight, headerStyle, strongFocus, haloLevel: rawHaloLevel }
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

export function addVertical(state, fraction) {
  if (state.vertical.length >= MAX_VERTICAL || state.columns.length >= MAX_COLUMNS || !isFraction(fraction) || fraction <= 0 || fraction >= 1) return state
  // 新增列：既有列整体按 fraction 同比例压缩到 [0, fraction]，右侧 [fraction, 1] 追加新空列。
  const vertical = [...state.vertical.map(v => clampFraction(v * fraction)), fraction]
  const last = state.columns[state.columns.length - 1] || { split: null, sessions: [null] }
  const newCol = { split: last.split, sessions: last.split === null ? [null] : [null, null] }
  const columns = [...state.columns, newCol]
  return { ...state, vertical, columns }
}

export function moveVertical(state, index, fraction) {
  if (!Number.isInteger(index) || index < 0 || index >= state.vertical.length) return state
  if (!isFraction(fraction)) return state
  if (state.vertical[index] === fraction) return state
  const left = index === 0 ? 0 : state.vertical[index - 1]
  const right = index === state.vertical.length - 1 ? 1 : state.vertical[index + 1]
  if (!(left < fraction && fraction < right)) return state
  const vertical = [...state.vertical]
  vertical[index] = fraction
  return { ...state, vertical }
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
  const rawSplit = keepRight
    ? (right.split ?? left.split ?? 0.5)
    : (left.split ?? right.split ?? 0.5)
  const merged = { split: rows > 1 ? rawSplit : null, sessions }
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

export function addHorizontal(state, colIndex, fraction) {
  if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= state.columns.length) return state
  if (allCells(state).length >= MAX_CELLS) return state
  const col = state.columns[colIndex]
  if (col.split !== null || !isFraction(fraction)) return state
  const updated = { split: fraction, sessions: [col.sessions[0] ?? null, null] }
  const columns = [...state.columns.slice(0, colIndex), updated, ...state.columns.slice(colIndex + 1)]
  return { ...state, columns }
}

export function moveHorizontal(state, colIndex, fraction) {
  if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= state.columns.length) return state
  const col = state.columns[colIndex]
  if (col.split === null || !isFraction(fraction)) return state
  const updated = { ...col, split: fraction }
  const columns = [...state.columns.slice(0, colIndex), updated, ...state.columns.slice(colIndex + 1)]
  return { ...state, columns }
}

export function removeHorizontal(state, colIndex, keepRow = null) {
  if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= state.columns.length) return state
  const col = state.columns[colIndex]
  if (col.split === null) return state
  const preferredRow = keepRow === 0 || keepRow === 1
    ? keepRow
    : (state.active.col === colIndex ? state.active.row : 0)
  const keepId = col.sessions[preferredRow] ?? col.sessions[1 - preferredRow] ?? null
  const updated = { split: null, sessions: [keepId] }
  const columns = [...state.columns.slice(0, colIndex), updated, ...state.columns.slice(colIndex + 1)]
  let active = state.active
  if (state.active.col === colIndex) active = { col: colIndex, row: 0 }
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
  return { version: 1, enabled: state.enabled, vertical: [], columns: [{ split: null, sessions: [id] }], active: { col: 0, row: 0 }, tabsSaved: state.tabsSaved, inputHeight, headerStyle, strongFocus: state.strongFocus !== false, haloLevel: typeof state.haloLevel === 'number' && Number.isFinite(state.haloLevel) ? Math.min(HALO_LEVEL_MAX, Math.max(HALO_LEVEL_MIN, Math.round(state.haloLevel))) : HALO_LEVEL_DEFAULT }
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
