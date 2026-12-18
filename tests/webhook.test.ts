import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleCrmWebhook } from '../apps/api/src/crm/webhook.ts';
import { submitLead } from '../apps/api/src/leads/intake.ts';
import { findById } from '../apps/api/src/leads/repository.ts';
import { freshDb, sampleLead, setNow } from './helpers.ts';

// PLK-412: evt_7788
test('aynı webhook olayı iki kez gelirse talep CRM\'de kalır', () => {
  setNow('2026-10-26T07:00:40.000Z');
  const db = freshDb();
  const created = submitLead(db, sampleLead);
  assert.ok(created.ok);
  const event = { id: 'evt_7788', type: 'lead.created', data: { id: 'hl_10448', external_ref: created.value.lead.id } };
  assert.ok(handleCrmWebhook(db, event).ok);
  assert.ok(handleCrmWebhook(db, event).ok);
  const lead = findById(db, created.value.lead.id);
  assert.ok(lead.ok && lead.value);
  assert.equal(lead.value.crm_status, 'sent');
  assert.equal(lead.value.crm_id, 'hl_10448');
});
