// kpm166: the judge of the live record (register 2026-12-31-kpm166-game-lines-forward), read by /api/jobs?mode=looks. Counts
// only until a look's day; the settlement is selected here and only then. A look is read once and kept (algo7/looks.server.ts).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { dayRead, rd, seqCell, type DayValue } from "../algo11/cells.ts";
import type { Cell } from "../algo7/looks.ts";
import type { Counts, LookEntry } from "../algo7/looks.server.ts";
import { FORWARD, RULE } from "./ids.ts";
import { lineTables } from "./table.server.ts";

export type LineRow = { venue: string; id: string; day: string; source: string; sport: string; p: number; mid: number; side: "yes" | "no" | null; cost: number | null; yes: boolean };
const SCOPE = `c.version = $1 and not c.early`;

export async function lineCounts(sql: Sql): Promise<Counts> {
  if (!(await lineTables(sql))) return { units: 0, graded: 0, dueDays: 0, note: "its tables are not there yet" };
  const [c] = (await sql.query(
    `select count(c.side)::int as units, count(c.side) filter (where r.yes is not null)::int as graded, count(distinct (c.starts_at at time zone 'UTC')::date) filter (where c.side is not null and r.yes is not null)::int as days, count(*)::int as rows
       from game_line_marks c left join bet_results r on r.venue = c.venue and r.id = c.id where ${SCOPE}`, [RULE.version])) as Array<{ units: number; graded: number; days: number; rows: number }>;
  return { units: Number(c.units), graded: Number(c.graded), dueDays: Number(c.days), note: `units are flagged questions; ${Number(c.rows)} questions written in all` };
}
/** Every settled row, with how it ended. Called by a due look only. */
async function settledRows(sql: Sql): Promise<LineRow[]> {
  const rows = (await sql.query(
    `select c.venue, c.id, to_char(c.starts_at at time zone 'UTC', 'YYYY-MM-DD') as day, c.source, c.sport, c.p, (c.bid + c.ask) / 2 as mid, c.side, c.cost, r.yes
       from game_line_marks c join bet_results r on r.venue = c.venue and r.id = c.id where ${SCOPE} and r.yes is not null order by c.starts_at, c.venue, c.id`, [RULE.version])) as unknown as LineRow[];
  return rows.map((r) => ({ ...r, p: Number(r.p), mid: Number(r.mid), cost: r.cost == null ? null : Number(r.cost) }));
}

const loss = (p: number, y: boolean) => -Math.log(Math.min(0.999, Math.max(0.001, y ? p : 1 - p)));
const miss = (p: number, y: boolean) => (p - (y ? 1 : 0)) ** 2;
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const paid = (rows: readonly LineRow[]): DayValue[] => rows.flatMap((r) => (r.side && r.cost != null ? [{ day: r.day, d: ((r.side === "yes") === r.yes ? 1 : 0) - r.cost }] : []));

export const lineCell = (rows: readonly LineRow[]): Cell => seqCell(paid(rows), FORWARD.sequential.minRows, RULE.minDays);
export function lineAlso(rows: readonly LineRow[]) {
  const part = (xs: readonly LineRow[]) => { const c = dayRead(paid(xs)); return { flags: c.rows, days: c.days, mean: rd(c.mean, 4), t: rd(c.t, 2) }; };
  const by = (of: (r: LineRow) => string) => Object.fromEntries([...new Set(rows.map(of))].sort().map((k) => [k, part(rows.filter((r) => of(r) === k))]));
  const score = (of: (r: LineRow) => number) => ({ logLoss: rd(mean(rows.map((r) => loss(of(r), r.yes))), 4), brier: rd(mean(rows.map((r) => miss(of(r), r.yes))), 4) });
  const tenths = (of: (r: LineRow) => number) => Array.from({ length: 10 }, (_, i) => { const xs = rows.filter((r) => Math.min(9, Math.floor(of(r) * 10)) === i); return { from: i / 10, rows: xs.length, said: rd(mean(xs.map(of)), 3), came: rd(mean(xs.map((r) => (r.yes ? 1 : 0))), 3) }; });
  return {
    enoughDays: dayRead(paid(rows)).days >= RULE.minDays, rows: rows.length,
    line: score((r) => r.p), price: score((r) => r.mid), tenths: { line: tenths((r) => r.p), price: tenths((r) => r.mid) },
    byVenue: by((r) => r.venue), bySource: by((r) => r.source), bySport: by((r) => r.sport), bySide: by((r) => r.side ?? "no flag"),
    longShots: part(rows.filter((r) => r.cost != null && r.cost < 0.2)),
  };
}
export function lineJudge(sql: Sql): LookEntry {
  let rows: Promise<LineRow[]> | null = null;
  const read = () => (rows ??= settledRows(sql));
  return { entry: FORWARD, counts: lineCounts, cell: async () => lineCell(await read()), also: async () => lineAlso(await read()) };
}
