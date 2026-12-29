// "What changed" on Today: the reads (rules in what-changed.ts) and the collector's "verdict snapshot" step.
// Store only: screen_days, estimates (kinds "confluence-day", "pick", "crowd"), congress_trades, kv. No outside host.
import { MIN_BET_MOVE, pairAt, sinceView, starredChanges, type SlotPair, type StarredRow, betChanges, changedHeadline, evidenceChanges, filingChanges, pickChanges, priceChanges, shortageChanges, testChanges, verdictFlips, FLIPS_KEPT, type ShortageLevelChange, type ConfluenceSnap, type CrowdMove, type FilingRow, type FlagRow, type PickSnapRow, type VerdictFlip, type VerdictSnapshot, type WhatChanged } from "./what-changed.ts";
import { CONFLUENCE_KIND } from "./evidence.ts";
import { boardOfAsset, ratingWords, type Board } from "./rating-words.ts";
import { readStrictDays } from "./buys6/shown.server.ts";
import { NOT_CHECKED, codeOn, type StrictDays } from "./buys6/shown.ts";
import { PICK_KIND, SECTIONS, type Section } from "./top-picks.ts";
import type { RegisterEntry } from "./test-ledger.ts";

/** The kinds of signals/today.server.ts (DAY_KIND) and signals/grade.server.ts (ASSETS_KIND); the test compares them. */
export const DAY_KIND = "signals1-day";
export const ASSETS_KIND = "signals1-assets-day";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const VERDICT_SNAPSHOT_KEY = "verdict-snapshot";
export const VERDICT_FLIPS_KEY = "verdict-flips";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));

type Rec = Record<string, unknown>;
/** Flags of one stored session beside another's; $1 the newer day, $2 the older. */
const FLAGS_SQL = `select a.symbol, a.ret1, a.surge, a.plunge, a.high63, a.low63, b.symbol as had, b.surge as psurge, b.plunge as pplunge, b.high63 as phigh63, b.low63 as plow63 from screen_days a left join screen_days b on b.symbol = a.symbol and b.day = $2::date where a.day = $1::date and (a.surge or a.plunge or a.high63 or a.low63)`;
/** Exchange prices of one written-down day beside another's; $1 the newer slot, $2 the older, $3 the smallest move. */
const MOVES_SQL = `select a.subject as ticker, a.quoted as now, b.quoted as prev, a.detail->>'group' as grp, a.detail->>'title' as title, a.detail->>'label' as label, (count(*) over ())::int as n from estimates a join estimates b on b.kind = 'crowd' and b.subject = a.subject and b.slot = $2 where a.kind = 'crowd' and a.slot = $1 and a.quoted is not null and b.quoted is not null and abs(a.quoted - b.quoted) >= $3::float8 order by abs(a.quoted - b.quoted) desc limit 200`;

/**
 * tabs29: the snapshots of the two growing lists (exchange prices, and each section of the pick lists) without reading
 * the lists. They used to be grouped by day over every row ever written, for each new visitor time. Now each list takes
 * two index steps: its newest day (estimates_kind_slot_prefix; the days are plain ISO text, so the index's byte order
 * is their order), and the day of the newest row already written at the look ($3; estimates_kind_made). A row's writing
 * time never changes and a day's rows are written after the day before's, so these are the two days the grouping named.
 * $1 the lists' kinds, $2 their pick sections (null for the exchange prices).
 */
const LISTS_SQL = `unnest($1::text[], $2::text[]) as l(kind, section)`;
const LIST_NAME = `case when l.section is null then l.kind else 'pick:' || l.section end as list`;
const OF_LIST = `e.kind = l.kind and (l.section is null or e.detail->>'section' = l.section)`;
export const NEWEST_SLOTS_SQL = `select ${LIST_NAME}, x.slot, (extract(epoch from x.made_at) * 1000)::bigint::text as made
  from ${LISTS_SQL} cross join lateral (
    (select e.slot, e.made_at from estimates e where ${OF_LIST} order by e.slot using ~>~ limit 1)
    union all
    (select e.slot, e.made_at from estimates e where ${OF_LIST} and e.made_at <= $3::timestamptz order by e.made_at desc limit 1)
  ) x`;
const SLOT_LISTS: readonly [string[], Array<string | null>] = [["crowd", ...SECTIONS.map(() => PICK_KIND)], [null, ...SECTIONS]];
/** A list's newest snapshot and the one before it, by the days alone. */
export const LAST_TWO_SLOTS_SQL = `select ${LIST_NAME}, a.slot as now, b.slot as prev
  from ${LISTS_SQL}
  cross join lateral (select e.slot from estimates e where ${OF_LIST} order by e.slot using ~>~ limit 1) a
  left join lateral (select e.slot from estimates e where ${OF_LIST} and e.slot ~<~ a.slot order by e.slot using ~>~ limit 1) b on true`;
/** The pick rows of the named snapshots: $2 "section|slot", $3 the slots alone (the index's part). */
const PICKS_SQL = `select e.subject, e.slot, e.detail->>'section' as section, (e.detail->>'rank')::int as rank, coalesce(e.detail->>'symbol', e.detail->>'title', e.detail->>'id') as label from estimates e where e.kind = $1 and e.slot = any($3::text[]) and (e.detail->>'section') || '|' || e.slot = any($2::text[])`;
const picksOf = (sql: Sql, pairs: ReadonlyArray<{ section: string; now: string | null; prev: string | null }>) => {
  const slots = pairs.flatMap((p) => [p.now, p.prev].filter((s): s is string => s != null).map((s) => ({ key: `${p.section}|${s}`, s })));
  return slots.length ? sql.query<Rec>(PICKS_SQL, [PICK_KIND, slots.map((x) => x.key), [...new Set(slots.map((x) => x.s))]]) : Promise.resolve([] as Rec[]);
};

/** How many stored rows each growing list holds (the timing read says it). */
export async function slotListRows(sql: Sql): Promise<Array<{ kind: string; rows: number; days: number }>> {
  const rows = await sql.query<{ kind: string; rows: number; days: number }>(`select kind, count(*)::int as rows, count(distinct slot)::int as days from estimates where kind = any($1::text[]) group by 1 order by 1`, [["crowd", PICK_KIND]]);
  return rows.map((r) => ({ kind: String(r.kind), rows: Number(r.rows), days: Number(r.days) }));
}

const flagRowsOf = (rows: readonly Rec[]): FlagRow[] => rows.map((r) => ({ symbol: String(r.symbol).toUpperCase(), ret1: num(r.ret1), now: { surge: !!r.surge, plunge: !!r.plunge, high63: !!r.high63, low63: !!r.low63 }, prev: r.had == null ? null : { surge: !!r.psurge, plunge: !!r.pplunge, high63: !!r.phigh63, low63: !!r.plow63 } }));
const snapOf = (r: { slot: string; rows: unknown } | undefined): ConfluenceSnap | null => (r ? { day: r.slot, rows: (asJson<Array<[string, string]>>(r.rows) ?? []).filter((x) => Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string") } : null);
const pickRowsOf = (rows: readonly Rec[]): PickSnapRow[] =>
  rows
    .filter((r) => r.section && Number.isFinite(Number(r.rank)))
    .map((r) => ({ section: String(r.section) as Section, slot: String(r.slot), key: String(r.subject).slice(String(r.section).length + 1), rank: Number(r.rank), label: String(r.label ?? r.subject).slice(0, 90) }));
const movesOf = (rows: readonly Rec[]): CrowdMove[] => rows.map((r) => ({ ticker: String(r.ticker), now: Number(r.now), prev: Number(r.prev), group: (r.grp as string | null) ?? null, title: (r.title as string | null) ?? null, label: (r.label as string | null) ?? null }));
const filingsOf = (rows: readonly Rec[]): FilingRow[] => rows.map((r) => ({ ticker: String(r.ticker), trades: Number(r.trades) || 0, members: Number(r.members) || 0, buys: Number(r.buys) || 0, sells: Number(r.sells) || 0, newest: (r.newest as string | null)?.slice(0, 10) ?? null }));

let cache: { at: number; value: WhatChanged } | null = null;
export const CACHE_MS = 10 * 60_000;

export async function whatChanged(sql: Sql, now = Date.now(), fresh = false): Promise<WhatChanged> {
  if (!fresh && cache && now - cache.at < CACHE_MS && now >= cache.at) return cache.value;
  const notes: string[] = [];
  const read = async <T,>(what: string, p: Promise<T>, d: T): Promise<T> => p.catch(() => (notes.push(`${what} could not be read.`), d));
  const days = await read("The nightly scan's sessions", sql.query<{ day: string }>(`select distinct day::text as day from screen_days order by day desc limit 2`), []);
  const day = days[0]?.day?.slice(0, 10) ?? null;
  const prevDay = days[1]?.day?.slice(0, 10) ?? null;
  const lastTwo = read("The written-down lists' days", sql.query<{ list: string; now: string; prev: string | null }>(LAST_TWO_SLOTS_SQL, [...SLOT_LISTS]), []);
  const [flags, conf, picks, crowdDays, filings, snap, flips, levelRows] = await Promise.all([
    day && prevDay
      ? read("The price flags", sql.query<Record<string, unknown>>(FLAGS_SQL, [day, prevDay]), [])
      : Promise.resolve([]),
    read("The evidence record", sql.query<{ slot: string; rows: unknown }>(`select slot, detail->'rows' as rows from estimates where kind = $1 and subject = 'stocks' order by slot desc limit 2`, [CONFLUENCE_KIND]), []),
    read("The written-down pick lists", lastTwo.then((l) => picksOf(sql, l.filter((x) => x.list.startsWith("pick:")).map((x) => ({ section: x.list.slice(5), now: x.now, prev: x.prev })))), []),
    lastTwo.then((l) => l.find((x) => x.list === "crowd") ?? null),
    prevDay
      ? read("House members' filings", sql.query<Record<string, unknown>>(`select upper(ticker) as ticker, count(*)::int as trades, count(distinct filer)::int as members, (count(*) filter (where tx = 'buy'))::int as buys, (count(*) filter (where tx in ('sell', 'partial sale')))::int as sells, max(filing_date)::text as newest from congress_trades where ticker is not null and filing_date > $1::date group by 1`, [prevDay]), [])
      : Promise.resolve([]),
    read("The verdict snapshot", sql.query<{ value: unknown }>(`select value from kv where key = $1`, [VERDICT_SNAPSHOT_KEY]), []),
    read("The verdict changes", sql.query<{ value: unknown }>(`select value from kv where key = $1`, [VERDICT_FLIPS_KEY]), []),
    read("The commodity supply levels", sql.query<{ value: unknown }>(`select value from kv where key = 'shortages:levels'`), []),
  ]);
  const crowdNow = crowdDays?.now ?? null;
  const crowdPrev = crowdDays?.prev ?? null;
  const moves = crowdNow && crowdPrev
    ? await read("The moves in exchange prices", sql.query<Record<string, unknown>>(MOVES_SQL, [crowdNow, crowdPrev, MIN_BET_MOVE]), [])
    : [];

  const flagRows = flagRowsOf(flags);
  const pickRows = pickRowsOf(picks);
  const crowd = movesOf(moves);
  const filed = filingsOf(filings);
  const kept = snap[0] ? asJson<VerdictSnapshot>(snap[0].value) : null;
  const flipList = flips[0] ? asJson<VerdictFlip[]>(flips[0].value) ?? [] : [];
  const levelStore = levelRows[0] ? asJson<{ changes?: ShortageLevelChange[] }>(levelRows[0].value) : null;
  const levelChangesKept = Array.isArray(levelStore?.changes) ? levelStore.changes.filter((c) => c && typeof c.id === "string" && typeof c.day === "string") : [];

  const groups = [evidenceChanges(snapOf(conf[0]), snapOf(conf[1])), priceChanges(flagRows, day, prevDay), pickChanges(pickRows), betChanges(crowd, crowdNow, crowdPrev, num(moves[0]?.n)), filingChanges(filed, prevDay), testChanges(Array.isArray(flipList) ? flipList : [], kept?.at ?? null, now), shortageChanges(levelChangesKept, now)];
  const value: WhatChanged = { at: new Date(now).toISOString(), day, prevDay, groups, headline: changedHeadline(groups, day, prevDay), notes };
  if (!notes.length) cache = { at: now, value };
  return value;
}

// ------------------------------------------------------------------ since the visitor's last look (tabs28)

/**
 * buys6: a starred stock's stored reading as the pages show it. A buy reading is a BUY only when that session's stored
 * answer names the stock; on a session whose answer is no longer kept it is not known, so nothing is said to have changed.
 */
function stockWord(symbol: string, r: string, day: string, strict: StrictDays): string | null {
  if (r !== "buy") return readingWord(r);
  const code = codeOn(symbol, day, strict);
  return code === NOT_CHECKED ? null : code === 2 ? readingWord("buy") : "watch";
}
/** What the site calls each stored reading (rating-words.ts), from the board of its own market. */
const readingWord = (r: string, board: Board = "stocks-indicator"): string => (r === "buy" ? ratingWords(board, "buy").word.toLowerCase() : r === "sell" ? ratingWords(board, "sell").word.toLowerCase() : r === "watch" ? "watch" : "no signal");

const sinceMemo = new Map<string, { at: number; value: Promise<WhatChanged> }>();
/** Looks are compared from the start of their ten minutes, so looks close together share one answer. */
const SINCE_STEP_MS = 10 * 60_000;
const SINCE_KEEP_MS = 5 * 60_000;

/**
 * The same comparisons as whatChanged, from the newest snapshot each list had already written at `sinceMs` to its
 * newest one now, plus the visitor's starred markets. Every figure is a stored row with its own day; a list that has
 * not been written again since then is named as unchanged. The time and the symbols are used for this answer only.
 */
export function changedSince(sql: Sql, sinceMs: number, starred: readonly string[], now = Date.now()): Promise<WhatChanged> {
  const since = Math.floor(sinceMs / SINCE_STEP_MS) * SINCE_STEP_MS;
  const symbols = [...new Set(starred.map((s) => s.toUpperCase()))].sort();
  const key = `${since}|${symbols.join(",")}`;
  const kept = sinceMemo.get(key);
  if (kept && now >= kept.at && now - kept.at < SINCE_KEEP_MS) return kept.value;
  const value = buildSince(sql, sinceMs, since, symbols, now);
  sinceMemo.set(key, { at: now, value });
  while (sinceMemo.size > 50) sinceMemo.delete(sinceMemo.keys().next().value as string);
  // An answer with a part that could not be read is not kept.
  value.then((v) => v.notes.length && sinceMemo.delete(key), () => sinceMemo.delete(key));
  return value;
}

async function buildSince(sql: Sql, asked: number, since: number, symbols: readonly string[], now: number): Promise<WhatChanged> {
  const notes: string[] = [];
  const read = async <T,>(what: string, p: Promise<T>, d: T): Promise<T> => p.catch(() => (notes.push(`${what} could not be read.`), d));
  const at = new Date(since).toISOString();
  type SlotRow = { list: string; slot: string; made: string };
  const [slotRows, growing, scans, flips, snap, levelRows, filings] = await Promise.all([
    // One row a day each: every one is read.
    read("The stored snapshots", sql.query<SlotRow>(`select kind as list, slot, (extract(epoch from made_at) * 1000)::bigint::text as made from estimates where kind = any($1::text[]) and subject in ('stocks', 'assets')`, [[CONFLUENCE_KIND, DAY_KIND, ASSETS_KIND]]), []),
    read("The written-down lists' days", sql.query<SlotRow>(NEWEST_SLOTS_SQL, [...SLOT_LISTS, at]), []),
    read("The nightly scan's sessions", sql.query<{ day: string }>(`select distinct day::text as day from screen_days order by day desc limit 60`), []),
    read("The verdict changes", sql.query<{ value: unknown }>(`select value from kv where key = $1`, [VERDICT_FLIPS_KEY]), []),
    read("The verdict snapshot", sql.query<{ value: unknown }>(`select value from kv where key = $1`, [VERDICT_SNAPSHOT_KEY]), []),
    read("The commodity supply levels", sql.query<{ value: unknown }>(`select value from kv where key = 'shortages:levels'`), []),
    // By when the site read each report, so a report filed before the look and read after it is not missed. The 60 days
    // keep out old reports read late.
    read("House members' filings", sql.query<Rec>(`select upper(t.ticker) as ticker, count(*)::int as trades, count(distinct t.filer)::int as members, (count(*) filter (where t.tx = 'buy'))::int as buys, (count(*) filter (where t.tx in ('sell', 'partial sale')))::int as sells, max(t.filing_date)::text as newest from congress_trades t join congress_filings f on f.doc_id = t.doc_id where t.ticker is not null and f.read_at > $1::timestamptz and t.filing_date > $1::timestamptz::date - 60 group by 1`, [at]), []),
  ]);
  const lists = new Map<string, Array<{ slot: string; madeAt: number }>>();
  for (const r of [...slotRows, ...growing]) lists.set(r.list, [...(lists.get(r.list) ?? []), { slot: r.slot, madeAt: Number(r.made) }]);
  const pair = (list: string): SlotPair => pairAt(lists.get(list) ?? [], since);
  const moved = (p: SlotPair) => p.now != null && p.prev != null && p.now !== p.prev;
  const conf = pair(CONFLUENCE_KIND);
  const crowdPair = pair("crowd");
  const stocks = pair(DAY_KIND);
  const assets = pair(ASSETS_KIND);
  // The scan keeps no time of its own; the evidence record of a session is written after that session's scan, so its
  // time says whether the scan could be seen at the look.
  const day = scans[0]?.day?.slice(0, 10) ?? null;
  const prevDay = conf.prev ? scans.map((d) => d.day.slice(0, 10)).find((d) => d <= conf.prev!) ?? null : null;
  const pickPairs = [...lists.keys()].filter((l) => l.startsWith("pick:")).map((l) => ({ section: l.slice(5), ...pair(l) })).filter(moved);
  const readings = async (kind: string, subject: string, p: SlotPair) =>
    p.now == null || !symbols.length
      ? []
      : sql.query<{ slot: string; row: unknown }>(
          `select e.slot, r as row from estimates e, jsonb_array_elements(e.detail->'rows') r where e.kind = $1 and e.subject = $2 and e.slot = any($3::text[]) and coalesce(r->>0, r->>'s') = any($4::text[])`,
          [kind, subject, [p.now, p.prev ?? p.now], symbols],
        );
  const [confRows, flags, picks, moves, stockRows, assetRows, closeRows] = await Promise.all([
    moved(conf) ? read("The evidence record", sql.query<{ slot: string; rows: unknown }>(`select slot, detail->'rows' as rows from estimates where kind = $1 and subject = 'stocks' and slot = any($2::text[])`, [CONFLUENCE_KIND, [conf.now, conf.prev]]), []) : Promise.resolve([]),
    day && prevDay && day !== prevDay ? read("The price flags", sql.query<Rec>(FLAGS_SQL, [day, prevDay]), []) : Promise.resolve([]),
    pickPairs.length
      ? read("The written-down pick lists", picksOf(sql, pickPairs), [])
      : Promise.resolve([]),
    moved(crowdPair) ? read("The moves in exchange prices", sql.query<Rec>(MOVES_SQL, [crowdPair.now, crowdPair.prev, MIN_BET_MOVE]), []) : Promise.resolve([]),
    read("Your starred stocks' readings", readings(DAY_KIND, "stocks", stocks), []),
    read("Your starred coins' and futures' readings", readings(ASSETS_KIND, "assets", assets), []),
    // Both closes on the newest share basis, so a split between the looks is not a move.
    symbols.length && moved(stocks) ? read("Your starred stocks' closes", sql.query<{ symbol: string; day: string; close: number }>(`select symbol, day::text as day, close * adj_factor as close from closes_daily where symbol = any($1::text[]) and day = any($2::date[])`, [symbols, [stocks.now, stocks.prev]]), []) : Promise.resolve([]),
  ]);

  const strict = stockRows.length ? await readStrictDays(sql) : [];
  const closeOf = new Map(closeRows.map((r) => [`${r.symbol}|${String(r.day).slice(0, 10)}`, Number(r.close)]));
  const starredRows: StarredRow[] = [];
  const collect = (rows: ReadonlyArray<{ slot: string; row: unknown }>, p: SlotPair, isStock: boolean) => {
    const by = new Map<string, { now?: { r: string; close: number | null; day: string }; prev?: { r: string; close: number | null; day: string } }>();
    for (const x of rows) {
      const v = asJson<unknown>(x.row);
      const o = v as { s?: unknown; r?: unknown; close?: unknown; day?: unknown };
      const symbol = String(Array.isArray(v) ? v[0] : o.s);
      // A future's stored close belongs to that day's contract, so two of them are not one price: its reading only.
      const close = isStock ? closeOf.get(`${symbol}|${x.slot}`) ?? null : symbol.endsWith("=F") ? null : num(o.close);
      const cell = { r: String(Array.isArray(v) ? v[1] : o.r), close, day: isStock ? x.slot : String(o.day ?? x.slot).slice(0, 10) };
      by.set(symbol, { ...by.get(symbol), ...(x.slot === p.now ? { now: cell } : { prev: cell }) });
    }
    for (const [symbol, c] of by) if (c.now) starredRows.push({ symbol, title: symbol, reading: (isStock ? stockWord(symbol, c.now.r, c.now.day, strict) : readingWord(c.now.r, boardOfAsset(symbol))) ?? "not checked yet", wasReading: c.prev ? (isStock ? stockWord(symbol, c.prev.r, c.prev.day, strict) : readingWord(c.prev.r, boardOfAsset(symbol))) : null, close: c.now.close, closeDay: c.now.day, wasClose: c.prev?.close ?? null, wasDay: c.prev?.day ?? null });
  };
  collect(stockRows, stocks, true);
  collect(assetRows, assets, false);

  const confBy = new Map(confRows.map((r) => [r.slot, r]));
  const flipList = flips[0] ? asJson<VerdictFlip[]>(flips[0].value) : [];
  const levels = levelRows[0] ? asJson<{ changes?: ShortageLevelChange[] }>(levelRows[0].value)?.changes : null;
  const groups = [
    starredChanges(starredRows, moved(stocks) ? stocks : assets, symbols.length),
    pickChanges(pickRowsOf(picks)),
    { ...priceChanges(flagRowsOf(flags), day, prevDay), title: "Price flags that were not there then" },
    evidenceChanges(snapOf(confBy.get(conf.now ?? "")), snapOf(confBy.get(conf.prev ?? ""))),
    betChanges(movesOf(moves), crowdPair.now, crowdPair.prev, num(moves[0]?.n)),
    testChanges(Array.isArray(flipList) ? flipList : [], snap[0] ? asJson<VerdictSnapshot>(snap[0].value).at : null, now, {}, since),
    shortageChanges(Array.isArray(levels) ? levels.filter((c) => c && typeof c.id === "string" && typeof c.day === "string") : [], now, since),
    { ...filingChanges(filingsOf(filings), at.slice(0, 10)), title: "House members' trades the site has read since then", span: null },
  ];
  return sinceView(groups, asked, new Date(now).toISOString(), { day, prevDay }, notes);
}

/** For tests. */
export function clearWhatChangedCache() {
  cache = null;
  sinceMemo.clear();
}

/** How long a kept snapshot stands before the step looks again: verdicts change only when new code is deployed. */
export const SNAPSHOT_EVERY_MS = 6 * 3600_000;

/**
 * The collector's "verdict snapshot" step: keeps every registered test's verdict (kv "verdict-snapshot") and, when a
 * later look differs, appends what changed to kv "verdict-flips". Reads the register and the results files only: no
 * outside host, and nothing registered is written or re-scored. The first look keeps a baseline and records no change.
 */
export async function runVerdictSnapshot(sql: Sql, now = Date.now(), register?: () => Promise<RegisterEntry[]>): Promise<string> {
  const keptRow = await sql.query<{ value: unknown }>(`select value from kv where key = $1`, [VERDICT_SNAPSHOT_KEY]);
  const kept = keptRow[0] ? asJson<VerdictSnapshot>(keptRow[0].value) : null;
  if (kept && now - Date.parse(kept.at) < SNAPSHOT_EVERY_MS) return `verdict snapshot: kept ${kept.at.slice(0, 16)}Z, not due`;
  const entries = register ? await register() : (JSON.parse((await import("../../research/register.json?raw")).default as string) as { entries: RegisterEntry[] }).entries;
  const { verdictFor } = await import("./test-ledger.ts");
  const verdicts: Record<string, string> = {};
  let unread = 0;
  for (const e of entries) {
    try {
      verdicts[e.id] = (await verdictFor(e.id, entries)).verdict;
    } catch {
      unread++; // a test whose results file cannot be read keeps its last kept verdict: no change is invented
      if (kept?.verdicts[e.id] !== undefined) verdicts[e.id] = kept.verdicts[e.id];
    }
  }
  const at = new Date(now).toISOString();
  const fresh = verdictFlips(kept, verdicts, at);
  if (fresh.length) {
    const hadRow = await sql.query<{ value: unknown }>(`select value from kv where key = $1`, [VERDICT_FLIPS_KEY]);
    const had = hadRow[0] ? asJson<VerdictFlip[]>(hadRow[0].value) ?? [] : [];
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [VERDICT_FLIPS_KEY, JSON.stringify([...fresh, ...(Array.isArray(had) ? had : [])].slice(0, FLIPS_KEPT))]);
  }
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [VERDICT_SNAPSHOT_KEY, JSON.stringify({ at, verdicts } satisfies VerdictSnapshot)]);
  cache = null;
  return `verdict snapshot: ${Object.keys(verdicts).length} tests kept${kept ? `, ${fresh.filter((f) => f.from === null).length} new, ${fresh.filter((f) => f.from !== null).length} changed` : " (first snapshot: nothing to compare)"}${unread ? `; ${unread} could not be read` : ""}`;
}
