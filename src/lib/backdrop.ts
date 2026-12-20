// The "Backdrop" lines (owner 2026-12-07, "upgrade each info with each stock picker and asset as well"): what the
// site's kept outside feeds say around one asset (its own page) or around the whole market (the strip at the top of
// every picker page). Pure: it turns the kept copies into labelled lines; backdrop.server.ts reads the copies.
//
// Every line carries its source, a link and the as-of date of its figure; a figure the site has not got reads "–" and
// says why. CONTEXT ONLY: nothing here changes a pick, a rank, a score, a flag or a size, and none of it has been
// tested on this site as a sign of where a price goes.
//
// Not read, and why: the IMF World Economic Outlook (growth and inflation forecasts by country) — www.imf.org refused
// the site's first DataMapper request on 2026-12-07 and is not asked again; the OECD's own figures stand in where they
// exist (leading indicator, consumer prices). Policy rates are shown only where the collector keeps a copy (US from
// the New York Fed; Switzerland, Norway, Sweden and Australia from their central banks).
import type { FeedView } from "./feed-cache.server.ts";
import type { NyfedMoney, FedBoard } from "./fed-money.server.ts";
import type { PolicyRateView } from "./macro-markets.server.ts";
import type { CurveSpreads } from "./macro-markets.ts";
import type { RealYields } from "./outside/commodity-supply.ts";
import { FACTORS, factorReturns, FRENCH_PAGE, type FactorId, type FrenchStore } from "./outside/french-factors.ts";
import { H41_PAGE, NYFED_RATES_PAGE, NYFED_RRP_PAGE, NYFED_SOMA_PAGE, changeOver } from "./outside/fed-money.ts";
import { OECD_CLI_PAGE, OECD_CPI_PAGE, monthLabel, type CliRow, type LatestRow, type OecdMacro } from "./outside/oecd.ts";
import { JODI_PAGE, type JodiOil } from "./outside/jodi.ts";
import { PORTWATCH_PAGE, type PortWatchView } from "./outside/portwatch.ts";
import { FUTURES_GROUP, TREASURY_YIELDS } from "./market-lists.ts";
import { TILT_MIN_DAYS, TILT_WINDOW, UNTESTED_LINE, tiltWords, type TiltRow } from "./factor-tilt.ts";
import { fmtSignedPct } from "../components/ui/format.ts";

export type BackdropItem = { label: string; value: string; detail: string; source: string; url: string; asOf: string | null };

/** The kept copies the lines are built from; any of them may be missing. */
export type BackdropStores = {
  nyfed?: FeedView<NyfedMoney> | null;
  board?: FeedView<FedBoard> | null;
  french?: FeedView<FrenchStore> | null;
  oecd?: FeedView<OecdMacro> | null;
  jodi?: FeedView<JodiOil> | null;
  portwatch?: FeedView<PortWatchView> | null;
  curve?: FeedView<CurveSpreads> | null;
  realYields?: FeedView<RealYields> | null;
  rates?: Partial<Record<string, FeedView<PolicyRateView> | null>>;
};

export const NYFED_SOURCE = "New York Fed Markets API";
export const FRB_SOURCE = "Federal Reserve Board (H.4.1)";
export const FRENCH_SOURCE = "Kenneth R. French data library";
export const OECD_SOURCE = "OECD (SDMX API)";
export const JODI_SOURCE = "JODI-Oil World Database";
export const PORTWATCH_SOURCE = "IMF PortWatch";
export const TSY_SOURCE = "US Treasury (daily par yield curve)";
export const TSY_PAGE = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve";
export const REAL_SOURCE = "US Treasury (daily real yield curve)";
export const REAL_PAGE = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_real_yield_curve";
export const IMF_NOT_READ = "The IMF's World Economic Outlook is not read: www.imf.org refused the site's request on 2026-12-07, so it is not asked again and no other host is used for the same figures.";

const DASH = "–";
const pct = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? DASH : `${x.toFixed(d)}%`);
const signedPct = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, DASH);
const bn = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? DASH : x >= 1000 ? `$${(x / 1000).toFixed(2)} trillion` : `$${x.toFixed(1)} billion`);
const signedBn = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? DASH : `${x >= 0 ? "+" : "−"}$${Math.abs(x).toFixed(1)} billion`);
const missing = (v: FeedView<unknown> | null | undefined, source: string) => v?.note ?? (v ? `${source} has nothing on record yet.` : `${source} could not be read from the store just now.`);

// ---------------------------------------------------------------- money markets (New York Fed, Board)

export function effrItem(s: BackdropStores): BackdropItem {
  const e = s.nyfed?.data?.rates?.EFFR;
  const last = e?.[e.length - 1];
  return {
    label: "Fed funds rate (EFFR)",
    value: pct(last?.r),
    detail: last ? (last.lo != null && last.hi != null ? `The Fed's target range is ${last.lo.toFixed(2)}–${last.hi.toFixed(2)}%.` : "The overnight rate banks lend reserves at.") : missing(s.nyfed, NYFED_SOURCE),
    source: NYFED_SOURCE,
    url: NYFED_RATES_PAGE,
    asOf: last?.d ?? null,
  };
}

export function sofrItem(s: BackdropStores): BackdropItem {
  const x = s.nyfed?.data?.rates?.SOFR;
  const last = x?.[x.length - 1];
  const wk = changeOver(x, (p) => p.r, 7);
  return {
    label: "SOFR",
    value: pct(last?.r),
    detail: last ? `Overnight secured (repo) rate${wk?.diff != null ? `; ${wk.diff >= 0 ? "up" : "down"} ${Math.abs(Math.round(wk.diff * 100))} basis points on the week` : ""}.` : missing(s.nyfed, NYFED_SOURCE),
    source: NYFED_SOURCE,
    url: NYFED_RATES_PAGE,
    asOf: last?.d ?? null,
  };
}

export function rrpItem(s: BackdropStores): BackdropItem {
  const x = s.nyfed?.data?.rp?.rrp;
  const last = x?.[x.length - 1];
  const wk = changeOver(x, (p) => p.bn, 7);
  return {
    label: "Overnight reverse repo (RRP)",
    value: bn(last?.bn),
    detail: last ? `Cash money funds park at the Fed overnight${wk?.diff != null ? `; ${signedBn(wk.diff)} on the week` : ""}.` : missing(s.nyfed, NYFED_SOURCE),
    source: NYFED_SOURCE,
    url: NYFED_RRP_PAGE,
    asOf: last?.d ?? null,
  };
}

export function somaItem(s: BackdropStores): BackdropItem {
  const x = s.nyfed?.data?.soma;
  const last = x?.[x.length - 1];
  const wk = changeOver(x, (p) => p.total, 7);
  return {
    label: "Fed's securities holdings (SOMA)",
    value: bn(last?.total),
    detail: last ? `Treasuries and mortgage bonds the Fed holds${wk?.diff != null ? `; ${signedBn(wk.diff)} on the week` : ""}.` : missing(s.nyfed, NYFED_SOURCE),
    source: NYFED_SOURCE,
    url: NYFED_SOMA_PAGE,
    asOf: last?.d ?? null,
  };
}

export function reservesItem(s: BackdropStores): BackdropItem {
  const x = s.board?.data?.h41;
  const wk = changeOver(x, (w) => w.reserves, 7);
  const last = x?.filter((w) => w.reserves != null).pop();
  return {
    label: "Bank reserves at the Fed (H.4.1)",
    value: bn(wk?.now),
    detail: last ? `Wednesday level${wk?.diff != null ? `; ${signedBn(wk.diff)} on the week` : ""}.` : missing(s.board, FRB_SOURCE),
    source: FRB_SOURCE,
    url: H41_PAGE,
    asOf: last?.d ?? null,
  };
}

export function tenYearItem(s: BackdropStores): BackdropItem {
  const c = s.curve?.data;
  return {
    label: "10-year Treasury yield",
    value: pct(c?.y10),
    detail: c ? `10-year less 2-year: ${c.s2s10 == null ? DASH : `${c.s2s10 >= 0 ? "+" : "−"}${Math.abs(c.s2s10).toFixed(2)} points`}.` : missing(s.curve, TSY_SOURCE),
    source: TSY_SOURCE,
    url: TSY_PAGE,
    asOf: c?.date ?? null,
  };
}

export function realYieldItem(s: BackdropStores): BackdropItem {
  const r = s.realYields?.data;
  return {
    label: "10-year real yield (TIPS)",
    value: pct(r?.y10),
    detail: r ? `A month earlier ${pct(r.y10MonthAgo)}; the year's range ${pct(r.y10YearLo)} to ${pct(r.y10YearHi)}. Gold has often moved against real yields, but that link broke from 2022.` : missing(s.realYields, REAL_SOURCE),
    source: REAL_SOURCE,
    url: REAL_PAGE,
    asOf: r?.date ?? null,
  };
}

// ---------------------------------------------------------------- OECD

const AREA_NAME: Record<string, string> = { USA: "United States", CAN: "Canada", GBR: "United Kingdom", DEU: "Germany", FRA: "France", ITA: "Italy", JPN: "Japan", CHN: "China", IND: "India" };

export function cliItem(s: BackdropStores, area: string, note = ""): BackdropItem {
  const row: CliRow | undefined = s.oecd?.data?.cli.find((r) => r.area === area);
  const name = AREA_NAME[area] ?? area;
  const dir = row?.ch3 == null ? null : row.ch3 > 0.005 ? "rising" : row.ch3 < -0.005 ? "falling" : "flat";
  return {
    label: `${name} leading indicator (OECD)`,
    value: row ? row.level.toFixed(2) : DASH,
    detail: row
      ? `${row.level >= 100 ? "Above" : "Below"} its long-run trend (100) and ${dir ?? "with no 3-month change on record"} over 3 months${row.ch3 != null ? ` (${row.ch3 >= 0 ? "+" : "−"}${Math.abs(row.ch3).toFixed(2)})` : ""}.${note}`
      : `${s.oecd?.data ? `The OECD's leading-indicator table has no ${name} line.` : missing(s.oecd, OECD_SOURCE)}${note}`,
    source: OECD_SOURCE,
    url: OECD_CLI_PAGE,
    asOf: row?.period ?? null,
  };
}

export function cpiItem(s: BackdropStores, area: string, note = ""): BackdropItem {
  const row: LatestRow | undefined = s.oecd?.data?.cpi.find((r) => r.area === area);
  const name = AREA_NAME[area] ?? area;
  return {
    label: `${name} consumer prices on the year (OECD)`,
    value: row ? `${row.value.toFixed(1)}%` : DASH,
    detail: row ? `${row.prev != null ? `The month before: ${row.prev.toFixed(1)}%. ` : ""}${row.yearAgo != null ? `A year earlier: ${row.yearAgo.toFixed(1)}%.` : ""}${note}` : `${s.oecd?.data ? `The OECD's price table has no ${name} line.` : missing(s.oecd, OECD_SOURCE)}${note}`,
    source: OECD_SOURCE,
    url: OECD_CPI_PAGE,
    asOf: row?.period ?? null,
  };
}

// ---------------------------------------------------------------- oil (JODI, PortWatch)

export function jodiItems(s: BackdropStores): BackdropItem[] {
  const v = s.jodi?.data;
  const one = (id: "stocks" | "production", label: string, unit: (x: number) => string): BackdropItem => {
    const r = v?.series.find((x) => x.id === id)?.reporters ?? null;
    return {
      label,
      value: r ? unit(r.total) : DASH,
      detail: r ? `${r.change >= 0 ? "Up" : "Down"} ${unit(Math.abs(r.change))} on ${monthLabel(r.prevMonth)}, summed over the ${r.economies} economies that reported both months.` : v ? "No month most economies have reported yet." : missing(s.jodi, JODI_SOURCE),
      source: JODI_SOURCE,
      url: JODI_PAGE,
      asOf: r?.month ?? null,
    };
  };
  return [
    one("stocks", "Crude oil stocks (JODI reporters)", (x) => `${(x / 1000).toFixed(0)} million barrels`),
    one("production", "Crude oil production (JODI reporters)", (x) => `${(x / 1000).toFixed(1)} million barrels a day`),
  ];
}

export function oilStocksStripItem(s: BackdropStores): BackdropItem {
  const it = jodiItems(s)[0];
  const r = s.jodi?.data?.series.find((x) => x.id === "stocks")?.reporters ?? null;
  return { ...it, label: "Oil stocks (JODI)", value: r ? `${r.change >= 0 ? "rising" : "falling"}` : DASH, detail: r ? `${it.value} at the end of ${monthLabel(r.month)}. ${it.detail}` : it.detail };
}

const PORTS = ["chokepoint6", "chokepoint4", "chokepoint1", "chokepoint5"];
export function portwatchItems(s: BackdropStores): BackdropItem[] {
  const v = s.portwatch?.data;
  if (!v) return [{ label: "Oil chokepoints (PortWatch)", value: DASH, detail: missing(s.portwatch, PORTWATCH_SOURCE), source: PORTWATCH_SOURCE, url: PORTWATCH_PAGE, asOf: null }];
  return PORTS.map((id) => v.points.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p).map((p) => ({
    label: `${p.name} transits`,
    value: `${p.ships.toFixed(0)} ships a day`,
    detail: `Seven-day average to ${p.to}${p.tankers != null ? `, ${p.tankers.toFixed(0)} of them tankers` : ""}${p.vsYear != null ? `; ${signedPct(p.vsYear, 0)} on a year earlier` : ""}. ${p.note[0].toUpperCase()}${p.note.slice(1)}.`,
    source: PORTWATCH_SOURCE,
    url: PORTWATCH_PAGE,
    asOf: p.to,
  }));
}

// ---------------------------------------------------------------- Fama-French

const FACTOR_SHORT: Record<FactorId, string> = { "Mkt-RF": "Market", SMB: "Size", HML: "Value", RMW: "Profitability", CMA: "Investment", Mom: "Momentum" };

/** Each factor's last full month (the monthly file) and last 12 months, from the kept files. */
export function factorItems(s: BackdropStores, ids: FactorId[] = ["Mkt-RF", "SMB", "HML", "Mom"], twelve = true): BackdropItem[] {
  const store = s.french?.data ?? null;
  const fr = factorReturns(store);
  const lastMonth = store?.monthly?.[store.monthly.length - 1] ?? null;
  return ids.map((id) => {
    const f = FACTORS.find((x) => x.id === id)!;
    const m = lastMonth?.[id];
    const line = fr?.lines.find((l) => l.id === id);
    const tw = line?.twelveMonths;
    return {
      label: `${FACTOR_SHORT[id]} factor (${f.label.toLowerCase()})`,
      value: lastMonth && m != null ? `${signedPct(m)} in ${monthLabel(lastMonth.d)}` : DASH,
      detail: store ? `${twelve ? `Last 12 months${fr?.twelveFrom ? ` (from ${monthLabel(fr.twelveFrom)})` : ""}: ${signedPct(tw)}. ` : ""}${f.plain} The library runs one to two months behind.` : missing(s.french, FRENCH_SOURCE),
      source: FRENCH_SOURCE,
      url: FRENCH_PAGE,
      asOf: lastMonth?.d ?? fr?.asOfDay ?? null,
    };
  });
}

/** A stock's or fund's own tilt (from the regression), as lines. Null tilt: one "–" line saying why. */
export function tiltItems(row: TiltRow | null, factorsTo: string | null, why: string | null): BackdropItem[] {
  const base = { source: FRENCH_SOURCE, url: FRENCH_PAGE };
  if (!row) {
    return [{ ...base, label: "Factor tilt", value: DASH, detail: why ?? `Fewer than ${TILT_MIN_DAYS} of its daily returns line up with the factor files, so no tilt is worked out.`, asOf: factorsTo }];
  }
  const [mkt, smb, hml, rmw, cma, mom] = row.b;
  const sg = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(2)}`;
  const window = `${row.n} trading days, ${row.from} to ${row.to}`;
  return [
    { ...base, label: "Factor tilt, in plain words", value: `R² ${row.r2.toFixed(2)}`, detail: `${tiltWords(row)} The factors line up with ${Math.round(row.r2 * 100)}% of its daily moves over ${window}.`, asOf: row.to },
    { ...base, label: "Market beta", value: mkt.toFixed(2), detail: "Its daily move for each 1% the whole US market moves over cash.", asOf: row.to },
    { ...base, label: "Size (small less big)", value: sg(smb), detail: "Above zero: moves with small companies; below: with large ones.", asOf: row.to },
    { ...base, label: "Value (cheap less dear)", value: sg(hml), detail: "Above zero: moves with cheap-on-book companies; below: with growth companies.", asOf: row.to },
    { ...base, label: "Momentum (recent winners less losers)", value: sg(mom), detail: "Above zero: moves with the past year's winners.", asOf: row.to },
    ...(rmw != null ? [{ ...base, label: "Profitability (profitable less unprofitable)", value: sg(rmw), detail: "Above zero: moves with high-profit companies.", asOf: row.to }] : []),
    ...(cma != null ? [{ ...base, label: "Investment (cautious less aggressive)", value: sg(cma), detail: "Above zero: moves with companies growing their assets slowly.", asOf: row.to }] : []),
    { ...base, label: "Regression window", value: `${row.n} days`, detail: `${window}: its daily return regressed on the six daily factors with a constant (the last ${TILT_WINDOW} days that line up, at least ${TILT_MIN_DAYS}).`, asOf: row.to },
  ];
}

// ---------------------------------------------------------------- policy rates and currencies

/** OECD area for a currency (null: the OECD reader has no line for it). The euro uses Germany, its largest economy. */
export const CCY_AREA: Record<string, { area: string; note: string } | undefined> = {
  USD: { area: "USA", note: "" },
  CAD: { area: "CAN", note: "" },
  GBP: { area: "GBR", note: "" },
  EUR: { area: "DEU", note: " Germany stands in for the euro area: the OECD reader keeps no euro-area line." },
  JPY: { area: "JPN", note: "" },
  CNY: { area: "CHN", note: "" },
  CNH: { area: "CHN", note: " China's figures, for the offshore yuan." },
  INR: { area: "IND", note: "" },
};

const RATE_CCY = ["USD", "CHF", "NOK", "SEK", "AUD"];

export function policyRateItem(s: BackdropStores, ccy: string): BackdropItem {
  if (ccy === "USD") {
    const e = effrItem(s);
    return { ...e, label: "US policy rate (fed funds, EFFR)" };
  }
  const v = s.rates?.[ccy];
  const d = v?.data;
  if (!RATE_CCY.includes(ccy)) {
    return { label: `${ccy} policy rate`, value: DASH, detail: `The site's collector keeps no copy of this central bank's rate, so none is shown.`, source: "not kept by the site", url: "", asOf: null };
  }
  return {
    label: `${ccy} policy rate${d ? ` (${d.bank})` : ""}`,
    value: pct(d?.rate),
    detail: d ? `${d.label[0].toUpperCase()}${d.label.slice(1)}${d.lo != null && d.hi != null ? `, ${d.lo.toFixed(2)}–${d.hi.toFixed(2)}%` : ""}.` : missing(v, `The ${ccy} rate reader`),
    source: d?.bank ?? `${ccy} central bank`,
    url: d?.page ?? OECD_CLI_PAGE,
    asOf: d?.date ?? null,
  };
}

/** A currency pair's two sides from the site's id: "EURUSD" → EUR, USD; "USDJPY" → USD, JPY; "DXY" → USD. */
export function pairSides(id: string, symbol = ""): string[] {
  const s = id.toUpperCase().replace(/=X$/, "");
  if (s === "DXY" || s === "DX-Y.NYB") return ["USD"];
  if (/^[A-Z]{6}$/.test(s)) return [s.slice(0, 3), s.slice(3)];
  if (/^[A-Z]{3}$/.test(s)) return ["USD", s];
  const sym = symbol.toUpperCase();
  if (/^[A-Z]{3}$/.test(sym)) return ["USD", sym];
  return [];
}

export function currencyItems(s: BackdropStores, id: string, symbol = ""): BackdropItem[] {
  const out: BackdropItem[] = [];
  for (const ccy of pairSides(id, symbol)) {
    const m = CCY_AREA[ccy];
    if (m) out.push(cliItem(s, m.area, m.note), cpiItem(s, m.area, m.note));
    else out.push({ label: `${ccy} economy (OECD)`, value: DASH, detail: `The OECD reader keeps no leading-indicator or price line for this currency's economy.`, source: OECD_SOURCE, url: OECD_CLI_PAGE, asOf: null });
    out.push(policyRateItem(s, ccy));
  }
  if (out.length) out.push({ label: "Growth and inflation forecasts (IMF WEO)", value: DASH, detail: IMF_NOT_READ, source: "IMF World Economic Outlook", url: "https://www.imf.org/external/datamapper/", asOf: null });
  return out;
}

// ---------------------------------------------------------------- by kind

const ENERGY_OIL = new Set(["CL=F", "BZ=F", "RB=F", "HO=F", "QM=F", "MCL=F"]);
const GOLD = new Set(["GC=F", "MGC=F"]);
const SILVER = new Set(["SI=F", "SIL=F", "SIC=F"]);
const JAPAN_INDEX = new Set(["NKD=F", "NIY=F"]);

/** What a future is, for the backdrop: crude and products, gold, silver, rates, US index, Japan index, or other. */
export function futuresKind(symbol: string): "oil" | "gold" | "silver" | "rates" | "us-index" | "japan-index" | "other" {
  const s = symbol.toUpperCase();
  if (ENERGY_OIL.has(s)) return "oil";
  if (GOLD.has(s)) return "gold";
  if (SILVER.has(s)) return "silver";
  if (FUTURES_GROUP[s] === "Interest rates" || TREASURY_YIELDS.some((t) => t.id === s)) return "rates";
  if (JAPAN_INDEX.has(s)) return "japan-index";
  if (FUTURES_GROUP[s] === "Stock indexes" || s === "^GSPC" || s === "^DJI" || s === "^IXIC" || s === "^RUT") return "us-index";
  return "other";
}

/** The spot metal the Pyth feed prices for a gold or silver future (the site's own ids), or null. */
export function spotFor(symbol: string): string | null {
  const k = futuresKind(symbol);
  return k === "gold" ? "XAUUSD=X" : k === "silver" ? "XAGUSD=X" : null;
}

/**
 * The backdrop lines for one asset (server part; the live Pyth lines are drawn on the page). `tilt` is the stock's own
 * regression (stocks and funds only), `tiltWhy` says why there is none.
 */
export function assetBackdrop(kind: string, symbol: string, id: string, s: BackdropStores, tilt: TiltRow | null = null, tiltWhy: string | null = null): BackdropItem[] {
  if (kind === "equity" || kind === "fund") {
    const store = s.french?.data;
    const to = store?.daily?.[store.daily.length - 1]?.d ?? null;
    return [...tiltItems(tilt, to, tiltWhy), ...factorItems(s, ["Mkt-RF", "SMB", "HML", "Mom", "RMW", "CMA"])];
  }
  if (kind === "fx") return currencyItems(s, id, symbol);
  if (kind === "crypto") return [rrpItem(s), somaItem(s), reservesItem(s)];
  if (kind === "futures") {
    switch (futuresKind(symbol)) {
      case "oil":
        return [...jodiItems(s), ...portwatchItems(s)];
      case "gold":
      case "silver":
        return [realYieldItem(s)];
      case "rates":
        return [sofrItem(s), effrItem(s), rrpItem(s)];
      case "us-index":
        return [cliItem(s, "USA"), ...factorItems(s, ["Mkt-RF"])];
      case "japan-index":
        return [cliItem(s, "JPN")];
      default:
        return [];
    }
  }
  return [];
}

/** The "Backdrop today" strip at the top of every picker page. */
export function stripBackdrop(s: BackdropStores): BackdropItem[] {
  return [effrItem(s), sofrItem(s), tenYearItem(s), rrpItem(s), cliItem(s, "USA"), oilStocksStripItem(s), ...factorItems(s, ["Mkt-RF", "SMB", "HML", "Mom"], false)];
}

export const BACKDROP_NOTE = `Context from the site's kept outside feeds, each with its source and date. ${UNTESTED_LINE}`;

// ---------------------------------------------------------------- live lines (drawn on the page from the price stream)

/** A streamed price as the page holds it: the price, its own time (ms) and the feed it came from. */
export type LiveTick = { price: number; asOf: number; source: string };

export const PYTH_SOURCE = "Pyth Pro (live stream)";
export const PYTH_PAGE = "https://www.pyth.network/price-feeds";
/** The spot backup's page (sources3: Gold-API while Pyth Pro sends no spot metal). */
export const SPOT_BACKUP_PAGE = "https://gold-api.com";
const pythSpot = (t: LiveTick): boolean => t.source === "pyth" || t.source === PYTH_SOURCE;
const COINBASE_PAGE = "https://exchange.coinbase.com/";
const priceText = (x: number) => (x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : x >= 1 ? x.toFixed(x >= 100 ? 2 : 4) : x.toPrecision(4));
const timeText = (ms: number) => new Date(ms).toISOString();
/** Two ticks this far apart in time are not compared. */
export const LIVE_PAIR_MS = 120_000;

/**
 * The live lines: the Pyth price and its time when Pyth carries the symbol; for a coin, Pyth against Coinbase (gap in
 * percent, when both ticked within two minutes of each other); for a gold or silver future, the future against
 * Pyth's spot metal (the basis). A line with no live figure reads "–".
 */
export function liveItems(a: { kind: string; symbol: string; pythCarries: boolean; pyth: LiveTick | null; venue: LiveTick | null; spot: LiveTick | null; spotName: string | null; future: number | null }): BackdropItem[] {
  const out: BackdropItem[] = [];
  if (a.pythCarries) {
    out.push({ label: "Pyth live price", value: a.pyth ? priceText(a.pyth.price) : DASH, detail: a.pyth ? "The same instrument from Pyth Pro's stream." : "No Pyth tick for this one since the page opened: Pyth sends a price only while the instrument trades, so outside its hours this stays –.", source: PYTH_SOURCE, url: PYTH_PAGE, asOf: a.pyth ? timeText(a.pyth.asOf) : null });
  }
  if (a.kind === "crypto" && a.pythCarries) {
    const both = a.pyth && a.venue && Math.abs(a.pyth.asOf - a.venue.asOf) <= LIVE_PAIR_MS;
    const gap = both ? a.pyth!.price / a.venue!.price - 1 : null;
    out.push({ label: "Pyth against Coinbase", value: gap == null ? DASH : `${gap >= 0 ? "+" : "−"}${Math.abs(gap * 100).toFixed(3)}%`, detail: gap == null ? "Shown when both feeds have ticked within two minutes of each other." : `Pyth ${priceText(a.pyth!.price)}, Coinbase ${priceText(a.venue!.price)}.`, source: `${PYTH_SOURCE}; Coinbase`, url: COINBASE_PAGE, asOf: both ? timeText(Math.max(a.pyth!.asOf, a.venue!.asOf)) : null });
  }
  if (a.spotName) {
    const basis = a.spot && a.future != null && a.future > 0 ? a.future - a.spot.price : null;
    out.push({ label: `Future against spot ${a.spotName} (basis)`, value: basis == null ? DASH : `${basis >= 0 ? "+" : "−"}${Math.abs(basis).toFixed(2)} (${basis >= 0 ? "+" : "−"}${Math.abs((basis / a.spot!.price) * 100).toFixed(2)}%)`, detail: basis == null ? `Waiting for a spot ${a.spotName} price (Pyth's stream, or Gold-API's while Pyth sends none).` : `Future ${priceText(a.future!)}, spot ${priceText(a.spot!.price)} (${pythSpot(a.spot!) ? "Pyth" : a.spot!.source}). A future usually sits above spot by the cost of carrying the metal to delivery.`, source: a.spot && !pythSpot(a.spot) ? a.spot.source : PYTH_SOURCE, url: a.spot && !pythSpot(a.spot) ? SPOT_BACKUP_PAGE : PYTH_PAGE, asOf: a.spot ? timeText(a.spot.asOf) : null });
  }
  return out;
}
