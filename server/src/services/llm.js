/**
 * The "analysis LLM": an optional, stronger model that reads an evaluation history and writes a
 * progress report with suggestions (Analyze -> Model progress / Benchmark view -> "AI analysis").
 *
 * Providers (configured on the Settings page by an administrator, stored in settings.analysisLlm):
 *   anthropic - Claude through the official Anthropic SDK (@anthropic-ai/sdk). The API key is read from
 *               the environment variable named in the settings (default ANTHROPIC_API_KEY); it is never
 *               stored. Default model claude-opus-5-5 with adaptive thinking.
 *   openai    - any OpenAI-compatible chat-completions server, e.g. vLLM (base URL ending in /v1, served
 *               model name, optional API key env var). This is the default: a publicly available open
 *               model served by vLLM (ANALYSIS_LLM_MODEL, default Qwen/Qwen3-32B) at ANALYSIS_LLM_URL.
 *               Start it with e.g.  vllm serve Qwen/Qwen3-32B --max-model-len 32768
 *               Swap the URL / model any time on the Settings page ("Detect" lists what a server serves).
 */
import '../config.js'; // loads .env before LLM_DEFAULTS reads it
import Anthropic from '@anthropic-ai/sdk';
import { Setting } from '../models/index.js';

// Used until an administrator saves the settings. The URL / model can also come from .env.
export const LLM_DEFAULTS = {
  enabled: true,
  provider: 'openai',
  model: process.env.ANALYSIS_LLM_MODEL || 'Qwen/Qwen3-32B',
  baseUrl: process.env.ANALYSIS_LLM_URL || 'http://192.168.170.108:8000/v1',
  apiKeyEnv: process.env.ANALYSIS_LLM_KEY_ENV || 'VLLM_API_KEY',
  effort: 'high', // anthropic: output_config.effort
  maxTokens: 4096, // vLLM: prompt + max_tokens must fit the server's --max-model-len
  temperature: 0.3, // openai-compatible servers only
  timeoutS: 600,
  disableThinking: true, // vLLM + Qwen3-style templates: answer directly (chat_template_kwargs.enable_thinking=false)
};
// Defaults when switching provider in the UI
export const PROVIDER_DEFAULTS = {
  anthropic: { model: 'claude-opus-5-5', apiKeyEnv: 'ANTHROPIC_API_KEY', maxTokens: 16000, timeoutS: 300 },
  openai: { model: 'Qwen/Qwen3-32B', apiKeyEnv: 'VLLM_API_KEY', maxTokens: 4096, timeoutS: 600 },
};

// Models that accept the server-side refusal fallback (fallbacks: "default").
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

export async function getLlmConfig() {
  const s = await Setting.findOne({ key: 'analysisLlm' }).lean();
  return { ...LLM_DEFAULTS, ...(s?.value || {}) };
}

export function cleanLlmConfig(body = {}) {
  const c = { ...LLM_DEFAULTS };
  if (body.enabled !== undefined) c.enabled = Boolean(body.enabled);
  if (body.disableThinking !== undefined) c.disableThinking = Boolean(body.disableThinking);
  if (['anthropic', 'openai'].includes(body.provider)) c.provider = body.provider;
  for (const k of ['model', 'baseUrl', 'apiKeyEnv']) if (typeof body[k] === 'string') c[k] = body[k].trim();
  if (['low', 'medium', 'high', 'xhigh', 'max'].includes(body.effort)) c.effort = body.effort;
  for (const [k, lo, hi] of [['maxTokens', 256, 64000], ['temperature', 0, 2], ['timeoutS', 10, 1800]]) {
    if (body[k] !== undefined && body[k] !== '' && Number.isFinite(Number(body[k]))) c[k] = Math.min(hi, Math.max(lo, Number(body[k])));
  }
  if (c.apiKeyEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(c.apiKeyEnv)) throw Object.assign(new Error('apiKeyEnv must be an environment variable name'), { status: 400 });
  if (c.provider === 'openai' && c.baseUrl && !/^https?:\/\//.test(c.baseUrl)) throw Object.assign(new Error('baseUrl must start with http:// or https://'), { status: 400 });
  if (!c.model) throw Object.assign(new Error('model is required'), { status: 400 });
  return c;
}

export async function saveLlmConfig(body, user) {
  const value = cleanLlmConfig(body);
  await Setting.updateOne({ key: 'analysisLlm' }, { $set: { value, updatedBy: user?._id || null } }, { upsert: true });
  return value;
}

/** Status for the UI: whether it is usable, without revealing the key. */
export async function llmStatus() {
  const cfg = await getLlmConfig();
  const keySet = cfg.apiKeyEnv ? Boolean(process.env[cfg.apiKeyEnv]) : false;
  const ready = cfg.enabled && (cfg.provider === 'openai' ? Boolean(cfg.baseUrl) : true);
  return { ...cfg, keySet, ready };
}

/**
 * One completion: {system, prompt} -> {text, model, provider, usage}.
 * Throws with a readable message on configuration / API errors.
 */
export async function complete({ system, prompt }, cfgOverride) {
  const cfg = cfgOverride || await getLlmConfig();
  if (!cfg.enabled && !cfgOverride) throw Object.assign(new Error('The analysis LLM is not enabled (System page → Analysis LLM).'), { status: 409 });
  return cfg.provider === 'openai' ? completeOpenAi(cfg, system, prompt) : completeAnthropic(cfg, system, prompt);
}

async function completeAnthropic(cfg, system, prompt) {
  const apiKey = cfg.apiKeyEnv ? process.env[cfg.apiKeyEnv] : undefined;
  // Without a key in the named variable the SDK resolves credentials itself (ANTHROPIC_API_KEY,
  // ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile).
  const client = new Anthropic({ ...(apiKey ? { apiKey } : {}), ...(cfg.baseUrl ? { baseURL: cfg.baseUrl } : {}), timeout: cfg.timeoutS * 1000, maxRetries: 2 });
  const params = {
    model: cfg.model,
    max_tokens: cfg.maxTokens,
    system,
    messages: [{ role: 'user', content: prompt }],
    thinking: { type: 'adaptive' },
    output_config: { effort: cfg.effort },
  };
  let response;
  try {
    response = FALLBACK_MODELS.has(cfg.model)
      ? await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : await client.messages.create(params);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw Object.assign(new Error(`Anthropic API: authentication failed - set ${cfg.apiKeyEnv || 'ANTHROPIC_API_KEY'} in the server's environment (.env).`), { status: 502 });
    if (err instanceof Anthropic.NotFoundError) throw Object.assign(new Error(`Anthropic API: model "${cfg.model}" not found.`), { status: 502 });
    if (err instanceof Anthropic.RateLimitError) throw Object.assign(new Error('Anthropic API: rate limited, try again later.'), { status: 503 });
    if (err instanceof Anthropic.BadRequestError) throw Object.assign(new Error(`Anthropic API: ${err.message}`), { status: 502 });
    if (err instanceof Anthropic.APIError) throw Object.assign(new Error(`Anthropic API error ${err.status ?? ''}: ${err.message}`), { status: 502 });
    throw Object.assign(new Error(`Anthropic API not reachable: ${err.message}`), { status: 502 });
  }
  if (response.stop_reason === 'refusal') {
    throw Object.assign(new Error(`The model declined to answer${response.stop_details?.category ? ` (${response.stop_details.category})` : ''}.`), { status: 502 });
  }
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  if (!text) throw Object.assign(new Error('The model returned no text.'), { status: 502 });
  return { text, model: response.model, provider: 'anthropic', usage: response.usage,
    truncated: response.stop_reason === 'max_tokens' };
}

async function completeOpenAi(cfg, system, prompt) {
  if (!cfg.baseUrl) throw Object.assign(new Error('Set the base URL of the OpenAI-compatible server (…/v1).'), { status: 409 });
  const key = cfg.apiKeyEnv ? process.env[cfg.apiKeyEnv] : null;
  let r;
  try {
    r = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: cfg.model, max_tokens: cfg.maxTokens, temperature: cfg.temperature,
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
        // vLLM passes this to the chat template (Qwen3: no <think> phase); other servers ignore it
        ...(cfg.disableThinking ? { chat_template_kwargs: { enable_thinking: false } } : {}) }),
      signal: AbortSignal.timeout(cfg.timeoutS * 1000),
    });
  } catch (err) {
    throw Object.assign(new Error(`${cfg.baseUrl} not reachable: ${err.name === 'TimeoutError' ? 'timeout' : err.message}`), { status: 502 });
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`${cfg.baseUrl}: HTTP ${r.status} ${body?.error?.message || ''}`.trim()), { status: 502 });
  let text = body?.choices?.[0]?.message?.content || '';
  text = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim(); // reasoning models served by vLLM
  if (!text) throw Object.assign(new Error('The server returned no text.'), { status: 502 });
  return { text, model: body.model || cfg.model, provider: 'openai', usage: body.usage || null,
    truncated: body?.choices?.[0]?.finish_reason === 'length' };
}


/** Models served by an OpenAI-compatible server (vLLM: GET /v1/models). */
export async function listServedModels(baseUrl, apiKeyEnv) {
  if (!/^https?:\/\//.test(String(baseUrl || ''))) throw Object.assign(new Error('baseUrl must start with http:// or https://'), { status: 400 });
  const key = apiKeyEnv ? process.env[apiKeyEnv] : null;
  let r;
  try {
    r = await fetch(`${String(baseUrl).replace(/\/$/, '')}/models`, {
      headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(10000) });
  } catch (err) {
    throw Object.assign(new Error(`${baseUrl} not reachable: ${err.name === 'TimeoutError' ? 'timeout' : err.message}`), { status: 502 });
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`${baseUrl}: HTTP ${r.status}`), { status: 502 });
  return (body.data || []).map((m) => ({ id: m.id, maxModelLen: m.max_model_len ?? null, ownedBy: m.owned_by || null }));
}
