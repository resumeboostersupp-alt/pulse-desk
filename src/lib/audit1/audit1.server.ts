// audit1: runs the read-only row checks (checks.ts) one family a call, plus two reads the checks cannot answer alone:
//   ?only=audit1&family=<family>                one family's checks (prices, listings, marketstack, dividends, fundamentals, bets, ledger, formulas)
//   (family=formulas also recomputes the tabs' headline figures from their stored rows: formulas.ts)
//   ?only=audit1&family=dividend-pairs[&keep=N] every Dividends-tab payment apart from Marketstack's, with its named cause
//   ?only=audit1&family=symbols&s=A,B,…         one stock's rows in every price store, for judging a flagged step by a second source
//   ?only=audit1&family=sig12&step=closes&s=A,B  sig12: a stock's stored history and Screen everything's five history fields by hand; step=spac (sig12/checks.server.ts)
//   ?only=audit1&family=screener[&n=50][&s=A,B]  the Screener's rows recomputed from the stored closes, its screens, empty cells, ratings and inputs (ratings2)
//   ?only=audit1&family=dividend-gaps           payments Yahoo lists twice, and payments of the year it lacks that Marketstack holds (pipeline9)
//   ?only=audit1&family=header[&s=A,B,…]         audit13: the ticker header's figures by its own function and by plain SQL from the stored closes
//   ?only=audit1&family=rates                    audit14: the bet cards' base-rate rung by its own function and by plain SQL from the record rows
//   ?only=audit1&family=value                    audit15: the bet cards' record at each price and the quotes' break-even, by the site's functions and by plain SQL
//   ?only=audit1&family=gap                      audit16: the cross-exchange gap and the one-winner fields after fees, both ways
//   ?only=audit1&family=dropped-days[&history=1] sessions Yahoo's answer left out, against the line between their neighbours, and what they do to a move (pipeline10)
//   ?only=audit1&family=e2e4&step=<step>         e2e4: opps-count&day=, ttm-corpus[&offset=&limit=], squeeze-sessions (e2e4/checks.server.ts)
//   ?only=audit1&family=e2e6&step=<step>         e2e6: write-counts&day=, ttm-past-year[&offset=&limit=] (e2e6/checks.server.ts)
//   ?only=audit1&family=e2e10&step=props-trace[&days=N]  e2e10: the Props ledger rows and kept board traced (e2e10/checks.server.ts)
// Store reads only (no outside request), nothing written; reached only through the secret-guarded /api/collect, and run
// by a person inside the database window. Each check is its own statement: one that fails (a timeout) is reported with
// its error and the rest still run.
import type { Sql } from "../db.ts";
import { checkSql, checksOf, FAMILIES, type CheckResult } from "./checks.ts";
import { bestBetFigures, dividendYields, returnsPerYear, valueFigures, type BestDetail, type SeriesFeeLite, type DivEvent, type FormulaResult, type MonthBar, type ValueRowLite, type ViewRow } from "./formulas.ts";

export type FamilyRun = { at: string; family: string; checks: CheckResult[]; stoppedEarly: boolean; totals: { checks: number; checked: number; bad: number } };

const asJson = <T,>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

export async function runFamily(sql: Sql, family: string, opts: { budgetMs?: number; keep?: number; now?: () => number } = {}): Promise<FamilyRun> {
  const now = opts.now ?? Date.now;
  const until = now() + (opts.budgetMs ?? 240_000);
  const checks: CheckResult[] = [];
  let stoppedEarly = false;
  for (const k of checksOf(family)) {
    if (now() > until) { stoppedEarly = true; break; }
    const t0 = now();
    const base = { id: k.id, dataset: k.dataset, kind: k.kind, text: k.text, review: !!k.review };
    try {
      const [row] = await sql.query<{ checked: number; bad: number; examples: unknown; causes: unknown }>(checkSql(k, opts.keep ?? 8));
      checks.push({ ...base, checked: Number(row?.checked ?? 0), bad: Number(row?.bad ?? 0), causes: asJson<Record<string, number>>(row?.causes, {}), examples: asJson<unknown[]>(row?.examples, []), ms: now() - t0 });
    } catch (error) {
      checks.push({ ...base, checked: null, bad: null, causes: {}, examples: [], ms: now() - t0, error: error instanceof Error ? error.message.slice(0, 240) : "failed" });
    }
  }
  const totals = { checks: checks.length, checked: checks.reduce((a, c) => a + (c.checked ?? 0), 0), bad: checks.reduce((a, c) => a + (c.bad ?? 0), 0) };
  return { at: new Date(now()).toISOString(), family, checks, stoppedEarly, totals };
}

/** Symbols as the stores spell them: letters, digits, dot, dash and caret, at most 20 of them. */
export function cleanSymbols(list: string | null | undefined): string[] {
  return [...new Set(String(list ?? "").split(",").map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9.^=-]{1,15}$/.test(s)))].slice(0, 20);
}

/** Each symbol's last 15 sessions in every price store and its stored splits: a flagged step judged against a second store. */
export async function symbolRows(sql: Sql, symbols: string[]): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const s of symbols) {
    const one = async (q: string) => sql.query(q, [s]).catch((e: unknown) => ({ error: e instanceof Error ? e.message.slice(0, 160) : "failed" }));
    out[s] = {
      closes: await one("select day::text as day, close, adj_factor, volume, source from closes_daily where symbol = $1 order by day desc limit 15"),
      scan: await one("select day::text as day, close, ret1 from screen_days where symbol = $1 order by day desc limit 15"),
      universe: await one("select venue, price, prev_close, price_day::text as day, price_source from universe_names where symbol = $1"),
      marketstack: await one("select e.day::text as day, e.close, e.volume, e.split_factor from marketstack_eod e join marketstack_queue q on q.ms_symbol = e.symbol where q.symbol = $1 order by e.day desc limit 15"),
      msSplits: await one("select s.day::text as day, s.factor, s.ratio from marketstack_splits s join marketstack_queue q on q.ms_symbol = s.symbol where q.symbol = $1 order by s.day desc limit 10"),
      adjustments: await one("select effective::text as day, factor, kind, source from price_adjustments where symbol = $1 order by effective desc limit 10"),
      dividends: await one("select currency, events, splits from dividend_profiles where symbol = $1"),
      msDividends: await one("select d.ex_day::text as ex_day, d.amount, d.pay_day::text as pay_day, d.declared_day::text as declared_day, d.frequency from marketstack_dividends d join marketstack_queue q on q.ms_symbol = d.symbol where q.symbol = $1 order by d.ex_day desc limit 12"),
    };
  }
  return out;
}

/** The formulas family's TS recomputes (formulas.ts) over the stored page copies and the rows they are made of. */
export async function formulaReads(sql: Sql): Promise<FormulaResult[]> {
  const kv = async <T,>(key: string): Promise<T | null> => {
    const [r] = await sql.query<{ value: unknown }>("select value from kv where key = $1", [key]);
    return r ? asJson<T | null>(r.value, null) : null;
  };
  const out: FormulaResult[] = [];
  const quotes = await kv<{ day: string; rows: Record<string, [number, number | null, number | null]> }>("day-quotes");
  const view = await kv<{ rows?: ViewRow[] }>("dividends-view");
  const rows = view?.rows ?? [];
  out.push(...dividendYields(rows, quotes));
  // Returns per year: the payers' month bars and payments from the same store the summary was worked on.
  const per: Array<{ id: string; ok: boolean; ex: unknown } | null> = [];
  const bySym = new Map(rows.map((r) => [r.s, r]));
  const syms = [...bySym.keys()];
  for (let i = 0; i < syms.length; i += 400) {
    const part = await sql.query<{ symbol: string; months: unknown; events: unknown }>("select symbol, months, events from dividend_profiles where ok and symbol = any($1::text[])", [syms.slice(i, i + 400)]);
    for (const p of part) per.push(...returnsPerYear(bySym.get(p.symbol)!, asJson<MonthBar[]>(p.months, []), asJson<DivEvent[]>(p.events, [])));
  }
  for (const id of ["pr5", "pr10", "tr1"]) {
    const these = per.filter((x) => x == null || x.id === id).filter((x) => x != null);
    out.push({ id: `div-returns-${id}`, text: `Dividends: ${id === "tr1" ? "the one-year total return" : `the ${id.slice(2)}-year price return a year`} recomputed from the stored month bars${id === "tr1" ? " and payments" : ""}`, checked: these.length, bad: these.filter((x) => !x!.ok).length, examples: these.filter((x) => !x!.ok).slice(0, 12).map((x) => x!.ex) });
  }
  const value = await sql.query<ValueRowLite>("select symbol, day::text as day, close, div_yield, pe, fwd_pe, market_value, (row->'ratios'->'pe'->>'value')::float8 as row_pe from value_rows");
  out.push(...valueFigures(value, new Map(rows.map((r) => [r.s, r])), quotes));
  const best = await sql.query<{ subject: string; slot: string; detail: unknown }>("select subject, slot, detail from estimates where kind = 'best-bet' and made_at > now() - interval '14 days'");
  // polish1: each Kalshi leg is judged at its series' stored fee (the rate its row was costed at), named in the example.
  const seriesFees = (await kv<Record<string, SeriesFeeLite>>("kalshi-series-fees")) ?? {};
  out.push(...bestBetFigures(best.map((b) => ({ subject: b.subject, slot: b.slot, detail: asJson<BestDetail>(b.detail, {}) })), seriesFees));
  return out;
}

export async function runAudit1(sql: Sql, params: URLSearchParams): Promise<unknown> {
  const family = params.get("family") ?? "";
  if (family === "symbols") return { at: new Date().toISOString(), rows: await symbolRows(sql, cleanSymbols(params.get("s"))) };
  if (family === "sig12") return (await import("../sig12/checks.server.ts")).runSig12(sql, params);
  if (family === "dropped-days") return { at: new Date().toISOString(), ...(await (await import("../pipeline10/report.server.ts")).readDroppedDays(sql, { history: params.get("history") === "1" })) };
  if (family === "dividend-gaps") return { at: new Date().toISOString(), ...(await (await import("../pipeline9/dividend-gaps.server.ts")).readDividendGaps(sql)) };
  if (family === "dividend-pairs") {
    const notes: string[] = [];
    const keep = Math.max(1, Math.min(1000, Number(params.get("keep") ?? 400) || 400));
    const { dividendKind } = await import("../reconcile/reconcile.server.ts");
    return { at: new Date().toISOString(), kind: await dividendKind(sql, notes, keep), notes };
  }
  if (family === "formulas") {
    const run = await runFamily(sql, family, { keep: Number(params.get("keep") ?? 8) || 8 });
    return { ...run, recomputed: await formulaReads(sql) };
  }
  // audit13: the ticker header's figures recomputed two ways from the stored closes (audit13/header-recompute.ts).
  if (family === "rates") return (await import("../audit14/rates-recompute.server.ts")).readRatesCheck(sql);
  if (family === "value") return (await import("../audit15/value-recompute.server.ts")).readValueCheck(sql);
  // audit16: the cross-exchange gap and the one-winner fields after fees, by the site's functions and by plain SQL.
  if (family === "e2e4") return (await import("../e2e4/checks.server.ts")).runE2e4(sql, params);
  if (family === "e2e6") return (await import("../e2e6/checks.server.ts")).runE2e6(sql, params);
  // e2e9: the Futures tab's kept rolls on the two commodity direction records, the dividend payments the sources disagree
  // on inside a shown return, and the Kraken coins' 24-hour change worked again (e2e9/checks.server.ts).
  if (family === "e2e9") return (await import("../e2e9/checks.server.ts")).runE2e9(sql, params);
  // e2e10: the Props ledger rows and the kept Props board traced end to end (e2e10/checks.server.ts).
  if (family === "e2e10") return (await import("../e2e10/checks.server.ts")).runE2e10(sql, params);
  // audit29: kept SEC copies that hold only part of a company's revenue, counts by sector (audit29/revenue-part.server.ts).
  if (family === "audit29") return (await import("../audit29/revenue-part.server.ts")).runAudit29(sql, params);
  // sig19: revenue set aside, the total-revenue rule's corpus, and stored records resting on it (sig19/revenue.server.ts).
  if (family === "sig19") return (await import("../sig19/revenue.server.ts")).runSig19(sql, params);
  // sig20: the other worked-out company figures set aside or mended, by figure and reason (sig20/figures.server.ts).
  if (family === "sig20") return (await import("../sig20/figures.server.ts")).wrongCounts(sql);
  if (family === "gap") return (await import("../audit16/gap-recompute.server.ts")).readGapCheck(sql);
  if (family === "header") return (await import("../audit13/header-recompute.server.ts")).readHeaderChecks(sql, cleanSymbols(params.get("s") ?? "CCL,AAPL,NVDA,BRK-B,XOM"));
  if (family === "screener") {
    const { screenerAudit } = await import("../ratings2/screener-audit.server.ts");
    return screenerAudit(sql, { n: Number(params.get("n") ?? 50) || 50, symbols: cleanSymbols(params.get("s")) });
  }
  if (!(FAMILIES as readonly string[]).includes(family)) return { ok: false, error: `family must be one of ${[...FAMILIES, "dividend-pairs", "dividend-gaps", "symbols", "screener", "dropped-days", "header", "rates", "value", "gap", "e2e4", "e2e6", "e2e9", "e2e10", "audit29", "sig19", "sig20"].join(", ")}` };
  return runFamily(sql, family, { keep: Number(params.get("keep") ?? 8) || 8 });
}
