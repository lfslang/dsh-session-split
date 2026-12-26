#!/usr/bin/env python3
"""Build VERSION_LOG.md from CHANGELOG.md (full per-version history + curated phases)."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CUR = '0.5.2'

PHASES = [
    ('0.1.0 – 0.1.2', '首版与基础可用性', [
        '0.1.0 首版：最多 3 列 × 2 行（6 格）动态分割、每格反色标题栏与宿主会话正文、共用宿主原生输入框、takeover 全量高度与下半区停靠顶部、窄屏默认关闭、localStorage 布局记忆、多标签自动互斥。',
        '0.1.1–0.1.2：会话选择器改为标题栏右侧按钮（含搜索、当前 ✓、清空），修复 takeover 切换弹跳；新增全局输入框高度（96–420px）并持久化，取消按激活格动态测高。',
    ]),
    ('0.2.0 – 0.2.3', '标题样式、审计与稳定性', [
        '0.2.0：新增 5 种标题样式（左侧色条 / 底线标签 / 卡片标题条 / 胶囊标题 / 状态点极简）并持久化。',
        '0.2.1–0.2.3：完整代码审计后的稳定性、性能与构建修复（List 加载防误清、NaN 守卫、可测 transform 模块、pane key 稳定、pointerId 防重复、ErrorBoundary、多标签持续互斥、持久化节流）；会话选择器无障碍与键盘导航；修复列重挂载、IME 组合、输入高度夹紧、拖拽 rAF 合并；测试规模到 140。',
    ]),
    ('0.3.0 – 0.3.10', '选择器、状态视觉与标题栏 3D', [
        '0.3.0–0.3.3：选择器按钮移到标题左侧；修复 retain/release 重入导致的会话显示延迟；状态改为整条标题栏纯色 + 闪烁，去掉整格状态描边环，胶囊纯色实底。',
        '0.3.4–0.3.10：状态色/胶囊完善；5 种标题样式的卡片标题条细线迭代；标题栏 3D 高光/投影；修复选择器按钮与分屏按钮占位冲突；窗格 React.memo 降重渲。',
    ]),
    ('0.3.11 – 0.3.23', '3D 视觉实验与输入区基础', [
        '0.3.11–0.3.20：标题栏 3D、输入框卡片 3D、顶部余量与上沿连续阴影多轮实验，并回滚到稳定基线（0.3.10）后再收敛。',
        '0.3.21–0.3.23：输入框上沿阴影改为跟随圆角/多层层叠方案；输入区顶部余量定稿 10px；输入框高度与相邻窗格间距统一。',
    ]),
    ('0.3.24 – 0.3.37', '发布准备、滚动保护与选择器重构', [
        '0.3.24–0.3.26：补 MIT LICENSE 与 npm/GitHub 元数据；新增输入滚动守卫，修复上滚阅读历史时输入/退格被宿主 caret 滚动拉回底部。',
        '0.3.27–0.3.34：窄屏标题栏左内边距 18/28/38px 逐轮避让会话树按钮；选择器按钮改为 V 形 3D 图标并逐轮缩小到 17×17；同步更新标注图。',
        '0.3.35–0.3.37：会话选择器重构（V 只列会话 + 时间/名称/归属排序；+ 工作区新建入口；工作区移出会话列表）；单窗格隐藏激活蓝框。',
    ]),
    ('0.3.38 – 0.3.73', '输入区动态余量、激活焦点视觉体系与状态细节', [
        '0.3.38：新增 --dss-composer-extra 动态余量，修复多行 dock/图片把输入区向下挤出浏览器。',
        '0.3.39–0.3.58：激活窗格边框流转高光 → 蓝白回转 → 余晖层 → 强提醒开关 → 整格浮动卡片 → 明暗主题配色（浅色灰底白焦点、深色灰底黑焦点）→ 白色边框定稿；composer seat 透明以露出下沿余晖。',
        '0.3.59–0.3.73：浅色灰阶多轮微调（最终 #f0f0f3）、非激活 opacity 0.78；状态/胶囊/余晖统一 2.2s ease-in-out；合并时保留面积增加一侧的会话；过滤 host row.blank 空白会话；提醒改为静态滑杆 + 动态勾选；空窗格 V/+ 内联按钮；新增铅笔重命名；修复统计行被阴影压暗（z-index 1）并统一暗/亮文字色。',
    ]),
    ('0.3.74 – 0.3.81', '聚焦模式与布局动画', [
        '0.3.74：聚焦模式首版——标题栏四角放大按钮、280ms 放大到视口中心四边 30px、原位置占位、Esc/外缘/空白/缩小按钮退出、不持久化。',
        '0.3.75–0.3.79：新增双击标题栏/双击窗格进出、缩小按钮图标与文案；三轮修正输入框动画（保持原位 → 一次性 280ms 同步 → composer 与窗格同帧同缓动）；聚焦浮动阴影；宿主 portal z-index 3000、Esc 先关弹层；composer seat overflow-y: visible 修复斜杠命令裁剪。',
        '0.3.80–0.3.81：竖线合并空间重分配（外侧消失均分 0.5 / 中间消失中列均分左右，280ms ease-out）；新增列时既有列按比例同步压缩、右侧新列展开（280ms ease-out，每列 ≥120px）。',
    ]),
    ('0.3.82 – 0.3.84', '文档、截图、指南、视频素材与发布流程', [
        '0.3.82：标注图重构为「先整体界面、再每个功能/组一张局部图」，16 组中英文共 32 张、说明文字 16px、引线自动交叉校验；README 中英文与官网同步；补 GitHub 仓库元数据；文档规则与测试 204。',
        '0.3.83：新增新手指南 GUIDE.zh.md、14 镜头视频素材包、官网 /guide/、GitHub 文件秘钥发布脚本；测试 205。',
        '0.3.84：GUIDE 补全 16 张中文界面标注图与完整操作步骤、共享目录单文件 HTML 手册（图片内嵌）、官网 guide 同步；测试 206。',
    ]),
    ('0.3.85 – 0.3.87', '输入框修复、版本日志归档与三模型审计修复', [
        '0.3.85：修复输入长文本时输入框先向下伸长再上移——composer seat 底部锚定、composerTailHeight 与 --dss-composer-tail 冻结自然底部留白；普通/单窗格/聚焦/明暗主题统一覆盖，takeover 单独回退；实测卡片底部坐标固定、顶部随内容上移；测试 207。',
        '0.3.86：将输入框修复作为正式发布包，补充完整版本更新说明与版本迭代日志 VERSION_LOG.md（本文件，覆盖 0.1.0–0.3.86 全部 94 个版本），并同步 GitHub Release、官网、共享资料包与四中心；测试 208。',
        '0.3.87：依据三模型代码审计汇总修复 removeVertical 丢会话、清空主会话格回填、openSession 异常裸抛、dispose 后异步写入、composer tail 高度、fixed 包含块聚焦坐标、MutationObserver 失锚、picker 空结果 Enter 误清空、列 key remount、tooltip Esc、reduced-motion、clamp/MIN_FRACTION、notice 可见性、样式节点引用计数、页面卸载 flush、构建 transform/ORDER 校验与发布配置；测试 238。',
    ]),
    ('0.3.88', '空白会话标题与错误提示修复', [
        '0.3.88：空白会话窗格标题按 cwd 匹配所属工作区标题（显示工作区名而非 cwd 目录名占位），重命名预填/判重同步适配；错误提示不再被 sync 立即清空，保留 8 秒并可手动关闭；新增 5 项回归测试，测试总数 243。',
    ]),
    ('0.3.89', '合并关闭窗格后的宿主主会话同步', [
        '0.3.89：竖线/横线合并关闭窗格后，若宿主当前主会话已不在任何窗格中，自动切到仍可见的会话（优先激活格、否则首个非空格），修复浏览器标签标题残留被关闭会话、以及侧栏重选该会话不显示的问题；新增 4 项回归测试，测试总数 247。',
    ]),
    ('0.3.90', '插件图标定稿（中性灰底/四色标题/黄色余晖）', [
        '0.3.90：图标定为中性灰底圆角方块 + 四色标题栏（黄/红/绿/青）+ 激活窗格黄色余晖，同一图标适配浅色与深色背景；新增 assets/icon-180.png 市场用图，icon.svg 更新为 256 视口；客户端逻辑无变化，测试 247 项全部通过。',
    ]),
    ('0.3.92', '窗格历史导航与分屏按钮动态避让', [
        '0.3.92：标题栏右端历史会话前后导航（每窗格 12 步、只存 id 不 retain）；历史目标被其它窗格占用时提示+占用窗格红框闪三下、再点跳过；最右列标题栏按实测工具栏宽度动态避让分屏按钮；测试 255 项全部通过。',
    ]),
    ('0.4.0', '布局上限升级为 6×6（最多 36 格）', [
        '0.4.0：竖线最多 5 条（6 列）、每列横线最多 5 条（6 行），总计最多 36 格；列结构升级为 splits 数组（version 2）并自动迁移 v1 存储；多横线插入/移动/删除合并；N 列合并重分配（外缘消失均分、中间线合并到相邻中点，setVertical 提交）；极窄列标题栏自适应；最小窗格保持 120×80；测试 261 项全部通过。',
    ]),
    ('0.4.1', '历史进退按钮与分屏按钮间距', [
        '0.4.1：`.dss-hist-nav` 增加 5px 右外边距，历史进退按钮再向左移 5px，避免贴近右上角浮动分屏按钮；因 npm 禁止 bypass-2FA token 同版本重发，以 0.4.1 发布该修复；测试 261 项全部通过。',
    ]),
    ('0.5.0', '窗格关闭按钮与空间归一化分配', [
        '0.5.0：标题栏右侧新增 × 关闭窗格按钮（历史进退右边）；单格列关闭删整列并剩余列宽按比例归一化，多行列关闭删行并剩余行高按比例归一化，至少保留一格；按钮组右外边距 5px→10px（再左移 5px、与分屏按钮间距再 +5px）；测试 267 项全部通过。',
    ]),
    ('0.5.1', '标题始终可见、聚焦内存回收与效率优化', [
        '0.5.1：标题始终可见（长标题/缩窄/极窄列省略号截断，取消 data-collapsed 与 compact 隐藏标题文字）；聚焦模式释放非聚焦会话引用触发 DSH 本地历史 teardown；WAAPI 动画/DOM 拖动预览/标题按列 dirty/composer 事件驱动重试等效率优化；资源回收与全量审计回归修复；32 张中英标注图与文档同步；测试 292 项全部通过。',
    ]),
    ('0.5.2', '后台标签释放与 Star 引导', [
        '0.5.2：后台标签页释放（hidden ≥60s 只保留激活格 + running/pending 会话引用，非激活空闲窗格内容卸载并 release，回前台恢复；60s 内切回不释放；Safari 后台定时器节流）；Star 引导（分屏菜单「Star 本插件 ⭐」+ 一次性引导卡片，新标签打开 GitHub 仓库页，关闭持久化不再显示）；状态新增 starGuideOff（旧存储兼容）；测试 298 项全部通过。',
    ]),
]


def parse_changelog():
    s = (ROOT / 'CHANGELOG.md').read_text()
    parts = re.split(r'(?m)^## ', s)[1:]
    out = []
    for p in parts:
        lines = p.splitlines()
        head = lines[0].strip()
        m = re.match(r'(\d+\.\d+\.\d+)\s*[—-]\s*(\d{4}-\d{2}-\d{2})', head)
        if not m:
            continue
        ver, date = m.groups()
        body = '\n'.join(lines[1:]).strip()
        first = next((l.strip() for l in lines[1:] if l.strip().startswith('- ')), '')
        summary = first[2:].replace('**', '').replace('`', '')
        if len(summary) > 96:
            summary = summary[:96].rstrip('，。；; ,') + '…'
        out.append({'version': ver, 'date': date, 'body': body, 'summary': summary})
    return out


def main():
    versions = parse_changelog()
    lines = []
    lines.append('# DSH分屏插件 · 版本迭代日志')
    lines.append('')
    lines.append('> 覆盖 `v0.1.0`（2026-12-16）至 `v0.5.2`（2026-12-26），共 %d 个版本。' % len(versions))
    lines.append('> 数据来源：项目 `CHANGELOG.md` 与本地 git 历史。每个版本的完整更新条目都在本文末尾的「完整版本记录」中；前面先给出当前发布说明、迭代主线和版本总览，便于快速浏览。')
    lines.append('')
    lines.append('## 当前版本发布说明（v0.5.2）')
    lines.append('')
    lines.append('- **后台标签页释放**：页面 hidden 持续 ≥60s 后只保留激活格 + running/pending 会话引用，非激活空闲窗格内容卸载（`dss-content-suspended` 占位）并 release 触发 DSH 历史 teardown；回前台立即恢复；60s 内切回不释放；Safari 后台定时器节流。')
    lines.append('- **Star 引导**：分屏菜单新增「Star 本插件 ⭐」菜单项；启用分屏后显示一次性引导卡片（去 Star/暂不），点击新标签打开 GitHub 仓库页（noopener）；关闭后持久化 `starGuideOff` 不再显示；不做 OAuth 自动打星。')
    lines.append('- **聚焦模式内存回收（0.5.1 起）**：聚焦稳态卸载非聚焦窗格内容并只保留聚焦格会话引用；退出/失效/disable/unmount 恢复。')
    lines.append('- **状态与兼容**：新增 `starGuideOff` 字段（缺省/非法回退 false，旧存储兼容）；`resetLayout` 保留该字段。')
    lines.append('- **文档与资产**：README/GUIDE/站点/共享资料包/版本日志更新为 v0.5.2。')
    lines.append('- **实测与发布**：`npm test` 298 项全部通过；headless Chrome 实测后台释放（隐藏 5s 不释放/63s 释放非激活空闲窗格/回前台恢复）与 Star 引导（卡片显示/关闭/持久化/重载不重现、菜单项与去 Star 打开仓库页）、控制台零报错；npm 与 GitHub Release v0.5.2 同步发布。')
    lines.append('')
    lines.append('## 迭代主线')
    lines.append('')
    for rng, title, bullets in PHASES:
        lines.append(f'### {rng} · {title}')
        lines.append('')
        for b in bullets:
            lines.append(f'- {b}')
        lines.append('')
    lines.append('## 版本总览')
    lines.append('')
    lines.append('| 版本 | 日期 | 更新摘要 |')
    lines.append('|---|---|---|')
    for v in versions:
        lines.append(f"| v{v['version']} | {v['date']} | {v['summary']} |")
    lines.append('')
    lines.append('## 完整版本记录')
    lines.append('')
    lines.append('以下按新→旧顺序保留每个版本在 `CHANGELOG.md` 中的全部更新条目。')
    lines.append('')
    for v in versions:
        lines.append(f"### v{v['version']} — {v['date']}")
        lines.append('')
        lines.append(v['body'])
        lines.append('')
    (ROOT / 'VERSION_LOG.md').write_text('\n'.join(lines).rstrip() + '\n')
    print('wrote VERSION_LOG.md with', len(versions), 'versions')


if __name__ == '__main__':
    main()
