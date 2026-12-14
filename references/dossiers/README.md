# Model dossiers (Reference section)

Sourced background facts for the public models in the dashboard's Reference section. Every fact carries the URL
it came from. Nothing in here was filled in from memory: if no fetched source stated a fact, the fact was left out.

## Contents

| Path | What |
|---|---|
| `architecture.json` | Per-model architecture, keyed by the reference model name. Fields are copied from each model's Hugging Face `config.json`. |
| `families/*.yaml` | One dossier per family or generation, written from technical reports, official model cards and blogs. Every fact has a verbatim `quote` and its `source` URL. |
| `check.json` | Output of the last quote check: per file, the number of facts, the number verified and any failures. |

Downloads are cached in `runtime/references/dossiers/`:
- `configs/`: the raw config.json files.
- `api/`: Hugging Face API metadata.
- `sources/`: the raw and text versions of each report, card and blog. `sources/index.tsv` maps each cache file to its URL.
- `refmodels.json`: an export of the reference model profiles (`name`, `hfId`, `family`, ...).

## How it was built

Script: `scripts/reference-sources/dossiers.py` (Python stdlib + PyYAML).

```
python scripts/reference-sources/dossiers.py arch [--refresh]     # Part A -> architecture.json
python scripts/reference-sources/dossiers.py fetch URL ...         # download + cache a source (HTML -> text, MathML -> alttext)
python scripts/reference-sources/dossiers.py grep URL REGEX ...    # sentences of a cached source matching all regexes
python scripts/reference-sources/dossiers.py check [--drop] [FILE] # every quote must occur in its cached source
python scripts/reference-sources/dossiers.py readme                # regenerate the tables below
```

To refresh the model list first, export it again (read-only query) into `runtime/references/dossiers/refmodels.json`:

```
cd server && PATH="../.tools/node:$PATH" node -e "import('mongoose').then(async ({default:m})=>{const c=await m.createConnection('mongodb://127.0.0.1:27017/eval_dashboard').asPromise();const r=await c.db.collection('modelprofiles').find({category:'reference'},{projection:{name:1,reference:1}}).toArray();console.log(JSON.stringify(r.map(x=>({name:x.name,...x.reference}))));await c.close()})" > ../runtime/references/dossiers/refmodels.json
```

**Part A (automated).** The script fetches `https://huggingface.co/<hfId>/resolve/main/config.json` for every reference model that has an `hfId`. It makes about 3 requests per second and backs off on HTTP 429.
- **Gated repos (401):** a public mirror is used only when it has the same repo name (`unsloth/<name>` or `NousResearch/<name>`) and its safetensors parameter count matches the gated original's. The original's count comes from the public `/api/models` endpoint. The repo the config was read from is recorded in `source_repo`, and a `note` explains the substitution.
- **No config at all:** if neither the repo nor a matching mirror gives a config, the entry keeps only `error`, plus `architectures`/`model_type` from the public API metadata where available.
- **Derived fields:** `attention_type` is MHA, MQA, GQA or MLA. `kv_groups` and `moe` are computed from the config fields.
- **Nested configs:** multimodal and wrapper configs (`text_config`, ...) keep their nested block.
- **Parameter counts:** `params_total` is the safetensors count from the HF API.

**Part B (curated + verified).** Sources were fetched and cached with `fetch`, and candidate sentences were found with `grep`. Each fact's quote was copied verbatim from those sentences.
- **What `check` compares:** it normalises both the quote and the cached text (NFKC, curly quotes and dashes, markdown emphasis and links, whitespace, case) and requires the quote to be a substring of the text.
- **Failing facts:** a fact that failed was either corrected from the source or removed.
- **Formulas:** arXiv HTML math is turned into its LaTeX `alttext`, so a few table and formula quotes contain LaTeX fragments.

## Coverage

<!-- archstats:start -->
Reference models: 866; with hfId: 749; config.json fetched: 684 (of which via same-checkpoint mirror: 49); not available: 65. Family facts verified: 1033/1033 (check run 2026-11-30).
<!-- archstats:end -->

<!-- coverage:start -->
| Family | File | #models (in reference DB) | #models with config | Paper/report | Facts verified |
|---|---|---|---|---|---|
| Code Llama | `codellama.yaml` | 16 | 10 | yes | 22/22 |
| DeepSeek-Coder | `deepseek_coder.yaml` | 14 | 14 | yes | 24/24 |
| DeepSeek-Coder-V2 | `deepseek_coder_v2.yaml` | 4 | 4 | yes | 21/21 |
| DeepSeek-R1 | `deepseek_r1.yaml` | 8 | 6 | yes | 35/35 |
| DeepSeek-V2 / V2.5 | `deepseek_v2.yaml` | 4 | 1 | yes | 35/35 |
| DeepSeek-V3 | `deepseek_v3.yaml` | 4 | 1 | yes | 34/34 |
| DeepSeek-V3.1 / V3.2 | `deepseek_v3_1_v3_2.yaml` | 5 | 0 | yes | 35/35 |
| DeepSeek-V4 | `deepseek_v4.yaml` | 8 | 0 | yes | 29/29 |
| Falcon | `falcon.yaml` | 5 | 4 | yes | 15/15 |
| Falcon3 | `falcon3.yaml` | 10 | 10 | no | 24/24 |
| Gemma | `gemma.yaml` | 6 | 6 | yes | 24/24 |
| Gemma 2 | `gemma2.yaml` | 7 | 6 | yes | 27/27 |
| Gemma 3 | `gemma3.yaml` | 5 | 5 | yes | 26/26 |
| Gemma 3n | `gemma3n.yaml` | 4 | 1 | no | 17/17 |
| Gemma 4 | `gemma4.yaml` | 5 | 5 | yes | 25/25 |
| gpt-oss | `gpt_oss.yaml` | 6 | 6 | yes | 25/25 |
| InternLM2 / InternLM2.5 | `internlm2.yaml` | 7 | 7 | yes | 21/21 |
| Llama 2 | `llama2.yaml` | 6 | 6 | yes | 30/30 |
| Llama 3 | `llama3.yaml` | 7 | 7 | yes | 29/29 |
| Llama 3.1 | `llama3_1.yaml` | 7 | 4 | yes | 39/39 |
| Llama 3.2 | `llama3_2.yaml` | 4 | 4 | no | 21/21 |
| Llama 3.3 | `llama3_3.yaml` | 1 | 1 | yes | 16/16 |
| Llama 4 | `llama4.yaml` | 4 | 4 | no | 29/29 |
| Ministral | `ministral.yaml` | 4 | 1 | no | 13/13 |
| Mistral 7B | `mistral_7b.yaml` | 7 | 6 | yes | 18/18 |
| Mistral Small 3 | `mistral_small3.yaml` | 2 | 2 | no | 13/13 |
| Mixtral | `mixtral.yaml` | 4 | 4 | yes | 17/17 |
| OLMo 2 | `olmo2.yaml` | 3 | 3 | yes | 28/28 |
| Phi-2 | `phi2.yaml` | 2 | 2 | no | 14/14 |
| Phi-3 | `phi3.yaml` | 7 | 6 | yes | 28/28 |
| Phi-3.5 | `phi3_5.yaml` | 2 | 2 | yes | 22/22 |
| Phi-4 | `phi4.yaml` | 2 | 2 | yes | 26/26 |
| Qwen1.5 | `qwen1_5.yaml` | 20 | 20 | no | 22/22 |
| Qwen2 | `qwen2.yaml` | 10 | 10 | yes | 32/32 |
| Qwen2.5 | `qwen2_5.yaml` | 16 | 16 | yes | 38/38 |
| Qwen2.5-Coder | `qwen2_5_coder.yaml` | 12 | 12 | yes | 24/24 |
| Qwen3 | `qwen3.yaml` | 14 | 0 | yes | 31/31 |
| Qwen3-2507 | `qwen3_2507.yaml` | 6 | 6 | no | 25/25 |
| Qwen3.5 | `qwen3_5.yaml` | 2 | 0 | no | 21/21 |
| SmolLM2 | `smollm2.yaml` | 6 | 6 | yes | 22/22 |
| StarCoder2 | `starcoder2.yaml` | 7 | 7 | yes | 24/24 |
| Yi-1.5 | `yi1_5.yaml` | 10 | 10 | yes | 12/12 |
<!-- coverage:end -->

## Notes and known gaps

- **Release dates not stated in any fetched source:** Llama 2, Code Llama, Falcon (1st gen), OLMo 2, SmolLM2, Yi-1.5, StarCoder2 and InternLM2. These files have no `release_date`.
- **Dates and licenses taken from repo metadata:**
  - Qwen3-2507 and Qwen3.5: `release_date` is the Hugging Face repo `createdAt` from the public API, and the value text says so.
  - Gemma 3 license and DeepSeek-V4 license: taken from the card or API metadata (`license: ...`).
- **Families with no technical report** (model cards and blogs only): Qwen1.5, Qwen3-2507, Qwen3.5, Llama 3.2/3.3/4, Gemma 3n, Phi-2, Ministral, Mistral Small 3, Falcon3, Yi-1.5 and InternLM2.5.
  - Yi-1.5's architecture facts come from the original Yi paper and are marked "(Yi)".
  - The Llama 3.2/3.3 cards point to the Llama 3 Herd paper.
- **Blocked sources:** gated HF READMEs (meta-llama/*, google/*, tiiuae/falcon-180B-chat) return 401. Official GitHub model cards, rendered HF pages and ai.google.dev cards were used instead. The Microsoft techcommunity blog returned 403, and the qwen.ai blog renders client-side.
- **Reference-DB names with no matching source:** `DeepSeek-V2-0506`, `DeepSeek-V2.5 (Nov 2024)` and `DeepSeek-V3 (Nov 2024)` are listed in their family files, but no source names exactly that checkpoint.
- **Reference models with no dossier:** anything not in a family file, for example QwQ, Qwen-Math/VL, deepseek-llm/math/moe, codegemma, recurrentgemma, phi-1/1.5, Pythia and community fine-tunes. They still have architecture entries when an hfId exists.
