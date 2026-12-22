// pipeline7: the nightly end-to-end check (rules: pages.ts). For PER_TAB sampled rows of each stock tab, the figure the
// tab's own loader gives is compared with the same figure worked out again from the stored rows. Runs inside the
// nightly reconciliation (reconcile.server.ts): its kinds sit beside the store-against-store kinds on Data status, and
// the workflow opens one issue per kind newly apart. Store reads only; no outside request; nothing written.
//
//   Screener           everyStockPage    close, day move and 20-session move
//   Undervalued        loadValuePage     close, and P/E worked out as market value over the kept SEC net income
//   Dividends          loadDividendsView close, twelve months' payments summed from the stored events, trailing yield
//   Screen everything  its kept snapshot close, day move and 20-session move
//   Today's signals    readSignalsToday  close
//   Short interest     its reports       days to cover (short shares over average volume, floored at 1 as FINRA does)
//   Live now           its kept breadth  how many scanned stocks rose and fell
//   Best bets          its stored rows   cost, from each leg's price and fee
//   and pipeline8's tab families (weather, politics, sports, macro and economy, crypto, currencies, futures and
//   commodities) and each graded call's move (pipeline8/figures.server.ts).
//
// A tab that cannot be read adds a note, never a failure. The comparison close is closes_daily's official close
// (adjusted on both sides alike, so only ratios and same-day closes are compared), or, for a listing the nightly scan
// does not cover, the wide daily read's (universe_names) close and previous close.
import type { Sql } from "../db.ts";
import { lastClosedSession, previousSession } from "../nyse-calendar.ts";
import { reconcileKind, type KindResult, type ReconcileKind, type Subject } from "../reconcile/reconcile.ts";
import { FIGURE_CHECKS } from "../pipeline8/figures.server.ts";
import { costOfLegs, dayMove, pair, PER_TAB, recountMoves, sampleRows, sessionMove, trailingPayments, type CloseMap } from "./pages.ts";

const asJson = <T,>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};
const num = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

type Wide = { price: number | null; prev: number | null; day: string | null };
/** Raw and basis-adjusted stored closes for these symbols over the last ~60 calendar days, and the wide read's newest close. */
async function closesFor(sql: Sql, symbols: readonly string[], day: string): Promise<{ raw: Map<string, CloseMap>; adj: Map<string, CloseMap>; wide: Map<string, Wide> }> {
  const want = [...new Set(symbols)];
  const [rows, wide] = await Promise.all([
    sql.query<{ symbol: string; day: string; close: number; f: number }>("select symbol, day::text as day, close, adj_factor as f from closes_daily where symbol = any($1::text[]) and day > $2::date - 60 and day <= $2::date", [want, day]),
    sql.query<{ symbol: string; price: number | null; prev_close: number | null; day: string | null }>("select symbol, price, prev_close, price_day::text as day from universe_names where symbol = any($1::text[]) and price is not null", [want]),
  ]);
  const raw = new Map<string, Map<string, number>>();
  const adj = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const d = String(r.day).slice(0, 10);
    if (!raw.has(r.symbol)) {
      raw.set(r.symbol, new Map());
      adj.set(r.symbol, new Map());
    }
    raw.get(r.symbol)!.set(d, Number(r.close));
    adj.get(r.symbol)!.set(d, Number(r.close) * Number(r.f));
  }
  return { raw, adj, wide: new Map(wide.map((r) => [r.symbol, { price: num(r.price), prev: num(r.prev_close), day: r.day ? String(r.day).slice(0, 10) : null }])) };
}

type Check = { tab: string; run: (sql: Sql, ctx: Ctx) => Promise<Subjects> };
type Subjects = Partial<Record<ReconcileKind, Array<Subject | null>>>;
/** `blank`: per tab, moves shown empty that the stored closes can give, of the moves looked at. */
type Ctx = { day: string; seed: string; n: number; blank: Record<string, { n: number; of: number; examples: string[] }> };

/** One stock row's close, day move and 20-session move against the stored closes. */
type StockFig = { symbol: string; day: string; close: number | null; ret1?: number | null; ret20?: number | null };
async function stockFigures(sql: Sql, tab: string, rows: readonly StockFig[], ctx: Ctx): Promise<Subjects> {
  const c = await closesFor(sql, rows.map((r) => r.symbol), ctx.day);
  const closes: Array<Subject | null> = [];
  const moves: Array<Subject | null> = [];
  // A move the tab carries but shows empty (null, not absent) while both stored closes are there.
  const look = (what: string, shown: number | null | undefined, stored: number | null) => {
    if (shown === undefined || stored == null) return;
    const b = (ctx.blank[tab] ??= { n: 0, of: 0, examples: [] });
    b.of++;
    if (shown === null) {
      b.n++;
      if (b.examples.length < 3) b.examples.push(what);
    }
  };
  for (const r of rows) {
    const raw = c.raw.get(r.symbol);
    const adj = c.adj.get(r.symbol);
    const w = c.wide.get(r.symbol);
    const long = raw?.get(r.day) ?? null;
    const wide = w && w.day === r.day ? w : null;
    closes.push(pair(r.symbol, r.day, tab, r.close, long ?? wide?.price, long != null ? "daily closes" : "wide daily read"));
    const day = adj?.has(r.day) ? dayMove(adj, r.day) : wide?.price != null && wide.prev != null && wide.prev > 0 ? wide.price / wide.prev - 1 : null;
    look(`${r.symbol} day move`, r.ret1, day);
    moves.push(pair(`${r.symbol} day move`, r.day, tab, r.ret1, day, adj?.has(r.day) ? "daily closes" : "wide daily read"));
    if (adj?.has(r.day)) look(`${r.symbol} 20-session move`, r.ret20, sessionMove(adj, r.day, 20));
    if (r.ret20 != null && adj?.has(r.day)) moves.push(pair(`${r.symbol} 20-session move`, r.day, tab, r.ret20, sessionMove(adj, r.day, 20), "daily closes"));
  }
  return { "page-close": closes, "page-move": moves };
}

const CHECKS: Check[] = [
  {
    tab: "Screener",
    run: async (sql, ctx) => {
      const { everyStockPage } = await import("../screener-every.server.ts");
      const first = await everyStockPage(sql, { pageSize: 100 });
      const page = 1 + (Math.floor(Date.parse(`${ctx.seed}T00:00:00Z`) / 86_400_000) % Math.max(1, Math.min(first.pages, 40)));
      const p = page === 1 ? first : await everyStockPage(sql, { pageSize: 100, page });
      const rows = sampleRows(p.rows.filter((r) => r.day), ctx.n, ctx.seed);
      return stockFigures(sql, "Screener", rows.map((r) => ({ symbol: r.symbol, day: r.day!, close: r.close, ret1: r.ret1, ret20: r.ret20 })), ctx);
    },
  },
  {
    tab: "Undervalued",
    run: async (sql, ctx) => {
      const [{ loadValuePage }, { DEFAULT_QUERY }] = await Promise.all([import("../value/view.server.ts"), import("../value/view.ts")]);
      const first = await loadValuePage(sql, { ...DEFAULT_QUERY, limit: 100 });
      const offset = first.total > 100 ? (Math.floor(Date.parse(`${ctx.seed}T00:00:00Z`) / 86_400_000) % Math.ceil(first.total / 100)) * 100 : 0;
      const p = offset ? await loadValuePage(sql, { ...DEFAULT_QUERY, limit: 100, offset }) : first;
      const rows = sampleRows(p.rows, ctx.n, ctx.seed);
      const out = await stockFigures(sql, "Undervalued", rows.map((r) => ({ symbol: r.s, day: r.day, close: r.close })), ctx);
      // P/E again as market value over the kept SEC copy's twelve-month net income (kv sec-fundamentals:<symbol>).
      const sec = await sql.query<{ key: string; ni: number | null }>("select key, (value->'data'->'ttm'->>'netIncome')::float8 as ni from kv where key = any($1::text[])", [rows.map((r) => `sec-fundamentals:${r.s}`)]);
      const ni = new Map(sec.map((r) => [r.key.slice("sec-fundamentals:".length), num(r.ni)]));
      out["page-ratio"] = rows.map((r) => {
        const n = ni.get(r.s);
        return pair(`${r.s} P/E`, r.day, "Undervalued", r.ratios.pe.value, n != null && n > 0 ? r.marketValue / n : null, "market value over SEC net income");
      });
      return out;
    },
  },
  {
    tab: "Dividends",
    run: async (sql, ctx) => {
      const { loadDividendsView } = await import("../dividends.server.ts");
      const view = await loadDividendsView(sql);
      const rows = sampleRows((view?.rows ?? []).filter((r) => !r.basisBreak && r.ttm > 0), ctx.n, ctx.seed);
      const out = await stockFigures(sql, "Dividends", rows.map((r) => ({ symbol: r.s, day: r.pDay, close: r.p })), ctx);
      const ev = await sql.query<{ symbol: string; events: unknown }>("select symbol, events from dividend_profiles where symbol = any($1::text[])", [rows.map((r) => r.s)]);
      const events = new Map(ev.map((r) => [r.symbol, asJson<Array<{ day: string; amount: number }>>(r.events, [])]));
      const ratios: Array<Subject | null> = [];
      for (const r of rows) {
        const e = events.get(r.s);
        const sum = e?.length ? trailingPayments(e, r.asOf) : null;
        ratios.push(pair(`${r.s} 12 months of payments`, r.asOf, "Dividends", r.ttm, sum && sum > 0 ? sum : null, "stored payments"));
        ratios.push(pair(`${r.s} trailing yield`, r.pDay, "Dividends", r.yT, r.ttm > 0 && r.p > 0 ? r.ttm / r.p : null, "payments over the close"));
      }
      out["page-ratio"] = ratios;
      return out;
    },
  },
  {
    tab: "Screen everything",
    run: async (sql, ctx) => {
      // The kept page copy (kv "screen-all"), never a rebuild from here.
      const [row] = await sql.query<{ value: unknown }>("select value from kv where key = 'screen-all'");
      const snap = asJson<{ day?: string | null; rows?: Array<{ s: string; k: string; f: { lastClose?: number; ret1?: number; ret20?: number } }> }>(row?.value, {});
      if (!snap.day) return {};
      const rows = sampleRows((snap.rows ?? []).filter((r) => r.k === "stock" && r.f?.lastClose), ctx.n, ctx.seed);
      return stockFigures(sql, "Screen everything", rows.map((r) => ({ symbol: r.s, day: snap.day!, close: r.f.lastClose ?? null, ret1: r.f.ret1 ?? null, ret20: r.f.ret20 ?? null })), ctx);
    },
  },
  {
    tab: "Today's signals",
    run: async (sql, ctx) => {
      const { readSignalsToday } = await import("../signals/today.server.ts");
      const view = await readSignalsToday(sql);
      const rows = sampleRows(view?.top ?? [], ctx.n, ctx.seed);
      const r = await stockFigures(sql, "Today's signals", rows.map((x) => ({ symbol: x.s, day: x.day, close: x.close })), ctx);
      return { "page-close": r["page-close"] };
    },
  },
  {
    tab: "Short interest",
    run: async (sql, ctx) => {
      const [top] = await sql.query<{ day: string | null }>("select max(settle_date)::text as day from short_interest_reports");
      if (!top?.day) return {};
      const day = String(top.day).slice(0, 10);
      const rows = await sql.query<{ symbol: string; short_shares: number; adv: number; dtc: number }>(
        "select symbol, short_shares, avg_daily_volume as adv, days_to_cover as dtc from short_interest_reports where settle_date = $1::date and short_shares > 0 and avg_daily_volume > 0 and days_to_cover is not null order by symbol", [day]);
      const s = sampleRows(rows, ctx.n, ctx.seed);
      // FINRA prints days to cover to two decimals with a floor of 1.
      return { "page-ratio": s.map((r) => pair(`${r.symbol} days to cover`, day, "Short interest", Number(r.dtc), Math.max(1, Math.round((Number(r.short_shares) / Number(r.adv)) * 100) / 100), "short shares over average volume")) };
    },
  },
  {
    tab: "Live now",
    run: async (sql) => {
      const [row] = await sql.query<{ value: unknown }>("select value from kv where key = 'live-now-breadth'");
      const b = asJson<{ day?: string; up?: number; down?: number; stocks?: number }>(row?.value, {});
      if (!b.day) return {};
      const day = b.day;
      const prev = previousSession(day);
      const closes = await sql.query<{ symbol: string; d: string; c: number }>(
        `select c.symbol, c.day::text as d, c.close * c.adj_factor as c from closes_daily c
         where c.day in ($1::date, $2::date) and c.symbol in (select symbol from screen_days where day = $1::date)`, [day, prev]);
      const by = new Map<string, Map<string, number>>();
      for (const r of closes) by.set(r.symbol, (by.get(r.symbol) ?? new Map()).set(String(r.d).slice(0, 10), Number(r.c)));
      const re = recountMoves([...by.values()].map((m) => dayMove(m, day)));
      if (re.counted < 500) return {};
      return { "page-count": [
        pair("Stocks up", day, "Live now", b.up, re.up, `${re.counted} stored closes`),
        pair("Stocks down", day, "Live now", b.down, re.down, `${re.counted} stored closes`),
      ] };
    },
  },
  {
    tab: "Best bets",
    run: async (sql, ctx) => {
      const rows = await sql.query<{ subject: string; slot: string; detail: unknown }>("select subject, slot, detail from estimates where kind = 'best-bet' and made_at > now() - interval '7 days' order by made_at desc, subject limit 400");
      const s = sampleRows(rows, ctx.n, ctx.seed);
      return { "page-cost": s.map((r) => {
        const d = asJson<{ cost?: number; legs?: Array<{ price: number; fee: number }> }>(r.detail, {});
        return pair(r.subject, r.slot, "Best bets", d.cost, costOfLegs(d.legs), "each side's price plus its fee");
      }) };
    },
  },
];

export type PageRun = { kinds: KindResult[]; notes: string[]; sampled: Record<string, number> };

/** The kinds this check fills, in the order Data status lists them. */
export const KINDS = ["page-close", "page-move", "page-ratio", "page-count", "page-cost", "tab-weather", "tab-politics", "tab-sports", "tab-macro", "tab-crypto", "tab-fx", "tab-futures", "call-move"] as const satisfies readonly ReconcileKind[];

/** Every tab's sampled figures against their recompute, as reconcile kinds. Never throws. */
export async function checkPages(sql: Sql, opts: { now?: number; perTab?: number; until?: number } = {}): Promise<PageRun> {
  const now = opts.now ?? Date.now();
  const day = lastClosedSession(now, 15);
  const ctx: Ctx = { day, seed: new Date(now).toISOString().slice(0, 10), n: opts.perTab ?? PER_TAB, blank: {} };
  const subjects: Record<string, Subject[]> = {};
  const notes: string[] = [];
  const sampled: Record<string, number> = {};
  for (const c of [...CHECKS, ...FIGURE_CHECKS]) {
    if (opts.until && Date.now() > opts.until) {
      notes.push(`page check: ${c.tab} not reached (time)`);
      continue;
    }
    try {
      const got = await c.run(sql, ctx);
      let n = 0;
      for (const [kind, list] of Object.entries(got)) {
        const ok = (list ?? []).filter((x): x is Subject => x != null);
        n += ok.length;
        (subjects[kind] ??= []).push(...ok);
      }
      sampled[c.tab] = n;
      if (!n) notes.push(`page check: ${c.tab} gave no figure to compare`);
    } catch (error) {
      notes.push(`page check: ${c.tab} could not be read (${error instanceof Error ? error.message.slice(0, 100) : "unknown"})`);
    }
  }
  for (const [tab, b] of Object.entries(ctx.blank)) if (b.n) notes.push(`page check: ${tab} shows no figure for ${b.n} of ${b.of} moves the stored closes can give (${b.examples.join(", ")})`);
  // pipeline11: a kind with nothing to compare is kept and says so (it checked nothing; it is not a clean check).
  const kinds = KINDS.map((k) => reconcileKind(k, subjects[k] ?? [], 20, { nothing: subjects[k]?.length ? null : "no figure of this kind was sampled on this run (the notes say which tab gave none)" }));
  return { kinds, notes, sampled };
}
