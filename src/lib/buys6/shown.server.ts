// buys6: works out and keeps the session's shown stock BUYs (shown.ts), once a Screener lap, after both halves of the
// session are read. Store only, no outside host, no record: one kv value of the last few sessions. The rows, the frozen
// rule (buys1/strict.ts) and the two cuts before it are the shadow record's own code, so from the first likely-laggard
// list on the shown names and the record's names of a session are the same (shown.server.test.ts).
import type { Sql } from "../db.ts";
import { S1, easyToTrade, strictRecordOf } from "../buys1/strict.ts";
import { KEEP_DAYS, STRICT_DAYS_KEY, firstMiss, type StrictDay, type StrictDays } from "./shown.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The kept sessions, newest first; empty when none is stored or the read fails (then no stock is called a BUY). */
export async function readStrictDays(sql: Sql): Promise<StrictDays> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${STRICT_DAYS_KEY}`.catch(() => []);
  const v = r ? asJson<StrictDays>(r.value) : [];
  return Array.isArray(v) ? v : [];
}

/** The session's answer, or in words why it cannot be worked out yet. */
export async function strictDayOf(sql: Sql, day: string, now: number = Date.now()): Promise<StrictDay | string> {
  const { sessionCoverage } = await import("../screener-opps.server.ts");
  const { unread } = await sessionCoverage(sql, day);
  if (unread) return `waits: ${unread}`;
  const { laggardsInForce, marketUpOn, nearHighs, strictRowsOf } = await import("../buys1/strict.server.ts");
  const up = await marketUpOn(sql, day);
  if (up == null) return `waits: SPY's stored closes do not reach ${day}`;
  const lag = await laggardsInForce(sql, day);
  const rows = await strictRowsOf(sql, day, lag?.symbols ?? new Set());
  const trust = (await import("../sig13/trust-band.ts")).leaveOutTrustBand(rows);
  const one = await (await import("../sig7/one-class.server.ts")).oneClassOf(sql, trust.kept);
  const strong = up ? one.kept.filter((x) => x.verdict === 2 && easyToTrade(x)) : [];
  const high = await nearHighs(sql, strong, day);
  const inRule = new Set(strictRecordOf(day, one.kept, up, high).names.map((x) => x[0]));
  const left = new Set(trust.left), other = new Set(one.dropped.map((x) => x[0]));
  const names: StrictDay["names"] = [];
  const missed: StrictDay["missed"] = {};
  for (const x of rows) {
    if (inRule.has(x.symbol)) names.push([x.symbol, x.name, x.close]);
    else if (x.verdict === 1 || x.verdict === 2) {
      const m = firstMiss({ up, strong: x.verdict === 2, close: x.close, dvBasis: x.dvBasis, dollarVol: x.dollarVol, laggard: x.laggard, trust: left.has(x.symbol), otherClass: other.has(x.symbol), high: high.get(x.symbol) ?? null, min: { close: S1.close, dv: S1.dv } });
      if (m) missed[x.symbol] = m;
    }
  }
  const rest = await sql<{ symbol: string }>`select symbol from screener_rows where day = ${day}::date and verdict in (1, 2) and coalesce(kind, '') not in ('stock', 'adr') order by symbol`;
  return { day, at: new Date(now).toISOString(), up, laggard: lag?.asOf ?? null, names: names.sort((a, b) => (a[0] < b[0] ? -1 : 1)), missed, other: rest.map((r) => String(r.symbol)) };
}

/** Once a lap: the newest session's answer beside the few before it. A session that cannot be read keeps what is stored. */
export async function writeStrictDay(sql: Sql, day: string, now: number = Date.now()): Promise<string> {
  const d = await strictDayOf(sql, day, now);
  if (typeof d === "string") return `; stricter BUYs ${d}`;
  const kept = [d, ...(await readStrictDays(sql)).filter((x) => x.day < day)].sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, KEEP_DAYS);
  await sql`insert into kv (key, value, at) values (${STRICT_DAYS_KEY}, ${JSON.stringify(kept)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `; stricter BUYs shown for ${day}: ${d.names.length} of ${d.names.length + Object.keys(d.missed).length} stocks the indicator rule reads BUY${d.up ? "" : " (SPY not above its 200-day average)"}`;
}
