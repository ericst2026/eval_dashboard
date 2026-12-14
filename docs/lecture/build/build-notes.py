"""Render docs/lecture/technical-notes.md to technical-notes.html in the style of docs/site.

    set PYTHONPATH=d:\\cosmos\\eval_dashboard\\.tools\\pylib   (only if `markdown` is not installed)
    python docs/lecture/build/build-notes.py
"""
import html
import re
from pathlib import Path

import markdown

HERE = Path(__file__).resolve().parent
LECTURE = HERE.parent
SRC = LECTURE / "technical-notes.md"
OUT = LECTURE / "technical-notes.html"

text = SRC.read_text(encoding="utf-8")
md = markdown.Markdown(extensions=["tables", "fenced_code", "toc", "sane_lists"],
                       extension_configs={"toc": {"permalink": False}})
body = md.convert(text)
body = re.sub(r"<table>", '<div class="table-wrap"><table>', body)
body = body.replace("</table>", "</table></div>")

# sidebar from the h2 headings
links = []
for tok in md.toc_tokens:
    if tok["level"] == 1:
        for child in tok["children"]:
            links.append((child["id"], child["name"]))
    elif tok["level"] == 2:
        links.append((tok["id"], tok["name"]))


def short(name: str) -> str:
    name = html.unescape(name)
    m = re.match(r"Slide (\d+) — (.*)", name)
    return f"{m.group(1)}. {m.group(2)}" if m else name


groups = [("Introduction", 1, 1), ("Part 1 · Overview", 2, 7), ("Part 2 · Metrics & benchmarks", 8, 17),
          ("Part 3 · eval_project & eval_dashboard", 18, 26), ("Part 4 · Trends & state of the art", 27, 34), ("Closing", 35, 35)]
side = []
appendix = []
for gname, lo, hi in groups:
    items = []
    for anchor, name in links:
        m = re.match(r"Slide (\d+)", html.unescape(name))
        if m and lo <= int(m.group(1)) <= hi:
            items.append(f'    <a href="#{anchor}">{html.escape(short(name))}</a>')
    side.append(f'  <div class="group"><div class="group-title">{gname}</div>\n' + "\n".join(items) + "\n  </div>")
for anchor, name in links:
    if html.unescape(name).startswith("Appendix"):
        appendix.append(f'    <a href="#{anchor}">{html.escape(html.unescape(name))}</a>')
side.append('  <div class="group"><div class="group-title">Appendix</div>\n' + "\n".join(appendix) + "\n  </div>")

page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lecture technical notes · eval_dashboard</title>
<meta name="description" content="Companion to the lecture 'Building an LLM evaluation system': per-slide technical background, problems solved in evalkit and eval_dashboard, formulas and glossary.">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='6' fill='%231668dc'/%3E%3Cpath d='M7 17V12M12 17V7M17 17v-7' stroke='white' stroke-width='2.4' stroke-linecap='round'/%3E%3C/svg%3E">
<script>try{{var t=localStorage.getItem('docs-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}}catch(e){{}}</script>
<link rel="stylesheet" href="../site/assets/style.css">
<style>
  .layout, .content, .content > .inner {{ min-width: 0; max-width: 100%; }}
  .content > .inner {{ overflow-wrap: anywhere; }}
  .content .table-wrap {{ max-width: 100%; overflow-x: auto; }}
  .content pre {{ white-space: pre-wrap; overflow-wrap: anywhere; }}
  .content td, .content th {{ overflow-wrap: anywhere; }}
  .content code {{ overflow-wrap: anywhere; }}
</style>
</head>
<body>
<header class="site-header">
  <button class="icon-btn menu-btn" id="menu-btn" type="button" aria-label="Open the section menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  <a class="brand" href="../site/index.html"><svg viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="6" fill="currentColor"/><path d="M7 17V12M12 17V7M17 17v-7" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>eval_dashboard <small>docs</small></a>
  <nav class="top-nav" aria-label="Main">
    <a href="../site/index.html">Home</a>
    <a href="../site/user-guide.html">User guide</a>
    <a href="../site/developer-guide.html">Developer guide</a>
    <a href="technical-notes.html" aria-current="page">Lecture notes</a>
    <a href="lecture-script.html">Lecture script</a>
  </nav>
  <div class="header-spacer"></div>
  <button class="icon-btn" id="theme-btn" type="button" aria-label="Change theme"></button>
</header>

<div class="layout">
<nav class="sidebar" aria-label="Lecture sections">
{chr(10).join(side)}
</nav>
<main class="content">
<div class="inner">
<p class="eyebrow">Lecture companion · deck: <a href="llm-evaluation-lecture.pptx">llm-evaluation-lecture.pptx</a> · script: <a href="lecture-script.html">lecture-script.html</a></p>
{body}
</div>
</main>
</div>
<script src="../site/assets/site.js"></script>
</body>
</html>
"""
OUT.write_text(page, encoding="utf-8")
print("wrote", OUT, len(page), "bytes;", len(links), "sections")
