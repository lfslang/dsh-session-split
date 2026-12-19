// transformSource 纯函数单元测试：覆盖构建转换的加固规则（别名/默认/reexport/多行import/注释）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transformSource, exportedNames } from '../tools/transform.mjs'

const CLIENT = 'client.mjs'
const NON_CLIENT = 'core.mjs'

test('普通 export const/function/let/var/class 剥离行首 export', () => {
  const src = 'export const A = 1\nexport function f() {}\nexport let b = 2\nexport var c = 3\nexport class K {}\n'
  const out = transformSource(src, 'src/core.mjs', NON_CLIENT)
  assert.equal(out, 'const A = 1\nfunction f() {}\nlet b = 2\nvar c = 3\nclass K {}\n')
})

test('client.mjs export 列表（无别名）→ return { inject, apply }', () => {
  const src = 'const inject = []\nfunction apply() {}\nexport { inject, apply }\n'
  const out = transformSource(src, 'src/client.mjs', CLIENT)
  assert.equal(out, 'const inject = []\nfunction apply() {}\nreturn { inject, apply }\n')
})

test('client.mjs export 列表含别名 → return { a, c: b }（导出名: 本地名）', () => {
  const src = 'export { a, b as c }\n'
  const out = transformSource(src, 'src/client.mjs', CLIENT)
  assert.equal(out.trim(), 'return { a, c: b }')
})

test('export default 抛错（带文件名与行内容）', () => {
  assert.throws(
    () => transformSource('export default function f() {}\n', 'src/core.mjs', NON_CLIENT),
    (e) => e instanceof Error && e.message.includes('src/core.mjs') && e.message.includes('export default'),
  )
})

test('export * from 抛错', () => {
  assert.throws(
    () => transformSource("export * from './x'\n", 'src/core.mjs', NON_CLIENT),
    /src\/core\.mjs/,
  )
})

test('export {x} from 抛错', () => {
  assert.throws(
    () => transformSource("export { a } from './x'\n", 'src/core.mjs', NON_CLIENT),
    /src\/core\.mjs/,
  )
})

test('非 client.mjs 的 export { x as y } 抛错', () => {
  assert.throws(
    () => transformSource('export { a as b }\n', 'src/core.mjs', NON_CLIENT),
    /别名|alias|src\/core\.mjs/,
  )
})

test('非 client.mjs 的无别名 export 列表 → 删除该行（保持现有行为）', () => {
  const src = 'const a = 1\nconst b = 2\nexport { a, b }\nconst c = 3\n'
  const out = transformSource(src, 'src/core.mjs', NON_CLIENT)
  assert.equal(out, 'const a = 1\nconst b = 2\n\nconst c = 3\n')
})

test('单行相对 named import 剥离', () => {
  const src = "import { A, B } from './core.mjs'\nconst c = 1\n"
  const out = transformSource(src, 'src/controller.mjs', 'controller.mjs')
  assert.equal(out, 'const c = 1\n')
})

test('副作用 import 剥离', () => {
  const src = "import './side.mjs'\nconst c = 1\n"
  const out = transformSource(src, 'src/controller.mjs', 'controller.mjs')
  assert.equal(out, 'const c = 1\n')
})

test('多行 import 残片抛错（fail-fast）', () => {
  assert.throws(
    () => transformSource("import {\n  A,\n} from './core.mjs'\n", 'src/controller.mjs', 'controller.mjs'),
    /残留 import|import/,
  )
})

test('非相对 import 抛错', () => {
  assert.throws(
    () => transformSource("import { useMemo } from 'react'\n", 'src/ui.mjs', 'ui.mjs'),
    /残留 import|import/,
  )
})

test('namespace import 内联为 const 对象（resolveExports 提供导出名）', () => {
  const src = "import * as core from './core.mjs'\n"
  const resolveExports = (target) => (target === 'src/core.mjs' ? ['STORAGE_KEY', 'parseState'] : undefined)
  const out = transformSource(src, 'src/controller.mjs', 'controller.mjs', resolveExports)
  assert.equal(out.trim(), 'const core = { STORAGE_KEY, parseState }')
})

test('namespace import 非相对 specifier 抛错', () => {
  const resolveExports = () => []
  assert.throws(
    () => transformSource("import * as x from 'react'\n", 'src/ui.mjs', 'ui.mjs', resolveExports),
    /src\/ui\.mjs/,
  )
})

test('行注释含 export/import 不被误改', () => {
  const src = '// export const hidden = 1\n// import from "./x"\nexport const visible = 2\n'
  const out = transformSource(src, 'src/core.mjs', NON_CLIENT)
  assert.equal(out, '// export const hidden = 1\n// import from "./x"\nconst visible = 2\n')
})

test('块注释（含跨行）内的 export 不被误改', () => {
  const src = '/*\n  export const hidden = 1\n*/\nexport const visible = 2\n'
  const out = transformSource(src, 'src/core.mjs', NON_CLIENT)
  assert.match(out, /export const hidden = 1/, '块注释内的 export 关键字须保留')
  assert.match(out, /const visible = 2/, '块注释外的 export 须剥离')
})

test('单行块注释 /* export */ 不被误改', () => {
  const src = '/* export const y */\nexport const z = 1\n'
  const out = transformSource(src, 'src/core.mjs', NON_CLIENT)
  assert.match(out, /\/\* export const y \*\//)
  assert.match(out, /const z = 1/)
})

test('exportedNames 提取 const/function 声明与列表导出名', () => {
  const src = 'export const A = 1\nexport function f() {}\nexport { X, Y as Z }\n'
  const names = exportedNames(src)
  assert.deepEqual([...names], ['A', 'f', 'X', 'Z'])
})

test('exportedNames 捕获 export async function 声明', () => {
  const src = 'export async function lazyLoad() {}\nexport async function fetchIt() {}\nexport const A = 1\n'
  const names = exportedNames(src)
  assert.deepEqual([...names], ['lazyLoad', 'fetchIt', 'A'])
})

test('export async function 剥离 export 后保留 async function', () => {
  const out = transformSource('export async function lazyLoad() {}\n', 'src/core.mjs', NON_CLIENT)
  assert.equal(out, 'async function lazyLoad() {}\n')
})

test('namespace import 内联包含 export async function 的名字', () => {
  const depSrc = 'export async function lazyLoad() {}\nexport const A = 1\n'
  const resolveExports = (target) => (target === 'src/dep.mjs' ? exportedNames(depSrc) : undefined)
  const out = transformSource("import * as dep from './dep.mjs'\n", 'src/main.mjs', 'main.mjs', resolveExports)
  assert.equal(out.trim(), 'const dep = { lazyLoad, A }')
})
