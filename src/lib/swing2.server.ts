// Swing round 2's nightly list and forward record (register 2026-12-08-sw2-ensemble-forward; research/swing2-design.md
// section 8).
//
// "swing candidates" (collector step, after "swing setups" has finished the session): from the store, every scanned
// stock's closes are scored by the frozen close-only baseline (swing2-model.ts). The 60 highest and 15 context symbols
// (11 SPDR sector funds, ^VIX, HYG, IEF, ^TNX) get one Yahoo v8 daily chart (6 months) each through politeFetch. The
// reads share the five-family step's cap of 120 charts a collector run: this step reads only what that step left
// unused in the same run (kv "swing-run-reads"), and carries the rest over. Once every chart was tried (or at 13:00 UTC
// on the next session) the frozen ensemble ranks the stocks read, the list is published and the session's record is
// written before any later close exists. Any Yahoo refusal on record pauses the reads for a day.
//
// "grade swing candidates": from the store only (screen_days closes and the kept SPY closes), 21 sessions later.
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import { nextSession } from "./nyse-calendar.ts";
import { politeFetch } from "./polite-fetch.ts";
import * as S from "./swing2.ts";
import { SESSIONS_NEEDED, unionNote, type UnionReport } from "./closes-daily.ts";
import { keepReport, loadUnion } from "./closes-daily.server.ts";
import { barsFromChart } from "./swing.ts";
import { GIVE_UP_DAYS, judgeRow, ungradedNote, type Ungraded } from "./swing-grade.ts";
import { splitFactsFor } from "./swing-grade.server.ts";
import { algo11Params } from "./algo11/params.ts";
import { COMPANION_ID, ENSEMBLE_FORWARD_V2_ID, tally2v2 } from "./swing2-v2.ts";
import {
  CONTEXT_SYMBOLS,
  FIRST_RECORD_DAY2,
  candidate,
  gradeRow2,
  mergeBars,
  prescreen,
  rankRows,
  recordRows,
  sectorRanks,
  tally2,
  type Cand2,
  type Day2,
  type Graded2,
  type Outcome2,
  type Series,
  type Tally2,
  type View2,
} from "./swing2-live.ts";

export const VIEW2_KEY = "swing2-today";
export const STAGE2_KEY = "swing2-stage";
export const TALLY2_KEY = "swing2-tally";
/** The second record's tally (register 2026-12-12-sw2-ensemble-forward-v2): the same sessions without narrow-range rows. */
export const TALLY2_V2_KEY = "swing2-tally-v2";
export const DAY2_KIND = "swing2-top20-day";
/** Written by the five-family step at the end of each of its runs: how many charts it read, and when. */
export const RUN_READS_KEY = "swing-run-reads";
/** The cap both swing steps share in one collector run (unchanged from the five-family step's own). */
export const SHARED_READS_PER_RUN = 120;
const V1_VIEW_KEY = "swing-today";
const SPY_KEY = "swing-spy";
const REFUSAL_KEY = "swing-yahoo-refusal";
const YAHOO = "query1.finance.yahoo.com";
const HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const REFUSED = new Set([403, 418, 429, 451]);

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

export type FetchLike = (url: string, init: { headers: Record<string, string>; timeoutMs?: number }) => Promise<Response>;
type Market = { s: string; n: string; sec: string; cap?: number };
type Bars = NonNullable<ReturnType<typeof barsFromChart>>;
type Opts = { now?: Date; budgetMs?: number; fetch?: FetchLike; markets?: readonly Market[]; model?: S.FrozenModel; /** Tests: the most charts this run may read. */ maxReads?: number };

type Stage2 = {
  day: string;
  startedAt: string;
  todo: string[];
  /** Charts read so far, by symbol (context symbols and stocks). */
  bars: Record<string, Bars>;
  notRead: string[];
  pre: Record<string, { raw: number; p: number }>;
  pct63: Record<string, number>;
  breadth50: number | null;
  scanned: number;
  eligible: number;
  suspect: number;
  /** Scanned stocks with the 252 stored sessions the baseline needs (before the $5 and split checks). */
  withYear?: number;
  /** What the union of the two stores of closes found (empty when every shared day agreed). */
  closesNote?: string;
};

class Refusal extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`${YAHOO} refused (${status})`);
    this.status = status;
  }
}

async function chart(fetcher: FetchLike, symbol: string): Promise<Bars | null> {
  const res = await fetcher(`https://${YAHOO}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=6mo`, { headers: HEADERS, timeoutMs: 8000 });
  if (REFUSED.has(res.status) || res.headers.get("cf-mitigated") === "challenge") throw new Refusal(res.status);
  if (!res.ok) return null;
  try {
    return barsFromChart(await res.json());
  } catch {
    return null;
  }
}

const giveUpAt = (day: string) => `${nextSession(day)}T13:00:00.000Z`;
/** A record is graded once its 20-session window (entry the next close) has a stored close. */
export function dueAt2(day: string): string {
  let d = day;
  for (let k = 0; k < S.R2.hold + 1; k++) d = nextSession(d);
  return `${nextSession(d)}T02:00:00.000Z`;
}

/**
 * Every scanned stock's closes over the 430 days to `day`: the scan's stored closes together with the long store the
 * scan fills from its two-year chart (closes-daily.server.ts, 2026-12-08). The scan's rows alone start on 2026-11-04,
 * short of the 252 sessions the baseline needs. The grader below does not read this: it keeps its registered basis.
 */
async function loadSeries(sql: Sql, day: string): Promise<{ series: Map<string, Series>; report: UnionReport }> {
  const got = await loadUnion(sql, day);
  return { series: got.series, report: got.report };
}

const marketsOf = async (opts: Opts): Promise<readonly Market[]> => opts.markets ?? (await import("./universe-data.ts")).universe.markets;
const modelOf = async (opts: Opts): Promise<S.FrozenModel> => opts.model ?? (await import("./swing2-model.ts")).swing2Model;

/**
 * sig10: the read stocks that did not qualify, by reason ("; not qualifying: 58 under $20M a day, 2 no ATR; 60 charts
 * without a bar for 2026-12-16"), or "" when every read stock qualified. Exported for the test.
 */
export function whyNotNote(whyNot: ReadonlyMap<string, number>, noChartDay: number, day: string): string {
  if (!whyNot.size) return "";
  const parts = [...whyNot].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([why, n]) => `${n} ${why}`);
  return `; not qualifying: ${parts.join(", ")}${noChartDay ? `; ${noChartDay} chart${noChartDay === 1 ? "" : "s"} without a bar for ${day}` : ""}`;
}

/** The nightly list (collector step "swing candidates"). */
export async function collectSwing2(sql: Sql, opts: Opts = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const until = Date.now() + Math.max(0, opts.budgetMs ?? 30_000);
  const fetcher: FetchLike = opts.fetch ?? ((url, init) => politeFetch(url, init));
  const model = await modelOf(opts);
  if (!model.stack) return "swing candidates: no fitted model on file";
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return "swing candidates: no scan stored yet";
  const view = await kvGet<View2>(sql, VIEW2_KEY);
  if (view?.day === day && view.complete) return `swing candidates done for ${day}`;
  // The five-family step goes first: it keeps SPY's closes and its reads come out of the shared cap.
  const v1 = await kvGet<{ day: string | null; complete: boolean }>(sql, V1_VIEW_KEY);
  if (!(v1?.day === day && v1.complete)) return `swing candidates wait for the five-family step of ${day}`;
  const spyKept = await kvGet<{ days: string[]; closes: number[] }>(sql, SPY_KEY);
  if (!spyKept || !spyKept.days.includes(day)) return `swing candidates wait for SPY's close of ${day}`;
  const spyDays = spyKept.days.filter((d) => d <= day);
  const spy = new Map(spyKept.days.map((d, i) => [d, spyKept.closes[i]]));
  const markets = await marketsOf(opts);
  const info = new Map(markets.map((m) => [m.s, m]));
  const { yahooStop } = await import("./explosive-board.server.ts");
  const stop = await yahooStop(sql, now.getTime());

  let stage = await kvGet<Stage2>(sql, STAGE2_KEY);
  let series: Map<string, Series> | null = null;
  if (!stage || stage.day !== day) {
    const loaded = await loadSeries(sql, day);
    series = loaded.series;
    for (const s of [...series.keys()]) if (!info.has(s)) series.delete(s);
    const onDay = [...series.values()].filter((x) => x.d[x.d.length - 1] === day);
    const scanned = onDay.length;
    const withYear = onDay.filter((x) => x.d.length >= SESSIONS_NEEDED).length;
    if (scanned < markets.length * 0.6) return `swing candidates wait for the scan of ${day} (${scanned} of ${markets.length} stored)`;
    const pre = prescreen(model, series, day, spy, (s) => S.sectorFund(info.get(s)?.sec));
    const chosen = pre.ranked.slice(0, S.R2.prescreen);
    stage = {
      day,
      startedAt: now.toISOString(),
      todo: [...CONTEXT_SYMBOLS, ...chosen.map((x) => x.s)],
      bars: {},
      notRead: [],
      pre: Object.fromEntries(chosen.map((x) => [x.s, { raw: x.raw, p: x.p }])),
      pct63: Object.fromEntries(chosen.map((x) => [x.s, pre.pct63[x.s]]).filter((x) => x[1] != null)),
      breadth50: pre.breadth50,
      scanned,
      eligible: pre.eligible,
      suspect: pre.suspect,
      withYear,
      closesNote: unionNote(loaded.report),
    };
    await keepReport(sql, day, loaded.report, pre.eligible);
  }
  // Reads, inside what the five-family step left of the shared cap in this run.
  const used = await kvGet<{ at: string; n: number }>(sql, RUN_READS_KEY);
  const usedNow = used?.at && now.getTime() - Date.parse(used.at) < 20 * 60_000 ? Number(used.n) || 0 : 0;
  const cap = Math.max(0, Math.min(opts.maxReads ?? SHARED_READS_PER_RUN, SHARED_READS_PER_RUN - usedNow));
  let reads = 0;
  let note = "";
  if (stop) note = `; reads paused: ${stop}`;
  else {
    while (stage.todo.length && Date.now() < until && reads < cap) {
      const s = stage.todo[0];
      reads++;
      try {
        const b = await chart(fetcher, s);
        stage.todo.shift();
        if (b) stage.bars[s] = b;
        else stage.notRead.push(s);
      } catch (e) {
        if (e instanceof Refusal) {
          await kvSet(sql, REFUSAL_KEY, { host: YAHOO, status: e.status, at: now.toISOString() });
          note = `; reads stopped: ${e.message}`;
          break;
        }
        stage.todo.shift();
        stage.notRead.push(s);
      }
    }
    if (reads) await kvSet(sql, RUN_READS_KEY, { at: now.toISOString(), n: usedNow + reads });
  }
  const complete = stage.todo.length === 0 || now.toISOString() >= giveUpAt(day);
  if (!complete) {
    await kvSet(sql, STAGE2_KEY, stage);
    return `swing candidates ${day}: ${Object.keys(stage.bars).length} charts read, ${stage.todo.length} to go${note}`;
  }

  // ---- build the list
  series ??= (await loadSeries(sql, day)).series;
  const notes: string[] = [];
  const ctx = (sym: string) => new Map((stage!.bars[sym]?.days ?? []).map((d, i) => [d, stage!.bars[sym].close[i]]));
  const funds = new Map<string, Map<string, number>>(S.SECTOR_FUNDS.map((f) => [f, ctx(f)]));
  const missingCtx = CONTEXT_SYMBOLS.filter((s) => !stage!.bars[s]);
  if (missingCtx.length) notes.push(`Context not read today: ${missingCtx.join(", ")} (those readings enter as the average).`);
  const market = S.marketDays({ spy: spyDays.map((d) => [d, spy.get(d)!] as const), vix: ctx("^VIX"), hyg: ctx("HYG"), ief: ctx("IEF"), tnx: ctx("^TNX"), breadth: new Map(stage.breadth50 == null ? [] : [[day, stage.breadth50]]) });
  const ranks = sectorRanks(funds, spy, spyDays, day);
  const next = await kvGet<{ at?: string; recs: Record<string, { e?: [string, string, number] }>; read: string[] }>(sql, "catalysts-next");
  const earnRead = new Set(next?.read ?? []);
  let siDate: string | null = null;
  let siOf: (s: string) => { dtc: number | null; chg: number | null } | null = () => null;
  try {
    const si = await (await import("./short-interest.server.ts")).newestStoredRows(sql);
    if (si) {
      const { normSymbol } = await import("./short-interest.ts");
      siDate = si.meta.date;
      siOf = (s) => {
        const r = si.rows[normSymbol(s)];
        return r ? { dtc: r[3], chg: r[1] != null && r[1] > 0 ? r[0] / r[1] - 1 : null } : null;
      };
    }
  } catch {
    notes.push("Short interest was not read from the store (those readings enter as the average).");
  }
  const built: Array<Omit<Cand2, "rank" | "top">> = [];
  let read = 0, notRead = 0, suspect = stage.suspect ?? 0;
  const whyNot = new Map<string, number>();
  let noChartDay = 0;
  for (const [s, pre] of Object.entries(stage.pre)) {
    const ser = series.get(s);
    const b = stage.bars[s];
    if (!ser || !b) {
      notRead++;
      continue;
    }
    read++;
    const m = info.get(s);
    const fund = S.sectorFund(m?.sec);
    const earnDate = next?.recs?.[s]?.e?.[0] ?? null;
    const si = siOf(s);
    const got = candidate({
      model,
      symbol: s,
      name: m?.n ?? s,
      sector: m?.sec ?? "",
      cap: m?.cap ?? null,
      bars: mergeBars(ser, b),
      ext: { spy, sector: fund ? (funds.get(fund) ?? null) : null, market: (d) => market.get(d) ?? null, earnings: earnDate ? [earnDate] : [], earningsPastUnknown: true, svShort: null, svTotal: null, si: () => si },
      baseP: pre.p,
      xs: fund ? { sectorRank: ranks.get(fund) ?? null, stockPct: stage.pct63[s] ?? null } : null,
      earnDate,
      earnRead: earnRead.has(s),
      barsTo: b.days[b.days.length - 1],
    });
    if (got.row && got.row.day === day) built.push(got.row);
    else if (got.why?.includes("split")) suspect++;
    // sig10 (brief item 4, models3-check's swing2 misses: "0 of 60 read stocks qualify" on 3 sessions): why each read
    // stock did not qualify, and whether its chart held the session at all, so a missed record names its cause.
    if (!(got.row && got.row.day === day)) {
      const why = got.row ? "its last bar is not the session" : got.why ?? "no reason given";
      whyNot.set(why, (whyNot.get(why) ?? 0) + 1);
      if (!b.days.includes(day)) noChartDay++;
    }
  }
  if (suspect) notes.push(`${suspect} stock${suspect === 1 ? " was" : "s were"} left out for a one-session move of 30% or more in the stored closes (they are not split-adjusted, so it may be a split).`);
  const rows = rankRows(built);
  notes.push("Not stored live, so entered as the average: the last report's reaction and volume, sessions since the last report, the daily short-sale share.");
  const out: View2 = {
    day,
    builtAt: now.toISOString(),
    complete: true,
    modelThrough: model.trainedThrough,
    scanned: stage.scanned,
    eligible: stage.eligible,
    read,
    notRead,
    qualified: rows.length,
    suspect,
    rows,
    market: market.get(day) ?? null,
    asOf: { closes: day, context: stage.bars.HYG?.days.at(-1) ?? null, shortInterest: siDate, earnings: next?.at ?? null },
    notes,
  };
  await kvSet(sql, VIEW2_KEY, out);
  let rec = "";
  if (day >= FIRST_RECORD_DAY2 && rows.length) {
    const detail: Day2 = { day, version: 1, writtenAt: now.toISOString(), model: model.trainedThrough, rows: recordRows(rows), notRead };
    const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY2_KIND}, ${"day"}, ${day}, ${dueAt2(day)}::timestamptz, ${rows.filter((r) => r.top).length}::float8, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
    if (res.length) rec = `; record for ${day} written (${rows.filter((r) => r.top).length} in the list, ${rows.length} read)`;
  }
  await sql`delete from kv where key = ${STAGE2_KEY}`;
  const notQualified = whyNotNote(whyNot, noChartDay, day);
  return `swing candidates ${day}: ${rows.length} of ${read} read stocks qualify (${stage.eligible} ranked by the baseline)${rec}${notQualified}${note}${stage.withYear == null ? "" : `; ${stage.withYear} of ${stage.scanned} scanned stocks have ${SESSIONS_NEEDED}+ stored sessions`}${stage.closesNote ?? ""}`;
}

/** The forward record's grader (collector step "grade swing candidates"): store only. */
export async function gradeSwing2(sql: Sql, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const due = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${DAY2_KIND} and graded_at is null and due_at < ${now.toISOString()}::timestamptz order by slot limit 60`;
  const spyKept = await kvGet<{ days: string[]; closes: number[] }>(sql, SPY_KEY);
  const spy = new Map((spyKept?.days ?? []).map((d, i) => [d, spyKept!.closes[i]]));
  let graded = 0;
  let open = 0;
  let waiting = 0;
  const left: Ungraded[] = [];
  // A session kept open for a waiting row is looked at again each run, so the read is not capped at the 5 oldest
  // (they would block every newer session); the clock bounds it instead.
  const stopAt = Date.now() + 8_000;
  for (const d of due) {
    if (Date.now() >= stopAt) break;
    const rec = asJson<Day2>(d.detail);
    const syms = rec.rows.map((r) => r[0]);
    const until = new Date(Date.parse(`${rec.day}T00:00:00Z`) + 50 * 86400_000).toISOString().slice(0, 10);
    const series = await sql<{ symbol: string; d: string[]; c: number[] }>`
      select symbol, array_agg(day::text order by day) as d, array_agg(close order by day) as c
      from screen_days where symbol = any(${syms}::text[]) and day >= ${rec.day}::date and day <= ${until}::date group by symbol`;
    const by = new Map(series.map((r) => [r.symbol, { d: r.d.map((x) => String(x).slice(0, 10)), c: r.c.map(Number) }]));
    const facts = await splitFactsFor(sql, syms, rec.day, until);
    // A row waits until its own window is stored; a session closes only when no row is waiting (swing-grade.ts).
    const pastGiveUp = now.toISOString() >= new Date(Date.parse(`${rec.day}T00:00:00Z`) + GIVE_UP_DAYS * 86400_000).toISOString();
    const trades: Graded2[] = [];
    const ungraded: Ungraded[] = [];
    let waitingHere = 0;
    for (const row of rec.rows) {
      const ser = by.get(row[0]);
      const v = judgeRow({ recDay: rec.day, days: ser?.d ?? [], closes: ser?.c ?? [], atr: row[4], hold: S.R2.hold, spy, facts: facts.get(row[0]), pastGiveUp });
      const g = v.state === "graded" ? gradeRow2(row, ser!.d, ser!.c, spy) : null;
      if (g) trades.push(g);
      else if (v.state === "wait") waitingHere++;
      else ungraded.push([row[0], row[1], v.state === "graded" ? "no grade from its stored closes" : v.why]);
    }
    if (waitingHere) {
      waiting += waitingHere;
      open++;
      continue;
    }
    const out: Outcome2 = { gradedAt: now.toISOString(), trades, missing: ungraded.length, ungraded };
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(out)}::jsonb where id = ${d.id} and graded_at is null`;
    graded++;
    left.push(...ungraded);
  }
  const tally = await refreshTally2(sql, now);
  return `swing candidates graded ${graded} session${graded === 1 ? "" : "s"}${open ? `; ${open} due session${open === 1 ? "" : "s"} kept open for ${waiting} row${waiting === 1 ? "" : "s"} whose window is not stored yet` : ""}${ungradedNote(left)}; ${tally.gradedSessions} of ${tally.sessions} sessions graded`;
}

export async function refreshTally2(sql: Sql, now: Date): Promise<Tally2> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${DAY2_KIND} order by slot`;
  const records = rows.map((r) => ({ rec: asJson<Day2>(r.detail), out: r.outcome == null ? null : asJson<Outcome2>(r.outcome) }));
  // algo12: both records are judged once; the first verdict stands.
  const decided = (x: Tally2) => x.verdict !== "running";
  const tally = await keepVerdict(sql, S.ENSEMBLE_FORWARD_ID, tally2(records, now.toISOString().slice(0, 10)), decided);
  await kvSet(sql, TALLY2_KEY, tally);
  // The second record reads the same rows; it writes nothing to estimates and never touches the first record's tally.
  await kvSet(sql, TALLY2_V2_KEY, await keepVerdict(sql, ENSEMBLE_FORWARD_V2_ID, tally2v2(records, now.toISOString().slice(0, 10)), decided));
  return tally;
}

/** One written pick and, once graded, how it ended. */
export type Track2Row = { day: string; s: string; p: number; close: number; status: "open" | "graded" | "no close"; exitDay?: string; how?: "T" | "S" | "W"; net?: number; spy?: number; /** Why a row of a closed session has no grade (records closed from 2026-12-09). */ why?: string };
export type Swing2Load = { view: View2 | null; tally: Tally2 | null; track: Track2Row[]; trackDays: number; /** The second record's tally; absent until the grader has run once after it shipped. */ tallyV2?: Tally2 | null; /** audit38: the kept verdict of the same-swing-size check beside it. */ companion?: string | null };

const COMPANION_KEY = `${algo11Params.keyPrefix}${COMPANION_ID}:0`;
/** The tab's read: the list, the tally and the last 40 written sessions' top 20. */
export async function readSwing2(sql: Sql): Promise<Swing2Load> {
  const kv = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${VIEW2_KEY}, ${TALLY2_KEY}, ${TALLY2_V2_KEY}, ${COMPANION_KEY})`;
  const by = new Map(kv.map((r) => [r.key, r.value]));
  const recs = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${DAY2_KIND} order by slot desc limit 40`;
  const track: Track2Row[] = [];
  for (const r of recs) {
    const rec = asJson<Day2>(r.detail);
    const out = r.outcome == null ? null : asJson<Outcome2>(r.outcome);
    const g = new Map((out?.trades ?? []).map((t) => [t[0], t]));
    const why = new Map((out?.ungraded ?? []).map((u) => [u[0], u[2]]));
    for (const row of rec.rows) {
      if (!row[1]) continue;
      const t = g.get(row[0]);
      track.push(t ? { day: rec.day, s: row[0], p: row[2], close: row[3], status: "graded", exitDay: t[3], how: t[4], net: t[5], spy: t[6] } : out ? { day: rec.day, s: row[0], p: row[2], close: row[3], status: "no close", why: why.get(row[0]) } : { day: rec.day, s: row[0], p: row[2], close: row[3], status: "open" });
    }
  }
  return { view: by.has(VIEW2_KEY) ? asJson<View2>(by.get(VIEW2_KEY)) : null, tally: by.has(TALLY2_KEY) ? asJson<Tally2>(by.get(TALLY2_KEY)) : null, track, trackDays: recs.length, tallyV2: by.has(TALLY2_V2_KEY) ? asJson<Tally2>(by.get(TALLY2_V2_KEY)) : null, companion: by.has(COMPANION_KEY) ? (asJson<{ cell?: { own?: { verdict?: string } } }>(by.get(COMPANION_KEY)).cell?.own?.verdict ?? null) : null };
}
