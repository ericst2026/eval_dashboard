# eval_dashboard: User Guide

eval_dashboard is a web interface for **eval_project** (evalkit). With it you can:

* manage model profiles and test suites,
* start evaluations and follow them live,
* analyse results: scores, individual answers, comparisons between models, trends over time,
* follow a model across training checkpoints (Model progress, Benchmark view, Training overview,
  checkpoint alerts) and ask an LLM for a written progress review (AI analysis),
* use the interface in English or Japanese.

Everything here can also be done with `python main.py ...` in eval_project. The dashboard adds the
web interface, a database of all results, and the analysis pages.

> For installation, architecture and code, see the [Developer Guide](DEVELOPER_GUIDE.md).

---

## Contents

1. [Starting the dashboard](#1-starting-the-dashboard)
   - [The side menu](#the-side-menu)
   - [Language (English / Japanese)](#language-english--japanese)
   - [Accounts and sharing](#accounts-and-sharing)
2. [Concepts](#2-concepts)
3. [A first evaluation in five minutes](#3-a-first-evaluation-in-five-minutes)
4. [Models](#4-models)
5. [Datasets](#5-datasets)
   - [In use and candidates](#in-use-and-candidates)
6. [Test suites](#6-test-suites)
7. [Running evaluations](#7-running-evaluations)
   - [Checkpoints / training stages](#checkpoints--training-stages)
8. [Following a running evaluation](#8-following-a-running-evaluation)
9. [Reading the results of one evaluation](#9-reading-the-results-of-one-evaluation)
10. [Analysis across evaluations](#10-analysis-across-evaluations)
    - [Model progress](#model-progress), [Benchmark view](#benchmark-view), [Training overview](#training-overview),
      [Checkpoint alerts](#checkpoint-alerts), [AI analysis](#ai-analysis)
11. [Importing existing evalkit jobs](#11-importing-existing-evalkit-jobs)
12. [System page](#12-system-page)
    - [Setting up the analysis LLM (administrators)](#setting-up-the-analysis-llm-administrators)
13. [Troubleshooting](#13-troubleshooting)
14. [Recipe: track a model through training](#14-recipe-track-a-model-through-training)

---

## 1. Starting the dashboard

From the `eval_dashboard` folder in PowerShell:

```powershell
.\scripts\dev.ps1
```

This starts MongoDB, the server and the UI. Open **http://localhost:5173** (the development UI) or
**http://localhost:4000** (the built UI served by the server). Both show the same application.

* **Theme:** use the bulb button in the top bar to switch between light and dark.
* **Language:** the globe button in the top bar switches between English and 日本語.
* **Connection:** the top bar shows **live** (green) or **offline** (red) for the live connection
  to the server. When it is offline, pages still load but live updates stop until it reconnects.
  Next to it, **running** shows how many evaluations are in progress (click it to list them).

### The side menu

| Group | Items |
|---|---|
| **Overview** | Counters (models, datasets in use, dataset candidates, suites, task results, samples), running and recent evaluations, evaluations per day, a compact training overview (first 8 models). |
| **Configure** | Models, Datasets, Test suites |
| **Evaluate** | New evaluation, Evaluations, Run queue (running and waiting evaluations), Import jobs (administrators only) |
| **Analyze** | Leaderboard, Compare, Model progress, Benchmark view, Trends & regressions |
| **Reference** | Reference models, Published scores, Compare with mine, Sources |
| **Manage** | Users (administrators: accounts, permissions, registration approval; a badge counts accounts waiting), Trash (deleted items), Settings (administrators: the analysis LLM), System (administrators: setup check, runtime folder) |

### Language (English / Japanese)

The whole interface is available in English and Japanese. Switch with the **globe** menu in the top
bar or the *English / 日本語* switch on the sign-in page.

* The choice is stored **per browser** (`localStorage`), not per account. Without a stored choice
  the browser language decides (Japanese browser → Japanese, otherwise English).
* Menus, forms, tables, dates and Ant Design's built-in texts follow the language. The automatic
  findings on Model progress / Benchmark view are translated by the server; pages reload their data
  when you switch.
* AI analyses are written in the language selected when you press **Analyze with AI**.
* Always English: server error messages, names (models, suites, benchmarks, evaluations), the run
  log and the factual report the AI receives. Untranslated texts fall back to English.

---

## Accounts and sharing

The dashboard needs an account. There are two ways in:

* **Dashboard account:** on the sign-in page, use **Create account** (username, optional display name,
  password of at least 8 characters).
* **External account** (when configured): **Sign in with …** signs you in through your organization's
  account service; **Create an account with …** opens that service's registration. The dashboard creates
  its own account for you at the first sign-in, as a regular user. Passwords of external accounts are
  managed by the service, not here. Until the real service is connected, a **virtual account service**
  (marked "for testing") stands in for it.

The **first account ever created is the administrator** and takes over everything that existed before
accounts were introduced. Your name in the top-right corner opens **Change password** (dashboard
accounts) and **Sign out**.

**Roles and permissions.** An **administrator** can do everything. What a regular **user** may do
is set by four **permissions**, which an administrator grants or revokes on the Users page:

| Permission | Allows | New accounts |
|---|---|---|
| **Run** | Create, copy, start, resume and run again evaluations (their own; others' with *Others' runs* too) | on |
| **Others' runs** | Start, stop, force stop, resume, run again and unqueue **other users' public** evaluations | off |
| **Analysis** | The Analyze pages: Leaderboard, Compare, Model progress, Benchmark view, Trends & regressions, AI analysis and training reports | on |
| **Models & suites** | Create, edit, copy and delete model profiles and test suites | off |

Always, without a permission: see public evaluations with all their tabs (results, samples, breakdown,
performance, log), the Overview page, the Reference section, and stop or unqueue your own evaluations.
Only administrators: datasets (add, inspect, sync, verify, upload), the System and Settings pages,
Import jobs, the Users page, importing model / suite files from eval_project, and renaming or deleting
other users' evaluations. *Others' runs* never covers private evaluations or renaming / deleting.

A user without *Run* is a viewer: New evaluation and the Start / Copy buttons are hidden. A user
without *Analysis* does not see the Analyze menu group; links to those pages disappear too.

**Users page** (Manage → Users, administrators): every account with its sign-in type (dashboard or
external), role, permissions, evaluations, creation date and last sign-in.

![Users page: an administrator and a regular user with the four permission checkboxes](site/assets/img/users-permissions.png)

* **Permissions**: tick or untick a box to grant or revoke it. It takes effect at once, also on pages
  the person has open (their menu and buttons change without reloading). Administrators show *all*.
* **Make admin** / **Revoke admin** grants or removes administrator rights. It takes effect at once.
  A former administrator keeps the permissions ticked for them (new accounts: Run and Analysis).
* **Delete** moves the account to the **Trash** (it can no longer sign in; an administrator can restore it). The person is signed out at once, and their evaluations (and any models
  or suites they own) are transferred to you. An external account can sign in again later through the
  account service, which creates a new regular account.
* You cannot change your own role or delete yourself, and the last administrator always stays.

**Public and private models.** Every model profile is either:

| | Who can evaluate it | Who sees its evaluations and results |
|---|---|---|
| **Public** (default) | every user | every user |
| **Private** | only you (its owner) | only you |

Set it in the model drawer under **Who can use this model**. Changing it later also changes the
visibility of the model's existing evaluations. Private things are invisible to others everywhere:
lists, detail pages, samples, logs, exports, the leaderboard, comparisons, trends and live updates.
Profiles imported from eval_project are **shared**: always public. An administrator can **Copy** one to
make a variant, which can be private.

**Evaluations.** Their owner starts, stops, resumes, runs again, renames and deletes them; administrators
can do the same with public evaluations. Users with *Others' runs* can start, stop and run again other
users' public evaluations. Users with *Run* can **Copy** a public evaluation: the copy is their own.

### Registration approval

![Users page with the approval switch, the status filter and an account waiting for approval](site/assets/img/users-approval.png)

New accounts wait for an administrator before they can be used. This applies to accounts created on the
sign-in page (**Create account**) and to the first sign-in through the external account service.

1. The person creates an account. The page says *Account created. An administrator has to approve it*; no
   session is started.
2. Administrators see a red number next to **Users** in the menu, and on the Users page a yellow box
   *n registration request(s) wait for your decision*. **Waiting for approval** filters the list to them.
3. Tick the permissions the account should have (Run, Others' runs, Analysis, Models & suites), then press
   **Approve**: the person can sign in at once. Or press **Deny** and optionally give a reason.

| Status | Sign-in | What the person sees |
|---|---|---|
| waiting for approval | refused | *your registration is waiting for an administrator's approval* |
| approved | normal | |
| denied | refused, sessions end at once | *an administrator denied this registration: <reason>* |

* A denied account keeps its username: the same name cannot register again. Approve it later, or delete it
  (it goes to the Trash).
* The very first account is the administrator and is approved automatically. Accounts that existed before
  approval was introduced count as approved.
* **New accounts need approval** (top of the Users page) switches approval off: new accounts can then sign in
  at once, as before. The starting value can be set with `REGISTRATION_APPROVAL=false` in `.env`.
* A wrong password still says *wrong username or password*, so the page does not reveal whether a name is waiting.


## 2. Concepts

| Term | Meaning |
|---|---|
| **Model profile** | How to reach a model: a vLLM server URL, or a local Hugging Face model folder, plus generation settings. One profile = one `configs/models/*.yaml` file in evalkit's format. |
| **Dataset** | One benchmark that eval_project can run from its local data (an lm-eval **task**, **group** or **tag**, or an evalkit **evaluation** such as `mt_bench`). A group such as `mmlu` contains many **leaf tasks** (subtasks). |
| **Test suite** | A named list of datasets with settings (few-shot count, document limit, generation settings). One suite = one `configs/suites/*.yaml` file. |
| **Evaluation** | One run of one model profile on one suite. Internally it is an **evalkit job** with a job folder holding all outputs. |
| **Request types** | How a dataset queries the model: **LL** (log-likelihood of answer options, e.g. multiple choice), **GEN** (free generation), **PPL** (perplexity), **EXEC** (generated code that is executed). Chat endpoints support only GEN. |
| **Headline score** | The main number of a benchmark. evalkit picks the metric (e.g. `acc_norm` or `exact_match`) and combines subtasks weighted by their size. |

### Evaluation status

| Status | Meaning |
|---|---|
| **Pending** | Created but not started. **Queued** is also shown as Pending: you pressed Start but the maximum number of runs at the same time is reached (default 3, set by administrators on the Run queue page; `MAX_CONCURRENT_RUNS` is the starting value), so it starts automatically when a slot frees. |
| **In progress** | `main.py` is running. |
| **Completed** | The job finished. Every dataset has results. |
| **Error** | The run failed, was stopped by you, or the server stopped during the run. The message on the evaluation page says which. Results that finished before the error are kept. |

---

## 3. A first evaluation in five minutes

This uses evalkit's built-in **mock** model, so you don't need a GPU or a model server.

1. Go to **New evaluation**.
2. **Model:** pick `mock` (or another profile whose server is running).
3. **Test suite:** pick `smoke`.
4. Under **Documents**, switch from *full* to *partial* and enter `3`. Each dataset then uses only 3
   documents.
5. Open the advanced options and enable **Start the mock vLLM server for this run**.
6. Click **Create & start**.

The evaluation page opens. The **Progress** tab updates live, and when the run completes, open
**Results**.

---

## 4. Models

**Menu: Configure → Models**

The list shows every model profile: its name, backend, endpoint, served model name and server
URLs. It also shows where the profile came from:

* **project**: imported from `eval_project/configs/models/*.yaml`. It is marked **modified**
  after you change it in the dashboard.
* **dashboard**: created in the dashboard.

### Actions

| Action | What it does |
|---|---|
| **New model** / **Edit** | Opens the form in a side drawer. The right side shows the YAML that will be generated, updated as you type. Settings are checked against evalkit's rules before saving. |
| **Duplicate** | Copies a profile so you can create a variant, e.g. a different temperature. |
| **Restore project file** | For a modified project profile: discards dashboard changes and goes back to the YAML file's settings. |
| **Check** | Calls the profile's servers (`GET /v1/models`) and reports whether each one answers and which model it serves. Use it before starting a long run. |
| **Sync from project** | Re-reads `configs/models/*.yaml`. New files are added. Profiles you modified in the dashboard are kept as they are. |
| **Delete** | Moves the profile to the **Trash** (refused while one of its evaluations runs or waits in the queue). Evaluations keep their own snapshot of the settings they used. |

Editing a profile never changes eval_project's files. The YAML used for a run is generated inside
eval_dashboard (see [section 7](#7-running-evaluations)).

### Important fields

| Field | Notes |
|---|---|
| **Backend** | `vllm`: an OpenAI-compatible server (the usual choice). `hf`: load the model in-process with Hugging Face. `dummy`: for tests. |
| **Endpoint** | `completions` supports every request type (LL, PPL, GEN, EXEC). `chat` supports generation only, so LL datasets such as plain multiple choice cannot run. |
| **Base URLs** | One per server replica, ending in `/v1` (e.g. `http://10.0.0.5:8000/v1`). Requests are spread over the replicas. |
| **Served model name** | The id the server reports at `GET /v1/models`. |
| **Tokenizer** | A local folder, or a model name (e.g. `Qwen/Qwen3-4B-Base`) looked up in the **Tokenizer path**. Empty = looked up from the served model name. Local-weights (hf) models use the tokenizer next to their weights unless a name is given. |
| **Tokenizer path** | The folder tokenizers are looked up in by name. Default and value of every registered model: `eval_project\data\tokenizers`. A relative path starts at the folder that **contains** eval_project, so the same value works on Windows (`D:\cosmos\eval_project\data\tokenizers`) and in Docker. The field shows which folder was found (*name → folder*) or why nothing was; a vLLM *completions* model whose tokenizer is not there cannot start. It is a dashboard setting: the generated YAML gets the folder found as `tokenizer:`. |
| **Context window (max_length)**, **max_gen_toks** | Prompt + output token limit, and maximum generated tokens. |
| **Concurrent requests / replica**, **Timeout (s)**, **Max retries** | Throughput and robustness. |
| **Apply chat template**, **System instruction** | Format prompts as chat messages. |
| **Thinking mode**, **Think end token** | For reasoning models. Thinking mode requires the chat template. The output after the think end token (e.g. `</think>`) is what gets scored. |
| **gen_kwargs** | Generation settings that override the datasets' own (e.g. `{"temperature": 0}`). **task_gen_kwargs** (legacy, shown read-only on old profiles with **Remove**) did the same for datasets matching a name pattern; settings that belong to a dataset now go in the dataset's **Generation settings** or the suite entry (see *Generation settings: where each belongs*). |
| **API key env var** | The *name* of an environment variable that holds the key. The key itself is never stored. |
| **Model path**, **Device**, **dtype**, **Batch size** | `hf` backend only. |

---

## 5. Datasets

**Runnable means really runnable.** eval_project knows about 13,000 lm-eval tasks, but most have no local
data. Every leaf task with local files is **built offline** the way a run builds it (data loaded,
documents counted, prompts and metrics set up). Only tasks that build count as runnable; the rest are
left out, or shown as *partial* / *unavailable* with the reason (dataset not downloaded, a Python package
missing, needs the internet, ...). The page says when this was last verified; an administrator can run
**Verify all** again (about 5 minutes) after adding data to eval_project.

**Menu: Configure → Datasets**

The page shows the datasets **in use** (used by your test suites or added by hand); the switch
**Candidates** shows everything else eval_project can run from its local `data/` folder (1,400+
entries in total). Each row shows:

* **kind:** task, group, tag or evaluation;
* **status:** *ok*, *partial* (some subtasks have no local data) or *unavailable*;
* request types, number of documents and subtasks, source dataset, licence, and which suites use
  it.

**Filters** at the top: In use / Candidates, search, kind, status, family, request type, used by suite. By default the
list shows *top-level* entries (groups and stand-alone tasks), not every subtask of e.g. MMLU.

| Action | Who | What it does |
|---|---|---|
| **Add datasets** | everyone | Pick candidates and add them to the datasets in use (see below). |
| **Inspect** | everyone | Builds the dataset in eval_project (takes a few seconds). Shows its exact leaf tasks, request types, document counts, metrics and an example document. |
| **Sync from project** | admin | Re-exports the catalog from eval_project (about 30 s). Do this after adding data or tasks to eval_project. |
| **Verify all** | admin | Builds every leaf task offline (about 5 minutes), then re-exports. |
| **Load JSON** | admin | Loads a dataset JSON file (your own entries or extra details), saves it in `eval_dashboard/datasets/` and lists its datasets under In use. See *Loading your own datasets* below. |

### The dataset drawer

![Dataset drawer for arc_challenge: background, official vs project settings and models evaluated on it](site/assets/img/dataset-drawer.png)

Click a dataset to open its drawer.

| Tab | Content |
|---|---|
| **About** | Author, release date, paper, description and the recommended settings (from `datasets/info/benchmarks.json`); the generation verdict (*ok*, *check*, *change*); the models evaluated on it, with their latest score, and **Performance history** (opens the Benchmark view for it) |
| **Samples** | Example documents, grouped by subject when the dataset has subjects (e.g. the 14 MMLU-Pro categories) or by leaf task |
| **Generation settings** | The task's own settings and the dataset's overrides (users with *Models & suites*): they apply to every suite that uses the dataset. See Generation settings |
| **Details** | The catalog entry: kind, leaf tasks, request types, documents, source, licence; **Inspect** results |

* **Qwen3.5 card** (`evalkit_q35_*`, shown as *q35*) marks the tasks eval_project added to reproduce the Qwen3.5
  model card: chat prompts in thinking mode with the card's settings. Use them with thinking profiles only.
* **Inspect** (administrators) builds the dataset offline in eval_project (no model involved) and lists its exact
  leaf tasks, request types, splits and document counts, and which subtasks fail to build here. It updates the
  *Documents* and *Request types* columns.
* **Delete** (administrators) is offered only for datasets added with Load JSON; catalog entries come from
  eval_project. A dataset a test suite uses cannot be deleted.
* The generation verdicts compare this project's settings with the benchmark's paper, its reference implementation and the
  model cards. 66 of the 81 entries are marked *unverified* (written from the sources' known settings, not re-checked online
  for this release); the drawer says so. Verdicts:
  51 *ok*, 25 *check* (works, but a report uses another setting), 5 *change* (`bbh_cot_fewshot`: the stop
  sequence cuts chains of thought; `drop`: zero-shot with stop "." truncates decimal answers; `hendrycks_math`: a
  setup no published number uses; `longbench2`: log-likelihood instead of the official generative test;
  `mmlu_redux_generative`: the answer filter misreads chat replies). The drawer gives the reason and the suggested setting.


### In use and candidates

Your **test suites decide** which datasets are in use:

* **In use** (default view): every dataset at least one of your suites contains, plus datasets
  someone added by hand. The **Used by** column lists the suites; a hand-added dataset no suite uses
  shows a blue **added** tag.
* **Candidates**: everything else. Each row has an **Add** button; **Add datasets** opens a dialog to
  search the runnable top-level candidates and add several at once (**Add n**).
* Adding a dataset to a suite (the suite editor searches the whole catalog) makes it in use as soon
  as the suite is saved. Removing it from every suite returns it to the candidates, unless it was
  added by hand.
* Administrators can send a hand-added dataset back to the candidates (minus button next to the
  **added** tag). A dataset still used by a suite stays in use.
* The Overview page counts **Datasets in use** and **Dataset candidates** (candidates that are not
  unavailable).

### Loading your own datasets (Load JSON)

A dataset JSON file adds entries to the dashboard's dataset catalog, or adds details (a
description, a size, a licence) to entries that are already there. Administrators load one with
**Load JSON** on the Datasets page; you can also drop the file into `eval_dashboard/datasets/`.
Either way it is loaded again at every server start.

> **The JSON describes a dataset, it does not create one.** Evaluations run through eval_project
> (lm-evaluation-harness), so `name` must be a task, group or tag eval_project already has (a task
> YAML with its data available). For a brand-new dataset, add the task to eval_project first (see
> *Adding a new task to eval_project* below), then load the JSON or press **Sync from project**. Unknown names are kept but marked **not verified**,
> and a suite that uses them fails when evalkit checks it.

**Sample** ([docs/site/assets/examples/datasets-sample.json](site/assets/examples/datasets-sample.json)):
the first two entries enrich datasets the catalog already has; the third adds a new entry with
every common field.

```json
{
  "datasets": [
    {
      "name": "gsm8k",
      "description": "Grade-school math word problems; our standard maths check (8-shot)"
    },
    {
      "name": "arc_challenge",
      "description": "Hard science multiple choice (ARC-Challenge)"
    },
    {
      "name": "my_support_qa",
      "kind": "task",
      "description": "Internal customer-support QA set (500 questions, exact match)",
      "request_types": [
        "GEN"
      ],
      "n_docs": 500,
      "dataset_path": "my-org/support-qa",
      "dataset_name": "v2",
      "license": "internal",
      "family": "tasks/my_org",
      "default_num_fewshot": 0,
      "top_level": true
    }
  ]
}
```

A plain array works too, and a bare string is a name: `["gsm8k", {"name": "arc_challenge"}]`.

| Field | Meaning |
|---|---|
| `name` *(required)* | task / group / tag name exactly as eval_project knows it (also what suites list), or an evalkit evaluation such as `mt_bench` |
| `description` | shown under the name in the list and pickers |
| `kind` | `task` (default), `group`, `tag` or `evaluation` |
| `request_types` | any of `LL`, `GEN`, `PPL`, `EXEC` |
| `n_docs` | number of documents |
| `n_subtasks`, `subtasks` | for a group / tag: leaf task count and names |
| `dataset_path`, `dataset_name` | source dataset (e.g. Hugging Face repo and config) |
| `license`, `revision`, `family` | provenance; `family` groups datasets in the filter |
| `default_num_fewshot` | few-shot count the task uses by default |
| `top_level` | `true` (default) lists it under "benchmarks only"; `false` for a subtask |
| `tags`, `needs_judge` | display hints; `needs_judge: true` = needs an LLM judge |
| `status` | `ok` / `partial` / `unavailable`; normally leave it out (the catalog export sets it). Without it a new name shows **not verified** |

camelCase keys (`requestTypes`, `nDocs`, ...) are accepted; unknown fields are ignored.

What happens when you load it:

1. **Checked**: `{"datasets": [...]}` or an array; every entry needs `name`; `kind` / `status`
   must be allowed values. Otherwise nothing is loaded and the message says what is wrong.
2. **Merged** into the catalog: existing names get the fields you gave, new names are created.
3. **Saved** as `eval_dashboard/datasets/<file name>.json` (same name = replaced), so it applies at
   every start. Delete the file there to stop applying it.
4. **Listed under In use** (marked **added**); the message says how many entries eval_project
   does not know.

Next: add the dataset to a suite (Test suites; the editor searches the whole catalog) and start an
evaluation with it. **Sync from project** refreshes `status`, document counts and other fields
eval_project knows; JSON values for fields the export does not set remain.


### Adding a new task to eval_project

Evaluations run through eval_project (lm-evaluation-harness), so a dataset the dashboard does not
offer yet is added **in eval_project** first, then picked up by the dashboard. eval_project's own
guide: `eval_project/doc/development/extending/benchmarks.html`; working example: the task
`evalkit_example_arith`.

**Case A: lm-eval already has the task, only the data is missing**

1. Download the dataset repo into `eval_project/data/hf/<org>/<repo>/` with every split the task
   uses (e.g. `huggingface_hub.snapshot_download(..., repo_type="dataset", local_dir=...)`).
2. In eval_project run `python main.py check-data --load`; the task should be `ok`. If a split or
   config is not found, add the repo to `SPLIT_RENAMES` or `OVERRIDES` in `src/evalkit/offline.py`.
3. Run `python main.py dev registry` to record its version and licence.
4. Check the task's Python code for run-time downloads (runs are offline).

**Case B: your own benchmark** (three pieces, all inside eval_project)

1. Data, one file per split, in `data/custom/<name>/` (jsonl, parquet or csv), e.g. `test.jsonl`:

   ```json
   {"question": "What is 25 + 50?", "choices": ["76", "74", "75", "65"], "label": 2, "difficulty": "no_carry"}
   ```

2. A registry entry in `configs/datasets.yaml` (tasks refer to this name):

   ```yaml
     my_support_qa:
       source: manual
       path: data/custom/my_support_qa
       format: [jsonl]
       revision: "1.0"
       license: internal
   ```

3. A task YAML in `tasks/<folder>/` (all of `tasks/` is loaded automatically):

   ```yaml
   task: my_support_qa
   dataset_path: my_support_qa        # the registry name above
   training_split: train              # few-shot examples (optional)
   test_split: test
   output_type: multiple_choice       # or generate_until / loglikelihood_rolling
   doc_to_text: "Question: {{question}}\nAnswer:"
   doc_to_choice: "{{choices}}"
   doc_to_target: label               # option index (multiple choice) or answer text (generation)
   metric_list:
     - {metric: acc, aggregation: mean, higher_is_better: true}
   metadata: {version: 1.0}
   ```

| Task YAML field | Meaning |
|---|---|
| `output_type` | `multiple_choice` (LL), `generate_until` (GEN), `loglikelihood_rolling` (PPL) |
| `doc_to_text` | Jinja template of the prompt |
| `doc_to_choice` | list of options (multiple choice) |
| `doc_to_target` | gold answer: option index or text |
| `generation_kwargs` | for generation, e.g. `{until: ["\n\n"], max_gen_toks: 256}` |
| `filter_list` | answer extraction for generation (see lm-eval's `gsm8k.yaml`) |
| `num_fewshot` | default few-shot count |
| `include` | reuse a template YAML (see `tasks/mmlu_redux/`) |

To change a built-in lm-eval task, copy its YAML into `tasks/` under a new name rather than editing
the vendored copy. Short data fields (like `difficulty`) are stored with every sample, so the
Breakdown tab splits accuracy by them. Full reference:
`eval_project/lm-evaluation-harness/docs/task_guide.md`.

**Then, in the dashboard**

1. **Verify all** on the Datasets page (admin, ~5 min). Once datasets have been verified, a task
   missing from the verification counts as unavailable and is not offered; **Sync from project**
   alone only re-exports the list. **Inspect** in a row checks one task.
2. Add the task to a test suite; it then appears under **In use**.
3. Optionally load a dataset JSON to give it a description.
4. Start an evaluation with that suite.

The dashboard never writes into eval_project: these files are edited there by hand.

---

## 6. Test suites

**Menu: Configure → Test suites**

A suite is the list of datasets an evaluation runs. Suites from `eval_project/configs/suites/` are
imported automatically and marked **project**. Like models, they are marked **modified** when you
edit them, and **Restore** brings back the file's settings.

### Building or editing a suite

Click **New suite**, or **Edit** on an existing suite.

1. **Name**, **Description**, **Priority** (lower = shown first).
2. **Defaults:** **Default few-shot** (empty = each dataset's own default) and **Default limit**,
   the number of documents per leaf task. A limit is either a count (`60`) or a fraction (`0.1` =
   10%). Empty = all documents.
3. **Add datasets:** search the catalog (e.g. `mmlu`, `gsm8k`, `ifeval`) and add entries.
4. Per entry you can override **few-shot**, **limit** and **gen_kwargs**. Under each dataset name,
   **Task defaults** shows what the task does by itself when a field is left empty: its few-shot count
   and generation settings from the task YAML (hover for the full text). The few-shot field shows the
   value that applies as grey placeholder text. A blue **+ dataset settings** tag means the dataset
   has its own **Generation settings** (Datasets page); hover to see them. They apply in every suite,
   and the entry's gen_kwargs override them key by key (see *Generation settings: where each belongs*).
5. **Exclude leaf tasks:** name patterns to skip, e.g. `*gpqa*` for datasets whose data is not
   local.

The right side shows the suite's **size** (entries, leaf tasks, documents, request types) and the
**YAML** that will be generated. **Save** stores the suite. **Evaluate** opens New evaluation with
this suite selected.

### Copying a suite

Click **Copy** on a suite in the list (the copy icon), or **Copy** in the suite editor. Give the copy a
name (a free name such as `code-copy` is suggested; names already in use are refused) and, if you
like, a new description, then click **Create copy**. The copy opens in the editor.

* The copy has the same datasets, few-shot counts, limits, gen_kwargs and exclusions. It is a new
  **dashboard** suite owned by you, so you can change it. The original is not changed.
* A copy of a project suite is not linked to the project file: Restore and project sync do not touch it.
* In the editor with unsaved changes, choose what to copy: **as shown, with my unsaved changes**, or
  **the saved suite**. This is also how you "save as" a new suite.
* Anyone can copy any suite. Suites you cannot change (shared project suites, other users' suites)
  open read-only with a note pointing to **Copy**. To rename a project suite, copy it.

---

## Base vs instruct, CoT vs no-CoT

Two settings decide most of what a score means, and they live in different places:

* **Base vs instruct** (and, for reasoning models, **thinking vs non-thinking**) is a property of the
  **model profile**: how prompts are rendered and sent.
* **CoT vs no-CoT** is a property of the **dataset variant** in the suite: its prompt, its answer
  extraction and its token budget. No profile field turns chain of thought on or off.

Change either one and you measure something else, so compare scores only when both are the same.

### Base and instruct models

A **base** (pre-trained) model continues text. An **instruct** / chat (post-trained) model was trained
further to answer chat messages, and ships a chat template.

| | Base | Instruct / chat |
|---|---|---|
| Prompt | Plain text: task description, solved few-shot examples, the question; the model continues after `Answer:` | The same parts rendered with the model's chat template: a system message, each few-shot example as its own user / assistant turn, the question as the last user turn, then the assistant header |
| Profile (**Chat template & thinking**) | **Apply chat template** off, **Thinking mode** *model has none* | **Apply chat template** on; **System instruction** optional |
| **Endpoint** | `completions`: LL, PPL, GEN, EXEC | `completions` (evalkit renders the template with the local tokenizer; every request type) or `chat` (the server renders it; GEN and EXEC only) |
| Datasets meant for it | LL multiple choice (`mmlu`, `arc_challenge`, `hellaswag`), few-shot generation (`gsm8k`, `bbh_cot_fewshot`, `minerva_math`), code continuation (`humaneval`, `mbpp`) | instruction prompts (`ifeval`, `gsm8k_cot_zeroshot`, `mmlu_redux_generative`), chat-style code (`humaneval_instruct`, `mbpp_instruct`), judged chat (`mt_bench`) |

* Without a chat template the roles disappear: a **System instruction** becomes plain leading text.
* An instruct model on `completions` can still run LL datasets: each option is scored right after the
  template's assistant header. The Open LLM Leaderboard v2 ran chat models this way.
* Plain `humaneval` / `mbpp` expect bare code. A chat model answers with prose or Markdown and scores
  near 0%; use `humaneval_instruct` / `mbpp_instruct`, which ask for a solution, pre-fill the reply
  with a code block and extract the code.

**Why the scores are not comparable:** the model sees different text. Published reports test base and
instruct models with different benchmarks and settings. evalkit's reproduction notes say gaps of 10 or
more points usually mean a setup problem such as a chat template on a base model.

#### Thinking and non-thinking

Reasoning models (Qwen3, Qwen3.5) have two modes in one checkpoint. Set **Thinking mode** to
*thinking* or *non-thinking*. Qwen3/3.5 templates think by default, so *model has none* does **not**
mean off. Thinking mode needs **Apply chat template** (the form refuses it otherwise). At job start
evalkit checks that the rendered prompt really is in the stated mode. In thinking mode evalkit:

* sends no stop sequences to the server (they could match inside the reasoning);
* scores only the text after the last **Think end token** (default `</think>`);
* counts an answer as wrong when its thinking hits the token limit (Samples tag *thinking not
  finished*, Performance tab *unfinished thinking*);
* refuses LL / PPL datasets, datasets that pre-fill the reply (`humaneval_instruct`, `mbpp_instruct`,
  RULER) and bare-code datasets (`humaneval`, `mbpp`). The suite `all_generation` contains only
  datasets that work in both modes.

Scores differ a lot between the two modes. Compare a model only with runs in the same mode.

#### Base / instruct in the Reference section

Every published model has a **Kind**: *base* or *instruct*. It comes from the source when the source
says (leaderboard model type, EvalPlus "prompted", the report's model kind). Otherwise it is guessed
from the name: `base` in the name gives *base*; words such as `instruct`, `chat`, `-it`, `sft`, `dpo`,
`rlhf`, `thinking`, `reasoning` or `r1` give *instruct*; any other name counts as *base*. In **Compare with
mine**, set the **base** / **instruct** filter to match your profile. The setting under each
benchmark (e.g. *4-shot, CoT*) is the published one; your run is comparable only if your suite
used it.

### CoT and no-CoT dataset variants

A chain-of-thought variant differs from the plain one in four ways:

1. **Prompt**: few-shot examples with worked reasoning, or a zero-shot "Let's think step by step."
2. **Request type**: always GEN. Log-likelihood variants score options and generate nothing.
3. **Answer extraction**: filters find the final answer in the reasoning. GSM8K CoT tasks score two:
   `strict-match` (needs "The answer is N") and `flexible-extract` (the last number in the output).
   The headline uses `strict-match`. A gap between the two comes from formatting, not from the
   model's reasoning.
4. **Token budget**: reasoning needs room (`bbh_cot_fewshot` 1,024 tokens, `mmlu_pro` 2,048).

| Benchmark | No CoT | CoT |
|---|---|---|
| BBH | `bbh_fewshot` (3-shot, direct answer, raw output compared exactly), `bbh_zeroshot`, `leaderboard_bbh` (LL) | `bbh_cot_fewshot` (3-shot, reads "the answer is …"), `bbh_cot_zeroshot` |
| GSM8K | `gsm8k`, `evalkit_gsm8k` (examples are the dataset's own short solutions ending in `#### N`) | `gsm8k_cot`, `evalkit_gsm8k_cot` (8 hand-written CoT examples), `gsm8k_cot_zeroshot` |
| MMLU-Pro | `leaderboard_mmlu_pro` (LL, 5-shot) | `mmlu_pro` (5-shot CoT) |
| CRUXEval | `cruxeval_output`, `cruxeval_input` (lm-eval: direct prompt, 10 sampled answers; evalkit found its output extraction drops the quotes of string answers) | `evalkit_cruxeval_output_cot`, `evalkit_cruxeval_input_cot` (official CoT prompt) |
| MATH | none | `minerva_math`, `evalkit_minerva_math` (4-shot worked solutions) |

`evalkit_gsm8k`, `evalkit_gsm8k_cot` and `evalkit_minerva_math` are the lm-eval tasks with answers
compared as numbers (GSM8K) or a text-answer check added (MATH); the report suites use them.

**Configuring it in the suite editor** (Configure → Test suites):

1. **Add datasets**: search for the benchmark (e.g. `bbh`) and add the variant you want.
2. **Few-shot**: the published shot count (BBH 3, GSM8K 4 in the Qwen3 report). Zero-shot variants
   (`*_cot_zeroshot`) set 0 in their own definition and ignore the suite's value.
3. **gen_kwargs (protocol)**: stops and room for the reasoning, e.g. the report suites give
   `bbh_cot_fewshot` `{"until": "</s>", "Q:", "\n\n", "max_gen_toks": 2048}`. Datasets that set no
   token limit of their own fall back to the profile's **max_gen_toks** (lm-eval's 256 if they define
   no generation settings at all).

Keep decoding (temperature, top_p) in the profile's **gen_kwargs** and the benchmark protocol (stops,
limits) in the suite. The suite entry's gen_kwargs override the profile's for the same keys.

**Thinking models and CoT:** a thinking model reasons in its thinking block whatever the prompt
asks. A CoT variant only adds reasoning examples. The dataset limits (256 to 2,048 tokens) are made
for answers without long reasoning. The shipped `qwen3.5-4b-thinking` profile therefore gives every
generation dataset 32,768 tokens (81,920 for HMMT and LiveCodeBench) through its legacy `task_gen_kwargs`.
For a new thinking model, copy the suite and raise `max_gen_toks` in its entries (a suite for thinking runs):
a dataset's **Generation settings** apply to every model that runs it. See
Generation settings. A non-thinking chat model may
still explain before it answers. That breaks variants that compare the raw output, such as
`bbh_fewshot`: any extra text makes the answer wrong.

### Recipes

| Goal | Model profile | Suite | Compare with |
|---|---|---|---|
| Qwen3 report, base models | like `qwen3-4b-base`: `completions`, chat template off, *model has none*, greedy | `qwen3_base_report` (CoT where the report says CoT: `mmlu_pro`, `bbh_cot_fewshot`, `evalkit_gsm8k_cot`, `evalkit_minerva_math`) | *Qwen3 Technical Report - pre-trained base models*, filter **base** |
| Qwen2.5 report, base models | like `qwen2.5-0.5b`: chat template off, greedy | `qwen25_base_report` (`evalkit_gsm8k` 4-shot) | *Qwen2.5 Technical Report - base models* |
| Qwen2.5 report, instruct models | like `qwen2.5-0.5b-instruct`: chat template on | `qwen25_instruct_report` (settings not published; evalkit's assumptions) | *Qwen2.5 Technical Report - instruct models*, filter **instruct** |
| Chat model vs Open LLM Leaderboard v2 | chat template on, `completions`, *non-thinking* for Qwen3/3.5 | `open_llm_leaderboard_v2` | *Open LLM Leaderboard v2* |
| Thinking model | like `qwen3.5-4b-thinking`: chat template on, *thinking*, `</think>`, model-card sampling, large token budget | `all_generation`, `qwen35_card_sized` | *Qwen3.5-4B model card - language benchmarks*; repeat runs, because sampling varies |
| Same model, no thinking | like `qwen3.5-4b`: *non-thinking*, greedy | any, including LL | other non-thinking runs only |

### Common pitfalls

| Symptom | Cause and fix |
|---|---|
| 10+ points below the published value | Chat template on a base model, or off on an instruct model. The Models list shows a *chat template* tag on profiles that use one. |
| Run refused before it starts | LL / PPL datasets on a `chat` endpoint or in thinking mode. The suite editor's request-type tags show which entries are LL / PPL. |
| Answers start with reasoning, `<think>` in prompts | Qwen3/3.5 with **Thinking mode** *model has none*: set *non-thinking*. |
| CoT score low, answers cut off | **max_gen_toks** too small: the reasoning never reaches "The answer is". Check **Samples**; raise the limit in the suite entry's gen_kwargs. |
| BBH words like "Queen" cut off | lm-eval's stop `Q`; use `Q:` as the report suites do. |
| HumanEval / MBPP near 0% for a chat model | Use `humaneval_instruct` / `mbpp_instruct`. |
| My number differs from the published one, or from the Results tab | Different variant, shots, filter or mode. A reference may use another filter than the headline (the Qwen3 GSM8K mapping uses `flexible-extract`). Compare like with like: same variant, few-shot, mode and decoding. |

## Generation settings: where each belongs

Generation settings (`temperature`, `top_p`, `max_gen_toks`, `until`, ...) come from five layers (you set three of them). evalkit merges
them for every dataset in a fixed order; a later layer wins key by key.

| Order | Layer | Where you set it | Typical content |
|---|---|---|---|
| 1 | lm-eval defaults | (built in) | `temperature: 0`, `max_gen_toks: 256`, `until`: the few-shot delimiter. Used only for keys no layer sets |
| 2 | Task YAML | eval_project `generation_kwargs` (read-only here) | what the benchmark defines: stop sequences, answer length, greedy or sampling |
| 3 | Model profile `gen_kwargs` | **Models** → edit → Generation | what the model maker recommends for every task, e.g. Qwen3 thinking `temperature 0.6, top_p 0.95, top_k 20` |
| 4 | Suite entry `gen_kwargs` | **Test suites** → editor; filled from the suite's defaults, then the dataset's **Generation settings** (Datasets → a dataset → Generation settings), then the entry itself | per-dataset settings: a longer answer budget for math, a sampling setup for pass@k |
| 5 | Model profile `task_gen_kwargs` (legacy) | shown read-only on old profiles, with **Remove** | per-task overrides for one model; use the dataset's Generation settings instead |

After the merge:

* `max_gen_toks` of the **model profile** is used only when no layer set a token limit for that task.
* `temperature > 0` turns `do_sample` on.
* Tasks designed to sample (their YAML sets `do_sample: true`) keep their own sampling keys (`temperature`,
  `top_p`, `top_k`, `min_p`, `do_sample`); the profile cannot make them greedy.
* The **evaluation** adds no generation settings. It sets only the **sampling seed** (New evaluation → Advanced), so a
  sampled run can be repeated.
* In thinking mode no stop sequences are sent to the server (they could match inside the reasoning).

The **Configuration** tab of an evaluation shows the generated suite YAML with the merged `gen_kwargs`, and the Log
shows the settings evalkit used per task.

### Which level for which parameter

| Parameter | Set it on | Why |
|---|---|---|
| `until` (stop sequences) | the task (leave the YAML's) | depends on the prompt format, not on the model |
| `max_gen_toks` | the dataset's **Generation settings** (e.g. 1024 – 4096 for MATH, AIME); the model profile's `max_gen_toks` as the fallback for long-answer models | the answer length is a property of the benchmark; a reasoning model needs a large fallback |
| `temperature`, `top_p`, `top_k`, `min_p` | the model profile `gen_kwargs` when the model maker recommends them; the dataset when the benchmark defines sampling (pass@k) | a model card's sampling settings apply to every task; a benchmark's own sampling protocol applies to every model |
| `repetition_penalty`, `presence_penalty` | the model profile | model behaviour, the same for every task |
| `num_fewshot`, `limit` | the suite entry (not generation settings) | how the benchmark is run |
| sampling seed | the evaluation | repeatability of one run |
| `max_length` | the model profile (at most the server's `max_model_len`) | the context window: prompt + answer |

> **Tip:** to compare with a published number, copy the report's setting into the dataset's Generation settings (it then
> applies to every model) rather than into one model profile.

Example: `qwen3.5-4b-thinking` on `gsm8k`. The task YAML says greedy, `max_gen_toks 256`, stop at `Question:`. The profile
adds `temperature 0.6, top_p 0.95, top_k 20`; the dataset's Generation settings add `max_gen_toks 4096`. The run uses
`temperature 0.6, top_p 0.95, top_k 20, do_sample true, max_gen_toks 4096` and, in thinking mode, no stop sequences.

Changing generation settings changes what is measured. **Resume** of a stopped evaluation therefore refuses a changed
token limit or sampling setting (evalkit would mix two settings in one result); use **Run again** for that. Other
profile changes (timeouts, concurrency, server URL) are used by Resume.


## 7. Running evaluations

### Creating

**Menu: Evaluate → New evaluation**

| Field | Notes |
|---|---|
| **Model**, **Test suite** | Required. A summary of the suite (datasets, documents, request types) is shown next to the form. |
| **Name** | Defaults to `model · suite`. |
| **Checkpoint / training stage** | Optional label of the training stage this run measures, e.g. `sft-v2`, `step-12000` (max. 80 characters). |
| **Training step** | Optional number. Orders the runs on Model progress and can be its x-axis. |
| **Documents** | **full**: every document. **partial**: at most N documents per leaf task, chosen as the **first N** or **seeded random** (with a seed). Use partial for quick checks. |
| **Only these entries** | Run only some of the suite's entries (`--tasks`). Empty = the whole suite. |
| **Exclude** | Name patterns to skip (`--exclude`), e.g. `*gpqa*`. |
| **Judge model** | A model profile, served by vLLM, that grades answers for datasets that need a judge (e.g. MT-Bench). |
| **RULER lengths** | Context lengths in tokens for RULER long-context tasks, e.g. `4096, 8192`. Capped at the model's max_length. |
| **Sampling seed** | Change it between repeated runs of a sampling (temperature > 0) configuration. |
| **Bootstrap iterations** | For error bars of non-mean metrics. 0 = skip. |
| **Start the mock vLLM server** | Starts evalkit's mock server for this run. For testing only. |
| **Notes** | Free text. |

* **Create (pending)** saves the evaluation without starting it.
* **Create & start** saves it and starts it right away.

### Checkpoints / training stages

An evaluation can record which **checkpoint** of the model it measured: a **label** (shown instead
of the evaluation name, e.g. `step 20k`) and a **step** (a number). When *every* evaluation of a model
has a step, Model progress orders them by step and offers *training step* as x-axis; otherwise they
are ordered by date. Without a label, the step is shown as `step 12000`.

Set or change it in **New evaluation**, with the purple checkpoint tag on the **evaluation page**
(only people who may manage the evaluation), or for all evaluations of a model at once with the
**Checkpoints** button on **Model progress**. The **Evaluations** list shows it as a purple tag after
the name.

### What happens on Start

1. The model profile and the suite are written as YAML files in evalkit's format. If an identical
   file already exists (the eval_project file itself, or one generated earlier), it is reused and
   nothing is written. The evaluation's **Log** says which: "generated" or "identical file
   exists".
2. The dashboard runs eval_project's `main.py run --model <yaml> --suite <yaml> ...` with your
   options. The exact command is shown in the **Configuration** tab.
3. evalkit's job outputs go to `eval_dashboard/runtime/outputs/jobs/<job_id>/`. eval_project's own
   `outputs/` folder is not touched unless the administrator configured it (see the Developer
   Guide).

### The Evaluations list

**Menu: Evaluate → Evaluations**

Every evaluation with its status, progress bar (datasets finished / total), model, suite, duration
and headline scores. You can filter by status, model, suite or name. The list updates live. A purple
tag after the name is the evaluation's checkpoint.

| Action | When | What it does |
|---|---|---|
| **Start** | Pending | Starts it, or queues it if the maximum number of runs is reached. |
| **Stop** | In progress | Stops `main.py` and the processes it started. The evaluation becomes *Error* with "cancelled by the user". Finished datasets keep their results. |
| **Force stop** | In progress, after Stop | Shown when Stop was pressed but `main.py` is still running. Kills it and frees its run slot at once (see *Run slots* below). |
| **Unqueue** | Queued | Takes it out of the queue without starting it. |
| **Resume** | Error | Continues the same evalkit job. Finished datasets are skipped and cached model answers are reused, so you only pay for what is missing. |
| **Run again** | Error | Runs **the same evaluation** again from the start, with the model and suite as they are now. Its results so far are replaced (the old evalkit job folder is kept on disk). The name does not change. |
| **Copy** | Any | A new evaluation with the same suite and options. You can change the name, the model (for example another checkpoint), the checkpoint and the notes, and start it at once. The original and its results stay as they are. This is the way to repeat a *Completed* evaluation. |
| **Delete** | Any | Moves the evaluation and its stored results to the **Trash** (restorable; the evalkit job folder is kept). For a running evaluation, the detail page asks to **force stop and delete**. |

**Resume, Run again or Copy?** *Resume* continues the old job and keeps what finished. *Run again*
starts over in the same evaluation (useful after fixing a model or suite problem). *Copy* keeps the
old evaluation and makes a new one next to it.

### Run slots

At most n evaluations (default 3; administrators set it on the Run queue page) run at the same time; each running evaluation
holds a **run slot**. Further evaluations wait in the **queue** (shown as *Pending · queued*) and start
in order when a slot is free. The **Run slots** button above the list (and on a queued evaluation's
Progress tab, and the System page) shows:

* each slot: the evaluation that holds it, its owner, since when it runs, when `main.py` last printed
  something, its progress, and the process state (*running*, *stopping…*, *ended, finishing*, *process gone*);
* the queue, in order.

A run can get stuck: `main.py` hangs, does not react to Stop, or ended without the dashboard noticing.
Then its slot is never freed and the queue does not move. The panel warns when a process has ended or
printed nothing for 15 minutes. The owner (or, for public evaluations, an administrator or a user with *Others' runs*) can then:

| Action | What it does |
|---|---|
| **Stop** | The normal stop: asks `main.py` to end. |
| **Force stop** | Kills `main.py` and its child processes and frees the slot **at once**, without waiting for the process. The evaluation becomes *Error* ("force-stopped by …"). Finished datasets can be read again (**Read the job folder again** on the evaluation page) or continued with **Resume**. The next queued evaluation starts. |
| **Force stop and delete** | Force stop, then delete the evaluation (owner or administrator only). |
| **Unqueue** | Takes a queued evaluation out of the queue. |

Other people's private evaluations are listed as "a private evaluation", without details.

---

### Run queue and server restarts

![Run queue page: three run slots, the number of parallel runs and the pause switch](site/assets/img/run-queue.png)

**Menu: Evaluate → Run queue.** At most *n* evaluations run at the same time (default 3). The others wait in the
queue and start in order.

* **Administrators** set the number of parallel runs and can **pause** the queue (running evaluations continue;
  nothing new starts) in the queue settings at the top of the page. `MAX_CONCURRENT_RUNS` in `.env` is only the
  starting value.
* **Reorder** queued evaluations with the arrows (top, up, down, bottom).
* **Runs survive server restarts.** `main.py` runs as its own process. When the dashboard server restarts (an update,
  a crash, a reboot of the service), it finds the running evaluations again from their process ids and log files and
  follows them; the slot list marks them *followed again*. Their output since the restart is read from the log file.
* **Check status** (the magnifier button) asks the server to look at one run now: is the process alive, did it finish while nobody watched? A run
  whose process is gone is finished with the exit code it left (or marked failed).
* The server itself is kept running by a supervisor (`scripts/start-services.ps1`): it restarts the server after a
  crash and writes `runtime/logs/server.log`.

**Resume** continues a stopped or failed evaluation in the same evalkit job: finished datasets are kept. Changes to
the model profile are used, except changes to generation settings (see
Generation settings). **Run again** starts from scratch with the current profile and suite.

Job folders are named `<model>_<suite>_<YYYYMMDD-HHMMSS>` (e.g. `qwen3.5-4b_core_20261123-180739`), so they sort by
model. Folders from before 2026-12-21 (`<time>_<model>_<suite>`) can be renamed; see the developer guide,
*Renaming old job folders*.


## 8. Following a running evaluation

Open an evaluation (click it in the Evaluations list) and stay on the **Progress** tab. It updates live while `main.py` runs:

* **Steps** at the top: *Pending* (created at …), *In progress* (started at …, plus what the run is
  doing, e.g. "starting Python and evalkit…"), *Completed* (finished at …) or *Error* (stopped at …).
* **Time and counts:** *Datasets finished*, *Failed*, *Started* (clock time), *Elapsed*, and while
  the run is going *Remaining (estimate)* and *Estimated finish* (clock time). When the run is over
  the last two become *Finished* and *Average per dataset*, and *Elapsed* becomes *Duration*.
  A code dataset counts as finished only after its programs have run in the sandbox. If code
  execution is turned off, it counts once the run moves on, and stays *awaiting sandbox* (unscored).
  The estimate appears after about 15 seconds of work. It is the average time per document so far,
  times the documents still to do, so it is rough: datasets differ a lot in speed.
* **Overall progress:** datasets finished out of the total, and documents done out of all documents.
* **Now evaluating:** the dataset being processed, when it started and for how long, its request type
  and document count, and the **stage** it is in:

  | Stage | What happens |
  |---|---|
  | Load data | the dataset is read |
  | Build prompts | the prompts (contexts) are built for every document |
  | Model requests | the requests are sent to the model; a bar shows requests done / total and lm-eval's own ETA. On Resume it also says how many requests come from the cache. |
  | Scoring | the answers are scored and the results written |
  | Run code | code datasets only: the generated programs are run against the tests in the sandbox |

  Each finished stage shows how long it took; the line under the stages says what is happening now
  and for how long. Scores are not shown here: a dataset's score appears in **Results** when the
  dataset is finished.
* **Still to evaluate:** the datasets not started yet.
* **Datasets** table: every dataset with its status (*pending, running, done, failed,* or
  *awaiting sandbox* for code tasks waiting for execution; the running one also shows its stage),
  start time and duration (live for the running one). Hover a duration to see the time of each stage.
  Filter by all / running / done / failed / remaining.

The **Log** tab shows eval_project's output live, with a line filter.

Results of each dataset appear in **Results** as soon as that dataset is finished. You don't have
to wait for the whole run.

**If the dashboard server stops during a run:** the run goes on, because `main.py` does not depend on
the server. When the server starts again, it finds the run by its process and follows it again from where
it stopped reading the log. A run that ended while the server was down is settled from its log and job
folder: *Completed*, or *Error* with the finished datasets kept (**Resume** continues). See
[Run queue and server restarts](#run-queue-and-server-restarts).

---

## 9. Reading the results of one evaluation

The evaluation page has these tabs:

### Results

* **Chart and table** of the headline score per benchmark, with its **95% interval**. Benchmarks
  still running are marked: their numbers change until every subtask is finished.
* Expand a benchmark to see all metrics and every **subtask** (e.g. the 57 MMLU subjects).
* **CSV** / **JSON** export of all results.

How to read the interval: if two runs' intervals overlap a lot, the difference may be noise. Use
**Compare** for a proper test.

**Removing wrong results.** If some benchmarks of an evaluation are wrong (e.g. 0 % from broken
answer extraction), owners and administrators can tick them in the Results table (or use the bin
icon in the row) and press **Remove results of n selected**, with an optional reason. Their scores,
subtasks and samples are hidden (marked deleted, not erased), so they no longer count in the Leaderboard,
Compare, Model progress, the mean score and Compare with mine. A yellow box under the table lists
them with **Restore**, which shows them again exactly as they were (results removed before December 2026
were erased; for those, Restore reads them again from the evalkit job folder). The job folder is never
changed and re-imports skip removed benchmarks. Other evaluations are not affected.

### Samples

Every scored document: prompt, expected answer, the model's output, the extracted answer, and the
score per metric.

* Filter by **outcome** (correct, wrong, partial credit, not scored), by text in the prompt, answer
  or output, and by a **category field** and value (e.g. the MMLU-Pro category).
* **Full record** opens the complete line from evalkit's `samples.jsonl`, including text that the
  database shortens.

This is where you find *why* a model loses points: answer-extraction failures, truncated outputs,
wrong formats.


#### Where the answer is in the output

In **Samples**, the model's output is marked so you can see at a glance why a document scored as it did:

| Mark | Meaning |
|---|---|
| green | the reference (gold) answer appears here; for `#### 42` or `\boxed{42}` style golds the number is matched, so `$42`, `42.0` and `1,234` / `1234` count |
| blue | the answer evalkit extracted (the last occurrence) |
| both | the extracted answer is the reference answer |

The **Gold** field is marked the same way. For multiple choice (log-likelihood) the options are listed with the
gold option and the option the model scored most likely. A green mark without a blue one usually means the model knew
the answer but the extraction did not find it (format problem).

### Breakdown

**Score by category**: the score per value of a field the dataset provides (subject, difficulty, source, answer
letter, ...), with Wilson 95% intervals and the number of documents. Choose the field at the top; **Table** shows the
numbers.

* A field is offered when most documents (80%) have it, its values are short single-line labels (at most 60
  characters) and they repeat (at least 2 documents per value on average). Tasks without such a field (HumanEval,
  MBPP) show only the distribution. *no category fields* means none qualified.
* Use it to find weak areas: an MMLU-Pro score of 62% can hide 40% on law and 80% on biology. Wide intervals (few
  documents) mean the difference may be noise.

**Distribution by outcome**: prompt tokens, output tokens and latency of correct, wrong and not scored answers, with
the averages (**Avg output tok.**, **Avg latency**). Long wrong answers usually mean rambling or unfinished reasoning;
check them in Samples. Token counts need a local tokenizer (the model profile's tokenizer path).

### Performance

How long the run took and where the time went.

| Part | Meaning |
|---|---|
| Wall time (datasets) | the sum of the datasets' durations |
| Documents / minute | documents scored per minute over that time |
| Generated tokens | output tokens in total, and per second |
| Request errors · unfinished thinking | requests the server answered with an error (after retries), and thinking-mode answers cut off before the think end token (scored as wrong) |
| Time per dataset | a bar per dataset (the 30 slowest when there are more) |
| Table | per dataset: documents, duration, documents per minute, average prompt / output tokens, latency p50 / p95, errors and the scoring method |

* High latency p95 with low p50: a few very long answers; raise the timeout or lower `max_gen_toks`.
* Errors: the server was overloaded or timed out; lower the profile's concurrency or raise its timeout, then **Resume**.
* Many unfinished thinking answers: the answer budget is too small for the model; raise `max_gen_toks` (dataset's
  Generation settings) and run again.

### Analysis report

![Analysis report tab of an evaluation: domain table with levels and the report text](site/assets/img/evaluation-report.png)

**Tab: Analysis report** (users with *Analysis*, on a finished evaluation). A report on one evaluation: where the model
is weak and what to train next.

1. **Per benchmark**: the score against reference levels (*below minimum*, *minimum*, *usable*, *strong*) from
   `references/standards/llm-thresholds.json`, the random-guess baseline, the gap to *usable*, and whether the
   interval is too wide to decide.
2. **Per subject**: the weakest subjects inside each benchmark (e.g. MMLU-Pro law), at least 10 documents each.
3. **Run problems**: truncated answers (> 3%), missing answers (> 5%), request errors (> 1%): fix these before
   reading the scores.
4. **Per domain** (knowledge, reasoning, math, code, instruction following, long context, ...): the level and the
   **training suggestions**: the domains and subjects that need data most.
5. **Teacher LLM** (optional, switch *Teacher LLM*): the analysis LLM (Manage → Settings) reads up to *n* failed
   samples per weak benchmark and labels each with an error category (knowledge gap, reasoning error, calculation
   error, format / extraction, instruction not followed, truncated, ...) with the decisive part of the answer. The
   report then counts the categories and writes the summary.

Press **Generate report**; earlier reports stay in the history list. **Markdown**, **HTML** and **Print** export it.

> **Note:** No standard (NIST AI RMF, the EU AI Act, ISO/IEC 42001) sets numeric minimum scores for general LLM
> benchmarks; they require you to define and document your own. The levels used here are engineering reference
> levels collected from published model reports and leaderboards (93 sources, written up in
> `references/standards/README.md`). Adjust them to your use case.
### Log

The full output of the run, live while it runs.

### Configuration

The model profile and suite used (a snapshot from the moment the run started), the generated YAML
files, the exact command, options, the evalkit job id and job folder, the exit code and the number
of attempts (with Resume).

Also on the evaluation page:

* the **pencil** next to the name renames the evaluation;
* the **sync** button in the header (tooltip "Read the job folder again") re-imports the results
  from the job folder, e.g. after something was fixed by hand;
* notes given at creation are shown under the header.

---

## 10. Analysis across evaluations

**Menu: Analyze**

### Leaderboard

**Menu: Analyze → Leaderboard.** A ranking table of **your** models against each other: which
model is best right now, and on which benchmarks. For one model's change across training
checkpoints use **Model progress**; for published models (Qwen, Llama, ...) use
**Reference → Compare with mine**.

**Reading the table** (vertical: one row per benchmark, one column per model)

| Part | Meaning |
|---|---|
| Columns | your models, ordered by mean score (best first); the name links to Trends & regressions; when more models than fit, the names stay fixed and the table scrolls inside itself (**top N** keeps only the best) |
| Rows | one per benchmark (suite entry, e.g. `gsm8k`) with its metric, filter and direction |
| Summary rows (top) | **Mean** (average 0–100 score in this view), **Rank** (average rank, 1.00 = best everywhere), **Benchmarks** (how many it has) |
| Cells | the model's **headline score** on that benchmark; **–** = never run |
| Shading | per row, light → dark from lowest to highest (reversed for lower-is-better); the best cell is **bold** |
| Mean score per model | chart to the left of the table (above it on narrow screens; switch **chart**): one horizontal bar per model, labelled with its Mean |

Hover a cell for its 95% interval, rank, number of documents, subset (full / partial), date and
job. Click a cell to open that evaluation's Results; click a benchmark name for its subtasks.

**Options**

| Control | Effect |
|---|---|
| Suite | only that suite's benchmarks, in its order (empty = all benchmarks) |
| Models | only the chosen models (empty = all) |
| latest run / best run | for a model evaluated several times: its most recent (default) or highest result per benchmark |
| include unfinished / failed runs | also use running, failed and partly finished evaluations (marked *incomplete*); off by default |

**Comparing fairly**

* Each cell is taken independently, so a row can mix suites, partial runs or settings, and the Mean
  of a model with 3 benchmarks is not comparable with one with 20. For a fair ranking pick one
  **suite**, use full runs, and check the tooltips.
* Overlapping 95% intervals mean the lead may be noise; use **Compare** for a significance test.
* Reference (published) scores are never mixed in; private models appear only for their owner.

#### Layouts and options

| Control | Effect |
|---|---|
| Suite | only the benchmarks of that suite. Empty = every benchmark any model has |
| Models | only the chosen models. Empty = all |
| **latest run** / **best run** | a model evaluated several times: its most recent result per benchmark, or its highest |
| include unfinished / failed runs | also use running, failed and partly finished evaluations (marked *incomplete* in the tooltip) |
| **benchmarks as rows** / **models as rows** | benchmarks as rows suits many benchmarks (scroll down through them); models as rows suits many models: click a benchmark header to sort by it |
| filter benchmarks | only benchmarks whose name contains the text |
| all models / top N by mean | keep the N models with the best mean |
| **by domain** | group the benchmarks by domain (code, knowledge, math, ...): group rows, or header groups in *models as rows* |
| **compact** | smaller cells and no metric line, to fit more on the screen |
| **chart** | show or hide the *Mean score per model* chart (a horizontal bar per model) |

The header, the benchmark (or model) column and the summary (Mean, Rank, Benchmarks) stay in place while the table
scrolls in both directions. The layout, grouping and compact choice are remembered in the browser.


### Compare

**Menu: Analyze → Compare.** Puts 2 to 8 evaluations side by side and tells you, benchmark by
benchmark, whether each one is **really** better or worse than a **baseline**, or whether the
difference is noise. Use it to decide between specific runs (new checkpoint vs previous, two
generation settings, fine-tune vs base). For many checkpoints of one model use **Model progress**;
to rank many models use the **Leaderboard**.

**Choosing what to compare**

* Pick evaluations at the top, or select rows on the Evaluations page and press **Compare** (the
  evaluation page's **Compare…** starts with that run). The **first** is the **baseline**; every other
  run is compared with it.
* **benchmarks** / **subtasks of…**: per benchmark (default), or drill into one benchmark (or click
  its name) to compare its subtasks.
* **paired tests when possible** (on by default): see below.
* Only benchmarks both runs have get a verdict; missing ones show **–**.

**Reading the results**

| Part | Shows |
|---|---|
| Summary cards (one per run) | number of benchmarks **better** / **worse** / **same** vs the baseline, *(n Holm)* = how many stay significant after the multiple-comparison correction, and **mean Δ** (average difference in points over accuracy-like benchmarks) |
| Scores with 95% intervals | each benchmark's score per run with its interval; ◆ = baseline |
| Difference: run − baseline | forest plot: difference and 95% interval per benchmark; green = significantly better, red = significantly worse (p < 0.05), grey = no clear difference; an interval crossing 0 is not significant |
| Table | benchmarks × runs: score, verdict and p-value (*paired* when the paired test was used); hover the p-value for the test and, for right/wrong scores, how many documents both / only baseline / only the other run / neither got right |

Verdicts: **better**, **worse**, **no clear difference**, **not testable** (no standard error or
too few documents), **not after Holm** (significant alone, not after the correction).

**How "better" is decided**

* **Paired test** (preferred): when both runs scored the same documents, have per-sample records
  (`IMPORT_SAMPLES=true`, default) and the same headline metric. Right/wrong scores use the exact
  **McNemar** test on the documents where the runs disagree; other scores the mean paired difference.
  It cancels out question difficulty, so it detects much smaller real differences.
* **Unpaired test** otherwise: difference / √(se₁² + se₂²); without standard errors, *not testable*.
* **Holm correction**: with 20 benchmarks about one looks significant by chance; Holm tightens the
  threshold for the whole set. Trust changes that survive it.

Compare like with like: same benchmarks, same documents (full runs or the same seeded subset),
comparable settings. Switching **paired tests** off forces the unpaired test. For a regression, open
both evaluations' **Samples** tab and look at the documents that flipped.

### Model progress

**Menu: Analyze → Model progress** (`/analysis/progress?model=…&suite=…`). One model across all its
completed evaluations, typically one per training checkpoint.

* **Model** (with the number of evaluations; opens on the most recently evaluated model with more
  than one), **Suite** (default: the suite used most for this model, or *all suites*), **x-axis**:
  *order*, *training step* (only when every evaluation has a step) or *date*.
* **Checkpoints** button: edit label and step of every evaluation in one table.
* **Stat cards:** evaluations; benchmarks (and how many are *core*); latest mean of the core
  benchmarks with the change since the first; best evaluation.
* **Scores over checkpoints:** a line per benchmark (default: core benchmarks, up to 8) and a
  dashed line for the mean of the core benchmarks.
* **What changed:** two evaluations A → B (default: previous and latest substantial evaluation), a
  bar per benchmark: green = significantly better, red = significantly worse, grey = within noise.
* **Findings** (see below), **All scores** (benchmarks × evaluations, each row shaded from worst to
  best, ▲/▼ = change since the previous evaluation, click a column header to open that evaluation),
  **AI analysis**, and **All models: training overview** at the bottom.

**Core benchmarks** are proportion metrics (accuracy, exact match, … shown ×100) that at least half
of the evaluations have; the mean uses only them. An evaluation with fewer than half of the core
benchmarks is **partial**: it is drawn but left out of the comparisons. A change is **significant**
when `|difference| > 1.96 × √(se₁² + se₂²)` (without standard errors: 2 points or more).

**Findings** (rule-based, no LLM):

| Finding | Appears when |
|---|---|
| Only one evaluation | A single substantial evaluation so far. |
| Overall change | Mean over the benchmarks the first and latest share; good above +0.5, warning below −0.5. |
| Partial runs | Some evaluations cover less than half of the core benchmarks. |
| Improved / Regressed | Significant changes from the previous to the latest evaluation. |
| An earlier checkpoint is better | An earlier evaluation is significantly better than the latest on some benchmarks. |
| Plateau | The core mean stayed within 1 point over the last 3 evaluations. |
| Missing benchmarks | Benchmarks measured earlier are missing in the latest evaluation. |
| Weakest benchmarks | The 3 lowest (and 2 highest) scores of the latest evaluation (needs ≥ 4 benchmarks). |
| Behind / ahead of published models | Latest substantial evaluation vs up to 6 published models of similar size: ≥ 3 points below / above their median. |

### Benchmark view

**Menu: Analyze → Benchmark view** (`/analysis/benchmark?entry=…`). One benchmark across all models
and all their evaluations: x-axis *date* or *order*; stat cards (models, evaluations, leader,
metric); a line per model (8 best by default, colour fixed per model); a models table (evaluations,
first, best, latest, change; click a model for its Model progress); findings (leader, spread,
improving / declining by ≥ 1 point, typical 95% interval, saturation when the leader scores ≥ 90);
AI analysis.

### Training overview

Every model with completed evaluations, summarised over its **main suite** (the one used most):
sparkline, first / latest mean of the core benchmarks, change, best, and a **state**: *1 checkpoint*,
*regression* (some benchmarks dropped significantly at the latest checkpoint), *plateau* (< 1 point
over the last 3), *improving* (> +0.5), *declining* (< −0.5), *flat*, checked in that order. Shown on
Model progress (all models) and on the Overview page (first 8).

### Checkpoint alerts

When an evaluation **started from the dashboard** completes, it is compared with the previous
checkpoint of the same model on the same suite. If benchmarks changed significantly, everyone who
can see the evaluation gets a notification at the bottom right: a **warning** that stays until closed
when something regressed, otherwise a **success** message for 8 seconds. It lists up to 4 worse / 4
better benchmarks and links to Model progress. No alert for imported jobs, first evaluations or
when nothing changed significantly.

### AI analysis

On Model progress and Benchmark view, **Analyze with AI** sends a factual report (evaluations in
training order, scores with 95% intervals, findings, comparison with published models) to the
*analysis LLM* configured by an administrator. After a minute or two it shows a Markdown review with
the sections Summary, Progress, Strengths, Weaknesses & regressions, Likely causes (hypotheses),
Recommended next steps and Caveats, in the current UI language.

* Analyses are stored; the selector lists the last 10 for this model and suite (or benchmark).
* **Report** downloads the factual Markdown report the LLM receives.
* An analysis is shown only to users who can see all evaluations it was based on.
* Disabled button = no analysis LLM configured (Manage → Settings).
* Check numbers before acting. With the Anthropic provider the report is sent to Anthropic's API.

### Trends & regressions

Pick a **model** (a name, or a pattern such as `qwen3*`) and optionally a suite.

* A line chart of each benchmark's score over time, one point per run.
* **Drops between consecutive runs** lists significant decreases. This is the regression alert for
  nightly or repeated evaluations.

### Reference section (published scores of other models)

The sidebar's **Reference** group holds published scores of about 720 models (Open LLM Leaderboard v1 / v2,
model cards of Gemma, Llama 4, gpt-oss, DeepSeek and Qwen3, eval_project's report tables, uploads). It is
separate from your own work: reference models are not in Configure → Models and their scores are not in
Evaluate → Evaluations or Analyze.

**2026 frontier models.** Claude Fable 5.2 and Opus 5.5, GPT-6 Astra, Gemini 4 Argon and Hydrogen (released
September–November 2026) come from five tables transcribed from the vendors' official launch pages on
2026-12-01 (262 scores; 45 sources and 10,652 scores in total). Highest published: HLE with tools — Claude
Fable 5.2 74.2; Terminal-Bench 4.0 — Claude Opus 5.5 66.4; DeepSWE v1.1 — Gemini 4 Argon 77.9; GPQA
Diamond — GPT-6 Astra 96.0. These cards no longer report MMLU-Pro, AIME, LiveCodeBench or SWE-bench
Verified; their benchmarks are not mapped to evalkit, so they do not appear in Compare with mine. Vendors
report different numbers for the same rival model; every value keeps its source.

**Adding published tables without a restart:** put the YAML into `references/`, then
`npm --prefix server run refs:import` (add `-- --uri mongodb://127.0.0.1:27018/eval_dashboard` for the
Docker database). Only published-score tables are updated.

* **Reference models** - the catalogue (family, version, size, base / instruct, sources); click a model for
  all its published scores with settings and source links.
* **Published scores** - one source as a heat-shaded table; select rows to compare.
* **Compare with mine** - pick **one** completed evaluation; the left list has **your benchmarks**
  (its suite entries), each ranked against **every** published model that has it, pooled across
  sources (blue tags; a model published twice counts once, its own report first). Your score is
  computed the way those sources compute it; a source whose formula gives you a different score
  (e.g. MMLU in Leaderboard v1) gets a row of its own, so every ranking holds exactly the score shown
  for you and the rank is your place in the list sorted by score. Rankings with fewer than 10
  published models are flagged. **Average** (first row) ranks the models that have **all** of your
  benchmarks in view; models with only some of them are left out of it (the chart says how many) and
  stay ranked in the benchmark rows. Filters: source (default **All sources**; any single source can
  be picked), size, base / instruct, families. Benchmarks no source covers are listed greyed.
* **Sources** - where the numbers come from and how each benchmark maps to your results; administrators
  import / refresh leaderboards (Open LLM v1 / v2, EvalPlus) and upload tables (YAML, JSON or CSV).

Settings matter: run the suites `open_llm_leaderboard_v2` / `open_llm_leaderboard_v1` for like-for-like
leaderboard numbers.

#### What published data is included

40 sources, 10,390 published scores (November 2026 snapshot; Reference → Sources shows the
current list). *Compared* = benchmarks mapped to your evalkit results (only these take part in
Compare with mine).

| Source | Kind | Models | Scores | Compared benchmarks |
|---|---|---|---|---|
| EvalPlus leaderboard (HumanEval+ / MBPP+) | leaderboard | 125 | 428 | 4 / 4 |
| Open LLM Leaderboard v1 (Hugging Face, archived) | leaderboard | 334 | 1981 | 6 / 6 |
| Open LLM Leaderboard v2 (Hugging Face) | leaderboard | 448 | 2688 | 6 / 6 |
| DeepSeek-R1 model card | paper / model card | 14 | 153 | 0 / 24 |
| DeepSeek-V3 report - base models | paper / model card | 4 | 124 | 2 / 31 |
| DeepSeek-V3 report - chat models | paper / model card | 7 | 145 | 0 / 21 |
| DeepSeek-V3.1 model card | paper / model card | 4 | 51 | 0 / 16 |
| DeepSeek-V3.2-Exp model card | paper / model card | 2 | 26 | 0 / 13 |
| DeepSeek-V4 model card - base models | paper / model card | 3 | 72 | 1 / 24 |
| DeepSeek-V4 model card - instruct models and frontier comparison | paper / model card | 11 | 204 | 0 / 21 |
| Gemma 2 model card - pre-trained models | paper / model card | 3 | 51 | 5 / 17 |
| Gemma 3 model card - pre-trained models | paper / model card | 4 | 96 | 6 / 26 |
| Gemma 3n model card | paper / model card | 4 | 58 | 6 / 29 |
| Gemma 4 model card - benchmark results | paper / model card | 6 | 70 | 0 / 13 |
| Llama 3.1 model card - instruction tuned models | paper / model card | 5 | 100 | 3 / 24 |
| Llama 3.1 model card - pre-trained models | paper / model card | 5 | 58 | 5 / 12 |
| Llama 3.2 model card - instruction tuned models | paper / model card | 3 | 66 | 1 / 22 |
| Llama 3.2 model card - pre-trained models | paper / model card | 3 | 18 | 2 / 6 |
| Llama 3.3 model card - instruction tuned models | paper / model card | 4 | 36 | 2 / 9 |
| Llama 4 model card - instruction tuned models | paper / model card | 4 | 16 | 0 / 4 |
| Llama 4 model card - pre-trained models | paper / model card | 4 | 20 | 2 / 5 |
| Ministral model card - base models | paper / model card | 6 | 60 | 0 / 10 |
| Ministral model card - instruct models | paper / model card | 7 | 35 | 0 / 5 |
| Mistral-Small-24B-Base-2501 model card | paper / model card | 1 | 15 | 2 / 15 |
| Mistral-Small-24B-Instruct-2501 model card - publicly accessible benchmarks | paper / model card | 5 | 35 | 0 / 7 |
| OLMo 2 model card - base models | paper / model card | 16 | 160 | 0 / 10 |
| Phi-3.5-mini-instruct model card - benchmarks | paper / model card | 8 | 213 | 4 / 30 |
| Qwen2.5 Technical Report - base models | eval_project table | 4 | 68 | 14 / 17 |
| Qwen2.5 Technical Report - base models (all sizes) | paper / model card | 23 | 491 | 14 / 22 |
| Qwen2.5 Technical Report - instruct models | eval_project table | 4 | 44 | 7 / 11 |
| Qwen2.5 Technical Report - instruct models (all sizes) | paper / model card | 23 | 281 | 7 / 13 |
| Qwen2.5-Coder Technical Report - base models | paper / model card | 16 | 852 | 7 / 57 |
| Qwen2.5-Coder Technical Report - instruct models | paper / model card | 26 | 580 | 4 / 32 |
| Qwen3 Technical Report - pre-trained base models | eval_project table | 12 | 180 | 10 / 15 |
| Qwen3-2507 model cards (with the original Qwen3 thinking / non-thinking models) | paper / model card | 24 | 581 | 0 / 31 |
| Qwen3.5-4B model card - language benchmarks | eval_project table | 2 | 36 | 10 / 18 |
| SmolLM2 model cards - base models | paper / model card | 9 | 81 | 0 / 10 |
| SmolLM2 model cards - instruction models | paper / model card | 9 | 66 | 0 / 9 |
| gpt-oss-120b & gpt-oss-20b model card (OpenAI) | paper / model card | 6 | 102 | 1 / 17 |
| phi-4 model card - model quality | paper / model card | 7 | 49 | 0 / 7 |

Families: Qwen (1.5 – 3.5, 2.5-Coder), Llama (2 – 4), Gemma (1 – 4, 3n), Mistral / Mixtral / Ministral /
Mistral Small, Phi (2 – 4), DeepSeek (V2 – V4, R1, Coder), OLMo 2, SmolLM2, gpt-oss, StarCoder 2,
CodeLlama, Yi, Falcon, InternLM and the other Open LLM Leaderboard makers, plus closed API models
where cards compare with them. Leaderboards are downloaded; reports and cards are parsed by
`scripts/build-reference-tables.py` and `scripts/reference-sources/*.py` (numbers read from the
published tables). Not included: image/PDF-only results, Elo/ratings, quantized variants.

#### Compare with mine in detail

**When to use it**: "how good is my model compared with what has been published?" (Leaderboard =
your models against each other; Compare = 2-8 of your evaluations with significance tests; Model
progress = one model across checkpoints; Compare with mine = one evaluation against all published
models.)

**Step by step**

1. Open **Reference → Compare with mine**, or **vs published models** on a completed evaluation.
2. Pick your evaluation. Suites that match a report (`qwen3_base_report`, `open_llm_leaderboard_v2`)
   give the most benchmarks to compare.
3. Check the source (default chosen for you; the list shows *n benchmarks · m models* per source).
4. Optionally narrow the field: **similar size** (half to twice your model's size, guessed from its
   name) and **base** / **instruct**. Ranks are recomputed.
5. Read the **Average** row, then click through the benchmarks; *Yours − model* gives the gap in points.

**How your score is matched**: each source has a mapping per benchmark (Reference → Sources, expand
a source): one or more parts (a suite entry or task pattern with metric and filter), subtasks
averaged like the source (plain or weighted mean), several parts averaged, shown ×100 with the 95%
interval. A benchmark appears only if all its parts are in your evaluation; benchmarks without a
mapping never appear. The setting under a benchmark (e.g. *5-shot*) is the **published** one; your
run is comparable only if your suite used it.

**Example**: `qwen3-4b-base` with `qwen3_base_report` against the Qwen3 Technical Report (8
benchmarks, 12 base models): Average 67.7, rank 7 / 13, level with Qwen3-4B-Base (67.7); MMLU 73.0
rank 8 / 13; GSM8K 87.7 rank 7 / 13.

**Common questions**

| Question | Answer |
|---|---|
| "None of the benchmarks ... has published scores" | no source maps its benchmarks; run a report / leaderboard suite or ask an admin for a mapping |
| A benchmark I ran is missing | no mapping, a part is missing, you removed its results, or the filter left no model |
| No Average row | no published model has all of the benchmarks in view; pick one source or widen the filter |
| My number differs from the Results tab | the source's formula (metric, filter, plain vs weighted mean, several tasks) |
| Is rank 7 really worse than rank 6? | not if the gap is smaller than your 95% interval (hover your bar) |
| Ties | ranked in your favour (only strictly higher scores are ahead) |
| Several of my evaluations? | one at a time here; use Compare for your runs against each other |

Published numbers are not always reproducible (prompts, few-shot examples, answer extraction): trust
the Average and many benchmarks more than one row.

---

#### Filtering the published models

Next to the source list, **Compare with mine** narrows the published field:

| Filter | Keeps |
|---|---|
| search | models whose name contains the text |
| organizations | models of the chosen makers (Qwen, Meta, Google, ...) |
| dense / MoE | dense models or mixture-of-experts models |
| released | models released in the chosen years |
| context ≥ | models with at least this context length |
| similar size, base / instruct | as above |
| shown | how many published models the ranking lists |

**Reset** clears them. Ranks are recomputed for the filtered field. Clicking a model in the ranking table or the chart
opens its drawer in place; **Highlight in this comparison** marks it in the charts. The page remembers the last
evaluation you compared.

#### Keeping published scores up to date

**Reference → Sources → Automatic updates** (administrators change it; everyone sees the log).

| Setting | Effect |
|---|---|
| Import again every *n* hours | the chosen sources are imported again on a schedule |
| Sources | Model-card tables (`references/*.yaml`), eval_project tables, EvalPlus, Open LLM Leaderboard v2 / v1 (online) |
| Watch the references/ folder | a table added to or changed in `eval_dashboard/references/` is imported within seconds |
| **Update now** | import the chosen sources once, now |

The log lists every update: when, what started it (*schedule*, *manual*, *folder*), the sources (red = failed, hover
for the error), the **new models** and the number of scores added, changed or removed; expand a row for the details
per source. New models are announced on open pages.

Online sources need network access. Without it, an update keeps the copy downloaded before and logs an error; tables
in `references/` always work offline. A source in the Trash is not imported again until it is restored.

**Example 1: a new model is released.** Its model card has a table with MMLU-Pro, GPQA and LiveCodeBench. Create
`eval_dashboard/references/acme_nova.yaml`:

```yaml
id: acme_nova
title: Acme Nova model card
url: https://huggingface.co/acme/nova-8b
model_kind: instruct
benchmarks:
  MMLU-Pro:
    setting: 5-shot CoT
    evalkit:
    - entry: mmlu_pro
      metric: exact_match
      filter: custom-extract
  GPQA Diamond:
    setting: 0-shot CoT
  LiveCodeBench:
    setting: v6, pass@1
models:
  nova-8b:
    MMLU-Pro: 71.2
    GPQA Diamond: 52.0
    LiveCodeBench: 38.5
model_info:
  nova-8b:
    size_b: 8.0
    kind: instruct
    hf_id: acme/nova-8b
    released: 2026-12
```

Within a few seconds the log shows *folder · cards · 1 new model: nova-8b*, and the model appears in Reference
models, Published scores and Compare with mine. `evalkit` under a benchmark tells Compare with mine which of your
results to compare (here your `mmlu_pro` entry); benchmarks without it are *published only*.
`scripts/build-reference-tables.py` writes such files from official model cards automatically.

**Example 2: a CSV from a spreadsheet.** Sources → **Upload a table** with a file such as

```csv
model,benchmark,value,size_b,kind,setting
nova-8b,MMLU-Pro,71.2,8,instruct,5-shot CoT
nova-8b,GPQA Diamond,52.0,8,instruct,0-shot CoT
```

**Example 3: from a script** (a nightly job on another machine):

```sh
curl -b "evd_session=<admin session>" -H "Content-Type: application/json" \
  -d '{"filename":"acme_nova.yaml","text":"<the YAML above as a string>"}' \
  http://dashboard:4000/api/references/upload
curl -b "evd_session=<admin session>" -X POST http://dashboard:4000/api/references/updates/run
```

**Example 4: an offline machine.** Online leaderboards cannot be downloaded there. Run the import on a connected
machine, copy `runtime/references/` (the downloaded copies) and the `references/` folder to the offline one, then
press **Update now** there with only *Model-card tables* ticked (or keep the folder watch on).

**Example 5: daily refresh.** Tick *Import again every 24 hours* with Model-card tables, eval_project tables and
EvalPlus. Each morning the log shows what changed; nothing else is needed.


## 11. Importing existing evalkit jobs

**Menu: Evaluate → Import jobs**

Jobs run from the command line (`python main.py run ...`) are not automatically in the dashboard.
This page lists the job folders found in eval_project's `outputs/jobs` (configurable), with their
status and whether they were already imported.

* Select jobs and click **Import**. They become evaluations (marked *imported*) with all results
  and samples, and work with every analysis page.
* **Rescan** refreshes the list.

> **Import finished jobs only, if possible.** On Windows, evalkit can crash if another program
> reads its `job.json` at the exact moment evalkit rewrites it. Importing a running job reads that
> file once. An imported running job is not updated afterwards unless you switch **follow** on in
> its page. Follow reads `job.json` every 20 seconds, and only when the file has not changed for a
> few seconds.

---

## Deleting and the Trash

![Trash page with one deleted test suite and the Restore and Delete permanently buttons](site/assets/img/trash.png)

Deleting anything (an evaluation, a model profile, a test suite, a dataset added with Load JSON, an account, a
published-score source) first checks what depends on it, then moves it to the **Trash** (**Menu: Manage → Trash**).
Nothing is removed at once.

**The dependency check.** Opening a delete confirmation lists:

* in red, what **blocks** the delete; **Delete** is disabled until it is resolved:

| Item | Blocked by |
|---|---|
| model profile, test suite | an evaluation that uses it and is running or queued |
| dataset | a test suite that contains it (remove it from the suite first); catalog entries cannot be deleted |
| evaluation | running (use **Force stop and delete**) |
| account | your own account; the last administrator |

* below, what the delete **affects** but does not block: the finished evaluations of a model or suite (their results
  stay, but Run again, Resume and Copy need the item back), the results and samples of an evaluation (hidden with it),
  the owned items of an account (transferred to you), the scores of a source.

**In the Trash.** A deleted item is hidden everywhere: lists, pickers, the leaderboard, comparisons, counts. It
keeps its name, so a new item with the same name is refused until the deleted one is restored or deleted for good.
The Trash lists the type, name, when and by whom.

| Action | Who | Effect |
|---|---|---|
| **Restore** | the owner, the person who deleted it, an administrator (accounts, datasets, sources: administrators) | back as it was, with its results |
| **Delete permanently** | administrators | removed for good, with its stored results and samples |

* evalkit job folders are never removed. A permanently deleted evaluation can be read in again with **Import jobs**.
* A deleted account cannot sign in. Restored, it signs in again (an external account only if that person has not
  signed in again since: that created a new account).


## 12. System page

**Menu: System**

* **Versions and paths:** Node.js, MongoDB, the eval_project folder, the Python interpreter (with
  the lm_eval version), where job outputs and generated YAML go, which folders Import scans, and
  how many runs may run at the same time. A red **problem** tag means that part is not found or
  not working.
* **Runtime folder:** the state of each folder the dashboard writes to, free disk space and
  warnings. **Run warmup** (administrators) creates missing folders and checks them again.
* **Analysis LLM** (administrators only): the model behind AI analysis.

Settings are changed in `eval_dashboard/.env` (ask your administrator). The server must be
restarted afterwards.

### Setting up the analysis LLM (administrators)

1. **Provider:** *Anthropic (Claude)* or *OpenAI-compatible server* (any `/v1/chat/completions`
   server, e.g. your vLLM). **Fill from a model profile** copies a vLLM profile's first base URL,
   served model name and API-key variable.
2. **Key in .env:** the key is never stored in the dashboard. Add e.g. `ANTHROPIC_API_KEY=sk-ant-…`
   to `eval_dashboard/.env`, restart the server, and enter only the variable **name** in *API key
   environment variable*. The field shows *set on the server* / *not set on the server*. A local
   vLLM server usually needs no key.
3. Fill in the fields, switch **Enabled** on, **Save**.
4. **Test connection** sends a one-line prompt with the form's values and shows reply, model and time.

| Field | Default | Notes |
|---|---|---|
| Enabled | off | Ready when enabled (and, for OpenAI-compatible, a base URL is set). |
| Provider | Anthropic | `anthropic` or `openai`. |
| Model | `claude-opus-5-5` | Claude model id, or the served model name. |
| Base URL | empty | Anthropic: optional gateway. OpenAI-compatible: required, ending in `/v1`. |
| API key environment variable | `ANTHROPIC_API_KEY` | Name only. |
| Effort | `high` | Anthropic only: low, medium, high, xhigh, max. |
| Temperature | 0.2 | OpenAI-compatible only, 0–2. |
| Max tokens | 16000 | 256–64000; raise it if an analysis ends "truncated". |
| Timeout (s) | 300 | 10–1800. |

---

## Glossary of the interface

| Term | Meaning |
|---|---|
| attempt | one start of an evaluation; Resume adds one (Configuration tab) |
| benchmark / entry | one item of a test suite, e.g. `mmlu`; its headline score is what tables show |
| leaf task / subtask | the smallest unit evalkit runs, e.g. `mmlu_astronomy`; a group's score is computed from them |
| headline score | the benchmark's main metric (accuracy-like metrics in %, perplexity raw) |
| metric · filter | e.g. `exact_match · flexible-extract`: how the answer is scored and how it was extracted from the output |
| 95% interval (CI) | the range the true score lies in with 95% confidence; overlapping intervals mean the difference may be noise |
| n | number of documents scored |
| subset / partial | the run used a limit (e.g. 50 documents per task): numbers are less precise and not comparable with full runs |
| incomplete | some leaf tasks of the benchmark have not finished (yet) |
| request types LL / GEN / PPL / EXEC | log-likelihood (multiple choice), generation, perplexity, generated code that is executed |
| few-shot | solved examples put before the question |
| limit | documents per leaf task: a count or a fraction |
| gen_kwargs | generation settings; see Generation settings |
| checkpoint | a training stage of a model (tag on an evaluation) used by Model progress |
| run slot | a place for one running evaluation; see Run queue |
| pending · queued | waiting for a free run slot |
| followed again | a run the server found again after a restart |
| Resume / Run again / Copy | continue in the same job / start the same evaluation from scratch / a new evaluation with the same settings |
| job / job id | evalkit's output folder of a run, `<model>_<suite>_<time>` |
| public / private | who sees a model's evaluations |
| reference / published | scores reported by others (model cards, leaderboards), shown only in the Reference section |
| mapped / published only | a published benchmark that can / cannot be computed from your results |
| level (minimum, usable, strong) | reference levels of the Analysis report |
| Trash | deleted items, restorable; see Deleting and the Trash |
| waiting for approval | an account an administrator has not approved yet; see Registration approval |

### More questions

**Why did the dashboard server stop so often, and is it fixed?**
Until December 2026 several things added up:

* Every run (`main.py`) was a child process of the server, with its output piped into it. When the server ended, Windows
  ended its runs too, and the server could not pick them up again.
* The server was often started from a terminal or tool session; closing that session, or restarting the server after a
  code change, ended it.
* An unexpected error in one request (an unhandled promise rejection) ended the whole process, and nothing started it again.
* The server log was overwritten at every start, so the reason was lost.
* MongoDB itself had stopped (on 1 and 15 December), and nothing restarted it.

All of this is fixed. Runs are started detached and keep going without the server; a restarted server follows them again
(see *Run queue and server restarts*). `scripts/start-services.ps1` starts MongoDB and the server outside any terminal,
under a supervisor that restarts the server after a crash. An error in one request is logged and the server goes on.
Everything goes to `runtime/logs/server.log`, kept across restarts, with the reason whenever the server stops. After a
reboot, run `start-services.ps1` again.

**What does `dtype` in a model profile mean?**
The number format the weights are loaded in: `auto` (what the checkpoint says), `bfloat16`, `float16` or `float32`. It matters only for the **hf** backend (the model is loaded in Python); `bfloat16` halves the memory of `float32` with practically the same scores on current GPUs, `float16` can overflow on some models. For **vLLM** the server decides (`vllm serve --dtype`); the profile's dtype is not sent.

**How do `max_length` and `max_gen_toks` relate?**
`max_length` is the context window for **prompt + answer** (tokens); for vLLM at most the server's `max_model_len`. `max_gen_toks` is the **answer** budget (the profile's value is used only when the task and the suite set none). They must fit together: longest prompt + max_gen_toks ≤ max_length. lm-eval keeps only the last `max_length − max_gen_toks` prompt tokens; before sending anything evalkit checks every request, and when an answer budget does not fit next to its prompt it runs the task with the budget that fits and records the change with the results. A prompt longer than max_length stops the task with a message to raise max_length. See Generation settings.

**Do I need a `load.json` (Load JSON file) for every eval_project run?**
No. Runs use the test suites and eval_project's task YAMLs; the catalog is exported from eval_project automatically (**Sync from project**). A JSON file loaded with **Load JSON** only *adds* names the export does not know yet or *enriches* entries (a description, size, licence). See Loading your own datasets.

**What does *q35* / *Qwen3.5 card* mean on a dataset?**
The `evalkit_q35_*` tasks eval_project added to reproduce the Qwen3.5 model card: chat prompts in thinking mode with the card's settings (e.g. `evalkit_q35_ifbench`, `evalkit_q35_livecodebench_v6`). Run them with a thinking profile; see The dataset drawer.

**What does **Inspect** do on a dataset?**
It builds the dataset offline in eval_project, the way a run does (no model involved, a few seconds), and lists its exact leaf tasks with request type, splits and number of documents, the metrics, an example document, and which subtasks fail to build here. It also updates the Documents and Request types columns.

**Can I get a deleted item back?**
Yes, from the Trash, until an administrator deletes it permanently.


## 13. Troubleshooting

| Symptom | What to do |
|---|---|
| Evaluation goes to **Error** at once | Read the error on the evaluation page and the **Log** tab. Common causes: the model server is not reachable (use **Check** on the model), or a dataset has no local data (exclude it). |
| "connection refused" / timeouts in the log | The vLLM server is down or overloaded. Lower **Concurrent requests / replica**, raise **Timeout**, then **Resume**. |
| A suite with LL datasets fails on a `chat` model | Chat endpoints only support generation. Use a `completions` profile, or exclude the LL datasets. |
| Scores look far too low | Open **Samples** and filter by *wrong*. Look for extraction failures or cut-off outputs (also see **Performance → unfinished thinking**). Compare with **Published scores**. |
| Stays **Pending** after Start | It is queued behind another run. **Run slots** shows which run holds the slot; if that run is stuck, its owner or an administrator can **Force stop** it. |
| The live progress stopped moving | Check that the top bar shows **live**, then reload the page. The run itself continues on the server. |
| Python / lm_eval "problem" on the System page | The server cannot find the Python that runs eval_project. The administrator sets `PYTHON` in `.env`. |
| A dataset is missing from the catalog | Switch the Datasets page to **Candidates** first. Otherwise **Datasets → Sync from project**. If eval_project still does not know it, add it with a dataset JSON file. |
| **Analyze with AI** is disabled | No analysis LLM is ready: an administrator enables it on the Settings page (sidebar → Manage) (OpenAI-compatible: also a base URL). |
| AI analysis: "authentication failed" | The variable named on the Settings page is missing or wrong in `.env`; fix it, restart, **Test connection**. |
| AI analysis: "not reachable" / timeout | The OpenAI-compatible server is down or the base URL is wrong (must end in `/v1`); or raise **Timeout**. |
| AI analysis ends "truncated" | Raise **Max tokens**. |
| **Model progress shows only one point** | Only one completed evaluation of this model on the selected suite: choose *all suites*, check that the runs use the same model profile name and are completed. |
| Model progress in the wrong order | Without a step on every evaluation the order is by date; add steps with **Checkpoints**. |
| An evaluation is missing from the comparisons | It is a partial run (fewer than half of the core benchmarks). |
| No checkpoint alert appeared | Only for runs started from the dashboard, only for significant changes, only in an open browser window. |
| Some texts stay English in Japanese | Error messages, names and logs are not translated; anything else is a translation gap. |

---

## 14. Recipe: track a model through training

1. **Fix the suite.** Use one test suite, with the same document settings, for every checkpoint.
2. **One profile per checkpoint** (duplicate the profile, change served model name or URL). Model
   progress groups evaluations by **model name**, so keep one name per training run if your server
   always serves the newest checkpoint under the same name.
3. **Label each run** in New evaluation: *Checkpoint / training stage* (`step 20k`) and *Training
   step* (`20000`); or later with **Checkpoints** on Model progress.
4. **Watch for the checkpoint alert** when a run completes.
5. **Read Model progress:** x-axis *training step*, the dashed core mean, **What changed** for the
   last step, the **Findings**.
6. **Act:** regression → Samples of both evaluations, confirm with Compare; earlier checkpoint
   better → keep it or mix its data back in; plateau → learning rate, new data or stop; behind
   published models → targeted data.
7. **Analyze with AI** for a written review; download the **Report** to share the facts.


---

## Settings, training report, paging, model overviews

**Settings (administrators, sidebar → Manage)** - the analysis LLM that drafts training reports and AI analyses. Default:
the open model `Qwen/Qwen3-32B` served by vLLM at `http://192.168.170.108:8000/v1`
(`vllm serve Qwen/Qwen3-32B --max-model-len 32768`). Enter another vLLM base URL any time and press
**Detect** (asks `GET /v1/models`) to pick a served model; **Test connection**, **Save**. Fields: Enabled
(on), Provider (vLLM / OpenAI-compatible or Anthropic), Model, Base URL, API key environment variable
(`VLLM_API_KEY`, name only), No thinking phase (on: `chat_template_kwargs.enable_thinking=false`),
Temperature 0.3, Max tokens 4096 (must fit `--max-model-len`), Timeout 600 s. `.env` defaults:
`ANALYSIS_LLM_URL`, `ANALYSIS_LLM_MODEL`, `ANALYSIS_LLM_KEY_ENV`.

**Training report** (Model progress → Training report → Generate report) - a document on the model's
training process and per-stage performance: LLM narrative (Executive summary, Training process,
Performance evaluation, Strengths, Weaknesses and regressions, Recommendations) plus the measured data
(overview, stages in training order with core mean and change, benchmark × stage scores with 95%
intervals, significant changes between consecutive stages, findings, published comparison). Without a
reachable LLM the measured part is produced anyway. Stored; download as Markdown / HTML or Print / PDF.

**Tables and paging** - long tables are paged; the page size is computed from the screen (measured row
height and free space) so the page does not scroll, and adapts on resize. The size changer fixes a size.

**Reference model overview** - the model drawer shows, where compiled, organization, release, license,
paper, architecture (from config.json and the report), training, datasets (each fact with its source and
quote), and every published score with the model's rank among all models of that source.
**Similar models** (closest size, same family / kind first) show shared benchmarks, mean Δ (them −
this) and how often they score higher; click to open. **Expand a benchmark row** for your evaluations
scored on it (score, 95% interval, the rank they would take) and the source's full ranking with this
model highlighted.

![Similar models](site/assets/img/reference-similar-models.png)

![Expanded benchmark row](site/assets/img/reference-benchmark-field.png)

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

## Lecture: Building an LLM evaluation system

A ~43-minute talk (41 slides) in `docs/lecture/` (served at `/lecture/`):

* `llm-evaluation-lecture.pptx` - the deck, speaker notes on every slide.
* `lecture-script.html` / `.md` - per slide: what to say, timing, transition.
* `technical-notes.html` / `.md` - per slide: technical detail, challenges met in eval_project /
  eval_dashboard and their solutions; appendices (formulas, glossary, issue index).

| Part | Slides | Content |
|---|---|---|
| 1 · Overview of model evaluation | 2–7 | why it matters; challenges and solutions; concepts and methods |
| 2 · Metrics and benchmarks | 8–17 | every metric with a worked example; statistics; benchmarks grouped by metric |
| 3 · eval_project and eval_dashboard | 18–26 | architecture and components; comparison with other frameworks; how to use |
| 4 · Trends and state of the art | 27–40 | evolution of evaluation; latest models by benchmark (tables + charts); latest benchmarks and which our system can run |
| Summary | 41 | takeaways, Q&A |

Rebuild: `node docs/lecture/build/build-deck.js`, then
`python scripts/office-equations/inject_equations.py docs/lecture/llm-evaluation-lecture.pptx docs/lecture/build/equations.json`
(formulas as Office equations), `python docs/lecture/build/build-script.py`,
`python docs/lecture/build/build-notes.py` (content in `docs/lecture/build/slides.json`).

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
| `deletedAt`, `deletedBy`, `deletedNote` on evaluations, models, suites, datasets, users and results (soft delete, Trash) | no field = not deleted | nothing to do |
| `approval`, `approvalBy`, `approvalAt`, `approvalNote` on users (registration approval) | no field = approved | existing accounts keep signing in |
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
   update to run where MongoDB is; see [Renaming old job folders](DEVELOPER_GUIDE.md#renaming-old-job-folders) in the developer guide).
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
