// Every stock in the Screener, server side (screener2; rules in screener-every.ts). No outside host is asked from here:
// every figure is read from a store another step already wrote.
//
//   packs        universe_bars: each US listing's daily closes, written by the whole-universe Yahoo read from answers
//                it already receives (storeSparkPacks) and by the nightly scans' closes and volumes (addScanDays).
//   build        /api/jobs?screener=build (universe.yml, after each pass): screener_rows, one row a US listing with a
//                stored close, in slices of SLICE by symbol with a cursor, so a short call continues where the last one
//                stopped. A row is written only when one of its figures changed. At the end of a lap the counts the
//                page's header shows are stored (kv "screener-every-state") and rows whose listing lost its close go.
//   page         loadEveryStock: one page of screener_rows, filtered and sorted on indexed columns.
//   census       /api/jobs?screener=census: every distinct US listing with a stored close, by store and by the day of
//                that close (the hand-back's "count first"). Reads the big stores once; never on a page.
import { gunzipSync, gzipSync } from "node:zlib";
import type { Sql } from "./db.ts";
import { lastClosedSession, previousSession, sessionsBetween } from "./nyse-calendar.ts";
import type { DayBar, Reading, VerdictCode } from "./signals/asset-signal.ts";
import {
  LONG_RANGE, ORDER_SQL, SHORT_RANGE, addDay, bandOf, cleanEveryQuery, dollarVolume, exchangeOf, kindOf, liquidityOf, measurePack, mergePack, parseSparkSeries, shownRank, whereOf, whyText,
  type Band, type EveryQuery, type ExchangeId, type Kind, type Liquidity, type Pack,
} from "./screener-every.ts";

export const STATE_KEY = "screener-every-state";
const SCAN_MARK_KEY = "universe-bars-scan-day";
/** Listings per slice of the build. */
export const SLICE = 1500;
const FLOOR_MS = 6_000;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const dayText = (x: unknown): string | null => (x == null ? null : String(x).slice(0, 10));
const round = (x: number | null, k = 6) => (x == null ? null : Math.round(x * 10 ** k) / 10 ** k);

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`.catch(() => []);
  return r ? asJson<T>(r.value) : null;
}
async function kvPut(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

// ------------------------------------------------------------------ packs

export type StoredPack = { pack: Pack; longRead: string | null; reseed: boolean };
const encode = (p: Pack) => gzipSync(Buffer.from(JSON.stringify(p), "utf8")).toString("base64");
const decode = (b64: string): Pack | null => {
  try {
    const p = JSON.parse(gunzipSync(Buffer.from(b64, "base64")).toString("utf8")) as Pack;
    return Array.isArray(p?.d) && Array.isArray(p?.c) ? { d: p.d, c: p.c, v: Array.isArray(p.v) ? p.v : p.d.map(() => null) } : null;
  } catch {
    return null;
  }
};

export async function readPacks(sql: Sql, symbols: readonly string[]): Promise<Map<string, StoredPack>> {
  const out = new Map<string, StoredPack>();
  if (!symbols.length) return out;
  const rows = await sql<{ symbol: string; b: string; long_read: string | null; reseed: boolean }>`
    select symbol, encode(body, 'base64') as b, long_read::text as long_read, reseed from universe_bars where symbol = any(${[...symbols]}::text[])`;
  for (const r of rows) {
    const pack = decode(String(r.b));
    if (pack) out.set(String(r.symbol), { pack, longRead: dayText(r.long_read), reseed: Boolean(r.reseed) });
  }
  return out;
}

export async function writePacks(sql: Sql, rows: ReadonlyArray<{ symbol: string; pack: Pack; longRead: string | null; reseed: boolean }>): Promise<number> {
  const list = rows.filter((r) => r.pack.d.length).map((r) => ({ symbol: r.symbol, f: r.pack.d[0], l: r.pack.d[r.pack.d.length - 1], n: r.pack.d.length, vols: r.pack.v.filter((v) => v != null).length, b: encode(r.pack), lr: r.longRead, rs: r.reseed }));
  for (let i = 0; i < list.length; i += 200) {
    await sql`
      insert into universe_bars (symbol, first_day, last_day, n, vols, body, long_read, reseed, updated_at)
      select r.symbol, r.f::date, r.l::date, r.n, r.vols, decode(r.b, 'base64'), r.lr::date, r.rs, now()
      from jsonb_to_recordset(${JSON.stringify(list.slice(i, i + 200))}::jsonb) as r(symbol text, f text, l text, n int, vols int, b text, lr text, rs boolean)
      on conflict (symbol) do update set first_day = excluded.first_day, last_day = excluded.last_day, n = excluded.n, vols = excluded.vols, body = excluded.body,
        long_read = excluded.long_read, reseed = excluded.reseed, updated_at = now()`;
  }
  return list.length;
}

/** Whether a read of this listing should ask the long range: never read long, or a split the pack has not seen. */
export const wantsLong = (p: StoredPack | undefined): boolean => !p || p.reseed || !p.longRead;

/**
 * The closes of one Yahoo answer into the packs of the US listings in the batch. `long`: the request asked LONG_RANGE.
 * Never throws: a pack that cannot be written is left as it was (the price read itself is not held back).
 */
export async function storeSparkPacks(sql: Sql, batch: ReadonlyArray<{ symbol: string; yahoo: string }>, json: unknown, have: Map<string, StoredPack>, long: boolean, target: string): Promise<number> {
  try {
    const got = parseSparkSeries(json);
    const out: Array<{ symbol: string; pack: Pack; longRead: string | null; reseed: boolean }> = [];
    for (const b of batch) {
      const s = got.get(b.yahoo.toUpperCase());
      if (!s) continue;
      const d: string[] = [];
      const c: number[] = [];
      s.d.forEach((day, i) => {
        if (day <= target) {
          d.push(day);
          c.push(s.c[i]);
        }
      });
      if (!d.length) continue;
      const old = have.get(b.symbol);
      const m = mergePack(old?.pack ?? null, { d, c, vol: s.volDay && s.volDay <= target ? s.vol : null, volDay: s.volDay && s.volDay <= target ? s.volDay : null }, { long });
      out.push({ symbol: b.symbol, pack: m.pack, longRead: long ? target : (old?.longRead ?? null), reseed: m.reseed });
    }
    return await writePacks(sql, out);
  } catch {
    return 0;
  }
}

/**
 * The nightly scans' closes and session volumes (kv "day-quotes") into the packs of their listings, once per day and
 * row count (the wider scan adds rows through the night). No outside request. The $1B+ scan's stocks keep their long
 * closes in closes_daily; this gives every scanned listing its volume history, which no other store keeps for them.
 */
export async function addScanDays(sql: Sql): Promise<number> {
  try {
    const q = await kvGet<{ day?: string; rows?: Record<string, [number, number | null, number | null]> }>(sql, "day-quotes");
    if (!q?.day || !q.rows) return 0;
    const list = Object.entries(q.rows).filter(([, r]) => Array.isArray(r) && r[0] > 0);
    const mark = await kvGet<{ day: string; n: number }>(sql, SCAN_MARK_KEY);
    if (mark && mark.day === q.day && mark.n >= list.length) return 0;
    const us = await sql<{ symbol: string }>`select symbol from universe_names where symbol = any(${list.map(([s]) => s)}::text[]) and venue in ('listed', 'otc')`;
    const keep = new Set(us.map((r) => String(r.symbol)));
    const todo = list.filter(([s]) => keep.has(s));
    let n = 0;
    for (let i = 0; i < todo.length; i += 1000) {
      const part = todo.slice(i, i + 1000);
      const have = await readPacks(sql, part.map(([s]) => s));
      const out: Array<{ symbol: string; pack: Pack; longRead: string | null; reseed: boolean }> = [];
      for (const [s, [close, , vol]] of part) {
        const old = have.get(s);
        const at = old?.pack.d.indexOf(q.day!) ?? -1;
        if (old && at >= 0 && old.pack.v[at] != null) continue; // this session and its volume are already stored
        out.push({ symbol: s, pack: addDay(old?.pack ?? null, q.day!, close, fin(vol) ? vol : null), longRead: old?.longRead ?? null, reseed: old?.reseed ?? false });
      }
      n += await writePacks(sql, out);
    }
    await kvPut(sql, SCAN_MARK_KEY, { day: q.day, n: list.length });
    return n;
  } catch {
    return 0;
  }
}

// ------------------------------------------------------------------ the build

export type EveryCounts = {
  day: string;
  rows: number;
  today: number;
  week: number;
  older: number;
  measuredToday: number;
  readToday: number;
  buyToday: number;
  thinBuyToday: number;
  byExchange: Record<string, number>;
  byKind: Record<string, number>;
  bySource: Record<string, number>;
};
export type EveryState = { cursor: string; lapStartedAt: string | null; lapDoneAt: string | null; counts: EveryCounts | null; note: string | null; everySessions: number | null };
const newState = (): EveryState => ({ cursor: "", lapStartedAt: null, lapDoneAt: null, counts: null, note: null, everySessions: null });

type UniRow = { symbol: string; name: string; mic: string; venue: "listed" | "otc"; price: number | null; prev_close: number | null; price_day: string | null; price_source: string | null };
export type BuildDeps = { now?: () => number; markets?: ReadonlyArray<{ s: string; n: string; cap: number }>; small?: ReadonlyArray<{ s: string; n: string; cap: number }>; directory?: ReadonlyArray<readonly [string, string, string, string, 0 | 1]>; gate?: { shown: boolean; every: number | null } };

type Ctx = {
  last: string;
  scan: Set<string>;
  caps: Map<string, { n: string; cap: number }>;
  dir: Map<string, { letter: string; code: string; etf: boolean; name: string }>;
  signals: { day: string | null; all: Record<string, [Reading, number, VerdictCode?]> };
  spikes: { day: string | null; ratio: Map<string, number> };
  spy: DayBar[];
  gate: { shown: boolean; every: number | null };
};

async function context(sql: Sql, deps: BuildDeps, now: number): Promise<Ctx> {
  const last = lastClosedSession(now, 15);
  const [markets, small] = await Promise.all([
    deps.markets ?? (await import("./universe-data.ts")).universe.markets,
    deps.small ?? (await import("./cheap-universe-data.ts")).cheapUniverse.markets,
  ]);
  const caps = new Map<string, { n: string; cap: number }>();
  for (const m of [...small, ...markets]) caps.set(m.s, { n: m.n, cap: m.cap });
  const rows = deps.directory ?? (await (async () => {
    try {
      return (await (await import("./symbol-master.server.ts")).readDirectory(sql)).rows;
    } catch {
      return [] as ReadonlyArray<readonly [string, string, string, string, 0 | 1]>;
    }
  })());
  const { pageSymbol } = await import("./listed-directory.ts");
  const dir = new Map(rows.map((t) => [pageSymbol(t[0]), { name: t[1], letter: t[2], code: t[3], etf: t[4] === 1 }]));
  const sig = await kvGet<{ day?: string; all?: Record<string, [Reading, number, VerdictCode?]> }>(sql, "signals1-today");
  const sp = await kvGet<{ day?: string; rows?: Array<{ symbol: string; volumeRatio?: number }> }>(sql, "spikes");
  let spy: DayBar[] = [];
  try {
    spy = await (await import("./signals/today.server.ts")).spyBench(sql, [], last);
  } catch {
    /* no SPY: the BUY rule is not read */
  }
  let gate = deps.gate ?? { shown: false, every: null };
  if (!deps.gate) {
    try {
      const m = await import("./marketstack.server.ts");
      const [s, acc] = await Promise.all([m.readState(sql), m.readAccuracy(sql)]);
      const { gate: g, planBudget } = await import("./marketstack.ts");
      gate = { shown: g("close", s?.display ?? "on", acc).shown, every: s ? planBudget(s.plan, s.cost, s.queue).catchupEverySessions : null };
    } catch {
      /* Marketstack's closes stay hidden */
    }
  }
  return {
    last,
    scan: new Set(markets.map((m) => m.s)),
    caps,
    dir,
    signals: { day: sig?.day ?? null, all: sig?.all ?? {} },
    spikes: { day: sp?.day ?? null, ratio: new Map((sp?.rows ?? []).filter((r) => fin(r.volumeRatio)).map((r) => [r.symbol, r.volumeRatio!])) },
    spy,
    gate,
  };
}

export type BuiltRow = {
  symbol: string; name: string; venue: "listed" | "otc"; exchange: ExchangeId; kind: Kind; cap: number | null; band: Band;
  close: number | null; day: string | null; source: string | null; ret1: number | null; ret5: number | null; ret20: number | null; z: number | null;
  rel_vol: number | null; dollar_vol: number | null; dv_basis: string | null; liquidity: Liquidity | null; high63: boolean | null; low63: boolean | null;
  verdict: number | null; reading: string | null; rank: number | null; bars: number; why: string | null; in_scan: boolean;
};

/** One listing's row from what is stored. Null when the row has no close a page may show. */
export function rowOf(u: UniRow, ctx: Ctx, pack: Pack | null, scanDay: { day: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; high63: boolean; low63: boolean } | null, msDollars: number | null): BuiltRow | null {
  const hidden = u.price_source === "marketstack" && !ctx.gate.shown;
  const uDay = dayText(u.price_day);
  const d = ctx.dir.get(u.symbol);
  const capRow = ctx.caps.get(u.symbol);
  const cap = capRow && capRow.cap > 0 ? capRow.cap : null;
  const inScan = ctx.scan.has(u.symbol);
  const base = {
    symbol: u.symbol,
    name: (capRow?.n || d?.name || u.name || "").slice(0, 160),
    venue: u.venue,
    exchange: exchangeOf(u.venue, u.mic, d?.letter),
    kind: kindOf(d?.name || u.name, d?.code, d?.etf),
    cap,
    band: bandOf(cap),
    in_scan: inScan,
  };
  const dv = dollarVolume(pack);
  const dollars = dv.value ?? msDollars;
  const dvBasis = dv.value != null ? dv.basis : msDollars != null ? "marketstack" : null;
  const liquidity = liquidityOf(dollars);
  if (inScan && scanDay) {
    // The nightly scan's own row and the Signal card's own verdict for the same session.
    const sig = ctx.signals.day === scanDay.day ? ctx.signals.all[u.symbol] : undefined;
    const code = (sig?.[2] ?? null) as VerdictCode | null;
    const reading = (sig?.[0] ?? null) as Reading | null;
    const spike = ctx.spikes.day === scanDay.day ? ctx.spikes.ratio.get(u.symbol) : undefined;
    const fromPack = pack ? measurePack(pack, []) : null;
    const relVol = fin(spike) ? spike : fromPack?.day === scanDay.day ? fromPack.relVol : null;
    // The stored rank already orders by the verdict; a thin BUY is moved under the liquid ones (display only).
    const rank = sig ? ((code === 1 || code === 2) && liquidity && liquidity !== "liquid" ? 3 + (sig[1] - 4) / 10 : sig[1]) : null;
    return {
      ...base, close: scanDay.close, day: scanDay.day, source: "scan", ret1: scanDay.ret1, ret5: scanDay.ret5, ret20: scanDay.ret20, z: scanDay.z,
      rel_vol: round(relVol, 4), dollar_vol: round(dollars, 0), dv_basis: dvBasis, liquidity, high63: scanDay.high63, low63: scanDay.low63,
      verdict: code, reading, rank: round(rank, 6), bars: fromPack?.bars ?? 0,
      why: whyText({ bars: 999, source: "scan", inScan: true, hasVerdict: code != null, hasZ: true }),
    };
  }
  if (hidden && !pack) return null;
  const m = measurePack(pack, ctx.spy);
  const close = !hidden && u.price != null ? Number(u.price) : m.close;
  const day = !hidden && uDay ? uDay : m.day;
  if (close == null || !(close > 0) || !day) return null;
  if (m.day && m.day >= day) {
    const rank = shownRank(m.verdict, m.reading, m.score, liquidity);
    return {
      ...base, close: m.close, day: m.day, source: u.price_source ?? "yahoo-wide", ret1: round(m.ret1), ret5: round(m.ret5), ret20: round(m.ret20), z: round(m.z, 4),
      rel_vol: round(m.relVol, 4), dollar_vol: round(dollars, 0), dv_basis: dvBasis, liquidity, high63: m.high63, low63: m.low63,
      verdict: m.verdict, reading: m.reading, rank: round(rank, 6), bars: m.bars,
      why: whyText({ bars: m.bars, source: u.price_source, inScan: false, hasVerdict: m.verdict != null, hasZ: m.z != null || m.high63 != null, everySessions: ctx.gate.every }),
    };
  }
  // The newest close is later than the stored history: its day move only, from the close before it when stored.
  const ret1 = u.prev_close && Number(u.prev_close) > 0 ? close / Number(u.prev_close) - 1 : null;
  return {
    ...base, close, day, source: u.price_source, ret1: round(ret1), ret5: null, ret20: null, z: null,
    rel_vol: null, dollar_vol: round(dollars, 0), dv_basis: dvBasis, liquidity, high63: null, low63: null, verdict: null, reading: null, rank: null, bars: m.bars,
    why: m.day ? `Daily history stops at ${m.day}; the newest close is later, so only its day move is shown.` : whyText({ bars: 0, source: u.price_source, inScan: false, hasVerdict: false, hasZ: false, everySessions: ctx.gate.every }),
  };
}

const COLS = ["symbol", "name", "venue", "exchange", "kind", "cap", "band", "close", "day", "source", "ret1", "ret5", "ret20", "z", "rel_vol", "dollar_vol", "dv_basis", "liquidity", "high63", "low63", "verdict", "reading", "rank", "bars", "why", "in_scan"] as const;
const TYPES: Record<(typeof COLS)[number], string> = {
  symbol: "text", name: "text", venue: "text", exchange: "text", kind: "text", cap: "float8", band: "text", close: "float8", day: "date", source: "text", ret1: "float8", ret5: "float8",
  ret20: "float8", z: "float8", rel_vol: "float8", dollar_vol: "float8", dv_basis: "text", liquidity: "text", high63: "boolean", low63: "boolean", verdict: "smallint", reading: "text",
  rank: "float8", bars: "int", why: "text", in_scan: "boolean",
};
async function writeRows(sql: Sql, rows: readonly BuiltRow[]): Promise<number> {
  let n = 0;
  const set = COLS.filter((c) => c !== "symbol").map((c) => `${c} = excluded.${c}`).join(", ");
  const tuple = (p: string) => `(${COLS.filter((c) => c !== "symbol").map((c) => `${p}.${c}`).join(", ")})`;
  for (let i = 0; i < rows.length; i += 500) {
    const got = await sql.query<{ symbol: string }>(
      `insert into screener_rows (${COLS.join(", ")}, built_at)
       select ${COLS.map((c) => `r.${c}`).join(", ")}, now() from jsonb_to_recordset($1::jsonb) as r(${COLS.map((c) => `${c} ${TYPES[c]}`).join(", ")})
       on conflict (symbol) do update set ${set}, built_at = now()
       where ${tuple("screener_rows")} is distinct from ${tuple("excluded")}
       returning symbol`,
      [JSON.stringify(rows.slice(i, i + 500))],
    );
    n += got.length;
  }
  return n;
}

export async function readEveryState(sql: Sql): Promise<EveryState> {
  return { ...newState(), ...((await kvGet<Partial<EveryState>>(sql, STATE_KEY)) ?? {}) };
}

/** The header's counts, from screener_rows (once a lap; 25,000-odd small rows). */
export async function everyCounts(sql: Sql, last: string): Promise<EveryCounts> {
  const week = weekFrom(last);
  const [c] = await sql<Record<string, number>>`
    select count(*)::int as rows,
      count(*) filter (where day >= ${last}::date)::int as today,
      count(*) filter (where day >= ${week}::date)::int as week,
      count(*) filter (where day < ${week}::date or day is null)::int as older,
      count(*) filter (where day >= ${last}::date and (z is not null or ret5 is not null))::int as measured,
      count(*) filter (where day >= ${last}::date and verdict is not null)::int as read,
      count(*) filter (where day >= ${last}::date and verdict in (1, 2))::int as buy,
      count(*) filter (where day >= ${last}::date and verdict in (1, 2) and liquidity in ('thin', 'very-thin'))::int as thin_buy
    from screener_rows`;
  const group = async (col: "exchange" | "kind" | "source") =>
    Object.fromEntries((await sql.query<{ k: string; n: number }>(`select coalesce(${col}, '') as k, count(*)::int as n from screener_rows group by 1`, [])).map((r) => [r.k, Number(r.n)]));
  return {
    day: last, rows: Number(c?.rows ?? 0), today: Number(c?.today ?? 0), week: Number(c?.week ?? 0), older: Number(c?.older ?? 0),
    measuredToday: Number(c?.measured ?? 0), readToday: Number(c?.read ?? 0), buyToday: Number(c?.buy ?? 0), thinBuyToday: Number(c?.thin_buy ?? 0),
    byExchange: await group("exchange"), byKind: await group("kind"), bySource: await group("source"),
  };
}

/** The session four before `last`: "this week" is the last five sessions. */
export function weekFrom(last: string): string {
  let d = last;
  for (let i = 0; i < 4; i++) d = previousSession(d);
  return d;
}

/** As many slices as the time allows, continuing from the stored cursor. */
export async function buildScreenerRows(sql: Sql, opts: { until: number; deps?: BuildDeps }): Promise<string> {
  const deps = opts.deps ?? {};
  const now = deps.now ?? Date.now;
  const s = await readEveryState(sql);
  const packsAdded = await addScanDays(sql);
  const ctx = await context(sql, deps, now());
  s.everySessions = ctx.gate.every;
  if (!s.cursor) s.lapStartedAt = new Date(now()).toISOString();
  let seen = 0;
  let written = 0;
  let lap = false;
  const scanFrom = new Date(Date.parse(`${ctx.last}T00:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10);
  while (opts.until - now() > FLOOR_MS) {
    const slice = await sql<UniRow>`
      select symbol, name, mic, venue, price, prev_close, price_day::text as price_day, price_source from universe_names
      where venue in ('listed', 'otc') and price is not null and symbol > ${s.cursor} order by symbol limit ${SLICE}`;
    if (!slice.length) {
      lap = true;
      break;
    }
    const symbols = slice.map((r) => String(r.symbol));
    const scanSyms = symbols.filter((x) => ctx.scan.has(x));
    const [packs, scanRows, ms] = await Promise.all([
      readPacks(sql, symbols),
      scanSyms.length
        ? sql<{ symbol: string; day: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; high63: boolean; low63: boolean }>`
            select distinct on (symbol) symbol, day::text as day, close, ret1, ret5, ret20, z, high63, low63 from screen_days
            where symbol = any(${scanSyms}::text[]) and day >= ${scanFrom}::date order by symbol, day desc`
        : Promise.resolve([]),
      sql<{ symbol: string; dv: number | null }>`select symbol, dollar_volume as dv from marketstack_queue where symbol = any(${symbols.map((x) => x.replace(/-/g, "."))}::text[]) and dollar_volume is not null`.catch(() => []),
    ]);
    const scanBy = new Map(scanRows.map((r) => [String(r.symbol), { day: String(r.day).slice(0, 10), close: Number(r.close), ret1: Number(r.ret1), ret5: Number(r.ret5), ret20: Number(r.ret20), z: num(r.z), high63: Boolean(r.high63), low63: Boolean(r.low63) }]));
    const msBy = new Map(ms.map((r) => [String(r.symbol).replace(/\./g, "-"), num(r.dv)]));
    const rows: BuiltRow[] = [];
    for (const u of slice) {
      const r = rowOf({ ...u, symbol: String(u.symbol), price: num(u.price), prev_close: num(u.prev_close) }, ctx, packs.get(String(u.symbol))?.pack ?? null, scanBy.get(String(u.symbol)) ?? null, msBy.get(String(u.symbol)) ?? null);
      if (r) rows.push(r);
    }
    written += await writeRows(sql, rows);
    seen += slice.length;
    s.cursor = symbols[symbols.length - 1];
  }
  let tail = "";
  if (lap) {
    const gone = await sql<{ symbol: string }>`
      delete from screener_rows s where not exists (select 1 from universe_names u where u.symbol = s.symbol and u.price is not null and u.venue in ('listed', 'otc')) returning s.symbol`;
    s.cursor = "";
    s.lapDoneAt = new Date(now()).toISOString();
    s.counts = await everyCounts(sql, ctx.last);
    const c = s.counts;
    tail = `; lap done: ${c.rows.toLocaleString("en-US")} US listings with a price (${c.today.toLocaleString("en-US")} closed ${ctx.last}, ${c.measuredToday.toLocaleString("en-US")} measured, ${c.readToday.toLocaleString("en-US")} with a BUY / NOT A BUY reading, ${c.buyToday} BUY of which ${c.thinBuyToday} thinly traded)${gone.length ? `; ${gone.length} rows without a close removed` : ""}`;
    tail += await writeForward(sql, ctx.last, now()).catch((e) => `; forward record not written: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`);
  }
  s.note = null;
  await kvPut(sql, STATE_KEY, s);
  return `screener every stock: ${seen.toLocaleString("en-US")} listings read, ${written.toLocaleString("en-US")} rows changed${packsAdded ? `, ${packsAdded.toLocaleString("en-US")} packs took the nightly scans' close and volume` : ""}${tail}`;
}

// ------------------------------------------------------------------ the forward record (register 2026-12-20-screener2-wide-indicator-forward)

export const FORWARD_ID = "2026-12-20-screener2-wide-indicator-forward";
export const FORWARD_KIND = "screener2-wide-day";
export const FORWARD_FROM = "2026-12-21";
/** The record waits this long after the session's close, so the whole-universe read has priced the session. */
export const FORWARD_SETTLE_MS = 8 * 3600_000;

/**
 * Once per session, at the end of the first lap at least FORWARD_SETTLE_MS after its close: every listing outside the
 * $1B+ scan whose close is that session's and that the rule read. On conflict nothing is rewritten.
 */
export async function writeForward(sql: Sql, last: string, now: number): Promise<string> {
  if (last < FORWARD_FROM) return "";
  const { sessionCloseMs } = await import("./nyse-calendar.ts");
  const close = sessionCloseMs(last);
  if (close == null || now - close < FORWARD_SETTLE_MS) return "";
  const [had] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${FORWARD_KIND} and subject = 'stocks' and slot = ${last}`;
  if (Number(had?.n ?? 0)) return "";
  const rows = await sql<{ symbol: string; reading: string; verdict: number; close: number; dollar_vol: number | null; liquidity: string | null }>`
    select symbol, reading, verdict, close, dollar_vol, liquidity from screener_rows
    where day = ${last}::date and not in_scan and verdict is not null and kind in ('stock', 'adr') order by symbol`;
  const list = rows.map((r) => [String(r.symbol), String(r.reading), Number(r.verdict), Number(r.close), r.dollar_vol == null ? null : Math.round(Number(r.dollar_vol)), r.liquidity ?? null]);
  const due = new Date(Date.parse(`${last}T21:00:00Z`) + 35 * 86_400_000).toISOString();
  const got = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${FORWARD_KIND}, ${"stocks"}, ${last}, ${due}::timestamptz, ${list.length}::float8, ${JSON.stringify({ registerId: FORWARD_ID, day: last, rule: "asset-signal.ts indicatorRule via screener-every.ts measurePack", columns: ["symbol", "reading", "verdict", "close", "dollarVol", "liquidity"], rows: list })}::jsonb)
    on conflict (kind, subject, slot) do nothing returning id`;
  return got.length ? `; forward record written (${list.length} names outside the scan)` : "";
}

// ------------------------------------------------------------------ the page

export type EveryRow = Omit<BuiltRow, "in_scan" | "rel_vol" | "dollar_vol" | "dv_basis"> & { inScan: boolean; relVol: number | null; dollarVol: number | null; dvBasis: string | null; behind: number | null };
export type EveryPage = { rows: EveryRow[]; total: number; page: number; pages: number; pageSize: number; query: EveryQuery; last: string; weekFrom: string; counts: EveryCounts | null; lapDoneAt: string | null; everySessions: number | null };

export async function everyStockPage(sql: Sql, input: Partial<Record<keyof EveryQuery, unknown>> | null | undefined, now: number = Date.now()): Promise<EveryPage> {
  const q = cleanEveryQuery(input);
  const last = lastClosedSession(now, 15);
  const week = weekFrom(last);
  const state = await readEveryState(sql);
  const w = whereOf(q, last, week);
  const [{ n }] = await sql.query<{ n: number }>(`select count(*)::int as n from screener_rows ${w.sql}`, w.params);
  const total = Number(n);
  const pages = Math.max(1, Math.ceil(total / q.pageSize));
  const page = Math.min(q.page, pages);
  const rows = await sql.query<Record<string, unknown>>(
    `select ${COLS.join(", ")}, day::text as day_text from screener_rows ${w.sql} order by ${ORDER_SQL[q.sort]} limit ${q.pageSize} offset ${(page - 1) * q.pageSize}`,
    w.params,
  );
  return {
    rows: rows.map((r) => {
      const day = dayText(r.day_text);
      return {
        symbol: String(r.symbol), name: String(r.name ?? ""), venue: r.venue as "listed" | "otc", exchange: r.exchange as ExchangeId, kind: r.kind as Kind, cap: num(r.cap), band: r.band as Band,
        close: num(r.close), day, source: (r.source as string) ?? null, ret1: num(r.ret1), ret5: num(r.ret5), ret20: num(r.ret20), z: num(r.z),
        relVol: num(r.rel_vol), dollarVol: num(r.dollar_vol), dvBasis: (r.dv_basis as string) ?? null, liquidity: (r.liquidity as Liquidity) ?? null,
        high63: r.high63 == null ? null : Boolean(r.high63), low63: r.low63 == null ? null : Boolean(r.low63), verdict: num(r.verdict), reading: (r.reading as string) ?? null,
        rank: num(r.rank), bars: Number(r.bars ?? 0), why: (r.why as string) ?? null, inScan: Boolean(r.in_scan),
        behind: day ? (day >= last ? 0 : Math.max(0, sessionsBetween(day, last) - 1)) : null,
      };
    }),
    total, page, pages, pageSize: q.pageSize, query: q, last, weekFrom: week, counts: state.counts, lapDoneAt: state.lapDoneAt, everySessions: state.everySessions,
  };
}

// ------------------------------------------------------------------ the census (hand-back, step 1)

/**
 * Every distinct US listing with a stored close, by store and by the day of that close. Reads each store once (a few
 * seconds on the deployed database); only /api/jobs?screener=census calls it.
 */
export async function storeCensus(sql: Sql, now: number = Date.now()): Promise<Record<string, unknown>> {
  const last = lastClosedSession(now, 15);
  const week = weekFrom(last);
  const out: Record<string, unknown> = { last, weekFrom: week };
  const part = async (id: string, work: () => Promise<unknown>) => {
    try {
      out[id] = await work();
    } catch (e) {
      out[id] = { error: e instanceof Error ? e.message.slice(0, 160) : "unknown" };
    }
  };
  const ages = (col: string) => `count(*)::int as n, count(*) filter (where ${col} >= '${last}'::date)::int as today, count(*) filter (where ${col} >= '${week}'::date)::int as week, min(${col})::text as oldest`;
  await part("scan", async () => (await sql.query(`select ${ages("d")} from (select symbol, max(day) as d from screen_days where day > '${last}'::date - 60 group by symbol) x`, []))[0]);
  await part("closesDaily", async () => (await sql.query(`select ${ages("d")} from (select symbol, max(day) as d from closes_daily where day > '${last}'::date - 60 group by symbol) x`, []))[0]);
  await part("dayQuotes", async () => {
    const [r] = await sql<{ day: string | null; n: number }>`select value->>'day' as day, (select count(*) from jsonb_object_keys(value->'rows'))::int as n from kv where key = 'day-quotes'`;
    return r ?? null;
  });
  await part("wideScan", async () => {
    const [r] = await sql<{ v: unknown }>`select value as v from kv where key = 'screen-wide'`;
    const v = r ? asJson<Record<string, unknown>>(r.v) : null;
    return v ? { day: v.day ?? null, total: v.total ?? null, asked: v.asked ?? null, measured: v.measured ?? null } : null;
  });
  await part("marketstackEod", async () => (await sql.query(`select ${ages("d")} from (select symbol, max(day) as d from marketstack_eod where day > '${last}'::date - 400 group by symbol) x`, []))[0]);
  await part("marketstackHistory", async () => (await sql.query(`select count(*)::int as n, count(*) filter (where last_day >= '${last}'::date)::int as today from marketstack_bars`, []))[0]);
  await part("universe", async () => await sql.query(`select venue, coalesce(price_source, 'none') as source, ${ages("price_day")} from universe_names where venue in ('listed', 'otc') and price is not null group by 1, 2 order by 1, 2`, []));
  // Why a US listing Yahoo reads daily is a session behind: asked after the last close, Yahoo's newest bar was older
  // (a name with no trade that day, or a bar not yet posted when it was asked), by venue and by hours after the close.
  await part("behind", async () => {
    const { sessionCloseMs } = await import("./nyse-calendar.ts");
    const close = new Date(sessionCloseMs(last) ?? Date.parse(`${last}T21:00:00Z`)).toISOString();
    return await sql.query(
      `select venue, count(*) filter (where price_day < '${last}'::date and read_at > '${close}'::timestamptz)::int as asked_after_close_older_bar,
         count(*) filter (where price_day < '${last}'::date and read_at > '${close}'::timestamptz and read_at < '${close}'::timestamptz + interval '3 hours')::int as within_3h,
         count(*) filter (where price_day = '${previousSession(last)}'::date)::int as previous_session
       from universe_names where venue in ('listed', 'otc') and price_source like 'yahoo%' group by venue order by venue`,
      [],
    );
  });
  await part("byDay", async () => await sql.query(`select venue, price_day::text as day, count(*)::int as n from universe_names where venue in ('listed', 'otc') and price is not null and price_day > '${last}'::date - 15 group by 1, 2 order by 1, 2 desc`, []));
  await part("universeBars", async () => (await sql.query(`select count(*)::int as n, count(*) filter (where n >= 64)::int as n64, count(*) filter (where n >= 210)::int as n210, count(*) filter (where vols >= 5)::int as vol5, count(*) filter (where last_day >= '${last}'::date)::int as today from universe_bars`, []))[0]);
  await part("screener", async () => (await readEveryState(sql)).counts);
  return out;
}
