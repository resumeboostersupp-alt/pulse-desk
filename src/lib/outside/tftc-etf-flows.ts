// Daily money in and out of the US spot Bitcoin funds from The Commoner Bitcoin ETF Tracker by TFTC
// (tftc.io/bitcoin-etf-flows/data.json, one JSON file from 2024-01-11, about 200 KB). Licensed CC BY 4.0: the page
// must show the attribution line below. The bare tftc.io host answers a 308 to www.tftc.io, so the www host is read.
// Context only: flows are reported after the US close and no chance is given.

export const TFTC_DATA_URL = "https://www.tftc.io/bitcoin-etf-flows/data.json";
export const TFTC_PAGE = "https://www.tftc.io/bitcoin-etf-flows";
export const TFTC_ATTRIBUTION = "The Commoner Bitcoin ETF Tracker by TFTC, tftc.io/bitcoin-etf-flows, licensed CC BY 4.0 (creativecommons.org/licenses/by/4.0).";

export type EtfDay = { date: string; net: number; assets: number | null; btc: number | null; funds: Array<{ fund: string; usd: number }> };
export type EtfFlows = {
  updatedThrough: string | null;
  /** Newest first, up to 30 days. */
  days: EtfDay[];
  sum5: number | null;
  sum20: number | null;
  /** Total since launch (2024-01-11). */
  sinceLaunch: number | null;
  attribution: string;
};

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x)) ? Number(x) : null);

/** Every day of the tracker's file as [day, money in less money out], oldest first (sent5: the store keeps a longer past than the 30 days below). Pure. */
export function tftcNets(json: unknown): Array<[string, number]> {
  const days = (json as { days?: unknown } | null)?.days;
  if (!Array.isArray(days)) return [];
  return (days as Array<Record<string, unknown> | null>).flatMap((d): Array<[string, number]> => {
    const net = num(d?.netFlowUsd) ?? num(d?.vendorNetFlowUsd);
    return d && typeof d.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && net != null ? [[d.date, Math.round(net)]] : [];
  }).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** The tracker's data.json. Null when it has no days. Pure. */
export function parseTftc(json: unknown): EtfFlows | null {
  const o = json as { days?: unknown; updatedThrough?: unknown; attribution?: unknown } | null;
  if (!o || !Array.isArray(o.days)) return null;
  const all: EtfDay[] = [];
  for (const d of o.days as Array<Record<string, unknown>>) {
    const date = typeof d?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : null;
    const net = num(d?.netFlowUsd) ?? num(d?.vendorNetFlowUsd);
    if (!date || net == null) continue;
    const per = d.perEtfUsd && typeof d.perEtfUsd === "object" ? (d.perEtfUsd as Record<string, unknown>) : {};
    const funds = Object.entries(per)
      .map(([fund, v]) => ({ fund, usd: num(v) }))
      .filter((f): f is { fund: string; usd: number } => f.usd != null && f.usd !== 0)
      .sort((a, b) => Math.abs(b.usd) - Math.abs(a.usd));
    all.push({ date, net, assets: num(d.totalNetAssetsUsd), btc: num(d.btcCloseUsd), funds });
  }
  if (!all.length) return null;
  all.sort((a, b) => b.date.localeCompare(a.date));
  const sum = (n: number) => (all.length >= n ? all.slice(0, n).reduce((s, d) => s + d.net, 0) : null);
  return {
    updatedThrough: typeof o.updatedThrough === "string" ? o.updatedThrough : all[0].date,
    days: all.slice(0, 30),
    sum5: sum(5),
    sum20: sum(20),
    sinceLaunch: all.reduce((s, d) => s + d.net, 0),
    attribution: TFTC_ATTRIBUTION,
  };
}
