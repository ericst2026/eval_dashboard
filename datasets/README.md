# Dataset JSON files

Every `*.json` file in this folder is loaded into the dashboard's dataset catalog at server
start, and again whenever a file here is added or changed (no restart needed). Files uploaded on
the **Datasets** page ("Load JSON") are saved here too.

The main catalog does not live here: it is exported from eval_project by
`server/python/export_catalog.py` (Datasets page → "Sync from project") into
`runtime/catalog/datasets.json`. Use this folder to **add** names the exporter does not know yet,
or to **enrich** catalog entries (e.g. a description).

## Format

```json
{
  "datasets": [
    { "name": "gsm8k", "description": "Grade-school math, 8-shot CoT in the paper" },
    { "name": "my_new_task", "kind": "task", "request_types": ["GEN"], "n_docs": 500,
      "dataset_path": "org/my_dataset", "family": "tasks/mine" }
  ]
}
```

A plain array (`[{"name": "..."}, "other_task"]`) works as well. Only `name` is required; it must
be an lm-eval task, group or tag name (or an evalkit evaluation such as `mt_bench`) that
eval_project can run, otherwise evalkit rejects suites that use it.

| Field | Meaning |
|---|---|
| `name` | task / group / tag name, as used in `configs/suites/*.yaml` |
| `kind` | `task`, `group`, `tag` or `evaluation` |
| `status` | `ok`, `partial` or `unavailable` (local data present?) |
| `request_types` | any of `LL`, `GEN`, `PPL`, `EXEC` |
| `n_docs`, `n_subtasks`, `subtasks` | size; leaf tasks of a group / tag |
| `dataset_path`, `dataset_name`, `license`, `revision`, `family` | provenance |
| `default_num_fewshot`, `top_level`, `tags`, `description`, `needs_judge` | display / picker hints |

camelCase keys (`requestTypes`, `nDocs`, ...) are accepted too.

Leave `status` out unless you know it: the catalog export sets it after building the task offline,
and a name the catalog does not know shows as **not verified**. Files loaded with **Load JSON**
also put their datasets under **In use**. A full sample and the step-by-step behaviour are in the
user guide (docs/site/user-guide.html#dataset-json; sample file
docs/site/assets/examples/datasets-sample.json).
