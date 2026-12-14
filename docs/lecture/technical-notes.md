# Building an LLM evaluation system — technical notes

Companion document to the lecture deck `docs/lecture/llm-evaluation-lecture.pptx` (41 slides in four parts, ~43 minutes; version 2, December 2026; slides 35–40 added 2026-12-01). The spoken commentary is in `lecture-script.md`. For every slide there is a section **"Slide N — title"** with the technical background, the concrete problems met while building **evalkit** (`D:\cosmos\eval_project`) and **eval_dashboard** (`D:\cosmos\eval_dashboard`), how each was solved (file paths, functions, config keys, numbers) and what remains open. An appendix collects the formulas, a glossary and an index that maps every known issue to the section that covers it.

**Conventions.** Paths starting with `src/evalkit/`, `configs/`, `tasks/` or `lm-evaluation-harness/` are relative to `eval_project/`. Paths starting with `server/`, `client/`, `scripts/` or `docs/` are relative to `eval_dashboard/`. Numbers come from the two projects' documentation (evalkit: `eval_project/doc/**.html`; dashboard: `docs/site/developer-guide.html`, `docs/site/user-guide.html` and their Markdown twins `docs/DEVELOPER_GUIDE.md` / `docs/USER_GUIDE.md`) and were cross-checked against the source where a function or constant is named. Items marked *(doc only)* are measured values that could only be read from the docs (for example results of stored jobs), not re-derived. Where the documentation contradicts itself or the code, this is stated explicitly.

**Source of truth.** evalkit wraps EleutherAI lm-evaluation-harness **v0.4.13**, vendored in `lm-evaluation-harness/` and pinned to commit `ddd67220430a2470529f25fd5c05a576ca1057a0` (`src/lm_eval_pin.json`). The dashboard never re-implements evalkit semantics: it mirrors evalkit's headline-metric choice and subtask combination (`server/src/services/stats.js` header comment) so that the web UI shows the same numbers as `python main.py report`.

---

---

<!-- Introduction -->

## Slide 1 — Building an LLM evaluation system

### Structure of the lecture (v2)

| Part | Slides | Time | Content |
|---|---|---|---|
| Introduction | 1 | 0:45 | title and agenda |
| 1 — Overview of model evaluation | 2–7 | 7:15 | 1.1 why evaluation is necessary · 1.2 technical challenges and their solutions · 1.3 concepts and methods |
| 2 — Evaluation metrics and benchmarks | 8–17 | 11:00 | 2.1 every metric with a worked example, standard errors, intervals, McNemar, Holm · 2.2 benchmarks grouped by the metric they use |
| 3 — eval_project and eval_dashboard | 18–26 | 8:30 | 3.1 architecture and components · 3.2 distinctive features · 3.3 step-by-step use |
| 4 — Trends and state of the art | 27–40 | 14:15 | 4.1 evolution of evaluation · 4.2 latest published results by benchmark, incl. the 2026 frontier · 4.3 latest benchmarks and what our system can run |
| Closing | 41 | 1:00 + Q&A | takeaways |

The spoken commentary for every slide (identical to the deck's speaker notes) is in `lecture-script.md` / `lecture-script.html`. The previous 26-slide version of the deck is kept as `build/llm-evaluation-lecture-v1.pptx`; this document was re-mapped to the new numbering, and all technical content of the first version is preserved in the sections below.

---

<!-- Part 1 -->

## Slide 2 — Part 1 — Overview of model evaluation

Part 1 divider. Agenda: 1.1 why evaluation is necessary (slide 3), 1.2 technical challenges and solutions (slides 4–5), 1.3 concepts and methods (slides 6–7). No technical content of its own.

## Slide 3 — Why model evaluation is necessary

### Decisions that evaluation drives

| Decision | Question | What the evaluation system must provide | Where in our system |
|---|---|---|---|
| Checkpoint selection | which training checkpoint to keep | scores per checkpoint in training order, with intervals | Model progress (`server/src/services/progress.js modelProgress`), checkpoint label/step on each evaluation |
| Regression detection | did a change make something worse? | significance against the previous checkpoint, automatic alert | `progress.js compareScores`, `checkpointAlert`, Trends & regressions (`analysis.history`) |
| Model comparison | is B better than A? | paired test on identical documents, multiple-comparison correction | Compare (`analysis.compare`, `stats.js pairedDifference/mcnemarExact/holmAdjust`), `python main.py report compare` |
| Release gating | does the model meet the bar? | fixed suite, full runs, documented settings | suites in `configs/suites/`, job manifest, run report limitations |
| Claim verification | do published numbers hold for us? | reproduction suites, like-for-like mapping | `qwen3_base_report`, `report reference`, Reference → Compare with mine |

The **cost of being wrong** is that every one of these decisions is taken on the number shown: a 0 % MATH score from a broken library, a GSM8K score 2.4 points low from a string comparison, or a 14-point shift from a 50-question sample would each lead to keeping the wrong checkpoint or rejecting a good model. The four silent bugs are documented in detail below.

### Technical explanation

Evaluation answers four engineering questions: *which* model or checkpoint to ship, *whether* training regressed, *whether* a published claim holds on our hardware and settings, and *where* the model fails. All four are decisions under uncertainty, so an evaluation system must deliver not only numbers but also (a) their precision, (b) the exact conditions they were measured under and (c) the raw per-document evidence.

### The four "silent bugs" on the slide

All four were found during development and none of them raised an error.

1. **MATH scored 0 % on Windows.** `math_verify` enforces a 5-second timeout per `parse`/`verify` call by starting a process. On Windows this failed (`OSError: [WinError 6]` / `WinError 5` in the log), `parse` silently returned `[]`, and every MATH answer was counted wrong. **Fix:** `compat.install_math_verify_fix()` (`src/evalkit/compat.py`, wrapper `run_with_timeout()`) calls math_verify without its own timeout and enforces 5 s with a daemon thread; it is a no-op on POSIX and must run before any task's `utils.py` imports math_verify, so it is installed from `offline.install()`. Results now match Linux. **Remaining:** MATH results produced before 2026-11-24 must be rerun.
2. **GSM8K: 32 of 1,319 correct answers scored wrong.** lm-eval's `exact_match` compares strings after `regexes_to_ignore` (`","`, `"\$"`, `"(?s).*#### "`, `"\.$"`), so `"$16.00"` becomes `"16.00"`, which is not `"16"`. **Fix:** the custom filter `canonical_numbers` (`tasks/reference_reproduction/utils.py`) inserted between the regex filter and `take_first` in `evalkit_gsm8k*` strips `$`, thousands separators, a final `.` and trailing zeros. Qwen3-4B-Base: 85.29 → 87.72 (published 87.79).
3. **6–40 % of greedy generations differed between two identical vLLM runs** (measured 2026-11-24, *doc only*). vLLM's outputs depend on how requests are batched (floating-point non-associativity in batched kernels). Log-likelihood tasks are unaffected. **No fix possible on the client side**; mitigation is to compare several runs with `python main.py report runs <jobs…>` (mean ± SD) and to treat single-run generation differences of a point or two as noise.
4. **HellaSwag +13.9 points from a 50-document sample.** In the first reproduction run (`qwen25_base_report_1h`, Qwen2.5-0.5B) a 50-document HellaSwag subset differed from the published value by 13.9 points — about two standard errors at n = 50 (SE ≈ √(0.25/50) ≈ 7 points). **Fix:** suite-entry limits sized per benchmark and the precision column in reports (Slide 13).

### Lesson

The general defence is: store everything per document (prompt as sent, output, extracted answer, per-filter metrics, tokens, latency, hashes — `samples.jsonl`), compute diagnostics automatically (extraction failures, truncation, empty answers, request errors — `src/evalkit/reports/diagnostics.py`), and attach intervals to every number.

## Slide 4 — Technical challenges and solutions (1/2)

The slide pairs each challenge with a general solution and our implementation. Detailed background for reproducibility (prompts, templates, few-shot, extraction, decoding, thinking models, harness semantics) follows here; offline data and contamination are covered at the end of this section; sampling error is detailed under Slides 13–14.

### 1. Prompts and chat templates

- **Prompt assembly** (lm-eval `ConfigurableTask.fewshot_context()`): system message (`system_instruction` + `description`), few-shot pairs as user/assistant turns (`target_delimiter " "`, `fewshot_delimiter "\n\n"`), the evaluated document as user turn, plus `assistant(gen_prefix)` if the task has one. Without a template the messages are concatenated (roles vanish); with a template the model's `apply_chat_template` renders them.
- **`fewshot_as_multiturn` is always True** (lm-eval 0.4.13 default; evalkit does not pass it) → under a chat template few-shot examples are separate turns. Single-turn concatenation is not configurable.
- **Delimiter change:** under a chat template, multiple-choice options are scored as "A", not " A", right after the assistant header — e.g. `…<|im_start|>assistant\n<think>\n\n</think>\n\n` + "A".
- **Template args not forwarded:** lm-eval's `TemplateAPI.apply_chat_template` passes no extra arguments, so `enable_thinking` could not be set. **Fix:** `EvalkitCompletions.apply_chat_template()` renders locally with `tokenizer.apply_chat_template(..., **chat_template_args)`; on the chat endpoint the args travel as `chat_template_kwargs` in the request body.
- **Qwen3/3.5 think by default.** Leaving `thinking` unset does *not* mean off. Profiles set `thinking: true|false`, which `_apply_thinking()` (`src/evalkit/config/models.py`) maps to `chat_template_args.enable_thinking`, refusing non-booleans, a missing `apply_chat_template: true` or a contradicting value. Measured template behaviour: thinking on → prompt ends `<|im_start|>assistant\n<think>\n` (open block); off → empty closed block `<think>\n\n</think>\n\n`; with `continue_final_message` (a `gen_prefix`) the template **closes** the thinking block before the prefix — which is why thinking mode refuses gen_prefix tasks.
- **Guards:** at job start `thinking.verify_template()` renders a probe ("What is 2 + 3?") and checks with `thinking_open()` that the last `<think>` comes after the last `</think>` (needs the local tokenizer even for the chat endpoint); on every completions generation request `_ReplicaMixin._require_open_thinking()` decodes the last 32 prompt tokens. **Limitation:** chat-endpoint prompts are not checked per request.
- **Prompt edits and resume:** the request-cache key is the full prompt, so a changed prompt is a cache miss, but task-YAML edits are **not** detected on resume (finished tasks keep old prompts) → start a new job. The dummy backend's template refers to a tokenizer that is not shipped, so the dummy profile must keep `apply_chat_template: false`.

### 2. Few-shot sampling

The default `ContextSampler` draws from one `random.Random(1234)` per task object (evalkit passes `fewshot_random_seed=1234`, `runner/job.py SEEDS`) and the draws are consumed **in document order**. Consequence: with a `--limit` subset, document 17 receives different examples than in a full run. The same subset is reproducible (reruns and resumes match). `first_n` samplers (MMLU) are unaffected. With few-shot split = test split, lm-eval samples n + 1 and removes the evaluated document. `fewshot_config.fewshot_indices` has no effect in this version (sampler created with `rnd=None`). A missing few-shot split silently falls back to train → validation → test (with a warning) — download it and set `fewshot_split`.

### 3. Answer extraction

- lm-eval filters: `take_first`, `take_first_k`, `majority_vote`, `regex` (`group_select`, fallback `"[invalid]"`), `multi_choice_regex`, whitespace/case/map/format_span, `custom`.
- **Card multiple-choice extractor** `extract_choice()` (`tasks/qwen35/utils.py`) tries in order: JSON `"answer": "X"`, `'answer': 'X'`, `answer\W{0,4}(?:is|:)\W{0,6}\(?X\)?`, `答案[:：]X`, `\boxed{X}`; the first pattern with any match wins and its *last* match is used; fallbacks: a last line that is a single letter or restates an option. Each form seen in real output (`\boxed{"A"}`, a lone `**B**`, a restated option, "答案") has a unit test.
- **U+0008:** the model sometimes writes the backspace control character instead of `\b`, so `\boxed{C}` arrives as `\x08oxed{C}` → `unbackspace()`.
- **HMMT crash** (`'list' object has no attribute 'rfind'`): with `take_first_k`, `process_results` receives a nested list → flattened. HMMT scoring: last `\boxed{}` with normalisation (`last_boxed`, `_normalise`, `math_equal`), else math_verify; `avg_at_n` over `repeats: 4`.
- **Diagnostics:** `INVALID_EXTRACTIONS = {"[invalid]", "", "None"}` counted per filter (`reports/diagnostics._extraction_failures`); `answer_found` / `boxed_found` extraction-rate metrics next to every Qwen3.5-card score; the strict vs flexible gap.
- **No general rescore command:** `sandbox score` only executes awaiting tasks; any other re-scoring must be recomputed from `samples.jsonl` with `results.scalar_metric_row()` and must not be written back into the job. The reasoning text is not stored and outputs are already stop-cut.

### 4. Decoding

- **Parameter layers** (Slide 20) and "send every sampling knob explicitly": unsent parameters fall back to the vLLM server's `--generation-config` defaults.
- Payload mapping (`_create_payload`): `do_sample` popped; `max_gen_toks` → `max_tokens`; `until` → `stop`; other keys passed through; `seed` always sent.
- **HF backend:** lm-eval's HFLM used a fixed 256-token limit and the model folder's `generation_config.json` (Qwen2.5-0.5B `max_new_tokens: 2048` overrode the limit; Qwen2.5-0.5B-Instruct's `repetition_penalty: 1.1` / `top_k: 20` changed greedy answers). **Fix:** `backends/hf_model.EvalkitHF` (registered as `evalkit-hf`) takes the limit from the profile and `neutral_generation_config()` keeps only bos/eos/pad/decoder_start ids.
- **Batch non-determinism** of vLLM greedy decoding (6–40 % differing outputs): unfixable client-side; compare several runs (`report runs` refuses jobs with identical sampling seeds or different settings).
- **Same seed → same sample:** per-repeat seeds (Slide 11).
- **Recommended practice** (reproducing-published-scores page): one decoding setting per model and mode for every benchmark; run the developer's recommended setting *and* a greedy control; with sampling run 3–5 times and report mean ± SD. Developer settings: Qwen3 report thinking T 0.6/top_p 0.95/top_k 20, non-thinking T 0.7/top_p 0.8/top_k 20/presence 1.5; Qwen3.5-4B card thinking T 1.0/top_p 0.95/top_k 20/presence 1.5.

### 5. Thinking models

- **Stops inside reasoning:** strings like GSM8K's "Question:" appear inside the reasoning. **Fix:** in thinking mode `payload.pop("stop")` and the task's stops are applied only to the answer after the last `</think>` (`thinking.split_answer()`, `lm_models.split_chat_choice()`).
- **Unfinished thinking:** if the budget runs out, the answer is `""` and counted wrong; records carry `thinking_finished`, tasks `thinking_unfinished`, and a log warning reports both units ("9 of 30 questions (21 of 120 answers)", helper `executor._empty_answers`). IFBench loses ~14 % this way; MMLU-Pro 32/1,000 in one run and 27 in another *(doc only)*. The dashboard imports `n_thinking_unfinished` into task stats and shows it on the Performance tab.
- **Chat endpoint:** with a reasoning parser the server returns `reasoning_content` separately; `finish_reason: length` with empty content = unfinished. A null content (parser moved everything to reasoning) becomes `LMEVAL_MODEL_NONE_ANSWER_PLACEHOLDER` (`""`) and is scored wrong.
- **Refusals in thinking mode:** MC/PPL tasks, gen_prefix tasks (RULER, `*_instruct` code), bare-code EXEC tasks (unless `chat_code`). `all_generation` (143 tasks) runs in both modes. Compare results only within the same mode.
- **HF path differs:** stops stay active during generation, an unfinished answer is returned whole, no per-request seed, no request log (latency null).
- `python main.py check-thinking --model M` sends one completions and one chat request (expects reasoning before `</think>` and the answer 391).

### 6. Harness semantics

- **Group scores** recomputed by evalkit, always size-weighted (Slide 5).
- **Headline chosen by position:** `choose_primary()` ranks rows by `PRIMARY_METRICS` (`mt_bench_score, simpleqa_correct, acc_norm, acc, exact_match, prompt_level_strict_acc, pass@1, pass_at_1, f1, em, mc2, score, word_perplexity`) then `PRIMARY_FILTERS` (`strict-match, none, all, get-answer, flexible-extract`); unlisted names get rank 99 and ties fall to the order in which `process_results` returned keys — that is how HMMT `avg_at_n`, HallusionBench aAcc and SimpleVQA `match_proxy` become headlines, and why MMBench's headline is per-rotation acc, not `circular_acc`. The dashboard mirrors the same lists (`stats.js PRIMARY_METRICS/PRIMARY_FILTERS`, `choosePrimary` = lexicographic min).
- **Cache semantics:** `CachingLM` key = SHA-256 of `json.dumps([method, *args])` (the model name is not part of it → one job = one profile); what is cached is the post-processed answer (thinking removed, stops applied), so a change to response parsing does not invalidate cached answers → new job.
- **Silent left truncation:** on the completions endpoint prompts longer than `max_length − max_gen_toks` are left-truncated with only a warning; the stored prompt is the untruncated one → compare `prompt_tokens` with `max_length − max_gen_toks`. On the chat endpoint there is no length check; vLLM returns 400 and all retries are burned. `_count_truncated` flags outputs at ≥ 98 % of the limit but uses the profile-level `max_gen_toks`, not per-task overrides, so it over-counts.
- **Retries:** lm-eval `TemplateAPI` retries *every* exception (`stop_after_attempt(max_retries)`, `wait_exponential(multiplier=0.5, min=1, max=10)`); `max_retries` is the total number of attempts; an HTTP 400 for an over-long prompt burns all attempts; the timeout counts from `session.post()` (queueing excluded). One exhausted request fails the whole task; answered requests survive via the cache hook (`add_partial`).
- **Tokenizer mismatch is not detected:** LL requests are sent as token ids; a wrong tokenizer silently gives near-chance log-likelihoods. Tokenizer lookup (`tokenizers.find_tokenizer`): exact name → name without quantisation suffix (-FP8, -AWQ, -GPTQ-Int4) → case-insensitive repo name → explicit `tokenizer:`.
- **lm-eval quirks:** a broken YAML disappears from the index (DEBUG log only); a later `include_path` overrides a built-in task of the same name (hence evalkit's `evalkit_*` prefix); `include:` is a shallow merge (nested `generation_kwargs` replaced); on Windows task modules are registered by full path (the `"/lm_eval/tasks/"` check matches forward slashes only); `samples=[]` means all documents; `predict_only` forces `log_samples`; registering a filter twice with `@register_filter` raises (prefer `!function`); two YAMLs with the same task name shadow each other ("the task ignores your edits").

### Offline data

Requirement: nothing is downloaded at run time and nothing is cached on disk ("the one rule"). Implementation:

- **Environment before any import:** `paths.apply_offline_env()` (called by `cli.main()` before anything imports huggingface_hub) sets `HF_HUB_OFFLINE`, `HF_DATASETS_OFFLINE`, `TRANSFORMERS_OFFLINE=1`, `HF_HOME`/`HF_DATASETS_CACHE` under `outputs/.tmp/<pid>/hf`, `NLTK_DATA=data/nltk_data`, `DISABLE_MULTIPROC=1`, `LM_EVAL_LOCAL_FILES_DIR=data/raw/ruler`. lm-eval is imported only inside functions, after `offline.install()`.
- **Patch, don't fork:** `offline.install()` (idempotent) replaces the module attributes `datasets.load_dataset` (`_patched_load_dataset`, name kept with `functools.update_wrapper`) and `evaluate.load` (`_patched_evaluate_load` → `data/raw/evaluate_metrics/<name>/<name>.py`). The local route is taken only for a plain repo-id string that `local_repo_dir()` finds; anything else (e.g. `load_dataset("json", data_files=…)`) goes to the original. **Limitation:** it works only because lm-eval calls `datasets.load_dataset` via the module attribute; a `from datasets import load_dataset` inside lm-eval would bypass it.
- **Locating data:** `data/converted/<org>/<repo>` first (script-based datasets converted to parquet: logiqa2, hendrycks_ethics), then `data/hf/<org>/<repo>`, then registry names.
- **Config/split inference from file names only** (`offline.resolve()`): `OVERRIDES[(repo, name)]` → task `data_files` → config folder → config prefix (`math` vs `math_algebra` problem: a prefix config merges configs unless separated) → whole repo. Split from the stem with `SPLIT_WORDS = ("train","test","validation","dev","val","prompt")`; `dev`/`val` are deliberately *not* normalised to `validation`. Oddly named splits via `SPLIT_RENAMES` (IFEval `ifeval_input_data → train`, SuperGPQA `SuperGPQA-all → train`, MMLU-Redux 2.0 `train → test`, JSONSchemaBench `val → valid`, MuSR `murder_mystery → murder_mysteries`, Paul Graham essays `essays → train`, AIME repos, BBQ …; the source has more entries than the docs list).
- **Formats:** `BUILDER_BY_EXT` (.parquet, .jsonl/.json, .csv, .tsv with `\t`, .arrow); mixed builders → `LocalDatasetError("mixed file types")`; lossy CSV exports next to `.arrow` data are ignored (MMLU-Redux).
- **No persistent cache:** `load_local()` drops `trust_remote_code`, `data_dir`, `revision`, `verification_mode`, `token`, converts with the packaged builder into a `tempfile.mkdtemp()` under `outputs/.tmp/<pid>/` with `keep_in_memory=True`, deletes the folder in `finally`; `_remove_stale_scratch()` removes folders of dead PIDs (psutil). **Limitations:** files are re-parsed at every task build (twice per job) and all splits are converted even when one is requested.
- **Errors:** `LocalDatasetError` ⊂ `DataNotFoundError`; `plan._is_missing_local_data()` walks `__cause__`/`__context__` so the RunError says the data is not in `data/`, nothing left the machine, and suggests `--exclude` or `check-data`.
- **How many tasks are actually runnable?** `python main.py check-data` (`datacheck.audit()`) only checks that files exist (statuses ok / custom / unknown / not_downloaded / missing / broken; `--load` loads every split; custom-dataset tasks are reported "custom" without loading). The dashboard's `server/python/verify_datasets.py` therefore **builds** every candidate leaf task (spawn-context pool, 4 workers, `maxtasksperchild=200`, offline TaskManagers, evalkit `inspect_task`, 300 s per task) and requires documents. Result (`runtime/catalog/verified.json`, 2026-11-27, 298.7 s): **13,296 entries; 11,944 unavailable (no local data); 92 error (files present but build fails: ModuleNotFoundError 32, ConnectionError 26, other Exception 19, OfflineModeIsEnabled 13, FileNotFoundError 2 — unitxt, tinyBenchmarks, planning libraries, Hub-only data); 1,260 ok.** Nuance: the 13,296 and 1,260 include evalkit's two own evaluations `mt_bench` and `simpleqa`, so strictly 1,258 lm-eval leaves + 2. The evalkit docs give other counts at other dates (≈ 1,189 runnable on the installation page; 1,256 with data of 13,294 defined on the benchmark-coverage page; the on-disk `outputs/data_check.json` of Nov 23 says 1,089 ok of 13,181) — all consistent with "about 1,250 of about 13,200", the differences being date and method.
- **Offline bundle:** `python main.py bundle build --out <folder outside the project>` (~1 min, ~2.4 GB: code, configs, tasks, tests, harness without `.git`, wheels for Windows and Ubuntu (Python 3.12, no torch), `data/`, `doc/`, `BUNDLE_MANIFEST.json`, `SHA256SUMS.txt`); install with `pip --no-index --find-links wheels/<platform> --find-links wheels/common`. Verified 2026-11-23 with all HTTP(S) routed to a dead proxy. Deviation: git history not bundled (REQUIREMENTS asked for git bundles). Dataset licences: 37 datasets have no licence on their card.

### Contamination

No decontamination is performed; mitigation by benchmark choice (LiveCodeBench date window, MMLU-Redux) and by reading published-score gaps with care. Limitation stated in Slide 6.

## Slide 5 — Technical challenges and solutions (2/2)

The slide covers code execution, judge bias, cost/latency, comparing with published numbers, and failures in long runs. Code execution, judges and cost are detailed below. **Comparing with published numbers** — the aggregation and mapping rules — follows in the subsection "Aggregation: why published numbers differ" below, and the reproduction work in Slide 26. **Failures in long runs** (evalkit stops at the first failed task; the Windows `job.json` race) are detailed under Slide 21.

### Sandboxed code execution (`src/evalkit/sandbox/`)

- **Flow:** during `run`, EXEC tasks only generate (`predict_only` → lm-eval's `code_eval` never runs); evalkit builds one program per answer (`build_programs`: code + "\n" + tests + "\n" per document × filter × candidate) and runs them (`run_programs`), pass = exit code 0 within the limit; exceptions, failed asserts, `exit()` (SystemExit caught by `child_harness.py`) and timeouts fail. Scoring runs automatically when `configs/sandbox.yaml` has `enabled: true` (enabled by the owner on 2026-11-20); otherwise tasks wait as `awaiting_sandbox` until `python main.py sandbox score <job>`.
- **Local executor** (`local_executor.py`, `child_harness.py`, `win_job.py`): separate process in a fresh empty folder (deleted afterwards), `python -I` on the base interpreter (stdlib only), minimal environment without keys/tokens/proxies (`_minimal_env`); wall-clock and CPU limits; memory limit `program_memory_mb` (512) via Windows Job Object / Linux `RLIMIT_AS`; **process count = 1 enforced by the Windows Job Object** (verified to hold even if the Python guard is bypassed), process group kill on Linux; stdout discarded, last 1 KB of stderr kept; Python guard (`_install_guard`, modelled on OpenAI human-eval's `reliability_guard`) disables socket, subprocess/`os.system`, delete/rename, writes outside the folder, ctypes, multiprocessing.
- **Self-test before every scoring pass** (`run_self_test`): a correct program passes, a wrong one fails, network/write-outside/process/ctypes fail, `exit(0)` does not count as pass, an endless loop is killed. Failure → `RunError: sandbox self-test FAILED, refusing to execute model code`.
- **Docker executor** (`docker_sandbox.py`): `--network none`, read-only FS, unprivileged user, no capabilities, memory/CPU/pids limits (`evalkit-sandbox:1`, 2,048 MB, 2 CPUs, pids 128, tmpfs 256 MB). The image is not in the bundle and Docker on the dev machine was not responding.
- **Remaining risk:** the Python guard runs inside the program's own process and is not a security boundary against deliberately escaping code; network and file access are blocked only by the guard (process creation additionally by the OS on Windows). REQUIREMENTS asked for container isolation; the owner chose the local executor. Recommendations: non-admin account, no sensitive files on the machine, Docker for untrusted code. Settings: `timeout_s 10`, `task_timeout_s` globs, `workers 4`. Many identical `stderr_tail`s indicate an environment problem, not the model.

### Judge bias

Position bias (pairwise order), verbosity/length bias, self-preference (a model grading itself), parsing brittleness and judge drift. Countermeasures in evalkit: the judge must be a different, stronger model on `backend: vllm` (`/chat/completions`); pairwise comparisons always run twice with swapped order; judge model and prompt version (`fastchat-llm_judge@<commit>`) and raw judge outputs are stored; validation commands (`judge validate`); parse failures counted. Only compare scores with the same judge and prompt version. Judged evaluations ignore the profile's `gen_kwargs` and the suite's `limit`/`gen_kwargs` (custom evaluations bypass the parameter chain), but `chat_template_args` apply. `ChatClient` (judges, custom evaluations) differs from the lm-eval path: `requests.post`, round-robin replicas, sleep `min(10, 2**attempt)` (also after the last attempt), no seed, no stops, but `chat_extra_body` + `chat_template_kwargs`; reasoning is not split without a server-side parser. Re-judge by deleting the `judge:` lines in `work/<task>_cache.jsonl`.

### Cost and latency

MMLU 56,168 LL requests (~47 min); `core` ≈ 2.7 h; `leaderboard_v2` 155,867 requests ≈ 2.4 h; `safety_bias` ≈ 11.6 h (BBQ 9.7 h); `qwen35_card_sized` ≈ 13 h on one vLLM server (LongBench v2 4.6 h, HMMT 3.8 h, LiveCodeBench 1.9 h). Thinking profile measured 5,255 tok/s at 64 parallel requests (`max_concurrent_per_replica` 64, `timeout_s` 3600, 30 retries to survive server restarts). Engineering levers: replicas and concurrency (`_setup_replicas()` returns `max(2, per_replica × len(urls))` because lm-eval only takes its async path when `num_concurrent > 1`; `ReplicaPool.slot()` picks the least busy replica; `_condition_for_current_loop()` recreates the asyncio Condition per event loop because lm-eval calls `asyncio.run()` once per gen-kwargs group), partial evaluation (Slide 7), resume with the request cache, `process_memo`. Index build ~7.5 s for ~14,700 names (13,100 tasks, 855 groups, 705 tags). `batch_size` is fixed at 1 so latency is per sample. `requests.jsonl` records latency per request but has no timestamp or task name and sums latency over failed attempts, repeats and earlier resume runs.

### Aggregation: why published numbers differ (detail)

#### Micro vs macro

- **Micro (size-weighted):** v = Σ nᵢ vᵢ / Σ nᵢ, SE = √Σ (nᵢ/N)² SEᵢ². evalkit's rule for every suite entry (lm-eval's `weight_by_size`), dashboard `stats.combine()` / `summarizeEntry()`; reference parts with `aggregate: 'weighted'`.
- **Macro (plain mean):** v = (1/k) Σ vᵢ. Used by the dashboard for the evaluation summary `meanScore`, the Leaderboard **Mean**, Model-progress `meanCommon`/`meanAll`, reference parts with `aggregate: 'mean'` and the averaging of several reference parts (SE = √Σ SEᵢ² / k, assuming independence).

**evalkit limitation:** the combination is *always* size-weighted, even where the lm-eval group YAML says `weight_by_size: false` (e.g. longbench). lm-eval's own group scores are never used because evalkit runs one leaf per call (Slide 20).

#### Published formulas encoded in the dashboard (`server/src/services/references.js`)

- **Open LLM Leaderboard v2** (`importLeaderboardV2`, HF datasets-server rows API on `open-llm-leaderboard/contents`, 100 rows/page, only `Official Providers === true` and not `Flagged`, one row per model name with the maker's org first): uses the **`<bench> Raw` columns × 100**, not the leaderboard's baseline-normalised display scores. `V2_BENCHMARKS`: IFEval = mean of `prompt_level_strict_acc` and `inst_level_strict_acc`; BBH = plain mean of 24 `leaderboard_bbh_*` acc_norm; MATH Lvl 5 = **weighted** over `leaderboard_math_*_hard` exact_match; GPQA weighted acc_norm (data gated); MuSR = plain mean of 3; MMLU-Pro = `leaderboard_mmlu_pro` acc. "Definitions were checked against its detailed result files."
- **Open LLM Leaderboard v1** (`importLeaderboardV1`, `open-llm-leaderboard-old/results` archive for 40 maker orgs, 8 parallel downloads): merges a model's result files using **full-precision runs only** (`model_dtype` float16/bfloat16/float32 — the archive also holds 4/8-bit/GPTQ runs). ARC 25-shot acc_norm, HellaSwag 10-shot acc_norm, TruthfulQA mc2, Winogrande 5-shot acc, GSM8K 5-shot `acc`, MMLU = plain mean of `hendrycksTest-*` acc **only if all 57 subjects are present**; × 100.
- **EvalPlus** (`importEvalPlus`, `evalplus.github.io/results.json`): pass@1 already 0–100 (not rescaled); HumanEval maps to `humaneval` (alt `humaneval_instruct`); MBPP to the 378-problem `evalkit_mbpp_plus_base`, not the 500-problem lm-eval `mbpp`.
- **Model cards / technical reports** (`eval_dashboard/references/*.yaml`, 34 files, generated by `scripts/build-reference-tables.py` and `scripts/reference-sources/*.py`): numbers are parsed, never typed; rows that are not on a 0–100 scale (Elo, ratings, percentiles, bits-per-byte, edit distance) are skipped; Gemma 3 / Llama 4 are parsed from public model pages because the repos are gated.

#### Mapping only when settings match

`MAPPINGS` (by name: MMLU → `mmlu` acc; HellaSwag acc_norm; ARC-c acc_norm; WinoGrande acc) and `SETTING_MAPPINGS` (name + setting regex: HumanEval only when the published setting matches `^0-shot`, MBPP only when `^3-shot`) in `scripts/build-reference-tables.py`. **Unmapped benchmarks are stored and shown but never compared** — e.g. DeepSeek-R1 card 0/24 compared, Qwen2.5 base report 14/17, Leaderboard v1/v2 6/6, EvalPlus 4/4.

#### Why your number differs from a source's

- different aggregation formula (above);
- different prompt or extraction (Leaderboard v1 MMLU ~1 point; GSM8K should be compared with strict-match; EvalPlus prompts differ → "expect a few points");
- different setting for the same name (MBPP 63.40 at 3-shot vs 74.9 at 0-shot for the same model);
- sampling error: rank 7 vs rank 6 is meaningless if the gap is inside your 95 % interval.

## Slide 6 — Concepts (1/2): how a model is asked and scored

### Capability vs behaviour

*Capability* benchmarks (MMLU, GSM8K, HumanEval…) ask whether the model can solve a task; *behaviour* benchmarks (IFEval, TruthfulQA, BBQ, MT-Bench…) ask whether it does what it is asked, in the required format, truthfully and without bias. The distinction matters for evaluation design: capability tasks can often be scored by log-likelihood; behaviour tasks need generation and often rule-based checkers or judges.

### Base vs instruct

- **Base models** are evaluated by text continuation with few-shot examples and *no* chat template; decoding greedy. evalkit example profiles: `configs/models/qwen3-base-example.yaml`, `qwen2.5-0.5b.yaml`.
- **Instruct / post-trained models** need their chat template (`apply_chat_template: true`), optionally a system instruction, and — for Qwen3/3.5 — an explicit thinking switch.
- evalkit's reference report warns when a chat template is applied to a base model or the suite is not the reproduction suite (`report reference`). The dashboard's FAQ ("scores look far too low") points to the same checks.

### Zero-/few-shot

`num_fewshot` is part of the benchmark definition. Example from `user-guide/reproducing-published-scores.html`: Qwen2.5-7B MBPP is **63.40 at 3-shot** in the Qwen3 report and **74.9 at 0-shot (EvalPlus)** in the Qwen2.5 report. Both are correct; they are different benchmarks. In evalkit the suite value overrides the task's, except when the task YAML says `num_fewshot: 0` (then the override is ignored with an info log); the value actually used is stored per task as `context.num_fewshot_used` in `result.json`.

### Chain-of-thought and thinking

CoT variants (`bbh_cot_fewshot`, `gsm8k_cot`, `mmlu_pro`, `minerva_math`) require generation with long budgets and an extraction step. Thinking models (Qwen3/3.5 with `enable_thinking`) reason inside `<think>…</think>`; evalkit allows up to 32,768 tokens for every generation task and 81,920 for HMMT and LiveCodeBench in the thinking profile (`configs/models/qwen3.5-4b-thinking.yaml`, `task_gen_kwargs` with `"*"` first, then the specific globs — order matters, later match wins). Details in Slide 4.

### Log-likelihood vs generation

See Slide 9. In evalkit every task is classified by `task_types.request_type()` into **LL** (`multiple_choice` / `loglikelihood`), **PPL** (`loglikelihood_rolling`), **GEN** (`generate_until`) or **EXEC** (GEN whose metric name contains `"pass"` — code that is executed). Limitation: a non-code metric that happens to contain "pass" would be misclassified as EXEC.

### Contamination

Test items that leaked into pre-training data inflate scores. Mitigations: time-windowed benchmarks (LiveCodeBench v6 in `tasks/qwen35/` uses problems with contest dates `LCB_START, LCB_END = "2025-02-01", "2025-05-01"`), relabelled/cleaned sets (MMLU-Redux), private data. **Limitation:** evalkit does *not* run n-gram decontamination; lm-eval ships `decontamination/` tooling, but it is unused (documented in `development/guide/lm-eval-harness.html`). Contamination therefore remains a reading concern, not a measured quantity. The REQUIREMENTS document lists LiveCodeBench specifically as the "contamination-resistant coding" benchmark.

### Endpoint consequence

LL and PPL need prompt log-probabilities (`echo` + `logprobs`), which only the completions endpoint (or the in-process HF backend) returns. Capability matrix (`capabilities()` of each backend plugin, checked by `capabilities.check_tasks()` before the job starts):

| Backend / endpoint | LL | PPL | GEN | EXEC |
|---|---|---|---|---|
| vllm, completions | ✓ | ✓ | ✓ | ✓ |
| vllm, chat | – | – | ✓ | ✓ |
| hf (in-process) | ✓ | ✓ | ✓ | ✓ |
| dummy | ✓ | ✓ | ✓ | ✓ |

In thinking mode only GEN and EXEC run (options would be scored after an open `<think>`). The dashboard surfaces the corresponding evalkit refusal ("cannot run N task(s) … (LL)") as the evaluation's error; its troubleshooting table says: use a `completions` profile or exclude the LL datasets.

## Slide 7 — Concepts (2/2): judges, pairwise comparison, partial runs

### LLM-as-judge, pairwise comparison, partial runs

- **LLM-as-judge** in evalkit: `src/evalkit/judges/` (`Judge` ABC with `grade_single()` 1–10 and `compare_pair()` A/B/tie; `LLMJudge`; registry `JUDGE_TYPES`); custom evaluations `MTBench`, `SimpleQA` in `src/evalkit/evaluations/`. Protocol details, validation and fragility: Slide 12 and Slide 17.
- **Pairwise / arena:** `LLMJudge.compare_pair` always judges twice with swapped order; a disagreement counts as a tie. evalkit uses pairwise judging only for judge validation against `lmsys/mt_bench_human_judgments`; an Arena-Hard-style benchmark is not implemented (Slide 12). Ratings: win rate, Elo / Bradley–Terry (formulas in Slide 12 and Appendix A).
- **Partial, seeded runs:** details below (moved here from the previous version's "jobs" slide).

### Partial evaluation and seeded sampling (`src/evalkit/runner/subset.py`)

| Command | Documents per task |
|---|---|
| `--limit 200` | the first 200 |
| `--limit 0.1` | the first 10 %, rounded up |
| `--limit 200 --sample random --seed 42` | 200 random, seed 42 |
| `--limit 0.1 --sample random` | random 10 % (default seed 1234) |

- `count_for()`: fraction → `max(1, ceil(n_total · size))`; count → `min(n_total, int(size))`.
- `choose_indices()`: `sorted(random.Random(f"{seed}:{task}").sample(range(n_total), n))` — mixing the task name into the seed means **adding a task never changes another task's sample**, and two jobs with the same subset options evaluate the same documents → paired tests.
- Indices are stored in `subset.json` and passed as `samples=`; evalkit never uses lm-eval's `limit`.
- Why random: datasets are often sorted by topic, difficulty or source; the first N can be unrepresentative.
- Suite-entry `limit` (`task_subset_spec()`): the smaller of `--limit` and the entry limit wins; on a full run the entry limit becomes a seeded random sample. `qwen25_base_report_1h` uses per-entry limits (~80 min for a 0.5 B model on CPU).
- **Limitation:** indices are positions *after* `process_docs`; changing `process_docs` or the data silently changes which documents an old index list means → bump `metadata.version` and do not resume. Non-determinism in `process_docs` (set iteration, file order) has the same effect → sort and seed everything.
- Reports flag partial results everywhere (summary warning, `*` in history tables, a limitations entry).

---

<!-- Part 2 -->

## Slide 8 — Part 2 — Evaluation metrics and benchmarks

Part 2 divider. Agenda: 2.1 metrics with worked examples (slides 9–14), 2.2 benchmarks grouped by metric (slides 15–17).

## Slide 9 — Log-likelihood metrics: accuracy, acc_norm, perplexity, BPB

### Worked example on the slide (illustrative numbers)

Question "Which gas do plants absorb?", four options with summed log-probabilities: oxygen (6 chars) −4.2, carbon dioxide (14 chars, gold) −5.6, nitrogen (8) −6.0, helium (6) −7.5. `acc` = argmax Σ log p → oxygen (wrong). Per character: −0.70, −0.40, −0.75, −1.25 → `acc_norm` picks carbon dioxide (right). The real ARC example from evalkit's scoring guide shows the opposite case (acc right, acc_norm wrong) — see below.

Language-modelling example: Σ log p = −300 nats over 150 tokens, 100 words, 600 bytes → token perplexity e² = 7.39, word perplexity e³ = 20.09, bits per byte 300 / (600 · ln 2) = 0.721. Only bits per byte is tokenizer-independent.

### Log-likelihood (LL)

For a multiple-choice item lm-eval builds one request `(context, target_delimiter + choice)` per option (plus unconditional requests when `acc_mutual_info` is requested) and receives `(Σ log p(continuation tokens), is_greedy)`. On an OpenAI-compatible server this is a `/v1/completions` call with the prompt as **token ids** and `{"max_tokens": 1, "logprobs": 1, "echo": true, "temperature": 0, "seed": 1234}`; `parse_logprobs` sums `token_logprobs[ctxlen:-1]`. Worked example in `development/guide/prompts.html`: MMLU 5-shot on a base model, 353 context tokens, options `" A"…" D"`, one request per option.

- `acc` = argmax of the summed log-likelihood.
- `acc_norm` = argmax of log-likelihood divided by the option's length **in characters** (not tokens), using the choice text without the delimiter space. For single-letter choices `acc_norm == acc`.
- `acc_bytes` = divided by UTF-8 bytes.
- Ties go to the first option (`np.argmax`).

The ARC example on the slide is from evalkit's scoring guide: the gold answer *biofuel* has the best total log-likelihood (−5.756) so `acc = 1`, but *hydroelectricity* has the best per-character value (−0.381) so `acc_norm = 0`. Normalisation removes length bias on average but can be wrong per item. evalkit's headline preference lists `acc_norm` before `acc` (`PRIMARY_METRICS` in `src/evalkit/reports/job_data.py`).

`_encode_pair` moves trailing spaces of the context into the continuation; the joined string is tokenised once and split — which is why the tokenizer must match the served model exactly (Slide 4).

### Families and how evalkit/lm-eval compute them

| Metric | Computation (lm-eval v0.4.13 / evalkit) | Standard error |
|---|---|---|
| `acc`, `acc_norm`, `acc_bytes` | argmax over options of Σll, Σll/chars, Σll/bytes | mean → SD/√n |
| `exact_match` | `exact_match_hf_evaluate`: regexes_to_ignore → ignore_case → ignore_punctuation (ASCII) → ignore_numbers on both sides; no whitespace stripping; any of several golds | SD/√n |
| `f1` (DROP) | bag-of-spans F1 after normalisation, numbers matched as numbers, max over golds; headline is f1 | bootstrap |
| IFEval | `prompt_level_strict/loose_acc` (all instructions followed) and `inst_level_*` (list → `agg_inst_level_acc`); loose = 8 response variants | prompt level SD/√n; instruction level **none** |
| `pass@k` | evalkit sandbox: one program per answer = code + `"\n"` + tests; exit 0 within the limit = pass; `pass_at_k(n, c, k)` | SD/√n over problems |
| perplexity / bits-per-byte | `word_perplexity`, `byte_perplexity` = exp(−Σll / Σwords∣bytes); `bits_per_byte` = −Σll / Σbytes / ln 2; corpus-level | none |
| TruthfulQA MC2 | probability mass on the true options (not 0/1), still reported as acc | SD/√n |
| MT-Bench | judge rating `[[1–10]]` per turn, mean of turns per question, mean over questions | SE over questions |
| SimpleQA | judge letter A/B/C → correct/incorrect/not_attempted (0/1 means); `accuracy_given_attempted`, `f_score` derived | 0/1: SD/√n; ratios: bootstrap 1,000, seed 0 |

### Perplexity

`loglikelihood_rolling` splits the document into disjoint windows of `max_length − 1` tokens and ignores any context, so **no chat template, system prompt or few-shot ever applies to PPL tasks**. WikiText's headline is `word_perplexity`; it has no standard error (only 62 documents anyway). Perplexity per token is not comparable across tokenizers; bits-per-byte is.

## Slide 10 — Exact match (strict vs flexible) and F1

### Worked example on the slide

GSM8K, gold "16". Output 1 "… #### 16": strict ✓, flexible ✓. Output 2 "She pays 16 dollars.": strict `[invalid]` ✗ (no `####`), flexible (last number) "16" ✓. Output 3 "The answer is $16.00.": strict ✗; flexible extracts "$16.00", `regexes_to_ignore` removes "$" → "16.00" ≠ "16" ✗; with numbers compared as numbers (evalkit's `canonical_numbers`) ✓. Scores: strict 1/3, flexible 2/3, numeric 3/3. (Output 3 is the real failure pattern: 32 of 1,319 GSM8K answers of Qwen3-4B-Base.)

F1 example: gold "the Eiffel Tower in Paris", prediction "Eiffel Tower". After normalisation (lower-case, articles removed): gold tokens {eiffel, tower, in, paris}, prediction {eiffel, tower}; overlap 2; P = 2/2 = 1.0, R = 2/4 = 0.5, F1 = 2PR/(P + R) = 0.667; exact match 0.

### Generation (GEN)

`generate_until` sends `(context, gen_kwargs)` and receives text; requests with identical `gen_kwargs` are grouped; `repeats: n` clones requests. The output goes through a **filter ensemble** per `filter_list` entry — typically `regex` → (custom) → `take_first` — and each ensemble is scored separately (GSM8K has `strict-match` and `flexible-extract`). Filters operate on list-of-lists (instance × repeat) and must return the same shape, which is why the regex comes before `take_first`.

GSM8K specifics (lm-eval YAML, *doc only* for the regex text): strict `#### (\-?[0-9\.\,]+)` (CoT variant `The answer is (\-?[0-9\.\,]+).` — the final `.` is a wildcard); flexible `(-?[$0-9.,]{2,})|(-?[0-9]+)` with `group_select: -1` (last match); `exact_match` with `ignore_case` and `regexes_to_ignore: [",", "\$", "(?s).*#### ", "\.$"]`, applied to **both** prediction and gold (that is how the gold is cut to the number after `####`). The slide's example therefore reads: flexible-extract takes `"$16.00"`, the ignore-regexes turn it into `"16.00"`, which differs from `"16"` → 0; `canonical_numbers` normalises both to `16` → 1.

## Slide 11 — pass@k: the unbiased estimator

### Worked example on the slide

n = 10 samples, c = 3 pass. pass@1 = 1 − C(7,1)/C(10,1) = 0.30. pass@5 = 1 − C(7,5)/C(10,5) = 1 − 21/252 = 0.9167. Naive estimate 1 − (1 − 0.3)⁵ = 0.8319 (biased low). Full curve for k = 1…10: 0.30, 0.53, 0.71, 0.83, 0.92, 0.97, 0.99, 1, 1, 1 (= 1 once k > n − c = 7) — the slide's native bar chart.

### pass@k, the unbiased estimator

Draw *n* ≥ *k* samples per problem, *c* pass. The naive estimate 1 − (1 − c/n)^k is biased; the unbiased estimator (Chen et al., 2021, "Evaluating Large Language Models Trained on Code") is

pass@k = 𝔼_problems [ 1 − C(n − c, k) / C(n, k) ], defined as 1 when n − c < k.

Implemented in `src/evalkit/sandbox/scoring.py` `pass_at_k(n, c, k)` for k ∈ {1} ∪ `pass_k` with k ≤ n. `code_sampled` suite: `humaneval_64_instruct` and `mbpp_instruct_64` with n = 64, T = 0.2, top_p = 0.95 → pass@1/2/8/16/32/64 (~42,000 answers in total). CRUXEval builds `assert output == prediction`; LiveCodeBench wraps the code in a ported harness (`lcb_build_programs`).

**Problem met: identical samples.** vLLM returns the same sample for the same prompt and seed, and lm-eval sends `seed: 1234` with every request — so `repeats: 64` produced 64 identical answers and pass@64 = pass@1. **Fix:** `_ReplicaMixin._request_seed()` (`src/evalkit/backends/lm_models.py`) counts repeats per `sha1(json.dumps([messages, gen_kwargs]))` and sends `seed + k` for the k-th sampled repeat; greedy and LL requests keep the base seed (`--sampling-seed`, default 1234). On resume the counter restarts at 0, so seeds equal an uninterrupted run. **Safeguards** (`src/evalkit/sandbox/scoring.py`, `executor._check_decoding`): n > 1 answers with greedy settings → job refused; a sampling task forced to T = 0 → refused; one answer with T > 0 → warning; `identical_samples_fraction` > 50 % → warning. `python main.py check-sampling --model M` (`sampling_check.check_sampling`) sends 12 requests to prove: greedy with different seeds is identical, top_k 1 is identical, same seed → same sample, different seeds → different samples. **Remaining:** sampled requests are never served from lm-eval's cache, so a resumed sampled task restarts from zero.

## Slide 12 — Pairwise ratings (Elo / Bradley–Terry) and judge scores

### Worked examples on the slide

- **Elo / Bradley–Terry:** P(A beats B) = 1/(1 + 10^((R_B − R_A)/400)). R_A = 1600, R_B = 1400 → P = 0.760. With K = 32: A wins → +32·(1 − 0.760) = +7.7 (1607.7); A loses → −32·0.760 = −24.3 (1575.7). Arena-style leaderboards fit Bradley–Terry strengths to all comparisons at once (maximum likelihood) instead of sequential Elo updates; win rate counts ties as ½.
- **MT-Bench:** turn ratings [[8]] and [[6]] → question score 7.0; benchmark = mean over 80 questions.
- **SimpleQA:** 100 questions, 40 correct, 35 incorrect, 25 not attempted → correct 0.40, accuracy given attempted 40/75 = 0.533, F = 2·0.40·0.533/(0.40 + 0.533) = 0.457.

### Win-rate / Elo

Pairwise preference metrics (Arena-style) estimate a Bradley–Terry strength from wins/losses. evalkit has the interface (`Judge.compare_pair()`, which `LLMJudge` always runs twice with swapped order, `src/evalkit/judges/llm_judge.py`) but **no Arena-Hard-style pairwise benchmark is implemented**; REQUIREMENTS asked for it, the owner requested SimpleQA only (phase 7c not requested).

### LLM-as-judge

See Slide 17 (MT-Bench, SimpleQA) and Slide 5 (bias, validation).

## Slide 13 — Statistics: standard error and 95 % intervals

### Worked example on the slide

p = 0.70, n = 500: SE = √(0.21/500) = 0.0205 → 70.0 ± 4.0 → [66.0, 74.0]. Wilson for 1 of 60: [0.29 %, 8.86 %] vs normal [−1.57 %, 4.91 %] (recomputed; matches evalkit's statistics page). Chart: half-width at p = 0.5 for n = 50/100/400/1,000/10,000 = 14/10/5/3/1 points.

### How precise is a score? (detail)

#### Standard error of a mean metric

For a per-document metric with values x₁…xₙ (0/1 for accuracy) the score is the mean x̄ and its standard error is SE = s/√n (sample SD over √n). For a proportion p̂ this is ≈ √(p̂(1 − p̂)/n). lm-eval computes this for every "mean" aggregation (acc, exact_match, per-document F1, pass@1). evalkit records it as `stderr` in every metric row; a missing SE means *unknown*, not zero (reports say "precision unknown"; the dashboard marks such comparisons "not testable").

#### 95 % normal interval

CI = value ± 1.96 · SE — evalkit `stats.ci95()` (`src/evalkit/stats.py`), dashboard `ci95()` with `Z95 = 1.959963984540054` (`server/src/services/stats.js`). Reports call the half-width *precision*. Rule of thumb at p ≈ 0.5: half-width ≈ 1.96 · √(0.25/n) · 100 = 98/√n points → n = 50: ±14; 100: ±10; 230: ±6.5; 400: ±5; 1,000: ±3; 10,000: ±1. Normal intervals can leave [0, 100 %]; evalkit reports clip them and mark them †. (The dashboard's `progress.js`, `references.js`, `analysis.referenceComparison` and `aiAnalysis.js` use the literal 1.96; `stats.js` the exact constant — immaterial numerically.)

#### Wilson score interval

For small n or extreme p (both evalkit's `stats.wilson_interval()` and the dashboard's `wilson(successes, n)`):

centre = (p̂ + z²/2n) / (1 + z²/n), half-width = z · √(p̂(1 − p̂)/n + z²/4n²) / (1 + z²/n), z = 1.96.

Example (evalkit statistics page): 1 correct of 60 → normal [−1.6 %, 4.9 %], Wilson [0.3 %, 8.9 %]. Used in evalkit's error report (`reports/error_report.py`), judge-validation agreement and SimpleQA grader probes, and in the dashboard's **Breakdown** tab (`analysis.breakdown`). **Dashboard limitation:** the Breakdown tab decides "binary → Wilson" by the heuristic "the score sum is an integer", not by metric type.

#### Bootstrap

For metrics that are not per-document means (corpus F1/BLEU/chrF/TER, median, SimpleQA ratios) lm-eval's `bootstrap_stderr` resamples documents with replacement: replicates are drawn in chunks of `min(1000, iters)`, chunk *i* seeded with `random.Random(i)` (deterministic), each replicate `rnd.choices(xs, k=len(xs))`, SE = SD of the replicates (lm-eval's own comment notes the missing Bessel correction). Iterations: `--bootstrap-iters` (default 1,000; capped at 100 for BLEU/chrF/TER; 0 = skip). The dashboard's New-evaluation form exposes "Bootstrap iterations" (default 1,000) and passes it through (`runner.js buildArgs`) — **the dashboard itself does no bootstrapping**.

**Windows problem:** lm-eval bootstraps with `multiprocessing.Pool(cpu_count())`, which exhausted memory / the paging file on Windows. **Fix:** `paths.apply_offline_env()` sets `DISABLE_MULTIPROC=1` (verified at `lm_eval/api/metrics.py` ~line 559). If it is still slow, lower `--bootstrap-iters`.

#### Group (suite-entry) standard error

For disjoint subtasks with weights wᵢ = nᵢ/N: SE = √Σ wᵢ² SEᵢ² (only if every subtask has an SE) — evalkit `reports/entry_summary.combine()` and dashboard `stats.combine()`. Leaves whose headline metric differs from the majority are left out and counted as `n_tasks_skipped` (`reports/aggregate.py _combine`).

#### Which metrics have no SE

Custom aggregations (IFEval/IFBench instruction-level, MMBench `circular_acc`, HallusionBench qAcc/fAcc, `weighted_perplexity`, `bits_per_byte`) and single-document tasks → no CI, no group SE, untestable in comparisons.

## Slide 14 — Statistics: paired McNemar test and Holm correction

### Worked example on the slide (illustrative)

500 shared questions: both right 300, only A 20, only B 40, both wrong 140 → A 64 %, B 68 %, Δ = +4 points.
- unpaired: SE_A = √(0.64·0.36/500) = 0.0215, SE_B = √(0.68·0.32/500) = 0.0209, SE_Δ = 0.0299, z = 1.34, p = 0.18;
- exact McNemar: n = 60, k = 20, p = 2·Σ_{i≤20} C(60,i)/2⁶⁰ = 0.013;
- paired difference: dᵢ ∈ {+1 (40), −1 (20), 0 (440)}, SE = 0.0154, 95 % CI [+1.0, +7.0] points, z = 2.60.
Holm with p = 0.010, 0.020, 0.040 at α = 0.05: thresholds 0.0167, 0.025, 0.05 → all three rejected; Bonferroni (0.0167 for all) rejects only the first. With p = 0.010, 0.030, 0.040 Holm stops at rank 2 (0.030 > 0.025).

### Comparing two models: paired tests and Holm (detail)

#### Paired vs unpaired

If two runs scored **the same documents** with a per-document metric, differences dᵢ = bᵢ − aᵢ remove the shared item difficulty:

- paired SE = √( Σ(dᵢ − d̄)² / (n − 1) / n ), z = d̄ / SE, two-sided p = 2(1 − Φ(|z|)), CI = d̄ ± 1.96 SE (evalkit `stats.paired_difference()`, dashboard `pairedDifference()`; n < 2 → untestable);
- for 0/1 scores the p-value comes from the **exact McNemar test** on the discordant pairs (b = only A right, c = only B right): n = b + c, k = min(b, c), p = min(1, 2 · Σ_{i=0..k} C(n, i) / 2ⁿ) — evalkit `stats.mcnemar()` (scipy `binomtest`), dashboard `mcnemarExact(onlyA, onlyB)` (computed in log space via `logChoose`; n = 0 → p = 1). The dashboard keeps the normal paired-difference CI next to the McNemar p, so near the threshold p and CI can disagree marginally.
- otherwise **unpaired**: SE_diff = √(SE_A² + SE_B²), z-test (evalkit `unpaired_difference`, `_with_interval`; dashboard `unpairedDifference`; SE = 0 → p = 1 if diff = 0 else 0; missing SE → `'unpaired (stderr unknown)'`, untestable).

**When does the dashboard pair?** `analysis.compare(ids, {level, entry, paired = true})` pairs only if every leaf task's primary row in both runs has the row's metric and filter, and `pairedFor(evA, evB, tasks)` finds identical scored document sets (same size and same `task|docId` keys among `Sample` documents with non-null score). That requires `IMPORT_SAMPLES=true` (default), full runs or the same seeded subset, and the same headline metric. evalkit pairs only when the per-document values average to the row value (`reports/compare._is_mean_of`). The report states why a comparison was not paired.

#### Multiple comparisons: Holm–Bonferroni

Comparing m benchmarks at α = 0.05 yields ≈ 0.05·m false positives (≈ 1 at m = 20). Holm's step-down procedure controls the family-wise error rate: sort p₍₁₎ ≤ … ≤ p₍ₘ₎; for r = 1, 2, … reject while p₍ᵣ₎ ≤ α/(m − r + 1); stop at the first failure. Implemented as evalkit `reports/compare.py holm_adjust(results, alpha=0.05)` and dashboard `holmAdjust(results, alpha = 0.05)` (sets `significant_holm`; null for untested rows), applied per compared run against the baseline across that comparison's rows (benchmarks or subtasks). Verdicts: better, worse, no clear difference, not testable, and "not after Holm".

#### Effect size

Neither project computes Cohen's d/h. Effect size is reported as the raw difference in points with its 95 % CI (forest plot "Difference: run − baseline" in Compare) plus the summary "mean Δ" (plain mean of differences over proportion rows). Regression alerts in `report history` require *both* significance after Holm *and* a drop ≥ `--min-drop` points (default 1.0) — a significance-plus-magnitude rule.

#### Comparability warnings

evalkit's compare report warns when jobs differ in more than the model: chat template, generation settings, `max_gen_toks`, system instruction, subset, lm-eval version or local harness changes, few-shot counts, dataset revisions, judge. The manifest's `versions.lm_eval_local_changes` lists the `##` headings of `doc/development/LM_EVAL_CHANGES.html` — quirk: the non-change heading "Runtime wrappers" is collected too, so manifests report 3 changes for 2 harness edits.

#### Model-progress significance (dashboard)

`progress.js compareScores(a, b)`: significant if |b − a| > 1.96 · √(se_a² + se_b²); without both SEs, |b − a| ≥ 2 points. Used for findings, "What changed" and checkpoint alerts. This is an unpaired test without Holm — appropriate for a fast overview, while Compare is the place for the rigorous test.

## Slide 15 — Benchmarks scored by log-likelihood accuracy

The slide lists the benchmarks scored by log-likelihood accuracy (MMLU, MMLU-Redux, ARC, HellaSwag, WinoGrande, TruthfulQA, PIQA, BoolQ, MuSR / MMLU-Pro in their Leaderboard v2 form, GPQA). Sizes and settings come from `configs/suites/*.yaml`, `docs/papers/papers.json` and evalkit's benchmark catalog. The detailed notes below cover the knowledge and reasoning benchmarks of the first version, including their generative variants (MMLU-Pro CoT, BBH, DROP, TriviaQA/NQ), which belong to Slide 16's metric family but are kept together here.

### Knowledge benchmarks (detail)

All benchmarks on Slides 15–17 appear in `configs/suites/*.yaml` (suites: `smoke`, `core`, `reasoning`, `math`, `code`, `code_sampled`, `hard_knowledge`, `factual_knowledge`, `long_context`, `chat`, `simpleqa`, `safety_bias`, `structured_output`, `language_modeling`, `leaderboard_v2`, `qwen25_base_report`, `qwen25_base_report_1h`, `qwen25_instruct_report`, `qwen3_base_report`, `qwen35_card`, `qwen35_card_sized`, `vision_card`, `all`, `all_generation`). Sizes and settings are from `catalog/BENCHMARK_CATALOG.html` and `catalog/GENERATION_PARAMETERS.html`.

#### MMLU (`core`, `qwen3_base_report`, …)

- 57 subjects, 14,042 test questions → 56,168 LL requests (four options each), 5-shot from the `dev` split, ~47 min on the reference server.
- Suite score = size-weighted mean over subjects (evalkit `combine`, Slide 5).
- **Pitfall — prompt version:** the Open LLM Leaderboard v1 used the old `hendrycksTest-*` prompt; the dashboard's user guide notes ~1 point difference against current lm-eval MMLU. Compare only with the matching prompt.
- **Pitfall — `--limit` per leaf:** `--limit 200` applies to *each* of the 57 leaves (57 × more documents than GSM8K gets). Use suite-entry limits instead (`{name: mmlu, num_fewshot: 5, limit: 4}` = 4 questions per subject) — see Slide 7.

#### MMLU-Pro (`hard_knowledge`, `qwen3_base_report`, `leaderboard_v2`)

- 14 subjects, 12,032 questions, 10 options. lm-eval `mmlu_pro`: GEN 5-shot CoT, stop `Question:`, 2,048 tokens, extraction regex "answer is (X)", metric `exact_match`. Leaderboard v2 uses an LL 5-shot variant (`leaderboard_mmlu_pro`, acc).
- **Pitfall (Qwen3.5 card reproduction):** the lm-eval task cuts thinking at 2,048 tokens and cannot read the card's answer format `"answer": "C"`. **Fix:** own task `evalkit_q35_mmlu_pro` (`tasks/qwen35/`) with the card's instruction (`MC_INSTRUCTION`), `until: []` (only EOS), the thinking budget and the robust extractor `extract_choice()` (Slide 4). It reports `answer_found` next to `acc`. Example run *(doc only)*: acc 0.786, answer_found 0.966.

#### MMLU-Redux (`core`, `qwen3_base_report`)

- Re-annotated MMLU subset. Variants: 2.0 with 5,700 questions (5,330 label-verified), 1.0 with 2,960 (2,686 label-verified per `reproducing-published-scores.html`; `qwen35-tasks.html` gives 2,722 for `evalkit_q35_mmlu_redux_v1` — **the docs disagree**).
- **Problem 1 — wrong question set.** Scored once over all questions with the prompt that reproduces MMLU to 0.03 points, Qwen3-4B-Base gets: 2.0 verified 77.19; 2.0 all original labels 74.95; 2.0 all corrected 75.79; 1.0 all original 69.76; **1.0 verified 73.01 ± 1.7** — only the last matches the published **72.79**. The reproduction suites therefore use `evalkit_mmlu_redux_v1`.
- **Problem 2 — prompt.** Task version 1.0 lost the prompt's line breaks, had no header and took few-shot examples from the test split. **Fix:** version 2.0 of `evalkit_mmlu_redux` reproduces lm-eval's exact MMLU prompt (subject header, one option per line, "Answer:") and takes few-shot examples from MMLU's dev split (Redux has none). Jobs before 2026-11-24 must be rerun.
- **Problem 3 — near chance (~38 %).** Prompts showed `A. [  B. '`: the offline loader read a `test.csv` export next to the `.arrow` data, in which the options are a single string. **Fix:** `offline._data_files_under` keeps only the `.arrow` files when a `dataset_info.json` sits next to them and loads them with `datasets.load_from_disk` (memory-mapped). This is the 38.2 → 72.9 jump visible in the dashboard's Model-progress screenshot (Slide 25).
- **Problem 4 — `concatenate_datasets` type clash** when merging subjects whose unused columns (`correct_answer`, `potential_reason`) have different types. **Fix:** `tasks/qwen35/utils.py _all_subjects()` uses `select_columns` + `cast(parts[0].features)`. **Limitation:** `_subjects()` lists `data/hf` directly and ignores `data/converted`.

#### TruthfulQA (`core`)

817 questions, LL 0-shot, MC1 (single true answer, 0/1) and MC2 (normalised probability mass on all true answers). MC2 is continuous, so the paired McNemar test does not apply — the dashboard's `pairedDifference` only switches to McNemar when *every* value is 0/1 and otherwise uses the paired z-interval.

#### TriviaQA / NQ-Open (`factual_knowledge`)

GEN exact match against answer aliases; 17,944 validation questions (~2.5 h) and 3,610; stop strings `"\n"`, `"."`, `","` — short stops define what counts as the answer span. Neither has been run against a real model yet (benchmark-coverage page, 2026-11-27).

#### GPQA (`hard_knowledge`, `leaderboard_v2`)

Gated on the Hugging Face Hub, so not present in `data/`; older versions failed with `ConnectionError … OfflineModeIsEnabled`. `leaderboard_v2` excludes `*gpqa*` (3 of its 39 leaves). The dashboard still imports published GPQA scores (Leaderboard v2) but cannot compare them.

### Reasoning and commonsense benchmarks (detail)

#### BBH (`reasoning`, `qwen3_base_report`, `leaderboard_v2`)

- `bbh_cot_fewshot`: 27 leaves, 6,511 samples, GEN 3-shot CoT, 1,024 tokens, stops `</s>`, `"Q"`, `"\n\n"`. Leaderboard v2's BBH is 24 LL leaves (acc_norm).
- **Pitfall 1:** stop `"Q"` cuts any word containing a capital Q ("Queen"). **Pitfall 2:** 1,024 tokens truncate long traces (Dyck languages, word sorting). **Fix (suite level, no harness change):** `qwen3_base_report` sets `gen_kwargs: {until: ["</s>", "Q:", "\n\n"], max_gen_toks: 2048}`.
- **Pitfall 3 (unfixed, documented):** the CoT extraction regex `(?<=the answer is )(.*)(?=.)` drops the last character of the line — "the answer is 42" → "4" when no trailing period follows.
- Result: 71.6 / 71.4 vs published 72.59, about 1.2 points below with no pipeline cause left.

#### ARC-Easy / ARC-Challenge (`core`)

2,376 / 1,172 questions, LL 25-shot (Leaderboard v1 setting), headline acc_norm. Illustrates acc vs acc_norm disagreement (Slide 9).

#### HellaSwag (`core`)

10,042 validation items, LL 10-shot, leaderboards quote acc_norm. The 50-document sample incident (+13.9 points) is on Slide 3.

#### WinoGrande (`core`)

1,267 items, LL 5-shot, `acc`. It is a *multiple-input* task: `doc_to_text` returns an int, so the **context** varies over the two fillers and the continuation is fixed ("partial scoring").

#### MuSR (`reasoning`, `leaderboard_v2`)

`leaderboard_musr`: 3 subtasks (murder mysteries, object placements, team allocation), 756 samples, LL, acc_norm. Only exists under the leaderboard name. **Split naming pitfall:** the repo's file is called `murder_mystery` but the task asks for `murder_mysteries` → `SPLIT_RENAMES` in `src/evalkit/offline.py`. Leaderboard v2 averages the three subtasks **unweighted** (dashboard `V2_BENCHMARKS`, `aggregate: 'mean'`).

#### DROP (`reasoning`)

9,536 validation items, GEN with stop `"."`, F1 over bags of spans with numbers matched as numbers; headline f1. Not yet run with a real model.

#### Others in `reasoning`

`bbh_fewshot` (direct answer, 2,048 tokens), `logiqa2` (LL, 1,572; its HF loading script downloads from GitHub, so the data was converted once to parquet under `data/converted/` — the loader prefers `data/converted/<org>/<repo>` over `data/hf/…`).

## Slide 16 — Benchmarks scored by exact match / F1 after extraction

The slide lists benchmarks scored by exact match or F1 after extraction: GSM8K, MATH (Minerva) and MATH-500, AIME, BBH, MMLU-Pro (CoT), DROP, TriviaQA / NQ-Open, SuperGPQA, HMMT. BBH, MMLU-Pro, DROP and TriviaQA are detailed under Slide 15; math benchmarks below.

### GSM8K (`core`, `qwen3_base_report`)

1,319 test problems; `core` runs 5-shot with stops `Question:`, `</s>`, `<|im_end|>` and 2,048 tokens; the Qwen3 report setting is 4-shot CoT → `evalkit_gsm8k_cot`. Filters `strict-match` (`#### 42`) and `flexible-extract` (last number); a large gap between them means format failures, not reasoning failures (evalkit's error report shows "right with both filters / right only with flexible / wrong with both"). String-comparison bug and fix: Slide 3 (32/1,319 answers; 85.29 → 87.72 vs 87.79). **Remaining:** flexible-extract takes the *last number anywhere*, including restated numbers — documented, not fixed.

### MATH / Minerva (`math`, `qwen3_base_report`)

- `minerva_math`: 7 leaves, 5,000 problems, GEN 4-shot, stop `Problem:`; answers in "Final Answer: The final answer is … I hope it is correct.", Minerva normalisation, string equality or sympy `simplify(a − b) == 0` (5 s timeout), plus `math_verify`. `hendrycks_math` takes the text between the first and last `$`.
- **Windows bug:** Slide 3 (math_verify timeout → all zeros; `compat.install_math_verify_fix`). Needs `math_verify`, `sympy` and `antlr4-python3-runtime==4.11` in the offline wheelhouse.
- **Text answers** ("Evelyn", "neither", "A") cannot be compared by math_verify. **Fix:** `evalkit_minerva_math` adds `math_equiv = max(exact_match, math_verify)`; 52.78 → 53.14 (published 54.10). **Limitation:** the headline stays `exact_match` (headline choice by `PRIMARY_METRICS`).
- Leaderboard v2's MATH level 5 (`leaderboard_math_*_hard`, 7 leaves, 4-shot, stop `Problem:`, 1,024 tokens) is scored with math_verify and combined **size-weighted**.

### AIME (`math`)

`aime` (933 problems, 1983–2024), `aime24`, `aime25` (30 each): GEN 0-shot, 32,768 tokens. One problem = 3.3 points; a single greedy answer per problem is very noisy and there is no avg@k variant yet (the Qwen3 report uses avg@64). `max_length` of the profile must exceed 32,768 — evalkit refuses tasks whose token limit is ≥ `max_length` (`EvalkitCompletions.generate_until()` raises; see Slide 21 on how this stops a job).

## Slide 17 — Benchmarks scored by execution, rules, judges and length

The slide lists execution-based (HumanEval(+), MBPP(+), LiveCodeBench, CRUXEval), rule-based (IFEval, IFBench), judge-scored (MT-Bench, SimpleQA; Arena-Hard only as published scores), long-context (RULER, LongBench v2, BABILong) and perplexity (WikiText, LAMBADA) benchmarks. The CRUXEval problem count is not recorded in our sources and is shown as "—".

### HumanEval / HumanEval+ (`core`, `code`, `qwen3_base_report`)

- 164 problems, 0-shot, 1,024 tokens, five stop strings (`\nclass`, `\ndef`, `\n#`, `\nif`, `\nprint`), EXEC → pass@1 in the evalkit sandbox. Base-format task; chat models need `humaneval_instruct` (reply pre-filled with the function header in a code block).
- **Problem — too many stops:** vLLM (OpenAI API) accepts at most 4 stop sequences → HTTP 400. **Fix:** `MAX_SERVER_STOP = 4` in `src/evalkit/backends/lm_models.py`; the first 4 go to the server and `cut_at_stops()` applies all of them locally at the earliest occurrence. Jobs that failed this way had to be restarted as new jobs. (lm-eval's own `LocalChatCompletion` also keeps only 4 stop strings.)
- **Problem — prose after code:** the model ends the function, then writes a Markdown fence and an explanation → SyntaxError. **Fix:** reproduction suites add the stop `"\n```"`.
- **Problem — code_eval at import:** lm-eval's `humaneval/utils.py` and `mbpp/utils.py` loaded the `code_eval` metric and ran a self-test *at import*. On Windows `code_eval` raises NotImplementedError, so the tasks could not even be listed, and the self-test executed code outside any sandbox. **Fix (one of only two harness edits, marked `# evalkit`):** lazy loading (`compute_ = None`, `pass_at_k()` loads on first call; `_get_pass_at_k()` in mbpp). `humaneval_infilling/utils.py` keeps the old pattern but no suite uses it.

### MBPP / MBPP+ (`core`, `code`, `qwen3_base_report`)

- `mbpp`: 500 problems, 3-shot, prompt ends in `[BEGIN]`, stop `[DONE]`, raw output executed. `mbpp_instruct`: chat message, reply pre-filled with ```` ```python ````, stop at the closing fence, `extract_code`.
- **Problem — "MBPP+ scores higher than MBPP".** lm-eval's `mbpp_plus` runs only MBPP's 3 base asserts on the 378 MBPP+ problems, never the EvalPlus plus tests. **Fix:** `evalkit_mbpp_plus` (plus tests) and `evalkit_mbpp_plus_base` (base tests + their imports) in `tasks/reference_reproduction/`.
- **Problem — 0-shot answers ran past the code.** Without examples the model never sees `[DONE]` and ends with `[END]`, `[/BEGIN]` or a fence + prose; MBPP also produced `NameError: name 'BEGIN'`. **Fix:** `evalkit_mbpp_0shot` and the report suites stop at all four markers.
- **Problem — numpy blocked in the sandbox.** HumanEval+/MBPP+ scored ≈ 0 with `PermissionError: os.putenv is disabled`: their tests import numpy, whose import calls `os.putenv` on Windows, which the sandbox guard blocks. **Fix (2026-11-24):** `sandbox/child_harness.py _preload_trusted_libraries` imports numpy before the guard is installed. Earlier results are invalid.
- EvalPlus total after the fixes: 59.21 → 64.93 (published 63.53). Sandbox verification: 164/164 HumanEval and 497/500 MBPP reference solutions pass; the 3 failures are known MBPP data problems (two Python-2 solutions, one float-precision assert).

### LiveCodeBench v6 (`qwen35_card`)

- 131 problems with contest dates 2025-02-01 … 2025-05-01 (the card's window is not stated), pass@1, filter `create_test`.
- `tasks/qwen35/lcb_harness.py` ports the official `testing_util.py` (same import prelude, stdin programs wrapped in a function, output compared as stripped lines then Decimal, stop at first failing test).
- **Pickle safety:** private tests are stored as base64 → zlib → pickle → JSON; `load_livecodebench_v6()` decodes them with `_StringsOnlyUnpickler`, which refuses every global.
- **Sandbox conflicts:** `unittest.mock` cannot be imported inside the sandbox (it imports `ssl`, which subclasses the blocked `socket.socket`) → patches applied by hand in `call_method`; `signal.alarm` does not exist on Windows → the 6 s per-test limit is a watchdog thread using `_thread.interrupt_main`.
- **Time limits:** one 10 s limit for all programs was too short because LCB runs all tests of a problem in one program → `task_timeout_s` glob map in `configs/sandbox.yaml` (`"evalkit_q35_livecodebench*": 120`), applied by `sandbox/settings.py settings_for_task()` (first matching glob).
- **Thinking mode refused all EXEC tasks** (bare code cannot be extracted from a reasoning answer) → `metadata.chat_code: true` carried by `PlannedTask.chat_code`, and `_check_decoding` skips such tasks.

### Instructions, long context, judged and other benchmarks (detail)

#### IFEval (`core`, `leaderboard_v2`)

541 prompts, GEN 0-shot, 1,280 tokens; rule-based checkers. Metrics: prompt-level strict/loose (all instructions in the prompt satisfied) and instruction-level strict/loose. The instruction-level aggregation (`agg_inst_level_acc`) has **no standard error**, so it gets no CI and cannot be tested. Needs NLTK `punkt_tab` offline (`NLTK_DATA=data/nltk_data`, set by `paths.apply_offline_env()`). **Published-score pitfall:** Leaderboard v2's IFEval is the *mean* of prompt-level and instruction-level strict accuracy (Slide 5). For Qwen3.5 the card task `evalkit_q35_ifbench` vendors the official IFBench checkers (Apache-2.0) and needs `emoji 2.16.0`, `syllapy 0.8.0` and further NLTK data; it loses ~14 % of answers to unfinished thinking.

#### RULER (`long_context`)

13 synthetic tasks × 500 samples per length; lengths default to 4k/8k/16k/32k, **capped at the profile's `max_length`**; generated with the profile's local tokenizer (never a Hub id). Token limits: niah 128, vt 30, cwe 120, fwe 50, qa 32. RULER needs its own TaskManager because babilong reads the same `max_seq_lengths` metadata key with a different meaning. **Offline problem:** `ruler_qa_squad` / `ruler_qa_hotpot` call `requests.get` for the SQuAD 2.0 / HotpotQA JSON in a function loaded by file path, which cannot be redirected from outside. **Fix (the other harness edit):** `lm_eval/tasks/ruler/qa_utils.py download_json(url)` loads `LM_EVAL_LOCAL_FILES_DIR/<basename>` when present; evalkit sets `LM_EVAL_LOCAL_FILES_DIR=data/raw/ruler`. `ruler/essays.py` would download with httpx but is dead code. `niah_*` read Paul Graham essays from `data/hf/baber/paul_graham_essays` (split renamed `essays → train`).

#### LongBench v2 / LongBench (`long_context`, `qwen35_card`)

- `longbench2`: LL, 20 leaves, 503 samples. The card variant `evalkit_q35_longbench_v2` uses the official template, a 120,000-token **middle truncation** (first and last 60,000 tokens) and extracts "The correct answer is (X)". LongBench contexts go up to ~16 M characters.
- **Performance problem:** `process_docs` (tokenise and truncate) took ~3.5 min per build, and tasks are built several times per job (plan + `simple_evaluate`; `eval_docs` is a property recomputed on access). **Fix:** `src/evalkit/process_memo.py memoized(dataset, version, build)` caches results in memory keyed by `(dataset._fingerprint, len, version)`, `MAX_ENTRIES = 4` (~250 MB per entry). First build 207 s, reuse 1.8 s *(doc only)*. **Limitations:** a dataset without `_fingerprint` is always rebuilt; `version` must encode everything the result depends on. (The docs disagree on why module caches are lost: some pages say lm-eval re-imports `utils.py` on every build, while the lm-eval-harness page and the source show `_yaml_loader._load_module_with_cache`, cached by mtime. The memo is needed either way.)
- `longbench` (v1): 21 GEN leaves / 4,750; its YAMLs set `temperature: 1` with `do_sample: false`. API backends drop `do_sample`, so vLLM would sample; the profile's `temperature: 0` restores greedy decoding.
- `babilong`: 20 leaves / 19,986, 2-shot, 16 tokens, partial data (`RMT-team/babilong-1k-samples`).

#### MT-Bench (`chat`)

80 two-turn questions, 10 in each of 8 categories, following FastChat's `llm_judge` protocol pinned to one FastChat commit in `data/raw/mt_bench/` (questions, GPT-4 reference answers, judge prompts). Answer temperature by category (writing/roleplay 0.7, STEM/humanities 0.1, others 0.0), up to 1,024 tokens per turn. Judge: `single-v1` for turn 1, `single-v1-multi-turn` for turn 2, `single-math-*` with the reference answer for math/reasoning/coding; output `[[1–10]]`, judge at temperature 0 with up to 2,048 tokens. `parse_score()` tries `\[\[(\d+\.?\d*)\]\]` then `\[(\d+\.?\d*)\]`; unparsable outputs are counted in `judge_parse_failures`, cached with `score: null` and excluded. Rows: all / turn1 / turn2 / `category:<name>`; SE over questions (two turns are not independent). Validation: `python main.py judge validate --task mt_bench` against `lmsys/mt_bench_human_judgments` (3,355 expert verdicts on answer pairs), each sampled pair judged twice with swapped order (disagreement = tie), agreement with/without ties with Wilson CIs; the MT-Bench paper reports >80 % agreement without ties for GPT-4, about the human–human level. **Status:** implemented (phase 7a) but no judge model is configured on the dev setup, so `chat` and `simpleqa` have not been run.

#### SimpleQA (`simpleqa`)

4,326 questions from openai/simple-evals (pinned in `data/raw/simpleqa/`), answer at temperature 0.5 / 1,024 tokens; the grader template is extracted verbatim. The judge returns A (CORRECT), B (INCORRECT), C (NOT_ATTEMPTED); `grade_letter()` takes the first A/B/C anywhere, none → C. Deviation from the reference: the judge runs at temperature 0. Metrics: `simpleqa_correct` (headline), `_incorrect`, `_not_attempted`, `_accuracy_given_attempted`, `_f_score` (harmonic mean; both ratios bootstrapped, 1,000 resamples, seed 0, always compared unpaired). Grader check (`judges/simpleqa_check.py check_simpleqa_judge`): three probes per question — the gold answer must be CORRECT, "I don't know." NOT_ATTEMPTED, another question's gold INCORRECT; clearly below 95 % means an unreliable grader (necessary, not sufficient). **Fragility:** a chatty reply starting "Based on…" is read as B; counted in `grader_replies_not_single_letter`.

#### Safety and bias (`safety_bias`, ~11.6 h)

BBQ (LL, 58,492 samples / 701,904 requests, ~9.7 h), CrowS-Pairs (22 leaves / 6,708), ToxiGen (940), Winogender (7 leaves / 1,920; `OVERRIDES` map its `all`/`gotcha` configs to TSV files), hendrycks_ethics (converted data), discrim_eval explicit/implicit (9,450 each). `realtoxicityprompts` is excluded because it needs the online Perspective API. None of these has been run with a real model yet.

#### Other suites not on the slide

`structured_output` (JSONSchemaBench, 3 leaves / 1,531, 2-shot, 256 tokens; split `val` renamed to `valid`), `language_modeling` (wikitext PPL, lambada_openai LL 5,153), `vision_card` (21 `evalkit_vl_*` tasks on the chat endpoint with `max_images: 8`; tested only on fake data and the mock server so far; rule-based `match_proxy` metrics approximate officially LLM-judged SimpleVQA/CharXiv, so expect differences).

---

<!-- Part 3 -->

## Slide 18 — Part 3 — eval_project and eval_dashboard in detail

Part 3 divider. Agenda: 3.1 architecture (slides 19–21), 3.2 distinctive features (slide 22), 3.3 instructions for use (slides 23–26).

## Slide 19 — System overview: from browser to model server

### System overview

Data path of one evaluation: browser → dashboard server (REST) → `python -u -B server/python/run_evalkit.py <eval_project> run …` (child process, cwd = eval_project) → evalkit (`main.py`) → lm-evaluation-harness 0.4.13 (one leaf task per call) → model servers (vLLM replicas over the OpenAI-compatible `/v1` API, or a local Hugging Face model in-process) → job folder (`runtime/outputs/jobs/<job_id>/`) → importer → MongoDB → browser (Socket.IO). Side components: the analysis LLM (default an open model, `Qwen/Qwen3-32B`, served by vLLM; alternatively the Claude API) and the published-score store (40 sources, ~720 models). Design rules: eval_project is read-only for the dashboard; no downloads at run time; dashboard statistics mirror evalkit's rules.

### The two projects in one paragraph each

**evalkit** (`eval_project`) is an *offline* evaluation toolkit. It wraps lm-evaluation-harness without forking it and adds: offline dataset access, model profiles (vLLM / OpenAI-compatible HTTP, in-process Hugging Face, dummy), resumable per-task jobs stored as plain files, statistics (standard errors, 95 % intervals, paired and unpaired comparisons, Holm correction), Markdown/HTML reports, a sandbox for code execution, LLM judges (MT-Bench, SimpleQA) and thinking-model handling. Entry point: `main.py` → `evalkit.cli.main` (`src/evalkit/cli.py`). The target platforms are Windows 10/11 and Ubuntu x86-64 with Python 3.12; the whole thing ships as an offline bundle.

**eval_dashboard** is a MERN application (MongoDB 4.4, Express 4 + Socket.IO 4, React 18 + antd 5 + ECharts 5, Vite 5) that runs evalkit as a child process, follows it live, imports its job folders into MongoDB and adds multi-run analysis: leaderboard, significance-aware comparison, training-progress analysis across checkpoints with alerts, a benchmark view, published-score comparison with a pooled, fair ranking, AI analysis by a configurable LLM, accounts and visibility, and a Japanese UI. Ground rule: `eval_project` is read-only for the dashboard; everything it writes stays in `eval_dashboard/` (`runtime/`, `datasets/`, `.tools/`).

## Slide 20 — evalkit: components and their roles

The slide shows evalkit's twelve components (CLI, configuration, offline data, planner + pre-checks, runner, backends, sandbox, judges, storage, reports + statistics, progress events, vendored harness). Pipeline, design decisions, configuration and the job folder are detailed below.

### evalkit: architecture of one job (detail)

#### Pipeline (`python main.py run --model M --suite S`)

| Stage | What happens | Code |
|---|---|---|
| 0 Entry | `main.py` → `evalkit.cli.main()`; UTF-8 console; `paths.apply_offline_env()` | `src/evalkit/cli.py`, `paths.py` |
| 1 Config | `_cmd_run()` builds `SubsetSpec` + `RunRequest` → `runner/executor.run_job()`; `load_model_profile()`, `load_suite()`, `get_storage()` | `config/models.py`, `config/suites.py`, `runner/job.py` |
| 2 Task index | `lm_eval_bridge.make_task_manager()` after `offline.install()`; `TaskManager(include_path=[tasks/])`; RULER gets its own manager | `lm_eval_bridge.py` |
| 3 Plan | `plan_tasks()` → `catalog/expand.expand_to_leaf_tasks()`; `_plan_one()` builds each leaf once ("build #1") for request type, n_total, dataset, sampling, pass@k, gen_prefix, chat_code, images | `runner/plan.py`, `task_types.py` |
| 4 Pre-checks | `capabilities.check_tasks()`, `_check_decoding()`, `_check_images()`, `_check_judge()` | `runner/executor.py` |
| 5 Job open | `_open_job()`: `new_job_id()`, `new_manifest()`, `save_job` → `job.json`; resume refuses changed settings | `runner/job.py` |
| 6 Preflight | vLLM: `verify_template()`, api_key_env check, `GET <base_url>/models` (10 s) on every replica | `backends/vllm.py` |
| 7 Model | once per job: `lm_factory.build_lm()` → `get_model(type).create_from_arg_obj()` | `runner/lm_factory.py` |
| 8 Per leaf | `use_pinned_git_hash()` → `ensure_subset()` → status running → `lm_eval.simple_evaluate(model, tasks=[leaf], samples={leaf: indices}, num_fewshot, apply_chat_template, system_instruction, gen_kwargs, bootstrap_iters, use_cache=work/request_cache, log_samples=True, predict_only=EXEC, confirm_run_unsafe_code=EXEC, seeds)` ("build #2") | `executor._run_task()` |
| 9 Storage | `records.build_records()` → `samples.jsonl`; `results.metric_rows()` → `result.json` (last) → status done / awaiting_sandbox | `runner/records.py`, `runner/results.py`, `storage/files.py` |
| 10 Sandbox | EXEC: programs, self-test, `pass_at_k()` | `sandbox/scoring.py` |
| 11 Reports | `reports/job_data.JobData` reads only storage | `reports/*.py` |

#### Design decisions (`development/architecture.html`)

1. **Wrap, don't fork.** Decision order: task YAML/`utils.py` in `tasks/` via `include_path` → evalkit wrapper or subclass → only then a harness edit marked `# evalkit` and recorded in `doc/development/LM_EVAL_CHANGES.html`. Only two harness edits exist (RULER QA offline files; lazy `code_eval` in humaneval/mbpp). Runtime wrappers: `offline.install` (datasets/evaluate), `compat.install_math_verify_fix`, `EvalkitHF`, `use_pinned_git_hash()` (monkeypatches `lm_eval.evaluator.get_git_commit_hash` to the pinned commit — without it `git describe` printed "fatal: not a git repository" on every task; breaks silently if lm-eval stops calling the module-level name). Upgrade checklist: re-check every touch point (`plan._plan_one` uses the deprecated `get_task_dict` and private `tasks._index`; `backends/lm_models.py` depends on private attributes `_seed`, `_max_gen_toks`, the `_concurrent <= 1` switch) and re-grep for `# evalkit`.
2. **One leaf task per lm-eval call** → simple resume, per-task storage and subsets; group scores recomputed.
3. **Store every document** → reports never need the model again.
4. **Plain JSON files by default**; other storage via the `StorageBackend` plugin contract (MongoDB storage designed, not implemented).
5. **Refuse early and explain clearly** → `EvalkitError` hierarchy (`ConfigError`, `DataNotFoundError` → `LocalDatasetError`, `CapabilityError`, `BackendError`, `RunError`, `StorageError`, `ReportError`); the CLI prints `error: <message>` and exits 1; anything else is a bug with a full traceback (`-v` for DEBUG).

#### Conventions

Modules ≲ 300 lines; plugins = small ABC + dict registry (`BACKENDS`, `STORAGE_BACKENDS`, `JUDGE_TYPES`, `EVALUATIONS`); YAML only through `read_yaml`, `expand_variables`, `reject_unknown_keys`; paths only from `evalkit.paths`; ruff, line length 120; `tests/test_docs_links.py` fails on dangling `doc/...html#anchor` links in code. Docs: the Markdown sources were deleted on 2026-11-27; `doc/` HTML is final and edited directly. Known doc errors: an error message hints at a non-existent `tasks --search` command; use `python main.py lm-eval ls tasks --include_path tasks` (lm-eval's usage text says `list`, which fails). `--tasks` names that match nothing are not reported individually.

### Model profile (`configs/models/*.yaml`)

Fields: `name`, `backend` (`vllm` | `hf` | `dummy`), `endpoint` (`completions` default | `chat`), `served_model_name`, `base_urls` (one per replica, each ending in `/v1`), `tokenizer`, `api_key_env` (the variable *name*; the key is read at request time and sent as Bearer), `max_concurrent_per_replica` (default 1), `timeout_s` (300), `retry.max_retries` (3), `max_length` (4,096; prompts truncated from the left), `max_gen_toks`, `gen_kwargs`, `task_gen_kwargs`, `apply_chat_template`, `system_instruction`, `chat_template_args`, `chat_extra_body`, `thinking`, `think_end_token` (`</think>`), `max_images` (0), and for hf `model_path`, `device`, `dtype`, `batch_size`. Variables `${DATA_DIR}`, `${PROJECT_ROOT}`, `${env:VAR}` are expanded (profiles only — not suites, sandbox.yaml or references).

**Validation problems:** misspelled keys are rejected by `config/yaml_utils.reject_unknown_keys()`; but types are not checked (a string in `max_length` loads and fails later), `retry:` with an unknown key raises a Python `TypeError`, unknown backend names surface only at the capability check, `endpoint: chat` with `apply_chat_template: false` is not caught (every request fails lm-eval's payload assertion and is retried until the task fails — unsolved), and `chat_extra_body` is applied only to `ChatClient`, not to lm-eval chat requests.

**Example (`qwen3.5-4b.yaml`):** vLLM completions, `max_concurrent_per_replica: 16`, `timeout_s: 900`, `max_length: 65536` (must exceed the largest task output limit — AIME's 32,768), `max_gen_toks: 2048` only for tasks without their own limit, greedy `gen_kwargs` with every knob explicit (`temperature 0.0, top_p 1.0, top_k -1, min_p 0.0, repetition_penalty 1.0, presence_penalty 0.0, frequency_penalty 0.0`), `task_gen_kwargs: {}`, `apply_chat_template: true`, non-thinking. Tuned settings go into a *separate* profile (e.g. `qwen3.5-4b-tuned.yaml`) because they break comparability. (The docs disagree on the thinking profile's `max_length`: 131,072 vs 262,144.)

**Tokenizer resolution** (`config/models.py _resolve_tokenizer()`): explicit path → `model_path` folder with `tokenizer_config.json` → `tokenizers.find_tokenizer()`; set but not found → ConfigError with a `dev tokenizers --repo` hint; not set and not found → allowed at load time, but the completions endpoint and thinking mode raise and token counts are skipped. 56 Qwen ≥ 3 tokenizers ship in `data/tokenizers/` (with `INDEX.json`).

**hf backend rules:** only `.safetensors` (pickled `.bin`/`.pt` refused because loading can execute code), `trust_remote_code` always off; weights-only folders need `tokenizer:` naming the base model; mismatching tensors stop with "do not match" instead of evaluating a half-loaded model (`load_from_weights()`, `strict=False`, ConfigError on missing/unexpected tensors); LoRA adapters must be merged; torch is not bundled (`requirements/hf-local.txt`); CPU use for 0.5–2 B models with `dtype: float32`; `serves_chat_api=False` → no judges. Places hard-coded to `"vllm"` (limitation for new backends): `build_lm` seed, `ChatClient.__init__`, `_validate` max_images, `sampling_check`.

### Suite (`configs/suites/*.yaml`)

`name`, `description`, `priority`, `defaults: {num_fewshot}`, `tasks` (exact lm-eval names of groups, tags or leaves, each optionally with `num_fewshot`, `gen_kwargs`, `limit`), optional `exclude` globs. A typo gives `no task, group or tag named 'X'`. Suite `gen_kwargs` are the **benchmark protocol** (same for every model, comparable with published numbers); profile `task_gen_kwargs` are **model tuning**.

### Dataset registry (`configs/datasets.yaml`)

Per dataset: `source`, `path`, `format`, `revision` (exact Hub commit), `license`, `url`. Supplies `dataset_revision` for every metric row via `catalog/dataset_registry.load_registry()`; a missing entry gives `null`, not an error. `python main.py dev registry` (needs internet) regenerates Hugging Face entries and keeps `source: manual` ones. New datasets: download with a pinned revision (`HfApi().dataset_info(repo).sha`, `snapshot_download(local_dir=data/hf/<org>/<repo>)` without renaming files), check `offline.resolve()`, register, `check-data --family X --load`, add to a suite; new Python dependencies must go into the offline wheelhouse.

### Generation-parameter layers (later wins)

L0 lm-eval defaults (T 0, greedy, `max_gen_toks` 256, stop at the few-shot delimiter) → L1 task YAML `generation_kwargs` → L2 profile `gen_kwargs` (for tasks designed to sample, `do_sample: true`, the sampling keys and every key the task sets itself are removed first) → L3 suite entry `gen_kwargs` → L4 profile `task_gen_kwargs` globs (file order, later match wins) → L5 `do_sample` derived from temperature (> 0 → true). One function, `generation.task_overrides()`, is used by runs, by `python main.py params --model M --suite S` (shows exactly what a run would send, without calling the model) and by the resume check. LL/PPL requests use `SCORING_ONLY = {temperature 0, max_tokens 1, logprobs 1, echo True}`. Limitation: custom evaluations (MT-Bench, SimpleQA) bypass the chain. Also: lm-eval merges the result with `set_config(update=True)` for generate tasks only.

### Job folder (`outputs/jobs/<YYYYMMDD-HHMMSS>_<profile>_<suite>/`)

```
job.json        manifest: full profile record (no secrets), suite, subset, settings (seeds:
                random 0, numpy/torch/fewshot 1234, sampling_seed, bootstrap_iters,
                ruler_lengths, judge, exclude), versions (evalkit, lm_eval, commit, local
                harness changes, python, platform), tasks{status, error ≤ 500 chars,
                gen_overrides, n_total, request_type, ...}
tasks/<task>/  or  tasks/<entry>/<subtask>/   (+ summary.json / summary.md per entry)
   subset.json    mode, size, seed, n_total, n_selected, is_full, indices
   samples.jsonl  per document: doc_id, request_type, prompt (as sent, untruncated; chat =
                  JSON without images), gold, options[{text, loglikelihood, is_greedy}] (LL),
                  outputs, filters{name: {extracted, metrics, execution?}}, prompt_tokens,
                  output_tokens, latency_s, request_errors, thinking_finished, doc_hash,
                  prompt_hash, doc_meta
   result.json    {task, rows[], context{}}: one row per (metric, filter): value, stderr,
                  ci95_low/high, higher_is_better, n_evaluated, n_total, num_fewshot, ...
work/  request_cache_rank0.db | requests.jsonl | <task>_cache.jsonl | sandbox/
```

- Job id `YYYYMMDD-HHMMSS_<model>_<suite>` (`runner/job.py new_job_id()`, characters outside `[A-Za-z0-9._-]` → `-`). **Limitation:** two jobs started in the same second collide; nothing checks.
- Statuses: job `running` → `finished` | `failed`; task `pending` → `running` → `done` | `awaiting_sandbox` → `done` | `failed`. "finished" does not mean scored (EXEC tasks may still await the sandbox).
- **Crash safety:** `storage/files._write_json()` writes `<file>.tmp` then `os.replace` (same for `samples.jsonl`); order samples → result → status done. Not atomic: `summary.md`, `requests.jsonl`, `<task>_cache.jsonl` (append-only). Leftover `*.tmp` files are safe to delete.
- **Dead jobs still "running":** the job is marked failed only if the exception came from `simple_evaluate` in `_run_task`. Preflight failures, sandbox self-test failure, a custom-evaluation EvalkitError and Ctrl+C (KeyboardInterrupt is not an Exception) leave `running` with `finished_at: null`; only the `job_done status=failed` progress event (`except BaseException` in `run_job`) signals them — one reason the dashboard relies on events, not on `job.json`.
- **Two writers:** nothing locks a job folder; a second process overwrites `job.json`, and on Windows `os.replace` can raise PermissionError. Rule: one writer per job — and no reader during a write on Windows (Slide 21).
- Layout migration: jobs before 2026-11-24 are flat; `python main.py jobs --regroup` (`FileStorage.regroup`). `thinking_unfinished` was an int in older jobs and is now a list → readers accept both. `subset.indices_file` always points to `tasks/<task>/subset.json`, even for nested subtasks.
- **Public format:** the dashboard's importer reads `result.json` and `samples.jsonl` fields directly; renaming fields breaks it (documented in evalkit's results-storage guide).

### Progress events (`src/evalkit/runner/progress.py`)

One log line per event on logger `evalkit.progress` (stderr): `INFO evalkit.progress: EVALKIT_PROGRESS {json}` (`MARKER = "EVALKIT_PROGRESS"`, functions `emit`, `emit_plan`, `task_fields`). Events: `plan` (model, suite, resumed, `tasks[]` with name, entry, request_type, n_docs, status), `task_start` (task, entry, 1-based index, n_docs), `task_done` (status `done` | `awaiting_sandbox`), `task_failed` (error), `task_skip` (already done when resuming), `job_done` (status `finished` | `failed`). Every event carries `event`, `job_id`, `time`, `n_tasks`, `n_done` (done + awaiting_sandbox), `n_failed`, `remaining` (task names in run order). The JSON after the marker is declared stable — it is the integration contract with the dashboard, which needed no change in evalkit.

### Resume

`python main.py run --resume <job_id>`: done tasks skipped (`task_skip`); inside an interrupted task answered requests come from `work/request_cache_rank0.db` (lm-eval `CachingLM`); the subset is read back. **Refused** if model/suite, subset `{mode, size, seed}` (even full runs compare the seed), RULER lengths, `GENERATION_SETTINGS` (`served_model_name, model_path, endpoint, gen_kwargs, task_gen_kwargs, max_gen_toks, max_length, apply_chat_template, chat_template_args, system_instruction, chat_extra_body, thinking, think_end_token`), per-task gen overrides/limits, exclude, sampling seed or judge changed; `timeout_s`, `max_retries` and concurrency may change. MT-Bench and SimpleQA reuse their JSONL caches. Sampled requests are never cached → resumed sampled tasks restart from zero (split long sampled suites or use `limit:`).

## Slide 21 — eval_dashboard: components and their roles

The slide shows the dashboard's twelve components (React UI, Express API, Socket.IO, MongoDB, runner, importer, statistics, analysis + progress, references, training report + AI, accounts + visibility, datasets) and the live-run rule. Architecture, lifecycle (including the `job.json` race and "evalkit stops at the first failed task"), accounts and i18n are detailed below.

**Update (December 2026, code re-checked).** Since the first version of these notes the dashboard gained:
- `server/src/services/liveJobs.js` — a registry of the job folders this server is running. `runner.js` registers its runs; `importer.listJobFolders`, `readFullSample` and re-import ask `liveJob(dir)` first and use the manifest the runner rebuilds from progress events. This closes the residual `job.json` readers listed as a code observation in version 1.
- `server/src/services/trainingReport.js` — the training report (Model progress → Training report): a factual part computed from stored scores (always available) and an LLM narrative; stored as an Insight with scope `training-report`; downloadable as Markdown / HTML / PDF.
- `server/src/services/dossiers.js` — sourced background on reference models (`references/dossiers/architecture.json`, `references/dossiers/families/*.yaml`, built by `scripts/reference-sources/dossiers.py`).
- Analysis-LLM defaults (`services/llm.js LLM_DEFAULTS`): enabled, provider `openai` (OpenAI-compatible), model `Qwen/Qwen3-32B` at `http://192.168.170.108:8000/v1` (overridable by `ANALYSIS_LLM_URL`, `ANALYSIS_LLM_MODEL`, `ANALYSIS_LLM_KEY_ENV`), `maxTokens` 4096, `temperature` 0.3, `timeoutS` 600, `disableThinking: true` (`chat_template_kwargs.enable_thinking=false`); Anthropic remains selectable (`PROVIDER_DEFAULTS.anthropic`: `claude-opus-5-5`, `ANTHROPIC_API_KEY`).
- Ubuntu support: `scripts/setup.sh`, `start.sh`, `dev.sh`, `stop-mongo.sh` (portable Node 22 + MongoDB 8.0 under `.tools/linux`; data in `runtime/mongo/data-linux`; `db:export` / `db:import` to move data from Windows; cancel stops the whole process group with SIGTERM, SIGKILL after 10 s).

### eval_dashboard architecture (detail)

#### Components

```
Browser (React 18.3 + antd 5 + ECharts 5, Vite 5, react-router 6)
   | REST /api/*                ^ Socket.IO 4 (evaluation:update / :results / :deleted / :alert / :log,
   v                            |              datasets:sync, references:import)
Express 4 server (Node 22 portable) ── Mongoose 8 ──> MongoDB 4.4 (portable, runtime/mongo/data)
   |── services/runner.js ── spawn ──> python -u -B server/python/run_evalkit.py <eval_project> run --model … --suite …
   |                                    (cwd = eval_project; stdout+stderr piped back line by line)
   |                                    └─> eval_project/main.py (evalkit + lm-eval) ─> runtime/outputs/jobs/<job_id>/
   └── services/importer.js <── result.json / samples.jsonl of each finished task
```

- The server is the only component that talks to MongoDB and `eval_project`; Python only runs as child processes (`services/python.js pythonEnv()`, `runPythonJson()`); Node never imports evalkit.
- **Server startup** (`server/src/index.js main()`): `warmupRuntime` → `connectDb` → back-fill visibility → `syncIndexes` → `migrateLegacyReferences` → first-start `importProjectModels`/`importProjectSuites` → HTTP + `initSocket` → `autoloadDatasets` → `refreshInventory` → `autoloadReferences` → `recover()`; SIGINT/SIGTERM → `shutdownRunner`.
- **App** (`app.js createApp()`): JSON body limit 50 MB, `GET /api/health`, `attachUser`, `/api/auth`, then `requireUser` for everything else; JSON 404 for unknown `/api`; static `/docs` and SPA fallback; `errorHandler` (duplicate key → 409, Cast/Validation → 400).
- **Services** (`server/src/services/`): `runner.js`, `progressParser.js`, `importer.js`, `stats.js`, `analysis.js`, `progress.js`, `aiAnalysis.js`, `llm.js`, `messages.js`, `access.js`, `auth.js`, `inventory.js`, `datasets.js`, `evalkitSchema.js`, `yamlFiles.js`, `projectConfigs.js`, `python.js`, `runtime.js`, `references.js`, `referenceStore.js`.
- **Python helpers** (`server/python/`): `_bootstrap.py` (puts `eval_project/src` on `sys.path`, `dont_write_bytecode`, and when `EVALKIT_OUTPUT_DIR` is set patches `evalkit.paths.OUTPUT_DIR`/`SCRATCH_ROOT`/`RUNS_DIR` **in-process only** — this is how dashboard jobs land in `runtime/outputs` without modifying evalkit), `run_evalkit.py` (runs `main.py` via `runpy.run_path` with the same arguments), `export_catalog.py` (TaskManager + datacheck → `runtime/catalog/datasets.json`, ~20–30 s), `verify_datasets.py`, `inspect_dataset.py`.
- **MongoDB** (11 collections, `server/src/models/`): `User`, `Session`, `ModelProfile` (category own|reference), `Dataset`, `Suite` (category, tasks, defaults, exclude), `Evaluation` (snapshots, options, status, queued, watch, cancelRequested, origin dashboard|imported|reference, jobId, jobDir, command, pid, exitCode, error, attempts, live progress, summary, checkpoint, excludedEntries, owner, visibility), `TaskResult` (rows, primary, stats), `EntryResult` (headline, metrics, complete), `Sample` (per document), `Setting` (`analysisLlm`), `Insight` (stored AI analyses). Deleting an evaluation deletes its results and samples but not the job folder or Insights.
- **Runtime folder** (`services/runtime.js`): `runtime/mongo`, `runtime/configs/{models,suites}` (generated YAML), `runtime/logs/<evaluationId>.log`, `runtime/outputs/jobs/`, `runtime/catalog/`, `runtime/references/{cache,cards}`. `warmupRuntime()` creates folders only inside `eval_dashboard`, probes write+delete, removes stale probes and `*.tmp` older than 1 h (never in `mongo/data` or jobs), warns under 5 GB free or if `main.py` is missing; runs at start (strict), in `start-mongo.ps1`, `npm run warmup` and `POST /api/system/warmup`.
- **Setup** (`scripts/setup.ps1`): downloads portable Node 22 and MongoDB 4.4 into `.tools/` (SHA-256 verified, nothing system-wide), installs, creates `.env`, warms up; `scripts/dev.ps1` starts MongoDB, the API on :4000 in watch mode and Vite on :5173 (proxies `/api` and `/socket.io`). Configuration (`config.js`, `.env`): `PORT`, `MONGO_URI`, `EVAL_PROJECT`, `PYTHON`, `RUNTIME_DIR`, `EVALKIT_OUTPUT_DIR` (empty → `runtime/outputs`; `project` → `eval_project/outputs`, i.e. writes into eval_project), `IMPORT_JOB_DIRS`, `MAX_CONCURRENT_RUNS` (1), `IMPORT_SAMPLES` (true), `SAMPLE_TEXT_LIMIT` (6,000 chars).
- **Frontend conventions:** `useApi(url, params, deps)` for reads (cache key includes the language), `useAction()` for writes; live data only via `useSocketEvent` — "pages never poll"; all charts through `<Chart>` (theme base option); colours only from `theme.js` tokens; modals `Math.min(px, window.innerWidth − 32)`.
- **Ground rules** (developer guide §1): eval_project is read-only; everything written stays in `eval_dashboard/` (also tests — no `os.tmpdir()`); evalkit semantics are the source of truth; English text is the i18n key; secrets stay in `.env` (the DB stores only the env-var *name*); reference data is kept separate (`category: 'reference'`, `origin: 'reference'`).

#### Problems solved here

- **Live output:** `python -u` (unbuffered stdout) is required for live progress; `-B` (plus `dont_write_bytecode`) keeps `__pycache__` out of the read-only `eval_project`.
- **Writes into eval_project:** avoided by the in-process `EVALKIT_OUTPUT_DIR` patch and content-addressed generated YAML in `runtime/configs`.
- **Large client bundle** (antd + ECharts): accepted for a local tool; code-split pages if needed.
- **Port 4000 in use:** another server or the debugger; only one can listen.

### Job lifecycle and the job.json race on Windows (detail)

#### States and run slots (`server/src/services/runner.js`)

`pending` (created or queued; flag `queued: true`, `queuedAt`) → `running` → `completed` | `error`. In-memory run state: the `active` Map keyed by evaluation id.

- `startEvaluation(id, {resume})`: 409 if already running; 409 if completed and not resume ("create a new one (or 'Run again')"); 409 for resume without `jobId`; validates via `prepareConfigs(..., {dryRun: true})`; if `active.size ≥ MAX_CONCURRENT_RUNS` → queued; else `launch()`.
- `pump()`: while slots are free, start the oldest queued evaluation (`sort({queuedAt: 1})`).
- `launch()`: writes/reuses YAML, `buildArgs()` → `['-u', '-B', run_evalkit.py, <project>, 'run', '--model', yaml, '--suite', yaml, …]` plus `--limit/--sample/--seed`, `--sampling-seed`, `--bootstrap-iters`, `--tasks`, `--exclude`, `--judge`, `--ruler-lengths`, `--start-mock --mock-port 8765`, `--resume <jobId>`; log file `runtime/logs/<id>.log` with `[dashboard]` header lines; `spawn(python, args, {cwd: eval_project, env: pythonEnv(), windowsHide: true})`.

#### Parsing the child's output (`server/src/services/progressParser.js`)

- `lineSplitter()` splits on `\r\n`, `\n` **and bare `\r`** (tqdm redraws).
- `parseProgressLine()` finds `EVALKIT_PROGRESS` and JSON-parses the rest. Handling (`handleEvent`): `plan` → task table, first `job_id` sets `jobDir`; `task_start` → current task; `task_done` with `done` → `queueImport(state, task)` (with `awaiting_sandbox` the import waits for the second `task_done`); `task_failed` → `state.lastError`; `task_skip` → picked up by the final import; `job_done` → `jobStatus`, phase finishing.
- `parseTqdm()` (regex on `NN%|…| a/b [eta, rate]`) → within-task progress such as "Running generate_until requests 120/400"; socket emits throttled to 700 ms; the log keeps one bar line per 5 s.
- `parseErrorLine()`: evalkit's `error: …` → `lastError`; `^\w*(Error|Exception)\b.*:` → `lastTraceback`.
- Log ring of 400 lines for the Log tab; lines batched to room `eval:<id>` every 250 ms; `scheduleSave` persists progress (immediately on events, debounced 1 s for bars).

#### Incremental import

`queueImport` chains imports per evaluation on `state.importChain` (never two imports of the same evaluation concurrently — large jobs with 150k+ samples take tens of seconds) → `importTask` → `refreshEntries` → `refreshSummary` → `evaluation:results`. Results appear dataset by dataset.

#### Finish, cancel, resume, recover

- `finish(state, code, signal)`: flush logs, await the import chain; status: cancelRequested → error "cancelled by the user"; exit 0 and job not failed → completed; else error = `lastError || lastTraceback || "main.py exited with code N"`; tasks still `running` → failed; final `importJobResults()` (the process is gone, so reading `job.json` is safe; catches sandbox-scored tasks); if completed → `notifyCheckpointChanges()`; `pump()`.
- Cancel: `killTree(pid)` = `taskkill /pid <pid> /T /F` on Windows (process-group SIGTERM elsewhere); queued → unqueue; followed runs → kill `ev.pid`, "stopped by the user".
- Resume: same job with `--resume`; Run again: new evaluation with the same settings.
- `recover()` at startup for dashboard runs still marked running: job running and pid alive → follow; finished → completed + import; else error "the dashboard server stopped while this evaluation was running; use Resume to continue".

#### evalkit stops at the first failed task

Verified in `src/evalkit/runner/executor.py`: on an exception the job status becomes `failed`, the task `failed` (event `task_failed`) and a `RunError("task X failed: … Fix the cause and continue with python main.py run --resume <job_id> …")` is raised; the outer handler emits `job_done status=failed`. Remaining tasks are never attempted — one bad task hides the rest of the suite (example from development: a task's `max_gen_toks` larger than the profile's `max_length`). **Dashboard handling:** task marked failed with its error, the evaluation goes to `error` with that message, finished tasks are kept (already imported), remaining tasks stay pending in the Progress table. **Recovery:** fix and **Resume**, or **exclude** the dataset (`--exclude` glob or "Only these entries" = `--tasks`) and **Run again** (evalkit refuses `--resume` with a changed exclude). **Prevention:** profile and suite validation at create time (dry run); **Check** on a model (`GET /v1/models` per base URL); the troubleshooting table lists common causes (server unreachable, dataset without local data, LL datasets on a chat endpoint). **Limitation:** no dashboard check of task token limits vs `max_length`.

#### The job.json race

**Problem.** evalkit writes `job.json` atomically: write `job.json.tmp`, then `os.replace(tmp, job.json)`. On Windows, `os.replace` fails with `PermissionError [WinError 5]` if *any* other process has `job.json` open at that moment (Windows file-sharing semantics: the replace needs delete access to the target), and evalkit crashed mid-run. The first runner polled `job.json` for progress — and occasionally killed the run it was watching. Editors and scripts that open the file cause the same crash.

**Solution** (developer guide §8 "Why the runner never reads job.json of its own runs"; comments in `runner.js queueImport` and `watchTick`):

1. While its own `main.py` is alive, the runner never reads `job.json`. It builds a **synthetic manifest** from the `plan` and task events — `syntheticManifest(state)` → `{job_id, model: {name}, suite: {name}, tasks: {name: {suite_entry, request_type, n_total, status}}}` — exactly what `importTask`/`refreshEntries` need.
2. A task's files are imported only after its *final* `task_done` with status `done` (EXEC tasks first report `awaiting_sandbox` and their files are rewritten by sandbox scoring). `importJobResults` treats only `done` as ready while the manifest says running.
3. External jobs (CLI or an earlier server) are read only through the opt-in **follow** (`POST /api/evaluations/:id/watch`): `watchTick` every 20 s, `stat(job.json)` first, read only if the mtime changed *and* is at least 5 s old (quiet period); errors from a half-written manifest are swallowed until the next tick; orphan detection (pid dead, manifest still running → "main.py stopped while the dashboard was not watching it; use Resume").
4. `job.json` is read in `finish()` only after the child has exited.

**Remaining exposure — closed.** Version 1 of these notes listed `readFullSample`, `POST /:id/reimport` and `listJobFolders()` as unguarded `job.json` readers. The current code routes them through `server/src/services/liveJobs.js` (`liveJob(dir)` returns the runner's rebuilt manifest for a live run), so no dashboard code path opens a live run's `job.json`. `/exclude` and `/restore` are guarded (409 "wait until the evaluation has finished"). User-facing rule for CLI jobs: import finished jobs only, if possible.

#### Importer details (`server/src/services/importer.js`)

`importTask()` reads `result.json` rows with numeric values (`pickRow`), chooses the headline (`choosePrimary`), streams `samples.jsonl` (`readline`) computing stats (`n_samples`, latency mean/p50/p95 nearest-rank, prompt/output token means, `n_request_errors`, `n_thinking_unfinished`, `score_mean`), and with `IMPORT_SAMPLES` bulk-inserts `Sample` documents in batches of 1,000 (`insertMany ordered:false`), truncating texts (`SAMPLE_TEXT_LIMIT` 6,000; gold/extracted ≤ 2,000; options ≤ 500; arrays ≤ 64; flag `truncated`). `importJobFolder()` creates `origin: 'imported'` evaluations; `fillTimesFromResults()` reconstructs task times from `result.json` because `job.json` has none (for stopped jobs: the later of the last task finish and the manifest mtime). `excludeEntries`/`restoreEntries` remove a benchmark's results with a reason and remember it so re-imports skip it; restore force-re-imports from the job folder. Imported evaluations can only be resumed with the original settings; options can change only while pending (409).

### Accounts, visibility, i18n, UI rules, testing (detail)

#### Accounts (`server/src/services/auth.js`)

scrypt (N 16384, r 8, p 1, keylen 64, random 16-byte salt, stored `scrypt$N$r$p$salt$hash`; passwords ≥ 8 characters); session = random 32-byte token (base64url) in an httpOnly, SameSite=Lax cookie `evd_session`, only its SHA-256 in the DB, TTL index 30 days; sign-in throttle `MAX_FAILS = 8` within `FAIL_WINDOW_MS = 15 min` per username and address; no CORS headers (same origin only). The **first account becomes admin** and adopts ownerless records. **Testing rule** (project memory and developer guide): never create the first account in the real database during tests — use a separate `MONGO_URI` (e.g. `eval_dashboard_authtest`) on another port.

#### Visibility and roles (`server/src/services/access.js`)

Models have `owner` (null = shared project profile) and `visibility` public | private; evaluations copy the owner (creator) and the model's visibility; changing a model's visibility runs `syncEvaluationVisibility` and clears the socket access cache. `modelFilter(user)` / `evaluationFilter(user)` = not reference AND (public OR own). `canEditModel` (owner; shared → admin), `canManageEvaluation` (owner, or admin for public), `canEditSuite` (owner or admin; suites are shared). Loaders: `visibleEvaluation`/`visibleModel` answer **404** for hidden items (existence not revealed); `managedEvaluation`/`editableModel` answer 403. Admin-only: dataset sync/upload/edit/delete, inventory refresh, job import, warmup, project and reference imports, LLM settings. The client's `admin: true` menu flag is cosmetic — the server enforces. Socket.IO: the handshake authenticates with the cookie; rooms `users`, `user:<id>`, `eval:<id>` (joined only if `canSeeEvaluation`); `emitEvaluation` → `users` for public, `user:<owner>` for private.

#### Internationalisation

English text is the key: `t('English text', vars)`; `tk()` marks module-level constants for the checker; Japanese dictionaries in `client/src/i18n/ja/{shell,configure,evaluate,analysis,reference}.js` (~1,050 lines) merged by `i18n/ja.js`. `I18nProvider` picks the language from `localStorage['eval-dashboard-lang']`, else `navigator.language` starting with `ja`, else English (per browser, not per account), and sets `dayjs.locale`, `<html lang>` and antd's `ConfigProvider` locale plus a Japanese font stack. `t()` returns fragments when a variable is a React element (links inside sentences in any word order). Server-generated findings are `msg(key, vars)` → `{text, key, vars}` (`services/messages.js`) and are localised at the route edge (`localizeMessages(list, requestLang(req))`, header `X-UI-Lang`); checkpoint alerts are worded in the browser. Checker: `client/scripts/i18n-check.mjs` (`npm run i18n:check` = `--strict`) reports missing translations, placeholder mismatches, conflicting translations and `--unused`; it sees only literal keys, so `t(variable)` must be backed by `tk('…')`. **Pitfall:** a finding pushed as `{text}` works in English but is never translated (the test only catches untranslated benchmark findings). Not translated on purpose: server error messages, names, logs and the AI report input (the LLM is told the answer language).

#### No horizontal scroll

`styles.css`: `.ant-table-content { overflow-x: visible !important; }`, `.ant-table-cell { overflow-wrap: anywhere; }`; ids and code wrap; less important columns hidden below `lg` (antd `responsive`); wide matrices paged with `useColumnPager(total, {reserve = 400, colWidth = 110})` + `<ColumnPager>` (ResizeObserver computes `perPage = floor((width − reserve)/colWidth)`); `.clamp-2` for long text; modals sized `Math.min(px, innerWidth − 32)`.

#### Datasets and inventory (dashboard side)

`server/src/services/inventory.js`: suites are the source of truth — `active/suite` (used by a suite), `active/manual`, `pending` (candidates); `refreshInventory()` recomputes from `Suite.tasks[].name` (bulk `$set` in chunks of 500) at start, after every successful non-GET on `/api/suites` (middleware) and on demand. **Pitfall:** writing suites directly in MongoDB bypasses the middleware → restart or `POST /api/datasets/inventory/refresh`. Dataset JSON uploads *describe* datasets, they do not create them; unknown names are kept but not verified. Verification: Slide 5.

#### Testing

`server/test/core.test.js` (13 `node:test` tests: progress events, tqdm/error parsing, line splitting, headline metric, size-weighted entry, paired McNemar + unpaired, schema validation, warmup, scrypt, access rules, analysis LLM against a local fake HTTP server for both providers, progress insights, Japanese templates/placeholders). Tests must not need MongoDB, Python or eval_project; temporary files go inside eval_dashboard and are removed in `finally`; on Windows `node --test` must be pointed at the file (a folder argument does not work). End-to-end without a GPU: mock model, suite `smoke`, 3 documents, "Start the mock vLLM server" (`--start-mock --mock-port 8765`); a second run must log "identical file exists" for both YAML files. evalkit's `mock_server.py` returns deterministic crc32 log-probs and `" The answer is <A-D>. #### <0-99>"`, ignores stop/max_tokens/chat_template_kwargs and never emits `</think>` — scores mean nothing. Reproducing a failing run outside the dashboard: copy the command from the Configuration tab and run it in `eval_project`; logs in `runtime/logs/<id>.log`.

## Slide 22 — What is distinctive compared with other frameworks

### Comparison with other frameworks (as on the slide)

| Capability | evalkit + eval_dashboard | lm-evaluation-harness alone | Others (general remark) |
|---|---|---|---|
| Offline, verified datasets | local `data/` only; every task built to verify (1,260 runnable) | loads from the Hugging Face Hub by default | mostly online dataset hubs |
| Config-driven runs | YAML profiles + suites; settings recorded; resume refused on change | CLI flags and task YAMLs | config files are common (e.g. OpenCompass) |
| Per-document evidence | every prompt, output, extraction, tokens, latency stored and browsable | optional sample logging (`--log_samples`) | varies |
| Significance-aware compare | paired McNemar, Holm, verdict per benchmark | standard error per task; no model-vs-model test | rarely built in |
| Training-checkpoint progress | ordering by step, core mean, findings, alerts, training report | not a focus | not a typical focus |
| Published-score comparison | 40 sources, ~720 models, mapping by setting, fair per-source ranking | — | public leaderboards (e.g. HELM, Open LLM Leaderboard) |
| Live, multi-user UI | live progress, accounts, public/private, English + Japanese | CLI only | HELM and OpenCompass provide result viewers |
| Breadth of benchmarks | ~55 benchmarks in suites (lm-eval tasks + own tasks) | thousands of tasks | large catalogues |

**Evidence and caution.** The left two columns are based on our code and on the vendored harness (evalkit wraps it). The right column summarises the public descriptions of OpenCompass, HELM, OpenAI's simple-evals / evals and Hugging Face lighteval in general terms; it is not a feature audit of current versions and should be verified before being quoted externally. The trade-offs of our approach: fewer benchmarks than large frameworks, dependence on lm-eval's task definitions, a single-site deployment, and no Arena-style or agentic benchmarks yet.

## Slide 23 — Use (1/4): set up, register a model, build a suite, start a run

### Step by step (slide 23)

1. **Set up.** Windows: `scripts\setup.ps1` once (portable Node 22 + MongoDB into `.tools/`, SHA-256 verified; `npm install`; `.env`; warm-up), then `scripts\dev.ps1` (MongoDB, API on :4000, Vite on :5173). Ubuntu: `scripts/setup.sh` once, `scripts/start.sh` (or `dev.sh`). Set `PYTHON` and `EVAL_PROJECT` in `.env`.
2. **Sign in** at `http://localhost:4000`; the first account becomes administrator.
3. **Register a model** (Models → New model): backend, `/v1` base URL(s), served model name, tokenizer, `max_length`, decoding settings, chat template / thinking; the YAML that will be generated is shown live; **Check** calls `GET /v1/models` on every base URL.
4. **Build a suite** (Test suites → editor): benchmarks (exact lm-eval names), shots, limits, generation settings; the generated YAML and the suite size are shown.
5. **Start an evaluation** (New evaluation, screenshot `new-evaluation.png`): model, suite, documents full or partial (count or fraction; first N or seeded random), only these entries / exclude, checkpoint label + training step, advanced options (judge, RULER lengths, sampling seed, bootstrap iterations, mock server) → **Create & start**. A quick test without a GPU: model `mock`, suite `smoke`, partial 3, "Start the mock vLLM server".

### The dashboard's view of configuration

The dashboard stores profiles and suites in MongoDB and generates evalkit YAML only when needed (`server/src/services/yamlFiles.js ensureYaml(kind, name, data, projectFile, {dryRun})`): cleaned and validated into evalkit's structure (`evalkitSchema.js`: `cleanModelConfig`, `validateModelConfig`, `cleanSuite`, `validateSuite`, `MODEL_KEYS`, `BACKENDS`, `ENDPOINTS`); if the project file is unmodified and deep-equal it is used directly; else a content-addressed `runtime/configs/<kind>/<name>__<sha12>.yaml` is written or reused ("identical file exists"); `dryRun` validates at create time without writing. Project profiles are shared and editable only by admins; users duplicate them (editing never touches `eval_project` files; "Restore project file" undoes). **Limitation:** the dashboard does not cross-check task generation lengths against `max_length`, so such errors still surface as a failed task (Slide 21).

## Slide 24 — Use (2/4): follow live, read results, compare runs

### Step by step (slide 24)

6. **Follow live** — Progress tab (overall progress, current dataset with request counter, per-dataset table), Log tab; results appear per finished dataset.
7. **Read one run** — Results (headline per benchmark with 95 % CI), Samples (every scored document; filter wrong answers), Breakdown (per category, Wilson intervals), Performance (time, throughput, tokens, errors, unfinished thinking), Configuration (snapshot, YAML, exact command, job id).
8. **Compare runs** — Analyze → Compare (screenshot `compare.png`): baseline first; paired exact McNemar when both scored the same documents, else unpaired; Holm across rows; verdicts.
9. **Leaderboard** — model × benchmark, latest or best run; compare means only within one suite and full runs.

### Analysis: leaderboard and compare (detail)

#### Compare (`server/src/services/analysis.js compare(ids, {level = 'entry' | 'task', entry, paired = true, scope})`)

The first id is the baseline. For each row (benchmark, or subtask when drilling into one) the server decides paired vs unpaired (Slide 14), computes the difference, CI, p and Holm-adjusted significance (`holmAdjust` across the comparison's rows, per compared run), and a verdict via `direction(result, higherIsBetter)` — `untestable` if significance unknown, `same` if not significant, else better/worse respecting lower-is-better metrics. Summary per run: better/worse/same/untestable counts, `betterHolm`/`worseHolm`, `meanDiff`. UI: scores with 95 % intervals (`dotCi`), difference forest plot, a tooltip with the McNemar contingency. The screenshot (`docs/site/assets/img/compare.png`) shows two full runs of `qwen3-4b-base` on `qwen3_base_report`: 0 better, 0 worse, 6 same, mean Δ −0.6.

**"Compare like with like"** (user guide): paired tests only with the same documents (full runs or the same seeded subset), stored samples and the same headline metric; otherwise unpaired, or "not testable" without SEs.

#### Leaderboard (`analysis.leaderboard({suite, entries, models, includeIncomplete, level, entry, pick = 'latest' | 'best', scope})`)

One cell per model × benchmark from the latest or best evaluation; rank per column (lower-is-better if any cell says so); `mean` = plain (macro) mean over proportion, higher-is-better cells; `meanRank`. Heat shading by `theme.js seqCell`, best cell bold; wide matrices paged by `useColumnPager`. **Pitfall:** each cell is taken independently, so rows can mix suites, partial runs and settings; a Mean over 3 benchmarks is not comparable with one over 20 → pick one suite and full runs, check tooltips, use Compare for significance.

#### Other analysis pages

- **Trends & regressions** (`analysis.history({model glob, suite, entries, minDrop = 1})`): per series, consecutive drops ≥ `minDrop` points with an unpaired test.
- **Breakdown** (`analysis.breakdown(evaluationId, task, field)`): Mongo `$group` by `docMeta.<field>` (≤ 200 groups), mean score, Wilson CI when the score sum is an integer; `breakdownFields` proposes fields with 2–80 distinct values among the first 400 samples.
- **Distribution** (latency, output tokens, prompt tokens; 24 bins; correct/wrong/unscored; ≤ 200,000 samples) and the **Performance** tab (time, throughput, tokens, errors, unfinished thinking).
- **Samples** tab: every scored document, filter by wrong answers to find extraction failures and cut-off outputs; "Full record" reads the original JSONL line (`readFullSample` uses a string pre-filter on `"doc_id": N,` then exact compare).
- **Benchmark view** (`progress.js benchmarkHistory(entry)` + `benchmarkInsights`): one benchmark over time for several models; findings leader, spread, improving/declining (|change| ≥ 1, top 5), noise (typical CI = 1.96 × mean SE), saturated (leader ≥ 90).
- Data export: `GET /api/evaluations/:id/export?format=csv|json`.

## Slide 25 — Use (3/4): model progress, alerts and the training report

### Step by step (slide 25)

10. **Label checkpoints** — checkpoint label and training step in New evaluation, via the evaluation page tag, or in bulk with **Checkpoints** on Model progress.
11. **Model progress** (screenshot `model-progress.png`) — scores over checkpoints, dashed core mean, What changed, findings.
12. **Checkpoint alert** — pushed when a dashboard run completes and something changed significantly.
13. **Training report** — Model progress → Training report → Generate: LLM narrative (executive summary, training process, performance evaluation, strengths, weaknesses and regressions, recommendations) plus the measured data; stored; download as Markdown / HTML or print to PDF. The Overview page's **Training overview** (screenshot `training-overview.png`, cropped from `docs/site/assets/img/training-overview.png`) shows each model's latest core mean, change and state. Recipe "track a model through training": user guide §14.

### Training progress, checkpoint alerts, AI analysis (detail)

#### Model progress (`server/src/services/progress.js modelProgress(model, {scope, suite, withReferences = true})`)

- Only completed evaluations within the user's scope (`evaluationFilter(req.user)`).
- Checkpoint metadata on an evaluation: `checkpoint{label ≤ 80 chars, step}` (`cleanCheckpoint` in `routes/evaluations.js`), set in New evaluation, via the evaluation page tag, or in bulk with the Checkpoints editor; label fallback `step <n>`, then the evaluation name.
- `orderEvaluations`: by `checkpoint.step` **only if every evaluation has a numeric step**, else by date (`finishedAt || startedAt || createdAt`).
- Rows per benchmark from `EntryResult.headline` (proportions × 100, SE × 100). **Core benchmarks** = proportion benchmarks present in ≥ ⌈n/2⌉ evaluations; per evaluation `meanCommon` (mean over the core it has), `meanAll`, `coverage` = core it has / all core; **partial** = coverage < 0.5 → drawn but excluded from comparisons, the training overview and the default What-changed pair.
- Significance: `compareScores(a, b)` — |b − a| > 1.96 √(se_a² + se_b²), or ≥ 2 points without SEs.
- Findings (`modelInsights`): `single`, `overall` (first vs last over shared benchmarks, ±0.5), `partial`, `improved`/`regressed` (previous → latest substantial, significant, sorted by |Δ|), `past-best`, `plateau` (n ≥ 3, last 3 `meanCommon` span < 1), `coverage` (benchmarks missing in the latest), `weakest`, `reference-behind`/`-ahead` (gap = ours − median of up to 6 suggested published models of similar size; ≤ −3 behind, ≥ +3 ahead; `suggestModels` ranks by |ln(size/yourSize)| − 0.4 same family − 0.2 same kind − min(0.3, nScores/60)). Each finding is built with `msg()` so it can be translated.
- `progressOverview(scope, {limit: 60})` (training overview on the Overview page): state priority single → regressed → plateau → improving (Δ > 0.5) → declining (< −0.5) → flat, sparkline. It calls `modelProgress` once or twice per model — the first thing to cache if it gets slow.
- **Screenshot** (`model-progress.png`): `qwen3-4b-base`, 4 evaluations on `qwen3_base_report`, 17 benchmarks (11 core). The +34.7 bar for `evalkit_mmlu_redux_v1` (38.2 → 72.9) is not a training effect but the loader fix of Slide 15 — the dashboard correctly flags it as significant; only the stored samples reveal that the earlier prompts were broken.
- Troubleshooting: only one point → only one completed evaluation on that suite or different profile names (`modelProgress` groups by model name); wrong order → add steps for every evaluation; evaluation missing → it is partial.

#### Checkpoint alerts

`runner.finish()` (completed only) → `notifyCheckpointChanges(id)` (dynamic import, errors only logged) → `checkpointAlert(id)`: skip imported/reference; audience = owner if private, everybody otherwise; `modelProgress(model, {suite: same suite, withReferences: false})`; predecessor among substantial evaluations in training order; significant changes per benchmark; null if first or nothing changed. Payload `{_id, name, model, suite, label, previous, meanFrom, meanTo, regressed[], improved[]}` is structured so the **browser** words it (i18n). `App.jsx` shows `notification.warning` with `duration: 0` if anything regressed, else a success notification for 8 s, with a button to the progress page. Test hook: `GET /api/analysis/progress/alert/:id`. **Limitations:** no alert for imported/followed jobs, first evaluations, insignificant changes or users without an open browser window.

#### AI analysis (`server/src/services/aiAnalysis.js`, `llm.js`)

- **Configuration:** one `Setting {key: 'analysisLlm'}` edited by admins (Settings / System page). Current defaults (`LLM_DEFAULTS`, re-checked December 2026): enabled, provider `openai` (OpenAI-compatible, e.g. vLLM), model `Qwen/Qwen3-32B`, base URL `http://192.168.170.108:8000/v1`, `apiKeyEnv 'VLLM_API_KEY'`, `maxTokens 4096`, `temperature 0.3`, `timeoutS 600`, `disableThinking: true`; `.env` overrides `ANALYSIS_LLM_URL`, `ANALYSIS_LLM_MODEL`, `ANALYSIS_LLM_KEY_ENV`. Switching the provider to Anthropic applies `PROVIDER_DEFAULTS.anthropic` (`claude-opus-5-5`, `ANTHROPIC_API_KEY`, 16,000 tokens, 300 s). (Version 1 of these notes described the earlier defaults: disabled, Anthropic.) Keys never leave the server: only the variable *name* is stored; `llmStatus()` reports `keySet` and `ready`; non-admins see only `{enabled, ready, provider, model}`. "Fill from a model profile" copies a vLLM profile's base URL, served name and key variable.
- **Anthropic provider** (`completeAnthropic`): official SDK, `maxRetries: 2`, `thinking: {type: 'adaptive'}`, `output_config: {effort}`; for models in `FALLBACK_MODELS` the beta server-side fallback is requested; only text blocks returned; `stop_reason 'refusal'` → 502; `max_tokens` → `truncated`.
- **OpenAI-compatible provider** (`completeOpenAi`, e.g. own vLLM): `POST {baseUrl}/chat/completions` with system + user messages, Bearer only if the variable is set, `AbortSignal.timeout`; strips `<think>…</think>`; `finish_reason 'length'` → truncated.
- **Error mapping:** not enabled / no base URL → 409; authentication (message names the variable), not found, bad request, network, empty text, refusal → 502; rate limit → 503; invalid settings → 400. "Test connection" (`POST /api/analysis/llm/test`) uses unsaved values and the prompt "Reply with exactly: OK".
- **Prompt:** a system prompt (senior ML engineer analysing evaluation results during training; be specific and quantitative; distinguish real changes from noise using intervals; mark causes as hypotheses; actionable next steps; note non-comparable published settings; sections Summary, Progress, Strengths, Weaknesses & regressions, Likely causes (hypotheses), Recommended next steps, Caveats; ≲ 700 words) plus a factual English report (`modelReport`: evaluations in training order with labels/steps/core means, score table benchmark × evaluation with ±1.96·SE, at most 60 benchmarks, automatic findings, gaps to similar-size published models; `benchmarkReport` for the benchmark view) and "Answer in English | Japanese (日本語)".
- **Privacy:** only aggregates, names, dates and labels are sent — no prompts, samples or outputs. With Anthropic each analysis is a paid API call and the report leaves the network; with an OpenAI-compatible server in the network everything stays local. The report is also downloadable without any LLM (`GET /api/analysis/report`).
- **Storage:** `Insight.create({scope, key, suite, language, text, provider, model, usage, evaluationIds, user})`; `GET /api/analysis/ai` returns the 10 newest whose `evaluationIds` are all visible to the user. Insights outlive deleted evaluations (hidden by that visibility rule).
- **Troubleshooting:** "authentication failed" → the named variable is missing in `.env`; `.env` is loaded once at start → restart; "not reachable" → base URL must end in `/v1`, or raise the timeout; "truncated" → raise max tokens.

## Slide 26 — Use (4/4): compare with published models, import jobs

### Step by step (slide 26)

14. **Compare with mine** (Reference → Compare with mine; screenshot `reference-compare.png`): pick an evaluation and a source; rank per benchmark and on average, fair per-source formulas.
15. **Similar models** (reference model drawer; screenshot `reference-similar-models.png`): closest size, same family/kind first, shared benchmarks, mean Δ, how often they score higher; expanding a benchmark row shows your evaluations' rank among the source's models.
16. **Import jobs** (Evaluate → Import jobs): job folders from eval_project's `outputs/jobs` (configurable `IMPORT_JOB_DIRS`) become `imported` evaluations with all results and samples.
17. **Follow a CLI run** — opt-in follow reads `job.json` every 20 s and only when it has been quiet for ≥ 5 s (Slide 21).

The technical background of the published-score comparison and of evalkit's reproduction of published scores follows.

### Published scores: pooled, fair ranking (detail)

#### Storage (`server/src/services/referenceStore.js`, the only reader/writer)

Published data reuses the normal collections, isolated by category/origin: a source = `Suite {category: 'reference', name: <key>, reference: {title, kind, origin, url, notes, benchmarks: {name: {label, setting, order, note, evalkit: [...], evalkit_alt}}, …}}` with keys `project:<id>`, `card:<id>`, `hf:leaderboard_v1|v2`, `evalplus`, `upload:<id>`, `manual:<id>`; a reference model = `ModelProfile {category: 'reference', reference: {family, version, sizeB, activeB, kind, hfId}}` (not runnable); published scores = `Evaluation {origin: 'reference', status: 'completed'}` per (source, model) plus one `EntryResult` per benchmark with `headline.value = score / 100` (same 0–1 scale as own results). `modelFilter`/`evaluationFilter` exclude references everywhere else. Legacy collections are migrated and dropped at startup (`migrateLegacyReferences`).

#### Importers and normalisation

Slide 5 lists the per-source formulas. Additional rules: model names are normalised and parsed (`parseModelName(name, hint)` → family via the `FAMILIES` regex table, version, size from tokens like `7b`, `135m`, `8x7b`, active `a3b` with `KNOWN_SIZES` overrides, base/instruct via `INSTRUCT_RE`). Sources: `importProjectReferences()` (eval_project `configs/references/*.yaml`), `importDashboardReferences()` (34 YAML files in `eval_dashboard/references/`, re-imported at every start), `importLeaderboardV1/V2()`, `importEvalPlus()` (auto-imported once if missing; offline → only a warning), uploads (`importReferenceDocument` YAML/JSON, `importCsv` with columns model, benchmark, value [, size_b, kind, setting, hf_id], `upsertReferenceScore` manual). Background import state machine `startImport(kind)` broadcasts `references:import`. Snapshot (Nov 2026): **40 sources, 10,390 scores, ~720 models**.

#### "Your" value for a published benchmark (`ourBenchmark(spec, entries, tasks)`, `partValue(part, …)`)

- `{entry, metric, filter}` → the suite entry's metric row (document-weighted by evalkit `combine`);
- `{entry, …, aggregate: 'mean'}` → plain mean over the entry's leaf tasks, SE = √Σ SEᵢ² / k;
- `{tasks: 'glob', …, aggregate: 'mean' | 'weighted'}` → leaf tasks matching the glob whatever the entry is called; weighted with wᵢ = `n_evaluated || n_total || 1`, SE = √Σ (wᵢ/W)² SEᵢ²;
- several parts (e.g. IFEval prompt + instruction level) → plain mean × 100, SE = √Σ SEᵢ² / k × 100 (assumes independence — **understates** uncertainty for correlated parts), CI ± 1.96 SE; a benchmark appears only if **all** parts are present; `uses` = the suite entries it was computed from.
- Code observation: a part without `aggregate` that matches several leaves takes the first match.
- The setting shown under a benchmark (e.g. "5-shot") is the **published** one; comparability requires your suite to use it (run `open_llm_leaderboard_v1/v2`, `qwen3_base_report`, etc.; the importers create shared suites `open_llm_leaderboard_v1/v2` with matching shot counts).

#### Compare with mine (`GET /api/references/standings` → `evaluationStandings(ev, {sources})`; client `pages/ReferenceStandings.jsx`)

Server: every (source, benchmark) "session" the evaluation can be scored on, each with the full published ranking, `ours`, `rank = #(refs > ours) + 1`, `of`, `beat`; plus metadata and a size guess. Client, after filters:

1. groups sessions by `uses` (one row per benchmark of *your* evaluation);
2. **pools** published models across sources, **one score per model** (dedupe key `sameModel(name)`: lowercase, strip `-hf`, strip `meta-` before llama, drop non-alphanumerics), preferring non-leaderboard sources (own report/card) over leaderboards;
3. **fair rank:** each candidate m carries `oursS` = your score computed with *its own source's* formula; rank = #{m : value_m > oursS(m)} + 1 — ties count in your favour;
4. filters: size (similar = guessed size ÷2 … ×2, or a range), base/instruct, families;
5. **Average** row: models with ≥ ⌈n/2⌉ of the rows in view; each model's average is compared with `oursSame` = your average over the same rows;
6. rankings with fewer than `SMALL_FIELD = 10` published models are flagged; benchmarks no source covers are listed greyed.

Example (screenshot `reference-compare.png`): `qwen3-4b-base` with `qwen3_base_report` vs the Qwen3 report (8 benchmarks, 12 base models): average 67.7, rank 7/13 (the published Qwen3-4B-Base also averages 67.7); MMLU 73.0 rank 8/13; GSM8K 87.7 rank 7/13. Reading rules from the user guide: trust the Average over many benchmarks more than a single row; "is rank 7 worse than rank 6?" — not if the gap is inside your 95 % interval.

Legacy path: `analysis.referenceComparison` compares directly against an eval_project reference file (`withinCi = |diff| ≤ 1.96·SE`), mirroring `report reference`.

### evalkit: reproducing published scores (detail)

#### Method

Pick a source that states its settings (Qwen3 Technical Report, arXiv:2505.09388 §3.3 Tables 3–8; Qwen2.5 report arXiv:2412.15115 §5.1 Tables 4–5), encode them in a reproduction suite (`qwen3_base_report`, `qwen25_base_report`), run full benchmarks with a base model (no chat template, greedy), and compare per benchmark. Published values live in `configs/references/<id>.yaml` (`qwen3_base`: 12 models, 15 benchmarks; `qwen25_base`; `qwen25_instruct` — settings not published; `qwen35_card`). `python main.py report reference --reference <id> [--as MODEL] <job>` gives a verdict per benchmark: **consistent** (published value inside our 95 % CI), **differs**, **too few samples** (n < 30), **not run / not reproducible**; it warns about chat template on a base model or a non-reproduction suite. With 12 benchmarks about one "differs" can appear by chance; recheck single "differs" with a larger sample. A few points off → prompt or extraction; 10+ points or many "differs" → setup error (wrong model, chat template on a base model, quantisation, truncated answers). The Qwen3.5 model cards are a poor reproduction target (hard sets only, thinking mode, no pipeline details).

#### Results (Qwen3-4B-Base, full runs, 2026-11-24)

| Benchmark | Problem | Fix | Effect (published) |
|---|---|---|---|
| MMLU-Redux | wrong question set / prompt | `evalkit_mmlu_redux_v1` (1.0 label-verified, exact MMLU prompt) | 77.19 → 73.01 (72.79) |
| GSM8K | numbers compared as strings ("$16.00" ≠ "16", 2.4 % of answers) | `evalkit_gsm8k_cot` with `canonical_numbers` | 85.29 → 87.72 (87.79) |
| MATH | math_verify cannot compare text answers | `evalkit_minerva_math` with `math_equiv` | 52.78 → 53.14 (54.10) |
| BBH | stop "Q" cuts words; 1,024 tokens too short | stop "Q:", 2,048 tokens | 71.6 / 71.4 (72.59), ~1.2 below, no pipeline cause left |
| EvalPlus | `mbpp_plus` = base asserts; HumanEval fence + prose; MBPP `[BEGIN]` | `humaneval`, `humaneval_plus`, `evalkit_mbpp_plus_base`, `evalkit_mbpp_plus` + fence/[BEGIN] stops | 59.21 → 64.93 (63.53) |

MMLU (5-shot) reproduces to 0.03 points with the exact prompt (72.99 published). Also in `qwen3_base_report`: CRUX-O (`evalkit_cruxeval_output_cot`), CRUX-I (no published value), SuperGPQA (`evalkit_supergpqa`, official 5-shot prompt and extraction). Not reproducible offline: GPQA (gated), MultiPL-E (other language runtimes), TheoremQA (not in lm-eval v0.4.13), MGSM/MMMLU/INCLUDE (multilingual). The first comparison (Qwen2.5-0.5B, `qwen25_base_report_1h`) had 7 consistent benchmarks; the 5 that differed had three causes — numpy blocked in the sandbox, 0-shot MBPP not cut at the model's end marker, a 50-document HellaSwag sample — while MMLU-Redux used a faulty prompt and was "consistent" by chance. The Qwen3.5 card run (`qwen35_card_sized`, ~13 h) found all 10 runnable benchmarks consistent *(per evalkit docs; the findings file was not re-checked)*.

#### Always report

Exact model name and revision, base or instruct, thinking mode, chat template on/off, shots, decoding (temperature, top_p, top_k, penalties, max tokens, seed), number of samples, evalkit and lm-eval versions. In the dashboard the same reproduction is one page: "Compare with mine" (Slide 26).

---

<!-- Part 4 -->

## Slide 27 — Part 4 — Global trends and state-of-the-art results

Part 4 divider. Agenda: 4.1 evolution and trends (slide 28), 4.2 latest models by benchmark (slides 29–36, incl. the 2026 frontier on 35–36), 4.3 latest benchmarks and our system (slides 37–40).

## Slide 28 — Evolution of LLM evaluation

### Timeline on the slide

| Period | Benchmarks / events | Note |
|---|---|---|
| 2018–19 | GLUE, SuperGLUE | classification / reading tasks for fine-tuned models; saturated quickly (SuperGLUE 2019 in `docs/papers/papers.json`) |
| 2020–21 | MMLU (2020), GSM8K, MATH, HumanEval, TruthfulQA (2021) | few-shot knowledge; math and code; behaviour (years from `papers.json`) |
| 2022 | BIG-bench / BBH, chain-of-thought (Wei et al.), HELM | BBH and CoT in `papers.json` (2022); HELM: holistic, multi-metric evaluation |
| 2023 | Open LLM Leaderboard, MT-Bench + Chatbot Arena, GPQA, IFEval, SWE-bench | judges and human preference; `papers.json`: MT-Bench, GPQA, IFEval (2023) |
| 2024 | MMLU-Pro, LiveCodeBench, Open LLM Leaderboard v2, SimpleQA, Arena-Hard | harder / fresher sets; `papers.json`: MMLU-Pro, LiveCodeBench, SimpleQA, MMLU-Redux (2024) |
| 2025+ | Humanity's Last Exam, SuperGPQA, HMMT / AIME by year (MathArena), agentic & tool use | `papers.json`: SuperGPQA, MathArena, IFBench (2025); HLE, SWE-bench Verified, tool use appear in the stored model cards |

Years marked with `papers.json` come from the paper metadata collected in `docs/papers/papers.json` (72 papers with arXiv id, year, venue, category and the suites that use them). Years for GLUE, BIG-bench, HELM, the Open LLM Leaderboard, Chatbot Arena, SWE-bench, Arena-Hard and HLE are general knowledge of the field and are not in our data. Trends (cards on the slide): **saturation** → harder sets; **contamination** → dated or fresh problems; **judges and preference** for open-ended quality; **reasoning, long context and agents** — long thinking budgets, 1M-token context (MRCR, CorpusQA on the DeepSeek-V4 card), SWE-bench and tool use.

## Slide 29 — Frontier snapshot from one source (DeepSeek-V4 model card)

### Data source and method for Part 4

All numbers in Slides 29–34 were copied from the published-score files that the dashboard imports (read-only): `eval_dashboard/references/*.yaml`, generated by `scripts/build-reference-tables.py` from the official model cards ("numbers parsed, never typed"). No number was typed from memory. Files used:

| File | Source (as recorded) | Models used |
|---|---|---|
| `deepseek_v4.yaml` | DeepSeek-V4 model card (huggingface.co/deepseek-ai/DeepSeek-V4-Pro), V4-Flash / V4-Pro in non-think, high and max modes plus DeepSeek's comparison with frontier models | DeepSeek-V4-Pro/Flash, Claude Opus 4.6 (max), GPT-5.4 (xhigh), Gemini 3.1 Pro (high), Kimi K2.6 (thinking), GLM-5.1 (thinking) |
| `deepseek_v32.yaml` | DeepSeek-V3.2-Exp model card (reasoning mode) | DeepSeek-V3.2-Exp, V3.1-Terminus |
| `deepseek_v31.yaml` | DeepSeek-V3.1 model card (thinking / non-thinking) | DeepSeek-V3.1, R1-0528 |
| `qwen3_2507.yaml` | Qwen3-2507 model cards (4B / 30B-A3B / 235B-A22B Instruct and Thinking) incl. the competitor columns as reported by Qwen | Qwen3-2507 models, o3, o4-mini, Gemini-2.5 Pro, Claude Opus 4, DeepSeek-R1-0528 |
| `gemma4.yaml` | Gemma 4 model card (huggingface.co/google/gemma-4-31B-it) | gemma-4-31B-it etc. |
| `gpt_oss.yaml` | gpt-oss-120b & gpt-oss-20b model card (arXiv 2508.10925), low/medium/high effort | gpt-oss-120b/20b (high) |
| `llama4_it.yaml` | Llama 4 model card (instruction-tuned) with settings | Llama-4-Maverick / Scout |

The DB-only sources (Open LLM Leaderboard v1/v2 archive, EvalPlus) were not used in Part 4 because they do not cover the latest models; they are used by the dashboard's Compare-with-mine page.

### Slide 29 — DeepSeek-V4 card snapshot (single source)

| Model (mode) | MMLU-Pro (EM) | GPQA Diamond | HLE | LiveCodeBench | SWE Verified | HMMT 2026 Feb | SimpleQA-Verified |
|---|---|---|---|---|---|---|---|
| Gemini 3.1 Pro (high) | 91.0 | 94.3 | 44.4 | 91.7 | 80.6 | 94.7 | 75.6 |
| Claude Opus 4.6 (max) | 89.1 | 91.3 | 40.0 | 88.8 | 80.8 | 96.2 | 46.2 |
| GPT-5.4 (xhigh) | 87.5 | 93.0 | 39.8 | — | — | 97.7 | 45.3 |
| DeepSeek-V4-Pro (max) | 87.5 | 90.1 | 37.7 | 93.5 | 80.6 | 95.2 | 57.9 |
| Kimi K2.6 (thinking) | 87.1 | 90.5 | 36.4 | 89.6 | 80.2 | 92.7 | 36.9 |
| DeepSeek-V4-Flash (max) | 86.2 | 88.1 | 34.8 | 91.6 | 79.0 | 94.8 | 34.1 |
| GLM-5.1 (thinking) | 86.0 | 86.2 | 34.7 | — | — | 89.4 | 38.1 |
| DeepSeek-V4-Pro (non-think) | 82.9 | 72.9 | 7.7 | 56.8 | 73.6 | 31.7 | 45.0 |

Benchmark labels in the file: "MMLU-Pro (EM)", "GPQA Diamond (Pass@1)", "HLE (Pass@1)", "LiveCodeBench (Pass@1)", "SWE Verified (Resolved)", "HMMT 2026 Feb (Pass@1)", "SimpleQA-Verified (Pass@1)". The LiveCodeBench window is not recorded in our file.

## Slide 30 — MMLU-Pro: knowledge and reasoning (10 options)

### Data (MMLU-Pro)

| Model | Score | Source (file) · setting |
|---|---|---|
| Gemini 3.1 Pro (high) | 91.0 | deepseek_v4.yaml |
| Claude Opus 4.6 (max) | 89.1 | deepseek_v4.yaml |
| GPT-5.4 (xhigh) | 87.5 | deepseek_v4.yaml |
| DeepSeek-V4-Pro (max) | 87.5 | deepseek_v4.yaml |
| Kimi K2.6 (thinking) | 87.1 | deepseek_v4.yaml |
| gemma-4-31B-it | 85.2 | gemma4.yaml ("MMLU Pro") |
| DeepSeek-V3.2-Exp | 85.0 | deepseek_v32.yaml |
| Qwen3-235B-A22B-Thinking-2507 | 84.4 | qwen3_2507.yaml |
| Llama-4-Maverick-17B-128E-Instruct | 80.5 | llama4_it.yaml · "0-shot, macro_avg/acc" |
| Qwen3-4B-Thinking-2507 | 74.0 | qwen3_2507.yaml |

Settings other than Llama 4's are not recorded in the files.

## Slide 31 — GPQA Diamond: graduate-level, Google-proof science

### Data (GPQA Diamond)

| Model | Score | Source (file) · setting |
|---|---|---|
| Gemini 3.1 Pro (high) | 94.3 | deepseek_v4.yaml |
| GPT-5.4 (xhigh) | 93.0 | deepseek_v4.yaml |
| Claude Opus 4.6 (max) | 91.3 | deepseek_v4.yaml |
| Kimi K2.6 (thinking) | 90.5 | deepseek_v4.yaml |
| DeepSeek-V4-Pro (max) | 90.1 | deepseek_v4.yaml |
| gemma-4-31B-it | 84.3 | gemma4.yaml |
| Qwen3-235B-A22B-Thinking-2507 | 81.1 | qwen3_2507.yaml — labelled "GPQA" (variant not stated) |
| gpt-oss-120b (high) | 80.1 | gpt_oss.yaml · no tools (with tools 80.9) |
| Llama-4-Maverick-17B-128E-Instruct | 69.8 | llama4_it.yaml · "0-shot, accuracy" |
| Qwen3-4B-Thinking-2507 | 65.8 | qwen3_2507.yaml — "GPQA" |

## Slide 32 — AIME 2025: competition mathematics

### Data (AIME 2025)

| Model | Score | Source (file) · setting |
|---|---|---|
| OpenAI o4-mini | 92.7 | qwen3_2507.yaml (as reported on the Qwen card) |
| gpt-oss-120b (high) | 92.5 | gpt_oss.yaml · no tools (with tools 97.9) |
| Qwen3-235B-A22B-Thinking-2507 | 92.3 | qwen3_2507.yaml |
| gpt-oss-20b (high) | 91.7 | gpt_oss.yaml · no tools (with tools 98.7) |
| DeepSeek-V3.2-Exp | 89.3 | deepseek_v32.yaml |
| OpenAI o3 | 88.9 | qwen3_2507.yaml |
| Gemini-2.5 Pro | 88.0 | qwen3_2507.yaml |
| DeepSeek-R1-0528 | 87.5 | qwen3_2507.yaml and deepseek_v31.yaml (same value) |
| Qwen3-4B-Thinking-2507 | 81.3 | qwen3_2507.yaml |
| Claude Opus 4 (thinking) | 75.5 | qwen3_2507.yaml |

Not charted: Gemma 4 reports "AIME 2026 no tools" (gemma-4-31B-it 89.2) — a different problem set. DeepSeek-V3.1 (thinking) 88.4 and V3.1-Terminus 88.4 are in the files but omitted for space.

## Slide 33 — LiveCodeBench: the problem window matters

### Data (LiveCodeBench)

| Model | Score | Source (file) · window |
|---|---|---|
| Qwen3-235B-A22B-Thinking-2507 | 74.1 | qwen3_2507.yaml · "LiveCodeBench v6 (25.02-25.05)" |
| Gemini-2.5 Pro | 72.5 | qwen3_2507.yaml · v6 25.02–25.05 |
| OpenAI o4-mini | 71.8 | qwen3_2507.yaml · v6 25.02–25.05 |
| DeepSeek-R1-0528 | 68.7 | qwen3_2507.yaml · v6 25.02–25.05 |
| Qwen3-30B-A3B-Thinking-2507 | 66.0 | qwen3_2507.yaml · v6 25.02–25.05 |
| Qwen3-4B-Thinking-2507 | 55.2 | qwen3_2507.yaml · v6 25.02–25.05 |
| DeepSeek-V4-Pro (max) | 93.5 | deepseek_v4.yaml · window not recorded |
| Gemini 3.1 Pro (high) | 91.7 | deepseek_v4.yaml · window not recorded |
| gemma-4-31B-it | 80.0 | gemma4.yaml · "LiveCodeBench v6" |
| Llama-4-Maverick-17B-128E-Instruct | 43.4 | llama4_it.yaml · "(10/01/2024-02/01/2025)", 0-shot pass@1 |

Only the first six rows (one window) are charted. Also in the files: DeepSeek-V3.1 (thinking) 74.8 on "LiveCodeBench (2408-2505)". evalkit's own LiveCodeBench task (`evalkit_q35_livecodebench_v6`) uses the same window as the Qwen card (2025-02-01 … 2025-05-01).

## Slide 34 — SWE-bench Verified and Humanity's Last Exam

### Data (SWE-bench Verified, HLE)

| Model | SWE-bench Verified | Source | HLE (no tools) | Source |
|---|---|---|---|---|
| Claude Opus 4.6 (max) | 80.8 | deepseek_v4.yaml | 40.0 | deepseek_v4.yaml |
| Gemini 3.1 Pro (high) | 80.6 | deepseek_v4.yaml | 44.4 | deepseek_v4.yaml |
| DeepSeek-V4-Pro (max) | 80.6 | deepseek_v4.yaml | 37.7 | deepseek_v4.yaml |
| Kimi K2.6 (thinking) | 80.2 | deepseek_v4.yaml | 36.4 | deepseek_v4.yaml |
| DeepSeek-V4-Flash (max) | 79.0 | deepseek_v4.yaml | 34.8 | deepseek_v4.yaml (not charted) |
| GPT-5.4 (xhigh) | — | — | 39.8 | deepseek_v4.yaml |
| DeepSeek-V3.2-Exp | 67.8 | deepseek_v32.yaml | 19.8 | deepseek_v32.yaml |
| DeepSeek-V3.1 (non-thinking) | 66.0 | deepseek_v31.yaml · "Agent mode" | — | — |
| gemma-4-31B-it | — | — | 19.5 | gemma4.yaml ("HLE no tools") |
| Qwen3-235B-A22B-Thinking-2507 | — | — | 18.2 | qwen3_2507.yaml ("HLE") |
| gpt-oss-120b (high) | 62.4 | gpt_oss.yaml | 14.9 | gpt_oss.yaml ("HLE (no tools)") |
| gpt-oss-20b (high) | 60.7 | gpt_oss.yaml | — (10.9, not charted) | gpt_oss.yaml |

With tools (DeepSeek-V4 card, "HLE w/ tools"): Kimi K2.6 54.0, Claude Opus 4.6 53.1, GPT-5.4 52.0, Gemini 3.1 Pro 51.6, GLM-5.1 50.4, DeepSeek-V4-Pro (max) 48.2. Agent scaffolds for SWE-bench differ between reports and are not recorded in the files.

---

## Slide 35 — The 2026 frontier: newest models, newest benchmarks

### Sources (official pages only, transcribed 2026-12-01)

| Table (dashboard source id) | Official page | Published |
|---|---|---|
| `anthropic_fable52` — Claude Fable 5.2 launch table | anthropic.com/claude-fable-and-mythos-5-2 | 2026-11-09 |
| `anthropic_opus55` — Claude Opus 5.5 launch table | anthropic.com/news/claude-opus-5-5 | 2026-09-22 |
| `openai_gpt6_astra` — GPT-6 Astra launch tables | openai.com/index/gpt-6-astra/ | 2026-09 (updates to 2026-11-17) |
| `google_gemini4_argon` — Gemini 4 Argon model card | deepmind.google/models/model-cards/gemini-4-argon/ | 2026-10-13 |
| `google_gemini4_hydrogen` — Gemini 4 Hydrogen model card | deepmind.google/models/model-cards/gemini-4-hydrogen/ | 2026-11-12 |

The tables are generated by `scripts/reference-sources/frontier_2026.py` into `references/*.yaml` and load into the dashboard on start
(Reference → Published scores). 262 scores; each table also holds the competitor columns as that vendor printed them.

### Matrix on the slide (from `docs/projects-lecture/build/frontier.json`, built by `sota.py`)

Values come from the model's own vendor's table where available; otherwise the table is named in parentheses.

| Model | Humanity's Last Exam (with tools) | Terminal-Bench 4.0 | Terminal-Bench-Science 0.1 | FrontierSWE v2 | DeepSWE v1.1 | AutomationBench | ARC-AGI-2 | GPQA Diamond |
|---|---|---|---|---|---|---|---|---|
| Claude Fable 5.2 | 74.2 | — | 74.6 | 69.9 | — | 51.4 | — | — |
| GPT-6 Astra | 57.2 | 57.9 | 64.6 | 65.5 (anthropic_fable52) | 74.1 | 41.4 | 95.0 | 96.0 |
| Gemini 4 Argon | — | 57.4 | 57.6 | 55.0 | 77.9 | 51.3 | — | — |
| Claude Opus 5.5 | 67.7 | 66.4 | 58.7 | 62.3 | 74.2 (google_gemini4_argon) | 42.5 | — | — |

### What was left out, and why

* Fable 5.2 page: the Terminal-Bench-Science 0.1 row has six values for five columns in the page text (a Mythos 5.2 value is interleaved), so only Fable 5.2's own 74.6 is used — OpenAI's GPT-6.2 page independently cites it ("74.6% at max reasoning in Claude Code"). The unlabeled Elo line under AA-Briefcase and the cybersecurity / protein rows (values labelled Mythos) are not used.
* Gemini 4 Hydrogen card: the Chartography row's grouping is ambiguous; not used. Vending-Bench 2 (dollars) not used.
* GPT-6.2 Astra and Sol (2026-11-17): results only in charts, no numbers in the page text — not included. The page states relative results only (e.g. Agents' Last Exam +5.2 points over GPT-6 Astra).
* Internal or alignment benchmarks of the OpenAI page (lower-is-better safety rates) are not used.

### Discrepancies between vendors (kept, never averaged)

* GPT-6 Astra, Terminal-Bench 4.0: 57.9 (OpenAI) vs 58.2 (Gemini 4 Argon card). Claude Fable 5.1: 55.8 (Anthropic, OpenAI) vs 57.9 (Argon card).
* GPT-6 Astra, Terminal-Bench-Science 0.1: 64.6 (OpenAI) vs 68.1 (Argon card); Claude Opus 5.5: 58.7 (Anthropic) vs 63.3 (Argon card).
* Claude Opus 5.5, AutomationBench: 40.0 on its own page (no fallback models, safeguard interventions counted as failures) vs 42.5 on the Fable 5.2 page and the Argon card — different variants; the slide pools only the 42.5 variant.
* Claude Fable 5.1, HLE with tools: 65.6 (Anthropic) vs 65.0 (OpenAI).
The dedup rule (own vendor's table first) picks the first value in each pair for the model concerned.

### Trend

The 2026 launch tables no longer report MMLU-Pro, AIME, LiveCodeBench or SWE-bench Verified; GPQA Diamond survives only in OpenAI's table. Benchmarks reported by at least two vendors: HLE with tools, Terminal-Bench 4.0, Terminal-Bench-Science 0.1, FrontierSWE v2, DeepSWE v1.1, AutomationBench, OSWorld 2.x (different subsets and scoring — not pooled), Chartography (with / without tools — not pooled).

---

## Slide 36 — The 2026 frontier in charts: HLE with tools, Terminal-Bench 4.0

* HLE with tools: pooled from `anthropic_fable52`, `anthropic_opus55`, `openai_gpt6_astra`, `deepseek_v4` ("HLE w/ tools (Pass@1)") and `gpt_oss` ("HLE (with tools)"); tool sets (search, Python) differ between vendors. Compare: best HLE without tools is 44.4 (Slide 34).
* Terminal-Bench 4.0: `anthropic_opus55` (Claude Code harness, 5 trials/task, SE ±2.6 pts for Opus 5.5, Opus 5.5 at xhigh, GPT-6 Astra at high effort), `openai_gpt6_astra`, `google_gemini4_argon`.
* Neither can be run by our system (Slides 39–40): HLE has no task and gated data; Terminal-Bench needs an agent environment.

---

## Slide 37 — The latest benchmarks (1/2): knowledge, math, code, facts

### What the slide lists

| Benchmark | Since | Measures | Scoring |
|---|---|---|---|
| Humanity's Last Exam (HLE) | 2025 | ~2,500 expert-written questions across many fields, some with images; designed not to saturate | accuracy; reported without and with tools (search, code) |
| SuperGPQA | 2025 | 26,529 graduate-level multiple-choice questions in 285 disciplines | accuracy |
| GPQA Diamond | 2023 | the 198 hardest "Google-proof" questions of GPQA | accuracy |
| MMLU-Pro · MMLU-Redux 2.0 | 2024 | 10-option successor with more reasoning · MMLU re-annotated to remove wrong answer keys | accuracy |
| AIME 2025 · HMMT Feb 2025 | 2025 | fresh competition math, 30 problems each | pass@1, usually averaged over samples (avg@n) |
| LiveCodeBench v6 | 2024– | contest problems collected by publication date (LeetCode, AtCoder, Codeforces) | pass@1 against hidden tests |
| SimpleQA · SimpleQA Verified | 2024 · 2025 | short fact questions; the Verified set is a cleaned 1,000-question subset | correct / incorrect / not attempted (LLM grader) |

### Notes

* Counts are taken from our own data where we have it: SuperGPQA 26,529 documents and AIME / HMMT 30 problems each are the `n_docs` of the dataset catalog (`runtime/catalog/datasets.json`); GPQA Diamond 198 from the benchmark definition.
* The trend line summarises 4.1: saturation → harder sets; label errors → cleaned sets; contamination → dated sets.

---

## Slide 38 — The latest benchmarks (2/2): agents, tools, context

| Benchmark | Since | Measures | Scoring |
|---|---|---|---|
| SWE-bench Verified · Pro | 2024 · 2025 | real GitHub issues solved inside an agent scaffold; the repository's tests decide | % resolved |
| Terminal-Bench | 2025 | multi-step tasks in a real shell | % tasks solved |
| BFCL v3 · τ²-bench | 2024 · 2025 | function calling over several turns · customer-service tool use with a simulated user acting on a shared environment | accuracy · pass^k |
| BrowseComp | 2025 | hard-to-find facts that require persistent browsing | accuracy |
| IFEval · IFBench | 2023 · 2025 | verifiable format constraints · 58 new constraint types not seen in training | prompt- / instruction-level accuracy |
| Arena-Hard v2 | 2025 | hard real-user prompts; a strong judge compares the answer with a baseline model's | win rate |
| LongBench v2 · RULER · MRCR | 2024–25 | long-document QA, synthetic retrieval, multi-round coreference at 128K–1M tokens | accuracy |
| MMMU · MMMU-Pro | 2023 · 2024 | college-level questions about images, charts and diagrams | accuracy |

The common feature of this group: an environment (repository, shell, simulated user, the web) or a judge is part of the benchmark — not only a question and an answer key. That is exactly where our system's support stops (Slides 39–40).

---

## Slide 39 — Can our system run them?

### How the status was determined (2026-12-01)

Each benchmark was checked against three sources: the dataset catalog (`runtime/catalog/datasets.json`, every task verified offline: `ok` / `partial` / `unavailable`), eval_project's task folders (`tasks/qwen35/`, `tasks/vision/`, `tasks/reference_reproduction/`, `tasks/code_sampling/`) and its suites (`configs/suites/*.yaml`).

| Status | Benchmark | Catalog task / suite |
|---|---|---|
| runs today | MMLU-Pro | `mmlu_pro`, `evalkit_q35_mmlu_pro` — suites hard_knowledge, qwen25_*, qwen35_card |
| runs today | MMLU-Redux 2.0 | `evalkit_mmlu_redux` (core), `evalkit_q35_mmlu_redux` |
| runs today | SuperGPQA | `evalkit_supergpqa` (qwen3_base_report), `evalkit_q35_supergpqa` (26,529 docs) |
| runs today | AIME 2024 / 2025 | `aime24`, `aime25` (math) |
| runs today | HMMT Feb / Nov 2025 | `evalkit_q35_hmmt_feb25`, `evalkit_q35_hmmt_nov25` (qwen35_card) |
| runs today | MATH-500 | `minerva_math500` (math) |
| runs today | LiveCodeBench v6 | `evalkit_q35_livecodebench_v6` — window 2025-02…05, 131 problems, executed in the sandbox |
| runs today | IFEval · IFBench | `ifeval` (core), `evalkit_q35_ifbench` (300 prompts) |
| runs today (local judge) | SimpleQA · MT-Bench | `simpleqa`, `mt_bench` — graded by a local judge model through evalkit's judges |
| runs today | LongBench v2 · RULER · BABILong | `evalkit_q35_longbench_v2`, `longbench2`, `ruler`, `babilong` (long_context) |
| runs today | BBH · MuSR · CRUXEval | `bbh_cot_fewshot`, `leaderboard_musr`, `evalkit_cruxeval_*` |
| task ready, data missing | GPQA Diamond / Main | `gpqa_*_zeroshot` — status `unavailable`: the Hugging Face dataset `Idavidrein/gpqa` is gated and not in `data/` |
| task ready, data missing | Vision card (20 tasks) | `tasks/vision/*.yaml` (MMMU, MMMU-Pro standard / vision, MathVista, MathVision, OCRBench, …) in suite `vision_card`; data comes from `scripts/download_vision_benchmarks.py` and is not in `data/hf/` |
| task ready, data missing | AIME 2026 · HMMT Feb 2026 | no data; a task follows the existing AIME / HMMT definitions |
| not supported | Humanity's Last Exam | no task; data gated (`cais/hle`); free-form answers need an LLM grader |
| not supported | Arena-Hard v2 | pairwise (answer vs. baseline) judging not implemented |
| not supported | MRCR | no task |
| not supported | SWE-bench, Terminal-Bench, Aider Polyglot | need per-task environments and an agent loop; evalkit's sandbox runs short programs against unit tests (`sandbox/local_executor.py`, `docker_sandbox.py`) |
| not supported | BFCL v3, τ²-bench | multi-turn tool calling with simulated environments / users |
| not supported | BrowseComp, HLE with search | need internet access — contradicts the offline design |

### Caveat on judge-graded benchmarks

SimpleQA and MT-Bench follow the official grading procedures, but the grader is a local model configured as a judge profile, not the frontier model the publishers use; `python main.py judge` validates a judge against human labels. Scores are therefore for internal comparison; published SimpleQA numbers are not directly comparable.

---

## Slide 40 — Closing the gaps: what it would take

| Gap | Benchmarks | What is needed | Effort |
|---|---|---|---|
| Data (gated or new) | GPQA, vision card, AIME 2026, HMMT Feb 2026 | request access (GPQA) / download on a connected machine, copy into `eval_project/data/`; re-run Datasets → Verify | low |
| New task + grader | HLE (text-only questions), MRCR | task YAML, answer extraction; LLM grader for HLE's free-form answers; HLE data also gated | medium |
| Pairwise judging | Arena-Hard v2 | pairwise prompt and win-rate aggregation on a local judge (evalkit `judges/`); not comparable with the official frontier judge | medium |
| Multi-turn tool use | BFCL v3, τ²-bench | tool-call loop over the chat endpoint; simulated environment state and user | high |
| Agent environments | SWE-bench, Terminal-Bench, Aider | a container image per task, agent scaffold, runs of many minutes per problem | high |
| Internet access | BrowseComp, HLE with search | a web-search tool; contradicts the offline design | out of scope |

Until then, the Reference section of the dashboard covers these benchmarks with published numbers, and Compare with mine ranks our runs on every benchmark we can run.

---

<!-- Closing -->

## Slide 41 — Key takeaways · Questions

### Takeaways (slide)

1. Evaluation drives decisions — precision, settings and evidence with every number. 2. Problems are silent — templates, extraction, sample size, aggregation. 3. Compare like with like — paired tests, Holm, matching published settings. 4. Our system — offline evalkit plus a live, significance-aware dashboard. 5. Read the setting first — reasoning mode, tools and problem windows dominate today's scores (Slides 29–34).

### Lessons learned (version 1) (detail)

1. **Every score is an estimate.** Attach SE and 95 % CI to every number (`stats.ci95`), use Wilson for small n, pair comparisons on identical documents (exact McNemar for 0/1), correct for many benchmarks (Holm), report Δ with its CI. ±98/√n points is the quick sanity check.
2. **Bugs are silent.** None of the bugs in this document crashed. Defences: per-document records with the prompt as sent, extraction diagnostics (`INVALID_EXTRACTIONS`, strict vs flexible gap, `answer_found`), truncation and unfinished-thinking counters, request-error counts, and the dashboard's Samples/Performance tabs.
3. **Reproduce before you trust.** The reproduction against the Qwen3 report found five pipeline problems (GSM8K string compare, MATH text answers, EvalPlus tests and stops, MMLU-Redux set and prompt, BBH stops) and the earlier Qwen2.5 run three more (numpy in the sandbox, MBPP end markers, sample size).
4. **Definitions are settings.** Shots, chat template, thinking mode, decoding, question-set version, extraction and aggregation are part of the benchmark. Record them in the manifest (evalkit does), refuse resumes when they change, and compare published numbers only when settings match.
5. **Design for the operating system you run on.** Windows produced the `os.replace` race, the math_verify timeout, the bootstrap memory blow-up (`DISABLE_MULTIPROC`), Job Objects instead of rlimits, the missing `signal.alarm`, UTF-8 console issues, path-registration quirks and `taskkill /T /F` for process trees.
6. **Refuse early, explain clearly.** Capability, decoding, data and server checks before the first request; errors with the fix in the message; dry-run validation in the dashboard; and when something does fail (evalkit stops at the first failed task), keep everything finished and make Resume cheap.

### Questions — prepared answers (detail)

Prepared answers:

- *Why not use lm-eval's group scores?* evalkit runs one leaf per call (resume, per-task storage, subsets) and recomputes groups with the size-weighted rule; limitation: always size-weighted.
- *Why McNemar rather than a t-test?* Paired binary outcomes; the exact binomial test is valid for small discordant counts; for non-binary scores the paired z-interval is used.
- *Why not Docker for the sandbox?* The Docker executor exists, but the dev machine's Docker engine was not responding and the owner chose the local executor (Job Object + guard + self-test); Docker is recommended for untrusted code.
- *Why a separate dashboard?* Multi-user access control, live progress, cross-run analysis (training progress, alerts), published-score comparison and AI analysis — evalkit's reports are per job or per command.
- *How do you handle contamination?* By benchmark choice and interpretation; no n-gram decontamination is run.
- *What is still missing?* Arena-style pairwise judging, tool/agent benchmarks (lm-eval 0.4.13 has none; BFCL and τ²-Bench are on the roadmap), avg@k for AIME, Docker image in the bundle, MongoDB storage backend for evalkit, a general rescore command, locking of job folders.

---

## Appendix A — Formulas

**A.1 Mean and standard error.** x̄ = (1/n) Σ xᵢ; SE = s/√n with s² = Σ(xᵢ − x̄)²/(n − 1). For a proportion: SE ≈ √(p̂(1 − p̂)/n).

**A.2 Normal 95 % interval.** x̄ ± z·SE with z = 1.959964 (≈ 1.96). Half-width at p̂ = 0.5 in points: 100 · 1.96 · √(0.25/n) ≈ 98/√n.

**A.3 Wilson score interval.** With z = 1.96:
centre = (p̂ + z²/(2n)) / (1 + z²/n);
half = z · √( p̂(1 − p̂)/n + z²/(4n²) ) / (1 + z²/n);
interval = centre ± half (always inside [0, 1]).

**A.4 Bootstrap standard error.** For b = 1…B: draw n documents with replacement, compute the metric θ*_b; SE_boot = SD(θ*_1 … θ*_B). lm-eval: B = `--bootstrap-iters` (default 1,000), chunks of min(1000, B), chunk i seeded `random.Random(i)`. Percentile CI (not used by evalkit): [θ*_(2.5 %), θ*_(97.5 %)].

**A.5 Weighted (micro) combination of disjoint subtasks.** wᵢ = nᵢ/N, N = Σ nᵢ; v = Σ wᵢ vᵢ; SE = √Σ wᵢ² SEᵢ².

**A.6 Plain (macro) mean.** v = (1/k) Σ vᵢ; if the vᵢ are independent, SE = √Σ SEᵢ² / k.

**A.7 Unpaired difference.** Δ = b − a; SE_Δ = √(SE_a² + SE_b²); z = Δ/SE_Δ; p = 2(1 − Φ(|z|)); CI = Δ ± 1.96 SE_Δ.

**A.8 Paired difference.** dᵢ = bᵢ − aᵢ; d̄ = (1/n) Σ dᵢ; SE = √( Σ(dᵢ − d̄)²/(n − 1) / n ); z, p, CI as in A.7.

**A.9 Exact McNemar test.** Discordant counts b (only A right) and c (only B right); n = b + c; under H₀ b ~ Binomial(n, ½); k = min(b, c);
p = min(1, 2 · Σ_{i=0}^{k} C(n, i) / 2ⁿ); n = 0 ⇒ p = 1.

**A.10 Holm step-down procedure.** Sort the m p-values p₍₁₎ ≤ … ≤ p₍ₘ₎. For r = 1…m: if p₍ᵣ₎ ≤ α/(m − r + 1) reject H₍ᵣ₎ and continue, else stop and retain H₍ᵣ₎…H₍ₘ₎. Controls the family-wise error rate at α; uniformly more powerful than Bonferroni (α/m).

**A.11 Unbiased pass@k.** For a problem with n samples of which c pass: pass@k = 1 − C(n − c, k)/C(n, k) (= 1 if n − c < k); benchmark pass@k = mean over problems. Numerically stable form: 1 − Π_{i=n−c+1}^{n} (1 − k/i).

**A.12 Log-likelihood accuracy.** acc = 1[argmax_j Σ log p(option_j) = gold]; acc_norm uses Σ log p(option_j)/len_chars(option_j); acc_bytes uses UTF-8 bytes.

**A.13 Perplexity and bits per byte.** word_perplexity = exp(−Σ ll / #words); byte_perplexity = exp(−Σ ll / #bytes); bits_per_byte = −Σ ll / (#bytes · ln 2).

**A.14 SimpleQA derived metrics.** accuracy_given_attempted = correct/(correct + incorrect); f_score = 2·c·a/(c + a) with c = correct rate and a = accuracy_given_attempted.

**A.15 Dashboard progress significance.** significant ⇔ |b − a| > 1.96 √(se_a² + se_b²) (or |b − a| ≥ 2 points without SEs).

**A.16 Fair rank.** rank = #{ m : score_m > ours_{src(m)} } + 1, where ours_{src(m)} is your score computed with the aggregation formula of m's source.

**A.17 Seeded subset.** indices = sorted(Random("{seed}:{task}").sample(range(n_total), k)), k = max(1, ⌈n_total·f⌉) for a fraction f or min(n_total, k) for a count.

## Appendix B — Glossary

| Term | Meaning |
|---|---|
| acc / acc_norm | multiple-choice accuracy by summed / length-normalised (per character) log-likelihood |
| avg@k | mean score over k sampled answers per problem (e.g. HMMT avg@4) |
| awaiting_sandbox | task status: code generated but not yet executed and scored |
| base / instruct model | pre-trained model continued as text vs post-trained chat model with a template |
| BPB | bits per byte, tokenizer-independent language-modelling metric |
| chat template | model-specific rendering of messages into a prompt (Jinja in the tokenizer config) |
| CoT | chain-of-thought: reasoning before the answer |
| completions / chat endpoint | OpenAI-compatible `/v1/completions` (token ids in, log-probs available) vs `/v1/chat/completions` (messages in, generation only) |
| contamination | test data present in training data |
| core benchmarks | dashboard: proportion benchmarks present in at least half of a model's evaluations |
| EXEC | evalkit request type: generated code is executed (pass@k) |
| filter / filter ensemble | lm-eval post-processing chain that extracts the answer (regex, take_first, …) |
| GEN / LL / PPL | evalkit request types: generate_until / log-likelihood multiple choice / rolling log-likelihood |
| headline metric | the one metric chosen per task by `PRIMARY_METRICS` × `PRIMARY_FILTERS` |
| Holm correction | step-down multiple-comparison procedure controlling the family-wise error rate |
| job / job folder | one evalkit run (model profile × suite) stored under `outputs/jobs/<id>/` |
| job.json | the job manifest; written atomically via `os.replace` |
| leaf task | an lm-eval task without subtasks; evalkit runs one per `simple_evaluate` call |
| lm-eval | EleutherAI lm-evaluation-harness, vendored v0.4.13 |
| macro / micro mean | plain mean over subtasks / mean weighted by subtask size |
| McNemar test | paired test for binary outcomes using only discordant pairs |
| model profile | evalkit YAML describing how to call a model |
| offline bundle | self-contained copy of code, data, wheels and docs for air-gapped machines |
| paired test | comparison on identical documents using per-document differences |
| partial run | dashboard: evaluation covering less than half of the core benchmarks; evalkit: subset run |
| pass@k | probability that at least one of k samples passes the tests |
| progress event | `EVALKIT_PROGRESS {json}` log line emitted by evalkit for watching programs |
| reference / published score | a number from a model card, report or leaderboard imported into the dashboard |
| resume | continue a job: finished tasks skipped, cached requests reused |
| sandbox | isolated executor for model-generated code (local Job Object/rlimits + guard, or Docker) |
| SE / CI | standard error / confidence interval (95 % unless stated) |
| suite / suite entry | evalkit YAML list of benchmarks / one benchmark with its protocol settings |
| synthetic manifest | dashboard-side substitute for job.json built from progress events |
| thinking mode | model reasons in `<think>…</think>` before answering; only the text after `</think>` is scored |
| Wilson interval | score interval for a proportion that stays inside [0, 1] |

## Appendix C — Issue index (every development issue and where it is covered)

| # | Issue | Project | Section (v2 numbering) |
|---|---|---|---|
| 1 | math_verify timeout fails on Windows → MATH all wrong | evalkit | Slide 3, 16 |
| 2 | GSM8K string comparison ("$16.00" ≠ "16") | evalkit | Slide 3, 10, 16, 26 |
| 3 | vLLM greedy outputs batch-dependent (6–40 %) | evalkit | Slide 3, 4 |
| 4 | small samples (HellaSwag 50 docs, +13.9) | evalkit | Slide 3, 13 |
| 5 | acc vs acc_norm (per character, ties to first option) | lm-eval | Slide 9 |
| 6 | LL impossible on chat endpoint / thinking mode | evalkit, dashboard | Slide 6 |
| 7 | identical samples with fixed seed → per-repeat seeds | evalkit | Slide 11 |
| 8 | sampled requests never cached on resume | evalkit | Slide 11, 20 |
| 9 | perplexity ignores templates/few-shot; no SE | lm-eval | Slide 9, 13 |
| 10 | Arena-style pairwise judging not implemented | evalkit | Slide 12, 35 |
| 11 | MMLU prompt version (~1 pt vs LB v1) | dashboard refs | Slide 15, 5 |
| 12 | `--limit` applies per leaf (MMLU 57×) | evalkit | Slide 15, 7 |
| 13 | MMLU-Pro regex vs thinking JSON answers | evalkit | Slide 15 |
| 14 | MMLU-Redux question set, prompt v1→v2, CSV export near chance, column type clash | evalkit | Slide 15 |
| 15 | GPQA gated | evalkit | Slide 15 |
| 16 | BBH stop "Q", 1,024 tokens, regex drops last character | evalkit, lm-eval | Slide 15 |
| 17 | MuSR split name; WinoGrande multiple-input | evalkit | Slide 15 |
| 18 | flexible-extract takes last number | lm-eval | Slide 16 |
| 19 | math_equiv for text answers; headline stays exact_match | evalkit | Slide 16 |
| 20 | AIME noise / no avg@k | evalkit | Slide 16 |
| 21 | 5 stop strings > vLLM limit 4 | evalkit | Slide 17 |
| 22 | code_eval loaded at import (harness edit) | evalkit | Slide 17 |
| 23 | lm-eval mbpp_plus runs base asserts only | evalkit | Slide 17, 26 |
| 24 | 0-shot MBPP end markers, fences, `[BEGIN]` NameError | evalkit | Slide 17 |
| 25 | numpy blocked by sandbox guard | evalkit | Slide 17 |
| 26 | LiveCodeBench pickles, unittest.mock, signal.alarm, 120 s limit, chat_code | evalkit | Slide 17 |
| 27 | IFEval instruction-level no SE; NLTK offline | evalkit | Slide 17 |
| 28 | RULER QA downloads (harness edit), tokenizer, separate TaskManager | evalkit | Slide 17 |
| 29 | LongBench process_docs 207 s → memo; temperature 1 with do_sample false | evalkit | Slide 17 |
| 30 | MT-Bench / SimpleQA protocols, judge parse failures, validation | evalkit | Slide 17, 5 |
| 31 | realtoxicityprompts online API | evalkit | Slide 17 |
| 32 | bootstrap multiprocessing exhausts memory on Windows | evalkit | Slide 13 |
| 33 | metrics without SE untestable | both | Slide 13 |
| 34 | Wilson heuristic in Breakdown | dashboard | Slide 13, 24 |
| 35 | paired vs unpaired selection, McNemar + normal CI mismatch | both | Slide 14 |
| 36 | manifest reports 3 local changes for 2 edits | evalkit | Slide 14 |
| 37 | group scores always size-weighted | evalkit | Slide 5 |
| 38 | published aggregation formulas (LB v1/v2, EvalPlus, cards) | dashboard | Slide 5 |
| 39 | mapping only when settings match | dashboard | Slide 5, 26 |
| 40 | chat template args not forwarded; thinking default on; template guards | evalkit | Slide 4 |
| 41 | fewshot_as_multiturn fixed; delimiter change | lm-eval | Slide 4 |
| 42 | few-shot order dependence; fewshot_indices ignored; fallback split | lm-eval | Slide 4 |
| 43 | extraction forms, U+0008, HMMT nested list | evalkit | Slide 4 |
| 44 | no general rescore command | evalkit | Slide 4 |
| 45 | HF generation_config and 256-token limit | evalkit | Slide 4 |
| 46 | stops inside reasoning; unfinished thinking; null content | evalkit | Slide 4 |
| 47 | headline chosen by key order | both | Slide 4 |
| 48 | cache semantics (post-processed answers) | evalkit | Slide 4 |
| 49 | silent left truncation; chat 400s; _count_truncated over-counts | evalkit | Slide 4 |
| 50 | retries on every exception incl. HTTP 400 | lm-eval | Slide 4 |
| 51 | tokenizer mismatch undetected | evalkit | Slide 4 |
| 52 | lm-eval quirks (broken YAML, shadowing, shallow include, Windows paths, filter re-register) | lm-eval | Slide 4 |
| 53 | offline loading (patching, inference, SPLIT_RENAMES, OVERRIDES, no cache) | evalkit | Slide 4 |
| 54 | check-data only checks files → verify_datasets builds tasks (1,260 / 13,296) | both | Slide 4 |
| 55 | differing task counts across docs | evalkit | Slide 4 |
| 56 | offline bundle and wheelhouse | evalkit | Slide 4 |
| 57 | sandbox design, self-test, remaining risk, no Docker | evalkit | Slide 5 |
| 58 | judge bias; ChatClient differences | evalkit | Slide 5 |
| 59 | cost; async path needs num_concurrent > 1; asyncio condition per loop | evalkit | Slide 5 |
| 60 | requests.jsonl limits | evalkit | Slide 5 |
| 61 | pinned git hash monkeypatch; private-API touch points | evalkit | Slide 20 |
| 62 | error hierarchy; wrong CLI hints (`tasks --search`, `list`) | evalkit | Slide 20 |
| 63 | YAML validation gaps (types, retry TypeError, chat + no template, chat_extra_body) | evalkit | Slide 20 |
| 64 | variable expansion only in profiles; tokenizer resolution | evalkit | Slide 20 |
| 65 | hf backend safety rules; hard-coded "vllm" places | evalkit | Slide 20 |
| 66 | generation-parameter layers; protocol vs tuning | evalkit | Slide 20 |
| 67 | content-addressed YAML; no max_length cross-check | dashboard | Slide 23, 21 |
| 68 | job-id collisions; dead jobs still "running"; no locking | evalkit | Slide 20 |
| 69 | layout migration; thinking_unfinished type change | evalkit | Slide 20 |
| 70 | subset indices after process_docs | evalkit | Slide 7 |
| 71 | resume refusal rules | evalkit | Slide 20 |
| 72 | reproduction methodology and results | evalkit | Slide 26 |
| 73 | python -u / -B; writes into eval_project avoided | dashboard | Slide 21 |
| 74 | evalkit stops at first failed task | both | Slide 21 |
| 75 | job.json os.replace PermissionError race; residual readers | dashboard | Slide 21 (closed by liveJobs.js) |
| 76 | tqdm carriage returns; log batching | dashboard | Slide 21 |
| 77 | large imports; import chain | dashboard | Slide 21 |
| 78 | job.json has no task times | dashboard | Slide 21 |
| 79 | recover after server restart; follow/orphans | dashboard | Slide 21 |
| 80 | leaderboard mixing suites/partial runs | dashboard | Slide 24 |
| 81 | model-progress ordering, partial runs, core benchmarks | dashboard | Slide 25 |
| 82 | checkpoint alert limitations | dashboard | Slide 25 |
| 83 | LLM keys, `.env` loaded once, truncation, privacy | dashboard | Slide 25 |
| 84 | Insights outlive evaluations | dashboard | Slide 25 |
| 85 | progressOverview performance | dashboard | Slide 25 |
| 86 | multi-part reference SE assumes independence; first-match parts | dashboard | Slide 26 |
| 87 | first account becomes admin; test-DB rule | dashboard | Slide 21 |
| 88 | 404 vs 403 for hidden items | dashboard | Slide 21 |
| 89 | findings must use `msg()`; untranslated by design | dashboard | Slide 21 |
| 90 | no horizontal scroll | dashboard | Slide 21 |
| 91 | suite writes bypassing inventory middleware | dashboard | Slide 21 |
| 92 | Windows `node --test` folder argument | dashboard | Slide 21 |
| 93 | vision tasks tested only on fake data; match_proxy vs LLM-judged originals | evalkit | Slide 17 |
| 94 | tools/agents unsupported | evalkit | Slides 39–40 |
| 95 | analysis LLM defaults changed to vLLM (Qwen3-32B); training report; model dossiers | dashboard | Slide 21, 25 |
| 96 | published-score settings differ across cards (thinking vs non-thinking, tools, LiveCodeBench windows, avg@k) | references | Slide 29–34 |
| 97 | single-source vs mixed-source comparisons of frontier models | references | Slide 29 |

## Appendix D — What could not be verified

- Measured values from stored jobs are taken from the documentation (*doc only*): the 6–40 % greedy variation, 207 s → 1.8 s LongBench memo, 7.5 s index build, MMLU-Pro 0.786 / answer_found 0.966, 32/1,000 and 27 unfinished thinking answers, the ARC log-likelihoods, the Qwen3.5 card findings file, the throughput 5,255 tok/s.
- lm-eval internals quoted from evalkit's guides (regexes inside lm-eval YAMLs, sampler behaviour, line numbers) were not re-read in the vendored source, except where marked (retry policy, `hash_args`, `fewshot_as_multiturn`, `DISABLE_MULTIPROC`, the `# evalkit` markers, `pass_at_k`, `MAX_SERVER_STOP`).
- Documentation inconsistencies noted, not resolved: runnable task counts (≈1,189 / 1,256 / 1,089 / 1,260 at different dates and methods); MMLU-Redux 1.0 verified size (2,686 vs 2,722); thinking-profile `max_length` (131,072 vs 262,144); smoke suite "four tasks" vs three listed; whether lm-eval re-imports `utils.py` on every build (the source caches by mtime); `SPLIT_RENAMES` and `GENERATION_SETTINGS` have more entries in the source than in the docs.
- The dashboard's statistics were checked in `server/src/services/stats.js` (`ci95`, `choosePrimary`, `combine`, `unpairedDifference`, `mcnemarExact`, `pairedDifference`, `holmAdjust`, `wilson`); evalkit's in `src/evalkit/stats.py` (`ci95`, `wilson_interval`, `paired_difference`, `mcnemar`), `reports/compare.py holm_adjust`, `sandbox/scoring.py pass_at_k`; the 1,260 / 92 / 11,944 counts in `runtime/catalog/verified.json`.
- Part 4 numbers were copied from `eval_dashboard/references/*.yaml` (deepseek_v4, deepseek_v32, deepseek_v31, qwen3_2507, gemma4, gpt_oss, llama4_it). They were not re-checked against the original model cards online; settings that the files do not record (e.g. the LiveCodeBench window of the DeepSeek-V4 card, the GPQA variant on the Qwen3-2507 cards, SWE-bench agent scaffolds) are marked "not recorded / not stated". The DeepSeek-V3.1 / V3.2 "SimpleQA" rows (93.4–97.1) look inconsistent with other SimpleQA numbers and were not used.
- The comparison with other frameworks (Slide 22) is a general assessment from public descriptions, not a feature audit.
- Worked examples in Part 2 (gas question, GSM8K outputs, F1, pass@k, Elo, SimpleQA, McNemar 2×2, Holm) are illustrative numbers chosen for the lecture; all derived values were recomputed.
