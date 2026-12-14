// Is this headline ABOUT this event? (betsmedia, 2026-12-08.) Pure.
//
// An event on Kalshi or Polymarket is read once into a PROFILE, from the exchange's own title and outcome names:
//   - the SUBJECT: who or what it is about (people, organisations, places, coins, works, teams), with the few
//     synonyms headlines actually use (BTC = Bitcoin, GOP = Republican, AOC = Alexandria Ocasio-Cortez);
//   - the QUESTION: which race, decision, threshold or award it asks about, as one of a fixed list of question kinds
//     (KINDS below) or, failing those, the title's own content words;
//   - lookalikes that are NOT this event (another central bank, another award, "Palo Alto Networks" for Palo Alto).
// A headline is matched in two stages: retrieval (it names a subject) then scoring, which requires BOTH the subject
// AND the question in the HEADLINE ITSELF. No article text is read and no summary is used, so what is measured in
// the labelled set (data/fixtures/betsmedia-eval.json) is exactly what runs. Below the bar a headline is not shown:
// an empty card beats a wrong article. Each match carries its reason in words.
//
// Some events are not news questions at all (how many times a word is said on a call, a tweet count, tomorrow's
// temperature bucket in a city with no storm): their profile says so and nothing is matched.
//
// Any change to the rules here is a new MATCH_VERSION; the forward test 2026-12-08-bet-media-forward names version 1.
//
// VERSION 2 (betsmedia2, 2026-12-09). Version 1 was scored on what the LIVE site showed a day after its set was frozen
// (batch H of the fixture): 181 of 297 shown pairs were relevant and good enough (0.61), against 0.9 in-sample. The
// misses were of a few kinds, and each is now a rule: one word of a generic question is not the question ("visit" for
// "how many states will Trump visit", "national" for "declare a national emergency"); "hit" is a price word only
// before a level ("hits $50k", not "hit by a data breach"); a "who will X ..." question needs one of its outcomes
// named; a relative's surname is not the person; "EPS" and "Q4" are not names; a coin's name beside another thing's
// price ("Hyperliquid TSLA perp drops") is not the coin's price. Recall additions: team nicknames and cities (a
// checked-in table per league, teams.ts), tickers and more coins, name variants. Forward marks carry the version they
// were written under; version 2's marks belong to 2026-12-09-bet-media-forward-v2.
// Version 3 (2026-12-13, betsmedia3 stage C) changes weather questions only: whole weather words, and a weather word
// in the title is not a place. Its marks belong to 2026-12-13-bet-media-forward-v3.

// Version 4 (2026-12-14, betsmedia4) adds recall where the deployed store showed whole kinds of news question reading
// nothing (research/betsmedia4-coverage.md): a game's league comes from the exchange's event id or title ("KXNFLGAME",
// "Pro Football") and its own city spelling ("Los Angeles C"), so both teams are named by nickname; and four new kinds,
// each needing a named subject AND its own question words in the headline: season outcomes (division, conference, cup
// and league winners, playoff qualifiers, stat races, drafts), conflicts between named countries (ceasefire, invasion,
// strikes), a few named topics (an AI bubble, cartel strikes), and macro data releases (CPI, jobs, diesel, home prices).
// Its marks belong to 2026-12-14-bet-media-forward-v4.

// Version 5 (2026-12-14, betsread) is written from the articles the deployed cards showed on a random 100 of the 200
// most traded open events (data/fixtures/betsread-popular-a.json: 135 of 174 relevant, 0.776). Each wrong pattern is
// a rule: a season question takes only its own competition and its own kind of story (the NBA Cup is not the NBA
// title, a relegation fight is not the title race, an award push is not a playoff spot); a club in a team competition
// is named in full, never by a last word ("Forest" in "Wake Forest", "Madrid" in "Real Madrid"); a weather word inside
// a team's name is not weather ("Miami Hurricanes"); a name followed by "-era" is
// something else ("Satoshi-era coins"); "tops" and "breaks" are price words only before a level; an amount of coins
// ("selling 3,858 BTC at ...") is not the coin's price; and a one-day price question reads only the last four days
// before its close. Marks belong to 2026-12-14-bet-media-forward-v5.
// Version 6 (2026-12-14, betsnext; betsread2 items 4-6) is written from the wrong stories version 5 still showed on the
// fresh popular set (data/fixtures/betsread-popular-b.json, now in sample) and two kinds of question that read nothing.
// The date windows of one-day and one-week price questions are NOT changed: set b's labeller called a story four days
// before a one-day question's day wrong, while the older labelled set (betsmedia-eval.json) calls the same stories on
// the same kind of question relevant; one labelling standard is owed before either rule moves. A season question drops a story
// that names another sport outright and not its own ("Kentucky volleyball ... Final Four"), an award push or a
// feud ("called out by ...") on a title question, an unnamed "Cup final" on a league title, and a school's students.
// A country's leader ("Venezuela leader end of 2026?") is a news question: the headline must name an outcome and a
// word of the leadership (power, ousted, successor, transition ...). A rate decision more than 35 days out reads a story
// that names its month, up to 60 days before. Marks belong to 2026-12-14-bet-media-forward-v6.
export const MATCH_VERSION = 6;

import { gameSides, leagueOf, sharedCity, teamAlts, teamsFor } from "./teams.ts";

export type EventIn = {
  title: string;
  /** The site's subject word for the event (bets-board.ts subjectOf): Politics, Economy, Crypto, Sports, Weather, Culture, Other. */
  subject: string;
  closesAt: string | null;
  outcomes: ReadonlyArray<{ id: string; label: string }>;
  /** The exchange's event id when known (version 4 reads a game's league from it: KXNFLGAME-..., KXNBATOTAL-...). */
  eventId?: string;
};

/** `alts`: the spellings a headline may use, lower case; `re` is built from them. */
export type Entity = { name: string; re: RegExp; alts: string[]; kind: "person" | "name" | "asset" | "party"; from: "title" | "outcome"; outcomeIds: string[] };

export type Profile = {
  kind: string;
  /** Null when the event is not a news question, with the reason in `none`. */
  none: string | null;
  entities: Entity[];
  /** Title entities that must be named: how many of them at least. */
  needTitle: number;
  /** When the title names nobody, one outcome must be named. */
  needOutcome: boolean;
  /** The question, as a test of the headline and the words used in the reason. */
  ask: RegExp | null;
  askLabel: string;
  not: RegExp | null;
  /** A headline is in the window when it is at most this many days before the close (a decision's own meeting). */
  beforeCloseDays: number | null;
  /**
   * Version 5: a question about one day or hour that closes within two days reads only headlines from the last this
   * many calendar days (UTC) before the reading: an older price move is not that day's.
   */
  recentDays?: number;
  /** Version 6: a headline naming this month may be up to `monthDays` before the close, past beforeCloseDays. */
  monthWord?: RegExp;
  monthDays?: number;
  /** Version 5: a name's last word alone must not be the end of someone else's name ("Wake Forest", "Real Madrid"). */
  lastWordsChecked?: boolean;
  /** Extra test a kind may add (both teams of a game, an award's category). */
  also?: (headline: string, hits: Entity[]) => string | null | false;
};

export type Match = { reason: string; entities: string[]; outcomeIds: string[]; specific: number };

// ------------------------------------------------------------------ text

/** Lower case, accents dropped, curly quotes straightened, dots inside initials removed ("J.D." -> "jd"). */
function normRaw(s: string): string {
  return String(s ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\b([A-Za-z])\.(?=[A-Za-z]\b)/g, "$1")
    .replace(/\b([A-Za-z]{2})\.(?=\s|$)/g, "$1")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
/** Kept: the step reads each stored headline against thousands of events, and the answer for a text never changes. */
const NORMED = new Map<string, string>();
export function norm(s: string): string {
  const key = String(s ?? "");
  const kept = NORMED.get(key);
  if (kept !== undefined) return kept;
  const out = normRaw(key);
  if (NORMED.size > 60_000) NORMED.clear();
  NORMED.set(key, out);
  return out;
}
/** The title without the exchange's trailing subtitle in brackets ("... (CHI vs MIA (Dec 13))"). */
export const bare = (title: string) => (/\)\s*$/.test(title) && title.indexOf(" (") > 0 ? title.slice(0, title.indexOf(" (")) : title).trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (alts: string[]) => new RegExp(`(?<![a-z0-9])(?:${alts.map(esc).join("|")})(?:'s|s')?(?![a-z0-9])`, "i");

// ------------------------------------------------------------------ entities

const ASSETS: Array<[RegExp, string, string[]]> = [
  [/\b(bitcoin|btc)\b/i, "Bitcoin", ["bitcoin", "btc"]],
  [/\b(ethereum|ether|eth)\b/i, "Ethereum", ["ethereum", "ether", "eth"]],
  [/\b(solana|sol)\b/i, "Solana", ["solana", "sol"]],
  [/\b(xrp|ripple)\b/i, "XRP", ["xrp"]],
  [/\b(dogecoin|doge)\b/i, "Dogecoin", ["dogecoin", "doge"]],
  [/\bzec|zcash\b/i, "Zcash", ["zcash", "zec"]],
  [/\b(bnb|binance coin)\b/i, "BNB", ["bnb", "binance coin"]],
  [/\b(cardano|ada)\b/i, "Cardano", ["cardano", "ada"]],
  [/\b(avalanche|avax)\b/i, "Avalanche", ["avalanche", "avax"]],
  [/\b(chainlink|link)\b/, "Chainlink", ["chainlink"]],
  [/\b(litecoin|ltc)\b/i, "Litecoin", ["litecoin", "ltc"]],
  [/\b(shiba inu|shib)\b/i, "Shiba Inu", ["shiba inu", "shib"]],
  [/\b(bitcoin cash|bch)\b/i, "Bitcoin Cash", ["bitcoin cash", "bch"]],
  [/\b(toncoin)\b/i, "Toncoin", ["toncoin"]],
  [/\b(polkadot)\b/i, "Polkadot", ["polkadot"]],
  [/\b(s&p 500|s&p|spx)\b/i, "the S&P 500", ["s&p 500", "s&p", "spx"]],
  [/\b(nasdaq 100|nasdaq-100|ndx)\b/i, "the Nasdaq 100", ["nasdaq 100", "nasdaq-100", "nasdaq"]],
  [/\bhype|hyperliquid\b/i, "Hyperliquid", ["hyperliquid", "hype"]],
  [/\bgold\b/i, "gold", ["gold"]],
  [/\bsilver\b/i, "silver", ["silver"]],
  [/\bcopper\b/i, "copper", ["copper"]],
  [/\b(wti|brent|crude|oil price)\b/i, "oil", ["oil", "crude", "wti", "brent"]],
  [/\bnatural gas\b/i, "natural gas", ["natural gas", "natgas"]],
];

const ALIASES: Record<string, string[]> = {
  "alexandria ocasio-cortez": ["aoc"],
  "jd vance": ["vance"],
  "robert f. kennedy jr.": ["rfk jr", "rfk"],
  nvidia: ["nvda"],
  tesla: ["tsla"],
  apple: ["aapl"],
  microsoft: ["msft"],
  amazon: ["amzn"],
  alphabet: ["google", "googl"],
  google: ["alphabet", "googl"],
  meta: ["meta platforms"],
  "donald trump": ["trump"],
  "kamala harris": ["harris"],
  "gavin newsom": ["newsom"],
  "elon musk": ["musk"],
  "jerome powell": ["powell"],
  "benjamin netanyahu": ["netanyahu", "bibi"],
  "volodymyr zelenskyy": ["zelensky", "zelenskyy", "zelenskiy"],
  "volodymyr zelensky": ["zelensky", "zelenskyy", "zelenskiy"],
  "sam bankman-fried": ["sbf", "bankman-fried"],
  "robert f. kennedy jr": ["rfk jr", "rfk"],
  "new york city": ["nyc"],
  nyc: ["new york city", "new york"],
  "washington dc": ["washington, d.c.", "washington"],
  "los angeles": ["la"],
  fed: ["federal reserve", "fomc"],
};

/** Words that open a question or frame it, never a name. */
const NOT_NAMES = new Set(
  "will who what when which where how many much the a an in on of by for to at is are be before after above below between over under than and or vs next first last best most top highest lowest high low yes no other none another tie more markets market winner winners win wins price prices total points spread goals exact score half quarter game match set sets round group week month year day today tomorrow january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec monday tuesday wednesday thursday friday saturday sunday et est edt pst utc am pm us usa united states u.s america american americans number count out up down hit hits exceed cross reach range end ends average highest: season winter spring summer fall finals final champion championship league cup open pro men women mens womens team teams eps gdp cpi pce ipo etf etfs q1 q2 q3 q4 fy ath tvl fdv yoy ceo cfo usd"
    .split(" "),
);
/** Capitalised words that are never part of a name next to them: "New York | Democratic | Senate | nominee". */
const BREAKS = new Set("democratic republican democrat democrats republicans gop senate governor mayor presidential president election primary caucus nominee nomination winner decision price secretary ceo cfo chairman chair coach".split(" "));
const ORG_TAIL = /^(networks|energy|capital|prep|foods|resorts|airlines|bank|university|holdings|group|inc|corp|partners|law|health|foundation|brands|technologies|pharma\w*|therapeutics|financial|motors|systems|labs?|hornets|dolphins|bears|counties|county|multifamily|seasons|era)$/;

/** A person's label: two to four capitalised words, at least one of them not a common word. */
const looksPerson = (s: string) => /^[\p{Lu}][\p{L}'.-]+(?: [\p{Lu}][\p{L}'.-]*){1,3}$/u.test(s.trim()) && !/\d/.test(s) && !/\b(Party|City|State|United|Club|County|Republic|Kingdom|Islands?|Bay|Rate|Points|Open|Cup|League|FC|AFC|Price|Above|Below|Over|Under|Before|After|Exactly|At|Least|Cuts?|Hike|Change|Other|None|No|Yes)\b/.test(s);

function personEntity(label: string, from: Entity["from"], ids: string[], avoid: ReadonlySet<string> = new Set()): Entity {
  const n = norm(label);
  const parts = n.split(" ");
  const last = parts[parts.length - 1] === "jr" || parts[parts.length - 1] === "jr." ? parts[parts.length - 2] : parts[parts.length - 1];
  const alts = [n, ...(ALIASES[n] ?? [])];
  // A three-part name is also written without its middle part ("Sarah Sanders" for Sarah Huckabee Sanders).
  if (parts.length === 3 && parts[2] !== "jr" && parts[2] !== "jr." && parts[1].length > 1) alts.push(`${parts[0]} ${parts[2]}`);
  // A surname alone names a person in a headline when it is long enough not to be an ordinary word.
  // ... and not a surname the title already uses for someone else ("Barron Trump" on a question about Trump).
  if (last && last.length >= 5 && !avoid.has(last) && !/^(smith|jones|brown|white|green|young|scott|moore|kelly|james|allen|king|wright|hill|adams|baker|price|woods|stone|rivers|banks|carter|cooper|miller|taylor|martin|lewis|clark|wilson|walker|johnson|williams|davis|thomas|jackson|harris|anderson)$/.test(last)) alts.push(last);
  return { name: label.trim(), re: word(alts), alts, kind: "person", from, outcomeIds: ids };
}

/** Plain words that can open a title and are not names. */
const PLAIN_FIRST = new Set("quantum weed recession pandemic measles diesel gas gasoline inflation unemployment largest major average selected another best number time total top annual global nuclear military peace ceasefire tariffs tariff crypto stablecoin stablecoins".split(" "));
const COMMON_HEADS = new Set("north south east west saint united great grand royal world national american super first white black golden federal central reserve supreme project average another selected highest lowest largest pacific atlantic general public private global digital future modern popular second third fourth champions premier college strait".split(" "));
/** A named thing: its whole name, or for a name of three words or more, at least two of its distinctive words. */
function nameEntity(label: string, from: Entity["from"], ids: string[]): Entity | null {
  const n = norm(label).replace(/^the /, "");
  if (n.length < 3 || NOT_NAMES.has(n) || /^\d/.test(n)) return null;
  const alts = [n, ...(ALIASES[n] ?? [])];
  // A long name in a TITLE is also named by its first word when that word is distinctive ("Epstein" for the Epstein
  // Files Transparency Act, "NVIDIA" for NVIDIA Blackwell). Outcome names must be named in full.
  const head = n.split(" ")[0];
  if (from === "title" && n.includes(" ") && head.length >= 6 && !COMMON_HEADS.has(head)) alts.push(head);
  return { name: label.trim(), re: word(alts), alts, kind: "name", from, outcomeIds: ids };
}

/** The proper names in a title: runs of capitalised words (and all-capital tickers), less the question's scaffolding. */
export function namesIn(title: string): string[] {
  // A role in the title ("Press Secretary", "Head Coach") is the question, not a name.
  const clean = bare(title).replace(new RegExp(ROLE.source, "gi"), " . ").replace(/[?!:·|]/g, " . ");
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    while (run.length && NOT_NAMES.has(norm(run[0]).replace(/'s$/, ""))) run.shift();
    while (run.length && NOT_NAMES.has(norm(run[run.length - 1]).replace(/'s$/, ""))) run.pop();
    if (run.length) out.push(run.join(" ").replace(/['’]s$/, ""));
    run = [];
  };
  for (const raw of clean.split(/\s+/)) {
    const w = raw.replace(/^["'“”‘’(]+|["'“”‘’),;]+$/g, "");
    if (!w || w === ".") {
      flush();
      continue;
    }
    if (BREAKS.has(norm(w).replace(/'s$/, ""))) {
      flush();
      continue;
    }
    const cap = /^\p{Lu}/u.test(w) || /^\d+[A-Za-z]/.test(w);
    const joiner = run.length > 0 && /^(of|the|de|da|del|van|von)$/.test(w);
    if (cap || joiner) run.push(w);
    else flush();
    if (/[,;]$/.test(raw)) flush();
  }
  flush();
  return [...new Set(out.map((s) => s.replace(/ (of|the|and|&)$/i, "")).filter((s) => s.length >= 3 && !/^\d+$/.test(s)))];
}

function entitiesOf(e: EventIn): Entity[] {
  const out: Entity[] = [];
  const seen = new Set<string>();
  const add = (x: Entity | null) => {
    if (!x) return;
    const k = norm(x.name);
    const old = out.find((o) => norm(o.name) === k);
    if (old) {
      old.outcomeIds.push(...x.outcomeIds.filter((i) => !old.outcomeIds.includes(i)));
      return;
    }
    if (seen.has(k)) return;
    seen.add(k);
    out.push(x);
  };
  const title = bare(e.title);
  for (const [re, name, alts] of ASSETS) if (re.test(title)) add({ name, re: word(alts), alts, kind: "asset", from: "title", outcomeIds: [] });
  const first = norm(title.trim().split(/\s+/)[0] ?? "").replace(/'s$/, "");
  for (const n of namesIn(e.title)) {
    if (ASSETS.some(([re]) => re.test(n))) continue;
    const x = looksPerson(n) ? personEntity(n, "title", []) : nameEntity(n, "title", []);
    // The title's first word is capitalised whatever it is: a plain word there ("Quantum breaks Bitcoin") is not a name.
    if (!/\s/.test(n) && norm(n) === first && (PLAIN_FIRST.has(first) || first in SYN)) continue;
    add(x);
  }
  const titleWords = new Set(norm(title).split(/[^a-z0-9]+/).filter(Boolean));
  for (const o of e.outcomes) {
    const label = String(o.label ?? "").replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (!label || label === e.title || /^(yes|no|other|none|tie|draw|over|under|up|down|field|someone else|another .*)$/i.test(label) || /[\d$%°↑↓<>]/.test(label)) continue;
    if (/^(before|after|by|above|below|at least|exactly|between|in|on) /i.test(label)) continue;
    // "Buffalo Bills" is a team, not a person called Bills: its nickname stands for it, its surname does not.
    const team = teamsFor(label);
    if (team.length === 1) {
      const n = norm(label);
      const alts = [...new Set([n, norm(team[0].nick)])];
      add({ name: label.trim(), re: word(alts), alts, kind: "name", from: "outcome", outcomeIds: [o.id] });
      continue;
    }
    add(looksPerson(label) ? personEntity(label, "outcome", [o.id], titleWords) : nameEntity(label, "outcome", [o.id]));
  }
  return out;
}

// ------------------------------------------------------------------ question kinds

const RACE = "race|bid|run|runs|running|campaign|primary|election|nominee|nomination|seat|field|candidate|candidacy|challenge|challenger|poll|polls|endorse\\w*";
const DEPART_STRONG = /\b(resign\w*|step(s|ping|ped)? down|fired|fires|firing|oust\w*|depart\w*|quit\w*|removed?|removal|leav(e|es|ing) (the|his|her|their)|to leave|sack\w*|dismiss\w*)\b/i;
const DEPART_WEAK = /\b(replac\w*|successor|reinstat\w*|reclaim\w*|exit\w*|out as|future|under pressure|calls? (for|on) .* to (resign|go))\b/i;
const ROLE = /\b(ceo|chief executive|board|press secretary|communications director|secretary of (?:state|defense|war|treasury|commerce|labor)|attorney general|chair(?:man|woman)?|speaker|prime minister|president|head coach|coach|director|governor|leader|manager|pope)\b/i;
const APPOINT = /\b(names?|named|appoint\w*|picks?|picked|taps?|tapped|hires?|hired|hiring|nominat\w*|choos\w*|chose|chosen|select\w*|successor|replace\w*|search|candidates?|interview\w*|conversation|rumou?rs?|shoots? down|front-?runner|finalists?|to succeed)\b/i;
const PRICE_MOVE = "price|prices|falls?|fell|drops?|dropped|slides?|slid|sinks?|sank|plunges?|plunged|tumbles?|tumbled|crash\\w*|surges?|surged|soars?|soared|rall(?:y|ies|ied)|jumps?|jumped|climbs?|climbed|rebounds?|rises?|rose|gains?|hits? (?=[$€£]|\\d|record|new|all[- ]time|a (?:new|record|fresh)|its|lows?|highs?|multi)|lows?|highs?|below|above|near|holding|holds|trades?|trading|tops?|breaks?|reclaims?";
/** Version 5: "tops" and "breaks" are price words only before a level ("tops $50,000"), not in "top priority" or "breaks silence". */
const PRICE_MOVE_V5 = PRICE_MOVE.replace("|tops?|breaks?|", "|tops? (?=[$€£]|\\d)|breaks? (?=[$€£]|\\d|above|below|through|out|down|records?)|");
/** A word between a coin's name and a price word that makes the price someone else's ("Hyperliquid TSLA perp drops", "Bitcoin miners fall"). */
const NOT_ITS_PRICE = "perps?|etfs?|miners?|mining|wallets?|treasur\\w+|developers?|devs|holders?|futures|options|whales?|firms?|stocks?|shares|tsla|nvda|proxy|proxies|fund|funds|bank|banks|exchange|exchanges|network|backed";
const CENTRAL_BANKS: Array<[RegExp, string, string[]]> = [
  [/\b(fed|fomc|federal reserve)\b/i, "the Fed", ["fed", "fomc", "federal reserve", "powell", "warsh"]],
  [/\b(ecb|european central bank)\b/i, "the ECB", ["ecb", "european central bank", "lagarde"]],
  [/\bbank of japan\b/i, "the Bank of Japan", ["bank of japan", "boj"]],
  [/\bbank of canada\b/i, "the Bank of Canada", ["bank of canada", "boc"]],
  [/\bbank of england\b/i, "the Bank of England", ["bank of england", "boe"]],
  [/\bbank of korea\b/i, "the Bank of Korea", ["bank of korea", "bok"]],
  [/\bswiss national bank\b/i, "the Swiss National Bank", ["swiss national bank", "snb"]],
  [/\breserve bank of new zealand\b/i, "the Reserve Bank of New Zealand", ["reserve bank of new zealand", "rbnz"]],
  [/\breserve bank of australia\b/i, "the Reserve Bank of Australia", ["reserve bank of australia", "rba"]],
  [/\bcentral bank of (\w+)\b/i, "that central bank", []],
];
const RATE_ASK = /\b(rate (?:hike|cut|decision|increase|rise|move)s?|interest rates?|hikes?|hiked|cuts?|raises?|raised|lowers?|lowered|holds?|pauses?|paused|basis points?|bps|decision|verdict|meeting)\b/i;
/** A market wrap that only mentions the event in passing ("Stocks rise ahead of Fed decision") is not about the event. */
const WRAP = /^(?:us |u\.s\. )?(stock market|stocks?|stock futures|sensex|nifty|wall street|dow|futures|markets?)\b|stock market (today|news|live)|\b(stocks?|shares|futures|sensex|nifty|dow|nasdaq|s&p|market)\b[^.]{0,60}\bahead of\b/i;
const AWARDS: Array<[RegExp, string, RegExp]> = [
  [/\b(oscars?|academy awards?)\b/i, "the Oscars", /\b(oscars?|academy awards?)\b/i],
  [/\bgolden globes?\b/i, "the Golden Globes", /\bgolden globes?\b/i],
  [/\bgrammys?\b/i, "the Grammys", /\bgrammys?\b/i],
  [/\bemmys?\b/i, "the Emmys", /\bemmys?\b/i],
  [/\bgame awards?\b/i, "The Game Awards", /\bgame awards\b/i],
  [/\bheisman\b/i, "the Heisman", /\bheisman\b/i],
  [/\bcritics choice\b/i, "the Critics Choice Awards", /\bcritics'? choice\b/i],
  [/\bperson of the year\b/i, "Person of the Year", /\bperson of the year\b/i],
  [/\bceo of the year\b/i, "CEO of the Year", /\bceo of the year\b/i],
  [/\bballon d'?or\b/i, "the Ballon d'Or", /\bballon d'?or\b/i],
  [/\bnobel\b/i, "the Nobel", /\bnobel\b/i],
  [/\bmvp\b/i, "MVP", /\bmvp\b/i],
];
/** Teams named for weather (version 5): their names are not weather. */
const WEATHER_TEAMS = /\b(?:(?:miami|carolina|canes) hurricanes|miami heat|(?:oklahoma city|okc) thunder|(?:tampa bay|tb) lightning|seattle storm|colorado avalanche|iowa state cyclones|hurricanes(?= (?:get|beat|lose|land|win|fall|top|edge|face|host|visit|coach|qb|quarterback|star|cfp|football|basketball|hockey|vs|at|and)\b))\b/gi;
const STATES = "alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia";
// Version 3 (2026-12-13): whole weather words only. Version 2 took "heat\w*", "snow\w*" and "rain\w*", so "Miami Heat"
// and Austin Reaves' "Snowtime" sweater were read as Miami's and Austin's weather (betsmedia3-relevance-live.json: every
// one of the 13 weather pairs the live cards showed on 2026-12-12 was about something else). "Heat" alone is a team.
const WEATHER_ASK = /\b(weather|temperatures?|heat ?waves?|heat index|heat advisory|extreme heat|record heat|cold|freeze|freezing|frost|snow|snowfall|snowstorms?|snowy|snowing|rain|rains|rainfall|rainy|raining|rainstorms?|storms?|stormy|forecasts?|record (?:high|low)s?|degrees|winds?|gusts?|blizzards?|floods?|flooding|flooded|hurricanes?|tornado(?:es|s)?)\b/i;
const STOP = new Set(
  "will who what when which where how many much the a an in on of by for to at is are be been was were before after above below between over under than and or vs with from into their his her its this that these those any all some each next first last new get gets have has had do does did not than then there here end ends ending during say says said hit hits reach reaches least most more less another again officially official announced"
    .split(" "),
);
/** The few synonyms a headline uses for a title's question word. */
const SYN: Record<string, string[]> = {
  pardon: ["pardon", "pardons", "pardoned", "clemency", "commut"],
  arrested: ["arrest", "custody", "detained"],
  charged: ["charged", "indict", "charges"],
  veto: ["veto"],
  release: ["release", "releases", "released", "launch", "launches", "launched", "unveil", "debut", "ships", "rolls out"],
  launch: ["launch", "launches", "launched", "release", "unveil", "debut"],
  merge: ["merge", "merger", "merging", "tie-up", "combination", "talks", "takeover"],
  merger: ["merge", "merger", "merging", "tie-up", "combination", "talks", "takeover"],
  deal: ["deal", "agreement", "accord", "pact", "treaty"],
  recession: ["recession", "downturn", "contraction"],
  ceasefire: ["ceasefire", "cease-fire", "truce"],
  quantum: ["quantum"],
  airdrop: ["airdrop"],
  token: ["token"],
  shutdown: ["shutdown", "shut down"],
  tariff: ["tariff", "tariffs"],
  tariffs: ["tariff", "tariffs"],
  strike: ["strike", "strikes", "struck", "attack"],
  invade: ["invade", "invades", "invasion", "invaded"],
  rescheduled: ["reschedul", "schedule iii", "reclassif"],
  approves: ["approve", "approves", "approved", "approval", "clears", "green light", "greenlight", "licence", "license"],
  sales: ["sales", "sale", "sell", "exports", "export", "shipments"],
  shipments: ["shipments", "ship", "exports", "export", "sales"],
  resumes: ["resume", "resumes", "resumed", "restart"],
  image: ["image", "images"],
  bonus: ["bonus", "bonuses"],
  subpoena: ["subpoena"],
  impeach: ["impeach"],
  speak: ["call", "calls", "phone", "spoke", "speaks", "talks", "meeting", "meets", "met", "summit"],
  talk: ["call", "calls", "phone", "spoke", "speaks", "talks", "meeting", "meets", "met", "summit"],
  fall: ["fall", "falls", "collapse", "topple", "overthrow"],
  eruption: ["erupt", "eruption", "volcano"],
  earthquake: ["earthquake", "quake", "magnitude"],
};

/** Question words that are a question by themselves: naming the subject and one of these is about the event. */
const STRONG_ASK = new Set("pardon arrested charged veto merge merger recession ceasefire quantum airdrop shutdown tariff tariffs invade rescheduled subpoena impeach eruption earthquake cryptography bankruptcy extradited indicted convicted resign nominated acquitted deported".split(" "));

function questionWords(title: string, entities: Entity[]): string[] {
  const t = norm(bare(title));
  const out: string[] = [];
  for (const w of t.split(/[^a-z0-9'-]+/)) {
    const k = w.replace(/'s$/, "");
    if (k.length < 4 || STOP.has(k) || NOT_NAMES.has(k) || /^\d/.test(k)) continue;
    if (entities.some((e) => e.re.test(k) || norm(e.name).split(/[^a-z0-9]+/).includes(k))) continue;
    if (!out.includes(k)) out.push(k);
  }
  return out;
}
/** A question word as headlines write it: its synonyms, or the word with its plural or tense ending optional. */
const stemAlts = (w: string) => SYN[w] ?? [w.length > 5 ? w.replace(/(?:es|ed|s)$/, "") : w];
const ROLE_WORDS = new Set("press secretary communications director chief executive attorney general chair chairman speaker prime minister head coach leader manager governor mayor senator".split(" "));
/** Words too common to show that a headline is about the question ("house", "company", "rate"). */
const COMMON_ASK = new Set("house senate congress president presidential election elections company companies firm rate rates price prices model models best largest biggest meeting week month take takes send sends make makes number votes vote party government state states city country world people person home homes value values exact outcome combo actions action nominations role roles administration board record list round talks daily search stock stocks shares business production average level levels point points growth change".split(" "));

const NONE: Array<[RegExp, string]> = [
  [/\b(say|says|said|mention\w*) (during|in|at)\b|what will .* say\b/i, "a count of words said, not a news question"],
  [/#\s*(of\s+)?(tweets|posts)|\b(tweets|truth social posts)\b/i, "a count of posts, not a news question"],
  [/\b(daily view count|most searched|searched (person|people|movie)|view count)\b/i, "a count from a search or video chart"],
  [/odds (hit|leader|runner-up)|nomination odds/i, "a question about market odds themselves"],
];

/** True for a word that is an ordinary word, not a name a topic could hang on ("government", "revenue", "president"). */
export const plainWord = (w: string) => w.length < 5 || NOT_NAMES.has(w) || BREAKS.has(w) || STOP.has(w) || COMMON_ASK.has(w) || ROLE_WORDS.has(w) || PLAIN_FIRST.has(w) || COMMON_HEADS.has(w) || w in SYN;

/**
 * The event's profile. `legacy` gives version 3's profile: the headline-stance rules (stance.ts) were measured on it
 * and keep it until they are re-measured, so version 4's recall changes which stories a card lists, not how a listed
 * story's stance is read.
 */
export function profileOf(e: EventIn, opts: { legacy?: boolean } = {}): Profile {
  const legacy = opts.legacy === true;
  const title = e.title;
  const t = norm(title);
  const entities = entitiesOf(e);
  const titleEnts = entities.filter((x) => x.from === "title");
  const base: Profile = { kind: "generic", none: null, entities, needTitle: Math.min(2, titleEnts.length), needOutcome: titleEnts.length === 0, ask: null, askLabel: "", not: null, beforeCloseDays: null };
  const none = (why: string): Profile => ({ ...base, kind: "none", none: why });
  for (const [re, why] of NONE) if (re.test(title)) return none(why);

  // --- central bank decisions
  if (/\b(decisions?|rate (hike|cut|decision)|rate cuts?|rate hikes?|funds rate|fed rate|rates? (after|in|be))\b/i.test(title)) {
    const bank = CENTRAL_BANKS.find(([re]) => re.test(title));
    if (bank) {
      const m = /\bcentral bank of (\w+)\b/i.exec(title);
      const alts = bank[2].length ? bank[2] : m ? [`central bank of ${m[1].toLowerCase()}`, `${m[1].toLowerCase()}'s central bank`] : [];
      const others = CENTRAL_BANKS.filter((b) => b !== bank && b[2].length).flatMap((b) => b[2].filter((a) => a.length > 3));
      const ent: Entity = { name: bank[1], re: word(alts), alts, kind: "name", from: "title", outcomeIds: [] };
      const month = legacy ? null : MONTH_NAMES.find((m) => new RegExp(`\\b${m}\\b`, "i").test(title));
      return { ...base, kind: "rate-decision", ...(month ? { monthWord: new RegExp(`\\b${month}\\b`, "i"), monthDays: 60 } : {}), entities: [ent], needTitle: 1, needOutcome: false, ask: RATE_ASK, askLabel: "its rate decision", not: new RegExp(`${word([...others, "india", "rbi"]).source}|payment services|fednow|enforcement action|college fed|\\bapplication by\\b|in addition to decisions setting`, "i"), beforeCloseDays: 35, also: (h) => (WRAP.test(h) || new RegExp(`\\b(ahead of|before|awaits?|awaiting)\\b[^.]*${ent.re.source}`, "i").test(h) && !new RegExp(`${ent.re.source}[^.]*\\b(ahead of|before|awaits?|awaiting)\\b`, "i").test(h) ? false : null) };
    }
  }
  // --- asset prices (coins and commodities)
  const asset = entities.find((x) => x.kind === "asset");
  if (asset && /\b(price|above|below|hit|high|low|up or down|exceed|cross|range|get|end of)\b|\bat \d|\$\d/i.test(title) && !/\b(quantum|cryptograph|launch|token by|airdrop|fdv|signed into law|etf|broken|difficulty|hash ?rate|dominance|upgrade|supply|treasury company|reserve)\b/i.test(title)) {
    const a = asset.re.source;
    // The price word must sit beside the asset ("Bitcoin slides", "gold prices", "Bitcoin holding near $47,000"): a
    // headline that names the coin and, elsewhere, a sum of money is about something else.
    const near = new RegExp(`${a}\\W+(?:(?!(?:${NOT_ITS_PRICE})\\b)[\\w$%.,'-]+\\W+){0,2}?(?:${PRICE_MOVE_V5})(?![a-z])|\\b(?:price|prices) (?:of|for) ${a}|${a}\\W+(?:[\\w%.,'-]+\\W+){0,3}?\\$\\d[\\d,.]*k?(?![\\d,.])(?!\\s*(?:million|billion|trillion|m\\b|b\\b|bn))`, "i");
    // Version 5: a number just before the coin is an amount of it ("selling 3,858 BTC at $85,200"), not its price; and a
    // question about one day or hour reads only the four days before its close (a week-old move is not that day's).
    const amount = new RegExp(`(?<![$€£\\d.,])(?!(?:19|20)\\d\\d\\b)\\d[\\d,.]*\\s*(?:${a})`, "i");
    const moves = new RegExp(`${a}\\W+(?:${PRICE_MOVE_V5})(?![a-z])`, "i");
    const oneDay = /\b(?:on|at) (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}\b|\bat \d{1,2}\s?(?:am|pm)\b|\bup or down\b|\btoday\b|\btomorrow\b|\b\d{1,2}\s?(?:am|pm)\b/i.test(title);
    return { ...base, kind: "asset-price", entities: [asset], needTitle: 1, needOutcome: false, ask: near, askLabel: "its price", not: /\b(tokeniz\w*|stablecoins?|medal|olympic|awards?)\b/i, beforeCloseDays: null, recentDays: oneDay ? 4 : undefined, also: (h) => (WRAP.test(h) || (amount.test(h) && !moves.test(h)) ? false : null) };
  }
  // --- awards
  const award = AWARDS.find(([re]) => re.test(title));
  if (award) {
    const cat = /\bbest ([a-z][a-z /&()-]+?)(?:\s*[|(:]|\s+winner|\s+nomin|\s*$|\s+-)/i.exec(bare(title))?.[1]?.trim().toLowerCase() ?? null;
    const multi = cat && cat.split(/\s+/).length >= 2 ? new RegExp(`\\b${esc(cat.replace(/[()]/g, "")).replace(/\\ /g, "\\W+")}\\b`, "i") : null;
    const single = cat ? new RegExp(`\\bbest ${esc(cat)}\\b`, "i") : null;
    const awardAlts = award[2].source.replace(/\\b|[()?]|'/g, "").split("|").flatMap((a) => (a.endsWith("s") ? [a, a.slice(0, -1)] : [a, `${a}s`]));
    const nominees = entities.filter((x) => x.from === "outcome");
    return {
      ...base,
      kind: "award",
      entities: [{ name: award[1], re: award[2], alts: awardAlts, kind: "name", from: "title", outcomeIds: [] }, ...nominees],
      needTitle: 1,
      needOutcome: false,
      ask: award[2],
      askLabel: award[1],
      beforeCloseDays: null,
      also: (h, hits) => {
        if (hits.some((x) => x.from === "outcome")) return null;
        if (multi?.test(h)) return `the ${cat} category`;
        if (single?.test(h)) return `the ${cat} category`;
        return false;
      },
    };
  }
  // --- presidential nomination and election
  if (/\b(vp|vice[- ]president\w*|running mate)\b/i.test(title) && /\b(nominee|nomination|pick|running mate)\b/i.test(title)) {
    const people = entities.filter((x) => x.kind === "person");
    return { ...base, kind: "running-mate", entities: people, needTitle: 0, needOutcome: false, ask: /\b(running mate|vice[- ]president\w*|vp|veep)\b/i, askLabel: "the vice-presidential pick", also: (_h, hits) => (hits.length ? null : false) };
  }
  if (/\bpresiden/i.test(title) || /\bnominee 20\d\d\b/i.test(title)) {
    const party = /\bdemocrat/i.test(title) ? ["democrat", "democrats", "democratic", "dem", "dems"] : /\b(republican|gop)\b/i.test(title) ? ["republican", "republicans", "gop"] : null;
    const state = new RegExp(`\\b(${STATES})\\b`, "i").exec(title)?.[1] ?? /\(([A-Z]{2})\)\s*$/.exec(title)?.[1] ?? null;
    const partyEnt: Entity[] = party ? [{ name: party[party.length - 1] === "gop" ? "Republicans" : "Democrats", re: word(party), alts: party, kind: "party", from: "title", outcomeIds: [] }] : [];
    // The candidates among the outcomes, and a person the title itself names ("Will Jon Ossoff announce a presidential run?").
    const people = entities.filter((x) => x.kind === "person");
    if (/\b(primary|caucus)\b/i.test(title) && state) {
      const st = word([state.toLowerCase()]);
      return { ...base, kind: "state-primary", entities: [...people, ...partyEnt], needTitle: 0, needOutcome: false, ask: /\b(primary|caucus)\b/i, askLabel: `the ${state} primary`, also: (h) => (st.test(h) ? null : false) };
    }
    if (/\b(election winner|which party wins|presidential election)\b/i.test(title) && !/\bnomin/i.test(title)) {
      const st = state ? word([state.toLowerCase()]) : null;
      const bothAlts = ["democrat", "democrats", "democratic", "republican", "republicans", "gop"];
      const both: Entity[] = [{ name: "the parties", re: word(bothAlts), alts: bothAlts, kind: "party", from: "title", outcomeIds: [] }];
      return { ...base, kind: "presidential-election", entities: [...people, ...both], needTitle: 0, needOutcome: false, ask: /\b(general election|presidential (election|race)|electoral college|win the white house|2028 (election|race))\b/i, askLabel: "the presidential election", not: /\b(2024|2020)\b/, also: (h, hits) => (st && !st.test(h) ? false : hits.length ? null : false) };
    }
    if (/\b(nominee|nomination|presidential run|run for (the )?(democratic|republican)?\s*presiden|announce (a )?presidential)\b/i.test(title)) {
      const year = /\b(20\d\d)\b/.exec(title)?.[1] ?? "2028";
      return {
        ...base,
        kind: "presidential-nomination",
        entities: [...people, ...partyEnt],
        needTitle: 0,
        needOutcome: false,
        ask: /\b(20\d\d (bid|run|race|campaign|field|primary|hopefuls?|chatter|contenders?)|presidential (run|bid|campaign|race|field|primary|nomination|nominee|hopeful|contender|ambition)s?|run(s|ning)? for president|for president|white house (bid|run|chatter|hopeful|ambition)s?|20\d\d white house)\b/i,
        askLabel: `the ${year} presidential nomination`,
        not: /\b(2024|2020|governor|gubernatorial|mayor)\b/i,
        also: (h, hits) => {
          if (hits.some((x) => x.kind === "person")) return null;
          // With no candidate named, the party and its field must be.
          return hits.some((x) => x.kind === "party") && /\bpresidential (field|primary|nomination|nominee|hopefuls?|contenders?)\b|\b20\d\d (field|primary|hopefuls?|contenders?)\b/i.test(h) ? "the party's field" : false;
        },
      };
    }
  }
  // --- other offices: Senate, House, governor, mayor
  const office = /\b(senate|house|governor|gubernatorial|mayor(?:al)?|congress\w*|district)\b/i.exec(title)?.[1]?.toLowerCase();
  if (office && /\b(nominee|winner|election|race|primary|margin|vote|endorse|run)\b/i.test(title) && !/\bpresiden/i.test(title)) {
    const o = office.startsWith("mayor") ? "mayor\\w*" : office.startsWith("gov") || office === "gubernatorial" ? "governor\\w*|gubernatorial" : office.startsWith("congress") || office === "district" || office === "house" ? "house|congress\\w*|district" : "senate|senator";
    return { ...base, kind: "office-race", needTitle: 0, needOutcome: false, ask: new RegExp(`\\b(${o})\\b(?:\\W+[\\w'$%-]+){0,9}?\\W+(${RACE})\\b|\\b(${RACE})\\b(?:\\W+[\\w'$%-]+){0,9}?\\W+(${o})\\b`, "i"), askLabel: `the ${office} race`, also: (_h, hits) => (hits.length ? null : false) };
  }
  // --- departures
  if (/\b(out as|out by|out before|leave|leaves|depart|departure|resign\w*|removed|removal|fired|step down|coaches out)\b|\bout\b.*\?$/i.test(title)) {
    const role = ROLE.exec(title)?.[1]?.toLowerCase() ?? null;
    const roleRe = role ? new RegExp(`\\b${esc(role).replace(/coach/, "coach\\w*")}\\b`, "i") : null;
    const who = entities.filter((x) => x.kind === "person");
    return {
      ...base,
      kind: "departure",
      entities: who.length ? who : entities,
      needTitle: (who.length ? who : entities).some((x) => x.from === "title") ? 1 : 0,
      needOutcome: !(who.length ? who : entities).some((x) => x.from === "title"),
      ask: new RegExp(`${DEPART_STRONG.source}|${DEPART_WEAK.source}`, "i"),
      askLabel: role ? `leaving as ${role}` : "a departure",
      also: (h) => (DEPART_STRONG.test(h) || (roleRe ? roleRe.test(h) : false) ? null : false),
    };
  }
  // --- appointments
  if (new RegExp(`\\bnext (?:[\\w'-]+ ){0,2}?${ROLE.source.slice(2)}|\\b(?:who will be|who will replace|who will succeed)\\b[^?]*${ROLE.source.slice(2)}`, "i").test(title)) {
    const role = ROLE.exec(title)![1].toLowerCase();
    const roleRe = new RegExp(`\\b${esc(role).replace(/coach/, "coach\\w*").replace(/^head /, "(?:head )?")}\\b`, "i");
    return { ...base, kind: "appointment", needTitle: 0, needOutcome: false, ask: APPOINT, askLabel: `the next ${role}`, also: (h, hits) => (roleRe.test(h) && hits.length ? null : false) };
  }
  // --- games
  const vs = /^(.+?)\s+(?:vs\.?|@)\s+(.+?)(?:\s*[:(-].*)?$/i.exec(bare(title).replace(/^[^:]{0,30}:\s+(?=.*\bvs)/i, ""));
  if (vs && (e.subject === "Sports" || /\bvs\.?\b/i.test(title))) {
    const side = (s: string) => {
      const n = norm(s).replace(/\s+[a-z]$/, "").replace(/\b(fc|afc|cf|sc|as|fk|ac)\b/g, " ").replace(/\s+/g, " ").trim();
      return n.length >= 3 ? ({ name: s.trim(), re: word([n]), alts: [n], kind: "name", from: "title", outcomeIds: [] } as Entity) : null;
    };
    const a = side(vs[1]);
    const b = side(vs[2]);
    if (!a || !b) return none("the two sides could not be read");
    // Teams of one league are also named by nickname and city (teams.ts): "Houston vs Memphis" is "Rockets" and "Grizzlies".
    // The exchange's own spelling ("Los Angeles C", "New York G") picks the team; the league comes from the event id or
    // the title when the pair fits two leagues (Houston vs Chicago) (version 4).
    const known = legacy ? gameSides(a.alts[0], b.alts[0]) : (gameSides(vs[1], vs[2], leagueOf(e.eventId, title)) ?? gameSides(a.alts[0], b.alts[0], leagueOf(e.eventId, title)));
    if (known) {
      for (const [x, k] of [[a, known.a], [b, known.b]] as const) {
        // A city several teams share ("houston", "los angeles") names none of them in a headline (version 4).
        x.alts = [...new Set([...x.alts, ...k.alts])].filter((w) => legacy || !sharedCity(w));
        x.re = word(x.alts);
        x.name = `${k.team.nick}`;
      }
    }
    return { ...base, kind: "game", entities: [a, b], needTitle: 2, needOutcome: false, ask: /\b(vs\.?|game|match|beats?|defeats?|wins?|won|loss|loses|lost|scores?|preview|injur\w*|lineup|starting|out for|questionable|playoffs?|week \d+|quarterback|goals?|points|recap|highlights|at)\b/i, askLabel: "the game", beforeCloseDays: 8 };
  }
  // --- weather
  if (e.subject === "Weather" && /\b(temperature|rain|snow|wind|hurricane|storm)\b/i.test(title)) {
    // A weather word taken from the title ("Rain in Dallas") is not a place: the headline must name the place (version 3).
    const places = entities.filter((x) => !(x.from === "title" && WEATHER_ASK.test(x.name)));
    const placeTitle = places.filter((x) => x.from === "title");
    // Version 5: a weather word inside a team's name is the team ("Miami Hurricanes Get Telling $20 Million CFP News").
    return { ...base, entities: places, kind: "weather", needTitle: Math.min(1, placeTitle.length), needOutcome: placeTitle.length === 0, ask: WEATHER_ASK, askLabel: "the weather there", beforeCloseDays: 7, also: (h) => (WEATHER_ASK.test(h.replace(WEATHER_TEAMS, " ")) ? null : false) };
  }
  // --- box office
  if (/\b(box office|opening weekend|domestic gross|weekend gross)\b/i.test(title)) {
    return { ...base, kind: "box-office", needTitle: Math.min(1, titleEnts.length), ask: /\b(box office|opening|gross\w*|weekend|debut\w*|ticket sales|previews?)\b/i, askLabel: "its box office" };
  }
  // --- company figures
  if (/\b(earnings|revenue|quarterly|deliveries|eps)\b/i.test(title) && titleEnts.length) {
    return { ...base, kind: "company-results", needTitle: 1, needOutcome: false, ask: /\b(earnings|results|revenue|sales|profit|guidance|outlook|forecast|beats?|miss\w*|quarter\w*|deliveries|eps)\b/i, askLabel: "its results" };
  }
  if (/\(([A-Z]{1,5})\)/.test(title) && /\b(hit|close|above|below|finish)\b/i.test(title) && titleEnts.length) {
    return { ...base, kind: "stock-price", needTitle: 1, needOutcome: false, ask: /\b(stock|shares|share price)\b/i, askLabel: "its share price", also: (h) => (WRAP.test(h) ? false : null) };
  }
  // --- version 4: season outcomes, conflicts, named topics, macro data (betsmedia4)
  const v4 = legacy ? null : newKinds(e, title, entities, base);
  if (v4) return v4;
  // --- version 6: a country's leader ("Venezuela leader end of 2026?", "Next General Secretary of ..."): an outcome named
  // and a word of the leadership in the headline.
  const people = entities.filter((x) => x.from === "outcome" && x.kind === "person");
  if (!legacy && LEADER_TITLE.test(title) && people.length) {
    return { ...base, kind: "leader", entities: people, needTitle: 0, needOutcome: true, ask: LEADER_ASK, askLabel: "the leadership", beforeCloseDays: null, also: (h) => (WRAP.test(h) ? false : null) };
  }
  // --- everything else: the title's names and its own question words
  const words = questionWords(title, entities);
  if (!words.length || (!titleEnts.length && !entities.length)) return none("the title names no subject and question a headline could be checked against");
  const telling = words.filter((w) => !COMMON_ASK.has(w) && !ROLE_WORDS.has(w));
  if (!telling.length) return none("the title's question is in words too common to check a headline against");
  const alts = [...new Set(telling.flatMap(stemAlts))];
  void t;
  // One word of a question is not the question. A headline must carry TWO signs of it beyond the first subject named:
  // two of the question's own words, or one of them and a second subject, or one word that is itself a question
  // (STRONG_ASK: "pardon", "veto", "ceasefire"). And a "who / which / what will ..." question over named outcomes
  // needs one of those outcomes named: "Trump" and "call" is not who he will call.
  const wordRes = telling.map((w) => ({ w, re: new RegExp(`(?<![a-z0-9])(?:${stemAlts(w).map(esc).join("|")})(?:s|es|ed|d|ing)?(?![a-z0-9])`, "i") }));
  const outcomeNames = entities.filter((x) => x.from === "outcome");
  const asksWhich = /^(?:who|which|what|where)\b/i.test(bare(title).trim()) && outcomeNames.length > 0;
  return {
    ...base,
    kind: "generic",
    ask: new RegExp(`(?<![a-z0-9])(?:${alts.map(esc).join("|")})(?:s|es|ed|d|ing)?(?![a-z0-9])`, "i"),
    askLabel: telling.slice(0, 3).join(", "),
    also: (h, hits) => {
      if (asksWhich && !hits.some((x) => x.from === "outcome")) return false;
      const said = wordRes.filter((x) => x.re.test(h));
      const signs = said.length + (said.some((x) => STRONG_ASK.has(x.w)) ? 1 : 0) + Math.max(0, hits.length - 1);
      return signs >= 2 ? null : false;
    },
  };
}

// ------------------------------------------------------------------ version 4 kinds (betsmedia4, 2026-12-14)

const SEASON_TITLE = /\b(division|conference|league|cup|tournament|playoffs?|postseason|champion\w*|qualif\w*|top \d+ finish\w*|finishers|regular season record|best record|worst record|last place|#1 seed|seeds?|mvp|rookie of the (?:year|month)|player of the year|coach of the year|defensive player|drafted|draft|1st overall pick|first overall pick|relegat\w*|exact order|super bowl|stanley cup|world series|finals winner)\b/i;
/** Questions with outcomes but no news handle of their own: a stat race, a fighter's belt, a stage of elimination, a win total. */
const SEASON_SKIP = /\b(stage of elimination|title holder|passing|rushing|receiving|yards|touchdowns leader|home runs|total wins|regular season wins|undefeated|all-tournament|fantasy|week \d+)\b/i;
const SEASON_ASKS: Array<[RegExp, RegExp, string]> = [
  [/\b(mvp|most valuable)\b/i, /\b(mvp|most valuable player)\b/i, "the MVP race"],
  [/\brookie of the (year|month)\b/i, /\b(rookie of the (?:year|month)|roy)\b/i, "the rookie award"],
  [/\bcoach of the year\b/i, /\bcoach of the year\b/i, "the coach award"],
  [/\bdefensive player\b/i, /\b(defensive player of the year|dpoy)\b/i, "the defensive award"],
  [/\bplayer of the year\b/i, /\bplayer of the year\b/i, "the award"],
  [/\b(draft\w*|overall pick)\b/i, /\b(draft|mock draft|first overall|no\. 1 (?:overall )?pick|top pick|top-\d pick|draft order|tank\w*)\b/i, "the draft"],
  [/\b(college|ncaa|men's|women's|round of \d+|final four|semifinals|quarterfinals)\b/i, /\b(ncaa tournament|march madness|bracket\w*|bubble|final four|selection sunday|(?:no\. ?|top[- ])\d seeds?|seeded|college football playoff|cfp|playoff rankings?|national (?:title|championship)|conference (?:tournament|title))\b/i, "the tournament"],
  [/\b(best|worst) (regular season )?record|#1 seed|no\. 1 seed|top seed\b/i, /\b(best record|worst record|top seed|no\. ?1 seed|#1 seed|first-round bye|home-field advantage|tank\w*|winless|unbeaten)\b/i, "the best or worst record"],
  [/./, /\b(clinch\w*|playoff (?:race|picture|scenarios?|odds|spot|berth|hopes|chances|seeding|path)|make the playoffs|postseason (?:berth|hopes|race)|wild[- ]?card (?:race|spot)|seed(?:ed|ing|s)?|standings|division (?:lead|title|race|crown)|conference (?:lead|title|crown|finals)|relegat\w*|eliminat\w*|title (?:race|favou?rites?|odds|contenders?|hopes|chase)|super bowl|stanley cup|nba finals|world series|(?:league|cup) (?:title|crown|final)|top[- ](?:four|4) (?:finish|race|spot|place))\b/i, "the season race"],
];
/** Words that say which sport a headline is about: a season question about one sport never takes another sport's story. */
const SPORTS: Array<[string, RegExp]> = [
  ["basketball", /\b(basketball|nba|wnba|hoops|march madness|final four|ncaa tournament)\b/i],
  ["football", /\b(football|nfl|afc|nfc|cfp|college football playoff|bowl game|quarterback|qb|touchdowns?|super bowl|heisman)\b/i],
  ["hockey", /\b(hockey|nhl|stanley cup)\b/i],
  ["baseball", /\b(baseball|mlb|world series)\b/i],
  ["cricket", /\b(cricket|ipl|ilt20|t20|odi|test match|wickets?)\b/i],
  ["volleyball", /\bvolleyball\b/i],
  ["soccer", /\b(soccer|premier league|epl|la ?liga|bundesliga|serie a|ligue 1|champions league|europa league|fifa|uefa|efl|mls|liga mx|fa cup|world cup)\b/i],
];
const LEAGUE_SPORT: Record<string, string> = { NFL: "football", NBA: "basketball", NHL: "hockey", MLB: "baseball" };
// Version 5: what a season question is about. A question that is not about relegation reads no relegation fight; a
// playoff question reads playoff stories only (not an award push); and a story about another competition of the same
// sport is about that competition unless it names this one (the NBA Cup final is not the NBA title).
const CHAMP_INTENT = /\b(champion\w*|winner|win the)\b/i;
const PLAYOFF_INTENT = /\b(playoffs?|qualif\w*|postseason|make the)\b/i;
const PLAYOFF_ASK = /\b(clinch\w*|playoffs?|make the playoffs|postseason|wild[- ]?card|seed(?:ed|ing|s)?|standings|division (?:lead|title|race|crown)|eliminat\w*|in the hunt|bye)\b/i;
const COMPETITIONS: Array<[string, RegExp]> = [
  ["premier league", /\b(premier league|epl)\b/i],
  ["champions league", /\b(champions league|ucl)\b/i],
  ["europa league", /\beuropa league\b/i],
  ["conference league", /\b(uefa|europa) conference league\b/i],
  ["fa cup", /\bfa cup\b/i],
  ["league cup", /\b(carabao cup|efl cup|league cup)\b/i],
  ["la liga", /\bla ?liga\b/i],
  ["serie a", /\bserie a\b/i],
  ["bundesliga", /\bbundesliga\b/i],
  ["ligue 1", /\bligue 1\b/i],
  ["club world cup", /\bclub world cup\b/i],
  ["mls cup", /\bmls cup\b/i],
  ["liga mx", /\bliga mx\b/i],
  ["nba cup", /\b(nba cup|emirates nba cup|in-season tournament)\b/i],
];
/** The competitions a headline names that the question does not, when it names none the question does: another competition's story. */
export function otherCompetition(title: string, headline: string): string | null {
  const own = COMPETITIONS.filter(([, re]) => re.test(title));
  if (own.some(([, re]) => re.test(headline))) return null;
  return COMPETITIONS.find(([, re]) => re.test(headline) && !re.test(title))?.[0] ?? null;
}
const SEASON_NOT = /\b(high school|hs|prep|youth|u-?1\d|u-?2\d|fantasy|wnba|state championship|school|playoff push)\b/i;
const COUNTRIES: Array<[string, string[]]> = [
  ["Russia", ["russia", "russian", "russians", "moscow", "kremlin", "putin"]],
  ["Ukraine", ["ukraine", "ukrainian", "ukrainians", "kyiv", "kiev", "zelensky", "zelenskyy"]],
  ["Iran", ["iran", "iranian", "tehran"]],
  ["Israel", ["israel", "israeli", "idf", "netanyahu"]],
  ["Gaza", ["gaza", "hamas"]],
  ["Lebanon", ["lebanon", "hezbollah"]],
  ["China", ["china", "chinese", "beijing", "xi jinping", "pla"]],
  ["Taiwan", ["taiwan", "taiwanese", "taipei"]],
  ["North Korea", ["north korea", "pyongyang", "kim jong un"]],
  ["Venezuela", ["venezuela", "venezuelan", "maduro", "caracas"]],
  ["Mexico", ["mexico", "mexican"]],
  ["Syria", ["syria", "syrian", "damascus"]],
  ["Yemen", ["yemen", "houthi", "houthis"]],
  ["India", ["india", "indian"]],
  ["Pakistan", ["pakistan", "pakistani"]],
  ["Cuba", ["cuba", "cuban", "havana"]],
  ["Greenland", ["greenland"]],
  ["Panama", ["panama"]],
];
const CONFLICT: Array<[RegExp, RegExp, string]> = [
  [/\b(ceasefire|cease-fire|truce|peace (deal|agreement|plan|talks)|armistice)\b/i, /\b(ceasefire|cease-fire|truce|peace (?:deal|agreement|plan|talks|accord|summit|proposal)|armistice)\b/i, "a ceasefire"],
  [/\b(invade|invasion|annex\w*)\b/i, /\b(invade\w*|invasion|invading|annex\w*|blockade|amphibious|war games|military drills?)\b/i, "an invasion"],
  [/\b(strikes?|airstrikes?|attack|military (action|operation)|operation|troops|war)\b/i, /\b(strikes?|struck|airstrikes?|attacks?|attacked|bomb\w*|missiles?|military (?:action|operation)|troops|invasion|war)\b/i, "a military strike"],
  [/\b(airspace)\b/i, /\b(airspace|flights? (?:suspended|halted|cancel\w*)|no-fly)\b/i, "the airspace"],
];
const TOPICS: Array<{ title: RegExp; name: string; alts: string[]; ask: RegExp; label: string }> = [
  { title: /\bai bubble\b/i, name: "an AI bubble", alts: ["ai", "artificial intelligence"], ask: /\b(bubble|bust|burst|crash|sell-?off)\b/i, label: "a bubble bursting" },
  { title: /\bcartels?\b/i, name: "the cartels", alts: ["cartel", "cartels", "sinaloa", "cjng", "narco", "narcos"], ask: /\b(strikes?|struck|military|troops|raid\w*|attack\w*|operation|soil|drone)\b/i, label: "a strike on them" },
  { title: /\brecession\b/i, name: "a recession", alts: ["recession"], ask: /\b(recession|contraction|gdp|downturn|slowdown)\b/i, label: "whether one comes" },
];
const INDICATORS: Array<[RegExp, string, string[]]> = [
  [/\b(core )?cpi\b|\binflation\b|consumer price index/i, "inflation (CPI)", ["cpi", "inflation", "consumer prices", "consumer price index", "core prices"]],
  [/\b(unemployment|jobless|nonfarm|payrolls?|nfp|jobs report)\b/i, "the jobs report", ["unemployment", "jobless rate", "jobs report", "payrolls", "nonfarm", "job growth", "hiring", "jobless claims"]],
  [/\bgdp\b/i, "GDP", ["gdp", "economic growth", "economy grew", "economy shrank"]],
  [/\bpce\b/i, "PCE inflation", ["pce", "personal consumption expenditures"]],
  [/\bdiesel\b/i, "diesel prices", ["diesel"]],
  [/\bgas prices?\b|\bgasoline\b/i, "gas prices", ["gas prices", "gasoline", "pump prices"]],
  [/\bhome (values?|prices?)\b|\bhouse prices?\b|\bcase-shiller\b/i, "home prices", ["home prices", "home values", "house prices", "housing prices", "case-shiller"]],
  [/\bmortgage rates?\b/i, "mortgage rates", ["mortgage rates", "mortgage rate"]],
  [/\bretail sales\b/i, "retail sales", ["retail sales"]],
];
const DATA_ASK = /\b(rises?|rose|risen|falls?|fell|fallen|jumps?|jumped|slows?|slowed|cool\w*|heat\w*|accelerat\w*|edges?|edged|climbs?|climbed|drops?|dropped|declin\w*|surges?|surged|soars?|soared|eases?|eased|steady|holds?|unchanged|report|data|figures?|forecast\w*|expected|expects|estimate\w*|record|highest|lowest|percent|%|\d+(?:\.\d+)?)\b/i;
const MONTHS = /^(january|february|march|april|may|june|july|august|september|october|november|december|core|dec|nov|jan|q[1-4]|u3)$/;

// ------------------------------------------------------------------ version 6 helpers
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const LEADER_TITLE = /\b(leader|president|prime minister|head of state|supreme leader|general secretary|chancellor)\b.*\b(end of|by|in) \d{4}|\b(next|who will be (?:the )?)\s*(leader|president|prime minister|supreme leader|general secretary|chancellor)\b/i;
const LEADER_ASK = /\b(leader\w*|leadership|president|prime minister|regime|oust\w*|resign\w*|step(?:s|ped)? down|succe\w*|coup|exile\w*|power|rule[sd]?|ruling|government|elect\w*|sworn|inaugurat\w*|transition|health|dies|died|death|arrest\w*|captur\w*|indict\w*|talks|negotiat\w*|sanction\w*|grip|opposition|protests?|crackdown)\b/i;
/** A sport named outright (not by its competitions' words): a season story naming another sport and not its own is another sport's. */
const SPORT_NAMES: Array<[string, RegExp]> = [
  ["basketball", /\b(basketball|hoops|nba|wnba)\b/i],
  ["football", /\b(football|nfl)\b/i],
  ["hockey", /\b(hockey|nhl)\b/i],
  ["baseball", /\b(baseball|mlb)\b/i],
  ["volleyball", /\bvolleyball\b/i],
  ["soccer", /\bsoccer\b/i],
];
/** Version 6: a person's season story on a title question (an award push, a "two-time champion" calling someone out). */
const AWARD_PUSH = /\b(dpoy|opoy|droy|oroy|mvp|cpoy|roy|award\w*|of the year|all-pro|pro bowl)\b/i;
const FEUD = /\bcalled out by\b/i;
const CUP_FINAL = /\bcup (?:final|semi-?finals?|quarter-?finals?)\b/i;
const SCHOOL_NOT = /\b(students?|honor code)\b/i;

function newKinds(e: EventIn, title: string, entities: Entity[], base: Profile): Profile | null {
  const t = bare(title);
  const outcomesNamed = entities.filter((x) => x.from === "outcome" && x.kind !== "party");
  // Season outcomes: a sports question over named teams or players that is not one game.
  if (e.subject === "Sports" && !/\bvs\.?\b|\s@\s/i.test(t) && SEASON_TITLE.test(title) && !SEASON_SKIP.test(title) && outcomesNamed.length) {
    const league = leagueOf(e.eventId, title);
    const ask0 = SEASON_ASKS.find(([re]) => re.test(title))!;
    const named = outcomesNamed.map((x) => {
      const team = league ? teamAlts(x.name, league) : null;
      // A nickname other leagues also use ("Panthers", "Giants", "Kings") counts only with its city.
      const alts = team ? team.alts.filter((w) => w.includes(" ") || teamsFor(w).length <= 1) : null;
      return team && alts?.length ? { ...x, alts, re: word(alts), name: team.team.nick } : x;
    });
    // A bare city ("Houston") is many teams: without a league it is not a name here.
    const usable = named.filter((x) => !(teamsFor(x.name).length > 1 && x.alts.length === 1));
    const generic = SEASON_ASKS.indexOf(ask0) === SEASON_ASKS.length - 1;
    const ask: [RegExp, RegExp, string] = generic && PLAYOFF_INTENT.test(title) && !CHAMP_INTENT.test(title) ? [ask0[0], PLAYOFF_ASK, "the playoff race"] : ask0;
    const notRelegation = !/\b(relegat\w*|last place|bottom|worst record)\b/i.test(title);
    // A college tournament question names no sport ("Men's Round of 32 Qualifiers"): on the exchanges it is basketball.
    const sport = (league ? LEAGUE_SPORT[league] : null) ?? SPORTS.find(([, re]) => re.test(title))?.[0] ?? (/\b(men's|women's)\b/i.test(title) && /\b(round of \d+|semifinals|quarterfinals|final four|tournament|seeds?)\b/i.test(title) ? "basketball" : null);
    const others = sport ? SPORTS.filter(([k]) => k !== sport).map(([, re]) => re) : [];
    const own = sport ? SPORTS.find(([k]) => k === sport)![1] : null;
    const otherSport = (h: string) => !!own && !own.test(h) && others.some((re) => re.test(h));
    // Version 6: another sport named outright and not this one; a person's award push or a feud ("called out") on a title
    // question; an unnamed "Cup final" on a question that is not about a cup; a school's students.
    const ownName = sport ? SPORT_NAMES.find(([k]) => k === sport)?.[1] ?? null : null;
    const namedOther = (h: string) => !!sport && SPORT_NAMES.some(([k, re]) => k !== sport && re.test(h)) && !(ownName && ownName.test(h));
    const awardQ = AWARD_PUSH.test(title);
    const cupQ = /\bcup\b/i.test(title);
    const v6 = (h: string) => namedOther(h) || (!awardQ && (AWARD_PUSH.test(h) || FEUD.test(h))) || (!cupQ && CUP_FINAL.test(h)) || SCHOOL_NOT.test(h);
    if (usable.length) return { ...base, kind: "season", lastWordsChecked: true, entities: usable, needTitle: 0, needOutcome: true, ask: ask[1], askLabel: ask[2], not: SEASON_NOT, beforeCloseDays: null, also: (h) => (otherSport(h) || otherCompetition(norm(title), h) || (notRelegation && /\brelegat/.test(h)) || v6(h) ? false : null) };
  }
  // Conflicts between named countries.
  const conflict = CONFLICT.find(([re]) => re.test(title));
  const lands = COUNTRIES.filter(([, alts]) => word(alts).test(norm(title)));
  if (conflict && lands.length && (e.subject === "Politics" || e.subject === "Other" || e.subject === "Economy")) {
    const ents: Entity[] = lands.map(([name, alts]) => ({ name, re: word(alts), alts, kind: "name", from: "title", outcomeIds: [] }));
    return { ...base, kind: "conflict", entities: ents, needTitle: 1, needOutcome: false, ask: conflict[1], askLabel: conflict[2], not: /\b(trade war|price war|culture war|war of words|war chest|star wars|cold war|world war (?:i|ii|1|2)|cyber\w*|hack\w*)\b/i, beforeCloseDays: null, also: (h) => (WRAP.test(h) ? false : null) };
  }
  // A few named topics with no person in them.
  const topic = TOPICS.find((x) => x.title.test(title));
  if (topic) {
    const ent: Entity = { name: topic.name, re: word(topic.alts), alts: topic.alts, kind: "name", from: "title", outcomeIds: [] };
    return { ...base, kind: "topic", entities: [ent], needTitle: 1, needOutcome: false, ask: topic.ask, askLabel: topic.label, beforeCloseDays: null, also: (h) => (WRAP.test(h) ? false : null) };
  }
  // Macro data releases: the figure named, a word of a reading, and the place when the title names one.
  const ind = INDICATORS.find(([re]) => re.test(title));
  if (ind && (e.subject === "Economy" || e.subject === "Other" || e.subject === "Politics")) {
    const ent: Entity = { name: ind[1], re: word(ind[2]), alts: ind[2], kind: "name", from: "title", outcomeIds: [] };
    const places = entities.filter((x) => x.from === "title" && x.kind !== "party" && !ind[0].test(x.name) && !MONTHS.test(norm(x.name)) && !/^(us|u s|united states|america|american|national)$/.test(norm(x.name)));
    return { ...base, kind: "macro-data", entities: [ent, ...places.slice(0, 1)], needTitle: 1 + Math.min(1, places.length), needOutcome: false, ask: DATA_ASK, askLabel: `the ${ind[1]} figure`, not: /\b(stocks?|shares|etf|futures|bitcoin|btc|crypto|ether\w*|traders brace)\b/i, beforeCloseDays: 45, also: (h) => (WRAP.test(h) ? false : null) };
  }
  return null;
}

// ------------------------------------------------------------------ matching

/** True when the name is followed by a word that makes it a different, longer name ("Palo Alto Networks"). */
function longerName(h: string, re: RegExp): boolean {
  const m = re.exec(h);
  if (!m) return false;
  const next = /^[\s-]+([a-z]+)/.exec(h.slice(m.index + m[0].length))?.[1] ?? "";
  return ORG_TAIL.test(next);
}

/** Words that may stand capitalised before a name in a title-case headline without being part of another name. */
const LEAD_WORDS = new Set("a an the and or but with without vs v at in on of for to from by as after before over under against beat beats beaten edge edges sink sinks stun stuns top tops host hosts face faces visit visits meet meets than into how why what when where who will can could would should is are was were has have had his her their its new latest report reports says said ahead amid during per via".split(" "));

/**
 * Version 5: true when every place a person's last word stands alone in the headline is the end of another name: a
 * capitalised word before it that is neither the person's own first words nor a plain word of a title-case headline
 * ("Wake Forest" for Nottingham Forest, "Real Madrid" for Atlético Madrid). The whole name anywhere settles it.
 */
function lastWordIsAnothers(x: Entity, raw: string, h: string): boolean {
  const full = x.alts[0];
  if (!full.includes(" ") || word([full]).test(h)) return false;
  const own = new Set(full.split(" "));
  const shorts = x.alts.filter((a) => !a.includes(" "));
  if (!shorts.length) return false;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${shorts.map(esc).join("|")})(?![\\p{L}\\p{N}])`, "giu");
  const text = raw.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  let any = false;
  for (const m of text.matchAll(re)) {
    any = true;
    const prev = /([\p{L}'’.-]+)\s*$/u.exec(text.slice(0, m.index))?.[1] ?? "";
    const other = !!prev && /^\p{Lu}/u.test(prev) && !LEAD_WORDS.has(prev.toLowerCase()) && !own.has(norm(prev));
    if (!other) return false;
  }
  return any;
}

/**
 * Stage 1 and 2 for one headline. `at` is the headline's time (ms) and `now` the time of reading: a headline older
 * than `days` or from after now is outside the window. Returns null when the headline is not about the event.
 */
export function matchHeadline(p: Profile, headline: string, at: number | null, now: number, closesAt: string | null, days = 14): Match | null {
  if (p.none || !p.ask) return null;
  if (at != null) {
    if (at > now + 3600_000 || at < now - days * 86400_000) return null;
    const close = closesAt ? Date.parse(closesAt) : NaN;
    if (p.beforeCloseDays != null && Number.isFinite(close) && close - at > p.beforeCloseDays * 86400_000) {
      // Version 6: a story naming the decision's own month may be up to monthDays before the close.
      if (!(p.monthWord && p.monthDays != null && close - at <= p.monthDays * 86400_000 && p.monthWord.test(headline))) return null;
    }
    if (p.recentDays != null && Number.isFinite(close) && close - now <= 2 * 86400_000) {
      const day = new Date(now);
      if (at < Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()) - p.recentDays * 86400_000) return null;
    }
  }
  const h = norm(headline);
  // Stage 1: the subject.
  const hits = p.entities.filter((x) => x.re.test(h) && !(x.kind !== "asset" && x.kind !== "party" && longerName(h, x.re)));
  if (p.lastWordsChecked) {
    const kept = hits.filter((x) => !(x.kind === "person" && lastWordIsAnothers(x, headline, h)));
    hits.length = 0;
    hits.push(...kept);
  }
  const titleHits = hits.filter((x) => x.from === "title");
  if (titleHits.length < p.needTitle) return null;
  if (p.needOutcome && !hits.some((x) => x.from === "outcome")) return null;
  if (!hits.length && !p.also) return null;
  // Stage 2: the question, and not a lookalike.
  if (!p.ask.test(h)) return null;
  if (p.not?.test(h)) return null;
  // A market wrap ("Stocks rise ahead of Fed decision; Tesla slides") is about the market, whatever it mentions in passing.
  if (p.kind !== "stock-price" && p.kind !== "company-results" && WRAP.test(h)) return null;
  const extra = p.also ? p.also(h, hits) : null;
  if (extra === false) return null;
  const named = hits.filter((x) => x.kind !== "party" && !(p.kind === "award" && x.from === "title")).map((x) => x.name);
  const shown = named.length ? named : hits.map((x) => x.name);
  const who = shown.length > 2 ? `${shown.slice(0, 2).join(", ")} and ${shown.length - 2} more` : shown.join(" and ");
  const reason = `names ${[who, extra || p.askLabel].filter(Boolean).join(who ? " and " : "")}`;
  return { reason, entities: hits.map((x) => x.name), outcomeIds: [...new Set(hits.flatMap((x) => x.outcomeIds))], specific: hits.length + (extra ? 1 : 0) };
}

/** The first word of every spelling of every subject: a headline holding none of them cannot match (stage 1's index keys). */
export function retrievalWords(p: Profile): string[] {
  const out = new Set<string>();
  for (const e of p.entities) for (const a of e.alts) {
    const w = a.split(/[^a-z0-9]+/).filter(Boolean)[0];
    if (w) out.add(w);
  }
  return [...out];
}
/** The words of a headline as the index keeps them (possessives and plain plurals folded onto the word). */
export function indexWords(headline: string): string[] {
  const out = new Set<string>();
  for (const w of norm(headline).split(/[^a-z0-9]+/)) {
    if (!w) continue;
    out.add(w);
    if (w.length > 3 && w.endsWith("s")) out.add(w.slice(0, -1));
  }
  return [...out];
}
