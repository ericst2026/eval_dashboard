"""Sourced model dossiers for the Reference section.

Part A (fully automated) - per-model architecture from each model's Hugging Face config.json:

    python scripts/reference-sources/dossiers.py arch [--refresh]

  Reads runtime/references/dossiers/refmodels.json (export of the reference model profiles: name, hfId, ...),
  fetches https://huggingface.co/<hfId>/resolve/main/config.json (+ the public /api/models metadata for the
  parameter count / license / gating) and writes references/dossiers/architecture.json.
  Gated repos (401/403): a public mirror with the SAME repo name (unsloth/<name>, NousResearch/<name>) is used
  only when its safetensors parameter count equals the gated original's (from the public API); the repo the
  config came from is recorded in `source_repo`.

Part B (curated, verified) - family dossiers references/dossiers/families/*.yaml, written from fetched
technical reports / model cards / blogs. Helpers:

    python scripts/reference-sources/dossiers.py fetch URL [URL...]        # download + cache, print text size
    python scripts/reference-sources/dossiers.py grep URL REGEX [REGEX...] # sentences of the cached text that match
    python scripts/reference-sources/dossiers.py check [--drop] [FILE...]  # every quote must occur in its source
    python scripts/reference-sources/dossiers.py readme                    # regenerate the coverage table in README.md

  `check` normalises both sides (NFKC, quotes/dashes, markdown emphasis, whitespace, case) and looks the quote up
  in the cached text of its `source` URL. With --drop, facts whose quote is not found are removed from the YAML.
  Results go to references/dossiers/check.json.

Downloads are cached under runtime/references/dossiers/ (configs/, api/, sources/). Python stdlib + PyYAML only.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import html
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent.parent
CACHE = ROOT / "runtime" / "references" / "dossiers"
OUT = ROOT / "references" / "dossiers"
FAMILIES = OUT / "families"
REFMODELS = CACHE / "refmodels.json"
TODAY = dt.date.today().isoformat()
UA = "Mozilla/5.0 (compatible; eval-dashboard-dossiers/1.0)"
MIN_INTERVAL = 0.3  # seconds between network requests (<= ~3-4/s)
_last = [0.0]


# ------------------------------------------------------------------ network
def http_get(url: str, tries: int = 5) -> tuple[int, bytes]:
    """GET with pacing and 429/5xx backoff. Returns (status, body); body is b'' on HTTP errors."""
    delay = 2.0
    for attempt in range(tries):
        wait = MIN_INTERVAL - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < tries - 1:
                ra = e.headers.get("Retry-After")
                time.sleep(float(ra) if ra and ra.isdigit() else delay)
                delay *= 2
                continue
            return e.code, b""
        except Exception:  # timeouts, resets
            if attempt < tries - 1:
                time.sleep(delay)
                delay *= 2
                continue
            return 0, b""
    return 0, b""


def cached_json(sub: str, key: str, url: str, refresh: bool) -> tuple[int, dict | None]:
    d = CACHE / sub
    d.mkdir(parents=True, exist_ok=True)
    p = d / (key.replace("/", "__") + ".json")
    meta = d / (key.replace("/", "__") + ".status")
    if p.exists() and not refresh:
        return 200, json.loads(p.read_text(encoding="utf-8"))
    if meta.exists() and not refresh:
        return int(meta.read_text()), None
    status, body = http_get(url)
    if status == 200:
        try:
            data = json.loads(body.decode("utf-8"))
        except Exception:
            meta.write_text("-1")
            return -1, None
        p.write_text(json.dumps(data, indent=1), encoding="utf-8")
        return 200, data
    if status in (401, 403, 404):  # cache definitive failures only
        meta.write_text(str(status))
    return status, None


# ------------------------------------------------------------------ Part A
ARCH_FIELDS = [
    "num_hidden_layers", "hidden_size", "intermediate_size", "num_attention_heads", "num_key_value_heads",
    "head_dim", "vocab_size", "max_position_embeddings", "rope_theta", "rope_scaling", "sliding_window",
    "max_window_layers", "use_sliding_window", "layer_types", "sliding_window_pattern", "attention_chunk_size",
    "tie_word_embeddings", "hidden_act", "hidden_activation", "torch_dtype", "dtype", "attention_bias",
    "qkv_bias", "rms_norm_eps", "layer_norm_eps", "layer_norm_epsilon", "norm_type",
    # MoE
    "num_experts", "num_local_experts", "n_routed_experts", "num_experts_per_tok", "n_shared_experts",
    "shared_expert_intermediate_size", "moe_intermediate_size", "first_k_dense_replace", "moe_layer_freq",
    "decoder_sparse_step", "interleave_moe_layer_step", "num_experts_per_token", "experts_per_token",
    "router_aux_loss_coef", "scoring_func", "topk_method", "n_group", "topk_group",
    # MLA (DeepSeek)
    "kv_lora_rank", "q_lora_rank", "qk_rope_head_dim", "qk_nope_head_dim", "v_head_dim",
    # older naming (GPT-NeoX / GPT-2 / Falcon / BLOOM / MPT / OPT / T5)
    "n_layer", "n_embd", "n_head", "n_inner", "n_positions", "n_ctx", "d_model", "n_heads", "n_layers",
    "num_layers", "num_heads", "d_ff", "ffn_dim", "multi_query", "num_kv_heads", "new_decoder_architecture",
    "max_seq_len", "seq_length", "alibi", "parallel_attn", "rotary_pct", "rotary_emb_base", "use_parallel_residual",
    "quantization_config",
]
NESTED = ("text_config", "llm_config", "language_config", "attn_config", "ffn_config")


def _pick(cfg: dict) -> dict:
    out = {}
    for k in ARCH_FIELDS:
        if k in cfg and cfg[k] is not None:
            v = cfg[k]
            if k == "quantization_config" and isinstance(v, dict):
                v = {kk: v[kk] for kk in ("quant_method", "bits", "load_in_4bit", "load_in_8bit") if kk in v}
            if k == "layer_types" and isinstance(v, list):  # summarise per-layer list
                from collections import Counter
                v = dict(Counter(v))
            out[k] = v
    return out


def summarize(cfg: dict) -> dict:
    out = {"architectures": cfg.get("architectures"), "model_type": cfg.get("model_type")}
    out.update(_pick(cfg))
    for nk in NESTED:
        sub = cfg.get(nk)
        if isinstance(sub, dict):
            inner = _pick(sub)
            if nk == "text_config" and sub.get("model_type"):
                inner["model_type"] = sub["model_type"]
            if inner:
                out[nk] = inner
    # derived attention type (from the text model)
    t = out.get("text_config") or out.get("llm_config") or out
    h = t.get("num_attention_heads", out.get("num_attention_heads", out.get("n_head", out.get("num_heads"))))
    kv = t.get("num_key_value_heads", out.get("num_key_value_heads", out.get("num_kv_heads")))
    if kv is None and out.get("multi_query"):
        kv = 1
    if isinstance(h, int) and isinstance(kv, int) and h > 0:
        out["attention_type"] = "MHA" if kv == h else ("MQA" if kv == 1 else "GQA")
        out["kv_groups"] = h // kv if kv else None
    if any(k in t for k in ("kv_lora_rank",)):
        out["attention_type"] = "MLA"
    if any(k in t or k in out for k in ("num_experts", "num_local_experts", "n_routed_experts")):
        out["moe"] = True
    return {k: v for k, v in out.items() if v is not None}


def api_meta(repo: str, refresh: bool) -> dict | None:
    url = f"https://huggingface.co/api/models/{repo}?expand[]=safetensors&expand[]=gated&expand[]=cardData&expand[]=config"
    st, data = cached_json("api", repo, url, refresh)
    return data if st == 200 else None


def arch(refresh: bool = False) -> None:
    models = json.loads(REFMODELS.read_text(encoding="utf-8"))
    out, stats = {}, {"models": len(models), "with_hfId": 0, "ok": 0, "mirror": 0, "failed": []}
    for i, m in enumerate(models):
        repo = m.get("hfId")
        if not repo:
            continue
        stats["with_hfId"] += 1
        url = f"https://huggingface.co/{repo}/resolve/main/config.json"
        st, cfg = cached_json("configs", repo, url, refresh)
        meta = api_meta(repo, refresh)
        rec = {"hfId": repo}
        source_repo, note = repo, None
        if cfg is None and st in (401, 403) and meta:
            total = (meta.get("safetensors") or {}).get("total")
            name = repo.split("/", 1)[1]
            for cand in (f"unsloth/{name}", f"NousResearch/{name}"):
                if cand == repo:
                    continue
                cmeta = api_meta(cand, refresh)
                if not cmeta:
                    continue
                ctotal = (cmeta.get("safetensors") or {}).get("total")
                if total and ctotal != total:
                    continue
                if not total:  # cannot verify identity
                    continue
                cst, ccfg = cached_json("configs", cand, f"https://huggingface.co/{cand}/resolve/main/config.json", refresh)
                if ccfg:
                    cfg, source_repo, url = ccfg, cand, f"https://huggingface.co/{cand}/resolve/main/config.json"
                    note = (f"{repo} is gated (HTTP {st}); config.json taken from the public mirror {cand} "
                            f"(same repo name, same safetensors parameter count {total})")
                    stats["mirror"] += 1
                    break
        if meta:
            sf = meta.get("safetensors") or {}
            if sf.get("total"):
                rec["params_total"] = sf["total"]
                rec["params_by_dtype"] = sf.get("parameters")
                rec["params_source"] = f"https://huggingface.co/api/models/{repo}"
            lic = (meta.get("cardData") or {}).get("license")
            if lic:
                rec["license"] = lic
            if meta.get("gated"):
                rec["gated"] = meta["gated"]
        if cfg is None:
            rec["error"] = f"config.json not available (HTTP {st})"
            if meta and meta.get("config"):
                c = meta["config"]
                rec["architectures"] = c.get("architectures")
                rec["model_type"] = c.get("model_type")
                rec["partial_source"] = f"https://huggingface.co/api/models/{repo}"
            stats["failed"].append({"name": m["name"], "hfId": repo, "status": st})
            out[m["name"]] = rec
            continue
        stats["ok"] += 1
        rec.update({"source_repo": source_repo, "config_url": url, "fetched": TODAY})
        if note:
            rec["note"] = note
        rec.update(summarize(cfg))
        out[m["name"]] = rec
        if i % 50 == 0:
            print(f"{i}/{len(models)} ...", flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    doc = {
        "_meta": {
            "generated_by": "scripts/reference-sources/dossiers.py arch",
            "generated": TODAY,
            "description": "Architecture fields copied from each model's Hugging Face config.json (source_repo / config_url). "
                           "params_total = safetensors parameter count from the public Hugging Face API. "
                           "attention_type/kv_groups/moe are derived from the config fields (MHA: kv heads == heads, "
                           "MQA: 1 kv head, GQA otherwise, MLA: kv_lora_rank present).",
            "stats": {k: (len(v) if isinstance(v, list) else v) for k, v in stats.items()},
            "failed": stats["failed"],
        },
        **out,
    }
    (OUT / "architecture.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(doc["_meta"]["stats"]))


# ------------------------------------------------------------------ Part B: sources
class _Text(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "head", "nav", "footer"}
    BLOCK = {"p", "div", "li", "tr", "br", "h1", "h2", "h3", "h4", "h5", "h6", "section", "table", "figcaption",
             "blockquote", "pre", "td", "th", "dd", "dt", "article", "ul", "ol", "caption"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts, self.skip, self.math = [], 0, 0

    def handle_starttag(self, t, a):
        if t in self.SKIP:
            self.skip += 1
        elif t == "math":
            self.math += 1
            alt = dict(a).get("alttext")
            if alt and self.math == 1 and not self.skip:
                self.parts.append(" " + alt + " ")
        elif t in self.BLOCK:
            self.parts.append("\n")
        elif t in ("td", "th"):
            self.parts.append(" | ")

    def handle_startendtag(self, t, a):
        if t == "br":
            self.parts.append("\n")

    def handle_endtag(self, t):
        if t in self.SKIP:
            self.skip = max(0, self.skip - 1)
        elif t == "math":
            self.math = max(0, self.math - 1)
        elif t in self.BLOCK:
            self.parts.append("\n")

    def handle_data(self, d):
        if not self.skip and not self.math:
            self.parts.append(d)


def source_paths(url: str) -> tuple[Path, Path]:
    h = hashlib.sha1(url.encode()).hexdigest()[:12]
    slug = re.sub(r"[^A-Za-z0-9]+", "_", url.split("://", 1)[-1])[:80]
    d = CACHE / "sources"
    return d / f"{slug}_{h}.raw", d / f"{slug}_{h}.txt"


def fetch_source(url: str, refresh: bool = False) -> str | None:
    raw, txt = source_paths(url)
    if txt.exists() and not refresh:
        return txt.read_text(encoding="utf-8")
    raw.parent.mkdir(parents=True, exist_ok=True)
    st, body = http_get(url)
    if st != 200 or not body:
        print(f"  ! {url}: HTTP {st}", file=sys.stderr)
        return None
    raw.write_bytes(body)
    s = body.decode("utf-8", errors="replace")
    if "<html" in s[:5000].lower() or "<!doctype html" in s[:500].lower():
        p = _Text()
        p.feed(s)
        s = "".join(p.parts)
    s = re.sub(r"[ \t\r\f\v]+", " ", s)
    s = re.sub(r"\n\s*\n+", "\n\n", s)
    txt.write_text(s, encoding="utf-8")
    (txt.parent / "index.tsv").open("a", encoding="utf-8").write(f"{txt.name}\t{url}\n")
    return s


_TRANS = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-",
                        "−": "-", " ": " ", " ": " ", " ": " ", "​": "", "*": "", "`": "",
                        "‑": "-", "­": ""})


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", html.unescape(s)).translate(_TRANS)
    s = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", s)  # markdown links -> text
    s = re.sub(r"\s+", " ", s)
    return s.strip().lower()


def sentences(text: str):
    for line in text.split("\n"):
        line = line.strip()
        if not line:
            continue
        for s in re.split(r"(?<=[.!?])\s+(?=[A-Z(\[])", line):
            yield s.strip()


def grep(url: str, patterns: list[str], width: int = 400) -> None:
    text = fetch_source(url)
    if text is None:
        return
    rx = [re.compile(p, re.I) for p in patterns]
    seen = set()
    for s in sentences(text):
        if all(r.search(s) for r in rx) and s not in seen:
            seen.add(s)
            print("-", s[:width])


def iter_quotes(node, path=""):
    """Yield (path, item) for every dict carrying both `quote` and `source`."""
    if isinstance(node, dict):
        if "quote" in node and "source" in node:
            yield path, node
        for k, v in node.items():
            yield from iter_quotes(v, f"{path}.{k}" if path else k)
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from iter_quotes(v, f"{path}[{i}]")


def _drop_failed(node, bad_ids):
    if isinstance(node, dict):
        return {k: _drop_failed(v, bad_ids) for k, v in node.items()}
    if isinstance(node, list):
        return [_drop_failed(v, bad_ids) for v in node if id(v) not in bad_ids]
    return node


def check(files: list[str], drop: bool) -> dict:
    paths = [Path(f) for f in files] if files else sorted(FAMILIES.glob("*.yaml"))
    report, total, ok = {}, 0, 0
    for p in paths:
        doc = yaml.safe_load(p.read_text(encoding="utf-8"))
        bad, fam_ok, fam_total, missing_src = [], 0, 0, []
        for path, item in iter_quotes(doc):
            fam_total += 1
            text = fetch_source(str(item["source"]))
            if text is None:
                bad.append((path, item, "source not fetchable"))
                continue
            if norm(str(item["quote"])) in norm(text):
                fam_ok += 1
            else:
                bad.append((path, item, "quote not found"))
        total += fam_total
        ok += fam_ok
        report[p.name] = {"family": doc.get("family"), "facts": fam_total, "verified": fam_ok,
                          "failed": [{"path": a, "source": it["source"], "quote": it["quote"], "why": w} for a, it, w in bad]}
        flag = "OK " if not bad else "BAD"
        print(f"{flag} {p.name}: {fam_ok}/{fam_total}")
        for a, it, w in bad:
            print(f"     {w}: {a}: {str(it['quote'])[:120]!r}  <{it['source']}>")
        if drop and bad:
            ids = {id(it) for _, it, _ in bad}
            doc = _drop_failed(doc, ids)
            header = "".join(l for l in p.read_text(encoding="utf-8").splitlines(True) if l.startswith("#"))
            p.write_text(header + yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, width=120), encoding="utf-8")
            report[p.name]["dropped"] = len(bad)
            report[p.name]["facts"] -= len(bad)
    summary = {"checked": TODAY, "facts": total, "verified": ok, "files": report}
    if not files:
        (OUT / "check.json").write_text(json.dumps(summary, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"verified {ok}/{total}")
    return summary


# ------------------------------------------------------------------ README coverage table
def readme() -> None:
    chk = json.loads((OUT / "check.json").read_text(encoding="utf-8"))
    archd = json.loads((OUT / "architecture.json").read_text(encoding="utf-8"))
    rows = []
    for p in sorted(FAMILIES.glob("*.yaml")):
        doc = yaml.safe_load(p.read_text(encoding="utf-8"))
        c = chk["files"].get(p.name, {})
        models = doc.get("models") or []
        with_arch = sum(1 for m in models if m in archd and "config_url" in archd[m])
        paper = "yes" if (doc.get("paper") or {}).get("url") else "no"
        rows.append(f"| {doc.get('family')} | `{p.name}` | {len(models)} | {with_arch} | {paper} | "
                    f"{c.get('verified', 0)}/{c.get('facts', 0)} |")
    table = ("| Family | File | #models (in reference DB) | #models with config | Paper/report | Facts verified |\n"
             "|---|---|---|---|---|---|\n" + "\n".join(rows))
    rd = OUT / "README.md"
    s = rd.read_text(encoding="utf-8")
    s = re.sub(r"<!-- coverage:start -->.*<!-- coverage:end -->",
               "<!-- coverage:start -->\n" + table + "\n<!-- coverage:end -->", s, flags=re.S)
    st = archd["_meta"]["stats"]
    s = re.sub(r"<!-- archstats:start -->.*<!-- archstats:end -->",
               f"<!-- archstats:start -->\nReference models: {st['models']}; with hfId: {st['with_hfId']}; "
               f"config.json fetched: {st['ok']} (of which via same-checkpoint mirror: {st['mirror']}); "
               f"not available: {st['failed']}. Family facts verified: {chk['verified']}/{chk['facts']} "
               f"(check run {chk['checked']}).\n<!-- archstats:end -->", s, flags=re.S)
    rd.write_text(s, encoding="utf-8")
    print("README updated")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    a = sys.argv[1:]
    if not a:
        print(__doc__)
    elif a[0] == "arch":
        arch("--refresh" in a)
    elif a[0] == "fetch":
        for u in [x for x in a[1:] if not x.startswith("--")]:
            t = fetch_source(u, "--refresh" in a)
            print(u, len(t) if t else "FAILED", source_paths(u)[1] if t else "")
    elif a[0] == "grep":
        grep(a[1], a[2:])
    elif a[0] == "check":
        check([x for x in a[1:] if not x.startswith("--")], "--drop" in a)
    elif a[0] == "readme":
        readme()
