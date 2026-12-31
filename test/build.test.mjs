import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import vm from 'node:vm'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8')

// 构建产物必须在测试前生成；tools/build.mjs 缺失时此处抛错（红灯）。
execSync('node tools/build.mjs', { cwd: ROOT, stdio: 'pipe' })

test('清单字段完整且资源文件存在', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.name, 'dsh-session-split')
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/)
  assert.equal(pkg.private, undefined, 'npm 发布包不得设置 private')
  assert.equal(pkg.license, 'MIT')
  assert.ok(pkg.engines?.dsh, 'engines.dsh 须声明 DSH 兼容范围')
  assert.ok(Array.isArray(pkg.keywords) && pkg.keywords.length > 0, 'keywords 须存在')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.icon, './icon.svg')
  assert.equal(pkg.main, 'index.js')
  assert.ok(pkg.exports['.'], 'exports 须含 "."')
  assert.ok(pkg.exports['./client'], 'exports 须含 "./client"')
  assert.ok(pkg.exports['./locale/*.json'], 'exports 须含 "./locale/*.json"')
  assert.ok(pkg.exports['./icon'], 'exports 须含 "./icon"')
  assert.ok(pkg.exports['./package.json'], 'exports 须含 "./package.json"')
  for (const f of ['index.js', 'lib/client.js', 'cordis.patch.yml', 'icon.svg', 'docs/images', 'docs/preview.svg', 'GUIDE.zh.md', 'VERSION_LOG.md', 'README.md', 'README.zh.md', 'LICENSE']) {
    assert.ok(pkg.files.includes(f), `files 须含 ${f}`)
  }
  assert.ok(pkg.files.includes('locale/*.json'), 'files 须含 locale/*.json')
  assert.equal(pkg.dsh.manifestVersion, 1)
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  for (const dep of [
    '@deepseek-ai/dsh-client-ui-conversation',
    '@deepseek-ai/dsh-client-ui-session',
    '@deepseek-ai/dsh-client-ui-workspace',
    '@deepseek-ai/dsh-client-locale',
  ]) {
    assert.ok(pkg.dsh.client.inject.includes(dep), `inject 须含 ${dep}`)
  }
  assert.ok(pkg.scripts.build, 'scripts.build 须存在')
  assert.ok(pkg.scripts.test.includes('--test'), 'scripts.test 须用 node --test')
  assert.ok(pkg.engines?.node, 'engines.node 须存在')

  for (const p of [
    'index.js',
    'cordis.patch.yml',
    'locale/en.json',
    'locale/zh.json',
    'icon.svg',
    'docs/preview.svg',
    'docs/images/overview-zh.png',
    'docs/images/overview-en.png',
    'docs/images/theme-dark-zh.png',
    'docs/images/theme-dark-en.png',
    'docs/images/active-focus-zh.png',
    'docs/images/active-focus-en.png',
    'docs/images/header-buttons-zh.png',
    'docs/images/header-buttons-en.png',
    'docs/images/session-picker-zh.png',
    'docs/images/session-picker-en.png',
    'docs/images/workspace-picker-zh.png',
    'docs/images/workspace-picker-en.png',
    'docs/images/rename-zh.png',
    'docs/images/rename-en.png',
    'docs/images/empty-pane-zh.png',
    'docs/images/empty-pane-en.png',
    'docs/images/status-zh.png',
    'docs/images/status-en.png',
    'docs/images/split-menu-zh.png',
    'docs/images/split-menu-en.png',
    'docs/images/focus-alert-zh.png',
    'docs/images/focus-alert-en.png',
    'docs/images/composer-zh.png',
    'docs/images/composer-en.png',
    'docs/images/focus-mode-zh.png',
    'docs/images/focus-mode-en.png',
    'docs/images/focus-exit-zh.png',
    'docs/images/focus-exit-en.png',
    'docs/images/split-add-zh.png',
    'docs/images/split-add-en.png',
    'docs/images/split-merge-zh.png',
    'docs/images/split-merge-en.png',
    'README.md',
    'README.zh.md',
    'GUIDE.zh.md',
    'VERSION_LOG.md',
    'video/script.zh.md',
    'video/voiceover.zh.txt',
    'video/subtitles.zh.srt',
    'video/images/scene-01.png',
    'video/images/scene-14.png',
    'LICENSE',
    'lib/client.js',
  ]) {
    assert.ok(existsSync(path.join(ROOT, p)), `${p} 必须存在`)
  }

  const patch = read('cordis.patch.yml')
  assert.match(patch, /-\s*insert:/)
  assert.match(patch, /id:\s*session-split/)
  assert.match(patch, /name:\s*dsh-session-split/)

  const index = read('index.js')
  assert.match(index, /export function apply\(ctx\)/)
  assert.match(index, /export const inject\s*=\s*\[\]/)
})

test('双语文案 meta 完整且描述覆盖关键能力', () => {
  const zh = JSON.parse(read('locale/zh.json'))
  const en = JSON.parse(read('locale/en.json'))
  for (const [lang, meta] of [['zh', zh], ['en', en]]) {
    assert.ok(meta.meta?.title, `${lang}.meta.title 须存在`)
    assert.ok(meta.meta?.description, `${lang}.meta.description 须存在`)
    assert.equal(meta.meta.detail, lang === 'en' ? 'README.md' : 'README.zh.md', `${lang}.meta.detail 须指向对应语言 README`)
  }
  assert.equal(zh.meta.title, 'DSH分屏插件')
  assert.equal(en.meta.title, 'DSH Split View')
  for (const kw of ['分屏', '输入框', '激活', '状态', '监控']) {
    assert.ok(zh.meta.description.includes(kw), `zh.description 须覆盖「${kw}」`)
  }
  for (const kw of ['split', 'shared', 'active', 'status', 'monitor']) {
    assert.ok(en.meta.description.toLowerCase().includes(kw), `en.description 须覆盖「${kw}」`)
  }
})

test('build 产物自包含且通过 node --check', () => {
  const out = read('lib/client.js')
  assert.match(out, /window\.__ModuleLoader__\.load/)
  assert.match(out, /id:\s*'dsh-session-split'/)
  assert.match(out, /function apply/)
  assert.doesNotMatch(out, /(?:^|\n)\s*import\s/m, '产物不得残留 import')
  assert.doesNotMatch(out, /from\s+['"]\./, '产物不得残留相对 import')
  assert.doesNotMatch(out, /\bexport\s/, '产物不得残留 export 前缀')
  assert.doesNotMatch(out, /require\(['"]@deepseek-ai\/dsh-client-ui/, '产物不得 require dsh-client-ui 包')
  execSync(`node --check ${JSON.stringify(path.join(ROOT, 'lib/client.js'))}`, { stdio: 'pipe' })
})

test('factory 返回 { inject, apply }（vm 冒烟）', () => {
  const code = read('lib/client.js')
  let factory = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(mod) {
          assert.equal(mod.id, 'dsh-session-split')
          factory = mod.factory
        },
      },
    },
  }
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox)
  assert.equal(typeof factory, 'function', 'factory 必须存在')
  const result = factory(() => ({}))
  assert.ok(result && typeof result === 'object', 'factory 必须返回对象')
  assert.ok(Array.isArray(result.inject), '返回对象须含 inject 数组')
  assert.equal(typeof result.apply, 'function', '返回对象须含 apply 函数')
})

test('icon.svg 是合法 SVG', () => {
  const svg = read('icon.svg')
  assert.match(svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.match(svg, /viewBox="0 0 256 256"/)
  assert.match(svg, /<\/svg>\s*$/)
  assert.ok(!/<script/i.test(svg), 'icon 不得含 script')
})

test('README 引用的图片都存在且为新版单功能标注图', () => {
  for (const doc of ['README.zh.md', 'README.md']) {
    const text = read(doc)
    const refs = [...text.matchAll(/!\[[^\]]*\]\((docs\/images\/[^)]+)\)/g)].map(m => m[1])
    assert.ok(refs.length >= 16, `${doc} 须引用 >=16 张界面标注图`)
    for (const p of refs) assert.ok(existsSync(path.join(ROOT, p)), `${doc} 引用的图片不存在: ${p}`)
    assert.ok(!/live-/.test(text), `${doc} 不得引用实机截图素材`)
  }
})


test('新手指南与视频素材包完整（14 镜头图文 + 口播 + 字幕）', () => {
  const script = read('video/script.zh.md')
  const srt = read('video/subtitles.zh.srt')
  for (let i = 1; i <= 14; i += 1) {
    const n = String(i).padStart(2, '0')
    assert.ok(script.includes(`images/scene-${n}.png`), `脚本须引用 scene-${n}.png`)
    assert.ok(existsSync(path.join(ROOT, `video/images/scene-${n}.png`)), `缺少 video/images/scene-${n}.png`)
    assert.ok(srt.includes(`${i}\n`), `SRT 须包含镜头 ${i}`)
  }
  const guide = read('GUIDE.zh.md')
  for (const section of ['安装与确认启用', '5 分钟快速上手', '聚焦模式', '常见问题', '新人练习清单']) {
    assert.ok(guide.includes(section), `新手指南须包含「${section}」`)
  }
})


test('新手指南引用完整的 16 张中文界面标注图且文件存在', () => {
  const guide = read('GUIDE.zh.md')
  const refs = [...guide.matchAll(/!\[[^\]]*\]\((docs\/images\/[^)]+)\)/g)].map(m => m[1])
  assert.ok(refs.length >= 16, '新手指南须引用 >=16 张界面标注图')
  for (const p of refs) assert.ok(existsSync(path.join(ROOT, p)), `新手指南引用的图片不存在: ${p}`)
  for (const name of ['overview-zh.png','theme-dark-zh.png','active-focus-zh.png','header-buttons-zh.png','session-picker-zh.png','workspace-picker-zh.png','rename-zh.png','hero-new-zh.png','status-zh.png','split-menu-zh.png','focus-alert-zh.png','composer-zh.png','native-focus-zh.png','return-button-zh.png','split-add-zh.png','split-merge-zh.png']) {
    assert.ok(guide.includes(`docs/images/${name}`), `新手指南缺少截图引用: ${name}`)
  }
})


test('版本迭代日志覆盖 CHANGELOG 全部版本并含当前发布说明', () => {
  const changelog = read('CHANGELOG.md')
  const versions = [...changelog.matchAll(/^## (\d+\.\d+\.\d+)\s*—/gm)].map(m => m[1])
  const log = read('VERSION_LOG.md')
  assert.ok(versions.length >= 90, 'CHANGELOG 须包含全部历史版本')
  for (const v of versions) assert.ok(log.includes(`### v${v} —`), `VERSION_LOG 缺少版本 v${v}`)
  const pkgVersion = JSON.parse(read('package.json')).version
  assert.ok(log.includes(`## 当前版本发布说明（v${pkgVersion}）`), '版本日志须包含当前发布说明')
  assert.ok(log.includes('composerTailHeight'), '当前发布说明须说明输入框底部锚定修复')
  assert.ok(log.includes('v0.1.0'), '版本日志须覆盖首版 v0.1.0')
})
