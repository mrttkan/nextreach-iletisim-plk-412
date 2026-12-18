import { deadlineMs, filterLeads, isAfterHours, sortLeads } from './admin-sort.js';

const tbody = document.querySelector('#leads tbody');
const summary = document.querySelector('#summary');
const CRM_LABELS = { pending: 'Bekliyor', sent: 'Gönderildi', failed: 'Hata' };
const when = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' });

function cell(text, className) {
  const td = document.createElement('td');
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function badge(text, kind) {
  const span = document.createElement('span');
  span.className = `badge ${kind}`;
  span.textContent = text;
  return span;
}

function crmCell(lead) {
  const inCrm = lead.crm_status === 'sent' && lead.crm_id;
  const st = inCrm ? 'sent' : lead.crm_status === 'sent' ? 'pending' : lead.crm_status;
  const td = cell(lead.consent ? CRM_LABELS[st] : 'Gönderilmez (rıza yok)', `crm-${st}`);
  if (!lead.consent || inCrm) return td;
  if (lead.crm_last_error) td.append(Object.assign(document.createElement('small'), { textContent: lead.crm_last_error }));
  const btn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Yeniden dene' });
  btn.addEventListener('click', () => post(`/api/leads/${encodeURIComponent(lead.id)}/retry`, btn));
  td.append(btn);
  return td;
}

async function post(path, btn) {
  btn.disabled = true;
  const res = await fetch(path, { method: 'POST' }).catch(() => null);
  const body = res ? await res.json().catch(() => ({})) : {};
  btn.disabled = false;
  if (!res?.ok) summary.textContent = `İşlem başarısız: ${body.error?.message ?? 'bağlantı yok'}`;
  else await load();
}

function render(leads) {
  const nowMs = Date.now();
  tbody.replaceChildren(
    ...leads.map((lead) => {
      const tr = document.createElement('tr');
      const flags = cell('');
      if (lead.urgent) flags.append(badge('Acil', 'urgent'));
      if (isAfterHours(lead.created_at)) flags.append(badge('Mesai dışı', 'afterhours'));
      if (deadlineMs(lead) < nowMs) flags.append(badge('Süresi geçti', 'late'));
      tr.append(
        cell(when.format(new Date(lead.created_at))),
        cell(lead.name),
        cell(lead.email),
        cell(lead.company ?? '–'),
        cell(lead.messages.at(-1) ?? '', 'message'),
        flags,
        cell(when.format(new Date(deadlineMs(lead)))),
        crmCell(lead),
      );
      return tr;
    }),
  );
  const waiting = leads.filter((l) => l.consent && !(l.crm_status === 'sent' && l.crm_id)).length;
  summary.textContent = `${leads.length} talep · ${waiting} talep Hasat'ta değil`;
}

let allLeads = [];
const qs = (s) => document.querySelector(s);
const applyFilters = () =>
  render(filterLeads(sortLeads(allLeads), { q: qs('#q')?.value ?? '', urgentOnly: Boolean(qs('#urgent-only')?.checked), from: qs('#from')?.value ?? '', to: qs('#to')?.value ?? '' }));

async function load() {
  try {
    const res = await fetch('/api/leads');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    allLeads = (await res.json()).leads;
    applyFilters();
  } catch (e) {
    summary.textContent = `Talepler yüklenemedi (${e.message}).`;
  }
}

for (const s of ['#q', '#urgent-only', '#from', '#to']) qs(s)?.addEventListener('input', applyFilters);
qs('#refresh').addEventListener('click', load);
const reconcile = qs('#reconcile');
reconcile.addEventListener('click', () => post('/api/crm/reconcile', reconcile));
void load();
