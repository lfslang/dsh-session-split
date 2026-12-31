import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import vm from 'node:vm'
import { LOCALES } from '../src/locales.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8')

// 先构建再断言；与 build.test 并发时依赖 tools/build.mjs 的原子 rename 保证读到完整文件。
execSync('node tools/build.mjs', { cwd: ROOT, stdio: 'pipe' })

function fakeReact() {
  return {
    createElement(type, props, ...children) { return { type, props: props || {}, children } },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
    useEffect() {},
    useLayoutEffect() {},
    useRef(initial) { return { current: initial } },
    useMemo(fn) { return fn() },
    useCallback(fn) { return fn },
    memo(component, compare) {
      const wrapped = (props) => component(props)
      wrapped.__memo = { compare }
      return wrapped
    },
  }
}

function loadBundle(matches = false) {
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
      matchMedia: () => ({ matches }),
      innerHeight: 900,
      addEventListener() {},
      removeEventListener() {},
      __dshSessionTabs: { snapshot: () => ({ enabled: false }), enable() {} },
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
    console,
  }
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox)
  assert.equal(typeof factory, 'function', 'factory 必须存在')
  return { factory, sandbox }
}

function newCalls() {
  return { locale: [], effects: [], inject: [], register: [], cleanups: [], disposed: 0 }
}

function makeFakeCtx(calls) {
  const sessionsList = {
    getSnapshot: () => ({ ids: [], byId: {}, phase: 'pending' }),
    subscribe: () => () => {},
  }
  const workspacesList = {
    getSnapshot: () => ({ items: [], archivedSessionIds: [] }),
    subscribe: () => () => {},
  }
  return {
    locale: {
      register: (ns, dict) => {
        calls.locale.push([ns, dict])
        return () => {}
      },
    },
    sessions: { list: sessionsList, retain: () => ({ release() {} }) },
    uiWorkspace: { openSession() {} },
    workspaces: { list: workspacesList },
    slots: {
      inject: (key, cb) => {
        calls.inject.push(key)
        const disposer = cb()
        return () => {
          calls.disposed += 1
          try { disposer?.() } catch {}
        }
      },
      register: (spec, component) => {
        calls.register.push([spec, component])
        return () => {}
      },
    },
    effect: (fn, label) => {
      calls.effects.push(label)
      const cleanup = fn()
      if (typeof cleanup === 'function') calls.cleanups.push(cleanup)
      return () => {}
    },
    logger: { warn() {} },
  }
}

test('构建产物包含 Task 4 全部静态标记且仅 require react', () => {
  const out = read('lib/client.js')
  for (const marker of [
    'data-conversation-content',
    'data-composer-seat',
    'dss-vline',
    'dss-hline',
    'dss-vhandle',
    'dss-hhandle',
    'session-split.pane',
    'priority: -1',
    'conversation.content',
    '__dshSessionTabs',
    'dsw-alias-',
    'ctx.locale.register',
    'conversation.session.header.utilities',
    'session-split-toggle',
    'dss-toggle-button',
    'data-takeover',
    'data-dock',
    '--dss-band-top',
    'data-chain-overlay-fallback="conversation.composer"',
    '.dss-status',
    '.dss-status[data-status="running"]',
    '.dss-status[data-status="pending"]',
    '.dss-status[data-status="done"]',
    '●',
    '✓',
    '.dss-root[data-takeover="true"][data-dock="top"]',
    'data-header-style',
    'dss-style-select',
    'setHeaderStyle',
    'headerStyle',
    'styleBar',
    'styleUnderline',
    'styleCard',
    'stylePill',
    'styleMinimal',
    'var(--dsw-elevation-soft)',
    'color-mix(in srgb, var(--dsw-alias-label-primary) 6%, var(--dsw-alias-bg-base))',
    'var(--dss-split-space',
    'shouldDockTop',
    'setInputHeight',
    'inputHeight',
    'dss-height-slider',
    'data-composer-card',
    'data-input-scroll',
    '--dss-composer-h',
    'overflow-y: visible',
    'overscroll-behavior: contain',
    '.dss-picker-btn',
    '.dss-picker-title',
    '.dss-picker-search',
    'data-current',
    'searchSessions',
    'dss-picker-icon',
    "'.dss-menu, .dss-split-button, .dss-picker, .dss-picker-btn, .dss-rename'",
    '.dss-title',
  ]) {
    assert.ok(out.includes(marker), `lib/client.js 须含 ${marker}`)
  }
  assert.match(
    out,
    /\.dss-space\s*\{[^}]*margin-bottom:\s*calc\(var\(--dss-composer-h,\s*140px\)\s*\+\s*var\(--dss-composer-headroom,\s*10px\)\s*\+\s*var\(--dss-composer-extra,\s*0px\)\)/,
    '.dss-space 须按全局输入框高度 + 10px 顶部余量保留底部空间',
  )
  assert.doesNotMatch(
    out,
    /\.dss-space::after\s*\{/,
    '不得再用脱离圆角矩形的直线渐变带（.dss-space::after）绘制上沿阴影',
  )
  assert.match(
    out,
    /\.dss-root\s*\{[^}]*--dss-composer-headroom:\s*10px/,
    '.dss-root 须定义 10px 输入区顶部余量变量',
  )
  assert.match(
    out,
    /\.dss-root\s*\{[^}]*--dss-composer-extra:\s*0px/,
    '.dss-root 须定义动态输入区余量变量 --dss-composer-extra: 0px',
  )
  assert.match(
    out,
    /\.dss-root\s*\{[^}]*--dss-composer-tail:\s*12px/,
    '.dss-root 须定义输入区底部留白变量 --dss-composer-tail: 12px，保持既有底部基线',
  )
  assert.match(
    out,
    /\.dss-pane\[data-active="true"\]\s+\[data-composer-seat\]\s*\{[^}]*justify-content:\s*flex-end[^}]*padding-bottom:\s*var\(--dss-composer-tail,\s*12px\)/s,
    'composer seat 须底部锚定并保留下方留白，内容增长时只向上扩展',
  )
  assert.match(
    out,
    /\.dss-root\[data-takeover="true"\]\s+\.dss-pane\[data-active="true"\]\s+\[data-composer-seat\]\s*\{[^}]*height:\s*auto[^}]*padding-top:\s*0[^}]*justify-content:\s*flex-start[^}]*padding-bottom:\s*0|height:\s*auto[^}]*padding-top:\s*0[^}]*padding-bottom:\s*0[^}]*justify-content:\s*flex-start/s,
    'takeover 输入区须保持全量高度、清除顶部/底部留白并恢复顶部锚定',
  )
  assert.doesNotMatch(
    out,
    /:not\(\[data-takeover="true"\]\)\s*\.dss-space/,
    '不得在 takeover 模式下移除 .dss-space 底部留白',
  )
  assert.match(
    out,
    /\.dss-pane\[data-active="true"\]\s+\[data-composer-seat\]\s*\{[^}]*height:\s*calc\(var\(--dss-composer-h,\s*140px\)\s*\+\s*var\(--dss-composer-headroom,\s*10px\)\s*\+\s*var\(--dss-composer-extra,\s*0px\)\)[^}]*padding-top:\s*var\(--dss-composer-headroom,\s*10px\)/,
    '激活格普通输入区高度须含 10px 顶部余量并以 padding-top 下推内容（卡片位置不变）',
  )
  assert.match(
    out,
    /\.dss-root\[data-takeover="true"\]\s+\.dss-pane\[data-active="true"\]\s+\[data-composer-seat\]\s*\{[^}]*height:\s*auto[^}]*padding-top:\s*0/,
    'takeover 输入区须保持全量高度（height:auto）且清除顶部余量 padding',
  )
  assert.match(
    out,
    /\[data-composer-card\]\s*\{[^}]*min-height:\s*calc\(var\(--dss-composer-h,\s*140px\)\s*-\s*48px\)/,
    '输入卡片高度须随全局输入框高度统一变化',
  )
  assert.match(out, /\[data-input-scroll\]\s*\{[^}]*flex:\s*1 1 auto/, '输入滚动区须填充卡片')
  assert.doesNotMatch(out, /composerHeightRef/, '不得再按激活格动态保存输入框高度')
  assert.doesNotMatch(out, /nextComposerHeight/, '不再使用 nextComposerHeight')
  assert.doesNotMatch(out, /\blet lastComposerH\b/, '不得保留 effect 内局部高度变量')
  assert.match(out, /\.dss-toolbar\s*\{[^}]*position:\s*absolute/, '.dss-toolbar 须绝对定位浮动')
  assert.match(out, /\.dss-pane\s*\{[^}]*background:\s*var\(--dsw-alias-bg-base\)/, '窗格基础背景须为 bg-base')
  assert.doesNotMatch(out, /^[ \t]*\.dss-pane\s*\{[^}]*border:/m, '基础 pane 不得设置卡片边框')
  assert.doesNotMatch(out, /^[ \t]*\.dss-pane\s*\{[^}]*border-radius:/m, '基础 pane 不得设置卡片圆角')
  assert.match(
    out,
    /\.dss-pane-header\s*\{[^}]*background:\s*var\(--dsw-alias-bg-base\)/,
    '基础窗格标题栏背景须为 bg-base',
  )
  assert.match(
    out,
    /\.dss-pane-header\s*\{[^}]*color:\s*var\(--dsw-alias-label-primary\)/,
    '基础窗格标题栏前景须使用 label-primary',
  )
  assert.match(out, /\.dss-title\s*\{[^}]*background:\s*transparent/, '基础标题背景须透明')
  assert.match(out, /\.dss-title\s*\{[^}]*border:\s*none/, '基础标题不得有边框')
  assert.match(out, /\.dss-title\s*\{[^}]*border-radius:\s*0\b/, '基础标题不得有圆角')
  assert.match(
    out,
    /\.dss-title\s*\{[^}]*color:\s*var\(--dsw-alias-label-primary\)/,
    '基础标题前景须使用 label-primary',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="bar"\]\s+\.dss-pane\[data-active="true"\]\s+\.dss-pane-header\s*\{[^}]*background:\s*color-mix\(in srgb,\s*var\(--dsw-alias-state-business-primary\)\s*8%,\s*var\(--dsw-alias-bg-base\)\)/,
    'bar 变体激活标题栏须用 8% 业务色混合底',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="bar"\]\s+\.dss-pane\[data-active="true"\]\s+\.dss-pane-header\s*\{[^}]*box-shadow:\s*inset 3px 0 0 0 var\(--dsw-alias-state-business-primary\)/,
    'bar 变体激活标题栏须有左侧 3px 业务色条',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="bar"\]\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*box-shadow:\s*inset 0 0 0 1px var\(--dss-frame-line\),\s*var\(--dss-float-rim\),\s*var\(--dss-float-shadow\)/,
    'bar 变体激活 pane 须画 1px 白色边框并叠加整格浮动阴影',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="underline"\]\s+\.dss-pane\[data-active="true"\]\s+\.dss-title\s*\{[^}]*box-shadow:\s*inset 0 -2px 0 0 var\(--dsw-alias-state-business-primary\)/,
    'underline 变体激活标题须有业务色底线',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="underline"\]\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*box-shadow:\s*inset 0 0 0 1px var\(--dss-frame-line\),\s*var\(--dss-float-rim\),\s*var\(--dss-float-shadow\)/,
    'underline 变体激活 pane 须画 1px 白色边框并叠加整格浮动阴影',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="card"\]\s+\.dss-pane\s*\{[^}]*border:\s*2px solid var\(--dsw-alias-bg-base\)[^}]*border-radius:\s*8px/,
    'card 变体须有 2px bg-base 边框与 8px 圆角',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="card"\]\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*box-shadow:\s*var\(--dss-float-rim\),\s*var\(--dss-float-shadow\)/,
    'card 变体激活 pane 须有顶部高光与浮起阴影（蓝色边框由 ::after 圆角框绘制）',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="card"\]\s+\.dss-pane\[data-active="true"\]::after\s*\{[^}]*content:\s*''[^}]*position:\s*absolute[^}]*top:\s*0[^}]*border:\s*3px solid var\(--dss-frame-line\)[^}]*border-radius:\s*8px/,
    'card 变体激活格须用 ::after 绘制包含标题的整格 3px 白色圆角边框',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="card"\]\s+\.dss-pane-header\s*\{[^}]*background:\s*color-mix\(in srgb,\s*var\(--dsw-alias-label-primary\)\s*6%,\s*var\(--dsw-alias-bg-base\)\)/,
    'card 变体标题栏须为 6% label-primary 浅灰底',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="card"\]\s+\.dss-pane-header\s*\{[^}]*box-shadow:\s*inset 0 -1px 0 0 var\(--dsw-alias-state-business-primary\)/,
    'card 变体每个窗格标题栏须常驻底部 1px 业务色细线（不随激活变化）',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="card"\]\s+\.dss-pane\[data-active="true"\]\s+\.dss-pane-header\s*\{[^}]*box-shadow:\s*none/,
    'card 激活标题栏不单独画底边（顶边由 ::after 白色圆角框提供）',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="pill"\]\s+\.dss-title\s*\{[^}]*height:\s*24px[^}]*border-radius:\s*999px/,
    'pill 变体标题须为 24px 高 999px 圆角胶囊',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="pill"\]\s+\.dss-title\s*\{[^}]*background:\s*color-mix\(in srgb,\s*var\(--dsw-alias-label-primary\)\s*8%,\s*var\(--dsw-alias-bg-base\)\)/,
    'pill 变体非激活胶囊须用 8% label-primary 混合底',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="pill"\]\s+\.dss-pane\[data-active="true"\]\s+\.dss-title\s*\{[^}]*background:\s*var\(--dsw-alias-state-business-primary\)[^}]*color:\s*var\(--dsw-alias-label-on-color\)/,
    'pill 变体激活胶囊须用业务色底与 label-on-color 前景',
  )
  assert.doesNotMatch(
    out,
    /\.dss-root\[data-header-style="pill"\]\s+\.dss-pane\[data-active="true"\]\s+\.dss-status\s*\{/,
    'pill 变体激活格不得覆盖状态徽章颜色（徽章已移出 title，颜色来自 data-status）',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="minimal"\]\s+\.dss-title\s*\{[^}]*color:\s*var\(--dsw-alias-label-secondary\)[^}]*font-size:\s*12px/,
    'minimal 变体非激活标题须为 12px label-secondary',
  )
  assert.match(
    out,
    /\.dss-root\[data-header-style="minimal"\]\s+\.dss-pane\[data-active="true"\]\s+\.dss-title\s*\{[^}]*font-size:\s*12px/,
    'minimal 变体激活标题须为 12px',
  )
  assert.match(
    out,
    /\.dss-status\[data-status="running"\]\s*\{[^}]*--dss-status-bg:\s*#ffd400[^}]*--dss-status-fg:\s*#1a1200/,
    'running 状态徽章须为正黄实底（#ffd400）配深色文字（#1a1200）',
  )
  assert.match(
    out,
    /\.dss-status\[data-status="pending"\]\s*\{[^}]*--dss-status-bg:\s*#e60012[^}]*--dss-status-fg:\s*#ffffff/,
    'pending 状态徽章须为正红实底（#e60012）配白色文字（#ffffff）',
  )
  assert.match(
    out,
    /\.dss-status\[data-status="done"\]\s*\{[^}]*--dss-status-bg:\s*#22c55e[^}]*--dss-status-fg:\s*#052e16/,
    'done 状态徽章须为正绿实底（#22c55e）配深绿文字（#052e16）',
  )
  assert.doesNotMatch(
    out,
    /\.dss-status\[data-status="running"\]\s*\{[^}]*var\(--dsw-alias-state-business-primary\)/,
    'running 徽章不得再用 business 蓝色',
  )
  assert.match(
    out,
    /\.dss-picker-btn\s*\{[^}]*color:\s*var\(--dsw-alias-label-secondary\)/,
    '选择器按钮须使用 label-secondary',
  )
  assert.match(
    out,
    /\.dss-picker-btn\s*\{[^}]*flex:\s*none/,
    '选择器按钮不得被压缩（flex: none）',
  )
  assert.doesNotMatch(
    out,
    /\.dss-picker-btn\s*\{[^}]*margin-left:\s*auto/,
    '选择器按钮不得再贴右（已移到标题左侧）',
  )
  assert.doesNotMatch(out, /\.dss-pending\b/, '不再有独立的 .dss-pending 徽标规则（pending 由状态徽章文字承载）')
  assert.doesNotMatch(out, /--dss-composer-max/, '不得保留 composer 限高变量')
  assert.doesNotMatch(out, /computeComposerMax/, '不得保留 computeComposerMax')
  assert.doesNotMatch(out, /\.dss-title-btn\b/, '标题不得再渲染为按钮')
  assert.doesNotMatch(out, /popupSelector[^\n]*dss-title-btn/, 'popupSelector 不得再包含标题')
  assert.doesNotMatch(
    out,
    /\.dss-pane\[data-active="true"\] \[data-conversation-scroll\][^}]*padding-bottom/,
    '不得用 scroll padding-bottom 为输入框预留空间',
  )
  assert.doesNotMatch(out, /require\(['"]@deepseek-ai\/dsh-client-ui-/, '不得 require dsh-client-ui 包')
  assert.doesNotMatch(
    out,
    /--dsw-alias-(?:border|bg|accent)(?![\w-])/,
    '不得使用占位主题 token（border/bg/accent）',
  )
  for (const token of [
    '--dsw-alias-bg-base',
    '--dsw-alias-border-l3',
    '--dsw-alias-state-business-primary',
    '--dsw-alias-interactive-bg-hover',
    '--dsw-alias-label-primary',
    '--dsw-alias-label-on-color',
    '--dsw-alias-label-tertiary',
  ]) {
    assert.ok(out.includes(token), `lib/client.js 须使用主题 token ${token}`)
  }
  execSync(`node --check ${JSON.stringify(path.join(ROOT, 'lib/client.js'))}`, { stdio: 'pipe' })
})

test('zh/en 字典 key 集合一致且覆盖 Task 4 必需 key', () => {
  assert.deepEqual(Object.keys(LOCALES.zh).sort(), Object.keys(LOCALES.en).sort(), 'zh/en key 集合须一致')
  for (const key of [
    'title',
    'split',
    'closeSplit',
    'resetLayout',
    'chooseSession',
    'searchSessions',
    'inputHeight',
    'headerStyle',
    'styleBar',
    'styleUnderline',
    'styleCard',
    'stylePill',
    'styleMinimal',
    'emptyPane',
    'pending',
    'running',
    'done',
    'clearPane',
    'dismissNotice',
    'splitHandle',
    'columnHandle',
    'rowHandle',
    'renderError',
    'inOtherPane',
  ]) {
    assert.ok(Object.hasOwn(LOCALES.zh, key), `zh 缺 ${key}`)
    assert.ok(Object.hasOwn(LOCALES.en, key), `en 缺 ${key}`)
    assert.equal(typeof LOCALES.zh[key], 'string')
    assert.equal(typeof LOCALES.en[key], 'string')
    assert.ok(LOCALES.zh[key].length > 0 && LOCALES.en[key].length > 0, `${key} 文案不能为空`)
  }
  assert.notEqual(LOCALES.zh.split, LOCALES.en.split)
  assert.equal(LOCALES.zh.emptyPane, '无会话（点{v}选择或点{plus}新建会话）')
  assert.equal(LOCALES.en.emptyPane, 'No session (click {v} to choose or {plus} to create a new session)')
  assert.equal(LOCALES.zh.done, '已完成')
  assert.equal(LOCALES.en.done, 'Done')
  assert.equal(LOCALES.zh.searchSessions, '搜索会话')
  assert.equal(LOCALES.en.searchSessions, 'Search sessions')
  assert.equal(LOCALES.zh.dismissNotice, '关闭提示')
  assert.equal(LOCALES.en.dismissNotice, 'Dismiss notice')
  assert.equal(LOCALES.zh.inputHeight, '输入框高度')
  assert.equal(LOCALES.en.inputHeight, 'Input height')
  assert.equal(LOCALES.zh.headerStyle, '标题样式')
  assert.equal(LOCALES.en.headerStyle, 'Header style')
  assert.equal(LOCALES.zh.styleBar, '左侧色条')
  assert.equal(LOCALES.en.styleBar, 'Accent bar')
  assert.equal(LOCALES.zh.styleUnderline, '底线标签')
  assert.equal(LOCALES.en.styleUnderline, 'Underline tab')
  assert.equal(LOCALES.zh.styleCard, '卡片标题条')
  assert.equal(LOCALES.en.styleCard, 'Card header')
  assert.equal(LOCALES.zh.stylePill, '胶囊标题')
  assert.equal(LOCALES.en.stylePill, 'Pill title')
  assert.equal(LOCALES.zh.styleMinimal, '状态点极简')
  assert.equal(LOCALES.en.styleMinimal, 'Minimal')
  assert.equal(LOCALES.zh.renderError, '渲染出错，已降级')
  assert.equal(LOCALES.en.renderError, 'Rendering failed, falling back')
  assert.equal(LOCALES.zh.inOtherPane, '已在其它格')
  assert.equal(LOCALES.en.inOtherPane, 'In another pane')
  const out = read('lib/client.js')
  assert.ok(out.includes('closeSplit') && out.includes('columnHandle'), '构建产物须内联字典')
})

test('vm factory 冒烟：返回 { inject, apply } 且 inject 含关键服务', () => {
  const { factory } = loadBundle()
  const required = []
  const result = factory((id) => {
    required.push(id)
    assert.equal(id, 'react', '只允许 require react')
    return fakeReact()
  })
  assert.deepEqual(required, ['react'])
  assert.ok(result && typeof result === 'object', 'factory 必须返回对象')
  assert.ok(Array.isArray(result.inject), '须含 inject 数组')
  for (const key of ['slots', 'sessions', 'uiWorkspace', 'workspaces', 'locale']) {
    assert.ok(result.inject.includes(key), `inject 须含 ${key}`)
  }
  assert.equal(typeof result.apply, 'function', 'apply 须为函数')
})

test('apply 注册 locale、两个槽位并遵循 controller 先于 onSlotChange 接线顺序', () => {
  const { factory } = loadBundle()
  const result = factory(() => fakeReact())
  const calls = newCalls()
  const ctx = makeFakeCtx(calls)

  result.apply(ctx)

  assert.equal(calls.locale.length, 1, '须注册一次 locale')
  assert.equal(calls.locale[0][0], 'session-split')
  assert.deepEqual(Object.keys(calls.locale[0][1]).sort(), ['en', 'zh'])
  assert.ok(calls.inject.includes('main'), '须 inject main')
  assert.ok(calls.inject.includes('session-split.pane'), '须 inject session-split.pane')

  const mainReg = calls.register.find(([spec]) => spec.name === 'main')
  assert.ok(mainReg, '须注册 main 覆盖')
  const [mainSpec, MainComp] = mainReg
  assert.equal(mainSpec.key, 'conversation')
  assert.equal(mainSpec.priority, -1)
  assert.equal(mainSpec.locale, 'session-split')
  const paneChild = mainSpec.children && mainSpec.children['session-split.pane']
  assert.ok(paneChild, 'main 覆盖须声明 session-split.pane 子槽位')
  assert.equal(paneChild.kind, 'single')
  assert.equal(paneChild.scope, 'session')
  assert.equal(typeof MainComp, 'function')
  assert.equal(typeof mainSpec.inject, 'function')
  const injected = mainSpec.inject()
  assert.ok(injected.hooks?.split, 'inject 须提供 hooks.split')
  assert.equal(typeof injected.hooks.split.getSnapshot, 'function')
  assert.equal(typeof injected.hooks.split.subscribe, 'function')
  for (const action of [
    'addVertical',
    'moveVertical',
    'setVertical',
    'removeVertical',
    'addHorizontal',
    'moveHorizontal',
    'removeHorizontal',
    'closeCell',
    'setCellSession',
    'activateCell',
    'resetLayout',
    'disable',
  ]) {
    assert.equal(typeof injected[action], 'function', `inject 缺 action ${action}`)
  }
  // 真实调用一次 action，确认构建产物里 controller 能正确访问 core 命名空间（非递归/未定义）
  injected.addVertical(0.3)
  assert.deepEqual(Array.from(injected.hooks.split.getSnapshot().vertical), [0.15, 0.3])
  injected.addHorizontal(0, 0.4)
  assert.deepEqual(Array.from(injected.hooks.split.getSnapshot().columns[0].splits), [0.4])
  const paneReg = calls.register.find(([spec]) => spec.name === 'session-split.pane')
  assert.ok(paneReg, '须注册 session-split.pane')
  assert.equal(typeof paneReg[1], 'function')

  // 常驻 header utilities 开关
  assert.ok(calls.inject.includes('conversation.session.header.utilities'), '须 inject header utilities')
  const toggleReg = calls.register.find(([spec]) => spec.name === 'conversation.session.header.utilities')
  assert.ok(toggleReg, '须常驻注册 conversation.session.header.utilities 开关')
  const [toggleSpec, ToggleComp] = toggleReg
  assert.equal(toggleSpec.id, 'session-split-toggle')
  assert.equal(toggleSpec.order, 50)
  assert.equal(toggleSpec.locale, 'session-split')
  assert.equal(typeof ToggleComp, 'function')
  assert.equal(typeof toggleSpec.inject, 'function')
  const toggleInjected = toggleSpec.inject()
  assert.ok(toggleInjected.hooks?.split, 'toggle inject 须提供 hooks.split')
  assert.equal(typeof toggleInjected.enable, 'function')
  const t = (key) => 'L:' + key
  const hidden = ToggleComp({ useSplit: selector => selector({ enabled: true }), enable: () => {}, t })
  assert.equal(hidden, null, '已启用时 toggle 不渲染')
  let enableCalls = 0
  const button = ToggleComp({ useSplit: selector => selector({ enabled: false }), enable: () => { enableCalls += 1 }, t })
  assert.equal(button && button.type, 'button')
  assert.equal(button.props.className, 'dss-toggle-button')
  assert.equal(button.props['aria-pressed'], undefined, 'toggle 是开启动作按钮，不得有 aria-pressed 状态')
  assert.equal(button.props['aria-label'], 'L:split')
  assert.equal(button.props.title, 'L:split')
  button.props.onClick()
  assert.equal(enableCalls, 1, '点击 toggle 须调用 enable')

  for (const cleanup of calls.cleanups) cleanup()
  assert.ok(calls.disposed >= 3, 'cleanup 须卸下 main/pane/toggle 三个槽位注册')
})

test('窄屏默认关闭时仍常驻注册 toggle，enable 后才挂载 main/pane', () => {
  const { factory } = loadBundle(true)
  const result = factory(() => fakeReact())
  const calls = newCalls()
  const ctx = makeFakeCtx(calls)

  result.apply(ctx)

  const toggleReg = calls.register.find(([spec]) => spec.name === 'conversation.session.header.utilities')
  assert.ok(toggleReg, '窄屏关闭时仍须注册 toggle')
  assert.ok(!calls.register.some(([spec]) => spec.name === 'main'), '关闭时不得挂载 main 覆盖')
  assert.ok(!calls.register.some(([spec]) => spec.name === 'session-split.pane'), '关闭时不得挂载 pane')
  const toggleInjected = toggleReg[0].inject()
  assert.equal(toggleInjected.hooks.split.getSnapshot().enabled, false, '窄屏默认关闭')
  toggleInjected.enable()
  assert.equal(toggleInjected.hooks.split.getSnapshot().enabled, true, 'enable 后启用')
  assert.ok(calls.register.some(([spec]) => spec.name === 'main'), 'enable 后须挂载 main 覆盖')
  assert.ok(calls.register.some(([spec]) => spec.name === 'session-split.pane'), 'enable 后须挂载 pane')
  assert.ok(calls.inject.includes('conversation.session.header.utilities'), 'toggle 注册独立于 main/pane')

  for (const cleanup of calls.cleanups) cleanup()
})

test('UI 修复项静态断言：拖动防护、pane key、effect 依赖、closePicker、rAF 合并、死代码、无障碍', () => {
  const out = read('lib/client.js')

  // 1) 拖动二次触发防护：beginDrag 入口 guard + pointerId 校验（undefined 兜底允许）
  assert.ok(out.includes('if (dragCleanupRef.current) return'), 'beginDrag 入口须有二次触发防护 guard')
  assert.ok(out.includes('ev.pointerId === pointerId'), 'onMove/onUp/onCancel 须校验 pointerId 一致')
  assert.ok(out.includes('pointerId === undefined'), 'pointerId 未捕获时须兜底不校验（允许）')

  // 2) pane key 稳定化：有 sid 用会话 id，无 sid 用 pane-empty-{col}-{row}
  assert.ok(out.includes("'pane-' + sid"), '有会话的 pane key 须以会话 id 为主')
  assert.ok(out.includes("'pane-empty-' + col"), '空格 pane key 须用 pane-empty 前缀')
  assert.doesNotMatch(out, /'pane-'\s*\+\s*col/, 'pane key 不得再以列索引拼接')

  // 3) 测量 effect 依赖收敛：仅 active 变化重建 observer；vertical/columns 走轻量 measure
  assert.ok(out.includes('[activeCol, activeRow, activeSid]'), 'measure effect 依赖须含 activeCol/activeRow/activeSid')
  assert.ok(out.includes('[vertical, columns, inputHeight]'), '轻量 measure effect 依赖须含 vertical/columns/inputHeight')
  assert.doesNotMatch(out, /\[activeCol,\s*activeRow,\s*vertical,\s*columns\]/, 'measure effect 依赖不得再含 vertical/columns')
  assert.doesNotMatch(out, /\[activeCol,\s*activeRow,\s*vertical,\s*columns,\s*state\]/, 'measure effect 依赖不得再含 state')

  // 4) closePicker 提取（picker 关闭时重置状态，并在之前有 picker 时归还焦点）
  assert.match(out, /closePicker\s*=\s*\(\)\s*=>\s*\{/, '须提取 closePicker 助手函数')
  assert.match(out, /closePicker[\s\S]{0,500}setPicker\(null\)[\s\S]{0,300}setPickerQuery\(''\)[\s\S]{0,300}setPickerActive\(-1\)/, 'closePicker 须重置 picker/query/active')
  assert.ok(out.includes('const hadPopup = !!(picker || renameTarget)'), 'closePicker 须记录是否有弹层打开')
  assert.ok(out.includes('if (hadPopup) restorePickerFocus()'), 'closePicker 须在之前有弹层时把焦点还给触发按钮')

  // 4-补) ResizeObserver 走 rAF 合并
  assert.ok(out.includes('scheduleMeasure'), '须有 scheduleMeasure rAF 合并入口')
  assert.match(out, /new\s+ResizeObserver\s*\(\s*\(\)\s*=>\s*scheduleMeasure\s*\(\s*\)\s*\)/, 'ResizeObserver 回调须走 scheduleMeasure')
  assert.doesNotMatch(out, /new\s+ResizeObserver\s*\(\s*\(\)\s*=>\s*measure\s*\(\s*\)\s*\)/, 'ResizeObserver 不得直接同步 measure')

  // 5) hero/phase 判定：改由 paneHeroPhase 按宿主规则计算（原生新建页规格变更）
  assert.ok(out.includes('paneHeroPhase'), '须由 paneHeroPhase 计算 hero/phase')
  assert.doesNotMatch(out, /\bheroComputed\b/, '不得保留旧 heroComputed 中间计算')

  // 6/8) 无障碍：toggle 去 aria-pressed=false；拖动控制点去 role=button/tabIndex
  assert.doesNotMatch(out, /'aria-pressed'\s*:\s*false/, 'toggle 按钮不得再有 aria-pressed=false')
  assert.doesNotMatch(out, /role:\s*'button'/, '拖动控制点不得再有 role=button')
  assert.doesNotMatch(out, /tabIndex:\s*0/, '拖动控制点不得再有 tabIndex=0')

  // 7) 空态常量：columns 空态 fallback 提到模块级 EMPTY_COLUMNS
  assert.ok(out.includes('EMPTY_COLUMNS'), '须有模块级 EMPTY_COLUMNS 空态常量')
  assert.ok(out.includes('rawColumns || EMPTY_COLUMNS'), 'columns fallback 须复用 EMPTY_COLUMNS')
})

test('UI2 修复项静态断言：选择器无障碍/键盘、fixed 包含块、轻量 measure', () => {
  const out = read('lib/client.js')

  // 1) 选择器无障碍语义
  assert.ok(out.includes("role: 'listbox'"), '选项须包进 role="listbox" 容器')
  assert.ok(out.includes('aria-selected'), '选项须有 aria-selected')
  assert.ok(out.includes('aria-activedescendant'), '搜索框须有 aria-activedescendant')
  assert.ok(out.includes('combobox'), '搜索框须有 role="combobox"')
  assert.ok(out.includes("'aria-haspopup': 'listbox'"), '选择器按钮 aria-haspopup 须为 listbox')
  assert.ok(out.includes('aria-autocomplete'), '搜索框须有 aria-autocomplete')
  assert.ok(out.includes('pickerOptionId'), '须使用 pickerOptionId 生成选项 id')
  assert.ok(out.includes('pickerListId'), '须使用 pickerListId 生成列表 id')
  assert.ok(out.includes('pickerRows'), '须使用 pickerRows 构造选项行')
  assert.ok(out.includes('nextPickerIndex'), '键盘导航须使用 nextPickerIndex')
  assert.ok(out.includes('.dss-picker-item[data-active="true"]'), '须有 data-active 高亮样式')
  assert.ok(out.includes('aria-expanded'), '搜索框须有 aria-expanded')
  assert.ok(out.includes('isComposing'), 'Enter 须忽略输入法合成态')
  assert.ok(out.includes('dss-picker-search') && out.includes('.focus('), '打开 picker 须聚焦搜索框')

  // 2) fixed 定位包含块自适应
  assert.ok(out.includes('createsFixedContainingBlock'), '须使用 createsFixedContainingBlock 检测包含块')
  assert.ok(out.includes('fixedCB'), '须缓存 fixed 包含块祖先')
  assert.ok(out.includes('--dss-band-left'), '须写 --dss-band-left')
  assert.ok(out.includes('--dss-band-top'), '须写 --dss-band-top')
  assert.ok(out.includes('--dss-band-bottom'), '须写 --dss-band-bottom')
  assert.ok(out.includes('--dss-band-width'), '须写 --dss-band-width')
  assert.ok(out.includes('getComputedStyle'), '须读取祖先 computed style')
  assert.ok(out.includes('parentElement'), '须从 root.parentElement 向上遍历祖先')

  // 3) 测量 effect 轻量重算
  assert.ok(out.includes('measureRef'), '须有 measureRef 供轻量重算调用')
  assert.match(out, /measureRef\.current\s*=\s*measure/, '测量 effect 须把 measure 挂到 measureRef')
  assert.match(out, /measureRef\.current\?\.\(\)/, 'vertical/columns 变化须只调用 measureRef.current?.()')
  assert.doesNotMatch(out, /\[vertical,\s*columns\][^\n]*useLayoutEffect/, '不得为 vertical/columns 重建测量 effect')
})

test('UI3 修复项静态断言：列 key、IME、picker 裁剪与焦点、字段 selector、rAF、动态 rect', () => {
  const out = read('lib/client.js')

  // 1) 列容器 key 稳定：按列索引，不随首会话切换 remount
  assert.match(out, /key:\s*'col-'\s*\+\s*col/, '列容器 key 须稳定为 col-<col>')
  assert.doesNotMatch(out, /key:\s*firstSid/, '列容器 key 不得依赖首个会话 id')

  // 2) picker 与 window Escape 均拦截 IME 组合输入
  const imeGuards = out.match(/event\.isComposing \|\| event\.keyCode === 229/g) || []
  assert.ok(imeGuards.length >= 2, 'onPickerKeyDown 与 window keydown 均须拦截 isComposing/keyCode 229')
  assert.match(out, /onPickerKeyDown = \(event\) => \{\s*if \(!event\) return;?[\s\S]{0,260}?if \(event\.isComposing \|\| event\.keyCode === 229\) return/, 'onPickerKeyDown 开头须拦截 IME（下拉框守卫之后）')
  assert.match(out, /onKeyDown = \(event\) => \{\s*if \(!event\) return;?\s*if \(event\.isComposing \|\| event\.keyCode === 229\) return/, 'window keydown 开头须拦截 IME')

  // 3) picker 小格裁剪
  assert.match(out, /\.dss-picker\s*\{[^}]*max-height:\s*min\(320px,\s*calc\(100% - 46px\)\)/, 'picker max-height 须相对父级高度计算')

  // 4) inputHeight 夹紧到可用高度
  assert.ok(out.includes('clampComposerHeight'), '须使用 clampComposerHeight')
  assert.ok(out.includes('inputHeightRef'), '须有 inputHeightRef')
  assert.ok(out.includes('inputHeightRef.current = inputHeight'), '每次渲染须更新 inputHeightRef.current')
  assert.match(out, /clampComposerHeight\(inputHeightRef\.current,\s*rect\.height\)/, 'measure 须用当前 inputHeight 与 root 高度夹紧')
  assert.match(out, /root\.style\.setProperty\('--dss-composer-h',\s*clamped\s*\+\s*'px'\)/, 'measure 须写回夹紧后的 --dss-composer-h')
  assert.ok(out.includes('[vertical, columns, inputHeight]'), '轻量 measure effect 依赖须含 inputHeight')

  // 5) 当前项与键盘高亮区分
  assert.match(out, /\.dss-picker-item\[data-current="true"\]\s*\{\s*color:\s*var\(--dsw-alias-state-business-primary\);\s*\}/, 'current 项只保留业务色文字')
  assert.doesNotMatch(out, /\.dss-picker-item\[data-current="true"\]\s*\{[^}]*background/, 'current 项不得再有背景底色')
  assert.match(out, /\.dss-picker-item:hover,\s*\n?\.dss-picker-item\[data-active="true"\]\s*\{\s*background:\s*var\(--dsw-alias-interactive-bg-hover\);\s*\}/, 'active/hover 保留 hover 背景')

  // 6) picker 关闭焦点回归
  assert.ok(out.includes('pickerTriggerRef'), '须记录触发按钮 pickerTriggerRef')
  assert.match(out, /pickerTriggerRef\.current\s*=\s*event\.currentTarget/, '▾ 按钮 onClick 须记录 event.currentTarget')
  assert.ok(out.includes('restorePickerFocus'), 'closePicker 须通过 restorePickerFocus 归还焦点')
  assert.match(out, /restorePickerFocus[\s\S]{0,300}isConnected[\s\S]{0,200}\.focus\(\)/, '还焦点前须检查 isConnected')
  assert.ok(out.includes('isConnected'), '还焦点前须检查 isConnected')

  // 7) 整快照订阅拆分
  for (const sel of [
    'useSplit(s => s.vertical)',
    'useSplit(s => s.columns)',
    'useSplit(s => s.active)',
    'useSplit(s => s.refs)',
    'useSplit(s => s.inputHeight)',
    'useSplit(s => s.headerStyle)',
    'useSessions(s => s.byId)',
    'useSessions(s => s.ids)',
    'useWorkspaces(s => s.archivedSessionIds)',
  ]) {
    assert.ok(out.includes(sel), '须按字段订阅：' + sel)
  }
  assert.doesNotMatch(out, /useSplit\((?:snapshot|state|s)\s*=>\s*(?:snapshot|state|s)\)/, '不得整快照订阅 useSplit')
  assert.doesNotMatch(out, /useSessions\(\s*snapshot\s*=>\s*snapshot\s*\)/, '不得整快照订阅 useSessions')
  assert.doesNotMatch(out, /useWorkspaces\(\s*snapshot\s*=>\s*snapshot\s*\)/, '不得整快照订阅 useWorkspaces')
  assert.doesNotMatch(out, /const state = useSplit/, '不得保留整快照 state 变量')
  assert.doesNotMatch(out, /const sessions = useSessions/, '不得保留整快照 sessions 变量')
  assert.doesNotMatch(out, /const workspaces = useWorkspaces/, '不得保留整快照 workspaces 变量')

  // 8) 拖动预览 rAF 合并
  assert.ok(out.includes('schedulePreview'), '拖动预览须走 schedulePreview rAF 合并')
  assert.ok(out.includes('pendingFraction'), '须记录最新 pendingFraction')
  assert.match(out, /onMove = \(ev\) => \{[\s\S]{0,400}schedulePreview\(f\)/, 'onMove 不得直接 setPreview')
  assert.match(out, /cancelAnimationFrame\(rafId\)/, 'cleanup 须取消 drag rAF')

  // 9) window resize 走 scheduleMeasure
  assert.ok(out.includes("win.addEventListener('resize', scheduleMeasure)"), 'resize 须监听 scheduleMeasure')
  assert.ok(out.includes("win.removeEventListener('resize', scheduleMeasure)"), 'resize 须移除同一 scheduleMeasure')
  assert.doesNotMatch(out, /win\.addEventListener\('resize',\s*measure\)/, 'resize 不得直接监听 measure')

  // 10) 拖拽 rect 动态
  assert.ok(out.includes('spec.getRect'), 'beginDrag 须支持 spec.getRect')
  assert.ok(out.includes('getRect:'), '调用方须传 getRect')
  assert.ok(out.includes('currentRect'), '拖动须动态取 rect')
  assert.match(out, /spaceRef\.current\.getBoundingClientRect\(\)/, 'vertical 拖拽须用 spaceRef 最新 rect')
  assert.ok(out.includes('e.currentTarget.parentElement'), 'horizontal 拖拽须捕获列元素')
  assert.doesNotMatch(out, /const rect = spec\.rect\s*\n\s*const axis/, 'beginDrag 不得仅用 pointerdown 的 rect 快照')

  // 11) SessionSplitPane 按会话快照计算 hero/phase（原生新建页）
  assert.ok(out.includes('paneHeroPhase(snap, conv'), 'SessionSplitPane 须用 paneHeroPhase 判定 hero/phase')
  assert.ok(out.includes("renderFactorySlot('conversation.content', { variant: hero ? 'main' : 'embedded', phase, hero })"), 'SessionSplitPane 须按 hero 切换 main/embedded')

  // 12) fixedCBRef 只检测一次
  assert.ok(out.includes('fixedCBRef'), '须有 fixedCBRef')
  assert.ok(out.includes('refreshFixedCB'), '须每次需要时刷新 fixed 包含块祖先')
  assert.doesNotMatch(out, /fixedCBRef\.current === undefined/, '不得终身缓存 fixedCBRef')

  // 13) aria-selected 语义
  assert.ok(out.includes("'aria-selected': isCurrent ? 'true' : 'false'"), 'aria-selected 须表示当前会话')
  assert.doesNotMatch(out, /'aria-selected':\s*isActive/, 'aria-selected 不得表示键盘高亮')

  // 14) 触屏跳过自动聚焦
  assert.ok(out.includes("matchMedia('(pointer: coarse)')"), '自动聚焦须检测 pointer: coarse')
  assert.ok(out.includes('.matches'), '须读取 pointer coarse matches')

  // 15) ErrorBoundary 兜底
  assert.ok(out.includes('class ErrorBoundary'), '须定义 class ErrorBoundary')
  assert.ok(out.includes('getDerivedStateFromError'), 'ErrorBoundary 须实现 getDerivedStateFromError')
  assert.ok(out.includes('componentDidCatch'), 'ErrorBoundary 须实现 componentDidCatch')
  assert.ok(out.includes('console.error'), 'componentDidCatch 须 console.error')
  assert.ok(out.includes('SessionSplitRootSafe'), '须导出 SessionSplitRootSafe 包装')
  assert.ok(out.includes('disable'), '降级 UI 按钮须调用 props.disable')
  assert.match(read('src/client.mjs'), /SessionSplitRootSafe[\s\S]*SessionSplitRootSafe/, 'client.mjs 须 import 并注册 SessionSplitRootSafe')

  // 16) 标记已在其它格的会话
  assert.ok(out.includes('otherCellSessionIds'), '须使用 otherCellSessionIds')
  assert.ok(out.includes("'data-in-other'"), '会话项须标 data-in-other')
  assert.ok(out.includes('dss-picker-other'), '须有 dss-picker-other 标签样式')
  assert.ok(out.includes("inOtherPane"), '须使用 inOtherPane 文案')
  assert.match(out, /\.dss-picker-other\s*\{[^}]*color:\s*var\(--dsw-alias-label-tertiary\)[^}]*white-space:\s*nowrap/, 'dss-picker-other 须小号 tertiary 不换行')
})

test('选择器按钮左置与子 agent 会话过滤静态断言', () => {
  const out = read('lib/client.js')
  const src = read('src/ui.mjs')

  // 1) renderPane 的 headerChildren 顺序：picker-btn → 状态徽章 → title；不再有 pending 徽标
  for (const [name, text] of [['src/ui.mjs', src], ['lib/client.js', out]]) {
    const start = text.indexOf('const headerChildren = [')
    const end = text.indexOf("const header = dssEl('div', { key: 'header'", start)
    assert.ok(start >= 0 && end > start, `${name} 须存在 headerChildren 定义块`)
    const block = text.slice(start, end)
    const pickerPos = block.indexOf("key: 'picker-btn'")
    const statusPos = block.indexOf("key: 'status'")
    const titlePos = block.indexOf("key: 'title'")
    assert.ok(pickerPos >= 0, `${name} headerChildren 须含 picker-btn`)
    assert.ok(statusPos >= 0, `${name} headerChildren 须含状态徽章 key: 'status'`)
    assert.ok(titlePos >= 0, `${name} headerChildren 须含 title`)
    assert.ok(pickerPos < statusPos, `${name}：状态徽章须在 picker-btn 之后`)
    assert.ok(statusPos < titlePos, `${name}：状态徽章须在 title 之前`)
    assert.ok(!block.includes("key: 'pending'"), `${name} headerChildren 不得再含 pending 徽标`)
    assert.ok(!block.includes('dss-pending'), `${name} headerChildren 不得再含 dss-pending`)
  }

  // 2) 最右列最上格按实测工具栏宽度（--dss-split-space）动态避让浮动分屏按钮
  assert.match(
    out,
    /\.dss-pane-header-edge\s*\{\s*padding-right:\s*calc\(var\(--dss-split-space,\s*96px\)\s*\+\s*10px\);\s*\}/,
    '最右列最上格须以 calc(var(--dss-split-space, 96px) + 10px) 动态避让浮动分屏按钮',
  )
  assert.ok(src.includes('dss-pane-header-edge'), '最右列最上格标题栏须挂 edge 类')

  // 3) 标题仍可省略号截断，picker 按钮 aria 属性不变
  assert.match(out, /\.dss-title\s*\{[^}]*flex:\s*1 1 auto[^}]*min-width:\s*0/, '.dss-title 须占满剩余宽度（flex: 1 1 auto; min-width: 0）')
  assert.ok(out.includes("'aria-haspopup': 'listbox'"), 'picker 按钮 aria-haspopup 不变')
  assert.ok(out.includes("'aria-expanded': pickerOpen ? 'true' : 'false'"), 'picker 按钮 aria-expanded 不变')
  assert.ok(out.includes('.dss-menu, .dss-split-button, .dss-picker, .dss-picker-btn, .dss-rename'), 'popupSelector 仍含 .dss-picker-btn')

  // 4) 子 agent 会话过滤：picker.mjs 导出 availableSessionOptions，ui 侧使用且过滤 origin === 'subagent'
  const pickerSrc = read('src/picker.mjs')
  assert.match(pickerSrc, /export function availableSessionOptions\s*\(/, 'picker.mjs 须导出 availableSessionOptions')
  assert.ok(pickerSrc.includes("origin === 'subagent'"), 'picker.mjs 须过滤 origin === subagent')
  assert.ok(src.includes('availableSessionOptions'), 'ui.mjs 须使用 availableSessionOptions')
  assert.ok(out.includes('availableSessionOptions'), '构建产物须含 availableSessionOptions')
  assert.ok(out.includes("origin === 'subagent'"), '构建产物须含 origin === subagent 过滤')
})

test('标题栏状态徽章与胶囊闪烁静态断言', () => {
  const out = read('lib/client.js')
  const src = read('src/ui.mjs')
  for (const [name, text] of [['src/ui.mjs', src], ['lib/client.js', out]]) {
    const ruleBody = (re, desc) => {
      const m = re.exec(text)
      assert.ok(m, `${name} 须存在${desc}`)
      return m[1]
    }

    // 1) 胶囊强徽章基础样式
    const statusBody = ruleBody(/\.dss-status\s*\{([^}]*)\}/, '.dss-status 规则')
    for (const [re, desc] of [
      [/display:\s*inline-flex/, 'inline-flex'],
      [/align-items:\s*center/, 'align-items: center'],
      [/gap:\s*4px/, 'gap: 4px'],
      [/height:\s*20px/, 'height: 20px'],
      [/padding:\s*0 8px/, 'padding: 0 8px'],
      [/border-radius:\s*999px/, 'border-radius: 999px'],
      [/font-size:\s*11px/, 'font-size: 11px'],
      [/font-weight:\s*600/, 'font-weight: 600'],
      [/line-height:\s*1(?![0-9])/, 'line-height: 1'],
      [/white-space:\s*nowrap/, 'white-space: nowrap'],
      [/flex:\s*none/, 'flex: none'],
      [/border:\s*1px solid var\(--dss-status-bg\)/, 'border: 1px solid var(--dss-status-bg)'],
      [/color:\s*var\(--dss-status-fg\)/, 'color: var(--dss-status-fg)'],
      [/background:\s*var\(--dss-status-bg\)/, 'background: var(--dss-status-bg)'],
      [/box-sizing:\s*border-box/, 'box-sizing: border-box'],
    ]) {
      assert.match(statusBody, re, `${name} .dss-status 须含 ${desc}`)
    }
    assert.match(
      ruleBody(/\.dss-status-icon\s*\{([^}]*)\}/, ' .dss-status-icon 规则'),
      /line-height:\s*1(?![0-9])/,
      `${name} .dss-status-icon 须 line-height: 1`,
    )
    assert.match(
      ruleBody(/\.dss-status-label\s*\{([^}]*)\}/, ' .dss-status-label 规则'),
      /line-height:\s*1(?![0-9])/,
      `${name} .dss-status-label 须 line-height: 1`,
    )

    // 2) 三状态配色：纯色实底胶囊（局部 CSS 变量最终解析为不透明实色，不使用 color-mix/半透明）
    for (const [kind, bg, fg] of [
      ['running', '#ffd400', '#1a1200'],
      ['pending', '#e60012', '#ffffff'],
      ['done', '#22c55e', '#052e16'],
    ]) {
      const body = ruleBody(
        new RegExp(`\\.dss-status\\[data-status="${kind}"\\]\\s*\\{([^}]*)\\}`),
        ` .dss-status[data-status="${kind}"] 规则`,
      )
      assert.match(body, new RegExp(`--dss-status-bg:\\s*${bg}\\b`), `${name} ${kind} 徽章背景变量须为 ${bg}`)
      assert.match(body, new RegExp(`--dss-status-fg:\\s*${fg}\\b`), `${name} ${kind} 徽章前景变量须为 ${fg}`)
      assert.match(
        body,
        new RegExp(`--dss-status-bg:\\s*${bg}\\b[\\s\\S]*--dss-status-fg:\\s*${fg}\\b`),
        `${name} ${kind} 徽章须在同一规则内定义不透明背景与前景色`,
      )
    }
    const statusRules = /\.dss-status\s*\{[\s\S]*?@keyframes\s+dss-status-blink/.exec(text)
    assert.ok(statusRules, `${name} 须可定位 .dss-status 规则区域`)
    assert.doesNotMatch(statusRules[0], /color-mix\(/, `${name} .dss-status 区域不得包含 color-mix(`)
    assert.doesNotMatch(statusRules[0], /transparent/, `${name} .dss-status 区域不得包含 transparent 背景/边框`)
    assert.match(
      ruleBody(/\.dss-status\[data-status="pending"\]\s*\{([^}]*)\}/, ' pending 徽章规则'),
      /font-weight:\s*700/,
      `${name} pending 徽章须加粗 700`,
    )

    // 3) 徽章元素结构：role=status + icon/label 两段文字
    for (const [needle, desc] of [
      ["key: 'status'", '状态徽章 key: status'],
      ["className: 'dss-status'", '徽章 className dss-status'],
      ["'data-status': statusKind", "徽章 'data-status': statusKind"],
      ["role: 'status'", "徽章 role: 'status'"],
      ["'aria-label': statusLabel", "徽章 'aria-label': statusLabel"],
      ['title: statusLabel', '徽章 title: statusLabel'],
      ["className: 'dss-status-icon'", '图标 span dss-status-icon'],
      ["'aria-hidden': 'true'", '图标 aria-hidden'],
      ['statusGlyph', '图标 glyph 文本'],
      ["className: 'dss-status-label'", '文字 span dss-status-label'],
      ['statusLabel', '徽章文字来自 dssLabel(t, statusKind)'],
    ]) {
      assert.ok(text.includes(needle), `${name} 须含 ${desc}`)
    }
    assert.ok(
      text.includes("'data-status': statusKind || undefined"),
      `${name} 标题栏 header 须输出 'data-status': statusKind || undefined`,
    )
    assert.ok(!text.includes("role: 'img'"), `${name} 旧状态图标 role: img 不得保留`)
    assert.match(text, /dssLabel\(t,\s*statusKind\)/, `${name} statusLabel 须来自 dssLabel(t, statusKind)`)

    // 3b) renderPane 内 'data-status' 仅出现在 badge 元素与标题栏 header，不写入 .dss-pane 根元素块
    const rpStart = text.indexOf('const renderPane = (col, row, sid, heightPct) => {')
    const rpEnd = text.indexOf('const columnNodes = []', rpStart)
    assert.ok(rpStart >= 0 && rpEnd > rpStart, `${name} 须能定位 renderPane 块`)
    const rpBlock = text.slice(rpStart, rpEnd)
    const statusKeyCount = (rpBlock.match(/['"]data-status['"]/g) || []).length
    assert.equal(statusKeyCount, 2, `${name} renderPane 内 'data-status' 仅应出现两次（徽章与标题栏）`)
    const paneRootPos = rpBlock.indexOf("className: 'dss-pane'")
    assert.ok(paneRootPos >= 0, `${name} 须能定位 .dss-pane 根元素块`)
    const paneRootOpen = rpBlock.lastIndexOf('dssEl(', paneRootPos)
    const paneRootClose = rpBlock.indexOf('}, header, pickerNode, renameNode, haloNode, body)', paneRootPos)
    assert.ok(paneRootOpen >= 0 && paneRootClose > paneRootPos, `${name} 须能截取 .dss-pane 根元素块`)
    const paneRootBlock = rpBlock.slice(paneRootOpen, paneRootClose)
    assert.ok(!paneRootBlock.includes('data-status'), `${name} .dss-pane 根元素块不得含 data-status`)

    // 4) .dss-title 内只保留标题文字，不放状态图标
    const titleElPos = text.indexOf("className: 'dss-title'")
    const headerDefPos = text.indexOf("const header = dssEl('div', { key: 'header'", titleElPos)
    assert.ok(titleElPos >= 0 && headerDefPos > titleElPos, `${name} 须能定位 .dss-title 渲染块`)
    assert.ok(
      !text.slice(titleElPos, headerDefPos).includes('dss-status'),
      `${name} .dss-title 内不得再放状态徽章/图标`,
    )

    // 5) 状态胶囊闪烁：不改变不透明度，用亮度/发光脉冲；pending 略快，reduced-motion 关闭
    assert.match(
      statusBody,
      /animation:\s*dss-status-blink\s+2\.2s\s+ease-in-out\s+infinite/,
      `${name} .dss-status 须使用 dss-status-blink 2.2s 循环动画（与余晖同频）`,
    )
    const blink = /@keyframes\s+dss-status-blink\s*\{([\s\S]*?)\}\s*@media/.exec(text)
    assert.ok(blink, `${name} 须定义 dss-status-blink 关键帧且紧邻 reduced-motion 媒体查询`)
    assert.doesNotMatch(blink[1], /opacity\s*:/, `${name} dss-status-blink 关键帧不得使用 opacity`)
    assert.match(blink[1], /filter:\s*brightness\(1(?:\.0+)?\)/, `${name} dss-status-blink 须以 filter: brightness(1) 为基线`)
    assert.match(blink[1], /filter:\s*brightness\(1\.3\)/, `${name} dss-status-blink 须以 filter: brightness(1.3) 作亮度脉冲`)
    assert.match(blink[1], /box-shadow:\s*0 0 0 0 var\(--dss-status-bg\)/, `${name} dss-status-blink 须以 box-shadow 0 0 0 0 作发光基线`)
    assert.match(blink[1], /box-shadow:\s*0 0 8px 1px var\(--dss-status-bg\)/, `${name} dss-status-blink 须以 box-shadow 发光脉冲`)
    assert.match(
      text,
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.dss-status\s*\{[^}]*animation:\s*none/,
      `${name} prefers-reduced-motion: reduce 须关闭状态胶囊闪烁`,
    )
    assert.match(
      ruleBody(/\.dss-status\[data-status="pending"\]\s*\{([^}]*)\}/, ' pending 徽章规则'),
      /animation-duration:\s*2\.2s/,
      `${name} pending 徽章闪烁须与余晖同频（2.2s）`,
    )

    // 6) 整格状态环已移除：不得残留变量、::after 环、pulse 动画或对应 reduced-motion 规则
    assert.doesNotMatch(text, /--dss-status-color/, `${name} 不得残留 --dss-status-color 变量定义`)
    assert.doesNotMatch(text, /\.dss-pane\[data-status/, `${name} 不得残留 .dss-pane[data-status] 规则`)
    assert.doesNotMatch(text, /::after\s*\{[^}]*inset 0 0 0 2px var\(--dss-status-color\)/, `${name} 不得残留整格状态描边环 ::after`)
    assert.doesNotMatch(text, /dss-status-pulse/, `${name} 不得残留 dss-status-pulse 动画/关键帧`)
    assert.doesNotMatch(
      text,
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*\.dss-pane\[data-status/,
      `${name} reduced-motion 内不得残留整格状态环规则`,
    )

    // 7) 旧规则清除
    assert.ok(!text.includes('dss-pending'), `${name} 不得再含 .dss-pending 徽标`)
    assert.doesNotMatch(
      text,
      /\.dss-root\[data-header-style="pill"\]\s+\.dss-pane\[data-active="true"\]\s+\.dss-status\s*\{/,
      `${name} 不得保留 pill 激活格状态徽章反白覆盖`,
    )
  }
})

test('标题栏整体状态着色与闪烁静态断言', () => {
  const out = read('lib/client.js')
  const src = read('src/ui.mjs')
  const cssBlockAt = (source, start) => {
    const open = source.indexOf('{', start)
    if (open < 0) return null
    let depth = 0
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === '{') depth += 1
      else if (source[i] === '}') {
        depth -= 1
        if (depth === 0) return source.slice(open + 1, i)
      }
    }
    return null
  }
  for (const [name, text] of [['src/ui.mjs', src], ['lib/client.js', out]]) {
    const ruleBody = (re, desc) => {
      const m = re.exec(text)
      assert.ok(m, `${name} 须存在${desc}`)
      return m[1]
    }

    // 1) 渲染：标题栏 header 元素输出 data-status；.dss-pane 根仍不含
    const rpStart = text.indexOf('const renderPane = (col, row, sid, heightPct) => {')
    const rpEnd = text.indexOf('const columnNodes = []', rpStart)
    assert.ok(rpStart >= 0 && rpEnd > rpStart, `${name} 须能定位 renderPane 块`)
    const rpBlock = text.slice(rpStart, rpEnd)
    const headerPos = rpBlock.indexOf("className: 'dss-pane-header'")
    assert.ok(headerPos >= 0, `${name} renderPane 须渲染 .dss-pane-header`)
    const headerStart = rpBlock.lastIndexOf('const header = dssEl(', headerPos)
    const headerLineEnd = rpBlock.indexOf('\n', headerStart)
    const headerLine = rpBlock.slice(headerStart, headerLineEnd)
    assert.ok(
      headerLine.includes("'data-status': statusKind || undefined"),
      `${name} .dss-pane-header 元素须输出 'data-status': statusKind || undefined`,
    )
    const paneRootPos = rpBlock.indexOf("className: 'dss-pane'")
    const paneRootOpen = rpBlock.lastIndexOf('dssEl(', paneRootPos)
    const paneRootClose = rpBlock.indexOf('}, header, pickerNode, renameNode, haloNode, body)', paneRootPos)
    assert.ok(paneRootOpen >= 0 && paneRootClose > paneRootPos, `${name} 须能截取 .dss-pane 根元素块`)
    const paneRootBlock = rpBlock.slice(paneRootOpen, paneRootClose)
    assert.ok(!paneRootBlock.includes('data-status'), `${name} .dss-pane 根仍不得含 data-status`)

    // 2) 三态标题栏配色变量：与胶囊同色的纯色实色
    for (const [kind, bg, fg] of [
      ['running', '#ffd400', '#1a1200'],
      ['pending', '#e60012', '#ffffff'],
      ['done', '#22c55e', '#052e16'],
    ]) {
      const body = ruleBody(
        new RegExp(`\\.dss-pane-header\\[data-status="${kind}"\\]\\s*\\{([^}]*)\\}`),
        ` .dss-pane-header[data-status="${kind}"] 规则`,
      )
      assert.match(body, new RegExp(`--dss-header-bg:\\s*${bg}\\b`), `${name} ${kind} 标题栏背景变量须为 ${bg}`)
      assert.match(body, new RegExp(`--dss-header-fg:\\s*${fg}\\b`), `${name} ${kind} 标题栏前景变量须为 ${fg}`)
      assert.match(
        body,
        new RegExp(`--dss-header-bg:\\s*${bg}\\b[\\s\\S]*--dss-header-fg:\\s*${fg}\\b`),
        `${name} ${kind} 标题栏须在同一规则内定义实色背景与前景`,
      )
    }

    // 3) 状态标题栏高优先级规则：纯色实底 + 闪烁；不动 box-shadow（保留各变体装饰条/线）
    const headerRule = ruleBody(
      /\.dss-root\[data-header-style\]\s+\.dss-pane\s+\.dss-pane-header\[data-status\]\s*\{([^}]*)\}/,
      '状态标题栏高优先级规则',
    )
    assert.match(headerRule, /background:\s*var\(--dss-header-bg\)/, `${name} 状态标题栏背景须为 var(--dss-header-bg)`)
    assert.match(headerRule, /color:\s*var\(--dss-header-fg\)/, `${name} 状态标题栏文字须为 var(--dss-header-fg)`)
    assert.match(
      headerRule,
      /border-bottom-color:\s*var\(--dss-header-bg\)/,
      `${name} 状态标题栏底边须为 var(--dss-header-bg)`,
    )
    assert.match(
      headerRule,
      /animation:\s*dss-header-blink\s+2\.2s\s+ease-in-out\s+infinite/,
      `${name} 状态标题栏须使用 dss-header-blink 2.2s 循环动画（与余晖同频）`,
    )
    assert.doesNotMatch(headerRule, /box-shadow\s*:/, `${name} 状态标题栏规则不得改写 box-shadow`)
    const minimalActiveTitlePos = text.indexOf(
      '.dss-root[data-header-style="minimal"] .dss-pane[data-active="true"] .dss-title',
    )
    const statusHeaderPos = text.indexOf('.dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] {')
    assert.ok(
      minimalActiveTitlePos >= 0 && statusHeaderPos > minimalActiveTitlePos,
      `${name} 状态标题栏规则须追加在五种标题样式变体之后`,
    )

    // 4) 标题栏闪烁关键帧：只做亮度脉冲，不用 opacity / box-shadow 动画
    const headerBlinkStart = text.indexOf('@keyframes dss-header-blink')
    assert.ok(headerBlinkStart >= 0, `${name} 须定义 dss-header-blink 关键帧`)
    const headerBlink = cssBlockAt(text, headerBlinkStart)
    assert.ok(headerBlink !== null, `${name} 须能提取 dss-header-blink 关键帧块`)
    assert.doesNotMatch(headerBlink, /opacity\s*:/, `${name} dss-header-blink 不得使用 opacity`)
    assert.doesNotMatch(headerBlink, /box-shadow\s*:/, `${name} dss-header-blink 不得使用 box-shadow`)
    assert.match(
      headerBlink,
      /filter:\s*brightness\(1(?:\.0+)?\)/,
      `${name} dss-header-blink 须以 filter: brightness(1) 为基线`,
    )
    assert.match(
      headerBlink,
      /filter:\s*brightness\(1\.2\)/,
      `${name} dss-header-blink 须以 filter: brightness(1.2) 作亮度脉冲`,
    )

    // 5) pending 标题栏闪烁略快
    const pendingHeader = ruleBody(
      /\.dss-root\[data-header-style\]\s+\.dss-pane\s+\.dss-pane-header\[data-status="pending"\]\s*\{([^}]*)\}/,
      ' pending 状态标题栏规则',
    )
    assert.match(pendingHeader, /animation-duration:\s*2\.2s/, `${name} pending 标题栏闪烁须与余晖同频（2.2s）`)

    // 6) reduced-motion 同时关闭胶囊与状态标题栏动画
    const reducedStart = text.search(/@media\s*\(prefers-reduced-motion:\s*reduce\)/)
    assert.ok(reducedStart >= 0, `${name} 须存在 prefers-reduced-motion 块`)
    const reduced = cssBlockAt(text, reducedStart)
    assert.ok(reduced !== null, `${name} 须能提取 prefers-reduced-motion 块`)
    assert.match(reduced, /\.dss-status\s*\{[^}]*animation:\s*none/, `${name} reduced-motion 须关闭状态胶囊动画`)
    assert.match(
      reduced,
      /\.dss-root\[data-header-style\]\s+\.dss-pane\s+\.dss-pane-header\[data-status\](?:\[data-status\])?\s*\{[^}]*animation:\s*none/,
      `${name} reduced-motion 须关闭状态标题栏动画`,
    )

    // 7) 标题文字与 ▾ 按钮在状态标题栏下使用对比色/反色
    for (const [sel, desc] of [
      ['\\.dss-title', '.dss-title'],
      ['\\.dss-title-text', '.dss-title-text'],
    ]) {
      const body = ruleBody(
        new RegExp(
          `\\.dss-root\\[data-header-style\\]\\s+\\.dss-pane\\s+\\.dss-pane-header\\[data-status\\]\\s+${sel}\\s*\\{([^}]*)\\}`,
        ),
        ` 状态标题栏下 ${desc} 覆盖规则`,
      )
      assert.match(body, /color:\s*var\(--dss-header-fg\)/, `${name} ${sel} 须用 var(--dss-header-fg)`)
      assert.match(body, /background:\s*transparent/, `${name} ${sel} 须清除自身背景`)
      assert.match(body, /border-color:\s*transparent/, `${name} ${sel} 须清除自身边框色`)
      assert.match(body, /box-shadow:\s*none/, `${name} ${sel} 须清除自身阴影/下划线`)
      assert.doesNotMatch(body, /color-mix\(/, `${name} ${sel} 不得使用 color-mix`)
    }
    const pickerColor = ruleBody(
      /\.dss-root\[data-header-style\]\s+\.dss-pane\s+\.dss-pane-header\[data-status\]\s+\.dss-picker-btn\s*\{([^}]*)\}/,
      ' 状态标题栏下选择器按钮颜色规则',
    )
    assert.match(pickerColor, /color:\s*var\(--dss-header-fg\)/, `${name} 状态下 ▾ 按钮须用 var(--dss-header-fg)`)
    const pickerHover = ruleBody(
      /\.dss-root\[data-header-style\]\s+\.dss-pane\s+\.dss-pane-header\[data-status\]\s+\.dss-picker-btn:hover\s*\{([^}]*)\}/,
      ' 状态标题栏下选择器按钮 hover 反色规则',
    )
    assert.match(
      pickerHover,
      /background:\s*var\(--dss-header-fg\)/,
      `${name} 状态下 ▾ 按钮 hover 须为反色实底（var(--dss-header-fg)）`,
    )
    assert.match(
      pickerHover,
      /color:\s*var\(--dss-header-bg\)/,
      `${name} 状态下 ▾ 按钮 hover 文字须为 var(--dss-header-bg)`,
    )
    assert.doesNotMatch(pickerHover, /color-mix\(/, `${name} 状态下 ▾ 按钮 hover 不得使用 color-mix`)
    assert.doesNotMatch(pickerHover, /background:\s*transparent/, `${name} 状态下 ▾ 按钮 hover 不得用透明底`)

    // 8) 状态标题栏内胶囊反色：与同色标题栏区分，胶囊实底/闪烁不变
    for (const kind of ['running', 'pending', 'done']) {
      const body = ruleBody(
        new RegExp(`\\.dss-pane-header\\[data-status="${kind}"\\]\\s+\\.dss-status\\s*\\{([^}]*)\\}`),
        ` 状态标题栏内胶囊反色规则（${kind}）`,
      )
      assert.match(
        body,
        /--dss-status-bg:\s*var\(--dss-header-fg\)/,
        `${name} ${kind} 标题栏内胶囊背景须反色为 var(--dss-header-fg)`,
      )
      assert.match(
        body,
        /--dss-status-fg:\s*var\(--dss-header-bg\)/,
        `${name} ${kind} 标题栏内胶囊前景须反色为 var(--dss-header-bg)`,
      )
    }
  }
})

test('性能修复静态断言：窗格会话子树 memo 边界与 MutationObserver 轻量化', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')

  for (const [name, text] of [['src/ui.mjs', src], ['lib/client.js', out]]) {
    // 1) memo 化的窗格会话内容组件：React.memo 兜底 + 比较 sessionRef/SessionProvider/renderSlot
    assert.match(
      text,
      /typeof\s+React\.memo\s*===\s*['"]function['"]/,
      `${name} 须用 typeof React.memo === 'function' 兜底`,
    )
    const memoAssign = /const\s+([A-Za-z_$][\w$]*)\s*=\s*typeof\s+React\.memo\s*===\s*['"]function['"]/.exec(text)
    assert.ok(memoAssign, `${name} 须定义模块级 memo 窗格内容组件`)
    const memoName = memoAssign[1]
    const memoTarget = /React\.memo\s*\(\s*([A-Za-z_$][\w$]*)/.exec(text)
    assert.ok(memoTarget, `${name} 须调用 React.memo 包装窗格内容组件`)
    const targetName = memoTarget[1]
    const memoIdx = text.indexOf('React.memo(')
    const memoSlice = text.slice(memoIdx, memoIdx + 500)
    for (const field of ['sessionRef', 'SessionProvider', 'renderSlot']) {
      assert.match(
        memoSlice,
        new RegExp(`\\.${field}\\s*===\\s*[A-Za-z_$][\\w$]*\\.${field}`),
        `${name} memo 比较器须比较 ${field}`,
      )
    }
    assert.match(
      text,
      new RegExp(`function\\s+${targetName}\\s*\\(\\s*props\\s*\\)\\s*\\{[\\s\\S]{0,500}?sessionRef[\\s\\S]{0,300}?SessionProvider[\\s\\S]{0,300}?renderSlot\\s*\\(\\s*'session-split\\.pane'\\s*,\\s*\\{\\s*\\}\\s*\\)`),
      `${name} 窗格内容组件须渲染 SessionProvider 与 renderSlot('session-split.pane')`,
    )

    // 2) renderPane 使用 memo 组件而非内联 SessionProvider；空/等待占位保持 .dss-empty
    const renderPaneStart = text.indexOf('const renderPane = (col, row, sid, heightPct) => {')
    const renderPaneEnd = text.indexOf('const columnNodes = []', renderPaneStart)
    assert.ok(renderPaneStart >= 0 && renderPaneEnd > renderPaneStart, `${name} 须能定位 renderPane 块`)
    const renderPaneBlock = text.slice(renderPaneStart, renderPaneEnd)
    assert.ok(renderPaneBlock.includes('dssEl(' + memoName + ','), `${name} renderPane 须渲染 memo 窗格内容组件`)
    assert.ok(renderPaneBlock.includes('sessionRef: ref'), `${name} renderPane 须向 memo 组件传 sessionRef`)
    assert.ok(renderPaneBlock.includes("key: 'conv'"), `${name} 会话内容子树 key 须稳定为 conv`)
    assert.ok(renderPaneBlock.includes("className: 'dss-hero-host'"), `${name} 空窗格须渲染宿主新建页（hero）宿主`)
    assert.ok(renderPaneBlock.includes("empty: () => renderFactorySlot('conversation.content'"), `${name} 空窗格 hero 须走 SessionProvider empty 分支`)
    assert.ok(renderPaneBlock.includes("className: 'dss-empty'") && renderPaneBlock.includes("renderEmptyHint(col, row)"), `${name} 等待占位须保持 .dss-empty + renderEmptyHint`)

    // 3) MutationObserver 观察当前激活格（找不到时回退 root），不再 observe 整棵 root
    assert.match(
      text,
      /const\s+mutationTarget\s*=\s*root\.querySelector\(activePaneSelector\)\s*\|\|\s*root/,
      `${name} MutationObserver 观察目标须为当前激活格（找不到时回退 root）`,
    )
    assert.match(
      text,
      /mutationObserver\.observe\(\s*mutationTarget\s*,\s*\{\s*childList:\s*true\s*,\s*subtree:\s*true\s*\}\s*\)/,
      `${name} MutationObserver 须 observe mutationTarget`,
    )
    assert.doesNotMatch(
      text,
      /mutationObserver\.observe\(\s*root\s*,/,
      `${name} MutationObserver 不得直接 observe root`,
    )

    // 4) MutationObserver 回调不同步 probeTakeover，走 needProbe/scheduleProbe + rAF flush
    assert.ok(!text.includes('scheduleMutationCheck'), `${name} 不得保留旧的 scheduleMutationCheck`)
    assert.ok(text.includes('needProbe'), `${name} 须有 needProbe 标记`)
    assert.ok(text.includes('scheduleProbe'), `${name} 须有 scheduleProbe 调度入口`)
    const moStart = text.indexOf('new MutationObserver(')
    const moEnd = text.indexOf('mutationObserver.observe(', moStart)
    assert.ok(moStart >= 0 && moEnd > moStart, `${name} 须能定位 MutationObserver 回调块`)
    const moBlock = text.slice(moStart, moEnd)
    assert.doesNotMatch(moBlock, /probeTakeover\s*\(/, `${name} MutationObserver 回调不得同步调用 probeTakeover`)
    assert.ok(
      moBlock.includes('scheduleProbe') || moBlock.includes('needProbe'),
      `${name} MutationObserver 回调须走 needProbe/scheduleProbe`,
    )
    const flushStart = text.indexOf('const flush = () => {')
    const flushEnd = text.indexOf('const requestFlush', flushStart)
    assert.ok(flushStart >= 0 && flushEnd > flushStart, `${name} 须能定位 flush 块`)
    const flushBlock = text.slice(flushStart, flushEnd)
    assert.match(
      flushBlock,
      /if\s*\(\s*needProbe\s*\)\s*\{[\s\S]{0,300}?probeTakeover\s*\(\s*\)/,
      `${name} flush 须先处理 needProbe 并调用 probeTakeover`,
    )
    assert.match(
      flushBlock,
      /probe\.seat\s*!==\s*lastSeat\s*\|\|\s*probe\.takeover\s*!==\s*lastTakeover/,
      `${name} flush 须比较 seat/takeover 仅在变化时置 needMeasure/needSync`,
    )

    // 5) 保留 ResizeObserver 与 window resize 走 scheduleMeasure
    assert.match(
      text,
      /new\s+ResizeObserver\s*\(\s*\(\)\s*=>\s*scheduleMeasure\s*\(\s*\)\s*\)/,
      `${name} ResizeObserver 须保留 scheduleMeasure`,
    )
    assert.ok(
      text.includes("win.addEventListener('resize', scheduleMeasure)"),
      `${name} window resize 须保留 scheduleMeasure`,
    )
  }
})

test('3D 视觉静态断言：标题栏 gloss/投影层与输入框常态浮动面板', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')

  for (const [name, text] of [['src/ui.mjs', src], ['lib/client.js', out]]) {
    // 标题栏内容须在 gloss 之上（position: relative + z-index: 1）
    assert.match(
      text,
      /\.dss-pane-header\s*>\s*\*\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*1;/,
      `${name} .dss-pane-header > * 须设 position: relative 与 z-index: 1`,
    )

    // 标题栏 ::before 加强版：更强高光渐变 + 内顶 2px 高光与左右倒角边，且不拦截点击
    const before = /\.dss-pane-header::before\s*\{([^}]*)\}/.exec(text)
    assert.ok(before, `${name} 须有 .dss-pane-header::before 规则`)
    const b = before[1]
    assert.match(b, /content:\s*'';/, `${name} ::before 须有 content`)
    assert.match(b, /position:\s*absolute;/, `${name} ::before 须绝对定位`)
    assert.match(b, /inset:\s*0;/, `${name} ::before 须 inset: 0 铺满标题栏`)
    assert.match(b, /z-index:\s*0;/, `${name} ::before 须 z-index: 0 位于内容之下`)
    assert.match(b, /pointer-events:\s*none;/, `${name} ::before 须 pointer-events: none 不拦截点击`)
    assert.match(
      b,
      /background:\s*linear-gradient\(to bottom, rgba\(255,\s*255,\s*255,\s*0\.55\) 0%, rgba\(255,\s*255,\s*255,\s*0\.18\) 46%, rgba\(0,\s*0,\s*0,\s*0\) 86%, rgba\(0,\s*0,\s*0,\s*0\) 100%\);/
      ,
      `${name} ::before 须含加强版顶部高光渐变（白 0.55 → 0.18、86% 后透明）`,
    )
    assert.match(
      b,
      /box-shadow:\s*inset 0 2px 0 rgba\(255,\s*255,\s*255,\s*0\.7\),\s*inset 1px 0 0 rgba\(255,\s*255,\s*255,\s*0\.2\),\s*inset -1px 0 0 rgba\(0,\s*0,\s*0,\s*0\.14\);/,
      `${name} ::before 须含内顶 2px 高光 + 左右倒角边 box-shadow`,
    )

    // 标题栏 ::after 底部 6px 投影层，向下溢出形成厚度，且不拦截点击
    const after = /\.dss-pane-header::after\s*\{([^}]*)\}/.exec(text)
    assert.ok(after, `${name} 须有 .dss-pane-header::after 规则`)
    const a = after[1]
    assert.match(a, /content:\s*'';/, `${name} ::after 须有 content`)
    assert.match(a, /position:\s*absolute;/, `${name} ::after 须绝对定位`)
    assert.match(a, /left:\s*0;/, `${name} ::after 须 left: 0`)
    assert.match(a, /right:\s*0;/, `${name} ::after 须 right: 0`)
    assert.match(a, /bottom:\s*-6px;/, `${name} ::after 须 bottom: -6px 向下溢出`)
    assert.match(a, /height:\s*6px;/, `${name} ::after 须 height: 6px`)
    assert.match(a, /z-index:\s*0;/, `${name} ::after 须 z-index: 0`)
    assert.match(a, /pointer-events:\s*none;/, `${name} ::after 须 pointer-events: none 不拦截点击`)
    assert.match(
      a,
      /background:\s*linear-gradient\(to bottom, rgba\(0,\s*0,\s*0,\s*0\.42\), rgba\(0,\s*0,\s*0,\s*0\.12\) 45%, rgba\(0,\s*0,\s*0,\s*0\)\);/
      ,
      `${name} ::after 须含由 rgba(0, 0, 0, 0.42) 经 0.12 渐隐到透明的 6px 投影渐变`,
    )

    // 输入区旧的全宽 seat 3D 规则须已移除：seat 恢复全宽透明区域，不再有背景/边框/圆角/投影
    assert.ok(
      !text.includes('border-radius: 14px 14px 0 0'),
      `${name} 不应再有旧的 seat 全宽 3D 顶部圆角规则`,
    )
    assert.doesNotMatch(
      text,
      /\[data-composer-seat\]\s*\{[^}]*box-shadow:/,
      `${name} seat 不应再承载 3D box-shadow（3D 须沿输入框卡片绘制）`,
    )
    assert.doesNotMatch(
      text,
      /\[data-composer-seat\]\s*\{[^}]*border-top:/,
      `${name} seat 不应再有 3D 上沿边框`,
    )

    // 输入框卡片（非 takeover）激活格：整格 3D 浮动，uv 与激活窗格浮动共用变量
    const cardRule = /\.dss-root:not\(\[data-takeover="true"\]\)\s*\.dss-pane\[data-active="true"\]\s*\[data-composer-seat\]\s*\[data-composer-card\]\s*\{([^}]*)\}/g
    const cardBlocks = [...text.matchAll(cardRule)].map((m) => m[1])
    assert.ok(cardBlocks.length > 0, `${name} 须有输入框卡片常态规则`)
    assert.ok(
      cardBlocks.some((block) => /box-shadow:\s*var\(--dss-float-rim\),\s*var\(--dss-float-shadow\)/.test(block)),
      `${name} 输入框卡片须用整格 3D 浮动阴影（var(--dss-float-rim), var(--dss-float-shadow)）`,
    )
    // 既有卡片高度与输入滚动规则不得被破坏
    assert.ok(
      cardBlocks.some((block) => /min-height:\s*calc\(var\(--dss-composer-h,\s*140px\)\s*-\s*48px\)/.test(block)),
      `${name} 输入框卡片 min-height 规则须保留`,
    )
    assert.match(
      text,
      /\[data-composer-seat\]\s*\[data-composer-card\]\s*\[data-input-scroll\]\s*\{[^}]*flex:\s*1 1 auto/,
      `${name} 输入滚动区填充规则须保留`,
    )
  }
})

test('输入事件触发时会保护已上滚的会话滚动位置（防止输入把会话滚向底部）', () => {
  const out = read('lib/client.js')
  for (const marker of [
    "addEventListener('beforeinput'",
    "addEventListener('compositionend'",
    "addEventListener('scroll'",
    "closest('[data-composer-seat]')",
    "querySelector('[data-conversation-scroll]')",
    'scrollTop = guard.top',
    "addEventListener('keydown', onKeyDown",
  ]) {
    assert.ok(out.includes(marker), `滚动守卫须包含 ${marker}`)
  }
})

test('窄屏时标题栏左侧预留 30px 以避开左上角会话树按钮', () => {
  const out = read('lib/client.js')
  assert.match(
    out,
    /@media\s*\(max-width:\s*1023px\)\s*\{[\s\S]*?\.dss-pane-header\s*\{[^}]*padding-left:\s*38px/,
    '窄屏（≤1023px）标题栏左内边距须为 38px（原 8px + 30px）',
  )
})

test('会话选择器按钮使用 V 形下拉图标与 3D 可按压样式', () => {
  const out = read('lib/client.js')
  assert.match(out, /\.dss-picker-btn\s*\{[^}]*width:\s*17px[^}]*height:\s*17px[^}]*border:\s*1px solid var\(--dsw-alias-border-l3\)[^}]*box-shadow:/s, 'picker 按钮须为 17x17 带边框与 3D 阴影')
  assert.match(out, /\.dss-picker-btn:active\s*\{[^}]*box-shadow:[^}]*inset/s, 'picker 按钮须有按下的内凹 3D 状态')
  assert.match(out, /\.dss-picker-icon\s*\{[^}]*width:\s*13px[^}]*height:\s*13px/, 'V 图标须为 13x13')
  assert.match(out, /className:\s*'dss-picker-icon'[^}]*viewBox:\s*'0 0 24 24'/, 'picker 按钮须渲染 dss-picker-icon SVG')
  assert.match(out, /d:\s*'M6 9l6 6 6-6'/, '图标须是 V 形 chevron 路径')
  assert.match(out, /strokeWidth:\s*2\.4/, 'V 形路径须用更粗描边')
})


test('选择器：V 按钮只列会话并带排序，+ 按钮新建空白会话（宿主原生新建页，不弹工作区列表）', () => {
  const out = read('lib/client.js')
  for (const marker of [
    'dss-picker-add-btn',
    'dss-picker-sort',
    'PICKER_SORT_KEY',
    'sortSessionOptions',
    'startNewSession',
    "dssLabel(t, 'newSession')",
    "dssLabel(t, 'sortTime')",
    "dssLabel(t, 'sortName')",
    "dssLabel(t, 'sortWorkspace')",
  ]) {
    assert.ok(out.includes(marker), `选择器新布局缺标记 ${marker}`)
  }
  for (const gone of ['dss-ws-picker', 'renderWorkspacePicker', 'toggleWorkspacePicker', 'createSessionInWorkspace(col, row, item.id)']) {
    assert.ok(!out.includes(gone), `旧工作区弹窗标记不得保留：${gone}`)
  }
})


test('单窗格状态隐藏激活格蓝色框（所有标题样式）', () => {
  const out = read('lib/client.js')
  assert.ok(out.includes("'data-single-pane'"), '根元素须输出 data-single-pane 属性')
  assert.ok(out.includes('cellCount({ columns }) <= 1'), '单窗格须按 cellCount <= 1 判定')
  assert.match(
    out,
    /\.dss-root\[data-single-pane="true"\]\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*box-shadow:\s*none/,
    '单窗格下各标题样式的激活格蓝色内描边须隐藏',
  )

})


test('输入区多行信息/图片撑高时向上扩展并缩短窗格（保持输入框下沿不动）', () => {
  const out = read('lib/client.js')
  assert.match(out, /composerExtraHeight/)
  assert.match(out, /setProperty\('--dss-composer-extra',\s*extra\s*\+\s*'px'\)/)
  assert.match(out, /composerContentOf|composerStack/)
  assert.ok(out.includes('observedComposer'), '须用 ResizeObserver 观察 composer 内容高度')
  assert.ok(out.includes("querySelector(activePaneSelector + ' [data-composer-seat]')"), '须定位激活格 composer seat')
})


test('激活格白色边框 + 可调静态余晖/动态扩展余晖（框线无流转、单窗格隐藏）', () => {
  const out = read('lib/client.js')
  assert.ok(out.includes('--dss-frame-line: #ffffff'), '激活格边框线须为白色')
  assert.ok(!out.includes('@property --dss-frame-angle'), '不得保留边框回转属性')
  assert.ok(!out.includes('dss-frame-turn'), '不得保留边框回转/流转动画')
  assert.ok(!out.includes('dss-active-halo::before'), '不得保留流转余晖伪元素')
  assert.ok(out.includes('@keyframes dss-halo-expand'), '须保留动态扩展余晖关键帧')
  const halo = /\.dss-active-halo\s*\{([^}]*)\}/s.exec(out)
  assert.ok(halo, '须存在激活格余晖层样式')
  assert.match(halo[1], /--dss-halo-rgb:\s*0,\s*0,\s*0/, '浅色主题下余晖默认黑色')
  assert.match(halo[1], /--dss-halo-blur:\s*calc\(36px \* var\(--dss-halo-level,\s*0\.5\)\)/, '静态余晖模糊半径须随 halo-level 缩放')
  assert.match(halo[1], /--dss-halo-spread:\s*calc\(12px \* var\(--dss-halo-level,\s*0\.5\)\)/, '静态余晖扩散半径须随 halo-level 缩放')
  assert.match(halo[1], /--dss-halo-alpha:\s*min\(1,\s*calc\(1\.6 \* var\(--dss-halo-level,\s*0\.5\)\)\)/, '静态余晖透明度须随 halo-level 缩放')
  assert.match(halo[1], /box-shadow:\s*0 0 var\(--dss-halo-blur\) var\(--dss-halo-spread\) rgba\(var\(--dss-halo-rgb\), var\(--dss-halo-alpha\)\)/, '静态余晖须使用强度变量生成阴影')
  assert.ok(!halo[1].includes('animation:'), '静态余晖默认不得有动画')
  assert.match(out, /\.dss-root\[data-focus-alert="true"\]\s+\.dss-active-halo\s*\{[^}]*animation:\s*dss-halo-expand\s+2\.2s\s+ease-in-out\s+infinite/s, '动态勾选时余晖才绑定扩展动画')
  assert.match(out, /@keyframes\s+dss-halo-expand\s*\{[\s\S]*?box-shadow:\s*0 0 18px 6px rgba\(var\(--dss-halo-rgb\),\s*0\.8\)/s, '动态余晖须向边框外扩张发光')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-active-halo\s*\{[^}]*--dss-halo-rgb:\s*255,\s*255,\s*255/s, '深色主题下余晖改为白色')
  assert.ok(out.includes("className: 'dss-active-halo'"), '激活格须渲染独立余晖层')
  assert.match(out, /\.dss-root\[data-single-pane="true"\]\s+\.dss-active-halo\s*\{[^}]*display:\s*none/s, '单窗格须隐藏余晖层')
  assert.match(out, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\.dss-root\[data-focus-alert="true"\]\s+\.dss-active-halo\s*\{[^}]*animation:\s*none/s, 'reduced-motion 须关闭余晖动态')
  assert.match(out, /\.dss-root\[data-single-pane="true"\][^}]*::after\s*\{[^}]*display:\s*none/s, '单窗格须隐藏 card 白色边框')
  assert.match(out, /\.dss-root\[data-single-pane="true"\]\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*box-shadow:\s*none/s, '单窗格须隐藏白色内描边')
})


test('分屏菜单「激活窗格提醒」：静态滑杆 + 动态勾选，动态时滑杆失效、动作接线', () => {
  const out = read('lib/client.js')
  assert.ok(out.includes("'data-focus-alert'"), '根元素须输出 data-focus-alert 属性')
  assert.ok(out.includes("dssLabel(t, 'focusAlert')"), '菜单须渲染 focusAlert 标题')
  assert.ok(out.includes("dssLabel(t, 'haloStatic')"), '菜单须渲染静态标题')
  assert.ok(out.includes("dssLabel(t, 'haloDynamic')"), '菜单须渲染动态标题')
  assert.ok(out.includes('dss-halo-slider'), '菜单须有静态余晖滑杆')
  assert.match(out, /type:\s*'range'[^}]*className:\s*'dss-height-slider dss-halo-slider'/s, '静态余晖须为 range 滑杆')
  assert.match(out, /min:\s*HALO_LEVEL_MIN[^}]*max:\s*HALO_LEVEL_MAX[^}]*step:\s*HALO_LEVEL_STEP[^}]*value:\s*haloLevel/s, '静态滑杆范围/步进/值须绑定 haloLevel')
  assert.ok(out.includes('disabled: strongFocus'), '动态勾选时静态滑杆须禁用')
  assert.ok(out.includes('setHaloLevel(value)'), '滑杆须调用 setHaloLevel 动作')
  assert.ok(out.includes('setHaloLevel,'), '控制器 setHaloLevel 须注入根组件')
  assert.ok(out.includes('dss-focus-toggle'), '动态勾选框须存在')
  assert.match(out, /checked:\s*strongFocus/, '动态勾选受控于 strongFocus')
  assert.ok(out.includes('setStrongFocus(checked)'), '动态勾选须调用 setStrongFocus 动作')
  assert.ok(out.includes('setStrongFocus,'), '控制器 setStrongFocus 须注入根组件')
  assert.ok(out.includes("'--dss-halo-level'"), '根元素须输出 --dss-halo-level 变量')
  assert.ok(!out.includes('.dss-root[data-focus-alert="false"] .dss-active-halo {\n  display: none'), '关闭动态不再隐藏余晖，改为静态形态')
})


test('激活窗格浮动基础效果：z-index 抬升 + 明暗主题浮起阴影（单窗格不浮起）', () => {
  const out = read('lib/client.js')
  assert.match(out, /\.dss-pane\[data-active="true"\]\s*\{[^}]*--dss-float-shadow:\s*0 22px 48px rgba\(15, 23, 42, 0\.34\)/s, '激活格须定义更强的浅色主题浮起阴影')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*--dss-float-shadow:\s*0 24px 56px rgba\(0, 0, 0, 0\.9\)[^}]*0 0 26px rgba\(255, 255, 255, 0\.14\)/s, '深色主题须定义更强浮起阴影与柔和亮边光环')
  assert.match(out, /\.dss-pane\[data-active="true"\]\s*\{[^}]*--dss-float-rim:\s*inset 0 0 0 1px rgba\(15, 23, 42, 0\.08\),\s*inset 0 1px 0 rgba\(255, 255, 255, 0\.5\)/s, '激活格须定义浅色全周细边与顶部高光边')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*--dss-float-rim:\s*inset 0 0 0 1px rgba\(255, 255, 255, 0\.14\),\s*inset 0 1px 0 rgba\(255, 255, 255, 0\.3\)/s, '深色主题须定义全周亮边与顶部高光边')
  assert.match(out, /\.dss-root:not\(\[data-single-pane="true"\]\)\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*z-index:\s*3/s, '多窗格激活格须抬升 z-index')
  for (const style of ['bar', 'underline', 'pill', 'minimal']) {
    assert.match(
      out,
      new RegExp(`\\.dss-root\\[data-header-style="${style}"\\]\\s+\\.dss-pane\\[data-active="true"\\]\\s*\\{[^}]*box-shadow:[^}]*var\\(--dss-float-shadow\\)`, 's'),
      `${style} 激活格须叠加浮起阴影`,
    )
  }
  assert.match(out, /\.dss-root\[data-header-style="card"\]\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*box-shadow:\s*var\(--dss-float-rim\),\s*var\(--dss-float-shadow\)/s, 'card 激活格须使用顶部高光与浮起阴影')
  assert.match(out, /\.dss-root\[data-single-pane="true"\]\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*box-shadow:\s*none/s, '单窗格非 card 仍不浮起')
  assert.match(out, /\.dss-root\[data-single-pane="true"\]\[data-header-style="card"\]\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*box-shadow:\s*var\(--dsw-elevation-soft\)/s, '单窗格 card 保持原阴影不浮起')
})


test('激活窗格提醒标题行与滑杆/动态行均显示，动态动画/静态形态由 data-focus-alert 控制', () => {
  const out = read('lib/client.js')
  assert.ok(!out.includes('.dss-focus-alert-row {\n  display: none'), '激活窗格提醒标题行不得被隐藏')
  assert.ok(out.includes('dss-focus-alert-row'), '激活窗格提醒标题行标记保留')
  assert.ok(out.includes('dss-halo-row'), '静态滑杆+动态勾选行标记存在')
  assert.match(out, /\.dss-root\[data-focus-alert="true"\]\s+\.dss-active-halo\s*\{[^}]*animation:\s*dss-halo-expand/s, '动态状态由 data-focus-alert=true 启用扩展动画')
})


test('整格浮动外观：激活窗格圆角表面 + 提升底色 + 无蓝线（仅多窗格）', () => {
  const out = read('lib/client.js')
  assert.match(out, /\.dss-root:not\(\[data-single-pane="true"\]\):not\(\[data-header-style="card"\]\)\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*border-radius:\s*10px/s, '非 card 激活格须整格圆角 10px')
  assert.match(out, /\.dss-root:not\(\[data-single-pane="true"\]\)\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*background:\s*#ffffff/s, '浅色主题激活格须为纯白底色')
  assert.match(out, /\.dss-root:not\(\[data-single-pane="true"\]\):not\(\[data-header-style="card"\]\)\s+\.dss-pane\[data-active="true"\]\s+\.dss-pane-header\s*\{[^}]*border-top-left-radius:\s*10px/s, '非 card 激活格标题左上圆角')
  assert.match(out, /\.dss-root:not\(\[data-single-pane="true"\]\):not\(\[data-header-style="card"\]\)\s+\.dss-pane\[data-active="true"\]\s+\.dss-pane-body\s*\{[^}]*border-bottom-left-radius:\s*10px/s, '非 card 激活格主体底部圆角')
})


test('暗色配色方案：灰底 + 灰色非激活格 + 纯黑激活格与输入框', () => {
  const out = read('lib/client.js')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-root\s*\{[^}]*background:\s*#3a3a40/s, '深色主题根背景须为灰色 #3a3a40')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-root\s+\.dss-pane\s*\{[^}]*background:\s*#3a3a40/s, '深色主题窗格默认背景须为灰色')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-root\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*background:\s*#000/s, '深色主题激活窗格须为纯黑背景')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-root\s+\.dss-pane:not\(\[data-active="true"\]\)\s+\.dss-pane-header:not\(\[data-status\]\)\s*\{[^}]*background:\s*#3a3a40/s, '深色主题非激活标题栏须为灰色')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-root\s+\.dss-pane\[data-active="true"\]\s+\.dss-pane-header:not\(\[data-status\]\)\s*\{[^}]*background:\s*#000/s, '深色主题激活标题栏须为纯黑')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-root\s+\.dss-pane\[data-active="true"\]\s+\[data-composer-seat\]\s+\[data-composer-card\]\s*\{[^}]*background:\s*#000/s, '深色主题输入框卡片须为纯黑背景')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-root\s+\.dss-pane\[data-active="true"\]\s+\[data-composer-seat\]\s*\{[^}]*background:\s*transparent[^}]*--dsw-specific-menu:\s*#000/s, '深色主题输入区 seat 须透明（灰底由根背景透出，且不遮挡窗格下沿余晖），任务/目标/队列 dock 变量须为纯黑')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-root\s+\.dss-pane\[data-active="true"\]\s+\[data-composer-seat\]\s*\{[^}]*--dsw-specific-input-major:\s*#000/s, '深色主题输入区 token 须为纯黑')
  assert.ok(!out.includes('91%, var(--dsw-alias-label-primary) 9%'), '不得保留旧的暗色激活格 91/9 灰色提亮方案')
})


test('浅色配色方案：加强灰底与弱化非激活格 + 纯白激活格与输入区', () => {
  const out = read('lib/client.js')
  assert.match(out, /body:not\(\[data-ds-dark-theme\]\)\s+\.dss-root\s*\{[^}]*background:\s*#f0f0f3/s, '浅色根页面背景须加强为灰色 #f0f0f3')
  assert.match(out, /body:not\(\[data-ds-dark-theme\]\)\s+\.dss-root\s+\.dss-pane\s*\{[^}]*background:\s*#f0f0f3/s, '浅色非激活窗格默认背景须为灰色')
  assert.match(out, /body:not\(\[data-ds-dark-theme\]\)\s+\.dss-root:not\(\[data-single-pane="true"\]\)\s+\.dss-pane:not\(\[data-active="true"\]\)\s*\{[^}]*opacity:\s*0\.78/s, '浅色非激活窗格须降低不透明度弱化识读')
  assert.match(out, /body:not\(\[data-ds-dark-theme\]\)\s+\.dss-root\s+\.dss-pane\[data-active="true"\]\s*\{[^}]*background:\s*#ffffff/s, '浅色激活窗格须为纯白背景')
  assert.match(out, /body:not\(\[data-ds-dark-theme\]\)\s+\.dss-root\s+\.dss-pane\[data-active="true"\]\s+\.dss-pane-header:not\(\[data-status\]\)\s*\{[^}]*background:\s*#ffffff/s, '浅色激活标题栏须为纯白（状态色保留）')
  assert.match(out, /body:not\(\[data-ds-dark-theme\]\)\s+\.dss-root\s+\.dss-pane\[data-active="true"\]\s+\[data-composer-seat\]\s*\{[^}]*background:\s*transparent[^}]*--dsw-specific-menu:\s*#ffffff[^}]*--dsw-specific-input-major:\s*#ffffff/s, '浅色输入区 seat 须透明且 dock/输入框 token 为纯白')
  assert.match(out, /body:not\(\[data-ds-dark-theme\]\)\s+\.dss-root\s+\.dss-pane\[data-active="true"\]\s+\[data-composer-seat\]\s+\[data-composer-card\]\s*\{[^}]*background:\s*#ffffff/s, '浅色输入框卡片须为纯白背景')
})


test('激活格余晖随标题状态变色（running 黄 / pending 红 / done 绿，明暗主题一致）', () => {
  const out = read('lib/client.js')
  for (const [status, rgb] of [
    ['running', '255, 212, 0'],
    ['pending', '230, 0, 18'],
    ['done', '34, 197, 94'],
  ]) {
    const re = new RegExp(
      `\\.dss-root\\s+\\.dss-pane\\[data-active="true"\\]:has\\(\\s*>?\\s*\\.dss-pane-header\\[data-status="${status}"\\]\\s*\\)\\s+\\.dss-active-halo\\s*\\{[^}]*--dss-halo-rgb:\\s*${rgb.replace(/, /g, ',\\s*')}`,
      's',
    )
    assert.match(out, re, `${status} 状态余晖须变为 rgb(${rgb})`)
  }
  assert.match(out, /\.dss-active-halo\s*\{[^}]*--dss-halo-rgb:\s*0,\s*0,\s*0/s, '无状态默认浅色余晖保持黑色')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-active-halo\s*\{[^}]*--dss-halo-rgb:\s*255,\s*255,\s*255/s, '无状态默认深色余晖保持白色')
})


test('拖动分割线合并时按方向保留面积增加的窗格（横竖一致）', () => {
  const out = read('lib/client.js')
  const src = read('src/ui.mjs')
  assert.match(out, /removeVertical\(index,\s*fraction\s*<\s*initialVertical\s*\?\s*'right'\s*:\s*'left'\)/, '竖线拖动：向左合并保留右列（扩张），向右保留左列（扩张）')
  assert.match(out, /const initialVertical\s*=\s*[^\n]+/, '竖线拖动须取原分割线位置判断方向')
  assert.match(out, /removeHorizontal\(colIndex,\s*splitIndex,\s*fraction\s*<\s*base\s*\?\s*1\s*:\s*0\)/, '横线拖动：向上合并保留下行（扩张），向下保留上行（扩张）')
  assert.match(out, /const initialSplit\s*=\s*[^\n]+/, '横线拖动须取原分割比例判断方向')
  assert.match(src, /for \(let si = 0; si < splits\.length; si\+\+\)/, '须渲染多条横线')
})


test('V 选择器只列会话并过滤 blank；已无工作区弹窗（+ 走原生新建页）', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  const pickerSrc = read('src/picker.mjs')
  const start = src.indexOf('const renderPicker =')
  const end = src.indexOf('const renderPane =', start)
  assert.ok(start >= 0 && end > start, '须能定位 renderPicker 块')
  const block = src.slice(start, end)
  assert.ok(!block.includes('createSessionInWorkspace'), 'V 选择器不得调用工作区新建会话')
  assert.ok(!block.includes('dss-picker-workspace'), 'V 选择器不得渲染工作区行')
  assert.ok(!block.includes('availableWorkspaceOptions'), 'V 选择器不得读取工作区选项')
  assert.ok(pickerSrc.includes('if (row.blank === true) continue'), 'availableSessionOptions 须过滤 blank 空白会话')
  assert.ok(out.includes('row.blank === true'), '构建产物须包含 blank 过滤')
})


test('静态余晖中位点：haloLevel=50 时黑白主题分别对应黑色/白色中间态', () => {
  const out = read('lib/client.js')
  // level 0.5：blur 18px、spread 6px、alpha 0.8，明暗主题分别以黑色/白色作为静态常态
  assert.match(out, /\.dss-active-halo\s*\{[^}]*--dss-halo-blur:\s*calc\(36px \* var\(--dss-halo-level,\s*0\.5\)\)[^}]*--dss-halo-spread:\s*calc\(12px \* var\(--dss-halo-level,\s*0\.5\)\)[^}]*--dss-halo-alpha:\s*min\(1,\s*calc\(1\.6 \* var\(--dss-halo-level,\s*0\.5\)\)\)/s, '静态余晖中位映射须为 18px/6px/0.8')
  assert.match(out, /body\[data-ds-dark-theme\]\s+\.dss-active-halo\s*\{[^}]*--dss-halo-rgb:\s*255,\s*255,\s*255/s, '深色静态中位余晖为白色')
  assert.ok(out.includes("const haloLevel = typeof haloLevelState === 'number'"), 'root 须归一化 haloLevel')
})


test('空窗格：渲染宿主无会话新建页（SessionProvider empty 分支），+ 仅非空窗格显示', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  const rpStart = src.indexOf('const renderPane = (col, row, sid, heightPct) => {')
  const rpEnd = src.indexOf('const columnNodes = []', rpStart)
  const block = src.slice(rpStart, rpEnd)
  assert.ok(block.includes("empty: () => renderFactorySlot('conversation.content', { variant: 'main', phase: 'hero', hero: true })"), '空窗格须渲染宿主无会话新建页')
  assert.ok(block.includes("...(sid ? [dssEl('button', {"), '+ 按钮仅在非空窗格显示')
  assert.ok(block.includes("if (typeof startNewSession === 'function') startNewSession()"), '+ 按钮须调用 startNewSession 新建空白会话')
  assert.ok(!block.includes('toggleWorkspacePicker'), '不得再弹工作区列表')
  assert.ok(out.includes('dss-hero-host'), 'hero 宿主容器样式须存在')
})


test('更名按钮：铅笔图标、当前会话更名弹层与 controller 动作接线', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.ok(src.includes("key: 'rename-btn'"), '标题栏须有 rename-btn')
  assert.ok(src.includes('dss-rename-btn'), '更名按钮须复用 3D 按钮样式类')
  assert.ok(src.includes('M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25z'), '更名按钮须使用铅笔编辑图标')
  assert.ok(src.includes("dssLabel(t, 'renameSession')"), '更名按钮/弹层须有 renameSession 文案')
  assert.ok(src.includes('openRename(col, row, sid)'), '更名按钮点击须打开当前会话更名弹层')
  assert.ok(src.includes('dss-rename-input'), '更名弹层须有输入框')
  assert.ok(src.includes('renameSave') && src.includes('renameCancel'), '更名弹层须有保存/取消按钮')
  assert.ok(src.includes('renameSession(target.sid, value)'), '保存须调用 controller renameSession')
  assert.ok(out.includes('renameSession,'), '控制器 renameSession 须注入根组件')
  assert.match(src, /\(sid !== null && sid !== undefined && sid !== ''\s*\?\s*\[dssEl\('button', \{\s*key: 'rename-btn'/, '无会话时（sid 为空）不显示更名按钮')
  assert.ok(src.includes("dss-rename-btn"), '更名按钮须带 dss-rename-btn 类')
})


test('输入框下方统计/运行信息行位于卡片阴影之上且明暗主题文字均与输入文字同色', () => {
  const out = read('lib/client.js')
  assert.match(out, /\.dss-root:not\(\[data-takeover="true"\]\) \.dss-pane\[data-active="true"\] \[data-composer-seat\] \[data-composer-dock\]\s*\{[^}]*position:\s*relative[^}]*z-index:\s*1/s, 'composer dock 须抬到卡片阴影之上')
  assert.match(out, /\.dss-root \.dss-pane\[data-active="true"\] \[data-composer-seat\] \[data-composer-dock\][^{]*\{[^}]*color:\s*var\(--dsw-alias-label-primary\)/s, 'dock 文字须在明暗主题下均与输入文字同色')
})


test('聚焦模式：左上角放大按钮、动画扩展、Esc/空白退出、占位与余晖保留', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.ok(src.includes("key: 'focus-btn'"), '每个窗格标题栏须有放大按钮 focus-btn')
  assert.ok(src.includes('dss-picker-btn dss-focus-btn'), '放大按钮须复用 3D 按钮样式')
  assert.ok(src.includes('M4 9V4h5'), '放大按钮须使用四角扩展图标')
  assert.ok(src.includes("dssLabel(t, focused ? 'exitFocus' : 'focusPane')"), '聚焦模式按钮文案须切换为退出/放大')
  assert.ok(src.includes("enterNative('focus', sid)"), '放大按钮点击须进入宿主原生单会话（方案 C）')
  assert.ok(src.includes('focusPaneRect(width, height, 30)'), '目标矩形须四边各留 30px')
  assert.ok(out.includes('focusPaneRect'), '构建产物须包含 focusPaneRect 几何函数')
  assert.match(out, /\.dss-pane\[data-focused="true"\]\s*\{[^}]*position:\s*fixed[^}]*z-index:\s*2000[^}]*padding-bottom:\s*calc\(var\(--dss-composer-h,\s*140px\)\s*\+\s*var\(--dss-composer-headroom,\s*10px\)\s*\+\s*var\(--dss-composer-extra,\s*0px\)\)/s, '聚焦窗格须 fixed 浮层并预留 composer 高度')
  assert.match(out, /\.dss-focus-backdrop\s*\{[^}]*position:\s*fixed[^}]*inset:\s*0[^}]*z-index:\s*1900/s, '聚焦背景点击层须覆盖视口')
  assert.ok(src.includes("className: 'dss-pane-placeholder'"), '聚焦时须保留原格占位以维持布局')
  assert.ok(src.includes('requestExitFocus'), '输入框周边空白/背景点击须走 requestExitFocus')
  assert.match(src, /if \(!el\.closest\('\[data-composer-seat\]'\)\) return[\s\S]{0,300}if \(el\.closest\('\[data-composer-card\]'\)\) return[\s\S]{0,300}exitFocus\(\)/, '点击输入框周边空白须退出聚焦且不误伤卡片内交互')
  assert.ok(src.includes("'data-focus-pane': focusPane ? 'true' : undefined"), '根元素须输出聚焦状态属性')
  assert.match(out, /280ms cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)/, '窗格扩展/缩回须有 280ms 边界动画')
  assert.match(out, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.dss-pane\[data-focused="true"\][\s\S]*?transition:\s*none/s, 'reduced-motion 须关闭聚焦动画')
  assert.doesNotMatch(src, /focusEl[\s\S]{0,400}dss-band-left/, 'composer band 不得跟随聚焦窗格 rect 变化')
  assert.ok(src.includes('focusBandRef.current'), 'composer band 须用聚焦最终目标（focusBandRef）而非逐帧窗格 rect')
  assert.match(src, /focusBandRef\.current\s*=\s*focusPane && \(focusPane\.phase === 'to' \|\| focusPane\.phase === 'steady'\) \? focusPane\.to : null/, 'composer 与窗格须同帧启动（from 阶段不改 band，to/steady 才用聚焦目标）')
  assert.match(out, /left 280ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\), top 280ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\), width 280ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\), height 280ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\)/, '窗格 280ms 同缓动动画须保留')
  assert.match(out, /\.dss-root\[data-focus-pane="true"\] \.dss-pane\[data-active="true"\] \[data-composer-seat\]\s*\{[^}]*transition:\s*left 280ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\), width 280ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\), bottom 280ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\)/s, 'composer seat 须与窗格同缓动同时长')
  assert.match(out, /const band = focusBandRef\.current \|\| rect/, 'measure 须在聚焦时使用最终目标 band')
  assert.match(out, /\.dss-root\[data-focus-pane="true"\] \.dss-pane\[data-active="true"\] \[data-composer-seat\]\s*\{[^}]*transition:\s*left 280ms[^}]*width 280ms[^}]*bottom 280ms/s, '聚焦时 composer seat 须一次性过渡到最终位置')
  const halo = src.slice(src.indexOf('const haloNode ='), src.indexOf('const haloNode =') + 400)
  assert.ok(halo.includes("isActive && !singlePane"), '聚焦模式继续沿用激活窗格余晖层')
})

test('聚焦模式中英文文案均存在', () => {
  const src = read('src/locales.mjs')
  assert.ok(src.includes("focusPane: '放大窗格'") && src.includes("focusPane: 'Enlarge pane'"), '须有中英文 focusPane')
  assert.ok(src.includes("exitFocus: '缩小窗格'") && src.includes("exitFocus: 'Shrink pane'"), '须有中英文 exitFocus')
})


test('标题栏双击放大、聚焦中双击恢复与缩小按钮图标切换', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.ok(src.includes('isFocusDblClickIgnored'), '须有双击目标过滤 helper')
  assert.ok(src.includes('FOCUS_DBLCLICK_IGNORE'), '须定义双击忽略的交互选择器')
  assert.ok(src.includes('[data-composer-card]') && src.includes('[contenteditable="true"]'), '双击过滤须保护输入卡片与可编辑区')
  assert.ok(src.includes('onDoubleClick: (event) => {'), '窗格根须绑定 onDoubleClick')
  assert.ok(src.includes("const inHeader = !!(target && typeof target.closest === 'function' && target.closest('.dss-pane-header'))"), '双击处理须识别标题栏命中')
  assert.ok(src.includes("if (isActive && inHeader && sid && typeof enterNative === 'function') enterNative('focus', sid)"), '激活状态下双击标题栏须进入宿主原生单会话（方案 C）')
  assert.ok(src.includes("focused ? 'M9 4v5H4M15 20v-5h5M15 4v5h5M9 20v-5H4' : 'M4 9V4h5M20 15v5h-5M20 9V4h-5M4 15v5h5'"), '放大后按钮须切换为缩小图标')
  assert.ok(out.includes("dssLabel(t, focused ? 'exitFocus' : 'focusPane')"), '放大后按钮文案须切换为缩小窗格')
  assert.ok(src.includes("focused ? 'M9 4v5H4"), '构建产物须包含缩小图标')
})


test('聚焦模式浮动效果与宿主弹层层级：动画进入/退出解除、模型/权限等 portal 抬升', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.ok(src.includes('--dss-focus-float-rim') && src.includes('--dss-focus-float-shadow'), '须定义聚焦态输入卡片浮动阴影变量')
  assert.match(out, /\.dss-root\[data-focus-pane="true"\] \.dss-pane\[data-active="true"\] \[data-composer-seat\] \[data-composer-card\]\s*\{[^}]*transition:\s*box-shadow 280ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\)/s, '聚焦时输入卡片 box-shadow 须随 280ms 动画过渡')
  assert.match(out, /\.dss-root\[data-focus-float="true"\] \.dss-pane\[data-active="true"\] \[data-composer-seat\] \[data-composer-card\]\s*\{[^}]*box-shadow:\s*var\(--dss-focus-float-rim\),\s*var\(--dss-focus-float-shadow\)/s, '仅在聚焦态浮起阶段生成聚焦浮动效果')
  assert.ok(src.includes("'data-focus-float': focusPane && (focusPane.phase === 'to' || focusPane.phase === 'steady') ? 'true' : undefined"), 'data-focus-float 仅在 to/steady 阶段输出，closing 解除')
  assert.ok(src.includes("body.classList.add('dss-focus-active')") && src.includes("body.classList.remove('dss-focus-active')"), '聚焦期间须给 body 加/移除 dss-focus-active')
  assert.ok(src.includes('isHostOverlayOpen'), '聚焦 Esc 须识别宿主打开的 menu/listbox/dialog')
  assert.ok(src.includes('overflow-y: visible') && !src.includes('overflow-y: auto'), 'composer seat 不得用 overflow 裁剪宿主内联弹层（如斜杠命令）')
  assert.ok(src.includes("el.closest('.dss-menu, .dss-picker, .dss-rename')"), 'isHostOverlayOpen 只排除插件自身弹层，宿主弹层在 root 内也须识别')
  assert.match(src, /if \(isHostOverlayOpen\(\)\) return[\s\S]{0,120}exitFocus\(\)/, '宿主弹层打开时 Esc 不得退出聚焦')
  assert.match(src, /win\.addEventListener\('keydown', onKeyDown, true\)[\s\S]{0,160}win\.removeEventListener\('keydown', onKeyDown, true\)/, '聚焦 Esc 须用捕获阶段先于宿主弹层关闭判断')
  assert.match(out, /body\.dss-focus-active \[role="menu"\],[\s\S]{0,260}body\.dss-focus-active \[role="tooltip"\]\s*\{[^}]*z-index:\s*3000\s*!important/s, '聚焦期间宿主 menu/listbox/dialog/tooltip portal 须抬到聚焦层之上')
  assert.match(out, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\[data-composer-card\][\s\S]*?transition:\s*none/s, 'reduced-motion 须关闭输入卡片阴影过渡')
})


test('竖线合并重分配：外缘消失均分 0.5、中间列消失均分中列（两线中点），带 280ms 动画', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.ok(out.includes('verticalRebalanceTarget'), '构建产物须包含 verticalRebalanceTarget')
  assert.ok(src.includes('startVerticalRebalance'), '须有竖线重分配动画入口')
  assert.match(src, /const target = verticalRebalanceTarget\(current, index, fraction, width\)/, '合并前须计算重分配目标')
  assert.match(src, /const from = current\.filter\(\(_, i\) => i !== index\)/, '须取删线后的剩余竖线比例作为动画起点')
  assert.match(src, /startVerticalRebalance\(from, target\)/, '列消失后须触发竖线重分配动画')
  assert.match(src, /if \(mountedRef\.current\) finishCommit\(\)/, '重分配动画 280ms 结束后须提交 setVertical(to)')
  assert.match(src, /cols\[i\]\.animate\(\[\{ width: \(fromW\[i\] \* 100\) \+ '%' \}, \{ width: \(toW\[i\] \* 100\) \+ '%' \}\]/, '列宽须用 WAAPI 从 from 动画到 to（不每帧 setState）')
  assert.match(src, /lines\[i\]\.animate\(\[\{ left: \(from\[i\] \* 100\) \+ '%' \}, \{ left: \(to\[i\] \* 100\) \+ '%' \}\]/, '竖线位置须用 WAAPI 从 from 动画到 to')
  assert.ok(src.includes('if (verticalAnimRef.current) return'), '重分配动画期间须避免重复拖动')
  assert.ok(!src.includes('setVerticalAnim('), '动画不得每帧 setState')
})


test('新增列同步压缩既有列：右侧新列 + 既有列按 fraction 同比例压缩 + 280ms 动画', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.ok(out.includes('canAddVerticalCompressed'), '构建产物须包含 canAddVerticalCompressed')
  assert.match(src, /if \(!canAddVerticalCompressed\(current, f, width, \{ maxVertical: MAX_VERTICAL \}\)\) return/, '新增列须用压缩合法性检查')
  assert.ok(src.includes('compressedAddRange(current, width, { minPanePx: 120 })'), '新增列须按可行区间夹紧 fraction（与横线共用）')
  assert.match(src, /const from = \[\.\.\.current, 1\]/, '新增列动画起点须把新列放在右缘（第三条边界=1）')
  assert.match(src, /const to = \[\.\.\.current\.map\(v => v \* f\), f\]/, '新增列动画终点须按 f 压缩既有列并追加新边界')
  assert.match(src, /addVertical\(f\)[\s\S]{0,120}startVerticalAnimation\(from, to, 'none'\)/, '提交新列后须启动压缩动画')
  assert.match(src, /if \(verticalAnimRef\.current\) return/, '新增列动画期间须避免重复拖动')
})

test('窗格历史导航按钮：标题栏右侧左右箭头、无步禁用、中英词条齐全', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('dss-hist-btn'), '标题栏须有历史导航按钮')
  assert.ok(src.includes("dssLabel(t, 'histBack')"), '回退按钮须用 histBack 文案')
  assert.ok(src.includes("dssLabel(t, 'histForward')"), '前进按钮须用 histForward 文案')
  assert.ok(src.includes('paneHistoryPick') && src.includes('paneHistoryMove'), '须接历史导航纯函数')
  assert.match(src, /\.dss-hist-nav\s*\{[^}]*margin-left:\s*auto;/, '历史导航须靠标题栏右端对齐')
  assert.match(src, /\.dss-hist-nav\s*\{[^}]*margin-right:\s*10px;/, '历史进退 + 关闭按钮组须再向左 5px（距分屏按钮多 5px 间距）')
  assert.match(src, /disabled: !hist\.back\.some/, '无步时回退按钮须禁用')
  assert.match(src, /disabled: !hist\.forward\.some/, '无步时前进按钮须禁用')
  assert.ok(LOCALES.zh.histBack && LOCALES.en.histBack, 'zh/en 须有 histBack')
  assert.ok(LOCALES.zh.histForward && LOCALES.en.histForward, 'zh/en 须有 histForward')
})

test('工具栏宽度实测写入 --dss-split-space 供最右列标题栏动态避让', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('--dss-split-space'), '须写入 --dss-split-space 变量')
  assert.ok(src.includes('ResizeObserver'), '须观测工具栏尺寸变化')
  assert.ok(src.includes('dss-toolbar'), '须引用工具栏节点')
})

test('历史导航：被其它窗格占用的会话提示加红框闪三下，再点跳过', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.ok(src.includes('paneHistoryPick') && src.includes('paneHistoryMove'), '须用 pick/move 纯函数处理占用与跳过')
  assert.ok(src.includes('dss-pane-flash'), '须有红框闪动类')
  assert.match(out, /@keyframes dss-pane-flash/, '须有红框闪动 keyframes')
  assert.match(out, /dss-pane-flash 0\.8s ease-in-out 3/, '红框须闪动三下')
  assert.ok(LOCALES.zh.histInOtherPane && LOCALES.en.histInOtherPane, 'zh/en 须有占用提示词条')
  assert.ok(src.includes('histInOtherPane'), 'UI 须消费占用提示词条')
  assert.ok(/notify\(/.test(src), '须调用控制器 notify 显示提示')
})


test('多横线（每列最多 5 条）与极窄列标题栏自适应静态断言', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.match(src, /import \{[^}]*MAX_HORIZONTAL[^}]*\} from '\.\/core\.mjs'/, 'UI 须从 core 引入 MAX_HORIZONTAL')
  assert.match(src, /splits\.length < MAX_HORIZONTAL/, '横线控制点须按每列 5 条上限隐藏')
  assert.match(src, /if \(splits\.length >= MAX_HORIZONTAL\) return/, '新增横线提交前须检查每列 5 条上限')
  assert.match(src, /horizontalDropAction\(splits, splitIndex, fraction, height\)/, '横线拖动须按 splits + splitIndex 判定')
  assert.match(src, /removeHorizontal\(colIndex, splitIndex, fraction < base \? 1 : 0\)/, '多横线删除须传 splitIndex 与保留方向')
  assert.match(src, /moveHorizontal\(colIndex, splitIndex, result\.fraction\)/, '多横线移动须传 splitIndex')
  assert.match(src, /key: 'hline-' \+ col \+ '-' \+ si/, '多条横线须有独立 key')
  assert.match(out, /dss-column\[data-compact="true"\] \.dss-title/, '构建产物须含极窄列标题收缩规则')
  assert.doesNotMatch(out, /dss-column\[data-compact="true"\] \.dss-title-text\s*\{\s*display:\s*none/, '极窄列不得隐藏标题文字（省略号截断保持可见）')
  assert.match(out, /dss-column\[data-narrow="true"\] \.dss-hist-nav/, '构建产物须含极窄列隐藏历史导航的规则')
  assert.ok(src.includes("el.setAttribute('data-compact', 'true')"), '测量须按列宽写入 data-compact')
  assert.ok(src.includes("el.setAttribute('data-narrow', 'true')"), '测量须按列宽写入 data-narrow')
  assert.match(src, /setVertical\(to\)/, 'N 列合并重分配动画收尾须提交目标数组')
})


test('窗格关闭按钮：位于历史进退右侧、关闭当前格并保留至少一格', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  const backIdx = src.indexOf("key: 'hist-back'")
  const fwdIdx = src.indexOf("key: 'hist-forward'")
  const closeIdx = src.indexOf("key: 'close-pane-btn'")
  assert.ok(backIdx >= 0 && fwdIdx > backIdx, '历史进退按钮顺序须为 back → forward')
  assert.ok(closeIdx > fwdIdx, '关闭按钮须位于历史进退按钮右边')
  assert.ok(src.includes("className: 'dss-picker-btn dss-close-btn'"), '关闭按钮须复用 3D 按钮样式')
  assert.ok(src.includes("dssLabel(t, 'closePane')"), '关闭按钮须用 closePane 文案')
  assert.match(src, /closeCell\(col, row\)/, '点击关闭按钮须关闭当前窗格')
  assert.match(src, /disabled: singlePane/, '仅剩一个窗格时关闭按钮须禁用')
  assert.match(src, /margin-right:\s*10px;/, '历史/关闭按钮组须整体再左移 5px')
  assert.ok(LOCALES.zh.closePane && LOCALES.en.closePane, 'zh/en 须有 closePane 文案')
  assert.match(out, /closeCell/, '构建产物须包含 closeCell')
})


test('更名按钮移到会话标题后并随标题伸缩；标题始终可见（超长/缩窄省略号截断，不隐藏）', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  const titlePos = src.indexOf("className: 'dss-title'")
  const histPos = src.indexOf("key: 'hist-nav'", titlePos)
  assert.ok(titlePos >= 0 && histPos > titlePos, '须能定位 .dss-title 到 hist-nav 的渲染块')
  const titleBlock = src.slice(titlePos, histPos)
  const textPos = titleBlock.indexOf('dss-title-text')
  const renamePos = titleBlock.indexOf("key: 'rename-btn'")
  assert.ok(textPos >= 0, '.dss-title 内须有标题文字')
  assert.ok(renamePos > textPos, '更名按钮须位于 .dss-title 内、标题文字之后')
  const hcStart = src.indexOf('const headerChildren = [')
  const hcEnd = src.indexOf("const header = dssEl('div', { key: 'header'", hcStart)
  assert.ok(hcStart >= 0 && hcEnd > hcStart, '须能定位 headerChildren 块')
  const hcBlock = src.slice(hcStart, hcEnd)
  const titleKeyIdx = hcBlock.indexOf("key: 'title'")
  assert.ok(titleKeyIdx >= 0, 'headerChildren 须含 title')
  assert.ok(!hcBlock.slice(0, titleKeyIdx).includes("key: 'rename-btn'"), 'title 之前的左侧按钮区不再含 rename-btn')
  assert.ok(!src.includes('data-collapsed') && !out.includes('data-collapsed'), '不得再用 data-collapsed 整体隐藏标题')
  assert.ok(!/\.dss-title-text\s*\{\s*display:\s*none/.test(src), '不得用 display:none 隐藏标题文字')
  assert.match(out, /\.dss-title-text\s*\{[^}]*text-overflow:\s*ellipsis/, '标题超长/缩窄须用省略号截断')
  assert.match(out, /\.dss-title-text\s*\{[^}]*overflow:\s*hidden/, '标题文字容器须 overflow:hidden')
  assert.ok(src.includes('scrollWidth > text.clientWidth'), '须测量标题文字是否溢出（决定状态胶囊是否让位）')
  assert.ok(src.includes("header.setAttribute('data-status-compact', 'true')"), '空间不足时状态胶囊文字让位')
  assert.ok(!src.includes("setAttribute('data-collapsed', 'true')"), '不得标记 data-collapsed')
  assert.ok(src.includes('}, [columnsState, byIdState, statusMap, workspaceItems])'), '状态变化（运行中/已完成胶囊出现或消失）与工作区标题变化须触发标题折叠重测')
  assert.ok(src.includes("header.setAttribute('data-status-compact', 'true')"), '标题空间不足时须先让状态胶囊文字让位（保留图标与状态色）再考虑隐藏标题')
  assert.ok(out.includes('.dss-pane-header[data-status-compact="true"] .dss-status-label { display: none; }'), '构建产物须含状态胶囊文字让位样式')
  assert.ok(src.indexOf("el.setAttribute('data-compact'") < src.indexOf('scheduleTitleCollapse()', src.indexOf('const measure = () => {')), 'measure 中须先更新 compact 再调度标题折叠（rAF 合并）')
  assert.doesNotMatch(out, /dss-column\[data-compact="true"\] \.dss-title-text\s*\{\s*display:\s*none/, '极窄列也不隐藏标题文字')
})


test('新增横线弹性压缩动画：顶部新行 f 展开 + 既有行按 (1-f) 压缩到下方（与新增列镜像）', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.ok(src.includes('startHorizontalAnimation'), '须有横线压缩动画入口')
  assert.ok(src.includes('const from = [0, ...splits]'), '横线动画起点：新行从顶部 0 展开')
  assert.ok(src.includes('const to = [f, ...splits.map(s => f + s * (1 - f))]'), '横线动画终点：顶部新行 f + 既有行压缩到下方 (1-f)')
  assert.ok(src.includes('compressedAddRange(splits, height, { minPanePx: 80 })'), '新增横线须按可行区间夹紧 fraction（与竖线共用同一策略）')
  assert.ok(src.includes('const fMin = 1 - range.max') && src.includes('const fMax = 1 - range.min'), '顶部新行方向：f = 1 - p（p 为旧行压缩系数）')
  assert.match(src, /startHorizontalAnimation\(colIndex, from, to\)/, '提交横线后启动压缩动画')
  assert.match(src, /panes\[i\]\.animate\(\[\{ height: \(fromH\[i\] \* 100\) \+ '%' \}, \{ height: \(toH\[i\] \* 100\) \+ '%' \}\]/, '行高须用 WAAPI 从 fromH 动画到 toH')
  assert.match(src, /hlines\[i\]\.animate\(\[\{ top: \(from\[i\] \* 100\) \+ '%' \}, \{ top: \(to\[i\] \* 100\) \+ '%' \}\]/, '横线位置须用 WAAPI 从 from 动画到 to')
  assert.ok(src.includes('if (horizontalAnimRef.current) return'), '横线动画期间避免重复拖动')
  assert.ok(!src.includes('const animSplits ='), '横线动画不得每帧 setState 重渲染')
  assert.ok(out.includes('startHorizontalAnimation'), '构建产物须包含横线压缩动画')
})


test('新增横线与竖线共用同一压缩追加策略与可行区间（compressedAddRange/canAddCompressed）', () => {
  const core = read('src/core.mjs')
  const geo = read('src/geometry.mjs')
  assert.ok(core.includes('function appendCompressed(positions, fraction)'), 'core 须有共用 appendCompressed 压缩追加算法')
  assert.ok(core.includes('appendCompressed(state.vertical, fraction)'), '竖线新增须用共用 appendCompressed')
  assert.ok(core.includes('fraction + s * (1 - fraction)'), '横线新增须为顶部新行 + 旧行压缩映射（与竖线镜像）')
  assert.ok(geo.includes('export function canAddCompressed('), 'geometry 须有共用 canAddCompressed')
  assert.ok(geo.includes('export function compressedAddRange('), 'geometry 须有可行区间 compressedAddRange')
  assert.ok(geo.includes('canAddCompressed(vertical, fraction, widthPx') && geo.includes('canAddCompressed(splits, 1 - fraction, heightPx'), '竖线与横线校验须共用 canAddCompressed（横线方向镜像）')
})


test('审计回归 UI：关闭窗格不激活/聚焦失效退出、历史迁移、键盘弹层隔离、flash 兜底、预览夹紧', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes("tEl.closest('.dss-close-btn')"), '关闭按钮点击不得先激活该格（避免劫持 active）')
  assert.ok(src.includes('focusPane.colObj && columnsState[focusPane.col] !== focusPane.colObj'), '聚焦窗格失效（关闭/删列/插行）须退出聚焦')
  assert.ok(src.includes('colObj: columns[col]'), '须记录聚焦列对象身份用于失效判定')
  assert.ok(src.includes('prevKeyBySid'), '历史须按会话身份跟随结构变化迁移')
  assert.ok(src.includes('histBlockedRef.current.clear()'), '布局变化后须清除 blocked 历史集合')
  assert.ok(src.includes("tgtTag === 'select' || tgtTag === 'option'"), '选择器键盘处理须放行下拉框')
  assert.ok(src.includes("if (tgtTag && tgtTag !== 'input' && tgtTag !== 'textarea') return"), '重命名 Enter 只在输入框生效')
  assert.ok(src.includes('flashClearRef') && src.includes('}, 2600)'), 'flash 须有 2600ms 兜底清除（reduced-motion）')
  assert.ok(src.includes('const isFocusCol = !!(fp && fp.phase'), '聚焦列须豁免 compact/narrow')
  assert.ok(src.includes('if (syncRetryCount >= syncRetryBudget) return') && src.includes("typeof MutationObserver === 'function' ? 20 : 150"), '空窗格同步重试须有上限（有观察者时降为 4s 兜底）')
  assert.ok(src.includes('const togglePicker = (col, row, trigger) => {'), 'togglePicker 须记录触发元素')
  assert.ok(src.includes('normalizeFraction: (f) => {') && src.includes('let lastFraction = normalizeFraction(readFraction(e))'), '新增线拖动预览须按可行区间夹紧')
  assert.ok(src.includes("header.removeAttribute('data-status-compact')"), '标题隐藏后状态胶囊文字须恢复')
})


test('资源回收与效率：标题测量 rAF 合并/批量读写/清理，历史栈封顶，tabs 重试回收', () => {
  const src = read('src/ui.mjs')
  const picker = read('src/picker.mjs')
  const ctrl = read('src/controller.mjs')
  assert.ok(src.includes('const titleSyncRafRef = React.useRef(0)'), '标题折叠重测须 rAF 合并（每帧至多一次）')
  assert.ok(src.includes('const scheduleTitleCollapse = (cols) => {'), '须有 rAF 合并调度入口（支持按列 dirty）')
  assert.ok(src.includes('titleSyncRafRef.current = win.requestAnimationFrame'), '须按帧合并标题测量')
  assert.ok(src.includes('win.cancelAnimationFrame(titleSyncRafRef.current)'), '卸载/重跑须取消待执行 rAF')
  assert.ok(src.includes('const items = []'), '标题测量须批量化（先批量读再一次写），避免逐格强制布局')
  assert.ok(src.includes('pendingTitleColsRef') && src.includes('scheduleTitleCollapse(dirty)'), '仅有列变化时只重测变化列（按 data-col 选择）')
  assert.ok(src.includes("root.querySelectorAll('.dss-column[data-col=\"' + c + '\"]')"), '按列选择标题避免 36 格全量遍历')
  assert.ok(src.includes('const widths = []'), '列宽须批量读取后再写 compact/narrow，减少读写交错')
  assert.ok(src.includes("if (flashClearRef.current) {\n            clearTimeout(flashClearRef.current)"), 'flash 动画结束须清理兜底定时器')
  assert.ok(picker.includes('const trimTail = (arr) => (arr.length > PANE_HISTORY_LIMIT'), 'paneHistoryMove 两侧栈须封顶')
  assert.ok(ctrl.includes('const tabsRetryTimers = new Set()') && ctrl.includes('function clearTabsRetry()'), 'tabs 重试定时器须可集中清理')
  assert.ok(ctrl.includes('if (restoreRetryCount >= RESTORE_RETRY_MAX) return'), 'tabs 恢复重试须有上限')
  assert.ok(ctrl.includes('clearTabsRetry()') && ctrl.includes('tabsRetryTimers.clear()'), 'disable/dispose 须清理 tabs 重试定时器')
})


test('效率优化：动画/拖动预览 DOM 化（不每帧 setState）、标题按列重测、composer 重试事件驱动', () => {
  const src = read('src/ui.mjs')
  assert.ok(!src.includes('setPreview('), '拖动预览不得每帧 setState')
  assert.ok(!src.includes('setVerticalAnim(') && !src.includes('setHorizontalAnim('), '压缩动画不得每帧 setState')
  assert.ok(src.includes('applyPreviewDom') && src.includes('cleanupPreviewDom'), '预览线须 DOM 直写并在结束时清理')
  assert.ok(src.includes('previewEl') && src.includes('previewEl.remove()'), '新增线预览元素须移除')
  assert.ok(src.includes('dragLineOrig') && src.includes('dragLineEl.removeAttribute'), '拖动已有线须恢复原位与高亮')
  assert.ok(src.includes("cols[i].animate([{ width: (fromW[i] * 100) + '%'"), '列宽动画须走 WAAPI')
  assert.ok(src.includes('if (commit === \'set\') {') && src.includes('if (mountedRef.current) finishCommit()'), '重分配动画结束须提交 setVertical')
})


test('内存回收：聚焦模式卸载非聚焦窗格内容并释放其会话引用', () => {
  const src = read('src/ui.mjs')
  const ctrl = read('src/controller.mjs')
  assert.ok(src.includes('setFocusedCell') && src.includes('clearFocusedCell'), 'UI 须在聚焦/退出时通知 controller 聚焦会话')
  assert.ok(src.includes('const hidePaneContent = ecoMode && (!!(focusPane && (focusPane.phase === \'to\' || focusPane.phase === \'steady\') && !focused)'), '聚焦全屏就位后非聚焦窗格内容须卸载（受节能模式门控）')
  assert.ok(src.includes("className: 'dss-content-suspended'"), '非聚焦窗格须渲染轻量占位而非会话内容')
  assert.ok(src.includes('setFocusedCell(focusPane.col, focusPane.row)'), '聚焦就位后须设置聚焦会话（释放其余会话引用）')
  assert.ok(src.includes('try { clearFocusedCell() } catch {}'), '退出聚焦/卸载须清除聚焦状态')
  assert.match(src, /if \(focusPane\.phase !== 'to' && focusPane\.phase !== 'steady'\) return undefined/, '仅在聚焦稳态/to 相位释放（等内容卸载后再 release）')
  assert.ok(ctrl.includes('let focusedCell = null'), 'controller 须记录聚焦格')
  assert.ok(ctrl.includes('if (focus && (cell.col !== focus.col || cell.row !== focus.row)) continue'), 'controller 须只保留聚焦格会话引用')
  assert.ok(ctrl.includes('function setFocusedCell(col, row)') && ctrl.includes('function clearFocusedCell()'), 'controller 须暴露聚焦引用控制 action')
})


test('内存回收：后台标签释放（hidden ≥60s，只释放非激活且非 running/pending）', () => {
  const src = read('src/ui.mjs')
  const ctrl = read('src/controller.mjs')
  assert.ok(src.includes('const BACKGROUND_RELEASE_MS = 60000'), '后台释放阈值须为 hidden ≥60s')
  assert.ok(src.includes('function backgroundKeepList(columns, activeCol, activeRow, statusMap)'), '后台释放须计算保留格（激活 + running/pending）')
  assert.ok(src.includes("st.running === true || st.pendingInteraction === true"), 'running/pending 会话须保留')
  assert.ok(src.includes("doc.addEventListener('visibilitychange', onVisibility)"), '须监听 visibilitychange')
  assert.ok(src.includes("if (isHidden()) {") && src.includes("doc.visibilityState === 'hidden' || doc.hidden === true"), '仅页面隐藏时计时')
  assert.ok(src.includes('win.setTimeout(releaseNow, BACKGROUND_RELEASE_MS)'), '隐藏满 60s 后才进入后台释放态')
  assert.ok(src.includes('backgroundReleased && !isActive && !(pending || running)'), '后台释放只卸载非激活且非 running/pending 的窗格内容')
  assert.ok(src.includes("setBackgroundKeep(keep)") || src.includes('set(keep)'), '内容卸载后须通知 controller 只保留 keep 集合引用')
  assert.ok(src.includes('clearBackgroundKeep') && src.includes("try { clear() } catch {}"), '回前台/卸载须清除后台释放并恢复全部引用')
  assert.ok(src.includes('bgTimerRef') && src.includes('win.clearTimeout(bgTimerRef.current)'), '隐藏计时器须在回前台/清理时取消')
  assert.ok(ctrl.includes('let backgroundKeep = null'), 'controller 须记录后台 keep 集合')
  assert.ok(ctrl.includes('if (bg && !bg.has(cell.col + \':\' + cell.row)) continue'), 'controller 须按后台 keep 集合过滤保留引用')
  assert.ok(ctrl.includes('function setBackgroundKeep(keys)') && ctrl.includes('function clearBackgroundKeep()'), 'controller 须暴露后台 keep 控制 action')
  assert.ok(ctrl.includes('backgroundKeep = null') && ctrl.includes("      setBackgroundKeep,\n      clearBackgroundKeep,"), 'disable 清理并导出 action')
})

test('Star 引导：菜单项 + 一次性引导卡片 + GitHub 链接 + locale 键', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes("const GITHUB_STAR_URL = 'https://github.com/lfslang/dsh-session-split'"), 'Star 链接常量须指向本仓库')
  assert.ok(src.includes('window.open(GITHUB_STAR_URL'), '须以 window.open 新标签打开（noopener）')
  assert.ok(src.includes("noopener"), 'window.open 须带 noopener')
  assert.ok(src.includes("key: 'star-plugin'") && src.includes("dssLabel(t, 'starPlugin')"), '分屏菜单须含 Star 菜单项')
  assert.ok(src.includes('starGuideOff') && src.includes('dismissStarGuide'), '引导卡片须受 starGuideOff 控制并可关闭')
  assert.ok(src.includes("dssLabel(t, 'starGuideGo')") && src.includes("dssLabel(t, 'starGuideClose')"), '引导卡片须含去 Star 与暂不按钮')
  const loc = read('src/locales.mjs')
  for (const key of ['starPlugin', 'starGuideTitle', 'starGuideBody', 'starGuideGo', 'starGuideClose']) {
    const zh = loc.indexOf(`zh: {`)
    const en = loc.indexOf(`en: {`)
    assert.ok(zh >= 0 && en > zh)
    const zhPart = loc.slice(zh, en)
    const enPart = loc.slice(en)
    assert.ok(zhPart.includes(`${key}:`) && enPart.includes(`${key}:`), `locale 须含键 ${key}（zh/en）`)
  }
})

test('节能模式：菜单勾选行 + locale 键 + 释放门控', () => {
  const src = read('src/ui.mjs')
  assert.ok(src.includes('const ecoMode = useSplit(s => s.ecoMode !== false)'), 'ecoMode 须从 split store 读取')
  assert.ok(src.includes("key: 'eco-row'") && src.includes("dssLabel(t, 'ecoMode')"), '分屏菜单须含节能模式勾选行')
  assert.ok(src.includes('setEcoMode'), '须接线 controller setEcoMode action')
  assert.ok(src.includes('ecoMode && ('), '窗格内容卸载须受节能模式门控')
  const loc = read('src/locales.mjs')
  const zh = loc.indexOf('zh: {'); const en = loc.indexOf('en: {')
  assert.ok(loc.slice(zh, en).includes('ecoMode:') && loc.slice(en).includes('ecoMode:'), 'locale 须含 ecoMode 键（zh/en）')
  const core = read('src/core.mjs')
  assert.ok(core.includes('export function setEcoMode'), 'core 须导出 setEcoMode')
  assert.ok(core.includes('ecoMode: data.ecoMode !== false'), '解析须默认开')
})

test('菜单悬停提示与功能介绍：data-tip 覆盖、? 按钮、介绍列表、locale 键', () => {
  const src = read('src/ui.mjs')
  for (const k of ['tipCloseSplit', 'tipResetLayout', 'tipStarPlugin', 'tipEcoMode', 'tipHeaderStyle', 'tipHaloStatic', 'tipHaloDynamic', 'tipInputHeight', 'tipMenuHelp']) {
    assert.ok(src.includes(`'data-tip': dssLabel(t, '${k}')`), `须为对应菜单行挂 data-tip ${k}`)
  }
  assert.ok(src.includes("key: 'menu-help-btn'") && src.includes("key: 'menu-head'"), '菜单须含头部与 ? 按钮')
  assert.ok(src.includes('menuHelpOpen') && src.includes('setMenuHelpOpen'), '须有介绍开关状态')
  assert.ok(src.includes('dss-menu-help-row') && src.includes('MENU_HELP_FEATURES'), '介绍列表须渲染各功能行')
  assert.ok(src.includes('.dss-menu [data-tip]:hover::after') && src.includes('.dss-menu [data-tip]:focus-within::after'), '提示条须悬停与键盘聚焦显示')
  assert.ok(!src.includes('tipFocusAlert'), '整体功能描述须移除（静态/动态分区单独描述）')
  assert.ok(src.includes("key: 'halo-static-area'") && src.includes("key: 'halo-dynamic-area'"), '静态/动态两区须各自挂提示')
  assert.ok(src.includes('width: max-content;'), '提示条须横向排布（max-content 脱离窄父宽）')
  assert.ok(src.includes('background: rgba(17, 17, 17, .88);'), '提示条须有深色回退面')
  assert.ok(src.includes('color-mix(in srgb, var(--dsw-alias-label-primary, #222) 90%, transparent)'), '提示条须按主题反色（label/bg 变量反转）以在深浅主题下都与菜单面区分')
  assert.ok(src.includes("if (!menuOpen) setMenuHelpOpen(false)"), '菜单关闭须复位介绍状态')
  const loc = read('src/locales.mjs')
  const zh = loc.indexOf('zh: {'); const en = loc.indexOf('en: {')
  for (const k of ['menuHelp', 'menuHelpClose', 'tipMenuHelp', 'tipCloseSplit', 'tipResetLayout', 'tipStarPlugin', 'tipEcoMode', 'tipHeaderStyle', 'tipHaloStatic', 'tipHaloDynamic', 'tipInputHeight']) {
    assert.ok(loc.slice(zh, en).includes(`${k}:`) && loc.slice(en).includes(`${k}:`), `locale 须含键 ${k}（zh/en）`)
  }
})

test('标题栏双击进聚焦不选字：pane-header user-select none + dblclick preventDefault', () => {
  const src = read('src/ui.mjs')
  const rule = src.match(/\.dss-pane-header \{[^}]*\}/)
  assert.ok(rule && /user-select:\s*none/.test(rule[0]), '标题栏须禁止文字选中（user-select: none）')
  const at = src.indexOf('onDoubleClick: (event) => {')
  assert.ok(at >= 0, '须有窗格双击处理')
  assert.ok(src.slice(at, at + 900).includes('event.preventDefault()'), '标题栏双击处理须 preventDefault 阻止默认选字')
})

test('原生新建页与原生会话栏：hero 布局覆盖、原生栏仅聚焦/单窗格、Eco 关才有切换动画', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.ok(out.includes('[data-conversation-content][data-content-phase="hero"] [data-composer-seat]'), '须覆盖 hero 输入栏定位（恢复宿主居中布局）')
  assert.ok(out.includes('.dss-root:has(.dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"]) .dss-space'), 'hero 激活格须取消共享输入带的底部预留')
  assert.ok(out.includes('.dss-pane[data-focused="true"]:has([data-conversation-content][data-content-phase="hero"])'), '聚焦 hero 窗格须取消聚焦底部内边距')
  assert.ok(out.includes('dss-hero-host'), '须有 hero 宿主容器')
  assert.ok(src.includes("key: 'hero-empty-prov'") && src.includes("empty: () => renderFactorySlot('conversation.content', { variant: 'main', phase: 'hero', hero: true })"), '空窗格须走 SessionProvider empty 分支渲染无会话 hero')
  assert.ok(src.includes('if (prev && !hero && !ecoMode) {'), 'hero→普通切换仅在 Eco 关闭时加过渡动画')
  assert.ok(out.includes('dss-hero-settle'), '须有 settle 过渡动效')
  assert.ok(out.includes('paneHeroPhase(snap, conv'), '窗格 hero/phase 须按会话快照判定')
})

test('方案 C：原生单会话模式接线（主槽位受原生门控、shell.overlay 返回按钮、聚焦入口）', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  const clientSrc = read('src/client.mjs')
  const loc = read('src/locales.mjs')
  assert.ok(clientSrc.includes('controller.native.getSnapshot().active === true'), '主槽位挂载须受原生单会话模式门控')
  assert.ok(clientSrc.includes('offStore = c.store.subscribe') && clientSrc.includes('offNative = c.native.subscribe'), '槽位重挂须同时跟随主 store 与 native store')
  assert.ok(clientSrc.includes("name: 'shell.overlay'") && clientSrc.includes("id: 'session-split-native-return'"), '返回分屏按钮须注册到 shell.overlay')
  assert.ok(clientSrc.includes('hooks: { split: controller.store, native: controller.native }'), '返回按钮须注入 split/native hooks')
  assert.ok(src.includes('export function NativeReturnButton'), '须导出 NativeReturnButton')
  assert.ok(src.includes("dssLabel(t, 'returnToSplit')"), '返回按钮文案走 returnToSplit')
  assert.ok(out.includes('.dss-native-return'), '须有返回按钮样式')
  assert.ok(loc.includes("returnToSplit: '返回分屏'") && loc.includes("returnToSplit: 'Back to split'"), '须有中英文 returnToSplit')
  assert.ok(src.includes("enterNative('focus', sid)"), '聚焦入口须走 enterNative')
})

test('返回分屏按钮固定运行中黄色呼吸辉光（不再反映会话状态）+ reduced-motion 关闭', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  const rtStart = src.indexOf('export function NativeReturnButton')
  const rtBlock = src.slice(rtStart, src.indexOf('// session scope', rtStart))
  assert.ok(rtStart >= 0 && !rtBlock.includes('useSessionStatus') && !rtBlock.includes('data-status'), '返回按钮不得再按会话状态着色')
  assert.match(out, /\.dss-native-return \{\s*border-color: rgba\(255, 212, 0, \.9\);\s*animation: dss-return-glow 2\.2s ease-in-out infinite;/s, '返回按钮须固定运行中黄色边框与呼吸动画')
  assert.match(out, /@keyframes dss-return-glow[\s\S]*?18px 6px rgba\(255, 212, 0, 0\.85\)/, '须有黄色呼吸辉光动画（0→18px/6px/0.85）')
  assert.match(out, /@media \(prefers-reduced-motion: reduce\) \{\s*\.dss-native-return \{ animation: none; \}/, 'reduced-motion 须关闭呼吸动画')
})

test('审计修复：SessionSplitPane 选择性订阅与 byId 守卫；空窗格隐藏聚焦按钮；聚焦先激活格', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  const paneStart = src.indexOf('export function SessionSplitPane')
  const paneBlock = src.slice(paneStart, src.indexOf('// 窗格会话内容子树', paneStart))
  assert.ok(paneStart >= 0 && !paneBlock.includes('useSession(s => s)'), 'SessionSplitPane 不得整快照订阅 useSession')
  assert.ok(!paneBlock.includes('useConversation(s => s)'), 'SessionSplitPane 不得整快照订阅 useConversation')
  assert.ok(paneBlock.includes('if (!list || !list.byId || sessionId === undefined) return'), 'useSessions 选择器须先守卫 byId')
  assert.ok(paneBlock.includes('const sessionKey'), '会话判定须用稳定字段 key 订阅')
  assert.ok(src.includes("...(sid ? [dssEl('button', {\n        key: 'focus-btn'"), '空窗格须隐藏聚焦按钮')
  assert.ok(src.includes("if (typeof activateCell === 'function') activateCell(col, row)"), '聚焦按钮须先激活当前格')
  const ctrl = read('src/controller.mjs')
  assert.ok(ctrl.includes('if (count === 1 && !nativeStore.getSnapshot().active && !singleNativeDismissed)'), '单窗格自动进入原生规则须统一（启动/选入会话也生效）')
  assert.ok(ctrl.includes('singleNativeDismissed = core.cellCount({ columns: state.columns }) <= 1'), '显式启用分屏（单格）须先停在分屏界面')
  assert.ok(out.includes('activateCell'), '构建产物须含 activateCell')
})

test('返回分屏按钮可拖动：拖动不误触返回、位置持久化并夹紧视口、默认仍右上', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  const rtStart = src.indexOf('const RETURN_POS_KEY')
  const rtBlock = src.slice(rtStart, src.indexOf('// session scope', rtStart))
  assert.ok(src.includes("const RETURN_POS_KEY = 'dsh-session-split.native-return-pos'"), '返回按钮位置须独立持久化键')
  assert.ok(rtBlock.includes('onPointerDown') && rtBlock.includes('onPointerMove') && rtBlock.includes('onPointerUp'), '返回按钮须用 pointer 事件支持拖动')
  assert.ok(rtBlock.includes('setPointerCapture') && rtBlock.includes('releasePointerCapture'), '拖动须捕获指针')
  assert.ok(rtBlock.includes('RETURN_DRAG_THRESHOLD'), '须有拖动阈值区分点击与拖动')
  assert.ok(rtBlock.includes('suppressClickUntilRef'), '拖动后须抑制紧随的点击（不误触发返回）')
  assert.ok(rtBlock.includes('writeReturnPos') && rtBlock.includes('clampReturnPos'), '须持久化位置并按视口夹紧')
  assert.ok(rtBlock.includes('window.addEventListener') && rtBlock.includes('removeEventListener'), '窗口 resize 须重新夹紧并在清理时移除监听')
  assert.ok(rtBlock.includes("left: pos.x + 'px'") && rtBlock.includes("right: 'auto'"), '有保存位置时须用 left/top 定位')
  assert.match(out, /\.dss-native-return \{[^}]*touch-action: none;[^}]*\}/, '返回按钮须 touch-action none 以免拖动触发滚动')
  assert.match(out, /\.dss-native-return \{[^}]*user-select: none;[^}]*\}/, '拖动时返回按钮不选中文字')
  assert.match(out, /\.dss-native-return \{\s*position: fixed;\s*top: 56px;\s*right: 16px;/, '未拖动时默认仍为右上 56px/16px')
})

test('新建页 hero 输入栏可见性：深/浅主题均有明显底色+描边阴影，聚焦更亮，仅作用于分屏 hero', () => {
  const src = read('src/ui.mjs')
  const out = read('lib/client.js')
  assert.ok(!/data-content-phase="hero"\] \[data-composer-seat\] \[data-composer-card\] \{\s*min-height: 0;\s*box-shadow: none;/.test(src), 'hero 输入卡片不得再用 box-shadow:none 抹成和背景一样')
  assert.match(src, /--dss-hero-card-rim: inset 0 0 0 1px rgba\(15, 23, 42, 0\.16\)/, '浅色 hero 输入卡片须有可见描边变量')
  assert.match(src, /--dss-hero-card-shadow: 0 12px 32px rgba\(15, 23, 42, 0\.16\)/, '浅色 hero 输入卡片须有阴影变量')
  assert.match(src, /body\[data-ds-dark-theme\] \.dss-pane\[data-active="true"\] \{\s*--dss-hero-card-rim: inset 0 0 0 1px rgba\(255, 255, 255, 0\.22\)/, '深色 hero 输入卡片须有亮描边变量')
  assert.match(src, /--dss-hero-card-shadow: 0 12px 32px rgba\(0, 0, 0, 0\.65\)/, '深色 hero 输入卡片须有阴影变量')
  assert.match(out, /body\[data-ds-dark-theme\] \.dss-root \.dss-pane\[data-active="true"\] \[data-conversation-content\]\[data-content-phase="hero"\] \[data-composer-seat\] \[data-composer-card\] \{\s*background: #1a1a1f;/, '深色 hero 输入卡片须有区别于纯黑背景的底色')
  assert.match(out, /body:not\(\[data-ds-dark-theme\]\) \.dss-root \.dss-pane\[data-active="true"\] \[data-conversation-content\]\[data-content-phase="hero"\] \[data-composer-seat\] \[data-composer-card\] \{\s*background: #ffffff;/, '浅色 hero 输入卡片须有底气（白卡）')
  assert.match(out, /\[data-content-phase="hero"\] \[data-composer-seat\] \[data-composer-card\]:focus-within \{[^}]*box-shadow: var\(--dss-hero-card-focus-rim\)/, 'hero 输入卡片聚焦时须更明显')
  assert.match(src, /--dss-hero-card-focus-rim: inset 0 0 0 1\.5px rgba\(15, 23, 42, 0\.55\)/, '浅色聚焦描边变量')
  assert.match(src, /--dss-hero-card-focus-rim: inset 0 0 0 1\.5px rgba\(255, 255, 255, 0\.6\)/, '深色聚焦描边变量')
})
