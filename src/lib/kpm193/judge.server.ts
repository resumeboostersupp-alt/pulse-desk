// kpm193: the judge of 2027-01-01-kpm193-own-chance-share-real, read by /api/jobs?mode=looks. Each part once, on its own day, and only
// when no test entered before it still holds its contracts. Before that it counts.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, so the node test runs this file.
import type { OnceCell } from "../algo11/cells.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { cameTrue, type Ask } from "../algo29/score-chance.ts";
import type { Entry } from "../algo10/calendar.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { src7Params } from "../src7/params.ts";
import { KEEP, PARTS, SHARE_ID, type Part } from "./ids.ts";
import { midOf, shareOf, wordOf, type Share, type ShareRow } from "./share.ts";
import { shareB } from "./share-b.ts";

export type Kept = { unit: string; day: string; p: number; plain: number | null; bid: number | null; ask: number | null; late_bid: number; late_ask: number; yes: boolean | null };
const r4 = (x: number | null) => (x == null ? null : Math.round(x * 1e4) / 1e4);
const short = (s: Share) => ({ w: r4(s.w), error: r4(s.se), rows: s.rows, units: s.units, days: s.days });
/** The rows the sum may use, and why the others are out. */
export function usable(kept: readonly Kept[], chance: (r: Kept) => number | null = (r) => r.p) {
  const out = { noEnding: 0, noEarlyPrice: 0, noLaterPrice: 0, noChance: 0 }, rows: ShareRow[] = [];
  for (const r of kept) {
    const early = midOf(r.bid, r.ask), late = midOf(r.late_bid, r.late_ask), p = chance(r);
    if (r.yes == null) out.noEnding++; else if (p == null) out.noChance++; else if (early == null) out.noEarlyPrice++; else if (late == null) out.noLaterPrice++;
    else rows.push({ unit: r.unit, day: r.day, p, early, late, yes: r.yes });
  }
  return { rows, out };
}
export function partCell(kept: readonly Kept[]): OnceCell {
  const { rows } = usable(kept), s = shareOf(rows), b = shareB(rows), near = (x: number | null, y: number | null) => (x == null || y == null ? x === y : Math.abs(x - y) <= 1e-9);
  const same = near(s.w, b.w) && near(s.se, b.se) && s.units === b.units && s.days === b.days, word = wordOf(s);
  return { rows: s.rows, dueDays: s.days, meanD: r4(s.w), t: r4(s.t), z: null, halves: s.halves.map(r4), p: null, enough: word !== "TOO FEW TO TELL", barsOk: same && word === "PART IS REAL", own: { verdict: same ? word : "NO ANSWER: the two programs differ" } };
}
export function partBeside(kept: readonly Kept[]) {
  const main = usable(kept), s = shareOf(main.rows), plain = shareOf(usable(kept, (r) => r.plain).rows), one = shareOf(main.rows.map((r) => ({ ...r, late: r.early })));
  return { share: short(s), clearOfOne: s.w == null || s.se == null ? null : s.w + 1.645 * s.se < 1, centsApart: s.apart == null ? null : Math.round(1000 * s.apart) / 10, leftOut: main.out, plainVersion: short(plain), byTheEarlyPriceAlone: { ...short(one), note: "flattering: an old or rough price makes a useless chance look good" } };
}

/** Where an ending stands for each part; a game's is worked out from its final score. */
const ENDS = { ledger: `(select bool_or(e.hit) from estimates e where e.kind in ('crowd', '${src7Params.more.kind}') and e.subject = r.id and e.hit is not null having count(distinct e.hit) = 1)`, results: "(select b.yes from bet_results b where b.venue = r.venue and b.id = r.id)", score: "null::boolean" } as const;
const KNOWN = { ledger: `exists (select 1 from estimates e where e.kind in ('crowd', '${src7Params.more.kind}') and e.subject = r.id and e.graded_at is not null)`, results: "exists (select 1 from bet_results b where b.venue = r.venue and b.id = r.id)", score: "r.final_home is not null" } as const;
const SCOPE = "from share_rows r where r.kind = $1 and r.day >= $2::date and r.day <= $3::date", args = (p: Part) => [p.part, KEEP.fromDay, p.through];

async function endedRows(sql: Sql, p: Part): Promise<Kept[]> {
  const rows = (await sql.query(`select r.unit, r.day::text as day, r.p::float8 as p, r.plain::float8 as plain, r.bid::float8 as bid, r.ask::float8 as ask, r.late_bid::float8 as late_bid, r.late_ask::float8 as late_ask, ${ENDS[p.ends]} as yes, r.asks, r.final_home as home, r.final_away as away ${SCOPE} order by r.day, r.unit, r.venue, r.id`, args(p))) as Array<Kept & { asks: unknown; home: number | null; away: number | null }>;
  return rows.map(({ asks, home, away, ...r }) => ({ ...r, yes: p.ends !== "score" ? r.yes : home == null || away == null ? null : cameTrue((typeof asks === "string" ? JSON.parse(asks) : asks) as Ask, { home: Number(home), away: Number(away) }) }));
}
/** The tests entered up to this entry's day that still hold the part's contracts. */
export async function stillHeld(p: Part, register?: Entry[]): Promise<string | null> {
  const { bundledRegister, heldBy, openTests } = await import("../audit34/held.ts"), all = register ?? (await bundledRegister());
  const before = all.filter((e) => e.id !== SHARE_ID && String(e.registered ?? e.id).slice(0, 10) <= SHARE_ID.slice(0, 10)), open = await openTests(before), { open: held } = heldBy(p.sort, before, (id) => open.has(id));
  return held.length ? `waits for ${held.length} older tests of the same contracts, the first is ${held[0]}` : null;
}
export function shareJudges(sql: Sql, _now: number, held: (p: Part) => Promise<string | null> = stillHeld): OnceEntry[] {
  return PARTS.map((p): OnceEntry => {
    let kept: Promise<Kept[]> | null = null;
    const rows = () => (kept ??= endedRows(sql, p));
    const counts = async (): Promise<Counts> => {
      if (!(await hasColumn(sql, "share_rows", "late_at"))) return { units: 0, graded: 0, dueDays: 0, note: "its table is not there yet" };
      // Whether an ending is stored, never which.
      const [c] = (await sql.query(`select count(distinct unit)::int as units, count(distinct unit) filter (where known)::int as graded, count(distinct day) filter (where known)::int as days from (select r.unit, r.day, ${KNOWN[p.ends]} as known ${SCOPE}) x`, args(p))) as Array<{ units: number; graded: number; days: number }>;
      return { units: Number(c.units), graded: Number(c.graded), dueDays: Number(c.days), note: "units are a game, a city's day, or a coin and the minute it settles" };
    };
    return { id: SHARE_ID, part: p.part, date: p.on, bar: "own", counts, waits: () => held(p), cell: async () => partCell(await rows()), also: async () => partBeside(await rows()) };
  });
}
