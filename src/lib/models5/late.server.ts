// models5 (register 2026-12-25-models5-props-injury-team-week-forward, version inj-props-late-v2): the store side of
// the late write with the team week. Called from the collector's "nfl injury" step right after models3's
// writePropsLate (inj-props-late-v1, unchanged) and graded store-only from its "grade nfl injury" step right after
// models3's gradePropsLate. Reads only the store (kv nfl-desk-core, kv page:props, the season record); no outside
// host. Never throws. Not advice.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { reportReadOf } from "../nfl-injury.server.ts";
import type { InjReport, InjSeason } from "../weak4/props-injury.ts";
import type { Calibration } from "../props.ts";
import type { LateBoardGame } from "../models3/props-late.ts";
import { endedTests } from "../algo21/stops.server.ts";
import { lateRowsTeamWeek } from "./late.ts";
import { models5Params } from "./params.ts";

export const LATE2_KIND = models5Params.propsInjTeamWeek.lateKind;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

type CoreKept = { at?: number; data?: { report?: InjReport } | null; preKickoff?: { at: number; kickoff?: number; changed: number | null } };
export type Late2Deps = { now?: number; season?: () => Promise<InjSeason>; cal?: Calibration };

async function kv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}

/** One turn: the v2 late rows of the game day, written once each (on conflict nothing). A short note, or "" when silent before a read. */
export async function writePropsLateV2(sql: Sql, deps: Late2Deps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  try {
    const core = await kv<CoreKept>(sql, "nfl-desk-core");
    const read = reportReadOf(core as never);
    if (!read || read.kind !== "pre-kickoff" || (await endedTests(sql)).has(models5Params.propsInjTeamWeek.registerId)) return "";
    const board = await kv<{ at?: number; data?: { games?: LateBoardGame[] } }>(sql, "page:props");
    const season = deps.season ? await deps.season() : ((await (await import("../nfl-season.server.ts")).loadNflSeason()) as unknown as InjSeason);
    const cal = deps.cal ?? (await import("../props-results.ts")).propsResults.calibration;
    const plan = lateRowsTeamWeek(board?.data?.games ?? [], typeof board?.at === "number" ? board.at : null, season, core?.data?.report ?? [], read, core?.preKickoff?.kickoff ?? null, cal, now);
    if (!plan.rows.length) return `props late v2: ${plan.why}`;
    let wrote = 0;
    for (const r of plan.rows) {
      const got = await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${LATE2_KIND}, ${r.ticker}, ${plan.day}, ${r.due}::timestamptz, ${r.oursLate}::float8, ${JSON.stringify(r.detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
      wrote += got.length;
    }
    const changed = plan.rows.filter((r) => r.detail.changed).length;
    return `props late v2 ${plan.day}: wrote ${wrote} of ${plan.rows.length} (${changed} differ from ours)`;
  } catch (e) {
    return `props late v2 failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
  }
}

/** Store only: each due v2 late row takes its ticker's graded crowd row's hit (the exchange's settlement), void when void. */
export async function gradePropsLateV2(sql: Sql, now: number = Date.now()): Promise<string> {
  try {
    const got = await sql.query(
      `update estimates l set graded_at = $1::timestamptz, hit = c.hit, outcome = jsonb_build_object('from', 'crowd', 'crowdId', c.id, 'result', c.outcome->'result')
       from (select distinct on (subject) id, subject, hit, outcome from estimates
             where kind = 'crowd' and graded_at is not null and subject in (select subject from estimates where kind = $2 and graded_at is null and due_at < $1::timestamptz)
             order by subject, graded_at desc) c
       where l.kind = $2 and l.graded_at is null and l.due_at < $1::timestamptz and c.subject = l.subject returning l.id`,
      [new Date(now).toISOString(), LATE2_KIND],
    );
    return got.length ? `; props late v2 graded ${got.length}` : "";
  } catch (e) {
    return `; props late v2 grade failed: ${e instanceof Error ? e.message.slice(0, 100) : "unknown"}`;
  }
}
