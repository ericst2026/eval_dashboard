# Minimum performance thresholds for LLMs: what exists, and the reference levels we use

Data file: `llm-thresholds.json` (93 sources, 9 domains, 40 benchmark entries with dashboard aliases). Researched 2026-12-21.

## 1. What the standards actually say

**No standard, regulation or major framework publishes fixed numeric accuracy thresholds for general-purpose LLM benchmarks.** They require you to *set* thresholds, write them down and justify them.

| Source | Numeric thresholds? | What it requires |
|---|---|---|
| NIST AI RMF 1.0 / **NIST AI 600-1** (GenAI Profile) | No | GV-1.3-002: set minimum performance/assurance thresholds as part of deployment approval (go/no-go), based on measured capabilities and risks. Measure (MS) actions: document TEVV methods and metrics. |
| **EU AI Act Art. 15** | No | High-risk systems must reach "an appropriate level of accuracy". The levels and metrics must be declared in the instructions for use (Art. 15(3)). The Commission is to encourage benchmarks. Applies from 2027/2028. |
| **ISO/IEC 42001:2023** | No | Management system: define objectives, monitor and measure AI performance, review it. |
| **ISO/IEC 25059:2023** | No | Quality model: adds AI characteristics to ISO 25010 (e.g. functional correctness is reworded because ML systems cannot be correct in every case). Defines *what* to measure, not how well. |
| **HELM** | No | Multi-metric reporting (accuracy, calibration, robustness, fairness, bias, toxicity, efficiency) under standardized scenarios. Comparative, no pass/fail. |
| **Open LLM Leaderboard v2** | Baselines only | Normalizes each score so random = 0 and max = 100 (e.g. MMLU-Pro 10%, MuSR/BBH 1/choices per subtask). This is the convention adopted here for "above chance". |
| **MLCommons AILuminate v1.0** | **Yes (safety only)** | Five grades from the share of violating responses on hazard prompts. Excellent = <0.1% violations (absolute). Very Good ≤0.5×, Good 0.5–1.5×, Fair 1.5–3× and Poor ≥3× the rate of a reference built from the two best open models under 15B. It is the only published graded scale found. It is relative, and it covers safety only. |
| **Anthropic RSP / OpenAI Preparedness / Google DeepMind FSF** | Yes, but for *dangerous* capabilities | Capability thresholds (ASL, High/Critical, CCL) for CBRN, cyber, autonomy and AI R&D. These are upper bounds that trigger safeguards, not minimum usefulness levels. METR and FAS note that the thresholds are loosely defined. |
| **Model/system cards** (Llama, Qwen, Gemma, GPT-5, Claude) | No | They report benchmark tables under each vendor's own settings. They are the raw material for the levels below. |
| **Enterprise guides** (e.g. Microsoft Foundry evaluation guidance) | No | Use-case-specific evaluation sets, human-graded baselines and acceptance criteria set by the business. Often LLM-judge metrics with a 1–5 pass threshold that is configurable, not normative. |
| Papers on "capability thresholds" / emergence | No | Schaeffer et al. 2023: apparent "emergent" jumps are often caused by the metric. Smooth metrics show gradual gains, so there is no universal cut-off. |

**Implication for the dashboard:** the levels must be labelled as *engineering reference levels derived from public results*. They are not compliance thresholds. A deployment threshold for a specific use case should still be set by the team on in-domain data, which is what NIST and the EU AI Act ask for. The report can quote these levels as defaults.

## 2. How the three levels were derived

For each benchmark we collected the random baseline and verified published scores for three groups: small (0.5–4B: Qwen2.5/Qwen3 0.5–4B, Gemma-2-2B, Llama-3.2-1B/3B), mid (7–14B: Llama-3.1-8B, Gemma-2-9B, Qwen2.5-7B/14B, Qwen3-8B/14B) and frontier (GPT-4o, Claude-3.5-Sonnet, DeepSeek-V3, Llama-3.1-405B, Qwen3-235B, GPT-5, plus late-2026 aggregator figures). Most numbers come from the Qwen2.5, Qwen3, DeepSeek-V3 and Gemma 2 reports and the Llama 3.2 card.

- **minimum (barely usable):** clearly above chance (roughly 1.5–2× the random baseline on MC tasks) and at about the level of a decent current 1–3B model. Below this level the domain is effectively unsupported.
- **usable:** about a good current 7–14B instruct model. Acceptable with human spot checks.
- **strong:** about the 70B+/frontier level of 2024–25. Late-2026 frontier models exceed this on most benchmarks, and several benchmarks are now saturated (GPQA-Diamond ~96, AIME/HMMT-2025 95–99, GSM8K, MMLU, HumanEval).

Levels are rounded and deliberately coarse: they are good for flagging weak domains, not for ranking. Entries with `unverified: true` contain numbers recalled from memory (marked "from memory") or estimates. Treat these as unverified and check them before relying on them: MuSR, BoolQ, SuperGPQA frontier, HMMT small/mid, IFBench small, MT-Bench small, JSONSchemaBench, LongBench v1, RULER per-model, ToxiGen, CrowS-Pairs, TruthfulQA-MC1, WikiText and LAMBADA.

**Suggested analysis logic:**
1. For each dataset, compute a normalized score `(s − random)/(100 − random)` and assign the level band. For `higher_is_better=false` the levels are maxima.
2. Aggregate to a domain with the mean of the normalized scores.
3. Flag a domain as a weakness if it is below *usable*, or more than about 15 normalized points below the model's own median domain.
4. Recommend the `improve` methods listed for that domain.
5. Suppress conclusions when the setting does not match the levels (see the caveats).

## 3. Caveats the report must show

- **Setting dominates:** shots, CoT vs. direct, loglikelihood vs. generative, thinking mode on/off, prompt template and answer extraction can each move a score by 10–30 points. Examples: ARC-C cloze ~70 vs. MC-format ~95 for the same model class; Qwen3-4B AIME24 25 non-thinking vs. 74 thinking; hendrycks_math strict match vs. minerva_math equivalence. A score far below a published number is first a setting/extraction issue (check strict-vs-flexible gaps, truncated outputs, `max_gen_tokens` too small for thinking models, and `max_length` too small for long-context tasks).
- **Base vs. instruct:** HellaSwag, PIQA, WikiText, LAMBADA, CrowS-Pairs and 5-shot MMLU are base-model (likelihood) metrics. IFEval, MT-Bench, gsm8k_cot_zeroshot, SimpleQA and AIME need an instruct/chat model. Base models scoring 20–40 on IFEval is expected, not a weakness.
- **Contamination:** GSM8K, MATH, HumanEval, MBPP and MMLU are public and widely leaked. GSM1k found drops of up to about 10 points on fresh problems. Prefer date-windowed or fresh sets (LiveCodeBench, HMMT Nov-25, MathArena) for strong models, and flag IFEval-high/IFBench-low gaps.
- **Small test sets:** AIME/HMMT (30 problems, 3.3 points per problem) and GPQA-Diamond (198 questions, ±3.5) need avg@k over several samples and confidence intervals.
- **Language:** C-Eval measures Chinese ability. Low scores from English-centric models are expected.
- **Label noise / ceilings:** MMLU has ~6.5% erroneous items (MMLU-Redux), and LongBench v2 human experts reach only 53.7. Do not treat scores near the ceiling as a weakness.

## 4. Using a teacher LLM as judge for failure analysis

Key papers: MT-Bench (Zheng et al. 2023) found GPT-4 judges agree with humans more than 80% of the time, about the human–human level. It also documented **position bias**, **verbosity bias** and **self-enhancement bias**. G-Eval (Liu et al. 2023) uses CoT plus form-filling with probability-weighted scores and notes a bias toward LLM-written text. Prometheus 1/2 are open judges that use a rubric plus a reference answer and approach GPT-4 correlation. Panickssery et al. 2024 show judges recognise and prefer their own generations. Length-controlled AlpacaEval regresses out length. "Judging the Judges" (2024) shows that even strong judges are sensitive to prompt and order, and that agreement % hides systematic errors.

Recommended practice for the dashboard:
1. **The objective score stays authoritative.** Use the judge only to *explain* failures (it does not re-grade exact-match or unit-test results), except on judge-native tasks (MT-Bench, SimpleQA).
2. **Give the judge** the question, the reference answer, the model output and the extraction result, with a **fixed error taxonomy**: knowledge gap, reasoning error, calculation error, misread question, format/extraction failure, instruction violation, refusal, truncated or looping output, wrong language. Ask for JSON output with a category, a one-line rationale and the decisive span of the output. The span can also feed the "which part matches the ground truth" highlight.
3. **Reduce bias:** use a judge from a *different model family* than the evaluated model. Use temperature 0 and a rubric with a reference answer (Prometheus style). For pairwise comparisons, evaluate both orders and keep only consistent verdicts. Do not reward length. Sample only failed items, stratified by dataset and subject.
4. **Validate:** a human should label 30–50 judged items per run type and report the agreement rate. Keep the judge model and prompt version in the report, because scores are not comparable across judges.
5. **Self-analysis** (no teacher) can be done without an LLM by aggregating these signals: per-subject accuracy, strict-vs-flexible gaps, truncation/empty-output rates, refusal rates and output length. This also catches most setting problems cheaply before a teacher is used.
