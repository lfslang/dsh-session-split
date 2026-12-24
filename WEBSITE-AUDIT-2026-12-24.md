# 舰队网站图片加载审计与修复报告（2026-12-24）

## 一、Safari 12 条到 183.157.196.36:8444 连接的原因（MBP16 16:01–16:12 实测）
- `lsof` 显示 Safari Networking（5351）有 12 条 ESTABLISHED 连接，全部 `183.157.196.36:8444`。该 IP:8444 是 **koken.icu 统一认证/站点入口**（MBP19 上的 authgw Caddy + Authelia；`dshsplit.koken.icu`、`auth.koken.icu` 等均解析到此 IP:8444）。lsof 只显示 IP:端口，不显示 Host 名，所以这 12 条是 Safari 里多个 **官网/文档标签 + 认证页** 的混合连接。
- 连接数偏多的直接技术原因：`/home/liufs/authgw/caddy/Caddyfile` 全局设置了 `servers { protocols h1 }`——**2026-12-22 为修复 Safari 在 HTTP/2 多路复用流上的偶发卡死（SSE 停推 / fetch Load failed）主动强制 HTTP/1.1**（备份 `Caddyfile.bak-pre-h1-20261222`）。HTTP/1.1 下 Safari 对同一域名最多开 ~6 条并发连接；一个官网文档页要加载 17–21 张 2K 标注图，两个官网标签（或标签+认证页）就会达到 12 条。
- **与分屏插件运行时无关**：分屏插件客户端没有任何请求官网的代码；DSH 服务（3080）当前只有 3 条 ingress 内部连接，没有 Safari 连接。高耗 WebContent 6097/5635/5600（107%/38.7%/25.3% CPU，1.03/1.08/0.74GB RSS）对应的是 Safari 打开的 **官网文档页**（每页 16–21 张 2080px PNG，原先无懒加载，全量解码/重绘；采样主线程为 CA 图层绘制，无 JS 热点）。Safari 自动恢复（15:54 savedState 重建）把这些标签重新加载，所以“杀 WebContent 会再冒出”——杀渲染进程只会让 Safari 重建并重载该页面。

## 二、舰队网站审计（koken.icu 反代站点 + 相关主站目录）
| 站点/目录 | 类型 | 图片审计 | 结论/处理 |
|---|---|---|---|
| dshsplit.koken.icu（`/home/liufs/Shared/common/dsh-split-site`，源 `site/`） | 静态官网/文档 | 32 张 2080px 标注图（~200–290KB/张）；首页 20 正文图+1 logo、指南 16 正文图+1 logo；**原无 lazy** | **已修**：正文图 `loading="lazy" decoding="async"`；补 `width/height`（防重排）；`design.html` 内嵌 16 张 base64 JPEG（原 HTML 1927KB/内嵌 1430KB）→ 提取为 `design-art/` 16 个独立 JPG，HTML 21KB、图懒加载；同步站点。lazy 后首屏只解码可视 2–3 张（旧页面需刷新/重开） |
| bw2gateway.koken.icu（`/home/liufs/bw2gateway-site`） | 静态网关展示（27 html） | 1 张大图 `assets/gateway-runtime.png` 2250×2822（387KB，解码 ~25MB），无 lazy；其余无图 | **已修**：加 `loading="lazy" decoding="async" width height` |
| strata.koken.icu / status.koken.icu（`/home/liufs/strata-store`，store.py :8898） | 自维护监控平台 | status/index、host 页图片已有 lazy；`web/qwen4.html` 4 张 1650–2496px 大图（~43MB 解码）无 lazy | **已修**：qwen4 4 图加 lazy/decoding/width/height；其它页无问题 |
| auth.koken.icu（`/home/liufs/authgw/portal`） | 认证门户（3 html） | 0 图 | 无风险 |
| blucat.koken.icu（`/home/liufs/blucat-site`） | 静态（5 html） | 0 大图 | 无风险 |
| bili.koken.icu（macmini `/home/liufs/bili-site`） | 资料库站（29 html） | HTML 无 `<img>`（0 内嵌图；仅 3 个 png 资源） | 未发现同类问题；如后续改为 JS 动态外链图片再评估 |
| fde8877.koken.icu（`/home/liufs/Shared/common/FDE/web`） | FDE 交付系统静态站（93 html） | 21 个小 img（无大图，无 2K 图；无 lazy 影响小）；无 base64 大图 | **按交付系统独立边界未改**（审计记录） |
| fde1214.koken.icu（FDE-DeepSeek1214-site） | FDE 站（24 html） | 0 本地大图；data URI 均为小图标（非大图） | **按边界未改** |
| fde-app / fde1214-app | FDE 应用 | 抽查 shelving 1 小 img；无大图 | **按边界未改** |
| deeptutor / kb / cyberstrikeai / netdata / gw / gwapi / files / deeptutor-full | 第三方或运维应用（反代） | 首页无多图/大图（netdata 用 canvas） | 非本次触发源，未改；建议后续单独评估 |
| dsh15/16/17/19.koken.icu | DSH 中心（前端+分屏插件） | 插件自身无图片资源（仅 icon.svg） | 不适用；本次连接不来自 DSH 页面 |

## 三、本次改动与验证
- 仓库 `tools/build-site.py`：正文图片统一 `loading="lazy" decoding="async"` + `width/height`（按本地图片实际尺寸）；生成时复制 `design.html` 与 `docs/design-art/`。
- 新增仓库 `design.html`（提取后 21KB）+ `docs/design-art/design-01..16.jpg`（原内嵌图提取）；站点 `design-art/` 同步（`design.html` 内 0 个 data URI）。
- 站点文件：`/home/liufs/Shared/common/dsh-split-site`（已 rsync 同步）；`/home/liufs/bw2gateway-site/index.html`、`/home/liufs/strata-store/web/qwen4.html`（原地修复，备份在 `/home/liufs/backup-web-image-20261224/`）。
- 验证：`npm test` 283/283；站内 `site/index.html` 20 张正文图 lazy（其中 18 张本地 2K 图均补 width/height，2 张外链图）、`site/guide/index.html` 16 lazy + 16 width；`design.html` 16 lazy、0 data URI（21KB）；`design-art` 16 文件；`site/` ↔ `dsh-split-site/` 一致。`grep -c` 按行计数会少于 `grep -o | wc -l` 的次数计数（首页 18 行/20 次）。
- 未改 Caddy `protocols h1`：这是 12-22 为修 Safari h2 流卡死保留的；连接数偏多不等于故障，且 lazy 后初始并发请求已下降。

## 四、彻底解决与后续
1. 已解决“静态大图无懒加载/内嵌 base64 大图”类问题（官网、网关展示、监控平台 qwen4）。
2. 已打开旧官网标签的 Safari：刷新一次即用新 HTML（lazy 生效）；不必关 Safari/输入法/WPS。
3. 可选进一步（需确认视觉变化）：dshsplit 首页/指南 16–20 张 2K 图在 Retina 下仍按 2 倍分辨率解码；若需极限降内存，可改为首页缩略图网格（点开看原图）/图集分页（单页峰值可从 ~146MB 降到 ~15MB）。当前 lazy 已使首屏只解码 2–3 张。
4. FDE 交付系统（fde8877/fde1214/fde-app）按边界未改；第三方应用（deeptutor/kb 等）不在本次范围；bili 站 HTML 无内嵌图。
