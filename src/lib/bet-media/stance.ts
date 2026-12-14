// The STANCE of one headline toward one outcome of a bet: does what it reports support YES on that outcome, support
// NO, or neither (betsmedia3, 2026-12-12). Pure, rule-based, and explainable: every yes or no carries the words that
// decided it (the "cue") and the rule that read them. It is not tone: "Fed raises rates" is good or bad news for
// nobody in particular, and it supports NO on "a Fed rate cut this year" and YES on "no cuts this year".
//
// Read from the HEADLINE ONLY (the site stores headline, outlet, time and link; never the article), so most headlines
// are "neutral": they report that the subject exists, preview it or ask a question. A rule fires only on words that
// point one way for THIS question. How the question is read (its FRAME), in this order:
//   exact     the outcome is a range, an exact figure, a sequence or a total ("46,000-48,000", "2 (50 bps)",
//             "Over 40.5"): direction words cannot say yes or no, so always neutral;
//   rates     a central bank's decision or path: the outcome wants a hike, a cut or a hold (or a rate above or below
//             a level); the headline's verb about rates is read against it;
//   level     a price, yield or index against a level, or up or down: the outcome wants higher or lower; the
//             headline's direction word about that asset is read against it;
//   results   a company's reported figure above a level: words about the business (beats, stalls, demand slows), never
//             the share price;
//   side      a person, team or company among several: the headline must NAME this outcome's side (or, in a
//             two-sided game or after a rival's exit or decisive win, the other side) with a word for or against it;
//   event     everything else: will the thing in the title happen. Words that it is happening or advancing against
//             words that it is off, denied, delayed or being prevented. A departure and a "will it break" question
//             have their own small word lists.
// A clause that is a question, or turns on "would", decides nothing. Words both ways in one headline decide nothing
// ("mixed"). The measured accuracy on the hand-labelled set (data/fixtures/betsmedia-stance.json) is in
// STANCE_MEASURED; when it is under STANCE_BAR the cards show every story as "unclear" and say the media read is weak.
import { norm, profileOf, type EventIn, type Profile } from "./relevance.ts";
// The cue helpers (word lists with word boundaries, clause splitting, negation) are the part shared with other
// sentiment readers: they live in cues.ts so that one import line re-points them at src/lib/sentiment-core.
import { clausesOf, hitsIn, lex, rx, type Clause, type Hit, type Lex } from "./cues.ts";
import { lookbehindRegex } from "../safe-regex.ts";
export { clausesOf };

export const STANCE_VERSION = 1;
export type Stance = "yes" | "no" | "neutral";
export type StanceFrame = "exact" | "rates" | "level" | "results" | "side" | "event" | "none";
export type StanceRead = { stance: Stance; /** The words that decided it, as the headline has them. */ cue: string | null; /** The rule, in a few words, for the hover. */ why: string; frame: StanceFrame };



// ------------------------------------------------------------------ word lists (lower case, after norm())

const LEVEL = lex(
  ["jumps?", "jumped", "rises?", "rose", "climbs?", "surges?", "surged", "soars?", "rall(?:y|ies|ied)", "rebounds?", "tops?", "topped", "reclaims?", "breaks? above", "new (?:\\w+ )?highs?", "record high", "all[- ]time high", "challenges", "recovers?", "spikes?", "bullish", "nearing (?:a |the )?bottom", "bottoming", "bottomed"],
  ["falls?(?: back)?", "fell", "drops?", "dropped", "slides?", "slips?", "sinks?", "plunges?", "tumbles?", "crash(?:es|ed)?", "slumps?", "sell-?off", "lows", "dips?", "bearish", "slashe?s?", "cuts? (?:[a-z0-9-]+ ){0,4}(?:targets?|forecasts?)", "walks? back gains", "grind down", "no bottom"],
);
const RESULTS = lex(
  ["beats?", "tops?", "surges?", "improves?", "gains? strength", "record", "raises? (?:guidance|forecast|outlook)", "accelerates?", "jumps?", "strong(?:er)?"],
  ["miss(?:es|ed|ing)?", "stall(?:s|ed)?", "slows?", "slowing", "weak(?:er|ens)?", "cuts? (?:guidance|forecast|outlook)", "falls?", "fell", "declines?", "terrible news"],
);
const HAWK = ["raises?", "raised", "raising", "hikes?", "hiked", "rate hikes?", "to raise", "tightens?", "tightening"];
const DOVE = ["cuts?", "cutting", "lowers?", "lowered", "rate cuts?", "eases?", "easing"];
const HOLD = ["holds?", "pauses?", "paused", "unchanged", "keeps? rates", "stands? pat", "no change"];
const RATES = lex(HAWK, DOVE);
const RATES_HOLD = lex(HOLD, []);
const EVENT = lex(
  ["announces?", "announced", "confirms?", "confirmed", "agrees?", "agreed", "signs?", "signed", "approves?", "approved", "passes", "passed", "launch(?:es|ed)?", "to (?:run|launch|merge)", "will run", "names?", "named", "proposes?", "proposed", "details?", "pledges? support", "set to", "expected to", "poised to", "close to", "looms?", "looming", "imminent", "on the brink"],
  ["calls? off", "called off", "ends? (?:[a-z]+ ){0,3}talks", "talks end", "collapses?", "collapsed?", "break(?:s)? up", "failed", "fails?", "failing", "scraps?", "scrapped", "shelves?", "shelved", "rules? out", "ruled out", "shuts? down", "denies", "denied", "rejects?", "rejected", "blocks?", "blocked", "delays?", "delayed", "postpones?", "postponed", "no plans", "never going to", "fallout", "prevent", "avoid", "avert"],
);
const EXIT = lex(["to step down", "steps? down", "stepping down", "resigns?", "resigned", "fired", "ousted", "out as", "to leave", "leaves", "departs?", "departure", "removed", "replaced", "retires?", "retirement"], ["stays?", "remains?", "refuses to resign", "survives"]);
const BREAK = lex(["no longer (?:comfortably )?safe", "is weak", "weakness found", "broken", "cracks?", "cracked"], ["needn't panic", "need not panic", "plenty of time", "downplays?", "years away", "safe for now"]);
const SIDE = lex(
  ["wins?", "won", "victory", "leads?", "leading", "(?:still |remains? )?ahead(?! of)", "(?:remains? |mvp |the )?favou?rites?", "favou?red", "front-?runner", "gains?", "surges?", "cruises?", "clinch(?:es|ed)?", "named", "names", "picks", "tapped", "endors(?:es|ed|ement)", "nominated", "could make (?:[a-z]+ )?history", "praises?", "holds? (?:an? )?(?:initial |first )?(?:conversation|interview)", "the winner", "knockouts?", "returns?(?: to practice)?", "clears? the", "starts to clear", "announces (?:a |her |his )?(?:run|bid|campaign|plans)", "launches (?:a |her |his )?(?:bid|campaign|run)", "will run", "to run", "cleared to play"],
  ["loses", "lost", "defeated", "trails?", "trailing", "shrinks? from", "drops? out", "dropped out", "withdraws?", "rules? (?:[a-z0-9]+ )?out", "ruled out", "shoots? down", "shuts? down", "doesn't want", "don't want", "snub(?:s|bed)?", "injur(?:y|ies|ed)(?! reports?)", "misses (?:another )?practice", "without", "in trouble", "concerning", "unfortunate news", "suspended", "concedes?", "indicted", "retires?", "retirement", "opts? (?:for|out)"],
);
/** For "who will run" and "who will announce": only words about running count. */
const SIDE_RUN = lex(["announces (?:a |her |his )?(?:run|bid|campaign|plans)", "launches (?:a |her |his )?(?:bid|campaign|run)", "will run", "to run", "enters the race"], ["rules? out", "ruled out", "shoots? down", "shuts? down", "doesn't want", "don't want", "opts? (?:for|out)", "drops? out", "dropped out", "withdraws?", "won't run", "not running"]);
/** Verbs whose subject wins and whose object loses. */
const DEFEAT = rx("beats?|defeats?|edges?|upsets?|stuns?|routs?|knocks? out|tops?");
const WIN_WORD = lookbehindRegex(String.raw`(?<![a-z])(?:winner|wins?|knockout|victory)(?![a-z])`);
const EXIT_WORD = lookbehindRegex(String.raw`(?<![a-z])(?:retires?|retirement|drops? out|dropped out|withdraws?|rules? out|ruled out|shoots? down|shuts? down|doesn't want|don't want|opts? (?:for|out))(?![a-z])`);


/** A clause after one of these explains the main clause; its words are read only when the main clause has none. */
const SUB = / (?:after|despite|as|amid|since|following|ahead of|while|before) /;
/** The word before a direction word is its subject: a word here means the move is not the asset's own. */
const NOT_THE_ASSET = /(?:^| )(?:vix|volatility|fear|liquidations?|inflows?|outflows?|bets?|odds|stocks?|shares?|dollar|yields?|demand|supply|deposits?|volume|interest|forecasts?|targets?)(?: [a-z]+){0,1} $/;
const NOT_THE_BUSINESS = /(?:^| )(?:stocks?|shares?|price)(?: [a-z]+){0,1} $/;

// ------------------------------------------------------------------ reading a headline

type Verdict = { dir: 1 | -1 | 0; cue: string | null; mixed: boolean };
const NOTHING: Verdict = { dir: 0, cue: null, mixed: false };

/** The direction a headline's words point, from one word list: the main clause first, then what follows "as", "after", "despite". */
function directionOf(clauses: readonly Clause[], lexicon: Lex, guard: RegExp | null = null): Verdict {
  const found: Hit[][] = [];
  for (const c of clauses) {
    if (c.question || / would /.test(` ${c.text} `)) continue;
    const cut = c.text.search(SUB);
    const main = cut < 0 ? c.text : c.text.slice(0, cut);
    const sub = cut < 0 ? "" : c.text.slice(cut);
    const mainHits = hitsIn(main, lexicon, guard);
    const hits = mainHits.length ? mainHits : hitsIn(sub, lexicon, guard);
    if (hits.length) found.push(hits);
  }
  const all = found.flat();
  if (!all.length) return NOTHING;
  const up = all.filter((h) => h.dir > 0);
  const down = all.filter((h) => h.dir < 0);
  if (up.length && down.length) return { dir: 0, cue: `${up[0].text} / ${down[0].text}`, mixed: true };
  return { dir: all[0].dir, cue: all[0].text, mixed: false };
}

// ------------------------------------------------------------------ reading the question

const flat = (s: string) => norm(s).replace(/[^a-z0-9$%.,<>↑↓°+-]+/g, " ").trim();
const NUM = "\\$?[\\d][\\d,.]*\\s?(?:k|m|b|bn|t|%|°|bps|billion|million|trillion)?";
/** A range, an exact figure, a sequence, a count or a total: direction words cannot say yes or no to it. */
export function exactOutcome(title: string, label: string): boolean {
  const l = flat(label);
  if (new RegExp(`^${NUM}\\s?(?:to|-|–)\\s?${NUM}`).test(l) || /^\d+[-–]\d+/.test(l)) return true;
  if (/^(?:over|under)(?: \d|$)/.test(l) || /\bo\/u\b|total (?:points|goals|runs)|point total|team total|both teams|btts/.test(norm(title))) return true;
  if (/^(?:hike|pause|cut|hold)(?:\s?[–-]\s?(?:hike|pause|cut|hold))+$/.test(l)) return true;
  if (/^\d+ \d+ bps$/.test(l) && !/^0 /.test(l)) return true;
  if (new RegExp(`^${NUM}$`).test(l) && !/above|below|hit|exceed|over|under/.test(norm(title)) && /\b(?:rate|how many|number of)\b/.test(norm(title))) return true;
  return false;
}

/** +1 when YES needs a higher level, -1 a lower one, 0 when the outcome is not a level. */
export function levelWanted(title: string, label: string): 1 | -1 | 0 {
  const t = norm(title);
  const l = flat(label);
  if (/^(?:↑|up$|above|over |at least|exceed)/.test(l) || / or (?:above|higher|more)$/.test(l) || /^>/.test(l)) return 1;
  if (/^(?:↓|down$|below|under |at most)/.test(l) || / or (?:below|lower|less)$/.test(l) || /^</.test(l)) return -1;
  const first = l.match(/^\$?([\d,.]+)k? first$/);
  if (first) {
    const nums = [...t.matchAll(/\$([\d,.]+)(k)?/g)].map((m) => Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1)).filter(Number.isFinite);
    const mine = Number(first[1].replace(/,/g, ""));
    if (nums.length >= 2 && Number.isFinite(mine)) return mine <= Math.min(...nums) ? -1 : mine >= Math.max(...nums) ? 1 : 0;
  }
  if (/how low|fall below|drop below|dip below|crash/.test(t)) return -1;
  if (/how high|exceed|all[- ]time high|cross \$|hit \$|above|positive return|reach \$/.test(t)) return 1;
  return 0;
}

const RATE_TITLE = lookbehindRegex(String.raw`(?<![a-z])(?:fed|fomc|federal reserve|bank of (?:canada|england|japan)|ecb|boe|boj|central bank)(?![a-z])[^?]*(?<![a-z])(?:rate|rates|hike|hikes|cut|cuts|decision|decisions)(?![a-z])|(?<![a-z])rate (?:hike|cut)s?(?![a-z])`);
/** What a rates outcome wants: +1 tighter (a hike, a higher rate, no cuts), -1 looser, 0 a hold, null not readable. */
export function ratesWanted(title: string, label: string): 1 | -1 | 0 | null {
  const t = norm(title);
  const l = flat(label);
  if (/^0 0 bps$/.test(l) || /^(?:no|none|zero)$/.test(l)) return /cuts?/.test(t) ? 1 : /hikes?/.test(t) ? -1 : null;
  if (/hike|increase|raise/.test(l)) return 1;
  if (/cut|decrease|lower/.test(l)) return -1;
  if (/no change|maintain|hold|pause|unchanged/.test(l)) return 0;
  const lv = levelWanted("", label);
  if (lv) return lv;
  if (/hikes?(?![a-z])/.test(t) && !/cuts?(?![a-z])/.test(t)) return 1;
  if (/cuts?(?![a-z])/.test(t) && !/hikes?(?![a-z])/.test(t)) return -1;
  return null;
}

const RESULTS_TITLE = lookbehindRegex(String.raw`(?<![a-z])(?:revenue|eps|earnings|deliveries|delivered|guidance|sales|subscribers|net income)(?![a-z])`);
const LEVEL_TITLE = lookbehindRegex(String.raw`(?<![a-z])(?:price|bitcoin|btc|ethereum|eth|xrp|dogecoin|doge|solana|sol|gold|silver|oil|wti|brent|yield|s&p|nasdaq|dow|stock|shares|hit|up or down)(?![a-z])`);
const NOT_A_SIDE = /^(?:yes|no|other|none|someone else|another .*|field|over|under|before .*|by .*|after .*|in \d{4}|above .*|below .*|at least .*|\$?[\d,.]+.*|(?:january|february|march|april|may|june|july|august|september|october|november|december) .*|↑.*|↓.*|[<>].*)$/;

type Side = { name: string; alts: string[]; mine: boolean };
const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The sides a headline can name: this outcome's own, and the others. Empty when the outcome is not a person, team or body. */
export function sidesOf(e: EventIn, target: { id: string; label: string }, p: Profile): Side[] {
  const label = norm(target.label).replace(/ wins? by .*$| \(.*$|: .*$/, "").trim();
  if (!label || NOT_A_SIDE.test(label)) return [];
  const out: Side[] = [];
  const game = p.kind === "game";
  for (const x of p.entities) {
    if (x.kind !== "person" && x.kind !== "name") continue;
    if (!game && x.from !== "outcome") continue;
    const alts = [...new Set(x.alts.map((a) => norm(a)).filter((a) => a.length >= 3))];
    const full = norm(x.name);
    const words = full.split(" ");
    if (x.kind === "person" && words.length >= 2) alts.push(words.length >= 3 && /^(?:le|la|de|van|von|el|al|del|di)$/.test(words[words.length - 2]) ? words.slice(-2).join(" ") : words[words.length - 1]);
    const mine = x.outcomeIds.includes(target.id) || alts.some((a) => a === label || label.startsWith(`${a} `)) || full === label;
    out.push({ name: x.name, alts: [...new Set(alts)].filter((a) => a.length >= 3), mine });
  }
  if (!out.some((s) => s.mine)) {
    // An outcome the profile did not read as a name: its own label, and for a two- or three-word name its last word.
    const words = label.split(" ");
    const alts = [label];
    if (words.length >= 2 && words.length <= 3 && words[words.length - 1].length >= 4) alts.push(/^(?:le|la|de|van|von|el|al|del|di)$/.test(words[words.length - 2] ?? "") ? words.slice(-2).join(" ") : words[words.length - 1]);
    out.push({ name: target.label, alts, mine: true });
  }
  return out;
}

type Mention = { at: number; end: number; side: Side };
function mentionsIn(text: string, sides: readonly Side[]): Mention[] {
  const out: Mention[] = [];
  for (const s of sides) {
    for (const a of [...s.alts].sort((x, y) => y.length - x.length)) {
      const re = new RegExp(`(?<![a-z0-9])${escRe(a)}(?:'s|s')?(?![a-z0-9])`, "g");
      for (let m = re.exec(text); m; m = re.exec(text)) if (!out.some((o) => m!.index < o.end && o.at < m!.index + m![0].length)) out.push({ at: m.index, end: m.index + m[0].length, side: s });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

const OFFICE = (s: string) => (lookbehindRegex(String.raw`(?<![a-z])(?:senate|senator)(?![a-z])`).test(s) ? "senate" : lookbehindRegex(String.raw`(?<![a-z])(?:president|presidential|white house)(?![a-z])`).test(s) ? "president" : lookbehindRegex(String.raw`(?<![a-z])(?:governor|gubernatorial)(?![a-z])`).test(s) ? "governor" : lookbehindRegex(String.raw`(?<![a-z])mayor(?:al)?(?![a-z])`).test(s) ? "mayor" : null);
const RUN_WORD = lookbehindRegex(String.raw`(?<![a-z])(?:run|bid|campaign)(?![a-z])`);

function sideStance(e: EventIn, clauses: readonly Clause[], sides: readonly Side[], twoSided: boolean, lexicon: Lex, oneWins: boolean): Verdict & { named: boolean } {
  let lastSole: Side | null = null;
  let score = 0;
  let named = false;
  const cues: string[] = [];
  const add = (d: number, cue: string) => {
    score += d;
    cues.push(cue);
  };
  const titleOffice = OFFICE(norm(e.title));
  for (const c of clauses) {
    let ms = mentionsIn(c.text, sides);
    // "It's made him an MVP favorite": a clause that names nobody and opens on a pronoun is about the one side the clause before it named.
    if (!ms.length && lastSole && /^(?:it's made (?:him|her)|he|she|his|her|they|it) /.test(c.text)) ms = [{ at: 0, end: 0, side: lastSole }];
    const distinct = [...new Set(ms.map((m) => m.side))];
    if (distinct.length) lastSole = distinct.length === 1 ? distinct[0] : null;
    if (ms.some((m) => m.side.mine)) named = true;
    if (!ms.length || c.question || / would /.test(` ${c.text} `)) continue;
    // A run for a different office than the one the question is about: against this outcome.
    const mineHere = ms.find((m) => m.side.mine);
    const office = OFFICE(c.text);
    if (mineHere && titleOffice && office && office !== titleOffice && RUN_WORD.test(c.text)) {
      add(-2, `${office} ${c.text.match(RUN_WORD)![0]}`);
      continue;
    }
    DEFEAT.lastIndex = 0;
    const defeat = DEFEAT.exec(c.text);
    const subj = defeat ? [...ms].reverse().find((m) => m.end <= defeat.index) : null;
    const obj = defeat ? ms.find((m) => m.at >= defeat.index + defeat[0].length) : null;
    if (defeat && subj && obj && subj.side !== obj.side) {
      add(subj.side.mine ? 2 : obj.side.mine ? -2 : 0, defeat[0]);
      continue;
    }
    for (const h of hitsIn(c.text, lexicon, null)) {
      const before = [...ms].reverse().find((m) => m.end <= h.at);
      const after = ms.find((m) => m.at >= h.at + h.text.length && m.at - (h.at + h.text.length) <= 60);
      const who = before ?? after;
      if (!who) continue;
      if (who.side.mine) add(h.dir, h.text);
      else if (twoSided) add(-h.dir, h.text);
      else if (oneWins && h.dir > 0 && WIN_WORD.test(h.text)) add(-1, h.text);
      else if (oneWins && h.dir < 0 && EXIT_WORD.test(h.text)) add(1, h.text);
      // "X the winner ... against Y": Y loses.
      if (h.dir > 0 && WIN_WORD.test(h.text)) {
        const against = c.text.slice(h.at).match(/ (?:against|over|vs) /);
        const loser = against ? ms.find((m) => m.at >= h.at + against.index!) : null;
        if (loser && loser.side !== who.side) add(loser.side.mine ? -2 : 0, `${h.text} against`);
      }
    }
  }
  const pos = cues.length > 0 && score > 0;
  const neg = cues.length > 0 && score < 0;
  return { dir: pos ? 1 : neg ? -1 : 0, cue: cues[0] ?? null, mixed: cues.length > 0 && score === 0, named };
}

const say = (stance: Stance, cue: string | null, why: string, frame: StanceFrame): StanceRead => ({ stance, cue, why, frame });
const toStance = (wanted: number, v: Verdict): Stance => (v.dir === 0 || wanted === 0 ? "neutral" : v.dir === wanted ? "yes" : "no");

/**
 * The stance of a headline toward YES on `target`, one outcome of the event. `profile` is the event's profile when
 * the caller already has it.
 */
const LEGACY = new WeakMap<object, Profile>();
/** Version 3's profile of an event, kept per event object (the step reads many stories against one event). */
export function legacyProfile(e: EventIn): Profile {
  const kept = LEGACY.get(e);
  if (kept) return kept;
  const p = profileOf(e, { legacy: true });
  LEGACY.set(e, p);
  return p;
}

export function stanceOf(e: EventIn, target: { id: string; label: string }, headline: string, profile?: Profile): StanceRead {
  const title = norm(e.title);
  const label = norm(target.label);
  const clauses = clausesOf(headline);
  if (!clauses.length) return say("neutral", null, "no headline", "none");
  if (/^(?:doesn't|does not|no |not |won't)/.test(label)) return say("neutral", null, "the outcome is a negative; not read", "none");
  if (exactOutcome(e.title, target.label)) return say("neutral", null, "the outcome is a range, an exact figure or a total: direction words do not say yes or no to it", "exact");

  if (RATE_TITLE.test(title)) {
    const want = ratesWanted(e.title, target.label);
    if (want == null) return say("neutral", null, "the outcome's side of the rate decision is not readable", "rates");
    const cleaned = clauses.map((c) => ({ ...c, text: c.text.replace(/(?:demands?|calls?|pressure|push(?:es)?|urges?|wants?)(?: [a-z']+){0,4} (?:rate )?(?:cuts?|hikes?|lower rates|lowest rates)/g, " ") }));
    const mentionsRates = cleaned.filter((c) => /(?<![a-z])(?:rates?|fed|fomc|bps|basis points?|benchmark|boc|ecb|boe)(?![a-z])/.test(c.text) || /rate (?:hike|cut)/.test(c.text));
    if (want === 0) {
      const hold = directionOf(mentionsRates, RATES_HOLD);
      const move = directionOf(mentionsRates, RATES);
      if (hold.dir > 0 && move.dir === 0) return say("yes", hold.cue, "reports a hold, which this outcome needs", "rates");
      if (move.dir !== 0 && hold.dir === 0) return say("no", move.cue, "reports a rate move; this outcome needs a hold", "rates");
      return say("neutral", null, "no word of a hold or a move", "rates");
    }
    const v = directionOf(mentionsRates, RATES);
    if (v.mixed) return say("neutral", v.cue, "words both ways", "rates");
    const s = toStance(want, v);
    return say(s, s === "neutral" ? null : v.cue, s === "neutral" ? "no word of a rate move" : `reports ${v.dir > 0 ? "a hike or tighter policy" : "a cut or looser policy"}; this outcome needs ${want > 0 ? "tighter" : "looser"}`, "rates");
  }

  // Stance reads version 3's profile, the one its rules were measured on (betsmedia4: matcher version 4 widens recall only).
  void profile;
  const p = legacyProfile(e);
  const lv = levelWanted(e.title, target.label);
  if (lv !== 0 && RESULTS_TITLE.test(title)) {
    const v = directionOf(clauses, RESULTS, NOT_THE_BUSINESS);
    if (v.mixed) return say("neutral", v.cue, "words both ways", "results");
    const s = toStance(lv, v);
    return say(s, s === "neutral" ? null : v.cue, s === "neutral" ? "no word about the business's figures (share-price moves are not read)" : `reports the business ${v.dir > 0 ? "doing better" : "doing worse"}; this outcome needs a ${lv > 0 ? "higher" : "lower"} figure`, "results");
  }
  if (lv !== 0 && (LEVEL_TITLE.test(title) || p.kind === "asset-price" || p.kind === "stock-price")) {
    const v = directionOf(clauses, LEVEL, NOT_THE_ASSET);
    if (v.mixed) return say("neutral", v.cue, "words both ways", "level");
    const s = toStance(lv, v);
    return say(s, s === "neutral" ? null : v.cue, s === "neutral" ? "no direction word about the price" : `reports the price ${v.dir > 0 ? "rising" : "falling"}; this outcome needs it ${lv > 0 ? "higher" : "lower"}`, "level");
  }
  if (p.kind === "weather" || e.subject === "Weather") return say("neutral", null, "weather headlines are not read for stance", "none");

  const sides = sidesOf(e, target, p);
  if (sides.length) {
    const game = p.kind === "game";
    const departure = lookbehindRegex(String.raw`(?<![a-z])(?:leave|leaves|out as|depart|resign|step down|fired|removed)(?![a-z])`).test(title);
    if (departure) {
      const mine = sides.filter((s) => s.mine);
      const about = clauses.filter((c) => mentionsIn(c.text, mine).length > 0);
      if (!about.length) return say("neutral", null, "does not name this outcome", "side");
      const v = directionOf(about, EXIT);
      const s = toStance(1, v);
      return say(s, s === "neutral" ? null : v.cue, s === "neutral" ? "names this outcome; no word of leaving or staying" : v.dir > 0 ? "reports a departure" : "reports staying on", "side");
    }
    if (/who will (?:endorse|pardon)|will (?:[a-z]+ )?(?:endorse|pardon)/.test(title)) return say("neutral", null, "a question about what someone else will do for this name; not read", "side");
    const running = /who will (?:run|announce)|announces? (?:a |an )?(?:[a-z]+ )?run|will (?:[a-z .'-]+ )?(?:run for|announce)/.test(title);
    const oneWins = !running && !/who will (?:advance|leave)|which of/.test(title) && lookbehindRegex(String.raw`nominee|nomination|winner|(?<![a-z])wins?(?![a-z])|next |who will be|mvp|trophy|award|election|champion`).test(title);
    // Two sides mirror each other only in a game, or in a field of two where one must win.
    const twoSided = game || (sides.length === 2 && oneWins);
    const v = sideStance(e, clauses, sides, twoSided, running ? SIDE_RUN : SIDE, oneWins || twoSided);
    if (v.mixed) return say("neutral", v.cue, "words both ways", "side");
    if (v.dir === 0) return say("neutral", null, v.named ? "names this outcome; no word for or against it" : "does not name this outcome", "side");
    return say(v.dir > 0 ? "yes" : "no", v.cue, v.dir > 0 ? "a word in favour of this outcome, or against the other side" : "a word against this outcome, or in favour of the other side", "side");
  }

  if (/^(?:at least|at most|more than|fewer than|less than) \d/.test(label)) return say("neutral", null, "the outcome is a count or a length of time; not read", "exact");
  // Will the thing in the title happen?
  const breaking = lookbehindRegex(String.raw`(?<![a-z])(?:breaks?|broken|cracked|hacked)(?![a-z])`).test(title);
  const leaving = lookbehindRegex(String.raw`(?<![a-z])(?:leave|leaves|out as|depart|departs|resign|resigns|step down|fired|removed)(?![a-z])`).test(title);
  const v = directionOf(clauses, breaking ? BREAK : leaving ? EXIT : EVENT);
  if (v.mixed) return say("neutral", v.cue, "words both ways", "event");
  const s = toStance(1, v);
  return say(s, s === "neutral" ? null : v.cue, s === "neutral" ? "reports on the subject; no word that it is happening or is off" : v.dir > 0 ? "a word that it is happening or advancing" : "a word that it is off, denied, delayed or being prevented", "event");
}

// ------------------------------------------------------------------ the measured accuracy, and the gate

export type ClassScore = { n: number; called: number; right: number; precision: number | null; recall: number | null };
export type StanceScore = { pairs: number; headlines: number; accuracy: number; yes: ClassScore; no: ClassScore; neutral: ClassScore; /** Accuracy of always answering "neutral" on the same pairs: the figure to beat. */ baseline: number };

/**
 * The classifier's measured figures on the hand-labelled set, on the half it was NOT written from (the holdout).
 * The regression test recomputes them from the fixture and fails if they drift, so the card's wording always follows
 * the measurement.
 */
export const STANCE_MEASURED: { version: number; date: string; holdout: StanceScore; dev: StanceScore } = Object.freeze({
  version: 1,
  date: "2026-12-12",
  holdout: {"pairs":221,"headlines":108,"accuracy":0.9,"yes":{"n":33,"called":33,"right":24,"precision":0.727,"recall":0.727},"no":{"n":39,"called":44,"right":39,"precision":0.886,"recall":1},"neutral":{"n":149,"called":144,"right":136,"precision":0.944,"recall":0.913},"baseline":0.674},
  dev: {"pairs":200,"headlines":98,"accuracy":0.97,"yes":{"n":30,"called":34,"right":30,"precision":0.882,"recall":1},"no":{"n":47,"called":47,"right":46,"precision":0.979,"recall":0.979},"neutral":{"n":123,"called":119,"right":118,"precision":0.992,"recall":0.959},"baseline":0.615},
});
/** Under this accuracy on the holdout, or this precision for a yes or a no call, the stance is shown as "unclear". */
export const STANCE_BAR = 0.7;
export const stanceReliable = (m: Pick<typeof STANCE_MEASURED, "holdout"> = STANCE_MEASURED): boolean => m.holdout.pairs >= 100 && m.holdout.accuracy >= STANCE_BAR && (m.holdout.yes.precision ?? 0) >= STANCE_BAR && (m.holdout.no.precision ?? 0) >= STANCE_BAR;

// ------------------------------------------------------------------ the balance on a card

export const STANCE_RULE = Object.freeze({ days: 7, /** At most this many of one outlet's stories count in a window. */ perOutlet: 2, /** Fewer counted stories than this in 7 days is "thin". */ thin: 3, /** A lean needs at least this many more on one side, and at least twice the other side. */ leanBy: 2 });
export type StanceStory = { ms: number; outlet: string; stance: Stance };
export type StanceCount = { yes: number; no: number; neutral: number; n: number };
export type StanceBalance = {
  now: StanceCount;
  prior: StanceCount;
  capped: number;
  word: "leans yes" | "leans no" | "mixed" | "reporting only" | "thin" | "none" | "unclear";
  trend: "more toward yes" | "more toward no" | "unchanged" | "no earlier week";
  reliable: boolean;
  line: string;
};

const DAY = 86400_000;
/**
 * The balance of stance over the last 7 days and the 7 before: distinct stories only (the caller has folded syndicated
 * copies), at most STANCE_RULE.perOutlet from one outlet in a window (the newest stand), so one outlet cannot make
 * the balance by itself.
 */
export function balanceOf(stories: readonly StanceStory[], now: number, reliable = stanceReliable()): StanceBalance {
  let capped = 0;
  const count = (from: number, to: number): StanceCount => {
    const per = new Map<string, number>();
    const c: StanceCount = { yes: 0, no: 0, neutral: 0, n: 0 };
    for (const s of [...stories].filter((x) => now - x.ms >= from * DAY && now - x.ms < to * DAY).sort((a, b) => b.ms - a.ms)) {
      const k = s.outlet.toLowerCase();
      const n = per.get(k) ?? 0;
      if (n >= STANCE_RULE.perOutlet) {
        capped++;
        continue;
      }
      per.set(k, n + 1);
      c[s.stance]++;
      c.n++;
    }
    return c;
  };
  const cur = count(0, STANCE_RULE.days);
  const prior = count(STANCE_RULE.days, 2 * STANCE_RULE.days);
  const lean = (c: StanceCount) => (c.yes - c.no >= STANCE_RULE.leanBy && c.yes >= 2 * c.no ? 1 : c.no - c.yes >= STANCE_RULE.leanBy && c.no >= 2 * c.yes ? -1 : 0);
  let word: StanceBalance["word"];
  if (cur.n === 0) word = "none";
  else if (!reliable) word = "unclear";
  else if (cur.n < STANCE_RULE.thin) word = "thin";
  else if (lean(cur) > 0) word = "leans yes";
  else if (lean(cur) < 0) word = "leans no";
  else if (cur.yes >= 2 && cur.no >= 2) word = "mixed";
  else word = "reporting only";
  const net = (c: StanceCount) => (c.n ? (c.yes - c.no) / c.n : 0);
  const trend: StanceBalance["trend"] = prior.n === 0 ? "no earlier week" : !reliable ? "unchanged" : net(cur) - net(prior) >= 0.2 ? "more toward yes" : net(cur) - net(prior) <= -0.2 ? "more toward no" : "unchanged";
  const counts = `${cur.yes} for yes, ${cur.no} for no, ${cur.neutral} neutral`;
  const cap = capped ? ` ${capped} more from outlets already counted twice ${capped === 1 ? "is" : "are"} left out.` : "";
  const trendText = prior.n === 0 ? " No stories in the 7 days before to compare." : !reliable ? "" : ` The 7 days before: ${prior.yes} for yes, ${prior.no} for no, ${prior.neutral} neutral (${trend}).`;
  const line =
    word === "none"
      ? "No matched stories in the last 7 days, so there is no media stance."
      : word === "unclear"
        ? `${cur.n} matched ${cur.n === 1 ? "story" : "stories"} in 7 days. The media read is weak: the stance rules did not reach ${Math.round(STANCE_BAR * 100)}% on the labelled check, so each story is shown as unclear.${cap}`
        : word === "thin"
          ? `Thin: only ${cur.n} matched ${cur.n === 1 ? "story" : "stories"} in 7 days (${counts}). Too few to call a lean.${cap}${trendText}`
          : `Media stance in 7 days: ${counts} (${word}).${cap}${trendText}`;
  return { now: cur, prior, capped, word, trend, reliable, line };
}
