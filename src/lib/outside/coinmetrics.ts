// Coin Metrics Community API (community-api.coinmetrics.io; sources2 round 2, 2026-12-19; research/sources2.md row 1).
// Keyless; "available to the community under the Creative Commons license" (CC BY-NC 4.0: credit, non-commercial; this
// site is personal and non-commercial); limit 10 requests per 6 seconds per address. This reader asks once a day.
//
// What it adds to the Crypto tab, for bitcoin and ether, one value a UTC day:
//   - coins sent to and taken off exchanges (USD), and the coins held on exchanges: coins leaving exchanges is the
//     usual on-chain sign of holders keeping them; coins arriving is the usual sign of coins readied for sale;
//   - MVRV: market value over realised value (what every coin was last moved at), so 1.0 means the price is at the
//     holders' average cost;
//   - active addresses and transactions (use of the network).
// Exchange figures rest on Coin Metrics' own labels of exchange addresses, which it revises: past days can change, so
// the as-of store keeps each value with the time it was read (vintages), and a model may use only what was known then.
// Context only: no score uses these until a registered test does. Pure: no requests here.

export const CM_HOST = "community-api.coinmetrics.io";
export const CM_PAGE = "https://coinmetrics.io/community-network-data/";
export const CM_CREDIT = "Data: Coin Metrics Community Data (coinmetrics.io), licensed CC BY-NC 4.0.";
export const CM_SOURCE = "Coin Metrics Community";
export const CM_ASSETS = ["btc", "eth"] as const;
export type CmAsset = (typeof CM_ASSETS)[number];

/** The metrics read, Coin Metrics' own names, and the row field each fills. */
export const CM_METRICS = {
  CapMVRVCur: "mvrv",
  FlowInExUSD: "inUsd",
  FlowOutExUSD: "outUsd",
  SplyExNtv: "exSupply",
  SplyCur: "supply",
  AdrActCnt: "active",
  TxCnt: "tx",
  CapMrktCurUSD: "cap",
} as const;
export type CmField = (typeof CM_METRICS)[keyof typeof CM_METRICS];
export type CmDay = { asset: "BTC" | "ETH"; day: string } & Record<CmField, number | null>;

/** Days kept in the copy (and asked for on a read). 2 assets x 400 days = 800 rows, under one page of 1,000. */
export const CM_KEEP_DAYS = 400;

const DAY = 86_400_000;
export function cmUrl(now: number, days: number = CM_KEEP_DAYS): string {
  const start = new Date(now - days * DAY).toISOString().slice(0, 10);
  const q = new URLSearchParams({ assets: CM_ASSETS.join(","), metrics: Object.keys(CM_METRICS).join(","), frequency: "1d", start_time: start, page_size: "1000" });
  return `https://${CM_HOST}/v4/timeseries/asset-metrics?${q.toString()}`;
}

const num = (x: unknown): number | null => {
  const n = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(n) ? n : null;
};

/** One answer page: its rows, and the next page's address when there is one. Pure. */
export function parseCmPage(json: unknown): { rows: CmDay[]; next: string | null } {
  const o = json as { data?: unknown; next_page_url?: unknown } | null;
  const out: CmDay[] = [];
  for (const r of Array.isArray(o?.data) ? (o!.data as Array<Record<string, unknown>>) : []) {
    const asset = typeof r?.asset === "string" ? r.asset.toUpperCase() : "";
    const day = typeof r?.time === "string" ? r.time.slice(0, 10) : "";
    if ((asset !== "BTC" && asset !== "ETH") || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const row = { asset, day } as CmDay;
    for (const [metric, field] of Object.entries(CM_METRICS)) row[field as CmField] = num(r[metric]);
    out.push(row);
  }
  const next = typeof o?.next_page_url === "string" && o.next_page_url ? o.next_page_url : null;
  return { rows: out, next };
}

/** Rows oldest first per asset, one per asset and day (a later copy of a day replaces an earlier one). Pure. */
export function mergeCm(...lists: CmDay[][]): CmDay[] {
  const m = new Map<string, CmDay>();
  for (const l of lists) for (const r of l) m.set(`${r.asset}|${r.day}`, r);
  return [...m.values()].sort((a, b) => (a.asset === b.asset ? a.day.localeCompare(b.day) : a.asset.localeCompare(b.asset)));
}

export type CmSummary = {
  asset: "BTC" | "ETH";
  day: string;
  mvrv: number | null;
  /** MVRV a month (30 days) before. */
  mvrvMonthAgo: number | null;
  /** Net USD taken OFF exchanges (outflow minus inflow) over the last 7 and 30 days; positive = more left than arrived. */
  netOff7: number | null;
  netOff30: number | null;
  /** Coins held on exchanges now, and its change over 30 days as a share of the coins held then. */
  exSupply: number | null;
  exSupplyShare: number | null;
  exSupplyChange30: number | null;
  /** Active addresses, the 7-day average against the 7 days a month before. */
  active7: number | null;
  activeChange: number | null;
  days: number;
};

const sumOf = (xs: Array<number | null>): number | null => (xs.length && xs.every((x) => x != null) ? (xs as number[]).reduce((a, b) => a + b, 0) : null);
const meanOf = (xs: Array<number | null>): number | null => {
  const ok = xs.filter((x): x is number => x != null);
  return ok.length >= Math.ceil(xs.length * 0.7) && ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
};

/** The figures the panel shows for one asset, from its newest day back. Null when the asset has no row. Pure. */
export function summarizeCm(rows: readonly CmDay[], asset: "BTC" | "ETH"): CmSummary | null {
  const list = rows.filter((r) => r.asset === asset).sort((a, b) => a.day.localeCompare(b.day));
  if (!list.length) return null;
  // The newest day can be partial while Coin Metrics finishes it (exchange flows arrive last): use the newest day
  // whose flows are both in, else the newest day.
  let i = list.length - 1;
  while (i > 0 && (list[i].inUsd == null || list[i].outUsd == null)) i--;
  const last = list[i];
  const back = (n: number) => list.slice(Math.max(0, i - n + 1), i + 1);
  const net = (n: number) => {
    const w = back(n);
    return w.length === n ? sumOf(w.map((r) => (r.outUsd != null && r.inUsd != null ? r.outUsd - r.inUsd : null))) : null;
  };
  const monthAgo = i >= 30 ? list[i - 30] : null;
  const a7 = meanOf(back(7).map((r) => r.active));
  const prior = i >= 36 ? meanOf(list.slice(i - 36, i - 29).map((r) => r.active)) : null;
  return {
    asset, day: last.day, mvrv: last.mvrv, mvrvMonthAgo: monthAgo?.mvrv ?? null,
    netOff7: net(7), netOff30: net(30),
    exSupply: last.exSupply,
    exSupplyShare: last.exSupply != null && last.supply ? last.exSupply / last.supply : null,
    exSupplyChange30: last.exSupply != null && monthAgo?.exSupply ? last.exSupply / monthAgo.exSupply - 1 : null,
    active7: a7, activeChange: a7 != null && prior ? a7 / prior - 1 : null,
    days: list.length,
  };
}

/** The as-of rows for the store: one per asset, day and metric with a value. series "coinmetrics:<Metric>". Pure. */
export function cmAsOfRows(rows: readonly CmDay[]): Array<{ series: string; id: string; asOf: string; value: number }> {
  const out: Array<{ series: string; id: string; asOf: string; value: number }> = [];
  for (const r of rows) {
    for (const [metric, field] of Object.entries(CM_METRICS)) {
      const v = r[field as CmField];
      if (v != null) out.push({ series: `coinmetrics:${metric}`, id: r.asset, asOf: `${r.day}T00:00:00.000Z`, value: v });
    }
  }
  return out;
}

/** One plain line on MVRV, describing where the figure sits; no call to buy or sell. Pure. */
export function mvrvWords(mvrv: number | null): string {
  if (mvrv == null) return "not available";
  if (mvrv < 1) return "below 1: the price is under what holders paid on average";
  if (mvrv < 1.5) return "near 1: the price is close to holders' average cost";
  if (mvrv < 3) return "above holders' average cost";
  return "3 or more: far above holders' average cost";
}
