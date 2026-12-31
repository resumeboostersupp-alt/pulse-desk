// sig21: the strategy map. Every kind of strategy against every market, and what the register says about each pair.
// Verdicts come from the test ledger and case counts from the results files; only the placement (placements.ts) and the
// reasons for an empty cell (below) are written by hand. scripts/sig21-map.mjs writes the committed table.
import { FAMILIES, FAMILY_IDS, MARKETS, MARKET_IDS, isAsset, type FamilyId, type MarketId, type Measure } from "./axes.ts";
import { NOT_STRATEGY, PLACED, REASONS, type Reason, type Row } from "./placements.ts";
import { SAMPLES } from "./samples.ts";
import { LEDGER, verdictFor, type RegisterEntry, type Verdict } from "../test-ledger.ts";

/**
 * passed: at least one test made money after its costs on past data. failed: a test of money ran and none did.
 * before: ahead with no cost taken off, never after costs. score: only a forecast score was tested. saving: only a better
 * way to place a trade. undecided: every finished test was void or had too few cases. running / notrun: no answer yet.
 * open: no test, and stored data could answer. nodata: no test, and the data is missing. nosense: does not apply here.
 */
export type State = "passed" | "failed" | "before" | "score" | "saving" | "undecided" | "running" | "notrun" | "open" | "nodata" | "nosense";
export const STATE_WORDS: Record<State, string> = {
  passed: "passed after costs on past data", failed: "tested, no pass after costs", before: "ahead before costs only",
  score: "forecast score only, no trade tested", saving: "cost of placing a trade only", undecided: "tested, too few cases or void",
  running: "forward test running", notrun: "written down, not yet run", open: "not tested, stored data could answer",
  nodata: "cannot be tested, data missing", nosense: "does not apply here",
};
export const MEASURE_WORDS: Record<Measure, string> = { after: "after costs", before: "no costs taken off", score: "forecast score", saving: "saving only" };
export const REASON_WORDS = REASONS;
export const isEmpty = (s: State): boolean => s === "open" || s === "nodata" || s === "nosense";

export type CellTest = { id: string; measure: Measure; verdict: Verdict; why: string | null };
export type Cell = { family: FamilyId; market: MarketId; state: State; tests: CellTest[]; why: string | null };

type Why = readonly [families: string, markets: string, state: "open" | "nodata" | "nosense", why: string];
const FOUR = "only four bond funds are kept with their interest added back, too few to rank against each other";
/** Why a cell has no test. The first line that fits a cell is its reason; a line for a cell that has a test is not used. */
export const EMPTY: readonly Why[] = [
  ["FAV RECAL DRIFT GAP OUT OWN MAKE", "L M S F C X K B", "nosense", "only for a contract that ends at 0 or 1"],
  ["GAP", "pr", "nodata", "no second venue's price for the same player line is stored"],
  ["OWN", "kp pp po", "nodata", "the site makes no forecast of its own for these questions"],
  ["TR XM BO SQ DIP REV LTR LV VM CAL EXT LEAD", "ke km kp ko pe pm pp po sp w pr", "nosense", "a contract ends within days or weeks; its own price trend is the row on price trend and time left"],
  ["CARRY POS OPT ACC EARN EVT INS BUY", "ke km kp ko pe pm pp po sp w pr", "nosense", "a contract has no accounts, dividends, options, short sellers or insiders of its own"],
  ["SUP MODEL EXEC", "ke km kp ko pe pm pp po sp w pr", "nosense", "for a contract this is the row on our own forecast, an outside source or resting orders"],
  ["ACC EARN INS", "F C X K B", "nosense", "no company accounts, report dates or insiders"],
  ["EVT", "F C X K B", "nosense", "no company events"],
  ["SUP", "F B", "nosense", "a fund's shares are made and cancelled on demand"],
  ["CARRY", "S", "nodata", "the dividends kept for a study are not split by company size, and small payers are few"],
  ["CARRY", "F B", "nodata", "no dated record of what each fund paid, or of bond yields, is kept where a study can read it"],
  ["CARRY", "C", "nodata", "past prices for later delivery are not kept, so the one test written down was closed without a run"],
  ["CARRY", "K", "nodata", "no funding-rate history is kept where a study can read it"],
  ["POS", "F", "nodata", "short interest is kept for companies; its cover of funds has not been checked"],
  ["POS", "X K B", "nodata", "no history of futures traders' positions is kept where a study can read it"],
  ["OPT", "F C X K B", "nodata", "no option history for funds, commodities, currencies or coins is stored"],
  ["NEWS", "B", "nodata", "stored news is tagged by company, not by bond"],
  ["LTR LV", "B", "nodata", FOUR],
  ["XM REV", "B", "nodata", FOUR],
  ["LTR", "K", "nodata", "the coin prices kept go back nine years at most: one five-year look and little after it"],
  ["LEAD", "K", "open", "daily closes are kept, but no published rule with fixed settings names what leads coins"],
  ["SQ DIP REV LTR LV VM LEAD CAL FLOW MODEL BUY XM", "L M S F C X B", "open", "daily closes are stored"],
];

/** For an empty cell that stored data could answer: independent looks, round-trip cost, and how far it is from what failed (3 = new idea here, 1 = close cousin). */
export type Work = { cell: string; looks: number; cost: number; fresh: 1 | 2 | 3; note: string };
/**
 * Rough planning numbers, fixed before any result: looks = markets that move apart x separate holding periods in the
 * stored history. They order the list; they are not a measured sample.
 */
export const WORK: readonly Work[] = [
  { cell: "BUY F", looks: 900, cost: 0.1, fresh: 3, note: "the site's rule, never tried outside stocks" },
  { cell: "FLOW F", looks: 900, cost: 0.1, fresh: 3, note: "heavy-volume days, never tried on funds" },
  { cell: "SQ F", looks: 700, cost: 0.1, fresh: 1, note: "failed on stocks" },
  { cell: "BUY C", looks: 700, cost: 0.2, fresh: 3, note: "the site's rule, never tried outside stocks" },
  { cell: "SQ C", looks: 550, cost: 0.2, fresh: 2, note: "failed on stocks; these move apart from each other" },
  { cell: "REV F", looks: 500, cost: 0.1, fresh: 2, note: "costs ended it on stocks; funds are cheaper to trade" },
  { cell: "REV C", looks: 500, cost: 0.2, fresh: 2, note: "costs ended it on stocks" },
  { cell: "XM C", looks: 500, cost: 0.2, fresh: 2, note: "a published result on futures" },
  { cell: "VM C", looks: 500, cost: 0.2, fresh: 2, note: "void on stock funds, untried here" },
  { cell: "LV F", looks: 450, cost: 0.1, fresh: 2, note: "a published result on countries" },
  { cell: "BUY X", looks: 300, cost: 0.1, fresh: 3, note: "the site's rule, never tried outside stocks" },
  { cell: "BUY B", looks: 300, cost: 0.05, fresh: 3, note: "the site's rule, never tried outside stocks" },
  { cell: "LEAD B", looks: 250, cost: 0.05, fresh: 3, note: "stocks' past year against bonds' next month" },
  { cell: "VM B", looks: 250, cost: 0.05, fresh: 2, note: "void on stock funds, untried here" },
  { cell: "SQ X", looks: 250, cost: 0.1, fresh: 2, note: "failed on stocks" },
  { cell: "SQ B", looks: 250, cost: 0.05, fresh: 2, note: "failed on stocks" },
  { cell: "DIP X", looks: 250, cost: 0.1, fresh: 2, note: "failed on stocks, funds and commodities" },
  { cell: "REV X", looks: 250, cost: 0.1, fresh: 2, note: "costs ended it on stocks" },
  { cell: "XM X", looks: 250, cost: 0.1, fresh: 2, note: "a published result on currencies" },
  { cell: "VM X", looks: 250, cost: 0.1, fresh: 2, note: "void on stock funds, untried here" },
  { cell: "CAL C", looks: 200, cost: 0.2, fresh: 1, note: "calendar rules failed or shrank elsewhere" },
  { cell: "CAL X", looks: 200, cost: 0.1, fresh: 1, note: "calendar rules failed or shrank elsewhere" },
  { cell: "FLOW C", looks: 200, cost: 0.2, fresh: 1, note: "a fund's volume is not the commodity's" },
  { cell: "FLOW X", looks: 150, cost: 0.1, fresh: 1, note: "a fund's volume is not the currency's" },
  { cell: "FLOW B", looks: 150, cost: 0.05, fresh: 1, note: "four funds" },
  { cell: "LEAD C", looks: 150, cost: 0.2, fresh: 1, note: "no published rule with fixed settings chosen" },
  { cell: "LEAD X", looks: 150, cost: 0.1, fresh: 1, note: "no published rule with fixed settings chosen" },
  { cell: "MODEL X", looks: 150, cost: 0.1, fresh: 1, note: "models failed on stocks with far more cases" },
  { cell: "MODEL B", looks: 100, cost: 0.05, fresh: 1, note: "models failed on stocks with far more cases" },
  { cell: "LEAD K", looks: 100, cost: 1, fresh: 2, note: "no published rule to copy; choosing a leader now would be a search" },
  { cell: "LV C", looks: 100, cost: 0.2, fresh: 1, note: "calm and wild commodities differ by kind, not by chance" },
  { cell: "LV X", looks: 60, cost: 0.1, fresh: 1, note: "six currencies" },
  { cell: "LTR C", looks: 25, cost: 0.2, fresh: 2, note: "about two separate five-year periods" },
  { cell: "LTR X", looks: 12, cost: 0.1, fresh: 2, note: "about two separate five-year periods" },
];
export const rankWork = (w: Work): number => (Math.sqrt(w.looks) * (1 + w.fresh)) / (1 + 2 * w.cost);

/** What became of every result that passed after costs on past data. A pass with no line here fails map.test.ts. */
export const SINCE: Record<string, string> = {
  "2026-12-02-rule-sweep": "Today's listings only, so failed companies are missing, which flatters these rules; it does not survive the correction over the whole register.",
  "2026-12-07-history-seasonality": "The day before a holiday has shrunk to 0.39 of its early size (t 1.48 on SPY since 2006); small stocks in January are now ahead by less than they cost to trade.",
  "2026-12-07-history-extremes": "Since 2006 none of the three is clear of luck on its own (under 2 standard errors).",
  "2026-12-07-explosive-direction-logit-history": "The later half was 0.31 of the earlier; it does not survive the correction over the whole register. A forward record decides.",
  "2026-12-13-m5-commodity-hp-history": "The same commodity result with one more input; the same forward record decides.",
  "2026-12-07-crypto-dev-history": "One coin made most of it, over 15 weeks; it does not survive the correction over the whole register.",
  "2026-12-20-learn5-best-buy-formula": "A later attack found it fragile: +0.36% on 2016 to 2024 dates it had not seen. Its live record decides.",
  "2026-12-21-learn8-formula-fair-ties": "Held at 20 sessions, not at 60; the later attack on the same formula found it fragile.",
  "2026-12-31-card13-weather-high-history": "Long shots at 2 to 20 cents only, just over the bar (t 2.37), and nearly all of it in the second half; dearer picks made nothing, and it does not survive the correction over the whole register. A forward record decides.",
  "2026-12-06-h9-maker-taker-split": "Only since May 2025, at 91 to 99 cents, and only for resting orders; over the whole archive it lost 0.5% per dollar. A forward record decides.",
};

/** Entries whose cells have a verdict each: read from the entry's own results. */
export const CELL_VERDICTS: Record<string, () => Promise<Record<string, Verdict> | null>> = {
  "2026-12-29-sig21-empty-cells-batch": async () => (await import("./ledger.ts")).sig21CellVerdicts(),
  "2026-12-30-sig22-coin-cells-batch": async () => (await import("../sig22/ledger.ts")).coinCellVerdicts(),
  "2026-12-30-sig25-faulty-ones-again": async () => (await import("../sig25/said.ts")).sig25CellVerdicts(),
  "2026-12-30-strat2-bond-batch": async () => (await import("../strat2/said.ts")).bondCellVerdicts(),
};

type Entry = RegisterEntry & { strategyMap?: unknown };
export type Placement = { rows: readonly Row[] } | { reason: Reason } | null;
export function placementOf(e: Entry): Placement {
  if (PLACED[e.id]) return { rows: PLACED[e.id] };
  for (const [r, ids] of Object.entries(NOT_STRATEGY)) if (ids.includes(e.id)) return { reason: r as Reason };
  if (typeof e.strategyMap === "string" && e.strategyMap in NOT_STRATEGY) return { reason: e.strategyMap as Reason };
  return Array.isArray(e.strategyMap) ? { rows: e.strategyMap as Row[] } : null;
}

const PASS: readonly Verdict[] = ["passed", "passed in part"];
const NONE: readonly Verdict[] = ["void", "too few to tell", "withdrawn"];
export function stateOf(tests: readonly CellTest[]): State | null {
  const real = tests.filter((t) => t.verdict !== "descriptive record" && t.verdict !== "see results file" && t.verdict !== "will not be run");
  if (!real.length) return null;
  const has = (ms: readonly Measure[], vs: readonly Verdict[]) => real.some((t) => ms.includes(t.measure) && vs.includes(t.verdict));
  if (has(["after"], PASS)) return "passed";
  if (has(["before"], PASS)) return "before";
  if (has(["after", "before"], ["did not pass"])) return "failed";
  if (has(["score"], [...PASS, "did not pass"])) return "score";
  if (has(["saving"], [...PASS, "did not pass"])) return "saving";
  if (real.some((t) => t.verdict === "running")) return "running";
  if (real.some((t) => NONE.includes(t.verdict))) return "undecided";
  return "notrun";
}

export function emptyWhy(f: FamilyId, m: MarketId): { state: State; why: string } | null {
  const w = EMPTY.find(([fs, ms]) => fs.split(" ").includes(f) && ms.split(" ").includes(m));
  return w ? { state: w[2], why: w[3] } : null;
}

export type StrategyMap = { cells: Cell[]; missing: string[]; unexplained: string[]; strategies: number; notStrategies: Record<Reason, number>; entries: number };
export async function buildMap(entries: Entry[]): Promise<StrategyMap> {
  const at = new Map<string, CellTest[]>(), missing: string[] = [], unexplained: string[] = [];
  const notStrategies = { size: 0, business: 0, reader: 0, described: 0, rule: 0 } as Record<Reason, number>;
  let strategies = 0;
  for (const e of entries) {
    const p = placementOf(e);
    if (!p) { missing.push(e.id); continue; }
    if ("reason" in p) { notStrategies[p.reason]++; continue; }
    strategies++;
    const entry = (await verdictFor(e.id, entries)).verdict;
    const own = CELL_VERDICTS[e.id] ? await CELL_VERDICTS[e.id]() : null;
    for (const [f, ms, measure, verdict, why] of p.rows) for (const m of ms.split(" ")) {
      const k = `${f} ${m}`;
      if (!at.has(k)) at.set(k, []);
      at.get(k)!.push({ id: e.id, measure, verdict: own?.[k] ?? verdict ?? entry, why: why ?? null });
    }
  }
  const cells: Cell[] = [];
  for (const family of FAMILY_IDS) for (const market of MARKET_IDS) {
    const tests = at.get(`${family} ${market}`) ?? [], s = stateOf(tests);
    if (s) { cells.push({ family, market, state: s, tests, why: null }); continue; }
    const e = emptyWhy(family, market);
    if (!e) { unexplained.push(`${family} ${market}`); continue; }
    cells.push({ family, market, state: e.state, tests, why: e.why });
  }
  return { cells, missing, unexplained, strategies, notStrategies, entries: entries.length };
}

export type Counts = Record<State, number> & { cells: number; tested: number; empty: number };
export function countsOf(cells: readonly Cell[]): Counts {
  const c = Object.fromEntries(Object.keys(STATE_WORDS).map((s) => [s, 0])) as Counts;
  for (const x of cells) c[x.state]++;
  c.cells = cells.length;
  c.tested = c.passed + c.failed + c.before + c.score + c.saving + c.undecided;
  c.empty = c.open + c.nodata + c.nosense;
  return c;
}

/** How many cases a judged test had, from its own results file: "299 months", or null when no path is kept. */
export async function sampleOf(id: string): Promise<string | null> {
  const paths = SAMPLES[id], src = LEDGER[id];
  if (!paths || !src?.file || !src.exportName) return null;
  const mod = (await import(new URL(`../../../${src.file}`, import.meta.url).href)) as Record<string, unknown>;
  const got: string[] = [];
  for (const p of paths) {
    const v = p.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), mod[src.exportName]);
    if (typeof v !== "number") throw new Error(`${id}: ${p} is not a number in ${src.file}`);
    const word = p.split(".").at(-1)!;
    got.push(`${v} ${/^(n|count)$/.test(word) ? "cases" : word === "stationDays" ? "station-days" : word}`);
  }
  return got.join(" + ");
}
export { FAMILIES, MARKETS, MARKET_IDS, FAMILY_IDS, isAsset };
