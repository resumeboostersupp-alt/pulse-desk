// kpm158: the judge of the live record (register 2026-12-30-kpm158-coins-own-chance-forward), read by /api/jobs?mode=looks. Counts
// only until a look's day; the settlement is selected here and only then. A look is read once and kept (algo7/looks.server.ts).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { dayRead, rd, seqCell, type DayValue } from "../algo11/cells.ts";
import type { Cell } from "../algo7/looks.ts";
import type { Counts, LookEntry } from "../algo7/looks.server.ts";
import { VERSION } from "./chance.ts";
import { FORWARD, RULE } from "./ids.ts";
import { coinTable as tableThere } from "./table.server.ts";

export type CoinRow = { venue: string; id: string; day: string; coin: string; kind: "above" | "below" | "between"; p: number; mid: number; outside: number | null; side: "yes" | "no" | null; cost: number | null; yes: boolean };
/** The rows that count: the record's own days and version. */
const SCOPE = `c.version = $1 and not c.early`;

export async function coinCounts(sql: Sql): Promise<Counts> {
  if (!(await tableThere(sql))) return { units: 0, graded: 0, dueDays: 0, note: "its table is not there yet" };
  const [c] = (await sql.query(
    `select count(c.side)::int as units, count(c.side) filter (where r.yes is not null)::int as graded, count(distinct (c.closes_at at time zone 'UTC')::date) filter (where c.side is not null and r.yes is not null)::int as days, count(*)::int as rows
       from coin_chances c left join bet_results r on r.venue = c.venue and r.id = c.id where ${SCOPE}`, [VERSION])) as Array<{ units: number; graded: number; days: number; rows: number }>;
  return { units: Number(c.units), graded: Number(c.graded), dueDays: Number(c.days), note: `units are flagged questions; ${Number(c.rows)} questions written in all` };
}
/** Every settled row, with how it ended. Called by a due look, and by the group "Coins" after a pass. */
export async function settledRows(sql: Sql): Promise<CoinRow[]> {
  const rows = (await sql.query(
    `select c.venue, c.id, to_char(c.closes_at at time zone 'UTC', 'YYYY-MM-DD') as day, c.coin, case when c.lo is null then 'below' when c.hi is null then 'above' else 'between' end as kind, c.p, (c.bid + c.ask) / 2 as mid, c.outside, c.side, c.cost, r.yes
       from coin_chances c join bet_results r on r.venue = c.venue and r.id = c.id where ${SCOPE} and r.yes is not null order by c.closes_at, c.venue, c.id`, [VERSION])) as unknown as CoinRow[];
  return rows.map((r) => ({ ...r, p: Number(r.p), mid: Number(r.mid), outside: r.outside == null ? null : Number(r.outside), cost: r.cost == null ? null : Number(r.cost) }));
}

const loss = (p: number, y: boolean) => -Math.log(Math.min(0.999, Math.max(0.001, y ? p : 1 - p)));
const miss = (p: number, y: boolean) => (p - (y ? 1 : 0)) ** 2;
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const paid = (rows: readonly CoinRow[]): DayValue[] => rows.flatMap((r) => (r.side && r.cost != null ? [{ day: r.day, d: ((r.side === "yes") === r.yes ? 1 : 0) - r.cost }] : []));

/** The price's log loss less ours on every settled row, by day. */
export const accuracy = (rows: readonly CoinRow[]) => dayRead(rows.map((r) => ({ day: r.day, d: loss(r.mid, r.yes) - loss(r.p, r.yes) })));
export function coinCell(rows: readonly CoinRow[]): Cell {
  const a = accuracy(rows);
  return seqCell(paid(rows), FORWARD.sequential.minRows, RULE.minDays, a.mean != null && a.mean > 0 && a.t != null && a.t >= RULE.accuracyT);
}
export function coinAlso(rows: readonly CoinRow[]) {
  const a = accuracy(rows), part = (xs: readonly CoinRow[]) => { const c = dayRead(paid(xs)); return { flags: c.rows, days: c.days, mean: rd(c.mean, 4), t: rd(c.t, 2) }; };
  const by = (of: (r: CoinRow) => string) => Object.fromEntries([...new Set(rows.map(of))].sort().map((k) => [k, part(rows.filter((r) => of(r) === k))]));
  const score = (xs: readonly CoinRow[], of: (r: CoinRow) => number) => ({ logLoss: rd(mean(xs.map((r) => loss(of(r), r.yes))), 4), brier: rd(mean(xs.map((r) => miss(of(r), r.yes))), 4) });
  const tenths = (of: (r: CoinRow) => number) => Array.from({ length: 10 }, (_, i) => { const xs = rows.filter((r) => Math.min(9, Math.floor(of(r) * 10)) === i); return { from: i / 10, rows: xs.length, said: rd(mean(xs.map(of)), 3), came: rd(mean(xs.map((r) => (r.yes ? 1 : 0))), 3) }; });
  const both = rows.filter((r) => r.outside != null);
  return {
    enoughDays: dayRead(paid(rows)).days >= RULE.minDays,
    accuracy: { rows: a.rows, days: a.days, gainOverPrice: rd(a.mean, 5), t: rd(a.t, 2), ours: score(rows, (r) => r.p), price: score(rows, (r) => r.mid) },
    withOutside: { rows: both.length, ours: score(both, (r) => r.p), price: score(both, (r) => r.mid), outside: score(both, (r) => r.outside!) },
    tenths: { ours: tenths((r) => r.p), price: tenths((r) => r.mid) },
    byVenue: by((r) => r.venue), byCoin: by((r) => r.coin), byKind: by((r) => r.kind), bySide: by((r) => r.side ?? "no flag"),
    longShots: part(rows.filter((r) => r.cost != null && r.cost < 0.2)),
  };
}
export function coinJudge(sql: Sql): LookEntry {
  let rows: Promise<CoinRow[]> | null = null;
  const read = () => (rows ??= settledRows(sql));
  return { entry: FORWARD, counts: coinCounts, cell: async () => coinCell(await read()), also: async () => coinAlso(await read()) };
}
