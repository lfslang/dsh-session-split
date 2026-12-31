// session-split 客户端入口：注册 locale、样式、控制器，并按启用状态挂载/注销槽位。
// 任何异常都 try/catch 并 warn，保持宿主原生界面。
import { NARROW_QUERY } from './core.mjs'
import { createController } from './controller.mjs'
import { LOCALES } from './locales.mjs'
import { UI_CSS, SessionSplitRootSafe, SessionSplitPane, SplitToggleButton, NativeReturnButton } from './ui.mjs'

const inject = ['slots', 'sessions', 'uiWorkspace', 'workspaces', 'locale']
// 宿主 slots.inject 返回非函数时的占位 disposer：保持 !== null 守卫始终成立，避免重复注册。
const NOOP_DISPOSE = () => {}
// 样式节点共享引用计数存于节点自身（跨 HMR/模块实例共享，避免旧实例清理删掉新实例样式）。
const STYLE_REF_KEY = '__dshSessionSplitStyleRefs'

function apply(ctx) {
  function warn(message, error) {
    try {
      ctx?.logger?.warn?.(message, error)
    } catch {
      // logger 不可用不影响降级
    }
  }

  try {
    ctx.effect(() => ctx.locale.register('session-split', LOCALES), 'session-split locale')
  } catch (error) {
    warn('session-split: locale registration failed', error)
    return
  }

  try {
    ctx.effect(() => {
      if (typeof document === 'undefined' || !document.head) return undefined
      const existing = typeof document.head.querySelector === 'function'
        ? document.head.querySelector('#dsh-session-split-style')
        : null
      const style = existing || document.createElement('style')
      if (!existing) {
        style.id = 'dsh-session-split-style'
        document.head.appendChild(style)
      }
      const prevRefs = typeof style[STYLE_REF_KEY] === 'number' && style[STYLE_REF_KEY] > 0 ? style[STYLE_REF_KEY] : 0
      style[STYLE_REF_KEY] = prevRefs + 1
      style.textContent = UI_CSS
      let released = false
      return () => {
        if (released) return
        released = true
        const refs = typeof style[STYLE_REF_KEY] === 'number' ? style[STYLE_REF_KEY] : 0
        if (refs <= 1) {
          style[STYLE_REF_KEY] = 0
          try { style.remove() } catch {}
        } else {
          style[STYLE_REF_KEY] = refs - 1
        }
      }
    }, 'session-split styles')
  } catch (error) {
    warn('session-split: style install failed', error)
  }

  let controller = null
  let pendingMount = false
  let mainDisposer = null
  let paneDisposer = null
  let toggleDisposer = null
  let nativeReturnDisposer = null
  let offNative = null
  let offStore = null

  function unmountSlots() {
    const disposers = [mainDisposer, paneDisposer]
    mainDisposer = null
    paneDisposer = null
    for (const dispose of disposers) {
      if (typeof dispose !== 'function') continue
      try { dispose() } catch {}
    }
  }

  function unmountToggle() {
    const dispose = toggleDisposer
    toggleDisposer = null
    if (typeof dispose !== 'function') return
    try { dispose() } catch {}
  }

  // 常驻开关：独立于 main/pane 覆盖的挂载与卸载，插件生命周期内一直注册。
  function mountToggle() {
    if (!controller || toggleDisposer !== null) return
    try {
      const dispose = ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
        name: 'conversation.session.header.utilities',
        id: 'session-split-toggle',
        order: 50,
        locale: 'session-split',
        inject: () => ({
          hooks: { split: controller.store },
          enable: controller.actions.enable,
        }),
      }, SplitToggleButton))
      toggleDisposer = typeof dispose === 'function' ? dispose : NOOP_DISPOSE
    } catch (error) {
      warn('session-split: toggle slot registration failed', error)
    }
  }

  function mountSlots() {
    if (!controller) {
      pendingMount = true
      return
    }
    if (mainDisposer !== null || paneDisposer !== null) return
    try {
      const mainDispose = ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: 'conversation',
        priority: -1,
        locale: 'session-split',
        children: { 'session-split.pane': { kind: 'single', scope: 'session' } },
        inject: () => ({
          hooks: { split: controller.store },
          ...controller.actions,
        }),
      }, SessionSplitRootSafe))
      mainDisposer = typeof mainDispose === 'function' ? mainDispose : NOOP_DISPOSE
      const paneDispose = ctx.slots.inject('session-split.pane', () => ctx.slots.register({
        name: 'session-split.pane',
        locale: 'session-split',
        inject: () => ({ hooks: { split: controller.store } }),
      }, SessionSplitPane))
      paneDisposer = typeof paneDispose === 'function' ? paneDispose : NOOP_DISPOSE
    } catch (error) {
      warn('session-split: slot registration failed', error)
      unmountSlots()
    }
  }

  // 分屏主槽位是否挂载：enabled 且非原生单会话模式（方案 C：聚焦/单窗格时临时卸载，显示宿主原生界面）
  function syncMounts() {
    if (!controller) return
    const enabled = controller.store.getSnapshot().enabled === true
    const nativeActive = controller.native.getSnapshot().active === true
    if (enabled && !nativeActive) mountSlots()
    else unmountSlots()
  }

  function onSlotChange(enabled) {
    if (!enabled) {
      pendingMount = false
      unmountSlots()
      return
    }
    if (!controller) {
      pendingMount = true
      return
    }
    syncMounts()
  }

  // 原生单会话模式的「返回分屏」浮层按钮（shell.overlay，常驻注册，仅 native.active 时显示）
  function unmountNativeReturn() {
    const dispose = nativeReturnDisposer
    nativeReturnDisposer = null
    if (typeof dispose !== 'function') return
    try { dispose() } catch {}
  }

  function mountNativeReturn() {
    if (!controller || nativeReturnDisposer !== null) return
    try {
      const dispose = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'session-split-native-return',
        locale: 'session-split',
        inject: () => ({
          hooks: { split: controller.store, native: controller.native },
          exitNative: controller.actions.exitNative,
        }),
      }, NativeReturnButton))
      nativeReturnDisposer = typeof dispose === 'function' ? dispose : NOOP_DISPOSE
    } catch (error) {
      warn('session-split: native-return slot registration failed', error)
    }
  }

  const storage = {
    getItem(key) {
      try {
        const win = typeof window === 'undefined' ? null : window
        if (!win) return null
        return win.localStorage.getItem(key)
      } catch {
        return null
      }
    },
    setItem(key, value) {
      try {
        const win = typeof window === 'undefined' ? null : window
        if (!win) return
        win.localStorage.setItem(key, value)
      } catch {
        // 存储失败不影响内存状态
      }
    },
  }

  const isNarrow = () => {
    try {
      const win = typeof window === 'undefined' ? null : window
      if (!win) return false
      return win.matchMedia(NARROW_QUERY).matches
    } catch {
      return false
    }
  }

  const tabs = {
    snapshot() {
      try {
        const win = typeof window === 'undefined' ? null : window
        return win?.__dshSessionTabs?.snapshot?.()
      } catch {
        return undefined
      }
    },
    enable(value) {
      try {
        const win = typeof window === 'undefined' ? null : window
        win?.__dshSessionTabs?.enable?.(value)
      } catch {
        // 多标签插件不存在或不可用时无操作
      }
    },
  }

  const deps = {
    storage,
    isNarrow,
    sessions: ctx.sessions,
    uiWorkspace: ctx.uiWorkspace,
    workspaces: ctx.workspaces,
    tabs,
    onSlotChange,
  }

  try {
    ctx.effect(() => {
      const c = createController(deps)
      controller = c
      mountToggle()
      mountNativeReturn()
      if (pendingMount) {
        pendingMount = false
        mountSlots()
      }
      offStore = c.store.subscribe(() => { try { syncMounts() } catch {} })
      offNative = c.native.subscribe(() => { try { syncMounts() } catch {} })
      c.start()
      const flushOnUnload = () => {
        try { c.flushPersist() } catch {}
      }
      const win = typeof window !== 'undefined' ? window : null
      if (win && typeof win.addEventListener === 'function') {
        try {
          win.addEventListener('pagehide', flushOnUnload)
          win.addEventListener('beforeunload', flushOnUnload)
        } catch {}
      }
      return () => {
        if (win && typeof win.removeEventListener === 'function') {
          try {
            win.removeEventListener('pagehide', flushOnUnload)
            win.removeEventListener('beforeunload', flushOnUnload)
          } catch {}
        }
        try { if (typeof offStore === 'function') offStore() } catch {}
        offStore = null
        try { if (typeof offNative === 'function') offNative() } catch {}
        offNative = null
        try { c.dispose() } catch {}
        if (controller === c) controller = null
        unmountNativeReturn()
        unmountToggle()
        unmountSlots()
      }
    }, 'session-split controller')
  } catch (error) {
    try { controller?.dispose?.() } catch {}
    controller = null
    warn('session-split: controller install failed', error)
    unmountNativeReturn()
    unmountToggle()
    unmountSlots()
  }
}

export { inject, apply }
