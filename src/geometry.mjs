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
  return [0, ...vertical, 1]
}

// 相邻边界差数组（各列宽度比例）
export function columnWidths(vertical) {
  const b = boundaries(vertical)
  const widths = []
  for (let i = 0; i < b.length - 1; i++) widths.push(b[i + 1] - b[i])
  return widths
}

// 一列内两格的高度比例
export function cellHeights(split) {
  return split === null ? [1] : [split, 1 - split]
}

// 竖线允许的活动范围（按像素最小列宽换算成比例）
export function verticalMinMax(vertical, index, widthPx, minPanePx = 120) {
  if (!Number.isFinite(widthPx) || widthPx <= 0) return { min: 0, max: 0 }
  const left = index === 0 ? 0 : vertical[index - 1]
  const right = index === vertical.length - 1 ? 1 : vertical[index + 1]
  return { min: left + minPanePx / widthPx, max: right - minPanePx / widthPx }
}

// 横线允许的活动范围（按像素最小行高换算成比例）
export function horizontalMinMax(heightPx, minPanePx = 80) {
  if (!Number.isFinite(heightPx) || heightPx <= 0) return { min: 0, max: 0 }
  return { min: minPanePx / heightPx, max: 1 - minPanePx / heightPx }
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

// 能否在 fraction 处新增横线：fraction 有效，且距 0/1 的像素距离 ≥ max(edgePx, minPanePx)
export function canAddHorizontal(fraction, heightPx, { minPanePx = 80, edgePx = 24 } = {}) {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return false
  if (!Number.isFinite(heightPx) || heightPx <= 0) return false
  const threshold = Math.max(edgePx, minPanePx)
  return fraction * heightPx >= threshold && (1 - fraction) * heightPx >= threshold
}

// 拖动已有竖线的释放判定：
// index 越界或 fraction 无效 → none；
// 距 0/1 或相邻竖线（index-1 / index+1）像素距离 ≤ edgePx → remove；
// 否则按 verticalMinMax 夹紧；min > max → none；min === max 时允许 move 到唯一合法值。
export function verticalDropAction(vertical, index, fraction, widthPx, { minPanePx = 120, edgePx = 24 } = {}) {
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
// fraction 无效 → none；距 0/1 像素距离 ≤ edgePx → remove；
// 否则按 horizontalMinMax 夹紧；min > max → none；min === max 时允许 move 到唯一合法值。
export function horizontalDropAction(fraction, heightPx, { minPanePx = 80, edgePx = 24 } = {}) {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return { action: 'none' }
  if (!Number.isFinite(heightPx) || heightPx <= 0) return { action: 'none' }
  // 距 0/1 像素距离 ≤ edgePx 视为拖到边 → remove（等于 edgePx 也移除，用小于等于）
  if (fraction * heightPx <= edgePx || (1 - fraction) * heightPx <= edgePx) return { action: 'remove' }
  const { min, max } = horizontalMinMax(heightPx, minPanePx)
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


// 竖线拖到外缘或与相邻竖线重合、导致一列消失时，剩余唯一竖线的重分配目标：
// - 3 列（2 根竖线）拉掉外侧列 → 剩余两列均分空间，目标 0.5；
// - 3 列两根竖线重合、中间列消失 → 中间腾出的空间均分给左右，目标为两线原位置中点；
// - 其它情况（非 2 根竖线/非法参数）返回 null。
export function verticalRebalanceTarget(vertical, index, fraction, widthPx, { edgePx = 24 } = {}) {
  if (!Array.isArray(vertical) || vertical.length !== 2) return null
  if (index !== 0 && index !== 1) return null
  if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return null
  if (typeof widthPx !== 'number' || !Number.isFinite(widthPx) || widthPx <= 0) return null
  const edge = typeof edgePx === 'number' && Number.isFinite(edgePx) ? edgePx : 24
  if (index === 0 && fraction * widthPx <= edge) return 0.5
  if (index === 1 && (1 - fraction) * widthPx <= edge) return 0.5
  return (vertical[0] + vertical[1]) / 2
}


// 新增列时压缩既有列的合法性检查：
// 新列占右侧 [fraction, 1]，既有列按 fraction 同比例压缩；
// 要求压缩后每一列都 ≥ minPanePx（默认 120px），避免出现亚像素/不可用列。
export function canAddVerticalCompressed(vertical, fraction, widthPx, { minPanePx = 120 } = {}) {
  if (!Array.isArray(vertical) || vertical.length >= 2) return false
  if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) return false
  if (typeof widthPx !== 'number' || !Number.isFinite(widthPx) || widthPx <= 0) return false
  const min = typeof minPanePx === 'number' && Number.isFinite(minPanePx) && minPanePx >= 0 ? minPanePx : 120
  const b = [0, ...vertical.map(v => v * fraction), fraction, 1]
  for (let i = 0; i < b.length - 1; i += 1) {
    if ((b[i + 1] - b[i]) * widthPx < min) return false
  }
  return true
}
