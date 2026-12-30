// Marketstack on the deployed server (marketstack2 round, 2026-12-09; rules, budget and licence reading in
// marketstack.ts and research/marketstack-terms.md). Everything is behind /api/jobs (CRON_SECRET) and off until asked:
//
//   probe      /api/jobs?marketstack=probe: at most 8 requests that say what the key can do. Facts only are kept.
//   the step   the collector step "marketstack" (and /api/jobs?marketstack=run), in this order each pass:
//              directory (exchanges and tickers, once a month), end-of-day rows (the most traded names after every
//              session, the rest in turn), 15-year history (one ticker at a time, most traded first, with its splits
//              and dividends), the later tabs' stores (indexes, bonds, commodities, fund holdings), the accuracy
//              comparison, and, once that has passed and the switch is on, missing rows of closes_daily.
//   loaders    what pages and other steps may call (bottom of this file). Each answers shown: false with the reason
//              until the accuracy comparison has passed for its field.
//
// THE COUNT COMES FIRST. Every request is taken from api_quota BEFORE it is made (takeUnits): the month's row for id
// "marketstack" only ever grows while it stays at or under HARD_STOP (97,000), in one statement, so no two passes can
// both spend the last one. A database that does not answer means NO request. A pass also has a ceiling on requests of
// its own, a 401 stops the step, a 429 or a challenge pauses it for a day, and a 403 (Marketstack's "not on your
// plan") writes the endpoint down as never to be asked again. No loop here asks twice for the same thing: each turn
// either moves a stored cursor or ends the loop.
//
// THE KEY is read from the environment at the moment of a request and added to that request's address (Marketstack
// takes it no other way). The address is never logged, stored or put in a note: notes name endpoints and symbols only.
import { gunzipSync, gzipSync } from "node:zlib";
import type { Sql } from "./db.ts";
import { periods, providerStops } from "./ingest/quota.ts";
import { addDays, closeMinuteOf, isMarketOpen, isSession, lastClosedSession, newYorkNow, previousSession, sessionsBetween } from "./nyse-calendar.ts";
import { politeFetch, retryAfterMs } from "./polite-fetch.ts";
import { claimRun, finishRun, holderName } from "./run-lock.ts";
import {
  COMMODITIES, EMPTY_RUN_STOP, FIELDS, HARD_STOP, STOP_SHARE, HISTORY_TRIES, INDEX_WANTED, LANES, MAX_FUNDS_A_MONTH, MAX_INDEXES, MAX_ROWS, MAX_SYMBOLS, MS_HOST, MS_LABEL, MS_LICENCE, PACE_PAUSE_MS, PLANS, REFUSAL_PAUSE_MS, REQUEST_GAP_MS, SAMPLE_DAYS, SAMPLE_TICKERS, STEPS, WORLD_BONDS,
  accuracyTable, askForms, cleanAdjusted, type OlderBar, oneRowPerExDay, latestBySymbol, miscFigure, liveText, rtPerPass, msLabel, MS_UNCHECKED, flatRow, parseIntraday, type MsIntradayBar, benchmarkNames, capsFor, dayCapFor, laneDayFor, daysLeftInMonth, historyMonthFor, historyDayFor, paceOf, requestsFor, cleanSymbol, compareTicker, costFromDrop, errorCodeOf, findMarketstackKey, gate, judge, keyLine, laneDayCap, liveVerdict, mergeState, newestStamp, miscRows, newState, olderPart, packBars, pagination, parseDividends, parseEod, parseExchanges, parseSplits, parseTickers, shapeOf, planBudget, progressText, rankQueue, refusalOf, sampleKey, settleCost, toMs, unitsFor, unpackBars, urls, usageFromHeaders, withKey,
  type Accuracy, type Bar, type DirExchange, type Budget, type Caps, type CostModel, type Dividend, type Endpoint, type Field, type LaneId, type OtherSeries, type Pace, type Pack, type PlanId, type QueueSeed, type Shown, type Split, type State, type StepId, type TickerCheck,
} from "./marketstack.ts";
import { ownRows } from "./sig24/history-fills.ts";
import { cutText, splitsOf, trustedCloses } from "./sig24/trusted.ts";

export const STATE_KEY = "marketstack-state";
export const PROBE_KEY = "marketstack-probe";
export const ACCURACY_KEY = "marketstack-accuracy";
export const CLAIM_KEY = "marketstack-claim";
/** Why history reads came back empty: every request made for the latest of them (no key, no price). */
export const HISTORY_WHY_KEY = "marketstack-history-why";
/** The collector's share of a pass, and a call of its own (marketstack3: sized from the call's time, not a fixed 150). */
export const COLLECTOR_REQUESTS = 14;
/** What a route call may ask: its time less a margin for the last writes, at the minute's cap (about 600 in 4 minutes). */
export const ROUTE_MS = 240_000;
export const ROUTE_REQUESTS = requestsFor(ROUTE_MS);
/** Histories a route call may read: as many as its time and requests allow. */
export const ROUTE_HISTORIES = 500;
export const PROBE_REQUESTS = 8;
const STEP_FLOOR_MS = 15_000;
const HISTORY_FLOOR_MS = 40_000;
const MAX_BODY_BYTES = 6 * 1024 * 1024;

type FetchLike = (url: string, init: { headers?: Record<string, string>; timeoutMs?: number }) => Promise<Response>;
export type MsDeps = {
  /** Default: one plain request (see `direct` below). Tests pass a stub. */
  fetch?: FetchLike;
  env?: Record<string, string | undefined>;
  now?: () => number;
  gapMs?: number;
  /** The site's listing master as [symbol, kind code, etf]. Default: symbol-master.server readDirectory. */
  master?: () => Promise<Array<{ symbol: string; kind: string; etf: boolean }>>;
  /** Foreign listings always asked for (default: sources4's list). */
  world?: readonly string[];
  /** Yahoo's year of daily closes, splits and dividends for one ticker; "refused" pauses the comparison for a day. */
  yahoo?: (symbol: string) => Promise<OtherSeries | "refused" | null>;
  /** Alpaca's IEX daily closes for a few tickers; null when there are no keys or it does not answer. */
  alpaca?: (symbols: readonly string[], from: string, to: string) => Promise<Map<string, Array<{ day: string; close: number }>> | null>;
  /** The realtime pass's second source: another live price (Yahoo, else Alpaca's IEX) for the same symbols at the same moment. Default: the site's live snapshot. */
  other?: (symbols: readonly string[]) => Promise<Map<string, { price: number; asOf: number | null; source: string }>>;
  /** Force the market open or shut (tests); default the NYSE calendar. */
  open?: boolean;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
/** The longest a request waits for its turn among all processes. */
const TURN_WAIT_MS = 5_000;
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
const envOf = (deps: MsDeps) => deps.env ?? (typeof process !== "undefined" ? process.env : {});
/**
 * The one place a request to Marketstack is made. NOT through politeFetch (fix of 2026-12-12): politeFetch holds a
 * host for an hour after any 403 and answers every later request itself, without the body. Marketstack's 403 means
 * "this one endpoint is not on your plan", which must stop that endpoint only, and the body is what says so. This
 * step is the host's only reader, runs one pass at a time (its claim), one request at a time with a gap, and keeps
 * its own pauses, so it paces itself. The global fetch is looked up on each call, so the request tally still sees it.
 */
const direct: FetchLike = (url, init) => fetch(url, { headers: init.headers, signal: AbortSignal.timeout(Math.max(1000, init.timeoutMs ?? 20_000)) });
const getter = (deps: MsDeps): FetchLike => deps.fetch ?? direct;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export async function readState(sql: Sql): Promise<State | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${STATE_KEY}`;
  return row ? mergeState(asJson<Partial<State>>(row.value)) : null;
}
async function saveState(sql: Sql, s: State, now: number): Promise<void> {
  s.updatedAt = new Date(now).toISOString();
  await sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify(s)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
async function keep(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

// ---------------------------------------------------------------- switches (all through /api/jobs)
async function change(sql: Sql, now: number, fn: (s: State) => void): Promise<State> {
  const s = (await readState(sql)) ?? newState();
  fn(s);
  await saveState(sql, s, now);
  return s;
}
/** The whole step on or off (/api/jobs?mode=marketstack-on|marketstack-off). Switching on clears a key refusal. */
export const setMarketstackMode = (sql: Sql, on: boolean, now: number = Date.now()) => change(sql, now, (s) => { s.on = on; if (on) s.keyRefused = false; });
/** One part on or off (/api/jobs?marketstack=step&name=...&on=1|0). */
export async function setMarketstackStep(sql: Sql, name: string, on: boolean, now: number = Date.now()): Promise<State | null> {
  if (!(STEPS as readonly string[]).includes(name)) return null;
  return change(sql, now, (s) => { s.steps[name as StepId] = on; if (on && name === "history") s.history.emptyRun = 0; });
}
/** Which plan's limit the cap is 80% of, never above HARD_STOP (/api/jobs?marketstack=plan&name=...). */
export async function setMarketstackPlan(sql: Sql, plan: string, now: number = Date.now()): Promise<State | null> {
  if (!(plan in PLANS)) return null;
  return change(sql, now, (s) => { s.plan = plan as PlanId; });
}
/** How a multi-symbol request is counted (/api/jobs?marketstack=cost&name=symbol|request). */
export async function setMarketstackCost(sql: Sql, cost: string, now: number = Date.now()): Promise<State | null> {
  if (cost !== "symbol" && cost !== "request") return null;
  return change(sql, now, (s) => { s.cost = cost as CostModel; s.costEvidence = []; s.costWhy = `set by hand to "${cost}" on ${dayOf(now)}`; });
}
/** Whether stored figures may be shown once they pass (/api/jobs?marketstack=display&name=on|research). */
export async function setMarketstackDisplay(sql: Sql, display: string, now: number = Date.now()): Promise<State | null> {
  if (display !== "on" && display !== "research") return null;
  return change(sql, now, (s) => { s.display = display as "on" | "research"; });
}
/** Forgets the endpoints written down as not on the plan and any pause (after a plan change, or a wrong mark). There is no host hold to lift: this step does not go through politeFetch. */
export const clearMarketstackRefusals = (sql: Sql, now: number = Date.now()) => change(sql, now, (s) => { s.restricted = {}; s.pausedUntil = null; s.pauseWhy = null; s.misc.bad = []; });

// ---------------------------------------------------------------- the count (api_quota, migration 0052)
export type Take = { ok: boolean; why: string | null };
const laneRow = (lane: LaneId) => `marketstack:${lane}`;

/**
 * Takes `units` from the month's, the day's and the lane's counts and one request from the minute's. Nothing is
 * taken when any cap would be passed. The month's row is the hard stop: one statement that only succeeds while the
 * total stays at or under the cap, and the cap can never be above HARD_STOP whatever is passed in.
 */
export async function takeUnits(sql: Sql, a: { caps: Caps; plan: PlanId; lane: LaneId; laneMonth: number; units: number; now: number; /** Today's share for this lane (laneDayFor); default a twentieth of its month. */ laneDay?: number }): Promise<Take> {
  const units = Math.max(1, Math.ceil(Number(a.units) || 1));
  const monthCap = Math.max(0, Math.min(HARD_STOP, Math.floor(a.caps.perMonth)));
  const dayCap = Math.min(monthCap, Math.floor(a.caps.perDay));
  const laneMonth = Math.min(monthCap, Math.max(0, Math.floor(a.laneMonth)));
  // The probe is eight requests asked at once: its month's share is also its day's.
  const laneDay = a.laneDay != null ? Math.max(1, Math.min(laneMonth, Math.floor(a.laneDay))) : a.lane === "probe" ? laneMonth : laneDayCap(laneMonth);
  const p = periods(a.now);
  const lane = laneRow(a.lane);
  const no = (why: string): Take => ({ ok: false, why });
  try {
    const [rep] = await sql<{ provider_used: number | null; provider_limit: number | null; provider_remaining: number | null; reported_at: string }>`select provider_used, provider_limit, provider_remaining, reported_at::text as reported_at from api_quota_provider where id = 'marketstack'`;
    if (rep && providerStops({ id: "marketstack", name: "Marketstack", providerLimit: PLANS[a.plan].perMonth, stopShare: STOP_SHARE }, { used: rep.provider_used, limit: rep.provider_limit, remaining: rep.provider_remaining, reportedAt: Date.parse(rep.reported_at) }, a.now)) return no(`Marketstack's own count says ${Math.round(STOP_SHARE * 100)}% of the plan is used this month`);
    const rows = await sql<{ id: string; win: string; used: number }>`select id, win, used from api_quota where (id = 'marketstack' and ((win = 'minute' and period = ${p.minute}) or (win = 'day' and period = ${p.day}) or (win = 'month' and period = ${p.month}))) or (id = ${lane} and ((win = 'day' and period = ${p.day}) or (win = 'month' and period = ${p.month})))`;
    const of = (id: string, win: string) => Number(rows.find((r) => r.id === id && r.win === win)?.used ?? 0);
    if (of("marketstack", "month") + units > monthCap) return no(`this month's stop of ${monthCap.toLocaleString("en-US")} is reached (${of("marketstack", "month").toLocaleString("en-US")} used)`);
    if (of("marketstack", "day") + units > dayCap) return no(`today's cap of ${dayCap.toLocaleString("en-US")} is reached`);
    if (of("marketstack", "minute") + 1 > a.caps.perMinute) return no(`this minute's cap of ${a.caps.perMinute} requests is reached`);
    if (of(lane, "month") + units > laneMonth) return no(`the ${a.lane} share of the month (${laneMonth.toLocaleString("en-US")}) is spent`);
    if (of(lane, "day") + units > laneDay) return no(`the ${a.lane} share of today (${laneDay.toLocaleString("en-US")}) is spent`);
    const got = await sql<{ used: number }>`
      insert into api_quota (id, win, period, used, cap) values ('marketstack', 'month', ${p.month}, ${units}, ${monthCap})
      on conflict (id, win, period) do update set used = api_quota.used + ${units}, cap = ${monthCap}, updated_at = now()
        where api_quota.used + ${units} <= ${monthCap}
      returning used`;
    if (!got.length || Number(got[0].used) > monthCap) return no(`this month's stop of ${monthCap.toLocaleString("en-US")} is reached`);
    await sql`delete from api_quota where id = 'marketstack' and win = 'minute' and period < ${new Date(a.now - 3600_000).toISOString().slice(0, 16)}`;
    await sql`insert into api_quota (id, win, period, used, cap) values ('marketstack', 'day', ${p.day}, ${units}, ${dayCap}) on conflict (id, win, period) do update set used = api_quota.used + ${units}, cap = excluded.cap, updated_at = now()`;
    await sql`insert into api_quota (id, win, period, used, cap) values ('marketstack', 'minute', ${p.minute}, 1, ${a.caps.perMinute}) on conflict (id, win, period) do update set used = api_quota.used + 1, cap = excluded.cap, updated_at = now()`;
    await sql`insert into api_quota (id, win, period, used, cap) values (${lane}, 'month', ${p.month}, ${units}, ${laneMonth}) on conflict (id, win, period) do update set used = api_quota.used + ${units}, cap = excluded.cap, updated_at = now()`;
    await sql`insert into api_quota (id, win, period, used, cap) values (${lane}, 'day', ${p.day}, ${units}, ${laneDay}) on conflict (id, win, period) do update set used = api_quota.used + ${units}, cap = excluded.cap, updated_at = now()`;
    return { ok: true, why: null };
  } catch {
    return no("the quota table did not answer, so nothing was asked");
  }
}

/**
 * Today's cap (dayCapFor): what is left of the month's stop when today began, spread over the days left, and no more
 * than Marketstack's own remaining count (less the 3% margin) when it reported this month. On a database that does not
 * answer, the floor (and takeUnits then refuses anyway).
 */
export async function todayCap(sql: Sql, plan: PlanId, now: number): Promise<number> {
  const cap = capsFor(plan).perMonth;
  const p = periods(now);
  try {
    const rows = await sql<{ win: string; used: number }>`select win, used from api_quota where id = 'marketstack' and ((win = 'day' and period = ${p.day}) or (win = 'month' and period = ${p.month}))`;
    const of = (w: string) => Number(rows.find((r) => r.win === w)?.used ?? 0);
    const [rep] = await sql<{ provider_used: number | null; provider_limit: number | null; provider_remaining: number | null; reported_at: string }>`select provider_used, provider_limit, provider_remaining, reported_at::text as reported_at from api_quota_provider where id = 'marketstack'`.catch(() => []);
    let providerLeft: number | null = null;
    if (rep && periods(Date.parse(rep.reported_at)).month === p.month) {
      const limit = rep.provider_limit != null ? Number(rep.provider_limit) : PLANS[plan].perMonth;
      const used = rep.provider_used != null ? Number(rep.provider_used) : rep.provider_remaining != null ? limit - Number(rep.provider_remaining) : null;
      // What the provider says is left, plus what was spent today (the spread is of what was left when today began).
      if (used != null) providerLeft = Math.floor(limit * STOP_SHARE) - used + of("day");
    }
    return dayCapFor({ cap, usedBeforeToday: Math.max(0, of("month") - of("day")), now, providerLeft });
  } catch {
    return capsFor(plan).perDay;
  }
}

export type QuotaNow = { plan: string; cap: number; month: number; day: number; dayCap: number; lanes: Record<string, { month: number; cap: number }>; text: string };
export async function quotaNow(sql: Sql, s: State | null, budget: Budget, now: number = Date.now()): Promise<QuotaNow> {
  const p = periods(now);
  const caps = { ...capsFor(s?.plan), perDay: await todayCap(sql, s?.plan ?? "professional", now) };
  const rows = await sql<{ id: string; win: string; used: number }>`select id, win, used from api_quota where (id = 'marketstack' or id like 'marketstack:%') and ((win = 'day' and period = ${p.day}) or (win = 'month' and period = ${p.month}))`.catch(() => []);
  const of = (id: string, win: string) => Number(rows.find((r) => r.id === id && r.win === win)?.used ?? 0);
  const month = of("marketstack", "month");
  const usedMonth = Object.fromEntries(LANES.map((l) => [l, of(laneRow(l), "month")])) as Record<LaneId, number>;
  const history = budget.phase === "backfill" ? historyMonthFor({ cap: budget.cap, lanes: budget.lanes, usedMonth, usedMonthAll: month, daysLeft: daysLeftInMonth(now) }) : budget.lanes.history;
  const lanes = Object.fromEntries(LANES.map((l) => [l, { month: usedMonth[l], cap: l === "history" ? history : budget.lanes[l] }]));
  return { plan: PLANS[s?.plan ?? "professional"].name, cap: caps.perMonth, month, day: of("marketstack", "day"), dayCap: caps.perDay, lanes, text: `${month.toLocaleString("en-US")} of ${caps.perMonth.toLocaleString("en-US")} used this month (the plan allows ${PLANS[s?.plan ?? "professional"].perMonth.toLocaleString("en-US")}); ${of("marketstack", "day").toLocaleString("en-US")} of ${caps.perDay.toLocaleString("en-US")} today` };
}

// ---------------------------------------------------------------- one request
type Got =
  | { kind: "ok"; json: unknown; bytes: number; headers: Headers }
  | { kind: "restricted" }
  | { kind: "refused"; status: number }
  | { kind: "key" }
  | { kind: "missing"; status: number }
  | { kind: "failed"; why: string }
  | { kind: "quota"; why: string }
  | { kind: "limit" };
type Ctx = { sql: Sql; s: State; deps: MsDeps; budget: Budget; /** Today's cap (todayCap), read once a pass. */ dayCap: number; made: number; units: number; max: number; lastAt: number; rateHeaders: Record<string, string>; /** The last real answer's status and error code (null: none came). */ last?: { status: number | null; code: string | null } };
const stopText = (g: Got): string =>
  g.kind === "quota" ? `waits: ${g.why}` : g.kind === "limit" ? "this pass's request ceiling is reached" : g.kind === "refused" ? (g.status ? `stopped: Marketstack answered ${g.status}; no request for a day` : "paused") : g.kind === "key" ? "stopped: the key was not accepted (401)" : g.kind === "restricted" ? "not on this plan" : g.kind === "missing" ? `answered ${g.status}` : g.kind === "failed" ? g.why : "ok";

/** One request to Marketstack, counted first. Never throws. Nothing it returns or writes holds the request's address. */
async function ask(c: Ctx, endpoint: Endpoint, lane: LaneId, url: string, symbols = 1, timeoutMs = 20_000): Promise<Got> {
  const { s, deps, sql } = c;
  const now = (deps.now ?? Date.now)();
  if (s.restricted[endpoint]) return { kind: "restricted" };
  if (s.keyRefused) return { kind: "key" };
  if (s.pausedUntil && Date.parse(s.pausedUntil) > now) return { kind: "refused", status: 0 };
  if (c.made >= c.max) return { kind: "limit" };
  const key = findMarketstackKey(envOf(deps));
  if (!key) return { kind: "failed", why: "no key found" };
  const units = unitsFor(endpoint, symbols, s.cost);
  let laneMonth = c.budget.lanes[lane];
  let laneDay = laneDayFor(lane, laneMonth, c.budget.phase, c.dayCap);
  if (lane === "history" && c.budget.phase === "backfill") {
    // pipeline13: history waits for what the closes, the rotation, the later tabs' stores, the pages' reads and the
    // realtime pass have still to spend today (historyDayFor); none of their shares changes.
    const p = periods(now);
    const all = await sql<{ id: string; win: string; used: number }>`select id, win, used from api_quota where ((win = 'day' and period = ${p.day}) or (win = 'month' and period = ${p.month})) and (id = 'marketstack' or id like 'marketstack:%')`.catch(() => null);
    const rows = all?.filter((r) => r.win === "day");
    if (all && rows) {
      const month = (id: string) => Number(all.find((r) => r.win === "month" && r.id === id)?.used ?? 0);
      laneMonth = historyMonthFor({ cap: c.budget.cap, lanes: c.budget.lanes, usedMonth: Object.fromEntries(LANES.map((l) => [l, month(laneRow(l))])), usedMonthAll: month("marketstack"), daysLeft: daysLeftInMonth(now) });
      const usedToday = Object.fromEntries(LANES.map((l) => [l, Number(rows.find((r) => r.id === `marketstack:${l}`)?.used ?? 0)])) as Record<LaneId, number>;
      const h = historyDayFor({ laneMonth, dayCap: c.dayCap, lanes: c.budget.lanes, usedToday, usedTodayAll: Number(rows.find((r) => r.id === "marketstack")?.used ?? 0), sessionDay: isSession(dayOf(now)), hourUtc: new Date(now).getUTCHours() });
      if (usedToday.history + units > h.day) return { kind: "quota", why: `today's history share is spent (${h.kept.toLocaleString("en-US")} of today's cap kept for the closes, the rotation and the realtime pass)` };
      laneDay = Math.max(1, h.day);
    }
  }
  // weak48: the same gap over every server process: the collector's step and the pages each kept their own. A line longer
  // than TURN_WAIT_MS asks nothing and spends nothing.
  const turn = (deps.gapMs ?? REQUEST_GAP_MS) > 0 ? await (await import("./ingest/turn.server.ts")).takeTurn(sql, "marketstack", TURN_WAIT_MS) : 0;
  const turnAt = Date.now();
  if (turn == null) return { kind: "limit" };
  const take = await takeUnits(sql, { caps: { ...capsFor(s.plan), perDay: c.dayCap }, plan: s.plan, lane, laneMonth, laneDay, units, now });
  if (!take.ok) return { kind: "quota", why: take.why ?? "quota" };
  c.made++;
  c.units += units;
  const gap = deps.gapMs ?? REQUEST_GAP_MS;
  if (c.lastAt && gap > 0) await sleep(c.lastAt + gap - Date.now());
  if (turn) await sleep(turnAt + turn - Date.now());
  c.lastAt = Date.now();
  c.last = { status: null, code: null };
  let res: Response;
  try {
    res = await getter(deps)(withKey(url, key), { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, timeoutMs });
  } catch (e) {
    return { kind: "failed", why: e instanceof Error && /abort|timeout|timed out/i.test(e.name) ? "timed out" : "did not answer" };
  }
  let body: Buffer;
  try {
    body = Buffer.from(await res.arrayBuffer());
  } catch {
    return { kind: "failed", why: "the answer broke off" };
  }
  // The provider's own count, from every real answer (refusals included): kept, shown on health, and used to tell
  // which way it counts a request for several symbols.
  c.last = { status: res.status, code: res.status === 200 ? null : errorCodeOf(body.toString("utf8").slice(0, 4000)) };
  const use = usageFromHeaders(res.headers);
  Object.assign(c.rateHeaders, use.seen);
  if (use.remaining != null) {
    const before = s.usage;
    if (res.status === 200 && before && symbols >= 2 && (endpoint === "eod" || endpoint === "splits" || endpoint === "dividends")) {
      // The reading before this one is the last real answer's, kept in the state. Only an exact drop of 1 or of the
      // number of symbols says anything, so another program using the key in between gives no reading, not a wrong one.
      const drop = before.remaining - use.remaining;
      const says = costFromDrop(symbols, drop);
      s.costEvidence = [...s.costEvidence, { at: new Date(now).toISOString(), symbols, drop, says }].slice(-6);
      const settled = settleCost(s.costEvidence);
      if (settled && settled !== s.cost) {
        s.cost = settled;
        s.costWhy = `set to "${settled}" on ${dayOf(now)}: a request for ${symbols} symbols took ${drop} from the provider's own count`;
      } else if (settled && !s.costWhy) s.costWhy = `"${settled}" confirmed on ${dayOf(now)}: a request for ${symbols} symbols took ${drop} from the provider's own count`;
    }
    s.usage = { limit: use.limit ?? before?.limit ?? null, remaining: use.remaining, at: new Date(now).toISOString() };
    const limit = s.usage.limit;
    if (limit != null) await (await import("./ingest/quota.server.ts")).noteProviderQuota(sql, "marketstack", { used: Math.max(0, limit - use.remaining), limit, remaining: use.remaining }, now);
  }
  if (res.status === 401 || res.status === 403 || res.status === 418 || res.status === 429 || res.status === 451) {
    const r = refusalOf(res.status, body.toString("utf8").slice(0, 4000));
    if (r.kind === "key") {
      s.keyRefused = true;
      s.note = "Marketstack answered 401: the key was not accepted";
      return { kind: "key" };
    }
    if (r.kind === "plan") {
      // ONE endpoint is not on the plan: written down, never asked again; every other endpoint goes on as before.
      s.restricted[endpoint] = dayOf(now);
      return { kind: "restricted" };
    }
    // weak48: a pace limit is waited out for what it asks (its Retry-After is 60 s), not ten minutes of the whole step.
    const asks = r.kind === "pace" ? retryAfterMs(res.headers.get("retry-after"), now) : null;
    s.pausedUntil = new Date(now + (r.kind === "pace" ? Math.max(1000, asks ?? PACE_PAUSE_MS) : REFUSAL_PAUSE_MS)).toISOString();
    s.pauseWhy = r.kind === "month" ? "Marketstack says the month's quota is used up (429)" : r.kind === "pace" ? `Marketstack's pace limit was hit (429, asking for ${endpoint})` : `Marketstack answered ${res.status}${r.code ? ` (${r.code})` : ""}`;
    return { kind: "refused", status: res.status };
  }
  if (res.status === 404 || res.status === 406 || res.status === 422) return { kind: "missing", status: res.status };
  if (res.status !== 200) return { kind: "failed", why: `answered ${res.status}` };
  if (body.length > MAX_BODY_BYTES) return { kind: "failed", why: "the answer is larger than this step reads" };
  try {
    const json = JSON.parse(body.toString("utf8")) as unknown;
    if (json && typeof json === "object" && !Array.isArray(json) && "error" in json && !("data" in json)) {
      c.last = { status: 200, code: errorCodeOf(body.toString("utf8").slice(0, 4000)) ?? "error" };
      return { kind: "failed", why: "answered an error" };
    }
    return { kind: "ok", json, bytes: body.length, headers: res.headers };
  } catch {
    return { kind: "failed", why: "answered something that is not JSON" };
  }
}

// ---------------------------------------------------------------- the directory and the queue
async function masterRows(deps: MsDeps, sql: Sql): Promise<Array<{ symbol: string; kind: string; etf: boolean }>> {
  if (deps.master) return deps.master();
  const { readDirectory } = await import("./symbol-master.server.ts");
  const dir = await readDirectory(sql);
  return dir.rows.map((r) => ({ symbol: r[0], kind: r[3], etf: r[4] === 1 }));
}
async function worldSymbols(deps: MsDeps): Promise<readonly string[]> {
  return deps.world ?? (await import("./sources4/parse.ts")).MS_SYMBOLS;
}

/** The history counters, from the table itself (a reset or a rebuilt list changes them; a running tally would drift). */
/** Whether the whole-universe store holds listings beyond the site's own US list (US OTC and foreign). One index probe. */
async function universeWaiting(sql: Sql): Promise<boolean> {
  const [r] = await sql<{ any: boolean }>`select exists (select 1 from universe_names where venue <> 'listed') as any`.catch(() => [{ any: false }]);
  return Boolean(r?.any);
}

async function recount(sql: Sql, s: State): Promise<void> {
  const [r] = await sql<{ todo: number; stored: number; empty: number; failed: number; free: number; extra: number }>`
    select count(*) filter (where hist_status = 'todo')::int as todo, count(*) filter (where hist_status = 'stored')::int as stored,
           count(*) filter (where hist_status = 'empty')::int as empty, count(*) filter (where hist_status = 'failed')::int as failed,
           count(*) filter (where free_daily and rank > 0)::int as free, count(*) filter (where rank > 0 and not free_daily)::int as extra
    from marketstack_queue where rank < 1000000`;
  if (!r) return;
  s.queue.histTodo = Number(r.todo);
  // Listings the catch-up rotation asks for: those no free source prices daily (all of them until the universe step has run).
  s.queue.rotate = Number(r.free) > 0 ? Number(r.extra) : null;
  s.history = { ...s.history, stored: Number(r.stored), empty: Number(r.empty), failed: Number(r.failed) };
}

/** The work list from the site's listing master and the foreign listings: rebuilt each month, ranks only ever re-ordered. */
export async function buildQueue(sql: Sql, s: State, deps: MsDeps = {}): Promise<string> {
  const now = (deps.now ?? Date.now)();
  const master = await masterRows(deps, sql);
  const site = new Set((await sql<{ symbol: string }>`select distinct symbol from screen_days where day > (select max(day) from screen_days) - 10`.catch(() => [])).map((r) => toMs(r.symbol)));
  const kept = new Map((await sql<{ symbol: string; dollar_volume: number | null }>`select symbol, dollar_volume from marketstack_queue where scope = 'us'`).map((r) => [r.symbol, r.dollar_volume == null ? null : Number(r.dollar_volume)]));
  const seeds: QueueSeed[] = [];
  const seen = new Set<string>();
  let left = 0;
  for (const m of master) {
    const symbol = toMs(m.symbol);
    if (!cleanSymbol(symbol) || seen.has(symbol)) { left++; continue; }
    seen.add(symbol);
    seeds.push({ symbol, kind: m.kind, etf: m.etf, site: site.has(symbol), dollarVolume: kept.get(symbol) ?? null });
  }
  // `ms` is the spelling asked for (askForms: "BRK-B", "SHEL.L"); `symbol` stays the site's own name for the listing.
  const ranked = rankQueue(seeds).map((r, i) => ({ symbol: r.symbol, ms: askForms(r.symbol, "us")[0], scope: "us", kind: r.kind, etf: r.etf, site: r.site, rank: i + 1 }));
  const world = (await worldSymbols(deps)).map((w) => w.toUpperCase()).filter((w) => cleanSymbol(w)).map((w) => ({ symbol: w, ms: askForms(w, "world")[0], scope: "world", kind: "s", etf: false, site: true, rank: 0 }));
  // Every other listing of the site's whole universe (universe-wide.ts, marketstack3 stage b): US OTC names, then
  // foreign listings, after the site's own list, so the history of the site's own list is read first. A foreign one is
  // scope "world" with a rank above 0 (the 60 foreign listings asked every session keep rank 0).
  // A foreign one is asked in the directory's own spelling ("SU.XPAR"): Marketstack answered 422 no_valid_symbols_provided
  // to "SU.PA" and "MC.PA" and rows to "SU.XPAR" and "MC.XPAR" (history retries, 2026-12-12 and 12-13).
  const taken = new Set([...ranked.map((r) => r.symbol), ...world.map((w) => w.symbol)]);
  const extraRows = await sql<{ symbol: string; ms_symbol: string; venue: string }>`select symbol, ms_symbol, venue from universe_names where venue <> 'listed' order by case venue when 'otc' then 0 else 1 end, symbol`.catch(() => [] as Array<{ symbol: string; ms_symbol: string; venue: string }>);
  const extras: typeof ranked = [];
  for (const e of extraRows) {
    const symbol = toMs(e.symbol);
    if (!cleanSymbol(symbol) || taken.has(symbol)) continue;
    taken.add(symbol);
    extras.push({ symbol, ms: e.venue === "otc" ? askForms(symbol, "us")[0] : e.ms_symbol.toUpperCase(), scope: e.venue === "otc" ? "us" : "world", kind: "s", etf: false, site: false, rank: ranked.length + extras.length + 1 });
  }
  const all = [...world, ...ranked, ...extras];
  // In the statement below: a spelling that already brought a history is kept. A changed spelling takes back an
  // "empty" or "failed" verdict reached under the old one, and lets a listing with no price yet be asked for again.
  for (let i = 0; i < all.length; i += 2000) {
    await sql`
      insert into marketstack_queue (symbol, ms_symbol, scope, kind, etf, site, rank)
      select r.symbol, r.ms, r.scope, r.kind, r.etf, r.site, r.rank from jsonb_to_recordset(${JSON.stringify(all.slice(i, i + 2000))}::jsonb) as r(symbol text, ms text, scope text, kind text, etf boolean, site boolean, rank int)
      on conflict (symbol) do update set
        ms_symbol = case when marketstack_queue.hist_status = 'stored' then marketstack_queue.ms_symbol else excluded.ms_symbol end,
        hist_status = case when marketstack_queue.hist_status in ('empty', 'failed') and marketstack_queue.ms_symbol is distinct from excluded.ms_symbol then 'todo' else marketstack_queue.hist_status end,
        hist_tries = case when marketstack_queue.hist_status in ('empty', 'failed') and marketstack_queue.ms_symbol is distinct from excluded.ms_symbol then 0 else marketstack_queue.hist_tries end,
        eod_asked = case when marketstack_queue.hist_status <> 'stored' and marketstack_queue.eod_day is null and marketstack_queue.ms_symbol is distinct from excluded.ms_symbol then null else marketstack_queue.eod_asked end,
        scope = excluded.scope, kind = excluded.kind, etf = excluded.etf, site = excluded.site, rank = excluded.rank
      -- pipeline3: a row whose figures are unchanged is not rewritten (every build rewrote all ~79,000: +8 MB a day of
      -- dead rows). Every case above changes something only when ms_symbol or one of these differs.
      where (marketstack_queue.ms_symbol, marketstack_queue.scope, marketstack_queue.kind, marketstack_queue.etf, marketstack_queue.site, marketstack_queue.rank)
        is distinct from (excluded.ms_symbol, excluded.scope, excluded.kind, excluded.etf, excluded.site, excluded.rank)`;
  }
  // A listing that left the master keeps its stored rows; it only stops being asked about.
  await sql`update marketstack_queue set rank = 1000000 + rank where rank > 0 and rank < 1000000 and not (symbol = any(${[...ranked, ...extras].map((r) => r.symbol)}::text[]))`;
  // pipeline3: only the rows whose answer changes are written (this rewrote every US listing each build).
  if (ranked.length) await sql`update marketstack_tickers t set in_master = m.v from (select t2.symbol, t2.mic, exists (select 1 from marketstack_queue q where q.symbol = t2.symbol and q.scope = 'us' and q.rank < 1000000) as v from marketstack_tickers t2 where t2.us) m where t.symbol = m.symbol and t.mic = m.mic and t.in_master is distinct from m.v`;
  s.queue = { ...s.queue, builtAt: new Date(now).toISOString(), us: ranked.length, world: world.length, extra: extras.length, rankedAt: [...kept.values()].some((v) => v != null) ? new Date(now).toISOString() : s.queue.rankedAt, histTodo: s.queue.histTodo };
  await recount(sql, s);
  return `work list built: ${ranked.length} US listings (${ranked.filter((r) => r.site).length} the site already scans; ${left} left out as not a plain symbol) and ${world.length} foreign listings${extras.length ? `, then ${extras.length} more from the whole universe (US OTC markets and foreign exchanges)` : ""}`;
}

/** One page of exchanges into the table. When rows came but none could be read, the row's field NAMES are kept as the note. */
async function storeExchanges(sql: Sql, s: State, json: unknown): Promise<DirExchange[]> {
  const rows = [...new Map(parseExchanges(json).map((r) => [r.mic, r])).values()];
  if (rows.length) {
    await sql`
      insert into marketstack_exchanges (mic, name, acronym, country, country_code, city, website, status)
      select r.mic, r.name, r.acronym, r.country, r."countryCode", r.city, r.website, r.status from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(mic text, name text, acronym text, country text, "countryCode" text, city text, website text, status text)
      on conflict (mic) do update set name = excluded.name, acronym = excluded.acronym, country = excluded.country, country_code = excluded.country_code, city = excluded.city, website = excluded.website, status = excluded.status, seen_at = now()`;
    s.dir.exNote = null;
  } else {
    const data = (json as { data?: unknown } | null)?.data;
    const first = Array.isArray(data) ? data[0] : data;
    s.dir.exNote = Array.isArray(data) && !data.length ? "the exchange list answered with no rows" : `the exchange list's rows have no "mic"; their fields: ${first && typeof first === "object" ? Object.keys(first as object).slice(0, 14).join(", ") : typeof first}`;
  }
  return rows;
}
/** The exchange list on its own (at most 5 pages), for a month whose pass went past it with nothing stored. Tried once a month. */
async function exchangesAgain(c: Ctx, until: number, month: string): Promise<string | null> {
  const { s, sql, deps } = c;
  const now = deps.now ?? Date.now;
  let offset = 0;
  let read = 0;
  let stop: string | null = null;
  for (let page = 0; page < 5 && until - now() >= STEP_FLOOR_MS; page++) {
    const got = await ask(c, "exchanges", "directory", urls.exchanges(offset));
    if (got.kind === "quota" || got.kind === "limit" || got.kind === "refused" || got.kind === "key") { stop = stopText(got); break; }
    if (got.kind !== "ok") { s.dir.exNote = `the exchange list ${stopText(got)}${c.last?.code ? ` (${c.last.code})` : ""}`; s.dir.exRetry = month; break; }
    const rows = await storeExchanges(sql, s, got.json);
    read += rows.length;
    s.dir.exchanges += rows.length;
    const p = pagination(got.json);
    offset += p?.count ?? rows.length;
    if (!rows.length || !p || offset >= p.total) { s.dir.exRetry = month; break; }
  }
  await saveState(sql, s, now());
  if (stop) return `exchange list: ${stop}`;
  return `exchange list read again: ${read} exchanges${s.dir.exNote ? ` (${s.dir.exNote})` : ""}`;
}

async function stepDirectory(c: Ctx, until: number): Promise<string | null> {
  const { s, sql, deps } = c;
  const now = deps.now ?? Date.now;
  const month = dayOf(now()).slice(0, 7);
  // The first build's first run skipped the exchange list (it read a local refusal as "not on this plan") and went on
  // to the tickers, so the month shows 0 exchanges. Once a month, a list that is still empty is read again here.
  let again: string | null = null;
  if (s.dir.month === month && s.dir.stage !== "exchanges" && !s.dir.exchanges && s.dir.exRetry !== month && !s.restricted.exchanges) again = await exchangesAgain(c, until, month);
  if (s.dir.month === month && s.dir.stage === "done") return s.queue.builtAt ? again : [again, await buildQueue(sql, s, deps)].filter(Boolean).join("; ");
  if (s.dir.month !== month) s.dir = { month, stage: "exchanges", offset: 0, tickers: 0, us: 0, exchanges: 0, exRetry: null, exNote: null };
  let pages = 0;
  let stop: string | null = null;
  const notes0: string[] = [];
  const wasDone = s.dir.stage === "done";
  while (s.dir.stage !== "done" && until - now() >= STEP_FLOOR_MS) {
    const stage = s.dir.stage;
    const got = await ask(c, stage === "exchanges" ? "exchanges" : "tickerslist", "directory", stage === "exchanges" ? urls.exchanges(s.dir.offset) : urls.tickers(s.dir.offset));
    if (got.kind === "restricted" || got.kind === "missing") {
      // Not offered: the list is left as it is and the step goes on to the next part.
      if (stage === "exchanges") { s.dir.exNote = `the exchange list ${stopText(got)}${c.last?.code ? ` (${c.last.code})` : ""}`; s.dir.stage = "tickers"; s.dir.offset = 0; continue; }
      s.dir.stage = "done";
      break;
    }
    if (got.kind !== "ok") { stop = stopText(got); break; }
    pages++;
    const page = pagination(got.json);
    if (stage === "exchanges") {
      const rows = await storeExchanges(sql, s, got.json);
      s.dir.exchanges += rows.length;
      s.dir.offset += page?.count ?? rows.length;
      if (!rows.length || !page || s.dir.offset >= page.total || s.dir.offset >= 10 * MAX_ROWS) { s.dir.stage = "tickers"; s.dir.offset = 0; }
    } else {
      const rows = parseTickers(got.json);
      const unique = [...new Map(rows.map((r) => [`${r.symbol}|${r.mic}`, r])).values()];
      if (unique.length) {
        await sql`
          insert into marketstack_tickers (symbol, mic, name, country_code, has_eod, has_intraday, us)
          select r.symbol, r.mic, r.name, r."countryCode", r."hasEod", r."hasIntraday", r.us from jsonb_to_recordset(${JSON.stringify(unique)}::jsonb) as r(symbol text, mic text, name text, "countryCode" text, "hasEod" boolean, "hasIntraday" boolean, us boolean)
          on conflict (symbol, mic) do update set name = excluded.name, country_code = excluded.country_code, has_eod = excluded.has_eod, has_intraday = excluded.has_intraday, us = excluded.us, last_seen = current_date
          where (marketstack_tickers.name, marketstack_tickers.country_code, marketstack_tickers.has_eod, marketstack_tickers.has_intraday, marketstack_tickers.us) is distinct from (excluded.name, excluded.country_code, excluded.has_eod, excluded.has_intraday, excluded.us)
             or marketstack_tickers.last_seen is distinct from current_date`;
      // pipeline3: an unchanged listing seen again the same day is not rewritten (279,000 updates over 180,000 rows,
      // +59 MB a day measured 2026-12-20: dead row versions the table keeps the space of).
      }
      s.dir.tickers += unique.length;
      s.dir.us += unique.filter((r) => r.us).length;
      s.dir.offset += page?.count ?? rows.length;
      if (!rows.length || !page || s.dir.offset >= page.total || s.dir.offset >= 600 * MAX_ROWS) s.dir.stage = "done";
    }
    await saveState(sql, s, now());
  }
  if (again) notes0.push(again);
  const notes = [...notes0, `directory: ${pages} page${pages === 1 ? "" : "s"} read (${s.dir.exchanges} exchanges, ${s.dir.tickers} tickers so far)${stop ? `; ${stop}` : ""}`];
  if ((s.dir.stage === "done" && !wasDone) || !s.queue.builtAt) notes.push(await buildQueue(sql, s, deps));
  return notes.join("; ");
}

// ---------------------------------------------------------------- end-of-day rows after each session
async function storeEod(sql: Sql, sent: readonly Bar[]): Promise<void> {
  // pipeline3: marketstack_eod's declared shape (ingest/door.ts EOD_BAR): a bar with a zero or impossible price, a
  // high under its low or a close outside its own range is quarantined with the reason, never stored.
  const [{ EOD_BAR, sortAtDoor }, { quarantine }] = await Promise.all([import("./ingest/door.ts"), import("./ingest/door.server.ts")]);
  const door = sortAtDoor(EOD_BAR, sent, { now: Date.now() });
  if (door.bad.length) await quarantine(sql, EOD_BAR.dataset, "marketstack", door.bad);
  const bars = door.good;
  for (let i = 0; i < bars.length; i += 2000) {
    await sql`
      insert into marketstack_eod (symbol, day, open, high, low, close, volume, adj_close, split_factor, dividend, exchange, currency)
      select r.symbol, r.day::date, r.open, r.high, r.low, r.close, r.volume, r."adjClose", r."splitFactor", r.dividend, r.exchange, r.currency
      from jsonb_to_recordset(${JSON.stringify(bars.slice(i, i + 2000))}::jsonb) as r(symbol text, day text, open float8, high float8, low float8, close float8, volume float8, "adjClose" float8, "splitFactor" float8, dividend float8, exchange text, currency text)
      on conflict (symbol, day) do update set exchange = coalesce(excluded.exchange, marketstack_eod.exchange), currency = coalesce(excluded.currency, marketstack_eod.currency), open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close, volume = excluded.volume, adj_close = excluded.adj_close, split_factor = excluded.split_factor, dividend = excluded.dividend, read_at = now()`;
  }
}
const stepBack = (day: string, sessions: number): string => {
  let d = day;
  for (let i = 0; i < sessions; i++) d = previousSession(d);
  return d;
};

/**
 * Which listing an answer row belongs to. The answer may spell a symbol as it was asked ("BRK-B", "SHEL.L"), with a
 * dot for the hyphen, as the site's own name, or (foreign listings) as the bare symbol with the exchange beside it.
 * The bare-symbol reading is used only in a request of foreign listings alone, and only when one listing has it.
 */
function matcher(batch: ReadonlyArray<{ symbol: string; ms_symbol: string }>, foreign: boolean): (symbol: string, exchange: string | null) => string | undefined {
  const exact = new Map<string, string>();
  const bare = new Map<string, string | null>();
  for (const b of batch) {
    for (const k of [b.ms_symbol.toUpperCase(), toMs(b.ms_symbol), b.symbol.toUpperCase()]) if (!exact.has(k)) exact.set(k, b.symbol);
    if (foreign) {
      const base = b.ms_symbol.toUpperCase().split(".")[0];
      bare.set(base, bare.has(base) ? null : b.symbol);
    }
  }
  return (symbol, exchange) => {
    const s = symbol.toUpperCase();
    return exact.get(s) ?? exact.get(toMs(s)) ?? (exchange ? exact.get(`${s}.${exchange.toUpperCase()}`) : undefined) ?? (foreign ? (bare.get(s) ?? undefined) : undefined);
  };
}

/**
 * pipeline13: the listings a second source is wanted for, that the daily group and the rotation do not reach. Remeasure,
 * reconcile and the big-move check compare a large one-session move with Marketstack's bar of the same sessions, but a
 * listing a free source prices daily is skipped by the rotation (free_daily), so outside the 469 most-traded names
 * Marketstack's newest bar stopped at 2026-12-11 for ABSI, NBTX and HEPS (pipeline12) and their rows stayed held. Each
 * session, the US listings with a move past the step guard (screen_days ret1 at or past +45% or -31%) in the last
 * MOVE_SESSIONS sessions, or whose every-stock row is more than 3x from its previous close, are asked in the daily
 * lane's share (counted as "daily"), at most MOVE_NAMES a session, back to the session before the move.
 */
export const MOVE_SESSIONS = 15;
export const MOVE_NAMES = 150;
export async function movesDue(sql: Sql, target: string, limit: number): Promise<Array<{ symbol: string; ms_symbol: string; eod_day: string | null; scope?: string; from?: string }>> {
  const since = stepBack(target, MOVE_SESSIONS);
  return sql<{ symbol: string; ms_symbol: string; eod_day: string | null; scope?: string; from?: string }>`
    with moved as (
      select replace(symbol, '-', '.') as symbol, min(day) as day from screen_days where day > ${since}::date and (ret1 >= 0.45 or ret1 <= -0.3103) group by 1
      union all
      select replace(symbol, '-', '.'), price_day from universe_names where price_day > ${since}::date and price > 0 and prev_close > 0 and (price / prev_close > 3 or prev_close / price > 3)
    ), m as (select symbol, min(day) as day from moved group by symbol)
    select q.symbol, q.ms_symbol, q.scope, q.eod_day::text as eod_day, m.day::text as "from" from marketstack_queue q join m on m.symbol = q.symbol
    where q.scope = 'us' and q.rank < 1000000 and (q.eod_asked is null or q.eod_asked < ${target}::date) and (q.eod_day is null or q.eod_day < ${target}::date)
    order by m.day, q.rank limit ${limit}`.catch(() => []);
}

async function eodLane(c: Ctx, until: number, kind: "daily" | "catchup" | "moves", target: string): Promise<{ asked: number; rows: number; stop: string | null }> {
  const { s, sql, deps, budget } = c;
  const now = deps.now ?? Date.now;
  const lane: "daily" | "catchup" = kind === "catchup" ? "catchup" : "daily";
  const every = lane === "daily" ? 1 : Math.max(1, budget.catchupEverySessions ?? 1);
  const cutoff = lane === "daily" ? stepBack(target, 1) : stepBack(target, every);
  let movesLeft = MOVE_NAMES;
  let asked = 0;
  let stored = 0;
  let stop: string | null = null;
  while (until - now() >= STEP_FLOOR_MS) {
    if (kind === "moves" && movesLeft <= 0) break;
    type Due = { symbol: string; ms_symbol: string; eod_day: string | null; scope?: string; from?: string };
    const due: Due[] = kind === "moves"
      ? await movesDue(sql, target, Math.min(MAX_SYMBOLS, movesLeft))
      : lane === "daily"
      ? await sql<{ symbol: string; ms_symbol: string; eod_day: string | null; scope?: string }>`select symbol, ms_symbol, scope, eod_day::text as eod_day from marketstack_queue where ((scope = 'world' and rank = 0) or (scope = 'us' and rank <= ${budget.dailyNames})) and (eod_asked is null or eod_asked <= ${cutoff}::date) order by rank, symbol limit ${MAX_SYMBOLS}`
      : await sql<{ symbol: string; ms_symbol: string; eod_day: string | null; scope?: string }>`select symbol, ms_symbol, scope, eod_day::text as eod_day from marketstack_queue where ((scope = 'us' and rank > ${budget.dailyNames}) or (scope = 'world' and rank > 0)) and rank < 1000000 and not free_daily and (eod_asked is null or eod_asked <= ${cutoff}::date) order by eod_asked nulls first, rank limit ${MAX_SYMBOLS}`;
    if (!due.length) break;
    // The window: back to the oldest stored day among them, never more than 7 sessions (daily) or the lane's turn.
    const oldest = due.map((d) => d.eod_day?.slice(0, 10)).filter((d): d is string => !!d).sort()[0];
    // A moved listing is asked back to the session before its move (and never more than MOVE_SESSIONS + 1).
    const moveFrom = kind === "moves" ? due.map((d) => d.from?.slice(0, 10)).filter((d): d is string => !!d).sort()[0] : undefined;
    const sessions = kind === "moves"
      ? Math.max(2, Math.min(MOVE_SESSIONS + 1, moveFrom ? sessionsBetween(moveFrom, target) + 2 : 5))
      : Math.max(1, Math.min(lane === "daily" ? 7 : Math.max(every, 5), oldest ? sessionsBetween(oldest, target) : lane === "daily" ? 5 : every));
    // Foreign listings go in a request of their own: an answer row that names only "SAP" must never be read as the US listing.
    const foreign = due[0].scope === "world";
    const batch = due.filter((d) => (d.scope === "world") === foreign).slice(0, Math.max(1, Math.min(MAX_SYMBOLS, Math.floor(MAX_ROWS / (sessions + 1)))));
    const from = stepBack(target, sessions - 1);
    const got = await ask(c, "eod", lane, urls.eod(batch.map((b) => b.ms_symbol), from, addDays(target, 1)), batch.length);
    if (got.kind !== "ok" && got.kind !== "missing") { stop = stopText(got); break; }
    asked += batch.length;
    const mineOf = matcher(batch, foreign);
    const sent = got.kind === "ok" ? parseEod(got.json).flatMap((b) => { const mine = mineOf(b.symbol, b.exchange); return mine ? [{ ...b, symbol: mine }] : []; }) : [];
    // sig24: a US listing's row priced in another currency is another market's; it is kept in quarantine, never stored as a price.
    const other = foreign ? [] : sent.filter((b) => b.currency != null && b.currency.toUpperCase() !== "USD");
    if (other.length) await (await import("./ingest/door.server.ts")).quarantine(sql, "marketstack_eod", "marketstack", other.map((row) => ({ row, reason: "another market's row (not in dollars)" })));
    const bars = other.length ? sent.filter((b) => !other.includes(b)) : sent;
    if (bars.length) {
      await storeEod(sql, bars);
      stored += bars.length;
      const newest = new Map<string, Bar>();
      for (const b of bars) if (!newest.has(b.symbol) || newest.get(b.symbol)!.day < b.day) newest.set(b.symbol, b);
      await sql`
        update marketstack_queue q set eod_day = greatest(coalesce(q.eod_day, r.day::date), r.day::date), dollar_volume = coalesce(r.dv, q.dollar_volume)
        from jsonb_to_recordset(${JSON.stringify([...newest.values()].map((b) => ({ symbol: b.symbol, day: b.day, dv: b.volume != null ? b.close * b.volume : null })))}::jsonb) as r(symbol text, day text, dv float8)
        where q.symbol = r.symbol`;
    }
    // Asked for this session whether or not a row came back: a name is never asked twice for one session.
    await sql`update marketstack_queue set eod_asked = ${target}::date where symbol = any(${batch.map((b) => b.symbol)}::text[])`;
    if (kind === "moves") movesLeft -= batch.length;
    await saveState(sql, s, now());
  }
  return { asked, rows: stored, stop };
}

async function stepEod(c: Ctx, until: number): Promise<string | null> {
  if (!c.s.queue.builtAt) return null;
  // Six hours after the close: the provider's end-of-day rows are in, and a row asked for is the finished session's.
  const target = lastClosedSession((c.deps.now ?? Date.now)(), 360);
  const a = await eodLane(c, until, "daily", target);
  // pipeline13: the listings with a large move that neither group reaches, before the rotation (see movesDue).
  const m = a.stop ? { asked: 0, rows: 0, stop: null } : await eodLane(c, until, "moves", target);
  const b = a.stop || m.stop || !c.budget.catchupNames ? { asked: 0, rows: 0, stop: null } : await eodLane(c, until, "catchup", target);
  if (!a.asked && !b.asked && !m.asked && !a.stop && !b.stop && !m.stop) return null;
  return `end of day ${target}: ${a.asked} most-traded and foreign names asked (${a.rows} rows)${m.asked ? `, ${m.asked} with a large move for the second source (${m.rows} rows)` : ""}${b.asked ? `, ${b.asked} others in turn (${b.rows} rows)` : ""}${a.stop || m.stop || b.stop ? `; ${a.stop ?? m.stop ?? b.stop}` : ""}`;
}

// ---------------------------------------------------------------- 15 years of history, one ticker at a time
async function storePack(sql: Sql, symbol: string, bars: readonly Bar[], bytes: number): Promise<void> {
  const pack = packBars(symbol, bars);
  const body = gzipSync(Buffer.from(JSON.stringify(pack), "utf8")).toString("base64");
  await sql`
    insert into marketstack_bars (symbol, first_day, last_day, n, body, bytes)
    values (${symbol}, ${pack.d[0]}::date, ${pack.d[pack.d.length - 1]}::date, ${pack.d.length}, decode(${body}, 'base64'), ${bytes})
    on conflict (symbol) do update set first_day = excluded.first_day, last_day = excluded.last_day, n = excluded.n, body = excluded.body, bytes = excluded.bytes, fetched_at = now()`;
}
async function storeEvents(sql: Sql, symbol: string, splits: readonly Split[], dividends: readonly Dividend[]): Promise<void> {
  const sp = [...new Map(splits.map((x) => [x.day, { ...x, symbol }])).values()];
  // pipeline6: two rows on one ex-day are one day's cash, summed (oneRowPerExDay), never the last one alone.
  const dv = oneRowPerExDay(dividends).map((x) => ({ ...x, symbol }));
  if (sp.length) await sql`insert into marketstack_splits (symbol, day, factor, ratio) select r.symbol, r.day::date, r.factor, r.ratio from jsonb_to_recordset(${JSON.stringify(sp)}::jsonb) as r(symbol text, day text, factor float8, ratio text) on conflict (symbol, day) do update set factor = excluded.factor, ratio = excluded.ratio, read_at = now()`;
  if (dv.length) await sql`insert into marketstack_dividends (symbol, ex_day, amount, pay_day, record_day, declared_day, frequency) select r.symbol, r."exDay"::date, r.amount, r."payDay"::date, r."recordDay"::date, r."declaredDay"::date, r.frequency from jsonb_to_recordset(${JSON.stringify(dv)}::jsonb) as r(symbol text, "exDay" text, amount float8, "payDay" text, "recordDay" text, "declaredDay" text, frequency text) on conflict (symbol, ex_day) do update set amount = excluded.amount, pay_day = excluded.pay_day, record_day = excluded.record_day, declared_day = excluded.declared_day, frequency = excluded.frequency, read_at = now()`;
}

/** One request of a history read, as kept for the health page: what was asked (no key), and what came back. */
export type HistoryTry = { how: "window" | "newest"; asked: string; shape: string; status: number | null; code: string | null; rows: number; total: number | null };
export type HistoryWhy = {
  at: string;
  /** How many tickers ended empty, by what the LAST request for them answered ("200, 0 rows", "422 validation_error"). */
  reasons: Record<string, number>;
  /** The latest tickers called empty, newest first, each with every request made for it. */
  empties: Array<{ symbol: string; at: string; tries: HistoryTry[] }>;
  /** The latest tickers that only answered on a second spelling or a plainer request. */
  rescued: Array<{ symbol: string; at: string; tries: HistoryTry[] }>;
};
export async function readHistoryWhy(sql: Sql): Promise<HistoryWhy | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${HISTORY_WHY_KEY}`.catch(() => [] as Array<{ value: unknown }>);
  return row ? asJson<HistoryWhy>(row.value) : null;
}
const reasonOf = (t: HistoryTry | undefined): string => (!t ? "nothing asked" : t.status == null ? "no answer" : `${t.status}${t.code ? ` ${t.code}` : ""}, ${t.rows} row${t.rows === 1 ? "" : "s"}`);

type HistoryRead = { bars: Bar[]; /** Rows left out as another market's (sig24). */ refused: number; bytes: number; asked: string | null; tries: HistoryTry[]; bad: Got | null };
/**
 * One ticker's history, in at most three kinds of request, each tried only when the one before had no rows on its
 * first page: (1) the window, oldest first; (2) the plainest request there is (no dates, newest first), paged
 * backwards until the window's start; (3) the same plain request in the other spelling. Every first page is written
 * down. An answer that is not about the ticker (quota, pause, key, the pass's ceiling, no answer at all) ends the
 * read as `bad`; so does a later page that fails, so half a history is never stored as a whole one.
 */
async function readHistory(c: Ctx, forms: readonly string[], from: string, today: string, us: boolean): Promise<HistoryRead> {
  const plans: Array<{ form: string; how: "window" | "newest" }> = [{ form: forms[0], how: "window" }, { form: forms[0], how: "newest" }, ...forms.slice(1, 2).map((form) => ({ form, how: "newest" as const }))];
  const tries: HistoryTry[] = [];
  for (const plan of plans) {
    const all: Bar[] = [];
    let bytes = 0;
    // A thousand rows a page; five pages hold 19 years, so the page count has a ceiling of its own.
    for (let page = 0; page < 5; page++) {
      const url = plan.how === "window" ? urls.eod([plan.form], from, addDays(today, 1), page * MAX_ROWS, "ASC") : urls.eod([plan.form], null, null, page * MAX_ROWS, "DESC");
      const got = await ask(c, "eod", "history", url, 1, 25_000);
      const rows = got.kind === "ok" ? parseEod(got.json) : [];
      const p = got.kind === "ok" ? pagination(got.json) : null;
      if (page === 0) tries.push({ how: plan.how, asked: plan.form, shape: shapeOf(url), status: c.last?.status ?? null, code: c.last?.code ?? null, rows: rows.length, total: p?.total ?? null });
      // Not on offer for this ticker in this form: a 404/406/422, or a 200 whose body is an error. The next form is tried.
      const noSuch = got.kind === "missing" || (got.kind === "failed" && c.last?.status === 200);
      if (noSuch && page === 0) break;
      if (got.kind !== "ok") return { bars: [], refused: 0, bytes: 0, asked: null, tries, bad: got };
      bytes += got.bytes;
      all.push(...rows.filter((b) => b.day >= from));
      if (!rows.length || !p || p.offset + p.count >= p.total) break;
      if (plan.how === "newest" && rows.some((b) => b.day < from)) break;
    }
    if (all.length) {
      // sig24: from 2026-02-25 some answers held another market's rows under a US ticker (RTX, FTAI), and the last row of a day won.
      const own = us ? ownRows(all) : { rows: [...new Map(all.map((b) => [b.day, b])).values()].sort((a, b) => (a.day < b.day ? -1 : 1)), refused: [] };
      if (own.rows.length) return { bars: own.rows, refused: own.refused.length, bytes, asked: plan.form, tries, bad: null };
    }
  }
  return { bars: [], refused: 0, bytes: 0, asked: null, tries, bad: null };
}

async function stepHistory(c: Ctx, until: number, maxTickers: number): Promise<string | null> {
  const { s, sql, deps } = c;
  const now = deps.now ?? Date.now;
  if (!s.queue.builtAt) return null;
  const today = dayOf(now());
  const from = addDays(today, -Math.round(365.25 * PLANS[s.plan].historyYears));
  let done = 0;
  let stored = 0;
  let empty = 0;
  let stop: string | null = null;
  const empties: HistoryWhy["empties"] = [];
  const rescued: HistoryWhy["rescued"] = [];
  const stops = (g: Got) => g.kind === "quota" || g.kind === "limit" || g.kind === "refused" || g.kind === "key" || g.kind === "restricted";
  while (done < maxTickers && until - now() >= HISTORY_FLOOR_MS) {
    const [row] = await sql<{ symbol: string; ms_symbol: string; scope: string; hist_tries: number }>`select symbol, ms_symbol, scope, hist_tries from marketstack_queue where hist_status = 'todo' and rank < 1000000 order by rank, symbol limit 1`;
    if (!row) break;
    // The stored spelling first, then the others this kind of listing can have.
    const forms = [...new Set([row.ms_symbol.toUpperCase(), ...askForms(row.symbol, row.scope)])];
    const read = await readHistory(c, forms, from, today, row.scope === "us");
    const at = new Date(now()).toISOString();
    if (read.bad && stops(read.bad)) { stop = stopText(read.bad); break; }
    if (read.bad) {
      const tries = Number(row.hist_tries) + 1;
      const failed = tries >= HISTORY_TRIES;
      await sql`update marketstack_queue set hist_tries = ${tries}, hist_status = ${failed ? "failed" : "todo"}, hist_at = now() where symbol = ${row.symbol}`;
      if (failed) s.history.failed++;
      stop = `partial: ${row.symbol} ${stopText(read.bad)}`;
      break;
    }
    done++;
    if (!read.bars.length || !read.asked) {
      await sql`update marketstack_queue set hist_status = 'empty', hist_at = now() where symbol = ${row.symbol}`;
      empty++;
      empties.push({ symbol: row.symbol, at, tries: read.tries });
      s.history.empty++;
      s.history.emptyRun++;
      if (s.history.emptyRun >= EMPTY_RUN_STOP) {
        s.steps.history = false;
        s.note = `${EMPTY_RUN_STOP} tickers in a row had no history`;
        stop = `the history part switched itself off: ${s.note}; the reasons are under history on /api/jobs?marketstack=status; then marketstack=history-again`;
        break;
      }
      await saveState(sql, s, now());
      continue;
    }
    const bars = read.bars.map((b) => ({ ...b, symbol: row.symbol }));
    await storePack(sql, row.symbol, bars, read.bytes);
    // sig24: the answer is held against the exchange calendar as it is stored; the health page names a session many lack.
    if (row.scope === "us") await (await import("./sig24/history-fills.server.ts")).noteGaps(sql, row.symbol, bars.map((b) => b.day), read.refused);
    // The two event lists, one request each; a list that is not offered or does not answer leaves the daily rows' own factors.
    const sp = await ask(c, "splits", "history", urls.splits(read.asked, from));
    const dv = sp.kind === "ok" || sp.kind === "missing" || sp.kind === "restricted" ? await ask(c, "dividends", "history", urls.dividends(read.asked, from)) : sp;
    await storeEvents(sql, row.symbol, sp.kind === "ok" ? parseSplits(sp.json) : [], dv.kind === "ok" ? parseDividends(dv.json) : []);
    const last = bars[bars.length - 1];
    // The spelling that answered is the one the daily requests use from now on.
    await sql`update marketstack_queue set hist_status = 'stored', ms_symbol = ${read.asked}, hist_first = ${bars[0].day}::date, hist_at = now(), eod_day = greatest(coalesce(eod_day, ${last.day}::date), ${last.day}::date), dollar_volume = coalesce(${last.volume != null ? last.close * last.volume : null}::float8, dollar_volume) where symbol = ${row.symbol}`;
    stored++;
    s.history.stored++;
    s.history.emptyRun = 0;
    if (read.tries.length > 1) {
      s.history.retried++;
      rescued.push({ symbol: row.symbol, at, tries: read.tries });
    }
    await saveState(sql, s, now());
    const halted = [sp, dv].find((g) => g.kind === "quota" || g.kind === "limit" || g.kind === "refused" || g.kind === "key");
    if (halted) { stop = stopText(halted); break; }
  }
  if (!done && !stop) return null;
  if (empties.length || rescued.length) {
    const was = (await readHistoryWhy(sql)) ?? { at: "", reasons: {}, empties: [], rescued: [] };
    const reasons = { ...(was.reasons ?? {}) };
    for (const e of empties) { const k = reasonOf(e.tries[e.tries.length - 1]); reasons[k] = (reasons[k] ?? 0) + 1; }
    await keep(sql, HISTORY_WHY_KEY, { at: new Date(now()).toISOString(), reasons, empties: [...empties.reverse(), ...(was.empties ?? [])].slice(0, 40), rescued: [...rescued.reverse(), ...(was.rescued ?? [])].slice(0, 20) } satisfies HistoryWhy);
  }
  if (done) await recount(sql, s);
  const first = empties[0];
  return `history: ${done} ticker${done === 1 ? "" : "s"} read this pass (${stored} stored, ${empty} empty); in all ${s.history.stored} stored, ${s.history.empty} empty, ${s.history.failed} failed${first ? `; e.g. ${first.symbol} empty: ${first.tries.map((t) => `${t.asked} ${reasonOf(t)}`).join(", then ")}` : ""}${stop ? `; ${stop}` : ""}`;
}

/** Puts every ticker called empty or failed back in the history queue, in today's spelling (/api/jobs?marketstack=history-again). */
export async function resetMarketstackHistory(sql: Sql, now: number = Date.now()): Promise<{ reset: number; state: State | null }> {
  const s = await readState(sql);
  if (!s) return { reset: 0, state: null };
  const rows = await sql<{ symbol: string; scope: string }>`select symbol, scope from marketstack_queue where hist_status in ('empty', 'failed')`;
  const fresh = rows.map((r) => ({ symbol: r.symbol, ms: askForms(r.symbol, r.scope)[0] }));
  for (let i = 0; i < fresh.length; i += 2000) {
    await sql`
      update marketstack_queue q set hist_status = 'todo', hist_tries = 0, ms_symbol = r.ms, eod_asked = case when q.eod_day is null then null else q.eod_asked end
      from jsonb_to_recordset(${JSON.stringify(fresh.slice(i, i + 2000))}::jsonb) as r(symbol text, ms text)
      where q.symbol = r.symbol and q.hist_status in ('empty', 'failed')`;
  }
  s.history.emptyRun = 0;
  if (!s.steps.history && /had no history/.test(s.note ?? "")) { s.steps.history = true; s.note = null; }
  await recount(sql, s);
  await sql`delete from kv where key = ${HISTORY_WHY_KEY}`.catch(() => undefined);
  await saveState(sql, s, now);
  return { reset: fresh.length, state: s };
}

// ---------------------------------------------------------------- stores for later tabs (indexes, bonds, commodities, fund holdings)
async function storeMisc(sql: Sql, kind: string, id: string, day: string, json: unknown): Promise<number> {
  const rows = miscRows(json);
  if (!rows.length) return 0;
  await sql`insert into marketstack_misc (kind, id, day, body) values (${kind}, ${id}, ${day}::date, ${JSON.stringify(rows)}::jsonb) on conflict (kind, id, day) do update set body = excluded.body, read_at = now()`;
  // marketstack2 round 2: an index level, bond yield or commodity price also joins the as-of series models read.
  const fig = kind === "index" || kind === "bond" || kind === "commodity" ? miscFigure(kind, rows[0], day) : null;
  if (fig) await sql`insert into marketstack_asof (series, id, as_of, value, extra) values (${kind}, ${id}, ${fig.asOf}::timestamptz, ${fig.value}, ${JSON.stringify(fig.extra)}::jsonb) on conflict (series, id, as_of) do nothing`.catch(() => undefined);
  return rows.length;
}

async function stepMisc(c: Ctx, until: number): Promise<string | null> {
  const { s, sql, deps } = c;
  const now = deps.now ?? Date.now;
  const today = dayOf(now());
  const month = today.slice(0, 7);
  const done: string[] = [];
  let stop: string | null = null;
  const bad = new Set(s.misc.bad);
  /** One item: asked once a period, written down when it is not offered so it is never asked again. */
  const item = async (mark: string, period: string, endpoint: Endpoint, url: string, kind: string, id: string): Promise<boolean> => {
    if (stop || s.misc.day[mark] === period || bad.has(mark) || s.restricted[endpoint] || until - now() < STEP_FLOOR_MS) return false;
    const got = await ask(c, endpoint, "misc", url);
    if (got.kind === "missing") { bad.add(mark); s.misc.bad = [...bad]; return false; }
    if (got.kind === "restricted") return false;
    if (got.kind !== "ok") { stop = stopText(got); return false; }
    s.misc.day[mark] = period;
    const n = await storeMisc(sql, kind, id, today, got.json);
    if (n) done.push(mark);
    await saveState(sql, s, now());
    return n > 0;
  };
  await item("index-list", month, "indexlist", urls.indexList(), "index-list", "all");
  // stocks6: the plan's other reference lists, once a month each (one request each; the fund list counts 20).
  await item("currencies", month, "currencies", urls.currencies(), "currencies", "all");
  await item("timezones", month, "timezones", urls.timezones(), "timezones", "all");
  await item("bond-list", month, "bondlist", urls.bondList(), "bond-list", "all");
  await item("etf-list", month, "etflist", urls.etfList(), "etf-list", "all");
  const [list] = await sql<{ body: unknown }>`select body from marketstack_misc where kind = 'index-list' and id = 'all' order by day desc limit 1`;
  const names = list ? benchmarkNames({ data: asJson<unknown>(list.body) }).filter((n) => INDEX_WANTED.test(n)).slice(0, MAX_INDEXES) : [];
  for (const n of names) await item(`index:${n}`, today, "indexinfo", urls.indexInfo(n), "index", n);
  for (const country of WORLD_BONDS) await item(`bond:${country}`, today, "bond", urls.bond(country), "bond", country);
  // Commodities: the provider allows one request a minute on these two endpoints, so one a pass at most.
  if (!stop && now() - s.misc.commodityAt >= 65_000) {
    const next = COMMODITIES.find((n) => s.misc.day[`commodity:${n}`] !== today && !bad.has(`commodity:${n}`));
    if (next) {
      s.misc.commodityAt = now();
      await item(`commodity:${next}`, today, "commodities", urls.commodity(next), "commodity", next);
    } else if (s.misc.histCursor < COMMODITIES.length * PLANS[s.plan].historyYears) {
      // History, a year a request (the provider's own advice), newest year first, once.
      const name = COMMODITIES[s.misc.histCursor % COMMODITIES.length];
      const back = Math.floor(s.misc.histCursor / COMMODITIES.length);
      const to = addDays(today, -365 * back);
      s.misc.commodityAt = now();
      s.misc.histCursor++;
      if (!bad.has(`commodity:${name}`)) await item(`commodity-history:${name}:${back}`, "once", "commoditieshistory", urls.commodityHistory(name, addDays(to, -364), to), "commodity-history", `${name}:${to.slice(0, 4)}`);
      await saveState(sql, s, now());
    }
  }
  // Dividends ahead (catalysts6): once a week, ONE request for at most 100 regular payers whose next ex-day the
  // Dividends tab expects within 45 days, asking for declared dividends dated from today to 60 days ahead. Counted per
  // symbol like every dividends request (at most about 430 units a month), from this lane's share, before asking.
  if (!stop && !s.restricted.dividends && !bad.has("dividends-ahead") && until - now() >= STEP_FLOOR_MS) {
    const { weekOf, dividendsAheadPick } = await import("./catalysts6/calendar6.ts");
    const week = weekOf(today);
    if (s.misc.day["dividends-ahead"] !== week) {
      const [v] = await sql<{ value: unknown }>`select value from kv where key = 'dividends-view'`.catch(() => []);
      const view = v ? asJson<{ rows?: Array<{ s: string; nextEst: string | null; freq: string; variable: boolean; cap?: number | null }> }>(v.value) : null;
      const pick = dividendsAheadPick(view?.rows ?? [], today);
      if (pick.length) {
        const got = await ask(c, "dividends", "misc", urls.dividendsAhead(pick, today, addDays(today, 60)), pick.length);
        if (got.kind === "missing") { bad.add("dividends-ahead"); s.misc.bad = [...bad]; }
        else if (got.kind === "ok") {
          s.misc.day["dividends-ahead"] = week;
          const rows = parseDividends(got.json);
          const by = new Map<string, typeof rows>();
          for (const r of rows) by.set(r.symbol, [...(by.get(r.symbol) ?? []), r]);
          for (const [sym, list] of by) await storeEvents(sql, sym, [], list);
          done.push(`dividends-ahead:${rows.length}`);
          await saveState(sql, s, now());
        } else if (got.kind !== "restricted") stop = stopText(got);
      }
    }
  }
  // Fund holdings: 20 units a fund, so the most traded funds only, each once a month.
  if (!stop && !s.restricted.etfholdings && until - now() >= STEP_FLOOR_MS) {
    const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from marketstack_queue where holdings_month = ${month}`;
    if (Number(n) < MAX_FUNDS_A_MONTH) {
      const [fund] = await sql<{ symbol: string; ms_symbol: string }>`select symbol, ms_symbol from marketstack_queue where etf and scope = 'us' and rank < 1000000 and (holdings_month is null or holdings_month < ${month}) order by rank limit 1`;
      if (fund) {
        const got = await ask(c, "etfholdings", "misc", urls.etfHoldings(fund.ms_symbol));
        if (got.kind === "ok" || got.kind === "missing") {
          await sql`update marketstack_queue set holdings_month = ${month} where symbol = ${fund.symbol}`;
          if (got.kind === "ok" && (await storeMisc(sql, "etf-holdings", fund.symbol, today, got.json))) done.push(`holdings:${fund.symbol}`);
        } else if (got.kind !== "restricted") stop = stopText(got);
      }
    }
  }
  if (!done.length && !stop) return null;
  return `later tabs' stores: ${done.length} read (${done.slice(0, 4).join(", ")}${done.length > 4 ? ", ..." : ""})${stop ? `; ${stop}` : ""}`;
}

// ---------------------------------------------------------------- stored bars (pack and daily rows, one series; the explorer reads it too)
export async function barsOf(sql: Sql, symbol: string): Promise<Bar[]> {
  const [pack] = await sql<{ body: unknown }>`select body from marketstack_bars where symbol = ${symbol}`;
  const byDay = new Map<string, Bar>();
  if (pack) for (const b of unpackBars(JSON.parse(gunzipSync(Buffer.from(pack.body as Uint8Array)).toString("utf8")) as Pack)) byDay.set(b.day, b);
  const rows = await sql<{ day: string; open: number | null; high: number | null; low: number | null; close: number; volume: number | null; adj_close: number | null; split_factor: number; dividend: number }>`select day::text as day, open, high, low, close, volume, adj_close, split_factor, dividend from marketstack_eod where symbol = ${symbol}`;
  for (const r of rows) byDay.set(String(r.day).slice(0, 10), { symbol, day: String(r.day).slice(0, 10), open: r.open, high: r.high, low: r.low, close: Number(r.close), volume: r.volume, adjClose: r.adj_close, splitFactor: Number(r.split_factor) || 1, dividend: Number(r.dividend) || 0, exchange: null, currency: null });
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

// ---------------------------------------------------------------- the accuracy comparison (gates display)
const YAHOO_UA = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
async function yahooYear(symbol: string): Promise<OtherSeries | "refused" | null> {
  const { parseYahooDaily } = await import("./price-quality.ts");
  const { yahooSymbol } = await import("./symbol-master.ts");
  let res: Response;
  try {
    res = await politeFetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(symbol))}?interval=1d&range=1y&events=div%2Csplit`, { headers: YAHOO_UA, timeoutMs: 10_000 });
  } catch {
    return null;
  }
  if ([403, 418, 429, 451].includes(res.status)) return "refused";
  if (res.status !== 200) return null;
  const parsed = parseYahooDaily(await res.json().catch(() => null));
  if (!parsed) return null;
  // Yahoo stamps a daily bar and an event with the session's opening second: the New York calendar day.
  const ny = (t: number) => new Date(t - 5 * 3600_000).toISOString().slice(0, 10);
  return { closes: parsed.bars.map((b) => ({ day: ny(b.t), close: b.c })), splits: parsed.events.splits.map((x) => ({ day: ny(x.t), factor: x.ratio })), dividends: parsed.events.dividends.map((x) => ({ day: ny(x.t), amount: x.amount })) };
}
async function alpacaDaily(symbols: readonly string[], from: string, to: string, env: Record<string, string | undefined>): Promise<Map<string, Array<{ day: string; close: number }>> | null> {
  const { alpacaKeys, ALPACA_HOST } = await import("./outside/alpaca.ts");
  const keys = alpacaKeys(env);
  const plain = symbols.filter((x) => /^[A-Z]{1,5}$/.test(x));
  if (!keys || !plain.length) return null;
  try {
    const res = await politeFetch(`https://${ALPACA_HOST}/v2/stocks/bars?symbols=${plain.join(",")}&timeframe=1Day&start=${from}&end=${to}&limit=10000&adjustment=split&feed=iex`, { headers: { Accept: "application/json", "APCA-API-KEY-ID": keys.id, "APCA-API-SECRET-KEY": keys.secret }, timeoutMs: 12_000 });
    if (res.status !== 200) return null;
    const bars = ((await res.json()) as { bars?: Record<string, Array<{ t?: string; c?: number }>> }).bars ?? {};
    return new Map(Object.entries(bars).map(([k, v]) => [k, (v ?? []).flatMap((b) => (typeof b.t === "string" && typeof b.c === "number" && b.c > 0 ? [{ day: b.t.slice(0, 10), close: b.c }] : []))]));
  } catch {
    return null;
  }
}

export async function readAccuracy(sql: Sql): Promise<Accuracy | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${ACCURACY_KEY}`.catch(() => []);
  return row ? asJson<Accuracy>(row.value) : null;
}

/** Ten sample tickers a pass against Yahoo (and Alpaca); the verdict is written once the whole sample is in. No Marketstack request. */
async function stepAccuracy(c: Ctx, until: number): Promise<string | null> {
  const { s, sql, deps } = c;
  const now = deps.now ?? Date.now;
  if (s.acc.pausedUntil && Date.parse(s.acc.pausedUntil) > now()) return null;
  if (s.acc.at) {
    // Done, unless the verdict was judged on fewer than the whole sample (stocks6: the live verdict had 140 of 200).
    const kept = await readAccuracy(sql);
    if (!kept || kept.tickers >= SAMPLE_TICKERS) return null;
  }
  const stored = await sql<{ symbol: string }>`select symbol from marketstack_queue where scope = 'us' and hist_status = 'stored'`;
  if (stored.length < SAMPLE_TICKERS) return null;
  // The sample is the tickers already compared first, then the rest in the fixed hash order (stocks6). It used to be
  // the first 200 in hash order, recomputed each pass while history kept being stored, so new tickers took places in
  // it after earlier members had been compared, and the verdict found checks for only 140 of its 200.
  const have = new Set((await sql<{ id: string }>`select distinct id from marketstack_misc where kind = 'accuracy'`).map((r) => r.id));
  const ordered = stored.map((r) => r.symbol).sort((a, b) => sampleKey(a) - sampleKey(b) || (a < b ? -1 : 1));
  const sample = [...ordered.filter((x) => have.has(x)), ...ordered.filter((x) => !have.has(x))].slice(0, SAMPLE_TICKERS);
  const missing = sample.filter((x) => !have.has(x));
  const to = lastClosedSession(now(), 360);
  const window = { from: stepBack(to, SAMPLE_DAYS - 1), to };
  // A fresh run (accuracy-again: pos 0) walks the whole sample again; otherwise only the members with no check yet.
  const todo = s.acc.pos < sample.length ? sample.slice(s.acc.pos, s.acc.pos + 10) : missing.slice(0, 10);
  let did = 0;
  if (todo.length && until - now() >= STEP_FLOOR_MS) {
    const alpaca = await (deps.alpaca ? deps.alpaca(todo, window.from, window.to) : alpacaDaily(todo, window.from, window.to, envOf(deps)));
    for (const symbol of todo) {
      if (until - now() < 8_000) break;
      const y = await (deps.yahoo ? deps.yahoo(symbol) : yahooYear(symbol));
      if (y === "refused") {
        s.acc.pausedUntil = new Date(now() + REFUSAL_PAUSE_MS).toISOString();
        await saveState(sql, s, now());
        return `accuracy comparison paused for a day: Yahoo refused (${s.acc.pos} of ${SAMPLE_TICKERS} compared)`;
      }
      // A ticker Yahoo has nothing for is written down as compared on nothing: it adds no rows either way.
      const check = compareTicker(symbol, await barsOf(sql, symbol), y ?? { closes: [], splits: [], dividends: [] }, alpaca?.get(symbol) ?? null, window);
      await sql`insert into marketstack_misc (kind, id, day, body) values ('accuracy', ${symbol}, ${to}::date, ${JSON.stringify(check)}::jsonb) on conflict (kind, id, day) do update set body = excluded.body, read_at = now()`;
      if (s.acc.pos < sample.length) s.acc.pos++;
      have.add(symbol);
      did++;
      await saveState(sql, s, now());
    }
  }
  if (s.acc.pos < sample.length || sample.some((x) => !have.has(x))) return did ? `accuracy comparison: ${Math.min(s.acc.pos, sample.filter((x) => have.has(x)).length)} of ${SAMPLE_TICKERS} tickers compared` : null;
  const rows = await sql<{ body: unknown }>`select distinct on (id) body from marketstack_misc where kind = 'accuracy' and id = any(${sample}::text[]) order by id, day desc`;
  const verdict = judge(rows.map((r) => asJson<TickerCheck>(r.body)), window, new Date(now()).toISOString());
  await keep(sql, ACCURACY_KEY, verdict);
  s.acc.at = verdict.at;
  await saveState(sql, s, now());
  return `accuracy comparison done: ${FIELDS.map((f) => `${f} ${verdict.fields[f].pass ? "passed" : "not passed"}`).join(", ")}`;
}
/** Runs the comparison again from the start (/api/jobs?marketstack=accuracy-again). The old verdict stands until the new one is written. */
export const restartAccuracy = (sql: Sql, now: number = Date.now()) => change(sql, now, (s) => { s.acc = { pos: 0, pausedUntil: null, at: null }; });

// ---------------------------------------------------------------- consumer: closes_daily rows the Yahoo read does not hold
export const FILL_SOURCE = "marketstack-eod";
/**
 * Adds, for a few stored tickers a pass, the sessions closes_daily lacks in its readers' window, on today's share
 * basis. It never changes a row another reader wrote (on conflict do nothing), so Yahoo stays the basis wherever
 * Yahoo has the day, and grading (screen_days alone) is not touched. Only once closes have passed the comparison.
 */
async function stepFill(c: Ctx, until: number): Promise<string | null> {
  const { s, sql, deps } = c;
  const now = deps.now ?? Date.now;
  // Only closes that PASSED the comparison feed closes_daily (graders read it); an unchecked close is shown, never stored there.
  const ok = gate("close", s.display, await readAccuracy(sql));
  if (!ok.shown || !ok.checked) return null;
  const from = addDays(dayOf(now()), -430);
  let added = 0;
  let tickers = 0;
  while (tickers < 40 && until - now() >= STEP_FLOOR_MS) {
    const [row] = await sql<{ symbol: string; rank: number }>`select symbol, rank from marketstack_queue where scope = 'us' and rank > ${s.fill.cursor} and rank < 1000000 and (hist_status = 'stored' or eod_day is not null) order by rank limit 1`;
    if (!row) { s.fill.cursor = 0; break; }
    s.fill.cursor = Number(row.rank);
    tickers++;
    const stored = await barsOf(sql, row.symbol);
    // pipeline5: tabs20's price screen on the listing's whole stored history before the write (fill-screen.ts): a
    // split applied twice is written multiplied back; placeholder closes, share-basis steps and steps onto no volume
    // are not written and are kept in ingest_quarantine as "guard price-screen: <kind>".
    const { screenFill } = await import("./fill-screen.ts");
    const screened = screenFill(stored, cleanAdjusted(stored).filter((r) => r.day >= from)); // dataaudit11 M2
    if (screened.left.length) await (await import("./ingest/door.server.ts")).quarantine(sql, "closes_daily", FILL_SOURCE, screened.left.map((b) => ({ row: { symbol: row.symbol, ...b.row }, reason: b.reason })), now());
    const cleaned = screened.closes;
    // pipeline2: closes_daily's declared shape (ingest/door.ts) before the write; a bar that breaks it is quarantined.
    const { DAILY_CLOSE, sortAtDoor } = await import("./ingest/door.ts");
    const door = sortAtDoor(DAILY_CLOSE, cleaned, { now: now(), through: dayOf(now()) }, (r) => ({ symbol: row.symbol, day: r.day, close: r.close }));
    if (door.bad.length) await (await import("./ingest/door.server.ts")).quarantine(sql, DAILY_CLOSE.dataset, FILL_SOURCE, door.bad.map((b) => ({ row: { symbol: row.symbol, ...b.row }, reason: b.reason })), now());
    const closes = door.good;
    if (!closes.length) continue;
    const got = await sql.query<{ day: string }>(
      `insert into closes_daily (symbol, day, close, volume, adj_factor, source, read_at)
       select $1, t.d::date, t.c, null, 1, $4, now() from unnest($2::text[], $3::float8[]) as t(d, c)
       on conflict (symbol, day) do nothing returning day::text as day`,
      [row.symbol, closes.map((r) => r.day), closes.map((r) => r.close), FILL_SOURCE],
    );
    added += got.length;
  }
  s.fill.rows += added;
  s.fill.at = new Date(now()).toISOString();
  await saveState(sql, s, now());
  return tickers ? `closes_daily: ${added} missing sessions added for ${tickers} stocks (${MS_LABEL}; rows another reader wrote are never changed)` : null;
}

// ---------------------------------------------------------------- one pass
export type MsRun = { note: string; state: State | null; requests: number };

/** One pass of the step. `until` is when it must end; `maxRequests` is the pass's own ceiling on requests. */
export async function runMarketstack(sql: Sql, opts: { until: number; source: string; maxRequests?: number; maxHistory?: number; deps?: MsDeps }): Promise<MsRun> {
  const deps = opts.deps ?? {};
  const now = deps.now ?? Date.now;
  const s = await readState(sql);
  if (!s || !s.on) return { note: "marketstack off (switch on with /api/jobs?mode=marketstack-on)", state: s, requests: 0 };
  if (s.keyRefused) return { note: "marketstack stopped: the key was not accepted (401); switch on again once the key is right", state: s, requests: 0 };
  if (!findMarketstackKey(envOf(deps))) return { note: `marketstack not run: ${keyLine(envOf(deps)).text}`, state: s, requests: 0 };
  const holder = holderName(`marketstack ${opts.source}`, now());
  if (!(await claimRun(sql, { key: CLAIM_KEY, holder, staleMinutes: 7 }))) return { note: "marketstack waits: another pass holds it", state: s, requests: 0 };
  // The rotation's size follows the universe step's marks (free_daily) as they change; one count, no outside request.
  if (s.queue.builtAt) await recount(sql, s).catch(() => undefined);
  const c: Ctx = { sql, s, deps, budget: planBudget(s.plan, s.cost, s.queue), dayCap: await todayCap(sql, s.plan, now()), made: 0, units: 0, max: Math.max(0, opts.maxRequests ?? COLLECTOR_REQUESTS), lastAt: 0, rateHeaders: {} };
  const notes: string[] = [];
  try {
    const paused = s.pausedUntil && Date.parse(s.pausedUntil) > now();
    const part = async (id: StepId, run: () => Promise<string | null>) => {
      if (!s.steps[id] || opts.until - now() < STEP_FLOOR_MS) return;
      const note = await run();
      // The budget follows the work list as it is built.
      c.budget = planBudget(s.plan, s.cost, s.queue);
      if (note) notes.push(note);
    };
    // A work list that was built before and is marked for rebuilding (new spellings) is rebuilt here, whatever parts
    // are switched on: it asks nothing of Marketstack.
    if (!s.queue.builtAt && s.queue.us + s.queue.world > 0) {
      notes.push(await buildQueue(sql, s, deps));
      c.budget = planBudget(s.plan, s.cost, s.queue);
    } else if (s.queue.builtAt && !s.queue.extra && s.queue.builtAt.slice(0, 10) < dayOf(now()) && (await universeWaiting(sql))) {
      // stocks6: a work list built before the whole universe was stored (12-12; the universe arrived 12-14) holds none of
      // its US OTC and foreign listings, so the rotation could not reach them. Rebuilt once, a day after; no outside request.
      notes.push(await buildQueue(sql, s, deps));
      c.budget = planBudget(s.plan, s.cost, s.queue);
    }
    if (!paused) {
      // The realtime pass first (marketstack2 round 2): one request a half hour while the market is open, so the
      // stocks the owner looks at most carry a 1-minute bar not older than the last pass.
      await part("realtime", () => stepRealtime(c, opts.until));
      await part("directory", () => stepDirectory(c, opts.until));
      // The closes and the later tabs' stores first (each is bounded: a name once a session, an item once a day), then
      // history takes what today's cap has left (marketstack3: history gets the largest share until it is done).
      await part("eod", () => stepEod(c, opts.until));
      await part("misc", () => stepMisc(c, opts.until));
      await part("history", () => stepHistory(c, opts.until, opts.maxHistory ?? 2));
    } else notes.push(`paused until ${s.pausedUntil?.slice(0, 16)}Z (${s.pauseWhy ?? "refused"})`);
    await part("accuracy", () => stepAccuracy(c, opts.until));
    await part("fill", () => stepFill(c, opts.until));
    await saveState(sql, s, now());
    return { note: `marketstack: ${notes.length ? notes.join("; ") : "nothing due"} (${c.made} request${c.made === 1 ? "" : "s"}, counted as ${c.units})`, state: s, requests: c.made };
  } catch (e) {
    s.note = e instanceof Error ? e.message.replace(/access_key=[^&\s"']+/gi, "access_key=…").slice(0, 200) : "unknown";
    await saveState(sql, s, now()).catch(() => undefined);
    return { note: `marketstack failed: ${s.note}`, state: s, requests: c.made };
  } finally {
    await finishRun(sql, holder, CLAIM_KEY).catch(() => undefined);
  }
}

// ---------------------------------------------------------------- the probe (at most 8 requests)
/**
 * rise2-d (2026-12-30): a few named daily-price requests for a written-down test, on the later tabs' share ("misc"), under
 * the same counts, stops, pace, pause and claim as every other request. `run` is handed `get`, which makes one request and
 * answers the parsed body, or why there is none. A test must never switch the site's own reads off: when Marketstack
 * says "not on this plan" to a name that is gone, the test ends and the mark that would stop every price read is taken off.
 */
export type NamedGot = { json: unknown; status: number | null; stop: string | null };
export async function namedEod(sql: Sql, opts: { max: number; until: number; deps?: MsDeps }, run: (get: (url: string) => Promise<NamedGot>) => Promise<void>): Promise<{ note: string; requests: number; units: number }> {
  const deps = opts.deps ?? {}, now = deps.now ?? Date.now, no = (note: string) => ({ note, requests: 0, units: 0 });
  const s = await readState(sql);
  if (!s || !s.on) return no("marketstack is off");
  if (s.keyRefused || s.restricted.eod) return no("marketstack's daily prices are stopped: the key or the plan was refused");
  if (s.pausedUntil && Date.parse(s.pausedUntil) > now()) return no(`paused until ${s.pausedUntil.slice(0, 16)}Z (${s.pauseWhy ?? "refused"})`);
  const holder = holderName("marketstack rise2-d", now());
  if (!(await claimRun(sql, { key: CLAIM_KEY, holder, staleMinutes: 7 }))) return no("another marketstack pass holds the claim; ask again in a few minutes");
  try {
    const c: Ctx = { sql, s, deps, budget: planBudget(s.plan, s.cost, s.queue), dayCap: await todayCap(sql, s.plan, now()), made: 0, units: 0, max: Math.max(0, Math.floor(opts.max)), lastAt: 0, rateHeaders: {} };
    let stop: string | null = null;
    await run(async (url) => {
      if (!stop && opts.until - now() < STEP_FLOOR_MS) stop = "out of time";
      if (stop) return { json: null, status: null, stop };
      const got = await ask(c, "eod", "misc", url);
      if (got.kind === "ok") return { json: got.json, status: 200, stop: null };
      if (got.kind === "missing") return { json: null, status: got.status, stop: null };
      if (got.kind === "restricted") { delete s.restricted.eod; stop = "stopped: Marketstack says a gone name is not on this plan"; }
      else stop = stopText(got);
      return { json: null, status: c.last?.status ?? null, stop };
    });
    await saveState(sql, s, now());
    return { note: stop ?? "done", requests: c.made, units: c.units };
  } finally {
    await finishRun(sql, holder, CLAIM_KEY).catch(() => undefined);
  }
}

export type ProbeStep = { id: string; what: string; ok: boolean; verdict: string; found: Record<string, string | number | boolean | null> };
export type Probe = { at: string; key: { found: boolean; lookedFor: readonly string[] }; steps: ProbeStep[]; requests: number; rateHeaders: Record<string, string>; onPlan: string[]; notOnPlan: string[]; summary: string };

/**
 * What the key can do, from the deployed server: one request each, eight at most, the ones most likely to be refused
 * last (a 403 rests the host for an hour). Facts only are kept: field names, dates, counts. No price and no key.
 * Runs whether or not the step is on; it is counted in the same quota and honours the same pauses.
 */
export async function probeMarketstack(sql: Sql, deps: MsDeps = {}): Promise<Probe> {
  const now = deps.now ?? Date.now;
  const key = keyLine(envOf(deps));
  const s = (await readState(sql)) ?? newState();
  // The rotation's size follows the universe step's marks (free_daily) as they change; one count, no outside request.
  if (s.queue.builtAt) await recount(sql, s).catch(() => undefined);
  const c: Ctx = { sql, s, deps, budget: planBudget(s.plan, s.cost, s.queue), dayCap: await todayCap(sql, s.plan, now()), made: 0, units: 0, max: PROBE_REQUESTS, lastAt: 0, rateHeaders: {} };
  const steps: ProbeStep[] = [];
  let halted: string | null = key.found ? null : key.text;
  const today = dayOf(now());
  const week = addDays(today, -9);
  const step = async (id: string, what: string, endpoint: Endpoint, url: string, symbols: number, read: (json: unknown) => Record<string, string | number | boolean | null>) => {
    if (halted) return;
    const got = await ask(c, endpoint, "probe", url, symbols);
    if (got.kind === "ok") {
      let found: Record<string, string | number | boolean | null> = {};
      let verdict = "on this plan";
      try { found = read(got.json); } catch { verdict = "answered, but not in the documented shape"; }
      steps.push({ id, what, ok: true, verdict, found });
      return;
    }
    // An endpoint the plan does not include stops nothing else: the probe goes on to the next one.
    if (got.kind !== "restricted" && got.kind !== "missing" && got.kind !== "failed") halted = stopText(got);
    steps.push({ id, what, ok: false, verdict: got.kind === "restricted" ? "not on this plan (never asked again)" : stopText(got), found: {} });
  };
  const data = (j: unknown) => (Array.isArray((j as { data?: unknown } | null)?.data) ? ((j as { data: Array<Record<string, unknown>> }).data) : []);
  // Order matters for the count: one single-symbol request first (it leaves the provider's own remaining count in
  // the state), then two requests for several symbols, whose drops say whether a request is counted once or once a symbol.
  await step("depth", "how far back one old ticker goes", "eod", `${urls.eod(["IBM"], "1990-01-01", today, 0, "ASC").replace(`limit=${MAX_ROWS}`, "limit=1")}`, 1, (j) => ({ first: parseEod(j)[0]?.day ?? null, total: pagination(j)?.total ?? null }));
  const several = (j: unknown) => {
    const rows = parseEod(j);
    return { rows: rows.length, symbols: new Set(rows.map((r) => r.symbol)).size, fields: Object.keys(data(j)[0] ?? {}).join(","), newest: rows.map((r) => r.day).sort().pop() ?? null, providerRemaining: s.usage?.remaining ?? null, dropSays: s.costEvidence[s.costEvidence.length - 1]?.says ?? null };
  };
  await step("eod", "a week of daily rows for three symbols in one request", "eod", urls.eod(["AAPL", "MSFT", "NVDA"], week, today), 3, several);
  await step("eod-again", "the same for four symbols (a second reading of how requests are counted)", "eod", urls.eod(["AMZN", "GOOGL", "META", "TSLA"], week, today), 4, several);
  await step("tickers", "the tickers directory, one page", "tickerslist", urls.tickers(0), 1, (j) => ({ rows: parseTickers(j).length, total: pagination(j)?.total ?? null, us: parseTickers(j).filter((r) => r.us).length, fields: Object.keys(data(j)[0] ?? {}).join(",") }));
  await step("dividends", "one ticker's dividends", "dividends", urls.dividends("AAPL", addDays(today, -800)), 1, (j) => ({ rows: parseDividends(j).length, fields: Object.keys(data(j)[0] ?? {}).join(",") }));
  await step("splits", "one ticker's splits", "splits", urls.splits("AAPL"), 1, (j) => ({ rows: parseSplits(j).length, total: pagination(j)?.total ?? null }));
  await step("indexes", "the list of market indexes (a later tab's store)", "indexlist", urls.indexList(), 1, (j) => ({ rows: benchmarkNames(j).length, wanted: benchmarkNames(j).filter((n) => INDEX_WANTED.test(n)).length }));
  await step("commodities", "one commodity (a later tab's store)", "commodities", urls.commodity(COMMODITIES[0]), 1, (j) => ({ rows: miscRows(j).length, fields: Object.keys(miscRows(j)[0] ?? {}).slice(0, 12).join(",") }));
  // Not asked, on purpose (live findings of 2026-12-12, research/marketstack-terms.md section 9): the EDGAR endpoints
  // (403: not on this plan), the "real-time price" endpoint (it answered with a trade seven months old) and a
  // ticker long gone (Lehman Brothers, 2008: 422). Settled on 2026-12-30: of twenty US companies gone since 2012, 15 were
  // refused, 2 came back empty and 1 of 3 answers was full (research/rise/round2-gone-test.json). Not a source for them.
  const onPlan = steps.filter((x) => x.ok).map((x) => x.id);
  const notOnPlan = Object.keys(s.restricted);
  const summary = !key.found
    ? `Not probed: ${key.text}.`
    : `${onPlan.length} of ${steps.length} probe requests answered (${onPlan.join(", ") || "none"})${notOnPlan.length ? `; not on this plan: ${notOnPlan.join(", ")}` : ""}${halted ? `; stopped: ${halted}` : ""}. ${c.made} request${c.made === 1 ? "" : "s"} made, counted here as ${c.units}. ${s.usage ? `The provider's own count: ${s.usage.remaining.toLocaleString("en-US")} left${s.usage.limit != null ? ` of ${s.usage.limit.toLocaleString("en-US")}` : ""}.` : "The provider sent no count of its own."} Requests are counted per ${s.cost}${s.costWhy ? ` (${s.costWhy})` : s.costEvidence.length ? " (the provider's count did not settle it: see the evidence on health)" : ""}.`;
  const probe: Probe = { at: new Date(now()).toISOString(), key: { found: key.found, lookedFor: key.lookedFor }, steps, requests: c.made, rateHeaders: c.rateHeaders, onPlan, notOnPlan, summary };
  await saveState(sql, s, now());
  await keep(sql, PROBE_KEY, probe);
  return probe;
}
/**
 * The live endpoints, asked again from the deployed server (infra-a, 2026-12-14; /api/jobs?marketstack=probe-live):
 * the real-time price (`/v2/stockprice`, which answered a trade seven months old on 2026-12-12) and the newest
 * 15-minute intraday bar, one request each for AAPL, on the probe's share. Facts only are kept (the newest time
 * stamp and its age); no price. Kept apart from the main probe so neither overwrites the other.
 */
export const LIVE_PROBE_KEY = "marketstack-probe-live";
export type LiveProbe = { at: string; steps: ProbeStep[]; requests: number; summary: string };
export async function probeMarketstackLive(sql: Sql, deps: MsDeps = {}): Promise<LiveProbe> {
  const now = deps.now ?? Date.now;
  const key = keyLine(envOf(deps));
  const s = (await readState(sql)) ?? newState();
  const c: Ctx = { sql, s, deps, budget: planBudget(s.plan, s.cost, s.queue), dayCap: await todayCap(sql, s.plan, now()), made: 0, units: 0, max: 2, lastAt: 0, rateHeaders: {} };
  const steps: ProbeStep[] = [];
  let halted: string | null = key.found ? null : key.text;
  const step = async (id: string, what: string, endpoint: Endpoint, url: string) => {
    if (halted) return;
    // A mark left by an earlier answer is not trusted here: this probe exists to ask again.
    const hadMark = s.restricted[endpoint];
    if (hadMark) delete s.restricted[endpoint];
    const got = await ask(c, endpoint, "probe", url, 1);
    if (got.kind === "ok") {
      const newest = newestStamp(got.json);
      const v = liveVerdict(newest, now());
      steps.push({ id, what, ok: true, verdict: v.verdict, found: { newest, ageDays: v.ageDays, current: v.current } });
      return;
    }
    if (hadMark && got.kind !== "restricted") s.restricted[endpoint] = hadMark;
    if (got.kind !== "restricted" && got.kind !== "missing" && got.kind !== "failed") halted = stopText(got);
    steps.push({ id, what, ok: false, verdict: got.kind === "restricted" ? "not on this plan" : stopText(got), found: {} });
  };
  await step("stockprice", "the real-time price, one ticker", "stockprice", urls.stockPrice("AAPL"));
  await step("intraday", "the newest 15-minute intraday bar, one ticker", "intraday", urls.intradayLatest("AAPL"));
  const word = (id: string) => steps.find((x) => x.id === id)?.verdict ?? (halted ? `not asked (${halted})` : "not asked");
  const summary = !key.found ? `Not probed: ${key.text}.` : `Real-time price: ${word("stockprice")}; intraday (15 min): ${word("intraday")}. ${c.made} request${c.made === 1 ? "" : "s"} made, from the deployed server.`;
  const live: LiveProbe = { at: new Date(now()).toISOString(), steps, requests: c.made, summary };
  await saveState(sql, s, now());
  await keep(sql, LIVE_PROBE_KEY, live);
  return live;
}
// ---------------------------------------------------------------- the plan's live parts, on a page's request (stocks6)
export type MsLive = { shown: boolean; why: string | null; price: number | null; at: string | null; interval: "1min" | "15min" | null; text: string | null; source: typeof MS_LABEL_LIVE; /** The real-time price endpoint's own answer (stockprice), with its trade time; `behind` when over an hour older than the bar. */ realtime?: { price: number; at: string | null; behind?: boolean } | null; /** pipeline5: why the real-time answer was left out (ms-live-screen.ts), never shown as a price. */ realtimeLeftOut?: string | null };
/** The real-time endpoint's answer: its price and newest time stamp, or null. */
export function parseStockPrice(json: unknown): { price: number; at: string | null } | null {
  const data = (json as { data?: unknown } | null)?.data;
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!row || typeof row !== "object") return null;
  const raw = row.price ?? row.last ?? row.trade_price;
  const price = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(price) || price <= 0) return null;
  return { price, at: newestStamp({ data: row }) };
}
export const MS_LABEL_LIVE = "Marketstack, intraday";
const LIVE_KEEP_MS = 10 * 60_000;
const ONE_MIN_KEY = "marketstack-live-1min";
/** The live parts are asked for plain US stock symbols only (Marketstack's intraday covers US listings). */
const liveSymbol = (symbol: string): string | null => {
  const s = String(symbol ?? "").trim().toUpperCase();
  // The site spells a class share with a hyphen ("BRK-B"); a dot is a foreign suffix ("SHEL.L").
  return /^[A-Z]{1,5}(-[A-Z])?$/.test(s) ? s.replace("-", ".") : null;
};
async function liveCtx(sql: Sql, deps: MsDeps): Promise<Ctx | null> {
  const s = await readState(sql);
  if (!s || !s.on) return null;
  const now = (deps.now ?? Date.now)();
  return { sql, s, deps, budget: planBudget(s.plan, s.cost, s.queue), dayCap: await todayCap(sql, s.plan, now), made: 0, units: 0, max: 2, lastAt: 0, rateHeaders: {} };
}
/**
 * A stock's latest price from the plan's real-time part (the newest 1-minute intraday bar; the newest 15-minute bar
 * when the 1-minute one is not on the plan), stamped with its time and source. Kept ten minutes for every viewer
 * (kv "ms-live:<SYM>"); one unit of the "live" lane when asked. Shown only once Marketstack's closes have passed their
 * comparison with Yahoo (the same gate as every other Marketstack figure). Never throws.
 */
export async function marketstackLive(sql: Sql, symbol: string, deps: MsDeps = {}): Promise<MsLive> {
  const none = (why: string): MsLive => ({ shown: false, why, price: null, at: null, interval: null, text: null, source: MS_LABEL_LIVE });
  try {
    const sym = liveSymbol(symbol);
    if (!sym) return none("Marketstack's intraday prices cover US stock symbols only");
    const gateNow = await shownFor(sql, "close");
    if (!gateNow.shown) return none(`Marketstack's figures are ${gateNow.why ?? "not shown yet"}`);
    const now = (deps.now ?? Date.now)();
    const key = `ms-live:${sym}`;
    const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`.catch(() => []);
    if (row && now - Date.parse(row.at) < LIVE_KEEP_MS) return (await import("./ms-live-screen.ts")).screenKept(asJson<MsLive>(row.value), now);
    // A bar the realtime pass or a list page read in the last ten minutes is the same figure: no second request.
    const [pass] = await sql<{ value: unknown }>`select value from kv where key = ${`${BAR_PREFIX}${String(symbol).trim().toUpperCase()}`}`.catch(() => []);
    const passBar = pass ? asJson<MsBar>(pass.value) : null;
    if (passBar && now - Date.parse(passBar.read) < LIVE_KEEP_MS) {
      const t = Date.parse(passBar.at);
      return { shown: true, why: null, price: passBar.price, at: passBar.at, interval: passBar.interval, text: `${liveText({ at: t, interval: passBar.interval, now })}${gateNow.checked ? "" : "; not yet cross-checked"}`, source: MS_LABEL_LIVE, realtime: null };
    }
    const c = await liveCtx(sql, deps);
    if (!c) return none("Marketstack is switched off");
    const [oneMin] = await sql<{ value: unknown }>`select value from kv where key = ${ONE_MIN_KEY}`.catch(() => []);
    const noOneMin = oneMin ? asJson<{ month?: string }>(oneMin.value).month === dayOf(now).slice(0, 7) : false;
    let interval: "1min" | "15min" = noOneMin ? "15min" : "1min";
    const had = c.s.restricted.intraday;
    let got = await ask(c, "intraday", "live", urls.intradayLatest(toMs(sym), interval), 1);
    if (interval === "1min" && got.kind !== "ok" && got.kind !== "quota" && got.kind !== "refused" && got.kind !== "key") {
      // 1-minute bars not on the plan: written down for the month, and the 15-minute bar asked instead. The mark the
      // refusal left on the whole intraday endpoint is taken back (the 15-minute part was probed on the plan).
      if (got.kind === "restricted" && !had) delete c.s.restricted.intraday;
      await keep(sql, ONE_MIN_KEY, { month: dayOf(now).slice(0, 7), why: stopText(got) });
      interval = "15min";
      got = await ask(c, "intraday", "live", urls.intradayLatest(toMs(sym), interval), 1);
    }
    await saveState(sql, c.s, now);
    if (got.kind !== "ok") return none(`Marketstack's latest price was not read: ${stopText(got)}`);
    const bar = parseIntraday(got.json).at(-1);
    // The plan's real-time price endpoint too (one more unit), shown beside the bar with its own trade time.
    const rt = await ask(c, "stockprice", "live", urls.stockPrice(toMs(sym)), 1);
    await saveState(sql, c.s, now);
    // pipeline5: the live screen (ms-live-screen.ts). AAPL's phone page read "Marketstack real-time price $21,770.00 ...
    // 226 days ago" beside a 1-minute bar: a trade over four days old, without a time, or a quarter away from the bar is
    // left out (kept in ingest_quarantine as "guard live-price: ..."), never shown as a live price.
    const { screenRealtime } = await import("./ms-live-screen.ts");
    const rtRaw = rt.kind === "ok" ? parseStockPrice(rt.json) : null;
    const screened = screenRealtime(rtRaw, bar?.c ?? null, now);
    if (rtRaw && screened.why) {
      const { quarantine } = await import("./ingest/door.server.ts");
      await quarantine(sql, "ms-live", "Marketstack real-time price (stockprice)", [{ row: { symbol: sym, price: rtRaw.price, at: rtRaw.at, bar: bar?.c ?? null }, reason: `guard live-price: ${screened.why}` }], now);
    }
    const rt0 = screened.keep;
    // The probe of 2026-12-12 found this endpoint seven months stale and that of 12-14 two hours behind the close: a
    // real-time price more than an hour older than the intraday bar is marked so on the page, never passed off as newer.
    const realtime = rt0 ? { ...rt0, behind: Boolean(bar && rt0.at && bar.t - Date.parse(rt0.at) > 3_600_000) } : null;
    const left = screened.text ? { realtimeLeftOut: screened.text } : {};
    const out: MsLive = bar ? { shown: true, why: null, price: bar.c, at: new Date(bar.t).toISOString(), interval, text: `${liveText({ at: bar.t, interval, now })}${gateNow.checked ? "" : "; not yet cross-checked"}`, source: MS_LABEL_LIVE, realtime, ...left } : realtime ? { shown: true, why: null, price: realtime.price, at: realtime.at, interval: null, text: `Marketstack, real-time price${realtime.at ? ` of ${realtime.at.slice(0, 16).replace("T", " ")} UTC` : ""}${gateNow.checked ? "" : "; not yet cross-checked"}`, source: MS_LABEL_LIVE, realtime } : { ...none(screened.text ?? "Marketstack had no intraday bar for this symbol"), ...left };
    await keep(sql, key, out);
    return out;
  } catch {
    return none("Marketstack's latest price could not be read");
  }
}
/**
 * One session's 15-minute bars for a US stock (the 1-day chart's fallback when Yahoo sends none), oldest first. Kept ten
 * minutes for every viewer (kv "ms-15m:<SYM>:<day>"); one unit of the "live" lane when asked; gated as above.
 */
export async function marketstackDayBars(sql: Sql, symbol: string, day: string, deps: MsDeps = {}): Promise<{ shown: boolean; why: string | null; bars: MsIntradayBar[] }> {
  try {
    const sym = liveSymbol(symbol);
    if (!sym || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { shown: false, why: "US stock symbols only", bars: [] };
    const g = await shownFor(sql, "close");
    if (!g.shown) return { shown: false, why: `Marketstack's figures are ${g.why ?? "not shown yet"}`, bars: [] };
    const now = (deps.now ?? Date.now)();
    const key = `ms-15m:${sym}:${day}`;
    const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`.catch(() => []);
    if (row && now - Date.parse(row.at) < LIVE_KEEP_MS) return { shown: true, why: null, bars: asJson<MsIntradayBar[]>(row.value) };
    const c = await liveCtx(sql, deps);
    if (!c) return { shown: false, why: "Marketstack is switched off", bars: [] };
    const got = await ask(c, "intraday", "live", urls.intradayDay(toMs(sym), day), 1);
    await saveState(sql, c.s, now);
    if (got.kind !== "ok") return { shown: false, why: stopText(got), bars: [] };
    const bars = parseIntraday(got.json);
    await keep(sql, key, bars);
    return { shown: true, why: null, bars };
  } catch {
    return { shown: false, why: "Marketstack's intraday bars could not be read", bars: [] };
  }
}

// ---------------------------------------------------------------- the realtime pass and pages' latest bars (marketstack2 round 2)
// Owner 2026-12-19: "we need real time data and we should be including all data from marketstack api". The plan's
// finest intraday bar (1 minute, "Real-Time Updates" on the Professional plan; IEX, one US exchange) for the stocks the
// owner looks at most, ONE request a half hour while the market is open, and for a page's own list on its request. Every
// bar read is kept three ways: kv "ms-bar:<SYM>" (every viewer's copy, so a page never asks twice in ten minutes),
// marketstack_asof (the series models read, with the time it was known) and, for the pass, a same-moment comparison
// with the site's other live price (Yahoo, else Alpaca's IEX feed): the truth route, on health.
export const BAR_PREFIX = "ms-bar:";
export type MsBar = { price: number; at: string; interval: "1min" | "15min"; read: string; o: number | null; h: number | null; l: number | null; v: number | null };
const halfHourOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.toISOString().slice(0, 13)}:${d.getUTCMinutes() < 30 ? "00" : "30"}`;
};
async function oneMinuteOff(sql: Sql, now: number): Promise<boolean> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${ONE_MIN_KEY}`.catch(() => []);
  return row ? asJson<{ month?: string }>(row.value).month === dayOf(now).slice(0, 7) : false;
}
/**
 * The newest bar of each symbol, in one request (one unit a symbol, from `lane`): the 1-minute bar, or the 15-minute
 * one when the 1-minute part answers that it is not on the plan (written down for the month, as on a stock's page).
 * `syms`: site symbols that passed liveSymbol. Returns the bars by site symbol.
 */
async function askLatestMany(c: Ctx, lane: LaneId, syms: readonly string[], now: number): Promise<{ got: Got; interval: "1min" | "15min"; bars: Map<string, MsIntradayBar> }> {
  const toSite = new Map<string, string>();
  for (const sym of syms) {
    const ms = liveSymbol(sym);
    if (ms) toSite.set(ms, sym);
  }
  const ms = [...toSite.keys()].slice(0, MAX_SYMBOLS);
  let interval: "1min" | "15min" = (await oneMinuteOff(c.sql, now)) ? "15min" : "1min";
  const had = c.s.restricted.intraday;
  let got = await ask(c, "intraday", lane, urls.intradayLatestMany(ms, interval), ms.length);
  if (interval === "1min" && got.kind !== "ok" && got.kind !== "quota" && got.kind !== "refused" && got.kind !== "key" && got.kind !== "limit") {
    if (got.kind === "restricted" && !had) delete c.s.restricted.intraday;
    await keep(c.sql, ONE_MIN_KEY, { month: dayOf(now).slice(0, 7), why: stopText(got) });
    interval = "15min";
    got = await ask(c, "intraday", lane, urls.intradayLatestMany(ms, interval), ms.length);
  }
  const bars = new Map<string, MsIntradayBar>();
  if (got.kind === "ok") for (const [k, b] of latestBySymbol(got.json)) { const site = toSite.get(k); if (site) bars.set(site, b); }
  return { got, interval, bars };
}
/** Keeps bars: every viewer's copy and the as-of series. One statement each. */
async function storeBars(sql: Sql, rows: ReadonlyArray<{ symbol: string; bar: MsIntradayBar; interval: "1min" | "15min"; other?: { price: number; asOf: number | null; source: string } | null }>, now: number): Promise<number> {
  if (!rows.length) return 0;
  const read = new Date(now).toISOString();
  const kept = rows.map((r) => JSON.stringify({ price: r.bar.c, at: new Date(r.bar.t).toISOString(), interval: r.interval, read, o: r.bar.o, h: r.bar.h, l: r.bar.l, v: r.bar.v } satisfies MsBar));
  await sql`insert into kv (key, value, at) select k, v::jsonb, now() from unnest(${rows.map((r) => `${BAR_PREFIX}${r.symbol}`)}::text[], ${kept}::text[]) as t(k, v) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const extra = rows.map((r) => JSON.stringify({ o: r.bar.o, h: r.bar.h, l: r.bar.l, v: r.bar.v, ...(r.other ? { other: { price: r.other.price, at: r.other.asOf != null ? new Date(r.other.asOf).toISOString() : null, source: r.other.source } } : {}) }));
  const got = await sql<{ id: string }>`insert into marketstack_asof (series, id, as_of, known_at, value, extra)
    select 'intraday-' || i, s, a::timestamptz, ${read}::timestamptz, v, e::jsonb from unnest(${rows.map((r) => r.interval)}::text[], ${rows.map((r) => r.symbol)}::text[], ${rows.map((r) => new Date(r.bar.t).toISOString())}::text[], ${rows.map((r) => r.bar.c)}::float8[], ${extra}::text[]) as t(i, s, a, v, e)
    on conflict (series, id, as_of) do nothing returning id`;
  return got.length;
}

/**
 * Which stocks the realtime pass asks for, most wanted first: the owner's starred stocks (the private watchlist copy,
 * and ALERT_SYMBOLS), every BUY row of Today's signals (strongest first), then the stocks Today's board names. US
 * stock symbols only (Marketstack's intraday covers US listings).
 */
export async function realtimeSymbols(sql: Sql, max: number, env: Record<string, string | undefined> = {}): Promise<{ symbols: string[]; why: Record<string, "starred" | "buy" | "board"> }> {
  const why: Record<string, "starred" | "buy" | "board"> = {};
  const add = (sym: unknown, k: "starred" | "buy" | "board") => {
    const s = typeof sym === "string" ? sym.trim().toUpperCase() : "";
    if (s && liveSymbol(s) && !why[s] && Object.keys(why).length < max) why[s] = k;
  };
  const starred = await sql<{ symbol: string }>`select symbol from person_watch group by symbol order by count(*) desc, min(added_at), symbol`.catch(() => [] as Array<{ symbol: string }>);
  for (const r of starred) add(r.symbol, "starred");
  for (const x of String(env.ALERT_SYMBOLS ?? "").split(",")) add(x, "starred");
  const kv = await sql<{ key: string; value: unknown }>`select key, value from kv where key in ('signals1-today', 'board-today')`.catch(() => [] as Array<{ key: string; value: unknown }>);
  const of = (k: string) => { const r = kv.find((x) => x.key === k); return r ? asJson<Record<string, unknown>>(r.value) : null; };
  const all = (of("signals1-today")?.all ?? {}) as Record<string, [string, number, number?]>;
  for (const [sym] of Object.entries(all).filter(([, v]) => Array.isArray(v) && typeof v[2] === "number" && v[2] > 0).sort((a, b) => (b[1][2] ?? 0) - (a[1][2] ?? 0) || b[1][1] - a[1][1])) add(sym, "buy");
  const board = (of("board-today")?.signals ?? []) as Array<{ firings?: Array<{ symbol?: string }> }>;
  for (const sig of Array.isArray(board) ? board : []) for (const f of sig.firings ?? []) add(f.symbol, "board");
  return { symbols: Object.keys(why), why };
}

async function liveOther(symbols: readonly string[]): Promise<Map<string, { price: number; asOf: number | null; source: string }>> {
  const out = new Map<string, { price: number; asOf: number | null; source: string }>();
  try {
    const m = await import("./live-monitor.functions.ts");
    const snap = await m.snapshotFor([...symbols], { bases: false, budget: m.laneBudget });
    for (const q of snap.quotes) if (q.price > 0) out.set(q.id, { price: q.price, asOf: q.asOf, source: "the site's live price (Yahoo, else Alpaca's IEX feed)" });
  } catch {
    /* no second source this pass */
  }
  return out;
}

/** One realtime pass: once a half-hour window, only while the regular session is open. */
async function stepRealtime(c: Ctx, until: number): Promise<string | null> {
  const { s, sql, deps } = c;
  const now = (deps.now ?? Date.now)();
  if (!(deps.open ?? isMarketOpen(now))) return null;
  const window = halfHourOf(now);
  if (s.rt.window === window || until - now < STEP_FLOOR_MS) return null;
  const per = rtPerPass(c.budget.lanes.realtime);
  if (per < 1) return null;
  const pick = await realtimeSymbols(sql, per, envOf(deps));
  s.rt = { ...s.rt, window };
  if (!pick.symbols.length) {
    s.rt.note = "no starred stock, BUY row or board stock to ask for";
    return null;
  }
  const { got, interval, bars } = await askLatestMany(c, "realtime", pick.symbols, now);
  if (got.kind !== "ok") {
    s.rt.note = stopText(got);
    // A pass that could not ask (the day's share, a pause) tries again in the next window, not this one.
    if (got.kind === "quota" || got.kind === "limit") s.rt.window = null;
    return `realtime: ${stopText(got)}`;
  }
  const other = await (deps.other ?? liveOther)([...bars.keys()]).catch(() => new Map<string, { price: number; asOf: number | null; source: string }>());
  const { compareBar } = await import("./ms-prefer.ts");
  let checked = 0;
  let disagree = 0;
  const examples: string[] = [];
  const rows = [...bars].map(([symbol, bar]) => {
    const o = other.get(symbol) ?? null;
    const cmp = o ? compareBar({ price: bar.c, at: new Date(bar.t).toISOString() }, { price: o.price, at: o.asOf, source: o.source }) : null;
    if (cmp) {
      checked++;
      if (!cmp.agree) {
        disagree++;
        if (examples.length < 3) examples.push(`${symbol} ${new Date(bar.t).toISOString().slice(11, 16)}Z: Marketstack $${bar.c.toFixed(2)} ${cmp.text}`);
      }
    }
    return { symbol, bar, interval, other: o };
  });
  const stored = await storeBars(sql, rows, now);
  const prev = s.rt;
  s.rt = { window, at: new Date(now).toISOString(), asked: pick.symbols.length, stored, interval, note: null, checked: prev.checked + checked, disagree: prev.disagree + disagree, examples: examples.length ? examples : prev.examples };
  await saveState(sql, s, now);
  return `realtime: ${bars.size} of ${pick.symbols.length} stocks have a ${interval === "1min" ? "1-minute" : "15-minute"} bar (${checked} compared with the site's live price, ${disagree} outside the band)`;
}

/**
 * The newest Marketstack bar of each of up to 50 US stocks on a page (the Stocks tab's every-listing pages), from every
 * viewer's copy when it is fresh enough and otherwise in ONE request (one unit a symbol, the live lane). Fresh enough:
 * read in the last ten minutes while the market is open; read after the last close while it is shut. Gated like every
 * Marketstack figure. A bar that could not be read again is still returned with its own time. Never throws.
 */
export async function marketstackBars(sql: Sql, symbols: readonly string[], deps: MsDeps = {}): Promise<{ shown: boolean; why: string | null; source: string; bars: Record<string, MsBar> }> {
  const out: Record<string, MsBar> = {};
  try {
    const want = [...new Set(symbols.map((x) => String(x ?? "").trim().toUpperCase()))].filter((x) => liveSymbol(x)).slice(0, 50);
    const g = await shownFor(sql, "close");
    if (!g.shown) return { shown: false, why: `Marketstack's figures are ${g.why ?? "not shown yet"}`, source: MS_LABEL_LIVE, bars: out };
    if (!want.length) return { shown: true, why: null, source: MS_LABEL_LIVE, bars: out };
    const now = (deps.now ?? Date.now)();
    const open = deps.open ?? isMarketOpen(now);
    const closedAt = Date.parse(`${lastClosedSession(now)}T21:05:00Z`);
    const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${want.map((x) => `${BAR_PREFIX}${x}`)}::text[])`.catch(() => [] as Array<{ key: string; value: unknown }>);
    for (const r of rows) out[r.key.slice(BAR_PREFIX.length)] = asJson<MsBar>(r.value);
    const stale = (b: MsBar | undefined) => !b || (open ? now - Date.parse(b.read) >= LIVE_KEEP_MS : Date.parse(b.read) < closedAt);
    const need = want.filter((x) => stale(out[x]));
    let why: string | null = null;
    if (need.length) {
      const c = await liveCtx(sql, deps);
      if (!c) why = "Marketstack is switched off";
      else {
        const { got, interval, bars } = await askLatestMany(c, "live", need, now);
        await saveState(sql, c.s, now);
        if (got.kind !== "ok") why = `not read again just now: ${stopText(got)}`;
        else {
          await storeBars(sql, [...bars].map(([symbol, bar]) => ({ symbol, bar, interval })), now);
          for (const [symbol, bar] of bars) out[symbol] = { price: bar.c, at: new Date(bar.t).toISOString(), interval, read: new Date(now).toISOString(), o: bar.o, h: bar.h, l: bar.l, v: bar.v };
        }
      }
    }
    return { shown: true, why, source: msLabel(g) === MS_LABEL ? MS_LABEL_LIVE : `${MS_LABEL_LIVE}, not yet cross-checked`, bars: out };
  } catch {
    return { shown: false, why: "Marketstack's latest bars could not be read", source: MS_LABEL_LIVE, bars: out };
  }
}

/**
 * The as-of series for models (learn1): rows known at or before `before` (and with their own time at or before it), newest
 * first, optionally one series and a few ids. A model reading at time T sees exactly what the site had stored by T.
 */
export async function readMarketstackAsOf(sql: Sql, a: { before: string; series?: string | null; ids?: readonly string[] | null; limit?: number }): Promise<Array<{ series: string; id: string; asOf: string; knownAt: string; value: number }>> {
  const before = Number.isFinite(Date.parse(a.before)) ? new Date(Date.parse(a.before)).toISOString() : new Date().toISOString();
  const limit = Math.max(1, Math.min(20_000, Math.floor(a.limit ?? 5_000)));
  const ids = (a.ids ?? []).map((x) => String(x).trim()).filter(Boolean).slice(0, 500);
  const rows = await sql<{ series: string; id: string; as_of: string; known_at: string; value: number }>`select series, id, as_of::text as as_of, known_at::text as known_at, value from marketstack_asof
    where known_at <= ${before}::timestamptz and as_of <= ${before}::timestamptz and (${a.series ?? null}::text is null or series = ${a.series ?? null}) and (${ids.length === 0}::boolean or id = any(${ids}::text[]))
    order by as_of desc limit ${limit}`;
  return rows.map((r) => ({ series: r.series, id: r.id, asOf: new Date(r.as_of).toISOString(), knownAt: new Date(r.known_at).toISOString(), value: Number(r.value) }));
}

const flatOrNull = (r: unknown) => (r && typeof r === "object" ? flatRow(r) : null);
/**
 * One listing's company facts from Marketstack's ticker information (stocks6), kept 30 days in marketstack_misc
 * (kind "ticker-info"); one unit of the live lane when asked. Never throws.
 */
export async function marketstackTickerInfo(sql: Sql, symbol: string, deps: MsDeps = {}): Promise<{ day: string | null; info: Record<string, string> | null; why: string | null }> {
  try {
    const sym = toMs(symbol);
    if (!cleanSymbol(sym)) return { day: null, info: null, why: "not a plain symbol" };
    const now = (deps.now ?? Date.now)();
    const [row] = await sql<{ day: string; body: unknown }>`select day::text as day, body from marketstack_misc where kind = 'ticker-info' and id = ${sym} order by day desc limit 1`.catch(() => []);
    if (row && now - Date.parse(`${String(row.day).slice(0, 10)}T00:00:00Z`) < 30 * 86_400_000) return { day: String(row.day).slice(0, 10), info: flatOrNull(asJson<unknown[]>(row.body)[0]), why: null };
    const c = await liveCtx(sql, deps);
    if (!c) return { day: row ? String(row.day).slice(0, 10) : null, info: row ? flatOrNull(asJson<unknown[]>(row.body)[0]) : null, why: "Marketstack is switched off" };
    const got = await ask(c, "tickerinfo", "live", urls.tickerInfo(sym), 1);
    await saveState(sql, c.s, now);
    if (got.kind !== "ok") return { day: row ? String(row.day).slice(0, 10) : null, info: row ? flatOrNull(asJson<unknown[]>(row.body)[0]) : null, why: stopText(got) };
    const n = await storeMisc(sql, "ticker-info", sym, dayOf(now), got.json);
    const rows = miscRows(got.json);
    return { day: dayOf(now), info: n ? flatOrNull(rows[0]) : null, why: n ? null : "Marketstack holds no ticker information for this listing" };
  } catch {
    return { day: null, info: null, why: "could not be read" };
  }
}

/** Every Marketstack figure the site holds for one listing (the stock page's "Marketstack facts"). Store only, except the ticker information on its first read. */
export async function marketstackFacts(sql: Sql, symbol: string, deps: MsDeps = {}) {
  const sym = toMs(symbol);
  const [splits, dividends, closes, info, holdings] = await Promise.all([
    marketstackSplits(sql, sym).catch(() => null),
    marketstackDividends(sql, sym).catch(() => null),
    sql<{ n: number; first: string | null; last: string | null }>`select count(*)::int as n, min(day)::text as first, max(day)::text as last from marketstack_eod where symbol = ${sym}`.catch(() => [{ n: 0, first: null, last: null }]),
    marketstackTickerInfo(sql, sym, deps),
    sql<{ day: string; body: unknown }>`select day::text as day, body from marketstack_misc where kind = 'etf-holdings' and id = ${symbol.toUpperCase()} order by day desc limit 1`.catch(() => []),
  ]);
  const g = await shownFor(sql, "close");
  const [q] = await sql<{ hist_status: string; eod_day: string | null }>`select hist_status, eod_day::text as eod_day from marketstack_queue where symbol = ${sym}`.catch(() => []);
  const h = holdings[0] ? (asJson<Array<{ basics?: unknown; holdings?: unknown[] }>>(holdings[0].body)[0] ?? null) : null;
  return {
    symbol: sym,
    source: msLabel(g),
    history: { stored: Number(closes[0]?.n ?? 0), first: closes[0]?.first?.slice(0, 10) ?? null, last: closes[0]?.last?.slice(0, 10) ?? null, status: q?.hist_status ?? null },
    splits: splits && splits.shown ? { source: splits.source, rows: splits.rows.slice(0, 12) } : { source: splits?.source ?? MS_LABEL, rows: [], why: splits?.why ?? null },
    dividends: dividends && dividends.shown ? { source: dividends.source, rows: dividends.rows.slice(0, 12) } : { source: dividends?.source ?? MS_LABEL, rows: [], why: dividends?.why ?? null },
    info,
    holdings: h ? { day: String(holdings[0].day).slice(0, 10), rows: (h.holdings ?? []).slice(0, 25).map((r) => flatRow(r)) } : null,
  };
}

/** The Sources page's Marketstack view: each endpoint, its store's newest read and row count, and where it is shown. Store only. */
export async function marketstackCoverage(sql: Sql) {
  const { COVERAGE } = await import("./marketstack.ts");
  const one = async (q: Promise<Array<{ n: number; at: string | null }>>) => (await q.catch(() => [{ n: 0, at: null }]))[0] ?? { n: 0, at: null };
  const misc = async (kind: string) => one(sql<{ n: number; at: string | null }>`select count(*)::int as n, max(read_at)::text as at from marketstack_misc where kind = ${kind}`);
  const counts: Record<string, { n: number; at: string | null }> = {
    eod: await one(sql<{ n: number; at: string | null }>`select count(*)::int as n, max(read_at)::text as at from marketstack_eod`),
    splits: await one(sql<{ n: number; at: string | null }>`select count(*)::int as n, null::text as at from marketstack_splits`),
    dividends: await one(sql<{ n: number; at: string | null }>`select count(*)::int as n, null::text as at from marketstack_dividends`),
    tickerslist: await one(sql<{ n: number; at: string | null }>`select count(*)::int as n, max(last_seen)::text as at from marketstack_tickers`),
    exchanges: await one(sql<{ n: number; at: string | null }>`select count(*)::int as n, max(seen_at)::text as at from marketstack_exchanges`),
    intraday: await one(sql<{ n: number; at: string | null }>`select count(*)::int as n, max(at)::text as at from kv where key like 'ms-live:%' or key like 'ms-15m:%'`),
    tickerinfo: await misc("ticker-info"),
    currencies: await misc("currencies"),
    timezones: await misc("timezones"),
    indexlist: await misc("index-list"),
    indexinfo: await misc("index"),
    bondlist: await misc("bond-list"),
    bond: await misc("bond"),
    commodities: await misc("commodity"),
    commoditieshistory: await misc("commodity-history"),
    etflist: await misc("etf-list"),
    etfholdings: await misc("etf-holdings"),
  };
  counts.stockprice = counts.intraday;
  const s = await readState(sql).catch(() => null);
  const [close, split, dividend] = await Promise.all((["close", "split", "dividend"] as const).map((f) => shownFor(sql, f)));
  return {
    rows: COVERAGE.map((c) => ({ ...c, stored: counts[c.endpoint]?.n ?? 0, lastRead: counts[c.endpoint]?.at ?? null, notOnPlan: Boolean(s?.restricted?.[c.endpoint]) || c.endpoint === "edgar" })),
    gates: { close: msLabel(close), split: msLabel(split), dividend: msLabel(dividend) },
  };
}

/** The stored reference lists for the Sources page and the index and futures pages: indexes, bonds, commodities, currencies, time zones, funds, exchanges. Store only. */
export async function marketstackReference(sql: Sql) {
  const latest = async (kind: string) => (await sql<{ id: string; day: string; body: unknown }>`select distinct on (id) id, day::text as day, body from marketstack_misc where kind = ${kind} order by id, day desc`.catch(() => [])).map((r) => ({ id: r.id, day: String(r.day).slice(0, 10), rows: asJson<unknown[]>(r.body).slice(0, 400).map((x) => flatRow(x)) }));
  const [indexes, bonds, commodities, currencies, timezones, funds, exchanges] = await Promise.all([
    latest("index"), latest("bond"), latest("commodity"), latest("currencies"), latest("timezones"), latest("etf-list"),
    sql<{ mic: string; name: string; acronym: string | null; country: string | null; city: string | null; website: string | null }>`select mic, name, acronym, country, city, website from marketstack_exchanges order by country, name`.then((rows) => rows.map((r) => flatRow({ ...r }))).catch(() => [] as Array<Record<string, string>>),
  ]);
  return { source: MS_UNCHECKED, indexes, bonds, commodities, currencies: currencies[0] ?? null, timezones: timezones[0] ?? null, funds: funds[0] ? { day: funds[0].day, n: funds[0].rows.length, rows: funds[0].rows.slice(0, 300) } : null, exchanges };
}

export async function readProbeLive(sql: Sql): Promise<LiveProbe | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${LIVE_PROBE_KEY}`.catch(() => []);
  return row ? asJson<LiveProbe>(row.value) : null;
}
export async function readProbe(sql: Sql): Promise<Probe | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${PROBE_KEY}`.catch(() => []);
  return row ? asJson<Probe>(row.value) : null;
}

// ---------------------------------------------------------------- counts and health
/** " on 73 exchanges", or the plain reason when the exchange list has not been read (dataaudit M7: "on 0 exchanges"). */
export function exchangeWords(exchanges: number): string {
  return exchanges > 0 ? ` on ${exchanges.toLocaleString("en-US")} ${exchanges === 1 ? "exchange" : "exchanges"}` : " (the exchange list has not been read yet)";
}
export type ListingCounts = { exchanges: number; tickers: number; usTickers: number; master: number; masterInMarketstack: number; masterWithPrice: number; masterWithHistory: number; foreignWithPrice: number; siteScan: number; text: string };
/** Tickers covered before and after: the site's own scan against the listings Marketstack now holds a close or a history for. */
export async function marketstackListingCounts(sql: Sql): Promise<ListingCounts> {
  const one = async (q: Promise<Array<{ n: number }>>) => Number((await q.catch(() => [{ n: 0 }]))[0]?.n ?? 0);
  const [exchanges, tickers, usTickers, master, inMs, withPrice, withHistory, foreign, siteScan] = await Promise.all([
    one(sql<{ n: number }>`select count(*)::int as n from marketstack_exchanges`),
    one(sql<{ n: number }>`select count(*)::int as n from marketstack_tickers`),
    one(sql<{ n: number }>`select count(*)::int as n from marketstack_tickers where us`),
    one(sql<{ n: number }>`select count(*)::int as n from marketstack_queue where scope = 'us' and rank < 1000000`),
    one(sql<{ n: number }>`select count(distinct symbol)::int as n from marketstack_tickers where us and in_master`),
    one(sql<{ n: number }>`select count(*)::int as n from marketstack_queue where scope = 'us' and rank < 1000000 and eod_day is not null`),
    one(sql<{ n: number }>`select count(*)::int as n from marketstack_queue where scope = 'us' and hist_status = 'stored'`),
    one(sql<{ n: number }>`select count(*)::int as n from marketstack_queue where scope = 'world' and eod_day is not null`),
    one(sql<{ n: number }>`select count(*)::int as n from marketstack_queue where scope = 'us' and site and rank < 1000000`),
  ]);
  const text = `Before: ${siteScan.toLocaleString("en-US")} US stocks in the site's own scan. Now: ${withPrice.toLocaleString("en-US")} of ${master.toLocaleString("en-US")} US listings have a stored end-of-day price, ${withHistory.toLocaleString("en-US")} have 15 years of history, and ${foreign} foreign listings have a price. Marketstack's directory: ${tickers.toLocaleString("en-US")} tickers${exchangeWords(exchanges)}.`;
  return { exchanges, tickers, usTickers, master, masterInMarketstack: inMs, masterWithPrice: withPrice, masterWithHistory: withHistory, foreignWithPrice: foreign, siteScan, text };
}

/** How long the listing counts are reused: the directory is re-read once a month, the queue's counts move once a pass. */
export const LISTING_COUNTS_TTL_MS = 30 * 60_000;
/**
 * The listing counts through the shared cached read (store/cached-read.server.ts, pipeline2): nine counts, three of
 * them full passes over the 180,000-row directory, worked out at most once per half hour for the whole site instead of
 * on every /api/health?detail=1 call (every page load). The counts carry the time they were counted.
 */
export async function cachedListingCounts(sql: Sql, now: number = Date.now()): Promise<ListingCounts & { countedAt: string }> {
  const { cachedRead } = await import("./store/cached-read.server.ts");
  const got = await cachedRead(sql, "marketstack-listing-counts", LISTING_COUNTS_TTL_MS, () => marketstackListingCounts(sql), now);
  return { ...got.value, countedAt: got.asOf };
}

/** Today's and the month's use against the stop, the projected end of the month and the history's ETA (Data status). */
export async function marketstackPace(sql: Sql, now: number = Date.now()): Promise<Pace> {
  const s = await readState(sql);
  const budget = planBudget(s?.plan, s?.cost ?? "symbol", s?.queue ?? { us: 0, world: 0, histTodo: null });
  const quota = await quotaNow(sql, s, budget, now);
  return paceOf({ now, usedMonth: quota.month, usedToday: quota.day, budget, dayCap: quota.dayCap, history: { stored: s?.history.stored ?? 0, empty: s?.history.empty ?? 0, failed: s?.history.failed ?? 0, todo: s?.queue.histTodo ?? null } });
}

/** The Marketstack block of /api/health?detail=1. Counts and words only: no price, no key, no outside request. Never throws. */
export async function marketstackHealth(sql: Sql, deps: MsDeps = {}): Promise<Record<string, unknown>> {
  const now = (deps.now ?? Date.now)();
  const key = keyLine(envOf(deps));
  try {
    const s = await readState(sql);
    const budget = planBudget(s?.plan, s?.cost ?? "symbol", s?.queue ?? { us: 0, world: 0, histTodo: null });
    const [quota, probe, accuracy, counts, why, probeLive] = await Promise.all([quotaNow(sql, s, budget, now), readProbe(sql), readAccuracy(sql), cachedListingCounts(sql, now), readHistoryWhy(sql), readProbeLive(sql)]);
    const pace = paceOf({ now, usedMonth: quota.month, usedToday: quota.day, budget, history: { stored: s?.history.stored ?? 0, empty: s?.history.empty ?? 0, failed: s?.history.failed ?? 0, todo: s?.queue.histTodo ?? null }, dayCap: quota.dayCap });
    const display = s?.display ?? "on";
    return {
      key: { found: key.found, lookedFor: key.lookedFor },
      licence: MS_LICENCE.line,
      plan: quota.plan,
      on: s?.on ?? false,
      steps: s?.steps ?? newState().steps,
      text: `Marketstack: ${key.text}. ${progressText(s)}`,
      updates: budget.plain,
      history: {
        stored: s?.history.stored ?? 0, empty: s?.history.empty ?? 0, failed: s?.history.failed ?? 0, storedOnlyAfterARetry: s?.history.retried ?? 0, toRead: s?.queue.histTodo ?? null, emptyInARow: s?.history.emptyRun ?? 0,
        // Why reads came back empty: every request made for the latest of them (address without the key; no price).
        whyEmpty: why ? { at: why.at, reasons: why.reasons, latest: why.empties.slice(0, 12), storedAfterARetry: why.rescued.slice(0, 6) } : null,
        again: "/api/jobs?marketstack=history-again puts every empty or failed ticker back in the queue",
      },
      directory: { stage: s?.dir.stage ?? null, tickers: s?.dir.tickers ?? 0, exchanges: s?.dir.exchanges ?? 0, exchangeNote: s?.dir.exNote ?? null },
      used: quota.text,
      // Today and the month against the stop, the month's projected end, and the history's ETA (marketstack3).
      pace,
      providerCount: s?.usage ? { remaining: s.usage.remaining, limit: s.usage.limit, used: s.usage.limit != null ? s.usage.limit - s.usage.remaining : null, at: s.usage.at, text: `Marketstack's own count: ${s.usage.limit != null ? `${(s.usage.limit - s.usage.remaining).toLocaleString("en-US")} of ${s.usage.limit.toLocaleString("en-US")} used` : `${s.usage.remaining.toLocaleString("en-US")} left`} (as of ${s.usage.at.slice(0, 16)}Z). It runs by the plan's billing month, not the calendar month, and the site stops at ${Math.round(STOP_SHARE * 100)}% of it too.` } : null,
      countedPer: { now: s?.cost ?? "symbol", why: s?.costWhy ?? "the dearer reading, until the provider's own count shows which", evidence: s?.costEvidence ?? [] },
      quota: { usedThisMonth: quota.month, allowedThisMonth: quota.cap, hardStop: HARD_STOP, usedToday: quota.day, allowedToday: quota.dayCap, countedPer: s?.cost ?? "symbol", lanes: quota.lanes },
      budget: budget.text,
      notOnThisPlan: s?.restricted ?? {},
      pausedUntil: s?.pausedUntil ?? null,
      listings: counts,
      display: { setting: display, ...Object.fromEntries(FIELDS.map((f) => [f, gate(f, display, accuracy)])) },
      accuracy: accuracy ? { at: accuracy.at, tickers: accuracy.tickers, fields: accuracy.fields, alpaca: accuracy.alpaca, table: accuracyTable(accuracy) } : { text: `not run yet: it starts once ${SAMPLE_TICKERS} tickers have their history stored (${s?.history.stored ?? 0} so far)`, compared: s?.acc.pos ?? 0 },
      closesFill: s ? { on: s.steps.fill, rowsAdded: s.fill.rows, at: s.fill.at } : null,
      // marketstack2 round 2: the 1-minute pass for starred stocks, BUY rows and Today's board, and its truth route.
      realtime: s ? { on: s.steps.realtime, perPass: rtPerPass(budget.lanes.realtime), laneMonth: budget.lanes.realtime, last: s.rt, text: s.rt.at ? `Last realtime pass ${s.rt.at.slice(0, 16)}Z: ${s.rt.stored} of ${s.rt.asked} stocks stored a ${s.rt.interval === "15min" ? "15-minute" : "1-minute"} bar. Compared with the site's own live price at the same moment: ${s.rt.checked.toLocaleString("en-US")} bars, ${s.rt.disagree.toLocaleString("en-US")} outside the price check's band${s.rt.checked ? ` (${((100 * s.rt.disagree) / s.rt.checked).toFixed(1)}%)` : ""}.` : `No realtime pass yet (${rtPerPass(budget.lanes.realtime)} stocks a half hour while the market is open).` } : null,
      probe: probe ? { at: probe.at, summary: probe.summary, steps: probe.steps, rateHeaders: probe.rateHeaders } : null,
      probeLive: probeLive ? { at: probeLive.at, summary: probeLive.summary, steps: probeLive.steps } : null,
      note: s?.note ?? null,
    };
  } catch {
    return { key: { found: key.found, lookedFor: key.lookedFor }, licence: MS_LICENCE.line, text: `Marketstack: ${key.text}. The store is not set up yet (migration marketstack_store).` };
  }
}

// ---------------------------------------------------------------- loaders for pages and other steps (no outside request)
// Every loader answers with the label, whether the figures may be shown, and the reason when they may not. Rows are
// empty unless shown; `research: true` is for the site's own tests and steps only, never for a page.
export type Loaded<Row> = Shown & { source: string; rows: Row[] };
/** Whether Marketstack figures of one kind may be put on a page (its accuracy comparison passed and display is on). */
export const marketstackShown = (sql: Sql, field: Field): Promise<Shown> => shownFor(sql, field);
async function shownFor(sql: Sql, field: Field): Promise<Shown> {
  const s = await readState(sql).catch(() => null);
  return gate(field, s?.display ?? "on", await readAccuracy(sql));
}
const loaded = <Row,>(g: Shown, research: boolean | undefined, rows: () => Promise<Row[]>): Promise<Loaded<Row>> =>
  g.shown || research ? rows().then((r) => ({ ...g, source: msLabel(g), rows: r })) : Promise.resolve({ ...g, source: msLabel(g), rows: [] });

/** One listing's daily closes, oldest first: `close` as traded, `closeAdj` on today's share basis (splits undone, dividends left in). For charts (charts2) and the Stocks tab (universe2). */
export async function marketstackCloses(sql: Sql, symbol: string, opts: { from?: string; research?: boolean } = {}): Promise<Loaded<{ day: string; close: number; closeAdj: number; volume: number | null }>> {
  const sym = toMs(symbol);
  return loaded(await shownFor(sql, "close"), opts.research, async () => {
    const bars = await barsOf(sql, sym);
    // dataaudit11 M2: another listing's stretches inside the series are left out (cleanAdjusted), not drawn.
    // sig24: split factors applied twice, or never, are repaired; where one cannot be, the closes before it are left out.
    const adj = new Map(trustedCloses(cleanAdjusted(bars), splitsOf(bars), null).rows.map((r) => [r.day, r.close]));
    return bars.filter((b) => (!opts.from || b.day >= opts.from) && adj.has(b.day)).map((b) => ({ day: b.day, close: b.close, closeAdj: adj.get(b.day)!, volume: b.volume }));
  });
}
/**
 * A stock chart's bars older than its own source's first day (marketstack3): the stored 15-year history, on today's
 * share basis. Empty unless closes have passed the comparison (the gate); never throws.
 */
export async function marketstackOlderBars(sql: Sql, symbol: string, chart: ReadonlyArray<{ t: number; c: number }>): Promise<{ source: string; bars: OlderBar[]; note: string }> {
  try {
    const g = await shownFor(sql, "close");
    if (!g.shown || !chart.length) return { source: MS_LABEL, bars: [], note: "" };
    const part = olderPart(await barsOf(sql, toMs(symbol)), dayOf(chart[0].t), new Map(chart.map((b) => [dayOf(b.t), b.c])));
    return { source: msLabel(g), bars: part.bars, note: cutText(part.cut, MS_LABEL) };
  } catch {
    return { source: MS_LABEL, bars: [], note: "" };
  }
}
/** The newest stored close of each listing asked for (the listing universe's "end-of-day price"). */
export async function marketstackLatest(sql: Sql, symbols: readonly string[], opts: { research?: boolean } = {}): Promise<Loaded<{ symbol: string; day: string; close: number; volume: number | null }>> {
  const want = [...new Set(symbols.map(toMs))].slice(0, 2000);
  return loaded(await shownFor(sql, "close"), opts.research, async () => (await sql<{ symbol: string; day: string; close: number; volume: number | null }>`select distinct on (symbol) symbol, day::text as day, close, volume from marketstack_eod where symbol = any(${want}::text[]) order by symbol, day desc`).map((r) => ({ symbol: r.symbol, day: String(r.day).slice(0, 10), close: Number(r.close), volume: r.volume == null ? null : Number(r.volume) })));
}
/** One listing's dividends, newest first: the one loader the Dividends tab calls. */
export async function marketstackDividends(sql: Sql, symbol: string, opts: { research?: boolean } = {}): Promise<Loaded<{ exDay: string; amount: number; payDay: string | null; recordDay: string | null; declaredDay: string | null; frequency: string | null }>> {
  const sym = toMs(symbol);
  return loaded(await shownFor(sql, "dividend"), opts.research, async () => (await sql<{ ex_day: string; amount: number; pay_day: string | null; record_day: string | null; declared_day: string | null; frequency: string | null }>`select ex_day::text as ex_day, amount, pay_day::text as pay_day, record_day::text as record_day, declared_day::text as declared_day, frequency from marketstack_dividends_once where symbol = ${sym} and repeat_of is null order by ex_day desc`).map((r) => ({ exDay: String(r.ex_day).slice(0, 10), amount: Number(r.amount), payDay: r.pay_day?.slice(0, 10) ?? null, recordDay: r.record_day?.slice(0, 10) ?? null, declaredDay: r.declared_day?.slice(0, 10) ?? null, frequency: r.frequency })));
}
/** One listing's splits, newest first, beside feeds4's own (price_adjustments) for a cross-check. */
export async function marketstackSplits(sql: Sql, symbol: string, opts: { research?: boolean } = {}): Promise<Loaded<{ day: string; factor: number; ratio: string }>> {
  const sym = toMs(symbol);
  return loaded(await shownFor(sql, "split"), opts.research, async () => (await sql<{ day: string; factor: number; ratio: string }>`select day::text as day, factor, ratio from marketstack_splits where symbol = ${sym} order by day desc`).map((r) => ({ day: String(r.day).slice(0, 10), factor: Number(r.factor), ratio: r.ratio })));
}
/** The newest stored body of a later tab's store: kind 'index', 'bond', 'commodity', 'commodity-history' or 'etf-holdings'. Research until its tab has a comparison of its own. */
export async function marketstackMisc(sql: Sql, kind: string, id: string): Promise<{ source: string; shown: boolean; why: string; day: string | null; body: unknown }> {
  const [row] = await sql<{ day: string; body: unknown }>`select day::text as day, body from marketstack_misc where kind = ${kind} and id = ${id} order by day desc limit 1`.catch(() => []);
  // Owner 2026-12-14: shown, labelled, though no second source has been compared with it.
  return { source: MS_UNCHECKED, shown: true, why: "not compared with a second source yet", day: row ? String(row.day).slice(0, 10) : null, body: row ? asJson<unknown>(row.body) : null };
}
/**
 * The price check's third source for a US stock when the market is closed: Marketstack's stored close for the last
 * finished session. Null unless closes have passed the comparison and the row is that session's.
 */
export async function marketstackClosePrint(sql: Sql, symbol: string, now: number = Date.now()): Promise<{ source: string; price: number; asOf: number | null; readAt: number } | null> {
  try {
    const g = await shownFor(sql, "close");
    if (!g.shown || !g.checked) return null;
    const session = lastClosedSession(now);
    const [row] = await sql<{ close: number; read_at: string }>`select close, read_at::text as read_at from marketstack_eod where symbol = ${toMs(symbol)} and day = ${session}::date`;
    if (!row) return null;
    // The session's close in New York time (16:00, or 13:00 on a half day), daylight saving included.
    const close = closeMinuteOf(session);
    const asOf = [17, 18, 20, 21].map((h) => Date.parse(`${session}T${h}:00:00Z`)).find((t) => newYorkNow(t).minute === close) ?? Date.parse(`${session}T21:00:00Z`);
    return { source: "Marketstack (end of day)", price: Number(row.close), asOf, readAt: Date.parse(row.read_at) || now };
  } catch {
    return null;
  }
}
