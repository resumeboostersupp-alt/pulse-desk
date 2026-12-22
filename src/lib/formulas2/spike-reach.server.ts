// formulas2 (brief item 3), read only: how many one-session spikes reach a figure a page shows, and with what error.
//   GET /api/collect?only=pipeline7&step=spike-reach   (nothing written; up to 200 s)
// Every Screener pack (universe_bars) is measured twice with the Screener's own measurePack: once with the spikes left in
// (the rule before formulas2) and once as the pages now read it (formulas2/spikes.ts). A figure is counted as reached
// when the two differ. The long store (closes_daily x adj_factor, the history Screen everything and the Live tab's
// breadth read) is counted in SQL: its spikes, and the stocks whose 252-session high or low is one.
import type { Sql } from "../db.ts";
import type { DayBar } from "../signals/asset-signal.ts";
import { SPIKE_FREE_SQL, SPIKE_OK_WITH } from "./spikes.ts";

const LIST = 60;
type Diff = { symbol: string; field: string; before: number | boolean | string | null; after: number | boolean | string | null; spikes: string[] };

export async function spikeReach(sql: Sql, opts: { until: number; now: () => number; last: string }): Promise<Record<string, unknown>> {
  const { readPacks } = await import("../screener-every.server.ts");
  const { measurePack, packParts } = await import("../screener-every.ts");
  const { readPriceChecks } = await import("../pipeline13/price-checks.server.ts");
  let spy: DayBar[] = [];
  try {
    spy = await (await import("../signals/today.server.ts")).spyBench(sql, [], opts.last);
  } catch {
    /* no SPY: the strength chip is not read, the same way in both measures */
  }
  const confirmed = (await readPriceChecks(sql))?.spikesConfirmed ?? {};
  const all = (await sql.query<{ symbol: string }>("select symbol from universe_bars order by symbol", [])).map((r) => String(r.symbol));
  const count: Record<string, number> = {};
  const err: Record<string, number[]> = {};
  const diffs: Diff[] = [];
  let read = 0, withSpike = 0, spikeDays = 0;
  let stoppedEarly = false;
  for (let i = 0; i < all.length; i += 1000) {
    if (opts.now() > opts.until) {
      stoppedEarly = true;
      break;
    }
    for (const [symbol, p] of await readPacks(sql, all.slice(i, i + 1000))) {
      read++;
      const left = packParts(p.pack, confirmed[symbol]).spikes;
      if (!left.length) continue;
      withSpike++;
      spikeDays += left.length;
      // With every spike it leaves out marked as confirmed, the measure is the one before formulas2.
      const was = measurePack(p.pack, spy, [...(confirmed[symbol] ?? []), ...left]);
      const now = measurePack(p.pack, spy, confirmed[symbol]);
      for (const f of ["range52", "high52", "high63", "low63", "z", "ret1", "ret5", "ret20", "relVol", "verdict", "reading"] as const) {
        const a = was[f], b = now[f];
        const same = typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-9 : a === b;
        if (same) continue;
        count[f] = (count[f] ?? 0) + 1;
        if (typeof a === "number" && typeof b === "number") (err[f] ??= []).push(Math.abs(a - b));
        diffs.push({ symbol, field: f, before: (a as never) ?? null, after: (b as never) ?? null, spikes: left });
      }
    }
  }
  const summary = Object.fromEntries(
    Object.entries(err).map(([f, xs]) => {
      const s = xs.slice().sort((a, b) => a - b);
      return [f, { median: s[Math.floor(s.length / 2)] ?? null, max: s[s.length - 1] ?? null }];
    }),
  );
  // The long store: its interior spikes over the year, and the stocks whose year high or low is one of them.
  const long = await sql.query<{ spikes: number; stocks: number; sets_high: number; sets_low: number }>(
    `with ${SPIKE_OK_WITH},
    raw as (select symbol, day, close * adj_factor as close from closes_daily where day > $1::date - 372 and day <= $1::date),
    kept as ${SPIKE_FREE_SQL("raw")},
    gone as (select r.symbol, r.day, r.close from raw r where not exists (select 1 from kept k where k.symbol = r.symbol and k.day = r.day)),
    hi as (select symbol, max(close) as hi, min(close) as lo from raw group by symbol)
    select (select count(*) from gone)::int as spikes, (select count(distinct symbol) from gone)::int as stocks,
      (select count(distinct g.symbol) from gone g join hi h on h.symbol = g.symbol and g.close = h.hi)::int as sets_high,
      (select count(distinct g.symbol) from gone g join hi h on h.symbol = g.symbol and g.close = h.lo)::int as sets_low`,
    [opts.last],
  ).catch((e) => [{ error: e instanceof Error ? e.message.slice(0, 160) : "unknown" }] as never);
  return {
    rule: "an interior close more than 3x above or below both neighbours, undone the next session, that no other store confirms (formulas2/spikes.ts)",
    packs: all.length, read, stoppedEarly,
    packsWithSpike: withSpike, spikeDaysLeftOut: spikeDays,
    confirmedKept: Object.values(confirmed).reduce((s, d) => s + d.length, 0),
    figuresReached: count,
    error: summary,
    rows: diffs.sort((a, b) => (typeof b.before === "number" && typeof b.after === "number" ? Math.abs(b.before - b.after) : 0) - (typeof a.before === "number" && typeof a.after === "number" ? Math.abs(a.before - a.after) : 0)).slice(0, LIST),
    longStore: long[0] ?? null,
  };
}
