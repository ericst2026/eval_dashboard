import http from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { connectDb } from './db.js';
import { Evaluation, ModelProfile, Suite, User } from './models/index.js';
import { autoloadDatasets } from './services/datasets.js';
import { importProjectModels, importProjectSuites } from './services/projectConfigs.js';
import { refreshInventory } from './services/inventory.js';
import { migrateLegacyReferences } from './services/referenceStore.js';
import { autoloadReferences } from './services/references.js';
import { recover, shutdownRunner } from './services/runner.js';
import { warmupRuntime } from './services/runtime.js';
import { initSocket } from './socket.js';

const log = { info: (m) => console.log(`[eval_dashboard] ${m}`), error: (m) => console.error(`[eval_dashboard] ${m}`) };

async function main() {
  // Folders first: fails fast with a clear message when runtime/ is not usable.
  await warmupRuntime({ log });

  const version = await connectDb();
  log.info(`MongoDB ${version} at ${config.mongoUri}`);
  log.info(`eval_project: ${config.evalProject}; evalkit jobs: ${config.jobsDir}`);

  // Records from before accounts existed: public by default (the first account to sign up adopts them).
  await Promise.all([ModelProfile, Evaluation].map((M) => M.updateMany({ visibility: { $exists: false } }, { $set: { visibility: 'public' } })));
  // Names are unique per category (own / reference) now: rebuild those indexes (drops the old name-only one),
  // then move published scores from the former reference* collections into suites / profiles / evaluations.
  await Promise.all([ModelProfile.syncIndexes(), Suite.syncIndexes(), Evaluation.syncIndexes()]);
  await migrateLegacyReferences(log);

  const users = await User.estimatedDocumentCount();
  log.info(users ? `${users} user account(s)` : 'no user accounts yet: the first account to sign up becomes administrator');

  // First start: bring in the project's model profiles and suites (later: buttons on the pages).
  if (!(await ModelProfile.estimatedDocumentCount())) log.info(`models: ${JSON.stringify(await importProjectModels())}`);
  if (!(await Suite.estimatedDocumentCount())) log.info(`suites: ${JSON.stringify(await importProjectSuites())}`);

  const app = createApp();
  const server = http.createServer(app);
  initSocket(server);
  await new Promise((resolve) => server.listen(config.port, resolve));
  log.info(`API + Socket.IO on http://localhost:${config.port}`);

  await autoloadDatasets(log);
  const inv = await refreshInventory();
  log.info(`datasets: ${inv.active} active (used by suites or added), ${inv.pending} pending candidates`);
  await autoloadReferences(log);
  await recover();

  const stop = () => {
    shutdownRunner();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  log.error(err.stack || err.message);
  process.exit(1);
});
