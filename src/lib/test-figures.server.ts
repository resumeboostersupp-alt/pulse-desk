// Reads one registered test's own results file whole, for the page's "all figures" fold. Server only. Read-only:
// the file is imported and copied; nothing is computed, re-scored or written.
import { LEDGER } from "./test-ledger.ts";
import { registerFields, trimFigures, type RegisterField, type Trimmed } from "./test-figures.ts";

/**
 * The only files this can open: the generated results files the ledger names, written out one by one. A file is
 * picked by looking its name up in this map, never by building a path from what the page sent. A test checks that
 * every file the ledger names is here.
 */
const FILES: Record<string, () => Promise<Record<string, unknown>>> = {
  "src/lib/accuracy-results.ts": () => import("./accuracy-results.ts"),
  "src/lib/archive-atlas-results.ts": () => import("./archive-atlas-results.ts"),
  "src/lib/archive-discover-results.ts": () => import("./archive-discover-results.ts"),
  "src/lib/archive-same-question-results.ts": () => import("./archive-same-question-results.ts"),
  "src/lib/below-line-swing-results.ts": () => import("./below-line-swing-results.ts"),
  "src/lib/bet-range-results.ts": () => import("./bet-range-results.ts"),
  "src/lib/bet-trend-results.ts": () => import("./bet-trend-results.ts"),
  "src/lib/bets-backtest.ts": () => import("./bets-backtest.ts"),
  "src/lib/calibration-results.ts": () => import("./calibration-results.ts"),
  "src/lib/century-trend-results.ts": () => import("./century-trend-results.ts"),
  "src/lib/cheap-stocks-results.ts": () => import("./cheap-stocks-results.ts"),
  "src/lib/cheap-yes-results.ts": () => import("./cheap-yes-results.ts"),
  "src/lib/comovement-record-results.ts": () => import("./comovement-record-results.ts"),
  "src/lib/comovement-search-results.ts": () => import("./comovement-search-results.ts"),
  "src/lib/cut-winners-results.ts": () => import("./cut-winners-results.ts"),
  "src/lib/deep-break-results.ts": () => import("./deep-break-results.ts"),
  "src/lib/devig-results.ts": () => import("./devig-results.ts"),
  "src/lib/earnings-beat-results.ts": () => import("./earnings-beat-results.ts"),
  "src/lib/earnings-swing-results.ts": () => import("./earnings-swing-results.ts"),
  "src/lib/entry-earnings-results.ts": () => import("./entry-earnings-results.ts"),
  "src/lib/entry-open-close-results.ts": () => import("./entry-open-close-results.ts"),
  "src/lib/entry-spread-results.ts": () => import("./entry-spread-results.ts"),
  "src/lib/exploder-exits-results.ts": () => import("./exploder-exits-results.ts"),
  "src/lib/exploder-results.ts": () => import("./exploder-results.ts"),
  "src/lib/field-coherence-results.ts": () => import("./field-coherence-results.ts"),
  "src/lib/flip-chance-results.ts": () => import("./flip-chance-results.ts"),
  "src/lib/flip-recal-results.ts": () => import("./flip-recal-results.ts"),
  "src/lib/flip-recal-v2-results.ts": () => import("./flip-recal-v2-results.ts"),
  "src/lib/fomc-swing-results.ts": () => import("./fomc-swing-results.ts"),
  "src/lib/fresh-markets-results.ts": () => import("./fresh-markets-results.ts"),
  "src/lib/fund-timing-results.ts": () => import("./fund-timing-results.ts"),
  "src/lib/history-results.ts": () => import("./history-results.ts"),
  "src/lib/kalshi-fills-results.ts": () => import("./kalshi-fills-results.ts"),
  "src/lib/h9-maker-taker-results.ts": () => import("./h9-maker-taker-results.ts"),
  "src/lib/levels-fill-results.ts": () => import("./levels-fill-results.ts"),
  "src/lib/levels-wait-results.ts": () => import("./levels-wait-results.ts"),
  "src/lib/lowvar-results.ts": () => import("./lowvar-results.ts"),
  "src/lib/matched-risk-results.ts": () => import("./matched-risk-results.ts"),
  "src/lib/model-portfolio-monthly-results.ts": () => import("./model-portfolio-monthly-results.ts"),
  "src/lib/onchain-atlas-results.ts": () => import("./onchain-atlas-results.ts"),
  "src/lib/options-lean-results.ts": () => import("./options-lean-results.ts"),
  "src/lib/sentiment-gauges-results.ts": () => import("./sentiment-gauges-results.ts"),
  "src/lib/explosive-results.ts": () => import("./explosive-results.ts"),
  "src/lib/explosive-v2-results.ts": () => import("./explosive-v2-results.ts"),
  "src/lib/congress-trades-results.ts": () => import("./congress-trades-results.ts"),
  "src/lib/congress-signals-results.ts": () => import("./congress-signals-results.ts"),
  "src/lib/congress-self-directed-results.ts": () => import("./congress-self-directed-results.ts"),
  "src/lib/ticker-header-results.ts": () => import("./ticker-header-results.ts"),
  "src/lib/explosive-lifecycle-results.ts": () => import("./explosive-lifecycle-results.ts"),
  "src/lib/explosive-v3-results.ts": () => import("./explosive-v3-results.ts"),
  "src/lib/explosive-direction-results.ts": () => import("./explosive-direction-results.ts"),
  "src/lib/breakout-results.ts": () => import("./breakout-results.ts"),
  "src/lib/nfl-game-results.ts": () => import("./nfl-game-results.ts"),
  "src/lib/options-swing-results.ts": () => import("./options-swing-results.ts"),
  "src/lib/picks-engine-results.ts": () => import("./picks-engine-results.ts"),
  "src/lib/model-sources-results.ts": () => import("./model-sources-results.ts"),
  "src/lib/picks-models-results.ts": () => import("./picks-models-results.ts"),
  "src/lib/model-upgrade-results.ts": () => import("./model-upgrade-results.ts"),
  "src/lib/pm-fair-value-results.ts": () => import("./pm-fair-value-results.ts"),
  "src/lib/portfolio-comovement-results.ts": () => import("./portfolio-comovement-results.ts"),
  "src/lib/price-target-results.ts": () => import("./price-target-results.ts"),
  "src/lib/props-gate-results.ts": () => import("./props-gate-results.ts"),
  "src/lib/props-sportsbook-line-results.ts": () => import("./props-sportsbook-line-results.ts"),
  "src/lib/pullback-repeat-results.ts": () => import("./pullback-repeat-results.ts"),
  "src/lib/range-calibration-results.ts": () => import("./range-calibration-results.ts"),
  "src/lib/rule-sweep-results.ts": () => import("./rule-sweep-results.ts"),
  "src/lib/short-signal-results.ts": () => import("./short-signal-results.ts"),
  "src/lib/shrink-results.ts": () => import("./shrink-results.ts"),
  "src/lib/signal-results.ts": () => import("./signal-results.ts"),
  "src/lib/stock-fund-range-results.ts": () => import("./stock-fund-range-results.ts"),
  "src/lib/stock-ranges-results.ts": () => import("./stock-ranges-results.ts"),
  "src/lib/swing-size-results.ts": () => import("./swing-size-results.ts"),
  "src/lib/swing-within-results.ts": () => import("./swing-within-results.ts"),
  "src/lib/swing-within-v2-results.ts": () => import("./swing-within-v2-results.ts"),
  "src/lib/trend-age-results.ts": () => import("./trend-age-results.ts"),
  "src/lib/turn-of-month-results.ts": () => import("./turn-of-month-results.ts"),
  "src/lib/volshare-results.ts": () => import("./volshare-results.ts"),
  "src/lib/walkforward-results.ts": () => import("./walkforward-results.ts"),
  "src/lib/weather-bias-results.ts": () => import("./weather-bias-results.ts"),
  "src/lib/weather-pick-results.ts": () => import("./weather-pick-results.ts"),
  "src/lib/picks-check-results.ts": () => import("./picks-check-results.ts"),
  "src/lib/indicator-direction-results.ts": () => import("./indicator-direction-results.ts"),
  "src/lib/catalyst-range-results.ts": () => import("./catalyst-range-results.ts"),
  "src/lib/catalyst-size-results.ts": () => import("./catalyst-size-results.ts"),
  "src/lib/squeeze-results.ts": () => import("./squeeze-results.ts"),
  "src/lib/squeeze-v2-results.ts": () => import("./squeeze-v2-results.ts"),
  "src/lib/squeeze-rebuilt-results.ts": () => import("./squeeze-rebuilt-results.ts"),
  "src/lib/after-hours-results.ts": () => import("./after-hours-results.ts"),
  "src/lib/drivers-results.ts": () => import("./drivers-results.ts"),
  "src/lib/drivers-weighted-results.ts": () => import("./drivers-weighted-results.ts"),
  "src/lib/drivers-readings-results.ts": () => import("./drivers-readings-results.ts"),
  "src/lib/crypto-drivers-results.ts": () => import("./crypto-drivers-results.ts"),
  "src/lib/crypto-dev-results.ts": () => import("./crypto-dev-results.ts"),
  "src/lib/nfl-role-news-results.ts": () => import("./nfl-role-news-results.ts"),
};

/** Generated files that are not a registered test's results but are still the site's own figures. */
export const EXTRA_FILES: Record<string, { file: string; exportName: string }> = {
  "check:picks": { file: "src/lib/picks-check-results.ts", exportName: "picksCheck" },
};

export type TestDetail = {
  /** The register entry's own fields beyond its id, date and claim. */
  registered: RegisterField[];
  /** The generated file the figures were read from, or null when the test has none. */
  file: string | null;
  /** The whole exported object, with long lists shortened for the page; null when there is no file or it could not be read. */
  figures: Trimmed | null;
  /** The most rows any list was allowed to keep. */
  rowCap: number;
  cutHard: boolean;
};

/** The results files this build can open, by their path from the project root. For the test. */
export const openableFiles = (): string[] => Object.keys(FILES);

/** One results file's module, opened only through the list above; null for a file not on it. Read-only. */
export async function openResultsFile(file: string): Promise<Record<string, unknown> | null> {
  const load = Object.hasOwn(FILES, file) ? FILES[file] : null;
  return load ? load() : null;
}

async function figuresOf(file: string | null, exportName: string | null): Promise<Pick<TestDetail, "figures" | "rowCap" | "cutHard">> {
  const none = { figures: null, rowCap: 0, cutHard: false };
  if (!file || !exportName) return none;
  const load = Object.hasOwn(FILES, file) ? FILES[file] : null;
  if (!load) return none;
  try {
    const mod = await load();
    if (!(exportName in mod) || mod[exportName] == null) return none;
    return trimFigures(mod[exportName]);
  } catch {
    return none;
  }
}

/**
 * One register id's registered fields and its results file's figures; null for an id that is neither in the register
 * (`entries`, the register's own list) nor listed above.
 */
export async function testDetail(id: string, entries: Array<Record<string, unknown>>): Promise<TestDetail | null> {
  const extra = Object.hasOwn(EXTRA_FILES, id) ? EXTRA_FILES[id] : null;
  if (extra) return { registered: [], file: extra.file, ...(await figuresOf(extra.file, extra.exportName)) };
  const entry = entries.find((e) => e?.id === id);
  if (!entry) return null;
  const src = Object.hasOwn(LEDGER, id) ? LEDGER[id] : null;
  return { registered: registerFields(entry), file: src?.file ?? null, ...(await figuresOf(src?.file ?? null, src?.exportName ?? null)) };
}
