"""Run eval_project's ``main.py`` for the dashboard.

Usage::

    python run_evalkit.py <eval_project> run --model <yaml> --suite <yaml> [options]

Identical to ``python <eval_project>/main.py run ...``; the only difference is
that ``EVALKIT_OUTPUT_DIR`` (if set) redirects job storage, see ``_bootstrap``.
Progress is reported by evalkit itself as ``EVALKIT_PROGRESS {json}`` log lines
(evalkit/runner/progress.py), which the Node backend parses.
"""

from __future__ import annotations

import runpy
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _bootstrap  # noqa: E402

if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    root = _bootstrap.setup(sys.argv[1])
    sys.argv = [str(root / "main.py"), *sys.argv[2:]]
    runpy.run_path(str(root / "main.py"), run_name="__main__")
