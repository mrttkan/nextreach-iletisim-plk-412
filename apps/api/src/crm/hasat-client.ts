import type { Lead } from '../leads/repository.ts';
import { monotonicMs } from '../shared/clock.ts';
import { log } from '../shared/log.ts';
import { appError, err, ok } from '../shared/result.ts';
import type { AppError, Result } from '../shared/result.ts';

export type CrmSettings = { crmUrl: string; crmApiKey: string };
export type PushResult = { crmId: string; status: number };
export type CrmError = AppError & { retryAfterMs?: number };

const REQUEST_TIMEOUT_MS = 10_000;
const blockedUntil = new Map<string, number>();

export function resetCrmRateLimit(): void {
  blockedUntil.clear();
}

export function toHasatPayload(lead: Lead): Record<string, unknown> {
  return {
    external_ref: lead.id,
    full_name: lead.name,
    email: lead.email,
    phone: lead.phone,
    company: lead.company,
    note: lead.messages.join('\n\n'),
    priority: lead.urgent ? 'high' : 'normal',
    due_at: lead.respond_by,
  };
}

function describe(e: unknown): string {
  const cause = (e as { cause?: unknown }).cause;
  if (cause instanceof Error) return cause.message;
  return e instanceof Error ? e.message : String(e);
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    const body = await res.json();
    return typeof body === 'object' && body !== null ? body : {};
  } catch {
    return {};
  }
}

async function request(settings: CrmSettings, path: string, init: RequestInit): Promise<Result<Response, CrmError>> {
  const gate = `${settings.crmUrl} ${settings.crmApiKey}`;
  const waitMs = (blockedUntil.get(gate) ?? 0) - monotonicMs();
  if (waitMs > 0) {
    return err({ code: 'crm_rate_limited', message: `Hasat hız sınırı; ${Math.ceil(waitMs / 1000)} sn sonra yeniden denenecek`, retryAfterMs: waitMs });
  }
  let res: Response;
  try {
    res = await fetch(`${settings.crmUrl}${path}`, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${settings.crmApiKey}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    return err(appError('crm_unreachable', describe(e)));
  }
  if (res.status === 429) {
    const retryAfterMs = (Number(res.headers.get('retry-after')) || 60) * 1000;
    blockedUntil.set(gate, monotonicMs() + retryAfterMs);
    return err({ code: 'crm_rate_limited', message: `Hasat hız sınırı (429); ${retryAfterMs / 1000} sn sonra yeniden denenecek`, retryAfterMs });
  }
  if (res.status >= 500) {
    return err(appError('crm_unavailable', `Hasat CRM ${res.status}`));
  }
  return ok(res);
}

export async function pushLead(settings: CrmSettings, lead: Lead): Promise<Result<PushResult, CrmError>> {
  const sent = await request(settings, '/v1/leads', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': lead.id },
    body: JSON.stringify(toHasatPayload(lead)),
  });
  if (!sent.ok) return sent;
  const res = sent.value;
  const body = await readJson(res);
  const crmId = typeof body.id === 'string' ? body.id : null;
  log.info('crm.push', { lead: lead.id, status: res.status, crm_id: crmId });
  if ((res.status === 201 || res.status === 200) && crmId) return ok({ crmId, status: res.status });
  return err(appError('crm_rejected', `Hasat CRM ${res.status}`));
}

export type HasatPage = { records: { id: string; external_ref: string | null }[]; next: string | null };

export async function listHasatPage(settings: CrmSettings, cursor: string | null): Promise<Result<HasatPage, CrmError>> {
  const sent = await request(settings, `/v1/leads?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, {});
  if (!sent.ok) return sent;
  const body = await readJson(sent.value);
  if (sent.value.status !== 200 || !Array.isArray(body.data)) return err(appError('crm_rejected', `Hasat CRM ${sent.value.status}`));
  const next = typeof body.next_cursor === 'string' && body.next_cursor !== '0' ? body.next_cursor : null;
  return ok({ records: body.data as HasatPage['records'], next });
}
