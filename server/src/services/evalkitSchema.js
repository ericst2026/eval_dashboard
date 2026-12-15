// What evalkit accepts in model profiles and suites (evalkit/config/models.py, suites.py).
// The dashboard validates before generating YAML so errors show up in the form, not in a failed run.

export const MODEL_KEYS = [
  'name', 'description', 'backend', 'endpoint', 'served_model_name', 'base_urls', 'tokenizer',
  'max_concurrent_per_replica', 'timeout_s', 'retry', 'max_length', 'max_gen_toks', 'gen_kwargs',
  'task_gen_kwargs', 'apply_chat_template', 'system_instruction', 'api_key_env', 'chat_template_args',
  'thinking', 'think_end_token', 'chat_extra_body', 'model_path', 'device', 'dtype', 'batch_size',
];
// Dashboard-only model settings: stored with the profile, never written to the evalkit YAML
// (evalkit rejects unknown keys). tokenizer_path: the folder tokenizers are looked up in by name
// (services/tokenizers.js turns it into evalkit's `tokenizer:` folder when the YAML is generated).
export const DASHBOARD_MODEL_KEYS = ['tokenizer_path'];
// relative to the folder that contains eval_project, so the same value works on Windows and in Docker
export const DEFAULT_TOKENIZER_PATH = 'eval_project\\data\\tokenizers';
export const BACKENDS = ['vllm', 'hf', 'dummy'];
export const ENDPOINTS = ['completions', 'chat'];
const DICT_KEYS = ['gen_kwargs', 'task_gen_kwargs', 'chat_template_args', 'chat_extra_body', 'retry'];
const INT_KEYS = ['max_concurrent_per_replica', 'timeout_s', 'max_length', 'max_gen_toks'];

export const SUITE_KEYS = ['name', 'description', 'priority', 'defaults', 'tasks', 'exclude'];
export const SUITE_TASK_KEYS = ['name', 'num_fewshot', 'gen_kwargs', 'limit'];

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Remove empty values the UI sends for untouched optional fields. */
export function cleanModelConfig(raw) {
  const out = {};
  for (const key of [...MODEL_KEYS, ...DASHBOARD_MODEL_KEYS]) {
    if (!(key in raw)) continue;
    let v = raw[key];
    if (v === undefined || v === '') continue;
    if (key === 'base_urls' && typeof v === 'string') v = v.split(/[\s,]+/).filter(Boolean);
    out[key] = v;
  }
  return out;
}

/** Returns a list of problems (empty = valid). */
export function validateModelConfig(cfg) {
  const errors = [];
  const unknown = Object.keys(cfg).filter((k) => !MODEL_KEYS.includes(k) && !DASHBOARD_MODEL_KEYS.includes(k));
  if (unknown.length) errors.push(`unknown keys: ${unknown.join(', ')}`);
  if (!cfg.name || !/^[A-Za-z0-9._-]+$/.test(cfg.name)) errors.push('name is required (letters, digits, . _ -)');
  if (!BACKENDS.includes(cfg.backend)) errors.push(`backend must be one of ${BACKENDS.join(', ')}`);
  if (cfg.endpoint !== undefined && !ENDPOINTS.includes(cfg.endpoint)) errors.push(`endpoint must be one of ${ENDPOINTS.join(', ')}`);
  if (cfg.backend === 'hf' && !cfg.model_path) errors.push("backend 'hf' needs model_path (a model folder or a .safetensors file)");
  if (cfg.backend === 'vllm') {
    if (!Array.isArray(cfg.base_urls) || !cfg.base_urls.length) errors.push("backend 'vllm' needs at least one base URL (ending in /v1)");
    if (!cfg.served_model_name) errors.push("backend 'vllm' needs served_model_name");
  }
  for (const key of DICT_KEYS) if (cfg[key] !== undefined && cfg[key] !== null && !isPlainObject(cfg[key])) errors.push(`${key} must be a mapping`);
  for (const key of INT_KEYS) if (cfg[key] !== undefined && cfg[key] !== null && !(Number.isInteger(cfg[key]) && cfg[key] > 0)) errors.push(`${key} must be a positive integer`);
  if (cfg.max_concurrent_per_replica !== undefined && cfg.max_concurrent_per_replica < 1) errors.push('max_concurrent_per_replica must be >= 1');
  if (cfg.thinking !== undefined && cfg.thinking !== null) {
    if (typeof cfg.thinking !== 'boolean') errors.push('thinking must be true or false (or omitted)');
    else if (!cfg.apply_chat_template) errors.push('thinking needs apply_chat_template: true');
  }
  if (cfg.base_urls && !Array.isArray(cfg.base_urls)) errors.push('base_urls must be a list');
  if (cfg.tokenizer_path !== undefined && cfg.tokenizer_path !== null && typeof cfg.tokenizer_path !== 'string') errors.push('tokenizer_path must be a folder path');
  return errors;
}

export function cleanSuite(raw) {
  const tasks = (raw.tasks || []).map((t) => {
    const entry = typeof t === 'string' ? { name: t } : { ...t };
    const out = { name: String(entry.name || '').trim() };
    for (const k of ['num_fewshot', 'limit']) {
      if (entry[k] !== undefined && entry[k] !== null && entry[k] !== '') out[k] = Number(entry[k]);
    }
    if (isPlainObject(entry.gen_kwargs) && Object.keys(entry.gen_kwargs).length) out.gen_kwargs = entry.gen_kwargs;
    return out;
  }).filter((t) => t.name);
  const defaults = {};
  for (const k of ['num_fewshot', 'limit']) {
    const v = raw.defaults?.[k];
    if (v !== undefined && v !== null && v !== '') defaults[k] = Number(v);
  }
  if (isPlainObject(raw.defaults?.gen_kwargs) && Object.keys(raw.defaults.gen_kwargs).length) defaults.gen_kwargs = raw.defaults.gen_kwargs;
  return {
    name: String(raw.name || '').trim(),
    description: raw.description || '',
    priority: raw.priority === undefined || raw.priority === null || raw.priority === '' ? 2 : Number(raw.priority),
    defaults,
    tasks,
    exclude: (raw.exclude || []).map(String).filter(Boolean),
  };
}

export function validateSuite(suite) {
  const errors = [];
  if (!suite.name || !/^[A-Za-z0-9._-]+$/.test(suite.name)) errors.push('name is required (letters, digits, . _ -)');
  if (!suite.tasks.length) errors.push('the suite has no tasks');
  const seen = new Set();
  for (const t of suite.tasks) {
    if (seen.has(t.name)) errors.push(`task '${t.name}' is listed twice`);
    seen.add(t.name);
    if (t.num_fewshot !== undefined && !(Number.isInteger(t.num_fewshot) && t.num_fewshot >= 0)) errors.push(`task '${t.name}': num_fewshot must be an integer >= 0`);
    if (t.limit !== undefined && !(t.limit > 0)) errors.push(`task '${t.name}': limit must be a count like 50 or a fraction like 0.1`);
  }
  if (!Number.isFinite(suite.priority)) errors.push('priority must be a number');
  return errors;
}
