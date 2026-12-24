// The live model stock portfolio (register 2026-12-02-model-stock-portfolio):
// the monthly step, the forward record and the loader. The rule itself is the
// one in src/lib/model-portfolio.ts, the same code the history test runs.
//
// Ranking: the "plays" row the collector stores keeps only the top tenth of the
// ranking (at most 400 names), and the rule needs the whole list to tell who is
// still in the top fifth. So this file ranks the whole list itself, from the
// same Yahoo monthly spark feed collectPlays reads (two years of month-end
// closes, twenty symbols a request, five requests at a time), once per
// month-end: only when the plays row shows a newer finished month than the one
// the portfolio last acted on, and only when that month is the one just ended
// (a stale plays row never leads to a late forward row). A failed read is
// retried at most every six hours. A forward row whose following month was
// missed is closed without a score rather than graded on a longer span.
//
// Storage (no new table):
//   kv "model-portfolio"          the holdings and last month's sells, buys and skips
//   kv "model-portfolio-month"    the held stocks' returns and the yardstick for the month just ended, for grading
//   kv "model-portfolio-paper"    the fake-money account: a pretend $100,000 following the holdings, in dollars
//   kv "model-portfolio-try"      the last attempt, so a failed read is not repeated every run
//   kv "model-portfolio-refusal"  a 403, 429 or web page from the feed: reads stop for a day, no other client is tried
//   estimates kind "model-portfolio", subject "holdings", slot = the ranking month: the holdings and
//     their weights, written before the next month's prices exist; graded on that month's return.
import { getSql, type Sql } from "@/lib/db";
import { lastFullMonth } from "@/lib/buy-window";
import { stepPaper, type PaperAccount } from "@/lib/paper-account";
import { drift, forwardTally, monthsBetween, nextReview, rankAll, stepPortfolio, type ForwardMonth, type ForwardTally, type Holding } from "@/lib/model-portfolio";
import { counted, onTime, type OnTime } from "@/lib/sig6/on-time";

const UA = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const HOST = "query1.finance.yahoo.com";
const STATE_KEY = "model-portfolio";
const MONTH_KEY = "model-portfolio-month";
const TRY_KEY = "model-portfolio-try";
const PAPER_KEY = "model-portfolio-paper";
const REFUSAL_KEY = "model-portfolio-refusal";
export const FORWARD_KIND = "model-portfolio";
const COOL_OFF_MS = 24 * 3600 * 1000;
const RETRY_MS = 6 * 3600 * 1000;

class Refused extends Error {
  // A plain field (not a parameter property), so node --experimental-strip-types can load this file in a test (sig6).
  readonly status: number;
  constructor(status: number) {
    super(`${HOST} refused (${status})`);
    this.status = status;
  }
}

async function getJson(url: string, ms = 20000): Promise<unknown> {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 403 || res.status === 429 || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(res.status);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`Upstream ${res.status}`);
  }
  return res.json();
}

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at } : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

async function coolingOff(sql: Sql, now: Date): Promise<boolean> {
  const row = await readKv<{ at?: string }>(sql, REFUSAL_KEY);
  const at = row?.value?.at ? Date.parse(row.value.at) : NaN;
  return Number.isFinite(at) && now.getTime() - at < COOL_OFF_MS;
}

/** Two years of month-end closes for every symbol, keyed "YYYY-MM": collectPlays' read, with refusals caught. */
async function monthlyCloses(symbols: string[]): Promise<{ raw: Map<string, Map<string, number>>; months: Set<string> }> {
  const raw = new Map<string, Map<string, number>>();
  const months = new Set<string>();
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 20) chunks.push(symbols.slice(i, i + 20));
  let refused: Refused | null = null;
  for (let i = 0; i < chunks.length && !refused; i += 5) {
    await Promise.all(chunks.slice(i, i + 5).map(async (chunk) => {
      try {
        const data = (await getJson(`https://${HOST}/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=2y&interval=1mo`)) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
        for (const row of data.spark?.result ?? []) {
          const byMonth = new Map<string, number>();
          (row.response?.[0]?.timestamp ?? []).forEach((stamp, k) => {
            const c = row.response?.[0]?.indicators?.quote?.[0]?.close?.[k];
            if (c != null && Number.isFinite(c) && c > 0) byMonth.set(new Date(stamp * 1000).toISOString().slice(0, 7), c);
          });
          if (row.symbol && byMonth.size >= 14) {
            raw.set(row.symbol, byMonth);
            for (const m of byMonth.keys()) months.add(m);
          }
        }
      } catch (error) {
        if (error instanceof Refused) refused = error;
        /* otherwise one batch can fail */
      }
    }));
  }
  if (refused) throw refused;
  return { raw, months };
}

export type LiveHolding = { symbol: string; name: string; sector: string; bought: string; rank: number | null; monthsHeld: number; weight: number; close: number | null };
export type LiveSell = { symbol: string; name: string; sector: string; bought: string; monthsHeld: number; rank: number | null; reason: string };
export type LiveBuy = { symbol: string; name: string; sector: string; rank: number; reason: string };

export type PortfolioState = {
  asOf: string;
  at: string;
  ranked: number;
  topFifth: number;
  topTenth: number;
  first: boolean;
  turnover: number;
  cost: number;
  holdings: LiveHolding[];
  sells: LiveSell[];
  buys: LiveBuy[];
  skipped: LiveBuy[];
};

type MonthReturns = { from: string; to: string; yard: number; yardN: number; returns: Record<string, number> };
type ForwardDetail = { asOf: string; from: string; weights: Array<[string, number]>; cost: number; turnover: number; ranked: number };

/**
 * Once per month-end, after the collector's "plays" step: when the plays row shows a
 * finished month the portfolio has not acted on, rank the whole list, apply the rule to
 * the stored holdings, write the forward row, and store the new holdings.
 */
export async function stepModelPortfolio(sql: Sql, now: Date = new Date()): Promise<string> {
  if (await coolingOff(sql, now)) return `model portfolio paused for a day after ${HOST} refused`;
  const [plays] = await sql<{ as_of: string | null }>`select value->>'asOf' as as_of from kv where key = 'plays'`;
  const month = plays?.as_of ?? null;
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return "model portfolio waits for a ranking";
  // Only the month that has just ended: a stale plays row (its re-rank failed) would otherwise
  // have the step write a forward row after the following month's prices already exist.
  if (month !== lastFullMonth(now)) return `model portfolio waits: the ranking is for ${month}, not the month just ended`;
  const state = (await readKv<PortfolioState>(sql, STATE_KEY))?.value ?? null;
  if (state && state.asOf >= month) return `model portfolio done for ${state.asOf}`;
  const tried = (await readKv<{ month: string; at: string }>(sql, TRY_KEY))?.value ?? null;
  if (tried && tried.month === month && now.getTime() - Date.parse(tried.at) < RETRY_MS) return "model portfolio retries later";
  await writeKv(sql, TRY_KEY, { month, at: now.toISOString() });

  const { universe } = await import("@/lib/universe-data");
  const info = new Map(universe.markets.map((m) => [m.s, m]));
  let loaded: Awaited<ReturnType<typeof monthlyCloses>>;
  try {
    loaded = await monthlyCloses(universe.markets.map((m) => m.s));
  } catch (error) {
    if (error instanceof Refused) {
      await writeKv(sql, REFUSAL_KEY, { host: HOST, status: error.status, at: now.toISOString() });
      return `model portfolio stopped: ${error.message}`;
    }
    throw error;
  }
  const calendar = [...loaded.months].sort().filter((m) => m <= month);
  if (calendar.at(-1) !== month || calendar.length < 13 || loaded.raw.size < 500) return `model portfolio skipped: ${loaded.raw.size} stocks loaded, newest month ${calendar.at(-1) ?? "none"}`;
  const series = new Map([...loaded.raw].map(([symbol, byMonth]) => [symbol, calendar.map((m) => byMonth.get(m) ?? null)]));
  const i = calendar.length - 1;
  const ranking = rankAll(series, i, (s) => info.get(s)?.sec);

  // The stored holdings, moved with prices from the month they were set to this one (one series per stock, so splits cancel).
  const prevIndex = state ? calendar.indexOf(state.asOf) : -1;
  const returnOf = (symbol: string): number | null => {
    const closes = series.get(symbol);
    if (!closes || prevIndex < 0) return null;
    const a = closes[prevIndex];
    const b = closes[i];
    return a != null && b != null && a > 0 ? b / a - 1 : null;
  };
  const prev: Holding[] = (state?.holdings ?? []).map((h) => ({ symbol: h.symbol, sector: h.sector, bought: h.bought, weight: h.weight }));
  const drifted = drift(prev, returnOf);
  const moved = drifted.holdings;
  const step = stepPortfolio(moved, ranking, month);
  const rankOf = new Map(ranking.map((r, k) => [r.symbol, k + 1]));
  const nameOf = (s: string) => info.get(s)?.n ?? s;

  // 1. The forward row: this month's holdings, written before next month's prices exist. A repeat does nothing.
  const detail: ForwardDetail = { asOf: month, from: now.toISOString().slice(0, 10), weights: step.holdings.map((h) => [h.symbol, h.weight]), cost: step.cost, turnover: step.turnover, ranked: ranking.length };
  const due = new Date(Date.parse(`${nextReview(month)}T00:00:00Z`) + 10 * 86400000).toISOString();
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${FORWARD_KIND}, ${"holdings"}, ${month}, ${due}::timestamptz, ${null}::float8, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing`;

  // 2. The month just ended, for grading last month's row: the held stocks' returns and the yardstick.
  if (state && prevIndex >= 0) {
    const all: number[] = [];
    for (const symbol of series.keys()) {
      const r = returnOf(symbol);
      if (r != null) all.push(r);
    }
    const returns: Record<string, number> = {};
    for (const h of prev) {
      const r = returnOf(h.symbol);
      if (r != null) returns[h.symbol] = r;
    }
    const value: MonthReturns = { from: state.asOf, to: month, yard: all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0, yardN: all.length, returns };
    await writeKv(sql, MONTH_KEY, value);
  }

  // 3. The fake-money account, written before the holdings so a failed write is retried with them.
  const everyStock: number[] = [];
  if (state && prevIndex >= 0) for (const symbol of series.keys()) { const r = returnOf(symbol); if (r != null) everyStock.push(r); }
  const paperBefore = (await readKv<PaperAccount>(sql, PAPER_KEY))?.value ?? null;
  const paperAfter = stepPaper(paperBefore, {
    month,
    gross: paperBefore && state ? drifted.gross : 0,
    yardReturn: everyStock.length ? everyStock.reduce((a, b) => a + b, 0) / everyStock.length : null,
    cost: step.cost,
    moved: moved.map((h) => ({ symbol: h.symbol, weight: h.weight })),
    holdings: step.holdings.map((h) => ({ symbol: h.symbol, weight: h.weight, close: series.get(h.symbol)?.[i] ?? null })),
    sells: step.sells.map((t) => ({ symbol: t.symbol, reason: t.reason })),
    buys: step.buys.map((t) => ({ symbol: t.symbol, reason: t.reason })),
  });
  if (paperAfter !== paperBefore) await writeKv(sql, PAPER_KEY, paperAfter);

  // 4. The holdings.
  const next: PortfolioState = {
    asOf: month,
    at: now.toISOString(),
    ranked: ranking.length,
    topFifth: step.topFifth,
    topTenth: step.topTenth,
    first: !state,
    turnover: step.turnover,
    cost: step.cost,
    holdings: step.holdings
      .map((h) => ({ symbol: h.symbol, name: nameOf(h.symbol), sector: h.sector, bought: h.bought, rank: rankOf.get(h.symbol) ?? null, monthsHeld: monthsBetween(h.bought, month), weight: h.weight, close: series.get(h.symbol)?.[i] ?? null }))
      .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9)),
    sells: step.sells.map((s) => ({ ...s, name: nameOf(s.symbol) })),
    buys: step.buys.map((b) => ({ ...b, name: nameOf(b.symbol) })),
    skipped: step.skipped.map((b) => ({ ...b, name: nameOf(b.symbol) })),
  };
  await writeKv(sql, STATE_KEY, next);
  return `model portfolio ${month}: ${step.sells.length} sold, ${step.buys.length} bought of ${ranking.length} ranked`;
}

/** Scores last month's forward row once the month after it has been stepped. */
export async function gradeModelPortfolio(sql: Sql): Promise<string> {
  const open = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${FORWARD_KIND} and graded_at is null order by slot`;
  if (!open.length) return "model portfolio nothing to grade";
  const month = (await readKv<MonthReturns>(sql, MONTH_KEY))?.value ?? null;
  if (!month) return "model portfolio graded 0";
  let graded = 0;
  let closed = 0;
  for (const row of open) {
    if (row.slot === month.from && monthsBetween(month.from, month.to) !== 1) {
      // The step missed a month-end, so the return on hand spans more than one month: closed without a score.
      await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify({ noPrice: true, from: month.from, to: month.to })}::jsonb where id = ${row.id} and graded_at is null`;
      closed += 1;
    } else if (row.slot === month.from) {
      const d = asJson<ForwardDetail>(row.detail);
      const holdings: Holding[] = d.weights.map(([symbol, weight]) => ({ symbol, sector: "", bought: d.asOf, weight }));
      const gross = drift(holdings, (s) => month.returns[s] ?? null).gross;
      const port = gross - d.cost;
      const outcome = { port, yard: month.yard, gross, cost: d.cost, from: month.from, to: month.to, months: monthsBetween(month.from, month.to), missing: holdings.filter((h) => month.returns[h.symbol] == null).length, yardN: month.yardN };
      await sql`update estimates set graded_at = now(), hit = ${port > month.yard}, outcome = ${JSON.stringify(outcome)}::jsonb where id = ${row.id} and graded_at is null`;
      graded += 1;
    } else if (row.slot < month.from) {
      // A month the step never followed (the feed was down past the next month-end): closed without a score.
      await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify({ noPrice: true })}::jsonb where id = ${row.id} and graded_at is null`;
      closed += 1;
    }
  }
  return `model portfolio graded ${graded}${closed ? `, ${closed} closed without prices` : ""}`;
}

/** What is stored with each scored month beyond the two returns. Display only; null when an older row does not hold it. */
export type ForwardExtra = { from: string | null; gross: number | null; cost: number | null; turnover: number | null; missing: number | null; yardN: number | null; ranked: number | null; /** sig6: false when the row was written after the next month's first session (shown, not counted). */ counted?: boolean };

export type ModelBoard = {
  asOf: string | null;
  updatedAt: string | null;
  nextReview: string | null;
  ranked: number;
  topFifth: number;
  topTenth: number;
  first: boolean;
  holdings: LiveHolding[];
  sells: LiveSell[];
  buys: LiveBuy[];
  skipped: LiveBuy[];
  forward: ForwardTally;
  forwardMonths: Array<ForwardMonth & { to: string } & ForwardExtra>;
  /** sig6: the forward rows written after the next month's first session (2026-12-24-sig6-monthly-on-time), graded or not. */
  late: OnTime[];
  /** At the newest month-end: the share of the portfolio that changed hands, and the cost charged for it (a share of the portfolio). Null before the first month-end. */
  turnover: number | null;
  cost: number | null;
  refusal: { status: number; at: string } | null;
  paper: PaperAccount | null;
};

export async function loadModelPortfolio(now: Date = new Date()): Promise<ModelBoard> {
  const sql = await getSql();
  const state = await readKv<PortfolioState>(sql, STATE_KEY);
  const rows = await sql<{ slot: string; detail: unknown; outcome: unknown; graded_at: string | null; made_at: string | Date | null }>`select slot, detail, outcome, graded_at::text as graded_at, made_at from estimates where kind = ${FORWARD_KIND} order by slot`;
  const scored: Array<ForwardMonth & { to: string } & ForwardExtra> = [];
  const numOr = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  let pending = 0;
  // sig6 (2026-12-24-sig6-monthly-on-time): a month counts only when its row was written before the next month's first
  // session; a late row is still graded and shown month by month, marked, and left out of the tally.
  const late: OnTime[] = [];
  for (const r of rows) {
    const when = onTime(String(r.slot), r.made_at);
    if (!counted(when)) late.push(when);
    if (!r.graded_at) {
      if (counted(when)) pending += 1;
      continue;
    }
    const o = r.outcome == null ? null : asJson<{ port?: number; yard?: number; to?: string; from?: string; gross?: number; cost?: number; missing?: number; yardN?: number; noPrice?: boolean }>(r.outcome);
    const d = r.detail == null ? null : asJson<Partial<ForwardDetail>>(r.detail);
    if (o && !o.noPrice && typeof o.port === "number" && typeof o.yard === "number")
      scored.push({ month: o.to ?? r.slot, port: o.port, yard: o.yard, to: o.to ?? r.slot, from: typeof o.from === "string" ? o.from : null, gross: numOr(o.gross), cost: numOr(o.cost), turnover: numOr(d?.turnover), missing: numOr(o.missing), yardN: numOr(o.yardN), ranked: numOr(d?.ranked), counted: counted(when) });
  }
  const refusal = (await readKv<{ status: number; at: string }>(sql, REFUSAL_KEY))?.value ?? null;
  const s = state?.value ?? null;
  return {
    asOf: s?.asOf ?? null,
    updatedAt: state?.at ?? null,
    nextReview: s ? nextReview(s.asOf) : null,
    ranked: s?.ranked ?? 0,
    topFifth: s?.topFifth ?? 0,
    topTenth: s?.topTenth ?? 0,
    first: s?.first ?? false,
    holdings: s?.holdings ?? [],
    sells: s?.sells ?? [],
    buys: s?.buys ?? [],
    skipped: s?.skipped ?? [],
    forward: forwardTally(scored.filter((m) => m.counted !== false), pending),
    forwardMonths: scored,
    late,
    turnover: numOr(s?.turnover),
    cost: numOr(s?.cost),
    paper: (await readKv<PaperAccount>(sql, PAPER_KEY))?.value ?? null,
    refusal: refusal && now.getTime() - Date.parse(refusal.at) < COOL_OFF_MS ? refusal : null,
  };
}
