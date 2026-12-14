"""Build reference-score tables (references/*.yaml) from official model cards.

Every number is read from the vendor's own table (Hugging Face model card or the vendor's paper),
never typed by hand. Downloads are cached in runtime/references/cards/. Re-run to refresh:

    python scripts/build-reference-tables.py            # writes references/*.yaml
    then: Reference scores page -> Sources -> "Re-import" (or restart the server)

Tables whose cells are not 0-100 scores (Elo / ratings, percentiles, bits-per-byte, edit distance,
"a/b" pairs) are skipped. Values keep the card's rounding.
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

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "runtime" / "references" / "cards"
OUT = ROOT / "references"
TODAY = dt.date.today().isoformat()
SKIP_BENCH = re.compile(r"BPB|Rating|\bElo\b|ELO|Percentile|edit distance|lower is better|CFEval|FLEURS|CoVoST|COCOcap|Codeforces$|"
                        r"Codeforces \(|Codeforces-Div|GDPval", re.I)
CLOSED = re.compile(r"GPT|Claude|Opus|Gemini|\bo1\b|o1-|\bo3\b|o4-mini|O4|OpenAI", re.I)


def fetch(url: str, name: str) -> str:
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / name
    if not path.exists() or "--refresh" in sys.argv:
        req = urllib.request.Request(url, headers={"User-Agent": "eval-dashboard"})
        path.write_bytes(urllib.request.urlopen(req, timeout=90).read())
    return path.read_text(encoding="utf-8", errors="replace")


# ------------------------------------------------------------------ table parsing
class _Html(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables, self.heading, self.htext, self.inh, self.row, self.cell = [], "", "", False, None, None

    def handle_starttag(self, t, a):
        if t in ("h1", "h2", "h3", "h4"):
            self.inh, self.htext = True, ""
        elif t == "table":
            self.tables.append({"heading": self.heading, "rows": []})
        elif t == "tr":
            self.row = []
        elif t in ("td", "th"):
            self.cell = ""
            span = int(dict(a).get("colspan") or 1)
            self._span = span

    def handle_endtag(self, t):
        if t in ("h1", "h2", "h3", "h4"):
            self.inh, self.heading = False, self.htext.strip()
        elif t in ("td", "th") and self.row is not None and self.cell is not None:
            self.row.append(re.sub(r"\s+", " ", self.cell).strip())
            self.row.extend([""] * (getattr(self, "_span", 1) - 1))
            self.cell = None
        elif t == "tr" and self.row is not None and self.tables:
            self.tables[-1]["rows"].append(self.row)
            self.row = None

    def handle_data(self, d):
        if self.inh:
            self.htext += d
        if self.cell is not None:
            self.cell += d


def tables_from(text: str, is_html: bool) -> list[dict]:
    if is_html:
        p = _Html()
        p.feed(text)
        return p.tables
    tables, heading, cur = [], "", None
    for line in text.splitlines():
        if line.startswith("#"):
            heading = line.strip("# ").strip()
        if line.lstrip().startswith("|"):
            if cur is None:
                cur = {"heading": heading, "rows": []}
                tables.append(cur)
            if re.match(r"^\s*\|[\s:|-]+\|\s*$", line):
                continue
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            cur["rows"].append([html.unescape(re.sub(r"<[^>]+>", "", c)) for c in cells])
        else:
            cur = None
    return tables


def table(tables, heading_re: str, index: int = 0) -> dict:
    found = [t for t in tables if re.search(heading_re, t["heading"], re.I)]
    if len(found) <= index:
        raise SystemExit(f"table '{heading_re}' not found; headings: {[t['heading'] for t in tables]}")
    return found[index]


def num(cell: str):
    c = re.sub(r"[*%#$^]|<[^>]+>", "", cell or "").strip()
    if not c or "/" in c or c in ("-", "–"):
        return None
    try:
        v = float(c)
    except ValueError:
        return None
    return v if 0 <= v <= 100 else None


def clean(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[*]", "", s)).strip()


# ------------------------------------------------------------------ building
class Doc:
    def __init__(self, key, title, url, kind, notes):
        self.key, self.doc = key, {"id": key, "title": title, "url": url, "source": f"{title} ({url})", "model_kind": kind,
                                   "verified": f"{TODAY}: extracted automatically from {url}", "notes": notes,
                                   "benchmarks": {}, "models": {}, "model_info": {}}

    def add(self, model, bench, value, setting=None, info=None):
        if value is None or SKIP_BENCH.search(bench):
            return
        model = canonical(model)
        b = self.doc["benchmarks"].setdefault(bench, {})
        if setting and not b.get("setting"):
            b["setting"] = setting
        b.update(MAPPINGS.get(bench, {}) if not b.get("evalkit") else {})
        rule = SETTING_MAPPINGS.get(bench)
        if rule and not b.get("evalkit") and re.search(rule[0], str(b.get("setting") or "")):
            b.update(rule[1])
        self.doc["models"].setdefault(model, {})[bench] = value
        mi = self.doc["model_info"].setdefault(model, {})
        if CLOSED.search(model) and not model.lower().startswith("gpt-oss"):
            mi.setdefault("family", "Closed (API)")
        mi.update(info or {})

    def write(self):
        OUT.mkdir(exist_ok=True)
        self.doc["model_info"] = {k: v for k, v in self.doc["model_info"].items() if v}
        path = OUT / f"{self.key}.yaml"
        header = (f"# Published scores: {self.doc['title']}\n# Source: {self.doc['url']}\n"
                  f"# Generated by scripts/build-reference-tables.py on {TODAY}; do not edit by hand (re-run the script).\n")
        path.write_text(header + yaml.safe_dump(self.doc, sort_keys=False, allow_unicode=True, width=140), encoding="utf-8")
        n = sum(len(v) for v in self.doc["models"].values())
        print(f"{path.relative_to(ROOT)}: {len(self.doc['models'])} models, {n} scores")


# Same model, different spellings across cards -> one name.
RENAMES = [(r"^Deepseek-", "DeepSeek-"), (r"^Gemini2\.5", "Gemini-2.5"), (r"^Claude4 Opus", "Claude Opus 4"), (r"^OpenAI O3$", "OpenAI o3"),
           (r"^OpenAI O4-mini$", "OpenAI o4-mini"), (r"\s+(Non-?thinking|Thinking)$", lambda m: f" ({m.group(1).lower().replace('nonthinking', 'non-thinking')})")]


def canonical(name: str) -> str:
    for pat, rep in RENAMES:
        name = re.sub(pat, rep, name, flags=re.I)
    return name.replace("Gemini-2.5-Flash (", "Gemini-2.5-Flash (")


# Benchmarks with an unambiguous lm-eval counterpart in eval_project (same task, metric and shots
# as commonly reported). Vendors' prompts can still differ; the page shows the setting.
MAPPINGS = {
    "MMLU": {"evalkit": [{"entry": "mmlu", "metric": "acc", "filter": "none"}]},
    "HellaSwag": {"evalkit": [{"tasks": "hellaswag", "metric": "acc_norm", "filter": "none"}]},
    "ARC-c": {"evalkit": [{"tasks": "arc_challenge", "metric": "acc_norm", "filter": "none"}]},
    "ARC-Challenge": {"evalkit": [{"tasks": "arc_challenge", "metric": "acc_norm", "filter": "none"}]},
    "WinoGrande": {"evalkit": [{"tasks": "winogrande", "metric": "acc", "filter": "none"}]},
}

# Code benchmarks: mapped only when the published setting matches the lm-eval task (HumanEval 0-shot,
# MBPP 3-shot). The instruct-prompt variants are alternatives for chat-model evaluations.
_HE = {"evalkit": [{"entry": "humaneval", "metric": "pass@1", "filter": "create_test"}],
       "evalkit_alt": [[{"entry": "humaneval_instruct", "metric": "pass@1", "filter": "create_test"}]]}
_MB = {"evalkit": [{"entry": "mbpp", "metric": "pass@1", "filter": "none"}],
       "evalkit_alt": [[{"entry": "mbpp_instruct", "metric": "pass@1", "filter": "extract_code"}]]}
SETTING_MAPPINGS = {"HumanEval": (r"^0-shot", _HE), "HumanEval (Pass@1)": (r"^0-shot", _HE),
                    "MBPP": (r"^3-shot", _MB), "MBPP (Pass@1)": (r"^3-shot", _MB)}


def rows_by_columns(t, models, first_value_col, bench_col=0, setting_col=None, header_rows=1, skip_re=None):
    """Rows like  bench | [setting] | v1 | v2 ...  (extra leading category cells allowed)."""
    n = len(models)
    for row in t["rows"][header_rows:]:
        if len(row) < n + 1:
            continue
        vals = row[-n:]
        lead = row[:-n]
        bench = clean(lead[bench_col - len(lead)] if bench_col < 0 else lead[min(bench_col, len(lead) - 1)])
        if setting_col is not None:
            setting = clean(lead[-1])
            bench = clean(lead[-2]) if len(lead) >= 2 else bench
        else:
            setting = None
        if not bench or (skip_re and re.search(skip_re, bench)):
            continue
        yield bench, setting, [num(v) for v in vals]


def main():
    # -------- Gemma 3 (pre-trained) --------------------------------------------------------
    url = "https://huggingface.co/google/gemma-3-27b-pt"
    ts = tables_from(fetch(url, "google_gemma-3-27b-pt.html"), True)
    d = Doc("gemma3_pt", "Gemma 3 model card - pre-trained models", url, "base",
            ["Pre-trained (PT) checkpoints; settings as in the card's Metric column."])
    sizes = {"1B": 1.0, "4B": 4.3, "12B": 12.2, "27B": 27.4}
    for heading in ("Reasoning and factuality", "STEM and code", "Multilingual"):
        t = table(ts, heading)
        head = t["rows"][0]
        mcols = [h for h in head if h.startswith("Gemma 3 PT")]
        has_setting = head[1] == "Metric"
        for row in t["rows"][1:]:
            bench, setting = clean(row[0]), (clean(row[1]) if has_setting else None)
            for h, v in zip(mcols, row[-len(mcols):]):
                s = h.split()[-1]
                d.add(f"gemma-3-{s.lower()}-pt", bench, num(v), setting, {"size_b": sizes[s], "kind": "base", "hf_id": f"google/gemma-3-{s.lower()}-pt"})
    d.write()

    # -------- Gemma 3n ------------------------------------------------------------------------
    url = "https://huggingface.co/google/gemma-3n-E4B-it"
    ts = tables_from(fetch(url, "google_gemma-3n-E4B-it.html"), True)
    d = Doc("gemma3n", "Gemma 3n model card", url, "mixed",
            ["E2B / E4B = about 2B / 4B effective parameters (more with per-layer embeddings).",
             "Reasoning and factuality: pre-trained (PT); the other tables: instruction-tuned (IT)."])
    for heading in ("Reasoning and factuality", "Multilingual", "STEM and code", "Additional benchmarks"):
        t = table(ts, heading)
        head = t["rows"][0]
        for row in t["rows"][1:]:
            bench, setting = clean(row[0]), clean(row[2])
            for h, v in zip(head[3:], row[3:]):
                e, kind = h.split()[0], ("base" if "PT" in h else "instruct")
                name = f"gemma-3n-{e}" + ("" if kind == "base" else "-it")
                d.add(name, bench, num(v), setting, {"size_b": {"E2B": 2.0, "E4B": 4.0}[e], "kind": kind, "hf_id": f"google/{name}"})
    d.write()

    # -------- Gemma 4 -------------------------------------------------------------------------
    url = "https://huggingface.co/google/gemma-4-31B-it"
    ts = tables_from(fetch("https://huggingface.co/google/gemma-4-31B-it/raw/main/README.md", "google_gemma-4-31B-it.md"), False)
    t = table(ts, "Benchmark Results")
    names = {"Gemma 4 31B": ("gemma-4-31B-it", 30.7, None), "Gemma 4 26B A4B": ("gemma-4-26B-A4B-it", 25.2, 3.8),
             "Gemma 4 12B Unified": ("gemma-4-12B-it", 11.95, None), "Gemma 4 E4B": ("gemma-4-E4B-it", 4.5, None),
             "Gemma 4 E2B": ("gemma-4-E2B-it", 2.3, None), "Gemma 3 27B (no think)": ("gemma-3-27b-it", 27.4, None)}
    head = [clean(h) for h in t["rows"][0]]
    d = Doc("gemma4", "Gemma 4 model card - benchmark results", url, "instruct",
            ["Instruction-tuned models as reported on the Gemma 4 card (Gemma 3 27B without thinking for comparison).",
             "Vision / audio rows are kept only when they are 0-100 scores."])
    cols = [h for h in head if h in names]
    for row in t["rows"][1:]:
        bench = clean(row[0])
        if len(row) < len(cols) + 1:
            continue
        for h, v in zip(cols, row[-len(cols):]):
            n, size, active = names[h]
            d.add(n, bench, num(v), None, {"size_b": size, **({"active_b": active} if active else {}), "kind": "instruct", "hf_id": f"google/{n}"})
    d.write()

    # -------- Llama 4 -------------------------------------------------------------------------
    url = "https://huggingface.co/meta-llama/Llama-4-Scout-17B-16E-Instruct"
    ts = tables_from(fetch(url, "meta-llama_Llama-4-Scout-17B-16E-Instruct.html"), True)
    for key, heading, names, kind in (
        ("llama4_pt", "Pre-trained models", [("Llama-3.1-70B", 70.6, None), ("Llama-3.1-405B", 405.9, None),
                                            ("Llama-4-Scout-17B-16E", 109, 17), ("Llama-4-Maverick-17B-128E", 400, 17)], "base"),
        ("llama4_it", "Instruction tuned models", [("Llama-3.3-70B-Instruct", 70.6, None), ("Llama-3.1-405B-Instruct", 405.9, None),
                                                  ("Llama-4-Scout-17B-16E-Instruct", 109, 17), ("Llama-4-Maverick-17B-128E-Instruct", 400, 17)], "instruct"),
    ):
        t = table(ts, heading)
        d = Doc(key, f"Llama 4 model card - {heading.lower()}", url, kind,
                ["Rows with merged cells (no multimodal support, MTOB pairs) are skipped.", "Setting = shots / metric as in the card."])
        for row in t["rows"]:
            if len(row) != 8:
                continue
            bench, shots, metric = clean(row[1]), clean(row[2]), clean(row[3])
            vals = [num(v) for v in row[4:]]
            if not bench or bench == "Benchmark" or any(v is None for v in vals):
                continue
            for (n, size, active), v in zip(names, vals):
                d.add(n, bench, v, f"{shots}-shot, {metric}" if shots not in ("", "-") else metric,
                      {"size_b": size, **({"active_b": active} if active else {}), "kind": kind, "hf_id": f"meta-llama/{n}"})
        d.write()

    # -------- gpt-oss -------------------------------------------------------------------------
    url = "https://arxiv.org/abs/2508.10925"
    ts = tables_from(fetch("https://arxiv.org/html/2508.10925", "gpt-oss-arxiv.html"), True)
    t = table(ts, "Full Evaluations")
    d = Doc("gpt_oss", "gpt-oss-120b & gpt-oss-20b model card (OpenAI)", url, "instruct",
            ["Each model at low / medium / high reasoning effort.", "Section 2.6.4 'Full Evaluations'; Elo rows skipped."])
    efforts = ["low", "medium", "high"]
    section_ok = True
    for row in t["rows"]:
        if row and row[0].startswith("Benchmark"):
            section_ok = "Elo" not in row[0]
            continue
        if not section_ok or len(row) != 7:
            continue
        bench = clean(row[0])
        for i, v in enumerate(row[1:]):
            m = "gpt-oss-120b" if i < 3 else "gpt-oss-20b"
            d.add(f"{m} ({efforts[i % 3]})", bench, num(v), None,
                  {"size_b": 116.8 if "120" in m else 20.9, "active_b": 5.1 if "120" in m else 3.6, "kind": "instruct", "hf_id": f"openai/{m}"})
    d.write()

    # -------- DeepSeek ------------------------------------------------------------------------
    def md(repo):
        return tables_from(fetch(f"https://huggingface.co/{repo}/raw/main/README.md", repo.replace("/", "_") + ".md"), False)

    ts = md("deepseek-ai/DeepSeek-V3")
    t = table(ts, r"^Standard Benchmarks$")
    names = [("DeepSeek-V2-Base", 236, 21), ("Qwen2.5-72B", 72.7, None), ("Llama-3.1-405B", 405.9, None), ("DeepSeek-V3-Base", 671, 37)]
    d = Doc("deepseek_v3_base", "DeepSeek-V3 report - base models", "https://huggingface.co/deepseek-ai/DeepSeek-V3", "base", ["Base models, DeepSeek's internal evaluation framework."])
    for row in t["rows"][1:]:
        vals, lead = row[-4:], row[:-4]
        if len(lead) < 2 or clean(lead[-2]).startswith("#") or clean(lead[-2]) == "Architecture":
            continue
        bench, shots = clean(lead[-2]), clean(lead[-1])
        for (n, size, active), v in zip(names, vals):
            d.add(n, bench, num(v), shots, {"size_b": size, **({"active_b": active} if active else {}), "kind": "base"})
    d.write()

    t = table(ts, r"Models larger than 67B")
    names = [("DeepSeek-V2-0506", 236, 21), ("DeepSeek-V2.5-0905", 236, 21), ("Qwen2.5-72B-Instruct", 72.7, None),
             ("Llama-3.1-405B-Instruct", 405.9, None), ("Claude-3.5-Sonnet-1022", None, None), ("GPT-4o-0513", None, None), ("DeepSeek-V3", 671, 37)]
    d = Doc("deepseek_v3_chat", "DeepSeek-V3 report - chat models", "https://huggingface.co/deepseek-ai/DeepSeek-V3", "instruct", ["Chat models; metric in the benchmark name."])
    for row in t["rows"][1:]:
        vals, lead = row[-7:], row[:-7]
        bench = clean(lead[-1]) if lead else ""
        if not bench or bench.startswith("#") or bench == "Architecture":
            continue
        for (n, size, active), v in zip(names, vals):
            d.add(n, bench, num(v), None, {**({"size_b": size} if size else {}), **({"active_b": active} if active else {}), "kind": "instruct"})
    d.write()

    ts = md("deepseek-ai/DeepSeek-R1")
    t = table(ts, "DeepSeek-R1-Evaluation")
    names = [("Claude-3.5-Sonnet-1022", None, None), ("GPT-4o-0513", None, None), ("DeepSeek-V3", 671, 37), ("OpenAI o1-mini", None, None),
             ("OpenAI o1-1217", None, None), ("DeepSeek-R1", 671, 37)]
    d = Doc("deepseek_r1", "DeepSeek-R1 model card", "https://huggingface.co/deepseek-ai/DeepSeek-R1", "instruct",
            ["R1 evaluation table plus the distilled models table (pass@1 unless stated)."])
    for row in t["rows"][1:]:
        vals, lead = row[-6:], row[:-6]
        bench = clean(lead[-1]) if lead else ""
        if not bench or bench.startswith("#") or bench == "Architecture":
            continue
        for (n, size, active), v in zip(names, vals):
            d.add(n, bench, num(v), None, {**({"size_b": size} if size else {}), **({"active_b": active} if active else {}), "kind": "instruct"})
    t = table(ts, "Distilled Model Evaluation")
    head = [clean(h) for h in t["rows"][0]]
    for row in t["rows"][1:]:
        model = clean(row[0])
        for h, v in zip(head[1:], row[1:]):
            d.add(model, h, num(v), None, {"kind": "instruct", **({"hf_id": f"deepseek-ai/{model}"} if model.startswith("DeepSeek") else {})})
    d.write()

    ts = md("deepseek-ai/DeepSeek-V3.1")
    t = table(ts, "Evaluation")
    names = ["DeepSeek-V3.1 (non-thinking)", "DeepSeek-V3-0324", "DeepSeek-V3.1 (thinking)", "DeepSeek-R1-0528"]
    d = Doc("deepseek_v31", "DeepSeek-V3.1 model card", "https://huggingface.co/deepseek-ai/DeepSeek-V3.1", "instruct", ["Thinking and non-thinking modes of V3.1."])
    for row in t["rows"][1:]:
        if len(row) < 5:
            continue
        bench = clean(row[-5])
        for n, v in zip(names, row[-4:]):
            d.add(n, bench, num(v), None, {"size_b": 671, "active_b": 37, "kind": "instruct"})
    d.write()

    ts = md("deepseek-ai/DeepSeek-V3.2-Exp")
    t = ts[0]
    d = Doc("deepseek_v32", "DeepSeek-V3.2-Exp model card", "https://huggingface.co/deepseek-ai/DeepSeek-V3.2-Exp", "instruct", ["Reasoning mode; tool-use rows included."])
    for row in t["rows"][1:]:
        if len(row) != 3:
            continue
        for n, v in zip(["DeepSeek-V3.1-Terminus", "DeepSeek-V3.2-Exp"], row[1:]):
            d.add(n, clean(row[0]), num(v), None, {"size_b": 671, "active_b": 37, "kind": "instruct"})
    d.write()

    ts = md("deepseek-ai/DeepSeek-V4-Pro")
    t = table(ts, "Base Model")
    names = [("DeepSeek-V3.2-Base", 671, 37), ("DeepSeek-V4-Flash-Base", 284, 13), ("DeepSeek-V4-Pro-Base", 1600, 49)]
    d = Doc("deepseek_v4_base", "DeepSeek-V4 model card - base models", "https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro", "base", ["Base models."])
    for row in t["rows"][1:]:
        if len(row) != 5 or clean(row[0]).startswith("#") or clean(row[0]) == "Architecture":
            continue
        for (n, size, active), v in zip(names, row[2:]):
            d.add(n, clean(row[0]), num(v), clean(row[1]), {"size_b": size, "active_b": active, "kind": "base"})
    d.write()
    d = Doc("deepseek_v4", "DeepSeek-V4 model card - instruct models and frontier comparison", "https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro", "instruct",
            ["V4-Flash / V4-Pro in non-think, high and max reasoning modes, and DeepSeek's comparison with frontier models."])
    t = table(ts, "Comparison across Modes")
    head = [clean(h) for h in t["rows"][0]][1:]
    for row in t["rows"][1:]:
        if len(row) != 7:
            continue
        for h, v in zip(head, row[1:]):
            m = re.match(r"V4-(Flash|Pro) (.+)", h)
            n = f"DeepSeek-V4-{m.group(1)} ({m.group(2).lower()})"
            d.add(n, clean(row[0]), num(v), None, {"size_b": 284 if m.group(1) == "Flash" else 1600, "active_b": 13 if m.group(1) == "Flash" else 49, "kind": "instruct"})
    t = table(ts, "Frontier Models")
    rename = {"Opus-4.6 Max": "Claude Opus 4.6 (max)", "GPT-5.4 xHigh": "GPT-5.4 (xhigh)", "Gemini-3.1-Pro High": "Gemini 3.1 Pro (high)",
              "K2.6 Thinking": "Kimi K2.6 (thinking)", "GLM-5.1 Thinking": "GLM-5.1 (thinking)", "DS-V4-Pro Max": "DeepSeek-V4-Pro (max)"}
    head = [clean(h) for h in t["rows"][0]][1:]
    for row in t["rows"][1:]:
        if len(row) != 7:
            continue
        for h, v in zip(head, row[1:]):
            if h == "DS-V4-Pro Max":
                continue  # already in the modes table
            d.add(rename.get(h, h), clean(row[0]), num(v), None, {"kind": "instruct"})
    d.write()

    # -------- Qwen3 (2507 cards; they also list the April 2025 Qwen3 models) --------------------
    def qwen_name(h):
        h = clean(h)
        m = re.match(r"(Qwen3-[\w.-]+?) (Non-Thinking|Thinking)$", h, re.I)
        return f"{m.group(1)} ({m.group(2).lower()})" if m else h

    qsize = {"Qwen3-4B": (4.0, None), "Qwen3-30B-A3B": (30.5, 3.3), "Qwen3-235B-A22B": (235, 22)}
    d = Doc("qwen3_2507", "Qwen3-2507 model cards (with the original Qwen3 thinking / non-thinking models)", "https://huggingface.co/Qwen", "instruct",
            ["Tables of the Qwen3-4B / 30B-A3B / 235B-A22B Instruct-2507 and Thinking-2507 cards.",
             "'Qwen3-xB (thinking)' / '(non-thinking)' are the April 2025 Qwen3 releases in that mode.",
             "When a model appears on several cards with different values, the last card read wins (order below)."])
    for repo in ("Qwen/Qwen3-4B-Instruct-2507", "Qwen/Qwen3-4B-Thinking-2507", "Qwen/Qwen3-30B-A3B-Instruct-2507",
                 "Qwen/Qwen3-30B-A3B-Thinking-2507", "Qwen/Qwen3-235B-A22B-Instruct-2507", "Qwen/Qwen3-235B-A22B-Thinking-2507"):
        t = table(md(repo), "Performance")
        head = [h for h in t["rows"][0] if h != ""]
        for row in t["rows"][1:]:
            if len(row) != len(head) + 1:
                continue
            bench = clean(row[0])
            for h, v in zip(head, row[1:]):
                n = qwen_name(h)
                base = re.match(r"(Qwen3-(?:4B|30B-A3B|235B-A22B))", n)
                info = {"kind": "instruct"}
                if base:
                    s, a = qsize[base.group(1)]
                    info.update({"size_b": s, **({"active_b": a} if a else {})})
                    if n.endswith("2507"):
                        info["hf_id"] = f"Qwen/{n}"
                d.add(n, bench, num(v), None, info)
    d.write()


if __name__ == "__main__":
    main()
