// Task 1b：几何与拖动纯函数测试。规则来源：.workflow/task-1b-brief.md（数值原文照抄）。
import test from 'node:test'
import assert from 'node:assert/strict'
const approx = (a, b) => Math.abs(a - b) < 1e-9
import { clamp, boundaries, columnWidths, cellHeights, verticalMinMax, horizontalMinMax, canAddVertical, canAddHorizontal, compressedAddRange, canAddCompressed, verticalDropAction, horizontalDropAction, shouldDockTop, createsFixedContainingBlock, clampComposerHeight, composerExtraHeight, composerTailHeight, focusPaneRect, verticalRebalanceTarget, canAddVerticalCompressed } from '../src/geometry.mjs'

test('clamp', () => {
  assert.equal(clamp(0.5, 0.2, 0.8), 0.5)
  assert.equal(clamp(0.1, 0.2, 0.8), 0.2)
  assert.equal(clamp(0.9, 0.2, 0.8), 0.8)
  assert.equal(clamp(0.2, 0.2, 0.8), 0.2)
  assert.equal(clamp(0.8, 0.2, 0.8), 0.8)
  assert.equal(clamp(Infinity, 0.2, 0.8), 0.8)
  assert.equal(clamp(-Infinity, 0.2, 0.8), 0.2)
  assert.equal(clamp(NaN, 0.2, 0.8), 0.2)
})

test('boundaries', () => {
  assert.deepEqual(boundaries([]), [0, 1])
  assert.deepEqual(boundaries([0.25, 0.5]), [0, 0.25, 0.5, 1])
  assert.deepEqual(boundaries([0.3]), [0, 0.3, 1])
})

test('columnWidths', () => {
  assert.deepEqual(columnWidths([]), [1])
  assert.deepEqual(columnWidths([0.25, 0.5]), [0.25, 0.25, 0.5])
  assert.deepEqual(columnWidths([0.3]), [0.3, 0.7])
})

test('cellHeights', () => {
  assert.deepEqual(cellHeights(null), [1])
  assert.deepEqual(cellHeights([]), [1])
  assert.deepEqual(cellHeights(0.4), [0.4, 0.6])
  assert.deepEqual(cellHeights(0.5), [0.5, 0.5])
  assert.deepEqual(cellHeights([0.4]), [0.4, 0.6])
  const h = cellHeights([0.2, 0.5, 0.8])
  assert.equal(h.length, 4)
  ;[0.2, 0.3, 0.3, 0.2].forEach((v, i) => assert.ok(approx(h[i], v)))
})

test('verticalMinMax', () => {
  // index=0 且为唯一线（index===length-1）：left=0，right=1
  assert.deepEqual(verticalMinMax([0.5], 0, 1000), { min: 0.12, max: 0.88 })
  assert.deepEqual(verticalMinMax([0.5], 0, 1000, 120), { min: 0.12, max: 0.88 })
  // 非末线：left=0，right=vertical[index+1]=0.7 → max=0.7-0.12=0.58
  assert.deepEqual(verticalMinMax([0.3, 0.7], 0, 1000), { min: 0.12, max: 0.58 })
  // 中间线：left=vertical[index-1]，right=vertical[index+1]
  assert.deepEqual(verticalMinMax([0.2, 0.5, 0.8], 1, 1000), { min: 0.32, max: 0.68 })
  // 自定义 minPanePx（[0.8] index=0 唯一线：left=0，right=1）
  assert.deepEqual(verticalMinMax([0.8], 0, 1000, 200), { min: 0.2, max: 0.8 })
})

test('horizontalMinMax', () => {
  assert.deepEqual(horizontalMinMax([0.5], 0, 400), { min: 0.2, max: 0.8 })
  assert.deepEqual(horizontalMinMax([0.5], 0, 400, 80), { min: 0.2, max: 0.8 })
  assert.deepEqual(horizontalMinMax([0.5], 0, 200), { min: 0.4, max: 0.6 })
  const hm0 = horizontalMinMax([0.2, 0.6], 0, 500)
  assert.ok(approx(hm0.min, 0.16) && approx(hm0.max, 0.44))
  const hm1 = horizontalMinMax([0.2, 0.6], 1, 500)
  assert.ok(approx(hm1.min, 0.36) && approx(hm1.max, 0.84))
  assert.deepEqual(horizontalMinMax([], 0, 400), { min: 0, max: 0 })
})

test('canAddVertical：空布局中间可加、贴边不可加', () => {
  assert.equal(canAddVertical([], 0.5, 1000), true)
  assert.equal(canAddVertical([], 0.99, 1000), false) // 距 1 仅 10px < edgePx=24
  assert.equal(canAddVertical([], 0.01, 1000), false) // 距 0 仅 10px < edgePx=24
})

test('canAddVertical：无效 fraction 与落在边界上', () => {
  assert.equal(canAddVertical([], 0, 1000), false)
  assert.equal(canAddVertical([], 1, 1000), false)
  assert.equal(canAddVertical([], NaN, 1000), false)
  assert.equal(canAddVertical([0.5], 0.5, 1000), false) // 恰在已有竖线上
  assert.equal(canAddVertical([0.5], 0.25, 1000), true)
})

test('canAddVertical：距已有竖线像素距离 < edgePx 不可加', () => {
  // 0.48 与 0.5 相距 0.02*1000=20px ≤ 24 → false
  assert.equal(canAddVertical([0.5], 0.48, 1000), false)
  // 0.52 与 0.5 相距 20px → false
  assert.equal(canAddVertical([0.5], 0.52, 1000), false)
  // 0.45 与 0.5 相距 50px > 24，但所在列 [0,0.5] 右侧仅 50px < minPanePx=120 → false
  assert.equal(canAddVertical([0.5], 0.45, 1000), false)
  // 0.25：距 0.5 为 250px，列 [0,0.5] 左右各 250px ≥ 120 → true
  assert.equal(canAddVertical([0.5], 0.25, 1000), true)
})

test('canAddVertical：落入列左右两侧须各 ≥ minPanePx', () => {
  // 列 [0, 0.3] 内加 0.25：距左 250px ≥ 120，距右 50px < 120 → false
  assert.equal(canAddVertical([0.3], 0.25, 1000), false)
  // 列 [0, 0.3] 内加 0.15：距左 150px ≥ 120，距右 150px ≥ 120 → true
  assert.equal(canAddVertical([0.3], 0.15, 1000), true)
})

test('canAddVertical：自定义阈值', () => {
  // edgePx=5：距 1 为 10px ≥ 5；minPanePx=8：右侧 10px ≥ 8 → true
  assert.equal(canAddVertical([], 0.99, 1000, { edgePx: 5, minPanePx: 8 }), true)
  assert.equal(canAddVertical([], 0.5, 200, { minPanePx: 120 }), false) // 两侧各 100px < 120
})

test('canAddHorizontal（顶部新行 + 压缩既有行到下方的投影校验）', () => {
  // 新行高度 = f；既有行压缩 (1-f)
  assert.equal(canAddHorizontal([], 0.02, 400), false) // 新行 8px < 80
  assert.equal(canAddHorizontal([], 0.5, 400), true)
  assert.equal(canAddHorizontal([], 0.25, 400), true) // 新行 100px, 旧行 300px
  assert.equal(canAddHorizontal([], 0.15, 400), false) // 新行 60px < 80
  assert.equal(canAddHorizontal([], 0.85, 400), false) // 旧行 (1-0.85)*400=60 < 80
  assert.equal(canAddHorizontal([], 0, 400), false)
  assert.equal(canAddHorizontal([], 1, 400), false)
  assert.equal(canAddHorizontal([], 0.5, 200), true) // 新行 100 / 旧行 100
  // 已有 [0.5]：f=0.5 → 新行 0.5；旧行各 0.5*0.5=0.25 → 100/100/200 → true
  assert.equal(canAddHorizontal([0.5], 0.5, 400), true)
  // f=0.8 → 旧行 0.5*0.2=0.1 → 40 < 80 → false
  assert.equal(canAddHorizontal([0.5], 0.8, 400), false)
  // f=0.2 → 新行 80；旧行 0.5*0.8=0.4 → 160/160/80 → true
  assert.equal(canAddHorizontal([0.5], 0.2, 400), true)
  // 多行 [0.2,0.8]：f=0.5 → 旧行 0.2*0.5=0.1*500=50 < 80 → false
  assert.equal(canAddHorizontal([0.2, 0.8], 0.5, 500), false)
  // [0.2,0.4] f=0.3 → 旧行 0.2*0.7=0.14*1000=140,140,420；新行 300 → true
  assert.equal(canAddHorizontal([0.2, 0.4], 0.3, 1000), true)
  // f=0.9 → 旧行 0.2*0.1=0.02*1000=20 < 80 → false
  assert.equal(canAddHorizontal([0.2, 0.4], 0.9, 1000), false)
})

test('canAddHorizontal：窄列（阈值 minPanePx=80）', () => {
  assert.equal(canAddHorizontal([], 0.5, 200), true)
  assert.equal(canAddHorizontal([], 0.5, 100), false)
})

test('verticalDropAction：index 越界 → none', () => {
  assert.deepEqual(verticalDropAction([0.5], -1, 0.4, 1000), { action: 'none' })
  assert.deepEqual(verticalDropAction([0.5], 1, 0.4, 1000), { action: 'none' })
  assert.deepEqual(verticalDropAction([], 0, 0.5, 1000), { action: 'none' })
})

test('verticalDropAction：贴近 0/1 或相邻竖线 → remove', () => {
  // 距 0：0.01*1000=10 ≤ 24 → remove
  assert.deepEqual(verticalDropAction([0.5], 0, 0.01, 1000), { action: 'remove' })
  // 距 1：0.99*1000=10 ≤ 24 → remove
  assert.deepEqual(verticalDropAction([0.5], 0, 0.99, 1000), { action: 'remove' })
  // 距相邻竖线（index-1=0.3）：|0.31-0.3|*1000=10 ≤ 24 → remove
  assert.deepEqual(verticalDropAction([0.3, 0.6], 1, 0.31, 1000), { action: 'remove' })
  // 距相邻竖线（index+1=0.6）：|0.58-0.6|*1000=20 ≤ 24 → remove
  assert.deepEqual(verticalDropAction([0.3, 0.6], 0, 0.58, 1000), { action: 'remove' })
})

test('verticalDropAction：正常 → move 并夹紧', () => {
  // [0.8] index=0（唯一线，right=1）：min=0.12，max=0.88；0.4 在范围内 → move 0.4
  assert.deepEqual(verticalDropAction([0.8], 0, 0.4, 1000), { action: 'move', fraction: 0.4 })
  // [0.3,0.7] index=0：min=0.12，max=0.58；0.65 夹到 0.58
  assert.deepEqual(verticalDropAction([0.3, 0.7], 0, 0.65, 1000), { action: 'move', fraction: 0.58 })
  // [0.5] index=0：min=0.12，max=0.88；0.45 原样提交
  assert.deepEqual(verticalDropAction([0.5], 0, 0.45, 1000), { action: 'move', fraction: 0.45 })
  // 无效 fraction → none
  assert.deepEqual(verticalDropAction([0.5], 0, 1.2, 1000), { action: 'none' })
})

test('verticalDropAction：空间太小（min >= max）→ none', () => {
  // [0.5] widthPx=200：min=0.6，max=0.4 → min>=max → none
  assert.deepEqual(verticalDropAction([0.5], 0, 0.5, 200), { action: 'none' })
})

test('horizontalDropAction：贴边 → remove', () => {
  assert.deepEqual(horizontalDropAction([0.5], 0, undefined, 400), { action: 'none' })
  assert.deepEqual(horizontalDropAction([0.5], 0, 0.05, 400), { action: 'remove' }) // 0.05*400=20 ≤ 24
  assert.deepEqual(horizontalDropAction([0.5], 0, 0.95, 400), { action: 'remove' }) // (1-0.95)*400=20 ≤ 24
  assert.deepEqual(horizontalDropAction([0.5], 0, 0.02, 400), { action: 'remove' })
  // 多线：贴相邻线 → remove
  assert.deepEqual(horizontalDropAction([0.2, 0.6], 0, 0.58, 500), { action: 'remove' }) // 距 0.6 10px ≤ 24
  assert.deepEqual(horizontalDropAction([0.2, 0.6], 1, 0.22, 500), { action: 'remove' }) // 距 0.2 10px ≤ 24
})

test('horizontalDropAction：正常 → move 并夹紧', () => {
  assert.deepEqual(horizontalDropAction([0.5], 0, 0.5, 400), { action: 'move', fraction: 0.5 })
  // min=0.2，max=0.8；0.9 夹到 0.8
  assert.deepEqual(horizontalDropAction([0.5], 0, 0.9, 400), { action: 'move', fraction: 0.8 })
  // 无效 fraction → none
  assert.deepEqual(horizontalDropAction([0.5], 0, -0.1, 400), { action: 'none' })
  // 多线：index 0 范围为 [0, splits[1]=0.6] → 0.5 夹到 0.6-0.16=0.44
  const multiMove = horizontalDropAction([0.2, 0.6], 0, 0.5, 500)
  assert.equal(multiMove.action, 'move')
  assert.ok(approx(multiMove.fraction, 0.44))
})

test('horizontalDropAction：空间太小（min >= max）→ none', () => {
  // heightPx=100：min=0.8，max=0.2 → min>=max → none
  assert.deepEqual(horizontalDropAction([0.5], 0, 0.5, 100), { action: 'none' })
})
test('shouldDockTop：激活格中心在 root 中心下方才停靠顶部', () => {
  const root = { top: 0, bottom: 900 }
  assert.equal(shouldDockTop(root, { top: 0, bottom: 470 }), false) // 中心 235 < 450
  assert.equal(shouldDockTop(root, { top: 440, bottom: 900 }), true) // 中心 670 > 450
  assert.equal(shouldDockTop(root, { top: 100, bottom: 800 }), false) // 中心 450 === 450 → 不在下方
  assert.equal(shouldDockTop({ top: 100, bottom: 700 }, { top: 400, bottom: 700 }), true) // root 中心 400，pane 中心 550
  assert.equal(shouldDockTop(null, { top: 440, bottom: 900 }), false)
  assert.equal(shouldDockTop(root, null), false)
})

test('verticalMinMax/horizontalMinMax 非法尺寸 → {min:0,max:0}', () => {
  for (const w of [0, NaN, Infinity, -100]) {
    assert.deepEqual(verticalMinMax([0.5], 0, w), { min: 0, max: 0 })
  }
  for (const h of [0, NaN, Infinity, -100]) {
    assert.deepEqual(horizontalMinMax([0.5], 0, h), { min: 0, max: 0 })
  }
})

test('verticalDropAction/horizontalDropAction 非法尺寸 → none', () => {
  for (const w of [0, NaN, Infinity, -100]) {
    assert.deepEqual(verticalDropAction([0.5], 0, 0.4, w), { action: 'none' })
  }
  for (const h of [0, NaN, Infinity, -100]) {
    assert.deepEqual(horizontalDropAction([0.5], 0, 0.5, h), { action: 'none' })
  }
})

test('shouldDockTop 倒置 rect（top>=bottom）→ false', () => {
  assert.equal(shouldDockTop({ top: 500, bottom: 100 }, { top: 400, bottom: 700 }), false)
  assert.equal(shouldDockTop({ top: 0, bottom: 900 }, { top: 900, bottom: 100 }), false)
})

test('shouldDockTop NaN top → false', () => {
  const root = { top: 0, bottom: 900 }
  assert.equal(shouldDockTop(root, { top: NaN, bottom: 470 }), false)
  assert.equal(shouldDockTop({ top: NaN, bottom: 900 }, { top: 0, bottom: 470 }), false)
})

test('dropAction fraction 恰等于 edgePx/width 时 remove', () => {
  assert.deepEqual(verticalDropAction([0.5], 0, 0.024, 1000), { action: 'remove' })
  assert.deepEqual(horizontalDropAction([0.5], 0, 0.024, 1000), { action: 'remove' })
})

test('dropAction min===max 时允许 move（两格恰为最小宽）', () => {
  assert.deepEqual(verticalDropAction([0.5], 0, 0.5, 240), { action: 'move', fraction: 0.5 })
  assert.deepEqual(horizontalDropAction([0.5], 0, 0.5, 160), { action: 'move', fraction: 0.5 })
})

test('canAdd 恰等于 edgePx 时允许', () => {
  assert.equal(canAddVertical([], 0.024, 1000, { edgePx: 24, minPanePx: 8 }), true)
  assert.equal(canAddHorizontal([], 0.024, 1000, { edgePx: 24, minPanePx: 8 }), true)
})

test('canAddVertical/canAddHorizontal 非法尺寸 → false', () => {
  for (const w of [0, NaN, Infinity, -100]) {
    assert.equal(canAddVertical([], 0.5, w), false)
  }
  for (const h of [0, NaN, Infinity, -100]) {
    assert.equal(canAddHorizontal([], 0.5, h), false)
  }
})

test('createsFixedContainingBlock：空/缺省/默认值 → false', () => {
  assert.equal(createsFixedContainingBlock(undefined), false)
  assert.equal(createsFixedContainingBlock(null), false)
  assert.equal(createsFixedContainingBlock({}), false)
  assert.equal(createsFixedContainingBlock({ transform: 'none', perspective: 'none', filter: 'none', backdropFilter: 'none', contain: 'none', willChange: 'auto' }), false)
  assert.equal(createsFixedContainingBlock({ transform: '', filter: '   ', contain: '', willChange: '' }), false)
})

test('createsFixedContainingBlock：transform/perspective/filter/backdropFilter 非 none → true', () => {
  assert.equal(createsFixedContainingBlock({ transform: 'translateX(0px)' }), true)
  assert.equal(createsFixedContainingBlock({ transform: 'matrix(1, 0, 0, 1, 0, 0)' }), true)
  assert.equal(createsFixedContainingBlock({ perspective: '1000px' }), true)
  assert.equal(createsFixedContainingBlock({ filter: 'blur(2px)' }), true)
  assert.equal(createsFixedContainingBlock({ backdropFilter: 'blur(4px)' }), true)
  // 单个字段 'none' 不触发；空串不触发
  assert.equal(createsFixedContainingBlock({ transform: 'none' }), false)
  assert.equal(createsFixedContainingBlock({ filter: ' none ' }), false)
})

test('createsFixedContainingBlock：contain 匹配 paint/layout/strict/content', () => {
  for (const contain of ['paint', 'layout', 'strict', 'content', 'layout paint', 'size layout']) {
    assert.equal(createsFixedContainingBlock({ contain }), true, `contain=${contain}`)
  }
  for (const contain of ['none', 'size', 'inline-size', 'style', '']) {
    assert.equal(createsFixedContainingBlock({ contain }), false, `contain=${contain}`)
  }
})

test('createsFixedContainingBlock：willChange 含 transform/perspective/filter/backdrop-filter', () => {
  for (const willChange of ['transform', 'perspective', 'filter', 'backdrop-filter', 'opacity, transform', 'translate', 'scale']) {
    const expected = !['translate', 'scale'].includes(willChange)
    assert.equal(createsFixedContainingBlock({ willChange }), expected, `willChange=${willChange}`)
  }
  for (const willChange of ['auto', 'opacity', 'scroll-position', 'contents', '']) {
    assert.equal(createsFixedContainingBlock({ willChange }), false, `willChange=${willChange}`)
  }
})

test('createsFixedContainingBlock：多字段组合任一命中即 true', () => {
  assert.equal(createsFixedContainingBlock({ contain: 'none', willChange: 'transform', transform: 'none' }), true)
  assert.equal(createsFixedContainingBlock({ perspective: 'none', backdropFilter: 'grayscale(1)' }), true)
  assert.equal(createsFixedContainingBlock({ contain: 'size', willChange: 'opacity', transform: 'none' }), false)
})

test('clampComposerHeight：高窗口保留设置值（四舍五入）', () => {
  assert.equal(clampComposerHeight(200, 900), 200)
  assert.equal(clampComposerHeight(200.6, 900), 201)
  assert.equal(clampComposerHeight(140, 900), 140)
  assert.equal(clampComposerHeight(0, 900), 0)
})

test('clampComposerHeight：矮窗口夹紧到 rootHeight - minSplit，且不小于 0', () => {
  // 250 - 120 = 130
  assert.equal(clampComposerHeight(300, 250), 130)
  // 200 - 120 = 80
  assert.equal(clampComposerHeight(300, 200), 80)
  // 100 - 120 < 0 → 夹到 0
  assert.equal(clampComposerHeight(300, 100), 0)
  // 自定义 minSplit
  assert.equal(clampComposerHeight(300, 200, 80), 120)
  // 负值有效 setting 夹到 0
  assert.equal(clampComposerHeight(-50, 900), 0)
  // 小数向下取整
  assert.equal(clampComposerHeight(300, 200.9), 80)
})

test('clampComposerHeight：非法 setting 回退 140，非法 rootHeight 返回 setting', () => {
  for (const setting of [NaN, undefined, null, Infinity, -Infinity, '200', {}]) {
    assert.equal(clampComposerHeight(setting, 900), 140, `setting=${String(setting)}`)
  }
  for (const rootHeight of [NaN, undefined, null, Infinity, -Infinity, '900', {}]) {
    assert.equal(clampComposerHeight(200, rootHeight), 200, `rootHeight=${String(rootHeight)}`)
  }
  assert.equal(clampComposerHeight(NaN, NaN), 140)
  assert.equal(clampComposerHeight(-50, NaN), -50)
})


test('composerExtraHeight：内容超出基准输入高度时才向上扩展（ceil，非法值 0）', () => {
  assert.equal(composerExtraHeight(140, 140), 0)
  assert.equal(composerExtraHeight(120, 140), 0)
  assert.equal(composerExtraHeight(141, 140), 1)
  assert.equal(composerExtraHeight(187.2, 140), 48)
  assert.equal(composerExtraHeight(NaN, 140), 0)
  assert.equal(composerExtraHeight(180, undefined), 0)
  assert.equal(composerExtraHeight(null, 140), 0)
  assert.equal(composerExtraHeight(180, 140, 12), 52)
  assert.equal(composerExtraHeight(128, 140, 12), 0)
})

test('composerTailHeight：底部留白按首个内容高度冻结，避免内容增长时先向下再上移', () => {
  assert.equal(composerTailHeight(140, 128), 12)
  assert.equal(composerTailHeight(140, 140), 0)
  assert.equal(composerTailHeight(140, 160), 0)
  assert.equal(composerTailHeight(NaN, 128), 0)
  assert.equal(composerTailHeight(140, undefined), 0)
  assert.equal(composerTailHeight(140, null), 0)
})


test('focusPaneRect：四边各留 30px，小视口不为负，非法参数兜底', () => {
  assert.deepEqual(focusPaneRect(1400, 900), { left: 30, top: 30, width: 1340, height: 840 })
  assert.deepEqual(focusPaneRect(40, 40), { left: 30, top: 30, width: 0, height: 0 })
  assert.deepEqual(focusPaneRect(1400, 900, 16), { left: 16, top: 16, width: 1368, height: 868 })
  assert.deepEqual(focusPaneRect(NaN, 'x', -5), { left: 30, top: 30, width: 0, height: 0 })
})


test('verticalRebalanceTarget：外缘消失剩余列均分，中间列消失相邻两线合并到中点', () => {
  assert.deepEqual(verticalRebalanceTarget([0.3, 0.7], 0, 0, 1000), [0.5])
  assert.deepEqual(verticalRebalanceTarget([0.3, 0.7], 1, 1, 1000), [0.5])
  let rebal = verticalRebalanceTarget([0.2, 0.7], 0, 0.7, 1000)
  assert.equal(rebal.length, 1); assert.ok(approx(rebal[0], 0.45))
  rebal = verticalRebalanceTarget([0.2, 0.7], 1, 0.2, 1000)
  assert.equal(rebal.length, 1); assert.ok(approx(rebal[0], 0.45))
  assert.deepEqual(verticalRebalanceTarget([0.2, 0.7], 0, 0.02, 1000), [0.5])
  assert.deepEqual(verticalRebalanceTarget([0.2, 0.7], 1, 0.98, 1000), [0.5])
  assert.equal(verticalRebalanceTarget([0.5], 0, 0, 1000), null)
  assert.equal(verticalRebalanceTarget([0.2, 0.7], 0, NaN, 1000), null)
  assert.equal(verticalRebalanceTarget([0.2, 0.7], 0, 0, 0), null)
  // 多竖线：3 根线删外缘 → 剩余 3 列均分 [1/3, 2/3]
  assert.deepEqual(verticalRebalanceTarget([0.2, 0.5, 0.8], 0, 0, 1000), [1 / 3, 2 / 3])
  assert.deepEqual(verticalRebalanceTarget([0.2, 0.5, 0.8], 2, 1, 1000), [1 / 3, 2 / 3])
  // 3 根线中间线撞右邻（0.5 → 0.8）→ 删 index=1，保留邻线到 (0.5+0.8)/2=0.65 → [0.2, 0.65]
  rebal = verticalRebalanceTarget([0.2, 0.5, 0.8], 1, 0.79, 1000)
  assert.equal(rebal.length, 2); assert.ok(approx(rebal[0], 0.2) && approx(rebal[1], 0.65))
  // 3 根线中间线撞左邻（0.5 → 0.2）→ 删 index=1，保留左邻到 0.35 → [0.35, 0.8]
  rebal = verticalRebalanceTarget([0.2, 0.5, 0.8], 1, 0.21, 1000)
  assert.equal(rebal.length, 2); assert.ok(approx(rebal[0], 0.35) && approx(rebal[1], 0.8))
  // 未到边缘/未撞邻线 → null
  assert.equal(verticalRebalanceTarget([0.2, 0.5, 0.8], 1, 0.5, 1000), null)
})


test('canAddVerticalCompressed：既有列按 fraction 压缩后每列 ≥120px', () => {
  assert.equal(canAddVerticalCompressed([0.5], 0.6, 1120), true) // 旧列各压缩到 .3/.3/.4 → 336/336/448
  assert.equal(canAddVerticalCompressed([0.4], 0.6, 1120), true) // .24/.36/.4 → 268/403/448
  assert.equal(canAddVerticalCompressed([0.4], 0.25, 1120), false) // 压缩后 .1*1120=112 <120
  assert.equal(canAddVerticalCompressed([0.5], 0.9, 1120), false) // 新列 .1*1120=112 <120
  assert.equal(canAddVerticalCompressed([0.5], 0.5, 1120), true) // .25/.25/.5 → 280/280/560
  // 更压缩：4 列 .15/.2/.15/.5 在 1120px 下为 168/224/168/560，全部 ≥120 → true
  assert.equal(canAddVerticalCompressed([0.3, 0.7], 0.5, 1120), true)
  assert.equal(canAddVerticalCompressed([0.3, 0.7], 0.5, 1120, { maxVertical: 2 }), false)
  assert.equal(canAddVerticalCompressed([0.4], 0, 1120), false)
  assert.equal(canAddVerticalCompressed([0.4], 0.6, 0), false)
})


test('compressedAddRange：可行 fraction 区间（旧段压缩与新段均 ≥ minPanePx）', () => {
  const r1 = compressedAddRange([], 400, { minPanePx: 80 })
  assert.ok(Math.abs(r1.min - 0.2) < 1e-9 && Math.abs(r1.max - 0.8) < 1e-9)
  const r2 = compressedAddRange([0.5], 400, { minPanePx: 80 })
  assert.ok(Math.abs(r2.min - 0.4) < 1e-9 && Math.abs(r2.max - 0.8) < 1e-9)
  // 空间不足：6 行 × 80px 需要 480px，列高 400 时无法再分
  assert.equal(compressedAddRange([1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6], 400, { minPanePx: 80 }), null)
  // 竖线：2 列 1160px → 新旧列 ≥120px
  const rv = compressedAddRange([0.5], 1160, { minPanePx: 120 })
  assert.ok(Math.abs(rv.min - 120 / (0.5 * 1160)) < 1e-9 && Math.abs(rv.max - (1 - 120 / 1160)) < 1e-9)
  assert.equal(canAddCompressed([0.5], rv.min, 1160, { minPanePx: 120 }), true)
  assert.equal(canAddCompressed([0.5], 0.1, 1160, { minPanePx: 120 }), false)
})


test('审计回归：canAddCompressed/compressedAddRange 受 MIN_FRACTION 约束，canAddHorizontal 拒绝字符串', () => {
  assert.equal(canAddCompressed([], 0.01, 5000, { minPanePx: 80 }), false)
  assert.equal(canAddCompressed([], 0.99, 5000, { minPanePx: 80 }), false)
  // 5000px 高时 80px=0.016 < MIN_FRACTION；可行区间须收窄到 [0.02,0.98]
  const r = compressedAddRange([], 5000, { minPanePx: 80 })
  assert.ok(Math.abs(r.min - 0.02) < 1e-9 && Math.abs(r.max - 0.98) < 1e-9)
  assert.equal(canAddCompressed([], r.min, 5000, { minPanePx: 80 }), true)
  assert.equal(canAddHorizontal([], '0.5', 400), false)
  assert.equal(canAddHorizontal([], 0.5, 400), true)
  // 参数守卫
  assert.deepEqual(verticalMinMax([0.5], 99, 800), { min: 0, max: 0 })
  assert.deepEqual(boundaries(null), [0, 1])
  assert.deepEqual(columnWidths(null), [1])
})
