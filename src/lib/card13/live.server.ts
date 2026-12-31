// card13 (register 2026-12-31-card13-weather-high-forward): the step behind /api/jobs?mode=weather-card-make, twice an hour after the
// BUY job. OFF until switched on. Stored rows only: it asks nobody. The three forecasts, the misses and the prices are what the
// Weather page and the more-stations record already keep; they are read here and never written. Each evening it writes down our new
// chance for the coming day, once a city, under the entry of the source its rules name (ids.ts, SOURCES), and then makes
// the practice cards (cards.server.ts).
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import { BOARD_INPUTS_KEY, reviveInputs, type BoardInputs } from "../audit14/weather-inputs.ts";
import { withHot, type HotQuote } from "../bets-board.ts";
import { mergeDays } from "../climate-days.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { kv } from "../kpm157/store.server.ts";
import { partShut } from "../shut-markets.ts";
import { src7Params } from "../src7/params.ts";
import { LIVE, RECORD_ID, RECORD_JUDGE, SOURCES, type Source } from "./ids.ts";
import { chanceOf, CITIES, curveOf, eventOf, plainOf, readRange, sourceOf, type CityDef, type Curve, type Inputs, type Range } from "./wx.ts";

export const RECORD_SWITCH = "card13-weather-record-switch";
const VERSIONS = Object.values(SOURCES).map((s) => s.version);
const HOUR = 3_600_000, DAY = 24 * HOUR, iso = (t: number) => new Date(t).toISOString(), dayAt = (t: number) => iso(t).slice(0, 10);

const reading = () => import("../kpm156/reading.server.ts");
export const recordSwitch = async (sql: Sql) => (await reading()).readSwitch(sql, RECORD_SWITCH);
export async function setRecord(sql: Sql, on: boolean) {
  if (on && !(await hasColumn(sql, "weather_chances", "plain_width"))) return { ok: false, note: "migration 0411 has not run" };
  return { ok: true, ...(await (await reading()).setSwitch(sql, RECORD_SWITCH, on)) };
}

export type Bet = { id: string; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; feeRate: number | null; seenAt: string | null };
export type Line = { bet: Bet; range: Range; source: Source; p: number; plain: number | null };
export type Named = { read: number; refused: number; why: Record<string, number> };
export type CityNow = { c: CityDef; why: string | null; inputs: Inputs | null; curve: Curve | null; forecastAt: number | null; missesAt: number | null; nws: { value: number; at: number } | null; lines: Line[]; /** questions we could not read, by reason */ left: Record<string, number>; /** questions read and not read, by the source their rule names */ named: Record<string, Named>; /** the start of a rule that names another place, for the status */ rule: string | null };
export type Now = { at: number; day: string; /** within the hours in which a chance is written and a card may be made */ open: boolean; cities: CityNow[] };

/** The day a run is about, and whether it is the evening before: from 01:00 to 05:00 UTC of the day itself. Outside, the next one to come. */
export function windowOf(now: number): { day: string; open: boolean } {
  const hour = new Date(now).getUTCHours() + new Date(now).getUTCMinutes() / 60, open = hour >= LIVE.fromHour && hour < LIVE.toHour;
  return { day: dayAt(hour < LIVE.toHour ? now : now + DAY), open };
}
/** What the site keeps for one city, or why that is not enough. */
export function inputsOf(c: CityDef, kept: BoardInputs, week: readonly number[], day: string, now: number): Pick<CityNow, "why" | "inputs" | "forecastAt" | "missesAt" | "nws"> {
  const k = kept.cities[c.series], f = k?.forecast, m = k?.misses, v = k?.missVoices, nws = k?.nws?.[day], models = f?.value?.[day] ?? [];
  const out = { inputs: null, forecastAt: f?.at ?? null, missesAt: m?.at ?? null, nws: nws && Number.isFinite(nws.value) ? { value: nws.value, at: nws.at } : null };
  if (!f || now - f.at > LIVE.forecastMaxH * HOUR) return { ...out, why: f ? "the forecasts we hold are too old" : "no forecasts are kept" };
  if (models.length !== 3) return { ...out, why: "not all three forecasts cover the day" };
  if (!m || now - m.at > LIVE.missesMaxH * HOUR) return { ...out, why: m ? "the recent misses we hold are too old" : "no recent misses are kept" };
  if (m.value.length < LIVE.leastDays) return { ...out, why: "too few recent days with a reading" };
  if (!v || v.at !== m.at || v.value.apart.length !== 3) return { ...out, why: "how the three forecasts differed lately is not kept" };
  return { ...out, why: null, inputs: { day, models, misses: m.value, apart: v.value.apart, week } };
}

/** The readings of days 2 to 8 before the day, from the site's own store. */
async function weekOf(sql: Sql, station: string, day: string): Promise<number[]> {
  const [{ storedRows }, { correctionOn, storedAcisRows }] = await Promise.all([import("../climate-days.server.ts"), import("../bp11/correction.server.ts")]);
  const t = Date.parse(`${day}T00:00:00Z`), from = dayAt(t - 8 * DAY), rows = await storedRows(sql, station, from);
  if (await correctionOn(sql)) rows.push(...(await storedAcisRows(sql, station, from)));
  return [...mergeDays(rows, from, dayAt(t - 2 * DAY)).values()].flatMap((d) => (d.high == null ? [] : [d.high]));
}

export async function readNow(sql: Sql, now: number): Promise<Now> {
  const w = windowOf(now), [board, more] = await Promise.all([BOARD_INPUTS_KEY, src7Params.more.inputsKey].map(async (k) => reviveInputs(await kv<unknown>(sql, k))));
  const [{ readShut }, { newestAll }] = await Promise.all([import("@/lib/shut-markets.server"), import("@/lib/bets-board.server")]), events = CITIES.map((c) => eventOf(c, w.day));
  const [stored, newest, shut] = await Promise.all([
    sql.query(`select b.id, b.event_id, b.outcome, b.price::float8 as price, b.bid::float8 as bid, b.ask::float8 as ask, b.bid_size::float8 as bid_size, b.ask_size::float8 as ask_size, b.fee_rate::float8 as fee_rate, b.seen_at, r.rule
      from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id where b.venue = 'kalshi' and b.event_id = any($1::text[]) order by b.id`, [events]) as Promise<unknown> as Promise<Array<Record<string, unknown>>>,
    newestAll(sql).catch(() => new Map<string, HotQuote>()), readShut(sql).catch(() => ({}))]);
  const n = (x: unknown) => (x == null ? null : Number(x));
  const rows = partShut(withHot(stored.map((r) => ({ venue: "kalshi", id: String(r.id), event: String(r.event_id), outcome: String(r.outcome ?? ""), rule: r.rule == null ? null : String(r.rule), price: n(r.price), bid: n(r.bid), ask: n(r.ask), bidSize: n(r.bid_size), askSize: n(r.ask_size), feeRate: n(r.fee_rate), seenAt: r.seen_at == null ? null : iso(new Date(r.seen_at as string).getTime()) })), newest), shut).open;
  const cities: CityNow[] = [];
  for (const [i, c] of CITIES.entries()) {
    const got = inputsOf(c, c.kept === "board" ? board : more, await weekOf(sql, c.station, w.day), w.day, now), curve = got.inputs ? curveOf(c.city, got.inputs) : null;
    const x: CityNow = { c, ...got, curve, why: got.why ?? (curve ? null : "an input is not a number"), lines: [], left: {}, named: {}, rule: null };
    const mine = rows.filter((r) => r.event === events[i]);
    for (const r of mine) {
      const range = readRange(c, w.day, r), source = sourceOf(r.rule), by = (x.named[source ? SOURCES[source].name : r.rule ? "neither, or both" : "no stored rule"] ??= { read: 0, refused: 0, why: {} });
      if ("why" in range || !source) {
        const why = "why" in range ? range.why : "the rule is not in the words we know";
        by.refused++; by.why[why] = (by.why[why] ?? 0) + 1; x.left[why] = (x.left[why] ?? 0) + 1;
        if (/another place|words we know/.test(why)) x.rule ??= r.rule?.slice(0, 200) ?? null;
        continue;
      }
      by.read++;
      if (!curve) continue;
      x.lines.push({ source, bet: { id: r.id, bid: r.bid, ask: r.ask, bidSize: r.bidSize, askSize: r.askSize, feeRate: r.feeRate, seenAt: r.seenAt }, range, p: chanceOf(curve, range), plain: plainOf(curve, range) });
    }
    // One city's day is one row of one record. Who decides must then be the same for all of it.
    if (new Set(x.lines.map((l) => l.source)).size > 1) { x.lines = []; x.why ??= "the questions of the day name two different sources"; }
    if (!x.why && !x.lines.length) x.why = mine.length ? "no question on the day could be read for sure" : "no open question on the day is stored";
    cities.push(x);
  }
  return { at: now, day: w.day, open: w.open, cities };
}

const r5 = (x: number) => Math.round(x * 1e5) / 1e5;
/** One row a city, at the first run of the evening that can make it; a row already there stays as it is. */
export async function writeRecord(sql: Sql, r: Now): Promise<{ written: number }> {
  const rows = r.open ? r.cities.filter((x) => !x.why && x.curve).map((x) => ({
    version: SOURCES[x.lines[0].source].version, station: x.c.station, day: r.day, city: x.c.city, at: iso(r.at), forecast_at: iso(x.forecastAt!), misses_at: iso(x.missesAt!), middle: r5(x.curve!.middle), width: r5(x.curve!.width), plain_middle: r5(x.curve!.plainMiddle), plain_width: r5(x.curve!.plainWidth),
    inputs: { models: x.inputs!.models, misses: x.inputs!.misses.length, x: x.curve!.x.map(r5), nws: x.nws?.value ?? null, ...(x.lines[0].source === "twc" ? { decides: SOURCES.twc.name } : {}) },
    ranges: x.lines.map((l) => ({ id: l.bet.id, lo: l.range.lo, hi: l.range.hi, p: r5(l.p), q: l.plain == null ? null : r5(l.plain), bid: l.bet.bid, ask: l.bet.ask, at: l.bet.seenAt })),
  })) : [];
  const cols = "version text, station text, day date, city text, at timestamptz, forecast_at timestamptz, misses_at timestamptz, inputs jsonb, middle real, width real, plain_middle real, plain_width real, ranges jsonb", names = cols.split(", ").map((x) => x.split(" ")[0]).join(", ");
  const written = rows.length ? ((await sql.query(`insert into weather_chances (${names}) select ${names} from jsonb_to_recordset($1::jsonb) as x(${cols}) where not exists (select 1 from weather_chances w where w.station = x.station and w.day = x.day and w.version = any($2::text[])) on conflict do nothing returning 1`, [JSON.stringify(rows), VERSIONS])) as unknown[]).length : 0;
  await sql.query(`delete from weather_chances where day <= $1::date and $2::timestamptz > $3::date + interval '${LIVE.keepDaysAfterJudge} days'`, [RECORD_JUDGE.through, iso(r.at), RECORD_JUDGE.on]);
  return { written };
}

const cityLines = (r: Now) => r.cities.map((x) => ({ city: x.c.name, station: x.c.station, chance: !x.why, why: x.why, ranges: x.lines.length, questions: x.named, leftOut: x.left, ...(x.rule ? { ruleSays: x.rule } : {}), forecastAt: x.forecastAt == null ? null : iso(x.forecastAt), missesAt: x.missesAt == null ? null : iso(x.missesAt), recentReadings: x.inputs?.week.length ?? null, officialForecastKept: x.nws != null }));
export type CityLine = ReturnType<typeof cityLines>[number];
export type MakeAnswer = { ok: boolean; on: boolean; note?: string; day?: string; inItsHours?: boolean; cities?: CityLine[]; record?: { written: number }; cards?: unknown };
/** One run: the rows, then the cards. `dry`: worked out from what is kept, nothing written; it also runs while off and at any hour. */
export async function makeWx(sql: Sql, now = Date.now(), opts: { dry?: boolean } = {}): Promise<MakeAnswer> {
  const { on } = await recordSwitch(sql), table = await hasColumn(sql, "weather_chances", "plain_width");
  if (!opts.dry && (!on || !table)) return { ok: true, on, note: on ? "migration 0411 has not run" : "off: nothing is written or shown" };
  const r = await readNow(sql, now), record = opts.dry ? undefined : await writeRecord(sql, r);
  // The record is written by now; cards that cannot be made are said, and the answer is then not ok.
  const cards = await import("./cards.server.ts").then((m) => m.makeWxCards(sql, r, { dry: opts.dry })).catch((e: unknown) => ({ ok: false, note: e instanceof Error ? e.message.slice(0, 160) : "not made" }));
  return { ok: cards.ok, on, day: r.day, inItsHours: r.open, cities: cityLines(r), ...(record ? { record } : {}), cards };
}

/** The row on /api/health, amber at worst: was a chance written in the last evening? Null while the record is off. */
export async function wxCheck(sql: Sql, now = Date.now()): Promise<{ id: string; ok: boolean; level: "green" | "amber"; ageHours: number | null; limitHours: number; text: string } | null> {
  const s = await recordSwitch(sql);
  if (!s.on) return null;
  const [r] = (await sql.query("select max(at) as last, count(distinct station) filter (where at > $1::timestamptz - interval '30 hours')::int as cities from weather_chances where version = any($2::text[])", [iso(now), VERSIONS])) as Array<{ last: string | null; cities: number }>;
  const age = r?.last ? Math.round((now - new Date(r.last).getTime()) / HOUR) : null, limitHours = 30, fresh = s.since != null && now - Date.parse(s.since) < limitHours * HOUR, ok = (age != null && age <= limitHours) || (age == null && fresh);
  return { id: "own-weather-chance", ok, level: ok ? "green" : "amber", ageHours: age, limitHours, text: `Our new weather chance: ${age == null ? "nothing written yet" : `last written ${age} hours ago (limit ${limitHours}), for ${r.cities} of ${CITIES.length} cities`}.` };
}

/** Counts only: never a result, a reading of the day or a miss. */
export async function wxStatus(sql: Sql, now = Date.now()) {
  const [on, table, r, cards] = await Promise.all([recordSwitch(sql), hasColumn(sql, "weather_chances", "plain_width"), readNow(sql, now), import("./cards.server.ts").then((m) => m.wxCardStatus(sql, now))]);
  const rows = table ? await sql.query("select city, version, count(*)::int as days, sum(jsonb_array_length(ranges))::int as ranges, max(day)::text as last_day, max(at) as last from weather_chances where version = any($1::text[]) group by 1, 2 order by 1, 2", [VERSIONS]) : "migration 0411 has not run";
  return { ok: true, register: RECORD_ID, records: Object.values(SOURCES), record: on, judgedOn: RECORD_JUDGE.on, rows, cards, next: { day: r.day, inItsHours: r.open, hours: "01:00 to 05:00 UTC", cities: cityLines(r) }, note: "Counts only. How the chances came out is read once, on the registered day." };
}
