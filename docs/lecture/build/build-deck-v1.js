// Builds docs/lecture/llm-evaluation-lecture.pptx
//   set NODE_PATH=d:\cosmos\eval_dashboard\.tools\lecture-node\node_modules
//   node docs\lecture\build\build-deck.js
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
pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5 in
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = "Building an LLM evaluation system";
pres.subject = "30-minute lecture: LLM evaluation fundamentals, statistics, evalkit and eval_dashboard";
pres.author = "eval_dashboard";
const C = pres.SchemeColor;
const SH = pres.shapes;

// ---------- layouts ----------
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
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.62, w: 12.1, h: 0.75, fontSize: 32, bold: true, color: C.text2, fontFace: "Cambria", valign: "middle", align: "left", margin: 0 }, text: "" } },
    { text: { text: "Building an LLM evaluation system", options: { x: 0.6, y: 7.02, w: 6, h: 0.3, fontSize: 11, color: C.accent5, margin: 0 } } },
  ],
  slideNumber: { x: 12.1, y: 7.02, w: 0.6, h: 0.3, fontSize: 11, color: HEX.accent5, align: "right" },
});
pres.defineSlideMaster({
  title: "DARK",
  background: { color: HEX.dk2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.62, w: 12.1, h: 0.75, fontSize: 32, bold: true, color: C.background1, fontFace: "Cambria", valign: "middle", align: "left", margin: 0 }, text: "" } },
  ],
  slideNumber: { x: 12.1, y: 7.02, w: 0.6, h: 0.3, fontSize: 11, color: "B8CBD1", align: "right" },
});

// ---------- helpers ----------
let currentSection = "";
function section(title) { currentSection = title; pres.addSection({ title }); }
function slide(title, chipText, master = "CONTENT") {
  const s = pres.addSlide({ masterName: master, sectionTitle: currentSection });
  s.addText(title, { placeholder: "title" });
  if (chipText) chip(s, chipText, master === "DARK");
  return s;
}
function chip(s, text, dark) {
  const w = 0.25 + text.length * 0.095;
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 0.6, y: 0.24, w, h: 0.32, rectRadius: 0.16, fill: { color: dark ? C.accent1 : C.background2 }, line: { color: dark ? C.accent1 : C.background2 }, objectName: "section chip" });
  s.addText(text, { x: 0.6, y: 0.24, w, h: 0.32, fontSize: 12, bold: true, charSpacing: 1, color: dark ? C.background1 : C.accent1, align: "center", valign: "middle", margin: 0, isTextBox: true });
}
function T(s, text, o) { s.addText(text, Object.assign({ margin: 0, isTextBox: true, color: C.text1, fontSize: 18, valign: "top" }, o)); }
function circleNum(s, x, y, d, label, color, fs = 16) {
  s.addShape(SH.OVAL, { x, y, w: d, h: d, fill: { color }, line: { color } });
  T(s, String(label), { x, y, w: d, h: d, fontSize: fs, bold: true, color: C.background1, align: "center", valign: "middle" });
}
function card(s, o) {
  const { x, y, w, h, head, body, num, color = C.accent1, fs = 18, hfs = 20, fill = C.background2 } = o;
  s.addShape(SH.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.08, fill: { color: fill }, line: { color: fill }, objectName: "card " + head });
  let tx = x + 0.22;
  if (num !== undefined) { circleNum(s, x + 0.22, y + 0.2, 0.46, num, color); tx = x + 0.82; }
  T(s, head, { x: tx, y: y + 0.17, w: x + w - tx - 0.15, h: 0.52, fontSize: hfs, bold: true, color: C.text2, valign: "middle" });
  T(s, body, { x: x + 0.22, y: y + 0.82, w: w - 0.44, h: h - 0.95, fontSize: fs, paraSpaceAfter: 4 });
}
function box(s, x, y, w, h, text, o = {}) {
  const fill = o.fill || C.background2;
  s.addShape(o.shape || SH.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.06, fill: { color: fill }, line: { color: o.line || fill, width: o.lineW || 1 } });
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
  const body = rows.map((r, i) => r.map((t, j) => ({ text: t, options: { fontSize: fs, color: HEX.dk1, fill: { color: i % 2 ? HEX.lt1 : HEX.lt2 }, bold: j === 0 } })));
  s.addTable([hdr, ...body], { x: o.x ?? 0.6, y: o.y ?? 1.6, w: o.w ?? 12.1, colW: o.colW, border: { type: "solid", pt: 0.75, color: "D2DEE1" }, valign: "middle", margin: [0.04, 0.08, 0.04, 0.08], rowH: o.rowH, autoPage: false });
}
const bullets = (items, o = {}) => items.map((t, i) => ({ text: t, options: Object.assign({ bullet: true, breakLine: i < items.length - 1 }, o) }));
const FORM = "Cambria Math";

// =====================================================================
// 1. Title / agenda
// =====================================================================
section("Introduction");
{
  const s = pres.addSlide({ masterName: "TITLE_DARK", sectionTitle: currentSection });
  s.addText("Building an LLM evaluation system", { placeholder: "title" });
  s.addText("Fundamentals, statistics and two working systems: evalkit and eval_dashboard", { placeholder: "body" });
  T(s, "30-minute lecture · engineers & researchers", { x: 0.7, y: 5.3, w: 6.4, h: 0.4, fontSize: 16, color: "B8CBD1" });
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 7.7, y: 0.9, w: 5.0, h: 5.7, rectRadius: 0.1, fill: { color: "1A4B5D" }, line: { color: "1A4B5D" }, objectName: "agenda panel" });
  T(s, "Agenda", { x: 8.05, y: 1.1, w: 4.4, h: 0.5, fontSize: 22, bold: true, color: C.background1, fontFace: "Cambria" });
  const items = [
    ["Concepts & metrics", "5 min"], ["Benchmarks by category", "5 min"], ["Statistics of comparison", "5 min"],
    ["Technical challenges", "3 min"], ["evalkit: the engine", "5 min"], ["eval_dashboard: web layer", "6 min"], ["Lessons learned · Q&A", "1 min +"],
  ];
  items.forEach(([t, m], i) => {
    const y = 1.8 + i * 0.66;
    circleNum(s, 8.05, y, 0.44, i + 1, i === 6 ? C.accent5 : C.accent2, 15);
    T(s, t, { x: 8.65, y, w: 3.0, h: 0.44, fontSize: 18, color: C.background1, valign: "middle" });
    T(s, m, { x: 11.5, y, w: 0.95, h: 0.44, fontSize: 14, color: "B8CBD1", valign: "middle", align: "right" });
  });
  s.addNotes(`Welcome. This talk is about building an evaluation system for large language models — not just running a benchmark once, but having a pipeline you can trust, repeat and compare over months of training.

The plan: first the fundamentals — what we measure and how (concepts and metrics). Then a tour of the benchmarks we actually run, grouped by category, with the scoring method and the traps for each. Then about five minutes of statistics: how big the error bars are, how to compare two models properly, and why published numbers are often not comparable with yours.

After that the engineering: the technical challenges in general, then the two projects I built — evalkit, a command-line toolkit on top of EleutherAI's lm-evaluation-harness, and eval_dashboard, a MERN web application that runs evalkit, imports its results and analyses them.

Every claim about the two projects is backed by a companion technical document with file paths and formulas, so I'll keep the slides light and point you there for details.`);
}

// =====================================================================
// 2. Why evaluate
// =====================================================================
section("Fundamentals");
{
  const s = slide("Why evaluate — and what goes wrong", "FUNDAMENTALS");
  T(s, "Why we evaluate", { x: 0.6, y: 1.6, w: 5.4, h: 0.45, fontSize: 22, bold: true, color: C.text2, fontFace: "Cambria" });
  const why = [
    ["Choose", "which checkpoint or model to ship"],
    ["Detect", "regressions during training, early"],
    ["Verify", "published claims on your own hardware"],
    ["Diagnose", "where and why the model fails"],
  ];
  why.forEach(([h, b], i) => {
    const y = 2.25 + i * 1.08;
    circleNum(s, 0.6, y + 0.05, 0.5, i + 1, C.accent1);
    T(s, [{ text: h + " ", options: { bold: true, color: C.text2 } }, { text: b }], { x: 1.3, y, w: 4.7, h: 0.6, fontSize: 20, valign: "middle" });
  });
  T(s, "Bugs our own pipeline had — all silent", { x: 6.5, y: 1.6, w: 6.2, h: 0.45, fontSize: 22, bold: true, color: C.text2, fontFace: "Cambria" });
  const stats = [
    ["0 %", "MATH scored on Windows: math_verify's timeout process failed, every answer marked wrong"],
    ["32 / 1,319", "GSM8K answers right but scored wrong: \"$16.00\" ≠ \"16\" compared as strings"],
    ["6–40 %", "of greedy generations differed between two identical vLLM runs (batching)"],
    ["+13.9 pts", "HellaSwag shift from a 50-document sample — two standard errors"],
  ];
  stats.forEach(([n, l], i) => {
    const x = 6.5 + (i % 2) * 3.15, y = 2.2 + Math.floor(i / 2) * 2.35;
    s.addShape(SH.ROUNDED_RECTANGLE, { x, y, w: 2.95, h: 2.15, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.background2 } });
    T(s, n, { x: x + 0.2, y: y + 0.15, w: 2.6, h: 0.7, fontSize: 32, bold: true, color: C.accent3, fontFace: "Cambria", valign: "middle" });
    T(s, l, { x: x + 0.2, y: y + 0.9, w: 2.6, h: 1.15, fontSize: 14, color: C.text1 });
  });
  s.addNotes(`Why do we evaluate at all? Four reasons: to choose which checkpoint or model to ship, to detect regressions during training as early as possible, to verify published claims — the numbers in a technical report — on our own hardware, and to diagnose where and why the model fails.

The right-hand side is the motivation for the rest of the talk. These are real bugs we found in our own pipeline, and the important word is "silent": nothing crashed. On Windows the math_verify library enforces its timeout by spawning a process; that failed, the library returned an empty parse, and every MATH answer was scored wrong. GSM8K compared answers as strings, so "$16.00" didn't equal "16" — 32 of 1,319 answers were correct but scored wrong. vLLM greedy decoding is not bit-reproducible: between two identical runs 6 to 40 percent of generations differed. And a HellaSwag sample of only 50 documents moved the score by 13.9 points.

The lesson: an evaluation system must make such problems visible — through statistics, diagnostics and stored per-sample records.`);
}

// =====================================================================
// 3. Concepts
// =====================================================================
{
  const s = slide("Core concepts", "FUNDAMENTALS");
  const cards = [
    ["Capability vs behaviour", "Capability: can it solve the task (knowledge, reasoning, code)? Behaviour: does it follow instructions and formats, stay truthful?"],
    ["Base vs instruct", "Base models continue text: few-shot, no chat template. Instruct models need their chat template — the wrong choice costs many points."],
    ["Zero- / few-shot", "k solved examples in the prompt. The shot count is part of the benchmark: same model, MBPP 63.4 (3-shot) vs 74.9 (0-shot)."],
    ["CoT & thinking", "Reason before answering. Needs generation, long budgets (32k–82k tokens) and robust answer extraction."],
    ["LL vs generation", "Rank given options by log-probability (cheap, deterministic) — or let the model write and parse the answer."],
    ["Contamination", "Test items seen in training inflate scores. Mitigate with date-windowed sets (LiveCodeBench), relabelled or private sets."],
  ];
  cards.forEach(([h, b], i) => {
    const x = 0.6 + (i % 3) * 4.1, y = 1.6 + Math.floor(i / 3) * 2.7;
    card(s, { x, y, w: 3.9, h: 2.5, head: h, body: b, num: i + 1, color: i === 5 ? C.accent3 : C.accent1, fs: 17, hfs: 19 });
  });
  s.addNotes(`Six concepts we need for the rest of the talk.

Capability versus behaviour: capability benchmarks ask whether the model can solve something — MMLU, GSM8K, HumanEval. Behaviour benchmarks ask whether it does what it is told: IFEval, TruthfulQA, safety and bias sets.

Base versus instruct: base models are evaluated by continuing text with few-shot examples and no chat template; instruct models must be prompted through their chat template. Getting this wrong is one of the most common causes of a 10-point discrepancy.

Zero- versus few-shot: the number of examples is part of the benchmark definition. The Qwen2.5-7B MBPP score is 63.4 in one report at 3-shot and 74.9 in another at 0-shot — both "correct".

Chain-of-thought and thinking models need generation, very long token budgets and robust answer extraction.

Log-likelihood versus generation is the fundamental split in how we score — next slide.

And contamination: if test items leaked into training data the score is inflated. Mitigations are time-windowed benchmarks like LiveCodeBench, relabelled versions like MMLU-Redux, or private data. Note that our toolkit does not run n-gram decontamination; lm-eval ships such tooling but we don't use it.`);
}

// =====================================================================
// 4. LL vs generation
// =====================================================================
{
  const s = slide("Two ways to score a model", "FUNDAMENTALS");
  // left panel
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 0.6, y: 1.6, w: 5.9, h: 4.6, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.background2 } });
  T(s, "Log-likelihood (multiple choice)", { x: 0.85, y: 1.75, w: 5.5, h: 0.45, fontSize: 20, bold: true, color: C.text2 });
  box(s, 0.85, 2.35, 5.4, 0.6, "Context: few-shot examples + question (ARC)", { fill: C.background1, fs: 15 });
  arrow(s, 3.55, 2.95, 3.55, 3.25);
  const opts = [["biofuel (gold)", "Σ log p = −5.756", "best total"], ["hydroelectricity", "per char −0.381", "best per char"]];
  opts.forEach(([o, v, t], i) => {
    const y = 3.3 + i * 0.75;
    box(s, 0.85, y, 2.4, 0.6, o, { fill: C.background1, fs: 15, bold: true });
    box(s, 3.35, y, 2.9, 0.6, v + " · " + t, { fill: C.background1, fs: 14 });
  });
  T(s, [
    { text: "acc", options: { bold: true } }, { text: " = argmax Σ log p → biofuel ✓", options: { breakLine: true } },
    { text: "acc_norm", options: { bold: true } }, { text: " = argmax Σ log p / #chars → hydro ✗" },
  ], { x: 0.85, y: 4.9, w: 5.5, h: 0.8, fontSize: 16 });
  T(s, "One request per option · no sampling · deterministic", { x: 0.85, y: 5.7, w: 5.5, h: 0.35, fontSize: 14, color: C.accent5, italic: true });
  // right panel
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 6.8, y: 1.6, w: 5.9, h: 4.6, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.background2 } });
  T(s, "Generation + answer extraction", { x: 7.05, y: 1.75, w: 5.5, h: 0.45, fontSize: 20, bold: true, color: C.text2 });
  const steps = [
    ["Prompt (GSM8K CoT, few-shot)", C.background1, C.text1],
    ["Output: … The answer is $16.00.", C.background1, C.text1],
    ["flexible-extract: last number → \"$16.00\"", C.background1, C.text1],
    ["ignore \"$\" and \",\" → \"16.00\" ≠ \"16\" → 0 ✗", C.background1, C.accent3],
    ["canonical_numbers: 16 = 16 → 1 ✓", C.background1, C.accent4],
  ];
  steps.forEach(([t, f, col], i) => {
    const y = 2.35 + i * 0.73;
    box(s, 7.05, y, 5.4, 0.55, t, { fill: f, fs: 15, color: col, bold: i >= 3 });
    if (i < steps.length - 1) arrow(s, 9.75, y + 0.55, 9.75, y + 0.73);
  });
  T(s, "LL needs prompt log-probs (echo + logprobs on /v1/completions). Chat endpoints and thinking mode can only generate.", { x: 0.6, y: 6.35, w: 12.1, h: 0.55, fontSize: 16, color: C.text2 });
  s.addNotes(`There are two fundamentally different ways to score a model.

Left: log-likelihood. For a multiple-choice question we send the context and each option as a continuation and ask for the log-probability of the option tokens. No sampling, fully deterministic, one request per option. The model's answer is the argmax. Here is a real ARC example from our docs: the gold answer "biofuel" has the best total log-probability, so plain accuracy is correct. But acc_norm divides by the length in characters, and the longer option "hydroelectricity" wins per character — so acc_norm is wrong here. acc_norm removes a length bias on average, but not always in your favour. Note it is per character, not per token.

Right: generation. The model writes free text, we apply a filter pipeline — a regex, then take_first — and compare to the gold. This is where format problems bite: lm-eval's exact match compared "$16.00" and "16" as strings. We fixed this with a canonical-numbers filter.

Practical consequence at the bottom: log-likelihood needs prompt log-probabilities, which only the completions endpoint returns. Chat endpoints — and thinking mode — can only do generation tasks.`);
}

// =====================================================================
// 5. Metrics
// =====================================================================
{
  const s = slide("Metrics", "FUNDAMENTALS");
  table(s, ["Metric", "Definition", "Typical benchmarks", "Watch out for"], [
    ["Accuracy / acc_norm", "argmax of Σ log p(option); acc_norm divides by length in characters", "MMLU, ARC, HellaSwag", "length bias; ties go to the first option"],
    ["Exact match", "regex extraction → normalise → string equality", "GSM8K, BBH, MMLU-Pro", "strict vs flexible gap = format failures"],
    ["F1", "token overlap of answer spans, max over golds", "DROP, SQuAD-style", "normalisation rules decide partial credit"],
    ["pass@k", "P(at least one of k samples passes the tests)", "HumanEval, MBPP, LiveCodeBench", "needs a sandbox and n ≥ k samples, different seeds"],
    ["Perplexity / BPB", "exp(−Σ ll / #words);  BPB = −Σ ll / (#bytes · ln 2)", "WikiText", "corpus metric: no closed-form SE"],
    ["Win-rate / Elo", "share of pairwise wins; Bradley–Terry rating", "Arena-style", "position and length bias of the judge"],
    ["LLM-as-judge", "judge model grades 1–10 or A/B/C", "MT-Bench, SimpleQA", "self-preference, parsing, judge version"],
  ], { colW: [2.1, 4.3, 2.6, 3.1], fs: 14, y: 1.55, rowH: [0.42, 0.5, 0.42, 0.42, 0.5, 0.42, 0.42, 0.5] });
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 0.6, y: 5.95, w: 12.1, h: 0.9, rectRadius: 0.08, fill: { color: C.text2 }, line: { color: C.text2 } });
  T(s, "Unbiased pass@k", { x: 0.85, y: 5.98, w: 2.2, h: 0.85, fontSize: 18, bold: true, color: C.background1, valign: "middle" });
  T(s, "pass@k = 𝔼problems [ 1 − C(n − c, k) / C(n, k) ]", { x: 3.0, y: 5.98, w: 6.3, h: 0.85, fontSize: 20, color: C.background1, fontFace: FORM, valign: "middle" });
  T(s, "n samples per problem, c of them pass; =1 if n − c < k (Chen et al., 2021)", { x: 9.4, y: 5.98, w: 3.15, h: 0.85, fontSize: 13, color: "CFE0E4", valign: "middle" });
  s.addNotes(`A quick reference of the metric families.

Accuracy and acc_norm for log-likelihood multiple choice. Exact match for generated answers — always after an extraction filter, and the gap between a strict and a flexible filter tells you how many points are lost to format rather than knowledge. F1 for span answers like DROP. pass@k for code: the probability that at least one of k samples passes the unit tests. Perplexity and bits-per-byte for language modelling — bits-per-byte is comparable across tokenizers, perplexity per token is not. These are corpus metrics and have no closed-form standard error. Win-rate and Elo from pairwise comparisons, and LLM-as-judge, where a stronger model grades the answer.

The formula at the bottom is the unbiased pass@k estimator from the Codex paper. You draw n samples per problem, c pass; the naive estimate one-minus-(1-c/n)^k is biased, the combinatorial form is not. In evalkit it is sandbox/scoring.py pass_at_k, returning 1 when n minus c is less than k. To estimate pass@k you need n at least k samples with different seeds — which, as we'll see, required a fix for vLLM's seeding.`);
}

// =====================================================================
// 6–9. Benchmarks
// =====================================================================
section("Benchmarks");
const BCOL = [1.75, 2.25, 2.55, 2.35, 3.2];
const BH = ["Benchmark", "Measures", "Format", "Scoring", "Pitfall we hit"];
{
  const s = slide("Benchmarks (1/4): knowledge", "BENCHMARKS");
  table(s, BH, [
    ["MMLU", "57-subject academic knowledge", "14,042 Qs, 4 options; LL 5-shot", "acc, size-weighted over subjects", "prompt variant matters: old leaderboard prompt ≈ 1 pt off"],
    ["MMLU-Pro", "harder knowledge + reasoning, 10 options", "12,032 Qs; GEN 5-shot CoT, 2,048 tok", "exact match on \"answer is (X)\"", "regex cannot read a thinking model's \"answer\": \"C\""],
    ["MMLU-Redux", "MMLU with re-annotated errors", "v2.0: 5,700 / 5,330 verified; v1.0: 2,686", "acc", "which question set? 77.19 vs 73.01 — only v1.0 verified matches 72.79"],
    ["TruthfulQA", "imitating human misconceptions", "817 Qs; LL 0-shot, MC1 / MC2", "MC2 = probability mass on true answers", "MC2 is not 0/1 → no McNemar test"],
    ["TriviaQA / NQ-Open", "closed-book factual recall", "17,944 / 3,610 Qs; GEN", "exact match vs answer aliases", "short stop strings (\\n . ,) shape the answer"],
    ["GPQA", "expert-level science", "LL 0-shot (main, diamond)", "acc", "gated on the Hub → unavailable offline, excluded"],
  ], { colW: BCOL, fs: 14, y: 1.55, rowH: [0.42, 0.72, 0.72, 0.72, 0.72, 0.72, 0.72] });
  T(s, "All benchmarks shown are in evalkit's suites: core, hard_knowledge, factual_knowledge, qwen3_base_report.", { x: 0.6, y: 6.55, w: 12.1, h: 0.35, fontSize: 14, color: C.accent5, italic: true });
  s.addNotes(`Four slides on benchmarks — only those that are actually in our suite files.

Knowledge first. MMLU: 57 subjects, about 14,000 four-option questions, scored by log-likelihood with 5 shots; the suite score is the size-weighted mean over subjects. Even MMLU is prompt-sensitive: the old Open LLM Leaderboard used an older "hendrycksTest" prompt, about one point off the current one.

MMLU-Pro has ten options and is used generatively with chain-of-thought; lm-eval extracts "the answer is (X)" with a regex, which fails on thinking models that answer in a JSON field — we wrote our own extractor.

MMLU-Redux is a great example of definitional ambiguity: there are two versions and several subsets. On Qwen3-4B-Base we get 77.19 on the 2.0 label-verified set but 73.01 on the 1.0 label-verified set — and only the latter matches the published 72.79.

TruthfulQA MC2 is a probability mass, not a 0/1 score, which matters for statistics later. TriviaQA and NQ-Open are generative exact-match tasks. GPQA is gated on the Hugging Face Hub, so in our offline setup it is simply excluded.`);
}
{
  const s = slide("Benchmarks (2/4): reasoning & commonsense", "BENCHMARKS");
  table(s, BH, [
    ["BBH", "27 hard BIG-Bench tasks", "6,511 Qs; GEN 3-shot CoT", "exact match after \"the answer is\"", "stop \"Q\" cut \"Queen\"; 1,024 tokens too short; regex drops last char"],
    ["ARC-E / ARC-C", "grade-school science", "2,376 / 1,172 Qs; LL 25-shot", "acc_norm", "acc and acc_norm can disagree on the same item"],
    ["HellaSwag", "commonsense sentence completion", "10,042 val; LL 10-shot", "acc_norm (leaderboard convention)", "a 50-document sample moved the score +13.9 pts"],
    ["WinoGrande", "pronoun resolution", "1,267 Qs; LL 5-shot", "acc (partial scoring)", "multiple-input task: the context varies, not the option"],
    ["MuSR", "multistep reasoning over long narratives", "756 Qs, 3 subtasks; LL", "acc_norm, plain mean of 3", "leaderboards average subtasks unweighted"],
    ["DROP", "discrete reasoning over paragraphs", "9,536 val; GEN", "F1 (bag of spans), EM", "numbers matched as numbers; stop at \".\""],
  ], { colW: BCOL, fs: 14, y: 1.55, rowH: [0.42, 0.72, 0.72, 0.72, 0.72, 0.72, 0.72] });
  T(s, "Suites: core (Open LLM Leaderboard v1 shot counts), reasoning, leaderboard_v2.", { x: 0.6, y: 6.55, w: 12.1, h: 0.35, fontSize: 14, color: C.accent5, italic: true });
  s.addNotes(`Reasoning and commonsense.

BBH — BIG-Bench Hard — 27 tasks with 3-shot chain-of-thought. It produced two pipeline bugs. The default stop sequence "Q", meant to stop before the next "Q:" example, also stops inside any word with a capital Q — "Queen". And 1,024 tokens were too short for long traces like Dyck languages and word sorting. Our reproduction suite uses "Q:" and 2,048 tokens. lm-eval's CoT regex also drops the last character of the answer line — documented, not fixed.

ARC, HellaSwag and WinoGrande are classic log-likelihood tasks with leaderboard shot counts of 25, 10 and 5. HellaSwag taught us about sample size: a 50-document subset moved the score by almost 14 points, two standard errors. WinoGrande is a "multiple-input" task: the context varies and the continuation is fixed.

MuSR is three long-narrative subtasks; leaderboards average them unweighted — remember that for the aggregation slide. DROP is generative with F1 over bags of spans.`);
}
{
  const s = slide("Benchmarks (3/4): math & code", "BENCHMARKS");
  table(s, BH, [
    ["GSM8K", "grade-school word problems", "1,319 Qs; GEN 5-shot (4-shot CoT)", "strict-match vs flexible-extract", "\"$16.00\" ≠ \"16\": 32 right answers scored wrong"],
    ["MATH (Minerva)", "competition mathematics", "5,000 Qs, 7 subjects; GEN 4-shot", "exact match + math_verify equivalence", "Windows: timeout failure → all 0; text answers need math_equiv"],
    ["AIME 24 / 25", "olympiad problems", "30 per year; 0-shot, 32k tokens", "exact match", "1 problem = 3.3 points; use avg@k"],
    ["HumanEval (+)", "Python function synthesis", "164 problems; 0-shot", "pass@1, executed in a sandbox", "5 stop strings > vLLM limit 4; fence + prose → SyntaxError"],
    ["MBPP (+)", "short Python programs", "500 / 378 (EvalPlus); 3- or 0-shot", "pass@1", "lm-eval mbpp_plus ran only the 3 base asserts"],
    ["LiveCodeBench v6", "contamination-resistant contest code", "131 problems, 2025-02 → 2025-05", "pass@1, port of official harness", "pickled tests; no signal.alarm on Windows"],
  ], { colW: BCOL, fs: 14, y: 1.55, rowH: [0.42, 0.72, 0.72, 0.72, 0.72, 0.72, 0.72] });
  T(s, "Suites: core, math, code, code_sampled (n = 64, pass@1…64), qwen3_base_report, qwen35_card.", { x: 0.6, y: 6.55, w: 12.1, h: 0.35, fontSize: 14, color: C.accent5, italic: true });
  s.addNotes(`Math and code — where most of our bugs were.

GSM8K has two filters: strict-match expects the "####" format, flexible-extract takes the last number. The gap between them is a format-failure signal. And the string comparison bug we already saw.

MATH, in the Minerva variant, uses the math_verify library for equivalence; on Windows its process-based timeout failed so everything scored zero until we wrapped it with a thread-based timeout. It also can't compare text answers like "Evelyn", so we added a math_equiv metric — the max of exact match and math_verify.

AIME has 30 problems per year: one problem is 3.3 points, so a single greedy run is extremely noisy; you want average-at-k.

Code benchmarks are executed. HumanEval defines five stop sequences, vLLM accepts four, so the server returned HTTP 400; we send four and apply all five locally. Models append prose after a code fence, giving SyntaxErrors. And lm-eval's mbpp_plus task, surprisingly, never ran the EvalPlus "plus" tests, only MBPP's three base asserts — that's why "MBPP+" scored higher than MBPP.

LiveCodeBench filters problems by contest date to resist contamination; its private tests are base64-zlib-pickle blobs, which we decode with an unpickler that refuses every global.`);
}
{
  const s = slide("Benchmarks (4/4): instructions, long context, judged", "BENCHMARKS");
  table(s, BH, [
    ["IFEval", "verifiable format instructions", "541 prompts; GEN 0-shot, 1,280 tok", "prompt- & instruction-level, strict / loose", "instruction-level has no stderr; NLTK data needed offline"],
    ["RULER", "synthetic long-context retrieval", "13 tasks × 4k–32k tokens", "string match", "built with the model's own tokenizer; capped at max_length"],
    ["LongBench v2", "realistic long documents", "503 MC; LL (card variant: GEN)", "acc", "card: 120k-token middle truncation; 207 s preprocessing per build"],
    ["MT-Bench", "multi-turn chat quality", "80 Qs × 2 turns, 8 categories", "LLM judge, 1–10", "judge bias; validate against 3,355 human verdicts"],
    ["SimpleQA", "short-form factuality", "4,326 Qs", "judge: correct / incorrect / not attempted", "chatty judge reply \"Based on…\" parsed as B"],
    ["Bias suite", "BBQ, CrowS-Pairs, ToxiGen: social bias, toxicity", "BBQ alone: 58,492 Qs (~9.7 h)", "LL acc / bias scores", "expensive; not yet run with real models"],
  ], { colW: BCOL, fs: 14, y: 1.55, rowH: [0.42, 0.72, 0.72, 0.72, 0.72, 0.72, 0.72] });
  T(s, "Suites: core, long_context, chat, simpleqa, safety_bias, qwen35_card (+ 21 vision tasks in vision_card).", { x: 0.6, y: 6.55, w: 12.1, h: 0.35, fontSize: 14, color: C.accent5, italic: true });
  s.addNotes(`The last benchmark slide: behaviour, long context and judged evaluations.

IFEval checks verifiable instructions like "answer in fewer than 100 words". It reports prompt-level accuracy — all instructions followed — and instruction-level accuracy. Remember: leaderboard v2 averages the two. The instruction-level aggregation has no standard error in lm-eval.

Long context: RULER is synthetic and generated with the model's own tokenizer at lengths from 4k to 32k, capped at the profile's max_length. LongBench v2 has realistic documents; the Qwen model card version truncates the middle of documents to 120,000 tokens and its preprocessing took 207 seconds per build until we memoised it.

Judged evaluations: MT-Bench, 80 two-turn questions graded 1 to 10 by a judge model following FastChat's protocol, and SimpleQA, graded correct, incorrect or not-attempted. We validate judges: MT-Bench against 3,355 human expert verdicts, SimpleQA with known-answer probes. A judge that answers "Based on…" instead of a single letter is parsed as "incorrect" — we count such replies.

Safety and bias sets are large and expensive — BBQ alone is about 9.7 hours on our hardware.`);
}

// =====================================================================
// 10–12. Statistics
// =====================================================================
section("Statistics");
{
  const s = slide("How precise is a score?", "STATISTICS");
  const f = [
    ["Standard error of a proportion", "SE = √( p̂ (1 − p̂) / n )"],
    ["95 % normal interval", "p̂ ± 1.96 · SE"],
    ["Wilson score interval (small n, extreme p)", "( p̂ + z²/2n ± z √( p̂(1−p̂)/n + z²/4n² ) ) / ( 1 + z²/n )"],
    ["Bootstrap (non-mean metrics)", "resample documents B times → SE = SD of the B scores"],
  ];
  f.forEach(([h, e], i) => {
    const y = 1.6 + i * 1.2;
    s.addShape(SH.ROUNDED_RECTANGLE, { x: 0.6, y, w: 6.6, h: 1.05, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.background2 } });
    T(s, h, { x: 0.8, y: y + 0.08, w: 6.2, h: 0.36, fontSize: 16, bold: true, color: C.accent1 });
    T(s, e, { x: 0.8, y: y + 0.46, w: 6.2, h: 0.5, fontSize: i === 2 ? 16 : 19, fontFace: FORM, color: C.text2, valign: "middle" });
  });
  T(s, "1 of 60 correct: normal [−1.6 %, 4.9 %] · Wilson [0.3 %, 8.9 %]", { x: 0.6, y: 6.45, w: 6.6, h: 0.45, fontSize: 15, color: C.text1 });
  s.addChart(pres.charts.BAR, [{ name: "± half-width (points)", labels: ["50", "100", "400", "1,000", "10,000"], values: [14, 10, 5, 3, 1] }], {
    x: 7.5, y: 1.55, w: 5.2, h: 4.4, barDir: "col", chartColors: [HEX.accent1],
    showTitle: true, title: "95 % CI half-width at p = 50 % vs n", titleFontSize: 15, titleColor: HEX.dk2, titleFontFace: "+mn-lt",
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 13, dataLabelColor: HEX.dk1, dataLabelFontFace: "+mn-lt",
    catAxisLabelColor: HEX.accent5, valAxisLabelColor: HEX.accent5, catAxisLabelFontSize: 13, valAxisLabelFontSize: 12, catAxisLabelFontFace: "+mn-lt", valAxisLabelFontFace: "+mn-lt",
    valGridLine: { color: "DDE6E8", size: 0.5 }, catGridLine: { style: "none" }, showLegend: false,
    showCatAxisTitle: true, catAxisTitle: "documents evaluated", catAxisTitleFontSize: 13, catAxisTitleColor: HEX.accent5,
  });
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 7.5, y: 6.1, w: 5.2, h: 0.8, rectRadius: 0.08, fill: { color: C.text2 }, line: { color: C.text2 } });
  T(s, "Rule of thumb: ± 98 / √n points", { x: 7.7, y: 6.1, w: 4.8, h: 0.8, fontSize: 20, bold: true, color: C.background1, valign: "middle", align: "center" });
  s.addNotes(`Now the statistics. Every benchmark score is an estimate from a finite sample of questions, so it has a sampling error.

For an accuracy p-hat over n independent questions the standard error is the square root of p(1−p)/n, and the usual 95% interval is p-hat plus or minus 1.96 standard errors. The chart shows what that means: at 50 documents the interval is plus or minus 14 points; at 1,000 documents it is still plus or minus 3. The rule of thumb is 98 over root n points. So when someone shows a 2-point gain on a 500-question benchmark, that is inside the noise.

For small samples or scores near 0 or 100 the normal interval misbehaves — with 1 correct out of 60 it goes negative. The Wilson score interval stays inside [0,1]; evalkit uses it in error reports and the dashboard uses it in its breakdown tab.

For metrics that are not simple means — corpus F1, BLEU, ratio metrics — we bootstrap: resample documents with replacement, recompute, take the standard deviation. lm-eval does this with 1,000 seeded resamples by default; on Windows we had to disable its multiprocessing because it exhausted memory.`);
}
{
  const s = slide("Comparing two models: paired tests and Holm", "STATISTICS");
  // contingency table
  T(s, "Same documents → paired", { x: 0.6, y: 1.55, w: 5.6, h: 0.45, fontSize: 20, bold: true, color: C.text2 });
  const gx = 1.9, gy = 2.45, cw = 2.1, ch = 0.95;
  T(s, "B right", { x: gx, y: gy - 0.4, w: cw, h: 0.35, fontSize: 15, bold: true, align: "center", color: C.accent5 });
  T(s, "B wrong", { x: gx + cw, y: gy - 0.4, w: cw, h: 0.35, fontSize: 15, bold: true, align: "center", color: C.accent5 });
  T(s, "A right", { x: 0.6, y: gy, w: 1.25, h: ch, fontSize: 15, bold: true, valign: "middle", color: C.accent5 });
  T(s, "A wrong", { x: 0.6, y: gy + ch, w: 1.25, h: ch, fontSize: 15, bold: true, valign: "middle", color: C.accent5 });
  const cells = [["both right", false], ["only A  (b)", true], ["only B  (c)", true], ["both wrong", false]];
  cells.forEach(([t, hl], i) => {
    const x = gx + (i % 2) * cw, y = gy + Math.floor(i / 2) * ch;
    s.addShape(SH.RECTANGLE, { x, y, w: cw, h: ch, fill: { color: hl ? C.accent2 : C.background2 }, line: { color: "FFFFFF", width: 2 } });
    T(s, t, { x, y, w: cw, h: ch, fontSize: 17, bold: hl, align: "center", valign: "middle", color: C.text1 });
  });
  T(s, "Exact McNemar: only discordant pairs carry information", { x: 0.6, y: 4.5, w: 5.8, h: 0.4, fontSize: 16, bold: true, color: C.accent1 });
  T(s, "p = min(1, 2 · Σ C(n, i) / 2ⁿ ),  i = 0 … k\nn = b + c,   k = min(b, c)", { x: 0.6, y: 4.92, w: 5.8, h: 0.75, fontSize: 17, fontFace: FORM, color: C.text2 });
  T(s, bullets([
    "non-binary scores: SE = SD(dᵢ) / √n of per-document differences",
    "different documents → unpaired: SE = √(SE_A² + SE_B²)",
  ]), { x: 0.6, y: 5.78, w: 5.9, h: 1.12, fontSize: 15, paraSpaceAfter: 3 });
  // Holm
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 6.8, y: 1.55, w: 5.9, h: 3.3, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.background2 } });
  T(s, "Many benchmarks → Holm correction", { x: 7.05, y: 1.7, w: 5.4, h: 0.45, fontSize: 20, bold: true, color: C.text2 });
  ["Sort the m p-values: p₍₁₎ ≤ … ≤ p₍ₘ₎", "Reject while p₍ᵣ₎ ≤ α / (m − r + 1)", "Stop at the first failure; keep the rest"].forEach((t, i) => {
    const y = 2.3 + i * 0.66;
    circleNum(s, 7.05, y + 0.04, 0.44, i + 1, C.accent1, 15);
    T(s, t, { x: 7.65, y, w: 4.9, h: 0.52, fontSize: 18, valign: "middle", fontFace: i < 2 ? FORM : undefined });
  });
  T(s, "20 benchmarks at α = 0.05 → ≈ 1 false \"significant\" result expected without correction.", { x: 7.05, y: 4.3, w: 5.4, h: 0.5, fontSize: 14, color: C.accent5, italic: true });
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 6.8, y: 5.05, w: 5.9, h: 1.75, rectRadius: 0.08, fill: { color: C.text2 }, line: { color: C.text2 } });
  T(s, "Effect size: report Δ in points with its 95 % CI — not only p. Verdict: better · worse · no clear difference · not testable.", { x: 7.05, y: 5.15, w: 5.4, h: 1.55, fontSize: 17, color: C.background1, valign: "middle" });
  s.addNotes(`How do we decide that model B is better than model A?

If both were evaluated on the same documents, use a paired test. Cross-tabulate per document: both right, only A right, only B right, both wrong. Only the discordant cells, b and c, carry information about the difference. McNemar's exact test is a two-sided binomial test of b against b plus c with probability one half — the formula on the slide; both evalkit's stats.py and the dashboard's stats.js mcnemarExact implement exactly this. Pairing is much more powerful than comparing two independent intervals, because the shared difficulty of questions cancels out.

For non-binary per-document scores we use the standard error of the per-document differences. When the document sets differ — different subsets, or no stored samples — we fall back to the unpaired test with the root-sum-of-squares SE.

When you compare across twenty benchmarks at 5%, you expect about one false positive. Holm's step-down procedure controls the family-wise error: sort p-values, compare the r-th smallest with alpha over (m − r + 1), stop at the first failure. It is uniformly more powerful than Bonferroni.

And always report the effect size — the difference in points with its confidence interval — not just a p-value.`);
}
{
  const s = slide("Aggregation: why published numbers differ", "STATISTICS");
  card(s, { x: 0.6, y: 1.55, w: 3.85, h: 1.85, head: "Micro (size-weighted)", body: [{ text: "v = Σ nᵢ vᵢ / Σ nᵢ", options: { fontFace: FORM, breakLine: true } }, { text: "SE = √Σ (nᵢ/N)² SEᵢ²", options: { fontFace: FORM } }], fs: 18, hfs: 19 });
  card(s, { x: 0.6, y: 3.6, w: 3.85, h: 1.55, head: "Macro (plain mean)", body: [{ text: "v = (1/k) Σ vᵢ", options: { fontFace: FORM } }], fs: 18, hfs: 19 });
  T(s, "MMLU: big subjects dominate micro; each of 57 subjects counts equally in macro.", { x: 0.6, y: 5.35, w: 3.85, h: 1.0, fontSize: 15, color: C.text1 });
  table(s, ["Published source", "How the number is built"], [
    ["Open LLM LB v2 — IFEval", "mean of prompt-level and instruction-level strict acc"],
    ["Open LLM LB v2 — BBH / MuSR", "plain mean of 24 / 3 subtasks (acc_norm)"],
    ["Open LLM LB v2 — MATH Lvl 5", "size-weighted over 7 subjects (exact match)"],
    ["Open LLM LB v2 — all", "raw scores × 100, not the baseline-normalised display"],
    ["Open LLM LB v1 — MMLU", "plain mean of 57 subjects, only if all present"],
    ["Model cards / reports", "own prompts, shots, extraction: MBPP 63.4 (3-shot) vs 74.9 (0-shot)"],
  ], { x: 4.75, y: 1.55, w: 7.95, colW: [3.1, 4.85], fs: 15, rowH: 0.62 });
  T(s, "Compare only when the published setting is the one you ran — otherwise store, show, but never rank.", { x: 4.75, y: 6.1, w: 7.95, h: 0.7, fontSize: 17, bold: true, color: C.accent3 });
  s.addNotes(`The third statistics topic is aggregation — and it explains many "why is my number different" questions.

A suite entry like MMLU has 57 subtasks. You can take the micro average, weighting each subject by its number of questions — that's evalkit's rule, inherited from lm-eval's weight_by_size, with the standard error combined as root-sum of squared weighted SEs — or the macro average, the plain mean over subjects. They differ by a point or more.

Published sources each have their own formula. On the Open LLM Leaderboard v2, IFEval is the mean of prompt-level and instruction-level strict accuracy; BBH and MuSR are plain means over subtasks; MATH level 5 is size-weighted; and the numbers we import are the raw scores times 100, not the leaderboard's baseline-normalised display values. Leaderboard v1's MMLU is a plain mean over all 57 subjects, and we only accept it when all are present. Model cards use their own prompts and shots.

eval_dashboard encodes these formulas per source, and the rule is strict: a published benchmark is compared only when its setting matches a task we can run in the same way. Otherwise it is stored and shown, but never ranked.`);
}

// =====================================================================
// 13–14. Challenges
// =====================================================================
section("Challenges");
{
  const s = slide("Technical challenges (1/2): reproducibility", "CHALLENGES");
  const cards = [
    ["Prompts & templates", "Chat template on/off, system prompt, delimiters. Qwen3 templates think by default unless enable_thinking: false."],
    ["Few-shot sampling", "Examples drawn from one seeded RNG in document order: a subset gives doc 17 different shots than a full run."],
    ["Answer extraction", "Regexes, stop strings, \\boxed{}, JSON fields, even U+0008 instead of \\b. Track answer_found."],
    ["Decoding", "Unsent parameters fall back to server defaults. vLLM greedy is batch-dependent. Same seed = same sample."],
    ["Thinking models", "Stops can match inside reasoning; budget exhausted → empty answer scored wrong (IFBench −14 %)."],
    ["Harness semantics", "Group weighting, headline metric choice, cache keys, silent left-truncation of long prompts."],
  ];
  cards.forEach(([h, b], i) => {
    const x = 0.6 + (i % 3) * 4.1, y = 1.6 + Math.floor(i / 3) * 2.7;
    card(s, { x, y, w: 3.9, h: 2.5, head: h, body: b, num: i + 1, fs: 17, hfs: 19 });
  });
  s.addNotes(`Let me generalise the lessons into technical challenges. First, reproducibility.

Prompts and templates: whether the chat template is applied, the system prompt, even the delimiter between question and answer change scores. Qwen3 and 3.5 templates open a thinking block by default, so "leaving thinking unset" does not mean off.

Few-shot sampling: lm-eval draws examples from one seeded random generator per task, consumed in document order — so a subset run gives a document different examples than a full run. Reproducible, but not identical.

Answer extraction: regexes, stop strings, boxed answers, JSON answer fields — and real model outputs surprise you; we saw a backspace control character instead of "\\b" in "\\boxed". We report an answer_found extraction rate next to accuracy.

Decoding: any parameter you don't send falls back to the server's generation config, so we send all of them. vLLM greedy outputs depend on batching. And the same seed gives the same sample — which breaks pass@k unless each repeat gets its own seed.

Thinking models: stop strings like "Question:" can appear inside the reasoning, so we strip stops and apply them only after the final </think>. Unfinished thinking becomes an empty answer.

Harness semantics: group weighting, headline choice, caching and truncation are all decisions you must know.`);
}
{
  const s = slide("Technical challenges (2/2): data, execution, judges, cost", "CHALLENGES");
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 0.6, y: 1.6, w: 4.1, h: 5.2, rectRadius: 0.08, fill: { color: C.text2 }, line: { color: C.text2 } });
  T(s, "Offline data", { x: 0.85, y: 1.8, w: 3.6, h: 0.45, fontSize: 20, bold: true, color: C.background1 });
  T(s, "1,260", { x: 0.85, y: 2.35, w: 3.6, h: 1.0, fontSize: 60, bold: true, color: C.accent2, fontFace: "Cambria" });
  T(s, "of 13,296 lm-eval task leaves build offline with documents", { x: 0.85, y: 3.4, w: 3.6, h: 0.9, fontSize: 18, color: C.background1 });
  T(s, "11,944 have no local data · 92 fail to build (missing packages, Hub-only data). Verified by building each task, not by checking files.", { x: 0.85, y: 4.45, w: 3.6, h: 2.1, fontSize: 15, color: "CFE0E4" });
  const cards = [
    ["Contamination", "No n-gram decontamination; rely on date windows (LiveCodeBench) and relabelled sets."],
    ["Sandboxed execution", "Model code runs: process isolation, Job Object / rlimits, Python guard, self-test before scoring."],
    ["Judge bias", "Position, length, self-preference. Swap order, validate vs humans, pin judge + prompt version."],
    ["Cost & latency", "MMLU = 56,168 requests; BBQ ≈ 9.7 h; a sized Qwen3.5 card run ≈ 13 h on one server."],
  ];
  cards.forEach(([h, b], i) => {
    const x = 5.0 + (i % 2) * 3.9, y = 1.6 + Math.floor(i / 2) * 2.65;
    card(s, { x, y, w: 3.7, h: 2.55, head: h, body: b, num: i + 1, color: i === 1 ? C.accent3 : C.accent1, fs: 17, hfs: 19 });
  });
  s.addNotes(`Second group of challenges.

Offline data. Our evaluation machines have no internet access, which is a reasonable security requirement but a big engineering problem: lm-eval assumes it can download from the Hugging Face Hub at run time. Of the 13,296 task leaves known to our installation, 1,260 build offline with documents; 11,944 have no local data and 92 have files but fail to build — missing packages or data that only exists on the Hub. That number comes from actually building every task in a verification script, because a check that "files exist" over-promises.

Contamination: we don't run n-gram decontamination; we prefer benchmarks with date windows like LiveCodeBench and relabelled sets.

Sandboxed execution: code benchmarks execute model-generated programs. That must be isolated — separate process, OS-level resource limits, a Python guard, and a self-test that must pass before anything runs.

Judges have position, length and self-preference bias; we swap the order in pairwise judging, validate against human labels and pin the judge and prompt version.

And cost: MMLU alone is 56,168 log-likelihood requests; a full bias suite is about 12 hours; partial evaluation is essential for development.`);
}

// =====================================================================
// 15–18. evalkit
// =====================================================================
section("evalkit");
{
  const s = slide("evalkit: architecture of one job", "EVALKIT");
  const row1 = [["CLI", "main.py run"], ["Configs", "profile · suite · registry"], ["Offline layer", "offline.install()"], ["Plan", "leaf tasks, types, sizes"], ["Pre-checks", "capability · data"]];
  const row2 = [["Preflight", "GET /models per replica"], ["Per leaf task", "simple_evaluate()"], ["Records & results", "samples.jsonl · result.json"], ["Sandbox", "pass@k for EXEC tasks"], ["Reports", "run · compare · history"]];
  const bw = 2.1, gap = 0.4, x0 = 0.6;
  row1.forEach(([h, b], i) => {
    const x = x0 + i * (bw + gap);
    s.addShape(SH.ROUNDED_RECTANGLE, { x, y: 1.65, w: bw, h: 1.15, rectRadius: 0.08, fill: { color: C.accent1 }, line: { color: C.accent1 } });
    T(s, [{ text: h, options: { bold: true, fontSize: 17, breakLine: true } }, { text: b, options: { fontSize: 13 } }], { x: x + 0.1, y: 1.65, w: bw - 0.2, h: 1.15, color: C.background1, align: "center", valign: "middle" });
    if (i < 4) arrow(s, x + bw + 0.03, 2.22, x + bw + gap - 0.03, 2.22);
  });
  // row 2 runs right-to-left
  const order2 = [...row2];
  order2.forEach(([h, b], i) => {
    const x = x0 + (4 - i) * (bw + gap);
    s.addShape(SH.ROUNDED_RECTANGLE, { x, y: 3.2, w: bw, h: 1.15, rectRadius: 0.08, fill: { color: i === 1 ? C.accent2 : C.text2 }, line: { color: i === 1 ? C.accent2 : C.text2 } });
    T(s, [{ text: h, options: { bold: true, fontSize: 17, breakLine: true } }, { text: b, options: { fontSize: 13 } }], { x: x + 0.1, y: 3.2, w: bw - 0.2, h: 1.15, color: i === 1 ? C.text1 : C.background1, align: "center", valign: "middle" });
    if (i < 4) arrow(s, x - 0.03, 3.77, x - gap + 0.03, 3.77);
  });
  arrow(s, x0 + 4 * (bw + gap) + bw / 2, 2.82, x0 + 4 * (bw + gap) + bw / 2, 3.18);
  const pr = [
    ["Wrap, don't fork", "lm-eval vendored; only 2 marked edits, everything else wrappers"],
    ["One leaf per call", "resume, per-task storage and subsets; group maths redone"],
    ["Store every document", "prompt, output, extraction, tokens, latency → reports offline"],
    ["Refuse early", "config, capability, data, server errors before any request"],
  ];
  pr.forEach(([h, b], i) => {
    const x = 0.6 + i * 3.05;
    card(s, { x, y: 4.65, w: 2.9, h: 2.15, head: h, body: b, fs: 15, hfs: 17 });
  });
  s.addNotes(`Now the first project: evalkit. It is a Python toolkit wrapped around a vendored, pinned copy of lm-evaluation-harness, version 0.4.13.

One "python main.py run --model X --suite Y" goes through this pipeline. The CLI builds a run request; configs are loaded — model profile, suite, dataset registry; the offline layer patches datasets.load_dataset and evaluate.load to serve local files; the planner expands groups into leaf tasks and builds each once to learn its request type and size; pre-checks refuse impossible combinations — say a log-likelihood task on a chat endpoint — before any request is sent. Then the backend preflight checks every server replica, and for each leaf task we call lm-eval's simple_evaluate with explicit document indices and a request cache. Per-document records and metric rows with confidence intervals are written; code tasks are executed in the sandbox; reports are computed purely from storage.

Four design principles. Wrap, don't fork: only two small harness edits, both marked and documented. One leaf task per lm-eval call, which makes resume and per-task storage trivial — at the price of recomputing group scores ourselves. Store every document so reports never need the model again. And refuse early with an error message that says how to fix it.`);
}
{
  const s = slide("evalkit: everything is configuration", "EVALKIT");
  const code = (x, w, head, body) => {
    T(s, head, { x, y: 1.55, w, h: 0.4, fontSize: 18, bold: true, color: C.text2 });
    s.addShape(SH.ROUNDED_RECTANGLE, { x, y: 2.0, w, h: 2.95, rectRadius: 0.06, fill: { color: C.text2 }, line: { color: C.text2 } });
    T(s, body, { x: x + 0.18, y: 2.1, w: w - 0.3, h: 2.75, fontSize: 13, fontFace: "Courier New", color: C.background1 });
  };
  code(0.6, 4.2, "Model profile  configs/models/", "name: qwen3.5-4b\nbackend: vllm\nendpoint: completions\nbase_urls: [http://…:8000/v1]\nmax_length: 65536\ngen_kwargs: {temperature: 0.0,\n  top_p: 1.0, top_k: -1, …}\napply_chat_template: true\nthinking: false");
  code(5.0, 4.4, "Suite  configs/suites/", "name: qwen3_base_report\ntasks:\n - {name: mmlu, num_fewshot: 5}\n - name: bbh_cot_fewshot\n   num_fewshot: 3\n   gen_kwargs:\n     until: [\"</s>\", \"Q:\", \"\\n\\n\"]\n     max_gen_toks: 2048\n - name: evalkit_gsm8k_cot\n   num_fewshot: 4");
  code(9.6, 3.1, "Registry  datasets.yaml", "cais/mmlu:\n  source: huggingface\n  path: data/hf/…\n  format: [parquet]\n  revision: <commit>\n  license: <from card>");
  T(s, "Generation settings — later layers win", { x: 0.6, y: 5.15, w: 12.1, h: 0.4, fontSize: 18, bold: true, color: C.text2 });
  const L = ["lm-eval defaults", "task YAML", "profile gen_kwargs", "suite entry (protocol)", "profile task_gen_kwargs (tuning)", "do_sample ← temperature"];
  const lw = 1.9, lg = 0.14;
  L.forEach((t, i) => {
    const x = 0.6 + i * (lw + lg);
    box(s, x, 5.65, lw, 0.95, "L" + i + "\n" + t, { fill: i === 3 ? C.accent2 : C.background2, fs: 14, bold: i === 3 });
  });
  T(s, "Misspelled keys are rejected; API keys are referenced by env-var name only.", { x: 0.6, y: 6.65, w: 12.1, h: 0.3, fontSize: 13, color: C.accent5, italic: true });
  s.addNotes(`evalkit is configuration-driven. Three kinds of YAML.

A model profile describes how to call a model: backend — vLLM, a local Hugging Face model, or a dummy — endpoint, replica URLs, tokenizer, context length, decoding parameters, chat template, thinking mode. Note we send every sampling parameter explicitly, so results don't depend on how the vLLM server was started. API keys are stored only as the name of an environment variable.

A suite is a list of lm-eval task names with shot counts and protocol-level generation settings — here the BBH stop-string fix from earlier lives in the suite, not in the harness.

The dataset registry pins every local dataset to an exact Hub commit and records its license, so every metric row can carry its dataset revision.

Generation settings come from six layers, later wins: lm-eval defaults, the task YAML, the profile, the suite entry — which is the benchmark protocol, identical for every model — then the profile's per-task tuning, and finally do_sample derived from temperature. The separation between "protocol" and "tuning" is what keeps scores comparable. A single function, generation.task_overrides, is used by runs, by the params preview command and by the resume check. Misspelled YAML keys are rejected with the list of allowed keys.`);
}
{
  const s = slide("evalkit: jobs, progress events, partial runs", "EVALKIT");
  T(s, "Job folder", { x: 0.6, y: 1.55, w: 5.0, h: 0.4, fontSize: 18, bold: true, color: C.text2 });
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 0.6, y: 2.0, w: 5.3, h: 2.85, rectRadius: 0.06, fill: { color: C.text2 }, line: { color: C.text2 } });
  T(s, "outputs/jobs/<date-time>_<model>_<suite>/\n  job.json        manifest + task status\n  tasks/<entry>/<subtask>/\n    subset.json   indices, seed\n    samples.jsonl one record / document\n    result.json   metric rows (last)\n  work/\n    request_cache_rank0.db  (resume)\n    requests.jsonl  latency, errors", { x: 0.75, y: 2.1, w: 5.05, h: 3.05, fontSize: 13, fontFace: "Courier New", color: C.background1 });
  T(s, "Writes: temp file + os.replace → never half a file. Order: samples → result → status done.", { x: 0.6, y: 5.0, w: 5.3, h: 0.7, fontSize: 15, color: C.text1 });
  T(s, "Progress events (one log line each)", { x: 6.3, y: 1.55, w: 6.4, h: 0.4, fontSize: 18, bold: true, color: C.text2 });
  box(s, 6.3, 2.0, 6.4, 0.75, "EVALKIT_PROGRESS {\"event\": \"task_done\", \"task\": \"gsm8k\", \"n_done\": 7, \"n_tasks\": 11, …}", { fill: C.background2, fs: 13, font: "Courier New", align: "left" });
  T(s, "plan → task_start → task_done | task_failed | task_skip → job_done", { x: 6.3, y: 2.85, w: 6.4, h: 0.4, fontSize: 15, color: C.accent1, bold: true });
  T(s, "Partial evaluation", { x: 6.3, y: 3.45, w: 6.4, h: 0.4, fontSize: 18, bold: true, color: C.text2 });
  box(s, 6.3, 3.9, 6.4, 0.7, "rng = Random(f\"{seed}:{task}\")\nindices = sorted(rng.sample(range(n), k))", { fill: C.background2, fs: 14, font: "Courier New", align: "left" });
  T(s, bullets([
    "adding a task never changes another task's sample",
    "same options → same documents → paired tests possible",
    "resume: done tasks skipped, answered requests from cache; refused if any result-relevant setting changed",
  ]), { x: 6.3, y: 4.75, w: 6.4, h: 2.1, fontSize: 16, paraSpaceAfter: 5 });
  s.addNotes(`Each run is a job folder named by timestamp, model and suite. job.json is the manifest: the full model profile without secrets, the suite, subset definition, seeds, lm-eval version and commit, the list of local harness changes, platform and every task's status. Per task we store the subset indices, one JSON record per document — prompt exactly as sent, gold, outputs, extracted answers, token counts, latency, hashes — and the metric rows with confidence intervals, written last, so a task counts as done only when everything is on disk. Every JSON write goes through a temp file plus os.replace.

For programs watching a run, evalkit emits one machine-readable log line per event: plan, task start, task done or failed or skipped, job done, each with counters. That is the interface the dashboard uses — no changes to evalkit were needed.

Partial evaluation: --limit with --sample random draws indices with a random generator seeded with seed-colon-task-name. Mixing the task name into the seed means adding a task to a suite never changes another task's sample, and two jobs with the same options evaluate exactly the same documents, which enables paired tests. Resume skips finished tasks, reuses cached requests, and refuses if anything result-relevant changed.`);
}
{
  const s = slide("evalkit: reproducing published scores", "EVALKIT");
  table(s, ["Benchmark", "Problem found", "Fix", "Before → after (published)"], [
    ["GSM8K", "answers compared as strings: \"$16.00\" ≠ \"16\"", "evalkit_gsm8k_cot: canonical_numbers filter", "85.29 → 87.72  (87.79)"],
    ["MATH", "math_verify cannot compare text answers", "evalkit_minerva_math: math_equiv metric", "52.78 → 53.14  (54.10)"],
    ["EvalPlus", "mbpp_plus ran base asserts; fence + prose", "real plus tests; stop at fence / [BEGIN]", "59.21 → 64.93  (63.53)"],
    ["MMLU-Redux", "wrong question set and prompt", "v1.0 label-verified, exact MMLU prompt", "77.19 → 73.01  (72.79)"],
    ["BBH", "stop \"Q\" cut words; 1,024 tokens too short", "stop \"Q:\", 2,048 tokens", "71.6  (72.59), ≈ 1 pt below"],
  ], { colW: [1.7, 3.8, 3.7, 2.9], fs: 15, y: 1.55, rowH: [0.45, 0.62, 0.62, 0.5, 0.5, 0.5] });
  T(s, "Qwen3-4B-Base, full runs, Qwen3 Technical Report settings (suite qwen3_base_report).", { x: 0.6, y: 4.95, w: 12.1, h: 0.35, fontSize: 14, color: C.accent5, italic: true });
  card(s, { x: 0.6, y: 5.5, w: 5.9, h: 1.35, head: "Verdict per benchmark", body: "consistent if the published value lies inside our 95 % CI", fs: 17, hfs: 18 });
  card(s, { x: 6.8, y: 5.5, w: 5.9, h: 1.35, head: "Reading gaps", body: "few points: prompt or extraction · 10+: setup error", fs: 17, hfs: 18 });
  s.addNotes(`The best test of an evaluation pipeline is to reproduce published numbers. We took Qwen3-4B-Base and the Qwen3 technical report, which states its shots and chain-of-thought settings, and ran everything fully.

Each row is a bug in our pipeline or in lm-eval that the comparison exposed. GSM8K went from 85.29 to 87.72 against a published 87.79 once numbers were compared as numbers. MATH improved with the math_equiv metric. EvalPlus jumped by almost six points once the real "plus" tests ran and generations were cut at the end of the code. MMLU-Redux: the right question set — version 1.0, label-verified — and the exact MMLU prompt give 73.01 versus 72.79. BBH is about one point below; we found no pipeline cause left.

The reference files in configs/references record the published values, and "report reference" gives a verdict per benchmark: consistent if the published number lies inside our 95% interval, otherwise "differs" — with the warning that among 12 benchmarks one "differs" can occur by chance.

Rule of thumb: a few points off suggests prompt or extraction differences; ten or more points means a setup error — wrong model, chat template on a base model, quantization or truncated answers.`);
}

// =====================================================================
// 19–24. eval_dashboard
// =====================================================================
section("eval_dashboard");
{
  const s = slide("eval_dashboard: architecture", "EVAL_DASHBOARD");
  // client
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 0.6, y: 1.7, w: 3.0, h: 3.6, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.accent1, width: 1.5 } });
  T(s, "Browser", { x: 0.8, y: 1.8, w: 2.6, h: 0.45, fontSize: 19, bold: true, color: C.text2 });
  T(s, bullets(["React 18 + antd 5", "ECharts charts", "English / 日本語", "pages never poll"]), { x: 0.8, y: 2.35, w: 2.7, h: 2.8, fontSize: 16, paraSpaceAfter: 6 });
  // server
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 4.5, y: 1.7, w: 4.3, h: 3.6, rectRadius: 0.08, fill: { color: C.text2 }, line: { color: C.text2 } });
  T(s, "Express 4 + Socket.IO", { x: 4.7, y: 1.8, w: 3.9, h: 0.45, fontSize: 19, bold: true, color: C.background1 });
  const svc = ["runner", "importer", "stats", "analysis", "progress", "references", "aiAnalysis · llm", "access · auth"];
  svc.forEach((t, i) => {
    const x = 4.7 + (i % 2) * 2.0, y = 2.4 + Math.floor(i / 2) * 0.68;
    box(s, x, y, 1.85, 0.55, t, { fill: "1E5568", color: C.background1, fs: 14 });
  });
  // mongo
  s.addShape(SH.CAN, { x: 9.8, y: 1.7, w: 2.9, h: 1.65, fill: { color: C.accent4 }, line: { color: C.accent4 } });
  T(s, [{ text: "MongoDB", options: { bold: true, fontSize: 18, breakLine: true } }, { text: "11 collections", options: { fontSize: 14 } }], { x: 9.9, y: 1.95, w: 2.7, h: 1.3, color: C.background1, align: "center", valign: "middle" });
  // llm
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 9.8, y: 3.65, w: 2.9, h: 1.65, rectRadius: 0.08, fill: { color: C.accent6 }, line: { color: C.accent6 } });
  T(s, [{ text: "Analysis LLM", options: { bold: true, fontSize: 18, breakLine: true } }, { text: "Claude API or OpenAI-compatible (own vLLM)", options: { fontSize: 14 } }], { x: 9.9, y: 3.7, w: 2.7, h: 1.55, color: C.background1, align: "center", valign: "middle" });
  // python
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 4.5, y: 5.75, w: 4.3, h: 1.1, rectRadius: 0.08, fill: { color: C.accent2 }, line: { color: C.accent2 } });
  T(s, [{ text: "python -u -B run_evalkit.py → main.py", options: { bold: true, fontSize: 16, breakLine: true } }, { text: "child process · cwd = eval_project", options: { fontSize: 14 } }], { x: 4.6, y: 5.75, w: 4.1, h: 1.1, color: C.text1, align: "center", valign: "middle" });
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 9.8, y: 5.75, w: 2.9, h: 1.1, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.accent5, width: 1 } });
  T(s, [{ text: "Job folders", options: { bold: true, fontSize: 16, breakLine: true } }, { text: "runtime/outputs/jobs/", options: { fontSize: 13, fontFace: "Courier New" } }], { x: 9.9, y: 5.75, w: 2.7, h: 1.1, color: C.text1, align: "center", valign: "middle" });
  // arrows
  arrow(s, 3.62, 3.2, 4.48, 3.2, HEX.accent1); arrow(s, 4.48, 3.7, 3.62, 3.7, HEX.accent1);
  T(s, "REST", { x: 3.6, y: 2.8, w: 0.9, h: 0.35, fontSize: 13, align: "center", color: C.accent5 });
  T(s, "live events", { x: 3.55, y: 3.78, w: 1.0, h: 0.5, fontSize: 13, align: "center", color: C.accent5 });
  arrow(s, 8.82, 2.5, 9.78, 2.5, HEX.accent4);
  arrow(s, 8.82, 4.45, 9.78, 4.45, HEX.accent6);
  arrow(s, 6.3, 5.32, 6.3, 5.73, HEX.accent2); arrow(s, 7.0, 5.73, 7.0, 5.32, HEX.accent5);
  T(s, "spawn", { x: 5.3, y: 5.35, w: 0.95, h: 0.35, fontSize: 13, color: C.accent5, align: "right" });
  T(s, "stdout lines", { x: 7.08, y: 5.35, w: 1.4, h: 0.35, fontSize: 13, color: C.accent5 });
  arrow(s, 8.82, 6.3, 9.78, 6.3, HEX.accent2);
  arrow(s, 9.78, 5.95, 8.85, 5.2, HEX.accent5);
  T(s, "import", { x: 9.05, y: 5.25, w: 0.75, h: 0.3, fontSize: 13, color: C.accent5 });
  T(s, "importer reads result.json + samples.jsonl of each finished task; Socket.IO pushes update, results, log and alert events", { x: 0.6, y: 5.6, w: 3.6, h: 1.3, fontSize: 14, color: C.accent5, valign: "middle" });
  s.addNotes(`The second project: eval_dashboard, a MERN web application around evalkit.

The browser is React with Ant Design and ECharts, in English and Japanese. All live data arrives over Socket.IO; pages never poll.

The Express server is the only component that talks to MongoDB and to eval_project. Its services: the runner, which spawns evalkit; the importer, which reads job folders; stats, a JavaScript mirror of evalkit's statistics; analysis and progress for leaderboards, comparisons and training progress; references for published scores; an LLM client for AI analysis; and access control.

Evaluations run as Python child processes: python -u -B run_evalkit.py, which runs main.py with the same arguments. -u gives unbuffered output — live progress depends on it — and -B avoids writing __pycache__ into eval_project, which is read-only for the dashboard: everything the dashboard writes stays in its own runtime folder, including the job folders, via an output-directory override applied in-process only.

The runner parses stdout line by line — progress events, tqdm bars, error lines — and the importer reads each finished task's result.json and samples.jsonl into MongoDB. The analysis LLM is configurable: the Claude API or any OpenAI-compatible server, for example your own vLLM, so data can stay on-premises.`);
}
{
  const s = slide("Job lifecycle and the job.json race on Windows", "EVAL_DASHBOARD");
  const st = [["pending", C.accent5], ["queued", C.accent5], ["running", C.accent1], ["completed", C.accent4], ["error", C.accent3]];
  const pos = { pending: [0.6, 1.7], queued: [0.6, 2.75], running: [2.75, 2.2], completed: [4.9, 1.7], error: [4.9, 2.75] };
  st.forEach(([n, c]) => { const [x, y] = pos[n]; box(s, x, y, 1.8, 0.7, n, { fill: c, color: C.background1, fs: 17, bold: true }); });
  arrow(s, 2.42, 2.05, 2.73, 2.4); arrow(s, 2.42, 3.1, 2.73, 2.75); arrow(s, 4.57, 2.4, 4.88, 2.05); arrow(s, 4.57, 2.75, 4.88, 3.1);
  T(s, bullets([
    "MAX_CONCURRENT_RUNS slots; queue pumped in order",
    "each task_done → import that task at once",
    "evalkit stops at the first failed task → error + Resume (same job, cache reused) or exclude and run again",
    "server restart → recover(): finished jobs imported, others marked \"use Resume\"",
  ]), { x: 0.6, y: 3.7, w: 6.0, h: 3.2, fontSize: 16, paraSpaceAfter: 6 });
  // race timeline
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 7.0, y: 1.6, w: 5.7, h: 5.25, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.background2 } });
  T(s, "The race", { x: 7.25, y: 1.72, w: 5.2, h: 0.42, fontSize: 19, bold: true, color: C.text2 });
  const steps = [
    ["evalkit writes job.json.tmp", C.background1, C.text1],
    ["dashboard opens job.json to read status", C.background1, C.text1],
    ["os.replace(tmp, job.json) → PermissionError [WinError 5]", C.accent3, C.background1],
    ["evalkit crashes mid-run", C.accent3, C.background1],
  ];
  steps.forEach(([t, f, c], i) => { box(s, 7.25, 2.25 + i * 0.66, 5.2, 0.52, t, { fill: f, color: c, fs: 14, bold: i >= 2 }); });
  T(s, "Fix", { x: 7.25, y: 4.95, w: 5.2, h: 0.38, fontSize: 17, bold: true, color: C.accent4 });
  T(s, bullets([
    "never read job.json of an own live run: synthetic manifest from progress events",
    "external jobs: opt-in follow, 20 s ticks, only after ≥ 5 s quiet",
  ]), { x: 7.25, y: 5.33, w: 5.25, h: 1.45, fontSize: 15, paraSpaceAfter: 4 });
  s.addNotes(`The evaluation lifecycle. An evaluation is created pending; if all run slots are busy it is queued and started in order when a slot frees. While running, every task_done event triggers an import of that one task, so results appear in the UI dataset by dataset.

An important behaviour of evalkit: it stops the whole job at the first failed task — one bad dataset hides all remaining ones. The dashboard turns that into an error status with the task's error message, keeps everything that finished, and offers Resume — the same job, finished tasks skipped, cached requests reused — or excluding the dataset and running again. If the server restarts during a run, recover() imports finished jobs and marks the others with "use Resume".

The most interesting bug: on Windows, os.replace fails with PermissionError if any other process has the target file open at that instant. evalkit writes job.json atomically via a temp file and os.replace. Our first runner read job.json to track progress — and occasionally evalkit crashed mid-run because of it.

The fix is architectural: the runner never reads job.json of its own live run. It builds a synthetic manifest from the progress events, which contain everything the importer needs, and reads job.json only after the process has exited. Jobs started elsewhere can be followed, opt-in, on a 20-second timer and only when the file has been quiet for 5 seconds.`);
}
{
  const s = slide("Analysis: leaderboard and significance-aware compare", "EVAL_DASHBOARD");
  s.addImage({ path: path.join(IMG, "compare.png"), x: 0.6, y: 1.55, w: 6.4, h: 6.4 * 970 / 1190, altText: "Compare page: two evaluations, better/worse/same counts and 95% intervals per benchmark" });
  T(s, "Compare", { x: 7.4, y: 1.55, w: 5.3, h: 0.45, fontSize: 20, bold: true, color: C.text2 });
  T(s, bullets([
    "first run = baseline",
    "paired exact McNemar when both scored the same documents; else unpaired",
    "Holm across the comparison's rows",
    "verdicts: better · worse · no clear difference · not testable",
  ]), { x: 7.4, y: 2.05, w: 5.3, h: 2.5, fontSize: 17, paraSpaceAfter: 5 });
  T(s, "Leaderboard", { x: 7.4, y: 4.6, w: 5.3, h: 0.45, fontSize: 20, bold: true, color: C.text2 });
  T(s, bullets([
    "model × benchmark, latest or best run",
    "Mean = macro mean: only comparable within one suite and full runs",
  ]), { x: 7.4, y: 5.1, w: 5.3, h: 1.75, fontSize: 17, paraSpaceAfter: 5 });
  s.addNotes(`Analysis pages. This is the Compare page with two runs of the same model and suite. The first evaluation is the baseline. For each benchmark the server checks whether both runs scored exactly the same documents — same task and document ids in the stored samples — and whether the metric is binary; then it uses exact McNemar, otherwise the unpaired z-test. All p-values of a comparison get Holm-corrected, and each row gets a verdict: better, worse, no clear difference, or not testable when standard errors are missing. The plot shows each run's score with its 95% interval; the summary card counts better, worse and same, with and without Holm, and a mean difference.

Here: two full runs, zero better, zero worse, six the same — the differences are within noise, which is exactly what you want to know before you celebrate a checkpoint.

The leaderboard is a heat-shaded model-by-benchmark matrix, using the latest or best evaluation per model. Its "Mean" column is a plain mean over the cells a model has — so it is only comparable within one suite and full runs; the UI warns about this, and Compare is the place for significance.`);
}
{
  const s = slide("Training progress, checkpoint alerts, AI analysis", "EVAL_DASHBOARD");
  s.addImage({ path: path.join(IMG, "model-progress.png"), x: 0.6, y: 1.55, w: 5.2, h: 5.2 * 1215 / 1170, altText: "Model progress page: stat cards, scores over checkpoints with dashed mean, What changed chart and findings" });
  T(s, "Model progress", { x: 6.2, y: 1.55, w: 6.5, h: 0.42, fontSize: 19, bold: true, color: C.text2 });
  T(s, bullets([
    "order by training step (else date); core = benchmarks in ≥ half the runs",
    "change significant if |Δ| > 1.96 √(SE_a² + SE_b²)",
    "findings: improved, regressed, plateau, past-best, coverage gaps",
  ]), { x: 6.2, y: 2.0, w: 6.5, h: 1.75, fontSize: 16, paraSpaceAfter: 4 });
  T(s, "Checkpoint alerts", { x: 6.2, y: 3.8, w: 6.5, h: 0.42, fontSize: 19, bold: true, color: C.text2 });
  T(s, bullets(["on completion: compare with the previous checkpoint, notify only significant changes"]), { x: 6.2, y: 4.25, w: 6.5, h: 0.65, fontSize: 16 });
  T(s, "AI analysis", { x: 6.2, y: 4.95, w: 6.5, h: 0.42, fontSize: 19, bold: true, color: C.text2 });
  T(s, bullets([
    "factual report → LLM: Claude or own vLLM",
    "aggregates only — no prompts, samples or outputs",
    "answers in English or Japanese; stored as insights",
  ]), { x: 6.2, y: 5.4, w: 6.5, h: 1.5, fontSize: 16, paraSpaceAfter: 4 });
  s.addNotes(`For a training team the most-used page is Model progress: one model across its checkpoints. Evaluations are ordered by training step if every evaluation has one, otherwise by date. "Core" benchmarks are those present in at least half of the runs; runs that cover less than half the core are drawn but excluded from comparisons, so a partial smoke run doesn't look like a regression.

A change between checkpoints is called significant if the difference exceeds 1.96 times the combined standard error. The "What changed" chart colours significant improvements and regressions and greys out noise; findings list improvements, regressions, plateaus, a past best that beats the latest, and coverage gaps. In this screenshot evalkit_mmlu_redux_v1 jumps from 38.2 to 72.9 — not a training effect: between those runs we fixed a loader bug (it read a CSV export in which the four options were one string, so the model scored near chance). The dashboard flags the change as significant; only stored samples tell you why.

When a dashboard-started evaluation completes, the server compares it with the previous checkpoint of the same model and suite and pushes a notification — only for significant changes.

And AI analysis: the server writes a factual Markdown report — scores with intervals, findings, gaps to similar-size published models — and asks an LLM for an analysis with hypotheses and next steps. Only aggregates are sent, never prompts or outputs, and with a local vLLM nothing leaves the network.`);
}
{
  const s = slide("Published scores: pooled, fair ranking", "EVAL_DASHBOARD");
  s.addImage({ path: path.join(IMG, "reference-compare.png"), x: 0.6, y: 1.55, w: 6.6, h: 6.6 * 895 / 1170, altText: "Compare with references: qwen3-4b-base vs the Qwen3 report, rank 7 of 13 on average" });
  T(s, "40 sources · 10,390 scores · ~720 models", { x: 7.55, y: 1.55, w: 5.15, h: 0.42, fontSize: 18, bold: true, color: C.accent1 });
  T(s, bullets([
    "sources: model cards, tech reports, Open LLM LB v1/v2, EvalPlus",
    "mapped to an lm-eval task only when the setting matches — else shown, never ranked",
    "one score per model across sources (own report preferred)",
  ]), { x: 7.55, y: 2.05, w: 5.15, h: 2.6, fontSize: 16, paraSpaceAfter: 5 });
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 7.55, y: 4.75, w: 5.15, h: 2.1, rectRadius: 0.08, fill: { color: C.text2 }, line: { color: C.text2 } });
  T(s, "Fair rank", { x: 7.75, y: 4.85, w: 4.8, h: 0.4, fontSize: 18, bold: true, color: C.accent2 });
  T(s, "rank = #{ m : score_m > ours_src(m) } + 1", { x: 7.75, y: 5.3, w: 4.8, h: 0.5, fontSize: 17, fontFace: FORM, color: C.background1 });
  T(s, "ours_src(m) = your score recomputed with the formula of m's source (weighted / plain mean, parts)", { x: 7.75, y: 5.85, w: 4.8, h: 0.95, fontSize: 14, color: "CFE0E4" });
  s.addNotes(`The reference module answers "where does my model stand among published models?".

We import published scores from 40 sources — about 10,400 scores for around 720 models: model cards and technical reports parsed by scripts — numbers parsed, never typed — the Open LLM Leaderboard v1 archive and v2 results, and EvalPlus. Each published benchmark is mapped to an lm-eval task only when the published setting matches what we can run: HumanEval only if 0-shot, MBPP only if 3-shot, and so on. Unmapped benchmarks are stored and shown but never compared — for example none of the 24 DeepSeek-R1 card benchmarks are comparable.

"Compare with mine" pools all sources: one score per published model, preferring the developer's own report over leaderboards. The subtle part is fairness: different sources aggregate differently, so for each published model we recompute your score with that model's source formula — weighted or plain mean, multi-part averages — and rank against that. Ties count in your favour.

The screenshot: qwen3-4b-base against the Qwen3 report — average 67.7, rank 7 of 13, right next to the published Qwen3-4B-Base at 67.7. That's the reproduction story from earlier, now one click away.`);
}
{
  const s = slide("Multi-user, multilingual, and UI rules", "EVAL_DASHBOARD");
  const cards = [
    ["Accounts", "scrypt hashes; 30-day httpOnly session cookie, SHA-256 in DB; sign-in throttle 8 / 15 min; first account becomes admin."],
    ["Visibility", "models public or private; evaluations inherit it; hidden items answer 404, not 403 — existence is not revealed. Socket rooms per user."],
    ["Internationalisation", "English text is the key: t('English'); Japanese dictionaries; server findings as {key, vars}; checker for missing keys and placeholders."],
    ["No horizontal scroll", "tables wrap instead of scrolling; wide matrices are paged by a column pager sized with ResizeObserver."],
    ["Read-only upstream", "never write into eval_project: own runtime folder, python -B, in-process output-dir override."],
    ["Testing rule", "tests need no MongoDB, Python or eval_project; auth tests use a separate database — never the real first account."],
  ];
  cards.forEach(([h, b], i) => {
    const x = 0.6 + (i % 3) * 4.1, y = 1.6 + Math.floor(i / 3) * 2.7;
    card(s, { x, y, w: 3.9, h: 2.5, head: h, body: b, num: i + 1, fs: 17, hfs: 18 });
  });
  s.addNotes(`A few cross-cutting engineering decisions that made the dashboard usable by a team.

Accounts: passwords hashed with scrypt, a random session token in an httpOnly cookie with only its SHA-256 stored, a sign-in throttle, and the first account becomes admin and adopts ownerless records.

Visibility: models are public or private, evaluations inherit the model's visibility, and a hidden item answers 404, not 403, so its existence isn't revealed. Live events go only to users who may see them.

Internationalisation: the English sentence is the translation key, Japanese dictionaries are split by area, server-generated findings travel as key plus variables so the browser words them, and a checker script finds missing translations and placeholder mismatches. We intentionally do not translate error messages, logs or the AI report input.

A UI rule: no horizontal scrolling — tables wrap, and wide matrices like the leaderboard are paged with a column pager sized from the actual width.

And two rules about the environment: eval_project is read-only for the dashboard, and tests never touch the real database — the first account created there would become admin.`);
}

// =====================================================================
// 25–26. Lessons, Q&A
// =====================================================================
section("Wrap-up");
{
  const s = slide("Lessons learned", "WRAP-UP", "DARK");
  const L = [
    ["Every score is an estimate", "Show intervals; compare paired on the same documents; correct for many benchmarks."],
    ["Bugs are silent", "Store every prompt, output and extraction; diagnostics for empty, truncated and unextracted answers."],
    ["Reproduce before you trust", "Published numbers expose pipeline bugs — GSM8K, MATH, EvalPlus, MMLU-Redux."],
    ["Definitions are settings", "Shots, template, decoding, question set and aggregation are part of the benchmark."],
    ["Design for the OS", "Windows: atomic replace, timeouts, Job Objects, memory — and never read a live job.json."],
    ["Refuse early, explain clearly", "Impossible configs fail before the first request, with a fix in the message."],
  ];
  L.forEach(([h, b], i) => {
    const x = 0.6 + (i % 2) * 6.15, y = 1.65 + Math.floor(i / 2) * 1.75;
    circleNum(s, x, y + 0.05, 0.55, i + 1, C.accent2, 18);
    T(s, h, { x: x + 0.75, y, w: 5.2, h: 0.5, fontSize: 20, bold: true, color: C.background1 });
    T(s, b, { x: x + 0.75, y: y + 0.52, w: 5.2, h: 1.05, fontSize: 16, color: "CFE0E4" });
  });
  s.addNotes(`Six lessons.

One: every score is an estimate. Show confidence intervals everywhere, compare runs with paired tests on the same documents, and correct for multiple comparisons when you look at twenty benchmarks at once.

Two: evaluation bugs are silent. Nothing crashed in any of the bugs I showed. The defence is storing every prompt, output and extracted answer, plus automatic diagnostics for empty, truncated and unextracted answers.

Three: reproduce published numbers before you trust your pipeline. Every reproduction gap we chased was a real bug — in our code or in the harness.

Four: definitions are settings. Shot count, chat template, decoding parameters, which question set, and how subtasks are averaged are all part of what "MMLU-Redux 73" means. Record them with every result and only compare like with like.

Five: design for the operating system you actually run on. Windows gave us the os.replace race, the math_verify timeout, Job Objects for the sandbox and bootstrap memory exhaustion.

Six: refuse early and explain clearly — an impossible configuration should fail before the first request, with the fix in the error message.`);
}
{
  const s = pres.addSlide({ masterName: "DARK", sectionTitle: currentSection });
  T(s, "Questions?", { x: 0.6, y: 2.2, w: 12.1, h: 1.2, fontSize: 54, bold: true, color: C.background1, fontFace: "Cambria", align: "center", valign: "middle" });
  T(s, "Companion: docs/lecture/technical-notes.html — paths and formulas per slide", { x: 1.5, y: 3.6, w: 10.3, h: 0.9, fontSize: 18, color: "CFE0E4", align: "center" });
  const refs = [["evalkit", "eval_project/doc — user & developer guides"], ["eval_dashboard", "docs/site — user & developer guides"]];
  refs.forEach(([h, b], i) => {
    const x = 2.1 + i * 4.75;
    s.addShape(SH.ROUNDED_RECTANGLE, { x, y: 4.9, w: 4.4, h: 1.2, rectRadius: 0.08, fill: { color: "1A4B5D" }, line: { color: "1A4B5D" } });
    T(s, [{ text: h, options: { bold: true, fontSize: 18, color: C.accent2, breakLine: true } }, { text: b, options: { fontSize: 15, color: C.background1 } }], { x: x + 0.2, y: 4.9, w: 4.0, h: 1.2, valign: "middle", align: "center" });
  });
  s.addNotes(`Thank you. I'm happy to take questions — about the statistics, the benchmarks, or the engineering of either project.

If questions come up about specific numbers or implementation details, the companion technical document has a section per slide with the file paths, function names, formulas and the remaining limitations. Both projects also ship their own user and developer guides: eval_project/doc for evalkit and docs/site for the dashboard.

Possible questions to prepare for: Why not use lm-eval's own group scores? (Because we run one leaf per call for resume and storage, and recompute groups with the same size-weighted rule.) Why McNemar rather than a t-test? (Binary paired outcomes; exact for small discordant counts.) Why not Docker for the sandbox? (The owner chose the local executor on Windows; Docker exists as a backend and is recommended for untrusted code.) Why a separate dashboard rather than evalkit reports? (Multi-user, live progress, cross-run analysis and published-score comparison.)`);
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log("wrote", OUT);
})();
