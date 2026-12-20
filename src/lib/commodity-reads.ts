// Plain-words supply-and-demand facts and reads for each Commodities card (2026-12-06). Pure: no imports at load time
// except types, so the page and the tests share it. Every line is a description of published figures with its date
// and source; none of it is a forecast, and none has been tested here as a signal. The page labels all of it
// "Untested — shown as context, not used in any score." Missing figures are "–".
import type { CommodityDef, CotRead, Curve, Season, SpreadStat } from "./outside/commodities.ts";
import type { BalanceSheet, GasStorage, MeatSheet, RealYields, WeeklyStat } from "./outside/commodity-supply.ts";
import type { Changes } from "./tab-extras.ts";

export const DASH = "–";
const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const fmt = (x: number | null | undefined, d = 1) => (ok(x) ? x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : DASH);
// A figure that rounds to zero carries no sign ("0.0%", never "−0.0%"; math audit 3).
const signed = (x: number | null | undefined, d = 1, unit = "") => {
  if (!ok(x)) return DASH;
  const t = Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return `${Number(t.replace(/,/g, "")) === 0 ? "" : x > 0 ? "+" : "−"}${t}${unit}`;
};
export const pctText = (x: number | null | undefined, d = 1) => (ok(x) ? signed(x * 100, d, "%") : DASH);
const shortDay = (iso: string | null | undefined) => {
  if (!iso) return DASH;
  const t = Date.parse(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : DASH;
};

/** One supply-and-demand figure: what it is, the number, how it compares, and where and when it comes from. */
export type Fact = { label: string; value: string; compare: string; source: string; date: string };

export type ReadInputs = {
  changes: Changes | null;
  curve: Curve | null;
  cot: CotRead | null;
  seasons: Season[] | null;
  petroleum: Partial<Record<"crude" | "gasoline" | "distillate" | "cushing" | "refinery", WeeklyStat>> | null;
  gas: GasStorage | null;
  sheets: BalanceSheet[] | null;
  meats: MeatSheet[] | null;
  wasdeReport: string | null;
  realYields: RealYields | null;
  spreads: SpreadStat[] | null;
  drought: { date: string; d1: number; monthAgoD1: number | null } | null;
  nino: { week: string; n34: number } | null;
  now: number;
};

const EIA = "EIA weekly";
const WASDE = "USDA WASDE";

function stockFact(label: string, s: WeeklyStat | undefined, unit: "kb" | "%"): Fact | null {
  if (!s) return null;
  if (unit === "%") {
    return {
      label,
      value: `${fmt(s.value, 1)}%`,
      compare: `${signed(s.vsAvg5, 1, " pts")} vs the ${s.years5} average for the week (${fmt(s.avg5, 1)}%); ${signed(s.weekChange, 1, " pts")} on the week; a year ago ${fmt(s.yearAgo, 1)}%`,
      source: EIA,
      date: shortDay(s.date),
    };
  }
  const m = (x: number | null | undefined) => (ok(x) ? x / 1000 : null);
  // commodities4: a copy with no five-year or year-ago figures (the Macro tab's kept copy of EIA's API) says so once
  // instead of a row of dashes.
  const five = ok(s.avg5) ? `${pctText(s.vsAvg5)} vs the ${s.years5} average for the week (${fmt(m(s.avg5), 1)} M; range ${fmt(m(s.min5), 1)}–${fmt(m(s.max5), 1)}); ` : "";
  const year = ok(s.yearAgo) ? `; ${pctText(s.vsYear)} vs a year ago` : "";
  return {
    label,
    value: `${fmt(m(s.value), 1)} M bbl`,
    compare: `${five}${signed(m(s.weekChange), 2, " M")} on the week${year}${five || year ? "" : " (no five-year or year-ago figures in this copy)"}`,
    source: EIA,
    date: shortDay(s.date),
  };
}

const latestCol = (b: BalanceSheet) => b.cols[b.cols.length - 1];
const prevMonthCol = (b: BalanceSheet) => (b.cols.length >= 4 ? b.cols[b.cols.length - 2] : null);
const lastYearCol = (b: BalanceSheet) => (b.cols.length >= 4 ? b.cols[b.cols.length - 3] : null);

function balanceFacts(b: BalanceSheet | undefined, report: string | null): Fact[] {
  if (!b) return [];
  const cur = latestCol(b);
  const prev = prevMonthCol(b);
  const ly = lastYearCol(b);
  const d = report ?? DASH;
  const big = b.unit.startsWith("million 480") ? 2 : 0;
  const out: Fact[] = [
    {
      label: `US ending stocks, ${cur.label}`,
      value: `${fmt(cur.endingStocks, big)} ${b.unit}`,
      compare: `${prev && ok(prev.endingStocks) && ok(cur.endingStocks) ? `${signed(cur.endingStocks - prev.endingStocks, big)} from last month's projection; ` : ""}${ly ? `${ly.label}: ${fmt(ly.endingStocks, big)}` : ""}`,
      source: WASDE,
      date: d,
    },
    {
      label: "Stocks-to-use",
      value: ok(cur.stocksToUse) ? `${fmt(cur.stocksToUse * 100, 1)}%` : DASH,
      compare: `${ly && ok(ly.stocksToUse) ? `${ly.label}: ${fmt(ly.stocksToUse * 100, 1)}%` : ""}${prev && ok(prev.stocksToUse) ? `; last month ${fmt(prev.stocksToUse * 100, 1)}%` : ""}`,
      source: WASDE,
      date: d,
    },
    {
      label: "US production",
      value: `${fmt(cur.production, big)} ${b.unit}`,
      compare: `${ly && ok(ly.production) && ok(cur.production) && ly.production ? `${pctText(cur.production / ly.production - 1)} vs ${ly.label}` : ""}${ok(cur.yield) ? `; yield ${fmt(cur.yield, 1)}` : ""}`,
      source: WASDE,
      date: d,
    },
  ];
  if (ok(cur.exports)) out.push({ label: "US exports", value: `${fmt(cur.exports, big)} ${b.unit}`, compare: ly && ok(ly.exports) && ly.exports ? `${pctText(cur.exports / ly.exports - 1)} vs ${ly.label}` : "", source: WASDE, date: d });
  return out;
}

function meatFacts(m: MeatSheet | undefined, name: string, report: string | null): Fact[] {
  if (!m) return [];
  const out: Fact[] = [];
  for (let i = 1; i < m.years.length; i++) {
    const y = m.years[i];
    const before = m.years[i - 1];
    out.push({
      label: `US ${name} production, ${y.label}`,
      value: `${fmt(y.production, 0)} M lb`,
      compare: `${ok(y.production) && ok(before.production) && before.production ? `${pctText(y.production / before.production - 1)} vs ${before.label}` : ""}${ok(y.priorProduction) && ok(y.production) ? (y.production === y.priorProduction ? "; unchanged from last month's projection" : `; ${signed(y.production - y.priorProduction, 0, " M lb")} from last month's projection`) : ""}; exports ${fmt(y.exports, 0)} M lb; per person ${fmt(y.perCapita, 1)} lb`,
      source: WASDE,
      date: report ?? DASH,
    });
  }
  return out;
}

function spreadFact(s: SpreadStat | undefined): Fact | null {
  if (!s) return null;
  return {
    label: s.name,
    value: s.unit.startsWith("$ ") ? `$${fmt(s.value, 2)} ${s.unit.slice(2)}` : s.unit === "ratio" ? fmt(s.value, 3) : `${fmt(s.value, 2)} ${s.unit}`,
    compare: `52-week range ${fmt(s.lo52, 2)}–${fmt(s.hi52, 2)}${ok(s.avg52) ? `, average ${fmt(s.avg52, 2)}` : ""}; a year ago ${fmt(s.yearAgo, 2)}`,
    source: "Yahoo front months",
    date: shortDay(s.date),
  };
}

/** The supply-and-demand figures for one card, most specific first. */
export function supplyFacts(def: CommodityDef, x: ReadInputs): Fact[] {
  const p = x.petroleum ?? {};
  const sp = (id: SpreadStat["id"]) => x.spreads?.find((s) => s.id === id);
  const sheet = (id: BalanceSheet["id"]) => x.sheets?.find((s) => s.id === id);
  const out: Array<Fact | null> = [];
  switch (def.supply) {
    case "crude":
      out.push(stockFact("US commercial crude stocks", p.crude, "kb"), stockFact("Cushing, Oklahoma stocks", p.cushing, "kb"), stockFact("US refinery utilisation", p.refinery, "%"), spreadFact(sp("crack")));
      break;
    case "gasoline":
      out.push(stockFact("US gasoline stocks", p.gasoline, "kb"), stockFact("US refinery utilisation", p.refinery, "%"), spreadFact(sp("crack")));
      break;
    case "distillate":
      out.push(stockFact("US distillate stocks", p.distillate, "kb"), stockFact("US refinery utilisation", p.refinery, "%"), spreadFact(sp("crack")));
      break;
    case "natgas": {
      const g = x.gas?.total;
      if (g)
        out.push({
          label: "Working gas in storage, Lower 48",
          value: `${fmt(g.value, 0)} Bcf`,
          compare: `${pctText(g.vsAvg5)} vs the 5-year average (${fmt(g.avg5, 0)} Bcf${x.gas?.avgYears ? `, ${x.gas.avgYears}` : ""}); ${signed(g.netChange, 0, " Bcf")} on the week; ${pctText(g.vsYear)} vs a year ago`,
          source: "EIA storage report",
          date: shortDay(x.gas?.week),
        });
      break;
    }
    case "gold":
    case "silver": {
      const r = x.realYields;
      if (def.supply === "gold" && r && ok(r.y10))
        out.push({
          label: "10-year real Treasury yield (TIPS)",
          value: `${fmt(r.y10, 2)}%`,
          compare: `${ok(r.y10MonthAgo) ? `${signed(r.y10 - r.y10MonthAgo, 2, " pts")} over a month` : ""}${ok(r.y10YearLo) ? `; year range ${fmt(r.y10YearLo, 2)}–${fmt(r.y10YearHi, 2)}%` : ""}`,
          source: "US Treasury",
          date: shortDay(r.date),
        });
      out.push(spreadFact(sp("goldSilver")));
      break;
    }
    case "corn":
      out.push(...balanceFacts(sheet("corn"), x.wasdeReport), spreadFact(sp("soyCorn")));
      break;
    case "soybeans":
      out.push(...balanceFacts(sheet("soybeans"), x.wasdeReport), spreadFact(sp("crush")));
      break;
    case "wheat":
      out.push(...balanceFacts(sheet("wheat"), x.wasdeReport));
      break;
    case "cotton":
      out.push(...balanceFacts(sheet("cotton"), x.wasdeReport));
      break;
    case "sugar":
      // The US sugar sheet is a protected domestic market; the No. 11 contract is world raw sugar. Shown as US context.
      out.push(...balanceFacts(sheet("sugar"), x.wasdeReport));
      break;
    case "beef":
      out.push(...meatFacts(x.meats?.find((m) => m.id === "beef"), "beef", x.wasdeReport));
      break;
    case "pork":
      out.push(...meatFacts(x.meats?.find((m) => m.id === "pork"), "pork", x.wasdeReport));
      break;
    default:
      break;
  }
  if ((def.supply === "corn" || def.supply === "soybeans" || def.supply === "wheat" || def.supply === "beef") && x.drought)
    out.push({ label: "Lower 48 in drought (D1 or worse)", value: `${fmt(x.drought.d1, 1)}%`, compare: ok(x.drought.monthAgoD1) ? `${signed(x.drought.d1 - x.drought.monthAgoD1, 1, " pts")} over four weeks (whole country, not only crop areas)` : "whole country, not only crop areas", source: "US Drought Monitor", date: shortDay(x.drought.date) });
  if ((def.supply === "corn" || def.supply === "soybeans" || def.supply === "wheat" || def.supply === "soft" || def.supply === "sugar") && x.nino)
    out.push({ label: "Niño 3.4 sea-surface anomaly", value: `${signed(x.nino.n34, 1, " °C")}`, compare: x.nino.n34 >= 0.5 ? "El Niño side" : x.nino.n34 <= -0.5 ? "La Niña side" : "neutral band (−0.5 to +0.5)", source: "NOAA CPC", date: shortDay(x.nino.week) });
  return out.filter((f): f is Fact => f != null);
}

/** Why a card has no supply figures, when it has none. */
export function noSupplyNote(def: CommodityDef): string {
  if (def.supply === "metal") return "No free exchange-warehouse stock figures are read: COMEX and NYMEX stock reports sit on a host this site does not use. Positioning and the curve are below.";
  if (def.supply === "other") return "No free supply figures are read for this market (USDA's rice, oats and dairy tables are on usda.gov, which refuses this site's reader; lumber has no free public stock series). Positioning and the curve are below.";
  if (def.supply === "soft") return "No free balance sheet is read for this market yet (USDA's world coffee, cocoa and citrus tables come as downloads this site does not parse). Positioning and the curve are below.";
  return "Supply figures did not load just now.";
}

const nf = (x: number) => Math.abs(x).toLocaleString("en-US", { maximumFractionDigits: 0 });

/**
 * A few plain sentences describing where the figures stand. Description only: no direction, no advice, no score.
 * Each sentence names its own figure, so a reader can check it against the table beside it.
 */
export function readLines(def: CommodityDef, x: ReadInputs): string[] {
  const out: string[] = [];
  const c = x.changes;
  if (c && ok(c.place52)) {
    const p = c.place52;
    out.push(p >= 0.8 ? "Price is in the top fifth of its 52-week range." : p <= 0.2 ? "Price is in the bottom fifth of its 52-week range." : `Price sits ${Math.round(p * 100)}% of the way up its 52-week range.`);
  }
  const stock = def.supply === "crude" ? x.petroleum?.crude : def.supply === "gasoline" ? x.petroleum?.gasoline : def.supply === "distillate" ? x.petroleum?.distillate : undefined;
  if (stock && ok(stock.vsAvg5)) {
    const side = stock.vsAvg5 < -0.02 ? "below" : stock.vsAvg5 > 0.02 ? "above" : "near";
    const move = ok(stock.fourWeekChange) ? (stock.fourWeekChange > 0 ? "and have risen over four weeks" : stock.fourWeekChange < 0 ? "and have fallen over four weeks" : "and are flat over four weeks") : "";
    out.push(`US stocks are ${side} the ${stock.years5} average for this week (${pctText(stock.vsAvg5)}) ${move}.`.replace(" .", "."));
  }
  if (def.supply === "natgas" && x.gas?.total && ok(x.gas.total.vsAvg5)) {
    const v = x.gas.total.vsAvg5;
    out.push(`Storage is ${v < -0.02 ? "below" : v > 0.02 ? "above" : "near"} the 5-year average (${pctText(v)}) and ${ok(x.gas.total.netChange) ? (x.gas.total.netChange < 0 ? `fell ${nf(x.gas.total.netChange)} Bcf` : `rose ${nf(x.gas.total.netChange)} Bcf`) : "–"} in the latest week.`);
  }
  const sheetId = def.supply === "corn" || def.supply === "soybeans" || def.supply === "wheat" || def.supply === "cotton" || def.supply === "sugar" ? def.supply : null;
  const b = sheetId ? x.sheets?.find((s) => s.id === sheetId) : undefined;
  if (b) {
    const cur = latestCol(b);
    const prev = prevMonthCol(b);
    const ly = lastYearCol(b);
    if (ok(cur.stocksToUse) && ly && ok(ly.stocksToUse)) out.push(`USDA's stocks-to-use for ${cur.label.replace(/ proj\..*$/, "")} is ${fmt(cur.stocksToUse * 100, 1)}%, ${cur.stocksToUse < ly.stocksToUse ? "tighter than" : cur.stocksToUse > ly.stocksToUse ? "looser than" : "the same as"} ${ly.label} (${fmt(ly.stocksToUse * 100, 1)}%).`);
    if (prev && ok(prev.endingStocks) && ok(cur.endingStocks) && cur.endingStocks !== prev.endingStocks) out.push(`The latest report ${cur.endingStocks < prev.endingStocks ? "cut" : "raised"} projected ending stocks from last month (${fmt(prev.endingStocks, 0)} to ${fmt(cur.endingStocks, 0)}).`);
  }
  if (x.curve?.shape && ok(x.curve.frontToNext)) {
    out.push(x.curve.shape === "backwardation" ? `The next contract is priced below the front (${pctText(x.curve.frontToNext)}): backwardation.` : x.curve.shape === "contango" ? `The next contract is priced above the front (${pctText(x.curve.frontToNext)}): contango.` : "The front two contracts are priced about the same.");
  }
  if (x.cot) {
    const k = x.cot;
    const side = k.mmNet >= 0 ? "net long" : "net short";
    const since = `the ${k.weeks} weeks since ${shortDay(k.firstDate)}`;
    // The net position (signed), not the size: the lowest means the most short or least long in the span.
    const pc = !ok(k.mmPercentile) ? "" : k.mmPercentile <= 0 ? `, the lowest net of ${since}` : k.mmPercentile >= 1 ? `, the highest net of ${since}` : `, a net higher than ${Math.round(k.mmPercentile * 100)}% of ${since}`;
    out.push(`Hedge funds (managed money) are ${side} ${nf(k.mmNet)} contracts${pc}${ok(k.mmChange) ? `; ${signed(k.mmChange, 0)} on the week` : ""}.`);
  }
  const month = new Date(x.now).getUTCMonth();
  const s = x.seasons?.[month];
  if (s && s.years >= 5 && ok(s.avg) && ok(s.upShare)) out.push(`In the past ${s.years} years this calendar month averaged ${pctText(s.avg)} and ended higher in ${Math.round(s.upShare * s.years)} of them.`);
  return out;
}
