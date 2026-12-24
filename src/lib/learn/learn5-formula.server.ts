// learn5 stage b: the best-buy formula's forward record (register 2026-12-20-learn5-best-buy-formula). Its held-out
// backtest passed at 20 sessions (src/lib/learn/learn5-results.ts, forwardStarts), so once a session this writes the
// formula's top ten of the live Best buys pool (estimates kind learn5-formula-day, once) and grades each session 20 and
// 60 NYSE sessions later on stored closes (kinds learn5-formula-20 / -60, once each), then keeps the card (kv
// learn5-formula-card) with the judgement written once when due. Store only: no outside host. Runs in the learn5-card
// call of learn1-ratings.yml (after that workflow's ratings), never on a page load.
//
// Live inputs: the pool is the tradable BUYs of that session's Screener rows (screener-best.ts rankBest, the view's own
// pool); a name needs the stock model's 20-session chance from that session's learn1-wl-day row; "strong" is the
// Screener's strong-BUY code (2, asset-signal.ts strongBuy); the veto is the latest likely-laggard list (learn2's own
// registered list: the top tenth by the frozen model's sell score). Weights are the run's, read from its results file.
import type { Sql } from "../db.ts";
import { sessionsBetween } from "../nyse-calendar.ts";
import { decidedShare, type LabelMap } from "../sig2/pack-splits.ts";
import { neweyWestT, sessionAfter } from "../signals/forward.ts";
import {
  FORMULA_CARD_KEY, FORMULA_KIND, FORMULA_KIND_AT, F, IDS, formulaCellOf, formulaIsDue, formulaRecordOf, gradeFormula, judgeFormula,
  type FormulaCard, type FormulaDetail, type FormulaOutcome, type LiveName,
} from "./learn5.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The run's chosen weights, or null when the backtest did not start a forward record (then nothing is written). */
export async function formulaWeights(): Promise<{ wS: number; wI: number } | null> {
  const { learn5Results: r } = await import("./learn5-results.ts");
  if (!r || r.smoke || !r.formula?.forwardStarts || !r.formula.weights) return null;
  return { wS: Number(r.formula.weights.wS), wI: Number(r.formula.weights.wI) };
}

/** The session's live pool: tradable BUYs with a model chance, less the likely-laggard list. */
export async function livePool(sql: Sql, day: string): Promise<{ pool: LiveName[]; vetoed: number; why: string | null }> {
  const [wl] = await sql<{ detail: unknown }>`select detail from estimates where kind = 'learn1-wl-day' and subject = 'stocks' and slot = ${day}`;
  if (!wl) return { pool: [], vetoed: 0, why: `no model ratings stored for ${day}` };
  const d = asJson<{ rows?: Array<[string, number | null, ...unknown[]]> }>(wl.detail);
  const chance = new Map<string, number>();
  for (const r of d.rows ?? []) if (typeof r[1] === "number" && Number.isFinite(r[1])) chance.set(String(r[0]), r[1]);
  const { readBestInputs } = await import("../screener-best.server.ts");
  const { rankBest } = await import("../screener-best.ts");
  const { liquidityBasisOf } = await import("../screener-opps.ts");
  const got = await readBestInputs(sql, day);
  if (!got.laggardAsOf) return { pool: [], vetoed: 0, why: "no likely-laggard list stored yet" };
  const ranked = rankBest(got.inputs.filter((x) => x.day === day)).filter((b) => b.tradable);
  let vetoed = 0;
  const pool: LiveName[] = [];
  for (const b of ranked) {
    const p = chance.get(b.symbol);
    if (p == null) continue;
    if (b.laggard) { vetoed++; continue; }
    pool.push({ sym: b.symbol, chance: p, strong: b.verdict === 2 ? 1 : 0, insiders: (b.insiders ?? 0) >= 2 ? 1 : 0, close: b.close, liq: liquidityBasisOf(b) });
  }
  return { pool, vetoed, why: null };
}

/** Once a session (the latest rated session), written once. */
export async function writeFormula(sql: Sql): Promise<string> {
  const w = await formulaWeights();
  if (!w) return "formula: no forward record (its backtest did not start one)";
  const [meta] = await sql<{ day: string | null }>`select max(slot)::text as day from estimates where kind = 'learn1-wl-day' and subject = 'stocks'`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return "formula: no model ratings stored yet";
  const [had] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${FORMULA_KIND} and subject = 'stocks' and slot = ${day}`;
  if (Number(had?.n ?? 0)) return `formula: ${day} already written`;
  const live = await livePool(sql, day);
  if (live.why) return `formula: ${live.why}`;
  const d = formulaRecordOf(day, live.pool, w, live.vetoed);
  if (!d) return `formula: ${day} pool ${live.pool.length} is under ${F.minPool}; not written`;
  const due = new Date(Date.parse(`${day}T21:00:00Z`) + 100 * 86_400_000).toISOString();
  const ins = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${FORMULA_KIND}, 'stocks', ${day}, ${due}::timestamptz, ${d.top.length}::float8, ${JSON.stringify(d)}::jsonb)
    on conflict (kind, subject, slot) do nothing returning id`;
  return ins.length ? `formula: ${day} written (${d.top.length} names, pool ${d.pool.length}, ${d.vetoed} left out as likely laggards)` : `formula: ${day} already written`;
}

type Deps = {
  stored: string | null; until: number; today: string;
  closesFor: (symbols: readonly string[], a: string, b: string) => Promise<Map<string, [number | null, number | null]>>;
  spyFor: (days: readonly string[]) => Promise<Map<string, number>>;
};

/** Grades every written session at 20 and 60 sessions once each close is stored, then keeps the card. */
export async function gradeFormulaRecords(sql: Sql, o: Deps): Promise<{ graded: number; waiting: number; card: FormulaCard }> {
  const days = await sql<{ id: number; slot: string; graded: boolean }>`select id, slot::text as slot, graded_at is not null as graded from estimates where kind = ${FORMULA_KIND} and subject = 'stocks' order by slot`;
  const H = F.horizons;
  const have = new Map<number, Set<string>>();
  for (const h of H) have.set(h, new Set((await sql<{ slot: string }>`select slot::text as slot from estimates where kind = ${FORMULA_KIND_AT[h]} and subject = 'stocks'`).map((r) => String(r.slot).slice(0, 10))));
  let graded = 0, waiting = 0;
  for (const row of days) {
    if (row.graded) continue;
    const day = String(row.slot).slice(0, 10);
    let detail: FormulaDetail | null = null;
    for (const h of H) {
      if (have.get(h)!.has(day)) continue;
      const hd = sessionAfter(day, h);
      if (!o.stored || hd > o.stored || Date.now() > o.until) { waiting++; continue; }
      if (!detail) {
        const [d] = await sql<{ detail: unknown }>`select detail from estimates where id = ${row.id}`;
        detail = d ? asJson<FormulaDetail>(d.detail) : null;
      }
      if (!detail?.top) break;
      const syms = [...new Set([...detail.top.map((r) => r[0]), ...detail.pool.map((r) => r[0])])];
      const closes = await o.closesFor(syms, day, hd);
      // sig2 (2026-12-23-sig2-pack-label-splits): a name left out only by a split counts as decided for the wait.
      const split = ((closes as LabelMap).split ?? []).filter((s) => detail!.top.some((r) => r[0] === s));
      if (detail.top.length && decidedShare(detail.top.map((r) => r[0]), closes, split) < 0.9 && sessionsBetween(hd, o.stored) < 3) { waiting++; continue; }
      const spy = await o.spyFor([day, hd]);
      const out = gradeFormula(detail, h, hd, closes, [spy.get(day) ?? null, spy.get(hd) ?? null]);
      if (!out) { waiting++; continue; }
      if (split.length) out.splitUnlabelled = split;
      await sql`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, outcome, detail)
        values (${FORMULA_KIND_AT[h]}, 'stocks', ${day}, now(), now(), ${out.top.mean}, ${JSON.stringify(out)}::jsonb, ${JSON.stringify({ registerId: IDS.formula, day, horizon: h })}::jsonb)
        on conflict (kind, subject, slot) do nothing`;
      have.get(h)!.add(day);
      graded++;
    }
    if (H.every((h) => have.get(h)!.has(day))) await sql`update estimates set graded_at = now() where id = ${row.id} and graded_at is null`;
  }
  const cells: Record<string, ReturnType<typeof formulaCellOf>> = {};
  for (const h of H) {
    const outs = (await sql<{ outcome: unknown }>`select outcome - 'names' as outcome from estimates where kind = ${FORMULA_KIND_AT[h]} and subject = 'stocks' and outcome is not null order by slot`).map((r) => asJson<FormulaOutcome>(r.outcome));
    cells[String(h)] = formulaCellOf(outs, h, neweyWestT);
  }
  const [prev] = await sql<{ value: unknown }>`select value from kv where key = ${FORMULA_CARD_KEY}`;
  const before = prev ? asJson<FormulaCard>(prev.value) : null;
  // Judged once: a verdict, once written, is kept as it was.
  const verdict = before?.verdict ?? (formulaIsDue(o.today, cells["20"].sessions) ? judgeFormula(cells, o.today) : null);
  const card: FormulaCard = { registerId: IDS.formula, written: days.length, firstDay: days[0] ? String(days[0].slot).slice(0, 10) : null, cells, verdict };
  await sql`insert into kv (key, value, at) values (${FORMULA_CARD_KEY}, ${JSON.stringify(card)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { graded, waiting, card };
}

/** The learn5-card call's formula step: write today's session, then grade. */
export async function runFormula(sql: Sql, now: Date = new Date()): Promise<string> {
  const wrote = await writeFormula(sql);
  if (!(await formulaWeights())) return wrote;
  const { labelCloses, spyOn } = await import("../screener-forward.server.ts");
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = latest?.day ? String(latest.day).slice(0, 10) : null;
  const g = await gradeFormulaRecords(sql, { stored, until: Date.now() + 30_000, today: now.toISOString().slice(0, 10), closesFor: (s, a, b) => labelCloses(sql, s, a, b), spyFor: (d) => spyOn(sql, d) });
  return `${wrote}; graded ${g.graded}, waiting ${g.waiting}`;
}
