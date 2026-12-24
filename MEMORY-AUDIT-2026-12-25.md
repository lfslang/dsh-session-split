# 分屏插件与渲染进程内存占用分析及优化报告（2026-12-25）

## 结论
- **本次 Safari 标签页内存重载的根因不在分屏插件自身**：DSH 前端把每个打开的会话的全部事件/chunk 驻留在浏览器内存（历史全量下发、不主动丢弃），直到该会话的最后一个 `sessions.retain` 引用释放才 teardown（DSH 源码 `dsh-api-session-controller/.../contract/sessions.ts` SessionReference 注释 "Release once; the final reference starts local scope and history teardown."；`sessions/service.ts` retireScope → `manager.drop` → `session.dispose()` → `clearOlderHistory()` + `events.dispose()`）。DSH15 的 11 条超标会话（最大 11.8MB/83.5 万事件）+ 4 条活跃会话（2–5.1MB）是宿主侧历史体积问题；插件无法修改宿主源码（硬边界）。
- **分屏插件与它有真实关联（放大器）**：分屏同时打开 N 个会话时，插件为每个非空窗格 `sessions.retain` 并渲染 `SessionProvider`/ChatView；每个被 retain 的会话会打开该会话历史（resident Session），所以一个分屏标签页会同时驻留 N 个会话历史（尤其重会话叠加时更易达到 Safari 单标签内存上限）。插件此前无泄漏/无 bug（空窗格不 retain、去重、关闭/移除/禁用 release、历史上限/资源回收已做），但 **聚焦模式此前仍保留并渲染全部窗格**，未利用“只看一个会话”来释放其余会话内存。
- 插件自身内存占用（refs/历史/标题/动画/定时器等）经前几轮审计与优化已受控（有界、rAF 合并、清理配对）；本次改动针对“分屏放大宿主会话内存”的路径。

## 已做的优化（本轮）
- **聚焦模式只保留聚焦会话（释放其余会话）**：
  1. UI：聚焦 `to/steady` 稳态后，非聚焦窗格不再渲染会话内容（显示轻量 `dss-content-suspended` 占位）；聚焦动画 `from` 与退出 `closing` 期间仍正常渲染，避免动画背景闪变。
  2. UI 在内容卸载提交之后（passive effect）调用 controller `setFocusedCell(col,row)`；退出聚焦、聚焦格失效、disable/unmount 时调用 `clearFocusedCell()`。
  3. controller 新增 `focusedCell`：`syncOnce` 的 refs 目标只保留聚焦格会话，其余窗格会话 `release()`；最后引用释放触发 DSH `retireScope`/`manager.drop`/`Session.dispose()`（历史/事件缓冲 teardown）。聚焦空窗格时释放全部 split 引用；非聚焦状态保持原行为（全格 retain）。退出聚焦 `clearFocusedCell` 重新 retain 全部窗格会话并恢复渲染（可能短暂加载/滚动位置重置）。聚焦状态不持久化；disable 清除。
  4. 时序安全：先由 React commit 卸载非聚焦内容，再在 passive effect 中释放引用，避免已释放 ref 被旧组件渲染访问；退出先 `clearFocusedCell`（重新 retain）再开始退出动画。
- 既有相关优化确认：`MemoPaneConversation` 为会话内容子树 memo 边界 + DSH `renderSlot` 按 entry 身份稳定（`scoped-slots.tsx` WeakMap）→ 根组件重渲染不会反复重渲染 ChatView；空窗格不 retain、同会话去重、历史仅存 id、关闭/禁用 release。

## 验证
- `npm test` **292/292**（新增 controller 3 项：聚焦释放/切换/空窗格/disable；client 1 项静态守卫）。
- headless Chrome（MBP19，2 个真实会话，一次性并已清干净）：
  - 初始 `.dss-pane-body [data-conversation-content]` = 2，suspended = 0；
  - 聚焦 col0 → convInPanes **1**、suspended **1**、focused 1；退出 → conv **2**、suspended 0；
  - 聚焦 col1 → conv **1**、suspended **1**；退出 → conv **2**、suspended 0；
  - console 零错误；残留 Chrome 0、无调试端口、无 `/tmp/chrome-*`。
- 说明：真实 14MB/83.5 万事件会话无法在合成测试中复现；DSH 源码证明最后引用释放会 `Session.dispose()` 清历史/事件，真实内存回落为异步 GC；建议在 DSH15 上实测聚焦前后 WebContent 内存。

## 仍未解决/建议
- **非聚焦状态的多窗格分屏**仍会同时 retain + 渲染所有打开的会话（分屏功能本身要求同时显示）；DSH15 同时打开多个超标会话（14MB 级）仍可能触达 Safari 单标签内存上限。**根因在 DSH 前端事件无界驻留/历史全量加载**，需 DSH 宿主侧修复（事件/历史缓存上限、分页/按需加载、虚拟滚动）；插件无法在硬边界内改宿主源码。
- 操作建议：查看 DSH15 的超标会话（尤其 11.8MB/83.5 万事件那条）时，避免在一个分屏标签页同时打开多个重会话；需要看单个重会话时进入**聚焦模式**（现在只保留聚焦会话内存）；不用的窗格及时关闭/禁用分屏可释放引用；长期建议清理/归档超大历史会话。
- 可选后续（需产品确认）：页面后台（`document.hidden`）时卸载/释放、非聚焦窗格折叠为占位（改变分屏语义）、DSH 前端修复配合插件显示内存提示。

## 部署与状态
- 未发布新版本（版本仍 0.5.0，未 npm publish / GitHub Release）；本地 commit 见 git log；CHANGELOG 未发布累计已记录。
- 四中心（MBP19/16/17/15，可达时）同步本轮版本；报告副本 `/home/liufs/Shared/common/内存审计报告-2026-12-25.md`。
