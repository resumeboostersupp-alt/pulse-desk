// The strategy view's server side: the market-quality board read from the stored list, the H10 gap-spell log, and
// the collector step that stores the quotes and public trade tapes the forward tests registered on 2026-12-06 need
// (2026-12-06-cross-venue-lead-lag, -large-trade-imbalance, -paper-market-making, -h10-gap-sightings).
//
// Read-only against the exchanges: nothing here can place an order. Only hosts the site already reads are asked
// (Kalshi's trade API, Polymarket's gamma and data APIs), through the same paced, refusal-aware reader as the bets
// list (bets-guard.ts). A 403, 418, 429 or 451 from a host pauses this step's reads of that host for a whole day;
// it never switches to another host.
import type { Sql } from "./db.ts";
import { strictPairsSql } from "./bet-gap-sql.ts";
import { beforeStart, isBookSource } from "./game-start.ts";
import { closedSql } from "./e2e8/spell-rule.ts";
import { closeCutOf, markRuleStart } from "./e2e8/spell-rule.server.ts";
import { getJson as guardedGet, type Got } from "./bets-guard.ts";
import { keepVerdict, storedNow } from "./algo12/kept.server.ts";
import {
  adverseFlags,
  correlatedGroups,
  flowEvents,
  flowStatus,
  h10Table,
  isDayRefusal,
  leadRows,
  leadStatus,
  mmStatus,
  paperFills,
  parseKalshiTrades,
  parsePolymarketTrades,
  PAUSE_MS,
  qualityOf,
  STRATEGY_TESTS,
  takerFeeOne,
  topicTab,
  type FlowStatus,
  type Flag,
  type Group,
  type H10Table,
  type LeadStatus,
  type MMStatus,
  type Quality,
  type TapeTrade,
  type Tick,
} from "./bets-strategy.ts";
import type { LockedRow } from "./mispriced.ts";

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const GAMMA = "https://gamma-api.polymarket.com";
const DATA = "https://data-api.polymarket.com/v2";

/** Minutes between runs of the collector step, and between related-question checks. */
export const RUN_MINUTES = 10;
export const RELATED_MINUTES = 30;
/** Strict pairs read per run, and markets tracked per exchange per day. */
export const PAIRS_PER_RUN = 60;
export const TRACKED_PER_VENUE = 10;
/** Ticks and trades older than this are deleted (the forward tests are judged by 2027-06-30). */
const KEEP_DAYS = 400;

// ------------------------------------------------------------------ H10: every spell kept

/**
 * Copies the spells the regular gap check has just written (gap_log, whose row keeps only each gap's latest spell)
 * into arb_sightings, one row per spell. Called at the end of recordGaps in bets.server.ts, right after it writes.
 */
export async function keepGapSpells(sql: Sql): Promise<void> {
  await sql.query(
    `insert into arb_sightings (key, kind, source, label, url, first_seen, last_seen, checks, best_profit, outlay)
     select key, kind, 'gaps', label, url, first_seen, last_seen, checks, best_profit, outlay from gap_log where last_seen > now() - interval '2 minutes'
     on conflict (key, first_seen) do update set last_seen = excluded.last_seen, checks = excluded.checks, best_profit = excluded.best_profit, outlay = excluded.outlay, label = excluded.label, url = excluded.url`,
  );
}

/**
 * Spells of the related-question check: a sighting extends the key's latest spell unless two related checks in a row
 * were written without it (e2e8, register 2026-12-25-e2e8-gap-spell-two-missed; it was "within 50 minutes", and the
 * check runs about every 30), else starts a new one. Also counts the check.
 */
export async function logRelated(sql: Sql, rows: LockedRow[]): Promise<number> {
  const keep = rows.filter((r) => r && typeof r.key === "string" && Number.isFinite(r.profit) && r.profit > 0);
  // The rule's start, once, before the first related check's sightings under it.
  await markRuleStart(sql, "related").catch(() => undefined);
  if (keep.length) {
    const json = JSON.stringify(keep.map((r) => ({ key: `related|${r.key}`, kind: r.kind, label: String(r.title ?? "").slice(0, 200), url: String(r.url ?? ""), profit: r.profit, outlay: Number.isFinite(r.outlay) ? r.outlay : 0 })));
    const cut = await closeCutOf(sql, "related");
    await sql.query(
      `with x as (select * from jsonb_to_recordset($1::jsonb) as x(key text, kind text, label text, url text, profit double precision, outlay double precision)),
       open as (
         update arb_sightings s set last_seen = now(), checks = s.checks + 1, best_profit = greatest(s.best_profit, x.profit), outlay = x.outlay
         from x where s.key = x.key and s.source = 'related' and not ${closedSql("s", "$2")}
           and s.first_seen = (select max(t.first_seen) from arb_sightings t where t.key = s.key) returning s.key
       )
       insert into arb_sightings (key, kind, source, label, url, first_seen, last_seen, checks, best_profit, outlay)
       select key, kind, 'related', label, url, now(), now(), 1, profit, outlay from x where key not in (select key from open)`,
      [json, cut],
    );
  }
  await sql.query(`insert into arb_checks (at, source, found) values (now(), 'related', $1)`, [keep.length]);
  return keep.length;
}

/** The H10 frequency table over everything logged so far. */
export async function h10(sql: Sql): Promise<H10Table> {
  const rows = (await sql.query(`select kind, extract(epoch from first_seen) * 1000 as f, extract(epoch from last_seen) * 1000 as l, checks, best_profit, outlay from arb_sightings`)) as unknown as Array<{ kind: string; f: number; l: number; checks: number; best_profit: number; outlay: number }>;
  // The regular check's own counts, from when this log began (the first spell or related check written), not before.
  const [g] = (await sql.query(`select count(*)::int as n, count(*) filter (where found > 0)::int as any, to_char(min(at) at time zone 'UTC', 'YYYY-MM-DD') as since from gap_checks
     where at >= (select least((select min(at) from arb_checks), (select min(first_seen) from arb_sightings)))`)) as unknown as Array<{ n: number; any: number; since: string | null }>;
  const [r] = (await sql.query(`select count(*)::int as n, count(*) filter (where found > 0)::int as any from arb_checks`)) as unknown as Array<{ n: number; any: number }>;
  return h10Table(
    rows.map((x) => ({ kind: String(x.kind), firstSeen: Number(x.f), lastSeen: Number(x.l), checks: Number(x.checks) || 1, bestProfit: Number(x.best_profit) || 0, outlay: Number(x.outlay) || 0 })),
    { total: Number(g?.n ?? 0) + Number(r?.n ?? 0), withAny: Number(g?.any ?? 0) + Number(r?.any ?? 0), since: g?.since ?? null },
  );
}

// ------------------------------------------------------------------ the collector step

export type Fetcher = (url: string, init?: { timeoutMs?: number }) => Promise<Got>;
export type StrategyDeps = {
  get: Fetcher;
  related: (sql: Sql) => Promise<{ rows: LockedRow[]; note: string }>;
  now: () => number;
  /** weak3: quote the bet stories' markets in the requests' free places (src/lib/weak3/stance-ticks.ts); default STANCE_TICKS_ON. */
  stanceTicks?: boolean;
};

const defaultDeps = (): StrategyDeps => ({
  get: (url, init) => guardedGet(url, init),
  related: async (sql) => (await import("./bets.server.ts")).relatedGaps(sql),
  now: () => Date.now(),
});

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [key])) as unknown as Array<{ value: unknown }>;
  if (!row) return null;
  const v = typeof row.value === "string" ? (() => { try { return JSON.parse(row.value as string); } catch { return null; } })() : row.value;
  return (v ?? null) as T | null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
}
/** True for the one caller that moved the marker; every other caller until it is `minutes` old gets false. */
async function claimTurn(sql: Sql, key: string, minutes: number): Promise<boolean> {
  const rows = (await sql.query(`insert into kv (key, value, at) values ($1, 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - make_interval(secs => $2) returning key`, [key, Math.max(1, minutes * 60)])) as unknown[];
  return rows.length > 0;
}

type Tracked = { day: string; kalshi: string[]; polymarket: Array<{ id: string; first: string; second: string }> };

/** The day's tracked markets, chosen at the first run of each UTC day by the registered rule and kept for the day. */
async function trackedFor(sql: Sql, day: string): Promise<Tracked> {
  const kept = await kvGet<Tracked>(sql, "strategy-tracked");
  if (kept && kept.day === day && Array.isArray(kept.kalshi) && Array.isArray(kept.polymarket)) return kept;
  const pick = async (venue: string) =>
    (await sql.query(
      `select id, outcome, other from bets
       where venue = $1 and bid is not null and ask is not null and bid > 0 and ask < 1 and ask - bid between 0.01 - 1e-9 and 0.1 + 1e-9
         and closes_at > now() + interval '1 day' and closes_at < now() + interval '21 days'
         and seen_at > now() - interval '12 hours' and event !~* '\\mvs\\.?\\M'
       order by (case when venue = 'kalshi' then volume_day * coalesce(price, (bid + ask) / 2) else volume_day end) desc, id
       limit ${TRACKED_PER_VENUE}`,
      [venue],
    )) as unknown as Array<{ id: string; outcome: string; other: string }>;
  const k = await pick("kalshi");
  const p = await pick("polymarket");
  const out: Tracked = { day, kalshi: k.map((r) => r.id), polymarket: p.map((r) => ({ id: r.id, first: r.other ? r.outcome : "Yes", second: r.other || "No" })) };
  await kvSet(sql, "strategy-tracked", out);
  return out;
}

/** The gap scanner's strict pairs (bets.server.ts betGaps), most traded on Polymarket first. */
async function strictPairs(sql: Sql): Promise<Array<{ k: string; p: string; key: string }>> {
  const rows = (await sql.query(strictPairsSql(PAIRS_PER_RUN))) as unknown as Array<{ k: string; p: string; key: string }>;
  return rows.map((r) => ({ k: String(r.k), p: String(r.p), key: String(r.key) }));
}

const unitOf = (x: unknown) => {
  const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) && v > 0 && v < 1 ? v : null;
};
const sizeOf = (x: unknown) => {
  const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
};

/**
 * One run: quotes for the strict pairs and the tracked markets (one request per exchange), the tracked markets'
 * trades since the last read, and at most every 30 minutes the related-question check, logged for H10. At most one
 * run every RUN_MINUTES, taken by a single statement. Returns a line for the collector's log. Never throws.
 */
export async function collectStrategy(sql: Sql, deadline = Date.now() + 30000, deps: StrategyDeps = defaultDeps()): Promise<string> {
  try {
    if (deadline - deps.now() < 8000) return "strategy: skipped, too little time left";
    if (!(await claimTurn(sql, "strategy-run", RUN_MINUTES - 0.5))) return "strategy: ran recently";
    const now = deps.now();
    const paused = (await kvGet<Record<string, number>>(sql, "strategy-pause")) ?? {};
    const isPaused = (url: string) => (paused[hostOf(url)] ?? 0) > now;
    const notes: string[] = [];
    const pause = async (url: string, status: number) => {
      paused[hostOf(url)] = now + PAUSE_MS;
      await kvSet(sql, "strategy-pause", paused);
      notes.push(`${hostOf(url)} answered ${status}; paused for a day`);
    };
    const get = async (url: string, timeoutMs = 8000): Promise<Got | null> => {
      if (isPaused(url) || deadline - deps.now() < 2000) return null;
      const got = await deps.get(url, { timeoutMs: Math.min(timeoutMs, deadline - deps.now() - 1000) });
      if (isDayRefusal(got.status) && !got.skipped) await pause(url, got.status);
      return got.status === 200 ? got : null;
    };
    const at = new Date(now).toISOString();
    const tracked = await trackedFor(sql, at.slice(0, 10));
    const pairs = await strictPairs(sql);
    const pairOf = new Map<string, string>();
    for (const p of pairs) {
      pairOf.set(`kalshi|${p.k}`, p.key);
      pairOf.set(`polymarket|${p.p}`, p.key);
    }
    const ticks: Array<{ venue: string; id: string; bid: number | null; ask: number | null; bid_size: number | null; ask_size: number | null; pair: string }> = [];
    // weak3 (W2): with the switch on, the free places of the two quote requests below carry the markets the bet stories
    // named (entry hour first); off, nothing changes. Never a new request: the same one per exchange.
    const { STANCE_TICKS_ON, fillFreePlaces, nextMisses, missWhyOf, MISSES_KEY } = await import("./weak3/stance-ticks.ts");
    const story = (deps.stanceTicks ?? STANCE_TICKS_ON) ? await import("./weak3/stance-ticks.server.ts").then((m) => m.readStanceMarkets(sql, now)).catch(() => null) : null;
    // Kalshi: one request for every ticker.
    const kBase = [...new Set([...pairs.map((p) => p.k), ...tracked.kalshi])].filter((id) => /^[A-Za-z0-9._-]{1,80}$/.test(id)).slice(0, 100);
    // Only into a request that goes anyway: with no pair and no tracked market, no request is made for story markets alone.
    const kStory = story && kBase.length ? fillFreePlaces(kBase, story.kalshi, now) : [];
    const kIds = [...kBase, ...kStory];
    let kAnswered = false;
    let pAnswered = false;
    // weak8 (W2): each answered market as the exchange gave it, so a story market's miss records why (missWhyOf).
    const kSeen = new Map<string, Record<string, unknown>>();
    const pSeen = new Map<string, Record<string, unknown>>();
    if (kIds.length) {
      const got = await get(`${KALSHI}/markets?limit=100&tickers=${kIds.map(encodeURIComponent).join(",")}`);
      kAnswered = got != null;
      for (const m of ((got?.body as { markets?: Array<Record<string, unknown>> } | null)?.markets ?? [])) {
        if (m && typeof m.ticker === "string") kSeen.set(m.ticker, m);
        if (!m || (m.status !== "active" && m.status !== "open")) continue;
        const id = String(m.ticker ?? "");
        ticks.push({ venue: "kalshi", id, bid: unitOf(m.yes_bid_dollars), ask: unitOf(m.yes_ask_dollars), bid_size: sizeOf(m.yes_bid_size_fp), ask_size: sizeOf(m.yes_ask_size_fp), pair: pairOf.get(`kalshi|${id}`) ?? "" });
      }
    }
    // Polymarket: one request for every market; it also gives each market's condition id for the trade tape.
    const pBase = [...new Set([...pairs.map((p) => p.p), ...tracked.polymarket.map((t) => t.id)])].filter((id) => /^[A-Za-z0-9._-]{1,80}$/.test(id)).slice(0, 100);
    const pStory = story && pBase.length ? fillFreePlaces(pBase, story.polymarket, now) : [];
    const pIds = [...pBase, ...pStory];
    const condition = new Map<string, string>();
    if (pIds.length) {
      const got = await get(`${GAMMA}/markets?limit=100&${pIds.map((id) => `id=${encodeURIComponent(id)}`).join("&")}`);
      pAnswered = got != null;
      for (const m of Array.isArray(got?.body) ? (got!.body as Array<Record<string, unknown>>) : []) {
        if (m && m.id != null) pSeen.set(String(m.id), m);
        if (!m || m.closed === true || m.active === false) continue;
        const id = String(m.id ?? "");
        if (typeof m.conditionId === "string") condition.set(id, m.conditionId);
        ticks.push({ venue: "polymarket", id, bid: unitOf(m.bestBid), ask: unitOf(m.bestAsk), bid_size: null, ask_size: null, pair: pairOf.get(`polymarket|${id}`) ?? "" });
      }
    }
    // weak7 (W2): which story markets rode and came back without a two-sided quote (closed, not yet open, one-sided),
    // so the next run gives their places to others first (fillFreePlaces). Only when story markets rode; one kv write.
    // A request that got no answer (paused, out of time, an error) counts no miss: nothing came back to judge.
    const kAsked = kAnswered ? kStory : [];
    const pAsked = pAnswered ? pStory : [];
    if (story && (kAsked.length || pAsked.length)) {
      const two = (venue: string) => new Set(ticks.filter((t) => t.venue === venue && t.bid != null && t.ask != null).map((t) => t.id));
      const { readMisses } = await import("./weak3/stance-ticks.server.ts");
      const whyOf = (venue: "kalshi" | "polymarket", ids: readonly string[], seen: Map<string, Record<string, unknown>>) => new Map(ids.map((id) => [id, missWhyOf(venue, seen.get(id))] as const));
      let m = nextMisses(await readMisses(sql), "kalshi", kAsked, two("kalshi"), now, whyOf("kalshi", kAsked, kSeen));
      m = nextMisses(m, "polymarket", pAsked, two("polymarket"), now, whyOf("polymarket", pAsked, pSeen));
      await kvSet(sql, MISSES_KEY, m).catch(() => undefined);
    }
    if (ticks.length) {
      await sql.query(
        `insert into bet_ticks (venue, id, at, bid, ask, bid_size, ask_size, pair)
         select venue, id, $2::timestamptz, bid, ask, bid_size, ask_size, pair from jsonb_to_recordset($1::jsonb) as x(venue text, id text, bid float8, ask float8, bid_size float8, ask_size float8, pair text)
         on conflict do nothing`,
        [JSON.stringify(ticks), at],
      );
    }
    // The tracked markets' trades since the last stored one (at most the last hour).
    const trades: TapeTrade[] = [];
    const since = async (venue: string, id: string) => {
      const [row] = (await sql.query(`select extract(epoch from max(at)) as s from bet_trades where venue = $1 and id = $2`, [venue, id])) as unknown as Array<{ s: number | null }>;
      return Math.max(Math.floor(now / 1000) - 3600, row?.s != null ? Math.floor(Number(row.s)) : 0);
    };
    for (const id of tracked.kalshi) {
      const got = await get(`${KALSHI}/markets/trades?ticker=${encodeURIComponent(id)}&limit=500&min_ts=${await since("kalshi", id)}`, 6000);
      if (got) trades.push(...parseKalshiTrades(got.body, id));
    }
    for (const t of tracked.polymarket) {
      const c = condition.get(t.id);
      if (!c) continue;
      const got = await get(`${DATA}/trades?condition=${encodeURIComponent(c)}&limit=500`, 6000);
      const from = (await since("polymarket", t.id)) * 1000;
      if (got) trades.push(...parsePolymarketTrades(got.body, t.id, t.first, t.second).filter((x) => x.at >= from));
    }
    if (trades.length) {
      await sql.query(
        `insert into bet_trades (venue, id, trade_id, at, yes_price, size, taker_side)
         select venue, id, trade_id, to_timestamp(at / 1000.0), yes_price, size, taker_side from jsonb_to_recordset($1::jsonb) as x(venue text, id text, trade_id text, at float8, yes_price float8, size float8, taker_side text)
         on conflict do nothing`,
        [JSON.stringify(trades.map((x) => ({ venue: x.venue, id: x.id, trade_id: x.tradeId, at: x.at, yes_price: x.yesPrice, size: x.size, taker_side: x.takerSide })))],
      );
    }
    // H10: the related-question check, at most every 30 minutes.
    let related = "";
    if (deadline - deps.now() > 16000 && (await claimTurn(sql, "strategy-related", RELATED_MINUTES - 1))) {
      const r = await deps.related(sql).catch(() => ({ rows: [] as LockedRow[], note: "failed" }));
      related = `; related check: ${await logRelated(sql, r.rows.filter((x) => x.how === "live"))} locked${r.note ? ` (${r.note})` : ""}`;
    }
    // The forward tests' status, worked out at most every three hours and kept for the page.
    if (deadline - deps.now() > 6000 && (await claimTurn(sql, "strategy-status-run", 180))) await kvSet(sql, "strategy-status", await keepStatus(sql, await forwardStatus(sql, deps.now())));
    await sql.query(`delete from bet_ticks where at < now() - make_interval(days => ${KEEP_DAYS})`);
    await sql.query(`delete from bet_trades where at < now() - make_interval(days => ${KEEP_DAYS})`);
    const storyNote = story && kStory.length + pStory.length > 0 ? `, ${kStory.length + pStory.length} story markets in free places` : "";
    return `strategy: ${ticks.length} quotes (${pairs.length} pairs${storyNote}), ${trades.length} trades${related}${notes.length ? `; ${notes.join("; ")}` : ""}`;
  } catch (error) {
    return `strategy failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
}

// ------------------------------------------------------------------ the forward tests' status

export type ForwardStatus = { at: string; lead: LeadStatus; flow: FlowStatus; mm: MMStatus & { bySide: { bought: number; sold: number } }; ticks: number; trades: number; since: string | null };

/** algo12: each of the three is judged once: its first verdict (or the one the stored status already shows) stands. */
export async function keepStatus(sql: Sql, s: ForwardStatus): Promise<ForwardStatus> {
  const before = await storedNow<ForwardStatus>(sql, "strategy-status");
  const decided = (x: { state: string }) => x.state !== "filling in";
  return {
    ...s,
    lead: await keepVerdict(sql, STRATEGY_TESTS.leadLag, s.lead, decided, before?.lead),
    flow: await keepVerdict(sql, STRATEGY_TESTS.imbalance, s.flow, decided, before?.flow),
    mm: await keepVerdict(sql, STRATEGY_TESTS.paperMM, s.mm, decided, before?.mm),
  };
}

/** Reads the stored ticks, trades and settlements and works out each registered forward test's measure. */
export async function forwardStatus(sql: Sql, now = Date.now()): Promise<ForwardStatus> {
  const tickRows = (await sql.query(`select venue, id, extract(epoch from at) * 1000 as at, bid, ask, pair from bet_ticks order by at`)) as unknown as Array<{ venue: string; id: string; at: number; bid: number | null; ask: number | null; pair: string }>;
  const ticks: Tick[] = tickRows.map((t) => ({ venue: t.venue, id: t.id, at: Number(t.at), bid: t.bid == null ? null : Number(t.bid), ask: t.ask == null ? null : Number(t.ask), pair: t.pair || null }));
  const tradeRows = (await sql.query(`select venue, id, trade_id, extract(epoch from at) * 1000 as at, yes_price, size, taker_side from bet_trades order by at`)) as unknown as Array<{ venue: string; id: string; trade_id: string; at: number; yes_price: number; size: number; taker_side: string }>;
  const trades: TapeTrade[] = tradeRows.map((t) => ({ venue: t.venue, id: t.id, tradeId: t.trade_id, at: Number(t.at), yesPrice: Number(t.yes_price), size: Number(t.size), takerSide: t.taker_side === "yes" ? "yes" : "no" }));
  const tapeMarkets = new Set(trades.map((t) => `${t.venue}|${t.id}`));
  // The tracked markets are the ones with a tape; paper quotes and flow events are only read for them.
  const trackedTicks = ticks.filter((t) => tapeMarkets.has(`${t.venue}|${t.id}`));
  const rates = new Map(((await sql.query(`select id, fee_rate from bets where venue = 'polymarket' and id = any($1::text[])`, [[...tapeMarkets].filter((k) => k.startsWith("polymarket|")).map((k) => k.slice(11))])) as unknown as Array<{ id: string; fee_rate: number | null }>).map((r) => [r.id, r.fee_rate == null ? null : Number(r.fee_rate)] as const));
  const fills = paperFills(trackedTicks, trades);
  const ids = [...new Set(fills.map((f) => `${f.venue}|${f.id}`))];
  const results = new Map<string, boolean>();
  if (ids.length) {
    // Looked up on the (venue, id) key: matching on venue || '|' || id read the whole results table every run.
    const split = ids.map((k) => [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)]);
    const res = (await sql.query(`select r.venue, r.id, r.yes from bet_results r join unnest($1::text[], $2::text[]) as k(venue, id) on r.venue = k.venue and r.id = k.id where r.yes is not null`, [split.map((x) => x[0]), split.map((x) => x[1])])) as unknown as Array<{ venue: string; id: string; yes: boolean }>;
    for (const r of res) results.set(`${r.venue}|${r.id}`, r.yes === true);
  }
  const mm = mmStatus(fills, results, now);
  const since = ticks.length ? new Date(ticks[0].at).toISOString().slice(0, 10) : null;
  return {
    at: new Date(now).toISOString(),
    lead: leadStatus(leadRows(ticks), now),
    flow: flowStatus(flowEvents(trackedTicks, trades, undefined, (id) => rates.get(id) ?? null), now),
    mm: { ...mm, bySide: { bought: fills.filter((f) => f.side === "bought yes").length, sold: fills.filter((f) => f.side === "sold yes").length } },
    ticks: ticks.length,
    trades: trades.length,
    since,
  };
}

// ------------------------------------------------------------------ the board

export type ModelEdge = { state: "tested"; source: string; chance: number; side: "yes" | "no"; price: number; fee: number; edge: number } | { state: "untested"; note: string };
export type BoardRow = {
  venue: string;
  id: string;
  event: string;
  outcome: string;
  category: string;
  url: string;
  price: number | null;
  bid: number | null;
  ask: number | null;
  quality: Quality;
  flags: Flag[];
  edge: ModelEdge;
  /** When the stored quote was read from the exchange. */
  seenAt: string | null;
};
export type StrategyBoard = {
  rows: BoardRow[];
  /** Rows looked at, and how many pass the quality filter. */
  looked: number;
  passing: number;
  groups: Group[];
  h10: H10Table | null;
  forward: ForwardStatus | null;
  usableSources: string[];
  asOf: string | null;
  hours: number;
};
export type BoardQuery = { venue?: string; tab?: string; quality?: boolean; hours?: number };

/**
 * The market-quality board: the most traded stored bets (in dollars; Kalshi's contracts are priced at their mid), with
 * their quality columns, warnings, a model edge only where a source has passed the forward record, the groups that
 * move together, the H10 table and the forward tests' last worked-out status. Reads the database only.
 */
export async function strategyBoard(sql: Sql, q: BoardQuery = {}, now = Date.now()): Promise<StrategyBoard> {
  const venue = q.venue === "kalshi" || q.venue === "polymarket" ? q.venue : null;
  const tab = q.tab === "politics" || q.tab === "economy" || q.tab === "weather" ? q.tab : null;
  const hours = Number.isFinite(q.hours) && (q.hours as number) >= 1 && (q.hours as number) <= 168 ? Math.round(q.hours as number) : 24;
  const raw = (await sql.query(
    `select venue, id, event_id, event, outcome, category, url, price, bid, ask, bid_size, ask_size, fee_rate, settles, volume_day, change_day,
       to_char(closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes_at, to_char(seen_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as seen_at
     from bets
     where ($1::text is null or venue = $1) and price is not null and (closes_at is null or closes_at > now()) and seen_at > now() - interval '12 hours'
     order by (case when venue = 'kalshi' then volume_day * coalesce(price, 0.5) else volume_day end) desc, venue, id
     limit 3000`,
    [venue],
  )) as unknown as Array<Record<string, unknown>>;
  const inTab = raw.filter((r) => !tab || topicTab(String(r.category ?? ""), String(r.event ?? "")) === tab);
  const marks = (await sql.query(
    `select distinct on (venue, id, source) venue, id, source, chance, to_jsonb(outside_marks)->>'starts_at' as starts_at from outside_marks where rev >= 2 and at > now() - interval '2 days' order by venue, id, source, at desc`,
  ).catch(() => [])) as unknown as Array<{ venue: string; id: string; source: string; chance: number; starts_at: string | null }>;
  let usable = new Set<string>();
  let names = new Map<string, { name: string; verdict: string }>();
  try {
    const { outsideRecord } = await import("./outside-ledger.server.ts");
    const record = await outsideRecord(sql);
    usable = new Set(record.sources.filter((s) => s.verdict === "usable").map((s) => s.source));
    names = new Map(record.sources.map((s) => [s.source, { name: s.name, verdict: s.verdict }]));
  } catch {
    // No record: every source reads as untested.
  }
  const byBet = new Map<string, Array<{ source: string; chance: number }>>();
  // algo26: a bookmaker's line is left out once its game is within the hour of its start, has started, or has no known start.
  for (const m of marks) if (!isBookSource(m.source) || beforeStart({ venue: m.venue, id: m.id, stated: [m.starts_at] }, now)) byBet.set(`${m.venue}|${m.id}`, [...(byBet.get(`${m.venue}|${m.id}`) ?? []), { source: m.source, chance: Number(m.chance) }]);
  const num = (x: unknown) => (x == null ? null : Number.isFinite(Number(x)) ? Number(x) : null);
  const all: BoardRow[] = inTab.map((r) => {
    const v = String(r.venue);
    const bid = num(r.bid);
    const ask = num(r.ask);
    const quality = qualityOf({ venue: v, bid, ask, bidSize: num(r.bid_size), askSize: num(r.ask_size), volumeDay: Number(r.volume_day) || 0, price: num(r.price), closesAt: (r.closes_at as string) ?? null, settles: String(r.settles ?? ""), feeRate: num(r.fee_rate) }, now);
    const sources = byBet.get(`${v}|${String(r.id)}`) ?? [];
    const tested = sources.find((s) => usable.has(s.source));
    let edge: ModelEdge;
    if (tested && bid != null && ask != null) {
      const yesFee = takerFeeOne(v, ask, num(r.fee_rate));
      const noFee = takerFeeOne(v, 1 - bid, num(r.fee_rate));
      const yesEdge = tested.chance - ask - yesFee;
      const noEdge = bid - tested.chance - noFee;
      edge = yesEdge >= noEdge
        ? { state: "tested", source: names.get(tested.source)?.name ?? tested.source, chance: tested.chance, side: "yes", price: ask, fee: yesFee, edge: yesEdge }
        : { state: "tested", source: names.get(tested.source)?.name ?? tested.source, chance: tested.chance, side: "no", price: 1 - bid, fee: noFee, edge: noEdge };
    } else {
      const named = sources.map((s) => names.get(s.source)?.name ?? s.source);
      edge = { state: "untested", note: named.length ? `${[...new Set(named)].join(", ")}: not shown usable by the forward record yet` : "no tested source speaks on this bet" };
    }
    return {
      venue: v,
      id: String(r.id),
      event: String(r.event ?? ""),
      outcome: String(r.outcome ?? ""),
      category: String(r.category ?? ""),
      url: String(r.url ?? ""),
      price: num(r.price),
      bid,
      ask,
      quality,
      flags: adverseFlags({ title: `${String(r.event ?? "")} ${String(r.outcome ?? "")}`, closesAt: (r.closes_at as string) ?? null, changeDay: num(r.change_day) }, now, hours),
      edge,
      seenAt: (r.seen_at as string) ?? null,
    };
  });
  const passing = all.filter((r) => r.quality.passes);
  const rows = (q.quality ? passing : all).slice(0, 60);
  const groups = correlatedGroups(inTab.map((r) => ({ venue: String(r.venue), eventId: String(r.event_id ?? ""), title: String(r.event ?? ""), category: String(r.category ?? ""), volumeDay: Number(r.volume_day) || 0 })));
  const asOf = inTab.reduce<string | null>((m, r) => (typeof r.seen_at === "string" && (!m || r.seen_at > m) ? r.seen_at : m), null);
  const h10Out = await h10(sql).catch(() => null);
  const forward = await kvGet<ForwardStatus>(sql, "strategy-status").catch(() => null);
  return { rows, looked: all.length, passing: passing.length, groups, h10: h10Out, forward, usableSources: [...usable].map((s) => names.get(s)?.name ?? s), asOf, hours };
}

// ------------------------------------------------------------------ what the site already found (quoted, not re-tested)

export type Finding = { id: string; name: string; said: string };

/** The verdicts already on the Tests tab that the strategy guide quotes, read from their own results files. */
export async function strategyFindings(): Promise<Finding[]> {
  const out: Finding[] = [];
  const add = async (id: string, name: string, read: () => Promise<string>) => {
    try {
      out.push({ id, name, said: await read() });
    } catch {
      out.push({ id, name, said: "Its results file could not be read just now; see the Tests tab." });
    }
  };
  await add("2026-12-02-kalshi-longshot-fills", "Long shots and resting favourite orders on Kalshi", async () => {
    const r = (await import("./kalshi-fills-results.ts")).kalshiFills;
    return `${r.armA.pass || r.armB.pass ? "Passed" : "Did not pass"}. Cheap 'yes' fills: ${r.armA.verdict.split(". ")[0]}. Resting 'no' at 85-98¢: ${r.armB.verdict.split(". ")[0]}.${r.armB.killed ? " By the registered kill, the site does not imply that resting orders on favourites pay." : ""}`;
  });
  await add("2026-11-30-likelier-side", "Buying the likelier side a day before the close", async () => {
    const r = (await import("./bets-backtest.ts")).betsBacktest;
    return r.paid.length ? `Paid in: ${r.paid.join(", ")}.` : `No band paid on either exchange (Kalshi ${(r.kalshi.overall.result * 100).toFixed(1)}¢ a share overall over ${r.kalshi.markets} bets, Polymarket ${(r.polymarket.overall.result * 100).toFixed(1)}¢ over ${r.polymarket.markets}, before fees).`;
  });
  await add("2026-12-02-archive-discover-confirm", "Mispriced kinds of bet found early, checked later", async () => (await import("./archive-discover-results.ts")).archiveDiscover.verdict.siteHeader ?? "See the Tests tab.");
  await add("2026-12-02-archive-calibration-atlas", "How often bets at each price came true (descriptive)", async () => {
    const r = (await import("./archive-atlas-results.ts")).archiveAtlas;
    return `${r.verdict.kalshi} ${r.verdict.polymarket}`;
  });
  await add(STRATEGY_TESTS.h9, "H9: maker or taker at the extremes, on Kalshi", async () => {
    const r = (await import("./h9-maker-taker-results.ts")).h9MakerTaker;
    if (r.placeboPass) return r.headline;
    const per = (m: number | null) => (m == null ? "–" : `${m >= 0 ? "+" : "−"}${Math.abs(m * 100).toFixed(1)}¢ per dollar`);
    const word: Record<string, string> = { PASSES: "passed", LOSES: "lost money", "NO USABLE LEAN": "no usable lean", VOID: "void" };
    return `${r.cells.map((c) => `${c.label}: ${per(c.halves.post.mean)} since May 2025 after the fee (t ${c.halves.post.t ?? "–"}; early ${c.halves.postEarly.t ?? "–"}, late ${c.halves.postLate.t ?? "–"}), ${word[c.verdict] ?? c.verdict}`).join("; ")}.`;
  });
  return out;
}
