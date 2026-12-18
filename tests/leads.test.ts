import assert from 'node:assert/strict';
import { test } from 'node:test';
import { submitLead } from '../apps/api/src/leads/intake.ts';
import { listDueForSync, listLeads } from '../apps/api/src/leads/repository.ts';
import { freshDb, sampleLead, setNow } from './helpers.ts';

test('yeni talep kaydedilir ve CRM kuyruğuna girer', () => {
  setNow('2026-10-27T10:00:00.000Z');
  const db = freshDb();
  const result = submitLead(db, sampleLead);
  assert.ok(result.ok);
  assert.equal(result.value.created, true);
  assert.equal(result.value.lead.crm_status, 'pending');
  assert.equal(result.value.lead.created_at, '2026-10-27T10:00:00.000Z');
  const due = listDueForSync(db, 10);
  assert.ok(due.ok);
  assert.deepEqual(due.value.map((l) => l.id), [result.value.lead.id]);
});

test('aynı e-postadan 24 saat içinde gelen ikinci mesaj aynı talebe eklenir', () => {
  setNow('2026-10-27T10:00:00.000Z');
  const db = freshDb();
  const first = submitLead(db, sampleLead);
  setNow('2026-10-28T09:00:00.000Z');
  const second = submitLead(db, { ...sampleLead, message: 'Teslim süresini de öğrenebilir miyiz?' });
  assert.ok(first.ok && second.ok);
  assert.equal(second.value.created, false);
  assert.equal(second.value.lead.id, first.value.lead.id);
  assert.equal(second.value.lead.messages.length, 2);
});

test('e-posta büyük harfle ya da boşluklu yazılsa da aynı talep sayılır', () => {
  setNow('2026-10-27T10:00:00.000Z');
  const db = freshDb();
  const first = submitLead(db, sampleLead);
  const second = submitLead(db, { ...sampleLead, email: '  Selin.Arikan@Pelikan.example ', message: 'Telefonla da ulaşabilirsiniz.' });
  assert.ok(first.ok && second.ok);
  assert.equal(second.value.lead.id, first.value.lead.id);
  const all = listLeads(db);
  assert.ok(all.ok);
  assert.equal(all.value.length, 1);
});

test('24 saatten sonra gelen talep yeni kayıt açar', () => {
  setNow('2026-10-27T10:00:00.000Z');
  const db = freshDb();
  const first = submitLead(db, sampleLead);
  setNow('2026-10-28T10:30:00.000Z');
  const second = submitLead(db, sampleLead);
  assert.ok(first.ok && second.ok);
  assert.equal(second.value.created, true);
  assert.notEqual(second.value.lead.id, first.value.lead.id);
});

test('rıza vermeyen talep kaydedilir ama CRM kuyruğuna girmez', () => {
  setNow('2026-10-27T10:00:00.000Z');
  const db = freshDb();
  const result = submitLead(db, { ...sampleLead, consent: false });
  assert.ok(result.ok);
  assert.equal(result.value.lead.consent, false);
  const due = listDueForSync(db, 10);
  assert.ok(due.ok);
  assert.equal(due.value.length, 0);
});

test('geçersiz e-posta ve eksik mesaj reddedilir', () => {
  const db = freshDb();
  const badEmail = submitLead(db, { ...sampleLead, email: 'selin-pelikan' });
  assert.equal(badEmail.ok, false);
  const noMessage = submitLead(db, { ...sampleLead, message: '   ' });
  assert.equal(noMessage.ok, false);
});

test('talep alınırken log\'a telefon, e-posta ya da ad yazılmaz', () => {
  setNow('2026-10-27T10:00:00.000Z');
  const lines: string[] = [];
  const write = process.stdout.write;
  process.env.LOG_LEVEL = 'info';
  process.stdout.write = ((chunk: string) => lines.push(String(chunk)) > 0) as typeof process.stdout.write;
  try {
    submitLead(freshDb(), sampleLead);
  } finally {
    process.stdout.write = write;
    process.env.LOG_LEVEL = 'silent';
  }
  const output = lines.join('');
  assert.match(output, /lead\.created/);
  for (const secret of [sampleLead.phone, sampleLead.email, sampleLead.name]) assert.ok(!output.includes(secret), secret);
});
