// src5 (free sources round 5 of 10, 2026-12-25; register 2026-12-25-src5-props-gate-settlement-value): Kalshi's own
// settlement fields for the props gate's units that settled neither yes nor no. Pure parts only; the reads are in
// src5.server.ts. Same host as every other Kalshi read (api.elections.kalshi.com, the exchange pacer's queue), two
// routes Kalshi's docs name (docs.kalshi.com, Get Markets: "Filter by specific market tickers. Comma-separated list of
// market tickers to retrieve."; "Markets that settled before the historical cutoff are only available via
// GET /historical/markets"):
//   GET /markets?tickers=a,b,...              live markets (when tickers is the only filter, every match in one answer)
//   GET /historical/markets?tickers=a,b,...   archived markets (same Market fields)
// Fields kept (Market schema): result ('yes' | 'no' | 'scalar' | ''), settlement_value_dollars ("The settlement value
// of the YES/LONG side of the contract in dollars. Only filled after determination"), settlement_ts, expiration_value
// ("The value that was considered for the settlement"), status.
// Why: sig12 found 36 LEARN units stored with result "scalar" (18 priced). The scoring script scores only yes and no,
// so they count as unsettled, and the freezer kept the result word only, so what they are could not be told.
// Nothing here scores anything. Not advice.
//
// IMPORTS: none, so the node test runs this file.

/** kv key of the kept settlements (one row, rewritten by a write run). */
export const SETTLE_KEY = "src5-gate-settlements";
/** Tickers per request (well inside a URL's length; 36 units need 2 live requests). */
export const SETTLE_BATCH = 20;
/** Requests one run may spend in all (live and archive). */
export const SETTLE_MAX_REQUESTS = 4;
export const SETTLE_UNITS = "dollars per YES contract at settlement (0 to 1)";

export const liveTickersPath = (tickers: readonly string[]) => `/markets?tickers=${tickers.map(encodeURIComponent).join(",")}`;
export const archiveTickersPath = (tickers: readonly string[]) => `/historical/markets?tickers=${tickers.map(encodeURIComponent).join(",")}&limit=200`;

/** A dollar string or number as a number; a blank, a missing field or a non-number is none (null), never 0. */
export function dollarsOf(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "string" && v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const wordOf = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

export type SettleUnit = { subject: string; ticker: string; player: string | null; stat: string | null; week: number | null; kickoffDay: string | null; crowd: number | null; wide: boolean; result: string };
export type Settlement = { ticker: string; result: string | null; settlementValue: number | null; settlementTs: string | null; expirationValue: string | null; status: string | null; route: "live" | "archive" };

/** Kalshi's settlement fields of one market answer. Null without a ticker. */
export function settlementOf(m: unknown, route: Settlement["route"]): Settlement | null {
  const o = m && typeof m === "object" ? (m as Record<string, unknown>) : null;
  const ticker = wordOf(o?.ticker);
  if (!o || !ticker) return null;
  return {
    ticker,
    result: typeof o.result === "string" ? o.result : null,
    settlementValue: dollarsOf(o.settlement_value_dollars),
    settlementTs: wordOf(o.settlement_ts),
    expirationValue: typeof o.expiration_value === "string" ? o.expiration_value : null,
    status: wordOf(o.status),
    route,
  };
}

/** Tickers in batches of SETTLE_BATCH, duplicates and blanks left out. */
export function batchesOf(tickers: readonly string[], size = SETTLE_BATCH): string[][] {
  const uniq = [...new Set(tickers.filter((t) => typeof t === "string" && t.trim() !== ""))];
  const out: string[][] = [];
  for (let i = 0; i < uniq.length; i += size) out.push(uniq.slice(i, i + size));
  return out;
}

/** Which kind of settlement a unit has, from Kalshi's own fields (a description, not a score). */
export function settleKind(s: Settlement | null | undefined): "yes" | "no" | "part value" | "scalar at 0" | "scalar at 1" | "not settled" | "not answered" {
  if (!s) return "not answered";
  if (s.result === "yes" || s.result === "no") return s.result;
  if (s.settlementValue != null && s.settlementValue > 0 && s.settlementValue < 1) return "part value";
  // Kept apart, never folded into yes or no: how a scalar settlement is scored is the gate's next amendment's call.
  if (s.settlementValue === 1) return "scalar at 1";
  if (s.settlementValue === 0) return "scalar at 0";
  return "not settled";
}

export type SettleRow = SettleUnit & { settlement: Settlement | null; kind: ReturnType<typeof settleKind> };

/** The units joined to their settlements, and the counts the register entry's expected answer is read against. */
export function summarise(units: readonly SettleUnit[], settlements: readonly Settlement[]) {
  const byTicker = new Map(settlements.map((s) => [s.ticker, s]));
  const rows: SettleRow[] = units.map((u) => {
    const s = byTicker.get(u.ticker) ?? null;
    return { ...u, settlement: s, kind: settleKind(s) };
  });
  const kinds: Record<string, number> = {};
  for (const r of rows) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
  const values: Record<string, number> = {};
  for (const r of rows) {
    const v = r.settlement?.settlementValue;
    if (v == null) continue;
    const k = v.toFixed(2);
    values[k] = (values[k] ?? 0) + 1;
  }
  const priced = rows.filter((r) => r.kind === "part value" && !r.wide && r.crowd != null && r.settlement?.settlementValue != null);
  const gaps = priced.map((r) => Math.abs((r.settlement?.settlementValue as number) - (r.crowd as number)));
  const expirationValues = [...new Set(rows.map((r) => r.settlement?.expirationValue ?? null).filter((x): x is string => x != null))].slice(0, 12);
  return {
    units: rows.length,
    answered: rows.filter((r) => r.settlement).length,
    notAnswered: rows.filter((r) => !r.settlement).map((r) => r.ticker),
    byRoute: { live: rows.filter((r) => r.settlement?.route === "live").length, archive: rows.filter((r) => r.settlement?.route === "archive").length },
    kinds,
    values,
    pricedPartValue: priced.length,
    withinTenthOfCrowd: gaps.filter((g) => g <= 0.1 + 1e-9).length,
    medianGapToCrowd: gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)] : null,
    expirationValues,
    rows,
  };
}

/** What the Props page shows from the kept row: counts and the read's time. Null when there is nothing usable. */
export function settleLine(kept: unknown): { units: number; partValue: number; notAnswered: number; asOf: string; source: string } | null {
  const o = kept && typeof kept === "object" ? (kept as Record<string, unknown>) : null;
  const summary = o?.summary && typeof o.summary === "object" ? (o.summary as Record<string, unknown>) : null;
  const asOf = wordOf(o?.asOf);
  if (!summary || !asOf || !Number.isFinite(Date.parse(asOf))) return null;
  const kinds = summary.kinds && typeof summary.kinds === "object" ? (summary.kinds as Record<string, unknown>) : {};
  const units = Number(summary.units);
  if (!Number.isFinite(units) || units <= 0) return null;
  const partValue = Number(kinds["part value"] ?? 0);
  const notAnswered = Array.isArray(summary.notAnswered) ? summary.notAnswered.length : 0;
  return { units, partValue: Number.isFinite(partValue) ? partValue : 0, notAnswered, asOf, source: wordOf(o?.source) ?? "Kalshi" };
}
