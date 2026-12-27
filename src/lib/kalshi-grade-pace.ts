// bets12: how the props graders ask Kalshi for settlements (props-agree.server.ts, props-book-line.server.ts).
//
// Cause found 2026-12-22: the props-agree grader asked Kalshi about every open unit on every collector run (about 3 s,
// graded 0 each time), after the crowd grader's 24 s of Kalshi asks. At 14:39Z Kalshi answered 429, the grader caught it
// as "props agree grading failed: Kalshi 429", and /api/health called it a step that failed for a new reason (four
// times in seven days; props-book's grader once, "cooling off after a refusal"). Two changes, one rule for both:
//  1. a unit asked within the last hour is not asked again (the crowd grader's rule, ledger.server.ts M5), so each run
//     asks only what is due;
//  2. Kalshi's own wait signals (429, the cooling-off pause after one, a full queue) end the run's asking and say
//     "partial ... the rest wait for the next run": a step cut short (degraded), not a new failure. Anything else still
//     reads "failed". A long Kalshi refusal still shows on /api/health through its own check (Kalshi's list age, 120 min).
// Settlements, the 14-day close and every scored figure are unchanged: only when the exchange is asked changes.

/** A unit asked about this recently is not asked again this run. */
export const GRADE_ASK_GAP_MS = 3600_000;

/** Kalshi asking us to wait (odds.functions.ts kalshi: a 429/other refusal status, the guard's pause, a full queue). */
export function kalshiWaitReason(error: unknown): string | null {
  const text = error instanceof Error ? error.message : String(error ?? "");
  // weak5: a grader that followed another's wait says whose it was ("..., met by grade crowd this run").
  const met = /\(met by ([a-z ]{1,40}) this run; not asked again\)$/.exec(text)?.[1];
  const tail = met ? `, met by ${met} this run` : "";
  if (/^Kalshi 429\b/.test(text)) return `Kalshi asked us to wait (429)${tail}`;
  if (/^Kalshi is cooling off/i.test(text)) return `Kalshi is cooling off${tail}`;
  if (/^Kalshi queue is full/i.test(text)) return `Kalshi's queue was full${tail}`;
  return null;
}

// weak5 (W5, 2026-12-24): one shared grading wait for the Kalshi graders. The graders run one after another in a run
// (ledger.server.ts collectorSteps: grade crowd, grade props book, then grade props agree), each through the same paced
// reader. A cool-off already stops a later grader at once (odds.functions.ts kalshi checks pausedFor first), but a full
// queue does not: each grader waited its own 8 s for a turn (hostTurn) and then wrote its own "partial", so one
// crowded queue cost the grade lane (264 of 264 s at its graders' worst, jobs/lanes.test.ts) up to 16 s more and showed
// as two or three separate stops for one cause. Now the first grader to meet a Kalshi wait in readSettlements notes it
// here; a grader that opts in (the real exchange reader, not a test's fake) asks nothing while the note is fresh and
// says whose wait it is following. Never more requests: only fewer, and only for the rest of the run.

/** How long one grader's Kalshi wait stands for the next ones: a collector run's limit (270 s), so it is one run's. */
export const SHARED_WAIT_MS = 270_000;

type SharedWait = { at: number; reason: string; step: string };
const SHARED = Symbol.for("pulse-desk.kalshi-grade-pace.shared-wait");
const box = (): { wait: SharedWait | null } => ((globalThis as Record<symbol, { wait: SharedWait | null } | undefined>)[SHARED] ??= { wait: null });

/** Kalshi asking us to wait, in either reader's words (odds.functions.ts "Kalshi ...", ledger.server.ts "Upstream ..."). */
function anyWaitReason(error: unknown): string | null {
  const text = error instanceof Error ? error.message : String(error ?? "");
  if (/^(Kalshi|Upstream) 429\b/.test(text)) return "Kalshi asked us to wait (429)";
  if (/^(Kalshi|Upstream) (is )?cooling off/i.test(text)) return "Kalshi is cooling off";
  if (/^(Kalshi|Upstream) queue is full/i.test(text)) return "Kalshi's queue was full";
  return null;
}

/** The standing shared wait, or null when none was met in the last SHARED_WAIT_MS. */
export function sharedGradeWait(now: number = Date.now()): SharedWait | null {
  const w = box().wait;
  return w && now - w.at >= 0 && now - w.at < SHARED_WAIT_MS ? w : null;
}

/** For tests and a new run: forget the shared wait. */
export function resetSharedGradeWait(): void {
  box().wait = null;
}

/** The error a grader that follows a standing wait stops on: read by kalshiWaitReason as the same wait, never a fault. */
export function followedWaitError(w: SharedWait): Error {
  const lead = w.reason === "Kalshi asked us to wait (429)" ? "Kalshi 429" : w.reason === "Kalshi is cooling off" ? "Kalshi is cooling off" : "Kalshi queue is full";
  return new Error(`${lead} (met by ${w.step} this run; not asked again)`);
}

/** The ISO time before which a unit's last check is old enough to ask again. */
export function askedBefore(now: number): string {
  return new Date(now - GRADE_ASK_GAP_MS).toISOString();
}

/** The grader's note when Kalshi asked it to wait part-way. Reads as a step cut short, never as failed. */
export function partialNote(step: string, graded: number, reason: string): string {
  return `${step} graded ${graded}; partial: ${reason}, the rest wait for the next run`;
}

// audit13 2026-12-23: the three graders that read Kalshi settlements one market at a time (the crowd record in
// ledger.server.ts, props agree, props-book) ask for them in lists instead. GET /markets?tickers=a,b,c answers up to
// 100 markets in one request (the bets grader, bets.server.ts gradeBets, has asked this way since 2026-12-07 and grades
// about 10,000 a day with it). What the code showed: the crowd grader sent one GET /markets/{ticker} per ticker, at
// most 60 a run, over only the 400 oldest open rows (its hour-gap memory lives in one server process and is lost on a
// cold start), which fits the 156 crowd rows past due by over 3 days read on 2026-12-23 and the step's median 24 s;
// and a ticker Kalshi no longer serves (404) failed the whole props run. One request now asks
// what sixty did. The exchange is never asked faster: every request still takes its turn in the same pacer.

/** Tickers in one settlement request (the bets grader's batch; well under the 100 a reply holds and the URL limit). */
export const SETTLE_TICKERS_PER_ASK = 60;

/** What a settlement read uses of a Kalshi market. */
export type SettleMarket = { ticker?: string; result?: string; status?: string; expiration_value?: string; /** algo2: a part-value ("scalar") settlement's figure. */ settlement_value_dollars?: string };

/** The Kalshi path that asks for these tickers' markets in one request. */
export const settlePath = (tickers: string[]): string => `/markets?limit=100&tickers=${tickers.map(encodeURIComponent).join(",")}`;

export type SettleRead = {
  /** Each answered ticker's market. A ticker asked but left out of the reply is in `asked` and not here: no answer. */
  markets: Map<string, SettleMarket>;
  /** Tickers in a batch the exchange answered. */
  asked: Set<string>;
  /** Requests sent. */
  requests: number;
  /** The error that stopped the asking (a refusal, a pause, a failed request), or null. */
  error: unknown;
  /** True when the time ran out before every batch was asked. */
  outOfTime: boolean;
};

/**
 * Asks Kalshi for every ticker's market, SETTLE_TICKERS_PER_ASK a request, in order, through `get` (a paced reader that
 * takes a path and throws on a refusal or a failed request). Stops at the first error or when `until` passes, and
 * returns what it has. Never throws.
 */
export async function readSettlements(get: (path: string) => Promise<unknown>, tickers: string[], until = Infinity, now: () => number = Date.now, shared: { step: string; follow: boolean } | null = null): Promise<SettleRead> {
  const out: SettleRead = { markets: new Map(), asked: new Set(), requests: 0, error: null, outOfTime: false };
  const list = [...new Set(tickers.filter((t) => typeof t === "string" && t))];
  // weak5: a grader that follows the shared wait asks nothing while another grader's wait of this run stands.
  const standing = shared?.follow && list.length ? sharedGradeWait(now()) : null;
  if (standing) {
    out.error = followedWaitError(standing);
    return out;
  }
  for (let i = 0; i < list.length; i += SETTLE_TICKERS_PER_ASK) {
    if (now() > until) {
      out.outOfTime = true;
      break;
    }
    const batch = list.slice(i, i + SETTLE_TICKERS_PER_ASK);
    let body: unknown;
    try {
      out.requests += 1;
      body = await get(settlePath(batch));
    } catch (error) {
      out.error = error;
      // Only a grader on the real reader sets it (a test's fake never does); the crowd grader joins once ledger.server.ts
      // passes its step (weak5-ledger-shared-wait.patch).
      const reason = shared?.follow ? anyWaitReason(error) : null;
      if (reason && shared) box().wait = { at: now(), reason, step: shared.step };
      break;
    }
    const wanted = new Set(batch);
    const markets = (body as { markets?: unknown } | null)?.markets;
    for (const m of Array.isArray(markets) ? markets : []) {
      const t = (m as SettleMarket | null)?.ticker;
      if (typeof t === "string" && wanted.has(t)) out.markets.set(t, m as SettleMarket);
    }
    for (const t of batch) out.asked.add(t);
  }
  return out;
}
