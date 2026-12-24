// How long the host lets one server function run, and the shares of it the exchanges' run may use. One number sets
// both: vite.config.ts writes FUNCTION_MAX_SECONDS into the Vercel build output (nitro's `vercel.functions.
// maxDuration`, which lands in every function's .vc-config.json), and the exchanges' run (runBets) and the forward
// record's outside reads derive their time budgets from it here, so THEY never plan for more time than the host gives.
//
// The collector (runCollector in ledger.server.ts) keeps to its share of a nudge too: collector-budget.ts derives its
// deadline from TICK_MS below (less COLLECTOR_BETS_RESERVE_MS for the exchanges' run after it), skips any step that
// would start with too little time left, and gives the heavy downloads a ceiling each (audit 2026-12, C1).
//
// Why 300 seconds: Vercel's Hobby plan with Fluid compute (the default for projects, and switched on explicitly in
// vercel.json with "fluid": true) allows a function at most 300 s. Without Fluid compute the Hobby ceiling is 60 s,
// and a deployment asking for more is refused at build time, which is why vercel.json turns Fluid on.

/** The longest one function may run on the host, in seconds (Vercel Hobby with Fluid compute). */
export const FUNCTION_MAX_SECONDS = 300;
export const FUNCTION_MAX_MS = FUNCTION_MAX_SECONDS * 1000;

/**
 * The routes the scheduled jobs call (GitHub workflows and the Vercel cron), each built as its own Vercel function
 * (nitro's `vercel.functionRules` in vite.config.ts) so a job never shares a running instance with the pages.
 *
 * Why (tabs8, 2026-12-19): every route ran in the one server function, and Fluid compute packs concurrent requests
 * into the same instance. A job holds that instance's database connections (one pool of 10) and its event loop for
 * up to 300 s, so the pages' store reads queued behind it. The live check of 2026-12-19 18:27 UTC caught Today's
 * "Start here" and "Since the close" still "Reading…" after 15 s on both widths while the :37 collector lanes and the
 * :41 Marketstack job ran (/api/jobs and /api/tick); the run at 15:52, between job windows, settled Today in 2–6 s.
 * A route listed here keeps its address; only the instance that answers it changes.
 */
export const JOB_ROUTES = ["/api/jobs", "/api/tick", "/api/collect", "/api/health/daily", "/api/sources", "/api/sentiment7", "/api/bets14"] as const;

/** Kept back from the host's limit for answering, the last database writes and a slow cold start. */
export const FUNCTION_SAFETY_MS = 30_000;

/** The whole nudge (/api/tick): the collector and then the exchanges, together. The exchanges and the collector (collector-budget.ts) both keep to it. */
export const TICK_MS = FUNCTION_MAX_MS - FUNCTION_SAFETY_MS;

/**
 * The exchanges' run when called on its own (/api/collect?only=bets): the same ceiling as a whole tick. A tick
 * gives it whatever the collector left, never more than this.
 */
export const BETS_RUN_MS = TICK_MS;

/**
 * The most the forward record's reading of outside sources may take in one run. Not the whole remainder: a run
 * that waits on slow sources for minutes every quarter hour would spend most of the plan's monthly memory-hours
 * (Hobby includes 360 GB-hours; a 2 GB function busy 4.5 minutes in every 15 would use about 430), so this share
 * is sized to the work, about a hundred questions, not to the ceiling.
 */
export const OUTSIDE_RUN_MS = 100_000;

/**
 * The shares of the exchanges' run, each a ceiling: refreshing the lists, grading closed bets, the cross-exchange check,
 * and (audit20) the outside marks. The outside marks were given the run's whole end (capped only by OUTSIDE_RUN_MS,
 * 100 s), so a slow pass could take everything after the gap check and leave the bet models, picks, bet media and
 * strategy "skipped: out of time". The five bets notes kept at 13:00Z on 2026-12-24 (10:39Z to 12:39Z) asked 5 to 21
 * questions in 5 to 13 s; 45 s is over three times the slowest, and its questions keep their turn for a later run.
 */
// audit21: the gap check's share is 45 s, not 30 s. It read Kalshi's book for at most 12 pairs and took 7.0 s in each of
// the five bets notes kept at 19:30Z on 2026-12-24; it now reads one for every listed pair with a live gap (up to 60,
// owner yes 2026-12-24), at the pacer's 2.5 a second about 24 s more, and stops reading at its own time either way.
export const BETS_SHARES = { refresh: 32_000, grade: 12_000, gaps: 45_000, outside: 45_000, /** Grading is skipped with less than this left. */ gradeFloor: 6_000 } as const;
