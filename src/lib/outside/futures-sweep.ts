// Free-data sweep, Futures tab (2026-12-06): managed-money (hedge fund and CTA) positions in eight commodity futures
// from the CFTC's Disaggregated Commitments of Traders report, futures only (publicreporting.cftc.gov dataset
// 72hh-3qpy, no key). The site already reads the Legacy report from the same host, one market at a time, for fund
// holdings (cftc.ts); this asks the Disaggregated report for eight markets in one request, about a year of weeks.
// Shape confirmed with one live request on 2026-12-05 (rows: report_date_as_yyyy_mm_dd "2026-12-01T00:00:00.000",
// cftc_contract_market_code, market_and_exchange_names, open_interest_all, m_money_positions_long_all,
// m_money_positions_short_all, prod_merc_positions_long, prod_merc_positions_short, all numbers as strings).
// CFTC data is public. Pure: no request here. Context only; not used in any score.

import { num } from "./feed-parse.ts";
import { CFTC_DISAGGREGATED_DATASET } from "./cftc.ts";

export const MM_PAGE = "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm";
export const MM_MARKETS = [
  { code: "067651", plain: "Crude oil (WTI)" },
  { code: "023651", plain: "Natural gas" },
  { code: "088691", plain: "Gold" },
  { code: "084691", plain: "Silver" },
  { code: "085692", plain: "Copper" },
  { code: "002602", plain: "Corn" },
  { code: "005602", plain: "Soybeans" },
  { code: "001602", plain: "Wheat (soft red winter)" },
] as const;

/** One request for every market's weekly rows since `from` (YYYY-MM-DD), newest first. */
export function managedMoneyUrl(from: string): string {
  const codes = MM_MARKETS.map((m) => `'${m.code}'`).join(",");
  const p = new URLSearchParams({
    $select: "report_date_as_yyyy_mm_dd,cftc_contract_market_code,market_and_exchange_names,open_interest_all,m_money_positions_long_all,m_money_positions_short_all,prod_merc_positions_long,prod_merc_positions_short",
    $where: `report_date_as_yyyy_mm_dd>='${from}' AND cftc_contract_market_code in(${codes})`,
    $order: "report_date_as_yyyy_mm_dd DESC",
    $limit: "1000",
  });
  return `https://publicreporting.cftc.gov/resource/${CFTC_DISAGGREGATED_DATASET}.json?${p.toString()}`;
}

export type MmRow = {
  code: string;
  plain: string;
  date: string;
  /** Managed money long minus short, contracts. */
  net: number;
  /** Net as a share of all open interest (0.12 = 12%). */
  netShare: number | null;
  /** Change in net on the previous week's report, contracts. */
  change: number | null;
  /** Where this week's net sits in the range of the weeks read (0 = lowest, 1 = highest). */
  inRange: number | null;
  weeks: number;
  /** Producers and merchants long minus short, contracts (commercial hedgers). */
  producerNet: number | null;
};

/** Each market's newest managed-money net, its weekly change and its place in the year's range. Pure. */
export function parseManagedMoney(json: unknown): { date: string; rows: MmRow[] } | null {
  if (!Array.isArray(json)) return null;
  const by = new Map<string, Array<{ date: string; net: number; oi: number | null; prod: number | null }>>();
  for (const r of json as Array<Record<string, unknown>>) {
    const code = typeof r?.cftc_contract_market_code === "string" ? r.cftc_contract_market_code.trim() : "";
    const d = typeof r?.report_date_as_yyyy_mm_dd === "string" ? r.report_date_as_yyyy_mm_dd.slice(0, 10) : "";
    const l = num(r?.m_money_positions_long_all);
    const s = num(r?.m_money_positions_short_all);
    if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(d) || l == null || s == null) continue;
    const pl = num(r?.prod_merc_positions_long);
    const ps = num(r?.prod_merc_positions_short);
    by.set(code, [...(by.get(code) ?? []), { date: d, net: l - s, oi: num(r?.open_interest_all), prod: pl != null && ps != null ? pl - ps : null }]);
  }
  const rows: MmRow[] = [];
  for (const m of MM_MARKETS) {
    const xs = (by.get(m.code) ?? []).sort((a, b) => b.date.localeCompare(a.date));
    if (!xs.length) continue;
    const [a, b] = xs;
    const lo = Math.min(...xs.map((x) => x.net));
    const hi = Math.max(...xs.map((x) => x.net));
    rows.push({
      code: m.code,
      plain: m.plain,
      date: a.date,
      net: a.net,
      netShare: a.oi ? Math.round((a.net / a.oi) * 1000) / 1000 : null,
      change: b ? a.net - b.net : null,
      inRange: hi > lo ? Math.round(((a.net - lo) / (hi - lo)) * 100) / 100 : null,
      weeks: xs.length,
      producerNet: a.prod,
    });
  }
  if (!rows.length) return null;
  return { date: rows.map((r) => r.date).sort().reverse()[0], rows };
}
