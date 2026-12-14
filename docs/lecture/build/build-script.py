"""Build docs/lecture/lecture-script.md and lecture-script.html from build/slides.json
(written by build-deck.js, so the script and the deck's speaker notes are the same text).

    python docs/lecture/build/build-script.py
"""
import html
import json
import re
from pathlib import Path

import markdown

HERE = Path(__file__).resolve().parent
LECTURE = HERE.parent
slides = json.loads((HERE / "slides.json").read_text(encoding="utf-8"))


def mmss(minutes: float) -> str:
    sec = round(minutes * 60)
    return f"{sec // 60}:{sec % 60:02d}"


total = sum(s["minutes"] for s in slides)
words = sum(len(s["notes"].split()) for s in slides)
parts = []
for s in slides:
    if not parts or parts[-1][0] != s["part"]:
        parts.append([s["part"], 0.0, s["n"], s["n"]])
    parts[-1][1] += s["minutes"]
    parts[-1][3] = s["n"]

md = ["# Lecture script — Building an LLM evaluation system", ""]
md.append(f"Full spoken commentary for the deck `llm-evaluation-lecture.pptx`: {len(slides)} slides, "
          f"planned length **{mmss(total)}** (about {words:,} words of commentary, ≈ 150 words per minute). "
          "The text below is identical to the speaker notes in the deck. For every slide: number and title, "
          "planned time and start time, what to say, and the transition to the next slide. Technical background, "
          "file paths and sources for every slide are in `technical-notes.md` / `technical-notes.html`.")
md.append("")
md.append("## Timing overview")
md.append("")
md.append("| Part | Slides | Time |")
md.append("|---|---|---|")
for p, m, a, b in parts:
    md.append(f"| {p} | {a}–{b} | {mmss(m)} |")
md.append(f"| **Total** | 1–{len(slides)} | **{mmss(total)}** |")
md.append("")
md.append("Delivery tips: speak to the slide's single message first, then the details; the worked examples in Part 2 "
          "are meant to be recomputed aloud; in Part 4 always read the source and setting line under the chart, on slide 35 point out that the 2026 frontier reports different benchmarks, and on slides 39–40 be explicit about what our system cannot run; "
          "keep Q&A to the time left after slide 41.")
md.append("")
t = 0.0
current = None
for s in slides:
    if s["part"] != current:
        current = s["part"]
        md.append("---")
        md.append("")
    md.append(f"## Slide {s['n']} — {s['title']}")
    md.append("")
    md.append(f"*{s['part']} · planned {mmss(s['minutes'])} · starts at {mmss(t)}*")
    md.append("")
    md.append("**Say:**")
    md.append("")
    for para in s["notes"].split("\n\n"):
        md.append(para.strip())
        md.append("")
    if s["transition"]:
        md.append(f"**Transition →** {s['transition']}")
        md.append("")
    t += s["minutes"]
md.append(f"*End of script — total planned time {mmss(total)}.*")
text = "\n".join(md) + "\n"
(LECTURE / "lecture-script.md").write_text(text, encoding="utf-8")

conv = markdown.Markdown(extensions=["tables", "toc", "sane_lists"])
body = conv.convert(text)
body = body.replace("<table>", '<div class="table-wrap"><table>').replace("</table>", "</table></div>")
groups = {}
for tok in conv.toc_tokens[0]["children"] if conv.toc_tokens and conv.toc_tokens[0]["level"] == 1 else conv.toc_tokens:
    m = re.match(r"Slide (\d+)", html.unescape(tok["name"]))
    if m:
        part = slides[int(m.group(1)) - 1]["part"]
        groups.setdefault(part, []).append((tok["id"], html.unescape(tok["name"]).replace("Slide ", "", 1)))
side = ['  <div class="group"><div class="group-title">Overview</div>\n    <a href="#timing-overview">Timing overview</a>\n  </div>']
for part, items in groups.items():
    side.append(f'  <div class="group"><div class="group-title">{html.escape(part)}</div>\n'
                + "\n".join(f'    <a href="#{a}">{html.escape(n)}</a>' for a, n in items) + "\n  </div>")

page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lecture script · eval_dashboard</title>
<meta name="description" content="Spoken commentary, timing and transitions for every slide of the lecture 'Building an LLM evaluation system'.">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='6' fill='%231668dc'/%3E%3Cpath d='M7 17V12M12 17V7M17 17v-7' stroke='white' stroke-width='2.4' stroke-linecap='round'/%3E%3C/svg%3E">
<script>try{{var t=localStorage.getItem('docs-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}}catch(e){{}}</script>
<link rel="stylesheet" href="../site/assets/style.css">
<style>
  .layout, .content, .content > .inner {{ min-width: 0; max-width: 100%; }}
  .content > .inner {{ overflow-wrap: anywhere; }}
  .content .table-wrap {{ max-width: 100%; overflow-x: auto; }}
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
    <a href="technical-notes.html">Lecture notes</a>
    <a href="lecture-script.html" aria-current="page">Lecture script</a>
  </nav>
  <div class="header-spacer"></div>
  <button class="icon-btn" id="theme-btn" type="button" aria-label="Change theme"></button>
</header>
<div class="layout">
<nav class="sidebar" aria-label="Slides">
{chr(10).join(side)}
</nav>
<main class="content">
<div class="inner">
<p class="eyebrow">Lecture script · deck: <a href="llm-evaluation-lecture.pptx">llm-evaluation-lecture.pptx</a> · notes: <a href="technical-notes.html">technical-notes.html</a></p>
{body}
</div>
</main>
</div>
<script src="../site/assets/site.js"></script>
</body>
</html>
"""
(LECTURE / "lecture-script.html").write_text(page, encoding="utf-8")
print("script:", len(slides), "slides,", mmss(total), ",", words, "words")
