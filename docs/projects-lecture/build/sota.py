"""Collect the state-of-the-art tables for the lecture from eval_dashboard's published-score tables
(references/*.yaml, model cards and technical reports) and the cached EvalPlus leaderboard.

    python docs/projects-lecture/build/sota.py      ->  build/sota.json

Every benchmark lists the exact (table, column) pairs it is built from, so mixed definitions
(LiveCodeBench versions, with-tools runs, cons@64, few-shot vs CoT, ...) are never pooled silently.
A model reported in several tables keeps the value of its own vendor's table (otherwise the table
with the most models). Values are as published; settings differ between sources (shown per row).
"""
import json
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
REF = ROOT / "references"
OUT = Path(__file__).resolve().parent / "sota.json"
TOP = 12

T = {p.stem: yaml.safe_load(p.read_text(encoding="utf-8")) for p in sorted(REF.glob("*.yaml"))}

VENDOR = {  # table id prefix -> words that identify the vendor's own models
    "deepseek": ["deepseek"], "qwen": ["qwen", "qwq"], "llama": ["llama"], "gemma": ["gemma"],
    "gpt_oss": ["gpt-oss"], "phi": ["phi"], "mistral": ["mistral"], "ministral": ["ministral", "mistral"],
    "olmo": ["olmo"], "smollm": ["smollm"],
    "anthropic": ["claude"], "openai": ["gpt"], "google": ["gemini"],
}
# closed = weights not published: API-only models of any vendor (incl. Qwen Plus / Max / Turbo)
# (GPT-<n> / "GPT 4o" are closed; gpt-oss is open-weights)
CLOSED = re.compile(r"\bGPT[- ]?\d|\b(o1|o3|o4|Claude|Gemini|Grok)\b|^o[134]-|OpenAI|Sonnet|Opus|Qwen[\d.]*-(Plus|Max|Turbo)", re.I)


def own(table, model):
    for pre, words in VENDOR.items():
        if table.startswith(pre):
            return any(w in model.lower() for w in words)
    return False


def short_source(table):
    d = T[table]
    return re.sub(r"\s*\(https?://[^)]*\)", "", d.get("title") or table)


SPECS = {
    # ---------------------------------------------------------------- instruct / chat models
    "MMLU-Pro": dict(kind="instruct", cat="Knowledge", metric="accuracy (%)", cols=[
        ("deepseek_r1", "MMLU-Pro (EM)"), ("deepseek_v31", "MMLU-Pro (EM)"), ("deepseek_v32", "MMLU-Pro"),
        ("deepseek_v3_chat", "MMLU-Pro (EM)"), ("deepseek_v4", "MMLU-Pro (EM)"), ("gemma4", "MMLU Pro"),
        ("gemma3n", "MMLU (Pro)"), ("llama31_it", "MMLU-Pro (CoT)"), ("llama33_it", "MMLU Pro (CoT)"),
        ("llama4_it", "MMLU Pro"), ("qwen25_report_instruct", "MMLU-Pro"), ("qwen25_coder_instruct", "MMLU-Pro"),
        ("qwen3_2507", "MMLU-Pro"), ("phi35_mini", "MMLU-Pro")],
        about="12,032 ten-option questions over 14 subjects; harder, reasoning-heavy successor of MMLU."),
    "MMLU-Redux": dict(kind="instruct", cat="Knowledge", metric="accuracy (%)", cols=[
        ("deepseek_r1", "MMLU-Redux (EM)"), ("deepseek_v31", "MMLU-Redux (EM)"), ("deepseek_v3_chat", "MMLU-Redux (EM)"),
        ("qwen3_2507", "MMLU-Redux"), ("qwen25_report_instruct", "MMLU-redux")],
        about="5,700 MMLU questions re-annotated by experts; errors in the original answers removed."),
    "GPQA Diamond": dict(kind="instruct", cat="Knowledge", metric="accuracy (%)", cols=[
        ("deepseek_r1", "GPQA-Diamond (Pass@1)"), ("deepseek_r1", "GPQA Diamond pass@1"), ("deepseek_v31", "GPQA-Diamond (Pass@1)"),
        ("deepseek_v32", "GPQA-Diamond"), ("deepseek_v3_chat", "GPQA-Diamond (Pass@1)"), ("deepseek_v4", "GPQA Diamond (Pass@1)"),
        ("gemma4", "GPQA Diamond"), ("gemma3n", "GPQA Diamond"), ("gpt_oss", "GPQA Diamond (no tools)"),
        ("llama33_it", "GPQA Diamond (CoT)"), ("llama4_it", "GPQA Diamond"), ("qwen3_2507", "GPQA"),
        ("openai_gpt6_astra", "GPQA Diamond")],
        about="198 graduate-level biology, physics and chemistry questions written to be 'Google-proof'.",
        note="Qwen3-2507 cards report it as 'GPQA' (the Diamond set). No tool use. 2026 frontier values from OpenAI's GPT-6 Astra table (max over efforts)."),
    "Humanity's Last Exam": dict(kind="instruct", cat="Knowledge", metric="accuracy (%)", cols=[
        ("deepseek_v31", "Humanity's Last Exam (Pass@1)"), ("deepseek_v32", "Humanity's Last Exam"), ("deepseek_v4", "HLE (Pass@1)"),
        ("gemma4", "HLE no tools"), ("gpt_oss", "HLE (no tools)"), ("qwen3_2507", "HLE")],
        about="~2,500 expert-written questions at the frontier of human knowledge, built to resist saturation.",
        note="Without tools or search."),
    "AIME 2025": dict(kind="instruct", cat="Math", metric="pass@1 (%)", cols=[
        ("deepseek_v31", "AIME 2025 (Pass@1)"), ("deepseek_v32", "AIME 2025"), ("gemma3n", "AIME 2025"),
        ("gpt_oss", "AIME 2025 (no tools)"), ("qwen3_2507", "AIME25")],
        about="30 problems of the 2025 American Invitational Mathematics Examination; integer answers.",
        note="No tools; pass@1 is usually averaged over several samples per problem."),
    "AIME 2024": dict(kind="instruct", cat="Math", metric="pass@1 (%)", cols=[
        ("deepseek_r1", "AIME 2024 (Pass@1)"), ("deepseek_r1", "AIME 2024 pass@1"), ("deepseek_v31", "AIME 2024 (Pass@1)"),
        ("deepseek_v3_chat", "AIME 2024 (Pass@1)"), ("gpt_oss", "AIME 2024 (no tools)"), ("qwen25_coder_instruct", "AIME24")],
        about="30 problems of AIME 2024; widely reported for reasoning models since 2024.",
        note="pass@1, no tools (cons@64 majority-vote results excluded)."),
    "MATH-500": dict(kind="instruct", cat="Math", metric="accuracy (%)", cols=[
        ("deepseek_r1", "MATH-500 (Pass@1)"), ("deepseek_r1", "MATH-500 pass@1"), ("deepseek_v3_chat", "MATH-500 (EM)")],
        about="500-problem subset of the MATH competition dataset (Hendrycks et al.)."),
    "LiveCodeBench v6": dict(kind="instruct", cat="Code", metric="pass@1 (%)", cols=[
        ("qwen3_2507", "LiveCodeBench v6 (25.02-25.05)"), ("gemma4", "LiveCodeBench v6")],
        about="Fresh competitive-programming problems collected over time (contamination-resistant).",
        note="Only v6 results; Qwen cards use problems 2025-02..05, the Gemma 4 window may differ."),
    "SWE-bench Verified": dict(kind="instruct", cat="Code", metric="resolved (%)", cols=[
        ("deepseek_r1", "SWE Verified (Resolved)"), ("deepseek_v31", "SWE Verified (Agent mode)"), ("deepseek_v32", "SWE Verified"),
        ("deepseek_v3_chat", "SWE Verified (Resolved)"), ("deepseek_v4", "SWE Verified (Resolved)"), ("gpt_oss", "SWE-Bench Verified")],
        about="500 real GitHub issues; the model's patch must make the repository's tests pass.",
        note="Agent scaffolds differ between vendors."),
    "IFEval": dict(kind="instruct", cat="Instruction following", metric="accuracy (%)", cols=[
        ("deepseek_r1", "IF-Eval (Prompt Strict)"), ("deepseek_v3_chat", "IF-Eval (Prompt Strict)"),
        ("qwen25_report_instruct", "IFEval"), ("qwen3_2507", "IFEval"), ("llama31_it", "IFEval"), ("llama33_it", "IFEval"),
        ("mistral_small3_it", "ifeval"), ("qwen25_coder_instruct", "IFEval")],
        about="541 prompts with verifiable format instructions ('answer in 3 bullet points', ...).",
        note="DeepSeek and Qwen2.5: prompt-level strict; other sources do not always state the variant."),
    # ---------------------------------------------------------------- base (pre-trained) models
    "MMLU (base)": dict(kind="base", cat="Knowledge", metric="accuracy (%)", cols=[
        ("deepseek_v3_base", "MMLU (Acc.)"), ("deepseek_v4_base", "MMLU (EM)"), ("gemma2_pt", "MMLU"), ("gemma3_pt", "MMLU"),
        ("llama31_pt", "MMLU"), ("llama32_pt", "MMLU"), ("llama4_pt", "MMLU"), ("ministral_base", "MMLU"),
        ("mistral_small3_base", "MMLU"), ("olmo2_base", "MMLU"), ("qwen25_report_base", "MMLU"), ("qwen25_coder_base", "MMLU")],
        about="14,042 multiple-choice questions in 57 subjects; the classic knowledge benchmark (5-shot).",
        note="Mostly 5-shot; scoring (letter vs. answer text) differs between vendors."),
    "GSM8K (base)": dict(kind="base", cat="Math", metric="accuracy (%)", cols=[
        ("deepseek_v3_base", "GSM8K (EM)"), ("deepseek_v4_base", "GSM8K (EM)"), ("gemma2_pt", "GSM8K"), ("gemma3_pt", "GSM8K"),
        ("ministral_base", "GSM8K"), ("mistral_small3_base", "GSM8K"), ("olmo2_base", "GSM8k"), ("qwen25_report_base", "GSM8K"),
        ("qwen25_coder_base", "GSM8K"), ("smollm2_base", "GSM8K")],
        about="1,319 grade-school word problems; few-shot chain of thought, final number compared.",
        note="4- to 8-shot; Ministral reports maj@8."),
    "MATH (base)": dict(kind="base", cat="Math", metric="accuracy (%)", cols=[
        ("deepseek_v3_base", "MATH (EM)"), ("deepseek_v4_base", "MATH (EM)"), ("gemma2_pt", "MATH"), ("gemma3_pt", "MATH"),
        ("llama4_pt", "MATH"), ("mistral_small3_base", "MATH"), ("qwen25_report_base", "MATH"), ("qwen25_coder_base", "MATH")],
        about="5,000 competition problems (algebra ... number theory); 4-shot, answer checked for equivalence."),
    "HumanEval (base)": dict(kind="base", cat="Code", metric="pass@1 (%)", cols=[
        ("deepseek_v3_base", "HumanEval (Pass@1)"), ("deepseek_v4_base", "HumanEval (Pass@1)"), ("gemma2_pt", "HumanEval"),
        ("gemma3_pt", "HumanEval"), ("ministral_base", "HumanEval"), ("qwen25_report_base", "HumanEval"), ("qwen25_coder_base", "HumanEval")],
        about="164 Python functions to complete from a docstring; the unit tests decide (pass@1)."),
}


# ---------------------------------------------------------------- 2026 frontier (vendors' launch tables, Sep-Nov 2026)
FRONTIER_SPECS = {
    "Humanity's Last Exam (with tools)": dict(kind="frontier", cat="Knowledge", metric="accuracy (%)", cols=[
        ("anthropic_fable52", "Humanity's Last Exam (with tools)"), ("anthropic_opus55", "Humanity's Last Exam (with tools)"),
        ("openai_gpt6_astra", "Humanity's Last Exam (w/ tools)"), ("deepseek_v4", "HLE w/ tools (Pass@1)"), ("gpt_oss", "HLE (with tools)")],
        about="HLE with tools (search and / or code): the headline knowledge number of the 2026 launch tables.",
        note="Tool sets differ between vendors; no-tools results are on the separate HLE slide."),
    "Terminal-Bench 4.0": dict(kind="frontier", cat="Agentic coding", metric="% tasks solved", cols=[
        ("anthropic_opus55", "Terminal-Bench 4.0"), ("openai_gpt6_astra", "Terminal-Bench 4.0"), ("google_gemini4_argon", "Terminal-bench 4.0")],
        about="Multi-step tasks in a real shell; the 2026 successor of agentic-coding benchmarks.",
        note="Harness and effort differ (Anthropic: Claude Code harness, 5 trials/task). Vendors report slightly different numbers for the same rival model."),
    "Terminal-Bench-Science 0.1": dict(kind="frontier", cat="Science", metric="% tasks solved", cols=[
        ("anthropic_fable52", "Terminal-Bench-Science 0.1"), ("anthropic_opus55", "Terminal-Bench-Science 0.1"),
        ("openai_gpt6_astra", "Terminal-Bench Science 0.1"), ("google_gemini4_argon", "Terminal-Bench Science 0.1"),
        ("google_gemini4_hydrogen", "Terminal-Bench-Science 0.1")],
        about="Scientific research tasks done by an agent in a terminal.",
        note="Anthropic: 3 trials/task, SE ±3.5-5 pts; the vendors' numbers for the same rival model differ by up to ~4 pts."),
    "FrontierSWE v2": dict(kind="frontier", cat="Agentic coding", metric="% resolved", cols=[
        ("anthropic_fable52", "FrontierSWE v2"), ("google_gemini4_argon", "FrontierSWE v2")],
        about="Hard real-world software-engineering tasks (successor family of SWE-bench).",
        note="Highest-available effort per model (Anthropic); settings not stated on the Gemini card."),
    "DeepSWE v1.1": dict(kind="frontier", cat="Agentic coding", metric="% resolved", cols=[
        ("openai_gpt6_astra", "DeepSWE v1.1"), ("google_gemini4_argon", "DeepSWE v1.1")],
        about="Software-engineering agent benchmark used by OpenAI and Google in place of SWE-bench Pro.",
        note="Maximum over efforts (OpenAI)."),
    "AutomationBench": dict(kind="frontier", cat="Business workflows", metric="score (%)", cols=[
        ("anthropic_fable52", "AutomationBench"), ("openai_gpt6_astra", "AutomationBench"), ("google_gemini4_argon", "AutomationBench")],
        about="Business-workflow automation across apps (Zapier).",
        note="Anthropic's Opus 5.5 page also reports a no-fallback variant (Opus 5.5: 40.0) - not pooled."),
    "ARC-AGI-2": dict(kind="frontier", cat="Abstract reasoning", metric="% solved", cols=[
        ("openai_gpt6_astra", "ARC-AGI-2")],
        about="Abstract grid-transformation puzzles (ARC Prize), version 2.",
        note="Single source: OpenAI's GPT-6 Astra table."),
}
FRONTIER_MODELS = ["Claude Fable 5.2", "GPT-6 Astra", "Gemini 4 Argon", "Claude Opus 5.5", "Gemini 4 Hydrogen",
                   "Claude Sonnet 5.5", "GPT-6.1 Terra", "Gemini 4 Carbon"]
FRONTIER_COLS = ["Humanity's Last Exam (with tools)", "Terminal-Bench 4.0", "Terminal-Bench-Science 0.1", "FrontierSWE v2",
                 "DeepSWE v1.1", "AutomationBench", "ARC-AGI-2", "GPQA Diamond"]


def all_rows(spec):
    """like build(), but every model (no top-N), keyed by normalised name"""
    rows = {}
    for table, col in spec["cols"]:
        d = T[table]
        for model, scores in d["models"].items():
            if not isinstance(scores, dict) or not isinstance(scores.get(col), (int, float)):
                continue
            key = re.sub(r"[^a-z0-9]", "", model.lower())
            cand = dict(model=model, value=float(scores[col]), table=table, own=own(table, model), n=len(d["models"]))
            old = rows.get(key)
            if old is None or (cand["own"], cand["n"]) > (old["own"], old["n"]):
                rows[key] = cand
    return rows


def frontier_matrix():
    specs = {**FRONTIER_SPECS, "GPQA Diamond": SPECS["GPQA Diamond"]}
    cols = {name: all_rows(specs[name]) for name in FRONTIER_COLS}
    out = []
    for m in FRONTIER_MODELS:
        key = re.sub(r"[^a-z0-9]", "", m.lower())
        cells = []
        for name in FRONTIER_COLS:
            r = cols[name].get(key)
            cells.append(None if r is None else dict(value=r["value"], table=r["table"], own=r["own"]))
        out.append(dict(model=m, cells=cells))
    return dict(columns=FRONTIER_COLS, rows=out)


def build(name, spec):
    rows = {}
    for table, col in spec["cols"]:
        d = T[table]
        assert col in d["benchmarks"], f"{table}: no column {col!r}"
        setting = (d["benchmarks"][col] or {}).get("setting") or ""
        n_table = len(d["models"])
        for model, scores in d["models"].items():
            if not isinstance(scores, dict) or not isinstance(scores.get(col), (int, float)):
                continue
            key = re.sub(r"[^a-z0-9]", "", model.lower())
            cand = dict(model=model, value=float(scores[col]), source=short_source(table), table=table, column=col,
                        setting=setting, closed=bool(CLOSED.search(model)), own=own(table, model), n_table=n_table)
            old = rows.get(key)
            if old is None or (cand["own"], cand["n_table"]) > (old["own"], old["n_table"]):
                rows[key] = cand
    ranked = sorted(rows.values(), key=lambda r: -r["value"])
    for r in ranked:
        r.pop("n_table")
    return dict(name=name, kind=spec["kind"], category=spec["cat"], metric=spec["metric"], about=spec["about"],
                note=spec.get("note", ""), n_models=len(ranked), sources=sorted({r["source"] for r in ranked}),
                top=ranked[:TOP], best_open=next((r for r in ranked if not r["closed"]), None))


def evalplus():
    d = json.loads((ROOT / "runtime/references/cache/evalplus_results.json").read_text(encoding="utf-8"))
    rows = [dict(model=m, value=float(v["pass@1"]["humaneval+"]), base=float(v["pass@1"].get("humaneval") or 0),
                 source="EvalPlus leaderboard", table="evalplus", column="humaneval+", setting="greedy, 0-shot",
                 closed=bool(CLOSED.search(m)) or v.get("open-data") is None and False, own=True)
            for m, v in d.items() if v.get("pass@1", {}).get("humaneval+") is not None]
    for r in rows:
        r["closed"] = bool(CLOSED.search(r["model"]))
    ranked = sorted(rows, key=lambda r: -r["value"])
    return dict(name="HumanEval+ (EvalPlus)", kind="instruct", category="Code", metric="pass@1 (%)",
                about="HumanEval with ~80x more tests per problem (EvalPlus); catches code that only passes the original tests.",
                note="EvalPlus leaderboard (greedy decoding, same harness for every model).",
                n_models=len(ranked), sources=["EvalPlus leaderboard"], top=ranked[:TOP],
                best_open=next((r for r in ranked if not r["closed"]), None))


out = [build(n, s) for n, s in SPECS.items()]
out.insert(10, evalplus())
out += [build(n, s) for n, s in FRONTIER_SPECS.items()]
OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
(OUT.parent / "frontier.json").write_text(json.dumps(frontier_matrix(), indent=1, ensure_ascii=False), encoding="utf-8")
for b in out:
    t = b["top"][0]
    print(f"{b['name']:24} {b['kind']:8} models={b['n_models']:3}  #1 {t['model']} {t['value']}  ({t['source'][:40]})")
