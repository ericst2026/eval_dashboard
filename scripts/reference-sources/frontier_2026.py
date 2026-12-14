"""Published scores of the 2026 frontier models (Claude Fable 5.2 / Opus 5.5, GPT-6 Astra, Gemini 4 Argon /
Hydrogen), transcribed from the vendors' official launch pages and model cards on 2026-12-01.

    python scripts/reference-sources/frontier_2026.py      ->  references/{anthropic,openai,google}_*.yaml

Rules used for the transcription
* Only official pages (anthropic.com, openai.com, deepmind.google). Blog / aggregator numbers are not used.
* Numbers exactly as printed; row and column names as printed (row settings kept in the name or in `setting`).
* Each vendor's table also reports competitors. Those values are kept in that vendor's table and labelled as
  reported by that vendor: the same model can have different numbers in different vendors' tables
  (e.g. GPT-6 Astra on Terminal-Bench 4.0: 57.9 by OpenAI, 58.2 in the Gemini 4 Argon card).
* Left out on purpose: rows whose column mapping was ambiguous in the page text (Fable 5.2 page:
  Terminal-Bench-Science 0.1 except Fable 5.2's own 74.6, the unlabeled Elo line under AA-Briefcase; Gemini 4
  Hydrogen: Chartography), rows whose values belong to a different model than the column (Fable 5.2 page:
  cybersecurity / protein rows reported for Mythos), rows not on a 0-100 scale (GDPval-AA Elo, Vending-Bench 2 dollars,
  OMR edit distance) - the same rule as build-reference-tables.py - and internal or alignment benchmarks. GPT-6.2 Astra / Sol (2026-11-17) published charts only, no numbers, so it is not included.
"""
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
DATE = "2026-12-01"
_ = None  # not reported


def table(id_, title, url, published, notes, cols, rows, settings=None):
    """rows: {benchmark: [value per column]}; settings: {benchmark: setting text}"""
    settings = settings or {}
    models = {c: {} for c in cols}
    for bench, values in rows.items():
        assert len(values) == len(cols), (id_, bench)
        for c, v in zip(cols, values):
            if v is not None:
                models[c][bench] = v
    return {
        "id": id_, "title": title, "url": url, "source": f"{title} ({url})", "model_kind": "instruct",
        "verified": f"{DATE}: transcribed by hand from the official page (published {published}); numbers as printed",
        "notes": notes,
        "benchmarks": {b: ({"setting": settings[b]} if b in settings else {}) for b in rows},
        "models": {m: s for m, s in models.items() if s},
    }


TABLES = [
    table("anthropic_fable52", "Claude Fable 5.2 launch table (Anthropic)",
          "https://www.anthropic.com/claude-fable-and-mythos-5-2", "2026-11-09",
          ["Scores for Fable 5.2, Fable 5.1 and Opus 5.5 are with safeguards on; each model at its highest-available effort unless noted.",
           "GPT-6 Astra and Gemini 4 Carbon columns are competitor results as reported in Anthropic's table.",
           "Methodology: Claude Fable 5.2 and Claude Mythos 5.2 System Card."],
          ["Claude Fable 5.2", "Claude Fable 5.1", "Claude Opus 5.5", "GPT-6 Astra", "Gemini 4 Carbon"],
          {"FrontierCode 2.0": [49.1, 32.4, 45.5, 42.8, 41.1],
           "FrontierSWE v2": [69.9, 56.3, 62.3, 65.5, 61.2],
           "AutomationBench": [51.4, 31.4, 42.5, 41.4, 53.9],
           "Terminal-Bench-Science 0.1": [74.6, _, _, _, _],
           "WANDR (relaxed score)": [82.1, 68.7, 72.3, _, _],
           "OSWorld 2.1 (offline set, partial)": [89.3, 83.5, 87.2, 79.5, 81.5],
           "RoboDojo Sim": [64.9, 27.6, 39.4, 29.8, _],
           "AA-Briefcase v1.1 (rubric)": [66.1, 61.5, 61.2, 52.0, 61.8],
           "Remote Labor Index (RLI)": [41.3, 17.9, 21.3, 20.8, _],
           "Humanity's Last Exam (with tools)": [74.2, 65.6, 67.7, 57.2, _],
           "Chartography (no tools)": [73.4, 44.8, 64.4, 71.0, 72.5]},
          {"FrontierCode 2.0": "Fable 5.2 / 5.1 at Xhigh effort; Gemini 4 Carbon at Medium effort",
           "Terminal-Bench-Science 0.1": "Fable 5.2 at max effort in Claude Code; other columns not transcribed (ambiguous in the page text)",
           "Remote Labor Index (RLI)": "Fable 5.2 at High effort",
           "RoboDojo Sim": "highest-available effort, run internally by Anthropic"}),
    table("anthropic_opus55", "Claude Opus 5.5 launch table (Anthropic)",
          "https://www.anthropic.com/news/claude-opus-5-5", "2026-09-22",
          ["Unless noted, Claude Opus 5.5 results use adaptive thinking at max effort, with production safeguards enabled.",
           "GPT-6 Astra and GPT-5.6 Sol figures as reported by OpenAI (per the page's footnotes)."],
          ["Claude Opus 5.5", "Claude Fable 5.1", "Claude Opus 5", "GPT-6 Astra", "GPT-5.6 Sol"],
          {"Terminal-Bench 4.0": [66.4, 55.8, 52.3, 57.9, 37.3],
           "FrontierCode v1.1 (Main)": [54.4, 50.3, 48.0, 53.3, 47.5],
           "CursorBench 4.0": [57.8, 51.8, 46.6, _, 41.7],
           "AutomationBench (no fallback)": [40.0, 31.4, 26.9, 41.4, 28.8],
           "Humanity's Last Exam (with tools)": [67.7, 65.6, 63.6, 57.2, _],
           "Terminal-Bench-Science 0.1": [58.7, 52.6, 29.0, 64.6, 22.4],
           "OSWorld 2.1 (partial)": [81.8, 80.7, 74.0, _, _],
           "Chartography (with tools)": [89.0, 88.4, 83.4, _, _]},
          {"Terminal-Bench 4.0": "Opus 5.5 at xhigh effort, GPT-6 Astra at high effort; 5 trials/task, Claude Code harness; SE ±2.6 pts for Opus 5.5",
           "AutomationBench (no fallback)": "run without fallback models: safeguard interventions counted as failures (Zapier evaluation)",
           "Terminal-Bench-Science 0.1": "3 trials/task, Claude Code harness; SE ±3.5–5 pts",
           "CursorBench 4.0": "default effort medium; Fable 5.1 and Opus 5 at max"}),
    table("openai_gpt6_astra", "GPT-6 Astra launch tables (OpenAI)",
          "https://openai.com/index/gpt-6-astra/", "2026-09 (page shows updates to 2026-11-17)",
          ["Evaluation scores are the maximum at any effort; GPT models run in OpenAI's research environment or API.",
           "Claude and Gemini columns are competitor results as reported in OpenAI's tables (some re-run by OpenAI, see settings).",
           "Columns 'Claude Fable 5' and 'Claude Fable 5.1' as printed; ScreenSpot-Pro / ExploitGym Fable scores come from Mythos (footnote 17)."],
          ["GPT-6 Astra", "GPT-5.6 Sol", "Claude Fable 5.1", "Claude Fable 5", "Claude Opus 5", "Gemini 3.8 Flash"],
          {"Agents' Last Exam": [59.3, 53.6, _, 48.7, 55.5, _],
           "OSWorld 2.0 (offline set, partial score)": [72.6, 65.7, _, _, 70.2, _],
           "AutomationBench": [41.4, 18.1, 31.4, 17.4, 26.9, _],
           "BrowseComp": [91.5, 90.4, _, 87.4, 90.8, _],
           "Artificial Analysis Intelligence Index v4.1.1": [61.2, 60.9, 65.7, 62.1, 63.1, 58.7],
           "Terminal-Bench 4.0": [57.9, 37.3, 55.8, 44.5, 52.6, 19.1],
           "DeepSWE v1.1": [74.1, 72.7, 67.4, 69.9, 73.7, 73.8],
           "FrontierCode 1.1 Main": [53.3, 47.5, 50.9, 53.5, 53.4, 43.6],
           "FrontierCode 1.1 Extended": [64.5, 60.6, 63.6, 64.9, 63.6, 56.3],
           "Terminal-Bench Science 0.1": [64.6, 22.4, 52.6, 21.4, 30.0, _],
           "FrontierMath Tier 4 (v2)": [97.6, 83.0, 87.8, 90.2, 73.2, _],
           "GPQA Diamond": [96.0, 94.6, 93.7, 92.6, 93.7, 95.3],
           "Humanity's Last Exam (w/ tools)": [57.2, _, 65.0, 63.8, 63.6, _],
           "HealthBench Professional (length-adjusted)": [63.4, 60.5, 58.1, 60.9, 56.4, 52.1],
           "OpenAI MRCR v2 8-needle 256K-512K": [100.0, 91.5, _, _, _, _],
           "OpenAI MRCR v2 8-needle 512K-1M": [96.3, 73.8, _, _, _, _],
           "ARC-AGI-2": [95.0, 92.5, 90.0, 89.2, 90.4, _],
           "ARC-AGI-1": [98.5, 97.5, 97.5, 98.5, 97.5, _]},
          {"OSWorld 2.0 (offline set, partial score)": "OSWorld V2-Offline subset (v2026.08.08); Claude scores reproduced on the official leaderboard",
           "Artificial Analysis Intelligence Index v4.1.1": "index score, not a percentage",
           "FrontierCode 1.1 Main": "GPT-6 Astra with a Codex-like developer message",
           "HealthBench Professional (length-adjusted)": "Claude models evaluated independently with GPT-5.4 grading",
           "GPQA Diamond": "maximum over efforts"}),
    table("google_gemini4_argon", "Gemini 4 Argon model card (Google DeepMind)",
          "https://deepmind.google/models/model-cards/gemini-4-argon/", "2026-10-13",
          ["Results as of October 2026; GPT-6 Astra and Claude columns as reported in Google DeepMind's card.",
           "Methodology: deepmind.google/models/evals-methodology/gemini-4-argon (settings not stated on the card)."],
          ["Gemini 4 Argon", "GPT-6 Astra", "Claude Fable 5.1", "Claude Opus 5.5"],
          {"Vals Index": [68.9, 63.1, 65.8, 67.0],
           "AutomationBench": [51.3, 41.4, 31.4, 42.5],
           "Vals Finance Agent v2": [65.4, 53.5, 58.9, 58.6],
           "Harvey's Legal Agent Benchmark": [19.6, 5.4, 6.7, 3.8],
           "DeepSWE v1.1": [77.9, 74.1, 67.4, 74.2],
           "FrontierSWE v2": [55.0, 65.5, 56.3, 62.3],
           "Vibe Code Bench": [91.9, 89.6, 90.3, 90.3],
           "Terminal-bench 4.0": [57.4, 58.2, 57.9, 66.4],
           "PostTrainBench": [45.3, 44.3, 40.2, 49.3],
           "Terminal-Bench Science 0.1": [57.6, 68.1, 52.6, 63.3],
           "LABBench 2": [88.8, 85.4, 68.6, 73.1],
           "RiemannBench": [76.0, 72.0, 65.6, 69.6],
           "GraphWalks BFS up to 128k (F1)": [99.7, 98.7, 91.4, 90.6],
           "GraphWalks BFS 256k to 1M (F1)": [84.2, 71.8, 65.0, 66.8],
           "Agent's Last Exam (pass rate)": [39.5, 34.2, _, 38.2],
           "OSWorld-2.0 (offline subset, partial score)": [69.2, 72.6, _, _],
           "Chartography": [71.6, 71.0, 46.2, 66.3],
           "LVBench": [91.7, 87.5, 79.7, 83.7],
           "CWE-bench v1": [68.0, 68.0, 58.0, 67.0]}),
    table("google_gemini4_hydrogen", "Gemini 4 Hydrogen model card (Google DeepMind)",
          "https://deepmind.google/models/model-cards/gemini-4-hydrogen/", "2026-11-12",
          ["Results as of November 2026; Claude Sonnet 5.5 and GPT-6.1 Terra columns as reported in Google DeepMind's card.",
           "The card does not state the thinking level used; methodology at deepmind.google/models/evals-methodology/gemini-4-hydrogen."],
          ["Gemini 4 Hydrogen", "Claude Sonnet 5.5", "GPT-6.1 Terra"],
          {"SWE-sweep": [13.5, 3.1, 5.8],
           "Terminal-Bench 4.1 (cheating-adjusted)": [57.0, 63.9, _],
           "Agents' Last Exam v1.1": [71.6, 60.4, 69.8],
           "AutomationBench-AA": [76.1, 71.8, 60.2],
           "OSWorld-2.1 (offline subset)": [77.6, 83.9, 74.2],
           "MKA (Climb WSR accuracy)": [53.4, 52.0, 43.8],
           "Terminal-Bench-Science 0.1": [51.4, 59.9, 58.3],
           "HLE-Diamond": [58.8, 53.3, 47.3]}),
]

for t in TABLES:
    path = ROOT / "references" / f"{t['id']}.yaml"
    head = (f"# Published scores: {t['title']}\n# Source: {t['url']}\n"
            f"# Generated by scripts/reference-sources/frontier_2026.py on {DATE} (hand transcription of the official page).\n")
    path.write_text(head + yaml.safe_dump(t, sort_keys=False, allow_unicode=True, width=200), encoding="utf-8")
    n = sum(len(v) for v in t["models"].values())
    print(f"{path.name}: {len(t['models'])} models, {len(t['benchmarks'])} benchmarks, {n} scores")
