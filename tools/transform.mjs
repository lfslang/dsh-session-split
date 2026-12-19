// 构建转换纯函数：把单个 src/*.mjs 源码逐行转换为可在单一 factory 作用域内联的代码。
// 规则（与 tools/build.mjs 既有行为一致，并对非法构造 fail-fast）：
//   - 单行相对 import（named/default/namespace/副作用）剥离；namespace import 内联为 `const ns = { ... }`。
//   - 任何残留 import 行（多行 import 残片、非相对 import）→ 抛错。
//   - export default / export * from / export { ... } from → 抛错（本项目不支持）。
//   - client.mjs 的 `export { a, b as c }` → `return { a, c: b }`；非 client 无别名列表 → 删除该行，含别名 → 抛错。
//   - 其余 export const/let/var/function/class → 去掉行首 `export ` 关键字。
//   - 注释行（// 与 /* */，含跨行块注释）内的 export/import 字样原样保留，不参与转换。
import path from 'node:path'

// 单行 namespace import：`import * as ns from './x'`（specifier 须为相对路径）。
export const IMPORT_NAMESPACE = /^\s*import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];?\s*$/
// 单行相对 named/default import：`import { a, b } from './x'`、`import def from './x'`。
export const IMPORT_NAMED_REL = /^\s*import\s+[^'"]*from\s*['"]\.\.?\/[^'"]*['"];?\s*$/
// 副作用相对 import：`import './x'`。
export const IMPORT_SIDE_EFFECT = /^\s*import\s*['"]\.\.?\/[^'"]*['"];?\s*$/
// 任何尚未被上述规则剥离的 import 行（多行 import 首行、非相对 import 等）。
export const IMPORT_RESIDUAL = /^\s*import\b/

// export 列表：`export { a, b as c }`。
export const EXPORT_LIST = /^\s*export\s*\{([^}]*)\}\s*;?\s*$/
// export 声明（用于提取导出名）：`export [async ]const/let/var/function/class name`。
export const EXPORT_DECL = /^\s*export\s+(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/
// 项目不支持的 export 形态，须 fail-fast。
export const EXPORT_DEFAULT = /^\s*export\s+default\b/
export const EXPORT_REEXPORT_STAR = /^\s*export\s+\*\s*from\b/
export const EXPORT_REEXPORT_LIST = /^\s*export\s*\{[^}]*\}\s*from\b/

// 解析 export 列表体为条目：{ local, exported, aliased }。
function parseExportList(body) {
  const entries = []
  for (const part of body.split(',')) {
    const entry = part.trim()
    if (!entry) continue
    const alias = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(entry)
    if (alias) entries.push({ local: alias[1], exported: alias[2], aliased: true })
    else entries.push({ local: entry, exported: entry, aliased: false })
  }
  return entries
}

// 相对 specifier 解析为目标文件路径（相对 file 所在目录，posix 语义）。
function resolveSpecifier(file, specifier) {
  return path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier))
}

// 从源码提取导出名（供 build.mjs 内联 namespace import 时使用）。
export function exportedNames(src) {
  const names = []
  let m
  const declRe = /^\s*export\s+(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm
  while ((m = declRe.exec(src))) names.push(m[1])
  const listRe = /^\s*export\s*\{([^}]*)\}\s*;?\s*$/gm
  while ((m = listRe.exec(src))) {
    for (const part of m[1].split(',')) {
      const entry = part.trim()
      if (!entry) continue
      const alias = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(entry)
      names.push(alias ? alias[2] : entry)
    }
  }
  return names
}

/**
 * 转换单个源码文件。
 * @param {string} src 源码文本
 * @param {string} file 文件相对路径（如 'src/controller.mjs'），用于解析相对 specifier 与报错定位
 * @param {string} fileName 文件名（如 'client.mjs'），用于识别 client 入口
 * @param {(target: string) => string[] | undefined} [resolveExports] 解析目标文件导出名，namespace import 内联必需
 * @returns {string} 转换后的源码
 */
export function transformSource(src, file, fileName, resolveExports) {
  const isClient = fileName === 'client.mjs' || (fileName == null && path.posix.basename(file) === 'client.mjs')
  const out = []
  let inBlockComment = false

  for (const line of src.split('\n')) {
    // 块注释内（含跨行）：原样保留，直到行内含 `*/` 结束。
    if (inBlockComment) {
      out.push(line)
      if (line.includes('*/')) inBlockComment = false
      continue
    }
    const trimmed = line.trim()
    // 行注释：原样保留。
    if (trimmed.startsWith('//')) {
      out.push(line)
      continue
    }
    // 块注释起始（单行或跨行）。
    if (trimmed.startsWith('/*')) {
      out.push(line)
      if (!trimmed.includes('*/')) inBlockComment = true
      continue
    }

    // 1) namespace import（须为相对路径）→ 内联为 const ns = { ... }。
    const ns = IMPORT_NAMESPACE.exec(line)
    if (ns) {
      const specifier = ns[2]
      if (!specifier.startsWith('.')) {
        throw new Error(`transform(${file}): 非相对 namespace import「${line.trim()}」`)
      }
      if (typeof resolveExports !== 'function') {
        throw new Error(`transform(${file}): 缺少 resolveExports 以内联 namespace import「${line.trim()}」`)
      }
      const names = resolveExports(resolveSpecifier(file, specifier))
      if (!Array.isArray(names)) {
        throw new Error(`transform(${file}): 未解析 namespace import「${line.trim()}」`)
      }
      out.push(`const ${ns[1]} = { ${names.join(', ')} }`)
      continue
    }

    // 2) 单行相对 named/default import 与副作用 import → 剥离。
    if (IMPORT_NAMED_REL.test(line) || IMPORT_SIDE_EFFECT.test(line)) continue

    // 3) 残留 import（多行 import 残片、非相对 import）→ fail-fast。
    if (IMPORT_RESIDUAL.test(line)) {
      throw new Error(`transform(${file}): 残留 import 行「${line.trim()}」`)
    }

    // 4) 项目不支持的 export 形态 → fail-fast。
    if (EXPORT_DEFAULT.test(line)) {
      throw new Error(`transform(${file}): 不支持 export default「${line.trim()}」`)
    }
    if (EXPORT_REEXPORT_STAR.test(line) || EXPORT_REEXPORT_LIST.test(line)) {
      throw new Error(`transform(${file}): 不支持 re-export「${line.trim()}」`)
    }

    // 5) export 列表。
    const em = EXPORT_LIST.exec(line)
    if (em) {
      const entries = parseExportList(em[1])
      if (isClient) {
        out.push(`return { ${entries.map((e) => (e.aliased ? `${e.exported}: ${e.local}` : e.local)).join(', ')} }`)
      } else {
        if (entries.some((e) => e.aliased)) {
          throw new Error(`transform(${file}): 非 client 不支持别名导出「${line.trim()}」`)
        }
        out.push('') // 无别名列表：删除该行（符号已在本作用域内联定义）。
      }
      continue
    }

    // 6) 其余 export const/let/var/function/class（含 async）→ 去掉行首 `export `。
    out.push(line.replace(/^(\s*)export\s+/, '$1'))
  }

  return out.join('\n')
}
