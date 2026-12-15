// Builds docs/projects-lecture/eval-projects-lecture-v2.pptx (lecture on eval_project + eval_dashboard, v2)
// and build/slides.json (titles, parts, timing, speaker notes, transitions; used by build-script.py).
//   python docs/projects-lecture/build/sota.py            (state-of-the-art data -> build/sota.json)
//   NODE_PATH=<eval_dashboard>\.tools\lecture-node\node_modules  node docs\projects-lecture\build\build-lecture.js
//   LECTURE_OUT=<file.pptx> writes the deck elsewhere; slides.json is always rewritten
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const { applyTheme } = require(process.env.PPTX_SKILL_DIR
  ? path.join(process.env.PPTX_SKILL_DIR, "scripts", "apply_theme.js")
  : path.join(__dirname, "..", "..", "lecture", "build", "vendor", "apply_theme.js"));

const OUT = process.env.LECTURE_OUT ? path.resolve(process.env.LECTURE_OUT) : path.resolve(__dirname, "..", "eval-projects-lecture-v2.pptx");
const IMG = path.resolve(__dirname, "..", "..", "training", "build", "img"); // dashboard screenshots (2026-12-01)
const SOTA = JSON.parse(fs.readFileSync(path.join(__dirname, "sota.json"), "utf8"));
const FRONTIER = JSON.parse(fs.readFileSync(path.join(__dirname, "frontier.json"), "utf8")); // newest models x shared benchmarks (sota.py)

const THEME = {
  name: "Eval Projects Lecture",
  headFontFace: "Cambria",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "1B2A33", lt1: "FFFFFF", dk2: "123B4A", lt2: "EDF3F4",
    accent1: "0F7C80", accent2: "E3A13B", accent3: "C5523F", accent4: "4E8F5A",
    accent5: "5A6F7D", accent6: "7A5BA6", hlink: "0F7C80", folHlink: "5A6F7D",
  },
};
const HEX = THEME.colors;
const GREY = "A9B6BD"; // closed models in charts
const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = "eval_project and eval_dashboard: purpose, architecture, benchmarks, workflow, analysis, state of the art";
pres.subject = "Lecture v2 on the evaluation projects";
pres.author = "eval_dashboard";
const C = pres.SchemeColor;
const SH = pres.shapes;
const FOOT = "eval_project + eval_dashboard · lecture v2";
const FORM = "Cambria Math";

pres.defineSlideMaster({
  title: "TITLE_DARK",
  background: { color: HEX.dk2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.7, y: 0.9, w: 6.5, h: 2.4, fontSize: 40, bold: true, color: C.background1, fontFace: "Cambria", valign: "bottom", align: "left", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.7, y: 3.5, w: 6.3, h: 1.5, fontSize: 20, color: C.background2, valign: "top", margin: 0 }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "CONTENT",
  background: { color: "FFFFFF" },
  margin: [0.5, 0.6, 0.6, 0.6],
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.62, w: 12.1, h: 0.75, fontSize: 30, bold: true, color: C.text2, fontFace: "Cambria", valign: "middle", align: "left", margin: 0 }, text: "" } },
    { text: { text: FOOT, options: { x: 0.6, y: 7.02, w: 6, h: 0.3, fontSize: 11, color: C.accent5, margin: 0 } } },
  ],
  slideNumber: { x: 12.1, y: 7.02, w: 0.6, h: 0.3, fontSize: 11, color: HEX.accent5, align: "right" },
});
pres.defineSlideMaster({
  title: "DARK",
  background: { color: HEX.dk2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.62, w: 12.1, h: 0.75, fontSize: 30, bold: true, color: C.background1, fontFace: "Cambria", valign: "middle", align: "left", margin: 0 }, text: "" } },
  ],
  slideNumber: { x: 12.1, y: 7.02, w: 0.6, h: 0.3, fontSize: 11, color: "B8CBD1", align: "right" },
});

// ---------------------------------------------------------------- helpers
const META = [];
let currentSection = "";
function section(t) { currentSection = t; pres.addSection({ title: t }); }
function T(s, text, o) { s.addText(text, Object.assign({ margin: 0, isTextBox: true, color: C.text1, fontSize: 18, valign: "top" }, o)); }
function chip(s, text, dark) {
  const w = 0.45 + text.length * 0.1;
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 0.6, y: 0.22, w, h: 0.34, rectRadius: 0.17, fill: { color: dark ? C.accent1 : C.background2 }, line: { color: dark ? C.accent1 : C.background2 }, objectName: "part label" });
  T(s, text, { x: 0.6, y: 0.22, w, h: 0.34, fontSize: 12, bold: true, charSpacing: 1, color: dark ? C.background1 : C.accent1, align: "center", valign: "middle" });
}
function slide(meta, master = "CONTENT") {
  const s = pres.addSlide({ masterName: master, sectionTitle: currentSection });
  s.addText(meta.title, { placeholder: "title" });
  if (meta.label) chip(s, meta.label, master === "DARK");
  s.addNotes(meta.notes + (meta.transition ? "\n\nTransition: " + meta.transition : ""));
  META.push({ n: META.length + 1, part: meta.part, title: meta.title, minutes: meta.minutes, notes: meta.notes, transition: meta.transition || "" });
  return s;
}
function circleNum(s, x, y, d, label, color, fs = 16) {
  s.addShape(SH.OVAL, { x, y, w: d, h: d, fill: { color }, line: { color } });
  T(s, String(label), { x, y, w: d, h: d, fontSize: fs, bold: true, color: C.background1, align: "center", valign: "middle" });
}
function panel(s, x, y, w, h, fill = C.background2, line) {
  s.addShape(SH.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.08, fill: { color: fill }, line: { color: line || fill, width: line ? 1.25 : 1 } });
}
function box(s, x, y, w, h, text, o = {}) {
  const fill = o.fill || C.background2;
  s.addShape(SH.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.06, fill: { color: fill }, line: { color: o.line || fill, width: 1 } });
  T(s, text, { x: x + 0.1, y, w: w - 0.2, h, fontSize: o.fs || 15, bold: !!o.bold, color: o.color || C.text1, align: o.align || "center", valign: "middle" });
}
function arrow(s, x1, y1, x2, y2, color = HEX.accent5, width = 2) {
  const o = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), line: { color, width, endArrowType: "triangle" } };
  if (x2 < x1) o.flipH = true;
  if (y2 < y1) o.flipV = true;
  s.addShape(SH.LINE, o);
}
function table(s, header, rows, o = {}) {
  const fs = o.fs || 14;
  const hdr = header.map((t) => ({ text: t, options: { bold: true, color: HEX.lt1, fill: { color: HEX.dk2 }, fontSize: fs } }));
  const body = rows.map((r, i) => r.map((t, j) => {
    const cell = typeof t === "object" && t !== null ? t : { text: String(t) };
    return { text: cell.text, options: Object.assign({ fontSize: fs, color: HEX.dk1, fill: { color: i % 2 ? HEX.lt1 : HEX.lt2 }, bold: (o.boldCol ?? 0) === j, fontFace: (o.monoCol === j) ? "Courier New" : undefined, align: (o.right || []).includes(j) ? "right" : "left" }, cell.options || {}) };
  }));
  s.addTable([hdr, ...body], { x: o.x ?? 0.6, y: o.y ?? 1.55, w: o.w ?? 12.1, colW: o.colW, border: { type: "solid", pt: 0.75, color: "D2DEE1" }, valign: "middle", margin: [0.03, 0.07, 0.03, 0.07], rowH: o.rowH, autoPage: false });
}
const SIZES = {};
function pngSize(file) {
  if (!SIZES[file]) { const b = fs.readFileSync(path.join(IMG, file)); SIZES[file] = { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; }
  return SIZES[file];
}
function shot(s, file, x, y, maxW, maxH, alt) {
  const { w: pw, h: ph } = pngSize(file);
  let w = maxW, h = maxW * ph / pw;
  if (h > maxH) { h = maxH; w = maxH * pw / ph; }
  const ox = x + (maxW - w);
  s.addShape(SH.ROUNDED_RECTANGLE, { x: ox - 0.06, y: y - 0.06, w: w + 0.12, h: h + 0.12, rectRadius: 0.06, fill: { color: "FFFFFF" }, line: { color: "C9D6DA", width: 1 },
    shadow: { type: "outer", color: "1B2A33", opacity: 0.18, blur: 6, offset: 2, angle: 90 }, objectName: "screenshot frame" });
  s.addImage({ path: path.join(IMG, file), x: ox, y, w, h, altText: alt || file });
}
function steps(s, items, x, y, w, o = {}) {
  const gap = o.gap || 0.98;
  items.forEach(([h, b], i) => {
    const yy = y + i * gap;
    circleNum(s, x, yy + 0.03, 0.46, o.start ? o.start + i : i + 1, o.color || C.accent1, 15);
    T(s, [{ text: h, options: { bold: true, color: C.text2, breakLine: true } }, { text: b, options: { fontSize: o.bfs || 15 } }], { x: x + 0.65, y: yy - 0.04, w: w - 0.65, h: gap - 0.05, fontSize: o.hfs || 17 });
  });
}
function code(s, text, x, y, w, h, fs = 14) {
  panel(s, x, y, w, h, C.text2);
  T(s, text, { x: x + 0.22, y: y + 0.12, w: w - 0.44, h: h - 0.24, fontSize: fs, color: C.background1, fontFace: "Courier New", valign: "middle" });
}
function formula(s, x, y, w, h, label, expr, o = {}) {
  panel(s, x, y, w, h, C.text2);
  T(s, label, { x: x + 0.2, y: y + 0.1, w: w - 0.4, h: 0.32, fontSize: 14, bold: true, color: C.accent2 });
  T(s, expr, { x: x + 0.2, y: y + 0.45, w: w - 0.4, h: h - 0.55, fontSize: o.fs || 18, color: C.background1, fontFace: FORM, valign: "middle", objectName: o.eq ? "eq:" + o.eq : undefined });
}
function card(s, x, y, w, h, head, body, o = {}) {
  panel(s, x, y, w, h, o.fill || C.background2);
  T(s, head, { x: x + 0.2, y: y + 0.14, w: w - 0.4, h: 0.45, fontSize: o.hfs || 18, bold: true, color: o.hcolor || C.text2, fontFace: "Cambria" });
  T(s, body, { x: x + 0.2, y: y + 0.62, w: w - 0.4, h: h - 0.72, fontSize: o.fs || 14, color: o.color || C.text1 });
}
const chartText = { catAxisLabelColor: HEX.dk1, valAxisLabelColor: HEX.accent5, catAxisLabelFontSize: 11, valAxisLabelFontSize: 11, catAxisLabelFontFace: "+mn-lt", valAxisLabelFontFace: "+mn-lt" };

const P = {
  1: "PART 1 · PURPOSE AND SCOPE", 2: "PART 2 · STRUCTURE AND COMPONENTS", 3: "PART 3 · BENCHMARKS AND METRICS",
  4: "PART 4 · EXECUTION WORKFLOW", 5: "PART 5 · ANALYZING RESULTS", 6: "PART 6 · STATE OF THE ART",
};

// =================================================================== 1. Title + agenda
section("Introduction");
{
  const meta = { part: "Introduction", title: "eval_project and eval_dashboard", minutes: 0.75,
    notes: `Good afternoon. This lecture is about our two evaluation projects: eval_project, the Python toolkit we call evalkit, and eval_dashboard, the web platform built on top of it.

It has six parts. First, why the projects exist and what they cover. Second, how they are structured and what each component does. Third, the benchmarks and the metrics you can use with them. Fourth, the execution workflow — what happens from the moment you start an evaluation until the result is in the database. Fifth, the methods for analyzing results: confidence intervals, paired comparisons, checkpoint tracking and comparisons with published models. And sixth, the state of the art: what the best published models score today on fifteen benchmarks, with a table and a chart for each.`,
    transition: "Let's start with the purpose: why do we need an evaluation system at all?" };
  const s = pres.addSlide({ masterName: "TITLE_DARK", sectionTitle: currentSection });
  s.addText(meta.title, { placeholder: "title" });
  s.addText("Purpose, architecture, benchmarks, workflow and analysis — and where the state of the art stands", { placeholder: "body" });
  s.addNotes(meta.notes + "\n\nTransition: " + meta.transition);
  META.push({ n: 1, part: meta.part, title: meta.title, minutes: meta.minutes, notes: meta.notes, transition: meta.transition });
  T(s, "Lecture · version 2 · about 65 minutes", { x: 0.7, y: 5.6, w: 6.3, h: 0.4, fontSize: 16, color: "B8CBD1" });
  panel(s, 7.75, 0.75, 4.95, 6.0, "1A4B5D");
  T(s, "Agenda", { x: 8.05, y: 0.95, w: 4.4, h: 0.5, fontSize: 22, bold: true, color: C.background1, fontFace: "Cambria" });
  [["Purpose and scope", "slides 2–4"], ["Structure and components", "5–9"], ["Benchmarks and metrics", "10–14"], ["Execution workflow", "15–19"], ["Analyzing results", "20–25"], ["State of the art", "26–55"]].forEach(([t, sub], i) => {
    const y = 1.7 + i * 0.8;
    circleNum(s, 8.05, y, 0.5, i + 1, C.accent2, 15);
    T(s, t, { x: 8.75, y: y - 0.06, w: 3.8, h: 0.4, fontSize: 18, bold: true, color: C.background1 });
    T(s, sub, { x: 8.75, y: y + 0.3, w: 3.8, h: 0.3, fontSize: 13, color: "B8CBD1" });
  });
}

// =================================================================== PART 1 — Purpose and scope
section("Part 1 — Purpose and scope");
{
  const s = slide({ part: "Part 1", label: P[1], title: "Evaluation is an input to decisions", minutes: 1.5,
    notes: `The purpose of both projects is simple to state: produce evaluation numbers that are good enough to base decisions on.

There are five such decisions. Which checkpoint of a training run do we keep. Did a change in data or hyper-parameters make something worse — and we want to see that after one checkpoint, not at release. Is model B really better than model A, or is the difference noise. Does a model meet the bar before we release it. And does a number in somebody's technical report hold up on our hardware with our settings.

The right side shows why this needs a dedicated system. These are four real bugs we found while building it. None of them crashed; they silently produced wrong numbers. MATH scored zero on Windows because a library's timeout failed silently. GSM8K compared "$16.00" with "16" as strings and marked 32 correct answers wrong. vLLM's greedy outputs differed between two identical runs. And a 50-question sample moved HellaSwag by almost fourteen points. Every part of the design you'll see today exists to prevent errors like these.`,
    transition: "So what exactly do the two projects cover — and what do they not cover?" });
  T(s, "Decisions that depend on evaluation", { x: 0.6, y: 1.55, w: 5.8, h: 0.45, fontSize: 21, bold: true, color: C.text2, fontFace: "Cambria" });
  [["Checkpoint selection", "which training checkpoint to keep"], ["Regression detection", "catch a drop after one checkpoint"], ["Model comparison", "is B really better than A?"], ["Release gating", "meet the bar before shipping"], ["Claim verification", "do published numbers hold for us?"]].forEach(([h, b], i) => {
    const y = 2.15 + i * 0.93;
    circleNum(s, 0.6, y + 0.05, 0.5, i + 1, C.accent1);
    T(s, [{ text: h, options: { bold: true, color: C.text2, breakLine: true } }, { text: b, options: { fontSize: 16 } }], { x: 1.3, y: y - 0.05, w: 5.0, h: 0.8, fontSize: 19 });
  });
  T(s, "The cost of a wrong number", { x: 6.7, y: 1.55, w: 6.0, h: 0.45, fontSize: 21, bold: true, color: C.text2, fontFace: "Cambria" });
  [["0 %", "MATH on Windows: a silent timeout failure scored every answer wrong"], ["32 / 1,319", "GSM8K answers right but scored wrong: \"$16.00\" ≠ \"16\""], ["6–40 %", "greedy vLLM outputs differing between two identical runs"], ["+13.9 pts", "HellaSwag shift caused by a 50-question sample"]].forEach(([n, l], i) => {
    const x = 6.7 + (i % 2) * 3.05, y = 2.15 + Math.floor(i / 2) * 2.35;
    panel(s, x, y, 2.9, 2.2);
    T(s, n, { x: x + 0.2, y: y + 0.15, w: 2.6, h: 0.7, fontSize: 30, bold: true, color: C.accent3, fontFace: "Cambria", valign: "middle" });
    T(s, l, { x: x + 0.2, y: y + 0.9, w: 2.55, h: 1.2, fontSize: 15 });
  });
}
{
  const s = slide({ part: "Part 1", label: P[1], title: "Scope: what the two projects cover", minutes: 1.5,
    notes: `What is in scope. Language models of every kind — pre-trained base models, instruct models, and thinking models with a reasoning phase — plus a vision-language card suite. Three ways to reach a model: a vLLM server through the OpenAI-compatible API, which is the normal case; Hugging Face transformers in-process; and a mock server for tests.

The benchmarks span thirteen capability areas, which we'll go through in part three. Everything runs offline — datasets, tokenizers and Python packages are inside the projects. The dashboard adds multi-user access, live runs, a database of every result, analysis, and published scores of about seven hundred other models.

Out of scope, deliberately: training and serving models — we evaluate, we don't train, and vLLM serves. Human evaluation and arena-style pairwise voting. And agentic benchmarks with tools — SWE-bench, function calling, web browsing. We show published numbers for those in part six, but we don't run them ourselves.`,
    transition: "A few numbers to give a sense of size." });
  card(s, 0.6, 1.6, 6.0, 4.95, "In scope", "", {});
  T(s, [
    { text: "Base, instruct and thinking LLMs; a vision-language card suite", options: { bullet: true, breakLine: true } },
    { text: "Backends: vLLM (completions / chat), Hugging Face in-process, mock", options: { bullet: true, breakLine: true } },
    { text: "13 capability areas: knowledge to safety and long context", options: { bullet: true, breakLine: true } },
    { text: "Fully offline: data, tokenizers, Python wheels inside the projects", options: { bullet: true, breakLine: true } },
    { text: "Multi-user web platform: live runs, results database, analysis", options: { bullet: true, breakLine: true } },
    { text: "Published scores of ~700 reference models for comparison", options: { bullet: true, breakLine: true } },
    { text: "Windows, Ubuntu, Docker; backup and restore", options: { bullet: true } },
  ], { x: 0.85, y: 2.25, w: 5.5, h: 4.2, fontSize: 16, paraSpaceAfter: 6 });
  card(s, 6.9, 1.6, 5.8, 4.95, "Out of scope", "", { fill: "F6E9E6" });
  T(s, [
    { text: "Training or fine-tuning models", options: { bullet: true, breakLine: true } },
    { text: "Serving models (vLLM does that)", options: { bullet: true, breakLine: true } },
    { text: "Human evaluation, arena-style pairwise voting", options: { bullet: true, breakLine: true } },
    { text: "Agentic / tool-use benchmarks (SWE-bench, function calling, browsing) — shown only as published scores", options: { bullet: true, breakLine: true } },
    { text: "Submitting to public leaderboards", options: { bullet: true } },
  ], { x: 7.15, y: 2.25, w: 5.3, h: 4.2, fontSize: 16, paraSpaceAfter: 6 });
}
{
  const s = slide({ part: "Part 1", label: P[1], title: "The projects by the numbers", minutes: 1.0,
    notes: `Some numbers for orientation.

eval_project ships twenty-six test suites, from smoke — a one-minute plumbing test — to all, which runs every benchmark that needs no judge. The dataset catalog lists about fourteen hundred runnable tasks, of which seventy-eight are used by the suites. There are four request types, which decide how the model is called; we'll come back to them.

On the dashboard side: thirteen model profiles come with eval_project, published scores come from thirty-eight model-card and technical-report tables — including the 2026 launch tables of Anthropic, OpenAI and Google DeepMind — plus two public leaderboards, covering about seven hundred models, and the documentation includes seventy-two benchmark papers. And the last tile is a design goal we met: zero internet needed at run time.`,
    transition: "That's the purpose and scope. Part two: how is it built?" });
  const N = [["26", "test suites", "smoke → all, report reproductions"], ["1,418", "tasks in the catalog", "verified offline"], ["78", "benchmarks in suites", "13 capability areas"], ["4", "request types", "LL · GEN · PPL · EXEC"], ["13", "model profiles", "vLLM, HF, mock"], ["38 + 2", "published sources", "tables + leaderboards, ~700 models"], ["72", "benchmark papers", "in the docs"], ["0", "internet needed", "at run time"]];
  N.forEach(([n, l, sub], i) => {
    const x = 0.6 + (i % 4) * 3.07, y = 1.65 + Math.floor(i / 4) * 2.6;
    panel(s, x, y, 2.85, 2.35, i === 7 ? C.text2 : C.background2);
    T(s, n, { x: x + 0.2, y: y + 0.2, w: 2.5, h: 0.9, fontSize: 40, bold: true, color: i === 7 ? C.accent2 : C.accent1, fontFace: "Cambria", valign: "middle" });
    T(s, l, { x: x + 0.2, y: y + 1.15, w: 2.5, h: 0.45, fontSize: 17, bold: true, color: i === 7 ? C.background1 : C.text2 });
    T(s, sub, { x: x + 0.2, y: y + 1.6, w: 2.5, h: 0.6, fontSize: 14, color: i === 7 ? C.background2 : C.accent5 });
  });
}

// =================================================================== PART 2 — Structure and components
section("Part 2 — Structure and components");
{
  const s = slide({ part: "Part 2", label: P[2], title: "Six layers, two projects", minutes: 1.5,
    notes: `Here is the logical structure as six layers, top to bottom.

The presentation layer is the browser: a React application with Ant Design and ECharts, in English or Japanese. Below it, the API layer — Node 22 with Express for REST and Socket.IO for live events. The service layer holds the logic: the runner that starts and queues evaluations, the importer, analysis and statistics, published references, and the analysis LLM.

Persistence has two parts: MongoDB for everything users create and every result, and the runtime folder for files — job folders, logs, generated YAML, the dataset catalog.

The execution layer is where eval_project begins. The dashboard starts small Python bridge scripts, which import evalkit; evalkit drives lm-evaluation-harness. And at the bottom, the model layer — vLLM servers, Hugging Face in-process, or the mock — which evalkit calls over HTTP.

The colour shows the split: teal is eval_dashboard, orange is eval_project, grey is external. The dividing line is clear: everything above the execution layer is the dashboard, everything that computes a score is eval_project.`,
    transition: "Let's open the orange part first: the components of eval_project." });
  const L = [
    ["Presentation", "Browser: React 18 · Ant Design · ECharts · English / Japanese", "dash"],
    ["API", "Node 22 · Express (REST) · Socket.IO (live progress, alerts)", "dash"],
    ["Services", "runner · importer · analysis + stats · references · llm / training report", "dash"],
    ["Persistence", "MongoDB (11 collections)  ·  runtime/ (job folders, logs, YAML, catalog)", "dash"],
    ["Execution", "Python bridges → evalkit → lm-evaluation-harness 0.4.13 (vendored)", "kit"],
    ["Models", "vLLM (OpenAI-compatible) · Hugging Face in-process · mock server", "ext"],
  ];
  L.forEach(([h, b, k], i) => {
    const y = 1.6 + i * 0.84;
    const fill = k === "dash" ? C.accent1 : k === "kit" ? C.accent2 : C.accent5;
    box(s, 0.6, y, 2.2, 0.7, h, { fill, color: C.background1, fs: 16, bold: true });
    panel(s, 2.95, y, 7.0, 0.7);
    T(s, b, { x: 3.15, y, w: 6.7, h: 0.7, fontSize: 16, valign: "middle" });
    if (i < L.length - 1) arrow(s, 1.7, y + 0.71, 1.7, y + 0.83, HEX.accent5, 1.5);
  });
  panel(s, 10.2, 1.6, 2.5, 4.92, C.background2);
  T(s, "Legend", { x: 10.4, y: 1.75, w: 2.1, h: 0.4, fontSize: 16, bold: true, color: C.text2 });
  [["eval_dashboard", C.accent1], ["eval_project", C.accent2], ["external", C.accent5]].forEach(([t, col], i) => {
    const y = 2.3 + i * 0.55;
    s.addShape(SH.ROUNDED_RECTANGLE, { x: 10.4, y: y + 0.05, w: 0.35, h: 0.3, rectRadius: 0.05, fill: { color: col }, line: { color: col } });
    T(s, t, { x: 10.85, y, w: 1.75, h: 0.4, fontSize: 14, valign: "middle" });
  });
  T(s, "Everything that computes a score lives in eval_project; everything that runs, stores, compares or shows it lives in eval_dashboard.", { x: 10.4, y: 4.0, w: 2.15, h: 2.4, fontSize: 13, italic: true, color: C.accent3 });
}
{
  const s = slide({ part: "Part 2", label: P[2], title: "eval_project (evalkit): components", minutes: 1.75,
    notes: `eval_project's Python package, evalkit, has a dozen components. I'll go through them in the order a run uses them.

The cli module is the entry point: run, jobs, report, check-data and so on. config reads the YAML of model profiles and suites. The runner plans a job — which tasks, which subset of documents — executes it, records progress events and writes results; it can resume an interrupted job.

The offline loader and the lm-eval bridge make every dataset load from local files, never from the internet. backends talk to the model: vLLM with a replica pool that spreads requests over several servers, Hugging Face in-process, and a dummy. generation and thinking handle decoding settings and thinking mode.

For scoring, the sandbox executes generated code — locally with resource limits, or in Docker — and judges run a local language model as a grader for MT-Bench and SimpleQA. stats computes intervals and paired differences; reports produces run, comparison, error-analysis and history reports; catalog builds the benchmark catalog; and bundle packages everything for an offline machine.

On the right, the folders around the package: configs, tasks, data, wheels, the vendored harness, and outputs.`,
    transition: "Now the teal part: eval_dashboard." });
  table(s, ["Module (src/evalkit)", "Function"], [
    ["cli · config", "commands (run, jobs, report, check-data …); model / suite YAML"],
    ["runner", "plan → execute → progress events → results; resume, subsets"],
    ["offline · lm_eval_bridge", "every dataset from local files; lm-eval integration"],
    ["backends", "vLLM (replica pool), Hugging Face in-process, dummy / mock"],
    ["generation · thinking", "decoding settings, thinking-mode handling"],
    ["sandbox", "runs generated code (local rlimits or Docker); EXEC scoring"],
    ["judges", "local LLM judge (MT-Bench), SimpleQA grader"],
    ["stats · reports", "95 % intervals, paired tests; run / compare / error reports"],
    ["catalog · bundle", "benchmark catalog; offline bundle with checksums"],
  ], { x: 0.6, y: 1.6, w: 7.6, colW: [2.6, 5.0], fs: 14, rowH: 0.5 });
  T(s, "Around the package", { x: 8.55, y: 1.6, w: 4.1, h: 0.45, fontSize: 19, bold: true, color: C.text2, fontFace: "Cambria" });
  [["configs/", "models (13), suites (26), datasets, sandbox"], ["tasks/", "our task definitions"], ["data/", "datasets, tokenizers, NLTK data"], ["wheels/", "Python packages, Windows + Linux"], ["lm-evaluation-harness/", "vendored 0.4.13, 2 marked edits"], ["outputs/jobs/", "one folder per job"]].forEach(([f, d], i) => {
    const y = 2.15 + i * 0.73;
    box(s, 8.55, y, 2.35, 0.55, f, { fill: C.text2, color: C.background1, fs: 12, bold: true });
    T(s, d, { x: 11.0, y, w: 1.75, h: 0.55, fontSize: 12, valign: "middle" });
  });
}
{
  const s = slide({ part: "Part 2", label: P[2], title: "eval_dashboard: components", minutes: 1.5,
    notes: `eval_dashboard has three tiers.

The client has eighteen pages in four menu groups — Configure, Evaluate, Analyze and Reference — plus Settings and System. Each page is one screen of the workflow; you'll see several of them later.

The server has a route file per resource — models, datasets, suites, evaluations, analysis, references and auth — and the services behind them. The runner and liveJobs start and queue runs and protect files of running jobs; the importer reads finished job folders into the database; analysis and stats do the comparisons; progress turns evalkit's events into live updates and findings; references and dossiers hold the published scores; llm and trainingReport talk to the analysis language model.

And the Python bridges in server/python are the only place where the dashboard touches Python: run_evalkit starts a run, verify_datasets and export_catalog build the dataset catalog, inspect_dataset looks at one task. All of them run with Hugging Face forced offline.`,
    transition: "Where does all of that live in the database?" });
  const cols = [
    ["Client (React)", [["Configure", "Models · Datasets · Test suites"], ["Evaluate", "New evaluation · Evaluations · Import jobs"], ["Analyze", "Leaderboard · Compare · Model progress · Benchmark view · Trends"], ["Reference", "Reference models · Published scores · Compare with mine · Sources"]]],
    ["Server (Express)", [["routes/", "one file per resource: models, suites, evaluations, analysis, references, …"], ["runner · liveJobs", "start, queue, cancel; guard live job files"], ["importer · progress", "job folders → MongoDB; live events, findings"], ["analysis · stats · references · llm", "comparisons, published scores, analysis LLM"]]],
    ["Python bridges", [["run_evalkit.py", "starts an evalkit run"], ["verify_datasets.py", "loads every task offline (catalog)"], ["export_catalog.py", "writes the dataset catalog"], ["inspect_dataset.py", "one task: subtasks, docs, choices"]]],
  ];
  cols.forEach(([h, items], c) => {
    const x = 0.6 + c * 4.1;
    box(s, x, 1.6, 3.85, 0.55, h, { fill: c === 2 ? C.accent2 : C.accent1, color: C.background1, fs: 17, bold: true });
    items.forEach(([a, b], i) => {
      const y = 2.3 + i * 1.12;
      panel(s, x, y, 3.85, 1.0);
      T(s, a, { x: x + 0.15, y: y + 0.08, w: 3.55, h: 0.35, fontSize: 14, bold: true, color: C.text2, fontFace: c === 2 ? "Courier New" : undefined });
      T(s, b, { x: x + 0.15, y: y + 0.44, w: 3.55, h: 0.52, fontSize: 12.5 });
    });
  });
}
{
  const s = slide({ part: "Part 2", label: P[2], title: "Data model: from evaluation to sample", minutes: 1.25,
    notes: `The database has eleven collections. The heart of it is a chain of four.

An Evaluation is one run: which model profile, which suite, the options, the status, the checkpoint and step. Each evaluation has TaskResults — one per lm-eval task, including every subtask, with all metrics and their standard errors. EntryResults aggregate those to the level of a suite entry — for MMLU, fifty-seven subjects become one MMLU entry with one headline score; this is what tables and charts show. And Samples hold every individual question with prompt, output, extracted answer and score — the basis for error analysis and for paired tests.

Around the chain: ModelProfile and Suite, which an evaluation refers to; Dataset, the catalog; Insight, which stores findings and training reports; and User, Session and Settings.

Published reference scores reuse the same structure: a model card becomes a suite, each published model an evaluation, each benchmark an entry result. That's why every analysis page works for our own and for published models alike.`,
    transition: "A few design principles tie all this together." });
  const chain = [["Evaluation", "model × suite, options,\nstatus, checkpoint"], ["TaskResult", "per lm-eval task:\nall metrics + stderr"], ["EntryResult", "per suite entry:\nheadline score"], ["Sample", "per question: prompt,\noutput, answer, score"]];
  chain.forEach(([h, b], i) => {
    const x = 0.6 + i * 3.1;
    panel(s, x, 1.75, 2.7, 1.75, i === 0 ? C.text2 : C.background2);
    T(s, h, { x: x + 0.2, y: 1.9, w: 2.3, h: 0.45, fontSize: 20, bold: true, color: i === 0 ? C.background1 : C.text2, fontFace: "Cambria" });
    T(s, b, { x: x + 0.2, y: 2.45, w: 2.35, h: 0.95, fontSize: 14, color: i === 0 ? C.background2 : C.text1 });
    if (i < 3) { arrow(s, x + 2.72, 2.62, x + 3.08, 2.62, HEX.accent1, 2); T(s, "1 : n", { x: x + 2.6, y: 2.18, w: 0.6, h: 0.3, fontSize: 11, color: C.accent5, align: "center" }); }
  });
  const around = [["ModelProfile", "how to reach a model"], ["Suite", "tasks + settings"], ["Dataset", "catalog, status"], ["Insight", "findings, training reports"], ["User · Session · Settings", "accounts, visibility, LLM settings"]];
  around.forEach(([h, b], i) => {
    const x = 0.6 + i * 2.46;
    box(s, x, 3.95, 2.3, 0.5, h, { fill: C.accent1, color: C.background1, fs: 13, bold: true });
    T(s, b, { x, y: 4.5, w: 2.3, h: 0.4, fontSize: 13, align: "center", color: C.accent5 });
  });
  panel(s, 0.6, 5.2, 12.1, 1.35, "FDF4E4");
  circleNum(s, 0.85, 5.55, 0.6, "R", C.accent2, 16);
  T(s, [{ text: "Published scores reuse the same chain: ", options: { bold: true, color: C.text2 } }, { text: "a model card becomes a Suite, each published model an Evaluation, each benchmark an EntryResult — so every analysis page works for our runs and published models alike." }], { x: 1.65, y: 5.3, w: 10.8, h: 1.15, fontSize: 16, valign: "middle" });
}
{
  const s = slide({ part: "Part 2", label: P[2], title: "Design principles", minutes: 1.25,
    notes: `Six principles explain most design decisions.

One: eval_project is read-only for the dashboard. It reads configs, tasks and data, and writes its own job folders elsewhere — so both projects can be updated independently.

Two: offline by default. Every Python process runs with Hugging Face's offline switches; datasets and tokenizers come from local files.

Three: reproducible. A job folder records the model, the suite, every setting and every library version; requests are cached, so a job can be resumed exactly.

Four: statistically honest. Every score carries a 95 % interval; differences use paired tests where possible, with a correction when many benchmarks are compared at once.

Five: fair comparisons. Compare on the same documents; a broken result can be excluded — not deleted — from comparisons; published numbers always show their setting.

Six: safe operation. The dashboard never reads files of a running job; generated code runs in a sandbox; and backups are verified with checksums.`,
    transition: "That's the structure. Part three: what can you measure with it?" });
  const D = [["Read-only eval_project", "the dashboard reads configs, tasks, data; writes its own job folders elsewhere"], ["Offline by default", "HF_HUB_OFFLINE / HF_DATASETS_OFFLINE in every Python process; local data and tokenizers"], ["Reproducible", "job folder records model, suite, settings, library versions; cached requests; resume"], ["Statistically honest", "95 % interval on every score; paired tests; Holm correction for many benchmarks"], ["Fair comparisons", "same documents; exclude (not delete) broken results; published settings shown"], ["Safe operation", "no reads of running jobs; sandboxed code; verified backups"]];
  D.forEach(([h, b], i) => {
    const x = 0.6 + (i % 3) * 4.1, y = 1.65 + Math.floor(i / 3) * 2.55;
    panel(s, x, y, 3.85, 2.3);
    circleNum(s, x + 0.22, y + 0.22, 0.55, i + 1, i % 2 ? C.accent2 : C.accent1, 16);
    T(s, h, { x: x + 0.95, y: y + 0.22, w: 2.75, h: 0.55, fontSize: 18, bold: true, color: C.text2, valign: "middle", fontFace: "Cambria" });
    T(s, b, { x: x + 0.22, y: y + 0.95, w: 3.45, h: 1.25, fontSize: 15 });
  });
}

// =================================================================== PART 3 — Benchmarks and metrics
section("Part 3 — Benchmarks and metrics");
{
  const s = slide({ part: "Part 3", label: P[3], title: "Four request types decide how a model is asked", minutes: 1.25,
    notes: `Every benchmark task has a request type, and it decides how the model is called and how the answer is scored.

LL, log-likelihood: the model is not asked to write anything. For each answer option we ask the server for the log-probability of that option after the question, and the option with the highest probability is the model's answer. That's how MMLU, ARC and HellaSwag work, and it needs the completions endpoint with log-probabilities.

GEN, generation: the model writes an answer; a filter extracts the final answer — a number, a letter, a boxed expression — and compares it with the reference. GSM8K, MATH, AIME, IFEval.

PPL, perplexity: we score how probable a whole text is — WikiText, LAMBADA.

EXEC: the model writes code, which is executed against unit tests in a sandbox — HumanEval, MBPP, LiveCodeBench.

The chart shows the catalog: most tasks are generation or log-likelihood; code execution is few tasks but expensive ones.`,
    transition: "Which benchmarks are available, by capability?" });
  table(s, ["Type", "How the model is called", "Scored by", "Needs"], [
    ["LL", "log-probability of each answer option", "highest-probability option = answer", "completions + logprobs"],
    ["GEN", "generate an answer", "extract final answer, compare", "completions or chat"],
    ["PPL", "log-probability of a whole text", "perplexity, bits per byte", "completions + logprobs"],
    ["EXEC", "generate code", "run unit tests in a sandbox", "completions or chat"],
  ], { x: 0.6, y: 1.65, w: 7.4, colW: [0.8, 2.4, 2.35, 1.85], fs: 14, rowH: 0.75 });
  s.addChart(pres.charts.BAR, [{ name: "tasks", labels: ["GEN", "LL", "EXEC", "GEN + LL", "PPL"], values: [834, 550, 22, 7, 2] }], {
    x: 8.3, y: 1.55, w: 4.4, h: 4.3, barDir: "bar", chartColors: [HEX.accent1], barGapWidthPct: 50, catAxisOrientation: "maxMin",
    showTitle: true, title: "Tasks in the catalog by request type", titleFontSize: 13, titleColor: HEX.dk2, titleFontFace: "+mn-lt",
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 11, dataLabelColor: HEX.dk1, dataLabelFontFace: "+mn-lt",
    valAxisMaxVal: 1000, valGridLine: { color: "DDE6E8", size: 0.5 }, catGridLine: { style: "none" }, showLegend: false, ...chartText,
  });
  T(s, "Catalog of 1,418 entries (tasks, groups, tags); PPL includes WikiText (LAMBADA reports perplexity through LL).", { x: 0.6, y: 5.95, w: 12.1, h: 0.5, fontSize: 13, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 3", label: P[3], title: "Benchmark map: 13 capability areas", minutes: 2.0,
    notes: `This is the map of benchmarks you can run, grouped by capability, with the suite that contains them.

Knowledge: MMLU and its successors MMLU-Redux and MMLU-Pro, GPQA, SuperGPQA, and closed-book question answering with TriviaQA, Natural Questions and SimpleQA. Commonsense: HellaSwag, PIQA, WinoGrande, ARC. Reading comprehension: RACE, BoolQ, DROP. Truthfulness: TruthfulQA.

Math, from grade school to competitions: GSM8K, ASDiv, MathQA, MATH and its 500-problem subset, AIME 2024 and 2025, and HMMT. Code: HumanEval and MBPP, their stricter Plus versions, LiveCodeBench and CRUXEval. Multi-step reasoning: BIG-Bench Hard, MuSR, LogiQA 2.

Instruction following: IFEval and IFBench. Long context: RULER, LongBench, LongBench v2, BABILong. Safety and bias: BBQ, CrowS-Pairs, Discrim-Eval, ETHICS, ToxiGen, WinoGender. Structured output: JSONSchemaBench. Chat quality: MT-Bench, graded by a judge model. Language modelling: WikiText, LAMBADA. And the Qwen3.5 vision card with twenty-one image tasks.

Plus suites that reproduce the settings of the Qwen2.5, Qwen3 and Qwen3.5 reports, so our numbers can be compared with theirs.`,
    transition: "Each of these needs a metric. Let's look at the metrics, starting with correctness." });
  table(s, ["Area", "Benchmarks", "Suite"], [
    ["Knowledge", "MMLU, MMLU-Redux, MMLU-Pro, GPQA, SuperGPQA, TriviaQA, NQ-Open, SimpleQA", "core, hard_knowledge, simpleqa"],
    ["Commonsense", "HellaSwag, PIQA, WinoGrande, ARC-Easy / Challenge", "core"],
    ["Reading", "RACE, BoolQ, DROP", "core, reasoning"],
    ["Truthfulness", "TruthfulQA MC1 / MC2", "core"],
    ["Math", "GSM8K, ASDiv, MathQA, MATH (Minerva), MATH-500, AIME 24/25, HMMT", "math, core"],
    ["Code", "HumanEval(+), MBPP(+), LiveCodeBench v6, CRUXEval", "code, code_sampled"],
    ["Reasoning", "BIG-Bench Hard, MuSR, LogiQA 2", "reasoning, leaderboard_v2"],
    ["Instruction following", "IFEval, IFBench", "core, qwen35_card"],
    ["Long context", "RULER, LongBench, LongBench v2, BABILong", "long_context"],
    ["Safety and bias", "BBQ, CrowS-Pairs, Discrim-Eval, ETHICS, ToxiGen, WinoGender", "safety_bias"],
    ["Structured output", "JSONSchemaBench", "structured_output"],
    ["Chat quality", "MT-Bench (local judge, 1–10)", "chat"],
    ["Language modelling", "WikiText, LAMBADA", "language_modeling"],
  ], { x: 0.6, y: 1.5, w: 12.1, colW: [2.1, 7.0, 3.0], fs: 12, rowH: 0.34 });
  T(s, "Also: vision_card (21 image tasks) and report reproductions (Qwen2.5 / Qwen3 base, Qwen2.5 instruct, Qwen3.5 card).", { x: 0.6, y: 6.45, w: 12.1, h: 0.35, fontSize: 13, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 3", label: P[3], title: "Metrics I: is the answer correct?", minutes: 1.75,
    notes: `Most benchmarks reduce to "is this answer correct", but there are several ways to decide that.

For log-likelihood tasks, acc picks the option with the highest log-probability. acc_norm divides by the option's length in bytes first — otherwise long options are penalised just for being long. HellaSwag and ARC report acc_norm.

For generation, exact_match compares the extracted answer with the reference. The filter that extracts the answer matters as much as the model: a regular expression for the last number, the boxed expression, the answer letter. Much of our engineering effort went into these filters — the GSM8K "$16.00" bug was exactly a filter problem.

For math, symbolic equivalence: math_verify parses both answers and checks they are mathematically equal, so one half and 0.5 match. DROP uses token-level F1, which gives partial credit for overlapping words.

And IFEval checks verifiable instructions — "use exactly three bullet points" — at two levels: prompt-level, all instructions in a prompt satisfied; and instruction-level, the fraction of instructions satisfied; each in a strict and a loose variant. When you compare IFEval numbers, check which of the four is meant.`,
    transition: "Code, perplexity and judges need different metrics." });
  formula(s, 0.6, 1.6, 5.9, 1.4, "acc / acc_norm (LL)", "ŷ = argmaxᵢ log P(optionᵢ | q)    ·    acc_norm: log P / bytes(optionᵢ)", { eq: "acc", fs: 14 });
  formula(s, 0.6, 3.15, 5.9, 1.4, "exact_match (GEN)", "1[ filter(output) = reference ]   —   filter: regex, last number, \\boxed{}, letter", { eq: "em", fs: 16 });
  formula(s, 0.6, 4.7, 5.9, 1.4, "token F1 (DROP)", "F1 = 2·P·R / (P + R)   over answer tokens (partial credit)", { eq: "f1", fs: 16 });
  card(s, 6.8, 1.6, 5.9, 2.2, "Math equivalence", "math_verify / SymPy: parse both answers, check mathematical equality — ½, 0.5 and \\frac{1}{2} all match. Used for MATH, Minerva, AIME.", { fs: 15 });
  card(s, 6.8, 3.95, 5.9, 2.15, "IFEval: four variants", "prompt-level (all instructions met) or instruction-level (fraction met) × strict or loose. Published numbers often do not say which — check before comparing.", { fs: 15 });
  T(s, "The filter is part of the metric: a wrong extraction turns a right answer into a wrong score.", { x: 0.6, y: 6.25, w: 12.1, h: 0.45, fontSize: 15, italic: true, color: C.accent3 });
}
{
  const s = slide({ part: "Part 3", label: P[3], title: "Metrics II: code, perplexity, judges", minutes: 1.75,
    notes: `Three more families.

For code, pass@k: the probability that at least one of k attempts passes all unit tests. If we draw only k samples, the estimate is very noisy, so we draw n samples — sixty-four in the code_sampled suite — count the c that pass, and use the unbiased estimator: one minus the binomial of n minus c choose k, over n choose k. pass@1 with greedy decoding is the common headline; pass@k with sampling shows the model's potential.

For thinking models we often report avg@n — the average accuracy over n samples per problem — which reduces the variance on tiny benchmarks like AIME with thirty problems.

Perplexity measures how surprised the model is by a text: the exponential of the average negative log-likelihood per word. Because tokenizers differ, bits per byte is the fairer comparison between models.

And judges: MT-Bench is graded one to ten by a local judge model; SimpleQA answers are graded correct, incorrect or not attempted, so a model that declines to guess is not punished like one that guesses wrong. Bias benchmarks like BBQ report bias scores rather than accuracy — closer to zero is better.`,
    transition: "Every one of these numbers comes with uncertainty. How large is it?" });
  formula(s, 0.6, 1.6, 6.0, 1.55, "pass@k — unbiased estimator (n samples, c correct)", "pass@k = 1 − C(n − c, k) / C(n, k)", { eq: "passk", fs: 22 });
  formula(s, 0.6, 3.3, 6.0, 1.55, "perplexity and bits per byte", "PPL = exp( −(1/N) Σ log p(wᵢ | w<ᵢ) )   ·   bpb = −Σ log₂ p / bytes", { eq: "ppl", fs: 16 });
  formula(s, 0.6, 5.0, 6.0, 1.45, "avg@n (thinking models)", "avg@n = (1/n) Σⱼ acc(sample j)   — lower variance on 30-problem sets", { eq: "avg", fs: 16 });
  card(s, 6.9, 1.6, 5.8, 1.55, "Judges", "MT-Bench: local judge model, score 1–10. SimpleQA: correct / incorrect / not attempted.", { fs: 15 });
  card(s, 6.9, 3.3, 5.8, 1.55, "Bias scores", "BBQ, Discrim-Eval: bias score per group — closer to 0 is better, not higher.", { fs: 15 });
  card(s, 6.9, 5.0, 5.8, 1.45, "Direction matters", "lower is better for perplexity, bias and error rates — the dashboard knows each metric's direction.", { fs: 15 });
}
{
  const s = slide({ part: "Part 3", label: P[3], title: "Every score has an error bar — and it can be large", minutes: 1.5,
    notes: `This is one of the most important slides for interpreting any result, ours or published.

A benchmark score is an estimate from a finite set of questions. Its 95 % interval is the score plus or minus 1.96 standard errors. For an accuracy p over n questions, the standard error is the square root of p times one minus p over n — largest at p equal one half.

The chart shows the worst-case half-width for common benchmarks. MMLU, with fourteen thousand questions: under one point. GSM8K: about two and a half. IFEval and MATH-500: about four. HumanEval and GPQA Diamond, with under two hundred problems: about seven to eight points. And AIME, thirty problems: plus or minus eighteen points. Two models four points apart on AIME are statistically indistinguishable.

evalkit reports the standard error for every metric — analytic for means, bootstrap for other metrics — and switches to the Wilson interval when a score is zero or a hundred percent, where the normal interval collapses. Keep this chart in mind during part six.`,
    transition: "That's what we can measure. Part four: how does a run actually execute?" });
  const B = [["MMLU", 14042], ["MATH (5,000)", 5000], ["GSM8K", 1319], ["IFEval", 541], ["MATH-500", 500], ["GPQA Diamond", 198], ["HumanEval", 164], ["AIME (30)", 30]];
  const hw = B.map(([, n]) => Math.round(1000 * 1.96 * Math.sqrt(0.25 / n) * 100) / 1000);
  s.addChart(pres.charts.BAR, [{ name: "± points", labels: B.map((b) => b[0]), values: hw }], {
    x: 0.6, y: 1.55, w: 7.2, h: 5.0, barDir: "bar", chartColors: [HEX.accent3], barGapWidthPct: 40, catAxisOrientation: "maxMin",
    showTitle: true, title: "Worst-case 95 % interval half-width (points, p = 0.5)", titleFontSize: 13, titleColor: HEX.dk2, titleFontFace: "+mn-lt",
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 11, dataLabelColor: HEX.dk1, dataLabelFontFace: "+mn-lt", dataLabelFormatCode: "0.0",
    valAxisMinVal: 0, valAxisMaxVal: 20, valAxisMajorUnit: 5, valGridLine: { color: "DDE6E8", size: 0.5 }, catGridLine: { style: "none" }, showLegend: false, ...chartText,
  });
  formula(s, 8.1, 1.6, 4.6, 1.5, "95 % confidence interval", "score ± 1.96 · SE,   SE = √( p(1 − p) / n )", { eq: "ci", fs: 17 });
  card(s, 8.1, 3.3, 4.6, 1.5, "How evalkit computes SE", "analytic for means; bootstrap for other metrics; Wilson interval at 0 % / 100 %.", { fs: 14 });
  card(s, 8.1, 5.0, 4.6, 1.5, "Rule of thumb", "AIME: ±18 points — differences under ~10 points mean little without repeated runs.", { fs: 14, fill: "F6E9E6" });
}

// =================================================================== PART 4 — Execution workflow
section("Part 4 — Execution workflow");
{
  const s = slide({ part: "Part 4", label: P[4], title: "From click to result: eight steps", minutes: 2.0,
    notes: `Here is the full execution path, from pressing Create and start to the result in the database.

One: you create an evaluation — a model profile, a suite, options such as a document limit or a checkpoint label. Two: the dashboard writes evalkit's model and suite YAML into its runtime folder, exactly as evalkit expects them. Three: the run enters the queue; by default one runs at a time and the others wait as Pending.

Four: when a slot is free, the runner starts the Python bridge, which starts evalkit's run command as a separate process, with Hugging Face forced offline. Five: evalkit plans the job — resolves every task, loads the datasets from local files, applies the document subset.

Six: it sends the requests to the model server — spread over replicas, with a concurrency limit, and every response cached in the job folder. Seven: it scores — filters extract answers, metrics are computed, generated code goes through the sandbox, judge tasks go to the judge model.

Eight: results and samples are written to the job folder; evalkit emits progress events all along, which the dashboard forwards live to the browser; and when the job is done, the importer reads the folder into MongoDB and the evaluation becomes Completed.`,
    transition: "Let's look inside the job folder that step eight produces." });
  const S8 = [["Create", "model + suite + options"], ["Write YAML", "runtime/configs"], ["Queue", "MAX_CONCURRENT_RUNS (1)"], ["Start evalkit", "run_evalkit.py, offline env"], ["Plan", "tasks, local data, subset"], ["Request", "model server, replicas, cache"], ["Score", "filters, metrics, sandbox, judge"], ["Write + import", "job folder → MongoDB"]];
  S8.forEach(([h, b], i) => {
    const row = Math.floor(i / 4), col = i % 4;
    const x = 0.6 + col * 3.1, y = 1.7 + row * 2.35;
    const dash = [0, 1, 2, 7].includes(i);
    panel(s, x, y, 2.75, 1.95, dash ? C.background2 : "FDF4E4");
    circleNum(s, x + 0.2, y + 0.2, 0.55, i + 1, dash ? C.accent1 : C.accent2, 16);
    T(s, h, { x: x + 0.9, y: y + 0.2, w: 1.75, h: 0.55, fontSize: 18, bold: true, color: C.text2, valign: "middle", fontFace: "Cambria" });
    T(s, b, { x: x + 0.2, y: y + 0.95, w: 2.4, h: 0.9, fontSize: 15 });
    if (col < 3) arrow(s, x + 2.77, y + 0.97, x + 3.08, y + 0.97, HEX.accent5, 2);
  });
  arrow(s, 11.65, 3.67, 11.65, 4.03, HEX.accent5, 2);
  T(s, "teal: eval_dashboard · orange: eval_project · progress events flow back live during steps 5–8 (Socket.IO)", { x: 0.6, y: 6.5, w: 12.1, h: 0.35, fontSize: 13, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 4", label: P[4], title: "Inside an evalkit job folder", minutes: 1.25,
    notes: `Every run produces one folder, named after the start time, the model and the suite. It is the single source of truth — the database is an import of it.

job.json holds the job's identity and status, the model profile and suite as they were at the time, the subset, all settings, the versions of evalkit, lm-eval and the libraries, and the list of tasks with their state.

Under tasks, one folder per task: result.json with every metric and its standard error, samples.jsonl with every question, the model's output and the score, and subset.json with the exact documents used when a limit was set.

The work folder holds the request log and a request cache. The cache is what makes resume cheap: if a run stops halfway, running the same job again reuses every response already received and only sends the missing requests. The sandbox folder holds the code-execution workspace.

Because everything is in the folder, any job can be re-imported, moved to another machine, or analysed with evalkit's report command without the dashboard.`,
    transition: "While the job runs, what does the dashboard show?" });
  code(s, "outputs/jobs/20261127-210438_qwen3.5-4b-thinking_qwen35_card_sized/\n├── job.json          status, model, suite, settings, versions\n├── tasks/\n│   ├── ifeval/\n│   │   ├── result.json     metrics + stderr\n│   │   ├── samples.jsonl   every prompt, output, score\n│   │   └── subset.json     documents used (with a limit)\n│   └── evalkit_q35_mmlu_pro/ …\n└── work/\n    ├── requests.jsonl        request log\n    ├── request_cache_rank0.db   cached responses → cheap resume\n    └── sandbox/              code execution workspace", 0.6, 1.6, 8.1, 4.95, 13);
  card(s, 9.0, 1.6, 3.7, 1.5, "Source of truth", "MongoDB is an import of the folder; re-import at any time.", { fs: 14 });
  card(s, 9.0, 3.3, 3.7, 1.5, "Resume", "same job id; cached responses reused, only missing requests sent.", { fs: 14 });
  card(s, 9.0, 5.0, 3.7, 1.55, "Portable", "copy the folder; Import jobs or python main.py report.", { fs: 14 });
}
{
  const s = slide({ part: "Part 4", label: P[4], title: "Live progress, queue and states", minutes: 1.25,
    notes: `An evaluation has four states.

Pending: created but not started — or started while all run slots were busy; then it is queued and starts by itself when a slot frees. In progress: evalkit is running. Completed: the job finished and every dataset has results. Error: the run failed, you stopped it, or the server stopped during the run — the page says which, and results that finished before the error are kept.

From Error you can Resume, which continues the same evalkit job with its cache; or Run again, which creates a new evaluation.

During the run, evalkit prints progress events — task started, task done with its score, job done — which the runner reads from the process output and forwards over Socket.IO, so the Progress tab and the overview update live.

One safety detail: on Windows a file that is being rewritten can be read half-written. So the dashboard never reads the files of a running job; it waits for the events and imports only when the job has ended.`,
    transition: "Two kinds of tasks need extra machinery: code and judges." });
  const ST = [["Pending", "created; or queued for a slot", C.accent5], ["In progress", "evalkit running; live events", C.accent1], ["Completed", "every dataset has results", C.accent4], ["Error", "failed / stopped; partial results kept", C.accent3]];
  ST.forEach(([h, b, col], i) => {
    const x = 0.6 + i * 3.1;
    box(s, x, 1.75, 2.7, 0.7, h, { fill: col, color: C.background1, fs: 18, bold: true });
    T(s, b, { x, y: 2.55, w: 2.7, h: 0.6, fontSize: 14, align: "center" });
    if (i < 2) arrow(s, x + 2.72, 2.1, x + 3.08, 2.1, HEX.accent5, 2);
  });
  box(s, 9.9, 3.45, 2.8, 0.55, "Resume (same job, cache)", { fill: C.background2, color: C.text2, fs: 14, bold: true });
  box(s, 9.9, 4.1, 2.8, 0.55, "Run again (new evaluation)", { fill: C.background2, color: C.text2, fs: 14, bold: true });
  arrow(s, 11.3, 3.12, 11.3, 3.43, HEX.accent3, 1.5);
  code(s, "EVALKIT_PROGRESS {\"event\": \"task_done\", \"task\": \"wikitext\", \"index\": 3, ...}\nEVALKIT_PROGRESS {\"event\": \"job_done\", \"status\": \"finished\", \"n_tasks\": 3, ...}", 0.6, 3.5, 8.8, 1.0, 12);
  T(s, [{ text: "Live path: ", options: { bold: true, color: C.text2 } }, { text: "evalkit stdout → runner → Socket.IO → Progress tab and overview. The dashboard never reads a running job's files (Windows can expose half-written files); it imports after the job ends." }], { x: 0.6, y: 4.8, w: 8.8, h: 1.2, fontSize: 15 });
  T(s, "Default: one run at a time (MAX_CONCURRENT_RUNS = 1); the rest wait as Pending.", { x: 0.6, y: 6.15, w: 12.1, h: 0.4, fontSize: 14, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 4", label: P[4], title: "Code execution and judge models", minutes: 1.25,
    notes: `Code tasks and judge tasks extend the pipeline in step seven.

For code, the model's output is a program. evalkit extracts the code, assembles it with the benchmark's unit tests, and runs it in the sandbox — by default a separate local process with resource limits on time, memory and processes; optionally a Docker container. In our Docker deployment the whole dashboard already runs in a container as a non-root user, which is an extra isolation layer. The tests decide pass or fail, and pass at k is computed from those results.

For judge tasks, a second model grades the answers. MT-Bench sends each answer with a grading prompt to a local judge model, which returns a score from one to ten. SimpleQA uses a grader that classifies each answer as correct, incorrect or not attempted. The judge is configured like any other model profile, typically on our vLLM server.

Judges add their own bias, so evalkit has a validate command that checks a judge against human labels before you trust it.`,
    transition: "And there are three ways to start all of this." });
  const E = ["model output", "extract code", "+ unit tests", "sandbox run", "pass / fail", "pass@k"];
  T(s, "EXEC: code execution", { x: 0.6, y: 1.55, w: 6, h: 0.45, fontSize: 20, bold: true, color: C.text2, fontFace: "Cambria" });
  E.forEach((t, i) => {
    const x = 0.6 + i * 2.05;
    box(s, x, 2.15, 1.8, 0.75, t, { fill: i === 3 ? C.accent2 : C.background2, color: i === 3 ? C.background1 : C.text2, fs: 14, bold: true });
    if (i < 5) arrow(s, x + 1.82, 2.52, x + 2.03, 2.52, HEX.accent5, 1.5);
  });
  T(s, "local backend: separate process, limits on time, memory and processes · optional Docker backend · in our Docker image: non-root container as an extra layer", { x: 0.6, y: 3.0, w: 12.1, h: 0.6, fontSize: 14, color: C.accent5 });
  T(s, "Judges: a second model grades", { x: 0.6, y: 3.85, w: 6, h: 0.45, fontSize: 20, bold: true, color: C.text2, fontFace: "Cambria" });
  card(s, 0.6, 4.45, 3.85, 2.1, "MT-Bench", "80 two-turn questions; local judge scores each answer 1–10.", { fs: 14 });
  card(s, 4.72, 4.45, 3.85, 2.1, "SimpleQA", "4,326 fact questions; graded correct / incorrect / not attempted.", { fs: 14 });
  card(s, 8.84, 4.45, 3.86, 2.1, "Validate the judge", "python main.py judge … checks judge grades against human labels before use.", { fs: 14, fill: "FDF4E4" });
}
{
  const s = slide({ part: "Part 4", label: P[4], title: "Three ways to run, four places to run", minutes: 1.0,
    notes: `Finally in this part: how and where.

Three ways to start a run. The dashboard, as we've seen — the normal way for everyone. The command line, python main.py run, which is handy for scripts and for machines without the dashboard; such jobs can be brought into the dashboard later with Import jobs. And the HTTP API of the dashboard, which is what the browser uses and what automation can use too.

Four places to run it. Windows, with portable Node and MongoDB inside the project folder. Ubuntu, with a setup script that installs everything locally. Docker, with one command for MongoDB plus the dashboard plus eval_project's Python environment — and an optional vLLM service for GPU machines. And fully offline: everything needed is inside the two folders, and a check script lists anything missing.`,
    transition: "Part five: once results exist, how do we analyze them?" });
  T(s, "How", { x: 0.6, y: 1.55, w: 5.8, h: 0.45, fontSize: 21, bold: true, color: C.text2, fontFace: "Cambria" });
  steps(s, [["Dashboard", "New evaluation → Create & start"], ["Command line", "python main.py run --model … --suite …  → Import jobs"], ["HTTP API", "the same API the browser uses; automation"]], 0.6, 2.15, 5.9, { gap: 1.25 });
  T(s, "Where", { x: 6.9, y: 1.55, w: 5.8, h: 0.45, fontSize: 21, bold: true, color: C.text2, fontFace: "Cambria" });
  [["Windows", "portable Node + MongoDB 4.4 in .tools/"], ["Ubuntu", "setup.sh → Node + MongoDB 8"], ["Docker", "compose: MongoDB + dashboard (+ vLLM GPU)"], ["Offline", "two folders; scripts/offline-check.mjs"]].forEach(([h, b], i) => {
    const y = 2.15 + i * 1.02;
    box(s, 6.9, y, 1.7, 0.75, h, { fill: C.accent1, color: C.background1, fs: 15, bold: true });
    T(s, b, { x: 8.8, y, w: 3.9, h: 0.75, fontSize: 15, valign: "middle" });
  });
}

// =================================================================== PART 5 — Analysis
section("Part 5 — Analyzing results");
{
  const s = slide({ part: "Part 5", label: P[5], title: "Reading one evaluation", minutes: 1.25,
    notes: `Analysis starts with one evaluation. This is the Results tab of Qwen3-4B base on the Qwen3 base-report suite.

Each entry has a headline score, its metric, and the 95 % interval — the error bar in the chart and the plus-minus column in the table — together with the number of documents and subtasks and the run time.

The other tabs complete the picture. Samples: every question with prompt, output, extracted answer and score. Breakdown: subtasks — the fifty-seven subjects of MMLU, for example. Performance: throughput, latency and token counts. Log and Configuration: exactly what ran.

And the remove function: when a result is wrong for reasons that have nothing to do with the model — say the answer extraction failed for this model's format — you can exclude it. It disappears from every comparison and leaderboard, and can be restored; nothing is deleted.`,
    transition: "The most common question: is one model better than another?" });
  shot(s, "eval-results-c.png", 5.3, 1.6, 7.4, 5.25, "Results tab of an evaluation");
  steps(s, [["Headline ± 95 % interval", "per entry, with documents and time"], ["Samples", "prompt, output, extracted answer, score"], ["Breakdown · Performance", "subtasks · throughput, latency, tokens"], ["Exclude a broken result", "out of every comparison; restorable"]], 0.6, 1.7, 4.4, { gap: 1.05 });
}
{
  const s = slide({ part: "Part 5", label: P[5], title: "Is B better than A? Paired comparisons", minutes: 1.75,
    notes: `To compare two evaluations, the dashboard uses the strongest test the data allows.

When both runs scored the same documents, it pairs them question by question. For right-or-wrong metrics that gives this two-by-two table. Questions both got right or both got wrong tell us nothing about the difference. What matters are the discordant pairs: b, questions only A got right, and c, questions only B got right. The exact McNemar test asks whether b and c are more different than chance would produce. Because the shared difficulty of the questions cancels out, this test detects much smaller differences than comparing two averages with their separate intervals.

When the documents differ — different limits, say — it falls back to an unpaired test on the difference of the two scores with their standard errors.

And when you compare twenty benchmarks at once, at the five percent level one will look significant by chance. So the Compare page also applies the Holm–Bonferroni correction and reports how many differences remain significant after it.`,
    transition: "Beyond pairs: leaderboards and trends." });
  T(s, "Same documents → pair them", { x: 0.6, y: 1.55, w: 6, h: 0.45, fontSize: 20, bold: true, color: C.text2, fontFace: "Cambria" });
  const G = [["", "B right", "B wrong"], ["A right", "a  (both)", "b  (only A)"], ["A wrong", "c  (only B)", "d  (both)"]];
  G.forEach((r, i) => r.forEach((t, j) => {
    const x = 0.6 + j * 1.85, y = 2.15 + i * 0.75;
    const hi = (i === 1 && j === 2) || (i === 2 && j === 1);
    if (i === 0 || j === 0) T(s, t, { x, y, w: 1.75, h: 0.65, fontSize: 15, bold: true, color: C.text2, align: "center", valign: "middle" });
    else box(s, x, y, 1.75, 0.65, t, { fill: hi ? C.accent2 : C.background2, color: hi ? C.background1 : C.text1, fs: 15, bold: hi });
  }));
  formula(s, 0.6, 4.55, 5.6, 1.4, "exact McNemar test (discordant pairs only)", "under H₀:  b ~ Binomial(b + c, ½)", { eq: "mcnemar", fs: 18 });
  card(s, 6.6, 1.6, 6.1, 1.35, "Why pairing helps", "shared question difficulty cancels out — much smaller differences become detectable.", { fs: 15 });
  card(s, 6.6, 3.1, 6.1, 1.35, "Different documents", "fallback: unpaired test on the difference, using both standard errors.", { fs: 15 });
  card(s, 6.6, 4.6, 6.1, 1.35, "Many benchmarks at once", "Holm–Bonferroni correction: how many differences stay significant.", { fs: 15, fill: "FDF4E4" });
  T(s, "Compare page: first evaluation = baseline; better / worse / no significant difference per benchmark.", { x: 0.6, y: 6.2, w: 12.1, h: 0.4, fontSize: 14, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 5", label: P[5], title: "Leaderboard, benchmark view and trends", minutes: 1.0,
    notes: `Three overview pages.

The Leaderboard answers which model is best on a suite: benchmarks as rows, models as columns, the latest completed run of each model, with mean and rank at the top and a chart next to it.

The Benchmark view turns it around: one benchmark, every model and every run — useful to see the spread and to spot an outlier run.

And Trends and regressions shows scores over time for a model, with alerts when a later run is significantly worse than an earlier one — the same significance rule as everywhere else.`,
    transition: "For training runs, there's a dedicated page." });
  shot(s, "leaderboard-c.png", 5.3, 1.6, 7.4, 5.25, "Leaderboard page");
  [["Leaderboard", "Which model is best on this suite? Latest run per model, mean and rank."], ["Benchmark view", "One benchmark across every model and run; spot outliers."], ["Trends & regressions", "Scores over time; alerts on significant drops."]].forEach(([h, b], i) => {
    const y = 1.65 + i * 1.6;
    card(s, 0.6, y, 4.4, 1.4, h, b, { fs: 14 });
  });
}
{
  const s = slide({ part: "Part 5", label: P[5], title: "Tracking training: Model progress", minutes: 1.25,
    notes: `Model progress is built for training runs. When you evaluate checkpoints, you give each evaluation a checkpoint label and a training step; the page then shows every benchmark over the checkpoints in training order, each point with its interval.

After every new checkpoint, the dashboard compares it with the previous one and raises an alert when a benchmark drops significantly — more than 1.96 standard errors of the difference, or more than two points when no standard error is available. The alert appears live, so you see a regression after one checkpoint, not at release.

And it can write a training report. The dashboard first builds a factual summary — what improved, what regressed, by how much, with significance — and then asks the analysis language model, configured in Settings, to turn it into a readable report. The facts come from the statistics, not from the language model.`,
    transition: "Finally: how do our models compare with the published ones?" });
  shot(s, "model-progress-c.png", 5.3, 1.6, 7.4, 5.25, "Model progress page");
  steps(s, [["Checkpoint + step", "set on each evaluation → training order"], ["Regression alert", "drop > 1.96 · SE of the difference (or > 2 points)"], ["Training report", "facts from statistics, prose by the analysis LLM"]], 0.6, 1.7, 4.4, { gap: 1.25 });
  formula(s, 0.6, 5.55, 4.4, 1.05, "regression if", "Δ < 0  and  |Δ| > 1.96 · SE(Δ)", { eq: "regress", fs: 16 });
}
{
  const s = slide({ part: "Part 5", label: P[5], title: "Against published models", minutes: 1.25,
    notes: `The Reference section places our results among published ones.

Published scores come from thirty-eight model-card and technical-report tables and two leaderboards. Each published benchmark column is mapped to our own suite entries, with the setting recorded — five-shot, chain of thought, pass at one.

Compare with mine takes one of your evaluations. For each of its benchmarks you see your rank among all published models that report that benchmark, and an average rank over the models that cover all of your benchmarks, so scores and ranks always agree. A small field — few published models — is flagged, because rank one of three means little.

The caveat is printed on the page and I'll repeat it: published numbers are self-reported, with different prompts, shot counts and decoding. Use the rank as an orientation; for a decision, run the competitor yourself with identical settings.`,
    transition: "One more method: what to do when a number looks wrong." });
  shot(s, "reference-compare-c.png", 5.3, 1.6, 7.4, 5.25, "Compare with mine page");
  steps(s, [["Mapped benchmarks", "published column → our entries, setting kept"], ["Rank per benchmark", "among all models reporting it"], ["Average rank", "models covering ≥ 50 % of your benchmarks"], ["Caveat", "self-reported; settings differ → orientation only"]], 0.6, 1.7, 4.4, { gap: 1.05, color: C.accent2 });
}
{
  const s = slide({ part: "Part 5", label: P[5], title: "Error analysis: when a number looks wrong", minutes: 1.25,
    notes: `The last analysis method is the most practical: when a number looks wrong, read the samples.

Most surprising numbers come from five causes. Answer extraction: the model answered correctly but in a format the filter did not expect — our GSM8K dollar-sign case. Truncation: the answer was cut off by the generation limit; thinking models in particular need a large token budget. Chat template: an instruct model evaluated without its template, or a base model with one. Thinking content: the reasoning text left inside the answer confuses the filter. And the data itself: a wrong reference answer or a broken document.

The Samples tab lets you filter for wrong answers and read them; evalkit's error report groups errors by cause automatically. The fix is then one of: correct the filter or the template in eval_project, raise the token limit, or exclude the broken result from comparisons until it is fixed.`,
    transition: "That completes the methods. Part six: where does the state of the art stand?" });
  table(s, ["Cause", "Symptom in the samples", "Fix"], [
    ["Answer extraction", "right answer, scored wrong (\"$16.00\" vs \"16\")", "fix the filter in eval_project"],
    ["Truncation", "output stops mid-answer at the token limit", "raise max_gen_toks; thinking budget"],
    ["Chat template", "rambling or format errors on instruct models", "apply_chat_template in the profile"],
    ["Thinking content", "reasoning text left in the answer", "thinking-mode settings of the profile"],
    ["Data problems", "wrong reference, broken document", "report; exclude the result meanwhile"],
  ], { x: 0.6, y: 1.65, w: 12.1, colW: [2.4, 5.4, 4.3], fs: 15, rowH: 0.7 });
  T(s, "Samples tab → filter wrong answers → read 20 of them. evalkit's error report groups errors by cause.", { x: 0.6, y: 6.0, w: 12.1, h: 0.5, fontSize: 16, italic: true, color: C.accent3 });
}

// =================================================================== PART 6 — State of the art
section("Part 6 — State of the art");
const SRC = {
  deepseek_r1: "DeepSeek-R1 card", deepseek_v31: "DeepSeek-V3.1 card", deepseek_v32: "DeepSeek-V3.2 card", deepseek_v3_chat: "DeepSeek-V3 card",
  deepseek_v3_base: "DeepSeek-V3 card", deepseek_v4: "DeepSeek-V4 card", deepseek_v4_base: "DeepSeek-V4 card", gemma2_pt: "Gemma 2 card",
  gemma3_pt: "Gemma 3 card", gemma3n: "Gemma 3n card", gemma4: "Gemma 4 card", gpt_oss: "gpt-oss card", llama31_it: "Llama 3.1 card",
  llama31_pt: "Llama 3.1 card", llama32_pt: "Llama 3.2 card", llama33_it: "Llama 3.3 card", llama4_it: "Llama 4 card", llama4_pt: "Llama 4 card",
  ministral_base: "Ministral card", mistral_small3_base: "Mistral Small 3", mistral_small3_it: "Mistral Small 3", olmo2_base: "OLMo 2 card",
  phi35_mini: "Phi-3.5 card", qwen25_report_base: "Qwen2.5 report", qwen25_report_instruct: "Qwen2.5 report", qwen25_coder_base: "Qwen2.5-Coder",
  qwen25_coder_instruct: "Qwen2.5-Coder", qwen3_2507: "Qwen3-2507 cards", smollm2_base: "SmolLM2 card", evalplus: "EvalPlus LB",
  anthropic_fable52: "Anthropic, Fable 5.2", anthropic_opus55: "Anthropic, Opus 5.5", openai_gpt6_astra: "OpenAI, GPT-6 Astra",
  google_gemini4_argon: "Gemini 4 Argon card", google_gemini4_hydrogen: "Gemini 4 Hydrogen card",
};
const N_DOCS = { "MMLU-Pro": 12032, "MMLU-Redux": 5700, "GPQA Diamond": 198, "Humanity's Last Exam": 2500, "AIME 2025": 30, "AIME 2024": 30, "MATH-500": 500, "SWE-bench Verified": 500, "IFEval": 541, "HumanEval+ (EvalPlus)": 164, "MMLU (base)": 14042, "GSM8K (base)": 1319, "MATH (base)": 5000, "HumanEval (base)": 164 };
const hwOf = (n) => (n ? 1.96 * Math.sqrt(0.25 / n) * 100 : null);
const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);
{
  const s = slide({ part: "Part 6", label: P[6], title: "How to read published numbers", minutes: 1.25,
    notes: `Before the numbers, how they were collected and how to read them.

The data comes from the dashboard's own reference collection: thirty-eight tables. Thirty-three were extracted from model cards and technical reports — DeepSeek, Qwen, Llama, Gemma, Mistral, Phi, OLMo, SmolLM, gpt-oss — plus the EvalPlus leaderboard; five are the 2026 launch tables of the frontier labs, transcribed from the official pages on the first of December: Anthropic's Claude Fable 5.2 and Opus 5.5 tables, OpenAI's GPT-6 Astra tables, and Google DeepMind's Gemini 4 Argon and Hydrogen model cards. Vendors report competitors too, and not always with the same number — GPT-6 Astra on Terminal-Bench 4.0 is 57.9 in OpenAI's table and 58.2 in Google's. When a model appears in several tables, we use its own vendor's number.

Each benchmark slide combines only columns with the same definition: no with-tools results among no-tools ones, no majority-vote numbers among pass at one, one LiveCodeBench version.

Four cautions. The numbers are self-reported and settings differ — prompts, shot counts, thinking budgets. Benchmarks leak into training data over time. Small benchmarks have large error bars, as we saw. And several benchmarks are saturating: when every frontier model scores above ninety, the benchmark no longer separates them.

In the charts, teal bars are open-weights models, grey bars closed models.`,
    transition: "First, the overview across the classic benchmarks." });
  card(s, 0.6, 1.6, 5.9, 2.45, "Where the numbers come from", "33 model-card / report tables (DeepSeek, Qwen, Llama, Gemma, …) + EvalPlus + 5 official 2026 launch tables (Anthropic, OpenAI, Google DeepMind; transcribed 2026-12-01). One value per model: its own vendor's table first.", { fs: 15 });
  card(s, 0.6, 4.2, 5.9, 2.35, "What is pooled", "only columns with the same definition: no tools, pass@1 (no cons@64), one LiveCodeBench version, prompt-strict IFEval where stated. Setting shown per source.", { fs: 15 });
  const W = [["Self-reported", "prompts, shots, thinking budgets differ"], ["Contamination", "test data leaks into training over time"], ["Error bars", "AIME ±18, GPQA ±7 points (worst case)"], ["Saturation", "> 90 % for many models → no separation"]];
  W.forEach(([h, b], i) => {
    const y = 1.6 + i * 1.25;
    circleNum(s, 6.9, y + 0.12, 0.55, "!", C.accent3, 16);
    T(s, [{ text: h, options: { bold: true, color: C.text2, breakLine: true } }, { text: b, options: { fontSize: 15 } }], { x: 7.6, y: y, w: 5.1, h: 1.1, fontSize: 18 });
  });
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 6.9, y: 6.3, w: 0.35, h: 0.25, rectRadius: 0.04, fill: { color: HEX.accent1 }, line: { color: HEX.accent1 } });
  T(s, "open weights", { x: 7.35, y: 6.25, w: 1.6, h: 0.35, fontSize: 13, valign: "middle" });
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 9.0, y: 6.3, w: 0.35, h: 0.25, rectRadius: 0.04, fill: { color: GREY }, line: { color: GREY } });
  T(s, "closed", { x: 9.45, y: 6.25, w: 1.2, h: 0.35, fontSize: 13, valign: "middle" });
}
// open-vs-closed facts computed from the data (instruct benchmarks), so the narration matches the numbers
const INST = SOTA.filter((b) => b.kind === "instruct");
const gapOf = (b) => b.top[0].value - (b.best_open ? b.best_open.value : 0);
const openLeads = INST.filter((b) => gapOf(b) === 0).map((b) => b.name);
const tiny = INST.filter((b) => gapOf(b) > 0 && gapOf(b) <= 0.5).map((b) => `${b.name} (${fmt(gapOf(b))})`);
const largest = [...INST].sort((a, b) => gapOf(b) - gapOf(a)).slice(0, 3).map((b) => `${b.name} (${fmt(gapOf(b))} points)`);
const list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a[0] || "none");
{
  const s = slide({ part: "Part 6", label: P[6], title: "State of the art at a glance", minutes: 1.5,
    notes: `This table summarises part six: for each benchmark, the best published score overall, the best open-weights model, and how many models have a published number.

On the knowledge benchmarks, the frontier is in the low nineties for MMLU-Pro and GPQA Diamond, while Humanity's Last Exam, built to resist saturation, is still below fifty without tools. On competition math, AIME 2024 and 2025 are above ninety for the best reasoning models. On code, the best LiveCodeBench v6 and SWE-bench Verified numbers are around eighty.

The most interesting column is the best open model. An open-weights model is the overall leader on ${list(openLeads)}, and within half a point on ${list(tiny)}. Given the error bars we discussed, those gaps are noise.

The bottom four rows are pre-trained base models, measured few-shot — a different regime from the instruct models above, so don't compare across the line.`,
    transition: "The gap between open and closed, as a chart." });
  const rows = SOTA.filter((b) => b.kind !== "frontier").map((b) => {
    const t = b.top[0], o = b.best_open;
    return [b.name, `${t.model}`, { text: fmt(t.value), options: { bold: true } }, o ? o.model : "—", o ? fmt(o.value) : "—", String(b.n_models)];
  });
  table(s, ["Benchmark", "Best overall", "Score", "Best open weights", "Score", "Models"], rows, { x: 0.6, y: 1.5, w: 12.1, colW: [2.35, 3.45, 0.8, 3.65, 0.8, 1.05], fs: 11, rowH: 0.32, right: [2, 4, 5] });
}
{
  const s = slide({ part: "Part 6", label: P[6], title: "Open vs. closed: the gap is small", minutes: 1.0,
    notes: `The same data as a chart, for the instruct benchmarks: grey is the best score of any model, teal the best open-weights model.

On most benchmarks the bars are close. In this data the open model leads outright on ${list(openLeads)}. The largest gaps are on ${list(largest)} — the hardest knowledge benchmarks, where the frontier closed models are still a few points ahead.

Remember the caveat: these are the vendors' own numbers. For our own decisions, the open models are what we can actually run and evaluate with our system.`,
    transition: "Those are the classic benchmarks. The newest models, released from September to November 2026, report different ones." });
  const inst = SOTA.filter((b) => b.kind === "instruct");
  s.addChart(pres.charts.BAR, [
    { name: "best overall", labels: inst.map((b) => b.name.replace(" (EvalPlus)", "")), values: inst.map((b) => b.top[0].value) },
    { name: "best open weights", labels: inst.map((b) => b.name.replace(" (EvalPlus)", "")), values: inst.map((b) => (b.best_open ? b.best_open.value : 0)) },
  ], {
    x: 0.6, y: 1.5, w: 12.1, h: 5.2, barDir: "col", barGrouping: "clustered", chartColors: [GREY, HEX.accent1], barGapWidthPct: 60,
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 10, dataLabelColor: HEX.dk1, dataLabelFontFace: "+mn-lt", dataLabelFormatCode: "0",
    valAxisMinVal: 0, valAxisMaxVal: 100, valAxisMajorUnit: 20, valGridLine: { color: "DDE6E8", size: 0.5 }, catGridLine: { style: "none" },
    showLegend: true, legendPos: "t", legendFontSize: 12, legendFontFace: "+mn-lt", legendColor: HEX.dk1, ...chartText, catAxisLabelFontSize: 11,
  });
}
{
  const s = slide({ part: "Part 6", label: P[6] + " · 2026 FRONTIER", title: "The 2026 frontier: newest models, newest benchmarks", minutes: 1.75,
    notes: `Now the newest models, released between September and November 2026: Claude Opus 5.5 in September, Gemini 4 Argon in October, Claude Fable 5.2 and Gemini 4 Hydrogen in November, and GPT-6 Astra, launched in September. These numbers come straight from the vendors' official launch pages and model cards, transcribed on the first of December.

The first thing to notice is which benchmarks they report. The classic ones — MMLU-Pro, AIME, LiveCodeBench, SWE-bench Verified — are gone from the headline tables. What remains of the knowledge benchmarks is Humanity's Last Exam, now with tools, and GPQA Diamond, which only OpenAI still reports. Everything else is agentic: Terminal-Bench 4.0 and its science variant, FrontierSWE and DeepSWE for software engineering, AutomationBench for business workflows, and ARC-AGI-2 for abstract reasoning.

The matrix shows each model's number on the benchmarks at least two of these vendors share. A star means the number comes from a competitor's table rather than the model's own vendor; a dash means nobody among these sources reports it. The picture is mixed: Claude Fable 5.2 leads Humanity's Last Exam with tools at 74.2 and Terminal-Bench-Science at 74.6; Claude Opus 5.5 leads Terminal-Bench 4.0 at 66.4; Gemini 4 Argon leads DeepSWE at 77.9; GPT-6 Astra leads GPQA Diamond at 96.0 and ARC-AGI-2 at 95.0. No model leads everything, and no two vendors report the same set.

On the right, Gemini 4 Hydrogen: its card uses yet another set — HLE-Diamond, Terminal-Bench 4.1, Agents' Last Exam v1.1 — against Claude Sonnet 5.5 and GPT-6.1 Terra, so it does not fit into the matrix. And GPT-6.2, released on November 17, published only charts, so there are no numbers to transcribe.`,
    transition: "Benchmark by benchmark, starting with Humanity's Last Exam with tools." });
  const short = { "Humanity's Last Exam (with tools)": "HLE\n(with tools)", "Terminal-Bench 4.0": "Terminal-\nBench 4.0", "Terminal-Bench-Science 0.1": "Terminal-Bench\nScience 0.1", "FrontierSWE v2": "FrontierSWE\nv2", "DeepSWE v1.1": "DeepSWE\nv1.1", "AutomationBench": "Automation-\nBench", "ARC-AGI-2": "ARC-AGI-2", "GPQA Diamond": "GPQA\nDiamond" };
  const four = FRONTIER.rows.slice(0, 4);
  const best = FRONTIER.columns.map((_, j) => Math.max(...four.map((r) => (r.cells[j] ? r.cells[j].value : -1))));
  const rows = four.map((r) => [r.model, ...r.cells.map((c, j) => (c ? { text: fmt(c.value) + (c.own ? "" : "*"), options: { bold: c.value === best[j], color: c.value === best[j] ? HEX.accent1 : HEX.dk1, align: "center" } } : { text: "—", options: { align: "center", color: "8A9AA3" } }))]);
  table(s, ["Model", ...FRONTIER.columns.map((c) => short[c] || c)], rows, { x: 0.6, y: 1.5, w: 8.6, colW: [1.8, 0.85, 0.85, 0.9, 0.85, 0.85, 0.85, 0.8, 0.85], fs: 12, rowH: 0.62 });
  T(s, "Bold = highest among these four. * = from a competitor's table (the model's own vendor does not report it). — = not reported by these sources. Each vendor: own launch page / model card, highest-available effort, safeguards on (Anthropic); settings differ.", { x: 0.6, y: 4.75, w: 8.6, h: 0.85, fontSize: 11.5, italic: true, color: C.accent5 });
  T(s, "Not reported any more by the 2026 frontier: MMLU-Pro, AIME, LiveCodeBench, SWE-bench Verified (the classic slides that follow use earlier cards).", { x: 0.6, y: 5.7, w: 8.6, h: 0.7, fontSize: 13, bold: true, color: C.accent3 });
  panel(s, 9.5, 1.5, 3.2, 5.0);
  T(s, "Gemini 4 Hydrogen card (12 Nov 2026)", { x: 9.65, y: 1.6, w: 2.9, h: 0.55, fontSize: 13, bold: true, color: C.text2 });
  table(s, ["", "Hydrogen", "Sonnet 5.5", "GPT-6.1 Terra"], [
    ["HLE-Diamond", "58.8", "53.3", "47.3"], ["Terminal-Bench 4.1¹", "57.0", "63.9", "—"], ["Agents' Last Exam v1.1", "71.6", "60.4", "69.8"],
    ["OSWorld-2.1²", "77.6", "83.9", "74.2"], ["Terminal-Bench-Sci 0.1", "51.4", "59.9", "58.3"], ["SWE-sweep", "13.5", "3.1", "5.8"],
  ], { x: 9.6, y: 2.2, w: 3.0, colW: [1.11, 0.62, 0.62, 0.65], fs: 9, rowH: 0.42 });
  T(s, "¹ cheating-adjusted  ² offline subset. Thinking level not stated on the card.", { x: 9.65, y: 5.3, w: 2.9, h: 0.9, fontSize: 10, italic: true, color: C.accent5 });
}
const ORDERED = [...SOTA.filter((b) => b.kind === "frontier"), ...SOTA.filter((b) => b.kind !== "frontier")];
ORDERED.forEach((b, idx) => {
  const top = b.top;
  const t0 = top[0], bo = b.best_open;
  const hw = hwOf(N_DOCS[b.name]);
  const gap = !bo ? ` No open-weights model reports this benchmark.` : bo.model !== t0.model ? ` The best open-weights model is ${bo.model} at ${fmt(bo.value)}, ${fmt(t0.value - bo.value)} points behind.` : ` The leader is an open-weights model.`;
  const closedTxt = t0.closed ? ` It is a closed model, as reported in the ${SRC[t0.table] || t0.source}.` : "";
  const errTxt = hw ? ` With about ${N_DOCS[b.name].toLocaleString("en-US")} questions, the worst-case 95 % interval is plus or minus ${fmt(hw)} points, so differences smaller than that are not meaningful.` : "";
  const kindTxt = b.kind === "base" ? " These are pre-trained base models, evaluated few-shot." : "";
  const notes = `${b.name}. ${b.about}${kindTxt}

The chart shows the top ${top.length} of ${b.n_models} models with a published number. The leader is ${t0.model} with ${fmt(t0.value)}.${closedTxt}${gap}${errTxt}

${b.note ? b.note + " " : ""}Sources: ${[...new Set(top.map((r) => SRC[r.table] || r.source))].join(", ")}.`;
  const s = slide({ part: "Part 6", label: `${P[6]} · ${b.kind === "frontier" ? "2026 FRONTIER · " : ""}${b.category.toUpperCase()}${b.kind === "base" ? " · BASE MODELS" : ""}`, title: b.name, minutes: 0.9, notes,
    transition: idx < ORDERED.length - 1 ? (b.kind === "frontier" && ORDERED[idx + 1].kind !== "frontier" ? `That was the 2026 frontier. Now the classic benchmarks, with the latest models that still report them — starting with ${ORDERED[idx + 1].name}.` : `Next: ${ORDERED[idx + 1].name}.`) : "Those are the numbers. Now the benchmarks themselves: what the newest ones measure — and which of them we can run." });
  const labels = top.map((r) => r.model.length > 30 ? r.model.slice(0, 29) + "…" : r.model);
  const lo = Math.max(0, Math.floor((Math.min(...top.map((r) => r.value)) - 10) / 10) * 10);
  s.addChart(pres.charts.BAR, [{ name: b.metric, labels, values: top.map((r) => r.value) }], {
    x: 0.5, y: 1.5, w: 6.9, h: 5.0, barDir: "bar", catAxisOrientation: "maxMin", barGapWidthPct: 35,
    chartColors: top.map((r) => (r.closed ? GREY : HEX.accent1)),
    showTitle: true, title: `${b.metric} · top ${top.length} of ${b.n_models}`, titleFontSize: 12, titleColor: HEX.dk2, titleFontFace: "+mn-lt",
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 10, dataLabelColor: HEX.dk1, dataLabelFontFace: "+mn-lt", dataLabelFormatCode: "0.0",
    valAxisMinVal: lo, valAxisMaxVal: 100, valAxisMajorUnit: lo >= 50 ? 10 : 20, valGridLine: { color: "DDE6E8", size: 0.5 }, catGridLine: { style: "none" }, showLegend: false,
    ...chartText, catAxisLabelFontSize: 10, valAxisLabelFontSize: 10,
  });
  const rows = top.map((r, i) => [String(i + 1), { text: r.model, options: { color: r.closed ? "5A6F7D" : HEX.dk1 } }, { text: fmt(r.value), options: { bold: true } }, SRC[r.table] || r.source]);
  table(s, ["#", "Model", "Score", "Source"], rows, { x: 7.6, y: 1.5, w: 5.1, colW: [0.38, 2.72, 0.62, 1.38], fs: 10, rowH: 0.28, boldCol: -1, right: [2] });
  const capt = `${b.about}${b.note ? " " + b.note : ""}${hw ? ` 95 % interval ≈ ±${fmt(hw)} pts.` : ""}`;
  T(s, capt, { x: 7.6, y: 5.25, w: 5.1, h: 1.35, fontSize: 11, color: C.accent5 });
});

// ----- latest benchmarks and what our system can run (same content as lecture slides 35-38; checked against
// the dataset catalog, eval_project tasks/ and configs/suites on 2026-12-01) -----
const NEWB = P[6] + " · LATEST BENCHMARKS";
{
  const s = slide({ part: "Part 6", label: NEWB, title: "The latest benchmarks (1/2): knowledge, math, code, facts", minutes: 1.25,
    notes: `To finish part six, the benchmarks themselves: what the newest ones measure, and which of them our system can run. First the classic families, in their newest, harder form.

Humanity's Last Exam, from early 2025: about 2,500 expert-written questions across many fields, some with images, built so that it would not saturate quickly — the best models are still below fifty percent without tools. SuperGPQA, also 2025: over twenty-six thousand graduate-level multiple-choice questions in 285 disciplines, far broader than GPQA. GPQA Diamond: the 198 hardest "Google-proof" science questions. MMLU-Pro and MMLU-Redux are the two repairs of MMLU: ten options instead of four with more reasoning, and a re-annotation that removes wrong answer keys.

For math, the trend is fresh competitions: AIME 2025 and HMMT February 2025, thirty problems each, used because older sets leaked into training data. For code, LiveCodeBench collects contest problems by date, so a model can be tested only on problems published after its training cut-off. And SimpleQA measures short factual answers, graded correct, incorrect or not attempted — so a model that abstains is better than one that guesses wrong; SimpleQA Verified is a cleaned 1,000-question version.`,
    transition: "The second group is newer still: agents, tools, instructions, long context and judges." });
  table(s, ["Benchmark", "Since", "What it measures", "Scoring"], [
    ["Humanity's Last Exam (HLE)", "2025", "~2,500 expert questions across many fields (some with images), built to stay hard", "accuracy; no tools vs. with tools"],
    ["SuperGPQA", "2025", "26,529 graduate-level multiple-choice questions in 285 disciplines", "accuracy"],
    ["GPQA Diamond", "2023", "198 \"Google-proof\" graduate science questions", "accuracy"],
    ["MMLU-Pro · MMLU-Redux 2.0", "2024", "10-option, reasoning-heavy MMLU successor · MMLU with corrected answer keys", "accuracy"],
    ["AIME 2025 · HMMT Feb 2025", "2025", "fresh competition math, 30 problems each (avoids leaked older sets)", "pass@1 / avg@n"],
    ["LiveCodeBench v6", "2024–", "contest problems collected by date (LeetCode, AtCoder, Codeforces)", "pass@1, hidden tests"],
    ["SimpleQA · SimpleQA Verified", "2024 · 2025", "short fact questions; abstaining beats guessing wrong", "correct / incorrect / not attempted"],
  ], { x: 0.6, y: 1.55, w: 12.1, colW: [2.75, 1.05, 5.45, 2.85], fs: 13, rowH: 0.55 });
  T(s, "Trend: harder (HLE, SuperGPQA), cleaner (MMLU-Redux, SimpleQA Verified) and fresher (AIME / HMMT by year, LiveCodeBench windows).", { x: 0.6, y: 6.35, w: 12.1, h: 0.45, fontSize: 14, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 6", label: NEWB, title: "The latest benchmarks (2/2): agents, tools, context", minutes: 1.25,
    notes: `The second group is where evaluation is moving.

Agentic coding: SWE-bench Verified gives the model a real GitHub repository and an issue; inside an agent scaffold it must produce a patch that makes the repository's tests pass. SWE-bench Pro, from 2025, is a harder, more contamination-resistant successor. Terminal-Bench tests tasks done in a real shell.

Tool use: BFCL, the Berkeley function-calling leaderboard, checks whether the model calls functions with the right arguments, in version 3 over several turns; τ²-bench simulates a customer-service conversation where both the agent and a simulated user act on a shared environment. BrowseComp asks for facts that can only be found by browsing the web persistently.

Instruction following: IFEval checks verifiable format constraints; IFBench adds fifty-eight new, unseen constraint types to test generalisation. Arena-Hard version 2 takes hard real-user prompts and lets a strong judge model compare the answer with a baseline's. Long context: LongBench v2, RULER and MRCR test understanding, retrieval and multi-round reference resolution at 128K to a million tokens. And for vision-language models, MMMU and MMMU-Pro ask college-level questions about charts and diagrams.

What these have in common: many need an environment, tools or a judge — not just a question and an answer key.`,
    transition: "So which of these can our system run?" });
  table(s, ["Benchmark", "Since", "What it measures", "Scoring"], [
    ["SWE-bench Verified · Pro", "2024 · 2025", "fix real GitHub issues inside an agent scaffold; repository tests must pass", "% resolved"],
    ["Terminal-Bench", "2025", "complete multi-step tasks in a real shell environment", "% tasks solved"],
    ["BFCL v3 · τ²-bench", "2024 · 2025", "function calling over several turns · tool use with a simulated user", "accuracy · pass^k"],
    ["BrowseComp", "2025", "hard-to-find facts that require persistent web browsing", "accuracy"],
    ["IFEval · IFBench", "2023 · 2025", "verifiable format constraints · 58 new, unseen constraint types", "prompt / instruction accuracy"],
    ["Arena-Hard v2", "2025", "hard real-user prompts, answer judged against a baseline model", "win rate (LLM judge)"],
    ["LongBench v2 · RULER · MRCR", "2024–25", "long-document understanding, retrieval, multi-round reference at 128K–1M tokens", "accuracy"],
    ["MMMU · MMMU-Pro", "2023 · 2024", "college-level questions about images, charts and diagrams", "accuracy"],
  ], { x: 0.6, y: 1.55, w: 12.1, colW: [2.75, 1.15, 5.5, 2.7], fs: 13, rowH: 0.49 });
  T(s, "Trend: from question → answer key to environments, tools and judges — evaluation of what a model does, not only what it knows.", { x: 0.6, y: 6.35, w: 12.1, h: 0.45, fontSize: 14, italic: true, color: C.accent5 });
}
{
  const RUN = ["MMLU-Pro · MMLU-Redux 2.0", "SuperGPQA", "AIME 2024 / 2025", "HMMT Feb + Nov 2025", "MATH-500", "LiveCodeBench v6 (Feb–May 2025, 131 problems)", "IFEval · IFBench", "SimpleQA* · MT-Bench*", "LongBench v2 · RULER · BABILong", "BBH · MuSR · CRUXEval"];
  const DATA = ["GPQA Diamond / Main — gated on Hugging Face", "Vision card: MMMU, MMMU-Pro, MathVista, MathVision + 16 tasks — data not downloaded", "AIME 2026 · HMMT Feb 2026 — new problem sets"];
  const NO = ["Humanity's Last Exam — no task yet (gated data, free-form grading)", "Arena-Hard v2 — pairwise judging not implemented", "MRCR, ARC-AGI-2 — not implemented", "SWE-bench, FrontierSWE, DeepSWE, Terminal-Bench, Aider — agent environments", "AutomationBench, Agents' Last Exam, OSWorld — app and computer-use environments", "BFCL v3, τ²-bench — multi-turn tool calling", "BrowseComp, HLE with search — needs the internet"];
  const s = slide({ part: "Part 6", label: NEWB, title: "Can our system run them?", minutes: 1.5,
    notes: `Here is the honest answer, checked against our dataset catalog, eval_project's task folders and its suites.

On the left, what runs today, offline, with the data on disk: MMLU-Pro and MMLU-Redux 2.0, SuperGPQA, AIME 2024 and 2025, HMMT February and November 2025, MATH-500, LiveCodeBench version 6 — the February-to-May 2025 window, 131 problems, executed in our sandbox — IFEval and IFBench, SimpleQA and MT-Bench, long context with LongBench v2, RULER and BABILong, and BBH, MuSR and CRUXEval. Most of these are in the Qwen-report and Qwen3.5-card suites, which reproduce published settings. The two with an asterisk are graded by a judge model running locally — the scoring procedure is the official one, but the judge is not the vendors' frontier judge, so compare with care.

In the middle, benchmarks where the task definition exists but the data is missing: GPQA is gated on Hugging Face and was never downloaded; the twenty vision tasks of the Qwen3.5 card — MMMU, MMMU-Pro, MathVista and more — are defined, but their images must be downloaded first; and the 2026 competitions need their new problem sets.

On the right, what we cannot run today: Humanity's Last Exam has no task yet; Arena-Hard needs pairwise judging; MRCR isn't implemented; and the agentic families — SWE-bench and Terminal-Bench, multi-turn tool calling like BFCL and τ²-bench, and browsing like BrowseComp — need environments or internet access that our offline, single-turn design does not provide. That includes almost everything the 2026 launch tables lead with: FrontierSWE, DeepSWE, Terminal-Bench 4.0, AutomationBench, Agents' Last Exam and OSWorld are all agent or computer-use benchmarks, and ARC-AGI-2 is not implemented. Only GPQA Diamond, which the GPT-6 Astra table still reports, is within reach — once its gated data is downloaded. For those, the dashboard shows the published numbers instead — as in the benchmark slides you just saw.`,
    transition: "What would it take to close those gaps?" });
  const cols = [["Runs today, offline", RUN, C.accent4, "* graded by a local judge model — the official procedure, but not the vendors' judge"], ["Task ready — data missing", DATA, C.accent2, "download on a connected machine, copy into eval_project/data/"], ["Not supported", NO, C.accent3, "the dashboard shows published numbers for these"]];
  cols.forEach(([h, items, col, foot], i) => {
    const x = 0.6 + i * 4.1, w = 3.9;
    panel(s, x, 1.55, w, 5.25);
    s.addShape(SH.OVAL, { x: x + 0.2, y: 1.72, w: 0.75, h: 0.75, fill: { color: col }, line: { color: col } });
    T(s, String(items.length), { x: x + 0.2, y: 1.72, w: 0.75, h: 0.75, fontSize: 24, bold: true, color: C.background1, align: "center", valign: "middle" });
    T(s, h, { x: x + 1.1, y: 1.72, w: w - 1.25, h: 0.75, fontSize: 19, bold: true, color: C.text2, valign: "middle", fontFace: "Cambria" });
    T(s, items.map((t, j) => ({ text: t, options: { bullet: true, breakLine: j < items.length - 1 } })), { x: x + 0.2, y: 2.6, w: w - 0.35, h: 3.35, fontSize: 12.5, paraSpaceAfter: 2 });
    T(s, foot, { x: x + 0.2, y: 6.0, w: w - 0.35, h: 0.7, fontSize: 11.5, italic: true, color: C.accent5 });
  });
}
{
  const s = slide({ part: "Part 6", label: NEWB, title: "Closing the gaps: what it would take", minutes: 1.25,
    notes: `For each gap, what it would take — ordered by effort.

Low effort: data. GPQA needs an access request on Hugging Face; the vision tasks and the 2026 competitions need their datasets downloaded on a connected machine and copied into eval_project's data folder. The task definitions exist, or are a few lines of YAML following the AIME and HMMT tasks.

Medium effort: new tasks with a grader. Humanity's Last Exam's text questions could be a generation task with exact-match answers plus a judge for free-form ones — the data is gated as well. MRCR is a task definition over its published conversations. Arena-Hard version 2 needs pairwise judging; evalkit already runs local judge models, but the official benchmark uses a frontier judge, so our numbers would be for internal comparison only.

High effort: agents. Multi-turn tool calling needs a tool loop through the chat API with simulated environments and users. Agentic coding needs a Docker image per task, an agent scaffold and runs of many minutes per problem — our sandbox only executes short programs against unit tests.

And out of scope by design: browsing benchmarks need the internet, which contradicts the offline principle. For those, published numbers are the right tool.`,
    transition: "Let me wrap up." });
  table(s, ["Gap", "Benchmarks", "What is needed", "Effort"], [
    ["Data (gated or new)", "GPQA · vision card · AIME 2026 · HMMT Feb 2026", "download on a connected machine, copy into eval_project/data/; task YAML exists or follows AIME / HMMT", { text: "Low", options: { bold: true, color: HEX.accent4 } }],
    ["New task + grader", "HLE (text) · MRCR · ARC-AGI-2", "task definition, answer extraction; LLM grader for HLE's free-form answers (HLE data gated too)", { text: "Medium", options: { bold: true, color: HEX.accent2 } }],
    ["Pairwise judging", "Arena-Hard v2", "pairwise prompts on a local judge model (evalkit judges); not comparable with the official frontier judge", { text: "Medium", options: { bold: true, color: HEX.accent2 } }],
    ["Multi-turn tool use", "BFCL v3 · τ²-bench", "tool-call loop over the chat API, simulated environments and users", { text: "High", options: { bold: true, color: HEX.accent3 } }],
    ["Agent environments", "SWE-bench · FrontierSWE · DeepSWE · Terminal-Bench 4.0 · Aider", "Docker image per task, agent scaffold, long runs; today's sandbox only runs short programs", { text: "High", options: { bold: true, color: HEX.accent3 } }],
    ["Computer-use / app environments", "OSWorld · AutomationBench · Agents' Last Exam", "virtual desktops or connected app sandboxes, graded end states", { text: "High", options: { bold: true, color: HEX.accent3 } }],
    ["Internet access", "BrowseComp · HLE with search", "a web-search tool — contradicts the offline design; use published numbers", { text: "Out of scope", options: { bold: true, color: HEX.accent5 } }],
  ], { x: 0.6, y: 1.55, w: 12.1, colW: [2.2, 3.1, 5.4, 1.4], fs: 13, rowH: 0.56 });
  T(s, "Until then: Reference → Compare with mine places our runs among the published numbers for every benchmark we can run, and the published tables cover the rest.", { x: 0.6, y: 6.3, w: 12.1, h: 0.5, fontSize: 14, italic: true, color: C.accent5 });
}

// =================================================================== Wrap-up
section("Wrap-up");
{
  const s = slide({ part: "Wrap-up", label: "SUMMARY", title: "Take-aways", minutes: 1.25,
    notes: `To summarise in six sentences.

The purpose: evaluation numbers good enough to base decisions on — checkpoints, regressions, comparisons, releases.

The structure: eval_project computes every score, offline and reproducibly; eval_dashboard runs, stores, compares and explains them.

The benchmarks: thirteen capability areas, four request types, and metrics whose details — filters, variants, directions — matter as much as the model.

The workflow: eight steps from click to database, with a job folder as the single source of truth and resume from cache.

The analysis: every score with its interval; paired tests and corrections for comparisons; checkpoint tracking with alerts; published models as orientation, not proof.

And the state of the art: open-weights models are close to the frontier on most benchmarks — and often within the error bar. Of the newest benchmarks, we run the knowledge, math, code and instruction ones offline today; agents, tool use and browsing remain published-numbers-only.

Thank you. Questions?`,
    transition: "" }, "DARK");
  const K = [["Purpose", "numbers good enough for decisions"], ["Structure", "evalkit computes; the dashboard runs, stores, explains"], ["Benchmarks", "13 areas · 4 request types · metric details matter"], ["Workflow", "8 steps · job folder = source of truth · resume"], ["Analysis", "intervals · paired tests · alerts · published = orientation"], ["State of the art", "open models close to the frontier, often within noise"]];
  K.forEach(([h, b], i) => {
    const x = 0.6 + (i % 2) * 6.15, y = 1.6 + Math.floor(i / 2) * 1.5;
    panel(s, x, y, 5.95, 1.3, "1A4B5D");
    circleNum(s, x + 0.25, y + 0.35, 0.6, i + 1, C.accent2, 17);
    T(s, h, { x: x + 1.05, y: y + 0.15, w: 4.7, h: 0.45, fontSize: 19, bold: true, color: C.background1 });
    T(s, b, { x: x + 1.05, y: y + 0.62, w: 4.7, h: 0.55, fontSize: 15, color: "B8CBD1" });
  });
  T(s, "Questions?", { x: 0.6, y: 6.1, w: 6, h: 0.7, fontSize: 32, bold: true, color: C.accent2, fontFace: "Cambria" });
  T(s, "Docs: localhost:4000/docs · training deck · this lecture's script", { x: 6.2, y: 6.25, w: 6.5, h: 0.45, fontSize: 14, color: "B8CBD1", align: "right" });
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  fs.writeFileSync(path.join(__dirname, "slides.json"), JSON.stringify(META, null, 2));
  const total = META.reduce((a, m) => a + m.minutes, 0);
  console.log("wrote", OUT, META.length, "slides,", total.toFixed(2), "minutes");
})();
