import type { DatabaseSync } from 'node:sqlite';
import { dbError } from '../db.ts';
import { err, ok } from '../shared/result.ts';
import type { Result } from '../shared/result.ts';

export type CrmStatus = 'pending' | 'sent' | 'failed';

export type Lead = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  messages: string[];
  urgent: boolean;
  consent: boolean;
  created_at: string;
  respond_by: string;
  crm_status: CrmStatus;
  crm_id: string | null;
  crm_last_error: string | null;
  crm_attempts: number;
  updated_at: string;
};

type Row = Record<string, string | number | null>;

function toLead(row: Row): Lead {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    phone: row.phone === null ? null : String(row.phone),
    company: row.company === null ? null : String(row.company),
    messages: JSON.parse(String(row.messages)),
    urgent: row.urgent === 1,
    consent: row.consent === 1,
    created_at: String(row.created_at),
    respond_by: String(row.respond_by),
    crm_status: row.crm_status as CrmStatus,
    crm_id: row.crm_id === null ? null : String(row.crm_id),
    crm_last_error: row.crm_last_error === null ? null : String(row.crm_last_error),
    crm_attempts: Number(row.crm_attempts),
    updated_at: String(row.updated_at),
  };
}

function attempt<T>(fn: () => T): Result<T> {
  try {
    return ok(fn());
  } catch (e) {
    return err(dbError(e));
  }
}

export function insertLead(db: DatabaseSync, lead: Lead): Result<Lead> {
  return attempt(() => {
    db.prepare(
      `INSERT INTO leads (id, name, email, phone, company, messages, urgent, consent, created_at,
         respond_by, crm_status, crm_id, crm_last_error, crm_attempts, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      lead.id, lead.name, lead.email, lead.phone, lead.company, JSON.stringify(lead.messages),
      lead.urgent ? 1 : 0, lead.consent ? 1 : 0, lead.created_at, lead.respond_by,
      lead.crm_status, lead.crm_id, lead.crm_last_error, lead.crm_attempts, lead.updated_at,
    );
    return lead;
  });
}

export function findById(db: DatabaseSync, id: string): Result<Lead | null> {
  return attempt(() => {
    const row = db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Row | undefined;
    return row ? toLead(row) : null;
  });
}

export function findRecentByEmail(db: DatabaseSync, email: string, since: Date): Result<Lead | null> {
  return attempt(() => {
    const row = db
      .prepare('SELECT * FROM leads WHERE lower(trim(email)) = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1')
      .get(email, since.toISOString()) as Row | undefined;
    return row ? toLead(row) : null;
  });
}

export function appendMessage(db: DatabaseSync, lead: Lead, message: string, at: Date): Result<Lead> {
  return attempt(() => {
    const messages = [...lead.messages, message];
    db.prepare('UPDATE leads SET messages = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(messages), at.toISOString(), lead.id);
    return { ...lead, messages, updated_at: at.toISOString() };
  });
}

export function listLeads(db: DatabaseSync): Result<Lead[]> {
  return attempt(() => (db.prepare('SELECT * FROM leads ORDER BY created_at DESC').all() as Row[]).map(toLead));
}

export function listDueForSync(db: DatabaseSync, limit: number): Result<Lead[]> {
  return attempt(() =>
    (db
      .prepare(`SELECT * FROM leads WHERE consent = 1 AND crm_status = 'pending' ORDER BY created_at LIMIT ?`)
      .all(limit) as Row[]).map(toLead),
  );
}

export function markSent(db: DatabaseSync, id: string, crmId: string | null, at: Date): Result<void> {
  return attempt(() => {
    db.prepare(
      `UPDATE leads SET crm_status = 'sent', crm_id = COALESCE(?, crm_id), crm_last_error = NULL, updated_at = ?
       WHERE id = ? AND consent = 1`,
    ).run(crmId, at.toISOString(), id);
  });
}

export function recordDeferral(db: DatabaseSync, id: string, message: string, at: Date): Result<void> {
  return attempt(() => {
    db.prepare(`UPDATE leads SET crm_last_error = ?, updated_at = ? WHERE id = ?`).run(message, at.toISOString(), id);
  });
}

export function recordSyncFailure(db: DatabaseSync, id: string, message: string, maxAttempts: number, at: Date): Result<void> {
  return attempt(() => {
    db.prepare(
      `UPDATE leads SET crm_attempts = crm_attempts + 1, crm_last_error = ?,
         crm_status = CASE WHEN crm_attempts + 1 >= ? THEN 'failed' ELSE 'pending' END, updated_at = ?
       WHERE id = ?`,
    ).run(message, maxAttempts, at.toISOString(), id);
  });
}

export function markFailed(db: DatabaseSync, id: string, message: string, at: Date): Result<void> {
  return attempt(() => {
    db.prepare(`UPDATE leads SET crm_status = 'failed', crm_last_error = ?, updated_at = ? WHERE id = ?`)
      .run(message, at.toISOString(), id);
  });
}

// Aynı event_id yeniden gelirse false döner.
export function insertCrmEvent(db: DatabaseSync, eventId: string, leadId: string, type: string, at: Date): Result<boolean> {
  return attempt(() => {
    const result = db.prepare('INSERT OR IGNORE INTO crm_events (event_id, lead_id, type, received_at) VALUES (?, ?, ?, ?)')
      .run(eventId, leadId, type, at.toISOString());
    return Number(result.changes) > 0;
  });
}

export function requeueLead(db: DatabaseSync, id: string, at: Date): Result<void> {
  return attempt(() => {
    db.prepare(`UPDATE leads SET crm_status = 'pending', crm_attempts = 0, updated_at = ? WHERE id = ? AND consent = 1`)
      .run(at.toISOString(), id);
  });
}

export function markMissingFromCrm(db: DatabaseSync, id: string, at: Date): Result<void> {
  return attempt(() => {
    db.prepare(
      `UPDATE leads SET crm_status = CASE WHEN consent = 1 THEN 'pending' ELSE 'failed' END, crm_id = NULL,
         crm_attempts = 0, crm_last_error = ?, updated_at = ? WHERE id = ?`,
    ).run('Hasat\'ta kaydı yok (mutabakat); yeniden gönderilecek', at.toISOString(), id);
  });
}
