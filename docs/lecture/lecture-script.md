# Lecture script — Building an LLM evaluation system

Full spoken commentary for the deck `llm-evaluation-lecture.pptx`: 41 slides, planned length **42:45** (about 6,231 words of commentary, ≈ 150 words per minute). The text below is identical to the speaker notes in the deck. For every slide: number and title, planned time and start time, what to say, and the transition to the next slide. Technical background, file paths and sources for every slide are in `technical-notes.md` / `technical-notes.html`.

## Timing overview

| Part | Slides | Time |
|---|---|---|
| Introduction | 1–1 | 0:45 |
| Part 1 | 2–7 | 7:15 |
| Part 2 | 8–17 | 11:00 |
| Part 3 | 18–26 | 8:30 |
| Part 4 | 27–40 | 14:15 |
| Closing | 41–41 | 1:00 |
| **Total** | 1–41 | **42:45** |

Delivery tips: speak to the slide's single message first, then the details; the worked examples in Part 2 are meant to be recomputed aloud; in Part 4 always read the source and setting line under the chart, on slide 35 point out that the 2026 frontier reports different benchmarks, and on slides 39–40 be explicit about what our system cannot run; keep Q&A to the time left after slide 41.

---

## Slide 1 — Building an LLM evaluation system

*Introduction · planned 0:45 · starts at 0:00*

**Say:**

Good morning. Today's topic is model evaluation for large language models — how to measure a model so that the number can actually support a decision — and the two systems we built for it: evalkit, our evaluation toolkit, and eval_dashboard, the web application on top of it.

The talk has four parts. Part one is an overview: why evaluation matters, what makes it technically hard and how each difficulty can be solved, and the basic concepts. Part two goes through every metric we use with a small worked example, and then the benchmarks, grouped by the metric they use. Part three is our own system in detail: architecture, what is distinctive compared with other frameworks, and how to use it step by step. Part four looks outward: how evaluation has evolved and what the latest published models score on the benchmarks people report today.

**Transition →** Let's start with the first question: why do we evaluate at all?

---

## Slide 2 — Part 1 — Overview of model evaluation

*Part 1 · planned 0:30 · starts at 0:45*

**Say:**

Part one has three sections. First, why evaluation is necessary — I'll frame it as the decisions it drives and what it costs when the measurement is wrong. Second, the technical challenges: there are about ten recurring problems, and for each one I'll show the general solution and how our two projects implement it. Third, the core concepts and methods that the rest of the talk relies on.

**Transition →** So — why is evaluation necessary?

## Slide 3 — Why model evaluation is necessary

*Part 1 · planned 1:15 · starts at 1:15*

**Say:**

Evaluation is not a report card; it is an input to decisions. Five of them matter most. Checkpoint selection: which of the checkpoints from a training run do we keep. Regression detection: did a data or hyper-parameter change make something worse — and we want to see it after one checkpoint, not at release. Model comparison: is model B really better than model A, or is the difference noise. Release gating: does the model meet the bar on the capabilities and behaviours we promised. And verifying published claims: does a technical report's number hold on our hardware with our settings.

The cost of being wrong is real. On the right are four bugs from our own pipeline. None of them crashed anything; they just produced wrong numbers. Every MATH answer was scored wrong on Windows because a library's timeout failed silently. GSM8K compared "$16.00" and "16" as strings. vLLM's greedy outputs changed between identical runs. And a 50-question sample moved HellaSwag by almost 14 points. If such numbers drive checkpoint selection, you ship the wrong model.

**Transition →** Those bugs are examples of the general technical challenges — let's go through them one by one, with their solutions.

## Slide 4 — Technical challenges and solutions (1/2)

*Part 1 · planned 1:30 · starts at 2:30*

**Say:**

Here are the first five challenges, each with the general solution and our implementation.

Reproducibility: chat template, number of shots and decoding settings each move scores by points. The solution is to pin everything and refuse silent changes; evalkit puts all of it in YAML, records it in every job's manifest, sends every sampling parameter explicitly and refuses to resume a job if a result-relevant setting changed.

Answer extraction: free-text answers must be parsed; a regex miss is scored as wrong. We store every raw output, report how often an answer was found, and fixed concrete cases like number formats.

Sampling error: a benchmark is a sample of questions — plus or minus 98 over root n points. Every number gets a standard error and an interval, and comparisons use paired tests and Holm correction.

Contamination: test data leaks into training data. We use dated and relabelled sets and compare published scores only like for like — we do not run n-gram decontamination.

Offline data: our machines have no internet, but the harness downloads datasets at run time. We patch the loader to serve local files, and verified by actually building every task that 1,260 of 13,296 tasks run offline.

**Transition →** Five more challenges concern execution, judges, cost, published numbers and operations.

## Slide 5 — Technical challenges and solutions (2/2)

*Part 1 · planned 1:30 · starts at 4:00*

**Say:**

Code execution: code benchmarks run programs written by the model, which is unsafe. Our sandbox runs each program in a separate, limited process with a guard, and runs a self-test before scoring anything; Docker is available for untrusted code.

Judge bias: LLM judges prefer certain positions, longer answers, and their own outputs. We use a separate, stronger judge, swap the order in pairwise comparisons, pin the judge prompt version and validate against human labels.

Cost and latency: a single suite can be over a hundred thousand requests and many hours. We run replicas concurrently, cache requests so a resumed job never pays twice, and support seeded partial runs for development.

Published numbers: a report's MMLU is not necessarily your MMLU. We built reproduction suites — our Qwen3-4B-Base results match the Qwen3 report within about a point — and the dashboard maps a published benchmark only when the setting matches and ranks with each source's own formula.

Finally, operations: evalkit stops at the first failed task, and on Windows even reading a file at the wrong moment can crash a run. We validate before starting, keep finished results, make resume cheap, and drive the dashboard from progress events.

**Transition →** With the challenges in mind, let me define the concepts and methods we'll use throughout.

## Slide 6 — Concepts (1/2): how a model is asked and scored

*Part 1 · planned 1:15 · starts at 5:30*

**Say:**

Three concepts on top, one on the bottom.

Base versus instruct: a base model continues text, so it is evaluated with few-shot examples and no chat template. An instruct model must be prompted through its chat template; using the wrong style typically costs many points.

Zero- and few-shot: the number of solved examples in the prompt is part of the benchmark definition. The same model scores 63.4 on MBPP at 3-shot in one report and 74.9 at 0-shot in another.

Chain-of-thought: the model reasons before answering; thinking models do so inside a think block and may need tens of thousands of tokens.

At the bottom, the two scoring methods. Log-likelihood scoring asks the model for the probability of each given option and picks the most likely — cheap and deterministic, but it needs the prompt log-probabilities, which only the completions endpoint provides. Generation scoring lets the model write an answer, extracts it with a filter, and compares it with the reference — this is the only option for chat endpoints and thinking models.

**Transition →** The second concept slide covers judges, pairwise comparisons and partial evaluation.

## Slide 7 — Concepts (2/2): judges, pairwise comparison, partial runs

*Part 1 · planned 1:15 · starts at 6:45*

**Say:**

Three methods.

LLM-as-judge: for open-ended answers — a chat reply, a factual answer in free form — a stronger model grades the answer, either on a scale like MT-Bench's 1 to 10, or with a letter such as correct, incorrect or not attempted in SimpleQA. The judge must be validated, and the judge model and prompt version are part of the result.

Pairwise or arena evaluation: instead of an absolute grade, the judge — or a human — sees two answers and picks the better one. Because judges prefer a position, every pair is judged twice with the order swapped. Many such comparisons are turned into a win rate or an Elo-style rating.

Partial, seeded evaluation: during development you rarely run all 14,000 MMLU questions. evalkit draws a random subset per task with a seed that includes the task name. So the same options always give the same documents, which makes paired comparisons possible, and adding a task never changes another task's sample.

**Transition →** That completes the overview. Part two goes into the metrics in detail, each with a worked example.

---

## Slide 8 — Part 2 — Evaluation metrics and benchmarks

*Part 2 · planned 0:30 · starts at 8:00*

**Say:**

Part two. First the metrics — each with a small worked example you can recompute by hand: log-likelihood accuracy and perplexity, exact match and F1, pass@k, pairwise ratings and judge scores, and then the statistics that tell you how much to trust a score and how to compare two models. Then the benchmarks, grouped not by topic but by the metric they use, because the metric decides what can go wrong.

**Transition →** We start with the metrics built on log-probabilities.

## Slide 9 — Log-likelihood metrics: accuracy, acc_norm, perplexity, BPB

*Part 2 · planned 1:15 · starts at 8:30*

**Say:**

A worked multiple-choice example, with illustrative numbers. The question asks which gas plants absorb. For each option the model gives the summed log-probability of the option's tokens. Accuracy picks the largest total: "oxygen" at minus 4.2 — wrong. But long options collect more negative log-probability simply because they have more tokens. acc_norm divides by the length in characters: "carbon dioxide" has the best per-character value, minus 0.40, so acc_norm is right. Normalisation usually helps, but not always — in an ARC example from our docs it went the other way.

On the right, language-modelling metrics. Suppose a document has a total log-likelihood of minus 300 nats over 150 tokens, 100 words and 600 bytes. Token perplexity is e to the 2, about 7.4; word perplexity e to the 3, about 20. Bits per byte is 300 divided by 600 times ln 2 — 0.72. Only bits per byte is comparable across tokenizers, because tokens differ between models.

**Transition →** Next: metrics for generated answers — exact match and F1.

## Slide 10 — Exact match (strict vs flexible) and F1

*Part 2 · planned 1:15 · starts at 9:45*

**Say:**

Exact match is simple in principle — the extracted answer must equal the gold answer after normalisation — but the extraction step decides the score. Take GSM8K with gold answer 16 and three outputs. Output one follows the "####" format, so both the strict and the flexible filter find 16. Output two writes "She pays 16 dollars": the strict filter finds no "####" and fails; the flexible filter takes the last number and succeeds. Output three says "The answer is $16.00": the flexible filter takes "$16.00", the dollar sign is ignored, but "16.00" is not "16" as a string — wrong, until we compare numbers as numbers. So the same three outputs score one third, two thirds or three thirds, depending on extraction. The gap between strict and flexible tells you how much is format, not reasoning.

F1 gives partial credit for span answers like DROP. Gold "the Eiffel Tower in Paris", prediction "Eiffel Tower". After removing articles: precision 2 of 2, recall 2 of 4, F1 0.67 — while exact match is 0.

**Transition →** For code, correctness is decided by running tests — that is pass@k.

## Slide 11 — pass@k: the unbiased estimator

*Part 2 · planned 1:15 · starts at 11:00*

**Say:**

For code, a sample passes if the program runs the unit tests successfully. pass@k is the probability that at least one of k samples passes. You draw n samples per problem, c of them pass, and use the unbiased estimator from the Codex paper: one minus C(n minus c, k) over C(n, k).

Worked example: n equals 10 samples, c equals 3 correct. pass@1 is 1 minus 7 over 10 — 0.30, simply the fraction correct. pass@5 is 1 minus C(7,5) over C(10,5) — 1 minus 21 over 252 — about 0.917. The naive formula, 1 minus 0.7 to the 5th, gives 0.832, which underestimates. The chart shows pass@k for k from 1 to 10 for this problem: once k exceeds n minus c, here 8, the value is exactly 1. The benchmark score is the average over problems.

A practical trap: n samples must be different. vLLM returns the same sample for the same seed, so evalkit gives the k-th repeat of a prompt the seed base plus k.

**Transition →** Next, metrics that come from comparisons and judges.

## Slide 12 — Pairwise ratings (Elo / Bradley–Terry) and judge scores

*Part 2 · planned 1:15 · starts at 12:15*

**Say:**

Pairwise comparison turns preferences into a scale. The simplest summary is the win rate, counting a tie as half. Elo and Bradley–Terry go further: the probability that A beats B is a logistic function of their rating difference. With the usual 400-point scale, a 200-point gap means A is expected to win 76 percent of the time. After each comparison the rating moves by K times the surprise: if the favourite A wins, it gains only 7.7 points with K equal to 32; if it loses, it drops 24.3. Arena leaderboards fit Bradley–Terry ratings to all comparisons at once rather than updating sequentially, but the meaning is the same.

On the right, absolute judge scores. MT-Bench: two turns of a question get 8 and 6 from the judge; the question scores 7, and the benchmark averages over 80 questions. SimpleQA: of 100 questions, 40 correct, 35 incorrect, 25 not attempted — so correct is 0.40, accuracy given attempted is 40 over 75, 0.53, and the F-score, their harmonic mean, is 0.46. The not-attempted category rewards a model that knows what it does not know.

**Transition →** Every one of these numbers has sampling error — so next, the statistics.

## Slide 13 — Statistics: standard error and 95 % intervals

*Part 2 · planned 1:15 · starts at 13:30*

**Say:**

Every benchmark score is an average over a sample of questions, so it has a standard error: the square root of p times one minus p over n. Example: accuracy 70 percent on 500 questions. The standard error is 2.05 points, so the 95 percent interval is plus or minus 4 points: 66 to 74. If someone shows you a 2-point improvement on this benchmark, it is inside the noise.

The chart shows the interval half-width at 50 percent accuracy for different sample sizes: 14 points at 50 questions, 3 at 1,000, 1 at 10,000. Rule of thumb: plus or minus 98 over root n points.

For small samples or scores near 0 or 100 the normal interval breaks: 1 correct out of 60 gives minus 1.6 to 4.9 percent — a negative accuracy. The Wilson interval stays in range: 0.3 to 8.9 percent. evalkit and the dashboard use it for small groups, for example in the per-category breakdown. For metrics that are not simple averages, like corpus F1, the standard error comes from a bootstrap over documents — 1,000 resamples by default.

**Transition →** Intervals tell us how precise one score is. To compare two models we need something stronger: paired tests.

## Slide 14 — Statistics: paired McNemar test and Holm correction

*Part 2 · planned 1:15 · starts at 14:45*

**Say:**

Two models answered the same 500 questions. Both right on 300, both wrong on 140, only A right on 20, only B right on 40. So A has 64 percent and B 68 percent — a 4-point difference.

If we treat the two scores as independent, the standard error of the difference is 3 points, and the p-value is 0.18 — not significant. But the questions are shared, and only the 60 discordant questions carry information about which model is better. McNemar's exact test asks: if both were equally good, how likely is a split of 20 versus 40 or more extreme out of 60? That probability is 0.013 — significant. The paired 95 percent interval for the difference is plus 1 to plus 7 points. Pairing removes the shared question difficulty, which is why the dashboard pairs whenever both runs scored identical documents.

When we compare twenty benchmarks, about one will look significant by chance. Holm's correction sorts the p-values and compares the smallest with alpha over m, the next with alpha over m minus one, and so on, stopping at the first failure. With p-values 0.010, 0.020 and 0.040, Holm rejects all three; Bonferroni would reject only the first.

**Transition →** Those are the metrics and the statistics. Now the benchmarks, grouped by metric.

## Slide 15 — Benchmarks scored by log-likelihood accuracy

*Part 2 · planned 1:00 · starts at 16:00*

**Say:**

Benchmarks that are scored by comparing the log-likelihood of given options — so metric acc or acc_norm. These are cheap, deterministic and usable on base models, which is why the classic leaderboard sets are all here: MMLU with 57 subjects, ARC, HellaSwag, WinoGrande, TruthfulQA, PIQA and BoolQ. The right column shows how our suites run them; for example the core suite uses the Open LLM Leaderboard v1 shot counts — 25-shot ARC, 10-shot HellaSwag, 5-shot WinoGrande. MMLU-Redux is a relabelled MMLU; which version you use changes the score by several points. GPQA is listed because many reports use it, but its data is gated on the Hub, so it is excluded offline. Note that log-likelihood scoring is impossible for thinking models and chat endpoints — that's why newer model cards report generative variants.

**Transition →** The second group needs the model to generate an answer that is extracted and compared.

## Slide 16 — Benchmarks scored by exact match / F1 after extraction

*Part 2 · planned 1:00 · starts at 17:00*

**Say:**

Generative benchmarks with exact match after extraction, or F1. GSM8K and MATH are the classic math sets; AIME problems are much harder and there are only 30 per year, so one problem is 3.3 points. BBH and MMLU-Pro are chain-of-thought versions of reasoning and knowledge tests. DROP uses F1 over answer spans; TriviaQA and Natural Questions test closed-book recall. SuperGPQA is a 2025 graduate-level set with 285 disciplines.

For every row the extraction rule is part of the definition — "#### 42" for GSM8K, "the answer is" for BBH, a final boxed expression for MATH. The settings column shows where our reproduction suites differ from lm-eval's defaults, for example BBH with stop "Q:" and 2,048 tokens instead of 1,024, and GSM8K with numbers compared as numbers.

**Transition →** The last group covers code execution, instruction following, judges and long context.

## Slide 17 — Benchmarks scored by execution, rules, judges and length

*Part 2 · planned 1:00 · starts at 18:00*

**Say:**

The remaining groups. Execution-based: HumanEval and MBPP, plus EvalPlus's stricter test sets, and LiveCodeBench, which takes problems from recent contests to resist contamination. All are scored by running the code in our sandbox; the code_sampled suite draws 64 samples per problem to estimate pass@1 to pass@64.

Rule-based instruction following: IFEval checks verifiable instructions such as "answer in fewer than 100 words"; IFBench is its 2025 successor.

Judge-scored: MT-Bench and SimpleQA are implemented with pinned protocols; Arena-Hard appears in published model cards but we do not run it.

Long context: RULER is synthetic and generated at chosen lengths; LongBench v2 uses realistic documents. And language modelling: WikiText perplexity and LAMBADA.

**Transition →** That completes part two. Part three shows how our own system implements all of this.

---

## Slide 18 — Part 3 — eval_project and eval_dashboard in detail

*Part 3 · planned 0:30 · starts at 19:00*

**Say:**

Part three is our own system. First the architecture: the overall picture, then evalkit's components and the dashboard's components. Second, what is distinctive compared with other evaluation frameworks. Third, a step-by-step guide to using it, with screenshots from the dashboard.

**Transition →** Here is the overall architecture.

## Slide 19 — System overview: from browser to model server

*Part 3 · planned 1:00 · starts at 19:30*

**Say:**

The big picture, left to right. Users work in the browser — the eval_dashboard web UI. The dashboard server is the only component that talks to MongoDB and to eval_project. To run an evaluation it starts evalkit's main.py as a child process. evalkit plans the tasks, loads data from the local data folder, and calls lm-evaluation-harness one task at a time; the harness sends requests to model servers — vLLM replicas with an OpenAI-compatible API — or runs a local Hugging Face model in-process. Results land in a job folder as plain files. The dashboard follows the run through progress events on standard output and imports each finished task into MongoDB. Separately, an analysis LLM — by default an open model served by vLLM, alternatively the Claude API — writes training reports and analyses from aggregated scores.

Two rules shape the design: eval_project is read-only for the dashboard, and everything runs offline.

**Transition →** Let's zoom into evalkit first.

## Slide 20 — evalkit: components and their roles

*Part 3 · planned 1:00 · starts at 20:30*

**Say:**

evalkit in ten components. The CLI, main.py, is the entry point for running, resuming, reporting and maintenance commands. Configuration lives in YAML: model profiles, suites, the dataset registry that pins each dataset to an exact revision, and the sandbox settings. The offline layer replaces the dataset and metric loaders so everything is served from the local data folder. The planner expands suites into leaf tasks and refuses impossible combinations before any request is sent. The runner calls lm-evaluation-harness once per leaf task with explicit document indices and a request cache. Backends handle vLLM replicas, local Hugging Face models and thinking-model details. The sandbox executes generated code. Judges implement MT-Bench and SimpleQA. Storage writes the job folder — job.json, per-document samples and metric rows. Reports and statistics compute run, compare, history and reference reports from storage alone. And progress events are single log lines that let other programs — our dashboard — follow a run.

**Transition →** Now the same view for the dashboard.

## Slide 21 — eval_dashboard: components and their roles

*Part 3 · planned 1:00 · starts at 21:30*

**Say:**

The dashboard in twelve components. The React UI with Ant Design and ECharts, in English and Japanese. The Express API with authentication. Socket.IO pushes live progress, results and alerts, so pages never poll. MongoDB stores profiles, suites, evaluations, per-task results, per-document samples, published scores and stored analyses. The runner spawns evalkit, queues runs, parses the progress events and tqdm bars, and resumes or cancels. The importer turns job folders into database records. The statistics module mirrors evalkit's rules exactly. Analysis provides the leaderboard, compare, trends and breakdowns; progress analyses a model across training checkpoints and raises checkpoint alerts. References import 40 published-score sources. The training report and AI analysis use the analysis LLM. And accounts with public or private visibility.

One detail worth highlighting at the bottom: on Windows, evalkit crashes if another process opens job.json at the moment it is replaced, so the dashboard never reads job.json of a live run; it rebuilds the state from progress events instead.

**Transition →** What makes this combination different from other frameworks?

## Slide 22 — What is distinctive compared with other frameworks

*Part 3 · planned 1:00 · starts at 22:30*

**Say:**

A careful comparison. The left column lists what our combination does; the middle shows lm-evaluation-harness used on its own, which we know well because evalkit wraps it; the right column is a general remark about other well-known frameworks — OpenCompass, HELM, OpenAI's simple-evals and Hugging Face's lighteval — based on their public descriptions, so please treat it as indicative rather than a feature audit.

The distinctive points are less about benchmarks — everyone has MMLU — and more about the workflow around them: datasets verified to run fully offline; per-document storage and diagnostics; significance-aware comparison with paired tests and Holm correction; tracking a model across training checkpoints with alerts and a written training report; comparing with about 720 published models using each source's own aggregation rule; and a multi-user, bilingual web interface with live progress. The trade-off is that we cover fewer benchmarks than the large frameworks and depend on lm-eval's task definitions.

**Transition →** Now, how to use it — step by step.

## Slide 23 — Use (1/4): set up, register a model, build a suite, start a run

*Part 3 · planned 1:00 · starts at 23:30*

**Say:**

Step one, setup. On Windows run scripts\setup.ps1 once — it downloads a portable Node and MongoDB into the project's tools folder — then scripts\dev.ps1 to start everything; on Ubuntu, setup.sh and start.sh. Open localhost 4000, create an account; the first account becomes administrator.

Step two, register a model: Models, New model. You fill in the backend, the server URL ending in /v1, the served model name, context length and decoding settings; the generated YAML is shown live, and the Check button calls the server.

Step three, build a suite: Test suites, then the editor — pick benchmarks, shot counts and optional limits.

Step four, New evaluation — the screenshot. Choose model and suite, full or partial documents, optionally a checkpoint label and training step, and press Create and start.

**Transition →** Once it runs, we follow it live and compare results.

## Slide 24 — Use (2/4): follow live, read results, compare runs

*Part 3 · planned 1:00 · starts at 24:30*

**Say:**

Step six: the evaluation page updates live — overall progress, the current dataset with its request counter, and the log. Results appear dataset by dataset as soon as each one finishes. The Results tab shows each benchmark with its 95 percent interval; Samples lets you read every scored document, which is where you find extraction failures; Breakdown and Performance show per-category scores and latency.

Step seven, Compare, in the screenshot: pick two or more evaluations; the first is the baseline. For each benchmark you get the difference, its interval and a verdict — better, worse, no clear difference — using exact McNemar when both runs scored the same documents, and Holm correction across benchmarks. Here two runs of the same model come out with zero better, zero worse, six the same: the differences are noise.

**Transition →** For a training team, the key page is model progress across checkpoints.

## Slide 25 — Use (3/4): model progress, alerts and the training report

*Part 3 · planned 1:00 · starts at 25:30*

**Say:**

Step ten: give each run a checkpoint label and training step — in the form or afterwards with the Checkpoints button. Model progress then orders the evaluations by step and shows the scores over checkpoints with the mean of the core benchmarks as a dashed line, a "What changed" chart that separates significant changes from noise, and automatic findings: improved, regressed, plateau, earlier checkpoint better, coverage gaps.

When a dashboard run completes, the server compares it with the previous checkpoint and pushes a notification if something changed significantly.

Then the training report: Generate report produces a document with a narrative written by the analysis LLM — by default an open model on our vLLM server — plus the measured data: stages, scores with intervals, significant changes and the comparison with published models. The overview page's training-overview table, bottom right, summarises every model's latest state.

**Transition →** The last usage step: comparing with published models, and importing command-line jobs.

## Slide 26 — Use (4/4): compare with published models, import jobs

*Part 3 · planned 1:00 · starts at 26:30*

**Say:**

Step fourteen: Reference, Compare with mine. Pick one of your evaluations and a published source; the page lists every benchmark your evaluation can be compared on, with your rank among published models, and an average over the benchmarks in view. Here, our Qwen3-4B-Base run against the Qwen3 technical report: average 67.7, rank 7 of 13 — the same average as the published Qwen3-4B-Base. Ranks are fair: for every published model, your score is recomputed with that model's source formula.

Step fifteen: each reference model has a drawer with background facts and similar models of the same size class.

Step sixteen: Import jobs. Jobs started from the command line appear there; import finished jobs and every analysis page works with them. If a job is still running, switch on "follow", which reads its status safely every 20 seconds.

**Transition →** That's our system. In the last part we look outward: how evaluation has evolved, and where the latest models stand.

---

## Slide 27 — Part 4 — Global trends and state-of-the-art results

*Part 4 · planned 0:30 · starts at 27:30*

**Say:**

Part four looks at the field. First, how model evaluation evolved and why benchmarks keep being replaced. Second, a summary of the published results of the latest models, organised by benchmark — tables and charts you can use as a quick reference. All numbers come from the published-score store of our dashboard, which records each source and setting. Third, the newest benchmarks themselves: what each one measures, and honestly, which of them our own system can run today and what it would take to run the rest.

**Transition →** First, the evolution.

## Slide 28 — Evolution of LLM evaluation

*Part 4 · planned 1:15 · starts at 28:00*

**Say:**

A short history. 2018 and 2019: GLUE and SuperGLUE — classification and reading tasks for fine-tuned models; they saturated within about a year. 2020 and 2021: MMLU measures broad knowledge in few-shot prompting; GSM8K, MATH and HumanEval bring reasoning and code; TruthfulQA, behaviour. 2022: BIG-bench and its hard subset BBH, chain-of-thought, and HELM's holistic, multi-metric view. 2023: the Open LLM Leaderboard standardises open-model comparison; MT-Bench and Chatbot Arena introduce judges and human preference; GPQA, IFEval and SWE-bench arrive. 2024: saturation and contamination push harder or fresher sets — MMLU-Pro, LiveCodeBench, Open LLM Leaderboard v2, SimpleQA, Arena-Hard. 2025: Humanity's Last Exam, SuperGPQA, live competition math like HMMT and AIME. And by the second half of 2026 the frontier launch tables are almost entirely agentic — Terminal-Bench 4.0, FrontierSWE, DeepSWE, AutomationBench, OSWorld and Agents' Last Exam, plus HLE with tools.

The trends below the timeline explain why: benchmarks saturate, data leaks, scoring moves to judges and preferences, and the frontier moves to long reasoning, long context and agents.

**Transition →** Let's see where the latest models stand — starting with a snapshot from a single source.

## Slide 29 — Frontier snapshot from one source (DeepSeek-V4 model card)

*Part 4 · planned 0:45 · starts at 29:15*

**Say:**

To start the state-of-the-art section with numbers that are comparable with each other, here is one table from a single source: the DeepSeek-V4 model card, which reports its own models and five frontier models under the same evaluation setup — reasoning effort as labelled. Columns: MMLU-Pro for knowledge, GPQA Diamond for graduate-level science, Humanity's Last Exam without tools, LiveCodeBench, SWE-bench Verified for agentic coding, HMMT February 2026 for competition math, and SimpleQA-Verified for factuality. A dash means the card does not report it.

Three observations: knowledge benchmarks like MMLU-Pro are close to saturation, 86 to 91; math competitions are near the ceiling too, 89 to 98; while HLE and SimpleQA-Verified still separate models widely, roughly 35 to 44 and 34 to 76.

**Transition →** Now benchmark by benchmark, across several sources — starting with MMLU-Pro.

## Slide 30 — MMLU-Pro: knowledge and reasoning (10 options)

*Part 4 · planned 0:45 · starts at 30:00*

**Say:**

MMLU-Pro across sources. The frontier models on the DeepSeek-V4 card are between 87 and 91. Among open-weight model cards, Gemma 4 31B reports 85.2 and Qwen3-235B-A22B-Thinking-2507 84.4. Llama 4 Maverick reports 80.5 at 0-shot. The small Qwen3-4B-Thinking-2507 reaches 74.0 — that is the size class we evaluate most often ourselves.

Caveat: different cards use different prompts and shot counts — the Llama card states 0-shot macro average, others do not state the setting — so differences of one or two points across sources are not meaningful.

**Transition →** Next, GPQA Diamond, the graduate-level science benchmark.

## Slide 31 — GPQA Diamond: graduate-level, Google-proof science

*Part 4 · planned 0:45 · starts at 30:45*

**Say:**

GPQA Diamond: 198 graduate-level science questions designed so that searching the web doesn't help. Frontier models report 90 to 94. Gemma 4 31B reports 84.3, gpt-oss-120b at high reasoning effort 80.1 without tools. The Qwen3-2507 cards label the benchmark just "GPQA"; I list them separately because the variant is not stated in our data. Llama 4 Maverick reports 69.8 at 0-shot.

Note how strongly reasoning mode matters: on the previous snapshot DeepSeek-V4-Pro scored 90.1 with maximal reasoning and 72.9 in non-thinking mode.

**Transition →** Math competitions next: AIME 2025.

## Slide 32 — AIME 2025: competition mathematics

*Part 4 · planned 0:45 · starts at 31:30*

**Say:**

AIME 2025 — 30 problems, so each problem is worth 3.3 points and differences of a few points are within noise. Reasoning models cluster around 88 to 93: o4-mini 92.7 and o3 88.9 as reported on the Qwen card, gpt-oss-120b at high effort 92.5 without tools, Qwen3-235B-Thinking-2507 92.3, the small gpt-oss-20b 91.7, DeepSeek-V3.2-Exp 89.3. Even the 4-billion-parameter Qwen3-4B-Thinking-2507 reaches 81.3.

Three caveats. With tools — a Python interpreter — gpt-oss reports up to 98.7, so tool use must be stated. Numbers for other vendors' models on the Qwen card are as reported by Qwen. And Gemma 4 reports AIME 2026 instead — 89.2 for the 31B model — which is a different problem set, so it is not in this chart.

**Transition →** Code: LiveCodeBench, where the problem window matters.

## Slide 33 — LiveCodeBench: the problem window matters

*Part 4 · planned 0:45 · starts at 32:15*

**Say:**

LiveCodeBench collects contest problems by date, so every report must say which window it used — and they differ. The chart shows only one consistent window: version 6, problems from February to May 2025, as reported on the Qwen3-2507 cards. There, Qwen3-235B-Thinking-2507 leads with 74.1, then Gemini 2.5 Pro 72.5 and o4-mini 71.8.

The bottom rows of the table come from other windows and are not comparable with the chart: the DeepSeek-V4 card reports 88 to 94 for frontier models without stating the window in our data, Gemma 4 reports 80.0 on "v6", DeepSeek-V3.1 74.8 on August 2024 to May 2025, and Llama 4 Maverick 43.4 on October 2024 to February 2025. Newer windows plus stronger models give higher numbers — a good illustration of why settings must be stated.

**Transition →** Finally two benchmarks that still separate frontier models: SWE-bench Verified and Humanity's Last Exam.

## Slide 34 — SWE-bench Verified and Humanity's Last Exam

*Part 4 · planned 0:45 · starts at 33:00*

**Say:**

Two benchmarks that still spread the frontier. SWE-bench Verified asks a model, inside an agent framework, to resolve real GitHub issues so that the repository's tests pass. The frontier on the DeepSeek-V4 card is around 80 percent; DeepSeek-V3.2-Exp reports 67.8, V3.1 in agent mode 66.0, and gpt-oss-120b 62.4. The agent scaffold differs between reports, which affects results.

Humanity's Last Exam is a set of very hard expert questions. Without tools, the best reported score is 44.4 for Gemini 3.1 Pro, around 40 for Claude Opus 4.6 and GPT-5.4, about 20 for the best open models from the Gemma and Qwen cards, and 14.9 for gpt-oss-120b. With tools — search and code — scores rise by roughly ten points or more, so again the setting must be stated.

**Transition →** Those were the 2025 and early-2026 cards. The newest models, released from September to November 2026, report something different.

## Slide 35 — The 2026 frontier: newest models, newest benchmarks

*Part 4 · planned 1:45 · starts at 33:45*

**Say:**

Now the newest models, released between September and November 2026: Claude Opus 5.5 in September, Gemini 4 Argon in October, Claude Fable 5.2 and Gemini 4 Hydrogen in November, and GPT-6 Astra, launched in September. These numbers come straight from the vendors' official launch pages and model cards, transcribed on the first of December into the dashboard's published-score store.

The first thing to notice is which benchmarks they report. The classic ones — MMLU-Pro, AIME, LiveCodeBench, SWE-bench Verified — are gone from the headline tables. What remains of the knowledge benchmarks is Humanity's Last Exam, now with tools, and GPQA Diamond, which only OpenAI still reports. Everything else is agentic: Terminal-Bench 4.0 and its science variant, FrontierSWE and DeepSWE for software engineering, AutomationBench for business workflows, and ARC-AGI-2 for abstract reasoning. That is the trend of 4.1 in its newest form.

The matrix shows each model's number on the benchmarks the vendors share. A star means the number comes from a competitor's table; a dash means none of these sources reports it. No model leads everything: Claude Fable 5.2 leads HLE with tools at 74.2 and Terminal-Bench-Science at 74.6; Claude Opus 5.5 leads Terminal-Bench 4.0 at 66.4; Gemini 4 Argon leads DeepSWE at 77.9; GPT-6 Astra leads GPQA Diamond at 96.0 and ARC-AGI-2 at 95.0. And the vendors don't even agree on rival numbers: GPT-6 Astra on Terminal-Bench 4.0 is 57.9 in OpenAI's table and 58.2 in Google's.

On the right, Gemini 4 Hydrogen's card uses yet another set — HLE-Diamond, Terminal-Bench 4.1, Agents' Last Exam v1.1 — against Claude Sonnet 5.5 and GPT-6.1 Terra. GPT-6.2, released on November 17, published only charts, so it has no transcribable numbers.

**Transition →** Two of these benchmarks as charts: Humanity's Last Exam with tools, and Terminal-Bench 4.0.

## Slide 36 — The 2026 frontier in charts: HLE with tools, Terminal-Bench 4.0

*Part 4 · planned 1:00 · starts at 35:30*

**Say:**

Two charts from the same data. On the left, Humanity's Last Exam with tools — search and code — pooled from the Anthropic and OpenAI launch tables and the earlier DeepSeek-V4 and gpt-oss cards. Claude Fable 5.2 leads with 74.2, followed by Claude Opus 5.5 at 67.7 and Claude Fable 5.1 at 65.6; GPT-6 Astra reports 57.2. Compare that with the no-tools numbers on slide 34, where the best model was at 44: tools add twenty to thirty points, which is why the setting must always be read first.

On the right, Terminal-Bench 4.0, the terminal-agent benchmark: Claude Opus 5.5 at 66.4, then GPT-6 Astra at 57.9 and Gemini 4 Argon at 57.4. The standard error reported by Anthropic is about two and a half points, so the gap between the second and fifth places is close to noise.

Neither benchmark can be run by our system today — HLE has no task and its data is gated, and Terminal-Bench needs an agent environment — as we'll see in 4.3.

**Transition →** These are the benchmarks today's model cards report. What exactly do they measure — and can we run them ourselves?

## Slide 37 — The latest benchmarks (1/2): knowledge, math, code, facts

*Part 4 · planned 1:15 · starts at 36:30*

**Say:**

Here are the benchmarks that current model cards report, with what each measures. First the "classic" families, in their newest, harder form.

Humanity's Last Exam, from early 2025: about 2,500 expert-written questions across many fields, some with images, built so that it would not saturate quickly — the best models are still below fifty percent without tools. SuperGPQA, also 2025: over twenty-six thousand graduate-level multiple-choice questions in 285 disciplines, far broader than GPQA. GPQA Diamond: the 198 hardest "Google-proof" science questions. MMLU-Pro and MMLU-Redux are the two repairs of MMLU: ten options instead of four with more reasoning, and a re-annotation that removes wrong answer keys.

For math, the trend is fresh competitions: AIME 2025 and HMMT February 2025, thirty problems each, used because older sets leaked into training data. For code, LiveCodeBench collects contest problems by date, so a model can be tested only on problems published after its training cut-off. And SimpleQA measures short factual answers, graded correct, incorrect or not attempted — so a model that abstains is better than one that guesses wrong; SimpleQA Verified is a cleaned 1,000-question version.

**Transition →** The second group is newer still: agents, tools, instructions, long context and judges.

## Slide 38 — The latest benchmarks (2/2): agents, tools, context

*Part 4 · planned 1:15 · starts at 37:45*

**Say:**

The second group is where evaluation is moving.

Agentic coding: SWE-bench Verified gives the model a real GitHub repository and an issue; inside an agent scaffold it must produce a patch that makes the repository's tests pass. SWE-bench Pro, from 2025, is a harder, more contamination-resistant successor. Terminal-Bench tests tasks done in a real shell.

Tool use: BFCL, the Berkeley function-calling leaderboard, checks whether the model calls functions with the right arguments, in version 3 over several turns; τ²-bench simulates a customer-service conversation where both the agent and a simulated user act on a shared environment. BrowseComp asks for facts that can only be found by browsing the web persistently.

Instruction following: IFEval checks verifiable format constraints; IFBench adds fifty-eight new, unseen constraint types to test generalisation. Arena-Hard version 2 takes hard real-user prompts and lets a strong judge model compare the answer with a baseline's. Long context: LongBench v2, RULER and MRCR test understanding, retrieval and multi-round reference resolution at 128K to a million tokens. And for vision-language models, MMMU and MMMU-Pro ask college-level questions about charts and diagrams.

What these have in common: many need an environment, tools or a judge — not just a question and an answer key.

**Transition →** So which of these can our system run?

## Slide 39 — Can our system run them?

*Part 4 · planned 1:30 · starts at 39:00*

**Say:**

Here is the honest answer, checked against our dataset catalog, eval_project's task folder and its suites.

On the left, what runs today, offline, with the data on disk: MMLU-Pro and MMLU-Redux 2.0, SuperGPQA, AIME 2024 and 2025, HMMT February and November 2025, MATH-500, LiveCodeBench version 6 — the February-to-May 2025 window, 131 problems, executed in our sandbox — IFEval and IFBench, SimpleQA and MT-Bench, long context with LongBench v2, RULER and BABILong, and BBH, MuSR and CRUXEval. Most of these are in the Qwen-report and Qwen3.5-card suites, which reproduce published settings. The two with an asterisk are graded by a judge model running locally — the scoring procedure is the official one, but the judge is not the vendors' frontier judge, so compare with care.

In the middle, benchmarks where the task definition exists but the data is missing: GPQA is gated on Hugging Face and was never downloaded; the twenty vision tasks of the Qwen3.5 card — MMMU, MMMU-Pro, MathVista and more — are defined, but their images must be downloaded first; and the 2026 competitions need their new problem sets.

On the right, what we cannot run today: Humanity's Last Exam has no task yet; Arena-Hard needs pairwise judging; MRCR isn't implemented; and the agentic families — SWE-bench and Terminal-Bench, multi-turn tool calling like BFCL and τ²-bench, and browsing like BrowseComp — need environments or internet access that our offline, single-turn design does not provide. That includes almost everything the 2026 launch tables lead with: FrontierSWE, DeepSWE, Terminal-Bench 4.0, AutomationBench, Agents' Last Exam and OSWorld are all agent or computer-use benchmarks, and ARC-AGI-2 is not implemented. Only GPQA Diamond, which the GPT-6 Astra table still reports, is within reach — once its gated data is downloaded. For those, the dashboard shows the published numbers instead.

**Transition →** What would it take to close those gaps?

## Slide 40 — Closing the gaps: what it would take

*Part 4 · planned 1:15 · starts at 40:30*

**Say:**

For each gap, what it would take — ordered by effort.

Low effort: data. GPQA needs an access request on Hugging Face; the vision tasks and the 2026 competitions need their datasets downloaded on a connected machine and copied into eval_project's data folder. The task definitions exist, or are a few lines of YAML following the AIME and HMMT tasks.

Medium effort: new tasks with a grader. Humanity's Last Exam's text questions could be a generation task with exact-match answers plus a judge for free-form ones — the data is gated as well. MRCR is a task definition over its published conversations. Arena-Hard version 2 needs pairwise judging; evalkit already runs local judge models, but the official benchmark uses a frontier judge, so our numbers would be for internal comparison only.

High effort: agents. Multi-turn tool calling needs a tool loop through the chat API with simulated environments and users. Agentic coding needs a Docker image per task, an agent scaffold and runs of many minutes per problem — our sandbox only executes short programs against unit tests.

And out of scope by design: browsing benchmarks need the internet, which contradicts the offline principle. For those, published numbers are the right tool.

**Transition →** Let me close with the key takeaways.

---

## Slide 41 — Key takeaways · Questions

*Closing · planned 1:00 · starts at 41:45*

**Say:**

To summarise. One: evaluation exists to support decisions — checkpoint selection, regression detection, comparison, release — so every number needs its precision, its settings and its evidence. Two: most problems are silent: templates, extraction, sample size and aggregation change scores without any error message; store every document and look at it. Three: compare like with like — paired tests on identical documents, Holm across benchmarks, and published numbers only when the setting matches. Four: our system packages this — evalkit for offline, reproducible runs, eval_dashboard for live progress, significance-aware comparison, training progress and published-model comparison. Five: the field moves fast; knowledge benchmarks are saturating and reasoning mode, tools and problem windows dominate today's numbers, so always read the setting before the score.

Thank you — I'm happy to take questions. The companion technical notes and the full lecture script are in docs/lecture.

*End of script — total planned time 42:45.*
