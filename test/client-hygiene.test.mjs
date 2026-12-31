// 客户端卫生性测试：slots.inject 返回非函数时不重复注册、样式节点复用。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8')

// ui.mjs 顶层使用 React.createElement，直接 import 源码前先提供最小 React 桩。
globalThis.React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect() {},
  useLayoutEffect() {},
  useRef: (initial) => ({ current: initial }),
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
}

const { apply } = await import('../src/client.mjs')

const SLOT_TOGGLE = 'conversation.session.header.utilities'

function makeCtx(opts = {}) {
  const hasInjectOverride = Object.prototype.hasOwnProperty.call(opts, 'injectReturn')
  const injectReturn = opts.injectReturn
  const sessionsList = {
    getSnapshot: () => ({ ids: [], byId: {}, phase: 'pending' }),
    subscribe: () => () => {},
  }
  const workspacesList = {
    getSnapshot: () => ({ items: [], archivedSessionIds: [] }),
    subscribe: () => () => {},
  }
  const calls = { register: [], inject: [], cleanups: [], effects: [] }
  const ctx = {
    locale: { register: () => () => {} },
    sessions: { list: sessionsList, retain: () => ({ release() {} }) },
    uiWorkspace: { openSession() {} },
    workspaces: { list: workspacesList },
    slots: {
      inject: (key, cb) => {
        calls.inject.push(key)
        cb()
        return hasInjectOverride ? injectReturn : () => {}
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
  return { ctx, calls }
}

const countRegisters = (calls, name) => calls.register.filter(([spec]) => spec.name === name).length

test('slots.inject 返回 undefined 时，重复 enable 不重复注册 main/pane/toggle', () => {
  const { ctx, calls } = makeCtx({ injectReturn: undefined })
  apply(ctx)

  assert.equal(countRegisters(calls, SLOT_TOGGLE), 1, 'apply 后 toggle 注册一次')
  assert.equal(countRegisters(calls, 'main'), 1, 'apply 后 main 注册一次')
  assert.equal(countRegisters(calls, 'session-split.pane'), 1, 'apply 后 pane 注册一次')

  const toggleSpec = calls.register.find(([spec]) => spec.name === SLOT_TOGGLE)[0]
  const toggleInjected = toggleSpec.inject()
  toggleInjected.enable()
  toggleInjected.enable()

  assert.equal(countRegisters(calls, SLOT_TOGGLE), 1, '重复 enable 后 toggle 仍只注册一次')
  assert.equal(countRegisters(calls, 'main'), 1, '重复 enable 后 main 仍只注册一次')
  assert.equal(countRegisters(calls, 'session-split.pane'), 1, '重复 enable 后 pane 仍只注册一次')

  for (const cleanup of calls.cleanups) cleanup()
})

test('src/client.mjs 用 NOOP_DISPOSE 兜底非函数 disposer（静态断言）', () => {
  const src = read('src/client.mjs')
  assert.match(
    src,
    /const\s+NOOP_DISPOSE\s*=\s*\(\s*\)\s*=>\s*\{\s*\}/,
    '须定义 NOOP_DISPOSE 空函数',
  )
  const fallbacks = src.match(/typeof\s+\w+\s*===\s*'function'\s*\?\s*\w+\s*:\s*NOOP_DISPOSE/g) || []
  assert.equal(fallbacks.length, 4, 'main/pane/toggle/native-return 四处 disposer 均须回退到 NOOP_DISPOSE')
  assert.doesNotMatch(
    src,
    /Disposer\s*=\s*typeof\s+\w+\s*===\s*'function'\s*\?\s*\w+\s*:\s*null/,
    '不得把非函数 disposer 赋成 null（会使 !== null 守卫失效）',
  )
})

test('样式 effect 复用已有 #dsh-session-split-style，不重复创建/append', () => {
  const appended = []
  const created = []
  const head = {
    querySelector(selector) {
      return appended.find((node) => selector === '#' + node.id) || null
    },
    appendChild(node) {
      appended.push(node)
      return node
    },
  }
  const doc = {
    head,
    createElement(tag) {
      const node = {
        tag,
        id: '',
        _text: '',
        get textContent() { return this._text },
        set textContent(value) { this._text = value },
        remove() {
          this.removed = (this.removed || 0) + 1
          const index = appended.indexOf(this)
          if (index >= 0) appended.splice(index, 1)
        },
      }
      created.push(node)
      return node
    },
  }
  globalThis.document = doc
  try {
    const first = makeCtx()
    apply(first.ctx)
    assert.equal(created.length, 1, '首次 apply 创建一个 style 节点')
    assert.equal(appended.length, 1, '首次 apply 追加一个 style 节点')
    const styleNode = appended[0]
    assert.equal(styleNode.id, 'dsh-session-split-style')
    assert.ok(styleNode.textContent.includes('.dss-root'), '样式内容须写入节点')

    const second = makeCtx()
    apply(second.ctx)
    assert.equal(created.length, 1, '已有样式节点时不得再 createElement')
    assert.equal(appended.length, 1, '已有样式节点时不得再 appendChild')
    assert.equal(appended[0], styleNode, '须复用同一 style 节点')
    assert.equal(styleNode.textContent.includes('.dss-root'), true, '复用节点样式内容须保持')

    for (const cleanup of first.calls.cleanups) cleanup()
    assert.equal(styleNode.removed || 0, 0, '仍有第二个实例复用时不得移除样式节点')

    for (const cleanup of second.calls.cleanups) cleanup()
    assert.ok((styleNode.removed || 0) >= 1, '最后一个实例 cleanup 须移除样式节点')
  } finally {
    delete globalThis.document
  }
})
