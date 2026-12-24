#!/usr/bin/env python3
"""Generate per-feature annotated screenshots for DSH Split View (v0.3.82).

Design rules (user-approved):
- First a clean overall interface image, then one image per feature/group of
  operations. Feature images are local crops so UI and annotation text are large.
- Image CSS width = 1040px (device scale 2); site article content is ~1044px,
  so annotation text renders at ~16px - the same size as page text.
- Annotation cards are amber sticky notes anchored near the element with dashed
  leader lines; leader lines must NEVER cross (enforced by validate_leaders()).
- Real UI baseline: v0.3.82 focus mode, light #f0f0f3 / white focus, dark
  #3a3a40 / black focus, amber notes, yellow/red/green status, focus float.
"""
import math
import re
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "images"
FONT = "'Noto Sans CJK SC', 'DejaVu Sans', sans-serif"
YELLOW = "#ffd400"; YELLOW_FG = "#1a1200"
RED = "#e60012"; GREEN = "#22c55e"; GREEN_FG = "#052e16"
BLUE = "#4176e6"


def icon_v():
    return '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'


def icon_plus():
    return '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'


def icon_pencil():
    return '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" fill="currentColor"/></svg>'


def icon_focus(shrink=False):
    d = 'M9 4v5H4M15 20v-5h5M15 4v5h5M9 20v-5H4' if shrink else 'M4 9V4h5M20 15v5h-5M20 9V4h-5M4 15v5h5'
    return f'<svg viewBox="0 0 24 24" width="18" height="18"><path d="{d}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'


def icon_back():
    return '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'


def icon_forward():
    return '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'


def icon_close():
    return '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'


CSS = """
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; font-family: 'Noto Sans CJK SC', 'DejaVu Sans', sans-serif; color: #111827; background: #eef1f6; }
.scene { position: relative; width: 1040px; overflow: hidden; background: #eef1f6; }
.page { position: relative; width: 1040px; height: 100%; overflow: hidden; background: var(--bg); color: var(--ink); }
.page.light { --bg: #f0f0f3; --pane: #f0f0f3; --active: #ffffff; --card: #ffffff; --ink: #111827; --muted: #6b7280; --line: #d9dce3; --soft: #e9ebf0; --btn-bg: #ffffff; --btn-ink: #374151; --halo: rgba(255,212,0,.72); --float-shadow: 0 18px 40px rgba(15,23,42,.34), 0 6px 16px rgba(15,23,42,.22); --float-rim: inset 0 0 0 1px rgba(15,23,42,.08), inset 0 1px 0 rgba(255,255,255,.6); }
.page.dark { --bg: #3a3a40; --pane: #3a3a40; --active: #000000; --card: #000000; --ink: #f3f4f6; --muted: #b9bec8; --line: #555560; --soft: #2b2b31; --btn-bg: #2c2c32; --btn-ink: #e5e7eb; --halo: rgba(255,255,255,.78); --float-shadow: 0 20px 44px rgba(0,0,0,.9), 0 8px 20px rgba(0,0,0,.75), 0 0 24px rgba(255,255,255,.16); --float-rim: inset 0 0 0 1px rgba(255,255,255,.16), inset 0 1px 0 rgba(255,255,255,.32); }
/* overall interface */
.side { position: absolute; left: 0; top: 0; bottom: 0; width: 196px; background: var(--bg); border-right: 1px solid var(--line); padding: 14px 12px; }
.brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 15px; margin-bottom: 12px; }
.logo { width: 26px; height: 26px; border-radius: 8px; background: #4176e6; color: #fff; display: flex; align-items: center; justify-content: center; font-size: 13px; }
.side-new { height: 30px; border: 1px solid var(--line); border-radius: 9px; display: flex; align-items: center; justify-content: center; font-size: 12.5px; margin-bottom: 12px; color: var(--ink); background: var(--btn-bg); }
.side-head { font-size: 11px; color: var(--muted); margin: 10px 4px 6px; }
.side-item { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 8px; font-size: 12.5px; margin-bottom: 2px; }
.side-item.active { background: #e7efff; color: #1f3f8f; font-weight: 600; }
.side-item .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.main { position: absolute; left: 196px; top: 0; right: 0; bottom: 0; background: var(--bg); }
.crumb { position: absolute; left: 14px; top: 12px; font-size: 12px; color: var(--muted); }
.splitbtn { position: absolute; right: 12px; top: 8px; z-index: 6; height: 24px; padding: 0 9px; border: 1px solid var(--line); border-radius: 7px; font-size: 12px; display: flex; align-items: center; color: var(--ink); background: var(--btn-bg); }
.panes { position: absolute; left: 10px; top: 38px; right: 10px; bottom: 206px; display: flex; gap: 8px; }
.col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.pane { position: relative; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--pane); border-radius: 10px; overflow: hidden; }
.pane.dim { opacity: .78; }
.page.dark .pane.dim { opacity: 1; }
.pane.active { background: var(--active); box-shadow: var(--float-rim), var(--float-shadow), 0 0 18px 6px var(--halo); z-index: 4; }
.pane.card { border-radius: 8px; }
.pane.card.active .frame { position: absolute; inset: 0; border: 3px solid #fff; border-radius: 8px; pointer-events: none; z-index: 5; }
.hdr { height: 34px; min-height: 34px; display: flex; align-items: center; gap: 6px; padding: 0 8px; font-size: 13px; font-weight: 600; background: var(--pane); color: var(--ink); position: relative; z-index: 5; flex: none; }
.pane.active .hdr { background: var(--active); }
.hdr.yellow { background: #ffd400; color: #1a1200; }
.hdr.red { background: #e60012; color: #fff; }
.hdr.green { background: #22c55e; color: #052e16; }
.hdr .spacer { flex: 1; }
.btn3d { width: 17px; height: 17px; border: 1px solid var(--line); border-radius: 5px; background: linear-gradient(to bottom, rgba(255,255,255,.35), rgba(0,0,0,.04)), var(--btn-bg); color: var(--btn-ink); display: inline-flex; align-items: center; justify-content: center; flex: none; box-shadow: inset 0 1px 0 rgba(255,255,255,.45), 0 1px 2px rgba(15,23,42,.18); }
.btn3d svg { width: 13px; height: 13px; display: block; }
.btn3d.big { width: 32px; height: 32px; border-radius: 8px; }
.btn3d.big svg { width: 21px; height: 21px; }
.btn3d.ghost { background: transparent; box-shadow: none; border-color: transparent; }
.histnav { display: inline-flex; align-items: center; gap: 6px; flex: none; margin-right: 10px; }
.titletext { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.capsule { border-radius: 999px; padding: 2px 8px; font-size: 11px; line-height: 16px; font-weight: 700; white-space: nowrap; }
.capsule.cy { background: #ffd400; color: #1a1200; }
.capsule.cr { background: #fff; color: #e60012; }
.capsule.cg { background: #22c55e; color: #052e16; }
.body { flex: 1; min-height: 0; padding: 12px 14px; color: var(--ink); overflow: hidden; }
.msg { font-size: 12px; line-height: 1.6; margin-bottom: 9px; }
.msg.user { background: var(--soft); border-radius: 10px; padding: 8px 10px; }
.bar { height: 7px; background: var(--soft); border-radius: 4px; margin: 6px 0; }
.bar.w80 { width: 80%; } .bar.w60 { width: 60%; } .bar.w45 { width: 45%; }
.composer-wrap { position: absolute; left: 0; right: 0; bottom: 8px; display: flex; flex-direction: column; align-items: center; gap: 6px; z-index: 8; }
.dock { width: 570px; max-width: 82%; min-height: 28px; border-radius: 10px; background: var(--card); color: var(--ink); box-shadow: var(--float-rim), var(--float-shadow); display: flex; align-items: center; gap: 8px; padding: 4px 12px; font-size: 11.5px; }
.dock b { font-weight: 600; }
.composer { width: 570px; max-width: 82%; height: 84px; border-radius: 22px; background: var(--card); color: var(--ink); position: relative; padding: 10px 16px; box-shadow: var(--float-rim), var(--float-shadow); }
.composer .ph { font-size: 12px; color: var(--muted); }
.composer .crow { position: absolute; left: 16px; right: 16px; bottom: 8px; display: flex; align-items: center; justify-content: space-between; }
.composer .tools { display: flex; align-items: center; gap: 8px; font-size: 10.5px; color: var(--muted); }
.pill { border: 1px solid var(--line); border-radius: 999px; padding: 1px 7px; }
.send { width: 26px; height: 26px; border-radius: 50%; background: #4176e6; color: #fff; display: flex; align-items: center; justify-content: center; font-size: 13px; }
/* zoomed feature crops */
.zoom-hdr { height: 68px; min-height: 68px; display: flex; align-items: center; gap: 8px; padding: 0 12px; font-size: 18px; font-weight: 700; background: var(--active); color: var(--ink); position: relative; z-index: 5; border-radius: 8px 8px 0 0; white-space: nowrap; }
.zoom-hdr > span:not(.btn3d):not(.spacer):not(.capsule) { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.zoom-hdr .btn3d { width: 30px; height: 30px; border-radius: 8px; }
.zoom-hdr .btn3d svg { width: 19px; height: 19px; }
.zoom-hdr .spacer { flex: 1; }
.zoom-hdr.yellow { background: #ffd400; color: #1a1200; }
.zoom-hdr.red { background: #e60012; color: #fff; }
.zoom-hdr.green { background: #22c55e; color: #052e16; }
.zoom-hdr .capsule { font-size: 14px; padding: 3px 11px; line-height: 20px; }
.zoom-pane { position: relative; background: var(--active); border-radius: 8px; overflow: hidden; }
.zoom-pane.inactive { background: var(--pane); }
.zoom-body { padding: 18px 20px; font-size: 16px; line-height: 1.6; color: var(--ink); }
.card-ui { position: absolute; background: #fff; border: 1px solid #d9dce3; border-radius: 12px; box-shadow: 0 14px 34px rgba(15,23,42,.18); padding: 14px; color: #111827; }
.p-title { font-size: 15px; font-weight: 600; color: #6b7280; margin: 0 0 8px 2px; }
.p-search { border: 1px solid #d9dce3; border-radius: 8px; padding: 8px 10px; font-size: 16px; color: #6b7280; background: #fff; }
.p-sort { display: flex; align-items: center; gap: 8px; font-size: 15px; color: #6b7280; padding: 10px 2px 6px; }
.select { border: 1px solid #d9dce3; border-radius: 7px; padding: 3px 9px; background: #fff; font-size: 15px; color: #111827; }
.p-item { display: flex; align-items: center; gap: 8px; padding: 9px 8px; border-radius: 8px; font-size: 16px; color: #111827; }
.p-item.active { background: #e9f1ff; color: #1d4ed8; font-weight: 600; }
.p-item .other { margin-left: auto; font-size: 13px; color: #6b7280; }
.p-item .checkmark { color: #1d4ed8; font-weight: 700; }
.p-item .plus { margin-left: auto; color: #1d4ed8; font-weight: 700; font-size: 18px; }
.p-clear { border-top: 1px solid #e5e7eb; margin-top: 6px; padding: 9px 8px 2px; font-size: 14px; color: #6b7280; }
.input { border: 1px solid #d9dce3; border-radius: 8px; padding: 9px 10px; font-size: 17px; background: #fff; color: #111827; }
.actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
.btn { border: 1px solid #d9dce3; border-radius: 8px; padding: 6px 14px; background: #fff; color: #111827; font-size: 15px; }
.btn.primary { background: #4176e6; border-color: #4176e6; color: #fff; }
.hint { display: flex; align-items: center; justify-content: center; gap: 2px; font-size: 20px; color: #6b7280; }
.key { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; margin: 0 4px; border: 1px solid #d9dce3; border-radius: 6px; background: linear-gradient(to bottom,#fff,#eef1f6); color: #4b5563; vertical-align: -5px; box-shadow: inset 0 1px 0 rgba(255,255,255,.6), 0 1px 2px rgba(15,23,42,.16); }
.key svg { width: 15px; height: 15px; }
/* task status rows */
.status-row { position: relative; height: 82px; border-radius: 10px; display: flex; align-items: center; gap: 12px; padding: 0 16px; font-size: 22px; font-weight: 700; overflow: hidden; }
.status-row .btn3d { width: 32px; height: 32px; border-radius: 8px; }
.status-row .btn3d svg { width: 20px; height: 20px; }
.status-row.yellow { background: #ffd400; color: #1a1200; box-shadow: 0 0 20px 7px rgba(255,212,0,.55); }
.status-row.red { background: #e60012; color: #fff; box-shadow: 0 0 20px 7px rgba(230,0,18,.45); }
.status-row.green { background: #22c55e; color: #052e16; box-shadow: 0 0 20px 7px rgba(34,197,94,.45); }
.status-row .capsule { margin-left: auto; font-size: 16px; padding: 4px 12px; line-height: 22px; }
/* menu */
.menu-panel { position: absolute; background: #fff; border: 1px solid #d9dce3; border-radius: 12px; box-shadow: 0 14px 36px rgba(15,23,42,.18); padding: 10px; color: #111827; }
.menu-row { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 8px; font-size: 17px; }
.menu-row .val { color: #6b7280; font-size: 15px; margin-left: auto; }
.menu-row.title-row { font-weight: 700; padding-bottom: 2px; }
.menu-sep { height: 1px; background: #e5e7eb; margin: 7px 5px; }
.slider-row { display: flex; align-items: center; gap: 10px; padding: 6px 12px 10px; font-size: 16px; }
.slider { position: relative; height: 6px; background: #dbe3ee; border-radius: 3px; flex: 1; min-width: 100px; }
.slider .fill { position: absolute; left: 0; top: 0; bottom: 0; width: 50%; background: #4176e6; border-radius: 3px; }
.slider .thumb { position: absolute; left: 50%; top: -7px; width: 20px; height: 20px; border-radius: 50%; background: #fff; border: 2px solid #4176e6; box-shadow: 0 1px 4px rgba(0,0,0,.18); transform: translateX(-50%); }
.slider.gray { opacity: .55; }
.checkbox { width: 22px; height: 22px; border-radius: 5px; background: #4176e6; color: #fff; display: inline-flex; align-items: center; justify-content: center; font-size: 16px; }
/* split diagrams */
.diagram { position: absolute; display: flex; gap: 10px; }
.box { border-radius: 10px; background: var(--active); border: 2px solid var(--line); display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 17px; font-weight: 600; color: var(--ink); box-shadow: var(--float-rim), 0 5px 14px rgba(15,23,42,.10); }
.box .sub { font-size: 14px; font-weight: 400; color: var(--muted); margin-top: 4px; }
.box.new { border-style: dashed; border-color: #f59e0b; background: #fffbeb; color: #92400e; }
.arrow { display: flex; align-items: center; justify-content: center; font-size: 28px; color: #f59e0b; font-weight: 700; }
.stage-label { font-size: 16px; color: #6b7280; font-weight: 600; margin-bottom: 8px; }
/* annotations */
.note { position: absolute; z-index: 80; background: #fffbeb; border: 1px solid #f59e0b; border-left: 5px solid #f59e0b; border-radius: 12px; padding: 12px 14px; font-size: 16px; line-height: 1.5; color: #3f2d0b; box-shadow: 0 6px 18px rgba(120,80,0,.18); }
.note-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.note-head b { font-size: 16.5px; color: #92400e; }
.note-num { flex: none; width: 24px; height: 24px; border-radius: 50%; background: #f59e0b; color: #fff; font-size: 14px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
.leader { position: absolute; height: 0; border-top: 2px dashed #f59e0b; transform-origin: 0 0; z-index: 70; }
.point { position: absolute; width: 11px; height: 11px; border-radius: 50%; background: #f59e0b; border: 2px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.25); z-index: 71; transform: translate(-50%, -50%); }
.dimtag { position: absolute; color: #92400e; font-size: 14px; font-weight: 700; background: #fffbeb; border: 1px dashed #f59e0b; padding: 2px 8px; border-radius: 6px; z-index: 75; }
"""



def note(n, x, y, w, title, body):
    return (f'<div class="note" style="left:{x}px;top:{y}px;width:{w}px">'
            f'<div class="note-head"><span class="note-num">{n}</span><b>{title}</b></div>'
            f'<div>{body}</div></div>')


def point(x, y):
    return f'<div class="point" style="left:{x}px;top:{y}px"></div>'


def leader(x1, y1, x2, y2):
    dx, dy = x2 - x1, y2 - y1
    length = round((dx * dx + dy * dy) ** 0.5)
    angle = math.degrees(math.atan2(dy, dx))
    return f'<div class="leader" style="left:{x1}px;top:{y1}px;width:{length}px;transform:rotate({angle:.2f}deg)"></div>'


def buttons(small=False, shrink=False):
    # 左侧按钮组：放大 / V / +（铅笔已移到会话标题文字之后）
    cls = 'btn3d' if small else 'btn3d big'
    return ''.join([
        f'<span class="{cls}">{icon_focus(shrink)}</span>',
        f'<span class="{cls}">{icon_v()}</span>',
        f'<span class="{cls}">{icon_plus()}</span>',
    ])


def pencil_btn(small=False):
    cls = 'btn3d' if small else 'btn3d big'
    return f'<span class="{cls}">{icon_pencil()}</span>'


def hist_nav(small=False):
    # 右侧三按钮组：历史进退 + 关闭窗格（带组间距，避让右上角分屏按钮）
    cls = 'btn3d' if small else 'btn3d big'
    return (f'<span class="histnav">'
            f'<span class="{cls}">{icon_back()}</span>'
            f'<span class="{cls}">{icon_forward()}</span>'
            f'<span class="{cls}">{icon_close()}</span>'
            f'</span>')


def page(dark, inner, h):
    cls = 'dark' if dark else 'light'
    return f'<div class="scene"><div class="page {cls}" style="height:{h}px">{inner}</div></div>'


# ---------------------------------------------------------------- overall
def overview_mock(lang, dark=False):
    zh = lang == 'zh'
    t = {
        'active': '会话 A · 架构方案评审' if zh else 'Session A · Architecture review',
        'wait': '会话 B · 审批：合并 PR' if zh else 'Session B · Approval: merge PR',
        'done': '会话 C · 测试报告' if zh else 'Session C · Test report',
        'run': '● 运行中' if zh else '● Running',
        'waitc': '! 待确认' if zh else '! Waiting',
        'donec': '✓ 已完成' if zh else '✓ Done',
        'ph': '回复 会话 A · 架构方案评审…' if zh else 'Reply to Session A…',
        'ws': '工作区' if zh else 'Workspaces',
        'sessions': '会话' if zh else 'Sessions',
        'split': '◫ 分屏' if zh else '◫ Split',
    }
    sidebar = f'''
      <div class="side">
        <div class="brand"><span class="logo">D</span><span>DSH</span></div>
        <div class="side-new">{'＋ 新会话' if zh else '＋ New Session'}</div>
        <div class="side-head">{t['ws']}</div>
        <div class="side-item active">{'demo-workspace' if zh else 'demo-workspace'}</div>
        <div class="side-head">{t['sessions']}</div>
        <div class="side-item"><span class="dot" style="background:{YELLOW}"></span>{t['active']}</div>
        <div class="side-item"><span class="dot" style="background:{RED}"></span>{t['wait']}</div>
        <div class="side-item"><span class="dot" style="background:{GREEN}"></span>{t['done']}</div>
        <div class="side-item"><span class="dot" style="background:#94a3b8"></span>{'会话 D · 发布说明' if zh else 'Session D · Release notes'}</div>
      </div>'''
    panes = f'''
      <div class="main">
        <div class="crumb">{'工作区 / dsh-session-split' if zh else 'Workspace / dsh-session-split'}</div>
        <div class="splitbtn">{t['split']}</div>
        <div class="panes">
          <div class="col">
            <div class="pane active card" style="flex:1">
              <div class="hdr yellow">{buttons(small=True)}<span class="capsule cy">{t['run']}</span><span class="titletext">{t['active']}</span>{pencil_btn(True)}<span class="spacer"></span>{hist_nav(True)}</div>
              <div class="body"><div class="msg user">{'已定位到聚焦模式实现，准备验证。' if zh else 'Located the focus-mode implementation; ready to verify.'}</div><div class="bar"></div><div class="bar w80"></div><div class="bar w60"></div></div>
              <div class="frame"></div>
            </div>
          </div>
          <div class="col">
            <div class="pane dim" style="flex:1">
              <div class="hdr red">{buttons(small=True)}<span class="capsule cr">{t['waitc']}</span><span class="titletext">{t['wait']}</span>{pencil_btn(True)}<span class="spacer"></span>{hist_nav(True)}</div>
              <div class="body"><div class="msg">{'等待你确认是否合并 PR #42。' if zh else 'Waiting for approval to merge PR #42.'}</div><div class="bar w80"></div></div>
            </div>
            <div class="pane dim" style="flex:1">
              <div class="hdr green">{buttons(small=True)}<span class="capsule cg">{t['donec']}</span><span class="titletext">{t['done']}</span>{pencil_btn(True)}<span class="spacer"></span>{hist_nav(True)}</div>
              <div class="body"><div class="msg">{'42 项测试全部通过。' if zh else 'All 42 tests passed.'}</div><div class="bar w80"></div></div>
            </div>
          </div>
        </div>
        <div class="composer-wrap">
          <div class="dock"><b>{'任务' if zh else 'Tasks'}</b><span>{'1 进行中 · 8 待处理' if zh else '1 running · 8 pending'}</span></div>
          <div class="dock"><b>{'目标' if zh else 'Goal'}</b><span>{'overnight 候选模型评估' if zh else 'overnight candidate evaluation'}</span></div>
          <div class="composer">
            <div class="ph">{t['ph']}</div>
            <div class="crow"><div class="tools"><span class="pill">+</span><span class="pill">{'完全权限' if zh else 'Full access'}</span></div><div class="send">↑</div></div>
          </div>
        </div>
      </div>'''
    return page(dark, sidebar + panes, 620)


# ---------------------------------------------------------------- active focus
def active_focus_mock(lang):
    zh = lang == 'zh'
    inner = f'''
    <div style="position:absolute;left:30px;top:36px;width:470px;height:380px">
      <div class="pane active card" style="height:100%">
        <div class="zoom-hdr yellow" style="height:60px;min-height:60px">{buttons()}<span class="capsule cy">{'● 运行中' if zh else '● Running'}</span><span class="titletext">{'会话 A · 架构方案评审' if zh else 'Session A · Architecture review'}</span>{pencil_btn()}<span class="spacer"></span>{hist_nav()}</div>
        <div class="body" style="padding:16px 18px;font-size:15px"><div class="msg user">{'已定位到激活窗格实现，接下来验证。' if zh else 'Located the active-pane implementation; verifying next.'}</div><div class="bar"></div><div class="bar w80"></div><div class="bar w60"></div></div>
        <div class="frame" style="position:absolute;inset:0;border:3px solid #fff;border-radius:8px;pointer-events:none;z-index:5"></div>
      </div>
    </div>
    <div style="position:absolute;left:530px;top:36px;width:480px;height:380px">
      <div class="pane dim" style="height:100%">
        <div class="hdr" style="height:56px;min-height:56px;padding:0 12px;font-size:18px;gap:10px">{buttons()}<span class="titletext">{'会话 B · 审批：合并 PR' if zh else 'Session B · Approval: merge PR'}</span>{pencil_btn()}<span class="spacer"></span>{hist_nav()}</div>
        <div class="body" style="padding:16px 18px;font-size:15px"><div class="msg">{'等待你确认是否合并 PR #42。' if zh else 'Waiting for approval to merge PR #42.'}</div><div class="bar w80"></div><div class="bar w60"></div></div>
      </div>
    </div>
    {note(1, 30, 452, 470, '激活窗格：整格浮动 + 白框 + 余晖', '整格 z-index 抬升、10px 圆角（Card 8px）、白色边框（Card 3px 含标题）、主题浮起阴影；动态/静态余晖沿边发光。' if zh else 'Active pane: raised z-index, 10px radius (Card 8px), white frame (Card 3px incl. title), theme float shadow; dynamic/static halo glows along the edge.')}
    {point(60, 416)}{leader(180, 452, 60, 416)}
    {note(2, 540, 452, 460, '非激活窗格：灰底弱化', '浅色 #f0f0f3 且 opacity .78；深色 #3a3a40 不透明；与激活格同色对比，余光即可分辨焦点。' if zh else 'Light: #f0f0f3 with opacity .78; dark: #3a3a40 opaque. Gray vs white/black focus makes the active pane obvious in peripheral vision.')}
    {point(760, 416)}{leader(760, 452, 760, 416)}
    '''
    return page(False, inner, 570)


# ---------------------------------------------------------------- header buttons
def header_buttons_mock(lang):
    zh = lang == 'zh'
    inner = f'''
    <div style="position:absolute;left:40px;top:56px;width:960px;height:92px" class="pane active card">
      <div class="zoom-hdr">{buttons()}<span class="titletext">{'会话 A · 架构方案评审' if zh else 'Session A · Architecture review'}</span>{pencil_btn()}<span class="spacer"></span>{hist_nav()}</div>
      <div class="frame" style="position:absolute;inset:0;border:3px solid #fff;border-radius:8px;pointer-events:none;z-index:5"></div>
    </div>
    <div style="position:absolute;left:40px;top:185px;width:960px;font-size:16px;color:#6b7280">{'左侧：放大 / V / +；标题文字后：铅笔重命名；标题过长或窗格缩窄时标题始终显示（省略号截断，不隐藏）；最右：历史进退 + 关闭窗格（三按钮组，与分屏按钮保持间距）' if zh else 'Left: Enlarge / V / +; after title: pencil rename; long titles / narrowed panes always stay visible with an ellipsis (never hidden); far right: history prev/next + close pane (3-button group clears the Split button)'}</div>
    {note(1, 40, 240, 700, '标题栏按钮：放大 / V / + / 铅笔(标题后) / 历史 / 关闭', '放大进入聚焦模式；V 只列真实会话，+ 只列工作区；铅笔紧跟在会话标题文字后；标题过长或窗格缩窄时标题始终显示（省略号截断，不隐藏标题）；最右是历史进退与关闭窗格，距右上角分屏按钮留 10px 组间距。统一 3D 按钮，状态标题栏内自动反色。' if zh else 'Enlarge enters focus; V lists real sessions, + lists workspaces; pencil sits right after the title text; long titles or narrowed panes always stay visible with an ellipsis (never hidden); far right has history prev/next and close pane, keeping a 10px group gap from the Split button. Shared 3D style, auto-inverted on colored headers.')}
    {point(73, 102)}{leader(150, 240, 73, 102)}
    '''
    return page(False, inner, 470)


# ---------------------------------------------------------------- pickers / rename / empty
def session_picker_mock(lang):
    zh = lang == 'zh'
    rows = [
        ('DSH会话分区显示插件分析实现', True, False),
        ('发布流程核对与回归验证', False, False),
        ('本地模型网关不显示内容问题', False, True),
        ('汇报当前任务进展', False, False),
    ] if zh else [
        ('DSH split-view analysis', True, False),
        ('Release checklist review', False, False),
        ('Local model gateway issue', False, True),
        ('Report current progress', False, False),
    ]
    rows_html = ''.join(
        f'<div class="p-item {"active" if cur else ""}">{"<span class=checkmark>✓</span>" if cur else "<span style=width:14px></span>"}<span>{title}</span>{"<span class=other>已在其它格</span>" if other and zh else ("<span class=other>In another pane</span>" if other else "")}</div>'
        for title, cur, other in rows)
    inner = f'''
    <div class="card-ui" style="left:40px;top:36px;width:560px">
      <div class="p-title">{'选择会话' if zh else 'Choose session'}</div>
      <div class="p-search">{'搜索会话' if zh else 'Search sessions'}</div>
      <div class="p-sort"><span>{'排序方式' if zh else 'Sort by'}</span><span class="select">{'会话归属 ▾' if zh else 'Workspace ▾'}</span></div>
      {rows_html}
      <div class="p-clear">{'清空此格' if zh else 'Clear this pane'}</div>
    </div>
    {note(1, 640, 60, 360, 'V 会话选择器：只列真实会话', '过滤已归档 / 子 agent / blank 空白会话；支持搜索、时间/名称/工作区排序；当前格 ✓，其它格提示「已在其它格」，底部清空此格。' if zh else 'Filters archived / subagent / blank sessions; search and Time/Name/Workspace sort; current ✓, other-pane hint, Clear this pane at bottom.')}
    {point(600, 150)}{leader(640, 150, 600, 150)}
    '''
    return page(False, inner, 520)


def workspace_picker_mock(lang):
    zh = lang == 'zh'
    names = ['演示工作区', '文档站', '研究', '工具'] if zh else ['demo-workspace', 'docs-site', 'research', 'tools']
    rows = ''.join(f'<div class="p-item {"active" if i == 0 else ""}"><span>{n}</span><span class="plus">+</span></div>' for i, n in enumerate(names))
    inner = f'''
    <div class="card-ui" style="left:40px;top:36px;width:500px">
      <div class="p-title">{'新建会话' if zh else 'New session'}</div>
      {rows}
    </div>
    {note(1, 600, 70, 400, '+ 工作区选择器：只列工作区', '点击工作区在当前窗格新建或复用空白会话；不会出现会话条目。空白会话不会出现在 V 列表，避免把工作区名当成会话。' if zh else 'Clicking a workspace creates or reuses a blank session in this pane; no session rows. Blank sessions never appear in V, avoiding workspace names posing as sessions.')}
    {point(540, 170)}{leader(600, 170, 540, 170)}
    '''
    return page(False, inner, 430)


def rename_mock(lang):
    zh = lang == 'zh'
    inner = f'''
    <div style="position:absolute;left:40px;top:36px;width:960px;height:72px" class="pane active card">
      <div class="zoom-hdr">{buttons()}<span class="titletext">{'会话 A · 架构方案评审' if zh else 'Session A · Architecture review'}</span>{pencil_btn()}<span class="spacer"></span>{hist_nav()}</div>
    </div>
    <div class="card-ui" style="left:280px;top:150px;width:480px">
      <div class="p-title">{'重命名会话' if zh else 'Rename session'}</div>
      <div class="input" style="background:#eaf1ff;border-color:#8fb0ff">{'会话 A · 架构方案评审' if zh else 'Session A · Architecture review'}</div>
      <div class="actions"><span class="btn">{'取消' if zh else 'Cancel'}</span><span class="btn primary">{'保存' if zh else 'Save'}</span></div>
    </div>
    {note(1, 40, 170, 300, '铅笔：更名（会话标题文字后）', '有会话时显示在会话标题文字之后；标题过长或窗格缩窄时标题始终显示（省略号截断，不隐藏）；弹层预填当前标题、自动聚焦全选；Enter/保存提交，Esc/取消关闭；宿主 session.rename 持久化。' if zh else 'Shown after the session title text when a session exists; long titles or narrowed panes always stay visible with an ellipsis (never hidden); prefilled and selected; Enter/Save commits, Esc/Cancel closes; host session.rename persists.')}
    {point(185, 72)}{leader(120, 170, 185, 72)}
    '''
    return page(False, inner, 470)


def empty_pane_mock(lang):
    zh = lang == 'zh'
    inner = f'''
    <div style="position:absolute;left:40px;top:34px;width:960px;height:250px" class="pane inactive zoom-pane">
      <div class="zoom-hdr" style="background:#f0f0f3">{buttons()}<span class="titletext">{'无会话' if zh else 'No session'}</span><span class="spacer"></span>{hist_nav()}</div>
      <div class="hint" style="height:180px">{'无会话（点' if zh else 'No session (click '}<span class="key">{icon_v()}</span>{'选择或点' if zh else ' to choose or '}<span class="key">{icon_plus()}</span>{'新建会话）' if zh else ' to create a new session)'}</div>
    </div>
    {note(1, 180, 320, 680, '空窗格提示：V / + 是内联按钮', '提示文字为「无会话（点V选择或点+新建会话）」；V、+ 都是 17×17 可点击按钮，分别打开会话选择器与工作区列表。' if zh else 'Hint text “No session (click V to choose or + to create a new session)”; V and + are 17×17 clickable buttons opening the session picker and workspace list.')}
    {point(500, 210)}{leader(500, 320, 500, 210)}
    '''
    return page(False, inner, 480)


# ---------------------------------------------------------------- status
def status_mock(lang):
    zh = lang == 'zh'
    rows = [
        ('yellow', '会话 A', '● 运行中' if zh else '● Running', 'cy', '运行中' if zh else 'Running', ('#ffd400 标题栏 + 深色文字；胶囊 ● 运行中；余晖黄色 #ffd400；2.2s ease-in-out 脉冲。' if zh else 'Header #ffd400 + dark text; capsule ● Running; halo yellow #ffd400; 2.2s ease-in-out pulse.')),
        ('red', '会话 B', '! 待确认' if zh else '! Waiting', 'cr', '待确认（最高优先级）' if zh else 'Waiting (highest priority)', ('#e60012 标题栏 + 白字；胶囊 ! 待确认；余晖红色 #e60012；优先级最高，待确认 > 运行中 > 完成未读。' if zh else 'Header #e60012 + white text; capsule ! Waiting; halo red #e60012; highest priority: Waiting > Running > Done.')),
        ('green', '会话 C', '✓ 已完成' if zh else '✓ Done', 'cg', '已完成未读' if zh else 'Done (unread)', ('#22c55e 标题栏 + 深色文字；胶囊 ✓ 已完成；余晖绿色 #22c55e；读过后状态消失。' if zh else 'Header #22c55e + dark text; capsule ✓ Done; halo green #22c55e; clears after read.')),
    ]
    rows_html = ''
    notes_html = ''
    ys = [36, 154, 272]
    for i, (col, title, cap, capcls, ntitle, nbody) in enumerate(rows):
        y = ys[i]
        rows_html += f'<div class="status-row {col}" style="position:absolute;left:30px;top:{y}px;width:560px">{buttons()}<span class="capsule {capcls}">{cap}</span><span class="titletext">{title}</span>{pencil_btn()}<span class="spacer"></span>{hist_nav()}</div>'
        notes_html += note(i + 1, 650, y - 10, 360, ntitle, nbody)
        notes_html += point(590, y + 41) + leader(650, y + 41, 590, y + 41)
    inner = f'''
    {rows_html}
    {notes_html}
    <div style="position:absolute;left:30px;top:420px;width:560px;font-size:16px;line-height:1.6;color:#6b7280">{'标题栏与胶囊亮度闪烁统一 2.2s ease-in-out，与激活余晖同频；不画整格状态环，避免和白色激活框混淆。' if zh else 'Header/capsule blink share the 2.2s ease-in-out cadence with the active halo; no whole-pane status ring, avoiding confusion with the white active frame.'}</div>
    '''
    return page(False, inner, 500)


# ---------------------------------------------------------------- menu + alert
def split_menu_mock(lang):
    zh = lang == 'zh'
    menu = f'''
    <div class="menu-panel" style="left:320px;top:70px;width:430px">
      <div class="menu-row"><span>{'关闭分屏' if zh else 'Close split'}</span></div>
      <div class="menu-row"><span>{'重置布局' if zh else 'Reset layout'}</span></div>
      <div class="menu-sep"></div>
      <div class="menu-row"><span>{'标题样式' if zh else 'Title style'}</span><span class="select" style="margin-left:auto">{'左侧色条 ▾' if zh else 'Left bar ▾'}</span></div>
      <div class="menu-sep"></div>
      <div class="menu-row title-row"><span>{'激活窗格提醒' if zh else 'Active-pane alert'}</span></div>
      <div class="slider-row"><span>{'静态' if zh else 'Static'}</span><div class="slider gray"><div class="fill"></div><div class="thumb"></div></div><span class="checkbox">✓</span><span>{'动态' if zh else 'Dynamic'}</span></div>
      <div class="menu-sep"></div>
      <div class="menu-row"><span>{'输入框高度' if zh else 'Input height'}</span><div class="slider" style="max-width:130px"><div class="fill"></div><div class="thumb"></div></div><span class="val">140px</span></div>
    </div>'''
    inner = f'''
    <div class="splitbtn" style="left:300px;top:30px;right:auto">{'◫ 分屏' if zh else '◫ Split'}</div>
    {menu}
    {note(1, 40, 150, 250, '分屏菜单', '关闭分屏 / 重置布局 / 标题样式 / 输入框高度（96–420px）；点击外部或 Esc 关闭。激活窗格提醒单独说明。' if zh else 'Close / Reset / Title style / Input height (96–420px); closes on outside click or Esc. Active-pane alert is covered separately.')}
    {point(310, 200)}{leader(290, 200, 310, 200)}
    '''
    return page(False, inner, 460)


def focus_alert_mock(lang):
    zh = lang == 'zh'
    inner = f'''
    <div class="menu-panel" style="left:30px;top:40px;width:520px">
      <div class="menu-row title-row" style="font-size:20px;padding:12px 14px 4px"><span>{'激活窗格提醒' if zh else 'Active-pane alert'}</span></div>
      <div class="slider-row" style="font-size:18px;padding:12px 14px 16px"><span>{'静态' if zh else 'Static'}</span><div class="slider gray"><div class="fill"></div><div class="thumb"></div></div><span class="checkbox" style="width:26px;height:26px;font-size:18px">✓</span><span>{'动态' if zh else 'Dynamic'}</span></div>
      <div style="font-size:15px;line-height:1.5;color:#6b7280;padding:0 14px 12px">{'动态勾选时滑杆禁用；取消动态后静态强度生效' if zh else 'Dynamic checked disables the slider; unchecked uses static strength'}</div>
    </div>
    <div style="position:absolute;left:590px;top:40px;width:400px;height:260px" class="pane active card">
      <div class="zoom-hdr yellow" style="height:56px;min-height:56px;font-size:18px">{buttons()}<span class="capsule cy">{'● 运行中' if zh else '● Running'}</span><span class="titletext">{'会话 A' if zh else 'Session A'}</span>{pencil_btn()}<span class="spacer"></span>{hist_nav()}</div>
      <div class="frame" style="position:absolute;inset:0;border:3px solid #fff;border-radius:8px;pointer-events:none;z-index:5"></div>
    </div>
    {note(1, 30, 300, 500, '静态滑杆 / 动态勾选', '静态滑杆 0–100（默认 50）：50 为中间态 18px 模糊/6px 扩散；0 无余晖；100 最大 36px/12px。动态默认勾选，启用 2.2s ease-in-out 扩张动画并禁用滑杆。' if zh else 'Static slider 0–100 (default 50): 50 = mid 18px blur/6px spread; 0 none; 100 max 36px/12px. Dynamic is checked by default, runs the 2.2s ease-in-out expansion and disables the slider.')}
    {point(280, 180)}{leader(280, 300, 280, 180)}
    {note(2, 590, 330, 400, '余晖颜色与状态', '默认浅色黑 / 深色白；标题状态改为运行中黄 #ffd400 / 待确认红 #e60012 / 已完成绿 #22c55e。' if zh else 'Default black in light / white in dark; status changes it to running yellow #ffd400 / waiting red #e60012 / done green #22c55e.')}
    {point(790, 300)}{leader(790, 330, 790, 300)}
    '''
    return page(False, inner, 520)


# ---------------------------------------------------------------- composer
def composer_mock(lang, dark=False):
    zh = lang == 'zh'
    inner = f'''
    <div class="composer-wrap" style="left:0;right:0;bottom:230px;gap:10px">
      <div class="dock" style="width:700px;height:40px;font-size:15px"><b>{'任务' if zh else 'Tasks'}</b><span>{'1 进行中 · 8 待处理' if zh else '1 running · 8 pending'}</span></div>
      <div class="dock" style="width:700px;height:40px;font-size:15px"><b>{'目标' if zh else 'Goal'}</b><span>{'overnight 候选模型评估' if zh else 'overnight candidate evaluation'}</span></div>
      <div class="dock" style="width:700px;height:40px;font-size:15px"><b>{'队列' if zh else 'Queue'}</b><span>{'排队消息 2 条（展开查看）' if zh else 'Queued messages 2'}</span></div>
      <div class="composer" style="width:700px;height:140px;border-radius:26px;padding:16px 20px">
        <div class="ph" style="font-size:17px">{'回复 会话 A · 架构方案评审…' if zh else 'Reply to Session A…'}</div>
        <div class="crow" style="left:20px;right:20px;bottom:14px"><div class="tools" style="font-size:14px;gap:12px"><span class="pill" style="padding:4px 10px">+</span><span>{'完全权限' if zh else 'Full access'}</span></div><div class="tools" style="font-size:14px"><span>{'DeepSeek-V4 · 256K Low' if zh else 'DeepSeek-V4 · 256K Low'}</span><span class="send" style="width:34px;height:34px">↑</span></div></div>
      </div>
      <div style="width:700px;height:26px;display:flex;align-items:center;justify-content:center;font-size:15px;color:#111827">{'12.4 tok/s · 1.2k tokens · 缓存 88%' if zh else '12.4 tok/s · 1.2k tokens · cache 88%'}</div>
    </div>
    {note(1, 30, 460, 460, '共用输入框 + 整格浮动', '只有激活格显示宿主原生输入框；卡片与上方任务/目标/队列 dock 同色（浅色白 / 深色黑），共用整格浮起阴影；动态余量向上扩展。' if zh else 'Only the active pane shows the native composer; card and task/goal/queue docks share the surface (white in light, black in dark) and whole-card float shadow; dynamic headroom grows upward.')}
    {point(180, 330)}{leader(180, 460, 180, 330)}
    {note(2, 550, 460, 460, '统计/运行信息行', '位于输入卡片下方阴影之上（z-index 1），文字与输入文字同色，不被浮起阴影压暗；聚焦时同理。' if zh else 'Sits above the composer card shadow (z-index 1), text matches input text color and is not dimmed by the shadow; same in focus mode.')}
    {point(760, 417)}{leader(760, 460, 760, 417)}
    '''
    return page(dark, inner, 620)


# ---------------------------------------------------------------- focus mode
def focus_mode_mock(lang):
    zh = lang == 'zh'
    pane = f'''
    <div style="position:absolute;left:30px;top:30px;width:980px;height:640px" class="pane active card">
      <div class="zoom-hdr yellow" style="height:60px;min-height:60px;font-size:20px;padding:0 14px">{buttons(shrink=True)}<span class="capsule cy" style="font-size:15px;padding:3px 12px">{'● 运行中' if zh else '● Running'}</span><span class="titletext">{'会话 A · 架构方案评审' if zh else 'Session A · Architecture review'}</span>{pencil_btn()}<span class="spacer"></span>{hist_nav()}</div>
      <div class="body" style="padding:18px 20px;font-size:16px"><div class="msg user" style="font-size:15px">{'已定位到聚焦模式实现，准备验证。' if zh else 'Located the focus-mode implementation; ready to verify.'}</div><div class="bar"></div><div class="bar w80"></div><div class="bar w60"></div></div>
      <div class="frame" style="position:absolute;inset:0;border:3px solid #fff;border-radius:8px;pointer-events:none;z-index:5"></div>
      <div style="position:absolute;left:50%;bottom:34px;transform:translateX(-50%);width:680px;height:118px;border-radius:24px;background:#fff;box-shadow:var(--float-rim),0 26px 60px rgba(15,23,42,.45),0 10px 24px rgba(15,23,42,.28),0 0 0 1px rgba(15,23,42,.10);padding:14px 18px;z-index:6">
        <div style="font-size:15px;color:#6b7280">{'回复 会话 A · 架构方案评审…' if zh else 'Reply to Session A…'}</div>
        <div style="position:absolute;left:18px;right:18px;bottom:12px;display:flex;justify-content:space-between;align-items:center;font-size:13px;color:#4b5563"><span>{'完全权限' if zh else 'Full access'}</span><span>{'DeepSeek-V4 · 256K Low' if zh else 'DeepSeek-V4 · 256K Low'}</span></div>
      </div>
    </div>'''
    inner = f'''
    <div style="position:absolute;left:0;top:0;right:0;bottom:0;background:#f0f0f3"></div>
    {pane}
    <div class="dimtag" style="left:520px;top:5px">30px</div>
    <div class="dimtag" style="left:520px;top:674px">30px</div>
    {note(1, 60, 180, 330, '放大 / 缩小按钮 + 双击标题栏', '放大后按钮切为四角收拢的缩小图标与「缩小窗格」；双击标题栏放大，聚焦中双击窗格恢复；原位置保留占位。' if zh else 'After enlarging the button becomes inward shrink corners and “Shrink pane”; double-click title bar to enlarge, double-click the focused pane to restore; original slot keeps a placeholder.')}
    {point(58, 60)}{leader(120, 180, 58, 60)}
    {note(2, 650, 180, 330, '四边各留 30px', '以浏览器可视区域为基准：左/右/上各 30px，下边线距可视区域下沿 30px；窗格固定在页面之前，z-index 2000。' if zh else 'Relative to browser viewport: 30px left/right/top, bottom edge 30px above visible bottom; pane is fixed above the page at z-index 2000.')}
    {point(520, 18)}{leader(700, 180, 520, 18)}
    {note(3, 60, 360, 330, '输入框与窗格同帧同步', '输入框按最终聚焦 band 与窗格同帧启动 280ms 同缓动动画；聚焦态卡片切换增强浮起阴影，退出随回位解除；统计行在阴影之上。' if zh else 'Composer moves to the final focused band in the same frame with the same 280ms easing; focused card gets an enhanced float shadow that reverts on exit; stats row sits above the shadow.')}
    {point(300, 520)}{leader(350, 360, 300, 520)}
    '''
    return page(False, inner, 700)


def focus_exit_mock(lang):
    zh = lang == 'zh'
    inner = f'''
    <div style="position:absolute;left:30px;top:30px;right:30px;bottom:30px" class="pane active card">
      <div class="zoom-hdr yellow" style="height:60px;min-height:60px;font-size:20px;padding:0 14px">{buttons(shrink=True)}<span class="capsule cy" style="font-size:15px;padding:3px 12px">{'● 运行中' if zh else '● Running'}</span><span class="titletext">{'会话 A · 架构方案评审' if zh else 'Session A · Architecture review'}</span>{pencil_btn()}<span class="spacer"></span>{hist_nav()}</div>
      <div class="body" style="padding:18px 20px;font-size:16px"><div class="msg user" style="font-size:15px">{'点击非交互空白处或按 Esc 退出聚焦。' if zh else 'Click non-interactive blank space or press Esc to exit focus.'}</div><div class="bar"></div><div class="bar w80"></div></div>
      <div class="frame" style="position:absolute;inset:0;border:3px solid #fff;border-radius:8px;pointer-events:none;z-index:5"></div>
      <div style="position:absolute;left:50%;bottom:34px;transform:translateX(-50%);width:680px;height:100px;border-radius:24px;background:#fff;box-shadow:var(--float-rim),0 26px 60px rgba(15,23,42,.45);padding:12px 18px;z-index:6"><div style="font-size:15px;color:#6b7280">{'回复 会话 A…' if zh else 'Reply to Session A…'}</div></div>
    </div>
    {note(1, 60, 250, 360, '退出方式（非交互区域）', '按 Esc；点击窗格四周 30px 空白外缘；点击输入框周边空白区域；或在聚焦状态下双击窗格（避开输入卡片/可编辑区/按钮/弹层/dock）。' if zh else 'Press Esc; click the 30px outer blank band; click blank area around the composer; or double-click the focused pane (avoiding input card/editable/buttons/popovers/docks).')}
    {point(420, 300)}{leader(420, 250, 300, 320)}
    {note(2, 680, 250, 300, '缩小按钮', '放大后按钮切换为缩小图标与「缩小窗格」；点击即按 280ms 缩回原位置尺寸。' if zh else 'The button becomes the shrink icon and “Shrink pane”; clicking shrinks back to the original rect in 280ms.')}
    {point(58, 60)}{leader(740, 250, 58, 60)}
    '''
    return page(False, inner, 560)


# ---------------------------------------------------------------- split diagrams
def split_add_mock(lang):
    zh = lang == 'zh'
    def stage(x, widths, labels, new_flags):
        w = 230
        boxes = ''
        total = w - 10 * (len(widths) - 1)
        for i, (ratio, label) in enumerate(zip(widths, labels)):
            bw = round(total * ratio)
            boxes += f'<div class="box {"new" if new_flags[i] else ""}" style="width:{bw}px">{label}<span class="sub">{round(ratio*100)}%</span></div>'
        return f'<div class="diagram" style="left:{x}px;top:120px;width:{w}px;height:150px">{boxes}</div>'
    inner = f'''
    <div class="stage-label" style="position:absolute;left:30px;top:42px">{'拖右侧边缘控制点向左到比例 f' if zh else 'Drag right-edge handle left to fraction f'}</div>
    {stage(30, [0.4, 0.6], ['A', 'B'], [False, False])}
    <div class="arrow" style="position:absolute;left:275px;top:170px">→</div>
    <div class="stage-label" style="position:absolute;left:330px;top:42px">{'动画：旧列 × f，右侧新列展开' if zh else 'Animation: old × f, new opens right'}</div>
    {stage(330, [0.24, 0.36, 0.40], ['A', 'B', '新列' if zh else 'New'], [False, False, True])}
    {note(1, 590, 70, 420, '新增列与新增行：同一套压缩策略（最多 6×6=36 格）', '列：拖到 f 时既有列×f 压缩到 [0,f]，右侧追加新列；行：列顶部控制点拖到 f 时顶部新行占 f，既有行×(1-f) 压缩到下方。两者均 280ms ease-out；每列 ≥120px、每行 ≥80px；竖线最多 5 条（6 列）、每列横线最多 5 条（6 行）→ 最多 36 格。' if zh else 'Columns: at f existing columns scale ×f into [0,f], new column opens on right. Rows: dragging a column top handle to f opens the new top row at [0,f], existing rows compress ×(1-f) downward. Both use 280ms ease-out; column ≥120px, row ≥80px; max 5 vertical (6 cols), 5 horizontal per column (6 rows) → up to 36 panes.')}
    {point(420, 120)}{leader(590, 120, 420, 120)}
    '''
    return page(False, inner, 360)


def split_merge_mock(lang):
    zh = lang == 'zh'
    def boxes(x, y, widths, labels):
        total = 220 - 8 * (len(widths) - 1)
        html = ''
        for ratio, label in zip(widths, labels):
            bw = round(total * ratio)
            html += f'<div class="box" style="width:{bw}px">{label}<span class="sub">{round(ratio*100)}%</span></div>'
        return f'<div class="diagram" style="left:{x}px;top:{y}px;width:220px;height:120px">{html}</div>'
    inner = f'''
    <div class="stage-label" style="position:absolute;left:24px;top:28px">{'外缘：外侧列消失 → 剩余两列均分 0.5' if zh else 'Outer edge: outer column gone → remaining two split 0.5'}</div>
    {boxes(24, 70, [0.3, 0.4, 0.3], ['A', 'B', 'C'])}
    <div class="arrow" style="position:absolute;left:252px;top:110px">→</div>
    <div class="diagram" style="left:290px;top:70px;width:220px;height:120px">
      <div class="box" style="width:106px">A<span class="sub">50%</span></div>
      <div class="box" style="width:106px">C<span class="sub">50%</span></div>
    </div>
    {note(1, 560, 44, 450, '外缘消失：剩余两列均分', '左线向左到底 / 右线向右到底，外侧列消失；剩余竖线 280ms ease-out 动画移到 0.5，避免相邻列吃掉全部增量。' if zh else 'Left line dragged fully left / right line fully right removes an outer column; surviving divider animates to 0.5 over 280ms ease-out, so the adjacent column does not swallow all freed space.')}
    {point(520, 120)}{leader(560, 120, 520, 120)}
    <div class="stage-label" style="position:absolute;left:24px;top:270px">{'中间列：两条竖线重合 → 中列空间均分左右' if zh else 'Middle column: dividers coincide → middle space split evenly'}</div>
    {boxes(24, 312, [0.2, 0.5, 0.3], ['A', 'B', 'C'])}
    <div class="arrow" style="position:absolute;left:252px;top:352px">→</div>
    <div class="diagram" style="left:290px;top:312px;width:220px;height:120px">
      <div class="box" style="width:99px">A<span class="sub">45%</span></div>
      <div class="box" style="width:113px">C<span class="sub">55%</span></div>
    </div>
    {note(2, 560, 286, 450, '中间列消失：中列空间均分左右', '两根竖线拖到重合（左线向右 / 右线向左），中间列消失；剩余竖线动画移到两线原位置中点 (v1+v2)/2。本例 0.2/0.7 → 0.45 → 45%/55%。' if zh else 'Dragging the two dividers to coincide (left rightward / right leftward) removes the middle column; surviving divider animates to the midpoint (v1+v2)/2. Example 0.2/0.7 → 0.45 → 45%/55%.')}
    {point(520, 372)}{leader(560, 372, 520, 372)}
    '''
    return page(False, inner, 500)

MOCKS = [
    ('overview-zh', overview_mock('zh', False), 620),
    ('overview-en', overview_mock('en', False), 620),
    ('theme-dark-zh', overview_mock('zh', True), 620),
    ('theme-dark-en', overview_mock('en', True), 620),
    ('active-focus-zh', active_focus_mock('zh'), 570),
    ('active-focus-en', active_focus_mock('en'), 570),
    ('header-buttons-zh', header_buttons_mock('zh'), 470),
    ('header-buttons-en', header_buttons_mock('en'), 470),
    ('session-picker-zh', session_picker_mock('zh'), 520),
    ('session-picker-en', session_picker_mock('en'), 520),
    ('workspace-picker-zh', workspace_picker_mock('zh'), 430),
    ('workspace-picker-en', workspace_picker_mock('en'), 430),
    ('rename-zh', rename_mock('zh'), 470),
    ('rename-en', rename_mock('en'), 470),
    ('empty-pane-zh', empty_pane_mock('zh'), 480),
    ('empty-pane-en', empty_pane_mock('en'), 480),
    ('status-zh', status_mock('zh'), 500),
    ('status-en', status_mock('en'), 500),
    ('split-menu-zh', split_menu_mock('zh'), 460),
    ('split-menu-en', split_menu_mock('en'), 460),
    ('focus-alert-zh', focus_alert_mock('zh'), 520),
    ('focus-alert-en', focus_alert_mock('en'), 520),
    ('composer-zh', composer_mock('zh', False), 700),
    ('composer-en', composer_mock('en', False), 700),
    ('focus-mode-zh', focus_mode_mock('zh'), 640),
    ('focus-mode-en', focus_mode_mock('en'), 640),
    ('focus-exit-zh', focus_exit_mock('zh'), 560),
    ('focus-exit-en', focus_exit_mock('en'), 560),
    ('split-add-zh', split_add_mock('zh'), 500),
    ('split-add-en', split_add_mock('en'), 500),
    ('split-merge-zh', split_merge_mock('zh'), 520),
    ('split-merge-en', split_merge_mock('en'), 520),
]


def validate_leaders(html, name):
    segs = []
    for m in re.finditer(r'class="leader"[^>]*style="left:([-\d.]+)px;top:([-\d.]+)px;width:([-\d.]+)px;transform:rotate\(([-\d.]+)deg\)"', html):
        x1, y1, w, ang = (float(m.group(i)) for i in range(1, 5))
        a = math.radians(ang)
        x2, y2 = x1 + w * math.cos(a), y1 + w * math.sin(a)
        segs.append((x1, y1, x2, y2))
    def orient(ax, ay, bx, by, cx, cy):
        return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    def intersects(a, b):
        ax, ay, bx, by = a; cx, cy, dx, dy = b
        # ignore shared endpoints (within 1px)
        for px, py in ((ax, ay), (bx, by)):
            for qx, qy in ((cx, cy), (dx, dy)):
                if abs(px - qx) < 1 and abs(py - qy) < 1:
                    return False
        o1 = orient(ax, ay, bx, by, cx, cy)
        o2 = orient(ax, ay, bx, by, dx, dy)
        o3 = orient(cx, cy, dx, dy, ax, ay)
        o4 = orient(cx, cy, dx, dy, bx, by)
        return ((o1 > 0) != (o2 > 0)) and ((o3 > 0) != (o4 > 0))
    for i in range(len(segs)):
        for j in range(i + 1, len(segs)):
            if intersects(segs[i], segs[j]):
                raise RuntimeError(f'{name}: leader lines cross: {segs[i]} x {segs[j]}')


def render(name, html, css_width, height):
    validate_leaders(html, name)
    tmp = Path(tempfile.gettempdir()) / f'{name}.html'
    tmp.write_text(f'<!doctype html><html><head><meta charset="utf-8"><style>{CSS}</style></head><body>{html}</body></html>', encoding='utf-8')
    out = OUT / f'{name}.png'
    OUT.mkdir(parents=True, exist_ok=True)
    subprocess.run([
        'google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu',
        '--hide-scrollbars', '--force-device-scale-factor=2',
        f'--window-size={css_width},{height}', f'--screenshot={out}', tmp.as_uri(),
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print('wrote', out)


def main():
    import sys
    wanted = set(sys.argv[1:])
    # remove old screenshot set to avoid stale files in docs/site (only on full run)
    if not wanted:
        for old in OUT.glob('*.png'):
            old.unlink()
    for name, html, height in MOCKS:
        if wanted and name not in wanted:
            continue
        render(name, html, 1040, height)


if __name__ == '__main__':
    main()
