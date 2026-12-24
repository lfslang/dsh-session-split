// session-split 几何与拖动纯函数：不依赖 DOM/window，无副作用。
// 规则来源：.workflow/task-1b-brief.md（Task 1b）；辅助理解：docs/specs/2026-12-16-session-split-design.md §4.3。

export function clamp(v, min, max) {
  if (Number.isNaN(v)) return min
  if (v === Infinity) return max
  if (v === -Infinity) return min
  return Math.min(Math.max(v, min), max)
}

// 输入框设置高度夹紧到 root 可用高度：为分格区预留至少 minSplit。
// 非法 setting 回退 140；setting 有效但 rootHeight 非法时原样返回 setting。
export function clampComposerHeight(setting, rootHeight, minSplit = 120) {
  if (typeof setting !== 'number' || !Number.isFinite(setting)) return 140
  if (typeof rootHeight !== 'number' || !Number.isFinite(rootHeight)) return setting
  const reserve = typeof minSplit === 'number' && Number.isFinite(minSplit) ? minSplit : 120
  return Math.max(0, Math.min(Math.round(setting), Math.floor(rootHeight - reserve)))
}

// [0, ...vertical, 1]
export function boundaries(vertical) {
  const list = Array.isArray(vertical) ? vertical : []
  return [0, ...list, 1]
}

// 相邻边界差数组（各列宽度比例）
export function columnWidths(vertical) {
  const b = boundaries(vertical)
  const widths = []
  for (let i = 0; i < b.length - 1; i++) widths.push(b[i + 1] - b[i])
  return widths
}

// 一列内各格的高度比例：splits 为横线比例数组（空数组/非法 → [1]；兼容旧单值 number）
export function cellHeights(splits) {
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
export function verticalMinMax(vertical, index, widthPx, minPanePx = 120) {
  if (!Array.isArray(vertical) || !Number.isInteger(index) || index < 0 || index >= vertical.length) return { min: 0, max: 0 }
  if (!Number.isFinite(widthPx) || widthPx <= 0) return { min: 0, max: 0 }
  const left = index === 0 ? 0 : vertical[index - 1]
  const right = index === vertical.length - 1 ? 1 : vertical[index + 1]
  return { min: left + minPanePx / widthPx, max: right - minPanePx / widthPx }
}

// 横线允许的活动范围（按像素最小行高换算成比例）：splits 为当前横线数组，index 为被拖横线索引。
export function horizontalMinMax(splits, index, heightPx, minPanePx = 80) {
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
export function canAddVertical(vertical, fraction, widthPx, { minPanePx = 120, edgePx = 24 } = {}) {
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
export function canAddCompressed(positions, fraction, sizePx, { minPanePx = 120, minFraction = 0.02 } = {}) {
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
export function compressedAddRange(positions, sizePx, { minPanePx = 120, minFraction = 0.02 } = {}) {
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
export function canAddHorizontal(splits, fraction, heightPx, { minPanePx = 80 } = {}) {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return false
  return canAddCompressed(splits, 1 - fraction, heightPx, { minPanePx })
}

// 拖动已有竖线的释放判定：
// index 越界或 fraction 无效 → none；
// 距 0/1 或相邻竖线（index-1 / index+1）像素距离 ≤ edgePx → remove；
// 否则按 verticalMinMax 夹紧；min > max → none；min === max 时允许 move 到唯一合法值。
export function verticalDropAction(vertical, index, fraction, widthPx, { minPanePx = 120, edgePx = 24 } = {}) {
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
export function horizontalDropAction(splits, index, fraction, heightPx, { minPanePx = 80, edgePx = 24 } = {}) {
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
export function createsFixedContainingBlock(style) {
  const s = style && typeof style === 'object' ? style : {}
  const active = (value) => typeof value === 'string' && value.trim() !== '' && value.trim() !== 'none'
  if (active(s.transform) || active(s.perspective) || active(s.filter) || active(s.backdropFilter)) return true
  if (typeof s.contain === 'string' && /paint|layout|strict|content/.test(s.contain)) return true
  if (typeof s.willChange === 'string' && /transform|perspective|filter|backdrop-filter/i.test(s.willChange)) return true
  return false
}

// 交互窗口停靠判定：激活格中心位于 root 中心下方（下半区）时停靠到 root 顶部，否则停靠底部。
export function shouldDockTop(rootRect, paneRect) {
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
export function composerExtraHeight(contentHeight, baseline, tail = 0) {
  const content = typeof contentHeight === 'number' ? contentHeight : Number(contentHeight)
  const base = typeof baseline === 'number' ? baseline : Number(baseline)
  const pad = typeof tail === 'number' && Number.isFinite(tail) ? Math.max(0, tail) : 0
  if (!Number.isFinite(content) || !Number.isFinite(base)) return 0
  return Math.max(0, Math.ceil(content - Math.max(0, base - pad)))
}

// 输入区底部留白：首个内容高度相对基准高度的差值，用于把 composer 底部固定在既有基线，
// 内容增长时由 seat 底部锚定（justify-content:flex-end）直接向上扩展，不会先向下伸出画面。
export function composerTailHeight(clampedHeight, contentHeight) {
  if (clampedHeight === null || clampedHeight === undefined || contentHeight === null || contentHeight === undefined) return 0
  const base = typeof clampedHeight === 'number' ? clampedHeight : Number(clampedHeight)
  const content = typeof contentHeight === 'number' ? contentHeight : Number(contentHeight)
  if (!Number.isFinite(base) || !Number.isFinite(content)) return 0
  return Math.max(0, base - content)
}


// 把视口坐标矩形换算到 fixed 包含块坐标系；宽高不变（平移场景）。
export function relativeToFixedBlock(rect, blockRect) {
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
export function focusPaneRect(viewportWidth, viewportHeight, margin = 30) {
  const m = typeof margin === 'number' && Number.isFinite(margin) && margin >= 0 ? margin : 30
  const w = typeof viewportWidth === 'number' && Number.isFinite(viewportWidth) ? viewportWidth : 0
  const h = typeof viewportHeight === 'number' && Number.isFinite(viewportHeight) ? viewportHeight : 0
  return { left: m, top: m, width: Math.max(0, w - 2 * m), height: Math.max(0, h - 2 * m) }
}


// 竖线拖到外缘或与相邻竖线重合、导致一列消失时，剩余竖线的重分配目标（返回目标 vertical 数组；无需重分配返回 null）：
// - 拖最左线到左缘 / 最右线到右缘（外缘列消失）→ 剩余列均分空间：[1/k, 2/k, ..., (k-1)/k]（删前 k 根线）；
// - 拖一条线与相邻线重合（中间列消失）→ 删除被拖线，保留相邻线并移到两线中点（其两侧列平分原列空间）；
// - 其它情况（<2 根线/非法参数）返回 null。
export function verticalRebalanceTarget(vertical, index, fraction, widthPx, { edgePx = 24 } = {}) {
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
export function canAddVerticalCompressed(vertical, fraction, widthPx, { minPanePx = 120, maxVertical = Infinity } = {}) {
  if (!Array.isArray(vertical) || vertical.length >= maxVertical) return false
  return canAddCompressed(vertical, fraction, widthPx, { minPanePx })
}
