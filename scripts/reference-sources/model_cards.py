"""Build published-score tables (references/*.yaml) from official model cards of further model families
(Llama 3.1 / 3.2 / 3.3, OLMo 2, SmolLM2, Phi-4 / Phi-3.5, Gemma 2, Ministral / Mistral Small).

Every number is read programmatically from the vendor's own table, never typed by hand. Downloads are
cached in runtime/references/cards/. Re-run to refresh:

    python scripts/reference-sources/model_cards.py              # writes references/*.yaml
    python scripts/reference-sources/model_cards.py --refresh    # re-download the cards first
    python scripts/reference-sources/model_cards.py --dump FILE  # print the tables parsed from a cached card

Tables / cells that are not 0-100 scores (Elo, ratings, "a/b" pairs, percentiles) are skipped.
Values keep the card's rounding. "-", "–", "N/A" are missing values.
Python stdlib + PyYAML only.
"""
from __future__ import annotations

import datetime as dt
import html
import re
import sys
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent.parent
CACHE = ROOT / "runtime" / "references" / "cards"
OUT = ROOT / "references"
TODAY = dt.date.today().isoformat()
SCRIPT = "scripts/reference-sources/model_cards.py"
# MT-Bench is a 1-10 rating; "Average" columns/rows are table-specific aggregates, not benchmarks.
SKIP_BENCH = re.compile(r"\bElo\b|Rating|Percentile|MT-?Bench|^Average$|^Internal bench$", re.I)
CLOSED = re.compile(r"GPT|Claude|Gemini|\bo1\b|o1-|Haiku|Sonnet", re.I)


def fetch(url: str, name: str) -> str:
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / name
    if not path.exists() or "--refresh" in sys.argv:
        req = urllib.request.Request(url, headers={"User-Agent": "eval-dashboard"})
        path.write_bytes(urllib.request.urlopen(req, timeout=90).read())
    return path.read_text(encoding="utf-8", errors="replace")


# ------------------------------------------------------------------ table parsing
class _Html(HTMLParser):
    """HTML tables with rowspan / colspan expanded. Headings: <h1-4> and markdown '#' lines in text."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables, self.heading, self.htext, self.inh = [], "", "", False
        self.row = self.cell = None
        self.stack = []  # nested tables are flattened into the outer one
        self.pending = {}  # col -> (remaining rows, text)

    def handle_starttag(self, t, a):
        a = dict(a)
        if t in ("h1", "h2", "h3", "h4", "h5"):
            self.inh, self.htext = True, ""
        elif t == "table":
            self.stack.append(1)
            if len(self.stack) == 1:
                self.tables.append({"heading": self.heading, "rows": []})
                self.pending = {}
        elif t == "tr" and self.stack:
            self.row = []
        elif t in ("td", "th") and self.row is not None:
            self.cell = ""
            self._span = int(a.get("colspan") or 1)
            self._rspan = int(a.get("rowspan") or 1)
        elif t == "br" and self.cell is not None:
            self.cell += " "

    def _fill_pending(self):
        while len(self.row) in self.pending:
            col = len(self.row)
            n, text = self.pending[col]
            self.row.append(text)
            if n <= 1:
                del self.pending[col]
            else:
                self.pending[col] = (n - 1, text)

    def handle_endtag(self, t):
        if t in ("h1", "h2", "h3", "h4", "h5"):
            self.inh, self.heading = False, re.sub(r"\s+", " ", self.htext).strip()
        elif t in ("td", "th") and self.row is not None and self.cell is not None:
            self._fill_pending()
            text = re.sub(r"\s+", " ", self.cell).strip()
            for _ in range(self._span):
                if self._rspan > 1:
                    self.pending[len(self.row)] = (self._rspan - 1, text)
                self.row.append(text)
            self.cell = None
        elif t == "tr" and self.row is not None and self.tables:
            self._fill_pending()
            self.tables[-1]["rows"].append(self.row)
            self.row = None
        elif t == "table" and self.stack:
            self.stack.pop()

    def handle_data(self, d):
        if self.inh:
            self.htext += d
        if self.cell is not None:
            self.cell += d
        elif not self.stack:
            for line in d.splitlines():
                if re.match(r"^\s*#{1,5} ", line):
                    self.heading = line.strip().strip("#").strip()


def md_tables(text: str) -> list[dict]:
    tables, heading, cur = [], "", None
    for line in text.splitlines():
        if line.startswith("#"):
            heading = line.strip("# ").strip()
        # a row inside a table that lost its leading pipe (seen in the Ministral card) still belongs to it
        if line.lstrip().startswith("|") or (cur is not None and "|" in line and line.strip()):
            if cur is None:
                cur = {"heading": heading, "rows": []}
                tables.append(cur)
            if re.match(r"^\s*\|[\s:|-]+\|\s*$", line):
                continue
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            # "MGSM<br>MATH | 80.6<br>80.4" (phi-4): one markdown row holding several table rows
            parts = [re.split(r"<br\s*/?>", c) for c in cells]
            n = max(len(p) for p in parts)
            if n > 1 and all(len(p) in (1, n) for p in parts):
                for i in range(n):
                    cur["rows"].append([html.unescape(re.sub(r"<[^>]+>", "", p[i] if len(p) == n else p[0])) for p in parts])
            else:
                cur["rows"].append([html.unescape(re.sub(r"<[^>]+>", "", c)) for c in cells])
        else:
            cur = None
    return tables


def all_tables(text: str) -> list[dict]:
    """Markdown pipe tables plus HTML tables (cards mix both)."""
    p = _Html()
    p.feed(text)
    return [t for t in p.tables if t["rows"]] + md_tables(text)


def table(tables, heading_re: str, index: int = 0, first_cell_re: str | None = None) -> dict:
    found = [t for t in tables if re.search(heading_re, t["heading"], re.I)
             and (first_cell_re is None or any(re.search(first_cell_re, " ".join(r), re.I) for r in t["rows"][:2]))]
    if len(found) <= index:
        raise SystemExit(f"table '{heading_re}' not found; headings: {[t['heading'] for t in tables]}")
    return found[index]


def num(cell: str):
    c = re.sub(r"<[^>]+>|\[\^?\w+\]|\\|[*%#$^†‡]", "", cell or "").strip()
    c = re.sub(r"\s*\(.*\)$", "", c).strip()  # "45.3 (CoT)" style annotations
    if not c or "/" in c or c.upper() in ("-", "–", "—", "N/A", "NA"):
        return None
    try:
        v = float(c)
    except ValueError:
        return None
    return v if 0 <= v <= 100 else None


def clean(s: str) -> str:
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s or "")  # [text](url)
    s = re.sub(r"\[([^\]]+)\]\[[^\]]*\]", r"\1", s)  # [text][ref]
    s = re.sub(r"\\(.)", r"\1", s)  # markdown escapes: macro\_avg, \#
    s = re.sub(r"<[^>]+>|\[\^?\w+\]|[*†‡]", "", s)
    return re.sub(r"\s+", " ", s).strip()


def dump(path: str):
    text = Path(path).read_text(encoding="utf-8", errors="replace")
    for i, t in enumerate(all_tables(text)):
        print(f"=== table {i}: heading={t['heading']!r} rows={len(t['rows'])}")
        for r in t["rows"]:
            print("   ", r)


# ------------------------------------------------------------------ evalkit mapping
# A benchmark is mapped only when the card states the same shots / variant as the evalkit task
# (same rules as scripts/build-reference-tables.py and eval_project/configs/references/qwen*_base.yaml).
def _ek(**kw):
    return [dict(kw)]


_HE = {"evalkit": _ek(entry="humaneval", metric="pass@1", filter="create_test"),
       "evalkit_alt": [_ek(entry="humaneval_instruct", metric="pass@1", filter="create_test")]}
_MB = {"evalkit": _ek(entry="mbpp", metric="pass@1", filter="none"),
       "evalkit_alt": [_ek(entry="mbpp_instruct", metric="pass@1", filter="extract_code")]}


def evalkit_for(bench: str, setting: str | None) -> dict:
    b = re.sub(r"\s+", " ", bench).strip().lower()
    s = (setting or "").lower()
    m = re.search(r"(\d+)-shot", s)
    k = int(m.group(1)) if m else None
    cot = "cot" in b or "cot" in s
    if k is None:
        if b == "ifeval" and re.search(r"strict[- ]prompt|prompt[- ]level strict", s):
            return {"evalkit": _ek(entry="ifeval", metric="prompt_level_strict_acc", filter="none")}
        return {}
    if b == "mmlu" and k == 5:
        return {"evalkit": _ek(entry="mmlu", metric="acc", filter="none")}
    if b == "hellaswag" and k == 10:
        return {"evalkit": _ek(tasks="hellaswag", metric="acc_norm", filter="none")}
    if b in ("arc-c", "arc-challenge", "arc challenge") and k == 25:
        return {"evalkit": _ek(tasks="arc_challenge", metric="acc_norm", filter="none")}
    if b == "winogrande" and k == 5 and "partial" not in s:
        return {"evalkit": _ek(tasks="winogrande", metric="acc", filter="none")}
    if b == "humaneval" and k == 0:
        return dict(_HE)
    if b in ("humaneval+", "humaneval plus") and k == 0:
        return {"evalkit": _ek(entry="humaneval_plus", metric="pass@1", filter="create_test")}
    if b == "mbpp" and k == 3:
        return dict(_MB)
    if re.fullmatch(r"(bbh|big-bench hard)( \(cot\))?", b) and k == 3 and cot:
        return {"evalkit": _ek(entry="bbh_cot_fewshot", metric="exact_match", filter="get-answer")}
    if re.fullmatch(r"mmlu[- ]pro( \(cot\))?", b) and k == 5 and cot:
        return {"evalkit": _ek(entry="mmlu_pro", metric="exact_match", filter="custom-extract")}
    if re.fullmatch(r"math( \(cot\))?", b) and k == 4 and not re.search(r"maj(?!@1)", s):
        return {"evalkit": _ek(entry="evalkit_minerva_math", metric="math_equiv", filter="none")}
    if re.fullmatch(r"gsm-?8k( \(cot\))?", b) and k == 4 and not re.search(r"maj(?!@1)", s):
        if cot:
            return {"evalkit": _ek(entry="evalkit_gsm8k_cot", metric="exact_match", filter="flexible-extract")}
        return {"evalkit": _ek(entry="evalkit_gsm8k", metric="exact_match", filter="flexible-extract")}
    return {}


# ------------------------------------------------------------------ models
# name -> size_b, kind, family, hf_id. Names are Hugging Face repo names where one exists.
# Sizes: from the card where it states them (Llama 3.2: 1.23B / 3.21B, gemma-2-2b: 2.6B, Phi-3.5-mini: 3.8B,
# Ministral 8B: 8,019,808,256), else from the name; Llama-3.1-70B/405B and Qwen2.5-72B reuse the sizes
# already used in references/llama4_pt.yaml and deepseek_v3_base.yaml.
_M = {}


def _reg(family, hf_org, kind, items):
    for name, size, *rest in items:
        hf = rest[0] if rest else f"{hf_org}/{name}"
        _M[name] = {"size_b": size, "kind": kind, "family": family, **({"hf_id": hf} if hf else {})}


_reg("Llama", "meta-llama", "base", [("Meta-Llama-3-8B", 8.0), ("Meta-Llama-3-70B", 70.6), ("Llama-3.1-8B", 8.0),
                                     ("Llama-3.1-70B", 70.6), ("Llama-3.1-405B", 405.9), ("Llama-3.2-1B", 1.23),
                                     ("Llama-3.2-3B", 3.21), ("Llama-2-13b-hf", 13)])
_reg("Llama", "meta-llama", "instruct", [("Meta-Llama-3-8B-Instruct", 8.0), ("Meta-Llama-3-70B-Instruct", 70.6),
                                         ("Llama-3.1-8B-Instruct", 8.0), ("Llama-3.1-70B-Instruct", 70.6),
                                         ("Llama-3.1-405B-Instruct", 405.9), ("Llama-3.2-1B-Instruct", 1.23),
                                         ("Llama-3.2-3B-Instruct", 3.21), ("Llama-3.3-70B-Instruct", 70.6)])
_reg("OLMo", "allenai", "base", [("OLMo-2-1124-7B", 7), ("OLMo-2-1124-13B", 13), ("OLMo-7B-hf", 7), ("OLMo-1.7-7B-hf", 7)])
_reg("LLM360", "LLM360", "base", [("Amber", 7)])
_reg("MAP-Neo", "m-a-p", "base", [("neo_7b", 7)])
_reg("DCLM", "apple", "base", [("DCLM-7B", 7)])
_reg("StableLM", "stabilityai", "base", [("stablelm-2-12b", 12)])
_reg("Zamba", "Zyphra", "base", [("Zamba2-7B", 7)])
_reg("Mistral", "mistralai", "base", [("Mistral-7B-v0.3", 7), ("Mistral-Nemo-Base-2407", 12), ("Mistral-Small-24B-Base-2501", 24),
                                      ("Ministral-8B-Base", 8.02, None), ("Ministral-3B-Base", 3, None)])
_reg("Mistral", "mistralai", "instruct", [("Mistral-7B-Instruct-v0.3", 7), ("Mistral-Nemo-Instruct-2407", 12),
                                          ("Ministral-8B-Instruct-2410", 8.02), ("Ministral-3B-Instruct", 3, None),
                                          ("Mistral-Small-24B-Instruct-2501", 24)])
_reg("Qwen", "Qwen", "base", [("Qwen2.5-0.5B", 0.5), ("Qwen2.5-1.5B", 1.5), ("Qwen2.5-7B", 7), ("Qwen2.5-14B", 14)])
_reg("Qwen", "Qwen", "instruct", [("Qwen2.5-0.5B-Instruct", 0.5), ("Qwen2.5-1.5B-Instruct", 1.5), ("Qwen2.5-14B-Instruct", 14),
                                  ("Qwen2.5-32B-Instruct", 32), ("Qwen2.5-72B-Instruct", 72.7)])
_reg("Gemma", "google", "base", [("gemma-2-2b", 2.6), ("gemma-2-9b", 9), ("gemma-2-27b", 27)])
_reg("Gemma", "google", "instruct", [("gemma-2-2b-it", 2.6), ("gemma-2-9b-it", 9), ("gemma-2-27b-it", 27)])
_reg("SmolLM", "HuggingFaceTB", "base", [("SmolLM2-1.7B", 1.7), ("SmolLM2-360M", 0.36), ("SmolLM2-135M", 0.135),
                                         ("SmolLM-1.7B", 1.7), ("SmolLM-360M", 0.36), ("SmolLM-135M", 0.135)])
_reg("SmolLM", "HuggingFaceTB", "instruct", [("SmolLM2-1.7B-Instruct", 1.7), ("SmolLM2-360M-Instruct", 0.36),
                                             ("SmolLM2-135M-Instruct", 0.135), ("SmolLM-1.7B-Instruct", 1.7),
                                             ("SmolLM-360M-Instruct", 0.36), ("SmolLM-135M-Instruct", 0.135)])
_reg("Phi", "microsoft", "instruct", [("phi-4", 14), ("Phi-3-medium-14B-instruct", 14, None), ("Phi-3.5-mini-instruct", 3.8),
                                      ("Phi-3-mini-128k-instruct", 3.8)])
for _n in ("GPT-4o", "GPT-4o-mini", "GPT-4o-mini-2024-07-18", "Gemini 1.5 Flash"):
    _M[_n] = {"kind": "instruct", "family": "Closed (API)"}


# ------------------------------------------------------------------ building
class Doc:
    def __init__(self, key, title, url, kind, notes):
        self.key = key
        self.doc = {"id": key, "title": title, "url": url, "source": f"{title} ({url})", "model_kind": kind,
                    "verified": f"{TODAY}: extracted automatically from {url}", "notes": notes,
                    "benchmarks": {}, "models": {}, "model_info": {}}
        self.conflicts = set()

    def has(self, bench):
        return bench in self.doc["benchmarks"]

    def add(self, model, bench, value, setting=None):
        bench = clean(bench)
        if value is None or not bench or SKIP_BENCH.search(bench) or re.fullmatch(r"-+", bench):
            return
        if model not in _M:
            raise SystemExit(f"{self.key}: no model_info for {model!r}")
        b = self.doc["benchmarks"].setdefault(bench, {})
        if setting and not b.get("setting"):
            b["setting"] = setting
            b.update(evalkit_for(bench, setting))
        row = self.doc["models"].setdefault(model, {})
        if bench in row and row[bench] != value:
            print(f"  ! {self.key}: {model} / {bench}: {row[bench]} vs {value} -> dropped (conflicting cells)")
            self.conflicts.add((model, bench))
        row[bench] = value
        self.doc["model_info"][model] = dict(_M[model])

    def write(self):
        for model, bench in self.conflicts:
            self.doc["models"][model].pop(bench, None)
        used = {b for v in self.doc["models"].values() for b in v}
        self.doc["benchmarks"] = {k: v for k, v in self.doc["benchmarks"].items() if k in used}
        self.doc["models"] = {k: v for k, v in self.doc["models"].items() if v}
        self.doc["model_info"] = {k: v for k, v in self.doc["model_info"].items() if k in self.doc["models"]}
        OUT.mkdir(exist_ok=True)
        path = OUT / f"{self.key}.yaml"
        header = (f"# Published scores: {self.doc['title']}\n# Source: {self.doc['url']}\n"
                  f"# Generated by {SCRIPT} on {TODAY}; do not edit by hand (re-run the script).\n")
        path.write_text(header + yaml.safe_dump(self.doc, sort_keys=False, allow_unicode=True, width=140), encoding="utf-8")
        n = sum(len(v) for v in self.doc["models"].values())
        print(f"{path.relative_to(ROOT).as_posix()}: {len(self.doc['models'])} models, {n} scores")


def split_setting(bench: str):
    """'MMLU (5-shot)' -> ('MMLU', '5-shot'); 'HumanEval pass@1' -> ('HumanEval', 'pass@1')."""
    bench = clean(bench)
    m = re.match(r"^(.*?)\s*\(([^()]*(?:shot|CoT|macro_avg)[^()]*)\)$", bench, re.I)
    if m:
        return m.group(1), m.group(2)
    m = re.match(r"^(.*?)\s+((?:pass|maj)@\d+)$", bench, re.I)
    if m:
        return m.group(1), m.group(2)
    return bench, None


def shots_metric(shots: str, metric: str):
    shots, metric = clean(shots), clean(metric)
    parts = ([f"{shots}-shot"] if shots and shots != "-" else []) + ([metric] if metric and metric != "-" else [])
    return ", ".join(parts) or None


def columns(head, names):
    """Map header cells to model names; returns [(column index, model)] for known columns only."""
    return [(i, names[clean(h)]) for i, h in enumerate(head) if clean(h) in names]


def load(url, name):
    return all_tables(fetch(url, name))


# ------------------------------------------------------------------ sources
def llama():
    base_url = "https://github.com/meta-llama/llama-models/blob/main/models/{}/MODEL_CARD.md"
    raw = "https://raw.githubusercontent.com/meta-llama/llama-models/main/models/{}/MODEL_CARD.md"
    names = {f"Llama 3{v} {s}{suf}": f"{'Meta-Llama-3' if v == '' else 'Llama-3' + v}-{s}{'-Instruct' if suf else ''}"
             for v in ("", ".1") for s in ("8B", "70B", "405B") for suf in ("", " Instruct")}
    # ---- 3.1
    ts = load(raw.format("llama3_1"), "meta-llama_llama3_1_MODEL_CARD.md")
    common = ["Meta internal evaluation library; settings = '# Shots' and 'Metric' columns of the card.",
              "Details: https://github.com/meta-llama/llama-models/blob/main/models/llama3_1/eval_details.md"]
    for key, heading, kind in (("llama31_pt", "Base pretrained models", "base"), ("llama31_it", "Instruction tuned models", "instruct")):
        d = Doc(key, f"Llama 3.1 model card - {'pre-trained' if kind == 'base' else 'instruction tuned'} models",
                base_url.format("llama3_1"), kind, list(common))
        t = table(ts, heading)
        cols = columns(t["rows"][0], names)
        if len(cols) != len(t["rows"][0]) - 4:
            raise SystemExit(f"Llama 3.1: unknown columns {t['rows'][0]}")
        for row in t["rows"][1:]:
            for i, n in cols:
                d.add(n, row[1], num(row[i]), shots_metric(row[2], row[3]))
        if kind == "instruct":
            d.doc["notes"].append("'MMLU (<language>)' rows: the card's multilingual table, 'MMLU (5-shot, macro_avg/acc)' per language.")
            t = table(ts, "Multilingual benchmarks")
            cols = columns(t["rows"][0], names)
            for row in t["rows"][1:]:
                bench, setting = split_setting(row[1])
                for i, n in cols:
                    d.add(n, f"{bench} ({clean(row[2])})", num(row[i]), setting)
        d.write()

    # ---- 3.2
    ts = load(raw.format("llama3_2"), "meta-llama_llama3_2_MODEL_CARD.md")
    d = Doc("llama32_pt", "Llama 3.2 model card - pre-trained models", base_url.format("llama3_2"), "base",
            ["Meta internal evaluation library; settings = '# Shots' and 'Metric' columns of the card.",
             "'Needle in Haystack' is left out: the card mixes percentages and fractions in that row."])
    t = table(ts, "Base Pretrained Models")
    cols = columns(t["rows"][0], {"Llama 3.2 1B": "Llama-3.2-1B", "Llama 3.2 3B": "Llama-3.2-3B", "Llama 3.1 8B": "Llama-3.1-8B"})
    for row in t["rows"][1:]:
        if clean(row[1]) == "Needle in Haystack":
            continue
        for i, n in cols:
            d.add(n, row[1], num(row[i]), shots_metric(row[2], row[3]))
    d.write()

    d = Doc("llama32_it", "Llama 3.2 model card - instruction tuned models", base_url.format("llama3_2"), "instruct",
            ["Meta internal evaluation library; settings = '# Shots' and 'Metric' columns of the card.",
             "bf16 checkpoints only; the quantized columns (Vanilla PTQ, SpinQuant, QLoRA) are left out.",
             "'Llama 3.1 8B' in these tables is the instruction tuned model.",
             "'MMLU (<language>)' rows: the card's multilingual table, 'MMLU (5-shot, macro_avg/acc)' per language."])
    it_names = {"Llama 3.2 1B bf16": "Llama-3.2-1B-Instruct", "Llama 3.2 3B bf16": "Llama-3.2-3B-Instruct",
                "Llama 3.2 1B": "Llama-3.2-1B-Instruct", "Llama 3.2 3B": "Llama-3.2-3B-Instruct", "Llama 3.1 8B": "Llama-3.1-8B-Instruct"}
    t = table(ts, "Instruction Tuned Models")
    cols = columns(t["rows"][0], it_names)
    for row in t["rows"][1:]:
        for i, n in cols:
            d.add(n, row[2], num(row[i]), shots_metric(row[3], row[4]))
    t = table(ts, "Multilingual Benchmarks")
    cols = columns(t["rows"][0], it_names)
    bench = setting = None
    for row in t["rows"][1:]:
        if clean(row[1]):
            bench, setting = split_setting(row[1])
        for i, n in cols:
            d.add(n, f"{bench} ({clean(row[2])})", num(row[i]), setting)
    d.write()

    # ---- 3.3
    ts = load(raw.format("llama3_3"), "meta-llama_llama3_3_MODEL_CARD.md")
    d = Doc("llama33_it", "Llama 3.3 model card - instruction tuned models", base_url.format("llama3_3"), "instruct",
            ["Meta internal evaluation library; settings = '# Shots' and 'Metric' columns of the card (IFEval: none stated)."])
    t = table(ts, "", first_cell_re=r"Llama-3\.3 70B Instruct")
    cols = columns(t["rows"][0], {**names, "Llama-3.3 70B Instruct": "Llama-3.3-70B-Instruct"})
    if len(cols) != len(t["rows"][0]) - 4:
        raise SystemExit(f"Llama 3.3: unknown columns {t['rows'][0]}")
    for row in t["rows"][1:]:
        for i, n in cols:
            d.add(n, row[1], num(row[i]), shots_metric(row[2], row[3]))
    d.write()


def olmo2():
    url = "https://huggingface.co/allenai/OLMo-2-1124-7B"
    ts = load("https://huggingface.co/allenai/OLMo-2-1124-7B/raw/main/README.md", "allenai_OLMo-2-1124-7B.md")
    # the 13B card carries the same table; it is read only to check that
    ts13 = load("https://huggingface.co/allenai/OLMo-2-1124-13B/raw/main/README.md", "allenai_OLMo-2-1124-13B.md")
    t = table(ts, "^Evaluation$")
    if table(ts13, "^Evaluation$")["rows"] != t["rows"]:
        print("  ! OLMo 2: the 7B and 13B cards' tables differ; using the 7B card")
    names = {"Llama-2-13B": "Llama-2-13b-hf", "Mistral-7B-v0.3": "Mistral-7B-v0.3", "Llama-3.1-8B": "Llama-3.1-8B",
             "Mistral-Nemo-12B": "Mistral-Nemo-Base-2407", "Qwen-2.5-7B": "Qwen2.5-7B", "Gemma-2-9B": "gemma-2-9b",
             "Qwen-2.5-14B": "Qwen2.5-14B", "StableLM-2-12B": "stablelm-2-12b", "Zamba-2-7B": "Zamba2-7B", "Amber-7B": "Amber",
             "OLMo-7B": "OLMo-7B-hf", "MAP-Neo-7B": "neo_7b", "OLMo-0424-7B": "OLMo-1.7-7B-hf", "DCLM-7B": "DCLM-7B",
             "OLMo-2-1124-7B": "OLMo-2-1124-7B", "OLMo-2-1124-13B": "OLMo-2-1124-13B"}
    d = Doc("olmo2_base", "OLMo 2 model card - base models", url, "base",
            ["Base models as compared on the OLMo 2 7B / 13B cards (identical tables); column names kept as in the card.",
             "The card states no shot counts or metrics (evaluation code: https://github.com/allenai/OLMo-Eval), so no evalkit mappings.",
             "'Average' and 'Train FLOPs' columns are left out.",
             "Names: Amber-7B = LLM360/Amber, MAP-Neo-7B = m-a-p/neo_7b, OLMo-0424-7B = allenai/OLMo-1.7-7B-hf, OLMo-7B = allenai/OLMo-7B-hf."])
    head = [clean(h) for h in t["rows"][0]]
    for row in t["rows"][1:]:
        if len(row) != len(head):
            continue
        model = names.get(clean(row[0]))
        if not model:
            raise SystemExit(f"OLMo 2: unknown model {row[0]!r}")
        for h, v in zip(head[1:], row[1:]):
            if h not in ("Train FLOPs", "Average"):
                d.add(model, h, num(v))
    d.write()


def smollm2():
    names = {"SmolLM2-1.7B": "SmolLM2-1.7B", "Llama-1B": "Llama-3.2-1B", "Qwen2.5-1.5B": "Qwen2.5-1.5B", "SmolLM1-1.7B": "SmolLM-1.7B",
             "SmolLM2-360M": "SmolLM2-360M", "Qwen2.5-0.5B": "Qwen2.5-0.5B", "SmolLM-360M": "SmolLM-360M",
             "SmolLM2-135M-8k": "SmolLM2-135M", "SmolLM-135M": "SmolLM-135M"}
    names.update({f"{k}-Instruct": f"{v}-Instruct" for k, v in names.items()})
    names["SmolLM2-135M-Instruct"] = "SmolLM2-135M-Instruct"  # the instruct table drops the '-8k'
    note = ("The cards: 'All evaluations are zero-shot unless stated otherwise, and we use lighteval'; "
            "setting = the shots in the benchmark name, else 0-shot.")
    docs = {"base": Doc("smollm2_base", "SmolLM2 model cards - base models", "https://huggingface.co/HuggingFaceTB/SmolLM2-1.7B", "base",
                        [note, "Combined from the SmolLM2-1.7B, -360M and -135M cards; 'Llama-1B' = Llama-3.2-1B, "
                               "'SmolLM2-135M-8k' = SmolLM2-135M, 'SmolLM1' = SmolLM."]),
            "instruct": Doc("smollm2_instruct", "SmolLM2 model cards - instruction models", "https://huggingface.co/HuggingFaceTB/SmolLM2-1.7B-Instruct",
                            "instruct", [note, "Combined from the SmolLM2-1.7B, -360M and -135M cards; 'Llama-1B-Instruct' = Llama-3.2-1B-Instruct; "
                                               "MT-Bench (1-10 rating) left out."])}
    for size in ("1.7B", "360M", "135M"):
        ts = load(f"https://huggingface.co/HuggingFaceTB/SmolLM2-{size}/raw/main/README.md", f"HuggingFaceTB_SmolLM2-{size}.md")
        for heading, kind in ((r"^Base pre-?trained model", "base"), (r"^Instruction model", "instruct")):
            t = table(ts, heading)
            head = [clean(h) for h in t["rows"][0]]
            for h in head[1:]:
                if h not in names:
                    raise SystemExit(f"SmolLM2: unknown column {h!r}")
            for row in t["rows"][1:]:
                bench, setting = split_setting(row[0])
                for h, v in zip(head[1:], row[1:]):
                    docs[kind].add(names[h], bench, num(v), setting or "0-shot")
    for d in docs.values():
        d.write()


def phi():
    # ---- phi-4
    url = "https://huggingface.co/microsoft/phi-4"
    ts = load("https://huggingface.co/microsoft/phi-4/raw/main/README.md", "microsoft_phi-4.md")
    t = table(ts, "Model Quality")
    names = {"phi-4 (14B)": "phi-4", "phi-3 (14B)": "Phi-3-medium-14B-instruct", "Qwen 2.5 (14B instruct)": "Qwen2.5-14B-Instruct",
             "GPT-4o-mini": "GPT-4o-mini", "Llama-3.3 (70B instruct)": "Llama-3.3-70B-Instruct", "Qwen 2.5 (72B instruct)": "Qwen2.5-72B-Instruct",
             "GPT-4o": "GPT-4o"}
    d = Doc("phi4", "phi-4 model card - model quality", url, "instruct",
            ["Microsoft's comparison on OpenAI's simple-evals; the card states no shot counts, so no evalkit mappings.",
             "'phi-3 (14B)' in the card is kept as Phi-3-medium-14B-instruct (the card does not say which Phi-3-medium checkpoint).",
             "Llama-3.3-70B-Instruct MATH and HumanEval carry the card's footnote: lower than Meta's own numbers because "
             "simple-evals has a strict formatting requirement."])
    cols = columns(t["rows"][0], names)
    if len(cols) != len(t["rows"][0]) - 2:
        raise SystemExit(f"phi-4: unknown columns in {t['rows'][0]}")
    for row in t["rows"][1:]:
        for i, n in cols:
            d.add(n, row[1], num(row[i]))
    d.write()

    # ---- Phi-3.5-mini-instruct
    url = "https://huggingface.co/microsoft/Phi-3.5-mini-instruct"
    ts = load("https://huggingface.co/microsoft/Phi-3.5-mini-instruct/raw/main/README.md", "microsoft_Phi-3.5-mini-instruct.md")
    names = {"Phi-3.5 Mini-Ins": "Phi-3.5-mini-instruct", "Phi-3.5-mini-instruct": "Phi-3.5-mini-instruct",
             "Phi-3.0-Mini-128k-Instruct (June2024)": "Phi-3-mini-128k-instruct",
             "Mistral-7B-Instruct-v0.3": "Mistral-7B-Instruct-v0.3", "Mistral-7B-instruct-v0.3": "Mistral-7B-Instruct-v0.3",
             "Mistral-Nemo-12B-Ins-2407": "Mistral-Nemo-Instruct-2407", "Mistral-Nemo-12B-instruct-2407": "Mistral-Nemo-Instruct-2407",
             "Llama-3.1-8B-Ins": "Llama-3.1-8B-Instruct", "Llama-3.1-8B-instruct": "Llama-3.1-8B-Instruct",
             "Gemma-2-9B-Ins": "gemma-2-9b-it", "Gemini 1.5 Flash": "Gemini 1.5 Flash", "Gemini-1.5-Flash": "Gemini 1.5 Flash",
             "GPT-4o-mini-2024-07-18 (Chat)": "GPT-4o-mini-2024-07-18"}
    d = Doc("phi35_mini", "Phi-3.5-mini-instruct model card - benchmarks", url, "instruct",
            ["Main 'Benchmarks' table; setting = the shots in the benchmark name (none stated: no setting).",
             "Also the first 'Multilingual' and 'Long Context' summary tables, for benchmarks not already in the main table "
             "(the main table wins where both list a benchmark).",
             "Left out: category averages, RULER / RepoQA tables (no benchmark name in the table), per-language breakdowns, "
             "Korean appendix."])
    t = table(ts, "^Benchmarks$")
    cols = columns(t["rows"][0], names)
    if len(cols) != len(t["rows"][0]) - 2:
        raise SystemExit(f"Phi-3.5: unknown columns in {t['rows'][0]}")
    for row in t["rows"][1:]:
        bench, setting = split_setting(row[1])
        for i, n in cols:
            d.add(n, bench, num(row[i]), setting)
    for heading in ("^Multilingual$", "^Long Context$"):
        t = table(ts, heading)
        cols = columns(t["rows"][0], names)
        if len(cols) != len(t["rows"][0]) - 1:
            raise SystemExit(f"Phi-3.5: unknown columns in {t['rows'][0]}")
        for row in t["rows"][1:]:
            bench, setting = split_setting(row[0])
            if d.has(bench):
                continue
            for i, n in cols:
                d.add(n, bench, num(row[i]), setting)
    d.write()


def gemma2():
    url = "https://huggingface.co/google/gemma-2-2b"
    ts = load(url, "google_gemma-2-2b.html")
    t = table(ts, "Benchmark Results")
    names = {"Gemma 2 PT 2B": "gemma-2-2b", "Gemma 2 PT 9B": "gemma-2-9b", "Gemma 2 PT 27B": "gemma-2-27b"}
    d = Doc("gemma2_pt", "Gemma 2 model card - pre-trained models", url, "base",
            ["Pre-trained checkpoints; setting = the card's Metric column ('BIG-Bench' is kept as named in the card).",
             "The gemma-2-2b page is used because it lists all three sizes (the gemma-2-9b page only 9B / 27B, same values).",
             "The instruction-tuned tables on the Gemma 2 pages are safety benchmarks (toxicity, bias), left out."])
    cols = columns(t["rows"][0], names)
    if len(cols) != 3:
        raise SystemExit(f"Gemma 2: columns {t['rows'][0]}")
    for row in t["rows"][1:]:
        for i, n in cols:
            d.add(n, row[0], num(row[i]), clean(row[1]) or None)
    d.write()
    # cross-check against the 9B page
    t9 = table(load("https://huggingface.co/google/gemma-2-9b", "google_gemma-2-9b.html"), "Benchmark Results")
    for row in t9["rows"][1:]:
        b = clean(row[0])
        if b in d.doc["models"].get("gemma-2-9b", {}) and num(row[2]) != d.doc["models"]["gemma-2-9b"][b]:
            print(f"  ! Gemma 2: 9B page differs for {b}")


def mistral():
    # ---- Ministral
    url = "https://huggingface.co/mistralai/Ministral-8B-Instruct-2410"
    ts = load("https://huggingface.co/mistralai/Ministral-8B-Instruct-2410/raw/main/README.md", "mistralai_Ministral-8B-Instruct-2410.md")
    names = {"Mistral 7B Base": "Mistral-7B-v0.3", "Llama 3.1 8B Base": "Llama-3.1-8B", "Ministral 8B Base": "Ministral-8B-Base",
             "Gemma 2 2B Base": "gemma-2-2b", "Gemma 2 2B": "gemma-2-2b", "Llama 3.2 3B Base": "Llama-3.2-3B", "Llama 3.2 3B": "Llama-3.2-3B",
             "Ministral 3B Base": "Ministral-3B-Base", "Ministral 3B": "Ministral-3B-Base",
             "Mistral 7B Instruct v0.3": "Mistral-7B-Instruct-v0.3", "Llama 3.1 8B Instruct": "Llama-3.1-8B-Instruct",
             "Gemma 2 9B Instruct": "gemma-2-9b-it", "Ministral 8B Instruct": "Ministral-8B-Instruct-2410",
             "Gemma 2 2B Instruct": "gemma-2-2b-it", "Llama 3.2 3B Instruct": "Llama-3.2-3B-Instruct",
             "Ministral 3B Instruct": "Ministral-3B-Instruct"}
    common = ["Mistral's comparison; the card states no shot counts (only pass@1 / maj@k in the column names), so no evalkit mappings.",
              "Ministral 8B Base / Ministral 3B have no public Hugging Face repo; 'Mistral 7B Base' is assumed to be Mistral-7B-v0.3 "
              "(the instruct comparison is v0.3)."]
    for key, heading, kind in (("ministral_base", "^Base Models$", "base"), ("ministral_it", "^Instruct Models$", "instruct")):
        d = Doc(key, f"Ministral model card - {'base' if kind == 'base' else 'instruct'} models", url, kind,
                common + (["MT-Bench (1-10 rating) and the internal function-calling bench are left out."] if kind == "instruct" else []))
        head = None
        for t in [t for t in ts if re.search(heading, t["heading"])]:
            for row in t["rows"]:
                if clean(row[0]) == "Model":
                    head = [split_setting(h) for h in row]
                    continue
                if not clean(row[0]):
                    continue
                model = names.get(clean(row[0]))
                if not model:
                    raise SystemExit(f"Ministral: unknown model {row[0]!r}")
                for (bench, setting), v in zip(head[1:], row[1:]):
                    d.add(model, bench, num(v), setting)
        d.write()

    # ---- Mistral Small 3 (24B, 2501)
    url = "https://huggingface.co/mistralai/Mistral-Small-24B-Base-2501"
    ts = load("https://huggingface.co/mistralai/Mistral-Small-24B-Base-2501/raw/main/README.md", "mistralai_Mistral-Small-24B-Base-2501.md")
    d = Doc("mistral_small3_base", "Mistral-Small-24B-Base-2501 model card", url, "base",
            ["Setting = the card's Metric column.", "The card lists TriviaQA twice with different values; both are left out."])
    for t in [t for t in ts if t["heading"] == "Benchmark Results"]:
        for row in t["rows"][1:]:
            d.add("Mistral-Small-24B-Base-2501", row[0], num(row[2]), clean(row[1]) if clean(row[1]) not in ("", "-") else None)
    d.write()

    url = "https://huggingface.co/mistralai/Mistral-Small-24B-Instruct-2501"
    ts = load("https://huggingface.co/mistralai/Mistral-Small-24B-Instruct-2501/raw/main/README.md", "mistralai_Mistral-Small-24B-Instruct-2501.md")
    names = {"mistral-small-24B-instruct-2501": "Mistral-Small-24B-Instruct-2501", "gemma-2b-27b": "gemma-2-27b-it",
             "llama-3.3-70b": "Llama-3.3-70B-Instruct", "qwen2.5-32b": "Qwen2.5-32B-Instruct",
             "gpt-4o-mini-2024-07-18": "GPT-4o-mini-2024-07-18"}
    d = Doc("mistral_small3_it", "Mistral-Small-24B-Instruct-2501 model card - publicly accessible benchmarks", url, "instruct",
            ["Benchmark names as in the card (they encode the setting, e.g. mmlu_pro_5shot_cot_instruct); no evalkit mappings.",
             "Rows the card gives as fractions (all cells <= 1) are scaled to percent; the card's digits are kept.",
             "'gemma-2b-27b' in the card is read as gemma-2-27b-it; the comparison models are instruct models.",
             "Human-evaluation win rates and mtbench_dev (1-10 rating) are left out."])
    for t in [t for t in ts if t["heading"] == "Publicly accesible benchmarks"]:
        cols = columns(t["rows"][0], names)
        if len(cols) != len(t["rows"][0]) - 1:
            raise SystemExit(f"Mistral Small: unknown columns {t['rows'][0]}")
        for row in t["rows"][1:]:
            if re.search(r"mt-?bench", row[0], re.I):
                continue
            cells = [clean(row[i]) for i, _ in cols]
            frac = all(re.fullmatch(r"0?\.\d+|1(\.0+)?", c) for c in cells)
            for (i, n), c in zip(cols, cells):
                v = num(c)
                if frac and v is not None:
                    digits = max(len(c.split(".")[1]) - 2, 0) if "." in c else 0
                    v = round(v * 100, digits)
                d.add(n, row[0], v)
    d.write()


def main():
    if "--dump" in sys.argv:
        dump(sys.argv[sys.argv.index("--dump") + 1])
        return
    llama()
    olmo2()
    smollm2()
    phi()
    gemma2()
    mistral()


if __name__ == "__main__":
    main()
