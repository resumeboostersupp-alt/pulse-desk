// sentiment-core / stance: which way a headline leans for the asset it is about (sentiment3, 2026-12-12). Pure.
//
// STANCE VERSION 3. The site's tone v1 and v2 word rules are frozen and untouched; this is a new, separately
// measured reading. It reads the headline and at most the first 200 characters of the stored summary, and returns
// positive, negative or neutral WITH the words that decided it, so a reader can check every call.
//   - Cue words are matched on word boundaries, clause by clause (cues.ts). "not", "no", "fails to" turn a cue round.
//   - A clause that asks a question decides nothing ("Is it time to buy?").
//   - Words after "but" count double; words under "despite" count half.
//   - A PRICE MOVE is not a view. "Stock falls 4%" is neutral unless the headline or the summary gives a reason that
//     is itself a cue ("falls after downgrade"), and never when the reason is the whole market.
//   - Mixed cues that cancel are neutral.
// `makeStance(table)` is generic: the bet cards and the catalysts readers pass their own cue tables. The tables for
// stocks, coins, commodities (toward the PRICE: a supply disruption is positive), US stock indexes and the dollar are
// below. Accuracy per class is measured on held-out hand labels (sentiment-core.test.ts) and a class under the bar
// shows "unclear" instead of a lean (evaluate.ts).
import { clausesOf, hitsIn, lex, type Lex } from "./cues.ts";
import { tidy } from "./text.ts";

export const STANCE_VERSION = 3;

export type Stance = "positive" | "negative" | "neutral";
export type CueHit = { text: string; dir: 1 | -1; where: "headline" | "summary"; weight: number; negated: boolean; kind: "view" | "price" };
export type StanceRead = { stance: Stance; score: number; cues: CueHit[]; priceMove: 1 | -1 | 0; why: string };
export type CueTable = {
  /** Phrases (regex source, lower case) that lean up / down for the subject. */
  up: readonly string[];
  down: readonly string[];
  /** Words that only report the subject's own price going up / down. Counted only beside a reason. */
  priceUp?: readonly string[];
  priceDown?: readonly string[];
  /** A reason that is not about the subject (the whole market): a price move explained by it stays neutral. */
  broad?: RegExp | null;
  /** When true a price move with any stated reason ("as", "after", "on") takes its own direction (coins, commodities). */
  causeCounts?: boolean;
  /** Dropped when this matches before a cue (the bet cards' subject guard). */
  guard?: RegExp | null;
};

const SUMMARY_WEIGHT = 0.5;
/** A lean needs this much net weight: one clear headline cue, or two in the summary. */
export const LEAN_AT = 0.75;

function split(text: string): Array<{ text: string; weight: number }> {
  // "X, but Y": Y counts double. "X despite Y" / "X even as Y": Y counts half.
  const out: Array<{ text: string; weight: number }> = [];
  const but = text.split(/,? but |, yet | however,? /);
  but.forEach((part, i) => {
    const w = but.length > 1 && i === but.length - 1 ? 2 : 1;
    const d = /^(.*?)(?:\bdespite\b|\beven as\b|\beven though\b|\balthough\b)(.*)$/.exec(part);
    if (d) {
      const rest = /^(.*?)(,.*)$/.exec(d[2]);
      out.push({ text: d[1], weight: w }, { text: rest ? rest[1] : d[2], weight: w * 0.5 });
      if (rest) out.push({ text: rest[2], weight: w });
    } else out.push({ text: part, weight: w });
  });
  return out.filter((p) => p.text.trim());
}

const REASON = /\b(?:as|after|on|amid|following|because|thanks to|due to|over)\b/;

/** A stance reader over one cue table. */
export function makeStance(table: CueTable): (title: string, snippet?: string | null) => StanceRead {
  // Longer phrases are tried first, so "walk back gains" is found before "gains".
  const longFirst = (l: Lex): Lex => [...l].sort((a, b) => b[0].source.length - a[0].source.length);
  const view: Lex = longFirst(lex(table.up, table.down));
  const price: Lex = longFirst(lex(table.priceUp ?? [], table.priceDown ?? []));
  const guard = table.guard ?? null;
  const read = (text: string, where: "headline" | "summary", base: number): { cues: CueHit[]; asked: boolean } => {
    const cues: CueHit[] = [];
    let asked = false;
    for (const clause of clausesOf(text)) {
      const q = clause.asked === true || /^(?:will|can|could|is|are|does|do|did|should|would|has|have|time to) /.test(clause.text);
      for (const part of split(clause.text)) {
        const v = q ? [] : hitsIn(part.text, view, guard);
        // A price word inside a longer view phrase ("buy the dip") is part of that phrase.
        const p = hitsIn(part.text, price, guard).filter((x) => !v.some((h) => h.text.length > x.text.length && h.at < x.at + x.text.length && x.at < h.at + h.text.length));
        for (const h of p) cues.push({ text: h.text, dir: h.dir, where, weight: base * part.weight, negated: h.negated === true, kind: "price" });
        if (q) {
          asked = true;
          continue;
        }
        for (const h of v) {
          if (p.some((x) => h.at < x.at + x.text.length && x.at < h.at + h.text.length)) continue;
          cues.push({ text: h.text, dir: h.dir, where, weight: base * part.weight, negated: h.negated === true, kind: "view" });
        }
      }
    }
    return { cues, asked };
  };
  return (titleIn, snippetIn) => {
    const title = tidy(titleIn);
    const snippet = tidy(snippetIn ?? "").slice(0, 200);
    const t = read(title, "headline", 1);
    const s = snippet ? read(snippet, "summary", SUMMARY_WEIGHT) : { cues: [], asked: false };
    const all = [...t.cues, ...s.cues];
    const views = all.filter((c) => c.kind === "view");
    const moves = t.cues.filter((c) => c.kind === "price");
    const sum = (cs: CueHit[]) => cs.reduce((a, c) => a + c.dir * c.weight, 0);
    const moveDir = Math.sign(sum(moves)) as 1 | -1 | 0;
    let score = sum(views);
    let why = "";
    const lower = `${title} ${snippet}`.toLowerCase();
    const broad = table.broad ? table.broad.test(lower) : false;
    if (moveDir !== 0) {
      const titleViews = t.cues.filter((c) => c.kind === "view");
      const agree = views.filter((c) => c.dir === moveDir);
      const reasonInTitle = REASON.test(title.toLowerCase());
      if (broad && titleViews.length === 0) {
        score = 0;
        why = "a price move put down to the whole market: not a view on this asset";
      } else if (agree.length > 0) {
        // The move and a stated reason point the same way: the move counts once.
        score = sum(views) + moveDir * 0.5;
        why = "a price move with a stated reason";
      } else if (views.length === 0 && table.causeCounts && reasonInTitle && !broad) {
        score = moveDir;
        why = "a price move with a stated cause";
      } else if (views.length === 0) {
        score = 0;
        why = "a bare price move: not a view";
      } else why = "the price moved one way and the words lean the other";
    }
    const stance: Stance = score >= LEAN_AT ? "positive" : score <= -LEAN_AT ? "negative" : "neutral";
    if (!why) {
      if (views.length === 0) why = t.asked ? "the headline only asks a question" : "no word that leans either way";
      else if (stance === "neutral") why = "the words that lean cancel out or are too weak";
      else why = `${stance === "positive" ? "leans up" : "leans down"} on ${views.filter((c) => c.dir === (stance === "positive" ? 1 : -1)).map((c) => `"${c.text}"`).slice(0, 3).join(", ")}`;
    } else if (stance !== "neutral") why = `${why}: ${views.concat(moves).filter((c) => c.dir === (stance === "positive" ? 1 : -1)).map((c) => `"${c.text}"`).slice(0, 3).join(", ")}`;
    return { stance, score: Math.round(score * 100) / 100, cues: all, priceMove: moveDir, why };
  };
}

// ---------------------------------------------------------------- cue tables

const PCT = "(?:nearly |almost |more than |over |about |around |roughly )?\\d+(?:\\.\\d+)?%";
export const PRICE_UP = ["rises?", "rose", "risen", "jumps?", "jumped", "surges?", "surged", "surging", "soars?", "soared", "soaring", "climbs?", "climbed", "climbing", "rall(?:y|ies|ied|ying)", "gains?(?! on)", "gained", "gaining", "spikes?", "rockets?", "pops?", "rebounds?", "trading higher", "moves? higher", "outpaced the stock market", `(?:is |are )?up ${PCT}`, "all-time high", "52-week high", "tops? \\$[\\d,.]+k?"];
export const PRICE_DOWN = ["falls?", "fell", "fallen", "falling", "sinks?", "sank", "sinking", "slides?", "slid", "sliding", "drops?", "dropped", "dropping", "tumbles?", "tumbled", "plunges?", "plunged", "slumps?", "slumped", "dips?", "dipped", "declines?", "declined", "slips?", "slipped below", "tanks?", "crash(?:es|ed)?", "swoon\\w*", "trading lower", "walk back gains", "pullback", `(?:is |are )?down ${PCT}`, "down (?:around|about|nearly) \\d+%", "52-week low", "keeps? going down", "extends? slide", "losing week"];

/** Stocks and funds. */
export const FINANCE_CUES: CueTable = {
  up: [
    "upgrade[sd]?(?! nears)", "upgraded to (?:strong )?buy", "rais(?:es|ed|ing) (?:its |their |the )?(?:price )?(?:target|guidance|outlook|forecast|dividend|stake)", "(?:price )?target (?:raised|hiked|lifted)", "hikes? (?:price )?target", "initiat\\w+ .{0,30}(?:buy|outperform|overweight)", "outperform", "overweight", "buy rating", "top pick",
    "(?:double |earnings |revenue )?beats?", "tops? (?:estimates|expectations|forecasts)", "strong (?:outlook|growth|demand|results|quarter|earnings|sales|momentum|growth stock|momentum stock|value stock|buy)", "record (?:revenue|sales|profit|quarter|deliveries|backlog|bookings)", "revenue (?:soars|surges|jumps|climbs)", "margins? expand\\w*", "profit rose", "accelerat\\w+", "to surpass", "surpass(?:es|ed)?", "growth opportunity", "lucrative", "boom(?:s|ing)?", "pulls? in \\$",
    "wins?", "won", "awarded", "secures?", "lands?", "approv(?:al|ed|es)", "clear(?:ed|ance)", "first to receive", "nears?", "launch(?:es|ed)?", "debuts?", "unveils?", "expands?", "collaborate[sd]?", "partnership", "teams? up", "joins?", "targets? (?:up to )?\\d", "on the rise",
    "buy the dip", "should buy", "time to buy", "a (?:top|great|strong) .{0,20}stock", "could be (?:a top|cheap|a bargain)", "undervalued", "cheap", "bullish", "bull case", "praises?", "love", "piling (?:on|into)", "buys? (?:stock|shares)", "bought (?:stock|shares)", "insider buying", "buyback", "repurchase", "optimism", "upbeat", "resilient", "going to work", "milestone", "breakthrough", "positive (?:data|results|topline|opinion|chmp opinion|recommendation)",
    "hikes? (?:its |the )?(?:outlook|guidance|forecast|dividend)", "lifts? (?:its |the )?(?:outlook|guidance|forecast|stake)", "lifting (?:his|her|their|its) stake", "boosts? (?:its |the )?(?:outlook|guidance|forecast|dividend|stake)", "improv(?:ed|es|ing)", "solid", "blowout", "great news", "good news", "favou?rs?", "sees? .{0,12}upside", "\\d+% upside", "room for", "growth plan", "fast (?:\\w+ )?growth", "keeps growing", "backs him up", "closes in on", "outshines?", "outperforms?", "tops", "records?(?= in| for)", "sets? .{0,24}records?", "unprecedented", "response rate", "survival benefit", "durable responses?", "reduces? (?:the )?(?:progression |risk)", "meets? (?:primary )?endpoint", "statistically significant", "fda (?:approves|clears|grants)", "(?:director|ceo|cfo|insider|chairman) (?:just )?(?:bought|buys)", "bets big", "advances", "turnaround is", "profitab(?:le|ility) (?:for the first|milestone)", "raises? \\$[\\d.]+ ?(?:m|b)\\w* (?:series|round)", "contract (?:win|award)", "order (?:win|backlog)", "strong(?:er)? than expected", "better than expected", "exceeds?", "dividend (?:hike|increase|that keeps growing)",
  ],
  down: [
    "downgrade[sd]?", "cuts? (?:its |their |the )?(?:price )?(?:target|guidance|outlook|forecast|dividend|jobs)", "(?:price )?target (?:cut|lowered|slashed)", "lowers? (?:price )?(?:target|guidance|outlook|forecast)", "underperform", "underweight", "sell rating", "fully priced", "overvalued", "bearish", "blunt (?:signal|warning)",
    "miss(?:es|ed)?(?! out)", "below (?:analyst )?(?:consensus|estimates|expectations)", "subdued", "weak(?:er|ness)?", "disappoint\\w*", "cost squeeze", "cash burn", "going concern", "bankruptcy", "chapter 11", "default",
    "lawsuit", "class action", "securities fraud", "fraud", "sue[sd]?", "investigation", "probe[sd]?", "subpoena\\w*", "indict\\w+", "fines?", "lead plaintiff", "securities claims", "investors? with (?:substantial )?losses", "losses in excess",
    "recalls?", "recall woes", "woes", "layoffs?", "job cuts", "delay(?:s|ed)?", "slipped to", "postpon\\w+", "halts?", "suspend\\w+", "called off", "taking it so hard", "more to lose", "faces a giant", "funding risks?", "reel(?:s|ing)?", "warn(?:s|ed|ing)?", "concerns?", "fears?", "skeptical", "dilut\\w+", "short seller", "below purchase price", "\\d+% below purchase", "at a loss", "cybersecurity incident", "data breach", "hack(?:ed|s)?", "resigns?", "steps? down", "struggl\\w+", "plung\\w+ (?:sales|profit|revenue)", "dead money",
    "cut(?:s|ting)? (?:its |our |their |the )?(?:[\\w'&.-]+ ){0,2}(?:price )?target", "slash(?:es|ed)? (?:[\\w'&.-]+ ){0,3}(?:target|forecast|outlook|guidance|dividend)", "rebuke[sd]?", "should(?:n't| not) be ceo", "don't think he should", "scraps?", "abandons?", "in trouble", "worrisome", "stretched", "is gone", "why trust", "worth \\d+% less", "less than (?:what )?it paid", "paper loss", "below (?:its )?nav", "exit(?:s|ing|ed)? (?:the|its)", "get paid before you", "may not be enough", "not enough to", "worse than expected", "wider loss", "guidance cut", "profit warning", "writedown", "impairment", "going private at a discount", "reverse split", "delist\\w*", "nasdaq (?:notice|deficiency)", "offering of (?:common )?(?:stock|shares)", "prices? (?:public )?offering", "at-the-market", "clinical hold", "fails? (?:to meet|phase|trial)", "failed (?:to meet|phase|trial)", "rejects?", "complete response letter", "crl", "short report", "accounting (?:issues|irregularit\\w+)", "restat\\w+", "outage", "strike (?:begins|looms|vote)", "boycott", "antitrust (?:suit|case|probe)", "ban(?:s|ned)?", "tariff hit", "loses? (?:contract|case|appeal|patent)",
  ],
  priceUp: PRICE_UP,
  priceDown: PRICE_DOWN,
  broad: /\b(?:broad(?:er)? market|market[- ]wide|market sell-?off|sell-?off in|stocks? (?:fell|fall|slid|tumbled)|rotate\w* (?:into|out)|financial conditions|ahead of (?:the )?fed|fed (?:meeting|decision|hike)|rate hike|wall street (?:fell|slid|tumbled)|market improves|market gains|market dips?)\b/,
};

/** Coins. A stated cause of a move gives it a direction. */
export const COIN_CUES: CueTable = {
  up: [
    "on track", "smash", "ahead of schedule", "successfully", "quantum-safe security", "reach(?:es|ed) (?:third|second|new)", "recruits?", "buying streak", "buys? (?:more|another)", "is buying", "favou?rs?", "adds?", "accumulat\\w+", "holdings? (?:reach|hit|top)", "hanno raggiunto", "inflows?", "approv(?:al|ed|es)", "launch(?:es|ed)?", "adopt\\w+", "integrat\\w+", "bullish", "breakout", "upgrade (?:goes live|ships|activated)", "partnership", "milestone", "record (?:inflows|volume|activity)", "bottom(?:ed)? (?:is in|out)",
    "recovery signal", "overblown", "turns buyer", "keeps buying", "buys the .{0,20}dip", "buys? the dip", "huge opportunity", "opportunity", "get ahead of", "on board", "secures?", "activates?", "back(?:s|ed)? .{0,30}upgrades?", "builds on", "collaboration", "atteignent", "holdings (?:top|reach|hit)", "etf approv\\w+", "accumulation", "upgrade (?:passes|approved)", "near-unanimous",
  ],
  down: [
    "security warning", "urgent", "warned", "stolen", "hack(?:ed|s)?", "exploit(?:ed|s)?", "drain(?:ed|s)?", "no longer (?:comfortably )?safe", "worst-case", "way lower", "wiped out", "outflows?", "sell-?off", "liquidat\\w+", "delist\\w*", "ban(?:s|ned)?", "lawsuit", "sue[sd]?", "charges?", "fraud", "bearish", "capitulat\\w+", "dump(?:s|ed|ing)?", "depeg\\w*", "outage", "halts?", "rejects?", "denie[sd]", "could fall", "further downside", "crackdown",
    "flaw", "vulnerabilit\\w+", "move funds", "withdraw funds", "bust", "below nav", "heading for the exit", "paper loss", "out of crypto", "hacker nets", "nets \\$[\\d.]+ ?(?:m|b)\\w* from", "hits? lows", "lows not seen", "crisis of confidence", "rug ?pull", "insolven\\w+", "bankrupt\\w*", "freez(?:es|e) withdrawals", "sec (?:sues|charges)", "pain ahead", "lots of pain",
  ],
  priceUp: PRICE_UP,
  priceDown: PRICE_DOWN,
  broad: null,
  causeCounts: true,
};

/** Commodities: the lean is toward the PRICE. Less supply is positive; more supply is negative. */
export const COMMODITY_CUES: CueTable = {
  up: [
    "attack(?:s|ed)?", "(?:refinery|port|mine|miners'?|workers'?|dockworkers'?|drone|missile|air|long-range|rail) strikes?", "strikes? (?:on|at|hit|halt|shut)", "targets? .{0,40}with (?:drones?|missiles?)", "drones? (?:attack|hit|strike)s?", "caught fire", "fire (?:at|halts|shuts|forces)", "explosion", "(?<!eases |ease |eased |easing )shortages?", "drought", "dry spell", "el ni[nñ]o (?:to hit|threat|threatens)", "threat to .{0,20}(?:output|production|crop)", "lower crop estimate", "crop (?:losses|damage|failure)", "delays? .{0,30}planting", "hinders?", "work stoppage", "shutdown", "outage", "export (?:ban|curbs?|restrictions?)", "sanctions (?:on|hit|tighten)", "embargo", "quarantine", "outbreak", "swine fever", "cuts? (?:output|production)", "output cuts?", "supply (?:cut|disruption|crunch|squeeze)", "raises concern", "stockpiles? (?:fall|drop|shrink)", "frost", "flood(?:s|ing)?", "(?:port|naval|export|sea) blockade", "blockade of", "slash(?:es|ed)? (?:output|production|crop|estimate)", "reduc(?:e|es|ed) .{0,30}(?:crop|output|harvest|production)", "tight supplies", "disruptions?", "prices? (?:recover|rebound)s?", "support(?:s|ing)? (?:the )?(?:market|prices?)", "force majeure", "halts? (?:exports?|output|production|shipments?)", "crop (?:estimate|forecast) (?:cut|lowered)", "hits? .{0,20}crop", "prices? surge", "tight(?:er|ening)? supply",
  ],
  down: [
    "resumes?", "resumed", "restart(?:s|ed)?", "back at full production", "full production", "reopens?", "surplus", "glut", "oversupply", "bumper", "record (?:\\w+ )?(?:harvest|crop|output|production)", "output (?:rises|jumps|hits record)", "raises? (?:output|production)", "ceasefire", "truce", "sanctions (?:eased|lifted|relief)", "demand (?:falls|slumps|weakens|destruction)", "stockpiles? (?:rise|build|swell)", "export of surplus", "lifts? (?:export )?ban", "ample (?:supply|supplies|stocks)", "inventories (?:rise|build|swell)", "harvest (?:beats|tops)", "eases? (?:supply|shortage)", "prices? (?:ease|retreat)s?",
  ],
  priceUp: PRICE_UP,
  priceDown: PRICE_DOWN,
  broad: null,
  causeCounts: true,
};

/** US stock indexes. */
export const INDEX_CUES: CueTable = {
  up: ["resilient", "bull case", "bullish", "upgrade[sd]?", "raises? .{0,20}target", "soft landing", "rate cuts?", "dovish", "buy the dip", "strong (?:earnings|economy|jobs)", "optimism", "record high"],
  down: ["warning", "warns?", "hammer(?:s|ed)?", "fears?", "dim(?:s|med)?", "hawkish", "rate hikes?", "recession", "bubble", "bearish", "cuts? .{0,20}target", "growth scare", "crash", "correction", "rattle[sd]?", "panic", "stagflation", "fret(?:s|ting)?", "angst", "worrisome", "in trouble", "inflation (?:data|worr\\w+|fears)", "jitters", "anxiety", "rout"],
  priceUp: PRICE_UP,
  priceDown: PRICE_DOWN,
  broad: null,
  causeCounts: true,
};

/** The dollar (and, mirrored by the caller's alias list, a currency's own central bank). */
export const FX_CUES: CueTable = {
  up: ["hawkish", "raises? (?:interest )?rates", "rate hikes?", "inflation still too high", "too high", "tighten\\w*", "safe[- ]haven (?:demand|bid)", "strong (?:jobs|data|economy)", "interven\\w+ to support", "hikes?", "more hikes", "further rises", "inflation (?:is )?(?:worsening|getting worse|still too high)", "getting worse", "falling behind", "fight against inflation", "higher for longer"],
  down: ["dovish", "cuts? (?:interest )?rates", "rate cuts?", "easing", "weak (?:jobs|data|economy)", "deficit", "downgrade[sd]?", "de-dollari[sz]ation", "interven\\w+ to weaken"],
  priceUp: PRICE_UP,
  priceDown: PRICE_DOWN,
  broad: null,
  causeCounts: true,
};

export const CUES_BY_CLASS = { equity: FINANCE_CUES, crypto: COIN_CUES, commodity: COMMODITY_CUES, index: INDEX_CUES, fx: FX_CUES, rates: FX_CUES } as const;
const READERS = Object.fromEntries(Object.entries(CUES_BY_CLASS).map(([k, t]) => [k, makeStance(t)])) as Record<keyof typeof CUES_BY_CLASS, ReturnType<typeof makeStance>>;

/** The stance of a headline for an asset of this class, with the site's own cue tables. */
export function stanceOf(cls: keyof typeof CUES_BY_CLASS, title: string, snippet?: string | null): StanceRead {
  return READERS[cls](title, snippet);
}
