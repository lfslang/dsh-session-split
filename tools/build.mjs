// 构建管线：按固定顺序内联 src/*.mjs，产出 lib/client.js（浏览器 ModuleLoader 格式）。
import { readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { transformSource, exportedBindings, relativeImportTargets } from './transform.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ORDER = [
  'src/core.mjs',
  'src/geometry.mjs',
  'src/controller.mjs',
  'src/locales.mjs',
  'src/picker.mjs',
  'src/ui.mjs',
  'src/client.mjs',
]

const sources = new Map(ORDER.map((f) => [f, readFileSync(path.join(ROOT, f), 'utf8')]))

// 校验所有相对 import 目标都在 ORDER 中且先于引用方，防止新增模块被静默内联失败。
const orderIndex = new Map(ORDER.map((f, index) => [f, index]))
for (const f of ORDER) {
  for (const target of relativeImportTargets(sources.get(f), f)) {
    if (!orderIndex.has(target)) {
      throw new Error(`build: ${f} 的相对 import 目标 ${target} 不在 ORDER 中`)
    }
    if (orderIndex.get(target) >= orderIndex.get(f)) {
      throw new Error(`build: ${f} 的相对 import 目标 ${target} 必须排在引用方之前`)
    }
  }
}

// namespace import（import * as ns from './x'）内联时需要目标文件的导出绑定。
const resolveExports = (targetFile) => {
  const targetSrc = sources.get(targetFile)
  return targetSrc === undefined ? undefined : exportedBindings(targetSrc)
}

const body = ORDER
  .map((f) => transformSource(sources.get(f), f, path.basename(f), resolveExports))
  .join('\n\n')

const out = `window.__ModuleLoader__.load({
  id: 'dsh-session-split',
  factory(require) {
    const React = require('react')
${body
  .split('\n')
  .map((l) => (l ? `    ${l}` : l))
  .join('\n')}
  },
})
`

// 原子写：临时文件放在同目录保证同文件系统，写完 renameSync 覆盖目标；
// 并发测试（build.test 写出、client.test 读取）不会读到截断的半截产物。
const libDir = path.join(ROOT, 'lib')
const target = path.join(libDir, 'client.js')
const temp = path.join(
  libDir,
  `.client.js.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`,
)
mkdirSync(libDir, { recursive: true })
try {
  writeFileSync(temp, out)
  renameSync(temp, target)
} catch (error) {
  try { unlinkSync(temp) } catch {}
  throw error
}
console.log('built lib/client.js')
