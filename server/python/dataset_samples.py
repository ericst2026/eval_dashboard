"""Example documents of one dataset (task, group or tag), grouped by subject, as JSON on stdout.

Usage::

    python dataset_samples.py <eval_project> <name> [per_group=3] [subtask]

"Subject" is what the benchmark itself is split by:
  - groups of leaf tasks (mmlu: 57 subjects, bbh: 27 tasks, agieval, ...): one group per leaf task;
  - one task whose documents carry a subject field (mmlu_pro "category", supergpqa "discipline",
    simpleqa "topic", ...): one group per value of that field (counted over all documents).
Each sample shows the prompt as the model sees it (doc_to_text, without few-shot examples), the
target and, for multiple choice, the choices. Long texts are cut. Builds the task offline like
"Inspect"; read-only.
"""

from __future__ import annotations

import json
import logging
import sys
from collections import Counter
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _bootstrap  # noqa: E402

SUBJECT_FIELDS = ("subject", "category", "discipline", "field", "subfield", "topic", "domain", "type", "level",
                  "difficulty", "source", "src", "language", "lang")
MAX_TEXT = 1500
MAX_LEAVES = 80


def _cut(value: Any, limit: int = MAX_TEXT) -> Any:
    if isinstance(value, str):
        return value if len(value) <= limit else value[:limit] + f"… [{len(value) - limit} more characters]"
    if isinstance(value, list):
        return [_cut(v, 300) for v in value[:20]]
    if isinstance(value, dict):
        return {k: _cut(v, 300) for k, v in list(value.items())[:20]}
    return value


def _subject_field(docs: list[dict]) -> str | None:
    """The first field that splits the documents into a handful of named groups."""
    if not docs or not isinstance(docs[0], dict):
        return None
    for field in SUBJECT_FIELDS:
        values = [d.get(field) for d in docs[:5000] if isinstance(d, dict)]
        if not values or not all(isinstance(v, str) and v for v in values):
            continue
        n = len(set(values))
        if 2 <= n <= 200 and n < len(values) / 2:
            return field
    return None


def _sample(task: Any, doc: Any) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, fn in (("prompt", "doc_to_text"), ("target", "doc_to_target"), ("choices", "doc_to_choice")):
        try:
            if key == "choices" and getattr(task, "OUTPUT_TYPE", None) != "multiple_choice" and \
                    getattr(getattr(task, "config", None), "output_type", None) != "multiple_choice":
                continue
            out[key] = _cut(getattr(task, fn)(doc))
        except Exception as exc:  # noqa: BLE001 - show what is there
            out[f"{key}_error"] = f"{type(exc).__name__}: {exc}"[:200]
    if isinstance(doc, dict):
        out["fields"] = {k: _cut(v, 300) for k, v in list(doc.items())[:25]}
    return out


def _groups_of_task(name: str, task: Any, per_group: int) -> dict[str, Any]:
    docs = list(task.eval_docs)
    field = _subject_field(docs)
    if not field:
        return {"by": None, "groups": [{"name": name, "n_docs": len(docs), "samples": [_sample(task, d) for d in docs[:per_group]]}]}
    counts = Counter(d.get(field) for d in docs)
    groups = []
    for value, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])):
        picked = [d for d in docs if d.get(field) == value][:per_group]
        groups.append({"name": value, "n_docs": n, "samples": [_sample(task, d) for d in picked]})
    return {"by": field, "groups": groups}


def main() -> int:
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    logging.basicConfig(level=logging.WARNING)
    _bootstrap.setup(sys.argv[1])
    name = sys.argv[2]
    per_group = max(1, min(20, int(sys.argv[3]) if len(sys.argv) > 3 else 3))
    only = sys.argv[4] if len(sys.argv) > 4 else None
    from evalkit import paths

    paths.apply_offline_env()
    from evalkit.evaluations import get_evaluation

    custom = get_evaluation(name)
    if custom is not None:
        rows = None
        for attr in ("rows", "questions", "items"):
            if callable(getattr(custom, attr, None)):
                rows = getattr(custom, attr)()
                break
        if rows is None:
            print(json.dumps({"name": name, "by": None, "groups": [], "note": "this evaluation does not expose its items"}))
            return 0
        field = _subject_field(rows)
        groups: dict[str, list] = {}
        for r in rows:
            groups.setdefault(r.get(field) if field else name, []).append(r)
        out = [{"name": k, "n_docs": len(v), "samples": [{"fields": {f: _cut(x, 600) for f, x in d.items()}} for d in v[:per_group]]}
               for k, v in sorted(groups.items(), key=lambda kv: -len(kv[1]))]
        print(json.dumps({"name": name, "by": field, "groups": out}, ensure_ascii=False, default=str))
        return 0

    from lm_eval.tasks import get_task_dict

    from evalkit.catalog.build import CATALOG_RULER_TOKENIZER
    from evalkit.catalog.expand import expand_to_leaf_tasks
    from evalkit.catalog.inspect_task import _first_task
    from evalkit.lm_eval_bridge import TaskManagers
    from evalkit.long_context import ruler_metadata

    managers = TaskManagers(ruler_metadata=lambda: ruler_metadata(CATALOG_RULER_TOKENIZER, [4096]))
    leaves = expand_to_leaf_tasks(name, managers.default)
    if only:
        leaves = [leaf for leaf in leaves if leaf == only] or [only]
    result: dict[str, Any] = {"name": name, "leaves": leaves, "by": "subtask" if len(leaves) > 1 else None, "groups": []}
    if len(leaves) > MAX_LEAVES:
        result["note"] = f"{len(leaves)} subtasks: the first {MAX_LEAVES} are shown; pick one to see it"
    for leaf in leaves[:MAX_LEAVES]:
        try:
            task = _first_task(get_task_dict([leaf], managers.for_task(leaf)))
            if len(leaves) > 1:
                docs = list(task.eval_docs)
                result["groups"].append({"name": leaf, "n_docs": len(docs), "samples": [_sample(task, d) for d in docs[:per_group]]})
            else:
                result.update(_groups_of_task(leaf, task, per_group))
        except Exception as exc:  # noqa: BLE001 - a broken leaf must not hide the others
            result["groups"].append({"name": leaf, "error": f"{type(exc).__name__}: {exc}"[:300], "samples": []})
    print(json.dumps(result, ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
