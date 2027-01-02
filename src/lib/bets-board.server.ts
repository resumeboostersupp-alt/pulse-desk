// The market board that leads the Kalshi and Polymarket tabs, and the reads made when a market or an event on it is
// opened. Database reads are kept light (brief item 8):
//   - the board reads the stored list ONCE per server instance every five minutes (one query in volume order on the
//     existing bets_volume index, plus one on outside_marks_at), and every visitor's filter is cut from that copy;
//   - an event reads its markets on the existing bets_event index (venue, event_id);
//   - "resolved recently" reads bet_results on its checked_at index and bet_marks / bets by their primary keys, and is
//     kept for half an hour.
// Network reads happen only when a visitor opens a market (kept five minutes per market, refusals honoured and
// written down through bets-guard), and for two Polymarket lists kept in kv through the feed loader: the largest
// trades of the day (15 minutes) and the recently closed markets (an hour, two requests at a time). Kalshi is read by
// the server only, never from a developer's machine. Nothing here is a forecast or advice; every figure is display only.
import type { Sql } from "@/lib/db";
import { spellCities } from "@/lib/bet-media/teams";
import { settleSentence } from "@/lib/plain/bet-line";
import { shownTerms } from "./kpm177/shown.server.ts";
import { clashes, kalshiTerms, pairKind, polymarketTerms, storedTerms, type PairKind, type Terms } from "./bet-terms.ts";
import { pairAll } from "./pair-points.ts";
import { sameSource } from "./best-price.ts";
import {
  BOARD_RULE,
  brier,
  calibrationAt,
  crossGap,
  dollarsDay,
  historyPrices,
  isOpen,
  kalshiFeeCents,
  leadLists,
  matchedKeys,
  narrowRows,
  sortRows,
  parseBigTrades,
  parseClosedMarkets,
  parseKalshiBook,
  parseKalshiCandles,
  parseSeriesHistory,
  parseSettlementSources,
  poolAtlas,
  priceNear,
  spreadAfterFees,
  spreadOf,
  stackedShares,
  subjectCounts,
  subjectOf,
  subjectRows,
  sumCheck,
  type BigTrade,
  type BoardBet,
  type CalBand,
  type CalView,
  type CrossGap,
  type Depth,
  type OtherSide,
  type Resolved,
  type SeriesPast,
  type SubjectCount,
  type SumCheck,
  HOT_READ_SQL,
  laterReads,
  withHot,
  type HotQuote,
  settleSummary,
  type SettleSummary,
} from "@/lib/bets-board";
import type { MoodChipIn } from "@/lib/bet-card";
import { gapsLongLast, laterClose, longLast, withWaits } from "@/lib/card3/wait";
import { buysAtSide } from "@/lib/kpm195/words";
import { oldestRead, tooOldToCompare } from "@/lib/quote-age";
import { readPairQuotes } from "@/lib/pair-quotes.server";
import { partShut, shutCounts, shutNow, type ShutWhy } from "@/lib/shut-markets";
import { readShut } from "@/lib/shut-markets.server";
import { ownLine, soFar, type SoFar } from "@/lib/kpm151/so-far";
import { writtenKept } from "@/lib/kpm151/so-far.server";
import { byEdge, EDGE_KINDS, EDGE_NAMES, countWords, hitWords, openState, recordLine, VERDICT_ID, verdictFor, type AnyEdgeKind, type Edge, type Verdict } from "@/lib/bet-verdict";
import { verdictContext, type VerdictContext } from "@/lib/bet-verdict.server";
import { ladderEdges, shownVerdict, type ShownVerdict } from "@/lib/bets6";
import { lineOf } from "@/lib/algo29/show";
import { withCoin } from "@/lib/kpm158/coin-buy";
import { withLine } from "@/lib/kpm166/show";
import { lineFor as coinLineFor } from "@/lib/kpm158/show";
import { withOwn } from "@/lib/buys14/own-buy";
import { gateHistory } from "@/lib/bets7";
import { pairCheckOf } from "@/lib/best-bets";
import { marksOf, ruleMarks, startsOf } from "@/lib/rule-marks.server";
import { closeIsStart } from "@/lib/plain/bet-terms-words";
import { noBuySentence, noBuySentenceNow } from "@/lib/bp13/map";
import { emptyLine, funnelOf, type Board, type BoardFunnel } from "@/lib/kpm156/funnel";
import { getJson, hostOf, isRefusal, refusedSince, timeLeft } from "@/lib/bets-guard";
import { parseKalshiTrades, parsePolyBook, parseSeriesMeta, type SeriesMeta, type Trade } from "@/lib/kalshi-sources";

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";
const DATA = "https://data-api.polymarket.com/v2";

export const BOARD_KEPT_MS = 5 * 60_000;
export const BOARD_ROW_LIMIT = 20000;
const PAGE = 30;

// ------------------------------------------------------------------ calibration bands (results files, read once)

let calKept: Promise<{ kalshi: CalBand[]; polymarket: CalBand[]; kalshiSource: string; polymarketSource: string }> | null = null;
function calBands() {
  calKept ??= (async () => {
    const [{ accuracy }, { archiveAtlas }] = await Promise.all([import("./accuracy-results.ts"), import("./archive-atlas-results.ts")]);
    return {
      polymarket: accuracy.polymarket.bands.map((b) => ({ from: b.from, to: b.to, n: b.n, came: b.came })),
      polymarketSource: `site record ${accuracy.registerId}: ${accuracy.polymarket.bets.toLocaleString("en-US")} settled Polymarket questions, ${accuracy.polymarket.from} to ${accuracy.polymarket.to}, priced a day before close`,
      kalshi: poolAtlas(archiveAtlas.cells, "kalshi", "1d"),
      kalshiSource: `archive atlas ${archiveAtlas.registerId}: Kalshi markets ${archiveAtlas.archiveDateRange.kalshiAnchors.firstAnchor} to ${archiveAtlas.archiveDateRange.kalshiAnchors.lastAnchor}, priced a day before close, every subject pooled`,
    };
  })();
  calKept.catch(() => (calKept = null));
  return calKept;
}
export async function calibrationFor(venue: string, price: number | null): Promise<CalView | null> {
  const c = await calBands();
  return venue === "kalshi" ? calibrationAt(price, c.kalshi, c.kalshiSource) : calibrationAt(price, c.polymarket, c.polymarketSource);
}

// ------------------------------------------------------------------ the stored list, once per instance

type Stored = { at: number; rows: BoardBet[]; matched: Set<string>; modelled: Set<string>; asOf: Record<string, string | null> };
const kept = new WeakMap<object, { at: number; p: Promise<Stored> }>();

const iso = (x: unknown): string | null => {
  if (x == null) return null;
  const t = x instanceof Date ? x.getTime() : Date.parse(String(x));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const unit = (x: unknown): number | null => {
  const v = num(x);
  return v != null && v >= 0 && v <= 1 ? v : null;
};

/**
 * e2e3 (owner yes 2026-12-25, item F): dollars traded in the day, as bets-board.ts dollarsDay counts it (Kalshi's
 * contracts at the price, 0.5 without a price in 0 to 1; Polymarket's dollars as given; a missing, negative or
 * non-finite volume counts 0). The board's 20,000-row cut ranks by it, so Kalshi contracts and Polymarket dollars are
 * one unit. The same text is migration 0354's index bets_volume_dollars (src/lib/e2e3/board-cut.test.ts checks both).
 */
export const DOLLARS_DAY_SQL = `(case when venue = 'kalshi' then (case when volume_day > 0 and volume_day < 'infinity'::float8 then volume_day else 0 end) * (case when price >= 0 and price <= 1 then price else 0.5 end) else (case when volume_day > 0 and volume_day < 'infinity'::float8 then volume_day else 0 end) end)`;

/** The SQL the board reads; exported so the PGLite test can EXPLAIN it. */
export const BOARD_SQL = `select venue, id, event_id, event, outcome, category, price, bid, ask, bid_size, ask_size, volume_day, open_interest, change_day, change_hour,
    closes_at, listed_at, url, settles, fee_rate, match_key, exclusive, seen_at, other
  from bets
  where seen_at > now() - interval '12 hours'
  order by ${DOLLARS_DAY_SQL} desc
  limit ${BOARD_ROW_LIMIT}`;
export const MODELLED_SQL = `select distinct venue, id from outside_marks where at > now() - interval '2 days'`;

/** One stored bets row as the board reads it (tabs12: shared with Today's movers read below). */
function boardRow(r: Record<string, unknown>): BoardBet {
  return {
    venue: r.venue === "polymarket" ? "polymarket" : "kalshi",
    id: String(r.id),
    eventId: String(r.event_id ?? ""),
    // Kalshi's shared-city team labels spelled out for display only (betsnext); the match key stays the exchange's.
    event: spellCities(String(r.event ?? ""), String(r.event_id ?? "")),
    outcome: spellCities(String(r.outcome ?? ""), String(r.event_id ?? ""), String(r.event ?? "")),
    category: String(r.category ?? ""),
    price: unit(r.price),
    bid: unit(r.bid),
    ask: unit(r.ask),
    bidSize: num(r.bid_size),
    askSize: num(r.ask_size),
    volumeDay: num(r.volume_day) ?? 0,
    openInterest: num(r.open_interest),
    changeDay: num(r.change_day),
    changeHour: num(r.change_hour),
    closesAt: iso(r.closes_at),
    listedAt: iso(r.listed_at),
    url: String(r.url ?? ""),
    settles: String(r.settles ?? ""),
    feeRate: num(r.fee_rate),
    matchKey: String(r.match_key ?? ""),
    exclusive: r.exclusive === true,
    seenAt: iso(r.seen_at),
    otherName: String(r.other ?? ""),
  };
}

async function readStored(sql: Sql): Promise<Stored> {
  const raw = (await sql.query(BOARD_SQL)) as unknown as Array<Record<string, unknown>>;
  const rows: BoardBet[] = raw.map(boardRow);
  const modelled = new Set(((await sql.query(MODELLED_SQL).catch(() => [])) as unknown as Array<{ venue: string; id: string }>).map((m) => `${m.venue}|${m.id}`));
  const asOf: Record<string, string | null> = { kalshi: null, polymarket: null };
  for (const r of rows) if (r.seenAt && (!asOf[r.venue] || r.seenAt > (asOf[r.venue] as string))) asOf[r.venue] = r.seenAt;
  return { at: Date.now(), rows, matched: matchedKeys(rows), modelled, asOf };
}

/** The stored list, read at most once every five minutes per server instance and database; visitors share the read. */
export function storedBoard(sql: Sql, now = Date.now()): Promise<Stored> {
  const k = kept.get(sql as object);
  if (k && now - k.at < BOARD_KEPT_MS) return k.p;
  const p = readStored(sql);
  kept.set(sql as object, { at: now, p });
  p.catch(() => kept.delete(sql as object));
  return p;
}

/**
 * The re-reads laid over the stored list: the most traded (bet_snaps src 'hot') and, kpm1, the Kalshi side of the
 * questions both exchanges list (kv, pair-quotes.server.ts; none while its switch is off), the later read of the two.
 */
export async function newestReads(sql: Sql): Promise<ReadonlyMap<string, HotQuote>> {
  const [raw, pair] = await Promise.all([
    (sql.query(HOT_READ_SQL) as unknown as Promise<Array<Record<string, unknown>>>).catch(() => [] as Array<Record<string, unknown>>),
    readPairQuotes(sql),
  ]);
  const hot = new Map<string, HotQuote>();
  for (const r of raw) {
    const at = iso(r.at);
    if (at) hot.set(`${String(r.venue)}|${String(r.id)}`, { at, price: unit(r.price), bid: unit(r.bid), ask: unit(r.ask) });
  }
  return laterReads(hot, new Map(Object.entries(pair).map(([t, q]) => [`kalshi|${t}`, q])));
}

/** How long the board keeps one read of the hot quotes per server instance (they change twice an hour at most). */
export const HOT_KEPT_MS = 2 * 60_000;
const hotKept = new WeakMap<object, { at: number; base: Stored; p: Promise<Stored> }>();

/**
 * The stored list as the board and the event cards SHOW it (betsnext2 stage E): each most-traded bet's newer hot read
 * (bet_snaps src 'hot', written by the hot job) laid over its stored quote, with its read time. Display only: the
 * recorders that write registered records (bet-outside/view.server.ts, media) keep reading storedBoard unchanged.
 * Before migration 0126 (no src column) the read fails and the stored list is shown as it is.
 */
export async function displayBoard(sql: Sql, now = Date.now()): Promise<Stored> {
  const base = await storedBoard(sql, now);
  const k = hotKept.get(sql as object);
  if (k && k.base === base && now - k.at < HOT_KEPT_MS) return k.p;
  const p = (async () => {
    const hot = await newestReads(sql);
    if (!hot.size) return base;
    const rows = withHot(base.rows, hot);
    return rows === base.rows ? base : { ...base, rows };
  })();
  hotKept.set(sql as object, { at: now, base, p });
  p.catch(() => hotKept.delete(sql as object));
  return p;
}

/** A stored market its exchange has said is not trading, as the page names it: the last price is history, not an offer. */
export type NotTrading = Pick<BoardBet, "venue" | "id" | "eventId" | "url" | "event" | "outcome" | "price" | "seenAt" | "volumeDay"> & { why: ShutWhy; saidAt: string };
export type VisitorBoard = Stored & { shut: NotTrading[] };
/** The reading plan's added quotes (kpm2-c; none while its switch is off), without sizes: like the most traded re-read, they leave the stored ones. */
const planReadsOf = async (sql: Sql): Promise<ReadonlyMap<string, HotQuote>> =>
  new Map(Object.entries(await import("@/lib/reading-plan.server").then((m) => m.readPlanQuotes(sql))).map(([id, q]) => [`kalshi|${id}`, { at: q.at, price: q.price, bid: q.bid, ask: q.ask }]));
/** kpm156: the newest price held for a listing from any stored read, the reading plan's among them. For what visitors see; the recorders of registered tests read newestReads. */
export const newestAll = async (sql: Sql): Promise<ReadonlyMap<string, HotQuote>> => {
  const [read, plan] = await Promise.all([newestReads(sql), planReadsOf(sql)]);
  return laterReads(read, plan);
};
const visitorKept = new WeakMap<Stored, { at: number; p: Promise<VisitorBoard> }>();

/** kpm156 (register 2026-12-30-kpm156-outside-matching-resumes): both listings of the questions stored once on each exchange. */
export const PAIRS_LEFT_OUT_SQL = `with one as (
    select match_key from bets where match_key <> '' and seen_at > now() - interval '12 hours'
     group by match_key having count(*) filter (where venue = 'kalshi') = 1 and count(*) filter (where venue = 'polymarket') = 1)
  select b.venue, b.id, b.event_id, b.event, b.outcome, b.category, b.price, b.bid, b.ask, b.bid_size, b.ask_size, b.volume_day, b.open_interest, b.change_day, b.change_hour,
    b.closes_at, b.listed_at, b.url, b.settles, b.fee_rate, b.match_key, b.exclusive, b.seen_at, b.other
  from one join bets b on b.match_key = one.match_key
  where b.seen_at > now() - interval '12 hours' and (b.closes_at is null or b.closes_at > now()) limit 2000`;
/** The ones the board's cut by money traded left out; none when they cannot be read. */
async function leftOut(sql: Sql, s: Stored): Promise<BoardBet[]> {
  try {
    const have = new Set(s.rows.map((r) => `${r.venue}|${r.id}`));
    return ((await sql.query(PAIRS_LEFT_OUT_SQL)) as unknown as Array<Record<string, unknown>>).map(boardRow).filter((r) => !have.has(`${r.venue}|${r.id}`));
  } catch {
    return [];
  }
}

/**
 * The board a VISITOR sees (kpm2-b): displayBoard without the markets their exchange has said are not trading since they
 * were last read (shut-markets.ts). They get no verdict, chance against the price, gap, "cheaper" mark or place in an
 * order, because no list holds them; they are named apart, in `shut`. The recorders of registered tests keep reading
 * displayBoard and storedBoard. Two kv rows more, read once per two minutes per server instance.
 */
export async function visitorBoard(sql: Sql, now = Date.now()): Promise<VisitorBoard> {
  const s = await displayBoard(sql, now);
  const k = visitorKept.get(s);
  if (k && now - k.at < HOT_KEPT_MS) return k.p;
  const p = Promise.all([readShut(sql), planReadsOf(sql), leftOut(sql, s)]).then(async ([store, added, more]): Promise<VisitorBoard> => {
    const all = more.length ? [...s.rows, ...withHot(more, await newestReads(sql))] : s.rows;
    const rows = withHot(all, added);
    const { open, shut } = partShut(rows, store);
    if (!shut.length) return { ...s, rows, ...(more.length ? { matched: matchedKeys(rows) } : {}), shut: [] };
    return { ...s, rows: open, matched: matchedKeys(open), shut: shut.map(({ r, e }) => ({ venue: r.venue, id: r.id, eventId: r.eventId, url: r.url, event: r.event, outcome: r.outcome, price: r.price, seenAt: r.seenAt, volumeDay: r.volumeDay, why: e.why, saidAt: e.at })) };
  });
  visitorKept.set(s, { at: now, p });
  return p;
}

// ------------------------------------------------------------------ Today's biggest day moves (tabs12)

/** One mover as Today lists it: the board's own row, display fields only. */
export type TodayMover = Pick<BoardBet, "venue" | "id" | "url" | "event" | "outcome" | "price" | "changeDay" | "seenAt">;
export type TodayMovers = { kalshi: { asOf: string | null; movers: TodayMover[] }; polymarket: { asOf: string | null; movers: TodayMover[] } };

/**
 * Only the stored rows that can be movers (a day move of at least the board's mover line), inside the same 12 hours and
 * the same dollars-a-day cut as BOARD_SQL (e2e3), so leadLists picks exactly the board's movers from them. On the bets_seen index.
 */
export const MOVER_SQL = `select venue, id, event_id, event, outcome, category, price, bid, ask, bid_size, ask_size, volume_day, open_interest, change_day, change_hour,
    closes_at, listed_at, url, settles, fee_rate, match_key, exclusive, seen_at, other
  from bets
  where seen_at > now() - interval '12 hours' and abs(change_day) >= ${BOARD_RULE.moverMin - 1e-9}
    and ${DOLLARS_DAY_SQL} >= coalesce((select ${DOLLARS_DAY_SQL} from bets where seen_at > now() - interval '12 hours' order by ${DOLLARS_DAY_SQL} desc offset ${BOARD_ROW_LIMIT - 1} limit 1), 0)
  order by ${DOLLARS_DAY_SQL} desc
  limit ${BOARD_ROW_LIMIT}`;
/** Each exchange's newest stored read in the last 12 hours (the board's asOf). */
export const MOVER_AS_OF_SQL = `select venue, max(seen_at) as at from bets where seen_at > now() - interval '12 hours' group by venue`;

/**
 * Today's "biggest day moves" (tabs12): the movers the Kalshi and Polymarket boards lead with, both exchanges in one
 * read. The live check found Today's two full board reads took 1.8 s at the median (2.5 s at worst) while Today shows
 * six rows of event, price and day move. When this server instance already holds the stored list (a board was opened
 * in the last five minutes) the movers are cut from it; otherwise only the rows that can be movers are read. Either way
 * the same hot quotes are laid over and the same rule (leadLists) picks them, so Today and the boards agree.
 */
export async function todayMovers(sql: Sql, now = Date.now()): Promise<TodayMovers> {
  const k = kept.get(sql as object);
  let rows: BoardBet[];
  let asOf: Record<string, string | null>;
  if (k && now - k.at < BOARD_KEPT_MS) {
    const s = await visitorBoard(sql, now);
    rows = s.rows;
    asOf = s.asOf;
  } else {
    const [raw, hot, stamps, store, added] = await Promise.all([
      sql.query(MOVER_SQL) as unknown as Promise<Array<Record<string, unknown>>>,
      newestReads(sql),
      (sql.query(MOVER_AS_OF_SQL) as unknown as Promise<Array<{ venue: string; at: unknown }>>).catch(() => [] as Array<{ venue: string; at: unknown }>),
      readShut(sql),
      planReadsOf(sql),
    ]);
    const base = raw.map(boardRow);
    rows = partShut(withHot(hot.size ? withHot(base, hot) : base, added), store).open;
    asOf = { kalshi: null, polymarket: null };
    for (const s of stamps) if (s.venue === "kalshi" || s.venue === "polymarket") asOf[s.venue] = iso(s.at);
  }
  const slim = (b: BoardBet): TodayMover => ({ venue: b.venue, id: b.id, url: b.url, event: b.event, outcome: b.outcome, price: b.price, changeDay: b.changeDay, seenAt: b.seenAt });
  const side = (venue: "kalshi" | "polymarket") => ({ asOf: asOf[venue] ?? null, movers: leadLists(rows.filter((r) => r.venue === venue), now).movers.map(slim) });
  return { kalshi: side("kalshi"), polymarket: side("polymarket") };
}

// ------------------------------------------------------------------ the board

export type BoardRowOut = BoardBet & {
  subject: string;
  dollarsDay: number;
  spread: number | null;
  spreadAfterFees: number | null;
  cal: CalView | null;
  /** The same bet on the other exchange, by the strict match key, with the gap before and after fees. */
  other: (OtherSide & CrossGap) | null;
  /** How the bet settles, in one sentence from its stored rule (bet_rules; betsnext). Null when none is stored; absent from an older server. */
  rule?: string | null;
  /** kpm4: where the question's own words and its stored rule say different things (bet-terms.ts clashes), in whole sentences; absent when none was seen. */
  clash?: string[];
  /** kpm5: its stated end is when the event starts, by its own rules (a Polymarket game); never called a close. */
  starts?: boolean;
  /** kpm4: what the two exchanges' stored rules show to be different about the same bet; an empty list means none was seen. Only with `other`. */
  pairDiff?: string[];
  /** kpm5: the strongest kind among them. "pays": two different bets. "rules": another source, or a part payout. "open" (kpm192): a point that matters is not said alike by both, so they are not shown to be one bet. "close": only the stated close, which is not another bet. */
  pairKind?: PairKind;
  /** bets4: the event's stored coverage mood toward its first outcome (sentiment4's bet_mood, the last day); null without one. */
  mood?: MoodChipIn | null;
  /** bets5: BUY YES, BUY NO or NO BET with its reason and tested record (bet-verdict.ts); bets6: with the depth behind a
   * BUY and the quote's time (bets6.ts). Absent from an older server. */
  verdict?: ShownVerdict | null;
  /** kpm178: for a BUY that is two bets, what each one's stored rule holds on a call-off; only on the page's own answer, while kpm177's switch is on. */
  callOff?: string;
};

export type TestedPicks = {
  /** Open markets the passed tests pick, if any test passed; empty otherwise. */
  rows: BoardRowOut[];
  /** The registered tests behind picks on this exchange and what each found, quoted from their results files. */
  tests: Array<{ id: string; name: string; verdict: "passed" | "did not pass" | "running"; said: string }>;
};

export type MarketBoard = {
  venue: string;
  asOf: string | null;
  lead: { movers: BoardRowOut[]; fresh: BoardRowOut[]; closing: BoardRowOut[]; volume: BoardRowOut[]; /** Open markets set aside from closing and most traded as all but decided (absent from an older server). */ setAside?: number };
  subjects: SubjectCount[];
  rows: BoardRowOut[];
  total: number;
  offset: number;
  picks: TestedPicks;
  /** The search, closes-within, volume floor and order the rows were picked with, as the server understood them. */
  query: { q: string; within: number; minDollars: number; sort: string };
  /** Rows on this page: shown = offset+1 .. offset+rows.length of total. */
  pageSize: number;
  /** How many stored markets the board read, and whether that was the cap. */
  read: number;
  capped: boolean;
  rule: typeof BOARD_RULE;
  /** bets5: markets whose verdict is a buy, per subject and in all, and whether the rows are "Bets only" (absent from an older server). */
  bets?: { on: boolean; total: number; bySubject: Record<string, number>; /** bp13: with no BUY here, one sentence: why, and when the first answer is due (bp13/map.ts). */ why?: string; /** kpm156: the whole board has no BUY: what stopped it, with the counts (kpm156/funnel.ts); shown in place of `why`. */ now?: string };
  /** bets6: this exchange's written BUYs so far per edge kind (kv bets5-verdict-record), worst first; absent from an older server. */
  record?: BoardRecord;
  /** kpm151: "How good are these BUYs so far", by kind (kpm151/so-far.ts); absent on the Both tab and from an older server. */
  soFar?: SoFar;
  /** buys14: what our own forecasts' tests found, a line each; absent until one has passed. */
  own?: string[];
  /** bets6: the BUY filters as the server read them, and the kinds whose test was judged and did not pass (absent from an older server). */
  buyFilters?: { minEdge: number; trusted: boolean; worse: AnyEdgeKind[] };
  /** kpm2-b: markets left out of every list above because their exchange said they are not trading, the most traded first. */
  notTrading?: { n: number; counts: string; rows: NotTrading[] };
};
/** bets6: the verdict rule's forward record as the board's answer line reads it. */
export type BoardRecord = { registerId: string; kinds: Array<{ kind: AnyEdgeKind; name: string; words: string; worse: boolean; graded: number }> };
export type BoardQuery = { /** bets5: only markets whose verdict is BUY YES or BUY NO, largest edge after fees first. */ bets?: boolean; venue?: string; subject?: string; filter?: string; offset?: number; /** Search words, all of which must appear. */ q?: string; /** Closes within this many hours (0 = any). */ within?: number; /** At least this many dollars traded in a day (0 = any). */ minDollars?: number; /** bets6: BUYs only with at least this edge after fees, dollars a share (0 = any). */ minEdge?: number; /** bets6: leave out BUYs whose edge kind has been graded worse than its prices on this exchange. */ trusted?: boolean; /** volume (default), closing, spread, chance or gap. */ sort?: string };

const matchIndex = new WeakMap<Stored, Map<string, BoardBet>>();
/** The same bet on the other exchange, by the strict match key, or null. */
function twinOf(r: BoardBet, s: Stored): BoardBet | undefined {
  let byKey = matchIndex.get(s);
  if (!byKey) {
    byKey = new Map<string, BoardBet>();
    for (const x of s.rows) if (x.matchKey && s.matched.has(x.matchKey)) byKey.set(`${x.venue}|${x.matchKey}`, x);
    matchIndex.set(s, byKey);
  }
  return r.matchKey && s.matched.has(r.matchKey) ? byKey.get(`${r.venue === "kalshi" ? "polymarket" : "kalshi"}|${r.matchKey}`) : undefined;
}
/** kpm151: the same question on the other exchange, as "venue|id"; for counts only. */
export const twinKey = (r: BoardBet, s: Stored): string | null => {
  const there = twinOf(r, s);
  return there ? `${there.venue}|${there.id}` : null;
};
function otherSide(r: BoardBet, s: Stored): OtherSide | null {
  const there = twinOf(r, s);
  return there ? { venue: there.venue, id: there.id, bid: there.bid, ask: there.ask, price: there.price, feeRate: there.feeRate, url: there.url, seenAt: there.seenAt, bidSize: there.bidSize, askSize: there.askSize, closesAt: there.closesAt, volumeDay: there.volumeDay } : null;
}

/**
 * The settlement sentence of each row shown (betsnext 2026-12-14): one read of bet_rules for the rows on the page and in
 * the lead lists only (a hundred or so), never for the whole stored board. A failed read leaves the rows without one.
 */
async function attachRules(sql: Sql, rows: BoardRowOut[]): Promise<void> {
  if (!rows.length) return;
  try {
    // kpm4: the matched listing's rule is read in the same query, so the two can be set side by side.
    const want = new Map(rows.flatMap((r) => [r, ...(r.other ? [r.other] : [])]).map((x) => [`${x.venue}|${x.id}`, x]));
    const got = (await sql.query(`select r.venue, r.id, r.rule, to_jsonb(r)->'terms' as terms, b.event, b.outcome from bet_rules r join unnest($1::text[], $2::text[]) as x(venue, id) on r.venue = x.venue and r.id = x.id left join bets b on b.venue = r.venue and b.id = r.id`, [[...want.values()].map((r) => r.venue), [...want.values()].map((r) => r.id)])) as Array<{ venue: string; id: string; rule: string; terms?: unknown; event?: string | null; outcome?: string | null }>;
    const by = new Map(got.map((g) => [`${g.venue}|${g.id}`, { event: g.event ?? undefined, outcome: g.outcome ?? undefined, rule: g.rule, terms: storedTerms(g.venue, g.rule, g.terms) }]));
    for (const r of rows) {
      const mine = by.get(`${r.venue}|${r.id}`);
      // The sentence that says what must happen, where one was found: Polymarket's first is often only background, and is not shown as the rule.
      r.rule = settleSentence(mine?.terms?.must);
      const clash = clashes({ event: r.event, outcome: r.outcome, closesAt: r.closesAt }, mine?.terms);
      if (clash.length) r.clash = clash.map((c) => c.words);
      if (closeIsStart(r.venue, mine?.terms, r.closesAt)) r.starts = true;
      const there = r.other ? by.get(`${r.other.venue}|${r.other.id}`) : undefined;
      if (r.other && mine && there) {
        const a = { terms: mine.terms, closesAt: r.closesAt, event: r.event, outcome: r.outcome, rule: mine.rule };
        const b = { terms: there.terms, closesAt: r.other.closesAt ?? null, event: there.event, outcome: there.outcome, rule: there.rule };
        const d = r.venue === "kalshi" ? pairAll(a, b, sameSource) : pairAll(b, a, sameSource);
        r.pairDiff = d.map((x) => x.words);
        r.pairKind = pairKind(d);
      }
    }
  } catch {
    /* rows keep no sentence */
  }
}

// ------------------------------------------------------------------ the verdict per market (bets5)

/** One market's verdict from the board as shown (hot quotes laid over) and the five-minute verdict context. */
export function boardVerdict(r: BoardBet, s: Stored, ctx: VerdictContext | null, now: number): Verdict {
  return verdictFor(r, { other: otherSide(r, s), cells: ctx?.cells ?? [], ref: ctx?.refs.get(`${r.venue}|${r.id}`) ?? null, record: ctx?.record }, now);
}

const verdictsKept = new WeakMap<Stored, { ctx: VerdictContext | null; map: Map<string, Verdict> }>();
/**
 * Every stored market's verdict by the registered rule, worked out once per shown board and context (pure arithmetic
 * over rows already in memory: no query). Keyed "venue|id". The bets5 forward record writes these (bet-verdict-job).
 */
export function rawVerdicts(s: Stored, ctx: VerdictContext | null, now: number): Map<string, Verdict> {
  const k = verdictsKept.get(s);
  if (k && k.ctx === ctx) return k.map;
  const map = new Map<string, Verdict>();
  for (const r of s.rows) if (isOpen(r, now)) map.set(`${r.venue}|${r.id}`, boardVerdict(r, s, ctx, now));
  verdictsKept.set(s, { ctx, map });
  return map;
}

type Shown = Map<string, ShownVerdict>;
/** One verdict as a view shows it. */
function asShown(r: BoardBet, v: Verdict, ctx: VerdictContext | null, now: number, ladder: Edge | null, view: "ladder" | "board"): ShownVerdict {
  // bets7: a BUY resting only on history at this price is NO BET unless 2026-12-20-bets7-history-v2-backtest passed
  // the market's hours to close (bets7.ts gateHistory); then the depth, fill and ladder rules as bets6 shows them.
  const recordOf = (kind: AnyEdgeKind) => recordLine(kind, ctx?.record, kind === "fair" ? (ctx?.refs.get(`${r.venue}|${r.id}`) ?? null) : null, r.venue);
  const said = view === "ladder" ? v : gateHistory(v, r, ctx?.historyGate ?? null, now, ctx?.record?.own?.history ?? null, recordOf, ctx?.v2Line ?? null);
  return shownVerdict(said, r, now, ladder, ctx?.ladderLine ?? null);
}
const shownKept = new WeakMap<Map<string, Verdict>, { ladders: ReturnType<typeof ladderEdges>; ladder?: Shown; board?: Shown; visitor?: Shown }>();
/**
 * The verdicts as one of the two views shows them, each worked out once per shown board and only when asked: a page
 * needs the board's, the ladder record's job the ladder's (tabs27; both were worked out on every first visit).
 */
function shownView(s: Stored, ctx: VerdictContext | null, now: number, view: "ladder" | "board"): Shown {
  const raw = rawVerdicts(s, ctx, now);
  let k = shownKept.get(raw);
  // bets6: ladder contradictions on each exchange (register 2026-12-19-bets6-ladder-forward), from the open rows.
  if (!k) shownKept.set(raw, (k = { ladders: ladderEdges(s.rows.filter((r) => isOpen(r, now)), now) }));
  const had = k[view];
  if (had) return had;
  const out: Shown = new Map();
  for (const r of s.rows) {
    const key = `${r.venue}|${r.id}`;
    const v = raw.get(key);
    if (!v) continue;
    out.set(key, asShown(r, v, ctx, now, k.ladders.get(key) ?? null, view));
  }
  k[view] = out;
  return out;
}
/**
 * kpm5: the board's verdicts as a visitor sees them. A BUY on "both sides for under a dollar" holds only when the two
 * listings are one bet, so where the rule check (pair-check.ts) does not accept the pair, the market is judged without
 * its other exchange and the reason says so. With no such pair this is the board's own map. The forward records read
 * recordVerdicts and keep the rule they registered.
 */
function visitorVerdicts(s: Stored, ctx: VerdictContext | null, now: number): Shown {
  const raw = rawVerdicts(s, ctx, now);
  const board = shownView(s, ctx, now, "board");
  const k = shownKept.get(raw)!;
  if (k.visitor) return k.visitor;
  const checkOf = pairCheckOf(ctx?.series, ctx?.pays, ctx?.points);
  let alone: Map<string, Verdict> | null = null;
  const why = new Map<string, string>();
  for (const r of s.rows) {
    const key = `${r.venue}|${r.id}`;
    const gap = raw.get(key)?.edges.find((e) => e.kind === "cross");
    const there = gap ? twinOf(r, s) : undefined;
    if (!gap || !there) continue;
    const check = r.venue === "kalshi" ? checkOf(r, there) : checkOf(there, r);
    if (check.same) continue;
    (alone ??= new Map()).set(key, verdictFor(r, { other: null, cells: ctx?.cells ?? [], ref: ctx?.refs.get(key) ?? null, record: ctx?.record }, now));
    why.set(key, `the two exchanges' sides add to ${(gap.edge * 100).toFixed(1)}¢ under $1 after fees, but this is not a lock-in. ${check.words}`);
  }
  if (!alone) return (k.visitor = board);
  const out: Shown = new Map(board);
  for (const r of s.rows) {
    const key = `${r.venue}|${r.id}`;
    const v = alone.get(key);
    if (!v) continue;
    const shown = asShown(r, v, ctx, now, k.ladders.get(key) ?? null, "board");
    out.set(key, shown.call === "NO BET" ? { ...shown, reason: why.get(key)! } : shown);
  }
  return (k.visitor = out);
}

/**
 * bets6: the verdicts as the boards show them (bets6.ts shownVerdict): the registered verdict with the depth behind each
 * BUY and the quote's time, and NO BET where $25 cannot fill at the price. bets7: with the history gate (bets7.ts
 * gateHistory). The "Bets only" view and its counts read this.
 */
export function boardVerdicts(s: Stored, ctx: VerdictContext | null, now: number): Map<string, ShownVerdict> {
  const base = visitorVerdicts(s, ctx, now);
  // buys14 (2026-12-28-buys14-own-chance-buy-shown): null until one of our own forecasts has passed its after-fee test.
  const own = ctx?.own, scores = ctx?.scores, coins = ctx?.coins, coinBuys = ctx?.coinBuys, gameLines = ctx?.gameLines;
  if (!own && !scores && !coins && !coinBuys && !gameLines) return base;
  let out = ownKept.get(base);
  if (!out) {
    out = new Map(base);
    if (own) for (const r of s.rows) {
      const key = `${r.venue}|${r.id}`, v = base.get(key);
      if (v) out.set(key, withOwn(v, r, own, now));
    }
    // algo29: our own chance on a game, as a line on the row; never a change of the call.
    if (scores?.games.length) for (const r of s.rows) {
      const key = `${r.venue}|${r.id}`, v = out.get(key), score = v ? lineOf(r, scores, v.call !== "NO BET") : null;
      if (v && score) out.set(key, { ...v, score });
    }
    // kpm158: our own chance on a daily Bitcoin or Ether question: a BUY only once its live test has passed (coinBuys is null
    // until then), and one sentence on the bet, which changes no call.
    if (coinBuys || coins) for (const r of s.rows) {
      const key = `${r.venue}|${r.id}`, v = out.get(key), coin = coins ? coinLineFor(coins, r.venue, r.id) : null;
      if (!v) continue;
      const called = coinBuys ? withCoin(v, r, coinBuys, now) : v;
      if (called !== v || coin) out.set(key, coin ? { ...called, coin } : called);
    }
    // kpm166: the bookmakers' line on a game (an outside chance, never ours): one sentence, and where calling is on the outside kind
    // of BUY under the present rule. Laid on here, after the verdicts every record reads, so no running record sees it.
    if (gameLines) for (const r of s.rows) {
      const key = `${r.venue}|${r.id}`, v = out.get(key), said = v ? withLine(v, r, gameLines, ctx!.refs.has(key), now) : null;
      if (v && said !== v) out.set(key, said!);
    }
    ownKept.set(base, out);
  }
  return out;
}
const ownKept = new WeakMap<Shown, Shown>();
/** kpm156: the way from every stored question to this board's BUYs, with a count at each gate, over what a visitor sees. */
export function boardFunnel(s: Stored, ctx: VerdictContext | null, board: Board, now: number): BoardFunnel {
  const checkOf = pairCheckOf(ctx?.series, ctx?.pays, ctx?.points);
  const own = ctx?.own ? new Set([...ctx.own.rows].filter(([, r]) => ctx.own!.groups[r.group]).map(([id]) => id)) : null;
  const shown = boardVerdicts(s, ctx, now);
  return funnelOf(board, s.rows, {
    other: (r) => otherSide(r, s),
    oneBet: (r) => {
      const there = twinOf(r, s);
      return !!there && (r.venue === "kalshi" ? checkOf(r, there) : checkOf(there, r)).same;
    },
    ref: (key) => ctx?.refs.get(key) ?? null,
    cells: ctx?.cells ?? [],
    ladders: shownKept.get(rawVerdicts(s, ctx, now))!.ladders,
    shown,
    own,
  }, now);
}
/** buys14: the same verdicts without our own forecasts, for the record writers, which keep the rules they registered. */
export function recordVerdicts(s: Stored, ctx: VerdictContext | null, now: number): Map<string, ShownVerdict> {
  return shownView(s, ctx, now, "board");
}
/**
 * The bets6 view without the bets7 history gate: the ladder forward record (2026-12-19-bets6-ladder-forward) keeps
 * writing the ladder BUYs of the rule it registered (bet-verdict-job.server.ts).
 */
export function ladderVerdicts(s: Stored, ctx: VerdictContext | null, now: number): Map<string, ShownVerdict> {
  return shownView(s, ctx, now, "ladder");
}

async function decorate(rows: BoardBet[], s: Stored, moods?: ReadonlyMap<string, MoodChipIn>, verdicts?: ReadonlyMap<string, ShownVerdict>): Promise<BoardRowOut[]> {
  const out: BoardRowOut[] = [];
  for (const r of rows) {
    const side = otherSide(r, s);
    out.push({
      verdict: verdicts?.get(`${r.venue}|${r.id}`) ?? null,
      mood: moods?.get(`${r.venue}|${r.eventId}`) ?? null,
      ...r,
      subject: subjectOf(r.category, r.event),
      dollarsDay: dollarsDay(r),
      spread: spreadOf(r.bid, r.ask),
      spreadAfterFees: spreadAfterFees(r.venue, r.bid, r.ask, r.feeRate),
      cal: await calibrationFor(r.venue, r.price),
      other: side ? { ...side, ...crossGap(r, side) } : null,
    });
  }
  return out;
}

async function testedPicks(venue: "kalshi" | "polymarket", open: BoardBet[], s: Stored, verdicts?: ReadonlyMap<string, ShownVerdict>): Promise<TestedPicks> {
  const tests: TestedPicks["tests"] = [];
  let paidBands: Array<{ from: number; to: number }> = [];
  try {
    const r = (await import("./bets-backtest.ts")).betsBacktest;
    paidBands = r[venue].bands.filter((b) => b.verdict === "paid").map((b) => ({ from: b.from, to: b.to }));
    tests.push({ id: r.registerId, name: "Buying the likelier side a day before the close", verdict: paidBands.length ? "passed" : "did not pass", said: paidBands.length ? `Paid in ${paidBands.map((b) => `${Math.round(b.from * 100)}-${Math.round(Math.min(1, b.to) * 100)}`).join(", ")} in 100.` : `No band paid (overall ${(r[venue].overall.result * 100).toFixed(1)}¢ a share over ${r[venue].markets} bets).` });
  } catch {
    // Not readable: no picks from it.
  }
  if (venue === "kalshi") {
    try {
      const k = (await import("./kalshi-fills-results.ts")).kalshiFills;
      tests.push({ id: "2026-12-02-kalshi-longshot-fills", name: "Long shots and resting favourite orders", verdict: k.armA.pass || k.armB.pass ? "passed" : "did not pass", said: String(k.armA.verdict).split(". ")[0] });
    } catch {
      /* left out */
    }
    try {
      const d = (await import("./archive-discover-results.ts")).archiveDiscover;
      tests.push({ id: "2026-12-02-archive-discover-confirm", name: "Mispriced kinds of bet found early, checked later", verdict: "did not pass", said: String(d.verdict.kalshi ?? "").split(". ")[0] });
    } catch {
      /* left out */
    }
  } else {
    try {
      const c = (await import("./calibration-results.ts")).calibration;
      tests.push({ id: c.registerId, name: "Better than the price (recalibrating Polymarket)", verdict: c.polymarket.passed.length ? "passed" : "did not pass", said: c.polymarket.passed.length ? `Passed: ${c.polymarket.passed.join(", ")}.` : "No correction beat the price on later data." });
    } catch {
      /* left out */
    }
  }
  tests.push({ id: "2026-12-06-cross-venue-lead-lag", name: "Whether one exchange moves first", verdict: "running", said: "A forward record filling in; it decides nothing until its count is reached." });
  if (venue === "kalshi") {
    try {
      const l = (await import("./pm-fair-value-results.ts")).pmPriceLadder;
      const found = l.arms.filter((a) => a.verdict === "EDGE FOUND");
      tests.push({ id: l.registerId, name: "The site's own coin, S&P 500, 10-year and claims data against the price a day out", verdict: found.length ? "passed" : "did not pass", said: l.headline });
    } catch {
      /* left out */
    }
  }
  tests.push({ id: "2026-12-07-pm-source-vs-mid-forward", name: "Every outside source against the quote a day before the close", verdict: "running", said: "A forward record from 2026-12-08; it decides nothing until a source has 100 settled questions." });
  // Picks only from a band that passed: the likelier side priced inside it, with a two-sided quote.
  const picked = paidBands.length
    ? open.filter((b) => {
        if (b.bid == null || b.ask == null || b.price == null) return false;
        const chance = Math.max(b.price, 1 - b.price);
        return paidBands.some((band) => chance >= band.from && chance < band.to);
      }).sort((a, b) => dollarsDay(b) - dollarsDay(a)).slice(0, BOARD_RULE.lead)
    : [];
  return { rows: await decorate(picked, s, undefined, verdicts), tests };
}

// ------------------------------------------------------------------ the coverage mood per event (bets4)

/**
 * The stored coverage mood of every event that has one from the last day (sentiment4 writes bet_mood; a page view never
 * computes one): only the first outcome's word, story count and label, so the read stays small. Kept five minutes per
 * server instance like the stored list; a failed read (an older database) gives no moods, never an error.
 */
export const MOOD_MAP_SQL = `select venue, event_id, mood->'moods'->0->>'word' as word, mood->'moods'->0->>'n' as n, mood->'moods'->0->>'label' as label
  from bet_mood where at > now() - interval '1 day' and jsonb_typeof(mood->'moods') = 'array'`;
const moodKept = new WeakMap<object, { at: number; p: Promise<Map<string, MoodChipIn>> }>();
export function moodMap(sql: Sql, now = Date.now()): Promise<Map<string, MoodChipIn>> {
  const k = moodKept.get(sql as object);
  if (k && now - k.at < BOARD_KEPT_MS) return k.p;
  const p = (async () => {
    const raw = (await sql.query(MOOD_MAP_SQL).catch(() => [])) as unknown as Array<Record<string, unknown>>;
    const out = new Map<string, MoodChipIn>();
    for (const r of raw) {
      const n = Number(r.n);
      if (!r.word || !Number.isFinite(n)) continue;
      out.set(`${String(r.venue)}|${String(r.event_id)}`, { word: String(r.word), n, label: String(r.label ?? "") });
    }
    return out;
  })();
  moodKept.set(sql as object, { at: now, p });
  return p;
}

/**
 * bets4: the coverage mood of each question on a page of the question list, from the same five-minute mood map as the
 * board. A field question's key names its event (e:EVENT); a single bet's (b:ID) event is read in one small query for
 * the page's rows. Edits the rows in place; a failed read leaves them without a mood.
 */
export async function attachQuestionMoods(sql: Sql, rows: Array<{ venue: string; key: string; mood?: MoodChipIn | null }>, now = Date.now()): Promise<void> {
  if (!rows.length) return;
  try {
    const moods = await moodMap(sql, now);
    if (!moods.size) return;
    const singles = rows.filter((r) => r.key.startsWith("b:"));
    const eventOf = new Map<string, string>();
    if (singles.length) {
      const got = (await sql.query(`select b.venue, b.id, b.event_id from bets b join unnest($1::text[], $2::text[]) as k(venue, id) on b.venue = k.venue and b.id = k.id`, [singles.map((r) => r.venue), singles.map((r) => r.key.slice(2))])) as unknown as Array<{ venue: string; id: string; event_id: string }>;
      for (const g of got) eventOf.set(`${g.venue}|${g.id}`, String(g.event_id));
    }
    for (const r of rows) {
      const ev = r.key.startsWith("e:") ? r.key.slice(2) : eventOf.get(`${r.venue}|${r.key.slice(2)}`);
      r.mood = ev ? (moods.get(`${r.venue}|${ev}`) ?? null) : null;
    }
  } catch {
    /* rows keep no mood */
  }
}

/** How long a page of questions waits for its marks when this server already holds the board they are read from. */
export const MARKS_WAIT_MS = 150;

type MarkedRow = { venue: string; key: string; top: Array<{ id: string }>; /** kpm5: where a shown outcome's name and its rule differ. */ clash?: string[]; /** Its stated end is when the event starts. */ starts?: boolean; mood?: MoodChipIn | null; verdict?: (ShownVerdict & { outcome: string | null }) | null };

/**
 * tabs28: puts the verdicts and moods on a page of questions only when they are at hand, and says whether it did. They
 * are read from the whole board (20,000 bets, 70,000 record rows), which a server that does not hold it takes 2 to 4 s
 * to put together; the list used to wait for that (4.6 s on Kalshi, live check of 2026-12-21, its own query 1.1 s).
 * When they are not at hand the board is not started here either: the page asks for them next (questionMarks).
 */
export async function attachMarksAtHand(sql: Sql, rows: MarkedRow[], now = Date.now(), waitMs = MARKS_WAIT_MS): Promise<boolean> {
  if (!rows.length) return true;
  const k = kept.get(sql as object);
  if (!k || now - k.at >= BOARD_KEPT_MS) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), waitMs)));
  const marks = await Promise.race([questionMarks(sql, rows, now), late]);
  clearTimeout(timer);
  if (!marks) return false;
  for (const r of rows) Object.assign(r, marks[`${r.venue}|${r.key}`]);
  return true;
}

/** Each question's verdict and coverage mood, by "venue|key". Works on copies: the rows given are left as they are. */
export async function questionMarks(sql: Sql, rows: ReadonlyArray<Pick<MarkedRow, "venue" | "key" | "top">>, now = Date.now()): Promise<Record<string, Pick<MarkedRow, "mood" | "verdict" | "clash" | "starts">>> {
  const copies: MarkedRow[] = rows.map((r) => ({ venue: r.venue, key: r.key, top: r.top.map((o) => ({ id: o.id })) }));
  const [marks] = await Promise.all([ruleMarks(sql, rows.flatMap((r) => r.top.map((o) => ({ venue: r.venue, id: o.id })))), attachQuestionMoods(sql, copies, now), attachQuestionVerdicts(sql, copies, now)]);
  for (const r of copies) {
    const ids = r.top.map((o) => o.id);
    r.clash = marksOf(marks, r.venue, ids);
    r.starts = startsOf(marks, r.venue, ids);
  }
  return Object.fromEntries(copies.map((r) => [`${r.venue}|${r.key}`, { mood: r.mood ?? null, verdict: r.verdict ?? null, ...(r.clash?.length ? { clash: r.clash } : {}), ...(r.starts ? { starts: true } : {}) }]));
}

/**
 * bets5: the verdict of each question on a page of the question list: the BUY with the largest edge among the
 * question's stored outcomes (a field's every outcome: e:EVENT; a single bet: b:ID), named; else NO BET with the
 * reason of its first listed outcome. Reads the board's verdicts (no query beyond the shared board and context reads).
 * Edits the rows in place; a failed read leaves them without a verdict.
 */
export async function attachQuestionVerdicts(sql: Sql, rows: Array<{ venue: string; key: string; top: Array<{ id: string }>; verdict?: (ShownVerdict & { outcome: string | null }) | null }>, now = Date.now()): Promise<void> {
  if (!rows.length) return;
  try {
    const s = await visitorBoard(sql, now);
    const ctx = await verdictContext(sql, now).catch(() => null);
    const verdicts = buysAtSide(s.rows, boardVerdicts(s, ctx, now));
    const byEvent = new Map<string, BoardBet[]>();
    const byId = new Map<string, BoardBet>();
    for (const r of s.rows) {
      byId.set(`${r.venue}|${r.id}`, r);
      const k = `${r.venue}|${r.eventId}`;
      const xs = byEvent.get(k);
      if (xs) xs.push(r);
      else byEvent.set(k, [r]);
    }
    const name = (r: BoardBet) => (r.outcome && r.outcome !== r.event ? r.outcome : null);
    for (const q of rows) {
      const own = q.key.startsWith("e:") ? (byEvent.get(`${q.venue}|${q.key.slice(2)}`) ?? []) : [byId.get(`${q.venue}|${q.key.slice(2)}`)].filter((x): x is BoardBet => !!x);
      let best: { r: BoardBet; v: ShownVerdict } | null = null;
      for (const r of own) {
        const v = verdicts.get(`${r.venue}|${r.id}`);
        if (v && v.call !== "NO BET" && (!best || (v.edge ?? -Infinity) > (best.v.edge ?? -Infinity))) best = { r, v };
      }
      if (best) {
        q.verdict = { ...best.v, outcome: name(best.r) };
        continue;
      }
      const first = own.find((r) => r.id === q.top[0]?.id) ?? own[0];
      const v = first ? verdicts.get(`${first.venue}|${first.id}`) : undefined;
      q.verdict = v ? { ...v, outcome: first ? name(first) : null } : null;
    }
  } catch {
    /* rows keep no verdict */
  }
}

/** The board for one exchange tab: the lead lists, the subjects with counts, one page of a subject and filter, and the tested picks. */
export async function marketBoard(sql: Sql, q: BoardQuery, now = Date.now()): Promise<MarketBoard> {
  // "both": the Both-exchanges tab. Its rows are the Kalshi side of every question stored on both exchanges by the
  // strict match key, each with the Polymarket side and the gap after fees.
  const both = q.venue === "both";
  const venue = q.venue === "polymarket" ? "polymarket" : "kalshi";
  // The most traded bets show their newer hot read (stage E); display only.
  const s = await visitorBoard(sql, now);
  const shutMine = s.shut.filter((r) => r.venue === venue).sort((a, b) => dollarsDay(b) - dollarsDay(a));
  const mine = both ? s.rows.filter((r) => r.venue === "kalshi" && !!r.matchKey && s.matched.has(r.matchKey)) : s.rows.filter((r) => r.venue === venue);
  const lead = leadLists(mine, now);
  const betsOnly = q.bets === true;
  const query = { q: String(q.q ?? "").slice(0, 200), within: Math.max(0, Number(q.within) || 0), minDollars: Math.max(0, Number(q.minDollars) || 0), sort: ["closing", "spread", "chance", "gap", "edge"].includes(String(q.sort)) ? String(q.sort) : betsOnly ? "edge" : both ? "gap" : "volume" };
  const gapOf = (r: BoardBet) => {
    const side = otherSide(r, s);
    // kpm1: the order puts the widest gap first only among pairs whose two quotes may be compared (quote-age.ts).
    if (!side || tooOldToCompare([{ venue: r.venue, at: r.seenAt }, { venue: side.venue, at: side.seenAt }], now)) return null;
    return crossGap(r, side).afterFees;
  };
  // bets5: every open market's verdict (one context read per five minutes; pure arithmetic after).
  const ctx = await verdictContext(sql, now).catch(() => null);
  const easy = await import("@/lib/card20/easy.server").then((m) => m.easyOn(sql)).catch(() => false);
  const verdicts = withWaits(s.rows, buysAtSide(s.rows, boardVerdicts(s, ctx, now)), easy);
  const isBuy = (r: BoardBet) => verdicts.get(`${r.venue}|${r.id}`)?.call !== undefined && verdicts.get(`${r.venue}|${r.id}`)?.call !== "NO BET";
  // bets6: the BUY filters (edge size, record), read only with "Bets only".
  const record = boardRecord(ctx, both ? "kalshi" : venue);
  const worse = new Set(record.kinds.filter((k) => k.worse).map((k) => k.kind));
  const minEdge = Math.max(0, Math.min(0.25, Number(q.minEdge) || 0));
  const keepBuy = (r: BoardBet) => {
    const v = verdicts.get(`${r.venue}|${r.id}`);
    if (!v || v.call === "NO BET") return false;
    if (minEdge && (v.edge ?? 0) < minEdge - 1e-9) return false;
    return !(q.trusted === true && v.kind && worse.has(v.kind));
  };
  const narrowed = narrowRows(subjectRows(mine, { subject: q.subject, filter: q.filter }, now, s.matched, s.modelled), query, now).filter((r) => !betsOnly || keepBuy(r));
  const sorted = query.sort === "edge" ? byEdge(narrowed.map((r) => ({ r, verdict: verdicts.get(`${r.venue}|${r.id}`) ?? null, dollarsDay: dollarsDay(r) }))).map((x) => x.r) : sortRows(narrowed, query.sort, gapOf);
  // card3 (register 2026-12-31-card3-long-waits-last): in the two orders by gain, two bets that tie money up for over 90 days
  // stand after the others that gain. A question with no gap left after fees stays below them all.
  const all = query.sort === "edge" ? longLast(sorted, (r) => verdicts.get(`${r.venue}|${r.id}`)?.wait, now) : query.sort === "gap" ? gapsLongLast(sorted, gapOf, (r) => laterClose(r.closesAt, otherSide(r, s)?.closesAt), now) : sorted;
  const bySubject: Record<string, number> = {};
  let betsTotal = 0;
  for (const r of mine) {
    if (!isBuy(r)) continue;
    betsTotal += 1;
    const subj = subjectOf(r.category, r.event);
    bySubject[subj] = (bySubject[subj] ?? 0) + 1;
  }
  // Paging is never capped: every open market a filter keeps can be reached.
  const offset = Math.max(0, Math.min(Math.floor(Number(q.offset) || 0), Math.max(0, all.length - 1)));
  const open = mine.filter((b) => b.price != null && (!b.closesAt || Date.parse(b.closesAt) > now));
  const moods = await moodMap(sql, now);
  const soFarPart = both ? null : await boardSoFar(sql, ctx, venue, mine.map((r) => verdicts.get(`${r.venue}|${r.id}`)), now);
  const shown = { movers: await decorate(lead.movers, s, moods, verdicts), fresh: await decorate(lead.fresh, s, moods, verdicts), closing: await decorate(lead.closing, s, moods, verdicts), volume: await decorate(lead.volume, s, moods, verdicts), rows: await decorate(all.slice(offset, offset + PAGE), s, moods, verdicts) };
  await attachRules(sql, [...shown.movers, ...shown.fresh, ...shown.closing, ...shown.volume, ...shown.rows]);
  return {
    venue: both ? "both" : venue,
    asOf: both ? [s.asOf.kalshi, s.asOf.polymarket].filter((x): x is string => !!x).sort()[0] ?? null : s.asOf[venue],
    lead: { movers: shown.movers, fresh: shown.fresh, closing: shown.closing, volume: shown.volume, setAside: lead.setAside },
    subjects: subjectCounts(mine, now, s.matched, s.modelled),
    rows: shown.rows,
    total: all.length,
    offset,
    picks: both ? { rows: [], tests: [] } : await testedPicks(venue, open, s, verdicts),
    query,
    pageSize: PAGE,
    read: s.rows.length,
    capped: s.rows.length >= BOARD_ROW_LIMIT,
    rule: BOARD_RULE,
    bets: { on: betsOnly, total: betsTotal, bySubject, ...((q.subject ? bySubject[q.subject] ?? 0 : betsTotal) === 0 ? { why: (ctx?.afterWords ? noBuySentenceNow : noBuySentence)(q.subject, new Date(now).toISOString().slice(0, 10)) } : {}), ...(!q.subject && betsTotal === 0 ? emptyNow(s, ctx, both ? "both" : venue, now) : {}) },
    record,
    ...(soFarPart ? { soFar: soFarPart } : {}),
    ...(venue === "kalshi" && ctx?.own ? { own: Object.entries(ctx.own.groups).map(([g, x]) => `${g === "Props" ? "Player props" : g}: ${x.record}.`) } : {}),
    buyFilters: { minEdge, trusted: q.trusted === true, worse: [...worse] },
    ...(!both && shutMine.length ? { notTrading: { n: shutMine.length, counts: shutCounts(shutMine), rows: shutMine.slice(0, 20) } } : {}),
  };
}

/** kpm156: a board with no BUY says what stopped it. A count that fails leaves the older sentence. */
function emptyNow(s: Stored, ctx: VerdictContext | null, board: Board, now: number): { now?: string } {
  const kept = emptyKept.get(s)?.[board];
  if (kept && now >= kept.at && now - kept.at < 60_000) return kept.said;
  let said: { now?: string } = {};
  try {
    const line = emptyLine(boardFunnel(s, ctx, board, now), now);
    if (line) said = { now: line };
  } catch {
    /* the older sentence stands */
  }
  emptyKept.set(s, { ...emptyKept.get(s), [board]: { at: now, said } });
  return said;
}
/** Worked out once a minute for a board, since it walks every stored row. */
const emptyKept = new WeakMap<Stored, Partial<Record<Board, { at: number; said: { now?: string } }>>>();

/** kpm151: the counts behind "How good are these BUYs so far" on one exchange's tab. */
async function boardSoFar(sql: Sql, ctx: VerdictContext | null, venue: "kalshi" | "polymarket", said: ReadonlyArray<ShownVerdict | undefined>, now: number): Promise<SoFar> {
  const count: Record<string, number> = {};
  for (const v of said) if (v && v.call !== "NO BET" && v.kind) count[v.proven ? "own" : v.kind] = (count[v.proven ? "own" : v.kind] ?? 0) + 1;
  const today = new Date(now).toISOString().slice(0, 10);
  const rec = ctx?.record, own = rec?.own;
  return soFar({ venue, name: venue === "kalshi" ? "Kalshi" : "Polymarket", now: count, written: await writtenKept(sql, now), hits: { ...rec?.byVenue?.[venue] }, states: { cross: own?.cross?.state, history: own?.history?.state, fair: own?.fair?.state }, ladderWords: ctx?.ladderWords ?? null, own: venue === "kalshi" ? ownLine(today) : null, passed: venue === "kalshi" ? [...Object.keys(ctx?.own?.groups ?? {}).map((g) => (g === "Props" ? "player props" : g.toLowerCase())), ...(ctx?.coinBuys?.venues.includes("kalshi") ? ["Bitcoin and Ether"] : [])] : ctx?.coinBuys?.venues.includes(venue) ? ["Bitcoin and Ether"] : [], today });
}

/** bets6: each edge kind's written BUYs on this exchange so far (every exchange's when the record has no split yet). */
export function boardRecord(ctx: Pick<VerdictContext, "record" | "ladderWords"> | null, venue: string): BoardRecord {
  const rec = ctx?.record;
  const kinds: BoardRecord["kinds"] = EDGE_KINDS.map((kind) => {
    const h = rec?.byVenue?.[venue]?.[kind] ?? rec?.own?.[kind]?.hits ?? null;
    const state = rec?.own?.[kind]?.state;
    // tests1: counts only while the test is open, and no kind is held against its running result.
    return { kind, name: EDGE_NAMES[kind], words: openState(state) ? countWords(h) : hitWords(h), worse: state === "did not pass", graded: h?.graded ?? 0 };
  });
  // bets6: the ladder edge's own record (register 2026-12-19-bets6-ladder-forward), every exchange.
  kinds.push({ kind: "ladder", name: EDGE_NAMES.ladder, words: ctx?.ladderWords ?? "none graded yet", worse: false, graded: Number(/^([\d,]+) graded/.exec(ctx?.ladderWords ?? "")?.[1]?.replace(/,/g, "") ?? 0) });
  kinds.sort((a, b) => Number(b.worse) - Number(a.worse) || b.graded - a.graded);
  return { registerId: VERDICT_ID, kinds };
}

// ------------------------------------------------------------------ one event

export type EventView = {
  venue: string;
  eventId: string;
  title: string;
  url: string;
  exclusive: boolean;
  seenAt: string | null;
  outcomes: Array<{ id: string; outcome: string; price: number | null; bid: number | null; ask: number | null; feeRate: number | null; volumeDay: number; closesAt: string | null; /** Its exchange said it is not trading, and why (kpm2-b). */ shut?: ShutWhy }>;
  stack: Array<{ label: string; price: number; share: number }>;
  sum: SumCheck | null;
};

/** The SQL an event page reads; exported so the PGLite test can EXPLAIN it. */
export const EVENT_SQL = `select id, event, outcome, price, bid, ask, fee_rate, volume_day, closes_at, url, exclusive, seen_at from bets where venue = $1 and event_id = $2 order by price desc nulls last, id limit 200`;

/** Every stored market of one event, its stacked chances and, for a one-winner field, the sum check. null when not stored. */
export async function eventView(sql: Sql, venueIn: string, eventId: string): Promise<EventView | null> {
  const venue = venueIn === "polymarket" ? "polymarket" : "kalshi";
  if (!eventId || eventId.length > 200) return null;
  const raw = (await sql.query(EVENT_SQL, [venue, eventId])) as unknown as Array<Record<string, unknown>>;
  if (!raw.length) return null;
  const outcomes = raw.map((r) => ({ id: String(r.id), outcome: spellCities(String(r.outcome ?? ""), eventId, String(r.event ?? "")), price: unit(r.price), bid: unit(r.bid), ask: unit(r.ask), feeRate: num(r.fee_rate), volumeDay: num(r.volume_day) ?? 0, closesAt: iso(r.closes_at) }));
  const store = await readShut(sql);
  raw.forEach((r, i) => {
    const e = shutNow(store, { venue, id: String(r.id), seenAt: iso(r.seen_at) });
    if (e) (outcomes[i] as EventView["outcomes"][number]).shut = e.why;
  });
  // A field with a market nobody can trade has no sum to buy.
  const allOpen = !(outcomes as EventView["outcomes"]).some((o) => o.shut);
  const exclusive = raw.some((r) => r.exclusive === true);
  // kpm1: the group is as old as its oldest price (it said the newest read for every market of the event).
  const seenAt = oldestRead(raw.map((r) => iso(r.seen_at)));
  return {
    venue,
    eventId,
    title: spellCities(String(raw[0].event ?? ""), eventId),
    url: String(raw[0].url ?? ""),
    exclusive,
    seenAt,
    outcomes,
    stack: exclusive && allOpen ? stackedShares(outcomes) : [],
    sum: exclusive && allOpen && outcomes.length > 1 ? sumCheck(venue, outcomes) : null,
  };
}

// ------------------------------------------------------------------ one market, opened

export type MarketExtras = {
  venue: string;
  id: string;
  at: string;
  /** A week of prices, oldest first, and where they came from. */
  history: number[];
  historyNote: string;
  openInterest: number | null;
  openInterestUnit: "contracts" | "dollars" | null;
  rules: string;
  sources: Array<{ name: string; url: string }>;
  cal: CalView | null;
  /** The order book (Kalshi's; Polymarket's Yes-token book since 2026-12-07). The fee table and the series below: Kalshi only. */
  depth: Depth | null;
  feeCents: Array<{ contracts: number; cents: number }> | null;
  series: SeriesPast[];
  /** Polymarket only: the share of Yes shares held by the ten largest holders, and the largest trades of the day. */
  holders: { top10Share: number; holders: number; basis: string } | null;
  trades: BigTrade[];
  /** Kalshi only (2026-12-07): the market's most recent trades, and the series' frequency, contract and fee type. Absent from an older server. */
  recent?: Trade[];
  seriesMeta?: SeriesMeta | null;
  /** When the event is expected to be decided (Kalshi expected_expiration_time), where it differs from the close. */
  eventTime?: string | null;
  /** kpm4: what the listing's rules say on the points a visitor needs; from the live answer, else as stored. */
  terms?: Terms | null;
  note: string;
};

const extrasKept = new Map<string, { at: number; p: Promise<MarketExtras> }>();
export const EXTRAS_KEPT_MS = 5 * 60_000;

/** The reads made when a visitor opens one market on the board. Shared for five minutes per market. */
export function marketExtras(sql: Sql, venueIn: string, id: string, now = Date.now()): Promise<MarketExtras> {
  const venue = venueIn === "polymarket" ? "polymarket" : "kalshi";
  const key = `${venue}|${id}`;
  for (const [k, v] of extrasKept) if (now - v.at > EXTRAS_KEPT_MS) extrasKept.delete(k);
  const hit = extrasKept.get(key);
  if (hit) return hit.p;
  const p = readExtras(sql, venue, String(id).slice(0, 120), Date.now() + 12000);
  extrasKept.set(key, { at: now, p });
  p.catch(() => extrasKept.delete(key));
  return p;
}

const booksKept = new Map<string, { at: number; p: Promise<MarketBook> }>();
export type MarketBook = { venue: string; id: string; at: string; depth: Depth | null; note: string };
/**
 * bets8: the order book alone of one market (the other leg of a pair BUY that a visitor opened), for the two-book fill
 * line. Kalshi: one orderbook request; Polymarket: the market's Yes token (one gamma request) then its book (one CLOB
 * request). The opened market's own kept read is reused when it is there. Shared for two minutes per market; inside the
 * same paced queue and refusal hold as every other read.
 */
export function marketBook(venueIn: string, idIn: string, now = Date.now()): Promise<MarketBook> {
  const venue = venueIn === "polymarket" ? "polymarket" : "kalshi";
  const id = String(idIn).slice(0, 120);
  const key = `${venue}|${id}`;
  for (const [k, v] of booksKept) if (now - v.at > 2 * 60_000) booksKept.delete(k);
  const hit = booksKept.get(key);
  if (hit) return hit.p;
  const opened = extrasKept.get(key);
  const p = opened && now - opened.at <= 2 * 60_000 ? opened.p.then((x) => ({ venue, id, at: x.at, depth: x.depth, note: "" })) : readBook(venue, id, Date.now() + 8000);
  booksKept.set(key, { at: now, p });
  p.catch(() => booksKept.delete(key));
  return p;
}

async function readBook(venue: "kalshi" | "polymarket", id: string, deadline: number): Promise<MarketBook> {
  const out: MarketBook = { venue, id, at: new Date().toISOString(), depth: null, note: "" };
  const host = hostOf(venue === "kalshi" ? KALSHI : GAMMA);
  if (refusedSince(host) != null) return { ...out, note: "refused a short while ago; not asked again yet" };
  const get = (url: string) => getJson(url, { timeoutMs: Math.min(6000, Math.max(500, timeLeft(deadline))), share: "live" });
  if (venue === "kalshi") {
    const book = await get(`${KALSHI}/markets/${encodeURIComponent(id)}/orderbook?depth=12`);
    out.depth = parseKalshiBook(book.body);
    if (isRefusal(book.status)) out.note = "Kalshi refused the read";
    return out;
  }
  const m = await get(`${GAMMA}/markets?id=${encodeURIComponent(id)}`);
  const market = Array.isArray(m.body) ? (m.body[0] as Record<string, unknown> | undefined) : undefined;
  let tokens: unknown = market?.clobTokenIds;
  try {
    if (typeof tokens === "string") tokens = JSON.parse(tokens);
  } catch {
    tokens = null;
  }
  const yes = Array.isArray(tokens) ? String(tokens[0] ?? "") : "";
  if (!yes || isRefusal(m.status) || timeLeft(deadline) < 800) return { ...out, note: isRefusal(m.status) ? "Polymarket refused the read" : "Polymarket did not answer in time" };
  const book = await get(`${CLOB}/book?token_id=${encodeURIComponent(yes)}`);
  out.depth = parsePolyBook(book.body);
  if (isRefusal(book.status)) out.note = "Polymarket refused the read";
  return out;
}

async function readExtras(sql: Sql, venue: "kalshi" | "polymarket", id: string, deadline: number): Promise<MarketExtras> {
  const [row] = (await sql.query(`select b.id, b.event_id, b.price, b.ask, b.open_interest, b.fee_rate, r.rule, to_jsonb(r)->'terms' as terms from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id where b.venue = $1 and b.id = $2`, [venue, id])) as unknown as Array<Record<string, unknown>>;
  const out: MarketExtras = { venue, id, at: new Date().toISOString(), history: [], historyNote: "", openInterest: row ? num(row.open_interest) : null, openInterestUnit: row && num(row.open_interest) != null ? "contracts" : null, rules: "", sources: [], cal: await calibrationFor(venue, row ? unit(row.price) : null), depth: null, feeCents: null, series: [], holders: null, trades: [], note: "" };
  if (!row) {
    out.note = "This market is no longer in the stored list.";
    return out;
  }
  // kpm177: the added sentences only while their switch is on; off, the panel is as before whatever is stored.
  const told = await shownTerms(sql, venue);
  out.terms = told(storedTerms(venue, row.rule as string | null, row.terms));
  const get = (url: string) => getJson(url, { timeoutMs: Math.min(8000, Math.max(500, timeLeft(deadline))), share: "live" });
  const host = hostOf(venue === "kalshi" ? KALSHI : GAMMA);
  if (refusedSince(host) != null) {
    out.note = `${venue === "kalshi" ? "Kalshi" : "Polymarket"} refused a request from this site a short while ago, so it is not asked again yet.`;
    return out;
  }
  let refused = false;
  if (venue === "kalshi") {
    out.feeCents = kalshiFeeCents(unit(row.ask) ?? unit(row.price), num(row.fee_rate));
    const series = String(row.event_id ?? id).split("-")[0];
    const [m, book] = await Promise.all([get(`${KALSHI}/markets/${encodeURIComponent(id)}`), get(`${KALSHI}/markets/${encodeURIComponent(id)}/orderbook?depth=12`)]);
    refused ||= isRefusal(m.status) || isRefusal(book.status);
    const market = (m.body as { market?: Record<string, unknown> } | null)?.market;
    if (market) {
      out.terms = told(kalshiTerms(market), market) ?? out.terms;
      const due = typeof market.expected_expiration_time === "string" ? Date.parse(market.expected_expiration_time) : NaN;
      const close = typeof market.close_time === "string" ? Date.parse(market.close_time) : NaN;
      out.eventTime = Number.isFinite(due) && (!Number.isFinite(close) || Math.abs(close - due) >= 3600000) ? new Date(due).toISOString() : null;
      out.rules = [market.rules_primary, market.rules_secondary].filter((x) => typeof x === "string" && x).join(" ").replace(/\s+/g, " ").slice(0, 1500);
      const oi = num(market.open_interest_fp) ?? num(market.open_interest);
      if (oi != null) {
        out.openInterest = oi;
        out.openInterestUnit = "contracts";
      }
    }
    out.depth = parseKalshiBook(book.body);
    if (!refused && timeLeft(deadline) > 1500) {
      const nowS = Math.floor(Date.now() / 1000);
      // Each of these takes its turn in the paced queue (400 ms apart); the trades read was added 2026-12-07.
      const [s, hist, candles, trades] = await Promise.all([
        get(`${KALSHI}/series/${encodeURIComponent(series)}`),
        get(`${KALSHI}/markets?series_ticker=${encodeURIComponent(series)}&status=settled&limit=20`),
        get(`${KALSHI}/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(id)}/candlesticks?start_ts=${nowS - 7 * 86400}&end_ts=${nowS}&period_interval=60`),
        get(`${KALSHI}/markets/trades?ticker=${encodeURIComponent(id)}&limit=20`),
      ]);
      refused ||= isRefusal(s.status) || isRefusal(hist.status) || isRefusal(candles.status) || isRefusal(trades.status);
      out.sources = parseSettlementSources(s.body);
      out.seriesMeta = parseSeriesMeta(s.body);
      out.recent = parseKalshiTrades(trades.body);
      out.series = parseSeriesHistory(hist.body);
      out.history = parseKalshiCandles(candles.body).filter((_, i, a) => i % 2 === 0 || i === a.length - 1);
      out.historyNote = out.history.length ? "Kalshi hourly candles, the middle of the closing bid and ask (else the last trade), every second hour" : "";
    }
  } else {
    const m = await get(`${GAMMA}/markets?id=${encodeURIComponent(id)}`);
    refused ||= isRefusal(m.status);
    const market = Array.isArray(m.body) ? (m.body[0] as Record<string, unknown> | undefined) : undefined;
    if (market) {
      out.terms = told(polymarketTerms(market), market) ?? out.terms;
      out.rules = typeof market.description === "string" ? market.description.replace(/\s+/g, " ").trim().slice(0, 1500) : "";
      if (typeof market.resolutionSource === "string" && /^https?:\/\//.test(market.resolutionSource)) out.sources = [{ name: hostOf(market.resolutionSource), url: market.resolutionSource }];
      let tokens: unknown = market.clobTokenIds;
      try {
        if (typeof tokens === "string") tokens = JSON.parse(tokens);
      } catch {
        tokens = null;
      }
      const yes = Array.isArray(tokens) ? String(tokens[0] ?? "") : "";
      const no = Array.isArray(tokens) ? String(tokens[1] ?? "") : "";
      const condition = typeof market.conditionId === "string" && /^0x[0-9a-fA-F]{64}$/.test(market.conditionId) ? market.conditionId : "";
      if (!refused && yes && timeLeft(deadline) > 1500) {
        // The Yes token's book (added 2026-12-07) is drawn as depth, as Kalshi's is.
        const [h, oi, book] = await Promise.all([get(`${CLOB}/prices-history?market=${encodeURIComponent(yes)}&interval=1w&fidelity=60`), condition ? get(`${DATA}/oi?condition=${condition}`) : Promise.resolve({ status: 0, body: null }), get(`${CLOB}/book?token_id=${encodeURIComponent(yes)}`)]);
        refused ||= isRefusal(h.status) || isRefusal(oi.status) || isRefusal(book.status);
        out.depth = parsePolyBook(book.body);
        out.history = historyPrices(h.body);
        out.historyNote = out.history.length ? "Polymarket's hourly Yes price, every second hour" : "";
        const { parsePmOi } = await import("./outside/polymarket-history.ts");
        const v = condition ? parsePmOi(oi.body, condition) : null;
        if (v != null) {
          out.openInterest = v;
          out.openInterestUnit = "dollars";
        }
      }
      if (!refused && condition && timeLeft(deadline) > 1500) {
        const { parseHolders, holderSide, parseTrades, dayTrades, tradeFloor, HOLDER_LIMIT } = await import("./outside/polymarket-flow.ts");
        const [hold, tr] = await Promise.all([
          get(`${DATA}/holders?condition=${condition}&limit=${HOLDER_LIMIT}`),
          get(`${DATA}/trades?condition=${condition}&filter_type=CASH&filter_amount=${tradeFloor(num(market.volume24hr))}&limit=500`),
        ]);
        refused ||= isRefusal(hold.status) || isRefusal(tr.status);
        const side = hold.status === 200 ? holderSide(parseHolders(hold.body), yes, no, market.negRisk === true) : null;
        if (side && side.total > 0) out.holders = { top10Share: side.top10 / side.total, holders: side.holders, basis: side.basis };
        if (tr.status === 200) {
          const day = dayTrades(parseTrades(tr.body).trades, false, Date.now());
          out.trades = day.largest.map((t) => ({ title: "", slug: "", outcome: t.outcome, side: t.side, usd: t.usd, price: t.price, at: new Date(t.time).toISOString(), tx: "" }));
        }
      }
    }
  }
  if (refused) {
    const { saveRefusals } = await import("./bets.server.ts");
    await saveRefusals(sql).catch(() => undefined);
    out.note = `${venue === "kalshi" ? "Kalshi" : "Polymarket"} refused part of this read, so it is not asked again for a while; what did arrive is shown.`;
  } else if (!out.history.length && !out.depth && !out.rules) out.note = `${venue === "kalshi" ? "Kalshi" : "Polymarket"} did not answer in time; the stored figures stand.`;
  return out;
}

// ------------------------------------------------------------------ resolved recently

export type ResolvedView = {
  venue: string;
  at: string;
  /** This site's own record: settled markets it had written a price for at least a day before close. */
  site: Resolved[];
  siteBrier: { n: number; score: number | null };
  /** Polymarket only: the exchange's own list of recently closed markets with the price 24 hours before close. */
  exchange: Resolved[];
  exchangeBrier: { n: number; score: number | null };
  exchangeReadAt: string | null;
  exchangeNote: string | null;
  /** bets4: markets past their close still waiting, and how long after the close the site found results (7 days). Absent from an older server; null when it could not be read. */
  settle?: SettleSummary | null;
};

/** The SQL behind the site's own "resolved recently"; exported so the PGLite test can EXPLAIN it. */
export const RESOLVED_SQL = `select r.id, r.yes, r.checked_at, m.price, m.closes_at, b.event, b.outcome
  from bet_results r
  join lateral (select price, closes_at from bet_marks k where k.venue = r.venue and k.id = r.id and k.day <= (k.closes_at - interval '1 day')::date order by k.day desc limit 1) m on true
  left join bets b on b.venue = r.venue and b.id = r.id
  where r.venue = $1 and r.yes is not null and r.checked_at > now() - interval '7 days'
  order by r.checked_at desc
  limit 300`;

/**
 * bets4: the settling picture's two reads, on the grading pass's own records. Waiting: markets the grading pass has asked
 * about (bet_grade_checks) that are past their close by over two hours with no result yet. Found: each result of the
 * last 7 days with the hours from the close it was asked about to when the site stored the result.
 */
export const SETTLE_WAITING_SQL = `select count(*)::int as waiting, min(c.closes_at) as oldest
  from bet_grade_checks c
  where c.venue = $1 and c.verdict not in ('yes', 'no', 'void', 'part') and c.closes_at < now() - interval '2 hours' and c.closes_at > now() - interval '200 days'
    and not exists (select 1 from bet_results r where r.venue = c.venue and r.id = c.id)`;
export const SETTLE_FOUND_SQL = `select extract(epoch from (r.checked_at - c.closes_at)) / 3600 as lag, r.yes is null as voided
  from bet_results r join bet_grade_checks c on c.venue = r.venue and c.id = r.id
  where r.venue = $1 and r.checked_at > now() - interval '7 days' and c.closes_at is not null
  limit 20000`;

async function readSettle(sql: Sql, venue: string): Promise<SettleSummary | null> {
  try {
    const [w] = (await sql.query(SETTLE_WAITING_SQL, [venue])) as unknown as Array<Record<string, unknown>>;
    const found = (await sql.query(SETTLE_FOUND_SQL, [venue])) as unknown as Array<Record<string, unknown>>;
    return settleSummary({ waiting: Number(w?.waiting) || 0, oldestClose: iso(w?.oldest) }, found.map((f) => ({ lagHours: Number(f.lag), voided: f.voided === true })));
  } catch {
    return null;
  }
}

const resolvedKept = new Map<string, { at: number; p: Promise<ResolvedView> }>();

/** The last seven days' settled markets with the price a day before close, and a descriptive Brier. Kept half an hour. */
export function resolvedRecent(sql: Sql, venueIn: string, now = Date.now()): Promise<ResolvedView> {
  const venue = venueIn === "polymarket" ? "polymarket" : "kalshi";
  const hit = resolvedKept.get(venue);
  if (hit && now - hit.at < 30 * 60_000) return hit.p;
  const p = readResolved(sql, venue);
  resolvedKept.set(venue, { at: now, p });
  p.catch(() => resolvedKept.delete(venue));
  return p;
}

async function readResolved(sql: Sql, venue: "kalshi" | "polymarket"): Promise<ResolvedView> {
  const raw = (await sql.query(RESOLVED_SQL, [venue])) as unknown as Array<Record<string, unknown>>;
  const site: Resolved[] = raw.map((r) => ({
    venue,
    id: String(r.id),
    title: r.event ? `${String(r.event)}${r.outcome && r.outcome !== r.event ? `: ${String(r.outcome)}` : ""}` : String(r.id),
    closedAt: iso(r.closes_at),
    before: unit(r.price),
    yes: r.yes === true,
    source: "site",
  }));
  const out: ResolvedView = { venue, at: new Date().toISOString(), site, siteBrier: brier(site), exchange: [], exchangeBrier: { n: 0, score: null }, exchangeReadAt: null, exchangeNote: null, settle: await readSettle(sql, venue) };
  if (venue === "polymarket") {
    const feed = await polymarketClosed(sql).catch(() => null);
    out.exchange = feed?.data ?? [];
    out.exchangeBrier = brier(out.exchange);
    out.exchangeReadAt = feed?.readAt ?? null;
    out.exchangeNote = feed?.note ?? (feed ? null : "Polymarket's list of closed markets could not be read just now.");
  }
  return out;
}

/** Polymarket's recently closed markets with the price 24 hours before close: 1 list + up to 16 price reads, two at a time, kept an hour. */
export async function polymarketClosed(sql: Sql, deps: { fetch?: typeof fetch; now?: number } = {}) {
  const { loadFeed } = await import("./feed-cache.server.ts");
  return loadFeed<Resolved[]>(
    {
      key: "feed:polymarket-closed",
      source: "Polymarket",
      refreshMs: 60 * 60_000,
      budgetMs: 14_000,
      read: async (get) => {
        const now = deps.now ?? Date.now();
        const picks = parseClosedMarkets(await get(`${GAMMA}/markets?closed=true&order=closedTime&ascending=false&limit=100&volume_num_min=10000`), now);
        if (!picks.length) return null;
        const out: Resolved[] = [];
        for (let i = 0; i < picks.length; i += 2) {
          const pair = picks.slice(i, i + 2);
          const got = await Promise.all(pair.map((p) => {
            const at = Math.floor(Date.parse(p.closedAt) / 1000) - 86400;
            return get(`${CLOB}/prices-history?market=${encodeURIComponent(p.token)}&startTs=${at - 3 * 3600}&endTs=${at + 3 * 3600}&fidelity=60`);
          }));
          pair.forEach((p, k) => out.push({ venue: "polymarket", id: p.id, title: p.question, closedAt: p.closedAt, before: priceNear(got[k], Math.floor(Date.parse(p.closedAt) / 1000) - 86400), yes: p.yes, source: "exchange" }));
        }
        return out;
      },
    },
    { sql, fetch: deps.fetch, now: deps.now },
  );
}

// ------------------------------------------------------------------ Polymarket's largest trades of the day

/** The day's largest Polymarket trades across every market, from its public trades list, kept fifteen minutes. */
export async function polymarketBigTrades(sql: Sql, deps: { fetch?: typeof fetch; now?: number } = {}) {
  const { loadFeed } = await import("./feed-cache.server.ts");
  return loadFeed<{ trades: BigTrade[]; covers: number }>(
    {
      key: "feed:polymarket-big-trades",
      source: "Polymarket",
      refreshMs: 15 * 60_000,
      budgetMs: 9_000,
      read: async (get) => {
        const body = await get(`${DATA}/trades?limit=500&filter_type=CASH&filter_amount=10000`);
        if (body == null) return null;
        return parseBigTrades(body, deps.now ?? Date.now());
      },
    },
    { sql, fetch: deps.fetch, now: deps.now },
  );
}
