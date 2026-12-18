// Yönetici listesinin sırası: yanıt süresi en yakın talep en üstte.
// Süre İstanbul mesaisine göre hesaplanır (UTC+3, yaz saati yok; hafta içi 09:00–18:00).
const HOUR_MS = 60 * 60 * 1000;
const ISTANBUL_OFFSET_MS = 3 * HOUR_MS;
const OPEN_MS = 9 * HOUR_MS;
const CLOSE_MS = 18 * HOUR_MS;

// Sunucudaki eski respond_by değerleri UTC mesaisiyle yazıldı; ekran süreyi buradan (İstanbul) alır.
export function deadlineMs(lead) {
  let t = Date.parse(lead.created_at) + ISTANBUL_OFFSET_MS;
  let remaining = (lead.urgent ? 2 : 18) * HOUR_MS;
  while (remaining > 0) {
    const day = new Date(t);
    const dayStart = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate());
    const weekend = day.getUTCDay() === 0 || day.getUTCDay() === 6;
    if (weekend || t >= dayStart + CLOSE_MS) {
      t = dayStart + 24 * HOUR_MS + OPEN_MS;
      continue;
    }
    if (t < dayStart + OPEN_MS) t = dayStart + OPEN_MS;
    const used = Math.min(remaining, dayStart + CLOSE_MS - t);
    t += used;
    remaining -= used;
  }
  return t - ISTANBUL_OFFSET_MS;
}

export function isAfterHours(createdAt) {
  const ist = new Date(Date.parse(createdAt) + ISTANBUL_OFFSET_MS);
  const d = ist.getUTCDay();
  const h = ist.getUTCHours();
  return d === 0 || d === 6 || h < 9 || h >= 18;
}

export function sortLeads(leads) {
  return leads
    .map((lead) => ({ lead, top: lead.urgent || isAfterHours(lead.created_at) ? 0 : 1, due: deadlineMs(lead) }))
    .sort((a, b) => a.top - b.top || a.due - b.due || a.lead.created_at.localeCompare(b.lead.created_at))
    .map((entry) => entry.lead);
}

export function filterLeads(leads, { q = '', urgentOnly = false, from = '', to = '' } = {}) {
  const needle = q.trim().toLocaleLowerCase('tr');
  return leads.filter((lead) => {
    if (urgentOnly && !lead.urgent) return false;
    if (needle && !`${lead.company ?? ''} ${lead.email ?? ''}`.toLocaleLowerCase('tr').includes(needle)) return false;
    if (from || to) {
      const day = new Date(Date.parse(lead.created_at) + ISTANBUL_OFFSET_MS).toISOString().slice(0, 10);
      if (from && day < from) return false;
      if (to && day > to) return false;
    }
    return true;
  });
}
