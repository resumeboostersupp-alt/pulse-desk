// Guards for everything the Kalshi and Polymarket pages read from outside: the exchanges, the outside sources,
// and the kv cache. Kept apart from the database and the server so each rule can be tested on made-up answers:
// a refusal, a timeout, an HTML error page, a changed shape, a price outside 0 to 1, a bid above the ask.
import type { Bet } from "./bets.ts";

// ------------------------------------------------------------------ requests

/**
 * After an exchange refuses (429 or 403), it is not asked again from this server for this long. Fifteen minutes,
 * down from thirty: requests to Kalshi are now paced (PACE_MS below), which is what keeps refusals rare, so a shorter
 * wait costs little and the stored prices are fresher after one.
 */
export const COOL_MS = 15 * 60000;

/**
 * The least time between two requests to a host from this server, in milliseconds. Kalshi refuses bursts; every
 * request to it, from any part of the site, takes its turn in one queue. A host not named here is not paced.
 */
export const PACE_MS: Record<string, number> = { "api.elections.kalshi.com": 400 };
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
 * Waits for this request's turn at its host. Returns false, without waiting, when the turn is further off than
 * `maxWaitMs`: the caller then carries on with what it has stored, and the queue is not lengthened.
 */
export async function hostTurn(url: string, maxWaitMs = 6000): Promise<boolean> {
  const host = hostOf(url);
  const gap = PACE_MS[host];
  if (!gap) return true;
  const now = Date.now();
  const due = Math.max(now, nextTurn.get(host) ?? 0);
  if (due - now > maxWaitMs) return false;
  nextTurn.set(host, due + gap);
  if (due > now) await new Promise((resolve) => setTimeout(resolve, due - now));
  return true;
}
/** For tests: forget the queue. */
export function forgetTurns(): void {
  nextTurn.clear();
  sameAnswers.clear();
}
const sameAnswers = new Map<string, { at: number; got: Promise<Got> }>();
const refusedAt = new Map<string, number>();

export const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};
/** Writes down that a host refused, so nothing here asks it again until the cooling-off time has passed. */
export function noteRefusal(host: string, at = Date.now()): void {
  if (host) refusedAt.set(host, Math.max(refusedAt.get(host) ?? 0, at));
}
/** When the host last refused, if that was within the cooling-off time; otherwise null. */
export function refusedSince(host: string, now = Date.now()): number | null {
  const at = refusedAt.get(host);
  return at != null && now - at < COOL_MS && now >= at ? at : null;
}
/** Every refusal still cooling off, for writing to the database so other server instances keep away too. */
export function refusalsNow(now = Date.now()): Record<string, number> {
  return Object.fromEntries([...refusedAt.entries()].filter(([host]) => refusedSince(host, now) != null));
}
/** For tests: forget every refusal. */
export function forgetRefusals(): void {
  refusedAt.clear();
}

export type Got = { status: number; body: unknown; /** True when the request was not sent because the host refused recently. */ skipped?: boolean };

/**
 * One JSON request that never throws. A refusal is written down and answered as a refusal without asking again
 * while it cools off; a timeout or dropped connection comes back as status 0; an answer that is not JSON (an HTML
 * error page, an empty body) comes back with its status and no body. An unread error body is cancelled so the
 * connection is not left open.
 */
export async function getJson(url: string, init: { timeoutMs?: number; method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Got> {
  const host = hostOf(url);
  if (refusedSince(host) != null) return { status: 429, body: null, skipped: true };
  const ms = Math.max(500, Math.min(15000, Math.floor(init.timeoutMs ?? 15000)));
  if (PACE_MS[host] && (init.method ?? "GET") === "GET") {
    // The same question asked twice within a few seconds (two visitors opening one page) is sent once.
    const kept = sameAnswers.get(url);
    if (kept && Date.now() - kept.at < SAME_MS) return kept.got;
    const got = sendPaced(url, init, ms);
    sameAnswers.set(url, { at: Date.now(), got });
    if (sameAnswers.size > 400) for (const [k, v] of sameAnswers) if (Date.now() - v.at >= SAME_MS) sameAnswers.delete(k);
    return got;
  }
  return send(url, init, ms);
}

async function sendPaced(url: string, init: { method?: string; headers?: Record<string, string>; body?: string }, ms: number): Promise<Got> {
  // A request whose turn is further off than half its own time limit is not sent: the caller uses stored figures.
  if (!(await hostTurn(url, Math.max(1000, ms / 2)))) return { status: 0, body: null, skipped: true };
  if (refusedSince(hostOf(url)) != null) return { status: 429, body: null, skipped: true };
  return send(url, init, ms);
}

async function send(url: string, init: { method?: string; headers?: Record<string, string>; body?: string }, ms: number): Promise<Got> {
  const host = hostOf(url);
  try {
    const res = await fetch(url, { method: init.method, body: init.body, headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(ms) });
    if (res.status === 429 || res.status === 403) noteRefusal(host);
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return { status: res.status, body: null };
    }
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

export const isRefusal = (status: number) => status === 429 || status === 403;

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

// ------------------------------------------------------------------ grading

export type Due = { venue: string; id: string; old: boolean };

/**
 * Which results to write. A result is written only when the exchange said "yes" or "no". A bet is written as void
 * only when it closed over two weeks ago AND the request that asked about it was answered in the right shape;
 * a refusal, a timeout or an error page says nothing about the bet and writes nothing.
 */
export function gradeRows(due: Due[], found: Map<string, boolean>, answered: Set<string>): Array<{ venue: string; id: string; yes: boolean | null }> {
  const rows: Array<{ venue: string; id: string; yes: boolean | null }> = [];
  const done = new Set<string>();
  for (const d of due) {
    const key = `${d.venue}|${d.id}`;
    if (done.has(key)) continue;
    done.add(key);
    if (found.has(key)) rows.push({ venue: d.venue, id: d.id, yes: found.get(key) as boolean });
    else if (d.old && answered.has(key)) rows.push({ venue: d.venue, id: d.id, yes: null });
  }
  return rows;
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
