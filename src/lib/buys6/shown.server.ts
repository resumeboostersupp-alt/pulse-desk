// buys6: works out and keeps the session's shown stock BUYs (shown.ts). buys9: stock by stock as the session's rows are
// stored, not once both halves of it are read, and always before a page can draw the new close: just before the nightly
// view is stored, before a slice of Screener rows whose old word no longer holds, and after each Screener call. Store
// only, no outside host, no record: one kv value of the last few sessions. The rows, the frozen
// rule (buys1/strict.ts) and the two cuts before it are the shadow record's own code, so from the first likely-laggard
// list on the shown names and the record's names of a session are the same (shown.server.test.ts).
import type { Sql } from "../db.ts";
import { S1, easyToTrade, strictRecordOf } from "../buys1/strict.ts";
import { REASON_WORDS, type VerdictCode } from "../signals/asset-signal.ts";
import { KEEP_DAYS, STRICT_DAYS_KEY, allMisses, firstMiss, isStockKind, strictOn, type Checks, type NoHigh, type StrictDay, type StrictDays } from "./shown.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The kept sessions, newest first; empty when none is stored or the read fails (then no stock is called a BUY). */
export async function readStrictDays(sql: Sql): Promise<StrictDays> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${STRICT_DAYS_KEY}`.catch(() => []);
  const v = r ? asJson<StrictDays>(r.value) : [];
  return Array.isArray(v) ? v : [];
}

type Row = import("../buys1/strict.server.ts").StrictRow;
type View = Pick<import("../signals/today.server.ts").TodayView, "day" | "all">;

/** The session's stock rows: with a reading, and (buys9) those stored before their reading, which the nightly view may hold. */
async function sessionRows(sql: Sql, day: string, view: View | null, lag: ReadonlySet<string>): Promise<{ read: Row[]; unread: Row[]; fromView: number }> {
  const { strictRowsOf } = await import("../buys1/strict.server.ts");
  const read = await strictRowsOf(sql, day, lag), unread: Row[] = [];
  let fromView = 0;
  const codes = view?.day === day ? view.all : {};
  for (const r of await sql<{ symbol: string; name: string; close: number; liquidity: string | null; dollar_vol: number | null; dv_basis: string | null; in_scan: boolean }>`
    select symbol, name, close, liquidity, dollar_vol, dv_basis, in_scan from screener_rows where day = ${day}::date and verdict is null and close is not null and kind in ('stock', 'adr')`) {
    const symbol = String(r.symbol), code = r.in_scan ? codes[symbol]?.[2] ?? null : null;
    const row: Row = { symbol, name: String(r.name ?? ""), close: Number(r.close), verdict: code, dollarVol: r.dollar_vol == null ? null : Number(r.dollar_vol), dvBasis: r.dv_basis ?? null, liquidity: r.liquidity ?? null, inScan: Boolean(r.in_scan), laggard: lag.has(symbol.replace(/\./g, "-")) };
    if (code == null) unread.push(row);
    else {
      read.push(row);
      fromView++;
    }
  }
  return { read, unread, fromView };
}

/** Everything the rule needs to know about each row, but the 52-week high, which is read for the few names that need it. */
async function judged(sql: Sql, rows: readonly Row[], up: boolean) {
  const trust = (await import("../sig13/trust-band.ts")).leaveOutTrustBand(rows);
  const one = await (await import("../sig7/one-class.server.ts")).oneClassOf(sql, trust.kept);
  const left = new Set(trust.left), other = new Set(one.dropped.map((x) => x[0]));
  const why = new Map<string, NoHigh>();
  const checks = (x: Row, high: boolean | null, strong = x.verdict === 2): Checks => ({ up, noHigh: why.get(x.symbol), strong, close: x.close, dvBasis: x.dvBasis, dollarVol: x.dollarVol, laggard: x.laggard, trust: left.has(x.symbol), otherClass: other.has(x.symbol), high, min: { close: S1.close, dv: S1.dv } });
  return { kept: one.kept, checks, /** filled by nearHighs: why a name's 52-week high could not be read */ why };
}
const isBuy = (v: number | null | undefined) => v === 1 || v === 2;
/** The finished session before `day`: its names keep their word until their own check at `day` is done. */
const before = (days: StrictDays, day: string): StrictDay | null => days.find((d) => d.day < day && !d.open) ?? null;

/**
 * The session's answer from the rows stored so far, or in words why there is none. buys9: it no longer waits for both
 * halves of the session; until they are read the answer is `open`, and holds only stocks whose own rows are in.
 */
export async function strictDayOf(sql: Sql, day: string, now: number = Date.now(), o: { days?: StrictDays; view?: View | null } = {}): Promise<StrictDay | string> {
  const { laggardsInForce, marketAt, nearHighs } = await import("../buys1/strict.server.ts");
  const spy = await marketAt(sql, day);
  if (spy == null) return `waits: SPY's stored closes do not reach ${day}`;
  const up = spy.up, lag = await laggardsInForce(sql, day);
  const [saved] = o.view !== undefined ? [] : await sql<{ value: unknown }>`select value from kv where key = 'signals1-today'`.catch(() => []);
  const view = o.view !== undefined ? o.view : saved ? asJson<View>(saved.value) : null;
  const { read: rows, unread, fromView } = await sessionRows(sql, day, view, lag?.symbols ?? new Set());
  if (!rows.length && !unread.length) return `waits: no stock's ${day} close is stored yet`;
  const prev = before(o.days ?? (await readStrictDays(sql)), day), had = new Set(prev?.names.map((x) => x[0]));
  const { kept, checks, why } = await judged(sql, rows, up);
  const strong = up ? kept.filter((x) => x.verdict === 2 && easyToTrade(x)) : [];
  const waiting = unread.filter((x) => had.has(x.symbol));
  const high = await nearHighs(sql, up ? [...strong, ...waiting] : [], day, why);
  const inRule = new Set(strictRecordOf(day, kept, up, high).names.map((x) => x[0]));
  const names: StrictDay["names"] = [], missed: StrictDay["missed"] = {}, gone: NonNullable<StrictDay["gone"]> = {};
  const { sessionCoverage } = await import("../screener-opps.server.ts");
  const { recordReady } = await import("../signals/today.server.ts");
  const { coverage: c } = await sessionCoverage(sql, day);
  const open = !(recordReady(c.bigRead + fromView, c.big) && recordReady(c.restRead, c.rest));
  for (const x of rows) {
    // While a session is open the company's other share class may not be in yet: the class left out before stays out.
    const otherClass = open && prev?.missed[x.symbol] === -18;
    if (inRule.has(x.symbol) && !otherClass) names.push([x.symbol, x.name, x.close]);
    else if (isBuy(x.verdict)) {
      const m = firstMiss({ ...checks(x, high.get(x.symbol) ?? null), ...(otherClass ? { otherClass } : {}) });
      if (m) missed[x.symbol] = m;
    } else if (had.has(x.symbol)) gone[x.symbol] = x.verdict as VerdictCode;
  }
  const here = new Set([...rows, ...unread].map((x) => x.symbol));
  for (const s of had) {
    if (!up && !(s in gone)) missed[s] ??= -11; // SPY alone settles every name
    if (here.has(s) || view?.day !== day) continue;
    // The nightly view reads a stock before its Screener row is built.
    const code = view.all[s]?.[2];
    if (code === 1) missed[s] ??= -12;
    else if (code != null && code !== 2) gone[s] = code;
  }
  // A row with no reading yet: a condition its close already fails settles it; at a finished session it is not read.
  for (const x of waiting) {
    const m = firstMiss({ ...checks(x, high.get(x.symbol) ?? true, true) });
    if (m) missed[x.symbol] = m;
    else if (!open) gone[x.symbol] = -7;
  }
  const rest = await sql<{ symbol: string }>`select symbol from screener_rows where day = ${day}::date and verdict in (1, 2) and coalesce(kind, '') not in ('stock', 'adr') order by symbol`;
  return {
    day, at: new Date(now).toISOString(), up, spy: spy.spy, laggard: lag?.asOf ?? null, names: names.sort((a, b) => (a[0] < b[0] ? -1 : 1)), missed, other: rest.map((r) => String(r.symbol)),
    ...(open ? { open: true as const } : {}), ...(Object.keys(gone).length ? { gone } : {}),
  };
}

/**
 * The collector and the Screener both write the answer. While a session is open, a stock the stored answer has settled and
 * this one does not hold (its row or the view was not in yet when this one was read) stays settled.
 */
export function mergeOpen(d: StrictDay, stored: StrictDay | null): StrictDay {
  if (!d.open || !stored) return d;
  const has = new Set([...d.names.map((x) => x[0]), ...Object.keys(d.missed), ...Object.keys(d.gone ?? {})]);
  const rest = <T,>(o: Record<string, T> | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([s]) => !has.has(s)));
  const gone = { ...rest(stored.gone), ...d.gone };
  return { ...d, names: [...d.names, ...stored.names.filter((x) => !has.has(x[0]))].sort((a, b) => (a[0] < b[0] ? -1 : 1)), missed: { ...rest(stored.missed), ...d.missed }, ...(Object.keys(gone).length ? { gone } : {}) };
}
async function keep(sql: Sql, fresh: StrictDay): Promise<void> {
  const days = await readStrictDays(sql), d = mergeOpen(fresh, strictOn(days, fresh.day));
  const kept = [d, ...days.filter((x) => x.day < d.day)].sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, KEEP_DAYS);
  await sql`insert into kv (key, value, at) values (${STRICT_DAYS_KEY}, ${JSON.stringify(kept)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/**
 * The newest session's answer beside the few before it: after each Screener call, and (buys9) as soon as the nightly
 * view is worked out, just before it is stored. A session that cannot be read keeps what is stored.
 */
export async function writeStrictDay(sql: Sql, day: string, now: number = Date.now(), view?: View): Promise<string> {
  const d = await strictDayOf(sql, day, now, view ? { view } : {});
  if (typeof d === "string") return `; stricter BUYs ${d}`;
  await keep(sql, d);
  return `; stricter BUYs shown for ${day}: ${d.names.length} of ${d.names.length + Object.keys(d.missed).length} stocks the indicator rule reads BUY${d.up ? "" : " (SPY not above its 200-day average)"}${d.open ? "; the session is still being checked" : ""}`;
}

/**
 * buys9: run before a slice of Screener rows is written. A stock that was a BUY at the session before and already fails
 * at the new close is settled first, so no page can draw the old word beside the new price in the middle of a lap.
 */
export async function settleBefore(sql: Sql, day: string, rows: ReadonlyArray<{ symbol: string; name: string; day: string | null; kind: string; close: number | null; verdict: number | null; dollar_vol: number | null; dv_basis: string | null; liquidity: string | null; in_scan: boolean }>): Promise<number> {
  const days = await readStrictDays(sql), now = strictOn(days, day), prev = before(days, day);
  if (!prev || (now && !now.open)) return 0;
  const had = new Set(prev.names.map((x) => x[0]));
  const mine = rows.filter((r) => r.day === day && r.close != null && isStockKind(r.kind) && had.has(r.symbol) && now?.missed[r.symbol] == null && now?.gone?.[r.symbol] == null && !now?.names.some((x) => x[0] === r.symbol));
  if (!mine.length) return 0;
  const { laggardsInForce, marketAt, nearHighs } = await import("../buys1/strict.server.ts");
  const spy = await marketAt(sql, day), up = spy?.up ?? null, lag = await laggardsInForce(sql, day);
  const list: Row[] = mine.map((r) => ({ symbol: r.symbol, name: r.name, close: r.close!, verdict: r.verdict, dollarVol: r.dollar_vol, dvBasis: r.dv_basis, liquidity: r.liquidity, inScan: r.in_scan, laggard: lag?.symbols.has(r.symbol) ?? false }));
  const { checks, why } = await judged(sql, list, up ?? true);
  const high = await nearHighs(sql, list.filter((x) => x.verdict == null || x.verdict === 2), day, why);
  const d: StrictDay = now ?? { day, at: new Date().toISOString(), up: up ?? true, ...(spy ? { spy: spy.spy } : {}), laggard: lag?.asOf ?? null, names: [], missed: {}, other: [], open: true };
  let n = 0;
  for (const x of list) {
    const m = x.verdict != null && !isBuy(x.verdict) ? null : firstMiss({ ...checks(x, high.get(x.symbol) ?? true, x.verdict !== 1), otherClass: false });
    if (m) d.missed[x.symbol] = m;
    else if (x.verdict != null && !isBuy(x.verdict)) (d.gone ??= {})[x.symbol] = x.verdict as VerdictCode;
    else continue;
    n++;
  }
  if (n) await keep(sql, d);
  return n;
}

/**
 * buys9 item 4, read-only: of the session's stocks the older rule reads BUY, how many miss exactly one condition of the
 * stricter rule, by condition. Every condition is worked out for every stock, not only the first one missed.
 */
export async function oneMisses(sql: Sql, day: string): Promise<{ buys: number; none: number; one: Record<string, number>; more: number } | null> {
  const { laggardsInForce, marketAt, nearHighs } = await import("../buys1/strict.server.ts");
  const up = (await marketAt(sql, day))?.up;
  if (up == null) return null;
  const { read } = await sessionRows(sql, day, null, (await laggardsInForce(sql, day))?.symbols ?? new Set());
  const { checks, why } = await judged(sql, read, up);
  const buys = read.filter((x) => isBuy(x.verdict));
  const near = buys.filter((x) => allMisses(checks(x, true)).length <= 1);
  const high = await nearHighs(sql, near, day, why);
  const one: Record<string, number> = {};
  let none = 0;
  for (const x of near) {
    const m = allMisses(checks(x, high.get(x.symbol) ?? null));
    if (!m.length) none++;
    else if (m.length === 1) one[REASON_WORDS[m[0]]] = (one[REASON_WORDS[m[0]]] ?? 0) + 1;
  }
  const single = Object.values(one).reduce((a, b) => a + b, 0);
  return { buys: buys.length, none, one, more: buys.length - none - single };
}
