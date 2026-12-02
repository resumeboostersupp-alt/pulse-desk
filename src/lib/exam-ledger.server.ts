// The exam collector, settler and record for the two weekly Economy models (see ./exam-ledger.ts for the registered
// rules). Server only. Every function here catches its own failures and returns a short note or an empty record: the
// quarter-hourly collector must never be stopped by an exam step.
//
// Exchange load, kept to what the register allows:
//   Mortgage: at most ONE read of the exchange per survey week, inside the Wednesday 20:00-21:00 UTC hour, and only
//     after our own inputs (Freddie Mac's survey, Treasury closes) are in hand. The turn is claimed in kv before the
//     read, so the pinger's other calls in that hour do not read again even if the first read failed.
//   Gas: the event's close is taken from the Economy page's own cached load (no extra request); only inside the 66-78
//     hour window, with our inputs in hand, is the event read, at most once an hour until its row is stored.
//   Settling: one read of a closed event at most once an hour, only for rows that hold a chance.
// Every exchange request goes through odds.functions' kalshi(), which queues requests and backs off after a refusal.
import { getSql, type Sql } from "@/lib/db";
import {
  EXAM_KIND,
  EXAM_RULES,
  buildGasExamRow,
  buildMortgageExamRow,
  examKey,
  examSample,
  gasPlacebo,
  inGasExamWindow,
  inMortgageExamWindow,
  isSecondRow,
  mortgagePlacebo,
  parseExamEvent,
  parseSettlement,
  rawWeeklyChanges,
  scoreExam,
  soonestQuestion,
  weeklyTreasuryMoves,
  type ExamModel,
  type ExamOutcome,
  type ExamRecordRow,
  type ExamRow,
  type ExamSummary,
  type KalshiEventRaw,
  type PlaceboResult,
} from "@/lib/exam-ledger";
import { surveyWeek } from "@/lib/mortgage-model";
import { wholesaleChange, type SpotPoint } from "@/lib/gas-model";

const asJson = <T,>(value: unknown): T | null => {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  return value as T;
};

const why = (error: unknown) => (error instanceof Error ? error.message : "unknown");

/** One caller wins the turn until the marker is `minutes` old (the same statement as bets.server's claim). */
async function takeTurn(sql: Sql, key: string, minutes: number): Promise<boolean> {
  const rows = (await sql.query(
    `insert into kv (key, value, at) values ($1, 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - make_interval(secs => $2) returning key`,
    [key, Math.max(60, minutes * 60)],
  )) as unknown[];
  return rows.length > 0;
}

async function storedRows(sql: Sql, entryId: string): Promise<Array<Pick<ExamRow, "entryId" | "eventTicker" | "surveyThursday">>> {
  const rows = await sql<{ slot: string; week: string | null }>`select slot, detail->>'surveyThursday' as week from estimates where kind = ${EXAM_KIND} and subject = ${entryId}`;
  return rows.map((r) => ({ entryId, eventTicker: String(r.slot), surveyThursday: r.week ?? null }));
}

/** Stores one exam row; the table's unique key (kind, subject, slot) refuses a second row for the same event. */
async function writeRow(sql: Sql, row: ExamRow): Promise<boolean> {
  const key = examKey(row);
  const due = new Date(Date.parse(row.closesAt ?? row.writtenAt) + 2 * 3600_000).toISOString();
  const done = await sql<{ id: number }>`
    insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${key.kind}, ${key.subject}, ${key.slot}, ${due}::timestamptz, ${null}::float8, ${JSON.stringify(row)}::jsonb)
    on conflict (kind, subject, slot) do nothing returning id`;
  return done.length > 0;
}

async function kalshiJson(path: string): Promise<unknown> {
  const { kalshi } = await import("@/lib/odds.functions");
  return kalshi(path);
}

/** One event with its markets, whichever of the two shapes the exchange answers with. */
function eventOf(data: unknown): KalshiEventRaw | null {
  const d = data as { event?: KalshiEventRaw; markets?: KalshiEventRaw["markets"] } | null;
  if (!d?.event) return null;
  return { ...d.event, markets: d.event.markets?.length ? d.event.markets : d.markets ?? [] };
}

// ------------------------------------------------------------------ collecting

async function collectMortgage(sql: Sql, now: number): Promise<string> {
  const rules = EXAM_RULES.mortgage;
  if (!inMortgageExamWindow(now)) return "mortgage: not the Wednesday hour";
  const week = surveyWeek(now);
  const stored = await storedRows(sql, rules.entryId);
  if (stored.some((s) => s.surveyThursday === week.thursday)) return "mortgage: this week is already written";
  // Our inputs first, so the one crowd read of the week is not spent while they are missing.
  const [{ fetchPmms }, { fetchYieldYear }] = await Promise.all([import("@/lib/outside/mortgage-rates"), import("@/lib/outside/treasury-yields")]);
  const year = new Date(now).getUTCFullYear();
  const [pmms, thisYear, lastYear] = await Promise.all([fetchPmms(), fetchYieldYear(year), new Date(now).getUTCMonth() === 0 ? fetchYieldYear(year - 1) : Promise.resolve(null)]);
  const last = pmms?.[pmms.length - 1];
  if (!last || !thisYear) return "mortgage: survey or Treasury figures not available, will try again within the hour";
  const closes = [...(lastYear ?? []), ...thisYear].map((r) => ({ date: r.date, y10: r.values["10"] as number })).filter((c) => Number.isFinite(c.y10));
  if (!(await takeTurn(sql, `exam-read:${rules.entryId}:${week.thursday}`, 24 * 60))) return "mortgage: this week's read was already taken";
  const data = (await kalshiJson(`/events?status=open&with_nested_markets=true&limit=10&series_ticker=${rules.series}`)) as { events?: KalshiEventRaw[] };
  const question = soonestQuestion((data.events ?? []).map((e) => parseExamEvent(e, rules.series)), now);
  if (!question?.closesAt) return "mortgage: no open question found";
  // The question must be this week's survey: it closes after now and no later than the Saturday after the Thursday.
  if (Date.parse(question.closesAt) > Date.parse(`${week.thursday}T00:00:00Z`) + 3 * 86400_000) return `mortgage: the soonest question (${question.eventTicker}) is not this week's`;
  const row = buildMortgageExamRow({ question, lastPmms: last, closes, now });
  if (isSecondRow(row, stored)) return "mortgage: a row for this event is already stored";
  const wrote = await writeRow(sql, row);
  return wrote ? `mortgage: wrote ${row.eventTicker}${row.skipped ? ` (skipped: ${row.reason})` : ""}` : "mortgage: row already stored";
}

const SPOT_PAGE = "https://www.eia.gov/dnav/pet/hist/EER_EPMRU_PF4_Y35NY_DPGD.htm";
let spotKept: { at: number; spot: SpotPoint[] } | null = null;

/** EIA's New York Harbor gasoline spot history (the page the model's wholesale input comes from), kept a day. */
async function loadSpot(now: number): Promise<SpotPoint[] | null> {
  if (spotKept && now - spotKept.at < 24 * 3600_000) return spotKept.spot;
  try {
    const { parseSpotPage } = await import("@/lib/econ-models.server");
    const res = await fetch(SPOT_PAGE, { headers: { "User-Agent": "PulseDesk/1.0 (personal research)", Accept: "text/html" }, signal: AbortSignal.timeout(10000) });
    if (res.status !== 200) return null;
    const spot = parseSpotPage(await res.text());
    if (spot.length < 20) return null;
    spotKept = { at: now, spot };
    return spot;
  } catch {
    return null;
  }
}

async function collectGas(sql: Sql, now: number): Promise<string> {
  const rules = EXAM_RULES.gas;
  // The close time from the Economy page's own load (cached a quarter of an hour; the crowd step reads it anyway).
  const { loadEconomy } = await import("@/lib/odds.functions");
  const page = (await loadEconomy().catch(() => [])).find((e) => e.series === rules.series);
  if (!page?.when || !page.id) return "gas: no open question on the Economy page";
  if (!inGasExamWindow(page.when, now)) return "gas: not in the 66-78 hour window";
  const stored = await storedRows(sql, rules.entryId);
  if (stored.some((s) => s.eventTicker === page.id)) return "gas: this event is already written";
  const [{ loadAaa }, { nyDay }] = await Promise.all([import("@/lib/outside/gas-prices"), import("@/lib/outside/treasury-yields")]);
  const [aaa, spot] = await Promise.all([loadAaa(now), loadSpot(now)]);
  if (!aaa || aaa.weekAgo == null || !aaa.asOf || !spot) return "gas: AAA or wholesale figures not available, will try again";
  const dW = wholesaleChange(spot, aaa.asOf);
  // Checked before the turn, so an hour without wholesale prices does not spend an exchange read.
  if (dW == null) return "gas: last week's wholesale change is not available yet, will try again";
  if (!(await takeTurn(sql, `exam-read:${rules.entryId}:${page.id}`, 60))) return "gas: read already taken this hour";
  const question = parseExamEvent(eventOf(await kalshiJson(`/events/${encodeURIComponent(page.id)}?with_nested_markets=true`)), rules.series);
  if (!question?.closesAt) return "gas: the event could not be read";
  if (!inGasExamWindow(question.closesAt, now)) return "gas: the event's own close is outside the 66-78 hour window";
  // The settle day is the New York date of the close, as the Economy card's model read uses it.
  const row = buildGasExamRow({ question, aaa, wholesaleChange: dW, settleDate: nyDay(Date.parse(question.closesAt)), now });
  // A missing model input is waited for (the window is twelve hours long) rather than written as a lost week.
  if (row.skipped) return `gas: no chance yet (${row.reason}), will try again`;
  if (isSecondRow(row, stored)) return "gas: a row for this event is already stored";
  const wrote = await writeRow(sql, row);
  return wrote ? `gas: wrote ${row.eventTicker}` : "gas: row already stored";
}

/**
 * Writes the exam rows that are due now. Idempotent: a second call for the same week or event writes nothing.
 * Never throws; returns a note for the collector's run log.
 */
export async function collectExams(now: number = Date.now()): Promise<string> {
  let sql: Sql;
  try {
    sql = await getSql();
  } catch (error) {
    return `exams: no database (${why(error)})`;
  }
  const notes: string[] = [];
  for (const [name, job] of [["mortgage", collectMortgage], ["gas", collectGas]] as const) {
    try {
      notes.push(await job(sql, now));
    } catch (error) {
      notes.push(`${name} exam failed: ${why(error)}`);
    }
  }
  return `exams: ${notes.join("; ")}`;
}

// ------------------------------------------------------------------ settling

/** Fills the outcome of exam rows whose event the exchange has settled. Never throws. */
export async function settleExams(now: number = Date.now()): Promise<string> {
  try {
    const sql = await getSql();
    const open = await sql<{ id: number; slot: string; detail: unknown }>`
      select id, slot, detail from estimates where kind = ${EXAM_KIND} and graded_at is null and due_at < ${new Date(now).toISOString()}::timestamptz order by due_at limit 200`;
    // At most six exchange reads per run. The cap is on reads, not on rows, so an old row the exchange has not settled
    // yet cannot hold back the rows behind it.
    let done = 0;
    let reads = 0;
    for (const r of open) {
      const row = asJson<ExamRow>(r.detail);
      if (!row) continue;
      let outcome: ExamOutcome | null = null;
      if (row.skipped || !row.rungs?.some((x) => x.ours != null)) {
        // A row with no chance is never scored, so the exchange is not asked about it.
        outcome = { status: "skipped", reason: row.reason ?? "no chance" };
      } else {
        if (reads >= 6) continue;
        if (!(await takeTurn(sql, `exam-settle:${r.id}`, 60))) continue;
        reads++;
        try {
          outcome = parseSettlement(eventOf(await kalshiJson(`/events/${encodeURIComponent(String(r.slot))}?with_nested_markets=true`)), row);
        } catch {
          continue;
        }
      }
      if (!outcome) continue;
      await sql`update estimates set graded_at = now(), hit = ${null}, outcome = ${JSON.stringify(outcome)}::jsonb where id = ${r.id} and kind = ${EXAM_KIND} and graded_at is null`;
      done++;
    }
    return `exams settled ${done}`;
  } catch (error) {
    return `exams settle failed: ${why(error)}`;
  }
}

// ------------------------------------------------------------------ the record

export type ExamRecord = { summaries: ExamSummary[]; unavailable: string | null };

/** Runs the registered placebos for a decided, passing exam; the first complete result is kept and reused. */
async function placeboFor(sql: Sql, exam: ExamModel, records: ExamRecordRow[], now: number): Promise<PlaceboResult | null> {
  const rules = EXAM_RULES[exam];
  const key = `exam-placebo:${rules.entryId}`;
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  const stored = asJson<PlaceboResult>(kept?.value);
  if (stored) return stored;
  const decision = examSample(rules, records, now).decision;
  if (!decision?.length) return null;
  let result: PlaceboResult;
  if (exam === "mortgage") {
    const [{ fetchPmms }, { fetchYieldYear }] = await Promise.all([import("@/lib/outside/mortgage-rates"), import("@/lib/outside/treasury-yields")]);
    const years = [...new Set(decision.map(({ rec }) => Number((rec.row.surveyThursday ?? rec.row.writtenAt).slice(0, 4))))];
    const wanted = [...new Set(years.flatMap((y) => [y - 1, y]))];
    const fetched = await Promise.all(wanted.map((y) => fetchYieldYear(y)));
    if (fetched.some((f) => !f)) return { ok: false, lines: [], share: null, draws: 0, control: null, error: "Treasury figures could not be read" };
    const closes = fetched.flatMap((f) => f ?? []).map((r) => ({ date: r.date, y10: r.values["10"] as number })).filter((c) => Number.isFinite(c.y10));
    const moves = new Map<string, number>();
    for (const y of years) for (const [k, v] of weeklyTreasuryMoves(closes, y)) moves.set(k, v);
    const pmms = await fetchPmms();
    if (!pmms) return { ok: false, lines: [], share: null, draws: 0, control: null, error: "the survey history could not be read" };
    result = mortgagePlacebo(decision, moves, rawWeeklyChanges(pmms));
  } else {
    const spot = await loadSpot(now);
    if (!spot) return { ok: false, lines: [], share: null, draws: 0, control: null, error: "wholesale prices could not be read" };
    result = gasPlacebo(decision, spot);
  }
  if (!result.error) {
    await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify({ ...result, ranAt: new Date(now).toISOString() })}::jsonb, now()) on conflict (key) do nothing`;
  }
  return result;
}

let recordKept: { at: number; record: ExamRecord } | null = null;

/** The scored summary of both exams for the Model page. Never throws. */
export async function loadExamRecord(now: number = Date.now()): Promise<ExamRecord> {
  if (recordKept && now - recordKept.at < 10 * 60_000) return recordKept.record;
  try {
    const sql = await getSql();
    const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${EXAM_KIND} order by id`;
    const records: ExamRecordRow[] = rows.map((r) => ({ row: asJson<ExamRow>(r.detail) as ExamRow, outcome: asJson<ExamOutcome>(r.outcome) })).filter((r) => r.row && Array.isArray(r.row.rungs));
    const summaries: ExamSummary[] = [];
    for (const exam of ["mortgage", "gas"] as const) {
      let summary = scoreExam(exam, records, now);
      if (summary.needsPlacebo) {
        const placebo = await placeboFor(sql, exam, records, now).catch((error) => ({ ok: false, lines: [], share: null, draws: 0, control: null, error: why(error) }) as PlaceboResult);
        summary = scoreExam(exam, records, now, placebo);
      }
      summaries.push(summary);
    }
    const record = { summaries, unavailable: null };
    recordKept = { at: now, record };
    return record;
  } catch (error) {
    return { summaries: [], unavailable: `The exam record could not be read: ${why(error)}` };
  }
}
