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
        return { version: STATE_VERSION, enabled: false, vertical: [], columns: [emptyColumn()], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: INPUT_HEIGHT_DEFAULT, headerStyle: HEADER_STYLE_DEFAULT, strongFocus: true, haloLevel: HALO_LEVEL_DEFAULT, starGuideOff: false, ecoMode: true }
      }
      return { version: STATE_VERSION, enabled: true, vertical: [0.5], columns: [emptyColumn(), emptyColumn()], active: { col: 0, row: 0 }, tabsSaved: false, inputHeight: INPUT_HEIGHT_DEFAULT, headerStyle: HEADER_STYLE_DEFAULT, strongFocus: true, haloLevel: HALO_LEVEL_DEFAULT, starGuideOff: false, ecoMode: true }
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
      return { version: STATE_VERSION, enabled, vertical: normVertical, columns: normColumns, active, tabsSaved, inputHeight, headerStyle, strongFocus, haloLevel: rawHaloLevel, starGuideOff: data.starGuideOff === true, ecoMode: data.ecoMode !== false }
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

    // Star 引导卡片：关闭后持久化，不再显示
    function dismissStarGuide(state) {
      if (!state || state.starGuideOff === true) return state
      return { ...state, starGuideOff: true }
    }

    // 窗格 hero/phase 判定：复刻宿主 ConversationMainPanel 的规则——
    // 空白会话（未发首条消息）显示宿主原生新建页（hero）；加载中且摘要未知先 settling；其余 active。
    function paneHeroPhase(session, conversation, summaryBlank) {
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
    function setEcoMode(state, enabled) {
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

    function addVertical(state, fraction) {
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

    function moveVertical(state, index, fraction) {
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
    function setVertical(state, vertical) {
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

    // 新增横线（弹性分配，与新增列严格对称）：控制点在列顶部；拖到 fraction 时新行占顶部 [0, fraction]（高度 fraction），
    // 既有行按原高度比例压缩到下方 [fraction, 1]（× (1 - fraction)）；既有行会话下移保留，active 在本列时 row + 1。
    function addHorizontal(state, colIndex, fraction) {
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

    function moveHorizontal(state, colIndex, splitIndex, fraction) {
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
      return { version: STATE_VERSION, enabled: state.enabled, vertical: [], columns: [{ splits: [], sessions: [id] }], active: { col: 0, row: 0 }, tabsSaved: state.tabsSaved, inputHeight, headerStyle, strongFocus: state.strongFocus !== false, haloLevel: typeof state.haloLevel === 'number' && Number.isFinite(state.haloLevel) ? Math.min(HALO_LEVEL_MAX, Math.max(HALO_LEVEL_MIN, Math.round(state.haloLevel))) : HALO_LEVEL_DEFAULT, starGuideOff: state.starGuideOff === true, ecoMode: state.ecoMode !== false }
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
      const list = Array.isArray(vertical) ? vertical : []
      return [0, ...list, 1]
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
      if (!Array.isArray(vertical) || !Number.isInteger(index) || index < 0 || index >= vertical.length) return { min: 0, max: 0 }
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

    // 新增分割线（列或行）的压缩合法性检查（竖线与横线共用同一策略）：
    // 投影边界 [0, ...positions.map(v => v * fraction), fraction, 1]，每段长度 × sizePx 都 ≥ minPanePx。
    function canAddCompressed(positions, fraction, sizePx, { minPanePx = 120, minFraction = 0.02 } = {}) {
      if (!Array.isArray(positions)) return false
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return false
      if (!Number.isFinite(sizePx) || sizePx <= 0) return false
      const minF = typeof minFraction === 'number' && Number.isFinite(minFraction) && minFraction > 0 && minFraction < 0.5 ? minFraction : 0.02
      if (fraction < minF || fraction > 1 - minF) return false
      const min = typeof minPanePx === 'number' && Number.isFinite(minPanePx) && minPanePx >= 0 ? minPanePx : 120
      const eps = 1e-9
      const b = [0, ...positions.map(v => v * fraction), fraction, 1]
      for (let i = 0; i < b.length - 1; i++) {
        if ((b[i + 1] - b[i]) * sizePx < min - eps) return false
      }
      return true
    }

    // 新增分割线时 fraction 的可行区间（旧段压缩后与末尾新段都 ≥ minPanePx）；区间为空返回 null。
    function compressedAddRange(positions, sizePx, { minPanePx = 120, minFraction = 0.02 } = {}) {
      if (!Array.isArray(positions) || !Number.isFinite(sizePx) || sizePx <= 0) return null
      const minFrac = typeof minFraction === 'number' && Number.isFinite(minFraction) && minFraction > 0 && minFraction < 0.5 ? minFraction : 0.02
      const min = typeof minPanePx === 'number' && Number.isFinite(minPanePx) && minPanePx >= 0 ? minPanePx : 120
      const eps = 1e-9
      const b = [0, ...positions, 1]
      let minF = 0
      for (let i = 0; i < b.length - 1; i++) {
        const seg = b[i + 1] - b[i]
        if (!(seg > 0)) return null
        minF = Math.max(minF, min / (seg * sizePx))
      }
      const maxF = 1 - min / sizePx
      const lo = Math.max(minF, minFrac)
      const hi = Math.min(maxF, 1 - minFrac)
      if (lo > hi + eps || hi <= 0 || lo >= 1) return null
      return { min: lo, max: hi }
    }

    // 能否在 fraction 处新增横线（弹性分配）：新行在顶部 [0, fraction]，既有行压缩到下方 (1 - fraction)；
    // 等价于把既有行整体压缩到 [0, 1-fraction] 后追加新段——与竖线共用 canAddCompressed（翻转方向）。
    function canAddHorizontal(splits, fraction, heightPx, { minPanePx = 80 } = {}) {
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return false
      return canAddCompressed(splits, 1 - fraction, heightPx, { minPanePx })
    }

    // 拖动已有竖线的释放判定：
    // index 越界或 fraction 无效 → none；
    // 距 0/1 或相邻竖线（index-1 / index+1）像素距离 ≤ edgePx → remove；
    // 否则按 verticalMinMax 夹紧；min > max → none；min === max 时允许 move 到唯一合法值。
    function verticalDropAction(vertical, index, fraction, widthPx, { minPanePx = 120, edgePx = 24 } = {}) {
      if (!Array.isArray(vertical) || !Number.isInteger(index) || index < 0 || index >= vertical.length) return { action: 'none' }
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return { action: 'none' }
      if (!Number.isFinite(widthPx) || widthPx <= 0) return { action: 'none' }
      const edge = typeof edgePx === 'number' && Number.isFinite(edgePx) && edgePx >= 0 ? edgePx : 24
      // 距 0/1 或相邻竖线像素距离 ≤ edge 视为拖到边 → remove（等于 edge 也移除，用小于等于）
      if (fraction * widthPx <= edge || (1 - fraction) * widthPx <= edge) return { action: 'remove' }
      if (index - 1 >= 0 && Math.abs(fraction - vertical[index - 1]) * widthPx <= edge) return { action: 'remove' }
      if (index + 1 < vertical.length && Math.abs(fraction - vertical[index + 1]) * widthPx <= edge) return { action: 'remove' }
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


    // 新增列的压缩合法性检查（与横线共用 canAddCompressed）。
    function canAddVerticalCompressed(vertical, fraction, widthPx, { minPanePx = 120, maxVertical = Infinity } = {}) {
      if (!Array.isArray(vertical) || vertical.length >= maxVertical) return false
      return canAddCompressed(vertical, fraction, widthPx, { minPanePx })
    }


    // session-split 控制器：依赖注入式状态容器、会话引用、左栏联动、多标签互斥。
    // 规则来源：docs/specs/2026-12-16-session-split-design.md §4.3/§4.5/§4.6 与 .workflow/task-2-brief.md。
    // 全部状态修改经由 core.mjs 纯函数完成，本文件只负责副作用（存储/引用/宿主会话/互斥/槽位通知）。

    const core = { STORAGE_KEY, NARROW_QUERY, SPLIT_SOURCE, STATE_VERSION, MAX_VERTICAL, MAX_COLUMNS, MAX_HORIZONTAL, MAX_CELLS, INPUT_HEIGHT_MIN, INPUT_HEIGHT_MAX, INPUT_HEIGHT_DEFAULT, INPUT_HEIGHT_STEP, HALO_LEVEL_MIN, HALO_LEVEL_MAX, HALO_LEVEL_DEFAULT, HALO_LEVEL_STEP, HEADER_STYLES, HEADER_STYLE_DEFAULT, MIN_FRACTION, isValidSessionId, isFraction, defaultState, serializeState, parseState, setEnabled, setInputHeight, setHeaderStyle, setStrongFocus, setHaloLevel, dismissStarGuide, paneHeroPhase, setEcoMode, addVertical, moveVertical, setVertical, removeVertical, addHorizontal, moveHorizontal, removeHorizontal, closeCell, setCellSession, activateCell, openSession, ensureCurrentCell, pruneSessions, resetLayout, allCells, cellCount }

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
        starPlugin: 'Star 本插件 ⭐',
        returnToSplit: '返回分屏',
        starGuideTitle: '喜欢 DSH 分屏插件？',
        starGuideBody: '觉得好用的话，欢迎去 GitHub 点个 Star，帮助更多 DSH 用户发现它。',
        starGuideGo: '去 Star',
        starGuideClose: '暂不',
        ecoMode: 'Eco 模式',
        menuHelp: '功能介绍',
        menuHelpClose: '收起介绍',
        tipMenuHelp: '查看各菜单功能的简要介绍',
        tipCloseSplit: '关闭分屏，回到宿主单会话视图；当前布局会保存，再次开启分屏自动恢复',
        tipResetLayout: '清除所有分割线，回到单窗格并保留当前会话',
        tipStarPlugin: '新标签打开 GitHub 仓库，欢迎点 Star 支持',
        tipEcoMode: '开启时释放空闲会话内存；关闭后保留全部、回前台零加载',
        tipHeaderStyle: '切换窗格标题栏样式（条/胶囊/卡片/无/细线）',
        tipHaloStatic: '激活窗格外圈静态光晕强度设定',
        tipHaloDynamic: '开启后光晕以呼吸动画动态闪动',
        tipInputHeight: '拖动调节共用输入框高度（96–420px）',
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
        starPlugin: 'Star this plugin ⭐',
        returnToSplit: 'Back to split',
        starGuideTitle: 'Enjoying DSH Split View?',
        starGuideBody: 'If you find it useful, please give it a Star on GitHub — it helps more DSH users discover it.',
        starGuideGo: 'Go to Star',
        starGuideClose: 'Not now',
        ecoMode: 'Eco mode',
        menuHelp: 'Feature guide',
        menuHelpClose: 'Close guide',
        tipMenuHelp: 'See a short guide for every menu feature',
        tipCloseSplit: 'Close split view; your layout is saved and restored next time you split',
        tipResetLayout: 'Clear all dividers and keep the current session in one pane',
        tipStarPlugin: 'Open the GitHub repo in a new tab — a Star helps!',
        tipEcoMode: 'On: releases idle sessions. Off: keep everything, zero reload on return',
        tipHeaderStyle: 'Switch pane title bar style (bar/pill/card/none/line)',
        tipHaloStatic: 'Static glow strength setting for the active pane',
        tipHaloDynamic: 'When on, the glow pulses in a breathing animation',
        tipInputHeight: 'Drag to adjust the shared composer height (96–420px)',
        splitHandle: 'Drag divider',
        columnHandle: 'Drag to add column',
        rowHandle: 'Drag to add row',
        renderError: 'Rendering failed, falling back',
        inOtherPane: 'In another pane',
      },
    }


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
    function filterPickerOptions(options, query) {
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
      // 两侧栈均封顶（与 paneHistoryNext 一致），避免长期来回导航导致数组无限增长
      const trimTail = (arr) => (arr.length > PANE_HISTORY_LIMIT ? arr.slice(arr.length - PANE_HISTORY_LIMIT) : arr)
      return { back: trimTail(back), forward: trimTail(forward) }
    }


    // session-split 客户端 UI：动态分割布局、拖动分割线/控制点、格头与会话选择器、共用输入框测量。
    // 仅使用 React.createElement（无 JSX）与 --dsw-alias-* 主题 token。

    const dssEl = React.createElement

    // 标题空间不足检测：标题始终显示（超长/缩窄用 CSS 省略号截断，不再整体隐藏）；
    // 空间不足时先让状态胶囊文字让位（data-status-compact）给标题留空间。放在 measure / 标题变化后调用。
    const syncTitleCollapse = (root, cols) => {
      if (!root || typeof root.querySelectorAll !== 'function') return
      try {
        let titles
        if (Array.isArray(cols) && cols.length > 0) {
          // 仅重测变化的列（按 data-col 选择），避免 36 格时全量遍历
          titles = []
          for (const c of cols) {
            if (!Number.isInteger(c) || c < 0) continue
            const colEls = root.querySelectorAll('.dss-column[data-col="' + c + '"]')
            for (const colEl of colEls) {
              for (const t of colEl.querySelectorAll('.dss-title')) titles.push(t)
            }
          }
        } else {
          titles = root.querySelectorAll('.dss-title')
        }
        const items = []
        for (const el of titles) {
          if (!el || typeof el.removeAttribute !== 'function') continue
          const header = el.parentElement
          if (header && typeof header.removeAttribute === 'function') header.removeAttribute('data-status-compact')
          const text = el.querySelector('.dss-title-text')
          if (!text) continue
          const label = header && typeof header.querySelector === 'function' ? header.querySelector('.dss-status-label') : null
          items.push({ header, text, label, overflow: false })
        }
        // 批量读：先触发一次布局，避免逐格 读→写→读 交替产生 36 次强制同步布局
        for (const item of items) {
          const text = item.text
          item.overflow = text.scrollWidth > text.clientWidth + 1
        }
        // 批量写：空间不足时只让状态胶囊文字让位（保留状态色与图标）；
        // 标题永不隐藏——超长/窗格缩窄由 .dss-title-text 的 text-overflow: ellipsis 截断显示
        for (const item of items) {
          if (!item.overflow) continue
          if (item.label) item.header.setAttribute('data-status-compact', 'true')
        }
      } catch {}
    }
    const PICKER_SORT_KEY = 'dsh-session-split.picker-sort'
    // 双击聚焦/恢复时忽略的交互元素与宿主输入区，避免误伤输入选择、按钮与弹层操作。
    // Star 引导：新标签打开 GitHub 仓库页（用户手动点 Star；不做 OAuth 自动打星）
    const GITHUB_STAR_URL = 'https://github.com/lfslang/dsh-session-split'

    // 菜单功能介绍列表（名称键 + 提示键）
    const MENU_HELP_FEATURES = [
      ['closeSplit', 'tipCloseSplit'],
      ['resetLayout', 'tipResetLayout'],
      ['starPlugin', 'tipStarPlugin'],
      ['ecoMode', 'tipEcoMode'],
      ['headerStyle', 'tipHeaderStyle'],
      ['haloStatic', 'tipHaloStatic'],
      ['haloDynamic', 'tipHaloDynamic'],
      ['inputHeight', 'tipInputHeight'],
    ]

    function openStarPage() {
      if (typeof window === 'undefined' || typeof window.open !== 'function') return
      try { window.open(GITHUB_STAR_URL, '_blank', 'noopener,noreferrer') } catch {}
    }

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
    .dss-star-guide {
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 2500;
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 264px;
      padding: 12px 14px;
      border-radius: 10px;
      background: var(--dsw-alias-bg-base, #fff);
      color: var(--dsw-alias-label-primary, #222);
      border: 1px solid var(--dsw-alias-border-primary, rgba(0,0,0,.15));
      box-shadow: 0 8px 24px rgba(0,0,0,.2);
      font-size: 12px;
      line-height: 18px;
      box-sizing: border-box;
    }
    .dss-star-guide-title { font-weight: 600; font-size: 13px; }
    .dss-star-guide-actions { display: flex; gap: 8px; justify-content: flex-end; }
    .dss-star-guide-go {
      border: 0;
      border-radius: 6px;
      padding: 4px 12px;
      cursor: pointer;
      font-size: 12px;
      background: var(--dsw-alias-interactive-bg-active, #f0a020);
      color: var(--dsw-alias-label-on-color, #fff);
    }
    .dss-star-guide-close {
      border: 1px solid var(--dsw-alias-border-primary, rgba(0,0,0,.2));
      border-radius: 6px;
      padding: 4px 10px;
      cursor: pointer;
      font-size: 12px;
      background: transparent;
      color: inherit;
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
    .dss-menu-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 2px 4px 6px;
    }
    .dss-menu-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary, #222); }
    .dss-menu-help-btn {
      flex: none;
      width: 20px;
      height: 20px;
      padding: 0;
      border: 1px solid var(--dsw-alias-border-primary, rgba(0,0,0,.2));
      border-radius: 50%;
      background: transparent;
      color: inherit;
      font-size: 12px;
      line-height: 1;
      cursor: pointer;
    }
    .dss-menu [data-tip] { position: relative; }
    .dss-menu [data-tip]::after {
      content: attr(data-tip);
      position: absolute;
      top: calc(100% + 4px);
      right: 0;
      left: auto;
      z-index: 80;
      width: max-content;
      max-width: 240px;
      padding: 5px 9px;
      border-radius: 6px;
      background: rgba(17, 17, 17, .88);
      color: #fff;
      border: 1px solid rgba(255, 255, 255, .12);
      background: color-mix(in srgb, var(--dsw-alias-label-primary, #222) 90%, transparent);
      color: var(--dsw-alias-bg-base, #fff);
      border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary, #222) 25%, transparent);
      box-shadow: 0 6px 16px rgba(0, 0, 0, .28);
      backdrop-filter: blur(4px);
      font-size: 11px;
      line-height: 16px;
      white-space: normal;
      text-align: left;
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity .12s ease;
    }
    .dss-menu [data-tip]:hover::after,
    .dss-menu [data-tip]:focus-within::after { opacity: 1; visibility: visible; }
    .dss-menu-help-row {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 4px 6px;
    }
    .dss-menu-help-name { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary, #222); }
    .dss-menu-help-desc { font-size: 11px; line-height: 16px; opacity: .75; }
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
    .dss-halo-area { display: flex; align-items: center; gap: 6px; }
    .dss-halo-row { justify-content: space-between; }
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
      user-select: none;
      -webkit-user-select: none;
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
      justify-content: flex-start;
      gap: 6px;
      flex: 1 1 auto;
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
      flex: 0 1 auto;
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
      --dss-hero-card-rim: inset 0 0 0 1px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.7);
      --dss-hero-card-shadow: 0 12px 32px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(15, 23, 42, 0.08);
      --dss-hero-card-focus-rim: inset 0 0 0 1.5px rgba(15, 23, 42, 0.55);
      --dss-float-shadow: 0 22px 48px rgba(15, 23, 42, 0.34), 0 8px 18px rgba(15, 23, 42, 0.22), 0 2px 6px rgba(15, 23, 42, 0.16);
      --dss-frame-line: #ffffff;
      --dss-float-rim: inset 0 0 0 1px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.5);
      overflow: visible;
    }
    body[data-ds-dark-theme] .dss-pane[data-active="true"] {
      --dss-hero-card-rim: inset 0 0 0 1px rgba(255, 255, 255, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.2);
      --dss-hero-card-shadow: 0 12px 32px rgba(0, 0, 0, 0.65), 0 2px 8px rgba(0, 0, 0, 0.5);
      --dss-hero-card-focus-rim: inset 0 0 0 1.5px rgba(255, 255, 255, 0.6), 0 0 0 3px rgba(255, 255, 255, 0.14);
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
    .dss-hero-host { height: 100%; }
    .dss-content-wrap { height: 100%; }
    .dss-content-loading { height: 100%; }
    .dss-native-return {
      position: fixed;
      top: 56px;
      right: 16px;
      z-index: 3000;
      pointer-events: auto;
      height: 28px;
      padding: 0 12px;
      border: 1px solid var(--dsw-alias-border-l3);
      border-radius: 6px;
      background: var(--dsw-alias-bg-base);
      color: var(--dsw-alias-label-primary);
      font-size: 12px;
      font-weight: 600;
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      box-shadow: 0 2px 8px rgba(0, 0, 0, .18);
    }
    .dss-native-return[data-dragging="true"] { cursor: grabbing; }
    .dss-native-return {
      border-color: rgba(255, 212, 0, .9);
      animation: dss-return-glow 2.2s ease-in-out infinite;
    }
    @keyframes dss-return-glow {
      0%, 100% {
        box-shadow: 0 0 0 0 rgba(255, 212, 0, 0.25), 0 2px 8px rgba(0, 0, 0, .18);
        filter: brightness(1);
      }
      50% {
        box-shadow: 0 0 18px 6px rgba(255, 212, 0, 0.85), 0 2px 8px rgba(0, 0, 0, .18);
        filter: brightness(1.08);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .dss-native-return { animation: none; }
    }
    .dss-content-wrap.dss-hero-settle { animation: dss-hero-settle 220ms ease-out; }
    @keyframes dss-hero-settle {
      from { opacity: 0.55; transform: translateY(10px); }
      to { opacity: 1; transform: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      .dss-content-wrap.dss-hero-settle { animation: none; }
    }
    .dss-pane-body {
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }
    .dss-pane-body [data-conversation-content] { height: 100%; }
    .dss-content-suspended { flex: 1 1 auto; min-height: 0; }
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
    /* 新建页（hero）：激活格输入栏改回宿主原生 hero 居中布局；非激活格仍隐藏；底部预留与聚焦内边距取消 */
    .dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"] [data-composer-seat] {
      position: static;
      left: auto;
      width: auto;
      bottom: auto;
      height: auto;
      padding-top: 0;
      padding-bottom: 0;
      justify-content: flex-start;
      overflow-y: visible;
      z-index: auto;
    }
    .dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"] [data-composer-seat] [data-composer-card] {
      min-height: 0;
      box-shadow: var(--dss-hero-card-rim), var(--dss-hero-card-shadow);
    }
    /* 新建页（hero）输入栏突出：深色主题给非纯黑底 + 亮描边（否则黑底黑卡看不见），浅色白卡 + 描边阴影；聚焦再加亮边 */
    body[data-ds-dark-theme] .dss-root .dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"] [data-composer-seat] [data-composer-card] {
      background: #1a1a1f;
    }
    body:not([data-ds-dark-theme]) .dss-root .dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"] [data-composer-seat] [data-composer-card] {
      background: #ffffff;
    }
    .dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"] [data-composer-seat] [data-composer-card]:focus-within {
      box-shadow: var(--dss-hero-card-focus-rim), var(--dss-hero-card-shadow);
    }
    .dss-root:has(.dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"]) .dss-space {
      margin-bottom: 0;
    }
    .dss-pane[data-focused="true"]:has([data-conversation-content][data-content-phase="hero"]) {
      padding-bottom: 0;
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
    .dss-column[data-compact="true"] .dss-title { flex: 0 1 auto; }
    /* 极窄列也不隐藏标题文字：只收起状态胶囊文字，标题用省略号截断保持可见 */
    .dss-column[data-compact="true"] .dss-status-label { display: none; }
    .dss-pane-header[data-status-compact="true"] .dss-status-label { display: none; }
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

    // 后台标签释放阈值：hidden 持续 60s 后只保留“激活格 + running/pending”会话（其余 release 触发历史 teardown）
    const BACKGROUND_RELEASE_MS = 60000

    // 后台释放时保留的格 key 集合（'col:row'）：激活格 + 会话处于 running/pending 的格
    function backgroundKeepList(columns, activeCol, activeRow, statusMap) {
      const keys = []
      const cols = Array.isArray(columns) ? columns : []
      for (let c = 0; c < cols.length; c += 1) {
        const sessions = cols[c] && Array.isArray(cols[c].sessions) ? cols[c].sessions : []
        for (let r = 0; r < sessions.length; r += 1) {
          const sid = sessions[r]
          const active = c === activeCol && r === activeRow
          let busy = false
          if (sid && !active) {
            const st = dssStatusOf(statusMap, sid)
            busy = !!(st && (st.running === true || st.pendingInteraction === true))
          }
          if (active || busy) keys.push(c + ':' + r)
        }
      }
      return keys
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

    // 原生单会话模式的「返回分屏」按钮（shell.overlay 常驻，仅 native.active 时显示）。
    // 位置可拖动：拖动超过阈值才算拖动（不误触发返回），位置持久化到 localStorage 并按视口夹紧；未拖动时默认右上。
    const RETURN_POS_KEY = 'dsh-session-split.native-return-pos'
    const RETURN_DRAG_THRESHOLD = 4

    function readReturnPos() {
      try {
        const win = typeof window !== 'undefined' ? window : null
        const raw = win && win.localStorage ? win.localStorage.getItem(RETURN_POS_KEY) : null
        if (!raw) return null
        const pos = JSON.parse(raw)
        if (!pos || typeof pos !== 'object') return null
        if (typeof pos.x !== 'number' || typeof pos.y !== 'number' || !isFinite(pos.x) || !isFinite(pos.y)) return null
        return { x: pos.x, y: pos.y }
      } catch {
        return null
      }
    }

    function writeReturnPos(pos) {
      try {
        const win = typeof window !== 'undefined' ? window : null
        if (win && win.localStorage) win.localStorage.setItem(RETURN_POS_KEY, JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) }))
      } catch {}
    }

    function clampReturnPos(pos, width, height, viewW, viewH) {
      const maxX = Math.max(0, (viewW || 0) - (width || 0))
      const maxY = Math.max(0, (viewH || 0) - (height || 0))
      return {
        x: Math.min(Math.max(0, pos.x), maxX),
        y: Math.min(Math.max(0, pos.y), maxY),
      }
    }

    function NativeReturnButtonInner(props) {
      const { label, exitNative } = props
      const [pos, setPos] = React.useState(() => readReturnPos())
      const posRef = React.useRef(pos)
      posRef.current = pos
      const btnRef = React.useRef(null)
      const dragRef = React.useRef(null)
      const suppressClickUntilRef = React.useRef(0)

      // 窗口缩放时把已保存位置重新夹紧，避免按钮跑到视口外
      React.useEffect(() => {
        const clampNow = () => {
          const el = btnRef.current
          const cur = posRef.current
          const win = typeof window !== 'undefined' ? window : null
          if (!el || !cur || !win) return
          const rect = el.getBoundingClientRect()
          const next = clampReturnPos(cur, rect.width, rect.height, win.innerWidth || 0, win.innerHeight || 0)
          if (next.x !== cur.x || next.y !== cur.y) {
            setPos(next)
            writeReturnPos(next)
          }
        }
        clampNow()
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', clampNow)
          return () => window.removeEventListener('resize', clampNow)
        }
        return undefined
      }, [])

      const onPointerDown = (event) => {
        if (!event || (typeof event.button === 'number' && event.button !== 0)) return
        const el = event.currentTarget || btnRef.current
        if (!el) return
        suppressClickUntilRef.current = 0
        const rect = el.getBoundingClientRect()
        dragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          moved: false,
        }
        if (typeof el.setPointerCapture === 'function' && event.pointerId !== undefined) {
          try { el.setPointerCapture(event.pointerId) } catch {}
        }
      }

      const onPointerMove = (event) => {
        const drag = dragRef.current
        if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.pointerId)) return
        const dx = event.clientX - drag.startX
        const dy = event.clientY - drag.startY
        if (!drag.moved) {
          if (Math.abs(dx) < RETURN_DRAG_THRESHOLD && Math.abs(dy) < RETURN_DRAG_THRESHOLD) return
          drag.moved = true
          const el = event.currentTarget || btnRef.current
          if (el && typeof el.setAttribute === 'function') el.setAttribute('data-dragging', 'true')
        }
        const win = typeof window !== 'undefined' ? window : null
        const next = clampReturnPos(
          { x: drag.left + dx, y: drag.top + dy },
          drag.width,
          drag.height,
          win ? win.innerWidth || 0 : 0,
          win ? win.innerHeight || 0 : 0,
        )
        setPos(next)
        if (event.cancelable !== false && typeof event.preventDefault === 'function') event.preventDefault()
      }

      const endDrag = (event) => {
        const drag = dragRef.current
        if (!drag || (event && event.pointerId !== undefined && event.pointerId !== drag.pointerId)) return
        dragRef.current = null
        const el = btnRef.current
        if (el && typeof el.removeAttribute === 'function') el.removeAttribute('data-dragging')
        if (el && typeof el.releasePointerCapture === 'function' && drag.pointerId !== undefined) {
          try { el.releasePointerCapture(drag.pointerId) } catch {}
        }
        if (drag.moved) {
          // 抑制拖动结束紧随的 click（含 pointer capture 释放后的合成 click），不误触发返回
          suppressClickUntilRef.current = Date.now() + 400
          if (posRef.current) writeReturnPos(posRef.current)
        }
      }

      const onClick = (event) => {
        if (Date.now() < suppressClickUntilRef.current) {
          suppressClickUntilRef.current = 0
          if (event && typeof event.preventDefault === 'function') event.preventDefault()
          if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
          return
        }
        if (typeof exitNative === 'function') exitNative()
      }

      return dssEl('button', {
        ref: btnRef,
        type: 'button',
        className: 'dss-native-return',
        style: pos ? { left: pos.x + 'px', top: pos.y + 'px', right: 'auto' } : undefined,
        onPointerDown,
        onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onClick,
      }, label)
    }

    function NativeReturnButton(props) {
      const { useNative, exitNative, t } = props || {}
      const active = typeof useNative === 'function' ? useNative(s => !!(s && s.active === true)) : false
      if (!active) return null
      const label = dssLabel(t, 'returnToSplit')
      return dssEl(NativeReturnButtonInner, { label, exitNative })
    }

    // session scope：每个格内渲染宿主 conversation.content（正文 + composer），固定底部布局。
    function SessionSplitPane(props) {
      const { renderFactorySlot, sessionId, useSession, useConversation, useSessions, useSplit } = props || {}
      const ecoMode = typeof useSplit === 'function' ? useSplit(s => s.ecoMode !== false) : true
      // 仅订阅 hero 判定所需字段（稳定字符串/数字），避免会话流式更新时整棵宿主内容随快照重渲染
      const sessionKey = typeof useSession === 'function'
        ? useSession(s => s === undefined || s === null ? ''
          : [s.blank === true ? '1' : '0', s.awaitingFirstTurn === true ? '1' : '0',
            s.running === true ? '1' : '0', s.promptAttempted === true ? '1' : '0',
            s.openState === undefined ? '' : String(s.openState)].join('|'))
        : ''
      const convKeys = typeof useConversation === 'function'
        ? useConversation(c => c === undefined || c === null ? ''
          : String(c.activeTargets && typeof c.activeTargets.size === 'number' ? c.activeTargets.size : 0))
        : ''
      const summaryBlankKey = typeof useSessions === 'function'
        ? useSessions(list => {
            if (!list || !list.byId || sessionId === undefined) return ''
            const row = list.byId[sessionId]
            if (!row) return ''
            return row.blank === true ? '1' : '0'
          })
        : ''
      const parts = sessionKey ? sessionKey.split('|') : null
      const snap = parts && parts.length >= 5
        ? {
            blank: parts[0] === '1',
            awaitingFirstTurn: parts[1] === '1',
            running: parts[2] === '1',
            promptAttempted: parts[3] === '1',
            openState: parts[4] === '' ? undefined : parts[4],
          }
        : undefined
      const conv = convKeys === '' ? undefined : { activeTargets: { size: Number(convKeys) } }
      const summaryBlank = summaryBlankKey === '' ? undefined : summaryBlankKey === '1'
      const hp = paneHeroPhase(snap, conv, summaryBlank)
      const hero = hp.hero
      const phase = hp.phase
      // hero→普通切换的过渡：Eco 开＝瞬时；Eco 关＝220ms 淡入上移
      const prevHeroRef = React.useRef(hero)
      const [settle, setSettle] = React.useState(false)
      React.useEffect(() => {
        const prev = prevHeroRef.current
        prevHeroRef.current = hero
        if (prev && !hero && !ecoMode) {
          setSettle(true)
          const timer = setTimeout(() => setSettle(false), 220)
          return () => clearTimeout(timer)
        }
        return undefined
      }, [hero, ecoMode])
      return dssEl('div', {
        className: 'dss-content-wrap' + (settle ? ' dss-hero-settle' : ''),
        'data-pane-phase': phase,
      }, renderFactorySlot('conversation.content', { variant: hero ? 'main' : 'embedded', phase, hero }))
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
        startNewSession,
        enterNative,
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
        setFocusedCell,
        clearFocusedCell,
        setBackgroundKeep,
        clearBackgroundKeep,
        dismissStarGuide,
        setEcoMode,
        renderSlot,
        renderFactorySlot,
        SessionProvider,
        useSessions,
        useWorkspaces,
        useSessionStatus,
        t,
      } = props

      // 返回分屏/首屏渐进挂载：先画网格与标题栏，下一帧挂激活格会话内容，其余窗格空闲帧再挂（避免整屏卡顿）
      const [hydrated, setHydrated] = React.useState(false)
      const [hydratedAll, setHydratedAll] = React.useState(false)
      React.useEffect(() => {
        let cancelled = false
        const win = typeof window !== 'undefined' ? window : null
        let h1 = null
        let h2 = null
        if (win && typeof win.requestAnimationFrame === 'function') {
          const id = win.requestAnimationFrame(() => { if (!cancelled) setHydrated(true) })
          h1 = () => { try { win.cancelAnimationFrame(id) } catch {} }
        } else {
          const id = setTimeout(() => { if (!cancelled) setHydrated(true) }, 0)
          h1 = () => { try { clearTimeout(id) } catch {} }
        }
        if (win && typeof win.requestIdleCallback === 'function') {
          const id = win.requestIdleCallback(() => { if (!cancelled) setHydratedAll(true) }, { timeout: 120 })
          h2 = () => { try { win.cancelIdleCallback(id) } catch {} }
        } else if (win && typeof win.requestAnimationFrame === 'function') {
          let inner = null
          const id = win.requestAnimationFrame(() => {
            inner = win.requestAnimationFrame(() => { if (!cancelled) setHydratedAll(true) })
          })
          h2 = () => {
            try { win.cancelAnimationFrame(id) } catch {}
            if (inner !== null) { try { win.cancelAnimationFrame(inner) } catch {} }
          }
        } else {
          const id = setTimeout(() => { if (!cancelled) setHydratedAll(true) }, 0)
          h2 = () => { try { clearTimeout(id) } catch {} }
        }
        return () => {
          cancelled = true
          try { h1 && h1() } catch {}
          try { h2 && h2() } catch {}
        }
      }, [])

      const verticalState = useSplit(s => s.vertical)
      const columnsState = useSplit(s => s.columns)
      const activeState = useSplit(s => s.active)
      const refsState = useSplit(s => s.refs)
      const inputHeightState = useSplit(s => s.inputHeight)
      const headerStyleState = useSplit(s => s.headerStyle)
      const starGuideOff = useSplit(s => s.starGuideOff === true)
      const ecoMode = useSplit(s => s.ecoMode !== false)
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
      const flashClearRef = React.useRef(null)
      const titleSyncRafRef = React.useRef(0)
      const histBlockedRef = React.useRef(new Map())
      const pendingTitleColsRef = React.useRef(null)
      const scheduleTitleCollapse = (cols) => {
        const win = typeof window !== 'undefined' ? window : null
        if (Array.isArray(cols)) {
          const cur = pendingTitleColsRef.current
          if (cur !== null) {
            const next = new Set(cur || [])
            for (const c of cols) next.add(c)
            pendingTitleColsRef.current = [...next]
          }
        } else {
          pendingTitleColsRef.current = null
        }
        const flush = () => {
          const only = pendingTitleColsRef.current
          pendingTitleColsRef.current = null
          syncTitleCollapse(rootRef.current, only)
        }
        if (!win || typeof win.requestAnimationFrame !== 'function') {
          flush()
          return
        }
        if (titleSyncRafRef.current) return
        titleSyncRafRef.current = win.requestAnimationFrame(() => {
          titleSyncRafRef.current = 0
          flush()
        })
      }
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
        const prevMap = prevCellMapRef.current
        // 结构变化（新增/删行、删列/合并列）导致会话换格：历史按会话身份跟随迁移，避免按坐标错位
        const prevKeyBySid = new Map()
        for (const [key, sid] of prevMap) if (sid) prevKeyBySid.set(sid, key)
        const nextKeys = new Set(next.keys())
        let migrated = 0
        for (const [key, sid] of next) {
          if (!sid) continue
          const oldKey = prevKeyBySid.get(sid)
          if (oldKey !== undefined && oldKey !== key) {
            const h = paneHistRef.current.get(oldKey)
            if (h) {
              paneHistRef.current.delete(oldKey)
              paneHistRef.current.set(key, h)
              migrated += 1
            }
          }
        }
        for (const key of [...paneHistRef.current.keys()]) {
          if (!nextKeys.has(key)) paneHistRef.current.delete(key)
        }
        let recorded = false
        if (!skipHistRef.current && migrated === 0) {
          for (const [key, sid] of next) {
            const prev = prevMap.get(key)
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
        // 布局变化后此前被“会话在其它窗格”挡住的目标可能已空闲：无条件清空 blocked
        histBlockedRef.current.clear()
        if (recorded || migrated > 0) setHistTick(v => v + 1)
      }, [columnsState])

      // 实测右上角浮动分屏按钮宽度，写入 --dss-split-space，供最右列标题栏动态避让。
      React.useLayoutEffect(() => {
        const node = toolbarRef.current
        if (!node || typeof ResizeObserver !== 'function') return undefined
        const root = rootRef.current
        const apply = () => {
          if (root && typeof root.style.setProperty === 'function') {
            root.style.setProperty('--dss-split-space', node.offsetWidth + 'px')
            scheduleTitleCollapse()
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
        if (flashClearRef.current) clearTimeout(flashClearRef.current)
        setFlashPane(null)
        flashTimerRef.current = setTimeout(() => {
          flashTimerRef.current = null
          setFlashPane({ col, row })
          // 兜底清除：reduced-motion 下 animation:none 不会触发 animationend
          flashClearRef.current = setTimeout(() => {
            flashClearRef.current = null
            setFlashPane(null)
          }, 2600)
        }, 30)
      }
      React.useEffect(() => () => {
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
        if (flashClearRef.current) clearTimeout(flashClearRef.current)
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
      const [menuHelpOpen, setMenuHelpOpen] = React.useState(false)
      React.useEffect(() => { if (!menuOpen) setMenuHelpOpen(false) }, [menuOpen])
      const [picker, setPicker] = React.useState(null)
      const [renameTarget, setRenameTarget] = React.useState(null)
      const [renameValue, setRenameValue] = React.useState('')
      const [focusPane, setFocusPane] = React.useState(null)
      const focusPaneRef = React.useRef(null)
      focusPaneRef.current = focusPane
      const verticalAnimRef = React.useRef(false)
      const horizontalAnimRef = React.useRef(false)
      const activeAnimsRef = React.useRef(null)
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
        const hadPopup = !!(picker || renameTarget)
        setPicker(null)
        closeRename()
        setPickerQuery('')
        setPickerActive(-1)
        if (hadPopup) restorePickerFocus()
      }
      const [dragging, setDragging] = React.useState(false)
      const [backgroundReleased, setBackgroundReleased] = React.useState(false)
      const backgroundReleasedRef = React.useRef(false)
      const bgTimerRef = React.useRef(0)
      const backgroundActionsRef = React.useRef({})
      backgroundActionsRef.current = { setBackgroundKeep, clearBackgroundKeep }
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
          colObj: columns[col],
          origin,
          rect: { ...origin },
          to: focusTargetRect(),
        })
      }
      const exitFocus = () => {
        refreshFixedCB()
        // 先恢复全部会话引用（保留聚焦会话），再开始退出动画渲染其它窗格内容
        if (typeof clearFocusedCell === 'function') {
          try { clearFocusedCell() } catch {}
        }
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
        if (menuOpen || picker || renameTarget) return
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
      const collectAnims = () => {
        if (!activeAnimsRef.current) activeAnimsRef.current = new Set()
        return activeAnimsRef.current
      }
      const trackAnim = (anim) => {
        if (!anim || typeof anim !== 'object') return
        const set = collectAnims()
        set.add(anim)
        try {
          const done = () => { try { set.delete(anim) } catch {} }
          if (anim.finished && typeof anim.finished.then === 'function') anim.finished.then(done, done)
        } catch {}
      }
      const cancelAnims = (list) => {
        for (const a of list || []) {
          try { if (a && typeof a.cancel === 'function') a.cancel() } catch {}
        }
      }
      const canWaapi = () => {
        try {
          const win = typeof window !== 'undefined' ? window : null
          return !!(win && typeof win.requestAnimationFrame === 'function' && typeof Element !== 'undefined' && Element.prototype && typeof Element.prototype.animate === 'function')
        } catch {
          return false
        }
      }
      const ANIM_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
      const startVerticalAnimation = (from, to, commit) => {
        if (!Array.isArray(from) || !Array.isArray(to) || from.length !== to.length) return
        if (!from.every(v => typeof v === 'number' && Number.isFinite(v)) || !to.every(v => typeof v === 'number' && Number.isFinite(v))) return
        const same = from.every((v, i) => Math.abs(v - to[i]) < 0.0001)
        const finishCommit = () => {
          if (commit === 'set' && typeof setVertical === 'function' && to.length > 0) setVertical(to)
          else if (commit === 'move' && typeof moveVertical === 'function' && to.length === 1) moveVertical(0, to[0])
        }
        if (same || reduceMotion() || !canWaapi() || verticalAnimRef.current) {
          finishCommit()
          return
        }
        verticalAnimRef.current = true
        const fromW = columnWidths(from)
        const toW = columnWidths(to)
        const win = window
        const tryRun = (tries) => {
          if (!mountedRef.current) { verticalAnimRef.current = false; return }
          const root = rootRef.current
          const cols = root ? Array.from(root.querySelectorAll('.dss-column')) : []
          const lines = root ? Array.from(root.querySelectorAll('.dss-vline:not([data-preview])')) : []
          if (!root || cols.length !== toW.length || lines.length !== to.length) {
            if (tries < 8) { win.requestAnimationFrame(() => tryRun(tries + 1)); return }
            verticalAnimRef.current = false
            finishCommit()
            return
          }
          const list = []
          let pending = cols.length + lines.length
          let settled = false
          let safety = 0
          const onAllDone = () => {
            if (settled) return
            settled = true
            if (safety) { try { clearTimeout(safety) } catch {} ; safety = 0 }
            if (commit === 'set') {
              if (mountedRef.current) finishCommit()
              // 等 React 提交 setVertical(to) 到 inline style 后再撤掉动画，避免闪回 from
              win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
                cancelAnims(list)
                verticalAnimRef.current = false
              }))
            } else {
              cancelAnims(list)
              verticalAnimRef.current = false
            }
          }
          safety = win.setTimeout(onAllDone, 420)
          const step = (a) => {
            list.push(a)
            trackAnim(a)
            if (a && a.finished && typeof a.finished.then === 'function') {
              a.finished.then(() => { pending -= 1; if (pending <= 0) onAllDone() }, () => { pending -= 1; if (pending <= 0) onAllDone() })
            } else {
              pending -= 1
            }
          }
          for (let i = 0; i < cols.length; i += 1) {
            try {
              step(cols[i].animate([{ width: (fromW[i] * 100) + '%' }, { width: (toW[i] * 100) + '%' }], { duration: 280, easing: ANIM_EASE, fill: 'both' }))
            } catch { pending -= 1 }
          }
          for (let i = 0; i < lines.length; i += 1) {
            try {
              step(lines[i].animate([{ left: (from[i] * 100) + '%' }, { left: (to[i] * 100) + '%' }], { duration: 280, easing: ANIM_EASE, fill: 'both' }))
            } catch { pending -= 1 }
          }
          if (pending <= 0) onAllDone()
        }
        win.requestAnimationFrame(() => tryRun(0))
      }
      const startVerticalRebalance = (from, to) => startVerticalAnimation(from, to, 'set')
      const startHorizontalAnimation = (col, from, to) => {
        if (!Array.isArray(from) || !Array.isArray(to) || from.length !== to.length) return
        if (!from.every(v => typeof v === 'number' && Number.isFinite(v)) || !to.every(v => typeof v === 'number' && Number.isFinite(v))) return
        const same = from.every((v, i) => Math.abs(v - to[i]) < 0.0001)
        if (same || reduceMotion() || !canWaapi() || horizontalAnimRef.current) return
        horizontalAnimRef.current = true
        const fromH = cellHeights(from)
        const toH = cellHeights(to)
        const win = window
        const tryRun = (tries) => {
          if (!mountedRef.current) { horizontalAnimRef.current = false; return }
          const root = rootRef.current
          const colEl = root && typeof root.querySelector === 'function' ? root.querySelector('.dss-column[data-col="' + col + '"]') : null
          const panes = colEl ? Array.from(colEl.querySelectorAll('.dss-pane')) : []
          const hlines = colEl ? Array.from(colEl.querySelectorAll('.dss-hline:not([data-preview])')) : []
          if (!colEl || panes.length !== toH.length || hlines.length !== to.length) {
            if (tries < 8) { win.requestAnimationFrame(() => tryRun(tries + 1)); return }
            horizontalAnimRef.current = false
            return
          }
          const list = []
          let pending = panes.length + hlines.length
          let settled = false
          let safety = 0
          const onAllDone = () => {
            if (settled) return
            settled = true
            if (safety) { try { clearTimeout(safety) } catch {} ; safety = 0 }
            cancelAnims(list)
            horizontalAnimRef.current = false
          }
          safety = win.setTimeout(onAllDone, 420)
          const step = (a) => {
            list.push(a)
            trackAnim(a)
            if (a && a.finished && typeof a.finished.then === 'function') {
              a.finished.then(() => { pending -= 1; if (pending <= 0) onAllDone() }, () => { pending -= 1; if (pending <= 0) onAllDone() })
            } else {
              pending -= 1
            }
          }
          for (let i = 0; i < panes.length; i += 1) {
            try {
              step(panes[i].animate([{ height: (fromH[i] * 100) + '%' }, { height: (toH[i] * 100) + '%' }], { duration: 280, easing: ANIM_EASE, fill: 'both' }))
            } catch { pending -= 1 }
          }
          for (let i = 0; i < hlines.length; i += 1) {
            try {
              step(hlines[i].animate([{ top: (from[i] * 100) + '%' }, { top: (to[i] * 100) + '%' }], { duration: 280, easing: ANIM_EASE, fill: 'both' }))
            } catch { pending -= 1 }
          }
          if (pending <= 0) onAllDone()
        }
        win.requestAnimationFrame(() => tryRun(0))
      }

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
          if (typeof clearFocusedCell === 'function') {
            try { clearFocusedCell() } catch {}
          }
          backgroundReleasedRef.current = false
          const clearBg = backgroundActionsRef.current.clearBackgroundKeep
          if (typeof clearBg === 'function') {
            try { clearBg() } catch {}
          }
          const stop = dragCleanupRef.current
          dragCleanupRef.current = null
          if (typeof stop === 'function') {
            try { stop() } catch {}
          }
          const anims = activeAnimsRef.current
          if (anims) {
            for (const a of anims) { try { a.cancel() } catch {} }
            anims.clear()
          }
          verticalAnimRef.current = false
          horizontalAnimRef.current = false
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
        if (!menuOpen && !picker && !renameTarget) return undefined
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
      }, [menuOpen, picker, renameTarget])

      React.useEffect(() => {
        if (!focusPane || focusPane.phase === 'closing') return undefined
        const win = typeof window !== 'undefined' ? window : null
        if (!win || typeof win.addEventListener !== 'function') return undefined
        const onKeyDown = (event) => {
          if (!event) return
          if (event.isComposing || event.keyCode === 229) return
          if (event.key !== 'Escape') return
          if (menuOpen || picker || renameTarget) return
          if (isHostOverlayOpen()) return
          if (typeof event.preventDefault === 'function') event.preventDefault()
          exitFocus()
        }
        win.addEventListener('keydown', onKeyDown, true)
        return () => {
          try { win.removeEventListener('keydown', onKeyDown, true) } catch {}
        }
      }, [focusPane, menuOpen, picker, renameTarget])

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

      // 聚焦全屏就位且非聚焦内容已卸载（passive effect 在 commit 之后）后，通知 controller 只保留聚焦会话引用，
      // 其余会话 release → DSH 触发本地 scope/历史 teardown，降低渲染进程内存。
      React.useEffect(() => {
        if (!focusPane) return undefined
        if (focusPane.phase !== 'to' && focusPane.phase !== 'steady') return undefined
        if (typeof setFocusedCell === 'function') {
          try { setFocusedCell(focusPane.col, focusPane.row) } catch {}
        }
        return undefined
      }, [focusPane && focusPane.phase, focusPane && focusPane.col, focusPane && focusPane.row])

      // 后台标签释放：hidden 持续 ≥60s 后进入后台释放态（只保留激活格 + running/pending 会话）；
      // 回到前台或卸载时取消计时/恢复全部会话引用与渲染。
      React.useEffect(() => {
        const win = typeof window !== 'undefined' ? window : null
        const doc = typeof document !== 'undefined' ? document : null
        if (!win || !doc || typeof doc.addEventListener !== 'function') return undefined
        const isHidden = () => doc.visibilityState === 'hidden' || doc.hidden === true
        const clearTimer = () => {
          if (bgTimerRef.current) {
            try { win.clearTimeout(bgTimerRef.current) } catch {}
            bgTimerRef.current = 0
          }
        }
        const releaseNow = () => {
          bgTimerRef.current = 0
          if (!mountedRef.current || backgroundReleasedRef.current || !isHidden()) return
          backgroundReleasedRef.current = true
          setBackgroundReleased(true)
        }
        const onVisibility = () => {
          if (isHidden()) {
            if (backgroundReleasedRef.current || bgTimerRef.current) return
            bgTimerRef.current = win.setTimeout(releaseNow, BACKGROUND_RELEASE_MS)
            return
          }
          clearTimer()
          if (!backgroundReleasedRef.current) return
          backgroundReleasedRef.current = false
          const clear = backgroundActionsRef.current.clearBackgroundKeep
          if (typeof clear === 'function') {
            try { clear() } catch {}
          }
          if (mountedRef.current) setBackgroundReleased(false)
        }
        doc.addEventListener('visibilitychange', onVisibility)
        if (isHidden()) onVisibility()
        return () => {
          try { doc.removeEventListener('visibilitychange', onVisibility) } catch {}
          clearTimer()
        }
      }, [])

      // 后台释放态：待非保留窗格内容提交卸载（React commit）后，通知 controller 只保留 keep 集合会话引用
      React.useEffect(() => {
        if (!backgroundReleased || !ecoMode) return undefined
        const keep = backgroundKeepList(columnsState, activeCol, activeRow, statusMap)
        const set = backgroundActionsRef.current.setBackgroundKeep
        if (typeof set === 'function') {
          try { set(keep) } catch {}
        }
        return undefined
      }, [backgroundReleased, ecoMode, columnsState, activeCol, activeRow, statusMap])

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
              const widths = []
              for (const el of colEls) widths.push(el.getBoundingClientRect().width)
              const fp = focusPaneRef.current
              for (let ci = 0; ci < colEls.length; ci += 1) {
                const el = colEls[ci]
                const cw = widths[ci]
                const colIdx = Number(el.getAttribute('data-col'))
                const isFocusCol = !!(fp && fp.phase !== 'closing' && fp.col === colIdx)
                if (!isFocusCol && cw > 0 && cw < 220) el.setAttribute('data-compact', 'true'); else el.removeAttribute('data-compact')
                if (!isFocusCol && cw > 0 && cw < 160) el.setAttribute('data-narrow', 'true'); else el.removeAttribute('data-narrow')
              }
            } catch {}
            // 列宽/compact 更新后再调度标题折叠（rAF 合并；避免逐格同步强制重排）
            scheduleTitleCollapse()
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
        let syncRetryCount = 0
        // 有 MutationObserver 时 composer 挂载/变化由事件触发 probe，轮询只作 4s 兜底；无观察者时保留 150 次上限
        const syncRetryBudget = typeof MutationObserver === 'function' ? 20 : 150
        const scheduleSyncRetry = () => {
          if (disposed || observedComposer || syncRetryTimer) return
          if (typeof win.setTimeout !== 'function') return
          if (syncRetryCount >= syncRetryBudget) return
          syncRetryCount += 1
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
              if (!mutationsTouchComposer(mutations)) {
                if (observedComposer) return
                // composer 尚未观察到：任意子树变化都探一次（事件驱动，替代长轮询）
              }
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
          if (titleSyncRafRef.current && typeof win.cancelAnimationFrame === 'function') {
            try { win.cancelAnimationFrame(titleSyncRafRef.current) } catch {}
          }
          titleSyncRafRef.current = 0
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

      // 会话列表/标题/列/运行状态（状态胶囊占宽）变化后重新判定标题是否超长折叠；
      // 仅有列结构变化时只重测变化的列（按对象身份比较），其余变化重测全部。
      const prevTitleInputsRef = React.useRef(null)
      React.useLayoutEffect(() => {
        const prev = prevTitleInputsRef.current
        let dirty = null
        if (prev && prev.byId === byIdState && prev.statusMap === statusMap && prev.workspaceItems === workspaceItems &&
          Array.isArray(prev.columns) && prev.columns.length === columnsState.length) {
          const changed = []
          for (let c = 0; c < columnsState.length; c += 1) {
            if (prev.columns[c] !== columnsState[c]) changed.push(c)
          }
          if (changed.length > 0) dirty = changed
        }
        prevTitleInputsRef.current = { columns: columnsState, byId: byIdState, statusMap, workspaceItems }
        scheduleTitleCollapse(dirty)
      }, [columnsState, byIdState, statusMap, workspaceItems])

      React.useLayoutEffect(() => {
        measureRef.current?.()
      }, [focusPane ? focusPane.col + ':' + focusPane.row + ':' + focusPane.phase : ''])

      // 聚焦窗格因关闭/删列/插行而失效（列对象变化或索引复用）时退出聚焦；弹层指向失效格时关闭。
      React.useLayoutEffect(() => {
        if (focusPane && focusPane.phase !== 'closing' && focusPane.colObj && columnsState[focusPane.col] !== focusPane.colObj) {
          if (typeof clearFocusedCell === 'function') {
            try { clearFocusedCell() } catch {}
          }
          setFocusPane(null)
        }
        const cellOk = (p) => !!p && !!columnsState[p.col] && Array.isArray(columnsState[p.col].sessions) && p.row >= 0 && p.row < columnsState[p.col].sessions.length
        if (picker && !cellOk(picker)) {
          setPicker(null)
          setPickerQuery('')
          setPickerActive(-1)
        }
        if (renameTarget && (!cellOk(renameTarget) || (columnsState[renameTarget.col].sessions[renameTarget.row] ?? null) !== renameTarget.sid)) {
          setRenameTarget(null)
        }
      }, [columnsState, focusPane, picker, renameTarget])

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
        const normalizeFraction = (f) => {
          if (typeof f !== 'number' || !Number.isFinite(f)) return f
          if (typeof spec.normalizeFraction === 'function') {
            try {
              const n = spec.normalizeFraction(f)
              return typeof n === 'number' && Number.isFinite(n) ? n : f
            } catch {
              return f
            }
          }
          return f
        }
        let lastFraction = normalizeFraction(readFraction(e))
        if (lastFraction === null) {
          lastFraction = normalizeFraction(typeof spec.initialFraction === 'number' ? dssClampFraction(spec.initialFraction) : 0.5)
        }
        let finished = false
        let rafId = 0
        let pendingFraction = null
        let previewEl = null
        let dragLineEl = null
        let dragLineOrig = null
        const rootEl = () => rootRef.current
        const ensurePreviewEl = () => {
          if (previewEl) return previewEl
          const root = rootEl()
          if (!root || !root.ownerDocument) return null
          if (spec.kind !== 'new-vertical' && spec.kind !== 'new-horizontal') return null
          const el = root.ownerDocument.createElement('div')
          el.className = spec.kind === 'new-vertical' ? 'dss-vline' : 'dss-hline'
          el.setAttribute('data-preview', 'true')
          el.setAttribute('aria-hidden', 'true')
          if (spec.kind === 'new-vertical') {
            const space = root.querySelector('.dss-space')
            if (!space) return null
            space.appendChild(el)
          } else {
            const colEl = root.querySelector('.dss-column[data-col="' + spec.col + '"]')
            if (!colEl) return null
            colEl.appendChild(el)
          }
          previewEl = el
          return el
        }
        const applyPreviewDom = (fraction) => {
          if (!mountedRef.current) return
          if (spec.kind === 'new-vertical') {
            const el = ensurePreviewEl()
            if (el) el.style.left = (fraction * 100) + '%'
            return
          }
          if (spec.kind === 'new-horizontal') {
            const el = ensurePreviewEl()
            if (el) el.style.top = (fraction * 100) + '%'
            return
          }
          if (spec.kind === 'vertical' && typeof spec.index === 'number') {
            if (!dragLineEl) {
              const root = rootEl()
              const lines = root ? root.querySelectorAll('.dss-vline:not([data-preview])') : []
              dragLineEl = lines[spec.index] || null
              if (dragLineEl) {
                dragLineOrig = { left: dragLineEl.style.left, attr: dragLineEl.getAttribute('data-dragging') }
                dragLineEl.setAttribute('data-dragging', 'true')
              }
            }
            if (dragLineEl) dragLineEl.style.left = (fraction * 100) + '%'
            return
          }
          if (spec.kind === 'horizontal' && typeof spec.index === 'number') {
            if (!dragLineEl) {
              const root = rootEl()
              const colEl = root ? root.querySelector('.dss-column[data-col="' + spec.col + '"]') : null
              const lines = colEl ? colEl.querySelectorAll('.dss-hline:not([data-preview])') : []
              dragLineEl = lines[spec.index] || null
              if (dragLineEl) {
                dragLineOrig = { top: dragLineEl.style.top, attr: dragLineEl.getAttribute('data-dragging') }
                dragLineEl.setAttribute('data-dragging', 'true')
              }
            }
            if (dragLineEl) dragLineEl.style.top = (fraction * 100) + '%'
          }
        }
        const cleanupPreviewDom = () => {
          if (previewEl) {
            try { previewEl.remove() } catch {}
            previewEl = null
          }
          if (dragLineEl) {
            try {
              if (dragLineOrig && typeof dragLineOrig.left === 'string' && dragLineOrig.left !== '') dragLineEl.style.left = dragLineOrig.left
              if (dragLineOrig && typeof dragLineOrig.top === 'string' && dragLineOrig.top !== '') dragLineEl.style.top = dragLineOrig.top
              dragLineEl.removeAttribute('data-dragging')
            } catch {}
            dragLineEl = null
            dragLineOrig = null
          }
        }
        const flushPreview = () => {
          const fraction = pendingFraction
          pendingFraction = null
          if (fraction === null || !mountedRef.current) return
          applyPreviewDom(fraction)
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
          cleanupPreviewDom()
          if (mountedRef.current) {
            setDragging(false)
          }
          if (commit && lastFraction !== null) {
            try { spec.commit(lastFraction) } catch {}
          }
        }
        const cancel = () => cleanup(false)
        const onMove = (ev) => {
          if (!matchesPointer(ev)) return
          const f = normalizeFraction(readFraction(ev))
          if (f === null) return
          lastFraction = f
          schedulePreview(f)
        }
        const onUp = (ev) => {
          if (!matchesPointer(ev)) return
          const f = normalizeFraction(readFraction(ev))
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
          // 预览线/拖动线位置由 DOM 直接写入（rAF 合并），避免每帧 setState 重渲染整棵分屏树
          schedulePreview(lastFraction)
        }
      }

      const spaceRect = () => {
        const el = spaceRef.current
        if (!el || typeof el.getBoundingClientRect !== 'function') return null
        return spaceRef.current.getBoundingClientRect()
      }

      const onVerticalLineDown = (e, index) => {
        if (verticalAnimRef.current) return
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
        if (verticalAnimRef.current) return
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
          normalizeFraction: (f) => {
            const live = liveRef.current
            const current = live && Array.isArray(live.vertical) ? live.vertical : vertical
            const range = compressedAddRange(current, rect.width, { minPanePx: 120 })
            if (!range) return f
            return Math.min(range.max, Math.max(range.min, f))
          },
          commit: (fraction) => {
            const current = liveRef.current && Array.isArray(liveRef.current.vertical)
              ? liveRef.current.vertical
              : vertical
            if (current.length >= MAX_VERTICAL) return
            const latest = getRect()
            const width = latest && latest.width > 0 ? latest.width : rect.width
            const range = compressedAddRange(current, width, { minPanePx: 120 })
            if (!range) return
            const f = Math.min(range.max, Math.max(range.min, fraction))
            if (!canAddVerticalCompressed(current, f, width, { maxVertical: MAX_VERTICAL })) return
            const from = [...current, 1]
            const to = [...current.map(v => v * f), f]
            if (typeof addVertical === 'function') addVertical(f)
            startVerticalAnimation(from, to, 'none')
          },
        })
      }

      const onHorizontalLineDown = (e, colIndex, splitIndex) => {
        if (horizontalAnimRef.current) return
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
        if (horizontalAnimRef.current) return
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
          normalizeFraction: (f) => {
            const live = liveRef.current
            const liveCol = live && Array.isArray(live.columns) ? live.columns[colIndex] : null
            const splits = liveCol && Array.isArray(liveCol.splits) ? liveCol.splits : []
            const range = compressedAddRange(splits, rect.height, { minPanePx: 80 })
            if (!range) return f
            const fMin = 1 - range.max
            const fMax = 1 - range.min
            return Math.min(fMax, Math.max(fMin, f))
          },
          commit: (fraction) => {
            const col = liveRef.current && liveRef.current.columns
              ? liveRef.current.columns[colIndex]
              : null
            const splits = col && Array.isArray(col.splits) ? col.splits : []
            if (splits.length >= MAX_HORIZONTAL) return
            const latest = getRect()
            const height = latest && latest.height > 0 ? latest.height : rect.height
            const range = compressedAddRange(splits, height, { minPanePx: 80 })
            if (!range) return
            // 新行在顶部：f 为新行高度比例；既有行压缩到下方 (1 - f)，即 p = 1 - f 落在 range 内
            const fMin = 1 - range.max
            const fMax = 1 - range.min
            const f = Math.min(fMax, Math.max(fMin, fraction))
            if (!canAddHorizontal(splits, f, height)) return
            const from = [0, ...splits]
            const to = [f, ...splits.map(s => f + s * (1 - f))]
            if (typeof addHorizontal === 'function') addHorizontal(colIndex, f)
            startHorizontalAnimation(colIndex, from, to)
          },
        })
      }

      const togglePicker = (col, row, trigger) => {
        if (trigger && typeof trigger === 'object') pickerTriggerRef.current = trigger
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
        setPicker({ col, row })
        setPickerQuery('')
        setPickerActive(found)
      }

      const openRename = (col, row, sid) => {
        if (!sid) return
        setMenuOpen(false)
        rememberTrigger()
        setPicker(null)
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
            const tgtTag = event.target && typeof event.target.tagName === 'string' ? event.target.tagName.toLowerCase() : ''
            if (tgtTag && tgtTag !== 'input' && tgtTag !== 'textarea') return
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
                togglePicker(col, row, event && event.currentTarget)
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
                if (typeof startNewSession === 'function') startNewSession()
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
          const tgtTag = event.target && typeof event.target.tagName === 'string' ? event.target.tagName.toLowerCase() : ''
          if (tgtTag === 'select' || tgtTag === 'option') return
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
        const title = sid ? sessionDisplayTitle(info, workspaceItems, dssLabel(t, 'newSession'), sid) : dssLabel(t, 'newSession')
        const focused = !!(focusPane && focusPane.col === col && focusPane.row === row)
        // 聚焦全屏就位（to/steady）后，非聚焦窗格内容卸载：不再渲染其会话/历史，配合 controller 释放引用；
        // 后台标签释放（hidden ≥60s）时，非激活且非 running/pending 的窗格内容同样卸载
        const hidePaneContent = ecoMode && (!!(focusPane && (focusPane.phase === 'to' || focusPane.phase === 'steady') && !focused) ||
          !!(backgroundReleased && !isActive && !(pending || running)))
        const focusLabel = dssLabel(t, focused ? 'exitFocus' : 'focusPane')
        const pickerOpen = !!(picker && picker.col === col && picker.row === row)
        const hist = paneHistRef.current.get(col + ':' + row) || { back: [], forward: [] }
        const histBlocked = histBlockedRef.current.get(col + ':' + row) || { back: new Set(), forward: new Set() }
        const headerChildren = [
          ...(sid ? [dssEl('button', {
            key: 'focus-btn',
            type: 'button',
            className: 'dss-picker-btn dss-focus-btn',
            'aria-label': focusLabel,
            title: focusLabel,
            onClick: (event) => {
              if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
              if (!sid) return
              if (typeof activateCell === 'function') activateCell(col, row)
              if (typeof enterNative === 'function') enterNative('focus', sid)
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
          ]))] : []),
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
          ...(sid ? [dssEl('button', {
            key: 'picker-add-btn',
            type: 'button',
            className: 'dss-picker-btn dss-picker-add-btn',
            'aria-label': dssLabel(t, 'newSession'),
            title: dssLabel(t, 'newSession'),
            onClick: (event) => {
              if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
              if (typeof startNewSession === 'function') startNewSession()
            },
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
          ]))] : []),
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
          }, [
            dssEl('span', { key: 'title', className: 'dss-title-text' }, title),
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
          ]),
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
                setPicker(null)
                setPickerQuery('')
                setPickerActive(-1)
                setRenameTarget(null)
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
        const renameOpen = !!(renameTarget && renameTarget.col === col && renameTarget.row === row && renameTarget.sid === sid)
        const renameNode = renameOpen ? renderRenamePopover(col, row) : null
        const haloNode = isActive && !singlePane
          ? dssEl('div', { key: 'halo', className: 'dss-active-halo', 'aria-hidden': 'true' })
          : null
        const ref = sid ? refs.get(sid) : undefined
        const bodyChildren = []
        if (hidePaneContent) {
          bodyChildren.push(dssEl('div', { key: 'suspended', className: 'dss-content-suspended', 'aria-hidden': 'true' }))
        } else if (sid) {
          if (ref) {
            const canMount = hydrated && (isActive || hydratedAll)
            if (canMount) {
              bodyChildren.push(dssEl(MemoPaneConversation, {
                key: 'conv',
                sessionRef: ref,
                SessionProvider,
                renderSlot,
              }))
            } else {
              bodyChildren.push(dssEl('div', { key: 'pending', className: 'dss-content-suspended dss-content-loading', 'aria-hidden': 'true' }))
            }
          } else {
            bodyChildren.push(dssEl('div', { key: 'waiting', className: 'dss-empty' }, dssEl('span', { key: 'hint', className: 'dss-empty-hint' }, renderEmptyHint(col, row))))
          }
        } else {
          // 空窗格 = 宿主原生「无会话新建页」（真正无会话上下文：SessionProvider 的 empty 分支）
          bodyChildren.push(dssEl('div', { key: 'empty', className: 'dss-hero-host' }, dssEl(SessionProvider, {
            key: 'hero-empty-prov',
            session: undefined,
            empty: () => renderFactorySlot('conversation.content', { variant: 'main', phase: 'hero', hero: true }),
          })))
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
            if (event && event.animationName && String(event.animationName).includes('dss-pane-flash')) {
              if (flashClearRef.current) {
                clearTimeout(flashClearRef.current)
                flashClearRef.current = null
              }
              setFlashPane(null)
            }
          },
          'data-active': isActive ? 'true' : undefined,
          'data-focused': focused ? 'true' : undefined,
          'data-col': col,
          'data-row': row,
          style: focusStyle,
          onPointerDownCapture: (event) => {
            let clickedClose = false
            try {
              const tgt = event && event.target
              const tEl = tgt && typeof tgt.closest === 'function' ? tgt : (tgt && tgt.parentElement)
              clickedClose = !!(tEl && typeof tEl.closest === 'function' && tEl.closest('.dss-close-btn'))
            } catch {}
            if (clickedClose) return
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
            let target = event.target
            if (target && typeof target.closest !== 'function') target = target.parentElement
            const inHeader = !!(target && typeof target.closest === 'function' && target.closest('.dss-pane-header'))
            // 标题栏双击只用于聚焦切换，不触发浏览器默认的选字
            if (inHeader && typeof event.preventDefault === 'function') event.preventDefault()
            if (isActive && inHeader && sid && typeof enterNative === 'function') enterNative('focus', sid)
          },
        }, header, pickerNode, renameNode, haloNode, body)
      }

      const widths = columnWidths(vertical)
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
          extra.push(dssEl('div', {
            key: 'hline-' + col + '-' + si,
            className: 'dss-hline',
            role: 'separator',
            'aria-orientation': 'horizontal',
            'aria-label': dssLabel(t, 'splitHandle'),
            style: { top: (splits[si] * 100) + '%' },
            onPointerDown: (e) => onHorizontalLineDown(e, col, si),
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
        verticalNodes.push(dssEl('div', {
          key: 'vline-' + i,
          className: 'dss-vline',
          role: 'separator',
          'aria-orientation': 'vertical',
          'aria-label': dssLabel(t, 'splitHandle'),
          style: { left: (vertical[i] * 100) + '%' },
          onPointerDown: (e) => onVerticalLineDown(e, i),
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
      const menuItems = [
          dssEl('button', {
            key: 'close-split',
            type: 'button',
            role: 'menuitem',
            className: 'dss-menu-item',
            'data-tip': dssLabel(t, 'tipCloseSplit'),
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
            'data-tip': dssLabel(t, 'tipResetLayout'),
            onClick: () => {
              setMenuOpen(false)
              closePicker()
              resetLayout()
            },
          }, dssLabel(t, 'resetLayout')),
          dssEl('button', {
            key: 'star-plugin',
            type: 'button',
            role: 'menuitem',
            className: 'dss-menu-item',
            'data-tip': dssLabel(t, 'tipStarPlugin'),
            onClick: () => {
              setMenuOpen(false)
              closePicker()
              openStarPage()
            },
          }, dssLabel(t, 'starPlugin')),
          dssEl('div', { key: 'menu-sep', className: 'dss-menu-sep' }),
          dssEl('label', {
            key: 'style-row',
            className: 'dss-menu-row',
            'data-tip': dssLabel(t, 'tipHeaderStyle'),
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
            key: 'eco-row',
            className: 'dss-menu-row dss-eco-row',
            'data-tip': dssLabel(t, 'tipEcoMode'),
          },
          dssEl('span', { key: 'eco-label', className: 'dss-menu-label' }, dssLabel(t, 'ecoMode')),
          dssEl('input', {
            key: 'eco-toggle',
            type: 'checkbox',
            className: 'dss-focus-toggle',
            checked: ecoMode,
            'aria-label': dssLabel(t, 'ecoMode'),
            onChange: (event) => {
              const checked = !!(event && event.target && event.target.checked)
              if (typeof setEcoMode === 'function') setEcoMode(checked)
            },
          })),
          dssEl('div', {
            key: 'focus-alert-row',
            className: 'dss-menu-row dss-focus-alert-row',
          },
          dssEl('span', { key: 'focus-alert-label', className: 'dss-menu-label' }, dssLabel(t, 'focusAlert'))),
          dssEl('div', {
            key: 'halo-row',
            className: 'dss-menu-row dss-halo-row',
          },
          dssEl('div', { key: 'halo-static-area', className: 'dss-halo-area', 'data-tip': dssLabel(t, 'tipHaloStatic') }, [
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
          ]),
          dssEl('div', { key: 'halo-dynamic-area', className: 'dss-halo-area', 'data-tip': dssLabel(t, 'tipHaloDynamic') }, [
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
            dssEl('span', { key: 'dynamic-label', className: 'dss-menu-label' }, dssLabel(t, 'haloDynamic')),
          ])),
          dssEl('label', {
            key: 'height-row',
            'data-tip': dssLabel(t, 'tipInputHeight'),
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
      ]
      const menuHead = dssEl('div', { key: 'menu-head', className: 'dss-menu-head' }, [
        dssEl('span', { key: 'menu-title', className: 'dss-menu-title' }, menuHelpOpen ? dssLabel(t, 'menuHelp') : dssLabel(t, 'splitMenu')),
        dssEl('button', {
          key: 'menu-help-btn',
          type: 'button',
          className: 'dss-menu-help-btn',
          'aria-label': dssLabel(t, menuHelpOpen ? 'menuHelpClose' : 'menuHelp'),
          title: dssLabel(t, 'menuHelp'),
          'data-tip': dssLabel(t, 'tipMenuHelp'),
          onClick: () => setMenuHelpOpen(open => !open),
        }, menuHelpOpen ? '×' : '?'),
      ])
      const menuHelpList = MENU_HELP_FEATURES.map(([nameKey, tipKey]) => dssEl('div', {
        key: 'help-' + nameKey,
        className: 'dss-menu-help-row',
      }, [
        dssEl('span', { key: 'hn', className: 'dss-menu-help-name' }, dssLabel(t, nameKey)),
        dssEl('span', { key: 'hd', className: 'dss-menu-help-desc' }, dssLabel(t, tipKey)),
      ]))
      if (menuOpen) {
        toolbarChildren.push(dssEl('div', {
          key: 'split-menu',
          className: 'dss-menu',
          role: 'menu',
          'aria-label': dssLabel(t, 'splitMenu'),
        }, [menuHead, ...(menuHelpOpen ? menuHelpList : menuItems)]))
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
      const starGuideCard = !starGuideOff
        ? dssEl('div', {
            key: 'star-guide',
            className: 'dss-star-guide',
            role: 'region',
            'aria-label': dssLabel(t, 'starGuideTitle'),
          }, [
            dssEl('div', { key: 'sg-title', className: 'dss-star-guide-title' }, dssLabel(t, 'starGuideTitle')),
            dssEl('div', { key: 'sg-body' }, dssLabel(t, 'starGuideBody')),
            dssEl('div', { key: 'sg-actions', className: 'dss-star-guide-actions' }, [
              dssEl('button', {
                key: 'sg-close',
                type: 'button',
                className: 'dss-star-guide-close',
                onClick: () => {
                  if (typeof dismissStarGuide === 'function') dismissStarGuide()
                },
              }, dssLabel(t, 'starGuideClose')),
              dssEl('button', {
                key: 'sg-go',
                type: 'button',
                className: 'dss-star-guide-go',
                onClick: () => {
                  if (typeof dismissStarGuide === 'function') dismissStarGuide()
                  openStarPage()
                },
              }, dssLabel(t, 'starGuideGo')),
            ]),
          ])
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
      }, backdrop, toolbar, space, starGuideCard, noticeBanner)
    }

    function SessionSplitRootSafe(props) {
      return dssEl(ErrorBoundary, props, dssEl(SessionSplitRoot, props))
    }


    // session-split 客户端入口：注册 locale、样式、控制器，并按启用状态挂载/注销槽位。
    // 任何异常都 try/catch 并 warn，保持宿主原生界面。

    const inject = ['slots', 'sessions', 'uiWorkspace', 'workspaces', 'locale']
    // 宿主 slots.inject 返回非函数时的占位 disposer：保持 !== null 守卫始终成立，避免重复注册。
    const NOOP_DISPOSE = () => {}
    // 样式节点共享引用计数存于节点自身（跨 HMR/模块实例共享，避免旧实例清理删掉新实例样式）。
    const STYLE_REF_KEY = '__dshSessionSplitStyleRefs'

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
          }
          const prevRefs = typeof style[STYLE_REF_KEY] === 'number' && style[STYLE_REF_KEY] > 0 ? style[STYLE_REF_KEY] : 0
          style[STYLE_REF_KEY] = prevRefs + 1
          style.textContent = UI_CSS
          let released = false
          return () => {
            if (released) return
            released = true
            const refs = typeof style[STYLE_REF_KEY] === 'number' ? style[STYLE_REF_KEY] : 0
            if (refs <= 1) {
              style[STYLE_REF_KEY] = 0
              try { style.remove() } catch {}
            } else {
              style[STYLE_REF_KEY] = refs - 1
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
      let nativeReturnDisposer = null
      let offNative = null
      let offStore = null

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
            inject: () => ({ hooks: { split: controller.store } }),
          }, SessionSplitPane))
          paneDisposer = typeof paneDispose === 'function' ? paneDispose : NOOP_DISPOSE
        } catch (error) {
          warn('session-split: slot registration failed', error)
          unmountSlots()
        }
      }

      // 分屏主槽位是否挂载：enabled 且非原生单会话模式（方案 C：聚焦/单窗格时临时卸载，显示宿主原生界面）
      function syncMounts() {
        if (!controller) return
        const enabled = controller.store.getSnapshot().enabled === true
        const nativeActive = controller.native.getSnapshot().active === true
        if (enabled && !nativeActive) mountSlots()
        else unmountSlots()
      }

      function onSlotChange(enabled) {
        if (!enabled) {
          pendingMount = false
          unmountSlots()
          return
        }
        if (!controller) {
          pendingMount = true
          return
        }
        syncMounts()
      }

      // 原生单会话模式的「返回分屏」浮层按钮（shell.overlay，常驻注册，仅 native.active 时显示）
      function unmountNativeReturn() {
        const dispose = nativeReturnDisposer
        nativeReturnDisposer = null
        if (typeof dispose !== 'function') return
        try { dispose() } catch {}
      }

      function mountNativeReturn() {
        if (!controller || nativeReturnDisposer !== null) return
        try {
          const dispose = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
            name: 'shell.overlay',
            id: 'session-split-native-return',
            locale: 'session-split',
            inject: () => ({
              hooks: { split: controller.store, native: controller.native },
              exitNative: controller.actions.exitNative,
            }),
          }, NativeReturnButton))
          nativeReturnDisposer = typeof dispose === 'function' ? dispose : NOOP_DISPOSE
        } catch (error) {
          warn('session-split: native-return slot registration failed', error)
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
          mountNativeReturn()
          if (pendingMount) {
            pendingMount = false
            mountSlots()
          }
          offStore = c.store.subscribe(() => { try { syncMounts() } catch {} })
          offNative = c.native.subscribe(() => { try { syncMounts() } catch {} })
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
            try { if (typeof offStore === 'function') offStore() } catch {}
            offStore = null
            try { if (typeof offNative === 'function') offNative() } catch {}
            offNative = null
            try { c.dispose() } catch {}
            if (controller === c) controller = null
            unmountNativeReturn()
            unmountToggle()
            unmountSlots()
          }
        }, 'session-split controller')
      } catch (error) {
        try { controller?.dispose?.() } catch {}
        controller = null
        warn('session-split: controller install failed', error)
        unmountNativeReturn()
        unmountToggle()
        unmountSlots()
      }
    }

    return { inject, apply }

  },
})
