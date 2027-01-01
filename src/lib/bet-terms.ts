// What a visitor needs to know before trusting a bet (kpm4, 2026-12-30): what must happen, who decides, what a tie, a
// called-off event or a missing figure does, whether the market can close early, and when the money is really settled.
//
// Every sentence is the exchange's own, copied from the rules of the listing the site has just read, never written here.
// Where those rules have no sentence for a point the field is absent, and the page says "the rules we hold do not say".
// The rules a listing carries are not the whole contract (Kalshi files a longer document), so absence is never "No".
//
// Pure: no database, no network, no request. The readers that already hold a listing (bets.ts, the opened market, the
// opened question) hand it over. Shown marks only: `bets.settles` and `bet_rules.rule`, which registered records read,
// are written exactly as before.
import { nyToUtc } from "./halts.ts";
import { NOT_AN_END } from "./plain/bet-line.ts";
import { TERMS_V, tidySource, type Terms } from "./plain/bet-terms-words.ts";

export { TERMS_V, tidySource, type Terms };

const MAX = 300;
const one = (s: unknown): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");
const cap = (s: string, max = MAX): string => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40)).trimEnd()}…`;
};
const iso = (x: unknown): string | undefined => {
  const t = typeof x === "string" && x ? Date.parse(x) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
};

/** The sentences of a rule, whole, in order. "U.S.", "Dec. 13", "St. Louis" and "wright St. vs" end nothing. */
export function sentencesOf(text: string | null | undefined): string[] {
  const t = one(text);
  const out: string[] = [];
  let from = 0;
  for (const m of t.matchAll(/[.!?]["”’)]?(?=\s+["“‘(]?[A-Z]|\s*$)/g)) {
    const at = m.index ?? 0;
    if (t[at] === "." && NOT_AN_END.test(t.slice(from, at))) continue;
    out.push(t.slice(from, at + m[0].length).trim());
    from = at + m[0].length;
  }
  const rest = t.slice(from).trim();
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

// "In the upcoming NBA game between A and B, originally scheduled for … (as of creation of the first market related to
// the event): If A win, the market will resolve to A." The words before the colon only name the game.
const AFTER_COLON = /^In the upcoming .{10,400}?\):\s+(?=[A-Z])/;

const RESOLVES = /\b(?:market|contract|it|this)\b.{0,40}?\bresolves?\b|\bresolves? (?:to|as|according|based)\b/i;
const OTHERWISE = /^(?:otherwise|if not|else)\b/i;
const NO_ONLY = /\bresolves? (?:to )?["“']?no\b/i;
const TIE = /\b(?:ties?|tied|draws?|drawn|dead[- ]heat|co-?(?:winners?|champions?)|more than one (?:winner|person|candidate|team))\b/i;
const OFF = /\b(?:postpon\w*|cancell?ed|cancell?ation|cancels?|called off|reschedul\w*|abandon\w*|suspended|forfeit\w*|walkover|no[- ]contest|not (?:be )?(?:held|played|completed|take place)|does not (?:occur|begin|start|take place)|make-?up game|withdr[ae]w\w*)\b/i;
const FIGURE = /\b(?:data|figures?|reports?|readings?|numbers?|values?|index|prices?|statistics?|estimates?|observations?|source|release|published|website)\b/i;
const GAP = /\b(?:revis(?:ed|ions?)|not (?:yet )?(?:been )?(?:published|released|available|reported|updated)|no (?:data|figures?|reports?|readings?|numbers?|information)\b|unavailable|fails? to (?:publish|release|report)|(?:is|are) missing|ceases? to|temporar\w+|government shutdown|delayed? (?:in|release|publication)|initial release|first (?:published|reported|release))/i;
const EARLY = /\b(?:close(?:s|d)?(?: and expire)? early|clos(?:e|es) (?:and expire )?(?:after|if|when|once|as soon as|before)\b|expire(?:s)? early|early clos\w+|resolve(?:s)? (?:early|immediately|as soon as)|immediately resolve)/i;
const PART = /\b(?:50\s*[-/–]\s*50|50%\s*(?:\/|each)|\$0\.50\b|fair (?:market )?(?:price|value)|last (?:traded|fair)(?: market)? price|linear payout|pro-?rat\w+|split (?:evenly|equally)|equal(?:ly)? (?:split|divided))/i;
const WHO = /\b(?:resolution sources?|settlement sources?|sources? (?:agenc\w+ )?(?:for this market|is|are|will be)|credible report\w*|according to|as (?:first )?(?:reported|published|determined|measured|recorded|listed) (?:by|on|at)|(?:reported|published) by|based on (?:the )?(?:official|CF|information|data))\b/i;

const first = (list: readonly string[], ok: (s: string) => boolean): string | undefined => {
  const hit = list.find(ok);
  return hit ? cap(hit) : undefined;
};

/** The sentence that says what must happen: not the background, not "Otherwise", not the tie or called-off case. */
export function mustSentence(sentences: readonly string[]): string | undefined {
  const says = (s: string) => RESOLVES.test(s) && !OTHERWISE.test(s);
  const main = sentences.find((s) => says(s) && !NO_ONLY.test(s) && !/^(?:if|in the event) .*\b(?:postponed|cancell?ed|50-50)\b/i.test(s) && !/^(?:the|this market's) (?:primary )?resolution source/i.test(s)) ?? sentences.find(says) ?? sentences.find((s) => /\bthis market (?:asks|tracks|is about)\b|\bthis is a market about\b/i.test(s));
  return main ? cap(main.replace(AFTER_COLON, "")) : undefined;
}

const HOST = /https?:\/\/(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})/i;
const hostIn = (s: string): string => HOST.exec(s)?.[1]?.toLowerCase() ?? "";
const NAMED = /\b(?:according to|as (?:first )?(?:reported|published|recorded) by|reported by|published by|(?:resolution |settlement )sources?(?: for this market)? (?:is|are|will be)(?: official information from)?|based on (?:official )?(?:information|data) from)\s+(?:the\s+|an?\s+)?([A-Z][^,.;:]{1,80}|consensus of [a-z][^.;:]{3,60})/g;

/** The first source a sentence names. "Resolve according to Canada's growth rate" and "pays according to a payout" say how, not who. */
function namedIn(sentence: string): string {
  const t = sentence.replace(/\bU\.S\.(?=\s)/g, "US");
  for (const m of t.matchAll(NAMED)) {
    if (/\b(?:resolves?|pays)\s$/i.test(t.slice(0, m.index))) continue;
    const s = tidySource(m[1]);
    if (s) return s;
  }
  return "";
}

const MON = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";
const MONTHS = MON.split("|");
const START = /* @__PURE__ */ new RegExp(`originally scheduled for (?:[A-Z][a-z]+day,? )?(${MON})[a-z]*\\.? (\\d{1,2}),? (20\\d\\d),?(?: at)? (\\d{1,2}):(\\d{2}) ?(AM|PM) E[SD]?T`, "i");

/** When the rules say the event starts, as an ISO time; null when they give no New York time. */
export function startIn(text: string): string | null {
  const m = START.exec(one(text));
  if (!m) return null;
  const h = (Number(m[4]) % 12) + (m[6].toUpperCase() === "PM" ? 12 : 0);
  const two = (n: number | string) => String(n).padStart(2, "0");
  return nyToUtc(`${m[3]}-${two(MONTHS.findIndex((x) => x.toLowerCase() === m[1].slice(0, 3).toLowerCase()) + 1)}-${two(m[2])}`, `${two(h)}:${m[5]}:00`);
}

function read(text: string, source: string, lead = false): Terms {
  const list = sentencesOf(text);
  const out: Terms = { v: TERMS_V };
  // Kalshi's rule always opens with "If …, then the market resolves to Yes"; Polymarket often opens with background.
  const must = lead && list[0] ? cap(list[0]) : mustSentence(list);
  if (must) out.must = must;
  const same = (s: string) => must != null && cap(s.replace(AFTER_COLON, "")) === must;
  // A source sentence that is also the rule ("… according to The Weather Company, then …") names it; it is not said twice.
  const whoAll = list.filter((s) => WHO.test(s));
  const who = whoAll.find((s) => /\b(?:resolution|settlement) source/i.test(s)) ?? whoAll.find((s) => !same(s)) ?? whoAll[0];
  const by = source || (who ? namedIn(who) || hostIn(who) : "") || whoAll.map(namedIn).find(Boolean) || "";
  if (by) out.by = by.slice(0, 80);
  if (who && !same(who)) out.who = cap(who);
  const other = (s: string) => !same(s);
  const put = (k: "tie" | "off" | "gap" | "early" | "part", v: string | undefined) => {
    if (v) out[k] = v;
  };
  put("tie", first(list, (s) => other(s) && TIE.test(s) && (RESOLVES.test(s) || /\b(?:broken|settle|paid|pays?)\b/i.test(s))));
  put("off", first(list, (s) => other(s) && OFF.test(s) && /\b(?:market|resolve|open|settle|contract|game|match)\b/i.test(s)));
  put("gap", first(list, (s) => other(s) && GAP.test(s) && FIGURE.test(s) && !OFF.test(s)));
  put("early", first(list, (s) => EARLY.test(s) && !/\bremain open\b/i.test(s)));
  // Here the rule itself may be the one that pays a part, so it counts too.
  put("part", first(list, (s) => PART.test(s)));
  const starts = startIn(text);
  if (starts) out.starts = starts;
  return out;
}

type Raw = Record<string, unknown>;

/** A Kalshi listing's terms from the answer already read; null when it carried no rule. */
export function kalshiTerms(m: Raw): Terms | null {
  const text = [m.rules_primary, m.rules_secondary].map(one).filter(Boolean).join(" ");
  if (!text) return null;
  const out = read(text, "", one(m.rules_primary) !== "");
  const cond = one(m.early_close_condition);
  if (cond) out.early = cap(cond);
  if (typeof m.can_close_early === "boolean") out.can = m.can_close_early;
  const due = iso(m.expected_expiration_time);
  const last = iso(m.latest_expiration_time);
  if (due) out.due = due;
  if (last) out.last = last;
  const occ = iso(m.occurrence_datetime);
  if (occ) out.occ = occ;
  const wait = Number(m.settlement_timer_seconds);
  if (m.settlement_timer_seconds != null && Number.isFinite(wait) && wait >= 0 && wait <= 90 * 86400) out.wait = wait;
  return out;
}

/** A Polymarket listing's terms from the answer already read; null when it carried no description. */
export function polymarketTerms(m: Raw): Terms | null {
  const text = one(m.description);
  if (!text) return null;
  const src = one(m.resolutionSource);
  const out = read(text, src ? hostIn(src) || tidySource(src) : "");
  // Written "2026-12-31 00:30:00+00": not a form every reader of dates takes.
  const game = iso(one(m.gameStartTime).replace(/^(\d{4}-\d\d-\d\d) /, "$1T").replace(/\+00(?::?00)?$/, "Z"));
  if (game) out.game = game;
  return out;
}

/** Stored terms as read back (a jsonb value or its text); null for none, or for another version. */
export function asTerms(x: unknown): Terms | null {
  try {
    const v = typeof x === "string" ? JSON.parse(x) : x;
    return v && typeof v === "object" && (v as Terms).v === TERMS_V ? (v as Terms) : null;
  } catch {
    return null;
  }
}

/** A listing's terms from what is stored: the kept ones, else what the stored start of the rules (bet_rules.rule) shows. */
export function storedTerms(venue: string, rule: string | null | undefined, terms: unknown): Terms | null {
  const kept = asTerms(terms);
  if (kept) return kept;
  const t = venue === "polymarket" ? polymarketTerms({ description: rule }) : kalshiTerms({ rules_primary: rule });
  return t ? { ...t, cut: true } : null;
}

// ------------------------------------------------------------------ where the question's words and the rule part

export type Clash = { kind: "edge" | "part" | "date" | "fact" | "late"; words: string };

const plainNo = (s: string) => s.replace(/(\d),(?=\d{3}\b)/g, "$1");
const NUM = "\\$?\\s?(-?\\d+(?:\\.\\d+)?)";
/** "3,400 or above", "at least 60", "60+": the named number itself wins. */
const LABEL_FROM = /* @__PURE__ */ new RegExp(`(?:^|[\\s:])${NUM}\\s?(?:[%°¢]|[a-z]{1,4}\\b)?\\s?(?:\\+|or (?:above|more|higher|greater|over)\\b)|\\bat least ${NUM}`, "i");
const LABEL_TO = /* @__PURE__ */ new RegExp(`(?:^|[\\s:])${NUM}\\s?(?:[%°¢]|[a-z]{1,4}\\b)?\\s?or (?:below|less|lower|fewer|under)\\b|\\bat most ${NUM}`, "i");
const LABEL_ABOVE = /* @__PURE__ */ new RegExp(`\\b(?:above|over|more than|greater than)\\s${NUM}`, "i");
const LABEL_BELOW = /* @__PURE__ */ new RegExp(`\\b(?:below|under|less than|fewer than)\\s${NUM}`, "i");
const pick = (m: RegExpExecArray | null): number | null => {
  const s = m ? (m[1] ?? m[2]) : undefined;
  return s == null ? null : Number(s);
};

/** How a rule treats one number: "strict" when it must be passed, "with" when reaching it is enough, null when unsaid. */
function edgeInRule(rule: string, n: number, side: "up" | "down"): "strict" | "with" | null {
  const t = plainNo(rule);
  const at = (re: string): boolean => [...t.matchAll(new RegExp(re, "gi"))].some((m) => Number(m[1]) === n);
  const up = side === "up";
  if (at(up ? `(?:at least|(?:greater|more|higher) than or equal to|equal to or (?:above|greater than|higher than|more than|over)|at or above|no less than)\\s${NUM}` : `(?:at most|(?:less|lower|fewer) than or equal to|equal to or (?:below|less than|lower than|under)|at or below|no more than)\\s${NUM}`)) return "with";
  if (at(up ? `${NUM}\\s?(?:[%°]|[a-z]{1,4}\\b)?\\s?(?:\\+|or (?:above|more|higher|greater))` : `${NUM}\\s?(?:[%°]|[a-z]{1,4}\\b)?\\s?or (?:below|less|lower|fewer)`)) return "with";
  // "or equal to" after the number's own words: "above or equal to 5".
  if (at(up ? `(?:above|over|more than|greater than|higher than|exceeds?|exceeding)\\s${NUM}` : `(?:below|under|less than|fewer than|lower than)\\s${NUM}`)) return "strict";
  return null;
}

const DATE = /* @__PURE__ */ new RegExp(`\\b(before|by|through|until|on or before)\\s+(${MON})[a-z]*\\.?\\s+(\\d{1,2}),?\\s+(20\\d\\d)`, "gi");
const BEFORE_YEAR = /\bbefore (20\d\d)\b(?!-)/gi;
/** The last day a wording allows ("before Jan 1, 2027" and "by Dec 31, 2026" are the same last day), as a day number. */
function lastDays(text: string): number[] {
  const years = [...text.matchAll(BEFORE_YEAR)].map((m) => Date.UTC(Number(m[1]), 0, 1) / 86400000 - 1);
  const days = [...text.matchAll(DATE)].map((m) => {
    const day = Date.UTC(Number(m[4]), MONTHS.findIndex((x) => x.toLowerCase() === m[2].slice(0, 3).toLowerCase()), Number(m[3])) / 86400000;
    // "before Jan 10, 2027 at 11:59 PM" lets the 10th count.
    const late = /^\s*(?:,|at)?\s*11:59/i.test(text.slice((m.index ?? 0) + m[0].length));
    return m[1].toLowerCase() === "before" && !late ? day - 1 : day;
  });
  return [...years, ...days];
}
const dayText = (n: number) => new Date(n * 86400000).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
/** kpm195: the rule's own last day, as an ISO time at its end, where the rule runs more than two days past the end the exchange lists; else null. */
export function runsTo(must: string | null | undefined, closesAt: string | null | undefined): string | null {
  const close = Date.parse(closesAt ?? ""), last = Math.max(...[...(must ?? "").matchAll(DATE)].flatMap((m) => lastDays(m[0])));
  return Number.isFinite(close) && Number.isFinite(last) && last * 86400000 - close > 2 * 86400000 ? new Date((last + 1) * 86400000 - 1).toISOString() : null;
}
const TAKES_OFFICE = /\b(?:inaugurated|sworn in)\b/i;

/**
 * Where the question or the outcome's name says one thing and the rule another. Only what both state outright, about the
 * same number or day, counts; anything unsaid on either side is left alone. The rule is what pays.
 */
export function clashes(q: { event: string; outcome: string; closesAt?: string | null }, t: Pick<Terms, "must" | "part" | "starts"> | null | undefined): Clash[] {
  const out: Clash[] = [];
  const must = t?.must ?? "";
  if (!must) return out;
  const label = plainNo(q.outcome ?? "");
  const say = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 8 });
  const from = pick(LABEL_FROM.exec(label));
  const to = pick(LABEL_TO.exec(label));
  const above = from == null && to == null ? pick(LABEL_ABOVE.exec(label)) : null;
  const below = from == null && to == null ? pick(LABEL_BELOW.exec(label)) : null;
  if (from != null && edgeInRule(must, from, "up") === "strict") out.push({ kind: "edge", words: `The name says "${q.outcome}", but the rule needs more than ${say(from)}: exactly ${say(from)} is No.` });
  if (to != null && edgeInRule(must, to, "down") === "strict") out.push({ kind: "edge", words: `The name says "${q.outcome}", but the rule needs less than ${say(to)}: exactly ${say(to)} is No.` });
  if (above != null && edgeInRule(must, above, "up") === "with") out.push({ kind: "edge", words: `The name says "${q.outcome}", but by the rule ${say(above)} itself is enough for Yes.` });
  if (below != null && edgeInRule(must, below, "down") === "with") out.push({ kind: "edge", words: `The name says "${q.outcome}", but by the rule ${say(below)} itself is enough for Yes.` });
  if (/\blinear payout\b|\bpays according to\b/i.test(must)) out.push({ kind: "part", words: "This is not a plain Yes or No: by its rule a share can pay any amount from nothing to $1." });
  // On a ladder of dates the outcome carries the day; the title's own bracket is the last rung.
  const asked = lastDays(q.outcome).length ? lastDays(q.outcome) : lastDays(q.event);
  const ruled = lastDays(must);
  if (asked.length && ruled.length && !ruled.some((r) => asked.some((a) => Math.abs(a - r) <= 1))) out.push({ kind: "date", words: `The question's last day is ${dayText(asked.at(-1)!)}, the rule's ${dayText(ruled.at(-1)!)}. The rule decides.` });
  const until = runsTo(must, q.closesAt);
  if (until) out.push({ kind: "late", words: `The exchange lists ${dayText(Date.parse(q.closesAt!) / 86400000)} as the end, but the rule runs to ${dayText(Date.parse(until) / 86400000)}: your money can be tied up until then.` });
  if (/\b(?:election|senate|governor|house|presidential)\b.*\bwinner\b/i.test(q.event) && TAKES_OFFICE.test(must)) out.push({ kind: "fact", words: "The question asks who wins the election; the rule pays on who then takes office. The two are weeks apart and can differ." });
  return out;
}

// ------------------------------------------------------------------ the two exchanges' rules, side by side

export type PairSide = { terms: Terms | null; closesAt: string | null; /** The listing's own question and outcome name, read where its rule only says "the specified date" or number. */ event?: string; outcome?: string; /** kpm192: the start of the rule as stored (400 letters at most), for pair-points.ts; only where it was read. */ rule?: string };

/**
 * One difference between two matched listings (kpm5). "pays": they pay on something different, so they are not one bet,
 * whatever the prices say. "source": decided by someone else. "part": only one names a case that pays part of $1.
 * "open" (kpm192, pair-points.ts): one or both do not say what happens in a case that matters, so they are not shown to be one bet.
 * "close": only the stated close differs, which ties money up longer but does not change what pays.
 */
export type PairDiff = { kind: "pays" | "source" | "part" | "open" | "close"; words: string };

const AT_DAY = /* @__PURE__ */ new RegExp(`\\b(on or before|before|by|through|until|on|for|to|and)\\s+(?:(${MON})[a-z]*\\.?\\s+(\\d{1,2}),?\\s+(20\\d\\d)|(\\d{1,2})\\s+(${MON})[a-z]*\\.?\\s+(?:'|20)(\\d\\d))`, "gi");
const DAY_NAME = /* @__PURE__ */ new RegExp(`^(?:on or before |before |by |on )?(${MON})[a-z]*\\.?\\s+(\\d{1,2})(?:,?\\s+(20\\d\\d))?$`, "i");
const monthAt = (s: string) => MONTHS.findIndex((x) => x.toLowerCase() === s.slice(0, 3).toLowerCase());

/** The day a listing turns on: the last day of its window ("by"), or the one day it looks at ("on"). Null when unsaid. */
function dayOf(s: PairSide): { day: number; one: boolean } | null {
  const must = s.terms?.must ?? "";
  const got: Array<{ day: number; one: boolean }> = [];
  for (const m of must.matchAll(/\bbefore (20\d\d)\b(?!-)/gi)) got.push({ day: Date.UTC(Number(m[1]), 0, 1) / 86400000 - 1, one: false });
  for (const m of must.matchAll(/\b(?:in|by the end of|during) (20\d\d)(?= \(ET\)|,|\.|$)/gi)) got.push({ day: Date.UTC(Number(m[1]), 11, 31) / 86400000, one: false });
  for (const m of must.matchAll(AT_DAY)) {
    const at = m.index ?? 0;
    const word = m[1].toLowerCase();
    // "scheduled for Dec 31" is when a game starts, not a last day; "to" and "and" end a window only after its start.
    if (word === "for" && /\bscheduled\s$/i.test(must.slice(0, at))) continue;
    if ((word === "to" || word === "and") && !/\b(?:between|from)\b[^.]{4,60}$/i.test(must.slice(0, at))) continue;
    const day = Date.UTC(m[4] ? Number(m[4]) : 2000 + Number(m[7]), monthAt(m[2] ?? m[6]), Number(m[3] ?? m[5])) / 86400000;
    const late = /^\s*(?:,|at)?\s*11:59/i.test(must.slice(at + m[0].length));
    got.push({ day: word === "before" && !late ? day - 1 : day, one: word === "on" || word === "for" });
  }
  if (got.length) return got.at(-1)!;
  const name = DAY_NAME.exec((s.outcome ?? "").trim());
  if (!name) return null;
  // A name with no year means the one nearest the stated close.
  const close = s.closesAt ? Date.parse(s.closesAt) / 86400000 : NaN;
  const on = (y: number) => Date.UTC(y, monthAt(name[1]), Number(name[2])) / 86400000;
  const y = name[3] ? Number(name[3]) : Number.isFinite(close) ? [-1, 0, 1].map((n) => new Date(close * 86400000).getUTCFullYear() + n).sort((a, b) => Math.abs(on(a) - close) - Math.abs(on(b) - close))[0] : NaN;
  if (!Number.isFinite(y)) return null;
  return { day: on(y) - (/^before /i.test(name[0]) ? 1 : 0), one: /^on (?!or)/i.test(name[0]) };
}

/** The number a listing turns on and whether reaching it is enough; the rule decides, the name speaks where the rule does not. */
function edgeOf(s: PairSide): { n: number; side: "up" | "down"; enough: boolean } | null {
  const label = plainNo(s.outcome ?? "");
  const must = s.terms?.must ?? "";
  for (const [re, side, enough] of [[LABEL_FROM, "up", true], [LABEL_TO, "down", true], [LABEL_ABOVE, "up", false], [LABEL_BELOW, "down", false]] as const) {
    const n = pick(re.exec(label));
    if (n == null) continue;
    const rule = edgeInRule(must, n, side);
    return { n, side, enough: rule ? rule === "with" : enough };
  }
  return null;
}

/** The clock time a one-day reading is taken at, in minutes; a day's own end and a game's start are not one. */
function clockOf(s: PairSide): number | null {
  const m = /\bat (\d{1,2})(?::(\d\d))? ?(AM|PM) E[SD]?T\b/i.exec(s.terms?.must ?? "");
  if (!m || /\bscheduled for [^.]{0,40}$/i.test((s.terms?.must ?? "").slice(0, m.index))) return null;
  const min = ((Number(m[1]) % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0)) * 60 + Number(m[2] ?? 0);
  return min === 0 || min === 1439 ? null : min;
}
const clockText = (n: number) => `${Math.floor(n / 60) % 12 || 12}:${String(n % 60).padStart(2, "0")} ${n >= 720 ? "PM" : "AM"}`;

/** What the stored rules of two matched listings show to be different, and of which kind. Empty means nothing was seen, never "the same". */
export function pairParts(k: PairSide, p: PairSide, same: (a: string, b: string) => boolean): PairDiff[] {
  const out: PairDiff[] = [];
  const put = (kind: PairDiff["kind"], words: string) => out.push({ kind, words });
  const kb = k.terms?.by ?? "";
  const pb = p.terms?.by ?? "";
  if (kb && pb && !same(kb, pb)) put("source", `Kalshi is decided by ${kb}, Polymarket by ${pb}.`);
  const kd = dayOf(k);
  const pd = dayOf(p);
  if (kd && pd && kd.day !== pd.day) put("pays", kd.one && pd.one ? `Kalshi is about ${dayText(kd.day)}, Polymarket about ${dayText(pd.day)}.` : `The last day that counts is ${dayText(kd.day)} on Kalshi and ${dayText(pd.day)} on Polymarket.`);
  else if (kd && pd && kd.one !== pd.one) put("pays", `${kd.one ? "Kalshi" : "Polymarket"} looks at ${dayText(kd.day)} alone, ${kd.one ? "Polymarket" : "Kalshi"} at any time up to it.`);
  const kt = clockOf(k);
  const pt = clockOf(p);
  if (kd?.one && pd?.one && kd.day === pd.day && kt != null && pt != null && kt !== pt) put("pays", `Kalshi reads it at ${clockText(kt)} New York time, Polymarket at ${clockText(pt)}.`);
  const ke = edgeOf(k);
  const pe = edgeOf(p);
  if (ke && pe && ke.n === pe.n && ke.side === pe.side && ke.enough !== pe.enough) {
    const n = ke.n.toLocaleString("en-US", { maximumFractionDigits: 8 });
    put("pays", `Exactly ${n} is Yes on ${ke.enough ? "Kalshi" : "Polymarket"} and No on ${ke.enough ? "Polymarket" : "Kalshi"}.`);
  }
  // Inaugurated, elected and nominated are different facts, weeks or months apart.
  const deed = (t: Terms | null) => TAKES_OFFICE.test(t?.must ?? "") ? "taking office" : /\b(?:is|be) elected\b|\bwins? the\b.*\belection\b/i.test(t?.must ?? "") ? "winning the election" : "";
  const kf = deed(k.terms);
  const pf = deed(p.terms);
  if (kf && pf && kf !== pf) put("pays", `Kalshi pays on ${kf}, Polymarket on ${pf}.`);
  // "leaves (or announces they will leave)" against "ceases to be": saying so is enough on one exchange only.
  const said = (t: Terms | null) => /\(or announces?\b|\bor (?:is |has )?announce[sd]?\b|\bif it is announced that\b/i.test(t?.must ?? "");
  const word = (t: Terms | null) => /\bannounc/i.test(t?.must ?? "");
  if (k.terms?.must && p.terms?.must && ((said(k.terms) && !word(p.terms)) || (said(p.terms) && !word(k.terms)))) put("pays", `On ${said(k.terms) ? "Kalshi" : "Polymarket"} an announcement is enough; ${said(k.terms) ? "Polymarket" : "Kalshi"}'s rule we hold does not say so.`);
  if (k.terms && p.terms && !k.terms.cut && !p.terms.cut && !!k.terms.part !== !!p.terms.part) put("part", `Only ${k.terms.part ? "Kalshi" : "Polymarket"}'s rules we hold name a case that pays a part of $1.`);
  const kc = k.closesAt ? Date.parse(k.closesAt) : NaN;
  const pc = p.closesAt ? Date.parse(p.closesAt) : NaN;
  const days = Math.abs(kc - pc) / 86400000;
  if (Number.isFinite(days) && days > 1) put("close", `${kc > pc ? "Kalshi" : "Polymarket"}'s stated close is ${Math.round(days)} ${Math.round(days) === 1 ? "day" : "days"} later, so its money can be tied up longer.`);
  return out;
}

export type PairKind = "pays" | "rules" | "open" | "close";
/** The strongest kind among a pair's differences; undefined with none. */
export const pairKind = (d: readonly PairDiff[]): PairKind | undefined => (!d.length ? undefined : d.some((x) => x.kind === "pays") ? "pays" : d.some((x) => x.kind === "source" || x.kind === "part") ? "rules" : d.some((x) => x.kind === "open") ? "open" : "close");

/** What the two rules pay on differently, in sentences; empty when nothing was seen. Any of it means they are two bets. */
export const paysApart = (k: PairSide, p: PairSide): string[] => pairParts(k, p, () => true).filter((d) => d.kind === "pays").map((d) => d.words);

/** The same in words alone, in the order found. */
export const pairDifferences = (k: PairSide, p: PairSide, same: (a: string, b: string) => boolean): string[] => pairParts(k, p, same).map((d) => d.words);
