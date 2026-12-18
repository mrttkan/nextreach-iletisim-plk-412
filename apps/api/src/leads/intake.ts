import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { now } from '../shared/clock.ts';
import { log } from '../shared/log.ts';
import { appError, err, ok } from '../shared/result.ts';
import type { Result } from '../shared/result.ts';
import { responseDeadline } from './business-hours.ts';
import { appendMessage, findRecentByEmail, insertLead } from './repository.ts';
import type { Lead } from './repository.ts';

export type LeadInput = {
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  message: string;
  urgent: boolean;
  consent: boolean;
};

export type SubmitOutcome = { lead: Lead; created: boolean };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

export function parseLeadInput(body: unknown): Result<LeadInput> {
  if (typeof body !== 'object' || body === null) {
    return err(appError('validation', 'İstek gövdesi bir JSON nesnesi olmalı'));
  }
  const fields = body as Record<string, unknown>;
  const name = optionalText(fields.name);
  // İş kuralları: e-posta küçük harf, kırpılmış.
  const email = typeof fields.email === 'string' ? fields.email.trim().toLowerCase() : '';
  const message = optionalText(fields.message);
  if (!name) return err(appError('validation', 'Ad alanı zorunlu'));
  if (!EMAIL_PATTERN.test(email)) return err(appError('validation', 'Geçerli bir e-posta adresi girin'));
  if (!message) return err(appError('validation', 'Mesaj alanı zorunlu'));
  return ok({
    name,
    email,
    phone: optionalText(fields.phone),
    company: optionalText(fields.company),
    message,
    urgent: fields.urgent === true,
    consent: fields.consent === true,
  });
}

export function submitLead(db: DatabaseSync, body: unknown): Result<SubmitOutcome> {
  const parsed = parseLeadInput(body);
  if (!parsed.ok) return parsed;
  const input = parsed.value;
  // KVKK: ad, e-posta, telefon log'a yazılmaz; talebe id ile atıf yapılır.
  log.info('lead.received', { urgent: input.urgent, consent: input.consent });

  const at = now();
  const recent = findRecentByEmail(db, input.email, new Date(at.getTime() - DUPLICATE_WINDOW_MS));
  if (!recent.ok) return recent;
  if (recent.value) {
    const merged = appendMessage(db, recent.value, input.message, at);
    if (!merged.ok) return merged;
    log.info('lead.merged', { id: merged.value.id, messages: merged.value.messages.length });
    return ok({ lead: merged.value, created: false });
  }

  const lead: Lead = {
    id: `ld_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    name: input.name,
    email: input.email,
    phone: input.phone,
    company: input.company,
    messages: [input.message],
    urgent: input.urgent,
    consent: input.consent,
    created_at: at.toISOString(),
    respond_by: responseDeadline(at, input.urgent).toISOString(),
    crm_status: 'pending',
    crm_id: null,
    crm_last_error: null,
    crm_attempts: 0,
    updated_at: at.toISOString(),
  };
  const inserted = insertLead(db, lead);
  if (!inserted.ok) return inserted;
  log.info('lead.created', { id: lead.id, urgent: lead.urgent, consent: lead.consent, respond_by: lead.respond_by });
  return ok({ lead, created: true });
}
