// The database side of the bets verdict (bet-verdict.ts holds every rule). Requests: NONE to either exchange or any
// other host. One context per server instance and database, kept five minutes: the record cells (kv bet-value-record,
// worked out at most every six hours by one caller), the outside fair values (kv bet-models-live, written by the bet
// models step), this rule's own graded record (kv bets5-verdict-record, written by its job) and the related register
// entries' verdicts (the test ledger, read in the bundle). A failed read leaves that edge out, never an error.
import type { Sql } from "@/lib/db";
import { RELATED, RELATED_NAMES, VERDICT_ID, type EdgeKind, type FairRef, type HitSummary, type RecordIn } from "@/lib/bet-verdict";
import type { RecordCell } from "@/lib/bet-value";

export const VERDICT_CTX_KEPT_MS = 5 * 60_000;
/** kv key of this rule's graded record (written by the bets5-verdicts job). */
export const RECORD_KEY = "bets5-verdict-record";

export type VerdictContext = { /** kpm180: the switch card-when is on, so the board with no BUY may name a later look of a test. */ afterWords?: boolean; /** kpm5: the sources Kalshi lists for its series, for the rule check of a matched pair. */ series?: import("@/lib/best-bets").SeriesSources | null; /** kpm5: matched pairs whose rules pay on different things, by the Kalshi listing (pair-check.server.ts pairReads). */ pays?: ReadonlyMap<string, readonly string[]>; /** kpm192: matched pairs whose rules differ on, or leave open, a point that matters. */ points?: import("@/lib/pair-check.server").PairReads["points"]; at: number; cells: RecordCell[]; refs: Map<string, FairRef>; record: RecordIn; /** bets6: the ladder edge's record line and its few words (kv bets6-ladder-record); absent before its job ran. */ ladderLine?: string | null; ladderWords?: string | null; /** bets7: the history v2 backtest's judgement and cells (kv bets7-history-v2); null before its first judged run. */ historyGate?: import("@/lib/bets7").HistoryGate | null; /** bets8: the v2 history BUYs' own forward record line (kv bets8-forward-record); absent before its job ran. */ v2Line?: string | null; /** buys14: our own forecasts as BUYs; null until one of their after-fee tests has passed. */ own?: import("@/lib/buys14/own-buy").OwnBuys | null; /** algo29: what the line under a BUY on a running game is made from; null while its switch is off. */ scores?: import("@/lib/algo29/show").KeptLines | null; /** kpm158: our own chance on each daily Bitcoin and Ether question; null while its switch is off. */ coins?: import("@/lib/kpm158/show").KeptCoins | null; /** kpm158: the group "Coins"; null until its live test has passed. */ coinBuys?: import("@/lib/kpm158/coin-buy").CoinBuys | null; /** kpm166: the bookmakers' line on each game's question; null while both page switches are off. */ gameLines?: import("@/lib/kpm166/show").ShownLines | null };
/** kv key of the ladder edge's record (written by the bets5-verdicts job since bets6). */
export const LADDER_RECORD_KEY = "bets6-ladder-record";

async function ladderLine(sql: Sql): Promise<{ line: string; words: string | null } | null> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [LADDER_RECORD_KEY]).catch(() => [])) as Array<{ value: unknown }>;
  const v = row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { registerId?: string; line?: unknown; words?: unknown } | null) : null;
  return v && v.registerId === "2026-12-19-bets6-ladder-forward" && typeof v.line === "string" ? { line: v.line, words: typeof v.words === "string" ? v.words : null } : null;
}

/** bets8: the v2 history BUYs' forward record line (2026-12-20-bets8-history-v2-forward), or null before its job ran. */
async function v2ForwardLine(sql: Sql): Promise<string | null> {
  const [row] = (await sql.query(`select value from kv where key = 'bets8-forward-record'`).catch(() => [])) as Array<{ value: unknown }>;
  const v = row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { "history-v2"?: { registerId?: unknown; line?: unknown } } | null) : null;
  const c = v?.["history-v2"];
  return c && c.registerId === "2026-12-20-bets8-history-v2-forward" && typeof c.line === "string" ? c.line : null;
}

const FAMILY_STATE: Record<string, string> = { collecting: "collecting, judged 2027-06-30", passed: "passed", "no edge": "no edge", "too few to tell": "too few to tell" };

async function relatedVerdicts(): Promise<RecordIn["related"]> {
  const { verdictFor, LEDGER } = await import("@/lib/test-ledger");
  const ids = [...new Set(Object.values(RELATED).flat())];
  const out: NonNullable<RecordIn["related"]> = {};
  await Promise.all(
    ids.map(async (id) => {
      const v = await verdictFor(id, []).catch(() => null);
      if (v) out[id] = { name: RELATED_NAMES[id] ?? LEDGER[id]?.name ?? id, verdict: v.verdict };
    }),
  );
  return out;
}

/** This rule's own record per edge kind, as its job keeps it in kv; absent before the first grading. */
export async function ownRecord(sql: Sql): Promise<RecordIn["own"]> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [RECORD_KEY]).catch(() => [])) as Array<{ value: unknown }>;
  if (!row) return undefined;
  const v = (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { registerId?: string; cells?: Record<string, { graded?: unknown; mean?: unknown; state?: unknown }>; hits?: Record<string, unknown> } | null;
  if (!v || v.registerId !== VERDICT_ID || !v.cells) return undefined;
  const out: NonNullable<RecordIn["own"]> = {};
  for (const k of ["cross", "history", "fair"] as EdgeKind[]) {
    const c = v.cells[k];
    if (!c) continue;
    const mean = Number(c.mean);
    out[k] = { graded: Number(c.graded) || 0, mean: c.mean == null || !Number.isFinite(mean) ? null : mean, state: String(c.state ?? "collecting"), hits: hitOf(v.hits?.[k]) };
  }
  return out;
}

const numOrNull = (x: unknown): number | null => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
/** bets6: one kept hit summary, checked field by field (an older record has none). */
export function hitOf(x: unknown): HitSummary | null {
  if (!x || typeof x !== "object") return null;
  const h = x as Record<string, unknown>;
  const graded = Number(h.graded);
  if (!Number.isFinite(graded)) return null;
  return { graded, hits: Number(h.hits) || 0, hitRate: numOrNull(h.hitRate), implied: numOrNull(h.implied), mean: numOrNull(h.mean), gap: numOrNull(h.gap), gapT: numOrNull(h.gapT), worse: h.worse === true };
}

/** bets6: the kept record's per-exchange hit summaries (kv bets5-verdict-record byVenue); empty before bets6's job ran. */
export async function venueRecord(sql: Sql): Promise<NonNullable<RecordIn["byVenue"]>> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [RECORD_KEY]).catch(() => [])) as Array<{ value: unknown }>;
  const v = row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { registerId?: string; byVenue?: Record<string, Record<string, unknown>> } | null) : null;
  const out: NonNullable<RecordIn["byVenue"]> = {};
  if (!v || v.registerId !== VERDICT_ID || !v.byVenue) return out;
  for (const [venue, kinds] of Object.entries(v.byVenue)) {
    out[venue] = {};
    for (const k of ["cross", "history", "fair"] as EdgeKind[]) {
      const h = hitOf(kinds?.[k]);
      if (h) out[venue][k] = h;
    }
  }
  return out;
}

async function loadContext(sql: Sql, now: number): Promise<VerdictContext> {
  const [cells, live, own, related, byVenue, ladder, historyGate, v2Line, ownChance, series, pairRules, scores, coins, coinBuys, gameLines, afterWords] = await Promise.all([
    import("@/lib/bet-value.server").then((m) => m.valueRecord(sql)).then((r) => r.cells).catch(() => [] as RecordCell[]),
    import("@/lib/bet-models/reference.server").then((m) => m.liveKept(sql, now)).catch(() => null),
    ownRecord(sql).catch(() => undefined),
    relatedVerdicts().catch(() => ({})),
    venueRecord(sql).catch(() => ({})),
    ladderLine(sql).catch(() => null),
    import("@/lib/bets7.server").then((m) => m.historyGate(sql)).catch(() => null),
    v2ForwardLine(sql).catch(() => null),
    import("@/lib/buys14/own-buy.server").then((m) => m.ownBuys(sql, now)).catch(() => null),
    import("@/lib/best-bets.server").then((m) => m.seriesSources(sql)).catch(() => null),
    import("@/lib/pair-check.server").then((m) => m.pairReads(sql, now)).catch(() => undefined),
    import("@/lib/algo29/live.server").then((m) => m.shownLines(sql, now)).catch(() => null),
    import("@/lib/kpm158/live.server").then((m) => m.shownCoins(sql, now)).catch(() => null),
    import("@/lib/kpm158/coin-buy.server").then((m) => m.coinBuys(sql, now)).catch(() => null),
    import("@/lib/kpm166/lines.server").then((m) => m.shownGameLines(sql, now)).catch(() => null),
    import("@/lib/card42/count.server").then((m) => m.whenSwitch(sql)).then((s) => s.on).catch(() => false),
  ]);
  const refs = new Map<string, FairRef>();
  const states = new Map((live?.records ?? []).map((r) => [r.family as string, r.state as string]));
  for (const l of live?.refs ?? []) {
    if (!Number.isFinite(l.p) || !Number.isFinite(l.low) || !Number.isFinite(l.high)) continue;
    const state = states.get(l.family);
    refs.set(`${l.venue}|${l.id}`, {
      family: l.family,
      p: l.p,
      low: l.low,
      high: l.high,
      at: l.at ?? null,
      asOf: l.asOf ?? null,
      sources: [...new Set((l.arms ?? []).map((a) => a.source).filter(Boolean))],
      startsAt: l.startsAt ?? null,
      testState: state ? (FAMILY_STATE[state] ?? state) : null,
    });
  }
  return { at: now, cells, refs, record: { own, related, byVenue }, ladderLine: ladder?.line ?? null, ladderWords: ladder?.words ?? null, historyGate, v2Line, own: ownChance, series, pays: pairRules?.pays, points: pairRules?.points, scores, coins, coinBuys, gameLines, ...(afterWords ? { afterWords } : {}) };
}

const kept = new WeakMap<object, { at: number; p: Promise<VerdictContext> }>();
/** The verdict context, read at most once every five minutes per server instance and database. */
export function verdictContext(sql: Sql, now = Date.now()): Promise<VerdictContext> {
  const k = kept.get(sql as object);
  if (k && now - k.at < VERDICT_CTX_KEPT_MS) return k.p;
  const p = loadContext(sql, now);
  kept.set(sql as object, { at: now, p });
  p.catch(() => kept.delete(sql as object));
  return p;
}
