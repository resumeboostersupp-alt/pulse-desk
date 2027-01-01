// The database side of the Kalshi and Polymarket decision page (bet-value.ts holds every rule).
//
// Requests: NONE to either exchange. A page view reads the stored list the board already keeps per server instance
// (bets-board.server.ts storedBoard, five minutes), the record and the two forward tests from one kv row (worked out
// from bet_marks / bet_results / bet_late at most every six hours by one caller), the regular checks' kept lock-in sets
// (kv, never re-run from here), and the price path of the cards on screen from bet_snaps. The bets run copies the
// stored quotes it has just refreshed into bet_snaps and bet_late (writeValueSnaps); that is the only writer.
import { longLast, withWaits, type Wait } from "@/lib/card3/wait";
import { buysAtSide } from "@/lib/kpm195/words";
import { setFresh } from "@/lib/mispriced";
import { lockShut } from "@/lib/shut-markets";
import type { Sql } from "@/lib/db";
import { subjectOf } from "@/lib/bets-board";
import {
  TEST_A,
  buildCards,
  opportunities,
  recordCells,
  testA,
  testC,
  type AStatus,
  type CStatus,
  type CardBet,
  type EventCard,
  type GradedMark,
  type KeptLock,
  provenLocks,
  type LateRow,
  type Opportunity,
  type PickRule,
  type RecordCell,
  type TestState,
} from "@/lib/bet-value";

// ------------------------------------------------------------------ the writer (each bets run)

/** How many of each exchange's most traded bets get a point on their price path per run. */
export const SNAPS_PER_VENUE = 1500;
/** How many bets per run may be entered into the late-drift record (2026-12-08-late-favourite-drift-forward). */
export const LATE_PER_RUN = 2000;

export const SNAPS_SQL = `insert into bet_snaps (venue, id, at, price, bid, ask)
  select venue, id, seen_at, price, bid, ask from bets
  where venue = $1 and seen_at > now() - interval '40 minutes' and price is not null and volume_day > 0
  order by volume_day desc limit ${SNAPS_PER_VENUE}
  on conflict do nothing`;
/** Entry: the first stored read 20 to 28 hours before the close, read in the last two hours, two-sided, traded today. */
export const LATE_ENTRY_SQL = `insert into bet_late (venue, id, event_id, category, closes_at, entry_at, entry_price, entry_bid, entry_ask, entry_fee_rate)
  select venue, id, event_id, category, closes_at, seen_at, price, bid, ask, fee_rate from bets
  where seen_at > now() - interval '2 hours' and closes_at - seen_at between interval '20 hours' and interval '28 hours'
    and price is not null and bid is not null and ask is not null and volume_day > 0
  order by volume_day desc limit ${LATE_PER_RUN}
  on conflict do nothing`;
/**
 * Exit: the last stored TWO-SIDED quote read 1 to 4 hours before the same close (a moved close gets none).
 * graderfix 2026-12-09: any read with a price used to be copied, so a read with no bid (stored as 0 or as nothing)
 * replaced a good exit quote and was then scored as selling the favourite for nothing, a near-total loss. A read that
 * has no bid or no ask is not a price anyone could sell at: it is "no exit price", and it never replaces a quote.
 */
export const LATE_EXIT_SQL = `update bet_late l set exit_at = b.seen_at, exit_price = b.price, exit_bid = b.bid, exit_ask = b.ask, exit_fee_rate = b.fee_rate
  from bets b
  where b.venue = l.venue and b.id = l.id and b.closes_at = l.closes_at
    and b.closes_at - b.seen_at between interval '1 hour' and interval '4 hours'
    and b.price is not null and b.bid is not null and b.ask is not null and b.bid > 0 and b.ask < 1 and b.ask >= b.bid
    and (l.exit_at is null or b.seen_at > l.exit_at)
    and l.closes_at > now() - interval '1 day'`;

/**
 * Copies the stored quotes the bets run has just refreshed: the price path of the most traded bets (kept 30 hours) and
 * the late-drift record's entry and exit quotes. Never asks an exchange anything. Never throws.
 */
export async function writeValueSnaps(sql: Sql): Promise<string> {
  try {
    let snaps = 0;
    for (const venue of ["kalshi", "polymarket"]) {
      const r = (await sql.query(`${SNAPS_SQL} returning id`, [venue])) as unknown[];
      snaps += r.length;
    }
    // audit34: the first price in the hour after each BUY, kept before the path is dropped. A fault here never stops the rest.
    const got = await import("./audit34/got.server.ts").then((m) => m.keepGot(sql)).then((n) => (n ? `, ${n} prices after a BUY` : ""), (e: unknown) => `, prices after a BUY failed: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`);
    // kpm193: the first price after each chance of ours, picked or not; off until switched on, and its fault stops nothing.
    const share = await import("./kpm193/record.server.ts").then((m) => m.keepShare(sql)).catch((e: unknown) => `, prices after our chances failed: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`);
    await sql.query(`delete from bet_snaps where at < now() - interval '30 hours'`);
    const entered = ((await sql.query(`${LATE_ENTRY_SQL} returning id`)) as unknown[]).length;
    const exited = ((await sql.query(`${LATE_EXIT_SQL} returning l.id`)) as unknown[]).length;
    return `value: ${snaps} price points, ${entered} late entries, ${exited} late exits${got}${share}`;
  } catch (error) {
    return `value snaps failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
}

// ------------------------------------------------------------------ the record and the forward tests (kv, six hours)

/** Each settled bet once, at its last mark from a UTC day before its close's day (possibly only hours before the close), with the question it belongs to. */
export const RECORD_SQL = `select distinct on (m.venue, m.id) m.venue, m.id, m.day::text as day,
    to_char(m.closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes_at, m.price, m.bid, m.ask, m.category,
    coalesce(m.fee_rate, b.fee_rate) as fee_rate, r.yes,
    coalesce(e.event_id, b.event_id, case when m.venue = 'kalshi' and position('-' in m.id) > 0 then regexp_replace(m.id, '-[^-]*$', '') end, m.id) as question
  from bet_marks m join bet_results r on r.venue = m.venue and r.id = m.id
  left join bet_mark_events e on e.venue = m.venue and e.id = m.id
  left join bets b on b.venue = m.venue and b.id = m.id
  where r.yes is not null and m.day <= (m.closes_at - interval '1 day')::date
  order by m.venue, m.id, m.day desc`;
/** Only the marks test (a) may read: written from its start day. Test (a) charges only the rate written with the mark. algo12, as its entry words it: the mark was written a full day or more before the close and at most six weeks before it, and the bet was graded by the judge date. */
export const TEST_A_SQL = `select distinct on (m.venue, m.id) m.venue, m.id, m.day::text as day,
    to_char(m.closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes_at, m.price, m.bid, m.ask, m.category, m.fee_rate, r.yes,
    coalesce(e.event_id, case when m.venue = 'kalshi' and position('-' in m.id) > 0 then regexp_replace(m.id, '-[^-]*$', '') end, m.id) as question
  from bet_marks m join bet_results r on r.venue = m.venue and r.id = m.id
  left join bet_mark_events e on e.venue = m.venue and e.id = m.id
  where r.yes is not null and m.day >= date '${TEST_A.from}' and m.marked_at <= m.closes_at - interval '1 day' and m.closes_at <= m.marked_at + interval '42 days'
    and r.checked_at < timestamptz '${TEST_A.judgeOn}T00:00:00Z' + interval '1 day'
  order by m.venue, m.id, m.day desc`;
export const LATE_SQL = `select venue, id, event_id, category, to_char(entry_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as entry_at,
    entry_price, entry_bid, entry_ask, entry_fee_rate, exit_bid, exit_ask, exit_fee_rate,
    to_char(exit_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as exit_at
  from bet_late`;

const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));

/** The record rows as graded marks (exported for audit15's recompute). */
export function marksOf(raw: Array<Record<string, unknown>>): GradedMark[] {
  const out: GradedMark[] = [];
  for (const r of raw) {
    const price = num(r.price);
    const bid = num(r.bid);
    const ask = num(r.ask);
    if (price == null || bid == null || ask == null) continue;
    out.push({ venue: String(r.venue), id: String(r.id), question: String(r.question ?? r.id), subject: subjectOf(String(r.category ?? "")), day: String(r.day ?? ""), closesAt: String(r.closes_at ?? ""), price, bid, ask, feeRate: num(r.fee_rate), yes: r.yes === true });
  }
  return out;
}

export type ValueRecord = {
  at: string;
  cells: RecordCell[];
  /** Settled bets read, and the span of their marks. */
  settled: number;
  from: string | null;
  to: string | null;
  a: Omit<AStatus, "cells"> & { cells: AStatus["cells"] };
  c: CStatus;
};

/** Works out the record and both forward tests from the database. Reads only; exported for the PGLite test. */
export async function computeValueRecord(sql: Sql, now = Date.now(), onRaw?: (raw: Array<Record<string, unknown>>) => void): Promise<ValueRecord> {
  const raw = (await sql.query(RECORD_SQL)) as unknown as Array<Record<string, unknown>>;
  // outside1: the ladder's base rates are worked out from these same rows (no query of their own).
  onRaw?.(raw);
  const marks = marksOf(raw);
  const aMarks = marksOf((await sql.query(TEST_A_SQL)) as unknown as Array<Record<string, unknown>>);
  const late: LateRow[] = ((await sql.query(LATE_SQL)) as unknown as Array<Record<string, unknown>>).flatMap((r) => {
    const price = num(r.entry_price);
    const bid = num(r.entry_bid);
    const ask = num(r.entry_ask);
    if (price == null || bid == null || ask == null) return [];
    return [{ venue: String(r.venue), id: String(r.id), question: String(r.event_id || r.id), subject: subjectOf(String(r.category ?? "")), entryAt: String(r.entry_at), entryPrice: price, entryBid: bid, entryAsk: ask, entryRate: num(r.entry_fee_rate), exitAt: r.exit_at == null ? null : String(r.exit_at), exitBid: num(r.exit_bid), exitAsk: num(r.exit_ask), exitRate: num(r.exit_fee_rate) }];
  });
  const days = marks.map((m) => m.day).sort();
  return { at: new Date(now).toISOString(), cells: recordCells(marks), settled: marks.length, from: days[0] ?? null, to: days[days.length - 1] ?? null, a: testA(aMarks, now), c: testC(late, now) };
}

export const RECORD_KEPT_MS = 6 * 3600_000;
const isRecord = (x: unknown): x is ValueRecord => x != null && typeof x === "object" && Array.isArray((x as ValueRecord).cells) && typeof (x as ValueRecord).a === "object";

/** The record and the forward tests, kept in kv for six hours; one caller works them out again, the rest read the copy. */
export async function valueRecord(sql: Sql): Promise<ValueRecord> {
  const { keptOrRun } = await import("@/lib/bets.server");
  return keptOrRun(sql, "bet-value-record", RECORD_KEPT_MS, isRecord, async () => {
    let raw: Array<Record<string, unknown>> = [];
    const rec = await computeValueRecord(sql, Date.now(), (r) => {
      raw = r;
    });
    // outside1: the base-rate table, kept beside the record each time the record is worked out again.
    await import("@/lib/outside1/ladder.server").then((m) => m.keepRatesFrom(sql, raw)).catch(() => undefined);
    // algo12: both tests are judged once; the first verdict stands on every later reading.
    const { keepVerdict, storedNow } = await import("@/lib/algo12/kept.server");
    const before = await storedNow<ValueRecord>(sql, "bet-value-record");
    const decided = (x: { state: string }) => x.state !== "collecting";
    return { ...rec, a: await keepVerdict(sql, rec.a.id, rec.a, decided, before?.a), c: await keepVerdict(sql, rec.c.id, rec.c, decided, before?.c) };
  });
}

// ------------------------------------------------------------------ kept checks (kv only: never re-run from a page)

async function kvValue(sql: Sql, key: string, maxAgeMs: number): Promise<unknown> {
  const [row] = (await sql.query(`select value, extract(epoch from (now() - at)) * 1000 as age from kv where key = $1`, [key]).catch(() => [])) as Array<{ value: unknown; age: unknown }>;
  if (!row || !(Number(row.age) < maxAgeMs)) return null;
  try {
    return typeof row.value === "string" ? JSON.parse(row.value) : row.value;
  } catch {
    return null;
  }
}

/**
 * The sets the regular checks kept in the last two hours: related-question sets and live cross-exchange pairs. kpm5:
 * each cross-exchange pair carries the rule check of its two listings; one the check does not accept is no lock-in
 * (pair-check.ts notLockIn), whoever reads this.
 */
export async function keptLocks(sql: Sql, now = Date.now()): Promise<KeptLock[]> {
  const out: KeptLock[] = [];
  const seen = new Set<string>();
  // tabs16: the four kv rows are read at once (they were four round trips one after the other on every board read).
  const [related, gaps] = await Promise.all([Promise.all(["related-gaps:all", "related-gaps:kalshi", "related-gaps:polymarket"].map((key) => kvValue(sql, key, 2 * 3600_000))), kvValue(sql, "bet-gaps-last", 2 * 3600_000)]);
  for (const raw of related) {
    const v = raw as { rows?: unknown } | null;
    for (const r of Array.isArray(v?.rows) ? (v.rows as Array<Record<string, unknown>>) : []) {
      const k = String(r.key ?? "");
      if (!k || seen.has(k)) continue;
      seen.add(k);
      const legs = Array.isArray(r.legs) ? (r.legs as Array<Record<string, unknown>>).map((g) => ({ event: String(g.event ?? ""), url: String(g.url ?? "") })) : [];
      const profit = num(r.profit);
      const outlay = num(r.outlay);
      if (profit == null || outlay == null) continue;
      out.push({ kind: String(r.kind ?? ""), venue: String(r.venue ?? ""), title: String(r.title ?? ""), legs, labels: Array.isArray(r.legs) ? (r.legs as Array<Record<string, unknown>>).map((g) => String(g.label ?? "")) : [], ...(legs.length && (r.legs as Array<{ side?: unknown }>).every((g) => g.side === "yes" || g.side === "no") ? { sides: (r.legs as Array<{ side: "yes" | "no" }>).map((g) => g.side) } : {}), profit, outlay, checkedAt: String(r.checkedAt ?? ""), url: String(r.url ?? ""), rule: num(r.rule), days: num(r.days), cash: num(r.cash), ...(legs.length > 1 && Array.isArray(r.ids) && r.ids.length === legs.length && r.ids.every((x) => typeof x === "string" && x) ? { ids: r.ids as string[] } : {}), ...(r.kind === "cross" && k.split("|").length === 3 ? { pair: { kalshi: k.split("|")[1], polymarket: k.split("|")[2] } } : {}) });
    }
  }
  const gapsKept = gaps as { cross?: unknown; liveAt?: unknown } | null;
  for (const g of Array.isArray(gapsKept?.cross) ? (gapsKept.cross as Array<Record<string, unknown>>) : []) {
    const live = g.live as { cheap?: unknown; net?: unknown; yesAsk?: unknown; noCost?: unknown; fees?: unknown; walk?: { profit?: unknown; outlay?: unknown } | null; cash?: unknown } | null;
    const net = num(live?.net);
    if (!live || net == null || net <= 0 || g.differs) continue;
    const k = g.kalshi as { event?: unknown; url?: unknown } | undefined;
    const p = g.polymarket as { event?: unknown; url?: unknown } | undefined;
    const profit = num(live.walk?.profit) ?? net;
    const outlay = num(live.walk?.outlay) ?? (num(live.yesAsk) ?? 0) + (num(live.noCost) ?? 0) + (num(live.fees) ?? 0);
    const ids = g.ids as { kalshi?: unknown; polymarket?: unknown } | undefined;
    out.push({ ...(ids?.kalshi && ids?.polymarket ? { pair: { kalshi: String(ids.kalshi), polymarket: String(ids.polymarket) } } : {}), ...(live.cheap === "kalshi" || live.cheap === "polymarket" ? { yesOn: live.cheap, sides: live.cheap === "kalshi" ? ["yes" as const, "no" as const] : ["no" as const, "yes" as const] } : {}), kind: "cross", venue: "both", title: `${String(g.question ?? "")}${g.outcome ? `: ${String(g.outcome)}` : ""}`, legs: [{ event: String(k?.event ?? ""), url: String(k?.url ?? "") }, { event: String(p?.event ?? ""), url: String(p?.url ?? "") }], profit, outlay, checkedAt: String(gapsKept?.liveAt ?? ""), url: String(k?.url ?? ""), days: num(g.years) != null ? (num(g.years) as number) * 365 : null, cash: num(live.cash) });
  }
  const pairs = out.flatMap((l) => (l.pair ? [l.pair] : []));
  if (!pairs.length) return out;
  const { checkPairs, pairId } = await import("@/lib/pair-check.server");
  const checks = await checkPairs(sql, pairs, now).catch(() => null);
  return out.map((l) => (l.pair ? { ...l, check: checks?.get(pairId(l.pair)) ?? null } : l));
}

/** The cross-venue lead/lag test (2026-12-06-cross-venue-lead-lag), as the strategy step keeps its status. */
async function leadLine(sql: Sql): Promise<{ state: TestState; line: string }> {
  const v = (await kvValue(sql, "strategy-status", 7 * 24 * 3600_000)) as { lead?: { state?: unknown; finding?: unknown; intervals?: unknown; pairs?: unknown } } | null;
  const lead = v?.lead;
  if (!lead) return { state: "collecting", line: "Collecting: the strategy step's paired quotes have not been counted yet." };
  const state = String(lead.state ?? "");
  const n = num(lead.intervals) ?? 0;
  const pairs = num(lead.pairs) ?? 0;
  if (state === "passed") return { state: "passed", line: `Passed: ${String(lead.finding ?? "")} A lead is not a trade that pays after both spreads and fees; it names no pick.` };
  if (state === "did not pass") return { state: "did not pass", line: `Did not pass: ${String(lead.finding ?? "neither exchange's moves reliably came first.")}` };
  if (state === "too few to tell") return { state: "too few to tell", line: "Too few to tell by its judge date." };
  return { state: "collecting", line: `Collecting: ${n.toLocaleString("en-US")} intervals over ${pairs} pairs of the 2,000 over 30 it needs; judged then or on 2027-06-30.` };
}

// ------------------------------------------------------------------ the site's pick rules (passed tests only)

let modelKept: { at: number; rules: PickRule[] } | null = null;

/**
 * The model tests that could justify a site pick on a kind of question, each included only once it has PASSED after
 * fees. Today none has; the list is here so a pass switches the cards on without another change.
 */
async function modelRules(): Promise<PickRule[]> {
  if (modelKept && Date.now() - modelKept.at < 10 * 60_000) return modelKept.rules;
  const rules: PickRule[] = [];
  try {
    const { pmPriceLadder } = await import("@/lib/pm-fair-value-results");
    const words: Record<string, RegExp> = { btc: /\b(bitcoin|btc)\b/i, eth: /\b(ethereum|ether|eth)\b/i, spx: /\bs&p ?500\b|\bspx\b/i };
    for (const arm of pmPriceLadder.arms) {
      if (arm.verdict !== "EDGE FOUND" || !words[arm.id]) continue;
      const re = words[arm.id];
      rules.push({ kind: "model", testId: pmPriceLadder.registerId, matches: (c) => re.test(c.title), note: `The site's bell curve for ${arm.label} passed its test after fees; its chance is on each price-ladder line ("Site's bell curve").` });
    }
  } catch {
    /* not readable: no rule */
  }
  try {
    const [{ verdictFor }, raw] = await Promise.all([import("@/lib/test-ledger"), import("../../research/register.json?raw")]);
    const entries = ((JSON.parse(raw.default as string) as { entries?: Array<{ id: string }> }).entries ?? []).filter((e) => typeof e?.id === "string");
    const kinds: Array<{ id: string; matches: (c: { venue: string; subject: string; title: string }) => boolean; note: string }> = [
      { id: "2026-12-02-weather-forward-nbm", matches: (c) => c.subject === "Weather", note: "The Weather Service's forecast passed against the crowd's likeliest range; its range is on the Weather bets page." },
      { id: "2026-12-05-nfl-game-model-forward", matches: (c) => /\bnfl\b|pro football/i.test(c.title), note: "The NFL game model passed against the market; its chance is on the NFL page." },
      { id: "2026-12-06-nfl-game-anchored-forward", matches: (c) => /\bnfl\b|pro football/i.test(c.title), note: "The anchored NFL chance passed against the market; it is on the NFL page." },
      { id: "2026-12-07-pm-source-vs-mid-forward", matches: () => true, note: "An outside source passed against the quote after fees; its figure is in the question's panel." },
    ];
    for (const k of kinds) {
      const v = await verdictFor(k.id, entries as never);
      if (v.verdict === "passed") rules.push({ kind: "model", testId: k.id, matches: k.matches, note: k.note });
    }
  } catch {
    /* not readable: no rule */
  }
  modelKept = { at: Date.now(), rules };
  return rules;
}

/** The pick rules in force: band cells of test (a), exchanges of test (c), and passed model tests. */
export async function pickRules(rec: ValueRecord): Promise<PickRule[]> {
  const rules: PickRule[] = [];
  for (const c of rec.a.passed ?? []) rules.push({ kind: "band", testId: rec.a.id, venue: c.venue, subject: c.subject, band: c.band, edge: c.mean });
  for (const v of rec.c.passed ?? []) rules.push({ kind: "drift", testId: rec.c.id, venue: v.venue, edge: v.mean });
  return [...rules, ...(await modelRules())];
}

// ------------------------------------------------------------------ the page

export type ValueQuery = { /** tabs16: skip the kept board and work the board out (the page asks this after showing a stale kept one). */ fresh?: boolean; /** bets5: only questions with a BUY verdict on some outcome, largest edge after fees first. */ bets?: boolean; venue?: string; subject?: string; offset?: number; /** Board order (bet-outside/view-board.ts VIEW_SORTS); anything else is the default. */ sort?: string; /** Only events with an outside view. */ hasView?: boolean; /** Only events with matched media coverage in 7 days. */ hasMedia?: boolean; /** Only events whose gap is larger than fees and spread. */ beyond?: boolean; /** betsmedia4: "few" = fewer than three good stories about the question in its window, "enough" = three or more; anything else: no coverage filter. */ coverage?: string };
export type ValueBoard = {
  venue: "kalshi" | "polymarket" | "both";
  asOf: string | null;
  cards: EventCard[];
  total: number;
  offset: number;
  pageSize: number;
  subjects: Array<{ subject: string; n: number }>;
  opportunities: Opportunity[];
  /** kpm1: cross-exchange gaps not listed because a quote is older than the verdicts' limit: how many, and the widest few. Absent from an older server. */
  agedGaps?: { n: number; top: Opportunity[] };
  /** The three tests the page enables, each with its plain state line. */
  tests: Array<{ id: string; name: string; state: string; line: string }>;
  /** cells: the record's cells for the exchange shown (both: both), for the subject-by-band grid (betsnext). */
  record: { settled: number; from: string | null; to: string | null; at: string; cells?: import("@/lib/bet-value").RecordCell[] };
  /** The 24-hour price path of each card's listed outcomes: venue|id -> [[ms, price], ...]. */
  paths: Record<string, Array<[number, number]>>;
  /** True when a site pick is in force anywhere (a test passed); false today. */
  anyPick: boolean;
  /** Each card's two readings, by card key: "What the media is saying" and "Market sentiment" (src/lib/bet-media), from stored rows only. */
  readings: Record<string, import("@/lib/bet-media/media.server").CardReading>;
  /** kpm5: where a listed outcome's name and its rule differ, by card key; absent from a board kept before it. */
  clash?: Record<string, string[]>;
  /** kpm5: the cards whose stated end is when the event starts. */
  starts?: string[];
  /** How many open events have matched coverage, as the last bets run counted them; null before its first run. */
  mediaSummary: import("@/lib/bet-media/media.server").MediaSummary | null;
  /** The outside view across the whole board in scope (exchange and subject), before the evidence filters: counts and the header line. */
  viewSummary: import("@/lib/bet-outside/view-board").BoardViewSummary;
  /** The stored outside-view row of each card on the page that has one, by card key: the figures the board sorts and filters by. */
  viewRows: Record<string, import("@/lib/bet-outside/view-board").ViewRow>;
  /** outside1: the outside-view ladder of each card on the page (best rung first, each with its record), by card key. Absent from an older server. */
  ladders?: Record<string, import("@/lib/outside1/ladder").Ladder>;
  /** outside1: the best rung of every event in scope, counted: another venue or forecast, a base rate, an even split, few settled, none. */
  ladderCounts?: import("@/lib/outside1/ladder").LadderCounts;
  sort: import("@/lib/bet-outside/view-board").ViewSort;
  filter: import("@/lib/bet-outside/view-board").ViewFilter & { coverage?: "few" | "enough" };
  /** betsmedia4: events in scope by good stories about the question (the 0 / 1-2 / 3-5 / 6+ buckets); null when the coverage filter is off. */
  coverageCounts?: { few: number; enough: number } | null;
  /** Events in scope before the evidence filters (total is after them). */
  scope: number;
  /** bets5: each card's verdict by card key (the best BUY among its outcomes, else NO BET), questions in scope with a buy, and whether "Bets only" is on. Absent from an older server. */
  verdicts?: Record<string, CardVerdict>;
  /** kpm182: by card key, what the rules hold on a call-off, for a card whose BUY is two bets. Added as the page is answered, never to a kept board; absent while kpm177's switch is off. */
  callOffs?: Record<string, string>;
  bets?: { on: boolean; total: number };
  /** tabs16: present when this is the kept board (readKeptBoard): when it was worked out and whether a full read follows. */
  kept?: { at: string; stale: boolean };
};

/** bets5: a question's verdict: the outcome it names and that outcome's verdict (bet-verdict.ts). */
export type CardVerdict = import("@/lib/bet-verdict").Verdict & { outcome: string | null; marketId: string | null };

/**
 * The verdict of each question: the BUY with the largest edge among its stored outcomes (every outcome, not only the
 * ones the card lists), named; else NO BET with the reason of the outcome the market favours (or the first). Reads the
 * verdicts the board already worked out (bets-board.server.ts boardVerdicts): no query.
 */
export function cardVerdicts(cards: ReadonlyArray<Pick<EventCard, "key" | "venue" | "eventId" | "pick" | "outcomes">>, rows: ReadonlyArray<CardBet>, verdicts: ReadonlyMap<string, import("@/lib/bet-verdict").Verdict>): Map<string, CardVerdict> {
  const byEvent = new Map<string, CardBet[]>();
  for (const r of rows) {
    const k = `${r.venue}|${r.eventId || r.id}`;
    const xs = byEvent.get(k);
    if (xs) xs.push(r);
    else byEvent.set(k, [r]);
  }
  const out = new Map<string, CardVerdict>();
  for (const c of cards) {
    const own = byEvent.get(`${c.venue}|${c.eventId}`) ?? [];
    let best: { r: CardBet; v: import("@/lib/bet-verdict").Verdict } | null = null;
    for (const r of own) {
      const v = verdicts.get(`${r.venue}|${r.id}`);
      if (!v || v.call === "NO BET") continue;
      if (!best || (v.edge ?? -Infinity) > (best.v.edge ?? -Infinity)) best = { r, v };
    }
    const name = (r: CardBet) => (r.outcome && r.outcome !== r.event ? r.outcome : null);
    if (best) {
      out.set(c.key, { ...best.v, outcome: name(best.r), marketId: best.r.id });
      continue;
    }
    const focusId = c.pick?.marketId ?? c.outcomes[0]?.id ?? null;
    const focus = own.find((r) => r.id === focusId) ?? own[0];
    const v = focus ? verdicts.get(`${focus.venue}|${focus.id}`) : undefined;
    out.set(c.key, v ? { ...v, outcome: focus ? name(focus) : null, marketId: focus?.id ?? null } : { call: "NO BET", kind: null, edge: null, reason: "no open outcome with a quote", record: "", flags: [], edges: [], outcome: null, marketId: null });
  }
  return out;
}

export const VALUE_PAGE = 12;

/**
 * betsmedia4: good stories about each event's question in its window ("venue|eventId" → count), from the stored
 * readings. Reads two small fields per row, never the reading itself. An event with no row has none.
 */
export async function storyCounts(sql: Sql): Promise<Map<string, number>> {
  const rows = (await sql.query(`select venue, event_id, coalesce((read->>'nWindow')::int, (read->>'n14')::int, 0) as n from bet_media where read->>'state' = 'coverage'`).catch(() => [])) as Array<{ venue: string; event_id: string; n: unknown }>;
  return new Map(rows.map((r) => [`${r.venue}|${r.event_id}`, Number(r.n) || 0]));
}

/** tabs16: how long each read of one board took, in ms (the timing job and the kept copy carry it; never shown). */
export type ValueTimings = Record<string, number>;

/** The decision page for one exchange (or both): opportunities, then the event cards a page at a time. Reads only. */
export async function valueBoard(sql: Sql, q: ValueQuery, now = Date.now(), timings?: ValueTimings): Promise<ValueBoard> {
  const venue = q.venue === "kalshi" || q.venue === "polymarket" ? q.venue : "both";
  const started = Date.now();
  // tabs16: each read is timed (the live check found the whole board at 4.5-8.5 s and once past 15 s) and every read
  // that needs nothing from another starts at once, instead of one after the other.
  const time = <T>(name: string, p: Promise<T>): Promise<T> => {
    if (!timings) return p;
    const at = Date.now();
    return p.finally(() => {
      timings[name] = Date.now() - at;
    });
  };
  const { visitorBoard, boardVerdicts } = await import("@/lib/bets-board.server");
  const subject = typeof q.subject === "string" ? q.subject : "";
  // betsmedia4: the coverage filter reads only each event's count from the stored readings, and only when it is on.
  const coverage = q.coverage === "few" || q.coverage === "enough" ? q.coverage : null;
  // The outside view per event (betsmedia3): stored rows, so the board can sort and filter across every page.
  const vbP = import("@/lib/bet-outside/view-board");
  const storedP = time("outside views", import("@/lib/bet-outside/view.server").then((m) => m.viewRows(sql, venue === "both" ? undefined : venue)).catch(() => new Map<string, import("@/lib/bet-outside/view-board").ViewRow>()));
  const countsP = coverage ? time("story counts", storyCounts(sql)) : Promise.resolve(null);
  // outside1: the base-rate table the record keeps beside itself (kv; never worked out from a page).
  const ratesP = time("base rates", import("@/lib/outside1/ladder.server").then((m) => m.keptRates(sql)).catch(() => null));
  // outside3: the outside views' live forward record, kept ten minutes per server; the cards' rung folds read it.
  const liveP = time("ladder live record", import("@/lib/outside3/record.server").then(async (m) => m.liveLines(await m.liveRecordCached(sql))).catch(() => null));
  // bets5: every question's verdict from the board's verdicts (one context read per five minutes, no query after).
  const ctxP = time("verdict context", import("@/lib/bet-verdict.server").then((m) => m.verdictContext(sql, now)).catch(() => null));
  // The hour-ago price from the site's own path (Kalshi gives no hour move).
  const hourP = time("hour-ago prices", (sql.query(`select distinct on (venue, id) venue, id, price from bet_snaps where at between now() - interval '90 minutes' and now() - interval '50 minutes' and price is not null order by venue, id, at desc`) as Promise<unknown>).catch(() => [])) as Promise<Array<{ venue: string; id: string; price: unknown }>>;
  // The event cards show the most traded bets' newer hot reads (betsnext2 stage E); display only.
  const [s, rec, keptAll, lead, series, pairRules] = await Promise.all([time("stored list", visitorBoard(sql, now)), time("record", valueRecord(sql)), time("lock-in sets", keptLocks(sql, now)), time("lead test", leadLine(sql)), time("series sources", import("@/lib/best-bets.server").then((m) => m.seriesSources(sql)).catch(() => null)), time("pair rules", import("@/lib/pair-check.server").then((m) => m.pairReads(sql, now)).catch(() => null))]);
  // kpm5: the rule check the Best bets list makes, on the same stored facts, for every gap shown across the exchanges.
  const checkOf = (await import("@/lib/best-bets")).pairCheckOf(series, pairRules?.pays, pairRules?.points);
  // Only sets that lock in money whatever happens, with their times as instants (dataaudit M2, W3).
  // kpm2: a set last checked more than 45 minutes ago, or with a leg its exchange has since said is not trading, is not
  // one to call buyable now.
  const locks = provenLocks(keptAll).filter((l) => setFresh(l.checkedAt, now) && !lockShut(l, s.shut));
  const rows = s.rows as CardBet[];
  const rules = await time("pick rules", pickRules(rec));
  let at = Date.now();
  const all = buildCards(rows, { venue, matched: s.matched, cells: rec.cells, rules, locks, now, checkOf });
  if (timings) timings["cards (no query)"] = Date.now() - at;
  const subjects = new Map<string, number>();
  for (const c of all) subjects.set(c.subject, (subjects.get(c.subject) ?? 0) + 1);
  const inScope = subject ? all.filter((c) => c.subject === subject) : all;
  const [vb, stored, counts, ctx, easy] = await Promise.all([vbP, storedP, countsP, ctxP, import("@/lib/card20/easy.server").then((m) => m.easyOn(sql)).catch(() => false)]);
  const sort = (vb.VIEW_SORTS as readonly string[]).includes(String(q.sort)) ? (q.sort as import("@/lib/bet-outside/view-board").ViewSort) : "default";
  const filter = { view: q.hasView === true, media: q.hasMedia === true, beyond: q.beyond === true };
  const viewSummary = vb.summarise(inScope.map((c) => c.key), stored);
  const n = (c: { venue: string; eventId: string }) => counts?.get(`${c.venue}|${c.eventId}`) ?? 0;
  const coverageCounts = counts ? { few: inScope.filter((c) => n(c) < 3).length, enough: inScope.filter((c) => n(c) >= 3).length } : null;
  const inCoverage = coverage ? inScope.filter((c) => (coverage === "few" ? n(c) < 3 : n(c) >= 3)) : inScope;
  const sorted = vb.sortCards(filter.view || filter.media || filter.beyond ? inCoverage.filter((c) => vb.passes(stored.get(c.key), filter)) : inCoverage, stored, sort);
  at = Date.now();
  const verdictOf = cardVerdicts(inScope, rows, withWaits(rows, buysAtSide(s.rows, boardVerdicts(s, ctx, now)), easy));
  if (timings) timings["verdicts (no query)"] = Date.now() - at;
  const isBuy = (c: { key: string }) => (verdictOf.get(c.key)?.call ?? "NO BET") !== "NO BET";
  const betsOn = q.bets === true;
  const byGain = betsOn ? sorted.filter(isBuy).sort((a, b) => (verdictOf.get(b.key)?.edge ?? -Infinity) - (verdictOf.get(a.key)?.edge ?? -Infinity)) : sorted;
  // card3: BUYs that tie money up for over 90 days last; none is left out.
  const kept = betsOn ? longLast(byGain, (c) => (verdictOf.get(c.key) as { wait?: Wait } | undefined)?.wait, now) : byGain;
  const offset = Math.max(0, Math.min(Math.floor(Number(q.offset) || 0), Math.max(0, kept.length - 1)));
  const cards = kept.slice(offset, offset + VALUE_PAGE);
  // outside1: each event's outside-view ladder (no query: the stored rows, the kept base rates and the cards).
  at = Date.now();
  const [{ cardLadder }, rates] = await Promise.all([import("@/lib/outside1/ladder-card"), ratesP]);
  const catOf = new Map(rows.map((r) => [`${r.venue}|${r.id}`, r.category ?? ""]));
  const ladderOfCard = (c: EventCard) => cardLadder(c, stored.get(c.key), rates, (id) => catOf.get(`${c.venue}|${id}`) ?? "", now);
  const ladderCounts = { a: 0, c: 0, d: 0, few: 0, none: 0, passing: 0 };
  for (const c of inScope) {
    const l = ladderOfCard(c);
    if (l.best) {
      ladderCounts[l.best.id === "b" ? "a" : l.best.id]++;
      if (l.best.record === "passes") ladderCounts.passing++;
    } else if (l.none?.startsWith("few settled")) ladderCounts.few++;
    else ladderCounts.none++;
  }
  // Never held up by it: past 1.5 seconds the cards go without their live lines this time.
  const lines = await Promise.race([liveP, new Promise<null>((r) => setTimeout(() => r(null), 1500))]);
  const ladders = Object.fromEntries(
    cards.map((c) => {
      const l = ladderOfCard(c);
      const fam = l.family ? lines?.[l.family] : undefined;
      return [c.key, fam ? { ...l, rungs: l.rungs.map((r) => ({ ...r, liveLine: fam[r.id === "b" ? "a" : r.id] })) } : l];
    }),
  );
  if (timings) timings["ladders (no query)"] = Date.now() - at;
  // The cards' 24-hour paths.
  const hourAgo = new Map<string, number>();
  for (const r of await hourP) {
    const p = num(r.price);
    if (p != null) hourAgo.set(`${r.venue}|${r.id}`, p);
  }
  const ids = cards.flatMap((c) => c.outcomes.slice(0, 4).map((o) => [c.venue, o.id] as const));
  const paths: ValueBoard["paths"] = {};
  if (ids.length) {
    const pts = (await time("price paths", (sql.query(`select s.venue, s.id, extract(epoch from s.at) * 1000 as t, s.price from bet_snaps s join unnest($1::text[], $2::text[]) as k(venue, id) on s.venue = k.venue and s.id = k.id where s.at > now() - interval '24 hours' and s.price is not null order by s.at`, [ids.map((x) => x[0]), ids.map((x) => x[1])]) as Promise<unknown>).catch(() => []))) as Array<{ venue: string; id: string; t: unknown; price: unknown }>;
    for (const p of pts) {
      const t = num(p.t);
      const v = num(p.price);
      if (t == null || v == null) continue;
      (paths[`${p.venue}|${p.id}`] ??= []).push([t, v]);
    }
  }
  // The two readings on each card (betsmedia 2026-12-08): stored rows only, never an outside request.
  const sizes = new Map(rows.map((r) => [`${r.venue}|${r.id}`, { bidSize: r.bidSize, askSize: r.askSize }]));
  const marksP = time("rule marks", import("@/lib/rule-marks.server").then(async (m) => {
    const marks = await m.ruleMarks(sql, cards.flatMap((c) => c.outcomes.map((o) => ({ venue: c.venue, id: o.id }))));
    const clash = Object.fromEntries(cards.flatMap((c) => { const w = m.marksOf(marks, c.venue, c.outcomes.map((o) => o.id)); return w.length ? [[c.key, w]] : []; }));
    return { clash, starts: cards.filter((c) => m.startsOf(marks, c.venue, c.outcomes.map((o) => o.id))).map((c) => c.key) };
  })).catch(() => ({ clash: {} as Record<string, string[]>, starts: [] as string[] }));
  const { readings, summary: mediaSummary } = await time("card readings", import("@/lib/bet-media/media.server")
    .then((m) => m.cardReadings(sql, cards.map((c) => ({ key: c.key, venue: c.venue, eventId: c.eventId, title: c.title, subject: c.subject, closesAt: c.closesAt, dollarsDay: c.dollarsDay, openInterest: c.openInterest, outcomes: c.outcomes.map((o) => ({ id: o.id, label: o.label, price: o.price, bid: o.bid, ask: o.ask, changeDay: o.changeDay, changeHour: o.changeHour, other: o.other ? { venue: o.other.venue, price: o.other.price } : null })) })), paths, sizes, now))
    .catch(() => ({ readings: {}, summary: null })));
  at = Date.now();
  const agedGaps: Opportunity[] = [];
  const opps = opportunities({ rows, matched: s.matched, cells: rec.cells, locks, hourAgo, venue, now, agedGaps, checkOf });
  if (timings) {
    timings["opportunities (no query)"] = Date.now() - at;
    timings.total = Date.now() - started;
  }
  const asOf = venue === "both" ? [s.asOf.kalshi, s.asOf.polymarket].filter((x): x is string => !!x).sort()[0] ?? null : s.asOf[venue];
  return {
    venue,
    asOf,
    cards,
    total: kept.length,
    offset,
    pageSize: VALUE_PAGE,
    subjects: [...subjects].map(([subject, n]) => ({ subject, n })).sort((a, b) => b.n - a.n),
    opportunities: opps,
    agedGaps: { n: agedGaps.length, top: agedGaps.slice(0, 3) },
    tests: [
      { id: rec.a.id, name: "Does some price band and subject beat the price after fees? (favourite-longshot lean)", state: rec.a.state, line: rec.a.line },
      { id: "2026-12-06-cross-venue-lead-lag", name: "Does one exchange move first and the other follow?", state: lead.state, line: lead.line },
      { id: rec.c.id, name: "Does the favourite rise over the last day by more than the costs?", state: rec.c.state, line: rec.c.line },
    ],
    record: { settled: rec.settled, from: rec.from, to: rec.to, at: rec.at, cells: rec.cells.filter((c) => venue === "both" || c.venue === venue) },
    paths,
    anyPick: rules.length > 0,
    readings,
    ...(await marksP),
    mediaSummary,
    viewSummary,
    viewRows: Object.fromEntries(cards.flatMap((c) => (stored.has(c.key) ? [[c.key, stored.get(c.key)!]] : []))),
    ladders,
    ladderCounts,
    sort,
    filter: coverage ? { ...filter, coverage } : filter,
    coverageCounts,
    scope: inScope.length,
    verdicts: Object.fromEntries(cards.flatMap((c) => (verdictOf.has(c.key) ? [[c.key, verdictOf.get(c.key)!]] : []))),
    bets: { on: betsOn, total: inScope.filter(isBuy).length },
  };
}

// ------------------------------------------------------------------ the kept board (tabs16)

/**
 * tabs16: the plain board of each exchange (first page, no subject, no filter, board order), as the last full read
 * worked it out, kept in kv "value-board-3:<venue>" ("-3" since kpm5, "-2" since kpm2: a copy under an old name can hold a lock-in the rules of its day let through, so it is not read again) with that read's timings. The live check found the full read at
 * 4.5-8.5 s in every run and once past 15 s on a cold start, so Kalshi › Opportunities sat on its loading line. A page
 * now shows the kept board at once (one kv read); when it is older than the stored list or the hot quotes, or older than
 * VALUE_KEPT_MS, it is marked stale and the page asks for a full read after showing it. Display only: no record reads it.
 */
export const VALUE_KEPT_MS = 30 * 60_000;
export const valueKeptKey = (venue: string): string => `value-board-3:${venue === "kalshi" || venue === "polymarket" ? venue : "both"}`;
/** The kv rows whose newer time makes a kept board stale: the bets run's note (the stored list), the hot quotes job and, kpm1, the matched questions' quotes. */
export const VALUE_BASIS_KEYS = ["bets-notes", "bets-hot-job", "bets-pair-quotes"] as const;

/** True for the query a page opens with (the only one kept): first page, no subject, board order, no filter, all bets. */
export function isPlainQuery(q: ValueQuery): boolean {
  return !(Number(q.offset) > 0) && !q.subject && (!q.sort || q.sort === "default") && q.hasView !== true && q.hasMedia !== true && q.beyond !== true && q.bets !== true && q.coverage !== "few" && q.coverage !== "enough";
}

export type KeptBoard = { board: ValueBoard; at: string; stale: boolean; timings: ValueTimings | null };

/** Whether a kept board written at `keptAt` (ms) is stale at `now`, given the newest basis write (ms, or null). Pure. */
export function keptIsStale(keptAt: number, basisAt: number | null, now: number): boolean {
  if (!Number.isFinite(keptAt)) return true;
  if (!(now - keptAt < VALUE_KEPT_MS)) return true;
  return basisAt != null && basisAt > keptAt;
}

/** The kept plain board of one exchange (or both) and whether it is stale; null when none is kept. One kv read. */
export async function readKeptBoard(sql: Sql, venue: string, now = Date.now()): Promise<KeptBoard | null> {
  const key = valueKeptKey(venue);
  const rows = (await sql.query(`select key, extract(epoch from at) * 1000 as at, case when key = $1 then value end as value from kv where key = any($2::text[])`, [key, [key, ...VALUE_BASIS_KEYS]])) as Array<{ key: string; at: unknown; value: unknown }>;
  const own = rows.find((r) => r.key === key);
  if (!own) return null;
  let v: unknown = own.value;
  try {
    if (typeof v === "string") v = JSON.parse(v);
  } catch {
    return null;
  }
  const kept = v as { board?: ValueBoard; timings?: ValueTimings } | null;
  if (!kept?.board || !Array.isArray(kept.board.cards) || !Array.isArray(kept.board.opportunities)) return null;
  const keptAt = Number(own.at);
  const basis = rows.filter((r) => r.key !== key).map((r) => Number(r.at)).filter(Number.isFinite);
  // kpm2: the copy can outlive its sets' 45 minutes; one past them is not served as money that can be locked in now.
  const board: ValueBoard = {
    ...kept.board,
    cards: kept.board.cards.map((c) => (Array.isArray(c.money) ? { ...c, money: c.money.filter((m) => m.kind !== "lock-in set" || setFresh(m.checkedAt, now)) } : c)),
    opportunities: kept.board.opportunities.filter((o) => o.kind !== "lock-in set" || setFresh(o.at, now)),
  };
  return { board, at: new Date(Number.isFinite(keptAt) ? keptAt : 0).toISOString(), stale: keptIsStale(keptAt, basis.length ? Math.max(...basis) : null, now), timings: kept.timings ?? null };
}

/** Keeps one full read of the plain board with its timings. Never throws. */
export async function keepBoard(sql: Sql, venue: string, board: ValueBoard, timings: ValueTimings | null): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [valueKeptKey(venue), JSON.stringify({ board, timings })]).catch(() => undefined);
}
