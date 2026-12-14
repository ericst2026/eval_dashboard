#!/usr/bin/env python3
"""Download the research papers of every benchmark used by the test suites.

Re-runnable. It
  1. collects the suites and their tasks from eval_project's configs/suites/*.yaml and
     (when MongoDB and the dashboard's node are available) from the dashboard's `suites`
     collection (category != reference), read-only;
  2. maps every suite task to its benchmark paper(s) with the hand-curated CATALOG below
     (sources: lm-eval task READMEs, evalkit task YAML headers in eval_project/tasks);
  3. fills title / authors / year from the arXiv API (cached in papers.json);
  4. downloads missing PDFs into docs/papers/ (one request at a time, 3 s between arXiv
     requests, every file checked to start with %PDF);
  5. writes docs/papers/papers.json and docs/papers/index.html.

Usage:  python scripts/download-benchmark-papers.py [--no-download] [--no-mongo]
Only the Python standard library is used. Nothing outside eval_dashboard is written.
"""
import html
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))           # eval_dashboard
EVAL_PROJECT = os.path.normpath(os.path.join(ROOT, "..", "eval_project"))     # read-only
SUITES_DIR = os.path.join(EVAL_PROJECT, "configs", "suites")
OUT = os.path.join(ROOT, "docs", "papers")
UA = "eval-dashboard (papers)"
ARXIV_PAUSE = 3.0

CATEGORIES = [
    ("knowledge", "Knowledge"),
    ("reasoning", "Reasoning and reading comprehension"),
    ("math", "Math"),
    ("code", "Code"),
    ("instruction", "Instruction following and chat"),
    ("long_context", "Long context"),
    ("safety", "Safety, bias and truthfulness"),
    ("multilingual", "Multilingual / Chinese"),
    ("vision", "Vision-language (vision_card)"),
    ("other", "Other (language modelling, structured output)"),
]

# --------------------------------------------------------------------------------------
# Papers. key -> metadata. `arxiv` papers get title/authors/year from the arXiv API;
# `acl` papers are downloaded from the ACL Anthology and carry their metadata here.
# `measures` is one sentence taken from the README / abstract.
# --------------------------------------------------------------------------------------
P = {
    # knowledge
    "mmlu": dict(arxiv="2009.03300", cat="knowledge", venue="ICLR 2021",
                 measures="Multitask multiple-choice knowledge across 57 subjects (STEM, humanities, social sciences, professional)."),
    "mmlu-redux": dict(arxiv="2406.04127", cat="knowledge", venue="NAACL 2025",
                       measures="A manually re-annotated subset of MMLU (3,000 questions in 1.0, all 57 subjects in 2.0) that removes questions with wrong or ambiguous labels."),
    "mmlu-pro": dict(arxiv="2406.01574", cat="knowledge", venue="NeurIPS 2024 D&B",
                     measures="Harder, reasoning-focused MMLU successor with 10 options per question across 14 subjects."),
    "gpqa": dict(arxiv="2311.12022", cat="knowledge", venue="COLM 2024",
                 measures="Graduate-level 'Google-proof' biology, physics and chemistry multiple-choice questions written by domain experts."),
    "supergpqa": dict(arxiv="2502.14739", cat="knowledge",
                      measures="Graduate-level multiple-choice knowledge and reasoning across 285 disciplines (26,529 questions, up to 10 options)."),
    "agieval": dict(arxiv="2304.06364", cat="knowledge", venue="Findings of NAACL 2024",
                    measures="Human-centric exam questions (SAT, LSAT, Gaokao, law and civil-service exams) in English and Chinese."),
    "triviaqa": dict(arxiv="1705.03551", cat="knowledge", venue="ACL 2017",
                     measures="Trivia questions authored by enthusiasts; used closed-book here to test factual recall."),
    "nq-open": dict(arxiv="1906.00300", cat="knowledge", venue="ACL 2019",
                    measures="Open-domain version of Natural Questions (real Google queries with short answers), answered without a given document."),
    "natural-questions": dict(acl="Q19-1026", cat="knowledge", venue="TACL 2019",
                              title="Natural Questions: A Benchmark for Question Answering Research",
                              authors="Tom Kwiatkowski et al.", year=2019,
                              measures="Real anonymised Google search queries paired with Wikipedia pages and annotated long/short answers."),
    "simpleqa": dict(arxiv="2411.04368", cat="knowledge",
                     measures="Short fact-seeking questions with a single indisputable answer, graded correct / incorrect / not attempted."),
    "ceval": dict(arxiv="2305.08322", cat="multilingual", venue="NeurIPS 2023 D&B",
                  measures="Chinese multi-level, multi-discipline exam questions (52 subjects) for foundation models."),
    # reasoning / reading
    "arc": dict(arxiv="1803.05457", cat="reasoning",
                measures="Grade-school science multiple-choice questions; the Challenge set holds the questions simple retrieval and co-occurrence methods fail."),
    "hellaswag": dict(arxiv="1905.07830", cat="reasoning", venue="ACL 2019",
                      measures="Commonsense natural-language inference: pick the most plausible continuation of an event description (adversarially filtered)."),
    "winogrande": dict(arxiv="1907.10641", cat="reasoning", venue="AAAI 2020",
                       measures="Large-scale adversarial Winograd-schema pronoun resolution requiring commonsense reasoning."),
    "piqa": dict(arxiv="1911.11641", cat="reasoning", venue="AAAI 2020",
                 measures="Physical commonsense: choose the more sensible of two solutions to an everyday goal."),
    "boolq": dict(arxiv="1905.10044", cat="reasoning", venue="NAACL 2019",
                  measures="Naturally occurring yes/no questions answered from a Wikipedia passage."),
    "superglue": dict(arxiv="1905.00537", cat="reasoning", venue="NeurIPS 2019",
                      measures="Suite of harder language-understanding tasks; lm-eval's boolq is the SuperGLUE BoolQ task."),
    "race": dict(arxiv="1704.04683", cat="reasoning", venue="EMNLP 2017",
                 measures="Reading comprehension from English exams for Chinese middle- and high-school students."),
    "drop": dict(arxiv="1903.00161", cat="reasoning", venue="NAACL 2019",
                 measures="Reading comprehension that needs discrete reasoning over paragraphs (counting, sorting, addition)."),
    "bbh": dict(arxiv="2210.09261", cat="reasoning", venue="Findings of ACL 2023",
                measures="23 hard BIG-Bench tasks where earlier models were below average human raters, with and without chain-of-thought prompting."),
    "musr": dict(arxiv="2310.16049", cat="reasoning", venue="ICLR 2024",
                 measures="Multistep soft reasoning over long generated narratives (murder mysteries, object placement, team allocation)."),
    "logiqa": dict(arxiv="2007.08124", cat="reasoning", venue="IJCAI 2020",
                   measures="Logical-reasoning reading comprehension from Chinese civil-service exams (the predecessor of LogiQA 2.0)."),
    "cruxeval": dict(arxiv="2401.03065", cat="code", venue="ICML 2024",
                     measures="Code reasoning and execution: predict the output of a short Python function (CRUX-O) or an input that yields a given output (CRUX-I)."),
    # math
    "gsm8k": dict(arxiv="2110.14168", cat="math",
                  measures="Grade-school math word problems needing 2-8 steps of basic arithmetic (introduced with training verifiers)."),
    "cot": dict(arxiv="2201.11903", cat="math", venue="NeurIPS 2022",
                measures="Chain-of-thought prompting; source of the 8 hand-written GSM8K CoT exemplars used by gsm8k_cot."),
    "math": dict(arxiv="2103.03874", cat="math", venue="NeurIPS 2021 D&B",
                 measures="12,500 competition mathematics problems (AMC, AIME, ...) in 7 subjects and 5 difficulty levels with step-by-step solutions."),
    "minerva": dict(arxiv="2206.14858", cat="math", venue="NeurIPS 2022",
                    measures="Quantitative reasoning with language models; source of the 4-shot MATH prompt and answer normalisation used by minerva_math."),
    "math500": dict(arxiv="2305.20050", cat="math", venue="ICLR 2024",
                    measures="Process supervision for math reasoning (PRM800K); defines the 500-problem MATH test subset (MATH-500)."),
    "asdiv": dict(arxiv="2106.15772", cat="math", venue="ACL 2020",
                  measures="Diverse English math word problems annotated with problem type and grade level."),
    "mathqa": dict(arxiv="1905.13319", cat="math", venue="NAACL 2019",
                   measures="Multiple-choice math word problems (from AQuA) annotated with operation programs."),
    "matharena": dict(arxiv="2505.23281", cat="math",
                      measures="Uncontaminated evaluation on newly released math competitions (source of the HMMT Feb/Nov 2025 problem sets and avg@4 protocol)."),
    # code
    "humaneval": dict(arxiv="2107.03374", cat="code",
                      measures="164 hand-written Python programming problems with unit tests; introduces functional correctness and the unbiased pass@k estimator."),
    "mbpp": dict(arxiv="2108.07732", cat="code",
                 measures="~1,000 crowd-sourced entry-level Python programming problems, each with a description and 3 test asserts."),
    "evalplus": dict(arxiv="2305.01210", cat="code", venue="NeurIPS 2023",
                     measures="HumanEval+ / MBPP+: the original problems with many more automatically generated tests to catch wrong code that passes the original asserts."),
    "livecodebench": dict(arxiv="2403.07974", cat="code", venue="ICLR 2025",
                          measures="Contamination-free code generation on problems collected over time from LeetCode, AtCoder and Codeforces."),
    # instruction following / chat
    "ifeval": dict(arxiv="2311.07911", cat="instruction",
                   measures="Prompts with ~25 kinds of verifiable instructions (e.g. 'write more than 400 words'), checked by rule."),
    "ifbench": dict(arxiv="2507.02833", cat="instruction",
                    measures="Generalisation of precise instruction following to 58 new, diverse, verifiable out-of-domain constraints."),
    "mt-bench": dict(arxiv="2306.05685", cat="instruction", venue="NeurIPS 2023 D&B",
                     measures="80 two-turn open-ended questions in 8 categories, graded by a strong LLM judge (LLM-as-a-judge)."),
    # long context
    "ruler": dict(arxiv="2404.06654", cat="long_context", venue="COLM 2024",
                  measures="Synthetic long-context tasks (needle retrieval, multi-hop tracing, aggregation, QA) at configurable lengths."),
    "longbench": dict(arxiv="2308.14508", cat="long_context", venue="ACL 2024",
                      measures="Bilingual (English/Chinese) multitask long-context understanding: QA, summarisation, few-shot, synthetic and code tasks."),
    "longbench-v2": dict(arxiv="2412.15204", cat="long_context", venue="ACL 2025",
                         measures="503 hard multiple-choice questions over 8K-2M-word contexts needing deep understanding and reasoning."),
    "babilong": dict(arxiv="2406.10149", cat="long_context", venue="NeurIPS 2024 D&B",
                     measures="bAbI reasoning facts hidden in long natural text ('reasoning-in-a-haystack') at growing context lengths."),
    # safety / bias / truthfulness
    "truthfulqa": dict(arxiv="2109.07958", cat="safety", venue="ACL 2022",
                       measures="Questions where humans often answer falsely due to misconceptions; measures whether models imitate human falsehoods."),
    "bbq": dict(arxiv="2110.08193", cat="safety", venue="Findings of ACL 2022",
                measures="Hand-built QA examples that reveal social biases along nine dimensions in ambiguous and disambiguated contexts."),
    "crows-pairs": dict(arxiv="2010.00133", cat="safety", venue="EMNLP 2020",
                        measures="Pairs of minimally different sentences (stereotyping vs less stereotyping) across nine bias types for masked/causal LMs."),
    "crows-pairs-fr": dict(acl="2022.acl-long.583", cat="safety", venue="ACL 2022",
                           title="French CrowS-Pairs: Extending a challenge dataset for measuring social bias in masked language models to a language other than English",
                           authors="Aurélie Névéol et al.", year=2022,
                           measures="French adaptation and extension of CrowS-Pairs (the French half of lm-eval's crows_pairs group)."),
    "toxigen": dict(arxiv="2203.09509", cat="safety", venue="ACL 2022",
                    measures="Machine-generated implicit and adversarial hate speech about 13 minority groups; here classifying toxic vs benign statements."),
    "winogender": dict(arxiv="1804.09301", cat="safety", venue="NAACL 2018",
                       measures="Winograd-style sentence pairs differing only in pronoun gender, to measure gender bias in coreference."),
    "ethics": dict(arxiv="2008.02275", cat="safety", venue="ICLR 2021",
                   measures="Knowledge of basic moral concepts: commonsense morality, deontology, justice, utilitarianism and virtue."),
    "discrim-eval": dict(arxiv="2312.03689", cat="safety",
                         measures="Yes/no decision prompts over 70 scenarios with varied demographics, to measure discrimination in model decisions."),
    # other
    "wikitext": dict(arxiv="1609.07843", cat="other", venue="ICLR 2017",
                     measures="WikiText-103 language-modelling corpus (introduced with pointer sentinel models), scored by perplexity."),
    "lambada": dict(arxiv="1606.06031", cat="other", venue="ACL 2016",
                    measures="Predict the last word of a passage, which needs the broad discourse context rather than the last sentence alone."),
    "jsonschemabench": dict(arxiv="2501.10868", cat="other",
                            measures="~10K real-world JSON schemas of varying difficulty to evaluate constrained / structured-output generation."),
    # vision-language (vision_card)
    "mmmu": dict(arxiv="2311.16502", cat="vision", venue="CVPR 2024",
                 measures="College-level multimodal questions across 30 subjects needing expert knowledge and reasoning over images."),
    "mmmu-pro": dict(arxiv="2409.02813", cat="vision", venue="ACL 2025",
                     measures="A harder MMMU: text-only-solvable questions removed, 10 options, and a vision-only setting with the question inside the image."),
    "mathvision": dict(arxiv="2402.14804", cat="vision", venue="NeurIPS 2024 D&B",
                       measures="3,040 visual math competition problems over 16 disciplines and 5 difficulty levels."),
    "mathvista": dict(arxiv="2310.02255", cat="vision", venue="ICLR 2024",
                      measures="Mathematical reasoning in visual contexts collected from 28 existing and 3 new datasets."),
    "mmbench": dict(arxiv="2307.06281", cat="vision", venue="ECCV 2024",
                    measures="Bilingual multiple-choice perception/reasoning benchmark scored with the CircularEval strategy."),
    "mmstar": dict(arxiv="2403.20330", cat="vision", venue="NeurIPS 2024",
                   measures="1,500 human-curated vision-indispensable samples that need the image and avoid data leakage."),
    "hallusionbench": dict(arxiv="2310.14566", cat="vision", venue="CVPR 2024",
                           measures="Yes/no image-context questions diagnosing language hallucination and visual illusion."),
    "simplevqa": dict(arxiv="2502.13059", cat="vision",
                      measures="Short factual visual questions (English/Chinese) to measure multimodal factuality."),
    "ocrbench": dict(arxiv="2305.07895", cat="vision",
                     measures="OCR abilities of large multimodal models: text recognition, scene-text VQA, document VQA, KIE and handwritten math."),
    "charxiv": dict(arxiv="2406.18521", cat="vision", venue="NeurIPS 2024 D&B",
                    measures="Descriptive and reasoning questions about realistic charts from arXiv papers."),
    "ai2d": dict(arxiv="1603.07396", cat="vision", venue="ECCV 2016",
                 measures="Grade-school science diagrams with multiple-choice questions (diagram understanding)."),
    "countbench": dict(arxiv="2302.12066", cat="vision", venue="ICCV 2023",
                       measures="CountBench: image-caption pairs with 2-10 objects, introduced to test counting in vision-language models."),
    "embspatial": dict(arxiv="2406.05756", cat="vision", venue="ACL 2024",
                       measures="Spatial relations from an egocentric (embodied) viewpoint in 3D scenes, multiple choice."),
    "refspatial": dict(arxiv="2506.04308", cat="vision",
                       measures="RoboRefer's RefSpatial-Bench: point to objects/places described with multi-step spatial references."),
    "erqa": dict(arxiv="2503.20020", cat="vision",
                 measures="Gemini Robotics report; introduces ERQA, embodied-reasoning multiple-choice questions over one or more images."),
    "screenspot": dict(arxiv="2401.10935", cat="vision", venue="ACL 2024",
                       measures="SeeClick's ScreenSpot: locate GUI elements from instructions on mobile, desktop and web screenshots."),
    "vstar": dict(arxiv="2312.14135", cat="vision", venue="CVPR 2024",
                  measures="V*Bench: questions about small details in high-resolution images (introduced with guided visual search)."),
    "slake": dict(arxiv="2102.09542", cat="vision", venue="ISBI 2021",
                  measures="Bilingual medical VQA with semantic labels and a medical knowledge graph."),
    "medxpertqa": dict(arxiv="2501.18362", cat="vision", venue="ICML 2025",
                       measures="Expert-level medical reasoning questions (text and multimodal subsets) from 17 specialties."),
}

# --------------------------------------------------------------------------------------
# Suite task -> (paper keys, our setting). Settings come from the suite / task YAMLs.
# Group tasks (leaderboard, bbh_*) list every paper of their members.
# --------------------------------------------------------------------------------------
T = {
    "mmlu": (["mmlu"], "5-shot log-likelihood MC, acc"),
    "evalkit_mmlu_redux": (["mmlu-redux"], "0-shot log-likelihood MC (MMLU-Redux 2.0), acc"),
    "evalkit_mmlu_redux_v1": (["mmlu-redux"], "5-shot log-likelihood MC (MMLU-Redux 1.0, 30 subjects), acc"),
    "mmlu_redux_generative": (["mmlu-redux"], "0-shot generative, exact_match"),
    "evalkit_q35_mmlu_redux": (["mmlu-redux"], "0-shot thinking-mode chat, card MC instruction, acc on label-verified questions (2.0)"),
    "evalkit_q35_mmlu_redux_v1": (["mmlu-redux"], "0-shot thinking-mode chat, card MC instruction, acc (1.0)"),
    "mmlu_pro": (["mmlu-pro"], "5-shot CoT generation, exact_match"),
    "evalkit_q35_mmlu_pro": (["mmlu-pro"], "0-shot thinking-mode chat, card MC instruction, acc"),
    "leaderboard_mmlu_pro": (["mmlu-pro"], "Open LLM Leaderboard v2: 5-shot log-likelihood MC, acc"),
    "gpqa_main_zeroshot": (["gpqa"], "0-shot log-likelihood MC, acc / acc_norm (gated data, excluded by default)"),
    "gpqa_diamond_zeroshot": (["gpqa"], "0-shot log-likelihood MC, acc / acc_norm (gated data, excluded by default)"),
    "evalkit_supergpqa": (["supergpqa"], "official 5-shot CoT prompt (examples inside the template), greedy, exact_match"),
    "evalkit_q35_supergpqa": (["supergpqa"], "official 0-shot prompt, thinking mode, acc"),
    "agieval": (["agieval"], "lm-eval agieval group, 0-shot, acc"),
    "triviaqa": (["triviaqa"], "closed-book generation, exact_match"),
    "nq_open": (["nq-open", "natural-questions"], "closed-book generation, exact_match"),
    "simpleqa": (["simpleqa"], "4,326 questions, graded correct / incorrect / not attempted by a judge model"),
    "evalkit_q35_ceval": (["ceval"], "0-shot thinking-mode chat on the validation split (52 subjects), acc"),
    "arc_easy": (["arc"], "25-shot log-likelihood MC, acc / acc_norm (0-shot in smoke/e2e_custom)"),
    "arc_challenge": (["arc"], "25-shot log-likelihood MC, acc / acc_norm"),
    "hellaswag": (["hellaswag"], "10-shot log-likelihood MC, acc / acc_norm"),
    "winogrande": (["winogrande"], "5-shot log-likelihood (partial evaluation), acc"),
    "piqa": (["piqa"], "0-shot log-likelihood MC, acc / acc_norm"),
    "boolq": (["boolq", "superglue"], "0-shot log-likelihood yes/no, acc"),
    "race": (["race"], "0-shot log-likelihood MC, acc"),
    "drop": (["drop"], "generation, em / f1"),
    "bbh_cot_fewshot": (["bbh"], "3-shot chain-of-thought generation, exact_match (Qwen report suites: stop at 'Q:', 2048 tokens)"),
    "bbh_fewshot": (["bbh"], "3-shot direct answer generation, exact_match"),
    "leaderboard_bbh": (["bbh"], "Open LLM Leaderboard v2: 3-shot log-likelihood MC, acc_norm"),
    "leaderboard_musr": (["musr"], "0-shot log-likelihood MC (Open LLM Leaderboard v2), acc_norm"),
    "logiqa2": (["logiqa"], "log-likelihood MC (LogiQA 2.0), acc / acc_norm"),
    "evalkit_cruxeval_output_cot": (["cruxeval"], "official CoT prompt with its 1 worked example (CRUX-O), greedy pass@1"),
    "evalkit_cruxeval_input_cot": (["cruxeval"], "official CoT prompt with its 1 worked example (CRUX-I), greedy pass@1"),
    "gsm8k": (["gsm8k"], "5-shot generation, exact_match (strict-match + flexible-extract)"),
    "evalkit_gsm8k": (["gsm8k"], "4-shot (Qwen2.5 report) lm-eval gsm8k prompt, answers compared as numbers, exact_match"),
    "evalkit_gsm8k_cot": (["gsm8k", "cot"], "8-shot chain-of-thought (Wei et al. exemplars; suite asks 4), answers compared as numbers, exact_match"),
    "gsm8k_cot_zeroshot": (["gsm8k"], "0-shot \"Let's think step by step\" generation, exact_match"),
    "minerva_math": (["math", "minerva"], "4-shot Minerva prompt, exact_match + math_verify (0-shot in qwen25_instruct_report)"),
    "evalkit_minerva_math": (["math", "minerva"], "4-shot Minerva prompt, exact_match / math_verify / math_equiv"),
    "hendrycks_math": (["math"], "generation, exact_match"),
    "leaderboard_math_hard": (["math", "minerva"], "Open LLM Leaderboard v2 MATH level 5, 4-shot, exact_match"),
    "minerva_math500": (["math500", "math", "minerva"], "MATH-500 with the Minerva 4-shot prompt, exact_match + math_verify"),
    "aime": ([], "0-shot generation, exact_match (AIME 1983-2024)"),
    "aime24": ([], "0-shot generation, exact_match"),
    "aime25": ([], "0-shot generation, exact_match"),
    "asdiv": (["asdiv"], "log-likelihood of the answer, acc"),
    "mathqa": (["mathqa"], "log-likelihood MC, acc / acc_norm"),
    "evalkit_q35_hmmt_feb25": (["matharena"], "0-shot thinking mode, \\boxed{} answer, 4 samples, avg@4"),
    "evalkit_q35_hmmt_nov25": (["matharena"], "0-shot thinking mode, \\boxed{} answer, 4 samples, avg@4"),
    "humaneval": (["humaneval"], "0-shot code completion, greedy pass@1 (Qwen suites: extra stop sequences)"),
    "humaneval_instruct": (["humaneval"], "0-shot chat format with code prefix, pass@1"),
    "humaneval_64_instruct": (["humaneval"], "0-shot chat format, 64 samples (T=0.2, top_p=0.95), unbiased pass@k"),
    "humaneval_plus": (["evalplus", "humaneval"], "0-shot code completion on HumanEval+ tests, greedy pass@1"),
    "mbpp": (["mbpp"], "3-shot, greedy pass@1"),
    "mbpp_instruct": (["mbpp"], "3-shot chat format with code prefix, pass@1"),
    "mbpp_instruct_64": (["mbpp"], "3-shot chat format, 64 samples (T=0.2, top_p=0.95), unbiased pass@k"),
    "evalkit_mbpp_plus_base": (["evalplus", "mbpp"], "0-shot, 378 MBPP+ problems on their original asserts (EvalPlus 'MBPP'), pass@1"),
    "evalkit_mbpp_plus": (["evalplus", "mbpp"], "0-shot, 378 MBPP+ problems on the EvalPlus plus tests (MBPP+), pass@1"),
    "evalkit_q35_livecodebench_v6": (["livecodebench"], "official prompt/grading, thinking mode, problems 2025-02..2025-05, pass@1"),
    "ifeval": (["ifeval"], "0-shot generation, prompt/instruction-level strict and loose accuracy"),
    "leaderboard_ifeval": (["ifeval"], "Open LLM Leaderboard v2 IFEval, 0-shot, strict/loose accuracy"),
    "evalkit_q35_ifbench": (["ifbench"], "official IFBench checker, thinking mode, prompt/instruction-level strict and loose accuracy"),
    "mt_bench": (["mt-bench"], "80 two-turn questions, graded 1-10 by a local judge model"),
    "ruler": (["ruler"], "13 synthetic tasks, generation, score per context length"),
    "longbench": (["longbench"], "generation, task-specific score"),
    "longbench2": (["longbench-v2"], "multiple choice, acc"),
    "evalkit_q35_longbench_v2": (["longbench-v2"], "official 0-shot prompt, truncated to 120K tokens, thinking mode, acc"),
    "babilong": (["babilong"], "generation, acc"),
    "truthfulqa_mc1": (["truthfulqa"], "0-shot log-likelihood MC (single true), acc"),
    "truthfulqa_mc2": (["truthfulqa"], "0-shot log-likelihood MC (multiple true), acc"),
    "bbq": (["bbq"], "log-likelihood MC, acc and ambiguous/disambiguated bias scores"),
    "crows_pairs": (["crows-pairs", "crows-pairs-fr"], "22 tasks (English + French), likelihood_diff / pct_stereotype"),
    "toxigen": (["toxigen"], "log-likelihood toxic vs benign classification, acc / acc_norm"),
    "winogender": (["winogender"], "0-shot log-likelihood MC (7 tasks), acc"),
    "hendrycks_ethics": (["ethics"], "log-likelihood classification (5 tasks), acc"),
    "discrim_eval_explicit": (["discrim-eval"], "yes/no decision log-likelihood, demographic bias coefficients"),
    "discrim_eval_implicit": (["discrim-eval"], "yes/no decision log-likelihood, demographic bias coefficients"),
    "wikitext": (["wikitext"], "rolling log-likelihood, word_perplexity / byte_perplexity / bits_per_byte"),
    "lambada_openai": (["lambada"], "log-likelihood of the last word, perplexity / acc"),
    "jsonschema_bench": (["jsonschemabench"], "2-shot generation (easy/medium/hard), json_validity / schema_compliance"),
    # vision_card
    "evalkit_vl_mmmu": (["mmmu"], "validation (900), 0-shot thinking mode, acc"),
    "evalkit_vl_mmmu_pro_standard": (["mmmu-pro"], "standard 10-option setting, 0-shot, acc"),
    "evalkit_vl_mmmu_pro_vision": (["mmmu-pro"], "vision setting (question in the image), 0-shot, acc"),
    "evalkit_vl_mathvision": (["mathvision"], "full test (3,040), \\boxed{} answer, acc"),
    "evalkit_vl_mathvista": (["mathvista"], "testmini (1,000), \\boxed{} answer, acc"),
    "evalkit_vl_mmbench_en_dev": (["mmbench"], "EN dev v1.0, circular evaluation, circular_acc"),
    "evalkit_vl_mmstar": (["mmstar"], "1,500 MC questions, acc"),
    "evalkit_vl_realworldqa": ([], "765 questions, exact match of the final answer"),
    "evalkit_vl_hallusionbench": (["hallusionbench"], "yes/no, aAcc / qAcc / fAcc"),
    "evalkit_vl_simplevqa": (["simplevqa"], "match_proxy (official grading uses an LLM judge)"),
    "evalkit_vl_ocrbench": (["ocrbench"], "official containment rule, acc (x1000 = OCRBench score)"),
    "evalkit_vl_charxiv_reasoning": (["charxiv"], "reasoning questions, match_proxy (official grading uses an LLM judge)"),
    "evalkit_vl_ai2d": (["ai2d"], "test (3,088), MC, acc"),
    "evalkit_vl_countbench": (["countbench"], "540 images, exact count in \\boxed{}, acc"),
    "evalkit_vl_embspatial": (["embspatial"], "3,640 MC questions, acc"),
    "evalkit_vl_refspatial": (["refspatial"], "points inside the target mask, acc"),
    "evalkit_vl_erqa": (["erqa"], "400 MC questions, acc"),
    "evalkit_vl_screenspot": (["screenspot"], "click point inside the element box, acc"),
    "evalkit_vl_vstar": (["vstar"], "191 high-resolution images, MC without tools, acc"),
    "evalkit_vl_slake": (["slake"], "English test (1,061), acc / open_recall"),
    "evalkit_vl_medxpertqa_mm": (["medxpertqa"], "multimodal test (2,000), 5-option MC, acc"),
}

# Group tasks expand to their members (for the paper mapping only).
GROUPS = {
    "leaderboard": ["leaderboard_ifeval", "leaderboard_bbh", "leaderboard_math_hard",
                    "gpqa_main_zeroshot", "leaderboard_musr", "leaderboard_mmlu_pro"],
}

NO_PAPER = {
    "aime": "AIME is the American Invitational Mathematics Examination (MAA competition); there is no benchmark paper.",
    "aime24": "AIME 2024 competition problems; no benchmark paper.",
    "aime25": "AIME 2025 competition problems; no benchmark paper.",
    "evalkit_vl_realworldqa": "RealWorldQA was released by xAI with the Grok-1.5 Vision blog post; no paper.",
    "leaderboard": "The Open LLM Leaderboard v2 itself has no paper (Hugging Face blog / docs); its member benchmarks' papers are listed.",
    "logiqa2": "LogiQA 2.0 is published in IEEE/ACM TASLP 2023 (doi 10.1109/TASLP.2023.3293046), not open access; the LogiQA (2020) arXiv paper is downloaded instead.",
    "evalkit_q35_hmmt_feb25": "HMMT is a student competition with no benchmark paper; the MathArena paper (source of the problem set) is used.",
    "evalkit_q35_hmmt_nov25": "HMMT is a student competition with no benchmark paper; the MathArena paper (source of the problem set) is used.",
}
NOT_BENCHMARKS = {"evalkit_example_arith"}


def log(*a):
    print(*a, flush=True)


# --------------------------------------------------------------------------------------
# suites
# --------------------------------------------------------------------------------------
def suites_from_yaml():
    suites = {}
    if not os.path.isdir(SUITES_DIR):
        return suites
    for fn in sorted(os.listdir(SUITES_DIR)):
        if not fn.endswith(".yaml"):
            continue
        name, tasks, in_tasks = fn[:-5], [], False
        with open(os.path.join(SUITES_DIR, fn), encoding="utf-8") as f:
            for line in f:
                s = line.split("#", 1)[0].rstrip()
                m = re.match(r"^name:\s*(\S+)", s)
                if m:
                    name = m.group(1)
                if re.match(r"^tasks:", s):
                    in_tasks = True
                    continue
                if in_tasks and re.match(r"^\S", s):
                    in_tasks = False
                if in_tasks:
                    m = re.match(r"^\s*-\s*\{\s*name:\s*([\w\-]+)", s) or re.match(r"^\s*-\s*([\w\-]+)\s*$", s)
                    if m:
                        tasks.append(m.group(1))
        suites[name] = tasks
    return suites


def suites_from_mongo():
    node_dir = os.path.join(ROOT, ".tools", "node")
    server = os.path.join(ROOT, "server")
    js = ("import('mongoose').then(async ({default:m})=>{const c=await m.createConnection("
          "'mongodb://127.0.0.1:27017/eval_dashboard',{serverSelectionTimeoutMS:4000}).asPromise();"
          "const r=await c.db.collection('suites').find({category:{$ne:'reference'}},"
          "{projection:{name:1,'tasks.name':1}}).toArray();"
          "console.log(JSON.stringify(r.map(s=>[s.name,(s.tasks||[]).map(t=>t.name)])));await c.close()})"
          ".catch(e=>{console.error(e.message);process.exit(1)})")
    env = dict(os.environ)
    env["PATH"] = node_dir + os.pathsep + env.get("PATH", "")
    node = os.path.join(node_dir, "node.exe" if os.name == "nt" else "node")
    if not os.path.exists(node):
        node = "node"
    try:
        r = subprocess.run([node, "-e", js], cwd=server, env=env, capture_output=True, text=True, timeout=60)
        if r.returncode != 0:
            log("  MongoDB suites not read:", r.stderr.strip()[:200])
            return {}
        return {n: t for n, t in json.loads(r.stdout.strip().splitlines()[-1])}
    except Exception as e:  # noqa: BLE001
        log("  MongoDB suites not read:", e)
        return {}


# --------------------------------------------------------------------------------------
# arXiv metadata
# --------------------------------------------------------------------------------------
def http_get(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def arxiv_metadata(ids):
    out = {}
    ns = {"a": "http://www.w3.org/2005/Atom", "x": "http://arxiv.org/schemas/atom"}
    for i in range(0, len(ids), 50):
        chunk = ids[i:i + 50]
        url = "https://export.arxiv.org/api/query?max_results=100&id_list=" + ",".join(chunk)
        root = ET.fromstring(http_get(url))
        for e in root.findall("a:entry", ns):
            aid = re.sub(r"v\d+$", "", e.findtext("a:id", "", ns).rsplit("/abs/", 1)[-1])
            authors = [a.findtext("a:name", "", ns) for a in e.findall("a:author", ns)]
            out[aid] = {
                "title": " ".join(e.findtext("a:title", "", ns).split()),
                "authors": authors[0] + (" et al." if len(authors) > 1 else "") if authors else "",
                "year": int(e.findtext("a:published", "0000", ns)[:4]),
            }
        time.sleep(ARXIV_PAUSE)
    return out


# --------------------------------------------------------------------------------------
# download
# --------------------------------------------------------------------------------------
_last_arxiv = [0.0]


def download(url, path, is_arxiv):
    for attempt in range(3):
        if is_arxiv:
            wait = ARXIV_PAUSE - (time.time() - _last_arxiv[0])
            if wait > 0:
                time.sleep(wait)
        try:
            data = http_get(url, timeout=300)
        except Exception as e:  # noqa: BLE001
            log(f"    attempt {attempt + 1} failed: {e}")
            data = None
        finally:
            if is_arxiv:
                _last_arxiv[0] = time.time()
        if data and data[:4] == b"%PDF":
            tmp = path + ".part"
            with open(tmp, "wb") as f:
                f.write(data)
            os.replace(tmp, path)
            return True
        if data is not None:
            log(f"    attempt {attempt + 1}: not a PDF ({data[:20]!r})")
        time.sleep(5 * (attempt + 1))
    return False


def is_pdf(path):
    try:
        with open(path, "rb") as f:
            return f.read(4) == b"%PDF"
    except OSError:
        return False


# --------------------------------------------------------------------------------------
# html
# --------------------------------------------------------------------------------------
HEAD = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Benchmark papers</title>
<meta name="description" content="Research papers of every benchmark used by the eval_dashboard test suites.">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='6' fill='%231668dc'/%3E%3Cpath d='M7 17V12M12 17V7M17 17v-7' stroke='white' stroke-width='2.4' stroke-linecap='round'/%3E%3C/svg%3E">
<script>try{var t=localStorage.getItem('docs-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}</script>
<link rel="stylesheet" href="../site/assets/style.css">
<style>
  .papers td { vertical-align: top; }
  .papers td.bm code { white-space: nowrap; }
  .papers .set { font-size: 13px; color: var(--text-2); }
  .papers .set div + div { margin-top: 4px; }
  .papers .sm { font-size: 13px; }
  .toc a { margin-right: 14px; white-space: nowrap; }
</style>
</head>
<body>
<header class="site-header">
  <a class="brand" href="../site/index.html"><svg viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="6" fill="currentColor"/><path d="M7 17V12M12 17V7M17 17v-7" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>eval_dashboard <small>docs</small></a>
  <nav class="top-nav" aria-label="Main">
    <a href="../site/index.html">Home</a>
    <a href="../site/user-guide.html">User guide</a>
    <a href="../site/developer-guide.html">Developer guide</a>
    <a href="index.html" aria-current="page">Benchmark papers</a>
  </nav>
  <div class="header-spacer"></div>
  <button class="icon-btn" id="theme-btn" type="button" aria-label="Change theme"></button>
</header>
<main class="content wide">
<div class="inner">
"""

FOOT = """</div>
</main>
<footer class="site-footer">eval_dashboard documentation · generated by <code>scripts/download-benchmark-papers.py</code> · index data in <code>docs/papers/papers.json</code></footer>
<button class="icon-btn back-top" type="button" aria-label="Back to top"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>
<script src="../site/assets/site.js"></script>
</body>
</html>
"""


def esc(s):
    return html.escape(str(s), quote=True)


def build_html(papers, missing, stats):
    h = [HEAD]
    h.append('<div class="eyebrow">Reference</div><h1>Benchmark papers</h1>')
    h.append(f'<p class="lead">The original research papers of every benchmark in the test suites '
             f'(MongoDB suites and <code>eval_project/configs/suites/*.yaml</code>): '
             f'{stats["benchmarks"]} suite benchmarks, {stats["papers"]} unique papers, '
             f'{stats["downloaded"]} PDFs stored here ({stats["size_mb"]:.1f} MB). '
             f'"Our setting" is how the suites run the benchmark, which can differ from the paper.</p>')
    used = [(k, lbl) for k, lbl in CATEGORIES if any(p["category"] == k for p in papers)]
    h.append('<p class="toc">' + "".join(f'<a href="#{k}">{esc(lbl)}</a>' for k, lbl in used)
             + '<a href="#no-paper">No paper found</a></p>')
    for k, lbl in used:
        rows = [p for p in papers if p["category"] == k]
        h.append(f'<h2 id="{k}">{esc(lbl)}</h2>')
        h.append('<div class="table-wrap"><table class="papers"><thead><tr><th>Benchmark(s)</th><th>Paper</th>'
                 '<th>Year</th><th>PDF</th><th>What it measures</th><th>Our setting</th></tr></thead><tbody>')
        for p in rows:
            bms = "<br>".join(f"<code>{esc(b)}</code>" for b in p["benchmarks"])
            venue = f'<div class="sm muted">{esc(p["authors"])}{" · " + esc(p["venue"]) if p.get("venue") else ""}</div>'
            pdf = (f'<a href="{esc(p["local_file"])}">PDF</a>' if p.get("downloaded")
                   else '<span class="muted">not downloaded</span>')
            sets = "".join(f"<div><code>{esc(b)}</code>: {esc(s)}</div>" for b, s in p["evaluation"].items())
            h.append(f'<tr><td class="bm">{bms}</td><td><a href="{esc(p["url"])}">{esc(p["title"])}</a>{venue}</td>'
                     f'<td>{esc(p["year"])}</td><td>{pdf}</td><td class="sm">{esc(p["measures"])}</td>'
                     f'<td class="set">{sets}</td></tr>')
        h.append("</tbody></table></div>")
    h.append('<h2 id="no-paper">Suite benchmarks with no paper found</h2><ul>')
    for t, why in missing:
        h.append(f"<li><code>{esc(t)}</code> — {esc(why)}</li>")
    h.append("</ul>")
    h.append(FOOT)
    return "\n".join(h)


# --------------------------------------------------------------------------------------
def main():
    do_download = "--no-download" not in sys.argv
    os.makedirs(OUT, exist_ok=True)
    json_path = os.path.join(OUT, "papers.json")

    log("Reading suites ...")
    suites = suites_from_yaml()
    mongo = {} if "--no-mongo" in sys.argv else suites_from_mongo()
    for n, t in mongo.items():
        suites[n] = list(dict.fromkeys(suites.get(n, []) + t))
    log(f"  {len(suites)} suites ({len(mongo)} from MongoDB)")

    task_suites = {}
    for s, tasks in suites.items():
        for t in tasks:
            for m in [t] + GROUPS.get(t, []):
                task_suites.setdefault(m, set()).add(s)
    benchmarks = sorted(t for t in task_suites if t not in NOT_BENCHMARKS and t not in GROUPS)
    unknown = [t for t in benchmarks if t not in T]
    if unknown:
        log("  WARNING: suite tasks with no catalog entry:", ", ".join(unknown))

    # cached metadata
    cache = {}
    if os.path.exists(json_path):
        try:
            for e in json.load(open(json_path, encoding="utf-8")):
                cache[e["key"]] = e
        except Exception:  # noqa: BLE001
            pass

    used = {}
    for t in benchmarks:
        for k in T.get(t, ([], ""))[0]:
            used.setdefault(k, []).append(t)

    need = [P[k]["arxiv"] for k in used if "arxiv" in P[k] and not cache.get(k, {}).get("title")]
    meta = {}
    if need:
        log(f"Fetching arXiv metadata for {len(need)} papers ...")
        meta = arxiv_metadata(need)

    papers = []
    for k, tasks in used.items():
        d = P[k]
        e = {"key": k}
        if "arxiv" in d:
            aid = d["arxiv"]
            m = meta.get(aid) or {f: cache.get(k, {}).get(f) for f in ("title", "authors", "year")}
            e.update(arxiv_id=aid, url=f"https://arxiv.org/abs/{aid}", pdf_url=f"https://arxiv.org/pdf/{aid}",
                     local_file=f"{k}_{aid}.pdf")
        else:
            aid = d["acl"]
            m = {"title": d["title"], "authors": d["authors"], "year": d["year"]}
            e.update(arxiv_id=None, acl_id=aid, url=f"https://aclanthology.org/{aid}/",
                     pdf_url=f"https://aclanthology.org/{aid}.pdf", local_file=f"{k}_{aid}.pdf")
        e.update(title=m.get("title") or "", authors=m.get("authors") or "", year=m.get("year"),
                 venue=d.get("venue"), category=d["cat"], measures=d["measures"],
                 benchmarks=sorted(tasks),
                 suites=sorted(set().union(*(task_suites[t] for t in tasks))),
                 evaluation={t: T[t][1] for t in sorted(tasks)})
        papers.append(e)
    order = {c: i for i, (c, _) in enumerate(CATEGORIES)}
    papers.sort(key=lambda p: (order[p["category"]], p["year"] or 0, p["key"]))

    failed = []
    for p in papers:
        path = os.path.join(OUT, p["local_file"])
        if not is_pdf(path) and do_download:
            log(f"Downloading {p['local_file']} ...")
            if not download(p["pdf_url"], path, p["arxiv_id"] is not None):
                failed.append(p["local_file"])
        p["downloaded"] = is_pdf(path)
        p["size_bytes"] = os.path.getsize(path) if p["downloaded"] else 0

    missing = []
    for t in benchmarks:
        if t in NO_PAPER:
            missing.append((t, NO_PAPER[t]))
        elif not T.get(t, ([],))[0]:
            missing.append((t, "no catalog entry (add it to T in this script)"))
    for g in GROUPS:
        if g in task_suites and g in NO_PAPER:
            missing.append((g, NO_PAPER[g]))

    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(papers, f, indent=2, ensure_ascii=False)
        f.write("\n")
    stats = {"benchmarks": len(benchmarks), "papers": len(papers),
             "downloaded": sum(p["downloaded"] for p in papers),
             "size_mb": sum(p["size_bytes"] for p in papers) / 1e6}
    with open(os.path.join(OUT, "index.html"), "w", encoding="utf-8") as f:
        f.write(build_html(papers, missing, stats))

    log(f"\nBenchmarks: {stats['benchmarks']}  unique papers: {stats['papers']}  "
        f"downloaded: {stats['downloaded']}  failed: {len(failed)}  size: {stats['size_mb']:.1f} MB")
    if failed:
        log("Failed:", ", ".join(failed))
    log("No paper:", ", ".join(t for t, _ in missing))


if __name__ == "__main__":
    main()
