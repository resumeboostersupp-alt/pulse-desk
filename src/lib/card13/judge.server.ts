// card13: the judge of our new weather chance (register 2026-12-31-card13-weather-high-forward), read by /api/jobs?mode=looks. Once, on
// its day: is it honest, and better than the plain version of the same forecasts. Counts only until then: open tests hold the same
// contracts until 2027-12-31. Each source has its own entry and rows (wx1). The cards have their own judge in kpm157/judge.server.ts.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { onceCell, type DayValue, type OnceCell } from "../algo11/cells.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import type { Counts } from "../algo7/looks.server.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { mergeDays } from "../climate-days.ts";
import { RECORD_JUDGE as J, SAME, SOURCES, type Source } from "./ids.ts";
import { CITIES } from "./wx.ts";

/** One range of a city's day: our chance, the plain one, the middle of the price when both sides had one, and whether it came true. */
export type RangeRow = { unit: string; day: string; p: number; q: number | null; mid: number | null; yes: boolean; /** its degrees, both ends in */ lo?: number | null; hi?: number | null };
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length, r4 = (x: number) => Math.round(x * 1e4) / 1e4, sq = (p: number, yes: boolean) => (p - (yes ? 1 : 0)) ** 2;
/** One city's day is one case: the mean over its ranges of the other's squared error less ours, in date order. */
export function gains(rows: readonly RangeRow[], other: (r: RangeRow) => number | null = (r) => r.q): DayValue[] {
  const by = new Map<string, { day: string; d: number[] }>();
  for (const r of rows) { const o = other(r); if (o == null) continue; const g = by.get(r.unit) ?? { day: r.day, d: [] }; g.d.push(sq(o, r.yes) - sq(r.p, r.yes)); by.set(r.unit, g); }
  return [...by.values()].map((g) => ({ day: g.day, d: mean(g.d) })).sort((a, b) => (a.day < b.day ? -1 : 1));
}
export function tenths(rows: readonly RangeRow[]) {
  const t = Array.from({ length: 10 }, () => ({ rows: 0, said: 0, came: 0 }));
  for (const r of rows) { const c = t[Math.min(9, Math.floor(r.p * 10))]; c.rows++; c.said += r.p; c.came += r.yes ? 1 : 0; }
  const full = t.filter((c) => c.rows >= J.tenthRows);
  return { worst: full.length ? r4(Math.max(...full.map((c) => Math.abs(c.said - c.came) / c.rows))) : null, tenths: t.map((c, i) => ({ from: i / 10, rows: c.rows, said: c.rows ? r4(c.said / c.rows) : null, came: c.rows ? r4(c.came / c.rows) : null })) };
}
/** wx1: on how many city days the official reading fits every range as it was settled. `highs` by unit, "KMDW 2027-01-05". */
export function sameReading(rows: readonly RangeRow[], highs: ReadonlyMap<string, number>) {
  const fits = new Map<string, boolean>(), without = new Set<string>(), differ: Record<string, number> = {};
  for (const r of rows) {
    const high = highs.get(r.unit);
    if (high == null) { without.add(r.unit); continue; }
    fits.set(r.unit, (fits.get(r.unit) ?? true) && ((r.lo == null || high >= r.lo) && (r.hi == null || high <= r.hi)) === r.yes);
  }
  for (const [unit, ok] of fits) if (!ok) { const station = unit.split(" ")[0]; differ[station] = (differ[station] ?? 0) + 1; }
  const same = [...fits.values()].filter(Boolean).length;
  return { cityDays: fits.size, same, share: fits.size ? r4(same / fits.size) : null, enough: fits.size >= SAME.cityDays, ok: same * 100 >= SAME.of100 * fits.size, differ, withoutAReading: without.size };
}
/** `same`: only for the record of The Weather Company, whose rule asks for it. */
export function wxCell(rows: readonly RangeRow[], same?: ReturnType<typeof sameReading>): OnceCell {
  const c = onceCell(gains(rows), { rows: J.cityDays, days: J.days, t: J.t }), { worst } = tenths(rows), enough = c.enough && (same?.enough ?? true), apart = same != null && !same.ok, ok = enough && !apart && c.barsOk && worst != null && worst <= J.gap + 1e-9;
  return { ...c, enough, barsOk: ok, own: { verdict: !enough ? "TOO FEW TO TELL" : apart ? "DID NOT PASS, the two sources differ" : ok ? "PASSES" : "DID NOT PASS" } };
}
export function besidePrice(rows: readonly RangeRow[]) {
  const priced = rows.filter((r) => r.mid != null), err = (f: (r: RangeRow) => number) => (priced.length ? r4(mean(priced.map((r) => sq(f(r), r.yes)))) : null);
  return { ranges: priced.length, withoutAPrice: rows.length - priced.length, ourError: err((r) => r.p), priceError: err((r) => r.mid!), ourGainACityDay: priced.length ? r4(mean(gains(priced, (r) => r.mid).map((x) => x.d))) : null };
}

/** The final official highs of the seven stations in the site's own store, by unit. */
async function officialHighs(sql: Sql, from: string): Promise<Map<string, number>> {
  const [{ storedRows }, { storedAcisRows }] = await Promise.all([import("../climate-days.server.ts"), import("../bp11/correction.server.ts")]), out = new Map<string, number>();
  for (const { station } of CITIES) {
    const days = mergeDays([...(await storedRows(sql, station, from)), ...(await storedAcisRows(sql, station, from))], from, J.through);
    for (const d of days.values()) if (d.final && d.high != null) out.set(`${station} ${d.day}`, d.high);
  }
  return out;
}

/** Two records of one chance: the first for rules that name the Weather Service's report, the second for The Weather Company's (wx1). */
export const weatherJudge = (sql: Sql, _now: number): OnceEntry[] => [recordJudge(sql, "nws"), recordJudge(sql, "twc")];
function recordJudge(sql: Sql, source: Source): OnceEntry {
  const from = "from weather_chances c cross join lateral jsonb_array_elements(c.ranges) g left join bet_results r on r.venue = 'kalshi' and r.id = g->>'id' and r.checked_at < $3::date where c.version = $1 and c.day <= $2::date", args = [SOURCES[source].version, J.through, J.on];
  let kept: Promise<RangeRow[]> | null = null;
  const rows = () => (kept ??= (sql.query(`select c.station || ' ' || c.day::text as unit, c.day::text as day, (g->>'p')::float8 as p, (g->>'q')::float8 as q, ((g->>'bid')::float8 + (g->>'ask')::float8) / 2 as mid, r.yes, (g->>'lo')::float8 as lo, (g->>'hi')::float8 as hi ${from} and r.yes is not null order by c.day, c.station, g->>'id'`, args) as Promise<unknown> as Promise<RangeRow[]>));
  const counts = async (): Promise<Counts> => {
    if (!(await hasColumn(sql, "weather_chances", "plain_width"))) return { units: 0, graded: 0, dueDays: 0, note: "its table is not there yet" };
    // Whether a result is stored, never which.
    const [c] = (await sql.query(`select count(distinct (c.station, c.day))::int as units, count(distinct (c.station, c.day)) filter (where r.venue is not null)::int as graded, count(distinct c.day) filter (where r.venue is not null)::int as days ${from}`, args)) as Array<{ units: number; graded: number; days: number }>;
    return { units: Number(c.units), graded: Number(c.graded), dueDays: Number(c.days), note: "units are a city's day" };
  };
  let read: Promise<ReturnType<typeof sameReading> | undefined> | null = null;
  const same = () => (read ??= source === "nws" ? Promise.resolve(undefined) : rows().then(async (all) => sameReading(all, all.length ? await officialHighs(sql, all[0].day) : new Map())));
  return { id: SOURCES[source].id, date: J.on, bar: "own", counts, cell: async () => wxCell(await rows(), await same()), also: async () => { const s = await same(); return { ...tenths(await rows()), price: besidePrice(await rows()), ...(s ? { sameReading: s } : {}) }; } };
}
