window.__ModuleLoader__.load({
  id: 'dsh-session-split',
  factory(require) {
    const React = require('react')
    // session-split 状态模型核心：全部为纯函数，无 window/localStorage 访问。
    // 规则来源：docs/specs/2026-12-16-session-split-design.md §4.2 与 .workflow/task-1-brief.md。
    // v2（2026-12）：竖线最多 5 条（6 列），每列横线最多 5 条（6 行），总计最多 36 格；
    // 列结构升级为 { splits: number[], sessions: (string|null)[] }；parseState 兼容迁移 v1 的 { split }。

    const STORAGE_KEY = 'dsh-session-split.v1'
    const NARROW_QUERY = '(max-width: 1023px)'
    const SPLIT_SOURCE = 'sessionSplit'
    const STATE_VERSION = 2
    const MAX_VERTICAL = 5
    const MAX_COLUMNS = 6
    const MAX_HORIZONTAL = 5
    const MAX_CELLS = 36
    const INPUT_HEIGHT_MIN = 96
    const INPUT_HEIGHT_MAX = 420
    const INPUT_HEIGHT_DEFAULT = 140
    const INPUT_HEIGHT_STEP = 8
    const HALO_LEVEL_MIN = 0
    const HALO_LEVEL_MAX = 100
    const HALO_LEVEL_DEFAULT = 50
    const HALO_LEVEL_STEP = 5
    const HEADER_STYLES = ['bar', 'underline', 'card', 'pill', 'minimal']
    const HEADER_STYLE_DEFAULT = 'bar'
    const MIN_FRACTION = 0.02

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

    function isValidSessionId(id) {
      return typeof id === 'string' && id.length > 0 && id.length <= SESSION_ID_MAX && !/[\u0000-\u001f\u007f]/.test(id)
    }

    function isFraction(v) {
      return typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1
    }

    function emptyColumn() {
      return { splits: [], sessions: [null] }
    }

    function defaultState({ narrow }) {
      if (narrow) {
        return { version: STATE_VERSION, enabled: false, vertical: [], columns: [emptyColumn()], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: INPUT_HEIGHT_DEFAULT, headerStyle: HEADER_STYLE_DEFAULT, strongFocus: true, haloLevel: HALO_LEVEL_DEFAULT }
      }
      return { version: STATE_VERSION, enabled: true, vertical: [0.5], columns: [emptyColumn(), emptyColumn()], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: INPUT_HEIGHT_DEFAULT, headerStyle: HEADER_STYLE_DEFAULT, strongFocus: true, haloLevel: HALO_LEVEL_DEFAULT }
    }

    function serializeState(state) {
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

    function parseState(raw, { narrow }) {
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
      return { version: STATE_VERSION, enabled, vertical: normVertical, columns: normColumns, active, tabsSaved, inputHeight, headerStyle, strongFocus, haloLevel: rawHaloLevel }
    }

    function setEnabled(state, enabled) {
      if (state.enabled === enabled) return state
      return { ...state, enabled }
    }

    function setInputHeight(state, value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return state
      const next = normalizeInputHeight(value)
      if (state.inputHeight === next) return state
      return { ...state, inputHeight: next }
    }

    function setHeaderStyle(state, style) {
      if (!HEADER_STYLES.includes(style)) return state
      if (state.headerStyle === style) return state
      return { ...state, headerStyle: style }
    }

    function setStrongFocus(state, enabled) {
      if (typeof enabled !== 'boolean') return state
      if (state.strongFocus === enabled) return state
      return { ...state, strongFocus: enabled }
    }

    function setHaloLevel(state, value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return state
      const next = Math.min(HALO_LEVEL_MAX, Math.max(HALO_LEVEL_MIN, Math.round(value)))
      if (state.haloLevel === next) return state
      return { ...state, haloLevel: next }
    }

    function addVertical(state, fraction) {
      if (state.vertical.length >= MAX_VERTICAL || state.columns.length >= MAX_COLUMNS || !isFraction(fraction)) return state
      // 新增列：既有列整体按 fraction 同比例压缩到 [0, fraction]，右侧 [fraction, 1] 追加新空列。
      const vertical = [...state.vertical.map(v => clampFraction(v * fraction)), fraction]
      const last = state.columns[state.columns.length - 1] || emptyColumn()
      const lastSplits = Array.isArray(last.splits) ? last.splits : []
      const newCol = { splits: [...lastSplits], sessions: lastSplits.map(() => null).concat([null]) }
      const columns = [...state.columns, newCol]
      return { ...state, vertical, columns }
    }

    function moveVertical(state, index, fraction) {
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

    // 整组替换竖线比例（用于 N 列合并重分配动画收尾）：长度须与现有竖线一致且严格递增。
    function setVertical(state, vertical) {
      if (!Array.isArray(vertical) || vertical.length !== state.vertical.length) return state
      for (let i = 0; i < vertical.length; i++) {
        if (!isFraction(vertical[i])) return state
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
      return out
    }

    function removeVertical(state, index, keepSide = 'left') {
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

    // 在列 colIndex 的 fraction 处插入一条横线；原所在行会话留在上格，新下格为 null。
    function addHorizontal(state, colIndex, fraction) {
      if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= state.columns.length) return state
      if (allCells(state).length >= MAX_CELLS) return state
      const col = state.columns[colIndex]
      const splits = Array.isArray(col.splits) ? col.splits : []
      if (splits.length >= MAX_HORIZONTAL || !isFraction(fraction)) return state
      if (splits.includes(fraction)) return state
      const insertAt = splits.findIndex(s => fraction < s)
      const pos = insertAt === -1 ? splits.length : insertAt
      const nextSplits = [...splits.slice(0, pos), fraction, ...splits.slice(pos)]
      const nextSessions = [...col.sessions]
      nextSessions.splice(pos + 1, 0, null)
      const updated = { splits: nextSplits, sessions: nextSessions }
      const columns = [...state.columns.slice(0, colIndex), updated, ...state.columns.slice(colIndex + 1)]
      return { ...state, columns }
    }

    function moveHorizontal(state, colIndex, splitIndex, fraction) {
      if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= state.columns.length) return state
      const col = state.columns[colIndex]
      const splits = col && Array.isArray(col.splits) ? col.splits : []
      if (!Number.isInteger(splitIndex) || splitIndex < 0 || splitIndex >= splits.length) return state
      if (!isFraction(fraction)) return state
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
    function removeHorizontal(state, colIndex, splitIndex, keepRow = null) {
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
    function closeCell(state, col, row) {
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

    function setCellSession(state, col, row, id) {
      return writeCell(state, col, row, id)
    }

    function activateCell(state, col, row) {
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

    function openSession(state, sessionId) {
      if (!isValidSessionId(sessionId)) return state
      const found = findCell(state, sessionId)
      if (found) return activateCell(state, found.col, found.row)
      return writeCell(state, state.active.col, state.active.row, sessionId)
    }

    function ensureCurrentCell(state, sessionId) {
      if (!isValidSessionId(sessionId)) return state
      if (findCell(state, sessionId)) return state
      const { col, row } = state.active
      if (!isCellValid(state, col, row)) return state
      if (state.columns[col].sessions[row] !== null) return state
      return writeCell(state, col, row, sessionId)
    }

    function pruneSessions(state, available, archived) {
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

    function resetLayout(state, sessionId) {
      const id = isValidSessionId(sessionId) ? sessionId : null
      const inputHeight = typeof state.inputHeight === 'number' && Number.isFinite(state.inputHeight)
        ? normalizeInputHeight(state.inputHeight)
        : INPUT_HEIGHT_DEFAULT
      const headerStyle = HEADER_STYLES.includes(state.headerStyle) ? state.headerStyle : HEADER_STYLE_DEFAULT
      return { version: STATE_VERSION, enabled: state.enabled, vertical: [], columns: [{ splits: [], sessions: [id] }], active: { col: 0, row: 0 }, tabsSaved: state.tabsSaved, inputHeight, headerStyle, strongFocus: state.strongFocus !== false, haloLevel: typeof state.haloLevel === 'number' && Number.isFinite(state.haloLevel) ? Math.min(HALO_LEVEL_MAX, Math.max(HALO_LEVEL_MIN, Math.round(state.haloLevel))) : HALO_LEVEL_DEFAULT }
    }

    function allCells(state) {
      const cells = []
      for (let col = 0; col < state.columns.length; col++) {
        const sessions = state.columns[col].sessions
        for (let row = 0; row < sessions.length; row++) {
          cells.push({ col, row, id: sessions[row] })
        }
      }
      return cells
    }

    function cellCount(state) {
      return allCells(state).length
    }


    // session-split 几何与拖动纯函数：不依赖 DOM/window，无副作用。
    // 规则来源：.workflow/task-1b-brief.md（Task 1b）；辅助理解：docs/specs/2026-12-16-session-split-design.md §4.3。

    function clamp(v, min, max) {
      if (Number.isNaN(v)) return min
      if (v === Infinity) return max
      if (v === -Infinity) return min
      return Math.min(Math.max(v, min), max)
    }

    // 输入框设置高度夹紧到 root 可用高度：为分格区预留至少 minSplit。
    // 非法 setting 回退 140；setting 有效但 rootHeight 非法时原样返回 setting。
    function clampComposerHeight(setting, rootHeight, minSplit = 120) {
      if (typeof setting !== 'number' || !Number.isFinite(setting)) return 140
      if (typeof rootHeight !== 'number' || !Number.isFinite(rootHeight)) return setting
      const reserve = typeof minSplit === 'number' && Number.isFinite(minSplit) ? minSplit : 120
      return Math.max(0, Math.min(Math.round(setting), Math.floor(rootHeight - reserve)))
    }

    // [0, ...vertical, 1]
    function boundaries(vertical) {
      return [0, ...vertical, 1]
    }

    // 相邻边界差数组（各列宽度比例）
    function columnWidths(vertical) {
      const b = boundaries(vertical)
      const widths = []
      for (let i = 0; i < b.length - 1; i++) widths.push(b[i + 1] - b[i])
      return widths
    }

    // 一列内各格的高度比例：splits 为横线比例数组（空数组/非法 → [1]；兼容旧单值 number）
    function cellHeights(splits) {
      let list
      if (Array.isArray(splits)) list = splits.filter(v => typeof v === 'number' && Number.isFinite(v))
      else if (typeof splits === 'number' && Number.isFinite(splits)) list = [splits]
      else list = []
      const b = [0, ...list, 1]
      const out = []
      for (let i = 0; i < b.length - 1; i++) out.push(b[i + 1] - b[i])
      return out
    }

    // 竖线允许的活动范围（按像素最小列宽换算成比例）
    function verticalMinMax(vertical, index, widthPx, minPanePx = 120) {
      if (!Number.isFinite(widthPx) || widthPx <= 0) return { min: 0, max: 0 }
      const left = index === 0 ? 0 : vertical[index - 1]
      const right = index === vertical.length - 1 ? 1 : vertical[index + 1]
      return { min: left + minPanePx / widthPx, max: right - minPanePx / widthPx }
    }

    // 横线允许的活动范围（按像素最小行高换算成比例）：splits 为当前横线数组，index 为被拖横线索引。
    function horizontalMinMax(splits, index, heightPx, minPanePx = 80) {
      if (!Array.isArray(splits) || !Number.isInteger(index) || index < 0 || index >= splits.length) return { min: 0, max: 0 }
      if (!Number.isFinite(heightPx) || heightPx <= 0) return { min: 0, max: 0 }
      const min = typeof minPanePx === 'number' && Number.isFinite(minPanePx) && minPanePx >= 0 ? minPanePx : 80
      const left = index === 0 ? 0 : splits[index - 1]
      const right = index === splits.length - 1 ? 1 : splits[index + 1]
      return { min: left + min / heightPx, max: right - min / heightPx }
    }

    // 能否在 fraction 处新增竖线：
    // fraction 有效且不落在边界上；距 0/1 与每个已有竖线的像素距离 ≥ edgePx；
    // 落入列的左右两侧（按该列当前边界算）距离均 ≥ minPanePx。
    function canAddVertical(vertical, fraction, widthPx, { minPanePx = 120, edgePx = 24 } = {}) {
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return false
      if (!Number.isFinite(widthPx) || widthPx <= 0) return false
      const b = boundaries(vertical)
      for (let i = 0; i < b.length; i++) {
        if (fraction === b[i]) return false // 落在边界上
        // 距边界/已有竖线像素距离 < edgePx 不可加；等于 edgePx 允许（用严格小于）
        if (Math.abs(fraction - b[i]) * widthPx < edgePx) return false
      }
      // 落入的列 [b[c], b[c+1]]，两侧各须 ≥ minPanePx
      let c = -1
      for (let i = 0; i < b.length - 1; i++) {
        if (b[i] < fraction && fraction < b[i + 1]) { c = i; break }
      }
      if (c === -1) return false
      if ((fraction - b[c]) * widthPx < minPanePx) return false
      if ((b[c + 1] - fraction) * widthPx < minPanePx) return false
      return true
    }

    // 能否在 fraction 处新增横线：
    // fraction 有效且不落在边界/已有横线上；距 0/1 与每条已有横线像素距离 ≥ edgePx；
    // 落入的行上下两侧（按该行当前边界算）距离均 ≥ minPanePx。
    function canAddHorizontal(splits, fraction, heightPx, { minPanePx = 80, edgePx = 24 } = {}) {
      if (!Array.isArray(splits)) return false
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return false
      if (!Number.isFinite(heightPx) || heightPx <= 0) return false
      const min = typeof minPanePx === 'number' && Number.isFinite(minPanePx) && minPanePx >= 0 ? minPanePx : 80
      const edge = typeof edgePx === 'number' && Number.isFinite(edgePx) && edgePx >= 0 ? edgePx : 24
      const eps = 1e-9
      const b = [0, ...splits, 1]
      for (let i = 0; i < b.length; i++) {
        if (fraction === b[i]) return false
        if (Math.abs(fraction - b[i]) * heightPx < edge - eps) return false
      }
      let row = -1
      for (let i = 0; i < b.length - 1; i++) {
        if (b[i] < fraction && fraction < b[i + 1]) { row = i; break }
      }
      if (row === -1) return false
      if ((fraction - b[row]) * heightPx < min - eps) return false
      if ((b[row + 1] - fraction) * heightPx < min - eps) return false
      return true
    }

    // 拖动已有竖线的释放判定：
    // index 越界或 fraction 无效 → none；
    // 距 0/1 或相邻竖线（index-1 / index+1）像素距离 ≤ edgePx → remove；
    // 否则按 verticalMinMax 夹紧；min > max → none；min === max 时允许 move 到唯一合法值。
    function verticalDropAction(vertical, index, fraction, widthPx, { minPanePx = 120, edgePx = 24 } = {}) {
      if (!Number.isInteger(index) || index < 0 || index >= vertical.length) return { action: 'none' }
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return { action: 'none' }
      if (!Number.isFinite(widthPx) || widthPx <= 0) return { action: 'none' }
      // 距 0/1 或相邻竖线像素距离 ≤ edgePx 视为拖到边 → remove（等于 edgePx 也移除，用小于等于）
      if (fraction * widthPx <= edgePx || (1 - fraction) * widthPx <= edgePx) return { action: 'remove' }
      if (index - 1 >= 0 && Math.abs(fraction - vertical[index - 1]) * widthPx <= edgePx) return { action: 'remove' }
      if (index + 1 < vertical.length && Math.abs(fraction - vertical[index + 1]) * widthPx <= edgePx) return { action: 'remove' }
      const { min, max } = verticalMinMax(vertical, index, widthPx, minPanePx)
      if (min > max) return { action: 'none' }
      return { action: 'move', fraction: clamp(fraction, min, max) }
    }

    // 拖动已有横线的释放判定：
    // index/splits/fraction 无效 → none；距 0/1 或相邻横线像素距离 ≤ edgePx → remove；
    // 否则按 horizontalMinMax 夹紧；min > max → none；min === max 时允许 move 到唯一合法值。
    function horizontalDropAction(splits, index, fraction, heightPx, { minPanePx = 80, edgePx = 24 } = {}) {
      if (!Array.isArray(splits) || !Number.isInteger(index) || index < 0 || index >= splits.length) return { action: 'none' }
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return { action: 'none' }
      if (!Number.isFinite(heightPx) || heightPx <= 0) return { action: 'none' }
      const edge = typeof edgePx === 'number' && Number.isFinite(edgePx) && edgePx >= 0 ? edgePx : 24
      // 距 0/1 像素距离 ≤ edgePx 视为拖到边 → remove（等于 edgePx 也移除，用小于等于）
      const eps = 1e-9
      if (fraction * heightPx <= edge + eps || (1 - fraction) * heightPx <= edge + eps) return { action: 'remove' }
      if (index - 1 >= 0 && Math.abs(fraction - splits[index - 1]) * heightPx <= edge + eps) return { action: 'remove' }
      if (index + 1 < splits.length && Math.abs(fraction - splits[index + 1]) * heightPx <= edge + eps) return { action: 'remove' }
      const { min, max } = horizontalMinMax(splits, index, heightPx, minPanePx)
      if (min > max) return { action: 'none' }
      return { action: 'move', fraction: clamp(fraction, min, max) }
    }

    // fixed 定位包含块判定：祖先 computed style 含 transform/perspective/filter/backdropFilter（非 none）、
    // contain（paint/layout/strict/content）或 willChange（transform/perspective/filter/backdrop-filter）时，
    // 该祖先会成为 position: fixed 的包含块。style 可缺字段/undefined。
    function createsFixedContainingBlock(style) {
      const s = style && typeof style === 'object' ? style : {}
      const active = (value) => typeof value === 'string' && value.trim() !== '' && value.trim() !== 'none'
      if (active(s.transform) || active(s.perspective) || active(s.filter) || active(s.backdropFilter)) return true
      if (typeof s.contain === 'string' && /paint|layout|strict|content/.test(s.contain)) return true
      if (typeof s.willChange === 'string' && /transform|perspective|filter|backdrop-filter/i.test(s.willChange)) return true
      return false
    }

    // 交互窗口停靠判定：激活格中心位于 root 中心下方（下半区）时停靠到 root 顶部，否则停靠底部。
    function shouldDockTop(rootRect, paneRect) {
      if (!rootRect || !paneRect) return false
      const values = [rootRect.top, rootRect.bottom, paneRect.top, paneRect.bottom]
      if (!values.every(value => typeof value === 'number' && Number.isFinite(value))) return false
      if (!(rootRect.top < rootRect.bottom && paneRect.top < paneRect.bottom)) return false
      const rootCenter = (rootRect.top + rootRect.bottom) / 2
      const paneCenter = (paneRect.top + paneRect.bottom) / 2
      return paneCenter > rootCenter
    }

    // 输入区动态余量：内容自然高度超过基准高度时向上扩展的像素数（向上取整；非法值 0）。
    // tail 是 seat 的底部留白；内容高度需要超过 (baseline - tail) 才向上扩展，避免内容顶部侵入上方区域。
    function composerExtraHeight(contentHeight, baseline, tail = 0) {
      const content = typeof contentHeight === 'number' ? contentHeight : Number(contentHeight)
      const base = typeof baseline === 'number' ? baseline : Number(baseline)
      const pad = typeof tail === 'number' && Number.isFinite(tail) ? Math.max(0, tail) : 0
      if (!Number.isFinite(content) || !Number.isFinite(base)) return 0
      return Math.max(0, Math.ceil(content - Math.max(0, base - pad)))
    }

    // 输入区底部留白：首个内容高度相对基准高度的差值，用于把 composer 底部固定在既有基线，
    // 内容增长时由 seat 底部锚定（justify-content:flex-end）直接向上扩展，不会先向下伸出画面。
    function composerTailHeight(clampedHeight, contentHeight) {
      if (clampedHeight === null || clampedHeight === undefined || contentHeight === null || contentHeight === undefined) return 0
      const base = typeof clampedHeight === 'number' ? clampedHeight : Number(clampedHeight)
      const content = typeof contentHeight === 'number' ? contentHeight : Number(contentHeight)
      if (!Number.isFinite(base) || !Number.isFinite(content)) return 0
      return Math.max(0, base - content)
    }


    // 把视口坐标矩形换算到 fixed 包含块坐标系；宽高不变（平移场景）。
    function relativeToFixedBlock(rect, blockRect) {
      const r = rect && typeof rect === 'object' ? rect : {}
      const b = blockRect && typeof blockRect === 'object' ? blockRect : {}
      const left = typeof r.left === 'number' && Number.isFinite(r.left) ? r.left : 0
      const top = typeof r.top === 'number' && Number.isFinite(r.top) ? r.top : 0
      const width = typeof r.width === 'number' && Number.isFinite(r.width) ? r.width : 0
      const height = typeof r.height === 'number' && Number.isFinite(r.height) ? r.height : 0
      const bl = typeof b.left === 'number' && Number.isFinite(b.left) ? b.left : 0
      const bt = typeof b.top === 'number' && Number.isFinite(b.top) ? b.top : 0
      return { left: left - bl, top: top - bt, width, height }
    }

    // 聚焦模式目标矩形：以浏览器可视区域为基准，四边留 margin（默认 30px）。
    // 宽高不为负；非法宽高按 0 处理，非法 margin 回退 30。
    function focusPaneRect(viewportWidth, viewportHeight, margin = 30) {
      const m = typeof margin === 'number' && Number.isFinite(margin) && margin >= 0 ? margin : 30
      const w = typeof viewportWidth === 'number' && Number.isFinite(viewportWidth) ? viewportWidth : 0
      const h = typeof viewportHeight === 'number' && Number.isFinite(viewportHeight) ? viewportHeight : 0
      return { left: m, top: m, width: Math.max(0, w - 2 * m), height: Math.max(0, h - 2 * m) }
    }


    // 竖线拖到外缘或与相邻竖线重合、导致一列消失时，剩余竖线的重分配目标（返回目标 vertical 数组；无需重分配返回 null）：
    // - 拖最左线到左缘 / 最右线到右缘（外缘列消失）→ 剩余列均分空间：[1/k, 2/k, ..., (k-1)/k]（删前 k 根线）；
    // - 拖一条线与相邻线重合（中间列消失）→ 删除被拖线，保留相邻线并移到两线中点（其两侧列平分原列空间）；
    // - 其它情况（<2 根线/非法参数）返回 null。
    function verticalRebalanceTarget(vertical, index, fraction, widthPx, { edgePx = 24 } = {}) {
      if (!Array.isArray(vertical) || vertical.length < 2) return null
      if (!Number.isInteger(index) || index < 0 || index >= vertical.length) return null
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction < 0 || fraction > 1) return null
      if (typeof widthPx !== 'number' || !Number.isFinite(widthPx) || widthPx <= 0) return null
      const edge = typeof edgePx === 'number' && Number.isFinite(edgePx) && edgePx >= 0 ? edgePx : 24
      const n = vertical.length
      const even = () => {
        const out = []
        for (let i = 1; i <= n - 1; i++) out.push(i / n)
        return out
      }
      if (index === 0 && fraction * widthPx <= edge) return even()
      if (index === n - 1 && (1 - fraction) * widthPx <= edge) return even()
      let other = -1
      if (index > 0 && Math.abs(fraction - vertical[index - 1]) * widthPx <= edge) other = index - 1
      else if (index + 1 < n && Math.abs(fraction - vertical[index + 1]) * widthPx <= edge) other = index + 1
      if (other === -1) return null
      const mid = (vertical[index] + vertical[other]) / 2
      const result = vertical.filter((_, i) => i !== index)
      const survivorIndex = other > index ? other - 1 : other
      result[survivorIndex] = mid
      for (let i = 1; i < result.length; i++) {
        if (!(result[i - 1] < result[i])) return null
      }
      return result
    }


    // 新增列时压缩既有列的合法性检查：
    // 新列占右侧 [fraction, 1]，既有列按 fraction 同比例压缩；
    // 要求压缩后每一列都 ≥ minPanePx（默认 120px），避免出现亚像素/不可用列。
    function canAddVerticalCompressed(vertical, fraction, widthPx, { minPanePx = 120, maxVertical = Infinity } = {}) {
      if (!Array.isArray(vertical) || vertical.length >= maxVertical) return false
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return false
      if (typeof widthPx !== 'number' || !Number.isFinite(widthPx) || widthPx <= 0) return false
      const min = typeof minPanePx === 'number' && Number.isFinite(minPanePx) && minPanePx >= 0 ? minPanePx : 120
      const b = [0, ...vertical.map(v => v * fraction), fraction, 1]
      for (let i = 0; i < b.length - 1; i += 1) {
        if ((b[i + 1] - b[i]) * widthPx < min) return false
      }
      return true
    }


    // session-split 控制器：依赖注入式状态容器、会话引用、左栏联动、多标签互斥。
    // 规则来源：docs/specs/2026-12-16-session-split-design.md §4.3/§4.5/§4.6 与 .workflow/task-2-brief.md。
    // 全部状态修改经由 core.mjs 纯函数完成，本文件只负责副作用（存储/引用/宿主会话/互斥/槽位通知）。

    const core = { STORAGE_KEY, NARROW_QUERY, SPLIT_SOURCE, STATE_VERSION, MAX_VERTICAL, MAX_COLUMNS, MAX_HORIZONTAL, MAX_CELLS, INPUT_HEIGHT_MIN, INPUT_HEIGHT_MAX, INPUT_HEIGHT_DEFAULT, INPUT_HEIGHT_STEP, HALO_LEVEL_MIN, HALO_LEVEL_MAX, HALO_LEVEL_DEFAULT, HALO_LEVEL_STEP, HEADER_STYLES, HEADER_STYLE_DEFAULT, MIN_FRACTION, isValidSessionId, isFraction, defaultState, serializeState, parseState, setEnabled, setInputHeight, setHeaderStyle, setStrongFocus, setHaloLevel, addVertical, moveVertical, setVertical, removeVertical, addHorizontal, moveHorizontal, removeHorizontal, closeCell, setCellSession, activateCell, openSession, ensureCurrentCell, pruneSessions, resetLayout, allCells, cellCount }

    const TABS_WATCH_MS = 2000
    const NOTICE_TTL_MS = 8000
    const PERSIST_MIN_INTERVAL = 80

    function createStore(initial) {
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

    function createController(deps) {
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


    // session-split 双语文案字典：键集合 zh/en 必须完全一致。
    // 所有可见文案都经由 ctx.locale.register('session-split', LOCALES) 注入。
    const LOCALES = {
      zh: {
        title: '会话分屏',
        split: '分屏',
        splitMenu: '分屏菜单',
        closeSplit: '关闭分屏',
        resetLayout: '重置布局',
        chooseSession: '选择会话',
        newSession: '新建会话',
        renameSession: '重命名会话',
        histBack: '上一个会话',
        histForward: '下一个会话',
        histInOtherPane: '该会话已在其它窗格显示',
        closePane: '关闭窗格',
        renameSave: '保存',
        renameCancel: '取消',
        focusPane: '放大窗格',
        exitFocus: '缩小窗格',
        noWorkspaces: '暂无工作区',
        sortBy: '排序方式',
        sortTime: '时间顺序',
        sortName: '名称',
        sortWorkspace: '会话归属',
        searchSessions: '搜索会话',
        inputHeight: '输入框高度',
        headerStyle: '标题样式',
        focusAlert: '激活窗格提醒',
        haloStatic: '静态',
        haloDynamic: '动态',
        styleBar: '左侧色条',
        styleUnderline: '底线标签',
        styleCard: '卡片标题条',
        stylePill: '胶囊标题',
        styleMinimal: '状态点极简',
        noSessions: '暂无可选会话',
        emptyPane: '无会话（点{v}选择或点{plus}新建会话）',
        pending: '待确认',
        running: '运行中',
        done: '已完成',
        clearPane: '清空此格',
        dismissNotice: '关闭提示',
        splitHandle: '拖动分割线',
        columnHandle: '拖动以新增列',
        rowHandle: '拖动以新增行',
        renderError: '渲染出错，已降级',
        inOtherPane: '已在其它格',
      },
      en: {
        title: 'Session split',
        split: 'Split',
        splitMenu: 'Split menu',
        closeSplit: 'Close split',
        resetLayout: 'Reset layout',
        chooseSession: 'Choose session',
        newSession: 'New session',
        renameSession: 'Rename session',
        histBack: 'Previous session',
        histForward: 'Next session',
        histInOtherPane: 'This session is already open in another pane',
        closePane: 'Close pane',
        renameSave: 'Save',
        renameCancel: 'Cancel',
        focusPane: 'Enlarge pane',
        exitFocus: 'Shrink pane',
        noWorkspaces: 'No workspaces',
        sortBy: 'Sort by',
        sortTime: 'Time',
        sortName: 'Name',
        sortWorkspace: 'Workspace',
        searchSessions: 'Search sessions',
        inputHeight: 'Input height',
        headerStyle: 'Header style',
        focusAlert: 'Active-pane alert',
        haloStatic: 'Static',
        haloDynamic: 'Dynamic',
        styleBar: 'Accent bar',
        styleUnderline: 'Underline tab',
        styleCard: 'Card header',
        stylePill: 'Pill title',
        styleMinimal: 'Minimal',
        noSessions: 'No sessions available',
        emptyPane: 'No session (click {v} to choose or {plus} to create a new session)',
        pending: 'Needs input',
        running: 'Running',
        done: 'Done',
        clearPane: 'Clear this pane',
        dismissNotice: 'Dismiss notice',
        splitHandle: 'Drag divider',
        columnHandle: 'Drag to add column',
        rowHandle: 'Drag to add row',
        renderError: 'Rendering failed, falling back',
        inOtherPane: 'In another pane',
      },
    }


    // 会话选择器纯函数：过滤、行构造、键盘导航索引循环、无障碍 DOM id。
    // 不依赖 DOM/window，无副作用。

    // options=[{ id, label }]；query 为字符串（trim + toLowerCase）。
    // 空查询返回原数组（不复制）；否则按 label 或 id 大小写不敏感 includes 过滤。
    function filterPickerOptions(options, query) {
      const list = Array.isArray(options) ? options : []
      const q = typeof query === 'string' ? query.trim().toLowerCase() : ''
      if (!q) return list
      return list.filter((option) => {
        if (!option || typeof option !== 'object') return false
        const label = option.label === null || option.label === undefined ? '' : String(option.label).toLowerCase()
        const id = option.id === null || option.id === undefined ? '' : String(option.id).toLowerCase()
        return label.includes(q) || id.includes(q)
      })
    }

    // 会话项（带键盘导航用 index）+ 末尾清空项（index = filtered.length）。
    function pickerRows(filtered, clearLabel) {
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
    function nextPickerIndex(current, action, length) {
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

    function pickerOptionId(col, row, index) {
      return `dss-pick-opt-${col}-${row}-${index}`
    }

    function pickerListId(col, row) {
      return `dss-pick-list-${col}-${row}`
    }

    // 可用会话选项（供选择器展示）：按 ids 顺序生成 [{ id, label }]；
    // 跳过空 id、重复 id、已归档 id、缺失 row，以及子 agent 会话（origin === 'subagent'）。
    function availableSessionOptions(byIdParam, idsParam, archivedSessionIds) {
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
        const row = byId[id]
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
    function otherCellSessionIds(columns, col, row) {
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
    function availableWorkspaceOptions(workspaceSnapshot) {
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
    function filterWorkspaceOptions(options, query) {
      const list = Array.isArray(options) ? options : []
      const q = typeof query === 'string' ? query.trim().toLowerCase() : ''
      if (!q) return list
      return list.filter((option) => {
        if (!option || typeof option !== 'object') return false
        const label = option.label === null || option.label === undefined ? '' : String(option.label).toLowerCase()
        const id = option.id === null || option.id === undefined ? '' : String(option.id).toLowerCase()
        return label.includes(q) || id.includes(q)
      })
    }

    // 会话选择器的统一行列表：工作区行在前、会话行在中、清空项在末尾，index 从 0 连续。
    function pickerEntries(sessionOptions, workspaceOptions, clearLabel) {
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
    function sortSessionOptions(options, sort, context) {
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
        const ta = Number(byId[ida] && byId[ida].updatedAt)
        const tb = Number(byId[idb] && byId[idb].updatedAt)
        const va = Number.isFinite(ta) ? ta : 0
        const vb = Number.isFinite(tb) ? tb : 0
        if (vb !== va) return vb - va
        return a.index - b.index
      })
      return indexed.map(x => x.option)
    }

    // 窗格/重命名标题：blank 空白会话显示所属工作区标题（宿主 displayTitle 对 blank 回退为 cwd 目录名，
    // 会与所选工作区名冲突），无匹配工作区时用 blankLabel；非 blank 沿用 displayTitle/title，最后 fallback。
    function sessionDisplayTitle(info, workspaceItems, blankLabel, fallback) {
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
    const PANE_HISTORY_LIMIT = 12

    function paneHistoryNext(hist, prevId, nextId) {
      if (prevId === nextId) return hist
      const back = prevId ? [...(hist.back || []), prevId] : (hist.back || [])
      const trimmed = back.length > PANE_HISTORY_LIMIT ? back.slice(back.length - PANE_HISTORY_LIMIT) : back
      return { back: trimmed, forward: [] }
    }

    function paneHistoryBack(hist, currentId, isValid) {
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

    function paneHistoryForward(hist, currentId, isValid) {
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
    function paneHistoryPick(hist, dir, currentId, opts) {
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
    function paneHistoryMove(hist, dir, id, currentId) {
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
      return { back, forward }
    }


    // session-split 客户端 UI：动态分割布局、拖动分割线/控制点、格头与会话选择器、共用输入框测量。
    // 仅使用 React.createElement（无 JSX）与 --dsw-alias-* 主题 token。

    const dssEl = React.createElement
    const PICKER_SORT_KEY = 'dsh-session-split.picker-sort'
    // 双击聚焦/恢复时忽略的交互元素与宿主输入区，避免误伤输入选择、按钮与弹层操作。
    const FOCUS_DBLCLICK_IGNORE = 'button, a, input, textarea, select, [role="button"], [role="link"], [role="menuitem"], [role="listbox"], [role="dialog"], [contenteditable="true"], [data-composer-card], [data-composer-dock], [data-slot="conversation.input.dock"], [data-slot="conversation.composer.dock"], .dss-menu, .dss-picker, .dss-rename'
    const isFocusDblClickIgnored = (target) => {
      try {
        const el = target && typeof target.closest === 'function' ? target : (target && target.parentElement)
        return !!(el && typeof el.closest === 'function' && el.closest(FOCUS_DBLCLICK_IGNORE))
      } catch {
        return false
      }
    }

    // 聚焦模式下 Esc 优先级：宿主 menu/listbox/dialog 先交由宿主关闭，下一次 Esc 才退出聚焦。
    const isHostOverlayOpen = () => {
      try {
        const doc = typeof document !== 'undefined' ? document : null
        if (!doc || typeof doc.querySelectorAll !== 'function') return false
        const nodes = doc.querySelectorAll('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"]')
        for (let i = 0; i < nodes.length; i += 1) {
          const el = nodes[i]
          if (!el || (typeof el.closest === 'function' && el.closest('.dss-menu, .dss-picker, .dss-rename'))) continue
          const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null
          if (r && r.width > 0 && r.height > 0) return true
        }
      } catch {}
      return false
    }

    const UI_CSS = `
    .dss-root {
      --dss-composer-headroom: 10px;
      --dss-composer-extra: 0px;
      --dss-composer-tail: 12px;
      --dss-focus-float-rim: inset 0 0 0 1px rgba(15, 23, 42, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.65);
      --dss-focus-float-shadow: 0 0 0 1px rgba(15, 23, 42, 0.10), 0 24px 56px rgba(15, 23, 42, 0.40), 0 10px 24px rgba(15, 23, 42, 0.26);
      height: 100%;
      display: flex;
      flex-direction: column;
      min-height: 0;
      position: relative;
      background: var(--dsw-alias-bg-base);
      flex: 1 1 0;
      width: 100%;
      box-sizing: border-box;
    }
    .dss-root[data-dragging="true"] { user-select: none; }
    .dss-notice {
      position: fixed;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2600;
      display: flex;
      align-items: center;
      gap: 8px;
      max-width: min(560px, calc(100% - 32px));
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--dsw-alias-bg-base, #fff);
      color: var(--dsw-alias-label-primary, #222);
      border: 1px solid var(--dsw-alias-border-primary, rgba(0,0,0,.15));
      box-shadow: 0 6px 20px rgba(0,0,0,.18);
      font-size: 12px;
      line-height: 18px;
      box-sizing: border-box;
    }
    .dss-notice-text {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .dss-notice-close {
      flex: none;
      border: 0;
      background: transparent;
      color: inherit;
      cursor: pointer;
      font-size: 16px;
      line-height: 16px;
      padding: 0 2px;
    }
    .dss-toolbar {
      position: absolute;
      top: 6px;
      right: 8px;
      z-index: 60;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      height: 24px;
      padding: 0;
      background: transparent;
      box-sizing: border-box;
    }
    .dss-split-button {
      display: inline-flex;
      align-items: center;
      height: 24px;
      padding: 0 10px;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 6px;
      background: var(--dsw-alias-bg-base);
      color: var(--dsw-alias-label-primary);
      font-size: 12px;
      line-height: 1;
      cursor: pointer;
    }
    .dss-split-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
    .dss-toggle-button {
      display: inline-flex;
      align-items: center;
      height: 24px;
      padding: 0 10px;
      margin: 0 2px;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 6px;
      background: transparent;
      color: var(--dsw-alias-label-primary);
      font-size: 12px;
      line-height: 1;
      cursor: pointer;
      white-space: nowrap;
    }
    .dss-toggle-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
    .dss-menu {
      position: absolute;
      top: 28px;
      right: 0;
      left: auto;
      z-index: 70;
      min-width: 200px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 4px;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 8px;
      background: var(--dsw-alias-bg-base);
      box-sizing: border-box;
    }
    .dss-menu-item {
      display: block;
      width: 100%;
      padding: 6px 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--dsw-alias-label-primary);
      font-size: 12px;
      text-align: left;
      cursor: pointer;
    }
    .dss-menu-item:hover { background: var(--dsw-alias-interactive-bg-hover); }
    .dss-menu-sep {
      height: 1px;
      margin: 4px 0;
      background: var(--dsw-alias-border-l3);
    }
    .dss-menu-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      color: var(--dsw-alias-label-primary);
      font-size: 12px;
      line-height: 18px;
      white-space: nowrap;
      cursor: pointer;
    }
    .dss-menu-label { flex: none; }
    .dss-focus-toggle {
      margin-left: auto;
      width: 16px;
      height: 16px;
      accent-color: var(--dsw-alias-state-business-primary);
      cursor: pointer;
    }
    .dss-halo-row .dss-focus-toggle {
      margin-left: 0;
      flex: none;
    }
    .dss-halo-slider {
      flex: 1 1 auto;
      width: auto;
    }
    .dss-halo-slider:disabled {
      opacity: 0.45;
      cursor: default;
    }
    .dss-height-slider {
      flex: 1 1 auto;
      min-width: 0;
      width: 88px;
      accent-color: var(--dsw-alias-state-business-primary);
    }
    .dss-menu-value {
      flex: none;
      min-width: 38px;
      text-align: right;
      color: var(--dsw-alias-label-secondary);
      font-variant-numeric: tabular-nums;
    }
    .dss-style-select {
      flex: 1 1 auto;
      min-width: 0;
      padding: 4px 6px;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 6px;
      background: var(--dsw-alias-bg-base);
      color: var(--dsw-alias-label-primary);
      font-family: inherit;
      font-size: 12px;
      line-height: 18px;
      cursor: pointer;
    }
    .dss-space {
      position: relative;
      flex: 1 1 0;
      min-height: 0;
      display: flex;
      margin-bottom: calc(var(--dss-composer-h, 140px) + var(--dss-composer-headroom, 10px) + var(--dss-composer-extra, 0px));
    }
    .dss-column {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      height: 100%;
      position: relative;
      flex: 0 0 auto;
      box-sizing: border-box;
    }
    .dss-pane {
      min-height: 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      background: var(--dsw-alias-bg-base);
      position: relative;
      box-sizing: border-box;
    }
    .dss-pane-placeholder {
      width: 100%;
      flex: none;
      visibility: hidden;
      pointer-events: none;
      min-height: 0;
    }
    .dss-pane[data-focused="true"] {
      position: fixed !important;
      z-index: 2000 !important;
      padding-bottom: calc(var(--dss-composer-h, 140px) + var(--dss-composer-headroom, 10px) + var(--dss-composer-extra, 0px));
      box-sizing: border-box;
      overflow: visible;
      will-change: left, top, width, height;
    }
    .dss-focus-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1900;
      background: transparent;
    }
    .dss-root[data-focus-pane="true"] .dss-pane[data-active="true"] [data-composer-seat] {
      transition: left 280ms cubic-bezier(0.2, 0.8, 0.2, 1), width 280ms cubic-bezier(0.2, 0.8, 0.2, 1), bottom 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .dss-pane-header {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 34px;
      min-height: 34px;
      padding: 0 8px;
      flex: none;
      position: relative;
      z-index: 2;
      background: var(--dsw-alias-bg-base);
      color: var(--dsw-alias-label-primary);
      border-bottom: 1px solid var(--dsw-alias-border-l3);
      box-sizing: border-box;
    }
    .dss-pane-header > * {
      position: relative;
      z-index: 1;
    }
    .dss-pane-header::before {
      content: '';
      position: absolute;
      inset: 0;
      z-index: 0;
      pointer-events: none;
      background: linear-gradient(to bottom, rgba(255, 255, 255, 0.55) 0%, rgba(255, 255, 255, 0.18) 46%, rgba(0, 0, 0, 0) 86%, rgba(0, 0, 0, 0) 100%);
      box-shadow: inset 0 2px 0 rgba(255, 255, 255, 0.7), inset 1px 0 0 rgba(255, 255, 255, 0.2), inset -1px 0 0 rgba(0, 0, 0, 0.14);
    }
    .dss-pane-header::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: -6px;
      height: 6px;
      z-index: 0;
      pointer-events: none;
      background: linear-gradient(to bottom, rgba(0, 0, 0, 0.42), rgba(0, 0, 0, 0.12) 45%, rgba(0, 0, 0, 0));
    }
    .dss-pane-header-edge {
      padding-right: calc(var(--dss-split-space, 96px) + 10px);
    }

    .dss-pane[data-flash="true"] {
      animation: dss-pane-flash 0.8s ease-in-out 3;
    }
    @keyframes dss-pane-flash {
      0%, 100% { box-shadow: none; }
      50% { box-shadow: 0 0 0 3px #e60012, 0 0 14px 2px rgba(230, 0, 18, 0.5); }
    }
    .dss-hist-nav {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex: none;
      margin-left: auto;
      margin-right: 10px;
    }
    .dss-picker-btn:disabled {
      opacity: 0.35;
      cursor: default;
    }
    @media (max-width: 1023px) {
      /* 窄屏左上角会话树按钮会覆盖标题栏起始位置：所有标题和 ▾ 统一右移 30px 避开占位。 */
      .dss-pane-header {
        padding-left: 38px;
      }
    }
    .dss-title {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex: 0 1 auto;
      min-width: 0;
      padding: 0 2px;
      box-sizing: border-box;
      background: transparent;
      border: none;
      border-radius: 0;
      box-shadow: none;
      color: var(--dsw-alias-label-primary);
      font-size: 13px;
      font-weight: 500;
      overflow: hidden;
    }
    .dss-title-text {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dss-status {
      --dss-status-bg: #22c55e;
      --dss-status-fg: #052e16;
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 20px;
      padding: 0 8px;
      border: 1px solid var(--dss-status-bg);
      border-radius: 999px;
      background: var(--dss-status-bg);
      color: var(--dss-status-fg);
      font-size: 11px;
      font-weight: 600;
      line-height: 1;
      white-space: nowrap;
      box-sizing: border-box;
      animation: dss-status-blink 2.2s ease-in-out infinite;
    }
    .dss-status-icon {
      flex: none;
      line-height: 1;
    }
    .dss-status-label {
      line-height: 1;
    }
    .dss-status[data-status="running"] {
      --dss-status-bg: #ffd400;
      --dss-status-fg: #1a1200;
    }
    .dss-status[data-status="pending"] {
      --dss-status-bg: #e60012;
      --dss-status-fg: #ffffff;
      font-weight: 700;
      animation-duration: 2.2s;
    }
    .dss-status[data-status="done"] {
      --dss-status-bg: #22c55e;
      --dss-status-fg: #052e16;
      animation: none;
    }
    @keyframes dss-status-blink {
      0%, 100% {
        filter: brightness(1);
        box-shadow: 0 0 0 0 var(--dss-status-bg);
      }
      50% {
        filter: brightness(1.3);
        box-shadow: 0 0 8px 1px var(--dss-status-bg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .dss-status {
        animation: none;
      }
      .dss-pane[data-flash="true"] {
        animation: none;
        box-shadow: 0 0 0 3px #e60012;
      }
      .dss-root[data-header-style] .dss-pane .dss-pane-header[data-status][data-status] {
        animation: none;
      }
      .dss-pane[data-focused="true"],
      .dss-root[data-focus-pane="true"] .dss-pane[data-active="true"] [data-composer-seat],
      .dss-root[data-focus-pane="true"] .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
        transition: none !important;
      }
    }
    .dss-pane[data-active="true"] {
      --dss-float-shadow: 0 22px 48px rgba(15, 23, 42, 0.34), 0 8px 18px rgba(15, 23, 42, 0.22), 0 2px 6px rgba(15, 23, 42, 0.16);
      --dss-frame-line: #ffffff;
      --dss-float-rim: inset 0 0 0 1px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.5);
      overflow: visible;
    }
    body[data-ds-dark-theme] .dss-pane[data-active="true"] {
      --dss-float-shadow: 0 24px 56px rgba(0, 0, 0, 0.9), 0 10px 24px rgba(0, 0, 0, 0.75), 0 0 26px rgba(255, 255, 255, 0.14);
      --dss-float-rim: inset 0 0 0 1px rgba(255, 255, 255, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.3);
    }
    body[data-ds-dark-theme] .dss-root {
      background: #3a3a40;
      --dss-focus-float-rim: inset 0 0 0 1px rgba(255, 255, 255, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.40);
      --dss-focus-float-shadow: 0 0 0 1px rgba(255, 255, 255, 0.22), 0 24px 56px rgba(0, 0, 0, 0.95), 0 10px 24px rgba(0, 0, 0, 0.80);
    }
    body[data-ds-dark-theme] .dss-root .dss-pane {
      background: #3a3a40;
    }
    body[data-ds-dark-theme] .dss-root .dss-pane[data-active="true"] {
      background: #000;
    }
    body[data-ds-dark-theme] .dss-root .dss-pane:not([data-active="true"]) .dss-pane-header:not([data-status]) {
      background: #3a3a40;
    }
    body[data-ds-dark-theme] .dss-root .dss-pane[data-active="true"] .dss-pane-header:not([data-status]) {
      background: #000;
    }
    body[data-ds-dark-theme] .dss-root .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
      background: #000;
    }
    body[data-ds-dark-theme] .dss-root .dss-pane[data-active="true"] [data-composer-seat] {
      background: transparent;
      --dsw-specific-menu: #000;
      --dsw-specific-input-major: #000;
    }
    .dss-root:not([data-single-pane="true"]) .dss-pane[data-active="true"] {
      z-index: 3;
      background: #ffffff;
    }
    body:not([data-ds-dark-theme]) .dss-root {
      background: #f0f0f3;
    }
    body:not([data-ds-dark-theme]) .dss-root .dss-pane {
      background: #f0f0f3;
    }
    body:not([data-ds-dark-theme]) .dss-root .dss-pane[data-active="true"] {
      background: #ffffff;
    }
    body:not([data-ds-dark-theme]) .dss-root .dss-pane:not([data-active="true"]) .dss-pane-header:not([data-status]) {
      background: #f0f0f3;
    }
    body:not([data-ds-dark-theme]) .dss-root .dss-pane[data-active="true"] .dss-pane-header:not([data-status]) {
      background: #ffffff;
    }
    body:not([data-ds-dark-theme]) .dss-root:not([data-single-pane="true"]) .dss-pane:not([data-active="true"]) {
      opacity: 0.78;
    }
    body:not([data-ds-dark-theme]) .dss-root .dss-pane[data-active="true"] [data-composer-seat] {
      background: transparent;
      --dsw-specific-menu: #ffffff;
      --dsw-specific-input-major: #ffffff;
    }
    body:not([data-ds-dark-theme]) .dss-root .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
      background: #ffffff;
    }
    .dss-root:not([data-single-pane="true"]):not([data-header-style="card"]) .dss-pane[data-active="true"] {
      border-radius: 10px;
    }
    .dss-root:not([data-single-pane="true"]):not([data-header-style="card"]) .dss-pane[data-active="true"] .dss-pane-header {
      border-top-left-radius: 10px;
      border-top-right-radius: 10px;
    }
    .dss-root:not([data-single-pane="true"]):not([data-header-style="card"]) .dss-pane[data-active="true"] .dss-pane-body {
      border-bottom-left-radius: 10px;
      border-bottom-right-radius: 10px;
    }
    .dss-root[data-header-style="card"] .dss-pane[data-active="true"] .dss-pane-header {
      border-top-left-radius: 6px;
      border-top-right-radius: 6px;
    }
    .dss-root[data-header-style="card"] .dss-pane[data-active="true"] .dss-pane-body {
      border-bottom-left-radius: 6px;
      border-bottom-right-radius: 6px;
    }
    @keyframes dss-halo-expand {
      0%, 100% {
        box-shadow: 0 0 0 0 rgba(var(--dss-halo-rgb), 0.35);
        opacity: 0.55;
      }
      50% {
        box-shadow: 0 0 18px 6px rgba(var(--dss-halo-rgb), 0.8);
        opacity: 1;
      }
    }
    .dss-active-halo {
      --dss-halo-rgb: 0, 0, 0;
      --dss-halo-blur: calc(36px * var(--dss-halo-level, 0.5));
      --dss-halo-spread: calc(12px * var(--dss-halo-level, 0.5));
      --dss-halo-alpha: min(1, calc(1.6 * var(--dss-halo-level, 0.5)));
      position: absolute;
      inset: 0;
      z-index: 6;
      pointer-events: none;
      overflow: visible;
      border-radius: inherit;
      box-shadow: 0 0 var(--dss-halo-blur) var(--dss-halo-spread) rgba(var(--dss-halo-rgb), var(--dss-halo-alpha));
      opacity: 1;
    }
    .dss-root[data-focus-alert="true"] .dss-active-halo {
      animation: dss-halo-expand 2.2s ease-in-out infinite;
    }
    body[data-ds-dark-theme] .dss-active-halo {
      --dss-halo-rgb: 255, 255, 255;
    }
    .dss-root .dss-pane[data-active="true"]:has(> .dss-pane-header[data-status="running"]) .dss-active-halo {
      --dss-halo-rgb: 255, 212, 0;
    }
    .dss-root .dss-pane[data-active="true"]:has(> .dss-pane-header[data-status="pending"]) .dss-active-halo {
      --dss-halo-rgb: 230, 0, 18;
    }
    .dss-root .dss-pane[data-active="true"]:has(> .dss-pane-header[data-status="done"]) .dss-active-halo {
      --dss-halo-rgb: 34, 197, 94;
    }
    .dss-root[data-header-style="card"] .dss-active-halo {
      border-radius: 8px;
    }
    .dss-root[data-single-pane="true"] .dss-active-halo {
      display: none;
    }
    @media (prefers-reduced-motion: reduce) {
      .dss-root[data-focus-alert="true"] .dss-active-halo {
        animation: none;
      }
    }
    .dss-picker-btn {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 17px;
      height: 17px;
      padding: 0;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 5px;
      box-sizing: border-box;
      background: linear-gradient(to bottom, rgba(255, 255, 255, 0.55), rgba(0, 0, 0, 0.04)), var(--dsw-alias-bg-base);
      color: var(--dsw-alias-label-secondary);
      font-family: inherit;
      font-size: 12px;
      line-height: 1;
      cursor: pointer;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.75), inset 0 -2px 0 rgba(0, 0, 0, 0.10), 0 2px 4px rgba(15, 23, 42, 0.22);
      transition: transform 0.08s ease, box-shadow 0.08s ease, background 0.12s ease;
    }
    .dss-picker-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
    .dss-picker-btn:active {
      transform: translateY(1px);
      background: var(--dsw-alias-interactive-bg-hover);
      box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.25);
    }
    .dss-picker-icon {
      display: block;
      width: 13px;
      height: 13px;
      flex: none;
    }
    .dss-root[data-header-style="bar"] .dss-pane[data-active="true"] {
      box-shadow: inset 0 0 0 1px var(--dss-frame-line), var(--dss-float-rim), var(--dss-float-shadow);
    }
    .dss-root[data-header-style="bar"] .dss-pane[data-active="true"] .dss-pane-header {
      background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, var(--dsw-alias-bg-base));
      box-shadow: inset 3px 0 0 0 var(--dsw-alias-state-business-primary);
    }
    .dss-root[data-header-style="bar"] .dss-pane[data-active="true"] .dss-title {
      font-weight: 600;
    }
    .dss-root[data-header-style="underline"] .dss-pane[data-active="true"] {
      box-shadow: inset 0 0 0 1px var(--dss-frame-line), var(--dss-float-rim), var(--dss-float-shadow);
    }
    .dss-root[data-header-style="underline"] .dss-title {
      color: var(--dsw-alias-label-secondary);
    }
    .dss-root[data-header-style="underline"] .dss-pane[data-active="true"] .dss-title {
      color: var(--dsw-alias-label-primary);
      font-weight: 600;
      box-shadow: inset 0 -2px 0 0 var(--dsw-alias-state-business-primary);
    }
    .dss-root[data-header-style="card"] .dss-pane {
      border: 2px solid var(--dsw-alias-bg-base);
      border-radius: 8px;
    }
    .dss-root[data-header-style="card"] .dss-pane[data-active="true"] {
      box-shadow: var(--dss-float-rim), var(--dss-float-shadow);
    }
    .dss-root[data-header-style="card"] .dss-pane[data-active="true"]::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      top: 0;
      bottom: 0;
      box-sizing: border-box;
      border: 3px solid var(--dss-frame-line);
      border-radius: 8px;
      pointer-events: none;
      z-index: 6;
    }
    .dss-root[data-header-style="card"] .dss-pane[data-active="true"] .dss-pane-header {
      box-shadow: none;
    }
    .dss-root[data-header-style="card"] .dss-pane-header {
      background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, var(--dsw-alias-bg-base));
      box-shadow: inset 0 -1px 0 0 var(--dsw-alias-state-business-primary);
    }
    .dss-root[data-header-style="card"] .dss-pane[data-active="true"] .dss-title {
      font-weight: 600;
    }
    .dss-root[data-header-style="pill"] .dss-pane[data-active="true"] {
      box-shadow: inset 0 0 0 1px var(--dss-frame-line), var(--dss-float-rim), var(--dss-float-shadow);
    }
    .dss-root[data-header-style="pill"] .dss-title {
      height: 24px;
      padding: 0 10px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, var(--dsw-alias-bg-base));
      border: 1px solid var(--dsw-alias-border-l3);
      color: var(--dsw-alias-label-primary);
    }
    .dss-root[data-header-style="pill"] .dss-pane[data-active="true"] .dss-title {
      background: var(--dsw-alias-state-business-primary);
      color: var(--dsw-alias-label-on-color);
      border-color: transparent;
      font-weight: 600;
    }
    .dss-root[data-header-style="minimal"] .dss-pane[data-active="true"] {
      box-shadow: inset 0 0 0 1px var(--dss-frame-line), var(--dss-float-rim), var(--dss-float-shadow);
    }
    .dss-root[data-header-style="minimal"] .dss-title {
      color: var(--dsw-alias-label-secondary);
      font-size: 12px;
      font-weight: 500;
    }
    .dss-root[data-header-style="minimal"] .dss-pane[data-active="true"] .dss-title {
      color: var(--dsw-alias-label-primary);
      font-size: 12px;
      font-weight: 600;
    }
    .dss-root[data-single-pane="true"] .dss-pane[data-active="true"] {
      box-shadow: none;
    }
    .dss-root[data-single-pane="true"][data-header-style="card"] .dss-pane[data-active="true"] {
      box-shadow: var(--dsw-elevation-soft);
    }
    .dss-root[data-single-pane="true"][data-header-style="card"] .dss-pane[data-active="true"]::after {
      display: none;
    }
    .dss-root[data-single-pane="true"][data-header-style="card"] .dss-pane[data-active="true"] .dss-pane-header {
      box-shadow: inset 0 -1px 0 0 var(--dsw-alias-state-business-primary);
    }
    .dss-pane-header[data-status="running"] {
      --dss-header-bg: #ffd400;
      --dss-header-fg: #1a1200;
    }
    .dss-pane-header[data-status="pending"] {
      --dss-header-bg: #e60012;
      --dss-header-fg: #ffffff;
    }
    .dss-pane-header[data-status="done"] {
      --dss-header-bg: #22c55e;
      --dss-header-fg: #052e16;
    }
    .dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] {
      background: var(--dss-header-bg);
      color: var(--dss-header-fg);
      border-bottom-color: var(--dss-header-bg);
      animation: dss-header-blink 2.2s ease-in-out infinite;
    }
    .dss-root[data-header-style] .dss-pane .dss-pane-header[data-status="pending"] {
      animation-duration: 2.2s;
    }
    .dss-root[data-header-style] .dss-pane .dss-pane-header[data-status="done"] {
      animation: none;
    }
    .dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] .dss-title {
      color: var(--dss-header-fg);
      background: transparent;
      border-color: transparent;
      box-shadow: none;
    }
    .dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] .dss-title-text {
      color: var(--dss-header-fg);
      background: transparent;
      border-color: transparent;
      box-shadow: none;
    }
    .dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] .dss-picker-btn {
      color: var(--dss-header-fg);
    }
    .dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] .dss-picker-btn:hover {
      background: var(--dss-header-fg);
      color: var(--dss-header-bg);
    }
    .dss-pane-header[data-status="running"] .dss-status {
      --dss-status-bg: var(--dss-header-fg);
      --dss-status-fg: var(--dss-header-bg);
    }
    .dss-pane-header[data-status="pending"] .dss-status {
      --dss-status-bg: var(--dss-header-fg);
      --dss-status-fg: var(--dss-header-bg);
    }
    .dss-pane-header[data-status="done"] .dss-status {
      --dss-status-bg: var(--dss-header-fg);
      --dss-status-fg: var(--dss-header-bg);
    }
    @keyframes dss-header-blink {
      0%, 100% {
        filter: brightness(1);
      }
      50% {
        filter: brightness(1.2);
      }
    }
    .dss-picker-workspace {
      font-weight: 600;
    }
    .dss-picker-workspace .dss-picker-label {
      color: var(--dsw-alias-label-primary);
    }
    .dss-picker-plus {
      flex: none;
      margin-left: auto;
      width: 18px;
      height: 18px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 5px;
      color: var(--dsw-alias-label-secondary);
      font-size: 14px;
      line-height: 1;
      box-sizing: border-box;
    }
    .dss-picker-workspace:hover .dss-picker-plus,
    .dss-picker-workspace[data-active="true"] .dss-picker-plus {
      color: var(--dsw-alias-state-business-primary);
      border-color: var(--dsw-alias-state-business-primary);
    }
    .dss-picker-sort-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 0 2px;
    }
    .dss-picker-sort-label {
      flex: none;
      color: var(--dsw-alias-label-secondary);
      font-size: 11px;
      line-height: 16px;
    }
    .dss-picker-sort {
      flex: 1 1 auto;
      min-width: 0;
      padding: 4px 6px;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 6px;
      background: var(--dsw-alias-bg-base);
      color: var(--dsw-alias-label-primary);
      font-family: inherit;
      font-size: 11px;
      line-height: 16px;
      box-sizing: border-box;
    }
    .dss-picker {
      position: absolute;
      top: 38px;
      left: 8px;
      right: 8px;
      z-index: 80;
      max-height: min(320px, calc(100% - 46px));
      overflow: auto;
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 6px;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 10px;
      background: var(--dsw-alias-bg-base);
      box-shadow: var(--dsw-elevation-panel);
      box-sizing: border-box;
    }
    .dss-picker-title {
      padding: 4px 4px 2px;
      color: var(--dsw-alias-label-secondary);
      font-size: 12px;
      line-height: 16px;
    }
    .dss-picker-search {
      width: 100%;
      padding: 6px 8px;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font-family: inherit;
      font-size: 12px;
      line-height: 18px;
      box-sizing: border-box;
      outline: none;
    }
    .dss-picker-search::placeholder { color: var(--dsw-alias-label-tertiary); }
    .dss-picker-search:focus { border-color: var(--dsw-alias-state-business-primary); }
    .dss-picker-item {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
      min-width: 0;
      padding: 7px 10px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--dsw-alias-label-primary);
      font-family: inherit;
      font-size: 12px;
      line-height: 18px;
      text-align: left;
      cursor: pointer;
      box-sizing: border-box;
    }
    .dss-picker-label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dss-picker-other {
      flex: none;
      margin-left: auto;
      color: var(--dsw-alias-label-tertiary);
      font-size: 11px;
      line-height: 18px;
      white-space: nowrap;
    }
    .dss-picker-check {
      flex: none;
      color: var(--dsw-alias-state-business-primary);
      font-size: 12px;
      line-height: 18px;
    }
    .dss-picker-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .dss-picker-item:hover,
    .dss-picker-item[data-active="true"] { background: var(--dsw-alias-interactive-bg-hover); }
    .dss-picker-item[data-current="true"] {
      color: var(--dsw-alias-state-business-primary);
    }
    .dss-picker-item[data-clear="true"] {
      margin-top: 4px;
      padding-top: 8px;
      border-top: 1px solid var(--dsw-alias-border-l3);
      border-radius: 0 0 6px 6px;
      color: var(--dsw-alias-label-secondary);
    }
    .dss-picker-empty {
      padding: 6px 8px;
      color: var(--dsw-alias-label-tertiary);
      font-size: 12px;
    }
    .dss-pane-body {
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }
    .dss-pane-body [data-conversation-content] { height: 100%; }
    .dss-empty {
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      color: var(--dsw-alias-label-tertiary);
      font-size: 13px;
      line-height: 20px;
      text-align: center;
      box-sizing: border-box;
    }
    .dss-empty-hint {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 2px;
    }
    .dss-empty-key {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 16px;
      height: 16px;
      margin: 0 1px;
      padding: 0;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 4px;
      background: linear-gradient(to bottom, rgba(255, 255, 255, 0.55), rgba(0, 0, 0, 0.04)), var(--dsw-alias-bg-base);
      color: var(--dsw-alias-label-secondary);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.6), 0 1px 2px rgba(15, 23, 42, 0.16);
      vertical-align: -3px;
      cursor: pointer;
      box-sizing: border-box;
    }
    .dss-empty-key:hover {
      border-color: var(--dsw-alias-state-business-primary);
      color: var(--dsw-alias-state-business-primary);
    }
    .dss-empty-key svg { display: block; width: 10px; height: 10px; }
    .dss-rename {
      gap: 8px;
    }
    .dss-rename-input {
      width: 100%;
      padding: 6px 8px;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 6px;
      background: var(--dsw-alias-bg-base);
      color: var(--dsw-alias-label-primary);
      font-family: inherit;
      font-size: 13px;
      line-height: 18px;
      box-sizing: border-box;
      outline: none;
    }
    .dss-rename-input:focus {
      border-color: var(--dsw-alias-state-business-primary);
    }
    .dss-rename-actions {
      display: flex;
      justify-content: flex-end;
      gap: 6px;
    }
    .dss-rename-action {
      padding: 4px 10px;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 6px;
      background: var(--dsw-alias-bg-base);
      color: var(--dsw-alias-label-primary);
      font-family: inherit;
      font-size: 12px;
      line-height: 18px;
      cursor: pointer;
    }
    .dss-rename-action[data-primary="true"] {
      background: var(--dsw-alias-state-business-primary);
      color: var(--dsw-alias-label-on-color);
      border-color: transparent;
    }
    .dss-pane:not([data-active="true"]) [data-composer-seat] { display: none !important; }
    .dss-pane[data-active="true"] [data-composer-seat] {
      position: fixed;
      left: var(--dss-band-left, 0px);
      width: var(--dss-band-width, 100%);
      bottom: var(--dss-band-bottom, 0px);
      height: calc(var(--dss-composer-h, 140px) + var(--dss-composer-headroom, 10px) + var(--dss-composer-extra, 0px));
      justify-content: flex-end;
      padding-top: var(--dss-composer-headroom, 10px);
      padding-bottom: var(--dss-composer-tail, 12px);
      overflow-y: visible;
      overscroll-behavior: contain;
      z-index: 40;
      box-sizing: border-box;
    }
    .dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
      min-height: calc(var(--dss-composer-h, 140px) - 48px);
    }
    .dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
      box-shadow: var(--dss-float-rim), var(--dss-float-shadow);
    }
    .dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] [data-input-scroll] {
      flex: 1 1 auto;
    }
    .dss-root[data-focus-pane="true"] .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
      transition: box-shadow 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .dss-root[data-focus-float="true"] .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
      box-shadow: var(--dss-focus-float-rim), var(--dss-focus-float-shadow);
    }
    body.dss-focus-active [role="menu"],
    body.dss-focus-active [role="listbox"],
    body.dss-focus-active [role="dialog"],
    body.dss-focus-active [role="alertdialog"],
    body.dss-focus-active [role="tooltip"] {
      z-index: 3000 !important;
    }
    /* 输入框下方的统计/运行信息行（StatsPills / ContextMeter）必须位于卡片浮起阴影之上，避免被暗色阴影压暗。 */
    .dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-composer-seat] [data-composer-dock] {
      position: relative;
      z-index: 1;
    }
    .dss-root .dss-pane[data-active="true"] [data-composer-seat] [data-composer-dock],
    .dss-root .dss-pane[data-active="true"] [data-composer-seat] [data-composer-dock] * {
      color: var(--dsw-alias-label-primary);
    }
    .dss-root[data-takeover="true"] .dss-pane[data-active="true"] [data-composer-seat] {
      height: auto;
      max-height: none;
      padding-top: 0;
      padding-bottom: 0;
      justify-content: flex-start;
      overflow-y: visible;
    }
    .dss-root[data-takeover="true"][data-dock="top"] .dss-pane[data-active="true"] [data-composer-seat] {
      top: var(--dss-band-top, 0px);
      bottom: auto;
    }
    .dss-vline {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 8px;
      margin-left: -4px;
      cursor: col-resize;
      z-index: 20;
      touch-action: none;
    }
    .dss-vline::before {
      content: '';
      position: absolute;
      top: 0;
      bottom: 0;
      left: 50%;
      width: 1px;
      transform: translateX(-50%);
      background: var(--dsw-alias-border-l3);
    }
    .dss-vline:hover::before,
    .dss-vline[data-dragging="true"]::before {
      width: 2px;
      background: var(--dsw-alias-state-business-primary);
    }
    .dss-hline {
      position: absolute;
      left: 0;
      right: 0;
      height: 8px;
      margin-top: -4px;
      cursor: row-resize;
      z-index: 20;
      touch-action: none;
    }
    .dss-hline::before {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      top: 50%;
      height: 1px;
      transform: translateY(-50%);
      background: var(--dsw-alias-border-l3);
    }
    .dss-hline:hover::before,
    .dss-hline[data-dragging="true"]::before {
      height: 2px;
      background: var(--dsw-alias-state-business-primary);
    }
    .dss-vline[data-preview="true"],
    .dss-hline[data-preview="true"] { pointer-events: none; }
    .dss-vline[data-preview="true"]::before,
    .dss-hline[data-preview="true"]::before {
      background: var(--dsw-alias-state-business-primary);
      opacity: 0.65;
    }
    .dss-vhandle {
      position: absolute;
      top: 50%;
      right: 0;
      width: 10px;
      height: 36px;
      transform: translateY(-50%);
      cursor: col-resize;
      z-index: 30;
      touch-action: none;
    }
    .dss-vhandle::before {
      content: '';
      position: absolute;
      top: 50%;
      right: 2px;
      width: 4px;
      height: 36px;
      transform: translateY(-50%);
      border-radius: 2px;
      background: var(--dsw-alias-label-tertiary);
    }
    .dss-vhandle:hover::before { background: var(--dsw-alias-state-business-primary); }
    .dss-hhandle {
      position: absolute;
      top: 0;
      left: 50%;
      width: 32px;
      height: 10px;
      transform: translateX(-50%);
      cursor: row-resize;
      z-index: 30;
      touch-action: none;
    }
    .dss-hhandle::before {
      content: '';
      position: absolute;
      left: 50%;
      top: 2px;
      width: 32px;
      height: 4px;
      transform: translateX(-50%);
      border-radius: 2px;
      background: var(--dsw-alias-label-tertiary);
    }
    .dss-hhandle:hover::before { background: var(--dsw-alias-state-business-primary); }
    .dss-error {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;
      padding: 16px;
      color: var(--dsw-alias-label-secondary);
      font-size: 13px;
      box-sizing: border-box;
    }
    /* 极窄列标题栏自适应（列宽由 measure 写入 data-compact / data-narrow） */
    .dss-column[data-compact="true"] .dss-pane-header {
      gap: 3px;
      padding-left: 4px;
      padding-right: 4px;
    }
    .dss-column[data-compact="true"] .dss-title { display: none; }
    .dss-column[data-compact="true"] .dss-status-label { display: none; }
    .dss-column[data-compact="true"] .dss-pane-header-edge { padding-right: 4px; }
    .dss-column[data-narrow="true"] .dss-hist-nav { display: none; }
    @media (max-width: 1023px) {
      .dss-column[data-compact="true"] .dss-pane-header { padding-left: 38px; }
    }
    `

    const DSS_HEADER_STYLE_KEYS = {
      bar: 'styleBar',
      underline: 'styleUnderline',
      card: 'styleCard',
      pill: 'stylePill',
      minimal: 'styleMinimal',
    }

    // 空布局 fallback：只读，避免每渲染新建对象触发下游无谓重渲染。
    const EMPTY_COLUMNS = [{ splits: [], sessions: [null] }]
    const EMPTY_VERTICAL = []
    const EMPTY_ACTIVE = { col: 0, row: 0 }
    const EMPTY_REFS = new Map()
    const EMPTY_BY_ID = {}

    function dssLabel(t, key) {
      try {
        const value = typeof t === 'function' ? t(key) : null
        if (typeof value === 'string' && value.length > 0) return value
      } catch {
        // 翻译异常时回退到 key，避免中断渲染
      }
      return String(key)
    }

    function dssStatusOf(statusMap, id) {
      if (!id || !statusMap) return undefined
      try {
        if (typeof statusMap.get === 'function') return statusMap.get(id)
        return statusMap[id]
      } catch {
        return undefined
      }
    }

    function dssClampFraction(raw) {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0.5
      return Math.min(1 - 1e-6, Math.max(1e-6, raw))
    }

    function dssFractionFromPx(pos, start, size) {
      if (typeof pos !== 'number' || !Number.isFinite(pos) || !(size > 0)) return null
      return dssClampFraction((pos - start) / size)
    }

    function dssCapturePointer(el, pointerId) {
      try {
        if (el && typeof el.setPointerCapture === 'function' && pointerId !== undefined) {
          el.setPointerCapture(pointerId)
        }
      } catch {
        // pointer capture 失败不阻塞 window 监听兜底
      }
    }

    function dssReleasePointer(el, pointerId) {
      try {
        if (el && typeof el.releasePointerCapture === 'function' && pointerId !== undefined) {
          const has = typeof el.hasPointerCapture === 'function' ? el.hasPointerCapture(pointerId) : true
          if (has) el.releasePointerCapture(pointerId)
        }
      } catch {
        // 释放失败忽略
      }
    }

    function dssColumnRect(el) {
      const parent = el && el.parentElement
      if (!parent || typeof parent.getBoundingClientRect !== 'function') return null
      return parent.getBoundingClientRect()
    }

    // 渲染兜底：React.Component 在极简测试桩中可能缺失，提供安全基类。
    const DssErrorBoundaryBase = typeof React.Component === 'function'
      ? React.Component
      : class {
        constructor(props) { this.props = props }
      }

    class ErrorBoundary extends DssErrorBoundaryBase {
      constructor(props) {
        super(props)
        this.state = { hasError: false }
        this.handleDisable = this.handleDisable.bind(this)
      }

      static getDerivedStateFromError() {
        return { hasError: true }
      }

      componentDidCatch(error, info) {
        try {
          console.error('session-split render error', error, info)
        } catch {
          // console 不可用不影响降级渲染
        }
      }

      handleDisable() {
        try {
          if (this.props && typeof this.props.disable === 'function') this.props.disable()
        } catch {
          // 关闭失败不抛出
        }
      }

      render() {
        if (!this.state || !this.state.hasError) {
          return this.props && this.props.children !== undefined ? this.props.children : null
        }
        const t = this.props ? this.props.t : undefined
        return dssEl('div', {
          className: 'dss-error',
          role: 'alert',
        }, [
          dssEl('div', { key: 'error-message', className: 'dss-error-message' }, dssLabel(t, 'renderError')),
          dssEl('button', {
            key: 'error-disable',
            type: 'button',
            className: 'dss-split-button',
            onClick: this.handleDisable,
          }, dssLabel(t, 'closeSplit')),
        ])
      }
    }

    // 常驻宿主原生会话头部工具区的开关按钮：仅在分屏未启用时渲染，点击启用。
    function SplitToggleButton(props) {
      const { useSplit, enable, t } = props || {}
      const enabled = useSplit(state => state.enabled)
      if (enabled) return null
      const label = dssLabel(t, 'split')
      return dssEl('button', {
        type: 'button',
        className: 'dss-toggle-button',
        'aria-label': label,
        title: label,
        onClick: () => enable(),
      }, label)
    }

    // session scope：每个格内渲染宿主 conversation.content（正文 + composer），固定底部布局。
    function SessionSplitPane(props) {
      const { renderFactorySlot } = props || {}
      // 空白/加载/hero 一律固定底部输入布局，避免嵌入的会话把 composer 居中。
      const phase = 'active'
      const hero = false
      return renderFactorySlot('conversation.content', { variant: 'embedded', phase, hero })
    }

    // 窗格会话内容子树：模块级 memo 边界，根组件重渲染时若 sessionRef/SessionProvider/renderSlot
    // 未变则跳过整个 ChatView/消息列表子树；仅在 SessionProvider 自身 store 变化时更新。
    function PaneConversation(props) {
      const { sessionRef, SessionProvider, renderSlot } = props
      return dssEl(SessionProvider, { session: sessionRef }, renderSlot('session-split.pane', {}))
    }
    const MemoPaneConversation = typeof React.memo === 'function'
      ? React.memo(PaneConversation, (a, b) => a.sessionRef === b.sessionRef && a.SessionProvider === b.SessionProvider && a.renderSlot === b.renderSlot)
      : PaneConversation

    // root scope：工具条 + 动态分格空间（列/行/分割线/控制点）+ 共用输入框测量。
    function SessionSplitRoot(props) {
      const {
        useSplit,
        addVertical,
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
        dismissNotice,
        notify,
        disable,
        renderSlot,
        SessionProvider,
        useSessions,
        useWorkspaces,
        useSessionStatus,
        t,
      } = props

      const verticalState = useSplit(s => s.vertical)
      const columnsState = useSplit(s => s.columns)
      const activeState = useSplit(s => s.active)
      const refsState = useSplit(s => s.refs)
      const inputHeightState = useSplit(s => s.inputHeight)
      const headerStyleState = useSplit(s => s.headerStyle)
      const strongFocusState = useSplit(s => s.strongFocus)
      const haloLevelState = useSplit(s => s.haloLevel)
      const noticeState = useSplit(s => s.notice)
      const byIdState = useSessions(s => s.byId)
      const sessionIds = useSessions(s => s.ids)
      const archivedSessionIds = useWorkspaces(s => s.archivedSessionIds)
      const workspaceItems = useWorkspaces(s => s.items)
      const statusMap = useSessionStatus(snapshot => snapshot)
      // 窗格历史导航状态：回退/前进栈只记会话 id（不 retain 引用），开销极小，可保存多步。
      const paneHistRef = React.useRef(new Map())
      const prevCellMapRef = React.useRef(new Map())
      const skipHistRef = React.useRef(false)
      const [histTick, setHistTick] = React.useState(0)
      const [flashPane, setFlashPane] = React.useState(null)
      const flashTimerRef = React.useRef(null)
      const histBlockedRef = React.useRef(new Map())
      const toolbarRef = React.useRef(null)
      const archivedSet = React.useMemo(() => new Set(Array.isArray(archivedSessionIds) ? archivedSessionIds : []), [archivedSessionIds])
      const histIsValid = React.useCallback((id) => typeof id === 'string' && id !== ''
        && Object.prototype.hasOwnProperty.call(byIdState, id)
        && !archivedSet.has(id), [byIdState, archivedSet])

      // 格会话变化（任意来源：选择器/工作区新建/左栏联动/重置）时记录旧会话到该格历史。
      React.useEffect(() => {
        const next = new Map()
        for (let col = 0; col < columnsState.length; col += 1) {
          const sessions = columnsState[col] && Array.isArray(columnsState[col].sessions) ? columnsState[col].sessions : []
          for (let row = 0; row < sessions.length; row += 1) next.set(col + ':' + row, sessions[row] ?? null)
        }
        let recorded = false
        if (!skipHistRef.current) {
          for (const [key, sid] of next) {
            const prev = prevCellMapRef.current.get(key)
            if (prev === undefined || prev === sid) continue
            const h = paneHistRef.current.get(key) || { back: [], forward: [] }
            const nh = paneHistoryNext(h, prev, sid)
            if (nh !== h) {
              paneHistRef.current.set(key, nh)
              recorded = true
            }
          }
        }
        skipHistRef.current = false
        prevCellMapRef.current = next
        if (recorded) {
          histBlockedRef.current.clear()
          setHistTick(v => v + 1)
        }
      }, [columnsState])

      // 实测右上角浮动分屏按钮宽度，写入 --dss-split-space，供最右列标题栏动态避让。
      React.useLayoutEffect(() => {
        const node = toolbarRef.current
        if (!node || typeof ResizeObserver !== 'function') return undefined
        const root = rootRef.current
        const apply = () => {
          if (root && typeof root.style.setProperty === 'function') {
            root.style.setProperty('--dss-split-space', node.offsetWidth + 'px')
          }
        }
        apply()
        const ro = new ResizeObserver(apply)
        ro.observe(node)
        return () => ro.disconnect()
      }, [])

      const currentCellId = (col, row) => {
        const column = columnsState[col]
        return column && Array.isArray(column.sessions) ? (column.sessions[row] ?? null) : null
      }
      const findCellOf = (id) => {
        for (let c = 0; c < columnsState.length; c += 1) {
          const sessions = columnsState[c] && Array.isArray(columnsState[c].sessions) ? columnsState[c].sessions : []
          for (let r = 0; r < sessions.length; r += 1) if (sessions[r] === id) return { col: c, row: r }
        }
        return null
      }
      const inOtherPane = (col, row, id) => {
        const cell = findCellOf(id)
        return !!cell && !(cell.col === col && cell.row === row)
      }
      const triggerFlash = (col, row) => {
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
        setFlashPane(null)
        flashTimerRef.current = setTimeout(() => {
          flashTimerRef.current = null
          setFlashPane({ col, row })
        }, 30)
      }
      React.useEffect(() => () => {
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
      }, [])
      const histGo = (col, row, dir) => {
        const key = col + ':' + row
        const h = paneHistRef.current.get(key) || { back: [], forward: [] }
        const cur = currentCellId(col, row)
        if (!histBlockedRef.current.has(key)) histBlockedRef.current.set(key, { back: new Set(), forward: new Set() })
        const blocked = histBlockedRef.current.get(key)[dir]
        const pick = paneHistoryPick(h, dir, cur, {
          blocked,
          isValid: histIsValid,
          inOtherPane: (id) => inOtherPane(col, row, id),
        })
        if (pick.blockedId) {
          blocked.add(pick.blockedId)
          const cell = findCellOf(pick.blockedId)
          if (cell) triggerFlash(cell.col, cell.row)
          if (typeof notify === 'function') notify(dssLabel(t, 'histInOtherPane'))
          setHistTick(v => v + 1)
          return
        }
        if (!pick.id) return
        paneHistRef.current.set(key, paneHistoryMove(h, dir, pick.id, cur))
        histBlockedRef.current.delete(key)
        skipHistRef.current = true
        if (typeof setCellSession === 'function') setCellSession(col, row, pick.id)
        setHistTick(v => v + 1)
      }
      const [menuOpen, setMenuOpen] = React.useState(false)
      const [picker, setPicker] = React.useState(null)
      const [wsPicker, setWsPicker] = React.useState(null)
      const [renameTarget, setRenameTarget] = React.useState(null)
      const [renameValue, setRenameValue] = React.useState('')
      const [focusPane, setFocusPane] = React.useState(null)
      const [verticalAnim, setVerticalAnim] = React.useState(null)
      const [pickerQuery, setPickerQuery] = React.useState('')
      const [pickerActive, setPickerActive] = React.useState(-1)
      const [pickerSort, setPickerSort] = React.useState(() => {
        try {
          const win = typeof window !== 'undefined' ? window : null
          const raw = win && win.localStorage ? win.localStorage.getItem(PICKER_SORT_KEY) : null
          return raw === 'name' || raw === 'workspace' || raw === 'time' ? raw : 'time'
        } catch {
          return 'time'
        }
      })
      const changePickerSort = (value) => {
        const next = value === 'name' || value === 'workspace' || value === 'time' ? value : 'time'
        setPickerSort(next)
        setPickerActive(0)
        try {
          const win = typeof window !== 'undefined' ? window : null
          if (win && win.localStorage) win.localStorage.setItem(PICKER_SORT_KEY, next)
        } catch {}
      }
      const restorePickerFocus = () => {
        const trigger = pickerTriggerRef.current
        if (trigger && trigger.isConnected !== false && typeof trigger.focus === 'function') {
          try { trigger.focus() } catch {}
        }
      }
      const rememberTrigger = () => {
        try {
          const doc = typeof document !== 'undefined' ? document : null
          const active = doc && doc.activeElement
          if (active && active.isConnected !== false) pickerTriggerRef.current = active
        } catch {}
      }
      const closeRename = (restore = false) => {
        setRenameTarget(null)
        setRenameValue('')
        if (restore) restorePickerFocus()
      }
      const closePicker = () => {
        const hadPopup = !!(picker || wsPicker || renameTarget)
        setPicker(null)
        setWsPicker(null)
        closeRename()
        setPickerQuery('')
        setPickerActive(-1)
        if (hadPopup) restorePickerFocus()
      }
      const [dragging, setDragging] = React.useState(false)
      const [preview, setPreview] = React.useState(null)
      const rootRef = React.useRef(null)
      const spaceRef = React.useRef(null)
      const dragCleanupRef = React.useRef(null)
      const mountedRef = React.useRef(true)
      const liveRef = React.useRef(null)
      const measureRef = React.useRef(null)
      const pickerTriggerRef = React.useRef(null)
      const fixedCBRef = React.useRef(undefined)
      const inputHeightRef = React.useRef(INPUT_HEIGHT_DEFAULT)
      const focusBandRef = React.useRef(null)

      const refreshFixedCB = () => {
        const root = rootRef.current
        const win = typeof window !== 'undefined' ? window : null
        if (!root || !win) {
          fixedCBRef.current = null
          return null
        }
        let detected = null
        try {
          const doc = win.document || (typeof document !== 'undefined' ? document : null)
          const docEl = doc ? doc.documentElement : null
          let node = root.parentElement
          while (node) {
            const cs = typeof win.getComputedStyle === 'function' ? win.getComputedStyle(node) : null
            if (cs && createsFixedContainingBlock({
              transform: cs.transform,
              perspective: cs.perspective,
              filter: cs.filter,
              backdropFilter: cs.backdropFilter,
              contain: cs.contain,
              willChange: cs.willChange,
            })) {
              detected = node
              break
            }
            if (node === docEl) break
            node = node.parentElement
          }
        } catch {
          detected = null
        }
        fixedCBRef.current = detected
        return detected
      }
      const fixedRelativeRect = (rect) => {
        const cb = fixedCBRef.current
        if (!cb || typeof cb.getBoundingClientRect !== 'function') return rect
        try {
          return relativeToFixedBlock(rect, cb.getBoundingClientRect())
        } catch {
          return rect
        }
      }

      const focusTargetRect = () => {
        const win = typeof window !== 'undefined' ? window : null
        const width = win && Number.isFinite(win.innerWidth) ? win.innerWidth : 0
        const height = win && Number.isFinite(win.innerHeight) ? win.innerHeight : 0
        return focusPaneRect(width, height, 30)
      }
      const enterFocus = (col, row) => {
        const root = rootRef.current
        if (!root) return
        refreshFixedCB()
        let pane = null
        try {
          pane = root.querySelector('.dss-pane[data-col="' + col + '"][data-row="' + row + '"]')
        } catch {}
        if (!pane || typeof pane.getBoundingClientRect !== 'function') return
        const r = pane.getBoundingClientRect()
        if (!r || r.width <= 0 || r.height <= 0) return
        activateCell(col, row)
        closePicker()
        setMenuOpen(false)
        const origin = { left: r.left, top: r.top, width: r.width, height: r.height }
        setFocusPane({
          col,
          row,
          phase: 'from',
          origin,
          rect: { ...origin },
          to: focusTargetRect(),
        })
      }
      const exitFocus = () => {
        refreshFixedCB()
        setFocusPane(prev => {
          if (!prev || prev.phase === 'closing') return prev
          let dest = prev.origin
          try {
            const root = rootRef.current
            const holder = root && typeof root.querySelector === 'function'
              ? root.querySelector('.dss-pane-placeholder[data-col="' + prev.col + '"][data-row="' + prev.row + '"]')
              : null
            if (holder && typeof holder.getBoundingClientRect === 'function') {
              const r = holder.getBoundingClientRect()
              if (r.width > 0 && r.height > 0) dest = { left: r.left, top: r.top, width: r.width, height: r.height }
            }
          } catch {}
          return { ...prev, phase: 'closing', rect: dest }
        })
        setMenuOpen(false)
        closePicker()
      }
      const requestExitFocus = () => {
        if (menuOpen || picker || wsPicker || renameTarget) return
        exitFocus()
      }

      const reduceMotion = () => {
        try {
          const win = typeof window !== 'undefined' ? window : null
          return !!(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches)
        } catch {
          return false
        }
      }
      const startVerticalAnimation = (from, to, commit) => {
        if (!Array.isArray(from) || !Array.isArray(to) || from.length !== to.length) return
        if (!from.every(v => typeof v === 'number' && Number.isFinite(v)) || !to.every(v => typeof v === 'number' && Number.isFinite(v))) return
        const now = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
          ? performance.now()
          : Date.now()
        const same = from.every((v, i) => Math.abs(v - to[i]) < 0.0001)
        if (same || reduceMotion()) {
          if (commit === 'set' && typeof setVertical === 'function' && to.length > 0) setVertical(to)
          else if (commit === 'move' && from.length === 1 && typeof moveVertical === 'function') moveVertical(0, to[0])
          setVerticalAnim(null)
          return
        }
        setVerticalAnim({ from: [...from], to: [...to], value: [...from], startedAt: now, commit: commit === 'set' ? 'set' : (commit === 'move' ? 'move' : 'none') })
      }
      const startVerticalRebalance = (from, to) => startVerticalAnimation(from, to, 'set')

      const vertical = Array.isArray(verticalState) ? verticalState : EMPTY_VERTICAL
      const rawColumns = Array.isArray(columnsState) && columnsState.length > 0 ? columnsState : null
      const columns = rawColumns || EMPTY_COLUMNS
      const singlePane = cellCount({ columns }) <= 1
      const active = activeState && typeof activeState === 'object' ? activeState : EMPTY_ACTIVE
      const activeCol = typeof active.col === 'number' ? active.col : 0
      const activeRow = typeof active.row === 'number' ? active.row : 0
      const activeSid = (() => {
        const col = columns[activeCol]
        return col && Array.isArray(col.sessions) ? (col.sessions[activeRow] ?? null) : null
      })()
      const inputHeight = typeof inputHeightState === 'number' && Number.isFinite(inputHeightState)
        ? Math.min(INPUT_HEIGHT_MAX, Math.max(INPUT_HEIGHT_MIN, Math.round(inputHeightState)))
        : INPUT_HEIGHT_DEFAULT
      const headerStyle = HEADER_STYLES.includes(headerStyleState) ? headerStyleState : HEADER_STYLE_DEFAULT
      const strongFocus = strongFocusState !== false
      const haloLevel = typeof haloLevelState === 'number' && Number.isFinite(haloLevelState)
        ? Math.min(HALO_LEVEL_MAX, Math.max(HALO_LEVEL_MIN, Math.round(haloLevelState)))
        : HALO_LEVEL_DEFAULT
      const refs = refsState && typeof refsState.get === 'function' ? refsState : EMPTY_REFS
      const byId = byIdState && typeof byIdState === 'object' ? byIdState : EMPTY_BY_ID
      liveRef.current = { vertical, columns, activeCol, activeRow }
      inputHeightRef.current = inputHeight
      focusBandRef.current = focusPane && (focusPane.phase === 'to' || focusPane.phase === 'steady') ? focusPane.to : null

      React.useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          const stop = dragCleanupRef.current
          dragCleanupRef.current = null
          if (typeof stop === 'function') {
            try { stop() } catch {}
          }
        }
      }, [])

      React.useEffect(() => {
        if (!picker) return undefined
        try {
          const win = typeof window !== 'undefined' ? window : null
          const coarse = !!(win && typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches)
          if (coarse) return undefined
          const root = rootRef.current
          const input = root && typeof root.querySelector === 'function'
            ? root.querySelector('.dss-picker-search')
            : null
          if (input && typeof input.focus === 'function') input.focus()
        } catch {
          // 聚焦失败不阻塞渲染
        }
        return undefined
      }, [picker])
      React.useEffect(() => {
        if (!renameTarget) return undefined
        try {
          const root = rootRef.current
          const input = root && typeof root.querySelector === 'function'
            ? root.querySelector('.dss-rename-input')
            : null
          if (input && typeof input.focus === 'function') {
            input.focus()
            if (typeof input.select === 'function') input.select()
          }
        } catch {
          // 聚焦失败不阻塞渲染
        }
        return undefined
      }, [renameTarget])

      React.useEffect(() => {
        if (!menuOpen && !picker && !wsPicker && !renameTarget) return undefined
        const win = typeof window !== 'undefined' ? window : null
        if (!win || typeof win.addEventListener !== 'function') return undefined
        const popupSelector = '.dss-menu, .dss-split-button, .dss-picker, .dss-picker-btn, .dss-rename'
        const isInsidePopup = (target) => {
          try {
            const el = target && typeof target.closest === 'function'
              ? target
              : (target && target.parentElement)
            return !!(el && typeof el.closest === 'function' && el.closest(popupSelector))
          } catch {
            return false
          }
        }
        const onPointerDown = (event) => {
          if (isInsidePopup(event && event.target)) return
          setMenuOpen(false)
          closePicker()
        }
        const onKeyDown = (event) => {
          if (!event) return
          if (event.isComposing || event.keyCode === 229) return
          if (event.key !== 'Escape') return
          setMenuOpen(false)
          closePicker()
        }
        win.addEventListener('pointerdown', onPointerDown)
        win.addEventListener('keydown', onKeyDown)
        return () => {
          try { win.removeEventListener('pointerdown', onPointerDown) } catch {}
          try { win.removeEventListener('keydown', onKeyDown) } catch {}
        }
      }, [menuOpen, picker, wsPicker, renameTarget])

      React.useEffect(() => {
        if (!focusPane || focusPane.phase === 'closing') return undefined
        const win = typeof window !== 'undefined' ? window : null
        if (!win || typeof win.addEventListener !== 'function') return undefined
        const onKeyDown = (event) => {
          if (!event) return
          if (event.isComposing || event.keyCode === 229) return
          if (event.key !== 'Escape') return
          if (menuOpen || picker || wsPicker || renameTarget) return
          if (isHostOverlayOpen()) return
          if (typeof event.preventDefault === 'function') event.preventDefault()
          exitFocus()
        }
        win.addEventListener('keydown', onKeyDown, true)
        return () => {
          try { win.removeEventListener('keydown', onKeyDown, true) } catch {}
        }
      }, [focusPane, menuOpen, picker, wsPicker, renameTarget])

      React.useEffect(() => {
        const doc = typeof document !== 'undefined' ? document : null
        const body = doc && doc.body
        if (!body || !body.classList) return undefined
        const active = !!focusPane
        if (active) body.classList.add('dss-focus-active')
        else body.classList.remove('dss-focus-active')
        return () => {
          try { body.classList.remove('dss-focus-active') } catch {}
        }
      }, [focusPane ? 'active' : 'inactive'])

      React.useLayoutEffect(() => {
        if (!focusPane) return undefined
        const win = typeof window !== 'undefined' ? window : null
        if (focusPane.phase === 'from') {
          let id = 0
          const go = () => {
            setFocusPane(prev => prev && prev.phase === 'from' ? { ...prev, phase: 'to', rect: prev.to } : prev)
          }
          if (win && typeof win.requestAnimationFrame === 'function') id = win.requestAnimationFrame(go)
          else id = setTimeout(go, 16)
          return () => {
            try {
              if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id)
              else clearTimeout(id)
            } catch {}
          }
        }
        if (focusPane.phase === 'to' || focusPane.phase === 'closing') {
          const phase = focusPane.phase
          const timer = setTimeout(() => {
            setFocusPane(prev => {
              if (!prev || prev.phase !== phase) return prev
              return phase === 'to' ? { ...prev, phase: 'steady' } : null
            })
          }, 300)
          return () => {
            try { clearTimeout(timer) } catch {}
          }
        }
        return undefined
      }, [focusPane && focusPane.phase, focusPane && focusPane.col, focusPane && focusPane.row])

      React.useEffect(() => {
        if (!focusPane || focusPane.phase === 'closing') return undefined
        const win = typeof window !== 'undefined' ? window : null
        if (!win || typeof win.addEventListener !== 'function') return undefined
        const onResize = () => {
          setFocusPane(prev => {
            if (!prev || prev.phase === 'closing' || prev.phase === 'from') return prev
            const to = focusTargetRect()
            return { ...prev, to, rect: to }
          })
        }
        win.addEventListener('resize', onResize)
        return () => {
          try { win.removeEventListener('resize', onResize) } catch {}
        }
      }, [focusPane && focusPane.col, focusPane && focusPane.row, focusPane && focusPane.phase])

      React.useEffect(() => {
        if (!verticalAnim) return undefined
        const win = typeof window !== 'undefined' ? window : null
        if (!win) return undefined
        const { from, to, startedAt, commit } = verticalAnim
        const duration = 280
        let raf = 0
        let cancelled = false
        const finish = () => {
          setVerticalAnim(null)
          if (commit === 'set' && typeof setVertical === 'function') setVertical(to)
          else if (commit === 'move' && typeof moveVertical === 'function' && to.length === 1) moveVertical(0, to[0])
        }
        const tick = (now) => {
          if (cancelled) return
          const ts = typeof now === 'number' ? now : ((typeof performance !== 'undefined' && performance && typeof performance.now === 'function') ? performance.now() : Date.now())
          const t = Math.min(1, Math.max(0, (ts - startedAt) / duration))
          if (t >= 1) {
            finish()
            return
          }
          const eased = 1 - Math.pow(1 - t, 3)
          const value = from.map((v, i) => v + (to[i] - v) * eased)
          setVerticalAnim(prev => (prev && prev.startedAt === startedAt ? { ...prev, value } : prev))
          raf = win.requestAnimationFrame(tick)
        }
        if (typeof win.requestAnimationFrame === 'function') raf = win.requestAnimationFrame(tick)
        else finish()
        return () => {
          cancelled = true
          try { if (raf && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(raf) } catch {}
        }
      }, [verticalAnim && verticalAnim.startedAt])

      React.useLayoutEffect(() => {
        const root = rootRef.current
        const win = typeof window !== 'undefined' ? window : null
        if (!root || !win) return undefined
        refreshFixedCB()
        const activePaneSelector = '.dss-pane[data-active="true"]'
        const fallbackSelector = '[data-chain-overlay-fallback="conversation.composer"]'
        let disposed = false
        let lastSeat = null
        let lastTakeover = false
        let lastComposerContent = null
        let tailSeat = null
        let tailContent = null
        let tailHeight = 12
        const composerContentOf = (seat) => {
          if (!seat) return null
          try {
            const stack = typeof seat.querySelector === 'function' ? seat.querySelector('[class*="composerStack"]') : null
            if (stack) return stack
          } catch {}
          const wrapper = seat.firstElementChild
          return wrapper && wrapper.firstElementChild ? wrapper.firstElementChild : null
        }
        const probeTakeover = () => {
          const seat = root.querySelector(activePaneSelector + ' [data-composer-seat]')
          const fallback = seat ? seat.querySelector(fallbackSelector) : null
          const takeover = !!(fallback && fallback.style && fallback.style.display === 'none')
          const content = composerContentOf(seat)
          return { seat, takeover, content }
        }
        const measure = () => {
          if (disposed) return
          try {
            const rect = root.getBoundingClientRect()
            // 极窄列标题栏自适应：compact 隐藏文字，narrow 再隐藏历史导航，避免按钮溢出。
            try {
              const colEls = root.querySelectorAll('.dss-column')
              for (const el of colEls) {
                const cw = el.getBoundingClientRect().width
                if (cw > 0 && cw < 220) el.setAttribute('data-compact', 'true'); else el.removeAttribute('data-compact')
                if (cw > 0 && cw < 160) el.setAttribute('data-narrow', 'true'); else el.removeAttribute('data-narrow')
              }
            } catch {}
            const fixedCB = fixedCBRef.current
            let base
            if (fixedCB) {
              const cbRect = fixedCB.getBoundingClientRect()
              base = { left: cbRect.left, top: cbRect.top, bottom: cbRect.bottom }
            } else {
              base = { left: 0, top: 0, bottom: win.innerHeight }
            }
            const band = focusBandRef.current || rect
            root.style.setProperty('--dss-band-left', (band.left - base.left) + 'px')
            root.style.setProperty('--dss-band-width', band.width + 'px')
            root.style.setProperty('--dss-band-top', (band.top - base.top) + 'px')
            root.style.setProperty('--dss-band-bottom', Math.max(0, base.bottom - (band.top + band.height)) + 'px')
            const clamped = clampComposerHeight(inputHeightRef.current, rect.height)
            root.style.setProperty('--dss-composer-h', clamped + 'px')
            const pane = root.querySelector(activePaneSelector)
            let paneRect = null
            if (pane && typeof pane.getBoundingClientRect === 'function') {
              paneRect = pane.getBoundingClientRect()
            }
            const probe = probeTakeover()
            lastSeat = probe.seat
            lastTakeover = probe.takeover
            lastComposerContent = probe.content
            if (probe.takeover) {
              const dockTop = shouldDockTop(rect, paneRect)
              root.setAttribute('data-takeover', 'true')
              root.setAttribute('data-dock', dockTop ? 'top' : 'bottom')
              root.style.setProperty('--dss-composer-extra', '0px')
              root.style.setProperty('--dss-composer-tail', '0px')
              tailSeat = null
              tailContent = null
              try { syncTargets() } catch {}
            } else {
              root.removeAttribute('data-takeover')
              root.removeAttribute('data-dock')
              let extra = 0
              let contentHeight = null
              if (probe.content && typeof probe.content.getBoundingClientRect === 'function') {
                try {
                  contentHeight = probe.content.getBoundingClientRect().height
                } catch {
                  contentHeight = null
                }
              }
              // 首次看到某个 seat/content 时，记录其自然底部留白；内容后续增长/收缩时
              // 保持该留白不变（配合 seat 的 flex-end 底部锚定，只向上扩展、底部不动）。
              if (tailSeat !== probe.seat || tailContent !== probe.content) {
                tailSeat = probe.seat
                tailContent = probe.content
                tailHeight = contentHeight === null ? 12 : composerTailHeight(clamped, contentHeight)
              }
              extra = composerExtraHeight(contentHeight, clamped, tailHeight)
              root.style.setProperty('--dss-composer-extra', extra + 'px')
              root.style.setProperty('--dss-composer-tail', tailHeight + 'px')
              try { syncTargets() } catch {}
            }
          } catch {
            // 测量失败时保留 CSS 变量默认值
          }
        }
        let observer = null
        let observedBody = null
        let observedComposer = null
        const syncTargets = () => {
          if (!observer) return
          try {
            const body = root.querySelector(activePaneSelector + ' .dss-pane-body')
            if (observedBody !== body) {
              if (observedBody) {
                try { observer.unobserve(observedBody) } catch {}
              }
              observedBody = body
              if (body) {
                try { observer.observe(body) } catch {}
              }
            }
            const seat = root.querySelector(activePaneSelector + ' [data-composer-seat]')
            const content = composerContentOf(seat)
            if (observedComposer !== content) {
              if (observedComposer) {
                try { observer.unobserve(observedComposer) } catch {}
              }
              observedComposer = content
              if (content) {
                try { observer.observe(content) } catch {}
              }
            }
          } catch {
            // 目标解析失败时保持当前观察目标
          }
        }
        let mutationObserver = null
        let rafId = 0
        let needMeasure = false
        let needSync = false
        let needProbe = false
        const flush = () => {
          if (disposed) return
          rafId = 0
          if (needProbe) {
            needProbe = false
            const probe = probeTakeover()
            if (probe.seat !== lastSeat || probe.takeover !== lastTakeover || probe.content !== lastComposerContent) {
              needMeasure = true
              needSync = true
            } else if (!observedComposer) {
              needSync = true
            }
          }
          const doMeasure = needMeasure
          const doSync = needSync
          needMeasure = false
          needSync = false
          if (doMeasure) measure()
          if (doSync) syncTargets()
        }
        const requestFlush = () => {
          if (disposed) return
          if (typeof win.requestAnimationFrame === 'function') {
            if (rafId) return
            rafId = win.requestAnimationFrame(flush)
            return
          }
          flush()
        }
        const scheduleMeasure = () => {
          needMeasure = true
          requestFlush()
        }
        const scheduleProbe = () => {
          if (disposed) return
          needProbe = true
          requestFlush()
        }
        measureRef.current = measure
        measure()
        if (typeof ResizeObserver === 'function') {
          try {
            observer = new ResizeObserver(() => scheduleMeasure())
            observer.observe(root)
          } catch {
            observer = null
          }
        }
        syncTargets()
        let syncRetryTimer = 0
        const scheduleSyncRetry = () => {
          if (disposed || observedComposer || syncRetryTimer) return
          if (typeof win.setTimeout !== 'function') return
          syncRetryTimer = win.setTimeout(() => {
            syncRetryTimer = 0
            if (disposed) return
            syncTargets()
            if (!observedComposer) scheduleSyncRetry()
          }, 200)
        }
        scheduleSyncRetry()
        if (typeof MutationObserver === 'function') {
          try {
            const mutationTarget = root.querySelector(activePaneSelector) || root
            const isComposerNode = (node) => {
              if (!node || node.nodeType !== 1) return false
              try {
                if (typeof node.matches === 'function' && (node.matches('[data-composer-seat]') || node.matches('[data-composer-seat] *'))) return true
                if (typeof node.closest === 'function' && node.closest('[data-composer-seat]')) return true
                if (typeof node.querySelector === 'function' && node.querySelector('[data-composer-seat]')) return true
              } catch {}
              return false
            }
            const mutationsTouchComposer = (mutations) => {
              for (const mutation of mutations || []) {
                if (!mutation) continue
                if (isComposerNode(mutation.target)) return true
                for (const node of mutation.addedNodes || []) if (isComposerNode(node)) return true
                for (const node of mutation.removedNodes || []) if (isComposerNode(node)) return true
              }
              return false
            }
            mutationObserver = new MutationObserver((mutations) => {
              if (!mutationsTouchComposer(mutations)) return
              scheduleProbe()
            })
            mutationObserver.observe(mutationTarget, { childList: true, subtree: true })
          } catch {
            mutationObserver = null
          }
        }
        if (typeof win.addEventListener === 'function') win.addEventListener('resize', scheduleMeasure)
        return () => {
          disposed = true
          measureRef.current = null
          if (syncRetryTimer && typeof win.clearTimeout === 'function') {
            try { win.clearTimeout(syncRetryTimer) } catch {}
          }
          syncRetryTimer = 0
          if (rafId && typeof win.cancelAnimationFrame === 'function') {
            try { win.cancelAnimationFrame(rafId) } catch {}
          }
          rafId = 0
          if (observer) {
            try { observer.disconnect() } catch {}
          }
          if (mutationObserver) {
            try { mutationObserver.disconnect() } catch {}
          }
          if (typeof win.removeEventListener === 'function') win.removeEventListener('resize', scheduleMeasure)
        }
      }, [activeCol, activeRow, activeSid])

      // 输入时保护会话滚动位置：host 会把输入框视为 [data-conversation-scroll] 的后代，
      // 某些浏览器/宿主的 caret 滚动逻辑会在输入时把会话滚向底部；当阅读者已上滚查看历史时，
      // 输入事件后若滚动位置被非用户意图地改变，则恢复到输入前的 scrollTop（用户滚轮/触摸/点击
      // 会话区或按导航键会取消保护，靠近底部时也不干预正常跟随）。
      React.useEffect(() => {
        const root = rootRef.current
        const win = typeof window !== 'undefined' ? window : null
        if (!root || !win || typeof root.addEventListener !== 'function') return undefined
        const nowMs = () => (typeof win.performance === 'object' && win.performance && typeof win.performance.now === 'function'
          ? win.performance.now()
          : Date.now())
        let guard = null
        let rafId = 0
        let timer = 0
        let userIntentAt = -Infinity
        const closestInComposer = (target) => {
          try {
            const el = target && typeof target.closest === 'function' ? target : (target && target.parentElement)
            return !!(el && typeof el.closest === 'function' && el.closest('[data-composer-seat]'))
          } catch {
            return false
          }
        }
        const activeScroller = () => {
          try {
            const pane = root.querySelector('.dss-pane[data-active="true"]')
            return pane && typeof pane.querySelector === 'function' ? pane.querySelector('[data-conversation-scroll]') : null
          } catch {
            return null
          }
        }
        const nearBottom = (sc, margin) => {
          try {
            const floor = sc.scrollHeight - sc.clientHeight
            return sc.scrollTop >= floor - margin
          } catch {
            return true
          }
        }
        const restore = () => {
          rafId = 0
          if (!guard) return
          if (nowMs() > guard.expiresAt || nowMs() - userIntentAt < 120) {
            guard = null
            return
          }
          const sc = guard.scroller
          if (!sc || sc.isConnected === false) {
            guard = null
            return
          }
          if (Math.abs(sc.scrollTop - guard.top) > 0.5) {
            try { sc.scrollTop = guard.top } catch {}
          }
        }
        const scheduleRestore = () => {
          if (rafId) return
          if (typeof win.requestAnimationFrame === 'function') rafId = win.requestAnimationFrame(restore)
          else restore()
        }
        const arm = (target) => {
          if (!closestInComposer(target)) return
          const sc = activeScroller()
          if (!sc || nearBottom(sc, 4)) return
          const now = nowMs()
          if (!guard || guard.scroller !== sc) guard = { scroller: sc, top: sc.scrollTop, expiresAt: now + 400 }
          else guard.expiresAt = now + 400
        }
        const onBeforeInput = (event) => { arm(event && event.target) }
        const onInput = (event) => {
          arm(event && event.target)
          if (!guard) return
          if (timer && typeof win.clearTimeout === 'function') {
            try { win.clearTimeout(timer) } catch {}
          }
          timer = typeof win.setTimeout === 'function'
            ? win.setTimeout(() => { timer = 0; if (guard) scheduleRestore() }, 0)
            : 0
          scheduleRestore()
        }
        const onCompositionEnd = (event) => { arm(event && event.target) }
        const onUserIntent = (event) => {
          if (closestInComposer(event && event.target)) return
          userIntentAt = nowMs()
          guard = null
        }
        const onKeyDown = (event) => {
          // 退格/删除时 caret 滚动可能发生在 beforeinput/input 之前，keydown 就要先记录 scrollTop。
          if (closestInComposer(event && event.target)) {
            arm(event && event.target)
            return
          }
          userIntentAt = nowMs()
          guard = null
        }
        const onScroll = (event) => {
          if (!guard) return
          if (event && event.target !== guard.scroller) return
          if (nowMs() > guard.expiresAt || nowMs() - userIntentAt < 120) {
            guard = null
            return
          }
          restore()
        }
        root.addEventListener('beforeinput', onBeforeInput, true)
        root.addEventListener('input', onInput, true)
        root.addEventListener('compositionend', onCompositionEnd, true)
        root.addEventListener('wheel', onUserIntent, true)
        root.addEventListener('touchmove', onUserIntent, true)
        root.addEventListener('pointerdown', onUserIntent, true)
        root.addEventListener('keydown', onKeyDown, true)
        root.addEventListener('scroll', onScroll, true)
        return () => {
          guard = null
          if (rafId && typeof win.cancelAnimationFrame === 'function') {
            try { win.cancelAnimationFrame(rafId) } catch {}
          }
          rafId = 0
          if (timer && typeof win.clearTimeout === 'function') {
            try { win.clearTimeout(timer) } catch {}
          }
          timer = 0
          try { root.removeEventListener('beforeinput', onBeforeInput, true) } catch {}
          try { root.removeEventListener('input', onInput, true) } catch {}
          try { root.removeEventListener('compositionend', onCompositionEnd, true) } catch {}
          try { root.removeEventListener('wheel', onUserIntent, true) } catch {}
          try { root.removeEventListener('touchmove', onUserIntent, true) } catch {}
          try { root.removeEventListener('pointerdown', onUserIntent, true) } catch {}
          try { root.removeEventListener('keydown', onKeyDown, true) } catch {}
          try { root.removeEventListener('scroll', onScroll, true) } catch {}
        }
      }, [])

      // vertical/columns 变化只做一次轻量测量，不重建 ResizeObserver/MutationObserver。
      React.useLayoutEffect(() => {
        measureRef.current?.()
      }, [vertical, columns, inputHeight])

      React.useLayoutEffect(() => {
        measureRef.current?.()
      }, [focusPane ? focusPane.col + ':' + focusPane.row + ':' + focusPane.phase : ''])

      function beginDrag(e, spec) {
        if (dragCleanupRef.current) return
        const win = typeof window !== 'undefined' ? window : null
        if (!win || !spec) return
        if (typeof spec.getRect !== 'function' && !spec.rect) return
        if (typeof e.button === 'number' && e.button !== 0) return
        if (typeof e.preventDefault === 'function') e.preventDefault()
        if (typeof e.stopPropagation === 'function') e.stopPropagation()
        const target = e.currentTarget
        const pointerId = e.pointerId
        const matchesPointer = (ev) => pointerId === undefined || !!(ev && ev.pointerId === pointerId)
        dssCapturePointer(target, pointerId)
        const isValidRect = (r) => !!r && typeof r === 'object' &&
          [r.left, r.top, r.width, r.height].every(v => typeof v === 'number' && Number.isFinite(v))
        let lastRect = isValidRect(spec.rect) ? spec.rect : null
        const currentRect = () => {
          let next = null
          try {
            if (typeof spec.getRect === 'function') next = spec.getRect()
          } catch {
            next = null
          }
          if (isValidRect(next)) {
            lastRect = next
          } else if (!lastRect && isValidRect(spec.rect)) {
            lastRect = spec.rect
          }
          return lastRect
        }
        const axis = spec.axis === 'y' ? 'y' : 'x'
        const readFraction = (ev) => {
          const liveRect = currentRect()
          if (!liveRect) return null
          const pos = axis === 'x' ? ev.clientX : ev.clientY
          const start = axis === 'x' ? liveRect.left : liveRect.top
          const size = axis === 'x' ? liveRect.width : liveRect.height
          return dssFractionFromPx(pos, start, size)
        }
        let lastFraction = readFraction(e)
        if (lastFraction === null) {
          lastFraction = typeof spec.initialFraction === 'number' ? dssClampFraction(spec.initialFraction) : 0.5
        }
        let finished = false
        let rafId = 0
        let pendingFraction = null
        const flushPreview = () => {
          const fraction = pendingFraction
          pendingFraction = null
          if (fraction === null || !mountedRef.current) return
          setPreview({ kind: spec.kind, index: spec.index, col: spec.col, fraction })
        }
        const schedulePreview = (fraction) => {
          pendingFraction = fraction
          if (rafId) return
          if (typeof win.requestAnimationFrame !== 'function') {
            flushPreview()
            return
          }
          rafId = win.requestAnimationFrame(() => {
            rafId = 0
            flushPreview()
          })
        }
        const cancelPreview = () => {
          if (rafId && typeof win.cancelAnimationFrame === 'function') {
            try { win.cancelAnimationFrame(rafId) } catch {}
          }
          rafId = 0
          pendingFraction = null
        }
        const cleanup = (commit) => {
          if (finished) return
          finished = true
          cancelPreview()
          try { win.removeEventListener('pointermove', onMove) } catch {}
          try { win.removeEventListener('pointerup', onUp) } catch {}
          try { win.removeEventListener('pointercancel', onCancel) } catch {}
          dssReleasePointer(target, pointerId)
          if (dragCleanupRef.current === cancel) dragCleanupRef.current = null
          if (mountedRef.current) {
            setDragging(false)
            setPreview(null)
          }
          if (commit && lastFraction !== null) {
            try { spec.commit(lastFraction) } catch {}
          }
        }
        const cancel = () => cleanup(false)
        const onMove = (ev) => {
          if (!matchesPointer(ev)) return
          const f = readFraction(ev)
          if (f === null) return
          lastFraction = f
          schedulePreview(f)
        }
        const onUp = (ev) => {
          if (!matchesPointer(ev)) return
          const f = readFraction(ev)
          if (f !== null) lastFraction = f
          cleanup(true)
        }
        const onCancel = (ev) => {
          if (!matchesPointer(ev)) return
          cleanup(false)
        }
        dragCleanupRef.current = cancel
        try { win.addEventListener('pointermove', onMove) } catch {}
        try { win.addEventListener('pointerup', onUp) } catch {}
        try { win.addEventListener('pointercancel', onCancel) } catch {}
        if (mountedRef.current) {
          setDragging(true)
          setPreview({ kind: spec.kind, index: spec.index, col: spec.col, fraction: lastFraction })
        }
      }

      const spaceRect = () => {
        const el = spaceRef.current
        if (!el || typeof el.getBoundingClientRect !== 'function') return null
        return spaceRef.current.getBoundingClientRect()
      }

      const onVerticalLineDown = (e, index) => {
        if (verticalAnim) return
        const rect = spaceRect()
        if (!rect || !(rect.width > 0)) return
        const getRect = spaceRect
        beginDrag(e, {
          axis: 'x',
          kind: 'vertical',
          index,
          col: null,
          rect,
          getRect: getRect,
          initialFraction: vertical[index],
          commit: (fraction) => {
            const current = liveRef.current && Array.isArray(liveRef.current.vertical)
              ? liveRef.current.vertical
              : vertical
            const latest = getRect()
            const width = latest && latest.width > 0 ? latest.width : rect.width
            const result = verticalDropAction(current, index, fraction, width)
            if (!result || result.action === 'none') return
            const initialVertical = typeof vertical[index] === 'number' ? vertical[index] : fraction
            if (result.action === 'remove') {
              const target = verticalRebalanceTarget(current, index, fraction, width)
              removeVertical(index, fraction < initialVertical ? 'right' : 'left')
              const from = current.filter((_, i) => i !== index)
              if (Array.isArray(target) && target.length === from.length) startVerticalRebalance(from, target)
            } else if (result.action === 'move') moveVertical(index, result.fraction)
          },
        })
      }

      const onVerticalHandleDown = (e) => {
        if (verticalAnim) return
        const rect = spaceRect()
        if (!rect || !(rect.width > 0)) return
        const getRect = spaceRect
        beginDrag(e, {
          axis: 'x',
          kind: 'new-vertical',
          index: null,
          col: null,
          rect,
          getRect: getRect,
          initialFraction: 0.5,
          commit: (fraction) => {
            const current = liveRef.current && Array.isArray(liveRef.current.vertical)
              ? liveRef.current.vertical
              : vertical
            if (current.length >= MAX_VERTICAL) return
            const latest = getRect()
            const width = latest && latest.width > 0 ? latest.width : rect.width
            if (!canAddVerticalCompressed(current, fraction, width, { maxVertical: MAX_VERTICAL })) return
            const from = [...current, 1]
            const to = [...current.map(v => v * fraction), fraction]
            if (typeof addVertical === 'function') addVertical(fraction)
            startVerticalAnimation(from, to, 'none')
          },
        })
      }

      const onHorizontalLineDown = (e, colIndex, splitIndex) => {
        const colEl = e.currentTarget && e.currentTarget.parentElement ? e.currentTarget.parentElement : null
        const getRect = () => {
          if (!colEl || typeof colEl.getBoundingClientRect !== 'function') return null
          return colEl.getBoundingClientRect()
        }
        const rect = getRect()
        if (!rect || !(rect.height > 0)) return
        const initialCol = columns[colIndex]
        const initialSplits = initialCol && Array.isArray(initialCol.splits) ? initialCol.splits : []
        const initialSplit = typeof initialSplits[splitIndex] === 'number' ? initialSplits[splitIndex] : null
        beginDrag(e, {
          axis: 'y',
          kind: 'horizontal',
          index: splitIndex,
          col: colIndex,
          rect,
          getRect: getRect,
          initialFraction: initialSplit,
          commit: (fraction) => {
            const latest = getRect()
            const height = latest && latest.height > 0 ? latest.height : rect.height
            const liveCol = liveRef.current && Array.isArray(liveRef.current.columns)
              ? liveRef.current.columns[colIndex]
              : null
            const splits = liveCol && Array.isArray(liveCol.splits) ? liveCol.splits : initialSplits
            if (typeof splits[splitIndex] !== 'number') return
            const result = horizontalDropAction(splits, splitIndex, fraction, height)
            if (!result || result.action === 'none') return
            const base = typeof splitIndex === 'number' && typeof splits[splitIndex] === 'number' ? splits[splitIndex] : fraction
            if (result.action === 'remove') removeHorizontal(colIndex, splitIndex, fraction < base ? 1 : 0)
            else if (result.action === 'move') moveHorizontal(colIndex, splitIndex, result.fraction)
          },
        })
      }

      const onHorizontalHandleDown = (e, colIndex) => {
        const colEl = e.currentTarget && e.currentTarget.parentElement ? e.currentTarget.parentElement : null
        const getRect = () => {
          if (!colEl || typeof colEl.getBoundingClientRect !== 'function') return null
          return colEl.getBoundingClientRect()
        }
        const rect = getRect()
        if (!rect || !(rect.height > 0)) return
        beginDrag(e, {
          axis: 'y',
          kind: 'new-horizontal',
          index: null,
          col: colIndex,
          rect,
          getRect: getRect,
          initialFraction: 0.5,
          commit: (fraction) => {
            const col = liveRef.current && liveRef.current.columns
              ? liveRef.current.columns[colIndex]
              : null
            const splits = col && Array.isArray(col.splits) ? col.splits : []
            if (splits.length >= MAX_HORIZONTAL) return
            const latest = getRect()
            const height = latest && latest.height > 0 ? latest.height : rect.height
            if (canAddHorizontal(splits, fraction, height)) addHorizontal(colIndex, fraction)
          },
        })
      }

      const togglePicker = (col, row) => {
        setMenuOpen(false)
        const same = !!(picker && picker.col === col && picker.row === row)
        if (same) {
          closePicker()
          return
        }
        const options = availableSessionOptions(byId, sessionIds, archivedSessionIds)
        const sorted = sortSessionOptions(options, pickerSort, { byId, workspaceItems })
        const rows = pickerRows(sorted, dssLabel(t, 'clearPane'))
        const liveColumns = liveRef.current && Array.isArray(liveRef.current.columns)
          ? liveRef.current.columns
          : columns
        const column = liveColumns[col]
        const sid = column && Array.isArray(column.sessions) ? column.sessions[row] : null
        let found = sid !== null && sid !== undefined
          ? rows.findIndex(item => item.kind === 'session' && item.id === sid)
          : -1
        if (found < 0) found = rows.findIndex(item => item.kind === 'session')
        if (found < 0) found = rows.findIndex(item => item.kind === 'clear')
        closeRename()
        setWsPicker(null)
        setPicker({ col, row })
        setPickerQuery('')
        setPickerActive(found)
      }

      const toggleWorkspacePicker = (col, row) => {
        setMenuOpen(false)
        const same = !!(wsPicker && wsPicker.col === col && wsPicker.row === row)
        if (same) {
          closePicker()
          return
        }
        rememberTrigger()
        closeRename()
        setPicker(null)
        setPickerQuery('')
        setPickerActive(-1)
        setWsPicker({ col, row })
      }

      const openRename = (col, row, sid) => {
        if (!sid) return
        setMenuOpen(false)
        rememberTrigger()
        setPicker(null)
        setWsPicker(null)
        setPickerQuery('')
        setPickerActive(-1)
        const info = byId[sid]
        const current = sessionDisplayTitle(info, workspaceItems, '', '')
        setRenameTarget({ col, row, sid })
        setRenameValue(current)
      }

      const submitRename = () => {
        if (!renameTarget) return
        const target = renameTarget
        const value = renameValue.trim()
        const info = byId[target.sid]
        const current = sessionDisplayTitle(info, workspaceItems, '', '')
        closeRename(true)
        if (!value || value === current) return
        if (typeof renameSession === 'function') {
          try {
            Promise.resolve(renameSession(target.sid, value)).catch(() => {})
          } catch {}
        }
      }

      const renderRenamePopover = (col, row) => {
        const onRenameKeyDown = (event) => {
          if (!event) return
          if (event.isComposing || event.keyCode === 229) return
          if (event.key === 'Enter') {
            if (typeof event.preventDefault === 'function') event.preventDefault()
            submitRename()
          } else if (event.key === 'Escape') {
            if (typeof event.preventDefault === 'function') event.preventDefault()
            closeRename(true)
          }
        }
        return dssEl('div', {
          key: 'rename-popover',
          className: 'dss-picker dss-rename',
          'data-rename': 'true',
          role: 'dialog',
          'aria-label': dssLabel(t, 'renameSession'),
          onKeyDown: onRenameKeyDown,
        }, [
          dssEl('div', { key: 'rename-title', className: 'dss-picker-title' }, dssLabel(t, 'renameSession')),
          dssEl('input', {
            key: 'rename-input',
            type: 'text',
            className: 'dss-rename-input',
            value: renameValue,
            placeholder: dssLabel(t, 'renameSession'),
            'aria-label': dssLabel(t, 'renameSession'),
            onChange: (event) => {
              const value = event && event.target ? event.target.value : ''
              setRenameValue(value)
            },
            onFocus: (event) => {
              try {
                if (event && event.target && typeof event.target.select === 'function') event.target.select()
              } catch {}
            },
          }),
          dssEl('div', { key: 'rename-actions', className: 'dss-rename-actions' }, [
            dssEl('button', {
              key: 'rename-cancel',
              type: 'button',
              className: 'dss-rename-action',
              onClick: () => closeRename(true),
            }, dssLabel(t, 'renameCancel')),
            dssEl('button', {
              key: 'rename-save',
              type: 'button',
              className: 'dss-rename-action',
              'data-primary': 'true',
              onClick: submitRename,
            }, dssLabel(t, 'renameSave')),
          ]),
        ])
      }

      const renderEmptyHint = (col, row) => {
        const template = dssLabel(t, 'emptyPane')
        const parts = template.split(/(\{v\}|\{plus\})/)
        const nodes = []
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i]
          if (part === '{v}') {
            nodes.push(dssEl('button', {
              key: 'hint-v-' + i,
              type: 'button',
              className: 'dss-empty-key',
              title: dssLabel(t, 'chooseSession'),
              'aria-label': dssLabel(t, 'chooseSession'),
              onClick: (event) => {
                if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
                togglePicker(col, row)
              },
            }, dssEl('svg', {
              key: 'v-icon',
              viewBox: '0 0 24 24',
              width: 10,
              height: 10,
              'aria-hidden': 'true',
              focusable: 'false',
            }, dssEl('path', { key: 'chev', d: 'M6 9l6 6 6-6', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }))))
          } else if (part === '{plus}') {
            nodes.push(dssEl('button', {
              key: 'hint-plus-' + i,
              type: 'button',
              className: 'dss-empty-key',
              title: dssLabel(t, 'newSession'),
              'aria-label': dssLabel(t, 'newSession'),
              onClick: (event) => {
                if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
                toggleWorkspacePicker(col, row)
              },
            }, dssEl('svg', {
              key: 'plus-icon',
              viewBox: '0 0 24 24',
              width: 10,
              height: 10,
              'aria-hidden': 'true',
              focusable: 'false',
            }, dssEl('path', { key: 'plus', d: 'M12 5v14M5 12h14', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }))))
          } else if (part) {
            nodes.push(dssEl('span', { key: 'hint-text-' + i }, part))
          }
        }
        return nodes
      }

      const renderPicker = (col, row, sid) => {
        const options = availableSessionOptions(byId, sessionIds, archivedSessionIds)
        const filtered = filterPickerOptions(options, pickerQuery)
        const sorted = sortSessionOptions(filtered, pickerSort, { byId, workspaceItems })
        const rows = pickerRows(sorted, dssLabel(t, 'clearPane'))
        let activeIndex = pickerActive
        if (filtered.length === 0) activeIndex = -1
        else if (!Number.isInteger(activeIndex) || activeIndex < 0 || activeIndex >= rows.length) activeIndex = 0
        const listId = pickerListId(col, row)
        const otherIds = new Set(otherCellSessionIds(columns, col, row))
        const onPickerKeyDown = (event) => {
          if (!event) return
          if (event.isComposing || event.keyCode === 229) return
          const key = event.key
          if (key === 'Tab') {
            closePicker()
            return
          }
          if (filtered.length === 0) return
          if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
            if (typeof event.preventDefault === 'function') event.preventDefault()
            const action = key === 'ArrowDown'
              ? 'next'
              : (key === 'ArrowUp' ? 'prev' : (key === 'Home' ? 'home' : 'end'))
            const next = nextPickerIndex(activeIndex, action, rows.length)
            if (next >= 0) setPickerActive(next)
            return
          }
          if (key === 'Enter') {
            if (event.isComposing) return
            if (typeof event.preventDefault === 'function') event.preventDefault()
            const chosen = activeIndex >= 0 ? rows[activeIndex] : null
            if (!chosen) return
            if (chosen.kind === 'clear') setCellSession(col, row, null)
            else setCellSession(col, row, chosen.id)
            closePicker()
          }
        }
        const listChildren = []
        for (const item of rows) {
          const isActive = activeIndex === item.index
          const isCurrent = item.kind === 'session' && sid !== null && sid !== undefined && item.id === sid
          const isOther = item.kind === 'session' && otherIds.has(item.id)
          const itemChildren = []
          if (isCurrent) {
            itemChildren.push(dssEl('span', { key: 'check', className: 'dss-picker-check', 'aria-hidden': 'true' }, '✓'))
          }
          itemChildren.push(dssEl('span', { key: 'label', className: 'dss-picker-label' }, item.label))
          if (isOther) {
            itemChildren.push(dssEl('span', { key: 'other', className: 'dss-picker-other' }, dssLabel(t, 'inOtherPane')))
          }
          listChildren.push(dssEl('button', {
            key: item.kind === 'session' ? 'pick-' + item.id : 'pick-clear',
            type: 'button',
            role: 'option',
            id: pickerOptionId(col, row, item.index),
            className: 'dss-picker-item',
            'aria-selected': isCurrent ? 'true' : 'false',
            'data-active': isActive ? 'true' : undefined,
            'data-current': isCurrent ? 'true' : undefined,
            'data-in-other': isOther ? 'true' : undefined,
            'data-clear': item.kind === 'clear' ? 'true' : undefined,
            title: item.label,
            onClick: () => {
              if (item.kind === 'clear') setCellSession(col, row, null)
              else setCellSession(col, row, item.id)
              closePicker()
            },
          }, itemChildren))
        }
        const listbox = dssEl('div', {
          key: 'pick-list',
          role: 'listbox',
          id: listId,
          className: 'dss-picker-list',
          'aria-label': dssLabel(t, 'chooseSession'),
        }, listChildren)
        const items = [
          dssEl('div', { key: 'pick-title', className: 'dss-picker-title' }, dssLabel(t, 'chooseSession')),
          dssEl('input', {
            key: 'pick-search',
            type: 'search',
            role: 'combobox',
            className: 'dss-picker-search',
            placeholder: dssLabel(t, 'searchSessions'),
            'aria-label': dssLabel(t, 'searchSessions'),
            'aria-expanded': 'true',
            'aria-controls': listId,
            'aria-activedescendant': activeIndex >= 0 ? pickerOptionId(col, row, activeIndex) : undefined,
            'aria-autocomplete': 'list',
            value: pickerQuery,
            onChange: (event) => {
              const value = event && event.target ? event.target.value : ''
              setPickerQuery(value)
              const nextFiltered = filterPickerOptions(options, value)
              const nextSorted = sortSessionOptions(nextFiltered, pickerSort, { byId, workspaceItems })
              setPickerActive(nextSorted.length > 0 ? 0 : -1)
            },
          }),
          dssEl('label', { key: 'pick-sort', className: 'dss-picker-sort-row' }, [
            dssEl('span', { key: 'sort-label', className: 'dss-picker-sort-label' }, dssLabel(t, 'sortBy')),
            dssEl('select', {
              key: 'sort-select',
              className: 'dss-picker-sort',
              value: pickerSort,
              'aria-label': dssLabel(t, 'sortBy'),
              onChange: (event) => {
                const value = event && event.target ? event.target.value : 'time'
                changePickerSort(value)
              },
            }, [
              dssEl('option', { key: 'sort-time', value: 'time' }, dssLabel(t, 'sortTime')),
              dssEl('option', { key: 'sort-name', value: 'name' }, dssLabel(t, 'sortName')),
              dssEl('option', { key: 'sort-workspace', value: 'workspace' }, dssLabel(t, 'sortWorkspace')),
            ]),
          ]),
        ]
        if (filtered.length === 0) {
          items.push(dssEl('div', { key: 'pick-empty', className: 'dss-picker-empty' }, dssLabel(t, 'noSessions')))
        }
        items.push(listbox)
        return dssEl('div', {
          className: 'dss-picker',
          'data-picker': 'true',
          'aria-label': dssLabel(t, 'chooseSession'),
          onKeyDown: onPickerKeyDown,
        }, items)
      }

      const renderWorkspacePicker = (col, row) => {
        const workspaceOptions = availableWorkspaceOptions(workspaceItems)
        const listChildren = workspaceOptions.map((item, index) => {
          const label = dssLabel(t, 'newSession') + ': ' + item.label
          return dssEl('button', {
            key: 'ws-pick-' + item.id,
            type: 'button',
            role: 'option',
            className: 'dss-picker-item dss-picker-workspace',
            title: label,
            'aria-label': label,
            onClick: () => {
              if (typeof createSessionInWorkspace === 'function') createSessionInWorkspace(col, row, item.id)
              closePicker()
            },
          }, [
            dssEl('span', { key: 'label', className: 'dss-picker-label' }, item.label),
            dssEl('span', { key: 'plus', className: 'dss-picker-plus', 'aria-hidden': 'true' }, '+'),
          ])
        })
        const listbox = dssEl('div', {
          key: 'ws-list',
          role: 'listbox',
          className: 'dss-picker-list',
          'aria-label': dssLabel(t, 'newSession'),
        }, listChildren)
        const children = [
          dssEl('div', { key: 'ws-title', className: 'dss-picker-title' }, dssLabel(t, 'newSession')),
        ]
        if (workspaceOptions.length === 0) {
          children.push(dssEl('div', { key: 'ws-empty', className: 'dss-picker-empty' }, dssLabel(t, 'noWorkspaces')))
        }
        children.push(listbox)
        return dssEl('div', {
          className: 'dss-picker dss-ws-picker',
          'data-workspace-picker': 'true',
          'aria-label': dssLabel(t, 'newSession'),
        }, children)
      }

      const renderPane = (col, row, sid, heightPct) => {
        const isActive = activeCol === col && activeRow === row
        const info = sid ? byId[sid] : null
        const status = sid ? dssStatusOf(statusMap, sid) : undefined
        const pending = !!(status && status.pendingInteraction)
        const running = status && typeof status.running === 'boolean'
          ? status.running
          : !!(info && info.running)
        const done = !!(status && status.completionUnread)
        const statusKind = pending ? 'pending' : (running ? 'running' : (done ? 'done' : null))
        const statusGlyph = statusKind === 'pending'
          ? '!'
          : (statusKind === 'running' ? '●' : (statusKind === 'done' ? '✓' : null))
        const statusLabel = statusKind ? dssLabel(t, statusKind) : null
        const emptyPaneText = dssLabel(t, 'emptyPane').replace(/\{v\}/g, 'V').replace(/\{plus\}/g, '+')
        const title = sid ? sessionDisplayTitle(info, workspaceItems, dssLabel(t, 'newSession'), sid) : emptyPaneText
        const focused = !!(focusPane && focusPane.col === col && focusPane.row === row)
        const focusLabel = dssLabel(t, focused ? 'exitFocus' : 'focusPane')
        const pickerOpen = !!(picker && picker.col === col && picker.row === row)
        const wsPickerOpen = !!(wsPicker && wsPicker.col === col && wsPicker.row === row)
        const hist = paneHistRef.current.get(col + ':' + row) || { back: [], forward: [] }
        const histBlocked = histBlockedRef.current.get(col + ':' + row) || { back: new Set(), forward: new Set() }
        const headerChildren = [
          dssEl('button', {
            key: 'focus-btn',
            type: 'button',
            className: 'dss-picker-btn dss-focus-btn',
            'aria-label': focusLabel,
            title: focusLabel,
            onClick: (event) => {
              if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
              if (focused && focusPane && focusPane.phase !== 'closing') exitFocus()
              else enterFocus(col, row)
            },
          }, dssEl('svg', {
            key: 'focus-icon',
            className: 'dss-picker-icon',
            viewBox: '0 0 24 24',
            width: 13,
            height: 13,
            'aria-hidden': 'true',
            focusable: 'false',
          }, [
            dssEl('path', {
              key: 'focus-corners',
              d: focused ? 'M9 4v5H4M15 20v-5h5M15 4v5h5M9 20v-5H4' : 'M4 9V4h5M20 15v5h-5M20 9V4h-5M4 15v5h5',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 2.2,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            }),
          ])),
          dssEl('button', {
            key: 'picker-btn',
            type: 'button',
            className: 'dss-picker-btn',
            'aria-haspopup': 'listbox',
            'aria-expanded': pickerOpen ? 'true' : 'false',
            'aria-label': dssLabel(t, 'chooseSession'),
            title: dssLabel(t, 'chooseSession'),
            onClick: (event) => {
              pickerTriggerRef.current = event.currentTarget
              togglePicker(col, row)
            },
          }, dssEl('svg', {
            key: 'picker-icon',
            className: 'dss-picker-icon',
            viewBox: '0 0 24 24',
            width: 13,
            height: 13,
            'aria-hidden': 'true',
            focusable: 'false',
          }, [
            dssEl('path', { key: 'chev', d: 'M6 9l6 6 6-6', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
          ])),
          dssEl('button', {
            key: 'picker-add-btn',
            type: 'button',
            className: 'dss-picker-btn dss-picker-add-btn',
            'aria-haspopup': 'listbox',
            'aria-expanded': wsPickerOpen ? 'true' : 'false',
            'aria-label': dssLabel(t, 'newSession'),
            title: dssLabel(t, 'newSession'),
            onClick: () => toggleWorkspacePicker(col, row),
          }, dssEl('svg', {
            key: 'add-icon',
            className: 'dss-picker-icon',
            viewBox: '0 0 24 24',
            width: 13,
            height: 13,
            'aria-hidden': 'true',
            focusable: 'false',
          }, [
            dssEl('path', { key: 'plus', d: 'M12 5v14M5 12h14', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
          ])),
          ...(sid !== null && sid !== undefined && sid !== ''
            ? [dssEl('button', {
              key: 'rename-btn',
              type: 'button',
              className: 'dss-picker-btn dss-rename-btn',
              'aria-haspopup': 'dialog',
              'aria-expanded': renameTarget && renameTarget.col === col && renameTarget.row === row ? 'true' : 'false',
              'aria-label': dssLabel(t, 'renameSession'),
              title: dssLabel(t, 'renameSession'),
              onClick: (event) => {
                if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
                openRename(col, row, sid)
              },
            }, dssEl('svg', {
              key: 'rename-icon',
              className: 'dss-picker-icon',
              viewBox: '0 0 24 24',
              width: 13,
              height: 13,
              'aria-hidden': 'true',
              focusable: 'false',
            }, dssEl('path', {
              key: 'pencil',
              d: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
              fill: 'currentColor',
            })))]
            : []),
          ...(statusKind ? [dssEl('span', {
            key: 'status',
            className: 'dss-status',
            'data-status': statusKind,
            role: 'status',
            'aria-label': statusLabel,
            title: statusLabel,
          },
          dssEl('span', { key: 'icon', className: 'dss-status-icon', 'aria-hidden': 'true' }, statusGlyph),
          dssEl('span', { key: 'label', className: 'dss-status-label' }, statusLabel))] : []),
          dssEl('div', {
            key: 'title',
            className: 'dss-title',
            title,
          }, dssEl('span', { key: 'title', className: 'dss-title-text' }, title)),
          dssEl('div', { key: 'hist-nav', className: 'dss-hist-nav' }, [
            dssEl('button', {
              key: 'hist-back',
              type: 'button',
              className: 'dss-picker-btn dss-hist-btn',
              'aria-label': dssLabel(t, 'histBack'),
              title: dssLabel(t, 'histBack'),
              disabled: !hist.back.some(id => id !== sid && histIsValid(id) && !histBlocked.back.has(id)),
              onClick: (event) => {
                if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
                histGo(col, row, 'back')
              },
            }, dssEl('svg', {
              key: 'hist-back-icon',
              className: 'dss-picker-icon',
              viewBox: '0 0 24 24',
              width: 13,
              height: 13,
              'aria-hidden': 'true',
              focusable: 'false',
            }, dssEl('path', {
              key: 'chev-left',
              d: 'M15 5l-7 7 7 7',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 2.4,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            }))),
            dssEl('button', {
              key: 'hist-forward',
              type: 'button',
              className: 'dss-picker-btn dss-hist-btn',
              'aria-label': dssLabel(t, 'histForward'),
              title: dssLabel(t, 'histForward'),
              disabled: !hist.forward.some(id => id !== sid && histIsValid(id) && !histBlocked.forward.has(id)),
              onClick: (event) => {
                if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
                histGo(col, row, 'forward')
              },
            }, dssEl('svg', {
              key: 'hist-forward-icon',
              className: 'dss-picker-icon',
              viewBox: '0 0 24 24',
              width: 13,
              height: 13,
              'aria-hidden': 'true',
              focusable: 'false',
            }, dssEl('path', {
              key: 'chev-right',
              d: 'M9 5l7 7-7 7',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 2.4,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            }))),
            dssEl('button', {
              key: 'close-pane-btn',
              type: 'button',
              className: 'dss-picker-btn dss-close-btn',
              'aria-label': dssLabel(t, 'closePane'),
              title: dssLabel(t, 'closePane'),
              disabled: singlePane,
              onClick: (event) => {
                if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
                if (typeof closeCell === 'function') closeCell(col, row)
              },
            }, dssEl('svg', {
              key: 'close-pane-icon',
              className: 'dss-picker-icon',
              viewBox: '0 0 24 24',
              width: 13,
              height: 13,
              'aria-hidden': 'true',
              focusable: 'false',
            }, dssEl('path', {
              key: 'x',
              d: 'M6 6l12 12M18 6L6 18',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 2.4,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            }))),
          ]),
        ]
        const isRightTop = col === columnsState.length - 1 && row === 0
        const header = dssEl('div', { key: 'header', className: 'dss-pane-header' + (isRightTop ? ' dss-pane-header-edge' : ''), 'data-status': statusKind || undefined }, headerChildren)
        const pickerNode = pickerOpen ? renderPicker(col, row, sid) : null
        const wsPickerNode = wsPickerOpen ? renderWorkspacePicker(col, row) : null
        const renameOpen = !!(renameTarget && renameTarget.col === col && renameTarget.row === row && renameTarget.sid === sid)
        const renameNode = renameOpen ? renderRenamePopover(col, row) : null
        const haloNode = isActive && !singlePane
          ? dssEl('div', { key: 'halo', className: 'dss-active-halo', 'aria-hidden': 'true' })
          : null
        const bodyChildren = []
        if (sid) {
          const ref = refs.get(sid)
          if (ref) {
            bodyChildren.push(dssEl(MemoPaneConversation, {
              key: 'conv',
              sessionRef: ref,
              SessionProvider,
              renderSlot,
            }))
          } else {
            bodyChildren.push(dssEl('div', { key: 'waiting', className: 'dss-empty' }, dssEl('span', { key: 'hint', className: 'dss-empty-hint' }, renderEmptyHint(col, row))))
          }
        } else {
          bodyChildren.push(dssEl('div', { key: 'empty', className: 'dss-empty' }, dssEl('span', { key: 'hint', className: 'dss-empty-hint' }, renderEmptyHint(col, row))))
        }
        const body = dssEl('div', { key: 'body', className: 'dss-pane-body' }, bodyChildren)
        const focusRect = focused ? fixedRelativeRect(focusPane.rect) : null
        const focusStyle = focused
          ? {
              height: focusRect.height + 'px',
              flex: 'none',
              left: focusRect.left + 'px',
              top: focusRect.top + 'px',
              width: focusRect.width + 'px',
              boxSizing: 'border-box',
              transition: focusPane.phase === 'from' || focusPane.phase === 'steady'
                ? 'none'
                : 'left 280ms cubic-bezier(0.2, 0.8, 0.2, 1), top 280ms cubic-bezier(0.2, 0.8, 0.2, 1), width 280ms cubic-bezier(0.2, 0.8, 0.2, 1), height 280ms cubic-bezier(0.2, 0.8, 0.2, 1)',
              zIndex: 2000,
            }
          : { height: heightPct + '%', flex: 'none', boxSizing: 'border-box' }
        return dssEl('div', {
          key: sid ? 'pane-' + sid : 'pane-empty-' + col + '-' + row,
          className: 'dss-pane',
          'data-flash': flashPane && flashPane.col === col && flashPane.row === row ? 'true' : undefined,
          onAnimationEnd: (event) => {
            if (event && event.animationName && String(event.animationName).includes('dss-pane-flash')) setFlashPane(null)
          },
          'data-active': isActive ? 'true' : undefined,
          'data-focused': focused ? 'true' : undefined,
          'data-col': col,
          'data-row': row,
          style: focusStyle,
          onPointerDownCapture: (event) => {
            activateCell(col, row)
            if (!focused || !focusPane || focusPane.phase === 'closing') return
            try {
              const target = event && event.target
              const el = target && typeof target.closest === 'function' ? target : (target && target.parentElement)
              if (!el || typeof el.closest !== 'function') return
              if (!el.closest('[data-composer-seat]')) return
              if (el.closest('[data-composer-card]')) return
              if (el.closest('button, a, input, textarea, select, [role="button"], [role="link"], [contenteditable="true"], [data-composer-dock], [data-slot="conversation.input.dock"], [data-slot="conversation.composer.dock"]')) return
              exitFocus()
            } catch {}
          },
          onDoubleClick: (event) => {
            if (!event || isFocusDblClickIgnored(event.target)) return
            if (focused) {
              if (focusPane && focusPane.phase !== 'closing') exitFocus()
              return
            }
            let target = event.target
            if (target && typeof target.closest !== 'function') target = target.parentElement
            if (isActive && target && typeof target.closest === 'function' && target.closest('.dss-pane-header')) {
              enterFocus(col, row)
            }
          },
        }, header, pickerNode, wsPickerNode, renameNode, haloNode, body)
      }

      const verticalLayout = verticalAnim && Array.isArray(verticalAnim.value) && verticalAnim.value.length === vertical.length ? verticalAnim.value : vertical
      const widths = columnWidths(verticalLayout)
      const columnNodes = []
      for (let col = 0; col < columns.length; col++) {
        const column = columns[col] || { splits: [], sessions: [null] }
        const sessionsArr = Array.isArray(column.sessions) && column.sessions.length > 0
          ? column.sessions
          : [null]
        const splits = Array.isArray(column.splits) ? column.splits : []
        const heights = cellHeights(splits)
        const paneNodes = []
        for (let row = 0; row < sessionsArr.length; row++) {
          const height = typeof heights[row] === 'number' ? heights[row] : 1
          paneNodes.push(renderPane(col, row, sessionsArr[row] ?? null, height * 100))
          if (focusPane && focusPane.col === col && focusPane.row === row) {
            paneNodes.push(dssEl('div', {
              key: 'focus-placeholder-' + col + '-' + row,
              className: 'dss-pane-placeholder',
              'data-col': col,
              'data-row': row,
              'aria-hidden': 'true',
              style: { height: height * 100 + '%', flex: 'none' },
            }))
          }
        }
        const extra = []
        for (let si = 0; si < splits.length; si++) {
          const dragged = !!(preview && preview.kind === 'horizontal' && preview.col === col && preview.index === si)
          const fraction = dragged ? preview.fraction : splits[si]
          extra.push(dssEl('div', {
            key: 'hline-' + col + '-' + si,
            className: 'dss-hline',
            role: 'separator',
            'aria-orientation': 'horizontal',
            'aria-label': dssLabel(t, 'splitHandle'),
            'data-dragging': dragged ? 'true' : undefined,
            style: { top: (fraction * 100) + '%' },
            onPointerDown: (e) => onHorizontalLineDown(e, col, si),
          }))
        }
        if (preview && preview.kind === 'new-horizontal' && preview.col === col) {
          extra.push(dssEl('div', {
            key: 'hline-preview-' + col,
            className: 'dss-hline',
            'data-preview': 'true',
            style: { top: (preview.fraction * 100) + '%' },
          }))
        }
        if (splits.length < MAX_HORIZONTAL) {
          extra.push(dssEl('div', {
            key: 'hhandle-' + col,
            className: 'dss-hhandle',
            'aria-label': dssLabel(t, 'rowHandle'),
            title: dssLabel(t, 'rowHandle'),
            onPointerDown: (e) => onHorizontalHandleDown(e, col),
          }))
        }
        columnNodes.push(dssEl('div', {
          key: 'col-' + col,
          className: 'dss-column',
          'data-col': col,
          style: { width: ((widths[col] || 0) * 100) + '%' },
        }, paneNodes.concat(extra)))
      }

      const verticalNodes = []
      for (let i = 0; i < vertical.length; i++) {
        const dragged = !!(preview && preview.kind === 'vertical' && preview.index === i)
        const fraction = dragged ? preview.fraction : verticalLayout[i]
        verticalNodes.push(dssEl('div', {
          key: 'vline-' + i,
          className: 'dss-vline',
          role: 'separator',
          'aria-orientation': 'vertical',
          'aria-label': dssLabel(t, 'splitHandle'),
          'data-dragging': dragged ? 'true' : undefined,
          style: { left: (fraction * 100) + '%' },
          onPointerDown: (e) => onVerticalLineDown(e, i),
        }))
      }
      if (preview && preview.kind === 'new-vertical') {
        verticalNodes.push(dssEl('div', {
          key: 'vline-preview',
          className: 'dss-vline',
          'data-preview': 'true',
          style: { left: (preview.fraction * 100) + '%' },
        }))
      }
      if (vertical.length < MAX_VERTICAL) {
        verticalNodes.push(dssEl('div', {
          key: 'vhandle',
          className: 'dss-vhandle',
          'aria-label': dssLabel(t, 'columnHandle'),
          title: dssLabel(t, 'columnHandle'),
          onPointerDown: onVerticalHandleDown,
        }))
      }

      const toolbarChildren = [
        dssEl('button', {
          key: 'split-btn',
          type: 'button',
          className: 'dss-split-button',
          'aria-haspopup': 'menu',
          'aria-expanded': menuOpen ? 'true' : 'false',
          'aria-label': dssLabel(t, 'split'),
          title: dssLabel(t, 'split'),
          onClick: () => {
            closePicker()
            setMenuOpen(open => !open)
          },
        }, dssLabel(t, 'split')),
      ]
      if (menuOpen) {
        toolbarChildren.push(dssEl('div', {
          key: 'split-menu',
          className: 'dss-menu',
          role: 'menu',
          'aria-label': dssLabel(t, 'splitMenu'),
        }, [
          dssEl('button', {
            key: 'close-split',
            type: 'button',
            role: 'menuitem',
            className: 'dss-menu-item',
            onClick: () => {
              setMenuOpen(false)
              closePicker()
              disable()
            },
          }, dssLabel(t, 'closeSplit')),
          dssEl('button', {
            key: 'reset-layout',
            type: 'button',
            role: 'menuitem',
            className: 'dss-menu-item',
            onClick: () => {
              setMenuOpen(false)
              closePicker()
              resetLayout()
            },
          }, dssLabel(t, 'resetLayout')),
          dssEl('div', { key: 'menu-sep', className: 'dss-menu-sep' }),
          dssEl('label', {
            key: 'style-row',
            className: 'dss-menu-row',
          },
          dssEl('span', { key: 'style-label', className: 'dss-menu-label' }, dssLabel(t, 'headerStyle')),
          dssEl('select', {
            key: 'style-select',
            className: 'dss-style-select',
            value: headerStyle,
            'aria-label': dssLabel(t, 'headerStyle'),
            onChange: (event) => {
              const value = event && event.target ? event.target.value : ''
              if (typeof setHeaderStyle === 'function') setHeaderStyle(value)
            },
          }, HEADER_STYLES.map(style => dssEl('option', {
            key: style,
            value: style,
          }, dssLabel(t, DSS_HEADER_STYLE_KEYS[style] || style))))),
          dssEl('div', {
            key: 'focus-alert-row',
            className: 'dss-menu-row dss-focus-alert-row',
          },
          dssEl('span', { key: 'focus-alert-label', className: 'dss-menu-label' }, dssLabel(t, 'focusAlert'))),
          dssEl('label', {
            key: 'halo-row',
            className: 'dss-menu-row dss-halo-row',
          },
          dssEl('span', { key: 'halo-static-label', className: 'dss-menu-label' }, dssLabel(t, 'haloStatic')),
          dssEl('input', {
            key: 'halo-slider',
            type: 'range',
            className: 'dss-height-slider dss-halo-slider',
            min: HALO_LEVEL_MIN,
            max: HALO_LEVEL_MAX,
            step: HALO_LEVEL_STEP,
            value: haloLevel,
            disabled: strongFocus,
            'aria-label': dssLabel(t, 'haloStatic'),
            onChange: (event) => {
              const value = event && event.target ? Number(event.target.value) : NaN
              if (Number.isFinite(value) && typeof setHaloLevel === 'function') setHaloLevel(value)
            },
          }),
          dssEl('input', {
            key: 'dynamic-toggle',
            type: 'checkbox',
            className: 'dss-focus-toggle',
            checked: strongFocus,
            'aria-label': dssLabel(t, 'haloDynamic'),
            onChange: (event) => {
              const checked = !!(event && event.target && event.target.checked)
              if (typeof setStrongFocus === 'function') setStrongFocus(checked)
            },
          }),
          dssEl('span', { key: 'dynamic-label', className: 'dss-menu-label' }, dssLabel(t, 'haloDynamic'))),
          dssEl('label', {
            key: 'height-row',
            className: 'dss-menu-row',
          },
          dssEl('span', { key: 'height-label', className: 'dss-menu-label' }, dssLabel(t, 'inputHeight')),
          dssEl('input', {
            key: 'height-slider',
            type: 'range',
            className: 'dss-height-slider',
            min: INPUT_HEIGHT_MIN,
            max: INPUT_HEIGHT_MAX,
            step: INPUT_HEIGHT_STEP,
            value: inputHeight,
            'aria-label': dssLabel(t, 'inputHeight'),
            onChange: (event) => {
              const value = event && event.target ? Number(event.target.value) : NaN
              if (Number.isFinite(value) && typeof setInputHeight === 'function') setInputHeight(value)
            },
          }),
          dssEl('span', { key: 'height-value', className: 'dss-menu-value' }, inputHeight + 'px')),
        ]))
      }
      const toolbar = dssEl('div', { className: 'dss-toolbar', ref: (node) => { toolbarRef.current = node } }, toolbarChildren)
      const space = dssEl('div', { ref: spaceRef, className: 'dss-space' }, columnNodes.concat(verticalNodes))
      const backdrop = focusPane && focusPane.phase !== 'closing'
        ? dssEl('div', {
            key: 'focus-backdrop',
            className: 'dss-focus-backdrop',
            'data-focus-backdrop': 'true',
            'aria-hidden': 'true',
            onClick: requestExitFocus,
          })
        : null
      const noticeBanner = noticeState
        ? dssEl('div', {
            key: 'notice',
            className: 'dss-notice',
            role: 'alert',
          }, [
            dssEl('span', { key: 'notice-text', className: 'dss-notice-text' }, String(noticeState)),
            dssEl('button', {
              key: 'notice-close',
              type: 'button',
              className: 'dss-notice-close',
              'aria-label': dssLabel(t, 'dismissNotice'),
              onClick: () => {
                if (typeof dismissNotice === 'function') dismissNotice()
              },
            }, '×'),
          ])
        : null

      return dssEl('div', {
        ref: rootRef,
        className: 'dss-root',
        'data-focus-pane': focusPane ? 'true' : undefined,
        'data-focus-float': focusPane && (focusPane.phase === 'to' || focusPane.phase === 'steady') ? 'true' : undefined,
        'data-dragging': dragging ? 'true' : undefined,
        'data-header-style': headerStyle,
        'data-single-pane': singlePane ? 'true' : undefined,
        'data-focus-alert': strongFocus ? 'true' : 'false',
        'aria-label': dssLabel(t, 'title'),
        style: {
          userSelect: dragging ? 'none' : undefined,
          '--dss-composer-h': inputHeight + 'px',
          '--dss-halo-level': (haloLevel / 100) + '',
        },
      }, backdrop, toolbar, space, noticeBanner)
    }

    function SessionSplitRootSafe(props) {
      return dssEl(ErrorBoundary, props, dssEl(SessionSplitRoot, props))
    }


    // session-split 客户端入口：注册 locale、样式、控制器，并按启用状态挂载/注销槽位。
    // 任何异常都 try/catch 并 warn，保持宿主原生界面。

    const inject = ['slots', 'sessions', 'uiWorkspace', 'workspaces', 'locale']
    // 宿主 slots.inject 返回非函数时的占位 disposer：保持 !== null 守卫始终成立，避免重复注册。
    const NOOP_DISPOSE = () => {}
    // 样式节点共享引用计数：只删除本插件创建且最后一个实例释放的节点。
    const styleRefs = new WeakMap()

    function apply(ctx) {
      function warn(message, error) {
        try {
          ctx?.logger?.warn?.(message, error)
        } catch {
          // logger 不可用不影响降级
        }
      }

      try {
        ctx.effect(() => ctx.locale.register('session-split', LOCALES), 'session-split locale')
      } catch (error) {
        warn('session-split: locale registration failed', error)
        return
      }

      try {
        ctx.effect(() => {
          if (typeof document === 'undefined' || !document.head) return undefined
          const existing = typeof document.head.querySelector === 'function'
            ? document.head.querySelector('#dsh-session-split-style')
            : null
          const style = existing || document.createElement('style')
          if (!existing) {
            style.id = 'dsh-session-split-style'
            document.head.appendChild(style)
            styleRefs.set(style, 1)
          } else if (styleRefs.has(style)) {
            styleRefs.set(style, styleRefs.get(style) + 1)
          }
          style.textContent = UI_CSS
          return () => {
            const refs = styleRefs.get(style)
            if (typeof refs !== 'number') return
            if (refs <= 1) {
              styleRefs.delete(style)
              try { style.remove() } catch {}
            } else {
              styleRefs.set(style, refs - 1)
            }
          }
        }, 'session-split styles')
      } catch (error) {
        warn('session-split: style install failed', error)
      }

      let controller = null
      let pendingMount = false
      let mainDisposer = null
      let paneDisposer = null
      let toggleDisposer = null

      function unmountSlots() {
        const disposers = [mainDisposer, paneDisposer]
        mainDisposer = null
        paneDisposer = null
        for (const dispose of disposers) {
          if (typeof dispose !== 'function') continue
          try { dispose() } catch {}
        }
      }

      function unmountToggle() {
        const dispose = toggleDisposer
        toggleDisposer = null
        if (typeof dispose !== 'function') return
        try { dispose() } catch {}
      }

      // 常驻开关：独立于 main/pane 覆盖的挂载与卸载，插件生命周期内一直注册。
      function mountToggle() {
        if (!controller || toggleDisposer !== null) return
        try {
          const dispose = ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
            name: 'conversation.session.header.utilities',
            id: 'session-split-toggle',
            order: 50,
            locale: 'session-split',
            inject: () => ({
              hooks: { split: controller.store },
              enable: controller.actions.enable,
            }),
          }, SplitToggleButton))
          toggleDisposer = typeof dispose === 'function' ? dispose : NOOP_DISPOSE
        } catch (error) {
          warn('session-split: toggle slot registration failed', error)
        }
      }

      function mountSlots() {
        if (!controller) {
          pendingMount = true
          return
        }
        if (mainDisposer !== null || paneDisposer !== null) return
        try {
          const mainDispose = ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: 'conversation',
            priority: -1,
            locale: 'session-split',
            children: { 'session-split.pane': { kind: 'single', scope: 'session' } },
            inject: () => ({
              hooks: { split: controller.store },
              ...controller.actions,
            }),
          }, SessionSplitRootSafe))
          mainDisposer = typeof mainDispose === 'function' ? mainDispose : NOOP_DISPOSE
          const paneDispose = ctx.slots.inject('session-split.pane', () => ctx.slots.register({
            name: 'session-split.pane',
            locale: 'session-split',
          }, SessionSplitPane))
          paneDisposer = typeof paneDispose === 'function' ? paneDispose : NOOP_DISPOSE
        } catch (error) {
          warn('session-split: slot registration failed', error)
          unmountSlots()
        }
      }

      function onSlotChange(enabled) {
        if (enabled) {
          if (controller) mountSlots()
          else pendingMount = true
        } else {
          pendingMount = false
          unmountSlots()
        }
      }

      const storage = {
        getItem(key) {
          try {
            const win = typeof window === 'undefined' ? null : window
            if (!win) return null
            return win.localStorage.getItem(key)
          } catch {
            return null
          }
        },
        setItem(key, value) {
          try {
            const win = typeof window === 'undefined' ? null : window
            if (!win) return
            win.localStorage.setItem(key, value)
          } catch {
            // 存储失败不影响内存状态
          }
        },
      }

      const isNarrow = () => {
        try {
          const win = typeof window === 'undefined' ? null : window
          if (!win) return false
          return win.matchMedia(NARROW_QUERY).matches
        } catch {
          return false
        }
      }

      const tabs = {
        snapshot() {
          try {
            const win = typeof window === 'undefined' ? null : window
            return win?.__dshSessionTabs?.snapshot?.()
          } catch {
            return undefined
          }
        },
        enable(value) {
          try {
            const win = typeof window === 'undefined' ? null : window
            win?.__dshSessionTabs?.enable?.(value)
          } catch {
            // 多标签插件不存在或不可用时无操作
          }
        },
      }

      const deps = {
        storage,
        isNarrow,
        sessions: ctx.sessions,
        uiWorkspace: ctx.uiWorkspace,
        workspaces: ctx.workspaces,
        tabs,
        onSlotChange,
      }

      try {
        ctx.effect(() => {
          const c = createController(deps)
          controller = c
          mountToggle()
          if (pendingMount) {
            pendingMount = false
            mountSlots()
          }
          c.start()
          const flushOnUnload = () => {
            try { c.flushPersist() } catch {}
          }
          const win = typeof window !== 'undefined' ? window : null
          if (win && typeof win.addEventListener === 'function') {
            try {
              win.addEventListener('pagehide', flushOnUnload)
              win.addEventListener('beforeunload', flushOnUnload)
            } catch {}
          }
          return () => {
            if (win && typeof win.removeEventListener === 'function') {
              try {
                win.removeEventListener('pagehide', flushOnUnload)
                win.removeEventListener('beforeunload', flushOnUnload)
              } catch {}
            }
            try { c.dispose() } catch {}
            if (controller === c) controller = null
            unmountToggle()
            unmountSlots()
          }
        }, 'session-split controller')
      } catch (error) {
        controller = null
        warn('session-split: controller install failed', error)
        unmountToggle()
        unmountSlots()
      }
    }

    return { inject, apply }

  },
})
