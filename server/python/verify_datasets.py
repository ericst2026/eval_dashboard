"""Verify which datasets eval_project can really evaluate, by building every
candidate leaf task offline exactly as a run would (lm-eval TaskManager +
evalkit's inspect_task): the local data files are loaded, documents counted,
prompt templates and metrics instantiated.

evalkit's own data check (``datacheck.audit``) only looks for local files, so
tasks whose files exist but cannot be built (missing splits inside the files,
metrics that need a download, Python tasks that fetch data, template errors)
still look fine there. This script is the ground truth the dashboard's catalog
uses: a leaf task counts as runnable only when it builds and has documents.

Usage::

    python verify_datasets.py <eval_project> <out.json> [--workers 4] [--timeout 300] [--only a,b]

Writes JSON ``{"format": "eval_dashboard.verified/1", "tasks": {name: {...}}}``.
Read-only for eval_project. Progress goes to stderr.
"""

from __future__ import annotations

import argparse
import json
import logging
import multiprocessing as mp
import sys
import time
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _bootstrap  # noqa: E402

_MANAGERS = None


def _init_worker(project: str) -> None:
    """Per worker process: evalkit on sys.path, offline mode, one TaskManager set."""
    global _MANAGERS
    logging.basicConfig(level=logging.ERROR)
    _bootstrap.setup(project)
    from evalkit import paths

    paths.apply_offline_env()
    from evalkit.catalog.build import CATALOG_RULER_TOKENIZER
    from evalkit.lm_eval_bridge import TaskManagers
    from evalkit.long_context import ruler_metadata

    _MANAGERS = TaskManagers(ruler_metadata=lambda: ruler_metadata(CATALOG_RULER_TOKENIZER, [4096]))


def _verify(name: str) -> dict:
    from evalkit.catalog.inspect_task import inspect_task

    started = time.time()
    try:
        info = asdict(inspect_task(name, _MANAGERS.for_task(name)))
    except Exception as exc:  # noqa: BLE001 - never let one task kill the worker
        info = {"name": name, "status": "error", "error": f"{type(exc).__name__}: {exc}"[:300]}
    if info.get("status") == "ok" and not info.get("n_docs"):
        info["status"], info["error"] = "error", "built, but the evaluation split has no documents"
    info["seconds"] = round(time.time() - started, 2)
    return info


def _candidates(project: str, only: set[str] | None) -> tuple[list[str], dict[str, dict]]:
    """Leaf tasks worth building (local files present or data built by code) and the rest."""
    _bootstrap.setup(project)
    from evalkit import paths

    paths.apply_offline_env()
    from evalkit import datacheck

    build, skipped = [], {}
    for st in datacheck.audit(load=False):
        if only and st.task not in only:
            continue
        if st.status in ("ok", "custom"):
            build.append(st.task)
        else:
            reason = {"not_downloaded": "dataset not downloaded", "missing": "local files incomplete",
                      "broken": "local files broken", "unknown": "no dataset in the task YAML"}.get(st.status, st.status)
            skipped[st.task] = {"name": st.task, "status": "unavailable", "error": f"{reason}: {st.detail}".rstrip(": "),
                                "dataset": st.dataset_path}
    return sorted(set(build)), skipped


def _evaluations(project: str) -> dict[str, dict]:
    """evalkit's own evaluations (mt_bench, simpleqa): runnable when their items load."""
    from evalkit.evaluations import EVALUATIONS

    out = {}
    for name, ev in EVALUATIONS.items():
        try:
            n = ev.n_items()
            out[name] = {"name": name, "status": "ok" if n else "error", "n_docs": n, "request_type": ev.request_type,
                         "dataset": ev.dataset(), "kind": "evaluation", "error": "" if n else "no items"}
        except Exception as exc:  # noqa: BLE001
            out[name] = {"name": name, "status": "unavailable", "kind": "evaluation", "error": f"{type(exc).__name__}: {exc}"[:300]}
    return out


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("project")
    parser.add_argument("out", type=Path)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--timeout", type=int, default=300, help="seconds per task")
    parser.add_argument("--only", default="", help="comma-separated leaf task names")
    args = parser.parse_args()
    logging.basicConfig(level=logging.ERROR)
    started = time.time()
    only = {s for s in args.only.split(",") if s} or None

    build, results = _candidates(args.project, only)
    print(f"building {len(build)} leaf tasks with {args.workers} workers ...", file=sys.stderr, flush=True)
    ctx = mp.get_context("spawn")
    with ctx.Pool(args.workers, initializer=_init_worker, initargs=(args.project,), maxtasksperchild=200) as pool:
        pending = {name: pool.apply_async(_verify, (name,)) for name in build}
        for i, (name, res) in enumerate(pending.items(), 1):
            try:
                results[name] = res.get(timeout=args.timeout)
            except mp.TimeoutError:
                results[name] = {"name": name, "status": "error", "error": f"timed out after {args.timeout} s"}
            except Exception as exc:  # noqa: BLE001
                results[name] = {"name": name, "status": "error", "error": f"{type(exc).__name__}: {exc}"[:300]}
            if i % 50 == 0 or i == len(build):
                ok = sum(1 for n in build[:i] if results.get(n, {}).get("status") == "ok")
                print(f"  {i}/{len(build)} built, {ok} ok, {time.time() - started:.0f} s", file=sys.stderr, flush=True)
    if not only:
        results.update(_evaluations(args.project))

    counts: dict[str, int] = {}
    for r in results.values():
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    payload = {"format": "eval_dashboard.verified/1", "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
               "eval_project": args.project, "seconds": round(time.time() - started, 1), "counts": counts, "tasks": results}
    if only and args.out.is_file():  # partial run: merge into the existing file
        old = json.loads(args.out.read_text(encoding="utf-8"))
        old.get("tasks", {}).update(results)
        payload["tasks"] = old["tasks"]
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    print(json.dumps({"out": str(args.out), "counts": counts, "seconds": payload["seconds"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
