import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterLeads, isAfterHours, sortLeads } from '../apps/web/public/admin-sort.js';
import { closingMessage, nextReply, startConversation } from '../apps/web/public/chatbot.js';

function converse(inputs: string[]) {
  let { state } = startConversation();
  let last: ReturnType<typeof nextReply> | undefined;
  for (const input of inputs) {
    last = nextReply(state, input);
    state = last.state;
  }
  return last;
}

test('sohbet botu bütün adımlardan sonra talebi hazırlar', () => {
  const result = converse(['Deniz Tunç', 'deniz.tunc@pelikan.example', 'geç', 'Pelikan', 'Servis randevusu', 'hayır', 'evet']);
  assert.equal(result?.done, true);
  assert.deepEqual(result?.lead, {
    name: 'Deniz Tunç',
    email: 'deniz.tunc@pelikan.example',
    phone: null,
    company: 'Pelikan',
    message: 'Servis randevusu',
    urgent: false,
    consent: true,
  });
});

test('sohbet botu anlaşılmayan evet/hayır cevabında soruyu yineler', () => {
  const result = converse(['Deniz Tunç', 'deniz.tunc@pelikan.example', 'geç', 'geç', 'Pompa arızası', 'belki']);
  assert.equal(result?.done, false);
  assert.equal(result?.state.step, 'urgent');
});

test('yönetici listesinde yanıt süresi yakın olan acil talep üstte', () => {
  const leads = [
    { id: 'a', urgent: false, created_at: '2026-10-27T07:00:00.000Z' },
    { id: 'b', urgent: true, created_at: '2026-10-27T07:00:00.000Z' },
  ];
  assert.deepEqual(sortLeads(leads).map((l: { id: string }) => l.id), ['b', 'a']);
});

// PLK-412: Berlin 17:00 = İstanbul 19:00
test('kapanış mesajı tarayıcının saat diliminden bağımsız, İstanbul mesaisine göre', () => {
  const previous = process.env.TZ;
  process.env.TZ = 'Europe/Berlin';
  try {
    assert.match(closingMessage(new Date('2026-10-26T16:00:00.000Z')), /mesai dışındayız.*Salı 09:00/);
    assert.doesNotMatch(closingMessage(new Date('2026-10-27T11:00:00.000Z')), /mesai dışı/); // Salı 14:00
    assert.match(closingMessage(new Date('2026-11-02T03:00:00.000Z')), /Pazartesi 09:00/); // Pzt 06:00
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('T2: acil ve mesai dışı talepler üstte, aynı düzeyde yanıt süresi sırası korunur', () => {
  assert.equal(isAfterHours('2026-10-27T11:00:00.000Z'), false); // Salı 14:00 İst
  assert.equal(isAfterHours('2026-10-27T15:30:00.000Z'), true); // Salı 18:30 İst
  const input = [
    { id: 'normal-erken', urgent: false, created_at: '2026-10-26T07:00:00.000Z' },
    { id: 'mesai-disi', urgent: false, created_at: '2026-10-27T16:00:00.000Z' },
    { id: 'acil', urgent: true, created_at: '2026-10-27T11:00:00.000Z' },
  ];
  assert.deepEqual(sortLeads(input).map((l: { id: string }) => l.id), ['acil', 'mesai-disi', 'normal-erken']);
  assert.equal(input[0].id, 'normal-erken');
});

test('T5: firma/e-posta araması, acil ve İstanbul tarih filtresi', () => {
  const leads = [
    { id: '1', company: 'Marmara Boya', email: 'hakan@marmara.example', urgent: true, created_at: '2026-10-26T22:00:00.000Z' }, // 27 Ekim İst
    { id: '2', company: 'Ege Yapı', email: 'levent@ege.example', urgent: false, created_at: '2026-10-28T10:00:00.000Z' },
  ];
  assert.deepEqual(filterLeads(leads, { q: 'marmara' }).map((l: { id: string }) => l.id), ['1']);
  assert.deepEqual(filterLeads(leads, { q: 'levent@' }).map((l: { id: string }) => l.id), ['2']);
  assert.deepEqual(filterLeads(leads, { urgentOnly: true }).map((l: { id: string }) => l.id), ['1']);
  assert.deepEqual(filterLeads(leads, { from: '2026-10-27', to: '2026-10-27' }).map((l: { id: string }) => l.id), ['1']);
});
