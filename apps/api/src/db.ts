import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { appError, err, ok } from './shared/result.ts';
import type { AppError, Result } from './shared/result.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  company TEXT,
  messages TEXT NOT NULL,
  urgent INTEGER NOT NULL,
  consent INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  respond_by TEXT NOT NULL,
  crm_status TEXT NOT NULL DEFAULT 'pending',
  crm_id TEXT,
  crm_last_error TEXT,
  crm_attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS leads_email_created ON leads (email, created_at);
CREATE TABLE IF NOT EXISTS crm_events (
  event_id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL,
  type TEXT NOT NULL,
  received_at TEXT NOT NULL
);
`;

const SQLITE_CODES: Record<number, string> = { 5: 'SQLITE_BUSY', 19: 'SQLITE_CONSTRAINT' };

export function dbError(e: unknown): AppError {
  const errcode = (e as { errcode?: number }).errcode;
  const message = e instanceof Error ? e.message : String(e);
  return appError((errcode !== undefined && SQLITE_CODES[errcode]) || 'SQLITE_ERROR', message);
}

export function openDatabase(path: string): Result<DatabaseSync> {
  try {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    const db = new DatabaseSync(path);
    db.exec('PRAGMA busy_timeout = 5000;');
    if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
    db.exec(SCHEMA);
    return ok(db);
  } catch (e) {
    return err(dbError(e));
  }
}
