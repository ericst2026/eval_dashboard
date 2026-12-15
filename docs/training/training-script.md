# Training script — eval_project and eval_dashboard

Spoken commentary for the training deck `eval-training.pptx` (users and developers): 17 slides, planned length **28:15** (about 3,003 words of commentary, ≈ 150 words per minute). The text below is identical to the speaker notes in the deck. For every slide: number and title, planned time and start time, what to say, and the transition to the next slide. Details behind every slide are in the user guide and developer guide (`/docs`).

## Timing overview

| Part | Slides | Time |
|---|---|---|
| Introduction | 1–2 | 1:45 |
| Part 1 | 3–5 | 5:00 |
| Part 2 | 6–12 | 12:30 |
| Part 3 | 13–16 | 7:30 |
| Wrap-up | 17–17 | 1:30 |
| **Total** | 1–17 | **28:15** |

Delivery tips: lead with the slide title — it is the message — then the details. In Part 2, showing the live dashboard instead of the screenshots works well if a test server is available (never the production database). Users may leave after slide 12; Part 3 is for developers and operators. Leave the remaining time for questions.

---

## Slide 1 — eval_project and eval_dashboard

*Introduction · planned 0:45 · starts at 0:00*

**Say:**

Welcome, everyone. This session is a practical introduction to our two evaluation projects: eval_project — the Python toolkit we call evalkit — and eval_dashboard, the web application built on top of it.

We have about thirty minutes, in three parts. First, what the two projects are and how they fit together. Second, the main part: how to use the dashboard, from registering a model to comparing your results with published models. Third, for the developers and the people who will operate the system: the architecture, how to extend it, and how to run it on Windows, Ubuntu, Docker or a machine without internet.

You don't need to remember every detail. Everything I show is in the documentation, and I will point to it at the end.

**Transition →** Let me start with what you should be able to do after these thirty minutes.

## Slide 2 — After this session you can…

*Introduction · planned 1:00 · starts at 0:45*

**Say:**

Here is the goal of the session, in four concrete abilities.

One: run an evaluation end to end — pick a model and a test suite, start it, and follow it live.

Two: read the result correctly — the scores with their confidence intervals, the individual samples when a number looks strange — and compare it: against our other models and checkpoints, and against the scores that model vendors publish.

Three — this is mostly for developers — extend the system: add a model, a benchmark task, a test suite or a table of published scores.

Four — for whoever runs the system — operate it: start it on Windows, Ubuntu or Docker, move it to an offline machine, and back up and restore the data.

The first two are for everyone; three and four are for the people who maintain it. Users can relax a little during part three.

**Transition →** Before the dashboard, let's see how the two projects divide the work.

---

## Slide 3 — evalkit measures; the dashboard runs, stores and explains

*Part 1 · planned 1:45 · starts at 1:45*

**Say:**

This slide is the most important picture of the session.

On the right is eval_project, which we usually call evalkit. It is a Python toolkit around a pinned, vendored copy of lm-evaluation-harness — the standard open-source harness. evalkit adds what we need on top: model profiles, test suites, offline datasets, our own tasks, code execution in a sandbox, and reports. You can use it entirely from the command line. Its result is a job folder under outputs/jobs with all scores and every sample.

On the left is eval_dashboard: a web application with a MongoDB database. It does not compute any scores itself. When you start an evaluation, the dashboard writes the configuration, starts evalkit as a separate Python process, follows its progress live, and when the job finishes it imports the results into the database. Everything after that — comparisons, leaderboards, checkpoint tracking, published reference scores — happens in the dashboard.

Two rules follow from this split. First, a number in the dashboard is always an evalkit number; if you want to know how a metric is computed, the answer is in eval_project. Second, the dashboard treats eval_project as read-only: it reads its configs, tasks and data but writes its own outputs elsewhere, so both can be updated independently.

At the bottom: the model itself is never inside either project. It runs on a model server — vLLM in production, or a built-in mock server for testing — and evalkit talks to it over the OpenAI-compatible HTTP API.

**Transition →** Let's open eval_project and see what is inside.

## Slide 4 — Inside eval_project

*Part 1 · planned 1:45 · starts at 3:30*

**Say:**

Here is eval_project as a map. Developers will spend time in these folders; users should at least know they exist.

configs/models holds one YAML file per model profile: which server, which served model name, which endpoint, whether to apply the chat template. configs/suites holds the test suites — twenty-six of them, from smoke, a one-minute plumbing test, up to all, and suites that reproduce the Qwen technical reports.

tasks holds our own task definitions, on top of the hundreds of tasks lm-eval already ships. data is what makes everything work offline: converted datasets, Hugging Face snapshots, raw files, and the tokenizers. wheels has every Python package for Windows and Linux, so the environment installs without internet. And lm-evaluation-harness is the vendored harness itself — pinned at 0.4.13 with only two marked edits.

On the right, the command line. run starts or resumes a job; jobs lists them; report builds Markdown and HTML reports; check-data audits the local datasets against the tasks; mock-server starts the fake vLLM server used for tests. The command at the bottom is the one the dashboard runs for you — so anything the dashboard does, you can reproduce from a terminal.

**Transition →** Four concepts appear everywhere in both projects — let me define them once.

## Slide 5 — Four concepts: model × suite → job → results

*Part 1 · planned 1:30 · starts at 5:15*

**Say:**

Four words you'll hear all the time.

A model profile describes how to reach a model, not the weights: the server URL, the served model name, whether to use the completions or the chat endpoint, the chat template and the tokenizer. Log-likelihood tasks — multiple choice, perplexity — need the completions endpoint with log-probabilities; chat endpoints can only do generation tasks.

A task, or dataset, is one benchmark: its data, the prompt format and the metric. Every task has a request type: LL for log-likelihood, GEN for generation, PPL for perplexity, and EXEC for code that is executed and tested.

A test suite is a named list of tasks with their settings — number of few-shot examples, a limit for quick runs.

And an evaluation — evalkit calls it a job — is one model run on one suite. It produces a score per task with a 95 % confidence interval, and every individual sample, so you can always look at the actual questions and answers.

Keep this picture in mind; the dashboard menu follows exactly this order.

**Transition →** Now let's open the dashboard.

---

## Slide 6 — The dashboard at a glance

*Part 2 · planned 1:30 · starts at 6:45*

**Say:**

This is the overview page — what you see after signing in. The menu on the left follows the workflow we just described, in four groups.

Configure: Models, Datasets and Test suites. Evaluate: New evaluation, the list of Evaluations, and — for administrators — Import jobs, which brings in jobs that were run with evalkit from the command line. Analyze: Leaderboard, Compare, Model progress for training checkpoints, Benchmark view and Trends. And Reference: the published scores of other models.

The overview itself shows what is running and queued, the latest evaluations, and the counts — here 13 models, 81 datasets in use, and about nine hundred task results.

A few things about accounts. The first account created becomes the administrator. Every model and evaluation is either private or public: private ones are visible only to you and the administrators. And the interface is available in English and Japanese — the switch is at the top.

**Transition →** Step one of the workflow: register a model.

## Slide 7 — Step 1 — Register a model

*Part 2 · planned 1:30 · starts at 8:15*

**Say:**

Models page. There are two ways to get a model in.

Sync from project reads every profile in eval_project's configs/models folder — that is how the thirteen standard profiles arrive. Or New model, which creates a profile in the dashboard only.

The important fields: the backend — vllm for a real server; one or more base URLs, one per replica, and requests are spread across them; the served model name exactly as vLLM reports it; and the endpoint. Remember the rule: completions supports every task type, chat supports only generation. For an instruct model, switch on the chat template. The tokenizer is taken from eval_project's data/tokenizers by the served name, so it works offline.

Then press Check. It calls the server, shows whether it is reachable and which models it serves — this catches the most common mistakes, a wrong URL or a wrong served name, before you waste an evaluation on it.

For quick tests there is the mock model — a fake server that answers instantly. Use it to test a new suite before using GPU time.

**Transition →** Step two: what to evaluate it on — datasets and suites.

## Slide 8 — Step 2 — Datasets and test suites

*Part 2 · planned 1:30 · starts at 9:45*

**Say:**

Datasets. The dashboard builds a catalog of every task evalkit can run — about 1,400 candidates — and verifies each one offline: does the data load, how many documents are there. The status column tells you the result: runnable, partial when some subtasks are missing, or unavailable. 81 are currently in use by suites.

You can add your own data with Load JSON: a small JSON file with questions and answers becomes a task. The format is in the user guide.

Test suites are named lists of tasks. In the suite editor you pick datasets and set the number of few-shot examples and an optional limit per task. Suites that come from eval_project can be adjusted too — the change lives in the dashboard, the file in eval_project is never touched, and Restore brings back the file's settings. Your own suites live only in the dashboard.

Practical advice: if a suite contains a dataset that is unavailable — for example GPQA, which is not in our offline data — the run still works; that task is just reported as unavailable. Check the status column before you plan a comparison around a specific benchmark.

**Transition →** Step three: start the evaluation.

## Slide 9 — Step 3 — Run an evaluation

*Part 2 · planned 2:00 · starts at 11:15*

**Say:**

New evaluation. Pick a model and a test suite, give the run a name. Two fields matter for training work: checkpoint or training stage, and training step. Fill them in for every checkpoint you evaluate — Model progress uses them to draw the training curve.

Documents lets you run on a subset: a number like 200, or a fraction like 0.1 of every task. Use it for a fast first look, but remember that a small sample has a wide confidence interval. Advanced holds the sampling seed, the bootstrap iterations for confidence intervals, and notes.

Then Create and start. Behind the scenes the dashboard writes the YAML files, starts evalkit as a separate Python process, and streams its progress over a websocket — you see each task start and finish, with the log, live. Runs are queued: by default one runs at a time and the others wait as Pending. You can cancel a run; a cancelled or failed run can be resumed.

When the job finishes, its results are imported into the database automatically, and the evaluation becomes Completed. The diagram on the bottom shows the whole path in one line.

**Transition →** The run is done — how do we read the result?

## Slide 10 — Step 4 — Read the results

*Part 2 · planned 2:00 · starts at 13:15*

**Say:**

This is the Results tab of a completed evaluation: Qwen3-4B base on the Qwen3 base-report suite.

Each benchmark gets one headline score, the metric it uses, and — important — a 95 % confidence interval, shown as the error bar in the chart and the plus-minus column in the table. The interval depends on the number of documents: a few hundred documents give an interval of several points. Two scores whose intervals overlap heavily are not reliably different.

The other tabs: Samples shows every single question with the prompt, the model's output, the extracted answer and the score — this is where you go when a number looks wrong. Breakdown shows the subtasks, for example the 57 subjects of MMLU. Performance shows speed and token counts. Log and Configuration show exactly what was run.

And one feature that matters for fair comparisons: if a benchmark result is wrong — for example the answer extraction failed for this model — you can select it and remove it from the evaluation. It is excluded from every comparison and leaderboard, and you can restore it later. Nothing is deleted.

**Transition →** One evaluation is rarely the question — usually we compare.

## Slide 11 — Step 5 — Compare models and track checkpoints

*Part 2 · planned 2:00 · starts at 15:15*

**Say:**

Three analysis pages answer three different questions.

Leaderboard — which model is best on this suite? Rows are benchmarks, columns are models, the latest completed run of each model, with mean and rank at the top and the chart next to it.

Compare — is model B really better than model A? Pick two or more evaluations; the first is the baseline. Where both runs scored the same documents, the dashboard uses a paired test — exact McNemar — which is much more sensitive than comparing two averages, and it marks each difference as significant or not. This is the page for "did my change help".

Model progress — how is training going? It shows every benchmark over the checkpoints of one model, in training order, using the checkpoint and step you entered. It flags significant regressions automatically, and it can draft a written training report with a language model — the one configured under Settings, our vLLM server.

Benchmark view and Trends complete the set: one benchmark across all models, and scores over time with regression alerts.

**Transition →** Our own models are half the picture. How do we compare with published models?

## Slide 12 — Step 6 — Compare with published models

*Part 2 · planned 2:00 · starts at 17:15*

**Say:**

The Reference section answers: where does our model stand against what others publish?

The dashboard holds published scores from 33 tables — model cards and technical reports of Qwen, Llama, Gemma, DeepSeek, Mistral, Phi and others — plus the Open LLM Leaderboard and the EvalPlus code leaderboard. Together about seven hundred models. Each published benchmark is mapped to our own benchmark entries, so they can be lined up.

Compare with mine: choose one of your evaluations. For every benchmark in it, you see your score and your rank among all published models that report that benchmark, and an overall average rank among the models that cover all of your benchmarks, so a higher average always means a higher place. Reference models has a page per model with its dossier — organisation, release date, architecture, training data — and similar models.

One caution, and please take it seriously: published numbers come from different settings — different few-shot counts, prompts, chain-of-thought, sometimes tools. The page shows the setting and warns when a field is small, but treat the rank as an indication, not a proof. For a decision, run the competitor yourself under identical settings.

**Transition →** That completes the user part. Now, for developers: how is it built?

---

## Slide 13 — Architecture

*Part 3 · planned 2:00 · starts at 19:15*

**Say:**

The architecture in one picture.

The browser runs a React 18 application with the Ant Design components and ECharts for charts, in English or Japanese. It talks to the server over a REST API and over Socket.IO for live progress.

The server is Node 22 with Express. Routes are thin; the logic is in services: the runner starts and queues evalkit processes; the importer reads finished job folders; progress interprets evalkit's progress events; references handles the published scores; llm talks to the analysis model. Data is stored in MongoDB through Mongoose — evaluations, task results, entry results, samples, models, suites, users.

For anything that needs Python, the server starts small bridge scripts in server/python: run_evalkit for runs, verify_datasets and export_catalog for the dataset catalog, inspect_dataset for one task. They import evalkit, which calls lm-eval, which calls the model server.

Runtime files — job folders, logs, generated YAML, the catalog — live in the dashboard's runtime folder, never in eval_project. Two design rules worth knowing: every Python process runs with Hugging Face in offline mode, and the dashboard never reads a running job's files, because Windows can catch them half-written.

**Transition →** Where do you make a change when you want to add something?

## Slide 14 — Extending: where each change goes

*Part 3 · planned 2:00 · starts at 21:15*

**Say:**

This table is the most practical slide for developers: for the common changes, where to make them.

A new model: a YAML file in eval_project's configs/models — then Sync from project — or the New model form in the dashboard.

A new benchmark task: that belongs in eval_project, not the dashboard. Add the task YAML under tasks, put the data under data so it works offline, and check it with python main.py check-data. Then in the dashboard press Verify on the Datasets page and the task appears in the catalog.

A new suite: the Test suites page, or a YAML in configs/suites if it should be shared through eval_project.

New published scores: a YAML table in eval_dashboard's references folder, with a mapping from each published benchmark name to our entries. The developer guide documents the mapping rules.

A new UI text: wrap it in the t function, add the Japanese translation in the dictionary, and run npm run i18n:check — it fails if a key is untranslated.

And server features: a route plus a service, with a test in server/test — the suite runs with node --test.

**Transition →** And the daily development loop?

## Slide 15 — Development workflow

*Part 3 · planned 1:30 · starts at 23:15*

**Say:**

The development loop.

The repository has five main folders: client for the React app, server for the API with its Python bridges and scripts, docs for the documentation site, references for the published score tables, and scripts for setup and maintenance.

On Windows, setup.ps1 installs portable Node and MongoDB into .tools once; dev.ps1 starts MongoDB, the API on port 4000 and the Vite dev server on 5173 with hot reload. On Ubuntu the same scripts exist with .sh.

Before you hand in a change: npm test runs the server tests — fourteen today — and npm run i18n:check the translations. If you changed the documentation, rebuild the search index.

And one rule that has saved us more than once: never test against the real database. Copy it into a test database and start a second server on another port with that database. The developer guide shows how.

**Transition →** Finally: running the system, wherever it has to run.

## Slide 16 — Running it anywhere — and keeping the data safe

*Part 3 · planned 2:00 · starts at 24:45*

**Say:**

The system runs in four ways, all documented and tested.

Windows is how we develop: portable Node and MongoDB 4.4 inside the project folder, nothing installed system-wide.

Ubuntu: setup.sh installs Node and MongoDB 8 locally, also inside the folder. Tested on Ubuntu 24.04.

Docker: one command, docker compose up -d, starts MongoDB and the dashboard — the image contains eval_project's Python environment too, so evaluations run inside the container. An optional profile adds a vLLM server for machines with an NVIDIA GPU.

Offline: everything needed is inside the two project folders — tools, an npm package cache, Python wheels, datasets, the Docker images. We tested every path with the network physically removed. On a new machine, run offline-check; it lists anything missing.

And backups: one command creates a verified backup of the database and the job folders; restore takes a safety backup first. Please take a backup before upgrades or large clean-ups, and copy backups to another disk.

**Transition →** Let me finish with what to do next.

---

## Slide 17 — Try it yourself — and where to find help

*Wrap-up · planned 1:30 · starts at 26:45*

**Say:**

To make this stick, three exercises, each a few minutes.

First, run the smoke suite on the mock model. It takes about a minute and touches every request type — if it works, your setup works.

Second, evaluate a real model on a small suite with a limit — for example the code suite with 0.1 of each task — and open the Samples tab to read a few actual answers.

Third, take that evaluation to Compare with mine and see where it ranks — and look at the settings column before you believe the rank.

For help: the documentation site is served by the dashboard itself under /docs, with a user guide and a developer guide, and a search box. There is also the longer lecture on evaluation methods and metrics, the benchmark papers, and eval_project's own documentation in its doc folder.

That's it — thank you. Questions?

*End of script — total planned time 28:15.*
