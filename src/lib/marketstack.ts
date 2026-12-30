// Marketstack on the owner's paid plan (marketstack2 round, 2026-12-09; owner: "I'm on the 49.99 plan"). Pure: the
// plan table, the budget, the request addresses (never with a key), the parsers, the accuracy comparison and the
// display gate. marketstack.server.ts makes the requests and keeps the store. Terms, quoted: research/marketstack-terms.md.
//
// THE ONE RULE THAT MATTERS MOST. The plan allows 100,000 requests a month and bills every request past that
// (about $0.002 each), so the site stops at HARD_STOP = 97,000 (marketstack3, 2026-12-14; owner: "Use all of
// marketstack dude come on"; was 80,000), counted in the database BEFORE each request (api_quota id "marketstack",
// window month), and also stops when Marketstack's own count (its billing month) reaches 97% of the plan. Nothing in
// this file or the server file can raise that number: a plan setting only ever lowers the cap (capsFor takes the
// smaller of 97% of the plan and HARD_STOP).
//
// PACE. A day's cap is what is left of the month's stop spread over the days left (dayCapFor): an under-spent start
// of the month is caught up, never with less than 3,333 a day and never past the stop.
//
// WHAT A REQUEST COSTS. Marketstack's v1 documentation says of the `symbols` parameter: "Each symbol consumes one API
// request. Maximum: 100 symbols", and its v2 definition says "ETF API endpoints apply a call-count multiplier of 20
// toward your usage quota". The v2 pages do not repeat the per-symbol line, so the site counts the dearer reading
// (cost model "symbol": a request for 100 symbols is counted as 100) until the probe or the owner's dashboard shows a
// request is one whatever it carries; then /api/jobs?marketstack=cost&name=request switches the count, and the
// budget (planBudget) re-sizes itself: every US listing each session becomes affordable.
//
// DISPLAY. A Marketstack figure is shown only when (1) the display switch is "on" (the terms reading allows figures
// and charts on the site's own pages, never a bulk download), and (2) the accuracy comparison has passed for that
// field (closes, splits, dividends: compareTicker, judge). Until then every loader answers "not shown" with the reason.

import { splitsOf, trustedCloses, type Trusted } from "./sig24/trusted.ts";
export const MS_HOST = "api.marketstack.com";
export const MS_BASE = `https://${MS_HOST}/v2`;
/** The label every shown figure carries. */
export const MS_LABEL = "Marketstack, end of day";
/** The label of a Marketstack figure whose comparison with Yahoo has not been finished (owner 2026-12-14: show it now). */
export const MS_UNCHECKED = "Marketstack, not yet cross-checked";
export const MS_KEY_NAMES = ["MARKETSTACK_API_KEY", "MARKETSTACK_ACCESS_KEY", "MARKETSTACK_DATA"] as const;

/** The key under any of its names (any case). Null when none is set or the value could not be a key. Never logged. */
export function findMarketstackKey(env: Record<string, string | undefined>): string | null {
  const want = new Set(MS_KEY_NAMES.map((n) => n.toLowerCase()));
  for (const [name, value] of Object.entries(env)) {
    if (!want.has(name.toLowerCase())) continue;
    const v = (value ?? "").trim();
    if (v.length >= 8 && !/\s/.test(v)) return v;
  }
  return null;
}
/** Names only: nothing about the value (not its length, not a character). */
export function keyLine(env: Record<string, string | undefined>): { found: boolean; lookedFor: readonly string[]; text: string } {
  const found = findMarketstackKey(env) != null;
  return { found, lookedFor: MS_KEY_NAMES, text: `key found: ${found ? "yes" : "no"}; looked for ${MS_KEY_NAMES.join(", ")}` };
}

// ------------------------------------------------------------------ the licence reading (research/marketstack-terms.md)
export const MS_LICENCE = {
  plan: "Professional ($49.99 a month)",
  commercialUse: true,
  /** Figures and charts on the site's own pages. */
  display: true,
  /** No download, CSV or API of Marketstack rows: the agreement grants use, and nowhere grants passing the data on. */
  redistribute: false,
  attributionRequired: false,
  line: "Professional plan: \"Commercial Use\" (pricing page); the documentation says the API is for \"financial applications, market dashboards\" and \"any platform, application, or website\". The subscription agreement grants a right \"to access and use\" and has no clause on showing, storing or crediting the data, and none that grants passing it on: figures and charts are shown with the source named; no bulk download is offered.",
} as const;

// ------------------------------------------------------------------ plans and caps
export type PlanId = "free" | "basic" | "professional" | "business";
export type Plan = { name: string; price: string; perMonth: number; overage: number | null; historyYears: number; intraday: boolean; realtime: boolean; commodities: boolean; indexBondEtf: boolean; edgar: boolean };
/** As listed on marketstack.com/pricing, read 2026-12-09. */
export const PLANS: Readonly<Record<PlanId, Plan>> = {
  free: { name: "Free", price: "$0", perMonth: 100, overage: null, historyYears: 1, intraday: false, realtime: false, commodities: false, indexBondEtf: false, edgar: false },
  basic: { name: "Basic", price: "$9.99", perMonth: 10_000, overage: 0.003996, historyYears: 10, intraday: true, realtime: false, commodities: false, indexBondEtf: true, edgar: false },
  professional: { name: "Professional", price: "$49.99", perMonth: 100_000, overage: 0.0019996, historyYears: 15, intraday: true, realtime: true, commodities: true, indexBondEtf: true, edgar: false },
  business: { name: "Business", price: "$149.99", perMonth: 500_000, overage: 0.00119992, historyYears: 15, intraday: true, realtime: true, commodities: true, indexBondEtf: true, edgar: true },
};
export const DEFAULT_PLAN: PlanId = "professional";
/** The owner's rule: never past this in a month, whatever plan is set (3% short of the Professional plan's 100,000). */
export const HARD_STOP = 97_000;
/** The share of the plan the site may use, on its own count and on Marketstack's (billing-month) count. */
export const STOP_SHARE = 0.97;
/** The fewest a day's cap may be (a thirtieth of the plan): the pace never starves a day. */
export const DAY_FLOOR = 3_333;
/**
 * Requests (not units) in one UTC minute. The provider allows 5 a second (x-ratelimit-limit-second: 5); the step asks
 * at most one every 350 ms (under 3 a second), so 150 a minute leaves room and a run is sized from its time.
 */
export const PER_MINUTE = 150;
export const REQUEST_GAP_MS = 350;
/** A pass's request ceiling from the time it has: the minute's cap over that time (never fewer than one). */
export const requestsFor = (ms: number): number => Math.max(1, Math.floor((Math.max(0, ms) / 60_000) * PER_MINUTE));
export type Caps = { perMonth: number; perDay: number; perMinute: number };
export const planOf = (plan: string | null | undefined): PlanId => (plan && plan in PLANS ? (plan as PlanId) : DEFAULT_PLAN);
export function capsFor(plan: string | null | undefined): Caps {
  const p = PLANS[planOf(plan)];
  const perMonth = Math.min(HARD_STOP, Math.floor(p.perMonth * STOP_SHARE));
  return { perMonth, perDay: Math.max(1, Math.min(perMonth, Math.floor(p.perMonth / 30))), perMinute: PER_MINUTE };
}

// ------------------------------------------------------------------ what a request costs
export type CostModel = "symbol" | "request";
export type Endpoint = "eod" | "splits" | "dividends" | "tickerslist" | "exchanges" | "indexlist" | "indexinfo" | "bondlist" | "bond" | "commodities" | "commoditieshistory" | "etflist" | "etfholdings" | "stockprice" | "intraday" | "edgar" | "currencies" | "timezones" | "tickerinfo";
export const ETF_MULTIPLIER = 20;
export const MAX_SYMBOLS = 100;
export const MAX_ROWS = 1000;
/** Quota units one request is counted as. Never less than 1. */
export function unitsFor(endpoint: Endpoint, symbols: number, model: CostModel): number {
  if (endpoint === "etflist" || endpoint === "etfholdings") return ETF_MULTIPLIER;
  const n = Math.max(1, Math.floor(symbols) || 1);
  if (endpoint === "eod" || endpoint === "splits" || endpoint === "dividends" || endpoint === "intraday") return model === "symbol" ? n : 1;
  return 1;
}

/** Days of the UTC month from `now`'s day to the month's last, both counted. */
export function daysLeftInMonth(now: number): number {
  const d = new Date(now);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return last - d.getUTCDate() + 1;
}
/**
 * Today's cap: what is left of the month's stop when today began, spread evenly over the days left (today counted), so
 * a month whose first half was under-spent catches up. Never under the floor (3,333, or a 29th of the stop for a
 * smaller plan), never past what is left of the stop. `providerLeft`: Marketstack's own remaining count (its billing
 * month) less the 3% margin, when it has reported this month; the smaller of the two is spread.
 */
export function dayCapFor(a: { cap: number; usedBeforeToday: number; now: number; providerLeft?: number | null }): number {
  const left = Math.max(0, Math.floor(a.cap - a.usedBeforeToday));
  const spread = a.providerLeft != null && Number.isFinite(a.providerLeft) ? Math.max(0, Math.min(left, Math.floor(a.providerLeft))) : left;
  const floor = Math.min(DAY_FLOOR, Math.floor(a.cap / 29));
  return Math.min(left, Math.max(floor, Math.ceil(spread / daysLeftInMonth(a.now))));
}

// ------------------------------------------------------------------ the month's budget, lane by lane
export type LaneId = "directory" | "daily" | "catchup" | "history" | "misc" | "probe" | "live" | "realtime";
export const LANES: readonly LaneId[] = ["directory", "daily", "catchup", "history", "misc", "probe", "live", "realtime"];
export const SESSIONS_A_MONTH = 22;
/** One ticker's 15 years: about 3,780 sessions at 1,000 rows a page is 4 requests, plus one each for splits and dividends. */
export const HISTORY_UNITS = 6;
export type Budget = {
  cap: number;
  model: CostModel;
  lanes: Record<LaneId, number>;
  /** Names whose close is asked for after every session (most traded first), and how often the rest come round. */
  dailyNames: number;
  catchupNames: number;
  catchupEverySessions: number | null;
  historyTickersAMonth: number;
  /** "backfill" while more history is waiting than the small lane could read in a month; "steady" after. */
  phase: "backfill" | "steady";
  reserve: number;
  text: string;
  /** One plain sentence: how many US listings get every session's close, and how often the rest come round. */
  plain: string;
};
/**
 * How the month's cap is spent. `us`: US listings in the queue; `world`: foreign listings (always daily).
 * Cost model "symbol": the daily lane buys cap*0.41/22 names a session and the rest of the US list comes round every
 * N sessions inside 31% of the cap. Cost model "request": every listing every session costs us/100 requests a day.
 */
export const SHARES = {
  /**
   * While the 15-year history is being fetched (marketstack3: history first, done in weeks): the most traded names'
   * closes and a rotation of the listings no free source prices; history takes everything else (about 64% of the
   * stop). stocks6 (owner 2026-12-14, "all of those tickers aren't showing"): the rotation's share went from 4% (194 a
   * day: each listing about once every 113 sessions once the whole universe is in the work list) to 20%.
   */
  backfill: { daily: 0.12, catchup: 0.2, history: null },
  /** After: the history lane only reads new listings, and everything else goes to fresher closes (the rest of the list in rotation). */
  steady: { daily: 0.58, catchup: null, history: 0.02 },
} as const;
export const DIRECTORY_SHARE = 0.01;
export const MISC_SHARE = 0.03;
/**
 * The plan's real-time and intraday parts (stocks6, 2026-12-14; owner: "We have all of market stack correct?"): the
 * latest price on a stock's page and the 15-minute bars of its 1-day chart where Yahoo's are missing. Asked only when a
 * page is opened, each kept ten minutes for every viewer; 2% of the stop (1,940 a month, 97 a day).
 */
export const LIVE_SHARE = 0.04;
/**
 * marketstack2 round 2 (owner 2026-12-19: "we need real time data and we should be including all data from marketstack
 * api"): the plan's finest intraday bar (1 minute; "Real-Time Updates" are on the Professional plan) for the owner's
 * starred stocks, every BUY row and the stocks Today's board names, read in ONE request per collector pass while the
 * market is open. 12% of the stop (11,640 a month). A pass asks for at most 80% of the lane's even share of the month
 * (rtPerPass), so the lane keeps 20% headroom. The share comes out of the history lane while the history is fetched.
 * The live lane (pages' own reads) went from 2% to 4% for the Stocks tab's every-listing pages.
 */
export const REALTIME_SHARE = 0.12;
/** Collector passes in a regular session (09:30 to 16:00 New York, one a half hour). */
export const RT_PASSES_A_SESSION = 13;
/** The share of the realtime lane a month's passes are planned to spend: 20% is kept as headroom. */
export const RT_PLANNED = 0.8;
/** How many symbols one realtime pass asks for (one request, one unit a symbol), never more than one request holds. */
export const rtPerPass = (laneMonth: number): number => Math.max(0, Math.min(MAX_SYMBOLS, Math.floor((laneMonth * RT_PLANNED) / (RT_PASSES_A_SESSION * SESSIONS_A_MONTH))));
export function planBudget(plan: string | null | undefined, model: CostModel, counts: { us: number; world: number; histTodo?: number | null; rotate?: number | null }): Budget {
  const cap = capsFor(plan).perMonth;
  const us = Math.max(0, Math.floor(counts.us));
  const world = Math.max(0, Math.floor(counts.world));
  const lanes: Record<LaneId, number> = { directory: Math.floor(cap * DIRECTORY_SHARE), misc: Math.floor(cap * MISC_SHARE), probe: Math.min(16, cap), live: Math.floor(cap * LIVE_SHARE), realtime: Math.floor(cap * REALTIME_SHARE), daily: 0, catchup: 0, history: 0 };
  let dailyNames: number;
  let catchupNames = 0;
  let every: number | null = null;
  // Per-symbol counting is settled (2026-12-12: 83 symbols took 83 from the provider's own count), so the lanes are
  // sized for it in two phases. Not yet counted (null) is read as "still to fetch".
  const steadyHistory = Math.floor((cap * SHARES.steady.history) / HISTORY_UNITS);
  const fixed = lanes.directory + lanes.misc + lanes.probe + lanes.live + lanes.realtime;
  const phase: "backfill" | "steady" = counts.histTodo == null || counts.histTodo > steadyHistory ? "backfill" : "steady";
  const share = SHARES[phase];
  if (model === "request") {
    lanes.daily = Math.min(Math.floor(cap * 0.41), Math.ceil((us + world) / MAX_SYMBOLS) * SESSIONS_A_MONTH + SESSIONS_A_MONTH);
    dailyNames = Math.min(us, Math.floor(lanes.daily / SESSIONS_A_MONTH) * MAX_SYMBOLS - world);
    dailyNames = Math.max(0, dailyNames);
    lanes.history = Math.max(0, Math.min(Math.floor(cap * 0.5), cap - fixed - lanes.daily));
  } else {
    lanes.daily = Math.floor(cap * share.daily);
    dailyNames = Math.max(0, Math.min(us, Math.floor(lanes.daily / SESSIONS_A_MONTH) - world));
    // With the whole universe (marketstack3 b) the rotation asks only for listings no free source prices each day.
    const rotating = counts.rotate != null;
    catchupNames = rotating ? Math.max(0, Math.floor(counts.rotate ?? 0)) : us - dailyNames;
    // The lane marked null takes what the others leave, so the whole stop is planned for.
    if (phase === "backfill") {
      lanes.catchup = catchupNames ? Math.floor(cap * SHARES.backfill.catchup) : 0;
      lanes.history = Math.max(0, cap - fixed - lanes.daily - lanes.catchup);
    } else {
      lanes.history = Math.floor(cap * SHARES.steady.history);
      lanes.catchup = catchupNames ? Math.max(0, cap - fixed - lanes.daily - lanes.history) : 0;
    }
    // Each name costs one unit a refresh; N sessions between refreshes needs catchupNames * 22 / N units a month.
    every = catchupNames ? Math.max(1, Math.ceil((catchupNames * SESSIONS_A_MONTH) / Math.max(1, lanes.catchup))) : null;
  }
  const spent = LANES.reduce((a, l) => a + lanes[l], 0);
  const reserve = Math.max(0, cap - spent);
  const historyTickersAMonth = Math.floor(lanes.history / (model === "symbol" ? HISTORY_UNITS : HISTORY_UNITS));
  const n = (x: number) => x.toLocaleString("en-US");
  const todo = counts.histTodo;
  const months = todo != null && historyTickersAMonth > 0 ? Math.ceil(todo / historyTickersAMonth) : null;
  const plain =
    model === "symbol"
      ? !us
        ? "The work list is not built yet, so no US listing is updated."
        : catchupNames
          ? `${n(dailyNames)} of ${n(us)} US listings (the most traded) and all ${world} foreign listings get a new end-of-day price after every session; ${counts.rotate != null ? `the ${n(catchupNames)} listings no free source prices each day (US OTC and foreign) are updated in rotation` : `the other ${n(catchupNames)} US listings are updated in rotation`}, each about once every ${every} sessions` +
            (phase === "backfill" ? `. That is the split while the 15-year history is still being fetched (${todo == null ? "not counted yet" : `${n(todo)} tickers to go, about ${months} month${months === 1 ? "" : "s"} at ${n(historyTickersAMonth)} a month`}); once it is done the daily group grows to about ${n(Math.max(0, Math.min(us, Math.floor((cap * SHARES.steady.daily) / SESSIONS_A_MONTH) - world)))}.` : ".")
          : `All ${n(us)} US listings and all ${world} foreign listings get a new end-of-day price after every session.`
      : `All ${n(us)} US listings and ${world} foreign listings get a new end-of-day price after every session.`;
  const text =
    `The site stops at ${cap.toLocaleString("en-US")} a month (the plan allows ${PLANS[planOf(plan)].perMonth.toLocaleString("en-US")}; past that each request is billed). ` +
    (model === "symbol"
      ? `Counted one per symbol asked for: ${dailyNames.toLocaleString("en-US")} US names and ${world} foreign listings after every session (${lanes.daily.toLocaleString("en-US")}), the other ${catchupNames.toLocaleString("en-US")} US listings every ${every ?? 0} sessions (${lanes.catchup.toLocaleString("en-US")}), `
      : `Counted one per request: all ${us.toLocaleString("en-US")} US listings and ${world} foreign listings after every session (${lanes.daily.toLocaleString("en-US")}), `) +
    `15-year history for ${historyTickersAMonth.toLocaleString("en-US")} tickers a month (${lanes.history.toLocaleString("en-US")}), the directory ${lanes.directory.toLocaleString("en-US")}, indexes, bonds, commodities and fund holdings ${lanes.misc.toLocaleString("en-US")}, 1-minute prices for starred stocks, BUY rows and Today's board ${lanes.realtime.toLocaleString("en-US")} (${rtPerPass(lanes.realtime)} stocks a half hour while the market is open), pages' own latest-price reads ${lanes.live.toLocaleString("en-US")}, ${reserve.toLocaleString("en-US")} left unspent.`;
  return { cap, model, lanes, dailyNames, catchupNames, catchupEverySessions: every, historyTickersAMonth, phase, reserve, text, plain };
}
/** A lane's share of one day: a twentieth of its month (so a month's lane cannot be spent in a day by a fault). */
export const laneDayCap = (laneMonth: number): number => Math.max(1, Math.ceil(laneMonth / 20));
/**
 * A lane's cap for today. History while it is being fetched may take the whole of today's cap (it runs after the
 * closes and the later tabs' stores in each pass, so it takes what they leave); the directory is read once a month and
 * may finish in a day; the probe's month is its day. Every other lane keeps a twentieth of its month.
 */
export const laneDayFor = (lane: LaneId, laneMonth: number, phase: Budget["phase"], dayCap: number): number =>
  (lane === "history" && phase === "backfill") || lane === "directory" ? Math.max(1, Math.min(laneMonth, dayCap)) : lane === "probe" ? laneMonth : laneDayCap(laneMonth);

/**
 * pipeline13 (2026-12-22, owner: "We must ensure no staleness"): the lanes whose share of today history may not take.
 * Read 15:30 UTC on 12-22: today's cap of 5,197 was spent by about 05:15 UTC, almost all by history (it may take the
 * whole day while it is fetched, laneDayFor), which runs overnight before the closes are due (six hours after the
 * close). So the closes of the most-traded names waited ("end of day 2026-12-21: 0 most-traded ... asked; waits:
 * today's cap of 5,197 is reached") and the 1-minute pass made 0 requests all month (realtime 0 of 11,640). Nothing in
 * the allocation changes: each lane keeps the share planBudget gives it; history only waits for what those lanes have
 * still to spend today. The realtime share is kept on a session day until the close; from 22:00 UTC nothing is kept,
 * so whatever the day's lanes left is still spent by history before the day ends.
 */
export const KEPT_FROM_HISTORY: readonly LaneId[] = ["daily", "catchup", "misc", "live", "realtime"];
export const RELEASE_HOUR_UTC = 22;
export function historyDayFor(a: { laneMonth: number; dayCap: number; lanes: Record<LaneId, number>; usedToday: Partial<Record<LaneId, number>>; usedTodayAll: number; sessionDay: boolean; hourUtc: number }): { day: number; kept: number } {
  const used = (l: LaneId) => Math.max(0, Math.floor(a.usedToday[l] ?? 0));
  const kept = a.hourUtc >= RELEASE_HOUR_UTC ? 0 : KEPT_FROM_HISTORY.reduce((sum, l) => {
    if (l === "realtime" && (!a.sessionDay || a.hourUtc >= 21)) return sum;
    return sum + Math.max(0, laneDayCap(a.lanes[l] ?? 0) - used(l));
  }, 0);
  const others = Math.max(0, a.usedTodayAll - used("history"));
  return { day: Math.max(0, Math.min(a.laneMonth, a.dayCap - others - kept)), kept };
}

/**
 * 2026-12-30 (owner: "Use everything it has all of it"): history's month near the month's end. Its share of the month
 * was spent by 12-30 with 19,291 requests of the stop left, most of which no other lane could use in two days. In the
 * last days, history may also take what the other lanes cannot spend: each keeps its daily share for every day left.
 * No other share changes, and the month's stop and each day's cap still bind.
 */
export const LEFTOVER_DAYS = 5;
export function historyMonthFor(a: { cap: number; lanes: Record<LaneId, number>; usedMonth: Partial<Record<LaneId, number>>; usedMonthAll: number; daysLeft: number }): number {
  if (a.daysLeft > LEFTOVER_DAYS) return a.lanes.history;
  const used = (l: LaneId) => Math.max(0, Math.floor(a.usedMonth[l] ?? 0));
  const owed = LANES.reduce((sum, l) => (l === "history" ? sum : sum + Math.min(Math.max(0, a.lanes[l] - used(l)), laneDayCap(a.lanes[l]) * a.daysLeft)), 0);
  return Math.max(a.lanes.history, used("history") + Math.max(0, a.cap - a.usedMonthAll - owed));
}

/** Today's and the month's use against the stop, where the month ends, and when the history is done. */
export type Pace = { usedToday: number; dayCap: number; usedMonth: number; stop: number; daysLeft: number; projected: number; projectedAtPace: number; historyDone: number; historyOf: number; historyTickersADay: number; historyDays: number | null; historyDay: string | null; onCourse: boolean; text: string };
export function paceOf(a: { now: number; usedMonth: number; usedToday: number; budget: Budget; history: { stored: number; empty: number; failed: number; todo: number | null }; providerLeft?: number | null; /** Today's cap as the server set it (todayCap); else computed here. */ dayCap?: number }): Pace {
  const stop = a.budget.cap;
  const daysLeft = daysLeftInMonth(a.now);
  const before = Math.max(0, a.usedMonth - a.usedToday);
  const dayCap = a.dayCap ?? dayCapFor({ cap: stop, usedBeforeToday: before, now: a.now, providerLeft: a.providerLeft });
  // If every day's cap is spent (the plan), and at the pace of the days so far (what has happened).
  const projected = Math.min(stop, before + dayCap * daysLeft);
  const d = new Date(a.now);
  const daysIn = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const elapsed = Math.max(1, d.getUTCDate() - 1 + (d.getUTCHours() * 60 + d.getUTCMinutes()) / 1440);
  const projectedAtPace = Math.min(stop, Math.round((a.usedMonth / elapsed) * daysIn));
  const done = a.history.stored + a.history.empty + a.history.failed;
  const todo = a.history.todo;
  const of = done + Math.max(0, todo ?? 0);
  const share = a.budget.phase === "backfill" ? a.budget.lanes.history / Math.max(1, stop) : 0;
  const perDay = Math.floor((dayCap * share) / HISTORY_UNITS);
  const days = todo == null ? null : todo === 0 ? 0 : perDay > 0 ? Math.ceil(todo / perDay) : null;
  const day = days == null ? null : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + days)).toISOString().slice(0, 10);
  const n = (x: number) => x.toLocaleString("en-US");
  const today = todayCourse(a.usedToday, dayCap, a.now);
  const text =
    `Marketstack: ${n(a.usedToday)} of ${n(dayCap)} used today, ${n(a.usedMonth)} of ${n(stop)} this month (the site's stop). ${today.text} ` +
    `If each day's cap is spent the month ends at about ${n(projected)}; at the pace so far, about ${n(projectedAtPace)}. ` +
    (todo == null ? "15-year history: not counted yet." : todo === 0 ? `15-year history: all ${n(of)} listings read.` : `15-year history: ${n(done)} of ${n(of)} listings read; at about ${n(perDay)} a day the rest take ${days ?? "an unknown number of"} day${days === 1 ? "" : "s"}${day ? ` (about ${day})` : ""}.`);
  return { usedToday: a.usedToday, dayCap, usedMonth: a.usedMonth, stop, daysLeft, projected, projectedAtPace, historyDone: done, historyOf: of, historyTickersADay: perDay, historyDays: days, historyDay: day, onCourse: today.onCourse, text };
}
/**
 * Whether today's cap is being spent (stocks6; owner 12-14: "We have all of market stack correct?", 8,398 of 97,000 used
 * by the 14th). On course when today's use is at least the share of the UTC day gone, less two hours' slack (a pass runs
 * every half hour), or the cap is spent.
 */
export function todayCourse(usedToday: number, dayCap: number, now: number): { onCourse: boolean; text: string } {
  const d = new Date(now);
  const gone = (d.getUTCHours() * 60 + d.getUTCMinutes()) / 1440;
  const spent = dayCap > 0 ? usedToday / dayCap : 1;
  const pct = (x: number) => `${Math.round(100 * x)}%`;
  if (spent >= 1) return { onCourse: true, text: "Today's cap is spent." };
  const onCourse = spent >= gone - 2 / 24;
  return { onCourse, text: `Today: ${pct(spent)} of the cap spent with ${pct(gone)} of the UTC day gone (${onCourse ? "on course to spend it" : "behind: the passes are not running often enough to spend it"}).` };
}

/**
 * What a refusal means, from its status and body (fix of 2026-12-12: the first live run read every 403 as "not on
 * this plan"). Marketstack's documented error codes: 403 function_access_restricted (and https_access_restricted) is
 * ONE endpoint the plan does not include; 429 rate_limit_reached is its five-a-second pace; 429 too_many_requests
 * (usage_limit_reached) is the month's quota; 401 is the key. A 403 or 429 whose body does not say so (a firewall's
 * page, a challenge) is a refusal of the reader: nothing is written down about the endpoint and the step rests a day.
 */
export type Refusal = { kind: "plan" | "pace" | "month" | "key" | "refused"; code: string | null };
export function refusalOf(status: number, body: string): Refusal {
  let code: string | null = null;
  try {
    const e = (JSON.parse(body) as { error?: { code?: unknown; type?: unknown } } | null)?.error;
    code = typeof e?.code === "string" ? e.code : typeof e?.type === "string" ? e.type : null;
  } catch {
    code = null;
  }
  const c = (code ?? "").toLowerCase().slice(0, 60);
  if (status === 401) return { kind: "key", code: c || null };
  if (status === 403 && /access_restricted/.test(c)) return { kind: "plan", code: c };
  if (status === 429 && /rate_limit/.test(c)) return { kind: "pace", code: c };
  if (status === 429 && /too_many_requests|usage_limit|quota/.test(c)) return { kind: "month", code: c };
  return { kind: "refused", code: c || null };
}

/**
 * Which way the provider counts, from its own x-quota-remaining before and after ONE request for several symbols:
 * a drop of 1 is "request", a drop equal to the symbols is "symbol", anything else says nothing (another program
 * used the key in between).
 */
export function costFromDrop(symbols: number, drop: number): CostModel | null {
  if (!(symbols >= 2) || !Number.isFinite(drop)) return null;
  return drop === 1 ? "request" : drop === symbols ? "symbol" : null;
}
export type CostEvidence = { at: string; symbols: number; drop: number; says: CostModel | null };
/** The count the evidence supports: one "symbol" reading is enough to count the dear way; the cheap way needs two agreeing readings and none against. */
export function settleCost(evidence: readonly CostEvidence[]): CostModel | null {
  const said = evidence.slice(-6).map((e) => e.says).filter((x): x is CostModel => x != null);
  if (said.includes("symbol")) return "symbol";
  return said.filter((x) => x === "request").length >= 2 ? "request" : null;
}

/** A provider's own count from its answer headers, when it sends one (names differ by gateway: matched loosely). */
export function usageFromHeaders(headers: { forEach: (fn: (value: string, key: string) => void) => void }): { limit: number | null; remaining: number | null; seen: Record<string, string> } {
  let limit: number | null = null;
  let remaining: number | null = null;
  const seen: Record<string, string> = {};
  headers.forEach((value, key) => {
    const k = key.toLowerCase();
    if (!/rate|limit|remaining|quota|retry-after/.test(k)) return;
    seen[k] = String(value).slice(0, 80);
    const n = Number(value);
    if (!Number.isFinite(n) || !/month|quota/.test(k)) return;
    if (/remaining/.test(k)) remaining = n;
    else if (/limit/.test(k)) limit = n;
  });
  return { limit, remaining, seen };
}

// ------------------------------------------------------------------ symbols
/** The site's symbol in Marketstack's form: upper case, class shares with a dot ("BRK-B" and "BRK/B" are "BRK.B"). */
export const toMs = (symbol: string): string => String(symbol ?? "").trim().toUpperCase().replace(/[-/ ]+/g, ".");
/**
 * How a listing is ASKED for (fix of 2026-12-12, from Marketstack's own published ticker lists, read that day:
 * supported_tickers_2.csv and v2_eod_tickers_finnworlds_tiingo.xlsx). Version 2 does not spell a foreign listing
 * "SYMBOL.MIC" as version 1 did: 34,662 of London's 36,628 tickers end ".L", Frankfurt's Xetra ".DE", Paris ".PA",
 * Tokyo ".T", and so on; only 10 of the site's 60 foreign listings exist at all in the old form. A US class share,
 * preferred or warrant is spelled with a hyphen ("BRK-B", "BAC-PQ"): 11,099 US tickers carry one and none a dot.
 * The first form is the one asked; the others are tried, one request each, only when the first has no rows.
 */
export const WORLD_SUFFIX: Readonly<Record<string, string>> = {
  XLON: "L", XETRA: "DE", XETR: "DE", XPAR: "PA", XAMS: "AS", XSWX: "SW", XTKS: "T", XJPX: "T", XHKG: "HK", XKRX: "KS", XTAI: "TW",
  XNSE: "NS", XASX: "AX", XTSE: "TO", XCSE: "CO", XOSL: "OL", XSTO: "ST", XMAD: "MC", XMIL: "MI",
};
export function askForms(symbol: string, scope: string): string[] {
  const s = String(symbol ?? "").trim().toUpperCase();
  if (scope === "world") {
    const i = s.lastIndexOf(".");
    const suffix = i > 0 ? WORLD_SUFFIX[s.slice(i + 1)] : undefined;
    return suffix ? [`${s.slice(0, i)}.${suffix}`, s] : [s];
  }
  const hyphen = s.replace(/\./g, "-");
  return hyphen === s ? [s] : [hyphen, s];
}
/** A request's address without the host: what a note or the health page may show (the key is never part of it). */
export const shapeOf = (url: string): string => (url.startsWith(MS_BASE) ? url.slice(MS_BASE.length) : url).replace(/access_key=[^&]*/gi, "access_key=…").slice(0, 200);
/** The error code in an answer's body, when it has one ({"error":{"code":"validation_error"}}). */
export function errorCodeOf(body: string): string | null {
  try {
    const e = (JSON.parse(body) as { error?: { code?: unknown; type?: unknown } } | null)?.error;
    return typeof e?.code === "string" ? e.code.slice(0, 60) : typeof e?.type === "string" ? e.type.slice(0, 60) : null;
  } catch {
    return null;
  }
}
export const cleanSymbol = (s: string): string | null => (/^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(s) ? s : null);
/** US venues by MIC as Marketstack names them (the EOD endpoint's own list: NASDAQ, NYSE, NYSE ARCA, BATS, PINK, OTCQB). */
export const US_MICS: ReadonlySet<string> = new Set(["XNAS", "XNYS", "ARCX", "XASE", "BATS", "IEXG", "OTCM", "PINX", "OTCB", "OTCQ", "PINC", "PSGM", "EXPM", "XNGS", "XNCM", "XNMS", "OOTC"]);

// ------------------------------------------------------------------ request addresses (the key is added by the server, last)
const q = (params: Record<string, string | number | null | undefined>) =>
  Object.entries(params)
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join("&");
const syms = (symbols: readonly string[]) => symbols.map((s) => encodeURIComponent(s)).join(",");
export const urls = {
  eod: (symbols: readonly string[], from: string | null, to: string | null, offset = 0, sort: "ASC" | "DESC" = "DESC") => `${MS_BASE}/eod?symbols=${syms(symbols)}&${q({ date_from: from, date_to: to, limit: MAX_ROWS, offset, sort })}`,
  splits: (symbol: string, from?: string) => `${MS_BASE}/splits?symbols=${syms([symbol])}&${q({ date_from: from, limit: MAX_ROWS })}`,
  dividends: (symbol: string, from?: string) => `${MS_BASE}/dividends?symbols=${syms([symbol])}&${q({ date_from: from, limit: MAX_ROWS })}`,
  /** Declared dividends dated ahead for up to MAX_SYMBOLS payers in one request (catalysts6: the Catalysts calendar). */
  dividendsAhead: (symbols: readonly string[], from: string, to: string) => `${MS_BASE}/dividends?symbols=${syms(symbols.slice(0, MAX_SYMBOLS))}&${q({ date_from: from, date_to: to, limit: MAX_ROWS })}`,
  tickers: (offset: number) => `${MS_BASE}/tickerslist?${q({ limit: MAX_ROWS, offset })}`,
  exchanges: (offset: number) => `${MS_BASE}/exchanges?${q({ limit: MAX_ROWS, offset })}`,
  indexList: () => `${MS_BASE}/indexlist?${q({ limit: MAX_ROWS })}`,
  indexInfo: (index: string) => `${MS_BASE}/indexinfo?${q({ index })}`,
  bondList: () => `${MS_BASE}/bondlist?${q({ limit: MAX_ROWS })}`,
  bond: (country: string) => `${MS_BASE}/bond?${q({ country })}`,
  commodity: (name: string) => `${MS_BASE}/commodities?${q({ commodity_name: name })}`,
  commodityHistory: (name: string, from: string, to: string) => `${MS_BASE}/commoditieshistory?${q({ commodity_name: name, date_from: from, date_to: to, frequency: "daily" })}`,
  etfHoldings: (ticker: string) => `${MS_BASE}/etfholdings?${q({ ticker })}`,
  stockPrice: (ticker: string) => `${MS_BASE}/stockprice?${q({ ticker })}`,
  intradayLatest: (symbol: string, interval: "1min" | "15min" = "15min") => `${MS_BASE}/intraday/latest?symbols=${syms([symbol])}&${q({ interval, limit: 1 })}`,
  /** The newest bar of up to 100 US stocks in one request (one unit a symbol): the realtime pass and a page's batch. */
  intradayLatestMany: (symbols: readonly string[], interval: "1min" | "15min" = "1min") => `${MS_BASE}/intraday/latest?symbols=${syms(symbols.slice(0, MAX_SYMBOLS))}&${q({ interval, limit: Math.min(MAX_SYMBOLS, Math.max(1, symbols.length)) })}`,
  /** One session's 15-minute bars, oldest first (the 1-day chart's fallback). */
  intradayDay: (symbol: string, day: string) => `${MS_BASE}/intraday?symbols=${syms([symbol])}&${q({ interval: "15min", date_from: day, date_to: day, limit: 200, sort: "ASC" })}`,
  edgarCik: (name: string) => `${MS_BASE}/cik_code?${q({ company_name: name })}`,
  // stocks6 (owner 2026-12-14, "I wanna see every ... thing"): the rest of the plan's reference endpoints.
  currencies: () => `${MS_BASE}/currencies?${q({ limit: MAX_ROWS })}`,
  timezones: () => `${MS_BASE}/timezones?${q({ limit: MAX_ROWS })}`,
  etfList: () => `${MS_BASE}/etflist?${q({ limit: MAX_ROWS })}`,
  tickerInfo: (ticker: string) => `${MS_BASE}/tickerinfo?${q({ ticker })}`,
} as const;
/**
 * Every endpoint of Marketstack's version 2 (its documentation, read 2026-12-12 for research/marketstack-terms.md), what
 * the site does with it and where it is shown (stocks6, owner 2026-12-14). `store`: the table and kind it lands in.
 * The Sources page's Marketstack view lists these rows with each store's last read and row count.
 */
/** A provider row made plain for a page: text values only, nested objects flattened one level ("country name"). */
export type FlatRow = Record<string, string>;
export function flatRow(row: unknown, max = 30): FlatRow {
  const out: FlatRow = {};
  let n = 0;
  const add = (k: string, v: unknown) => {
    if (n >= max || v == null || v === "") return;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      out[k.replace(/_/g, " ")] = String(v);
      n++;
    }
  };
  for (const [k, v] of Object.entries((row ?? {}) as Record<string, unknown>)) {
    if (v && typeof v === "object" && !Array.isArray(v)) for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) add(`${k} ${k2}`, v2);
    else add(k, v);
  }
  return out;
}
export type Coverage = { endpoint: Endpoint; what: string; how: string; store: string; shown: string; href: string };
export const COVERAGE: readonly Coverage[] = [
  { endpoint: "eod", what: "End-of-day prices, 15 years", how: "daily for the most traded, in rotation for the rest, 15-year history for every listing in the work list", store: "marketstack_eod, marketstack_bars", shown: "every stock list (Stocks tab, every listing), stock pages (chart before Yahoo's first day; the whole chart where Yahoo has none)", href: "/?tab=equity" },
  { endpoint: "intraday", what: "Intraday bars (1 and 15 minutes)", how: "every half hour while the market is open for starred stocks, BUY rows and Today's board (one request); on a page's request for the rest, kept ten minutes", store: "kv ms-bar:<symbol>, ms-live:<symbol>, ms-15m:<symbol>:<day>; marketstack_asof", shown: "stock pages (latest price line, checked against the page's price; the 1-day chart when Yahoo sends no bars), Stocks tab every-listing rows on US exchanges", href: "/?tab=markets&s=AAPL&k=equity" },
  { endpoint: "stockprice", what: "Real-time price", how: "on a page's request with the intraday bar, kept ten minutes", store: "kv ms-live:<symbol>", shown: "stock pages (latest price line)", href: "/?tab=markets&s=AAPL&k=equity" },
  { endpoint: "splits", what: "Splits", how: "with each listing's history", store: "marketstack_splits", shown: "stock pages (Marketstack facts: splits)", href: "/?tab=markets&s=AAPL&k=equity" },
  { endpoint: "dividends", what: "Dividends with pay, record and declaration dates", how: "with each listing's history", store: "marketstack_dividends", shown: "Dividends tab (a row's drawer) and stock pages (Marketstack facts: dividends)", href: "/?tab=dividends" },
  { endpoint: "tickerslist", what: "Ticker directory", how: "once a month, every page", store: "marketstack_tickers", shown: "Stocks tab (every listing: 87,000 from it), Sources (Marketstack explorer: search every ticker)", href: "/?tab=equity" },
  { endpoint: "tickerinfo", what: "Ticker information (company, sector, address, website)", how: "on a stock page's request, kept 30 days", store: "marketstack_misc kind ticker-info", shown: "stock pages (Marketstack facts: company)", href: "/?tab=markets&s=AAPL&k=equity" },
  { endpoint: "exchanges", what: "Exchanges", how: "once a month", store: "marketstack_exchanges", shown: "Sources (Marketstack explorer: exchanges, with ticker counts)", href: "/?tab=sources&v=msx&mxv=exchanges" },
  { endpoint: "currencies", what: "Currencies", how: "once a month", store: "marketstack_misc kind currencies", shown: "Sources (Marketstack explorer: exchanges, currencies)", href: "/?tab=sources&v=msx&mxv=exchanges" },
  { endpoint: "timezones", what: "Exchange time zones", how: "once a month", store: "marketstack_misc kind timezones", shown: "Sources (Marketstack explorer: exchanges, time zones)", href: "/?tab=sources&v=msx&mxv=exchanges" },
  { endpoint: "indexlist", what: "Market index list", how: "once a month", store: "marketstack_misc kind index-list", shown: "Commodities tab (Marketstack: indexes, government bonds, commodities), Sources (Marketstack explorer: indexes, each with its stored series)", href: "/?tab=commodities" },
  { endpoint: "indexinfo", what: "Index levels (15 world indexes)", how: "once a day each", store: "marketstack_misc kind index", shown: "Commodities tab (Marketstack: indexes, government bonds, commodities), Sources (Marketstack explorer: indexes, each with its stored series)", href: "/?tab=commodities" },
  { endpoint: "bondlist", what: "Government bond list", how: "with the bond reads", store: "marketstack_misc kind bond", shown: "Commodities tab (Marketstack: indexes, government bonds, commodities), Sources (Marketstack explorer: bonds, each with its stored series)", href: "/?tab=commodities" },
  { endpoint: "bond", what: "Government bond yields (10 countries)", how: "once a day each", store: "marketstack_misc kind bond", shown: "Commodities tab (Marketstack: indexes, government bonds, commodities), Sources (Marketstack explorer: bonds, each with its stored series)", href: "/?tab=commodities" },
  { endpoint: "commodities", what: "Commodity prices (18)", how: "one a pass (the provider allows one a minute), each once a day", store: "marketstack_misc kind commodity", shown: "Commodities tab (Marketstack: indexes, government bonds, commodities), Sources (Marketstack explorer: commodities, each with its stored series)", href: "/?tab=commodities" },
  { endpoint: "commoditieshistory", what: "Commodity price history", how: "a year a request, once", store: "marketstack_misc kind commodity-history", shown: "Sources (Marketstack explorer: commodities, each one's stored history)", href: "/?tab=sources&v=msx&mxv=markets" },
  { endpoint: "etflist", what: "Fund list", how: "once a month", store: "marketstack_misc kind etf-list", shown: "Sources (Marketstack explorer: funds)", href: "/?tab=sources&v=msx&mxv=funds" },
  { endpoint: "etfholdings", what: "Fund holdings", how: "the most traded funds, each once a month", store: "marketstack_misc kind etf-holdings", shown: "fund pages (Marketstack facts: holdings), Sources (Marketstack explorer: funds)", href: "/?tab=markets&s=SPY&k=equity" },
  { endpoint: "edgar", what: "SEC EDGAR filings", how: "not asked: Marketstack answered 403 (Business plan only) on 2026-12-12", store: "none", shown: "Sources (Marketstack view: listed as not on this plan)", href: "/?tab=sources#marketstack" },
];

/** The key goes on last, by the server, in the one place a request is made. Nothing else ever holds the full address. */
export const withKey = (url: string, key: string): string => `${url}${url.includes("?") ? "&" : "?"}access_key=${encodeURIComponent(key)}`;

// ------------------------------------------------------------------ parsers (shapes: Marketstack's published v2 definition)
type Rec = Record<string, unknown>;
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Rec[]) : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(/,/g, "")) : NaN;
  return Number.isFinite(n) ? n : null;
};
const day = (v: unknown): string | null => {
  const s = str(v)?.slice(0, 10) ?? null;
  return s && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`)) ? s : null;
};
export type Pagination = { limit: number; offset: number; count: number; total: number };
export function pagination(json: unknown): Pagination | null {
  const p = (json as { pagination?: Rec } | null)?.pagination;
  if (!p) return null;
  const [limit, offset, count, total] = [num(p.limit), num(p.offset), num(p.count), num(p.total)];
  return limit == null || count == null ? null : { limit, offset: offset ?? 0, count, total: total ?? count };
}

export type Bar = { symbol: string; day: string; open: number | null; high: number | null; low: number | null; close: number; volume: number | null; adjClose: number | null; splitFactor: number; dividend: number; exchange: string | null; currency: string | null };
/** End-of-day rows. A row without a symbol, a day or a positive close is dropped; a split factor that is not a positive number reads as 1. */
export function parseEod(json: unknown): Bar[] {
  const out: Bar[] = [];
  for (const r of arr((json as { data?: unknown } | null)?.data)) {
    const symbol = str(r.symbol)?.toUpperCase();
    const d = day(r.date);
    const close = num(r.close);
    if (!symbol || !d || close == null || !(close > 0)) continue;
    const sf = num(r.split_factor);
    const dv = num(r.dividend);
    const pos = (x: number | null) => (x != null && x > 0 ? x : null);
    out.push({ symbol, day: d, open: pos(num(r.open)), high: pos(num(r.high)), low: pos(num(r.low)), close, volume: (() => { const v = num(r.volume); return v != null && v >= 0 ? v : null; })(), adjClose: pos(num(r.adj_close)), splitFactor: sf != null && sf > 0 ? sf : 1, dividend: dv != null && dv > 0 ? dv : 0, exchange: str(r.exchange) ?? str(r.exchange_code), currency: str(r.price_currency) });
  }
  return out;
}
export type Split = { symbol: string; day: string; factor: number; ratio: string };
export function parseSplits(json: unknown): Split[] {
  const out: Split[] = [];
  for (const r of arr((json as { data?: unknown } | null)?.data)) {
    const symbol = str(r.symbol)?.toUpperCase();
    const d = day(r.date);
    const factor = num(r.split_factor);
    if (!symbol || !d || factor == null || !(factor > 0) || factor === 1) continue;
    out.push({ symbol, day: d, factor, ratio: str(r.stock_split) ?? "" });
  }
  return out;
}
export type Dividend = { symbol: string; exDay: string; amount: number; payDay: string | null; recordDay: string | null; declaredDay: string | null; frequency: string | null };
export function parseDividends(json: unknown): Dividend[] {
  const out: Dividend[] = [];
  for (const r of arr((json as { data?: unknown } | null)?.data)) {
    const symbol = str(r.symbol)?.toUpperCase();
    const d = day(r.date);
    const amount = num(r.dividend);
    if (!symbol || !d || amount == null || !(amount > 0)) continue;
    out.push({ symbol, exDay: d, amount, payDay: day(r.payment_date), recordDay: day(r.record_date), declaredDay: day(r.declaration_date), frequency: str(r.distr_freq) });
  }
  return out;
}
/**
 * pipeline6: one stored row per ex-day (marketstack_dividends' key), the cash of that day summed, as the Dividends tab's
 * Yahoo read does (dividends.ts parseChart). Before, the last of two rows on one ex-day overwrote the first, so a
 * payment made in two parts was stored as half (UBS 0.55 beside Yahoo's 1.102, NOAH 0.69 beside 1.381, on the first
 * wider cross-check, 2026-12-21). A row repeated exactly (same amount and dates, as across pages) counts once. Pure.
 */
export function oneRowPerExDay<D extends Dividend>(rows: readonly D[]): D[] {
  const byDay = new Map<string, { row: D; seen: Set<string> }>();
  for (const r of rows) {
    const id = `${r.amount}|${r.payDay ?? ""}|${r.recordDay ?? ""}|${r.declaredDay ?? ""}`;
    const had = byDay.get(r.exDay);
    if (!had) byDay.set(r.exDay, { row: { ...r }, seen: new Set([id]) });
    else if (!had.seen.has(id)) {
      had.seen.add(id);
      had.row = { ...had.row, amount: Math.round((had.row.amount + r.amount) * 1e8) / 1e8 };
    }
  }
  return [...byDay.values()].map((x) => x.row);
}
export type DirTicker = { symbol: string; name: string; mic: string; countryCode: string | null; hasEod: boolean | null; hasIntraday: boolean | null; us: boolean };
export function parseTickers(json: unknown): DirTicker[] {
  const out: DirTicker[] = [];
  for (const r of arr((json as { data?: unknown } | null)?.data)) {
    const symbol = (str(r.ticker) ?? str(r.symbol))?.toUpperCase();
    const ex = (r.stock_exchange && typeof r.stock_exchange === "object" ? r.stock_exchange : {}) as Rec;
    const mic = str(ex.mic)?.toUpperCase() ?? "";
    if (!symbol || symbol.length > 24) continue;
    const cc = str(ex.country_code)?.toUpperCase() ?? null;
    const bool = (v: unknown) => (typeof v === "boolean" ? v : null);
    out.push({ symbol, name: (str(r.name) ?? "").slice(0, 160), mic, countryCode: cc, hasEod: bool(r.has_eod), hasIntraday: bool(r.has_intraday), us: US_MICS.has(mic) || (cc === "US" && !symbol.includes(".")) });
  }
  return out;
}
export type DirExchange = { mic: string; name: string; acronym: string | null; country: string | null; countryCode: string | null; city: string | null; website: string | null; status: string | null };
export function parseExchanges(json: unknown): DirExchange[] {
  const out: DirExchange[] = [];
  for (const r of arr((json as { data?: unknown } | null)?.data)) {
    const mic = str(r.mic)?.toUpperCase();
    if (!mic || mic.length > 12) continue;
    out.push({ mic, name: (str(r.name) ?? "").slice(0, 160), acronym: str(r.acronym), country: str(r.country), countryCode: str(r.country_code)?.toUpperCase() ?? null, city: str(r.city), website: str(r.website), status: str(r.exchange_status) });
  }
  return out;
}
/** Any answer's rows, as stored for the later tabs (indexes, bonds, commodities, fund holdings): the documented containers, in order. */
export function miscRows(json: unknown): Rec[] {
  if (Array.isArray(json)) return arr(json);
  const j = (json ?? {}) as Rec;
  if (Array.isArray(j.data)) return arr(j.data);
  const result = j.result as Rec | undefined;
  if (result && Array.isArray(result.data)) return arr(result.data);
  const output = j.output as Rec | undefined;
  if (output && Array.isArray(output.holdings)) return [{ basics: j.basics ?? null, attributes: output.attributes ?? null, holdings: arr(output.holdings).slice(0, 5000) }];
  if (j.data && typeof j.data === "object") return [j.data as Rec];
  return [];
}
/**
 * The one figure of an index, bond or commodity row, for the as-of series (marketstack2 round 2): the level, the yield
 * (percent) or the price, and the row's own time (its date field; else the day it was read). Field names as the v2
 * answers carry them; a row with none of them gives nothing. Pure.
 */
const FIGURE_KEYS: Record<string, readonly string[]> = { index: ["price", "last", "value", "close"], bond: ["yield", "price", "value"], commodity: ["commodity_price", "price", "value"] };
export function miscFigure(kind: string, row: unknown, readDay: string): { value: number; asOf: string; extra: Record<string, string | number> } | null {
  const keys = FIGURE_KEYS[kind];
  if (!keys || !row || typeof row !== "object") return null;
  const r = row as Rec;
  let value: number | null = null;
  for (const k of keys) {
    const v = num(r[k]);
    if (v != null) { value = v; break; }
  }
  if (value == null || (kind !== "bond" && !(value > 0))) return null;
  const stamp = newestStamp({ data: r });
  const asOf = stamp ?? (day(readDay) ? `${readDay}T00:00:00.000Z` : null);
  if (!asOf) return null;
  const extra: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(r)) if (/change|percentage|unit|currency/.test(k) && (typeof v === "number" || (typeof v === "string" && v.length < 40))) extra[k] = v;
  return { value, asOf, extra };
}

// ------------------------------------------------------------------ the live endpoints (infra-a, 2026-12-14)
/** A Friday close read on a Monday, or after a one-day holiday, is still the newest there can be. */
export const LIVE_STALE_DAYS = 4;
const STAMP_KEYS = /^(trade_last|last_trade|date|datetime|timestamp|updated|updated_at|time)$/i;
/**
 * The newest time stamp in a real-time or intraday answer (`data` an object or a list of rows), as ISO, or null.
 * Only fields named like a time are read; no price is looked at.
 */
export function newestStamp(json: unknown): string | null {
  const data = (json as { data?: unknown } | null)?.data;
  const rows = Array.isArray(data) ? arr(data) : data && typeof data === "object" ? [data as Rec] : [];
  let best: number | null = null;
  for (const r of rows) {
    for (const [k, v] of Object.entries(r)) {
      if (!STAMP_KEYS.test(k) || typeof v !== "string") continue;
      const raw = v.trim();
      const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(raw) ? `${raw.replace(" ", "T")}Z` : raw.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
      const t = Date.parse(iso);
      if (Number.isFinite(t) && (best == null || t > best)) best = t;
    }
  }
  return best == null ? null : new Date(best).toISOString();
}
/** One intraday bar from Marketstack: its time (ms), open, high, low, the bar's last price, and volume. */
export type MsIntradayBar = { t: number; o: number | null; h: number | null; l: number | null; c: number; v: number | null };
const isoOf = (raw: string): number => Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(raw) ? `${raw.replace(" ", "T")}Z` : raw.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
/** Marketstack's intraday rows (`data` a list or one object) as bars, oldest first; a bar's price is `last`, else `close`. */
export function parseIntraday(json: unknown): MsIntradayBar[] {
  const data = (json as { data?: unknown } | null)?.data;
  const rows = Array.isArray(data) ? data : data && typeof data === "object" ? [data] : [];
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : typeof v === "string" && Number(v) > 0 ? Number(v) : null);
  const out: MsIntradayBar[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    if (!r || typeof r !== "object" || typeof r.date !== "string") continue;
    const t = isoOf(r.date.trim());
    const c = num(r.last) ?? num(r.close);
    if (!Number.isFinite(t) || c == null) continue;
    out.push({ t, o: num(r.open), h: num(r.high), l: num(r.low), c, v: typeof r.volume === "number" && Number.isFinite(r.volume) ? r.volume : null });
  }
  return out.sort((a, b) => a.t - b.t);
}
/** The newest bar of each symbol in a many-symbol intraday answer, by the symbol as Marketstack spells it (upper case). */
export function latestBySymbol(json: unknown): Map<string, MsIntradayBar> {
  const data = (json as { data?: unknown } | null)?.data;
  const rows = Array.isArray(data) ? data : data && typeof data === "object" ? [data] : [];
  const out = new Map<string, MsIntradayBar>();
  for (const r of rows as Array<Record<string, unknown>>) {
    const sym = r && typeof r === "object" && typeof r.symbol === "string" ? r.symbol.trim().toUpperCase() : null;
    if (!sym) continue;
    const bar = parseIntraday({ data: [r] })[0];
    if (!bar) continue;
    const had = out.get(sym);
    if (!had || bar.t > had.t) out.set(sym, bar);
  }
  return out;
}
/** A latest price's line: the price's time in New York and how old it is, with the source. */
export function liveText(a: { at: number; interval: "1min" | "15min"; now: number }): string {
  const ny = new Date(a.at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const mins = Math.max(0, Math.round((a.now - a.at) / 60_000));
  const age = mins < 60 ? `${mins} min ago` : mins < 48 * 60 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`;
  return `Marketstack, ${a.interval === "1min" ? "1-minute" : "15-minute"} bar of ${ny} New York time (${age})`;
}

/** Whether a live endpoint's newest stamp is recent enough to be a live price, in words. */
export function liveVerdict(newest: string | null, now: number): { current: boolean; ageDays: number | null; verdict: string } {
  if (!newest) return { current: false, ageDays: null, verdict: "answered with no time stamp: not usable as a live price" };
  const ageDays = Math.floor((now - Date.parse(newest)) / 86_400_000);
  const at = `${newest.slice(0, 10)} ${newest.slice(11, 16)} UTC`;
  return ageDays <= LIVE_STALE_DAYS
    ? { current: true, ageDays, verdict: `on this plan and current (newest ${at})` }
    : { current: false, ageDays, verdict: `answers, but its newest is ${at}, ${ageDays} days old: not usable as a live price` };
}
export const benchmarkNames = (json: unknown): string[] => arr((json as { data?: unknown } | null)?.data).map((r) => str(r.benchmark)).filter((x): x is string => x != null);

// ------------------------------------------------------------------ closes on today's share basis
/**
 * Closes with every later split undone (what Yahoo's chart shows and closes_daily stores): close divided by the
 * product of the split factors that took effect AFTER that day. Marketstack's split_factor sits on the split's
 * effective day (a 4-for-1 is 4). Dividends are left in: this is not a total-return series. `bars` in any order.
 */
export function splitAdjusted(bars: ReadonlyArray<Pick<Bar, "day" | "close" | "splitFactor">>): Array<{ day: string; close: number }> {
  const sorted = bars.slice().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const out: Array<{ day: string; close: number }> = new Array(sorted.length);
  let later = 1;
  for (let i = sorted.length - 1; i >= 0; i--) {
    out[i] = { day: sorted[i].day, close: sorted[i].close / later };
    const f = sorted[i].splitFactor;
    if (Number.isFinite(f) && f > 0 && f !== 1) later *= f;
  }
  return out;
}
/**
 * dataaudit11 M2: stretches of another listing's (or another unit's) prices inside one stored series. Read from the
 * deployed store on 2026-12-19: WEX sits near $150, then from 2026-02-25 near 5,000 for weeks at a time and back,
 * alternating; AMX, TFII, BIOX and FTAI do the same at 17x-360x; AZN.XLON and RIO.XLON have one day at a hundredth (pence
 * read as pounds). A stretch is dropped when it opens with a step of RUN_RATIO or more from the last kept close (either
 * way), every close in it stays that far from it, and within MAX_RUN sessions the series comes back to within 25% of it.
 * A real move stays: the series does not come back. Works on closes already on today's share basis (splitAdjusted), so
 * a correctly dated split is no step at all; a split dated a session late leaves a one-day step, which is dropped too.
 * Returns the days to leave out.
 */
export const RUN_RATIO = 5;
export const MAX_RUN = 60;
export function badRunDays(closes: ReadonlyArray<{ day: string; close: number }>): Set<string> {
  const out = new Set<string>();
  const far = (x: number, ref: number) => x / ref >= RUN_RATIO || x / ref <= 1 / RUN_RATIO;
  const near = (x: number, ref: number) => x / ref >= 0.8 && x / ref <= 1.25;
  let ref: number | null = null;
  for (let i = 0; i < closes.length; ) {
    const c = closes[i].close;
    if (!(c > 0)) { i++; continue; }
    if (ref != null && far(c, ref)) {
      let j = i + 1;
      while (j < closes.length && j - i <= MAX_RUN && closes[j].close > 0 && far(closes[j].close, ref)) j++;
      if (j < closes.length && j - i <= MAX_RUN && closes[j].close > 0 && near(closes[j].close, ref)) {
        for (let k = i; k < j; k++) out.add(closes[k].day);
        i = j;
        continue;
      }
    }
    ref = c;
    i++;
  }
  return out;
}
/** splitAdjusted with M2's stretches left out: the one series every page and export reads. */
export function cleanAdjusted(bars: ReadonlyArray<Pick<Bar, "day" | "close" | "splitFactor">>): Array<{ day: string; close: number }> {
  const adj = splitAdjusted(bars);
  const bad = badRunDays(adj);
  return bad.size ? adj.filter((r) => !bad.has(r.day)) : adj;
}

/**
 * The stored history older than another source's first day, on today's share basis, as chart bars (marketstack3: a
 * chart's "Max" reaches 15 years where the other source stops at 10). Open, high and low are scaled by the same split
 * factor as the close; a bar's time is the session's 14:30 UTC (the regular open in winter; only the day is drawn).
 */
export type OlderBar = { t: number; c: number; o?: number; h?: number; l?: number; v?: number };
/**
 * olderBars with the reason for what it leaves out. `chart`: the other source's closes by day. sig24 (2026-12-30): this
 * part was several times too low, or had a false step at a split, for at least 142 of 4,002 listings (AAPL four times),
 * so it is drawn only where the two sources agree at the join and no unexplained step lies between (trustedCloses).
 */
export function olderPart(bars: readonly Bar[], beforeDay: string, chart: ReadonlyMap<string, number> | null): { bars: OlderBar[]; cut: Trusted["cut"] } {
  const sorted = bars.slice().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const t = trustedCloses(cleanAdjusted(sorted), splitsOf(sorted), chart && new Map([...chart].filter(([d]) => d >= beforeDay)));
  const at = new Map(sorted.map((b) => [b.day, b]));
  const out: OlderBar[] = [];
  for (const r of t.rows) {
    if (r.day >= beforeDay) break;
    const b = at.get(r.day)!;
    const k = r.close / b.close;
    out.push({ t: Date.parse(`${b.day}T14:30:00Z`), c: r.close, ...(b.open != null ? { o: b.open * k } : {}), ...(b.high != null ? { h: Math.max(b.high * k, r.close) } : {}), ...(b.low != null ? { l: Math.min(b.low * k, r.close) } : {}), ...(b.volume != null ? { v: b.volume / k } : {}) });
  }
  return { bars: out, cut: t.cut };
}
export function olderBars(bars: readonly Bar[], beforeDay: string, chart: ReadonlyMap<string, number> | null = null): OlderBar[] {
  return olderPart(bars, beforeDay, chart).bars;
}
/** Splits and dividends as the daily rows themselves carry them (a cross-check on the two event endpoints). */
export function eventsFromBars(bars: readonly Bar[]): { splits: Array<{ day: string; factor: number }>; dividends: Array<{ day: string; amount: number }> } {
  const splits: Array<{ day: string; factor: number }> = [];
  const dividends: Array<{ day: string; amount: number }> = [];
  for (const b of bars) {
    if (b.splitFactor !== 1) splits.push({ day: b.day, factor: b.splitFactor });
    if (b.dividend > 0) dividends.push({ day: b.day, amount: b.dividend });
  }
  return { splits, dividends };
}

// ------------------------------------------------------------------ the stored pack (one row a ticker)
export type Pack = { v: 1; symbol: string; d: string[]; o: Array<number | null>; h: Array<number | null>; l: Array<number | null>; c: number[]; vol: Array<number | null>; a: Array<number | null>; sf: number[]; dv: number[];
  /** The exchange and currency Marketstack sent with each row (kept since 2026-12-30: another listing's rows under one ticker could not be proved without them), as lists of names and each row's place in them (-1: not sent). Absent on older packs. */
  ex?: string[]; xi?: number[]; cu?: string[]; ci?: number[] };
export function packBars(symbol: string, bars: readonly Bar[]): Pack {
  const byDay = new Map<string, Bar>();
  for (const b of bars) byDay.set(b.day, b);
  const s = [...byDay.values()].sort((x, y) => (x.day < y.day ? -1 : 1));
  return { v: 1, symbol, d: s.map((b) => b.day), o: s.map((b) => b.open), h: s.map((b) => b.high), l: s.map((b) => b.low), c: s.map((b) => b.close), vol: s.map((b) => b.volume), a: s.map((b) => b.adjClose), sf: s.map((b) => b.splitFactor), dv: s.map((b) => b.dividend), ...named(s) };
}
function named(s: readonly Bar[]): Pick<Pack, "ex" | "xi" | "cu" | "ci"> {
  const ex = [...new Set(s.flatMap((b) => (b.exchange ? [b.exchange] : [])))], cu = [...new Set(s.flatMap((b) => (b.currency ? [b.currency] : [])))];
  return { ...(ex.length ? { ex, xi: s.map((b) => (b.exchange ? ex.indexOf(b.exchange) : -1)) } : {}), ...(cu.length ? { cu, ci: s.map((b) => (b.currency ? cu.indexOf(b.currency) : -1)) } : {}) };
}
export function unpackBars(p: Pack): Bar[] {
  return p.d.map((d, i) => ({ symbol: p.symbol, day: d, open: p.o[i] ?? null, high: p.h[i] ?? null, low: p.l[i] ?? null, close: p.c[i], volume: p.vol[i] ?? null, adjClose: p.a[i] ?? null, splitFactor: p.sf[i] ?? 1, dividend: p.dv[i] ?? 0, exchange: p.ex?.[p.xi?.[i] ?? -1] ?? null, currency: p.cu?.[p.ci?.[i] ?? -1] ?? null }));
}

// ------------------------------------------------------------------ the accuracy comparison and the gate
// Written before any Marketstack row was read (2026-12-09). The bands are the price check's own (price-consensus.ts):
// 0.5% for a close of $5 or more, 2% under $5. A field passes when the comparison is large enough and the share of
// disagreements is at or under its bar; a field that has not been compared, or was compared on too little, is not shown.
export type Field = "close" | "split" | "dividend";
export const FIELDS: readonly Field[] = ["close", "split", "dividend"];
export const SAMPLE_TICKERS = 200;
export const SAMPLE_DAYS = 250;
export const PASS = {
  close: { minN: 20_000, minTickers: 150, maxDisagree: 0.01 },
  split: { minN: 10, minTickers: 150, maxDisagree: 0.05 },
  dividend: { minN: 200, minTickers: 150, maxDisagree: 0.05 },
} as const;
export const closeBand = (price: number): number => (price < 5 ? 0.02 : 0.005);
const dayGap = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
export type Tally = { n: number; disagree: number; examples: string[] };
const tally = (): Tally => ({ n: 0, disagree: 0, examples: [] });
const miss = (t: Tally, text: string) => {
  t.disagree++;
  if (t.examples.length < 3) t.examples.push(text);
};
export type TickerCheck = { symbol: string; close: Tally; split: Tally; dividend: Tally; alpaca: Tally };
export type OtherSeries = { closes: ReadonlyArray<{ day: string; close: number }>; splits: ReadonlyArray<{ day: string; factor: number }>; dividends: ReadonlyArray<{ day: string; amount: number }> };
/**
 * One ticker: Marketstack against Yahoo (closes on today's share basis, splits, dividends) and, for closes only,
 * against Alpaca's IEX daily bar (a witness: IEX is one exchange, so its last trade is not the official close, and it
 * does not gate). Days are compared only where both sources have one, inside the window; an event counts as matched
 * when the other source has one within 4 days with the same size (2%, or half a cent for a dividend).
 */
export function compareTicker(symbol: string, ms: readonly Bar[], yahoo: OtherSeries, alpaca: ReadonlyArray<{ day: string; close: number }> | null, window: { from: string; to: string }): TickerCheck {
  const out: TickerCheck = { symbol, close: tally(), split: tally(), dividend: tally(), alpaca: tally() };
  const inWin = (d: string) => d >= window.from && d <= window.to;
  const adj = new Map(splitAdjusted(ms).map((r) => [r.day, r.close]));
  for (const y of yahoo.closes) {
    const m = adj.get(y.day);
    if (m == null || !inWin(y.day) || !(y.close > 0)) continue;
    out.close.n++;
    if (Math.abs(m / y.close - 1) > closeBand(y.close)) miss(out.close, `${symbol} ${y.day}: Marketstack ${m.toFixed(4)}, Yahoo ${y.close.toFixed(4)}`);
  }
  if (alpaca) {
    for (const a of alpaca) {
      const m = adj.get(a.day);
      if (m == null || !inWin(a.day) || !(a.close > 0)) continue;
      out.alpaca.n++;
      if (Math.abs(m / a.close - 1) > 2 * closeBand(a.close)) miss(out.alpaca, `${symbol} ${a.day}: Marketstack ${m.toFixed(4)}, Alpaca (IEX) ${a.close.toFixed(4)}`);
    }
  }
  const ev = eventsFromBars(ms.filter((b) => inWin(b.day)));
  const ySplits = yahoo.splits.filter((s) => inWin(s.day));
  const yDivs = yahoo.dividends.filter((d) => inWin(d.day));
  const both = <A extends { day: string }, B extends { day: string }>(t: Tally, mine: readonly A[], theirs: readonly B[], same: (a: A, b: B) => boolean, text: (side: string, x: { day: string }) => string) => {
    const used = new Set<number>();
    for (const a of mine) {
      t.n++;
      const i = theirs.findIndex((b, k) => !used.has(k) && dayGap(a.day, b.day) <= 4 && same(a, b));
      if (i < 0) miss(t, text("only Marketstack", a));
      else used.add(i);
    }
    theirs.forEach((b, k) => {
      if (used.has(k)) return;
      t.n++;
      miss(t, text("only Yahoo", b));
    });
  };
  both(out.split, ev.splits, ySplits, (a, b) => Math.abs(a.factor / b.factor - 1) <= 0.02, (side, x) => `${symbol} split near ${x.day}: ${side}`);
  both(out.dividend, ev.dividends, yDivs, (a, b) => Math.abs(a.amount - b.amount) <= Math.max(0.005, 0.02 * b.amount), (side, x) => `${symbol} dividend near ${x.day}: ${side}`);
  return out;
}
export type FieldResult = { n: number; tickers: number; disagree: number; rate: number | null; pass: boolean; why: string; examples: string[] };
export type Accuracy = { at: string; window: { from: string; to: string }; tickers: number; fields: Record<Field, FieldResult>; alpaca: { n: number; disagree: number; rate: number | null; note: string } };
/** The sample's totals and the verdict for each field. */
export function judge(checks: readonly TickerCheck[], window: { from: string; to: string }, at: string): Accuracy {
  const field = (f: Field): FieldResult => {
    const bar = PASS[f];
    const n = checks.reduce((a, c) => a + c[f].n, 0);
    const disagree = checks.reduce((a, c) => a + c[f].disagree, 0);
    const tickers = checks.length;
    const rate = n ? disagree / n : null;
    const enough = n >= bar.minN && tickers >= bar.minTickers;
    const pass = enough && rate != null && rate <= bar.maxDisagree;
    const why = !enough ? `not enough compared yet: ${n} of ${bar.minN} needed across ${tickers} of ${bar.minTickers} tickers` : pass ? `${(100 * (rate ?? 0)).toFixed(2)}% disagree, at or under the ${(100 * bar.maxDisagree).toFixed(0)}% bar` : `${(100 * (rate ?? 0)).toFixed(2)}% disagree, over the ${(100 * bar.maxDisagree).toFixed(0)}% bar`;
    return { n, tickers, disagree, rate, pass, why, examples: checks.flatMap((c) => c[f].examples).slice(0, 8) };
  };
  const an = checks.reduce((a, c) => a + c.alpaca.n, 0);
  const ad = checks.reduce((a, c) => a + c.alpaca.disagree, 0);
  return { at, window, tickers: checks.length, fields: { close: field("close"), split: field("split"), dividend: field("dividend") }, alpaca: { n: an, disagree: ad, rate: an ? ad / an : null, note: "Alpaca's daily bar is IEX only (one exchange): a witness at twice the band, not part of the gate" } };
}
/** `checked`: the figure passed its comparison with Yahoo. Only a checked close feeds other stores (fill, the price check). */
export type Shown = { shown: boolean; why: string | null; checked?: boolean };
/**
 * May a Marketstack figure of this kind be put on a page? Owner 2026-12-14 ("make sure we're including all market
 * stack data on the site. I'm paying for it"): a figure whose comparison has not been run, or has compared too little
 * so far, is shown, labelled "Marketstack, not yet cross-checked" (MS_UNCHECKED). A field that was compared on enough
 * and disagreed with Yahoo past its bar stays hidden, and the bars are unchanged.
 */
export function gate(field: Field, display: "on" | "research", accuracy: Accuracy | null): Shown {
  if (display !== "on") return { shown: false, why: "Marketstack is set to research only", checked: false };
  const f = accuracy?.fields[field];
  if (!f) return { shown: true, why: "not yet cross-checked: the comparison with Yahoo and Alpaca has not been run", checked: false };
  if (f.pass) return { shown: true, why: null, checked: true };
  if (/^not enough compared/.test(f.why)) return { shown: true, why: `not yet cross-checked: ${f.why}`, checked: false };
  return { shown: false, why: `not shown: ${f.why}`, checked: true };
}
/** The source line for a Marketstack figure under its gate. */
export const msLabel = (g: Shown): string => (g.checked ? MS_LABEL : MS_UNCHECKED);
/** The accuracy table, for the research file and the health page. */
export function accuracyTable(a: Accuracy | null): string {
  if (!a) return "The comparison has not been run yet.";
  const row = (name: string, n: number, d: number, rate: number | null, verdict: string) => `| ${name} | ${n.toLocaleString("en-US")} | ${d.toLocaleString("en-US")} | ${rate == null ? "n/a" : `${(100 * rate).toFixed(2)}%`} | ${verdict} |`;
  return [
    `Compared ${a.at.slice(0, 10)}: ${a.tickers} US tickers, ${a.window.from} to ${a.window.to}.`,
    "",
    "| Field | Compared | Disagree | Rate | Verdict |",
    "|---|---|---|---|---|",
    ...FIELDS.map((f) => row(`${f === "close" ? "Closes" : f === "split" ? "Splits" : "Dividends"} vs Yahoo`, a.fields[f].n, a.fields[f].disagree, a.fields[f].rate, a.fields[f].pass ? "passed: may be shown" : a.fields[f].why)),
    row("Closes vs Alpaca (IEX), witness", a.alpaca.n, a.alpaca.disagree, a.alpaca.rate, "not part of the gate"),
  ].join("\n");
}
/** A fixed pseudo-random order for the sample (FNV-1a of the symbol with a fixed salt): any prefix is a fair sample. */
export function sampleKey(symbol: string): number {
  let h = 0x811c9dc5;
  for (const ch of `ms2|${symbol}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

// ------------------------------------------------------------------ the step's kept state
export type StepId = "directory" | "eod" | "history" | "misc" | "accuracy" | "fill" | "realtime";
export const STEPS: readonly StepId[] = ["directory", "eod", "history", "misc", "accuracy", "fill", "realtime"];
export type State = {
  /** 2: the refusal reading was fixed (2026-12-12); a row kept by the build before it has its marks and pause dropped once. */
  v: number;
  /** The provider's own count from its last real answer (x-quota-limit, x-quota-remaining). */
  usage: { limit: number | null; remaining: number; at: string } | null;
  costEvidence: CostEvidence[];
  costWhy: string | null;
  on: boolean;
  plan: PlanId;
  cost: CostModel;
  display: "on" | "research";
  steps: Record<StepId, boolean>;
  keyRefused: boolean;
  pausedUntil: string | null;
  pauseWhy: string | null;
  /** Endpoints the plan refused (403): written down with the day, never asked again. */
  restricted: Record<string, string>;
  dir: { month: string | null; stage: "exchanges" | "tickers" | "done"; offset: number; tickers: number; us: number; exchanges: number; exRetry: string | null; exNote: string | null };
  /** extra: listings from the whole universe after the site's own (marketstack3 b); rotate: those no free source prices daily (null: not known yet). */
  queue: { builtAt: string | null; us: number; world: number; rankedAt: string | null; histTodo: number | null; extra?: number; rotate?: number | null };
  history: { stored: number; empty: number; failed: number; emptyRun: number; retried: number };
  misc: { day: Record<string, string>; bad: string[]; commodityAt: number; histCursor: number };
  acc: { pos: number; pausedUntil: string | null; at: string | null };
  fill: { cursor: number; rows: number; at: string | null };
  /** The realtime pass (marketstack2 round 2): the half-hour window last read, and what it found. */
  rt: { window: string | null; at: string | null; asked: number; stored: number; interval: "1min" | "15min" | null; note: string | null; /** The truth route: bars compared with the site's other live price at the same moment, those outside the band, and the latest examples. */ checked: number; disagree: number; examples: string[] };
  note: string | null;
  updatedAt: string | null;
};
export const newState = (): State => ({
  v: 3,
  usage: null,
  costEvidence: [],
  costWhy: null,
  on: false,
  plan: DEFAULT_PLAN,
  cost: "symbol",
  display: "on",
  // The closes_daily fill changes what the swing ranking reads, so it stays off until switched on by name
  // (/api/jobs?marketstack=step&name=fill&on=1); it does nothing until closes have passed the comparison anyway.
  steps: { directory: true, eod: true, history: true, misc: true, accuracy: true, fill: false, realtime: true },
  keyRefused: false,
  pausedUntil: null,
  pauseWhy: null,
  restricted: {},
  dir: { month: null, stage: "exchanges", offset: 0, tickers: 0, us: 0, exchanges: 0, exRetry: null, exNote: null },
  queue: { builtAt: null, us: 0, world: 0, rankedAt: null, histTodo: null },
  history: { stored: 0, empty: 0, failed: 0, emptyRun: 0, retried: 0 },
  misc: { day: {}, bad: [], commodityAt: 0, histCursor: 0 },
  acc: { pos: 0, pausedUntil: null, at: null },
  fill: { cursor: 0, rows: 0, at: null },
  rt: { window: null, at: null, asked: 0, stored: 0, interval: null, note: null, checked: 0, disagree: 0, examples: [] },
  note: null,
  updatedAt: null,
});
/** A stored state with any missing part filled from a new one (an older row never breaks a newer build). */
export function mergeState(kept: Partial<State> | null | undefined): State {
  const d = newState();
  const k: Partial<State> = { ...(kept ?? {}) };
  if ((k.v ?? 1) < 2) {
    // Marks and pauses written by the first build are not trusted: it read polite-fetch's local refusals as Marketstack's.
    k.restricted = {};
    k.pausedUntil = null;
    k.pauseWhy = null;
    k.v = 2;
  }
  if ((k.v ?? 1) < 3) {
    // The second build asked for foreign listings and class shares in spellings version 2 does not use, so its
    // "empty" verdicts are not trusted: the work list is rebuilt with the right spellings on the next pass (which
    // puts those tickers back in the queue), the run of empties starts again, and a history part that switched
    // itself off over them is switched back on.
    if (k.queue) k.queue = { ...k.queue, builtAt: null };
    if (k.history) k.history = { ...k.history, emptyRun: 0 };
    if (k.steps && k.steps.history === false && /had no history/.test(k.note ?? "")) {
      k.steps = { ...k.steps, history: true };
      k.note = null;
    }
    k.v = 3;
  }
  return { ...d, ...k, costEvidence: Array.isArray(k.costEvidence) ? k.costEvidence.slice(-6) : [], plan: planOf(k.plan), cost: k.cost === "request" ? "request" : "symbol", display: k.display === "research" ? "research" : "on", steps: { ...d.steps, ...(k.steps ?? {}) }, restricted: { ...(k.restricted ?? {}) }, dir: { ...d.dir, ...(k.dir ?? {}) }, queue: { ...d.queue, ...(k.queue ?? {}) }, history: { ...d.history, ...(k.history ?? {}) }, misc: { ...d.misc, ...(k.misc ?? {}) }, acc: { ...d.acc, ...(k.acc ?? {}) }, fill: { ...d.fill, ...(k.fill ?? {}) }, rt: { ...d.rt, ...(k.rt ?? {}) } };
}
/** A run of tickers with no history that switches the history step off (a wrong symbol form must not spend the month). */
export const EMPTY_RUN_STOP = 25;
export const HISTORY_TRIES = 3;
export const REFUSAL_PAUSE_MS = 24 * 3600_000;
/** The provider's pace limit (five a second) was hit and it named no wait: a short rest, not a day's. */
export const PACE_PAUSE_MS = 10 * 60_000;

// ------------------------------------------------------------------ what the later tabs' stores ask for
export const WORLD_BONDS: readonly string[] = ["united states", "germany", "united kingdom", "japan", "france", "italy", "canada", "australia", "china", "india"];
export const COMMODITIES: readonly string[] = ["gold", "silver", "copper", "platinum", "aluminum", "crude oil", "brent", "natural gas", "gasoline", "heating oil", "corn", "wheat", "soybeans", "coffee", "sugar", "cotton", "live cattle", "lean hogs"];
export const INDEX_WANTED = /s&p 500|dow jones|nasdaq|russell 2000|ftse 100|dax|cac 40|nikkei 225|hang seng|euro stoxx 50|tsx|asx 200|sensex|kospi|shanghai/i;
export const MAX_INDEXES = 15;
export const MAX_FUNDS_A_MONTH = 30;

/** The queue's order: names with a measured dollar volume first (largest first), then the site's own stocks, then by kind, then by symbol. */
export type QueueSeed = { symbol: string; kind: string; etf: boolean; site: boolean; dollarVolume: number | null };
const KIND_ORDER: Record<string, number> = { s: 0, a: 1, f: 2, p: 3, n: 4, u: 5, w: 6, r: 7 };
export function rankQueue(rows: readonly QueueSeed[]): QueueSeed[] {
  return rows.slice().sort((a, b) => {
    const av = a.dollarVolume != null && a.dollarVolume > 0 ? a.dollarVolume : -1;
    const bv = b.dollarVolume != null && b.dollarVolume > 0 ? b.dollarVolume : -1;
    if (av !== bv) return bv - av;
    if (a.site !== b.site) return a.site ? -1 : 1;
    const ak = KIND_ORDER[a.kind] ?? 9;
    const bk = KIND_ORDER[b.kind] ?? 9;
    return ak - bk || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0);
  });
}

export function progressText(s: State | null): string {
  if (!s) return "Marketstack: never switched on.";
  if (!s.on) return "Marketstack: off (switch on with /api/jobs?mode=marketstack-on).";
  if (s.keyRefused) return "Marketstack: stopped, the key was not accepted (401).";
  const parts = [`plan ${PLANS[s.plan].name}`, `counted per ${s.cost}`, `directory ${s.dir.stage === "done" ? `read (${s.dir.tickers.toLocaleString("en-US")} tickers, ${s.dir.us.toLocaleString("en-US")} on US venues)` : `being read (${s.dir.tickers.toLocaleString("en-US")} so far)`}`, `queue ${s.queue.us.toLocaleString("en-US")} US and ${s.queue.world} foreign listings`, `15-year history stored for ${s.history.stored.toLocaleString("en-US")} (${s.history.empty} empty, ${s.history.failed} failed${s.history.retried ? `, ${s.history.retried} only on a second spelling or a plainer request` : ""})`];
  if (s.pausedUntil) parts.push(`paused until ${s.pausedUntil.slice(0, 16)}Z (${s.pauseWhy ?? "refused"})`);
  return `Marketstack: ${parts.join("; ")}. ${planBudget(s.plan, s.cost, s.queue).plain}`;
}
