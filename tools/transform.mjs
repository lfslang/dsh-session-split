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
    if (/^type\s+/.test(entry)) throw new Error(`transform: 不支持 type 导出条目「${entry}」`)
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

// 去掉字符串与注释，仅保留代码骨架（保留换行），供导出/导入静态扫描使用。
function stripCommentsAndStrings(src) {
  let out = ''
  let mode = null
  let i = 0
  const n = src.length
  while (i < n) {
    const ch = src[i]
    const next = src[i + 1]
    if (mode === 'line') {
      if (ch === '\n') { mode = null; out += '\n' } else out += ' '
      i += 1
      continue
    }
    if (mode === 'block') {
      if (ch === '*' && next === '/') { out += '  '; i += 2; mode = null } else { out += ch === '\n' ? '\n' : ' '; i += 1 }
      continue
    }
    if (mode === 'single' || mode === 'double' || mode === 'template') {
      if (ch === '\\') { out += '  '; i += 2; continue }
      const end = mode === 'single' ? "'" : (mode === 'double' ? '"' : '`')
      if (ch === end) { mode = null; out += ' '; i += 1; continue }
      out += ch === '\n' ? '\n' : ' '
      i += 1
      continue
    }
    if (ch === '/' && next === '/') { mode = 'line'; out += '  '; i += 2; continue }
    if (ch === '/' && next === '*') { mode = 'block'; out += '  '; i += 2; continue }
    if (ch === "'") { mode = 'single'; out += ' '; i += 1; continue }
    if (ch === '"') { mode = 'double'; out += ' '; i += 1; continue }
    if (ch === '`') { mode = 'template'; out += ' '; i += 1; continue }
    out += ch
    i += 1
  }
  return out
}

function splitTopLevelCommas(text) {
  const parts = []
  let depth = 0
  let current = ''
  for (const ch of text) {
    if (ch === '(' || ch === '[' || ch === '{') depth += 1
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1)
    if (ch === ',' && depth === 0) { parts.push(current); current = ''; continue }
    current += ch
  }
  parts.push(current)
  return parts
}

// 提取导出绑定 { exported, local }（供 namespace import 内联与 exportedNames 共用）。
export function exportedBindings(src) {
  const code = stripCommentsAndStrings(src)
  const bindings = []
  let m
  const declRe = /^[ \t]*export\s+(?:async\s+)?(const|let|var|function|class)\s+(.+)$/gm
  while ((m = declRe.exec(code))) {
    const kind = m[1]
    const rest = m[2]
    if (kind === 'const' || kind === 'let' || kind === 'var') {
      for (const part of splitTopLevelCommas(rest)) {
        const name = /^\s*([A-Za-z_$][\w$]*)/.exec(part)
        if (name) bindings.push({ exported: name[1], local: name[1] })
      }
    } else {
      const name = /^\s*([A-Za-z_$][\w$]*)/.exec(rest)
      if (name) bindings.push({ exported: name[1], local: name[1] })
    }
  }
  const listRe = /^[ \t]*export\s*\{([^}]*)\}[ \t]*;?[ \t]*$/gm
  while ((m = listRe.exec(code))) {
    for (const entry of parseExportList(m[1])) {
      if (entry.aliased) bindings.push({ exported: entry.exported, local: entry.local })
      else bindings.push({ exported: entry.exported, local: entry.local })
    }
  }
  return bindings
}

// 从源码提取导出名（供 build.mjs 内联 namespace import 时使用）。
export function exportedNames(src) {
  return exportedBindings(src).map(b => b.exported)
}

// 返回源码中相对 import 解析后的目标文件（构建 ORDER 校验用）。
export function relativeImportTargets(src, file) {
  const targets = []
  let inBlock = false
  for (const line of src.split('\n')) {
    if (inBlock) { if (line.includes('*/')) inBlock = false; continue }
    const t = line.trim()
    if (t.startsWith('//')) continue
    if (t.startsWith('/*')) { if (!t.includes('*/')) inBlock = true; continue }
    const m = /^\s*import\b[^'"]*from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/.exec(line)
    if (!m) continue
    const spec = m[1] || m[2]
    if (spec && spec.startsWith('.')) targets.push(resolveSpecifier(file, spec))
  }
  return targets
}

// 标记位于多行模板字符串内部的源码行下标（0 基），这些行必须原样保留。
function templateInteriorLines(src) {
  const lines = new Set()
  let mode = null
  let inTemplate = false
  let line = 0
  let i = 0
  const n = src.length
  while (i < n) {
    const ch = src[i]
    const next = src[i + 1]
    if (ch === '\n') { line += 1; if (inTemplate) lines.add(line); mode = mode === 'line' ? null : mode; i += 1; continue }
    if (mode === 'line') { i += 1; continue }
    if (mode === 'block') { if (ch === '*' && next === '/') { mode = null; i += 2 } else i += 1; continue }
    if (mode === 'single' || mode === 'double') {
      if (ch === '\\') { i += 2; continue }
      const end = mode === 'single' ? "'" : '"'
      if (ch === end) mode = null
      i += 1
      continue
    }
    if (inTemplate) {
      if (ch === '\\') { i += 2; continue }
      if (ch === '`') inTemplate = false
      i += 1
      continue
    }
    if (ch === '/' && next === '/') { mode = 'line'; i += 2; continue }
    if (ch === '/' && next === '*') { mode = 'block'; i += 2; continue }
    if (ch === "'") { mode = 'single'; i += 1; continue }
    if (ch === '"') { mode = 'double'; i += 1; continue }
    if (ch === '`') { inTemplate = true; i += 1; continue }
    i += 1
  }
  return lines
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
  const templateLines = templateInteriorLines(src)
  const lines = src.split('\n')

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex]
    if (templateLines.has(lineIndex)) {
      out.push(line)
      continue
    }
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
      const parts = names.map((name) => {
        if (typeof name === 'string') return name
        if (!name || typeof name !== 'object') return ''
        return name.exported === name.local ? name.local : `${name.exported}: ${name.local}`
      }).filter(Boolean)
      out.push(`const ${ns[1]} = { ${parts.join(', ')} }`)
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
    if (/^\s*export\s*\{/.test(line) && !EXPORT_LIST.test(line)) {
      throw new Error(`transform(${file}): 多行 export 列表需改为单行或手工处理「${line.trim()}」`)
    }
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
