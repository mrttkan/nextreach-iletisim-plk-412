import type { DatabaseSync } from 'node:sqlite';
import { findById, insertCrmEvent, markSent } from '../leads/repository.ts';
import { now } from '../shared/clock.ts';
import { log } from '../shared/log.ts';
import { appError, err, ok } from '../shared/result.ts';
import type { Result } from '../shared/result.ts';

type CrmEvent = {
  id: string;
  type: string;
  data: { id: string; external_ref: string | null };
};

function parseEvent(body: unknown): Result<CrmEvent> {
  const event = body as Partial<CrmEvent> | null;
  if (!event || typeof event.id !== 'string' || typeof event.type !== 'string') {
    return err(appError('validation', 'Webhook gövdesi tanınmadı'));
  }
  const data = event.data as Partial<CrmEvent['data']> | undefined;
  if (!data || typeof data.id !== 'string') return err(appError('validation', 'Webhook data.id eksik'));
  return ok({ id: event.id, type: event.type, data: { id: data.id, external_ref: data.external_ref ?? null } });
}

export function handleCrmWebhook(db: DatabaseSync, body: unknown): Result<{ leadId: string | null }> {
  const parsed = parseEvent(body);
  if (!parsed.ok) return parsed;
  const event = parsed.value;
  if (event.type !== 'lead.created') return ok({ leadId: null });

  const found = event.data.external_ref ? findById(db, event.data.external_ref) : ok(null);
  if (!found.ok) return found;
  if (!found.value) {
    // Bizim açmadığımız kayıt (ör. ERP aynı hesabı kullanıyor); 2xx dışı cevap yalnız hata log'u üretir.
    log.warn('crm.webhook_unknown_lead', { event: event.id, crm_id: event.data.id });
    return ok({ leadId: null });
  }
  const lead = found.value;

  const at = now();
  const recorded = insertCrmEvent(db, event.id, lead.id, event.type, at);
  if (!recorded.ok) return recorded;
  if (!recorded.value) return ok({ leadId: lead.id }); // aynı olay yeniden geldi (teslim en az bir kez)
  const saved = markSent(db, lead.id, event.data.id, at);
  if (!saved.ok) return saved;
  log.info('crm.webhook', { event: event.id, lead: lead.id, crm_id: event.data.id });
  return ok({ leadId: lead.id });
}
