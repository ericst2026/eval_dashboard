// Read eval_project's configs/models/*.yaml, configs/suites/*.yaml and
// configs/references/*.yaml (read-only) and import them into MongoDB.
import fs from 'node:fs/promises';
import path from 'node:path';
import yaml from 'js-yaml';
import { config } from '../config.js';
import { ModelProfile, Suite } from '../models/index.js';
import { WITH_DELETED } from '../models/softDelete.js';
import { cleanSuite, DEFAULT_TOKENIZER_PATH } from './evalkitSchema.js';
import { sameData } from './yamlFiles.js';

const configsDir = () => path.join(config.evalProject, 'configs');

/** Leading `#` comment block of a YAML file (shown in the UI as the profile's notes). */
function headerComments(text) {
  const lines = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('#')) lines.push(line.replace(/^#\s?/, ''));
    else if (line.trim() === '' && lines.length === 0) continue;
    else break;
  }
  return lines.join('\n');
}

async function listYaml(kind) {
  const dir = path.join(configsDir(), kind);
  let names = [];
  try {
    names = (await fs.readdir(dir)).filter((f) => /\.ya?ml$/.test(f)).sort();
  } catch {
    return [];
  }
  const out = [];
  for (const file of names) {
    const text = await fs.readFile(path.join(dir, file), 'utf8');
    try {
      out.push({ file: `configs/${kind}/${file}`, data: yaml.load(text) || {}, comments: headerComments(text) });
    } catch (err) {
      out.push({ file: `configs/${kind}/${file}`, error: String(err.message || err) });
    }
  }
  return out;
}

/**
 * Import project model profiles. Profiles edited in the dashboard (`modified`) are kept
 * unless `overwrite` is set; unchanged ones are refreshed from the files.
 */
export async function importProjectModels({ overwrite = false } = {}) {
  const report = { created: 0, updated: 0, kept: 0, errors: [] };
  for (const item of await listYaml('models')) {
    if (item.error) { report.errors.push(`${item.file}: ${item.error}`); continue; }
    const cfg = item.data;
    const name = cfg.name || path.basename(item.file).replace(/\.ya?ml$/, '');
    const existing = await ModelProfile.findOne({ name, category: { $ne: 'reference' } }).setOptions(WITH_DELETED); // a deleted one stays deleted
    if (!existing) {
      await ModelProfile.create({ name, description: cfg.description || '', config: { ...cfg, name, tokenizer_path: DEFAULT_TOKENIZER_PATH },
        source: 'project', projectFile: item.file, comments: item.comments });
      report.created += 1;
    } else if (existing.source === 'project' && (!existing.modified || overwrite)) {
      // keep the dashboard-only tokenizer_path (it is not in the project file)
      const next = { ...cfg, name, tokenizer_path: existing.config?.tokenizer_path ?? DEFAULT_TOKENIZER_PATH };
      if (!sameData(existing.config, next) || existing.modified) {
        existing.set({ config: next, description: cfg.description || '', modified: false,
          projectFile: item.file, comments: item.comments });
        existing.markModified('config');
        await existing.save();
        report.updated += 1;
      }
    } else {
      report.kept += 1;
    }
  }
  return report;
}

export async function importProjectSuites({ overwrite = false } = {}) {
  const report = { created: 0, updated: 0, kept: 0, errors: [] };
  for (const item of await listYaml('suites')) {
    if (item.error) { report.errors.push(`${item.file}: ${item.error}`); continue; }
    const name = item.data.name || path.basename(item.file).replace(/\.ya?ml$/, '');
    const suite = cleanSuite({ ...item.data, name });
    const existing = await Suite.findOne({ name, category: { $ne: 'reference' } }).setOptions(WITH_DELETED); // a deleted one stays deleted
    const doc = { ...suite, source: 'project', projectFile: item.file, comments: item.comments, modified: false };
    if (!existing) {
      await Suite.create(doc);
      report.created += 1;
    } else if (existing.source === 'project' && (!existing.modified || overwrite)) {
      existing.set(doc);
      await existing.save();
      report.updated += 1;
    } else {
      report.kept += 1;
    }
  }
  return report;
}

/** Published reference scores (configs/references/*.yaml), e.g. a technical report's tables. */
export async function loadReferences() {
  return (await listYaml('references')).filter((r) => !r.error).map((r) => ({ ...r.data, file: r.file }));
}
