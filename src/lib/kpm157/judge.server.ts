// kpm157 and kpm159: the judges of the two forward records (2026-12-31-kpm159-practice-cards-forward and
// 2026-12-31-kpm157-shown-buys-forward), read by /api/jobs?mode=looks. Counts only until 2027-07-01; then each part is read once
// and kept. And the reader that turns the rows into the shape of kpm151's map, shut until a kind's day has come and its
// judge has spoken.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { onceCell, type DayValue, type OnceCell } from "../algo11/cells.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { hasColumn } from "../game-start.server.ts";
import { KINDS, mayRead, type BuyRow, type Kind, type StartState } from "../kpm151/row.ts";
import { feeOf } from "./card.ts";
import { BUYS_ID, CARDS_ID, COIN_KIND, JUDGE, LINE_KIND, MLB_KINDS, NBA_KINDS, NFL_KINDS, WX_KIND, type Part } from "./kinds.ts";
import { LINE_CARDS_ID, LINE_JUDGE } from "../card2/ids.ts";
import { COIN_CARDS_ID, COIN_JUDGE } from "../card1/ids.ts";
import { NBA_CARDS_ID, NBA_JUDGE } from "../card7/ids.ts";
import { WX_CARDS_ID, WX_JUDGE } from "../card13/ids.ts";

type Other = { venue: string; id: string; side: "yes" | "no"; cost: number };
export type Row = {
  what: string; venue: string; id: string; side: "yes" | "no"; kind: string; part: string | null; unit: string; unit_day: string; subject: string; held_until: string; first_at: string; ends_at: string | null; closes_at: string | null; start_state: string | null;
  price: number; fee: number; fee_rate: number | null; price_at: string | null; chance: number | null; limit_price: number | null; shares: number | null; cost: number | null; got_price: number | null; got_at: string | null; edges: Array<{ kind: string; cost: number; other?: Other }>;
  yes: boolean | null; has: boolean; other_yes: boolean | null; other_has: boolean;
};
const PAIR = (r: Pick<Row, "kind">) => r.kind === "cross" || r.kind === "ladder" || r.kind === "best-lock-in";
const legOf = (r: Row): Other | null => (PAIR(r) ? (r.edges.find((e) => e.other?.id)?.other ?? null) : null);
/** What a row paid (0 or 1, a pair's two legs together) and what it cost, or why it has no answer. */
export function endOf(r: Row): { paid: number; cost: number; got: number | null } | "no result" | "void" | "no second leg" {
  const o = legOf(r);
  if (PAIR(r) && !o) return "no second leg";
  if (!r.has || (o && !r.other_has)) return "no result";
  if (r.yes == null || (o && r.other_yes == null)) return "void";
  const paid = ((r.side === "yes") === r.yes ? 1 : 0) + (o ? ((o.side === "yes") === r.other_yes ? 1 : 0) : 0);
  const got = r.got_price == null || o ? null : r.got_price + feeOf(r.venue, r.got_price, r.fee_rate);
  return { paid, cost: r.price + r.fee + (o?.cost ?? 0), got };
}
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** One game or question is one case: the plain mean over its rows, on its last day. */
export function unitValues(rows: readonly Row[], value: (r: Row) => number | null): DayValue[] {
  const by = new Map<string, { day: string; d: number[] }>();
  for (const r of rows) {
    const d = value(r);
    if (d == null) continue;
    const u = by.get(r.unit) ?? { day: r.unit_day, d: [] };
    if (r.unit_day > u.day) u.day = r.unit_day;
    u.d.push(d);
    by.set(r.unit, u);
  }
  return [...by.values()].map((u) => ({ day: u.day, d: mean(u.d) })).sort((a, b) => (a.day < b.day ? -1 : 1));
}
export const shownResult = (r: Row): number | null => { const e = endOf(r); return typeof e === "string" ? null : e.paid - e.cost; };
/** Bought at the first price stored later, where it was still at or under the limit. */
export const laterResult = (r: Row): number | null => { const e = endOf(r); return typeof e === "string" || e.got == null || (r.limit_price != null && r.got_price! > r.limit_price + 1e-9) ? null : e.paid - e.got; };

type Bars = { on: string; eventBy: string; units: number; days: number; t: number };
export function cellOf(rows: readonly Row[], laterToo: boolean, bars: Bars = JUDGE): OnceCell {
  const c = onceCell(unitValues(rows, shownResult), { rows: bars.units, days: bars.days, t: bars.t }), later = unitValues(rows, laterResult).map((x) => x.d);
  const ok = c.barsOk && (!laterToo || (later.length > 0 && mean(later) > 0));
  return { ...c, barsOk: ok, own: { verdict: !c.enough ? "TOO FEW TO TELL" : ok ? "PASSES" : "DID NOT PASS" } };
}
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
/** The practice budget of $100, card by card in order of closing, with its worst fall; and $1 on each card instead. */
export function practiceCurve(rows: readonly Row[]) {
  let money = 100, top = 100, worst = 0, flat = 0;
  const points: Array<[string, number]> = [];
  for (const r of [...rows].sort((a, b) => Date.parse(a.ends_at ?? a.unit_day) - Date.parse(b.ends_at ?? b.unit_day))) {
    const e = endOf(r);
    if (typeof e === "string" || r.shares == null || r.cost == null) continue;
    money += r.shares * e.paid - r.cost;
    flat += e.paid / e.cost - 1;
    top = Math.max(top, money);
    worst = Math.max(worst, top - money);
    const day = r.unit_day, last = points[points.length - 1];
    if (last?.[0] === day) last[1] = r4(money); else points.push([day, r4(money)]);
  }
  return { start: 100, end: r4(money), worstFall: r4(worst), points, oneDollarOnEach: r4(flat) };
}
function report(rows: readonly Row[]) {
  const ends = rows.map((r) => [r, endOf(r)] as const), good = ends.filter((x): x is readonly [Row, { paid: number; cost: number; got: number | null }] => typeof x[1] !== "string"), later = unitValues(rows, laterResult).map((x) => x.d);
  const out: Record<string, number> = {};
  for (const [, e] of ends) if (typeof e === "string") out[e] = (out[e] ?? 0) + 1;
  const ch = good.filter(([r]) => r.chance != null);
  return { rows: rows.length, left: out, cameTrue: good.length ? r4(mean(good.map(([, e]) => e.paid))) : null, meanCost: good.length ? r4(mean(good.map(([, e]) => e.cost))) : null, meanChance: ch.length ? r4(mean(ch.map(([r]) => r.chance!))) : null, atTheLaterPrice: { units: later.length, mean: later.length ? r4(mean(later)) : null } };
}

const FROM = `from bet_shown s left join bet_results r on r.venue = s.venue and r.id = s.id and r.checked_at < $1::date
  left join lateral (select e->'other' as o from jsonb_array_elements(s.edges) e where e->'other'->>'id' is not null limit 1) l on true
  left join bet_results q on q.venue = l.o->>'venue' and q.id = l.o->>'id' and q.checked_at < $1::date`;
const NBA_SQL = `(${NBA_KINDS.map((k) => `'${k.kind}'`).join(", ")})`;
const PART: Record<string, string> = {
  "spread-before": "s.what = 'card' and s.words->>'part' = 'spread-before'", "winner-live": "s.what = 'card' and s.words->>'part' = 'winner-live'", "total-live": "s.what = 'card' and s.words->>'part' = 'total-live'", "long-shot": "s.what = 'card' and s.words->>'part' = 'long-shot'",
  fair: "s.what = 'buy' and s.kind = 'fair'", cross: "s.what = 'buy' and s.kind = 'cross'", ladder: "s.what = 'buy' and s.kind = 'ladder'", leans: "s.what = 'lean'", cards: `s.what = 'card' and s.kind <> '${COIN_KIND.kind}' and s.kind not in ${NBA_SQL} and s.kind not in (${[...NFL_KINDS, ...MLB_KINDS].map((k) => `'${k.kind}'`).join(", ")}) and s.kind <> '${LINE_KIND.kind}' and s.kind <> '${WX_KIND.kind}'`,
  // card1 (register 2026-12-31-card1-coin-cards-forward).
  "coin-day": "s.what = 'card' and s.words->>'part' = 'coin-day'", "coin-long-shot": "s.what = 'card' and s.words->>'part' = 'coin-long-shot'", "coin-cards": `s.what = 'card' and s.kind = '${COIN_KIND.kind}'`,
  // card7 (register 2026-12-31-card7-nba-cards-forward).
  ...Object.fromEntries(["nba-winner", "nba-spread", "nba-total", "nba-long-shot"].map((p) => [p, `s.what = 'card' and s.words->>'part' = '${p}'`])), "nba-cards": `s.what = 'card' and s.kind in ${NBA_SQL}`,
  // card2 (register 2026-12-31-card2-line-cards-forward).
  "line-winner": "s.what = 'card' and s.words->>'part' = 'line-winner'", "line-long-shot": "s.what = 'card' and s.words->>'part' = 'line-long-shot'", "line-cards": `s.what = 'card' and s.kind = '${LINE_KIND.kind}'`,
  // card13 (register 2026-12-31-card13-weather-cards-forward): every weather card is a long shot.
  "wx-long-shot": `s.what = 'card' and s.kind = '${WX_KIND.kind}'`,
};
/** What another test holds past our day is written down and counted, not judged. */
const SCOPE = "s.unit_day <= $2::date and s.held_until < $1::date";
const SELECT = `select s.what, s.venue, s.id, s.side, s.kind, s.words->>'part' as part, s.unit, s.unit_day::text as unit_day, s.subject, s.held_until::text as held_until, s.first_at, s.ends_at, s.closes_at, s.start_state, s.price, s.fee, s.fee_rate, s.price_at, s.chance, s.limit_price, s.shares, s.cost, s.got_price, s.got_at, s.edges,
  r.yes, r.venue is not null as has, q.yes as other_yes, q.venue is not null as other_has ${FROM}`;
const tidy = (r: Record<string, unknown>): Row => ({ ...(r as Row), edges: (typeof r.edges === "string" ? JSON.parse(r.edges) : r.edges) ?? [], first_at: new Date(r.first_at as string).toISOString(), ends_at: r.ends_at == null ? null : new Date(r.ends_at as string).toISOString(), closes_at: r.closes_at == null ? null : new Date(r.closes_at as string).toISOString(), price_at: r.price_at == null ? null : new Date(r.price_at as string).toISOString() });

export function cardJudges(sql: Sql, _now: number): OnceEntry[] {
  const argsOf = (part: string) => (part.startsWith("coin-") ? [COIN_JUDGE.on, COIN_JUDGE.eventBy] : part.startsWith("nba-") ? [NBA_JUDGE.on, NBA_JUDGE.eventBy] : part.startsWith("line-") ? [LINE_JUDGE.on, LINE_JUDGE.eventBy] : part.startsWith("wx-") ? [WX_JUDGE.on, WX_JUDGE.eventBy] : [JUDGE.on, JUDGE.eventBy]);
  const rows = async (part: string) => ((await sql.query(`${SELECT} where ${PART[part]} and ${SCOPE}`, argsOf(part))) as Array<Record<string, unknown>>).map(tidy);
  const counts = (part: string) => async (): Promise<Counts> => {
    if (!(await hasColumn(sql, "bet_shown", "got_at"))) return { units: 0, graded: 0, dueDays: 0, note: "its table is not there yet" };
    // Whether a result is stored, never which.
    const [c] = (await sql.query(`select count(distinct s.unit)::int as units, count(distinct s.unit) filter (where r.venue is not null)::int as graded, count(distinct s.unit_day) filter (where r.venue is not null)::int as days from bet_shown s left join bet_results r on r.venue = s.venue and r.id = s.id and r.checked_at < $1::date where ${PART[part]} and ${SCOPE}`, argsOf(part))) as Array<{ units: number; graded: number; days: number }>;
    return { units: Number(c.units), graded: Number(c.graded), dueDays: Number(c.days), note: part === "leans" || part in { fair: 1, cross: 1, ladder: 1 } ? "units are questions" : part.startsWith("coin-") ? "units are a coin and a settling minute" : part.startsWith("wx-") ? "units are a city's day" : "units are games" };
  };
  const one = (id: string, part: string): OnceEntry => ({
    id, part, date: JUDGE.on, bar: "own", counts: counts(part), cell: async () => cellOf(await rows(part), part === "spread-before"),
    also: async () => ({ ...report(await rows(part)), ...(part === "spread-before" ? { everyCard: practiceCurve(await rows("cards")) } : {}) }),
  });
  const coin = (part: string): OnceEntry => ({
    id: COIN_CARDS_ID, part, date: COIN_JUDGE.on, bar: "own", counts: counts(part), cell: async () => cellOf(await rows(part), true, COIN_JUDGE),
    also: async () => ({ ...report(await rows(part)), ...(part === "coin-day" ? { everyCard: practiceCurve(await rows("coin-cards")) } : {}) }),
  });
  const line = (part: string): OnceEntry => ({
    id: LINE_CARDS_ID, part, date: LINE_JUDGE.on, bar: "own", counts: counts(part), cell: async () => cellOf(await rows(part), true, LINE_JUDGE),
    also: async () => ({ ...report(await rows(part)), ...(part === "line-winner" ? { everyCard: practiceCurve(await rows("line-cards")) } : {}) }),
  });
  const wx: OnceEntry = {
    id: WX_CARDS_ID, part: "wx-long-shot", date: WX_JUDGE.on, bar: "own", counts: counts("wx-long-shot"), cell: async () => cellOf(await rows("wx-long-shot"), true, WX_JUDGE),
    also: async () => { const all = await rows("wx-long-shot"); return { ...report(all), everyCard: practiceCurve(all) }; },
  };
  const nba = (part: string): OnceEntry => ({
    id: NBA_CARDS_ID, part, date: NBA_JUDGE.on, bar: "own", counts: counts(part), cell: async () => cellOf(await rows(part), true, NBA_JUDGE),
    also: async () => ({ ...report(await rows(part)), ...(part === "nba-winner" ? { everyCard: practiceCurve(await rows("nba-cards")) } : {}) }),
  });
  const cards: Part[] = ["spread-before", "winner-live", "total-live", "long-shot"];
  return [...cards.map((p) => one(CARDS_ID, p)), ...["fair", "cross", "ladder", "leans"].map((p) => one(BUYS_ID, p)), coin("coin-day"), coin("coin-long-shot"), ...["nba-winner", "nba-spread", "nba-total", "nba-long-shot"].map(nba), line("line-winner"), line("line-long-shot"), wx];
}

// ------------------------------------------------------------------ kpm151's map

const START: Record<string, StartState> = { "over an hour before": "over an hour before", "within the hour before": "within the hour before", "after the start": "after the start", "not a game": "not a game" };
/** One row as the map reads it; null where it has no answer yet. */
export function mapRow(r: Row): BuyRow | null {
  const e = endOf(r);
  if (typeof e === "string" || r.closes_at == null || !(KINDS as readonly string[]).includes(r.kind)) return null;
  const at = Date.parse(r.first_at);
  return { kind: r.kind as Kind, venue: r.venue as BuyRow["venue"], unit: r.unit, subject: r.subject, price: r.price, costWritten: e.cost, costGot: e.got, chance: r.chance, at, closeAt: Date.parse(r.closes_at), ageMin: r.price_at == null ? null : (at - Date.parse(r.price_at)) / 60_000, start: START[r.start_state ?? ""] ?? "start not known", paid: e.paid };
}
/** The rows of the kinds that may be read on this day, and none before: nothing is asked of the store for the others. */
export async function rowsForMap(sql: Sql, day: string, judged: ReadonlySet<Kind>): Promise<BuyRow[]> {
  const kinds = day >= JUDGE.on ? mayRead(day, judged) : [];
  if (!kinds.length) return [];
  const rows = (await sql.query(`${SELECT} where s.what in ('buy', 'lean') and s.kind = any($3::text[]) and ${SCOPE}`, [JUDGE.on, JUDGE.eventBy, kinds])) as Array<Record<string, unknown>>;
  return rows.flatMap((r) => mapRow(tidy(r)) ?? []);
}
