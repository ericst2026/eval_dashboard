// Japanese UI texts, keyed by the English source text (see ../i18n.jsx).
// One file per area of the app; later files win on duplicate keys.
// Find untranslated keys: node scripts/i18n-check.mjs (in client/)
import shell from './ja/shell.js';
import configure from './ja/configure.js';
import evaluate from './ja/evaluate.js';
import analysis from './ja/analysis.js';
import reference from './ja/reference.js';

export default { ...shell, ...configure, ...evaluate, ...analysis, ...reference };
