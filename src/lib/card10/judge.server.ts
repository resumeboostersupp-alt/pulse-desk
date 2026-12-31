// card10: the judge of our own baseball chance (register 2026-12-31-card10-mlb-before-start-forward), read by /api/jobs?mode=looks. Each
// kind on its own, once, on 2028-11-20, on the fixed questions only, against the plain share of recent games. The outcome is the game's
// final score; no contract's price or settlement decides anything. Counts only until the day.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { onceCell, type OnceCell } from "../algo11/cells.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { besidePrice, cases, gains, tenths, type ChanceRow } from "../card8/judge.server.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { KINDS, RECORD_ID, RECORD_JUDGE } from "./ids.ts";
import { QUESTION, RESULTS_KEY, type Kept } from "./live.server.ts";
import { VERSION } from "./mlb.ts";

type Case = ReturnType<typeof cases>[number];
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
/** How sure: what came against what we said, both less the plain share. An honest chance gives 1, one too sure less. */
export function howSure(rows: readonly Case[]): number | null {
  let xy = 0, xx = 0;
  for (const r of rows) { xy += (r.p - r.p_plain) * ((r.came ? 1 : 0) - r.p_plain); xx += (r.p - r.p_plain) ** 2; }
  return xx > 0 ? xy / xx : null;
}
/** The registered pass rule: better, honest, and as sure as it should be; all three. */
export function kindCell(all: readonly ChanceRow[]): OnceCell {
  const rows = cases(all), j = RECORD_JUDGE, c = onceCell(gains(rows), { rows: j.games, days: j.days, t: j.t }), gap = tenths(rows).meanGap, s = howSure(rows);
  const ok = c.barsOk && gap != null && gap <= j.gap && s != null && s >= j.sure[0] && s <= j.sure[1];
  return { ...c, barsOk: ok, own: { verdict: !c.enough ? "TOO FEW TO TELL" : ok ? "PASSES" : "DID NOT PASS" } };
}
export function bySeason(rows: readonly Case[]) {
  const by = new Map<string, number[]>();
  for (const g of gains(rows)) by.set(g.day.slice(0, 4), [...(by.get(g.day.slice(0, 4)) ?? []), g.d]);
  return Object.fromEntries([...by].sort().map(([s, d]) => [s, { games: d.length, gain: r4(d.reduce((a, b) => a + b, 0) / d.length) }]));
}

export function mlbJudge(sql: Sql, _now: number): OnceEntry[] {
  return KINDS.map((kind): OnceEntry => {
    const j = RECORD_JUDGE, scope = "version = $1 and kind = $2 and game_day <= $3::date", args = [VERSION, kind, j.through];
    const read = (venue: string) => sql.query(`select game, game_day::text as day, kind, side, line::float8 as line, p::float8 as p, p_plain::float8 as p_plain, bid::float8 as bid, ask::float8 as ask, final_home as home, final_away as away from own_game_chances where ${scope} and ${venue} and final_home is not null order by game_day, game, venue, id`, args) as Promise<unknown> as Promise<ChanceRow[]>;
    let asked: Promise<ChanceRow[]> | null = null;
    const rows = () => (asked ??= read(`venue = '${QUESTION}'`));
    const counts = async (): Promise<Counts> => {
      if (!(await hasColumn(sql, "own_game_chances", "p_plain"))) return { units: 0, graded: 0, dueDays: 0, note: "its table is not there yet" };
      const [c] = (await sql.query(`select count(distinct game)::int as units, count(distinct game) filter (where final_home is not null)::int as graded, count(distinct game_day) filter (where final_home is not null)::int as days from own_game_chances where ${scope} and venue = '${QUESTION}'`, args)) as Array<{ units: number; graded: number; days: number }>;
      return { units: Number(c.units), graded: Number(c.graded), dueDays: Number(c.days), note: "units are games" };
    };
    return {
      id: RECORD_ID, part: kind, date: j.on, bar: "own", counts, cell: async () => kindCell(await rows()),
      also: async () => {
        const k = await (await import("../card7/live.server.ts")).kv<Kept>(sql, RESULTS_KEY), c = cases(await rows()), left: Record<string, number> = {}, s = howSure(c);
        for (const why of Object.values(k?.missed ?? {})) left[why] = (left[why] ?? 0) + 1;
        return { ...tenths(c), howSure: s == null ? null : r4(s), bySeason: bySeason(c), price: besidePrice(await read(`venue <> '${QUESTION}'`)), gamesWithoutRows: left };
      },
    };
  });
}
