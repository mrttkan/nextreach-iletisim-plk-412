import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import type { CrmSettings } from '../crm/hasat-client.ts';
import { pushOne, reconcileWithHasat, retryLead } from '../crm/sync-worker.ts';
import { handleCrmWebhook } from '../crm/webhook.ts';
import { submitLead } from '../leads/intake.ts';
import { listLeads } from '../leads/repository.ts';
import { log } from '../shared/log.ts';
import { appError, err, ok } from '../shared/result.ts';
import type { AppError, Result } from '../shared/result.ts';

export type AppDeps = { db: DatabaseSync; crm?: CrmSettings };
const crmOf = (d: AppDeps): CrmSettings =>
  d.crm ?? { crmUrl: (process.env.CRM_URL || 'http://localhost:4010').replace(/\/+$/, ''), crmApiKey: process.env.CRM_API_KEY || 'hasat-dev-key' };

const PUBLIC_DIR = fileURLToPath(new URL('../../../web/public/', import.meta.url));
const MAX_BODY_BYTES = 64 * 1024;
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const STATUS_BY_CODE: Record<string, number> = {
  validation: 400,
  invalid_json: 400,
  not_found: 404,
  consent_required: 409,
  crm_rate_limited: 503,
  payload_too_large: 413,
};

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function sendError(res: ServerResponse, error: AppError, status = STATUS_BY_CODE[error.code] ?? 500): void {
  if (status >= 500) log.error('http.error', { code: error.code, reason: error.message });
  sendJson(res, status, { error });
}

async function readBody(req: IncomingMessage): Promise<Result<unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return err(appError('payload_too_large', 'İstek gövdesi çok büyük'));
    chunks.push(chunk);
  }
  try {
    return ok(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  } catch {
    return err(appError('invalid_json', 'İstek gövdesi geçerli JSON değil'));
  }
}

async function serveStatic(res: ServerResponse, pathname: string): Promise<void> {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = normalize(join(PUBLIC_DIR, relative));
  if (!file.startsWith(PUBLIC_DIR)) return sendError(res, appError('not_found', 'Dosya bulunamadı'));
  try {
    const content = await readFile(file);
    res.writeHead(200, { 'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(content);
  } catch {
    sendError(res, appError('not_found', 'Dosya bulunamadı'));
  }
}

async function route(deps: AppDeps, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  const method = req.method ?? 'GET';

  if (method === 'GET' && pathname === '/api/health') return sendJson(res, 200, { ok: true });

  if (method === 'POST' && pathname === '/api/leads') {
    const body = await readBody(req);
    if (!body.ok) return sendError(res, body.error);
    const result = submitLead(deps.db, body.value);
    if (!result.ok) return sendError(res, result.error);
    if (result.value.created && result.value.lead.consent) {
      void pushOne(deps.db, crmOf(deps), result.value.lead.id);
    }
    return sendJson(res, result.value.created ? 201 : 200, result.value.lead);
  }

  if (method === 'GET' && pathname === '/api/leads') {
    const leads = listLeads(deps.db);
    if (!leads.ok) return sendError(res, leads.error);
    return sendJson(res, 200, { leads: leads.value });
  }

  if (method === 'POST' && pathname === '/api/crm/webhook') {
    const body = await readBody(req);
    if (!body.ok) return sendError(res, body.error);
    const handled = handleCrmWebhook(deps.db, body.value);
    if (!handled.ok) return sendError(res, handled.error);
    return sendJson(res, 200, { received: true });
  }

  const retry = method === 'POST' ? /^\/api\/leads\/([^/]+)\/retry$/.exec(pathname) : null;
  if (retry) {
    const result = await retryLead(deps.db, crmOf(deps), decodeURIComponent(retry[1]));
    return result.ok ? sendJson(res, 200, result.value) : sendError(res, result.error);
  }

  if (method === 'POST' && pathname === '/api/crm/reconcile') {
    const result = await reconcileWithHasat(deps.db, crmOf(deps));
    return result.ok ? sendJson(res, 200, result.value) : sendError(res, result.error);
  }

  if (pathname.startsWith('/api/')) return sendError(res, appError('not_found', 'Uç nokta bulunamadı'));
  if (method === 'GET' || method === 'HEAD') return serveStatic(res, decodeURIComponent(pathname));
  return sendError(res, appError('method_not_allowed', 'Yöntem desteklenmiyor'), 405);
}

export function createApp(deps: AppDeps): Server {
  return createServer((req, res) => {
    route(deps, req, res).catch((e: unknown) => {
      log.error('http.unhandled', { path: req.url, reason: e instanceof Error ? e.message : String(e) });
      if (!res.headersSent) sendJson(res, 500, { error: appError('internal', 'Beklenmeyen bir hata oluştu') });
      else res.end();
    });
  });
}
