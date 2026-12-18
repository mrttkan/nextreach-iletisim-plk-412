import { loadConfig } from './config.ts';
import { reconcileWithHasat, startSyncWorker } from './crm/sync-worker.ts';
import { openDatabase } from './db.ts';
import { createApp } from './http/server.ts';
import { log } from './shared/log.ts';

const config = loadConfig(process.env);
if (!config.ok) {
  log.error('config.invalid', { reason: config.error.message });
  process.exit(1);
}
const { port, dbPath, crmUrl, syncIntervalMs } = config.value;

const opened = openDatabase(dbPath);
if (!opened.ok) {
  log.error('db.open_failed', { code: opened.error.code, reason: opened.error.message });
  process.exit(1);
}
const db = opened.value;

const server = createApp({ db, crm: config.value });
// Eski sürümün kaybettiği talepleri geri getirir.
void reconcileWithHasat(db, config.value);
const worker = startSyncWorker(db, config.value, syncIntervalMs);

server.listen(port, () => {
  log.info('api.started', { port, crm: crmUrl, db: dbPath, sync_ms: syncIntervalMs });
});

function shutdown(signal: string): void {
  log.info('api.stopping', { signal });
  worker.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
