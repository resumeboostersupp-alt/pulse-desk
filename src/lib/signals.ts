export type Stance = "enter" | "exit" | "wait";

export type Bar = { t: number; c: number };

export type Signal = {
  stance: Stance;
  title: string;
  why: string;
  score: number;
  factors: string[];
  rsi: number | null;
  smaFast: number | null;
  smaSlow: number | null;
  change20: number | null;
  stop: number | null;
  target: number | null;
  last: number;
  hitRate: number | null;
  samples: number;
  entryWins: number;
  exitHitRate: number | null;
  exitSamples: number;
  exitRight: number;
  reads: Read[];
  upOdds: number | null;
  upSamples: number;
  kept: string[];
  bySetup: Record<string, { wins: number; n: number }>;
};

export type Read = {
  name: string;
  bias: "up" | "down" | "flat";
  detail: string;
};

function smaAt(values: number[], end: number, n: number): number | null {
  if (end + 1 < n) return null;
  let sum = 0;
  for (let i = end - n + 1; i <= end; i++) sum += values[i];
  return sum / n;
}

function rsiAt(values: number[], end: number, n = 14): number | null {
  if (end < n) return null;
  let gain = 0;
  let loss = 0;
  for (let i = end - n + 1; i <= end; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  if (loss === 0) return 100;
  const rs = gain / n / (loss / n);
  return 100 - 100 / (1 + rs);
}

function atrAt(values: number[], end: number, n = 14): number | null {
  if (end < n) return null;
  let sum = 0;
  for (let i = end - n + 1; i <= end; i++) sum += Math.abs(values[i] - values[i - 1]);
  return sum / n;
}

type Snap = {
  stance: Stance;
  title: string;
  why: string;
  score: number;
  factors: string[];
  rsi: number | null;
  smaFast: number | null;
  smaSlow: number | null;
  atr: number | null;
  last: number;
};

function snap(closes: number[], end: number, spy?: number[], marketLabel = "the S&P"): Snap | null {
  if (end < 55) return null;
  const last = closes[end];
  const smaFast = smaAt(closes, end, 20);
  const smaSlow = smaAt(closes, end, 50);
  const smaFastPrev = smaAt(closes, end - 5, 20);
  const r = rsiAt(closes, end, 14);
  const atr = atrAt(closes, end, 14);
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
  let rs = false;
  if (spy && spy.length > 25 && closes.length > 25) {
    const spyEnd = spy.length - (closes.length - end);
    if (spyEnd >= 20 && spyEnd < spy.length && spy[spyEnd - 20] > 0) {
      const stockRet = (last - closes[end - 20]) / closes[end - 20];
      const marketRet = (spy[spyEnd] - spy[spyEnd - 20]) / spy[spyEnd - 20];
      rs = stockRet - marketRet > 0.03 && above50 && r != null && r >= 42 && r <= 68 && notChasing;
    }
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
  if (r != null && r >= 74) factors.push("RSI is hot — late to buy");
  if (!above20 && above50) factors.push("Slipped under the 20-day");

  const trendDown = last < smaFast && smaFast < smaSlow && !rising;
  const failedShort = last < smaFast && (smaFastPrev != null && smaFast <= smaFastPrev);
  const blown = r != null && r >= 78 && extension > 1.4;

  let marketUp = spy == null;
  if (spy && spy.length > 50) {
    const spyEnd = spy.length - (closes.length - end);
    const market50 = spyEnd >= 50 && spyEnd < spy.length ? smaAt(spy, spyEnd, 50) : null;
    marketUp = market50 != null && spy[spyEnd] > market50;
  }

  let stance: Stance = "wait";
  let title = "Wait";
  let why = "The trend, the pullback, and momentum do not line up. No entry.";

  if (pullback && rsiOk) {
    stance = "wait";
    title = marketUp ? "Pattern only" : "Skipped: market trend";
    why = marketUp
      ? `This is the pullback, and ${marketLabel} is above its 50-day. The stock version of this pattern was right 43.5% of the time on 28 stocks it was not tuned on (floor 35%). It is not a buy.`
      : `This is a pullback, and ${marketLabel} is under its 50-day. The stock version failed on names it was not tuned on (43.5%, floor 35%), so it is not a buy.`;
  } else if ((breakout && rsiOk && score >= 5) || rs || washout) {
    stance = "wait";
    title = "Skipped";
    why = "Breakouts, relative-strength, and washout bounces were tested on two years of liquid names and did not beat the pullback. They are not entries.";
  } else if (trendDown || failedShort || blown) {
    stance = "exit";
    title = blown ? "Exit: stretched" : "Exit: trend break";
    why = blown
      ? "Price is far above the 20-day and RSI is extreme. Giving the move back was not tested as a short, so this is not a sell call."
      : "Price lost the 20-day while that average is no longer rising. The long thesis is gone until it reclaims.";
    score = Math.max(0, 6 - score);
  }

  return { stance, title, why, score, factors, rsi: r, smaFast, smaSlow, atr, last };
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

export function readsFor(closes: number[], spy?: number[]): Read[] {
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
      detail: `${ch >= 0 ? "+" : ""}${(ch * 100).toFixed(1)}% over 20 sessions`,
    });
  }
  if (r != null) {
    out.push({
      name: "RSI 14",
      bias: r >= 55 && r < 70 ? "up" : r <= 40 ? "down" : "flat",
      detail: r >= 70 ? `${r.toFixed(0)} — stretched` : r <= 30 ? `${r.toFixed(0)} — washed out` : `${r.toFixed(0)}`,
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
    const bias = last > upper ? "down" : last < lower ? "up" : last > s20 ? "up" : "down";
    out.push({
      name: "Bollinger",
      bias: last > upper || last < lower ? "flat" : bias,
      detail: last > upper ? "Above the upper band — extended" : last < lower ? "Below the lower band — stretched down" : "Inside the bands",
    });
  }
  if (spy && spy.length > 21 && closes.length > 21) {
    const a = (last - closes[end - 20]) / closes[end - 20];
    const se = spy.length - 1;
    const b = (spy[se] - spy[se - 20]) / spy[se - 20];
    const gap = a - b;
    out.push({
      name: "Vs S&P",
      bias: gap > 0.02 ? "up" : gap < -0.02 ? "down" : "flat",
      detail: `${gap >= 0 ? "+" : ""}${(gap * 100).toFixed(1)} pts vs SPY over 20 days`,
    });
  }
  return out;
}

function wilsonFloor(hits: number, n: number): number {
  if (n <= 0) return 0;
  const z = 1.96;
  const p = hits / n;
  const den = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const marg = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return (centre - marg) / den;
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
  const floor = wilsonFloor(up, n);
  const note =
    floor > base
      ? `Non-overlapping later blocks: above the 50-day was higher five sessions later ${Math.round(rate * 100)}% of the time, floor ${Math.round(floor * 100)}%, versus ${Math.round(base * 100)}% on any block (${n} blocks).`
      : `Non-overlapping later blocks: above the 50-day was higher five sessions later ${Math.round(rate * 100)}% of the time, floor ${Math.round(floor * 100)}%, versus ${Math.round(base * 100)}% on any block (${n} blocks). The floor does not clear the base rate, so the percent is not used.`;
  return { upOdds: floor > base ? rate : null, upSamples: n, kept: [note] };
}

function replay(closes: number[], spy?: number[]): {
  hitRate: number | null;
  samples: number;
  entryWins: number;
  exitHitRate: number | null;
  exitSamples: number;
  exitRight: number;
  bySetup: Record<string, { wins: number; n: number }>;
} {
  let wins = 0;
  let samples = 0;
  let exitRight = 0;
  let exitSamples = 0;
  let cooldown = 0;
  const bySetup: Record<string, { wins: number; n: number }> = {};
  const bucket = (title: string) =>
    title.includes("washout") ? "washout" : title.includes("S&P") ? "relative" : title.includes("breakout") ? "breakout" : "pullback";
  const start = Math.max(80, Math.floor(closes.length * 0.6));
  for (let i = start; i < closes.length - 8; i++) {
    if (i < cooldown) continue;
    const s = snap(closes, i, spy);
    if (!s || s.atr == null) continue;
    if (s.stance === "enter") {
      samples += 1;
      const bounce = s.title.includes("washout");
      const stop = s.last - (bounce ? 1.1 : 1.5) * s.atr;
      const target = s.last + (bounce ? 1.6 : 2.2) * s.atr;
      let win = false;
      for (let k = 1; k <= 8; k++) {
        const px = closes[i + k];
        if (px <= stop) break;
        if (px >= target) {
          win = true;
          break;
        }
      }
      if (win) wins += 1;
      const key = bucket(s.title);
      const cell = bySetup[key] ?? { wins: 0, n: 0 };
      cell.n += 1;
      if (win) cell.wins += 1;
      bySetup[key] = cell;
      cooldown = i + 8;
    } else if (s.stance === "exit") {
      exitSamples += 1;
      const down = s.last - 1.0 * s.atr;
      const up = s.last + 1.2 * s.atr;
      let right = false;
      for (let k = 1; k <= 8; k++) {
        const px = closes[i + k];
        if (px >= up) break;
        if (px <= down) {
          right = true;
          break;
        }
      }
      if (right) exitRight += 1;
      cooldown = i + 8;
    }
  }
  return {
    hitRate: samples >= 4 ? wins / samples : null,
    samples,
    entryWins: wins,
    exitHitRate: exitSamples >= 4 ? exitRight / exitSamples : null,
    exitSamples,
    exitRight,
    bySetup,
  };
}

function alignMarket(stock: Bar[], market?: number[] | Bar[]): number[] | undefined {
  if (!market?.length) return undefined;
  if (typeof market[0] === "number") return market as number[];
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
  const spyCloses = alignMarket(clean, market);
  const end = closes.length - 1;
  const s = snap(closes, end, spyCloses, marketLabel);
  if (!s) return null;
  const base = closes[end - 20];
  const past = replay(closes, spyCloses);
  const lean = outlook(closes);
  const bounce = s.title.includes("washout");
  return {
    stance: s.stance,
    title: s.title,
    why: s.why,
    score: s.score,
    factors: s.factors.slice(0, 4),
    rsi: s.rsi,
    smaFast: s.smaFast,
    smaSlow: s.smaSlow,
    change20: base ? (s.last - base) / base : null,
    stop: s.atr ? s.last - (bounce ? 1.1 : 1.5) * s.atr : null,
    target: s.atr ? s.last + (bounce ? 1.6 : 2.2) * s.atr : null,
    last: s.last,
    hitRate: past.hitRate,
    samples: past.samples,
    entryWins: past.entryWins,
    exitHitRate: past.exitHitRate,
    exitSamples: past.exitSamples,
    exitRight: past.exitRight,
    reads: readsFor(closes, spyCloses),
    upOdds: lean.upOdds,
    upSamples: lean.upSamples,
    kept: lean.kept,
    bySetup: past.bySetup,
  };
}

export function fmt(n: number | null, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const d = abs >= 1000 ? 2 : abs >= 1 ? digits : 4;
  return n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d > 2 ? 2 : d });
}

export function pct(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${(n * 100).toFixed(2)}%`;
}
