import type { DatabaseSync } from 'node:sqlite';
import { findById, listDueForSync, listLeads, markMissingFromCrm, markSent, recordDeferral, recordSyncFailure, requeueLead } from '../leads/repository.ts';
import type { Lead } from '../leads/repository.ts';
import { now } from '../shared/clock.ts';
import { log } from '../shared/log.ts';
import { appError, err, ok } from '../shared/result.ts';
import type { Result } from '../shared/result.ts';
import { listHasatPage, pushLead } from './hasat-client.ts';
import type { CrmSettings } from './hasat-client.ts';

const BATCH_SIZE = 20;
export const MAX_ATTEMPTS = 5;

export type SyncWorker = { stop: () => void };

type Outcome = 'sent' | 'skipped' | 'deferred' | 'failed';
const inFlight = new Map<string, Promise<Outcome>>();

export function pushOne(db: DatabaseSync, settings: CrmSettings, leadId: string): Promise<Outcome> {
  const running = inFlight.get(leadId) ?? send(db, settings, leadId).finally(() => inFlight.delete(leadId));
  inFlight.set(leadId, running);
  return running;
}

async function send(db: DatabaseSync, settings: CrmSettings, leadId: string): Promise<Outcome> {
  const found = findById(db, leadId);
  const lead = found.ok ? found.value : null;
  if (!lead || !lead.consent || lead.crm_status !== 'pending') return 'skipped';
  const pushed = await pushLead(settings, lead);
  if (pushed.ok) {
    const saved = markSent(db, lead.id, pushed.value.crmId, now());
    if (saved.ok) return 'sent';
    log.error('sync.save_failed', { lead: lead.id, code: saved.error.code, reason: saved.error.message });
    return 'failed';
  }
  log.warn('crm.push_failed', { lead: lead.id, code: pushed.error.code, error: pushed.error.message });
  const deferred = pushed.error.code === 'crm_rate_limited';
  const saved = deferred
    ? recordDeferral(db, lead.id, pushed.error.message, now())
    : recordSyncFailure(db, lead.id, pushed.error.message, MAX_ATTEMPTS, now());
  if (!saved.ok) log.error('sync.save_failed', { lead: lead.id, code: saved.error.code, reason: saved.error.message });
  return deferred ? 'deferred' : 'failed';
}

export async function syncPendingLeads(db: DatabaseSync, settings: CrmSettings): Promise<Result<number>> {
  const due = listDueForSync(db, BATCH_SIZE);
  if (!due.ok) {
    log.warn('sync.tick_skipped', { code: due.error.code, reason: due.error.message });
    return due;
  }
  let sent = 0;
  for (const lead of due.value) {
    const outcome = await pushOne(db, settings, lead.id);
    if (outcome === 'sent') sent += 1;
    if (outcome === 'deferred') break; // Retry-After dolmadan kalanlar da 429 alır
  }
  return ok(sent);
}

export function startSyncWorker(db: DatabaseSync, settings: CrmSettings, intervalMs: number): SyncWorker {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await syncPendingLeads(db, settings);
    } finally {
      running = false;
    }
  }, intervalMs);
  return { stop: () => clearInterval(timer) };
}

export async function retryLead(db: DatabaseSync, crm: CrmSettings, id: string): Promise<Result<Lead>> {
  const f = findById(db, id);
  if (!f.ok) return f;
  if (!f.value) return err(appError('not_found', `Talep bulunamadı: ${id}`));
  if (!f.value.consent) return err(appError('consent_required', 'CRM paylaşım onayı yok'));
  const { crm_id: cid, crm_status: st } = f.value;
  if (cid && st === 'sent') return ok(f.value);
  const s = cid ? markSent(db, id, cid, now()) : requeueLead(db, id, now());
  if (!s.ok) return s;
  if (!cid) await pushOne(db, crm, id);
  const a = findById(db, id);
  return a.ok && a.value ? ok(a.value) : err(appError('not_found', id));
}

export async function reconcileWithHasat(db: DatabaseSync, crm: CrmSettings): Promise<Result<{ sent: number; missing: number }>> {
  const startedAt = now().toISOString();
  const byRef = new Map<string, string>();
  let cursor: string | null = null;
  let waited = 0;
  for (;;) {
    const page = await listHasatPage(crm, cursor);
    if (!page.ok) {
      const wait = page.error.retryAfterMs ?? Infinity;
      if (waited + wait > 120_000) return page;
      waited += wait;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    for (const r of page.value.records) if (r.external_ref && !byRef.has(r.external_ref)) byRef.set(r.external_ref, r.id);
    if (!(cursor = page.value.next)) break;
  }
  const leads = listLeads(db);
  if (!leads.ok) return leads;
  const out = { sent: 0, missing: 0 };
  for (const l of leads.value) {
    const cid = byRef.get(l.id);
    if (cid && l.consent && (l.crm_id !== cid || l.crm_status !== 'sent')) {
      if (!markSent(db, l.id, cid, now()).ok) return err(appError('db', 'Kaydedilemedi'));
      out.sent += 1;
    } else if (!cid && l.crm_status === 'sent' && l.updated_at <= startedAt) {
      if (!markMissingFromCrm(db, l.id, now()).ok) return err(appError('db', 'Kaydedilemedi'));
      out.missing += 1;
    }
  }
  return ok(out);
}
