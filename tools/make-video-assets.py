#!/usr/bin/env python3
"""Generate 16:9 (1920x1080) visual frames for the promo video.

One frame per script scene (video/script.zh.md). Frame contains scene number,
big title, short on-screen keywords and a clean UI/diagram visual. No real
internal data. Render with headless Chrome.
"""
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "video" / "images"
FONT = "'Noto Sans CJK SC', 'DejaVu Sans', sans-serif"
YELLOW = "#ffd400"; RED = "#e60012"; GREEN = "#22c55e"; BLUE = "#4176e6"

CSS = f"""
* {{ box-sizing: border-box; }}
html, body {{ margin: 0; padding: 0; font-family: {FONT}; }}
.frame {{ position: relative; width: 1920px; height: 1080px; overflow: hidden; color: #f8fafc;
  background: radial-gradient(900px 600px at 85% 15%, rgba(65,118,230,.22), transparent 65%),
              radial-gradient(800px 520px at 10% 90%, rgba(245,158,11,.16), transparent 65%),
              #0c1017; }}
.top {{ position: absolute; left: 96px; top: 74px; right: 96px; }}
.badge {{ display: inline-flex; align-items: center; gap: 12px; padding: 8px 18px; border-radius: 999px;
  border: 1px solid rgba(245,158,11,.45); background: rgba(245,158,11,.10); color: #fbbf24; font-size: 22px; font-weight: 700; letter-spacing: 1px; }}
.badge .num {{ color: #fff; background: #f59e0b; border-radius: 999px; padding: 1px 10px; font-size: 20px; }}
.title {{ margin-top: 24px; font-size: 70px; line-height: 1.12; font-weight: 800; letter-spacing: .5px; }}
.sub {{ margin-top: 16px; font-size: 28px; line-height: 1.45; color: #b9c3d6; max-width: 1500px; }}
.stage {{ position: absolute; left: 96px; right: 96px; top: 310px; bottom: 70px; display: flex; align-items: center; justify-content: center; gap: 40px; }}
.ui {{ background: #f0f0f3; border-radius: 22px; box-shadow: 0 40px 100px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.10); overflow: hidden; color: #111827; }}
.ui.dark {{ background: #3a3a40; color: #f3f4f6; }}
.chip {{ display: inline-flex; align-items: center; gap: 10px; padding: 8px 16px; border-radius: 999px; font-size: 22px; font-weight: 600; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.14); color: #e2e8f0; }}
.chips {{ display: flex; gap: 14px; flex-wrap: wrap; margin-top: 22px; }}
.pane {{ background: #fff; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; position: relative; }}
.pane.dim {{ background: #f0f0f3; opacity: .78; }}
.pane.act {{ box-shadow: 0 0 0 3px #fff, 0 18px 40px rgba(15,23,42,.32), 0 0 18px 6px rgba(255,212,0,.55); }}
.hdr {{ height: 46px; min-height: 46px; display: flex; align-items: center; gap: 7px; padding: 0 12px; font-size: 18px; font-weight: 700; background: #fff; color: #111827; flex: none; }}
.hdr.y {{ background: {YELLOW}; color: #1a1200; }} .hdr.r {{ background: {RED}; color: #fff; }} .hdr.g {{ background: {GREEN}; color: #052e16; }}
.btns {{ display: flex; gap: 5px; }} .btn3d {{ width: 24px; height: 24px; border: 1px solid rgba(0,0,0,.16); border-radius: 6px; background: #fff; display: inline-flex; align-items: center; justify-content: center; font-size: 13px; color: #334155; }}
.hdr .spacer {{ flex: 1; }} .cap {{ border-radius: 999px; padding: 2px 9px; font-size: 12px; font-weight: 700; }}
.cap.y {{ background: #1a1200; color: {YELLOW}; }} .cap.r {{ background: #fff; color: {RED}; }} .cap.g {{ background: #052e16; color: {GREEN}; }}
.body {{ padding: 16px 18px; font-size: 16px; line-height: 1.6; }}
.bar {{ height: 8px; border-radius: 4px; background: #e6e9f0; margin: 8px 0; }} .bar.w80 {{ width: 80%; }} .bar.w60 {{ width: 60%; }} .bar.w45 {{ width: 45%; }}
.term {{ width: 1280px; background: #0a0d13; border: 1px solid rgba(255,255,255,.14); border-radius: 20px; box-shadow: 0 40px 100px rgba(0,0,0,.5); padding: 22px 28px; color: #e2e8f0; }}
.term .dots {{ display: flex; gap: 8px; margin-bottom: 18px; }} .term .dots i {{ width: 13px; height: 13px; border-radius: 50%; display: block; }}
.term pre {{ margin: 0; font-family: ui-monospace, Menlo, monospace; font-size: 30px; line-height: 1.7; white-space: pre-wrap; }}
.ok {{ color: #34d399; }}
.card {{ background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.12); border-radius: 22px; padding: 28px 32px; }}
.card h3 {{ margin: 0 0 10px; font-size: 30px; }} .card p {{ margin: 0; font-size: 22px; color: #b9c3d6; line-height: 1.5; }}
.menucard {{ width: 720px; background: #fff; border-radius: 18px; box-shadow: 0 30px 70px rgba(0,0,0,.45); padding: 16px; color: #111827; }}
.mrow {{ display: flex; align-items: center; gap: 14px; padding: 13px 16px; font-size: 24px; border-radius: 10px; }}
.mrow.title {{ font-weight: 800; padding-bottom: 4px; }}
.msep {{ height: 1px; background: #e5e7eb; margin: 8px 6px; }}
.slider {{ position: relative; height: 8px; border-radius: 4px; background: #dbe3ee; flex: 1; }} .slider i {{ position: absolute; left: 0; top: 0; bottom: 0; width: 50%; background: {BLUE}; border-radius: 4px; }}
.slider b {{ position: absolute; left: 50%; top: -8px; width: 24px; height: 24px; background: #fff; border: 3px solid {BLUE}; border-radius: 50%; transform: translateX(-50%); }}
.check {{ width: 26px; height: 26px; border-radius: 6px; background: {BLUE}; color: #fff; display: inline-flex; align-items: center; justify-content: center; font-size: 18px; font-weight: 700; }}
.picker {{ background: #fff; border-radius: 16px; box-shadow: 0 30px 70px rgba(0,0,0,.45); padding: 18px; width: 620px; color: #111827; }}
.picker .phead {{ font-size: 18px; color: #6b7280; margin: 0 0 10px 2px; }}
.picker .ps {{ border: 1px solid #d9dce3; border-radius: 10px; padding: 10px 12px; font-size: 20px; color: #6b7280; }}
.pitem {{ display: flex; align-items: center; gap: 10px; padding: 11px 10px; border-radius: 8px; font-size: 21px; }}
.pitem.on {{ background: #e9f1ff; color: #1d4ed8; font-weight: 700; }}
.statusrow {{ width: 980px; height: 104px; border-radius: 14px; display: flex; align-items: center; gap: 14px; padding: 0 22px; font-size: 27px; font-weight: 800; }}
.statusrow .cap {{ font-size: 20px; padding: 4px 14px; margin-left: auto; }}
.boxes {{ display: flex; gap: 14px; align-items: stretch; }}
.box {{ width: 250px; height: 230px; border-radius: 14px; background: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 26px; font-weight: 800; color: #111827; box-shadow: 0 18px 40px rgba(0,0,0,.28); }}
.box small {{ font-size: 20px; color: #6b7280; font-weight: 500; margin-top: 8px; }}
.box.new {{ background: #fffbeb; border: 3px dashed #f59e0b; color: #92400e; }}
.arrow {{ font-size: 56px; color: #fbbf24; font-weight: 800; }}
.composer {{ width: 1100px; background: #fff; border-radius: 26px; padding: 18px 24px; color: #111827; box-shadow: 0 30px 70px rgba(0,0,0,.45); }}
.composer .ph {{ font-size: 24px; color: #6b7280; }}
.composer .row {{ display: flex; justify-content: space-between; align-items: center; margin-top: 46px; font-size: 20px; color: #4b5563; }}
.dockrow {{ width: 1100px; display: flex; flex-direction: column; gap: 10px; }}
.dockrow .d {{ background: #fff; color: #111827; border-radius: 14px; padding: 10px 18px; font-size: 21px; box-shadow: 0 12px 30px rgba(0,0,0,.3); }}
.stats {{ text-align: center; color: #e2e8f0; font-size: 22px; margin-top: 10px; }}
.focuspane {{ width: 1440px; height: 650px; background: #fff; border-radius: 14px; position: relative; color: #111827; box-shadow: 0 0 0 4px #fff, 0 40px 100px rgba(0,0,0,.5), 0 0 24px 8px rgba(255,212,0,.5); overflow: hidden; }}
.focuspane .hdr {{ height: 64px; font-size: 25px; padding: 0 16px; gap: 10px; }}
.focuspane .hdr .btn3d {{ width: 34px; height: 34px; font-size: 19px; }}
.focuspane .mini {{ position: absolute; left: 50%; bottom: 36px; transform: translateX(-50%); width: 980px; height: 150px; border-radius: 28px; background: #fff; box-shadow: 0 26px 60px rgba(15,23,42,.45); padding: 18px 22px; }}
.dimtag {{ position: absolute; color: #fbbf24; font-size: 22px; font-weight: 700; background: rgba(245,158,11,.12); border: 1px dashed #f59e0b; padding: 3px 10px; border-radius: 8px; }}
.pointer {{ position: absolute; width: 34px; height: 34px; z-index: 20; }}
"""


def frame(n, title, sub, stage, chips=None, scene_extra=''):
    chip_html = ''
    if chips:
        chip_html = '<div class="chips">' + ''.join(f'<span class="chip">{c}</span>' for c in chips) + '</div>'
    return f'''
<div class="frame">
  <div class="top">
    <div class="badge"><span class="num">{n:02d}</span> DSH 分屏插件 · 功能介绍</div>
    <div class="title">{title}</div>
    <div class="sub">{sub}</div>
    {chip_html}
  </div>
  {scene_extra}
  <div class="stage">{stage}</div>
</div>'''


def ui_panes(three=False):
    if three:
        cols = f'''
        <div style="flex:1" class="pane dim"><div class="hdr r"><div class="btns"><span class="btn3d">⤢</span><span class="btn3d">⌄</span><span class="btn3d">＋</span></div><span>会话 B · 审批</span><span class="spacer"></span><span class="cap r">! 待确认</span></div><div class="body"><div>等待确认合并 PR。</div><div class="bar"></div></div></div>
        <div style="flex:1" class="pane dim"><div class="hdr g"><div class="btns"><span class="btn3d">⤢</span><span class="btn3d">⌄</span><span class="btn3d">＋</span></div><span>会话 C · 测试报告</span><span class="spacer"></span><span class="cap g">✓ 已完成</span></div><div class="body"><div>42 项测试全部通过。</div><div class="bar w80"></div></div></div>'''
    else:
        cols = f'''
        <div style="flex:1" class="pane dim"><div class="hdr r"><div class="btns"><span class="btn3d">⤢</span><span class="btn3d">⌄</span><span class="btn3d">＋</span></div><span>会话 B · 审批</span><span class="spacer"></span><span class="cap r">! 待确认</span></div><div class="body"><div>等待确认合并 PR。</div><div class="bar"></div></div></div>'''
    return f'''
    <div class="ui" style="width:1720px;height:620px;display:flex;flex-direction:column">
      <div style="display:flex;gap:10px;padding:12px;height:100%;">
        <div style="flex:1" class="pane act">
          <div class="hdr y"><div class="btns"><span class="btn3d">⤢</span><span class="btn3d">⌄</span><span class="btn3d">＋</span><span class="btn3d">✎</span></div><span>会话 A · 架构方案评审</span><span class="spacer"></span><span class="cap y">● 运行中</span></div>
          <div class="body"><div style="background:#eef2f8;border-radius:10px;padding:10px 12px">已定位到激活窗格与共用输入框实现，接下来验证。</div><div class="bar"></div><div class="bar w80"></div><div class="bar w60"></div></div>
        </div>
        {cols}
      </div>
    </div>'''


def scene01():
    return f'''
<div class="frame">
  <div style="position:absolute;left:96px;top:84px">
    <div class="badge"><span class="num">01</span> DSH SPLIT VIEW</div>
    <div style="margin-top:22px;font-size:92px;line-height:1.12;font-weight:800">DSH 分屏插件</div>
    <div style="margin-top:18px;font-size:38px;color:#fbbf24;font-weight:700">把多个任务放到同一屏</div>
    <div class="sub" style="max-width:1500px;font-size:28px">同屏并排 · 共用输入 · 状态可见 · 聚焦模式</div>
  </div>
  <div style="position:absolute;left:96px;top:440px;width:1728px">{ui_panes(three=True)}</div>
</div>'''

def scene02():
    cards = '''
    <div style="display:flex;gap:36px;align-items:stretch">
      <div class="card" style="width:470px;border-color:rgba(230,0,18,.35)"><h3>切来切去</h3><p>标签、窗口、会话列表反复切换，思路不断被打断。</p></div>
      <div class="card" style="width:470px;border-color:rgba(245,158,11,.4)"><h3>怕发错会话</h3><p>多个相似会话并排时，很容易把内容发给错误的会话。</p></div>
      <div class="card" style="width:470px;border-color:rgba(34,197,94,.35)"><h3>漏掉待确认</h3><p>运行中、等待审批、已完成都藏在会话内部，必须逐个点开。</p></div>
    </div>'''
    return frame(2, '多任务并行的三个头痛', '不是“能打开多个会话”就够了，而是要看住状态、管好输入焦点。', cards)


def scene03():
    stage = ui_panes(three=True)
    return frame(3, '同屏 · 共用输入 · 状态可见', '最多 3 列 × 2 行 = 6 格；只有激活格显示原生输入框；标题栏颜色 + 胶囊直接显示状态。', stage)


def scene04():
    stage = '''
    <div class="term">
      <div class="dots"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></div>
      <pre><span style="color:#7dd3fc">$</span> dsh plugin --profile web add dsh-session-split
<span class="ok">✓ 安装完成</span>
<span style="color:#94a3b8"># 也可以在插件市场：搜索 “DSH分屏插件 / DSH Split View”</span>
<span style="color:#94a3b8"># 装好后刷新 DSH 页面即可</span></pre>
    </div>'''
    return frame(4, '三步安装', '一条命令，或在插件市场搜索安装；无需手改 profile 配置。', stage, ['dsh plugin --profile web add', '插件市场搜索', '刷新页面'])


def scene05():
    stage = f'''
    <div style="display:flex;flex-direction:column;gap:24px;align-items:center">
      <div class="ui" style="width:1280px;padding:0">
        <div style="height:64px;display:flex;align-items:center;justify-content:space-between;padding:0 22px;font-size:24px;font-weight:700;color:#111827;border-bottom:1px solid #e5e7eb">
          <span>会话 · 架构方案评审</span><span style="background:#4176e6;color:#fff;border-radius:10px;padding:8px 20px;font-size:22px">◫ 分屏</span>
        </div>
        <div style="height:180px;display:flex;align-items:center;justify-content:center;color:#6b7280;font-size:22px">原生会话界面 · 头部工具区「分屏」按钮</div>
      </div>
      <div class="card" style="width:1280px;padding:20px 28px"><p style="font-size:24px"><b style="color:#fbbf24">注意：</b>「新建会话」页面还没有会话头部，不显示分屏按钮是正常现象；发送首条消息或打开已有会话后即可看到。</p></div>
    </div>'''
    return frame(5, '启用分屏', '已有会话头部点击「分屏」；桌面首次默认一条居中竖线 = 2 列。', stage)


def scene06():
    stage = f'''
    <div style="display:flex;gap:30px;align-items:center">
      <div class="picker" style="width:520px">
        <div class="phead">选择会话（V）</div>
        <div class="ps">搜索会话</div>
        <div class="pitem"></div>
        <div class="pitem on">✓ 会话 A · 架构方案评审</div>
        <div class="pitem">会话 B · 审批：合并 PR <span style="margin-left:auto;font-size:15px;color:#6b7280">已在其它格</span></div>
        <div class="pitem">会话 C · 测试报告</div>
        <div style="border-top:1px solid #e5e7eb;margin-top:8px;padding:10px 10px 2px;font-size:17px;color:#6b7280">清空此格</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="card" style="width:520px;padding:18px 22px"><p style="font-size:22px"><b>V</b>：只列真实会话，过滤已归档 / 子 agent / 空白会话</p></div>
        <div class="card" style="width:520px;padding:18px 22px"><p style="font-size:22px"><b>+</b>：只列工作区，新建或复用空白会话</p></div>
        <div class="card" style="width:520px;padding:18px 22px"><p style="font-size:22px"><b>铅笔</b>：重命名当前会话，预填标题并全选</p></div>
        <div class="card" style="width:520px;padding:18px 22px"><p style="font-size:22px"><b>空窗格</b>：提示里的 V / + 也是可点击按钮</p></div>
      </div>
    </div>'''
    return frame(6, '四个按钮，各司其职', '放大 / V 选择会话 / + 新建工作区会话 / 铅笔重命名。', stage)


def scene07():
    rows = f'''
    <div style="display:flex;flex-direction:column;gap:24px">
      <div class="statusrow" style="background:{YELLOW};color:#1a1200;box-shadow:0 0 26px rgba(255,212,0,.45)"><span style="display:flex;gap:8px"><span class="btn3d">⤢</span><span class="btn3d">⌄</span><span class="btn3d">＋</span></span><span>会话 A</span><span class="cap" style="background:#1a1200;color:{YELLOW}">● 运行中</span></div>
      <div class="statusrow" style="background:{RED};color:#fff;box-shadow:0 0 26px rgba(230,0,18,.45)"><span style="display:flex;gap:8px"><span class="btn3d">⤢</span><span class="btn3d">⌄</span><span class="btn3d">＋</span></span><span>会话 B</span><span class="cap" style="background:#fff;color:{RED}">! 待确认</span></div>
      <div class="statusrow" style="background:{GREEN};color:#052e16;box-shadow:0 0 26px rgba(34,197,94,.45)"><span style="display:flex;gap:8px"><span class="btn3d">⤢</span><span class="btn3d">⌄</span><span class="btn3d">＋</span></span><span>会话 C</span><span class="cap" style="background:#052e16;color:{GREEN}">✓ 已完成</span></div>
    </div>'''
    return frame(7, '余光里就能看到任务状态', '运行中黄 / 待确认红（最高优先级）/ 已完成绿；标题栏与胶囊 2.2s 同频闪烁。', rows)


def scene08():
    menu = f'''
    <div class="menucard">
      <div class="mrow">关闭分屏</div><div class="mrow">重置布局</div><div class="msep"></div>
      <div class="mrow">标题样式 <span style="margin-left:auto;border:1px solid #d9dce3;border-radius:8px;padding:4px 12px;font-size:20px">左侧色条 ▾</span></div>
      <div class="msep"></div>
      <div class="mrow title">激活窗格提醒</div>
      <div class="mrow"><span>静态</span><div class="slider"><i></i><b></b></div><span class="check">✓</span><span>动态</span></div>
      <div class="msep"></div>
      <div class="mrow">输入框高度<div class="slider" style="max-width:160px"><i></i><b></b></div><span style="color:#6b7280;font-size:20px">140px</span></div>
    </div>'''
    extra = '<div style="position:absolute;right:170px;top:330px" class="ui" style="width:520px;height:360px"><div style="height:60px;background:' + YELLOW + ';display:flex;align-items:center;padding:0 16px;font-size:20px;font-weight:800">会话 A <span style="margin-left:auto;background:#1a1200;color:' + YELLOW + ';border-radius:999px;padding:3px 12px">● 运行中</span></div><div style="padding:20px;color:#111827">激活窗格边缘余晖 · 动态 / 静态</div></div>'
    return frame(8, '外观与提醒，随心调整', '五种标题样式、激活窗格提醒（静态滑杆 + 动态勾选）、输入框高度 96–420px。', menu)


def scene09():
    stage = f'''
    <div style="display:flex;flex-direction:column;gap:12px;align-items:center;width:1150px">
      <div class="dockrow">
        <div class="d"><b>任务</b> · 1 进行中 · 8 待处理</div>
        <div class="d"><b>目标</b> · overnight 候选模型评估</div>
        <div class="d"><b>队列</b> · 排队消息 2 条（展开查看）</div>
      </div>
      <div class="composer">
        <div class="ph">回复 会话 A · 架构方案评审…</div>
        <div class="row"><span>＋　完全权限</span><span>DeepSeek-V4 · 256K Low　↑</span></div>
      </div>
      <div class="stats">12.4 tok/s · 1.2k tokens · 缓存 88%</div>
    </div>'''
    return frame(9, '共用输入框，整格浮动', '只有激活格显示输入框；dock 与输入卡片同色浮起；下方统计行在阴影之上，不被压暗。', stage)


def scene10():
    stage = f'''
    <div style="position:relative">
      <div class="focuspane">
        <div class="hdr y"><div class="btns"><span class="btn3d">⤡</span><span class="btn3d">⌄</span><span class="btn3d">＋</span><span class="btn3d">✎</span></div><span>会话 A · 架构方案评审</span><span class="spacer"></span><span class="cap y">● 运行中</span></div>
        <div class="body"><div style="background:#eef2f8;border-radius:12px;padding:14px 16px;font-size:20px">聚焦模式：当前窗格放大到浏览器可视区域中心，四边各留 30px。</div><div class="bar"></div><div class="bar w80"></div></div>
        <div class="mini"><div style="font-size:22px;color:#6b7280">回复 会话 A · 架构方案评审…</div><div style="position:absolute;left:22px;right:22px;bottom:18px;display:flex;justify-content:space-between;font-size:18px;color:#4b5563"><span>完全权限</span><span>DeepSeek-V4 · 256K Low</span></div></div>
        <div class="dimtag" style="left:700px;top:8px">30px</div>
        <div class="dimtag" style="left:700px;bottom:8px">30px</div>
        <div class="dimtag" style="left:12px;top:300px">30px</div>
        <div class="dimtag" style="right:12px;top:300px">30px</div>
      </div>
    </div>'''
    return frame(10, '聚焦模式：把空间让给当下任务', '放大按钮或双击标题栏进入；窗格与输入框同帧、同缓动 280ms 到达；聚焦态增强浮起阴影。', stage)


def scene11():
    stage = f'''
    <div style="display:flex;gap:34px;align-items:center">
      <div class="focuspane" style="width:900px;height:560px">
        <div class="hdr y"><div class="btns"><span class="btn3d">⤡</span><span class="btn3d">⌄</span><span class="btn3d">＋</span></div><span>会话 A</span><span class="spacer"></span><span class="cap y">● 运行中</span></div>
        <div class="body"><div style="font-size:20px">聚焦状态下，宿主弹层正常打开</div><div class="bar"></div></div>
        <div style="position:absolute;right:24px;top:100px;width:420px;background:#fff;border:1px solid #d9dce3;border-radius:14px;box-shadow:0 18px 40px rgba(0,0,0,.25);padding:12px;font-size:20px;color:#111827">
          <div style="padding:10px;border-radius:8px;background:#eef2f8;font-weight:700">模型与推理等级</div>
          <div style="padding:10px">DeepSeek-V4-Flash</div>
          <div style="padding:10px">推理等级 · High</div>
        </div>
        <div class="mini" style="width:620px;height:100px"><div style="font-size:18px;color:#6b7280">回复 会话 A…</div></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card" style="width:620px;padding:20px 24px"><p style="font-size:23px">模型 / 权限 / 斜杠命令 / @ 提及在聚焦下都可用</p></div>
        <div class="card" style="width:620px;padding:20px 24px"><p style="font-size:23px">Esc 先关弹层，再按一次退出聚焦</p></div>
        <div class="card" style="width:620px;padding:20px 24px"><p style="font-size:23px">双击窗格 / 点 30px 外缘 / 点缩小按钮也可退出</p></div>
      </div>
    </div>'''
    return frame(11, '聚焦时的交互不中断', '输入、模型、权限、斜杠命令照常使用；弹层优先关闭，退出方式多样。', stage)


def scene12():
    stage = f'''
    <div style="display:flex;align-items:center;gap:30px">
      <div class="boxes"><div class="box" style="width:200px;height:210px">A<small>40%</small></div><div class="box" style="width:300px;height:210px">B<small>60%</small></div></div>
      <div class="arrow">→</div>
      <div class="boxes"><div class="box" style="width:130px;height:210px">A<small>24%</small></div><div class="box" style="width:190px;height:210px">B<small>36%</small></div><div class="box new" style="width:210px;height:210px">新列<small>40%</small></div></div>
    </div>'''
    return frame(12, '新增列：既有两列同步压缩', '拖到比例 f：既有列 × f 压缩到左侧，右侧新列从右缘展开；280ms ease-out；每列 ≥120px。', stage)


def scene13():
    stage = f'''
    <div style="display:flex;flex-direction:column;gap:34px">
      <div style="display:flex;align-items:center;gap:22px">
        <div class="boxes"><div class="box" style="width:110px;height:150px">A<small>30%</small></div><div class="box" style="width:160px;height:150px">B<small>40%</small></div><div class="box" style="width:110px;height:150px">C<small>30%</small></div></div>
        <div class="arrow">→</div>
        <div class="boxes"><div class="box" style="width:225px;height:150px">A<small>50%</small></div><div class="box" style="width:225px;height:150px">C<small>50%</small></div></div>
        <div style="font-size:24px;color:#fbbf24;font-weight:700;margin-left:10px">外缘消失<br>剩余两列均分 0.5</div>
      </div>
      <div style="display:flex;align-items:center;gap:22px">
        <div class="boxes"><div class="box" style="width:90px;height:150px">A<small>20%</small></div><div class="box" style="width:210px;height:150px">B<small>50%</small></div><div class="box" style="width:130px;height:150px">C<small>30%</small></div></div>
        <div class="arrow">→</div>
        <div class="boxes"><div class="box" style="width:210px;height:150px">A<small>45%</small></div><div class="box" style="width:240px;height:150px">C<small>55%</small></div></div>
        <div style="font-size:24px;color:#fbbf24;font-weight:700;margin-left:10px">中间列消失<br>中列空间均分左右 → (v1+v2)/2</div>
      </div>
    </div>'''
    return frame(13, '删除列：腾出的空间重新分配', '外缘消失剩余两列均分；中间列消失中列空间均分左右；280ms ease-out 动画。', stage)


def scene14():
    stage = f'''
    <div style="display:flex;flex-direction:column;gap:24px;align-items:center;width:1250px">
      <div class="term" style="width:100%"><pre><span style="color:#7dd3fc">$</span> dsh plugin --profile web add dsh-session-split</pre></div>
      <div class="card" style="width:100%;text-align:center;padding:26px 32px">
        <p style="font-size:32px;color:#fff;font-weight:800">github.com/lfslang/dsh-session-split</p>
        <p style="font-size:24px;margin-top:12px">完整文档 · 更新日志 · 源码 · Issue · Star ⭐</p>
      </div>
      <div style="display:flex;gap:16px"><span class="chip">并排</span><span class="chip">专注</span><span class="chip">状态可见</span></div>
    </div>'''
    return frame(14, 'DSH 分屏插件：并排 · 专注 · 状态可见', '欢迎试用并 Star 支持；安装与文档都在 GitHub 与项目官网。', stage)


SCENES = [scene01, scene02, scene03, scene04, scene05, scene06, scene07, scene08, scene09, scene10, scene11, scene12, scene13, scene14]


def render(n, html):
    tmp = Path(tempfile.gettempdir()) / f'video-scene-{n:02d}.html'
    out = OUT / f'scene-{n:02d}.png'
    OUT.mkdir(parents=True, exist_ok=True)
    tmp.write_text(f'<!doctype html><html><head><meta charset="utf-8"><style>{CSS}</style></head><body>{html}</body></html>', encoding='utf-8')
    subprocess.run([
        'google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
        '--window-size=1920,1080', '--force-device-scale-factor=1', f'--screenshot={out}', tmp.as_uri(),
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print('wrote', out)


def main():
    for i, fn in enumerate(SCENES, 1):
        render(i, fn())


if __name__ == '__main__':
    main()
