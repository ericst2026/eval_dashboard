"""Run eval_project's ``main.py`` for the dashboard.

Usage::

    python run_evalkit.py <eval_project> run --model <yaml> --suite <yaml> [options]

Identical to ``python <eval_project>/main.py run ...``; the only difference is
that ``EVALKIT_OUTPUT_DIR`` (if set) redirects job storage, see ``_bootstrap``.
Progress is reported by evalkit itself as ``EVALKIT_PROGRESS {json}`` log lines
(evalkit/runner/progress.py), which the Node backend parses.

The dashboard starts this script detached, with its output going to the run's log file, so the run
does not depend on the dashboard server. On Windows a detached process has no console, and every
console program evalkit starts (the mock server, the code sandbox) would then open a visible window:
the script therefore runs itself again once, in a console of its own that is hidden, and waits for it.
"""

from __future__ import annotations

import os
import runpy
import sys
from pathlib import Path


def _rerun_in_hidden_console() -> int | None:
    """Windows without a console: run this script again in a hidden console; returns its exit code.

    Hand-off (the dashboard sets EVD_PID_FILE): write the new process's pid there and return at once instead
    of waiting. This process inherited the dashboard server's handles, its listening socket among them
    (Windows passes every inheritable handle to a child); while it lives, the server's port stays taken
    and a restarted server cannot listen. The new process gets only its output handles (Popen close_fds),
    so once this one is gone nothing of the server is left in the run. The dashboard then follows the new
    pid, and the new process writes its exit code to EVD_EXIT_FILE when it ends.
    """
    if os.name != "nt" or os.environ.get("EVD_HIDDEN_CONSOLE") == "1":
        return None
    import ctypes
    import subprocess

    if ctypes.windll.kernel32.GetConsoleWindow():
        return None  # started from a console (by hand, or by a server that has one)
    info = subprocess.STARTUPINFO()
    info.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    info.wShowWindow = 0  # SW_HIDE
    child = subprocess.Popen([sys.executable, "-u", "-B", *sys.argv], env={**os.environ, "EVD_HIDDEN_CONSOLE": "1"},
                             stdin=subprocess.DEVNULL, stdout=sys.stdout.fileno(), stderr=sys.stderr.fileno(),
                             creationflags=subprocess.CREATE_NEW_CONSOLE, startupinfo=info)
    pid_file = os.environ.get("EVD_PID_FILE")
    if pid_file:
        Path(pid_file).write_text(str(child.pid), encoding="ascii")
        return 0
    try:
        return child.wait()
    except KeyboardInterrupt:
        child.terminate()
        return child.wait()

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _bootstrap  # noqa: E402

if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    code = _rerun_in_hidden_console()
    if code is not None:
        raise SystemExit(code)
    root = _bootstrap.setup(sys.argv[1])
    sys.argv = [str(root / "main.py"), *sys.argv[2:]]
    exit_file = os.environ.get("EVD_EXIT_FILE")
    exit_code = 1
    try:
        runpy.run_path(str(root / "main.py"), run_name="__main__")
        exit_code = 0
    except SystemExit as stop:
        exit_code = stop.code if isinstance(stop.code, int) else (0 if stop.code is None else 1)
        raise
    finally:
        if exit_file:  # the dashboard's only way to learn the exit code after a hand-off (see above)
            try:
                Path(exit_file).write_text(str(exit_code), encoding="ascii")
            except OSError:
                pass
