// tokenizer_path: the folder a model profile's tokenizer is looked up in, by name.
//
// evalkit itself only searches eval_project/data/tokenizers/ and knows no `tokenizer_path` key
// (it rejects unknown keys), so the dashboard resolves the folder when it generates the YAML:
// the profile's `tokenizer` (a model name such as Qwen/Qwen3-4B-Base) or, when that is empty,
// the vLLM `served_model_name` is matched inside tokenizer_path with evalkit's own rules
// (evalkit/tokenizers.py find_tokenizer), and the YAML gets `tokenizer: <that folder>`.
//
// A relative tokenizer_path is resolved from the folder that CONTAINS eval_project:
// `eval_project\data\tokenizers` -> D:/cosmos/eval_project/data/tokenizers on Windows,
// /workspace/eval_project/data/tokenizers in Docker.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const QUANT_SUFFIX = /-(FP8|AWQ|GPTQ-Int\d+|Int\d+|GGUF|MLX-[\w]+|bnb-\dbit)$/i;
const stripQuantization = (name) => name.replace(QUANT_SUFFIX, '');

/** Absolute folder for a tokenizer_path value (either slash works). */
export function tokenizerDir(value) {
  const p = String(value).trim().replace(/\\/g, '/');
  return path.isAbsolute(p) || /^[A-Za-z]:\//.test(p) ? path.resolve(p) : path.resolve(path.dirname(config.evalProject), p);
}

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// folders holding a tokenizer_config.json, keyed by lower-case org/repo and by repo (cached briefly)
const scans = new Map();
function localTokenizers(root) {
  const hit = scans.get(root);
  if (hit && Date.now() - hit.at < 30_000) return hit;
  const byId = new Map();
  const byRepo = new Map();
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some((e) => e.isFile() && e.name === 'tokenizer_config.json')) {
      const rel = path.relative(root, dir).split(path.sep).join('/').toLowerCase();
      byId.set(rel, dir);
      if (!byRepo.has(path.basename(dir).toLowerCase())) byRepo.set(path.basename(dir).toLowerCase(), dir);
    }
    for (const e of entries.filter((x) => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) walk(path.join(dir, e.name));
  };
  walk(root);
  const out = { at: Date.now(), byId, byRepo };
  scans.set(root, out);
  return out;
}

/** The tokenizer folder for a model name inside `root` (evalkit's matching rules), or null. */
export function findTokenizer(name, root) {
  if (!name || !isDir(root)) return null;
  const { byId, byRepo } = localTokenizers(root);
  const names = [name, stripQuantization(name)];
  for (const n of names) if (byId.has(n.toLowerCase())) return byId.get(n.toLowerCase());
  for (const n of names) {
    const repo = n.split('/').pop().toLowerCase();
    if (byRepo.has(repo)) return byRepo.get(repo);
  }
  return null;
}

/**
 * What evalkit's `tokenizer:` should be for a profile with `tokenizer_path`.
 * @returns {{tokenizer?: string, folder?: string, lookedUp?: string, error?: string}}
 *   tokenizer: the value for the YAML (unchanged when nothing is to be resolved); error: why it cannot run.
 */
export function resolveTokenizer(cfg) {
  const given = cfg.tokenizer ?? undefined;
  if (!cfg.tokenizer_path || cfg.backend === 'dummy') return { tokenizer: given };
  // an explicit folder (or a ${DATA_DIR}/... path evalkit expands) is used as it is
  if (given && (String(given).includes('${') || isDir(path.resolve(config.evalProject, given)))) return { tokenizer: given };
  // hf without a tokenizer name: evalkit takes the tokenizer files next to the weights
  const wanted = given || (cfg.backend === 'vllm' ? cfg.served_model_name : null);
  if (!wanted) return { tokenizer: given };
  const folder = tokenizerDir(cfg.tokenizer_path);
  if (!isDir(folder)) return { tokenizer: given, folder, lookedUp: wanted, error: `tokenizer_path ${folder} is not a folder` };
  const found = findTokenizer(wanted, folder);
  if (found) return { tokenizer: found.split(path.sep).join('/'), folder, lookedUp: wanted };
  // a name that is not there, or a vLLM completions profile (it needs the tokenizer): stop with a clear message
  if (given || (cfg.backend === 'vllm' && (cfg.endpoint || 'completions') === 'completions')) {
    return { tokenizer: given, folder, lookedUp: wanted, error: `no tokenizer for '${wanted}' in ${folder} (tokenizer_path); copy its tokenizer files to ${folder}/<org>/<model>/` };
  }
  return { tokenizer: given, folder, lookedUp: wanted };
}
