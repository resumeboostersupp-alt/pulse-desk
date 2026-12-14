// Independent truth for the accuracy check (dataaudit4, owner 2026-12-14: "I want 0 incorrect data on any tab").
// Pure: tested in dataaudit4.test.ts. The deployed server gathers the inputs (accuracy-truth.server.ts) and answers
// GET /api/jobs?accuracy=truth; the GitHub check (scripts/accuracy.mjs) asks for it once a run and counts its findings
// with the pages' own. No outside host is asked for this: every second source here is one the site already stores.
//
//  1. US stocks and funds on the board against Marketstack's stored end-of-day closes (marketstack_eod): the prior
//     close the day change is measured from (price / (1 + change)) against the stored close of the session before the
//     print's own; and, once that session has closed, the price itself against the stored close of its session.
//     Tolerance: the larger of 0.1% and one cent (fail past 3x that: a wrong base or a wrong day).
//  2. The daily price audit the collector already keeps (kv "price-audit": Yahoo against Coinbase, Pyth, the ECB fix
//     and the Treasury curve): every row it judged not ok is a finding, while that audit is under 30 hours old.
//  3. Marketstack's own field comparison (kv "marketstack-accuracy"): a field that did not pass is a finding (it gates
//     that field's display, so it is a warning, not a wrong figure on screen).

import { previousSession, isSession, lastClosedSession } from "./nyse-calendar.ts";

export type TruthFinding = { rule: string; severity: "fail" | "warn"; text: string };
export type TruthQuote = { id: string; symbol: string; kind: string; price: number; change: number; asOf?: number | null };
export type TruthResult = { at: string; checked: number; byRule: Record<string, number>; findings: TruthFinding[]; notes: string[] };

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const DAY_MS = 86_400_000;

/** New York calendar day of a moment. */
function nyDate(ms: number): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  return p; // en-CA writes YYYY-MM-DD
}

/** Marketstack's name for a Yahoo US symbol: BRK-B -> BRK.B. Null for anything not a plain US listing. */
export function eodSymbolOf(q: Pick<TruthQuote, "symbol" | "kind" | "id">): string | null {
  if (q.kind !== "equity") return null;
  const s = q.symbol || q.id;
  if (!/^[A-Z]{1,5}(-[A-Z])?$/.test(s)) return null; // indexes (^), other exchanges (.L, .TO), futures, coins: no
  return s.replace("-", ".");
}

/** The tolerance for one close: the larger of 0.1% and a cent. */
export const closeTolerance = (close: number): number => Math.max(0.001 * close, 0.01);

/**
 * Board quotes against stored end-of-day closes. `eod` maps Marketstack symbol -> day -> close.
 */
export function eodTruth(quotes: readonly TruthQuote[], eod: ReadonlyMap<string, ReadonlyMap<string, number>>, nowMs: number, tally: Record<string, number> = {}): TruthFinding[] {
  const out: TruthFinding[] = [];
  const count = (r: string) => (tally[r] = (tally[r] ?? 0) + 1);
  const closed = lastClosedSession(nowMs);
  for (const q of quotes) {
    const sym = eodSymbolOf(q);
    if (!sym || !fin(q.price) || !(q.price > 0) || !fin(q.change) || q.change <= -1 || !fin(q.asOf)) continue;
    const days = eod.get(sym);
    if (!days) continue;
    // The print's own session: its New York date, or the last session before it (a weekend read of Friday's close).
    let d = nyDate(q.asOf);
    if (!isSession(d)) d = previousSession(d);
    const prev = previousSession(d);
    const prior = q.price / (1 + q.change);
    const storedPrev = days.get(prev);
    if (fin(storedPrev) && storedPrev > 0) {
      count("eod-prior");
      const gap = Math.abs(prior - storedPrev);
      const tol = closeTolerance(storedPrev);
      if (gap > tol) {
        out.push({
          rule: "eod-prior",
          severity: gap > 3 * tol ? "fail" : "warn",
          text: `${q.id} day change ${(q.change * 100).toFixed(2)}% is measured from ${prior.toFixed(4)}; Marketstack's stored close for ${prev} is ${storedPrev.toFixed(4)} (${((prior / storedPrev - 1) * 100).toFixed(2)}% apart)`,
        });
      }
    }
    const storedClose = days.get(d);
    // The price against its own session's close, only once that session has closed and the print is from after it.
    if (d <= closed && fin(storedClose) && storedClose > 0 && nowMs - q.asOf < 4 * DAY_MS) {
      count("eod-close");
      const gap = Math.abs(q.price - storedClose);
      const tol = closeTolerance(storedClose);
      if (gap > tol) out.push({ rule: "eod-close", severity: gap > 3 * tol ? "fail" : "warn", text: `${q.id} shows ${q.price} for the ${d} session; Marketstack's stored close is ${storedClose.toFixed(4)} (${((q.price / storedClose - 1) * 100).toFixed(2)}% apart)` });
    }
  }
  return out;
}

type AuditRowLike = { id?: unknown; what?: unknown; ok?: unknown; check?: unknown; text?: unknown };

/** The collector's daily price audit: every row not ok, while the audit is fresh. */
export function auditTruth(audit: { at?: unknown; rows?: unknown } | null, nowMs: number, tally: Record<string, number> = {}): { findings: TruthFinding[]; note: string } {
  if (!audit || typeof audit.at !== "string" || !Array.isArray(audit.rows)) return { findings: [], note: "the daily price audit is not stored" };
  const age = (nowMs - Date.parse(audit.at)) / 3_600_000;
  if (!(age >= 0) || age > 30) return { findings: [{ rule: "price-audit", severity: "warn", text: `the daily price audit is ${Number.isFinite(age) ? Math.round(age) : "?"} hours old (it runs once a US session day)` }], note: "stale" };
  const out: TruthFinding[] = [];
  for (const r of audit.rows as AuditRowLike[]) {
    tally["price-audit"] = (tally["price-audit"] ?? 0) + 1;
    if (r && r.ok === false) out.push({ rule: "price-audit", severity: r.check === "label" ? "warn" : "fail", text: `${String(r.id ?? "?")} ${String(r.what ?? r.check ?? "")}: ${String(r.text ?? "").slice(0, 200)}` });
  }
  return { findings: out, note: `price audit of ${audit.at}: ${(audit.rows as unknown[]).length} rows` };
}

/** Marketstack's own comparison per field: a field that has not passed is a warning (its display is gated off). */
export function marketstackTruth(acc: { at?: unknown; fields?: Record<string, { pass?: unknown; n?: unknown; rate?: unknown }> } | null, tally: Record<string, number> = {}): TruthFinding[] {
  if (!acc || !acc.fields) return [];
  const out: TruthFinding[] = [];
  for (const [f, r] of Object.entries(acc.fields)) {
    tally["marketstack-field"] = (tally["marketstack-field"] ?? 0) + 1;
    if (r && r.pass === false) out.push({ rule: "marketstack-field", severity: "warn", text: `Marketstack's ${f} did not pass its comparison with Yahoo (${String(r.n ?? "?")} compared): its figures stay off the pages` });
  }
  return out;
}
