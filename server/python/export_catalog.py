"""Export every dataset (lm-eval task / group / tag, evalkit evaluation) that
eval_project can run from its local ``data/`` folder, as one JSON file.

Usage::

    python export_catalog.py <eval_project> <out.json> [--verified verified.json] [--all]

The dashboard imports the file into MongoDB (Datasets page -> "Sync").
Without ``--all`` only entries with at least one runnable leaf task are written,
plus every name used in ``configs/suites/*.yaml`` (flagged when not runnable).

"Runnable" comes from ``--verified`` (written by verify_datasets.py: every leaf task built
offline, data loaded, documents counted). Without it, evalkit's file check is used, which
only looks for local files (``verified: false`` in the output).

Read-only: nothing is written into eval_project.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _bootstrap  # noqa: E402

OUTPUT_TO_REQUEST = {"multiple_choice": "LL", "loglikelihood": "LL", "loglikelihood_rolling": "PPL",
                     "generate_until": "GEN"}


def _request_type(cfg: dict) -> str | None:
    kind = OUTPUT_TO_REQUEST.get(cfg.get("output_type") or "", cfg.get("output_type"))
    metrics = " ".join(str(m.get("metric")) for m in (cfg.get("metric_list") or []) if isinstance(m, dict))
    return "EXEC" if kind == "GEN" and "pass" in metrics else kind


def _suite_usage(config) -> dict[str, list[str]]:
    usage: dict[str, list[str]] = {}
    for name in config.list_config_names("suites"):
        try:
            suite = config.load_suite(name)
        except Exception as exc:  # noqa: BLE001 - one broken suite must not stop the export
            logging.warning("suite %s: %s", name, exc)
            continue
        for entry in suite.entries:
            usage.setdefault(entry.name, []).append(suite.name)
    return usage


def _known_details(root: Path) -> dict[str, dict]:
    """n_docs etc. of leaf tasks already inspected by `evalkit catalog` (outputs/catalog/catalog.json; doc/src/catalog/ or
    docs/catalog/ in eval_project versions before 2026-11-27)."""
    path = next((p for p in (root / "outputs" / "catalog" / "catalog.json",
                             root / "doc" / "src" / "catalog" / "catalog.json",
                             root / "docs" / "catalog" / "catalog.json") if p.is_file()), None)
    if path is None:
        return {}
    details: dict[str, dict] = {}
    for block in json.loads(path.read_text(encoding="utf-8")).values():
        for entry in block.get("entries", []):
            for task in entry.get("tasks", []):
                if task.get("status") == "ok":
                    details[task["name"]] = task
    return details


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("project")
    parser.add_argument("out", type=Path)
    parser.add_argument("--all", action="store_true", help="also write entries without local data")
    parser.add_argument("--verified", type=Path, default=None, help="verify_datasets.py output")
    args = parser.parse_args()
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")

    started = time.time()
    root = _bootstrap.setup(args.project)
    from evalkit import paths

    paths.apply_offline_env()
    from lm_eval.tasks._index import Kind

    from evalkit import config, datacheck
    from evalkit.catalog.dataset_registry import load_registry
    from evalkit.catalog.expand import expand_to_leaf_tasks
    from evalkit.evaluations import EVALUATIONS
    from evalkit.lm_eval_bridge import make_task_manager

    print("indexing tasks ...", file=sys.stderr, flush=True)
    statuses = {s.task: s for s in datacheck.audit(load=False)}
    tm = make_task_manager()
    index = tm.task_index
    usage = _suite_usage(config)
    details = _known_details(root)
    try:
        registry = load_registry()
    except Exception:  # noqa: BLE001
        registry = {}

    children: set[str] = set()  # leaf tasks / groups that belong to a group
    for name, entry in index.items():
        if entry.kind is Kind.GROUP:
            for item in (entry.cfg or {}).get("task", []):
                child = item if isinstance(item, str) else (item or {}).get("task")
                if isinstance(child, str):
                    children.add(child)

    # Leaf tasks the suites use. A leaf whose data is generated or built by Python code
    # (datacheck status "custom", e.g. RULER) counts as runnable when a suite uses it.
    suite_leaves: set[str] = set()
    for entry_name in usage:
        if entry_name in index:
            try:
                suite_leaves.update(expand_to_leaf_tasks(entry_name, tm))
            except Exception:  # noqa: BLE001
                pass

    verified: dict[str, dict] = {}
    verified_at = None
    if args.verified and args.verified.is_file():
        vpayload = json.loads(args.verified.read_text(encoding="utf-8"))
        verified, verified_at = vpayload.get("tasks", {}), vpayload.get("generated_at")

    def runnable(task: str) -> bool:
        if verified:
            return verified.get(task, {}).get("status") == "ok"
        st = statuses.get(task)
        return bool(st) and (st.status == "ok" or (st.status == "custom" and task in suite_leaves))

    def leaf_docs(task: str):
        if verified.get(task, {}).get("status") == "ok":
            return verified[task].get("n_docs")
        return details.get(task, {}).get("n_docs")

    def why_not(task: str) -> str:
        if verified:
            v = verified.get(task)
            return (v or {}).get("error") or "not built"
        st = statuses.get(task)
        return f"{st.status}: {st.detail}" if st else "unknown"

    datasets = []
    for name, entry in sorted(index.items()):
        kind = {Kind.TASK: "task", Kind.PY_TASK: "task", Kind.GROUP: "group", Kind.TAG: "tag"}[entry.kind]
        cfg = entry.cfg or {}
        if kind == "task":
            leaves = [name]
        else:
            try:
                leaves = expand_to_leaf_tasks(name, tm)
            except Exception:  # noqa: BLE001
                leaves = []
        ok = [t for t in leaves if runnable(t)]
        if not ok and name not in usage and not args.all:
            continue
        status = "ok" if leaves and len(ok) == len(leaves) else ("partial" if ok else "unavailable")
        leaf_status = statuses.get(name)
        detail = details.get(name, {})
        request_types = sorted({rt for t in ok if (rt := (verified.get(t, {}).get("request_type") if verified else None)
                                                   or _request_type((index[t].cfg or {})))})
        missing = [t for t in leaves if t not in ok]
        problems = sorted({why_not(t) for t in missing})
        dataset_path = cfg.get("dataset_path") or (leaf_status.dataset_path if leaf_status else None)
        repo = registry.get(dataset_path or "", {}) if isinstance(registry, dict) else {}
        datasets.append({
            "name": name,
            "kind": kind,
            "family": datacheck._family(entry.yaml_path) if entry.yaml_path else (
                datacheck._family(index[leaves[0]].yaml_path) if leaves and index.get(leaves[0]) else "(tag)"),
            "status": status,
            "top_level": bool(usage.get(name)) or name not in children,
            "request_types": request_types,
            "output_type": cfg.get("output_type"),
            "dataset_path": dataset_path,
            "dataset_name": cfg.get("dataset_name") or (leaf_status.dataset_name if leaf_status else None),
            "license": repo.get("license"),
            "revision": repo.get("revision"),
            "default_num_fewshot": cfg.get("num_fewshot"),
            "n_docs": leaf_docs(name) if kind == "task" else (
                sum(leaf_docs(t) or 0 for t in ok) if ok and all(leaf_docs(t) for t in ok) else None),
            "n_subtasks": len(leaves),
            "n_available": len(ok),
            "subtasks": leaves if kind != "task" else [],
            "tags": sorted(entry.tags) if kind != "tag" else [],
            "in_suites": usage.get(name, []),
            "detail": ("; ".join(problems)[:600] if missing else (leaf_status.detail if leaf_status and not verified else "")),
            "unavailable_subtasks": missing[:200] if kind != "task" else [],
            "verified": bool(verified),
            "yaml_path": str(Path(entry.yaml_path).resolve().relative_to(root)) if entry.yaml_path else None,
        })

    for name, evaluation in EVALUATIONS.items():
        try:
            n_items = evaluation.n_items()
            status = "ok" if n_items else "unavailable"
        except Exception:  # noqa: BLE001 - data not local
            n_items, status = None, "unavailable"
        datasets.append({
            "name": name, "kind": "evaluation", "family": "evalkit", "status": status, "top_level": True,
            "request_types": [evaluation.request_type], "output_type": "custom",
            "dataset_path": evaluation.dataset(), "dataset_name": None, "license": None, "revision": None,
            "default_num_fewshot": None, "n_docs": n_items, "n_subtasks": 1, "n_available": 1 if status == "ok" else 0,
            "subtasks": [], "tags": [], "in_suites": usage.get(name, []),
            "detail": "evalkit evaluation" + (" (needs a judge model)" if evaluation.needs_judge else ""),
            "needs_judge": bool(evaluation.needs_judge), "yaml_path": None, "verified": bool(verified),
        })

    payload = {
        "format": "eval_dashboard.datasets/1",
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "eval_project": str(root),
        "seconds": round(time.time() - started, 1),
        "verified_at": verified_at,
        "counts": {k: sum(d["kind"] == k for d in datasets) for k in ("task", "group", "tag", "evaluation")},
        "datasets": datasets,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    print(json.dumps({"out": str(args.out), "n": len(datasets), "counts": payload["counts"],
                      "seconds": payload["seconds"], "verified_at": verified_at}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
