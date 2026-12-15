# Lecture script (v2) — eval_project and eval_dashboard

Spoken commentary for the lecture deck `eval-projects-lecture-v2.pptx`: 56 slides, planned length **66:33** (about 7,650 words of commentary, ≈ 150 words per minute). The text below is identical to the speaker notes in the deck. For every slide: number and title, planned time and start time, what to say, and the transition to the next slide. State-of-the-art numbers come from `build/sota.json` (published model cards, technical reports and the EvalPlus leaderboard, as collected in eval_dashboard).

## Timing overview

| Part | Slides | Time |
|---|---|---|
| Introduction | 1–1 | 0:45 |
| Part 1 | 2–4 | 4:00 |
| Part 2 | 5–9 | 7:15 |
| Part 3 | 10–14 | 8:15 |
| Part 4 | 15–19 | 6:45 |
| Part 5 | 20–25 | 7:45 |
| Part 6 | 26–55 | 30:33 |
| Wrap-up | 56–56 | 1:15 |
| **Total** | 1–56 | **66:33** |

Delivery tips: lead with the slide title — it is the message — then the details. Parts 1–5 take about 30 minutes; Part 6 has one slide per benchmark (about one minute each) and can be shortened by skipping benchmarks — the overview slides 27–29 carry the main message (29: the 2026 frontier); slides 52–55 (latest benchmarks, what our system can run) should not be skipped. Always read the setting and source line on the state-of-the-art slides aloud.

---

## Slide 1 — eval_project and eval_dashboard

*Introduction · planned 0:45 · starts at 0:00*

**Say:**

Good afternoon. This lecture is about our two evaluation projects: eval_project, the Python toolkit we call evalkit, and eval_dashboard, the web platform built on top of it.

It has six parts. First, why the projects exist and what they cover. Second, how they are structured and what each component does. Third, the benchmarks and the metrics you can use with them. Fourth, the execution workflow — what happens from the moment you start an evaluation until the result is in the database. Fifth, the methods for analyzing results: confidence intervals, paired comparisons, checkpoint tracking and comparisons with published models. And sixth, the state of the art: what the best published models score today on fifteen benchmarks, with a table and a chart for each.

**Transition →** Let's start with the purpose: why do we need an evaluation system at all?

---

## Slide 2 — Evaluation is an input to decisions

*Part 1 · planned 1:30 · starts at 0:45*

**Say:**

The purpose of both projects is simple to state: produce evaluation numbers that are good enough to base decisions on.

There are five such decisions. Which checkpoint of a training run do we keep. Did a change in data or hyper-parameters make something worse — and we want to see that after one checkpoint, not at release. Is model B really better than model A, or is the difference noise. Does a model meet the bar before we release it. And does a number in somebody's technical report hold up on our hardware with our settings.

The right side shows why this needs a dedicated system. These are four real bugs we found while building it. None of them crashed; they silently produced wrong numbers. MATH scored zero on Windows because a library's timeout failed silently. GSM8K compared "$16.00" with "16" as strings and marked 32 correct answers wrong. vLLM's greedy outputs differed between two identical runs. And a 50-question sample moved HellaSwag by almost fourteen points. Every part of the design you'll see today exists to prevent errors like these.

**Transition →** So what exactly do the two projects cover — and what do they not cover?

## Slide 3 — Scope: what the two projects cover

*Part 1 · planned 1:30 · starts at 2:15*

**Say:**

What is in scope. Language models of every kind — pre-trained base models, instruct models, and thinking models with a reasoning phase — plus a vision-language card suite. Three ways to reach a model: a vLLM server through the OpenAI-compatible API, which is the normal case; Hugging Face transformers in-process; and a mock server for tests.

The benchmarks span thirteen capability areas, which we'll go through in part three. Everything runs offline — datasets, tokenizers and Python packages are inside the projects. The dashboard adds multi-user access, live runs, a database of every result, analysis, and published scores of about seven hundred other models.

Out of scope, deliberately: training and serving models — we evaluate, we don't train, and vLLM serves. Human evaluation and arena-style pairwise voting. And agentic benchmarks with tools — SWE-bench, function calling, web browsing. We show published numbers for those in part six, but we don't run them ourselves.

**Transition →** A few numbers to give a sense of size.

## Slide 4 — The projects by the numbers

*Part 1 · planned 1:00 · starts at 3:45*

**Say:**

Some numbers for orientation.

eval_project ships twenty-six test suites, from smoke — a one-minute plumbing test — to all, which runs every benchmark that needs no judge. The dataset catalog lists about fourteen hundred runnable tasks, of which seventy-eight are used by the suites. There are four request types, which decide how the model is called; we'll come back to them.

On the dashboard side: thirteen model profiles come with eval_project, published scores come from thirty-eight model-card and technical-report tables — including the 2026 launch tables of Anthropic, OpenAI and Google DeepMind — plus two public leaderboards, covering about seven hundred models, and the documentation includes seventy-two benchmark papers. And the last tile is a design goal we met: zero internet needed at run time.

**Transition →** That's the purpose and scope. Part two: how is it built?

---

## Slide 5 — Six layers, two projects

*Part 2 · planned 1:30 · starts at 4:45*

**Say:**

Here is the logical structure as six layers, top to bottom.

The presentation layer is the browser: a React application with Ant Design and ECharts, in English or Japanese. Below it, the API layer — Node 22 with Express for REST and Socket.IO for live events. The service layer holds the logic: the runner that starts and queues evaluations, the importer, analysis and statistics, published references, and the analysis LLM.

Persistence has two parts: MongoDB for everything users create and every result, and the runtime folder for files — job folders, logs, generated YAML, the dataset catalog.

The execution layer is where eval_project begins. The dashboard starts small Python bridge scripts, which import evalkit; evalkit drives lm-evaluation-harness. And at the bottom, the model layer — vLLM servers, Hugging Face in-process, or the mock — which evalkit calls over HTTP.

The colour shows the split: teal is eval_dashboard, orange is eval_project, grey is external. The dividing line is clear: everything above the execution layer is the dashboard, everything that computes a score is eval_project.

**Transition →** Let's open the orange part first: the components of eval_project.

## Slide 6 — eval_project (evalkit): components

*Part 2 · planned 1:45 · starts at 6:15*

**Say:**

eval_project's Python package, evalkit, has a dozen components. I'll go through them in the order a run uses them.

The cli module is the entry point: run, jobs, report, check-data and so on. config reads the YAML of model profiles and suites. The runner plans a job — which tasks, which subset of documents — executes it, records progress events and writes results; it can resume an interrupted job.

The offline loader and the lm-eval bridge make every dataset load from local files, never from the internet. backends talk to the model: vLLM with a replica pool that spreads requests over several servers, Hugging Face in-process, and a dummy. generation and thinking handle decoding settings and thinking mode.

For scoring, the sandbox executes generated code — locally with resource limits, or in Docker — and judges run a local language model as a grader for MT-Bench and SimpleQA. stats computes intervals and paired differences; reports produces run, comparison, error-analysis and history reports; catalog builds the benchmark catalog; and bundle packages everything for an offline machine.

On the right, the folders around the package: configs, tasks, data, wheels, the vendored harness, and outputs.

**Transition →** Now the teal part: eval_dashboard.

## Slide 7 — eval_dashboard: components

*Part 2 · planned 1:30 · starts at 8:00*

**Say:**

eval_dashboard has three tiers.

The client has eighteen pages in four menu groups — Configure, Evaluate, Analyze and Reference — plus Settings and System. Each page is one screen of the workflow; you'll see several of them later.

The server has a route file per resource — models, datasets, suites, evaluations, analysis, references and auth — and the services behind them. The runner and liveJobs start and queue runs and protect files of running jobs; the importer reads finished job folders into the database; analysis and stats do the comparisons; progress turns evalkit's events into live updates and findings; references and dossiers hold the published scores; llm and trainingReport talk to the analysis language model.

And the Python bridges in server/python are the only place where the dashboard touches Python: run_evalkit starts a run, verify_datasets and export_catalog build the dataset catalog, inspect_dataset looks at one task. All of them run with Hugging Face forced offline.

**Transition →** Where does all of that live in the database?

## Slide 8 — Data model: from evaluation to sample

*Part 2 · planned 1:15 · starts at 9:30*

**Say:**

The database has eleven collections. The heart of it is a chain of four.

An Evaluation is one run: which model profile, which suite, the options, the status, the checkpoint and step. Each evaluation has TaskResults — one per lm-eval task, including every subtask, with all metrics and their standard errors. EntryResults aggregate those to the level of a suite entry — for MMLU, fifty-seven subjects become one MMLU entry with one headline score; this is what tables and charts show. And Samples hold every individual question with prompt, output, extracted answer and score — the basis for error analysis and for paired tests.

Around the chain: ModelProfile and Suite, which an evaluation refers to; Dataset, the catalog; Insight, which stores findings and training reports; and User, Session and Settings.

Published reference scores reuse the same structure: a model card becomes a suite, each published model an evaluation, each benchmark an entry result. That's why every analysis page works for our own and for published models alike.

**Transition →** A few design principles tie all this together.

## Slide 9 — Design principles

*Part 2 · planned 1:15 · starts at 10:45*

**Say:**

Six principles explain most design decisions.

One: eval_project is read-only for the dashboard. It reads configs, tasks and data, and writes its own job folders elsewhere — so both projects can be updated independently.

Two: offline by default. Every Python process runs with Hugging Face's offline switches; datasets and tokenizers come from local files.

Three: reproducible. A job folder records the model, the suite, every setting and every library version; requests are cached, so a job can be resumed exactly.

Four: statistically honest. Every score carries a 95 % interval; differences use paired tests where possible, with a correction when many benchmarks are compared at once.

Five: fair comparisons. Compare on the same documents; a broken result can be excluded — not deleted — from comparisons; published numbers always show their setting.

Six: safe operation. The dashboard never reads files of a running job; generated code runs in a sandbox; and backups are verified with checksums.

**Transition →** That's the structure. Part three: what can you measure with it?

---

## Slide 10 — Four request types decide how a model is asked

*Part 3 · planned 1:15 · starts at 12:00*

**Say:**

Every benchmark task has a request type, and it decides how the model is called and how the answer is scored.

LL, log-likelihood: the model is not asked to write anything. For each answer option we ask the server for the log-probability of that option after the question, and the option with the highest probability is the model's answer. That's how MMLU, ARC and HellaSwag work, and it needs the completions endpoint with log-probabilities.

GEN, generation: the model writes an answer; a filter extracts the final answer — a number, a letter, a boxed expression — and compares it with the reference. GSM8K, MATH, AIME, IFEval.

PPL, perplexity: we score how probable a whole text is — WikiText, LAMBADA.

EXEC: the model writes code, which is executed against unit tests in a sandbox — HumanEval, MBPP, LiveCodeBench.

The chart shows the catalog: most tasks are generation or log-likelihood; code execution is few tasks but expensive ones.

**Transition →** Which benchmarks are available, by capability?

## Slide 11 — Benchmark map: 13 capability areas

*Part 3 · planned 2:00 · starts at 13:15*

**Say:**

This is the map of benchmarks you can run, grouped by capability, with the suite that contains them.

Knowledge: MMLU and its successors MMLU-Redux and MMLU-Pro, GPQA, SuperGPQA, and closed-book question answering with TriviaQA, Natural Questions and SimpleQA. Commonsense: HellaSwag, PIQA, WinoGrande, ARC. Reading comprehension: RACE, BoolQ, DROP. Truthfulness: TruthfulQA.

Math, from grade school to competitions: GSM8K, ASDiv, MathQA, MATH and its 500-problem subset, AIME 2024 and 2025, and HMMT. Code: HumanEval and MBPP, their stricter Plus versions, LiveCodeBench and CRUXEval. Multi-step reasoning: BIG-Bench Hard, MuSR, LogiQA 2.

Instruction following: IFEval and IFBench. Long context: RULER, LongBench, LongBench v2, BABILong. Safety and bias: BBQ, CrowS-Pairs, Discrim-Eval, ETHICS, ToxiGen, WinoGender. Structured output: JSONSchemaBench. Chat quality: MT-Bench, graded by a judge model. Language modelling: WikiText, LAMBADA. And the Qwen3.5 vision card with twenty-one image tasks.

Plus suites that reproduce the settings of the Qwen2.5, Qwen3 and Qwen3.5 reports, so our numbers can be compared with theirs.

**Transition →** Each of these needs a metric. Let's look at the metrics, starting with correctness.

## Slide 12 — Metrics I: is the answer correct?

*Part 3 · planned 1:45 · starts at 15:15*

**Say:**

Most benchmarks reduce to "is this answer correct", but there are several ways to decide that.

For log-likelihood tasks, acc picks the option with the highest log-probability. acc_norm divides by the option's length in bytes first — otherwise long options are penalised just for being long. HellaSwag and ARC report acc_norm.

For generation, exact_match compares the extracted answer with the reference. The filter that extracts the answer matters as much as the model: a regular expression for the last number, the boxed expression, the answer letter. Much of our engineering effort went into these filters — the GSM8K "$16.00" bug was exactly a filter problem.

For math, symbolic equivalence: math_verify parses both answers and checks they are mathematically equal, so one half and 0.5 match. DROP uses token-level F1, which gives partial credit for overlapping words.

And IFEval checks verifiable instructions — "use exactly three bullet points" — at two levels: prompt-level, all instructions in a prompt satisfied; and instruction-level, the fraction of instructions satisfied; each in a strict and a loose variant. When you compare IFEval numbers, check which of the four is meant.

**Transition →** Code, perplexity and judges need different metrics.

## Slide 13 — Metrics II: code, perplexity, judges

*Part 3 · planned 1:45 · starts at 17:00*

**Say:**

Three more families.

For code, pass@k: the probability that at least one of k attempts passes all unit tests. If we draw only k samples, the estimate is very noisy, so we draw n samples — sixty-four in the code_sampled suite — count the c that pass, and use the unbiased estimator: one minus the binomial of n minus c choose k, over n choose k. pass@1 with greedy decoding is the common headline; pass@k with sampling shows the model's potential.

For thinking models we often report avg@n — the average accuracy over n samples per problem — which reduces the variance on tiny benchmarks like AIME with thirty problems.

Perplexity measures how surprised the model is by a text: the exponential of the average negative log-likelihood per word. Because tokenizers differ, bits per byte is the fairer comparison between models.

And judges: MT-Bench is graded one to ten by a local judge model; SimpleQA answers are graded correct, incorrect or not attempted, so a model that declines to guess is not punished like one that guesses wrong. Bias benchmarks like BBQ report bias scores rather than accuracy — closer to zero is better.

**Transition →** Every one of these numbers comes with uncertainty. How large is it?

## Slide 14 — Every score has an error bar — and it can be large

*Part 3 · planned 1:30 · starts at 18:45*

**Say:**

This is one of the most important slides for interpreting any result, ours or published.

A benchmark score is an estimate from a finite set of questions. Its 95 % interval is the score plus or minus 1.96 standard errors. For an accuracy p over n questions, the standard error is the square root of p times one minus p over n — largest at p equal one half.

The chart shows the worst-case half-width for common benchmarks. MMLU, with fourteen thousand questions: under one point. GSM8K: about two and a half. IFEval and MATH-500: about four. HumanEval and GPQA Diamond, with under two hundred problems: about seven to eight points. And AIME, thirty problems: plus or minus eighteen points. Two models four points apart on AIME are statistically indistinguishable.

evalkit reports the standard error for every metric — analytic for means, bootstrap for other metrics — and switches to the Wilson interval when a score is zero or a hundred percent, where the normal interval collapses. Keep this chart in mind during part six.

**Transition →** That's what we can measure. Part four: how does a run actually execute?

---

## Slide 15 — From click to result: eight steps

*Part 4 · planned 2:00 · starts at 20:15*

**Say:**

Here is the full execution path, from pressing Create and start to the result in the database.

One: you create an evaluation — a model profile, a suite, options such as a document limit or a checkpoint label. Two: the dashboard writes evalkit's model and suite YAML into its runtime folder, exactly as evalkit expects them. Three: the run enters the queue; by default one runs at a time and the others wait as Pending.

Four: when a slot is free, the runner starts the Python bridge, which starts evalkit's run command as a separate process, with Hugging Face forced offline. Five: evalkit plans the job — resolves every task, loads the datasets from local files, applies the document subset.

Six: it sends the requests to the model server — spread over replicas, with a concurrency limit, and every response cached in the job folder. Seven: it scores — filters extract answers, metrics are computed, generated code goes through the sandbox, judge tasks go to the judge model.

Eight: results and samples are written to the job folder; evalkit emits progress events all along, which the dashboard forwards live to the browser; and when the job is done, the importer reads the folder into MongoDB and the evaluation becomes Completed.

**Transition →** Let's look inside the job folder that step eight produces.

## Slide 16 — Inside an evalkit job folder

*Part 4 · planned 1:15 · starts at 22:15*

**Say:**

Every run produces one folder, named after the start time, the model and the suite. It is the single source of truth — the database is an import of it.

job.json holds the job's identity and status, the model profile and suite as they were at the time, the subset, all settings, the versions of evalkit, lm-eval and the libraries, and the list of tasks with their state.

Under tasks, one folder per task: result.json with every metric and its standard error, samples.jsonl with every question, the model's output and the score, and subset.json with the exact documents used when a limit was set.

The work folder holds the request log and a request cache. The cache is what makes resume cheap: if a run stops halfway, running the same job again reuses every response already received and only sends the missing requests. The sandbox folder holds the code-execution workspace.

Because everything is in the folder, any job can be re-imported, moved to another machine, or analysed with evalkit's report command without the dashboard.

**Transition →** While the job runs, what does the dashboard show?

## Slide 17 — Live progress, queue and states

*Part 4 · planned 1:15 · starts at 23:30*

**Say:**

An evaluation has four states.

Pending: created but not started — or started while all run slots were busy; then it is queued and starts by itself when a slot frees. In progress: evalkit is running. Completed: the job finished and every dataset has results. Error: the run failed, you stopped it, or the server stopped during the run — the page says which, and results that finished before the error are kept.

From Error you can Resume, which continues the same evalkit job with its cache; or Run again, which creates a new evaluation.

During the run, evalkit prints progress events — task started, task done with its score, job done — which the runner reads from the process output and forwards over Socket.IO, so the Progress tab and the overview update live.

One safety detail: on Windows a file that is being rewritten can be read half-written. So the dashboard never reads the files of a running job; it waits for the events and imports only when the job has ended.

**Transition →** Two kinds of tasks need extra machinery: code and judges.

## Slide 18 — Code execution and judge models

*Part 4 · planned 1:15 · starts at 24:45*

**Say:**

Code tasks and judge tasks extend the pipeline in step seven.

For code, the model's output is a program. evalkit extracts the code, assembles it with the benchmark's unit tests, and runs it in the sandbox — by default a separate local process with resource limits on time, memory and processes; optionally a Docker container. In our Docker deployment the whole dashboard already runs in a container as a non-root user, which is an extra isolation layer. The tests decide pass or fail, and pass at k is computed from those results.

For judge tasks, a second model grades the answers. MT-Bench sends each answer with a grading prompt to a local judge model, which returns a score from one to ten. SimpleQA uses a grader that classifies each answer as correct, incorrect or not attempted. The judge is configured like any other model profile, typically on our vLLM server.

Judges add their own bias, so evalkit has a validate command that checks a judge against human labels before you trust it.

**Transition →** And there are three ways to start all of this.

## Slide 19 — Three ways to run, four places to run

*Part 4 · planned 1:00 · starts at 26:00*

**Say:**

Finally in this part: how and where.

Three ways to start a run. The dashboard, as we've seen — the normal way for everyone. The command line, python main.py run, which is handy for scripts and for machines without the dashboard; such jobs can be brought into the dashboard later with Import jobs. And the HTTP API of the dashboard, which is what the browser uses and what automation can use too.

Four places to run it. Windows, with portable Node and MongoDB inside the project folder. Ubuntu, with a setup script that installs everything locally. Docker, with one command for MongoDB plus the dashboard plus eval_project's Python environment — and an optional vLLM service for GPU machines. And fully offline: everything needed is inside the two folders, and a check script lists anything missing.

**Transition →** Part five: once results exist, how do we analyze them?

---

## Slide 20 — Reading one evaluation

*Part 5 · planned 1:15 · starts at 27:00*

**Say:**

Analysis starts with one evaluation. This is the Results tab of Qwen3-4B base on the Qwen3 base-report suite.

Each entry has a headline score, its metric, and the 95 % interval — the error bar in the chart and the plus-minus column in the table — together with the number of documents and subtasks and the run time.

The other tabs complete the picture. Samples: every question with prompt, output, extracted answer and score. Breakdown: subtasks — the fifty-seven subjects of MMLU, for example. Performance: throughput, latency and token counts. Log and Configuration: exactly what ran.

And the remove function: when a result is wrong for reasons that have nothing to do with the model — say the answer extraction failed for this model's format — you can exclude it. It disappears from every comparison and leaderboard, and can be restored; nothing is deleted.

**Transition →** The most common question: is one model better than another?

## Slide 21 — Is B better than A? Paired comparisons

*Part 5 · planned 1:45 · starts at 28:15*

**Say:**

To compare two evaluations, the dashboard uses the strongest test the data allows.

When both runs scored the same documents, it pairs them question by question. For right-or-wrong metrics that gives this two-by-two table. Questions both got right or both got wrong tell us nothing about the difference. What matters are the discordant pairs: b, questions only A got right, and c, questions only B got right. The exact McNemar test asks whether b and c are more different than chance would produce. Because the shared difficulty of the questions cancels out, this test detects much smaller differences than comparing two averages with their separate intervals.

When the documents differ — different limits, say — it falls back to an unpaired test on the difference of the two scores with their standard errors.

And when you compare twenty benchmarks at once, at the five percent level one will look significant by chance. So the Compare page also applies the Holm–Bonferroni correction and reports how many differences remain significant after it.

**Transition →** Beyond pairs: leaderboards and trends.

## Slide 22 — Leaderboard, benchmark view and trends

*Part 5 · planned 1:00 · starts at 30:00*

**Say:**

Three overview pages.

The Leaderboard answers which model is best on a suite: benchmarks as rows, models as columns, the latest completed run of each model, with mean and rank at the top and a chart next to it.

The Benchmark view turns it around: one benchmark, every model and every run — useful to see the spread and to spot an outlier run.

And Trends and regressions shows scores over time for a model, with alerts when a later run is significantly worse than an earlier one — the same significance rule as everywhere else.

**Transition →** For training runs, there's a dedicated page.

## Slide 23 — Tracking training: Model progress

*Part 5 · planned 1:15 · starts at 31:00*

**Say:**

Model progress is built for training runs. When you evaluate checkpoints, you give each evaluation a checkpoint label and a training step; the page then shows every benchmark over the checkpoints in training order, each point with its interval.

After every new checkpoint, the dashboard compares it with the previous one and raises an alert when a benchmark drops significantly — more than 1.96 standard errors of the difference, or more than two points when no standard error is available. The alert appears live, so you see a regression after one checkpoint, not at release.

And it can write a training report. The dashboard first builds a factual summary — what improved, what regressed, by how much, with significance — and then asks the analysis language model, configured in Settings, to turn it into a readable report. The facts come from the statistics, not from the language model.

**Transition →** Finally: how do our models compare with the published ones?

## Slide 24 — Against published models

*Part 5 · planned 1:15 · starts at 32:15*

**Say:**

The Reference section places our results among published ones.

Published scores come from thirty-eight model-card and technical-report tables and two leaderboards. Each published benchmark column is mapped to our own suite entries, with the setting recorded — five-shot, chain of thought, pass at one.

Compare with mine takes one of your evaluations. For each of its benchmarks you see your rank among all published models that report that benchmark, and an average rank over the models that cover all of your benchmarks, so scores and ranks always agree. A small field — few published models — is flagged, because rank one of three means little.

The caveat is printed on the page and I'll repeat it: published numbers are self-reported, with different prompts, shot counts and decoding. Use the rank as an orientation; for a decision, run the competitor yourself with identical settings.

**Transition →** One more method: what to do when a number looks wrong.

## Slide 25 — Error analysis: when a number looks wrong

*Part 5 · planned 1:15 · starts at 33:30*

**Say:**

The last analysis method is the most practical: when a number looks wrong, read the samples.

Most surprising numbers come from five causes. Answer extraction: the model answered correctly but in a format the filter did not expect — our GSM8K dollar-sign case. Truncation: the answer was cut off by the generation limit; thinking models in particular need a large token budget. Chat template: an instruct model evaluated without its template, or a base model with one. Thinking content: the reasoning text left inside the answer confuses the filter. And the data itself: a wrong reference answer or a broken document.

The Samples tab lets you filter for wrong answers and read them; evalkit's error report groups errors by cause automatically. The fix is then one of: correct the filter or the template in eval_project, raise the token limit, or exclude the broken result from comparisons until it is fixed.

**Transition →** That completes the methods. Part six: where does the state of the art stand?

---

## Slide 26 — How to read published numbers

*Part 6 · planned 1:15 · starts at 34:45*

**Say:**

Before the numbers, how they were collected and how to read them.

The data comes from the dashboard's own reference collection: thirty-eight tables. Thirty-three were extracted from model cards and technical reports — DeepSeek, Qwen, Llama, Gemma, Mistral, Phi, OLMo, SmolLM, gpt-oss — plus the EvalPlus leaderboard; five are the 2026 launch tables of the frontier labs, transcribed from the official pages on the first of December: Anthropic's Claude Fable 5.2 and Opus 5.5 tables, OpenAI's GPT-6 Astra tables, and Google DeepMind's Gemini 4 Argon and Hydrogen model cards. Vendors report competitors too, and not always with the same number — GPT-6 Astra on Terminal-Bench 4.0 is 57.9 in OpenAI's table and 58.2 in Google's. When a model appears in several tables, we use its own vendor's number.

Each benchmark slide combines only columns with the same definition: no with-tools results among no-tools ones, no majority-vote numbers among pass at one, one LiveCodeBench version.

Four cautions. The numbers are self-reported and settings differ — prompts, shot counts, thinking budgets. Benchmarks leak into training data over time. Small benchmarks have large error bars, as we saw. And several benchmarks are saturating: when every frontier model scores above ninety, the benchmark no longer separates them.

In the charts, teal bars are open-weights models, grey bars closed models.

**Transition →** First, the overview across the classic benchmarks.

## Slide 27 — State of the art at a glance

*Part 6 · planned 1:30 · starts at 36:00*

**Say:**

This table summarises part six: for each benchmark, the best published score overall, the best open-weights model, and how many models have a published number.

On the knowledge benchmarks, the frontier is in the low nineties for MMLU-Pro and GPQA Diamond, while Humanity's Last Exam, built to resist saturation, is still below fifty without tools. On competition math, AIME 2024 and 2025 are above ninety for the best reasoning models. On code, the best LiveCodeBench v6 and SWE-bench Verified numbers are around eighty.

The most interesting column is the best open model. An open-weights model is the overall leader on AIME 2024, MATH-500 and LiveCodeBench v6, and within half a point on AIME 2025 (0.2), SWE-bench Verified (0.2) and IFEval (0.3). Given the error bars we discussed, those gaps are noise.

The bottom four rows are pre-trained base models, measured few-shot — a different regime from the instruct models above, so don't compare across the line.

**Transition →** The gap between open and closed, as a chart.

## Slide 28 — Open vs. closed: the gap is small

*Part 6 · planned 1:00 · starts at 37:30*

**Say:**

The same data as a chart, for the instruct benchmarks: grey is the best score of any model, teal the best open-weights model.

On most benchmarks the bars are close. In this data the open model leads outright on AIME 2024, MATH-500 and LiveCodeBench v6. The largest gaps are on Humanity's Last Exam (6.7 points), GPQA Diamond (5.5 points) and MMLU-Pro (3.5 points) — the hardest knowledge benchmarks, where the frontier closed models are still a few points ahead.

Remember the caveat: these are the vendors' own numbers. For our own decisions, the open models are what we can actually run and evaluate with our system.

**Transition →** Those are the classic benchmarks. The newest models, released from September to November 2026, report different ones.

## Slide 29 — The 2026 frontier: newest models, newest benchmarks

*Part 6 · planned 1:45 · starts at 38:30*

**Say:**

Now the newest models, released between September and November 2026: Claude Opus 5.5 in September, Gemini 4 Argon in October, Claude Fable 5.2 and Gemini 4 Hydrogen in November, and GPT-6 Astra, launched in September. These numbers come straight from the vendors' official launch pages and model cards, transcribed on the first of December.

The first thing to notice is which benchmarks they report. The classic ones — MMLU-Pro, AIME, LiveCodeBench, SWE-bench Verified — are gone from the headline tables. What remains of the knowledge benchmarks is Humanity's Last Exam, now with tools, and GPQA Diamond, which only OpenAI still reports. Everything else is agentic: Terminal-Bench 4.0 and its science variant, FrontierSWE and DeepSWE for software engineering, AutomationBench for business workflows, and ARC-AGI-2 for abstract reasoning.

The matrix shows each model's number on the benchmarks at least two of these vendors share. A star means the number comes from a competitor's table rather than the model's own vendor; a dash means nobody among these sources reports it. The picture is mixed: Claude Fable 5.2 leads Humanity's Last Exam with tools at 74.2 and Terminal-Bench-Science at 74.6; Claude Opus 5.5 leads Terminal-Bench 4.0 at 66.4; Gemini 4 Argon leads DeepSWE at 77.9; GPT-6 Astra leads GPQA Diamond at 96.0 and ARC-AGI-2 at 95.0. No model leads everything, and no two vendors report the same set.

On the right, Gemini 4 Hydrogen: its card uses yet another set — HLE-Diamond, Terminal-Bench 4.1, Agents' Last Exam v1.1 — against Claude Sonnet 5.5 and GPT-6.1 Terra, so it does not fit into the matrix. And GPT-6.2, released on November 17, published only charts, so there are no numbers to transcribe.

**Transition →** Benchmark by benchmark, starting with Humanity's Last Exam with tools.

## Slide 30 — Humanity's Last Exam (with tools)

*Part 6 · planned 0:54 · starts at 40:15*

**Say:**

Humanity's Last Exam (with tools). HLE with tools (search and / or code): the headline knowledge number of the 2026 launch tables.

The chart shows the top 12 of 21 models with a published number. The leader is Claude Fable 5.2 with 74.2. It is a closed model, as reported in the Anthropic, Fable 5.2. The best open-weights model is Kimi K2.6 (thinking) at 54.0, 20.2 points behind.

Tool sets differ between vendors; no-tools results are on the separate HLE slide. Sources: Anthropic, Fable 5.2, OpenAI, GPT-6 Astra, Anthropic, Opus 5.5, DeepSeek-V4 card.

**Transition →** Next: Terminal-Bench 4.0.

## Slide 31 — Terminal-Bench 4.0

*Part 6 · planned 0:54 · starts at 41:09*

**Say:**

Terminal-Bench 4.0. Multi-step tasks in a real shell; the 2026 successor of agentic-coding benchmarks.

The chart shows the top 8 of 8 models with a published number. The leader is Claude Opus 5.5 with 66.4. It is a closed model, as reported in the Anthropic, Opus 5.5. No open-weights model reports this benchmark.

Harness and effort differ (Anthropic: Claude Code harness, 5 trials/task). Vendors report slightly different numbers for the same rival model. Sources: Anthropic, Opus 5.5, OpenAI, GPT-6 Astra, Gemini 4 Argon card.

**Transition →** Next: Terminal-Bench-Science 0.1.

## Slide 32 — Terminal-Bench-Science 0.1

*Part 6 · planned 0:54 · starts at 42:03*

**Say:**

Terminal-Bench-Science 0.1. Scientific research tasks done by an agent in a terminal.

The chart shows the top 11 of 11 models with a published number. The leader is Claude Fable 5.2 with 74.6. It is a closed model, as reported in the Anthropic, Fable 5.2. No open-weights model reports this benchmark.

Anthropic: 3 trials/task, SE ±3.5-5 pts; the vendors' numbers for the same rival model differ by up to ~4 pts. Sources: Anthropic, Fable 5.2, OpenAI, GPT-6 Astra, Gemini 4 Hydrogen card, Anthropic, Opus 5.5, Gemini 4 Argon card.

**Transition →** Next: FrontierSWE v2.

## Slide 33 — FrontierSWE v2

*Part 6 · planned 0:54 · starts at 42:57*

**Say:**

FrontierSWE v2. Hard real-world software-engineering tasks (successor family of SWE-bench).

The chart shows the top 6 of 6 models with a published number. The leader is Claude Fable 5.2 with 69.9. It is a closed model, as reported in the Anthropic, Fable 5.2. No open-weights model reports this benchmark.

Highest-available effort per model (Anthropic); settings not stated on the Gemini card. Sources: Anthropic, Fable 5.2, Gemini 4 Argon card.

**Transition →** Next: DeepSWE v1.1.

## Slide 34 — DeepSWE v1.1

*Part 6 · planned 0:54 · starts at 43:51*

**Say:**

DeepSWE v1.1. Software-engineering agent benchmark used by OpenAI and Google in place of SWE-bench Pro.

The chart shows the top 8 of 8 models with a published number. The leader is Gemini 4 Argon with 77.9. It is a closed model, as reported in the Gemini 4 Argon card. No open-weights model reports this benchmark.

Maximum over efforts (OpenAI). Sources: Gemini 4 Argon card, OpenAI, GPT-6 Astra.

**Transition →** Next: AutomationBench.

## Slide 35 — AutomationBench

*Part 6 · planned 0:54 · starts at 44:45*

**Say:**

AutomationBench. Business-workflow automation across apps (Zapier).

The chart shows the top 9 of 9 models with a published number. The leader is Gemini 4 Carbon with 53.9. It is a closed model, as reported in the Anthropic, Fable 5.2. No open-weights model reports this benchmark.

Anthropic's Opus 5.5 page also reports a no-fallback variant (Opus 5.5: 40.0) - not pooled. Sources: Anthropic, Fable 5.2, Gemini 4 Argon card, OpenAI, GPT-6 Astra.

**Transition →** Next: ARC-AGI-2.

## Slide 36 — ARC-AGI-2

*Part 6 · planned 0:54 · starts at 45:39*

**Say:**

ARC-AGI-2. Abstract grid-transformation puzzles (ARC Prize), version 2.

The chart shows the top 5 of 5 models with a published number. The leader is GPT-6 Astra with 95.0. It is a closed model, as reported in the OpenAI, GPT-6 Astra. No open-weights model reports this benchmark.

Single source: OpenAI's GPT-6 Astra table. Sources: OpenAI, GPT-6 Astra.

**Transition →** That was the 2026 frontier. Now the classic benchmarks, with the latest models that still report them — starting with MMLU-Pro.

## Slide 37 — MMLU-Pro

*Part 6 · planned 0:54 · starts at 46:33*

**Say:**

MMLU-Pro. 12,032 ten-option questions over 14 subjects; harder, reasoning-heavy successor of MMLU.

The chart shows the top 12 of 91 models with a published number. The leader is Gemini 3.1 Pro (high) with 91.0. It is a closed model, as reported in the DeepSeek-V4 card. The best open-weights model is DeepSeek-V4-Pro (max) at 87.5, 3.5 points behind. With about 12,032 questions, the worst-case 95 % interval is plus or minus 0.9 points, so differences smaller than that are not meaningful.

Sources: DeepSeek-V4 card, Qwen3-2507 cards.

**Transition →** Next: MMLU-Redux.

## Slide 38 — MMLU-Redux

*Part 6 · planned 0:54 · starts at 47:27*

**Say:**

MMLU-Redux. 5,700 MMLU questions re-annotated by experts; errors in the original answers removed.

The chart shows the top 12 of 56 models with a published number. The leader is OpenAI o3 with 94.9. It is a closed model, as reported in the Qwen3-2507 cards. The best open-weights model is Qwen3-235B-A22B-Thinking-2507 at 93.8, 1.1 points behind. With about 5,700 questions, the worst-case 95 % interval is plus or minus 1.3 points, so differences smaller than that are not meaningful.

Sources: Qwen3-2507 cards, DeepSeek-V3.1 card, DeepSeek-R1 card.

**Transition →** Next: GPQA Diamond.

## Slide 39 — GPQA Diamond

*Part 6 · planned 0:54 · starts at 48:21*

**Say:**

GPQA Diamond. 198 graduate-level biology, physics and chemistry questions written to be 'Google-proof'.

The chart shows the top 12 of 82 models with a published number. The leader is GPT-6 Astra with 96.0. It is a closed model, as reported in the OpenAI, GPT-6 Astra. The best open-weights model is Kimi K2.6 (thinking) at 90.5, 5.5 points behind. With about 198 questions, the worst-case 95 % interval is plus or minus 7.0 points, so differences smaller than that are not meaningful.

Qwen3-2507 cards report it as 'GPQA' (the Diamond set). No tool use. 2026 frontier values from OpenAI's GPT-6 Astra table (max over efforts). Sources: OpenAI, GPT-6 Astra, DeepSeek-V4 card.

**Transition →** Next: Humanity's Last Exam.

## Slide 40 — Humanity's Last Exam

*Part 6 · planned 0:54 · starts at 49:15*

**Say:**

Humanity's Last Exam. ~2,500 expert-written questions at the frontier of human knowledge, built to resist saturation.

The chart shows the top 12 of 30 models with a published number. The leader is Gemini 3.1 Pro (high) with 44.4. It is a closed model, as reported in the DeepSeek-V4 card. The best open-weights model is DeepSeek-V4-Pro (max) at 37.7, 6.7 points behind. With about 2,500 questions, the worst-case 95 % interval is plus or minus 2.0 points, so differences smaller than that are not meaningful.

Without tools or search. Sources: DeepSeek-V4 card, DeepSeek-V3.2 card, Qwen3-2507 cards.

**Transition →** Next: AIME 2025.

## Slide 41 — AIME 2025

*Part 6 · planned 0:54 · starts at 50:09*

**Say:**

AIME 2025. 30 problems of the 2025 American Invitational Mathematics Examination; integer answers.

The chart shows the top 12 of 36 models with a published number. The leader is OpenAI o4-mini with 92.7. It is a closed model, as reported in the Qwen3-2507 cards. The best open-weights model is gpt-oss-120b (high) at 92.5, 0.2 points behind. With about 30 questions, the worst-case 95 % interval is plus or minus 17.9 points, so differences smaller than that are not meaningful.

No tools; pass@1 is usually averaged over several samples per problem. Sources: Qwen3-2507 cards, gpt-oss card, DeepSeek-V3.2 card, DeepSeek-V3.1 card.

**Transition →** Next: AIME 2024.

## Slide 42 — AIME 2024

*Part 6 · planned 0:54 · starts at 51:03*

**Say:**

AIME 2024. 30 problems of AIME 2024; widely reported for reasoning models since 2024.

The chart shows the top 12 of 34 models with a published number. The leader is gpt-oss-120b (high) with 95.8. The leader is an open-weights model. With about 30 questions, the worst-case 95 % interval is plus or minus 17.9 points, so differences smaller than that are not meaningful.

pass@1, no tools (cons@64 majority-vote results excluded). Sources: gpt-oss card, DeepSeek-V3.1 card, DeepSeek-R1 card.

**Transition →** Next: MATH-500.

## Slide 43 — MATH-500

*Part 6 · planned 0:54 · starts at 51:57*

**Say:**

MATH-500. 500-problem subset of the MATH competition dataset (Hendrycks et al.).

The chart shows the top 12 of 18 models with a published number. The leader is DeepSeek-R1 with 97.3. The leader is an open-weights model. With about 500 questions, the worst-case 95 % interval is plus or minus 4.4 points, so differences smaller than that are not meaningful.

Sources: DeepSeek-R1 card.

**Transition →** Next: LiveCodeBench v6.

## Slide 44 — LiveCodeBench v6

*Part 6 · planned 0:54 · starts at 52:51*

**Say:**

LiveCodeBench v6. Fresh competitive-programming problems collected over time (contamination-resistant).

The chart shows the top 12 of 30 models with a published number. The leader is gemma-4-31B-it with 80.0. The leader is an open-weights model.

Only v6 results; Qwen cards use problems 2025-02..05, the Gemma 4 window may differ. Sources: Gemma 4 card, Qwen3-2507 cards.

**Transition →** Next: SWE-bench Verified.

## Slide 45 — SWE-bench Verified

*Part 6 · planned 0:54 · starts at 53:45*

**Say:**

SWE-bench Verified. 500 real GitHub issues; the model's patch must make the repository's tests pass.

The chart shows the top 12 of 29 models with a published number. The leader is Claude Opus 4.6 (max) with 80.8. It is a closed model, as reported in the DeepSeek-V4 card. The best open-weights model is DeepSeek-V4-Pro (max) at 80.6, 0.2 points behind. With about 500 questions, the worst-case 95 % interval is plus or minus 4.4 points, so differences smaller than that are not meaningful.

Agent scaffolds differ between vendors. Sources: DeepSeek-V4 card, DeepSeek-V3.2 card, DeepSeek-V3.1 card.

**Transition →** Next: IFEval.

## Slide 46 — IFEval

*Part 6 · planned 0:54 · starts at 54:39*

**Say:**

IFEval. 541 prompts with verifiable format instructions ('answer in 3 bullet points', ...).

The chart shows the top 12 of 65 models with a published number. The leader is OpenAI o4-mini with 92.4. It is a closed model, as reported in the Qwen3-2507 cards. The best open-weights model is Llama-3.3-70B-Instruct at 92.1, 0.3 points behind. With about 541 questions, the worst-case 95 % interval is plus or minus 4.2 points, so differences smaller than that are not meaningful.

DeepSeek and Qwen2.5: prompt-level strict; other sources do not always state the variant. Sources: Qwen3-2507 cards, Llama 3.3 card, Llama 3.1 card.

**Transition →** Next: HumanEval+ (EvalPlus).

## Slide 47 — HumanEval+ (EvalPlus)

*Part 6 · planned 0:54 · starts at 55:33*

**Say:**

HumanEval+ (EvalPlus). HumanEval with ~80x more tests per problem (EvalPlus); catches code that only passes the original tests.

The chart shows the top 12 of 125 models with a published number. The leader is O1 Preview (Sept 2024) with 89.0. It is a closed model, as reported in the EvalPlus LB. The best open-weights model is Qwen2.5-Coder-32B-Instruct at 87.2, 1.8 points behind. With about 164 questions, the worst-case 95 % interval is plus or minus 7.7 points, so differences smaller than that are not meaningful.

EvalPlus leaderboard (greedy decoding, same harness for every model). Sources: EvalPlus LB.

**Transition →** Next: MMLU (base).

## Slide 48 — MMLU (base)

*Part 6 · planned 0:54 · starts at 56:27*

**Say:**

MMLU (base). 14,042 multiple-choice questions in 57 subjects; the classic knowledge benchmark (5-shot). These are pre-trained base models, evaluated few-shot.

The chart shows the top 12 of 66 models with a published number. The leader is DeepSeek-V4-Pro-Base with 90.1. The leader is an open-weights model. With about 14,042 questions, the worst-case 95 % interval is plus or minus 0.8 points, so differences smaller than that are not meaningful.

Mostly 5-shot; scoring (letter vs. answer text) differs between vendors. Sources: DeepSeek-V4 card, DeepSeek-V3 card, Qwen2.5 report, Llama 4 card, Llama 3.1 card, Mistral Small 3.

**Transition →** Next: GSM8K (base).

## Slide 49 — GSM8K (base)

*Part 6 · planned 0:54 · starts at 57:21*

**Say:**

GSM8K (base). 1,319 grade-school word problems; few-shot chain of thought, final number compared. These are pre-trained base models, evaluated few-shot.

The chart shows the top 12 of 70 models with a published number. The leader is Qwen2.5-Plus (base) with 93.0. It is a closed model, as reported in the Qwen2.5 report. The best open-weights model is Qwen2.5-32B at 92.9, 0.1 points behind. With about 1,319 questions, the worst-case 95 % interval is plus or minus 2.7 points, so differences smaller than that are not meaningful.

4- to 8-shot; Ministral reports maj@8. Sources: Qwen2.5 report, DeepSeek-V4 card, Qwen2.5-Coder, DeepSeek-V3 card.

**Transition →** Next: MATH (base).

## Slide 50 — MATH (base)

*Part 6 · planned 0:54 · starts at 58:15*

**Say:**

MATH (base). 5,000 competition problems (algebra ... number theory); 4-shot, answer checked for equivalence. These are pre-trained base models, evaluated few-shot.

The chart shows the top 12 of 50 models with a published number. The leader is DeepSeek-V4-Pro-Base with 64.5. The leader is an open-weights model. With about 5,000 questions, the worst-case 95 % interval is plus or minus 1.4 points, so differences smaller than that are not meaningful.

Sources: DeepSeek-V4 card, Qwen2.5 report, DeepSeek-V3 card, Llama 4 card, Qwen2.5-Coder.

**Transition →** Next: HumanEval (base).

## Slide 51 — HumanEval (base)

*Part 6 · planned 0:54 · starts at 59:09*

**Say:**

HumanEval (base). 164 Python functions to complete from a docstring; the unit tests decide (pass@1). These are pre-trained base models, evaluated few-shot.

The chart shows the top 12 of 51 models with a published number. The leader is DeepSeek-V4-Pro-Base with 76.8. The leader is an open-weights model. With about 164 questions, the worst-case 95 % interval is plus or minus 7.7 points, so differences smaller than that are not meaningful.

Sources: DeepSeek-V4 card, Qwen2.5-Coder, DeepSeek-V3 card, Qwen2.5 report.

**Transition →** Those are the numbers. Now the benchmarks themselves: what the newest ones measure — and which of them we can run.

## Slide 52 — The latest benchmarks (1/2): knowledge, math, code, facts

*Part 6 · planned 1:15 · starts at 60:03*

**Say:**

To finish part six, the benchmarks themselves: what the newest ones measure, and which of them our system can run. First the classic families, in their newest, harder form.

Humanity's Last Exam, from early 2025: about 2,500 expert-written questions across many fields, some with images, built so that it would not saturate quickly — the best models are still below fifty percent without tools. SuperGPQA, also 2025: over twenty-six thousand graduate-level multiple-choice questions in 285 disciplines, far broader than GPQA. GPQA Diamond: the 198 hardest "Google-proof" science questions. MMLU-Pro and MMLU-Redux are the two repairs of MMLU: ten options instead of four with more reasoning, and a re-annotation that removes wrong answer keys.

For math, the trend is fresh competitions: AIME 2025 and HMMT February 2025, thirty problems each, used because older sets leaked into training data. For code, LiveCodeBench collects contest problems by date, so a model can be tested only on problems published after its training cut-off. And SimpleQA measures short factual answers, graded correct, incorrect or not attempted — so a model that abstains is better than one that guesses wrong; SimpleQA Verified is a cleaned 1,000-question version.

**Transition →** The second group is newer still: agents, tools, instructions, long context and judges.

## Slide 53 — The latest benchmarks (2/2): agents, tools, context

*Part 6 · planned 1:15 · starts at 61:18*

**Say:**

The second group is where evaluation is moving.

Agentic coding: SWE-bench Verified gives the model a real GitHub repository and an issue; inside an agent scaffold it must produce a patch that makes the repository's tests pass. SWE-bench Pro, from 2025, is a harder, more contamination-resistant successor. Terminal-Bench tests tasks done in a real shell.

Tool use: BFCL, the Berkeley function-calling leaderboard, checks whether the model calls functions with the right arguments, in version 3 over several turns; τ²-bench simulates a customer-service conversation where both the agent and a simulated user act on a shared environment. BrowseComp asks for facts that can only be found by browsing the web persistently.

Instruction following: IFEval checks verifiable format constraints; IFBench adds fifty-eight new, unseen constraint types to test generalisation. Arena-Hard version 2 takes hard real-user prompts and lets a strong judge model compare the answer with a baseline's. Long context: LongBench v2, RULER and MRCR test understanding, retrieval and multi-round reference resolution at 128K to a million tokens. And for vision-language models, MMMU and MMMU-Pro ask college-level questions about charts and diagrams.

What these have in common: many need an environment, tools or a judge — not just a question and an answer key.

**Transition →** So which of these can our system run?

## Slide 54 — Can our system run them?

*Part 6 · planned 1:30 · starts at 62:33*

**Say:**

Here is the honest answer, checked against our dataset catalog, eval_project's task folders and its suites.

On the left, what runs today, offline, with the data on disk: MMLU-Pro and MMLU-Redux 2.0, SuperGPQA, AIME 2024 and 2025, HMMT February and November 2025, MATH-500, LiveCodeBench version 6 — the February-to-May 2025 window, 131 problems, executed in our sandbox — IFEval and IFBench, SimpleQA and MT-Bench, long context with LongBench v2, RULER and BABILong, and BBH, MuSR and CRUXEval. Most of these are in the Qwen-report and Qwen3.5-card suites, which reproduce published settings. The two with an asterisk are graded by a judge model running locally — the scoring procedure is the official one, but the judge is not the vendors' frontier judge, so compare with care.

In the middle, benchmarks where the task definition exists but the data is missing: GPQA is gated on Hugging Face and was never downloaded; the twenty vision tasks of the Qwen3.5 card — MMMU, MMMU-Pro, MathVista and more — are defined, but their images must be downloaded first; and the 2026 competitions need their new problem sets.

On the right, what we cannot run today: Humanity's Last Exam has no task yet; Arena-Hard needs pairwise judging; MRCR isn't implemented; and the agentic families — SWE-bench and Terminal-Bench, multi-turn tool calling like BFCL and τ²-bench, and browsing like BrowseComp — need environments or internet access that our offline, single-turn design does not provide. That includes almost everything the 2026 launch tables lead with: FrontierSWE, DeepSWE, Terminal-Bench 4.0, AutomationBench, Agents' Last Exam and OSWorld are all agent or computer-use benchmarks, and ARC-AGI-2 is not implemented. Only GPQA Diamond, which the GPT-6 Astra table still reports, is within reach — once its gated data is downloaded. For those, the dashboard shows the published numbers instead — as in the benchmark slides you just saw.

**Transition →** What would it take to close those gaps?

## Slide 55 — Closing the gaps: what it would take

*Part 6 · planned 1:15 · starts at 64:03*

**Say:**

For each gap, what it would take — ordered by effort.

Low effort: data. GPQA needs an access request on Hugging Face; the vision tasks and the 2026 competitions need their datasets downloaded on a connected machine and copied into eval_project's data folder. The task definitions exist, or are a few lines of YAML following the AIME and HMMT tasks.

Medium effort: new tasks with a grader. Humanity's Last Exam's text questions could be a generation task with exact-match answers plus a judge for free-form ones — the data is gated as well. MRCR is a task definition over its published conversations. Arena-Hard version 2 needs pairwise judging; evalkit already runs local judge models, but the official benchmark uses a frontier judge, so our numbers would be for internal comparison only.

High effort: agents. Multi-turn tool calling needs a tool loop through the chat API with simulated environments and users. Agentic coding needs a Docker image per task, an agent scaffold and runs of many minutes per problem — our sandbox only executes short programs against unit tests.

And out of scope by design: browsing benchmarks need the internet, which contradicts the offline principle. For those, published numbers are the right tool.

**Transition →** Let me wrap up.

---

## Slide 56 — Take-aways

*Wrap-up · planned 1:15 · starts at 65:18*

**Say:**

To summarise in six sentences.

The purpose: evaluation numbers good enough to base decisions on — checkpoints, regressions, comparisons, releases.

The structure: eval_project computes every score, offline and reproducibly; eval_dashboard runs, stores, compares and explains them.

The benchmarks: thirteen capability areas, four request types, and metrics whose details — filters, variants, directions — matter as much as the model.

The workflow: eight steps from click to database, with a job folder as the single source of truth and resume from cache.

The analysis: every score with its interval; paired tests and corrections for comparisons; checkpoint tracking with alerts; published models as orientation, not proof.

And the state of the art: open-weights models are close to the frontier on most benchmarks — and often within the error bar. Of the newest benchmarks, we run the knowledge, math, code and instruction ones offline today; agents, tool use and browsing remain published-numbers-only.

Thank you. Questions?

*End of script — total planned time 66:33.*
