// src22: the CFTC's weekly count of who holds currency, coin and US interest-rate futures (Traders in Financial
// Futures, futures only; publicreporting.cftc.gov dataset gpe5-46if, no key, public domain), pure part.
// Register 2026-12-30-src22-futures-positions-history-feed. In no chance, rule, test or word on the site.
//
// Published. The report carries no time of its own, but the CFTC's service stamps every row. From the week of
// 2022-09-13 on, that stamp is the publication: Friday 15:30 New York in a normal week, up to seven weeks late after
// the shutdown of autumn 2025. Everything older was loaded in one go that September, so its moment is not known:
// publishedAt is null, and a study may count such a week no sooner than seven days after its date, and later in a shutdown (knownFrom).
export const COT_HOST = "publicreporting.cftc.gov";
export const COT_KEY = "feed:src22-cftc-history";
export const COT_SOURCE = "US Commodity Futures Trading Commission, Traders in Financial Futures";
export const COT_START = "2006-06-13";
export const COT_PAGE = 5000;
/** The bulk load's last day: a stamp up to here says nothing about publication. */
export const BULK_LOADED_BY = Date.parse("2022-09-14T00:00:00Z");

export type CotKind = "currency" | "coin" | "rates";
/** coins: how many coins one contract holds, for coin open interest on US-regulated exchanges. */
export const COT_MARKETS: ReadonlyArray<{ code: string; name: string; kind: CotKind; coin?: string; coins?: number }> = [
  { code: "099741", name: "Euro", kind: "currency" }, { code: "097741", name: "Japanese yen", kind: "currency" }, { code: "096742", name: "British pound", kind: "currency" },
  { code: "090741", name: "Canadian dollar", kind: "currency" }, { code: "232741", name: "Australian dollar", kind: "currency" }, { code: "095741", name: "Mexican peso", kind: "currency" },
  { code: "092741", name: "Swiss franc", kind: "currency" }, { code: "112741", name: "New Zealand dollar", kind: "currency" }, { code: "102741", name: "Brazilian real", kind: "currency" },
  { code: "122741", name: "South African rand", kind: "currency" }, { code: "098662", name: "US dollar index", kind: "currency" },
  { code: "133741", name: "Bitcoin (CME)", kind: "coin", coin: "BTC", coins: 5 }, { code: "133742", name: "Micro bitcoin (CME)", kind: "coin", coin: "BTC", coins: 0.1 },
  { code: "133LM1", name: "Nano bitcoin (Coinbase)", kind: "coin", coin: "BTC", coins: 0.01 }, { code: "133LM4", name: "Nano bitcoin perp style (Coinbase)", kind: "coin", coin: "BTC", coins: 0.01 },
  { code: "146021", name: "Ether (CME)", kind: "coin", coin: "ETH", coins: 50 }, { code: "146022", name: "Micro ether (CME)", kind: "coin", coin: "ETH", coins: 0.1 },
  { code: "146LM1", name: "Nano ether (Coinbase)", kind: "coin", coin: "ETH", coins: 0.1 }, { code: "146LM3", name: "Nano ether perp style (Coinbase)", kind: "coin", coin: "ETH", coins: 0.1 },
  { code: "177741", name: "Solana (CME)", kind: "coin", coin: "SOL", coins: 500 }, { code: "176740", name: "XRP (CME)", kind: "coin", coin: "XRP", coins: 50_000 },
  { code: "042601", name: "2-year Treasury note", kind: "rates" }, { code: "044601", name: "5-year Treasury note", kind: "rates" }, { code: "043602", name: "10-year Treasury note", kind: "rates" },
  { code: "043607", name: "Ultra 10-year note", kind: "rates" }, { code: "020601", name: "Treasury bond", kind: "rates" }, { code: "020604", name: "Ultra Treasury bond", kind: "rates" },
  { code: "045601", name: "Fed funds", kind: "rates" }, { code: "134741", name: "3-month SOFR", kind: "rates" },
];
const CODES = new Set(COT_MARKETS.map((m) => m.code));

const COLS = { openInterest: "open_interest_all", dealerLong: "dealer_positions_long_all", dealerShort: "dealer_positions_short_all", managerLong: "asset_mgr_positions_long", managerShort: "asset_mgr_positions_short", fundLong: "lev_money_positions_long", fundShort: "lev_money_positions_short" } as const;
export const COT_FIGURES = Object.keys(COLS) as Array<keyof typeof COLS>;

/** One page, oldest week first, from a week on. */
export function cotUrl(from: string, limit: number = COT_PAGE): string {
  const p = new URLSearchParams({
    $select: [":created_at", ":updated_at", "report_date_as_yyyy_mm_dd", "cftc_contract_market_code", ...Object.values(COLS)].join(","),
    $where: `report_date_as_yyyy_mm_dd>='${from}' AND cftc_contract_market_code in(${COT_MARKETS.map((m) => `'${m.code}'`).join(",")})`,
    $order: "report_date_as_yyyy_mm_dd,cftc_contract_market_code", $limit: String(limit),
  });
  return `https://${COT_HOST}/resource/gpe5-46if.json?${p.toString()}`;
}

export type CotWeek = { code: string; day: string; publishedAt: string | null } & Record<keyof typeof COLS, number>;
const count = (x: unknown): number | null => { const n = typeof x === "string" && x.trim() ? Number(x) : typeof x === "number" ? x : NaN; return Number.isInteger(n) && n >= 0 ? n : null; };
/** The page's weeks. A row with any figure missing is left out and counted, never filled. */
export function parseCot(json: unknown): { rows: CotWeek[]; left: number } | null {
  if (!Array.isArray(json)) return null;
  const rows: CotWeek[] = [];
  let left = 0;
  for (const r of json as Array<Record<string, unknown>>) {
    const code = String(r?.cftc_contract_market_code ?? "").trim(), day = String(r?.report_date_as_yyyy_mm_dd ?? "").slice(0, 10);
    const figures = Object.fromEntries(COT_FIGURES.map((k) => [k, count(r?.[COLS[k]])]));
    const stamps = [Date.parse(String(r?.[":created_at"] ?? "")), Date.parse(String(r?.[":updated_at"] ?? ""))];
    if (!CODES.has(code) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Object.values(figures).some((x) => x == null) || stamps.some((t) => !Number.isFinite(t))) { left++; continue; }
    // The later stamp: a row corrected since it was created is known, as it reads now, only from the correction.
    const t = Math.max(...stamps);
    rows.push({ code, day, publishedAt: t > BULK_LOADED_BY ? new Date(t).toISOString() : null, ...(figures as Record<keyof typeof COLS, number>) });
  }
  return { rows, left };
}
/**
 * strat3: weeks older than the service's own stamps that came out late because the government was shut. The CFTC gave out the
 * first late report of 2013 on October 25 and was back on time on November 8; after its report of 2018-12-21 the next up-to-date one
 * came on 2019-03-08. [first week, last week, the day by which all of them were out]
 */
export const SHUT = [["2013-10-01", "2013-10-29", "2013-11-09"], ["2018-12-24", "2019-03-05", "2019-03-09"]] as const;
/** The first moment a week may be used: its publication, or, where that is not known, seven days after its date, and later for the weeks of a shutdown. */
export function knownFrom(w: Pick<CotWeek, "day" | "publishedAt">): number {
  if (w.publishedAt) return Date.parse(w.publishedAt);
  const late = SHUT.find(([a, b]) => w.day >= a && w.day <= b);
  return late ? Date.parse(`${late[2]}T00:00:00Z`) : Date.parse(`${w.day}T00:00:00Z`) + 7 * 86400_000;
}

/** Null when the rows may be kept; else why not. */
export function badCot(rows: readonly CotWeek[]): string | null {
  if (!rows.length) return "no week in the answer";
  if (new Set(rows.map((r) => `${r.code}|${r.day}`)).size !== rows.length) return "a market counted twice in one week";
  const early = rows.find((r) => r.publishedAt != null && Date.parse(r.publishedAt) < Date.parse(`${r.day}T20:00:00Z`));
  if (early) return `${early.code} of ${early.day} published before it was counted`;
  const over = rows.find((r) => Math.max(r.dealerLong + r.managerLong + r.fundLong, r.dealerShort + r.managerShort + r.fundShort) > r.openInterest);
  return over ? `more held than open in ${over.code} on ${over.day}` : null;
}
/** Coins held open on US-regulated exchanges in one week, or null when no contract of that coin is in the rows. */
export function coinsOpen(rows: readonly CotWeek[], coin: string, day: string): number | null {
  const of = new Map(COT_MARKETS.filter((m) => m.coin === coin).map((m) => [m.code, m.coins as number]));
  const xs = rows.filter((r) => r.day === day && of.has(r.code));
  return xs.length ? xs.reduce((a, r) => a + r.openInterest * (of.get(r.code) as number), 0) : null;
}
