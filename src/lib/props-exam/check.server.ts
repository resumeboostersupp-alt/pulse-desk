// models8 (prediction models round 8, 2026-12-26): the read-only reader of the props gate's EXAM units, register entry
// 2026-12-26-models8-props-gate-exam-reader (e).
//
//   /api/jobs?mode=models8-exam-check     counts and one hash; this site's store only; the database window only
//
// WHAT IS READ: kv props-gate-frozen (b, the params hash), the gate's frozen EXAM units (phase exam or extension: their
// game, stat, week, player, rung, day, T-6h, crowd, wide flag, source and result word), the exam events by slot, the
// season record (loadNflSeason), the site's own 'game' rows of weeks 12 on, kv props-gate-turn and the props gate's
// collector notes of the last 48 hours. No outside host, nothing written.
// WHAT IS NEVER PRINTED: a Brier, a log loss, a sign test, a yes or no count, or anything else that joins a chance to an
// outcome, and no verdict: the gate is decided only after the Super Bowl by a later, separate step.
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node test runs this file; the season loader is lazy.
import type { Sql } from "../db.ts";
import { DECIDE_AT_SUPER_BOWL, REGISTER_ID } from "../props-gate.ts";
import { nflWeekOf, type Stat } from "../props-score.ts";
import { MODEL_VERSION, teamCode, type MGame, type Params, type Pos } from "../models7/props-model.ts";
import { GATE_PARAMS, GATE_PARAMS_HASH } from "../models7/params.ts";
import { LEARN_INJURIES_2026 } from "../models7/injuries-learn-2026.ts";
import { EXAM_INJURIES_2026 } from "./injuries-exam-2026.ts";
import { chancesHash, examSummary, examUnits, LAST_COVERED_WEEK, readyToDecide, type ExamRow, type ExamUnit, type GameRow, type Injuries } from "./exam.ts";
import { unionDoc, EXAM_INJ_KEY, type ExamStore } from "../src6/exam-injuries.ts";

export const EXAM_REGISTER_ID = "2026-12-26-models8-props-gate-exam-reader";

type SeasonLike = { year: number; pos: Record<string, string>; games: Array<MGame & { qb?: { home?: { pid: string }; away?: { pid: string } } }> };
export type ExamInjuryDoc = { weeks: number[]; reads: Array<{ readAt: string; weeks: number[] }>; lists: Injuries };
export type ExamCheckOpts = { season?: SeasonLike; params?: Params; paramsHash?: string; examInjuries?: ExamInjuryDoc; learnInjuries?: Injuries; /** audit33: the decision step takes the same rows and chances this check counts */ take?: (rows: ExamRow[], units: ExamUnit[]) => void; /** audit36: the decision step only (exam.ts) */ atDecision?: boolean };

const asObj = (v: unknown): Record<string, unknown> => {
  try {
    const o = typeof v === "string" ? JSON.parse(v) : v;
    return o && typeof o === "object" ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** The NFL week of a gate event ticker (the freezer's own parse), or null. */
export function eventWeek(ticker: string): string | null {
  const m = ticker.match(/-(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})[A-Z]+$/);
  if (!m) return null;
  const { season, week } = nflWeekOf(`20${m[1]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[3]}`);
  return `${season}-w${week}`;
}

/** The week's injury list: LEARN weeks from models7's committed lists, exam weeks from this round's reads; null if not read. */
export function injuriesFor(learn: Injuries, exam: ExamInjuryDoc) {
  const examWeeks = new Set(exam.weeks);
  return (week: number): Injuries | null => {
    if (week >= 9 && week <= 12) return Object.fromEntries(Object.entries(learn).filter(([k]) => Number(k.split("|")[0]) === week));
    if (!examWeeks.has(week)) return null;
    return Object.fromEntries(Object.entries(exam.lists).filter(([k]) => Number(k.split("|")[0]) === week));
  };
}

/**
 * src6 (register 2026-12-26-src6-props-exam-injury-site-read): the exam weeks' injury document the reader uses. The
 * committed weeks come first and are never replaced; a week only the site's own read holds (kv props-exam-injuries,
 * src6/exam-injuries.server.ts) is taken from it; weeks both hold are compared and counted, the committed list kept.
 */
export async function examDocOf(sql: Sql, committed: ExamInjuryDoc = EXAM_INJURIES_2026 as ExamInjuryDoc) {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${EXAM_INJ_KEY}`;
  const site = row ? (asObj(row.value) as unknown as ExamStore) : null;
  return unionDoc(committed, site && Array.isArray(site.weeks) && site.lists && typeof site.lists === "object" ? site : null);
}

export async function models8ExamCheck(sql: Sql, opts: ExamCheckOpts = {}): Promise<Record<string, unknown>> {
  const params = opts.params ?? GATE_PARAMS;
  const paramsHash = opts.paramsHash ?? GATE_PARAMS_HASH;
  const union = opts.examInjuries ? null : await examDocOf(sql);
  const exam: ExamInjuryDoc = opts.examInjuries ?? union!;
  const base = { registerId: REGISTER_ID, amendment: EXAM_REGISTER_ID, version: MODEL_VERSION, paramsHash, scores: "none: this route prints counts and a hash only; the gate is decided only after the Super Bowl" };
  const [fz] = await sql<{ value: unknown }>`select value from kv where key = 'props-gate-frozen'`;
  const frozen = fz ? asObj(fz.value) : null;
  if (!frozen || typeof frozen.b !== "number" || typeof frozen.frozenAt !== "string") return { ok: false, ...base, refused: "kv props-gate-frozen is missing: no exam unit can be built" };
  if (frozen.paramsHash !== paramsHash || frozen.version !== MODEL_VERSION) return { ok: false, ...base, refused: `the frozen row's model (${String(frozen.version)}, ${String(frozen.paramsHash)}) is not this build's`, frozen };
  const b = frozen.b;
  const raw = await sql<{ subject: string; game: string | null; stat: string | null; season: string | null; week: string | null; phase: string | null; player: string | null; threshold: string | null; kickoff_day: string | null; t6: string | null; crowd: string | null; wide: string | null; source: string | null; result: string | null }>`
    select subject, detail->>'game' as game, detail->>'stat' as stat, detail->>'season' as season, detail->>'week' as week, detail->>'phase' as phase,
      detail->>'player' as player, detail->>'threshold' as threshold, detail->>'kickoffDay' as kickoff_day, detail->>'t6' as t6, detail->>'crowd' as crowd,
      detail->>'wide' as wide, coalesce(detail->>'source', 'live') as source, outcome->>'result' as result
    from estimates where kind = 'props-gate' and detail->>'phase' in ('exam', 'extension') order by subject`;
  const rows: ExamRow[] = raw.map((r) => ({ subject: r.subject, game: String(r.game ?? ""), stat: r.stat as Stat, season: Number(r.season), week: Number(r.week), phase: String(r.phase), player: String(r.player ?? ""), threshold: Number(r.threshold), kickoffDay: String(r.kickoff_day ?? ""), t6: r.t6, crowd: r.crowd == null || r.crowd === "" ? null : Number(r.crowd), wide: r.wide === "true", result: r.result, source: String(r.source) }));
  const bySource: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    const k = `${r.season}-w${r.week}`;
    (bySource[k] ??= {})[r.source] = (bySource[k][r.source] ?? 0) + 1;
  }
  const evRows = await sql<{ subject: string; slot: string; phase: string | null; players: string | null }>`select subject, slot, detail->>'phase' as phase, detail->>'players' as players from estimates where kind = 'props-gate-event' and detail->>'phase' in ('exam', 'extension')`;
  const events: Record<string, Record<string, number>> = {};
  for (const e of evRows) {
    const k = eventWeek(e.subject) ?? "unknown";
    (events[k] ??= {})[e.slot] = (events[k][e.slot] ?? 0) + 1;
  }
  const [turn] = await sql<{ at: string | Date }>`select at from kv where key = 'props-gate-turn'`;
  const notes = await sql<{ at: string; note: string }>`select at::text as at, note from collector_runs where at > now() - interval '48 hours' and note like '%props-gate%' order by id desc limit 12`;
  const readsPerUnit = await sql<{ phase: string | null; units: number; reads: number | null; event_rungs: number | null }>`
    select detail->>'phase' as phase, count(*)::int as units,
      sum((select count(*) from jsonb_array_elements(case when jsonb_typeof(detail->'ladder') = 'array' then detail->'ladder' else '[]'::jsonb end) e where e->'quote' is distinct from '"not read"'::jsonb))::int as reads,
      sum(coalesce((detail->>'eventCandleRungs')::int, 0))::int as event_rungs
    from estimates where kind = 'props-gate' group by 1 order by 1`;
  const season = opts.season ?? ((await (await import("../nfl-season.server.ts")).loadNflSeason({ sql })) as unknown as SeasonLike);
  if (season.year !== 2026) return { ok: false, ...base, refused: `the season record is ${season.year}, not 2026` };
  const qbs = new Set(season.games.flatMap((g) => [g.qb?.home?.pid, g.qb?.away?.pid]).filter((p): p is string => !!p));
  const posOf = (pid: string): Pos | null => (season.pos[pid] === "RB" || season.pos[pid] === "WR" || season.pos[pid] === "TE" ? (season.pos[pid] as Pos) : qbs.has(pid) ? "QB" : null);
  const games = season.games.map((g) => ({ ...g, home: teamCode(g.home), away: teamCode(g.away), lines: g.lines.map((l) => ({ ...l, team: teamCode(l.team) })) }));
  const ids = games.filter((g) => g.week >= 12).map((g) => g.id);
  const gameRows = new Map<string, GameRow>();
  if (ids.length) for (const r of await sql<{ subject: string; made_at: string | Date; detail: unknown }>`select subject, made_at, detail from estimates where kind = 'game' and slot = 'line' and subject = any(${ids})`) gameRows.set(r.subject, r);
  const units = examUnits({ rows, games, posOf, gameRows, injuriesOf: injuriesFor(opts.learnInjuries ?? LEARN_INJURIES_2026, exam), params, b, atDecision: opts.atDecision });
  opts.take?.(rows, units);
  const seasonWeeks = [...new Set(games.filter((g) => g.lines.length).map((g) => g.week))].sort((x, y) => x - y);
  return {
    ok: true,
    ...base,
    frozen: { frozenAt: frozen.frozenAt, b, n: frozen.n ?? null, hash: frozen.hash ?? null },
    gate: `running: decided only after the Super Bowl (${new Date(DECIDE_AT_SUPER_BOWL).toISOString()}); nothing here is a result`,
    injuryReport: { examWeeksRead: exam.weeks, reads: exam.reads, everyUnitsWeekRead: readyToDecide(units), fromSiteRead: union?.fromSite ?? [], committedAndSiteDiffer: union?.bothDiffer ?? {} },
    seasonRecord: { weeksWithBoxScores: seasonWeeks.length ? `${seasonWeeks[0]}-${seasonWeeks[seasonWeeks.length - 1]}` : "none", lastWeek: seasonWeeks.at(-1) ?? null, examWeeksMissing: [...new Set(rows.map((r) => r.week))].filter((w) => w <= LAST_COVERED_WEEK && !seasonWeeks.includes(w)).sort((x, y) => x - y) },
    playoffUnits: rows.filter((r) => r.week > LAST_COVERED_WEEK).length,
    ...examSummary(units),
    bySource,
    events,
    freezer: {
      lastTurn: turn ? new Date(turn.at).toISOString() : null,
      readsPerUnitByPhase: readsPerUnit.map((r) => ({ phase: r.phase, units: Number(r.units), candleReads: Number(r.reads ?? 0), eventCandleRungs: Number(r.event_rungs ?? 0), perUnit: r.units ? Math.round((Number(r.reads ?? 0) / Number(r.units)) * 100) / 100 : null })),
      notes: notes.map((n) => ({ at: n.at, note: (n.note.match(/props-gate[^·]*/)?.[0] ?? "").trim().slice(0, 240) })),
    },
    hash: chancesHash(units, b, paramsHash),
  };
}
