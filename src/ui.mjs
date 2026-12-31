// session-split 客户端 UI：动态分割布局、拖动分割线/控制点、格头与会话选择器、共用输入框测量。
// 仅使用 React.createElement（无 JSX）与 --dsw-alias-* 主题 token。
import { MAX_VERTICAL, MAX_HORIZONTAL, INPUT_HEIGHT_MIN, INPUT_HEIGHT_MAX, INPUT_HEIGHT_DEFAULT, INPUT_HEIGHT_STEP, HEADER_STYLES, HEADER_STYLE_DEFAULT, HALO_LEVEL_MIN, HALO_LEVEL_MAX, HALO_LEVEL_DEFAULT, HALO_LEVEL_STEP, cellCount, paneHeroPhase } from './core.mjs'
import { columnWidths, cellHeights, canAddVertical, canAddHorizontal, compressedAddRange, verticalDropAction, horizontalDropAction, shouldDockTop, createsFixedContainingBlock, clampComposerHeight, composerExtraHeight, composerTailHeight, focusPaneRect, verticalRebalanceTarget, canAddVerticalCompressed, relativeToFixedBlock } from './geometry.mjs'
import { filterPickerOptions, pickerRows, nextPickerIndex, pickerOptionId, pickerListId, otherCellSessionIds, availableSessionOptions, sortSessionOptions, sessionDisplayTitle, paneHistoryNext, paneHistoryPick, paneHistoryMove } from './picker.mjs'

const dssEl = React.createElement

// 标题空间不足检测：标题始终显示（超长/缩窄用 CSS 省略号截断，不再整体隐藏）；
// 空间不足时先让状态胶囊文字让位（data-status-compact）给标题留空间。放在 measure / 标题变化后调用。
const syncTitleCollapse = (root, cols) => {
  if (!root || typeof root.querySelectorAll !== 'function') return
  try {
    let titles
    if (Array.isArray(cols) && cols.length > 0) {
      // 仅重测变化的列（按 data-col 选择），避免 36 格时全量遍历
      titles = []
      for (const c of cols) {
        if (!Number.isInteger(c) || c < 0) continue
        const colEls = root.querySelectorAll('.dss-column[data-col="' + c + '"]')
        for (const colEl of colEls) {
          for (const t of colEl.querySelectorAll('.dss-title')) titles.push(t)
        }
      }
    } else {
      titles = root.querySelectorAll('.dss-title')
    }
    const items = []
    for (const el of titles) {
      if (!el || typeof el.removeAttribute !== 'function') continue
      const header = el.parentElement
      if (header && typeof header.removeAttribute === 'function') header.removeAttribute('data-status-compact')
      const text = el.querySelector('.dss-title-text')
      if (!text) continue
      const label = header && typeof header.querySelector === 'function' ? header.querySelector('.dss-status-label') : null
      items.push({ header, text, label, overflow: false })
    }
    // 批量读：先触发一次布局，避免逐格 读→写→读 交替产生 36 次强制同步布局
    for (const item of items) {
      const text = item.text
      item.overflow = text.scrollWidth > text.clientWidth + 1
    }
    // 批量写：空间不足时只让状态胶囊文字让位（保留状态色与图标）；
    // 标题永不隐藏——超长/窗格缩窄由 .dss-title-text 的 text-overflow: ellipsis 截断显示
    for (const item of items) {
      if (!item.overflow) continue
      if (item.label) item.header.setAttribute('data-status-compact', 'true')
    }
  } catch {}
}
const PICKER_SORT_KEY = 'dsh-session-split.picker-sort'
// 双击聚焦/恢复时忽略的交互元素与宿主输入区，避免误伤输入选择、按钮与弹层操作。
// Star 引导：新标签打开 GitHub 仓库页（用户手动点 Star；不做 OAuth 自动打星）
const GITHUB_STAR_URL = 'https://github.com/lfslang/dsh-session-split'

// 菜单功能介绍列表（名称键 + 提示键）
const MENU_HELP_FEATURES = [
  ['closeSplit', 'tipCloseSplit'],
  ['resetLayout', 'tipResetLayout'],
  ['starPlugin', 'tipStarPlugin'],
  ['ecoMode', 'tipEcoMode'],
  ['headerStyle', 'tipHeaderStyle'],
  ['haloStatic', 'tipHaloStatic'],
  ['haloDynamic', 'tipHaloDynamic'],
  ['inputHeight', 'tipInputHeight'],
]

function openStarPage() {
  if (typeof window === 'undefined' || typeof window.open !== 'function') return
  try { window.open(GITHUB_STAR_URL, '_blank', 'noopener,noreferrer') } catch {}
}

const FOCUS_DBLCLICK_IGNORE = 'button, a, input, textarea, select, [role="button"], [role="link"], [role="menuitem"], [role="listbox"], [role="dialog"], [contenteditable="true"], [data-composer-card], [data-composer-dock], [data-slot="conversation.input.dock"], [data-slot="conversation.composer.dock"], .dss-menu, .dss-picker, .dss-rename'
const isFocusDblClickIgnored = (target) => {
  try {
    const el = target && typeof target.closest === 'function' ? target : (target && target.parentElement)
    return !!(el && typeof el.closest === 'function' && el.closest(FOCUS_DBLCLICK_IGNORE))
  } catch {
    return false
  }
}

// 聚焦模式下 Esc 优先级：宿主 menu/listbox/dialog 先交由宿主关闭，下一次 Esc 才退出聚焦。
const isHostOverlayOpen = () => {
  try {
    const doc = typeof document !== 'undefined' ? document : null
    if (!doc || typeof doc.querySelectorAll !== 'function') return false
    const nodes = doc.querySelectorAll('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"]')
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i]
      if (!el || (typeof el.closest === 'function' && el.closest('.dss-menu, .dss-picker, .dss-rename'))) continue
      const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null
      if (r && r.width > 0 && r.height > 0) return true
    }
  } catch {}
  return false
}

export const UI_CSS = `
.dss-root {
  --dss-composer-headroom: 10px;
  --dss-composer-extra: 0px;
  --dss-composer-tail: 12px;
  --dss-focus-float-rim: inset 0 0 0 1px rgba(15, 23, 42, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.65);
  --dss-focus-float-shadow: 0 0 0 1px rgba(15, 23, 42, 0.10), 0 24px 56px rgba(15, 23, 42, 0.40), 0 10px 24px rgba(15, 23, 42, 0.26);
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  position: relative;
  background: var(--dsw-alias-bg-base);
  flex: 1 1 0;
  width: 100%;
  box-sizing: border-box;
}
.dss-root[data-dragging="true"] { user-select: none; }
.dss-notice {
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2600;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: min(560px, calc(100% - 32px));
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #222);
  border: 1px solid var(--dsw-alias-border-primary, rgba(0,0,0,.15));
  box-shadow: 0 6px 20px rgba(0,0,0,.18);
  font-size: 12px;
  line-height: 18px;
  box-sizing: border-box;
}
.dss-notice-text {
  min-width: 0;
  overflow-wrap: anywhere;
}
.dss-notice-close {
  flex: none;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 16px;
  line-height: 16px;
  padding: 0 2px;
}
.dss-star-guide {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 2500;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 264px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #222);
  border: 1px solid var(--dsw-alias-border-primary, rgba(0,0,0,.15));
  box-shadow: 0 8px 24px rgba(0,0,0,.2);
  font-size: 12px;
  line-height: 18px;
  box-sizing: border-box;
}
.dss-star-guide-title { font-weight: 600; font-size: 13px; }
.dss-star-guide-actions { display: flex; gap: 8px; justify-content: flex-end; }
.dss-star-guide-go {
  border: 0;
  border-radius: 6px;
  padding: 4px 12px;
  cursor: pointer;
  font-size: 12px;
  background: var(--dsw-alias-interactive-bg-active, #f0a020);
  color: var(--dsw-alias-label-on-color, #fff);
}
.dss-star-guide-close {
  border: 1px solid var(--dsw-alias-border-primary, rgba(0,0,0,.2));
  border-radius: 6px;
  padding: 4px 10px;
  cursor: pointer;
  font-size: 12px;
  background: transparent;
  color: inherit;
}
.dss-toolbar {
  position: absolute;
  top: 6px;
  right: 8px;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  height: 24px;
  padding: 0;
  background: transparent;
  box-sizing: border-box;
}
.dss-split-button {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.dss-split-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dss-toggle-button {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  margin: 0 2px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
}
.dss-toggle-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dss-menu {
  position: absolute;
  top: 28px;
  right: 0;
  left: auto;
  z-index: 70;
  min-width: 200px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  box-sizing: border-box;
}
.dss-menu-item {
  display: block;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.dss-menu-item:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dss-menu-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px 6px;
}
.dss-menu-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary, #222); }
.dss-menu-help-btn {
  flex: none;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-primary, rgba(0,0,0,.2));
  border-radius: 50%;
  background: transparent;
  color: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.dss-menu [data-tip] { position: relative; }
.dss-menu [data-tip]::after {
  content: attr(data-tip);
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  left: auto;
  z-index: 80;
  width: max-content;
  max-width: 240px;
  padding: 5px 9px;
  border-radius: 6px;
  background: rgba(17, 17, 17, .88);
  color: #fff;
  border: 1px solid rgba(255, 255, 255, .12);
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #222) 90%, transparent);
  color: var(--dsw-alias-bg-base, #fff);
  border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary, #222) 25%, transparent);
  box-shadow: 0 6px 16px rgba(0, 0, 0, .28);
  backdrop-filter: blur(4px);
  font-size: 11px;
  line-height: 16px;
  white-space: normal;
  text-align: left;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity .12s ease;
}
.dss-menu [data-tip]:hover::after,
.dss-menu [data-tip]:focus-within::after { opacity: 1; visibility: visible; }
.dss-menu-help-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 6px;
}
.dss-menu-help-name { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary, #222); }
.dss-menu-help-desc { font-size: 11px; line-height: 16px; opacity: .75; }
.dss-menu-sep {
  height: 1px;
  margin: 4px 0;
  background: var(--dsw-alias-border-l3);
}
.dss-menu-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  cursor: pointer;
}
.dss-menu-label { flex: none; }
.dss-focus-toggle {
  margin-left: auto;
  width: 16px;
  height: 16px;
  accent-color: var(--dsw-alias-state-business-primary);
  cursor: pointer;
}
.dss-halo-area { display: flex; align-items: center; gap: 6px; }
.dss-halo-row { justify-content: space-between; }
.dss-halo-row .dss-focus-toggle {
  margin-left: 0;
  flex: none;
}
.dss-halo-slider {
  flex: 1 1 auto;
  width: auto;
}
.dss-halo-slider:disabled {
  opacity: 0.45;
  cursor: default;
}
.dss-height-slider {
  flex: 1 1 auto;
  min-width: 0;
  width: 88px;
  accent-color: var(--dsw-alias-state-business-primary);
}
.dss-menu-value {
  flex: none;
  min-width: 38px;
  text-align: right;
  color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
}
.dss-style-select {
  flex: 1 1 auto;
  min-width: 0;
  padding: 4px 6px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.dss-space {
  position: relative;
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  margin-bottom: calc(var(--dss-composer-h, 140px) + var(--dss-composer-headroom, 10px) + var(--dss-composer-extra, 0px));
}
.dss-column {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  position: relative;
  flex: 0 0 auto;
  box-sizing: border-box;
}
.dss-pane {
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--dsw-alias-bg-base);
  position: relative;
  box-sizing: border-box;
}
.dss-pane-placeholder {
  width: 100%;
  flex: none;
  visibility: hidden;
  pointer-events: none;
  min-height: 0;
}
.dss-pane[data-focused="true"] {
  position: fixed !important;
  z-index: 2000 !important;
  padding-bottom: calc(var(--dss-composer-h, 140px) + var(--dss-composer-headroom, 10px) + var(--dss-composer-extra, 0px));
  box-sizing: border-box;
  overflow: visible;
  will-change: left, top, width, height;
}
.dss-focus-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1900;
  background: transparent;
}
.dss-root[data-focus-pane="true"] .dss-pane[data-active="true"] [data-composer-seat] {
  transition: left 280ms cubic-bezier(0.2, 0.8, 0.2, 1), width 280ms cubic-bezier(0.2, 0.8, 0.2, 1), bottom 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.dss-pane-header {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  min-height: 34px;
  padding: 0 8px;
  flex: none;
  position: relative;
  z-index: 2;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  border-bottom: 1px solid var(--dsw-alias-border-l3);
  box-sizing: border-box;
  user-select: none;
  -webkit-user-select: none;
}
.dss-pane-header > * {
  position: relative;
  z-index: 1;
}
.dss-pane-header::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background: linear-gradient(to bottom, rgba(255, 255, 255, 0.55) 0%, rgba(255, 255, 255, 0.18) 46%, rgba(0, 0, 0, 0) 86%, rgba(0, 0, 0, 0) 100%);
  box-shadow: inset 0 2px 0 rgba(255, 255, 255, 0.7), inset 1px 0 0 rgba(255, 255, 255, 0.2), inset -1px 0 0 rgba(0, 0, 0, 0.14);
}
.dss-pane-header::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -6px;
  height: 6px;
  z-index: 0;
  pointer-events: none;
  background: linear-gradient(to bottom, rgba(0, 0, 0, 0.42), rgba(0, 0, 0, 0.12) 45%, rgba(0, 0, 0, 0));
}
.dss-pane-header-edge {
  padding-right: calc(var(--dss-split-space, 96px) + 10px);
}

.dss-pane[data-flash="true"] {
  animation: dss-pane-flash 0.8s ease-in-out 3;
}
@keyframes dss-pane-flash {
  0%, 100% { box-shadow: none; }
  50% { box-shadow: 0 0 0 3px #e60012, 0 0 14px 2px rgba(230, 0, 18, 0.5); }
}
.dss-hist-nav {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  margin-left: auto;
  margin-right: 10px;
}
.dss-picker-btn:disabled {
  opacity: 0.35;
  cursor: default;
}
@media (max-width: 1023px) {
  /* 窄屏左上角会话树按钮会覆盖标题栏起始位置：所有标题和 ▾ 统一右移 30px 避开占位。 */
  .dss-pane-header {
    padding-left: 38px;
  }
}
.dss-title {
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 0 2px;
  box-sizing: border-box;
  background: transparent;
  border: none;
  border-radius: 0;
  box-shadow: none;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
}
.dss-title-text {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dss-status {
  --dss-status-bg: #22c55e;
  --dss-status-fg: #052e16;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 8px;
  border: 1px solid var(--dss-status-bg);
  border-radius: 999px;
  background: var(--dss-status-bg);
  color: var(--dss-status-fg);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  box-sizing: border-box;
  animation: dss-status-blink 2.2s ease-in-out infinite;
}
.dss-status-icon {
  flex: none;
  line-height: 1;
}
.dss-status-label {
  line-height: 1;
}
.dss-status[data-status="running"] {
  --dss-status-bg: #ffd400;
  --dss-status-fg: #1a1200;
}
.dss-status[data-status="pending"] {
  --dss-status-bg: #e60012;
  --dss-status-fg: #ffffff;
  font-weight: 700;
  animation-duration: 2.2s;
}
.dss-status[data-status="done"] {
  --dss-status-bg: #22c55e;
  --dss-status-fg: #052e16;
  animation: none;
}
@keyframes dss-status-blink {
  0%, 100% {
    filter: brightness(1);
    box-shadow: 0 0 0 0 var(--dss-status-bg);
  }
  50% {
    filter: brightness(1.3);
    box-shadow: 0 0 8px 1px var(--dss-status-bg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .dss-status {
    animation: none;
  }
  .dss-pane[data-flash="true"] {
    animation: none;
    box-shadow: 0 0 0 3px #e60012;
  }
  .dss-root[data-header-style] .dss-pane .dss-pane-header[data-status][data-status] {
    animation: none;
  }
  .dss-pane[data-focused="true"],
  .dss-root[data-focus-pane="true"] .dss-pane[data-active="true"] [data-composer-seat],
  .dss-root[data-focus-pane="true"] .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
    transition: none !important;
  }
}
.dss-pane[data-active="true"] {
  --dss-hero-card-rim: inset 0 0 0 1px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.7);
  --dss-hero-card-shadow: 0 12px 32px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(15, 23, 42, 0.08);
  --dss-hero-card-focus-rim: inset 0 0 0 1.5px rgba(15, 23, 42, 0.55);
  --dss-float-shadow: 0 22px 48px rgba(15, 23, 42, 0.34), 0 8px 18px rgba(15, 23, 42, 0.22), 0 2px 6px rgba(15, 23, 42, 0.16);
  --dss-frame-line: #ffffff;
  --dss-float-rim: inset 0 0 0 1px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.5);
  overflow: visible;
}
body[data-ds-dark-theme] .dss-pane[data-active="true"] {
  --dss-hero-card-rim: inset 0 0 0 1px rgba(255, 255, 255, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.2);
  --dss-hero-card-shadow: 0 12px 32px rgba(0, 0, 0, 0.65), 0 2px 8px rgba(0, 0, 0, 0.5);
  --dss-hero-card-focus-rim: inset 0 0 0 1.5px rgba(255, 255, 255, 0.6), 0 0 0 3px rgba(255, 255, 255, 0.14);
  --dss-float-shadow: 0 24px 56px rgba(0, 0, 0, 0.9), 0 10px 24px rgba(0, 0, 0, 0.75), 0 0 26px rgba(255, 255, 255, 0.14);
  --dss-float-rim: inset 0 0 0 1px rgba(255, 255, 255, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.3);
}
body[data-ds-dark-theme] .dss-root {
  background: #3a3a40;
  --dss-focus-float-rim: inset 0 0 0 1px rgba(255, 255, 255, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.40);
  --dss-focus-float-shadow: 0 0 0 1px rgba(255, 255, 255, 0.22), 0 24px 56px rgba(0, 0, 0, 0.95), 0 10px 24px rgba(0, 0, 0, 0.80);
}
body[data-ds-dark-theme] .dss-root .dss-pane {
  background: #3a3a40;
}
body[data-ds-dark-theme] .dss-root .dss-pane[data-active="true"] {
  background: #000;
}
body[data-ds-dark-theme] .dss-root .dss-pane:not([data-active="true"]) .dss-pane-header:not([data-status]) {
  background: #3a3a40;
}
body[data-ds-dark-theme] .dss-root .dss-pane[data-active="true"] .dss-pane-header:not([data-status]) {
  background: #000;
}
body[data-ds-dark-theme] .dss-root .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
  background: #000;
}
body[data-ds-dark-theme] .dss-root .dss-pane[data-active="true"] [data-composer-seat] {
  background: transparent;
  --dsw-specific-menu: #000;
  --dsw-specific-input-major: #000;
}
.dss-root:not([data-single-pane="true"]) .dss-pane[data-active="true"] {
  z-index: 3;
  background: #ffffff;
}
body:not([data-ds-dark-theme]) .dss-root {
  background: #f0f0f3;
}
body:not([data-ds-dark-theme]) .dss-root .dss-pane {
  background: #f0f0f3;
}
body:not([data-ds-dark-theme]) .dss-root .dss-pane[data-active="true"] {
  background: #ffffff;
}
body:not([data-ds-dark-theme]) .dss-root .dss-pane:not([data-active="true"]) .dss-pane-header:not([data-status]) {
  background: #f0f0f3;
}
body:not([data-ds-dark-theme]) .dss-root .dss-pane[data-active="true"] .dss-pane-header:not([data-status]) {
  background: #ffffff;
}
body:not([data-ds-dark-theme]) .dss-root:not([data-single-pane="true"]) .dss-pane:not([data-active="true"]) {
  opacity: 0.78;
}
body:not([data-ds-dark-theme]) .dss-root .dss-pane[data-active="true"] [data-composer-seat] {
  background: transparent;
  --dsw-specific-menu: #ffffff;
  --dsw-specific-input-major: #ffffff;
}
body:not([data-ds-dark-theme]) .dss-root .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
  background: #ffffff;
}
.dss-root:not([data-single-pane="true"]):not([data-header-style="card"]) .dss-pane[data-active="true"] {
  border-radius: 10px;
}
.dss-root:not([data-single-pane="true"]):not([data-header-style="card"]) .dss-pane[data-active="true"] .dss-pane-header {
  border-top-left-radius: 10px;
  border-top-right-radius: 10px;
}
.dss-root:not([data-single-pane="true"]):not([data-header-style="card"]) .dss-pane[data-active="true"] .dss-pane-body {
  border-bottom-left-radius: 10px;
  border-bottom-right-radius: 10px;
}
.dss-root[data-header-style="card"] .dss-pane[data-active="true"] .dss-pane-header {
  border-top-left-radius: 6px;
  border-top-right-radius: 6px;
}
.dss-root[data-header-style="card"] .dss-pane[data-active="true"] .dss-pane-body {
  border-bottom-left-radius: 6px;
  border-bottom-right-radius: 6px;
}
@keyframes dss-halo-expand {
  0%, 100% {
    box-shadow: 0 0 0 0 rgba(var(--dss-halo-rgb), 0.35);
    opacity: 0.55;
  }
  50% {
    box-shadow: 0 0 18px 6px rgba(var(--dss-halo-rgb), 0.8);
    opacity: 1;
  }
}
.dss-active-halo {
  --dss-halo-rgb: 0, 0, 0;
  --dss-halo-blur: calc(36px * var(--dss-halo-level, 0.5));
  --dss-halo-spread: calc(12px * var(--dss-halo-level, 0.5));
  --dss-halo-alpha: min(1, calc(1.6 * var(--dss-halo-level, 0.5)));
  position: absolute;
  inset: 0;
  z-index: 6;
  pointer-events: none;
  overflow: visible;
  border-radius: inherit;
  box-shadow: 0 0 var(--dss-halo-blur) var(--dss-halo-spread) rgba(var(--dss-halo-rgb), var(--dss-halo-alpha));
  opacity: 1;
}
.dss-root[data-focus-alert="true"] .dss-active-halo {
  animation: dss-halo-expand 2.2s ease-in-out infinite;
}
body[data-ds-dark-theme] .dss-active-halo {
  --dss-halo-rgb: 255, 255, 255;
}
.dss-root .dss-pane[data-active="true"]:has(> .dss-pane-header[data-status="running"]) .dss-active-halo {
  --dss-halo-rgb: 255, 212, 0;
}
.dss-root .dss-pane[data-active="true"]:has(> .dss-pane-header[data-status="pending"]) .dss-active-halo {
  --dss-halo-rgb: 230, 0, 18;
}
.dss-root .dss-pane[data-active="true"]:has(> .dss-pane-header[data-status="done"]) .dss-active-halo {
  --dss-halo-rgb: 34, 197, 94;
}
.dss-root[data-header-style="card"] .dss-active-halo {
  border-radius: 8px;
}
.dss-root[data-single-pane="true"] .dss-active-halo {
  display: none;
}
@media (prefers-reduced-motion: reduce) {
  .dss-root[data-focus-alert="true"] .dss-active-halo {
    animation: none;
  }
}
.dss-picker-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 17px;
  height: 17px;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 5px;
  box-sizing: border-box;
  background: linear-gradient(to bottom, rgba(255, 255, 255, 0.55), rgba(0, 0, 0, 0.04)), var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-secondary);
  font-family: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.75), inset 0 -2px 0 rgba(0, 0, 0, 0.10), 0 2px 4px rgba(15, 23, 42, 0.22);
  transition: transform 0.08s ease, box-shadow 0.08s ease, background 0.12s ease;
}
.dss-picker-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dss-picker-btn:active {
  transform: translateY(1px);
  background: var(--dsw-alias-interactive-bg-hover);
  box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.dss-picker-icon {
  display: block;
  width: 13px;
  height: 13px;
  flex: none;
}
.dss-root[data-header-style="bar"] .dss-pane[data-active="true"] {
  box-shadow: inset 0 0 0 1px var(--dss-frame-line), var(--dss-float-rim), var(--dss-float-shadow);
}
.dss-root[data-header-style="bar"] .dss-pane[data-active="true"] .dss-pane-header {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, var(--dsw-alias-bg-base));
  box-shadow: inset 3px 0 0 0 var(--dsw-alias-state-business-primary);
}
.dss-root[data-header-style="bar"] .dss-pane[data-active="true"] .dss-title {
  font-weight: 600;
}
.dss-root[data-header-style="underline"] .dss-pane[data-active="true"] {
  box-shadow: inset 0 0 0 1px var(--dss-frame-line), var(--dss-float-rim), var(--dss-float-shadow);
}
.dss-root[data-header-style="underline"] .dss-title {
  color: var(--dsw-alias-label-secondary);
}
.dss-root[data-header-style="underline"] .dss-pane[data-active="true"] .dss-title {
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
  box-shadow: inset 0 -2px 0 0 var(--dsw-alias-state-business-primary);
}
.dss-root[data-header-style="card"] .dss-pane {
  border: 2px solid var(--dsw-alias-bg-base);
  border-radius: 8px;
}
.dss-root[data-header-style="card"] .dss-pane[data-active="true"] {
  box-shadow: var(--dss-float-rim), var(--dss-float-shadow);
}
.dss-root[data-header-style="card"] .dss-pane[data-active="true"]::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  box-sizing: border-box;
  border: 3px solid var(--dss-frame-line);
  border-radius: 8px;
  pointer-events: none;
  z-index: 6;
}
.dss-root[data-header-style="card"] .dss-pane[data-active="true"] .dss-pane-header {
  box-shadow: none;
}
.dss-root[data-header-style="card"] .dss-pane-header {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, var(--dsw-alias-bg-base));
  box-shadow: inset 0 -1px 0 0 var(--dsw-alias-state-business-primary);
}
.dss-root[data-header-style="card"] .dss-pane[data-active="true"] .dss-title {
  font-weight: 600;
}
.dss-root[data-header-style="pill"] .dss-pane[data-active="true"] {
  box-shadow: inset 0 0 0 1px var(--dss-frame-line), var(--dss-float-rim), var(--dss-float-shadow);
}
.dss-root[data-header-style="pill"] .dss-title {
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, var(--dsw-alias-bg-base));
  border: 1px solid var(--dsw-alias-border-l3);
  color: var(--dsw-alias-label-primary);
}
.dss-root[data-header-style="pill"] .dss-pane[data-active="true"] .dss-title {
  background: var(--dsw-alias-state-business-primary);
  color: var(--dsw-alias-label-on-color);
  border-color: transparent;
  font-weight: 600;
}
.dss-root[data-header-style="minimal"] .dss-pane[data-active="true"] {
  box-shadow: inset 0 0 0 1px var(--dss-frame-line), var(--dss-float-rim), var(--dss-float-shadow);
}
.dss-root[data-header-style="minimal"] .dss-title {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 500;
}
.dss-root[data-header-style="minimal"] .dss-pane[data-active="true"] .dss-title {
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  font-weight: 600;
}
.dss-root[data-single-pane="true"] .dss-pane[data-active="true"] {
  box-shadow: none;
}
.dss-root[data-single-pane="true"][data-header-style="card"] .dss-pane[data-active="true"] {
  box-shadow: var(--dsw-elevation-soft);
}
.dss-root[data-single-pane="true"][data-header-style="card"] .dss-pane[data-active="true"]::after {
  display: none;
}
.dss-root[data-single-pane="true"][data-header-style="card"] .dss-pane[data-active="true"] .dss-pane-header {
  box-shadow: inset 0 -1px 0 0 var(--dsw-alias-state-business-primary);
}
.dss-pane-header[data-status="running"] {
  --dss-header-bg: #ffd400;
  --dss-header-fg: #1a1200;
}
.dss-pane-header[data-status="pending"] {
  --dss-header-bg: #e60012;
  --dss-header-fg: #ffffff;
}
.dss-pane-header[data-status="done"] {
  --dss-header-bg: #22c55e;
  --dss-header-fg: #052e16;
}
.dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] {
  background: var(--dss-header-bg);
  color: var(--dss-header-fg);
  border-bottom-color: var(--dss-header-bg);
  animation: dss-header-blink 2.2s ease-in-out infinite;
}
.dss-root[data-header-style] .dss-pane .dss-pane-header[data-status="pending"] {
  animation-duration: 2.2s;
}
.dss-root[data-header-style] .dss-pane .dss-pane-header[data-status="done"] {
  animation: none;
}
.dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] .dss-title {
  color: var(--dss-header-fg);
  background: transparent;
  border-color: transparent;
  box-shadow: none;
}
.dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] .dss-title-text {
  color: var(--dss-header-fg);
  background: transparent;
  border-color: transparent;
  box-shadow: none;
}
.dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] .dss-picker-btn {
  color: var(--dss-header-fg);
}
.dss-root[data-header-style] .dss-pane .dss-pane-header[data-status] .dss-picker-btn:hover {
  background: var(--dss-header-fg);
  color: var(--dss-header-bg);
}
.dss-pane-header[data-status="running"] .dss-status {
  --dss-status-bg: var(--dss-header-fg);
  --dss-status-fg: var(--dss-header-bg);
}
.dss-pane-header[data-status="pending"] .dss-status {
  --dss-status-bg: var(--dss-header-fg);
  --dss-status-fg: var(--dss-header-bg);
}
.dss-pane-header[data-status="done"] .dss-status {
  --dss-status-bg: var(--dss-header-fg);
  --dss-status-fg: var(--dss-header-bg);
}
@keyframes dss-header-blink {
  0%, 100% {
    filter: brightness(1);
  }
  50% {
    filter: brightness(1.2);
  }
}
.dss-picker-workspace {
  font-weight: 600;
}
.dss-picker-workspace .dss-picker-label {
  color: var(--dsw-alias-label-primary);
}
.dss-picker-plus {
  flex: none;
  margin-left: auto;
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 5px;
  color: var(--dsw-alias-label-secondary);
  font-size: 14px;
  line-height: 1;
  box-sizing: border-box;
}
.dss-picker-workspace:hover .dss-picker-plus,
.dss-picker-workspace[data-active="true"] .dss-picker-plus {
  color: var(--dsw-alias-state-business-primary);
  border-color: var(--dsw-alias-state-business-primary);
}
.dss-picker-sort-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 2px;
}
.dss-picker-sort-label {
  flex: none;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 16px;
}
.dss-picker-sort {
  flex: 1 1 auto;
  min-width: 0;
  padding: 4px 6px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 11px;
  line-height: 16px;
  box-sizing: border-box;
}
.dss-picker {
  position: absolute;
  top: 38px;
  left: 8px;
  right: 8px;
  z-index: 80;
  max-height: min(320px, calc(100% - 46px));
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 10px;
  background: var(--dsw-alias-bg-base);
  box-shadow: var(--dsw-elevation-panel);
  box-sizing: border-box;
}
.dss-picker-title {
  padding: 4px 4px 2px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
}
.dss-picker-search {
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
  box-sizing: border-box;
  outline: none;
}
.dss-picker-search::placeholder { color: var(--dsw-alias-label-tertiary); }
.dss-picker-search:focus { border-color: var(--dsw-alias-state-business-primary); }
.dss-picker-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 7px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: left;
  cursor: pointer;
  box-sizing: border-box;
}
.dss-picker-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dss-picker-other {
  flex: none;
  margin-left: auto;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}
.dss-picker-check {
  flex: none;
  color: var(--dsw-alias-state-business-primary);
  font-size: 12px;
  line-height: 18px;
}
.dss-picker-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.dss-picker-item:hover,
.dss-picker-item[data-active="true"] { background: var(--dsw-alias-interactive-bg-hover); }
.dss-picker-item[data-current="true"] {
  color: var(--dsw-alias-state-business-primary);
}
.dss-picker-item[data-clear="true"] {
  margin-top: 4px;
  padding-top: 8px;
  border-top: 1px solid var(--dsw-alias-border-l3);
  border-radius: 0 0 6px 6px;
  color: var(--dsw-alias-label-secondary);
}
.dss-picker-empty {
  padding: 6px 8px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
}
.dss-hero-host { height: 100%; }
.dss-content-wrap { height: 100%; }
.dss-content-loading { height: 100%; }
.dss-native-return {
  position: fixed;
  top: 56px;
  right: 16px;
  z-index: 3000;
  pointer-events: auto;
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  font-weight: 600;
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, .18);
}
.dss-native-return[data-dragging="true"] { cursor: grabbing; }
.dss-native-return {
  border-color: rgba(255, 212, 0, .9);
  animation: dss-return-glow 2.2s ease-in-out infinite;
}
@keyframes dss-return-glow {
  0%, 100% {
    box-shadow: 0 0 0 0 rgba(255, 212, 0, 0.25), 0 2px 8px rgba(0, 0, 0, .18);
    filter: brightness(1);
  }
  50% {
    box-shadow: 0 0 18px 6px rgba(255, 212, 0, 0.85), 0 2px 8px rgba(0, 0, 0, .18);
    filter: brightness(1.08);
  }
}
@media (prefers-reduced-motion: reduce) {
  .dss-native-return { animation: none; }
}
.dss-content-wrap.dss-hero-settle { animation: dss-hero-settle 220ms ease-out; }
@keyframes dss-hero-settle {
  from { opacity: 0.55; transform: translateY(10px); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .dss-content-wrap.dss-hero-settle { animation: none; }
}
.dss-pane-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.dss-pane-body [data-conversation-content] { height: 100%; }
.dss-content-suspended { flex: 1 1 auto; min-height: 0; }
.dss-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 13px;
  line-height: 20px;
  text-align: center;
  box-sizing: border-box;
}
.dss-empty-hint {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 2px;
}
.dss-empty-key {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 16px;
  height: 16px;
  margin: 0 1px;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 4px;
  background: linear-gradient(to bottom, rgba(255, 255, 255, 0.55), rgba(0, 0, 0, 0.04)), var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-secondary);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.6), 0 1px 2px rgba(15, 23, 42, 0.16);
  vertical-align: -3px;
  cursor: pointer;
  box-sizing: border-box;
}
.dss-empty-key:hover {
  border-color: var(--dsw-alias-state-business-primary);
  color: var(--dsw-alias-state-business-primary);
}
.dss-empty-key svg { display: block; width: 10px; height: 10px; }
.dss-rename {
  gap: 8px;
}
.dss-rename-input {
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 18px;
  box-sizing: border-box;
  outline: none;
}
.dss-rename-input:focus {
  border-color: var(--dsw-alias-state-business-primary);
}
.dss-rename-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
.dss-rename-action {
  padding: 4px 10px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.dss-rename-action[data-primary="true"] {
  background: var(--dsw-alias-state-business-primary);
  color: var(--dsw-alias-label-on-color);
  border-color: transparent;
}
.dss-pane:not([data-active="true"]) [data-composer-seat] { display: none !important; }
.dss-pane[data-active="true"] [data-composer-seat] {
  position: fixed;
  left: var(--dss-band-left, 0px);
  width: var(--dss-band-width, 100%);
  bottom: var(--dss-band-bottom, 0px);
  height: calc(var(--dss-composer-h, 140px) + var(--dss-composer-headroom, 10px) + var(--dss-composer-extra, 0px));
  justify-content: flex-end;
  padding-top: var(--dss-composer-headroom, 10px);
  padding-bottom: var(--dss-composer-tail, 12px);
  overflow-y: visible;
  overscroll-behavior: contain;
  z-index: 40;
  box-sizing: border-box;
}
/* 新建页（hero）：激活格输入栏改回宿主原生 hero 居中布局；非激活格仍隐藏；底部预留与聚焦内边距取消 */
.dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"] [data-composer-seat] {
  position: static;
  left: auto;
  width: auto;
  bottom: auto;
  height: auto;
  padding-top: 0;
  padding-bottom: 0;
  justify-content: flex-start;
  overflow-y: visible;
  z-index: auto;
}
.dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"] [data-composer-seat] [data-composer-card] {
  min-height: 0;
  box-shadow: var(--dss-hero-card-rim), var(--dss-hero-card-shadow);
}
/* 新建页（hero）输入栏突出：深色主题给非纯黑底 + 亮描边（否则黑底黑卡看不见），浅色白卡 + 描边阴影；聚焦再加亮边 */
body[data-ds-dark-theme] .dss-root .dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"] [data-composer-seat] [data-composer-card] {
  background: #1a1a1f;
}
body:not([data-ds-dark-theme]) .dss-root .dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"] [data-composer-seat] [data-composer-card] {
  background: #ffffff;
}
.dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"] [data-composer-seat] [data-composer-card]:focus-within {
  box-shadow: var(--dss-hero-card-focus-rim), var(--dss-hero-card-shadow);
}
.dss-root:has(.dss-pane[data-active="true"] [data-conversation-content][data-content-phase="hero"]) .dss-space {
  margin-bottom: 0;
}
.dss-pane[data-focused="true"]:has([data-conversation-content][data-content-phase="hero"]) {
  padding-bottom: 0;
}
.dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
  min-height: calc(var(--dss-composer-h, 140px) - 48px);
}
.dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
  box-shadow: var(--dss-float-rim), var(--dss-float-shadow);
}
.dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] [data-input-scroll] {
  flex: 1 1 auto;
}
.dss-root[data-focus-pane="true"] .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
  transition: box-shadow 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.dss-root[data-focus-float="true"] .dss-pane[data-active="true"] [data-composer-seat] [data-composer-card] {
  box-shadow: var(--dss-focus-float-rim), var(--dss-focus-float-shadow);
}
body.dss-focus-active [role="menu"],
body.dss-focus-active [role="listbox"],
body.dss-focus-active [role="dialog"],
body.dss-focus-active [role="alertdialog"],
body.dss-focus-active [role="tooltip"] {
  z-index: 3000 !important;
}
/* 输入框下方的统计/运行信息行（StatsPills / ContextMeter）必须位于卡片浮起阴影之上，避免被暗色阴影压暗。 */
.dss-root:not([data-takeover="true"]) .dss-pane[data-active="true"] [data-composer-seat] [data-composer-dock] {
  position: relative;
  z-index: 1;
}
.dss-root .dss-pane[data-active="true"] [data-composer-seat] [data-composer-dock],
.dss-root .dss-pane[data-active="true"] [data-composer-seat] [data-composer-dock] * {
  color: var(--dsw-alias-label-primary);
}
.dss-root[data-takeover="true"] .dss-pane[data-active="true"] [data-composer-seat] {
  height: auto;
  max-height: none;
  padding-top: 0;
  padding-bottom: 0;
  justify-content: flex-start;
  overflow-y: visible;
}
.dss-root[data-takeover="true"][data-dock="top"] .dss-pane[data-active="true"] [data-composer-seat] {
  top: var(--dss-band-top, 0px);
  bottom: auto;
}
.dss-vline {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 8px;
  margin-left: -4px;
  cursor: col-resize;
  z-index: 20;
  touch-action: none;
}
.dss-vline::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 1px;
  transform: translateX(-50%);
  background: var(--dsw-alias-border-l3);
}
.dss-vline:hover::before,
.dss-vline[data-dragging="true"]::before {
  width: 2px;
  background: var(--dsw-alias-state-business-primary);
}
.dss-hline {
  position: absolute;
  left: 0;
  right: 0;
  height: 8px;
  margin-top: -4px;
  cursor: row-resize;
  z-index: 20;
  touch-action: none;
}
.dss-hline::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  transform: translateY(-50%);
  background: var(--dsw-alias-border-l3);
}
.dss-hline:hover::before,
.dss-hline[data-dragging="true"]::before {
  height: 2px;
  background: var(--dsw-alias-state-business-primary);
}
.dss-vline[data-preview="true"],
.dss-hline[data-preview="true"] { pointer-events: none; }
.dss-vline[data-preview="true"]::before,
.dss-hline[data-preview="true"]::before {
  background: var(--dsw-alias-state-business-primary);
  opacity: 0.65;
}
.dss-vhandle {
  position: absolute;
  top: 50%;
  right: 0;
  width: 10px;
  height: 36px;
  transform: translateY(-50%);
  cursor: col-resize;
  z-index: 30;
  touch-action: none;
}
.dss-vhandle::before {
  content: '';
  position: absolute;
  top: 50%;
  right: 2px;
  width: 4px;
  height: 36px;
  transform: translateY(-50%);
  border-radius: 2px;
  background: var(--dsw-alias-label-tertiary);
}
.dss-vhandle:hover::before { background: var(--dsw-alias-state-business-primary); }
.dss-hhandle {
  position: absolute;
  top: 0;
  left: 50%;
  width: 32px;
  height: 10px;
  transform: translateX(-50%);
  cursor: row-resize;
  z-index: 30;
  touch-action: none;
}
.dss-hhandle::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 2px;
  width: 32px;
  height: 4px;
  transform: translateX(-50%);
  border-radius: 2px;
  background: var(--dsw-alias-label-tertiary);
}
.dss-hhandle:hover::before { background: var(--dsw-alias-state-business-primary); }
.dss-error {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 16px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  box-sizing: border-box;
}
/* 极窄列标题栏自适应（列宽由 measure 写入 data-compact / data-narrow） */
.dss-column[data-compact="true"] .dss-pane-header {
  gap: 3px;
  padding-left: 4px;
  padding-right: 4px;
}
.dss-column[data-compact="true"] .dss-title { flex: 0 1 auto; }
/* 极窄列也不隐藏标题文字：只收起状态胶囊文字，标题用省略号截断保持可见 */
.dss-column[data-compact="true"] .dss-status-label { display: none; }
.dss-pane-header[data-status-compact="true"] .dss-status-label { display: none; }
.dss-column[data-compact="true"] .dss-pane-header-edge { padding-right: 4px; }
.dss-column[data-narrow="true"] .dss-hist-nav { display: none; }
@media (max-width: 1023px) {
  .dss-column[data-compact="true"] .dss-pane-header { padding-left: 38px; }
}
`

const DSS_HEADER_STYLE_KEYS = {
  bar: 'styleBar',
  underline: 'styleUnderline',
  card: 'styleCard',
  pill: 'stylePill',
  minimal: 'styleMinimal',
}

// 空布局 fallback：只读，避免每渲染新建对象触发下游无谓重渲染。
const EMPTY_COLUMNS = [{ splits: [], sessions: [null] }]
const EMPTY_VERTICAL = []
const EMPTY_ACTIVE = { col: 0, row: 0 }
const EMPTY_REFS = new Map()
const EMPTY_BY_ID = {}

function dssLabel(t, key) {
  try {
    const value = typeof t === 'function' ? t(key) : null
    if (typeof value === 'string' && value.length > 0) return value
  } catch {
    // 翻译异常时回退到 key，避免中断渲染
  }
  return String(key)
}

function dssStatusOf(statusMap, id) {
  if (!id || !statusMap) return undefined
  try {
    if (typeof statusMap.get === 'function') return statusMap.get(id)
    return statusMap[id]
  } catch {
    return undefined
  }
}

// 后台标签释放阈值：hidden 持续 60s 后只保留“激活格 + running/pending”会话（其余 release 触发历史 teardown）
const BACKGROUND_RELEASE_MS = 60000

// 后台释放时保留的格 key 集合（'col:row'）：激活格 + 会话处于 running/pending 的格
function backgroundKeepList(columns, activeCol, activeRow, statusMap) {
  const keys = []
  const cols = Array.isArray(columns) ? columns : []
  for (let c = 0; c < cols.length; c += 1) {
    const sessions = cols[c] && Array.isArray(cols[c].sessions) ? cols[c].sessions : []
    for (let r = 0; r < sessions.length; r += 1) {
      const sid = sessions[r]
      const active = c === activeCol && r === activeRow
      let busy = false
      if (sid && !active) {
        const st = dssStatusOf(statusMap, sid)
        busy = !!(st && (st.running === true || st.pendingInteraction === true))
      }
      if (active || busy) keys.push(c + ':' + r)
    }
  }
  return keys
}

function dssClampFraction(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0.5
  return Math.min(1 - 1e-6, Math.max(1e-6, raw))
}

function dssFractionFromPx(pos, start, size) {
  if (typeof pos !== 'number' || !Number.isFinite(pos) || !(size > 0)) return null
  return dssClampFraction((pos - start) / size)
}

function dssCapturePointer(el, pointerId) {
  try {
    if (el && typeof el.setPointerCapture === 'function' && pointerId !== undefined) {
      el.setPointerCapture(pointerId)
    }
  } catch {
    // pointer capture 失败不阻塞 window 监听兜底
  }
}

function dssReleasePointer(el, pointerId) {
  try {
    if (el && typeof el.releasePointerCapture === 'function' && pointerId !== undefined) {
      const has = typeof el.hasPointerCapture === 'function' ? el.hasPointerCapture(pointerId) : true
      if (has) el.releasePointerCapture(pointerId)
    }
  } catch {
    // 释放失败忽略
  }
}

function dssColumnRect(el) {
  const parent = el && el.parentElement
  if (!parent || typeof parent.getBoundingClientRect !== 'function') return null
  return parent.getBoundingClientRect()
}

// 渲染兜底：React.Component 在极简测试桩中可能缺失，提供安全基类。
const DssErrorBoundaryBase = typeof React.Component === 'function'
  ? React.Component
  : class {
    constructor(props) { this.props = props }
  }

export class ErrorBoundary extends DssErrorBoundaryBase {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
    this.handleDisable = this.handleDisable.bind(this)
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, info) {
    try {
      console.error('session-split render error', error, info)
    } catch {
      // console 不可用不影响降级渲染
    }
  }

  handleDisable() {
    try {
      if (this.props && typeof this.props.disable === 'function') this.props.disable()
    } catch {
      // 关闭失败不抛出
    }
  }

  render() {
    if (!this.state || !this.state.hasError) {
      return this.props && this.props.children !== undefined ? this.props.children : null
    }
    const t = this.props ? this.props.t : undefined
    return dssEl('div', {
      className: 'dss-error',
      role: 'alert',
    }, [
      dssEl('div', { key: 'error-message', className: 'dss-error-message' }, dssLabel(t, 'renderError')),
      dssEl('button', {
        key: 'error-disable',
        type: 'button',
        className: 'dss-split-button',
        onClick: this.handleDisable,
      }, dssLabel(t, 'closeSplit')),
    ])
  }
}

// 常驻宿主原生会话头部工具区的开关按钮：仅在分屏未启用时渲染，点击启用。
export function SplitToggleButton(props) {
  const { useSplit, enable, t } = props || {}
  const enabled = useSplit(state => state.enabled)
  if (enabled) return null
  const label = dssLabel(t, 'split')
  return dssEl('button', {
    type: 'button',
    className: 'dss-toggle-button',
    'aria-label': label,
    title: label,
    onClick: () => enable(),
  }, label)
}

// 原生单会话模式的「返回分屏」按钮（shell.overlay 常驻，仅 native.active 时显示）。
// 位置可拖动：拖动超过阈值才算拖动（不误触发返回），位置持久化到 localStorage 并按视口夹紧；未拖动时默认右上。
const RETURN_POS_KEY = 'dsh-session-split.native-return-pos'
const RETURN_DRAG_THRESHOLD = 4

function readReturnPos() {
  try {
    const win = typeof window !== 'undefined' ? window : null
    const raw = win && win.localStorage ? win.localStorage.getItem(RETURN_POS_KEY) : null
    if (!raw) return null
    const pos = JSON.parse(raw)
    if (!pos || typeof pos !== 'object') return null
    if (typeof pos.x !== 'number' || typeof pos.y !== 'number' || !isFinite(pos.x) || !isFinite(pos.y)) return null
    return { x: pos.x, y: pos.y }
  } catch {
    return null
  }
}

function writeReturnPos(pos) {
  try {
    const win = typeof window !== 'undefined' ? window : null
    if (win && win.localStorage) win.localStorage.setItem(RETURN_POS_KEY, JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) }))
  } catch {}
}

function clampReturnPos(pos, width, height, viewW, viewH) {
  const maxX = Math.max(0, (viewW || 0) - (width || 0))
  const maxY = Math.max(0, (viewH || 0) - (height || 0))
  return {
    x: Math.min(Math.max(0, pos.x), maxX),
    y: Math.min(Math.max(0, pos.y), maxY),
  }
}

function NativeReturnButtonInner(props) {
  const { label, exitNative } = props
  const [pos, setPos] = React.useState(() => readReturnPos())
  const posRef = React.useRef(pos)
  posRef.current = pos
  const btnRef = React.useRef(null)
  const dragRef = React.useRef(null)
  const suppressClickUntilRef = React.useRef(0)

  // 窗口缩放时把已保存位置重新夹紧，避免按钮跑到视口外
  React.useEffect(() => {
    const clampNow = () => {
      const el = btnRef.current
      const cur = posRef.current
      const win = typeof window !== 'undefined' ? window : null
      if (!el || !cur || !win) return
      const rect = el.getBoundingClientRect()
      const next = clampReturnPos(cur, rect.width, rect.height, win.innerWidth || 0, win.innerHeight || 0)
      if (next.x !== cur.x || next.y !== cur.y) {
        setPos(next)
        writeReturnPos(next)
      }
    }
    clampNow()
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', clampNow)
      return () => window.removeEventListener('resize', clampNow)
    }
    return undefined
  }, [])

  const onPointerDown = (event) => {
    if (!event || (typeof event.button === 'number' && event.button !== 0)) return
    const el = event.currentTarget || btnRef.current
    if (!el) return
    suppressClickUntilRef.current = 0
    const rect = el.getBoundingClientRect()
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
    }
    if (typeof el.setPointerCapture === 'function' && event.pointerId !== undefined) {
      try { el.setPointerCapture(event.pointerId) } catch {}
    }
  }

  const onPointerMove = (event) => {
    const drag = dragRef.current
    if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.pointerId)) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.moved) {
      if (Math.abs(dx) < RETURN_DRAG_THRESHOLD && Math.abs(dy) < RETURN_DRAG_THRESHOLD) return
      drag.moved = true
      const el = event.currentTarget || btnRef.current
      if (el && typeof el.setAttribute === 'function') el.setAttribute('data-dragging', 'true')
    }
    const win = typeof window !== 'undefined' ? window : null
    const next = clampReturnPos(
      { x: drag.left + dx, y: drag.top + dy },
      drag.width,
      drag.height,
      win ? win.innerWidth || 0 : 0,
      win ? win.innerHeight || 0 : 0,
    )
    setPos(next)
    if (event.cancelable !== false && typeof event.preventDefault === 'function') event.preventDefault()
  }

  const endDrag = (event) => {
    const drag = dragRef.current
    if (!drag || (event && event.pointerId !== undefined && event.pointerId !== drag.pointerId)) return
    dragRef.current = null
    const el = btnRef.current
    if (el && typeof el.removeAttribute === 'function') el.removeAttribute('data-dragging')
    if (el && typeof el.releasePointerCapture === 'function' && drag.pointerId !== undefined) {
      try { el.releasePointerCapture(drag.pointerId) } catch {}
    }
    if (drag.moved) {
      // 抑制拖动结束紧随的 click（含 pointer capture 释放后的合成 click），不误触发返回
      suppressClickUntilRef.current = Date.now() + 400
      if (posRef.current) writeReturnPos(posRef.current)
    }
  }

  const onClick = (event) => {
    if (Date.now() < suppressClickUntilRef.current) {
      suppressClickUntilRef.current = 0
      if (event && typeof event.preventDefault === 'function') event.preventDefault()
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
      return
    }
    if (typeof exitNative === 'function') exitNative()
  }

  return dssEl('button', {
    ref: btnRef,
    type: 'button',
    className: 'dss-native-return',
    style: pos ? { left: pos.x + 'px', top: pos.y + 'px', right: 'auto' } : undefined,
    onPointerDown,
    onPointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onClick,
  }, label)
}

export function NativeReturnButton(props) {
  const { useNative, exitNative, t } = props || {}
  const active = typeof useNative === 'function' ? useNative(s => !!(s && s.active === true)) : false
  if (!active) return null
  const label = dssLabel(t, 'returnToSplit')
  return dssEl(NativeReturnButtonInner, { label, exitNative })
}

// session scope：每个格内渲染宿主 conversation.content（正文 + composer），固定底部布局。
export function SessionSplitPane(props) {
  const { renderFactorySlot, sessionId, useSession, useConversation, useSessions, useSplit } = props || {}
  const ecoMode = typeof useSplit === 'function' ? useSplit(s => s.ecoMode !== false) : true
  // 仅订阅 hero 判定所需字段（稳定字符串/数字），避免会话流式更新时整棵宿主内容随快照重渲染
  const sessionKey = typeof useSession === 'function'
    ? useSession(s => s === undefined || s === null ? ''
      : [s.blank === true ? '1' : '0', s.awaitingFirstTurn === true ? '1' : '0',
        s.running === true ? '1' : '0', s.promptAttempted === true ? '1' : '0',
        s.openState === undefined ? '' : String(s.openState)].join('|'))
    : ''
  const convKeys = typeof useConversation === 'function'
    ? useConversation(c => c === undefined || c === null ? ''
      : String(c.activeTargets && typeof c.activeTargets.size === 'number' ? c.activeTargets.size : 0))
    : ''
  const summaryBlankKey = typeof useSessions === 'function'
    ? useSessions(list => {
        if (!list || !list.byId || sessionId === undefined) return ''
        const row = list.byId[sessionId]
        if (!row) return ''
        return row.blank === true ? '1' : '0'
      })
    : ''
  const parts = sessionKey ? sessionKey.split('|') : null
  const snap = parts && parts.length >= 5
    ? {
        blank: parts[0] === '1',
        awaitingFirstTurn: parts[1] === '1',
        running: parts[2] === '1',
        promptAttempted: parts[3] === '1',
        openState: parts[4] === '' ? undefined : parts[4],
      }
    : undefined
  const conv = convKeys === '' ? undefined : { activeTargets: { size: Number(convKeys) } }
  const summaryBlank = summaryBlankKey === '' ? undefined : summaryBlankKey === '1'
  const hp = paneHeroPhase(snap, conv, summaryBlank)
  const hero = hp.hero
  const phase = hp.phase
  // hero→普通切换的过渡：Eco 开＝瞬时；Eco 关＝220ms 淡入上移
  const prevHeroRef = React.useRef(hero)
  const [settle, setSettle] = React.useState(false)
  React.useEffect(() => {
    const prev = prevHeroRef.current
    prevHeroRef.current = hero
    if (prev && !hero && !ecoMode) {
      setSettle(true)
      const timer = setTimeout(() => setSettle(false), 220)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [hero, ecoMode])
  return dssEl('div', {
    className: 'dss-content-wrap' + (settle ? ' dss-hero-settle' : ''),
    'data-pane-phase': phase,
  }, renderFactorySlot('conversation.content', { variant: hero ? 'main' : 'embedded', phase, hero }))
}

// 窗格会话内容子树：模块级 memo 边界，根组件重渲染时若 sessionRef/SessionProvider/renderSlot
// 未变则跳过整个 ChatView/消息列表子树；仅在 SessionProvider 自身 store 变化时更新。
function PaneConversation(props) {
  const { sessionRef, SessionProvider, renderSlot } = props
  return dssEl(SessionProvider, { session: sessionRef }, renderSlot('session-split.pane', {}))
}
const MemoPaneConversation = typeof React.memo === 'function'
  ? React.memo(PaneConversation, (a, b) => a.sessionRef === b.sessionRef && a.SessionProvider === b.SessionProvider && a.renderSlot === b.renderSlot)
  : PaneConversation

// root scope：工具条 + 动态分格空间（列/行/分割线/控制点）+ 共用输入框测量。
export function SessionSplitRoot(props) {
  const {
    useSplit,
    addVertical,
    moveVertical,
    setVertical,
    removeVertical,
    addHorizontal,
    moveHorizontal,
    removeHorizontal,
    closeCell,
    setCellSession,
    createSessionInWorkspace,
    startNewSession,
    enterNative,
    renameSession,
    activateCell,
    resetLayout,
    setInputHeight,
    setHeaderStyle,
    setStrongFocus,
    setHaloLevel,
    dismissNotice,
    notify,
    disable,
    setFocusedCell,
    clearFocusedCell,
    setBackgroundKeep,
    clearBackgroundKeep,
    dismissStarGuide,
    setEcoMode,
    renderSlot,
    renderFactorySlot,
    SessionProvider,
    useSessions,
    useWorkspaces,
    useSessionStatus,
    t,
  } = props

  // 返回分屏/首屏渐进挂载：先画网格与标题栏，下一帧挂激活格会话内容，其余窗格空闲帧再挂（避免整屏卡顿）
  const [hydrated, setHydrated] = React.useState(false)
  const [hydratedAll, setHydratedAll] = React.useState(false)
  React.useEffect(() => {
    let cancelled = false
    const win = typeof window !== 'undefined' ? window : null
    let h1 = null
    let h2 = null
    if (win && typeof win.requestAnimationFrame === 'function') {
      const id = win.requestAnimationFrame(() => { if (!cancelled) setHydrated(true) })
      h1 = () => { try { win.cancelAnimationFrame(id) } catch {} }
    } else {
      const id = setTimeout(() => { if (!cancelled) setHydrated(true) }, 0)
      h1 = () => { try { clearTimeout(id) } catch {} }
    }
    if (win && typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => { if (!cancelled) setHydratedAll(true) }, { timeout: 120 })
      h2 = () => { try { win.cancelIdleCallback(id) } catch {} }
    } else if (win && typeof win.requestAnimationFrame === 'function') {
      let inner = null
      const id = win.requestAnimationFrame(() => {
        inner = win.requestAnimationFrame(() => { if (!cancelled) setHydratedAll(true) })
      })
      h2 = () => {
        try { win.cancelAnimationFrame(id) } catch {}
        if (inner !== null) { try { win.cancelAnimationFrame(inner) } catch {} }
      }
    } else {
      const id = setTimeout(() => { if (!cancelled) setHydratedAll(true) }, 0)
      h2 = () => { try { clearTimeout(id) } catch {} }
    }
    return () => {
      cancelled = true
      try { h1 && h1() } catch {}
      try { h2 && h2() } catch {}
    }
  }, [])

  const verticalState = useSplit(s => s.vertical)
  const columnsState = useSplit(s => s.columns)
  const activeState = useSplit(s => s.active)
  const refsState = useSplit(s => s.refs)
  const inputHeightState = useSplit(s => s.inputHeight)
  const headerStyleState = useSplit(s => s.headerStyle)
  const starGuideOff = useSplit(s => s.starGuideOff === true)
  const ecoMode = useSplit(s => s.ecoMode !== false)
  const strongFocusState = useSplit(s => s.strongFocus)
  const haloLevelState = useSplit(s => s.haloLevel)
  const noticeState = useSplit(s => s.notice)
  const byIdState = useSessions(s => s.byId)
  const sessionIds = useSessions(s => s.ids)
  const archivedSessionIds = useWorkspaces(s => s.archivedSessionIds)
  const workspaceItems = useWorkspaces(s => s.items)
  const statusMap = useSessionStatus(snapshot => snapshot)
  // 窗格历史导航状态：回退/前进栈只记会话 id（不 retain 引用），开销极小，可保存多步。
  const paneHistRef = React.useRef(new Map())
  const prevCellMapRef = React.useRef(new Map())
  const skipHistRef = React.useRef(false)
  const [histTick, setHistTick] = React.useState(0)
  const [flashPane, setFlashPane] = React.useState(null)
  const flashTimerRef = React.useRef(null)
  const flashClearRef = React.useRef(null)
  const titleSyncRafRef = React.useRef(0)
  const histBlockedRef = React.useRef(new Map())
  const pendingTitleColsRef = React.useRef(null)
  const scheduleTitleCollapse = (cols) => {
    const win = typeof window !== 'undefined' ? window : null
    if (Array.isArray(cols)) {
      const cur = pendingTitleColsRef.current
      if (cur !== null) {
        const next = new Set(cur || [])
        for (const c of cols) next.add(c)
        pendingTitleColsRef.current = [...next]
      }
    } else {
      pendingTitleColsRef.current = null
    }
    const flush = () => {
      const only = pendingTitleColsRef.current
      pendingTitleColsRef.current = null
      syncTitleCollapse(rootRef.current, only)
    }
    if (!win || typeof win.requestAnimationFrame !== 'function') {
      flush()
      return
    }
    if (titleSyncRafRef.current) return
    titleSyncRafRef.current = win.requestAnimationFrame(() => {
      titleSyncRafRef.current = 0
      flush()
    })
  }
  const toolbarRef = React.useRef(null)
  const archivedSet = React.useMemo(() => new Set(Array.isArray(archivedSessionIds) ? archivedSessionIds : []), [archivedSessionIds])
  const histIsValid = React.useCallback((id) => typeof id === 'string' && id !== ''
    && Object.prototype.hasOwnProperty.call(byIdState, id)
    && !archivedSet.has(id), [byIdState, archivedSet])

  // 格会话变化（任意来源：选择器/工作区新建/左栏联动/重置）时记录旧会话到该格历史。
  React.useEffect(() => {
    const next = new Map()
    for (let col = 0; col < columnsState.length; col += 1) {
      const sessions = columnsState[col] && Array.isArray(columnsState[col].sessions) ? columnsState[col].sessions : []
      for (let row = 0; row < sessions.length; row += 1) next.set(col + ':' + row, sessions[row] ?? null)
    }
    const prevMap = prevCellMapRef.current
    // 结构变化（新增/删行、删列/合并列）导致会话换格：历史按会话身份跟随迁移，避免按坐标错位
    const prevKeyBySid = new Map()
    for (const [key, sid] of prevMap) if (sid) prevKeyBySid.set(sid, key)
    const nextKeys = new Set(next.keys())
    let migrated = 0
    for (const [key, sid] of next) {
      if (!sid) continue
      const oldKey = prevKeyBySid.get(sid)
      if (oldKey !== undefined && oldKey !== key) {
        const h = paneHistRef.current.get(oldKey)
        if (h) {
          paneHistRef.current.delete(oldKey)
          paneHistRef.current.set(key, h)
          migrated += 1
        }
      }
    }
    for (const key of [...paneHistRef.current.keys()]) {
      if (!nextKeys.has(key)) paneHistRef.current.delete(key)
    }
    let recorded = false
    if (!skipHistRef.current && migrated === 0) {
      for (const [key, sid] of next) {
        const prev = prevMap.get(key)
        if (prev === undefined || prev === sid) continue
        const h = paneHistRef.current.get(key) || { back: [], forward: [] }
        const nh = paneHistoryNext(h, prev, sid)
        if (nh !== h) {
          paneHistRef.current.set(key, nh)
          recorded = true
        }
      }
    }
    skipHistRef.current = false
    prevCellMapRef.current = next
    // 布局变化后此前被“会话在其它窗格”挡住的目标可能已空闲：无条件清空 blocked
    histBlockedRef.current.clear()
    if (recorded || migrated > 0) setHistTick(v => v + 1)
  }, [columnsState])

  // 实测右上角浮动分屏按钮宽度，写入 --dss-split-space，供最右列标题栏动态避让。
  React.useLayoutEffect(() => {
    const node = toolbarRef.current
    if (!node || typeof ResizeObserver !== 'function') return undefined
    const root = rootRef.current
    const apply = () => {
      if (root && typeof root.style.setProperty === 'function') {
        root.style.setProperty('--dss-split-space', node.offsetWidth + 'px')
        scheduleTitleCollapse()
      }
    }
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(node)
    return () => ro.disconnect()
  }, [])

  const currentCellId = (col, row) => {
    const column = columnsState[col]
    return column && Array.isArray(column.sessions) ? (column.sessions[row] ?? null) : null
  }
  const findCellOf = (id) => {
    for (let c = 0; c < columnsState.length; c += 1) {
      const sessions = columnsState[c] && Array.isArray(columnsState[c].sessions) ? columnsState[c].sessions : []
      for (let r = 0; r < sessions.length; r += 1) if (sessions[r] === id) return { col: c, row: r }
    }
    return null
  }
  const inOtherPane = (col, row, id) => {
    const cell = findCellOf(id)
    return !!cell && !(cell.col === col && cell.row === row)
  }
  const triggerFlash = (col, row) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
    if (flashClearRef.current) clearTimeout(flashClearRef.current)
    setFlashPane(null)
    flashTimerRef.current = setTimeout(() => {
      flashTimerRef.current = null
      setFlashPane({ col, row })
      // 兜底清除：reduced-motion 下 animation:none 不会触发 animationend
      flashClearRef.current = setTimeout(() => {
        flashClearRef.current = null
        setFlashPane(null)
      }, 2600)
    }, 30)
  }
  React.useEffect(() => () => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
    if (flashClearRef.current) clearTimeout(flashClearRef.current)
  }, [])
  const histGo = (col, row, dir) => {
    const key = col + ':' + row
    const h = paneHistRef.current.get(key) || { back: [], forward: [] }
    const cur = currentCellId(col, row)
    if (!histBlockedRef.current.has(key)) histBlockedRef.current.set(key, { back: new Set(), forward: new Set() })
    const blocked = histBlockedRef.current.get(key)[dir]
    const pick = paneHistoryPick(h, dir, cur, {
      blocked,
      isValid: histIsValid,
      inOtherPane: (id) => inOtherPane(col, row, id),
    })
    if (pick.blockedId) {
      blocked.add(pick.blockedId)
      const cell = findCellOf(pick.blockedId)
      if (cell) triggerFlash(cell.col, cell.row)
      if (typeof notify === 'function') notify(dssLabel(t, 'histInOtherPane'))
      setHistTick(v => v + 1)
      return
    }
    if (!pick.id) return
    paneHistRef.current.set(key, paneHistoryMove(h, dir, pick.id, cur))
    histBlockedRef.current.delete(key)
    skipHistRef.current = true
    if (typeof setCellSession === 'function') setCellSession(col, row, pick.id)
    setHistTick(v => v + 1)
  }
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [menuHelpOpen, setMenuHelpOpen] = React.useState(false)
  React.useEffect(() => { if (!menuOpen) setMenuHelpOpen(false) }, [menuOpen])
  const [picker, setPicker] = React.useState(null)
  const [renameTarget, setRenameTarget] = React.useState(null)
  const [renameValue, setRenameValue] = React.useState('')
  const [focusPane, setFocusPane] = React.useState(null)
  const focusPaneRef = React.useRef(null)
  focusPaneRef.current = focusPane
  const verticalAnimRef = React.useRef(false)
  const horizontalAnimRef = React.useRef(false)
  const activeAnimsRef = React.useRef(null)
  const [pickerQuery, setPickerQuery] = React.useState('')
  const [pickerActive, setPickerActive] = React.useState(-1)
  const [pickerSort, setPickerSort] = React.useState(() => {
    try {
      const win = typeof window !== 'undefined' ? window : null
      const raw = win && win.localStorage ? win.localStorage.getItem(PICKER_SORT_KEY) : null
      return raw === 'name' || raw === 'workspace' || raw === 'time' ? raw : 'time'
    } catch {
      return 'time'
    }
  })
  const changePickerSort = (value) => {
    const next = value === 'name' || value === 'workspace' || value === 'time' ? value : 'time'
    setPickerSort(next)
    setPickerActive(0)
    try {
      const win = typeof window !== 'undefined' ? window : null
      if (win && win.localStorage) win.localStorage.setItem(PICKER_SORT_KEY, next)
    } catch {}
  }
  const restorePickerFocus = () => {
    const trigger = pickerTriggerRef.current
    if (trigger && trigger.isConnected !== false && typeof trigger.focus === 'function') {
      try { trigger.focus() } catch {}
    }
  }
  const rememberTrigger = () => {
    try {
      const doc = typeof document !== 'undefined' ? document : null
      const active = doc && doc.activeElement
      if (active && active.isConnected !== false) pickerTriggerRef.current = active
    } catch {}
  }
  const closeRename = (restore = false) => {
    setRenameTarget(null)
    setRenameValue('')
    if (restore) restorePickerFocus()
  }
  const closePicker = () => {
    const hadPopup = !!(picker || renameTarget)
    setPicker(null)
    closeRename()
    setPickerQuery('')
    setPickerActive(-1)
    if (hadPopup) restorePickerFocus()
  }
  const [dragging, setDragging] = React.useState(false)
  const [backgroundReleased, setBackgroundReleased] = React.useState(false)
  const backgroundReleasedRef = React.useRef(false)
  const bgTimerRef = React.useRef(0)
  const backgroundActionsRef = React.useRef({})
  backgroundActionsRef.current = { setBackgroundKeep, clearBackgroundKeep }
  const rootRef = React.useRef(null)
  const spaceRef = React.useRef(null)
  const dragCleanupRef = React.useRef(null)
  const mountedRef = React.useRef(true)
  const liveRef = React.useRef(null)
  const measureRef = React.useRef(null)
  const pickerTriggerRef = React.useRef(null)
  const fixedCBRef = React.useRef(undefined)
  const inputHeightRef = React.useRef(INPUT_HEIGHT_DEFAULT)
  const focusBandRef = React.useRef(null)

  const refreshFixedCB = () => {
    const root = rootRef.current
    const win = typeof window !== 'undefined' ? window : null
    if (!root || !win) {
      fixedCBRef.current = null
      return null
    }
    let detected = null
    try {
      const doc = win.document || (typeof document !== 'undefined' ? document : null)
      const docEl = doc ? doc.documentElement : null
      let node = root.parentElement
      while (node) {
        const cs = typeof win.getComputedStyle === 'function' ? win.getComputedStyle(node) : null
        if (cs && createsFixedContainingBlock({
          transform: cs.transform,
          perspective: cs.perspective,
          filter: cs.filter,
          backdropFilter: cs.backdropFilter,
          contain: cs.contain,
          willChange: cs.willChange,
        })) {
          detected = node
          break
        }
        if (node === docEl) break
        node = node.parentElement
      }
    } catch {
      detected = null
    }
    fixedCBRef.current = detected
    return detected
  }
  const fixedRelativeRect = (rect) => {
    const cb = fixedCBRef.current
    if (!cb || typeof cb.getBoundingClientRect !== 'function') return rect
    try {
      return relativeToFixedBlock(rect, cb.getBoundingClientRect())
    } catch {
      return rect
    }
  }

  const focusTargetRect = () => {
    const win = typeof window !== 'undefined' ? window : null
    const width = win && Number.isFinite(win.innerWidth) ? win.innerWidth : 0
    const height = win && Number.isFinite(win.innerHeight) ? win.innerHeight : 0
    return focusPaneRect(width, height, 30)
  }
  const enterFocus = (col, row) => {
    const root = rootRef.current
    if (!root) return
    refreshFixedCB()
    let pane = null
    try {
      pane = root.querySelector('.dss-pane[data-col="' + col + '"][data-row="' + row + '"]')
    } catch {}
    if (!pane || typeof pane.getBoundingClientRect !== 'function') return
    const r = pane.getBoundingClientRect()
    if (!r || r.width <= 0 || r.height <= 0) return
    activateCell(col, row)
    closePicker()
    setMenuOpen(false)
    const origin = { left: r.left, top: r.top, width: r.width, height: r.height }
    setFocusPane({
      col,
      row,
      phase: 'from',
      colObj: columns[col],
      origin,
      rect: { ...origin },
      to: focusTargetRect(),
    })
  }
  const exitFocus = () => {
    refreshFixedCB()
    // 先恢复全部会话引用（保留聚焦会话），再开始退出动画渲染其它窗格内容
    if (typeof clearFocusedCell === 'function') {
      try { clearFocusedCell() } catch {}
    }
    setFocusPane(prev => {
      if (!prev || prev.phase === 'closing') return prev
      let dest = prev.origin
      try {
        const root = rootRef.current
        const holder = root && typeof root.querySelector === 'function'
          ? root.querySelector('.dss-pane-placeholder[data-col="' + prev.col + '"][data-row="' + prev.row + '"]')
          : null
        if (holder && typeof holder.getBoundingClientRect === 'function') {
          const r = holder.getBoundingClientRect()
          if (r.width > 0 && r.height > 0) dest = { left: r.left, top: r.top, width: r.width, height: r.height }
        }
      } catch {}
      return { ...prev, phase: 'closing', rect: dest }
    })
    setMenuOpen(false)
    closePicker()
  }
  const requestExitFocus = () => {
    if (menuOpen || picker || renameTarget) return
    exitFocus()
  }

  const reduceMotion = () => {
    try {
      const win = typeof window !== 'undefined' ? window : null
      return !!(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches)
    } catch {
      return false
    }
  }
  const collectAnims = () => {
    if (!activeAnimsRef.current) activeAnimsRef.current = new Set()
    return activeAnimsRef.current
  }
  const trackAnim = (anim) => {
    if (!anim || typeof anim !== 'object') return
    const set = collectAnims()
    set.add(anim)
    try {
      const done = () => { try { set.delete(anim) } catch {} }
      if (anim.finished && typeof anim.finished.then === 'function') anim.finished.then(done, done)
    } catch {}
  }
  const cancelAnims = (list) => {
    for (const a of list || []) {
      try { if (a && typeof a.cancel === 'function') a.cancel() } catch {}
    }
  }
  const canWaapi = () => {
    try {
      const win = typeof window !== 'undefined' ? window : null
      return !!(win && typeof win.requestAnimationFrame === 'function' && typeof Element !== 'undefined' && Element.prototype && typeof Element.prototype.animate === 'function')
    } catch {
      return false
    }
  }
  const ANIM_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
  const startVerticalAnimation = (from, to, commit) => {
    if (!Array.isArray(from) || !Array.isArray(to) || from.length !== to.length) return
    if (!from.every(v => typeof v === 'number' && Number.isFinite(v)) || !to.every(v => typeof v === 'number' && Number.isFinite(v))) return
    const same = from.every((v, i) => Math.abs(v - to[i]) < 0.0001)
    const finishCommit = () => {
      if (commit === 'set' && typeof setVertical === 'function' && to.length > 0) setVertical(to)
      else if (commit === 'move' && typeof moveVertical === 'function' && to.length === 1) moveVertical(0, to[0])
    }
    if (same || reduceMotion() || !canWaapi() || verticalAnimRef.current) {
      finishCommit()
      return
    }
    verticalAnimRef.current = true
    const fromW = columnWidths(from)
    const toW = columnWidths(to)
    const win = window
    const tryRun = (tries) => {
      if (!mountedRef.current) { verticalAnimRef.current = false; return }
      const root = rootRef.current
      const cols = root ? Array.from(root.querySelectorAll('.dss-column')) : []
      const lines = root ? Array.from(root.querySelectorAll('.dss-vline:not([data-preview])')) : []
      if (!root || cols.length !== toW.length || lines.length !== to.length) {
        if (tries < 8) { win.requestAnimationFrame(() => tryRun(tries + 1)); return }
        verticalAnimRef.current = false
        finishCommit()
        return
      }
      const list = []
      let pending = cols.length + lines.length
      let settled = false
      let safety = 0
      const onAllDone = () => {
        if (settled) return
        settled = true
        if (safety) { try { clearTimeout(safety) } catch {} ; safety = 0 }
        if (commit === 'set') {
          if (mountedRef.current) finishCommit()
          // 等 React 提交 setVertical(to) 到 inline style 后再撤掉动画，避免闪回 from
          win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
            cancelAnims(list)
            verticalAnimRef.current = false
          }))
        } else {
          cancelAnims(list)
          verticalAnimRef.current = false
        }
      }
      safety = win.setTimeout(onAllDone, 420)
      const step = (a) => {
        list.push(a)
        trackAnim(a)
        if (a && a.finished && typeof a.finished.then === 'function') {
          a.finished.then(() => { pending -= 1; if (pending <= 0) onAllDone() }, () => { pending -= 1; if (pending <= 0) onAllDone() })
        } else {
          pending -= 1
        }
      }
      for (let i = 0; i < cols.length; i += 1) {
        try {
          step(cols[i].animate([{ width: (fromW[i] * 100) + '%' }, { width: (toW[i] * 100) + '%' }], { duration: 280, easing: ANIM_EASE, fill: 'both' }))
        } catch { pending -= 1 }
      }
      for (let i = 0; i < lines.length; i += 1) {
        try {
          step(lines[i].animate([{ left: (from[i] * 100) + '%' }, { left: (to[i] * 100) + '%' }], { duration: 280, easing: ANIM_EASE, fill: 'both' }))
        } catch { pending -= 1 }
      }
      if (pending <= 0) onAllDone()
    }
    win.requestAnimationFrame(() => tryRun(0))
  }
  const startVerticalRebalance = (from, to) => startVerticalAnimation(from, to, 'set')
  const startHorizontalAnimation = (col, from, to) => {
    if (!Array.isArray(from) || !Array.isArray(to) || from.length !== to.length) return
    if (!from.every(v => typeof v === 'number' && Number.isFinite(v)) || !to.every(v => typeof v === 'number' && Number.isFinite(v))) return
    const same = from.every((v, i) => Math.abs(v - to[i]) < 0.0001)
    if (same || reduceMotion() || !canWaapi() || horizontalAnimRef.current) return
    horizontalAnimRef.current = true
    const fromH = cellHeights(from)
    const toH = cellHeights(to)
    const win = window
    const tryRun = (tries) => {
      if (!mountedRef.current) { horizontalAnimRef.current = false; return }
      const root = rootRef.current
      const colEl = root && typeof root.querySelector === 'function' ? root.querySelector('.dss-column[data-col="' + col + '"]') : null
      const panes = colEl ? Array.from(colEl.querySelectorAll('.dss-pane')) : []
      const hlines = colEl ? Array.from(colEl.querySelectorAll('.dss-hline:not([data-preview])')) : []
      if (!colEl || panes.length !== toH.length || hlines.length !== to.length) {
        if (tries < 8) { win.requestAnimationFrame(() => tryRun(tries + 1)); return }
        horizontalAnimRef.current = false
        return
      }
      const list = []
      let pending = panes.length + hlines.length
      let settled = false
      let safety = 0
      const onAllDone = () => {
        if (settled) return
        settled = true
        if (safety) { try { clearTimeout(safety) } catch {} ; safety = 0 }
        cancelAnims(list)
        horizontalAnimRef.current = false
      }
      safety = win.setTimeout(onAllDone, 420)
      const step = (a) => {
        list.push(a)
        trackAnim(a)
        if (a && a.finished && typeof a.finished.then === 'function') {
          a.finished.then(() => { pending -= 1; if (pending <= 0) onAllDone() }, () => { pending -= 1; if (pending <= 0) onAllDone() })
        } else {
          pending -= 1
        }
      }
      for (let i = 0; i < panes.length; i += 1) {
        try {
          step(panes[i].animate([{ height: (fromH[i] * 100) + '%' }, { height: (toH[i] * 100) + '%' }], { duration: 280, easing: ANIM_EASE, fill: 'both' }))
        } catch { pending -= 1 }
      }
      for (let i = 0; i < hlines.length; i += 1) {
        try {
          step(hlines[i].animate([{ top: (from[i] * 100) + '%' }, { top: (to[i] * 100) + '%' }], { duration: 280, easing: ANIM_EASE, fill: 'both' }))
        } catch { pending -= 1 }
      }
      if (pending <= 0) onAllDone()
    }
    win.requestAnimationFrame(() => tryRun(0))
  }

  const vertical = Array.isArray(verticalState) ? verticalState : EMPTY_VERTICAL
  const rawColumns = Array.isArray(columnsState) && columnsState.length > 0 ? columnsState : null
  const columns = rawColumns || EMPTY_COLUMNS
  const singlePane = cellCount({ columns }) <= 1
  const active = activeState && typeof activeState === 'object' ? activeState : EMPTY_ACTIVE
  const activeCol = typeof active.col === 'number' ? active.col : 0
  const activeRow = typeof active.row === 'number' ? active.row : 0
  const activeSid = (() => {
    const col = columns[activeCol]
    return col && Array.isArray(col.sessions) ? (col.sessions[activeRow] ?? null) : null
  })()
  const inputHeight = typeof inputHeightState === 'number' && Number.isFinite(inputHeightState)
    ? Math.min(INPUT_HEIGHT_MAX, Math.max(INPUT_HEIGHT_MIN, Math.round(inputHeightState)))
    : INPUT_HEIGHT_DEFAULT
  const headerStyle = HEADER_STYLES.includes(headerStyleState) ? headerStyleState : HEADER_STYLE_DEFAULT
  const strongFocus = strongFocusState !== false
  const haloLevel = typeof haloLevelState === 'number' && Number.isFinite(haloLevelState)
    ? Math.min(HALO_LEVEL_MAX, Math.max(HALO_LEVEL_MIN, Math.round(haloLevelState)))
    : HALO_LEVEL_DEFAULT
  const refs = refsState && typeof refsState.get === 'function' ? refsState : EMPTY_REFS
  const byId = byIdState && typeof byIdState === 'object' ? byIdState : EMPTY_BY_ID
  liveRef.current = { vertical, columns, activeCol, activeRow }
  inputHeightRef.current = inputHeight
  focusBandRef.current = focusPane && (focusPane.phase === 'to' || focusPane.phase === 'steady') ? focusPane.to : null

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (typeof clearFocusedCell === 'function') {
        try { clearFocusedCell() } catch {}
      }
      backgroundReleasedRef.current = false
      const clearBg = backgroundActionsRef.current.clearBackgroundKeep
      if (typeof clearBg === 'function') {
        try { clearBg() } catch {}
      }
      const stop = dragCleanupRef.current
      dragCleanupRef.current = null
      if (typeof stop === 'function') {
        try { stop() } catch {}
      }
      const anims = activeAnimsRef.current
      if (anims) {
        for (const a of anims) { try { a.cancel() } catch {} }
        anims.clear()
      }
      verticalAnimRef.current = false
      horizontalAnimRef.current = false
    }
  }, [])

  React.useEffect(() => {
    if (!picker) return undefined
    try {
      const win = typeof window !== 'undefined' ? window : null
      const coarse = !!(win && typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches)
      if (coarse) return undefined
      const root = rootRef.current
      const input = root && typeof root.querySelector === 'function'
        ? root.querySelector('.dss-picker-search')
        : null
      if (input && typeof input.focus === 'function') input.focus()
    } catch {
      // 聚焦失败不阻塞渲染
    }
    return undefined
  }, [picker])
  React.useEffect(() => {
    if (!renameTarget) return undefined
    try {
      const root = rootRef.current
      const input = root && typeof root.querySelector === 'function'
        ? root.querySelector('.dss-rename-input')
        : null
      if (input && typeof input.focus === 'function') {
        input.focus()
        if (typeof input.select === 'function') input.select()
      }
    } catch {
      // 聚焦失败不阻塞渲染
    }
    return undefined
  }, [renameTarget])

  React.useEffect(() => {
    if (!menuOpen && !picker && !renameTarget) return undefined
    const win = typeof window !== 'undefined' ? window : null
    if (!win || typeof win.addEventListener !== 'function') return undefined
    const popupSelector = '.dss-menu, .dss-split-button, .dss-picker, .dss-picker-btn, .dss-rename'
    const isInsidePopup = (target) => {
      try {
        const el = target && typeof target.closest === 'function'
          ? target
          : (target && target.parentElement)
        return !!(el && typeof el.closest === 'function' && el.closest(popupSelector))
      } catch {
        return false
      }
    }
    const onPointerDown = (event) => {
      if (isInsidePopup(event && event.target)) return
      setMenuOpen(false)
      closePicker()
    }
    const onKeyDown = (event) => {
      if (!event) return
      if (event.isComposing || event.keyCode === 229) return
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      closePicker()
    }
    win.addEventListener('pointerdown', onPointerDown)
    win.addEventListener('keydown', onKeyDown)
    return () => {
      try { win.removeEventListener('pointerdown', onPointerDown) } catch {}
      try { win.removeEventListener('keydown', onKeyDown) } catch {}
    }
  }, [menuOpen, picker, renameTarget])

  React.useEffect(() => {
    if (!focusPane || focusPane.phase === 'closing') return undefined
    const win = typeof window !== 'undefined' ? window : null
    if (!win || typeof win.addEventListener !== 'function') return undefined
    const onKeyDown = (event) => {
      if (!event) return
      if (event.isComposing || event.keyCode === 229) return
      if (event.key !== 'Escape') return
      if (menuOpen || picker || renameTarget) return
      if (isHostOverlayOpen()) return
      if (typeof event.preventDefault === 'function') event.preventDefault()
      exitFocus()
    }
    win.addEventListener('keydown', onKeyDown, true)
    return () => {
      try { win.removeEventListener('keydown', onKeyDown, true) } catch {}
    }
  }, [focusPane, menuOpen, picker, renameTarget])

  React.useEffect(() => {
    const doc = typeof document !== 'undefined' ? document : null
    const body = doc && doc.body
    if (!body || !body.classList) return undefined
    const active = !!focusPane
    if (active) body.classList.add('dss-focus-active')
    else body.classList.remove('dss-focus-active')
    return () => {
      try { body.classList.remove('dss-focus-active') } catch {}
    }
  }, [focusPane ? 'active' : 'inactive'])

  React.useLayoutEffect(() => {
    if (!focusPane) return undefined
    const win = typeof window !== 'undefined' ? window : null
    if (focusPane.phase === 'from') {
      let id = 0
      const go = () => {
        setFocusPane(prev => prev && prev.phase === 'from' ? { ...prev, phase: 'to', rect: prev.to } : prev)
      }
      if (win && typeof win.requestAnimationFrame === 'function') id = win.requestAnimationFrame(go)
      else id = setTimeout(go, 16)
      return () => {
        try {
          if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id)
          else clearTimeout(id)
        } catch {}
      }
    }
    if (focusPane.phase === 'to' || focusPane.phase === 'closing') {
      const phase = focusPane.phase
      const timer = setTimeout(() => {
        setFocusPane(prev => {
          if (!prev || prev.phase !== phase) return prev
          return phase === 'to' ? { ...prev, phase: 'steady' } : null
        })
      }, 300)
      return () => {
        try { clearTimeout(timer) } catch {}
      }
    }
    return undefined
  }, [focusPane && focusPane.phase, focusPane && focusPane.col, focusPane && focusPane.row])

  // 聚焦全屏就位且非聚焦内容已卸载（passive effect 在 commit 之后）后，通知 controller 只保留聚焦会话引用，
  // 其余会话 release → DSH 触发本地 scope/历史 teardown，降低渲染进程内存。
  React.useEffect(() => {
    if (!focusPane) return undefined
    if (focusPane.phase !== 'to' && focusPane.phase !== 'steady') return undefined
    if (typeof setFocusedCell === 'function') {
      try { setFocusedCell(focusPane.col, focusPane.row) } catch {}
    }
    return undefined
  }, [focusPane && focusPane.phase, focusPane && focusPane.col, focusPane && focusPane.row])

  // 后台标签释放：hidden 持续 ≥60s 后进入后台释放态（只保留激活格 + running/pending 会话）；
  // 回到前台或卸载时取消计时/恢复全部会话引用与渲染。
  React.useEffect(() => {
    const win = typeof window !== 'undefined' ? window : null
    const doc = typeof document !== 'undefined' ? document : null
    if (!win || !doc || typeof doc.addEventListener !== 'function') return undefined
    const isHidden = () => doc.visibilityState === 'hidden' || doc.hidden === true
    const clearTimer = () => {
      if (bgTimerRef.current) {
        try { win.clearTimeout(bgTimerRef.current) } catch {}
        bgTimerRef.current = 0
      }
    }
    const releaseNow = () => {
      bgTimerRef.current = 0
      if (!mountedRef.current || backgroundReleasedRef.current || !isHidden()) return
      backgroundReleasedRef.current = true
      setBackgroundReleased(true)
    }
    const onVisibility = () => {
      if (isHidden()) {
        if (backgroundReleasedRef.current || bgTimerRef.current) return
        bgTimerRef.current = win.setTimeout(releaseNow, BACKGROUND_RELEASE_MS)
        return
      }
      clearTimer()
      if (!backgroundReleasedRef.current) return
      backgroundReleasedRef.current = false
      const clear = backgroundActionsRef.current.clearBackgroundKeep
      if (typeof clear === 'function') {
        try { clear() } catch {}
      }
      if (mountedRef.current) setBackgroundReleased(false)
    }
    doc.addEventListener('visibilitychange', onVisibility)
    if (isHidden()) onVisibility()
    return () => {
      try { doc.removeEventListener('visibilitychange', onVisibility) } catch {}
      clearTimer()
    }
  }, [])

  // 后台释放态：待非保留窗格内容提交卸载（React commit）后，通知 controller 只保留 keep 集合会话引用
  React.useEffect(() => {
    if (!backgroundReleased || !ecoMode) return undefined
    const keep = backgroundKeepList(columnsState, activeCol, activeRow, statusMap)
    const set = backgroundActionsRef.current.setBackgroundKeep
    if (typeof set === 'function') {
      try { set(keep) } catch {}
    }
    return undefined
  }, [backgroundReleased, ecoMode, columnsState, activeCol, activeRow, statusMap])

  React.useEffect(() => {
    if (!focusPane || focusPane.phase === 'closing') return undefined
    const win = typeof window !== 'undefined' ? window : null
    if (!win || typeof win.addEventListener !== 'function') return undefined
    const onResize = () => {
      setFocusPane(prev => {
        if (!prev || prev.phase === 'closing' || prev.phase === 'from') return prev
        const to = focusTargetRect()
        return { ...prev, to, rect: to }
      })
    }
    win.addEventListener('resize', onResize)
    return () => {
      try { win.removeEventListener('resize', onResize) } catch {}
    }
  }, [focusPane && focusPane.col, focusPane && focusPane.row, focusPane && focusPane.phase])

  React.useLayoutEffect(() => {
    const root = rootRef.current
    const win = typeof window !== 'undefined' ? window : null
    if (!root || !win) return undefined
    refreshFixedCB()
    const activePaneSelector = '.dss-pane[data-active="true"]'
    const fallbackSelector = '[data-chain-overlay-fallback="conversation.composer"]'
    let disposed = false
    let lastSeat = null
    let lastTakeover = false
    let lastComposerContent = null
    let tailSeat = null
    let tailContent = null
    let tailHeight = 12
    const composerContentOf = (seat) => {
      if (!seat) return null
      try {
        const stack = typeof seat.querySelector === 'function' ? seat.querySelector('[class*="composerStack"]') : null
        if (stack) return stack
      } catch {}
      const wrapper = seat.firstElementChild
      return wrapper && wrapper.firstElementChild ? wrapper.firstElementChild : null
    }
    const probeTakeover = () => {
      const seat = root.querySelector(activePaneSelector + ' [data-composer-seat]')
      const fallback = seat ? seat.querySelector(fallbackSelector) : null
      const takeover = !!(fallback && fallback.style && fallback.style.display === 'none')
      const content = composerContentOf(seat)
      return { seat, takeover, content }
    }
    const measure = () => {
      if (disposed) return
      try {
        const rect = root.getBoundingClientRect()
        // 极窄列标题栏自适应：compact 隐藏文字，narrow 再隐藏历史导航，避免按钮溢出。
        try {
          const colEls = root.querySelectorAll('.dss-column')
          const widths = []
          for (const el of colEls) widths.push(el.getBoundingClientRect().width)
          const fp = focusPaneRef.current
          for (let ci = 0; ci < colEls.length; ci += 1) {
            const el = colEls[ci]
            const cw = widths[ci]
            const colIdx = Number(el.getAttribute('data-col'))
            const isFocusCol = !!(fp && fp.phase !== 'closing' && fp.col === colIdx)
            if (!isFocusCol && cw > 0 && cw < 220) el.setAttribute('data-compact', 'true'); else el.removeAttribute('data-compact')
            if (!isFocusCol && cw > 0 && cw < 160) el.setAttribute('data-narrow', 'true'); else el.removeAttribute('data-narrow')
          }
        } catch {}
        // 列宽/compact 更新后再调度标题折叠（rAF 合并；避免逐格同步强制重排）
        scheduleTitleCollapse()
        const fixedCB = fixedCBRef.current
        let base
        if (fixedCB) {
          const cbRect = fixedCB.getBoundingClientRect()
          base = { left: cbRect.left, top: cbRect.top, bottom: cbRect.bottom }
        } else {
          base = { left: 0, top: 0, bottom: win.innerHeight }
        }
        const band = focusBandRef.current || rect
        root.style.setProperty('--dss-band-left', (band.left - base.left) + 'px')
        root.style.setProperty('--dss-band-width', band.width + 'px')
        root.style.setProperty('--dss-band-top', (band.top - base.top) + 'px')
        root.style.setProperty('--dss-band-bottom', Math.max(0, base.bottom - (band.top + band.height)) + 'px')
        const clamped = clampComposerHeight(inputHeightRef.current, rect.height)
        root.style.setProperty('--dss-composer-h', clamped + 'px')
        const pane = root.querySelector(activePaneSelector)
        let paneRect = null
        if (pane && typeof pane.getBoundingClientRect === 'function') {
          paneRect = pane.getBoundingClientRect()
        }
        const probe = probeTakeover()
        lastSeat = probe.seat
        lastTakeover = probe.takeover
        lastComposerContent = probe.content
        if (probe.takeover) {
          const dockTop = shouldDockTop(rect, paneRect)
          root.setAttribute('data-takeover', 'true')
          root.setAttribute('data-dock', dockTop ? 'top' : 'bottom')
          root.style.setProperty('--dss-composer-extra', '0px')
          root.style.setProperty('--dss-composer-tail', '0px')
          tailSeat = null
          tailContent = null
          try { syncTargets() } catch {}
        } else {
          root.removeAttribute('data-takeover')
          root.removeAttribute('data-dock')
          let extra = 0
          let contentHeight = null
          if (probe.content && typeof probe.content.getBoundingClientRect === 'function') {
            try {
              contentHeight = probe.content.getBoundingClientRect().height
            } catch {
              contentHeight = null
            }
          }
          // 首次看到某个 seat/content 时，记录其自然底部留白；内容后续增长/收缩时
          // 保持该留白不变（配合 seat 的 flex-end 底部锚定，只向上扩展、底部不动）。
          if (tailSeat !== probe.seat || tailContent !== probe.content) {
            tailSeat = probe.seat
            tailContent = probe.content
            tailHeight = contentHeight === null ? 12 : composerTailHeight(clamped, contentHeight)
          }
          extra = composerExtraHeight(contentHeight, clamped, tailHeight)
          root.style.setProperty('--dss-composer-extra', extra + 'px')
          root.style.setProperty('--dss-composer-tail', tailHeight + 'px')
          try { syncTargets() } catch {}
        }
      } catch {
        // 测量失败时保留 CSS 变量默认值
      }
    }
    let observer = null
    let observedBody = null
    let observedComposer = null
    const syncTargets = () => {
      if (!observer) return
      try {
        const body = root.querySelector(activePaneSelector + ' .dss-pane-body')
        if (observedBody !== body) {
          if (observedBody) {
            try { observer.unobserve(observedBody) } catch {}
          }
          observedBody = body
          if (body) {
            try { observer.observe(body) } catch {}
          }
        }
        const seat = root.querySelector(activePaneSelector + ' [data-composer-seat]')
        const content = composerContentOf(seat)
        if (observedComposer !== content) {
          if (observedComposer) {
            try { observer.unobserve(observedComposer) } catch {}
          }
          observedComposer = content
          if (content) {
            try { observer.observe(content) } catch {}
          }
        }
      } catch {
        // 目标解析失败时保持当前观察目标
      }
    }
    let mutationObserver = null
    let rafId = 0
    let needMeasure = false
    let needSync = false
    let needProbe = false
    const flush = () => {
      if (disposed) return
      rafId = 0
      if (needProbe) {
        needProbe = false
        const probe = probeTakeover()
        if (probe.seat !== lastSeat || probe.takeover !== lastTakeover || probe.content !== lastComposerContent) {
          needMeasure = true
          needSync = true
        } else if (!observedComposer) {
          needSync = true
        }
      }
      const doMeasure = needMeasure
      const doSync = needSync
      needMeasure = false
      needSync = false
      if (doMeasure) measure()
      if (doSync) syncTargets()
    }
    const requestFlush = () => {
      if (disposed) return
      if (typeof win.requestAnimationFrame === 'function') {
        if (rafId) return
        rafId = win.requestAnimationFrame(flush)
        return
      }
      flush()
    }
    const scheduleMeasure = () => {
      needMeasure = true
      requestFlush()
    }
    const scheduleProbe = () => {
      if (disposed) return
      needProbe = true
      requestFlush()
    }
    measureRef.current = measure
    measure()
    if (typeof ResizeObserver === 'function') {
      try {
        observer = new ResizeObserver(() => scheduleMeasure())
        observer.observe(root)
      } catch {
        observer = null
      }
    }
    syncTargets()
    let syncRetryTimer = 0
    let syncRetryCount = 0
    // 有 MutationObserver 时 composer 挂载/变化由事件触发 probe，轮询只作 4s 兜底；无观察者时保留 150 次上限
    const syncRetryBudget = typeof MutationObserver === 'function' ? 20 : 150
    const scheduleSyncRetry = () => {
      if (disposed || observedComposer || syncRetryTimer) return
      if (typeof win.setTimeout !== 'function') return
      if (syncRetryCount >= syncRetryBudget) return
      syncRetryCount += 1
      syncRetryTimer = win.setTimeout(() => {
        syncRetryTimer = 0
        if (disposed) return
        syncTargets()
        if (!observedComposer) scheduleSyncRetry()
      }, 200)
    }
    scheduleSyncRetry()
    if (typeof MutationObserver === 'function') {
      try {
        const mutationTarget = root.querySelector(activePaneSelector) || root
        const isComposerNode = (node) => {
          if (!node || node.nodeType !== 1) return false
          try {
            if (typeof node.matches === 'function' && (node.matches('[data-composer-seat]') || node.matches('[data-composer-seat] *'))) return true
            if (typeof node.closest === 'function' && node.closest('[data-composer-seat]')) return true
            if (typeof node.querySelector === 'function' && node.querySelector('[data-composer-seat]')) return true
          } catch {}
          return false
        }
        const mutationsTouchComposer = (mutations) => {
          for (const mutation of mutations || []) {
            if (!mutation) continue
            if (isComposerNode(mutation.target)) return true
            for (const node of mutation.addedNodes || []) if (isComposerNode(node)) return true
            for (const node of mutation.removedNodes || []) if (isComposerNode(node)) return true
          }
          return false
        }
        mutationObserver = new MutationObserver((mutations) => {
          if (!mutationsTouchComposer(mutations)) {
            if (observedComposer) return
            // composer 尚未观察到：任意子树变化都探一次（事件驱动，替代长轮询）
          }
          scheduleProbe()
        })
        mutationObserver.observe(mutationTarget, { childList: true, subtree: true })
      } catch {
        mutationObserver = null
      }
    }
    if (typeof win.addEventListener === 'function') win.addEventListener('resize', scheduleMeasure)
    return () => {
      disposed = true
      measureRef.current = null
      if (syncRetryTimer && typeof win.clearTimeout === 'function') {
        try { win.clearTimeout(syncRetryTimer) } catch {}
      }
      syncRetryTimer = 0
      if (rafId && typeof win.cancelAnimationFrame === 'function') {
        try { win.cancelAnimationFrame(rafId) } catch {}
      }
      rafId = 0
      if (titleSyncRafRef.current && typeof win.cancelAnimationFrame === 'function') {
        try { win.cancelAnimationFrame(titleSyncRafRef.current) } catch {}
      }
      titleSyncRafRef.current = 0
      if (observer) {
        try { observer.disconnect() } catch {}
      }
      if (mutationObserver) {
        try { mutationObserver.disconnect() } catch {}
      }
      if (typeof win.removeEventListener === 'function') win.removeEventListener('resize', scheduleMeasure)
    }
  }, [activeCol, activeRow, activeSid])

  // 输入时保护会话滚动位置：host 会把输入框视为 [data-conversation-scroll] 的后代，
  // 某些浏览器/宿主的 caret 滚动逻辑会在输入时把会话滚向底部；当阅读者已上滚查看历史时，
  // 输入事件后若滚动位置被非用户意图地改变，则恢复到输入前的 scrollTop（用户滚轮/触摸/点击
  // 会话区或按导航键会取消保护，靠近底部时也不干预正常跟随）。
  React.useEffect(() => {
    const root = rootRef.current
    const win = typeof window !== 'undefined' ? window : null
    if (!root || !win || typeof root.addEventListener !== 'function') return undefined
    const nowMs = () => (typeof win.performance === 'object' && win.performance && typeof win.performance.now === 'function'
      ? win.performance.now()
      : Date.now())
    let guard = null
    let rafId = 0
    let timer = 0
    let userIntentAt = -Infinity
    const closestInComposer = (target) => {
      try {
        const el = target && typeof target.closest === 'function' ? target : (target && target.parentElement)
        return !!(el && typeof el.closest === 'function' && el.closest('[data-composer-seat]'))
      } catch {
        return false
      }
    }
    const activeScroller = () => {
      try {
        const pane = root.querySelector('.dss-pane[data-active="true"]')
        return pane && typeof pane.querySelector === 'function' ? pane.querySelector('[data-conversation-scroll]') : null
      } catch {
        return null
      }
    }
    const nearBottom = (sc, margin) => {
      try {
        const floor = sc.scrollHeight - sc.clientHeight
        return sc.scrollTop >= floor - margin
      } catch {
        return true
      }
    }
    const restore = () => {
      rafId = 0
      if (!guard) return
      if (nowMs() > guard.expiresAt || nowMs() - userIntentAt < 120) {
        guard = null
        return
      }
      const sc = guard.scroller
      if (!sc || sc.isConnected === false) {
        guard = null
        return
      }
      if (Math.abs(sc.scrollTop - guard.top) > 0.5) {
        try { sc.scrollTop = guard.top } catch {}
      }
    }
    const scheduleRestore = () => {
      if (rafId) return
      if (typeof win.requestAnimationFrame === 'function') rafId = win.requestAnimationFrame(restore)
      else restore()
    }
    const arm = (target) => {
      if (!closestInComposer(target)) return
      const sc = activeScroller()
      if (!sc || nearBottom(sc, 4)) return
      const now = nowMs()
      if (!guard || guard.scroller !== sc) guard = { scroller: sc, top: sc.scrollTop, expiresAt: now + 400 }
      else guard.expiresAt = now + 400
    }
    const onBeforeInput = (event) => { arm(event && event.target) }
    const onInput = (event) => {
      arm(event && event.target)
      if (!guard) return
      if (timer && typeof win.clearTimeout === 'function') {
        try { win.clearTimeout(timer) } catch {}
      }
      timer = typeof win.setTimeout === 'function'
        ? win.setTimeout(() => { timer = 0; if (guard) scheduleRestore() }, 0)
        : 0
      scheduleRestore()
    }
    const onCompositionEnd = (event) => { arm(event && event.target) }
    const onUserIntent = (event) => {
      if (closestInComposer(event && event.target)) return
      userIntentAt = nowMs()
      guard = null
    }
    const onKeyDown = (event) => {
      // 退格/删除时 caret 滚动可能发生在 beforeinput/input 之前，keydown 就要先记录 scrollTop。
      if (closestInComposer(event && event.target)) {
        arm(event && event.target)
        return
      }
      userIntentAt = nowMs()
      guard = null
    }
    const onScroll = (event) => {
      if (!guard) return
      if (event && event.target !== guard.scroller) return
      if (nowMs() > guard.expiresAt || nowMs() - userIntentAt < 120) {
        guard = null
        return
      }
      restore()
    }
    root.addEventListener('beforeinput', onBeforeInput, true)
    root.addEventListener('input', onInput, true)
    root.addEventListener('compositionend', onCompositionEnd, true)
    root.addEventListener('wheel', onUserIntent, true)
    root.addEventListener('touchmove', onUserIntent, true)
    root.addEventListener('pointerdown', onUserIntent, true)
    root.addEventListener('keydown', onKeyDown, true)
    root.addEventListener('scroll', onScroll, true)
    return () => {
      guard = null
      if (rafId && typeof win.cancelAnimationFrame === 'function') {
        try { win.cancelAnimationFrame(rafId) } catch {}
      }
      rafId = 0
      if (timer && typeof win.clearTimeout === 'function') {
        try { win.clearTimeout(timer) } catch {}
      }
      timer = 0
      try { root.removeEventListener('beforeinput', onBeforeInput, true) } catch {}
      try { root.removeEventListener('input', onInput, true) } catch {}
      try { root.removeEventListener('compositionend', onCompositionEnd, true) } catch {}
      try { root.removeEventListener('wheel', onUserIntent, true) } catch {}
      try { root.removeEventListener('touchmove', onUserIntent, true) } catch {}
      try { root.removeEventListener('pointerdown', onUserIntent, true) } catch {}
      try { root.removeEventListener('keydown', onKeyDown, true) } catch {}
      try { root.removeEventListener('scroll', onScroll, true) } catch {}
    }
  }, [])

  // vertical/columns 变化只做一次轻量测量，不重建 ResizeObserver/MutationObserver。
  React.useLayoutEffect(() => {
    measureRef.current?.()
  }, [vertical, columns, inputHeight])

  // 会话列表/标题/列/运行状态（状态胶囊占宽）变化后重新判定标题是否超长折叠；
  // 仅有列结构变化时只重测变化的列（按对象身份比较），其余变化重测全部。
  const prevTitleInputsRef = React.useRef(null)
  React.useLayoutEffect(() => {
    const prev = prevTitleInputsRef.current
    let dirty = null
    if (prev && prev.byId === byIdState && prev.statusMap === statusMap && prev.workspaceItems === workspaceItems &&
      Array.isArray(prev.columns) && prev.columns.length === columnsState.length) {
      const changed = []
      for (let c = 0; c < columnsState.length; c += 1) {
        if (prev.columns[c] !== columnsState[c]) changed.push(c)
      }
      if (changed.length > 0) dirty = changed
    }
    prevTitleInputsRef.current = { columns: columnsState, byId: byIdState, statusMap, workspaceItems }
    scheduleTitleCollapse(dirty)
  }, [columnsState, byIdState, statusMap, workspaceItems])

  React.useLayoutEffect(() => {
    measureRef.current?.()
  }, [focusPane ? focusPane.col + ':' + focusPane.row + ':' + focusPane.phase : ''])

  // 聚焦窗格因关闭/删列/插行而失效（列对象变化或索引复用）时退出聚焦；弹层指向失效格时关闭。
  React.useLayoutEffect(() => {
    if (focusPane && focusPane.phase !== 'closing' && focusPane.colObj && columnsState[focusPane.col] !== focusPane.colObj) {
      if (typeof clearFocusedCell === 'function') {
        try { clearFocusedCell() } catch {}
      }
      setFocusPane(null)
    }
    const cellOk = (p) => !!p && !!columnsState[p.col] && Array.isArray(columnsState[p.col].sessions) && p.row >= 0 && p.row < columnsState[p.col].sessions.length
    if (picker && !cellOk(picker)) {
      setPicker(null)
      setPickerQuery('')
      setPickerActive(-1)
    }
    if (renameTarget && (!cellOk(renameTarget) || (columnsState[renameTarget.col].sessions[renameTarget.row] ?? null) !== renameTarget.sid)) {
      setRenameTarget(null)
    }
  }, [columnsState, focusPane, picker, renameTarget])

  function beginDrag(e, spec) {
    if (dragCleanupRef.current) return
    const win = typeof window !== 'undefined' ? window : null
    if (!win || !spec) return
    if (typeof spec.getRect !== 'function' && !spec.rect) return
    if (typeof e.button === 'number' && e.button !== 0) return
    if (typeof e.preventDefault === 'function') e.preventDefault()
    if (typeof e.stopPropagation === 'function') e.stopPropagation()
    const target = e.currentTarget
    const pointerId = e.pointerId
    const matchesPointer = (ev) => pointerId === undefined || !!(ev && ev.pointerId === pointerId)
    dssCapturePointer(target, pointerId)
    const isValidRect = (r) => !!r && typeof r === 'object' &&
      [r.left, r.top, r.width, r.height].every(v => typeof v === 'number' && Number.isFinite(v))
    let lastRect = isValidRect(spec.rect) ? spec.rect : null
    const currentRect = () => {
      let next = null
      try {
        if (typeof spec.getRect === 'function') next = spec.getRect()
      } catch {
        next = null
      }
      if (isValidRect(next)) {
        lastRect = next
      } else if (!lastRect && isValidRect(spec.rect)) {
        lastRect = spec.rect
      }
      return lastRect
    }
    const axis = spec.axis === 'y' ? 'y' : 'x'
    const readFraction = (ev) => {
      const liveRect = currentRect()
      if (!liveRect) return null
      const pos = axis === 'x' ? ev.clientX : ev.clientY
      const start = axis === 'x' ? liveRect.left : liveRect.top
      const size = axis === 'x' ? liveRect.width : liveRect.height
      return dssFractionFromPx(pos, start, size)
    }
    const normalizeFraction = (f) => {
      if (typeof f !== 'number' || !Number.isFinite(f)) return f
      if (typeof spec.normalizeFraction === 'function') {
        try {
          const n = spec.normalizeFraction(f)
          return typeof n === 'number' && Number.isFinite(n) ? n : f
        } catch {
          return f
        }
      }
      return f
    }
    let lastFraction = normalizeFraction(readFraction(e))
    if (lastFraction === null) {
      lastFraction = normalizeFraction(typeof spec.initialFraction === 'number' ? dssClampFraction(spec.initialFraction) : 0.5)
    }
    let finished = false
    let rafId = 0
    let pendingFraction = null
    let previewEl = null
    let dragLineEl = null
    let dragLineOrig = null
    const rootEl = () => rootRef.current
    const ensurePreviewEl = () => {
      if (previewEl) return previewEl
      const root = rootEl()
      if (!root || !root.ownerDocument) return null
      if (spec.kind !== 'new-vertical' && spec.kind !== 'new-horizontal') return null
      const el = root.ownerDocument.createElement('div')
      el.className = spec.kind === 'new-vertical' ? 'dss-vline' : 'dss-hline'
      el.setAttribute('data-preview', 'true')
      el.setAttribute('aria-hidden', 'true')
      if (spec.kind === 'new-vertical') {
        const space = root.querySelector('.dss-space')
        if (!space) return null
        space.appendChild(el)
      } else {
        const colEl = root.querySelector('.dss-column[data-col="' + spec.col + '"]')
        if (!colEl) return null
        colEl.appendChild(el)
      }
      previewEl = el
      return el
    }
    const applyPreviewDom = (fraction) => {
      if (!mountedRef.current) return
      if (spec.kind === 'new-vertical') {
        const el = ensurePreviewEl()
        if (el) el.style.left = (fraction * 100) + '%'
        return
      }
      if (spec.kind === 'new-horizontal') {
        const el = ensurePreviewEl()
        if (el) el.style.top = (fraction * 100) + '%'
        return
      }
      if (spec.kind === 'vertical' && typeof spec.index === 'number') {
        if (!dragLineEl) {
          const root = rootEl()
          const lines = root ? root.querySelectorAll('.dss-vline:not([data-preview])') : []
          dragLineEl = lines[spec.index] || null
          if (dragLineEl) {
            dragLineOrig = { left: dragLineEl.style.left, attr: dragLineEl.getAttribute('data-dragging') }
            dragLineEl.setAttribute('data-dragging', 'true')
          }
        }
        if (dragLineEl) dragLineEl.style.left = (fraction * 100) + '%'
        return
      }
      if (spec.kind === 'horizontal' && typeof spec.index === 'number') {
        if (!dragLineEl) {
          const root = rootEl()
          const colEl = root ? root.querySelector('.dss-column[data-col="' + spec.col + '"]') : null
          const lines = colEl ? colEl.querySelectorAll('.dss-hline:not([data-preview])') : []
          dragLineEl = lines[spec.index] || null
          if (dragLineEl) {
            dragLineOrig = { top: dragLineEl.style.top, attr: dragLineEl.getAttribute('data-dragging') }
            dragLineEl.setAttribute('data-dragging', 'true')
          }
        }
        if (dragLineEl) dragLineEl.style.top = (fraction * 100) + '%'
      }
    }
    const cleanupPreviewDom = () => {
      if (previewEl) {
        try { previewEl.remove() } catch {}
        previewEl = null
      }
      if (dragLineEl) {
        try {
          if (dragLineOrig && typeof dragLineOrig.left === 'string' && dragLineOrig.left !== '') dragLineEl.style.left = dragLineOrig.left
          if (dragLineOrig && typeof dragLineOrig.top === 'string' && dragLineOrig.top !== '') dragLineEl.style.top = dragLineOrig.top
          dragLineEl.removeAttribute('data-dragging')
        } catch {}
        dragLineEl = null
        dragLineOrig = null
      }
    }
    const flushPreview = () => {
      const fraction = pendingFraction
      pendingFraction = null
      if (fraction === null || !mountedRef.current) return
      applyPreviewDom(fraction)
    }
    const schedulePreview = (fraction) => {
      pendingFraction = fraction
      if (rafId) return
      if (typeof win.requestAnimationFrame !== 'function') {
        flushPreview()
        return
      }
      rafId = win.requestAnimationFrame(() => {
        rafId = 0
        flushPreview()
      })
    }
    const cancelPreview = () => {
      if (rafId && typeof win.cancelAnimationFrame === 'function') {
        try { win.cancelAnimationFrame(rafId) } catch {}
      }
      rafId = 0
      pendingFraction = null
    }
    const cleanup = (commit) => {
      if (finished) return
      finished = true
      cancelPreview()
      try { win.removeEventListener('pointermove', onMove) } catch {}
      try { win.removeEventListener('pointerup', onUp) } catch {}
      try { win.removeEventListener('pointercancel', onCancel) } catch {}
      dssReleasePointer(target, pointerId)
      if (dragCleanupRef.current === cancel) dragCleanupRef.current = null
      cleanupPreviewDom()
      if (mountedRef.current) {
        setDragging(false)
      }
      if (commit && lastFraction !== null) {
        try { spec.commit(lastFraction) } catch {}
      }
    }
    const cancel = () => cleanup(false)
    const onMove = (ev) => {
      if (!matchesPointer(ev)) return
      const f = normalizeFraction(readFraction(ev))
      if (f === null) return
      lastFraction = f
      schedulePreview(f)
    }
    const onUp = (ev) => {
      if (!matchesPointer(ev)) return
      const f = normalizeFraction(readFraction(ev))
      if (f !== null) lastFraction = f
      cleanup(true)
    }
    const onCancel = (ev) => {
      if (!matchesPointer(ev)) return
      cleanup(false)
    }
    dragCleanupRef.current = cancel
    try { win.addEventListener('pointermove', onMove) } catch {}
    try { win.addEventListener('pointerup', onUp) } catch {}
    try { win.addEventListener('pointercancel', onCancel) } catch {}
    if (mountedRef.current) {
      setDragging(true)
      // 预览线/拖动线位置由 DOM 直接写入（rAF 合并），避免每帧 setState 重渲染整棵分屏树
      schedulePreview(lastFraction)
    }
  }

  const spaceRect = () => {
    const el = spaceRef.current
    if (!el || typeof el.getBoundingClientRect !== 'function') return null
    return spaceRef.current.getBoundingClientRect()
  }

  const onVerticalLineDown = (e, index) => {
    if (verticalAnimRef.current) return
    const rect = spaceRect()
    if (!rect || !(rect.width > 0)) return
    const getRect = spaceRect
    beginDrag(e, {
      axis: 'x',
      kind: 'vertical',
      index,
      col: null,
      rect,
      getRect: getRect,
      initialFraction: vertical[index],
      commit: (fraction) => {
        const current = liveRef.current && Array.isArray(liveRef.current.vertical)
          ? liveRef.current.vertical
          : vertical
        const latest = getRect()
        const width = latest && latest.width > 0 ? latest.width : rect.width
        const result = verticalDropAction(current, index, fraction, width)
        if (!result || result.action === 'none') return
        const initialVertical = typeof vertical[index] === 'number' ? vertical[index] : fraction
        if (result.action === 'remove') {
          const target = verticalRebalanceTarget(current, index, fraction, width)
          removeVertical(index, fraction < initialVertical ? 'right' : 'left')
          const from = current.filter((_, i) => i !== index)
          if (Array.isArray(target) && target.length === from.length) startVerticalRebalance(from, target)
        } else if (result.action === 'move') moveVertical(index, result.fraction)
      },
    })
  }

  const onVerticalHandleDown = (e) => {
    if (verticalAnimRef.current) return
    const rect = spaceRect()
    if (!rect || !(rect.width > 0)) return
    const getRect = spaceRect
    beginDrag(e, {
      axis: 'x',
      kind: 'new-vertical',
      index: null,
      col: null,
      rect,
      getRect: getRect,
      initialFraction: 0.5,
      normalizeFraction: (f) => {
        const live = liveRef.current
        const current = live && Array.isArray(live.vertical) ? live.vertical : vertical
        const range = compressedAddRange(current, rect.width, { minPanePx: 120 })
        if (!range) return f
        return Math.min(range.max, Math.max(range.min, f))
      },
      commit: (fraction) => {
        const current = liveRef.current && Array.isArray(liveRef.current.vertical)
          ? liveRef.current.vertical
          : vertical
        if (current.length >= MAX_VERTICAL) return
        const latest = getRect()
        const width = latest && latest.width > 0 ? latest.width : rect.width
        const range = compressedAddRange(current, width, { minPanePx: 120 })
        if (!range) return
        const f = Math.min(range.max, Math.max(range.min, fraction))
        if (!canAddVerticalCompressed(current, f, width, { maxVertical: MAX_VERTICAL })) return
        const from = [...current, 1]
        const to = [...current.map(v => v * f), f]
        if (typeof addVertical === 'function') addVertical(f)
        startVerticalAnimation(from, to, 'none')
      },
    })
  }

  const onHorizontalLineDown = (e, colIndex, splitIndex) => {
    if (horizontalAnimRef.current) return
    const colEl = e.currentTarget && e.currentTarget.parentElement ? e.currentTarget.parentElement : null
    const getRect = () => {
      if (!colEl || typeof colEl.getBoundingClientRect !== 'function') return null
      return colEl.getBoundingClientRect()
    }
    const rect = getRect()
    if (!rect || !(rect.height > 0)) return
    const initialCol = columns[colIndex]
    const initialSplits = initialCol && Array.isArray(initialCol.splits) ? initialCol.splits : []
    const initialSplit = typeof initialSplits[splitIndex] === 'number' ? initialSplits[splitIndex] : null
    beginDrag(e, {
      axis: 'y',
      kind: 'horizontal',
      index: splitIndex,
      col: colIndex,
      rect,
      getRect: getRect,
      initialFraction: initialSplit,
      commit: (fraction) => {
        const latest = getRect()
        const height = latest && latest.height > 0 ? latest.height : rect.height
        const liveCol = liveRef.current && Array.isArray(liveRef.current.columns)
          ? liveRef.current.columns[colIndex]
          : null
        const splits = liveCol && Array.isArray(liveCol.splits) ? liveCol.splits : initialSplits
        if (typeof splits[splitIndex] !== 'number') return
        const result = horizontalDropAction(splits, splitIndex, fraction, height)
        if (!result || result.action === 'none') return
        const base = typeof splitIndex === 'number' && typeof splits[splitIndex] === 'number' ? splits[splitIndex] : fraction
        if (result.action === 'remove') removeHorizontal(colIndex, splitIndex, fraction < base ? 1 : 0)
        else if (result.action === 'move') moveHorizontal(colIndex, splitIndex, result.fraction)
      },
    })
  }

  const onHorizontalHandleDown = (e, colIndex) => {
    if (horizontalAnimRef.current) return
    const colEl = e.currentTarget && e.currentTarget.parentElement ? e.currentTarget.parentElement : null
    const getRect = () => {
      if (!colEl || typeof colEl.getBoundingClientRect !== 'function') return null
      return colEl.getBoundingClientRect()
    }
    const rect = getRect()
    if (!rect || !(rect.height > 0)) return
    beginDrag(e, {
      axis: 'y',
      kind: 'new-horizontal',
      index: null,
      col: colIndex,
      rect,
      getRect: getRect,
      initialFraction: 0.5,
      normalizeFraction: (f) => {
        const live = liveRef.current
        const liveCol = live && Array.isArray(live.columns) ? live.columns[colIndex] : null
        const splits = liveCol && Array.isArray(liveCol.splits) ? liveCol.splits : []
        const range = compressedAddRange(splits, rect.height, { minPanePx: 80 })
        if (!range) return f
        const fMin = 1 - range.max
        const fMax = 1 - range.min
        return Math.min(fMax, Math.max(fMin, f))
      },
      commit: (fraction) => {
        const col = liveRef.current && liveRef.current.columns
          ? liveRef.current.columns[colIndex]
          : null
        const splits = col && Array.isArray(col.splits) ? col.splits : []
        if (splits.length >= MAX_HORIZONTAL) return
        const latest = getRect()
        const height = latest && latest.height > 0 ? latest.height : rect.height
        const range = compressedAddRange(splits, height, { minPanePx: 80 })
        if (!range) return
        // 新行在顶部：f 为新行高度比例；既有行压缩到下方 (1 - f)，即 p = 1 - f 落在 range 内
        const fMin = 1 - range.max
        const fMax = 1 - range.min
        const f = Math.min(fMax, Math.max(fMin, fraction))
        if (!canAddHorizontal(splits, f, height)) return
        const from = [0, ...splits]
        const to = [f, ...splits.map(s => f + s * (1 - f))]
        if (typeof addHorizontal === 'function') addHorizontal(colIndex, f)
        startHorizontalAnimation(colIndex, from, to)
      },
    })
  }

  const togglePicker = (col, row, trigger) => {
    if (trigger && typeof trigger === 'object') pickerTriggerRef.current = trigger
    setMenuOpen(false)
    const same = !!(picker && picker.col === col && picker.row === row)
    if (same) {
      closePicker()
      return
    }
    const options = availableSessionOptions(byId, sessionIds, archivedSessionIds)
    const sorted = sortSessionOptions(options, pickerSort, { byId, workspaceItems })
    const rows = pickerRows(sorted, dssLabel(t, 'clearPane'))
    const liveColumns = liveRef.current && Array.isArray(liveRef.current.columns)
      ? liveRef.current.columns
      : columns
    const column = liveColumns[col]
    const sid = column && Array.isArray(column.sessions) ? column.sessions[row] : null
    let found = sid !== null && sid !== undefined
      ? rows.findIndex(item => item.kind === 'session' && item.id === sid)
      : -1
    if (found < 0) found = rows.findIndex(item => item.kind === 'session')
    if (found < 0) found = rows.findIndex(item => item.kind === 'clear')
    closeRename()
    setPicker({ col, row })
    setPickerQuery('')
    setPickerActive(found)
  }

  const openRename = (col, row, sid) => {
    if (!sid) return
    setMenuOpen(false)
    rememberTrigger()
    setPicker(null)
    setPickerQuery('')
    setPickerActive(-1)
    const info = byId[sid]
    const current = sessionDisplayTitle(info, workspaceItems, '', '')
    setRenameTarget({ col, row, sid })
    setRenameValue(current)
  }

  const submitRename = () => {
    if (!renameTarget) return
    const target = renameTarget
    const value = renameValue.trim()
    const info = byId[target.sid]
    const current = sessionDisplayTitle(info, workspaceItems, '', '')
    closeRename(true)
    if (!value || value === current) return
    if (typeof renameSession === 'function') {
      try {
        Promise.resolve(renameSession(target.sid, value)).catch(() => {})
      } catch {}
    }
  }

  const renderRenamePopover = (col, row) => {
    const onRenameKeyDown = (event) => {
      if (!event) return
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Enter') {
        const tgtTag = event.target && typeof event.target.tagName === 'string' ? event.target.tagName.toLowerCase() : ''
        if (tgtTag && tgtTag !== 'input' && tgtTag !== 'textarea') return
        if (typeof event.preventDefault === 'function') event.preventDefault()
        submitRename()
      } else if (event.key === 'Escape') {
        if (typeof event.preventDefault === 'function') event.preventDefault()
        closeRename(true)
      }
    }
    return dssEl('div', {
      key: 'rename-popover',
      className: 'dss-picker dss-rename',
      'data-rename': 'true',
      role: 'dialog',
      'aria-label': dssLabel(t, 'renameSession'),
      onKeyDown: onRenameKeyDown,
    }, [
      dssEl('div', { key: 'rename-title', className: 'dss-picker-title' }, dssLabel(t, 'renameSession')),
      dssEl('input', {
        key: 'rename-input',
        type: 'text',
        className: 'dss-rename-input',
        value: renameValue,
        placeholder: dssLabel(t, 'renameSession'),
        'aria-label': dssLabel(t, 'renameSession'),
        onChange: (event) => {
          const value = event && event.target ? event.target.value : ''
          setRenameValue(value)
        },
        onFocus: (event) => {
          try {
            if (event && event.target && typeof event.target.select === 'function') event.target.select()
          } catch {}
        },
      }),
      dssEl('div', { key: 'rename-actions', className: 'dss-rename-actions' }, [
        dssEl('button', {
          key: 'rename-cancel',
          type: 'button',
          className: 'dss-rename-action',
          onClick: () => closeRename(true),
        }, dssLabel(t, 'renameCancel')),
        dssEl('button', {
          key: 'rename-save',
          type: 'button',
          className: 'dss-rename-action',
          'data-primary': 'true',
          onClick: submitRename,
        }, dssLabel(t, 'renameSave')),
      ]),
    ])
  }

  const renderEmptyHint = (col, row) => {
    const template = dssLabel(t, 'emptyPane')
    const parts = template.split(/(\{v\}|\{plus\})/)
    const nodes = []
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      if (part === '{v}') {
        nodes.push(dssEl('button', {
          key: 'hint-v-' + i,
          type: 'button',
          className: 'dss-empty-key',
          title: dssLabel(t, 'chooseSession'),
          'aria-label': dssLabel(t, 'chooseSession'),
          onClick: (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            togglePicker(col, row, event && event.currentTarget)
          },
        }, dssEl('svg', {
          key: 'v-icon',
          viewBox: '0 0 24 24',
          width: 10,
          height: 10,
          'aria-hidden': 'true',
          focusable: 'false',
        }, dssEl('path', { key: 'chev', d: 'M6 9l6 6 6-6', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }))))
      } else if (part === '{plus}') {
        nodes.push(dssEl('button', {
          key: 'hint-plus-' + i,
          type: 'button',
          className: 'dss-empty-key',
          title: dssLabel(t, 'newSession'),
          'aria-label': dssLabel(t, 'newSession'),
          onClick: (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            if (typeof startNewSession === 'function') startNewSession()
          },
        }, dssEl('svg', {
          key: 'plus-icon',
          viewBox: '0 0 24 24',
          width: 10,
          height: 10,
          'aria-hidden': 'true',
          focusable: 'false',
        }, dssEl('path', { key: 'plus', d: 'M12 5v14M5 12h14', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }))))
      } else if (part) {
        nodes.push(dssEl('span', { key: 'hint-text-' + i }, part))
      }
    }
    return nodes
  }

  const renderPicker = (col, row, sid) => {
    const options = availableSessionOptions(byId, sessionIds, archivedSessionIds)
    const filtered = filterPickerOptions(options, pickerQuery)
    const sorted = sortSessionOptions(filtered, pickerSort, { byId, workspaceItems })
    const rows = pickerRows(sorted, dssLabel(t, 'clearPane'))
    let activeIndex = pickerActive
    if (filtered.length === 0) activeIndex = -1
    else if (!Number.isInteger(activeIndex) || activeIndex < 0 || activeIndex >= rows.length) activeIndex = 0
    const listId = pickerListId(col, row)
    const otherIds = new Set(otherCellSessionIds(columns, col, row))
    const onPickerKeyDown = (event) => {
      if (!event) return
      const tgtTag = event.target && typeof event.target.tagName === 'string' ? event.target.tagName.toLowerCase() : ''
      if (tgtTag === 'select' || tgtTag === 'option') return
      if (event.isComposing || event.keyCode === 229) return
      const key = event.key
      if (key === 'Tab') {
        closePicker()
        return
      }
      if (filtered.length === 0) return
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
        if (typeof event.preventDefault === 'function') event.preventDefault()
        const action = key === 'ArrowDown'
          ? 'next'
          : (key === 'ArrowUp' ? 'prev' : (key === 'Home' ? 'home' : 'end'))
        const next = nextPickerIndex(activeIndex, action, rows.length)
        if (next >= 0) setPickerActive(next)
        return
      }
      if (key === 'Enter') {
        if (event.isComposing) return
        if (typeof event.preventDefault === 'function') event.preventDefault()
        const chosen = activeIndex >= 0 ? rows[activeIndex] : null
        if (!chosen) return
        if (chosen.kind === 'clear') setCellSession(col, row, null)
        else setCellSession(col, row, chosen.id)
        closePicker()
      }
    }
    const listChildren = []
    for (const item of rows) {
      const isActive = activeIndex === item.index
      const isCurrent = item.kind === 'session' && sid !== null && sid !== undefined && item.id === sid
      const isOther = item.kind === 'session' && otherIds.has(item.id)
      const itemChildren = []
      if (isCurrent) {
        itemChildren.push(dssEl('span', { key: 'check', className: 'dss-picker-check', 'aria-hidden': 'true' }, '✓'))
      }
      itemChildren.push(dssEl('span', { key: 'label', className: 'dss-picker-label' }, item.label))
      if (isOther) {
        itemChildren.push(dssEl('span', { key: 'other', className: 'dss-picker-other' }, dssLabel(t, 'inOtherPane')))
      }
      listChildren.push(dssEl('button', {
        key: item.kind === 'session' ? 'pick-' + item.id : 'pick-clear',
        type: 'button',
        role: 'option',
        id: pickerOptionId(col, row, item.index),
        className: 'dss-picker-item',
        'aria-selected': isCurrent ? 'true' : 'false',
        'data-active': isActive ? 'true' : undefined,
        'data-current': isCurrent ? 'true' : undefined,
        'data-in-other': isOther ? 'true' : undefined,
        'data-clear': item.kind === 'clear' ? 'true' : undefined,
        title: item.label,
        onClick: () => {
          if (item.kind === 'clear') setCellSession(col, row, null)
          else setCellSession(col, row, item.id)
          closePicker()
        },
      }, itemChildren))
    }
    const listbox = dssEl('div', {
      key: 'pick-list',
      role: 'listbox',
      id: listId,
      className: 'dss-picker-list',
      'aria-label': dssLabel(t, 'chooseSession'),
    }, listChildren)
    const items = [
      dssEl('div', { key: 'pick-title', className: 'dss-picker-title' }, dssLabel(t, 'chooseSession')),
      dssEl('input', {
        key: 'pick-search',
        type: 'search',
        role: 'combobox',
        className: 'dss-picker-search',
        placeholder: dssLabel(t, 'searchSessions'),
        'aria-label': dssLabel(t, 'searchSessions'),
        'aria-expanded': 'true',
        'aria-controls': listId,
        'aria-activedescendant': activeIndex >= 0 ? pickerOptionId(col, row, activeIndex) : undefined,
        'aria-autocomplete': 'list',
        value: pickerQuery,
        onChange: (event) => {
          const value = event && event.target ? event.target.value : ''
          setPickerQuery(value)
          const nextFiltered = filterPickerOptions(options, value)
          const nextSorted = sortSessionOptions(nextFiltered, pickerSort, { byId, workspaceItems })
          setPickerActive(nextSorted.length > 0 ? 0 : -1)
        },
      }),
      dssEl('label', { key: 'pick-sort', className: 'dss-picker-sort-row' }, [
        dssEl('span', { key: 'sort-label', className: 'dss-picker-sort-label' }, dssLabel(t, 'sortBy')),
        dssEl('select', {
          key: 'sort-select',
          className: 'dss-picker-sort',
          value: pickerSort,
          'aria-label': dssLabel(t, 'sortBy'),
          onChange: (event) => {
            const value = event && event.target ? event.target.value : 'time'
            changePickerSort(value)
          },
        }, [
          dssEl('option', { key: 'sort-time', value: 'time' }, dssLabel(t, 'sortTime')),
          dssEl('option', { key: 'sort-name', value: 'name' }, dssLabel(t, 'sortName')),
          dssEl('option', { key: 'sort-workspace', value: 'workspace' }, dssLabel(t, 'sortWorkspace')),
        ]),
      ]),
    ]
    if (filtered.length === 0) {
      items.push(dssEl('div', { key: 'pick-empty', className: 'dss-picker-empty' }, dssLabel(t, 'noSessions')))
    }
    items.push(listbox)
    return dssEl('div', {
      className: 'dss-picker',
      'data-picker': 'true',
      'aria-label': dssLabel(t, 'chooseSession'),
      onKeyDown: onPickerKeyDown,
    }, items)
  }

  const renderPane = (col, row, sid, heightPct) => {
    const isActive = activeCol === col && activeRow === row
    const info = sid ? byId[sid] : null
    const status = sid ? dssStatusOf(statusMap, sid) : undefined
    const pending = !!(status && status.pendingInteraction)
    const running = status && typeof status.running === 'boolean'
      ? status.running
      : !!(info && info.running)
    const done = !!(status && status.completionUnread)
    const statusKind = pending ? 'pending' : (running ? 'running' : (done ? 'done' : null))
    const statusGlyph = statusKind === 'pending'
      ? '!'
      : (statusKind === 'running' ? '●' : (statusKind === 'done' ? '✓' : null))
    const statusLabel = statusKind ? dssLabel(t, statusKind) : null
    const title = sid ? sessionDisplayTitle(info, workspaceItems, dssLabel(t, 'newSession'), sid) : dssLabel(t, 'newSession')
    const focused = !!(focusPane && focusPane.col === col && focusPane.row === row)
    // 聚焦全屏就位（to/steady）后，非聚焦窗格内容卸载：不再渲染其会话/历史，配合 controller 释放引用；
    // 后台标签释放（hidden ≥60s）时，非激活且非 running/pending 的窗格内容同样卸载
    const hidePaneContent = ecoMode && (!!(focusPane && (focusPane.phase === 'to' || focusPane.phase === 'steady') && !focused) ||
      !!(backgroundReleased && !isActive && !(pending || running)))
    const focusLabel = dssLabel(t, focused ? 'exitFocus' : 'focusPane')
    const pickerOpen = !!(picker && picker.col === col && picker.row === row)
    const hist = paneHistRef.current.get(col + ':' + row) || { back: [], forward: [] }
    const histBlocked = histBlockedRef.current.get(col + ':' + row) || { back: new Set(), forward: new Set() }
    const headerChildren = [
      ...(sid ? [dssEl('button', {
        key: 'focus-btn',
        type: 'button',
        className: 'dss-picker-btn dss-focus-btn',
        'aria-label': focusLabel,
        title: focusLabel,
        onClick: (event) => {
          if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
          if (!sid) return
          if (typeof activateCell === 'function') activateCell(col, row)
          if (typeof enterNative === 'function') enterNative('focus', sid)
        },
      }, dssEl('svg', {
        key: 'focus-icon',
        className: 'dss-picker-icon',
        viewBox: '0 0 24 24',
        width: 13,
        height: 13,
        'aria-hidden': 'true',
        focusable: 'false',
      }, [
        dssEl('path', {
          key: 'focus-corners',
          d: focused ? 'M9 4v5H4M15 20v-5h5M15 4v5h5M9 20v-5H4' : 'M4 9V4h5M20 15v5h-5M20 9V4h-5M4 15v5h5',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2.2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      ]))] : []),
      dssEl('button', {
        key: 'picker-btn',
        type: 'button',
        className: 'dss-picker-btn',
        'aria-haspopup': 'listbox',
        'aria-expanded': pickerOpen ? 'true' : 'false',
        'aria-label': dssLabel(t, 'chooseSession'),
        title: dssLabel(t, 'chooseSession'),
        onClick: (event) => {
          pickerTriggerRef.current = event.currentTarget
          togglePicker(col, row)
        },
      }, dssEl('svg', {
        key: 'picker-icon',
        className: 'dss-picker-icon',
        viewBox: '0 0 24 24',
        width: 13,
        height: 13,
        'aria-hidden': 'true',
        focusable: 'false',
      }, [
        dssEl('path', { key: 'chev', d: 'M6 9l6 6 6-6', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      ])),
      ...(sid ? [dssEl('button', {
        key: 'picker-add-btn',
        type: 'button',
        className: 'dss-picker-btn dss-picker-add-btn',
        'aria-label': dssLabel(t, 'newSession'),
        title: dssLabel(t, 'newSession'),
        onClick: (event) => {
          if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
          if (typeof startNewSession === 'function') startNewSession()
        },
      }, dssEl('svg', {
        key: 'add-icon',
        className: 'dss-picker-icon',
        viewBox: '0 0 24 24',
        width: 13,
        height: 13,
        'aria-hidden': 'true',
        focusable: 'false',
      }, [
        dssEl('path', { key: 'plus', d: 'M12 5v14M5 12h14', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      ]))] : []),
      ...(statusKind ? [dssEl('span', {
        key: 'status',
        className: 'dss-status',
        'data-status': statusKind,
        role: 'status',
        'aria-label': statusLabel,
        title: statusLabel,
      },
      dssEl('span', { key: 'icon', className: 'dss-status-icon', 'aria-hidden': 'true' }, statusGlyph),
      dssEl('span', { key: 'label', className: 'dss-status-label' }, statusLabel))] : []),
      dssEl('div', {
        key: 'title',
        className: 'dss-title',
        title,
      }, [
        dssEl('span', { key: 'title', className: 'dss-title-text' }, title),
        ...(sid !== null && sid !== undefined && sid !== ''
          ? [dssEl('button', {
          key: 'rename-btn',
          type: 'button',
          className: 'dss-picker-btn dss-rename-btn',
          'aria-haspopup': 'dialog',
          'aria-expanded': renameTarget && renameTarget.col === col && renameTarget.row === row ? 'true' : 'false',
          'aria-label': dssLabel(t, 'renameSession'),
          title: dssLabel(t, 'renameSession'),
          onClick: (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            openRename(col, row, sid)
          },
        }, dssEl('svg', {
          key: 'rename-icon',
          className: 'dss-picker-icon',
          viewBox: '0 0 24 24',
          width: 13,
          height: 13,
          'aria-hidden': 'true',
          focusable: 'false',
        }, dssEl('path', {
          key: 'pencil',
          d: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
          fill: 'currentColor',
        })))]
          : []),
      ]),
      dssEl('div', { key: 'hist-nav', className: 'dss-hist-nav' }, [
        dssEl('button', {
          key: 'hist-back',
          type: 'button',
          className: 'dss-picker-btn dss-hist-btn',
          'aria-label': dssLabel(t, 'histBack'),
          title: dssLabel(t, 'histBack'),
          disabled: !hist.back.some(id => id !== sid && histIsValid(id) && !histBlocked.back.has(id)),
          onClick: (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            histGo(col, row, 'back')
          },
        }, dssEl('svg', {
          key: 'hist-back-icon',
          className: 'dss-picker-icon',
          viewBox: '0 0 24 24',
          width: 13,
          height: 13,
          'aria-hidden': 'true',
          focusable: 'false',
        }, dssEl('path', {
          key: 'chev-left',
          d: 'M15 5l-7 7 7 7',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }))),
        dssEl('button', {
          key: 'hist-forward',
          type: 'button',
          className: 'dss-picker-btn dss-hist-btn',
          'aria-label': dssLabel(t, 'histForward'),
          title: dssLabel(t, 'histForward'),
          disabled: !hist.forward.some(id => id !== sid && histIsValid(id) && !histBlocked.forward.has(id)),
          onClick: (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            histGo(col, row, 'forward')
          },
        }, dssEl('svg', {
          key: 'hist-forward-icon',
          className: 'dss-picker-icon',
          viewBox: '0 0 24 24',
          width: 13,
          height: 13,
          'aria-hidden': 'true',
          focusable: 'false',
        }, dssEl('path', {
          key: 'chev-right',
          d: 'M9 5l7 7-7 7',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }))),
        dssEl('button', {
          key: 'close-pane-btn',
          type: 'button',
          className: 'dss-picker-btn dss-close-btn',
          'aria-label': dssLabel(t, 'closePane'),
          title: dssLabel(t, 'closePane'),
          disabled: singlePane,
          onClick: (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            setPicker(null)
            setPickerQuery('')
            setPickerActive(-1)
            setRenameTarget(null)
            if (typeof closeCell === 'function') closeCell(col, row)
          },
        }, dssEl('svg', {
          key: 'close-pane-icon',
          className: 'dss-picker-icon',
          viewBox: '0 0 24 24',
          width: 13,
          height: 13,
          'aria-hidden': 'true',
          focusable: 'false',
        }, dssEl('path', {
          key: 'x',
          d: 'M6 6l12 12M18 6L6 18',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }))),
      ]),
    ]
    const isRightTop = col === columnsState.length - 1 && row === 0
    const header = dssEl('div', { key: 'header', className: 'dss-pane-header' + (isRightTop ? ' dss-pane-header-edge' : ''), 'data-status': statusKind || undefined }, headerChildren)
    const pickerNode = pickerOpen ? renderPicker(col, row, sid) : null
    const renameOpen = !!(renameTarget && renameTarget.col === col && renameTarget.row === row && renameTarget.sid === sid)
    const renameNode = renameOpen ? renderRenamePopover(col, row) : null
    const haloNode = isActive && !singlePane
      ? dssEl('div', { key: 'halo', className: 'dss-active-halo', 'aria-hidden': 'true' })
      : null
    const ref = sid ? refs.get(sid) : undefined
    const bodyChildren = []
    if (hidePaneContent) {
      bodyChildren.push(dssEl('div', { key: 'suspended', className: 'dss-content-suspended', 'aria-hidden': 'true' }))
    } else if (sid) {
      if (ref) {
        const canMount = hydrated && (isActive || hydratedAll)
        if (canMount) {
          bodyChildren.push(dssEl(MemoPaneConversation, {
            key: 'conv',
            sessionRef: ref,
            SessionProvider,
            renderSlot,
          }))
        } else {
          bodyChildren.push(dssEl('div', { key: 'pending', className: 'dss-content-suspended dss-content-loading', 'aria-hidden': 'true' }))
        }
      } else {
        bodyChildren.push(dssEl('div', { key: 'waiting', className: 'dss-empty' }, dssEl('span', { key: 'hint', className: 'dss-empty-hint' }, renderEmptyHint(col, row))))
      }
    } else {
      // 空窗格 = 宿主原生「无会话新建页」（真正无会话上下文：SessionProvider 的 empty 分支）
      bodyChildren.push(dssEl('div', { key: 'empty', className: 'dss-hero-host' }, dssEl(SessionProvider, {
        key: 'hero-empty-prov',
        session: undefined,
        empty: () => renderFactorySlot('conversation.content', { variant: 'main', phase: 'hero', hero: true }),
      })))
    }
    const body = dssEl('div', { key: 'body', className: 'dss-pane-body' }, bodyChildren)
    const focusRect = focused ? fixedRelativeRect(focusPane.rect) : null
    const focusStyle = focused
      ? {
          height: focusRect.height + 'px',
          flex: 'none',
          left: focusRect.left + 'px',
          top: focusRect.top + 'px',
          width: focusRect.width + 'px',
          boxSizing: 'border-box',
          transition: focusPane.phase === 'from' || focusPane.phase === 'steady'
            ? 'none'
            : 'left 280ms cubic-bezier(0.2, 0.8, 0.2, 1), top 280ms cubic-bezier(0.2, 0.8, 0.2, 1), width 280ms cubic-bezier(0.2, 0.8, 0.2, 1), height 280ms cubic-bezier(0.2, 0.8, 0.2, 1)',
          zIndex: 2000,
        }
      : { height: heightPct + '%', flex: 'none', boxSizing: 'border-box' }
    return dssEl('div', {
      key: sid ? 'pane-' + sid : 'pane-empty-' + col + '-' + row,
      className: 'dss-pane',
      'data-flash': flashPane && flashPane.col === col && flashPane.row === row ? 'true' : undefined,
      onAnimationEnd: (event) => {
        if (event && event.animationName && String(event.animationName).includes('dss-pane-flash')) {
          if (flashClearRef.current) {
            clearTimeout(flashClearRef.current)
            flashClearRef.current = null
          }
          setFlashPane(null)
        }
      },
      'data-active': isActive ? 'true' : undefined,
      'data-focused': focused ? 'true' : undefined,
      'data-col': col,
      'data-row': row,
      style: focusStyle,
      onPointerDownCapture: (event) => {
        let clickedClose = false
        try {
          const tgt = event && event.target
          const tEl = tgt && typeof tgt.closest === 'function' ? tgt : (tgt && tgt.parentElement)
          clickedClose = !!(tEl && typeof tEl.closest === 'function' && tEl.closest('.dss-close-btn'))
        } catch {}
        if (clickedClose) return
        activateCell(col, row)
        if (!focused || !focusPane || focusPane.phase === 'closing') return
        try {
          const target = event && event.target
          const el = target && typeof target.closest === 'function' ? target : (target && target.parentElement)
          if (!el || typeof el.closest !== 'function') return
          if (!el.closest('[data-composer-seat]')) return
          if (el.closest('[data-composer-card]')) return
          if (el.closest('button, a, input, textarea, select, [role="button"], [role="link"], [contenteditable="true"], [data-composer-dock], [data-slot="conversation.input.dock"], [data-slot="conversation.composer.dock"]')) return
          exitFocus()
        } catch {}
      },
      onDoubleClick: (event) => {
        if (!event || isFocusDblClickIgnored(event.target)) return
        let target = event.target
        if (target && typeof target.closest !== 'function') target = target.parentElement
        const inHeader = !!(target && typeof target.closest === 'function' && target.closest('.dss-pane-header'))
        // 标题栏双击只用于聚焦切换，不触发浏览器默认的选字
        if (inHeader && typeof event.preventDefault === 'function') event.preventDefault()
        if (isActive && inHeader && sid && typeof enterNative === 'function') enterNative('focus', sid)
      },
    }, header, pickerNode, renameNode, haloNode, body)
  }

  const widths = columnWidths(vertical)
  const columnNodes = []
  for (let col = 0; col < columns.length; col++) {
    const column = columns[col] || { splits: [], sessions: [null] }
    const sessionsArr = Array.isArray(column.sessions) && column.sessions.length > 0
      ? column.sessions
      : [null]
    const splits = Array.isArray(column.splits) ? column.splits : []
    const heights = cellHeights(splits)
    const paneNodes = []
    for (let row = 0; row < sessionsArr.length; row++) {
      const height = typeof heights[row] === 'number' ? heights[row] : 1
      paneNodes.push(renderPane(col, row, sessionsArr[row] ?? null, height * 100))
      if (focusPane && focusPane.col === col && focusPane.row === row) {
        paneNodes.push(dssEl('div', {
          key: 'focus-placeholder-' + col + '-' + row,
          className: 'dss-pane-placeholder',
          'data-col': col,
          'data-row': row,
          'aria-hidden': 'true',
          style: { height: height * 100 + '%', flex: 'none' },
        }))
      }
    }
    const extra = []
    for (let si = 0; si < splits.length; si++) {
      extra.push(dssEl('div', {
        key: 'hline-' + col + '-' + si,
        className: 'dss-hline',
        role: 'separator',
        'aria-orientation': 'horizontal',
        'aria-label': dssLabel(t, 'splitHandle'),
        style: { top: (splits[si] * 100) + '%' },
        onPointerDown: (e) => onHorizontalLineDown(e, col, si),
      }))
    }
    if (splits.length < MAX_HORIZONTAL) {
      extra.push(dssEl('div', {
        key: 'hhandle-' + col,
        className: 'dss-hhandle',
        'aria-label': dssLabel(t, 'rowHandle'),
        title: dssLabel(t, 'rowHandle'),
        onPointerDown: (e) => onHorizontalHandleDown(e, col),
      }))
    }
    columnNodes.push(dssEl('div', {
      key: 'col-' + col,
      className: 'dss-column',
      'data-col': col,
      style: { width: ((widths[col] || 0) * 100) + '%' },
    }, paneNodes.concat(extra)))
  }

  const verticalNodes = []
  for (let i = 0; i < vertical.length; i++) {
    verticalNodes.push(dssEl('div', {
      key: 'vline-' + i,
      className: 'dss-vline',
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': dssLabel(t, 'splitHandle'),
      style: { left: (vertical[i] * 100) + '%' },
      onPointerDown: (e) => onVerticalLineDown(e, i),
    }))
  }
  if (vertical.length < MAX_VERTICAL) {
    verticalNodes.push(dssEl('div', {
      key: 'vhandle',
      className: 'dss-vhandle',
      'aria-label': dssLabel(t, 'columnHandle'),
      title: dssLabel(t, 'columnHandle'),
      onPointerDown: onVerticalHandleDown,
    }))
  }

  const toolbarChildren = [
    dssEl('button', {
      key: 'split-btn',
      type: 'button',
      className: 'dss-split-button',
      'aria-haspopup': 'menu',
      'aria-expanded': menuOpen ? 'true' : 'false',
      'aria-label': dssLabel(t, 'split'),
      title: dssLabel(t, 'split'),
      onClick: () => {
        closePicker()
        setMenuOpen(open => !open)
      },
    }, dssLabel(t, 'split')),
  ]
  const menuItems = [
      dssEl('button', {
        key: 'close-split',
        type: 'button',
        role: 'menuitem',
        className: 'dss-menu-item',
        'data-tip': dssLabel(t, 'tipCloseSplit'),
        onClick: () => {
          setMenuOpen(false)
          closePicker()
          disable()
        },
      }, dssLabel(t, 'closeSplit')),
      dssEl('button', {
        key: 'reset-layout',
        type: 'button',
        role: 'menuitem',
        className: 'dss-menu-item',
        'data-tip': dssLabel(t, 'tipResetLayout'),
        onClick: () => {
          setMenuOpen(false)
          closePicker()
          resetLayout()
        },
      }, dssLabel(t, 'resetLayout')),
      dssEl('button', {
        key: 'star-plugin',
        type: 'button',
        role: 'menuitem',
        className: 'dss-menu-item',
        'data-tip': dssLabel(t, 'tipStarPlugin'),
        onClick: () => {
          setMenuOpen(false)
          closePicker()
          openStarPage()
        },
      }, dssLabel(t, 'starPlugin')),
      dssEl('div', { key: 'menu-sep', className: 'dss-menu-sep' }),
      dssEl('label', {
        key: 'style-row',
        className: 'dss-menu-row',
        'data-tip': dssLabel(t, 'tipHeaderStyle'),
      },
      dssEl('span', { key: 'style-label', className: 'dss-menu-label' }, dssLabel(t, 'headerStyle')),
      dssEl('select', {
        key: 'style-select',
        className: 'dss-style-select',
        value: headerStyle,
        'aria-label': dssLabel(t, 'headerStyle'),
        onChange: (event) => {
          const value = event && event.target ? event.target.value : ''
          if (typeof setHeaderStyle === 'function') setHeaderStyle(value)
        },
      }, HEADER_STYLES.map(style => dssEl('option', {
        key: style,
        value: style,
      }, dssLabel(t, DSS_HEADER_STYLE_KEYS[style] || style))))),
      dssEl('div', {
        key: 'eco-row',
        className: 'dss-menu-row dss-eco-row',
        'data-tip': dssLabel(t, 'tipEcoMode'),
      },
      dssEl('span', { key: 'eco-label', className: 'dss-menu-label' }, dssLabel(t, 'ecoMode')),
      dssEl('input', {
        key: 'eco-toggle',
        type: 'checkbox',
        className: 'dss-focus-toggle',
        checked: ecoMode,
        'aria-label': dssLabel(t, 'ecoMode'),
        onChange: (event) => {
          const checked = !!(event && event.target && event.target.checked)
          if (typeof setEcoMode === 'function') setEcoMode(checked)
        },
      })),
      dssEl('div', {
        key: 'focus-alert-row',
        className: 'dss-menu-row dss-focus-alert-row',
      },
      dssEl('span', { key: 'focus-alert-label', className: 'dss-menu-label' }, dssLabel(t, 'focusAlert'))),
      dssEl('div', {
        key: 'halo-row',
        className: 'dss-menu-row dss-halo-row',
      },
      dssEl('div', { key: 'halo-static-area', className: 'dss-halo-area', 'data-tip': dssLabel(t, 'tipHaloStatic') }, [
        dssEl('span', { key: 'halo-static-label', className: 'dss-menu-label' }, dssLabel(t, 'haloStatic')),
        dssEl('input', {
          key: 'halo-slider',
          type: 'range',
          className: 'dss-height-slider dss-halo-slider',
          min: HALO_LEVEL_MIN,
          max: HALO_LEVEL_MAX,
          step: HALO_LEVEL_STEP,
          value: haloLevel,
          disabled: strongFocus,
          'aria-label': dssLabel(t, 'haloStatic'),
          onChange: (event) => {
            const value = event && event.target ? Number(event.target.value) : NaN
            if (Number.isFinite(value) && typeof setHaloLevel === 'function') setHaloLevel(value)
          },
        }),
      ]),
      dssEl('div', { key: 'halo-dynamic-area', className: 'dss-halo-area', 'data-tip': dssLabel(t, 'tipHaloDynamic') }, [
        dssEl('input', {
          key: 'dynamic-toggle',
          type: 'checkbox',
          className: 'dss-focus-toggle',
          checked: strongFocus,
          'aria-label': dssLabel(t, 'haloDynamic'),
          onChange: (event) => {
            const checked = !!(event && event.target && event.target.checked)
            if (typeof setStrongFocus === 'function') setStrongFocus(checked)
          },
        }),
        dssEl('span', { key: 'dynamic-label', className: 'dss-menu-label' }, dssLabel(t, 'haloDynamic')),
      ])),
      dssEl('label', {
        key: 'height-row',
        'data-tip': dssLabel(t, 'tipInputHeight'),
        className: 'dss-menu-row',
      },
      dssEl('span', { key: 'height-label', className: 'dss-menu-label' }, dssLabel(t, 'inputHeight')),
      dssEl('input', {
        key: 'height-slider',
        type: 'range',
        className: 'dss-height-slider',
        min: INPUT_HEIGHT_MIN,
        max: INPUT_HEIGHT_MAX,
        step: INPUT_HEIGHT_STEP,
        value: inputHeight,
        'aria-label': dssLabel(t, 'inputHeight'),
        onChange: (event) => {
          const value = event && event.target ? Number(event.target.value) : NaN
          if (Number.isFinite(value) && typeof setInputHeight === 'function') setInputHeight(value)
        },
      }),
      dssEl('span', { key: 'height-value', className: 'dss-menu-value' }, inputHeight + 'px')),
  ]
  const menuHead = dssEl('div', { key: 'menu-head', className: 'dss-menu-head' }, [
    dssEl('span', { key: 'menu-title', className: 'dss-menu-title' }, menuHelpOpen ? dssLabel(t, 'menuHelp') : dssLabel(t, 'splitMenu')),
    dssEl('button', {
      key: 'menu-help-btn',
      type: 'button',
      className: 'dss-menu-help-btn',
      'aria-label': dssLabel(t, menuHelpOpen ? 'menuHelpClose' : 'menuHelp'),
      title: dssLabel(t, 'menuHelp'),
      'data-tip': dssLabel(t, 'tipMenuHelp'),
      onClick: () => setMenuHelpOpen(open => !open),
    }, menuHelpOpen ? '×' : '?'),
  ])
  const menuHelpList = MENU_HELP_FEATURES.map(([nameKey, tipKey]) => dssEl('div', {
    key: 'help-' + nameKey,
    className: 'dss-menu-help-row',
  }, [
    dssEl('span', { key: 'hn', className: 'dss-menu-help-name' }, dssLabel(t, nameKey)),
    dssEl('span', { key: 'hd', className: 'dss-menu-help-desc' }, dssLabel(t, tipKey)),
  ]))
  if (menuOpen) {
    toolbarChildren.push(dssEl('div', {
      key: 'split-menu',
      className: 'dss-menu',
      role: 'menu',
      'aria-label': dssLabel(t, 'splitMenu'),
    }, [menuHead, ...(menuHelpOpen ? menuHelpList : menuItems)]))
  }
  const toolbar = dssEl('div', { className: 'dss-toolbar', ref: (node) => { toolbarRef.current = node } }, toolbarChildren)
  const space = dssEl('div', { ref: spaceRef, className: 'dss-space' }, columnNodes.concat(verticalNodes))
  const backdrop = focusPane && focusPane.phase !== 'closing'
    ? dssEl('div', {
        key: 'focus-backdrop',
        className: 'dss-focus-backdrop',
        'data-focus-backdrop': 'true',
        'aria-hidden': 'true',
        onClick: requestExitFocus,
      })
    : null
  const starGuideCard = !starGuideOff
    ? dssEl('div', {
        key: 'star-guide',
        className: 'dss-star-guide',
        role: 'region',
        'aria-label': dssLabel(t, 'starGuideTitle'),
      }, [
        dssEl('div', { key: 'sg-title', className: 'dss-star-guide-title' }, dssLabel(t, 'starGuideTitle')),
        dssEl('div', { key: 'sg-body' }, dssLabel(t, 'starGuideBody')),
        dssEl('div', { key: 'sg-actions', className: 'dss-star-guide-actions' }, [
          dssEl('button', {
            key: 'sg-close',
            type: 'button',
            className: 'dss-star-guide-close',
            onClick: () => {
              if (typeof dismissStarGuide === 'function') dismissStarGuide()
            },
          }, dssLabel(t, 'starGuideClose')),
          dssEl('button', {
            key: 'sg-go',
            type: 'button',
            className: 'dss-star-guide-go',
            onClick: () => {
              if (typeof dismissStarGuide === 'function') dismissStarGuide()
              openStarPage()
            },
          }, dssLabel(t, 'starGuideGo')),
        ]),
      ])
    : null
  const noticeBanner = noticeState
    ? dssEl('div', {
        key: 'notice',
        className: 'dss-notice',
        role: 'alert',
      }, [
        dssEl('span', { key: 'notice-text', className: 'dss-notice-text' }, String(noticeState)),
        dssEl('button', {
          key: 'notice-close',
          type: 'button',
          className: 'dss-notice-close',
          'aria-label': dssLabel(t, 'dismissNotice'),
          onClick: () => {
            if (typeof dismissNotice === 'function') dismissNotice()
          },
        }, '×'),
      ])
    : null

  return dssEl('div', {
    ref: rootRef,
    className: 'dss-root',
    'data-focus-pane': focusPane ? 'true' : undefined,
    'data-focus-float': focusPane && (focusPane.phase === 'to' || focusPane.phase === 'steady') ? 'true' : undefined,
    'data-dragging': dragging ? 'true' : undefined,
    'data-header-style': headerStyle,
    'data-single-pane': singlePane ? 'true' : undefined,
    'data-focus-alert': strongFocus ? 'true' : 'false',
    'aria-label': dssLabel(t, 'title'),
    style: {
      userSelect: dragging ? 'none' : undefined,
      '--dss-composer-h': inputHeight + 'px',
      '--dss-halo-level': (haloLevel / 100) + '',
    },
  }, backdrop, toolbar, space, starGuideCard, noticeBanner)
}

export function SessionSplitRootSafe(props) {
  return dssEl(ErrorBoundary, props, dssEl(SessionSplitRoot, props))
}
