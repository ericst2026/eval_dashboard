// Builds docs/training/eval-training.pptx (30-minute training session on eval_project + eval_dashboard)
// and build/slides.json (titles, parts, timing, speaker notes, transitions; used by build-script.py).
//   NODE_PATH=<eval_dashboard>\.tools\lecture-node\node_modules  node docs\training\build\build-training.js
//   TRAINING_OUT=<file.pptx> writes the deck elsewhere; slides.json is always rewritten
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const { applyTheme } = require(process.env.PPTX_SKILL_DIR
  ? path.join(process.env.PPTX_SKILL_DIR, "scripts", "apply_theme.js")
  : path.join(__dirname, "..", "..", "lecture", "build", "vendor", "apply_theme.js"));

const OUT = process.env.TRAINING_OUT ? path.resolve(process.env.TRAINING_OUT) : path.resolve(__dirname, "..", "eval-training.pptx");
const IMG = path.resolve(__dirname, "img");

// same family as the lecture deck (docs/lecture), so the two read as one series
const THEME = {
  name: "Eval Training",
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
pres.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 in
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = "eval_project and eval_dashboard: training session";
pres.subject = "How to evaluate models with eval_dashboard and evalkit, and how the system works";
pres.author = "eval_dashboard";
const C = pres.SchemeColor;
const SH = pres.shapes;
const FOOT = "eval_project + eval_dashboard · training";

pres.defineSlideMaster({
  title: "TITLE_DARK",
  background: { color: HEX.dk2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.7, y: 1.0, w: 6.6, h: 2.4, fontSize: 40, bold: true, color: C.background1, fontFace: "Cambria", valign: "bottom", align: "left", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.7, y: 3.6, w: 6.4, h: 1.3, fontSize: 20, color: C.background2, valign: "top", margin: 0 }, text: "" } },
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
  const body = rows.map((r, i) => r.map((t, j) => ({ text: t, options: { fontSize: fs, color: HEX.dk1, fill: { color: i % 2 ? HEX.lt1 : HEX.lt2 }, bold: (o.boldCol ?? 0) === j, fontFace: (o.monoCol === j) ? "Courier New" : undefined } })));
  s.addTable([hdr, ...body], { x: o.x ?? 0.6, y: o.y ?? 1.55, w: o.w ?? 12.1, colW: o.colW, border: { type: "solid", pt: 0.75, color: "D2DEE1" }, valign: "middle", margin: [0.04, 0.08, 0.04, 0.08], rowH: o.rowH, autoPage: false });
}
// screenshot fitted into a box (keeps aspect ratio), on a soft frame, top-aligned
const SIZES = {};
function pngSize(file) {
  if (!SIZES[file]) { const b = fs.readFileSync(path.join(IMG, file)); SIZES[file] = { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; }
  return SIZES[file];
}
function shot(s, file, x, y, maxW, maxH, alt) {
  const { w: pw, h: ph } = pngSize(file);
  let w = maxW, h = maxW * ph / pw;
  if (h > maxH) { h = maxH; w = maxH * pw / ph; }
  const ox = x + (maxW - w); // right-aligned in its box
  s.addShape(SH.ROUNDED_RECTANGLE, { x: ox - 0.06, y: y - 0.06, w: w + 0.12, h: h + 0.12, rectRadius: 0.06, fill: { color: "FFFFFF" }, line: { color: "C9D6DA", width: 1 },
    shadow: { type: "outer", color: "1B2A33", opacity: 0.18, blur: 6, offset: 2, angle: 90 }, objectName: "screenshot frame" });
  s.addImage({ path: path.join(IMG, file), x: ox, y, w, h, altText: alt || file.replace(/[-_]/g, " ").replace(/\.png$/, " screen") });
  return { x: ox, y, w, h };
}
function steps(s, items, x, y, w, o = {}) { // numbered rows: [head, body]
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

const P1 = "PART 1 · TWO PROJECTS, ONE SYSTEM";
const P2 = "PART 2 · USING THE DASHBOARD";
const P3 = "PART 3 · FOR DEVELOPERS AND OPERATORS";

// =================================================================== 1. Title
section("Introduction");
{
  const meta = { part: "Introduction", title: "eval_project and eval_dashboard", minutes: 0.75,
    notes: `Welcome, everyone. This session is a practical introduction to our two evaluation projects: eval_project — the Python toolkit we call evalkit — and eval_dashboard, the web application built on top of it.

We have about thirty minutes, in three parts. First, what the two projects are and how they fit together. Second, the main part: how to use the dashboard, from registering a model to comparing your results with published models. Third, for the developers and the people who will operate the system: the architecture, how to extend it, and how to run it on Windows, Ubuntu, Docker or a machine without internet.

You don't need to remember every detail. Everything I show is in the documentation, and I will point to it at the end.`,
    transition: "Let me start with what you should be able to do after these thirty minutes." };
  const s = pres.addSlide({ masterName: "TITLE_DARK", sectionTitle: currentSection });
  s.addText(meta.title, { placeholder: "title" });
  s.addText("Training session: evaluating our models with evalkit and the dashboard", { placeholder: "body" });
  s.addNotes(meta.notes + "\n\nTransition: " + meta.transition);
  META.push({ n: 1, part: meta.part, title: meta.title, minutes: meta.minutes, notes: meta.notes, transition: meta.transition });
  T(s, "For users and developers · about 30 minutes", { x: 0.7, y: 5.3, w: 6.4, h: 0.4, fontSize: 16, color: "B8CBD1" });
  panel(s, 7.8, 0.9, 4.9, 5.7, "1A4B5D");
  T(s, "Agenda", { x: 8.1, y: 1.15, w: 4.3, h: 0.5, fontSize: 22, bold: true, color: C.background1, fontFace: "Cambria" });
  [["1", "Two projects, one system", "what each does · key concepts"], ["2", "Using the dashboard", "model → run → results → compare"], ["3", "For developers and operators", "architecture · extending · running"]].forEach(([n, t, sub], i) => {
    const y = 2.0 + i * 1.35;
    circleNum(s, 8.1, y, 0.55, n, C.accent2, 16);
    T(s, t, { x: 8.85, y: y - 0.08, w: 3.7, h: 0.45, fontSize: 19, bold: true, color: C.background1 });
    T(s, sub, { x: 8.85, y: y + 0.38, w: 3.7, h: 0.4, fontSize: 15, color: "B8CBD1" });
  });
}

// =================================================================== 2. Goals
{
  const s = slide({ part: "Introduction", title: "After this session you can…", minutes: 1.0,
    notes: `Here is the goal of the session, in four concrete abilities.

One: run an evaluation end to end — pick a model and a test suite, start it, and follow it live.

Two: read the result correctly — the scores with their confidence intervals, the individual samples when a number looks strange — and compare it: against our other models and checkpoints, and against the scores that model vendors publish.

Three — this is mostly for developers — extend the system: add a model, a benchmark task, a test suite or a table of published scores.

Four — for whoever runs the system — operate it: start it on Windows, Ubuntu or Docker, move it to an offline machine, and back up and restore the data.

The first two are for everyone; three and four are for the people who maintain it. Users can relax a little during part three.`,
    transition: "Before the dashboard, let's see how the two projects divide the work." });
  const G = [["Run an evaluation", "pick a model and a suite, start it, follow it live", "everyone"], ["Read and compare results", "scores with 95 % intervals, samples, our models, published models", "everyone"], ["Extend the system", "new models, benchmark tasks, suites, published scores", "developers"], ["Operate it", "Windows · Ubuntu · Docker · offline · backup and restore", "operators"]];
  G.forEach(([h, b, who], i) => {
    const x = 0.6 + (i % 2) * 6.15, y = 1.65 + Math.floor(i / 2) * 2.6;
    panel(s, x, y, 5.95, 2.35);
    circleNum(s, x + 0.3, y + 0.3, 0.6, i + 1, i < 2 ? C.accent1 : C.accent2, 18);
    T(s, h, { x: x + 1.1, y: y + 0.3, w: 4.6, h: 0.6, fontSize: 22, bold: true, color: C.text2, valign: "middle", fontFace: "Cambria" });
    T(s, b, { x: x + 1.1, y: y + 1.0, w: 4.6, h: 0.8, fontSize: 17 });
    T(s, who, { x: x + 1.1, y: y + 1.8, w: 4.6, h: 0.35, fontSize: 14, bold: true, color: i < 2 ? C.accent1 : C.accent3 });
  });
}

// =================================================================== PART 1
section("Part 1 — Two projects");
{
  const s = slide({ part: "Part 1", label: P1, title: "evalkit measures; the dashboard runs, stores and explains", minutes: 1.75,
    notes: `This slide is the most important picture of the session.

On the right is eval_project, which we usually call evalkit. It is a Python toolkit around a pinned, vendored copy of lm-evaluation-harness — the standard open-source harness. evalkit adds what we need on top: model profiles, test suites, offline datasets, our own tasks, code execution in a sandbox, and reports. You can use it entirely from the command line. Its result is a job folder under outputs/jobs with all scores and every sample.

On the left is eval_dashboard: a web application with a MongoDB database. It does not compute any scores itself. When you start an evaluation, the dashboard writes the configuration, starts evalkit as a separate Python process, follows its progress live, and when the job finishes it imports the results into the database. Everything after that — comparisons, leaderboards, checkpoint tracking, published reference scores — happens in the dashboard.

Two rules follow from this split. First, a number in the dashboard is always an evalkit number; if you want to know how a metric is computed, the answer is in eval_project. Second, the dashboard treats eval_project as read-only: it reads its configs, tasks and data but writes its own outputs elsewhere, so both can be updated independently.

At the bottom: the model itself is never inside either project. It runs on a model server — vLLM in production, or a built-in mock server for testing — and evalkit talks to it over the OpenAI-compatible HTTP API.`,
    transition: "Let's open eval_project and see what is inside." });
  // dashboard block
  panel(s, 0.6, 1.6, 5.6, 3.85, C.background2);
  T(s, "eval_dashboard", { x: 0.85, y: 1.75, w: 5.1, h: 0.5, fontSize: 24, bold: true, color: C.text2, fontFace: "Cambria" });
  T(s, "web platform · Node 22 + React + MongoDB", { x: 0.85, y: 2.25, w: 5.1, h: 0.35, fontSize: 15, color: C.accent5 });
  T(s, [
    { text: "configure models, datasets, suites", options: { bullet: true, breakLine: true } },
    { text: "start, queue and follow evaluations live", options: { bullet: true, breakLine: true } },
    { text: "store every result and sample in MongoDB", options: { bullet: true, breakLine: true } },
    { text: "compare, leaderboard, checkpoint tracking", options: { bullet: true, breakLine: true } },
    { text: "published scores of ~700 reference models", options: { bullet: true } },
  ], { x: 0.85, y: 2.75, w: 5.2, h: 2.5, fontSize: 17, paraSpaceAfter: 4 });
  // evalkit block
  panel(s, 7.1, 1.6, 5.6, 3.85, C.background2);
  T(s, "eval_project (evalkit)", { x: 7.35, y: 1.75, w: 5.1, h: 0.5, fontSize: 24, bold: true, color: C.text2, fontFace: "Cambria" });
  T(s, "evaluation engine · Python 3.12 + lm-eval 0.4.13", { x: 7.35, y: 2.25, w: 5.1, h: 0.35, fontSize: 15, color: C.accent5 });
  T(s, [
    { text: "model profiles and test suites (YAML)", options: { bullet: true, breakLine: true } },
    { text: "offline datasets, tokenizers, own tasks", options: { bullet: true, breakLine: true } },
    { text: "prompts, decoding, scoring, sandboxed code", options: { bullet: true, breakLine: true } },
    { text: "CLI: run · jobs · report · check-data", options: { bullet: true, breakLine: true } },
    { text: "result: a job folder in outputs/jobs", options: { bullet: true } },
  ], { x: 7.35, y: 2.75, w: 5.2, h: 2.5, fontSize: 17, paraSpaceAfter: 4 });
  // arrows between
  arrow(s, 6.25, 3.05, 7.05, 3.05, HEX.accent1, 2.5);
  T(s, "starts", { x: 6.2, y: 2.62, w: 0.9, h: 0.35, fontSize: 13, bold: true, color: C.accent1, align: "center" });
  arrow(s, 7.05, 4.15, 6.25, 4.15, HEX.accent2, 2.5);
  T(s, "results", { x: 6.2, y: 4.22, w: 0.9, h: 0.35, fontSize: 13, bold: true, color: C.accent2, align: "center" });
  // model server
  box(s, 7.1, 5.85, 5.6, 0.75, "Model server: vLLM (OpenAI-compatible API) · or the built-in mock", { fill: C.text2, color: C.background1, fs: 15, bold: true });
  arrow(s, 9.9, 5.47, 9.9, 5.83, HEX.accent5, 2);
  T(s, "Rule: every score is an evalkit score; the dashboard never writes into eval_project.", { x: 0.6, y: 5.95, w: 6.2, h: 0.6, fontSize: 15, italic: true, color: C.accent3 });
}
{
  const s = slide({ part: "Part 1", label: P1, title: "Inside eval_project", minutes: 1.75,
    notes: `Here is eval_project as a map. Developers will spend time in these folders; users should at least know they exist.

configs/models holds one YAML file per model profile: which server, which served model name, which endpoint, whether to apply the chat template. configs/suites holds the test suites — twenty-six of them, from smoke, a one-minute plumbing test, up to all, and suites that reproduce the Qwen technical reports.

tasks holds our own task definitions, on top of the hundreds of tasks lm-eval already ships. data is what makes everything work offline: converted datasets, Hugging Face snapshots, raw files, and the tokenizers. wheels has every Python package for Windows and Linux, so the environment installs without internet. And lm-evaluation-harness is the vendored harness itself — pinned at 0.4.13 with only two marked edits.

On the right, the command line. run starts or resumes a job; jobs lists them; report builds Markdown and HTML reports; check-data audits the local datasets against the tasks; mock-server starts the fake vLLM server used for tests. The command at the bottom is the one the dashboard runs for you — so anything the dashboard does, you can reproduce from a terminal.`,
    transition: "Four concepts appear everywhere in both projects — let me define them once." });
  table(s, ["Folder", "What it holds"], [
    ["configs/models", "model profiles: server URL(s), served name, endpoint, chat template (13 profiles)"],
    ["configs/suites", "test suites: list of tasks with few-shot and limits (26 suites, smoke → all)"],
    ["tasks/", "our own task definitions on top of lm-eval's"],
    ["data/", "offline datasets (converted, hf, raw) and tokenizers"],
    ["lm-evaluation-harness/", "vendored lm-eval 0.4.13, two marked edits"],
    ["wheels/", "every Python package for Windows and Linux, offline"],
    ["outputs/jobs/", "results: one folder per job (scores + every sample)"],
  ], { x: 0.6, y: 1.6, w: 7.3, colW: [2.45, 4.85], fs: 14, monoCol: 0 });
  T(s, "Command line (python main.py …)", { x: 8.3, y: 1.6, w: 4.4, h: 0.45, fontSize: 19, bold: true, color: C.text2, fontFace: "Cambria" });
  [["run", "start or resume a job"], ["jobs", "list jobs and their state"], ["report", "Markdown + HTML reports"], ["check-data", "audit offline datasets"], ["mock-server", "fake vLLM for tests"]].forEach(([c, d], i) => {
    const y = 2.15 + i * 0.6;
    box(s, 8.3, y, 1.75, 0.48, c, { fill: C.accent1, color: C.background1, fs: 14, bold: true });
    T(s, d, { x: 8.3 + 1.95, y, w: 2.5, h: 0.48, fontSize: 15, valign: "middle" });
  });
  code(s, "python main.py run --model qwen3-4b-base \\\n    --suite qwen3_base_report --limit 0.1", 0.6, 5.55, 12.1, 0.95, 15);
}
{
  const s = slide({ part: "Part 1", label: P1, title: "Four concepts: model × suite → job → results", minutes: 1.5,
    notes: `Four words you'll hear all the time.

A model profile describes how to reach a model, not the weights: the server URL, the served model name, whether to use the completions or the chat endpoint, the chat template and the tokenizer. Log-likelihood tasks — multiple choice, perplexity — need the completions endpoint with log-probabilities; chat endpoints can only do generation tasks.

A task, or dataset, is one benchmark: its data, the prompt format and the metric. Every task has a request type: LL for log-likelihood, GEN for generation, PPL for perplexity, and EXEC for code that is executed and tested.

A test suite is a named list of tasks with their settings — number of few-shot examples, a limit for quick runs.

And an evaluation — evalkit calls it a job — is one model run on one suite. It produces a score per task with a 95 % confidence interval, and every individual sample, so you can always look at the actual questions and answers.

Keep this picture in mind; the dashboard menu follows exactly this order.`,
    transition: "Now let's open the dashboard." });
  const K = [["Model profile", "how to reach a model: server URL, served name, completions or chat endpoint, chat template, tokenizer"], ["Task / dataset", "one benchmark: data, prompt, metric; request type LL · GEN · PPL · EXEC"], ["Test suite", "named list of tasks with few-shot and limits — e.g. smoke, code, qwen3_base_report"], ["Evaluation (job)", "one model × one suite → score per task with 95 % interval + every sample"]];
  K.forEach(([h, b], i) => {
    const x = 0.6 + i * 3.1;
    panel(s, x, 1.75, 2.85, 3.3, i === 3 ? C.text2 : C.background2);
    circleNum(s, x + 0.25, 1.98, 0.55, i + 1, i === 3 ? C.accent2 : C.accent1, 16);
    T(s, h, { x: x + 0.25, y: 2.7, w: 2.4, h: 0.5, fontSize: 20, bold: true, color: i === 3 ? C.background1 : C.text2, fontFace: "Cambria" });
    T(s, b, { x: x + 0.25, y: 3.25, w: 2.4, h: 1.7, fontSize: 15, color: i === 3 ? C.background2 : C.text1 });
    if (i < 3) T(s, i === 0 ? "×" : "→", { x: x + 2.85, y: 3.1, w: 0.25, h: 0.5, fontSize: 22, bold: true, color: C.accent5, align: "center" });
  });
  table(s, ["Request type", "Model call", "Example tasks", "Endpoint"], [
    ["LL — log-likelihood", "score each answer option", "MMLU, ARC, HellaSwag", "completions + logprobs"],
    ["GEN — generation", "generate, then extract and compare", "GSM8K, MATH, BBH", "completions or chat"],
    ["PPL — perplexity", "score a whole text", "WikiText", "completions + logprobs"],
    ["EXEC — code", "generate code, run the tests", "HumanEval, MBPP", "completions or chat"],
  ], { x: 0.6, y: 5.3, w: 12.1, colW: [2.6, 3.6, 3.2, 2.7], fs: 13 });
}

// =================================================================== PART 2
section("Part 2 — Using the dashboard");
{
  const s = slide({ part: "Part 2", label: P2, title: "The dashboard at a glance", minutes: 1.5,
    notes: `This is the overview page — what you see after signing in. The menu on the left follows the workflow we just described, in four groups.

Configure: Models, Datasets and Test suites. Evaluate: New evaluation, the list of Evaluations, and — for administrators — Import jobs, which brings in jobs that were run with evalkit from the command line. Analyze: Leaderboard, Compare, Model progress for training checkpoints, Benchmark view and Trends. And Reference: the published scores of other models.

The overview itself shows what is running and queued, the latest evaluations, and the counts — here 13 models, 81 datasets in use, and about nine hundred task results.

A few things about accounts. The first account created becomes the administrator. Every model and evaluation is either private or public: private ones are visible only to you and the administrators. And the interface is available in English and Japanese — the switch is at the top.`,
    transition: "Step one of the workflow: register a model." });
  shot(s, "overview.png", 5.25, 1.6, 7.45, 5.25, "Overview page of eval_dashboard");
  const G = [["Configure", "Models · Datasets\nTest suites"], ["Evaluate", "New evaluation · Evaluations\nImport jobs"], ["Analyze", "Leaderboard · Compare\nModel progress · Benchmark view\nTrends"], ["Reference", "Reference models\nPublished scores\nCompare with mine"]];
  G.forEach(([h, b], i) => {
    const y = 1.65 + i * 1.08;
    box(s, 0.6, y, 1.45, 0.5, h, { fill: C.accent1, color: C.background1, fs: 14, bold: true });
    T(s, b, { x: 2.2, y: y - 0.02, w: 2.9, h: 0.98, fontSize: 15 });
  });
  T(s, "Accounts: first account = admin · private or public items · English / Japanese", { x: 0.6, y: 6.05, w: 4.45, h: 0.8, fontSize: 14, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 2", label: P2 + "  ·  STEP 1", title: "Step 1 — Register a model", minutes: 1.5,
    notes: `Models page. There are two ways to get a model in.

Sync from project reads every profile in eval_project's configs/models folder — that is how the thirteen standard profiles arrive. Or New model, which creates a profile in the dashboard only.

The important fields: the backend — vllm for a real server; one or more base URLs, one per replica, and requests are spread across them; the served model name exactly as vLLM reports it; and the endpoint. Remember the rule: completions supports every task type, chat supports only generation. For an instruct model, switch on the chat template. The tokenizer is taken from eval_project's data/tokenizers by the served name, so it works offline.

Then press Check. It calls the server, shows whether it is reachable and which models it serves — this catches the most common mistakes, a wrong URL or a wrong served name, before you waste an evaluation on it.

For quick tests there is the mock model — a fake server that answers instantly. Use it to test a new suite before using GPU time.`,
    transition: "Step two: what to evaluate it on — datasets and suites." });
  shot(s, "models-c.png", 5.3, 1.6, 7.4, 5.25, "Models page");
  steps(s, [["Sync from project", "imports configs/models/*.yaml"], ["or New model", "backend vllm · base URL(s) · served name"], ["Choose the endpoint", "completions: all types · chat: GEN only"], ["Press Check", "reachable? which models does it serve?"]], 0.6, 1.7, 4.4, { gap: 1.05 });
  T(s, "Tip: try new suites on the mock model first — it answers instantly.", { x: 0.6, y: 6.05, w: 4.4, h: 0.7, fontSize: 14, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 2", label: P2 + "  ·  STEP 2", title: "Step 2 — Datasets and test suites", minutes: 1.5,
    notes: `Datasets. The dashboard builds a catalog of every task evalkit can run — about 1,400 candidates — and verifies each one offline: does the data load, how many documents are there. The status column tells you the result: runnable, partial when some subtasks are missing, or unavailable. 81 are currently in use by suites.

You can add your own data with Load JSON: a small JSON file with questions and answers becomes a task. The format is in the user guide.

Test suites are named lists of tasks. In the suite editor you pick datasets and set the number of few-shot examples and an optional limit per task. Suites that come from eval_project can be adjusted too — the change lives in the dashboard, the file in eval_project is never touched, and Restore brings back the file's settings. Your own suites live only in the dashboard.

Practical advice: if a suite contains a dataset that is unavailable — for example GPQA, which is not in our offline data — the run still works; that task is just reported as unavailable. Check the status column before you plan a comparison around a specific benchmark.`,
    transition: "Step three: start the evaluation." });
  shot(s, "datasets-c.png", 5.3, 1.6, 7.4, 5.25, "Datasets page");
  steps(s, [["Catalog of ~1,400 tasks", "each verified offline: runnable · partial · unavailable"], ["Load JSON", "your own questions and answers become a task"], ["Test suite editor", "pick tasks, few-shot, limit per task"], ["Check the status", "unavailable tasks are skipped, not failed"]], 0.6, 1.7, 4.4, { gap: 1.05 });
  T(s, "81 datasets in use · editing a project suite never changes eval_project", { x: 0.6, y: 6.05, w: 4.4, h: 0.7, fontSize: 14, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 2", label: P2 + "  ·  STEP 3", title: "Step 3 — Run an evaluation", minutes: 2.0,
    notes: `New evaluation. Pick a model and a test suite, give the run a name. Two fields matter for training work: checkpoint or training stage, and training step. Fill them in for every checkpoint you evaluate — Model progress uses them to draw the training curve.

Documents lets you run on a subset: a number like 200, or a fraction like 0.1 of every task. Use it for a fast first look, but remember that a small sample has a wide confidence interval. Advanced holds the sampling seed, the bootstrap iterations for confidence intervals, and notes.

Then Create and start. Behind the scenes the dashboard writes the YAML files, starts evalkit as a separate Python process, and streams its progress over a websocket — you see each task start and finish, with the log, live. Runs are queued: by default one runs at a time and the others wait as Pending. You can cancel a run; a cancelled or failed run can be resumed.

When the job finishes, its results are imported into the database automatically, and the evaluation becomes Completed. The diagram on the bottom shows the whole path in one line.`,
    transition: "The run is done — how do we read the result?" });
  shot(s, "new-evaluation-c.png", 5.3, 1.6, 7.4, 3.45, "New evaluation form");
  steps(s, [["Model + test suite + name", "the only required fields"], ["Checkpoint and step", "fill in for training runs → Model progress"], ["Documents (limit)", "200 or 0.1 for a quick look; wider intervals"], ["Create & start", "queued, live progress, cancel or resume"]], 0.6, 1.7, 4.4, { gap: 1.05 });
  const F = ["YAML written", "evalkit started", "live progress", "results imported", "Completed"];
  F.forEach((t, i) => {
    const x = 5.3 + i * 1.5;
    box(s, x, 5.55, 1.3, 0.85, t, { fill: i === 4 ? C.accent4 : C.background2, color: i === 4 ? C.background1 : C.text2, fs: 13, bold: true });
    if (i < 4) arrow(s, x + 1.31, 5.97, x + 1.49, 5.97, HEX.accent5, 1.5);
  });
}
{
  const s = slide({ part: "Part 2", label: P2 + "  ·  STEP 4", title: "Step 4 — Read the results", minutes: 2.0,
    notes: `This is the Results tab of a completed evaluation: Qwen3-4B base on the Qwen3 base-report suite.

Each benchmark gets one headline score, the metric it uses, and — important — a 95 % confidence interval, shown as the error bar in the chart and the plus-minus column in the table. The interval depends on the number of documents: a few hundred documents give an interval of several points. Two scores whose intervals overlap heavily are not reliably different.

The other tabs: Samples shows every single question with the prompt, the model's output, the extracted answer and the score — this is where you go when a number looks wrong. Breakdown shows the subtasks, for example the 57 subjects of MMLU. Performance shows speed and token counts. Log and Configuration show exactly what was run.

And one feature that matters for fair comparisons: if a benchmark result is wrong — for example the answer extraction failed for this model — you can select it and remove it from the evaluation. It is excluded from every comparison and leaderboard, and you can restore it later. Nothing is deleted.`,
    transition: "One evaluation is rarely the question — usually we compare." });
  shot(s, "eval-results-c.png", 5.3, 1.6, 7.4, 5.25, "Results tab of an evaluation");
  steps(s, [["Score ± 95 % interval", "overlapping intervals = no reliable difference"], ["Samples", "prompt, output, extracted answer, score"], ["Breakdown · Performance", "subtasks · speed and tokens"], ["Remove a wrong result", "excluded from comparisons; restorable"]], 0.6, 1.7, 4.4, { gap: 1.05 });
}
{
  const s = slide({ part: "Part 2", label: P2 + "  ·  STEP 5", title: "Step 5 — Compare models and track checkpoints", minutes: 2.0,
    notes: `Three analysis pages answer three different questions.

Leaderboard — which model is best on this suite? Rows are benchmarks, columns are models, the latest completed run of each model, with mean and rank at the top and the chart next to it.

Compare — is model B really better than model A? Pick two or more evaluations; the first is the baseline. Where both runs scored the same documents, the dashboard uses a paired test — exact McNemar — which is much more sensitive than comparing two averages, and it marks each difference as significant or not. This is the page for "did my change help".

Model progress — how is training going? It shows every benchmark over the checkpoints of one model, in training order, using the checkpoint and step you entered. It flags significant regressions automatically, and it can draft a written training report with a language model — the one configured under Settings, our vLLM server.

Benchmark view and Trends complete the set: one benchmark across all models, and scores over time with regression alerts.`,
    transition: "Our own models are half the picture. How do we compare with published models?" });
  shot(s, "leaderboard-c.png", 5.3, 1.6, 7.4, 5.25, "Leaderboard page");
  const Q = [["Leaderboard", "Which model is best on this suite?"], ["Compare", "Is B really better than A? (paired tests)"], ["Model progress", "How is training going? Regressions, LLM report"]];
  Q.forEach(([h, b], i) => {
    const y = 1.65 + i * 1.5;
    panel(s, 0.6, y, 4.4, 1.3);
    T(s, h, { x: 0.8, y: y + 0.12, w: 4.0, h: 0.45, fontSize: 19, bold: true, color: C.text2, fontFace: "Cambria" });
    T(s, b, { x: 0.8, y: y + 0.6, w: 4.0, h: 0.6, fontSize: 15 });
  });
  T(s, "Also: Benchmark view · Trends & regressions", { x: 0.6, y: 6.2, w: 4.4, h: 0.5, fontSize: 14, italic: true, color: C.accent5 });
}
{
  const s = slide({ part: "Part 2", label: P2 + "  ·  STEP 6", title: "Step 6 — Compare with published models", minutes: 2.0,
    notes: `The Reference section answers: where does our model stand against what others publish?

The dashboard holds published scores from 33 tables — model cards and technical reports of Qwen, Llama, Gemma, DeepSeek, Mistral, Phi and others — plus the Open LLM Leaderboard and the EvalPlus code leaderboard. Together about seven hundred models. Each published benchmark is mapped to our own benchmark entries, so they can be lined up.

Compare with mine: choose one of your evaluations. For every benchmark in it, you see your score and your rank among all published models that report that benchmark, and an overall average rank among the models that cover all of your benchmarks, so a higher average always means a higher place. Reference models has a page per model with its dossier — organisation, release date, architecture, training data — and similar models.

One caution, and please take it seriously: published numbers come from different settings — different few-shot counts, prompts, chain-of-thought, sometimes tools. The page shows the setting and warns when a field is small, but treat the rank as an indication, not a proof. For a decision, run the competitor yourself under identical settings.`,
    transition: "That completes the user part. Now, for developers: how is it built?" });
  shot(s, "reference-compare-c.png", 5.3, 1.6, 7.4, 5.25, "Compare with mine page");
  steps(s, [["33 published tables + leaderboards", "model cards, tech reports, Open LLM LB, EvalPlus"], ["Mapped to our benchmarks", "published names → our entries"], ["Compare with mine", "your rank per benchmark + average (≥ 50 % coverage)"], ["Settings differ", "rank = indication; re-run to decide"]], 0.6, 1.7, 4.4, { gap: 1.05, color: C.accent2 });
}

// =================================================================== PART 3
section("Part 3 — Developers and operators");
{
  const s = slide({ part: "Part 3", label: P3, title: "Architecture", minutes: 2.0,
    notes: `The architecture in one picture.

The browser runs a React 18 application with the Ant Design components and ECharts for charts, in English or Japanese. It talks to the server over a REST API and over Socket.IO for live progress.

The server is Node 22 with Express. Routes are thin; the logic is in services: the runner starts and queues evalkit processes; the importer reads finished job folders; progress interprets evalkit's progress events; references handles the published scores; llm talks to the analysis model. Data is stored in MongoDB through Mongoose — evaluations, task results, entry results, samples, models, suites, users.

For anything that needs Python, the server starts small bridge scripts in server/python: run_evalkit for runs, verify_datasets and export_catalog for the dataset catalog, inspect_dataset for one task. They import evalkit, which calls lm-eval, which calls the model server.

Runtime files — job folders, logs, generated YAML, the catalog — live in the dashboard's runtime folder, never in eval_project. Two design rules worth knowing: every Python process runs with Hugging Face in offline mode, and the dashboard never reads a running job's files, because Windows can catch them half-written.`,
    transition: "Where do you make a change when you want to add something?" });
  const L = [[0.6, "Browser", "React 18 · antd · ECharts\nEnglish / Japanese", C.background2, C.text2], [3.75, "API server", "Node 22 · Express · Socket.IO\nroutes → services", C.text2, C.background1], [6.9, "Python bridges", "server/python/\nrun_evalkit · verify_datasets", C.background2, C.text2], [10.05, "evalkit → lm-eval", "eval_project (read-only)\n→ model server (vLLM)", C.background2, C.text2]];
  L.forEach(([x, h, b, fill, col]) => {
    panel(s, x, 1.75, 2.65, 1.85, fill);
    T(s, h, { x: x + 0.2, y: 1.9, w: 2.3, h: 0.45, fontSize: 19, bold: true, color: col, fontFace: "Cambria" });
    T(s, b, { x: x + 0.2, y: 2.45, w: 2.3, h: 1.05, fontSize: 14, color: col });
  });
  arrow(s, 3.27, 2.67, 3.73, 2.67, HEX.accent1, 2);
  arrow(s, 6.42, 2.67, 6.88, 2.67, HEX.accent1, 2);
  arrow(s, 9.57, 2.67, 10.03, 2.67, HEX.accent1, 2);
  T(s, "REST + live events", { x: 2.95, y: 3.65, w: 1.6, h: 0.35, fontSize: 12, color: C.accent5, align: "center" });
  T(s, "spawn process", { x: 6.1, y: 3.65, w: 1.6, h: 0.35, fontSize: 12, color: C.accent5, align: "center" });
  box(s, 3.75, 4.15, 2.65, 0.85, "MongoDB\nevaluations · results · samples", { fill: C.accent1, color: C.background1, fs: 14, bold: true });
  arrow(s, 5.07, 3.62, 5.07, 4.13, HEX.accent5, 2);
  box(s, 6.9, 4.15, 5.8, 0.85, "runtime/  ·  job folders · logs · generated YAML · dataset catalog", { fill: C.background2, color: C.text2, fs: 14, bold: true });
  arrow(s, 8.22, 3.62, 8.22, 4.13, HEX.accent5, 2);
  table(s, ["Service (server/src/services)", "Job"], [
    ["runner · liveJobs", "start, queue, cancel evalkit runs; never read a running job's files"],
    ["importer · progress", "import finished jobs; interpret progress events and findings"],
    ["references · dossiers", "published scores, mappings, model dossiers"],
    ["llm · trainingReport", "analysis LLM (vLLM / Anthropic) and the training report"],
  ], { x: 0.6, y: 5.25, w: 12.1, colW: [3.6, 8.5], fs: 13 });
}
{
  const s = slide({ part: "Part 3", label: P3, title: "Extending: where each change goes", minutes: 2.0,
    notes: `This table is the most practical slide for developers: for the common changes, where to make them.

A new model: a YAML file in eval_project's configs/models — then Sync from project — or the New model form in the dashboard.

A new benchmark task: that belongs in eval_project, not the dashboard. Add the task YAML under tasks, put the data under data so it works offline, and check it with python main.py check-data. Then in the dashboard press Verify on the Datasets page and the task appears in the catalog.

A new suite: the Test suites page, or a YAML in configs/suites if it should be shared through eval_project.

New published scores: a YAML table in eval_dashboard's references folder, with a mapping from each published benchmark name to our entries. The developer guide documents the mapping rules.

A new UI text: wrap it in the t function, add the Japanese translation in the dictionary, and run npm run i18n:check — it fails if a key is untranslated.

And server features: a route plus a service, with a test in server/test — the suite runs with node --test.`,
    transition: "And the daily development loop?" });
  table(s, ["I want to add…", "Where", "Then"], [
    ["a model", "eval_project configs/models/*.yaml, or the Models page", "Sync from project · Check"],
    ["a benchmark task", "eval_project tasks/ + data/ (offline)", "python main.py check-data · Datasets → Verify"],
    ["a test suite", "Test suites page, or configs/suites/*.yaml", "run it on the mock model first"],
    ["published scores", "eval_dashboard references/*.yaml + mapping", "restart: tables load on start"],
    ["UI text", "t('…') + client/src/i18n/ja/*.js", "npm run i18n:check (975 keys today)"],
    ["a server feature", "server/src/routes + services", "test in server/test · npm test"],
  ], { x: 0.6, y: 1.65, w: 12.1, colW: [2.4, 5.4, 4.3], fs: 15, rowH: 0.62 });
  T(s, "Rule of thumb: how a score is computed → eval_project; how it is stored, shown or compared → eval_dashboard.", { x: 0.6, y: 6.15, w: 12.1, h: 0.5, fontSize: 16, italic: true, color: C.accent3 });
}
{
  const s = slide({ part: "Part 3", label: P3, title: "Development workflow", minutes: 1.5,
    notes: `The development loop.

The repository has five main folders: client for the React app, server for the API with its Python bridges and scripts, docs for the documentation site, references for the published score tables, and scripts for setup and maintenance.

On Windows, setup.ps1 installs portable Node and MongoDB into .tools once; dev.ps1 starts MongoDB, the API on port 4000 and the Vite dev server on 5173 with hot reload. On Ubuntu the same scripts exist with .sh.

Before you hand in a change: npm test runs the server tests — fourteen today — and npm run i18n:check the translations. If you changed the documentation, rebuild the search index.

And one rule that has saved us more than once: never test against the real database. Copy it into a test database and start a second server on another port with that database. The developer guide shows how.`,
    transition: "Finally: running the system, wherever it has to run." });
  table(s, ["Folder", "Contents"], [
    ["client/", "React 18 + antd + ECharts (Vite)"],
    ["server/", "Express API, services, models, python/ bridges, scripts/, test/"],
    ["docs/", "documentation site, lecture, training, papers"],
    ["references/", "published score tables (YAML), dossiers"],
    ["scripts/", "setup, start, dev, offline and Docker helpers"],
  ], { x: 0.6, y: 1.65, w: 5.8, colW: [1.6, 4.2], fs: 14, monoCol: 0 });
  code(s, "# Windows (Ubuntu: same names, .sh)\n.\\scripts\\setup.ps1     # once\n.\\scripts\\dev.ps1       # API :4000 + UI :5173\n\nnpm --prefix server test          # 14 tests\nnpm --prefix client run i18n:check", 6.8, 1.65, 5.9, 3.0, 14);
  panel(s, 0.6, 5.0, 12.1, 1.55, C.background2);
  circleNum(s, 0.85, 5.3, 0.6, "!", C.accent3, 18);
  T(s, [{ text: "Never test against the real database. ", options: { bold: true, color: C.text2 } }, { text: "Copy it to a test database and start a second server on another port (PORT=4100, MONGO_URI=…/eval_dashboard_uitest). Docs: http://localhost:4000/docs → Developer guide." }], { x: 1.65, y: 5.2, w: 10.8, h: 1.2, fontSize: 16, valign: "middle" });
}
{
  const s = slide({ part: "Part 3", label: P3, title: "Running it anywhere — and keeping the data safe", minutes: 2.0,
    notes: `The system runs in four ways, all documented and tested.

Windows is how we develop: portable Node and MongoDB 4.4 inside the project folder, nothing installed system-wide.

Ubuntu: setup.sh installs Node and MongoDB 8 locally, also inside the folder. Tested on Ubuntu 24.04.

Docker: one command, docker compose up -d, starts MongoDB and the dashboard — the image contains eval_project's Python environment too, so evaluations run inside the container. An optional profile adds a vLLM server for machines with an NVIDIA GPU.

Offline: everything needed is inside the two project folders — tools, an npm package cache, Python wheels, datasets, the Docker images. We tested every path with the network physically removed. On a new machine, run offline-check; it lists anything missing.

And backups: one command creates a verified backup of the database and the job folders; restore takes a safety backup first. Please take a backup before upgrades or large clean-ups, and copy backups to another disk.`,
    transition: "Let me finish with what to do next." });
  const R = [["Windows", "portable Node + MongoDB 4.4 in .tools/\nsetup.ps1 · dev.ps1"], ["Ubuntu", "setup.sh → Node + MongoDB 8\nstart.sh · tested on 24.04"], ["Docker", "docker compose up -d\nMongoDB + dashboard (+ vLLM GPU)"], ["Offline", "all in the two folders\nnode scripts/offline-check.mjs"]];
  R.forEach(([h, b], i) => {
    const x = 0.6 + i * 3.1;
    panel(s, x, 1.7, 2.85, 2.3);
    T(s, h, { x: x + 0.22, y: 1.85, w: 2.45, h: 0.5, fontSize: 21, bold: true, color: C.text2, fontFace: "Cambria" });
    T(s, b, { x: x + 0.22, y: 2.45, w: 2.45, h: 1.45, fontSize: 15 });
  });
  T(s, "Backup and restore", { x: 0.6, y: 4.3, w: 6, h: 0.45, fontSize: 20, bold: true, color: C.text2, fontFace: "Cambria" });
  code(s, "npm --prefix server run db:backup -- --files       # database + job folders, verified\nnpm --prefix server run db:restore -- ../runtime/backups/<folder> --files --yes", 0.6, 4.85, 12.1, 1.1, 14);
  T(s, "Restore takes a safety backup first · copy backups to another disk · docs: Developer guide → Backup and restore", { x: 0.6, y: 6.15, w: 12.1, h: 0.5, fontSize: 15, italic: true, color: C.accent5 });
}

// =================================================================== Wrap-up
section("Wrap-up");
{
  const s = slide({ part: "Wrap-up", label: "WRAP-UP", title: "Try it yourself — and where to find help", minutes: 1.5,
    notes: `To make this stick, three exercises, each a few minutes.

First, run the smoke suite on the mock model. It takes about a minute and touches every request type — if it works, your setup works.

Second, evaluate a real model on a small suite with a limit — for example the code suite with 0.1 of each task — and open the Samples tab to read a few actual answers.

Third, take that evaluation to Compare with mine and see where it ranks — and look at the settings column before you believe the rank.

For help: the documentation site is served by the dashboard itself under /docs, with a user guide and a developer guide, and a search box. There is also the longer lecture on evaluation methods and metrics, the benchmark papers, and eval_project's own documentation in its doc folder.

That's it — thank you. Questions?`,
    transition: "" }, "DARK");
  const X = [["Run smoke on the mock model", "1 minute · every request type · proves the setup"], ["Evaluate a real model, limit 0.1", "then read answers in the Samples tab"], ["Compare with published models", "Compare with mine · check the settings first"]];
  X.forEach(([h, b], i) => {
    const y = 1.7 + i * 1.3;
    circleNum(s, 0.6, y + 0.05, 0.6, i + 1, C.accent2, 18);
    T(s, h, { x: 1.4, y: y - 0.02, w: 5.4, h: 0.45, fontSize: 20, bold: true, color: C.background1 });
    T(s, b, { x: 1.4, y: y + 0.45, w: 5.4, h: 0.45, fontSize: 16, color: "B8CBD1" });
  });
  panel(s, 7.3, 1.6, 5.4, 4.0, "1A4B5D");
  T(s, "Where to find help", { x: 7.6, y: 1.8, w: 4.8, h: 0.5, fontSize: 21, bold: true, color: C.background1, fontFace: "Cambria" });
  T(s, [
    { text: "localhost:4000/docs — user and developer guide", options: { bullet: true, breakLine: true } },
    { text: "Lecture: LLM evaluation methods and metrics", options: { bullet: true, breakLine: true } },
    { text: "72 benchmark papers under /docs/papers", options: { bullet: true, breakLine: true } },
    { text: "eval_project/doc — evalkit documentation", options: { bullet: true } },
  ], { x: 7.6, y: 2.45, w: 4.9, h: 2.9, fontSize: 17, color: C.background2, paraSpaceAfter: 8 });
  T(s, "Questions?", { x: 0.6, y: 5.75, w: 6.5, h: 0.8, fontSize: 34, bold: true, color: C.accent2, fontFace: "Cambria" });
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  fs.writeFileSync(path.join(__dirname, "slides.json"), JSON.stringify(META, null, 2));
  const total = META.reduce((a, m) => a + m.minutes, 0);
  console.log("wrote", OUT, META.length, "slides,", total.toFixed(2), "minutes");
})();
