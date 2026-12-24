# dsh-session-split 全量审计与修复报告（2026-12-24）

审计基线：本地 HEAD `76c27ec`（未发布累计改动：6×6=36 格布局、关闭窗格、铅笔移到标题后/超长隐藏、状态胶囊让位、横线顶部弹性压缩等）；已发布版本 0.5.0。
方法：3 个独立子代理并行只读审计（核心/几何、控制器/客户端入口、UI 模块）+ 主代理逐条复核、补测试、修复、headless Chrome 浏览器验证。修复只累计到本地，未发布新版本。

## 测试与验证
- `npm test`：272 → **283 passed / 0 failed**（新增 11 项审计回归测试；修复过程中同步更新了受影响的旧断言）。
- headless Chrome（MBP19 本地 3081）实测：
  - 聚焦右窗格 → 点关闭按钮 → 窗格删除、`data-focused`/`body.dss-focus-active` 清除、无遗留 backdrop；
  - 无位移点击已有横线 → 不再被判定为“拖到边缘”而误删（splits 保持 `[0.5]`）；
  - 新增横线拖到列高 5% → 预览线被夹到可行下限 12.07%，松手后 splits `[0.1207, 0.5603]` 与预览一致。
  - 控制台零异常。

## 已修复（按严重度）
### 高
1. `core.mergeSplits`（removeVertical 合并）回填分割线可能超出 `[MIN_FRACTION, 1-MIN_FRACTION]` 或非严格递增，持久化后 `parseState` 整份状态回退 `defaultState`（丢全部布局/会话）。修复：合并结果最终校验，不满足则回退均分 `evenBoundaries(rows)`；补回归测试。
### 中
2. `core` 写入口（`addVertical/moveVertical/setVertical/moveHorizontal`）未拒绝越界 fraction，可产生重载后漂移/丢状态的非法状态。修复：统一 `[MIN_FRACTION, 1-MIN_FRACTION]` 门禁；补测试。
3. `geometry` 可行区间/校验未受 `MIN_FRACTION` 约束（大高度下 `canAddHorizontal` 通过而 `core.addHorizontal` 静默拒绝，动画回弹）；`canAddHorizontal` 对字符串 fraction 隐式转数字。修复：`canAddCompressed`/`compressedAddRange` 加 `minFraction`（0.02）并收窄区间；`canAddHorizontal` 显式类型校验；补测试。
4. 分割线位于边缘/邻线 24px 内时，无位移点击即触发 `remove`（窄窗口误删列/行）。修复：`beginDrag` 记录移动状态（>3px 才算拖动），未移动的 pointerup 不提交；浏览器已验证。
5. 拖动预览未按可行区间夹紧（松手跳变）。修复：`beginDrag` 支持 `normalizeFraction`，新增横/竖线拖动预览与提交同一夹紧区间；浏览器已验证。
6. 控制器：停用期间宿主切主会话，重新启用后该会话不进分屏（`syncOnce` 在 disabled 时更新 `lastMainId` + `enable()` 未 `openSession`）。修复：disabled 不更新 `lastMainId`；`enable()` 显式 `openSession(uiMainId())`；补测试。
7. 控制器：tabs 未加载时 `disable()/dispose()` 无条件清 `tabsSaved`，多标签偏好丢失。修复：`restoreTabsIfNeeded` 仅快照可用时清标志并返回成功；未恢复时保留 `tabsSaved` 并定时重试（`scheduleRestoreRetry`，2s，dispose 清理）；`start()` 在停用态也尝试恢复；补测试。
8. 控制器：closeCell/removeVertical 的信息提示覆盖 `openSession`/同步阶段错误。修复：错误优先（openError 或本次 sync 新错误），不再被提示覆盖；补测试。
9. 控制器：`createSessionInWorkspace` await 后按旧坐标写入，布局变化时静默丢失/覆盖。修复：await 后校验目标列对象身份，失效则优先放空格、否则当前激活格并提示；补测试。
10. 控制器：相同文案 notice 不再重置 8s TTL。修复：新增 `setNotice` + notice 序号参与 commit 变更判定；补测试。
11. 控制器：`resetLayout` 未同步宿主主会话。修复：reset 后调用 `syncHostMainToVisibleSession` 并处理错误；补测试。
12. 控制器：`ref.ready` 迟到 rejection 未校验 ref 是否仍被持有。修复：`refs.get(id) !== ref` 时报错忽略（未加自动化回归测试）。
13. client：effect 安装中途抛错未 `dispose()` 已建 controller；样式引用计数在重复 cleanup / HMR 跨模块实例下可能误删节点。修复：catch 中 `controller?.dispose?.()`；引用计数改存节点属性 `__dshSessionSplitStyleRefs` + `released` 幂等守卫；补静态断言。
14. UI：关闭聚焦窗格后 `focusPane` 索引复用导致另一窗格“意外聚焦”，且弹层状态过期。修复：进入聚焦记录 `colObj`，columns 变化时列对象身份不一致即退出聚焦；失效格的 picker/wsPicker/renameTarget 自动关闭；浏览器已验证。
15. UI：点关闭按钮前 `onPointerDownCapture` 先激活该格，劫持当前 active。修复：捕获阶段识别 `.dss-close-btn` 并跳过激活；关闭时清理弹层状态。
16. UI：历史栈按 `col:row` 索引，新增/删行删列后错位；blocked 集合不随布局清理。修复：按会话身份迁移历史键，删除孤儿键，布局变化无条件清 blocked。
17. UI：选择器排序 `<select>` 键盘事件被外层劫持误选会话；重命名弹层在“取消”按钮按 Enter 误提交。修复：按 target tag 放行 `<select>/<option>`；Enter 仅在 input/textarea 生效。
18. UI：reduced-motion 下历史红框永不清除；flash 增加 2600ms 兜底清除与卸载清理。
19. UI：极窄列 compact/narrow 压制聚焦中的全屏窗格；聚焦列豁免。
20. UI：标题隐藏后 `data-status-compact` 不回退（状态文字被永久压掉）；修复：标题 collapsed 后移除该属性恢复胶囊文字。
21. UI：标题重测依赖缺 `workspaceItems`（空白会话标题来自工作区）；已补依赖。
22. UI：空窗格 composer 同步重试无限 200ms 轮询；加 150 次上限（约 30s）。
23. UI：空窗格 V 提示按钮打开选择器未记录触发元素（焦点归还过期）；`togglePicker` 支持 trigger 参数并传入。
24. picker：`byId[id]` 缺 own-property 校验（原型键生成假选项）；`filterPickerOptions/filterWorkspaceOptions` 搜索未实现重音不敏感（技能 §7.5 承诺）。修复：hasOwnProperty + NFD 去重音折叠；补测试。
25. geometry：`verticalMinMax` 越界 index、`boundaries/columnWidths` 非数组、`verticalDropAction` edgePx 非法参数守卫；补测试。
26. 测试：修正锁死缺陷依赖的断言（deps 精确匹配、恒真断言）、测试名与实现不符（顶部新行）、IME 断言兼容下拉框守卫。

## 未修复 / 遗留（建议后续）
- UI compact 阈值 160/220 未按内容实测调整：160–167px 且有状态胶囊+全部按钮时可能裁按钮（估算需实测确认）；调整会影响文档口径，暂列待确认。
- `syncTitleCollapse` 在每帧测量时逐窗格读写属性 + 强制同步布局（36 格性能隐患）；建议后续 rAF 节流/按变化触发。
- 行为级自动化测试缺口：focus 失效、历史迁移、关闭不激活、picker 键盘隔离等目前主要靠静态断言 + 浏览器验证；可把状态机抽为纯函数补单测。
- K7（ref.ready 迟到失败）无自动化回归测试；HMR 样式计数跨实例场景未实测（逻辑已改）。
- 未发布：当前累计改动含本报告全部修复；发布仍待用户明确指令（每日最多一版，今天 12-24 尚未发版）。
