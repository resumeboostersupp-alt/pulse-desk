// algo22: puts a passed Weather version beside the board's own chance, for the page only (weather-yes.ts says why beside).
// Three things must all hold, and any fault leaves the board as it is:
//   1. its card is switched on (mode=algo21-on&id=card:<register entry>), which needs the owner's yes: both entries say so;
//   2. its look was read and kept, with the entry's own bars met;
//   3. the Tests list gives its verdict as passed, which adds the whole-register step the kept look cannot hold.
// The version then speaks by its own frozen rule on days that have not begun, as in its test; where it is silent, and on
// a day already under way, our own chance stays.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { algo11Params } from "../algo11/params.ts";
import { judgesOn } from "../algo21/switch.server.ts";
import type { WeatherCity } from "../weather.functions.ts";
import { CARD_TESTS, cardSwitch, type PassedDay } from "./weather-yes.ts";

type Kept = { date: string; cell: { rows: number; barsOk?: boolean; enough?: boolean } };
type Deps = { /** a test's verdict word on the Tests list */ verdict?: (id: string) => Promise<string | null> };
const ledgerWord = async (id: string) => (await (await import("../test-ledger.ts")).verdictFor(id, [])).verdict;

/** The test the card follows: switched on, kept with its bars met, and passed on the Tests list. The earlier look goes first: neither was tested against the other. */
export async function cardTest(sql: Sql, deps: Deps = {}): Promise<{ id: string; name: string; rows: number } | null> {
  const on = await judgesOn(sql), wanted = CARD_TESTS.filter((t) => on.has(cardSwitch(t.id)));
  const ready: Array<{ id: string; name: string; rows: number; date: string }> = [];
  for (const t of wanted) {
    const looks = await sql<{ value: unknown }>`select value from kv where key like ${`${algo11Params.keyPrefix}${t.id}:%`}`;
    const met = looks.map((r) => (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as Kept).filter((k) => k.cell.barsOk === true && k.cell.enough !== false).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (met && (await (deps.verdict ?? ledgerWord)(t.id)) === "passed") ready.push({ ...t, rows: met.cell.rows, date: met.date });
  }
  return ready.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))[0] ?? null;
}

export async function withPassed(sql: Sql, cities: WeatherCity[], now: number, deps: Deps = {}): Promise<WeatherCity[]> {
  try {
    const test = await cardTest(sql, deps);
    if (!test) return cities;
    const speak = test.id === CARD_TESTS[0].id ? await nbmDays(sql, now) : await jointDays(sql, now);
    return cities.map((c) => ({ ...c, days: c.days.map((d) => {
      const got = d.settled || d.day <= c.today ? null : speak(c, d);
      return got && Object.keys(got.chances).length ? { ...d, passed: { registerId: test.id, name: test.name, rows: test.rows, ...got } } : d;
    }) }));
  } catch { return cities; }
}
type Speak = (c: WeatherCity, d: WeatherCity["days"][number]) => Pick<PassedDay, "centre" | "chances"> | null;
async function nbmDays(sql: Sql, now: number): Promise<Speak> {
  const [{ nbmChallenger }, { storedBoardNbm }] = await Promise.all([import("../bp5/nbm-centre.ts"), import("../bp5/nbm-read.server.ts")]), kept = await storedBoardNbm(sql);
  return (c, d) => { const r = [...nbmChallenger({ station: c.station, kind: c.kind, spread: c.spread ?? null, readAt: c.readAt }, d, kept, now).rows]; return r.length ? { centre: r[0][1].centreNbm, chances: Object.fromEntries(r.map(([t, x]) => [t, x.oursNbm])) } : null; };
}
async function jointDays(sql: Sql, now: number): Promise<Speak> {
  const [{ jointShadow }, { storedAir }] = await Promise.all([import("../algo6/wx-joint.ts"), import("../algo6/air-read.server.ts")]), kept = await storedAir(sql);
  return (c, d) => { const r = jointShadow(c, d, kept, now); return r.centre != null && r.rows.size ? { centre: r.centre, chances: Object.fromEntries(r.rows) } : null; };
}
