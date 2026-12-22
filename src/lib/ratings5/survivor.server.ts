// ratings5 item 2: the survivorship measurement (register 2026-12-22-ratings5-survivorship-measure), on the deployed
// server only: /api/jobs?mode=ratings5-survivor, dispatched by the integrator (.github/workflows/ratings5-survivor.yml)
// inside the database window. It is a scorer of the Tiingo store, so it follows that family's rules (register family
// tiingo-2026-12-09; tiingo-research.server.ts header): it reads tiingo_frame and tiingo_bars, and keeps totals only
// (kv ratings5-survivor, inserted once, never updated). No ticker, price, return series or chart leaves this file.
import { gunzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { unpackBars, type Pack } from "../tiingo-research.ts";
import { MONTHLY_RULES, S5, SURVIVOR5_ID, SURVIVOR5_KEY, SURVIVOR5_VERSION, benchTotals, cheapPeriods, monthlyPeriods, onMaster, shrinkTotals } from "./survivor.ts";

const parse = (body: unknown) => unpackBars(JSON.parse(gunzipSync(Buffer.from(body as Uint8Array)).toString("utf8")) as Pack);

async function spyDays(sql: Sql): Promise<{ d: string[]; source: string } | null> {
  const [ti] = await sql<{ body: unknown }>`select body from tiingo_bars where ticker = 'SPY'`.catch(() => []);
  if (ti) return { d: parse(ti.body).filter((b) => b.adjClose > 0).map((b) => b.date), source: "Tiingo store" };
  const [ms] = await sql<{ body: unknown }>`select body from marketstack_bars where symbol = 'SPY'`.catch(() => []);
  if (ms) {
    const p = JSON.parse(gunzipSync(Buffer.from(ms.body as Uint8Array)).toString("utf8")) as { d: string[]; c: number[] };
    return { d: p.d.filter((_, i) => p.c[i] > 0).map((x) => x.slice(0, 10)), source: "Marketstack store" };
  }
  return null;
}

export async function runSurvivor5(sql: Sql): Promise<{ ok: boolean; done: boolean; note: string }> {
  const [had] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${SURVIVOR5_KEY}`;
  if (Number(had?.n ?? 0) > 0) return { ok: true, done: true, note: "already measured (kept once; a rerun is a new register entry)" };
  const spy = await spyDays(sql);
  if (!spy) return { ok: false, done: false, note: "no SPY series in the Tiingo or Marketstack store: stopped, as registered" };
  const master = spy.d;
  const rows = await sql<{ ticker: string; delisted: boolean; body: unknown }>`select f.ticker, f.delisted, b.body from tiingo_frame f join tiingo_bars b on b.ticker = f.ticker where b.n > 0 and f.ticker <> 'SPY'`;
  const series = rows.map((r) => {
    const bars = parse(r.body).map((b) => ({ date: b.date, close: b.close, adj: b.adjClose }));
    const alive = !r.delisted && (bars.at(-1)?.date ?? "") >= S5.aliveFrom;
    return onMaster(bars, master, alive);
  });
  const run = (fallen: boolean) => {
    const mp = monthlyPeriods(series, master, fallen), cp = cheapPeriods(series, master, fallen);
    return {
      monthly: { benchmark: benchTotals(mp), groups: MONTHLY_RULES.map((g) => shrinkTotals(mp, g)), from: mp[0]?.key ?? null, to: mp.at(-1)?.key ?? null },
      cheap: { benchmark: benchTotals(cp), armB: shrinkTotals(cp, "armB"), from: cp[0]?.key ?? null, to: cp.at(-1)?.key ?? null },
    };
  };
  const out = {
    registerId: SURVIVOR5_ID,
    version: SURVIVOR5_VERSION,
    ranAt: new Date().toISOString(),
    spySource: spy.source,
    names: { all: series.length, survivors: series.filter((s) => s.alive).length, stopped: series.filter((s) => !s.alive).length },
    closes: "the store's adjusted closes (splits and dividends); raw closes for the price floors",
    fallenRuleOn: run(true),
    fallenRuleOff: run(false),
  };
  await sql`insert into kv (key, value, at) values (${SURVIVOR5_KEY}, ${JSON.stringify(out)}::jsonb, now()) on conflict (key) do nothing`;
  return { ok: true, done: true, note: `${out.names.all} names (${out.names.survivors} still trade); SPY from the ${spy.source}` };
}

/** The kept totals, for the read route (totals only). */
export async function readSurvivor5(sql: Sql): Promise<unknown | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SURVIVOR5_KEY}`;
  return row ? (typeof row.value === "string" ? JSON.parse(row.value) : row.value) : null;
}
