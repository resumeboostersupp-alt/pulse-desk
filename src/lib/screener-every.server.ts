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
import { subCentNote } from "./formulas2/ticks.ts";
import { SPIKE_FREE_SQL, SPIKE_OK_WITH } from "./formulas2/spikes.ts";
import { jumpWhy, newestJump } from "./ratings4/newest-jump.ts";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Sql } from "./db.ts";
import { readStrictDays } from "./buys6/shown.server.ts";
import { emptyLine, finishedDay, listDay, shownNames, strictNote, strictOn, type StrictDays } from "./buys6/shown.ts";
import { isPlaceholderClose, PLACEHOLDER_NOTE } from "./universe-wide.ts";
import { lastClosedSession, previousSession, sessionsBetween } from "./nyse-calendar.ts";
import { prevNoteText } from "./prev-close.ts";
import type { DayBar, Reading, VerdictCode } from "./signals/asset-signal.ts";
import {
  noZText, LEFT_OUT_TEXT, MOVE_AS_OF_SLACK, movesText, sessionMoves, LONG_RANGE, ORDER_SQL, RANGE52_SPAN_DAYS, readingText, shownRowsSql, SHORT_RANGE, addDay, bandOf, cleanEveryQuery, dollarVolume, exchangeOf, kindOf, leftOutReason, liquidityRead, measurePack, mergePack, normaliseSymbol, parseSparkSeries, shownRank, whereOf, withNewestRead, whyText, gapText,
  type Band, type EveryQuery, type ExchangeId, type Kind, type LeftOut, type Liquidity, type Pack,
} from "./screener-every.ts";
import { OUTSIDE_RECORD_NOTE, outsideRecord, sectorOfSic } from "./screener-scan.ts";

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
    return Array.isArray(p?.d) && Array.isArray(p?.c) ? { d: p.d, c: p.c, v: Array.isArray(p.v) ? p.v : p.d.map(() => null), ...(typeof p.ms === "number" && p.ms > 0 ? { ms: p.ms } : {}) } : null;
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
  let written = 0;
  for (let i = 0; i < list.length; i += 200) {
    const rows = await sql`
      insert into universe_bars (symbol, first_day, last_day, n, vols, body, long_read, reseed, updated_at)
      select r.symbol, r.f::date, r.l::date, r.n, r.vols, decode(r.b, 'base64'), r.lr::date, r.rs, now()
      from jsonb_to_recordset(${JSON.stringify(list.slice(i, i + 200))}::jsonb) as r(symbol text, f text, l text, n int, vols int, b text, lr text, rs boolean)
      on conflict (symbol) do update set first_day = excluded.first_day, last_day = excluded.last_day, n = excluded.n, vols = excluded.vols, body = excluded.body,
        long_read = excluded.long_read, reseed = excluded.reseed, updated_at = now()
      -- pipeline3 stage B (owner yes 2026-12-20, "123 and 4", item 4): a pack that came back the same is not rewritten.
      -- Every write replaced the whole compressed body (about 75 MB a day of dead versions); only a changed body,
      -- long-read day or reseed mark is written now, so updated_at is when the pack last changed.
      where (universe_bars.body, universe_bars.long_read, universe_bars.reseed) is distinct from (excluded.body, excluded.long_read, excluded.reseed)
      returning 1 as w`;
    written += rows.length;
  }
  return written;
}

/** Whether a read of this listing should ask the long range: never read long, or a split the pack has not seen. */
export const wantsLong = (p: StoredPack | undefined): boolean => !p || p.reseed || !p.longRead;

/**
 * The closes of one Yahoo answer into the packs of the US listings in the batch. `long`: the request asked LONG_RANGE.
 * Never throws: a pack that cannot be written is left as it was (the price read itself is not held back).
 */
export async function storeSparkPacks(sql: Sql, batch: ReadonlyArray<{ symbol: string; yahoo: string }>, json: unknown, have: Map<string, StoredPack>, long: boolean, target: string, written?: Set<string>): Promise<number> {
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
    const n = await writePacks(sql, out);
    if (written) for (const r of out) if (r.pack.d.length && (!long || r.longRead)) written.add(r.symbol);
    return n;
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
      const held: typeof out = [];
      for (const [s, [close, , vol]] of part) {
        const old = have.get(s);
        const at = old?.pack.d.indexOf(q.day!) ?? -1;
        if (old && at >= 0 && old.pack.v[at] != null) {
          held.push({ symbol: s, ...old }); // this session and its volume are already stored
          continue;
        }
        out.push({ symbol: s, pack: addDay(old?.pack ?? null, q.day!, close, fin(vol) ? vol : null), longRead: old?.longRead ?? null, reseed: old?.reseed ?? false });
      }
      // pipeline9: a session missing from a pack is filled from closes_daily (pipeline9/pack-holes.ts).
      const { fillPackHoles } = await import("./pipeline9/pack-holes.server.ts");
      const whole = await fillPackHoles(sql, [...out, ...held]);
      n += await writePacks(sql, whole.items.filter((x, k) => k < out.length || whole.filled.has(x.symbol)));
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
  /** audit31: the same three counts at the session before (or later): what the header says until `day` has prices. Absent on counts stored before it. */
  before?: { day: string; today: number; measuredToday: number; readToday: number };
  /** audit31: of the counts of the session before, how many are already at the newest close (countsShown). */
  newer?: { day: string; n: number };
  byExchange: Record<string, number>;
  byKind: Record<string, number>;
  bySource: Record<string, number>;
  /** stage B: rows with every figure on any close (z or the 5-session move), and with a BUY / NOT A BUY reading. */
  figures?: number;
  readAny?: number;
  /** US listings still waiting for their first year of closes from the seed lane, and the days that takes. */
  waiting?: number;
  etaDays?: number;
  /** screener4 S2: listings waiting for their two-year read, and the days until the last is asked. */
  deepWaiting?: number;
  deepEtaDays?: number;
  /** screener3: rows by sector (the filter's list), and how many rows carry each newer column (the coverage shown). */
  bySector?: Record<string, number>;
  /** screener4 S1: every row without a reading under one named reason, with the lines Data status shows. */
  whyNo?: import("./screener-scan.ts").WhyNoSummary & { text: string[] };
  columns?: { sector: number; range52: number; earnings: number; shorts: number; insiders: number; reason: number; asof: { sector: string | null; earnings: string | null; shorts: string | null; insiders: string | null } };
};
/**
 * audit31: the counts as a page says them. The lists stay on the finished close until the new one is checked
 * (buys6/shown.ts listDay), and the header stands on the same close: the counts of the newest session are said once the
 * lists are on it and it has prices; until then the session before keeps its own, a stock already at the new close
 * counted in. Nothing else in the counts depends on the session.
 */
export function countsShown<C extends EveryCounts | null>(c: C, listed: string): C {
  if (!c?.before || (c.day <= listed && c.today > 0)) return c;
  return { ...c, ...c.before, ...(c.today > 0 ? { newer: { day: c.day, n: c.today } } : {}) };
}
export type EveryState = {
  cursor: string; lapStartedAt: string | null; lapDoneAt: string | null; counts: EveryCounts | null; note: string | null; everySessions: number | null;
  /** stage B: the newest completeness reconciliation, and the first one ever run (the "before"). */
  recon?: Recon | null; reconFirst?: Recon | null;
  /** screener4 S4: the rows the lap before this one counted (Data status judges a shrinking build red). */
  prevRows?: number | null;
};
const newState = (): EveryState => ({ cursor: "", lapStartedAt: null, lapDoneAt: null, counts: null, note: null, everySessions: null, recon: null, reconFirst: null });

type UniRow = { symbol: string; name: string; mic: string; venue: "listed" | "otc"; price: number | null; prev_close: number | null; prev_note?: string | null; price_day: string | null; price_source: string | null };
export type BuildDeps = { now?: () => number; markets?: ReadonlyArray<{ s: string; n: string; cap: number; sec?: string; ind?: string }>; small?: ReadonlyArray<{ s: string; n: string; cap: number; sec?: string; ind?: string }>; listsBuiltAt?: string | null; directory?: ReadonlyArray<readonly [string, string, string, string, 0 | 1]>; gate?: { shown: boolean; every: number | null } };

type Ctx = {
  last: string;
  scan: Set<string>;
  caps: Map<string, { n: string; cap: number; sec: string; ind: string }>;
  /** screener3: the day the two stock lists (sector, industry, size) were built. */
  listsDay: string | null;
  /** The next earnings day after the close per symbol (kv catalysts-calendar), and the day the calendar was read. */
  earnings: { asof: string | null; next: Map<string, string> };
  /** Short interest: the newest report within 45 days per symbol. */
  shorts: Map<string, { dtc: number | null; day: string }>;
  /** Distinct insiders with an open-market purchase in the 90 days to the close, and the newest such trade. */
  insiders: Map<string, { n: number; day: string }>;
  /** screener4: companies whose SEC filing list the site has read (kv sec-form4:<SYMBOL>), with its SIC code and the day. */
  secRead: Map<string, { day: string; sic: string | null; sicText: string | null }>;
  dir: Map<string, { letter: string; code: string; etf: boolean; name: string }>;
  signals: { day: string | null; all: Record<string, [Reading, number, VerdictCode?]> };
  spikes: { day: string | null; ratio: Map<string, number> };
  /** formulas2: per symbol, the one-session spikes another store confirms (kv pipeline13-price-checks); every other is left out. */
  confirmedSpikes?: Record<string, string[]>;
  /** formulas2: per symbol, the sentence for two stored copies that disagree unsettled (pipeline13 copyNote). */
  uncertainCopies?: Record<string, string>;
  spy: DayBar[];
  gate: { shown: boolean; every: number | null };
};

async function context(sql: Sql, deps: BuildDeps, now: number): Promise<Ctx> {
  const last = lastClosedSession(now, 15);
  const [markets, small] = await Promise.all([
    deps.markets ?? (await import("./universe-data.ts")).universe.markets,
    deps.small ?? (await import("./cheap-universe-data.ts")).cheapUniverse.markets,
  ]);
  const caps = new Map<string, { n: string; cap: number; sec: string; ind: string }>();
  for (const m of [...small, ...markets]) caps.set(m.s, { n: m.n, cap: m.cap, sec: m.sec ?? "", ind: m.ind ?? "" });
  let listsDay = deps.listsBuiltAt ?? null;
  if (deps.listsBuiltAt === undefined) {
    try {
      const [a, b] = await Promise.all([import("./universe-data.ts"), import("./cheap-universe-data.ts")]);
      listsDay = [a.universe.builtAt, b.cheapUniverse.builtAt].filter(Boolean).sort()[0]?.slice(0, 10) ?? null;
    } catch {
      listsDay = null;
    }
  }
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
  const checks = await (await import("./pipeline13/price-checks.server.ts")).readPriceChecks(sql);
  const confirmedSpikes = checks?.spikesConfirmed ?? {};
  const { copyNote } = await import("./pipeline13/price-checks.ts");
  const uncertainCopies = Object.fromEntries(Object.values(checks?.copies ?? {}).filter((c) => c.verdict === "uncertain").map((c) => [c.symbol, copyNote(c)]));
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
    listsDay,
    ...(await eventStores(sql, last)),
    dir,
    signals: { day: sig?.day ?? null, all: sig?.all ?? {} },
    spikes: { day: sp?.day ?? null, ratio: new Map((sp?.rows ?? []).filter((r) => fin(r.volumeRatio)).map((r) => [r.symbol, r.volumeRatio!])) },
    confirmedSpikes,
    uncertainCopies,
    spy,
    gate,
  };
}

/** screener3: the earnings calendar, short interest and insider purchases, each read once a build call (store only). */
/** sig1: how old a Form 4 list read may be to say "none filed in the 90 days". */
export const INSIDER_READ_MAX_DAYS = 30;
const daysBefore = (d: string, n: number) => new Date(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
/** sig1: whether a Form 4 list read on `readDay` may say "none filed" for the row's close `closeDay`. */
export const insiderZeroOk = (readDay: string, closeDay: string | null): boolean => readDay >= daysBefore(closeDay ?? readDay, INSIDER_READ_MAX_DAYS);

async function eventStores(sql: Sql, last: string): Promise<Pick<Ctx, "earnings" | "shorts" | "insiders" | "secRead">> {
  const page = (x: string) => x.replace(/\./g, "-");
  const earnings: Ctx["earnings"] = { asof: null, next: new Map() };
  try {
    const cal = await kvGet<{ readAt?: string; days?: Record<string, { at?: string; ok?: boolean; rows?: Array<[string, ...unknown[]]> }> }>(sql, "catalysts-calendar");
    let asof: string | null = cal?.readAt ? cal.readAt.slice(0, 10) : null;
    for (const [day, d] of Object.entries(cal?.days ?? {}).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      if (day <= last || !d?.ok || !Array.isArray(d.rows)) continue;
      if (d.at && (!asof || d.at.slice(0, 10) > asof)) asof = d.at.slice(0, 10);
      for (const r of d.rows) if (typeof r?.[0] === "string" && !earnings.next.has(page(r[0]))) earnings.next.set(page(r[0]), day);
    }
    earnings.asof = asof;
  } catch {
    /* no calendar: the column stays empty */
  }
  const shorts: Ctx["shorts"] = new Map();
  try {
    for (const r of await sql<{ symbol: string; day: string; dtc: number | null }>`
      select distinct on (symbol) symbol, settle_date::text as day, days_to_cover as dtc from short_interest_reports
      where settle_date > ${last}::date - 45 and settle_date <= ${last}::date order by symbol, settle_date desc`) shorts.set(page(String(r.symbol)), { dtc: num(r.dtc), day: String(r.day).slice(0, 10) });
  } catch {
    /* no reports */
  }
  const insiders: Ctx["insiders"] = new Map();
  try {
    // sig1 (register 2026-12-23-sig1-insider-evidence-known-by-close): only purchases known by the close count.
    // earn3: two running records (Opportunities, Best buys) are written from this column, so it keeps the late reading of
    // the SEC's clock they were registered with: never early, at worst a session late (research/earn/round3.md section 4).
    const { lateAcceptedSql } = await import("./filings/clock.ts");
    const rows = await sql.query<{ symbol: string; owner: string | null; trade_day: unknown; filed: unknown; accepted_at: unknown; first_seen: unknown }>(`
      select t.symbol, t.owner, t.trade_day, t.filed, ${lateAcceptedSql("f")} as accepted_at, t.first_seen from insider_trades t left join sec_filings f on f.accession = t.accession
      where t.code = 'P' and coalesce(t.acquired, true) and t.trade_day > $1::date - 90 and t.trade_day <= $1::date`, [last]);
    const [{ knownSession }, { insidersKnownBy }] = await Promise.all([import("./ratings6/insider-grade.server.ts"), import("./sig1/insider-known.ts")]);
    const day = (v: unknown) => String(v instanceof Date ? v.toISOString() : v).slice(0, 10);
    const from = new Date(Date.parse(`${last}T00:00:00Z`) - 90 * 86_400_000).toISOString().slice(0, 10);
    const known = insidersKnownBy(rows.map((r) => ({ symbol: page(String(r.symbol)), owner: r.owner, tradeDay: day(r.trade_day), knownSession: knownSession(r.accepted_at, r.filed ?? r.trade_day, r.first_seen) })), last, from);
    for (const [s, v] of known) insiders.set(s, v);
  } catch {
    /* no filings */
  }
  // screener4: the companies the Form 4 reader has read the SEC's filing list of (so an empty insider cell can say "none
  // filed" rather than "not read yet"), with the SIC code that list states (the sector for a stock on neither list).
  const secRead: Ctx["secRead"] = new Map();
  try {
    for (const r of await sql<{ key: string; at: string | null; sic: string | null; txt: string | null; ok: boolean | null }>`
      select key, value->>'at' as at, value->>'sic' as sic, value->>'sicText' as txt, (value->>'ok')::boolean as ok from kv where key like 'sec-form4:%'`) {
      if (!r.ok || !r.at) continue;
      const at = Number(r.at);
      if (!Number.isFinite(at)) continue;
      secRead.set(page(String(r.key).slice("sec-form4:".length)), { day: new Date(at).toISOString().slice(0, 10), sic: r.sic ?? null, sicText: r.txt ?? null });
    }
  } catch {
    /* no kept filing lists */
  }
  return { earnings, shorts, insiders, secRead };
}

export type BuiltRow = {
  symbol: string; name: string; venue: "listed" | "otc"; exchange: ExchangeId; kind: Kind; cap: number | null; band: Band;
  close: number | null; day: string | null; source: string | null; ret1: number | null; ret5: number | null; ret20: number | null; z: number | null;
  rel_vol: number | null; dollar_vol: number | null; dv_basis: string | null; liquidity: Liquidity | null; high63: boolean | null; low63: boolean | null;
  verdict: number | null; reading: string | null; rank: number | null; bars: number; why: string | null; in_scan: boolean;
  /** screener3 columns, each with the day it is as of (migration 0345). */
  sector: string | null; industry: string | null; sector_asof: string | null; high52: boolean | null; range52: number | null;
  earnings_day: string | null; earnings_asof: string | null; si_dtc: number | null; si_day: string | null; insider_buys: number | null; insider_day: string | null; reason: string | null;
};

/**
 * One listing's row from what is stored. Null when the row has no close a page may show.
 * formulas2: a stock whose two stored Yahoo copies of the session disagree and cannot be settled (pipeline13's kept
 * census, GLTR 151.70 against 15.17 on 2026-12-18) shows its close with that sentence, and no move, range or rating.
 */
export function rowOf(u: UniRow, ctx: Ctx, pack: Pack | null, scanDay: { day: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; high63: boolean; low63: boolean; range52?: number | null; high52?: boolean | null; split?: ScanSplit | null } | null, msDollars: number | null): BuiltRow | null {
  const r = rowOfBase(u, ctx, pack, scanDay, msDollars);
  if (!r) return r;
  const note = ctx.uncertainCopies?.[u.symbol];
  if (note) return { ...r, ret1: null, ret5: null, ret20: null, z: null, range52: null, high52: null, high63: null, low63: null, verdict: null, reading: null, rank: null, why: [note, r.why].filter(Boolean).join(" ") };
  // formulas2: no percentage move between closes under a cent (formulas2/ticks.ts); the close and the rating stay.
  const close = r.close;
  if (close == null) return r;
  const start = (m: number | null) => (m == null || !(1 + m > 0) ? null : close / (1 + m));
  const tick = [r.ret1, r.ret5, r.ret20].map((m) => (m == null ? null : subCentNote(start(m), close)));
  if (!tick.some(Boolean)) return r;
  return { ...r, ret1: tick[0] ? null : r.ret1, ret5: tick[1] ? null : r.ret5, ret20: tick[2] ? null : r.ret20, z: tick[0] ? null : r.z, why: [tick.find(Boolean), r.why].filter(Boolean).join(" ") };
}

function rowOfBase(u: UniRow, ctx: Ctx, pack: Pack | null, scanDay: { day: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; high63: boolean; low63: boolean; range52?: number | null; high52?: boolean | null; split?: ScanSplit | null } | null, msDollars: number | null): BuiltRow | null {
  const hidden = u.price_source === "marketstack" && !ctx.gate.shown;
  const uDay = dayText(u.price_day);
  const d = ctx.dir.get(u.symbol);
  const capRow = ctx.caps.get(u.symbol);
  const cap = capRow && capRow.cap > 0 ? capRow.cap : null;
  const inScan = ctx.scan.has(u.symbol);
  const ev = (day: string | null) => {
    const e = ctx.earnings.next.get(u.symbol);
    const si = ctx.shorts.get(u.symbol);
    const ins = ctx.insiders.get(u.symbol);
    const sec = ctx.secRead.get(u.symbol);
    // screener4: a stock on neither list takes its sector from the SIC code its SEC filing list states, named as such.
    const sicSector = !capRow?.sec && sec?.sic ? sectorOfSic(sec.sic) : null;
    return {
      sector: capRow?.sec || sicSector || null,
      industry: capRow?.ind || (sicSector ? `${sec!.sicText ? `${sec!.sicText} ` : ""}(SEC SIC ${sec!.sic})` : null),
      sector_asof: capRow?.sec ? ctx.listsDay : sicSector ? sec!.day : null,
      earnings_day: e && (!day || e > day) ? e : null,
      // screener4: the calendar's day also when it lists no date for the row, so an empty cell reads "none on the calendar".
      earnings_asof: ctx.earnings.asof,
      si_dtc: si ? round(si.dtc, 2) : null, si_day: si?.day ?? null,
      // screener4: 0 when the company's Form 4 list was read and holds no open-market purchase in 90 days; null when never read.
      // sig1: 0 ("none filed") only from a Form 4 list read in the last 30 days; an older read cannot speak for the
      // 90 days to this close (the reader is view-driven: a page opened in August is not December's answer).
      insider_buys: ins?.n ?? (sec && insiderZeroOk(sec.day, day) ? 0 : null), insider_day: ins?.day ?? null,
    };
  };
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
  // sig7 (2026-12-24-sig7-scan-marketstack-liquidity): a $1B+ scan stock with no usable pack reading takes Marketstack's.
  const { dollars, basis: dvBasis, liquidity } = liquidityRead(dollarVolume(pack), msDollars, inScan);
  if (inScan && scanDay) {
    // The nightly scan's own row and the Signal card's own verdict for the same session.
    const sig = ctx.signals.day === scanDay.day ? ctx.signals.all[u.symbol] : undefined;
    const code = (sig?.[2] ?? null) as VerdictCode | null;
    const reading = (sig?.[0] ?? null) as Reading | null;
    const spike = ctx.spikes.day === scanDay.day ? ctx.spikes.ratio.get(u.symbol) : undefined;
    const fromPack = pack ? measurePack(pack, [], ctx.confirmedSpikes?.[u.symbol]) : null;
    // e2e2: one "Volume x usual" formula down the column (screener-every.ts relVolOf: 20 NYSE sessions, zero prints left
    // out, at least 15). The heavy-volume list's figure (volume.ts spikeAt: 20 stored bars, zeros counted) is used only
    // when the stock's own stored volumes cannot give one, so a scan row and a row outside the scan read alike.
    const packRel = fromPack?.day === scanDay.day ? fromPack.relVol : null;
    const relVol = fin(packRel) ? packRel : fin(spike) ? spike : null;
    // The stored rank already orders by the verdict; a thin BUY is moved under the liquid ones (display only).
    const rank = sig ? ((code === 1 || code === 2) && liquidity && liquidity !== "liquid" ? 3 + (sig[1] - 4) / 10 : sig[1]) : null;
    // signals1: the scan row counts its moves in stored bars (screens.ts metricsAt, which registered tests read and
    // which is left as it is); the page takes them from the same stock's stored closes counted in NYSE sessions
    // (sessionMoves) when those reach the scan's session, so a session missing from Yahoo's answer shows no day move
    // rather than a two-session one.
    // ratings2: most scan stocks' packs hold only the sessions added since 2026-12-20 (AAPL's: 1 close), so a move the
    // pack does not reach back for is the scan's own (the same session's). A pack that does reach back and lacks the
    // close holds the move back. A move neither gives is empty with its reason.
    const own = fromPack?.day === scanDay.day ? fromPack : null;
    // A recorded split (price_adjustments) inside a move's sessions: the pack still holds the closes before it on the old
    // shares, so the move is the scan store's on today's basis (screen_days_adj), else the scan's own.
    const split = scanDay.split ?? null;
    const adj = split ? sessionMoves(split.d, split.c) : null;
    const move = (k: 1 | 5 | 20, mine: number | null, scans: number | null): number | null => {
      if (split) {
        let from = scanDay.day;
        for (let i = 0; i < k + (k === 1 ? 0 : MOVE_AS_OF_SLACK); i++) from = previousSession(from);
        const shown = k === 1 ? adj!.ret1 : k === 5 ? adj!.ret5 : adj!.ret20;
        if (split.days.some((e) => e > from && e <= scanDay.day)) return shown != null ? round(shown) : fin(scans) ? scans : null;
      }
      if (own && mine != null) return round(mine);
      let back = scanDay.day;
      for (let i = 0; i < k; i++) back = previousSession(back);
      return own && pack!.d[0] <= back ? null : fin(scans) ? scans : null;
    };
    // ratings4: an unconfirmed jump of more than 3x on the session's close shows no move (the scan's own is the same bar).
    // A split recorded in the window (price_adjustments) is the second source that confirms such a bar (EMBJ's 4-for-1).
    const jumped = split ? null : own?.jump ?? null;
    const ret1 = jumped ? null : move(1, own?.ret1 ?? null, scanDay.ret1);
    const moves = jumped ? { ret1: null, ret5: null, ret20: null, z: null } : { ret1, ret5: move(5, own?.ret5 ?? null, scanDay.ret5), ret20: move(20, own?.ret20 ?? null, scanDay.ret20), z: ret1 == null ? null : scanDay.z };
    const unread = [ret1 == null && !own?.gap ? "day" : "", moves.ret5 == null ? "5-session" : "", moves.ret20 == null ? "20-session" : ""].filter(Boolean);
    const moveWhy = jumped ? jumpWhy(jumped) : [own?.gap ? gapText(own.gap, !!own.spikes?.includes(own.gap)) : "", movesText(unread)].filter(Boolean).join(" ");
    return {
      ...base, close: scanDay.close, day: scanDay.day, source: "scan", ...moves,
      rel_vol: round(relVol, 4), dollar_vol: round(dollars, 0), dv_basis: dvBasis, liquidity, high63: scanDay.high63, low63: scanDay.low63,
      verdict: code, reading, rank: round(rank, 6), bars: fromPack?.bars ?? 0,
      why: [moveWhy, whyText({ bars: 999, source: "scan", inScan: true, hasVerdict: code != null, hasZ: true })].filter(Boolean).join(" ") || null,
      ...ev(scanDay.day), range52: round(scanDay.range52 ?? null, 4), high52: scanDay.high52 ?? null, reason: null,
    };
  }
  if (hidden && !pack) return null;
  // The store's own read of the session wins over the history's earlier one (withNewestRead).
  const newest = u.price_source === "marketstack" ? { pack, moved: false } : withNewestRead(pack, uDay, u.price == null ? null : Number(u.price), u.prev_close == null ? null : Number(u.prev_close));
  const m = measurePack(newest.pack, ctx.spy, ctx.confirmedSpikes?.[u.symbol]);
  const close = !hidden && u.price != null ? Number(u.price) : m.close;
  const day = !hidden && uDay ? uDay : m.day;
  if (close == null || !(close > 0) || !day) return null;
  // audit15/sig2: a stored close of $0.001 or less is a source placeholder (universe-wide.ts PLACEHOLDER_CLOSE): the row
  // is kept, with no price, move, volume figure or reading, and says why (a real close after one is no 249,900% move).
  if (isPlaceholderClose(close) || isPlaceholderClose(m.close)) {
    return {
      ...base, close: null, day, source: u.price_source, ret1: null, ret5: null, ret20: null, z: null,
      rel_vol: null, dollar_vol: null, dv_basis: null, liquidity: null, high63: null, low63: null, verdict: null, reading: null, rank: null, bars: m.bars,
      why: PLACEHOLDER_NOTE, ...ev(day), range52: null, high52: null, reason: null,
    };
  }
  if (m.day && m.day >= day && !newest.moved) {
    const rank = shownRank(m.verdict, m.reading, m.score, liquidity);
    return {
      ...base, close: m.close, day: m.day, source: u.price_source ?? "yahoo-wide", ret1: round(m.ret1), ret5: round(m.ret5), ret20: round(m.ret20), z: round(m.z, 4),
      rel_vol: round(m.relVol, 4), dollar_vol: round(dollars, 0), dv_basis: dvBasis, liquidity, high63: m.high63, low63: m.low63,
      verdict: m.verdict, reading: m.reading, rank: round(rank, 6), bars: m.bars,
      why: [m.jump ? jumpWhy(m.jump) : whyText({ bars: m.bars, source: u.price_source, inScan: false, hasVerdict: m.verdict != null, hasZ: m.z != null || m.high63 != null, everySessions: ctx.gate.every, firstDay: pack?.d[0] ?? null, day: m.day }), m.gap ? gapText(m.gap, !!m.spikes?.includes(m.gap)) : null,
        // ratings2: a move that the number of stored closes would allow, and a missing session holds back.
        m.jump ? null : movesText([m.ret5 == null && m.bars > 5 ? "5-session" : "", m.ret20 == null && m.bars > 20 ? "20-session" : ""].filter(Boolean)),
        m.z == null && m.ret1 != null && m.high63 != null ? noZText(m.zMoves) : null].filter(Boolean).join(" ") || null,
      ...ev(m.day), range52: round(m.range52, 4), high52: m.high52, reason: m.reason && outsideRecord(pack) ? `${m.reason} ${OUTSIDE_RECORD_NOTE}` : m.reason,
    };
  }
  // The newest close is later than the stored history: its day move only, from the close before it when stored.
  const ret0 = u.prev_close && Number(u.prev_close) > 0 ? close / Number(u.prev_close) - 1 : null;
  // ratings4: a day move of more than 3x either way from the stored previous close is not shown (unconfirmed jump).
  const jumped = ret0 != null && newestJump([Number(u.prev_close), close]) != null;
  const ret1 = jumped ? null : ret0;
  const prevText = prevNoteText(u.prev_note);
  const dayWords = ret1 == null ? "no move is shown" : "only its day move is shown";
  return {
    ...base, close, day, source: u.price_source, ret1: round(ret1), ret5: null, ret20: null, z: null,
    rel_vol: null, dollar_vol: round(dollars, 0), dv_basis: dvBasis, liquidity, high63: null, low63: null, verdict: null, reading: null, rank: null, bars: m.bars,
    why: [jumped ? jumpWhy(close / Number(u.prev_close)) : null, newest.moved ? `The stored daily history is on another share basis (a split); ${ret1 == null ? "no move" : "only the day move"} is shown until it is read again.` : m.day ? `Daily history stops at ${m.day}; the newest close is later, so ${dayWords}.` : whyText({ bars: 0, source: u.price_source, inScan: false, hasVerdict: false, hasZ: false, everySessions: ctx.gate.every }), prevText].filter(Boolean).join(" "),
    ...ev(day), range52: null, high52: null, reason: null,
  };
}

const COLS = ["symbol", "name", "venue", "exchange", "kind", "cap", "band", "close", "day", "source", "ret1", "ret5", "ret20", "z", "rel_vol", "dollar_vol", "dv_basis", "liquidity", "high63", "low63", "verdict", "reading", "rank", "bars", "why", "in_scan",
  "sector", "industry", "sector_asof", "high52", "range52", "earnings_day", "earnings_asof", "si_dtc", "si_day", "insider_buys", "insider_day", "reason"] as const;
const TYPES: Record<(typeof COLS)[number], string> = {
  symbol: "text", name: "text", venue: "text", exchange: "text", kind: "text", cap: "float8", band: "text", close: "float8", day: "date", source: "text", ret1: "float8", ret5: "float8",
  ret20: "float8", z: "float8", rel_vol: "float8", dollar_vol: "float8", dv_basis: "text", liquidity: "text", high63: "boolean", low63: "boolean", verdict: "smallint", reading: "text",
  rank: "float8", bars: "int", why: "text", in_scan: "boolean",
  sector: "text", industry: "text", sector_asof: "date", high52: "boolean", range52: "float8", earnings_day: "date", earnings_asof: "date", si_dtc: "float8", si_day: "date", insider_buys: "int", insider_day: "date", reason: "text",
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
export async function everyCounts(sql: Sql, last: string, deps: { mainScan?: ReadonlySet<string>; now?: number } = {}): Promise<EveryCounts> {
  const week = weekFrom(last), prior = previousSession(last);
  const backlog = async (): Promise<{ waiting?: number; etaDays?: number; deepWaiting?: number; deepEtaDays?: number }> => {
    try {
      const u = await import("./universe-wide.server.ts");
      const b = await u.seedBacklog(sql, { mainScan: deps.mainScan });
      // screener4 S2: the two-year read's list waits behind the seed lane, in the same daily ceiling.
      let deep: { deepWaiting?: number; deepEtaDays?: number } = {};
      try {
        const d = await import("./screener-scan.server.ts");
        const scan = deps.mainScan ? [...deps.mainScan] : (await import("./universe-data.ts")).universe.markets.map((m) => m.s);
        const n = await d.deepBacklog(sql, last, [...scan, ...(await d.readDeepDone(sql))]);
        deep = { deepWaiting: n, deepEtaDays: u.seedDays(b.waiting + n, b.dailyAsk) };
      } catch {
        /* no deep list */
      }
      return { waiting: b.waiting, etaDays: u.seedDays(b.waiting, b.dailyAsk), ...deep };
    } catch {
      return {};
    }
  };
  const [c] = await sql<Record<string, number>>`
    select count(*)::int as rows,
      count(*) filter (where day >= ${last}::date)::int as today,
      count(*) filter (where day >= ${week}::date)::int as week,
      count(*) filter (where day < ${week}::date or day is null)::int as older,
      count(*) filter (where day >= ${last}::date and (z is not null or ret5 is not null))::int as measured,
      count(*) filter (where day >= ${last}::date and verdict is not null)::int as read,
      count(*) filter (where day >= ${last}::date and verdict in (1, 2))::int as buy,
      count(*) filter (where day >= ${last}::date and verdict in (1, 2) and liquidity in ('thin', 'very-thin'))::int as thin_buy,
      count(*) filter (where day >= ${prior}::date)::int as p_today,
      count(*) filter (where day >= ${prior}::date and (z is not null or ret5 is not null))::int as p_measured,
      count(*) filter (where day >= ${prior}::date and verdict is not null)::int as p_read,
      count(*) filter (where z is not null or ret5 is not null)::int as figures,
      count(*) filter (where verdict is not null)::int as read_any,
      count(sector)::int as c_sector, count(range52)::int as c_range52, count(earnings_day)::int as c_earnings, count(si_dtc)::int as c_shorts,
      count(*) filter (where insider_buys > 0)::int as c_insiders, count(reason)::int as c_reason,
      max(sector_asof)::text as a_sector, max(earnings_asof)::text as a_earnings, max(si_day)::text as a_shorts, max(insider_day)::text as a_insiders
    from screener_rows`;
  const whyNo = async (): Promise<EveryCounts["whyNo"]> => {
    try {
      const [{ whyNoBreakdown }, { whyNoLines }] = await Promise.all([import("./screener-scan.server.ts"), import("./screener-scan.ts")]);
      const w = await whyNoBreakdown(sql, last, week, deps.now ?? Date.now());
      return { ...w, text: whyNoLines(w) };
    } catch {
      return undefined;
    }
  };
  const group = async (col: "exchange" | "kind" | "source" | "sector") =>
    Object.fromEntries((await sql.query<{ k: string; n: number }>(`select coalesce(${col}, '') as k, count(*)::int as n from screener_rows group by 1`, [])).map((r) => [r.k, Number(r.n)]));
  const out: EveryCounts = {
    day: last, rows: Number(c?.rows ?? 0), today: Number(c?.today ?? 0), week: Number(c?.week ?? 0), older: Number(c?.older ?? 0),
    measuredToday: Number(c?.measured ?? 0), readToday: Number(c?.read ?? 0), buyToday: Number(c?.buy ?? 0), thinBuyToday: Number(c?.thin_buy ?? 0),
    before: { day: prior, today: Number(c?.p_today ?? 0), measuredToday: Number(c?.p_measured ?? 0), readToday: Number(c?.p_read ?? 0) },
    byExchange: await group("exchange"), byKind: await group("kind"), bySource: await group("source"),
    figures: Number(c?.figures ?? 0), readAny: Number(c?.read_any ?? 0), ...(await backlog()),
    bySector: Object.fromEntries(Object.entries(await group("sector")).filter(([k]) => k)),
    ...(await (async () => {
      const w = await whyNo();
      return w ? { whyNo: w } : {};
    })()),
    columns: {
      sector: Number(c?.c_sector ?? 0), range52: Number(c?.c_range52 ?? 0), earnings: Number(c?.c_earnings ?? 0), shorts: Number(c?.c_shorts ?? 0), insiders: Number(c?.c_insiders ?? 0), reason: Number(c?.c_reason ?? 0),
      asof: { sector: (c?.a_sector as unknown as string) ?? null, earnings: (c?.a_earnings as unknown as string) ?? null, shorts: (c?.a_shorts as unknown as string) ?? null, insiders: (c?.a_insiders as unknown as string) ?? null },
    },
  };
  if (out.whyNo && out.deepWaiting) out.whyNo.text.push(`${out.deepWaiting.toLocaleString("en-US")} listings that trade on fewer sessions wait for their two-year read (the last asked in about ${out.deepEtaDays ?? 1} day${(out.deepEtaDays ?? 1) === 1 ? "" : "s"}, inside Yahoo's daily ceiling).`);
  return out;
}

/** The session four before `last`: "this week" is the last five sessions. */
export function weekFrom(last: string): string {
  let d = last;
  for (let i = 0; i < 4; i++) d = previousSession(d);
  return d;
}

type ScanDay = { symbol: string; day: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; high63: boolean; low63: boolean; range52: number | null; high52: boolean | null; split?: ScanSplit | null };
/** ratings2: a stock's recorded splits in the last SPLIT_LOOK_DAYS days and its scan closes on today's basis (screen_days_adj). */
export type ScanSplit = { days: string[]; d: string[]; c: number[] };
/** Calendar days that hold the 22 sessions a 20-session move may start from. */
const SPLIT_LOOK_DAYS = 40;
/** The nightly scan's newest row (within 14 days of `last`) for each of these symbols. */
export async function scanRowsOf(sql: Sql, symbols: readonly string[], last: string): Promise<ScanDay[]> {
  if (!symbols.length) return [];
  const from = new Date(Date.parse(`${last}T00:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10);
  const rows = await sql<{ symbol: string; day: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; high63: boolean; low63: boolean }>`
    select distinct on (symbol) symbol, day::text as day, close, ret1, ret5, ret20, z, high63, low63 from screen_days
    where symbol = any(${[...symbols]}::text[]) and day >= ${from}::date order by symbol, day desc`;
  // screener3: the 52-week range from the scan stocks' long closes (closes_daily x adj_factor): lowest and highest daily
  // close since `last` - 364 days, read only when the closes reach back RANGE52_SPAN_DAYS.
  const r52 = new Map<string, { range52: number | null; high52: boolean | null }>();
  try {
    // formulas2: the same one-session spike rule as a pack's range (formulas2/spikes.ts), so the two agree.
    for (const x of await sql.query<{ symbol: string; first: string; lo: number; hi: number; cl: number }>(
      `with ${SPIKE_OK_WITH},
      raw as (select symbol, day, close * adj_factor as close from closes_daily where symbol = any($1::text[]) and day > $2::date - 372 and day <= $2::date),
      x as ${SPIKE_FREE_SQL("raw")}
      select symbol, min(day)::text as first, min(close) filter (where day > $2::date - 364) as lo, max(close) filter (where day > $2::date - 364) as hi, (array_agg(close order by day desc))[1] as cl
      from x group by symbol`,
      [[...symbols], last],
    )) {
      const lo = num(x.lo);
      const hi = num(x.hi);
      const cl = num(x.cl);
      const spans = Date.parse(`${last}T00:00:00Z`) - Date.parse(`${String(x.first).slice(0, 10)}T00:00:00Z`) >= RANGE52_SPAN_DAYS * 86_400_000;
      if (spans && lo != null && hi != null && cl != null && hi > lo) r52.set(String(x.symbol), { range52: (cl - lo) / (hi - lo), high52: cl >= hi }); // a price that never moved has no range
    }
  } catch {
    /* no long closes: the range stays empty */
  }
  // ratings2: the recorded splits (price_adjustments, which pipeline7 fills from the two stored split lists) near the last
  // session, with those stocks' scan closes on today's basis. Usually none or a handful.
  const splits = new Map<string, ScanSplit>();
  for (const x of await sql<{ symbol: string; days: string[]; d: string[]; c: number[] }>`
    with e as (select symbol, array_agg(effective::text order by effective) as days from price_adjustments
      where symbol = any(${[...symbols]}::text[]) and effective > ${last}::date - ${SPLIT_LOOK_DAYS}::int and effective <= ${last}::date group by symbol)
    select e.symbol, e.days, array_agg(s.day::text order by s.day) as d, array_agg(s.close_adj order by s.day) as c
    from e join screen_days_adj s on s.symbol = e.symbol and s.day > ${last}::date - ${SPLIT_LOOK_DAYS}::int and s.day <= ${last}::date group by e.symbol, e.days`) {
    splits.set(String(x.symbol), { days: x.days.map(String), d: x.d.map(String), c: x.c.map(Number) });
  }
  return rows.map((r) => ({ symbol: String(r.symbol), day: String(r.day).slice(0, 10), close: Number(r.close), ret1: Number(r.ret1), ret5: Number(r.ret5), ret20: Number(r.ret20), z: num(r.z), high63: Boolean(r.high63), low63: Boolean(r.low63), range52: r52.get(String(r.symbol))?.range52 ?? null, high52: r52.get(String(r.symbol))?.high52 ?? null, split: splits.get(String(r.symbol)) ?? null }));
}

/** As many slices as the time allows, continuing from the stored cursor. */
export async function buildScreenerRows(sql: Sql, opts: { until: number; deps?: BuildDeps }): Promise<string> {
  const deps = opts.deps ?? {};
  const now = deps.now ?? Date.now;
  const s = await readEveryState(sql);
  const packsAdded = await addScanDays(sql);
  const ctx = await context(sql, deps, now());
  s.everySessions = ctx.gate.every;
  // screener4 S2: Marketstack's stored 15-year history into the packs (volumes; older closes for short packs), a
  // bounded slice a call while its lap runs. No request: the history is already stored.
  let msFill = "";
  if (opts.until - now() > 60_000) {
    try {
      msFill = await (await import("./screener-scan.server.ts")).fillFromMarketstack(sql, { until: Math.min(opts.until - 40_000, now() + 20_000), shown: ctx.gate.shown, now });
    } catch (e) {
      msFill = `; Marketstack's stored history not filled: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`;
    }
  }
  if (!s.cursor) s.lapStartedAt = new Date(now()).toISOString();
  // buys9: while the session is still being checked, a stock whose old BUY word fails at the new close is settled before
  // its row is written, so the pages agree in the middle of a lap too.
  const shownSoFar = await readStrictDays(sql), settling = (finishedDay(shownSoFar)?.day ?? ctx.last) < ctx.last;
  let seen = 0;
  let written = 0;
  let lap = false;
  while (opts.until - now() > FLOOR_MS) {
    const slice = await sql<UniRow>`
      select symbol, name, mic, venue, price, prev_close, prev_note, price_day::text as price_day, price_source from universe_names
      where venue in ('listed', 'otc') and price is not null and symbol > ${s.cursor} order by symbol limit ${SLICE}`;
    if (!slice.length) {
      lap = true;
      break;
    }
    const symbols = slice.map((r) => String(r.symbol));
    const scanSyms = symbols.filter((x) => ctx.scan.has(x));
    const [packs, scanRows, ms] = await Promise.all([
      readPacks(sql, symbols),
      scanRowsOf(sql, scanSyms, ctx.last),
      sql<{ symbol: string; dv: number | null }>`select symbol, dollar_volume as dv from marketstack_queue where symbol = any(${symbols.map((x) => x.replace(/-/g, "."))}::text[]) and dollar_volume is not null`.catch(() => []),
    ]);
    const scanBy = new Map(scanRows.map((r) => [r.symbol, r]));
    const msBy = new Map(ms.map((r) => [String(r.symbol).replace(/\./g, "-"), num(r.dv)]));
    const rows: BuiltRow[] = [];
    for (const u of slice) {
      const r = rowOf({ ...u, symbol: String(u.symbol), price: num(u.price), prev_close: num(u.prev_close) }, ctx, packs.get(String(u.symbol))?.pack ?? null, scanBy.get(String(u.symbol)) ?? null, msBy.get(String(u.symbol)) ?? null);
      if (r) rows.push(r);
    }
    if (settling) await (await import("./buys6/shown.server.ts")).settleBefore(sql, ctx.last, rows).catch(() => 0);
    written += await writeRows(sql, rows);
    seen += slice.length;
    s.cursor = symbols[symbols.length - 1];
  }
  let tail = "";
  const strictAnswer = async () => (await import("./buys6/shown.server.ts")).writeStrictDay(sql, ctx.last, now()).catch((e) => `; stricter BUYs not worked out: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`);
  // buys9: a call that ends before its lap does settles the stocks it has read.
  if (!lap) tail = await strictAnswer();
  if (lap) {
    const gone = await sql<{ symbol: string }>`
      delete from screener_rows s where coalesce(s.source, '') not like 'store:%'
        and not exists (select 1 from universe_names u where u.symbol = s.symbol and u.price is not null and u.venue in ('listed', 'otc')) returning s.symbol`;
    s.cursor = "";
    s.lapDoneAt = new Date(now()).toISOString();
    // stage B: every store's US symbols against the rows, at most every RECON_EVERY_MS and with time left in the call.
    let reconNote = "";
    const reconDue = !s.recon || s.recon.last !== ctx.last || now() - Date.parse(s.recon.at) >= RECON_EVERY_MS;
    if (reconDue && opts.until - now() > 30_000) {
      try {
        s.recon = await reconcileStores(sql, ctx, now());
        s.reconFirst ??= s.recon;
        reconNote = `; ${reconText(s.recon)}`;
      } catch (e) {
        reconNote = `; reconciliation not run: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`;
      }
    }
    s.prevRows = s.counts?.rows ?? null;
    s.counts = await everyCounts(sql, ctx.last, { mainScan: ctx.scan, now: now() });
    // screener4 S4: the session's BUYs, kept a session each, for "New BUY today" and "BUY dropped today".
    await (await import("./screener-scan.server.ts")).recordBuyDay(sql, ctx.last).catch(() => 0);
    // buys6: the session's shown stock BUYs (display only), worked out once a lap for every page.
    const strictTail = await strictAnswer();
    const c = s.counts;
    tail = `; lap done: ${c.rows.toLocaleString("en-US")} US listings with a price (${c.today.toLocaleString("en-US")} closed ${ctx.last}, ${c.measuredToday.toLocaleString("en-US")} measured, ${c.readToday.toLocaleString("en-US")} with a BUY / NOT A BUY reading, ${c.buyToday} BUY of which ${c.thinBuyToday} thinly traded)${gone.length ? `; ${gone.length} rows without a close removed` : ""}`;
    tail += reconNote + strictTail;
    tail += await writeForward(sql, ctx.last, now()).catch((e) => `; forward record not written: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`);
    tail += await (await import("./screener-opps.server.ts")).writeOpps(sql, ctx.last, now()).catch((e) => `; opportunities record not written: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`);
    // screener4 BEST: the Best buys report card (register 2026-12-21-screener4-best-buys-forward), once a session.
    tail += await (await import("./screener-best.server.ts")).writeBest(sql, ctx.last, now()).catch((e) => `; best buys record not written: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`);
    // proof1: each list of stocks as the pages show it, kept once a session (off until switched on). Last, and only with time left.
    if (opts.until - now() > 10_000) tail += await import("./proof1/keep.server.ts").then((m) => m.keepNote(sql, now())).catch((e) => `; picks as shown not kept: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`);
  }
  s.note = null;
  await kvPut(sql, STATE_KEY, s);
  return `screener every stock: ${seen.toLocaleString("en-US")} listings read, ${written.toLocaleString("en-US")} rows changed${packsAdded ? `, ${packsAdded.toLocaleString("en-US")} packs took the nightly scans' close and volume` : ""}${msFill}${tail}`;
}

// ------------------------------------------------------------------ completeness (screener2 stage B)

/** The stores the reconciliation reads, in the order a symbol's source is credited (the first holding its newest close). */
export const RECON_STORES = ["universe", "scan", "closesDaily", "dayQuotes", "wideScan", "marketstackEod", "marketstackHistory", "marketstackTickers", "pricePoints"] as const;
export type ReconStore = (typeof RECON_STORES)[number];
export const RECON_STORE_NAME: Record<ReconStore, string> = {
  universe: "every-stock store (universe_names)", scan: "nightly scan (screen_days)", closesDaily: "daily closes (closes_daily)", dayQuotes: "the scans' session closes (day-quotes)",
  wideScan: "wider scan (screen-wide)", marketstackEod: "Marketstack closes (marketstack_eod)", marketstackHistory: "Marketstack history packs (marketstack_bars)",
  marketstackTickers: "Marketstack directory with a stored close", pricePoints: "board prices (price_points)",
};
const MS_STORES: ReadonlySet<ReconStore> = new Set(["marketstackEod", "marketstackHistory", "marketstackTickers"]);
/** At most this often (the stores are read whole). */
export const RECON_EVERY_MS = 6 * 3600_000;

export type Recon = {
  at: string;
  last: string;
  /** Distinct US symbols the stores hold a price for (class shares normalised), not counting those left out. */
  held: number;
  /** Of them, in screener_rows before this reconciliation added any. */
  coveredBefore: number;
  /** Added by this reconciliation (rows with source "store:<id>"). */
  added: number;
  /** In screener_rows after it. */
  covered: number;
  /** Neither in the rows nor under a reason: must be 0 (the reconciliation's test). */
  unexplained: number;
  leftOut: Partial<Record<LeftOut, number>>;
  leftOutExamples: Partial<Record<LeftOut, string[]>>;
  byStore: Partial<Record<ReconStore, { symbols: number; missingBefore: number; added: number; leftOut: number; examples: string[]; error?: string }>>;
};

type Held = { raw: string; day: string | null; close: number | null; store: ReconStore; /** A Marketstack close (its display gate applies). */ ms: boolean };

/** Every store's US symbols with their newest close: one read each, a failed store noted and skipped. */
async function readStores(sql: Sql, last: string): Promise<{ by: Map<ReconStore, Map<string, Held>>; errors: Partial<Record<ReconStore, string>>; foreign: Set<string>; uni: Map<string, { venue: string; name: string; mic: string; price: number | null; prev: number | null }>; msUs: Map<string, { us: boolean; name: string; mic: string }> }> {
  const by = new Map<ReconStore, Map<string, Held>>();
  const errors: Partial<Record<ReconStore, string>> = {};
  const foreign = new Set<string>();
  const uni = new Map<string, { venue: string; name: string; mic: string; price: number | null; prev: number | null }>();
  const msUs = new Map<string, { us: boolean; name: string; mic: string }>();
  const from = new Date(Date.parse(`${last}T00:00:00Z`) - 400 * 86_400_000).toISOString().slice(0, 10);
  const put = (store: ReconStore, raw: string, day: unknown, close: unknown, ms = MS_STORES.has(store)) => {
    if (!raw) return;
    let m = by.get(store);
    if (!m) by.set(store, (m = new Map()));
    m.set(raw, { raw, day: dayText(day), close: num(close), store, ms });
  };
  const read = async (store: ReconStore, work: () => Promise<void>) => {
    try {
      await work();
    } catch (e) {
      errors[store] = e instanceof Error ? e.message.slice(0, 120) : "unknown";
    }
  };
  await read("universe", async () => {
    const rows = await sql<{ symbol: string; venue: string; name: string; mic: string; price: number | null; prev_close: number | null; price_day: string | null; price_source: string | null }>`
      select symbol, venue, name, mic, price, prev_close, price_day::text as price_day, price_source from universe_names`;
    for (const r of rows) {
      uni.set(String(r.symbol), { venue: String(r.venue), name: String(r.name ?? ""), mic: String(r.mic ?? ""), price: num(r.price), prev: num(r.prev_close) });
      if (r.venue === "foreign") foreign.add(String(r.symbol));
      if (r.price != null) put("universe", String(r.symbol), r.price_day, r.price, r.price_source === "marketstack");
    }
  });
  await read("marketstackTickers", async () => {
    const rows = await sql<{ symbol: string; us: boolean; name: string; mic: string }>`select symbol, bool_or(us) as us, max(name) as name, max(mic) as mic from marketstack_tickers group by symbol`;
    for (const r of rows) msUs.set(String(r.symbol), { us: Boolean(r.us), name: String(r.name ?? ""), mic: String(r.mic ?? "") });
  });
  await read("scan", async () => {
    for (const r of await sql<{ symbol: string; day: string; close: number }>`select distinct on (symbol) symbol, day::text as day, close from screen_days where day > ${from}::date order by symbol, day desc`) put("scan", String(r.symbol), r.day, r.close);
  });
  await read("closesDaily", async () => {
    for (const r of await sql<{ symbol: string; day: string; close: number }>`select distinct on (symbol) symbol, day::text as day, close from closes_daily where day > ${from}::date order by symbol, day desc`) put("closesDaily", String(r.symbol), r.day, r.close);
  });
  await read("dayQuotes", async () => {
    const q = await kvGet<{ day?: string; rows?: Record<string, [number, number | null, number | null]> }>(sql, "day-quotes");
    if (q?.day && q.rows) for (const [s, v] of Object.entries(q.rows)) if (Array.isArray(v) && v[0] > 0) put("dayQuotes", s, q.day, v[0]);
  });
  await read("wideScan", async () => {
    const w = await kvGet<{ day?: string; flagged?: Array<{ symbol: string; close: number }> }>(sql, "screen-wide");
    if (w?.day && Array.isArray(w.flagged)) for (const f of w.flagged) if (f?.symbol && f.close > 0) put("wideScan", String(f.symbol), w.day, f.close);
  });
  await read("marketstackEod", async () => {
    for (const r of await sql<{ symbol: string; day: string; close: number }>`select distinct on (symbol) symbol, day::text as day, close from marketstack_eod where day > ${from}::date order by symbol, day desc`) put("marketstackEod", String(r.symbol), r.day, r.close);
  });
  await read("marketstackHistory", async () => {
    const eod = by.get("marketstackEod");
    for (const r of await sql<{ symbol: string; day: string }>`select symbol, last_day::text as day from marketstack_bars`) {
      const e = eod?.get(String(r.symbol));
      put("marketstackHistory", String(r.symbol), e && e.day && e.day >= String(r.day) ? e.day : r.day, e && e.day && e.day >= String(r.day) ? e.close : null);
    }
  });
  // The directory "with a stored close": its listings that one of Marketstack's two stores holds.
  for (const [s, t] of msUs) {
    const h = by.get("marketstackEod")?.get(s) ?? by.get("marketstackHistory")?.get(s);
    if (h && t) put("marketstackTickers", s, h.day, h.close);
  }
  await read("pricePoints", async () => {
    for (const r of await sql<{ symbol: string; at: string; price: number }>`
      select distinct on (symbol) symbol, at::text as at, price from price_points where at > now() - interval '3 days' and kind in ('equity', 'fund') order by symbol, at desc`) put("pricePoints", String(r.symbol), String(r.at).slice(0, 10), r.price);
  });
  return { by, errors, foreign, uni, msUs };
}

const OTC_MICS = new Set(["OTCM", "PINX", "OOTC", "EXPM", "OTCQ", "OTCB", "PSGM", "XOTC"]);

/**
 * Every store's US symbols against screener_rows: the missing are added (their store's close, day and source
 * "store:<id>"), the rest counted under a named reason. Rows it added earlier and no longer finds missing are removed.
 */
export async function reconcileStores(sql: Sql, ctx: Ctx, now: number): Promise<Recon> {
  const { by, errors, foreign, uni, msUs } = await readStores(sql, ctx.last);
  const inRows = new Set((await sql<{ symbol: string }>`select symbol from screener_rows where coalesce(source, '') not like 'store:%'`).map((r) => String(r.symbol)));
  const byStore: Recon["byStore"] = {};
  const leftOut: Partial<Record<LeftOut, number>> = {};
  const leftOutExamples: Partial<Record<LeftOut, string[]>> = {};
  // Per symbol (normalised): its newest close across the stores and which stores hold it.
  const all = new Map<string, { best: Held; stores: Set<ReconStore>; foreign: boolean; raw: string; onlyMs: boolean }>();
  for (const store of RECON_STORES) {
    const m = by.get(store);
    const st = { symbols: 0, missingBefore: 0, added: 0, leftOut: 0, examples: [] as string[], ...(errors[store] ? { error: errors[store] } : {}) };
    byStore[store] = st;
    if (!m) continue;
    for (const h of m.values()) {
      const u = uni.get(h.raw);
      const msT = MS_STORES.has(store) ? msUs.get(h.raw) : undefined;
      const isForeign = (u?.venue === "foreign") || foreign.has(h.raw) || (msT != null && !msT.us);
      const sym = isForeign ? h.raw : normaliseSymbol(h.raw);
      const cur = all.get(sym);
      if (!cur) all.set(sym, { best: h, stores: new Set([store]), foreign: isForeign, raw: h.raw, onlyMs: h.ms });
      else {
        cur.stores.add(store);
        cur.onlyMs &&= h.ms;
        cur.foreign ||= isForeign;
        // The newest close; while Marketstack's closes are not shown, any other store's close before one of them.
        const better = !ctx.gate.shown && h.ms !== cur.best.ms ? !h.ms : (h.day ?? "") > (cur.best.day ?? "") && h.close != null;
        if (better) cur.best = h;
      }
    }
  }
  const missing: Array<{ sym: string; best: Held; venue: "listed" | "otc"; name: string; mic: string; prev: number | null }> = [];
  let held = 0;
  let coveredBefore = 0;
  for (const [sym, a] of all) {
    for (const store of a.stores) byStore[store]!.symbols++;
    if (inRows.has(sym)) {
      held++;
      coveredBefore++;
      continue;
    }
    const why = leftOutReason(sym, { foreign: a.foreign, newest: a.best.day, last: ctx.last, onlyMarketstack: a.onlyMs, shown: ctx.gate.shown, hasClose: a.best.close != null });
    if (why) {
      leftOut[why] = (leftOut[why] ?? 0) + 1;
      const ex = (leftOutExamples[why] ??= []);
      if (ex.length < 8) ex.push(sym);
      for (const store of a.stores) byStore[store]!.leftOut++;
      continue;
    }
    held++;
    for (const store of a.stores) {
      const st = byStore[store]!;
      st.missingBefore++;
      if (st.examples.length < 8) st.examples.push(sym);
    }
    const u = uni.get(sym) ?? uni.get(a.raw);
    const t = msUs.get(sym.replace(/-/g, ".")) ?? msUs.get(a.raw);
    const mic = u?.mic || t?.mic || "";
    const venue: "listed" | "otc" = u?.venue === "otc" || (!u && !ctx.dir.has(sym) && OTC_MICS.has(mic.toUpperCase())) ? "otc" : "listed";
    missing.push({ sym, best: a.best, venue, name: u?.name || t?.name || ctx.dir.get(sym)?.name || sym, mic, prev: a.best.store === "universe" ? (u?.prev ?? null) : null });
  }
  // The missing as rows: their packs when the every-stock store has one, else the store's close and its day.
  const packs = await readPacks(sql, missing.map((m) => m.sym)).catch(() => new Map<string, StoredPack>());
  // screener3: a $1B+ scan stock missing from the every-stock store (8 on 2026-12-20: AES, BNT, BOW, DSGR, DV, HZO, TECH,
  // VAL) is listed with the scan's own row for its newest session (moves, × usual move and the Signal card's BUY / NOT A
  // BUY), not a bare close.
  const scanMissing = missing.map((m) => m.sym).filter((x) => ctx.scan.has(x));
  const scanBy = new Map((await scanRowsOf(sql, scanMissing, ctx.last).catch(() => [])).map((r) => [r.symbol, r]));
  const rows: BuiltRow[] = [];
  for (const m of missing) {
    const r = rowOf(
      { symbol: m.sym, name: m.name, mic: m.mic, venue: m.venue, price: m.best.close, prev_close: m.prev, price_day: m.best.day, price_source: `store:${m.best.store}` },
      ctx, packs.get(m.sym)?.pack ?? null, scanBy.get(m.sym) ?? null, null,
    );
    if (r) {
      rows.push({ ...r, source: `store:${m.best.store}`, why: r.why ?? `Held only in the ${RECON_STORE_NAME[m.best.store]}; listed with that store's close.` });
      for (const store of all.get(m.sym)!.stores) byStore[store]!.added++;
    }
  }
  await (await import("./buys6/shown.server.ts")).settleBefore(sql, ctx.last, rows).catch(() => 0);
  await writeRows(sql, rows);
  const keep = rows.map((r) => r.symbol);
  await sql`delete from screener_rows where source like 'store:%' and symbol <> all(${keep}::text[])`;
  const nowRows = new Set((await sql<{ symbol: string }>`select symbol from screener_rows`).map((r) => String(r.symbol)));
  let covered = 0;
  for (const sym of all.keys()) if (nowRows.has(sym)) covered++;
  const unexplainedList = missing.filter((m) => !nowRows.has(m.sym)).map((m) => m.sym);
  if (unexplainedList.length) {
    // A row the build could not make (no close a page may show): counted, by name, never silently dropped.
    leftOutExamples["no-close"] = [...(leftOutExamples["no-close"] ?? []), ...unexplainedList.slice(0, 8)].slice(0, 8);
  }
  return {
    at: new Date(now).toISOString(), last: ctx.last, held, coveredBefore, added: rows.length, covered, unexplained: unexplainedList.length,
    leftOut, leftOutExamples, byStore,
  };
}

/** One plain line: "Screener covers N of N US symbols we hold a price for; K left out: reasons". */
export function reconText(r: Recon | null | undefined): string | null {
  if (!r) return null;
  const n = (x: number) => x.toLocaleString("en-US");
  const out = Object.entries(r.leftOut).filter(([, v]) => (v ?? 0) > 0).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  const k = out.reduce((s, [, v]) => s + (v ?? 0), 0);
  const reasons = out.map(([why, v]) => `${n(v ?? 0)} ${LEFT_OUT_TEXT[why as LeftOut]}`).join("; ");
  return `Screener covers ${n(r.covered)} of ${n(r.held)} US symbols we hold a price for${r.added ? ` (${n(r.coveredBefore)} before this check; ${n(r.added)} added from the other stores)` : ""}${r.unexplained ? `; ${n(r.unexplained)} could not be listed` : ""}; ${n(k)} left out${reasons ? `: ${reasons}` : ""}. Checked ${r.at.slice(0, 16).replace("T", " ")} UTC.`;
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
  // ratings2 (amendment 2026-12-21-ratings2-wide-unread-session): the row is written once, so a session the rule read
  // for under half the listings it could read (SPY's closes missing) waits for the next lap instead of being kept empty.
  const [{ recordReady }, { RULE }] = await Promise.all([import("./signals/today.server.ts"), import("./signals/asset-signal.ts")]);
  const [can] = await sql<{ n: number; read: number }>`select count(*)::int as n, count(verdict)::int as read from screener_rows
    where day = ${last}::date and not in_scan and kind in ('stock', 'adr') and bars >= ${RULE.minBars}`;
  if (!recordReady(Number(can?.read ?? 0), Number(can?.n ?? 0))) return `; forward record waits: the rule read ${can?.read ?? 0} of ${can?.n ?? 0} listings it could read on ${last} (under half), so the next lap tries again`;
  const read = await sql<{ symbol: string; name: string | null; reading: string; verdict: number; close: number; dollar_vol: number | null; liquidity: string | null }>`
    select symbol, name, reading, verdict, close, dollar_vol, liquidity from screener_rows
    where day = ${last}::date and not in_scan and verdict is not null and kind in ('stock', 'adr')
      -- screener4: a reading on more than a year of closes or on Marketstack's history is outside the registered data.
      and coalesce(reason, '') not like ${`%${OUTSIDE_RECORD_NOTE}%`} order by symbol`;
  // sig13 (2026-12-25-sig13-blank-check-trust-band): from the first session written with it, trust-band blank-check
  // listings are not read (any verdict), so they are in neither arm nor the placebo pool; the row lists them.
  const trust = (await import("./sig13/trust-band.ts")).leaveOutTrustBand(read.map((r) => ({ ...r, close: r.close == null ? null : Number(r.close) })));
  const rows = trust.kept;
  const list = rows.map((r) => [String(r.symbol), String(r.reading), Number(r.verdict), Number(r.close), r.dollar_vol == null ? null : Math.round(Number(r.dollar_vol)), r.liquidity ?? null]);
  const due = new Date(Date.parse(`${last}T21:00:00Z`) + 35 * 86_400_000).toISOString();
  const got = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${FORWARD_KIND}, ${"stocks"}, ${last}, ${due}::timestamptz, ${list.length}::float8, ${JSON.stringify({ registerId: FORWARD_ID, day: last, rule: "asset-signal.ts indicatorRule via screener-every.ts measurePack", columns: ["symbol", "reading", "verdict", "close", "dollarVol", "liquidity"], trustBand: trust.left, rows: list })}::jsonb)
    on conflict (kind, subject, slot) do nothing returning id`;
  return got.length ? `; forward record written (${list.length} names outside the scan${trust.left.length ? `, ${trust.left.length} trust-band blank-check listings left out` : ""})` : "";
}

// ------------------------------------------------------------------ the page

export type EveryRow = Omit<BuiltRow, "in_scan" | "rel_vol" | "dollar_vol" | "dv_basis"> & { inScan: boolean; relVol: number | null; dollarVol: number | null; dvBasis: string | null; behind: number | null; /** buys9: the session the BUY word is for, when it is not the row's own close. */ wordDay?: string | null };
/** The page's select list: date columns as text. */
const SELECT_SQL = COLS.map((c) => (TYPES[c] === "date" ? `${c}::text as ${c}` : c)).join(", ");
const dateOrNull = (x: unknown) => (x == null ? null : String(x).slice(0, 10));
/** One stored row as the page gets it. */
export function pageRow(r: Record<string, unknown>, last: string): EveryRow {
  const day = dayText(r.day);
  return {
    symbol: String(r.symbol), name: String(r.name ?? ""), venue: r.venue as "listed" | "otc", exchange: r.exchange as ExchangeId, kind: r.kind as Kind, cap: num(r.cap), band: r.band as Band,
    close: num(r.close), day, source: (r.source as string) ?? null, ret1: num(r.ret1), ret5: num(r.ret5), ret20: num(r.ret20), z: num(r.z),
    relVol: num(r.rel_vol), dollarVol: num(r.dollar_vol), dvBasis: (r.dv_basis as string) ?? null, liquidity: (r.liquidity as Liquidity) ?? null,
    high63: r.high63 == null ? null : Boolean(r.high63), low63: r.low63 == null ? null : Boolean(r.low63), verdict: num(r.verdict), reading: (r.reading as string) ?? null,
    rank: num(r.rank), bars: Number(r.bars ?? 0), why: (r.why as string) ?? null, inScan: Boolean(r.in_scan),
    behind: day ? (day >= last ? 0 : Math.max(0, sessionsBetween(day, last) - 1)) : null,
    sector: (r.sector as string) || null, industry: (r.industry as string) || null, sector_asof: dateOrNull(r.sector_asof), high52: r.high52 == null ? null : Boolean(r.high52), range52: num(r.range52),
    earnings_day: dateOrNull(r.earnings_day), earnings_asof: dateOrNull(r.earnings_asof), si_dtc: num(r.si_dtc), si_day: dateOrNull(r.si_day),
    insider_buys: r.insider_buys == null ? null : Number(r.insider_buys), insider_day: dateOrNull(r.insider_day), reason: (r.reason as string) ?? null, wordDay: dateOrNull(r.word_day),
  };
}
export type EveryPage = { rows: EveryRow[]; total: number; page: number; pages: number; pageSize: number; query: EveryQuery; last: string; weekFrom: string; counts: EveryCounts | null; lapDoneAt: string | null; everySessions: number | null;
  /** screener3: the BUY readings' forward record in one line (kv screener2-wide-record, kept by /api/jobs?screener=grade). */
  record: string | null;
  /** buys6: the session's shown stock BUYs and what the list says about them once; other listings keep the older rule. */
  strict: { buys: number; older: number; other: number; note: string; /** the words of an empty list of BUYs */ empty: string } };

const strictCounts = (days: StrictDays, last: string): EveryPage["strict"] => {
  const d = strictOn(days, last);
  return { buys: shownNames(days, last).length, older: d ? d.names.length + Object.keys(d.missed).length : 0, other: d?.other.length ?? 0, note: strictNote(days, last), empty: emptyLine(days, last) };
};

export async function everyStockPage(sql: Sql, input: Partial<Record<keyof EveryQuery, unknown>> | null | undefined, now: number = Date.now()): Promise<EveryPage> {
  const q = cleanEveryQuery(input);
  // buys9: until the newest close is checked the list is drawn on the last finished session, as every other list is.
  const days = await readStrictDays(sql), last = listDay(days, lastClosedSession(now, 15));
  const week = weekFrom(last);
  const [state, rec] = await Promise.all([readEveryState(sql), kvGet<import("./screener-forward.ts").LiveRecord>(sql, "screener2-wide-record")]);
  const { recordLine } = await import("./screener-forward.ts");
  const w = whereOf(q, last, week);
  // buys6: the rows as the pages draw them (the stricter stock BUY); the stored rows keep the indicator rule's codes.
  const shown = shownRowsSql(days, w.params.length + 1, COLS);
  const args = [...w.params, ...shown.params];
  const [{ n }] = await sql.query<{ n: number }>(`select count(*)::int as n from ${shown.sql} ${w.sql}`, args);
  const total = Number(n);
  const pages = Math.max(1, Math.ceil(total / q.pageSize));
  const page = Math.min(q.page, pages);
  const rows = await sql.query<Record<string, unknown>>(
    // tabs10: a searched symbol's own row comes first (a list's "screener" link asks for it by symbol).
    `select ${SELECT_SQL}, word_day from ${shown.sql} ${w.sql} order by ${q.q ? `(symbol = $${args.length + 1}) desc, ` : ""}${ORDER_SQL[q.sort]} limit ${q.pageSize} offset ${(page - 1) * q.pageSize}`,
    q.q ? [...args, q.q.toUpperCase()] : args,
  );
  return {
    rows: rows.map((r) => pageRow(r, last)),
    total, page, pages, pageSize: q.pageSize, query: q, last, weekFrom: week, counts: countsShown(state.counts, last), lapDoneAt: state.lapDoneAt, everySessions: state.everySessions,
    record: recordLine(rec), strict: strictCounts(days, last),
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
  await part("universeBars", async () => (await sql.query(`select count(*)::int as n, count(*) filter (where n >= 64)::int as n64, count(*) filter (where n >= 210)::int as n210, count(*) filter (where vols >= 5)::int as vol5, count(*) filter (where vols >= 1)::int as vol1, coalesce(max(vols), 0)::int as "volMax", count(*) filter (where vols >= 21)::int as vol21, count(*) filter (where last_day >= '${last}'::date)::int as today from universe_bars`, []))[0]);
  await part("screener", async () => (await readEveryState(sql)).counts);
  return out;
}

// ------------------------------------------------------------------ the CSV download (screener3)

/** At most this many rows a download (the first of the current order; the file says so when there are more). */
export const CSV_MAX = 5000;
const CSV_HEAD = ["symbol", "name", "exchange", "type", "size_band", "company_value_musd", "close", "close_day", "source", "day_move", "move_5d", "move_20d", "x_usual_move", "volume_x_usual", "dollars_a_day", "trading",
  "range_52w_position", "new_52w_high", "reading", "reason", "sector", "industry", "sector_asof", "next_earnings", "earnings_asof", "short_days_to_cover", "short_settle_day", "insider_buyers_90d", "insider_last_buy", "earnings_note", "insider_note", "reading_close_day"];
/** One CSV field: quoted when needed; a leading = + - @ is prefixed so a spreadsheet never runs it as a formula. */
export function csvField(x: unknown): string {
  if (x == null) return "";
  let t = typeof x === "number" ? (Number.isFinite(x) ? String(Math.round(x * 1e6) / 1e6) : "") : String(x);
  if (typeof x === "string" && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export async function everyStockCsv(sql: Sql, input: Partial<Record<keyof EveryQuery, unknown>> | null | undefined, now: number = Date.now()): Promise<{ csv: string; rows: number; total: number; file: string }> {
  const q = cleanEveryQuery(input);
  const days = await readStrictDays(sql), last = listDay(days, lastClosedSession(now, 15));
  const w = whereOf(q, last, weekFrom(last));
  const shown = shownRowsSql(days, w.params.length + 1, COLS);
  const args = [...w.params, ...shown.params];
  const [{ n }] = await sql.query<{ n: number }>(`select count(*)::int as n from ${shown.sql} ${w.sql}`, args);
  const rows = (await sql.query<Record<string, unknown>>(`select ${SELECT_SQL}, word_day from ${shown.sql} ${w.sql} order by ${ORDER_SQL[q.sort]} limit ${CSV_MAX}`, args)).map((r) => pageRow(r, last));
  const { REASON_WORDS } = await import("./signals/asset-signal.ts");
  const lines = [CSV_HEAD.join(",")];
  for (const r of rows) {
    lines.push([
      r.symbol, r.name, r.exchange, r.kind, r.band, r.cap, r.close, r.day, r.source, r.ret1, r.ret5, r.ret20, r.z, r.relVol, r.dollarVol, r.liquidity,
      r.range52, r.high52 == null ? null : r.high52 ? "yes" : "no", r.verdict == null ? null : readingText(r, REASON_WORDS).split(":")[0], readingText(r, REASON_WORDS).replace(/^[^:]*:\s*/, ""),
      r.sector, r.industry, r.sector_asof, r.earnings_day, r.earnings_asof, r.si_dtc, r.si_day, r.insider_buys, r.insider_day,
      // screener4: why an empty cell is empty.
      r.earnings_day ? null : r.earnings_asof ? `none on the earnings calendar read ${r.earnings_asof}` : "earnings calendar not read",
      r.insider_buys == null ? "Form 4 filings not read yet" : r.insider_buys === 0 ? "none filed in the 90 days (Form 4 list read)" : null,
      r.verdict == null ? null : r.wordDay ?? r.day,
    ].map(csvField).join(","));
  }
  const total = Number(n);
  if (total > rows.length) lines.push(csvField(`# first ${rows.length.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} rows in this order; narrow the filters for the rest`));
  return { csv: `${lines.join("\n")}\n`, rows: rows.length, total, file: `screener-${last}.csv` };
}
