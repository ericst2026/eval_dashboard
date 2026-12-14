/**
 * Model dossiers (Reference → Reference models → a model): sourced background on published models.
 *
 *   references/dossiers/architecture.json   per model: config.json fields (layers, hidden size, heads,
 *                                           KV heads, vocab, context, RoPE, MoE / MLA ...) + source repo
 *   references/dossiers/families/*.yaml     per family / generation: organization, release date, license,
 *                                           paper, architecture, training (pre / post), datasets, each
 *                                           fact with its source URL and a verbatim quote
 *
 * Both are built by scripts/reference-sources/dossiers.py (facts are checked against the cached
 * source text). Files are re-read when they change; a missing folder simply means "no dossier".
 */
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { DASHBOARD_ROOT } from '../config.js';

const DIR = path.join(DASHBOARD_ROOT, 'references', 'dossiers');
/** One key for spellings of the same model across sources (same rule as the Compare-with-mine page). */
export const sameModel = (name) => String(name).toLowerCase().replace(/-hf$/, '').replace(/^meta-(?=llama)/, '').replace(/[^a-z0-9.]/g, '');

let cache = { stamp: null, arch: new Map(), families: [], byModel: new Map() };

function stampOf() {
  try {
    const files = [path.join(DIR, 'architecture.json'), ...fs.readdirSync(path.join(DIR, 'families')).map((f) => path.join(DIR, 'families', f))];
    return files.map((f) => { try { return `${f}:${fs.statSync(f).mtimeMs}`; } catch { return f; } }).join('|');
  } catch { return 'none'; }
}

function load() {
  const stamp = stampOf();
  if (stamp === cache.stamp) return cache;
  const arch = new Map();
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(DIR, 'architecture.json'), 'utf8'));
    for (const [name, a] of Object.entries(raw)) arch.set(sameModel(name), { name, ...a });
  } catch { /* none yet */ }
  const families = [];
  const byModel = new Map();
  try {
    for (const f of fs.readdirSync(path.join(DIR, 'families')).filter((x) => /\.ya?ml$/.test(x)).sort()) {
      try {
        const d = yaml.load(fs.readFileSync(path.join(DIR, 'families', f), 'utf8'));
        if (!d?.family) continue;
        d.file = `references/dossiers/families/${f}`;
        families.push(d);
        for (const m of d.models || []) byModel.set(sameModel(m), d);
      } catch { /* skip a broken file */ }
    }
  } catch { /* none yet */ }
  cache = { stamp, arch, families, byModel };
  return cache;
}

/** {architecture, family} for a model name (either may be null). */
export function dossierFor(name, { family } = {}) {
  const c = load();
  const key = sameModel(name);
  let fam = c.byModel.get(key) || null;
  // fallback: the family dossier whose model list shares the longest name prefix (e.g. a size not listed)
  if (!fam && family) {
    const cands = c.families.filter((d) => String(d.family).toLowerCase().replace(/[^a-z0-9.]/g, '').startsWith(String(family).toLowerCase().replace(/[^a-z0-9.]/g, '')));
    fam = cands.find((d) => (d.models || []).some((m) => key.startsWith(sameModel(m).replace(/[0-9.]+b.*$/, '')))) || null;
  }
  return { architecture: c.arch.get(key) || null, family: fam };
}

export function dossierCoverage() {
  const c = load();
  return { models: c.arch.size, families: c.families.map((d) => ({ family: d.family, organization: d.organization, models: (d.models || []).length, file: d.file })) };
}
