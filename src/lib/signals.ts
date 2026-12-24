import { RSI_FLAT } from "./rsi-flat.ts";
import { fmtSignedPct } from "../components/ui/format.ts";
import { signedFixed } from "./signed-text.ts";
// A "state" here is a description of where price sits against its averages.
// Nothing in this file is an order. No rule here has earned the word "enter":
// scripts/backtest.mjs scores every state this file can report.
export type Stance = "enter" | "exit" | "wait";

/** A daily bar. The high, low, open and volume are present when the feed supplied them. */
export type Bar = { t: number; c: number; h?: number; l?: number; o?: number; v?: number };

export type Pattern = "pullback" | "other-entry" | "trend-break" | "stretched" | "none";

/** The title analyze gives a pullback when its market (the S&P, or Bitcoin for coins) is under its 50-day. */
export const PULLBACK_MARKET_DOWN = "Pullback, market down";

/** Whether a scored row is a pullback whose market was under its 50-day. A pullback with the market above it, or not checked, is not. */
export const pullbackMarketDown = (s: { pattern: Pattern; title: string }): boolean => s.pattern === "pullback" && s.title === PULLBACK_MARKET_DOWN;

/**
 * The daily bars with an unfinished last bar left out, so a pattern is read on closes, not on a price in the middle
 * of a session. Stocks and funds: a bar dated on a New York day whose session has not closed (`closedThrough` is the
 * newest closed session, from nyse-calendar's lastClosedSession). Coins: a bar dated on the current UTC day, which is
 * still running. Other kinds are returned as they are. Also returns the date of the last bar kept.
 */
export function finishedBars<T extends { t: number }>(bars: T[], kind: "equity" | "crypto" | "fx" | "futures", nowMs: number, closedThrough: string): { bars: T[]; day: string | null; dropped: boolean } {
  const dayOf = (bar: T) => new Date(bar.t).toISOString().slice(0, 10);
  const last = bars[bars.length - 1];
  let drop = false;
  if (last) {
    if (kind === "crypto") drop = dayOf(last) >= new Date(nowMs).toISOString().slice(0, 10);
    else if (kind === "equity") drop = dayOf(last) > closedThrough;
  }
  const kept = drop ? bars.slice(0, -1) : bars;
  const tail = kept[kept.length - 1];
  return { bars: kept, day: tail ? dayOf(tail) : null, dropped: drop };
}

export type Signal = {
  stance: Stance;
  pattern: Pattern;
  title: string;
  why: string;
  score: number;
  factors: string[];
  rsi: number | null;
  smaFast: number | null;
  smaSlow: number | null;
  above50: boolean;
  change20: number | null;
  /** Last close minus 1.5 average daily moves. A volatility band, not a tested stop. */
  stop: number | null;
  /** Last close plus 2.2 average daily moves. A volatility band, not a price target. */
  target: number | null;
  last: number;
  /** How often a trend break or stretch was followed by a drop of one move before a rise of 1.2. */
  exitHitRate: number | null;
  exitSamples: number;
  exitRight: number;
  /** The same drop-before-rise test on any day of the same history, one day per eight sessions. */
  exitBaseRate: number | null;
  exitBaseSamples: number;
  reads: Read[];
  upOdds: number | null;
  upSamples: number;
  kept: string[];
};

export type Read = {
  name: string;
  bias: "up" | "down" | "flat";
  detail: string;
};

export function smaAt(values: number[], end: number, n: number): number | null {
  if (end + 1 < n) return null;
  let sum = 0;
  for (let i = end - n + 1; i <= end; i++) sum += values[i];
  return sum / n;
}

// A plain 14-session average of gains over losses. Charting sites usually show
// Wilder's smoothed version, which reads a few points differently.
function rsiAt(values: number[], end: number, n = 14): number | null {
  if (end < n) return null;
  let gain = 0;
  let loss = 0;
  for (let i = end - n + 1; i <= end; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  if (loss === 0) return gain === 0 ? RSI_FLAT : 100; // a flat window: owner default (rsi-flat.ts)
  const rs = gain / n / (loss / n);
  return 100 - 100 / (1 + rs);
}

// Average absolute close-to-close move. Only closes are loaded, so this is
// smaller than a true range that uses each day's high and low.
export function moveAt(values: number[], end: number, n = 14): number | null {
  if (end < n) return null;
  let sum = 0;
  for (let i = end - n + 1; i <= end; i++) sum += Math.abs(values[i] - values[i - 1]);
  return sum / n;
}

export type Snap = {
  stance: Stance;
  pattern: Pattern;
  title: string;
  why: string;
  score: number;
  factors: string[];
  rsi: number | null;
  smaFast: number | null;
  smaSlow: number | null;
  atr: number | null;
  last: number;
  /** null when no market series was supplied, so nothing is claimed about it. */
  marketUp: boolean | null;
};

/** `market` must be aligned to `closes`, one value per bar (see alignMarket). */
export function snapAt(closes: number[], end: number, market?: number[], marketLabel = "the S&P"): Snap | null {
  if (end < 55) return null;
  const last = closes[end];
  const smaFast = smaAt(closes, end, 20);
  const smaSlow = smaAt(closes, end, 50);
  const smaFastPrev = smaAt(closes, end - 5, 20);
  const r = rsiAt(closes, end, 14);
  const atr = moveAt(closes, end, 14);
  if (smaFast == null || smaSlow == null || atr == null || atr <= 0) return null;

  const rising = smaFastPrev != null && smaFast > smaFastPrev;
  const above50 = last > smaSlow;
  const fastOverSlow = smaFast > smaSlow;
  const above20 = last > smaFast;
  const extension = (last - smaFast) / atr;
  const notChasing = extension < 1.15;
  const pullback = above50 && fastOverSlow && rising && extension >= -0.35 && extension <= 0.55;
  const rsiOk = r != null && r >= 40 && r <= 66;
  const sma200 = smaAt(closes, end, 200);
  const washed = r != null && r <= 34 && last > closes[end - 1];
  const heldLong = sma200 != null ? last > sma200 : above50;
  const washout = washed && heldLong && extension > -1.6;

  const usable = market != null && market.length === closes.length;
  let rs = false;
  if (usable && market[end - 20] > 0) {
    const stockRet = (last - closes[end - 20]) / closes[end - 20];
    const marketRet = (market[end] - market[end - 20]) / market[end - 20];
    rs = stockRet - marketRet > 0.03 && above50 && r != null && r >= 42 && r <= 68 && notChasing;
  }
  let priorHigh = closes[end - 20];
  for (let i = end - 19; i < end; i++) if (closes[i] > priorHigh) priorHigh = closes[i];
  const breakout = last > priorHigh && above50 && fastOverSlow && notChasing && (r == null || r < 72);

  const factors: string[] = [];
  let score = 0;
  if (above50) {
    score += 1;
    factors.push("Above the 50-day average");
  }
  if (fastOverSlow && rising) {
    score += 2;
    factors.push("20-day average is rising and above the 50-day");
  }
  if (pullback && rsiOk) {
    score += 3;
    factors.push("Pullback into the 20-day, RSI not stretched");
  } else if (breakout && rsiOk) {
    score += 2;
    factors.push("Close through the prior 20-day high, RSI still workable");
  }
  if (r != null && r >= 74) factors.push("RSI is hot");
  if (!above20 && above50) factors.push("Slipped under the 20-day");

  // Price under a 20-day average that has stopped rising.
  const trendBreak = last < smaFast && smaFastPrev != null && smaFast <= smaFastPrev;
  const blown = r != null && r >= 78 && extension > 1.4;

  let marketUp: boolean | null = null;
  if (usable) {
    const market50 = smaAt(market, end, 50);
    if (market50 != null) marketUp = market[end] > market50;
  }

  let stance: Stance = "wait";
  let pattern: Pattern = "none";
  let title = "No pattern";
  let why = "The trend, the pullback, and momentum do not line up.";

  if (pullback && rsiOk) {
    pattern = "pullback";
    title = marketUp === false ? PULLBACK_MARKET_DOWN : "Pullback pattern";
    const name = `${marketLabel[0].toUpperCase()}${marketLabel.slice(1)}`;
    const marketNote =
      marketUp == null
        ? "No market series was loaded, so the market filter was not checked."
        : marketUp
          ? `${name} is above its 50-day.`
          : `${name} is under its 50-day.`;
    why = `Price is back at a rising 20-day with RSI (14, simple averages) in the middle of its range. ${marketNote} This pattern did not beat its own base rate when it was scored (see Tests). It is not a buy.`;
  } else if ((breakout && rsiOk && score >= 5) || rs || washout) {
    pattern = "other-entry";
    title = "Old entry shape";
    why = "This is a breakout, a relative-strength lead, or a washout bounce. None of those has a scored result that beats its base rate. It is not a buy.";
  } else if (trendBreak || blown) {
    stance = "exit";
    pattern = blown ? "stretched" : "trend-break";
    title = blown ? "Stretched" : "Trend break";
    why = blown
      ? "Price is far above the 20-day and RSI (14, simple averages) is extreme. That is a description. Whether it gives the move back was not tested, so this is not a sell call."
      : "Price is under a 20-day average that has stopped rising. That is a description, not a sell call.";
    score = Math.max(0, 6 - score);
  }

  return { stance, pattern, title, why, score, factors, rsi: r, smaFast, smaSlow, atr, last, marketUp };
}

function ema(values: number[], n: number): number[] {
  const out: number[] = [];
  const k = 2 / (n + 1);
  let prev = values[0];
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

export function readsFor(closes: number[], market?: number[], marketLabel = "the S&P"): Read[] {
  const end = closes.length - 1;
  const last = closes[end];
  const out: Read[] = [];
  const s50 = smaAt(closes, end, 50);
  const s200 = smaAt(closes, end, 200);
  const s20 = smaAt(closes, end, 20);
  const r = rsiAt(closes, end, 14);
  if (s50 != null) {
    out.push({
      name: "50-day trend",
      bias: last > s50 ? "up" : "down",
      detail: last > s50 ? "Price is above the 50-day" : "Price is below the 50-day",
    });
  }
  if (s200 != null) {
    out.push({
      name: "200-day trend",
      bias: last > s200 ? "up" : "down",
      detail: last > s200 ? "Long trend is up" : "Long trend is down",
    });
  }
  if (closes.length > 21) {
    const ch = (last - closes[end - 20]) / closes[end - 20];
    out.push({
      name: "20-day momentum",
      bias: ch > 0.02 ? "up" : ch < -0.02 ? "down" : "flat",
      detail: `${signedFixed(ch * 100, 1)}% over 20 sessions`,
    });
  }
  if (r != null) {
    out.push({
      name: "RSI 14 (simple)",
      bias: r >= 55 && r < 70 ? "up" : r <= 40 ? "down" : "flat",
      detail: r >= 70 ? `${r.toFixed(0)}, stretched` : r <= 30 ? `${r.toFixed(0)}, washed out` : `${r.toFixed(0)}`,
    });
  }
  if (closes.length > 35) {
    const e12 = ema(closes, 12);
    const e26 = ema(closes, 26);
    const macd = e12.map((v, i) => v - e26[i]);
    const signal = ema(macd, 9);
    const hist = macd[end] - signal[end];
    const prev = macd[end - 1] - signal[end - 1];
    out.push({
      name: "MACD",
      bias: hist > 0 && hist > prev ? "up" : hist < 0 && hist < prev ? "down" : "flat",
      detail: hist > 0 ? "Histogram is positive" : "Histogram is negative",
    });
  }
  if (s20 != null && end >= 20) {
    let variance = 0;
    for (let i = end - 19; i <= end; i++) {
      const d = closes[i] - s20;
      variance += d * d;
    }
    const sd = Math.sqrt(variance / 20);
    const upper = s20 + 2 * sd;
    const lower = s20 - 2 * sd;
    const outside = last > upper || last < lower;
    out.push({
      name: "Bollinger",
      bias: outside ? "flat" : last > s20 ? "up" : "down",
      detail: last > upper ? "Above the upper band, extended" : last < lower ? "Below the lower band, stretched down" : "Inside the bands",
    });
  }
  if (market && market.length === closes.length && closes.length > 21 && market[end - 20] > 0) {
    const a = (last - closes[end - 20]) / closes[end - 20];
    const b = (market[end] - market[end - 20]) / market[end - 20];
    const gap = a - b;
    out.push({
      name: "Vs market",
      bias: gap > 0.02 ? "up" : gap < -0.02 ? "down" : "flat",
      detail: `${signedFixed(gap * 100, 1)} pts vs ${marketLabel} over 20 sessions`,
    });
  }
  return out;
}

/** Bottom and top of a 95% Wilson interval for `hits` out of `n`. */
export function wilson(hits: number, n: number): [number, number] {
  if (n <= 0) return [0, 1];
  const z = 1.96;
  const p = hits / n;
  const den = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const marg = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [(centre - marg) / den, (centre + marg) / den];
}

function outlook(closes: number[]): { upOdds: number | null; upSamples: number; kept: string[] } {
  const end = closes.length - 1;
  const cut = Math.floor(closes.length * 0.6);
  let up = 0;
  let n = 0;
  let baseUp = 0;
  let baseN = 0;
  for (let i = Math.max(cut, 80); i < end - 5; i += 5) {
    const higher = closes[i + 5] > closes[i];
    baseN += 1;
    if (higher) baseUp += 1;
    const s50 = smaAt(closes, i, 50);
    if (s50 != null && closes[i] > s50) {
      n += 1;
      if (higher) up += 1;
    }
  }
  if (n < 20 || !baseN) return { upOdds: null, upSamples: n, kept: [] };
  const rate = up / n;
  const base = baseUp / baseN;
  const floor = wilson(up, n)[0];
  const head = `Non-overlapping later blocks: above the 50-day was higher five sessions later ${Math.round(rate * 100)}% of the time, floor ${Math.round(floor * 100)}%, versus ${Math.round(base * 100)}% on any block (${n} blocks).`;
  const note = floor > base ? head : `${head} The floor does not clear the base rate, so the percent is not used.`;
  return { upOdds: floor > base ? rate : null, upSamples: n, kept: [note] };
}

/** True when price falls one average move before it rises 1.2 of them, inside eight closes. */
export function dropsFirst(closes: number[], i: number, move: number): boolean {
  const down = closes[i] - 1.0 * move;
  const up = closes[i] + 1.2 * move;
  for (let k = 1; k <= 8 && i + k < closes.length; k++) {
    const px = closes[i + k];
    if (px >= up) return false;
    if (px <= down) return true;
  }
  return false;
}

function replay(closes: number[], market?: number[]) {
  let exitRight = 0;
  let exitSamples = 0;
  let baseRight = 0;
  let baseSamples = 0;
  let cooldown = 0;
  const start = Math.max(80, Math.floor(closes.length * 0.6));
  for (let i = start; i < closes.length - 8; i++) {
    const s = snapAt(closes, i, market);
    if (!s || s.atr == null) continue;
    if ((i - start) % 8 === 0) {
      baseSamples += 1;
      if (dropsFirst(closes, i, s.atr)) baseRight += 1;
    }
    if (i < cooldown) continue;
    if (s.stance === "exit") {
      exitSamples += 1;
      if (dropsFirst(closes, i, s.atr)) exitRight += 1;
      cooldown = i + 8;
    }
  }
  return {
    exitHitRate: exitSamples >= 20 ? exitRight / exitSamples : null,
    exitSamples,
    exitRight,
    exitBaseRate: baseSamples >= 20 ? baseRight / baseSamples : null,
    exitBaseSamples: baseSamples,
  };
}

/** One market value per stock bar, carried forward over days the market did not trade. */
export function alignMarket(stock: Bar[], market?: number[] | Bar[]): number[] | undefined {
  if (!market?.length) return undefined;
  if (typeof market[0] === "number") return market.length === stock.length ? (market as number[]) : undefined;
  const dated = market as Bar[];
  const byDay = new Map<string, number>();
  for (const bar of dated) byDay.set(new Date(bar.t).toISOString().slice(0, 10), bar.c);
  let carry = dated[0]?.c;
  if (carry == null) return undefined;
  return stock.map((bar) => {
    const hit = byDay.get(new Date(bar.t).toISOString().slice(0, 10));
    if (hit != null) carry = hit;
    return carry;
  });
}

export function analyze(bars: Bar[], market?: number[] | Bar[], marketLabel = "the S&P"): Signal | null {
  const clean = bars.filter((bar) => Number.isFinite(bar.c) && bar.c > 0);
  const closes = clean.map((bar) => bar.c);
  if (closes.length < 60) return null;
  const marketCloses = alignMarket(clean, market);
  const end = closes.length - 1;
  const s = snapAt(closes, end, marketCloses, marketLabel);
  if (!s) return null;
  const base = closes[end - 20];
  const past = replay(closes, marketCloses);
  const lean = outlook(closes);
  let why = s.why;
  if (s.stance === "exit" && past.exitHitRate != null && past.exitBaseRate != null) {
    why += ` On this market's later history, a break or a stretch was followed by a drop of one average move before a rise of 1.2 on ${past.exitRight} of ${past.exitSamples} occasions (${Math.round(past.exitHitRate * 100)}%). Any day did the same ${Math.round(past.exitBaseRate * 100)}% of the time.`;
  }
  return {
    stance: s.stance,
    pattern: s.pattern,
    title: s.title,
    why,
    score: s.score,
    factors: s.factors.slice(0, 4),
    rsi: s.rsi,
    smaFast: s.smaFast,
    smaSlow: s.smaSlow,
    above50: s.smaSlow != null && s.last > s.smaSlow,
    change20: base ? (s.last - base) / base : null,
    stop: s.atr ? s.last - 1.5 * s.atr : null,
    target: s.atr ? s.last + 2.2 * s.atr : null,
    last: s.last,
    exitHitRate: past.exitHitRate,
    exitSamples: past.exitSamples,
    exitRight: past.exitRight,
    exitBaseRate: past.exitBaseRate,
    exitBaseSamples: past.exitBaseSamples,
    reads: readsFor(closes, marketCloses, marketLabel),
    upOdds: lean.upOdds,
    upSamples: lean.upSamples,
    kept: lean.kept,
  };
}

export function fmt(n: number | null, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  // Under a tenth of a cent, four decimals wrote BONK ($0.00000191, 2026-12-08) as "0.00": keep three significant
  // figures there instead (math audit 2026-12-08). Everything from 0.001 up is written as before.
  const d = abs >= 1000 ? 2 : abs >= 1 ? digits : abs >= 0.001 || abs === 0 ? 4 : Math.min(12, Math.ceil(-Math.log10(abs)) + 2);
  // en-US, as every other figure on the site: the visitor's own locale wrote "2.296,00" beside "2,296.00" and could
  // differ between the server's render and the browser's. The true minus, so a column's signs line up.
  return n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d > 2 ? 2 : d }).replace("-", "−");
}

/** A day's change as a signed percent: "+1.23%", "−0.88%"; a change that rounds to zero is "0.00%" (never "-0.00%"). */
export function pct(n: number | null): string {
  return fmtSignedPct(n, 2, "—");
}
