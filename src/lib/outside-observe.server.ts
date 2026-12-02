// The track record of every outside source: writing down each checkable figure a reader states (observeOutside)
// and reading back, per source, how the settled ones did beside the exchange's own price on the same rows
// (sourceRecord). Kept apart from the forward record (outside_marks, 2026-12-02-outside-forward), which this never
// reads or writes. Descriptive measurement only: nothing here is a registered test, and nothing here may be shown
// as a source being better or worse than the market.
import type { Sql } from "@/lib/db";
import { ENOUGH_QUESTIONS, NOT_YET, observationsFor, type ObservableRead, type ObservedQuestion } from "@/lib/outside-observe";

/**
 * Writes the observation rows for one question the exchange just answered, from the reads in hand. One statement,
 * at most MAX_ROWS rows, one row per bet, source and day (a second call the same day changes nothing). Returns the
 * number of rows offered (rows already there for today are skipped by the database). Never throws: a failure
 * returns 0, so it cannot stop the forward record's own writes.
 */
export async function observeOutside(sql: Sql, detail: ObservedQuestion, reads: ReadonlyArray<ObservableRead | null | undefined>, key = ""): Promise<number> {
  try {
    const rows = observationsFor(detail, reads ?? [], key || detail.title || "");
    if (!rows.length) return 0;
    const col = <K extends keyof (typeof rows)[number]>(k: K) => rows.map((r) => r[k]);
    await sql.query(
      `insert into outside_observations (venue, id, source, source_name, event_id, event, outcome, kind, how, chance, figure, unit, bid, ask, mid, price, closes_at, method, source_as_of)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[],
         $10::float8[], $11::float8[], $12::text[], $13::float8[], $14::float8[], $15::float8[], $16::float8[], $17::timestamptz[], $18::text[], $19::text[])
       on conflict do nothing`,
      [
        col("venue"), col("id"), col("source"), col("sourceName"), col("eventId"), col("event"), col("outcome"), col("kind"), col("how"),
        col("chance"), col("figure"), col("unit"), col("bid"), col("ask"), col("mid"), col("price"), col("closesAt"), col("method"), col("asOf"),
      ],
    );
    return rows.length;
  } catch {
    return 0;
  }
}

/** One band of stated chances and how often those outcomes came true. */
export type CalibrationBand = { from: number; to: number; rows: number; questions: number; /** Average chance the source stated in the band. */ said: number; /** Share that came true. */ came: number; /** Average of the exchange's middle over those of the band's rows that had a two-sided live quote (null when none did). */ market: number | null };

/** A mean with its standard error grouped by question (a question's rows count as one block). */
export type GroupedFigure = { mean: number; se: number | null };

/**
 * One source's track record. Descriptive, not a registered test. Lower log loss and Brier score are better; the
 * differences are the source's figure minus the exchange middle's on the very same rows.
 */
export type SourceRecord = {
  /** The reader id, e.g. "clubelo". */
  source: string;
  /** The source's name as its latest read gave it. */
  name: string;
  observations: number;
  questions: number;
  /** Rows (and questions) whose bet has settled yes or no. */
  settled: number;
  settledQuestions: number;
  firstAt: string | null;
  lastAt: string | null;
  /** Rows by kind: a chance the source states, or a pick (a figure or leader that lands in one outcome). */
  chanceRows: number;
  pickRows: number;
  /** Settled chance rows that also had a two-sided live quote, scored against the outcome. null when none. */
  scored: null | {
    rows: number;
    questions: number;
    logLoss: number;
    marketLogLoss: number;
    /** Source minus market, per row, with its grouped standard error. */
    logLossDiff: GroupedFigure;
    brier: number;
    marketBrier: number;
    brierDiff: GroupedFigure;
  };
  /** Stated chances in tenths, against how often they came true. */
  calibration: CalibrationBand[];
  /** Settled picks: how often the outcome a figure landed in came true, and the exchange's average middle over those rows that had a two-sided live quote. */
  picks: null | { rows: number; questions: number; came: number; market: number | null };
  /** True at ENOUGH_QUESTIONS settled questions or more. */
  enough: boolean;
  /** "not yet enough to say" below ENOUGH_QUESTIONS settled questions; otherwise a plain statement of what was measured. */
  reading: string;
};

const n = (x: unknown) => (x == null ? 0 : Number(x));
const nn = (x: unknown) => (x == null ? null : Number.isFinite(Number(x)) ? Number(x) : null);

// A chance of 0 or 1 that turns out wrong would make log loss infinite; both the source and the market are held
// inside 0.001 to 0.999 (the same hold as logLoss in outside-observe.ts).
const HOLD = (c: string) => `least(greatest(${c}, 0.001), 0.999)`;

const SCORE_SQL = `
with s as (
  select o.source, o.venue || '|' || o.event_id as q, ${HOLD("o.chance")} as p, ${HOLD("o.mid")} as m, case when r.yes then 1.0 else 0.0 end as y
  from outside_observations o join bet_results r on r.venue = o.venue and r.id = o.id
  where o.kind = 'chance' and r.yes is not null and o.chance is not null and o.mid is not null
),
l as (
  select source, q, -(y * ln(p) + (1 - y) * ln(1 - p)) as ls, -(y * ln(m) + (1 - y) * ln(1 - m)) as lm, (p - y) ^ 2 as bs, (m - y) ^ 2 as bm from s
),
g as (
  select source, q, count(*)::float8 as k, sum(ls) as ls, sum(lm) as lm, sum(bs) as bs, sum(bm) as bm from l group by source, q
),
t as (
  select source, sum(k) as rows, count(*)::float8 as groups, sum(ls) / sum(k) as ls, sum(lm) / sum(k) as lm, sum(bs) / sum(k) as bs, sum(bm) / sum(k) as bm from g group by source
)
select t.source, t.rows, t.groups, t.ls, t.lm, t.bs, t.bm,
  case when t.groups > 1 then sqrt(sum((g.ls - g.lm - (t.ls - t.lm) * g.k) ^ 2) * t.groups / (t.groups - 1)) / t.rows end as se_log,
  case when t.groups > 1 then sqrt(sum((g.bs - g.bm - (t.bs - t.bm) * g.k) ^ 2) * t.groups / (t.groups - 1)) / t.rows end as se_brier
from t join g on g.source = t.source
group by t.source, t.rows, t.groups, t.ls, t.lm, t.bs, t.bm`;

const COUNT_SQL = `
select o.source,
  (array_agg(o.source_name order by o.at desc))[1] as name,
  count(*) as observations,
  count(distinct o.venue || '|' || o.event_id) as questions,
  count(*) filter (where r.yes is not null) as settled,
  count(distinct o.venue || '|' || o.event_id) filter (where r.yes is not null) as settled_questions,
  count(*) filter (where o.kind = 'chance') as chance_rows,
  count(*) filter (where o.kind = 'pick') as pick_rows,
  to_char(min(o.at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as first_at,
  to_char(max(o.at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as last_at
from outside_observations o left join bet_results r on r.venue = o.venue and r.id = o.id
group by o.source`;

const BAND_SQL = `
select o.source, least(floor(o.chance * 10), 9)::int as band, count(*) as rows, count(distinct o.venue || '|' || o.event_id) as questions,
  avg(o.chance) as said, avg(case when r.yes then 1.0 else 0.0 end) as came, avg(o.mid) as market
from outside_observations o join bet_results r on r.venue = o.venue and r.id = o.id
where o.kind = 'chance' and r.yes is not null and o.chance is not null
group by o.source, band order by o.source, band`;

const PICK_SQL = `
select o.source, count(*) as rows, count(distinct o.venue || '|' || o.event_id) as questions,
  avg(case when r.yes then 1.0 else 0.0 end) as came, avg(o.mid) as market
from outside_observations o join bet_results r on r.venue = o.venue and r.id = o.id
where o.kind = 'pick' and r.yes is not null
group by o.source`;

/** The words shown with a source's numbers: never a comparison, only what was measured, or that it is too early. */
export function readingFor(settledQuestions: number): string {
  if (settledQuestions < ENOUGH_QUESTIONS) return NOT_YET;
  return `Measured on ${settledQuestions} settled questions. A description of how this source's figures did, not a registered test.`;
}

/** The record is read at most once a minute; two pages opened together share one read. */
const RECORD_MS = 60000;
let last: { at: number; p: Promise<SourceRecord[]> } | null = null;

/** Every source's track record, computed in the database (four grouped queries; nothing is loaded row by row). */
export function sourceRecord(sql: Sql): Promise<SourceRecord[]> {
  if (last && Date.now() - last.at < RECORD_MS) return last.p;
  const p = readSources(sql);
  last = { at: Date.now(), p };
  p.catch(() => {
    if (last?.p === p) last = null;
  });
  return p;
}

async function readSources(sql: Sql): Promise<SourceRecord[]> {
  const [counts, scores, bands, picks] = await Promise.all([sql.query(COUNT_SQL), sql.query(SCORE_SQL), sql.query(BAND_SQL), sql.query(PICK_SQL)]);
  const score = new Map(scores.map((r) => [String(r.source), r]));
  const pick = new Map(picks.map((r) => [String(r.source), r]));
  const band = new Map<string, CalibrationBand[]>();
  for (const r of bands) {
    const b = n(r.band);
    const list = band.get(String(r.source)) ?? [];
    list.push({ from: b / 10, to: (b + 1) / 10, rows: n(r.rows), questions: n(r.questions), said: n(r.said), came: n(r.came), market: nn(r.market) });
    band.set(String(r.source), list);
  }
  return counts
    .map((c): SourceRecord => {
      const source = String(c.source);
      const s = score.get(source);
      const k = pick.get(source);
      const settledQuestions = n(c.settled_questions);
      return {
        source,
        name: String(c.name ?? "") || source,
        observations: n(c.observations),
        questions: n(c.questions),
        settled: n(c.settled),
        settledQuestions,
        firstAt: (c.first_at as string | null) ?? null,
        lastAt: (c.last_at as string | null) ?? null,
        chanceRows: n(c.chance_rows),
        pickRows: n(c.pick_rows),
        scored: s
          ? {
              rows: n(s.rows),
              questions: n(s.groups),
              logLoss: n(s.ls),
              marketLogLoss: n(s.lm),
              logLossDiff: { mean: n(s.ls) - n(s.lm), se: nn(s.se_log) },
              brier: n(s.bs),
              marketBrier: n(s.bm),
              brierDiff: { mean: n(s.bs) - n(s.bm), se: nn(s.se_brier) },
            }
          : null,
        calibration: band.get(source) ?? [],
        picks: k ? { rows: n(k.rows), questions: n(k.questions), came: n(k.came), market: nn(k.market) } : null,
        enough: settledQuestions >= ENOUGH_QUESTIONS,
        reading: readingFor(settledQuestions),
      };
    })
    .sort((a, b) => b.settledQuestions - a.settledQuestions || b.observations - a.observations || a.source.localeCompare(b.source));
}
