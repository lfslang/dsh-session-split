#!/usr/bin/env python3
"""Build the standalone DSH分屏插件 / DSH Split View website from the READMEs.

Outputs `site/`: Chinese landing at /, English landing at /en/, raw Markdown
under /docs/, images under /images/, LICENSE and icon. The site is static and
published as a static website.
"""
import html
import json
import re
import shutil
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site"
PKG = json.loads((ROOT / "package.json").read_text())

CSS = """
:root{
  --blue:#4176e6; --ink:#111827; --muted:#6b7280; --line:#e5e7eb;
  --bg:#f5f7fb; --card:#ffffff; --code:#f3f4f6;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;
  line-height:1.75;font-size:16px}
a{color:var(--blue);text-decoration:none}
a:hover{text-decoration:underline}
.top{position:sticky;top:0;z-index:20;background:rgba(255,255,255,.92);
  backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.top .inner{max-width:1120px;margin:0 auto;padding:12px 22px;display:flex;
  align-items:center;gap:14px;flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink);font-weight:800;letter-spacing:.2px}
.brand img{width:30px;height:30px;border-radius:8px}
.brand .sub{font-weight:500;color:var(--muted);font-size:12.5px;margin-left:4px}
.nav{margin-left:auto;display:flex;align-items:center;gap:14px;font-size:13.5px;flex-wrap:wrap}
.nav a{color:#374151;padding:5px 8px;border-radius:7px}
.nav a:hover{background:#eef2ff;color:var(--blue);text-decoration:none}
.nav a.active{background:#e8efff;color:var(--blue);font-weight:600}
main{max-width:1120px;margin:0 auto;padding:26px 22px 40px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;
  padding:30px 38px;box-shadow:0 8px 28px rgba(15,23,42,.06)}
.meta{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px;font-size:12px}
.meta span{background:#eef2ff;color:#3157bd;border:1px solid #dbe4ff;
  border-radius:999px;padding:3px 10px}
article.md>:first-child{margin-top:0}
article.md h1{font-size:30px;line-height:1.3;margin:0 0 12px;letter-spacing:-.3px}
article.md h2{font-size:21px;margin:34px 0 12px;padding-top:14px;border-top:1px solid var(--line)}
article.md h3{font-size:17px;margin:24px 0 8px}
article.md p{margin:10px 0}
article.md ul,article.md ol{padding-left:24px;margin:8px 0}
article.md li{margin:5px 0}
article.md img{max-width:100%;height:auto;border-radius:12px;border:1px solid var(--line);
  background:#fff;box-shadow:0 6px 18px rgba(15,23,42,.07);display:block;margin:14px 0}
article.md img[alt*="License"],article.md img[alt*="DSH"],article.md img[alt*="tests"]{
  display:inline-block;height:20px;border:0;border-radius:4px;box-shadow:none;margin:0 4px 0 0;background:transparent}
article.md table{border-collapse:collapse;width:100%;margin:14px 0;font-size:14px;display:block;overflow-x:auto}
article.md th,article.md td{border:1px solid var(--line);padding:7px 10px;text-align:left;vertical-align:top}
article.md th{background:#f8fafc}
article.md code{background:var(--code);padding:1px 5px;border-radius:5px;font-size:.92em;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
article.md pre{background:#0f172a;color:#e2e8f0;padding:14px 16px;border-radius:10px;
  overflow-x:auto;font-size:13.5px;line-height:1.55}
article.md pre code{background:transparent;padding:0;color:inherit}
article.md blockquote{margin:14px 0;padding:8px 14px;border-left:3px solid var(--blue);
  background:#f8faff;color:#374151;border-radius:0 8px 8px 0}
footer{max-width:1120px;margin:0 auto;padding:0 22px 34px;color:var(--muted);font-size:12.5px;
  display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
footer a{color:var(--muted)}
@media (max-width:640px){
  .card{padding:20px 16px;border-radius:12px}
  main{padding:16px 12px 28px}
  article.md h1{font-size:24px}
  article.md h2{font-size:19px}
  .nav{font-size:12.5px;gap:8px}
}
"""

TEMPLATE = """<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<style>{css}</style>
</head>
<body>
<header class="top"><div class="inner">
  <a class="brand" href="{home}"><img src="/icon.svg" alt="DSH Split View"><span>{brand}</span><span class="sub">{sub}</span></a>
  <nav class="nav">
    <a class="{zh_active}" href="/">中文</a>
    <a class="{en_active}" href="/en/">English</a>
    <a href="/docs/README.zh.md">中文 Markdown</a>
    <a href="/docs/README.md">English Markdown</a>
    <a href="/guide/">新手指南</a>
    <a href="/version-log/">版本日志</a>
  </nav>
</div></header>
<main>
  <div class="meta">
    <span>v{version}</span><span>MIT License</span><span>DSH 0.2.2-rc.5</span><span>npm: dsh-session-split</span>
  </div>
  <div class="card"><article class="md">{body}</article></div>
</main>
<footer>
  <span>DSH分屏插件 · DSH Split View · v{version} · MIT</span>
  <span><a href="{home}">{home_label}</a> · <a href="{raw}">{raw_label}</a> · <a href="/LICENSE">LICENSE</a></span>
</footer>
</body>
</html>
"""


def render_markdown(path: Path, lang: str) -> str:
    text = path.read_text()
    if lang == "zh":
        text = text.replace("[English](README.md) | 中文\n", "")
    else:
        text = text.replace("[中文](README.zh.md) | English\n", "")
    text = text.replace("docs/images/", "/images/")
    text = text.replace("](LICENSE)", "](/LICENSE)")
    text = text.replace("](GUIDE.zh.md)", "](/guide/)")
    text = text.replace("](VERSION_LOG.md)", "](/version-log/)")
    md = markdown.Markdown(extensions=["tables", "fenced_code", "sane_lists", "nl2br"])
    body = md.convert(text)
    # 文档页图片懒加载/异步解码：每页 17–21 张 2K 标注图，避免多标签恢复时同时解码导致 Safari 高 CPU/内存
    body = re.sub(r'<img ', '<img loading="lazy" decoding="async" ', body)
    # 补 width/height（CSS 仍 max-width:100%;height:auto）：加载前占位，避免 20 张大图导致布局抖动/重排
    def _img_size(m):
        tag = m.group(0)
        if 'width=' in tag and 'height=' in tag:
            return tag
        sm = re.search(r'src="(/images/[^"]+)"', tag)
        if not sm:
            return tag
        fp = ROOT / "docs" / "images" / sm.group(1).split("/")[-1]
        if not fp.exists():
            return tag
        try:
            from PIL import Image
            with Image.open(fp) as im:
                w, h = im.size
        except Exception:
            return tag
        return tag[:-1] + f' width="{w}" height="{h}">'
    body = re.sub(r'<img\b[^>]*>', _img_size, body)
    # The README title is already shown as the page heading; keep it inside the article.
    return body


def page(lang: str) -> str:
    zh = lang == "zh"
    title = "DSH分屏插件 · DSH Split View" if zh else "DSH Split View · DSH分屏插件"
    desc = ("DSH分屏插件：DSH 多会话分屏、注意力管理与任务监控；共用输入框、状态标题栏、V 形 3D 下拉按钮。"
            if zh else "DSH Split View: multi-session split view, attention management and task monitoring for DeepSeek Harness; one shared composer and status-coloured title bars.")
    body = render_markdown(ROOT / ("README.zh.md" if zh else "README.md"), lang)
    return TEMPLATE.format(
        lang="zh-CN" if zh else "en",
        title=html.escape(title), desc=html.escape(desc), css=CSS,
        body=body,
        home="/" if zh else "/en/",
        brand="DSH分屏插件" if zh else "DSH Split View",
        sub="DSH Split View" if zh else "DSH分屏插件",
        zh_active="active" if zh else "", en_active="active" if not zh else "",
        version=PKG["version"],
        home_label="首页" if zh else "Home",
        raw="/docs/README.zh.md" if zh else "/docs/README.md",
        raw_label="原始 Markdown" if zh else "Raw Markdown",
    )


def version_log_page() -> str:
    title = "DSH分屏插件 · 版本迭代日志"
    desc = "DSH分屏插件 v0.1.0–v0.3.86 全部版本更新内容、迭代主线与发布说明。"
    body = render_markdown(ROOT / "VERSION_LOG.md", "zh")
    body = body.replace('href="README.zh.md"', 'href="/"').replace('href="CHANGELOG.md"', 'href="/docs/CHANGELOG.md"')
    return TEMPLATE.format(
        lang="zh-CN",
        title=html.escape(title), desc=html.escape(desc), css=CSS,
        body=body,
        home="/",
        brand="DSH分屏插件",
        sub="DSH Split View",
        zh_active="", en_active="",
        version=PKG["version"],
        home_label="首页",
        raw="/docs/VERSION_LOG.md",
        raw_label="原始 Markdown",
    )


def guide_page() -> str:
    title = "DSH分屏插件 · 新手上手指南"
    desc = "从安装、启用、选会话、分屏与合并、状态提醒、共用输入框到聚焦模式的新人完整教程。"
    body = render_markdown(ROOT / "GUIDE.zh.md", "zh")
    body = body.replace('href="README.zh.md"', 'href="/"').replace('href="CHANGELOG.md"', 'href="/docs/CHANGELOG.md"')
    return TEMPLATE.format(
        lang="zh-CN",
        title=html.escape(title), desc=html.escape(desc), css=CSS,
        body=body,
        home="/",
        brand="DSH分屏插件",
        sub="DSH Split View",
        zh_active="", en_active="",
        version=PKG["version"],
        home_label="首页",
        raw="/docs/GUIDE.zh.md",
        raw_label="原始 Markdown",
    )


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "en").mkdir(parents=True)
    (OUT / "guide").mkdir()
    (OUT / "version-log").mkdir()
    (OUT / "docs").mkdir()
    (OUT / "images").mkdir()
    (OUT / "index.html").write_text(page("zh"))
    (OUT / "en" / "index.html").write_text(page("en"))
    (OUT / "guide" / "index.html").write_text(guide_page())
    (OUT / "version-log" / "index.html").write_text(version_log_page())
    shutil.copy2(ROOT / "README.zh.md", OUT / "docs" / "README.zh.md")
    shutil.copy2(ROOT / "README.md", OUT / "docs" / "README.md")
    shutil.copy2(ROOT / "GUIDE.zh.md", OUT / "docs" / "GUIDE.zh.md")
    shutil.copy2(ROOT / "CHANGELOG.md", OUT / "docs" / "CHANGELOG.md")
    shutil.copy2(ROOT / "VERSION_LOG.md", OUT / "docs" / "VERSION_LOG.md")
    shutil.copy2(ROOT / "LICENSE", OUT / "LICENSE")
    shutil.copy2(ROOT / "icon.svg", OUT / "icon.svg")
    for img in (ROOT / "docs" / "images").glob("*.png"):
        shutil.copy2(img, OUT / "images" / img.name)
    # design 文档页及其独立图片资源（从内嵌 base64 提取；站点外链接 /design-art/*）
    if (ROOT / "docs" / "design-art").is_dir():
        shutil.copytree(ROOT / "docs" / "design-art", OUT / "design-art")
    if (ROOT / "design.html").exists():
        shutil.copy2(ROOT / "design.html", OUT / "design.html")
    print("built", OUT)


if __name__ == "__main__":
    main()
