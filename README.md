# eval_dashboard

A web platform for **eval_project** (evalkit, an offline LLM evaluation tool built on lm-evaluation-harness).
Configure models and test suites in the browser, start evaluations, follow them live, keep every
result in MongoDB, analyse them with proper statistics, track a model across training checkpoints and
get an AI-written progress review — in English or Japanese.

**Documentation site:** open `docs/site/index.html` in a browser, or http://localhost:4000/docs/ while the server runs
(user guide with screenshots, developer guide with a codebase tour, request flows and how-to recipes, search, light/dark).
The same content as Markdown: [User Guide](docs/USER_GUIDE.md) · [Developer Guide](docs/DEVELOPER_GUIDE.md).
After editing `docs/site/*.html`, rebuild the search index with `python scripts/build-docs-index.py`.

Stack: **MongoDB 4.4 · Express · React 18 + Ant Design 5 · Node.js 22**, Socket.IO for live updates,
ECharts for charts, `@anthropic-ai/sdk` (optional analysis LLM).

## Features

* **Model profiles** — import eval_project's `configs/models`, add and edit profiles with a live YAML
  preview and evalkit's validation, check that the servers answer.
* **Datasets** — every task, group and tag eval_project can really run here (verified by building each
  task offline). Datasets used by your test suites are **in use**; the rest are **candidates** you can
  add with *Add datasets*.
* **Test suites** — datasets with few-shot counts, document limits and generation settings; project
  suites imported as-is.
* **Evaluations** — start `main.py` runs (queue, stop, resume, run again), live progress and log over
  Socket.IO, results imported after each dataset, CLI jobs importable. Each evaluation can carry a
  **checkpoint** (label + training step).
* **Results** — headline scores with 95% intervals, every sample, category breakdowns, performance.
* **Analysis** — Leaderboard, Compare (paired exact McNemar, Holm), **Model progress** (one model across
  its checkpoints: chart, “What changed”, rule-based findings, score table), **Benchmark view** (one
  benchmark across all models), **Training overview** (every model's first → latest, trend, state),
  Trends & regressions.
* **Checkpoint alerts** — when a dashboard run completes, a notification shows what changed
  significantly since the model's previous checkpoint.
* **AI analysis** — an administrator configures an analysis LLM on the Settings page (sidebar → Manage) (Claude via the
  Anthropic API, or any OpenAI-compatible server such as your vLLM); *Analyze with AI* writes a progress
  review with next steps. API keys stay in `.env`; only the variable name is stored.
* **Reference section** — published scores of about 720 models (Open LLM Leaderboard v1 / v2, model
  cards, technical reports, uploads) to compare your runs with.
* **Accounts** — sign-in (also through an external OpenID Connect account service); the first account
  is the administrator; new accounts wait for an administrator's **approval**; per-user permissions;
  models are public or private and their evaluations follow them.
* **Run queue** — administrators set how many evaluations run at once (default 3), pause and reorder the
  queue; runs keep going when the server restarts and are followed again; a supervisor restarts the
  server after a crash (`runtime/logs/server.log`).
* **Analysis report** — per evaluation: scores against reference levels per domain, weakest subjects,
  setup problems and what to train next, optionally explained by a teacher LLM.
* **Automatic reference updates** — published scores of the latest models are imported again on a
  schedule or when a model-card table is added, with a change log.
* **Trash** — every delete checks what depends on the item and moves it to the Trash (restorable).
* **Datasets background** — authors, paper, subjects, the settings the benchmark's authors use next to
  this project's, samples per subject and the models evaluated on each dataset.
* **English / 日本語** — the whole UI, including the findings, per browser.

## Quick start

```powershell
.\scripts\setup.ps1        # once: portable Node 22.23.5 + MongoDB 4.4.32 into .tools/ (checksums verified), npm install, .env
.\scripts\dev.ps1          # MongoDB + API (http://localhost:4000) + UI dev server (http://localhost:5173)
```

Then create the first account (it becomes the administrator) and follow
[A first evaluation in five minutes](docs/USER_GUIDE.md#3-a-first-evaluation-in-five-minutes) on the mock model.

Production-style: `npm --prefix client run build`, then `npm --prefix server start` serves the UI at
http://localhost:4000.

Checks: `npm --prefix server test` (13 unit tests), `npm --prefix client run i18n:check` (translations),
`npm --prefix client run build`.

Requirements on the machine: the Python 3.12 that runs eval_project (with lm_eval installed). Set
`PYTHON` in `.env` if `python` is not that interpreter. All settings: `.env.example`. For AI analysis with
Claude, add `ANTHROPIC_API_KEY=…` (or another variable name you enter on the Settings page) to `.env` and restart.

```text
eval_dashboard/
  server/            Express API, Socket.IO, runner (spawns main.py), importer, analysis, progress, LLM
    python/          small bridges into eval_project (run, export / verify / inspect datasets)
  client/            React + antd single-page app (Vite), i18n dictionaries in src/i18n/
  datasets/          your dataset JSON files (auto-loaded)
  references/        published-score tables from model cards (generated)
  docs/              documentation site (site/) and Markdown guides
  scripts/           setup / start helpers (PowerShell), docs and reference-table builders
  .tools/            portable Node 22 + MongoDB 4.4 (scripts/setup.ps1)
  runtime/           MongoDB data, generated YAML, logs, evalkit job outputs   (not in git)
```

### Ubuntu (Linux)

```sh
scripts/setup.sh    # once: Node 22 + MongoDB 8.0 into .tools/linux, npm install, UI build, .env
scripts/start.sh    # http://localhost:4000
```

Set `PYTHON` (eval_project's Python) and `EVAL_PROJECT` in `.env`. Moving data from Windows:
`npm --prefix server run db:export` / `db:import` (see the developer guide, "Setup on Ubuntu").

### Stop / start everything

`scripts\stop-services.ps1` (e.g. before copying the folder for a backup) and `scripts\start-services.ps1`
(background MongoDB + server, plus the Docker stack); details: developer guide, "Stopping and starting all services".

### Launch checklist

On a new or moved computer: `node scripts/offline-check.mjs`, `npm --prefix server test`, an end-to-end
test evaluation on a copy of the database (`npm --prefix server run db:copy-test`, then `run e2e` against a
second server) - details: developer guide, "Launch checklist".

### Backup

```sh
npm --prefix server run db:backup -- --files     # database + runtime files -> runtime/backups/
npm --prefix server run db:restore -- ../runtime/backups/<folder> --files --yes   # server stopped
```

Details: developer guide, "Backup and restore".

### Offline

Everything needed is in the two project folders (tools in `.tools/`, npm cache, wheels and data in
eval_project). Check a machine with `node scripts/offline-check.mjs`; details: developer guide,
"Working offline".

### Docker

```sh
docker compose up -d --build     # MongoDB + dashboard (incl. eval_project's Python env) -> http://localhost:4000
```

eval_project is expected next to eval_dashboard (`EVAL_PROJECT_DIR` to change it); settings template
`docker/compose.env.example`; optional vLLM container: `docker compose --profile gpu up -d`.
Full guide: developer guide, "Running with Docker".

## Lecture and background material

* **Lecture v2 on the projects** - `docs/projects-lecture/eval-projects-lecture-v2.pptx` (56 slides,
  ~65 min: purpose and scope, structure, benchmarks and metrics, execution workflow, analysis, state
  of the art with a table and chart per benchmark) and the per-slide script
  `docs/projects-lecture/lecture-script.html` (served under `/projects-lecture/`). Rebuild with
  `build/sota.py`, `build/build-lecture.js` + `scripts/office-equations/inject_equations.py`,
  `build/build-script.py`. Formulas in both lecture decks are native Office equations (OMML):
  `scripts/office-equations/` (developer guide, "Formulas as Office equations").
* **Training session** - `docs/training/eval-training.pptx` (17 slides, ~30 min, users and
  developers: the two projects, the dashboard workflow in six steps, architecture, extending,
  running and backups) and the per-slide script `docs/training/training-script.html` (served under
  `/training/`). Rebuild with `docs/training/build/build-training.js` + `build-script.py`.
* **Lecture** - `docs/lecture/llm-evaluation-lecture.pptx` (41 slides, ~43 min: evaluation overview,
  metrics and benchmarks, eval_project / eval_dashboard, trends and state-of-the-art results), the
  per-slide script `docs/lecture/lecture-script.html` and the technical notes
  `docs/lecture/technical-notes.html`.
* **Benchmark papers** - `docs/papers/index.html` (72 PDFs for the benchmarks of the suites).

## How it works with eval_project

eval_project is **not modified**. The dashboard only reads its configs, data and job folders, and runs
its `main.py`:

| Dashboard | eval_project |
|---|---|
| Models / Test suites | `configs/models/*.yaml`, `configs/suites/*.yaml` imported at first start. Edits and new items live in MongoDB. |
| Datasets | `server/python/export_catalog.py` (+ `verify_datasets.py`) asks evalkit/lm-eval which tasks can run from the local `data/`. |
| Start | Model and suite are written as YAML to `runtime/configs/<kind>/<name>__<sha>.yaml` (nothing is written when an identical file exists), then `python server/python/run_evalkit.py <eval_project> run --model <yaml> --suite <yaml> ...`. |
| Live progress | evalkit prints `EVALKIT_PROGRESS {json}` lines; the backend parses them and pushes progress over Socket.IO. |
| Results | Each finished dataset's `result.json` and `samples.jsonl` are imported right after its `task_done`. |
| Import jobs | Existing `outputs/jobs/<job_id>` folders become evaluations with all results. |

`EVALKIT_OUTPUT_DIR` (`.env`) decides where evalkit stores dashboard jobs: by default `runtime/outputs/`
inside eval_dashboard, so nothing is written into eval_project.

**Windows file-locking:** evalkit replaces `job.json` atomically; on Windows that fails if another process
has the file open, which crashes the run. The dashboard never reads `job.json` of its own running jobs,
and reads followed jobs only after the file has been quiet for 5 seconds. Prefer importing finished jobs.
Details: [Developer Guide → job.json](docs/DEVELOPER_GUIDE.md#why-the-runner-never-reads-jobjson-of-its-own-runs).

## API (selection)

```text
GET  /api/system                         versions, paths, python check
GET  /api/models | POST | PUT /:id | POST /:id/duplicate | /:id/reset | /:id/check | /import-project
GET  /api/datasets?inventory=active|pending&kind&status&… | POST /inventory {names, action?} | POST /sync | /upload | /:name/inspect
GET  /api/suites | POST | PUT /:id | POST /preview | /import-project
GET  /api/evaluations | POST {model, suite, options, checkpoint, start} | PATCH /:id {name, notes, checkpoint}
POST /api/evaluations/:id/start | /resume | /cancel | /rerun
GET  /api/evaluations/:id/results | /samples | /log | /yaml | /export?format=csv|json
GET  /api/analysis/overview | leaderboard | compare?ids= | history?model= | breakdown | distribution
GET  /api/analysis/progress?model=&suite= | progress/overview | progress/alert/:id | benchmark?entry=
GET  /api/analysis/llm | PUT /llm | POST /llm/test | GET /report | GET|POST /ai
GET  /api/references/models | sources | table | compare | suggest
Socket.IO: evaluation:update, :results, :deleted, :alert, evaluation:log (room eval:<id>), datasets:sync
```

The full list with access rules: [Developer Guide → REST API](docs/DEVELOPER_GUIDE.md#12-rest-api-and-socketio).
