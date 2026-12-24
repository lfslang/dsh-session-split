# 分屏插件资源回收与运行效率审计报告（2026-12-24）

审计范围：`src/ui.mjs`、`src/controller.mjs`、`src/client.mjs`、`src/picker.mjs`、`src/core.mjs` 的资源创建/回收配对、数据结构增长、高频测量开销；`npm test` 283→287；headless Chrome 冒烟验证。

## 已修复
1. **历史栈无界（中）**：`picker.paneHistoryMove` 在前进/后退时 push 当前会话，但未像 `paneHistoryNext` 那样封顶 → 长期来回导航 back/forward 数组无限增长。修复：两侧 `trimTail` 到 `PANE_HISTORY_LIMIT`（12），补单测。
2. **标题折叠测量强制同步布局且频率过高（中）**：`syncTitleCollapse` 逐窗格 `removeAttribute → 读 scrollWidth/clientWidth → setAttribute` 交替（最多 36 次强制布局/次），并被 `measure()`（ResizeObserver/window resize/composer probe）、工具栏宽度、`columns/byId/status/workspaceItems` layout effect 同步触发。修复：
   - 批量两阶段：先全部移除属性 → 统一读 overflow → 统一写（状态胶囊让位/直接折叠）→ 对让位者再统一测一次；读写不再逐格交替；
   - **rAF 合并调度**（`titleSyncRafRef` + `scheduleTitleCollapse`）：一帧最多测量一次；measure/toolbar/layout effect 全部走合并入口；effect 重跑/卸载取消待执行 rAF。
3. **列宽 compact/narrow 逐列读→写交替（低中）**：改为先批量读取所有列宽，再统一写属性，减少强制布局次数。
4. **controller tabs 恢复重试无限（中）**：`scheduleRestoreRetry` 在 tabs 长期不可用且 `tabsSaved` 时每 2s 无限轮询；tabs 重试三个定时器（50/500/2000ms）也不随 disable 清理。修复：`RESTORE_RETRY_MAX=15`（约 30s 停止），成功/enable/disable/start 重置计数；`tabsRetryTimers` 集中管理，`clearTabsRetry()` 在 disable/dispose/schedule 前清理。补两枚单测。
5. **flash 兜底定时器未在动画结束清理（低）**：`onAnimationEnd` 未清 2600ms 兜底 timer，之后产生无意义 setState；已清理。

## 审计确认无需改动（已有正确回收）
- controller：`refs` release 时 `delete` + `release()`、`unsubs`、`timers`、`noticeTimer`、`watchTimer`、`restoreTimer`（dispose 清）、`persistTimer`（flush 清）、`ready.catch` ref 身份守卫与 disposed 守卫、dispose 后动作守卫；
- client：样式引用计数（节点属性 + released 幂等）、`pagehide/beforeunload` 移除、slot disposer、安装失败 `controller.dispose()`；
- ui：ResizeObserver/MutationObserver 均 disconnect；`observedBody/observedComposer` 切换前 unobserve 旧节点；window/root 监听器成对移除；拖拽 pointer capture 与 preview rAF 清理；focus 动画 rAF/timer 清理；body `dss-focus-active` 清理；历史/pane key 随布局迁移并删除孤儿；focus/picker/wsPicker/renameTarget 失效清理；picker 触发元素记录；composer 同步重试 150 次上限；`paneHistoryNext` 原本已封顶。

## 验证
- `npm test` **287/287**（新增 4 项：历史栈封顶、tabs 重试上限、disable 清理、资源回收静态断言）。
- headless Chrome 冒烟（一次性、已清干净）：长标题+resize → rAF 后 `data-collapsed=true`；恢复短标题 → 折叠解除；console 零错误。
- 清理确认：MBP19 真实 Chrome 进程 0、无 933x 监听、无 /tmp/chrome-* 临时目录；load 1m 1.33（此前测试残留 10 → 已恢复）。
- 构建 md5 `a12f77c35bdf880eee4c8601e91f7628`；MBP19/16/17 已同步（服务端资源 247490 字节，含 `titleSyncRafRef`/`trimTail`）；MBP15 SSH 超时（跨网/离线）未同步，待上线补。
- 未发布新版本（版本仍 0.5.0，未 npm publish / GitHub Release）；本地 commit `dc0f988`；CHANGELOG 未发布累计已记录。

## 仍可优化的空间（未改，供后续）
1. 竖线/横线压缩动画每帧 `setState` 会重渲染整个分屏树（36 格时开销偏大）→ 可改为 CSS 变量/transform 局部动画或只重渲染受影响列。
2. `statusMap`/`byIdState` 流式更新频繁时整树重渲染 → 可对 pane 做 memo 或按会话 selector。
3. `syncTitleCollapse` 仍遍历所有标题（已 rAF 合并/批量读写），可进一步只在相关列/标题/状态变化时触发。
4. 空窗格 composer 同步重试 150×200ms（已封顶）可改为事件驱动。
5. 2026-12-24 环境事故教训：测试浏览器必须整进程组清理并验证“进程 0 + 端口 0 + 临时目录 0”。

## 今后纪律（已写入 Skill v1.2.2）
- 任何定时器/rAF/监听器/观察者/pointer capture/body class/样式节点：创建与清理成对；覆盖 unmount、dispose、effect 重跑、失败路径；dispose 后异步回调先校验 `disposed` 与 ref 身份再动状态/提示。
- 布局测量禁止逐格读写交替；批量读→批量写；高频重测 rAF 合并并取消待执行帧。
- 数据结构与重试有界：历史栈封顶、重试次数上限、布局变化清理孤儿键/阻塞集合。
