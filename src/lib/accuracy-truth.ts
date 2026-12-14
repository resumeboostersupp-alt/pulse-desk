// Independent truth for the accuracy check (dataaudit4, owner 2026-12-14: "I want 0 incorrect data on any tab").
// Pure: tested in dataaudit4.test.ts. The deployed server gathers the inputs (accuracy-truth.server.ts) and answers
// GET /api/jobs?accuracy=truth; the GitHub check (scripts/accuracy.mjs) asks for it once a run and counts its findings
// with the pages' own. No outside host is asked for this: every second source here is one the site already stores.
//
//  1. US stocks and funds on the board against Marketstack's stored end-of-day closes (marketstack_eod): the prior
//     close the day change is measured from (price / (1 + change)) against the stored close of the session before the
//     print's own; and, once that session has closed, the price itself against the stored close of its session.
//     Tolerance: the larger of 0.1% and one cent (fail past 3x that: a wrong base or a wrong day).
//     dataaudit5 D1: on an ex-day the exchange's reference close is the stored close less the cash dividend and divided
//     by the split factor (the board, from Yahoo, follows that: ADP 316.38 - 1.90 = 314.48 on 12-11, CYPH 1.18 x 10 after
//     a 1-for-10). The check compares like with like: the stored close is adjusted by the events stored for the print's
//     session (marketstack_eod's own dividend/split_factor, marketstack_dividends/splits, dividend_profiles).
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
export type DayEvents = { dividend: number; split: number };

/** The exchange's reference close for a session: the previous close, divided by that session's split factor and less its cash dividend. */
export function adjustedPrior(prevClose: number, ev: DayEvents | null | undefined): number {
  if (!ev) return prevClose;
  const s = fin(ev.split) && ev.split > 0 ? ev.split : 1;
  const d = fin(ev.dividend) && ev.dividend > 0 ? ev.dividend : 0;
  return prevClose / s - d;
}

export function eodTruth(quotes: readonly TruthQuote[], eod: ReadonlyMap<string, ReadonlyMap<string, number>>, nowMs: number, tally: Record<string, number> = {}, events: ReadonlyMap<string, ReadonlyMap<string, DayEvents>> = new Map(), usualDividend: ReadonlyMap<string, number> = new Map()): TruthFinding[] {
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
      const ev = events.get(sym)?.get(d) ?? null;
      const ref = adjustedPrior(storedPrev, ev);
      const evText = ev && (ev.dividend > 0 || (ev.split > 0 && ev.split !== 1)) ? ` (${ev.dividend > 0 ? `dividend ${+ev.dividend.toFixed(6)}` : ""}${ev.dividend > 0 && ev.split !== 1 ? ", " : ""}${ev.split > 0 && ev.split !== 1 ? `split factor ${ev.split}` : ""} on ${d}: the exchange's reference close is ${ref.toFixed(4)})` : "";
      const gap = Math.abs(prior - ref);
      const tol = closeTolerance(ref);
      if (gap > tol) {
        // Before the session's own row is stored (it is read six hours after the close), its events may not be known
        // yet: a drop of under 3% from the stored close (a dividend's size) is a warning to look at, not a wrong figure.
        // With no event stored for the day, a gap equal (to the tolerance) to the stock's own usual dividend is an
        // ex-day the stores have not caught: a warning to look at, not a wrong figure.
        const usual = usualDividend.get(sym);
        const likeDividend = !ev && fin(usual) && usual > 0 && Math.abs(storedPrev - usual - prior) <= tol;
        const unknown = likeDividend || (!ev && !days.has(d) && prior < storedPrev && prior > 0.97 * storedPrev);
        out.push({
          rule: "eod-prior",
          severity: unknown ? "warn" : gap > 3 * tol ? "fail" : "warn",
          text: `${q.id} day change ${(q.change * 100).toFixed(2)}% is measured from ${prior.toFixed(4)}; Marketstack's stored close for ${prev} is ${storedPrev.toFixed(4)}${evText} (${((prior / ref - 1) * 100).toFixed(2)}% apart)${likeDividend ? `; the gap is its usual dividend ${usual}: an ex-dividend day on ${d} no store holds yet` : unknown ? `; ${d}'s row and events are not stored yet (an ex-dividend day would explain it)` : ""}`,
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

/**
 * The session whose daily price audit should be stored by this moment: the audit runs once a session day between 15:00
 * and 20:00 UTC, so a session's audit is due once 20:00 UTC that day has passed (plus an hour for a slow pass).
 */
export function auditDueDay(nowMs: number): string {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const dueAt = Date.parse(`${today}T21:00:00Z`);
  let d = nowMs >= dueAt ? today : previousSession(today);
  if (!isSession(d)) d = previousSession(d);
  return d;
}

type AuditRowLike = { id?: unknown; what?: unknown; ok?: unknown; check?: unknown; text?: unknown };

/** The collector's daily price audit: every row not ok, while the audit is fresh. */
export function auditTruth(audit: { at?: unknown; rows?: unknown } | null, nowMs: number, tally: Record<string, number> = {}): { findings: TruthFinding[]; note: string } {
  if (!audit || typeof audit.at !== "string" || !Array.isArray(audit.rows)) return { findings: [{ rule: "price-audit", severity: "warn", text: "the daily price audit is not stored: nothing was compared with Coinbase, Pyth, the ECB or the Treasury" }], note: "the daily price audit is not stored" };
  const age = (nowMs - Date.parse(audit.at)) / 3_600_000;
  // dataaudit5 D2: judged in US sessions, not hours (63 hours old on a Monday morning is Friday's, the newest due).
  const due = auditDueDay(nowMs);
  if (!(age >= 0) || nyDate(Date.parse(audit.at)) < due) return { findings: [{ rule: "price-audit", severity: "warn", text: `the daily price audit is ${Number.isFinite(age) ? Math.round(age) : "?"} hours old (it runs once a US session day)` }], note: "stale" };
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

/**
 * dataaudit5 D5: checks that could pass on nothing. The comparison is a finding (a warning) when the board was not
 * read, when fewer than a fifth of its stocks found a stored close to be compared with (818 of 1,935 on 12-14), or
 * when a fresh price audit held no rows. `auditFresh`: the price audit was fresh (a stale one already says so).
 */
export function vacuousTruth(byRule: Readonly<Record<string, number>>, boardStocks: number, auditFresh: boolean): TruthFinding[] {
  const out: TruthFinding[] = [];
  const compared = byRule["eod-prior"] ?? 0;
  if (!(boardStocks > 0)) out.push({ rule: "coverage", severity: "warn", text: "the board was not read: no stock's day change was compared with a second source" });
  else if (compared < boardStocks / 5) out.push({ rule: "coverage", severity: "warn", text: `only ${compared} of ${boardStocks} board stocks had a stored Marketstack close to compare with: the second-source check is thin` });
  if (auditFresh && !(byRule["price-audit"] > 0)) out.push({ rule: "coverage", severity: "warn", text: "the daily price audit is fresh but held no rows: nothing was compared with Coinbase, Pyth, the ECB or the Treasury" });
  return out;
}
