// audit36: the judges of four records of stocks (stocks.ts says which), read once by /api/jobs?mode=looks. Each works its
// figures out with two programs and keeps nothing where they part. Before the day only counts are read: rows, sessions and
// whether a row was graded, never a figure of one. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Counts } from "../algo7/looks.server.ts";
import type { OnceCell } from "../algo11/cells.ts";
import { obj, once } from "../algo11/eight.server.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { FORMULA_KIND_AT, type FormulaOutcome } from "../learn/learn5.ts";
import { WL_DAY_KIND } from "../learn/ratings.server.ts";
import { BEST_KIND_AT, type BestOutcome } from "../screener-best.ts";
import { sessionAfter } from "../signals/forward.ts";
import { chanceRead, chanceWord, CHANCE_ID, closedBefore, featureCells, featureRows, formulaRead, formulaWord, FORMULA_ID, INDICATOR_ID, MEDIA6_ID, readingCells, RULES, type ChanceDay, type FeatureRow, type ScanRow, type Ten } from "./stocks.ts";
import { chanceAgain, featureAgain, formulaAgain, readingAgain } from "./stocks-b.ts";
import { closesOf, r6, same, sessionsIn, type Closes } from "./sums.ts";

export type SecondStocks = { features?: typeof featureAgain; readings?: typeof readingAgain; chance?: typeof chanceAgain; formula?: typeof formulaAgain };
const iso = (v: unknown) => new Date(v as string).toISOString();
const back = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const rounded = <T,>(x: T): T => (typeof x === "number" ? r6(x) : Array.isArray(x) ? x.map(rounded) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, rounded(v)])) : x) as T;

async function closesFor(sql: Sql, symbols: readonly string[], from: string, to: string): Promise<Closes> {
  const all = [...new Set([...symbols, "SPY"])], rows: Array<{ symbol: string; d: string[]; c: number[] }> = [];
  for (let i = 0; i < all.length; i += 300) rows.push(...await sql<{ symbol: string; d: string[]; c: number[] }>`select symbol, array_agg(day::text order by day) as d, array_agg((close * adj_factor)::float8 order by day) as c from closes_daily where symbol = any(${all.slice(i, i + 300)}::text[]) and day between ${from}::date and ${to}::date group by symbol`);
  return closesOf(sessionsIn(from, to), rows);
}
const newestClose = async (sql: Sql): Promise<string> => { const [r] = await sql<{ d: string | null }>`select max(day)::text as d from closes_daily where symbol = 'SPY'`; return r?.d ? String(r.d).slice(0, 10) : ""; };
/** A kept cell whose words are the entry's own. */
const own = (words: Record<string, string>, main: { rows: number; days: number; mean: number | null; t: number | null; halves: readonly (number | null)[] }): OnceCell => ({
  rows: main.rows, dueDays: main.days, meanD: r6(main.mean), t: r6(main.t, 3), z: null, halves: main.halves.map((h) => r6(h)), p: null, enough: !Object.values(words).every((w) => w === "too few to tell"), barsOk: Object.values(words).some((w) => w === "passes"), own: words,
});

function features(sql: Sql, second = featureAgain): OnceEntry {
  const R = RULES.media6, until = `${R.lastAsOf}T23:59:59Z`;
  const read = once(async () => {
    const rows: FeatureRow[] = [];
    for (let from: string = R.firstAsOf; from <= R.lastAsOf; from = back(from, -14)) {
      const to = back(from, -14) > R.lastAsOf ? until : `${back(from, -14)}T00:00:00Z`;
      for (const r of await sql<Record<string, unknown>>`select entity, as_of, known_at, surprise, change, level, buzz, novel_24h, reader from entity_sentiment_features where kind = 'equity' and as_of >= ${`${from}T00:00:00Z`}::timestamptz and as_of < ${to}::timestamptz order by as_of, entity`)
        rows.push({ s: String(r.entity), asOf: iso(r.as_of), known: iso(r.known_at), v: [r.surprise, r.change, r.level, r.buzz].map((x) => (x == null ? null : Number(x))), novel: Number(r.novel_24h), reader: String(r.reader) });
    }
    const closes = await closesFor(sql, rows.map((r) => r.s), back(R.firstAsOf, 7), sessionAfter(closedBefore(until), R.horizon)), cells = featureCells(rows, closes);
    same(cells, second(rows, closes));
    return { rows, cells };
  });
  return {
    id: MEDIA6_ID, date: R.on, bar: "own",
    counts: async (): Promise<Counts> => {
      const [days, newest] = [await sql<{ d: string; n: number }>`select to_char(as_of at time zone 'UTC', 'YYYY-MM-DD') as d, count(*)::int as n from entity_sentiment_features where kind = 'equity' and as_of >= ${`${R.firstAsOf}T00:00:00Z`}::timestamptz and as_of < ${until}::timestamptz group by 1`, await newestClose(sql)];
      const sessions = [...new Set(days.map((r) => closedBefore(`${r.d}T12:00`)))], over = sessions.filter((d) => sessionAfter(d, R.horizon) <= newest).length;
      return { units: days.reduce((a, r) => a + Number(r.n), 0), graded: over, dueDays: over, note: `units are rows of stocks over ${sessions.length} sessions; graded is sessions whose next five have closed` };
    },
    cell: async () => { const { cells } = await read(), m = cells[0]!; return own(Object.fromEntries(cells.map((c) => [c.id, c.verdict])), { rows: m.names, days: m.sessions, mean: m.meanIc, t: m.t, halves: m.halves }); },
    also: async () => {
      const { rows, cells } = await read(), { late, older } = featureRows(rows), readers: Record<string, number> = {};
      for (const r of rows) readers[r.reader] = (readers[r.reader] ?? 0) + 1;
      return { note: "main cell S1; meanD is the mean rank correlation; the spread is the top fifth less the bottom fifth after one 0.2% round trip; of a session's several rows (a weekend's) the last before the open is read", cells: rounded(cells), shareWithANewStory: r6(rows.length ? rows.filter((r) => r.novel > 0).length / rows.length : null, 4), readers, leftOutLate: late, olderCopies: older };
    },
  };
}

function readings(sql: Sql, now: number, second = readingAgain): OnceEntry {
  const R = RULES.indicator;
  const read = once(async () => {
    const rows: ScanRow[] = [];
    for (let from: string = R.from; from <= R.to; from = back(from, -14)) for (const r of await sql<Record<string, unknown>>`select symbol, day::text as day, close, surge, plunge, high63, low63 from screen_days where day >= ${from}::date and day < ${back(from, -14)}::date and day <= ${R.to}::date order by day, symbol`)
      rows.push({ s: String(r.symbol), day: String(r.day).slice(0, 10), close: Number(r.close), f: [r.surge === true, r.plunge === true, r.high63 === true, r.low63 === true] });
    const today = new Date(now).toISOString().slice(0, 10), closes = await closesFor(sql, rows.map((r) => r.s), back(R.from, 400), today), a = readingCells(rows, closes);
    same(a, second(rows, closes));
    return { rows, closes, a };
  });
  return {
    id: INDICATOR_ID, date: R.on, bar: "own",
    counts: async (): Promise<Counts> => {
      const [days, newest] = [await sql<{ d: string; n: number; f: number }>`select day::text as d, count(*)::int as n, count(*) filter (where surge or plunge or high63 or low63)::int as f from screen_days where day between ${R.from}::date and ${R.to}::date group by 1`, await newestClose(sql)];
      const over = days.filter((r) => sessionAfter(String(r.d).slice(0, 10), R.horizon) <= newest);
      return { units: days.reduce((a, r) => a + Number(r.n), 0), graded: over.length, dueDays: over.length, note: `units are scanned stocks over ${days.length} sessions, ${days.reduce((a, r) => a + Number(r.f), 0)} of them under one of the four screens; graded is sessions whose next five have closed` };
    },
    cell: async () => { const { a } = await read(), m = a.cells[0]!; return own(Object.fromEntries(a.cells.map((c) => [c.id, c.verdict])), { rows: m.flagged, days: m.sessions, mean: m.gain, t: m.t, halves: m.halves }); },
    also: async () => {
      const { rows, closes, a } = await read(), far = readingCells(rows, closes, 20);
      return { note: "each reading is judged on its own; gain is the flagged stocks' mean less every scanned stock's, after costs; the flags are the stored ones, and a session re-measured since carries its later flags", ...rounded(a), twentySessionsDescribedOnly: rounded(far.cells.map(({ id, sessions, flagged, gain, t, beat, allBeat }) => ({ id, sessions, flagged, gain, t, beat, allBeat }))) };
    },
  };
}

function chance(sql: Sql, now: number, second = chanceAgain): OnceEntry {
  const R = RULES.chance, today = new Date(now).toISOString().slice(0, 10);
  const read = once(async () => {
    const days: ChanceDay[] = [], versions: Record<string, number> = {};
    const slots = (await sql<{ slot: string; v: string | null }>`select slot, detail->>'version' as v from estimates where kind = ${WL_DAY_KIND} and subject = 'stocks' and slot <= ${today} order by slot`);
    for (const s of slots) versions[s.v ?? "none"] = (versions[s.v ?? "none"] ?? 0) + 1;
    const mine = slots.filter((s) => s.v === R.version).map((s) => s.slot);
    for (let i = 0; i < mine.length; i += 15) for (const r of await sql<{ detail: unknown }>`select detail from estimates where kind = ${WL_DAY_KIND} and subject = 'stocks' and slot = any(${mine.slice(i, i + 15)}::text[]) order by slot`) { const d = obj(r.detail); days.push({ day: String(d.day), rows: d.rows as ChanceDay["rows"] }); }
    const closes = await closesFor(sql, days.flatMap((d) => d.rows.map((r) => r[0])), days[0]?.day ?? today, today), a = chanceRead(days, closes);
    same(a, second(days, closes));
    return { a, versions };
  });
  return {
    id: CHANCE_ID, date: R.on, bar: "own", count: { needs: R.closed, unit: "sessions whose windows have closed" }, early: (c) => c.graded >= R.closed,
    counts: async (): Promise<Counts> => {
      const [c] = await sql<{ n: number; g: number }>`select count(*)::int as n, count(graded_at)::int as g from estimates where kind = ${WL_DAY_KIND} and subject = 'stocks' and detail->>'version' = ${R.version}`;
      return { units: Number(c?.n ?? 0), graded: Number(c?.g ?? 0), dueDays: Number(c?.g ?? 0), note: "units are sessions" };
    },
    cell: async () => { const { a } = await read(); return own(chanceWord(a), { rows: a.names, days: a.scored, mean: a.gain.mean, t: a.gain.t, halves: a.halves }); },
    also: async () => {
      const { a, versions } = await read();
      return { note: "a gain above 0 means the model's chance missed by less. The base rate of a session is taken over every earlier session, as the entry says; knownThen takes only those whose twenty sessions were over by then and is described only. Unless the verdict is passes, the cards show the base rate beside the chance until the owner decides", ...rounded(a), versions };
    },
  };
}

function formula(sql: Sql, second = formulaAgain): OnceEntry {
  const R = RULES.formula, [mine, theirs, far] = [FORMULA_KIND_AT[20]!, BEST_KIND_AT[20], FORMULA_KIND_AT[60]!];
  const tens = async <T,>(kind: string): Promise<Ten<T>[]> => (await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${kind} and subject = 'stocks' and outcome is not null order by slot`).map((r) => ({ slot: String(r.slot).slice(0, 10), out: obj(r.outcome) as unknown as T }));
  const read = once(async () => {
    const [f, b, f60] = [await tens<FormulaOutcome>(mine), await tens<BestOutcome>(theirs), await tens<FormulaOutcome>(far)], a = formulaRead(f, b, f60);
    same(a, second(f, b, f60));
    return a;
  });
  return {
    id: FORMULA_ID, date: R.on, bar: "own", count: { needs: R.shared, unit: "shared sessions" }, early: (c) => c.graded >= R.shared,
    counts: async (): Promise<Counts> => {
      const [c] = await sql<{ f: number; b: number; n: number; both: number }>`
        select count(*)::int as f, (select count(*)::int from estimates where kind = ${theirs} and subject = 'stocks' and graded_at is not null) as b, count(b.slot)::int as both,
          count(*) filter (where (f.outcome->'top'->>'n')::int > 0 and (b.outcome->'top'->>'n')::int > 0)::int as n
        from estimates f left join estimates b on b.kind = ${theirs} and b.subject = 'stocks' and left(b.slot, 10) = left(f.slot, 10) and b.graded_at is not null where f.kind = ${mine} and f.subject = 'stocks' and f.graded_at is not null`;
      const named = Number(c?.n ?? 0);
      return { units: Number(c?.both ?? 0), graded: named, dueDays: named, note: `${Number(c?.f ?? 0)} sessions of the formula's list and ${Number(c?.b ?? 0)} of the Best buys list are graded; graded is the sessions both have a stock with a result` };
    },
    cell: async () => { const a = await read(), few = a.shared < R.shared; return { ...own({ verdict: formulaWord(a) }, { rows: a.shared, days: a.shared, mean: a.gain.mean, t: a.gain.t, halves: a.halves }), enough: !few }; },
    also: async () => ({ note: "gain is the formula's ten less the Best buys ten, per shared session; nothing is graded again", ...rounded(await read()) }),
  };
}

export const stockJudges = (sql: Sql, now: number, second: SecondStocks = {}): OnceEntry[] => [features(sql, second.features), readings(sql, now, second.readings), chance(sql, now, second.chance), formula(sql, second.formula)];
