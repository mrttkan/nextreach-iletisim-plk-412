const OPEN_HOUR = 9;
const CLOSE_HOUR = 18;
const MINUTE_MS = 60_000;
// Mesai İstanbul saatiyle (UTC+3, yaz saati yok); sunucu UTC. Hesap İstanbul duvar saatinde yapılır.
const ISTANBUL_OFFSET_MS = 3 * 60 * MINUTE_MS;

export const URGENT_RESPONSE_MINUTES = 2 * 60;
export const NORMAL_RESPONSE_MINUTES = 2 * (CLOSE_HOUR - OPEN_HOUR) * 60;

function isWeekend(date: Date): boolean {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

function startOfNextDay(date: Date): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + 1);
  next.setUTCHours(OPEN_HOUR, 0, 0, 0);
  return next;
}

function moveIntoBusinessHours(date: Date): Date {
  let cursor = new Date(date);
  if (cursor.getUTCHours() >= CLOSE_HOUR) cursor = startOfNextDay(cursor);
  else if (cursor.getUTCHours() < OPEN_HOUR) cursor.setUTCHours(OPEN_HOUR, 0, 0, 0);
  while (isWeekend(cursor)) cursor = startOfNextDay(cursor);
  return cursor;
}

export function addBusinessMinutes(start: Date, minutes: number): Date {
  let cursor = new Date(start.getTime() + ISTANBUL_OFFSET_MS);
  let remaining = minutes;
  while (remaining > 0) {
    cursor = moveIntoBusinessHours(cursor);
    const close = new Date(cursor);
    close.setUTCHours(CLOSE_HOUR, 0, 0, 0);
    const used = Math.min(remaining, (close.getTime() - cursor.getTime()) / MINUTE_MS);
    cursor = new Date(cursor.getTime() + used * MINUTE_MS);
    remaining -= used;
  }
  return new Date(cursor.getTime() - ISTANBUL_OFFSET_MS);
}

export function responseDeadline(createdAt: Date, urgent: boolean): Date {
  return addBusinessMinutes(createdAt, urgent ? URGENT_RESPONSE_MINUTES : NORMAL_RESPONSE_MINUTES);
}
