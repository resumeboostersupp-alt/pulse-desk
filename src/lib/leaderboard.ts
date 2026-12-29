// models5 stage C: the model leaderboard, automatic demotion wording, and the champion / challenger rule.
// Pure. Every figure comes from a stored record or a results file handed in by the caller; nothing is scored here.
//
// THE RULE (written down 2026-12-13, models5 brief stage C):
//   1. A champion is the version a page shows. A challenger is a newer version recorded beside it.
//   2. A challenger replaces a champion on screen only after the challenger's own registered forward test has passed
//      AND the owner has decided the swap. Each decision is recorded in CHAMPION_DECISIONS with its date; a history
//      pass alone never swaps a champion.
//   3. When a forward record that has reached its registered read falls below its baseline, every place that shows
//      the model says so in the words of demotionWords(), automatically. The model is not removed by code: removal
//      is the owner's decision, recorded the same way.
//   4. Old versions and their verdicts are never changed; a new version gets a new register entry.

export const CHAMPION_RULE: readonly string[] = [
  "A champion is the version a page shows; a challenger is a newer version recorded beside it.",
  "A challenger replaces a champion on screen only after the challenger's own registered forward test has passed and the owner has decided the swap. Each decision is recorded here with its date. A history pass alone never swaps a champion.",
  "When a live record that has reached its registered read falls below its baseline, every place that shows the model says so, automatically. Code never removes a model; that is the owner's decision, recorded the same way.",
  "Old versions and their verdicts are never changed; a new version gets a new register entry.",
];

export type Decision = { date: string; model: string; champion: string; challenger: string | null; decided: string; by: "owner" | "rule"; note: string };

/** Every champion / challenger decision so far. Append only. */
export const CHAMPION_DECISIONS: readonly Decision[] = [
  { date: "2026-12-13", model: "swing-drawer-interval", champion: "Swing drawer's '8 in 10' return interval (did not pass its history test)", challenger: "Conformal stock range, 20 sessions", decided: "Not swapped. The challenger is shown under the champion and both are recorded; the swap waits for the challenger's forward test.", by: "owner", note: "Plan decision 3, relayed by the coordinator on 2026-12-13." },
  { date: "2026-12-13", model: "swing-ranking-chance", champion: "Swing ranking chance as issued", challenger: "The same chance read through its history table", decided: "The table is flat, so the list shows the group's history rate and 'No tested direction reading'; the issued number stays in the detail with its record. One code switch restores the old display.", by: "owner", note: "Plan decision 1, relayed by the coordinator on 2026-12-13." },
  { date: "2026-12-13", model: "price-12m", champion: "12-month stock range (passed, survivors only)", challenger: "Adaptive conformal 12-month range", decided: "Challenger not shown: it did not pass its history test (29 in 100 for ranges set in 2008).", by: "rule", note: "2026-12-12-m5-conformal-price-12m-history." },
  { date: "2026-12-13", model: "weather-chance", champion: "Weather corrected chance", challenger: "Calibration layer on the corrected chance", decided: "Challenger off: it did not pass its history test.", by: "rule", note: "2026-12-12-m5-calibration-weather-history." },
  { date: "2026-12-13", model: "stock-swing-size", champion: "Plain recent swing (EWMA) under the ranges", challenger: "Pooled-panel swing forecast (V3)", decided: "V3 is shown as the expected size of move in 'Where prices are heading', a new place, so no champion was replaced; the ranges stay built on the plain swing until a registered coverage test says otherwise.", by: "rule", note: "2026-12-13-m5-vol-panel-history passed; 2026-12-13-m5-vol-forward-pages records it." },
  { date: "2026-12-13", model: "commodity-direction", champion: "Explosive tab commodity rows ('Can't tell')", challenger: "Logistic with producers' hedging pressure", decided: "No display change: the new input added nothing and the months were already judged.", by: "owner", note: "Relayed by the coordinator on 2026-12-13." },
];

export type Kind = "range" | "chance" | "size" | "ranking";
export type Role = "champion" | "challenger" | "recorded only" | "not shown";

/** One model version on the leaderboard. `fwd` names where its live skill comes from. */
export type CatalogueRow = {
  id: string;
  name: string;
  kind: Kind;
  version: string;
  role: Role;
  /** What the live test compares it with; the past test where it has no live one. records-match.test.ts holds it to the cited entry. */
  baseline: string;
  /** tests1: what the past test compared it with, where that differs. */
  historyBaseline?: string;
  history: string | null;
  forward: string | null;
  /** estimates kinds that hold its forward rows (for the forward N when no kept record reads it). */
  kinds: string[];
  /** tests1: its rows sit inside another record, so none are counted here; the one day its test is read. */
  judged?: string;
  where: string;
  fwd?: { range?: string; chance?: "S" | "G" | "H5" | "D5"; btc?: true; vol?: true };
};

export const CATALOGUE: readonly CatalogueRow[] = [
  { id: "xasset-range", name: "Weekly and monthly range, funds, coins and currencies", kind: "range", version: "1 (2026-12-02)", role: "champion", baseline: "said 80 in 100", history: "2026-12-02-range-calibration", forward: "2026-12-12-m5-shown-ranges-forward", kinds: ["m5-range"], where: "Market pages", fwd: { range: "xasset" } },
  { id: "conformal-asset", name: "5- and 20-bar range, funds, coins and currencies", kind: "range", version: "2 (2026-12-12, conformal)", role: "challenger", baseline: "said 80 in 100", history: "2026-12-12-m5-conformal-assets-history", forward: "2026-12-13-m5-conformal-assets-forward", kinds: ["m5-range"], where: "Market pages, under the weekly range", fwd: { range: "conformal-asset-5" } },
  { id: "stock-fund-range", name: "Stock-fund weekly range", kind: "range", version: "1 (2026-12-02)", role: "champion", baseline: "said 80 in 100", history: "2026-12-02-stock-fund-range-repair", forward: "2026-12-12-m5-shown-ranges-forward", kinds: ["m5-range"], where: "Fund cards", fwd: { range: "stock-fund" } },
  { id: "price-12m", name: "12-month stock range", kind: "range", version: "1 (2026-12-02)", role: "champion", baseline: "said 80 in 100", history: "2026-12-02-price-target-12m", forward: "2026-12-12-m5-shown-ranges-forward", kinds: ["m5-range"], where: "Stock page chart", fwd: { range: "price-12m" } },
  { id: "price-12m-adaptive", name: "12-month stock range, adaptive", kind: "range", version: "2 (2026-12-12)", role: "not shown", baseline: "said 80 in 100", history: "2026-12-12-m5-conformal-price-12m-history", forward: null, kinds: [], where: "Not shown" },
  { id: "conformal-stock", name: "5- and 20-session stock range", kind: "range", version: "1 (2026-12-12, conformal)", role: "champion", baseline: "said 80 in 100", history: "2026-12-12-m5-conformal-stocks-history", forward: "2026-12-12-m5-conformal-stocks-forward", kinds: ["m5-stock-ranges-day"], where: "Stock page, 'Where prices are heading'", fwd: { range: "conformal-20" } },
  { id: "drawer-interval", name: "Swing drawer's '8 in 10' return interval", kind: "range", version: "1 (2026-12-08)", role: "champion", baseline: "said 80 in 100", history: "2026-12-08-sw2-horizons-history", forward: "2026-12-12-m5-shown-ranges-forward", kinds: ["m5-stock-ranges-day"], where: "Swing drawer (the conformal range is its challenger)", fwd: { range: "drawer-interval" } },
  { id: "drawer-swing", name: "Swing drawer's expected swing", kind: "size", version: "1 (2026-12-08)", role: "champion", baseline: "said one swing either way", historyBaseline: "the last 22 sessions' swing", history: "2026-12-08-sw2-horizons-history", forward: "2026-12-12-m5-shown-ranges-forward", kinds: ["m5-stock-ranges-day"], where: "Swing drawer", fwd: { range: "drawer-swing" } },
  { id: "vol-panel", name: "Expected size of a stock's next move", kind: "size", version: "1 (2026-12-13, pooled HAR V3)", role: "champion", baseline: "the plain recent swing (EWMA)", history: "2026-12-13-m5-vol-panel-history", forward: "2026-12-13-m5-vol-forward-pages", kinds: ["m5-vol"], where: "Stock page, 'Where prices are heading'", fwd: { vol: true } },
  { id: "swing-size", name: "Weekly and monthly swing size, eight asset classes", kind: "size", version: "1 (2026-12-02)", role: "champion", baseline: "last period's swing and the long-run average", history: "2026-12-02-swing-size-forecast", forward: null, kinds: [], where: "Market pages (sets the range width)" },
  { id: "catalyst-size", name: "Size of the move on an earnings report", kind: "size", version: "1 (2026-12-07)", role: "champion", baseline: "the stock's own past report moves", history: "2026-12-07-catalyst-size-history", forward: "2026-12-07-catalyst-size-forward", kinds: [], where: "Catalysts" },
  { id: "swing-ranking", name: "Swing ranking chance (target before stop)", kind: "chance", version: "1 (2026-12-08)", role: "champion", baseline: "the chance as issued, before its history table", historyBaseline: "the average stock, random entries and a simpler model, after costs", history: "2026-12-08-sw2-ensemble-history", forward: "2026-12-12-m5-chance-table-forward", kinds: ["swing2-top20-day"], where: "Swing tab (shown as the group rate)", fwd: { chance: "S" } },
  { id: "drawer-up5", name: "Swing drawer: chance of a close 5% higher", kind: "chance", version: "1 (2026-12-08)", role: "champion", baseline: "the chance as issued, before its history table", historyBaseline: "the base rate", history: "2026-12-08-sw2-horizons-history", forward: "2026-12-13-m5-drawer-horizons-forward", kinds: ["m5-stock-ranges-day"], where: "Swing drawer", fwd: { chance: "H5" } },
  { id: "drawer-down5", name: "Swing drawer: chance of a close 5% lower", kind: "chance", version: "1 (2026-12-08)", role: "champion", baseline: "the chance as issued, before its history table", historyBaseline: "the base rate", history: "2026-12-08-sw2-horizons-history", forward: "2026-12-13-m5-drawer-horizons-forward", kinds: ["m5-stock-ranges-day"], where: "Swing drawer", fwd: { chance: "D5" } },
  { id: "revgrowth", name: "Revenue growth chance", kind: "chance", version: "1 (2026-12-08)", role: "champion", baseline: "the chance as issued, before its history table", historyBaseline: "the base rate and two growth rules", history: "2026-12-08-revgrowth-a-keeps-growing-history", forward: "2026-12-12-m5-chance-table-forward", kinds: ["revgrowth-est"], where: "Growth cards", fwd: { chance: "G" } },
  { id: "btc15", name: "Bitcoin, this 15 minutes", kind: "chance", version: "1", role: "champion", baseline: "the side the price is on wins", history: null, forward: "2026-12-12-m5-btc15-forward", kinds: ["btc15"], where: "Today; Crypto", fwd: { btc: true } },
  { id: "explosive4", name: "Big-move chance (25% either way in 10 sessions)", kind: "chance", version: "4 (2026-12-08)", role: "champion", baseline: "the base rate", history: "2026-12-08-explosive4-stocks-history", forward: "2026-12-08-explosive4-forward", kinds: ["explosive4-day"], where: "Explosive and market pages" },
  { id: "squeeze-v2", name: "Squeeze chances", kind: "chance", version: "2 (2026-12-07)", role: "champion", baseline: "squeeze version 1", historyBaseline: "squeeze version 1 and the base rate", history: "2026-12-07-squeeze-v2-history", forward: "2026-12-07-squeeze-v2-forward", kinds: ["squeeze-v2-day"], where: "Squeeze watch" },
  { id: "earnings-beat", name: "Earnings beat chance", kind: "chance", version: "1 (2026-12-02)", role: "champion", baseline: "companies with 0 or 1 beats in their last three reports", history: "2026-12-02-earnings-beat", forward: null, kinds: ["earnings-beat"], where: "Earnings card" },
  { id: "crypto-drivers", name: "Coin 1-, 7- and 30-day range and rise chance", kind: "range", version: "1 (2026-12-07)", role: "champion", baseline: "said 80 in 100; the base rate", history: "2026-12-07-crypto-drivers-history", forward: "2026-12-07-crypto-drivers-forward", kinds: ["coin-drivers-day"], where: "Coins" },
  { id: "drivers", name: "Stock drivers outlook", kind: "chance", version: "1 (2026-12-07)", role: "recorded only", baseline: "the base rate", history: "2026-12-07-drivers-ensemble-history", forward: "2026-12-07-drivers-ensemble-forward", kinds: ["drivers-day"], where: "Base rate shown" },
  { id: "commodity-direction", name: "Commodity direction after an unusual move", kind: "chance", version: "1 (2026-12-07)", role: "recorded only", baseline: "same way as the move, and a coin flip", history: "2026-12-07-explosive-direction-logit-history", forward: null, kinds: ["explosive-direction-day"], where: "Explosive tab ('Can't tell')" },
  { id: "commodity-hp", name: "Commodity direction with producers' hedging", kind: "chance", version: "2 (2026-12-13)", role: "not shown", baseline: "the older model's bar: a coin flip and going with or against the move, after costs", history: "2026-12-13-m5-commodity-hp-history", forward: null, kinds: [], where: "Not shown" },
  { id: "ranker", name: "Ranking stocks by their next 5 or 20 sessions", kind: "ranking", version: "1 (2026-12-13, four tries)", role: "not shown", baseline: "the bottom tenth, after costs", history: "2026-12-13-m5-ranker-history", forward: null, kinds: [], where: "Not shown ('No tested direction reading')" },
  { id: "learn1-wl", name: "Winners and losers model (chance to beat SPY after costs)", kind: "chance", version: "wl-1 (2026-12-14)", role: "champion", baseline: "SPY, after costs", historyBaseline: "the share of all stocks that beat SPY, and the bottom tenth, after costs", history: "2026-12-14-learn1-wl-model-history", forward: "2026-12-14-learn1-wl-model-forward", kinds: ["learn1-wl-day"], where: "Stock Signal cards (rating; HOLD where the test does not back a call)" },
  { id: "regime", name: "Market state (calm, mixed, stressed)", kind: "range", version: "1 (2026-12-13)", role: "champion", baseline: "the range's coverage in each state", history: "2026-12-13-m5-regime-history", forward: "2026-12-13-m5-stage-b-forward", kinds: ["m5-regime-day"], where: "'Where prices are heading'" },
  { id: "nfl-game", name: "NFL game model", kind: "chance", version: "1 (2026-12-05)", role: "recorded only", baseline: "the betting market", history: "2026-12-05-nfl-game-model-history", forward: "2026-12-05-nfl-game-model-forward", kinds: ["game"], where: "NFL desk" },
  { id: "weather-corrected", name: "Weather corrected chance", kind: "chance", version: "1 (2026-12-02)", role: "champion", baseline: "the uncorrected forecast", historyBaseline: "the uncorrected forecast, on an older source of station readings", history: "2026-12-02-weather-bias-correction", forward: "2026-12-14-weather-correction-cli-forward", kinds: [], judged: "2027-04-07", where: "Weather bets" },
];

// ------------------------------------------------------------------ live skill and status

export type Live = {
  /** From the range record: id, graded, held, state, line. */
  ranges: Array<{ id: string; graded: number; held: number | null; state: string; line: string }>;
  /** From the chance record. */
  chances: Array<{ id: string; n: number; gain: number | null; verdict: string; line: string }>;
  btc: { n: number; gain: number | null; verdict: string; line: string } | null;
  vol: Array<{ h: number; n: number; gain: number | null; verdict: string; line: string }>;
  /** Graded rows per estimates kind. */
  scored: Record<string, number>;
};

export type History = { verdict: string; said: string | null };

export type Board = {
  id: string; name: string; kind: Kind; version: string; role: Role; baseline: string; where: string;
  history: string | null; historyVerdict: string;
  forward: string | null;
  forwardN: number;
  /** Live skill against the baseline, in words with its figure; null when the record has not reached its read. */
  skill: string | null;
  status: "below its baseline" | "holding" | "too few to tell" | "no live record" | "not shown";
  demotion: string | null;
  historyBaseline?: string;
  /** The one day its test is read, where its rows are not counted here. */
  judged?: string;
};

const in100 = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)} in 100`);

/** The automatic words for a model whose read-ready live record fell below its baseline. */
export function demotionWords(name: string, n: number, baseline: string): string {
  return `Below its baseline live: ${name}'s live record (${n.toLocaleString("en-US")} graded) has fallen below ${baseline}. It is still shown, marked like this, until the owner decides; a challenger replaces it only after the challenger's own forward test passes.`;
}

/** Whether a kept live state is a read that went against the model. */
export function belowBaseline(state: string): boolean {
  return state === "not holding" || state === "did not pass" || state === "the exchange better";
}

export function buildBoard(live: Live, history: Record<string, History>): Board[] {
  return CATALOGUE.map((c) => {
    let n = c.kinds.reduce((s, k) => s + (live.scored[k] ?? 0), 0);
    let skill: string | null = null;
    let state = "";
    if (c.fwd?.range) {
      const r = live.ranges.find((x) => x.id === c.fwd!.range);
      if (r) { n = r.graded; state = r.state; if (r.state === "holding" || r.state === "not holding") skill = `held ${in100(r.held)} of a said 80`; }
    } else if (c.fwd?.chance) {
      const r = live.chances.find((x) => x.id === c.fwd!.chance);
      if (r) { n = r.n; state = r.verdict; if (r.gain != null && r.verdict !== "too few to tell") skill = `miss score ${r.gain >= 0 ? "better" : "worse"} than ${c.baseline} by ${Math.abs(r.gain).toFixed(4)}`; }
    } else if (c.fwd?.btc && live.btc) {
      n = live.btc.n; state = live.btc.verdict;
      if (live.btc.gain != null && live.btc.verdict !== "too few to tell") skill = `miss score ${live.btc.gain >= 0 ? "better" : "worse"} than the rule by ${Math.abs(live.btc.gain).toFixed(4)}`;
    } else if (c.fwd?.vol && live.vol.length) {
      n = Math.min(...live.vol.map((v) => v.n));
      const read = live.vol.filter((v) => v.verdict !== "too few to tell");
      state = read.some((v) => v.verdict === "not holding") ? "not holding" : read.length === live.vol.length ? "holding" : "too few to tell";
      if (read.length) skill = read.map((v) => `${v.h} sessions: QLIKE gain ${v.gain?.toFixed(3)}`).join("; ");
    }
    const hv = c.history ? history[c.history]?.verdict ?? "see results file" : "no history test";
    const below = belowBaseline(state);
    const status: Board["status"] = c.role === "not shown" ? "not shown" : below ? "below its baseline" : state === "holding" || state === "passed" ? "holding" : c.forward ? (n || c.judged ? "too few to tell" : "no live record") : "no live record";
    return {
      id: c.id, name: c.name, kind: c.kind, version: c.version, role: c.role, baseline: c.baseline, where: c.where,
      history: c.history, historyVerdict: hv, forward: c.forward, forwardN: n, skill, status,
      demotion: below ? demotionWords(c.name, n, c.baseline) : null,
      ...(c.judged ? { judged: c.judged } : {}),
      ...(c.historyBaseline ? { historyBaseline: c.historyBaseline } : {}),
    };
  });
}

/** Which version a page should show for a model with a recorded decision: the champion unless a swap was decided. */
export function onScreen(model: string, challengerForwardPassed: boolean, decisions: readonly Decision[] = CHAMPION_DECISIONS): "champion" | "challenger" {
  const last = [...decisions].reverse().find((d) => d.model === model);
  if (!last || !challengerForwardPassed) return "champion";
  return /^Swapped\b/.test(last.decided) && last.by === "owner" ? "challenger" : "champion";
}

/** The Live skill cell (dataaudit8 A5): the figure once read; else whether a live record exists and how far it has got. Pure. */
export function skillText(r: Pick<Board, "skill" | "forward" | "forwardN" | "judged">): string {
  if (r.skill) return r.skill;
  if (!r.forward) return "no live record";
  if (r.judged) return `not read yet (judged once on ${r.judged})`;
  return `not read yet (${r.forwardN.toLocaleString("en-US")} graded)`;
}
