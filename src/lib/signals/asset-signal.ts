// signals1 (owner 2026-12-14: "We need to give buying signals and indicators that are easy to read"): one reading per
// market page and a row of plain indicator chips, from daily closes the site already holds.
//
// Pure: no server, bundler or network imports, so the page, the collector step "signals today" and the node tests all
// run the same arithmetic. The indicator maths is src/lib/indicators.ts (the chart's and the indicator test's own).
//
// Two kinds of rule feed the reading, tested ones first:
//   1. Today's board rules (board.ts SIGNALS) that fire for this market. Each has a registered test and an edge-ledger
//      row; the card shows that row's record (verdict, cases, effect, horizon, judged date).
//   2. The indicator rule below (COMPOSITE_ID), written down on 2026-12-14 before any outcome. On stocks it shows "not tested yet"
//      until its forward record is judged. Its thresholds are fixed here and in the register entry; never re-tune them.
//
// Words: a reading says what the rule says and how it has done. No orders, no sizes.
import { jumpReason, newestJump } from "../ratings4/newest-jump.ts";
import { macd, rsi, sma } from "../indicators.ts";
import { pastRecord, type PastWords } from "../sig22/shown.ts";

export type DayBar = { day: string; close: number; volume?: number | null };
export type MarketKind = "equity" | "crypto" | "futures" | "fx";
export type Light = "green" | "red" | "amber" | "grey";
export type ChipId = "trend" | "rsi" | "macd" | "volume" | "range52" | "strength";
export type Reading = "buy" | "watch" | "none" | "sell";

/** The register entry of the indicator rule (research/register.json, 2026-12-14, before any outcome). */
export const COMPOSITE_ID = "2026-12-14-signals1-indicator-rule-forward";
/** The registered test the trend, RSI and MACD chips were each scored in (no edge on 5-session direction). */
export const INDICATOR_TEST_ID = "2026-12-06-indicator-direction-baselines";

export const READING_WORDS: Readonly<Record<Reading, string>> = { buy: "Buy signal", watch: "Watch", none: "No signal", sell: "Sell signal" };
export const READING_LIGHT: Readonly<Record<Reading, Light>> = { buy: "green", watch: "amber", none: "grey", sell: "red" };

/** The rule's fixed thresholds (registered with COMPOSITE_ID). */
export const RULE = {
  minBars: 210,
  rsiBuy: [40, 70] as const,
  rsiSell: [30, 60] as const,
  rsiLow: 30,
  rsiHigh: 70,
  crossLookback: 10,
  macdCrossLookback: 3,
  nearHigh: 0.03,
  heavyVolume: 1.5,
  /** Calendar days for "3 months" and "52 weeks", so coins (seven days a week) and stocks read alike. */
  strengthDays: 91,
  yearDays: 365,
} as const;

export type Cross = { kind: "golden" | "death"; day: string };
export type Facts = {
  close: number;
  /** ratings4: the newest close over the one before when more than 3x either way (ratings4/newest-jump.ts); the stock is not rated. */
  jump?: number | null;
  sma50: number | null;
  sma200: number | null;
  trend: "up" | "down" | "mixed" | null;
  /** The newest 50/200 crossing in the last year of bars. */
  cross: Cross | null;
  crossAgo: number | null;
  rsi: number | null;
  macdUp: boolean | null;
  /** (MACD line - signal line) / close, for the BUY strength margin; null when not read (older stored facts). */
  macdGap?: number | null;
  macdCross: { dir: "up" | "down"; day: string } | null;
  macdCrossAgo: number | null;
  /** Last session's volume over the mean of the 20 before it; null when volume is not read for this kind. */
  volRatio: number | null;
  volumeWhy: string | null;
  dayUp: boolean | null;
  high52: number | null;
  low52: number | null;
  /** close / 52-week high - 1 (zero or below) and close / 52-week low - 1 (zero or above). */
  fromHigh: number | null;
  fromLow: number | null;
  ret3m: number | null;
  benchRet3m: number | null;
  /** ret3m - benchRet3m. */
  rel3m: number | null;
};

export type Chip = {
  id: ChipId;
  label: string;
  light: Light;
  /** A short figure: "RSI 64", "1.8x usual". */
  value: string;
  /** One line of meaning, plain words. */
  line: string;
  /** The date a cross happened, when the chip names one. */
  date: string | null;
  /** The register id that tested this indicator's direction, or null when it was never tested. */
  testedBy: string | null;
};

export type IndicatorRead = { asOf: string; bars: number; facts: Facts; chips: Chip[] };

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const pctText = (x: number, digits = 0) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(digits)}%`;
const absPct = (x: number, digits = 0) => `${Math.abs(x * 100).toFixed(digits)}%`;

/** Keeps finished, positive, day-sorted bars, one per day (the later of two bars on a day wins). */
export function cleanBars(bars: readonly DayBar[]): DayBar[] {
  const byDay = new Map<string, DayBar>();
  for (const b of bars) if (b && typeof b.day === "string" && ok(b.close) && b.close > 0) byDay.set(b.day.slice(0, 10), { day: b.day.slice(0, 10), close: b.close, volume: ok(b.volume) && b.volume >= 0 ? b.volume : null });
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

/** The close at or before `day` in a day-sorted series, or null. */
function closeAtOrBefore(bars: readonly DayBar[], day: string): number | null {
  let lo = 0;
  let hi = bars.length - 1;
  let got: number | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].day <= day) {
      got = bars[mid].close;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return got;
}

/** Return over the `days` calendar days ending on `asOf`, from the close at or before each end. */
export function returnOver(bars: readonly DayBar[], asOf: string, days: number): number | null {
  if (!bars.length || bars[0].day > new Date(dayMs(asOf) - days * 86_400_000).toISOString().slice(0, 10)) return null;
  const end = closeAtOrBefore(bars, asOf);
  const start = closeAtOrBefore(bars, new Date(dayMs(asOf) - days * 86_400_000).toISOString().slice(0, 10));
  return end != null && start != null && start > 0 ? end / start - 1 : null;
}

const VOLUME_WHY: Partial<Record<MarketKind, string>> = {
  crypto: "Not read for coins: the volume in the source is a sum over some exchanges and not others.",
  futures: "Not read for futures: the front contract's volume drops at every roll.",
  fx: "Currency pairs have no volume.",
};

/** The facts every chip and the rule read. `bench`: SPY's daily closes (the strength chip); may be empty. */
export function factsOf(input: readonly DayBar[], kind: MarketKind, bench: readonly DayBar[] = []): Facts | null {
  const bars = cleanBars(input);
  const n = bars.length;
  if (n < 2) return null;
  const closes = bars.map((b) => b.close);
  const t = n - 1;
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  const r = rsi(closes, 14);
  const m = macd(closes);
  const close = closes[t];
  const a = s50[t];
  const b = s200[t];
  const trend = a == null || b == null ? null : close > a && a > b ? "up" : close < a && a < b ? "down" : "mixed";
  let cross: Cross | null = null;
  let crossAgo: number | null = null;
  for (let i = t; i >= 1 && i > t - 260; i--) {
    const x0 = s50[i - 1];
    const y0 = s200[i - 1];
    const x1 = s50[i];
    const y1 = s200[i];
    if (x0 == null || y0 == null || x1 == null || y1 == null) break;
    if (x0 <= y0 && x1 > y1) cross = { kind: "golden", day: bars[i].day };
    else if (x0 >= y0 && x1 < y1) cross = { kind: "death", day: bars[i].day };
    if (cross) {
      crossAgo = t - i;
      break;
    }
  }
  const mLine = m.macd[t];
  const mSig = m.signal[t];
  const macdUp = mLine == null || mSig == null ? null : mLine > mSig;
  let macdCross: Facts["macdCross"] = null;
  let macdCrossAgo: number | null = null;
  for (let i = t; i >= 1 && i > t - 260; i--) {
    const h0 = m.hist[i - 1];
    const h1 = m.hist[i];
    if (h0 == null || h1 == null) break;
    if ((h0 <= 0 && h1 > 0) || (h0 >= 0 && h1 < 0)) {
      macdCross = { dir: h1 > 0 ? "up" : "down", day: bars[i].day };
      macdCrossAgo = t - i;
      break;
    }
  }
  let volRatio: number | null = null;
  let volumeWhy: string | null = VOLUME_WHY[kind] ?? null;
  if (kind === "equity") {
    const last = bars[t].volume;
    const prior = bars.slice(Math.max(0, t - 20), t).map((x) => x.volume);
    const have = prior.filter((v): v is number => ok(v) && v > 0);
    if (ok(last) && last > 0 && have.length >= 15) volRatio = last / (have.reduce((s, v) => s + v, 0) / have.length);
    else volumeWhy = "No stored daily volume for this listing.";
  }
  const asOf = bars[t].day;
  const yearStart = new Date(dayMs(asOf) - RULE.yearDays * 86_400_000).toISOString().slice(0, 10);
  const year = bars.filter((x) => x.day > yearStart);
  const fullYear = bars[0].day <= yearStart;
  const high52 = fullYear ? Math.max(...year.map((x) => x.close)) : null;
  const low52 = fullYear ? Math.min(...year.map((x) => x.close)) : null;
  const ret3m = returnOver(bars, asOf, RULE.strengthDays);
  const benchClean = cleanBars(bench);
  const benchRet3m = benchClean.length ? returnOver(benchClean, asOf, RULE.strengthDays) : null;
  return {
    close,
    jump: newestJump(closes),
    sma50: a,
    sma200: b,
    trend,
    cross,
    crossAgo,
    rsi: r[t],
    macdUp,
    macdGap: mLine == null || mSig == null || !(close > 0) ? null : (mLine - mSig) / close,
    macdCross,
    macdCrossAgo,
    volRatio,
    volumeWhy: volRatio == null ? volumeWhy : null,
    dayUp: n >= 2 ? close > closes[t - 1] : null,
    high52,
    low52,
    fromHigh: high52 ? close / high52 - 1 : null,
    fromLow: low52 ? close / low52 - 1 : null,
    ret3m,
    benchRet3m,
    rel3m: ret3m != null && benchRet3m != null ? ret3m - benchRet3m : null,
  };
}

/**
 * sig8 (W14 of research/models1/audit.md): the chip names its convention. This RSI is Wilder's (indicators.ts rsi), as
 * on the Screener and in the test the chip cites; the Swing setups chip reads simple 14-change averages (signals.ts),
 * which sat in another of the 30/50/70 bands on 32% of 157,886 stock-days (research/sig8/audit.md).
 */
export const RSI_LABEL = "RSI (14, Wilder)";

/** The six chips, each with a traffic light and one line. `benchName`: what the strength chip compares with. */
export function chipsOf(f: Facts, benchName = "SPY"): Chip[] {
  const chips: Chip[] = [];
  // Trend.
  {
    const crossWords = f.cross ? ` The 50-day crossed ${f.cross.kind === "golden" ? "above" : "below"} the 200-day on ${f.cross.day} (${f.cross.kind === "golden" ? "golden" : "death"} cross).` : "";
    if (f.trend == null) chips.push({ id: "trend", label: "Trend", light: "grey", value: "too new", line: "Fewer than 200 daily closes, so the 200-day average is not known yet.", date: null, testedBy: INDICATOR_TEST_ID });
    else if (f.trend === "up") chips.push({ id: "trend", label: "Trend", light: "green", value: "uptrend", line: `Price is above its 50-day average, and that is above the 200-day.${crossWords}`, date: f.cross?.day ?? null, testedBy: INDICATOR_TEST_ID });
    else if (f.trend === "down") chips.push({ id: "trend", label: "Trend", light: "red", value: "downtrend", line: `Price is below its 50-day average, and that is below the 200-day.${crossWords}`, date: f.cross?.day ?? null, testedBy: INDICATOR_TEST_ID });
    else chips.push({ id: "trend", label: "Trend", light: "amber", value: "mixed", line: `Price and its 50- and 200-day averages are not lined up either way.${crossWords}`, date: f.cross?.day ?? null, testedBy: INDICATOR_TEST_ID });
  }
  // RSI(14).
  {
    const v = f.rsi;
    if (v == null) chips.push({ id: "rsi", label: RSI_LABEL, light: "grey", value: "–", line: "Not enough closes for a 14-day RSI.", date: null, testedBy: INDICATOR_TEST_ID });
    else if (v < RULE.rsiLow) chips.push({ id: "rsi", label: RSI_LABEL, light: "amber", value: v.toFixed(0), line: "Oversold (under 30): it fell hard lately. It can bounce or keep falling.", date: null, testedBy: INDICATOR_TEST_ID });
    else if (v > RULE.rsiHigh) chips.push({ id: "rsi", label: RSI_LABEL, light: "amber", value: v.toFixed(0), line: "Overbought (over 70): it rose hard lately. It can pause or keep rising.", date: null, testedBy: INDICATOR_TEST_ID });
    else if (v >= 50) chips.push({ id: "rsi", label: RSI_LABEL, light: "green", value: v.toFixed(0), line: "Between 50 and 70: recent gains outweigh losses, without being stretched.", date: null, testedBy: INDICATOR_TEST_ID });
    else chips.push({ id: "rsi", label: RSI_LABEL, light: "red", value: v.toFixed(0), line: "Between 30 and 50: recent losses outweigh gains.", date: null, testedBy: INDICATOR_TEST_ID });
  }
  // MACD.
  {
    const when = f.macdCross ? ` It crossed ${f.macdCross.dir === "up" ? "above" : "below"} on ${f.macdCross.day}.` : "";
    if (f.macdUp == null) chips.push({ id: "macd", label: "MACD", light: "grey", value: "–", line: "Not enough closes for MACD (12, 26, 9).", date: null, testedBy: INDICATOR_TEST_ID });
    else if (f.macdUp) chips.push({ id: "macd", label: "MACD", light: "green", value: "above signal", line: `The MACD line is above its signal line: short-term momentum is up.${when}`, date: f.macdCross?.day ?? null, testedBy: INDICATOR_TEST_ID });
    else chips.push({ id: "macd", label: "MACD", light: "red", value: "below signal", line: `The MACD line is below its signal line: short-term momentum is down.${when}`, date: f.macdCross?.day ?? null, testedBy: INDICATOR_TEST_ID });
  }
  // Volume.
  {
    const v = f.volRatio;
    if (v == null) chips.push({ id: "volume", label: "Volume", light: "grey", value: "not read", line: f.volumeWhy ?? "No volume.", date: null, testedBy: null });
    else if (v >= RULE.heavyVolume) chips.push({ id: "volume", label: "Volume", light: f.dayUp ? "green" : "red", value: `${v.toFixed(1)}x usual`, line: `Heavy: ${v.toFixed(1)} times its 20-day average, on a ${f.dayUp ? "rising" : "falling"} day.`, date: null, testedBy: null });
    else if (v <= 0.5) chips.push({ id: "volume", label: "Volume", light: "grey", value: `${v.toFixed(1)}x usual`, line: "Light: half its 20-day average or less. Few shares changed hands.", date: null, testedBy: null });
    else chips.push({ id: "volume", label: "Volume", light: "grey", value: `${v.toFixed(1)}x usual`, line: "Normal: near its 20-day average.", date: null, testedBy: null });
  }
  // 52-week range.
  {
    if (f.fromHigh == null || f.fromLow == null) chips.push({ id: "range52", label: "52-week range", light: "grey", value: "–", line: "Less than a year of closes.", date: null, testedBy: null });
    else if (f.fromHigh >= -0.05) chips.push({ id: "range52", label: "52-week range", light: "green", value: f.fromHigh === 0 ? "at the high" : `${absPct(f.fromHigh, 1)} below high`, line: `Near its 52-week high (within 5%). It is ${absPct(f.fromLow)} above the year's low.`, date: null, testedBy: null });
    else if (f.fromLow <= 0.1) chips.push({ id: "range52", label: "52-week range", light: "red", value: f.fromLow === 0 ? "at the low" : `${absPct(f.fromLow, 1)} above low`, line: `Near its 52-week low (within 10%). It is ${absPct(f.fromHigh)} below the year's high.`, date: null, testedBy: null });
    else chips.push({ id: "range52", label: "52-week range", light: "grey", value: `${absPct(f.fromHigh)} below high`, line: `In the middle of its year: ${absPct(f.fromHigh)} below the high, ${absPct(f.fromLow)} above the low.`, date: null, testedBy: null });
  }
  // Strength against the benchmark over 3 months.
  {
    const r = f.rel3m;
    if (r == null || f.ret3m == null || f.benchRet3m == null) chips.push({ id: "strength", label: `vs ${benchName}, 3 months`, light: "grey", value: "–", line: `Not enough closes here or for ${benchName} to compare 3 months.`, date: null, testedBy: null });
    else {
      const light: Light = r > 0.05 ? "green" : r < -0.05 ? "red" : "grey";
      const word = r > 0.05 ? "Stronger than" : r < -0.05 ? "Weaker than" : "In line with";
      chips.push({ id: "strength", label: `vs ${benchName}, 3 months`, light, value: `${pctText(r)} vs ${benchName}`, line: `${word} ${benchName}: ${pctText(f.ret3m)} against ${pctText(f.benchRet3m)} over 3 months.`, date: null, testedBy: null });
    }
  }
  return chips;
}

/** Facts and chips for one market's bars, or null with too few bars. */
export function indicatorRead(bars: readonly DayBar[], kind: MarketKind, bench: readonly DayBar[] = [], benchName = "SPY"): IndicatorRead | null {
  const clean = cleanBars(bars);
  const f = factsOf(clean, kind, bench);
  if (!f) return null;
  return { asOf: clean[clean.length - 1].day, bars: clean.length, facts: f, chips: chipsOf(f, benchName) };
}

export type RuleReading = { reading: Reading; why: string; /** Ranks readings of one kind: higher reads stronger. */ score: number };

/**
 * The indicator rule (COMPOSITE_ID), fixed 2026-12-14 before any outcome:
 *   Buy signal:  close > 50-day > 200-day, MACD above its signal, RSI 40-70, and stronger than SPY over 3 months.
 *   Sell signal: close < 50-day < 200-day, MACD below its signal, RSI 30-60, and weaker than SPY over 3 months.
 *   Watch:       neither, and one of: a golden or death cross in the last 10 bars; a MACD cross in the last 3 bars;
 *                RSI under 30 or over 70; within 3% of the 52-week high on 1.5 times usual volume (stocks).
 *   No signal:   none of these.
 * Null: fewer than 210 closes, or no 3-month comparison with SPY (the rule is not read).
 */
export function indicatorRule(f: Facts, bars: number): RuleReading | null {
  if (f.jump) return null; // ratings4: an unconfirmed jump of more than 3x on the newest close is not read
  if (bars < RULE.minBars || f.trend == null || f.rsi == null || f.macdUp == null || f.rel3m == null) return null;
  const rsiV = f.rsi;
  if (f.trend === "up" && f.macdUp && rsiV >= RULE.rsiBuy[0] && rsiV <= RULE.rsiBuy[1] && f.rel3m > 0)
    return { reading: "buy", why: `Uptrend (price above its 50- and 200-day averages), MACD above its signal, RSI ${rsiV.toFixed(0)}, and stronger than SPY over 3 months.`, score: f.rel3m };
  if (f.trend === "down" && !f.macdUp && rsiV >= RULE.rsiSell[0] && rsiV <= RULE.rsiSell[1] && f.rel3m < 0)
    return { reading: "sell", why: `Downtrend (price below its 50- and 200-day averages), MACD below its signal, RSI ${rsiV.toFixed(0)}, and weaker than SPY over 3 months.`, score: -f.rel3m };
  const watch: string[] = [];
  if (f.cross && f.crossAgo != null && f.crossAgo < RULE.crossLookback) watch.push(`a ${f.cross.kind} cross on ${f.cross.day}`);
  if (f.macdCross && f.macdCrossAgo != null && f.macdCrossAgo < RULE.macdCrossLookback) watch.push(`MACD crossed ${f.macdCross.dir === "up" ? "above" : "below"} its signal on ${f.macdCross.day}`);
  if (rsiV < RULE.rsiLow) watch.push(`RSI ${rsiV.toFixed(0)} (oversold)`);
  if (rsiV > RULE.rsiHigh) watch.push(`RSI ${rsiV.toFixed(0)} (overbought)`);
  if (f.fromHigh != null && f.fromHigh >= -RULE.nearHigh && f.volRatio != null && f.volRatio >= RULE.heavyVolume) watch.push(`within 3% of its 52-week high on ${f.volRatio.toFixed(1)} times usual volume`);
  if (watch.length) return { reading: "watch", why: `Not lined up for a buy or sell reading, but: ${watch.join("; ")}.`, score: watch.length };
  return { reading: "none", why: "Trend, momentum and strength do not line up either way, and nothing unusual happened.", score: 0 };
}

// ------------------------------------------------------------------------------------------------ the record line

/** A rule's record as the card shows it. `tested` false: "not tested yet", and no figure is shown. */
export type RuleRecord = {
  registerId: string;
  tested: boolean;
  /** "no edge after costs", "edge before costs only", "real edge after costs", "not tested yet". */
  verdict: string;
  /** Hit rate when the test gives one (0.54), else null. */
  hit: number | null;
  /** Base rate the hit rate is compared with, when given. */
  baseHit: number | null;
  /** Cases, in the test's own words ("19,347 stock-weeks"). */
  cases: string | null;
  /** The measured effect in the test's own words, when it gives one. */
  effect: string | null;
  horizon: string;
  /** The date the result was judged (results file's run date), or null. */
  judged: string | null;
  /** sig22: a coin, future, index or currency: the words about the rule's own test in that market (sig22/shown.ts). */
  past?: PastWords;
};

export const untested = (registerId: string, horizon: string): RuleRecord => ({ registerId, tested: false, verdict: "not tested yet", hit: null, baseHit: null, cases: null, effect: null, horizon, judged: null });

/** sig22: the indicator rule's record for a market: its own past-price test on a coin, future or currency; the stocks' running entry on a stock or fund. */
export const ruleRecordFor = (kind: MarketKind, id: string): RuleRecord => pastRecord(kind, id, COMPOSITE_ID) ?? untested(COMPOSITE_ID, INDICATOR_HORIZON);

/** The record in one short line: "Tested: no edge after costs · hit 54% vs 54% base · 19,347 cases · 5 sessions · judged 2026-12-06". */
export function recordLine(r: RuleRecord): string {
  if (r.past) return r.past.line;
  if (!r.tested) return `Not tested yet · registered before any outcome · horizon ${r.horizon}`;
  const parts = [`Tested: ${r.verdict}`];
  if (r.hit != null) parts.push(`hit ${Math.round(r.hit * 100)}%${r.baseHit != null ? ` vs ${Math.round(r.baseHit * 100)}% base rate` : ""}`);
  if (r.effect) parts.push(r.effect);
  if (r.cases) parts.push(r.cases);
  parts.push(`horizon ${r.horizon}`);
  if (r.judged) parts.push(`judged ${r.judged}`);
  return parts.join(" · ");
}

/** A tested rule from Today's board that fires for this market. */
export type FiringRule = {
  id: string; name: string; record: RuleRecord;
  /** sig2: the session the firing was read for (a learned rule: its ratings view's day), when known. */
  day?: string;
};

export type CardReading = {
  reading: Reading;
  word: string;
  light: Light;
  /** Which rule fired, in one sentence. */
  sentence: string;
  /** The rule whose record is shown. */
  ruleName: string;
  record: RuleRecord;
  /** Other rules that also fired (tested board rules, or the indicator rule's own reading). */
  also: Array<{ name: string; reading: Reading; record: RuleRecord }>;
};

export const INDICATOR_RULE_NAME = "Indicator rule (trend, MACD, RSI, strength vs SPY)";
const INDICATOR_HORIZON = "20 trading days";

/** Verdicts that count as a pass for a buy or sell word (edge ledger: only a real edge after costs; a test: passed). */
export const PASSING_VERDICTS: readonly string[] = ["real edge after costs", "passed"];
/** True only for a judged record whose verdict is a pass. "no edge", "edge before costs only", failed and untested are not. */
export const recordPasses = (r: RuleRecord): boolean => r.tested && PASSING_VERDICTS.includes(r.verdict);

/** How a board rule that fired is worded when its record is not a pass: "tested: no edge", or "not tested yet". */
export const boardRuleNote = (r: RuleRecord): string => (r.tested ? `tested: ${r.verdict}` : "not tested yet");

/**
 * The card's reading (stage 2, owner: "make sure everything is being displayed accurately"). A buy or sell word comes
 * only from (a) a board rule whose judged record is a pass, or (b) the indicator rule, whose record says "not tested yet".
 *   1. A passing board rule fired: Buy signal, unless the indicator rule reads Sell (then Watch: the rules disagree).
 *   2. Else the indicator rule reads Buy or Sell: that reading, marked not tested yet; board rules that fired are listed
 *      under it as Watch with their own record ("tested: no edge").
 *   3. Else a board rule fired whose record is not a pass: Watch, with "tested: no edge" (or "not tested yet") beside it.
 *   4. Else the indicator rule's Watch or No signal; with too few closes, No signal and why.
 */
export function cardReading(rule: RuleReading | null, firing: readonly FiringRule[], ruleRecord: RuleRecord = untested(COMPOSITE_ID, INDICATOR_HORIZON)): CardReading {
  const ruleAlso = rule ? [{ name: INDICATOR_RULE_NAME, reading: rule.reading, record: ruleRecord }] : [];
  const passing = firing.filter((f) => recordPasses(f.record));
  const weak = firing.filter((f) => !recordPasses(f.record));
  const weakAlso = weak.map((f) => ({ name: f.name, reading: "watch" as Reading, record: f.record }));
  if (passing.length) {
    const [first, ...rest] = passing;
    const others = [...rest.map((f) => ({ name: f.name, reading: "buy" as Reading, record: f.record })), ...weakAlso];
    if (rule?.reading === "sell")
      return { reading: "watch", word: READING_WORDS.watch, light: READING_LIGHT.watch, sentence: `Rules disagree: "${first.name}" picked it today, but the indicator rule reads a sell. ${rule.why}`, ruleName: first.name, record: first.record, also: [...others, ...ruleAlso] };
    return { reading: "buy", word: READING_WORDS.buy, light: READING_LIGHT.buy, sentence: `"${first.name}" picked it on today's board, and its test passed.`, ruleName: first.name, record: first.record, also: [...others, ...ruleAlso] };
  }
  if (rule && (rule.reading === "buy" || rule.reading === "sell"))
    return { reading: rule.reading, word: READING_WORDS[rule.reading], light: READING_LIGHT[rule.reading], sentence: `${rule.why} ${ruleRecord.past?.sentence ?? "This rule is not tested yet."}`, ruleName: INDICATOR_RULE_NAME, record: ruleRecord, also: weakAlso };
  if (weak.length) {
    const [first, ...rest] = weak;
    return {
      reading: "watch",
      word: READING_WORDS.watch,
      light: READING_LIGHT.watch,
      sentence: `"${first.name}" picked it on today's board, but its record is not a pass (${boardRuleNote(first.record)}), so it reads Watch.`,
      ruleName: first.name,
      record: first.record,
      also: [...rest.map((f) => ({ name: f.name, reading: "watch" as Reading, record: f.record })), ...ruleAlso],
    };
  }
  if (!rule) return { reading: "none", word: READING_WORDS.none, light: READING_LIGHT.none, sentence: "Too few daily closes to read the indicator rule (it needs 210 and 3 months of SPY), and no tested rule picked it today.", ruleName: INDICATOR_RULE_NAME, record: ruleRecord, also: [] };
  return { reading: rule.reading, word: READING_WORDS[rule.reading], light: READING_LIGHT[rule.reading], sentence: rule.why, ruleName: INDICATOR_RULE_NAME, record: ruleRecord, also: [] };
}

/** One number to sort a list by signal: buy first (strongest first), then watch, no signal, sell last. */
export function signalRank(reading: Reading | null | undefined, score = 0): number | null {
  if (!reading) return null;
  const s = Math.max(-0.99, Math.min(0.99, Number.isFinite(score) ? score : 0));
  return reading === "buy" ? 3 + s : reading === "watch" ? 2 + s / 10 : reading === "none" ? 1 : 0 + (1 - s) / 10;
}

/** The compact form a stored view keeps per market (the list column and the Today strip read it). */
/** `tested`: the reading's own rule has a passing judged record (recordPasses). `note`: that rule's record in a few words. */
export type SignalLite = {
  s: string; n: string; r: Reading; score: number; why: string; rule: string; tested: boolean; note?: string; close: number; day: string;
  /** stage 3: the binary verdict code (VerdictCode) and its one short reason. Absent on rows stored before stage 3. */
  v?: VerdictCode; reason?: string;
};

// ------------------------------------------------------------------------------------- coins and futures, stored

/** What the breakout collector keeps per coin or future (and SPY) at read time: the facts without the SPY comparison. */
export type StoredFacts = { facts: Facts; bars: number; /** SPY only: its closes over the last ~130 days, so each market's strength is measured over its own dates. */ tail?: DayBar[] };

/** The facts of a 2-year daily chart as the breakout collector reads it (days, closes, volumes). */
export function storedFactsOf(chart: { days: readonly string[]; close: readonly number[]; volume?: readonly number[] | null }, kind: MarketKind, keepTail = false): StoredFacts | null {
  const bars: DayBar[] = chart.days.map((d, i) => ({ day: d, close: chart.close[i], volume: chart.volume?.[i] ?? null }));
  const f = factsOf(bars, kind, []);
  if (!f) return null;
  const clean = cleanBars(bars);
  return keepTail ? { facts: f, bars: clean.length, tail: clean.slice(-130).map((b) => ({ day: b.day, close: b.close })) } : { facts: f, bars: clean.length };
}

/**
 * The stored coins' and futures' readings (kv "signals1-assets"): each read's facts with SPY's return over the SAME
 * calendar days added (stage 2: SPY's close at or before each end of the market's own 91-day window, as the page card
 * does), through the indicator rule. Without SPY's stored closes, the strength comparison and the rule are not read.
 */
export function assetSignalRows(day: string, reads: ReadonlyArray<{ id: string; name: string; kind: string; barDay: string; close: number; s1?: StoredFacts | null }>): SignalLite[] {
  const spyTail = reads.find((r) => r.id === "SPY")?.s1?.tail ?? [];
  const out: SignalLite[] = [];
  for (const r of reads) {
    if ((r.kind !== "crypto" && r.kind !== "futures") || !r.s1) continue;
    const row = storedRowOf(r.id, r.name, r.barDay || day, r.close, r.s1, spyTail, r.kind);
    if (row) out.push(row);
  }
  return out;
}

/** One stored market's row: its facts with SPY's return over the same calendar days, through the indicator rule. Null when the rule does not read it. */
function storedRowOf(id: string, name: string, asOf: string, close: number, s1: StoredFacts, spyTail: readonly DayBar[], kind: MarketKind): SignalLite | null {
  const spy = spyTail.length ? returnOver(spyTail, asOf, RULE.strengthDays) : null;
  const f: Facts = { ...s1.facts, benchRet3m: spy, rel3m: spy != null && s1.facts.ret3m != null ? s1.facts.ret3m - spy : null };
  const rule = indicatorRule(f, s1.bars);
  if (!rule) return null;
  const card = cardReading(rule, [], ruleRecordFor(kind, id));
  const v = verdictOf(card, rule, f);
  return { s: id, n: name, r: card.reading, score: Math.round(rule.score * 1e4) / 1e4, why: card.sentence, rule: card.ruleName, tested: false, note: v.honesty, close, day: asOf, v: v.code, reason: v.reason };
}

/** How old a coin's newest daily close may be (calendar days before the day it is read for) and still be read. */
export const COIN_STALE_DAYS = 3;
/** tabs11: a world stock index trades on its exchange's days only, so a weekend plus a holiday is allowed. */
export const INDEX_STALE_DAYS = 6;

/** tabs11: a world stock index (signals world step), through the SAME rule and SPY comparison as a coin or a future. */
export function indexSignalOf(c: { id: string; name: string; bars: readonly DayBar[] }, spy: readonly DayBar[], day: string): { row: SignalLite } | { why: string } {
  return coinSignalOf({ ...c, source: "Yahoo Finance" }, spy, day, { kind: "futures", staleDays: INDEX_STALE_DAYS });
}

/**
 * tabs9: a coin the breakout collector does not read, from its own exchange's daily closes (the source its page's chart
 * reads). The SAME facts, SPY comparison and indicator rule as the stored coins (storedRowOf), so a coin reads alike
 * whichever step read it. Either the row, or why the rule could not read it, in words. `day` is the last finished UTC
 * day; a bar on or after it is the running day and is left out.
 */
export function coinSignalOf(c: { id: string; name: string; bars: readonly DayBar[]; source: string }, spy: readonly DayBar[], day: string, opts: { kind?: MarketKind; staleDays?: number } = {}): { row: SignalLite } | { why: string } {
  const stale = opts.staleDays ?? COIN_STALE_DAYS;
  const bars = cleanBars(c.bars).filter((b) => b.day <= day);
  if (!bars.length) return { why: `No daily closes from ${c.source}.` };
  const last = bars[bars.length - 1];
  if (dayMs(day) - dayMs(last.day) > stale * 86_400_000) return { why: `Its newest daily close from ${c.source} is ${last.day}, more than ${stale} days old.` };
  if (bars.length < RULE.minBars) return { why: `Only ${bars.length} daily closes from ${c.source} (since ${bars[0].day}); the rule needs ${RULE.minBars}.` };
  const s1 = storedFactsOf({ days: bars.map((b) => b.day), close: bars.map((b) => b.close), volume: bars.map((b) => b.volume ?? 0) }, opts.kind ?? "crypto");
  if (!s1) return { why: `Its daily closes from ${c.source} could not be read.` };
  if (!spy.length || returnOver(spy, last.day, RULE.strengthDays) == null) return { why: "No stored SPY closes reach back 3 months, so the strength part of the rule cannot be read." };
  const row = storedRowOf(c.id, c.name, last.day, last.close, s1, spy, opts.kind ?? "crypto");
  return row ? { row } : { why: `Its daily closes from ${c.source} do not give every part of the rule (trend, RSI, MACD or 3-month strength).` };
}

// ------------------------------------------------------------------------------------------------ the binary verdict
//
// stage 3 (owner, 2026-12-14: "You need To clearly indicate if something is a buy or not"). Display only: the register
// entry and the rule above do not change. Every card reading maps to exactly one of BUY or NOT A BUY.
//   BUY        the card reads Buy: the indicator rule says Buy, or a board rule with a passing tested record fired, and
//              no Sell disagrees (cardReading already turns a disagreement into Watch).
//   NOT A BUY  everything else, with one short reason.
// The strength word: "strong" when every buy condition holds by the margins below, otherwise "weak".

/** How far past each buy condition "strong" needs. Fixed here and tested; display only. */
export const STRONG_MARGIN = {
  /** close at least 2% above its 50-day average, and the 50-day at least 2% above the 200-day. */
  aboveSma: 0.02,
  /** MACD line above its signal by at least 0.2% of the price. */
  macdGap: 0.002,
  /** RSI at least 5 points inside the 40-70 band (45-65). */
  rsiInside: 5,
  /** At least 5 points stronger than SPY over 3 months. */
  rel3m: 0.05,
} as const;

/** Whether every indicator buy condition holds by its margin. Missing facts are never strong. */
export function strongBuy(f: Facts | null | undefined): boolean {
  if (!f || f.sma50 == null || f.sma200 == null || f.rsi == null || f.rel3m == null || f.macdGap == null) return false;
  const m = STRONG_MARGIN;
  return (
    f.close >= f.sma50 * (1 + m.aboveSma) &&
    f.sma50 >= f.sma200 * (1 + m.aboveSma) &&
    f.macdGap >= m.macdGap &&
    f.rsi >= RULE.rsiBuy[0] + m.rsiInside &&
    f.rsi <= RULE.rsiBuy[1] - m.rsiInside &&
    f.rel3m >= m.rel3m
  );
}

/**
 * One number per market for lists and stored views: 2 strong BUY, 1 weak BUY; NOT A BUY as a negative reason code:
 * -1 sell signal, -2 rules disagree, -3 watch, -4 tested rule with no edge, -5 rule not tested yet, -6 no signal,
 * -7 not enough data. -11 to -24 (buys6): a stock the indicator rule reads BUY that the stricter rule the pages show does
 * not, with the first condition it misses (buys6/shown.ts). They are only ever drawn, never stored in a record.
 */
export type MissCode = -11 | -12 | -13 | -14 | -15 | -16 | -17 | -18 | -19 | -20 | -21 | -22 | -23 | -24;
export type VerdictCode = 2 | 1 | -1 | -2 | -3 | -4 | -5 | -6 | -7 | MissCode;
export const REASON_WORDS: Record<number, string> = {
  [-1]: "Sell signal",
  [-2]: "rules disagree",
  [-3]: "watch",
  [-4]: "tested rule with no edge",
  [-5]: "rule picked it, not tested yet",
  [-6]: "no signal",
  [-7]: "not enough data",
  [-11]: "SPY is not above its 200-day average",
  [-12]: "the uptrend is weak, not strong",
  [-13]: "under $5 a share",
  [-14]: "usual daily trading not known",
  [-15]: "trades under $20M a day",
  [-16]: "on the likely-laggard list",
  [-17]: "near its trust cash, not the business",
  [-18]: "the company's other share class is read instead",
  [-19]: "under a year of closes stored",
  [-20]: "more than 5% below its 52-week high",
  [-21]: "not in the stricter check for this close yet",
  // e2e15: the other reasons a 52-week high cannot be read (it said "under a year of clean closes" for all of them).
  [-22]: "no close stored for this session",
  [-23]: "a share split in the last year, so no clean 52-week high",
  [-24]: "a faulty stored close in the last year, so no clean 52-week high",
};
export const isBuyCode = (v: number | null | undefined): boolean => v === 1 || v === 2;

export type Verdict = {
  buy: boolean;
  word: "BUY" | "NOT A BUY";
  strength: "strong" | "weak" | null;
  code: VerdictCode;
  /** NOT A BUY: one short reason ("Sell signal", "watch: MACD crossed 2 days ago"); BUY: "" . */
  reason: string;
  /** The finer reading, kept as a small second line. */
  reading: Reading;
  /** One small honesty line: the record of the rule behind the verdict. */
  honesty: string;
};

/** The first watch condition, in a few words ("MACD crossed 2 days ago"). */
export function watchShort(f: Facts): string | null {
  const ago = (n: number) => (n === 0 ? "today" : n === 1 ? "1 day ago" : `${n} days ago`);
  if (f.macdCross && f.macdCrossAgo != null && f.macdCrossAgo < RULE.macdCrossLookback) return `MACD crossed ${ago(f.macdCrossAgo)}`;
  if (f.cross && f.crossAgo != null && f.crossAgo < RULE.crossLookback) return `${f.cross.kind} cross ${ago(f.crossAgo)}`;
  if (f.rsi != null && f.rsi < RULE.rsiLow) return `RSI ${f.rsi.toFixed(0)}, oversold`;
  if (f.rsi != null && f.rsi > RULE.rsiHigh) return `RSI ${f.rsi.toFixed(0)}, overbought`;
  if (f.fromHigh != null && f.fromHigh >= -RULE.nearHigh && f.volRatio != null && f.volRatio >= RULE.heavyVolume) return "near its 52-week high on heavy volume";
  return null;
}

/** The date the indicator rule is first judged at the latest (register 2026-12-14-signals1-indicator-rule-forward). */
export const INDICATOR_JUDGED_BY = "2027-06-30";

export function honestyLine(r: RuleRecord): string {
  if (r.past) return r.past.short;
  if (!r.tested) return r.registerId === COMPOSITE_ID ? `Rule not tested yet · judged by ${INDICATOR_JUDGED_BY}` : "Rule not tested yet";
  return `Tested: ${r.verdict}${r.cases ? `, ${r.cases}` : ""}`;
}

/** The binary verdict for a card reading. `rule` and `facts` give the strength and the watch reason. */
export function verdictOf(card: CardReading, rule: RuleReading | null, facts: Facts | null): Verdict {
  const honesty = honestyLine(card.record);
  // ratings4: an unconfirmed jump of more than 3x on the newest close is not rated, whatever a rule read.
  if (facts?.jump) return { buy: false, word: "NOT A BUY", strength: null, code: -7, reason: jumpReason(facts.jump), reading: card.reading, honesty };
  if (card.reading === "buy") {
    const strong = rule?.reading === "buy" && strongBuy(facts);
    return { buy: true, word: "BUY", strength: strong ? "strong" : "weak", code: strong ? 2 : 1, reason: "", reading: "buy", honesty };
  }
  const not = (code: VerdictCode, reason = REASON_WORDS[code]): Verdict => ({ buy: false, word: "NOT A BUY", strength: null, code, reason, reading: card.reading, honesty });
  if (card.reading === "sell") return not(-1);
  if (card.reading === "watch") {
    if (/^Rules disagree/.test(card.sentence)) return not(-2);
    if (card.ruleName !== INDICATOR_RULE_NAME) return card.record.tested ? not(-4, `tested rule with ${card.record.verdict}`) : not(-5);
    const w = facts ? watchShort(facts) : null;
    return not(-3, w ? `watch: ${w}` : "watch");
  }
  return rule ? not(-6) : not(-7);
}

/** Sort rank for lists: strong BUY, then weak BUY (each by score), then NOT A BUY (watch, no signal, sell). */
export function verdictRank(code: number | null | undefined, reading: Reading | null | undefined, score = 0): number | null {
  if (code == null && !reading) return null;
  const s = Math.max(-0.99, Math.min(0.99, Number.isFinite(score) ? score : 0));
  if (code === 2) return 5 + s;
  if (code === 1 || (code == null && reading === "buy")) return 4 + s;
  return signalRank(reading === "buy" ? "watch" : reading, score);
}
