// The live picks engine (register 2026-12-02-picks-engine): the month-end step, the grader and
// the loader. Every calculation of the score, the lists, the stops and the sizes is the code in
// src/lib/picks-engine.ts, imported unchanged; the history record and the fit's sums to continue
// from are src/lib/picks-engine-results.ts. This file only reads prices, keeps state and writes rows.
//
// WHAT THE SITE ALREADY COLLECTS, AND WHAT IT CANNOT SUPPLY
// The "plays" row keeps only the top tenth of a two-year ranking, and the model portfolio reads two
// years of month-end closes (24 months). The engine needs 37 month-end closes for every stock (its
// readings reach 36 months back) and, for the fit, the month before as well: 38. No table or kv
// value holds that, and nothing holds daily closes for stops. So this file reads, from
// query1.finance.yahoo.com ONLY:
//   - five years of month-end closes for every stock in the site's list (the v7 spark feed the model
//     portfolio reads, range=5y instead of 2y, twenty symbols a request), once per month-end;
//   - one year of daily closes (the v8 chart feed the exploder record reads, one symbol a request)
//     for the BUY list only: at the month-end for the stops and the typical moves, and once each
//     weekday evening for the stops shown during the month.
// Pacing and refusals are those of src/lib/exploder-forward.server.ts: two requests in flight, a
// 300 ms pause, at most `budgetMs` (20 s) of reading a collector run, progress kept in kv between
// runs; a 403, a 429 or a web page stops every read for 24 hours (kv "picks-refusal"), and no other
// host or client is ever tried. The range=5y spark read is UNVERIFIED against the live feed (this
// was written without network access); a symbol the feed answers with fewer months is simply not
// scored, and a month with fewer than 500 stocks priced is skipped with that reason.
//
// THE MONTH-END STEP (stepPicks), for month M = the last finished calendar month:
//   1. Only months after the history's last act (picksEngineResults.statsUsedAt). The lists the
//      rule held when history ended are the starting point, shown as not live until then.
//   2. Reads must finish and every row must be written BEFORE THE FIRST SESSION OF THE NEXT MONTH
//      OPENS (13:30 UTC on the first weekday of M+1, never after the open in summer or winter). A
//      month not finished by then is SKIPPED (kv "picks-skipped", with the reason), never written
//      late: so no list row can exist after the next month's prices do.
//   3. Phase "monthly": the spark read, spread over runs, kept in kv "picks-monthly:<M>:<n>".
//      When complete: every newly finished month is added to the fit's sums (monthRows + rowStats +
//      addStats), the fit is solved (solveRidge), every stock is scored (scoreMonth), and both
//      lists are stepped (stepList) from the stored lists moved by the month's prices (drift). The
//      result is kept in kv "picks-pending"; the monthly slices are deleted.
//   4. Phase "daily": the BUY list's daily closes (last month's list, for stops; this month's, for
//      typical moves), spread over runs, only derived figures kept.
//   5. Write, in this order (each part harmless to repeat): the rows, the month's returns for the
//      grader, the two pretend accounts, the state. Rows (no new table, estimates):
//        kind "picks-buy"   subject = symbol, slot = M, quoted = close: close, score, place, the nine
//                           readings and their ranks and pushes, stop, equal size, risk size
//                           (reported only), notes (logged only, never in the score)
//        kind "picks-avoid" subject = symbol, slot = M, quoted = close: the same without stop or size
//        kind "picks-list"  subject "buy" / "avoid", slot = M: weights, cost, turnover, the fit
//      unique on (kind, subject, slot), inserted "on conflict do nothing"; a row is never edited
//      except to record its outcome.
//   kv: "picks-state" (the lists now), "picks-paper-plain" (BUY without stops, a PaperAccount whose
//   `yard` is the same money in every stock), "picks-paper-stops" (BUY with stops), "picks-returns:<P>"
//   (the month after P, for grading), "picks-stops-live" (stops hit so far this month, display only).
//
// GRADING (gradePicks): a month's rows are graded once the following month-end has been stepped:
// each BUY stock against the average stock that month (hit = it beat it), each AVOID stock as
// registered (hit = it trailed it), each list row's month return against the average (BUY after its
// cost, AVOID with none). Rows whose following month-end was skipped are closed without a score.
// Then the forward tally: too few to say before 24 graded months, judged ONCE at 36 (the first 36
// graded months, kept in kv "picks-judgement" and never recomputed) with the registered bar.
//
// CHOICES THE REGISTER LEAVES OPEN, FIXED HERE BEFORE ANY LIVE RESULT EXISTS:
//   L1. Live prices are Yahoo's month-end closes, adjusted for splits but NOT for dividends; the
//       history's sums were built on dividend-adjusted closes of 2,334 survivors. Live months add
//       every stock in the site's list that has the closes, as the register's "same code" requires.
//   L2. The first live month is the first month after statsUsedAt (2026-12). Its starting lists are
//       the history's lastLists at equal weights (the history file keeps no weights); "bought"
//       carries over, so "how long held" continues from history.
//   L3. Both pretend accounts and the every-stock account start with $100,000 at the first live
//       month-end, paying 0.10% of the whole amount for the first fill, then 0.10% of every amount
//       traded. The account without stops follows the BUY list's own weights exactly (stepList's).
//   L4. Stops belong to the account with stops. Entry = the month-end close at which that account
//       bought the stock (at the first live month-end, every holding is bought). The stop is set at
//       entry from the typical move then (stopLevel) and kept while the stock is held; it is moved
//       only for splits (stop x fresh close / stored close of the same month-end). A daily close at
//       or below it (stopHitAt), on a session after the last month-end and up to this one, sells the
//       stock at that close; the money sits in cash until the month-end. At the month-end, if a stop
//       was hit or the list changed, that account goes back to equal amounts across the whole list
//       (a stopped stock still on the list is bought again with a new entry and a new stop);
//       otherwise its weights drift. The stop sale and the month-end trades each pay 0.10%.
//   L5. A stock with fewer than 41 daily closes has no stop; a holding whose daily closes could not
//       be read is not checked that month (counted, shown).
//   L6. Size: each pick's share of the list (equal amounts whenever the list changes, as registered),
//       in dollars of the account without stops. Risk size: riskSizes over the list, reported only.
//   L7. The forward record that is judged is the BUY list's own monthly return after cost (no stops)
//       against the average stock, as in the history test; the account with stops is reported beside
//       it. AVOID is judged as registered (average minus list, no cost), reported beside BUY.
//   L8. The average stock each month: the plain average return of every stock in the site's list
//       with closes at both month-ends, from the same read.
//   L9. Business notes: only from what the site already stores. Options: the newest stored OCC day
//       (estimates kind "options-day") on or before the month-end: call and put contracts traded.
//       Revenue: the filed quarterly figures the "Under $10" record stores (kv "cheap-growth-figs:<SYMBOL>"),
//       year-on-year growth of the latest quarter (computeFacts). Earnings surprise, short interest and
//       insider buying are not stored anywhere on the site, so those notes are absent. Notes never
//       enter the score.
//   L10. Hit rate on the forward record: per stock-month (each listed stock against the average stock
//       over the month), because forward rows are monthly; the history quotes it per holding.
//   L11. The register's kill rule: once the forward record is judged NO EDGE with BUY behind the
//       average stock, the step stops writing lists and the page takes them down.
import type { Sql } from "@/lib/db";
import { lastFullMonth } from "./buy-window.ts";
import { isSession, nextSession } from "./nyse-calendar.ts";
import { stepPaper, type PaperAccount, type PaperStep } from "./paper-account.ts";
import { curve, forwardTally, monthsBetween, nextMonth, type ForwardTally, type Holding } from "./model-portfolio.ts";
import {
  addStats,
  drift,
  monthReadings,
  monthRows,
  PICKS_RULE,
  READINGS,
  riskSizes,
  rowStats,
  scoreMonth,
  sectorName,
  solveRidge,
  standardise,
  stepList,
  stopHitAt,
  stopLevel,
  typicalMove,
  type Fit,
  type FitStats,
  type ListBuy,
  type ListSell,
  type PicksResults,
} from "./picks-engine.ts";
import { picksEngineResults } from "./picks-engine-results.ts";
import { universe as siteUniverse } from "./universe-data.ts";
import { computeFacts, type Figures } from "./cheap-growth.ts";

export const BUY_KIND = "picks-buy";
export const AVOID_KIND = "picks-avoid";
export const LIST_KIND = "picks-list";
const HOST = "query1.finance.yahoo.com";
const HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const STATE_KEY = "picks-state";
const STAGE_KEY = "picks-stage";
const SLICE_PREFIX = "picks-monthly:";
const PENDING_KEY = "picks-pending";
const RETURNS_PREFIX = "picks-returns:";
const PLAIN_KEY = "picks-paper-plain";
const STOPS_KEY = "picks-paper-stops";
const LIVE_STOPS_KEY = "picks-stops-live";
const REFUSAL_KEY = "picks-refusal";
const SKIPPED_KEY = "picks-skipped";
const TALLY_KEY = "picks-tally";
const JUDGEMENT_KEY = "picks-judgement";
const COOL_OFF_MS = 24 * 3600 * 1000;
const PAUSE_MS = 300;
const IN_FLIGHT = 2;
const CHUNK = 20;
const MONTHS = 60;
const ATTEMPTS = 3;
const MIN_STOCKS = 500;
const JUDGE_AT = 36;
const TOO_FEW_BELOW = 24;

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
export type UniverseRow = { s: string; n: string; sec: string };
export type HistoryStart = Pick<PicksResults, "stats" | "statsUsedAt" | "lastLists">;
/** Everything but `now` is for tests: a fake feed, a small list, no pauses, a smaller gate. */
export type PicksOptions = { budgetMs?: number; fetch?: Fetcher; pauseMs?: number; universe?: UniverseRow[]; minStocks?: number; history?: HistoryStart };

class Refused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`${HOST} refused (${status})`);
    this.status = status;
  }
}
class NoData extends Error {}

async function getJson(fetcher: Fetcher, url: string): Promise<unknown> {
  const res = await fetcher(url, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 403 || res.status === 429 || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(res.status);
  }
  if (res.status === 404) {
    await res.body?.cancel().catch(() => undefined);
    throw new NoData("not found");
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`Upstream ${res.status}`);
  }
  return res.json();
}

const sparkUrl = (symbols: string[]) => `https://${HOST}/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=5y&interval=1mo`;
const chartUrl = (symbol: string, range: string) => `https://${HOST}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at } : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/**
 * A refusal from the host pauses every read here for a day. The site's other readers of the same
 * host (the model portfolio and the exploder record) keep their own refusal keys; a fresh refusal
 * under any of them pauses these reads too, so one refusal is never answered by another reader
 * knocking on the same door (review fix R4).
 */
const SIBLING_REFUSAL_KEYS = ["model-portfolio-refusal", "exploder-forward-refusal"];
async function coolingOff(sql: Sql, now: Date): Promise<{ status: number; at: string } | null> {
  for (const key of [REFUSAL_KEY, ...SIBLING_REFUSAL_KEYS]) {
    const row = await readKv<{ status: number; at: string }>(sql, key);
    const at = row?.value?.at ? Date.parse(row.value.at) : NaN;
    if (Number.isFinite(at) && now.getTime() - at < COOL_OFF_MS) return row!.value;
  }
  return null;
}

const pause = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
const okNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

// ------------------------------------------------------------------ dates

export function prevMonth(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7);
}

/** The month labels of the `n` months ending at `m`, oldest first. */
export function monthsEnding(m: string, n: number): string[] {
  const out = [m];
  while (out.length < n) out.unshift(prevMonth(out[0]));
  return out;
}

/** Last calendar day of month m, "YYYY-MM-DD". */
export function monthEndDay(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
}

/**
 * The latest moment month m's lists may be written: 13:30 UTC on the next month's first NYSE session (never after the
 * open). sig5 amendment 2026-12-24-sig5-picks-first-session-deadline: before, the first WEEKDAY, so a New Year's Day
 * holiday left 13.5 hours for the whole month-end although no price of the new month exists before its first session.
 */
export function writeDeadline(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  const first = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10);
  const day = isSession(first) ? first : nextSession(first);
  return `${day}T13:30:00.000Z`;
}

// ------------------------------------------------------------------ parsing

/** Month-end closes from one spark answer, aligned to `calendar`. */
function parseSpark(json: unknown, calendar: string[]): Record<string, Array<number | null>> {
  const at = new Map(calendar.map((m, k) => [m, k]));
  const out: Record<string, Array<number | null>> = {};
  const data = json as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
  for (const row of data?.spark?.result ?? []) {
    if (!row.symbol) continue;
    const closes = new Array<number | null>(calendar.length).fill(null);
    let any = false;
    (row.response?.[0]?.timestamp ?? []).forEach((stamp, k) => {
      const c = row.response?.[0]?.indicators?.quote?.[0]?.close?.[k];
      const idx = at.get(new Date(stamp * 1000).toISOString().slice(0, 7));
      if (idx != null && okNum(c)) {
        closes[idx] = c;
        any = true;
      }
    });
    if (any) out[row.symbol] = closes;
  }
  return out;
}

type Daily = { days: string[]; closes: number[] };

function parseDaily(json: unknown): Daily {
  const r = (json as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> } })?.chart?.result?.[0];
  const days: string[] = [];
  const closes: number[] = [];
  (r?.timestamp ?? []).forEach((stamp, k) => {
    const c = r?.indicators?.quote?.[0]?.close?.[k];
    if (!okNum(c)) return;
    const day = new Date(stamp * 1000).toISOString().slice(0, 10);
    if (days.length && days[days.length - 1] === day) closes[closes.length - 1] = c;
    else {
      days.push(day);
      closes.push(c);
    }
  });
  return { days, closes };
}

/** What a daily read gives a month-end: the typical move, the fresh close at the last month-end, and the first stop hit since. */
type DailyInfo = { move: number | null; prevClose: number | null; hit: { day: string; close: number } | null; checked: boolean };

function dailyInfo(d: Daily, month: string, prev: { asOf: string; stopShare: number | null } | null): DailyInfo {
  const upto = d.days.map((day, k) => [day, d.closes[k]] as const).filter(([day]) => day.slice(0, 7) <= month);
  const move = typicalMove(upto.map(([, c]) => c));
  if (!prev) return { move, prevClose: null, hit: null, checked: false };
  const before = upto.filter(([day]) => day.slice(0, 7) <= prev.asOf);
  const after = upto.filter(([day]) => day.slice(0, 7) > prev.asOf);
  const prevClose = before.length ? before[before.length - 1][1] : null;
  if (prevClose == null || prev.stopShare == null) return { move, prevClose, hit: null, checked: prevClose != null && prev.stopShare == null };
  const k = stopHitAt(after.map(([, c]) => c), prevClose * prev.stopShare);
  return { move, prevClose, hit: k >= 0 ? { day: after[k][0], close: after[k][1] } : null, checked: true };
}

// ------------------------------------------------------------------ state

export type PickReading = { id: string; label: string; value: number; rank: number; push: number };
export type PickNote = { kind: "options" | "revenue"; asOf: string; text: string };
export type BuyPick = {
  symbol: string;
  name: string;
  sector: string;
  close: number | null;
  score: number | null;
  place: number | null;
  bought: string;
  monthsHeld: number;
  weight: number;
  /** The month-end close at which the account with stops bought it, in today's split terms. */
  entry: number | null;
  entryMonth: string;
  /** Typical 20-session move at entry, as a share. */
  move: number | null;
  stop: number | null;
  sizeDollars: number | null;
  riskShare: number;
  riskDollars: number | null;
  readings: PickReading[];
  notes: PickNote[];
};
export type AvoidPick = { symbol: string; name: string; sector: string; close: number | null; score: number | null; place: number | null; bought: string; monthsHeld: number; weight: number; readings: PickReading[] };
export type NamedSell = ListSell & { name: string };
export type NamedBuy = ListBuy & { name: string };
export type StopHit = { symbol: string; name: string; day: string; close: number; ret: number };

export type PicksState = {
  asOf: string;
  at: string;
  first: boolean;
  ranked: number;
  fifth: number;
  fit: { rows: number; through: string | null; intercept: number; weights: number[] };
  stats: FitStats;
  yard: number | null;
  buy: BuyPick[];
  avoid: AvoidPick[];
  buySells: NamedSell[];
  buyBuys: NamedBuy[];
  avoidSells: NamedSell[];
  avoidBuys: NamedBuy[];
  stopsHit: StopHit[];
  /** BUY holdings whose daily closes could not be read at this month-end, so their stops were not checked. */
  unchecked: string[];
  noStop: string[];
};

export type Stage = {
  month: string;
  deadline: string;
  /** "writing": every read is done and its results are fixed in kv; only the writes remain (review fix R1). */
  phase: "monthly" | "daily" | "writing" | "done" | "skipped";
  cursor: number;
  retry: Array<[chunk: number, attempts: number]>;
  read: number;
  failedChunks: number;
  slices: number;
  daily: string[];
  dcursor: number;
  dretry: Array<[index: number, attempts: number]>;
  dinfo: Record<string, DailyInfo | null>;
  note?: string;
};

type Listed = { close: number | null; score: number; place: number; ranks: number[]; raw: number[]; sector: string; name: string };
type Pending = {
  month: string;
  prevAsOf: string | null;
  live: boolean;
  gap: number;
  stats: FitStats;
  fit: Fit;
  ranked: number;
  fifth: number;
  yard: number | null;
  yardN: number;
  returns: Record<string, number>;
  buyGross: number;
  buyMoved: Holding[];
  buy: { holdings: Holding[]; sells: ListSell[]; buys: ListBuy[]; changed: boolean; turnover: number; cost: number };
  avoid: { holdings: Holding[]; sells: ListSell[]; buys: ListBuy[]; changed: boolean; turnover: number; cost: number };
  listed: Record<string, Listed>;
  names: Record<string, string>;
};

type MonthReturns = { from: string; to: string; months: number; yard: number | null; yardN: number; returns: Record<string, number>; stops: Record<string, { day: string; close: number; ret: number }> };

function siteList(options: PicksOptions): UniverseRow[] {
  const seen = new Set<string>();
  const out: UniverseRow[] = [];
  for (const m of options.universe ?? siteUniverse.markets) {
    if (seen.has(m.s)) continue;
    seen.add(m.s);
    out.push({ s: m.s, n: m.n, sec: m.sec });
  }
  return out.sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : 0));
}

async function skipMonth(sql: Sql, stage: Stage, reason: string): Promise<string> {
  const list = (await readKv<Array<{ month: string; reason: string }>>(sql, SKIPPED_KEY))?.value ?? [];
  if (!list.some((s) => s.month === stage.month)) await writeKv(sql, SKIPPED_KEY, [...list, { month: stage.month, reason }]);
  await writeKv(sql, STAGE_KEY, { ...stage, phase: "skipped", note: reason, dinfo: {} } satisfies Stage);
  await clearScratch(sql);
  return `picks skipped ${stage.month}: ${reason}`;
}

async function clearScratch(sql: Sql): Promise<void> {
  await sql`delete from kv where key like ${`${SLICE_PREFIX}%`}`;
  await sql`delete from kv where key = ${PENDING_KEY}`;
}

// ------------------------------------------------------------------ the month-end step

/**
 * Once per month-end, spread over collector runs: the newly finished month added to the fit, every
 * stock scored, the BUY and AVOID lists written before the next month's first session opens, and
 * the pretend accounts moved. Between month-ends, once each weekday evening, the stops of the BUY
 * list are checked on daily closes for the page.
 */
export async function stepPicks(sql: Sql, now: Date = new Date(), options: PicksOptions = {}): Promise<string> {
  const budgetMs = options.budgetMs ?? 20_000;
  const fetcher: Fetcher = options.fetch ?? ((url, init) => fetch(url, init));
  const pauseMs = options.pauseMs ?? PAUSE_MS;
  const hist: HistoryStart = options.history ?? picksEngineResults;
  const month = lastFullMonth(now);
  const state = (await readKv<PicksState>(sql, STATE_KEY))?.value ?? null;
  const judged = (await readKv<Judgement>(sql, JUDGEMENT_KEY))?.value ?? null;
  if (judged && takenDown(judged)) return "picks stopped: the forward record was judged no edge with the list behind the average stock, so the lists came down";
  const lastAct = state?.asOf ?? hist.statsUsedAt ?? hist.lastLists.asOf;
  let stage = (await readKv<Stage>(sql, STAGE_KEY))?.value ?? null;
  // A run stopped part-way through the writes: finish it (or skip it) before anything else.
  if (stage && stage.phase === "writing") return finishWriting(sql, now, stage, state);

  if (!lastAct || month <= lastAct) {
    // A stage left over after its rows were written (a run that stopped before marking it done).
    if (stage && stage.month <= month && (stage.phase === "monthly" || stage.phase === "daily")) {
      await writeKv(sql, STAGE_KEY, { ...stage, phase: "done", dinfo: {} } satisfies Stage);
      await clearScratch(sql);
    }
    if (!state) return `picks: history already holds ${lastAct ?? "nothing"}; the first live month-end is ${lastAct ? nextMonth(lastAct) : "unknown"}`;
    return checkStopsLive(sql, now, state, { budgetMs, fetcher, pauseMs });
  }

  // A stage for an older month that never finished: its month has passed, so it is skipped.
  if (stage && stage.month !== month && (stage.phase === "monthly" || stage.phase === "daily")) {
    await skipMonth(sql, stage, "it was not complete before the next month's first session opened");
    stage = null;
  }
  if (stage && stage.month === month && (stage.phase === "done" || stage.phase === "skipped")) return `picks ${stage.phase} for ${month}`;
  const deadline = writeDeadline(month);
  if (now.getTime() >= Date.parse(deadline)) {
    const s: Stage = stage ?? freshStage(month, deadline);
    return skipMonth(sql, s, stage ? "it was not complete before the next month's first session opened" : "no collector run reached this month-end before the next month's first session opened");
  }
  if (await coolingOff(sql, now)) return `picks paused for a day after ${HOST} refused`;
  if (!stage || stage.month !== month) {
    await clearScratch(sql);
    stage = freshStage(month, deadline);
    await writeKv(sql, STAGE_KEY, stage);
  }

  const started = Date.now();
  const list = siteList(options);
  const calendar = monthsEnding(month, MONTHS);
  try {
    if (stage.phase === "monthly") {
      const chunks: string[][] = [];
      for (let k = 0; k < list.length; k += CHUNK) chunks.push(list.slice(k, k + CHUNK).map((m) => m.s));
      const slice: Record<string, Array<number | null>> = {};
      let refused: Refused | null = null;
      let first = true;
      while ((first || Date.now() - started < budgetMs) && (stage.cursor < chunks.length || stage.retry.length)) {
        first = false;
        const batch: Array<[number, number]> = [];
        while (batch.length < IN_FLIGHT && stage.cursor < chunks.length) batch.push([stage.cursor++, 0]);
        if (!batch.length) batch.push(...stage.retry.splice(0, IN_FLIGHT));
        const res = await Promise.allSettled(batch.map(([c]) => getJson(fetcher, sparkUrl(chunks[c]))));
        res.forEach((r, j) => {
          const [c, attempts] = batch[j];
          if (r.status === "fulfilled") {
            const got = parseSpark(r.value, calendar);
            for (const [s, closes] of Object.entries(got)) slice[s] = closes;
            stage!.read += Object.keys(got).length;
          } else if (r.reason instanceof Refused) {
            refused = r.reason;
            stage!.retry.push([c, attempts]);
          } else if (r.reason instanceof NoData || attempts + 1 >= ATTEMPTS) stage!.failedChunks += 1;
          else stage!.retry.push([c, attempts + 1]);
        });
        if (refused) break;
        await pause(pauseMs);
      }
      if (Object.keys(slice).length) {
        await writeKv(sql, `${SLICE_PREFIX}${month}:${stage.slices}`, slice);
        stage.slices += 1;
      }
      if (refused) {
        await writeKv(sql, REFUSAL_KEY, { host: HOST, status: (refused as Refused).status, at: now.toISOString() });
        await writeKv(sql, STAGE_KEY, { ...stage, note: `the price feed refused a request (${(refused as Refused).status}); reads paused for a day` });
        return `picks ${month}: ${(refused as Refused).message}; reads paused for a day`;
      }
      if (stage.cursor < chunks.length || stage.retry.length) {
        await writeKv(sql, STAGE_KEY, stage);
        return `picks ${month}: month-end prices for ${stage.read} stocks read, ${chunks.length - stage.cursor + stage.retry.length} requests to go`;
      }
      const built = await assemble(sql, month, calendar, list, state, hist, options.minStocks ?? MIN_STOCKS);
      if (typeof built === "string") return skipMonth(sql, stage, built);
      await writeKv(sql, PENDING_KEY, built);
      await sql`delete from kv where key like ${`${SLICE_PREFIX}%`}`;
      const daily = [...new Set([...(state?.buy ?? []).map((b) => b.symbol), ...built.buy.holdings.map((h) => h.symbol)])].sort();
      stage = { ...stage, phase: "daily", daily, dcursor: 0, dretry: [], dinfo: {} };
      await writeKv(sql, STAGE_KEY, stage);
    }

    const pending = (await readKv<Pending>(sql, PENDING_KEY))?.value ?? null;
    if (!pending || pending.month !== month) {
      await writeKv(sql, STAGE_KEY, { ...freshStage(month, deadline) });
      return `picks ${month}: the computed lists were missing; the month-end prices will be read again`;
    }
    const prevStop = new Map((state?.buy ?? []).map((b) => [b.symbol, b]));
    let refused: Refused | null = null;
    let first = true;
    while ((first || Date.now() - started < budgetMs) && (stage.dcursor < stage.daily.length || stage.dretry.length)) {
      first = false;
      const batch: Array<[number, number]> = [];
      while (batch.length < IN_FLIGHT && stage.dcursor < stage.daily.length) batch.push([stage.dcursor++, 0]);
      if (!batch.length) batch.push(...stage.dretry.splice(0, IN_FLIGHT));
      const res = await Promise.allSettled(batch.map(([k]) => getJson(fetcher, chartUrl(stage!.daily[k], "1y"))));
      res.forEach((r, j) => {
        const [k, attempts] = batch[j];
        const symbol = stage!.daily[k];
        if (r.status === "fulfilled") {
          const p = prevStop.get(symbol);
          stage!.dinfo[symbol] = dailyInfo(parseDaily(r.value), month, state && p ? { asOf: state.asOf, stopShare: p.stop != null && okNum(p.close) ? p.stop / p.close : null } : null);
        } else if (r.reason instanceof Refused) {
          refused = r.reason;
          stage!.dretry.push([k, attempts]);
        } else if (r.reason instanceof NoData || attempts + 1 >= ATTEMPTS) stage!.dinfo[symbol] = null;
        else stage!.dretry.push([k, attempts + 1]);
      });
      if (refused) break;
      await pause(pauseMs);
    }
    if (refused) {
      await writeKv(sql, REFUSAL_KEY, { host: HOST, status: (refused as Refused).status, at: now.toISOString() });
      await writeKv(sql, STAGE_KEY, { ...stage, note: `the price feed refused a request (${(refused as Refused).status}); reads paused for a day` });
      return `picks ${month}: ${(refused as Refused).message}; reads paused for a day`;
    }
    if (stage.dcursor < stage.daily.length || stage.dretry.length) {
      await writeKv(sql, STAGE_KEY, stage);
      return `picks ${month}: daily prices for ${stage.dcursor - stage.dretry.length} of ${stage.daily.length} listed stocks read`;
    }
    if (now.getTime() + (Date.now() - started) >= Date.parse(deadline)) return skipMonth(sql, stage, "it was not complete before the next month's first session opened");
    // Every input to the writes is now fixed in kv (pending + this stage's daily figures), so a run
    // stopped part-way through the writes can be finished by the next run (finishWriting).
    stage = { ...stage, phase: "writing" };
    await writeKv(sql, STAGE_KEY, stage);
    const note = await writeMonth(sql, now, pending, stage, state);
    await writeKv(sql, STAGE_KEY, { ...stage, phase: "done", dinfo: {} } satisfies Stage);
    await clearScratch(sql);
    return note;
  } catch (error) {
    if (error instanceof Refused) {
      await writeKv(sql, REFUSAL_KEY, { host: HOST, status: error.status, at: now.toISOString() });
      return `picks ${month}: ${error.message}; reads paused for a day`;
    }
    // The stage is not saved: its cursor may have moved past reads that live only in this run.
    throw error;
  }
}

/**
 * Review fix R1. A run that stopped inside writeMonth (the host ends runs after tens of seconds)
 * left the stage at "writing". All of a month's rows go in with ONE statement, so they either all
 * exist or none do:
 *   - the state already holds the month: only the stage is marked done;
 *   - the rows exist: they were written before the deadline from inputs fixed before it, so the
 *     remaining kv writes (returns for the grader, the two accounts, the state) are finished now,
 *     whatever the time, and no row is added or changed;
 *   - no row exists: written now if the deadline has not passed, else the month is skipped.
 * Without this, a month whose rows were written but whose state was not would be skipped at the
 * deadline, leaving rows that are never graded and a state one month behind them.
 */
async function finishWriting(sql: Sql, now: Date, stage: Stage, state: PicksState | null): Promise<string> {
  const done = async () => {
    await writeKv(sql, STAGE_KEY, { ...stage, phase: "done", dinfo: {} } satisfies Stage);
    await clearScratch(sql);
  };
  if (state && state.asOf >= stage.month) {
    await done();
    return `picks done for ${stage.month}`;
  }
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${LIST_KIND} and slot = ${stage.month}`;
  const pending = (await readKv<Pending>(sql, PENDING_KEY))?.value ?? null;
  if (!pending || pending.month !== stage.month) {
    if (n === 0 && now.getTime() < Date.parse(stage.deadline)) {
      await writeKv(sql, STAGE_KEY, freshStage(stage.month, stage.deadline));
      return `picks ${stage.month}: the computed lists were missing; the month-end prices will be read again`;
    }
    return skipMonth(sql, stage, n ? "its rows were written but the figures needed to finish the month were lost" : "it was not complete before the next month's first session opened");
  }
  if (n === 0 && now.getTime() >= Date.parse(stage.deadline)) return skipMonth(sql, stage, "it was not complete before the next month's first session opened");
  const note = await writeMonth(sql, now, pending, stage, state);
  await done();
  return `${note} (finished after a run stopped part-way)`;
}

function freshStage(month: string, deadline: string): Stage {
  return { month, deadline, phase: "monthly", cursor: 0, retry: [], read: 0, failedChunks: 0, slices: 0, daily: [], dcursor: 0, dretry: [], dinfo: {} };
}

/** From the stored slices: the fit moved on, every stock scored, both lists stepped. A string is a reason to skip. */
async function assemble(sql: Sql, month: string, calendar: string[], list: UniverseRow[], state: PicksState | null, hist: HistoryStart, minStocks: number): Promise<Pending | string> {
  const rows = await sql<{ value: unknown }>`select value from kv where key like ${`${SLICE_PREFIX}${month}:%`}`;
  const series = new Map<string, Array<number | null>>();
  for (const r of rows) for (const [s, closes] of Object.entries(asJson<Record<string, Array<number | null>>>(r.value))) if (!series.has(s)) series.set(s, closes);
  const i = calendar.length - 1;
  const info = new Map(list.map((m) => [m.s, m]));
  const stocks = [...series.keys()]
    .filter((s) => info.has(s))
    .sort()
    .map((s) => ({ symbol: s, sector: sectorName(info.get(s)!.sec), closes: series.get(s)! }));
  const priced = stocks.filter((s) => okNum(s.closes[i])).length;
  if (priced < minStocks) return `only ${priced} stocks had a ${month} month-end price (at least ${minStocks} needed)`;
  // The tested buy and sell rules' forward record uses the same month-end closes. It can never stop the picks.
  try {
    await (await import("./rule-forward.server.ts")).stepRuleForward(sql, month, calendar, stocks);
  } catch {
    /* the rules' forward record waits for next month */
  }
  const closes = stocks.map((s) => s.closes);
  const sectors = stocks.map((s) => s.sector);

  // The fit: every feature month not yet in the sums, up to the month before this one.
  let stats = state?.stats ?? hist.stats;
  let f = stats.through ? nextMonth(stats.through) : null;
  if (!f) return "the fit's sums have no starting month";
  while (f < month) {
    const j = calendar.indexOf(f);
    if (j < PICKS_RULE.lookback) return `the month ${f} is too far back to add to the fit from five years of prices`;
    const r = monthRows(closes, sectors, j);
    if (!r) return `the month ${f} could not be added to the fit (too few stocks with prices)`;
    stats = addStats(stats, rowStats(r.z, r.y, r.n, PICKS_RULE.readings, f));
    f = nextMonth(f);
  }
  const fit = solveRidge(stats);
  if (!fit) return "the fit has no rows";
  const scored = scoreMonth(stocks, i, fit);
  if (scored.length < minStocks) return `only ${scored.length} stocks could be scored (at least ${minStocks} needed)`;

  const prevAsOf = state?.asOf ?? hist.lastLists.asOf;
  const prevIndex = prevAsOf ? calendar.indexOf(prevAsOf) : -1;
  const returnOf = (symbol: string): number | null => {
    const c = series.get(symbol);
    if (!c || prevIndex < 0) return null;
    const a = c[prevIndex];
    const b = c[i];
    return okNum(a) && okNum(b) ? b / a - 1 : null;
  };
  const toHoldings = (xs: Array<{ symbol: string; sector: string; bought: string; weight?: number }>): Holding[] => xs.map((x) => ({ symbol: x.symbol, sector: x.sector, bought: x.bought, weight: x.weight ?? 1 / xs.length }));
  const prevBuy = toHoldings(state ? state.buy : hist.lastLists.buy);
  const prevAvoid = toHoldings(state ? state.avoid : hist.lastLists.avoid);
  const buyDrift = drift(prevBuy, returnOf);
  const avoidDrift = drift(prevAvoid, returnOf);
  const buyStep = stepList(buyDrift.holdings, scored, month, "buy");
  const avoidStep = stepList(avoidDrift.holdings, scored, month, "avoid");

  let sum = 0;
  let yardN = 0;
  for (const s of series.keys()) {
    const r = returnOf(s);
    if (r != null) {
      sum += r;
      yardN += 1;
    }
  }
  const returns: Record<string, number> = {};
  for (const h of [...prevBuy, ...prevAvoid]) {
    const r = returnOf(h.symbol);
    if (r != null) returns[h.symbol] = r;
  }

  // The listed stocks' readings: ranks from the scoring, raw values from the same month's readings.
  const mr = monthReadings(closes, sectors, i);
  const rawOf = new Map<string, number[]>();
  mr.index.forEach((s, r) => rawOf.set(stocks[s].symbol, Array.from(mr.raw.subarray(r * PICKS_RULE.readings, (r + 1) * PICKS_RULE.readings))));
  const placeOf = new Map(scored.map((s, k) => [s.symbol, k]));
  const listed: Record<string, Listed> = {};
  const names: Record<string, string> = {};
  const add = (symbol: string, side: "buy" | "avoid") => {
    names[symbol] = info.get(symbol)?.n ?? symbol;
    const k = placeOf.get(symbol);
    if (k == null) return;
    const s = scored[k];
    listed[symbol] = { close: s.price, score: s.score, place: side === "buy" ? k + 1 : scored.length - k, ranks: s.ranks, raw: rawOf.get(symbol) ?? [], sector: s.sector, name: names[symbol] };
  };
  buyStep.holdings.forEach((h) => add(h.symbol, "buy"));
  avoidStep.holdings.forEach((h) => add(h.symbol, "avoid"));
  for (const x of [...buyStep.sells, ...avoidStep.sells, ...prevBuy, ...prevAvoid]) names[x.symbol] ??= info.get(x.symbol)?.n ?? x.symbol;
  const keep = (s: typeof buyStep) => ({ holdings: s.holdings, sells: s.sells, buys: s.buys, changed: s.changed, turnover: s.turnover, cost: s.cost });
  return {
    month,
    prevAsOf,
    live: !!state,
    gap: prevAsOf ? monthsBetween(prevAsOf, month) : 0,
    stats,
    fit,
    ranked: scored.length,
    fifth: buyStep.fifth,
    yard: yardN ? sum / yardN : null,
    yardN,
    returns,
    buyGross: buyDrift.gross,
    buyMoved: buyDrift.holdings,
    buy: keep(buyStep),
    avoid: keep(avoidStep),
    listed,
    names,
  };
}

function readingsOf(l: Listed | undefined, fit: Fit): PickReading[] {
  if (!l) return [];
  return READINGS.map((rd, j) => ({ id: rd.id, label: rd.label, value: l.raw[j], rank: l.ranks[j], push: fit.weights[j] * standardise(l.ranks[j]) }));
}

/** Business notes from data the site already stores (choice L9). Never fetched here, never scored. */
async function notesFor(sql: Sql, symbols: string[], month: string): Promise<Map<string, PickNote[]>> {
  const out = new Map<string, PickNote[]>(symbols.map((s) => [s, []]));
  const end = monthEndDay(month);
  try {
    const [day] = await sql<{ slot: string; v: unknown }>`select slot, detail->'v' as v from estimates where kind = ${"options-day"} and slot <= ${end} order by slot desc limit 1`;
    const v = day ? asJson<Record<string, [number, number]>>(day.v) ?? {} : {};
    for (const s of symbols) {
      const pair = v[s];
      if (!pair || !(pair[0] + pair[1] > 0)) continue;
      const [calls, puts] = pair;
      out.get(s)!.push({ kind: "options", asOf: day.slot, text: `On ${day.slot}, ${calls.toLocaleString("en-US")} call contracts and ${puts.toLocaleString("en-US")} put contracts traded on it, so ${Math.round((100 * calls) / (calls + puts))}% of the contracts were calls.` });
    }
  } catch {
    /* no options table on this database: the note is left out */
  }
  try {
    for (const s of symbols) {
      const row = await readKv<{ readAt?: string; status?: string; figures?: Figures | null }>(sql, `cheap-growth-figs:${s}`);
      if (!row) continue;
      const stored = row.value;
      if (stored?.status !== "ok" || !stored.figures || stored.figures.problem) continue;
      const facts = computeFacts(stored.figures, end);
      if (!facts || facts.yoy == null || !Number.isFinite(facts.yoy)) continue;
      const pct = Math.round(Math.abs(facts.yoy) * 100);
      out.get(s)?.push({ kind: "revenue", asOf: facts.latestEnd, text: `Revenue in the quarter ending ${facts.latestEnd} was ${facts.yoy >= 0 ? "up" : "down"} ${pct}% on the same quarter a year before, from filed figures the site read on ${String(stored.readAt ?? "").slice(0, 10) || "an earlier date"}.` });
    }
  } catch {
    /* no stored figures: the note is left out */
  }
  return out;
}

async function writeMonth(sql: Sql, now: Date, p: Pending, stage: Stage, state: PicksState | null): Promise<string> {
  const M = p.month;
  const dinfo = stage.dinfo;
  const prevPick = new Map((state?.buy ?? []).map((b) => [b.symbol, b]));

  // Stops hit since the last month-end, on daily closes (live months only).
  const stopsHit: StopHit[] = [];
  const unchecked: string[] = [];
  for (const b of state?.buy ?? []) {
    const d = dinfo[b.symbol];
    if (b.stop == null) continue;
    if (!d || !d.checked || d.prevClose == null) {
      unchecked.push(b.symbol);
      continue;
    }
    if (d.hit) stopsHit.push({ symbol: b.symbol, name: b.name, day: d.hit.day, close: d.hit.close, ret: d.hit.close / d.prevClose - 1 });
  }
  const stopped = new Map(stopsHit.map((h) => [h.symbol, h]));

  // The account without stops (the BUY list's own weights) and the same money in every stock.
  const plainBefore = (await readKv<PaperAccount>(sql, PLAIN_KEY))?.value ?? null;
  const live = p.live && !!plainBefore;
  const closeOf = (s: string) => p.listed[s]?.close ?? null;
  const reasonFirst = "Bought at the first live month-end: the pretend money starts here.";
  const plainStep: PaperStep = {
    month: M,
    gross: live ? p.buyGross : 0,
    yardReturn: live ? p.yard : null,
    cost: live ? p.buy.cost : PICKS_RULE.cost,
    moved: live ? p.buyMoved.map((h) => ({ symbol: h.symbol, weight: h.weight })) : [],
    holdings: p.buy.holdings.map((h) => ({ symbol: h.symbol, weight: h.weight, close: closeOf(h.symbol) })),
    sells: live ? p.buy.sells.map((t) => ({ symbol: t.symbol, reason: t.reason })) : [],
    buys: live ? p.buy.buys.map((t) => ({ symbol: t.symbol, reason: t.reason })) : p.buy.holdings.map((h) => ({ symbol: h.symbol, reason: reasonFirst })),
  };
  const plainAfter = stepPaper(plainBefore, plainStep);

  // The account with stops (choice L4).
  const stopsBefore = (await readKv<PaperAccount>(sql, STOPS_KEY))?.value ?? null;
  const n = p.buy.holdings.length;
  let stopsStep: PaperStep;
  if (!stopsBefore || !live) {
    stopsStep = { ...plainStep, holdings: p.buy.holdings.map((h) => ({ symbol: h.symbol, weight: 1 / n, close: closeOf(h.symbol) })) };
  } else {
    const total = stopsBefore.positions.reduce((a, x) => a + x.dollars, 0) || 1;
    const value = new Map<string, number>();
    for (const x of stopsBefore.positions) {
      const hit = stopped.get(x.symbol);
      const r = hit ? hit.ret : (p.returns[x.symbol] ?? 0);
      value.set(x.symbol, (x.dollars / total) * (1 + r));
    }
    const grown = [...value.values()].reduce((a, b) => a + b, 0) || 1;
    const inStock = new Map<string, number>();
    let cash = 0;
    for (const [s, v] of value) {
      if (stopped.has(s)) cash += v / grown;
      else inStock.set(s, v / grown);
    }
    const reset = p.buy.changed || stopped.size > 0;
    const next = p.buy.holdings.map((h) => ({ symbol: h.symbol, weight: reset ? 1 / n : (inStock.get(h.symbol) ?? 0), close: closeOf(h.symbol) }));
    const nextOf = new Map(next.map((h) => [h.symbol, h.weight]));
    let turnover = cash;
    for (const s of new Set([...inStock.keys(), ...nextOf.keys()])) turnover += Math.abs((nextOf.get(s) ?? 0) - (inStock.get(s) ?? 0));
    const listSet = new Set(p.buy.holdings.map((h) => h.symbol));
    const sells = [
      ...stopsHit.map((h) => ({ symbol: h.symbol, reason: `Stopped out: it closed at $${h.close.toFixed(2)} on ${h.day}, at or below its stop. The money sat in cash until the month-end.` })),
      ...p.buy.sells.filter((t) => !stopped.has(t.symbol)).map((t) => ({ symbol: t.symbol, reason: t.reason })),
    ];
    const buys = [
      ...p.buy.buys.map((t) => ({ symbol: t.symbol, reason: t.reason })),
      ...stopsHit.filter((h) => listSet.has(h.symbol)).map((h) => ({ symbol: h.symbol, reason: "Bought back at the month-end: it is still on the list after its stop, so it gets a new entry and a new stop." })),
    ];
    stopsStep = { month: M, gross: grown - 1, yardReturn: p.yard, cost: PICKS_RULE.cost * turnover, moved: [...value].map(([symbol, v]) => ({ symbol, weight: v / grown })), holdings: next, sells, buys };
  }
  const stopsAfter = stepPaper(stopsBefore, stopsStep);

  // The BUY picks: entries, stops and sizes.
  const moves: Array<number | null> = [];
  const buy: BuyPick[] = p.buy.holdings.map((h) => {
    const l = p.listed[h.symbol];
    const d = dinfo[h.symbol] ?? null;
    const before = prevPick.get(h.symbol);
    const fresh = !live || !before || stopped.has(h.symbol) || h.bought === M;
    let entry: number | null;
    let entryMonth: string;
    let move: number | null;
    let stop: number | null;
    if (fresh) {
      entry = l?.close ?? null;
      entryMonth = M;
      move = d?.move ?? null;
      stop = entry != null ? stopLevel(entry, move) : null;
    } else {
      const scale = d?.prevClose != null && okNum(before!.close) ? d.prevClose / before!.close : 1;
      entry = before!.entry != null ? before!.entry * scale : null;
      entryMonth = before!.entryMonth;
      move = before!.move;
      stop = before!.stop != null ? before!.stop * scale : null;
    }
    moves.push(move);
    return {
      symbol: h.symbol,
      name: p.names[h.symbol] ?? h.symbol,
      sector: h.sector,
      close: l?.close ?? null,
      score: l?.score ?? null,
      place: l?.place ?? null,
      bought: h.bought,
      monthsHeld: monthsBetween(h.bought, M),
      weight: h.weight,
      entry,
      entryMonth,
      move,
      stop,
      sizeDollars: plainAfter.balance * h.weight,
      riskShare: 0,
      riskDollars: null,
      readings: readingsOf(l, p.fit),
      notes: [],
    };
  });
  const risk = riskSizes(1, moves);
  buy.forEach((b, k) => {
    b.riskShare = risk[k];
    b.riskDollars = plainAfter.balance * risk[k];
  });
  const notes = await notesFor(sql, buy.map((b) => b.symbol), M);
  for (const b of buy) b.notes = notes.get(b.symbol) ?? [];
  const avoid: AvoidPick[] = p.avoid.holdings.map((h) => {
    const l = p.listed[h.symbol];
    return { symbol: h.symbol, name: p.names[h.symbol] ?? h.symbol, sector: h.sector, close: l?.close ?? null, score: l?.score ?? null, place: l?.place ?? null, bought: h.bought, monthsHeld: monthsBetween(h.bought, M), weight: h.weight, readings: readingsOf(l, p.fit) };
  });

  // 1. The rows, before the next month's prices exist. A repeat does nothing.
  const due = `${nextMonth(nextMonth(M))}-01T00:00:00Z`;
  const fitDetail = { rows: p.fit.rows, through: p.fit.through, intercept: p.fit.intercept, weights: p.fit.weights };
  const buyRows = buy.map((b) => ({ subject: b.symbol, quoted: b.close, detail: { registerId: PICKS_RULE.registerId, month: M, side: "buy", ...b, ranked: p.ranked, notesAbsent: ["earnings surprise", "short interest", "insider buying"] } }));
  const avoidRows = avoid.map((a) => ({ subject: a.symbol, quoted: a.close, detail: { registerId: PICKS_RULE.registerId, month: M, side: "avoid", ...a, ranked: p.ranked } }));
  const listRows = (["buy", "avoid"] as const).map((side) => {
    const s = p[side];
    return { kind: LIST_KIND, subject: side, quoted: null, detail: { registerId: PICKS_RULE.registerId, month: M, side, weights: s.holdings.map((h) => [h.symbol, h.weight]), cost: s.cost, turnover: s.turnover, changed: s.changed, ranked: p.ranked, fifth: p.fifth, fit: fitDetail, live: p.live } };
  });
  // One statement, so a month's rows either all exist or none do (review fix R1).
  const allRows = [...buyRows.map((r) => ({ kind: BUY_KIND, ...r })), ...avoidRows.map((r) => ({ kind: AVOID_KIND, ...r })), ...listRows];
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) select x.kind, x.subject, ${M}, ${due}::timestamptz, x.quoted, x.detail from jsonb_to_recordset(${JSON.stringify(allRows)}::jsonb) as x(kind text, subject text, quoted float8, detail jsonb) on conflict (kind, subject, slot) do nothing`;

  // 2. The month just ended, for grading last month's rows.
  if (p.live && p.prevAsOf) {
    const value: MonthReturns = { from: p.prevAsOf, to: M, months: p.gap, yard: p.yard, yardN: p.yardN, returns: p.returns, stops: Object.fromEntries(stopsHit.map((h) => [h.symbol, { day: h.day, close: h.close, ret: h.ret }])) };
    await writeKv(sql, `${RETURNS_PREFIX}${p.prevAsOf}`, value);
  }

  // 3. The pretend accounts (stepPaper does nothing on a month it already took).
  if (plainAfter !== plainBefore) await writeKv(sql, PLAIN_KEY, plainAfter);
  if (stopsAfter !== stopsBefore) await writeKv(sql, STOPS_KEY, stopsAfter);

  // 4. The lists.
  const named = <T extends { symbol: string }>(xs: T[]) => xs.map((x) => ({ ...x, name: p.names[x.symbol] ?? x.symbol }));
  const next: PicksState = {
    asOf: M,
    at: now.toISOString(),
    first: !p.live,
    ranked: p.ranked,
    fifth: p.fifth,
    fit: fitDetail,
    stats: p.stats,
    yard: p.yard,
    buy,
    avoid,
    buySells: named(p.buy.sells),
    buyBuys: named(p.buy.buys),
    avoidSells: named(p.avoid.sells),
    avoidBuys: named(p.avoid.buys),
    stopsHit,
    unchecked,
    noStop: buy.filter((b) => b.stop == null).map((b) => b.symbol),
  };
  await writeKv(sql, STATE_KEY, next);
  await writeKv(sql, LIVE_STOPS_KEY, { asOf: M, checked: null, hits: {} } satisfies LiveStops);
  return `picks ${M}: ${buy.length} highest-ranked and ${avoid.length} lowest-ranked written from ${p.ranked} scored; ${stopsHit.length} stop${stopsHit.length === 1 ? "" : "s"} hit last month`;
}

// ------------------------------------------------------------------ stops during the month

type LiveStops = { asOf: string; checked: string | null; hits: Record<string, { day: string; close: number; stop: number }> };

/** Once each weekday evening (after 21:30 UTC): the BUY list's stops on daily closes since the month-end, for the page. */
async function checkStopsLive(sql: Sql, now: Date, state: PicksState, o: { budgetMs: number; fetcher: Fetcher; pauseMs: number }): Promise<string> {
  const day = now.toISOString().slice(0, 10);
  const weekday = now.getUTCDay() >= 1 && now.getUTCDay() <= 5;
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (!weekday || minutes < 21 * 60 + 30) return `picks done for ${state.asOf}`;
  if (await coolingOff(sql, now)) return `picks stop check paused for a day after ${HOST} refused`;
  const cur = (await readKv<LiveStops>(sql, LIVE_STOPS_KEY))?.value ?? null;
  const live: LiveStops = cur && cur.asOf === state.asOf ? cur : { asOf: state.asOf, checked: null, hits: {} };
  if (live.checked === day) return `picks done for ${state.asOf}; stops checked today`;
  const todo = state.buy.filter((b) => b.stop != null && okNum(b.close) && !live.hits[b.symbol]);
  const started = Date.now();
  for (let k = 0; k < todo.length; k += IN_FLIGHT) {
    if (k > 0 && Date.now() - started >= o.budgetMs) {
      // Keep the hits found so far, so the next run starts with the stocks not yet hit (review fix R3).
      await writeKv(sql, LIVE_STOPS_KEY, live);
      return `picks stops: ${k} of ${todo.length} checked; the rest next run`;
    }
    const batch = todo.slice(k, k + IN_FLIGHT);
    const res = await Promise.allSettled(batch.map((b) => getJson(o.fetcher, chartUrl(b.symbol, "3mo"))));
    for (let j = 0; j < res.length; j++) {
      const r = res[j];
      const b = batch[j];
      if (r.status === "rejected") {
        if (r.reason instanceof Refused) {
          await writeKv(sql, REFUSAL_KEY, { host: HOST, status: r.reason.status, at: now.toISOString() });
          await writeKv(sql, LIVE_STOPS_KEY, live);
          return `picks stops: ${r.reason.message}; reads paused for a day`;
        }
        continue;
      }
      const d = dailyInfo(parseDaily(r.value), day.slice(0, 7), { asOf: state.asOf, stopShare: (b.stop as number) / (b.close as number) });
      if (d.hit && d.prevClose != null) live.hits[b.symbol] = { day: d.hit.day, close: d.hit.close, stop: ((b.stop as number) * d.prevClose) / (b.close as number) };
    }
    await pause(o.pauseMs);
  }
  live.checked = day;
  await writeKv(sql, LIVE_STOPS_KEY, live);
  return `picks stops checked for ${todo.length} stocks: ${Object.keys(live.hits).length} hit since the ${state.asOf} month-end`;
}

// ------------------------------------------------------------------ grading and the tally

type ListOutcome = { port: number; yard: number; gap: number; gross: number; cost: number; from: string; to: string; missing: number };
export type Judgement = { at: string; months: number; through: string; buy: ForwardTally; avoid: ForwardTally };

const takenDown = (j: Judgement) => j.buy.status === "NO EDGE" && j.buy.gap != null && j.buy.gap.mean < 0;

/** Grades every month whose following month-end has been stepped, then recomputes the tally. */
export async function gradePicks(sql: Sql, now: Date = new Date()): Promise<string> {
  const open = await sql<{ id: number; kind: string; subject: string; slot: string; detail: unknown }>`select id, kind, subject, slot, detail from estimates where kind in (${BUY_KIND}, ${AVOID_KIND}, ${LIST_KIND}) and graded_at is null order by slot`;
  let graded = 0;
  let closed = 0;
  const cache = new Map<string, MonthReturns | null>();
  for (const row of open) {
    if (!cache.has(row.slot)) cache.set(row.slot, (await readKv<MonthReturns>(sql, `${RETURNS_PREFIX}${row.slot}`))?.value ?? null);
    const m = cache.get(row.slot);
    if (!m) continue;
    if (m.months !== 1 || m.yard == null) {
      await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify({ noPrice: true, from: m.from, to: m.to, months: m.months })}::jsonb where id = ${row.id} and graded_at is null`;
      closed += 1;
      continue;
    }
    if (row.kind === LIST_KIND) {
      const d = asJson<{ weights: Array<[string, number]>; cost: number }>(row.detail);
      const holdings: Holding[] = d.weights.map(([symbol, weight]) => ({ symbol, sector: "", bought: row.slot, weight }));
      const gross = drift(holdings, (s) => m.returns[s] ?? null).gross;
      const buy = row.subject === "buy";
      const port = buy ? gross - d.cost : gross;
      const outcome: ListOutcome = { port, yard: m.yard, gap: buy ? port - m.yard : m.yard - port, gross, cost: buy ? d.cost : 0, from: m.from, to: m.to, missing: holdings.filter((h) => m.returns[h.symbol] == null).length };
      await sql`update estimates set graded_at = now(), hit = ${buy ? port > m.yard : port < m.yard}, outcome = ${JSON.stringify(outcome)}::jsonb where id = ${row.id} and graded_at is null`;
    } else {
      const r = m.returns[row.subject];
      if (r == null) {
        await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify({ noPrice: true, from: m.from, to: m.to })}::jsonb where id = ${row.id} and graded_at is null`;
        closed += 1;
        continue;
      }
      const buy = row.kind === BUY_KIND;
      const stop = buy ? (m.stops[row.subject] ?? null) : null;
      const outcome = { ret: r, yard: m.yard, beat: r > m.yard, lost: r < 0, stop, retWithStop: stop ? stop.ret : r, from: m.from, to: m.to };
      await sql`update estimates set graded_at = now(), hit = ${buy ? r > m.yard : r < m.yard}, outcome = ${JSON.stringify(outcome)}::jsonb where id = ${row.id} and graded_at is null`;
    }
    graded += 1;
  }
  const tally = await recomputeTally(sql, now);
  return `picks graded ${graded}${closed ? `, ${closed} closed without prices` : ""}; ${tally.buy.graded} months graded, ${tally.buy.status}`;
}

/** A graded month; gross and cost (0.10% x turnover) are there for months graded with them, so a page can re-cost the list. */
export type GradedMonth = { month: string; port: number; yard: number; gross?: number; cost?: number };
export type PicksTally = { buy: ForwardTally; avoid: ForwardTally; judgement: Judgement | null; buyMonths: GradedMonth[]; avoidMonths: GradedMonth[] };

async function listMonths(sql: Sql, side: "buy" | "avoid"): Promise<{ graded: GradedMonth[]; pending: number }> {
  const rows = await sql<{ slot: string; outcome: unknown; graded_at: string | null }>`select slot, outcome, graded_at::text as graded_at from estimates where kind = ${LIST_KIND} and subject = ${side} order by slot`;
  const graded: GradedMonth[] = [];
  let pending = 0;
  for (const r of rows) {
    if (!r.graded_at) {
      pending += 1;
      continue;
    }
    const o = r.outcome == null ? null : asJson<Partial<ListOutcome> & { noPrice?: boolean }>(r.outcome);
    if (o && !o.noPrice && typeof o.port === "number" && typeof o.yard === "number") graded.push({ month: o.to ?? r.slot, port: o.port, yard: o.yard, ...(typeof o.gross === "number" && typeof o.cost === "number" ? { gross: o.gross, cost: o.cost } : {}) });
  }
  return { graded, pending };
}

/** AVOID is judged as registered: the average stock minus the list, so the list is passed as the yardstick. */
const avoidTally = (rows: Array<{ month: string; port: number; yard: number }>, pending: number) => forwardTally(rows.map((r) => ({ month: r.month, port: r.yard, yard: r.port })), pending);

/** Recomputes the tally the page shows; at 36 graded months the judgement is made once and kept. */
export async function recomputeTally(sql: Sql, now: Date = new Date()): Promise<PicksTally> {
  const b = await listMonths(sql, "buy");
  const a = await listMonths(sql, "avoid");
  let judgement = (await readKv<Judgement>(sql, JUDGEMENT_KEY))?.value ?? null;
  if (!judgement && b.graded.length >= JUDGE_AT) {
    const firstB = [...b.graded].sort((x, y) => (x.month < y.month ? -1 : 1)).slice(0, JUDGE_AT);
    const firstA = [...a.graded].sort((x, y) => (x.month < y.month ? -1 : 1)).slice(0, JUDGE_AT);
    judgement = { at: now.toISOString(), months: JUDGE_AT, through: firstB[firstB.length - 1].month, buy: forwardTally(firstB), avoid: avoidTally(firstA, 0) };
    await writeKv(sql, JUDGEMENT_KEY, judgement);
  }
  const tally: PicksTally = { buy: forwardTally(b.graded, b.pending), avoid: avoidTally(a.graded, a.pending), judgement, buyMonths: b.graded, avoidMonths: a.graded };
  await writeKv(sql, TALLY_KEY, tally);
  return tally;
}

// ------------------------------------------------------------------ the page

export type PicksRecord = {
  months: number;
  /** BUY list after cost, and the average stock, per year and worst fall, at equal weight (curve() of the graded months). */
  list: { yearly: number; worstFall: number } | null;
  average: { yearly: number; worstFall: number } | null;
  /** Per stock-month (choice L10). */
  stockMonths: number;
  beat: number | null;
  trailed: number | null;
  lost: number | null;
  stoppedOut: number;
  avoidStockMonths: number;
  avoidTrailed: number | null;
  avoidLost: number | null;
};

export type PicksBoard = {
  registerId: string;
  asOf: string | null;
  updatedAt: string | null;
  firstLive: string | null;
  state: PicksState | null;
  plain: PaperAccount | null;
  stops: PaperAccount | null;
  stopsLive: LiveStops | null;
  tally: PicksTally | null;
  record: PicksRecord;
  skipped: Array<{ month: string; reason: string }>;
  stage: { month: string; phase: Stage["phase"]; read: number; note: string | null; deadline: string } | null;
  refusal: { status: number; at: string } | null;
  takenDown: boolean;
  /** SPY daily closes as last stored by the Explosive weekly record (kv exploder-forward-market), for the live record's SPY column. */
  spy: { day: string; days: string[]; closes: number[] } | null;
};

/** SPY closes stored by another step (never a live price): failure-silent, null when absent or malformed. */
async function storedSpy(sql: Sql): Promise<PicksBoard["spy"]> {
  try {
    const m = (await readKv<{ day: string; spy: { days: string[]; closes: number[] } }>(sql, "exploder-forward-market"))?.value;
    if (!m?.spy || !Array.isArray(m.spy.days) || !Array.isArray(m.spy.closes) || m.spy.days.length !== m.spy.closes.length) return null;
    return { day: m.day, days: m.spy.days, closes: m.spy.closes };
  } catch {
    return null;
  }
}

export async function loadPicks(now: Date = new Date(), sqlArg?: Sql): Promise<PicksBoard> {
  const sql = sqlArg ?? (await (await import("@/lib/db")).getSql());
  const state = await readKv<PicksState>(sql, STATE_KEY);
  const tally = (await readKv<PicksTally>(sql, TALLY_KEY))?.value ?? null;
  const stage = (await readKv<Stage>(sql, STAGE_KEY))?.value ?? null;
  const graded = await sql<{ kind: string; outcome: unknown }>`select kind, outcome from estimates where kind in (${BUY_KIND}, ${AVOID_KIND}) and graded_at is not null and hit is not null`;
  let n = 0;
  let beat = 0;
  let lost = 0;
  let stoppedOut = 0;
  let an = 0;
  let trailed = 0;
  let alost = 0;
  for (const g of graded) {
    const o = asJson<{ ret: number; yard: number; stop: unknown }>(g.outcome);
    if (g.kind === BUY_KIND) {
      n += 1;
      if (o.ret > o.yard) beat += 1;
      if (o.ret < 0) lost += 1;
      if (o.stop) stoppedOut += 1;
    } else {
      an += 1;
      if (o.ret < o.yard) trailed += 1;
      if (o.ret < 0) alost += 1;
    }
  }
  const months = tally?.buyMonths ?? [];
  const lc = months.length ? curve(months.map((m) => m.port)) : null;
  const ac = months.length ? curve(months.map((m) => m.yard)) : null;
  const judgement = tally?.judgement ?? null;
  const s = state?.value ?? null;
  return {
    registerId: PICKS_RULE.registerId,
    asOf: s?.asOf ?? null,
    updatedAt: state?.at ?? null,
    firstLive: picksEngineResults.statsUsedAt ? nextMonth(picksEngineResults.statsUsedAt) : null,
    state: s,
    plain: (await readKv<PaperAccount>(sql, PLAIN_KEY))?.value ?? null,
    stops: (await readKv<PaperAccount>(sql, STOPS_KEY))?.value ?? null,
    stopsLive: (await readKv<LiveStops>(sql, LIVE_STOPS_KEY))?.value ?? null,
    tally,
    record: {
      months: months.length,
      list: lc ? { yearly: lc.yearly, worstFall: lc.worstFall } : null,
      average: ac ? { yearly: ac.yearly, worstFall: ac.worstFall } : null,
      stockMonths: n,
      beat: n ? beat / n : null,
      trailed: n ? (n - beat) / n : null,
      lost: n ? lost / n : null,
      stoppedOut,
      avoidStockMonths: an,
      avoidTrailed: an ? trailed / an : null,
      avoidLost: an ? alost / an : null,
    },
    skipped: (await readKv<Array<{ month: string; reason: string }>>(sql, SKIPPED_KEY))?.value ?? [],
    stage: stage ? { month: stage.month, phase: stage.phase, read: stage.read, note: stage.note ?? null, deadline: stage.deadline } : null,
    refusal: await coolingOff(sql, now),
    takenDown: judgement ? takenDown(judgement) : false,
    spy: await storedSpy(sql),
  };
}

export { TOO_FEW_BELOW, JUDGE_AT };
