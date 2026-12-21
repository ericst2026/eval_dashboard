import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import express from 'express';
import mongoose from 'mongoose';
import { config } from './config.js';
import analysisRoutes from './routes/analysis.js';
import authRoutes from './routes/auth.js';
import datasetRoutes from './routes/datasets.js';
import evaluationRoutes from './routes/evaluations.js';
import modelRoutes from './routes/models.js';
import referenceRoutes from './routes/references.js';
import suiteRoutes from './routes/suites.js';
import userRoutes from './routes/users.js';
import trashRoutes from './routes/trash.js';
import { errorHandler } from './routes/util.js';
import { attachUser, requireAdmin, requireUser } from './services/auth.js';
import { activeCount } from './services/runner.js';
import { runSettings } from './services/runSettings.js';
import { lastWarmup, warmupRuntime } from './services/runtime.js';
import { mockIdpRouter } from './services/mockIdp.js';

let pythonInfo = null;
function checkPython() {
  return new Promise((resolve) => {
    execFile(config.python, ['-c', 'import sys, lm_eval; print(sys.version.split()[0], getattr(lm_eval, "__version__", "?"))'],
      { timeout: 60000, windowsHide: true }, (err, stdout) => {
        resolve(err ? { ok: false, error: err.message.split('\n')[0] } : { ok: true, python: stdout.trim().split(' ')[0], lm_eval: stdout.trim().split(' ')[1] });
      });
  });
}

export function createApp() {
  const app = express();
  // Same-origin only (the UI is served by this server or proxied by Vite): no CORS headers, so other
  // sites cannot read the API with a user's cookie; SameSite=Lax keeps them from posting with it.
  app.set('trust proxy', 'loopback');
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, mongo: mongoose.connection.readyState === 1 }));
  app.use('/api', attachUser);
  app.use('/api/auth', authRoutes);
  app.use('/api', requireUser); // everything below needs a signed-in user
  app.get('/api/system', requireAdmin, async (_req, res) => {
    pythonInfo = pythonInfo || await checkPython();
    res.json({
      node: process.version,
      mongo: mongoose.connection.readyState === 1 ? (await mongoose.connection.db.admin().serverInfo()).version : null,
      evalProject: config.evalProject,
      evalProjectFound: fs.existsSync(path.join(config.evalProject, 'main.py')),
      python: config.python,
      pythonInfo,
      jobsDir: config.jobsDir,
      outputMode: config.evalkitOutputDir ? 'dashboard' : 'project',
      generatedConfigDir: config.generatedConfigDir,
      importJobDirs: config.importJobDirs,
      datasetJsonDir: config.datasetJsonDir,
      maxConcurrentRuns: runSettings().maxConcurrent,
      queuePaused: runSettings().paused,
      running: activeCount(),
      importSamples: config.importSamples,
      runtime: lastWarmup(),
    });
  });
  // Re-run the runtime warmup (e.g. after deleting runtime/ folders by hand).
  app.post('/api/system/warmup', requireAdmin, async (_req, res, next) => {
    try { res.json(await warmupRuntime({ strict: false })); } catch (err) { next(err); }
  });
  app.use('/api/models', modelRoutes);
  app.use('/api/datasets', datasetRoutes);
  app.use('/api/suites', suiteRoutes);
  app.use('/api/evaluations', evaluationRoutes);
  app.use('/api/analysis', analysisRoutes);
  app.use('/api/references', referenceRoutes);
  app.use('/api/users', requireAdmin, userRoutes);
  app.use('/api/trash', trashRoutes);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));
  // virtual account service for testing external sign-in (OIDC_MOCK=true; services/mockIdp.js)
  if (config.oidc.mock) app.use('/mock-idp', mockIdpRouter());

  // Documentation site (docs/site), also readable straight from the file system
  // benchmark papers (docs/papers: PDFs + index.html, scripts/download-benchmark-papers.py); the index links
  // ../site/assets, so docs/site is reachable as /docs/site too
  app.use('/docs/papers', express.static(path.join(config.docsDir, '..', 'papers'), { redirect: true }));
  app.use('/docs/site', express.static(config.docsDir, { redirect: true }));
  app.use('/docs', express.static(config.docsDir, { redirect: true }));
  // the docs pages link ../papers/ (file-system layout docs/site -> docs/papers): same paths over HTTP
  app.use('/papers', express.static(path.join(config.docsDir, '..', 'papers'), { redirect: true }));
  app.use('/lecture', express.static(path.join(config.docsDir, '..', 'lecture'), { redirect: true })); // lecture deck + technical notes
  app.use('/training', express.static(path.join(config.docsDir, '..', 'training'), { redirect: true })); // training deck + script
  app.use('/projects-lecture', express.static(path.join(config.docsDir, '..', 'projects-lecture'), { redirect: true })); // lecture v2 deck + script
  app.use('/site', express.static(config.docsDir, { redirect: true }));

  // Production: serve the built client
  if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
    app.use(express.static(config.clientDist));
    app.get('*', (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
