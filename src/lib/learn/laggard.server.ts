// learn2 stage 2: the likely-laggard list's two jobs (register 2026-12-20-learn2-laggard-forward), both inside the
// database's write window and called by .github/workflows/learn2-laggards.yml. Not collector steps: the grade lane is
// untouched. Store only, no outside host.
//   /api/jobs?mode=learn2-laggards       once a month, the list of the month's first stored session (from January 2027),
//                                        written once the session after it is stored:
//                                        estimates kind learn2-laggard-list (on conflict nothing is rewritten) and the
//                                        page's one read, kv learn2-laggards;
//   /api/jobs?mode=learn2-laggard-grade  grades each list 120 NYSE sessions on against SPY (closes_daily, close x
//                                        adj_factor), keeps the live record in kv learn2-laggard-record and judges once
//                                        when due (kv learn2-laggard-verdict).
import type { Sql } from "../db.ts";
import { sessionAfter } from "../signals/forward.ts";
import { WORLD_SUFFIX } from "../marketstack.ts";
import { WINDOW, WL } from "./wl-model.ts";
import * as G from "./laggard.ts";
import { POOL_ID, PROOF_ID, companiesOnly, countsOf, keyOf, type Known, type Pool } from "./laggard-companies.ts";

export const RECORD_KEY = "learn2-laggard-record";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const foreign = (s: string) => { const m = /\.([A-Z]{4,5})$/.exec(s.toUpperCase()); return m != null && m[1] in WORLD_SUFFIX; };

/** The page's read: the latest list's names, with the record beside it. */
export type LaggardView = { registerId: string; version: string; day: string; at: string; eligible: number; names: number; symbols: string[] };
export type LaggardRecordView = G.LiveRecord & { at: string; waiting: number; outcomes: G.ListOutcome[] };
/** lag1: the rule a stored list was made by, with its counts. */
type PoolNote = { registerId: string; /** lag2: how a company is known to be one. */ proofId: string; by: Record<keyof Pool["by"], number>; before: number; companies: number; left: ReturnType<typeof countsOf> };
type ListDetail = { registerId: string; version: string; day: string; eligible: number; cols: string[]; rows: G.ListRow[]; placebo: G.ListRow[]; pool: PoolNote };
const noteOf = (p: Pool, before: number): PoolNote => ({ registerId: POOL_ID, proofId: PROOF_ID, by: { "SEC code": p.by["SEC code"].length, revenue: p.by.revenue.length, industry: p.by.industry.length }, before, companies: p.companies.length, left: countsOf(p.left) });

/** The month's first stored SPY session, given SPY's stored days (closes_daily). */
export function firstOfMonth(spyDays: readonly string[], month: string): string | null {
  return spyDays.map((d) => d.slice(0, 10)).filter((d) => d.startsWith(month)).sort()[0] ?? null;
}

type Listed = { rows: ReturnType<typeof G.liveRows>; got: ReturnType<typeof G.laggardList> };
type Inputs = { day: string; spy: { d: string[]; c: number[] }; series: Map<string, G.LiveSeries>; reported: Map<string, string>; industry: Map<string, string>; /** Enough history and trading, before the companies-only rule. */ candidates: string[]; pool: Pool; known: ReadonlyMap<string, Known> };

/** What a session's list is made from, as known at that close, with the companies among the candidates; writes nothing. */
async function inputsOf(sql: Sql, day: string, spyRows: ReadonlyArray<{ day: string; c: number }>): Promise<Inputs> {
  const spy = { d: spyRows.map((r) => r.day.slice(0, 10)).filter((d) => d <= day), c: [] as number[] };
  spy.c = spyRows.filter((r) => r.day.slice(0, 10) <= day).map((r) => Number(r.c));
  const { loadUnion } = await import("../closes-daily.server.ts");
  const union = await loadUnion(sql, day);
  // sig1 (register 2026-12-23-sig1-laggard-dollar-volume): closes_daily stores no volume, so the median 20-session
  // dollar volume comes from stored rows that carry one (Marketstack's daily rows, else the Screener's packs), each a
  // close and a volume of the same row; under 10 of the 20 sessions stored is not eligible.
  const days20 = spy.d.slice(-20);
  const cand = [...union.series].filter(([s, ser]) => s !== "SPY" && !foreign(s) && ser.d.length >= WINDOW).map(([s]) => s);
  const { storedDollarVolumes } = await import("../sig1/dollar-volume.server.ts");
  const dvs = await storedDollarVolumes(sql, cand, days20);
  const series = new Map<string, G.LiveSeries>();
  for (const s of cand) {
    const ser = union.series.get(s)!;
    series.set(s, { d: ser.d, c: ser.c, v: ser.d.map(() => null), dvol: dvs.get(s)?.dv ?? null });
  }
  const { loadReported } = await import("../financials-fresh.server.ts");
  const rep = await loadReported(sql);
  // A report after the list day is not known on the list day: left out.
  const reported = new Map(Object.entries(rep).filter(([, v]) => v?.[0] && v[0].slice(0, 10) <= day).map(([s, v]) => [s.toUpperCase(), v[0]]));
  const { listedStocks } = await import("../catalysts.server.ts");
  const { sectors } = await listedStocks();
  const industry = new Map([...sectors].filter(([, x]) => x.ind).map(([s, x]) => [s, x.ind]));
  // lag1 (register 2026-12-31-lag1-laggard-lists-companies-only): funds and the like go before anything is ranked.
  const candidates = cand.filter((s) => (dvs.get(s)?.dv ?? 0) >= WL.minDollarVol);
  const { readMaster } = await import("./laggard-companies.server.ts");
  const master = await readMaster(sql, day, candidates, industry), pool = companiesOnly(day, candidates, master, G.MIN_NAMES);
  return { day, spy, series, reported, industry, candidates, pool, known: master.known };
}

/** The rows and the list of the named stocks alone: ranks, industry averages, the tenth and the 300 names all come from them. */
function listFrom(inp: Inputs, symbols: readonly string[], m: G.Frozen): Listed {
  const rows = G.liveRows({ ...inp, series: new Map(symbols.map((s) => [s, inp.series.get(s)!])) });
  return { rows, got: G.laggardList(rows, { version: m.version, champion: m.champion, exMap: m.exMap }) };
}

/**
 * The list a session's closes give, from what was known at that close; writes nothing. The monthly job stores it once; the
 * map of BUYs that are likely laggards (buys4/surface-map.server.ts) reads it for a session with no list in force.
 * lag1: companies only; `why` says why there can be no list that day (then rows are empty), and the caller tries again.
 */
export async function listOf(sql: Sql, day: string, spyRows: ReadonlyArray<{ day: string; c: number }>, laggardModel: G.Frozen): Promise<Listed & { why: string | null; pool: PoolNote }> {
  const inp = await inputsOf(sql, day, spyRows), pool = noteOf(inp.pool, inp.candidates.length);
  if (inp.pool.why) return { rows: [], got: null, why: inp.pool.why, pool };
  return { ...listFrom(inp, inp.pool.companies, laggardModel), why: null, pool };
}

/**
 * lag1: read-only counts for the newest session the monthly job could write (the one before the newest stored): the
 * pool and the listed tenth with and without the companies-only rule. Counts and symbols; no price, no later close.
 */
export async function poolCounts(sql: Sql, opts: { model?: G.Frozen } = {}) {
  const model = opts.model ?? ((await import("./laggard-model.ts")).laggardModel as G.Frozen | null);
  if (!model) return { ok: false as const, note: "the frozen model lg-1 is not in this build yet" };
  const spyRows = await sql<{ day: string; c: number }>`select day::text as day, close * adj_factor as c from closes_daily where symbol = 'SPY' and day > (select max(day) from closes_daily where symbol = 'SPY') - 430 order by day`;
  if (spyRows.length < 2) return { ok: false as const, note: "no SPY close stored" };
  const day = spyRows[spyRows.length - 2].day.slice(0, 10);
  const inp = await inputsOf(sql, day, spyRows), { pool } = inp;
  const before = listFrom(inp, inp.candidates, model), after = listFrom(inp, pool.companies, model);
  const old = (before.got?.list ?? []).map((r) => r[0]), now = (after.got?.list ?? []).map((r) => r[0]);
  const kind = new Map(Object.entries(pool.left).flatMap(([k, v]) => v!.map((s) => [s, k] as const)));
  const byKind: Record<string, { pool: number; listed: number; symbols: string[] }> = {};
  for (const [k, v] of Object.entries(pool.left)) byKind[k] = { pool: v!.length, listed: 0, symbols: v! };
  // lag2: what is kept of each name that nothing is known of, or that our list of securities did not hold that day.
  const { heldWhen } = await import("./laggard-companies.server.ts");
  const missing = pool.left["not on the list of securities"] ?? [], spans = await heldWhen(sql, missing);
  const why = {
    nothingKnown: (pool.left["nothing known"] ?? []).map((s) => { const k = inp.known.get(keyOf(s)); return { s, cik: k?.cik ?? false, secFigures: k?.figures ?? false, label: k?.industry ?? null, unit: k?.unit ?? false }; }),
    byIndustryOnly: pool.by.industry.map((s) => { const k = inp.known.get(keyOf(s)); return { s, cik: k?.cik ?? false, secFigures: k?.figures ?? false, label: k?.industry ?? null }; }),
    notOnTheList: missing.map((s) => ({ s, held: spans.get(keyOf(s)) ?? [] })),
  };
  for (const s of old) if (kind.has(s)) byKind[kind.get(s)!].listed++;
  const buys = new Set((await sql<{ symbol: string }>`select symbol from screener_rows where day = (select max(day) from screener_rows) and verdict in (1, 2) and kind in ('stock', 'adr')`).map((r) => r.symbol.replace(/\./g, "-")));
  const onBuys = (xs: readonly string[]) => xs.filter((s) => buys.has(s.replace(/\./g, "-")));
  const [kept] = await sql<{ lists: number; unmarked: number }>`select count(*)::int as lists, (count(*) filter (where coalesce(detail->'pool'->>'registerId', '') <> ${POOL_ID}))::int as unmarked from estimates where kind = ${G.LIST_KIND} and subject = 'stocks'`;
  return {
    ok: true as const, registerId: POOL_ID, proofId: PROOF_ID, day, sound: pool.why == null, why: pool.why,
    stocks: { withHistoryAndTrading: pool.stocks, kindKnown: pool.stocksKnown },
    pool: { before: before.rows.length, after: after.rows.length }, listed: { before: old.length, after: now.length, stay: now.filter((s) => old.includes(s)).length, leave: old.filter((s) => kind.has(s)).length },
    cameInBy: noteOf(pool, inp.candidates.length).by, byKind, details: why, joined: now.filter((s) => !old.includes(s)).slice(0, 400), olderBuysListed: { before: onBuys(old), after: onBuys(now) },
    storedLists: { lists: Number(kept?.lists ?? 0), withoutThisRule: Number(kept?.unmarked ?? 0) },
    note: "Counts and symbols only. Nothing is written and no later price is read.",
  };
}

export async function runLaggards(sql: Sql, opts: { now?: Date; model?: G.Frozen } = {}): Promise<{ ok: boolean; note: string }> {
  // opts.model: tests only; the job always applies the shipped frozen model.
  const laggardModel = opts.model ?? (await import("./laggard-model.ts")).laggardModel;
  if (!laggardModel || (laggardModel as { smoke?: boolean }).smoke) return { ok: false, note: "the frozen model lg-1 is not in this build yet" };
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = latest?.day ? String(latest.day).slice(0, 10) : null;
  if (!stored) return { ok: false, note: "no SPY close stored" };
  if (stored < G.START) return { ok: true, note: `no list before ${G.START} (the next monthly rebalance after the register entry); latest stored session ${stored}` };
  const month = stored.slice(0, 7);
  const spyRows = await sql<{ day: string; c: number }>`select day::text as day, close * adj_factor as c from closes_daily where symbol = 'SPY' and day > ${stored}::date - 430 and day <= ${stored}::date order by day`;
  const day = firstOfMonth(spyRows.map((r) => r.day), month);
  if (!day) return { ok: false, note: "no stored SPY session this month" };
  const [have] = await sql<{ id: number }>`select id from estimates where kind = ${G.LIST_KIND} and subject = 'stocks' and slot = ${day} limit 1`;
  if (have) return { ok: true, note: `list for ${day} already written` };
  // Written once the next session is stored, so every stock's close for the list day is in (a list is never rewritten);
  // only what was known on the list day goes in.
  if (stored <= day) return { ok: true, note: `the list of ${day} is written once the next session is stored` };
  const { rows, got, why, pool } = await listOf(sql, day, spyRows, laggardModel as G.Frozen);
  // lag1: no sound source of what each listing is: nothing is stored, not even as skipped, and the next run tries again.
  if (why) return { ok: false, note: `no list for ${day} yet: ${why}; nothing written, tried again at the next run` };
  const due = new Date(Date.parse(`${sessionAfter(day, G.HORIZON)}T21:00:00Z`)).toISOString();
  if (!got) {
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, outcome)
      values (${G.LIST_KIND}, ${"stocks"}, ${day}, ${due}::timestamptz, ${0}::float8, ${JSON.stringify({ registerId: G.LAGGARD_ID, version: laggardModel.version, day, eligible: rows.length, skipped: true, pool })}::jsonb, now(), ${JSON.stringify({ skipped: `only ${rows.length} eligible names (at least ${G.MIN_NAMES} needed)` })}::jsonb)
      on conflict (kind, subject, slot) do nothing`;
    return { ok: true, note: `no list for ${day}: only ${rows.length} eligible names; recorded as skipped` };
  }
  const plac = G.placebo(rows, got.list.length, day);
  const detail: ListDetail = { registerId: G.LAGGARD_ID, version: laggardModel.version, day, eligible: got.eligible, cols: ["symbol", "close", "cost", "score"], rows: got.list, placebo: plac, pool };
  const ins = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${G.LIST_KIND}, ${"stocks"}, ${day}, ${due}::timestamptz, ${got.list.length}::float8, ${JSON.stringify(detail)}::jsonb)
    on conflict (kind, subject, slot) do nothing returning id`;
  const view: LaggardView = { registerId: G.LAGGARD_ID, version: laggardModel.version, day, at: (opts.now ?? new Date()).toISOString(), eligible: got.eligible, names: got.list.length, symbols: got.list.map((r) => r[0]) };
  await sql`insert into kv (key, value, at) values (${G.LIST_KEY}, ${JSON.stringify(view)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true, note: `likely-laggard list ${day}: ${got.list.length} of ${got.eligible} eligible names, companies only (${pool.before - pool.companies} other listings left out); forward record ${ins.length ? "written" : "already written"}` };
}

export async function runLaggardGrade(sql: Sql, opts: { now?: Date; budgetMs?: number } = {}): Promise<{ ok: true; graded: number; waiting: number; judged: string | null; note: string }> {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 30_000);
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = latest?.day ? String(latest.day).slice(0, 10) : null;
  const open = await sql<{ id: number; detail: unknown }>`select id, detail from estimates where kind = ${G.LIST_KIND} and subject = 'stocks' and graded_at is null order by slot limit 6`;
  let graded = 0, waiting = 0;
  for (const row of open) {
    const d = asJson<ListDetail>(row.detail);
    const h = sessionAfter(d.day, G.HORIZON);
    if (!stored || h > stored) { waiting++; continue; }
    if (Date.now() > until) break;
    const symbols = [...new Set([...d.rows.map((r) => r[0]), ...d.placebo.map((r) => r[0]), "SPY"])];
    const at0 = await sql<{ symbol: string; c: number }>`select symbol, close * adj_factor as c from closes_daily where symbol = any(${symbols}::text[]) and day = ${d.day}::date`;
    // The last stored close inside the window (a name that stopped trading keeps its last close).
    const at1 = await sql<{ symbol: string; c: number }>`select distinct on (symbol) symbol, close * adj_factor as c from closes_daily where symbol = any(${symbols}::text[]) and day > ${d.day}::date and day <= ${h}::date order by symbol, day desc`;
    const by = new Map<string, [number | null, number | null]>(symbols.map((s) => [s, [null, null]]));
    for (const r of at0) by.get(r.symbol)![0] = Number(r.c);
    for (const r of at1) by.get(r.symbol)![1] = Number(r.c);
    const [spyEnd] = await sql<{ n: number }>`select count(*)::int as n from closes_daily where symbol = 'SPY' and day = ${h}::date`;
    if (!spyEnd?.n) { waiting++; continue; }
    const out = G.gradeList(d.day, d.rows, d.placebo, by);
    if (!out) { waiting++; continue; }
    await sql`update estimates set graded_at = now(), hit = ${out.L > 0}, outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id} and graded_at is null`;
    graded++;
  }
  const all = await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${G.LIST_KIND} and subject = 'stocks' and graded_at is not null order by slot`;
  const outcomes = all.map((r) => asJson<G.ListOutcome & { skipped?: string }>(r.outcome)).filter((o) => !o.skipped && Number.isFinite(o.L));
  const [{ n: open2 }] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${G.LIST_KIND} and subject = 'stocks' and graded_at is null`;
  const record: LaggardRecordView = { ...G.liveRecord(outcomes), at: now.toISOString(), waiting: Number(open2), outcomes };
  await sql`insert into kv (key, value, at) values (${RECORD_KEY}, ${JSON.stringify(record)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  let judged: string | null = null;
  const [have] = await sql<{ value: unknown }>`select value from kv where key = ${G.VERDICT_KEY}`;
  const today = now.toISOString().slice(0, 10);
  if (!have && G.isDue(today, outcomes.length)) {
    const j = G.judge(outcomes, today);
    await sql`insert into kv (key, value, at) values (${G.VERDICT_KEY}, ${JSON.stringify(j)}::jsonb, now()) on conflict (key) do nothing`;
    judged = j.verdict;
  }
  return { ok: true, graded, waiting, judged, note: `likely-laggard grade: ${graded} list(s) graded, ${waiting} waiting, ${outcomes.length} graded in all${judged ? `; judged once: ${judged}` : ""}` };
}

export type LaggardRead = { view: LaggardView | null; record: LaggardRecordView | null; verdict: G.LaggardJudgement | null };

export async function readLaggards(sql: Sql): Promise<LaggardRead> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[G.LIST_KEY, RECORD_KEY, G.VERDICT_KEY]}::text[])`;
  const by = new Map(rows.map((r) => [r.key, r.value]));
  const get = <T,>(k: string): T | null => (by.has(k) ? asJson<T>(by.get(k)) : null);
  return { view: get<LaggardView>(G.LIST_KEY), record: get<LaggardRecordView>(RECORD_KEY), verdict: get<G.LaggardJudgement>(G.VERDICT_KEY) };
}
