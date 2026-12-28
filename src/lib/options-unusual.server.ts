// Options round 2 (2026-12-07): wider chain coverage, the per-stock options card, the unusual-trades detector and the
// round's forward records. Pure parts: options-card.ts, options-unusual.ts, options-tests.ts.
//
// NO NEW READER. Every chain comes from the options flow step's own Nasdaq reader (options-flow.server.ts: one request
// at a time, 1.1 s apart, inside that step's 25-second budget, its refusal records honoured and written). This file
// only (1) PLANS which extra symbols that reader asks for once the registered big-calls reads are done, and (2) takes
// every chain the reader got (register reads, page reads, and the extra ones) and stores what this round shows.
//
// WHAT IS ASKED, IN ORDER (after the big-calls register's own reads, never instead of them):
//   1. Hot names in market hours: a snapshot every SNAP_EVERY_MS (75 min) for at most HOT_MAX names: holdings, open
//      buying windows, the Explosive board, the newest Under $10 flags, then the options flow focus list.
//   2. Coverage rotation: every stock on the site's list with listed options (OCC's newest stored day), hot names
//      first, then the longest unread; at most ROTATION_DAILY_MAX extra reads a New York day.
// COVERAGE is counted per New York day in kv "options-coverage" (also the list's universe and each symbol's last read).
//
// STORAGE (DB-light; compact summaries, never whole chains kept):
//   kv "options-card:<SYM>"        one per stock, overwritten: the card, today's snapshots (volumes only), today's
//                                   unusual rows, the newest 20 days' compact volumes and open interest (contracts
//                                   with volume >= 50, at most 150 a day) for the trailing averages.
//   kv "options-unusual-day:<D>"   the day's unusual rows across stocks (the Options tab's one read); kept 7 days.
//   kv "options-coverage"          coverage per day (30 days), the universe, each symbol's last read.
//   kv "options-tests-tally"       the five tallies, rewritten by the grader.
//   estimates "options-card-day"   one per stock per session, from a read after that session's close (register entries
//                                   2026-12-07-options-ivrank/unusual-strikes/skew/gex-range-forward); also the IV
//                                   history the card's IV rank reads.
//   estimates "options-card-grade" one per session once graded: per-session aggregates only.
//   estimates "unusual-cluster-day" / "unusual-cluster-grade": the clusters test (2026-12-07-unusual-clusters-forward).
// Outcomes: Yahoo's spark feed through options-activity.server.ts (its refusal record "options-refusals" honoured).
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import { companyCatalysts, type CompanyRecord } from "./catalysts.ts";
import { isMarketOpen, newYorkNow, nextSession } from "./nyse-calendar.ts";
import { sessionReadDay, volumeDay, type NasdaqChain } from "./options-flow.ts";
import { buildCard, cardDay, CARD_VERSION, type CardDay, type OptionsCard, type StrikeOi } from "./options-card.ts";
import { clustersOf, CLUSTER_TEST, ownBaseRate, ownJumpRate, snapOf, topBoughtCallClusters, UNUSUAL_VERSION, unusualRows, type Cluster, type ClusterOutcome, type HistDay, type Snap, type UnusualRow } from "./options-unusual.ts";
import { TEST_IDS, gradeCardDay, tallyClusters, tallyGex, tallyIvRank, tallySkew, tallyStrikes, type CardGradeDay, type CardOutcome, type CardRow } from "./options-tests.ts";

export const CARD_PREFIX = "options-card:";
export const UDAY_PREFIX = "options-unusual-day:";
export const COVERAGE_KEY = "options-coverage";
export const TALLY_KEY = "options-tests-tally";
export const CARD_DAY_KIND = "options-card-day";
export const CARD_GRADE_KIND = "options-card-grade";
export const CLUSTER_DAY_KIND = "unusual-cluster-day";
export const CLUSTER_GRADE_KIND = "unusual-cluster-grade";
export const SNAP_EVERY_MS = 75 * 60_000;
export const HOT_MAX = 30;
export const ROTATION_DAILY_MAX = 900;
/** Compact history: contracts with at least this volume, at most this many a day, this many days. */
const HIST_MIN_VOL = 50;
const HIST_MAX_CONTRACTS = 150;
const HIST_DAYS = 20;
const MAX_SNAPS = 7;
/** The day aggregate keeps at most this many rows (best scores) and this many excluded rows. */
const DAY_ROWS = 300;
const DAY_EXCLUDED = 100;
const ETF_LIST = ["SPY", "QQQ", "IWM"];
const SYMBOL = /^[A-Z]{1,5}(\.[A-Z])?$/;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

// ------------------------------------------------------------------ stored shapes

export type CardStore = {
  v: 1;
  symbol: string;
  day: string;
  readAt: string;
  spot: number;
  card: OptionsCard;
  snaps: Snap[];
  rows: UnusualRow[];
  /** Yesterday's rows, kept for the asset panel's "earlier" list. */
  prevRows: UnusualRow[];
  prevDay: string | null;
  hist: HistDay[];
  today: HistDay;
  /** The newest finished day's open interest by strike and skew (the card's day-on-day comparisons). */
  prevOi: StrikeOi[] | null;
  prevOiDay: string | null;
  prevSkew: number | null;
  /** The volume day a card-day row was written for (after that session's close). */
  wroteDay: string | null;
  /**
   * The volume day's own open interest by strike and skew, from reads made on that day or that evening only. A read
   * early the next morning (before the open, after OCC's overnight update) already shows the NEXT day's open interest,
   * so it updates the card on screen but never this baseline (absent on stores written before it existed).
   */
  dayOi?: StrikeOi[] | null;
  daySkew?: number | null;
};

export type DayAgg = { day: string; at: string; rows: UnusualRow[]; excluded: UnusualRow[]; symbols: number; reads: number };
export type Coverage = { at: string; universeDay: string | null; universe: string[]; last: Record<string, string>; days: Array<{ day: string; read: number; extra: number; hot: number }> };

// ------------------------------------------------------------------ the universe and the hot list

let namesMemo: Promise<Map<string, { n: string; sec: string }>> | null = null;
export function stockMeta(): Promise<Map<string, { n: string; sec: string }>> {
  namesMemo ??= import("./cheap-universe-data.ts").then(({ cheapUniverse }) => new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), { n: m.n, sec: m.sec }] as [string, { n: string; sec: string }])));
  return namesMemo;
}

/** The stocks on the site's list with listed options (OCC's newest stored day), plus the three index funds. */
async function universe(sql: Sql, cov: Coverage): Promise<Coverage> {
  const [newest] = await sql<{ slot: string | null }>`select max(slot) as slot from estimates where kind = 'options-day' and subject = 'occ'`;
  if (!newest?.slot || newest.slot === cov.universeDay) return cov;
  const [row] = await sql<{ keys: string[] | null }>`select array(select jsonb_object_keys(detail->'v')) as keys from estimates where kind = 'options-day' and subject = 'occ' and slot = ${newest.slot}`;
  const meta = await stockMeta();
  const list = [...new Set([...ETF_LIST, ...(row?.keys ?? []).map((s) => s.toUpperCase()).filter((s) => meta.has(s))])].filter((s) => SYMBOL.test(s)).sort();
  return { ...cov, universeDay: newest.slot, universe: list };
}

/** Names the site lists as hot now, in priority order: holdings, open buying windows, Explosive board, Under $10, extra. */
export async function hotNames(sql: Sql, extra: string[] = []): Promise<string[]> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${["model-portfolio", "buying-windows", "explosive-board"]}::text[])`.catch(() => [] as Array<{ key: string; value: unknown }>);
  const get = <T,>(k: string): T | null => {
    const r = rows.find((x) => x.key === k);
    return r ? asJson<T>(r.value) : null;
  };
  const held = (get<{ holdings?: Array<{ symbol?: string }> }>("model-portfolio")?.holdings ?? []).map((h) => String(h.symbol ?? ""));
  const windows = (get<{ legs?: Array<{ symbol?: string; closedOn?: string | null }> }>("buying-windows")?.legs ?? []).filter((l) => !l.closedOn).map((l) => String(l.symbol ?? ""));
  const board = (get<{ rows?: Array<{ s?: string }> }>("explosive-board")?.rows ?? []).map((r) => String(r.s ?? ""));
  let cheap: string[] = [];
  try {
    const got = await sql<{ subject: string }>`select subject from estimates where kind in ('cheap-a', 'cheap-b') and slot = (select max(slot) from estimates where kind in ('cheap-a', 'cheap-b')) order by subject limit 20`;
    cheap = got.map((r) => r.subject);
  } catch {
    cheap = [];
  }
  return [...new Set([...held, ...windows, ...board, ...cheap, ...extra].map((s) => s.trim().toUpperCase()))].filter((s) => SYMBOL.test(s));
}

export type ExtraTask = { symbol: string; kind: "snapshot" | "rotation" };

/** Pure: which extra chains to ask for, in order. `readToday` = symbols with a read today; `snapAt` = last snapshot ms. */
export function planExtra(p: { open: boolean; nowMs: number; hot: string[]; universe: string[]; last: Record<string, string>; vDay: string; snapAt: Record<string, number>; extraToday: number; done: Set<string> }): ExtraTask[] {
  const out: ExtraTask[] = [];
  const seen = new Set(p.done);
  if (p.open) {
    for (const s of [...ETF_LIST, ...p.hot].slice(0, HOT_MAX)) {
      if (seen.has(s)) continue;
      const at = p.snapAt[s];
      if (at == null || p.nowMs - at >= SNAP_EVERY_MS) {
        out.push({ symbol: s, kind: "snapshot" });
        seen.add(s);
      }
    }
  }
  if (p.extraToday >= ROTATION_DAILY_MAX) return out;
  const hotSet = new Set(p.hot);
  const inUniverse = new Set(p.universe);
  const todo = [...new Set([...p.hot.filter((s) => inUniverse.has(s)), ...p.universe])].filter((s) => !seen.has(s) && p.last[s] !== p.vDay);
  todo.sort((a, b) => Number(hotSet.has(b)) - Number(hotSet.has(a)) || (p.last[a] ?? "").localeCompare(p.last[b] ?? "") || a.localeCompare(b));
  for (const s of todo.slice(0, Math.max(0, ROTATION_DAILY_MAX - p.extraToday))) out.push({ symbol: s, kind: "rotation" });
  return out;
}

/** The extra tasks for this pass of the options flow step (it reads them after its own). */
export async function extraTasks(sql: Sql, now: Date, done: Set<string>, extra: string[] = []): Promise<ExtraTask[]> {
  const nowMs = now.getTime();
  let cov = (await kvGet<Coverage>(sql, COVERAGE_KEY)) ?? { at: now.toISOString(), universeDay: null, universe: [], last: {}, days: [] };
  try {
    const before = cov.universeDay;
    cov = await universe(sql, cov);
    if (cov.universeDay !== before) await kvSet(sql, COVERAGE_KEY, cov);
  } catch {
    /* the universe stays as it was */
  }
  const vDay = volumeDay(nowMs);
  const open = isMarketOpen(nowMs);
  const hot = (await hotNames(sql, extra)).slice(0, 200);
  let snapAt: Record<string, number> = {};
  if (open) {
    const keys = [...ETF_LIST, ...hot].slice(0, HOT_MAX).map((s) => `${CARD_PREFIX}${s}`);
    const rows = await sql<{ key: string; snap: string | null; day: string | null }>`select key, value->>'day' as day, (value->'snaps'->-1)->>'at' as snap from kv where key = any(${keys}::text[])`;
    snapAt = Object.fromEntries(rows.filter((r) => r.day === vDay && r.snap).map((r) => [r.key.slice(CARD_PREFIX.length), Date.parse(r.snap!)]));
  }
  const extraToday = cov.days.find((d) => d.day === vDay)?.extra ?? 0;
  return planExtra({ open, nowMs, hot, universe: cov.universe, last: cov.last, vDay, snapAt, extraToday, done });
}

// ------------------------------------------------------------------ taking the chains

type Events = Map<string, { earnings: { date: string; timing: string | null } | null; exDividend: string | null }>;

/** Each stock's next earnings date and next ex-dividend date from its catalysts row (else the earnings card). */
async function eventsOf(sql: Sql, symbols: string[], today: string): Promise<Events> {
  const out: Events = new Map();
  if (!symbols.length) return out;
  const keys = symbols.flatMap((s) => [`catalysts:${s}`, `earnings-outlook:${s}`]);
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`.catch(() => [] as Array<{ key: string; value: unknown }>);
  for (const s of symbols) {
    const rec = asJson<CompanyRecord | null>(rows.find((r) => r.key === `catalysts:${s}`)?.value ?? null);
    const outlook = asJson<{ next?: { date?: string; timing?: string | null } | null } | null>(rows.find((r) => r.key === `earnings-outlook:${s}`)?.value ?? null);
    const list = rec && typeof rec === "object" ? companyCatalysts(rec, today, 120) : [];
    const e = list.filter((c) => c.kind === "earnings").sort((a, b) => a.date.localeCompare(b.date))[0];
    const ex = list.filter((c) => c.kind === "ex-dividend").sort((a, b) => a.date.localeCompare(b.date))[0];
    const earnings = e ? { date: e.date, timing: e.time } : outlook?.next?.date && /^\d{4}-\d{2}-\d{2}$/.test(outlook.next.date) && outlook.next.date >= today ? { date: outlook.next.date, timing: outlook.next.timing ?? null } : null;
    out.set(s, { earnings, exDividend: ex?.date ?? null });
  }
  return out;
}

/** The newest IV readings stored for each stock (newest first), for its IV rank. */
async function ivHistories(sql: Sql, symbols: string[], before: string): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (!symbols.length) return out;
  const rows = await sql<{ subject: string; quoted: number | null }>`select subject, quoted from estimates where kind = ${CARD_DAY_KIND} and subject = any(${symbols}::text[]) and slot < ${before} and quoted is not null order by slot desc limit ${symbols.length * 260}`;
  for (const r of rows) out.set(r.subject, [...(out.get(r.subject) ?? []), Number(r.quoted)]);
  for (const [k, v] of out) out.set(k, v.slice(0, 252));
  return out;
}

/** Compact day history: contracts with volume >= HIST_MIN_VOL, busiest first, at most HIST_MAX_CONTRACTS. */
export function histDayOf(chain: NasdaqChain, day: string): HistDay {
  const busy = chain.contracts.filter((c) => c.volume >= HIST_MIN_VOL).sort((a, b) => b.volume - a.volume || (a.id < b.id ? -1 : 1)).slice(0, HIST_MAX_CONTRACTS);
  return { day, vol: Object.fromEntries(busy.map((c) => [c.id, c.volume])), oi: Object.fromEntries(busy.filter((c) => c.openInterest != null).map((c) => [c.id, c.openInterest as number])) };
}

const sessionsAfter = (day: string, n: number) => {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
};

/** Rolls a stored card over to a new volume day: yesterday's final figures become history. Pure. */
export function rollOver(store: CardStore, vDay: string): CardStore {
  if (store.day === vDay) return store;
  const hist = [...store.hist.filter((h) => h.day < store.day), store.today].slice(-HIST_DAYS);
  return { ...store, day: vDay, snaps: [], prevRows: store.rows, prevDay: store.day, rows: [], hist, prevOi: store.dayOi ?? store.card.oiByStrike, prevOiDay: store.day, prevSkew: store.dayOi ? (store.daySkew ?? null) : (store.card.skew?.skew ?? null), dayOi: null, daySkew: null };
}

/** A read on a later New York day than its volume day, from 05:00 (before the open): open interest is already the next day's. */
export function isNextMorning(nyDay: string, nyMinute: number, vDay: string): boolean {
  return nyDay > vDay && nyMinute >= 5 * 60;
}

export type TakenChain = { symbol: string; chain: NasdaqChain; kind: string };

/**
 * Takes the chains one pass of the options flow step read: updates each stock's card and unusual rows, the day
 * aggregate, the coverage count, and writes the session's card-day rows (from a read after the close only). Returns a
 * short note.
 */
export async function takeChains(sql: Sql, got: TakenChain[], now: Date = new Date()): Promise<string> {
  if (!got.length) return "";
  const nowMs = now.getTime();
  const at = now.toISOString();
  const vDay = volumeDay(nowMs);
  const finalDay = sessionReadDay(nowMs);
  const ny = newYorkNow(nowMs);
  const late = isNextMorning(ny.day, ny.minute, vDay);
  const symbols = [...new Set(got.map((g) => g.symbol))];
  const stored = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${symbols.map((s) => `${CARD_PREFIX}${s}`)}::text[])`;
  const stores = new Map(stored.map((r) => [r.key.slice(CARD_PREFIX.length), asJson<CardStore>(r.value)]));
  const events = await eventsOf(sql, symbols, vDay);
  const ivs = await ivHistories(sql, symbols, vDay);
  const aggKey = `${UDAY_PREFIX}${vDay}`;
  const agg: DayAgg = (await kvGet<DayAgg>(sql, aggKey)) ?? { day: vDay, at, rows: [], excluded: [], symbols: 0, reads: 0 };
  let cardRows = 0;
  let unusual = 0;
  for (const g of got) {
    const chain = g.chain;
    const ev = events.get(g.symbol) ?? { earnings: null, exDividend: null };
    let store = stores.get(g.symbol) ?? null;
    if (store && store.v !== 1) store = null;
    if (store) store = rollOver(store, vDay);
    const prev = store?.snaps[store.snaps.length - 1] ?? null;
    const prevMinute = prev ? (() => {
      const p = newYorkNow(Date.parse(prev.at));
      return p.day === ny.day ? p.minute : null;
    })() : null;
    const hist = store?.hist ?? [];
    const rows = unusualRows(chain.contracts, { symbol: g.symbol, spot: chain.spot, today: vDay, at, nyMinute: ny.minute, prev, prevMinute, hist, earnings: ev.earnings, exDividend: ev.exDividend });
    unusual += rows.length;
    const card = buildCard({ chain, today: vDay, ivHistory: ivs.get(g.symbol) ?? [], prevOi: store?.prevOi ?? null, prevOiDay: store?.prevOiDay ?? null, prevSkew: store?.prevSkew ?? null, earnings: ev.earnings });
    const next: CardStore = {
      v: 1,
      symbol: g.symbol,
      day: vDay,
      readAt: at,
      spot: chain.spot,
      card,
      snaps: [...(store?.snaps ?? []), snapOf(chain.contracts, at)].slice(-MAX_SNAPS),
      rows: [...(store?.rows ?? []), ...rows].sort((a, b) => b.score - a.score).slice(0, 40),
      prevRows: store?.prevRows ?? [],
      prevDay: store?.prevDay ?? null,
      hist,
      // The day's compact history keeps the open interest its own day showed; a next-morning read keeps the volumes only.
      today: late ? (store?.today.day === vDay ? store.today : { ...histDayOf(chain, vDay), oi: {} }) : histDayOf(chain, vDay),
      prevOi: store?.prevOi ?? null,
      prevOiDay: store?.prevOiDay ?? null,
      prevSkew: store?.prevSkew ?? null,
      wroteDay: store?.wroteDay ?? null,
      dayOi: late ? (store?.dayOi ?? null) : card.oiByStrike,
      daySkew: late ? (store?.daySkew ?? null) : (card.skew?.skew ?? null),
    };
    // A card-day row for the session, from the first read after its close (register entries of this round).
    if (finalDay && finalDay === vDay && next.wroteDay !== vDay && vDay >= "2026-12-07") {
      const due = `${sessionsAfter(vDay, 22)}T22:00:00.000Z`;
      const detail: CardDay & { v: string; at: string } = { ...cardDay(card), v: CARD_VERSION, at };
      const ins = await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${CARD_DAY_KIND}, ${g.symbol}, ${vDay}, ${due}::timestamptz, ${card.iv30}, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
      cardRows += ins.length;
      next.wroteDay = vDay;
    }
    await kvSet(sql, `${CARD_PREFIX}${g.symbol}`, next);
    stores.set(g.symbol, next);
    // The day aggregate: this stock's rows replace its earlier ones of the same window and are merged by score.
    const keep = (r: UnusualRow) => !(r.symbol === g.symbol && r.to === at);
    agg.rows = [...agg.rows.filter(keep), ...rows.filter((r) => !r.excluded)].sort((a, b) => b.score - a.score || b.premium - a.premium).slice(0, DAY_ROWS);
    agg.excluded = [...agg.excluded.filter(keep), ...rows.filter((r) => r.excluded)].sort((a, b) => b.premium - a.premium).slice(0, DAY_EXCLUDED);
  }
  agg.reads += got.length;
  agg.symbols = new Set([...agg.rows, ...agg.excluded].map((r) => r.symbol)).size;
  agg.at = at;
  await kvSet(sql, aggKey, agg);
  await sql`delete from kv where key like ${`${UDAY_PREFIX}%`} and at < now() - interval '7 days'`;
  // Coverage.
  const cov = (await kvGet<Coverage>(sql, COVERAGE_KEY)) ?? { at, universeDay: null, universe: [], last: {}, days: [] };
  let day = cov.days.find((d) => d.day === vDay);
  if (!day) cov.days.push((day = { day: vDay, read: 0, extra: 0, hot: 0 }));
  for (const g of got) {
    if (cov.last[g.symbol] !== vDay) day.read++;
    cov.last[g.symbol] = vDay;
    if (g.kind === "rotation" || g.kind === "snapshot") day.extra++;
    if (g.kind === "snapshot") day.hot++;
  }
  cov.days = cov.days.sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-30);
  cov.at = at;
  await kvSet(sql, COVERAGE_KEY, cov);
  // The chain explorer's compact chains and the unusual feed's archive (options round 3); failure-silent.
  const ex = await import("./options-explorer.server.ts")
    .then(async (m) => {
      const kept = await m.storeExplorerChains(sql, got, now);
      const archived = await m.archiveUnusual(sql, vDay);
      return `${kept ? `${kept} explorer chains` : ""}${archived ? `${kept ? ", " : ""}${archived} days archived` : ""}`;
    })
    .catch(() => "");
  // The clusters test's daily list, once, after 22:30 UTC on the session's day.
  const cl = await writeClusterDay(sql, now).catch(() => "");
  return `options cards ${got.length}${unusual ? `, ${unusual} unusual prints` : ""}${cardRows ? `, ${cardRows} card rows` : ""}${cl ? `, ${cl}` : ""}${ex ? `, ${ex}` : ""}`;
}

/** Writes session D's top bought-side call clusters once, from the first pass at or after 22:30 UTC on D. */
export async function writeClusterDay(sql: Sql, now: Date): Promise<string> {
  const d = sessionReadDay(now.getTime());
  if (!d || d < "2026-12-07") return "";
  if (now.toISOString() < `${d}T${CLUSTER_TEST.writeAfterUtc}:00.000Z`) return "";
  const [have] = await sql<{ id: number }>`select id from estimates where kind = ${CLUSTER_DAY_KIND} and subject = 'all' and slot = ${d}`;
  if (have) return "";
  const agg = await kvGet<DayAgg>(sql, `${UDAY_PREFIX}${d}`);
  const top = topBoughtCallClusters(clustersOf(agg?.rows ?? []), CLUSTER_TEST.topN);
  const due = `${sessionsAfter(d, 22)}T22:00:00.000Z`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${CLUSTER_DAY_KIND}, ${"all"}, ${d}, ${due}::timestamptz, ${top.length}::float8, ${JSON.stringify({ day: d, version: UNUSUAL_VERSION, writtenAt: now.toISOString(), top, readSymbols: agg?.symbols ?? 0, reads: agg?.reads ?? 0 })}::jsonb) on conflict (kind, subject, slot) do nothing`;
  return `cluster list for ${d} (${top.length})`;
}

// ------------------------------------------------------------------ grading

type SeriesLike = { days: string[]; closes: number[] };

/** Returns from the close of the session after D (r1, r5, r20), realised vol over those 20 sessions, and D's next-day move. Pure. */
export function outcomeOf(s: SeriesLike | undefined, day: string): CardOutcome | null {
  if (!s) return null;
  const i = s.days.indexOf(day);
  if (i < 0) return null;
  const e = i + 1;
  const ret = (h: number) => (e + h < s.days.length && s.closes[e] > 0 && s.closes[e + h] > 0 ? s.closes[e + h] / s.closes[e] - 1 : null);
  let rv20: number | null = null;
  if (e + 20 < s.days.length) {
    const lr: number[] = [];
    for (let k = e + 1; k <= e + 20; k++) lr.push(Math.log(s.closes[k] / s.closes[k - 1]));
    const m = lr.reduce((a, b) => a + b, 0) / lr.length;
    rv20 = Math.sqrt((lr.reduce((a, b) => a + (b - m) ** 2, 0) / (lr.length - 1)) * 252);
  }
  return { r1: ret(1), r5: ret(5), r20: ret(20), rv20, abs1: e < s.days.length && s.closes[i] > 0 ? Math.abs(s.closes[e] / s.closes[i] - 1) : null };
}

/** Grades the oldest due session of the card rows and of the cluster list (one each per pass), then rewrites the tallies. */
export async function gradeOptionsCards(sql: Sql, opts: { now?: Date; budgetMs?: number } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const oa = await import("./options-activity.server.ts");
  const refused = await oa.refusals(sql);
  if (refused["query1.finance.yahoo.com"]) return "options cards grading: query1.finance.yahoo.com refused, not asked again";
  const notes: string[] = [];
  const iso = now.toISOString();
  const [due] = await sql<{ slot: string }>`select slot from estimates where kind = ${CARD_DAY_KIND} and graded_at is null and due_at < ${iso}::timestamptz order by slot limit 1`;
  try {
    if (due) {
      const rows = await sql<{ subject: string; detail: unknown }>`select subject, detail from estimates where kind = ${CARD_DAY_KIND} and slot = ${due.slot} and graded_at is null`;
      const series = await oa.sparkSeries([...new Set(rows.map((r) => r.subject.replace(/\./g, "-")))], "6mo");
      const out = new Map<string, CardOutcome>();
      for (const r of rows) {
        const o = outcomeOf(series.get(r.subject.replace(/\./g, "-")), due.slot);
        if (o) out.set(r.subject, o);
      }
      const have20 = [...out.values()].filter((o) => o.r20 != null).length;
      if (have20 < rows.length * 0.5 && now.getTime() - Date.parse(`${due.slot}T00:00:00Z`) < 50 * 86400_000) notes.push(`options cards: ${due.slot} waits for later closes`);
      else {
        const cardRowsIn: CardRow[] = rows.map((r) => {
          const d = asJson<CardDay>(r.detail);
          return { symbol: r.subject, ivr: d.ivr, iv: d.iv, skc: d.skc, ucs: d.ucs ?? 0, gex: d.gex };
        });
        const g = gradeCardDay(due.slot, cardRowsIn, out);
        await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at) values (${CARD_GRADE_KIND}, ${"all"}, ${due.slot}, ${iso}::timestamptz, ${g.n}::float8, ${JSON.stringify(g)}::jsonb, now()) on conflict (kind, subject, slot) do nothing`;
        await sql`update estimates set graded_at = now() where kind = ${CARD_DAY_KIND} and slot = ${due.slot} and graded_at is null`;
        notes.push(`options cards graded ${due.slot}: ${g.n} stocks`);
      }
    }
    const [cdue] = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${CLUSTER_DAY_KIND} and graded_at is null and due_at < ${iso}::timestamptz order by slot limit 1`;
    if (cdue) {
      const top = (asJson<{ top?: Cluster[] }>(cdue.detail).top ?? []).map((c) => c.symbol);
      const series = await oa.sparkSeries([...new Set(["SPY", ...top].map((s) => s.replace(/\./g, "-")))], "6mo");
      const spy = series.get("SPY");
      const events: ClusterOutcome[] = top.map((s) => {
        const ser = series.get(s.replace(/\./g, "-"));
        const o = outcomeOf(ser, cdue.slot);
        const so = outcomeOf(spy, cdue.slot);
        const pick = (x: CardOutcome | null) => ({ 1: x?.r1 ?? null, 5: x?.r5 ?? null, 20: x?.r20 ?? null });
        const own = (h: number) => (ser ? ownBaseRate(ser.days, ser.closes, cdue.slot, h) : null);
        return { symbol: s, r: pick(o), spy: pick(so), own: { 1: own(1), 5: own(5), 20: own(20) }, ownJump: ser ? { 1: ownJumpRate(ser.days, ser.closes, cdue.slot, 1), 5: ownJumpRate(ser.days, ser.closes, cdue.slot, 5), 20: ownJumpRate(ser.days, ser.closes, cdue.slot, 20) } : undefined };
      });
      // algo12: a pass whose price read brought no SPY graded the session empty for good; it waits, to 80 days after it.
      if (!spy && now.getTime() - Date.parse(`${cdue.slot}T00:00:00Z`) < 80 * 86_400_000) notes.push(`unusual clusters ${cdue.slot}: waits for prices`);
      else {
        await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at) values (${CLUSTER_GRADE_KIND}, ${"all"}, ${cdue.slot}, ${iso}::timestamptz, ${events.length}::float8, ${JSON.stringify({ day: cdue.slot, events })}::jsonb, now()) on conflict (kind, subject, slot) do nothing`;
        await sql`update estimates set graded_at = now() where id = ${cdue.id}`;
        notes.push(`unusual clusters graded ${cdue.slot}: ${events.length}`);
      }
    }
  } catch (error) {
    if (error instanceof oa.Refused) {
      await oa.noteRefusal(sql, error.host, error.status);
      return `options cards grading stopped: ${error.message}`;
    }
    throw error;
  }
  if (notes.some((n) => n.includes("graded")) || !(await kvGet(sql, TALLY_KEY))) await kvSet(sql, TALLY_KEY, await buildTallies(sql, now));
  return notes.length ? notes.join("; ") : "options cards grading: nothing due";
}

export type TestsTally = {
  at: string;
  ivRank: ReturnType<typeof tallyIvRank>;
  strikes: ReturnType<typeof tallyStrikes>;
  skew: ReturnType<typeof tallySkew>;
  gex: ReturnType<typeof tallyGex>;
  clusters: ReturnType<typeof tallyClusters>;
  written: { cardDays: number; clusterDays: number };
};

async function buildTallies(sql: Sql, now: Date): Promise<TestsTally> {
  const today = now.toISOString().slice(0, 10);
  const cg = await sql<{ detail: unknown }>`select detail from estimates where kind = ${CARD_GRADE_KIND} order by slot`;
  const kg = await sql<{ detail: unknown }>`select detail from estimates where kind = ${CLUSTER_GRADE_KIND} order by slot`;
  const counts = await sql<{ kind: string; n: number }>`select kind, count(distinct slot)::int as n from estimates where kind in (${CARD_DAY_KIND}, ${CLUSTER_DAY_KIND}) group by kind`;
  const days = cg.map((r) => asJson<CardGradeDay>(r.detail));
  // algo12: each of the five is judged once; its first verdict stands.
  const keep = <T extends { verdict: string }>(id: string, t: T) => keepVerdict(sql, id, t, (x) => x.verdict !== "collecting");
  const cdays = kg.map((r) => asJson<{ day: string; events: ClusterOutcome[] }>(r.detail));
  return {
    at: now.toISOString(),
    ivRank: await keep(TEST_IDS.ivRank, tallyIvRank(days, today)),
    strikes: await keep(TEST_IDS.strikes, tallyStrikes(days, today)),
    skew: await keep(TEST_IDS.skew, tallySkew(days, today)),
    gex: await keep(TEST_IDS.gex, tallyGex(days, today)),
    clusters: await keep(TEST_IDS.clusters, tallyClusters(cdays, today)),
    written: { cardDays: counts.find((c) => c.kind === CARD_DAY_KIND)?.n ?? 0, clusterDays: counts.find((c) => c.kind === CLUSTER_DAY_KIND)?.n ?? 0 },
  };
}

// ------------------------------------------------------------------ the page loaders

export type Chips = Record<string, string[]>;
export type UnusualView = {
  today: DayAgg | null;
  previous: DayAgg | null;
  clusters: Cluster[];
  chips: Chips;
  sectors: Record<string, string>;
  names: Record<string, string>;
  coverage: { days: Coverage["days"]; universe: number; universeDay: string | null };
  tally: TestsTally | null;
  index: Array<{ symbol: string; pcVolume: number | null; pcOi: number | null; iv30: number | null; gex: number | null; zeroGamma: number | null; spot: number; readAt: string; day: string }>;
};

/** Cross-link chips for the symbols shown: volume, news, squeeze watch, buying window, Explosive board. Store only. */
export async function chipsFor(sql: Sql, symbols: string[]): Promise<Chips> {
  const want = new Set(symbols);
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${["explosive-board", "squeeze-watch", "buying-windows"]}::text[])`.catch(() => [] as Array<{ key: string; value: unknown }>);
  const get = <T,>(k: string): T | null => {
    const r = rows.find((x) => x.key === k);
    return r ? asJson<T>(r.value) : null;
  };
  const out: Chips = {};
  const add = (s: string, c: string) => {
    if (!want.has(s)) return;
    if (!(out[s] ??= []).includes(c)) out[s].push(c);
  };
  for (const r of get<{ rows?: Array<{ s?: string; rvol?: number | null; parts?: number; media?: { n24?: number | null; usual24?: number | null } | null }> }>("explosive-board")?.rows ?? []) {
    const s = String(r.s ?? "").toUpperCase();
    add(s, `Explosive board (${r.parts ?? 0} of 3 parts)`);
    if (r.rvol != null && r.rvol >= 2) add(s, `Volume ${r.rvol.toFixed(1)}x usual`);
    if (r.media?.n24 != null && r.media.usual24 != null && r.media.n24 >= 2 * Math.max(r.media.usual24, 1)) add(s, "News busier than usual");
  }
  for (const r of get<{ rows?: Array<{ s?: string }> }>("squeeze-watch")?.rows ?? []) add(String(r.s ?? "").toUpperCase(), "Squeeze watch");
  for (const l of get<{ legs?: Array<{ symbol?: string; closedOn?: string | null }> }>("buying-windows")?.legs ?? []) if (!l.closedOn) add(String(l.symbol ?? "").toUpperCase(), "Buying window open");
  return out;
}

/** The Options tab's "Unusual options" view: one read of today's aggregate (and the previous one), plus chips. */
export async function loadUnusualView(sql: Sql, now: Date = new Date()): Promise<UnusualView> {
  const vDay = volumeDay(now.getTime());
  const aggs = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${`${UDAY_PREFIX}%`} order by key desc limit 2`;
  const list = aggs.map((r) => asJson<DayAgg>(r.value));
  const today = list.find((a) => a.day === vDay) ?? list[0] ?? null;
  const previous = list.find((a) => a !== today) ?? null;
  const cov = await kvGet<Coverage>(sql, COVERAGE_KEY);
  const tally = await kvGet<TestsTally>(sql, TALLY_KEY);
  const idx = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${ETF_LIST.map((s) => `${CARD_PREFIX}${s}`)}::text[])`;
  const symbols = [...new Set([...(today?.rows ?? []), ...(today?.excluded ?? [])].map((r) => r.symbol))];
  const meta = await stockMeta();
  return {
    today,
    previous,
    clusters: clustersOf(today?.rows ?? []).slice(0, 30),
    chips: await chipsFor(sql, symbols),
    sectors: Object.fromEntries(symbols.map((s) => [s, meta.get(s)?.sec ?? ""]).filter(([, v]) => v)),
    names: Object.fromEntries(symbols.map((s) => [s, meta.get(s)?.n ?? ""]).filter(([, v]) => v)),
    coverage: { days: cov?.days ?? [], universe: cov?.universe.length ?? 0, universeDay: cov?.universeDay ?? null },
    tally,
    index: idx
      .map((r) => asJson<CardStore>(r.value))
      .map((s) => ({ symbol: s.symbol, pcVolume: s.card.ratios.pcVolume, pcOi: s.card.ratios.pcOi, iv30: s.card.iv30, gex: s.card.gex?.total ?? null, zeroGamma: s.card.gex?.zeroGamma ?? null, spot: s.spot, readAt: s.readAt, day: s.day }))
      .sort((a, b) => ETF_LIST.indexOf(a.symbol) - ETF_LIST.indexOf(b.symbol)),
  };
}

export type StockCardView = { symbol: string; store: Omit<CardStore, "hist" | "snaps" | "today"> | null; chips: string[]; tally: TestsTally | null; note: string | null };

/** One stock's card and unusual rows (today's and the previous day's). Store only: the options flow card reads a missing chain. */
export async function loadStockCard(sql: Sql, symbolIn: string): Promise<StockCardView> {
  const symbol = symbolIn.trim().toUpperCase();
  if (!SYMBOL.test(symbol)) return { symbol, store: null, chips: [], tally: null, note: "Not a stock symbol this card reads." };
  const s = await kvGet<CardStore>(sql, `${CARD_PREFIX}${symbol}`);
  const tally = await kvGet<TestsTally>(sql, TALLY_KEY);
  const chips = (await chipsFor(sql, [symbol]))[symbol] ?? [];
  if (!s) return { symbol, store: null, chips, tally, note: "This stock's chain has not been read for the card yet; the collector reads every listed stock in turn, the busiest first." };
  const { hist: _h, snaps: _s, today: _t, ...rest } = s;
  void _h;
  void _s;
  void _t;
  return { symbol, store: rest, chips, tally, note: null };
}
