// Free-data sweep, Currencies tab (2026-12-06). Two official exchange-rate sources, pure (no request here):
//
//  - Federal Reserve Board H.10 weekly release (www.federalreserve.gov/releases/h10/current/, no key; the site reads
//    the FOMC calendar from the same host): noon buying rates in New York for the week, and the Fed's nominal Broad,
//    AFE (advanced economies) and EME (emerging economies) dollar indexes, Jan 2006 = 100. Published Mondays for the
//    week before. Shape confirmed with one live request on 2026-12-05: a <div class="dates">Release Date: ...</div>
//    and a table.statistics whose header row holds the five dates ("Nov. 23") and whose rows are <th>COUNTRY</th>
//    <td>CURRENCY</td> and five <td>s, "ND" for no data, a leading * marking dollars per unit. Fed data: public.
//  - Treasury reporting rates of exchange (api.fiscaldata.treasury.gov, no key): the quarterly rates federal agencies
//    must use, per country-currency. Shape confirmed live on 2026-12-05 ({ data: [ { record_date,
//    country_currency_desc, exchange_rate, effective_date } ] }). Free without restriction.
//
// Context only; not used in any score.

import { num } from "./feed-parse.ts";

export const H10_URL = "https://www.federalreserve.gov/releases/h10/current/default.htm";
export const H10_PAGE = H10_URL;
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export type H10Row = { name: string; currency: string; perUsd: boolean; values: Array<number | null>; latest: number | null; first: number | null; change: number | null };
export type H10View = { release: string; dates: string[]; indexes: H10Row[]; rates: H10Row[] };

const clean = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const pad = (n: number) => String(n).padStart(2, "0");

/** The H.10 page: the five days' rates and the dollar indexes. Null when the table is not found. Pure. */
export function parseH10(html: unknown): H10View | null {
  if (typeof html !== "string") return null;
  const rel = /Release Date:\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/.exec(html);
  const tStart = html.indexOf('class="statistics"');
  if (!rel || tStart < 0) return null;
  const relMonth = MONTH_NAMES.indexOf(rel[1].toLowerCase()) + 1;
  const relYear = Number(rel[3]);
  if (relMonth < 1) return null;
  const release = `${relYear}-${pad(relMonth)}-${pad(Number(rel[2]))}`;
  const table = html.slice(tStart, html.indexOf("</table>", tStart) > 0 ? html.indexOf("</table>", tStart) : undefined);
  const head = /<thead>([\s\S]*?)<\/thead>/.exec(table)?.[1] ?? "";
  const dates: string[] = [];
  for (const m of head.matchAll(/<th[^>]*>\s*([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2})\s*<\/th>/g)) {
    const mo = MONTHS[m[1].toLowerCase()];
    if (!mo) continue;
    dates.push(`${mo > relMonth ? relYear - 1 : relYear}-${pad(mo)}-${pad(Number(m[2]))}`);
  }
  if (!dates.length) return null;
  const indexes: H10Row[] = [];
  const rates: H10Row[] = [];
  for (const m of table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const th = /<th[^>]*>([\s\S]*?)<\/th>/.exec(m[1]);
    const tds = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => clean(x[1]));
    if (!th || tds.length !== dates.length + 1) continue;
    let name = clean(th[1]);
    const perUsd = !name.startsWith("*");
    name = name.replace(/^\*/, "").trim();
    const isIndex = /^\d\)\s*/.test(name);
    name = name.replace(/^\d\)\s*/, "");
    const values = tds.slice(1).map((v) => (v === "ND" ? null : num(v)));
    const have = values.filter((v): v is number => v != null);
    const latest = have.length ? have[have.length - 1] : null;
    const first = have.length ? have[0] : null;
    const change = latest != null && first != null && first !== 0 ? Math.round((latest / first - 1) * 10000) / 100 : null;
    (isIndex ? indexes : rates).push({ name, currency: tds[0], perUsd: isIndex ? true : perUsd, values, latest, first, change });
  }
  if (!indexes.length && !rates.length) return null;
  return { release, dates, indexes, rates };
}

// ---------------------------------------------------------------- Treasury reporting rates of exchange

export const TREASURY_FX_PAGE = "https://fiscaldata.treasury.gov/datasets/treasury-reporting-rates-exchange/treasury-reporting-rates-of-exchange";
export const TREASURY_FX_CURRENCIES = [
  "Euro Zone-Euro",
  "Japan-Yen",
  "United Kingdom-Pound",
  "Canada-Dollar",
  "China-Renminbi",
  "Mexico-Peso",
  "Switzerland-Franc",
  "India-Rupee",
  "Brazil-Real",
] as const;

/** The chosen currencies' rates since `from` (YYYY-MM-DD), newest first. */
export function treasuryFxUrl(from: string): string {
  const list = TREASURY_FX_CURRENCIES.join(",").replace(/ /g, "%20");
  return (
    "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/rates_of_exchange" +
    `?fields=record_date,country_currency_desc,exchange_rate,effective_date&filter=country_currency_desc:in:(${list}),record_date:gte:${from}` +
    "&sort=-record_date&page%5Bsize%5D=200"
  );
}

export type TreasuryFxRow = { currency: string; date: string; rate: number; prevDate: string | null; prev: number | null; change: number | null };
export type TreasuryFxView = { date: string; rows: TreasuryFxRow[] };

/** Each currency's newest quarterly rate (units per dollar) and the quarter before. Pure. */
export function parseTreasuryFx(json: unknown): TreasuryFxView | null {
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return null;
  const by = new Map<string, Array<{ date: string; rate: number }>>();
  for (const r of data as Array<Record<string, unknown>>) {
    const c = typeof r?.country_currency_desc === "string" ? r.country_currency_desc : "";
    const d = typeof r?.record_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.record_date) ? r.record_date : "";
    const v = num(r?.exchange_rate);
    if (!c || !d || v == null || v <= 0) continue;
    by.set(c, [...(by.get(c) ?? []), { date: d, rate: v }]);
  }
  const rows: TreasuryFxRow[] = [];
  for (const c of TREASURY_FX_CURRENCIES) {
    const xs = (by.get(c) ?? []).sort((a, b) => b.date.localeCompare(a.date));
    if (!xs.length) continue;
    const [a, b] = xs;
    rows.push({ currency: c.replace("-", ": "), date: a.date, rate: a.rate, prevDate: b?.date ?? null, prev: b?.rate ?? null, change: b ? Math.round((a.rate / b.rate - 1) * 10000) / 100 : null });
  }
  if (!rows.length) return null;
  return { date: rows.map((r) => r.date).sort().reverse()[0], rows };
}
