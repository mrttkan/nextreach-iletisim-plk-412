import assert from 'node:assert/strict';
import { test } from 'node:test';
import { responseDeadline } from '../apps/api/src/leads/business-hours.ts';

test('acil talep mesai içinde 2 iş saati sonra yanıtlanmalı', () => {
  const due = responseDeadline(new Date('2026-10-27T10:00:00.000Z'), true);
  assert.equal(due.toISOString(), '2026-10-27T12:00:00.000Z');
});

test('acil olmayan talep 2 iş günü sonra yanıtlanmalı', () => {
  const due = responseDeadline(new Date('2026-10-27T10:00:00.000Z'), false);
  assert.equal(due.toISOString(), '2026-10-29T10:00:00.000Z');
});

// docs/is-kurallari.md örnekleri ve PLK-412; saatler İstanbul, ISO değerler UTC.
const cases: [string, string, string][] = [
  ['Salı 14:00 → 16:00', '2026-10-27T11:00:00.000Z', '2026-10-27T13:00:00.000Z'],
  ['Cuma 19:00 → Pazartesi 11:00', '2026-10-30T16:00:00.000Z', '2026-11-02T08:00:00.000Z'],
  ['Salı 08:30 → 11:00', '2026-10-27T05:30:00.000Z', '2026-10-27T08:00:00.000Z'],
  ['PLK-412: Cuma 18:30 → Pazartesi 11:00 (20:30 değil)', '2026-10-30T15:30:00.000Z', '2026-11-02T08:00:00.000Z'],
  ['UTC Pazar, İstanbul Pazartesi 01:00 → 11:00', '2026-11-01T22:00:00.000Z', '2026-11-02T08:00:00.000Z'],
];
for (const [name, created, expected] of cases) {
  test(`acil talep, İstanbul mesaisi: ${name}`, () => {
    assert.equal(responseDeadline(new Date(created), true).toISOString(), expected);
  });
}
