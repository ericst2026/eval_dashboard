// Standalone runtime warmup: `npm run warmup` (also run by scripts/dev.ps1 and start-mongo.ps1
// before mongod starts). Exit code 1 when a required runtime folder is not usable.
import { warmupRuntime } from './services/runtime.js';

const log = { info: (m) => console.log(`[eval_dashboard] ${m}`), error: (m) => console.error(`[eval_dashboard] ${m}`) };
const json = process.argv.includes('--json');

warmupRuntime({ log: json ? undefined : log, strict: false })
  .then((report) => {
    if (json) console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  })
  .catch((err) => {
    log.error(err.stack || err.message);
    process.exit(1);
  });
