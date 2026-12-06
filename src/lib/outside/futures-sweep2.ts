// Free-data sweep 2 (2026-12-06), Futures, Currencies and Options tabs. Pure parser, no request here.
//
// CFTC Traders in Financial Futures (TFF), futures only (publicreporting.cftc.gov/resource/gpe5-46if.json, no key;
// the site already reads the Legacy and Disaggregated reports on this host). Financial futures split into dealers,
// asset managers and leveraged funds. One request returns a year of weekly rows for the fifteen markets below, only
// the columns used (about 330 KB). Market codes and the row shape confirmed with one live request on 2026-12-05.
// CFTC data is public. Weekly, positions as of Tuesday, out on Friday.
// Context only; not used in any score.

import { num } from "./feed-parse.ts";

export type TffGroup = "equity" | "rates" | "vol" | "crypto" | "fx";
export const TFF_MARKETS: Array<{ code: string; plain: string; group: TffGroup }> = [
  { code: "13874A", plain: "S&P 500 (E-mini)", group: "equity" },
  { code: "209742", plain: "Nasdaq 100 (E-mini)", group: "equity" },
  { code: "239742", plain: "Russell 2000 (E-mini)", group: "equity" },
  { code: "1170E1", plain: "VIX futures", group: "vol" },
  { code: "042601", plain: "2-year Treasury note", group: "rates" },
  { code: "043602", plain: "10-year Treasury note", group: "rates" },
  { code: "020601", plain: "Treasury bond", group: "rates" },
  { code: "133741", plain: "Bitcoin (CME)", group: "crypto" },
  { code: "099741", plain: "Euro", group: "fx" },
  { code: "097741", plain: "Japanese yen", group: "fx" },
  { code: "096742", plain: "British pound", group: "fx" },
  { code: "090741", plain: "Canadian dollar", group: "fx" },
  { code: "232741", plain: "Australian dollar", group: "fx" },
  { code: "095741", plain: "Mexican peso", group: "fx" },
  { code: "092741", plain: "Swiss franc", group: "fx" },
];
export const TFF_PAGE = "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm";

const COLS = [
  "report_date_as_yyyy_mm_dd",
  "cftc_contract_market_code",
  "market_and_exchange_names",
  "open_interest_all",
  "dealer_positions_long_all",
  "dealer_positions_short_all",
  "asset_mgr_positions_long",
  "asset_mgr_positions_short",
  "lev_money_positions_long",
  "lev_money_positions_short",
];

/** A year of weekly TFF rows for every market above, from `from` (YYYY-MM-DD). */
export function tffUrl(from: string): string {
  const params = new URLSearchParams({
    $select: COLS.join(","),
    $where: `report_date_as_yyyy_mm_dd >= '${from}' AND cftc_contract_market_code in(${TFF_MARKETS.map((m) => `'${m.code}'`).join(",")})`,
    $order: "report_date_as_yyyy_mm_dd DESC",
    $limit: "2000",
  });
  return `https://publicreporting.cftc.gov/resource/gpe5-46if.json?${params.toString()}`;
}

export type TffRow = {
  code: string;
  plain: string;
  group: TffGroup;
  date: string;
  openInterest: number;
  levNet: number;
  levChange: number | null;
  /** Leveraged funds' net as a share of open interest. */
  levShare: number | null;
  /** Where leveraged funds' net sits in its range over the year: 0 = most short, 1 = most long. */
  levInRange: number | null;
  assetMgrNet: number;
  assetMgrChange: number | null;
  assetMgrInRange: number | null;
  dealerNet: number;
};
export type TffView = { date: string; rows: TffRow[] };

/** The newest week per market, with week change and place in the year's range. Null when nothing parses. Pure. */
export function parseTff(json: unknown): TffView | null {
  if (!Array.isArray(json)) return null;
  type W = { date: string; oi: number; lev: number; am: number; dl: number };
  const by = new Map<string, W[]>();
  for (const r of json as Array<Record<string, unknown>>) {
    const code = typeof r.cftc_contract_market_code === "string" ? r.cftc_contract_market_code : null;
    const date = typeof r.report_date_as_yyyy_mm_dd === "string" ? r.report_date_as_yyyy_mm_dd.slice(0, 10) : null;
    const oi = num(r.open_interest_all);
    const ll = num(r.lev_money_positions_long), ls = num(r.lev_money_positions_short);
    const al = num(r.asset_mgr_positions_long), as = num(r.asset_mgr_positions_short);
    const dl = num(r.dealer_positions_long_all), ds = num(r.dealer_positions_short_all);
    if (!code || !date || oi == null || ll == null || ls == null || al == null || as == null) continue;
    const list = by.get(code) ?? [];
    list.push({ date, oi, lev: ll - ls, am: al - as, dl: (dl ?? 0) - (ds ?? 0) });
    by.set(code, list);
  }
  const place = (xs: number[], x: number) => {
    const lo = Math.min(...xs), hi = Math.max(...xs);
    return hi > lo ? Math.round(((x - lo) / (hi - lo)) * 100) / 100 : null;
  };
  const rows: TffRow[] = [];
  for (const m of TFF_MARKETS) {
    const ws = (by.get(m.code) ?? []).sort((a, b) => b.date.localeCompare(a.date));
    if (!ws.length) continue;
    const [now, prev] = ws;
    rows.push({
      code: m.code,
      plain: m.plain,
      group: m.group,
      date: now.date,
      openInterest: now.oi,
      levNet: now.lev,
      levChange: prev ? now.lev - prev.lev : null,
      levShare: now.oi > 0 ? Math.round((now.lev / now.oi) * 1000) / 1000 : null,
      levInRange: ws.length >= 10 ? place(ws.map((w) => w.lev), now.lev) : null,
      assetMgrNet: now.am,
      assetMgrChange: prev ? now.am - prev.am : null,
      assetMgrInRange: ws.length >= 10 ? place(ws.map((w) => w.am), now.am) : null,
      dealerNet: now.dl,
    });
  }
  if (!rows.length) return null;
  return { date: rows.map((r) => r.date).sort().pop()!, rows };
}
