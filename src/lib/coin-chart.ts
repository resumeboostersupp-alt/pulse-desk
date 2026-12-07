// A coin's price chart, the pure parts (price-chart.tsx draws them): which coin catalysts get a flag, and the coin
// panes' values by UTC day. No network.
import type { CoinCatalyst, CoinCatalystKind } from "./coin-catalysts.ts";
import { fundingIntervalHours, fundingPer8h, okxDay, type TakerBar } from "./coin-flow.ts";

const DAY_MS = 86400_000;
const AHEAD_DAYS = 30;
const catDay = (date: string) => Date.parse(`${date}T12:00:00Z`);

type PaneInput = {
  history: { data: { days: TakerBar[]; oi: Array<{ t: number; oiUsd: number }>; funding: Array<{ t: number; rate: number }> } | null };
  etf: { data: { days: Array<{ date: string; net: number }> } | null } | null;
};

/** Coin catalyst kinds drawn on the chart: network events, quarterly and CME expiries, and the Fed and CPI as market-wide. */
export const COIN_CHART_KINDS = new Set<CoinCatalystKind>(["network-upgrade", "testnet-upgrade", "halving", "deribit-quarterly", "cme-expiry", "fomc", "cpi"]);

/** The coin catalysts a price chart draws: after the last bar, within the next 30 days, one flag per day. Pure. */
export function coinChartCatalysts(list: readonly CoinCatalyst[], lastBarT: number, today: string | null): Array<{ t: number; date: string; network: boolean; items: CoinCatalyst[] }> {
  if (!today || !Number.isFinite(lastBarT)) return [];
  const end = catDay(today) + AHEAD_DAYS * DAY_MS;
  const byDay = new Map<string, { t: number; date: string; network: boolean; items: CoinCatalyst[] }>();
  for (const c of list) {
    if (!COIN_CHART_KINDS.has(c.kind)) continue;
    const t = catDay(c.date);
    if (!(t > lastBarT && t <= end)) continue;
    const cur = byDay.get(c.date) ?? { t, date: c.date, network: false, items: [] };
    cur.items.push(c);
    cur.network = cur.network || c.scope === "network";
    byDay.set(c.date, cur);
  }
  return [...byDay.values()].sort((a, b) => a.t - b.t);
}

/** The coin panes' values by UTC day: daily CVD and delta (OKX spot takers), funding (mean of the day's rates, restated per 8 hours), open interest, ETF net flow. Pure. */
export function coinPaneRows(v: PaneInput | null | undefined): Map<string, { cvd?: number; delta?: number; funding?: number; oi?: number; etf?: number }> {
  const out = new Map<string, { cvd?: number; delta?: number; funding?: number; oi?: number; etf?: number }>();
  const at = (d: string) => {
    const cur = out.get(d) ?? {};
    out.set(d, cur);
    return cur;
  };
  const h = v?.history.data;
  if (h) {
    let run = 0;
    for (const b of h.days) {
      run += b.buy - b.sell;
      const r = at(okxDay(b.t));
      r.delta = b.buy - b.sell;
      r.cvd = run;
    }
    for (const o of h.oi) at(okxDay(o.t)).oi = o.oiUsd;
    // Restated per 8 hours (the pane's unit) from the perpetual's own funding interval: OKX charges some every 4 or 1 hours.
    const every = fundingIntervalHours(h.funding);
    const f = new Map<string, number[]>();
    for (const x of every ? h.funding : []) {
      const d = new Date(x.t).toISOString().slice(0, 10);
      f.set(d, [...(f.get(d) ?? []), fundingPer8h(x.rate, every!)]);
    }
    for (const [d, xs] of f) at(d).funding = xs.reduce((s, x) => s + x, 0) / xs.length;
  }
  for (const d of v?.etf?.data?.days ?? []) at(d.date).etf = d.net;
  return out;
}
