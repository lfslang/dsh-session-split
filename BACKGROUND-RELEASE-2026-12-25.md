# 后台标签页释放（hidden ≥60s）实现与验证报告（2026-12-25，未发布）

## 需求（用户拍板）
- 页面 hidden 持续 ≥60s：只释放**非激活且非 running/pending** 的窗格会话（历史/事件）；激活窗格与 running/pending 会话保留。
- 先不发布；确认可用后再发下一版；内存提示不做。
- 每日最多一版：2026-12-25 已发布 v0.5.1（累计改进），本功能按规则留到下一发版窗口发布。

## 实现
- UI（`src/ui.mjs`）：
  - 常量 `BACKGROUND_RELEASE_MS = 60000`；纯函数 `backgroundKeepList(columns, activeCol, activeRow, statusMap)` 计算保留格（激活格 + `status.running === true || status.pendingInteraction === true` 的格，key=`col:row`）。
  - `visibilitychange` 监听（effect 依赖 `[]`，action 经 ref 取最新）：`hidden` 时启动 60s 计时器；计时到且仍 hidden → `backgroundReleased = true`（`backgroundReleasedRef` 防重入）；`visible` 时取消计时器，若已释放则先 `clearBackgroundKeep()` 再 `setBackgroundReleased(false)`；挂载时若已 hidden 也启动计时；卸载清理监听与计时器。
  - 渲染：`hidePaneContent = 聚焦稳态条件 || (backgroundReleased && !isActive && !(pending || running))`；非保留窗格渲染 `dss-content-suspended` 占位，不渲染 SessionProvider/ChatView。
  - passive effect（`backgroundReleased` 为真时）在内容卸载 commit 之后调用 `setBackgroundKeep(keep)`；当 statusMap/columns/active 变化时重算 keep（运行→完成 的非激活会话会被释放；变为 running/pending 的会被重新 retain 并渲染）。
  - 卸载清理 `clearBackgroundKeep()`、`backgroundReleasedRef = false`。
- Controller（`src/controller.mjs`）：
  - `let backgroundKeep = null`（null=未启用；Set<key>）。
  - `syncOnce` refs 过滤：`focus ? 聚焦格 : backgroundKeep ? 只保留 keep 中格 : 全部格`。
  - actions：`setBackgroundKeep(keys)`（忽略非法键、集合等价则 no-op）、`clearBackgroundKeep()`；`disable()` 清空；导出 actions。
- 与聚焦优先级：聚焦 > 后台 keep > 全部；聚焦激活时行为不变（仍只保留聚焦格）；聚焦退出后若仍处后台 keep，则回到 keep 集合（正常情况下已回前台，backgroundKeep 已清）。

## 验证
- 单元/静态测试：**295/295**（新增 controller 2 项、client 静态 1 项、原有 292）：keep 集合保留/release、keep 变化重算、空 keep、非法键忽略、聚焦优先、disable 复位；静态断言 60s 阈值/visibilitychange/隐藏条件/keep 逻辑/清理。
- 浏览器（MBP19 headless，3 个真实会话、3 列；一次性并已清干净）：
  - 初始：3 窗格均有会话内容，suspended=0；
  - 隐藏 +5s：suspended=0（未满 60s 不释放）；
  - 隐藏 +63s：激活格仍渲染（conv=1），两个非激活空闲窗格内容卸载（suspended=2，conv=2 消失），标题栏保留；
  - 切回 visible +4s：3 窗格内容全部恢复（suspended=0，convAll=3）；
  - console 零错误；清理后真实 Chrome 进程 0、无 93xx 端口、无 /tmp/chrome-*。
  - 说明：本次 3 个会话状态均为空闲（status=null），所以浏览器实测覆盖了“非激活空闲释放 + 激活保留 + 回前台恢复”，**running/pending 保留**由 `backgroundKeepList` 逻辑与 controller keep 测试/静态断言覆盖；未在真实运行中/待确认会话上做 60s 实测（可在 DSH15 上用正在运行的会话观察）。
- 注意：Safari 后台定时器会被节流，释放时刻可能晚于 60s；回前台需重新 retain 并打开被释放会话的历史（短暂加载/滚动位置可能重置）；不释放 running/pending 是为了避免后台错过提醒，内存降幅会小于全释放。

## 状态
- 版本仍 0.5.1（未 npm publish / GitHub Release）；本地 commit `31897f1`；测试 295。
- **2026-12-25 11:10 用户明确要求四台在线中心化 DSH 服务都更新开发版**：MBP15/16/17/19 四台已同步（`package.json` 版本仍 0.5.1，`lib/client.js` md5 `1aea62902fee31774d28b14531acb100`；服务端资源 262463 字节、含 `BACKGROUND_RELEASE_MS`；rev：MBP15 `96c1aa7099a7`、MBP16 `6b780d1b3ec9`、MBP17 `5d2f8366da5b`、MBP19 `c05059f2d09f`；MBP16 同时更新 `~/.dsh/profiles/web/node_modules/dsh-session-split`）。文件直读，无需重启 `dsh-web`，各端刷新/新开标签即加载；npm/GitHub 仍停留在已发布 0.5.1（md5 `986489f33f0c873a5f079955069d4c65`）。
- 下一发版窗口（2026-12-26 或用户指定）确认可用后发布下一版（聚焦内存管理）；届时更新 CHANGELOG/VERSION_LOG/README/GUIDE/site/共享资料包/四中心与 skill。
