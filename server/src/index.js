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
import { startReferenceUpdates } from './services/referenceUpdates.js';
import { recover, shutdownRunner } from './services/runner.js';
import { loadRunSettings } from './services/runSettings.js';
import { warmupRuntime } from './services/runtime.js';
import { initSocket } from './socket.js';

const log = { info: (m) => console.log(`[eval_dashboard] ${m}`), error: (m) => console.error(`[eval_dashboard] ${m}`) };

// A promise rejected without a handler would end the whole server (Node's default). Log it and go on:
// the request it belonged to fails, everything else keeps working. An exception thrown outside any
// request leaves the process in an unknown state: log it and exit (the supervisor starts the server
// again; running evaluations do not depend on it and are followed again).
process.on('unhandledRejection', (err) => log.error(`unhandled promise rejection (server keeps running): ${err?.stack || err}`));
process.on('uncaughtException', (err) => {
  log.error(`uncaught exception, stopping: ${err?.stack || err}`);
  try { shutdownRunner(); } catch { /* best effort */ }
  setTimeout(() => process.exit(1), 500).unref();
});
process.on('exit', (code) => log.info(`server process exits (code ${code})`));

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
  await startReferenceUpdates(log);
  const runs = await loadRunSettings();
  log.info(`run queue: ${runs.maxConcurrent} evaluation(s) at the same time${runs.paused ? ', paused' : ''}`);
  await recover();

  const stop = (signal) => {
    log.info(`stopping (${signal}); running evaluations keep running and are followed again at the next start`);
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
