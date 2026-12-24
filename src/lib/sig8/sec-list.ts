// sig8: how old the stored SEC ticker list is (kv 'sec-tickers', the list one class per company reads). The owner's
// conditional yes (2026-12-24) adds a monthly collector refresh only if the list is not stored; it was stored
// (2026-12-05, 10,341 tickers, sig7-check 2026-12-24T21:32Z), so nothing new is fetched. The list is refreshed by
// company-fundamentals.server.ts when a page asks for a company's figures and the list is 30 days old or more; the
// one-class rule reads it at any age (a ticker listed after it is a company of its own). Pure.
export const SEC_LIST_REFRESH_DAYS = 30;
const DAY = 86_400_000;

export function secListAge(atMs: number | null, now: number): { ageDays: number | null; refreshableFrom: string | null; pastRefreshAge: boolean | null } {
  if (atMs == null || !Number.isFinite(atMs)) return { ageDays: null, refreshableFrom: null, pastRefreshAge: null };
  const age = (now - atMs) / DAY;
  return { ageDays: Math.round(age * 10) / 10, refreshableFrom: new Date(atMs + SEC_LIST_REFRESH_DAYS * DAY).toISOString(), pastRefreshAge: age >= SEC_LIST_REFRESH_DAYS };
}
