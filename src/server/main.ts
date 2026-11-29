// Entry point: open the database, build the app, serve the web UI and listen.
import { serve } from '@hono/node-server';
import { openDb } from '../core/index.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { serveWeb } from './static.js';

const config = loadConfig();
const db = openDb(config.dbPath);
const app = createApp({
  db,
  dataDir: config.dataDir,
  version: config.version,
  publicUrl: config.publicUrl,
  cookieSecure: config.cookieSecure,
  trustProxy: config.trustProxy,
  landingEnabled: config.landingEnabled,
  log: true,
});
serveWeb(app, config.webDist);

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`Raízes ${config.version} listening on :${info.port} (data: ${config.dataDir})`);
});

const purge = setInterval(() => {
  try {
    db.prepare('DELETE FROM session WHERE expires_at <= ?').run(new Date().toISOString());
  } catch (e) {
    console.error('session purge failed:', e);
  }
}, 6 * 3600_000);
purge.unref();

function shutdown(signal: string) {
  console.log(`${signal}: shutting down`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
