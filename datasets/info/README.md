# Dataset metadata: notes

`benchmarks.json` (in this folder) has one entry for each of the 81 active datasets. Each entry gives the title, authors, organisation, release month, paper, homepage, licence, description, subjects, current setup, recommended setup, verdict and reason. Entries marked `"unverified": true` use facts from memory: paper links, dates and licences of well-known benchmarks. Entries marked `false` were checked against the web or the project sources this session: Open LLM Leaderboard v2 docs, the Qwen3.5-4B card, MMLU-Pro `evaluate_from_api.py`, LongBench `pred.py`, the SuperGPQA, IFBench, LiveCodeBench and MathArena repos, the JSONSchemaBench and discrim-eval arXiv pages, and the LogiQA 2.0 IEEE page.

Verdicts: **ok 51, check 25, change 5**.

## change (5)

| dataset | why |
|---|---|
| bbh_cot_fewshot | In the `reasoning`/`all` suites the YAML stop `"Q"` cuts the chain of thought at the first capital Q, and 1,024 tokens truncates long traces. The qwen2.5/qwen3 report suites already override this with `until ["</s>","Q:","\n\n"]` and `max_gen_toks 2048`. Apply the same override in `reasoning`/`all`. |
| drop | Runs 0-shot with stop `"."`, so decimals are cut (`2.5` becomes `2`). Published numbers are 3-shot F1. Set `num_fewshot: 3` and a newline stop. |
| hendrycks_math | 0-shot, no exemplars, no boxed instruction, strict string match: no published protocol looks like this. Use `minerva_math` for base models and a 0-shot `\boxed{}` prompt for chat models, or drop it from `math`. |
| longbench2 | lm-eval scores it by log-likelihood and cuts the start of the context at the profile's `max_length` (65,536). The official method generates an answer and middle-truncates to 128k (T 0.1). For chat models, use `evalkit_q35_longbench_v2` with a non-thinking profile. |
| mmlu_redux_generative | The filter takes the first capital A–D anywhere in the reply, so chat-model scores are unreliable. Use a JSON-`answer` / dedicated-extractor format instead. |

## check (25)

- **aime, aime24, aime25**: one greedy run, no `\boxed{}` instruction. Reports use sampling (T 0.6–1.0) averaged over 16–64 runs. The 1983–2024 `aime` set is not a reported benchmark and is contaminated.
- **minerva_math500**: the 4-shot "Problem:" prompt is for base models. MATH-500 is reported for chat/reasoning models with a 0-shot boxed prompt.
- **gsm8k_cot_zeroshot**: strict-match needs "The answer is N.", which chat models rarely write. Read flexible-extract.
- **mmlu_pro**: lm-eval has only the first extraction regex; the official script has 3 regexes and 4,000 tokens. Expect 1–3 points lower.
- **evalkit_mmlu_redux**: runs 0-shot in `core`/`all`, while the Qwen base reports use 5-shot.
- **gpqa_main/diamond_zeroshot**: log-likelihood MC matches only the Leaderboard v2 style. Model cards use 0-shot CoT generation. The data is gated and currently excluded.
- **leaderboard** (group): the HF leaderboard averages normalised scores (random baseline subtracted) and includes GPQA. The raw aggregate without GPQA is not comparable. The individual `leaderboard_*` tasks are ok.
- **evalkit_q35_ifbench**: the card does not name its metric. The IFBench paper reports prompt-level **loose** accuracy, but evalkit maps `prompt_level_strict_acc`.
- **evalkit_q35_ceval**: scored on the validation split because the test labels are hidden. The card does not say which split it used.
- **humaneval_64_instruct, mbpp_instruct_64**: T 0.2 is the Codex optimum for pass@1. For pass@32/64 the Codex paper's optimum is about 0.8. `mbpp_instruct_64` also has a 256-token limit.
- **mbpp_instruct**: `max_gen_toks 256` can truncate chat answers. Raise it to about 1024.
- **nq_open, triviaqa**: 0-shot, with stops `","` and `"."` that cut answers like "Washington, D.C.". Reports use 1/5/64-shot. Use 5-shot with a newline stop.
- **longbench (v1)**: lm-eval left-truncates; the official method middle-truncates and skips the chat template on the few-shot and code datasets.
- **ruler**: tests only 4K unless `max_seq_lengths` metadata is set. Published numbers average 4K–128K.
- **babilong**: without `max_seq_lengths` it uses config `"0k"`, i.e. plain bAbI with no haystack. Set string lengths such as `"4k"`, `"32k"`.
- **jsonschema_bench**: unconstrained generation. The paper evaluates constrained-decoding engines, so the numbers are not comparable.
- **asdiv**: log-likelihood of the gold answer string, not a solved answer.
- **agieval**: no shot count set and not in any suite. Reports use English 3–5-shot.
- **mt_bench, simpleqa**: generation follows FastChat and simple-evals, but the local judge differs from the GPT-4 / GPT-4o graders. Compare only runs graded by the same judge.

## What "q35" means

`q35` = **Qwen3.5**. The `evalkit_q35_*` tasks reproduce the text benchmarks on the **Qwen3.5-4B model card** in thinking mode. This is stated in:
- `D:\cosmos\eval_project\doc\development\extending\qwen35-tasks.html`, "Case study: the Qwen3.5 model-card tasks (tasks/qwen35/)": "how the tasks for the Qwen3.5-4B model card were built".
- The header comment of each `D:\cosmos\eval_project\tasks\qwen35\*.yaml`, e.g. `mmlu_pro.yaml`: "Qwen3.5 model-card benchmark, thinking-mode chat version".
- The `tasks/qwen35/utils.py` docstring: "Chat-model (thinking) versions of the knowledge benchmarks on the Qwen3.5 model card".
- `configs/suites/qwen35_card.yaml`, with reference values in `configs/references/qwen35_card.yaml`.

The Markdown sources (`doc/src`, per `mkdocs.yml`) are not in the read-only copy; only the built HTML is.

The tasks follow the card's "Standardize Output Format" advice. Multiple choice uses `"answer": "C"` JSON; maths uses "Please reason step by step, and put your final answer within \boxed{}." Where an official harness exists, they follow it (SuperGPQA, LongBench v2, IFBench, LiveCodeBench).

The card's generation settings were checked at huggingface.co/Qwen/Qwen3.5-4B:
- Thinking mode: T 1.0, top_p 0.95, top_k 20, presence_penalty 1.5.
- 32,768 output tokens in general; 81,920 for competition maths and code.

They match `configs/models/qwen3.5-4b-thinking.yaml`.

## General findings on generation settings

1. **Precedence** (`src/evalkit/generation.py: task_overrides`; later wins):
   1. lm-eval defaults
   2. task YAML `generation_kwargs`
   3. profile `gen_kwargs` (skipped for tasks with `do_sample: true`, such as pass@k)
   4. suite-entry `gen_kwargs`
   5. profile `task_gen_kwargs` (glob on task or entry name)

   The profile `max_gen_toks` applies only when nothing else sets a limit. This affects minerva_math, hendrycks_math, gsm8k, drop, nq_open and triviaqa, so their output budget depends on the profile (1024 / 2048 / 32768).
2. **Base vs chat**: few-shot plain-text prompts with `apply_chat_template: false` reproduce base-model reports: Open LLM v1 shot counts, and the Qwen2.5/Qwen3 base reports in `qwen25_base_report` / `qwen3_base_report`. Chat models need `*_instruct` code tasks, the chat template, and few-shot as multi-turn (lm-eval default `fewshot_as_multiturn=True`, as Leaderboard v2 requires). Plain `humaneval`/`mbpp` with a chat template score near 0.
3. **Thinking models** need large budgets: 32,768 tokens in general and 81,920 for competition maths/code (Qwen3.5 card). They also need a large `max_length` (262,144 for LongBench v2 plus output), and the thinking text must be removed before scoring. Base-model YAMLs (stops like `Question:`, `Q:`, `\n\n`, 1,024–2,048 tokens) cut reasoning off, which is why the `evalkit_q35_*` tasks exist.
4. **Log-likelihood tasks** (MMLU, ARC, HellaSwag, leaderboard_bbh/mmlu_pro/musr, GPQA zeroshot, LongBench2 MC, the bias sets) ignore sampling parameters. Only the shot count and chat-template choice matter.
5. **Small sets are noisy**: AIME, HMMT and LiveCodeBench-window runs need several sampled runs (avg@k). Greedy single runs on 30 problems have about ±8 points of noise.
6. **Long-context suites** (ruler, babilong) silently default to a short context unless lengths are passed as metadata. lm-eval truncates from the left, unlike the official LongBench middle truncation.
7. **Stop sequences** inherited from lm-eval (`"Q"` in BBH; `"."` and `","` in DROP, NQ and TriviaQA) are the most common silent source of low scores.

## Not identified / caveats

All 81 were identified. The following could not be confirmed:
- The JSONSchemaBench licence (no LICENSE found by search).
- Some HF-card licences shown as "unknown" in the catalog: hellaswag, piqa, winogrande, toxigen, triviaqa, MATH-500.
- The exact BABILong data licence.
