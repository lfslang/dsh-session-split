import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { composerExtraHeight, relativeToFixedBlock } from '../src/geometry.mjs'
import { transformSource, exportedNames, exportedBindings, relativeImportTargets } from '../tools/transform.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8')

test('composerExtraHeight 把底部留白计入基准，内容增长不侵占顶部', () => {
  assert.equal(composerExtraHeight(180, 140, 12), 52)
})

test('relativeToFixedBlock 把视口坐标换算到 fixed 包含块坐标系', () => {
  const r = relativeToFixedBlock({ left: 130, top: 80, width: 600, height: 400 }, { left: 100, top: 50 })
  assert.deepEqual(r, { left: 30, top: 30, width: 600, height: 400 })
})

test('UI：fixedCB 每次进入/检测都可刷新，不再终身缓存', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('refreshFixedCB'), '须有 refreshFixedCB 重新检测')
  assert.doesNotMatch(src, /fixedCBRef\.current === undefined/, '不得只检测一次')
  assert.ok(src.includes('relativeToFixedBlock'), '聚焦样式须换算到包含块坐标系')
})

test('UI：MutationObserver effect 依赖 activeSid，同格切会话会重建观察', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('activeSid'), '须派生 activeSid')
  assert.match(src, /\}, \[activeCol, activeRow, activeSid\]\)/, '测量/观察 effect 依赖须含 activeSid')
})

test('UI：picker 无结果时 Enter 不选中清空行', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('if (filtered.length === 0) activeIndex = -1'))
  assert.ok(src.includes('const chosen = activeIndex >= 0 ? rows[activeIndex] : null'))
})

test('UI：列 key 稳定为 col-<index>，不再依赖首会话 id', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes("key: 'col-' + col"))
  assert.doesNotMatch(src, /key:\s*firstSid/)
})

test('UI：宿主导层检测包含 tooltip', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"]'))
})

test('UI：vertical 动画在 reduced-motion 下直接落终态', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes("matchMedia('(prefers-reduced-motion: reduce)')"))
  assert.match(src, /startVerticalAnimation[\s\S]*?reduceMotion\(\)/)
})

test('UI：notice 渲染为可关闭提示', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('useSplit(s => s.notice)'))
  assert.ok(src.includes('dismissNotice'))
  assert.ok(src.includes('.dss-notice'))
})

test('UI：工作区选择器/重命名关闭后恢复焦点', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('closeRename(true)'))
  assert.ok(src.includes('const hadPopup = !!(picker || wsPicker || renameTarget)'))
  assert.ok(src.includes('if (hadPopup) restorePickerFocus()'))
})

test('UI：done 状态徽章与标题栏关闭闪烁动画', () => {
  const src = read('src/ui.mjs')
  assert.match(src, /\.dss-status\[data-status="done"\]\s*\{[^}]*animation:\s*none/)
  assert.match(src, /\.dss-root\[data-header-style\]\s+\.dss-pane\s+\.dss-pane-header\[data-status="done"\]\s*\{[^}]*animation:\s*none/)
})

test('UI：composerExtraHeight 使用冻结的 tail 计算 extra', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('composerExtraHeight(contentHeight, clamped, tailHeight)'))
})

test('client：页面卸载 flush 持久化，样式节点按引用计数释放', () => {
  const src = read('src/client.mjs')
  assert.ok(src.includes("'pagehide'"))
  assert.ok(src.includes("'beforeunload'"))
  assert.ok(src.includes('flushPersist'))
  assert.ok(src.includes('__dshSessionSplitStyleRefs'), '样式引用计数须存于节点（跨 HMR 共享）')
  assert.ok(src.includes('let released = false'), '样式 cleanup 须幂等')
  assert.ok(src.includes('controller?.dispose?.()'), 'effect 安装失败须释放已建 controller')
})

test('locales：删除未消费 openMenu，增加 dismissNotice', () => {
  const src = read('src/locales.mjs')
  assert.doesNotMatch(src, /openMenu:/)
  assert.ok(src.includes('dismissNotice:'))
})


test('transform：多行 export { 列表 fail-fast', () => {
  assert.throws(() => transformSource('export {\n  a,\n  b\n}\n', 'src/core.mjs', 'core.mjs'), /多行|export/)
})

test('transform：多行模板字符串内以 export/import 开头的行原样保留', () => {
  const src = 'const CSS = `\nexport const fake = 1\nimport fake from "./x"\n`\nexport const real = 2\n'
  const out = transformSource(src, 'src/core.mjs', 'core.mjs')
  assert.ok(out.includes('export const fake = 1'), '模板字符串内容不得被改写')
  assert.ok(out.includes('import fake from "./x"'), '模板字符串内容不得被改写')
  assert.ok(out.includes('const real = 2'), '模板字符串外 export 须剥离')
})

test('exportedNames：剥离注释并支持多声明', () => {
  const src = '// export const hidden = 1\n/* export const hidden2 = 2 */\nexport const A = 1, B = 2\nexport { X, Y as Z }\n'
  assert.deepEqual([...exportedNames(src)], ['A', 'B', 'X', 'Z'])
})

test('namespace 内联支持别名导出映射，export { type X } fail-fast', () => {
  const dep = 'const x = 1\nexport { x as y }\n'
  const resolveExports = (target) => (target === 'src/dep.mjs' ? exportedBindings(dep) : undefined)
  const out = transformSource("import * as dep from './dep.mjs'\n", 'src/main.mjs', 'main.mjs', resolveExports)
  assert.equal(out.trim(), 'const dep = { y: x }')
  assert.throws(() => transformSource('export { type X }\n', 'src/core.mjs', 'core.mjs'), /type/)
})

test('relativeImportTargets 返回解析后的相对 import 目标', () => {
  const src = "import { A } from './core.mjs'\nimport './side.mjs'\nimport * as ns from './geometry.mjs'\n"
  assert.deepEqual(relativeImportTargets(src, 'src/controller.mjs'), ['src/core.mjs', 'src/side.mjs', 'src/geometry.mjs'])
})

test('package.json：发布钩子、文档清单与 docs 收窄', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.equal(typeof pkg.scripts.prepublishOnly, 'string')
  assert.ok(pkg.files.includes('GUIDE.zh.md'))
  assert.ok(pkg.files.includes('VERSION_LOG.md'))
  assert.ok(!pkg.files.includes('docs'), '不得整目录发布 docs')
  assert.ok(pkg.files.includes('docs/images'))
})


test('UI：MutationObserver 只对 composer 相关 DOM 变化触发 probe，避免流式消息每帧探测', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('mutationsTouchComposer'), '须过滤与 composer 无关的子树变更')
  assert.ok(src.includes('if (!mutationsTouchComposer(mutations)) {'), '未观察 composer 时允许任意变化触发 probe；观察后仅 composer 相关变化触发')
  assert.ok(src.includes('if (observedComposer) return'), '已观察到 composer 后过滤非 composer 变化')
})
