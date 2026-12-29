// "Screen everything" (screener upgrade 2026-12-07 late): every instrument the site carries in one list, any field
// filterable with a min and a max, AND logic, saved screens, a shareable link and a CSV. Pure; tested in
// screen-all.test.ts. The server side (screen-all.server.ts) builds one cached snapshot of the stored fields.
//
// Honesty rules this file keeps:
//  - Live prices never come from the snapshot. "Price now" and "Today" are read from the shared price stream for the
//    rows on screen; every stored figure is named as stored ("at the close of ...", "settled ...") with its source.
//  - Nothing is called a prediction unless its registered test passed. Each preset names the test it rests on and
//    reads that test's verdict from the ledger (test-ledger.ts) through the snapshot; a preset with no test says so.
//  - A row without a figure fails any rule on that figure (it is left out, never read as zero), and the page says how
//    many rows have each figure.

import { rsi } from "./indicators.ts";
import { RSI_FLAT } from "./rsi-flat.ts";
import { signedMinus } from "./signed-text.ts";
export type ScreenKind = "stock" | "etf" | "coin" | "fx" | "future" | "world";
export const KINDS: ReadonlyArray<{ id: ScreenKind; label: string; plain: string }> = [
  { id: "stock", label: "US stocks", plain: "Companies listed in the US" },
  { id: "etf", label: "Funds (ETFs)", plain: "Funds that trade like a stock" },
  { id: "coin", label: "Coins", plain: "Crypto coins, priced in dollars" },
  { id: "fx", label: "Currencies", plain: "Exchange rates" },
  { id: "future", label: "Futures, indexes, yields", plain: "Commodity and index futures, world stock indexes and Treasury yields" },
  { id: "world", label: "World listings", plain: "Stocks listed outside the US (Toronto) and foreign companies' US shares (ADRs)" },
];

export type Unit = "pct" | "price" | "num" | "usdM" | "days" | "count" | "ratio" | "rank" | "flag" | "score";

/** Where a field's figure comes from on the page: the snapshot (server) or the site's own client-side lists. */
export type FieldFrom = "scan" | "company" | "short" | "options" | "events" | "people" | "signals" | "none";

export type FieldDef = {
  id: FieldId;
  /** The plain column name. */
  label: string;
  /** What the number means, for the hover. */
  hover: string;
  unit: Unit;
  group: "Price and moves" | "Company" | "Short sellers" | "Options" | "Events and people" | "Site signals";
  from: FieldFrom;
  /** For "none": why it is not stored. */
  missing?: string;
};

export type FieldId =
  | "lastClose" | "ret1" | "ret5" | "ret20" | "ret63" | "ytd" | "off52" | "rsi14" | "swing" | "z" | "relVol"
  | "flagUp" | "flagDown" | "flagHigh" | "flagLow"
  | "cap" | "float" | "revGrowth" | "accel" | "runway" | "dilution"
  | "dtc" | "shortChange"
  | "ivRank" | "putCall" | "bigCalls"
  | "earningsIn" | "moveSize" | "analystUp" | "analystDown" | "insiderBuys" | "insiderSells" | "houseBuys" | "tone"
  | "bull" | "bear" | "squeezeStage" | "squeezeV2";

export const FIELDS: readonly FieldDef[] = [
  { id: "lastClose", label: "Price at last close", hover: "The closing price on the day the nightly scan measured (not the price now; that is the Price now column).", unit: "price", group: "Price and moves", from: "scan" },
  { id: "ret1", label: "Last session", hover: "Change on the scanned day, close to close.", unit: "pct", group: "Price and moves", from: "scan" },
  { id: "ret5", label: "Past week", hover: "Change over the last 5 trading days, to the scanned close.", unit: "pct", group: "Price and moves", from: "scan" },
  { id: "ret20", label: "Past month", hover: "Change over the last 20 trading days, to the scanned close.", unit: "pct", group: "Price and moves", from: "scan" },
  { id: "ret63", label: "Past 3 months", hover: "Change over the last 63 trading days, to the scanned close (needs 64 stored closes).", unit: "pct", group: "Price and moves", from: "scan" },
  { id: "ytd", label: "This year", hover: "Change since the last close of last year, to the scanned close (needs a stored close from last year).", unit: "pct", group: "Price and moves", from: "scan" },
  { id: "off52", label: "Below 1-year high", hover: "How far the scanned close sits below the highest close of the past 252 stored sessions (0% = at the high). Needs 240 stored closes.", unit: "pct", group: "Price and moves", from: "scan" },
  { id: "rsi14", label: "Up/down balance (RSI)", hover: "RSI over 14 sessions, Wilder's smoothed averages of closing gains and losses (as on the Signal card and in the test): 0 to 100, above 70 means mostly up days, below 30 mostly down days. On its own it has not told the next week's direction (register 2026-12-06-indicator-direction-baselines).", unit: "score", group: "Price and moves", from: "scan" },
  { id: "swing", label: "Usual daily swing", hover: "The average size of a day's move over the last 14 sessions, close to close (a stand-in for ATR %, which needs highs and lows the scan does not store).", unit: "pct", group: "Price and moves", from: "scan" },
  { id: "z", label: "Last move × usual", hover: "The scanned day's move divided by the stock's usual daily move over the 20 sessions before it. Above 2.5 or below −2.5 is flagged as a big day.", unit: "num", group: "Price and moves", from: "scan" },
  { id: "relVol", label: "Volume × usual", hover: "The scanned day's volume against its usual volume. Only stocks on the heavy-volume list have it.", unit: "num", group: "Price and moves", from: "scan" },
  { id: "flagUp", label: "Big up day", hover: "Rose more than 2.5 times its usual daily move on the scanned day (1 = yes).", unit: "flag", group: "Price and moves", from: "scan" },
  { id: "flagDown", label: "Big down day", hover: "Fell more than 2.5 times its usual daily move on the scanned day (1 = yes).", unit: "flag", group: "Price and moves", from: "scan" },
  { id: "flagHigh", label: "3-month high", hover: "Closed at its highest in 63 sessions (1 = yes).", unit: "flag", group: "Price and moves", from: "scan" },
  { id: "flagLow", label: "3-month low", hover: "Closed at its lowest in 63 sessions (1 = yes).", unit: "flag", group: "Price and moves", from: "scan" },
  { id: "cap", label: "Company value", hover: "Market value in dollars, from the stock list the site builds (not live).", unit: "usdM", group: "Company", from: "company" },
  { id: "float", label: "Shares free to trade", hover: "The float.", unit: "num", group: "Company", from: "none", missing: "No free source the site reads gives the float." },
  { id: "revGrowth", label: "Sales growth", hover: "Latest quarter's revenue against the same quarter a year before (Nasdaq figures the site stores).", unit: "pct", group: "Company", from: "company" },
  { id: "accel", label: "Sales speeding up", hover: "Quarters in a row that year-on-year sales growth rose (0 when it did not).", unit: "count", group: "Company", from: "company" },
  { id: "runway", label: "Cash lasts (quarters)", hover: "Cash plus short-term investments divided by the latest quarter's operating cash burn. Empty when the company does not burn cash.", unit: "num", group: "Company", from: "company" },
  { id: "dilution", label: "Sold new shares lately", hover: "The signals strip saw new shares issued in the last 90 days (1 = yes). Only stocks on the Explosive and Under $10 lists.", unit: "flag", group: "Company", from: "signals" },
  { id: "dtc", label: "Days for shorts to buy back", hover: "Shares sold short divided by average daily volume (FINRA, newest settled date). 10 or more means many short bets.", unit: "days", group: "Short sellers", from: "short" },
  { id: "shortChange", label: "Change in short bets", hover: "Change in shares sold short since FINRA's report before.", unit: "pct", group: "Short sellers", from: "short" },
  { id: "ivRank", label: "Options price level", hover: "IV rank: where 30-day implied volatility sits in its own stored range, 0 (lowest) to 100 (highest). Only stocks the options readers cover.", unit: "rank", group: "Options", from: "options" },
  { id: "putCall", label: "Puts per call", hover: "Put volume divided by call volume in the options readers' newest read. Below 1 means more calls traded.", unit: "ratio", group: "Options", from: "options" },
  { id: "bigCalls", label: "Unusual call buying", hover: "The options reader marked the day's call side as unusual (1 = yes).", unit: "flag", group: "Options", from: "options" },
  { id: "earningsIn", label: "Next company event in", hover: "Trading days to the company's next known event, such as an earnings report.", unit: "days", group: "Events and people", from: "events" },
  { id: "moveSize", label: "Expected report move", hover: "The catalyst size score: how big the move on the next earnings report is likely to be, either way. It passed its test for SIZE (register 2026-12-07-catalyst-size-history); it says nothing about direction.", unit: "pct", group: "Events and people", from: "events" },
  { id: "analystUp", label: "Analyst forecasts raised", hover: "Analysts who raised their forecast in the stored snapshot (Nasdaq).", unit: "count", group: "Events and people", from: "people" },
  { id: "analystDown", label: "Analyst forecasts cut", hover: "Analysts who cut their forecast in the stored snapshot (Nasdaq).", unit: "count", group: "Events and people", from: "people" },
  { id: "insiderBuys", label: "Insider buys", hover: "Insider purchases in the stored snapshot (Nasdaq).", unit: "count", group: "Events and people", from: "people" },
  { id: "insiderSells", label: "Insider sales", hover: "Insider sales in the stored snapshot (Nasdaq).", unit: "count", group: "Events and people", from: "people" },
  { id: "houseBuys", label: "House members' buys", hover: "Purchases disclosed by members of the House in the last 90 days. Their buys did not beat the market afterwards (register 2026-12-07-congress-trades-history).", unit: "count", group: "Events and people", from: "people" },
  { id: "tone", label: "Headline lean", hover: "Good headlines minus bad ones in the stored read of the company's recent news.", unit: "count", group: "Events and people", from: "people" },
  { id: "bull", label: "Signals leaning up", hover: "How many of the site's independent readings lean up (the signals strip). Only Explosive and Under $10 stocks. Together they did not pass their test (register 2026-12-07-drivers-ensemble-history).", unit: "count", group: "Site signals", from: "signals" },
  { id: "bear", label: "Signals leaning down", hover: "How many of the site's independent readings lean down (the signals strip). Same lists and test.", unit: "count", group: "Site signals", from: "signals" },
  { id: "squeezeStage", label: "Squeeze stages on", hover: "How many of the squeeze watch's four stages are on (short bets heavy, fuel, a trigger, a move under way). Only Explosive and Under $10 stocks.", unit: "count", group: "Site signals", from: "signals" },
  { id: "squeezeV2", label: "Squeeze-v2 badge", hover: "Squeeze-v2's badge: 2 = ignition (a move under way today), 1 = setup (fuel present, no move yet), 0 = neither. Only Explosive and Under $10 stocks.", unit: "count", group: "Site signals", from: "signals" },
];

export const FIELD_BY_ID: Record<FieldId, FieldDef> = Object.fromEntries(FIELDS.map((f) => [f.id, f])) as Record<FieldId, FieldDef>;
export const isFieldId = (x: unknown): x is FieldId => typeof x === "string" && x in FIELD_BY_ID;

/** One instrument in the snapshot. `f` holds only the figures the row has. */
export type SnapRow = {
  /** The symbol shown. */
  s: string;
  /** The id its page and price stream use, when it differs from the symbol. */
  id?: string;
  /** The Yahoo feed symbol the price stream uses, when it differs from the id. */
  st?: string;
  n: string;
  k: ScreenKind;
  /** The page kind the market opens as. */
  pk: "equity" | "crypto" | "fx" | "futures";
  sec: string;
  ind: string;
  ex: string;
  co: string;
  f: Partial<Record<FieldId, number>>;
};

export type SourceStamp = { id: FieldFrom | "list" | "directory" | "board"; label: string; asOf: string | null; rows: number; note: string | null };

export type PresetVerdict = { verdict: string; said: string | null; passed: string[] | null; name: string | null };

export type Snapshot = {
  builtAt: string;
  /** The scan's close the price fields are from. */
  day: string | null;
  rows: SnapRow[];
  sources: SourceStamp[];
  /** Registered verdicts the presets rest on, read through the test ledger when the snapshot was built. */
  verdicts: Record<string, PresetVerdict>;
  /** How long the build took (ms), and whether this answer came from the kept copy. */
  buildMs: number;
  from: "built" | "kept" | "memory";
};

// ------------------------------------------------------------------ the screen (what a person picked)

export type Rule = { field: FieldId; min: number | null; max: number | null };
export type Screen = { kinds: ScreenKind[]; rules: Rule[]; sectors: string[]; industries: string[]; exchanges: string[]; countries: string[]; q: string };
export const EMPTY_SCREEN: Screen = { kinds: [], rules: [], sectors: [], industries: [], exchanges: [], countries: [], q: "" };

/** A row's value for a field: the snapshot's, or the client-merged one (`extra`), or null. */
export type ValueOf = (row: SnapRow, field: FieldId) => number | null;
export const snapValue: ValueOf = (row, field) => {
  const v = row.f[field];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/** One rule. A row without the figure fails it; an empty rule (no min, no max) asks only that the figure exists. */
export function passesRule(v: number | null, r: Rule): boolean {
  if (v == null) return false;
  if (r.min != null && v < r.min) return false;
  if (r.max != null && v > r.max) return false;
  return true;
}

/** AND across every part of the screen. */
export function passesScreen(row: SnapRow, s: Screen, value: ValueOf = snapValue): boolean {
  if (s.kinds.length && !s.kinds.includes(row.k)) return false;
  if (s.sectors.length && !s.sectors.includes(row.sec)) return false;
  if (s.industries.length && !s.industries.includes(row.ind)) return false;
  if (s.exchanges.length && !s.exchanges.includes(row.ex)) return false;
  if (s.countries.length && !s.countries.includes(row.co)) return false;
  const q = s.q.trim().toLowerCase();
  if (q && !row.s.toLowerCase().includes(q) && !row.n.toLowerCase().includes(q)) return false;
  for (const r of s.rules) if (!passesRule(value(row, r.field), r)) return false;
  return true;
}

export type SortKey = FieldId | "symbol" | "name";
/** Sorted copy; rows without the figure always go last, whichever way. Ties by symbol. */
export function sortRows(rows: readonly SnapRow[], key: SortKey, dir: 1 | -1, value: ValueOf = snapValue): SnapRow[] {
  const out = rows.slice();
  out.sort((a, b) => {
    if (key === "symbol" || key === "name") {
      const x = key === "symbol" ? a.s : a.n;
      const y = key === "symbol" ? b.s : b.n;
      return dir * x.localeCompare(y) || a.s.localeCompare(b.s);
    }
    const x = value(a, key);
    const y = value(b, key);
    if (x == null && y == null) return a.s.localeCompare(b.s);
    if (x == null) return 1;
    if (y == null) return -1;
    return dir * (x - y) || a.s.localeCompare(b.s);
  });
  return out;
}

/** How many rows carry each field. A column no row has is hidden; a rule on it is offered with that count. */
export function coverage(rows: readonly SnapRow[], value: ValueOf = snapValue): Record<FieldId, number> {
  const out = Object.fromEntries(FIELDS.map((f) => [f.id, 0])) as Record<FieldId, number>;
  for (const r of rows) for (const f of FIELDS) if (value(r, f.id) != null) out[f.id]++;
  return out;
}

/** The chosen columns that at least one of `rows` has. */
export function visibleColumns(chosen: readonly FieldId[], rows: readonly SnapRow[], value: ValueOf = snapValue): FieldId[] {
  return chosen.filter((id) => rows.some((r) => value(r, id) != null));
}

/** Distinct non-empty values of a text facet, most common first. */
export function facetValues(rows: readonly SnapRow[], key: "sec" | "ind" | "ex" | "co"): Array<{ value: string; n: number }> {
  const c = new Map<string, number>();
  for (const r of rows) if (r[key]) c.set(r[key], (c.get(r[key]) ?? 0) + 1);
  return [...c.entries()].map(([value, n]) => ({ value, n })).sort((a, b) => b.n - a.n || a.value.localeCompare(b.value));
}

export const DEFAULT_COLUMNS: FieldId[] = ["ret5", "ret20", "ret63", "cap", "dtc", "earningsIn"];

// ------------------------------------------------------------------ words and numbers

export const DASH = "–";
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
export function formatValue(v: number | null | undefined, unit: Unit): string {
  if (!fin(v)) return DASH;
  switch (unit) {
    case "pct": return `${signedMinus(v * 100, Math.abs(v) < 0.1 ? 1 : 0)}%`;
    case "price": return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: v < 10 ? 4 : 2 })}`;
    case "usdM": return v >= 1e6 ? `$${(v / 1e6).toFixed(2)}T` : v >= 1000 ? `$${(v / 1000).toFixed(v >= 1e4 ? 0 : 1)}B` : `$${Math.round(v)}M`;
    case "days": return `${v.toFixed(v < 10 ? 1 : 0)}`;
    case "count": return String(Math.round(v));
    case "flag": return v >= 1 ? "yes" : "no";
    case "rank": return String(Math.round(v * 100));
    case "ratio": return v.toFixed(2);
    case "score": return v.toFixed(0);
    default: return v.toFixed(Math.abs(v) < 10 ? 1 : 0);
  }
}

/** A typed min/max back into the stored scale ("5" percent → 0.05; IV rank "80" → 0.8). */
export function parseBound(text: string, unit: Unit): number | null {
  const t = text.trim().replace(/[%$,]/g, "");
  if (t === "" || !Number.isFinite(Number(t))) return null;
  const n = Number(t);
  if (unit === "pct" || unit === "rank") return n / 100;
  return n;
}
/** The stored bound in the scale a person types. */
export function boundText(v: number | null, unit: Unit): string {
  if (v == null) return "";
  if (unit === "pct" || unit === "rank") return String(+(v * 100).toFixed(4));
  return String(v);
}

/** "Past month at least +10%", "Days for shorts to buy back 10 to 30". */
export function ruleWords(r: Rule): string {
  const d = FIELD_BY_ID[r.field];
  if (d.unit === "flag") return r.min != null && r.min >= 1 ? d.label : r.max != null && r.max < 1 ? `Not: ${d.label.toLowerCase()}` : `${d.label}: known`;
  const f = (v: number) => formatValue(v, d.unit);
  if (r.min != null && r.max != null) return `${d.label} ${f(r.min)} to ${f(r.max)}`;
  if (r.min != null) return `${d.label} at least ${f(r.min)}`;
  if (r.max != null) return `${d.label} at most ${f(r.max)}`;
  return `${d.label}: has a figure`;
}

// ------------------------------------------------------------------ presets and how far to trust them

export type Trust = "passed" | "part" | "failed" | "open" | "untested" | "size-only";

export type Preset = {
  id: string;
  label: string;
  screen: Partial<Screen> & { rules: Rule[] };
  /** The register entry the preset's rule rests on, or null when none was registered. */
  registerId: string | null;
  /** For the older screen checks with no register entry: their verdict word from screen-results.ts. */
  screenCheck?: "surge" | "plunge" | "high" | "low";
  /** What the test measured, and how this preset relates to it, in plain words. */
  note: string;
  /** Overrides the trust read from a verdict, where the test was about something other than up or down. */
  about?: "size";
  /** True only when the test asked whether the price itself goes up or down. None does today. */
  upDown?: true;
};

const rule = (field: FieldId, min: number | null, max: number | null = null): Rule => ({ field, min, max });

export const PRESETS: readonly Preset[] = [
  { id: "squeeze3", label: "Squeeze: 3 or more stages on", screen: { kinds: ["stock"], rules: [rule("squeezeStage", 3)] }, registerId: "2026-12-07-squeeze-setup-history", note: "The squeeze stage weights were tested on history for the chance of big moves (up and down). A count of 3+ stages is a simpler cut that was not tested on its own." },
  { id: "squeezeIgn", label: "Squeeze-v2: ignition", screen: { kinds: ["stock"], rules: [rule("squeezeV2", 2)] }, registerId: "2026-12-07-squeeze-v2-history", note: "The squeeze-v2 model's chances were tested on history. The ignition badge is its plain display, not tested on its own." },
  { id: "earnings5", label: "Earnings within 5 trading days", screen: { kinds: ["stock"], rules: [rule("earningsIn", 0, 5)] }, registerId: "2026-12-07-catalyst-size-history", about: "size", note: "The expected report move passed its test for how BIG the move is. It cannot say up or down." },
  { id: "callside", label: "Heavy call side (under 0.5 puts per call)", screen: { kinds: ["stock", "etf"], rules: [rule("putCall", null, 0.5)] }, registerId: "2026-12-05-options-lean-history", note: "On history, stocks in the top fifth by call share beat the same-day average over the next 20 sessions (not over 5; the put-heavy side showed nothing). The tested group was that top fifth each day, not this exact cut, over two years of stocks that still exist." },
  { id: "bigcalls", label: "Unusual call buying", screen: { rules: [rule("bigCalls", 1)] }, registerId: "2026-12-07-big-calls-forward", note: "Being recorded forward from 2026-12-07; nothing judged yet." },
  { id: "shorted", label: "Heavily shorted (10+ days to cover)", screen: { kinds: ["stock"], rules: [rule("dtc", 10)] }, registerId: "2026-12-06-explosive-h1-days-to-cover", note: "Tested: the most-shorted tenth did not do worse or better than other stocks over the next 10 sessions." },
  { id: "house", label: "House members bought (90 days)", screen: { kinds: ["stock"], rules: [rule("houseBuys", 1)] }, registerId: "2026-12-07-congress-trades-history", note: "Tested on 6,418 buys from 2022 to 2026: they did not beat the market afterwards." },
  { id: "accel", label: "Sales speeding up (2+ quarters)", screen: { kinds: ["stock"], rules: [rule("accel", 2)] }, registerId: "2026-12-07-cheap-accel-forward", note: "Being recorded forward for stocks under $10 only; nothing judged yet." },
  { id: "ivhigh", label: "Options priced high (rank 80+)", screen: { rules: [rule("ivRank", 0.8)] }, registerId: "2026-12-07-options-ivrank-forward", note: "Being recorded forward from 2026-12-07; nothing judged yet." },
  { id: "signalsUp", label: "Most signals lean up (3+)", screen: { kinds: ["stock"], rules: [rule("bull", 3)] }, registerId: "2026-12-07-drivers-ensemble-history", note: "The readings together were tested and did not beat the base rate at any horizon." },
  { id: "oversold", label: "Mostly down days lately (RSI under 30)", screen: { kinds: ["stock"], rules: [rule("rsi14", null, 30)] }, registerId: "2026-12-06-indicator-direction-baselines", note: "Tested with other indicators: none told the next week's direction better than the base rate." },
  { id: "surge", label: "Big up day", screen: { rules: [rule("flagUp", 1)] }, registerId: null, screenCheck: "surge", note: "Checked on ten years of 60 large markets (an older check, not a registered test)." },
  { id: "plunge", label: "Big down day", screen: { rules: [rule("flagDown", 1)] }, registerId: null, screenCheck: "plunge", note: "Checked on ten years of 60 large markets (an older check, not a registered test)." },
  { id: "high", label: "New 3-month high", screen: { rules: [rule("flagHigh", 1)] }, registerId: null, screenCheck: "high", note: "Checked on ten years of 60 large markets (an older check, not a registered test)." },
  { id: "low", label: "New 3-month low", screen: { rules: [rule("flagLow", 1)] }, registerId: null, screenCheck: "low", note: "Checked on ten years of 60 large markets (an older check, not a registered test)." },
  { id: "fallen", label: "Down 20% or more in a month", screen: { kinds: ["stock"], rules: [rule("ret20", null, -0.2)] }, registerId: null, note: "Not tested." },
];

export const PRESET_IDS: readonly string[] = PRESETS.map((p) => p.id);
export const presetScreen = (p: Preset): Screen => ({ ...EMPTY_SCREEN, ...p.screen, rules: p.screen.rules.map((r) => ({ ...r })) });

/** Every register id the presets read, for the snapshot to look up. */
export const PRESET_REGISTER_IDS: readonly string[] = [...new Set([...PRESETS.map((p) => p.registerId).filter((x): x is string => !!x), "2026-12-07-squeeze-setup-history"])];

/**
 * How far to trust a preset, from its test's verdict (or the older screen check's word): its level and a plain label
 * such as "Tested: passed in part, for +25% in 10 days". The label never claims more than the verdict says.
 */
export function presetTrust(p: Preset, verdicts: Record<string, PresetVerdict>, screenWords: Record<string, string> = {}): { trust: Trust; label: string } {
  if (p.screenCheck) {
    const w = screenWords[p.screenCheck];
    if (w === "no edge") return { trust: "failed", label: "Checked on history: no edge" };
    return w ? { trust: "open", label: `Checked on history: ${w}` } : { trust: "untested", label: "Not tested" };
  }
  if (!p.registerId) return { trust: "untested", label: "Not tested" };
  const v = verdicts[p.registerId];
  if (!v) return { trust: "open", label: "Test result not read" };
  const parts = v.passed?.length ? `, for ${[...new Set(v.passed.map(targetWords))].join("; ")}` : "";
  if (p.about === "size") {
    if (v.verdict === "passed" || v.verdict === "passed in part") return { trust: "size-only", label: "Tested: passed for move SIZE, not direction" };
  }
  switch (v.verdict) {
    case "passed": return { trust: "passed", label: "Tested: passed" };
    case "passed in part": return { trust: "part", label: `Tested: passed in part${parts}` };
    case "did not pass": return { trust: "failed", label: "Tested: failed (no edge)" };
    case "too few to tell": return { trust: "open", label: "Tested: too few cases to tell" };
    case "void": case "withdrawn": return { trust: "open", label: "Test voided" };
    case "running": case "not yet run": return { trust: "open", label: "Being tested now, no result yet" };
    default: return { trust: "open", label: "Test result unclear (see the Tests tab)" };
  }
}

/** "squeeze-v2, UP25_10" → "a 25% rise within 10 days"; anything not recognised is kept as written. */
export function targetWords(part: string): string {
  const m = part.match(/(UP|DOWN)(\d+)_(\d+)/);
  if (m) return `a ${m[2]}% ${m[1] === "UP" ? "rise" : "fall"} within ${m[3]} trading days`;
  return part.replace(/^Leans calls most \(top fifth\), next (\d+) sessions$/i, "the top fifth by call share, next $1 sessions");
}

export const TRUST_TONE: Record<Trust, "up" | "warn" | "muted" | "down"> = { passed: "up", part: "warn", "size-only": "warn", failed: "down", open: "muted", untested: "muted" };

/**
 * The plain answer that leads the list: can these rules tell you whether prices go up or down? Built from the trust of
 * each preset whose rules are all in the screen. With nothing tested and passed, it says so first.
 */
export function leadAnswer(active: ReadonlyArray<{ preset: Preset; trust: Trust; label: string }>, shown: number): { tone: "up" | "warn" | "muted"; headline: string; detail: string } {
  const passed = active.filter((a) => a.trust === "passed" || a.trust === "part");
  const size = active.filter((a) => a.trust === "size-only");
  const failed = active.filter((a) => a.trust === "failed");
  if (passed.length) {
    return {
      tone: "warn",
      headline: `Partly. ${passed.map((a) => `${a.preset.label}: ${a.label.replace(/^Tested: /, "")}`).join(". ")}.`,
      detail: `${passed.map((a) => a.preset.note).join(" ")} A test that passed in part passed only for what it names. Nothing here is advice.`,
    };
  }
  if (size.length) {
    return { tone: "warn", headline: "It can tell you how BIG a move may be, not which way.", detail: `${size.map((a) => a.preset.label).join(" and ")} passed a test for the size of the move. Up or down is about a coin toss.` };
  }
  if (failed.length) {
    return {
      tone: "muted",
      headline: "No. These filters cannot tell you whether the price goes up or down.",
      detail: `${failed.map((a) => a.preset.label).join(", ")} ${failed.length === 1 ? "was" : "were"} tested: afterwards, prices rose about as often as for any stock. Read the ${shown.toLocaleString()} rows as what is true now, not what happens next.`,
    };
  }
  return {
    tone: "muted",
    headline: "Nobody knows yet: nothing in this screen has passed a test for up or down.",
    detail: `Use it to find things that match what you asked for. The ${shown.toLocaleString()} rows say what is true now, not what happens next.`,
  };
}

/**
 * tests1: the chip beside "will the price go up or down?". "Passed" only for a preset whose own test asked that (upDown)
 * and passed; a test of the size of a move, or of beating other stocks, is said in the line under it, never by the chip.
 */
export function upDownTrust(active: ReadonlyArray<{ preset: Preset; trust: Trust }>): "passed" | "no edge" | "untested" {
  if (active.some((x) => x.preset.upDown === true && x.trust === "passed")) return "passed";
  return active.some((x) => x.trust === "failed") ? "no edge" : "untested";
}

/** The presets whose every rule appears in the screen (same field and bounds). */
export function activePresets(s: Screen): Preset[] {
  return PRESETS.filter((p) => p.screen.rules.every((r) => s.rules.some((x) => x.field === r.field && x.min === r.min && x.max === r.max)));
}

/**
 * The per-row first word: "Up or down?" for one row. Only rules that passed a test get words beyond "No tested call",
 * and those words name what the test measured.
 */
export function rowAnswer(stage: number | null, earningsIn: number | null, moveSize: number | null, verdicts: Record<string, PresetVerdict>): { text: string; tone: "up" | "warn" | "muted"; why: string } {
  const sq = verdicts["2026-12-07-squeeze-setup-history"];
  if (stage != null && stage >= 3 && sq && (sq.verdict === "passed" || sq.verdict === "passed in part")) {
    return { text: "Big move more likely, either way", tone: "warn", why: `${stage} of 4 squeeze stages on. The squeeze stage weights ${sq.verdict} on history${sq.passed?.length ? ` (${[...new Set(sq.passed.map(targetWords))].join("; ")})` : ""}. Big falls were more likely too, so it does not tell up from down, and a count of stages is a simpler cut than the tested weights.` };
  }
  const cs = verdicts["2026-12-07-catalyst-size-history"];
  if (earningsIn != null && earningsIn <= 5 && moveSize != null && cs && (cs.verdict === "passed" || cs.verdict === "passed in part")) {
    return { text: `Report soon: about ${formatValue(moveSize, "pct").replace(/^\+/, "")} move, either way`, tone: "warn", why: "The expected report move passed its test for size (2026-12-07-catalyst-size-history). Direction is not predicted." };
  }
  return { text: "No tested call", tone: "muted", why: "Nothing about this row has passed a test for up or down." };
}

// ------------------------------------------------------------------ links, saved screens, CSV

const b64url = (s: string): string => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64url = (s: string): string => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

/** A screen as a short string for a link (?screen=...). Columns and sort ride along. */
export type Shared = { screen: Screen; cols?: FieldId[]; sort?: { key: SortKey; dir: 1 | -1 } };
export function encodeShared(x: Shared): string {
  const s = x.screen;
  const compact = {
    k: s.kinds, r: s.rules.map((r) => [r.field, r.min, r.max]), s: s.sectors, i: s.industries, e: s.exchanges, c: s.countries, q: s.q || undefined,
    cl: x.cols, so: x.sort ? [x.sort.key, x.sort.dir] : undefined,
  };
  return b64url(JSON.stringify(compact));
}

const strs = (v: unknown, max = 60): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 80)).slice(0, max) : []);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const KIND_IDS = new Set(KINDS.map((k) => k.id));

/** Reads a shared string back; anything malformed is dropped, never thrown. */
export function decodeShared(text: string | null | undefined): Shared | null {
  if (!text || text.length > 4000) return null;
  try {
    const o = JSON.parse(unb64url(text)) as Record<string, unknown>;
    if (!o || typeof o !== "object") return null;
    const rules: Rule[] = (Array.isArray(o.r) ? o.r : [])
      .filter((r): r is [unknown, unknown, unknown] => Array.isArray(r) && isFieldId(r[0]))
      .map((r) => ({ field: r[0] as FieldId, min: numOrNull(r[1]), max: numOrNull(r[2]) }))
      .slice(0, 30);
    const screen: Screen = {
      kinds: strs(o.k).filter((k): k is ScreenKind => KIND_IDS.has(k as ScreenKind)),
      rules,
      sectors: strs(o.s),
      industries: strs(o.i, 200),
      exchanges: strs(o.e),
      countries: strs(o.c),
      q: typeof o.q === "string" ? o.q.slice(0, 40) : "",
    };
    const cols = strs(o.cl).filter(isFieldId);
    const so = Array.isArray(o.so) && (isFieldId(o.so[0]) || o.so[0] === "symbol" || o.so[0] === "name") && (o.so[1] === 1 || o.so[1] === -1) ? { key: o.so[0] as SortKey, dir: o.so[1] as 1 | -1 } : undefined;
    return { screen, cols: cols.length ? cols : undefined, sort: so };
  } catch {
    return null;
  }
}

/**
 * A saved screen (kept in this browser): the screen, when it was saved, and who matched it then with the stored close
 * of that day, so "Screen history" can show what those members did afterwards. Members are capped at 200.
 */
export type SavedScreen = { name: string; code: string; savedAt: string; day: string | null; members: Array<[string, number | null]> };
export const SAVED_KEY = "pulse-desk:screen-all:saved";
export const SAVED_MAX = 20;
export const MEMBERS_MAX = 200;

export function parseSaved(raw: string | null | undefined): SavedScreen[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((x) => x && typeof x.name === "string" && typeof x.code === "string" && typeof x.savedAt === "string")
      .map((x) => ({
        name: String(x.name).slice(0, 40),
        code: String(x.code).slice(0, 4000),
        savedAt: String(x.savedAt),
        day: typeof x.day === "string" ? x.day : null,
        members: (Array.isArray(x.members) ? x.members : []).filter((m: unknown) => Array.isArray(m) && typeof m[0] === "string").map((m: unknown[]) => [String(m[0]).slice(0, 20), numOrNull(m[1])] as [string, number | null]).slice(0, MEMBERS_MAX),
      }))
      .slice(-SAVED_MAX);
  } catch {
    return [];
  }
}

/** Adds or replaces a saved screen by name, newest last, at most SAVED_MAX kept. */
export function upsertSaved(list: readonly SavedScreen[], s: SavedScreen): SavedScreen[] {
  return [...list.filter((x) => x.name !== s.name), s].slice(-SAVED_MAX);
}

/** Raw outcome of a saved screen's members since it was saved (no claim: nothing here is a test). */
export type SavedOutcome = { day: string | null; members: number; priced: number; avg: number | null; up: number; allAvg: number | null; allN: number; best: Array<[string, number]>; worst: Array<[string, number]> };

/** From each member's close at saving and its newest stored close, against every scanned stock over the same span. */
export function savedOutcome(members: ReadonlyArray<[string, number | null]>, now: ReadonlyMap<string, number>, day: string | null, all: { avg: number | null; n: number }): SavedOutcome {
  const moves: Array<[string, number]> = [];
  for (const [s, c0] of members) {
    const c1 = now.get(s);
    if (fin(c0) && c0 > 0 && fin(c1) && c1 > 0) moves.push([s, c1 / c0 - 1]);
  }
  const avg = moves.length ? moves.reduce((a, [, m]) => a + m, 0) / moves.length : null;
  const sorted = moves.slice().sort((a, b) => b[1] - a[1]);
  return { day, members: members.length, priced: moves.length, avg, up: moves.filter(([, m]) => m > 0).length, allAvg: all.avg, allN: all.n, best: sorted.slice(0, 3), worst: sorted.slice(-3).reverse() };
}

const csvCell = (v: unknown): string => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV of the rows shown with the columns shown; figures as stored (fractions as fractions), blanks where missing. */
export function screenCsv(rows: readonly SnapRow[], cols: readonly FieldId[], value: ValueOf = snapValue): string {
  const head = ["symbol", "name", "kind", "sector", "industry", "exchange", "country", ...cols.map((c) => FIELD_BY_ID[c].label)];
  const lines = [head.map(csvCell).join(",")];
  for (const r of rows) lines.push([r.s, r.n, r.k, r.sec, r.ind, r.ex, r.co, ...cols.map((c) => value(r, c) ?? "")].map(csvCell).join(","));
  return `${lines.join("\n")}\n`;
}

// ------------------------------------------------------------------ the history-derived fields (pure)

/** RSI from the last 14 close-to-close changes, simple averages. Null with fewer than 14 changes or no movement. */
export function rsiFrom(avgGain: number | null, avgLoss: number | null): number | null {
  if (!fin(avgGain) || !fin(avgLoss)) return null;
  if (avgGain === 0 && avgLoss === 0) return RSI_FLAT; // flat window: owner default (rsi-flat.ts)
  if (avgLoss === 0) return 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

/** How many of a stock's newest stored closes the Screener's RSI is worked over (e2e1): Wilder's smoothing forgets its start by (13/14)^n, under 0.2% after 100 closes. */
export const RSI_TAIL = 100;

/**
 * e2e1: RSI over 14 changes the way the Signal card (signals/asset-signal.ts) and the register test the "RSI under 30"
 * preset cites (2026-12-06-indicator-direction-baselines, scripts/backtest-indicator-direction.mjs) work it: Wilder's,
 * seeded with the simple average of the first 14 changes and smoothed over the rest (indicators.ts rsi). The Screener
 * used the simple average of the last 14 changes only, a different figure for the same stock. Oldest close first. With
 * exactly 15 closes the two agree; null with fewer. A flat run reads RSI_FLAT (50).
 */
export function wilderRsiOf(closes: ReadonlyArray<number | null>): number | null {
  const kept = closes.filter((c): c is number => typeof c === "number" && Number.isFinite(c) && c > 0);
  if (kept.length < 15) return null;
  const v = rsi(kept, 14).at(-1);
  return v == null || !Number.isFinite(v) ? null : v;
}

/** Virtual-list window: which rows to render for a scroll position (with overscan), and the spacer heights. */
export function windowRows(total: number, scrollTop: number, viewport: number, rowHeight: number, overscan = 8): { start: number; end: number; before: number; after: number } {
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(total, Math.ceil((scrollTop + viewport) / rowHeight) + overscan);
  return { start, end, before: start * rowHeight, after: Math.max(0, (total - end) * rowHeight) };
}

/**
 * The fields a ready-made screen rests on that no row has yet (dataaudit M10: "Options priced high (rank 80+)" was
 * offered while 0 of 2,463 rows carried the field, so it could only return nothing). Empty when every field has rows.
 */
export function presetEmptyFields(p: Preset, cover: Partial<Record<FieldId, number>>): string[] {
  return [...new Set(p.screen.rules.filter((r) => (cover[r.field] ?? 0) === 0).map((r) => FIELD_BY_ID[r.field]?.label ?? r.field))];
}
