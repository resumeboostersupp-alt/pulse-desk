/**
 * catboll: what each upcoming catalyst row adds (owner 2026-12-14: "upgrade the catalyst ... fields"; "You need To
 * clearly indicate if something is a buy or not"). Pure: no network, no database, no clock (catalysts5/calendar.server.ts
 * hands in the stores).
 *
 *   options move  the move the options market prices to the first expiry on or after the session after the event:
 *                 at-the-money straddle / price, from the stored chains only (the stock page's hourly Alpaca copy, kv
 *                 "implied-move:<SYM>", else the options collector's monthly summary, kv "options-chains"), at most 3
 *                 days old. It covers every day to the expiry, not the event alone, so it is an upper bound on the
 *                 event's own priced move. Size, not direction.
 *   run-up        the close change since the session 10 sessions before the event (or "starts <day>" when that session
 *                 is still ahead).
 *   verdict       BUY / NOT A BUY through signals1's verdictOf, from rules with a record only. No catalyst rule on this
 *                 site has a passing record for direction (the catalyst size score passed for SIZE; the run-up reading
 *                 is registered in 2026-12-14-catalysts5-setup-lift-history, not yet run, and also a size test), so every
 *                 row reads NOT A BUY with the reason.
 *   sectors       which sectors a market-wide release mostly touches (a plain mapping, descriptive).
 *   earnings check the stored earnings dates (the forward record's last row before each event) against the results
 *                 filing actually seen (8-K item 2.02), for Data status.
 */
import { addDays, nextSession, previousSession } from "../nyse-calendar.ts";
import { cardReading, verdictOf, type RuleRecord, type RuleReading, type VerdictCode } from "../signals/asset-signal.ts";

export const RUNUP_SESSIONS = 10;
export const OPTIONS_MAX_AGE_MS = 3 * 86400_000;
export const SETUP_LIFT_ID = "2026-12-14-catalysts5-setup-lift-history";
export const CALENDAR_FORWARD_ID = "2026-12-14-catalysts5-calendar-forward";
export const SIZE_ID = "2026-12-07-catalyst-size-history";

export type OptionsMove = { move: number; expiry: string; source: "alpaca" | "cboe" | "stored summary"; readAt: string };
export type ExpiryMove = { expiry: string; move: number | null };

/** The first expiry on or after the session after the event with a priced straddle. */
export function moveForEvent(rows: readonly ExpiryMove[], eventDate: string): ExpiryMove | null {
  const after = nextSession(eventDate);
  return [...rows].filter((r) => r.expiry >= after && r.move != null && r.move > 0).sort((a, b) => a.expiry.localeCompare(b.expiry))[0] ?? null;
}

/** The session `n` sessions before `day`. */
export function sessionsBefore(day: string, n: number): string {
  let d = day;
  for (let k = 0; k < n; k++) d = previousSession(d);
  return d;
}

export type RunUp = { from: string; change: number | null; started: boolean };

/** Close change from the session RUNUP_SESSIONS before the event to the last stored close (`last`). */
export function runUp(eventDate: string, last: { day: string; close: number } | null, startClose: number | null): RunUp {
  const from = sessionsBefore(eventDate, RUNUP_SESSIONS);
  if (!last || last.day < from) return { from, change: null, started: false };
  return { from, change: startClose && startClose > 0 && last.close > 0 ? last.close / startClose - 1 : null, started: true };
}

/** Days until in calendar days. */
export const daysUntil = (today: string, date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400_000);

const KIND_REASON: Record<string, string> = {
  earnings: "no tested buy rule for earnings (the size score passed for size, not direction)",
  trial: "no tested buy rule for trial completions",
  lockup: "no tested buy rule for lock-up ends",
  ipo: "no tested buy rule for IPOs",
  split: "no tested buy rule for splits",
  "ex-dividend": "no tested buy rule for ex-dividend days",
  "dividend-pay": "no tested buy rule for dividend days",
  "fda-adcomm": "no tested buy rule for FDA committee dates",
};

/** The record of the run-up reading (catalysts5's set-up lift entry) as the ledger states it: not yet run until its file exists. */
export const runUpRecord = (verdict: string | null): RuleRecord => ({ registerId: SETUP_LIFT_ID, tested: verdict != null && verdict !== "not yet run" && verdict !== "running", verdict: verdict ?? "not tested yet", hit: null, baseHit: null, cases: null, effect: null, horizon: "the two sessions around the event", judged: null });

/**
 * BUY / NOT A BUY for one event row through signals1's verdictOf. `runUpOn`: the run-up reading is on (a rise of 10% or
 * more over the 5 sessions before, the set-up lift entry's definition). The set-up lift entry is a SIZE test (a 25%+
 * move either way), so even a pass would not make a buy rule: the verdict stays NOT A BUY and says so.
 */
export function eventVerdict(kind: string, runUpOn: boolean, runUp: RuleRecord): { v: VerdictCode; why: string } {
  const why = runUpOn
    ? `run-up before the event: ${runUp.tested ? `tested (${runUp.verdict}) for move size, not direction` : "not tested yet, and its test is for move size, not direction"}`
    : KIND_REASON[kind] ?? "no tested buy rule for this kind of event";
  const none: RuleReading = { reading: "none", why, score: 0 };
  const v = verdictOf(cardReading(none, [], runUp), none, null);
  return { v: v.code, why };
}

/** Sectors a market-wide date mostly touches (descriptive mapping; "all" for releases that move the whole market). */
export const RELEASE_SECTORS: Readonly<Record<string, readonly string[]>> = {
  fomc: ["all", "Finance", "Real Estate", "Utilities"],
  cpi: ["all", "Consumer Staples", "Consumer Discretionary"],
  ppi: ["Industrials", "Basic Materials", "Consumer Staples"],
  jobs: ["all", "Consumer Discretionary", "Industrials"],
  claims: ["Consumer Discretionary"],
  gdp: ["all"],
  pce: ["all", "Consumer Discretionary"],
  census: ["Consumer Discretionary", "Real Estate", "Industrials"],
  auction: ["Finance", "Real Estate", "Utilities"],
  "eia-petroleum": ["Energy"],
  "eia-gas": ["Energy", "Utilities"],
  wasde: ["Basic Materials", "Consumer Staples"],
  "fda-adcomm": ["Health Care"],
};

// ------------------------------------------------------------------ earnings date check

export type DatedEvent = { symbol: string; date: string };
export type EarningsCheck = { checked: number; onDate: number; moved: number; unseen: number; medianOff: number | null; from: string | null; to: string | null; examples: Array<{ symbol: string; stored: string; filed: string | null }> };

/**
 * Each stored earnings date against the results filings (8-K item 2.02) seen for that stock: ON DATE when one is filed
 * the session before, on, or the session after the stored date (a release before the open is often filed the evening
 * before; after the close, the same day or the next morning); MOVED when the nearest one within 45 days is further off;
 * UNSEEN when none is within 45 days (a foreign filer's 6-K, or the filing list not stored).
 */
export function earningsCheck(events: readonly DatedEvent[], filings: ReadonlyMap<string, readonly string[]>): EarningsCheck {
  let onDate = 0, moved = 0, unseen = 0;
  const offs: number[] = [];
  const examples: EarningsCheck["examples"] = [];
  const seen = new Set<string>();
  let from: string | null = null, to: string | null = null;
  for (const e of events) {
    const k = `${e.symbol}|${e.date}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (!from || e.date < from) from = e.date;
    if (!to || e.date > to) to = e.date;
    const ok = new Set([previousSession(e.date), e.date, nextSession(e.date)]);
    const lo = addDays(e.date, -45), hi = addDays(e.date, 45);
    const near = (filings.get(e.symbol) ?? []).filter((f) => f >= lo && f <= hi);
    if (near.some((f) => ok.has(f))) { onDate++; continue; }
    if (!near.length) { unseen++; continue; }
    const best = near.reduce((a, f) => (Math.abs(daysUntil(e.date, f)) < Math.abs(daysUntil(e.date, a)) ? f : a));
    moved++;
    offs.push(Math.abs(daysUntil(e.date, best)));
    if (examples.length < 10) examples.push({ symbol: e.symbol, stored: e.date, filed: best });
  }
  offs.sort((a, b) => a - b);
  const medianOff = offs.length ? (offs.length % 2 ? offs[(offs.length - 1) / 2] : (offs[offs.length / 2 - 1] + offs[offs.length / 2]) / 2) : null;
  return { checked: onDate + moved + unseen, onDate, moved, unseen, medianOff, from, to, examples };
}
