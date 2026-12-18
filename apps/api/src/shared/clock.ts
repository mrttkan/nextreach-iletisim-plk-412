// Uygulamadaki tek saat kaynağı. NEXTREACH_NOW (ISO zaman) verilirse saat o ana sabitlenir.
export function now(): Date {
  const fixed = process.env.NEXTREACH_NOW;
  if (fixed) {
    const parsed = new Date(fixed);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

// Retry-After için; NEXTREACH_NOW sabit saatinde de akar.
export function monotonicMs(): number {
  return performance.now();
}
