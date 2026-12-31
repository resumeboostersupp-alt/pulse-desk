// wx2: the judge of two tests on the rows of the day itself ('wx-sday', written since 2026-12-27), read once on 2027-06-30 by
// /api/jobs?mode=looks and marked by how the exchange settled each range, never by a reading of the Weather Service:
//   2026-12-31-wx2-weather-afternoon-price-forward   is our chance at 14:00 closer than the price at that time?
//   2026-12-31-wx2-weather-observed-own-forward      is it closer at 13:00 than the same chance without the airport's reading?
// Counts only before the day: whether a range has its answer, never which. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { studentUpper } from "../algo1/scan.ts";
import { dayRead, rd, type DayValue, type OnceCell } from "../algo11/cells.ts";
import { groupBy, num, obj, once } from "../algo11/eight.server.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { brief, logLoss, sdayWhole, type SdayRange, type SdayUnit } from "../algo12/cells.ts";
import { sdayUnits } from "../algo12/judges.server.ts";
import type { Sql } from "../db.ts";

export const DAY_OF = {
  on: "2027-06-30", through: "2027-06-27", t: 2, /** the price may be this much older than the row */ priceMinutes: 15,
  price: { id: "2026-12-31-wx2-weather-afternoon-price-forward", from: "2027-01-04", hour: 14, half: 400 },
  own: { id: "2026-12-31-wx2-weather-observed-own-forward", from: "2027-03-01", hour: 13, half: 300 },
} as const;
const HOURS = [13, 14, 15, 16] as const;

type Row = { ticker: string; day: string; hour: number; made: number; d: Record<string, unknown> };
export type Unit = SdayUnit & { /** the price was read at most fifteen minutes before the row was written */ fresh: boolean };
const unitKey = (station: unknown, day: string, hour: number) => `${String(station)}|${day}|${hour}`;

async function dayRows(sql: Sql, from: string): Promise<Row[]> {
  const rows = await sql<{ subject: string; slot: string; made: number; detail: unknown }>`select subject, slot, extract(epoch from made_at)::float8 * 1000 as made, detail from estimates where kind = 'wx-sday' and subject not like 'silent:%' and left(slot, 10) >= ${from} and left(slot, 10) <= ${DAY_OF.through} order by slot, subject`;
  return rows.map((r) => ({ ticker: r.subject, day: r.slot.slice(0, 10), hour: Number(r.slot.slice(11, 13)), made: Number(r.made), d: obj(r.detail) }));
}
/** The bets among these rows whose ending is stored. Not which way. */
async function answered(sql: Sql, from: string): Promise<Set<string>> {
  const rows = await sql<{ t: string }>`select distinct e.subject as t from estimates e where e.kind = 'wx-sday' and e.subject not like 'silent:%' and left(e.slot, 10) >= ${from} and left(e.slot, 10) <= ${DAY_OF.through}
    and (exists (select 1 from bet_results r where r.venue = 'kalshi' and r.id = e.subject and r.yes is not null) or exists (select 1 from estimates c where c.kind = 'crowd' and c.subject = e.subject and c.hit is not null))`;
  return new Set(rows.map((r) => r.t));
}
/** How they ended: the exchange's stored result, else the graded crowd row of the same bet. Called only by an open look. */
async function settledDayOf(sql: Sql, from: string): Promise<Map<string, 0 | 1>> {
  const rows = await sql<{ t: string; y: boolean }>`select t, y from (
      select subject as t, bool_or(hit) as y, 0 as src from estimates where kind = 'crowd' and hit is not null and subject in (select subject from estimates where kind = 'wx-sday' and left(slot, 10) >= ${from} and left(slot, 10) <= ${DAY_OF.through}) group by subject
      union all select id as t, yes as y, 1 as src from bet_results where venue = 'kalshi' and yes is not null and id in (select subject from estimates where kind = 'wx-sday' and left(slot, 10) >= ${from} and left(slot, 10) <= ${DAY_OF.through})) x order by src`;
  return new Map(rows.map((r) => [r.t, r.y ? 1 : 0] as const));
}
export function unitsOf(rows: readonly Row[], answer: ReadonlyMap<string, 0 | 1>): Unit[] {
  const fresh = new Map<string, boolean>();
  for (const r of rows) {
    const k = unitKey(r.d.station, r.day, r.hour), age = r.made - Date.parse(String(r.d.priceAt ?? ""));
    fresh.set(k, (fresh.get(k) ?? true) && age >= 0 && age <= DAY_OF.priceMinutes * 60_000);
  }
  return sdayUnits(rows, answer).map((u) => ({ ...u, fresh: fresh.get(unitKey(u.station, u.day, u.hour)) === true }));
}

const priced = (r: SdayRange) => !r.loose && r.crowd != null && r.crowd > 0 && r.crowd < 1;
type Gain = (u: Unit) => number | null;
/** Above 0: the chance is closer than the price. Null: no price that may be used. */
const overPrice = (said: (r: SdayRange) => number): Gain => (u) => {
  const rs = u.fresh ? u.ranges.filter(priced) : [];
  return rs.length ? rs.reduce((a, r) => a + logLoss(r.crowd!, r.y!) - logLoss(said(r), r.y!), 0) : null;
};
export const againstPrice = overPrice((r) => r.said);
/** Above 0: the airport's reading helped. */
export const againstPlain: Gain = (u) => u.ranges.reduce((a, r) => a + logLoss(r.ref, r.y!) - logLoss(r.said, r.y!), 0);
const values = (units: readonly Unit[], gain: Gain): DayValue[] => units.filter(sdayWhole).flatMap((u) => { const d = gain(u); return d == null ? [] : [{ day: u.day, d }]; });

/** Both halves of the dates must reach the count, a mean above 0 and the t on their own. */
export function halvesCell(xs: readonly DayValue[], half: number): OnceCell & { halvesT: Array<number | null> } {
  const all = dayRead(xs), days = [...new Set(xs.map((x) => x.day))].sort(), cut = new Set(days.slice(0, Math.floor(days.length / 2)));
  const parts = [dayRead(xs.filter((x) => cut.has(x.day))), dayRead(xs.filter((x) => !cut.has(x.day)))];
  const enough = parts.every((p) => p.rows >= half);
  return {
    rows: all.rows, dueDays: all.days, meanD: rd(all.mean, 6), t: rd(all.t, 3), z: null, halves: parts.map((p) => rd(p.mean, 6)), halvesT: parts.map((p) => rd(p.t, 3)),
    p: all.t == null ? null : studentUpper(all.t, all.days - 1), enough, barsOk: enough && parts.every((p) => p.mean != null && p.mean > 0 && p.t != null && p.t >= DAY_OF.t),
  };
}
const whyOut = (u: Unit, price: boolean): string | null =>
  !u.ranges.every((r) => r.y != null) ? "a range without its answer" : !sdayWhole(u) ? "not exactly one range paid" : !price ? null : !u.fresh ? "the price was over 15 minutes old" : u.ranges.some(priced) ? null : "no range with a close quote";
function alsoOf(units: readonly Unit[], hour: number, gain: Gain, price: boolean) {
  const main = units.filter((u) => u.hour === hour), read = (us: readonly Unit[], g: Gain) => brief(values(us, g)), out: Record<string, number> = {};
  for (const u of main) { const w = whyOut(u, price); if (w) out[w] = (out[w] ?? 0) + 1; }
  return {
    note: "no verdict but the main hour's; above 0 = the chance with the airport's reading is closer. Marked by how Kalshi settled",
    byHour: Object.fromEntries(HOURS.map((h) => [h, read(units.filter((u) => u.hour === h), gain)])),
    byStation: groupBy(main, (u) => u.station, (us) => read(us, gain)), leftOut: out,
    ...(price ? { withoutTheReading: read(main, overPrice((r) => r.ref)), rangesLeftOut: main.filter(sdayWhole).reduce((a, u) => a + u.ranges.filter((r) => !priced(r)).length, 0) } : {}),
  };
}

function judgeOf(sql: Sql, s: { id: string; from: string; hour: number; half: number }, gain: Gain, price: boolean): OnceEntry {
  const rows = once(() => dayRows(sql, s.from)), units = once(async () => unitsOf(await rows(), await settledDayOf(sql, s.from)));
  return {
    id: s.id, date: DAY_OF.on, bar: "register",
    counts: async (): Promise<Counts> => {
      const done = await answered(sql, s.from), by = groupBy((await rows()).filter((r) => r.hour === s.hour), (r) => unitKey(r.d.station, r.day, r.hour), (rs) => rs.every((r) => done.has(r.ticker)));
      const whole = Object.entries(by).filter(([, ok]) => ok).map(([k]) => k);
      return { units: Object.keys(by).length, graded: whole.length, dueDays: new Set(whole.map((k) => k.split("|")[1])).size, note: "units are a station's day" };
    },
    cell: async () => halvesCell(values((await units()).filter((u) => u.hour === s.hour), gain), s.half),
    also: async () => alsoOf(await units(), s.hour, gain, price),
  };
}
export const dayOfJudges = (sql: Sql): OnceEntry[] => [judgeOf(sql, DAY_OF.price, againstPrice, true), judgeOf(sql, DAY_OF.own, againstPlain, false)];
