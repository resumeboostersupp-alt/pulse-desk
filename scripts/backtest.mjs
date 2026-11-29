// Scores every state the signal engine can report and writes the result to
// src/lib/backtest-results.ts, which the Tests tab renders.
//
//   npm run backtest
//
// Nothing on the Tests tab that carries a number should be typed by hand.
// If a claim is worth showing, add a test for it here.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const enginePath = new URL("../src/lib/signals.ts", import.meta.url).href;
const { snapAt, smaAt, moveAt, dropsFirst, alignMarket, wilson } = await import(enginePath);

// Two fixed groups. No rule is fitted on either one, so the second group is a
// repeat of the first on different names, not a held-out test of a tuned rule.
const GROUP_A = "SPY QQQ IWM DIA GLD TLT XLF XLE XLK XLV SMH HYG AAPL MSFT NVDA AMZN META GOOGL AVGO TSLA AMD JPM LLY JNJ XOM UNH COST WMT ABBV PEP MA ORCL".split(" ");
const GROUP_B = "CAT HD GS BAC NFLX CRM DIS BA NKE MU KO MCD HON UNP LOW AMAT QCOM INTU BKNG NEE PG MRK CVX WFC AXP SBUX LIN CSCO".split(" ");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function bars(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=10y`;
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(20000) });
  if (res.status === 429 || res.status === 403) throw new Error(`Yahoo refused the request (${res.status}). Stop and try again later.`);
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const result = (await res.json()).chart?.result?.[0];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const stamps = result?.timestamp ?? [];
  const out = [];
  for (let i = 0; i < stamps.length; i++) if (closes[i] != null && Number.isFinite(closes[i]) && closes[i] > 0) out.push({ t: stamps[i] * 1000, c: closes[i] });
  // The newest bar can be a session that is still open.
  return out.slice(0, -1);
}

const tally = () => ({ hits: 0, n: 0 });
const add = (cell, hit) => {
  cell.n += 1;
  if (hit) cell.hits += 1;
};

/** True when price rises 2.2 average moves before it falls 1.5, inside eight closes. */
function targetFirst(closes, i, move) {
  for (let k = 1; k <= 8 && i + k < closes.length; k++) {
    if (closes[i + k] <= closes[i] - 1.5 * move) return false;
    if (closes[i + k] >= closes[i] + 2.2 * move) return true;
  }
  return false;
}

function scoreName(series, market, cells) {
  const closes = series.map((bar) => bar.c);
  const aligned = alignMarket(series, market);
  const start = Math.max(260, Math.floor(closes.length * 0.6));
  let pullWait = 0;
  let bandWait = 0;
  let breakWait = 0;
  for (let i = start; i < closes.length - 20; i++) {
    const step = i - start;
    const s = snapAt(closes, i, aligned);
    const move = moveAt(closes, i, 14);
    if (!s || !move) continue;
    const up5 = closes[i + 5] > closes[i];
    const up20 = closes[i + 20] > closes[i];
    if (step % 5 === 0) add(cells.any5, up5);
    if (step % 8 === 0) {
      add(cells.anyTarget, targetFirst(closes, i, move));
      add(cells.anyDrop, dropsFirst(closes, i, move));
    }
    if (step % 20 === 0) {
      add(cells.any20, up20);
      const s50 = smaAt(closes, i, 50);
      const s200 = smaAt(closes, i, 200);
      if (s50 != null && closes[i] > s50) add(cells.above50, up20);
      if (s200 != null && closes[i] > s200) add(cells.above200, up20);
    }
    if (s.pattern === "pullback" && s.marketUp === true) {
      if (i >= pullWait) {
        add(cells.pull5, up5);
        pullWait = i + 5;
      }
      if (i >= bandWait) {
        add(cells.pullTarget, targetFirst(closes, i, move));
        bandWait = i + 8;
      }
    }
    if (s.stance === "exit" && i >= breakWait) {
      add(cells.breakDrop, dropsFirst(closes, i, move));
      breakWait = i + 8;
    }
  }
}

function row(id, group, label, question, cell, base) {
  const [low, high] = wilson(cell.hits, cell.n);
  const baseRate = base.n ? base.hits / base.n : null;
  const verdict = cell.n < 30 || baseRate == null ? "too few" : low > baseRate ? "beats the base rate" : high < baseRate ? "worse than the base rate" : "no edge";
  return { id, group, label, question, hits: cell.hits, n: cell.n, rate: cell.n ? cell.hits / cell.n : null, low, high, baseHits: base.hits, baseN: base.n, baseRate, verdict };
}

const spy = await bars("SPY");
const rows = [];
const loaded = {};
for (const [group, names] of [["A", GROUP_A], ["B", GROUP_B]]) {
  const cells = { any5: tally(), any20: tally(), anyTarget: tally(), anyDrop: tally(), above50: tally(), above200: tally(), pull5: tally(), pullTarget: tally(), breakDrop: tally() };
  loaded[group] = [];
  for (const name of names) {
    try {
      const series = name === "SPY" ? spy : await bars(name);
      await sleep(300);
      if (series.length < 600) continue;
      scoreName(series, name === "SPY" ? undefined : spy, cells);
      loaded[group].push(name);
      process.stdout.write(".");
    } catch (error) {
      if (String(error.message).includes("refused")) throw error;
      process.stdout.write("x");
    }
  }
  rows.push(
    row("pull5", group, "Pullback pattern, S&P above its 50-day", "Higher five sessions later", cells.pull5, cells.any5),
    row("pullTarget", group, "Pullback pattern, S&P above its 50-day", "Up 2.2 moves before down 1.5, in eight closes", cells.pullTarget, cells.anyTarget),
    row("breakDrop", group, "Trend break or stretched", "Down 1 move before up 1.2, in eight closes", cells.breakDrop, cells.anyDrop),
    row("above50", group, "Close above the 50-day", "Higher 20 sessions later", cells.above50, cells.any20),
    row("above200", group, "Close above the 200-day", "Higher 20 sessions later", cells.above200, cells.any20),
  );
}

// The fear gauge: what the S&P did after a VIX close of 25 or more.
try {
  const vix = await bars("^VIX");
  const vixAligned = alignMarket(spy, vix);
  const closes = spy.map((bar) => bar.c);
  const high = tally();
  const any = tally();
  const start = Math.max(260, Math.floor(closes.length * 0.6));
  for (let i = start; i < closes.length - 5; i += 5) {
    const up = closes[i + 5] > closes[i];
    add(any, up);
    if (vixAligned && vixAligned[i] >= 25) add(high, up);
  }
  rows.push(row("vix25", "S&P", "VIX closed at 25 or more", "S&P higher five sessions later", high, any));
} catch {
  /* the row is simply absent */
}

const first = new Date(spy[Math.max(260, Math.floor(spy.length * 0.6))].t).toISOString().slice(0, 10);
const last = new Date(spy.at(-1).t).toISOString().slice(0, 10);
const results = {
  generatedAt: new Date().toISOString(),
  source: "Yahoo daily closes, ten years, split-adjusted and not dividend-adjusted",
  window: { from: first, to: last },
  groups: { A: loaded.A, B: loaded.B },
  notes: [
    "Each name is scored on the later 40% of its own ten-year history.",
    "A state is counted once, then skipped until the test it started has finished, so one selloff is not several samples.",
    "Stocks move together. Days from different names overlap, so each 95% range is narrower than it should be.",
    "No rule was fitted on either group. Group B repeats group A on other names.",
  ],
  rows,
};

const header = `// Generated by \`npm run backtest\` (scripts/backtest.mjs). Do not edit by hand.
export type TestRow = {
  id: string;
  group: string;
  label: string;
  question: string;
  hits: number;
  n: number;
  rate: number | null;
  low: number;
  high: number;
  baseHits: number;
  baseN: number;
  baseRate: number | null;
  verdict: string;
};

export type Backtest = {
  generatedAt: string;
  source: string;
  window: { from: string; to: string };
  groups: Record<string, string[]>;
  notes: string[];
  rows: TestRow[];
};

export const backtest: Backtest = `;
const target = fileURLToPath(new URL("../src/lib/backtest-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(results, null, 2)};\n`);

const pc = (x) => (x == null ? "  n/a" : `${(100 * x).toFixed(1)}%`.padStart(6));
console.log(`\n\nLater window ${first} to ${last}. Group A ${loaded.A.length} names, group B ${loaded.B.length} names.\n`);
for (const r of rows) {
  console.log(`${r.group.padEnd(4)} ${r.label.padEnd(40)} ${r.question.padEnd(46)} ${pc(r.rate)} of ${String(r.n).padStart(5)}  [${pc(r.low)},${pc(r.high)}]  base ${pc(r.baseRate)}  ${r.verdict}`);
}
console.log(`\nWrote ${target}`);
