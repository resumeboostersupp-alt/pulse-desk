// Guards for everything the Kalshi and Polymarket pages read from outside: the exchanges, the outside sources,
// and the kv cache. Kept apart from the database and the server so each rule can be tested on made-up answers:
// a refusal, a timeout, an HTML error page, a changed shape, a price outside 0 to 1, a bid above the ask.
import type { Bet } from "./bets.ts";
import { count, countRefusal, forgetPacer, pathShape, pauseKey, planOf, PLANS, retryAfterSec, takeTurn, whenPaused, type Caller, type Share } from "./exchange-pacer.ts";
import { LINE_HOSTS, sharePause } from "./exchange-queue.ts";
import { waitSql } from "./kpm198/waits.ts";

// ------------------------------------------------------------------ requests

/**
 * After an exchange refuses (429 or 403), it is not asked again from this server for this long. Fifteen minutes,
 * down from thirty: requests to Kalshi are now paced (PACE_MS below), which is what keeps refusals rare, so a shorter
 * wait costs little and the stored prices are fresher after one.
 */
export const COOL_MS = 15 * 60000;

/**
 * The least time between two requests to Kalshi from this server, in milliseconds: the shared pacer's spacing for the
 * host (exchange-pacer.ts PLANS, 2.5 a second). Every request to an exchange, from any part of the site, takes its
 * turn there; this figure and turnFor are kept for the older tests and callers.
 */
export const PACE_MS: Record<string, number> = { "api.elections.kalshi.com": 1000 / PLANS["api.elections.kalshi.com"].ratePerSec };
/** An identical request to a paced host within this time is answered from the first one's answer, not sent again. */
export const SAME_MS = 15000;
const nextTurn = new Map<string, number>();

/** When this request may go, and the wait until then. Pure: the clock is passed in. */
export function turnFor(host: string, now: number, turns: Map<string, number> = nextTurn): { at: number; wait: number } {
  const gap = PACE_MS[host];
  if (!gap) return { at: now, wait: 0 };
  const at = Math.max(now, turns.get(host) ?? 0);
  turns.set(host, at + gap);
  return { at, wait: at - now };
}

/**
 * Waits for this request's turn at its host, in the shared per-exchange pacer (exchange-pacer.ts) under `share`.
 * Returns false, without waiting, when the turn is further off than `maxWaitMs`: the caller then carries on with what
 * it has stored, and the queue is not lengthened. Hosts with no plan go at once.
 */
export async function hostTurn(url: string, maxWaitMs = 6000, share: Share = "other", caller?: Caller): Promise<boolean> {
  // kpm194: a step that saved requests hands the time back; 0 everywhere else. A refusal met meanwhile is obeyed, as after any wait.
  const back = LINE_HOSTS.has(hostOf(url)) ? (standsBack?.() ?? 0) : 0;
  if (back > 0) {
    await new Promise((resolve) => setTimeout(resolve, back));
    if (pausedFor(url)) return false;
  }
  return takeTurn(url, share, maxWaitMs, Date.now(), caller);
}
/** kpm194: how long a Kalshi request stands back before it takes its turn, in ms (kpm194/asks.server.ts); none until that is loaded. */
let standsBack: (() => number) | null = null;
export function easeWith(fn: typeof standsBack): void {
  standsBack = fn;
}
/** For tests: forget the queue. */
export function forgetTurns(): void {
  nextTurn.clear();
  sameAnswers.clear();
  forgetPacer();
}
const sameAnswers = new Map<string, { at: number; got: Promise<Got> }>();
/** Refusals by where they apply (a host, or for Polymarket one endpoint: see pauseKey): when, and until when. */
const refusedAt = new Map<string, { at: number; until: number }>();

export const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};

/** The least pause after a refusal that carried a Retry-After, whatever it asked. */
export const MIN_PAUSE_MS = 30_000;
/** How long a refusal pauses its host or endpoint: what the exchange asked (Retry-After, at least 30 s), else COOL_MS. Pure. */
export const pauseFor = (retrySec: number | null | undefined): number => (typeof retrySec === "number" && retrySec > 0 ? Math.max(MIN_PAUSE_MS, retrySec * 1000) : COOL_MS);

/**
 * Writes down that a host (or a Polymarket endpoint, "gamma-api.polymarket.com/markets") refused, so nothing here
 * asks it again until the pause has passed: what the exchange asked for in Retry-After, else the cooling-off time.
 */
export function noteRefusal(key: string, at = Date.now(), retrySec: number | null = null): void {
  if (!key) return;
  const until = at + pauseFor(retrySec);
  const was = refusedAt.get(key);
  // The newest refusal says how long to keep away; an older one is not let to stretch it.
  if (!was || at >= was.at) refusedAt.set(key, { at, until });
}
/** When the host (or endpoint) last refused, if it is still paused; otherwise null. */
export function refusedSince(key: string, now = Date.now()): number | null {
  const r = refusedAt.get(key);
  return r != null && now < r.until && now >= r.at ? r.at : null;
}
/** Whether a request to this URL must wait: its host, or its own endpoint, refused and is still paused. */
export function pausedFor(url: string, now = Date.now()): boolean {
  const host = hostOf(url);
  const key = pauseKey(url);
  return refusedSince(host, now) != null || (key !== host && refusedSince(key, now) != null);
}
/** Every refusal still pausing, for writing to the database so other server instances keep away too. */
export function refusalsNow(now = Date.now()): Record<string, number> {
  return Object.fromEntries([...refusedAt.entries()].filter(([key]) => refusedSince(key, now) != null).map(([key, r]) => [key, r.at]));
}
/** The same, with when each pause ends. */
export function pausesNow(now = Date.now()): Record<string, { at: number; until: number }> {
  return Object.fromEntries([...refusedAt.entries()].filter(([key]) => refusedSince(key, now) != null));
}
/** The exchanges' hosts (Kalshi and Polymarket, any subdomain). */
export const EXCHANGE_HOST = /(^|\.)(kalshi|polymarket)\.com$/i;
/** The host part of a pause key ("gamma-api.polymarket.com/markets" -> "gamma-api.polymarket.com"). */
export const keyHost = (key: string): string => key.split("/")[0];
/**
 * The refusals worth writing to "exchange-refusals": the exchanges' own hosts only. The in-memory list (bets-guard) also
 * holds every other host a reader on this server was refused by (the connection check's probes, sportsbook lines);
 * writing those here made the source watch read, say, AAA's daily 403 as the Kalshi and Polymarket readers stopping
 * themselves (the recurring alarm of 2026-12-06 to 12-08; Kalshi itself last refused on 2026-12-02). Pure.
 */
export function exchangeRefusals<T>(all: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(all).filter(([key]) => EXCHANGE_HOST.test(keyHost(key))));
}
/** A kept refusal: a time (the old form, paused COOL_MS) or { at, until }. null when it is neither. Pure. */
export function keptPause(value: unknown): { at: number; until: number } | null {
  if (typeof value === "number" && Number.isFinite(value)) return { at: value, until: value + COOL_MS };
  if (value && typeof value === "object" && typeof (value as { at?: unknown }).at === "number" && typeof (value as { until?: unknown }).until === "number") {
    const { at, until } = value as { at: number; until: number };
    return Number.isFinite(at) && Number.isFinite(until) && until >= at ? { at, until: Math.min(until, at + 6 * 3600_000) } : null;
  }
  return null;
}
/** Takes in a refusal another server instance wrote down. */
export function notePause(key: string, pause: { at: number; until: number }): void {
  const was = refusedAt.get(key);
  if (!was || pause.until > was.until) refusedAt.set(key, pause);
}

// kpm3-a: a turn asked for while another process's refusal is running brings that pause here too.
whenPaused((host, at, until) => notePause(host, { at, until }));

/** For tests: forget every refusal. */
export function forgetRefusals(): void {
  refusedAt.clear();
}

export type Got = { status: number; body: unknown; /** True when the request was not sent because the host refused recently. */ skipped?: boolean };

type Init = { timeoutMs?: number; method?: string; headers?: Record<string, string>; body?: string; /** Which share of the exchange's pace this request draws on (exchange-pacer.ts). */ share?: Share; /** audit22: who asks, for the pacer's counts by caller (exchange-pacer.ts CALLERS). */ caller?: Caller };

/**
 * One JSON request that never throws. A refusal is written down and answered as a refusal without asking again
 * while it is paused; a timeout or dropped connection comes back as status 0; an answer that is not JSON (an HTML
 * error page, an empty body) comes back with its status and no body. An unread error body is cancelled so the
 * connection is not left open. Requests to the exchanges take their turn in the shared pacer.
 */
export async function getJson(url: string, init: Init = {}): Promise<Got> {
  if (pausedFor(url)) return { status: 429, body: null, skipped: true };
  const ms = Math.max(500, Math.min(15000, Math.floor(init.timeoutMs ?? 15000)));
  const paced = planOf(hostOf(url)) != null;
  if (PACE_MS[hostOf(url)] && (init.method ?? "GET") === "GET") {
    // The same question asked twice within a few seconds (two visitors opening one page) is sent once.
    const kept = sameAnswers.get(url);
    if (kept && Date.now() - kept.at < SAME_MS) return kept.got;
    const got = sendPaced(url, init, ms);
    sameAnswers.set(url, { at: Date.now(), got });
    if (sameAnswers.size > 400) for (const [k, v] of sameAnswers) if (Date.now() - v.at >= SAME_MS) sameAnswers.delete(k);
    return got;
  }
  if (paced) return sendPaced(url, init, ms);
  return send(url, init, ms);
}

async function sendPaced(url: string, init: Init, ms: number): Promise<Got> {
  // A request whose turn is further off than half its own time limit is not sent: the caller uses stored figures.
  if (!(await hostTurn(url, Math.max(1000, ms / 2), init.share ?? "other", init.caller))) return { status: pausedFor(url) ? 429 : 0, body: null, skipped: true };
  if (pausedFor(url)) return { status: 429, body: null, skipped: true };
  return send(url, init, ms);
}

/** Writes down a refusal from a response: where it applies, the wait asked for, and the count. */
export function noteRefused(url: string, status: number, retryAfter: string | null, share: Share = "other", now = Date.now(), caller?: Caller): void {
  if (!isRefusal(status)) return;
  const key = pauseKey(url) || hostOf(url);
  const sec = retryAfterSec(retryAfter, now);
  noteRefusal(key, now, sec);
  // audit22: with the request's shape, so the health page can say which request an exchange refused (refusedByPath).
  // audit25: and who asked it, when the caller names itself (refusedByCaller).
  count(hostOf(url), share, "refused", now, pathShape(url), caller);
  countRefusal(key, sec, now);
  // kpm3-a: the other server processes are told now, not when this step ends (bets.server.ts saveRefusals).
  if (LINE_HOSTS.has(key)) sharePause(key, now, now + pauseFor(sec));
}

async function send(url: string, init: Init, ms: number): Promise<Got> {
  const host = hostOf(url);
  try {
    const res = await fetch(url, { method: init.method, body: init.body, headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(ms) });
    if (isRefusal(res.status)) {
      if (planOf(host)) noteRefused(url, res.status, res.headers.get("retry-after"), init.share ?? "other", Date.now(), init.caller);
      else noteRefusal(host);
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return { status: res.status, body: null };
    }
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

/** kpm3-a: 418 and 451 too; they were read as a failed answer, so the next request went out as if nothing was said. */
export const isRefusal = (status: number) => status === 429 || status === 403 || status === 418 || status === 451;

/** Milliseconds left before a deadline, never below zero. */
export const timeLeft = (deadline: number, now = Date.now()) => Math.max(0, deadline - now);

// ------------------------------------------------------------------ the stored list

const inUnit = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1 ? x : null);
const nonNegative = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);

/**
 * A bet as it may be stored, or null when it cannot be. A price must be 0 to 1; a bid of nothing or an ask of a
 * dollar is no quote; a bid above the ask is a book caught mid-change and is not a quote either (stored, it would
 * show "yes" and "no" together costing under a dollar). An empty outcome falls back to the question.
 */
export function cleanBet(bet: Bet): Bet | null {
  const id = typeof bet.id === "string" ? bet.id.trim() : "";
  const event = typeof bet.event === "string" ? bet.event.trim() : "";
  if (!id || !event || !bet.eventId) return null;
  let bid = inUnit(bet.bid);
  let ask = inUnit(bet.ask);
  if (bid != null && !(bid > 0)) bid = null;
  if (ask != null && !(ask < 1)) ask = null;
  if (bid != null && ask != null && bid > ask) {
    bid = null;
    ask = null;
  }
  const change = typeof bet.changeDay === "number" && Number.isFinite(bet.changeDay) && Math.abs(bet.changeDay) <= 1 ? bet.changeDay : null;
  const outcome = typeof bet.outcome === "string" && bet.outcome.trim() ? bet.outcome.trim() : event;
  return { ...bet, id, event, outcome, price: inUnit(bet.price), bid, ask, volumeDay: nonNegative(bet.volumeDay), volume: nonNegative(bet.volume), changeDay: change };
}

/** Clean every bet and keep one per exchange and id, the last read. */
export function cleanBets(bets: Bet[]): Bet[] {
  const out = new Map<string, Bet>();
  for (const bet of bets) {
    const clean = cleanBet(bet);
    if (clean) out.set(`${clean.venue}|${clean.id}`, clean);
  }
  return [...out.values()];
}

/** The events read in full this refresh, by exchange: any of their bets not read this time has closed or been settled. */
export function eventsRead(bets: Bet[]): { kalshi: string[]; polymarket: string[] } {
  const out = { kalshi: new Set<string>(), polymarket: new Set<string>() };
  for (const bet of bets) out[bet.venue]?.add(bet.eventId);
  return { kalshi: [...out.kalshi], polymarket: [...out.polymarket] };
}

/**
 * Whether the bets a whole pass of Kalshi's list did not see may be taken off as closed. Only when the pass reached
 * the end of the list without a refusal, read something, and would keep at least as many as it takes off: a list
 * that came back short because the exchange changed its answer must not empty the stored one.
 */
export function mayPrunePass(pass: { whole: boolean; refused: boolean; seenInPass: number; notSeen: number }): boolean {
  return pass.whole && !pass.refused && pass.seenInPass > 0 && pass.notSeen <= pass.seenInPass;
}

export type KalshiStep = { kind: "page"; events: unknown[]; next: string } | { kind: "end"; events: unknown[] } | { kind: "refused" } | { kind: "failed" } | { kind: "restart" };

/**
 * What one answer for a page of Kalshi's list means. A refusal or a failed request stops and keeps the place, so
 * the next refresh carries on from it. Only an answer in the right shape without events (a place the exchange
 * no longer recognises) starts again from the top.
 */
export function kalshiStep(status: number, body: unknown): KalshiStep {
  if (isRefusal(status)) return { kind: "refused" };
  if (status === 400 || status === 404) return { kind: "restart" };
  if (status !== 200 || body == null || typeof body !== "object") return { kind: "failed" };
  const data = body as { events?: unknown; cursor?: unknown };
  if (!Array.isArray(data.events)) return { kind: "restart" };
  const next = typeof data.cursor === "string" ? data.cursor : "";
  return next ? { kind: "page", events: data.events, next } : { kind: "end", events: data.events };
}

/** The age to show for a list: for one exchange, that exchange's last read; for both, the older of the two, so a list one exchange stopped answering for is not shown as fresh. */
export function asOfFor(latest: Array<{ venue: string; at: string | null }>, venue?: string): string | null {
  const known = latest.filter((row) => row.at && (!venue || row.venue === venue)).map((row) => row.at as string);
  if (!known.length) return null;
  return known.sort()[0];
}

// ------------------------------------------------------------------ fields

/**
 * Which stored events are a field: several outcomes of which one will win (audit M9). The exchange's own flag where
 * it is set. Kalshi leaves some real fields unflagged, so there an event whose prices add up to about one counts
 * too, unless two or more of its outcomes read as rungs of one ladder, the same way ("Above 3.1%" and "Above 3.3%",
 * "250 or more" and "300 or more", two "By" dates; one open-ended bucket at each end of a set of ranges is not):
 * two or three open rungs of a ladder can add up to about one by chance, and several can all come true. The one rule
 * for the Kalshi and Polymarket tabs (bets.server.ts FIELDS) and the health picture (bets-health.server.ts).
 * Reads the columns of `bets`; used inside a `group by venue, event_id`.
 */
export const FIELD_RULE_SQL = `(bool_or(exclusive) and count(*) >= 2) or (venue = 'kalshi' and count(*) >= 2 and sum(price) between 0.6 and 1.25
    and count(*) filter (where outcome ~* '^\\s*(above|over|at least|more than|greater than)\\s' or outcome ~* '(or more|or above|or higher|\\+)\\s*$') < 2
    and count(*) filter (where outcome ~* '^\\s*(below|under|less than|fewer than)\\s' or outcome ~* '(or below|or less|or lower|or fewer)\\s*$') < 2
    and count(*) filter (where outcome ~* '^\\s*(by|before)\\s') < 2)`;

/**
 * What the kept question grouping (bet_fields) was worked out from, kept in kv under BET_FIELDS_STATE_KEY: the newest
 * stored bet it saw, when it was worked out, how many groups it kept, and the list's standing figures (facets) taken
 * in the same moment. The lists read this one kv row instead of asking bet_fields and bets for their sizes and ages on
 * every load (database health 2026-12-06).
 */
export const BET_FIELDS_STATE_KEY = "bet-fields-state";
export type BetFieldsState = {
  /** max(bets.seen_at) when the grouping was worked out, as the database wrote it. */
  seen: string | null;
  /** When the grouping was worked out (ms since epoch). */
  at: number;
  /** Groups kept. */
  n: number;
  facets?: {
    latest: Array<{ venue: string; at: string | null }>;
    betCounts: Array<{ venue: string; n: number }>;
    questionCounts: Array<{ venue: string; bets: number; questions: number }>;
    categories: Array<{ venue: string; category: string; n: number }>;
  };
};
export const isBetFieldsState = (x: unknown): x is BetFieldsState =>
  x != null && typeof x === "object" && !Array.isArray(x) && typeof (x as BetFieldsState).at === "number" && typeof (x as BetFieldsState).n === "number" && ((x as BetFieldsState).seen === null || typeof (x as BetFieldsState).seen === "string");

/** The grouping is worked out again at least this often even when no bet changed, since bets pass their closing time. */
export const FIELDS_REDO_MS = 60 * 60_000;
/** How old the kept grouping (and the figures beside it) may be before a list works it out live again. */
export const FIELDS_KEPT_MAX_MS = 2 * 60 * 60_000;

/**
 * Whether the question grouping must be worked out again on this run. It used to be redone on every nudge (several an
 * hour, about 18,000 rows rewritten each time) although the bets change only when the list is refreshed. Now: when
 * nothing is kept, when a bet was stored since, or once an hour.
 */
export function fieldsDue(state: BetFieldsState | null, newestSeen: string | null, now: number): boolean {
  if (!state || state.n <= 0) return true;
  if (!(now - state.at < FIELDS_REDO_MS) || state.at > now + 60_000) return true;
  return (newestSeen ?? null) !== (state.seen ?? null);
}

/** Whether the kept grouping may stand in for the live one on a list load. */
export function fieldsFresh(state: BetFieldsState | null, now: number): boolean {
  return !!state && state.n > 0 && now - state.at < FIELDS_KEPT_MAX_MS && state.at <= now + 60_000;
}

// ------------------------------------------------------------------ grading

/**
 * A bet is `old` once it closed over two weeks ago (kept for the health picture). `ceiling` is set by the caller
 * when the bet's REAL closing time (re-read from the exchange, see liveCloseOf) is more than VOID_CEILING_DAYS ago.
 */
export type Due = { venue: string; id: string; old: boolean; ceiling?: boolean };

/** Days past a bet's real closing time after which a bet the exchange still has not settled is written as void, with the reason "ceiling". */
export const VOID_CEILING_DAYS = 120;

/**
 * What the exchange said about one market, read from a market it actually returned:
 * "yes" / "no" — settled; "void" — the exchange itself says the market was voided or cancelled;
 * "open" — still trading; "pending" — closed but not settled yet (in review, disputed, awaiting the figure).
 */
export type Verdict = "yes" | "no" | "void" | "open" | "pending";

/** Why a row was written as void: the exchange said so, or the long ceiling passed with no settlement. */
export type VoidReason = "exchange-void" | "ceiling" | "exchange-part-value";

export type GradeRow = { venue: string; id: string; yes: boolean | null; reason?: VoidReason };

/**
 * Which results to write. A result is written when the exchange said "yes" or "no". A bet is written as void only
 * when the exchange itself said void or cancelled for that very market, or when the caller marks it past the long
 * ceiling (VOID_CEILING_DAYS after its real close) and the exchange did not just say it is still trading.
 *
 * A missing answer, a refusal, a timeout or an error page is never an answer. In particular a market that was in the
 * batch asked about but did not come back in the reply says nothing at all about that market.
 *
 * The third argument used to be the set of ids in every batch that was answered ("answered"). That set cannot tell a
 * returned market from one left out of the reply (audit C1), so a Set is still accepted for the old caller but writes
 * no voids at all: only a Map of verdicts read from returned markets (readKalshiMarkets / readPolymarketMarkets) can.
 */
export function gradeRows(due: Due[], found: Map<string, boolean>, said: Set<string> | Map<string, Verdict>): GradeRow[] {
  const rows: GradeRow[] = [];
  const done = new Set<string>();
  const verdicts = said instanceof Map ? said : null;
  for (const d of due) {
    const key = `${d.venue}|${d.id}`;
    if (done.has(key)) continue;
    done.add(key);
    if (found.has(key)) {
      rows.push({ venue: d.venue, id: d.id, yes: found.get(key) as boolean });
      continue;
    }
    if (!verdicts) continue;
    const verdict = verdicts.get(key);
    if (verdict === "void") rows.push({ venue: d.venue, id: d.id, yes: null, reason: "exchange-void" });
    else if (d.ceiling === true && verdict !== "open") rows.push({ venue: d.venue, id: d.id, yes: null, reason: "ceiling" });
  }
  return rows;
}

const isoOf = (x: unknown): string | null => {
  const t = typeof x === "string" ? Date.parse(x) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** A market's closing time as the exchange gives it now (Kalshi `close_time`, Polymarket `endDate`), or null. */
export function liveCloseOf(venue: string, m: Record<string, unknown>): string | null {
  return isoOf(venue === "kalshi" ? m.close_time : (m.endDate ?? m.end_date_iso));
}

/** Kalshi's word on one returned market. Only "yes" and "no" settle it; "void" only when Kalshi's own result says void or cancelled. */
export function kalshiVerdict(m: { result?: unknown; status?: unknown }): Verdict {
  const result = typeof m.result === "string" ? m.result.toLowerCase() : "";
  if (result === "yes") return "yes";
  if (result === "no") return "no";
  if (result === "void" || result === "voided" || result === "cancelled" || result === "canceled") return "void";
  const status = typeof m.status === "string" ? m.status.toLowerCase() : "";
  if (status === "active" || status === "open" || status === "initialized" || status === "unopened" || status === "paused") return "open";
  return "pending";
}

/**
 * Polymarket's word on one returned market. Settled one way when one side is paid in full (polymarketResult). "void"
 * only when the market is closed, its resolution is final ("resolved"), and both sides are paid the same (50/50):
 * that is how Polymarket settles a cancelled or unknowable question. Not closed is "open"; anything else is "pending".
 */
export function polymarketVerdict(m: { closed?: unknown; outcomePrices?: unknown; umaResolutionStatus?: unknown }): Verdict {
  const yes = polymarketResult(m);
  if (yes === true) return "yes";
  if (yes === false) return "no";
  if (m.closed !== true) return "open";
  const status = typeof m.umaResolutionStatus === "string" ? m.umaResolutionStatus.toLowerCase() : "";
  if (status !== "resolved") return "pending";
  let prices: unknown = m.outcomePrices;
  try {
    if (typeof prices === "string") prices = JSON.parse(prices);
  } catch {
    return "pending";
  }
  if (Array.isArray(prices) && prices.length === 2 && prices.every((p) => Math.abs(Number(p) - 0.5) < 0.011)) return "void";
  return "pending";
}

export type MarketsRead = { found: Map<string, boolean>; said: Map<string, Verdict>; closes: Map<string, string> };

/** Empty reads, to be filled batch by batch. */
export const emptyRead = (): MarketsRead => ({ found: new Map(), said: new Map(), closes: new Map() });

/**
 * Reads one Kalshi `/markets?tickers=…` reply into `into`. Only markets present in the reply, whose ticker was
 * among those asked, are read; an asked ticker missing from the reply gets no verdict at all.
 */
export function readKalshiMarkets(asked: string[], markets: unknown, into: MarketsRead = emptyRead()): MarketsRead {
  const wanted = new Set(asked);
  for (const m of Array.isArray(markets) ? markets : []) {
    if (!m || typeof m !== "object") continue;
    const ticker = (m as { ticker?: unknown }).ticker;
    if (typeof ticker !== "string" || !wanted.has(ticker)) continue;
    const key = `kalshi|${ticker}`;
    const verdict = kalshiVerdict(m as Record<string, unknown>);
    into.said.set(key, verdict);
    if (verdict === "yes" || verdict === "no") into.found.set(key, verdict === "yes");
    const close = liveCloseOf("kalshi", m as Record<string, unknown>);
    if (close) into.closes.set(key, close);
  }
  return into;
}

/**
 * Reads one Polymarket `/markets?id=…` reply into `into`. Ask with `closed=any` (polymarketGradeUrl), never `closed=true`
 * or no `closed` at all: a market still trading must come back as "open" and a closed one must come back too (audit C1). Only returned markets whose id was asked are read.
 */
export function readPolymarketMarkets(asked: string[], body: unknown, into: MarketsRead = emptyRead()): MarketsRead {
  const wanted = new Set(asked.map(String));
  for (const m of Array.isArray(body) ? body : []) {
    if (!m || typeof m !== "object") continue;
    const raw = (m as { id?: unknown }).id;
    const id = raw == null ? "" : String(raw);
    if (!id || !wanted.has(id)) continue;
    const key = `polymarket|${id}`;
    const verdict = polymarketVerdict(m as Record<string, unknown>);
    into.said.set(key, verdict);
    if (verdict === "yes" || verdict === "no") into.found.set(key, verdict === "yes");
    const close = liveCloseOf("polymarket", m as Record<string, unknown>);
    if (close) into.closes.set(key, close);
  }
  return into;
}

/**
 * The Gamma request that grades Polymarket markets by id. `closed=any` is required: Gamma's /markets returns only open
 * markets when `closed` is omitted ("Omitted or false returns open markets"; `any` includes both states when an id
 * filter is given, at most 100 ids: https://docs.polymarket.com/api-reference/markets/list-markets). Without it every
 * closed market was left out of the reply, so none was graded (Polymarket: 0 graded a day, 3,918 waiting, 2026-12-08).
 * Open markets still come back, as "open" (audit C1).
 */
export function polymarketGradeUrl(ids: string[]): string {
  return `https://gamma-api.polymarket.com/markets?closed=any&limit=100&${ids.slice(0, 100).map((id) => `id=${encodeURIComponent(id)}`).join("&")}`;
}

/**
 * Of the stored Polymarket bets asked about, which the exchange says are no longer trading (closed, or not active)
 * and so may be taken off the list, and which it says are still open. A bet left out of the reply is neither: it
 * stays until the two-day rule takes it off. Pure.
 */
export function staleListedIds(asked: string[], body: unknown): { gone: string[]; open: string[] } {
  const wanted = new Set(asked.map(String));
  const gone: string[] = [];
  const open: string[] = [];
  for (const m of Array.isArray(body) ? body : []) {
    if (!m || typeof m !== "object") continue;
    const raw = (m as { id?: unknown }).id;
    const id = raw == null ? "" : String(raw);
    if (!id || !wanted.has(id)) continue;
    wanted.delete(id);
    if (openOnExchange("polymarket", m as Record<string, unknown>)) open.push(id);
    else gone.push(id);
  }
  return { gone, open };
}

// ------------------------------------------------------------------ grading queue memory (betsnext 2026-12-14)

/**
 * What one grading ask found for one market, kept in bet_grade_checks (migration 0109): a Verdict read from a market
 * the exchange returned, "missing" when the batch was answered but this market was left out of the reply, or "failed"
 * when the batch's request came back with an error page or no answer. A refused request writes nothing.
 */
export type GradeCheck = Verdict | "missing" | "failed";

/**
 * How long after an ask a still-unsettled market waits before it is asked again. The exchange said it is in review or
 * waiting for its figure ("pending"): an hour. It said it is still trading past its date ("open"; Polymarket keeps a
 * market trading until it is resolved): six hours. Left out of the reply or the request failed: no wait, but it goes
 * behind every market never asked and every market asked longer ago.
 */
export const RECHECK_HOURS: Record<GradeCheck, number> = { yes: 0, no: 0, void: 0, pending: 1, open: 6, missing: 0, failed: 0 };

/** How long past its recheck time a market may wait before the wait is ours, not the exchange's (the alert). */
export const GRADE_ALERT_HOURS = 1;

/**
 * bets10: a market the exchange called "open" within FRESH_OPEN.hours of its own close (bet_grade_checks.closes_at, the
 * close the exchange gave when asked) is asked again after FRESH_OPEN.recheck hours, not RECHECK_HOURS.open. Polymarket
 * keeps a market trading past its end date until the result is posted, which for most questions is hours, not days:
 * with a six-hour recheck a result posted an hour after an ask waited five more hours for the site to learn it.
 */
export const FRESH_OPEN = { hours: 24, recheck: 2 } as const;

/**
 * The SQL interval after an ask with verdict column `col` before the market is asked again (RECHECK_HOURS). With
 * `closesCol` (the check row's own closes_at), an "open" answer inside FRESH_OPEN.hours of that close waits
 * FRESH_OPEN.recheck hours instead.
 */
export const recheckSql = (col: string, closesCol?: string): string =>
  closesCol
    ? `case when ${col} = 'open' and ${closesCol} > now() - interval '${FRESH_OPEN.hours} hours' then interval '${FRESH_OPEN.recheck} hours' ${Object.entries(RECHECK_HOURS).filter(([, h]) => h > 0).map(([v, h]) => `when ${col} = '${v}' then interval '${h} hours'`).join(" ")} else interval '0 hours' end`
    : `case ${col} ${Object.entries(RECHECK_HOURS).filter(([, h]) => h > 0).map(([v, h]) => `when '${v}' then interval '${h} hours'`).join(" ")} else interval '0 hours' end`;

/**
 * SQL: true when a closed, ungraded market with check alias `c` (left joined, may be null) and close expression
 * `closes` is waiting on US: never asked though it has been due (2 hours after its close) for over GRADE_ALERT_HOURS, or
 * asked once and not asked again within GRADE_ALERT_HOURS of its recheck time. False means it was asked in time and the
 * exchange has not settled it yet. kpm198: the recheck time is that of its entry while its switch is on (kpm198/waits.ts).
 */
export const overdueSql = (c: string, closes: string): string =>
  `(case when ${c}.asked_at is null then ${closes} < now() - interval '${2 + GRADE_ALERT_HOURS} hours'
     else ${c}.asked_at < now() - ${waitSql(c, closes, recheckSql(`${c}.verdict`, `${c}.closes_at`))} - interval '${GRADE_ALERT_HOURS} hours' end)`;

/**
 * The rows to keep in bet_grade_checks after one grading pass: every market in a batch that was answered gets what the
 * exchange said of it (or "missing"), every market in a batch whose request failed gets "failed". Markets never asked
 * (a refusal, out of time) get nothing, so they keep their place at the head of the queue. `part` (kpm198): the bets Kalshi
 * settled at a part of a dollar, kept under that word instead of "pending"; none while its switch is off. Pure.
 */
export function gradeChecks(batches: Array<{ venue: string; ids: string[]; outcome: "answered" | "failed" | "unasked" }>, read: MarketsRead, part: ReadonlySet<string> = new Set()): Array<{ venue: string; id: string; verdict: GradeCheck | "part"; closes: string | null }> {
  const out: Array<{ venue: string; id: string; verdict: GradeCheck | "part"; closes: string | null }> = [];
  for (const b of batches) {
    if (b.outcome === "unasked") continue;
    for (const id of b.ids) {
      const key = `${b.venue}|${id}`;
      const said: GradeCheck = b.outcome === "failed" ? "failed" : (read.said.get(key) ?? "missing"), verdict = said === "pending" && part.has(key) ? "part" : said;
      out.push({ venue: b.venue, id, verdict, closes: read.closes.get(key) ?? null });
    }
  }
  return out;
}

/** Whether a bet whose real closing time is `closesAt` is past the void ceiling at `now`. An unknown time never is. */
export function pastCeiling(closesAt: string | null | undefined, now = Date.now()): boolean {
  const t = closesAt ? Date.parse(closesAt) : NaN;
  return Number.isFinite(t) && now - t > VOID_CEILING_DAYS * 86400000;
}

/**
 * How one row of the events ledger (estimates kind "crowd") should be settled from Kalshi's answer about its ticker
 * (audit C3). `failed` is true when the request threw or was not sent (a refusal, cooling off, a full queue, a
 * timeout): that is no answer, and nothing is settled. A yes or no settles. Void only when Kalshi's own answer says
 * void, or when the row is past the long ceiling and Kalshi does not say it is still trading.
 */
export function crowdSettlement(input: { failed: boolean; market: { result?: unknown; status?: unknown } | null | undefined; dueAt: string; now?: number }):
  | { settle: false }
  | { settle: true; hit: boolean | null; reason?: VoidReason } {
  if (input.failed || !input.market || typeof input.market !== "object") return { settle: false };
  const verdict = kalshiVerdict(input.market);
  if (verdict === "yes") return { settle: true, hit: true };
  if (verdict === "no") return { settle: true, hit: false };
  if (verdict === "void") return { settle: true, hit: null, reason: "exchange-void" };
  // algo2 (2026-12-27): Kalshi settles a contract it cancels (a player who did not play, a tied game) at a part value,
  // with the result word "scalar" (src5/sig12: the props gate's 36 such units). That is final and neither yes nor no, so
  // the row is closed as void with its own reason and kept out of every score, as before. Without this the row waited
  // for the 120-day ceiling: 164 Props and 2 NFL crowd rows due 12-08 to 12-22 sat ungraded, every one a whole player's
  // or game's set with no sibling graded (KXNFLGAME-26DEC20BALPIT: the 12-20 tie).
  if (partValue(input.market)) return { settle: true, hit: null, reason: "exchange-part-value" };
  if (verdict !== "open" && pastCeiling(input.dueAt, input.now ?? Date.now())) return { settle: true, hit: null, reason: "ceiling" };
  return { settle: false };
}

/** Whether Kalshi settled the market at a part value ("scalar"): final, neither yes nor no. */
export function partValue(m: { result?: unknown; status?: unknown }): boolean {
  return typeof m.result === "string" && m.result.toLowerCase() === "scalar";
}

/** How a closed Polymarket market settled: "yes" or "no" when one side is paid in full, else null (not settled, or split). */
export function polymarketResult(m: { closed?: unknown; outcomePrices?: unknown; umaResolutionStatus?: unknown }): boolean | null {
  if (m.closed !== true) return null;
  // A market still in dispute is not settled, whatever its last prices.
  if (typeof m.umaResolutionStatus === "string" && m.umaResolutionStatus && m.umaResolutionStatus.toLowerCase() !== "resolved") return null;
  let prices: unknown = m.outcomePrices;
  try {
    if (typeof prices === "string") prices = JSON.parse(prices);
  } catch {
    return null;
  }
  if (!Array.isArray(prices) || prices.length !== 2) return null;
  const first = Number(prices[0]);
  const second = Number(prices[1]);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return null;
  if (first >= 0.99 && second <= 0.01) return true;
  if (first <= 0.01 && second >= 0.99) return false;
  return null;
}

/** How a Kalshi market settled: only "yes" and "no" count; anything else (void, not yet settled, a scalar result) is null. */
export function kalshiResult(m: { result?: unknown }): boolean | null {
  return m.result === "yes" ? true : m.result === "no" ? false : null;
}

// ------------------------------------------------------------------ the kv cache

/** A kept value read back from the kv table, or null when it is missing, not JSON, or not the expected shape. */
export function parseKept<T>(value: unknown, ok: (x: unknown) => x is T): T | null {
  let v = value;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  return ok(v) ? v : null;
}

const isObj = (x: unknown): x is Record<string, unknown> => x != null && typeof x === "object" && !Array.isArray(x);
export const isOutsideReads = (x: unknown): x is { reads: unknown[]; asked: number; at: string } => isObj(x) && Array.isArray(x.reads) && typeof x.asked === "number" && typeof x.at === "string";
export const isMediaRead = (x: unknown): x is { found: number; outlets: number; days: number; named: unknown[]; likely: number; unlikely: number; headlines: unknown[]; at: string } =>
  isObj(x) && typeof x.found === "number" && typeof x.outlets === "number" && typeof x.days === "number" && Array.isArray(x.named) && typeof x.likely === "number" && typeof x.unlikely === "number" && Array.isArray(x.headlines);
export const isHoldingContext = (x: unknown): x is { lines: unknown[]; at: string } => isObj(x) && Array.isArray(x.lines) && typeof x.at === "string";
export const isCover = (x: unknown): x is { kalshiWhole: boolean; kalshiPages: number; polymarketEvents: number; refused: boolean } => isObj(x) && typeof x.kalshiWhole === "boolean" && typeof x.refused === "boolean";

/**
 * Stale while error: a fresh read that came back empty does not replace a kept one that had something, unless the
 * kept one is over a day old. Sources that time out answer "nothing", and that must not wipe what they said an hour ago.
 */
export function keepOld<T>(fresh: T, old: T | null, oldAgeHours: number, isEmpty: (x: T) => boolean): boolean {
  return old != null && isEmpty(fresh) && !isEmpty(old) && Number.isFinite(oldAgeHours) && oldAgeHours < 24;
}

/** Shares one promise between callers asking for the same key at once, so two visitors do not fill one entry twice. */
export function sharedFill<T>(inflight: Map<string, Promise<T>>, key: string, fill: () => Promise<T>): Promise<T> {
  const running = inflight.get(key);
  if (running) return running;
  const p = fill().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// ------------------------------------------------------------------ one question

/** Whether an exchange's live answer for one market says it is still trading. */
export function openOnExchange(venue: string, m: Record<string, unknown>): boolean {
  if (venue === "kalshi") return m.status === "active" || m.status === "open";
  return m.closed !== true && m.active !== false;
}

/** How live a question's quotes are: live only when at least one outcome came from the exchange just now, and how many did not. */
export function liveState(outcomes: Array<{ fresh?: boolean }>): { live: boolean; stale: number } {
  const fresh = outcomes.filter((o) => o.fresh === true).length;
  return { live: fresh > 0, stale: outcomes.length - fresh };
}

/** A question key as the list writes it: "e:" for a field of outcomes or "b:" for one bet, then an id. null when it is not one. */
export function parseKey(key: unknown): { field: boolean; id: string } | null {
  if (typeof key !== "string") return null;
  const m = /^([eb]):(.{1,120})$/.exec(key);
  if (!m || !m[2].trim()) return null;
  return { field: m[1] === "e", id: m[2] };
}

/**
 * audit16: the listings a written "Best bets right now" row names (both legs, and the other exchange's listing), as
 * gradeBets reads them into its queue (bets.server.ts), with the row's due time as their close: venue, id, closes_at.
 */
export const BEST_BET_LEGS_SQL = (days: number) => `select l.venue, l.id, e.due_at from estimates e
                cross join lateral jsonb_to_recordset(coalesce(e.detail->'legs', '[]'::jsonb) || case when e.detail->'other' is null or jsonb_typeof(e.detail->'other') <> 'object' then '[]'::jsonb else jsonb_build_array(e.detail->'other') end) as l(venue text, id text)
                where e.kind = 'best-bet' and e.graded_at is null and e.due_at > now() - interval '${days} days' and l.id <> ''`;
