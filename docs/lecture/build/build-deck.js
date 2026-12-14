// Builds docs/lecture/llm-evaluation-lecture.pptx (v2, four-part structure) and build/slides.json
// (slide titles, parts, timing, speaker notes and transitions; used by build-script.py).
//   NODE_PATH=d:\cosmos\eval_dashboard\.tools\lecture-node\node_modules
//   node docs\lecture\build\build-deck.js     (theme helper: build/vendor/apply_theme.js, PPTX_SKILL_DIR overrides)
//   LECTURE_OUT=<file.pptx> writes the deck elsewhere; slides.json is always rewritten
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const { applyTheme } = require(process.env.PPTX_SKILL_DIR ? path.join(process.env.PPTX_SKILL_DIR, "scripts", "apply_theme.js") : path.join(__dirname, "vendor", "apply_theme.js"));

const OUT = process.env.LECTURE_OUT ? path.resolve(process.env.LECTURE_OUT) : path.resolve(__dirname, "..", "llm-evaluation-lecture.pptx");
const IMG = path.resolve(__dirname, "img");

const THEME = {
  name: "Eval Lecture",
  headFontFace: "Cambria",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "1B2A33", lt1: "FFFFFF", dk2: "123B4A", lt2: "EDF3F4",
    accent1: "0F7C80", accent2: "E3A13B", accent3: "C5523F", accent4: "4E8F5A",
    accent5: "5A6F7D", accent6: "7A5BA6", hlink: "0F7C80", folHlink: "5A6F7D",
  },
};
const HEX = THEME.colors;
const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = "Building an LLM evaluation system";
pres.subject = "Lecture: model evaluation, metrics and benchmarks, eval_project + eval_dashboard, state of the art";
pres.author = "eval_dashboard";
const C = pres.SchemeColor;
const SH = pres.shapes;
const FORM = "Cambria Math";

pres.defineSlideMaster({
  title: "TITLE_DARK",
  background: { color: HEX.dk2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.7, y: 1.0, w: 6.4, h: 2.3, fontSize: 40, bold: true, color: C.background1, fontFace: "Cambria", valign: "bottom", align: "left", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.7, y: 3.5, w: 6.4, h: 1.4, fontSize: 20, color: C.background2, valign: "top", margin: 0 }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "CONTENT",
  background: { color: "FFFFFF" },
  margin: [0.5, 0.6, 0.6, 0.6],
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.62, w: 12.1, h: 0.75, fontSize: 30, bold: true, color: C.text2, fontFace: "Cambria", valign: "middle", align: "left", margin: 0 }, text: "" } },
    { text: { text: "Building an LLM evaluation system", options: { x: 0.6, y: 7.02, w: 6, h: 0.3, fontSize: 11, color: C.accent5, margin: 0 } } },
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
function card(s, o) {
  const { x, y, w, h, head, body, num, color = C.accent1, fs = 17, hfs = 19, fill = C.background2 } = o;
  panel(s, x, y, w, h, fill);
  let tx = x + 0.2;
  if (num !== undefined) { circleNum(s, x + 0.2, y + 0.18, 0.44, num, color, 15); tx = x + 0.78; }
  T(s, head, { x: tx, y: y + 0.15, w: x + w - tx - 0.12, h: 0.5, fontSize: hfs, bold: true, color: C.text2, valign: "middle" });
  T(s, body, { x: x + 0.2, y: y + 0.75, w: w - 0.4, h: h - 0.85, fontSize: fs, paraSpaceAfter: 3 });
}
function box(s, x, y, w, h, text, o = {}) {
  const fill = o.fill || C.background2;
  s.addShape(SH.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.06, fill: { color: fill }, line: { color: o.line || fill, width: 1 } });
  T(s, text, { x: x + 0.08, y, w: w - 0.16, h, fontSize: o.fs || 15, bold: !!o.bold, color: o.color || C.text1, align: o.align || "center", valign: "middle", fontFace: o.font });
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
  // a cell is a string, or { text, options } to style one cell (options override the row defaults)
  const body = rows.map((r, i) => r.map((t, j) => {
    const cell = typeof t === "object" && t !== null ? t : { text: t };
    return { text: cell.text, options: Object.assign({ fontSize: fs, color: HEX.dk1, fill: { color: i % 2 ? HEX.lt1 : HEX.lt2 }, bold: (o.boldCol ?? 0) === j }, cell.options || {}) };
  }));
  s.addTable([hdr, ...body], { x: o.x ?? 0.6, y: o.y ?? 1.55, w: o.w ?? 12.1, colW: o.colW, border: { type: "solid", pt: 0.75, color: "D2DEE1" }, valign: "middle", margin: [0.03, 0.07, 0.03, 0.07], rowH: o.rowH, autoPage: false });
}
const bullets = (items, o = {}) => items.map((t, i) => ({ text: t, options: Object.assign({ bullet: true, breakLine: i < items.length - 1 }, o) }));
function formula(s, x, y, w, h, label, expr, o = {}) {
  panel(s, x, y, w, h, C.text2);
  T(s, label, { x: x + 0.2, y: y + 0.08, w: w - 0.4, h: 0.34, fontSize: 14, bold: true, color: C.accent2 });
  T(s, expr, { x: x + 0.2, y: y + 0.42, w: w - 0.4, h: h - 0.5, fontSize: o.fs || 18, color: C.background1, fontFace: FORM, valign: "middle", objectName: o.eq ? "eq:" + o.eq : undefined });
}
function hbar(s, x, y, w, h, labels, values, title, o = {}) {
  s.addChart(pres.charts.BAR, [{ name: title, labels, values }], {
    x, y, w, h, barDir: "bar", chartColors: [o.color || HEX.accent1], barGapWidthPct: 45,
    catAxisOrientation: "maxMin", valAxisMinVal: 0, valAxisMaxVal: o.max || 100, valAxisMajorUnit: o.major || 20,
    showTitle: true, title, titleFontSize: 13, titleColor: HEX.dk2, titleFontFace: "+mn-lt",
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 12, dataLabelColor: HEX.dk1, dataLabelFontFace: "+mn-lt", dataLabelFormatCode: o.fmt || "0.0",
    catAxisLabelColor: HEX.dk1, valAxisLabelColor: HEX.accent5, catAxisLabelFontSize: 12, valAxisLabelFontSize: 12, catAxisLabelFontFace: "+mn-lt", valAxisLabelFontFace: "+mn-lt",
    valGridLine: { color: "DDE6E8", size: 0.5 }, catGridLine: { style: "none" }, showLegend: false,
  });
}
function divider(meta, partNo, items) {
  const s = slide(meta, "DARK");
  T(s, "PART " + partNo, { x: 0.6, y: 1.7, w: 5.5, h: 0.6, fontSize: 22, bold: true, color: C.accent2, charSpacing: 3 });
  T(s, meta.big, { x: 0.6, y: 2.3, w: 5.6, h: 2.2, fontSize: 38, bold: true, color: C.background1, fontFace: "Cambria" });
  panel(s, 6.7, 1.6, 6.0, 0.6 + items.length * 0.95, "1A4B5D");
  items.forEach(([num, t, sl], i) => {
    const y = 1.9 + i * 0.95;
    circleNum(s, 7.0, y, 0.55, num, C.accent2, 14);
    T(s, t, { x: 7.75, y: y - 0.05, w: 3.9, h: 0.65, fontSize: 19, color: C.background1, valign: "middle" });
    T(s, sl, { x: 11.5, y, w: 1.0, h: 0.55, fontSize: 14, color: "B8CBD1", valign: "middle", align: "right" });
  });
  return s;
}
const SRC = (t) => ({ fontSize: 12, color: C.accent5, italic: true });

// =================================================================== 1. Title + agenda
section("Introduction");
{
  const meta = { part: "Introduction", title: "Building an LLM evaluation system", minutes: 0.75,
    notes: `Good morning. Today's topic is model evaluation for large language models — how to measure a model so that the number can actually support a decision — and the two systems we built for it: evalkit, our evaluation toolkit, and eval_dashboard, the web application on top of it.

The talk has four parts. Part one is an overview: why evaluation matters, what makes it technically hard and how each difficulty can be solved, and the basic concepts. Part two goes through every metric we use with a small worked example, and then the benchmarks, grouped by the metric they use. Part three is our own system in detail: architecture, what is distinctive compared with other frameworks, and how to use it step by step. Part four looks outward: how evaluation has evolved and what the latest published models score on the benchmarks people report today.`,
    transition: "Let's start with the first question: why do we evaluate at all?" };
  const s = pres.addSlide({ masterName: "TITLE_DARK", sectionTitle: currentSection });
  s.addText(meta.title, { placeholder: "title" });
  s.addText("Model evaluation, metrics and benchmarks, our evaluation system, and the state of the art", { placeholder: "body" });
  s.addNotes(meta.notes + "\n\nTransition: " + meta.transition);
  META.push({ n: 1, part: meta.part, title: meta.title, minutes: meta.minutes, notes: meta.notes, transition: meta.transition });
  T(s, "eval_project (evalkit) · eval_dashboard · ~35 minutes", { x: 0.7, y: 5.3, w: 6.4, h: 0.4, fontSize: 16, color: "B8CBD1" });
  panel(s, 7.7, 0.9, 5.0, 5.7, "1A4B5D");
  T(s, "Agenda", { x: 8.0, y: 1.1, w: 4.4, h: 0.5, fontSize: 22, bold: true, color: C.background1, fontFace: "Cambria" });
  const items = [["1", "Overview of model evaluation", "why · challenges · concepts"], ["2", "Metrics and benchmarks", "worked examples · by metric"], ["3", "eval_project & eval_dashboard", "architecture · features · usage"], ["4", "Trends and state of the art", "timeline · latest results"]];
  items.forEach(([n, t, sub], i) => {
    const y = 1.85 + i * 1.12;
    circleNum(s, 8.0, y, 0.55, n, C.accent2, 16);
    T(s, t, { x: 8.75, y: y - 0.08, w: 3.8, h: 0.45, fontSize: 19, bold: true, color: C.background1 });
    T(s, sub, { x: 8.75, y: y + 0.36, w: 3.8, h: 0.4, fontSize: 15, color: "B8CBD1" });
  });
}

// =================================================================== PART 1
section("Part 1 — Overview");
const P1 = "PART 1 · OVERVIEW OF MODEL EVALUATION";
divider({ part: "Part 1", title: "Part 1 — Overview of model evaluation", big: "Overview of model evaluation", minutes: 0.5,
  notes: `Part one has three sections. First, why evaluation is necessary — I'll frame it as the decisions it drives and what it costs when the measurement is wrong. Second, the technical challenges: there are about ten recurring problems, and for each one I'll show the general solution and how our two projects implement it. Third, the core concepts and methods that the rest of the talk relies on.`,
  transition: "So — why is evaluation necessary?" }, 1,
  [["1.1", "Why evaluation is necessary", "slide 3"], ["1.2", "Technical challenges and solutions", "4–5"], ["1.3", "Concepts and methods", "6–7"]]);

{
  const s = slide({ part: "Part 1", label: P1 + "  ·  1.1 WHY", title: "Why model evaluation is necessary", minutes: 1.25,
    notes: `Evaluation is not a report card; it is an input to decisions. Five of them matter most. Checkpoint selection: which of the checkpoints from a training run do we keep. Regression detection: did a data or hyper-parameter change make something worse — and we want to see it after one checkpoint, not at release. Model comparison: is model B really better than model A, or is the difference noise. Release gating: does the model meet the bar on the capabilities and behaviours we promised. And verifying published claims: does a technical report's number hold on our hardware with our settings.

The cost of being wrong is real. On the right are four bugs from our own pipeline. None of them crashed anything; they just produced wrong numbers. Every MATH answer was scored wrong on Windows because a library's timeout failed silently. GSM8K compared "$16.00" and "16" as strings. vLLM's greedy outputs changed between identical runs. And a 50-question sample moved HellaSwag by almost 14 points. If such numbers drive checkpoint selection, you ship the wrong model.`,
    transition: "Those bugs are examples of the general technical challenges — let's go through them one by one, with their solutions." });
  const D = [["Checkpoint selection", "which training checkpoint to keep"], ["Regression detection", "catch drops after one checkpoint"], ["Model comparison", "is B really better than A?"], ["Release gating", "meet the bar before shipping"], ["Claim verification", "do published numbers hold for us?"]];
  T(s, "Decisions evaluation drives", { x: 0.6, y: 1.55, w: 5.8, h: 0.45, fontSize: 21, bold: true, color: C.text2, fontFace: "Cambria" });
  D.forEach(([h, b], i) => {
    const y = 2.15 + i * 0.93;
    circleNum(s, 0.6, y + 0.05, 0.5, i + 1, C.accent1);
    T(s, [{ text: h, options: { bold: true, color: C.text2, breakLine: true } }, { text: b, options: { fontSize: 16 } }], { x: 1.3, y: y - 0.05, w: 5.0, h: 0.8, fontSize: 19 });
  });
  T(s, "Cost of being wrong — silent bugs we found", { x: 6.7, y: 1.55, w: 6.0, h: 0.45, fontSize: 21, bold: true, color: C.text2, fontFace: "Cambria" });
  const st = [["0 %", "MATH on Windows: math_verify's timeout failed, every answer scored wrong"], ["32 / 1,319", "GSM8K answers right but scored wrong: \"$16.00\" ≠ \"16\""], ["6–40 %", "greedy vLLM outputs differing between two identical runs"], ["+13.9 pts", "HellaSwag shift caused by a 50-question sample"]];
  st.forEach(([n, l], i) => {
    const x = 6.7 + (i % 2) * 3.05, y = 2.15 + Math.floor(i / 2) * 2.35;
    panel(s, x, y, 2.9, 2.2);
    T(s, n, { x: x + 0.2, y: y + 0.15, w: 2.6, h: 0.7, fontSize: 30, bold: true, color: C.accent3, fontFace: "Cambria", valign: "middle" });
    T(s, l, { x: x + 0.2, y: y + 0.9, w: 2.55, h: 1.2, fontSize: 15 });
  });
}
const CH = ["Challenge", "Why it is hard", "General solution", "How evalkit / eval_dashboard solve it"];
const CHW = [2.0, 2.9, 3.0, 4.2];
{
  const s = slide({ part: "Part 1", label: P1 + "  ·  1.2 CHALLENGES", title: "Technical challenges and solutions (1/2)", minutes: 1.5,
    notes: `Here are the first five challenges, each with the general solution and our implementation.

Reproducibility: chat template, number of shots and decoding settings each move scores by points. The solution is to pin everything and refuse silent changes; evalkit puts all of it in YAML, records it in every job's manifest, sends every sampling parameter explicitly and refuses to resume a job if a result-relevant setting changed.

Answer extraction: free-text answers must be parsed; a regex miss is scored as wrong. We store every raw output, report how often an answer was found, and fixed concrete cases like number formats.

Sampling error: a benchmark is a sample of questions — plus or minus 98 over root n points. Every number gets a standard error and an interval, and comparisons use paired tests and Holm correction.

Contamination: test data leaks into training data. We use dated and relabelled sets and compare published scores only like for like — we do not run n-gram decontamination.

Offline data: our machines have no internet, but the harness downloads datasets at run time. We patch the loader to serve local files, and verified by actually building every task that 1,260 of 13,296 tasks run offline.`,
    transition: "Five more challenges concern execution, judges, cost, published numbers and operations." });
  table(s, CH, [
    ["Reproducibility (prompts, templates, decoding)", "template, shots and sampling settings move scores by points", "pin and record every setting; refuse silent changes", "YAML model profiles + suites; job manifest records settings, seeds, versions, dataset revisions; resume refused on changes; all sampling knobs sent"],
    ["Answer extraction", "free-text answers; a regex miss is scored as wrong", "robust extractors; report extraction rate; keep raw outputs", "samples.jsonl per document; strict vs flexible gap; answer_found; canonical_numbers, math_equiv"],
    ["Sampling error", "finite question sets: ±98/√n points", "intervals, paired tests, multiple-comparison correction", "SE + 95 % CI on every result; Wilson; exact McNemar on identical documents; Holm"],
    ["Contamination", "test items leak into training data", "dated / relabelled / private sets; compare like with like", "LiveCodeBench date window, MMLU-Redux; published scores mapped only when settings match"],
    ["Offline data", "harness downloads data at run time; air-gapped servers", "local mirror + loader patch; verify by building", "offline.install() serves data/ in memory; revisions pinned; 1,260 of 13,296 tasks verified runnable"],
  ], { colW: CHW, fs: 13, rowH: [0.4, 0.98, 0.82, 0.82, 0.82, 0.98] });
}
{
  const s = slide({ part: "Part 1", label: P1 + "  ·  1.2 CHALLENGES", title: "Technical challenges and solutions (2/2)", minutes: 1.5,
    notes: `Code execution: code benchmarks run programs written by the model, which is unsafe. Our sandbox runs each program in a separate, limited process with a guard, and runs a self-test before scoring anything; Docker is available for untrusted code.

Judge bias: LLM judges prefer certain positions, longer answers, and their own outputs. We use a separate, stronger judge, swap the order in pairwise comparisons, pin the judge prompt version and validate against human labels.

Cost and latency: a single suite can be over a hundred thousand requests and many hours. We run replicas concurrently, cache requests so a resumed job never pays twice, and support seeded partial runs for development.

Published numbers: a report's MMLU is not necessarily your MMLU. We built reproduction suites — our Qwen3-4B-Base results match the Qwen3 report within about a point — and the dashboard maps a published benchmark only when the setting matches and ranks with each source's own formula.

Finally, operations: evalkit stops at the first failed task, and on Windows even reading a file at the wrong moment can crash a run. We validate before starting, keep finished results, make resume cheap, and drive the dashboard from progress events.`,
    transition: "With the challenges in mind, let me define the concepts and methods we'll use throughout." });
  table(s, CH, [
    ["Code execution", "model-written programs are unsafe to run", "isolate, limit resources, self-test before scoring", "sandbox: separate process, Job Object / rlimits, Python guard, self-test; Docker backend; 164/164 HumanEval references pass"],
    ["Judge bias", "position, length and self-preference bias", "separate stronger judge; swap order; validate vs humans", "pinned MT-Bench / SimpleQA protocols; order swapped; judge validate (3,355 human verdicts); parse failures counted"],
    ["Cost / latency", "10⁴–10⁵ requests per suite; hours per run", "concurrency, caching, partial runs", "replicas + concurrency; request cache & resume; seeded subsets; MMLU = 56,168 requests"],
    ["Comparing with published numbers", "different prompts, shots and aggregation", "compare like with like; use the source's formula", "reproduction suites (Qwen3-4B-Base within ~1 pt); mapping only when settings match; fair per-source ranking"],
    ["Failures in long runs", "one failed task stops the job; Windows file locking", "validate early, keep finished work, resume cheaply", "pre-checks; progress events; dashboard never reads a live job.json; Resume / exclude"],
  ], { colW: CHW, fs: 13, rowH: [0.4, 0.98, 0.98, 0.82, 0.98, 0.98] });
}
{
  const s = slide({ part: "Part 1", label: P1 + "  ·  1.3 CONCEPTS", title: "Concepts (1/2): how a model is asked and scored", minutes: 1.25,
    notes: `Three concepts on top, one on the bottom.

Base versus instruct: a base model continues text, so it is evaluated with few-shot examples and no chat template. An instruct model must be prompted through its chat template; using the wrong style typically costs many points.

Zero- and few-shot: the number of solved examples in the prompt is part of the benchmark definition. The same model scores 63.4 on MBPP at 3-shot in one report and 74.9 at 0-shot in another.

Chain-of-thought: the model reasons before answering; thinking models do so inside a think block and may need tens of thousands of tokens.

At the bottom, the two scoring methods. Log-likelihood scoring asks the model for the probability of each given option and picks the most likely — cheap and deterministic, but it needs the prompt log-probabilities, which only the completions endpoint provides. Generation scoring lets the model write an answer, extracts it with a filter, and compares it with the reference — this is the only option for chat endpoints and thinking models.`,
    transition: "The second concept slide covers judges, pairwise comparisons and partial evaluation." });
  card(s, { x: 0.6, y: 1.55, w: 3.9, h: 2.15, head: "Base vs instruct", body: "Base: continue text, few-shot, no template. Instruct: chat template (and thinking switch).", num: 1, fs: 16 });
  card(s, { x: 4.7, y: 1.55, w: 3.9, h: 2.15, head: "Zero- / few-shot", body: "k solved examples in the prompt. Same model: MBPP 63.4 (3-shot) vs 74.9 (0-shot).", num: 2, fs: 16 });
  card(s, { x: 8.8, y: 1.55, w: 3.9, h: 2.15, head: "Chain-of-thought", body: "Reason first, then answer. Thinking models: <think>…</think>, up to 32k–82k tokens.", num: 3, fs: 16 });
  panel(s, 0.6, 3.9, 5.95, 2.95);
  T(s, "Log-likelihood scoring", { x: 0.8, y: 4.0, w: 5.5, h: 0.42, fontSize: 18, bold: true, color: C.text2 });
  box(s, 0.8, 4.5, 2.2, 0.62, "question + option", { fill: C.background1, fs: 14 });
  arrow(s, 3.02, 4.81, 3.35, 4.81);
  box(s, 3.37, 4.5, 2.95, 0.62, "Σ log p(option tokens)", { fill: C.background1, fs: 14 });
  box(s, 0.8, 5.3, 5.52, 0.55, "pick argmax over options → acc / acc_norm", { fill: C.background1, fs: 14, bold: true });
  T(s, "deterministic · needs prompt log-probs (/v1/completions)", { x: 0.8, y: 6.0, w: 5.5, h: 0.6, fontSize: 14, color: C.accent5, italic: true });
  panel(s, 6.75, 3.9, 5.95, 2.95);
  T(s, "Generation scoring", { x: 6.95, y: 4.0, w: 5.5, h: 0.42, fontSize: 18, bold: true, color: C.text2 });
  box(s, 6.95, 4.5, 1.6, 0.62, "prompt", { fill: C.background1, fs: 14 });
  arrow(s, 8.57, 4.81, 8.85, 4.81);
  box(s, 8.87, 4.5, 1.6, 0.62, "model text", { fill: C.background1, fs: 14 });
  arrow(s, 10.49, 4.81, 10.77, 4.81);
  box(s, 10.79, 4.5, 1.72, 0.62, "extract (regex)", { fill: C.background1, fs: 14 });
  box(s, 6.95, 5.3, 5.56, 0.55, "compare with gold → exact match / F1 / pass@k", { fill: C.background1, fs: 14, bold: true });
  T(s, "works on chat endpoints and thinking models · format-sensitive", { x: 6.95, y: 6.0, w: 5.5, h: 0.6, fontSize: 14, color: C.accent5, italic: true });
}
{
  const s = slide({ part: "Part 1", label: P1 + "  ·  1.3 METHODS", title: "Concepts (2/2): judges, pairwise comparison, partial runs", minutes: 1.25,
    notes: `Three methods.

LLM-as-judge: for open-ended answers — a chat reply, a factual answer in free form — a stronger model grades the answer, either on a scale like MT-Bench's 1 to 10, or with a letter such as correct, incorrect or not attempted in SimpleQA. The judge must be validated, and the judge model and prompt version are part of the result.

Pairwise or arena evaluation: instead of an absolute grade, the judge — or a human — sees two answers and picks the better one. Because judges prefer a position, every pair is judged twice with the order swapped. Many such comparisons are turned into a win rate or an Elo-style rating.

Partial, seeded evaluation: during development you rarely run all 14,000 MMLU questions. evalkit draws a random subset per task with a seed that includes the task name. So the same options always give the same documents, which makes paired comparisons possible, and adding a task never changes another task's sample.`,
    transition: "That completes the overview. Part two goes into the metrics in detail, each with a worked example." });
  const cols = [
    ["LLM-as-judge", ["judge grades one answer: 1–10 (MT-Bench) or A/B/C (SimpleQA)", "separate, stronger judge model", "validate; store judge + prompt version"]],
    ["Pairwise / arena", ["judge sees answers A and B, picks the better", "judge twice with order swapped", "aggregate to win rate or Elo / Bradley–Terry"]],
    ["Partial, seeded runs", ["k documents per task, seeded random", "same options → same documents → paired tests", "adding a task never changes another's sample"]],
  ];
  cols.forEach(([h, b], i) => {
    const x = 0.6 + i * 4.1;
    panel(s, x, 1.55, 3.9, 3.55);
    circleNum(s, x + 0.2, 1.73, 0.44, i + 1, C.accent1, 15);
    T(s, h, { x: x + 0.78, y: 1.7, w: 3.0, h: 0.5, fontSize: 19, bold: true, color: C.text2, valign: "middle" });
    T(s, bullets(b), { x: x + 0.2, y: 2.4, w: 3.55, h: 2.6, fontSize: 16, paraSpaceAfter: 6 });
  });
  formula(s, 0.6, 5.3, 12.1, 1.5, "Seeded subset in evalkit (runner/subset.py)", "indices = sorted( Random(\"{seed}:{task}\").sample(range(n_total), k) )\nk = min(n_total, count)   or   k = max(1, ⌈n_total · fraction⌉)", { eq: "subset", fs: 16 });
}

// =================================================================== PART 2
section("Part 2 — Metrics & benchmarks");
const P2 = "PART 2 · METRICS AND BENCHMARKS";
divider({ part: "Part 2", title: "Part 2 — Evaluation metrics and benchmarks", big: "Evaluation metrics and benchmarks", minutes: 0.5,
  notes: `Part two. First the metrics — each with a small worked example you can recompute by hand: log-likelihood accuracy and perplexity, exact match and F1, pass@k, pairwise ratings and judge scores, and then the statistics that tell you how much to trust a score and how to compare two models. Then the benchmarks, grouped not by topic but by the metric they use, because the metric decides what can go wrong.`,
  transition: "We start with the metrics built on log-probabilities." }, 2,
  [["2.1", "Metrics, with worked examples", "slides 9–14"], ["2.2", "Benchmarks by metric", "15–17"]]);
const M = P2 + "  ·  2.1 METRICS";
{
  const s = slide({ part: "Part 2", label: M, title: "Log-likelihood metrics: accuracy, acc_norm, perplexity, BPB", minutes: 1.25,
    notes: `A worked multiple-choice example, with illustrative numbers. The question asks which gas plants absorb. For each option the model gives the summed log-probability of the option's tokens. Accuracy picks the largest total: "oxygen" at minus 4.2 — wrong. But long options collect more negative log-probability simply because they have more tokens. acc_norm divides by the length in characters: "carbon dioxide" has the best per-character value, minus 0.40, so acc_norm is right. Normalisation usually helps, but not always — in an ARC example from our docs it went the other way.

On the right, language-modelling metrics. Suppose a document has a total log-likelihood of minus 300 nats over 150 tokens, 100 words and 600 bytes. Token perplexity is e to the 2, about 7.4; word perplexity e to the 3, about 20. Bits per byte is 300 divided by 600 times ln 2 — 0.72. Only bits per byte is comparable across tokenizers, because tokens differ between models.`,
    transition: "Next: metrics for generated answers — exact match and F1." });
  T(s, "4-option question: \"Which gas do plants absorb?\" (illustrative)", { x: 0.6, y: 1.5, w: 6.6, h: 0.4, fontSize: 16, bold: true, color: C.text2 });
  table(s, ["Option", "chars", "Σ log p", "per char"], [
    ["oxygen", "6", "−4.2", "−0.70"], ["carbon dioxide (gold)", "14", "−5.6", "−0.40"], ["nitrogen", "8", "−6.0", "−0.75"], ["helium", "6", "−7.5", "−1.25"],
  ], { x: 0.6, y: 1.95, w: 6.6, colW: [2.9, 1.0, 1.35, 1.35], fs: 15, rowH: 0.42 });
  T(s, [{ text: "acc", options: { bold: true } }, { text: " = argmax Σ log p → oxygen ✗", options: { breakLine: true } }, { text: "acc_norm", options: { bold: true } }, { text: " = argmax Σ log p / chars → carbon dioxide ✓" }], { x: 0.6, y: 4.2, w: 6.6, h: 0.8, fontSize: 17 });
  T(s, "acc_norm normalises per character (not per token); ties go to the first option.", { x: 0.6, y: 5.05, w: 6.6, h: 0.6, fontSize: 14, color: C.accent5, italic: true });
  formula(s, 7.5, 1.55, 5.2, 1.25, "Perplexity", "PPL = exp( −Σ log p / #units )", { eq: "ppl", fs: 19 });
  formula(s, 7.5, 2.95, 5.2, 1.25, "Bits per byte", "BPB = −Σ log p / ( #bytes · ln 2 )", { eq: "bpb", fs: 19 });
  panel(s, 7.5, 4.35, 5.2, 2.5);
  T(s, "Example: Σ log p = −300 nats", { x: 7.7, y: 4.45, w: 4.8, h: 0.4, fontSize: 16, bold: true, color: C.text2 });
  T(s, bullets(["150 tokens → token PPL = e² ≈ 7.39", "100 words → word PPL = e³ ≈ 20.1", "600 bytes → BPB = 300 / 415.9 ≈ 0.72", "only BPB compares across tokenizers"]), { x: 7.7, y: 4.9, w: 4.85, h: 1.9, fontSize: 16, paraSpaceAfter: 3 });
}
{
  const s = slide({ part: "Part 2", label: M, title: "Exact match (strict vs flexible) and F1", minutes: 1.25,
    notes: `Exact match is simple in principle — the extracted answer must equal the gold answer after normalisation — but the extraction step decides the score. Take GSM8K with gold answer 16 and three outputs. Output one follows the "####" format, so both the strict and the flexible filter find 16. Output two writes "She pays 16 dollars": the strict filter finds no "####" and fails; the flexible filter takes the last number and succeeds. Output three says "The answer is $16.00": the flexible filter takes "$16.00", the dollar sign is ignored, but "16.00" is not "16" as a string — wrong, until we compare numbers as numbers. So the same three outputs score one third, two thirds or three thirds, depending on extraction. The gap between strict and flexible tells you how much is format, not reasoning.

F1 gives partial credit for span answers like DROP. Gold "the Eiffel Tower in Paris", prediction "Eiffel Tower". After removing articles: precision 2 of 2, recall 2 of 4, F1 0.67 — while exact match is 0.`,
    transition: "For code, correctness is decided by running tests — that is pass@k." });
  table(s, ["Output (gold = 16)", "strict  #### N", "flexible  last number", "+ numbers as numbers"], [
    ["\"… #### 16\"", "16 ✓", "16 ✓", "✓"], ["\"She pays 16 dollars.\"", "[invalid] ✗", "16 ✓", "✓"], ["\"The answer is $16.00.\"", "[invalid] ✗", "\"16.00\" ≠ \"16\" ✗", "16 = 16 ✓"], ["Score", "1/3", "2/3", "3/3"],
  ], { x: 0.6, y: 1.55, w: 7.0, colW: [2.5, 1.35, 1.75, 1.4], fs: 14, rowH: 0.5 });
  T(s, "strict vs flexible gap = format failures, not reasoning failures (GSM8K: 32 of 1,319 answers were \"16.00 ≠ 16\" cases).", { x: 0.6, y: 4.25, w: 7.0, h: 0.75, fontSize: 15, color: C.text1 });
  formula(s, 0.6, 5.2, 7.0, 1.6, "Exact match (lm-eval)", "normalise both sides (ignore regexes, case, punctuation) → string equality; any of several golds", { eq: "em", fs: 15 });
  panel(s, 7.9, 1.55, 4.8, 5.25);
  T(s, "F1 token overlap (DROP-style)", { x: 8.1, y: 1.65, w: 4.4, h: 0.42, fontSize: 18, bold: true, color: C.text2 });
  T(s, [{ text: "gold: ", options: { bold: true } }, { text: "the Eiffel Tower in Paris", options: { breakLine: true } }, { text: "pred: ", options: { bold: true } }, { text: "Eiffel Tower" }], { x: 8.1, y: 2.15, w: 4.4, h: 0.75, fontSize: 16 });
  T(s, bullets(["tokens (articles removed): gold {eiffel, tower, in, paris}, pred {eiffel, tower}", "precision P = 2/2 = 1.0", "recall R = 2/4 = 0.5", "exact match = 0"]), { x: 8.1, y: 3.0, w: 4.45, h: 2.1, fontSize: 15, paraSpaceAfter: 3 });
  T(s, "F1 = 2PR / (P + R) = 2·1·0.5 / 1.5 = 0.67", { objectName: "eq:f1ex", x: 8.1, y: 5.35, w: 4.45, h: 0.9, fontSize: 18, bold: true, color: C.accent1, fontFace: FORM });
}
{
  const s = slide({ part: "Part 2", label: M, title: "pass@k: the unbiased estimator", minutes: 1.25,
    notes: `For code, a sample passes if the program runs the unit tests successfully. pass@k is the probability that at least one of k samples passes. You draw n samples per problem, c of them pass, and use the unbiased estimator from the Codex paper: one minus C(n minus c, k) over C(n, k).

Worked example: n equals 10 samples, c equals 3 correct. pass@1 is 1 minus 7 over 10 — 0.30, simply the fraction correct. pass@5 is 1 minus C(7,5) over C(10,5) — 1 minus 21 over 252 — about 0.917. The naive formula, 1 minus 0.7 to the 5th, gives 0.832, which underestimates. The chart shows pass@k for k from 1 to 10 for this problem: once k exceeds n minus c, here 8, the value is exactly 1. The benchmark score is the average over problems.

A practical trap: n samples must be different. vLLM returns the same sample for the same seed, so evalkit gives the k-th repeat of a prompt the seed base plus k.`,
    transition: "Next, metrics that come from comparisons and judges." });
  formula(s, 0.6, 1.55, 6.3, 1.35, "Unbiased pass@k (Chen et al., 2021) — per problem, then averaged", "pass@k = 1 − C(n − c, k) / C(n, k)   (= 1 if n − c < k)", { eq: "passk", fs: 18 });
  panel(s, 0.6, 3.05, 6.3, 3.8);
  T(s, "Worked example: n = 10 samples, c = 3 pass", { x: 0.8, y: 3.15, w: 5.9, h: 0.42, fontSize: 18, bold: true, color: C.text2 });
  T(s, [
    { text: "pass@1 = 1 − C(7,1)/C(10,1) = 1 − 7/10 = ", options: {} }, { text: "0.30", options: { bold: true, breakLine: true } },
    { text: "pass@5 = 1 − C(7,5)/C(10,5) = 1 − 21/252 = ", options: {} }, { text: "0.917", options: { bold: true, breakLine: true } },
    { text: "naive 1 − (1 − 3/10)⁵ = ", options: {} }, { text: "0.832", options: { bold: true } }, { text: "  (biased low)", options: { color: C.accent3 } },
  ], { objectName: "eq:passkex", x: 0.8, y: 3.6, w: 5.95, h: 2.0, fontSize: 15, fontFace: FORM, paraSpaceAfter: 2 });
  T(s, "Samples must differ: evalkit sends seed + k for the k-th repeat (vLLM repeats a sample for the same seed).", { x: 0.8, y: 5.85, w: 5.9, h: 0.9, fontSize: 14, color: C.accent5, italic: true });
  const ks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const comb = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
  const vals = ks.map((k) => (10 - 3 < k ? 1 : 1 - comb(7, k) / comb(10, k)));
  s.addChart(pres.charts.BAR, [{ name: "pass@k", labels: ks.map(String), values: vals }], {
    x: 7.2, y: 1.55, w: 5.5, h: 5.3, barDir: "col", chartColors: [HEX.accent1], valAxisMinVal: 0, valAxisMaxVal: 1.1, valAxisMajorUnit: 0.2, valAxisLabelFormatCode: "0.0",
    showTitle: true, title: "pass@k for n = 10, c = 3", titleFontSize: 13, titleColor: HEX.dk2, titleFontFace: "+mn-lt",
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 12, dataLabelFormatCode: "0.00", dataLabelColor: HEX.dk1, dataLabelFontFace: "+mn-lt",
    catAxisLabelColor: HEX.dk1, valAxisLabelColor: HEX.accent5, catAxisLabelFontSize: 12, valAxisLabelFontSize: 12, catAxisLabelFontFace: "+mn-lt", valAxisLabelFontFace: "+mn-lt",
    valGridLine: { color: "DDE6E8", size: 0.5 }, catGridLine: { style: "none" }, showLegend: false, showCatAxisTitle: true, catAxisTitle: "k", catAxisTitleFontSize: 12, catAxisTitleColor: HEX.accent5,
  });
}
{
  const s = slide({ part: "Part 2", label: M, title: "Pairwise ratings (Elo / Bradley–Terry) and judge scores", minutes: 1.25,
    notes: `Pairwise comparison turns preferences into a scale. The simplest summary is the win rate, counting a tie as half. Elo and Bradley–Terry go further: the probability that A beats B is a logistic function of their rating difference. With the usual 400-point scale, a 200-point gap means A is expected to win 76 percent of the time. After each comparison the rating moves by K times the surprise: if the favourite A wins, it gains only 7.7 points with K equal to 32; if it loses, it drops 24.3. Arena leaderboards fit Bradley–Terry ratings to all comparisons at once rather than updating sequentially, but the meaning is the same.

On the right, absolute judge scores. MT-Bench: two turns of a question get 8 and 6 from the judge; the question scores 7, and the benchmark averages over 80 questions. SimpleQA: of 100 questions, 40 correct, 35 incorrect, 25 not attempted — so correct is 0.40, accuracy given attempted is 40 over 75, 0.53, and the F-score, their harmonic mean, is 0.46. The not-attempted category rewards a model that knows what it does not know.`,
    transition: "Every one of these numbers has sampling error — so next, the statistics." });
  formula(s, 0.6, 1.55, 6.3, 1.4, "Bradley–Terry / Elo", "P(A beats B) = 1 / (1 + 10^((R_B − R_A)/400))\nR′_A = R_A + K · (S − P)", { eq: "elo", fs: 15 });
  panel(s, 0.6, 3.1, 6.3, 3.75);
  T(s, "Worked example: R_A = 1600, R_B = 1400, K = 32", { x: 0.8, y: 3.2, w: 5.9, h: 0.42, fontSize: 17, bold: true, color: C.text2 });
  T(s, bullets(["expected P(A wins) = 1/(1 + 10^(−0.5)) = 0.76", "A wins (S = 1): A +32·0.24 = +7.7 → 1607.7", "A loses (S = 0): A −32·0.76 = −24.3 → 1575.7", "win rate: wins + ½ ties over all games", "judge twice with swapped order (position bias)"]), { x: 0.8, y: 3.75, w: 5.95, h: 3.0, fontSize: 16, paraSpaceAfter: 5 });
  panel(s, 7.2, 1.55, 5.5, 2.45);
  T(s, "MT-Bench (judge 1–10)", { x: 7.4, y: 1.65, w: 5.1, h: 0.42, fontSize: 17, bold: true, color: C.text2 });
  T(s, bullets(["turn 1: [[8]], turn 2: [[6]] → question = 7.0", "score = mean over 80 questions", "unparsable verdicts counted and excluded"]), { x: 7.4, y: 2.15, w: 5.15, h: 1.8, fontSize: 16, paraSpaceAfter: 4 });
  panel(s, 7.2, 4.15, 5.5, 2.7);
  T(s, "SimpleQA (judge A / B / C)", { x: 7.4, y: 4.25, w: 5.1, h: 0.42, fontSize: 17, bold: true, color: C.text2 });
  T(s, bullets(["100 Qs: 40 correct, 35 incorrect, 25 not attempted", "correct = 0.40", "accuracy | attempted = 40/75 = 0.53", "F = 2·0.40·0.53 / (0.40 + 0.53) = 0.46"]), { x: 7.4, y: 4.75, w: 5.15, h: 2.05, fontSize: 16, paraSpaceAfter: 4 });
}
{
  const s = slide({ part: "Part 2", label: M, title: "Statistics: standard error and 95 % intervals", minutes: 1.25,
    notes: `Every benchmark score is an average over a sample of questions, so it has a standard error: the square root of p times one minus p over n. Example: accuracy 70 percent on 500 questions. The standard error is 2.05 points, so the 95 percent interval is plus or minus 4 points: 66 to 74. If someone shows you a 2-point improvement on this benchmark, it is inside the noise.

The chart shows the interval half-width at 50 percent accuracy for different sample sizes: 14 points at 50 questions, 3 at 1,000, 1 at 10,000. Rule of thumb: plus or minus 98 over root n points.

For small samples or scores near 0 or 100 the normal interval breaks: 1 correct out of 60 gives minus 1.6 to 4.9 percent — a negative accuracy. The Wilson interval stays in range: 0.3 to 8.9 percent. evalkit and the dashboard use it for small groups, for example in the per-category breakdown. For metrics that are not simple averages, like corpus F1, the standard error comes from a bootstrap over documents — 1,000 resamples by default.`,
    transition: "Intervals tell us how precise one score is. To compare two models we need something stronger: paired tests." });
  formula(s, 0.6, 1.55, 6.4, 1.2, "Standard error of a proportion", "SE = √( p (1 − p) / n )        95 % CI = p ± 1.96 · SE", { eq: "se", fs: 18 });
  panel(s, 0.6, 2.9, 6.4, 1.55);
  T(s, "Example: p = 0.70, n = 500", { x: 0.8, y: 3.0, w: 6.0, h: 0.4, fontSize: 17, bold: true, color: C.text2 });
  T(s, "SE = √(0.21/500) = 0.0205 → 70.0 ± 4.0 → [66.0, 74.0]", { objectName: "eq:seex", x: 0.8, y: 3.5, w: 6.0, h: 0.8, fontSize: 18, fontFace: FORM });
  formula(s, 0.6, 4.6, 6.4, 1.3, "Wilson score interval (small n, extreme p)", "( p + z²/2n ± z √( p(1−p)/n + z²/4n² ) ) / ( 1 + z²/n )", { eq: "wilson", fs: 16 });
  T(s, "1 of 60 correct: normal [−1.6 %, 4.9 %] (impossible) · Wilson [0.3 %, 8.9 %]", { x: 0.6, y: 6.05, w: 6.4, h: 0.75, fontSize: 16, color: C.text1 });
  s.addChart(pres.charts.BAR, [{ name: "± half-width", labels: ["50", "100", "400", "1,000", "10,000"], values: [14, 10, 5, 3, 1] }], {
    x: 7.3, y: 1.55, w: 5.4, h: 4.3, barDir: "col", chartColors: [HEX.accent1],
    showTitle: true, title: "95 % CI half-width (points) at p = 50 % vs n", titleFontSize: 13, titleColor: HEX.dk2, titleFontFace: "+mn-lt",
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 12, dataLabelColor: HEX.dk1, dataLabelFontFace: "+mn-lt",
    catAxisLabelColor: HEX.dk1, valAxisLabelColor: HEX.accent5, catAxisLabelFontSize: 12, valAxisLabelFontSize: 12, catAxisLabelFontFace: "+mn-lt", valAxisLabelFontFace: "+mn-lt",
    valGridLine: { color: "DDE6E8", size: 0.5 }, catGridLine: { style: "none" }, showLegend: false, showCatAxisTitle: true, catAxisTitle: "questions evaluated (n)", catAxisTitleFontSize: 12, catAxisTitleColor: HEX.accent5,
  });
  panel(s, 7.3, 6.0, 5.4, 0.85, C.text2);
  T(s, "Rule of thumb: ± 98 / √n points", { x: 7.5, y: 6.0, w: 5.0, h: 0.85, fontSize: 19, bold: true, color: C.background1, valign: "middle", align: "center" });
}
{
  const s = slide({ part: "Part 2", label: M, title: "Statistics: paired McNemar test and Holm correction", minutes: 1.25,
    notes: `Two models answered the same 500 questions. Both right on 300, both wrong on 140, only A right on 20, only B right on 40. So A has 64 percent and B 68 percent — a 4-point difference.

If we treat the two scores as independent, the standard error of the difference is 3 points, and the p-value is 0.18 — not significant. But the questions are shared, and only the 60 discordant questions carry information about which model is better. McNemar's exact test asks: if both were equally good, how likely is a split of 20 versus 40 or more extreme out of 60? That probability is 0.013 — significant. The paired 95 percent interval for the difference is plus 1 to plus 7 points. Pairing removes the shared question difficulty, which is why the dashboard pairs whenever both runs scored identical documents.

When we compare twenty benchmarks, about one will look significant by chance. Holm's correction sorts the p-values and compares the smallest with alpha over m, the next with alpha over m minus one, and so on, stopping at the first failure. With p-values 0.010, 0.020 and 0.040, Holm rejects all three; Bonferroni would reject only the first.`,
    transition: "Those are the metrics and the statistics. Now the benchmarks, grouped by metric." });
  T(s, "Same 500 questions (illustrative)", { x: 0.6, y: 1.5, w: 6.2, h: 0.4, fontSize: 16, bold: true, color: C.text2 });
  const gx = 1.95, gy = 2.35, cw = 2.25, chh = 0.85;
  T(s, "B right", { x: gx, y: gy - 0.38, w: cw, h: 0.34, fontSize: 15, bold: true, align: "center", color: C.accent5 });
  T(s, "B wrong", { x: gx + cw, y: gy - 0.38, w: cw, h: 0.34, fontSize: 15, bold: true, align: "center", color: C.accent5 });
  T(s, "A right", { x: 0.6, y: gy, w: 1.3, h: chh, fontSize: 15, bold: true, valign: "middle", color: C.accent5 });
  T(s, "A wrong", { x: 0.6, y: gy + chh, w: 1.3, h: chh, fontSize: 15, bold: true, valign: "middle", color: C.accent5 });
  [["both right  300", false], ["only A  20", true], ["only B  40", true], ["both wrong  140", false]].forEach(([t, hl], i) => {
    const x = gx + (i % 2) * cw, y = gy + Math.floor(i / 2) * chh;
    s.addShape(SH.RECTANGLE, { x, y, w: cw, h: chh, fill: { color: hl ? C.accent2 : C.background2 }, line: { color: "FFFFFF", width: 2 } });
    T(s, t, { x, y, w: cw, h: chh, fontSize: 17, bold: hl, align: "center", valign: "middle" });
  });
  table(s, ["", "A 64 % vs B 68 %  (Δ = +4 pts)"], [
    ["unpaired z-test", "SE = 3.0 pts → p = 0.18 (not significant)"],
    ["exact McNemar", "n = 60, k = 20 → p = 0.013 (significant)"],
    ["paired 95 % CI", "Δ = +4.0 [+1.0, +7.0] pts"],
  ], { x: 0.6, y: 4.2, w: 6.55, colW: [2.05, 4.5], fs: 14, rowH: 0.42 });
  T(s, "p = min(1, 2 Σᵢ₌₀ᵏ C(n,i) / 2ⁿ),  n = b + c,  k = min(b, c)", { objectName: "eq:mcnemar", x: 0.6, y: 6.05, w: 6.55, h: 0.6, fontSize: 16, fontFace: FORM, color: C.text2 });
  panel(s, 7.45, 1.55, 5.25, 5.3);
  T(s, "Holm with 3 p-values, α = 0.05", { x: 7.65, y: 1.65, w: 4.85, h: 0.42, fontSize: 18, bold: true, color: C.text2 });
  table(s, ["rank", "p", "threshold α/(m−r+1)", "Holm"], [["1", "0.010", "0.05/3 = 0.0167", "reject"], ["2", "0.020", "0.05/2 = 0.025", "reject"], ["3", "0.040", "0.05/1 = 0.050", "reject"]], { x: 7.65, y: 2.2, w: 4.85, colW: [0.7, 0.85, 2.2, 1.1], fs: 14, rowH: 0.42 });
  T(s, bullets(["Bonferroni (α/3 = 0.0167 for all) rejects only rank 1", "stop at the first p above its threshold", "20 benchmarks at 5 % → ≈ 1 false positive without correction"]), { x: 7.65, y: 4.15, w: 4.9, h: 2.6, fontSize: 16, paraSpaceAfter: 5 });
}
const B = P2 + "  ·  2.2 BENCHMARKS";
const BH = ["Benchmark", "Measures", "Size", "Setting in our suites"];
const BW = [2.5, 3.6, 2.2, 3.8];
{
  const s = slide({ part: "Part 2", label: B, title: "Benchmarks scored by log-likelihood accuracy", minutes: 1.0,
    notes: `Benchmarks that are scored by comparing the log-likelihood of given options — so metric acc or acc_norm. These are cheap, deterministic and usable on base models, which is why the classic leaderboard sets are all here: MMLU with 57 subjects, ARC, HellaSwag, WinoGrande, TruthfulQA, PIQA and BoolQ. The right column shows how our suites run them; for example the core suite uses the Open LLM Leaderboard v1 shot counts — 25-shot ARC, 10-shot HellaSwag, 5-shot WinoGrande. MMLU-Redux is a relabelled MMLU; which version you use changes the score by several points. GPQA is listed because many reports use it, but its data is gated on the Hub, so it is excluded offline. Note that log-likelihood scoring is impossible for thinking models and chat endpoints — that's why newer model cards report generative variants.`,
    transition: "The second group needs the model to generate an answer that is extracted and compared." });
  table(s, BH, [
    ["MMLU", "57-subject academic knowledge", "14,042 Qs", "5-shot, acc (core, qwen3_base_report)"],
    ["MMLU-Redux", "MMLU with corrected labels", "5,330 (v2 verified) / 2,686 (v1)", "0-shot v2 (core); 5-shot v1 (reports)"],
    ["ARC-Easy / Challenge", "grade-school science", "2,376 / 1,172", "25-shot, acc_norm (core)"],
    ["HellaSwag", "commonsense sentence completion", "10,042", "10-shot, acc_norm (core)"],
    ["WinoGrande", "pronoun resolution", "1,267", "5-shot, acc (core)"],
    ["TruthfulQA MC1 / MC2", "resisting common misconceptions", "817", "0-shot; MC2 = probability mass (core)"],
    ["PIQA · BoolQ", "physical commonsense · yes/no QA", "1,838 · 3,270", "0-shot, acc (core)"],
    ["MuSR · MMLU-Pro (LB v2)", "multistep reasoning · hard knowledge", "756 · 12,032", "leaderboard_v2 settings (acc_norm / acc)"],
    ["GPQA (main, diamond)", "graduate-level science", "gated on the Hub", "excluded offline (hard_knowledge)"],
  ], { colW: BW, fs: 13, rowH: [0.38, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5] });
  T(s, "Sources: configs/suites/*.yaml, docs/papers/papers.json, evalkit benchmark catalog.", { x: 0.6, y: 6.55, w: 12.1, h: 0.3, ...SRC() });
}
{
  const s = slide({ part: "Part 2", label: B, title: "Benchmarks scored by exact match / F1 after extraction", minutes: 1.0,
    notes: `Generative benchmarks with exact match after extraction, or F1. GSM8K and MATH are the classic math sets; AIME problems are much harder and there are only 30 per year, so one problem is 3.3 points. BBH and MMLU-Pro are chain-of-thought versions of reasoning and knowledge tests. DROP uses F1 over answer spans; TriviaQA and Natural Questions test closed-book recall. SuperGPQA is a 2025 graduate-level set with 285 disciplines.

For every row the extraction rule is part of the definition — "#### 42" for GSM8K, "the answer is" for BBH, a final boxed expression for MATH. The settings column shows where our reproduction suites differ from lm-eval's defaults, for example BBH with stop "Q:" and 2,048 tokens instead of 1,024, and GSM8K with numbers compared as numbers.`,
    transition: "The last group covers code execution, instruction following, judges and long context." });
  table(s, BH, [
    ["GSM8K", "grade-school math word problems", "1,319", "5-shot (core); 4-shot CoT, numeric compare (reports)"],
    ["MATH (Minerva) · MATH-500", "competition mathematics", "5,000 · 500", "4-shot; exact match + math_verify (math_equiv)"],
    ["AIME 1983–2024 · 24 · 25", "olympiad problems", "933 · 30 · 30", "0-shot, 32,768 tokens (math)"],
    ["BBH", "27 hard BIG-Bench tasks", "6,511", "3-shot CoT; stop \"Q:\", 2,048 tokens (reports)"],
    ["MMLU-Pro", "harder knowledge + reasoning, 10 options", "12,032", "5-shot CoT, \"answer is (X)\"; card: JSON answer"],
    ["DROP", "discrete reasoning over paragraphs", "9,536", "generation, F1 / EM (reasoning)"],
    ["TriviaQA · NQ-Open", "closed-book factual recall", "17,944 · 3,610", "generation, exact match (factual_knowledge)"],
    ["SuperGPQA", "graduate-level, 285 disciplines", "26,529 (card task)", "official 5-shot CoT (report); 0-shot (card)"],
    ["HMMT Feb/Nov 2025", "competition math (MathArena)", "30 each", "thinking mode, avg@4 (qwen35_card)"],
  ], { colW: BW, fs: 13, rowH: [0.38, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5] });
  T(s, "Sources: configs/suites/*.yaml, docs/papers/papers.json, evalkit benchmark catalog.", { x: 0.6, y: 6.55, w: 12.1, h: 0.3, ...SRC() });
}
{
  const s = slide({ part: "Part 2", label: B, title: "Benchmarks scored by execution, rules, judges and length", minutes: 1.0,
    notes: `The remaining groups. Execution-based: HumanEval and MBPP, plus EvalPlus's stricter test sets, and LiveCodeBench, which takes problems from recent contests to resist contamination. All are scored by running the code in our sandbox; the code_sampled suite draws 64 samples per problem to estimate pass@1 to pass@64.

Rule-based instruction following: IFEval checks verifiable instructions such as "answer in fewer than 100 words"; IFBench is its 2025 successor.

Judge-scored: MT-Bench and SimpleQA are implemented with pinned protocols; Arena-Hard appears in published model cards but we do not run it.

Long context: RULER is synthetic and generated at chosen lengths; LongBench v2 uses realistic documents. And language modelling: WikiText perplexity and LAMBADA.`,
    transition: "That completes part two. Part three shows how our own system implements all of this." });
  table(s, ["Metric family", "Benchmark", "Size", "Setting in our suites"], [
    ["pass@k (execution)", "HumanEval / HumanEval+", "164", "0-shot greedy pass@1; n = 64 sampled (code_sampled)"],
    ["pass@k (execution)", "MBPP / MBPP+ (EvalPlus)", "500 / 378", "3-shot (core); 0-shot plus tests (reports)"],
    ["pass@k (execution)", "LiveCodeBench v6 · CRUXEval", "131 (2025-02…05) · —", "thinking, pass@1 (card) · CoT pass@1 (report)"],
    ["rule-based", "IFEval · IFBench", "541 · card set", "prompt / instruction level, strict & loose"],
    ["LLM judge", "MT-Bench · SimpleQA", "80 × 2 turns · 4,326", "judge 1–10 · correct / incorrect / not attempted"],
    ["LLM judge (published only)", "Arena-Hard v2", "—", "not in our suites; appears in model cards"],
    ["long context", "RULER · LongBench v2 · BABILong", "13 tasks × 4k–32k · 503 · 19,986", "lengths capped at max_length; card: 120k truncation"],
    ["perplexity / LL", "WikiText · LAMBADA", "62 docs · 5,153", "word perplexity · acc + perplexity"],
  ], { colW: [2.3, 3.1, 2.8, 3.9], fs: 13, rowH: [0.38, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55] });
  T(s, "CRUXEval size not recorded in our sources (—). Sources: configs/suites/*.yaml, docs/papers/papers.json.", { x: 0.6, y: 6.55, w: 12.1, h: 0.3, ...SRC() });
}

// =================================================================== PART 3
section("Part 3 — Our system");
const P3 = "PART 3 · EVAL_PROJECT AND EVAL_DASHBOARD";
divider({ part: "Part 3", title: "Part 3 — eval_project and eval_dashboard in detail", big: "eval_project and eval_dashboard", minutes: 0.5,
  notes: `Part three is our own system. First the architecture: the overall picture, then evalkit's components and the dashboard's components. Second, what is distinctive compared with other evaluation frameworks. Third, a step-by-step guide to using it, with screenshots from the dashboard.`,
  transition: "Here is the overall architecture." }, 3,
  [["3.1", "System architecture", "slides 19–21"], ["3.2", "Distinctive features", "22"], ["3.3", "Instructions for use", "23–26"]]);
const A = P3 + "  ·  3.1 ARCHITECTURE";
{
  const s = slide({ part: "Part 3", label: A, title: "System overview: from browser to model server", minutes: 1.0,
    notes: `The big picture, left to right. Users work in the browser — the eval_dashboard web UI. The dashboard server is the only component that talks to MongoDB and to eval_project. To run an evaluation it starts evalkit's main.py as a child process. evalkit plans the tasks, loads data from the local data folder, and calls lm-evaluation-harness one task at a time; the harness sends requests to model servers — vLLM replicas with an OpenAI-compatible API — or runs a local Hugging Face model in-process. Results land in a job folder as plain files. The dashboard follows the run through progress events on standard output and imports each finished task into MongoDB. Separately, an analysis LLM — by default an open model served by vLLM, alternatively the Claude API — writes training reports and analyses from aggregated scores.

Two rules shape the design: eval_project is read-only for the dashboard, and everything runs offline.`,
    transition: "Let's zoom into evalkit first." });
  const lanes = [
    [0.6, "Browser", "eval_dashboard UI\nReact, antd,\nECharts\nEnglish / 日本語", C.background2, C.text1],
    [3.1, "Dashboard server", "Express API\nSocket.IO\nrunner, importer,\nanalysis\nMongoDB", C.text2, C.background1],
    [5.6, "evalkit (eval_project)", "main.py run\nplan → per task\nlm-eval 0.4.13\nsandbox, judges,\nreports", C.accent1, C.background1],
    [8.1, "Model servers", "vLLM replicas\nOpenAI-compatible\n/v1 API\nor local HF model", C.accent2, C.text1],
  ];
  lanes.forEach(([x, h, b, f, col]) => {
    panel(s, x, 1.7, 2.2, 2.8, f);
    T(s, h, { x: x + 0.12, y: 1.8, w: 1.96, h: 0.6, fontSize: 16, bold: true, color: col, align: "center", valign: "middle" });
    T(s, b, { x: x + 0.12, y: 2.45, w: 1.96, h: 1.95, fontSize: 13, color: col, align: "center" });
  });
  arrow(s, 2.82, 2.9, 3.08, 2.9, HEX.accent1); arrow(s, 5.32, 2.9, 5.58, 2.9, HEX.accent2); arrow(s, 7.82, 2.9, 8.08, 2.9, HEX.accent2);
  arrow(s, 5.58, 3.6, 5.32, 3.6, HEX.accent5); arrow(s, 3.08, 3.6, 2.82, 3.6, HEX.accent5);
  panel(s, 10.6, 1.7, 2.1, 1.3, C.accent6);
  T(s, "Analysis LLM\nvLLM (Qwen3-32B default) or Claude", { x: 10.7, y: 1.75, w: 1.9, h: 1.2, fontSize: 13, color: C.background1, align: "center", valign: "middle" });
  panel(s, 10.6, 3.2, 2.1, 1.3, C.background2, HEX.accent5);
  T(s, "Published scores\n40 sources · ~720 models", { x: 10.7, y: 3.25, w: 1.9, h: 1.2, fontSize: 13, align: "center", valign: "middle" });
  const st = [[0.6, "REST + live events (Socket.IO)"], [3.1, "spawn python -u -B · parse stdout"], [5.6, "data/ (offline) · job folders"], [8.1, "concurrent requests · seeds"]];
  st.forEach(([x, t]) => T(s, t, { x, y: 4.6, w: 2.4, h: 0.6, fontSize: 13, color: C.accent5, italic: true, align: "center" }));
  const rules = [["Read-only upstream", "the dashboard never writes into eval_project"], ["Offline", "no downloads at run time; datasets verified locally"], ["Same numbers", "dashboard statistics mirror evalkit's rules"]];
  rules.forEach(([h, b], i) => card(s, { x: 0.6 + i * 4.1, y: 5.35, w: 3.9, h: 1.5, head: h, body: b, num: i + 1, fs: 15, hfs: 17 }));
}
{
  const s = slide({ part: "Part 3", label: A, title: "evalkit: components and their roles", minutes: 1.0,
    notes: `evalkit in ten components. The CLI, main.py, is the entry point for running, resuming, reporting and maintenance commands. Configuration lives in YAML: model profiles, suites, the dataset registry that pins each dataset to an exact revision, and the sandbox settings. The offline layer replaces the dataset and metric loaders so everything is served from the local data folder. The planner expands suites into leaf tasks and refuses impossible combinations before any request is sent. The runner calls lm-evaluation-harness once per leaf task with explicit document indices and a request cache. Backends handle vLLM replicas, local Hugging Face models and thinking-model details. The sandbox executes generated code. Judges implement MT-Bench and SimpleQA. Storage writes the job folder — job.json, per-document samples and metric rows. Reports and statistics compute run, compare, history and reference reports from storage alone. And progress events are single log lines that let other programs — our dashboard — follow a run.`,
    transition: "Now the same view for the dashboard." });
  const comps = [
    ["CLI", "main.py run / resume / report / check-data / sandbox / judge"],
    ["Configuration", "model profiles, suites, datasets.yaml (pinned revisions), sandbox.yaml"],
    ["Offline data", "patched load_dataset / evaluate.load serve data/ in memory; bundle"],
    ["Planner + pre-checks", "groups → leaf tasks; capability, decoding, data checks"],
    ["Runner", "simple_evaluate() per leaf; seeded subsets; request cache; resume"],
    ["Backends", "vLLM replicas (completions / chat), local HF, dummy; thinking split"],
    ["Sandbox", "executes generated code; self-test; pass@k"],
    ["Judges", "MT-Bench, SimpleQA; judge validation"],
    ["Storage", "job folder: job.json, samples.jsonl, result.json, work/"],
    ["Reports + statistics", "SE, CI, paired tests, Holm; run / compare / history / reference"],
    ["Progress events", "EVALKIT_PROGRESS {json}: plan, task_start, task_done, job_done"],
    ["Harness (vendored)", "lm-evaluation-harness 0.4.13, pinned; only 2 marked edits"],
  ];
  comps.forEach(([h, b], i) => {
    const x = 0.6 + (i % 4) * 3.05, y = 1.55 + Math.floor(i / 4) * 1.78;
    const hl = h === "Progress events";
    panel(s, x, y, 2.9, 1.65, hl ? C.accent2 : C.background2);
    T(s, h, { x: x + 0.15, y: y + 0.1, w: 2.6, h: 0.42, fontSize: 17, bold: true, color: C.text2 });
    T(s, b, { x: x + 0.15, y: y + 0.55, w: 2.62, h: 1.05, fontSize: 14 });
  });
}
{
  const s = slide({ part: "Part 3", label: A, title: "eval_dashboard: components and their roles", minutes: 1.0,
    notes: `The dashboard in twelve components. The React UI with Ant Design and ECharts, in English and Japanese. The Express API with authentication. Socket.IO pushes live progress, results and alerts, so pages never poll. MongoDB stores profiles, suites, evaluations, per-task results, per-document samples, published scores and stored analyses. The runner spawns evalkit, queues runs, parses the progress events and tqdm bars, and resumes or cancels. The importer turns job folders into database records. The statistics module mirrors evalkit's rules exactly. Analysis provides the leaderboard, compare, trends and breakdowns; progress analyses a model across training checkpoints and raises checkpoint alerts. References import 40 published-score sources. The training report and AI analysis use the analysis LLM. And accounts with public or private visibility.

One detail worth highlighting at the bottom: on Windows, evalkit crashes if another process opens job.json at the moment it is replaced, so the dashboard never reads job.json of a live run; it rebuilds the state from progress events instead.`,
    transition: "What makes this combination different from other frameworks?" });
  const comps = [
    ["React UI", "antd + ECharts pages; English / 日本語; no horizontal scroll"],
    ["Express API", "REST routes, sessions, admin / user roles"],
    ["Socket.IO", "live progress, results, logs, alerts; pages never poll"],
    ["MongoDB", "profiles, suites, evaluations, results, samples, references, insights"],
    ["Runner", "spawn main.py, queue, parse events + tqdm, resume, cancel"],
    ["Importer", "result.json / samples.jsonl → task, entry and sample records"],
    ["Statistics", "SE, CI, paired McNemar, Holm, Wilson (mirrors evalkit)"],
    ["Analysis + progress", "leaderboard, compare, trends; checkpoints, alerts"],
    ["References", "40 published-score sources; fair per-source ranking"],
    ["Training report + AI", "analysis LLM: vLLM (default) or Claude; aggregates only"],
    ["Accounts + visibility", "public / private models and evaluations; 404 for hidden"],
    ["Datasets", "catalog, inventory; verified by building every task"],
  ];
  comps.forEach(([h, b], i) => {
    const x = 0.6 + (i % 4) * 3.05, y = 1.55 + Math.floor(i / 4) * 1.5;
    panel(s, x, y, 2.9, 1.38);
    T(s, h, { x: x + 0.15, y: y + 0.08, w: 2.6, h: 0.4, fontSize: 16, bold: true, color: C.text2 });
    T(s, b, { x: x + 0.15, y: y + 0.5, w: 2.62, h: 0.85, fontSize: 13 });
  });
  panel(s, 0.6, 6.1, 12.1, 0.78, C.text2);
  T(s, "Live run: spawn → EVALKIT_PROGRESS events → import each finished task → never read a live job.json (Windows os.replace race)", { x: 0.8, y: 6.1, w: 11.7, h: 0.78, fontSize: 15, color: C.background1, valign: "middle" });
}
{
  const s = slide({ part: "Part 3", label: P3 + "  ·  3.2 DISTINCTIVE FEATURES", title: "What is distinctive compared with other frameworks", minutes: 1.0,
    notes: `A careful comparison. The left column lists what our combination does; the middle shows lm-evaluation-harness used on its own, which we know well because evalkit wraps it; the right column is a general remark about other well-known frameworks — OpenCompass, HELM, OpenAI's simple-evals and Hugging Face's lighteval — based on their public descriptions, so please treat it as indicative rather than a feature audit.

The distinctive points are less about benchmarks — everyone has MMLU — and more about the workflow around them: datasets verified to run fully offline; per-document storage and diagnostics; significance-aware comparison with paired tests and Holm correction; tracking a model across training checkpoints with alerts and a written training report; comparing with about 720 published models using each source's own aggregation rule; and a multi-user, bilingual web interface with live progress. The trade-off is that we cover fewer benchmarks than the large frameworks and depend on lm-eval's task definitions.`,
    transition: "Now, how to use it — step by step." });
  table(s, ["Capability", "evalkit + eval_dashboard", "lm-evaluation-harness alone", "Others (general remark)"], [
    ["Offline, verified datasets", "local data/ only; every task built to verify (1,260 runnable)", "downloads from the Hub by default", "mostly online dataset hubs"],
    ["Config-driven runs", "YAML profiles + suites; settings recorded; resume refused on change", "CLI flags / task YAMLs", "config files are common (e.g. OpenCompass)"],
    ["Per-document evidence", "every prompt, output, extraction, tokens, latency stored and browsable", "optional sample logging", "varies"],
    ["Significance-aware compare", "paired McNemar, Holm, verdicts per benchmark", "stderr per task; no model-vs-model test", "rarely built in"],
    ["Training-checkpoint progress", "ordering by step, core mean, findings, alerts, training report", "not a focus", "not a typical focus"],
    ["Published-score comparison", "40 sources, ~720 models, mapping by setting, fair per-source rank", "—", "public leaderboards (e.g. HELM, Open LLM LB)"],
    ["Live, multi-user UI", "live progress, accounts, public / private, English + Japanese", "CLI only", "HELM / OpenCompass offer result viewers"],
    ["Breadth of benchmarks", "~55 benchmarks in suites (lm-eval tasks + own tasks)", "thousands of tasks", "large catalogues"],
  ], { colW: [2.5, 3.9, 2.8, 2.9], fs: 12, rowH: [0.38, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55] });
  T(s, "Other frameworks: OpenCompass, HELM, OpenAI simple-evals / evals, Hugging Face lighteval — general assessment from public descriptions; verify against current versions.", { x: 0.6, y: 6.5, w: 12.1, h: 0.4, ...SRC() });
}
const U = P3 + "  ·  3.3 HOW TO USE";
function steps(s, x, y, w, items, start, fs = 16) {
  items.forEach(([h, b], i) => {
    const yy = y + i * 1.02;
    circleNum(s, x, yy + 0.02, 0.48, start + i, C.accent1, 15);
    T(s, h, { x: x + 0.65, y: yy, w: w - 0.65, h: 0.38, fontSize: 17, bold: true, color: C.text2 });
    T(s, b, { x: x + 0.65, y: yy + 0.38, w: w - 0.65, h: 0.6, fontSize: fs - 2 });
  });
}
function shot(s, file, x, y, w, ratio, alt) {
  s.addShape(SH.RECTANGLE, { x: x - 0.04, y: y - 0.04, w: w + 0.08, h: w * ratio + 0.08, fill: { color: "D2DEE1" }, line: { color: "D2DEE1" } });
  s.addImage({ path: path.join(IMG, file), x, y, w, h: w * ratio, altText: alt });
}
{
  const s = slide({ part: "Part 3", label: U, title: "Use (1/4): set up, register a model, build a suite, start a run", minutes: 1.0,
    notes: `Step one, setup. On Windows run scripts\\setup.ps1 once — it downloads a portable Node and MongoDB into the project's tools folder — then scripts\\dev.ps1 to start everything; on Ubuntu, setup.sh and start.sh. Open localhost 4000, create an account; the first account becomes administrator.

Step two, register a model: Models, New model. You fill in the backend, the server URL ending in /v1, the served model name, context length and decoding settings; the generated YAML is shown live, and the Check button calls the server.

Step three, build a suite: Test suites, then the editor — pick benchmarks, shot counts and optional limits.

Step four, New evaluation — the screenshot. Choose model and suite, full or partial documents, optionally a checkpoint label and training step, and press Create and start.`,
    transition: "Once it runs, we follow it live and compare results." });
  steps(s, 0.6, 1.6, 5.9, [
    ["Set up", "Windows: scripts\\setup.ps1 → scripts\\dev.ps1 · Ubuntu: scripts/setup.sh → scripts/start.sh"],
    ["Sign in", "localhost:4000; the first account becomes admin"],
    ["Register a model", "Models → New model: backend, /v1 URL, name, max_length, decoding; Check"],
    ["Build a suite", "Test suites → editor: benchmarks, shots, limits"],
    ["Start an evaluation", "New evaluation: model, suite, full / partial, checkpoint + step → Create & start"],
  ], 1);
  shot(s, "new-evaluation.png", 6.9, 1.65, 5.75, 550 / 685, "New evaluation form: model, suite, documents, entries, exclude");
}
{
  const s = slide({ part: "Part 3", label: U, title: "Use (2/4): follow live, read results, compare runs", minutes: 1.0,
    notes: `Step six: the evaluation page updates live — overall progress, the current dataset with its request counter, and the log. Results appear dataset by dataset as soon as each one finishes. The Results tab shows each benchmark with its 95 percent interval; Samples lets you read every scored document, which is where you find extraction failures; Breakdown and Performance show per-category scores and latency.

Step seven, Compare, in the screenshot: pick two or more evaluations; the first is the baseline. For each benchmark you get the difference, its interval and a verdict — better, worse, no clear difference — using exact McNemar when both runs scored the same documents, and Holm correction across benchmarks. Here two runs of the same model come out with zero better, zero worse, six the same: the differences are noise.`,
    transition: "For a training team, the key page is model progress across checkpoints." });
  steps(s, 0.6, 1.6, 5.4, [
    ["Follow live", "progress, current dataset, requests, log; results per finished dataset"],
    ["Read one run", "Results (95 % CI) · Samples · Breakdown · Performance"],
    ["Compare runs", "Analyze → Compare: baseline first; paired McNemar + Holm"],
    ["Leaderboard", "model × benchmark; one suite and full runs for fair means"],
  ], 6);
  shot(s, "compare.png", 6.4, 1.65, 6.25, 970 / 1190, "Compare page with better/worse/same counts and 95% intervals");
}
{
  const s = slide({ part: "Part 3", label: U, title: "Use (3/4): model progress, alerts and the training report", minutes: 1.0,
    notes: `Step ten: give each run a checkpoint label and training step — in the form or afterwards with the Checkpoints button. Model progress then orders the evaluations by step and shows the scores over checkpoints with the mean of the core benchmarks as a dashed line, a "What changed" chart that separates significant changes from noise, and automatic findings: improved, regressed, plateau, earlier checkpoint better, coverage gaps.

When a dashboard run completes, the server compares it with the previous checkpoint and pushes a notification if something changed significantly.

Then the training report: Generate report produces a document with a narrative written by the analysis LLM — by default an open model on our vLLM server — plus the measured data: stages, scores with intervals, significant changes and the comparison with published models. The overview page's training-overview table, bottom right, summarises every model's latest state.`,
    transition: "The last usage step: comparing with published models, and importing command-line jobs." });
  steps(s, 0.6, 1.6, 4.65, [
    ["Label checkpoints", "checkpoint label + training step (form or Checkpoints)"],
    ["Model progress", "scores over checkpoints, core mean, What changed, findings"],
    ["Checkpoint alert", "significant changes vs previous checkpoint, pushed live"],
    ["Training report", "LLM narrative + measured data; Markdown / HTML / PDF"],
  ], 10);
  shot(s, "model-progress.png", 5.35, 1.65, 4.95, 1215 / 1170, "Model progress: scores over checkpoints, What changed, findings");
  shot(s, "training-overview.png", 10.55, 1.65, 2.15, 400 / 668, "Training overview table");
  T(s, "Overview page → Training overview: latest core mean, change and state per model", { x: 10.55, y: 3.05, w: 2.15, h: 1.3, fontSize: 13, color: C.accent5, italic: true });
}
{
  const s = slide({ part: "Part 3", label: U, title: "Use (4/4): compare with published models, import jobs", minutes: 1.0,
    notes: `Step fourteen: Reference, Compare with mine. Pick one of your evaluations and a published source; the page lists every benchmark your evaluation can be compared on, with your rank among published models, and an average over the benchmarks in view. Here, our Qwen3-4B-Base run against the Qwen3 technical report: average 67.7, rank 7 of 13 — the same average as the published Qwen3-4B-Base. Ranks are fair: for every published model, your score is recomputed with that model's source formula.

Step fifteen: each reference model has a drawer with background facts and similar models of the same size class.

Step sixteen: Import jobs. Jobs started from the command line appear there; import finished jobs and every analysis page works with them. If a job is still running, switch on "follow", which reads its status safely every 20 seconds.`,
    transition: "That's our system. In the last part we look outward: how evaluation has evolved, and where the latest models stand." });
  steps(s, 0.6, 1.6, 4.6, [
    ["Compare with mine", "rank among published models per benchmark + average"],
    ["Similar models", "same size class; shared benchmarks, mean Δ"],
    ["Import jobs", "CLI job folders → evaluations; finished jobs first"],
    ["Follow a CLI run", "opt-in, every 20 s, only when job.json is quiet"],
  ], 14);
  shot(s, "reference-compare.png", 5.15, 1.65, 5.4, 895 / 1170, "Compare with references: rank 7 of 13, average 67.7");
  shot(s, "reference-similar-models.png", 10.75, 1.65, 1.95, 840 / 760, "Similar models of a reference model");
}

// =================================================================== PART 4
section("Part 4 — Trends & state of the art");
const P4 = "PART 4 · TRENDS AND STATE OF THE ART";
divider({ part: "Part 4", title: "Part 4 — Global trends and state-of-the-art results", big: "Global trends and state-of-the-art results", minutes: 0.5,
  notes: `Part four looks at the field. First, how model evaluation evolved and why benchmarks keep being replaced. Second, a summary of the published results of the latest models, organised by benchmark — tables and charts you can use as a quick reference. All numbers come from the published-score store of our dashboard, which records each source and setting. Third, the newest benchmarks themselves: what each one measures, and honestly, which of them our own system can run today and what it would take to run the rest.`,
  transition: "First, the evolution." }, 4,
  [["4.1", "Evolution and trends", "slide 28"], ["4.2", "Latest models by benchmark", "29–36"], ["4.3", "Latest benchmarks and our system", "37–40"]]);
{
  const s = slide({ part: "Part 4", label: P4 + "  ·  4.1 TRENDS", title: "Evolution of LLM evaluation", minutes: 1.25,
    notes: `A short history. 2018 and 2019: GLUE and SuperGLUE — classification and reading tasks for fine-tuned models; they saturated within about a year. 2020 and 2021: MMLU measures broad knowledge in few-shot prompting; GSM8K, MATH and HumanEval bring reasoning and code; TruthfulQA, behaviour. 2022: BIG-bench and its hard subset BBH, chain-of-thought, and HELM's holistic, multi-metric view. 2023: the Open LLM Leaderboard standardises open-model comparison; MT-Bench and Chatbot Arena introduce judges and human preference; GPQA, IFEval and SWE-bench arrive. 2024: saturation and contamination push harder or fresher sets — MMLU-Pro, LiveCodeBench, Open LLM Leaderboard v2, SimpleQA, Arena-Hard. 2025: Humanity's Last Exam, SuperGPQA, live competition math like HMMT and AIME. And by the second half of 2026 the frontier launch tables are almost entirely agentic — Terminal-Bench 4.0, FrontierSWE, DeepSWE, AutomationBench, OSWorld and Agents' Last Exam, plus HLE with tools.

The trends below the timeline explain why: benchmarks saturate, data leaks, scoring moves to judges and preferences, and the frontier moves to long reasoning, long context and agents.`,
    transition: "Let's see where the latest models stand — starting with a snapshot from a single source." });
  const tl = [["2018–19", "GLUE\nSuperGLUE"], ["2020–21", "MMLU\nGSM8K, MATH\nHumanEval\nTruthfulQA"], ["2022", "BIG-bench / BBH\nchain-of-thought\nHELM"], ["2023", "Open LLM LB\nMT-Bench, Arena\nGPQA, IFEval\nSWE-bench"], ["2024", "MMLU-Pro\nLiveCodeBench\nLB v2, SimpleQA\nArena-Hard"], ["2025–26", "HLE, SuperGPQA\nTerminal-Bench 4\nFrontierSWE\nOSWorld, agents"]];
  s.addShape(SH.LINE, { x: 0.8, y: 2.35, w: 11.8, h: 0, line: { color: HEX.accent5, width: 3, endArrowType: "triangle" } });
  tl.forEach(([y, t], i) => {
    const x = 0.6 + i * 2.03;
    s.addShape(SH.OVAL, { x: x + 0.82, y: 2.17, w: 0.36, h: 0.36, fill: { color: i >= 4 ? HEX.accent2 : HEX.accent1 }, line: { color: "FFFFFF", width: 2 } });
    T(s, y, { x, y: 1.6, w: 2.0, h: 0.45, fontSize: 17, bold: true, color: C.text2, align: "center" });
    T(s, t, { x: x + 0.05, y: 2.7, w: 1.9, h: 1.5, fontSize: 14, align: "center" });
  });
  const tr = [["Saturation", "top models near the ceiling → harder sets (MMLU-Pro, GPQA, HLE)"], ["Contamination", "fresh / dated problems (LiveCodeBench, AIME / HMMT by year)"], ["Judges & preference", "MT-Bench, Arena, Arena-Hard: open-ended quality"], ["Reasoning, context, agents", "long thinking budgets, 1M-token context, SWE-bench, tool use"]];
  tr.forEach(([h, b], i) => card(s, { x: 0.6 + i * 3.05, y: 4.45, w: 2.9, h: 2.4, head: h, body: b, num: i + 1, color: C.accent2, fs: 15, hfs: 16 }));
}
// ----- Part 4.2 data (numbers copied from eval_dashboard/references/*.yaml; see technical notes) -----
const SOTA = P4 + "  ·  4.2 LATEST MODELS";
function benchSlide(meta, rows, chartTitle, note, o = {}) {
  const s = slide(meta);
  table(s, ["Model", "Score", "Source · setting"], rows.map((r) => [r[0], r[1].toFixed(1), r[2]]), { x: 0.6, y: 1.55, w: 6.3, colW: [2.85, 0.75, 2.7], fs: 12, rowH: 0.385 });
  const cr = rows.slice(0, o.chartN || rows.length);
  hbar(s, 7.15, 1.5, 5.55, 4.75, cr.map((r) => r[0]), cr.map((r) => r[1]), chartTitle, o);
  T(s, note, { x: 7.15, y: 6.3, w: 5.55, h: 0.6, fontSize: 12, color: C.accent5, italic: true });
  return s;
}
{
  const s = slide({ part: "Part 4", label: SOTA, title: "Frontier snapshot from one source (DeepSeek-V4 model card)", minutes: 0.75,
    notes: `To start the state-of-the-art section with numbers that are comparable with each other, here is one table from a single source: the DeepSeek-V4 model card, which reports its own models and five frontier models under the same evaluation setup — reasoning effort as labelled. Columns: MMLU-Pro for knowledge, GPQA Diamond for graduate-level science, Humanity's Last Exam without tools, LiveCodeBench, SWE-bench Verified for agentic coding, HMMT February 2026 for competition math, and SimpleQA-Verified for factuality. A dash means the card does not report it.

Three observations: knowledge benchmarks like MMLU-Pro are close to saturation, 86 to 91; math competitions are near the ceiling too, 89 to 98; while HLE and SimpleQA-Verified still separate models widely, roughly 35 to 44 and 34 to 76.`,
    transition: "Now benchmark by benchmark, across several sources — starting with MMLU-Pro." });
  table(s, ["Model (mode)", "MMLU-Pro", "GPQA-D", "HLE", "LiveCodeBench", "SWE-V", "HMMT Feb 26", "SimpleQA-V"], [
    ["Gemini 3.1 Pro (high)", "91.0", "94.3", "44.4", "91.7", "80.6", "94.7", "75.6"],
    ["Claude Opus 4.6 (max)", "89.1", "91.3", "40.0", "88.8", "80.8", "96.2", "46.2"],
    ["GPT-5.4 (xhigh)", "87.5", "93.0", "39.8", "—", "—", "97.7", "45.3"],
    ["DeepSeek-V4-Pro (max)", "87.5", "90.1", "37.7", "93.5", "80.6", "95.2", "57.9"],
    ["Kimi K2.6 (thinking)", "87.1", "90.5", "36.4", "89.6", "80.2", "92.7", "36.9"],
    ["DeepSeek-V4-Flash (max)", "86.2", "88.1", "34.8", "91.6", "79.0", "94.8", "34.1"],
    ["GLM-5.1 (thinking)", "86.0", "86.2", "34.7", "—", "—", "89.4", "38.1"],
    ["DeepSeek-V4-Pro (non-think)", "82.9", "72.9", "7.7", "56.8", "73.6", "31.7", "45.0"],
  ], { colW: [3.2, 1.2, 1.15, 1.0, 1.55, 1.05, 1.5, 1.45], fs: 14, rowH: 0.5 });
  T(s, "Source: DeepSeek-V4 model card (huggingface.co/deepseek-ai/DeepSeek-V4-Pro) as stored in eval_dashboard/references/deepseek_v4.yaml. All pass@1 / EM as labelled by the card; “—” = not reported. Non-think row shows the effect of reasoning mode.", { x: 0.6, y: 6.2, w: 12.1, h: 0.65, fontSize: 12, color: C.accent5, italic: true });
}
benchSlide({ part: "Part 4", label: SOTA, title: "MMLU-Pro: knowledge and reasoning (10 options)", minutes: 0.75,
  notes: `MMLU-Pro across sources. The frontier models on the DeepSeek-V4 card are between 87 and 91. Among open-weight model cards, Gemma 4 31B reports 85.2 and Qwen3-235B-A22B-Thinking-2507 84.4. Llama 4 Maverick reports 80.5 at 0-shot. The small Qwen3-4B-Thinking-2507 reaches 74.0 — that is the size class we evaluate most often ourselves.

Caveat: different cards use different prompts and shot counts — the Llama card states 0-shot macro average, others do not state the setting — so differences of one or two points across sources are not meaningful.`,
  transition: "Next, GPQA Diamond, the graduate-level science benchmark." },
  [["Gemini 3.1 Pro (high)", 91.0, "DeepSeek-V4 card"], ["Claude Opus 4.6 (max)", 89.1, "DeepSeek-V4 card"], ["GPT-5.4 (xhigh)", 87.5, "DeepSeek-V4 card"], ["DeepSeek-V4-Pro (max)", 87.5, "DeepSeek-V4 card"], ["Kimi K2.6 (thinking)", 87.1, "DeepSeek-V4 card"], ["gemma-4-31B-it", 85.2, "Gemma 4 card"], ["DeepSeek-V3.2-Exp", 85.0, "DeepSeek-V3.2-Exp card"], ["Qwen3-235B-A22B-Thinking-2507", 84.4, "Qwen3-2507 cards"], ["Llama-4-Maverick-17B-128E-Instr.", 80.5, "Llama 4 card · 0-shot"], ["Qwen3-4B-Thinking-2507", 74.0, "Qwen3-2507 cards"]],
  "MMLU-Pro (%)", "Mixed sources; settings mostly unstated (Llama 4: 0-shot, macro average). Compare across sources with care.");
benchSlide({ part: "Part 4", label: SOTA, title: "GPQA Diamond: graduate-level, Google-proof science", minutes: 0.75,
  notes: `GPQA Diamond: 198 graduate-level science questions designed so that searching the web doesn't help. Frontier models report 90 to 94. Gemma 4 31B reports 84.3, gpt-oss-120b at high reasoning effort 80.1 without tools. The Qwen3-2507 cards label the benchmark just "GPQA"; I list them separately because the variant is not stated in our data. Llama 4 Maverick reports 69.8 at 0-shot.

Note how strongly reasoning mode matters: on the previous snapshot DeepSeek-V4-Pro scored 90.1 with maximal reasoning and 72.9 in non-thinking mode.`,
  transition: "Math competitions next: AIME 2025." },
  [["Gemini 3.1 Pro (high)", 94.3, "DeepSeek-V4 card"], ["GPT-5.4 (xhigh)", 93.0, "DeepSeek-V4 card"], ["Claude Opus 4.6 (max)", 91.3, "DeepSeek-V4 card"], ["Kimi K2.6 (thinking)", 90.5, "DeepSeek-V4 card"], ["DeepSeek-V4-Pro (max)", 90.1, "DeepSeek-V4 card"], ["gemma-4-31B-it", 84.3, "Gemma 4 card"], ["Qwen3-235B-A22B-Thinking-2507", 81.1, "Qwen3-2507 cards · \"GPQA\""], ["gpt-oss-120b (high)", 80.1, "gpt-oss card · no tools"], ["Llama-4-Maverick-17B-128E-Instr.", 69.8, "Llama 4 card · 0-shot"], ["Qwen3-4B-Thinking-2507", 65.8, "Qwen3-2507 cards · \"GPQA\""]],
  "GPQA Diamond (%)", "Qwen3-2507 cards label the benchmark \"GPQA\" (variant not stated). gpt-oss: without tools (with tools: 80.9).");
benchSlide({ part: "Part 4", label: SOTA, title: "AIME 2025: competition mathematics", minutes: 0.75,
  notes: `AIME 2025 — 30 problems, so each problem is worth 3.3 points and differences of a few points are within noise. Reasoning models cluster around 88 to 93: o4-mini 92.7 and o3 88.9 as reported on the Qwen card, gpt-oss-120b at high effort 92.5 without tools, Qwen3-235B-Thinking-2507 92.3, the small gpt-oss-20b 91.7, DeepSeek-V3.2-Exp 89.3. Even the 4-billion-parameter Qwen3-4B-Thinking-2507 reaches 81.3.

Three caveats. With tools — a Python interpreter — gpt-oss reports up to 98.7, so tool use must be stated. Numbers for other vendors' models on the Qwen card are as reported by Qwen. And Gemma 4 reports AIME 2026 instead — 89.2 for the 31B model — which is a different problem set, so it is not in this chart.`,
  transition: "Code: LiveCodeBench, where the problem window matters." },
  [["OpenAI o4-mini", 92.7, "Qwen3-2507 cards"], ["gpt-oss-120b (high)", 92.5, "gpt-oss card · no tools"], ["Qwen3-235B-A22B-Thinking-2507", 92.3, "Qwen3-2507 cards"], ["gpt-oss-20b (high)", 91.7, "gpt-oss card · no tools"], ["DeepSeek-V3.2-Exp", 89.3, "DeepSeek-V3.2-Exp card"], ["OpenAI o3", 88.9, "Qwen3-2507 cards"], ["Gemini-2.5 Pro", 88.0, "Qwen3-2507 cards"], ["DeepSeek-R1-0528", 87.5, "Qwen3-2507 / V3.1 cards"], ["Qwen3-4B-Thinking-2507", 81.3, "Qwen3-2507 cards"], ["Claude Opus 4 (thinking)", 75.5, "Qwen3-2507 cards"]],
  "AIME 2025 (%)", "30 problems: 1 problem = 3.3 pts. With tools, gpt-oss reports 97.9 / 98.7. Gemma 4 reports AIME 2026 (31B: 89.2) — different set.");
{
  const s = benchSlide({ part: "Part 4", label: SOTA, title: "LiveCodeBench: the problem window matters", minutes: 0.75,
    notes: `LiveCodeBench collects contest problems by date, so every report must say which window it used — and they differ. The chart shows only one consistent window: version 6, problems from February to May 2025, as reported on the Qwen3-2507 cards. There, Qwen3-235B-Thinking-2507 leads with 74.1, then Gemini 2.5 Pro 72.5 and o4-mini 71.8.

The bottom rows of the table come from other windows and are not comparable with the chart: the DeepSeek-V4 card reports 88 to 94 for frontier models without stating the window in our data, Gemma 4 reports 80.0 on "v6", DeepSeek-V3.1 74.8 on August 2024 to May 2025, and Llama 4 Maverick 43.4 on October 2024 to February 2025. Newer windows plus stronger models give higher numbers — a good illustration of why settings must be stated.`,
    transition: "Finally two benchmarks that still separate frontier models: SWE-bench Verified and Humanity's Last Exam." },
    [["Qwen3-235B-A22B-Thinking-2507", 74.1, "Qwen card · v6 25.02–25.05"], ["Gemini-2.5 Pro", 72.5, "Qwen card · v6 25.02–25.05"], ["OpenAI o4-mini", 71.8, "Qwen card · v6 25.02–25.05"], ["DeepSeek-R1-0528", 68.7, "Qwen card · v6 25.02–25.05"], ["Qwen3-30B-A3B-Thinking-2507", 66.0, "Qwen card · v6 25.02–25.05"], ["Qwen3-4B-Thinking-2507", 55.2, "Qwen card · v6 25.02–25.05"], ["DeepSeek-V4-Pro (max)", 93.5, "V4 card · window not stated"], ["Gemini 3.1 Pro (high)", 91.7, "V4 card · window not stated"], ["gemma-4-31B-it", 80.0, "Gemma 4 card · \"v6\""], ["Llama-4-Maverick-17B-128E-Instr.", 43.4, "Llama 4 card · 24.10–25.02"]],
    "LiveCodeBench v6, 2025-02…05 (%)", "Chart = one window (Qwen3-2507 cards). Other rows use other windows and are not comparable.", { chartN: 6 });
}
{
  const s = slide({ part: "Part 4", label: SOTA, title: "SWE-bench Verified and Humanity's Last Exam", minutes: 0.75,
    notes: `Two benchmarks that still spread the frontier. SWE-bench Verified asks a model, inside an agent framework, to resolve real GitHub issues so that the repository's tests pass. The frontier on the DeepSeek-V4 card is around 80 percent; DeepSeek-V3.2-Exp reports 67.8, V3.1 in agent mode 66.0, and gpt-oss-120b 62.4. The agent scaffold differs between reports, which affects results.

Humanity's Last Exam is a set of very hard expert questions. Without tools, the best reported score is 44.4 for Gemini 3.1 Pro, around 40 for Claude Opus 4.6 and GPT-5.4, about 20 for the best open models from the Gemma and Qwen cards, and 14.9 for gpt-oss-120b. With tools — search and code — scores rise by roughly ten points or more, so again the setting must be stated.`,
    transition: "Those were the 2025 and early-2026 cards. The newest models, released from September to November 2026, report something different." });
  const swe = [["Claude Opus 4.6 (max)", 80.8], ["Gemini 3.1 Pro (high)", 80.6], ["DeepSeek-V4-Pro (max)", 80.6], ["Kimi K2.6 (thinking)", 80.2], ["DeepSeek-V4-Flash (max)", 79.0], ["DeepSeek-V3.2-Exp", 67.8], ["DeepSeek-V3.1 (agent mode)", 66.0], ["gpt-oss-120b (high)", 62.4], ["gpt-oss-20b (high)", 60.7]];
  const hle = [["Gemini 3.1 Pro (high)", 44.4], ["Claude Opus 4.6 (max)", 40.0], ["GPT-5.4 (xhigh)", 39.8], ["DeepSeek-V4-Pro (max)", 37.7], ["Kimi K2.6 (thinking)", 36.4], ["DeepSeek-V3.2-Exp", 19.8], ["gemma-4-31B-it", 19.5], ["Qwen3-235B-A22B-Think.-2507", 18.2], ["gpt-oss-120b (high)", 14.9]];
  hbar(s, 0.6, 1.5, 5.95, 4.6, swe.map((r) => r[0]), swe.map((r) => r[1]), "SWE-bench Verified (% resolved)");
  hbar(s, 6.75, 1.5, 5.95, 4.6, hle.map((r) => r[0]), hle.map((r) => r[1]), "Humanity's Last Exam, no tools (%)", { color: HEX.accent6, max: 60 });
  T(s, "Sources: DeepSeek-V4 card (top 5), DeepSeek-V3.2-Exp and V3.1 cards, gpt-oss card (high effort). Agent scaffolds differ between reports.", { x: 0.6, y: 6.15, w: 5.95, h: 0.7, fontSize: 12, color: C.accent5, italic: true });
  T(s, "Sources: DeepSeek-V4 card (top 5), DeepSeek-V3.2-Exp, Gemma 4, Qwen3-2507 and gpt-oss cards. With tools: e.g. Kimi K2.6 54.0, Claude Opus 4.6 53.1 (V4 card).", { x: 6.75, y: 6.15, w: 5.95, h: 0.7, fontSize: 12, color: C.accent5, italic: true });
}

// ----- 2026 frontier (Sep-Nov 2026): data from docs/projects-lecture/build/{frontier,sota}.json, built by sota.py from
// references/{anthropic,openai,google}_*.yaml (official launch pages, transcribed 2026-12-01) -----
const LV2 = path.join(__dirname, "..", "..", "projects-lecture", "build");
const FRONTIER = JSON.parse(fs.readFileSync(path.join(LV2, "frontier.json"), "utf8"));
const SOTA26 = JSON.parse(fs.readFileSync(path.join(LV2, "sota.json"), "utf8"));
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
{
  const s = slide({ part: "Part 4", label: SOTA, title: "The 2026 frontier: newest models, newest benchmarks", minutes: 1.75,
    notes: `Now the newest models, released between September and November 2026: Claude Opus 5.5 in September, Gemini 4 Argon in October, Claude Fable 5.2 and Gemini 4 Hydrogen in November, and GPT-6 Astra, launched in September. These numbers come straight from the vendors' official launch pages and model cards, transcribed on the first of December into the dashboard's published-score store.

The first thing to notice is which benchmarks they report. The classic ones — MMLU-Pro, AIME, LiveCodeBench, SWE-bench Verified — are gone from the headline tables. What remains of the knowledge benchmarks is Humanity's Last Exam, now with tools, and GPQA Diamond, which only OpenAI still reports. Everything else is agentic: Terminal-Bench 4.0 and its science variant, FrontierSWE and DeepSWE for software engineering, AutomationBench for business workflows, and ARC-AGI-2 for abstract reasoning. That is the trend of 4.1 in its newest form.

The matrix shows each model's number on the benchmarks the vendors share. A star means the number comes from a competitor's table; a dash means none of these sources reports it. No model leads everything: Claude Fable 5.2 leads HLE with tools at 74.2 and Terminal-Bench-Science at 74.6; Claude Opus 5.5 leads Terminal-Bench 4.0 at 66.4; Gemini 4 Argon leads DeepSWE at 77.9; GPT-6 Astra leads GPQA Diamond at 96.0 and ARC-AGI-2 at 95.0. And the vendors don't even agree on rival numbers: GPT-6 Astra on Terminal-Bench 4.0 is 57.9 in OpenAI's table and 58.2 in Google's.

On the right, Gemini 4 Hydrogen's card uses yet another set — HLE-Diamond, Terminal-Bench 4.1, Agents' Last Exam v1.1 — against Claude Sonnet 5.5 and GPT-6.1 Terra. GPT-6.2, released on November 17, published only charts, so it has no transcribable numbers.`,
    transition: "Two of these benchmarks as charts: Humanity's Last Exam with tools, and Terminal-Bench 4.0." });
  const short = { "Humanity's Last Exam (with tools)": "HLE\n(with tools)", "Terminal-Bench 4.0": "Terminal-\nBench 4.0", "Terminal-Bench-Science 0.1": "Terminal-Bench\nScience 0.1", "FrontierSWE v2": "FrontierSWE\nv2", "DeepSWE v1.1": "DeepSWE\nv1.1", "AutomationBench": "Automation-\nBench", "ARC-AGI-2": "ARC-AGI-2", "GPQA Diamond": "GPQA\nDiamond" };
  const four = FRONTIER.rows.slice(0, 4);
  const best = FRONTIER.columns.map((_, j) => Math.max(...four.map((r) => (r.cells[j] ? r.cells[j].value : -1))));
  const rows = four.map((r) => [r.model, ...r.cells.map((c, j) => (c ? { text: f1(c.value) + (c.own ? "" : "*"), options: { bold: c.value === best[j], color: c.value === best[j] ? HEX.accent1 : HEX.dk1, align: "center" } } : { text: "—", options: { align: "center", color: "8A9AA3" } }))]);
  table(s, ["Model", ...FRONTIER.columns.map((c) => short[c] || c)], rows, { x: 0.6, y: 1.5, w: 8.6, colW: [1.8, 0.85, 0.85, 0.9, 0.85, 0.85, 0.85, 0.8, 0.85], fs: 12, rowH: 0.62 });
  T(s, "Bold = highest among these four. * = from a competitor's table (the model's own vendor does not report it). — = not reported by these sources. Each vendor: own launch page / model card, highest-available effort; settings differ.", { x: 0.6, y: 4.75, w: 8.6, h: 0.85, fontSize: 12, italic: true, color: C.accent5 });
  T(s, "No longer in the 2026 launch tables: MMLU-Pro, AIME, LiveCodeBench, SWE-bench Verified (slides 30–34 use earlier cards).", { x: 0.6, y: 5.7, w: 8.6, h: 0.7, fontSize: 13, bold: true, color: C.accent3 });
  panel(s, 9.5, 1.5, 3.2, 5.0);
  T(s, "Gemini 4 Hydrogen card (12 Nov 2026)", { x: 9.65, y: 1.6, w: 2.9, h: 0.55, fontSize: 13, bold: true, color: C.text2 });
  table(s, ["", "Hydrogen", "Sonnet 5.5", "GPT-6.1 Terra"], [
    ["HLE-Diamond", "58.8", "53.3", "47.3"], ["Terminal-Bench 4.1¹", "57.0", "63.9", "—"], ["Agents' Last Exam v1.1", "71.6", "60.4", "69.8"],
    ["OSWorld-2.1²", "77.6", "83.9", "74.2"], ["Terminal-Bench-Sci 0.1", "51.4", "59.9", "58.3"], ["SWE-sweep", "13.5", "3.1", "5.8"],
  ], { x: 9.6, y: 2.2, w: 3.0, colW: [1.11, 0.62, 0.62, 0.65], fs: 9, rowH: 0.42 });
  T(s, "¹ cheating-adjusted  ² offline subset. Thinking level not stated on the card.", { x: 9.65, y: 5.3, w: 2.9, h: 0.9, fontSize: 10, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 4", label: SOTA, title: "The 2026 frontier in charts: HLE with tools, Terminal-Bench 4.0", minutes: 1.0,
    notes: `Two charts from the same data. On the left, Humanity's Last Exam with tools — search and code — pooled from the Anthropic and OpenAI launch tables and the earlier DeepSeek-V4 and gpt-oss cards. Claude Fable 5.2 leads with 74.2, followed by Claude Opus 5.5 at 67.7 and Claude Fable 5.1 at 65.6; GPT-6 Astra reports 57.2. Compare that with the no-tools numbers on slide 34, where the best model was at 44: tools add twenty to thirty points, which is why the setting must always be read first.

On the right, Terminal-Bench 4.0, the terminal-agent benchmark: Claude Opus 5.5 at 66.4, then GPT-6 Astra at 57.9 and Gemini 4 Argon at 57.4. The standard error reported by Anthropic is about two and a half points, so the gap between the second and fifth places is close to noise.

Neither benchmark can be run by our system today — HLE has no task and its data is gated, and Terminal-Bench needs an agent environment — as we'll see in 4.3.`,
    transition: "These are the benchmarks today's model cards report. What exactly do they measure — and can we run them ourselves?" });
  const pick = (name, n) => SOTA26.find((b) => b.name === name).top.slice(0, n);
  const hle = pick("Humanity's Last Exam (with tools)", 9), tb = pick("Terminal-Bench 4.0", 8);
  hbar(s, 0.6, 1.5, 5.95, 4.6, hle.map((r) => r.model), hle.map((r) => r.value), "Humanity's Last Exam, with tools (%)", { color: HEX.accent6, max: 100 });
  hbar(s, 6.75, 1.5, 5.95, 4.6, tb.map((r) => r.model), tb.map((r) => r.value), "Terminal-Bench 4.0 (% tasks solved)", { max: 100 });
  T(s, "Sources: Anthropic Fable 5.2 / Opus 5.5 launch tables, OpenAI GPT-6 Astra tables, DeepSeek-V4 and gpt-oss cards; each model from its own vendor where available. Tool sets differ.", { x: 0.6, y: 6.15, w: 5.95, h: 0.7, fontSize: 12, color: C.accent5, italic: true });
  T(s, "Sources: Anthropic Opus 5.5 table (Claude Code harness, 5 trials/task, SE ±2.6), OpenAI GPT-6 Astra table, Gemini 4 Argon card.", { x: 6.75, y: 6.15, w: 5.95, h: 0.7, fontSize: 12, color: C.accent5, italic: true });
}
// ----- Part 4.3: the latest benchmarks and what our system can run (checked against the dataset catalog,
// eval_project tasks/ and configs/suites on 2026-12-01; see technical notes, slides 35-38) -----
const NEWB = P4 + "  ·  4.3 LATEST BENCHMARKS";
{
  const s = slide({ part: "Part 4", label: NEWB, title: "The latest benchmarks (1/2): knowledge, math, code, facts", minutes: 1.25,
    notes: `Here are the benchmarks that current model cards report, with what each measures. First the "classic" families, in their newest, harder form.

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
  const s = slide({ part: "Part 4", label: NEWB, title: "The latest benchmarks (2/2): agents, tools, context", minutes: 1.25,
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
  const s = slide({ part: "Part 4", label: NEWB, title: "Can our system run them?", minutes: 1.5,
    notes: `Here is the honest answer, checked against our dataset catalog, eval_project's task folder and its suites.

On the left, what runs today, offline, with the data on disk: MMLU-Pro and MMLU-Redux 2.0, SuperGPQA, AIME 2024 and 2025, HMMT February and November 2025, MATH-500, LiveCodeBench version 6 — the February-to-May 2025 window, 131 problems, executed in our sandbox — IFEval and IFBench, SimpleQA and MT-Bench, long context with LongBench v2, RULER and BABILong, and BBH, MuSR and CRUXEval. Most of these are in the Qwen-report and Qwen3.5-card suites, which reproduce published settings. The two with an asterisk are graded by a judge model running locally — the scoring procedure is the official one, but the judge is not the vendors' frontier judge, so compare with care.

In the middle, benchmarks where the task definition exists but the data is missing: GPQA is gated on Hugging Face and was never downloaded; the twenty vision tasks of the Qwen3.5 card — MMMU, MMMU-Pro, MathVista and more — are defined, but their images must be downloaded first; and the 2026 competitions need their new problem sets.

On the right, what we cannot run today: Humanity's Last Exam has no task yet; Arena-Hard needs pairwise judging; MRCR isn't implemented; and the agentic families — SWE-bench and Terminal-Bench, multi-turn tool calling like BFCL and τ²-bench, and browsing like BrowseComp — need environments or internet access that our offline, single-turn design does not provide. That includes almost everything the 2026 launch tables lead with: FrontierSWE, DeepSWE, Terminal-Bench 4.0, AutomationBench, Agents' Last Exam and OSWorld are all agent or computer-use benchmarks, and ARC-AGI-2 is not implemented. Only GPQA Diamond, which the GPT-6 Astra table still reports, is within reach — once its gated data is downloaded. For those, the dashboard shows the published numbers instead.`,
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
  const s = slide({ part: "Part 4", label: NEWB, title: "Closing the gaps: what it would take", minutes: 1.25,
    notes: `For each gap, what it would take — ordered by effort.

Low effort: data. GPQA needs an access request on Hugging Face; the vision tasks and the 2026 competitions need their datasets downloaded on a connected machine and copied into eval_project's data folder. The task definitions exist, or are a few lines of YAML following the AIME and HMMT tasks.

Medium effort: new tasks with a grader. Humanity's Last Exam's text questions could be a generation task with exact-match answers plus a judge for free-form ones — the data is gated as well. MRCR is a task definition over its published conversations. Arena-Hard version 2 needs pairwise judging; evalkit already runs local judge models, but the official benchmark uses a frontier judge, so our numbers would be for internal comparison only.

High effort: agents. Multi-turn tool calling needs a tool loop through the chat API with simulated environments and users. Agentic coding needs a Docker image per task, an agent scaffold and runs of many minutes per problem — our sandbox only executes short programs against unit tests.

And out of scope by design: browsing benchmarks need the internet, which contradicts the offline principle. For those, published numbers are the right tool.`,
    transition: "Let me close with the key takeaways." });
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

// =================================================================== Closing
section("Closing");
{
  const s = slide({ part: "Closing", label: "SUMMARY", title: "Key takeaways · Questions", minutes: 1.0,
    notes: `To summarise. One: evaluation exists to support decisions — checkpoint selection, regression detection, comparison, release — so every number needs its precision, its settings and its evidence. Two: most problems are silent: templates, extraction, sample size and aggregation change scores without any error message; store every document and look at it. Three: compare like with like — paired tests on identical documents, Holm across benchmarks, and published numbers only when the setting matches. Four: our system packages this — evalkit for offline, reproducible runs, eval_dashboard for live progress, significance-aware comparison, training progress and published-model comparison. Five: the field moves fast; knowledge benchmarks are saturating and reasoning mode, tools and problem windows dominate today's numbers, so always read the setting before the score.

Thank you — I'm happy to take questions. The companion technical notes and the full lecture script are in docs/lecture.`,
    transition: "" }, "DARK");
  const L = [["Evaluation drives decisions", "precision, settings and evidence with every number"], ["Problems are silent", "templates, extraction, sample size, aggregation"], ["Compare like with like", "paired tests, Holm, matching published settings"], ["Our system", "offline evalkit + live, significance-aware dashboard"], ["Read the setting first", "reasoning mode, tools and windows dominate scores"]];
  L.forEach(([h, b], i) => {
    const y = 1.6 + i * 1.02;
    circleNum(s, 0.6, y + 0.05, 0.5, i + 1, C.accent2, 16);
    T(s, h, { x: 1.3, y: y - 0.02, w: 6.3, h: 0.45, fontSize: 20, bold: true, color: C.background1 });
    T(s, b, { x: 1.3, y: y + 0.42, w: 6.3, h: 0.45, fontSize: 16, color: "CFE0E4" });
  });
  panel(s, 8.2, 1.6, 4.5, 5.1, "1A4B5D");
  T(s, "Questions?", { x: 8.4, y: 2.0, w: 4.1, h: 1.2, fontSize: 40, bold: true, color: C.background1, fontFace: "Cambria", align: "center", valign: "middle" });
  T(s, "docs/lecture/technical-notes.html\ndocs/lecture/lecture-script.html\ndocs/site — user & developer guides\neval_project/doc — evalkit guides", { x: 8.5, y: 3.5, w: 3.9, h: 2.8, fontSize: 15, color: "CFE0E4", align: "center", valign: "top", paraSpaceAfter: 6 });
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  fs.writeFileSync(path.join(__dirname, "slides.json"), JSON.stringify(META, null, 2));
  const total = META.reduce((a, m) => a + m.minutes, 0);
  console.log("wrote", OUT, META.length, "slides,", total.toFixed(2), "minutes");
})();
