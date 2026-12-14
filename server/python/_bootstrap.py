"""Shared setup for the dashboard's Python helpers.

Puts ``<eval_project>/src`` on ``sys.path`` and, when ``EVALKIT_OUTPUT_DIR`` is
set, points evalkit's output folder (job storage + scratch space) there instead
of ``<eval_project>/outputs``. Nothing in eval_project is modified: the module
attributes are changed in this process only, before any command runs.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path


def setup(project: str | os.PathLike) -> Path:
    """Make ``evalkit`` importable from ``project`` and apply the output override.

    Returns:
        The resolved eval_project root.
    """
    root = Path(project).resolve()
    if not (root / "main.py").is_file() or not (root / "src" / "evalkit").is_dir():
        raise SystemExit(f"not an eval_project folder (main.py + src/evalkit expected): {root}")
    sys.dont_write_bytecode = True  # never drop __pycache__ folders into eval_project
    sys.path.insert(0, str(root / "src"))
    from evalkit import paths

    out = os.environ.get("EVALKIT_OUTPUT_DIR")
    if out:
        out_dir = Path(out).resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        paths.OUTPUT_DIR = out_dir
        paths.SCRATCH_ROOT = out_dir / ".tmp"
        paths.RUNS_DIR = out_dir / "runs"
    return root
