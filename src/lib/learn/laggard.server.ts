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
import { WINDOW } from "./wl-model.ts";
import * as G from "./laggard.ts";

export const RECORD_KEY = "learn2-laggard-record";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const foreign = (s: string) => { const m = /\.([A-Z]{4,5})$/.exec(s.toUpperCase()); return m != null && m[1] in WORLD_SUFFIX; };

/** The page's read: the latest list's names, with the record beside it. */
export type LaggardView = { registerId: string; version: string; day: string; at: string; eligible: number; names: number; symbols: string[] };
export type LaggardRecordView = G.LiveRecord & { at: string; waiting: number; outcomes: G.ListOutcome[] };
type ListDetail = { registerId: string; version: string; day: string; eligible: number; cols: string[]; rows: G.ListRow[]; placebo: G.ListRow[] };

/** The month's first stored SPY session, given SPY's stored days (closes_daily). */
export function firstOfMonth(spyDays: readonly string[], month: string): string | null {
  return spyDays.map((d) => d.slice(0, 10)).filter((d) => d.startsWith(month)).sort()[0] ?? null;
}

/**
 * The list a session's closes give, from what was known at that close; writes nothing. The monthly job stores it once; the
 * map of BUYs that are likely laggards (buys4/surface-map.server.ts) reads it for a session with no list in force.
 */
export async function listOf(sql: Sql, day: string, spyRows: ReadonlyArray<{ day: string; c: number }>, laggardModel: G.Frozen): Promise<{ rows: ReturnType<typeof G.liveRows>; got: ReturnType<typeof G.laggardList> }> {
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
  const rows = G.liveRows({ day, series, spy, reported, industry });
  const got = G.laggardList(rows, { version: laggardModel.version, champion: laggardModel.champion, exMap: laggardModel.exMap });
  return { rows, got };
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
  const { rows, got } = await listOf(sql, day, spyRows, laggardModel as G.Frozen);
  const due = new Date(Date.parse(`${sessionAfter(day, G.HORIZON)}T21:00:00Z`)).toISOString();
  if (!got) {
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, outcome)
      values (${G.LIST_KIND}, ${"stocks"}, ${day}, ${due}::timestamptz, ${0}::float8, ${JSON.stringify({ registerId: G.LAGGARD_ID, version: laggardModel.version, day, eligible: rows.length, skipped: true })}::jsonb, now(), ${JSON.stringify({ skipped: `only ${rows.length} eligible names (at least ${G.MIN_NAMES} needed)` })}::jsonb)
      on conflict (kind, subject, slot) do nothing`;
    return { ok: true, note: `no list for ${day}: only ${rows.length} eligible names; recorded as skipped` };
  }
  const plac = G.placebo(rows, got.list.length, day);
  const detail: ListDetail = { registerId: G.LAGGARD_ID, version: laggardModel.version, day, eligible: got.eligible, cols: ["symbol", "close", "cost", "score"], rows: got.list, placebo: plac };
  const ins = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${G.LIST_KIND}, ${"stocks"}, ${day}, ${due}::timestamptz, ${got.list.length}::float8, ${JSON.stringify(detail)}::jsonb)
    on conflict (kind, subject, slot) do nothing returning id`;
  const view: LaggardView = { registerId: G.LAGGARD_ID, version: laggardModel.version, day, at: (opts.now ?? new Date()).toISOString(), eligible: got.eligible, names: got.list.length, symbols: got.list.map((r) => r[0]) };
  await sql`insert into kv (key, value, at) values (${G.LIST_KEY}, ${JSON.stringify(view)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true, note: `likely-laggard list ${day}: ${got.list.length} of ${got.eligible} eligible names; forward record ${ins.length ? "written" : "already written"}` };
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
