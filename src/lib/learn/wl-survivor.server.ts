// learn1 stage 2: challenger B, the survivorship check (register 2026-12-19-learn1-wl-challenger-b-survivorship), on
// the deployed server only: /api/jobs?mode=learn1-survivor, called in steps by learn1-ratings.yml (input survivor)
// inside the database window. It is the registered scorer of a Tiingo-store test, so it follows that family's rules
// (tiingo-research.server.ts header; register family tiingo-2026-12-09): it reads tiingo_frame and tiingo_bars, and
// what it keeps (kv learn1-survivor) is totals only: counts, dates, AUC, spreads, hit rates. No ticker, price, return
// series or chart leaves this file. No outside host is asked.
import { gunzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { unpackBars, type Pack } from "../tiingo-research.ts";
import * as W from "./wl-model.ts";
import { wlResults } from "./wl-model-results.ts";
import { SURVIVOR_ID } from "./wl-challengers.ts";
import { ALIVE_FROM, CHAMPION_FIRST, STEP, SURVIVOR_KEY, SURVIVOR_STATE_KEY, SURVIVOR_VERSION, flatters, scoreDate, totals, type DateStat, type Row, type SurvivorView } from "./wl-survivor.ts";

type Series = { alive: boolean; d: string[]; c: Float64Array; v: Float64Array; mi: Int32Array; at: Int32Array };
type State = { version: string; cursor: number; dates: number; spySource: string; names: { all: number; survivors: number }; stats: Record<string, { all: DateStat[]; survivors: DateStat[] }>; done: boolean };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function loadSpy(sql: Sql): Promise<{ d: string[]; c: Float64Array; source: string } | null> {
  const [ti] = await sql<{ body: unknown }>`select body from tiingo_bars where ticker = 'SPY'`.catch(() => []);
  if (ti) {
    const bars = unpackBars(JSON.parse(gunzipSync(Buffer.from(ti.body as Uint8Array)).toString("utf8")) as Pack).filter((b) => b.adjClose > 0);
    return { d: bars.map((b) => b.date), c: Float64Array.from(bars, (b) => b.adjClose), source: "Tiingo store" };
  }
  const [ms] = await sql<{ body: unknown }>`select body from marketstack_bars where symbol = 'SPY'`.catch(() => []);
  if (ms) {
    const p = JSON.parse(gunzipSync(Buffer.from(ms.body as Uint8Array)).toString("utf8")) as { d: string[]; c: number[]; a: Array<number | null> };
    const d: string[] = [], c: number[] = [];
    p.d.forEach((day, i) => { const x = p.a[i] ?? p.c[i]; if (x > 0) { d.push(day.slice(0, 10)); c.push(x); } });
    return { d, c: Float64Array.from(c), source: "Marketstack store" };
  }
  return null;
}

async function loadSample(sql: Sql, master: string[]): Promise<Series[]> {
  const rows = await sql<{ ticker: string; delisted: boolean; body: unknown }>`select f.ticker, f.delisted, b.body from tiingo_frame f join tiingo_bars b on b.ticker = f.ticker where b.n > 0 and f.ticker <> 'SPY'`;
  const mIdx = new Map(master.map((d, i) => [d, i]));
  const out: Series[] = [];
  for (const r of rows) {
    const bars = unpackBars(JSON.parse(gunzipSync(Buffer.from(r.body as Uint8Array)).toString("utf8")) as Pack).filter((b) => b.adjClose > 0 && mIdx.has(b.date));
    if (bars.length < W.WINDOW + 5) continue;
    const d = bars.map((b) => b.date);
    const mi = Int32Array.from(d, (x) => mIdx.get(x)!);
    const at = new Int32Array(master.length).fill(-1);
    mi.forEach((m, i) => { at[m] = i; });
    out.push({ alive: !r.delisted && d[d.length - 1] >= ALIVE_FROM, d, c: Float64Array.from(bars, (b) => b.adjClose), v: Float64Array.from(bars, (b) => (b.volume > 0 ? b.volume : 0)), mi, at });
  }
  return out;
}

/** One set's rows on master index m at horizon h: the champion's eligibility and inputs; a name that ends within h sessions is labelled at its last close. */
function rowsAt(series: readonly Series[], spy: Float64Array, m: number, h: number): Array<Row & { alive: boolean }> {
  const out: Array<Row & { alive: boolean }> = [];
  for (const s of series) {
    const t = s.at[m];
    if (t < W.WINDOW - 1 || s.c[t] < W.WL.minPrice) continue;
    if (s.mi[t - (W.WINDOW - 1)] < m - (W.WINDOW - 1) - 10) continue;
    const dv: number[] = [];
    for (let i = t - 19; i <= t; i++) dv.push(s.c[i] * s.v[i]);
    dv.sort((a, b) => a - b);
    if ((dv[9] + dv[10]) / 2 < W.WL.minDollarVol) continue;
    const spyWin = Float64Array.from({ length: W.WINDOW }, (_, k) => spy[s.mi[t - (W.WINDOW - 1) + k]]);
    const raw = W.featureRow(s.c.subarray(t - (W.WINDOW - 1), t + 1), spyWin);
    if (!raw) continue;
    let u = t + h;
    if (u >= s.c.length) {
      if (s.alive) continue; // a living name without the later bar: not labelled
      u = s.c.length - 1;
      if (u <= t) continue;
    } else if (s.mi[u] - m > h + 3) continue;
    out.push({ raw, ex: s.c[u] / s.c[t] - spy[s.mi[u]] / spy[m], close: s.c[t], alive: s.alive });
  }
  return out;
}

export async function runSurvivor(sql: Sql, opts: { budgetMs?: number; restart?: boolean } = {}): Promise<{ ok: boolean; done: boolean; cursor: number; of: number; note: string }> {
  const until = Date.now() + (opts.budgetMs ?? 40_000);
  if (!wlResults || wlResults.smoke) return { ok: false, done: false, cursor: 0, of: 0, note: "no champion results to score" };
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SURVIVOR_STATE_KEY}`;
  let st = row && !opts.restart ? asJson<State>(row.value) : null;
  if (st?.done) return { ok: true, done: true, cursor: st.cursor, of: st.dates, note: "already done" };
  const spy = await loadSpy(sql);
  if (!spy) return { ok: false, done: false, cursor: 0, of: 0, note: "no SPY series in the Tiingo or Marketstack store: stopped, as registered" };
  const master = spy.d;
  const firstIdx = master.findIndex((d) => d >= CHAMPION_FIRST);
  const end = firstIdx < 0 ? master.length : firstIdx;
  const series = await loadSample(sql, master);
  const decision: number[] = [];
  for (let m = W.WINDOW - 1; m < end; m += STEP) decision.push(m);
  if (!st || st.version !== SURVIVOR_VERSION) {
    st = { version: SURVIVOR_VERSION, cursor: 0, dates: decision.length, spySource: spy.source, names: { all: series.length, survivors: series.filter((s) => s.alive).length }, stats: {}, done: false };
  }
  for (const hz of wlResults.horizons) st.stats[hz.h] ??= { all: [], survivors: [] };
  while (st.cursor < decision.length && Date.now() < until) {
    const m = decision[st.cursor];
    for (const hz of wlResults.horizons) {
      if (m + 2 * hz.h >= end) continue; // the label window and its embargo end before the champion's first date
      const rows = rowsAt(series, spy.c, m, hz.h);
      const cuts = hz.h === 20 ? (hz.cuts as W.Cuts) : null;
      const ch = hz.final.champion as W.Champion;
      if (rows.length >= 30) st.stats[hz.h].all.push(scoreDate(rows, ch, cuts));
      const alive = rows.filter((r) => r.alive);
      if (alive.length >= 30) st.stats[hz.h].survivors.push(scoreDate(alive, ch, cuts));
    }
    st.cursor++;
  }
  st.done = st.cursor >= decision.length;
  await sql`insert into kv (key, value, at) values (${SURVIVOR_STATE_KEY}, ${JSON.stringify(st)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  if (st.done) {
    const out = {
      registerId: SURVIVOR_ID,
      version: SURVIVOR_VERSION,
      ranAt: new Date().toISOString(),
      spySource: st.spySource,
      names: st.names,
      closes: "adjusted for splits and dividends (the store's adjusted closes)",
      from: decision.length ? master[decision[0]] : null,
      to: decision.length ? master[decision[decision.length - 1]] : null,
      horizons: Object.entries(st.stats).map(([h, s]) => {
        const all = totals(s.all, Number(h)), survivors = totals(s.survivors, Number(h));
        return {
          h: Number(h), all, survivors,
          aucGap: all.meanAuc != null && survivors.meanAuc != null ? Math.round((survivors.meanAuc - all.meanAuc) * 1e4) / 1e4 : null,
          spreadGap: all.spreadAfterCosts.mean != null && survivors.spreadAfterCosts.mean != null ? Math.round((survivors.spreadAfterCosts.mean - all.spreadAfterCosts.mean) * 1e6) / 1e6 : null,
          flatters: flatters(all, survivors),
        };
      }),
    };
    await sql`insert into kv (key, value, at) values (${SURVIVOR_KEY}, ${JSON.stringify(out)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  }
  return { ok: true, done: st.done, cursor: st.cursor, of: decision.length, note: `${st.names.all} names (${st.names.survivors} still trade); SPY from the ${st.spySource}` };
}

export async function readSurvivor(sql: Sql): Promise<SurvivorView | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SURVIVOR_KEY}`.catch(() => []);
  return row ? asJson<SurvivorView>(row.value) : null;
}
