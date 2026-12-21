# eval_dashboard: Developer Guide

This guide is for working on eval_dashboard itself: setup, a tour of every source file, request
flows, how it drives eval_project, the data model, training-progress analysis, the analysis LLM,
internationalization, conventions, and step-by-step recipes to extend and debug it.

> For using the application, see the [User Guide](USER_GUIDE.md).

---

## Contents

1. [Ground rules](#1-ground-rules)
2. [Setup](#2-setup)
3. [Configuration (.env)](#3-configuration-env)
4. [Running and debugging](#4-running-and-debugging)
5. [Repository layout](#5-repository-layout)
5a. [Codebase tour](#5a-codebase-tour)
6. [Architecture](#6-architecture)
6a. [Request flows](#6a-request-flows)
7. [Integration with eval_project](#7-integration-with-eval_project)
8. [The evaluation lifecycle (runner)](#8-the-evaluation-lifecycle-runner)
9. [Results import](#9-results-import)
10. [Data model (MongoDB)](#10-data-model-mongodb)
11. [Statistics](#11-statistics)
11a. [Accounts and access control](#11a-accounts-and-access-control)
11b. [Dataset verification](#11b-dataset-verification)
11c. [Reference scores (storage)](#11c-reference-scores-storage)
11d. [Dataset inventory](#11d-dataset-inventory)
11e. [Training progress analysis](#11e-training-progress-analysis)
11f. [Analysis LLM](#11f-analysis-llm)
11g. [Internationalization](#11g-internationalization)
11h. [Connecting the real account service (offline network)](#11h-connecting-the-real-account-service-offline-network)
11i. [Server internals: runs, Trash, approval, updates, reports](#11i-server-internals-runs-trash-approval-updates-reports)
12. [REST API and Socket.IO](#12-rest-api-and-socketio)
13. [Frontend](#13-frontend)
14. [Runtime folder and warmup](#14-runtime-folder-and-warmup)
15. [Testing](#15-testing)
15a. [Conventions](#15a-conventions)
16. [How-to recipes](#16-how-to-recipes)
16a. [More extension points](#16a-more-extension-points)
17. [Pitfalls](#17-pitfalls)

---

## 1. Ground rules

* **eval_project is read-only.** The dashboard reads its configs, data and job folders, and runs
  its `main.py`. It never edits eval_project's files, and by default writes nothing there:
  * job outputs are redirected into `runtime/outputs`;
  * generated YAML goes to `runtime/configs`.
* **Everything the dashboard writes stays inside `eval_dashboard/`**: `runtime/`, `datasets/`,
  `.tools/`. Keep it that way, including in tests (see [Testing](#15-testing)).
* **evalkit's semantics are the source of truth.** Model and suite keys, headline-metric choice
  and subtask combination follow evalkit. When evalkit changes, update
  `services/evalkitSchema.js` and `services/stats.js` to match, rather than inventing dashboard
  rules.
* **English text is the i18n key.** Every UI string goes through `t('English text')`; Japanese lives
  in `client/src/i18n/ja/*.js` (see [Internationalization](#11g-internationalization)).
* **Secrets stay in `.env`.** API keys are never stored in MongoDB or sent to the browser; settings
  store only the *name* of an environment variable.
* **Reference data is separate.** Published scores live in `Suite` / `ModelProfile` with
  `category: 'reference'` and `Evaluation` with `origin: 'reference'`; the access filters keep them out
  of your own data.

---

## 2. Setup

Requirements:

* **Windows** (the scripts are PowerShell; the server code itself is portable);
* **Python 3.12** with eval_project's dependencies (`lm_eval`, ...), i.e. the interpreter that runs
  `python main.py` in eval_project.

Install, from `eval_dashboard/`:

```powershell
.\scripts\setup.ps1
```

`setup.ps1`:

1. downloads **Node.js 22.23.5** and **MongoDB 4.4.32** into `.tools/` (portable, SHA-256
   verified; nothing is installed system-wide);
2. runs `npm install` for `server/` and `client/`;
3. creates `.env` from `.env.example`;
4. runs the runtime warmup.

To use the portable Node in a terminal, put it first on PATH:

```powershell
. .\scripts\env.ps1        # or:  $env:Path = "$PWD\.tools\node;$PWD\.tools\mongodb\bin;" + $env:Path
node --version             # v22.23.5
```

Stack:

* **Server:** Express 4, Mongoose 8, Socket.IO 4, js-yaml, dotenv.
* **Client:** React 18.3, Vite 5, antd 5, ECharts 5 (`echarts-for-react`), react-router 6,
  socket.io-client.

---

## 3. Configuration (.env)

All settings are optional. The defaults are in `server/src/config.js`, and `.env.example`
documents each one.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | API + Socket.IO port (and the built UI) |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/eval_dashboard` | MongoDB 4.x |
| `EVAL_PROJECT` | `D:/cosmos/eval_project` | the evalkit project |
| `PYTHON` | `python` | interpreter with lm_eval installed |
| `RUNTIME_DIR` | `<eval_dashboard>/runtime` | generated data |
| `EVALKIT_OUTPUT_DIR` | *(empty)* | where evalkit writes the jobs the dashboard starts. Empty → `runtime/outputs`. `project` → `<EVAL_PROJECT>/outputs` (evalkit's default; writes into eval_project!). Any other path → that folder. |
| `IMPORT_JOB_DIRS` | `<EVAL_PROJECT>/outputs/jobs` | `;`-separated folders scanned by Import jobs (read-only) |
| `MAX_CONCURRENT_RUNS` | `3` | parallel `main.py` processes; the rest are queued. Only the starting value: the Run queue page stores the setting in the database (`settings.runQueue`) |
| `REGISTRATION_APPROVAL` | `true` | new accounts wait for an administrator's approval (`false` = they can sign in at once). Only the starting value: the Users page stores the setting (`settings.registration`) |
| `IMPORT_SAMPLES` | `true` | store per-document records (needed for Samples, Breakdown and paired Compare) |
| `SAMPLE_TEXT_LIMIT` | `6000` | characters kept per prompt / output in MongoDB; the full record is read from `samples.jsonl` on demand |
| `OIDC_ISSUER` | *(empty)* | external account service (OpenID Connect issuer URL, e.g. `https://sso.example.com/realms/lab`). Set → the sign-in page offers **Sign in with …** |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | *(empty)* | the dashboard's client registration at that service (redirect URI: `<dashboard URL>/api/auth/oidc/callback`) |
| `OIDC_NAME` | *(empty)* | name on the sign-in button, e.g. `Lab account` |
| `OIDC_SCOPES` | `openid profile email` | scopes requested |
| `OIDC_REDIRECT_URI` | *(derived)* | only if the dashboard is reached through a proxy that changes the host |
| `OIDC_SIGNUP_URL` | *(empty)* | where **Create an account with …** goes; default: the service's sign-in with `prompt=create` |
| `OIDC_MOCK` | `false` | `true` serves the **virtual account service** at `/mock-idp` (testing) and uses it while `OIDC_ISSUER` is empty |

Restart the server after changing `.env`.

---

## 4. Running and debugging

### Everything at once

```powershell
.\scripts\dev.ps1
```

This opens three windows:

* MongoDB, via `scripts/start-mongo.ps1`, if nothing listens on 27017 yet;
* the API in watch mode, `npm --prefix server run dev`, on http://localhost:4000;
* the Vite dev server, `npm --prefix client run dev`, on http://localhost:5173. It proxies `/api`
  and `/socket.io` to :4000.

### Piece by piece

```powershell
.\scripts\start-mongo.ps1                 # runs the warmup, then mongod (data: runtime\mongo\data, log: runtime\mongo\mongod.log)
npm --prefix server run dev               # API, restarts on changes in server/src
npm --prefix client run dev               # UI with hot reload
```

### Production-style

```powershell
npm --prefix client run build             # -> client/dist
npm --prefix server start                 # serves API + client/dist on :4000
```

### Debugging the backend in VS Code

`.vscode/launch.json` defines these configurations. All of them use `.tools/node/node.exe`:

| Configuration | Use |
|---|---|
| **API server** | launch `server/src/index.js` under the debugger |
| **API server (restart on change)** | same, with `--watch-path=src` |
| **Attach to server (port 9229)** | attach to `npm --prefix server run debug` (`node --inspect`) |
| **Unit tests** | debug `server/test/core.test.js` |
| **Runtime warmup** | debug `server/src/warmup.js --json` |

Only one process can listen on :4000. Stop the normal server before launching the debugger.
MongoDB must be running.

Useful breakpoints:

* `routes/evaluations.js`: the start, cancel and resume handlers;
* `services/runner.js`: `startEvaluation`, `prepareConfigs`, `launch`, `handleLine`,
  `handleEvent`, `finish`;
* `services/importer.js`: `importTask`, `importJobResults`;
* `services/analysis.js`: one function per analysis endpoint.

### Where to look when something fails

| Source | Contains |
|---|---|
| Server console | startup (warmup, MongoDB, imports), unexpected errors, `[eval_dashboard]` prefix |
| `runtime/logs/<evaluationId>.log` | everything `main.py` printed, plus `[dashboard]` lines (YAML generated or reused, command, exit code, cancel) |
| `runtime/outputs/jobs/<job_id>/` | evalkit's `job.json` and, per task, `result.json` and `samples.jsonl`. evalkit names jobs `<model>_<suite>_<YYYYMMDD-HHMMSS>` (e.g. `mock_smoke_20261221-150000`; before 2026-12-21: `<time>_<model>_<suite>`). The dashboard never reads meaning from the name: it orders jobs by `job.json`'s `created_at` and shows the time with `jobTimeLabel()` (client/src/format.js), which handles both formats |
| `runtime/mongo/mongod.log` | MongoDB |
| `GET /api/evaluations/:id` | status, progress, error, command, pid, exit code |
| `.tools\mongodb\bin\mongo.exe eval_dashboard` | MongoDB shell, e.g. `db.evaluations.find({status:'error'}).pretty()` |

### Renaming old job folders

Job folders made before 2026-12-21 are named `<time>_<model>_<suite>`. Two tools rename them to
`<model>_<suite>_<time>` and update every reference (the folder, `job_id` and paths in its text files,
the dashboard's `evaluations`, `taskresults` and `entryresults`). Both do a dry run unless given
`--apply`, skip running jobs and taken names, and are safe to run twice. Stop the dashboard and take a
backup first (`npm run db:backup` in `server/`, and a copy of the jobs folder).

On the dashboard machine (Node, reads `.env`):

```
cd server
npm run jobs:rename                                   # dry run
node scripts/rename-jobs.mjs --apply                  # runtime/outputs/jobs + MONGO_URI
node scripts/rename-jobs.mjs --root D:/cosmos/eval_project/outputs/jobs --apply
```

Offline, or where only Python is installed (`scripts/rename_jobs.py`, standard library only; copy the
one file):

```
python rename_jobs.py --root <eval_project>/outputs/jobs                  # dry run
python rename_jobs.py --root <eval_project>/outputs/jobs --apply --mongosh-script update-db.js
mongosh "mongodb://127.0.0.1:27017/eval_dashboard" update-db.js           # or the legacy mongo shell
```

`--apply` also writes `<jobs folder>/../jobs_renamed_<date>.json` (`{"old": "new"}`). If the folders
were renamed already, update only the database from that record:
`python rename_jobs.py --from-record outputs/jobs_renamed_2026-12-21.json --mongosh-script update-db.js`
(or `--mongo-uri <uri with database>` to update directly; needs `pymongo`).

To reproduce a failing run outside the dashboard, copy the command from the evaluation's
**Configuration** tab and run it in `D:\cosmos\eval_project`.

---

## 5. Repository layout

```text
eval_dashboard/
├─ server/
│  ├─ src/
│  │  ├─ index.js            startup: warmup → MongoDB → migrations → first-start imports → HTTP + Socket.IO → datasets → inventory → references → recover()
│  │  ├─ app.js              Express app, routes, /api/system, serves client/dist and /docs
│  │  ├─ config.js           .env → config object (all paths)
│  │  ├─ db.js · socket.js   Mongoose connection · Socket.IO rooms, emitEvaluation()
│  │  ├─ warmup.js           standalone runtime warmup (npm run warmup)
│  │  ├─ models/            one Mongoose model per collection (11); index.js re-exports
│  │  ├─ routes/            auth, models, datasets, suites, evaluations, analysis, references, util
│  │  └─ services/          all logic; see the codebase tour below
│  ├─ python/               bridges into eval_project, run as child processes
│  ├─ scripts/              import-references.mjs (npm run references)
│  └─ test/                 core.test.js + features.test.js: 25 node:test tests
├─ client/
│  ├─ scripts/              i18n-check.mjs (npm run i18n:check)
│  ├─ vite.config.js        dev server :5173, proxies /api and /socket.io to :4000
│  └─ src/
│     ├─ main.jsx · App.jsx  root, shell: menu, routes, theme, language, live / running indicator, checkpoint alerts
│     ├─ api.js · socket.js  fetch wrapper (X-UI-Lang header) · useSocketEvent(), useEvaluationRoom()
│     ├─ i18n.jsx · i18n/   t(), tk(), language state · Japanese dictionaries per area
│     ├─ theme.js · format.js chart palette + ECharts helpers · number / date formatting
│     ├─ auth.jsx · styles.css
│     ├─ components/         common.jsx, charts.js, analysisPanels.jsx, ProgressOverview.jsx, Markdown.jsx
│     └─ pages/              one file per screen; evaluation/ holds the evaluation tabs
├─ datasets/                user dataset JSON files (auto-loaded)
├─ references/              published-score tables from official model cards (generated, loaded at start)
├─ docs/                    this site (site/), USER_GUIDE.md, DEVELOPER_GUIDE.md
├─ scripts/                 setup.ps1, dev.ps1, start-mongo.ps1, env.ps1, build-reference-tables.py, build-docs-index.py
├─ .tools/ · runtime/       portable node + mongodb · generated data (both not in git)
└─ .env · .env.example · package.json · README.md
```

---

## 5a. Codebase tour

Every source file with its responsibility. Start with `server/src/app.js` (what is mounted where) and `client/src/App.jsx` (which page is which route).

### Server (`server/src`, `server/python`)

| File | Responsibility |
|---|---|
| `index.js` | Startup `main()`: `warmupRuntime`, `connectDb`, back-fill `visibility`, `syncIndexes`, `migrateLegacyReferences`, first-start `importProjectModels` / `importProjectSuites`, HTTP + `initSocket`, then `autoloadDatasets`, `refreshInventory`, `autoloadReferences`, `recover`; SIGINT/SIGTERM → `shutdownRunner`. |
| `app.js` | `createApp()`: JSON body (50 MB), `GET /api/health`, `attachUser`, `/api/auth`, then `requireUser` for the rest; `GET /api/system`, `POST /api/system/warmup`; mounts the routers; JSON 404 for unknown `/api`; static `/docs` and `client/dist` with SPA fallback; `errorHandler`. |
| `config.js` | Loads `.env` (dotenv) and exports `DASHBOARD_ROOT` and `config` (port, Mongo URI, eval_project, Python, all runtime paths, run limits). |
| `db.js` | `connectDb(uri)`; returns the MongoDB server version. |
| `socket.js` | Socket.IO hub: cookie authentication, rooms `users`, `user:<id>`, `eval:<id>` (joined with `eval:join` only if `canSeeEvaluation`); `broadcast`, `toRoom`, `emitEvaluation` (public → `users`, private → owner), `disconnectUser`, `evaluationAccessChanged` / `evaluationAccessReset`. |
| `warmup.js` | CLI for `npm run warmup` (`--json`); exit 1 when not ok. |
| `models/_common.js` | Re-exports `mongoose`, `Schema`, `Mixed`, `VISIBILITY`. |
| `models/index.js` | Re-exports every model: User, Session, ModelProfile, Dataset, Suite, Evaluation, TaskResult, EntryResult, Sample, Setting, Insight. |
| `models/User.js` · `Session.js` | Accounts (scrypt hash, role) · sessions (SHA-256 token hash, TTL on `expiresAt`). |
| `models/ModelProfile.js` | Model profiles (evalkit `config`), owner / visibility, `category` own \| reference. |
| `models/Dataset.js` | Dataset catalog entries, verification details and the inventory fields. |
| `models/Suite.js` | Test suites (`tasks[]`, defaults, exclude); reference sources use `category: 'reference'`. |
| `models/Evaluation.js` | Runs: snapshots, options, status, queue / watch flags, job info, live `progress`, `summary`, `checkpoint`, owner / visibility. |
| `models/TaskResult.js` · `EntryResult.js` · `Sample.js` | Per leaf task metrics · per suite entry headline · per document records. |
| `models/Setting.js` | Key → value settings edited in the UI (`analysisLlm`, `runQueue`, `registration`, `referenceUpdates`, `referenceUpdateLog`). |
| `models/Insight.js` | Stored AI analyses. |
| `routes/util.js` | `ah()` async wrapper, `httpError()`, `errorHandler` (duplicate key → 409, Cast/Validation → 400), `escapeRegex`, `listParam`. |
| `routes/auth.js` | `/api/auth`: me, signup, login (throttled), logout, password. |
| `routes/models.js` | `/api/models`: list / CRUD / preview / duplicate / reset / check / import-project; visibility changes propagate to evaluations. |
| `routes/datasets.js` | `/api/datasets`: list with filters (incl. `inventory`), options, facets, sync, upload, inspect, edit, delete, **inventory** add / remove / refresh. |
| `routes/suites.js` | `/api/suites`: CRUD / preview / duplicate / reset / import-project; middleware runs `refreshInventory()` after every successful write. `POST /:id/duplicate` body (all optional): `name` (default: first free `<name>-copy`, `-copy-2`, …), `description`, `content` (unsaved editor contents to copy instead of the saved suite); the copy is a `dashboard` suite owned by the caller; reference sources are refused (404). |
| `routes/evaluations.js` | `/api/evaluations`: list, create (`cleanCheckpoint`, `cleanOptions`), PATCH, start / resume / cancel / rerun / reimport / watch, log, yaml, results, samples, export, jobs + import. |
| `routes/analysis.js` | `/api/analysis`: overview, leaderboard, compare, history, breakdown, distribution, references; **progress** (models, overview, alert, model, benchmarks, benchmark), **llm** settings / test, **report**, **ai**. Localizes findings with `localizeMessages`. |
| `routes/references.js` | `/api/references`: sources, models, families, table, scores, compare, suggest, import, upload, manual scores, benchmark edits, delete source. |
| `services/access.js` | Visibility rules: `modelFilter`, `evaluationFilter`, `canSee*` / `canEdit*` / `canManageEvaluation`, loaders `visibleEvaluation` (404), `managedEvaluation` (403), `visibleModel`, `editableModel`, `visibleEvaluationIds`, `ownerNames`. |
| `services/auth.js` | Passwords, sessions, cookies, sign-in throttle, `attachUser` / `requireUser` / `requireAdmin` / `requirePermission(p)` middleware. |
| `services/runner.js` | Runs `main.py`: queue (`pump`), `startEvaluation`, `prepareConfigs`, `buildArgs`, `launch`, line / event handling, incremental import, `finish` (+ `notifyCheckpointChanges`), cancel, `recover`, follow of imported jobs. |
| `services/progressParser.js` | `parseProgressLine` (EVALKIT_PROGRESS), `parseTqdm`, `parseErrorLine`, `lineSplitter`. |
| `services/importer.js` | Job folder → TaskResult / EntryResult / Sample; `importJobFolder`, `listJobFolders`, `readFullSample`, manifest helpers. |
| `services/stats.js` | Headline metric, combining, intervals, paired / unpaired tests, Holm, Wilson, `isProportion`. |
| `services/analysis.js` | Overview counters, leaderboard, compare, history (regressions), breakdown (`breakdownFields`: category fields = on ≥ 80 % of documents, short single-line values, ≥ 2 documents per value), distribution, per-evaluation reference comparison. |
| `services/progress.js` | Training progress: `progressModels`, `progressBenchmarks`, `modelProgress`, `modelInsights`, `benchmarkHistory`, `benchmarkInsights`, `progressOverview`, `checkpointAlert`. |
| `services/aiAnalysis.js` | `modelReport`, `benchmarkReport` (factual Markdown), `runAnalysis` (LLM call + Insight). |
| `services/llm.js` | Analysis LLM: `LLM_DEFAULTS`, `getLlmConfig`, `cleanLlmConfig`, `saveLlmConfig`, `llmStatus`, `complete` (Anthropic SDK or OpenAI-compatible fetch). |
| `services/messages.js` | Localizable server texts: `msg`, `requestLang`, `translateMessage`, `localizeMessages`, `dictionaryProblems`, the Japanese templates. |
| `services/inventory.js` | Dataset inventory: `refreshInventory`, `addToInventory`, `removeFromInventory`. |
| `services/datasets.js` | Catalog: load `runtime/catalog/datasets.json` + `datasets/*.json` + uploads, `syncCatalog` (export / verify), file watcher, `inspectDataset`. |
| `services/evalkitSchema.js` | Model / suite keys, backends, endpoints; `cleanModelConfig`, `validateModelConfig`, `cleanSuite`, `validateSuite`. |
| `services/yamlFiles.js` | Content-addressed YAML: `dumpYaml`, `sameData`, `modelYamlData`, `modelYamlFor` (with the tokenizer resolved), `suiteYamlData`, `ensureYaml`. |
| `supervisor.js` | Keeps the server running: starts `index.js`, starts it again after a crash (2 s, doubling to 1 min), logs to `runtime/logs/server.log` (rotated at 20 MB). `scripts/start-services.ps1` starts this. |
| `models/softDelete.js` | Soft-delete plugin: `deletedAt` / `deletedBy` / `deletedNote`, hides deleted documents from reads; `WITH_DELETED`. |
| `routes/users.js` | `/api/users` (administrators): list, role, permissions, registration setting, approval, delete. |
| `routes/trash.js` | `/api/trash`: list, dependencies, restore, permanent delete. |
| `services/trash.js` | Delete rules per kind (`dependencies`, `assertDeletable`), `moveToTrash`, `restore`, `purge`, `listTrash`, `syncReferenceModels`. |
| `services/registration.js` | Registration approval: setting, `approvalBlock` (the one gate), `pendingCount`, `notifyAdmins`. |
| `services/runSettings.js` | Run queue settings `{maxConcurrent, paused}` (settings key `runQueue`). |
| `services/logTail.js` | Follows a run's log file from a byte offset (main.py writes it directly; survives server restarts). |
| `services/liveJobs.js` | Job folders of the runs in progress, so nothing reads their `job.json` while evalkit writes it. |
| `services/referenceUpdates.js` | Automatic updates of published scores: schedule, folder watch on `references/`, change log. |
| `services/evaluationReport.js` | Analysis report of one evaluation: reference levels, domains, weak subjects, setup warnings, training suggestions, optional teacher LLM. |
| `services/trainingReport.js` | Training report of one model across its training stages (Model progress). |
| `services/datasetInfo.js` | Dataset background from `datasets/info/benchmarks.json` (authors, paper, current vs recommended settings, verdict). |
| `services/dossiers.js` | Model dossiers: sourced background on published models (Reference models drawer). |
| `services/oidc.js` | External sign-in (OpenID Connect, authorization code with PKCE); see [Connecting the account service](#11h-connecting-the-real-account-service-offline-network). |
| `services/mockIdp.js` | Virtual account service at `/mock-idp` when `OIDC_MOCK=true`, for testing external sign-in. |
| `services/tokenizers.js` | `tokenizer_path`: `tokenizerDir`, `findTokenizer` (evalkit's matching rules), `resolveTokenizer`. |
| `services/projectConfigs.js` | Imports eval_project `configs/models`, `configs/suites`; `loadReferences`. |
| `services/python.js` | `pythonEnv()`, `runPythonJson(script, args)`. |
| `services/runtime.js` | `runtimeLayout`, `warmupRuntime`, `lastWarmup`. |
| `services/references.js` | Reference importers (project, model cards, Leaderboard v1 / v2, CSV, documents), `compareWithReferences`, `suggestModels`, `parseModelName`, `guessSize`. |
| `services/referenceStore.js` | Only reader / writer of reference data on Suite / ModelProfile / Evaluation / EntryResult; legacy migration. |
| `python/_bootstrap.py` | `eval_project/src` on `sys.path`, no bytecode, output-dir override in-process. |
| `python/run_evalkit.py` | Runs `main.py` via `runpy` with the bootstrap. |
| `python/export_catalog.py` | Exports every runnable task / group / tag / evaluation as JSON (Datasets sync). |
| `python/verify_datasets.py` | Builds every candidate leaf task in worker processes → `verified.json`. |
| `python/inspect_dataset.py` | Builds one dataset and prints leaf tasks, types, counts, example (Inspect). |

### Client (`client/src`)

| File | Responsibility |
|---|---|
| `main.jsx` | React root: StrictMode, BrowserRouter, `App.jsx`, `styles.css`. |
| `App.jsx` | Theme + i18n providers, antd `ConfigProvider` (locale `ja_JP` / `en_US`), `AuthProvider`, `RequireAuth`, the shell: `MENU` (Overview, then the groups Configure, Evaluate, Analyze, Reference, Manage), `selectedKey()`, header (running badge, live / offline, language, theme, user menu), the `evaluation:alert` notification and the `<Routes>`. |
| `api.js` | `api.get/post/put/patch/del`, `qs()`; sends `X-UI-Lang`; a 401 dispatches `auth:expired`. |
| `socket.js` | `socket`, `connectSocket`, `disconnectSocket`, `useSocketEvent`, `useEvaluationRoom`. |
| `auth.jsx` | `useAuth`, `AuthProvider`, `RequireAuth` (sign-in / sign-up page with language switch), `PasswordDialog`. |
| `i18n.jsx` | `I18nProvider`, `useI18n()` → `{t, lang, setLang}`, `translate`, `LANGUAGES`, `tk`. |
| `i18n/ja.js` | Merges the Japanese area dictionaries (later files win). |
| `i18n/ja/shell.js` · `configure.js` · `evaluate.js` · `analysis.js` · `reference.js` | Japanese texts for: shell, sign-in, shared components · Overview, Models, Datasets, Suites · New evaluation, Evaluations, evaluation tabs · analysis pages · Reference pages. |
| `theme.js` | `PALETTE` (light / dark chart tokens), `ThemeContext`, `useTokens`, `useThemeMode`, `seriesColor`, `seqCell`, `baseOption`, `valueAxis`, `categoryAxis`. |
| `format.js` | `fmtMetric`, `fmtCi`, `fmtDiff`, `fmtInt`, `fmtDate`, `fromNow`, `fmtDuration`, `elapsed`, `fmtP`, `isNum`, `isProportion`, `cpLabel` (checkpoint label). |
| `styles.css` | CSS variables, log colours, heat cells, no-horizontal-scroll table rules, `.clamp-2`, Markdown styles, `.swatch`. |
| `components/common.jsx` | `useApi`, `useAction`, `StatusTag`, `Visibility`, `TaskStatus`, `EvalProgress`, `RequestTypes`, `Chart`, `JsonInput`, `CodeBlock`, `PageTitle`, `useColumnPager`, `ColumnPager`. |
| `components/charts.js` | ECharts option builders `ciBars`, `dotCi`, `forest`, `chartHeight`. |
| `components/analysisPanels.jsx` | `InsightList` (findings card), `AiPanel` (Report, Analyze with AI, history). |
| `components/ProgressOverview.jsx` | Training overview table with sparklines and states. |
| `components/Markdown.jsx` | Small safe Markdown → React renderer for LLM output (no raw HTML). |
| `pages/Dashboard.jsx` | Overview: counters, running / recent evaluations, per-day chart, compact training overview. |
| `pages/Models.jsx` | Model profiles: list, drawer form with YAML preview, check, duplicate, reset, delete, project import. |
| `pages/Datasets.jsx` | Datasets: In use / Candidates, filters, *Add datasets* dialog, inspect drawer, admin sync / verify / upload / remove. |
| `pages/Suites.jsx` · `SuiteEditor.jsx` | Suite list · create / edit a suite with YAML preview (read-only when `canEdit` is false). Both copy through `components/CopySuiteModal.jsx` (free-name suggestion, name check, unsaved-contents choice). |
| `pages/NewEvaluation.jsx` | Create an evaluation: model, suite, documents, options, checkpoint. |
| `pages/Evaluations.jsx` | Evaluation list (live) and `EvalActions` (start, stop, force stop, resume, run again, copy). |
| `components/RunSlots.jsx` | Run slots panel (`useSlots`, `RunSlots`, `RunSlotsButton`): slot holders and queue from `GET /evaluations/slots`, with stop / force stop / force delete / unqueue. Used on Evaluations, the Progress tab (queued) and System. |
| `pages/RunQueue.jsx` | Run queue: running evaluations (slots) and the waiting ones; administrators set the number of parallel runs, pause, reorder. |
| `pages/Trash.jsx` | Trash: deleted items with restore and (administrators) delete permanently. |
| `pages/Users.jsx` | Users (administrators): roles, permissions, registration approval (approve / deny with a reason), delete. |
| `pages/Settings.jsx` | Settings (administrators): the analysis LLM. |
| `pages/DatasetDrawer.jsx` | Dataset drawer: background, samples per subject, generation settings of the task, models evaluated on it (history links). |
| `pages/ReferenceStandings.jsx` | Reference → Compare with mine: one evaluation among all published models, per benchmark and on average, with filters. |
| `components/DeleteConfirm.jsx` | Delete with a dependency check: asks `/trash/dependencies`, lists what blocks (OK disabled) and what is affected. |
| `components/AnswerHighlight.jsx` | Samples: marks where the extracted answer and the target occur in the model output. |
| `components/EvaluationReportPanel.jsx` | The evaluation's Analysis report tab (internal analysis, optional teacher LLM, history). |
| `components/TrainingReportPanel.jsx` | Training report on Model progress. |
| `components/ReferenceUpdates.jsx` | Reference → Sources: automatic updates card (settings, Run now, change log). |
| `components/ReferenceModelDrawer.jsx` | One published model: facts, dossier, similar models, scores per source. |
| `components/ReferenceExtras.jsx` | Similar reference models with a head-to-head on shared benchmarks. |
| `components/ModelDossier.jsx` | Sourced facts of a model dossier (quote tooltips, source links). |
| `components/CopyDialog.jsx` | Copy dialog for suites and model profiles (free name suggested). |
| `components/CopyEvaluationDialog.jsx` | Copy dialog for an evaluation (name, model, checkpoint, notes, start). |
| `pages/EvaluationDetail.jsx` | One evaluation: header (rename, `CheckpointTag`, notes, watch, reimport, delete) and the tabs. |
| `pages/evaluation/ProgressTab.jsx` · `ResultsTab.jsx` · `SamplesTab.jsx` · `BreakdownTab.jsx` · `PerformanceTab.jsx` · `LogTab.jsx` | Live task progress · scores with intervals · per-document samples · per-category breakdown and distributions · latency / tokens / duration · run log (tail + live lines). |
| `pages/ImportJobs.jsx` | Admin: list and import evalkit job folders. |
| `pages/Leaderboard.jsx` · `Compare.jsx` · `History.jsx` | Leaderboard · significance comparison · trends and regressions. |
| `pages/ModelProgress.jsx` | Model progress: line chart, What changed, findings, score table, `CheckpointEditor`, AI panel, training overview. |
| `pages/BenchmarkView.jsx` | One benchmark across models: chart, models table, findings, AI panel. |
| `pages/ReferenceScores.jsx` | The four Reference pages: `ReferenceModelsPage`, `ReferenceScoresPage`, `ReferenceComparePage`, `ReferenceSourcesPage`. |
| `pages/System.jsx` | Versions and paths, runtime card with warmup, admin `LlmCard`. |
| `../scripts/i18n-check.mjs` | Checks translation coverage; see [Internationalization](#11g-internationalization). |

---

## 6. Architecture

```text
 Browser (React + antd)
   │  REST /api/*                         ▲ Socket.IO (evaluation:update / :results / :deleted / :alert / :log, datasets:sync)
   ▼                                      │
 Express server (Node 22) ────────────────┘
   ├─ routes/*  ──►  services/*  ──►  MongoDB 4.4 (Mongoose)
   │
   ├─ runner.js ── spawn ──► python -u -B server/python/run_evalkit.py <eval_project> run --model <yaml> --suite <yaml> ...
   │                           │   (cwd = eval_project; stdout+stderr piped back line by line)
   │                           ▼
   │                         eval_project/main.py (evalkit + lm-eval) ──► job folder runtime/outputs/jobs/<job_id>/
   │                                                                              │
   └─ importer.js ◄──────────── reads result.json / samples.jsonl after each task ┘
```

* The server is the only thing that talks to MongoDB and to eval_project.
* The client talks to the server: REST for data and actions, Socket.IO for live updates.
* Python code runs only as child processes. Node never imports evalkit.
* Every request passes `attachUser` → `requireUser` (except `/api/health` and `/api/auth`); every
  data query is scoped with an access filter from `services/access.js`.

---

## 6a. Request flows

Three walkthroughs through the layers, with the functions to set breakpoints in.

### Start an evaluation

1. **UI**: `pages/NewEvaluation.jsx` builds `{model, suite, name, notes, options, checkpoint, start}` and calls `api.post('/evaluations', body)` inside `useAction()`, then navigates to `/evaluations/:id`.
2. **Route**: `POST /api/evaluations` (`routes/evaluations.js`): `usableModel()` (the user must see the model), suite lookup, `cleanOptions`, `cleanCheckpoint`, `Evaluation.create` with `owner` = user and `visibility` from the model; `prepareConfigs(ev, {dryRun: true})` validates without writing (on error the evaluation is deleted → 400); `emitEvaluation(id, 'evaluation:update')`; with `start` → `startEvaluation(id)`. Answers 201.
3. **Runner**: `startEvaluation` validates again (dry run) and queues (`queued: true`) when the `active` map already holds `maxConcurrent` runs or the queue is paused, else `launch()`: `prepareConfigs` writes / reuses the YAML, `buildArgs`, `spawn(config.python, args, {cwd: eval_project})` running `python -u -B server/python/run_evalkit.py <project> run …`, detached, with its output in `runtime/logs/<id>.log` (on Windows the bridge hands `main.py` to a hidden console process and writes its pid to `<log>.pid`, its exit code to `<log>.exit`).
4. **main.py**: evalkit logs `EVALKIT_PROGRESS {…}` lines and tqdm bars; writes `result.json` / `samples.jsonl` per task into the job folder.
5. **Progress**: the log file is followed (`logTail`) → `lineSplitter` → `handleLine` (`evaluation:log` to `eval:<id>`) → `parseProgressLine` → `handleEvent` updates `state.progress`; `scheduleSave` persists it and emits `evaluation:update`. A final `task_done` calls `queueImport` (chained per evaluation) → `importJobResults` with the `syntheticManifest` → `evaluation:results`.
6. **Socket.IO → UI**: `emitEvaluation` sends to `users` (public) or `user:<owner>` (private). `EvaluationDetail.jsx` joins the log room with `useEvaluationRoom(id)` and patches its state in `useSocketEvent('evaluation:update' | 'evaluation:results')`; `LogTab` listens to `evaluation:log`.
7. **Finish**: On exit `finish()` waits for `importChain`, imports the whole job, sets completed / error, emits, calls `notifyCheckpointChanges` (completed only; see [Checkpoint alerts](#checkpoint-alerts)) and `pump()` for the next queued evaluation.

### Open Model progress

1. **UI**: `pages/ModelProgress.jsx` reads `model` / `suite` from the URL. `useApi('/analysis/progress/models')` fills the picker; a first `useApi('/analysis/progress', {model, references: 'false'})` (the probe) yields the suites, the second `useApi('/analysis/progress', {model, suite})` the data. `useApi` keys on `[url, params, lang]`, so a language switch reloads.
2. **Request**: `api.js` adds `X-UI-Lang: en|ja` (from `localStorage['eval-dashboard-lang']`).
3. **Route**: `GET /api/analysis/progress` → `modelProgress(model, {scope: evaluationFilter(req.user), suite, withReferences})`.
4. **Aggregation**: `services/progress.js`: `Evaluation.aggregate` counts completed evaluations per suite; `Evaluation.find` (heavy fields projected away) → `orderEvaluations`; `EntryResult.find` → one row per benchmark with values ×100 for proportions; core benchmarks, means, coverage.
5. **Insights**: `modelInsights()` applies the rules; `referenceGaps()` (via `suggestModels` + `compareWithReferences`) adds behind / ahead findings. Each finding is built with `msg(key, vars)`.
6. **Localization**: The route calls `localizeMessages(p.insights, requestLang(req))` (and for `references.insights`): `text` is replaced by the Japanese template filled with `vars`.
7. **Render**: Charts via `<Chart>` with `theme.js` axes; findings via `InsightList`; `ProgressOverview` fetches `/analysis/progress/overview` on its own.

### Analyze with AI

1. **UI**: `AiPanel` (`components/analysisPanels.jsx`) loads `GET /api/analysis/llm` (is it `ready`?) and the history `GET /api/analysis/ai?scope&key&suite`. The button posts `{scope, key, suite, language: lang}` to `POST /api/analysis/ai`.
2. **Route**: Validates `key`, clamps `scope` to model | benchmark and `language` to en | ja, calls `runAnalysis({…, evaluationScope: evaluationFilter(req.user)})`.
3. **Report**: `services/aiAnalysis.js`: `modelProgress` or `benchmarkHistory` with the user's scope (404 when empty) → `modelReport` / `benchmarkReport` (English Markdown; the same text as `GET /api/analysis/report`) + the request and “Answer in <language>”.
4. **LLM**: `llm.complete({system: SYSTEM, prompt})` → `completeAnthropic` or `completeOpenAi`; errors become HTTP 409 / 502 / 503 with a readable message.
5. **Store**: `Insight.create({scope, key, suite, language, text, provider, model, usage, evaluationIds, user})`; the response is the document plus the prompt.
6. **Show**: `AiPanel` reloads the history and selects the new document; `Markdown.jsx` renders it.

---

## 7. Integration with eval_project

### Python bridges (`server/python/`)

* **`_bootstrap.py`** puts `eval_project/src` on `sys.path` and sets `dont_write_bytecode`, so no
  `__pycache__` appears in eval_project. When `EVALKIT_OUTPUT_DIR` is set, it patches
  `evalkit.paths.OUTPUT_DIR`, `SCRATCH_ROOT` and `RUNS_DIR` *in that process only*.
* **`run_evalkit.py`** applies the bootstrap and runs `main.py` with `runpy.run_path`. It accepts
  exactly the same arguments as `main.py`.
* **`export_catalog.py <project> <out.json> [--all]`** uses evalkit's data check and lm-eval's
  TaskManager to list tasks, groups and tags that can run from local data. Output format:
  `eval_dashboard.datasets/1`, written to `runtime/catalog/datasets.json`. Takes about 20-30 s.
  * Leaves with check status *custom* (e.g. RULER) count as runnable when a project suite uses
    them.
  * An entry is *top level* when a suite uses it or it is not a child of any group.
* **`inspect_dataset.py <project> <name>`** builds the leaf tasks of one dataset and prints JSON.

`services/python.js` runs these with `PYTHON` and the right environment (`pythonEnv()`), and parses
their JSON output (`runPythonJson()`).

### Live progress: the EVALKIT_PROGRESS protocol

evalkit's runner (`eval_project/src/evalkit/runner/progress.py`) logs one line per event:

```text
INFO evalkit.progress: EVALKIT_PROGRESS {"event": "task_done", "job_id": "...", "task": "gsm8k", "n_tasks": 11, "n_done": 7, "n_failed": 0, "remaining": [...], ...}
```

| Event | Meaning |
|---|---|
| `plan` | job id, job folder and the full task list (entry, request type, document count per task) |
| `task_start` | a task begins |
| `task_done` | a task finished. Its `status` is `done`, or `awaiting_sandbox` for EXEC tasks whose code is executed afterwards (a second `task_done` with `done` follows). |
| `task_failed` | a task failed (error text included) |
| `task_skip` | a task was already finished in an earlier attempt (Resume) |
| `job_done` | the job ended (finished or failed) |

`progressParser.js` handles three kinds of lines:

* `parseProgressLine()` extracts these events;
* `parseTqdm()` reads lm-eval's request progress bars (label, done/total, ETA). These give the
  within-task progress;
* `parseErrorLine()` picks up evalkit's `error: ...` lines.

`lineSplitter()` splits on `\n`, `\r\n` *and* bare `\r`, which tqdm uses to redraw its bars.

**Stages within a task.** evalkit sends no events between `task_start` and `task_done`, so
`runner.js` (`trackStage`) infers the stage from lm-eval's log lines and bars:
`load` (set by `task_start`) → `prompts` ("Building contexts for …") → `requests` ("Running … requests";
the request type is kept in `requestKind`) → `scoring` (the request bar reaches its total, or
"Requests remaining: 0" when everything is cached) → `sandbox` (the `awaiting_sandbox` `task_done`, or
"executing N programs … in the sandbox"). "Cached requests: X, Requests remaining: Y" also sets
`cached` / `toRequest`. `setStage()` closes the previous stage and appends `{stage, startedAt}` to
`progress.current.stages`; the final `task_done` / `task_failed` copies the closed list to the
task (`progress.tasks[i].stages`), so finished tasks keep their stage times. A stage change emits
`evaluation:update` at once; bar updates go through `scheduleSave`. `nDone` is not evalkit's `n_done`
(which counts `awaiting_sandbox` as done): `countFinished()` counts `done` tasks, plus `awaiting_sandbox`
tasks that are no longer current (code execution disabled, so they stay unscored in this run). The client (`ProgressTab.jsx`)
computes elapsed time, the remaining-time estimate (time per document since the first task started ×
documents left, shown after 15 s) and the estimated finish from these timestamps.

### Generated YAML (`yamlFiles.js`)

`ensureYaml(kind, name, data, projectFile, { dryRun })` decides which YAML file a run uses:

1. The profile or suite is turned into evalkit's YAML structure (`evalkitSchema.js` cleans it).
   Dashboard-only keys (`DASHBOARD_MODEL_KEYS`: `tokenizer_path`) are stored with the profile but never
   written, because evalkit rejects unknown keys. `modelYamlFor()` resolves `tokenizer_path` with
   `services/tokenizers.js`: the profile's `tokenizer` name, or else the vLLM `served_model_name`, is
   matched in that folder with evalkit's rules (exact `org/repo`, without a quantization suffix, then
   the repo name ignoring case) and the YAML gets `tokenizer: <folder found>`. Explicit folders and
   `${...}` paths are kept; hf profiles without a name keep the tokenizer next to their weights. A
   relative `tokenizer_path` is resolved from the parent of `EVAL_PROJECT`
   (`eval_project\data\tokenizers` → `D:/cosmos/eval_project/data/tokenizers`, or
   `/workspace/eval_project/data/tokenizers` in Docker). A name that is not found, or a vLLM
   completions profile without its tokenizer, stops the run with a clear error. `tokenizer_path` does
   not make a project profile *modified*, and the project import keeps it (new imports get the default).
2. **If the source is a project file and the data deep-equals it**, that file is used directly.
3. Otherwise the target is `runtime/configs/<kind>/<name>__<sha12>.yaml`, named by a hash of the
   content. If the file exists, it is reused ("identical file exists"). If not, it is written.
4. `dryRun` only validates and computes the path. It is used when an evaluation is created, so
   nothing is written before Start.

---

## 8. The evaluation lifecycle (runner)

`services/runner.js` owns every `main.py` process. In-memory state lives in the `active` map,
keyed by evaluation id.

```text
POST /evaluations (start=true) or /:id/start
  └─ startEvaluation(ev)
       ├─ prepareConfigs(ev, { dryRun: true })      validate early; nothing written
       ├─ slots free?  ── no ──► queued = true (status stays pending)
       └─ yes ─► launch(ev)
                  ├─ prepareConfigs(ev)              write / reuse YAML; snapshot model + suite into ev
                  ├─ buildArgs(ev)                   --model --suite --limit --sample --seed --tasks --exclude --judge ...
                  ├─ start python -u -B run_evalkit.py <project> run ...   (cwd = eval_project; detached, output -> runtime/logs/<id>.log)
                  ├─ status = running, pid, command, logFile
                  └─ follow the log file (logTail, runLog.offset) ─► lineSplitter ─► handleLine
                                         ├─ batch lines to room eval:<id>
                                         ├─ EVALKIT_PROGRESS ─► handleEvent ─► ev.progress ─► evaluation:update
                                         │        └─ task_done/done ─► queueImport(task)
                                         ├─ tqdm ─► current task's request progress
                                         └─ error / traceback ─► remembered for the final error message
  process ended (pid check; exit code from <log>.exit) ─► finish(state, code)
                 ├─ wait for queued imports, final import of the whole job
                 ├─ status = completed (exit 0 and job not failed) | error (cancel / exit code / last error)
                 └─ pump()  start the next queued evaluation
```

**Run slots.** The `active` map (evaluation id → run state) *is* the set of run slots; `pump()`
starts queued evaluations (`status: pending, queued: true`, by `queuedAt`) while
`active.size < maxConcurrent` and the queue is not paused (`services/runSettings.js`, set on the Run queue page). A state is **released** exactly once (`state.released = true`,
`active.delete(id)`, log closed): normally at the end of `finish()` (in a `finally`, followed by
`pump()`), or earlier by a force stop. Once released, everything that could still arrive from the
old process (`handleLine`, `scheduleSave`, `queueImport`, the late `finish()`) is a no-op, so a
force-stopped run cannot overwrite its own *error* or another run's state. `runSlots()` returns the
slot list for `GET /api/evaluations/slots` (pid, process alive / exited, started, last output, phase,
progress, `cancelRequested`).

* **Cancel** (`cancelEvaluation`). For a running evaluation, it sets `cancelRequested` and kills
  the process tree (`taskkill /T /F` on Windows), and `finish()` marks it *error: cancelled by the
  user*. For a queued one, it clears `queued`.
* **Force stop** (`forceStopEvaluation`). Releases the slot first, then kills the process tree,
  destroys the child's pipes, marks running tasks *failed* and saves *error: force-stopped by
  &lt;user&gt;* (`pid: null`), emits and calls `pump()`. It works without a run state too (an evaluation
  still marked *running* whose process is gone): it kills the stored pid if it is alive.
  `DELETE /:id?force=1` uses it before deleting a running evaluation.
* **Resume.** Starts `main.py run --resume <jobId>` on the existing job. evalkit skips finished
  tasks (`task_skip`) and reuses cached requests. `attempts` is incremented.
* **Run again** (`POST /:id/rerun`, *error* only). The same evaluation: validates
  (`prepareConfigs` dry run), then `resetForRerun(ev)` deletes its TaskResult / EntryResult / Sample
  documents and clears job, summary, progress, exclusions and `resumeRequested`, and
  `startEvaluation` starts a new evalkit job (the old job folder stays on disk). A *completed*
  evaluation answers 409: copy it instead.
* **Copy** (`POST /:id/duplicate`). A new evaluation owned by the caller (any user who can see the
  original): same suite and options (without subset / resume flags), optional other `model`, `name`
  (default "&lt;name&gt; (copy)"), `notes`, `checkpoint` (copied only when the model is unchanged),
  `start` (default true). Reference evaluations cannot be copied.
* **Recovery** (`recover()`, at startup; `POST /:id/check` for one evaluation at any time). For each
  evaluation still marked *running* (from a server that stopped or crashed):
  * its pid is alive and is the run bridge (`run_evalkit.py`) → `reattach()`: it takes a run slot
    again and reads the log from `runLog.offset`;
  * otherwise → `settleEnded()` from the log and `job.json`: *completed*, or *error* with the
    finished tasks kept (Resume continues).
  See [Server internals](#11i-server-internals-runs-trash-approval-updates-reports).
* **Follow / watch** (`watchTick`, every 20 s). Covers evaluations with `watch: true`: imported jobs where the user switched *follow* on. For these it reads `job.json`,
  but **only** if its mtime changed *and* the file has then been quiet for 5 s. It updates
  progress and imports newly finished tasks.

### Why the runner never reads job.json of its own runs

evalkit writes `job.json` atomically (`write tmp; os.replace(tmp, job.json)`). On Windows,
`os.replace` fails with `PermissionError [WinError 5]` if any other process has `job.json` open at
that moment, and evalkit then crashes. So:

* while its own `main.py` is alive, the runner builds a **synthetic manifest** from the `plan` and
  task events (`syntheticManifest(state)`) instead of reading `job.json`;
* a task's files are imported only after its *final* `task_done` with status `done`;
* external jobs are read only via the quiet-period-gated follow described above.

Keep these rules when you touch the runner or the importer.

---

## 9. Results import

`services/importer.js` turns a job folder into database records:

* **`importTask(ev, task)`** reads `<job>/<task dir>/result.json` and streams `samples.jsonl` line
  by line (files can be large):
  * writes one `TaskResult` (all metrics, the headline metric chosen by `stats.choosePrimary`, and
    per-task stats such as token counts, latency percentiles, request errors and unfinished
    thinking);
  * if `IMPORT_SAMPLES`, writes `Sample` records with text cut to `SAMPLE_TEXT_LIMIT`.
* **`refreshEntries(ev)`** combines the leaf tasks of each suite entry into an `EntryResult`
  (`stats.summarizeEntry`). It is marked `complete: false` while subtasks are missing.
* **`refreshSummary(ev)`** writes the headline scores into `ev.summary`, for the lists.
* **`importJobResults(ev, { force, tasks, manifest })`** imports every finished task (or the given
  ones). Unchanged tasks are skipped unless `force`.
* **`importJobFolder(dir)`** creates an `origin: 'imported'` evaluation from a job folder. It takes the
  model, suite and options from the job's `job.json`. `fillTimesFromResults` reconstructs task
  times for jobs whose `job.json` lacks them.
* **`readFullSample(ev, task, docId)`** reads the untruncated line from `samples.jsonl` for the
  Samples tab.

---

## 10. Data model (MongoDB)

Schemas live in `server/src/models/`, one file per collection (`<Model>.js`, shared helpers in `_common.js`); `models/index.js` re-exports them. The collection names are Mongoose's plurals.

| Model (collection) | Key fields |
|---|---|
| `User` (`users`) · `Session` (`sessions`) | `username` (unique, lowercase), `displayName`, `passwordHash`, `role` admin\|user, `permissions` {run, operate, analysis, configure}, `provider` + `externalId` (external sign-in), `approval` pending\|approved\|denied (missing = approved) with `approvalBy`, `approvalAt`, `approvalNote`, `deletedExternalId`, `lastLoginAt` · `tokenHash`, `user`, `expiresAt` (TTL), `userAgent` |
| `ModelProfile` (`modelprofiles`) | `category` own\|reference, `reference` (family, size, kind of reference models), `name` (unique per category), `description`, `config` (evalkit keys), `source` `project`/`dashboard`/`reference`, `projectFile`, `modified`, `tags`, `owner`, `visibility` |
| `Dataset` (`datasets`) | `name`, `kind`, `status`, `requestTypes`, `nDocs`, `nSubtasks`, `subtasks`, `family`, `datasetPath`, `license`, `topLevel`, `inSuites`, `description`, `source` (`catalog`, `json:<file>`, `upload`), `inspected`, `verified`, `detail`, `unavailableSubtasks`; inventory: `inventory` active\|pending (default pending), `inventoryReason` suite\|manual\|null, `activatedBy`, `activatedAt` |
| `Suite` (`suites`) | `category` own\|reference, `reference`, `owner`, `name`, `description`, `priority`, `defaults`, `tasks[{name, num_fewshot, gen_kwargs, limit}]`, `exclude`, `source`, `modified` |
| `Evaluation` (`evaluations`) | `name`, `modelName`, `suiteName`, snapshots of model and suite, `options`; `status` `pending|running|completed|error`, `queued`, `watch`, `cancelRequested`, `origin` `dashboard|imported|reference`; `jobId`, `jobDir`, `modelYaml`, `suiteYaml`, `command`, `pid`, `exitCode`, `error`, `logFile`, `attempts`; `progress{phase, jobStatus, nTasks, nDone, nFailed, current, remaining, tasks[...]}`; `summary`, `notes`, `startedAt`, `finishedAt`; `checkpoint{label, step}` (both default null; label ≤ 80 chars, step finite, cleaned by `cleanCheckpoint`); `owner`, `visibility` |
| `TaskResult` (`taskresults`) | `evaluation`, `task`, `entry`, `rows` (metric × filter), `primary` (headline metric, value, stderr, n), `stats`; unique on (evaluation, task) |
| `EntryResult` (`entryresults`) | `evaluation`, `entry`, `headline`, `metrics`, `complete`; unique on (evaluation, entry) |
| `Sample` (`samples`) | `evaluation`, `task`, `docId`, `score`, `metrics`, `prompt`, `gold`, `outputs`, `extracted`, `options`, `tokens`, `latency`, `docMeta`; unique on (evaluation, task, docId) |
| `Setting` (`settings`) | `key` (unique), `value` (Mixed), `updatedBy`. Keys: `analysisLlm` (the analysis LLM config, never a key), `runQueue` {maxConcurrent, paused}, `registration` {requireApproval}, `referenceUpdates` (schedule and sources), `referenceUpdateLog` (last 50 runs) |
| `Insight` (`insights`) | `scope` model\|benchmark\|training-report\|evaluation-report, `key`, `suite`, `language`, `text` (Markdown), `provider`, `model`, `usage`, `evaluationIds[]`, `user`; index `{scope, key, createdAt: -1}` |

**Soft delete:** Evaluation, ModelProfile, Suite, Dataset, User, TaskResult, EntryResult and Sample also have
`deletedAt`, `deletedBy` and `deletedNote` (`models/softDelete.js`). Deleting an evaluation moves it, with its results,
to the Trash. Only **Delete permanently** in the Trash removes the documents. The job folder is never deleted. See
[Server internals](#11i-server-internals-runs-trash-approval-updates-reports). `Dataset.genKwargs` holds the dataset's own
generation settings.

---

## 11. Statistics

`services/stats.js`. Everything is unit-tested.

* **`choosePrimary(rows, task)`** picks the headline metric and filter the way evalkit does
  (`PRIMARY_METRICS` / `PRIMARY_FILTERS` order).
* **`combine(parts)`** computes the size-weighted mean over subtasks:
  * value = Σ(nᵢ/N)·vᵢ;
  * SE = √Σ(nᵢ/N)²·SEᵢ²;
  * only metrics that every finished subtask has are combined.
* **95% interval** = value ± 1.96·SE.
* **`summarizeEntry`** builds the `EntryResult` of one suite entry.
* **`pairedDifference(valuesA, valuesB)`** compares two runs on the same documents, using the mean
  of the per-document differences and its SE. For binary (0/1) outcomes the p-value comes from the
  **exact McNemar** test (`mcnemarExact`).
* **`unpairedDifference(a, seA, b, seB)`** uses a z-test from the two SEs.
* **`holmAdjust(pValues)`** applies the Holm-Bonferroni correction over the benchmarks of one
  comparison.
* **`direction(result, higherIsBetter)`** classifies a difference as better, worse or same, for
  metrics where higher or lower is better (e.g. perplexity).
* **`wilson(k, n)`** gives Wilson intervals for category breakdowns.

`analysis.compare` uses the paired test only when the headline metric matches the samples'
primary metric and both runs have the same document ids. Otherwise it falls back to the unpaired
test.

---

## 11a. Accounts and access control

* **Accounts** (`services/auth.js`, `routes/auth.js`): `User` (username, displayName, email, `source`
  `local|external`, scrypt `passwordHash` for local accounts, `provider` + `externalId` (issuer + `sub`, unique)
  for external ones, role `admin|user`) and `Session` (SHA-256 of a random 32-byte token, `expiresAt` with a
  TTL index, 30 days). The browser holds the token in the httpOnly, SameSite=Lax cookie `evd_session`.
  The first account becomes admin and adopts records that have no owner (dashboard models, suites,
  evaluations; project profiles stay shared). Failed sign-ins are throttled per username and address.
  No CORS headers: the API is same-origin only.
* **Endpoints**: `GET /api/auth/me` (also `external: {enabled, name, mock, signupUrl}`),
  `POST /api/auth/signup | login | logout | password` (logout returns `logoutUrl`, the service's end-session URL,
  for external accounts), `GET /api/auth/oidc/start?next=&signup=1`, `GET /api/auth/oidc/callback`.
  Everything else under `/api` requires a session (`requireUser`). **Administrators only** (`requireAdmin`):
  every dataset write (`inventory`, `inspect`, sync, upload, edit, delete, `inventory/refresh`),
  `GET /api/system`, `system/warmup`, `/api/users`, `jobs`, `jobs/import`, project imports of models and
  suites, reference imports / uploads / edits, `PUT /analysis/llm`, `POST /analysis/llm/test`.
  **Permissions** (`requirePermission(p)`, 403 `{error, permission}`; administrators pass every check):
  * `run`: `POST /evaluations`, `POST /evaluations/:id/duplicate`, and (in `startable`) start / resume / rerun;
  * `operate`: via `operatedEvaluation` / `canOperateEvaluation`, start / resume / rerun / cancel (stop, unqueue) /
    force-stop of **other users' public** evaluations (owners and admins pass without it);
  * `analysis`: `/analysis/leaderboard | compare | history | progress* | benchmark(s) | report | ai | training-report`
    (not `/analysis/overview`, `breakdown*`, `distribution`, `reference(s)`, which the Overview page and an
    evaluation's own tabs use);
  * `configure`: model and suite create / update / duplicate / reset / delete (`canEditModel`, `canEditSuite`).
  Rename, delete, exclude / restore, reimport, watch and `DELETE ?force=1` stay owner / admin
  (`managedEvaluation`). `POST /models/:id/check` stays open.
* **Users** (`routes/users.js`, admin): `GET /api/users` (accounts with `source`, `provider`, counts of
  evaluations / models / suites / live sessions; `permissions` effective), `PUT /:id/role {role}` (not your own;
  at least one admin stays), `PUT /:id/permissions {run?, operate?, analysis?, configure?}` (booleans; 400 for
  unknown keys or non-booleans, 409 for administrators; both PUTs send `auth:changed` with the new
  `publicUser` to room `user:<id>`, and `auth.jsx` merges it so menus and buttons change at once), `DELETE /:id` (not yourself, not the last admin; transfers the account's evaluations, models and
  suites to the deleting admin, deletes its sessions, clears the socket access cache and disconnects its sockets).
* **External sign-in** (`services/oidc.js`): OpenID Connect authorization-code flow with PKCE (S256), `state`
  bound to the httpOnly cookie `evd_oidc` (path `/api/auth/oidc`, 10 min) and a `nonce`. Discovery and JWKS are
  cached 10 min; the ID token's signature is verified with the JWKS (RS/PS 256-512, ES256/384) and `iss`, `aud`
  (`azp`), `exp`, `iat`, `nonce` are checked; user-info is read only when the token has no name claims.
  `auth.externalUser()` finds the account by (issuer, `sub`) or creates it (role user; admin if first) with a
  free username from `preferred_username` / email: an external account is never matched to an existing local
  account by name. `safeNext()` allows only same-site paths after sign-in. Sign-up sends `prompt=create`
  (or goes to `OIDC_SIGNUP_URL`). Errors return to `/login?error=…`.
* **Virtual account service** (`services/mockIdp.js`, `OIDC_MOCK=true`): a small OpenID Connect provider at
  `/mock-idp` (discovery, JWKS, authorize with sign-in and registration pages, token with PKCE, userinfo,
  end-session). Client id `eval-dashboard`, secret `OIDC_CLIENT_SECRET` or a built-in test value; accounts in
  the separate collection `mock_idp_accounts`; key, codes, tokens and its sessions in memory. Testing only:
  it accepts any redirect URI ending in `/api/auth/oidc/callback`. Connecting the real service: set
  `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` (and `OIDC_MOCK=false`); step by step, with the code changes
  for non-standard services, in [11h](#11h-connecting-the-real-account-service-offline-network).
* **Rules** (`services/access.js`): models have `owner` (null = shared) and `visibility`
  (`public` default | `private`). Evaluations copy `owner` (creator) and `visibility` (from the model);
  changing a model's visibility updates its evaluations. `evaluationFilter(user)` /
  `modelFilter(user)` = public or own; every list, detail, result, sample, log, export and analysis query
  goes through them (`visibleEvaluation`, `managedEvaluation`, `visibleModel`, `editableModel`). Hidden
  items answer **404**, not 403, so their existence is not revealed. `canEditModel` = `configure` and can see
  the model; `canEditSuite` = `configure`. **Permissions**: `User.permissions` `{run, operate, analysis,
  configure}` (booleans; a missing key = `DEFAULT_PERMISSIONS`: run and analysis on, the others off);
  `permissionsOf(user)` gives the effective set (all true for admins), `can(user, p)` checks one, and
  `publicUser()` (so `/auth/me` and `/users`) returns it. The user is read from MongoDB on every request, so a
  change applies to the next request.
* **Live updates** (`socket.js`): the handshake authenticates with the cookie; sockets join `users` and
  `user:<id>`. `emitEvaluation(id, …)` sends to `users` for public evaluations and to `user:<owner>` for
  private ones (access cached per evaluation, cleared on visibility changes); `eval:<id>` log rooms are
  joined only with view access.
* **Client**: `auth.jsx` (`AuthProvider`, `RequireAuth`, sign-in / sign-up page with the external buttons,
  password dialog, `can(p)`); `App.jsx` `AdminOnly` wraps Users / System / Settings / Import jobs,
  `NeedsPermission` wraps New evaluation (`run`) and the Analyze pages (`analysis`), and menu items with
  `admin` / `perm` are hidden (and empty groups); `pages/Users.jsx` (permission checkboxes, `PERMISSIONS`);
  Models / Suites show management actions with `can('configure')`, Datasets only to admins, and the suite
  editor is read-only otherwise (`ConfigProvider componentDisabled`);
  `api.js` raises `auth:expired` on 401; the socket connects only while signed in. List responses carry
  `canEdit` / `canManage` / `canOperate` / `canRun` (evaluations), `mine`, `ownerName` so pages show only
  allowed actions.

## 11b. Dataset verification

`server/python/verify_datasets.py <eval_project> <out.json> [--workers 4]` builds **every** leaf task that
has local files (or builds its own data) with lm-eval's TaskManager and evalkit's `inspect_task`, in
worker processes with a per-task timeout, and records `ok` (with document count and request type) or the
error. `export_catalog.py --verified <file>` uses it as the ground truth for "runnable" (evalkit's
`datacheck` only checks that files exist). Results live in `runtime/catalog/verified.json`; the
Datasets page's **Verify all** (`POST /api/datasets/sync {verify: true}`) re-runs it (~5 min for ~1,350
tasks), plain **Sync** reuses it. Datasets carry `verified`, `detail` (why leaves cannot run) and
`unavailableSubtasks`.

## 11c. Reference scores (storage)

Published scores of other models reuse the existing collections (`services/referenceStore.js`):

| Concept | Stored as |
|---|---|
| source (report, leaderboard, upload) | `Suite` `{category: 'reference', name: <key>, reference: {title, url, notes, benchmarks: {name: {setting, evalkit: [...]}}}}`; entries = benchmarks |
| reference model | `ModelProfile` `{category: 'reference', reference: {family, version, sizeB, activeB, kind, hfId}}` (not runnable) |
| published scores | `Evaluation` `{origin: 'reference', status: 'completed'}` per (source, model) + `EntryResult` per benchmark, `headline.value` = score / 100 |

`access.modelFilter` / `evaluationFilter` and the suite list exclude them, so the Configure, Evaluate and
Analyze sections only show your own data; the frontend's **Reference** section (`pages/ReferenceScores.jsx`)
shows them. Names are unique per category (`{category, name}` index). The former `referencesources`,
`referencemodels`, `referencescores` collections are migrated and dropped at startup
(`migrateLegacyReferences`).

### Reference data: mappings, EvalPlus, standings

* `evalkit` = the parts that make up "your" value; `evalkit_alt` = alternative part lists tried in
  order (HumanEval → `humaneval`, else `humaneval_instruct`; MBPP 3-shot → `mbpp`, else
  `mbpp_instruct`). `ourBenchmark()` also returns `uses` (the suite entries used).
* Map only when the published setting matches the lm-eval task: `MAPPINGS` (by name) and
  `SETTING_MAPPINGS` (name + setting regex) in `scripts/build-reference-tables.py`; tables from
  `scripts/reference-sources/*.py` (Qwen2.5 / Qwen2.5-Coder reports, Llama 3.x, OLMo 2, SmolLM2, Phi,
  Gemma 2, Mistral cards) follow the same rules. Numbers are always parsed from the source —
  except the 2026 frontier launch tables (`scripts/reference-sources/frontier_2026.py`: Anthropic Fable
  5.2 / Opus 5.5, OpenAI GPT-6 Astra, Google Gemini 4 Argon / Hydrogen), transcribed from the official pages'
  text on 2026-12-01 because they have no parseable table; ambiguous and non-0-100 rows are left out.
* Load `references/*.yaml` into a database without restarting: `npm --prefix server run refs:import
  [-- --uri <mongodb uri>]` (`server/scripts/import-references.mjs` → `importDashboardReferences()`).
* `docs/projects-lecture/build/sota.py` pools published scores per benchmark for the decks (own vendor's
  value first) → `sota.json`, `frontier.json` (newest models × shared benchmarks).
* `importEvalPlus()` downloads `https://evalplus.github.io/results.json` (source key `evalplus`;
  HumanEval / HumanEval+ / MBPP / MBPP+); auto-imported once at start, or
  `POST /api/references/import {kind: 'evalplus'}`.
* `evaluationStandings(ev, {sources})` (`GET /api/references/standings`): sessions =
  (source, benchmark) with `refs`, `ours` (incl. `uses`), plus `entries`, `sources`, `sourceInfo`,
  model metadata. `pages/ReferenceStandings.jsx` groups sessions by `uses` and your value (one row
  per benchmark of your evaluation, split when sources compute your score differently), pools models
  (one score per model, non-leaderboard sources first), ranks against the row's single value of yours
  (rank = models scoring higher + 1), applies filters, computes the Average over models with **every**
  benchmark (`partial` counts the rest) and flags rankings with fewer than 10 published models.
  Invariant: in every ranking all rows above you score higher and none below does. The server's
  `aggregate` follows the same rule.

## 11d. Dataset inventory

The catalog lists everything eval_project could run; the **inventory** is the part the team works with. **Test suites are the source of truth** (`services/inventory.js`):

| `inventory` | `inventoryReason` | Meaning | UI |
|---|---|---|---|
| `active` | `suite` | Used by at least one own suite (`category ≠ 'reference'`); `inSuites` lists them. | Datasets page, **In use** |
| `active` | `manual` | Added by hand (`activatedBy`, `activatedAt`); stays active even when no suite uses it. | blue *added* tag |
| `pending` | `null` | Everything else. | **Candidates**, *Add datasets* dialog |

* `refreshInventory()` recomputes everything from `Suite.tasks[].name`: a bulk `$set {inventory: 'active', inSuites}` per used name (in chunks of 500), reason `suite` unless `manual`; unused non-manual datasets → `pending`, `inSuites: []`; unused manual ones stay active. Returns `{active, pending, usedBySuites, unknown}` (`unknown` = suite entries with no catalog entry).
* It runs at server start (`index.js`, after `autoloadDatasets`) and after **every** successful non-GET request on `/api/suites` except `/preview` (a `res.on('finish')` middleware at the top of `routes/suites.js`), and on `POST /api/datasets/inventory/refresh` (admin, no UI button).
* `addToInventory(names, user)` — `POST /api/datasets/inventory {names}`, any user — sets active + manual on non-active names; returns `{added}`.
* `removeFromInventory(names)` — `POST /api/datasets/inventory {names, action: 'remove'}`, admin — sets pending except for names still in a suite; returns `{removed, keptBecauseUsed}`.
* `GET /api/datasets?inventory=active|pending` filters (pending = `{$ne: 'active'}`); `GET /api/datasets/facets` returns `inventory: {active, pending}` counted over the whole catalog. The Overview counts (`services/analysis.js` `overview`) are `datasets` = active and `benchmarks` = pending and not unavailable.
* The suite editor (`GET /api/datasets/options`) still offers the whole runnable catalog, so adding any dataset to a suite activates it.

---

## 11e. Training progress analysis

`services/progress.js` powers Model progress, Benchmark view, the training overview and checkpoint alerts. All functions take a Mongo `scope` (normally `evaluationFilter(req.user)`) and only read **completed** evaluations.

| Concept | Definition in the code |
|---|---|
| Order | `orderEvaluations`: by `checkpoint.step` when every evaluation has a numeric step, otherwise by date (`finishedAt \|\| startedAt \|\| createdAt`). |
| Score | `EntryResult.headline.value`; proportions (`stats.isProportion(metric)`) ×100, standard errors likewise. Non-numeric headlines are skipped. |
| Core benchmarks | Proportion benchmarks with a value in at least `ceil(n / 2)` of the `n` evaluations (`commonBenchmarks`). |
| `meanCommon` · `meanAll` · `coverage` | Per evaluation: mean over the core benchmarks it has · mean over all its proportion benchmarks · (core benchmarks it has) / (all core benchmarks). |
| Partial evaluation | `coverage < 0.5` (when there are core benchmarks). Excluded from `modelInsights` comparisons, the training overview and the default “What changed” pair. |
| Significance | `compareScores(a, b)`: `sig = \|b − a\| > 1.96·√(se_a² + se_b²)`; without both SEs, `\|b − a\| ≥ 2`. Direction respects `higher_is_better`. (The client's What-changed chart uses the same formula but colours a bar by direction when there is no SE.) |

#### `modelInsights(evaluations, benchmarks, common)`

| `kind` | severity | Rule (over substantial evaluations, n of them) |
|---|---|---|
| `single` | info | n = 1. |
| `overall` | good / warning / info | n ≥ 2: mean over the proportion benchmarks first and last share; good if Δ > 0.5, warning if Δ < −0.5. |
| `partial` | info | Evaluations with coverage < 0.5 (names, first 4). |
| `improved` / `regressed` | good / warning | Previous → latest, significant per benchmark; sorted by \|Δ\|; carry `benchmarks[]`. |
| `past-best` | warning | Benchmark whose best evaluation is not the latest and is significantly better than the latest. |
| `plateau` | info | n ≥ 3 and the last 3 `meanCommon` span < 1 point. |
| `coverage` | info | Benchmarks with values earlier but none in the latest (first 8 listed). |
| `weakest` | info | Latest has ≥ 4 higher-is-better proportion benchmarks: lowest 3, highest 2. |
| `reference-behind` / `-ahead` | warning / good | `referenceGaps(latest substantial)`: `suggestModels(ev, {limit: 6})`, `compareWithReferences`; per benchmark ours − median of the published values; ≤ −3 behind, ≥ +3 ahead (top 5). Skipped with `references=false`. |

#### `benchmarkHistory(entry)` and `benchmarkInsights`

Per model: points ordered as above, `first`, `best` (direction-aware), `latest`, `change` = latest − first; models sorted by latest. Findings: `empty`, `leader`, `spread` (latest max − min), `improving` / `declining` (|change| ≥ 1, top 5), `noise` (`1.96 × mean SE` over all points), `saturated` (leader latest ≥ 90, higher is better).

#### `progressOverview(scope, {limit: 60})`

For each of up to 60 models from `progressModels` (most recently finished first): `modelProgress` on the most-used suite without references; substantial evaluations with a `meanCommon`; `first`, `best`, `latest`, `delta`, `trend[]`, and `state` = `single` (one) → `regressed` (a `regressed` finding) → `plateau` → `improving` (Δ > 0.5) → `declining` (Δ < −0.5) → `flat`. It calls `modelProgress` once or twice per model — fine for tens of models, the first thing to cache if it gets slow.

### Checkpoint alerts

1. **Trigger**: `runner.finish()` with status `completed` → `notifyCheckpointChanges(id)` (dynamic import of `progress.js`, errors only logged). Only for runs the dashboard started — not for imported or followed jobs.
2. **Compare**: `checkpointAlert(id)`: skips non-completed and `origin: 'reference'`; scope = what the evaluation's audience can see (owner only for private, public otherwise); `modelProgress(model, {suite: same suite})`; the evaluation's predecessor in training order; significant changes per benchmark. `null` if it is the first or nothing changed.
3. **Payload**: `{_id, name, model, suite, label, previous: {_id, label}, meanFrom, meanTo, regressed: [{entry, from, to, better}], improved: […]}` — structured, so the browser words it in its language.
4. **Emit**: `emitEvaluation(id, 'evaluation:alert', alert)`: only users who can see the evaluation receive it.
5. **Show**: `App.jsx` `useSocketEvent('evaluation:alert')` → antd `notification.warning` (`duration: 0`) when `regressed` is non-empty, else `notification.success` (8 s), with a button to `/analysis/progress?model=&suite=`.

`GET /api/analysis/progress/alert/:id` returns the same object (or `null`) for an evaluation the user can see — handy for testing the rule without running anything.

---

## 11f. Analysis LLM

`services/llm.js` wraps one optional, stronger model used by [AI analysis](#analyze-with-ai). Its config is a single `Setting` document, `key: 'analysisLlm'`, edited on the Settings page (`pages/Settings.jsx`, sidebar section Manage, which renders `LlmCard` from `pages/System.jsx`).

| Field | Default | `cleanLlmConfig` rule |
|---|---|---|
| `enabled` | `false` | Boolean. |
| `provider` | `'anthropic'` | `anthropic` \| `openai`. |
| `model` | `'claude-opus-5-5'` | Required, trimmed. |
| `baseUrl` | `''` | Trimmed; for `openai` must start with `http(s)://`. |
| `apiKeyEnv` | `'ANTHROPIC_API_KEY'` | Must match `^[A-Za-z_][A-Za-z0-9_]*$` (or be empty). |
| `effort` | `'high'` | `low \| medium \| high \| xhigh \| max` (Anthropic `output_config.effort`). |
| `maxTokens` | `16000` | Clamped to 256–64000. |
| `temperature` | `0.2` | Clamped to 0–2 (OpenAI-compatible only). |
| `timeoutS` | `300` | Clamped to 10–1800. |

#### anthropic

`new Anthropic({apiKey: process.env[apiKeyEnv], baseURL?, timeout, maxRetries: 2})`; `messages.create` with `thinking: {type: 'adaptive'}` and `output_config: {effort}`. For models in `FALLBACK_MODELS` (claude-fable-5-2, claude-fable-5-1, claude-opus-5-5, claude-opus-5, claude-sonnet-5-5) it uses `beta.messages.create` with `betas: ['server-side-fallback-2026-07-01']` and `fallbacks: 'default'`. Only `text` blocks are returned; `stop_reason: 'refusal'` → error; `max_tokens` → `truncated`. Without a key in the named variable the SDK resolves credentials itself.

#### openai

`POST {baseUrl}/chat/completions` with `{model, max_tokens, temperature, messages: [system, user]}`, `Authorization: Bearer` only if the variable is set, `AbortSignal.timeout`. `<think>…</think>` is stripped (reasoning models on vLLM); `finish_reason: 'length'` → `truncated`.

| Error | HTTP |
|---|---|
| Not enabled; OpenAI-compatible without base URL | 409 |
| Anthropic `AuthenticationError` (message names the variable), `NotFoundError` (model), `BadRequestError`, other `APIError`, network; OpenAI-compatible non-2xx / unreachable / empty text; refusal; no text | 502 |
| Anthropic `RateLimitError` | 503 |
| Invalid settings (`cleanLlmConfig`) | 400 |

---

## 11g. Internationalization

English is the source language; Japanese is the second. **The English text is the key.**

| Piece | Role |
|---|---|
| `client/src/i18n.jsx` | `I18nProvider` holds `lang`; initial value from `localStorage['eval-dashboard-lang']`, else `navigator.language` starting with `ja` → `ja`, else `en`. Sets `dayjs.locale` and `<html lang>`. `useI18n()` → `{t, lang, setLang}`; `LANGUAGES` drives both language menus. |
| `t(key, vars)` | Dictionary lookup (missing → the key itself), then `{name}` placeholders. If any value is a React element the result is an array of fragments, so links can sit inside a sentence in any word order. |
| `tk(key)` | Identity function marking module-level constants (menu items, option lists) for the checker; translate with `t(value)` when rendering. |
| `client/src/i18n/ja.js` | `{...shell, ...configure, ...evaluate, ...analysis, ...reference}` from `i18n/ja/*.js` (later wins). |
| `App.jsx` | antd `ConfigProvider locale={lang === 'ja' ? jaJP : enUS}` and a Japanese font stack. |
| `client/src/api.js` | Header `X-UI-Lang` on every request; `useApi` includes `lang` in its cache key, so data reloads on a switch. |
| `server/src/services/messages.js` | `msg(key, vars)` → `{text, key, vars}` (English text filled in); `requestLang(req)` (header, then `?lang=`, default en); `localizeMessages(list, lang)` at the route edge; `JA` templates; `dictionaryProblems()` checks placeholders. |
| `client/scripts/i18n-check.mjs` | Scans `src/**/*.{js,jsx,ts,tsx}` (not `i18n/`, not `i18n.jsx`) for literal `t('…')` / `tk('…')` keys; reports missing translations by file, placeholder mismatches, conflicting translations of one key across area files, and with `--unused` dictionary keys no file uses. `npm run i18n:check` = `--strict` (exit 1 on any problem). |

Not translated on purpose: server error messages (`httpError` texts), names, logs, and the AI report input (the LLM is told the answer language instead).

---

## 11h. Connecting the real account service (offline network)

This section is for the developer who replaces the virtual account service with the organization's real
one, on a network without internet access. It goes through the sign-in code one piece at a time: what each
piece sends and receives, which `.env` setting controls it, and how to change the code where the real
service differs from standard OpenID Connect. Each code change names its file and function; line numbers
are those of the version in which this section was written, so if they have moved, search for the quoted code.

Every code change in this section was applied to a copy of the dashboard and tested end to end (2026-12-21):
against the virtual service with non-standard claim names, groups and a registration endpoint, without discovery
and ID tokens, and with a stand-in for Keycloak's admin API. The scripts were run on a test database.

A standard OpenID Connect service (Keycloak, Microsoft Entra ID / AD FS, Okta, Authentik, Gluu and others)
needs only steps 1 to 4 and 9 to 10. The code changes in steps 5 to 8 are for services that need extra
parameters, send user information under other names, or should control who may enter.

The examples use these values; replace them with yours:

| | Example |
|---|---|
| Dashboard address (what people open in the browser) | `http://evaldash.lab.local:4000` |
| Account service: Keycloak, realm `lab` (issuer URL) | `https://sso.lab.local/realms/lab` |
| Address of the account service on the network | `10.0.0.20` |
| Client id / secret registered for the dashboard | `eval-dashboard` / `Zq9…` |
| Certificate authority of the service's HTTPS certificate | `D:\certs\lab-root-ca.pem` |

Keycloak is used because it is the most common self-hosted service. Other products have the same settings
under other names in their admin console.

### How sign-in works, and where each step is in the code

| # | What happens | Code | Settings |
|---|---|---|---|
| 1 | The sign-in page shows "Sign in with …" and "Create an account with …" | `client/src/auth.jsx` `AuthPage` (line 98); data from `GET /api/auth/me` → `publicOidcInfo()` (`server/src/services/oidc.js:40`) | `OIDC_NAME`, `OIDC_SIGNUP_URL` |
| 2 | The browser opens `/api/auth/oidc/start`; the server reads the service's discovery document, creates `state`, `nonce` and the PKCE verifier, and redirects to the service | `routes/auth.js:29` → `startUrl()` (`oidc.js:145`) | `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_SCOPES`, `OIDC_REDIRECT_URI` |
| 3 | The service shows its own sign-in or registration page, then sends the browser back to `/api/auth/oidc/callback?code=…&state=…` | the service | its client settings (step 2) |
| 4 | The server exchanges the code for tokens, verifies the ID token, reads user information if needed, and builds the identity `{provider, externalId, username, displayName, email}` | `routes/auth.js:39` → `finish()` (`oidc.js:162`) | `OIDC_CLIENT_SECRET` |
| 5 | The dashboard account is found by (issuer, `sub`) or created | `externalUser()` (`server/src/services/auth.js:84`) | code only (step 7) |
| 6 | A session cookie is set and the browser returns to the page it started from | `routes/auth.js:45-49` | |
| 7 | Sign-out: `POST /api/auth/logout` returns the service's end-session URL; the browser goes there and the service sends it back to `/login` | `routes/auth.js:76` → `endSessionUrl()` (`oidc.js:196`) | |

Two kinds of connection are involved, and on an offline network both must work:

* **Browser to service** (steps 2, 3, 7): each user's PC must resolve and reach `sso.lab.local`.
* **Dashboard server to service** (step 4: discovery, keys, token, user information): the machine (or Docker
  container) running the dashboard must resolve and reach the same name, and trust its certificate.

### Step 1. Collect what you need from the service administrator

| Item | Example | Used in |
|---|---|---|
| Issuer URL | `https://sso.lab.local/realms/lab` | `OIDC_ISSUER` (step 4) |
| Discovery document at `<issuer>/.well-known/openid-configuration`? | yes | if not: step 4b |
| Client id and secret for the dashboard | `eval-dashboard` / `Zq9…` | `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` |
| How the client authenticates at the token endpoint | `client_secret_basic` | automatic; step 5b if it fails |
| ID token signing algorithm | `RS256` | must be RS256/384/512, PS256/384/512, ES256 or ES384 |
| Claim names: user id, login name, display name, email, groups | `sub`, `preferred_username`, `name`, `email`, `groups` | step 6 |
| Can people register themselves? Where? | yes, on the sign-in page | step 7 |
| Certificate authority of the HTTPS certificate | internal: `lab-root-ca.pem` | step 3 |
| Does the service support sign-out (end-session endpoint)? | yes | step 8 |

The dashboard refuses ID tokens signed with `HS256` (a shared secret). Ask for RS256: in Keycloak,
**Clients → eval-dashboard → Advanced → Fine grain OpenID Connect configuration → ID token signature algorithm**.

### Step 2. Register the dashboard at the service

Register the dashboard as an OpenID Connect client with these values:

| Setting | Value |
|---|---|
| Client type | OpenID Connect, confidential (with a client secret) |
| Grant / flow | Authorization code ("standard flow"); no implicit flow, no direct access grants |
| Redirect URI (exact) | `http://evaldash.lab.local:4000/api/auth/oidc/callback` |
| Post-logout redirect URI | `http://evaldash.lab.local:4000/login` |
| PKCE | S256 (the dashboard always sends it) |
| Scopes | `openid profile email` (plus a groups scope if step 7 uses groups) |

In Keycloak:

1. **Clients → Create client**: Client type *OpenID Connect*, Client ID `eval-dashboard` → Next.
2. **Client authentication** *On*; **Authentication flow**: only *Standard flow* → Next.
3. **Valid redirect URIs** `http://evaldash.lab.local:4000/api/auth/oidc/callback`;
   **Valid post logout redirect URIs** `http://evaldash.lab.local:4000/login` → Save.
4. **Credentials** tab: copy the *Client Secret*.
5. **Advanced** tab → *Proof Key for Code Exchange Code Challenge Method* `S256`.
6. For self-registration (step 7): **Realm settings → Login → User registration** *On*.

Register every address people use to open the dashboard. If some open `http://10.0.0.30:4000`
and others `http://evaldash.lab.local:4000`, either register both redirect URIs or make everyone use one
address (see `OIDC_REDIRECT_URI` in step 4).

### Step 3. Make the service reachable from the dashboard server

Test the connection with the dashboard's own Node.js. Run this on the dashboard machine, from the
`eval_dashboard` folder. It uses the same network stack and certificate store as the server, unlike a
browser or `curl`:

```powershell
.\.tools\node\node.exe -e "fetch('https://sso.lab.local/realms/lab/.well-known/openid-configuration').then(r=>r.json()).then(d=>console.log('OK', d.issuer, d.authorization_endpoint)).catch(e=>console.error('FAILED', e.cause?.code || e.message))"
```

`OK https://sso.lab.local/realms/lab https://sso.lab.local/realms/lab/protocol/openid-connect/auth` means
the server side is ready. The usual failures:

| Output | Cause | Fix |
|---|---|---|
| `FAILED ENOTFOUND` | the name does not resolve (no DNS on the network) | add `10.0.0.20  sso.lab.local` to `C:\Windows\System32\drivers\etc\hosts` (Linux: `/etc/hosts`) on the dashboard machine **and on every user's PC**; Docker: `extra_hosts`, below |
| `FAILED ECONNREFUSED` / `ETIMEDOUT` | wrong port, the service is down, or a firewall | check the port; open it between the two machines |
| `FAILED UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `SELF_SIGNED_CERT_IN_CHAIN`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` | the HTTPS certificate is issued by an internal certificate authority that Node.js does not know | one of the three options below |
| `FAILED ERR_TLS_CERT_ALTNAME_INVALID` | the certificate is for another name | use the name the certificate was issued for (in `OIDC_ISSUER` and in the hosts file) |

**Internal certificate authority.** Node.js does not use the Windows certificate store by default, so a
certificate that browsers accept can still fail in the server. Choose one option:

1. **`NODE_EXTRA_CA_CERTS`** (no code change). Node.js reads it only when the process starts, so putting it in
   `.env` has **no effect**: `.env` is read later, by `config.js`. Set it in the script that starts the server.

   **File:** `scripts/start-services.ps1`, section `# 2. dashboard server`, just before `Start-Process -FilePath $node`:

   ```powershell
   $env:NODE_EXTRA_CA_CERTS = 'D:\certs\lab-root-ca.pem'   # + internal CA of the account service
   ```

   **File:** `scripts/start.sh` (Linux), before `exec node src/index.js`:

   ```sh
   export NODE_EXTRA_CA_CERTS=/opt/certs/lab-root-ca.pem   # + internal CA of the account service
   ```

2. **`--use-system-ca`**, if IT has already installed the CA in the Windows certificate store. Node.js 22.23 (in `.tools/node`) supports it.

   **File:** `scripts/start-services.ps1`, the same `Start-Process` line:

   ```powershell
   Start-Process -FilePath $node -ArgumentList '--use-system-ca','src/index.js' -WorkingDirectory (Join-Path $root 'server') -WindowStyle Hidden `
   ```

3. **In code, with a path in `.env`** (works for every way of starting the server):

   **File:** `server/src/config.js`, inside `oidc: { … }`:

   ```js
       /** PEM file with the certificate authority (or authorities) of the account service's HTTPS certificate */
       caFile: env('OIDC_CA_FILE', ''),
   ```

   **File:** `server/src/services/oidc.js`, after the imports at the top:

   ```js
   import fs from 'node:fs';
   import tls from 'node:tls';

   // + trust the account service's internal certificate authority (added to Node's built-in list, not replacing it)
   if (config.oidc.caFile) {
     const pems = fs.readFileSync(config.oidc.caFile, 'utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
     tls.setDefaultCACertificates([...tls.getCACertificates('default'), ...pems]);
   }
   ```

   Then add `OIDC_CA_FILE=D:\certs\lab-root-ca.pem` to `.env`. This applies to every HTTPS connection the server
   makes, including the analysis LLM.

**Docker.** `docker-compose.yml` passes all `OIDC_*` settings and `NODE_EXTRA_CA_CERTS` into the container.
Put them in `.env.docker`. The container needs the name and the certificate file too:

**File:** `docker-compose.yml`, service `dashboard`:

```yaml
    extra_hosts:
      - "host.docker.internal:host-gateway"
      - "sso.lab.local:10.0.0.20"                  # + the account service (no DNS on the network)
    volumes:
      - ./certs/lab-root-ca.pem:/certs/lab-root-ca.pem:ro   # + its certificate authority
```

and in `.env.docker`: `NODE_EXTRA_CA_CERTS=/certs/lab-root-ca.pem`.

**Clocks.** ID tokens are accepted only within 120 seconds of their issue time (`iat`) and expiry time (`exp`)
(`checkClaims()`, `oidc.js:116`). Machines without internet access often drift. Sync the dashboard machine
and the service with the same time server on the network (Windows: `w32tm /config /manualpeerlist:10.0.0.1
/syncfromflags:manual /update` then `w32tm /resync`; Linux: `timedatectl` with chrony). Otherwise sign-in fails
with "the ID token has expired" or "is issued in the future".

**One name for everyone.** The server compares the `issuer` in the discovery document with `OIDC_ISSUER`
(a trailing slash does not matter). The browser is sent to the `authorization_endpoint` from that document.
So the service must publish the name that both the server and the browsers use. In Keycloak this comes from
its `hostname` setting (`KC_HOSTNAME=sso.lab.local`). Do not point the server at an internal name
such as `http://keycloak:8080` while browsers use `sso.lab.local`: the issuer would not match.

### Step 4. Configure the service URLs

#### 4a. Services with a discovery document (standard)

**File:** `.env` (Docker: `.env.docker`):

```ini
# External account service
OIDC_ISSUER=https://sso.lab.local/realms/lab
OIDC_CLIENT_ID=eval-dashboard
OIDC_CLIENT_SECRET=Zq9...
OIDC_NAME=Lab account
OIDC_SCOPES=openid profile email
OIDC_REDIRECT_URI=http://evaldash.lab.local:4000/api/auth/oidc/callback
OIDC_MOCK=false
```

| Setting | Meaning |
|---|---|
| `OIDC_ISSUER` | the service's issuer URL; the server reads `<issuer>/.well-known/openid-configuration` (cached 10 min) to find every other URL. It is also stored with each external account (`User.provider`): **changing it later makes existing external accounts unreachable** (step 9) |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | from step 2 |
| `OIDC_NAME` | the button text: "Sign in with Lab account" |
| `OIDC_SCOPES` | sent as `scope`; must contain `openid` |
| `OIDC_REDIRECT_URI` | optional. Without it the server uses `<address the browser used>/api/auth/oidc/callback`. Set it when the dashboard is reached through several addresses or through a reverse proxy, so the value always matches the registered one |
| `OIDC_SIGNUP_URL` | optional, step 7b |
| `OIDC_MOCK` | `false`: the virtual service at `/mock-idp` is switched off. While `OIDC_ISSUER` is set it is not used anyway, but it would still be served |

`.env` is read at start: restart the server (`scripts\start-services.ps1` after stopping the old process, or
`docker compose --env-file .env.docker up -d`). Then check:

```powershell
curl.exe -s http://evaldash.lab.local:4000/api/auth/me
# {"user":null,...,"external":{"enabled":true,"name":"Lab account","mock":false,"signupUrl":"/api/auth/oidc/start?signup=1"}}
```

**Reverse proxy on another machine** (for example nginx with HTTPS in front of port 4000). The server trusts
`X-Forwarded-*` headers only from the same machine, so it would build `http://` URLs. Either set
`OIDC_REDIRECT_URI`, or let it trust the proxy:

**File:** `server/src/app.js:35`:

```js
  app.set('trust proxy', ['loopback', '10.0.0.5']);   // CHANGED: + the reverse proxy's address
```

#### 4b. Services without a discovery document (plain OAuth 2.0, older products)

When `<issuer>/.well-known/openid-configuration` does not exist, give the endpoints in `.env` and use them instead of discovery.

**File:** `.env`:

```ini
OIDC_ISSUER=https://auth.lab.local
OIDC_AUTHORIZATION_URL=https://auth.lab.local/oauth/authorize
OIDC_TOKEN_URL=https://auth.lab.local/oauth/token
OIDC_USERINFO_URL=https://auth.lab.local/api/me
# only if the service issues signed ID tokens:
OIDC_JWKS_URL=https://auth.lab.local/oauth/jwks
OIDC_END_SESSION_URL=https://auth.lab.local/logout
# plain OAuth 2.0 services often reject the "openid" scope
OIDC_SCOPES=profile email
```

`OIDC_ISSUER` stays required: it identifies the service in `User.provider`, and it is compared with the
`iss` claim of ID tokens.

**File:** `server/src/config.js`, inside `oidc: { … }`:

```js
    /** endpoints of a service without a discovery document (empty: read <issuer>/.well-known/openid-configuration) */
    endpoints: {
      authorization_endpoint: env('OIDC_AUTHORIZATION_URL', ''),
      token_endpoint: env('OIDC_TOKEN_URL', ''),
      userinfo_endpoint: env('OIDC_USERINFO_URL', ''),
      jwks_uri: env('OIDC_JWKS_URL', ''),
      end_session_endpoint: env('OIDC_END_SESSION_URL', ''),
    },
```

**File:** `server/src/services/oidc.js`, first lines of `discover()` (line 69):

```js
export async function discover(issuer) {
  // + a service without a discovery document: the endpoints come from .env
  const fixed = config.oidc.endpoints;
  if (fixed.authorization_endpoint && issuer === config.oidc.issuer) return { issuer, ...fixed };
  const hit = discoveryCache.get(issuer);
  // … unchanged …
```

A plain OAuth 2.0 service sends no ID token, so the user is identified through the user-info URL instead.

**File:** `server/src/services/oidc.js`, in `finish()`. Replace these three lines (180-182):

```js
  if (!tokens.id_token) throw new Error('the account service sent no ID token (is "openid" in OIDC_SCOPES?)');
  const claims = await verifyJwt(tokens.id_token, doc.jwks_uri);
  checkClaims(claims, { issuer: doc.issuer, clientId: s.clientId, nonce: p.nonce });
```

with:

```js
  let claims;
  if (tokens.id_token) {
    claims = await verifyJwt(tokens.id_token, doc.jwks_uri);
    checkClaims(claims, { issuer: doc.issuer, clientId: s.clientId, nonce: p.nonce });
  } else {
    // plain OAuth 2.0: the access token came straight from the token endpoint over the server's own connection,
    // so the user-info answer identifies the person
    if (!doc.userinfo_endpoint || !tokens.access_token) throw new Error('the account service sent neither an ID token nor an access token');
    claims = await getJson(doc.userinfo_endpoint, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    claims.sub ??= claims.id ?? claims.user_id ?? claims.uid;   // services that name the user id differently
    if (claims.sub === undefined || claims.sub === null || claims.sub === '') throw new Error('the user-info answer has no user id');
  }
```

The user id (`sub` here) must never change for a person and never be reused for someone else. Use the
service's internal id, not an email address that may change.

### Step 5. Parameters sent to the service

#### 5a. The authorization request (browser to service)

`startUrl()` (`oidc.js:145`) builds the URL the browser is sent to. It sends:

| Parameter | Value |
|---|---|
| `response_type` | `code` |
| `client_id` | `OIDC_CLIENT_ID` |
| `redirect_uri` | `OIDC_REDIRECT_URI`, or `<address>/api/auth/oidc/callback` |
| `scope` | `OIDC_SCOPES` (default `openid profile email`) |
| `state` | random; also stored in the httpOnly cookie `evd_oidc` (10 min) and checked at the callback |
| `nonce` | random; must come back inside the ID token |
| `code_challenge`, `code_challenge_method` | PKCE: SHA-256 of a random verifier, `S256` |
| `prompt` | `create`, only for "Create an account with …" (step 7) |

**Extra fixed parameters.** Some services need more parameters. Examples: `kc_idp_hint=ldap` (Keycloak: go
straight to a linked directory), `acr_values=…` (a sign-in level), `audience=…`, `resource=…`, `domain_hint=…`.
Add a setting for them:

**File:** `server/src/config.js`, inside `oidc: { … }`:

```js
    /** extra parameters of the authorization request, as a query string: "kc_idp_hint=ldap&acr_values=pwd" */
    authParams: env('OIDC_AUTH_PARAMS', ''),
```

**File:** `server/src/services/oidc.js`, in `startUrl()`, after `if (signup) q.set('prompt', 'create');` (line 157):

```js
  for (const [k, v] of new URLSearchParams(config.oidc.authParams)) q.set(k, v);   // + OIDC_AUTH_PARAMS
```

and in `.env`: `OIDC_AUTH_PARAMS=kc_idp_hint=ldap`.

**Parameters that differ per person.** Example: show the service's pages in the dashboard's language
(`ui_locales`). The value has to come from the browser, through the start URL:

**File:** `client/src/auth.jsx`, `externalUrl()` (line 65) and its two calls in `AuthPage`:

```jsx
function externalUrl(base, lang) {   // CHANGED: + lang
  const here = window.location.pathname === '/login' ? '/' : `${window.location.pathname}${window.location.search}`;
  return base.startsWith('/api/auth/oidc/start') ? `${base}${base.includes('?') ? '&' : '?'}next=${encodeURIComponent(here)}&lang=${lang}` : base;
}
// in AuthPage:
//   href={externalUrl('/api/auth/oidc/start', lang)}     and     href={externalUrl(external.signupUrl, lang)}
```

**File:** `server/src/routes/auth.js`, route `/oidc/start` (line 31):

```js
    const { url, state } = await startUrl(req, { next: req.query.next, signup: req.query.signup === '1', lang: req.query.lang });
```

**File:** `server/src/services/oidc.js`, `startUrl()`:

```js
export async function startUrl(req, { next, signup, lang }) {   // CHANGED: + lang
  // … unchanged until the line with prompt …
  if (signup) q.set('prompt', 'create');
  if (/^[a-z]{2}(-[A-Z]{2})?$/.test(lang || '')) q.set('ui_locales', lang);   // + "ja", "en"
```

Only pass values that are checked like this. Anything from the query string comes from the browser.

#### 5b. The token request (dashboard server to service)

`finish()` (`oidc.js:170-179`) posts `application/x-www-form-urlencoded` to the token endpoint:

| Parameter | Value |
|---|---|
| `grant_type` | `authorization_code` |
| `code` | from the callback |
| `redirect_uri` | the same value as in 5a |
| `code_verifier` | the PKCE verifier from 5a |
| client authentication | HTTP Basic `client_id:client_secret` (URL-encoded, as RFC 6749 requires) if the discovery document lists `client_secret_basic` or lists nothing; otherwise `client_id` and `client_secret` in the body (`client_secret_post`) |

If the token endpoint answers `invalid_client` although the secret is right, the service probably wants the
other method. This often happens with secrets that contain `+`, `/` or `=`, which some services do not
URL-decode. Force one:

**File:** `server/src/config.js`, inside `oidc: { … }`:

```js
    /** client_secret_basic | client_secret_post; empty: what the discovery document offers */
    tokenAuth: env('OIDC_TOKEN_AUTH', ''),
```

**File:** `server/src/services/oidc.js`, `finish()`, line 172:

```js
  const methods = config.oidc.tokenAuth ? [config.oidc.tokenAuth] : (doc.token_endpoint_auth_methods_supported || ['client_secret_basic']);   // CHANGED
```

Extra token parameters (for example `audience` for an API) go right after `const body = new URLSearchParams(…)` (line 170):

```js
  body.set('audience', 'eval-dashboard');   // + only if the service asks for it
```

### Step 6. Retrieving user information

`finish()` turns the service's answer into the identity used to find or create the account (`oidc.js:183-191`):

| Dashboard field | Taken from | When it is used |
|---|---|---|
| `externalId` | `sub` (required) | every sign-in: the account is found by (`OIDC_ISSUER`, `sub`) |
| `username` | `preferred_username`, else `nickname`, else the part of `email` before `@`, else the display name; lowercased, other characters become `-`, `-2`, `-3` … added if taken | only when the account is created; it never changes later |
| `displayName` | `name`, else `preferred_username` | at creation and updated at every sign-in |
| `email` | `email` | at creation and updated at every sign-in |

The claims come from the ID token. The user-info endpoint is called only when the ID token has none of
`preferred_username`, `email` and `name`.

**First see what the service sends.** Add a temporary line in `finish()` after `checkClaims(…)` (line 182),
sign in once, and read `runtime\logs\server.out.log`:

```js
  console.log('[oidc] ID token claims', JSON.stringify(claims));   // TEMPORARY: remove after checking (personal data in the log)
```

#### 6a. Other claim names

Example: the service sends the login name as `employee_no`, the name as `full_name`, the email as `mail`,
and groups as `realm_access.roles`. Make the claim names settings.

**File:** `server/src/config.js`, inside `oidc: { … }`:

```js
    /** claim names (a dot reaches into objects: "realm_access.roles") */
    claims: {
      username: env('OIDC_USERNAME_CLAIM', 'preferred_username'),
      displayName: env('OIDC_NAME_CLAIM', 'name'),
      email: env('OIDC_EMAIL_CLAIM', 'email'),
      groups: env('OIDC_GROUPS_CLAIM', 'groups'),
    },
```

**File:** `server/src/services/oidc.js`, end of `finish()`. Replace the `return { identity: …, next: p.next };` block (lines 188-191) with:

```js
  const pick = (path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), info);
  const c = config.oidc.claims;
  const groups = pick(c.groups);
  return {
    identity: {
      provider: s.issuer,
      externalId: String(claims.sub),
      username: pick(c.username) || info.preferred_username || info.nickname,
      displayName: pick(c.displayName) || info.name || info.preferred_username || '',
      email: pick(c.email) || info.email || '',
      // + groups or roles, as a list of strings ("a,b" and "a b" are split)
      groups: Array.isArray(groups) ? groups.map(String) : groups ? String(groups).split(/[\s,]+/).filter(Boolean) : [],
    },
    next: p.next,
  };
```

and in `.env`:

```ini
OIDC_USERNAME_CLAIM=employee_no
OIDC_NAME_CLAIM=full_name
OIDC_EMAIL_CLAIM=mail
OIDC_GROUPS_CLAIM=realm_access.roles
```

`groups` is used in step 7. `externalUser()` ignores it until then.

#### 6b. Always read the user-info endpoint

Some services put only `sub` in the ID token, or send groups only through user-info. Then always call it.

**File:** `server/src/services/oidc.js`, `finish()`. Replace the `if ((!claims.preferred_username && …) …) { … }` block (lines 184-187) with:

```js
  if (doc.userinfo_endpoint && tokens.access_token) {
    const extra = await getJson(doc.userinfo_endpoint, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    if (String(extra.sub) !== String(claims.sub)) throw new Error('the user-info answer is for another user');
    info = { ...extra, ...claims };   // claims of the verified ID token win
  }
```

Unlike the original block, this one does not ignore errors: if the user-info endpoint fails, sign-in stops
with its message, because the information is required.

#### 6c. User details from another system (a directory or HR API)

Example: the account service knows only the id, and names and departments come from
`https://people.lab.local/api/people/<id>`. Add the call in `finish()`, after `let info = claims;` and the
user-info block:

```js
  // + details from the directory (the access token is accepted there; otherwise use an API key from .env)
  const person = await getJson(`https://people.lab.local/api/people/${encodeURIComponent(claims.sub)}`,
    { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  info = { ...info, name: person.fullName, email: person.mail, groups: person.departments };
```

Put the URL in a setting like those above if it differs between installations.

#### 6d. Groups in Keycloak

Keycloak does not send groups by default. Either:

* **groups**: Clients → eval-dashboard → *Client scopes* → `eval-dashboard-dedicated` → *Add mapper* →
  *By configuration* → *Group Membership*. Token claim name `groups`; *Full group path* off; *Add to ID token* and
  *Add to userinfo* on. Then `OIDC_GROUPS_CLAIM=groups`.
* **realm roles**: the `roles` client scope maps them to `realm_access.roles`. Turn on *Add to ID token* in its
  *realm roles* mapper. Then `OIDC_GROUPS_CLAIM=realm_access.roles`.

### Step 7. Registering and enrolling users

Today a person gets a dashboard account in one of two ways. Both end in `externalUser()` (`server/src/services/auth.js:84`):

* **"Create an account with …"** → `/api/auth/oidc/start?signup=1` → the authorization request with
  `prompt=create` → the service's registration page → after registering, the service sends the browser back with
  a code → the dashboard account is created (role *user*) and the person is signed in.
* **"Sign in with …"** by someone who already has a service account → the dashboard account is created at the first sign-in.

New accounts are regular users. The first account in an empty database becomes administrator, and an
administrator grants roles on the Users page. Steps 7c-7d change this.

#### 7a. Test it with the real service

Click **Create an account with Lab account** and check that the service shows its registration page. If it
shows the sign-in page instead, the service does not support `prompt=create`. Use 7b.

#### 7b. The service's registration page

Option 1: **a fixed page** (a self-service portal, or a page explaining how to request an account). After
registering, the person comes back and clicks "Sign in with …". No code change:

```ini
OIDC_SIGNUP_URL=https://sso.lab.local/realms/lab/account
```

Option 2: **a registration endpoint that takes the same parameters as the authorization endpoint**, so the
person is signed in right after registering. Keycloak has `<issuer>/protocol/openid-connect/registrations`.

**File:** `server/src/config.js`, inside `oidc: { … }`:

```js
    /** registration endpoint taking the authorization parameters (Keycloak: <issuer>/protocol/openid-connect/registrations) */
    registrationUrl: env('OIDC_REGISTRATION_URL', ''),
```

**File:** `server/src/services/oidc.js`, end of `startUrl()`. Replace:

```js
  if (signup) q.set('prompt', 'create');
  return { url: `${doc.authorization_endpoint}${doc.authorization_endpoint.includes('?') ? '&' : '?'}${q}`, state };
```

with:

```js
  const endpoint = signup && config.oidc.registrationUrl ? config.oidc.registrationUrl : doc.authorization_endpoint;
  if (signup && !config.oidc.registrationUrl) q.set('prompt', 'create');
  return { url: `${endpoint}${endpoint.includes('?') ? '&' : '?'}${q}`, state };
```

and in `.env`: `OIDC_REGISTRATION_URL=https://sso.lab.local/realms/lab/protocol/openid-connect/registrations`.
In Keycloak, **Realm settings → Login → User registration** must be on.

#### 7c. Decide who may enter (groups)

By default, anyone who can sign in at the service gets a dashboard account. To allow only members of
certain groups, use the `groups` from step 6a and check them in `externalUser()`.

**File:** `server/src/config.js`. Add a helper next to `env` and `bool` at the top:

```js
const list = (key) => env(key, '').split(',').map((s) => s.trim()).filter(Boolean);
```

and inside `oidc: { … }`:

```js
    /** only members of these groups may use the dashboard (empty: everyone the service signs in) */
    allowedGroups: list('OIDC_ALLOWED_GROUPS'),
    /** members of these groups are administrators, the others regular users (empty: roles are set on the Users page) */
    adminGroups: list('OIDC_ADMIN_GROUPS'),
```

**File:** `server/src/services/auth.js`. Add the import at the top:

```js
import { config } from '../config.js';
```

and replace `externalUser()` (line 84) with:

```js
export async function externalUser({ provider, externalId, username, displayName, email, groups = [] }) {
  if (!provider || !externalId) throw Object.assign(new Error('the account service sent no user id'), { status: 502 });
  const { allowedGroups, adminGroups } = config.oidc;
  // + only members of the allowed groups (checked at every sign-in)
  if (allowedGroups.length && !groups.some((g) => allowedGroups.includes(g))) {
    throw Object.assign(new Error('your account may not use the dashboard (not in an allowed group); ask an administrator'), { status: 403 });
  }
  // + the role follows the service's groups (null: roles are managed on the Users page)
  const role = adminGroups.length ? (groups.some((g) => adminGroups.includes(g)) ? 'admin' : 'user') : null;
  const existing = await User.findOne({ provider, externalId });
  if (existing) {
    const patch = {};
    if (displayName && displayName !== existing.displayName) patch.displayName = String(displayName).slice(0, 64);
    if (email !== undefined && email !== existing.email) patch.email = String(email || '');
    if (role && role !== existing.role) {
      const lastAdmin = existing.role === 'admin' && (await User.countDocuments({ role: 'admin' })) <= 1;
      if (!lastAdmin) patch.role = role;   // never remove the last administrator
    }
    if (Object.keys(patch).length) { existing.set(patch); await existing.save(); }
    return existing;
  }
  return createAccount({ username: await freeUsername(username, email, displayName), displayName, email: String(email || ''),
    source: 'external', provider, externalId: String(externalId), ...(role && { role }) });
}
```

`createAccount()` (line 62) currently always sets the role itself. Let it take the role given (the very first
account stays administrator):

```js
  const user = await User.create({ ...fields, displayName: String(fields.displayName || '').trim().slice(0, 64),
    role: first ? 'admin' : (fields.role || 'user') });   // CHANGED
```

and in `.env`:

```ini
OIDC_ALLOWED_GROUPS=eval-users,eval-admins
OIDC_ADMIN_GROUPS=eval-admins
```

Effects to be aware of:

* A refused person sees "external sign-in failed: your account may not use the dashboard …" on the sign-in page.
* Removing someone from a group takes effect at their **next** sign-in. Sessions last 30 days. To end access
  at once, delete the account on the Users page (it signs the person out and transfers their data to you).
* With `OIDC_ADMIN_GROUPS` set, the service decides roles. A change made on the Users page lasts only until
  the person's next sign-in.
* Local dashboard accounts are not affected.

#### 7d. Enrol people before their first sign-in

Example: make someone an administrator before they ever sign in. Accounts are keyed by (`OIDC_ISSUER`, `sub`),
so you need the person's `sub` (Keycloak: **Users → the user → ID**). A one-off script:

**File:** `server/enrol-external.mjs` (new; run from `server/`):

```js
// node enrol-external.mjs <sub> <username> [admin|user] [display name]
import mongoose from 'mongoose';
import { config } from './src/config.js';
import { User } from './src/models/index.js';

const [sub, username, role = 'user', displayName = ''] = process.argv.slice(2);
if (!sub || !username || !['admin', 'user'].includes(role)) {
  console.error('usage: node enrol-external.mjs <sub> <username> [admin|user] [display name]');
  process.exit(1);
}
await mongoose.connect(config.mongoUri);
const user = await User.create({ username: username.toLowerCase(), displayName, role, source: 'external',
  provider: config.oidc.issuer, externalId: sub });
console.log('enrolled', user.username, user.role);
await mongoose.disconnect();
```

```powershell
cd server; ..\.tools\node\node.exe enrol-external.mjs 3f1c2a9e-6b1d-4c55-9e0a-2a7b1d0c8e11 tanaka admin "Tanaka Ken"
```

At the first sign-in the person lands in this account, with its role.

#### 7e. Move existing dashboard accounts to the service

People who already have a local dashboard account (with evaluations) can keep it. Link it to their service
identity, and from then on they sign in only through the service:

**File:** `server/link-local-account.mjs` (new; run from `server/`):

```js
// node link-local-account.mjs <dashboard username> <sub at the account service>
import mongoose from 'mongoose';
import { config } from './src/config.js';
import { User } from './src/models/index.js';

const [username, sub] = process.argv.slice(2);
if (!username || !sub) { console.error('usage: node link-local-account.mjs <dashboard username> <sub>'); process.exit(1); }
await mongoose.connect(config.mongoUri);
const r = await User.updateOne({ username, source: { $ne: 'external' } },
  { $set: { source: 'external', provider: config.oidc.issuer, externalId: sub, passwordHash: '' } });   // the local password stops working
console.log(r.matchedCount ? `linked ${username}` : `no local account ${username} (or it is already linked)`);
await mongoose.disconnect();
```

Do this per person, deliberately. **Do not** match local accounts to service accounts automatically by username
or email at sign-in. Anyone able to register `tanaka` at the service would take over the dashboard account `tanaka`.

Keep at least one local administrator account. It still works when the account service is down or misconfigured.

#### 7f. Create accounts at the service from the dashboard

If people may not register themselves, an administrator can create their service account from the Users page,
through the service's admin API. Keycloak example:

1. Keycloak: **Clients → eval-dashboard → Settings → Capability config → Service accounts roles** *On*.
2. **Service account roles** tab → *Assign role* → filter by clients → `realm-management` `manage-users`.

**File:** `server/src/routes/users.js` (already administrators only). Add the import, and the route before `export default router`:

```js
import { config } from '../config.js';

// POST /api/users/enrol {username, email, firstName, lastName, password}: create the person at the account service
router.post('/enrol', ah(async (req, res) => {
  const { username, email = '', firstName = '', lastName = '', password } = req.body || {};
  if (!username || !password) throw httpError(400, 'username and a temporary password are required');
  const { issuer, clientId, clientSecret } = config.oidc;   // https://sso.lab.local/realms/lab
  // 1. a token for the dashboard's own service account (client credentials grant)
  const t = await fetch(`${issuer}/protocol/openid-connect/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
  }).then((r) => r.json());
  if (!t.access_token) throw httpError(502, `account service: ${t.error_description || t.error || 'no token'}`);
  // 2. create the user; the temporary password must be changed at the first sign-in
  const r = await fetch(`${issuer.replace('/realms/', '/admin/realms/')}/users`, {
    method: 'POST', headers: { Authorization: `Bearer ${t.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email, firstName, lastName, enabled: true, emailVerified: Boolean(email),
      credentials: [{ type: 'password', value: password, temporary: true }] }),
  });
  if (r.status === 409) throw httpError(409, 'this username or email already exists at the account service');
  if (!r.ok) throw httpError(502, `account service: ${r.status} ${(await r.text()).slice(0, 200)}`);
  // 3. the new user's id at the service (= sub) is the last part of the Location header
  res.status(201).json({ ok: true, sub: r.headers.get('location')?.split('/').pop() });
}));
```

**File:** `client/src/pages/Users.jsx`. Add the button and the form:

```jsx
import { Alert, Button, Form, Input, Modal, Popconfirm, Space, Tag, Tooltip, Typography } from 'antd';   // CHANGED: + Form, Modal
import { CrownOutlined, DeleteOutlined, UserAddOutlined, UserOutlined } from '@ant-design/icons';      // CHANGED: + UserAddOutlined

// inside Users(), next to the other useState:
const [enrolOpen, setEnrolOpen] = useState(false);
const enrol = async (v) => {
  await act(() => api.post('/users/enrol', v), t('{name} created at the account service', { name: v.username }));
  setEnrolOpen(false);
};

// PageTitle extra: add a button before the search box
<Button key="enrol" icon={<UserAddOutlined />} onClick={() => setEnrolOpen(true)}>{t('Enrol at the account service')}</Button>,

// at the end of the returned fragment:
<Modal open={enrolOpen} title={t('Enrol at the account service')} footer={null} onCancel={() => setEnrolOpen(false)} destroyOnClose>
  <Form layout="vertical" onFinish={enrol}>
    <Form.Item name="username" label={t('Username')} rules={[{ required: true }]}><Input /></Form.Item>
    <Form.Item name="firstName" label={t('First name')}><Input /></Form.Item>
    <Form.Item name="lastName" label={t('Last name')}><Input /></Form.Item>
    <Form.Item name="email" label={t('Email')}><Input /></Form.Item>
    <Form.Item name="password" label={t('Temporary password')} rules={[{ required: true }]}><Input.Password /></Form.Item>
    <Button type="primary" htmlType="submit">{t('Enrol')}</Button>
  </Form>
</Modal>
```

Add the new texts to `client/src/i18n/ja/shell.js` and run `node client/scripts/i18n-check.mjs`.
The dashboard account is created at the person's first sign-in. To set its role beforehand, pass the returned
`sub` to the script in 7d.

For other services the shape is the same: a client-credentials token, then the service's "create user" call.
Take the URL and body from its admin API documentation.

#### 7g. Turn off local sign-up

Once everyone comes through the service, you can stop people creating local accounts. Local sign-in stays,
for the emergency administrator.

**File:** `server/src/routes/auth.js`. Add the import, and change `/me` (line 18) and `/signup` (line 55):

```js
import { config } from '../config.js';

const localSignup = !config.oidc.issuer;   // + no local sign-up once the account service is connected

router.get('/me', (req, res) => res.json({ user: publicUser(req.user), signupOpen: localSignup, passwordMin: PASSWORD_MIN,   // CHANGED
  external: publicOidcInfo(req) }));

router.post('/signup', ah(async (req, res) => {
  if (!localSignup) throw httpError(403, 'accounts are created at the account service');   // +
  // … unchanged …
```

**File:** `client/src/auth.jsx`. In `AuthProvider`, keep the flag:

```jsx
      setState({ loading: false, user: r.user, passwordMin: r.passwordMin || 8, external: r.external || { enabled: false },
        signupOpen: r.signupOpen !== false });   // CHANGED
```

In `AuthPage`, take it from `useAuth()` and show the local sign-up form and its divider only when it is open:

```jsx
  const { signIn, signUp, passwordMin, external, signupOpen } = useAuth();   // CHANGED
  // the divider under the external button:
  {(tab === 'signin' || signupOpen) && <Divider plain style={{ fontSize: 12 }}>…</Divider>}
  // the form:
  {tab === 'signin' ? (<Form …sign in…>…</Form>) : signupOpen && (<Form …create account…>…</Form>)}
```

### Step 8. Sign-out

`POST /api/auth/logout` deletes the dashboard session. For external accounts it returns `logoutUrl` =
`<end_session_endpoint>?client_id=…&post_logout_redirect_uri=<dashboard>/login` (`endSessionUrl()`, `oidc.js:196`),
and the browser goes there. If the service has no end-session endpoint, only the dashboard session ends, and the
next "Sign in with …" may pass through the service without asking for the password.

Keycloak (and some other services) ask "Do you want to log out?" unless the request carries `id_token_hint`, the
ID token received at sign-in. To send it, keep the ID token with the session:

**File:** `server/src/models/Session.js`, in the schema:

```js
  idToken: { type: String, default: '' },   // + external sign-in: the ID token, sent back as id_token_hint at sign-out
```

**File:** `server/src/services/auth.js`, `createSession()`, plus a new helper:

```js
export async function createSession(user, req, { idToken = '' } = {}) {   // CHANGED: + idToken
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  await Session.create({ tokenHash: sha256(token), user: user._id, expiresAt, userAgent: String(req.headers['user-agent'] || '').slice(0, 200), idToken });
  return { token, expiresAt };
}

export async function sessionIdToken(token) {   // +
  return token ? (await Session.findOne({ tokenHash: sha256(token) }, { idToken: 1 }).lean())?.idToken || '' : '';
}
```

**File:** `server/src/services/oidc.js`. At the end of `finish()`, return the token as well (`next: p.next, idToken: tokens.id_token,`).
In `endSessionUrl()`:

```js
export async function endSessionUrl(req, idToken) {   // CHANGED: + idToken
  // … unchanged …
  if (idToken) q.set('id_token_hint', idToken);   // + before the return
```

**File:** `server/src/routes/auth.js`. Import `sessionIdToken` from `../services/auth.js`. In `/oidc/callback`:

```js
    const { identity, next, idToken } = await finish(req, { /* unchanged */ });   // CHANGED: + idToken
    const user = await externalUser(identity);
    const { token, expiresAt } = await createSession(user, req, { idToken });     // CHANGED
```

and in `/logout`:

```js
router.post('/logout', ah(async (req, res) => {
  const idToken = req.user?.source === 'external' ? await sessionIdToken(req.sessionToken) : '';   // + before the session is deleted
  await destroySession(req.sessionToken);
  res.setHeader('Set-Cookie', sessionCookie('', null, req));
  res.json({ ok: true, logoutUrl: req.user?.source === 'external' ? await endSessionUrl(req, idToken) : null });   // CHANGED
}));
```

### Step 9. Switch off the virtual service and clean up

1. `OIDC_MOCK=false` in `.env` (and `.env.docker`).
2. Accounts created through the virtual service belong to the issuer `http://<host>:4000/mock-idp`. They show
   as *external* on the Users page but can no longer sign in. Delete them there; their evaluations, models and
   suites are transferred to you.
3. The virtual service's own accounts are in the collection `mock_idp_accounts`:
   `.\.tools\mongodb\bin\mongo.exe eval_dashboard --eval "db.mock_idp_accounts.drop()"`.
4. Keep `OIDC_ISSUER` stable. If the service's address must change later, update existing accounts in the same step:
   `db.users.updateMany({ provider: '<old issuer>' }, { $set: { provider: '<new issuer>' } })`. The `sub` values
   must stay the same, which holds for a moved service but not for a different one.

### Step 10. Test

1. Try everything on a test database first: `PORT=4100 MONGO_URI=mongodb://127.0.0.1:27017/eval_dashboard_authtest node src/index.js`
   (register `http://evaldash.lab.local:4100/api/auth/oidc/callback` at the service for it). In an empty
   database, the first account (also an external one) becomes administrator and takes over records without an owner.
2. `GET /api/auth/me` shows `"external":{"enabled":true,"name":"Lab account","mock":false,…}`.
3. In a private browser window: **Sign in with Lab account** → the service's page → back in the dashboard,
   signed in. The Users page lists the person with *external* sign-in and the right name and email.
4. Sign out, sign in again: same account (no `-2` username), and the service asks for the password again (step 8).
5. **Create an account with Lab account** → the registration page → back in the dashboard, signed in as a regular user.
6. With 7c: someone outside the allowed groups gets the refusal message, and a member of `eval-admins` is an administrator.
7. `cd server; npm test` still passes. The test `external sign-in: …` covers signature, claim and redirect checks.
   Extend it when you change `verifyJwt`, `checkClaims` or `discover`.

### Troubleshooting

Sign-in errors return to the sign-in page as "external sign-in failed: …". Errors that the service shows
itself appear on the service's page.

| Message | Cause | Fix |
|---|---|---|
| `account service: cannot reach https://… (ENOTFOUND)` | the dashboard server cannot resolve the name | hosts file / DNS / Docker `extra_hosts` (step 3) |
| `… (UNABLE_TO_VERIFY_LEAF_SIGNATURE)`, `(SELF_SIGNED_CERT_IN_CHAIN)` | internal certificate authority | step 3, internal certificate authority |
| `… (no answer within 10 s)`, `(ECONNREFUSED)` | firewall, wrong port, service down | step 3 |
| `account service: issuer is "X", expected "Y"` | `OIDC_ISSUER` differs from what the service publishes (often http/https, port, or an internal name) | copy `issuer` from the discovery document into `OIDC_ISSUER` |
| Service page: *Invalid parameter: redirect_uri* / *redirect_uri mismatch* | the redirect URI is not registered exactly | register `<address>/api/auth/oidc/callback` exactly as the browser uses it, or set `OIDC_REDIRECT_URI` (step 4) |
| `account service: 401 invalid_client` | wrong secret, or the other client authentication method | check the secret; step 5b `OIDC_TOKEN_AUTH` |
| `account service: 400 invalid_grant` | the code was used twice or expired, or `redirect_uri`/PKCE differ | start again; check that PKCE S256 is allowed for the client |
| `the account service sent no ID token` | `openid` missing in `OIDC_SCOPES`, or a plain OAuth 2.0 service | add `openid`, or step 4b |
| `unsupported ID token algorithm HS256` | the service signs with the client secret | set RS256 at the service (step 1) |
| `no signing key … in the account service's JWKS` | the key rotated, or `jwks_uri` is wrong | normally fixed by the automatic reload; else check `jwks_uri` in the discovery document |
| `the ID token has expired` / `is issued in the future` | clocks differ by more than 2 minutes | time sync (step 3) |
| `the ID token is for another client` | `aud` does not contain `OIDC_CLIENT_ID` | the client id must equal the registered one (Keycloak: case-sensitive) |
| `this sign-in was not started in this browser (state)` | the state cookie was lost: the sign-in started at one address and came back at another (e.g. `localhost` vs `evaldash.lab.local`), or the browser blocks cookies | use one address everywhere (step 2) |
| `the sign-in took too long` | more than 10 minutes on the service's page, or the dashboard server restarted meanwhile (pending sign-ins are kept in memory) | try again |
| `the account service sent no user id` | no `sub` (and for 4b no `id`) | step 4b/6: map the service's id field |
| `your account may not use the dashboard …` | step 7c: not in `OIDC_ALLOWED_GROUPS` | add the person to the group at the service, or check `OIDC_GROUPS_CLAIM` with the temporary log line (step 6) |
| Signed in, but the username is `user-2` or similar | no `preferred_username` / email in the claims | step 6a/6b |

---

## 11i. Server internals: runs, Trash, approval, updates, reports

How the newer server pieces work and where to change them. Each section names the files, the data, and the rules
a change must keep.

### Runs survive server restarts; the run queue

`main.py` does not depend on the server process. `launch()` (`services/runner.js`) starts it **detached**, and its
output goes straight to `runtime/logs/<id>.log`. The server **follows** that file (`services/logTail.js`) and stores
how far it has read in `Evaluation.runLog.offset`, together with `pid` and `logFile`.

| Situation | What happens |
|---|---|
| Server stops normally | `shutdownRunner()` saves progress, the log offset and the job id; `main.py` keeps running |
| Server crashes | `index.js`: an unhandled promise rejection is logged and the server goes on; an uncaught exception is logged, the runner state is saved, and the process exits. `src/supervisor.js` starts it again after 2 s (doubling up to 1 min while it keeps failing), writing everything to `runtime/logs/server.log` |
| Server starts | `recover()` → `recoverRuns()` for every evaluation still *running*: if its pid is alive **and** that process is the dashboard's run bridge (`isRunProcess`: the command line contains `run_evalkit.py`, which runs `main.py`), `reattach()` takes a run slot again and reads the log from the stored offset. Otherwise `settleEnded()` decides from the log and `job.json`: *completed*, or *error* with the finished tasks kept (Resume continues) |
| **Check status** button | `POST /api/evaluations/:id/check` → `checkEvaluation()`: the same test for one evaluation, at any time |

The **run queue**: `startEvaluation()` sets `queued: true, queuedAt` when no slot is free. `pump()` starts queued
evaluations, oldest `queuedAt` first, while `active.size < maxConcurrent` and the queue is not paused.

- `services/runSettings.js` keeps `{maxConcurrent, paused}` in `settings` (key `runQueue`). `MAX_CONCURRENT_RUNS` in
  `.env` is only the starting value (default 3, at most 64).
- `PUT /api/evaluations/queue/settings` (administrators) saves them, broadcasts `runs:changed` and pumps at once.
- `POST /api/evaluations/queue/move {id, to: top|up|down|bottom}` reorders the queue by renumbering `queuedAt`.
- `GET /api/evaluations/slots` feeds the **Run queue** page (`client/src/pages/RunQueue.jsx`) and the run-slot
  panel (`components/RunSlots.jsx`).

Rules: never keep run state only in memory, because the next server must be able to pick it up from the
evaluation document. Never hold `job.json` open (see [The job.json rule](#the-jobjson-rule)).
`scripts/stop-services.ps1` refuses while something is running or queued.

### Soft delete and the Trash

`models/softDelete.js` is a Mongoose plugin. It adds `deletedAt`, `deletedBy` and `deletedNote`, and hides documents
with `deletedAt` set from `find`, `findOne`, `countDocuments`, `distinct`, `findOneAndUpdate`, `findOneAndDelete` and
`aggregate`. A missing `deletedAt` counts as not deleted, so old documents need no migration.

- To read deleted documents too: `.setOptions(WITH_DELETED)` (import `WITH_DELETED` from `models/softDelete.js`), or
  `.option({ withDeleted: true })` on an aggregate. A filter that names `deletedAt` itself is left alone.
- Updates are **not** filtered.
- The plugin is applied to Evaluation, ModelProfile, Suite, Dataset and User, and to TaskResult, EntryResult and Sample
  with `{ index: false }`, because their compound indexes already cover them.
- **New collection that users can delete?** Add `schema.plugin(softDelete)` and a kind in `services/trash.js`:
  `KINDS`, `modelFor`, `dependencies`, `moveToTrash`, `restore`, `purge`, `listTrash`. Then use `<DeleteConfirm>` in
  the client.

`services/trash.js` decides what a delete may do:

| Kind | Blocks the delete (409 with the list) | Affected (shown, not blocking) | Move to the Trash also |
|---|---|---|---|
| model, suite | running or queued evaluations that use it | its other evaluations (results stay; Run again, Resume and Copy need it back) | — |
| dataset | a catalog dataset (it comes from eval_project); suites that contain it | — | — |
| evaluation | running (the route's `?force=1` force-stops it first) | leaves the queue; its results; its analysis reports | hides TaskResult, EntryResult and Sample |
| user | the last administrator | owned evaluations, models and suites are transferred to the deleting admin | `externalId` → `deletedExternalId`; its sessions are deleted |
| reference source | — | its models and scores | hides its evaluations and scores; `syncReferenceModels()` |

- Routes: `GET /api/trash`; `GET /api/trash/dependencies/:kind/:id`, which the delete dialog calls when it opens;
  `POST /api/trash/:kind/:id/restore`; `DELETE /api/trash/:kind/:id`, which is permanent and for administrators.
- A deleted item **keeps its name**. Create and rename checks query `WITH_DELETED`, and restore refuses a name that is
  in use by now.
- Owners, and whoever deleted the item, restore their evaluations, models and suites. Users, datasets and reference sources are restored by administrators, who can restore everything (`canRestore`).
- Job folders are never removed.

### Registration approval

The User fields are `approval` (`pending | approved | denied`, where missing means approved), `approvalBy`,
`approvalAt` and `approvalNote`. The setting `requireApproval` is stored in `settings` (key `registration`); its
default comes from `REGISTRATION_APPROVAL` (anything but `false` means on).

- `services/auth.js` `createAccount()`: the first account is the administrator and is approved. Every later account,
  local sign-up or first external sign-in, is *pending* while approval is required, and `notifyAdmins()` sends
  `users:pending {pending}` to the socket room `admins`.
- **One gate**, `approvalBlock(user)` in `services/registration.js`, returns a 403 with code `approval_pending` or
  `approval_denied`. It is checked in `routes/auth.js`: sign-up answers `202 {pending: true}` without a session;
  login checks the password first, then the block; the OIDC callback redirects to `/login?notice=` or `?error=`.
  `userFromToken()` returns null for a blocked user, so a session that somehow exists does not work either.
- Administrators decide with `PUT /api/users/:id/approval {decision: approve|deny, note?}`. *Deny* deletes the
  user's sessions and disconnects their sockets. An administrator cannot decide on their own account, and an
  administrator account must be made a regular user before it can be denied.
- `GET` and `PUT /api/users/registration` read and change the setting. `GET /api/auth/me` returns
  `requireApproval`, and for administrators also `pendingApprovals`, which drives the badge on the Users menu.

### Automatic updates of published scores

`services/referenceUpdates.js`, started by `startReferenceUpdates()` in `index.js`:

- **Settings** in `settings` key `referenceUpdates`: `{enabled: false, everyHours: 24, sources: [cards, project,
  evalplus], watchFolder: true}`. The available sources are `cards` (`references/*.yaml`), `project` (eval_project
  `configs/references`), `evalplus`, `leaderboard_v2` and `leaderboard_v1`. The online ones fail with an error entry
  when there is no network; their cached copy stays.
- **Schedule**: a `setTimeout` to the next run, capped at 6 h so that a changed clock or setting is picked up.
- **Folder watch**: `fs.watch` on `references/`. A changed `*.yaml` is imported 1.5 s after the last change (source `cards`, trigger `folder`; one retry after 30 s).
- **A run** (`runReferenceUpdate`) takes a snapshot of every published EntryResult, imports the sources, and compares.
  The log entry holds, per source, the scores added, changed and removed, plus `newModels`. It goes into `settings`
  key `referenceUpdateLog` (the last 50 runs). When something changed, the run broadcasts
  `references:updated {newModels, sources}`.
- Sources in the Trash are skipped (`skipTrashed` in `services/references.js`).
- Routes: `GET /api/references/updates` returns settings, state and log; `PUT /api/references/updates` and
  `POST /api/references/updates/run` are for administrators. UI: `components/ReferenceUpdates.jsx`, on
  Reference → Sources.

### Analysis report of one evaluation

`services/evaluationReport.js` `buildEvaluationReport()`, called by `POST /api/analysis/evaluation-report
{evaluation, language, teacher, perTask}`:

1. **Internal analysis, no LLM.** Each benchmark is compared against the reference levels in
   `references/standards/llm-thresholds.json`: random baseline, *minimum*, *usable* and *strong*, with aliases that
   map dashboard dataset names. The file's README says where the levels come from; no standard sets fixed numbers.
   The analysis computes the score above chance, a summary per domain, the weakest subjects (subtasks or a document
   field), setup warnings (cut-off answers, no answer extracted, request errors) and training suggestions per weak
   domain.
2. **Teacher LLM, optional.** The analysis LLM from Settings labels failed samples of the weakest benchmarks with an
   error category and the decisive part of the output, then writes the narrative. Benchmark scores stay
   authoritative.

The result is stored as an Insight (`scope: 'evaluation-report'`, `key` = the evaluation id); `GET
/api/analysis/evaluation-report?evaluation=` lists the stored reports. `GET /api/analysis/standards` returns the
levels; the Leaderboard uses it to group by domain. To change levels, edit the JSON file (it is read again when it
changes) and keep `aliases` in step with dataset names.

### Dataset background and per-dataset generation settings

- `datasets/info/benchmarks.json` is maintained by hand and read by `services/datasetInfo.js`, which reloads it when
  its time stamp changes. Per dataset it holds the authors, organization, release, paper, homepage, licence,
  description and subjects; `current` (what this project runs); `recommended` (what the paper or model cards use);
  and `verdict` with `reason` (ok, check or change). It feeds the Datasets drawer and the suite editor's
  **Task defaults** line (`taskDefaults` in `/api/suites/preview`). Entries marked `unverified: true` were not checked
  online.
- `Dataset.genKwargs`, set with `PUT /api/datasets/:name/generation` (permission *Models & suites*), holds the task's
  own generation settings. `runner.withTaskSettings()` merges them into every suite entry of that dataset, under the
  entry's own `gen_kwargs`. The full order of all layers is in the user guide,
  [Generation settings](USER_GUIDE.md), and in evalkit's `src/evalkit/generation.py`.
- **Samples highlight** (`client/src/components/AnswerHighlight.jsx`) finds where the extracted answer, or the target,
  occurs in the model output and marks it. Nothing is stored for it.

---

## 12. REST API and Socket.IO

All endpoints are under `/api`. Errors are returned as `{ "error": "message" }` with an HTTP status
(`routes/util.js`: `httpError`, `errorHandler`). Async handlers are wrapped with `ah()`.

```text
GET    /api/system                              versions, paths, python check, last runtime warmup
POST   /api/system/warmup                       run the runtime warmup again

GET    /api/models            POST /api/models            GET|PUT|DELETE /api/models/:id
GET    /api/models/meta       POST /api/models/preview    POST /api/models/import-project
POST   /api/models/:id/duplicate | /:id/reset | /:id/check

GET    /api/datasets?kind&status&family&requestType&suite&topLevel&inventory=active|pending&source&q
GET    /api/datasets/options | /facets (incl. inventory {active, pending}) | /sync
POST   /api/datasets/upload {filename, payload, addToInventory?}   admin: merge a dataset JSON, save it to DATASET_JSON_DIR, add to inventory -> {loaded, file, names, addedToInventory, unverified}
POST   /api/datasets/sync {verify?} | /upload                 (admin)
POST   /api/datasets/inventory {names, action?}               add (any user) / action 'remove' (admin)
POST   /api/datasets/inventory/refresh                        (admin) recompute from the suites
GET|PUT|DELETE /api/datasets/:name                POST /api/datasets/:name/inspect

GET    /api/suites            POST /api/suites            GET|PUT|DELETE /api/suites/:id
POST   /api/suites/preview | /import-project | /:id/duplicate | /:id/reset

GET    /api/evaluations       POST /api/evaluations {model, suite, name, options, notes, checkpoint: {label, step}, start}
GET|PATCH|DELETE /api/evaluations/:id                 PATCH {name?, notes?, checkpoint?, options? (pending only)}
POST   /api/evaluations/:id/start | /resume | /cancel | /rerun | /reimport | /watch {watch}
POST   /api/evaluations/:id/force-stop             kill + free the slot at once (manage rights)
POST   /api/evaluations/:id/duplicate {name?, model?, checkpoint?, notes?, start?}   copy; 201 with the new evaluation
DELETE /api/evaluations/:id?force=1                 running: force stop, then delete (without force: 409)
GET    /api/evaluations/slots                       {max, used, runs: [...], queue: [...]}; others' private ones as {hidden: true}
PUT    /api/evaluations/queue/settings {maxConcurrent?, paused?}   (admin) run queue settings; starts queued runs at once
POST   /api/evaluations/queue/move {id, to: top|up|down|bottom}  (admin) reorder the queue
POST   /api/evaluations/:id/check                   is main.py still running? follow it again or settle it (recoverRuns)
POST   /api/evaluations/:id/exclude {entries, reason?} | /restore {entries}   remove wrong benchmark results (Evaluation.excludedEntries; importer skips them) / bring them back from the job folder
GET    /api/evaluations/:id/log | /yaml | /results | /tasks/:task | /samples | /samples/:task/:docId/full
GET    /api/evaluations/:id/export?format=csv|json
GET    /api/evaluations/jobs                     POST /api/evaluations/jobs/import {jobIds, force}

GET    /api/analysis/overview | /leaderboard | /compare?ids= | /history?model= | /breakdown/fields
GET    /api/analysis/breakdown | /distribution | /references | /reference

GET    /api/analysis/progress/models                         models with completed evaluations
GET    /api/analysis/progress?model=&suite=&references=false modelProgress (findings localized)
GET    /api/analysis/progress/overview                       training overview rows
GET    /api/analysis/progress/alert/:id                      checkpoint alert of one evaluation, or null
GET    /api/analysis/benchmarks | /benchmark?entry=          benchmark list | benchmarkHistory
GET    /api/analysis/llm                                     LLM status (full config for admins only)
PUT    /api/analysis/llm             POST /api/analysis/llm/test          (admin)
GET    /api/analysis/report?scope=model|benchmark&key=&suite=   factual report (text/markdown)
GET    /api/analysis/ai?scope=&key=&suite=                   up to 10 stored Insights, visibility-filtered
POST   /api/analysis/ai {scope, key, suite?, language}      run an AI analysis
POST   /api/analysis/evaluation-report {evaluation, language, teacher, perTask}   analysis report of one evaluation (Insight scope evaluation-report)
GET    /api/analysis/evaluation-report?evaluation=          stored reports, newest first (20)
GET    /api/analysis/standards                              reference levels per benchmark (references/standards/llm-thresholds.json)
POST   /api/analysis/training-report {model, suite?, language, useLlm}   GET /api/analysis/training-report?model=&suite=

GET    /api/references/sources | /families | /table?source= | /models | /models/:name | /scores
GET    /api/references/compare?evaluations=&models=&sources= | /suggest?evaluation= | /import
GET    /api/references/standings?evaluation=&sources=   one evaluation ranked among all published models per benchmark + average (evaluationStandings)
POST   /api/references/import {kind} | /upload | /scores      (admin)
PUT    /api/references/sources/:key/benchmarks/:benchmark     (admin)
DELETE /api/references/sources/:key                           (admin; moves the source to the Trash)
GET    /api/references/models/:name/similar?limit=   similar reference models      GET /api/references/dossiers   dossier coverage
GET    /api/references/updates                        automatic updates: settings, state, log
PUT    /api/references/updates {enabled?, everyHours?, sources?, watchFolder?}   POST /api/references/updates/run {sources?}   (admin)

PUT    /api/datasets/:name/generation {genKwargs | null}   the dataset's own generation settings (permission configure)

GET    /api/users/registration    PUT /api/users/registration {requireApproval}   (admin)
PUT    /api/users/:id/approval {decision: approve|deny, note?}               (admin; deny ends the sessions)

GET    /api/trash                                     items in the Trash the caller may see
GET    /api/trash/dependencies/:kind/:id              {blocking, affected} for the delete dialog
POST   /api/trash/:kind/:id/restore                   DELETE /api/trash/:kind/:id (admin, permanent)
```

Socket.IO (`server/src/socket.js`; client hooks in `client/src/socket.js`):

| Event | Room | Payload |
|---|---|---|
| `evaluation:update` | who can see it* | the evaluation's status and progress |
| `evaluation:results` | who can see it* | `{ _id, task, entry, summary }`: a task of an evaluation was imported |
| `evaluation:deleted` | who can see it* | the evaluation was deleted |
| `evaluation:alert` | who can see it* | checkpoint alert (see [Training progress analysis](#11e-training-progress-analysis)) |
| `evaluation:log` | `eval:<id>` | `{ id, lines }`, batched log lines |
| `datasets:sync` | all clients | the dataset catalog was reloaded |
| `datasets:changed` | all clients | a dataset JSON file in `datasets/` was loaded again |
| `runs:changed` | all clients | run slots or the queue changed (settings, check, move) |
| `references:import` | all clients | progress of a reference import (`importState`) |
| `references:updated` | all clients | `{newModels, sources}`: an automatic update found changes |
| `users:pending` | `admins` | `{pending}`: number of accounts waiting for approval |
| `auth:changed` | `user:<id>` | the user's role or permissions changed (new `publicUser`) |

\* `emitEvaluation()`: room `users` for public evaluations, `user:<owner>` for private ones.
The client joins `eval:<id>` with `useEvaluationRoom(id)` (`eval:join` / `eval:leave`) while an
evaluation page is open.

---

## 13. Frontend

* **Data loading:** `useApi(url, params, deps)` returns `{ data, loading, error, reload, setData }`.
  `useAction()` runs an action and shows a success or error message. `api.get/post/put/patch/del`
  in `api.js` wraps fetch and throws on non-2xx with the server's `error` text.
* **Live updates:** `useSocketEvent('evaluation:update', handler)` patches the data in place. Pages
  never poll.
* **Pages:** one file per route in `pages/`, registered in `App.jsx` (`MENU` plus `<Routes>`).
  The evaluation tabs are in `pages/evaluation/*Tab.jsx`.
* **Charts:** always use `<Chart option={...} />` from `components/common.jsx`. It merges the
  theme's base option (fonts, grid, tooltip, legend) and follows light and dark mode. Builders for
  the recurring forms are in `components/charts.js` (`ciBars`, `dotCi`, `forest`, `chartHeight`).
* **Colours:** take them from `theme.js` (`PALETTE[mode]`):
  * categorical colours are assigned in fixed order and stay with the series (History keeps a
    persistent slot per line);
  * magnitudes use the sequential ramp (`seqCell`, the leaderboard shading);
  * good/critical status colours are only used for status.

  Don't hard-code hex values in pages.
* **Shared UI:** `StatusTag`, `Visibility`, `TaskStatus`, `EvalProgress`, `RequestTypes`, `JsonInput`,
  `CodeBlock`, `PageTitle`, `useColumnPager` / `ColumnPager` in `components/common.jsx`; analysis
  building blocks `InsightList` and `AiPanel` (`components/analysisPanels.jsx`), `ProgressOverview`,
  `Markdown`.
* **Texts:** every visible text goes through `t()` from `useI18n()`; see
  [Internationalization](#11g-internationalization).

---

## 14. Runtime folder and warmup

`runtime/` (or `RUNTIME_DIR`) holds everything generated:

```text
runtime/
├─ mongo/data, mongo/mongod.log      MongoDB
├─ configs/models, configs/suites    generated YAML (<name>__<sha12>.yaml)
├─ logs/<evaluationId>.log           run logs
├─ outputs/jobs/<job_id>/            evalkit job folders of dashboard runs (default EVALKIT_OUTPUT_DIR)
└─ catalog/datasets.json             exported dataset catalog
```

`services/runtime.js`, `warmupRuntime({ cfg, root, log, strict })`:

1. creates every folder of `runtimeLayout(cfg)`, but only inside eval_dashboard. Folders elsewhere
   are only checked;
2. writes and deletes a probe file in each one to prove it is writable;
3. removes stale probe files, and `*.tmp` files older than 1 h in the dashboard's own folders
   (never in `mongo/data` or the jobs folder);
4. warns when less than 5 GB is free, or when `main.py` is missing.

It runs:

* at server start, before MongoDB. With `strict`, an unusable required folder stops startup;
* in `start-mongo.ps1` before mongod;
* via `npm run warmup` or `node server/src/warmup.js --json`;
* from `POST /api/system/warmup` (the System page).

`lastWarmup()` is included in `GET /api/system`.

Deleting `runtime/` resets the dashboard completely (database, logs, generated files, dashboard
job outputs). The next start recreates the folders and re-imports the project configs.

---

## 15. Testing

```powershell
npm --prefix server test           # node --test test/core.test.js test/features.test.js  (25 tests)
npm --prefix client run i18n:check # translations: missing keys, placeholders, conflicts (exit 1 on a problem)
npm --prefix client run build      # the client compiles (Vite)
```

`server/test/core.test.js` (1–20) and `server/test/features.test.js` (21–25) hold 25 `node:test` tests:

| # | Test | Covers |
|---|---|---|
| 1–3 | progress events · tqdm bars and errors · `\n` / `\r\n` / `\r` splitting | `progressParser.js` |
| 4–6 | headline metric · size-weighted entry score · paired McNemar and unpaired tests | `stats.js` |
| 7 | model and suite validation mirror evalkit | `evalkitSchema.js`, `yamlFiles.js` |
| 8 | runtime warmup creates, probes and cleans | `runtime.js` |
| 9 | passwords are salted scrypt hashes | `services/auth.js` |
| 10 | access rules for public / private models and evaluations | `access.js` |
| 11 | permissions: defaults, grants, administrators, `canOperateEvaluation`, `requirePermission` | `access.js`, `auth.js` |
| 12 | analysis LLM, both providers, against a local fake HTTP server | `llm.js` |
| 13 | progress insights: improved, regressed, past-best, plateau | `progress.js` |
| 14 | Japanese server templates keep placeholders; findings are localized | `messages.js` |
| 15 | live job folders are never read from `job.json` | `liveJobs.js` |
| 16 | a code task counts as finished only after the sandbox scored it | `progress` handling in `runner.js` |
| 17 | external sign-in: ID token signature, claims, redirect checks | `oidc.js` |
| 18 | force stop frees the slot at once; the late process end changes nothing | `runner.js` |
| 19 | log tail: complete lines, tqdm redraws, offsets to continue from | `logTail.js` |
| 20 | resume keeps the settings that change answers; dataset generation settings between suite defaults and entry | `runner.js` |
| 21 | soft delete: reads hide deleted documents unless `WITH_DELETED` or the filter names `deletedAt`; aggregate gets a `$match` | `models/softDelete.js` |
| 22 | registration approval: pending / denied blocked, missing = approved, the reason is shown | `registration.js` |
| 23 | delete rules answer 409 with the list; who may restore | `trash.js` |
| 24 | run queue settings: 1–64 runs, paused boolean, saved to `settings.runQueue` | `runSettings.js` |
| 25 | analysis report: reference levels, lower-is-better, score above chance, aliases | `evaluationReport.js` |

Rules:

* Tests must not need MongoDB, Python or eval_project. Keep pure logic in separate functions so it
  can be tested without them.
* **Temporary files go inside eval_dashboard** (e.g. `runtime/.warmup-test-<pid>`) and are removed
  in `finally`. Do not use `os.tmpdir()`.
* On Windows, point `node --test` at the file. A folder argument doesn't work there.

### End-to-end check without a GPU

Use evalkit's mock model: New evaluation → model `mock`, suite `smoke`, partial with 3 documents,
**Start the mock vLLM server**. Check that:

* the status goes pending → in progress → completed;
* progress events arrive live;
* results and samples appear.

Run it twice: the second run's log must say "identical file exists" for both YAML files.

---

## 15a. Conventions

| Area | Rule |
|---|---|
| Files and folders | Write only inside `D:\cosmos\eval_dashboard` (code, tests, temporary files). `D:\cosmos\eval_project` is read-only: read its configs / data / job folders, run its `main.py`, never edit it. |
| Collections | One Mongoose model per file in `server/src/models/`, re-exported from `models/index.js`. Import models only from `models/index.js`. |
| Reference data | Published scores are `Suite` / `ModelProfile` with `category: 'reference'` and `Evaluation` with `origin: 'reference'`; only `referenceStore.js` writes them. New queries over own data must use `modelFilter` / `evaluationFilter` (they exclude reference data) or filter `category` themselves, as `refreshInventory` does. |
| Access | Every list query goes through an access filter; single items through `visibleEvaluation` / `visibleModel` (404) or `managedEvaluation` / `editableModel` (403). Admin-only endpoints use `requireAdmin`; the client's `admin: true` menu flag is cosmetic. |
| Errors | Wrap async handlers in `ah()`; throw `httpError(status, 'english message')`. Server messages stay English. |
| Texts | English source text as the key: `t('Evaluations')`, `t('{n} models', { n })`; module-level constants with `tk()`. Add the Japanese text in the right `i18n/ja/<area>.js`. Server findings via `msg()`. |
| No horizontal scroll | `styles.css` forbids horizontal table scrolling. Hide less important columns with antd `responsive: ['lg']` etc.; page wide matrices with `useColumnPager(total, {reserve, colWidth})` + `<ColumnPager pager={pager} noun={…} />` (wrap the table in `<div ref={pager.ref}>` and slice `pager.start..pager.end`); cut long text with `className="clamp-2"`; let ids wrap (`overflowWrap: 'anywhere'`). |
| Colours | Charts and heat cells use tokens from `theme.js` (`useThemeMode()`): series colours by entity in a fixed order, `seqCell` for magnitudes, `status.*` only for good / bad. No hex values in pages. |
| Modals | Width `Math.min(<px>, window.innerWidth - 32)` so they fit on phones. |
| Data loading | `useApi` for reads, `useAction` for writes with a message; live data via `useSocketEvent`, never polling. |
| Tests | Pure logic in exported functions, tested in `server/test/*.test.js` without MongoDB, Python or the network (use local fake servers as the LLM test does). |

---

## 16. How-to recipes

### Add a page and a menu item

`client/src/pages/MyView.jsx`:

```js
import { Card } from 'antd';
import { PageTitle, useApi } from '../components/common.jsx';
import { useI18n } from '../i18n.jsx';

export default function MyView() {
  const { t } = useI18n();
  const { data, loading } = useApi('/analysis/my-view', { suite: 'smoke' });
  return (
    <>
      <PageTitle title={t('My view')} sub={t('What this page is for')} />
      <Card size="small" loading={loading}>{data?.length ?? 0}</Card>
    </>
  );
}
```

`client/src/App.jsx`:

```js
import MyView from './pages/MyView.jsx';
// MENU, inside the Analyze group's children (add admin: true to hide it from non-admins):
{ key: '/analysis/my-view', icon: <BarChartOutlined />, label: tk('My view') },
// selectedKey(): add '/analysis/my-view' to the keys array so the menu item is highlighted
// <Routes>:
<Route path="/analysis/my-view" element={<MyView />} />
```

Then add `'My view'` to `i18n/ja/shell.js` (menu) and the page texts to `i18n/ja/analysis.js`, and run `npm run i18n:check` in `client/`.

### Add an API route with access control

`server/src/routes/analysis.js`:

```js
import { Evaluation } from '../models/index.js';
import { evaluationFilter, managedEvaluation, visibleEvaluation } from '../services/access.js';
import { requireAdmin } from '../services/auth.js';

// a list: always combine the user's scope with your own conditions
router.get('/my-view', ah(async (req, res) => {
  if (!req.query.suite) throw httpError(400, 'suite is required');
  const evs = await Evaluation.find({ $and: [evaluationFilter(req.user), { suiteName: req.query.suite, status: 'completed' }] },
    { name: 1, modelName: 1, summary: 1 }).lean();
  res.json(evs);
}));
// one item the user must be able to see (404 otherwise)
router.get('/my-view/:id', ah(async (req, res) => res.json(await visibleEvaluation(req.params.id, req.user))));
// a change: owner (or admin for public items), 403 otherwise
router.post('/my-view/:id/flag', ah(async (req, res) => {
  const ev = await managedEvaluation(req.params.id, req.user);
  /* … */ await ev.save(); res.json(ev);
}));
// administrators only
router.post('/my-view/rebuild', requireAdmin, ah(async (_req, res) => res.json({ ok: true })));
```

A new router file (`routes/myThing.js`, `export default router`) is mounted in `app.js` next to the others — after `app.use('/api', requireUser)` and before the `/api` 404 handler: `app.use('/api/my-thing', myThingRoutes);`. For models use `modelFilter` / `visibleModel` / `editableModel`. Add the endpoint to [REST API](#12-rest-api-and-socketio).

### Add a Mongoose collection

`server/src/models/Bookmark.js`:

```js
// Collection `bookmarks`: evaluations a user pinned.
import mongoose, { Schema } from './_common.js';

const bookmarkSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  evaluation: { type: Schema.Types.ObjectId, ref: 'Evaluation', required: true },
  note: { type: String, default: '' },
}, { timestamps: true });
bookmarkSchema.index({ user: 1, evaluation: 1 }, { unique: true });

export const Bookmark = mongoose.model('Bookmark', bookmarkSchema);
export default Bookmark;
```

`server/src/models/index.js`:

```js
export { Bookmark } from './Bookmark.js';
```

If documents point at evaluations, decide what happens on delete (the evaluation `DELETE` handler in `routes/evaluations.js` removes TaskResult / EntryResult / Sample) and whether reads must be visibility-filtered (as `GET /api/analysis/ai` does for Insights). Document the collection under [Data model](#10-data-model-mongodb).

### Add a finding rule

1. **Rule**: In `modelInsights()` or `benchmarkInsights()` (`services/progress.js`) push an object built with `msg()`: the English template is the key, values go into `vars`.
2. **Japanese**: Add the template with the *same placeholders* to `JA` in `services/messages.js`.
3. **Route**: Nothing to do if it is in `insights`: the progress routes already call `localizeMessages`. A new list needs `localizeMessages(list, requestLang(req))`.
4. **Test**: Extend the progress-insights test with data that triggers it; the messages test fails on placeholder mismatches.

`server/src/services/progress.js · modelInsights(), inside the if (n >= 2) block`:

```js
if ( last.nBenchmarks < first.nBenchmarks) {
  out.push({ kind: 'shrinking', severity: 'info',
    ...msg('The latest evaluation has {now} benchmarks, the first had {then}.', { now: last.nBenchmarks, then: first.nBenchmarks }) });
}
```

`server/src/services/messages.js · JA`:

```js
'The latest evaluation has {now} benchmarks, the first had {then}.':
  '最新の評価のベンチマークは {now} 個で、最初の評価は {then} 個でした。',
```

`server/test/core.test.js`:

```js
assert.ok(ins.some((i) => i.kind === 'shrinking'));
```

The browser only shows `severity` (icon) and `text`; keep `kind` stable — `progressOverview` derives states from kinds (`regressed`, `plateau`), and the AI report lists every finding.

### Add a UI text or a translation

1. **Write English**: In the component: `const { t } = useI18n();` then `t('Save checkpoint')`, with placeholders `t('{n} evaluations', { n })`. A link inside a sentence: `t('Imported evaluations appear under {page}.', { page: <Link to="/evaluations">{t('Evaluations')}</Link> })`. Outside components (constants): `tk('Save checkpoint')`, rendered with `t(value)`.
2. **Find gaps**: `cd client; npm run i18n:check` lists the new key under its file.
3. **Translate**: Add `'Save checkpoint': 'チェックポイントを保存',` to the area file: `shell.js` (shell, sign-in, shared components), `configure.js`, `evaluate.js`, `analysis.js` or `reference.js`. Keep every `{placeholder}`. If the key already exists in another area file, reuse the same translation (otherwise the checker reports a conflict).
4. **Check**: `npm run i18n:check` must end with `0 missing, 0 placeholder mismatches, 0 conflicts`; `node scripts/i18n-check.mjs --unused` finds keys you removed from the code.

### Add a language

Example: Korean (`ko`).

1. **Dictionaries**: Copy `client/src/i18n/ja/` to `i18n/ko/`, translate the values, and create `i18n/ko.js` like `ja.js`.
2. **Register**: In `i18n.jsx`: `import ko from './i18n/ko.js'`, `import 'dayjs/locale/ko'`, `DICTS = { en: {}, ja, ko }`, `LANGUAGES.push({ value: 'ko', label: '한국어' })`; in `initialLang()` accept `'ko'` from storage and the browser; in the provider's effect set `dayjs.locale(lang)`.
3. **antd**: In `App.jsx` import `koKR` from `antd/locale/ko_KR` and choose it in `ConfigProvider locale`.
4. **Server**: In `services/messages.js` add a `KO` dictionary, `DICTS = { ja: JA, ko: KO }` and `'ko'` to `LANGS`. In `routes/analysis.js` `POST /ai` accepts only `['en', 'ja']`: add `'ko'`, and add `ko: 'Korean (한국어)'` to `LANG` in `services/aiAnalysis.js`.
5. **Checker**: `scripts/i18n-check.mjs` reads `src/i18n/ja.js` and `src/i18n/ja/` only: parameterise the language (e.g. `--lang ko`) or copy it.
6. **Test**: `dictionaryProblems()` already checks every dictionary in `DICTS`; run `npm test`.

### Add a chart that follows the theme

`a page component`:

```js
import { Chart } from '../components/common.jsx';
import { categoryAxis, useThemeMode, valueAxis } from '../theme.js';

const { tokens } = useThemeMode();               // light / dark tokens, re-renders on a theme switch
const names = [...rows.map((r) => r.model)].sort(); // fixed order → stable colour per entity
const option = {
  grid: { left: 24, right: 24, top: 40, bottom: 44, containLabel: true },
  tooltip: { trigger: 'axis' },
  xAxis: categoryAxis(tokens, rows.map((r) => r.model)),
  yAxis: valueAxis(tokens, { name: t('score'), scale: true }),
  series: [{ type: 'bar', data: rows.map((r) => ({ value: r.score,
    itemStyle: { color: tokens.series[names.indexOf(r.model) % tokens.series.length] } })) }],
};
return <Chart option={option} height={320} />;
```

`<Chart>` merges `baseOption(tokens)` (text colours, tooltip, legend); pass `legend: false` to hide the legend. Use `tokens.status.good` / `critical` only for better / worse and `tokens.muted` for “no signal”, `seqCell(tokens, 0..1, mode)` for heat cells, and the builders in `components/charts.js` for intervals.

### Add an LLM provider

1. **Config**: In `services/llm.js` add the name to the provider list in `cleanLlmConfig` (e.g. `['anthropic', 'openai', 'myapi']`) and any new field to `LLM_DEFAULTS` with validation.
2. **Call**: Write `completeMyApi(cfg, system, prompt)` returning `{text, model, provider, usage, truncated}`; read the key only via `process.env[cfg.apiKeyEnv]`; throw `Object.assign(new Error('readable message'), { status: 502 })` on errors. Dispatch to it in `complete()`.
3. **Ready**: Adjust `llmStatus().ready` if the provider needs a base URL or similar.
4. **UI**: Add the option to the Provider `Select` in `LlmCard` (`pages/System.jsx`), show provider-specific fields like `effort` / `temperature`, translate the labels.
5. **Test**: Extend the analysis-LLM test with a local fake server for the new endpoint.

---

## 16a. More extension points

### Support a new model or suite key from evalkit

1. Add the key to `MODEL_KEYS` (or the suite equivalent) in `services/evalkitSchema.js`, with its
   validation in `validateModelConfig` / `validateSuite`.
2. Add the form field in `client/src/pages/Models.jsx` (or `SuiteEditor.jsx`). The YAML preview
   picks it up automatically.
3. Add a unit test for the validation.

### Add a new `main.py run` option

1. Add the field to `client/src/pages/NewEvaluation.jsx` (stored in `options`).
2. Map it to the CLI flag in `buildArgs()` in `services/runner.js`.
3. Show it in the Configuration tab if it is useful to see later.

### Add an analysis view

1. Add a function to `services/analysis.js`. Reuse `stats.js` for intervals and tests.
2. Expose it in `routes/analysis.js`.
3. Create `client/src/pages/MyView.jsx`. Load data with `useApi` and draw with `<Chart>` and
   `components/charts.js`.
4. Register the route and menu item in `App.jsx`.

### Add a new progress event

1. If evalkit emits a new `EVALKIT_PROGRESS` event, handle it in `handleEvent()`
   (`services/runner.js`).
2. Extend `progress` in the `Evaluation` schema if new state must be stored.
3. Show it in `pages/evaluation/ProgressTab.jsx`.
4. Add a parser test with a real log line.

### Add a dataset source

`services/datasets.js` → `loadDatasets()` merges sources:

* the catalog export replaces the catalog;
* the other sources add or enrich entries.

Add your loader there and normalise its entries with `normalizeDataset()`.

---

## 17. Pitfalls

* **Never open `job.json` of a running evalkit job casually** (see section 8). That includes
  editors and scripts.
* **`python -u -B`:** `-u` keeps output unbuffered, which live progress depends on. `-B` stops
  `__pycache__` from being written into eval_project.
* **Running CLI jobs** in eval_project's `outputs/jobs` show up in Import jobs. Import them after
  they finish.
* **Long-running imports:** a large job (150k+ samples) takes tens of seconds to import. Imports
  are queued per evaluation (`importChain`), so don't call `importTask` concurrently for the same
  evaluation.
* **Port 4000 in use:** another server (or the debugger) is running. Only one can listen.
* **Chat endpoints** can't run LL/PPL tasks. evalkit rejects them, and the error appears as the
  evaluation's error.
* **The client bundle** is large because of antd and ECharts. That's expected for a local tool.
  Code-split pages if it becomes a problem.
* **Suite writes recompute the dataset inventory** through the middleware in `routes/suites.js`.
  Writing suites directly in MongoDB bypasses it: restart the server or call
  `POST /api/datasets/inventory/refresh`.
* **Findings must be built with `msg()`**, otherwise they are never translated.
* **Insights outlive their evaluations:** deleting an evaluation does not delete Insights based on it;
  `GET /api/analysis/ai` then hides them.
* **The LLM key is read per request** from `process.env`, but `.env` is loaded once at start:
  restart the server after adding the key.


---

## Training report, Settings, paging, dossiers

* **Training report** - `server/src/services/trainingReport.js` (`factualReport`, `buildTrainingReport`),
  `POST/GET /api/analysis/training-report`, `client/src/components/TrainingReportPanel.jsx`. Measured part
  always; LLM narrative when reachable; stored as `Insight {scope: 'training-report'}`.
* **Analysis LLM defaults** - `services/llm.js`: vLLM (`openai` provider) at `ANALYSIS_LLM_URL`
  (default `http://192.168.170.108:8000/v1`), model `ANALYSIS_LLM_MODEL` (default `Qwen/Qwen3-32B`),
  `disableThinking`; `listServedModels` behind `GET /api/analysis/llm/models` (admin).
* **Settings page** - `pages/Settings.jsx` (`/settings`), reuses `LlmCard` from `pages/System.jsx`.
* **Screen-fitted paging** - `useFitPageSize` / `fitPagination` / `FitTable` in `components/common.jsx`.
* **Dossiers and ranks** - `services/dossiers.js` reads `references/dossiers/`; model detail API adds
  `rank`/`of` per score and `dossier`; `components/ModelDossier.jsx` renders it.

---

### On Ubuntu (Linux)

Ubuntu 20.04 / 22.04 / 24.04 (x86_64), tested on 24.04.5 (WSL2): setup, data transfer from Windows,
all server tests and the dashboard with the full database.

```sh
scripts/setup.sh      # once: portable Node 22 + MongoDB 8.0 (.tools/linux), npm install, UI build, .env
scripts/start.sh      # MongoDB (background) + server -> http://localhost:4000
scripts/dev.sh        # development: watch mode + Vite on :5173
scripts/stop-mongo.sh # stop MongoDB cleanly
```

* Set `PYTHON` in `.env` to the interpreter of eval_project's environment (default `python3`) and
  `EVAL_PROJECT` to eval_project's folder.
* MongoDB 8.0 (4.4 does not run on current Ubuntu); data in `runtime/mongo/data-linux`, separate from
  the Windows `runtime/mongo/data`. Alternative: `docker compose up -d mongo`.
* Move data from Windows: `npm --prefix server run db:export -- ../runtime/db-export` on Windows, copy
  the folder, `npm --prefix server run db:import -- ../runtime/db-export` on Ubuntu.
* Cancel stops evalkit's whole process group (SIGTERM, SIGKILL after 10 s).
* Do not `npm install` the client from both systems in one shared folder (platform-specific esbuild /
  rollup); use `setup.sh --no-client` with an existing `client/dist`.

---

## Running with Docker

`docker/Dockerfile` builds one image (Node 22 API + UI + docs **and** eval_project's Python 3.12
environment, installed offline from its wheels); `docker-compose.yml` runs it with MongoDB 8.0 and an
optional vLLM server (profile `gpu`). Tested on Docker Desktop 29.7: build, first start, smoke and code
(HumanEval / MBPP execution) evaluations with the mock model, database import.

```sh
cp docker/compose.env.example .env.docker          # optional settings
docker compose --env-file .env.docker up -d --build  # http://localhost:4000
docker compose logs -f dashboard
docker compose down                                # data kept
VLLM_MODEL=Qwen/Qwen3-32B docker compose --profile gpu up -d   # optional vLLM (NVIDIA GPU)
```

| Mount (dashboard) | Host | Notes |
|---|---|---|
| `/workspace/eval_project` (ro) | `EVAL_PROJECT_DIR` (default `../eval_project`) | configs, tasks, data, code |
| `/app/runtime` | volume `dashboard-runtime` | jobs, YAML, logs, catalog |
| `/app/datasets` | `./datasets` | dataset JSON files |
| `/app/references` (ro) | `./references` | published-score tables |
| `/app/docs/papers` (ro) | `./docs/papers` | benchmark papers |

### Building the Docker image

Two build contexts: eval_dashboard (normal) and eval_project (named `evalproject`; only its
requirements, offline wheels and Python sources are copied). Requirements: Docker Engine 24+ /
Docker Desktop 4.30+, Compose v2.17+.

```sh
bash scripts/docker-images.sh pull            # optional: base images up front (--gpu adds vLLM)
docker compose build --progress=plain         # ~5-10 min first time, ~2.4 GB; works offline
docker build -f docker/Dockerfile --build-context evalproject=../eval_project --build-context npmcache=.tools/npm-cache -t eval-dashboard .   # without compose
```

| Stage | Base | Does |
|---|---|---|
| client | node:22-bookworm-slim | `npm ci` + Vite build of the UI |
| server-deps | node:22-bookworm-slim | `npm ci --omit=dev` |
| runtime | python:3.12-slim-bookworm | offline `pip install` of eval_project's base.txt from its wheels; editable lm_eval + evalkit; app files; user evd (uid 1000); health check |

Build args: `HF_LOCAL` (1 = torch CPU from eval_project's wheels/torch), `NODE_IMAGE`, `PYTHON_IMAGE`.
No internet needed: npm from `.tools/npm-cache`, Python from eval_project's wheels (tested with `--network=none`). Offline machines:
`scripts/docker-images.sh save images.tar` here, `load images.tar` there, then `docker compose up -d`.

### Moving an existing database into Docker

```sh
npm --prefix server run db:export -- ../runtime/db-export
docker compose up -d && docker compose stop dashboard
MSYS_NO_PATHCONV=1 docker compose run --rm --no-deps -v "$(pwd -W 2>/dev/null || pwd)/runtime:/import:ro" dashboard sh -c '
  for d in outputs logs configs catalog; do [ -d /import/$d ] && cp -r /import/$d /app/runtime/; done
  node server/scripts/db-transfer.mjs import /import/db-export --drop \
    --map D:/cosmos/eval_dashboard=/app --map D:/cosmos/eval_project=/workspace/eval_project'
docker compose up -d dashboard
```

`--map old=new` rewrites stored file paths (job folders, logs, YAML) during the import.
If Docker Desktop stops answering after a big build or import: `docker desktop restart`, then `docker compose up -d`.

MongoDB data: `./runtime/mongo/docker-data`. Model servers: remote vLLM URLs work as is; a server on the
Docker host is `http://host.docker.internal:8000/v1`; the bundled one is `http://vllm:8000/v1`.
Move data in: `db:export` on the old installation, `docker compose cp` the folder into the dashboard
container, `docker compose exec dashboard node server/scripts/db-transfer.mjs import /app/runtime/import --drop`.
Variables: `EVAL_PROJECT_DIR`, `DASHBOARD_PORT`, `MONGO_HOST_PORT`, `MAX_CONCURRENT_RUNS`,
`ANALYSIS_LLM_URL`, `ANALYSIS_LLM_MODEL`, `VLLM_API_KEY`, `ANTHROPIC_API_KEY`, `HF_LOCAL` (1 = torch
for the in-process hf backend), `VLLM_*`, `HF_TOKEN`.

---

## Working offline

Everything is inside eval_dashboard + eval_project; tested with the network removed (2026-12-01).
Check a machine with `node scripts/offline-check.mjs` (`--docker` for images).

| Kit item | Where |
|---|---|
| Node / MongoDB (Windows) | `.tools/node`, `.tools/mongodb` |
| Node 22.23.5 + MongoDB 8.0.17 (Ubuntu 20.04/22.04/24.04), pip wheel | `.tools/dist/` (used by `scripts/setup.sh`) |
| npm cache, all platforms (316 packages) | `.tools/npm-cache/` (`npm ci --offline --cache ...`; Docker build) |
| lecture tools | `.tools/lecture-node`, `.tools/pylib`, `docs/lecture/build/vendor/` |
| Python wheels, datasets, tokenizers | eval_project `wheels/`, `data/` |
| Docker images | `eval-dashboard:latest`, `mongo:8.0`, `node:22-bookworm-slim`, `python:3.12-slim-bookworm` (`scripts/docker-images.sh save/load`) |

Tested offline: npm ci + client build (Windows); Ubuntu `setup.sh`, 14/14 tests, server, Python venv
from wheels, smoke 3/3 and code 4/4 evaluations (`unshare -rn`); `docker build --network=none`.
Needs the network: GPQA data (gated, not in eval_project), the Anthropic provider, reference
imports / refreshes, paper downloads, new packages. The analysis LLM needs the vLLM server on the LAN.

---

## Backup and restore

Database (all collections, Extended JSON) + optionally the runtime files evaluations point to
(`runtime/outputs`, `logs`, `configs`, `catalog`). Works with MongoDB 4.4 and 8.0; no mongodump needed.

```sh
npm --prefix server run db:backup -- --files               # -> runtime/backups/eval_dashboard-<db>-<date>-<time>/
npm --prefix server run db:backup -- --label before-upgrade --keep 14
npm --prefix server run db:backup -- --uri mongodb://127.0.0.1:27018/eval_dashboard --label docker
npm --prefix server run db:backups                         # list
node server/scripts/backup.mjs verify runtime/backups/<folder>
# restore: stop the dashboard server first; a -pre-restore safety backup is taken automatically
npm --prefix server run db:restore -- ../runtime/backups/<folder> --files --yes [--map old=new] [--uri ...]
```

Each backup has `backup.json` (counts, sha256 of every file); it is verified after writing and before
restoring. Docker alternative (database only, compact):
`docker compose exec mongo mongodump --db eval_dashboard --archive=/data/db/evd-backup.archive.gz --gzip`,
restore with `mongorestore --drop --archive=... --gzip`. Schedule with Windows `schtasks` or Linux cron
(see the HTML guide). Copy backups to another disk; they contain accounts and all results.

### Upgrading, or moving the database to an offline machine

Use this when you bring a new version of eval_dashboard to a machine (often an offline one) that has its own
database, or when you move a database from one machine to another. Every step works without network.

**What this version changes in the database.** No migration script is needed: the new version reads an older
database as it is, and adds what it needs on start.

| Change | Older data | Effect |
|---|---|---|
| `deletedAt`, `deletedBy`, `deletedNote` on evaluations, models, suites, datasets, users and results (soft delete, [Trash](USER_GUIDE.md)) | no field = not deleted | nothing to do |
| `approval`, `approvalBy`, `approvalAt`, `approvalNote` on users ([registration approval](USER_GUIDE.md)) | no field = approved | existing accounts keep signing in |
| new `settings` keys: `runQueue`, `registration`, `referenceUpdates`, `referenceUpdateLog` | missing = defaults (3 parallel runs, approval on, updates off) | set them in the UI after the first start |
| `insights` with scope `evaluation-report` (analysis reports) | none | |
| evalkit job ids `<model>_<suite>_<time>` (`evaluations.jobId`, `jobDir`, `taskresults.jobId`, `entryresults.jobId`) | `<time>_<model>_<suite>` | job folders and database must use the same names: step 6 |
| indexes on the new fields | | created when the server starts |

> **Warning:** do not run an **older** dashboard version against a database the new version has used: it ignores
> `deletedAt` and `approval`, so deleted items reappear and accounts waiting for approval can sign in. To go back,
> restore the backup taken in step 2 (see *Going back* below).

**Step by step** (paths for Windows; on Linux use `scripts/*.sh` and `.tools/linux/node/bin/node`):

1. **On the source machine** (only when the database moves too): let running evaluations finish or stop them, then
   ```
   cd eval_dashboard\server
   ..\.tools\node\node.exe scripts\backup.mjs create --files --label for-offline
   ..\.tools\node\node.exe scripts\backup.mjs verify ..\runtime\backups\<folder>
   ```
   Copy the backup folder, the new `eval_dashboard` folder (or a `git bundle` of branch `work`) and, if it changed,
   `eval_project` to the offline machine (USB disk, network share). `.env` and `.env.docker` are in git
   (they hold no secrets here). If the offline machine has its own values (paths, ports, account service), copy
   its `.env` aside before step 4 and put it back afterwards.
2. **On the offline machine, back up the current database first**, with the server still running:
   ```
   cd eval_dashboard\server
   ..\.tools\node\node.exe scripts\backup.mjs create --files --label before-upgrade
   ```
3. **Stop the services**: `powershell -ExecutionPolicy Bypass -File scripts\stop-services.ps1`. It refuses while an
   evaluation is running or queued; wait, or add `-Force` (running `main.py` processes keep running and are followed
   again after the start).
4. **Put the new code in place**: copy the folder over the old one (keep `.env` and `runtime/`), or
   `git pull <bundle> work` (this replaces `.env` with the repository's copy: put your saved one back). `node_modules` and `client/dist` are part of the folder; if they are missing:
   `npm ci --offline --cache ..\.tools\npm-cache` in `server/` and `client/`, then `npm run build` in `client/`.
   Compare `.env` with `.env.example` for new keys (`REGISTRATION_APPROVAL`; `MAX_CONCURRENT_RUNS` is only the
   starting value now).
5. **Restore the database** (only when it moves from the source machine; skip this to keep the offline machine's own
   data). Start only MongoDB (`scripts\start-mongo.ps1`), then
   ```
   cd eval_dashboard\server
   ..\.tools\node\node.exe scripts\backup.mjs restore <copied backup folder> --files --yes ^
     --map D:/cosmos/eval_dashboard=E:/work/eval_dashboard --map D:/cosmos/eval_project=E:/work/eval_project
   ```
   `--map` rewrites the folder paths stored in the database (job folders, logs, YAML) when the folders are in another
   place; leave it out when the paths are the same. The restore checks the backup first and takes a `-pre-restore`
   safety backup of the database it replaces.
6. **Job folder names.** evalkit now names job folders `<model>_<suite>_<time>` (was `<time>_<model>_<suite>`);
   the database and the folders must agree. With MongoDB running (step 5) and the dashboard stopped:
   ```
   cd eval_dashboard\server
   ..\.tools\node\node.exe scripts\rename-jobs.mjs            # dry run: lists what would change
   ..\.tools\node\node.exe scripts\rename-jobs.mjs --apply    # renames the folders and updates the database
   ```
   This handles every case: old folders with an old database (both change), old folders with a database restored
   from a machine that already uses the new names (only the folders change), and nothing to do (a second run finds
   nothing). It works on the dashboard's jobs folder (`runtime/outputs/jobs`); run it once more for evalkit's own one:
   `--root <eval_project>/outputs/jobs --apply`. Running jobs and
   folders open in another program are skipped; run it again later. Without Node or with the database on another
   machine, use `python scripts\rename_jobs.py` (standard library only; `--mongosh-script` writes the database
   update to run where MongoDB is; see [Renaming old job folders](#renaming-old-job-folders)).
7. **Start**: `powershell -ExecutionPolicy Bypass -File scripts\start-services.ps1`. Check
   `runtime/logs/server.log` for `API + Socket.IO on http://localhost:4000` and the lines *run queue: …*,
   *references: automatic updates …*.
8. **Check**: sign in; open a few evaluations (Results, Samples, Configuration → job folder exists); **Users**:
   existing accounts are *approved*; **Run queue**: set the number of parallel runs; **Reference → Sources**: turn on
   automatic updates if wanted (online sources stay unavailable offline; model-card tables work).
   `node scripts/offline-check.mjs` checks the offline kit.

**Going back.** Stop the services, put the old code back, start only MongoDB, restore the `before-upgrade` backup
(`backup.mjs restore ..\runtime\backups\<…-before-upgrade> --files --yes`), start again. The old database expects the
old job folder names: rename the folders back using the list step 6 wrote (`runtime/logs/rename-jobs-<time>.json`,
old → new).

**Without the backup tool** (MongoDB data folder copy, same MongoDB version only): see *File-level copy* below.

---

## Launch checklist (new or moved computer)

1. `node scripts/offline-check.mjs --docker` - must end with "offline ready".
2. `npm --prefix server test` (14 tests), `npm --prefix client run i18n:check`; rebuild the UI if
   `client/src` has files newer than `client/dist/index.html`.
3. `curl localhost:4000/api/health` (Docker: 4001). A server started before an update runs old code
   (new pages show the app instead of the document) - restart it / rebuild the image.
4. End-to-end on a test copy: `npm --prefix server run db:copy-test`; start a second server with
   `PORT=4100 MONGO_URI=mongodb://127.0.0.1:27017/eval_dashboard_uitest node src/index.js` (in `server/`);
   `npm --prefix server run e2e` (mock model, smoke + code) - expect "ok" twice. Then stop it, drop the
   test database, delete the two job folders and logs it lists. `e2e-check.mjs` refuses port 4000.
5. Backups: `npm --prefix server run db:backups`, `backup.mjs verify <folder>`; fresh backup if needed.
6. Docker: rebuild after changes (`docker compose --env-file .env.docker build dashboard`, `up -d`);
   if `docker ps` hangs: `docker desktop restart`.
7. External: the analysis LLM and model servers must answer `curl <base url>/models`.


### Stopping and starting all services

```powershell
powershell -ExecutionPolicy Bypass -File scripts\stop-services.ps1    # before copying the folder (backup, move)
powershell -ExecutionPolicy Bypass -File scripts\start-services.ps1   # afterwards / after a reboot
# -NoDocker: Windows services only
```

`stop-services.ps1` refuses while an evaluation runs or is queued (`-Force` overrides), stops the
dashboard process, shuts MongoDB down cleanly (consistent files in `runtime/mongo/data`) and runs
`docker compose stop`. `start-services.ps1` starts MongoDB and the dashboard as background processes
(logs in `runtime/logs/server.*.log`), then `docker compose up -d`; running services are left alone.
Not in a copy of the project folder: eval_project, the Docker image and its runtime volume. If a
Docker step hangs (Docker Desktop frozen), the scripts give up after 3 minutes: `docker desktop
restart`, then run the script again.

After a reboot - Windows: `scripts\start-services.ps1` (or `scripts\start-mongo.ps1`, then `npm --prefix server start`; nothing
starts by itself); Ubuntu: `scripts/start.sh`; Docker: start Docker Desktop (containers restart).

Recorded check 2026-12-01 (DESKTOP-M9GKBB0): offline check OK; 14/14 tests; server 4000 restarted
(was running old code); end-to-end smoke 3 entries + code 4 entries; database 1 account, 18 own
evaluations, 151,448 samples, 45 published sources; fresh verified backup `...-20261201-164037-ready`;
Docker image rebuilt offline, healthy. Open: analysis LLM 192.168.170.108:8000 unreachable; C: ~4 GB free.
