#!/usr/bin/env python3
"""Rename evalkit job folders to the model-first form, offline, with the Python standard library only.

Old name: <YYYYMMDD-HHMMSS>_<model>_<suite>      (evalkit before 2026-12-21)
New name: <model>_<suite>_<YYYYMMDD-HHMMSS>      (evalkit.runner.job.new_job_id)

What it changes
  1. Files: each old-named folder under --root is renamed. Inside it, the job id ("job_id" in job.json and
     in tasks/**/result.json) and the folder's absolute path are rewritten in every text file
     (.json .jsonl .md .txt .yaml .yml .csv .html .log).
  2. A record <root>/../jobs_renamed_<date>.json  {"old name": "new name", ...}  (the same format the
     eval_project rename wrote), so the dashboard database can be updated later, on any machine.
  3. Dashboard database (optional): evaluations.jobId / jobDir / command, taskresults.jobId,
     entryresults.jobId. Either directly (--mongo-uri, needs the pymongo package) or by writing a
     mongosh script (--mongosh-script) to run where the database is.

Usage
  python rename_jobs.py --root D:/eval_project/outputs/jobs                 # dry run: lists what would change
  python rename_jobs.py --root D:/eval_project/outputs/jobs --apply         # rename folders + write the record
  python rename_jobs.py --root ... --apply --mongosh-script update-db.js    # ... and write the DB update script
  python rename_jobs.py --root ... --apply --mongo-uri mongodb://127.0.0.1:27017/eval_dashboard
  python rename_jobs.py --from-record outputs/jobs_renamed_2026-12-21.json --mongosh-script update-db.js
        # folders already renamed (by this script or by evalkit's own rename): only update the database

  then, where MongoDB runs:   mongosh "mongodb://127.0.0.1:27017/eval_dashboard" update-db.js
      (or the legacy shell:   mongo "mongodb://127.0.0.1:27017/eval_dashboard" update-db.js,
       e.g. the dashboard's .tools/mongodb/bin/mongo.exe)

Skipped: folders without job.json, jobs whose job.json says "running", folders whose new name exists
already, and folders Windows refuses to rename because a file in them is open (run again later).
Running it again is safe: folders already in the new form are left alone, and the database update only
touches documents that still carry an old name.

Before --apply: stop the dashboard and any evalkit run that uses this jobs folder, and take a backup of
the folder (and of the database: `npm run db:backup` in the dashboard's server folder, or mongodump).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path

OLD = re.compile(r"^(\d{8}-\d{6})_(.+)$")
TEXT = re.compile(r"\.(json|jsonl|md|txt|ya?ml|csv|html|log)$", re.I)


def new_job_id(old_id: str) -> str | None:
    m = OLD.match(old_id)
    return f"{m.group(2)}_{m.group(1)}" if m else None


def rewrite(text: str, old_id: str, new_id: str, old_dir: str, new_dir: str) -> str:
    """Folder paths (plain and JSON-escaped, e.g. doubled backslashes on Windows) and quoted job ids."""
    esc = lambda s: json.dumps(s)[1:-1]  # noqa: E731
    for a, b in ((esc(old_dir), esc(new_dir)), (old_dir, new_dir), (old_dir.replace("\\", "/"), new_dir.replace("\\", "/"))):
        text = text.replace(a, b)
    return text.replace(f'"{old_id}"', f'"{new_id}"')


def rename_folders(root: Path, apply: bool) -> dict[str, str]:
    names = sorted(p.name for p in root.iterdir() if p.is_dir() and OLD.match(p.name))
    print(f"{root}: {len(names)} job folder(s) with the old name{'' if apply else ' (dry run: add --apply to rename)'}")
    done: dict[str, str] = {}
    for old_id in names:
        new_id = new_job_id(old_id)
        old_dir, new_dir = root / old_id, root / new_id
        try:
            manifest = json.loads((old_dir / "job.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            print(f"  skip {old_id}: no readable job.json")
            continue
        if manifest.get("status") == "running":
            print(f"  skip {old_id}: job.json says running (stop it first, or fix a stale status)")
            continue
        if new_dir.exists():
            print(f"  skip {old_id}: {new_id} exists already")
            continue
        print(f"  {old_id} -> {new_id}")
        if not apply:
            continue
        try:
            os.rename(old_dir, new_dir)  # first: fails cleanly while a file inside is open
        except OSError as e:
            print(f"    not renamed: {e} (a file in it is open?); run again later")
            continue
        files = 0
        for f in new_dir.rglob("*"):
            if not (f.is_file() and TEXT.search(f.name)):
                continue
            try:
                text = f.read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError):
                continue
            nxt = rewrite(text, old_id, new_id, str(old_dir), str(new_dir))
            if nxt != text:
                tmp = f.with_name(f.name + ".renaming")
                tmp.write_text(nxt, encoding="utf-8", newline="")
                os.replace(tmp, f)
                files += 1
        done[old_id] = new_id
        print(f"    done: {files} file(s) rewritten")
    return done


MONGOSH = """// Generated by rename_jobs.py on {when}. Run:  mongosh "<uri with database>" {name}
// Updates the dashboard's references to renamed evalkit job folders. Safe to run twice.
const renamed = {mapping};
let ev = 0, tr = 0, er = 0;
for (const [o, n] of Object.entries(renamed)) {{
  db.evaluations.find({{ jobId: o }}).forEach((e) => {{
    const set = {{ jobId: n }};
    if (e.jobDir) set.jobDir = e.jobDir.split(o).join(n);
    if (Array.isArray(e.command)) set.command = e.command.map((a) => (typeof a === 'string' ? a.split(o).join(n) : a));
    if (e.logFile) set.logFile = e.logFile.split(o).join(n);
    db.evaluations.updateOne({{ _id: e._id }}, {{ $set: set }}); ev += 1;
  }});
  tr += db.taskresults.updateMany({{ jobId: o }}, {{ $set: {{ jobId: n }} }}).modifiedCount;
  er += db.entryresults.updateMany({{ jobId: o }}, {{ $set: {{ jobId: n }} }}).modifiedCount;
}}
print(`evaluations ${{ev}}, task results ${{tr}}, entry results ${{er}} updated`);
"""


def write_mongosh(path: Path, mapping: dict[str, str]) -> None:
    path.write_text(MONGOSH.format(when=dt.datetime.now().isoformat(timespec="seconds"), name=path.name,
                                   mapping=json.dumps(mapping, indent=2)), encoding="utf-8")
    print(f"mongosh script: {path}  ({len(mapping)} job(s))")


def update_mongo(uri: str, mapping: dict[str, str]) -> None:
    try:
        from pymongo import MongoClient  # optional
    except ImportError:
        sys.exit("pymongo is not installed: use --mongosh-script instead (or pip install pymongo)")
    client = MongoClient(uri)
    db = client.get_default_database()
    ev = tr = er = 0
    for o, n in mapping.items():
        for e in db.evaluations.find({"jobId": o}, {"jobDir": 1, "command": 1, "logFile": 1}):
            s = {"jobId": n}
            if e.get("jobDir"):
                s["jobDir"] = e["jobDir"].replace(o, n)
            if isinstance(e.get("command"), list):
                s["command"] = [a.replace(o, n) if isinstance(a, str) else a for a in e["command"]]
            if e.get("logFile"):
                s["logFile"] = e["logFile"].replace(o, n)
            db.evaluations.update_one({"_id": e["_id"]}, {"$set": s})
            ev += 1
        tr += db.taskresults.update_many({"jobId": o}, {"$set": {"jobId": n}}).modified_count
        er += db.entryresults.update_many({"jobId": o}, {"$set": {"jobId": n}}).modified_count
    client.close()
    print(f"database: evaluations {ev}, task results {tr}, entry results {er} updated")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--root", help="evalkit jobs folder, e.g. outputs/jobs")
    ap.add_argument("--apply", action="store_true", help="rename (default: dry run)")
    ap.add_argument("--from-record", help="skip the folders; take old -> new names from a jobs_renamed_*.json")
    ap.add_argument("--mongosh-script", help="write the database update as a mongosh script to this file")
    ap.add_argument("--mongo-uri", help="update the dashboard database directly (needs pymongo)")
    a = ap.parse_args()

    if a.from_record:
        mapping = json.loads(Path(a.from_record).read_text(encoding="utf-8"))
        print(f"{a.from_record}: {len(mapping)} renamed job(s)")
    else:
        if not a.root:
            ap.error("--root (or --from-record) is required")
        root = Path(a.root).resolve()
        if not root.is_dir():
            sys.exit(f"no jobs folder: {root}")
        mapping = rename_folders(root, a.apply)
        if a.apply and mapping:
            rec = root.parent / f"jobs_renamed_{dt.date.today().isoformat()}.json"
            if rec.exists():  # keep earlier runs of the same day
                mapping = {**json.loads(rec.read_text(encoding="utf-8")), **mapping}
            rec.write_text(json.dumps(mapping, indent=2) + "\n", encoding="utf-8")
            print(f"record: {rec} ({len(mapping)} job(s))")
        if not a.apply:
            return
    if not mapping:
        return
    if a.mongosh_script:
        write_mongosh(Path(a.mongosh_script), mapping)
    if a.mongo_uri:
        update_mongo(a.mongo_uri, mapping)


if __name__ == "__main__":
    main()
