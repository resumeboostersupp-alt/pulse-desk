// sig23: the collector step "readings record" (stocks lane) and its routes. Three descriptive records of the page's BUY
// reading, no verdict: register 2026-12-29-sig23-{coins,commodities,currencies}-page-reading-record.
//   collectReadings  off until mode=sig23-on. One row a market a day, written once, before the first price a reader could
//                    have had; a day not written in time is missed and never filled in.
//   readingsDry      reads five charts and the store, prints what would be kept, writes nothing.
//   readingsCheck    counts of days, names and readings only, never how a price moved.
//   describeReadings refuses before 2027-12-31; each year end is worked out once and kept.
// Prices: Yahoo's daily chart through the breakout collector's own reader, honouring and starting the same pause (one
// reader a host). SPY's closes come from the store alone. A row owes no grade, so it is written closed. Not advice.
import type { Sql } from "../db.ts";
import { breakoutForwardList } from "../breakout-forward-list.ts";
import { assetGroup } from "../explosive-v3.ts";
import { lastClosedSession, nextSession } from "../nyse-calendar.ts";
import { parseYahooDaily } from "../price-quality.ts";
import { coinSignalOf, isBuyCode, type DayBar } from "../signals/asset-signal.ts";
import { ASSETS_KEY, COINS_KEY, spyBench, type AssetsStore, type CoinsStore } from "../signals/today.server.ts";
import { clockNotes } from "../audit32/clocks.server.ts";
import { describe, type Cell, type Day, type Options } from "./figures.ts";
import { FX_MAIN, MARKETS, roundTrip, sig23Params as P, type Market } from "./params.ts";

type Item = { id: string; name: string; yahoo: string };
/** A name's kept answer: its verdict code (null: closes but no reading) and close, for a currency also the price at the end
 *  of the day (its close is from the start: 2026-12-30-audit32-currency-end-price); or why it has neither. */
type Got = [code: number | null, close: number, end?: number] | string;
type Staged = { day: string; got: Record<string, Got>; tries: Record<string, [number, string]> };
type Stage = { coins?: Staged; currencies?: Staged };
export type ReadingRow = [id: string, code: number | null, close: number, end?: number];
export type ReadingDay = { registerId: string; v: 1; day: string; at: string; rows: ReadingRow[]; listed: number; notRead: string[] };
type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
export type Deps = {
  now?: number;
  budgetMs?: number;
  pauseMs?: number;
  fetch?: Fetcher;
  pairs?: () => Promise<Item[]>;
  spy?: (day: string) => Promise<DayBar[]>;
};

const DAY = 86400_000;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const at = (day: string, hour: number) => Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
const london = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });
const step = (day: string, by: 1 | -1) => {
  let d = iso(Date.parse(`${day}T00:00:00Z`) + by * DAY);
  while (weekend(d)) d = iso(Date.parse(`${d}T00:00:00Z`) + by * DAY);
  return d;
};

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

export async function readingsOn(sql: Sql): Promise<boolean> {
  return (await kvGet<{ on?: boolean }>(sql, P.modeKey).catch(() => null))?.on === true;
}
export async function setReadingsMode(sql: Sql, on: boolean, now: number = Date.now()): Promise<{ ok: true; on: boolean }> {
  await kvSet(sql, P.modeKey, { on, at: new Date(now).toISOString() });
  return { ok: true, on };
}

const coinItems = (): Item[] => breakoutForwardList.markets.filter((m) => m[3] === "crypto").map(([id, yahoo, name]) => ({ id, yahoo, name }));
export const COIN_MAIN: readonly string[] = coinItems().map((c) => c.id);
const FUTURES: readonly string[] = breakoutForwardList.markets.filter((m) => m[3] === "futures").map((m) => m[0]);
export const COMMODITIES: readonly string[] = FUTURES.filter((id) => assetGroup(id, "futures") === "commodity");
const mainOf = (m: Market): ReadonlySet<string> => new Set(m === "coins" ? COIN_MAIN : m === "commodities" ? COMMODITIES : FX_MAIN);

async function boardPairs(): Promise<Item[]> {
  const { wideBoardItems } = await import("@/lib/market.functions");
  return wideBoardItems("fx").map((x) => ({ id: x.id, name: x.name, yahoo: x.yahoo }));
}
/** The MAIN pairs first, so a short day keeps them. */
const mainFirst = (items: readonly Item[]) => [...items].sort((a, b) => Number(FX_MAIN.includes(b.id)) - Number(FX_MAIN.includes(a.id)));

/** The day each market is due for now, and when its row may and must be written. */
export function dueDays(now: number): { coins: { day: string; settle: number; shut: number }; currencies: { day: string; settle: number; shut: number } } {
  const coin = iso(now - DAY), next = iso(now);
  const pair = step(london.format(new Date(now)), -1), after = step(pair, 1);
  return {
    coins: { day: coin, settle: at(next, P.settleHour), shut: at(next, P.shutHour) },
    currencies: { day: pair, settle: at(after, P.settleHour), shut: at(after, P.shutHour) },
  };
}

/** One market's finished daily closes as its page reads them; a currency's bar is dated by the London day it covers. */
async function closesOf(item: Item, m: "coins" | "currencies", day: string, fetcher: Fetcher, saw?: (json: unknown, yahoo: string) => void): Promise<{ bars: DayBar[]; end: number | null }> {
  const { readChart } = await import("../breakout-forward.server.ts");
  let body = "";
  const keep: Fetcher = async (url, init) => {
    const res = await fetcher(url, init);
    if (!res.ok) return res;
    body = await res.text();
    return new Response(body, { status: res.status, headers: res.headers });
  };
  // The breakout reader does the asking and says when it is refused; the page's own parser reads the answer.
  await readChart(keep, item.yahoo, "futures", day);
  const answer: unknown = body ? JSON.parse(body) : null;
  if (answer) saw?.(answer, item.yahoo);
  const all = (parseYahooDaily(answer)?.bars ?? []).map((b) => ({ day: m === "coins" ? iso(b.t) : london.format(new Date(b.t)), close: b.c }));
  return { bars: all.filter((b) => b.day <= day), end: m === "currencies" ? endOfDay(answer, day) : null };
}
/** What a currency stood at when London day D ended: the open of the next weekday's bar, or null while that is not there. */
function endOfDay(answer: unknown, day: string): number | null {
  const r = (answer as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ open?: Array<number | null> }> } }> } } | null)?.chart?.result?.[0];
  const after = step(day, 1), i = (r?.timestamp ?? []).findIndex((t) => london.format(new Date(t * 1000)) === after), o = r?.indicators?.quote?.[0]?.open?.[i];
  return typeof o === "number" && Number.isFinite(o) && o > 0 ? o : null;
}

/** The page's verdict code and close for a day, or why there is none. */
export function readingOf(item: { id: string; name: string }, bars: readonly DayBar[], spy: readonly DayBar[], m: "coins" | "currencies", day: string, end: number | null = null): Got {
  const last = bars[bars.length - 1];
  if (!last || last.day !== day) return `no close for ${day}`;
  const got = coinSignalOf({ ...item, bars, source: "Yahoo Finance" }, spy, day, { kind: m === "coins" ? "crypto" : "fx", staleDays: 0 });
  const v = "row" in got ? got.row.v ?? null : null;
  return end == null ? [v, last.close] : [v, last.close, end];
}

async function writeDay(sql: Sql, m: Market, day: string, rows: ReadingRow[], listed: number, notRead: string[], now: number): Promise<boolean> {
  const detail: ReadingDay = { registerId: P[m].id, v: 1, day, at: new Date(now).toISOString(), rows, listed, notRead };
  const out = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, detail)
    values (${P[m].kind}, 'day', ${day}, now(), now(), null, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
  return out.length > 0;
}
const written = async (sql: Sql, m: Market, day: string) => (await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${P[m].kind} and subject = 'day' and slot = ${day}`)[0]?.n > 0;

/** The futures' row, from the stored list alone. */
async function futuresDay(sql: Sql, now: number): Promise<string> {
  const day = lastClosedSession(now);
  if (now >= Date.parse(`${nextSession(day)}T13:30:00Z`)) return `futures ${day}: its time to be written has passed`;
  if (await written(sql, "commodities", day)) return `futures ${day}: written`;
  const store = await kvGet<AssetsStore>(sql, ASSETS_KEY);
  if (store?.day !== day) return `futures ${day}: the list is not stored yet`;
  const by = new Map(store.rows.map((r) => [r.s, r]));
  const rows: ReadingRow[] = [], notRead: string[] = [];
  for (const id of FUTURES) {
    const r = by.get(id);
    if (r && r.day === day && r.close > 0) rows.push([id, r.v ?? null, r.close]);
    else notRead.push(id);
  }
  if (!rows.length) return `futures ${day}: no closes in the list`;
  await writeDay(sql, "commodities", day, rows, FUTURES.length, notRead, now);
  return `futures ${day}: ${rows.length} written`;
}

export async function collectReadings(sql: Sql, deps: Deps = {}): Promise<string> {
  if (!(await readingsOn(sql))) return "readings record is off";
  const now = deps.now ?? Date.now();
  const until = Date.now() + (deps.budgetMs ?? 20_000);
  const notes = [await futuresDay(sql, now)];
  const { REFUSAL_KEY, Refused } = await import("../breakout-forward.server.ts");
  const refusal = await kvGet<{ at: string; status: number }>(sql, REFUSAL_KEY);
  let paused = !!refusal && now - Date.parse(refusal.at) < DAY;
  const due = dueDays(now);
  const stage = (await kvGet<Stage>(sql, P.stageKey)) ?? {};
  let reads = 0;
  const clocks = clockNotes(now);
  for (const m of ["coins", "currencies"] as const) {
    const { day, settle, shut } = due[m];
    if (now >= shut) {
      notes.push(`${m} ${day}: its time to be written has passed`);
      continue;
    }
    if (await written(sql, m, day)) {
      notes.push(`${m} ${day}: written`);
      continue;
    }
    if (m === "coins" && now < shut - (P.shutHour - P.coinsFromHour) * 3600_000) {
      notes.push(`coins ${day}: asked for from ${P.coinsFromHour}:00 UTC`);
      continue;
    }
    const s: Staged = stage[m]?.day === day ? stage[m]! : { day, got: {}, tries: {} };
    stage[m] = s;
    const items = m === "coins" ? coinItems() : mainFirst(await (deps.pairs ?? boardPairs)());
    const spy = await (deps.spy ?? ((d: string) => spyBench(sql, [], d, async () => null)))(day).catch(() => [] as DayBar[]);
    if (!spy.length) {
      notes.push(`${m} ${day}: no stored SPY closes yet`);
      continue;
    }
    // A close that is not there yet is asked for again after three hours, three times in all.
    // So is a currency's end of the day; without it the name keeps its reading and gives no gain.
    const whole = (id: string) => Array.isArray(s.got[id]) && (m === "coins" || s.got[id].length === 3);
    const open = (id: string) => !whole(id) && (s.tries[id]?.[0] ?? 0) < P.maxTries;
    for (const c of items) {
      if (paused || reads >= P.perRun || Date.now() > until - 1500) break;
      const tried = s.tries[c.id];
      if (!open(c.id) || (tried && now - Date.parse(tried[1]) < 3 * 3600_000)) continue;
      reads++;
      try {
        const { bars, end } = await closesOf(c, m, day, deps.fetch ?? fetch, clocks.see);
        const got = readingOf(c, bars, spy, m, day, end);
        if (Array.isArray(got) || !Array.isArray(s.got[c.id])) s.got[c.id] = got;
      } catch (e) {
        if (e instanceof Refused) {
          paused = true;
          await kvSet(sql, REFUSAL_KEY, { status: e.status, at: new Date(now).toISOString(), host: "query1.finance.yahoo.com" });
          break;
        }
        if (!Array.isArray(s.got[c.id])) s.got[c.id] = "the chart was not read";
      }
      s.tries[c.id] = [(tried?.[0] ?? 0) + 1, new Date(now).toISOString()];
      await new Promise((r) => setTimeout(r, deps.pauseMs ?? P.pauseMs));
    }
    const left = items.filter((c) => open(c.id)).length;
    // The other coins: the rows the coins step stored for the same day.
    let others: { rows: ReadingRow[]; notRead: string[]; done: boolean } = { rows: [], notRead: [], done: true };
    if (m === "coins") {
      const store = await kvGet<CoinsStore>(sql, COINS_KEY);
      const mine = new Set(COIN_MAIN);
      const ids = Object.keys(store?.readFor ?? {}).filter((id) => !mine.has(id));
      const by = new Map((store?.rows ?? []).map((r) => [r.s, r]));
      others = { rows: [], notRead: [], done: store?.day === day && ids.every((id) => store.readFor[id] === day) };
      for (const id of ids) {
        const r = by.get(id);
        if (r && r.day === day && store!.readFor[id] === day && r.close > 0) others.rows.push([id, r.v ?? null, r.close]);
        else others.notRead.push(id);
      }
    }
    if ((left || !others.done) && now < settle) {
      notes.push(`${m} ${day}: ${items.length - left} of ${items.length} read${others.done ? "" : ", waiting for the other coins"}`);
      continue;
    }
    const rows: ReadingRow[] = [...items.flatMap((c) => (Array.isArray(s.got[c.id]) ? [[c.id, ...(s.got[c.id] as Exclude<Got, string>)] as ReadingRow] : [])), ...others.rows];
    const main = mainOf(m);
    const have = rows.filter((r) => main.has(r[0])).length;
    if (have < P[m].minNames) {
      notes.push(`${m} ${day}: closes for only ${have} of ${main.size}, so no row (market shut, or not read)`);
      continue;
    }
    await writeDay(sql, m, day, rows, items.length + others.rows.length + others.notRead.length, [...items.filter((c) => !Array.isArray(s.got[c.id])).map((c) => c.id), ...others.notRead], now);
    delete stage[m];
    notes.push(`${m} ${day}: ${rows.length} written`);
  }
  await kvSet(sql, P.stageKey, stage);
  await clocks.keep(sql);
  return `readings record: ${notes.join("; ")}${reads ? `; ${reads} charts read` : ""}${paused ? "; charts paused for a day after Yahoo turned a request down" : ""}`;
}

/** Five charts and the stored list, printed; nothing is written, and a pause is honoured. */
export async function readingsDry(sql: Sql, deps: Deps = {}) {
  const now = deps.now ?? Date.now();
  const { REFUSAL_KEY, Refused } = await import("../breakout-forward.server.ts");
  const refusal = await kvGet<{ at: string; status: number }>(sql, REFUSAL_KEY);
  const due = dueDays(now);
  const out: Array<{ market: string; id: string; day: string; got: Got }> = [];
  let stopped: string | null = refusal && now - Date.parse(refusal.at) < DAY ? "paused after a refusal" : null;
  for (const [m, items] of [["coins", coinItems().filter((c) => /^(BTC|ETH)-/.test(c.id))], ["currencies", (await (deps.pairs ?? boardPairs)()).filter((p) => ["EURUSD", "USDJPY", "USDMXN"].includes(p.id))]] as const) {
    if (stopped) break;
    const spy = await (deps.spy ?? ((d: string) => spyBench(sql, [], d, async () => null)))(due[m].day).catch(() => [] as DayBar[]);
    for (const c of items) {
      try {
        out.push({ market: m, id: c.id, day: due[m].day, got: spy.length ? await closesOf(c, m, due[m].day, deps.fetch ?? fetch).then((x) => readingOf(c, x.bars, spy, m, due[m].day, x.end)) : "no stored SPY closes" });
      } catch (e) {
        if (e instanceof Refused) {
          stopped = `turned down (${e.status})`;
          break;
        }
        out.push({ market: m, id: c.id, day: due[m].day, got: "the chart was not read" });
      }
      await new Promise((r) => setTimeout(r, deps.pauseMs ?? P.pauseMs));
    }
  }
  const assets = await kvGet<AssetsStore>(sql, ASSETS_KEY), coins = await kvGet<CoinsStore>(sql, COINS_KEY);
  const futures = (assets?.rows ?? []).filter((r) => FUTURES.includes(r.s));
  return {
    ok: !stopped && out.every((x) => Array.isArray(x.got)), dry: true, on: await readingsOn(sql), stopped, charts: out,
    futures: { day: assets?.day ?? null, sessionDue: lastClosedSession(now), rows: futures.length, withCode: futures.filter((r) => r.v != null).length, commodities: futures.filter((r) => COMMODITIES.includes(r.s)).length },
    otherCoins: { day: coins?.day ?? null, dayDue: due.coins.day, rows: coins?.rows.length ?? 0 },
  };
}

async function daysOf(sql: Sql, m: Market, through = "9999-12-31"): Promise<ReadingDay[]> {
  const rows = await sql<{ detail: unknown }>`select detail from estimates where kind = ${P[m].kind} and subject = 'day' and slot <= ${through} order by slot`;
  return rows.map((r) => asJson<ReadingDay>(r.detail));
}
const nextOf = (m: Market, day: string) => (m === "coins" ? iso(Date.parse(`${day}T00:00:00Z`) + DAY) : m === "commodities" ? nextSession(day) : step(day, 1));

/** The days between the first and last row that have none. */
export function missedDays(m: Market, days: readonly string[]): string[] {
  const have = new Set(days), out: string[] = [];
  if (days.length) for (let d = nextOf(m, days[0]); d < days[days.length - 1]; d = nextOf(m, d)) if (!have.has(d)) out.push(d);
  return out;
}

export async function readingsCheck(sql: Sql) {
  const markets: Record<string, unknown> = {};
  for (const m of MARKETS) {
    const days = await daysOf(sql, m), main = mainOf(m), last = days[days.length - 1];
    const cells = days.flatMap((d) => d.rows.filter((r) => main.has(r[0])));
    markets[m] = {
      registerId: P[m].id, days: days.length, floor: P[m].floor, first: days[0]?.day ?? null, last: last?.day ?? null, lastWrittenAt: last?.at ?? null,
      missed: missedDays(m, days.map((d) => d.day)), names: main.size, namesInLast: last ? last.rows.filter((r) => main.has(r[0])).length : 0, othersInLast: last ? last.rows.filter((r) => !main.has(r[0])).length : 0,
      ...(m === "currencies" ? { withEndOfDay: cells.filter((r) => r[3] != null).length } : {}),
      readings: cells.filter((r) => r[1] != null).length, buys: cells.filter((r) => isBuyCode(r[1])).length, sells: cells.filter((r) => r[1] === -1).length,
    };
  }
  return { ok: true, on: await readingsOn(sql), firstFigures: P.firstLook, markets };
}

/** The newest year end whose last row has had time to be written, or null before the first. */
export function lookDue(now: number): string | null {
  const y = new Date(now - 4 * DAY).getUTCFullYear() - 1, look = `${y}-12-31`;
  return look >= P.firstLook ? look : null;
}

/** A currency's gain between two rows, from the end of one day to the end of the next; none where either is not known. */
export const endToEnd = (days: readonly Day[]) => (id: string, k: number): number | null => {
  const a = days[k].cells.get(id)?.e, b = days[k + 1].cells.get(id)?.e;
  return a && b ? b / a - 1 : null;
};

/** The day's change of one and the same contract, joined over every session between two rows; under the floor of names, none. */
async function futuresGain(sql: Sql, days: readonly Day[]): Promise<(id: string, k: number) => number | null> {
  const { ROLL_KIND, dayFactor } = await import("../roll-clean-direction.server.ts");
  type Rolls = { day: string; rows: Array<Parameters<typeof dayFactor>[0] & { id: string }> };
  const kept = await sql<{ slot: string; rows: unknown }>`select slot, detail->'rows' as rows from estimates where kind = ${ROLL_KIND} order by slot`;
  const by = new Map(kept.map((r) => [r.slot, new Map(asJson<Rolls["rows"]>(r.rows).map((x) => [x.id, dayFactor(x)]))]));
  const one = (id: string, k: number): number | null => {
    let f = 1;
    for (let d = nextSession(days[k].day); d <= days[k + 1].day; d = nextSession(d)) {
      const x = by.get(d)?.get(id);
      if (x == null) return null;
      f *= x;
    }
    return f - 1;
  };
  const enough = new Map<number, boolean>();
  return (id, k) => {
    if (!enough.has(k)) enough.set(k, COMMODITIES.filter((c) => days[k].cells.has(c) && days[k + 1].cells.has(c) && one(c, k) != null).length >= P.commodities.minNames);
    return enough.get(k) ? one(id, k) : null;
  };
}

export async function describeReadings(sql: Sql, now: number = Date.now()) {
  const look = lookDue(now);
  if (!look) return { ok: false, note: `no figure is read before ${P.firstLook}; use sig23-check for the counts` };
  const key = `${P.describedPrefix}${look}`;
  const kept = await kvGet<Record<string, unknown>>(sql, key);
  if (kept) return { ok: true, kept: true, ...kept };
  const markets: Record<string, unknown> = {};
  for (const m of MARKETS) {
    const days: Day[] = (await daysOf(sql, m, look)).map((d) => ({ day: d.day, cells: new Map<string, Cell>(d.rows.map(([id, v, c, e]) => [id, e == null ? { v, c } : { v, c, e }])) }));
    if (days.length < P[m].floor) {
      markets[m] = { registerId: P[m].id, verdict: "no verdict, by design", days: days.length, floor: P[m].floor, note: "under the floor: counts only" };
      continue;
    }
    const main = mainOf(m);
    const o: Options = {
      main, lags: P.lags, cost: (id) => roundTrip(m, id, main),
      cash: (from, to) => (m === "coins" ? (P.cashAYear * (Date.parse(to) - Date.parse(from))) / DAY / 365 : 0),
      ...(m === "commodities" ? { gain: await futuresGain(sql, days) } : m === "currencies" ? { gain: endToEnd(days) } : {}),
    };
    const others = new Set(m === "commodities" ? [] : days.flatMap((d) => [...d.cells.keys()]).filter((id) => !main.has(id)));
    markets[m] = { registerId: P[m].id, verdict: "no verdict, by design", first: days[0].day, last: days[days.length - 1].day, ...describe(days, o, { hold: P.hold, bigMove: P.bigMove, others }) };
  }
  const said = { look, at: new Date(now).toISOString(), markets };
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(said)}::jsonb, now()) on conflict (key) do nothing`;
  return { ok: true, kept: false, ...said };
}
