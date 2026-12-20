// Rule reader v4 (media7, 2026-12-20; register 2026-12-20-media7-scorer-v4). Pure. NOT the site's reader until that
// entry passes: every page reads rule reader v3 (sentiment-core/stance.ts) until a later commit names the entry.
//
// v4 is v3's engine (makeStance) over v3's cue tables, changed only where media6's scored check found v3 wrong
// (research/media6-data/scorer-check-1.md: recall 0.48 positive, 0.35 negative; most misses a real lean read as
// neutral). Four kinds of change, each listed below so a reader can check them:
//   1. INFLECTIONS. v3's phrases miss plurals and other forms: "analysts cut price targets", "catches fire",
//      "raises benchmark interest rates", and "won" matched inside "won't".
//   2. MISSING PHRASES. Plain good or bad news the tables lack: "meets primary, secondary endpoints", "FDA accepts",
//      "sees another 28%", "vote of confidence", "fair value trim", "under threat", "war cuts supply".
//   3. QUESTIONS. "Datadog Cuts Guidance, Is The Stock Still A Bargain?" was one question clause, so the statement
//      before the comma decided nothing; the statement now stands as its own clause.
//   4. FALSE LEANS. A comparison with the market ("exceeds market returns", "outperforms broader market"), a price
//      level ("near its 52-week low"), "to beat", a software "upgrade" and product launches are not a view.
// Treasury notes get their own table (toward the note's PRICE: lower yields are positive); v3 read them with the
// dollar's table.
import { COIN_CUES, COMMODITY_CUES, FINANCE_CUES, FX_CUES, INDEX_CUES, makeStance, type CueTable, type StanceRead } from "../sentiment-core/stance.ts";
import { classGate, type Gate } from "../sentiment-core/evaluate.ts";
import type { Measured } from "../sentiment-core/measured.ts";
import type { AssetClass } from "../sentiment-core/relevance.ts";

export const STANCE_V4 = "rules-v4";
export const V4_TEST_ID = "2026-12-20-media7-scorer-v4";

/** Plural and other forms of the nouns v3's phrases name once. */
function inflect(s: string): string {
  return s
    .replace(/target(?![s?\w])/g, "targets?")
    .replace(/forecast(?![s?\w])/g, "forecasts?")
    .replace(/estimate(?![s?\w])/g, "estimates?")
    .replace(/^won$/, "won(?!['’]t)")
    .replace(/^caught fire$/, "(?:caught|catch(?:es|ing)?) fire");
}

type Change = { add?: readonly string[]; drop?: readonly string[] };
function derive(base: CueTable, up: Change, down: Change, extra: Partial<CueTable> = {}): CueTable {
  const make = (list: readonly string[], c: Change) => [...list.filter((s) => !(c.drop ?? []).includes(s)).map(inflect), ...(c.add ?? [])];
  return { ...base, up: make(base.up, up), down: make(base.down, down), ...extra };
}

const FINANCE_V4 = derive(
  FINANCE_CUES,
  {
    // A product notice or a level is not a view (media6's guide); the analyst and deal forms stay.
    drop: ["nears?", "launch(?:es|ed)?", "debuts?", "unveils?", "expands?", "lands?", "tops", "(?:double |earnings |revenue )?beats?", "upgrade[sd]?(?! nears)"],
    add: [
      "nears? (?:fda )?(?:approval|a deal|deal)", "lands? (?:a |an |the )?(?:deal|contract|order|rights|customer)", "landing (?:the|a|an) ", "(?<!to )(?:double |earnings |revenue )?beats?",
      "(?<!quantum |network |protocol |software |hardware |chip |platform )upgrade[sd]?(?! (?:could|will|may|takes?|path|cycle))",
      "meets? (?:its )?(?:co-)?(?:primary|secondary|main|key)(?:,? (?:and )?(?:primary|secondary))* (?:and secondary )?endpoints?", "(?:achieved|achieves|met) (?:its |the |all )?(?:primary |main )?(?:endpoints?|goals?)", "achieved and maintained", "positive phase (?:\\d|i+)", "promising", "fda accepts", "accept(?:s|ed) .{0,40}(?:filing|application|sbla|bla|nda|snda)s?", "improvements?",
      "sees? another \\d+%", "sees? (?:\\d+% )?(?:more )?upside", "vote of confidence", "no-brainer", "reasons? to buy", "makes? .{0,40} a buy", "top play", "phenomenal", "doubters got wrong", "sees? (?:a |an |major |big |new )?opportunit\\w+", "trade at a discount", "pays? off",
      "inks? .{0,40}(?:deal|contract|agreement)", "invests? \\$", "partners? with", "targets? \\$", "spur\\w* growth", "double-digit growth", "backlog strength", "(?:sales|activity|demand|orders|bookings|volume|spending) (?:surge|soar|jump|climb|rise|grow)s?", "(?:volume|sales|revenue|spending) up \\d", "holds? firm", "hits? (?:a )?record", "strong (?:[\\w-]+ ){1,3}(?:momentum|growth|demand|sales|results)",
      "buys? the dip", "add more", "may add more",
    ],
  },
  {
    drop: [],
    add: [
      "fair value (?:trim|cut)", "trim(?:s|med)? .{0,20}(?:target|fair value)", "(?:above|over) (?:its )?fair value", "under threat", "misstep", "exposes? (?:a )?risk", "feeling the pain", "bad news", "expensive way", "(?:an? |its |big )problem", "accus\\w+", "(?:i'm|i am|we're|we are) not buying", "that's enough", "that’s enough", "tougher questions", "getting smaller", "stall(?:s|ed|ing)", "cost (?:them|it|investors|shareholders) (?:over |more than )?\\$", "(?:won't|will not|not) .{0,40}until 20\\d\\d", "mess", "\\bdisruption\\b",
    ],
  },
);

const COMMODITY_V4 = derive(
  COMMODITY_CUES,
  {
    add: ["(?:projectile|missile|drone|rocket) strikes?", "strikes? (?:near|in|off)", "hit by (?:an? )?(?:unidentified )?(?:projectile|missile|drone|rocket)", "battles? (?:a )?fire", "disrupt(?:s|ing|ed)? (?:\\w+ ){0,4}(?:supply|supplies|exports?|output|production|shipments?)", "cuts? (?:\\w+ )?supply", "fuels? demand", "demand (?:boom|surge|jump)s?", "buy more"],
  },
  {
    add: ["(?:production|output|harvest|crop) (?:rises?|rose|jumps?|grows?|increases?|climbs?)", "larger harvest", "strengthen\\w* .{0,20}supply", "(?:adds?|boosts?) .{0,30}supply"],
  },
);

const COIN_V4 = derive(
  COIN_CUES,
  { add: ["buys? (?:another |more )?[\\d,.]+ (?:bitcoin|btc|eth|ether|sol|tokens?)", "acquires? (?:another |more )?[\\d,.]+", "(?:selloff|sell-off|panic|worst) .{0,24}(?:behind us|over)", "may already be over", "ends? .{0,24}losing streak", "holdings? .{0,30}(?:reach|reaches|top|tops)"] },
  { add: [] },
);

const FX_V4 = derive(FX_CUES, { add: ["raises? (?:its )?(?:benchmark |key |policy )?(?:interest )?rates?", "lifts? the (?:dollar|currency)"] }, { add: ["lowers? (?:its )?(?:benchmark |key |policy )?(?:interest )?rates?"] });

/** Treasury notes, toward their PRICE: lower yields and buying are positive; higher yields and selling are negative. */
const RATES_V4: CueTable = {
  up: ["lowers? .{0,30}yields?", "yields? (?:fall|fell|drop|dropped|slide|slid|ease|eased|retreat)\\w*", "(?:prefer )?buying (?:treasur\\w+|notes|bonds)", "rate cuts?", "dovish", "safe[- ]haven", "demand for (?:treasur\\w+|bonds|notes)"],
  down: ["yields? (?:rise|rose|jump|jumped|climb|climbed|surge|surged|spike|spiked)\\w*", "hawkish", "rate hikes?", "sell-?off in (?:bonds|treasuries)", "deficit", "downgrade[sd]?", "term premium"],
  priceUp: [],
  priceDown: [],
  broad: null,
  causeCounts: true,
};

const INDEX_V4 = derive(INDEX_CUES, { add: [] }, { add: [] });

export const CUES_V4 = { equity: FINANCE_V4, crypto: COIN_V4, commodity: COMMODITY_V4, index: INDEX_V4, fx: FX_V4, rates: RATES_V4 } as const;
const READERS_V4 = Object.fromEntries(Object.entries(CUES_V4).map(([k, t]) => [k, makeStance(t)])) as Record<keyof typeof CUES_V4, ReturnType<typeof makeStance>>;

const MARKET_COMPARE = /\b(?:exceeds|exceeded|outperforms|outperformed|outpaces|outpaced|beats|lags|lagged|underperforms|underperformed|trails|trailed|tops) (?:the )?(?:broader |broad |overall |wider )?(?:stock )?market(?: returns| gains)?\b/gi;
const LEVEL_NEAR = /\bnear (?:its |a |the )?(?:52-week|all-time|multi-year|\d+-year) (?:low|high)s?\b/gi;
const STATEMENT_THEN_QUESTION = /,\s+(?=(?:is|are|should|can|will|does|do|time to)\s[^,]*\?\s*$)/i;

/** The headline as v4 reads it (changes 3 and 4 in the header). */
export function prepareV4(title: string): string {
  return String(title ?? "")
    .replace(MARKET_COMPARE, "compared with the market")
    .replace(LEVEL_NEAR, "at a price level")
    .replace(STATEMENT_THEN_QUESTION, ". ");
}

/** The stance of a headline for an asset of this class, by rule reader v4. */
export function stanceOfV4(cls: keyof typeof CUES_V4, title: string, snippet?: string | null): StanceRead {
  return READERS_V4[cls](prepareV4(title), snippet == null ? snippet : prepareV4(snippet));
}

/**
 * What v4 scored on 2026-12-20-media7-scorer-v4's TEST set (data/fixtures/media7-pairs.json: headlines labelled by hand
 * before either reader ran on them; research/media7-data/scorer-v4-1.json). stance-v4.test.ts recomputes every figure
 * from the file and fails if one moves. The page shows a class's lean only when it clears the same bar as v3's
 * (sentiment-core/evaluate.ts: 70% on 30 or more pairs): stocks do (they did not under v3: 67% on 30); coins do not.
 */
export const STANCE_V4_MEASURED: Record<AssetClass, Measured> = {
  equity: { pairs: 193, accuracy: 0.736, wrongWay: 1, leanCalls: 33, leanRight: 24, from: "fresh" },
  crypto: { pairs: 63, accuracy: 0.603, wrongWay: 2, leanCalls: 16, leanRight: 10, from: "fresh" },
  commodity: { pairs: 11, accuracy: 0.727, wrongWay: 1, leanCalls: 7, leanRight: 6, from: "fresh" },
  index: { pairs: 9, accuracy: 0, wrongWay: 0, leanCalls: 9, leanRight: 0, from: "fresh" },
  fx: { pairs: 11, accuracy: 0.818, wrongWay: 1, leanCalls: 1, leanRight: 0, from: "fresh" },
  rates: { pairs: 2, accuracy: 1, wrongWay: 0, leanCalls: 0, leanRight: 0, from: "fresh" },
};

/** Whether a class's media lean is shown as a lean under v4, and the sentence that says why. */
export function stanceGateV4(cls: AssetClass): Gate {
  return classGate(STANCE_V4_MEASURED[cls]);
}
