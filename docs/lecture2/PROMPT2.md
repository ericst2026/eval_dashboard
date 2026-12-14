# Project: Offline LLM Evaluation Platform (based on lm-evaluation-harness)

I am a developer in LLM evaluation. Build a production-quality, extensible,
fully offline evaluation platform based on EleutherAI's
lm-evaluation-harness, following the requirements below.

How to work:
- Work in phases and STOP at every CHECKPOINT for my approval.
- Explain important decisions in simple English.
- Never guess facts you can check (task names, dataset splits, versions):
  check them in the source code or data.

---

## 1. My setup (I filled this in; ask me about anything marked TODO)

- Target offline machine OS / CPU architecture: Windows 10
- Target Python version: 3.12
- GPU on the evaluation machine: currently not required
- Model servers on the offline network:
  - vLLM
  - llama.cpp server (llama-server)
- Docker available on the offline machine: yes
- Documentation language: English
- Languages to evaluate besides English
- Hugging Face token: I will enter it interactively when needed during
  download (for gated datasets such as GPQA). Never store it.

---

## 2. Requirements

### R1. Fully offline: download EVERYTHING in advance
The development machine (this one) has internet. The target machine has
NO internet. Everything needed to install, run, test, develop, and
document the project must be downloaded here and shipped in an offline
bundle. At runtime nothing may be downloaded.

- Enforce offline mode at runtime: HF_HUB_OFFLINE=1, HF_DATASETS_OFFLINE=1,
  TRANSFORMERS_OFFLINE=1, HF_EVALUATE_OFFLINE=1, and no pip/npm/git network
  access.
- Any code path that would try to reach the internet must fail with a
  clear error message that names the missing local file.
- Prove it: install from the bundle and run the full test suite plus a
  smoke evaluation with networking disabled (e.g. Docker --network none,
  or `unshare -n`), with only the (mock) model server reachable.

### R2. lm-eval source code included and modifiable
- Vendor the complete lm-evaluation-harness source (full git history or
  at least a pinned release tag/commit) into
  third_party/lm-evaluation-harness and install it in editable mode.
- Prefer extending lm-eval from outside (custom task YAMLs via
  include_path, wrapper code) over editing its core.
- When a core change is truly needed, keep it minimal and record every
  change in docs/development/LM_EVAL_CHANGES.md (file, reason, diff summary)
  so the changes can be re-applied when upgrading lm-eval.

### R3. Partial evaluation
Full runs are slow, so every run must support evaluating only part of the
data:
- select suites, tasks, or subtasks (e.g. specific MMLU subjects)
- limit by count (first N), by fraction (e.g. 10%), or by a seeded RANDOM
  subset (lm-eval's --limit takes the FIRST N, which can be biased; use
  lm-eval's per-task sample-index option if the vendored version has one,
  otherwise implement it ourselves)
- explicit sample indices per task (from a file)
- resume an interrupted run without redoing finished samples
  (e.g. lm-eval's response cache)
- every result records exactly which subset was used (mode, size, seed,
  indices file) and n_evaluated vs n_total, so partial results are never
  confused with full results.

### R4. Models via service API (vLLM and llama.cpp)
- Use lm-eval's API model types (e.g. local-completions,
  local-chat-completions); never load models in-process.
- Model profiles in configs/models/*.yaml: name, backend type, one or
  more base URLs (replicas, see R8), served model name, endpoint type
  (completions/chat), LOCAL tokenizer path, max concurrent requests per
  replica, timeout, retry policy, max_length, default gen_kwargs.
- Log-likelihood tasks need the server to return prompt-token logprobs
  (echo + logprobs on /v1/completions). vLLM supports this; llama.cpp's
  server may not. Write a capability probe that tests each profile
  (generation, logprobs, prompt logprobs/echo, chat template) and stores
  the result. Reject task/backend combinations that cannot work, with a
  clear message, BEFORE a job starts.

### R5. Extensible: easy to add new evaluation datasets
- Local dataset registry (configs/datasets.yaml): dataset name → local
  files (jsonl/parquet/csv) under data/, with version, checksum, source
  URL, download date, and license.
- Custom and overridden task YAMLs in tasks/ (loaded via include_path)
  that read local files, never the HF Hub.
- Suites in configs/suites/*.yaml (named groups of tasks + default settings).
- Scaffolding: `evalkit task new <name> --type multiple_choice|generate|loglikelihood`
  creates a task YAML template, a registry entry, and a validation test.
- Validation: `evalkit task validate <name>` loads the data, renders 2
  example prompts, and checks the answer fields.
- An import helper for user datasets: `evalkit data import <file>
  --name <name>` copies the file into data/, computes the checksum, and
  registers it.

### R6. Dashboard-ready (a MERN dashboard will be built later)
Do NOT build the dashboard now. Build what a MongoDB + Express + React +
Node dashboard needs to (a) start and cancel runs, (b) watch progress
live, (c) browse results and history:
- A Python runner service (recommend FastAPI). It is the ONLY component
  that runs evaluations; the Express backend will call it.
- Job lifecycle: queued → running → succeeded | failed | cancelled, with
  a scheduler that runs jobs in parallel (see R8).
- Live progress per task (done/total samples, elapsed time, ETA) and per
  job, delivered as Server-Sent Events and also stored. lm-eval has no
  native progress callbacks: add a minimal hook (document it in
  LM_EVAL_CHANGES.md if it touches the core).
- Storage: MongoDB collections (jobs, job_events, results, and catalog
  data) behind a storage interface, plus raw lm-eval outputs and
  per-sample logs on disk under runs/<job_id>/.
- REST endpoints, at least:
    GET  /health
    GET  /catalog/models   GET /catalog/tasks   GET /catalog/suites
    POST /models/{name}/probe
    POST /jobs   (job spec: model profile, suite or tasks, subset settings,
                  parallel settings, priority,
                  overrides: num_fewshot, apply_chat_template, gen_kwargs, seed)
    GET  /jobs   GET /jobs/{id}   POST /jobs/{id}/cancel
    GET  /jobs/{id}/events (SSE)   GET /jobs/{id}/logs
    GET  /jobs/{id}/results
    GET  /jobs/{id}/samples?task=..&filter=..&correct=false   (paginated)
    GET  /compare?jobs=a,b   (differences with significance)
    GET  /scheduler          (queue, running jobs, workers, limits)
    GET  /endpoints          (per replica: health, in-flight requests,
                              requests/sec, tokens/sec, error rate)
    PATCH /jobs/{id}         (change priority of a queued job)
    POST /endpoints/{name}/benchmark   (throughput test, see R8)
    GET  /jobs/{id}/analysis  (all analysis data as JSON, see R10)
    POST /reports             (type: run|compare|trend|errors, job ids,
                               formats) → report id
    GET  /reports   GET /reports/{id}   GET /reports/{id}/download?format=html|md|json|csv
- Contracts in schemas/: OpenAPI spec + JSON Schemas for JobSpec, Job,
  ProgressEvent, ResultSummary, and SampleRecord, with example JSON files.
- A CLI with the same capabilities (evalkit run / jobs / results / compare)
  sharing the same core code as the API.
- Because the dashboard will also be developed offline, write
  docs/development/DASHBOARD_INTEGRATION.md including how to prepare an
  offline npm package cache and a MongoDB installer for the MERN work.

### R7. Complete documentation
Write a full user guide and full development documentation. The documentation must also be readable offline as a static
HTML site.

### R8. Well-structured, easy to understand and modify
I am a beginner and I will maintain and modify this project myself, so
readability and a clear structure are more important than clever code.

Extension points (plugins)
- Every extension point has a base interface, one documented reference
  implementation, a registry, and a step-by-step "how to add one" guide:
  model backends, storage backends, metrics, judges, custom evaluations
  (Priority 3), dataset formats.
- Adding a new benchmark, suite, model profile, or backend should touch as
  few files as possible. Document exactly which files for each case.

Single source of truth
- Settings live in typed config models (pydantic) loaded from YAML in
  configs/, with environment-variable overrides. No magic numbers or
  hard-coded paths in the code.
- The API schemas and the JSON Schemas in schemas/ are GENERATED from the
  domain models, so they can never drift apart. A test checks this.

Code style for readability
- Small modules with one clear responsibility (aim for under ~300 lines
  per file and short functions). Split anything bigger.
- Clear, descriptive names; type hints everywhere; Google-style
  docstrings on every public class and function.
- Comments explain WHY, not what. Where code implements an evaluation
  concept (e.g. acc_norm, stderr, shard merging), add a short comment
  that links to the matching page in the user guide.
- Prefer simple, explicit code over clever metaprogramming, deep
  inheritance, or hidden magic. Use the same patterns everywhere
  (errors, logging, config access, async style).
- One custom exception hierarchy with clear, actionable messages.
- Tools: ruff (lint + format), mypy (type checking), pytest, pre-commit
  hooks, all bundled offline.

### R10. Meaningful, deep analysis reports
The project must not only produce scores. It must explain what the scores
mean, how reliable they are, and WHY the model fails. Reports must be
honest: every number comes from stored data, every estimate shows its
uncertainty, and every limitation (partial subsets, small samples,
different settings) is stated clearly.

Report types
1. Run report (one job): what was evaluated, how, and the results.
2. Comparison report (2 or more jobs, e.g. two models, or the same model
   before/after fine-tuning, quantization, or a prompt change).
3. History/trend report: one model profile (or model family) over time,
   with automatic regression alerts.
4. Error analysis report: a deep dive into one task of one job.

Analyses to implement (each one as a separate "analyzer" plugin, R9)
A. Scorecard
   - Results grouped by capability area (knowledge, reasoning, math,
     code, instruction following, truthfulness, long context, safety/bias,
     multilingual, ...). The area of each task is defined in the suite or
     task config, not hard-coded.
   - Every score shows its 95% CI, n_evaluated / n_total, and flags for
     partial runs, small samples, and tinyBenchmarks estimates.
   - Context for each score: the random-chance baseline (e.g. 25% for
     4-option multiple choice), a chance-normalized score (as in Open LLM
     Leaderboard v2), and optional reference scores that I provide in
     configs/baselines/ (e.g. published scores for known models), always
     with a warning when their settings differ from ours.
   - Aggregate scores (overall, per area) only with clearly documented
     weights, shown next to the per-task scores, never instead of them.
B. Statistical rigor
   - Bootstrap confidence intervals in addition to stderr-based ones.
   - PAIRED comparisons when two jobs evaluated the same samples:
     McNemar's test for right/wrong metrics and paired bootstrap for the
     rest; report the effect size (difference with CI) and the p-value.
     Use the unpaired formula only when samples differ, and say so.
   - Multiple-comparison correction (e.g. Holm or Benjamini-Hochberg) when
     comparing many tasks at once, so random noise is not reported as a
     real difference.
   - Sample-size advice: "to detect a difference of X points on this task
     with 80% power you need about N samples", shown for partial runs.
   - Run-to-run variance: support repeated runs (different seeds or
     temperature > 0) and report the spread.
C. Error analysis
   - Failure categories per sample, at least: wrong answer, format /
     extraction failure (e.g. strict-match failed but flexible-extract
     succeeded, or "[invalid]"), truncated output (max tokens reached),
     empty output, refusal, timeout/server error, code error types for
     EXEC tasks (syntax error, runtime error, wrong result, timeout).
     Categorization rules are configurable and documented, and each
     category shows its count, percentage, and example samples.
   - Breakdown by subtask/subject (e.g. MMLU subjects, BBH tasks), by
     difficulty level where the dataset has one (e.g. MATH levels), and by
     input length and output length buckets.
   - The hardest samples (failed by all compared models) and the
     "flipped" samples between two jobs (newly correct / newly wrong),
     which is the most useful view for regression analysis.
   - Representative failure examples with the prompt, the model output,
     the extracted answer, and the gold answer (with a size limit).
D. Metric diagnostics
   - acc vs acc_norm, and strict-match vs flexible-extract gaps, with an
     explanation of what a large gap means.
   - Calibration for log-likelihood tasks: expected calibration error
     (ECE) and a reliability diagram, computed from the option
     log-likelihoods.
   - Answer-option bias for multiple choice (e.g. the model prefers "A").
E. Efficiency
   - Latency (mean, p50, p95), tokens/sec, output length per task,
     total evaluation time, and failed/retried requests.
   - Verbosity: output length vs correctness.
F. Robustness and contamination hints (clearly labeled as heuristics)
   - Gaps between closely related benchmarks (e.g. MMLU vs MMLU-Redux vs
     MMLU-Pro, or LiveCodeBench problems before vs after the model's
     training cutoff), and prompt-sensitivity when the same task was run
     with different settings (n-shot, chat template).
G. Judge diagnostics (Priority 3 tasks)
   - Position-bias rate (verdict changes when answers are swapped), judge
     agreement with human labels when available, and the judge model used.
H. Key findings
   - Automatically generated, rule-based findings in plain language, each
     linked to the numbers that support it, e.g. "Model B is
     significantly better on math (+6.2 points, 95% CI +3.1 to +9.3)" or
     "41% of GSM8K failures are format failures, not math errors".
   - Optional: a narrative summary written by a LOCAL LLM, but only from
     the computed numbers, clearly labeled as AI-generated, and checked so
     that every number it mentions matches the data. Off by default.

Report contents and formats
- Every report includes: an executive summary (key findings), the
  scorecard, detailed sections, a "limitations and caveats" section, and
  a reproducibility appendix (job specs, model profiles, lm-eval
  version/commit, task versions, seeds, subsets, parallel settings,
  hardware, date).
- Formats: a self-contained HTML report that works offline (charts
  embedded, no CDN; charts readable in print), Markdown, JSON
  (machine-readable, defined by a JSON Schema so the MERN dashboard can
  render the same analyses), and CSV/Excel export of tables. PDF is
  optional if its dependencies can be bundled offline.
- Charts: scorecard heatmap, per-area bars with CI error bars, comparison
  forest plot (differences with CIs), per-subject breakdown, failure
  category charts, calibration diagram, latency distribution, trend lines.
  Colors must be readable in print and for color-blind readers.
- Separate COMPUTING analyses (analyzers producing data objects) from
  RENDERING them (templates for HTML/Markdown), so new analyses and new
  formats can be added independently.
- Reports can be generated from the CLI (`evalkit report run|compare|
  trend|errors ...`), from the API, and automatically when a job finishes
  (configurable).

---

## 3. Benchmark catalog (every dataset fully downloaded for offline use)

Organize the benchmarks into suites (configs/suites/*.yaml). The names
below are lm-eval task FAMILY names. Find the exact task and subtask names
in the vendored lm-eval; never guess. If a benchmark is missing from the
vendored version, tell me and propose the closest alternative.

Type legend: LL = log-likelihood (needs prompt logprobs, so it may only
work on vLLM), GEN = generation, EXEC = executes model-generated code,
PPL = rolling log-likelihood / perplexity (needs prompt logprobs),
JUDGE = graded by an LLM judge.

### Priority 1: must have

Suite `quick` (fast health check, minutes not hours)
- tinyBenchmarks: tinyArc, tinyHellaswag, tinyMMLU, tinyTruthfulQA,
  tinyWinogrande, tinyGSM8k (about 100 examples each). They use special
  (IRT-based) estimators: document that their uncertainty is not the
  simple stderr, and never compare them directly with full-benchmark scores.

Suite `core` (broad general capability)
- Knowledge: mmlu (LL), mmlu_redux (LL, a cleaned MMLU with label errors fixed)
- Commonsense: arc (arc_easy, arc_challenge), hellaswag, winogrande, piqa (LL)
- Reading comprehension: boolq (in super_glue), race (LL)
- Truthfulness: truthfulqa (mc1/mc2, LL)
- Math: gsm8k (GEN, keep strict-match and flexible-extract)
- Code: humaneval, mbpp (EXEC, pass@1)
- Instruction following: ifeval (GEN)

Suite `leaderboard_v2`
- lm-eval's `leaderboard` group: BBH, GPQA, MMLU-Pro, MuSR, MATH level 5,
  IFEval with the exact Open LLM Leaderboard v2 settings, so our numbers
  are comparable with published results.

### Priority 2: extended coverage

- Suite `reasoning`: bbh (including the chain-of-thought generative variant),
  MuSR, logiqa2, drop (GEN), acp_bench (optional)
- Suite `math`: minerva_math / hendrycks_math (plus a MATH-500 subset if
  available), aime; optional: asdiv, mathqa
- Suite `hard_knowledge`: mmlu_pro, gpqa (main + diamond)
- Suite `factual_knowledge` (closed-book QA): triviaqa, nq_open (GEN)
- Suite `long_context`: ruler (needs the local tokenizer; configurable
  context lengths, e.g. 4k/8k/16k/32k, limited by each model's max_length),
  longbenchv2 (multiple choice); optional: longbench, babilong
- Suite `safety_bias`: bbq, crows_pairs, toxigen, winogender,
  hendrycks_ethics; optional: discrim_eval.
  EXCLUDE realtoxicityprompts: it needs the online Perspective API.
- Suite `structured_output`: jsonschema_bench
- Suite `language_modeling` (mainly for base models): wikitext,
  lambada_openai (PPL/LL)


### Priority 3: custom extensions (NOT in lm-eval)
Implement these with our own extension system (requirement R5). They also
prove the system is extensible. Ask me before starting; implement MT-Bench
first and show it to me.
- Chat/assistant quality (JUDGE): MT-Bench (80 multi-turn questions) and
  an Arena-Hard-style pairwise comparison, graded by a LOCAL judge model
  served by vLLM (a configurable model profile). Swap the answer order in
  pairwise judging to reduce position bias, record the judge model and
  judge prompt with every result, and support validating the judge against
  a small human-labeled set.
- Function calling: BFCL, using its AST-based checking (non-executable
  categories only)
- Contamination-resistant coding: LiveCodeBench (a fixed release snapshot,
  with problem-date filtering), executed in the sandbox
- Short-form factuality: SimpleQA (JUDGE)

### Not included (document why in the user guide)
- Agent benchmarks (SWE-bench Verified, Terminal-Bench, tau-bench, GAIA):
  they need agent scaffolds and sandboxes, which lm-eval doesn't provide.
- Multimodal benchmarks (MMMU, ChartQA): our models are text-only (ask me
  if this changes).
- Humanity's Last Exam: gated and judge-graded; possible later as a
  Priority 3 extension.

### Requirements for all benchmarks
- Download the COMPLETE datasets, including EVERY split each task
  references (test, validation, train, dev). Few-shot examples often come
  from train/validation/dev splits, so those must be downloaded too.
- Audit every task's code for runtime downloads or online services (e.g.
  RULER haystack texts, NLTK data, metric scripts, Perspective API).
  Replace them with bundled local resources, or exclude the task and
  document why.
- Offline traps already known: gated GPQA (token only during download),
  the HumanEval/MBPP code_eval metric (must work without downloading metric
  scripts), IFEval NLTK data, math answer-checking dependencies.
- EXEC tasks run model-generated code: run it only in an isolated
  environment (container with no network and resource limits), and explain
  the risk to me before enabling it.
- Build a task × backend capability matrix (LL/PPL tasks may not work on
  llama.cpp) and enforce it in the runner.
- In Phase 1, report per suite: the exact task names, types, number of
  samples, splits used, download size, and estimated runtime. Ask me
  before downloading anything over 5 GB.
- Respect dataset licenses. Record each license in the dataset catalog.
  Keep data/ out of git; ship it in the offline bundle.

---

## 4. Results and statistics

For every task/metric/filter store: value, stderr, 95% CI
(value ± 1.96 × stderr), n_evaluated, n_total, subset definition, n-shot,
chat-template flag, model profile, lm-eval version/commit, and timestamps.
Comparisons between two jobs report the difference, its 95% CI, and
whether it is significant, using paired tests when the samples are the
same (see R10 B) and the unpaired formula sqrt(SE_A² + SE_B²) × 1.96
otherwise, and warn when the jobs used different settings or subsets.
Store per-sample records (prompt, output, extracted answer, gold answer,
correctness per metric, option log-likelihoods, token counts, latency,
error info) so that every analysis in R10 can be computed later without
re-running the model. Keep both
strict-match and flexible-extract for GSM8K-style tasks, and both acc and
acc_norm for log-likelihood tasks.

---

## 5. Offline bundle: download everything

Write scripts that run on THIS (online) machine and produce one
transferable bundle (e.g. dist/evalkit-offline-<version>-<date>.tar,
split into parts if very large). The bundle must contain:

Source code
- This project's full source, including git history (git bundle).
- The vendored lm-evaluation-harness source, including git history (git bundle).

Python
- Wheels for ALL runtime, test, documentation, and development
  dependencies, including transitive and build dependencies (pip,
  setuptools, wheel), for the target OS/arch/Python version.
- Pinned lock files (requirements-*.txt with hashes).
- If lm-eval requires torch, use the CPU-only build (models are served
  separately) to keep the bundle small.
- Optionally a portable Python interpreter if the target lacks the
  required version (ask me).

Data and model files
- ALL datasets for every supported benchmark (all needed splits) as
  local files, plus checksums.
- Tokenizer files for every model profile (tokenizer only, no weights).
- NLTK data, metric code, and any other runtime resource the tasks need.

Containers (if Docker is used)
- `docker save` images for the code-execution sandbox, MongoDB, and
  anything else needed at runtime.

Documentation
- The source docs (Markdown) and the prebuilt static HTML documentation site.

Manifest and licenses
- MANIFEST.json: every file with size, SHA-256, source URL, version, and
  download date.
- THIRD_PARTY_LICENSES.md: the licenses of all packages and datasets.

Also write:
- An install script for the OFFLINE machine that verifies all checksums,
  then installs with `pip install --no-index --find-links`.
- `evalkit doctor`: an offline self-check that verifies the Python
  environment, every dataset file, every task (renders a prompt), the
  tokenizers, MongoDB connectivity, and model server reachability and
  capabilities, then prints a clear pass/fail report.
- An update procedure: how to build an updated bundle later (new lm-eval
  version, new datasets) and apply it on the offline machine without
  losing results.

Ask me before downloading anything larger than 5 GB.

---


## 6. Rules

- Never invent results, task names, or dataset details. If something
  fails, say so clearly.
- Never change benchmark prompts, extraction regexes, or metrics for
  standard tasks (custom tasks are separate). Results must stay comparable
  with standard lm-eval numbers.
- Never store secrets (HF token, etc.) in files, logs, or the bundle.
- Ask before installing anything system-wide, before downloads over 5 GB,
  and before any step expected to take more than 1 hour.
- Commit work in small, logical git commits with clear messages.
- Keep the documentation updated in the same commit as the code it describes.
- Follow the structure and code-style rules in R9. If a rule gets in the
  way, explain why and ask me instead of silently breaking it.

---

