"""Build one dataset (task, group or tag) offline and print its leaf tasks with
request type, splits and document counts, as JSON on stdout.

Usage::

    python inspect_dataset.py <eval_project> <name>

Used by the dashboard's "Inspect" button. Read-only.
"""

from __future__ import annotations

import json
import logging
import sys
from dataclasses import asdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _bootstrap  # noqa: E402


def main() -> int:
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    logging.basicConfig(level=logging.WARNING)
    _bootstrap.setup(sys.argv[1])
    name = sys.argv[2]
    from evalkit import paths

    paths.apply_offline_env()
    from evalkit.catalog.build import CATALOG_RULER_TOKENIZER
    from evalkit.catalog.expand import expand_to_leaf_tasks
    from evalkit.catalog.inspect_task import TaskInfo, inspect_task
    from evalkit.evaluations import get_evaluation
    from evalkit.lm_eval_bridge import TaskManagers
    from evalkit.long_context import ruler_metadata

    custom = get_evaluation(name)
    if custom is not None:
        info = TaskInfo(name, "ok", request_type=custom.request_type, output_type="custom",
                        dataset=custom.dataset(), eval_split="test", n_docs=custom.n_items())
        print(json.dumps({"name": name, "tasks": [asdict(info)]}))
        return 0
    managers = TaskManagers(ruler_metadata=lambda: ruler_metadata(CATALOG_RULER_TOKENIZER, [4096]))
    leaves = expand_to_leaf_tasks(name, managers.default)
    infos = [asdict(inspect_task(leaf, managers.for_task(leaf))) for leaf in leaves]
    print(json.dumps({"name": name, "tasks": infos}, ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
