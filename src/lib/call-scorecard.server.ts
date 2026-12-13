// "How our calls are doing": the reads (rules in call-scorecard.ts). Store only: the estimates table, the collector's
// run notes (collector_runs), the stored source pauses (kv) and the picks page's own records. No outside host.
import { BANDS, CHANCE_KINDS, NO_FORWARD_RECORD, calibrationOf, recordLines, scorecardHeadline, type BandRow, type Calibration, type KindRow, type PauseLite, type RecordLine, type SkippedStep } from "./call-scorecard.ts";
import { COLLECTOR_ROWS_SQL, collectorStats, type RunRow } from "./collector-stats.ts";
import { PAUSE_KEYS, readPauses } from "./source-watch.ts";
import type { SectionRecord } from "./top-picks.ts";
import type { RangeRecord } from "./range-record.server.ts";
import type { ChanceRecord } from "./chance-record.ts";
import type { HistoryBlock, WeatherBlock } from "./models5-summary.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? 0 : Number(x));
const iso = (x: unknown): string | null => (x == null ? null : Number.isFinite(Date.parse(String(x))) ? new Date(String(x)).toISOString() : null);
const safe = async <T,>(p: Promise<T>, d: T): Promise<T> => p.catch(() => d);

export const KIND_ROWS_SQL = `
  select kind,
    count(*)::int as written,
    count(*) filter (where graded_at is not null)::int as closed,
    count(*) filter (where hit is not null)::int as scored,
    count(*) filter (where hit)::int as hits,
    count(*) filter (where graded_at is null)::int as waiting,
    count(*) filter (where graded_at is null and due_at < $1::timestamptz - make_interval(days => $2::int))::int as overdue,
    min(due_at) filter (where graded_at is null and due_at < $1::timestamptz - make_interval(days => $2::int)) as oldest_overdue,
    min(due_at) filter (where graded_at is null and due_at >= $1::timestamptz) as next_due,
    max(made_at) as last_written,
    max(graded_at) as last_graded
  from estimates group by kind order by kind`;

/** Said-versus-happened bands for the chance kinds. "side" kinds say max(p, 1 - p). Chances outside 0 to 1 are left out. */
export const BANDS_SQL = `
  with rows as (
    select kind, case when kind = any($2::text[]) then greatest(quoted, 1 - quoted) else quoted end as said, (case when hit then 1 else 0 end)::float8 as y
    from estimates where kind = any($1::text[]) and hit is not null and quoted is not null and quoted >= 0 and quoted <= 1
  )
  select kind, least(floor(said * ${BANDS})::int, ${BANDS - 1}) as band, count(*)::int as n, avg(said) as said, avg(y) as happened, sum(power(said - y, 2)) as sq
  from rows group by 1, 2 order by 1, 2`;

export type CollectorLite = { runs: number; starved: number; gradingSkipped: number; skipped: SkippedStep[]; windowDays: number };
export type AfterCost = Pick<SectionRecord, "section" | "testId" | "state" | "written" | "graded" | "picksGraded" | "hits" | "hitRate" | "baseRate" | "baseWords" | "perDollar" | "gap" | "gapT" | "line">;
export type CallScorecard = {
  at: string;
  headline: string;
  calibrations: Calibration[];
  records: RecordLine[];
  pauses: PauseLite[];
  collector: CollectorLite | null;
  afterCost: AfterCost[];
  noRecord: typeof NO_FORWARD_RECORD;
  /** Forward records kept outside the estimates table (Potential shortages, stage C): their state and one line each. */
  kvRecords: KvRecord[];
  /** models5 stage A: the ranges' live record, the chances read through their history tables, and the history tests. */
  models5: Models5Card;
  notes: string[];
};
export type KvRecord = { name: string; testId: string; state: string; line: string };

export type Models5Card = { ranges: RangeRecord | null; chances: ChanceRecord | null; history: HistoryBlock[]; weather: WeatherBlock | null; stageB?: { history: import("./models5-summary.ts").StageBBlock[]; record: import("./stage-b-record.ts").StageBRecord | null }; leaderboard?: import("./leaderboard.ts").Board[] };

/** The models5 part: two kept records (written by the collector's "range record" and "chance record" steps) and the history results. */
export async function models5Card(sql: Sql, scored: Record<string, number> = {}): Promise<Models5Card> {
  const [{ readRangeRecord }, { readChanceRecord }, results, cal, { rangeHistory, weatherHistory }] = await Promise.all([
    import("./range-record.server.ts"),
    import("./chance-record.server.ts"),
    import("./models5-ranges-results.ts"),
    import("./models5-calibration-results.ts"),
    import("./models5-summary.ts"),
  ]);
  const [ranges, chances] = await Promise.all([safe(readRangeRecord(sql), null), safe(readChanceRecord(sql), null)]);
  const [b, { readStageB }, { stageBHistory }] = await Promise.all([import("./models5-b-results.ts"), import("./stage-b.server.ts"), import("./models5-summary.ts")]);
  const stageB = { history: stageBHistory({ vol: b.m5Vol, regime: b.m5Regime, ranker: b.m5Ranker, commodity: b.m5CommodityHp }), record: await safe(readStageB(sql), null) };
  const leaderboard = await safe(leaderboardOf(ranges, chances, stageB.record, scored), [] as import("./leaderboard.ts").Board[]);
  return { ranges, chances, history: rangeHistory({ stocks: results.m5Stocks, assets: results.m5Assets, price12m: results.m5Price12m }), weather: weatherHistory(cal.m5Weather), stageB, leaderboard };
}

/** Stage C: every model on one board, its history verdict from the ledger and its live skill from the kept records. */
async function leaderboardOf(ranges: RangeRecord | null, chances: ChanceRecord | null, stageB: import("./stage-b-record.ts").StageBRecord | null, scored: Record<string, number>): Promise<import("./leaderboard.ts").Board[]> {
  const [{ CATALOGUE, buildBoard }, { verdictFor }] = await Promise.all([import("./leaderboard.ts"), import("./test-ledger.ts")]);
  const raw = (await import("../../research/register.json?raw")).default as string;
  const register = ((JSON.parse(raw) as { entries?: Array<{ id: string }> }).entries ?? []).filter((e) => typeof e?.id === "string");
  const history: Record<string, { verdict: string; said: string | null }> = {};
  for (const id of new Set(CATALOGUE.map((c) => c.history).filter((x): x is string => !!x))) {
    const v = await verdictFor(id, register).catch(() => null);
    history[id] = { verdict: v?.verdict ?? "see results file", said: v?.said ?? null };
  }
  return buildBoard({
    ranges: (ranges?.models ?? []).map((m) => ({ id: m.id, graded: m.graded, held: m.held, state: m.state, line: m.line })),
    chances: (chances?.chances ?? []).map((c) => ({ id: c.id, n: c.forward.n, gain: c.forward.gain, verdict: c.forward.verdict, line: c.forward.line })),
    btc: chances ? { n: chances.btc.n, gain: chances.btc.gain, verdict: chances.btc.verdict, line: chances.btc.line } : null,
    vol: (stageB?.vol ?? []).map((v) => ({ h: v.h, n: v.n, gain: v.gain, verdict: v.verdict, line: v.line })),
    scored,
  }, history);
}

// The record counts group the whole estimates table, so the page's read is kept for 10 minutes (stage C, 2026-12-12).
let cached: { at: number; value: CallScorecard } | null = null;
export const SCORECARD_CACHE_MS = 10 * 60_000;
export async function callScorecardCached(sql: Sql, now = Date.now()): Promise<CallScorecard> {
  if (cached && now >= cached.at && now - cached.at < SCORECARD_CACHE_MS) return cached.value;
  const value = await callScorecard(sql, now);
  if (!value.notes.length) cached = { at: now, value };
  return value;
}

export async function callScorecard(sql: Sql, now = Date.now()): Promise<CallScorecard> {
  const nowIso = new Date(now).toISOString();
  const { OVERDUE_GRACE_DAYS } = await import("./call-scorecard.ts");
  const notes: string[] = [];
  const kinds = CHANCE_KINDS.map((c) => c.kind);
  const sides = CHANCE_KINDS.filter((c) => c.basis === "side").map((c) => c.kind);
  const [kindRows, bandRows, pauseRows, runRows, picks, grades] = await Promise.all([
    sql.query<Record<string, unknown>>(KIND_ROWS_SQL, [nowIso, OVERDUE_GRACE_DAYS]),
    safe(sql.query<Record<string, unknown>>(BANDS_SQL, [kinds, sides]), null),
    safe(sql.query<{ key: string; value: unknown; at: string | null }>(`select key, value, at::text as at from kv where key = any($1::text[])`, [Object.keys(PAUSE_KEYS)]), null),
    safe(sql.query<RunRow>(COLLECTOR_ROWS_SQL, []), null),
    safe((async () => (await import("./top-picks.server.ts")).sectionRecords(sql, now))(), null),
    safe(sql.query<{ value: unknown }>(`select value from kv where key = 'shortages:grade'`, []), null),
  ]);
  const models5 = await safe(models5Card(sql, Object.fromEntries((kindRows ?? []).map((r) => [String(r.kind), num(r.scored)]))), { ranges: null, chances: null, history: [], weather: null } as Models5Card);
  if (!bandRows) notes.push("The said-versus-happened bands could not be read.");
  if (!pauseRows) notes.push("The stored source pauses could not be read, so no pause is named as a reason.");
  if (!runRows) notes.push("The collector's run notes could not be read, so no skipped step is named as a reason.");
  if (!picks) notes.push("The after-cost records of What to buy and bet on could not be read.");
  const rows: KindRow[] = kindRows.map((r) => ({ kind: String(r.kind), written: num(r.written), closed: num(r.closed), scored: num(r.scored), hits: num(r.hits), waiting: num(r.waiting), overdue: num(r.overdue), oldestOverdue: iso(r.oldest_overdue), nextDue: iso(r.next_due), lastWritten: iso(r.last_written), lastGraded: iso(r.last_graded) }));
  const bands: BandRow[] = (bandRows ?? []).map((r) => ({ kind: String(r.kind), band: num(r.band), n: num(r.n), said: num(r.said), happened: num(r.happened), sq: num(r.sq) }));
  const pauses: PauseLite[] = readPauses((pauseRows ?? []).map((r) => ({ key: r.key, value: typeof r.value === "string" ? JSON.parse(r.value) : r.value, at: r.at })), now).filter((p) => p.active).map((p) => ({ key: p.key, source: p.source, at: p.at }));
  const stats = runRows ? collectorStats(runRows) : null;
  const collector: CollectorLite | null = stats ? { runs: stats.runs, starved: stats.starved, gradingSkipped: stats.gradingSkipped, skipped: stats.skipped.map((s) => ({ step: s.step, times: s.times })), windowDays: 7 } : null;
  const records = recordLines(rows, pauses, collector?.skipped ?? [], collector?.runs ?? 0, now);
  const afterCost: AfterCost[] = (picks ?? []).map((p) => ({ section: p.section, testId: p.testId, state: p.state, written: p.written, graded: p.graded, picksGraded: p.picksGraded, hits: p.hits, hitRate: p.hitRate, baseRate: p.baseRate, baseWords: p.baseWords, perDollar: p.perDollar, gap: p.gap, gapT: p.gapT, line: p.line }));
  const kvRecords = await shortageRecords(grades?.[0]?.value ?? null);
  return { at: nowIso, headline: scorecardHeadline(records), calibrations: CHANCE_KINDS.map((c) => calibrationOf(c, bands)), records, pauses, collector, afterCost, noRecord: NO_FORWARD_RECORD, kvRecords, models5, notes };
}

/** The two Potential shortages records, from their stored grading (kv "shortages:grade"). */
export async function shortageRecords(value: unknown): Promise<KvRecord[]> {
  const { producersLine, tightnessLine } = await import("./shortage-grade.ts");
  const g = (typeof value === "string" ? JSON.parse(value) : value) as import("./shortage-grade.ts").ShortageGrades | null;
  const state = (s: { state: string; verdict: string | null } | undefined) => (!s ? "not graded yet" : s.state === "judged" ? (s.verdict ?? "judged") : "running");
  return [
    { name: "Potential shortages: does a higher tightness score sort the next 20 and 60 sessions?", testId: "2026-12-12-shortage-tightness-forward", state: state(g?.tightness), line: g ? tightnessLine(g.tightness) : "The shortages step has not graded the record yet." },
    { name: "Potential shortages: do producers beat their sector fund after a commodity first reads Tight?", testId: "2026-12-12-shortage-producers-forward", state: state(g?.producers), line: g ? producersLine(g.producers) : "The shortages step has not graded the record yet." },
  ];
}
