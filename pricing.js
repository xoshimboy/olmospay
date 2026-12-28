export const PRICE_MARKUP_PERCENT = 20;

export function markPrice(cost) {
  const raw = Math.round(((Number(cost) * (100 + PRICE_MARKUP_PERCENT)) / 100) * 100) / 100;
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  if (raw < 1000) return Math.ceil(raw / 10) * 10;
  return Math.ceil(raw / 100) * 100;
}
