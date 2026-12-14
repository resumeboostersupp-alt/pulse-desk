// The shown-price accuracy audit (latency round 2026-12-07, owner: "make sure ... everything is being displayed
// accurately"). Pure: price-audit.server.ts reads, once a US session day, what the Live strip and the price tabs show
// for a sample of symbols (the same Yahoo reader the page polls, and the page's own label and change rules from
// live-hub.ts) and a second free source the site already reads, and this file compares them with a tolerance per kind.
// The daily health check (health-daily.ts) lists each comparison; a miss is amber, never red (two sources can differ
// for a minute without either being wrong).
//
// What is compared, and the tolerance:
//   - coins: Yahoo's price vs Coinbase's last trade, within 0.5% (two venues, seconds apart);
//   - US funds and stocks: Yahoo's price vs Pyth Pro's (the site's plan) or Alpaca's IEX price, within 0.25%;
//   - EUR/USD: Yahoo's price vs Pyth Pro's within 0.1%; and Yahoo's minute bar at the ECB's 14:15 CET fix vs the ECB
//     reference rate, within 0.15%;
//   - the 10-year yield: Yahoo's ^TNX previous close vs the Treasury's par curve for the same day, within 0.06 points
//     (Cboe's index and the Treasury's curve are taken at different times of the afternoon);
//   - labels: a futures price or a Cboe index from Yahoo is exchange-delayed (10 and 15 minutes); a quote of one that
//     carries a time under five minutes old, or that the page's rule would call Live, is a mislabel; and the day's change
//     is checked to be measured from the previous close the page shows.
import { priceStatus, type LiveKind, type Window } from "./live-hub.ts";
import { signedFixed } from "./signed-text.ts";

export type AuditKind = "coin" | "equity" | "fx" | "future" | "index" | "yield";

export const AUDIT_TOLERANCE: Record<string, number> = {
  coin: 0.005,
  equity: 0.0025,
  fx: 0.001,
  "fx-fix": 0.0015,
  /** Percentage points, not a share. */
  yield: 0.06,
};
/** Yahoo's futures are delayed 10 minutes by the exchange, Cboe's indexes 15: a fresher time than this is suspect. */
export const DELAYED_MIN_LAG_MS = 5 * 60_000;
/** Yahoo symbols the exchange delays: every future (=F) and the Cboe indexes the site shows. */
export const EXCHANGE_DELAYED = (id: string) => /=F$/.test(id) || ["^VIX", "^TNX", "^IRX", "^FVX", "^TYX"].includes(id);

/** What the page shows for one symbol, as the page's own rules make it from the polled quote. */
export type Shown = { id: string; kind: AuditKind; price: number; prevClose: number | null; asOf: number | null; windows?: Window[] };
export type AuditRow = {
  id: string;
  what: string;
  ok: boolean;
  /** "price", "fix", "close", "label" or "change". */
  check: string;
  text: string;
};

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const liveKindOf = (k: AuditKind): LiveKind => (k === "coin" ? "coin" : k === "future" ? "future" : k === "fx" ? "fx" : "fund");

/** A price against a second source: the gap as a share of the second price, inside the kind's tolerance. */
export function comparePrice(shown: Shown, second: { source: string; price: number | null; at?: number | null }, tolerance = AUDIT_TOLERANCE[shown.kind] ?? 0.005): AuditRow {
  if (second.price == null || !(second.price > 0)) return { id: shown.id, what: `${shown.id} vs ${second.source}`, ok: true, check: "price", text: `${shown.id}: ${second.source} gave no price, so it was not compared.` };
  const gap = shown.price / second.price - 1;
  const ok = Math.abs(gap) <= tolerance;
  return { id: shown.id, what: `${shown.id} vs ${second.source}`, ok, check: "price", text: `${shown.id}: shown ${shown.price} vs ${second.source} ${second.price}, ${gap >= 0 ? "+" : ""}${pct(gap)} (limit ${pct(tolerance)}).` };
}

/** The label and change the page would show for a quote, at `now`. */
export function shownLabel(shown: Shown, now: number): { status: ReturnType<typeof priceStatus>; change: number | null } {
  const state = { price: shown.price, asOf: shown.asOf, base: shown.prevClose, session: null, source: "poll" as const, receivedAt: now };
  const status = priceStatus(state, liveKindOf(shown.kind), now, shown.windows?.length ? { list: shown.windows, fetchedAt: now } : null);
  const change = shown.prevClose && shown.prevClose > 0 ? shown.price / shown.prevClose - 1 : null;
  return { status, change };
}

/** An exchange-delayed symbol must never be labelled Live and must carry a time at least a few minutes old. */
export function checkDelayLabel(shown: Shown, now: number): AuditRow | null {
  if (!EXCHANGE_DELAYED(shown.id)) return null;
  const { status } = shownLabel(shown, now);
  const lag = shown.asOf == null ? null : now - shown.asOf;
  const fresh = lag != null && lag < DELAYED_MIN_LAG_MS;
  const ok = status !== "live" && !fresh;
  const lagText = lag == null ? "no time" : `${Math.round(lag / 60_000)} min old`;
  return { id: shown.id, what: `${shown.id} delay label`, ok, check: "label", text: ok ? `${shown.id}: exchange-delayed, shown ${status === "delayed" ? "Delayed" : status === "closed" ? "Closed" : "No price yet"} (${lagText}).` : `${shown.id}: exchange-delayed but ${status === "live" ? "labelled Live" : "carries a time under five minutes old"} (${lagText}).` };
}

/** The day's change must be measured from a previous close that is a real price within 25% of the price shown. */
export function checkChangeBase(shown: Shown): AuditRow {
  if (shown.prevClose == null) return { id: shown.id, what: `${shown.id} change base`, ok: shown.kind === "coin", check: "change", text: `${shown.id}: no previous close, so no day change is shown.` };
  const change = shown.price / shown.prevClose - 1;
  const ok = Number.isFinite(change) && Math.abs(change) < 0.25;
  return { id: shown.id, what: `${shown.id} change base`, ok, check: "change", text: `${shown.id}: day change ${change >= 0 ? "+" : ""}${pct(change)} from the previous close ${shown.prevClose}${ok ? "" : ": too large to be a day's move, the base is suspect"}.` };
}

/** Yahoo's EUR/USD minute bar at the ECB fix vs the ECB reference rate of the same day. */
export function compareFix(bar: { price: number | null; at: number | null }, ecb: { rate: number | null; day: string | null }, tolerance = AUDIT_TOLERANCE["fx-fix"]): AuditRow {
  if (bar.price == null || ecb.rate == null || !ecb.day) return { id: "EURUSD=X", what: "EUR/USD at the ECB fix", ok: true, check: "fix", text: "EUR/USD: the ECB's reference rate or Yahoo's bar at the fix was not available, so it was not compared." };
  const gap = bar.price / ecb.rate - 1;
  const ok = Math.abs(gap) <= tolerance;
  return { id: "EURUSD=X", what: "EUR/USD at the ECB fix", ok, check: "fix", text: `EUR/USD at the ECB fix (${ecb.day} 14:15 CET): Yahoo ${bar.price} vs ECB ${ecb.rate}, ${gap >= 0 ? "+" : ""}${pct(gap)} (limit ${pct(tolerance)}).` };
}

/** ^TNX's previous close vs the Treasury's 10-year of the same day, in percentage points. */
export function compareYield(tnxPrev: { value: number | null; day: string | null }, treasury: { y10: number | null; day: string | null }, tolerance = AUDIT_TOLERANCE.yield): AuditRow {
  if (tnxPrev.value == null || treasury.y10 == null || !treasury.day || tnxPrev.day !== treasury.day) {
    return { id: "^TNX", what: "10-year yield at the close", ok: true, check: "close", text: `10-year: the Treasury's curve (${treasury.day ?? "none stored"}) and Yahoo's previous close (${tnxPrev.day ?? "–"}) are not for the same day, so they were not compared.` };
  }
  const gap = tnxPrev.value - treasury.y10;
  const ok = Math.abs(gap) <= tolerance + 1e-9;
  return { id: "^TNX", what: "10-year yield at the close", ok, check: "close", text: `10-year on ${treasury.day}: Yahoo (Cboe ^TNX) ${tnxPrev.value.toFixed(3)}% vs Treasury ${treasury.y10.toFixed(2)}%, ${signedFixed(gap, 3)} points (limit ${tolerance}).` };
}

/** The price at or just before a time from a minute series; null when the series has no bar within 3 minutes before. */
export function barAt(times: readonly number[], closes: ReadonlyArray<number | null>, at: number): { price: number | null; at: number | null } {
  let best: { price: number | null; at: number | null } = { price: null, at: null };
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    const c = closes[i];
    if (t > at || c == null || !Number.isFinite(c)) continue;
    if (at - t <= 3 * 60_000 && (best.at == null || t > best.at)) best = { price: c, at: t };
  }
  return best;
}

export type PriceAudit = { at: string; rows: AuditRow[]; notes: string[] };

/** The daily check's items: one per comparison; a miss is amber. */
export function judgeAudit(audit: PriceAudit | null, nowMs: number): Array<{ id: string; level: "green" | "amber"; text: string }> {
  if (!audit) return [{ id: "audit", level: "amber", text: "No shown-price audit is stored yet (it runs once a US session day, 15:00-20:00 UTC)." }];
  const ageH = (nowMs - Date.parse(audit.at)) / 3600_000;
  const out: Array<{ id: string; level: "green" | "amber"; text: string }> = [];
  out.push({ id: "audit-age", level: ageH > 96 ? "amber" : "green", text: `Shown-price audit from ${audit.at.slice(0, 16).replace("T", " ")} UTC: ${audit.rows.filter((r) => r.ok).length} of ${audit.rows.length} checks inside their limits.${audit.notes.length ? ` ${audit.notes.join(" ")}` : ""}` });
  for (const r of audit.rows) out.push({ id: `audit-${r.check}-${r.id}`, level: r.ok ? "green" : "amber", text: r.text });
  return out;
}
