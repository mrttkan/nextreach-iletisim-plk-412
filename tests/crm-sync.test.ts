import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { resetCrmRateLimit } from '../apps/api/src/crm/hasat-client.ts';
import { syncPendingLeads } from '../apps/api/src/crm/sync-worker.ts';
import { createApp } from '../apps/api/src/http/server.ts';
import { submitLead } from '../apps/api/src/leads/intake.ts';
import { findById } from '../apps/api/src/leads/repository.ts';
import { createHasatServer } from '../mock-crm/server.ts';
import { freshDb, sampleLead, setNow } from './helpers.ts';

const crm = createHasatServer({ apiKey: 'test-key', webhookUrl: null, testMode: true, chaos: false });
let crmUrl = '';

before(async () => {
  await new Promise<void>((resolve) => crm.listen(0, '127.0.0.1', resolve));
  crmUrl = `http://127.0.0.1:${(crm.address() as AddressInfo).port}`;
});
after(() => {
  crm.closeAllConnections();
  crm.close();
});
beforeEach(async () => {
  setNow('2026-10-27T10:00:00.000Z');
  resetCrmRateLimit();
  await fetch(`${crmUrl}/__test/reset`, { method: 'POST' });
});

const crmConfig = (config: object) => fetch(`${crmUrl}/__test/config`, { method: 'POST', body: JSON.stringify(config) });

async function crmRecords(): Promise<{ id: string; email: string }[]> {
  const res = await fetch(`${crmUrl}/__test/records`);
  return (await res.json()).records;
}

test('onaylı talep CRM\'e gönderilir ve crm_id kaydedilir', async () => {
  const db = freshDb();
  const created = submitLead(db, sampleLead);
  assert.ok(created.ok);
  const synced = await syncPendingLeads(db, { crmUrl, crmApiKey: 'test-key' });
  assert.ok(synced.ok);
  const records = await crmRecords();
  assert.equal(records.length, 1);
  const lead = findById(db, created.value.lead.id);
  assert.ok(lead.ok && lead.value);
  assert.equal(lead.value.crm_status, 'sent');
  assert.equal(lead.value.crm_id, records[0].id);
});

test('CRM\'e ulaşılamazsa talep bekliyor durumunda kalır ve hata kaydedilir', async () => {
  const db = freshDb();
  const created = submitLead(db, sampleLead);
  assert.ok(created.ok);
  await syncPendingLeads(db, { crmUrl: 'http://127.0.0.1:9', crmApiKey: 'test-key' });
  const lead = findById(db, created.value.lead.id);
  assert.ok(lead.ok && lead.value);
  assert.equal(lead.value.crm_status, 'pending');
  assert.equal(lead.value.crm_attempts, 1);
  assert.ok(lead.value.crm_last_error);
});

test('rıza vermeyen talep CRM\'e gönderilmez', async () => {
  const db = freshDb();
  submitLead(db, { ...sampleLead, consent: false });
  await syncPendingLeads(db, { crmUrl, crmApiKey: 'test-key' });
  assert.equal((await crmRecords()).length, 0);
});

// PLK-412: ld_c3d8417f0e2b
test('429 alan talep bekliyor kalır, deneme hakkı yenmez; tur Retry-After dolmadan durur', async () => {
  const db = freshDb();
  const id = mkLead(db);
  mkLead(db);
  await crmConfig({ force429: { count: 1, retryAfter: 30 } });
  await syncPendingLeads(db, { crmUrl, crmApiKey: 'test-key' });
  const l = getLead(db, id);
  assert.equal(l.crm_status, 'pending');
  assert.equal(l.crm_attempts, 0);
  assert.match(l.crm_last_error ?? '', /429/);
  const posts = (await (await fetch(`${crmUrl}/__test/requests`)).json()).requests.filter((r: { method: string }) => r.method === 'POST');
  assert.equal(posts.length, 1);
  resetCrmRateLimit();
  await syncPendingLeads(db, { crmUrl, crmApiKey: 'test-key' });
  assert.equal((await crmRecords()).length, 2);
});

// PLK-412: ld_8e3a7c05b1d9
test('cevabı kopan istek yeniden denenince Hasat\'ta tek kayıt kalır', async () => {
  const db = freshDb();
  const id = mkLead(db);
  await crmConfig({ dropResponses: 1 });
  await syncPendingLeads(db, { crmUrl, crmApiKey: 'test-key' });
  await syncPendingLeads(db, { crmUrl, crmApiKey: 'test-key' });
  const recs = await crmRecords();
  assert.equal(recs.length, 1);
  assert.equal(getLead(db, id).crm_id, recs[0].id);
});

async function withApi(fn: (db: ReturnType<typeof freshDb>, post: (p: string, b?: object) => Promise<Response>) => Promise<void>) {
  const db = freshDb();
  const app: Server = createApp({ db, crm: { crmUrl, crmApiKey: 'test-key' } });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const api = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  try { await fn(db, (p, b) => fetch(`${api}${p}`, { method: 'POST', body: b ? JSON.stringify(b) : undefined })); }
  finally { app.closeAllConnections(); app.close(); }
}
const addCrm = (ref: string) => fetch(`${crmUrl}/__test/records`, { method: 'POST', body: JSON.stringify({ email: 'x@y.z', external_ref: ref }) });
const mkLead = (db: ReturnType<typeof freshDb>, over = {}) => {
  const r = submitLead(db, { ...sampleLead, email: `${Math.random()}@pelikan.example`, ...over });
  assert.ok(r.ok);
  return r.value.lead.id;
};
const getLead = (db: ReturnType<typeof freshDb>, id: string) => { const r = findById(db, id); assert.ok(r.ok && r.value); return r.value; };

test('retry: 404, rızasız 4xx, eşzamanlı ve tekrar çağrıda tek kayıt', () => withApi(async (db, post) => {
  assert.equal((await post('/api/leads/ld_yok/retry')).status, 404);
  const no = await post(`/api/leads/${mkLead(db, { consent: false })}/retry`);
  assert.ok(no.status >= 400 && no.status < 500);
  const id = mkLead(db);
  db.prepare(`UPDATE leads SET crm_status = 'failed', crm_attempts = 5 WHERE id = ?`).run(id);
  const rs = await Promise.all([post(`/api/leads/${id}/retry`), post(`/api/leads/${id}/retry`)]);
  for (const r of rs) { assert.equal(r.status, 200); assert.equal((await r.json()).crm_status, 'sent'); }
  assert.equal((await post(`/api/leads/${id}/retry`)).status, 200);
  const all = await crmRecords();
  assert.equal(all.length, 1);
  assert.equal(getLead(db, id).crm_id, all[0].id);
}));

test('reconcile: bulunan sent, kayıp pending, ilk sayfa 429 ve crm_id\'li failed onarımı', () => withApi(async (db, post) => {
  const ids = [mkLead(db), mkLead(db), mkLead(db)];
  for (const id of ids) await addCrm(id);
  const lost = mkLead(db);
  db.prepare(`UPDATE leads SET crm_status = 'sent', crm_id = NULL WHERE id = ?`).run(lost);
  const fix = mkLead(db);
  const { id: cid } = await (await addCrm(fix)).json();
  db.prepare(`UPDATE leads SET crm_status = 'failed', crm_id = ? WHERE id = ?`).run(cid, fix);
  await crmConfig({ maxPageSize: 2, rateLimit: { limit: 1, windowMs: 250 } });
  await fetch(`${crmUrl}/v1/leads`, { headers: { authorization: 'Bearer test-key' } });
  assert.equal((await post('/api/crm/reconcile')).status, 200);
  for (const id of [...ids, fix]) assert.equal(getLead(db, id).crm_status, 'sent');
  assert.equal(getLead(db, lost).crm_status, 'pending');
  assert.ok(getLead(db, lost).crm_last_error);
  const retryFix = mkLead(db);
  const { id: cid2 } = await (await addCrm(retryFix)).json();
  db.prepare(`UPDATE leads SET crm_status = 'failed', crm_id = ? WHERE id = ?`).run(cid2, retryFix);
  assert.equal((await post(`/api/leads/${retryFix}/retry`)).status, 200);
  assert.equal(getLead(db, retryFix).crm_status, 'sent');
  assert.equal((await crmRecords()).length, 5);
}));

test('T3: rızalı yeni talep işçi beklemeden Hasat\'a gider, rızasız gitmez', () => withApi(async (db, post) => {
  const r1 = await post('/api/leads', sampleLead);
  const r2 = await post('/api/leads', { ...sampleLead, email: 'no@pelikan.example', consent: false });
  assert.equal(r1.status, 201);
  assert.equal(r2.status, 201);
  const { id } = await r1.json();
  for (let i = 0; i < 30 && getLead(db, id).crm_status !== 'sent'; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(getLead(db, id).crm_status, 'sent');
  assert.equal((await crmRecords()).length, 1);
}));
