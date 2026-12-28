// learn5 item 1: the report card's job (/api/jobs?mode=learn5-card, a call of learn1-ratings.yml inside the database's
// write window; never the collector, never a page load). Store only: the graded rows each rating's own forward record
// keeps (estimates outcomes, bet_verdicts, the Best buys card) and, for the model's calibration, closes_daily. The card
// is kept once in kv learn5-report-card; the Research page reads that one row. Pure arithmetic: report-card.ts.
import type { Sql } from "../db.ts";
import { sessionAfter } from "../signals/forward.ts";
import { BET_KINDS, BET_PAIR_KINDS, type BetPending, CARD_KEY, CARD_VERSION, CARDS, assetGroupOf, rowOf, type CardRow, type ChancePair, type FormulaWritten, type Graded, type Preset, type ReportCard } from "./report-card.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const day10 = (x: unknown) => String(x ?? "").slice(0, 10);
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

type Outcomes = Array<{ slot: string; outcome: unknown; detail?: unknown }>;
async function graded(sql: Sql, kind: string, withDetail = false): Promise<Outcomes> {
  return withDetail
    ? sql<{ slot: string; outcome: unknown; detail: unknown }>`select slot::text as slot, outcome, detail from estimates where kind = ${kind} and graded_at is not null and outcome is not null order by slot`.catch(() => [])
    : sql<{ slot: string; outcome: unknown }>`select slot::text as slot, outcome from estimates where kind = ${kind} and graded_at is not null and outcome is not null order by slot`.catch(() => []);
}

/** The judged verdict a record keeps in kv, once written; "running" until then. */
const JUDGED: Record<string, string> = {
  "2026-12-14-signals1-indicator-rule-forward": "signals1-forward-verdict",
  "2026-12-20-screener2-wide-indicator-forward": "screener2-wide-verdict",
  "2026-12-14-learn1-wl-model-forward": "learn1-wl-verdict",
  "2026-12-20-learn2-laggard-forward": "learn2-laggard-verdict",
  "2026-12-14-value1-value-score-forward": "value1-judged",
  "2026-12-14-bets5-verdict-forward": "bets5-verdict-judged",
};

/** learn6 item 4: the formula step's own words for why it wrote nothing ("no likely-laggard list stored yet"), or null when it wrote or had already written. */
export function formulaWhy(note: string | null | undefined): string | null {
  const m = /formula: ([^;]*)/.exec(note ?? "");
  if (!m) return null;
  const w = m[1].trim();
  if (/ written \(| already written$/.test(w)) return null;
  return w === "no likely-laggard list stored yet" ? `${w} (the formula's veto; learn2's monthly lists start in January 2027)` : w;
}

export async function buildReportCard(sql: Sql, now: Date = new Date(), opts: { formulaNote?: string | null } = {}): Promise<ReportCard> {
  const at = now.toISOString();
  const notes: string[] = [];
  const by = new Map<string, { g: Graded[]; chances?: ChancePair[]; implied?: number | null; pending?: BetPending | null }>();
  const presets = new Map<string, Preset>();
  let formulaWritten: FormulaWritten | null = null;
  const put = (id: string, g: Graded[], more: { chances?: ChancePair[]; implied?: number | null; pending?: BetPending | null } = {}) => by.set(id, { g, ...more });

  // Signal card, $1B+ stocks: signals1-day outcomes, names [symbol, reading, excess after costs].
  {
    const rows = await graded(sql, "signals1-day");
    const buy: Graded[] = [], sell: Graded[] = [];
    for (const r of rows) {
      const o = asJson<{ day?: string; names?: Array<[string, string, number]> }>(r.outcome);
      const names = o?.names ?? [];
      buy.push({ day: day10(o?.day ?? r.slot), xs: names.filter((x) => x[1] === "buy" && fin(x[2])).map((x) => x[2]) });
      sell.push({ day: day10(o?.day ?? r.slot), xs: names.filter((x) => x[1] === "sell" && fin(x[2])).map((x) => -x[2]) });
    }
    put("stocks-indicator-buy", buy);
    put("stocks-indicator-sell", sell);
  }
  // Every stock: screener2-wide-day outcomes, names [symbol, arm, excess after costs]; the judged arm is buyLiquid.
  {
    const rows = await graded(sql, "screener2-wide-day");
    put("stocks-wide-buy", rows.map((r) => {
      const o = asJson<{ day?: string; names?: Array<[string, string, number]> }>(r.outcome);
      return { day: day10(o?.day ?? r.slot), xs: (o?.names ?? []).filter((x) => x[1] === "buyLiquid" && fin(x[2])).map((x) => x[2]) };
    }));
  }
  // The model: learn1-wl-day outcomes keep each arm's tally (n, mean, hit); calibration recomputed below.
  {
    const rows = await graded(sql, "learn1-wl-day", true);
    const arm = (k: "buy" | "sell"): Graded[] => rows.map((r) => {
      const o = asJson<{ day?: string; buy?: { n: number; mean: number | null; hit: number | null }; sell?: { n: number; mean: number | null; hit: number | null } }>(r.outcome);
      const t = o?.[k];
      const n = Number(t?.n ?? 0);
      return { day: day10(o?.day ?? r.slot), xs: [], n, mean: t?.mean ?? null, hits: Math.round((t?.hit ?? 0) * n) };
    });
    const chances = await modelChances(sql, rows.slice(-60));
    put("stocks-model-buy", arm("buy"), { chances });
    put("stocks-model-sell", arm("sell"), { chances });
    if (rows.length > 60) notes.push("The model's calibration bands read its newest 60 graded sessions.");
  }
  // Likely laggard: one graded list a month (L = SPY less the list less its costs, in the rating's favour).
  {
    const rows = await graded(sql, "learn2-laggard-list");
    put("stocks-laggard-sell", rows.map((r) => {
      const o = asJson<{ day?: string; labelled?: number; L?: number; hit?: number; skipped?: string }>(r.outcome);
      const n = Number(o?.labelled ?? 0);
      return o?.skipped || !fin(o?.L) ? { day: day10(r.slot), xs: [] } : { day: day10(o?.day ?? r.slot), xs: [], n, mean: o.L, hits: Math.round(Number(o?.hit ?? 0) * n) };
    }));
  }
  // Swing setups: each graded trade's excess over SPY in its window, grouped by entry day.
  {
    const rows = await graded(sql, "swing-setups-day");
    const byDay = new Map<string, number[]>();
    for (const r of rows) for (const t of asJson<{ trades?: Array<[string, string, string, string, string, number, number, number, number]> }>(r.outcome)?.trades ?? []) {
      if (!fin(t[8])) continue;
      const d = day10(t[2]);
      byDay.set(d, [...(byDay.get(d) ?? []), t[8]]);
    }
    put("stocks-swing", [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, xs]) => ({ day, xs })));
  }
  // Screener opportunities: the AGREE group's tally per session (no per-name hit is kept).
  {
    const rows = await graded(sql, "screener3-opps-day");
    put("stocks-opps", rows.map((r) => {
      const o = asJson<{ day?: string; agree?: { n: number; mean: number | null } }>(r.outcome);
      return { day: day10(o?.day ?? r.slot), xs: [], n: Number(o?.agree?.n ?? 0), mean: o?.agree?.mean ?? null, noHit: true };
    }));
    notes.push("Screener opportunities: the record keeps each session's mean, not each name's, so no hit rate is shown.");
  }
  // Best buys: the card the Screener's grading job keeps (kv screener4-best-card), 20-session cell.
  {
    const [r] = await sql<{ value: unknown }>`select value from kv where key = 'screener4-best-card'`.catch(() => []);
    const card = r ? asJson<{ cells?: Record<string, { sessions: number; names: number; hitRate: number | null; mean: number | null; t?: number | null }> }>(r.value) : null;
    const c = card?.cells?.["20"];
    presets.set("stocks-best", c ? { sessions: c.sessions, names: c.names, hitRate: c.hitRate, mean: c.mean, t: c.t ?? null } : { sessions: 0, names: 0, hitRate: null, mean: null, t: null });
  }
  // The best-buy formula's forward record (kv learn5-formula-card, kept by the formula step above), 20-session cell.
  {
    const [r] = await sql<{ value: unknown }>`select value from kv where key = 'learn5-formula-card'`.catch(() => []);
    const card = r ? asJson<{ written?: number; firstDay?: string | null; cells?: Record<string, { sessions: number; names: number; hitRate: number | null; mean: number | null; t?: number | null }> }>(r.value) : null;
    const c = card?.cells?.["20"];
    formulaWritten = { sessions: Number(card?.written ?? 0), firstDay: card?.firstDay ?? null, why: formulaWhy(opts.formulaNote) };
    presets.set("stocks-formula", c ? { sessions: c.sessions, names: c.names, hitRate: c.hitRate, mean: c.mean, t: c.t ?? null } : { sessions: 0, names: 0, hitRate: null, mean: null, t: null });
  }
  // Undervalued: monthly cohorts, CELL A (top fifth less SPY less costs).
  {
    const rows = await graded(sql, "value1-month");
    put("stocks-value", rows.map((r) => {
      const o = asJson<{ day?: string; a?: { mean: number | null; n: number } }>(r.outcome);
      return { day: day10(o?.day ?? r.slot), xs: [], n: Number(o?.a?.n ?? 0), mean: o?.a?.mean ?? null, noHit: true };
    }));
  }
  // Futures, FX and crypto: the Signal card's archived readings, described only (return 20 archived bars on).
  {
    const rows = await sql<{ detail: unknown }>`select detail from estimates where kind = 'signals1-assets-day' and subject = 'assets' order by slot`.catch(() => []);
    const series = new Map<string, Array<{ day: string; r: string; close: number }>>();
    for (const row of rows) for (const x of asJson<{ rows?: Array<{ s: string; r: string; close: number; day: string }> }>(row.detail)?.rows ?? []) {
      if (!(x.close > 0)) continue;
      const l = series.get(x.s) ?? [];
      if (!l.some((y) => y.day === x.day)) l.push({ day: x.day, r: x.r, close: x.close });
      series.set(x.s, l);
    }
    const groups: Record<"futures" | "fx" | "crypto", Map<string, number[]>> = { futures: new Map(), fx: new Map(), crypto: new Map() };
    for (const [s, l] of series) {
      const g = assetGroupOf(s);
      if (!g) continue;
      l.sort((a, b) => (a.day < b.day ? -1 : 1));
      for (let i = 0; i + 20 < l.length; i++) if (l[i].r === "buy") groups[g].set(l[i].day, [...(groups[g].get(l[i].day) ?? []), l[i + 20].close / l[i].close - 1]);
    }
    for (const g of ["futures", "fx", "crypto"] as const) put(`assets-${g}-buy`, [...groups[g]].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, xs]) => ({ day, xs })));
  }
  // Bets: every graded BUY row (bet_verdicts), by exchange and edge kind; clustered by the close day.
  {
    const rows = await sql<{ venue: string; kind: string; price: number; result: number; cost: number; day: string }>`
      select venue, kind, price, result, cost, coalesce(closes_at, graded_at)::date::text as day from bet_verdicts
      where graded_at is not null and result is not null and voided is not true`.catch(() => []);
    // bets9 item 2: what each kind has written and not graded yet (still open, or closed and waiting for a result).
    const counts = await sql<{ venue: string; kind: string; written: number; open: number; waiting: number }>`
      select venue, kind, count(*)::int as written,
        count(*) filter (where graded_at is null and (closes_at is null or closes_at >= now()))::int as open,
        count(*) filter (where graded_at is null and closes_at < now())::int as waiting
      from bet_verdicts group by venue, kind`.catch(() => null);
    const pendingOf = (venue: string, kind: string): BetPending | null => {
      if (!counts) return null;
      const c = counts.find((x) => x.venue === venue && x.kind === kind);
      return { written: Number(c?.written ?? 0), open: Number(c?.open ?? 0), waiting: Number(c?.waiting ?? 0) };
    };
    for (const venue of ["kalshi", "polymarket"]) for (const kind of BET_KINDS) {
      const pair = BET_PAIR_KINDS.has(kind);
      const mine = rows.filter((r) => r.venue === venue && r.kind === kind && fin(Number(r.result)));
      const byDay = new Map<string, { xs: number[]; hits: number }>();
      const chances: ChancePair[] = [];
      for (const r of mine) {
        const res = Number(r.result), cost = Number(r.cost), price = Number(r.price);
        // A pair paid back when the result is above nothing (both legs' costs are in it); a side won when result + cost is its dollar.
        const won = pair ? res > 0 : res + cost > 0.5;
        const d = byDay.get(r.day) ?? { xs: [], hits: 0 };
        d.xs.push(res);
        if (won) d.hits++;
        byDay.set(r.day, d);
        if (!pair && fin(price)) chances.push([price, won ? 1 : 0]);
      }
      const implied = pair || !chances.length ? null : chances.reduce((a, c) => a + c[0], 0) / chances.length;
      put(`bets-${venue}-${kind}`, [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, v]) => ({ day, xs: v.xs, hits: v.hits })), { chances, implied, pending: pendingOf(venue, kind) });
    }
  }

  const keys = [...new Set(Object.values(JUDGED))];
  const kv = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`.catch(() => []);
  const judged = new Map(kv.map((r) => [r.key, asJson<{ verdict?: string }>(r.value)?.verdict ?? null]));
  const out: CardRow[] = CARDS.map((def) => {
    const got = by.get(def.id) ?? { g: [] };
    const k = JUDGED[def.registerId];
    return rowOf(def, got.g, at, { chances: got.chances, implied: got.implied, verdict: k ? judged.get(k) ?? null : null, preset: presets.get(def.id) ?? null, ...(got.pending !== undefined ? { pending: got.pending } : {}), ...(def.id === "stocks-formula" ? { written: formulaWritten } : {}) });
  });
  return { version: CARD_VERSION, at, rows: out, notes };
}

/** The model's shown 20-session chance beside whether the name beat SPY after costs, on graded sessions. */
async function modelChances(sql: Sql, rows: Outcomes): Promise<ChancePair[]> {
  const out: ChancePair[] = [];
  const { costOf } = await import("./wl-model.ts");
  for (const r of rows) {
    const d = asJson<{ day?: string; rows?: Array<[string, number, number, number, number]> }>(r.detail);
    if (!d?.day || !d.rows?.length) continue;
    const h = sessionAfter(d.day, 20);
    const symbols = [...new Set([...d.rows.map((x) => x[0]), "SPY"])];
    const got = await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${symbols}::text[]) and day = any(${[d.day, h]}::date[])`.catch(() => []);
    const px = new Map<string, [number | null, number | null]>();
    for (const g of got) { const k = px.get(g.symbol) ?? [null, null]; if (day10(g.day) === d.day) k[0] = Number(g.c); else k[1] = Number(g.c); px.set(g.symbol, k); }
    const spy = px.get("SPY");
    if (!spy?.[0] || !spy[1]) continue;
    const spyRet = spy[1] / spy[0] - 1;
    for (const [s, chance, , , close] of d.rows) {
      const c = px.get(s);
      const c0 = c?.[0] ?? close, c1 = c?.[1] ?? null;
      if (!(c0 > 0) || !(c1! > 0) || !fin(chance)) continue;
      out.push([chance, c1! / c0 - 1 - spyRet - costOf(close) > 0 ? 1 : 0]);
    }
  }
  return out;
}

export async function runReportCard(sql: Sql, now: Date = new Date()): Promise<{ ok: true; rows: number; shown: number; note: string }> {
  const began = Date.now();
  // The best-buy formula's forward record first (2026-12-20-learn5-best-buy-formula), so the card reads today's state.
  let formula = "";
  try {
    formula = `; ${await (await import("./learn5-formula.server.ts")).runFormula(sql, now)}`;
  } catch (e) {
    formula = `; formula step failed: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"} (tried again on the next call)`;
  }
  const card = await buildReportCard(sql, now, { formulaNote: formula });
  await sql`insert into kv (key, value, at) values (${CARD_KEY}, ${JSON.stringify(card)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const shown = card.rows.filter((r) => !r.tooFew).length;
  // buys1: the stricter BUY's shadow record (2026-12-27-buys1-strict-buy-forward), last, so it can never cost the card.
  let strict = "";
  try {
    strict = `; ${await (await import("../buys1/strict.server.ts")).runStrict(sql, now)}`;
  } catch (e) {
    strict = `; strict BUY step failed: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"} (tried again on the next call)`;
  }
  // buys8: the same lists with companies that stop trading graded at their last price (2026-12-28-buys8-strict-buy-stopped-forward).
  let twin = "";
  try {
    twin = `; ${await (await import("../buys8/strict-stopped.server.ts")).runTwin(sql)}`;
  } catch (e) {
    twin = `; strict BUY with stopped companies step failed: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"} (tried again on the next call)`;
  }
  // buys7: the ten fastest revenue accelerations' shadow record (2026-12-28-buys7-ten-fastest-forward-60 and -120).
  let accel = "";
  try {
    accel = `; ${await (await import("../buys7/accel.server.ts")).runAccel(sql, now)}`;
  } catch (e) {
    accel = `; ten fastest accelerations step failed: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"} (tried again on the next call)`;
  }
  // buys13: the steadier stock list's shadow record (2026-12-28-buys13-steady-buy-forward), last. A call that is already long leaves it to the next one.
  let steady = "; steadier stock list: left to the next call, this one was long";
  if (Date.now() - began < 40_000) {
    try {
      steady = `; ${await (await import("../buys13/steady.server.ts")).runSteady(sql, now)}`;
    } catch (e) {
      steady = `; steadier stock list step failed: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"} (tried again on the next call)`;
    }
  }
  return { ok: true, rows: card.rows.length, shown, note: `learn5 report card: ${card.rows.length} ratings, ${shown} with enough graded to show figures${formula}${strict}${twin}${accel}${steady}` };
}

export async function readReportCard(sql: Sql): Promise<ReportCard | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${CARD_KEY}`.catch(() => []);
  if (!r) return null;
  // The titles are this build's, so a card written before a rename does not wait a day for it.
  const card = asJson<ReportCard>(r.value), named = new Map(CARDS.map((c) => [c.id, c.name]));
  return { ...card, rows: card.rows.map((x) => ({ ...x, name: named.get(x.id) ?? x.name })) };
}
