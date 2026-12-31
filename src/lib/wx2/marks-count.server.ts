// wx2 (register 2026-12-31-wx2-weather-marks-source-count): two weather tests are marked by the Weather Service's report, while
// Kalshi's rules name The Weather Company. On how many of their days did both name the same range? The answer only chooses the
// words a verdict is told in. Read once by /api/jobs?mode=looks, when every voice of the first test has its verdict: how many
// days differ is a figure of that test's own (its mustAlsoReport), and nobody else may read it sooner
// (2026-12-29-algo20-open-test-contracts-rule, 2a). Before that: how many days hold a settlement, never how many differ.
// It reads what the first test's grader stored and nothing else: no price, no chance, no pick beside a settlement.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { OnceCell } from "../algo11/cells.ts";
import { num, obj, once } from "../algo11/eight.server.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import type { Counts } from "../algo7/looks.server.ts";
import type { Sql } from "../db.ts";
import { END_DATE, forwardRecord, KIND, madeInWindow, MIN_STATION_DAYS, REGISTERED_ON, VOICES, type ForwardRow, type RangeCell, type Voice } from "../weather-forward.ts";

export const MARKS = {
  id: "2026-12-31-wx2-weather-marks-source-count", first: "2026-12-02-weather-forward-nbm", second: "2026-12-24-models2-weather-voices-station-shift-forward",
  on: "2027-03-31", secondThrough: "2027-03-30", /** the first day surely under rules that name The Weather Company */ from: "2026-12-14",
  bothDays: 100, holds: 90, differ: 3,
} as const;
export const WORDS = { shown: "the same range as Kalshi paid on nearly every day", not: "against the Weather Service's report, not shown for the bet itself" } as const;

export type MarkRow = ForwardRow & { /** the range the exchange paid, as the grader stored it beside the report */ exchange: string | null; /** the second test scores this row */ second: boolean };
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** The rows as the first test's own page reads them (weather-forward.server.ts), and whether the second test's judge scores them (algo12). */
export async function markRows(sql: Sql): Promise<MarkRow[]> {
  const rows = await sql<{ subject: string; slot: string; made_at: string; detail: unknown; outcome: unknown; graded: boolean }>`
    select subject, slot, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as made_at, detail, outcome, graded_at is not null as graded from estimates where kind = ${KIND} order by slot, subject limit 20000`;
  return rows.map((r) => {
    const d = obj(r.detail), o = obj(r.outcome), [station = "", voice = ""] = r.subject.split("|"), settled = str(o.settled), chances = obj(d.shifted).chances;
    const ranges = (Array.isArray(d.ranges) ? (d.ranges as RangeCell[]) : []).map((c) => ({ ...c, lo: c.lo ?? -Infinity, hi: c.hi ?? Infinity }));
    return {
      station, date: String(r.slot), voice: voice as Voice, madeAt: r.made_at, center: num(d.center), pick: str(d.pick), ranges, excluded: str(d.excluded), graded: r.graded === true,
      settled, reading: num(o.reading), disagrees: typeof o.disagrees === "boolean" ? o.disagrees : undefined, exchange: str(o.exchange),
      second: (voice === "nbm" || voice === "hrrr") && String(r.slot) <= MARKS.secondThrough && r.graded === true && num(d.center) != null && num(d.spread) != null && ranges.some((c) => c.label === settled) && Array.isArray(chances) && chances.length === ranges.length,
    };
  });
}

type Tally = { days: number; holdBoth: number; differ: number };
export type Count = Tally & { holdsShare: number | null; differShare: number | null; ok: boolean };
const share = (a: number, b: number) => (b ? Math.round((a / b) * 1e4) / 1e4 : null);
export const countOf = (t: Tally): Count => ({ ...t, holdsShare: share(t.holdBoth, t.days), differShare: share(t.differ, t.holdBoth), ok: t.holdBoth >= MARKS.bothDays && t.holdBoth * 100 >= MARKS.holds * t.days && t.differ * 100 <= MARKS.differ * t.holdBoth });
export type VoiceCount = { all: Count; since: Count; words: string };
const told = (all: Tally, since: Tally): VoiceCount => { const [a, s] = [countOf(all), countOf(since)]; return { all: a, since: s, words: a.ok && s.ok ? WORDS.shown : WORDS.not }; };

const inTime = (r: ForwardRow) => REGISTERED_ON != null && r.madeAt.slice(0, 10) >= REGISTERED_ON && madeInWindow(r.madeAt, r.date);
/** The first test's settled station-days, by "station|date": its crowd rows with a report's reading. */
const settledDays = (rows: readonly MarkRow[]) => new Map(rows.filter((r) => r.voice === "crowd" && r.date <= END_DATE && inTime(r) && r.graded && r.reading != null).map((r) => [`${r.station}|${r.date}`, r] as const));

/** The first test: each voice's counted days, with the days its rule left out only because the exchange named another range. */
export function firstTest(rows: readonly MarkRow[], record = forwardRecord([...rows], END_DATE)): Record<string, VoiceCount> {
  const crowd = settledDays(rows);
  return Object.fromEntries(VOICES.map((voice) => {
    const of = record.voices.find((v) => v.voice === voice), through = of?.decided?.through ?? END_DATE;
    const days = rows.filter((r) => r.voice === voice && r.pick != null && r.date <= through && inTime(r)).flatMap((r) => {
      const c = crowd.get(`${r.station}|${r.date}`);
      return c && !c.excluded && (c.disagrees === true || (c.settled != null && c.pick != null)) ? [c] : [];
    });
    const tally = (xs: readonly MarkRow[]): Tally => ({ days: xs.length, holdBoth: xs.filter((c) => c.disagrees === true || c.exchange != null).length, differ: xs.filter((c) => c.disagrees === true).length });
    // The test's own program counts its days too. Where the two part, nothing is kept.
    if (days.filter((c) => c.disagrees !== true).length !== (of?.decided ?? of?.running)?.events) throw new Error("the two programs do not count the same days");
    return [voice, told(tally(days), tally(days.filter((c) => c.date >= MARKS.from)))];
  }));
}
/** The second test: how many of its days hold a settlement; the days that differ are the first test's in the same span, the most they can be. */
export function secondTest(rows: readonly MarkRow[]): Record<string, VoiceCount> {
  const crowd = settledDays(rows), differ = [...crowd.values()].filter((c) => c.disagrees === true).map((c) => c.date);
  return Object.fromEntries((["nbm", "hrrr"] as const).map((voice) => {
    const mine = rows.filter((r) => r.voice === voice && r.second);
    const tally = (xs: readonly MarkRow[]): Tally => {
      const dates = xs.map((r) => r.date).sort(), first = dates[0] ?? "9", last = dates.at(-1) ?? "0", holdBoth = xs.filter((r) => crowd.get(`${r.station}|${r.date}`)?.exchange != null).length;
      return { days: xs.length, holdBoth, differ: Math.min(holdBoth, differ.filter((d) => d >= first && d <= last).length) };
    };
    return [voice, told(tally(mine), tally(mine.filter((r) => r.date >= MARKS.from)))];
  }));
}

const asCell = (by: Record<string, VoiceCount>): OnceCell => {
  const all = Object.values(by).map((v) => v.all);
  return { rows: Math.max(0, ...all.map((c) => c.days)), dueDays: Math.max(0, ...all.map((c) => c.holdBoth)), meanD: null, t: null, z: null, halves: [], p: null, enough: all.length > 0, barsOk: false, own: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.words])) };
};

/** `dry`: the calendar and every other look that keeps nothing. It never reads the rows, not even to see whether the first test has decided. */
export function marksCount(sql: Sql, now: number, dry = false): OnceEntry[] {
  const rows = once(() => markRows(sql)), today = new Date(now).toISOString().slice(0, 10);
  // The first test's own program says whether it has decided.
  const undecided = once(async () => forwardRecord(await rows(), today).voices.filter((v) => v.verdict === "NOT YET").map((v) => v.voice));
  /** Whether a day holds a settlement, never whether it differs. */
  const counts = (second: boolean) => async (): Promise<Counts> => {
    const [c] = await sql<{ units: number; graded: number; days: number; held: number }>`select count(*)::int as units, count(*) filter (where e.graded_at is not null)::int as graded, count(distinct e.slot) filter (where e.graded_at is not null)::int as days, count(*) filter (where e.outcome->>'exchange' is not null)::int as held
      from estimates e where e.kind = ${KIND} and e.subject like '%|crowd' and e.slot <= ${second ? MARKS.secondThrough : END_DATE} and (not ${second}::boolean or exists (select 1 from estimates v where v.kind = e.kind and v.slot = e.slot and split_part(v.subject, '|', 1) = split_part(e.subject, '|', 1) and jsonb_typeof(v.detail->'shifted') = 'object'))`;
    return { units: Number(c?.units ?? 0), graded: Number(c?.graded ?? 0), dueDays: Number(c?.days ?? 0), note: `units are a station's day; ${Number(c?.held ?? 0)} hold a settlement beside the report` };
  };
  const later = async () => {
    const [c] = await sql<{ n: number }>`select count(*)::int as n from estimates e where e.kind = ${KIND} and e.subject like '%|crowd' and e.slot <= ${END_DATE} and e.graded_at is not null and e.outcome->>'reading' is not null and e.outcome->>'exchange' is null
      and exists (select 1 from jsonb_array_elements(e.detail->'ranges') g join bet_results r on r.venue = 'kalshi' and r.id = g->>'ticker' and r.yes is not null)`;
    return Number(c?.n ?? 0);
  };
  const waits = async () => { if (dry) return `opens when ${MARKS.first} has a verdict for every voice; a dry read does not look`; const v = await undecided(); return v.length ? `${MARKS.first} has no verdict yet for ${v.join(", ")}` : null; };
  const also = (read: () => Promise<Record<string, VoiceCount>>) => async () => ({ note: "a count, no verdict; it only chooses the words", byVoice: await read(), daysWithoutASettlementThatHaveOneNow: await later() });
  const [first, second] = [once(async () => firstTest(await rows())), once(async () => secondTest(await rows()))];
  return [
    { id: MARKS.id, part: "first test", date: MARKS.on, bar: "own", counts: counts(false), early: async (c) => c.graded >= MIN_STATION_DAYS && (dry || (await undecided()).length === 0), waits, cell: async () => asCell(await first()), also: also(first) },
    { id: MARKS.id, part: "second test", date: MARKS.on, bar: "own", counts: counts(true), waits, cell: async () => asCell(await second()), also: also(second) },
  ];
}
