// models5 stage B on the server: the market state (kept in kv, a weekly row), the swing forecast for one stock (the
// "Where prices are heading" block; written as a forward row the first time it is read each session), grading, and
// the running record in kv "m5-stage-b-record". Runs inside the "range record" collector step (Yahoo daily charts,
// the host that step already reads) and inside the block's read.
import { lastClosedSession, nextSession } from "./nyse-calendar.ts";
import { ewmaVariance } from "./conformal.ts";
import { STAGE_B_FWD_ID, VOL_DAY_KIND, VOL_ID, VOL_PAGES_FWD_ID, REGIME_KIND, stateOf, swingPercentile, topInputs, typicalMove, volForecast, volInputs, type MarketState, type VolFit } from "./vol-panel.ts";
import { STAGE_B_TESTS, realised, regimeForward, rowOnTime, scoreVolForward, type RegimeDetail, type StageBRecord, type VolDetail, type VolOutcome } from "./stage-b-record.ts";
import { STOCK_DAY_KIND, type StockDayOutcome } from "./range-record.ts";
import { neweyWestT } from "./harness.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Fetcher = typeof fetch;
export const STAGE_B_KEY = "m5-stage-b-record";
export const REGIME_NOW_KEY = "m5-regime-now";
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const nw = (xs: number[], lag: number) => { const r = neweyWestT(xs, lag); return { mean: r.mean, t: r.t != null && Number.isFinite(r.t) ? r.t : 0 }; };

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
function sessionsAfter(day: string, n: number): string {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
}

// ------------------------------------------------------------------ Yahoo daily bars

export type DailyBars = { days: string[]; open: number[]; high: number[]; low: number[]; close: number[] };
type Chart = { chart?: { result?: Array<{ meta?: { gmtoffset?: number }; timestamp?: number[]; indicators?: { quote?: Array<{ open?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null>; close?: Array<number | null> }> } }> } };

export function barsFromChart(j: Chart): DailyBars | null {
  const r = j?.chart?.result?.[0];
  const ts = r?.timestamp, q = r?.indicators?.quote?.[0];
  if (!Array.isArray(ts) || !q?.close) return null;
  const off = Number(r?.meta?.gmtoffset ?? 0);
  const out: DailyBars = { days: [], open: [], high: [], low: [], close: [] };
  let last = "";
  for (let i = 0; i < ts.length; i++) {
    const c = q.close[i];
    if (!(typeof c === "number" && c > 0)) continue;
    const d = new Date((ts[i] + off) * 1000).toISOString().slice(0, 10);
    if (d <= last) continue;
    last = d;
    out.days.push(d); out.close.push(c);
    out.open.push(Number(q.open?.[i]) || NaN); out.high.push(Number(q.high?.[i]) || NaN); out.low.push(Number(q.low?.[i]) || NaN);
  }
  return out.days.length ? out : null;
}

const charts = new Map<string, { at: number; bars: DailyBars | null }>();
export async function dailyBars(symbol: string, range: string, fetchImpl: Fetcher = fetch): Promise<DailyBars | null> {
  const key = `${symbol}|${range}`;
  const hit = charts.get(key);
  if (hit && Date.now() - hit.at < (hit.bars ? 3600_000 : 300_000)) return hit.bars;
  let bars: DailyBars | null = null;
  try {
    const res = await fetchImpl(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
    if (res.ok) bars = barsFromChart((await res.json()) as Chart);
  } catch {
    bars = null;
  }
  charts.set(key, { at: Date.now(), bars });
  return bars;
}

/** Bars through the last closed session only (a live, unfinished bar is dropped). */
function closedOnly(b: DailyBars, now: number): DailyBars {
  const day = lastClosedSession(now);
  const k = b.days.findIndex((d) => d > day);
  if (k < 0) return b;
  return { days: b.days.slice(0, k), open: b.open.slice(0, k), high: b.high.slice(0, k), low: b.low.slice(0, k), close: b.close.slice(0, k) };
}

// ------------------------------------------------------------------ the swing forecast for one stock

export type Heading = {
  symbol: string;
  day: string;
  close: number;
  /** The try shown (V3, V2 or V1), its history verdict and gain; null when no try passed. */
  model: { tryId: string; registerId: string; gain5: number | null; gain20: number | null; qlike5: { ewma: number; model: number } | null; qlike20: { ewma: number; model: number } | null } | null;
  size: { h5: { move: number; ewma: number }; h20: { move: number; ewma: number } } | null;
  top: Array<{ words: string; push: "wider" | "narrower" }>;
  earningsInWindow: { h5: boolean; h20: boolean };
  why: string | null;
};

/** The highest try that passed its history test and survived the family's Benjamini-Hochberg. */
export async function shownTry(): Promise<{ id: "V1" | "V2" | "V3"; fits: Record<number, VolFit>; means: Record<number, Record<string, number>>; res: any } | null> {
  const { m5Vol, m5BFamily } = await import("./models5-b-results.ts");
  if (!m5Vol?.verdicts) return null;
  for (const id of ["V3", "V2", "V1"] as const) {
    const v = m5Vol.verdicts[id];
    const fam = m5BFamily.tries.find((t) => t.id === `vol-${id}`);
    if (v?.verdict !== "passed on survivors" || !fam?.survives) continue;
    const f5 = m5Vol.finalFits?.[5]?.fits?.[id], f20 = m5Vol.finalFits?.[20]?.fits?.[id];
    if (!f5 || !f20) continue;
    return { id, fits: { 5: f5, 20: f20 }, means: { 5: m5Vol.finalFits[5].inputMeans, 20: m5Vol.finalFits[20].inputMeans }, res: m5Vol };
  }
  return null;
}

function earningsWithin(day: string, report: string | null, h: number): boolean {
  if (!report) return false;
  return report > day && report <= sessionsAfter(day, h);
}

export async function headingFor(symbol: string, sql: Sql | null, now = Date.now(), fetchImpl: Fetcher = fetch): Promise<Heading | null> {
  const s = symbol.toUpperCase();
  const [raw, vixRaw] = await Promise.all([dailyBars(s, "1y", fetchImpl), dailyBars("^VIX", "1mo", fetchImpl)]);
  if (!raw) return null;
  const b = closedOnly(raw, now);
  const n = b.close.length;
  if (n < 60) return null;
  const day = b.days[n - 1], close = b.close[n - 1];
  let report: string | null = null;
  if (sql) {
    const cat = await kvGet<{ recs?: Record<string, { e?: [string, string, 0 | 1] }> }>(sql, "catalysts-next").catch(() => null);
    const e = cat?.recs?.[s]?.e?.[0];
    if (typeof e === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e)) report = e;
  }
  const vb = vixRaw ? closedOnly(vixRaw, now) : null;
  // tests2: never a VIX close from after the stock's own last close (the stock's chart can come back a session behind).
  const vixAt = vb ? vb.days.filter((d) => d <= day).length - 1 : -1;
  const vix = vixAt >= 0 ? vb!.close[vixAt] : null;
  const ret = new Float64Array(n - 1);
  for (let t = 1; t < n; t++) ret[t - 1] = Math.log(b.close[t] / b.close[t - 1]);
  const sig2 = ewmaVariance(ret)[n - 2];
  const earningsInWindow = { h5: earningsWithin(day, report, 5), h20: earningsWithin(day, report, 20) };
  const tr = await shownTry().catch(() => null);
  const base: Heading = { symbol: s, day, close, model: null, size: null, top: [], earningsInWindow, why: null };
  if (!tr) return { ...base, why: "The swing-forecast upgrade did not pass its history test, so the plain swing the range is built on is the only size reading." };
  const x5 = volInputs(b, earningsInWindow.h5, vix), x20 = volInputs(b, earningsInWindow.h20, vix);
  const F5 = x5 ? volForecast(tr.fits[5], x5, 5) : null, F20 = x20 ? volForecast(tr.fits[20], x20, 20) : null;
  if (F5 == null || F20 == null || !(sig2 > 0)) return { ...base, why: "Too little clean daily history came back to read the swing." };
  const H = (h: number) => tr.res.horizons.find((q: any) => q.h === h);
  const model = {
    tryId: tr.id, registerId: VOL_ID,
    gain5: H(5)?.tries?.[tr.id]?.overall?.mean ?? null, gain20: H(20)?.tries?.[tr.id]?.overall?.mean ?? null,
    qlike5: H(5) ? { ewma: H(5).qlikeEwma, model: H(5).tries[tr.id].qlike } : null,
    qlike20: H(20) ? { ewma: H(20).qlikeEwma, model: H(20).tries[tr.id].qlike } : null,
  };
  const top = topInputs(tr.fits[20], x20!, tr.means[20] ?? {}).map((t) => ({ words: t.words, push: t.push }));
  const out: Heading = { ...base, model, size: { h5: { move: typicalMove(F5), ewma: typicalMove(5 * sig2) }, h20: { move: typicalMove(F20), ewma: typicalMove(20 * sig2) } }, top };
  // tests2: no row once the next session has opened (register 2026-12-29-tests2-swing-forecast-rows-on-time).
  if (sql && rowOnTime({ day, madeAt: new Date(now).toISOString() })) {
    const detail: VolDetail = { v: 1, test: VOL_PAGES_FWD_ID, day, close, tryId: tr.id, f: { v5: F5, v20: F20, e5: 5 * sig2, e20: 20 * sig2 }, madeAt: new Date(now).toISOString() };
    const due = new Date(Date.parse(`${sessionsAfter(day, 20)}T22:30:00Z`)).toISOString();
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${VOL_DAY_KIND}, ${s}, ${day}, ${due}::timestamptz, ${F20}, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing`.catch(() => undefined);
  }
  return out;
}

// ------------------------------------------------------------------ the market state

export type RegimeNow = { day: string; state: MarketState; pct: number; breadth: number; stocks: number; at: string };

/** Breadth from the stored closes: share of symbols closing at or above $1 whose last close is above their 50-session average. */
async function breadthOn(sql: Sql, day: string): Promise<{ breadth: number; stocks: number } | null> {
  const from = new Date(Date.parse(`${day}T00:00:00Z`) - 110 * 86400_000).toISOString().slice(0, 10);
  const [r] = await sql<{ up: number; n: number }>`
    with w as (
      select symbol, close * adj_factor as c, row_number() over (partition by symbol order by day desc) as k, max(day) over (partition by symbol) as last
      from closes_daily where day > ${from}::date and day <= ${day}::date
    ), s as (
      select symbol, max(c) filter (where k = 1) as c0, avg(c) filter (where k <= 50) as m50, count(*) filter (where k <= 50) as n50, max(last) as last
      from w group by symbol
    )
    select count(*) filter (where c0 > m50)::int as up, count(*)::int as n from s where n50 = 50 and last = ${day}::date and c0 >= 1`;
  return r && r.n > 0 ? { breadth: r.up / r.n, stocks: r.n } : null;
}

export async function writeRegime(sql: Sql, now = Date.now(), fetchImpl: Fetcher = fetch): Promise<string> {
  const day = lastClosedSession(now);
  const kept = await kvGet<RegimeNow>(sql, REGIME_NOW_KEY);
  if (kept?.day === day) return `market state: ${day} already read (${kept.state})`;
  const spyRaw = await dailyBars("SPY", "5y", fetchImpl);
  if (!spyRaw) return "market state: the market fund's chart did not come back";
  const spy = closedOnly(spyRaw, now);
  if (spy.days.at(-1) !== day) return `market state: the market fund's chart ends ${spy.days.at(-1)}, not ${day}`;
  const pct = swingPercentile(spy.close);
  const br = await breadthOn(sql, day);
  if (pct == null || !br) return "market state: too little history to label";
  if (br.stocks < 500) return `market state: only ${br.stocks} stocks stored for ${day} (needs 500)`;
  const state = stateOf(pct, br.breadth)!;
  const value: RegimeNow = { day, state, pct, breadth: br.breadth, stocks: br.stocks, at: new Date(now).toISOString() };
  await kvSet(sql, REGIME_NOW_KEY, value);
  // The weekly row, on the last session of the week (as the weekly stock row).
  const monday = (d: string) => { const t = Date.parse(`${d}T00:00:00Z`); return t - ((new Date(t).getUTCDay() + 6) % 7) * 86400_000; };
  if (monday(nextSession(day)) !== monday(day)) {
    const detail: RegimeDetail = { v: 1, test: STAGE_B_FWD_ID, day, state, pct, breadth: br.breadth, stocks: br.stocks, madeAt: value.at };
    const due = new Date(Date.parse(`${sessionsAfter(day, 20)}T22:30:00Z`)).toISOString();
    await sql`insert into estimates (kind, subject, slot, due_at, detail) values (${REGIME_KIND}, 'market', ${day}, ${due}::timestamptz, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  }
  return `market state: ${day} ${state} (swing percentile ${pct.toFixed(2)}, breadth ${br.breadth.toFixed(2)} of ${br.stocks})`;
}

// ------------------------------------------------------------------ grading and the record

export async function gradeVolRows(sql: Sql, now = Date.now()): Promise<string> {
  const due = await sql<{ id: number; subject: string; slot: string }>`select id, subject, slot from estimates where kind = ${VOL_DAY_KIND} and graded_at is null and due_at <= ${new Date(now).toISOString()}::timestamptz order by slot limit 400`;
  let graded = 0, waiting = 0;
  for (const r of due) {
    const out20 = sessionsAfter(r.slot, 20);
    const [row] = await sql<{ d: string[]; c: number[] }>`select array_agg(day::text order by day) as d, array_agg(close * adj_factor order by day) as c from closes_daily where symbol = ${r.subject} and day >= ${r.slot}::date and day <= ${out20}::date`;
    const closes = { d: (row?.d ?? []).map((x) => String(x).slice(0, 10)), c: (row?.c ?? []).map(Number) };
    const rv5 = realised(closes, r.slot, 5), rv20 = realised(closes, r.slot, 20);
    if (rv5 == null || rv20 == null) { waiting++; continue; }
    const o: VolOutcome = { rv5, rv20, out5: sessionsAfter(r.slot, 5), out20 };
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(o)}::jsonb where id = ${r.id} and graded_at is null`;
    graded++;
  }
  return `swing forecasts: graded ${graded}${waiting ? `, ${waiting} waiting for closes` : ""}`;
}

export async function buildStageB(sql: Sql, now = Date.now()): Promise<StageBRecord> {
  const vol = await sql<{ subject: string; made_at: string; detail: unknown; outcome: unknown }>`select subject, made_at::text, detail, outcome from estimates where kind = ${VOL_DAY_KIND} and graded_at is not null`;
  const reg = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${REGIME_KIND} and subject = 'market'`;
  const days = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${STOCK_DAY_KIND} and subject = 'stocks' and graded_at is not null`;
  const cov = new Map(days.map((d) => [d.slot, asJson<StockDayOutcome>(d.outcome)]));
  return {
    at: new Date(now).toISOString(),
    vol: scoreVolForward(vol.map((r) => ({ subject: r.subject, madeAt: r.made_at, d: asJson<VolDetail>(r.detail), o: asJson<VolOutcome>(r.outcome) })), nw),
    regime: regimeForward(reg.map((r) => { const o = cov.get(r.slot); return { d: asJson<RegimeDetail>(r.detail), c5: o ? { n: o.conformal5.n, held: o.conformal5.held } : null, c20: o ? { n: o.conformal20.n, held: o.conformal20.held } : null }; })),
    now: await kvGet<RegimeNow>(sql, REGIME_NOW_KEY),
    tests: STAGE_B_TESTS,
  };
}

export async function readRegimeNow(sql: Sql): Promise<RegimeNow | null> {
  return kvGet<RegimeNow>(sql, REGIME_NOW_KEY);
}

export async function readStageB(sql: Sql): Promise<StageBRecord | null> {
  return kvGet<StageBRecord>(sql, STAGE_B_KEY);
}

/** Called from the "range record" step. Never throws. */
export async function runStageB(sql: Sql, now = Date.now(), fetchImpl: Fetcher = fetch): Promise<string> {
  const note = async (name: string, p: () => Promise<string>) => p().catch((e) => `${name} failed: ${e instanceof Error ? e.message : String(e)}`);
  const parts = [await note("market state", () => writeRegime(sql, now, fetchImpl)), await note("swing grade", () => gradeVolRows(sql, now))];
  await note("stage b record", async () => { await kvSet(sql, STAGE_B_KEY, await buildStageB(sql, now)); return ""; });
  return parts.join("; ");
}
