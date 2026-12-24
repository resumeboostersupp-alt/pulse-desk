// sig8 (W14 of research/models1/audit.md: "Duplicate implementations with different conventions"): every indicator
// figure a page shows under a common name, the code that works it out, the convention that code follows, the words on
// the page that name it, and the registered test the figure's reading cites. src/lib/sig8/sig8.test.ts holds each row
// to its code (the figure is the named convention's, worked out independently) and to its test (the test's script
// reads the same function). Pure data and two small reference formulas; no database, network or clock.

export type Convention = "wilder-rsi" | "simple-rsi" | "wilder-atr" | "simple-atr" | "sma-seeded-macd" | "first-seeded-macd";

export type Surface = {
  id: string;
  /** Where an owner sees it. */
  page: string;
  convention: Convention;
  /** The source file holding the words the page shows, and those words (null: the page does not name it; see `why`). */
  shownIn: string;
  names: string | null;
  /** The register entry the figure's reading cites, and the script or module that test ran on. */
  cites: string;
  testRuns: { file: string; reads: RegExp };
  why?: string;
};

export const SURFACES: readonly Surface[] = [
  {
    id: "signal-card-rsi", page: "Signal card (every stock, fund and coin page); the BUY rule behind Best buys and Opportunities", convention: "wilder-rsi",
    shownIn: "src/lib/signals/asset-signal.ts", names: "RSI (14, Wilder)",
    cites: "2026-12-06-indicator-direction-baselines", testRuns: { file: "scripts/backtest-indicator-direction.mjs", reads: /import \{[^}]*\brsi\b[^}]*\} from "\.\.\/src\/lib\/indicators\.ts"/ },
  },
  {
    id: "screener-rsi", page: "Screener, 'Up/down balance (RSI)' column", convention: "wilder-rsi",
    shownIn: "src/lib/screen-all.ts", names: "Wilder's smoothed averages",
    cites: "2026-12-06-indicator-direction-baselines", testRuns: { file: "scripts/backtest-indicator-direction.mjs", reads: /import \{[^}]*\brsi\b[^}]*\} from "\.\.\/src\/lib\/indicators\.ts"/ },
  },
  {
    id: "setups-rsi", page: "Swing setups: the pullback reading's words (and its RSI chip, sig8-desk-setup-rsi.patch)", convention: "simple-rsi",
    shownIn: "src/lib/signals.ts", names: "RSI (14, simple averages)",
    cites: "2026-11-30-pullback-corrected", testRuns: { file: "scripts/backtest.mjs", reads: /\{ snapAt\b[^}]*\} = await import\(enginePath\)/ },
  },
  {
    id: "swing-atr", page: "Swing tab, ATR column and detail", convention: "simple-atr",
    shownIn: "src/components/swing-tab.tsx", names: "ATR (14, simple mean)",
    cites: "swing tab record (src/lib/swing.ts)", testRuns: { file: "src/lib/swing.ts", reads: /import \{[^}]*\bqualifies\b[^}]*\} from "\.\/swing-rules\.ts"/ },
  },
  {
    id: "swing2-atr", page: "Swing round 2 panel, 'Usual daily range (14 trading days)'", convention: "wilder-atr",
    shownIn: "src/components/swing2-panel.tsx", names: "Average true range over 14 sessions (Wilder)",
    cites: "swing round 2 (scripts/backtest-swing2.mjs)", testRuns: { file: "src/lib/swing2.ts", reads: /atr: I\.atr\(h, l, c, 14\)/ },
  },
  {
    id: "signal-card-macd", page: "Signal card, MACD chip", convention: "sma-seeded-macd",
    shownIn: "src/lib/signals/asset-signal.ts", names: null,
    cites: "2026-12-06-indicator-direction-baselines", testRuns: { file: "scripts/backtest-indicator-direction.mjs", reads: /import \{[^}]*\bmacd\b[^}]*\} from "\.\.\/src\/lib\/indicators\.ts"/ },
    why: "Not named on the chip: the seed is the only difference from the Explosive list's MACD, and the histogram's sign never differed after a stock's 60th session on 157,886 stock-days (research/sig8/audit.md). The price chart's maths line names it.",
  },
  {
    id: "explosive-macd", page: "Explosive list, 'Speeding up' (MACD histogram positive and rising)", convention: "first-seeded-macd",
    shownIn: "src/lib/explosive-v3.ts", names: null,
    cites: "explosive v3 (src/lib/explosive-v3.ts macdHist)", testRuns: { file: "src/lib/explosive-v3.ts", reads: /const f = ema\(c, LINES3\.macdFast\)/ },
    why: "Not named: as signal-card-macd; 1.0% of the first 120 sessions of a listing differ in sign, and the list needs a year of closes.",
  },
];

/** Reference: RSI over n changes from the simple averages of the last n gains and losses (a flat window reads 50). */
export function simpleRsiRef(c: readonly number[], t: number, n = 14): number | null {
  if (t < n) return null;
  let g = 0;
  let l = 0;
  for (let i = t - n + 1; i <= t; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) g += d;
    else l -= d;
  }
  return l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
}

/** Reference: Wilder's RSI, seeded with the simple averages of the first n changes, then a = (a(n-1) + x) / n. */
export function wilderRsiRef(c: readonly number[], n = 14): Array<number | null> {
  const out: Array<number | null> = c.map(() => null);
  let g = 0;
  let l = 0;
  for (let i = 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    const up = Math.max(d, 0);
    const dn = Math.max(-d, 0);
    if (i <= n) {
      g += up / n;
      l += dn / n;
      if (i < n) continue;
    } else {
      g = (g * (n - 1) + up) / n;
      l = (l * (n - 1) + dn) / n;
    }
    out[i] = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
  }
  return out;
}

/** Reference: the true range of bar i (needs bar i - 1). */
export const trueRangeRef = (h: readonly number[], l: readonly number[], c: readonly number[], i: number): number =>
  Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
