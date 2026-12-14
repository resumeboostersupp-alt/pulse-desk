// Is this market on another venue the SAME question as this Kalshi or Polymarket event? (betsmedia2, 2026-12-09.) Pure.
//
// A wrong match here is a wrong number beside a price, so the bar is exact agreement, measured on a labelled set
// (data/fixtures/betsoutside-eval.json; shipped at precision >= 0.95 on "same question"):
//   - both wordings are read into a SIGNATURE: the content words (stemmed, a few written-out synonyms folded: GOP =
//     Republican, VP = vice president, BTC = Bitcoin, Trump = Donald Trump), the numbers with their direction, the year
//     the question names, and its DEADLINE as a calendar day ("before Jan 1, 2027" = "by Dec 31, 2026" = "in 2026" =
//     "by EOY" on a market closing in 2026);
//   - SAME QUESTION needs the same content words, the same numbers and direction, the same named year, and deadlines
//     that fall on the same day. A deadline the exchange only gives as a settlement backstop (the bracket after a
//     Kalshi title) agrees with a wording that states none;
//   - an event's outcomes are part of its question: a deadline ladder ("Before Apr 1, 2027"), a threshold ladder
//     ("Above 36%") or named choices. A yes/no market elsewhere that names ONE of them ("Will Newsom be the 2028
//     Democratic nominee?") is the same question for that outcome; a multiple-choice market elsewhere is paired answer
//     by answer, by name;
//   - anything that shares the event's subject and most of its words but differs in a stated way is a CLOSE PROXY, and
//     the difference is said in words ("a different deadline: by Dec 31, 2026 there, before Apr 1, 2027 here"). A proxy
//     is never set beside the price as if it were the same bet and never averaged with one.
// Nothing here reads the network or the database.
import { features, labelsAgree, normalizeText, stem } from "../outside/manifold.ts";
import { lookbehindRegex } from "../safe-regex.ts";

/**
 * Version 1 was frozen on 2026-12-09 and scored on events it had never seen (the fixture's batch B): every
 * same-question match it showed was right, and it found about a quarter of the same questions there were. Version 2
 * adds the general rules those misses pointed to (a body's initials before a competition's name, a season written
 * "2026-27" in the exchange's bracket, "which party" over outcomes that are parties, a two-word part of an outcome's
 * name, "during Trump's term" without the possessive). Its figures on batch B are therefore NOT out of sample; the
 * next out-of-sample check is the nightly sample log.
 */
export const CROWD_MATCH_VERSION = 2;

export type CrowdAnswer = { text: string; chance: number };
export type CrowdMarket = {
  source: string;
  id: string;
  question: string;
  url: string;
  /** binary: one chance for "yes". multi: one chance per answer (answers may be absent until read). */
  type: "binary" | "multi";
  chance: number | null;
  answers: CrowdAnswer[] | null;
  /** Different people who have traded it, when the venue says. */
  traders: number | null;
  closesAt: string | null;
  asOf: string | null;
};
export type CrowdEvent = { title: string; closesAt: string | null; outcomes: ReadonlyArray<{ id: string; label: string }> };
export type CrowdPair = { outcomeId: string; label: string; theirs: string; chance: number };
export type CrowdMatch = {
  relation: "same" | "proxy";
  /** How it maps to this bet, in words. */
  why: string;
  /** Chances for this event's own outcomes (same question only; a proxy pairs nothing). */
  pairs: CrowdPair[];
  /** A proxy's own figure, in its own terms: the yes chance of a yes/no market. */
  chance: number | null;
  /** 0..1: how much of the two wordings is shared (ranks proxies). */
  closeness: number;
  /** True when a multiple-choice market's answers must be read before it can be paired. */
  needsAnswers?: boolean;
};

// ------------------------------------------------------------------ deadlines

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const monthIndex = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3)));
const DAY = 86400_000;
const dayNo = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m, d) / DAY);
const lastOfMonth = (y: number, m: number) => dayNo(y, m + 1, 0);

/**
 * kind "by": the thing must have happened on or before `end` (a day number). "on": it is about that day itself.
 * `level` says how exactly the wording gave it; `soft` marks an exchange's settlement backstop.
 */
export type Deadline = { kind: "by" | "on"; end: number; level: "day" | "month" | "year"; soft?: boolean; /** "in March", "on Dec 11": about that period itself, so another period is another event. `span` says which. */ window?: boolean; span?: "day" | "month" | "year"; text: string };

const sayDay = (n: number) => new Date(n * DAY).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
export const sayDeadline = (d: Deadline) => (d.kind === "on" ? `on ${sayDay(d.end)}` : `by ${sayDay(d.end)}`);

/**
 * Reads the deadline a wording states and returns it with the wording less the date words. `hintYear` is the year the
 * market closes: it stands in when a date names no year ("by EOY", "before March 31").
 */
export function readDeadline(text: string, hint: number | null): { deadline: Deadline | null; rest: string; ambiguous: boolean } {
  // The year a date without one belongs to: the year that puts it nearest the close. "This year" is the year the
  // market closes in, read two weeks before the close (a market on the year closes on its last day or just after).
  const hintYear = hint == null || !Number.isFinite(hint) ? null : new Date(hint - 15 * DAY).getUTCFullYear();
  const near = (month: number, day: number): number | null => {
    if (hint == null || !Number.isFinite(hint)) return null;
    const y0 = new Date(hint).getUTCFullYear();
    return [y0 - 1, y0, y0 + 1].sort((a, b) => Math.abs(Date.UTC(a, month, day) - hint) - Math.abs(Date.UTC(b, month, day) - hint))[0];
  };
  let rest = text;
  let deadline: Deadline | null = null;
  let ambiguous = false;
  const take = (re: RegExp, make: (m: RegExpExecArray) => Deadline | null) => {
    if (deadline) return;
    const m = re.exec(rest);
    if (!m) return;
    const d = make(m);
    if (!d) return;
    deadline = d;
    rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`;
  };
  const yr = (s: string | undefined, month?: number, day?: number) => (s ? Number(s) : month != null ? near(month, day ?? 15) : hintYear);
  const BY = "(before|by|until|through|thru|prior to|on or before|no later than)";
  // "by end of 2026", "before the end of March 2027", "by EOY", "by year-end"
  take(new RegExp(`\\b(?:${BY}\\s+)?(?:the\\s+)?end of\\s+(?:the\\s+)?(?:(${MON})\\.?\\s*)?(20\\d\\d)?(?:\\s*year)?\\b`, "i"), (m) => {
    const y = yr(m[3], m[2] ? monthIndex(m[2]) : undefined);
    if (y == null) return null;
    return m[2] ? { kind: "by", end: lastOfMonth(y, monthIndex(m[2])), level: "month", text: m[0].trim() } : { kind: "by", end: dayNo(y, 11, 31), level: "year", text: m[0].trim() };
  });
  take(/\b(?:(?:before|by)\s+)?(?:eoy|year[- ]end)(?:\s+(20\d\d))?\b/i, (m) => {
    const y = yr(m[1]);
    return y == null ? null : { kind: "by", end: dayNo(y, 11, 31), level: "year", text: m[0].trim() };
  });
  // "before Jan 1, 2027", "by March 31", "through December 31, 2026", "by 12/31/2026"
  take(new RegExp(`\\b${BY}\\s+(${MON})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d\\d))?\\b`, "i"), (m) => {
    const y = yr(m[4], monthIndex(m[2]), Number(m[3]));
    if (y == null) return null;
    const n = dayNo(y, monthIndex(m[2]), Number(m[3]));
    return { kind: "by", end: /^(before|prior to)$/i.test(m[1]) ? n - 1 : n, level: "day", text: m[0].trim() };
  });
  take(new RegExp(`\\b${BY}\\s+(\\d{1,2})/(\\d{1,2})/(20\\d\\d)\\b`, "i"), (m) => {
    const n = dayNo(Number(m[4]), Number(m[2]) - 1, Number(m[3]));
    return { kind: "by", end: /^(before|prior to)$/i.test(m[1]) ? n - 1 : n, level: "day", text: m[0].trim() };
  });
  // "before April 2027" (the month has not begun), "by April 2027" (ambiguous: start or end of the month)
  take(new RegExp(`\\b${BY}\\s+(${MON})\\.?(?:,?\\s*(20\\d\\d))?\\b(?!\\s*\\d)`, "i"), (m) => {
    const y = yr(m[3], monthIndex(m[2]));
    if (y == null) return null;
    const mi = monthIndex(m[2]);
    if (/^(before|prior to)$/i.test(m[1])) return { kind: "by", end: dayNo(y, mi, 0), level: "month", text: m[0].trim() };
    if (/^by$/i.test(m[1])) ambiguous = true;
    return { kind: "by", end: lastOfMonth(y, mi), level: "month", text: m[0].trim() };
  });
  // "before 2027" (the year has not begun), "by 2027" (ambiguous)
  take(new RegExp(`\\b${BY}\\s+(20\\d\\d)\\b`, "i"), (m) => {
    const y = Number(m[2]);
    if (/^(before|prior to)$/i.test(m[1])) return { kind: "by", end: dayNo(y - 1, 11, 31), level: "year", text: m[0].trim() };
    if (/^by$/i.test(m[1])) {
      ambiguous = true;
      return { kind: "by", end: dayNo(y - 1, 11, 31), level: "year", text: m[0].trim() };
    }
    return { kind: "by", end: dayNo(y, 11, 31), level: "year", text: m[0].trim() };
  });
  // "on Dec 11, 2026", "on December 9", "Dec. 11" after "on"
  take(new RegExp(`\\bon\\s+(${MON})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d\\d))?\\b`, "i"), (m) => {
    const y = yr(m[3], monthIndex(m[1]), Number(m[2]));
    return y == null ? null : { kind: "on", end: dayNo(y, monthIndex(m[1]), Number(m[2])), level: "day", window: true, span: "day", text: m[0].trim() };
  });
  take(/\bon\s+(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/i, (m) => ({ kind: "on", end: dayNo(Number(m[3]), Number(m[1]) - 1, Number(m[2])), level: "day", window: true, span: "day", text: m[0].trim() }));
  // "in Dec 2026", "in December", "during 2026", "in 2026", "this year"
  take(new RegExp(`\\b(?:in|during)\\s+(${MON})\\.?(?:,?\\s*(20\\d\\d))?\\b(?!\\s*\\d)`, "i"), (m) => {
    const y = yr(m[2], monthIndex(m[1]));
    return y == null ? null : { kind: "by", end: lastOfMonth(y, monthIndex(m[1])), level: "month", window: true, span: "month", text: m[0].trim() };
  });
  take(/\b(?:in|during)\s+(20\d\d)\b/i, (m) => ({ kind: "by", end: dayNo(Number(m[1]), 11, 31), level: "year", span: "year", text: m[0].trim() }));
  take(/\bthis year\b/i, (m) => (hintYear == null ? null : { kind: "by", end: dayNo(hintYear, 11, 31), level: "year", text: m[0].trim() }));
  // A bare date as a whole label: "March 31, 2027", "December 31, 2026"
  take(new RegExp(`^\\s*(${MON})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d\\d))?\\s*$`, "i"), (m) => {
    const y = yr(m[3], monthIndex(m[1]), Number(m[2]));
    return y == null ? null : { kind: "by", end: dayNo(y, monthIndex(m[1]), Number(m[2])), level: "day", text: m[0].trim() };
  });
  return { deadline, rest, ambiguous };
}

// ------------------------------------------------------------------ signatures

/** Written-out synonyms, applied to the raw wording before it is read. Each is a spelling headlines and venues really use. */
const CANON: Array<[RegExp, string]> = [
  [/\[[^\]]*\]/g, " "],
  [/\(?\b(?:H\.?\s?R\.?|S\.)\s?\d{1,5}\)?/g, " "],
  [/\b(?:FIDE|UEFA|FIFA)\b/g, " "],
  [/\b(?:in|for) the remainder of\b/gi, "in"],
  // A season written "2026/27" is named by the year it ends in.
  [/\b20(\d\d)[/–-](\d\d)\b(?!-\d)/g, "20$2"],
  [/\b1st\b/gi, "first"],
  [/\b2nd\b/gi, "second"],
  [/\b3rd\b/gi, "third"],
  [/\b(?:job )?approval ratings?\b/gi, "approval"],
  [/\bpresidential primary\b/gi, "primary"],
  [/\bpolitical party\b/gi, "party"],
  [/\bSBF\b/g, "Sam Bankman-Fried"],
  [/\b(?:Democratic|Republican) Party\b/gi, (m: string) => m.split(" ")[0]] as unknown as [RegExp, string],
  [/\bpresidency\b/gi, "president"],
  [/\bcease(?:s)? to be\b/gi, "out as"],
  [/\bresolved\b/gi, "solved"],
  [/\bD\.?\s?J\.? Trump\b/g, "Donald Trump"],
  // The term that began on January 20, 2025 ends at noon on January 20, 2029.
  [/\bduring (?:his|(?:Donald )?Trump(?:'s)?|the) (?:second |2nd |current )?(?:term|presidency)\b/gi, "before January 20, 2029"],
  [/\b(?:his|her|their) (?:second|2nd|current|first) term\b/gi, " "],
  [/\bG\.?O\.?P\.?\b/g, "Republican"],
  [/\bDems?\b/g, "Democratic"],
  [/\bDemocrats?\b/g, "Democratic"],
  [/\bRepublicans\b/g, "Republican"],
  [/\b(?:VP|Veep)\b/g, "Vicepresident"],
  [/\bvice[- ]president(?:ial)?\b/gi, "Vicepresident"],
  [/\bPOTUS\b/g, "President"],
  [/\bSCOTUS\b/g, "Supreme Court"],
  [/\bBTC\b/g, "Bitcoin"],
  [/\bETH\b/g, "Ethereum"],
  [/\bSecretary of War\b/gi, "Secretary of Defense"],
  [/\bFederal Reserve\b/gi, "Fed"],
  [/\bFOMC\b/g, "Fed"],
  [/\bmidterms?(?: elections?)?\b/gi, "midterm"],
  [/\bprime minister\b/gi, "Primeminister"],
  [/\bPM\b/g, "Primeminister"],
  [/\bNYC\b/g, "New York City"],
  [/\bUK\b/g, "Britain"],
  [/\bGreat Britain\b/gi, "Britain"],
  [/\bA\.?I\.?\b/g, "AI"],
  // A surname that names one person in these questions, given in full so "Trump" and "Donald Trump" agree. A relative
  // is named with their own first name and is left alone.
  [lookbehindRegex(String.raw`\b(?<!(?:Donald|Eric|Ivanka|Melania|Barron|Lara|Tiffany|Don|Fred|Mary|Jr\.?) )Trump\b(?! Jr| Media| Organization| Tower| Coin| Jr\.)`, "g"), "Donald Trump"],
  [lookbehindRegex(String.raw`\b(?<!(?:Joe|Hunter|Jill|Beau|Ashley|James|Joseph) )Biden\b`, "g"), "Joe Biden"],
  [/\bJoseph Biden\b/g, "Joe Biden"],
  [lookbehindRegex(String.raw`\b(?<!(?:Vladimir) )Putin\b`, "g"), "Vladimir Putin"],
  [lookbehindRegex(String.raw`\b(?<!(?:Benjamin|Bibi|Yair|Sara) )Netanyahu\b`, "g"), "Benjamin Netanyahu"],
  [/\bBibi Netanyahu\b/g, "Benjamin Netanyahu"],
  [lookbehindRegex(String.raw`\b(?<!(?:Volodymyr|Olena) )Zelensk(?:y|yy|iy)\b`, "g"), "Volodymyr Zelensky"],
  [/\bVolodymyr Zelensk(?:yy|iy)\b/g, "Volodymyr Zelensky"],
  [lookbehindRegex(String.raw`\b(?<!(?:Elon|Kimbal|Maye|Errol) )Musk\b`, "g"), "Elon Musk"],
  [lookbehindRegex(String.raw`\b(?<!(?:Jerome|Jay) )Powell\b`, "g"), "Jerome Powell"],
  [/\bJ\.?\s?D\.? Vance\b/g, "JD Vance"],
  [lookbehindRegex(String.raw`\b(?<!(?:JD) )Vance\b`, "g"), "JD Vance"],
];
/** Words that say nothing about which question it is, beyond the reader's own list. */
const EXTRA_SOFT = new Set(["after", "during", "term", "again", "midterm", "ever", "u", "first", "time", "new", "official", "office", "position", "role", "job", "currently", "still", "current", "exact", "exactly", "have", "has", "had", "into", "out", "up", "down"]);
/** Kept though short or common: they change the question. */
const KEEP = new Set(["out", "first"]);

export type Sig = {
  hard: Set<string>;
  nums: Set<string>;
  dir: "up" | "down" | null;
  neg: boolean;
  years: Set<string>;
  deadline: Deadline | null;
  ambiguous: boolean;
  /** Capitalised words of the wording (stems): the names a proxy must share. */
  names: Set<string>;
};

const canon = (text: string) => CANON.reduce((s, [re, to]) => s.replace(re, to as string), normalizeText(text));

/** A wording's signature. `soft` marks its deadline as a settlement backstop. */
export function sigOf(text: string, hint: number | null, opts: { keep?: ReadonlySet<string> } = {}): Sig {
  const c = canon(text);
  const { deadline, rest, ambiguous } = readDeadline(c, hint);
  const f = features(rest);
  const hard = new Set<string>();
  for (const w of f.hard) if (!EXTRA_SOFT.has(w) || KEEP.has(w) || opts.keep?.has(w)) hard.add(w);
  // "out" matters ("Hegseth out as ..."): the reader's list drops it as filler, so it is read here.
  if (/\bout (?:as|by|before|of office)\b|\bout\s*\??\s*$/i.test(rest.trim())) hard.add("out");
  // "How will it end?" is not "Who will win it?": the opening question word is part of the question.
  if (/^\s*how (?!many|much|low|high|long|far|often|big|large|old)/i.test(rest)) hard.add("how");
  if (/^\s*when\b/i.test(rest)) hard.add("when");
  // Month names left in the wording (not part of a deadline) are part of the question ("Fed decision in March").
  for (const m of f.months) hard.add(m);
  const names = new Set<string>();
  const words = rest.match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
  words.forEach((w, i) => {
    if (i > 0 && /^[A-Z]/.test(w)) for (const part of w.split(/[-']/)) if (part.length > 2 && hard.has(stem(part.toLowerCase()))) names.add(stem(part.toLowerCase()));
  });
  // A wording's first word is capitalised whatever it is; it is a name when it appears capitalised again or is not a plain word.
  if (words[0] && /^[A-Z]/.test(words[0]) && !/^(Will|Who|What|When|Which|How|Is|Are|Does|Do|Did|Next|The|A|An|In|On|Number|Total|Highest|Lowest|Largest|Top|Another|Any|New|First)$/.test(words[0])) {
    const s = stem(words[0].toLowerCase());
    if (hard.has(s)) names.add(s);
  }
  return { hard, nums: f.nums, dir: f.dir, neg: f.neg, years: f.years, deadline, ambiguous, names };
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x));
const minus = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].filter((x) => !b.has(x));
const yearOfDay = (n: number) => new Date(n * DAY).getUTCFullYear();

/** What differs between two wordings, each kind once. `far` marks a difference too large for even a proxy. */
type Gap = { wording: string | null; oneSided: boolean; inverse: boolean; year: string | null; figure: string | null; deadline: string | null; far: boolean; closeness: number; hardSame: boolean; shared: number };

/** null when the two deadlines agree; else the difference in words. `far`: more than 400 days apart, or another month's or day's event. */
function deadlineGap(ours: Sig, theirs: Sig): { text: string; far: boolean } | null {
  const a = ours.deadline;
  const b = theirs.deadline;
  if (ours.ambiguous || theirs.ambiguous) {
    // "by 2030" can mean before the year or by its end: it agrees only with the same words.
    if (a && b && ours.ambiguous && theirs.ambiguous && a.end === b.end && a.kind === b.kind) return null;
    const far = !!a && !!b && Math.abs(a.end - b.end) > 400;
    return { text: `a deadline that can be read two ways ("${(theirs.ambiguous ? b : a)?.text ?? ""}")`, far };
  }
  if (!a && !b) return null;
  if (a && b) {
    // "in December" and "in 2026" end on the same day and are different periods.
    const spans = a.span && b.span && a.span !== b.span;
    if (a.kind === b.kind && Math.abs(a.end - b.end) <= 1 && !spans) return null;
    if (spans && Math.abs(a.end - b.end) <= 1) return { text: `a different period ("${b.text}" there, "${a.text}" here)`, far: true };
    const far = Math.abs(a.end - b.end) > 400 || ((a.window || a.kind === "on") && (b.window || b.kind === "on"));
    return { text: a.kind !== b.kind ? `a different date (${sayDeadline(b)} there, ${sayDeadline(a)} here)` : `a different deadline (${sayDeadline(b)} there, ${sayDeadline(a)} here)`, far };
  }
  // One side states none. A settlement backstop agrees with silence; so does a year both wordings name.
  const one = (a ?? b) as Deadline;
  if (one.soft) return null;
  const other = a ? theirs : ours;
  if (one.level === "year" && one.kind === "by" && other.years.has(String(yearOfDay(one.end)))) return null;
  return { text: a ? `no deadline stated there (${sayDeadline(a)} here)` : `a deadline only there (${sayDeadline(b as Deadline)})`, far: false };
}

/**
 * The years two wordings name. A wording that names none agrees with one that does only when it is the EVENT's (the
 * exchange's own closing year stands in for it) or its deadline is in that year; another venue's silence is not a year.
 */
function yearGap(ours: Sig, theirs: Sig, ourYear: number | null): { text: string; far: boolean } | null {
  const a = ours.years;
  const b = theirs.years;
  if (a.size && b.size) {
    if (sameSet(a, b)) return null;
    const far = Math.min(...[...a].flatMap((x) => [...b].map((y) => Math.abs(Number(x) - Number(y))))) > 1 || (!ours.deadline && !theirs.deadline);
    return { text: `a different year (${[...b].join(", ")} there, ${[...a].join(", ")} here)`, far };
  }
  if (!a.size && !b.size) return null;
  if (b.size) {
    // Theirs names a year, the event's title does not: the event's own deadline or closing year must be that year.
    const mine = [ours.deadline ? yearOfDay(ours.deadline.end) : null, ourYear].filter((y): y is number => y != null);
    if (mine.some((y) => b.has(String(y)))) return null;
    return { text: `a year only there (${[...b].join(", ")})`, far: mine.length > 0 && Math.min(...[...b].flatMap((y) => mine.map((x) => Math.abs(Number(y) - x)))) > 1 };
  }
  const theirsYear = theirs.deadline && !theirs.deadline.soft ? yearOfDay(theirs.deadline.end) : null;
  if (theirsYear != null && a.has(String(theirsYear))) return null;
  return { text: `no year named there (${[...a].join(", ")} here)`, far: false };
}

/** What differs between the two signatures. `drop`: words to leave out of theirs (an outcome's own name). */
function differs(ours: Sig, theirs: Sig, ourYear: number | null, drop: ReadonlySet<string> = new Set()): Gap {
  const th = new Set(minus(theirs.hard, drop));
  const extraThere = minus(th, ours.hard);
  const extraHere = minus(ours.hard, th);
  const shared = [...ours.hard].filter((w) => th.has(w)).length;
  const closeness = shared / Math.max(1, new Set([...ours.hard, ...th]).size);
  const hardSame = extraThere.length === 0 && extraHere.length === 0 && shared >= 2;
  let wording: string | null = null;
  let inverse = false;
  if (!hardSame) {
    if (extraHere.length === 1 && extraHere[0] === "out" && !extraThere.length) {
      inverse = true;
      wording = "the opposite question (it asks whether they will still hold the post, so its chance runs the other way)";
    } else if (extraThere.length && !extraHere.length) wording = `a narrower question (it adds "${extraThere.slice(0, 3).join(", ")}")`;
    else if (extraHere.length && !extraThere.length) wording = `a broader question (it leaves out "${extraHere.slice(0, 3).join(", ")}")`;
    else wording = `a different wording ("${extraThere.slice(0, 3).join(", ")}" there, "${extraHere.slice(0, 3).join(", ")}" here)`;
  }
  const oneSided = !hardSame && (extraThere.length === 0 || extraHere.length === 0);
  const yg = yearGap(ours, theirs, ourYear);
  let figure: string | null = null;
  if (!sameSet(ours.nums, theirs.nums)) figure = `a different figure (${[...theirs.nums].join(", ") || "none"} there, ${[...ours.nums].join(", ") || "none"} here)`;
  else if (ours.dir !== theirs.dir && ours.nums.size) figure = "the opposite side of the line";
  if (ours.neg !== theirs.neg) wording = [wording, "one asks whether it will NOT happen"].filter(Boolean).join("; ");
  const dl = deadlineGap(ours, theirs);
  // A deadline difference already says the years differ.
  const year = yg && !(dl && ours.deadline && theirs.deadline) ? yg.text : null;
  return { wording, oneSided, inverse, year, figure, deadline: dl?.text ?? null, far: !!(yg?.far || dl?.far), closeness, hardSame, shared };
}
const gapText = (g: Gap) => [g.wording, g.year, g.figure, g.deadline].filter(Boolean).join("; ");
const noGap = (g: Gap) => g.hardSame && !g.wording && !g.year && !g.figure && !g.deadline;

// ------------------------------------------------------------------ the event

/** The title without the exchange's trailing bracket, and the bracket. */
function splitTitle(title: string): { bare: string; sub: string } {
  const t = title.trim();
  if (!/\)\s*$/.test(t)) return { bare: t, sub: "" };
  const i = t.indexOf(" (");
  return i > 0 ? { bare: t.slice(0, i).trim(), sub: t.slice(i + 2).replace(/\)\s*$/, "") } : { bare: t, sub: "" };
}
const msOf = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

type Shape =
  | { kind: "yesno" }
  | { kind: "named"; labels: Array<{ id: string; label: string; words: Set<string> }> }
  | { kind: "dates"; rows: Array<{ id: string; label: string; deadline: Deadline }> }
  | { kind: "levels"; rows: Array<{ id: string; label: string; nums: Set<string>; dir: "up" | "down" | null }> }
  | { kind: "other" };

export type EventSig = { sig: Sig; shape: Shape; year: number | null; bareTitle: string };

const labelWords = (label: string) => new Set((canon(label).match(/[A-Za-z][A-Za-z'-]*/g) ?? []).flatMap((w) => w.split(/[-']/)).filter((w) => w.length > 1).map((w) => stem(w.toLowerCase())));
/** An outcome label's direction: the words, or the arrows and signs the exchanges use. */
const dirOf = (label: string, d: "up" | "down" | null): "up" | "down" | null => d ?? (/[↑>]|\bor (?:more|higher|above)\b|\+\s*$/.test(label) ? "up" : /[↓<]|\bor (?:less|lower|below|fewer)\b/.test(label) ? "down" : null);

/** The event's signature and the shape of its outcomes. */
export function eventSig(e: CrowdEvent): EventSig {
  const { bare, sub } = splitTitle(e.title);
  const hint = msOf(e.closesAt);
  const sig = sigOf(bare, hint);
  if (!sig.deadline && sub) {
    // The bracket is the exchange's own subtitle: a deadline read from it is a settlement backstop.
    const d = readDeadline(canon(sub), hint);
    if (d.deadline) sig.deadline = { ...d.deadline, soft: true };
  }
  const outs = e.outcomes.filter((o) => o.label && o.label.trim());
  const lower = outs.map((o) => o.label.trim().toLowerCase());
  let shape: Shape = { kind: "other" };
  const flatTitle = bare.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (outs.length === 0 || lower.every((l) => l === "yes" || l === "no") || (outs.length === 1 && lower[0].replace(/[^a-z0-9]+/g, " ").trim() === flatTitle)) shape = { kind: "yesno" };
  else {
    const dated = outs.map((o) => ({ o, d: readDeadline(canon(o.label), hint) }));
    if (dated.every((x) => x.d.deadline && x.d.rest.replace(/[^a-z0-9]+/gi, "").length <= 2)) shape = { kind: "dates", rows: dated.map((x) => ({ id: x.o.id, label: x.o.label, deadline: x.d.deadline as Deadline })) };
    else if (outs.every((o) => /\d/.test(o.label))) {
      shape = { kind: "levels", rows: outs.map((o) => {
        const f = features(`x ${canon(o.label)}`);
        return { id: o.id, label: o.label, nums: f.nums, dir: dirOf(o.label, f.dir) };
      }) };
    } else if (outs.every((o) => !/^\s*(yes|no)\s*$/i.test(o.label))) shape = { kind: "named", labels: outs.map((o) => ({ id: o.id, label: o.label, words: labelWords(o.label) })) };
  }
  // The year the event is about when its title names none: the one in the exchange's own bracket, else its closing year.
  const subYear = /\b(20\d\d)\b/.exec(canon(sub))?.[1];
  const year = subYear ? Number(subYear) : hint == null ? null : new Date(hint - 15 * DAY).getUTCFullYear();
  // "When will X happen?" over a ladder of dates is "X by this date?".
  if (shape.kind === "dates") sig.hard.delete("when");
  return { sig, shape, year, bareTitle: bare };
}

/** A market's signature. A closing bracket that only talks about how the market resolves is not part of the question. */
export const marketSig = (m: CrowdMarket) => sigOf(m.question.replace(/\s*\(([^()]*)\)\s*$/, (all, inner: string) => (/resolv|n\/a|see description|add (?:answers|responses)|polymarket|kalshi|mirror|read description/i.test(inner) ? " " : all)), msOf(m.closesAt));

/** The least share of words two wordings must have in common to be called a close proxy when their words differ. */
export const PROXY_MIN = 0.75;

const same = (why: string, pairs: CrowdPair[], chance: number | null): CrowdMatch => ({ relation: "same", why: `Same question: ${why}`, pairs, chance, closeness: 1 });

/**
 * This market against this event. Null when it is neither the same question nor a close proxy. A multiple-choice
 * market whose answers are not loaded returns `needsAnswers` when its wording agrees, so the caller can read them.
 */
export function matchCrowd(e: CrowdEvent, m: CrowdMarket, es: EventSig = eventSig(e), ms: Sig = marketSig(m)): CrowdMatch | null {
  const ours = es.sig;
  // "Which party will win the Missouri governor election?" over outcomes that ARE parties is the event's own question.
  if (es.shape.kind === "named" && ms.hard.has("party") && !ours.hard.has("party") && es.shape.labels.every((l) => [...l.words].every((w) => PARTY_WORDS.has(w)))) ms = { ...ms, hard: new Set([...ms.hard].filter((w) => w !== "party")) };
  if (ours.hard.size < 2 || ms.hard.size < 2) return null;
  let anyShared = false;
  for (const w of ms.hard) if (ours.hard.has(w)) { anyShared = true; break; }
  if (!anyShared) return null;
  const whole = differs(ours, ms, es.year);
  const binary = m.type === "binary" && m.chance != null;
  const noDates = (s: Sig): Sig => ({ ...s, deadline: null, ambiguous: false });

  // ---- yes/no event
  if (es.shape.kind === "yesno" || (es.shape.kind === "other" && e.outcomes.length <= 1)) {
    if (!binary) return null;
    if (noGap(whole)) {
      const o = e.outcomes.find((x) => /^yes$/i.test(x.label.trim())) ?? e.outcomes[0];
      return same("a yes/no market with the same words, figures and deadline", o ? [{ outcomeId: o.id, label: o.label, theirs: "Yes", chance: m.chance as number }] : [], m.chance);
    }
    return proxy(ours, ms, whole, m);
  }

  // ---- a deadline ladder: the title is the question, each outcome its deadline
  if (es.shape.kind === "dates") {
    const rows = es.shape.rows;
    const theirs0 = noDates(ms);
    if (theirs0.hard.has("when")) theirs0.hard = new Set([...theirs0.hard].filter((w) => w !== "when"));
    const base = differs(noDates(ours), theirs0, es.year);
    const baseSame = base.hardSame && !base.wording && !base.figure && !base.year;
    if (m.type === "multi") {
      if (!baseSame) return null;
      if (!m.answers) return { relation: "same", why: "", pairs: [], chance: null, closeness: 1, needsAnswers: true };
      const hint = msOf(m.closesAt);
      const pairs: CrowdPair[] = [];
      for (const a of m.answers) {
        const d = readDeadline(canon(a.text), hint);
        if (!d.deadline || d.ambiguous || d.rest.replace(/[^a-z0-9]+/gi, "").length > 2) continue;
        const hit = rows.filter((r) => r.deadline.kind === d.deadline!.kind && Math.abs(r.deadline.end - d.deadline!.end) <= 1);
        if (hit.length === 1 && !pairs.some((p) => p.outcomeId === hit[0].id)) pairs.push({ outcomeId: hit[0].id, label: hit[0].label, theirs: a.text, chance: a.chance });
      }
      // A multiple-choice market over dates gives each date its own share ("in 2027"), while this bet's outcomes are
      // cumulative ("before 2028"): the answers are only the same bet when the market says "by" or "before" itself.
      const cumulative = m.answers.filter((a) => /\b(before|by)\b/i.test(a.text)).length * 2 >= m.answers.length;
      if (pairs.length && cumulative) return same("a multiple-choice market on the same question, paired deadline by deadline", pairs, null);
      return proxyText(1, "a multiple-choice market on when it happens, not a yes/no by one date", m);
    }
    if (!binary) return null;
    if (!baseSame) {
      // The words differ: judged without the event's own backstop date, against the ladder's nearest deadline.
      if (ms.deadline) {
        const gapDays = Math.min(...rows.map((r) => Math.abs(r.deadline.end - ms.deadline!.end)));
        if (gapDays > 400) return null;
        return proxy(noDates(ours), theirs0, { ...base, deadline: gapDays > 1 || ms.ambiguous ? `its date is ${sayDeadline(ms.deadline)}` : null }, m);
      }
      return proxy(noDates(ours), theirs0, { ...base, deadline: "no deadline stated there" }, m);
    }
    if (ms.deadline && !ms.ambiguous) {
      const hit = rows.filter((r) => r.deadline.kind === ms.deadline!.kind && Math.abs(r.deadline.end - ms.deadline!.end) <= 1);
      if (hit.length === 1) return same(`a yes/no market with the deadline "${hit[0].label}"`, [{ outcomeId: hit[0].id, label: hit[0].label, theirs: "Yes", chance: m.chance as number }], m.chance);
      const near = [...rows].sort((x, y) => Math.abs(x.deadline.end - ms.deadline!.end) - Math.abs(y.deadline.end - ms.deadline!.end))[0];
      if (Math.abs(near.deadline.end - ms.deadline.end) > 400) return null;
      return proxyText(1, `a different deadline (${sayDeadline(ms.deadline)} there; the nearest here is "${near.label}")`, m);
    }
    if (ms.deadline && Math.min(...rows.map((r) => Math.abs(r.deadline.end - ms.deadline!.end))) > 400) return null;
    return proxyText(1, ms.ambiguous ? `a deadline that can be read two ways ("${ms.deadline?.text ?? ""}")` : "no deadline stated there", m);
  }

  // ---- a threshold ladder: the title is the question, each outcome a level
  if (es.shape.kind === "levels") {
    const rows = es.shape.rows;
    if (m.type === "multi") {
      if (!noGap(whole)) return null;
      if (!m.answers) return { relation: "same", why: "", pairs: [], chance: null, closeness: 1, needsAnswers: true };
      const pairs: CrowdPair[] = [];
      for (const a of m.answers) {
        const f = features(`x ${canon(a.text)}`);
        const d = dirOf(a.text, f.dir);
        const hit = rows.filter((r) => (r.nums.size > 0 && sameSet(r.nums, f.nums) && r.dir === d) || labelsAgree(r.label, a.text));
        if (hit.length === 1 && !pairs.some((p) => p.outcomeId === hit[0].id)) pairs.push({ outcomeId: hit[0].id, label: hit[0].label, theirs: a.text, chance: a.chance });
      }
      if (pairs.length) return same("a multiple-choice market on the same question, paired level by level", pairs, null);
      return proxyText(1, "a multiple-choice market on the same question whose answers are not this bet's own levels", m);
    }
    if (!binary) return null;
    if (!whole.hardSame || whole.wording || whole.year || whole.deadline) return proxy(ours, ms, whole, m);
    const extraNums = new Set(minus(ms.nums, ours.nums));
    const hit = rows.filter((r) => r.nums.size > 0 && sameSet(r.nums, extraNums) && r.dir === ms.dir && r.dir != null);
    if (hit.length === 1) return same(`a yes/no market at the level "${hit[0].label}"`, [{ outcomeId: hit[0].id, label: hit[0].label, theirs: "Yes", chance: m.chance as number }], m.chance);
    return extraNums.size ? proxyText(1, `a different level (${[...extraNums].join(", ")} there)`, m) : null;
  }

  // ---- named choices
  if (es.shape.kind === "named") {
    const labels = es.shape.labels;
    if (m.type === "multi") {
      // A multiple-choice market is a question about a SET: a word of difference ("who will run" for "who will be
      // nominated") is another set. Only a later or earlier deadline on the same words is a proxy.
      if (!noGap(whole)) return whole.hardSame && !whole.wording && !whole.figure && !whole.year && whole.deadline && ours.deadline && ms.deadline && !whole.far ? proxyText(1, gapText(whole), m) : null;
      if (!m.answers) return { relation: "same", why: "", pairs: [], chance: null, closeness: 1, needsAnswers: true };
      const pairs: CrowdPair[] = [];
      for (const l of labels) {
        const hits = m.answers.filter((a) => labelsAgree(l.label, a.text));
        if (hits.length !== 1) continue;
        if (labels.filter((x) => labelsAgree(x.label, hits[0].text)).length !== 1) continue;
        pairs.push({ outcomeId: l.id, label: l.label, theirs: hits[0].text, chance: hits[0].chance });
      }
      if (!pairs.length) return proxyText(1, "the same wording, but none of its answers could be paired with this bet's outcomes by name", m);
      return same("a multiple-choice market on the same question, paired answer by answer by name", pairs, null);
    }
    if (!binary) return null;
    // A yes/no market that names one of the outcomes: by its full name, or by one word that only that outcome has.
    const extra = minus(ms.hard, ours.hard);
    const counts = new Map<string, number>();
    for (const l of labels) for (const w of l.words) counts.set(w, (counts.get(w) ?? 0) + 1);
    const named = labels.filter((l) => {
      const own = [...l.words].filter((w) => !ours.hard.has(w));
      if (!own.length) return false;
      const there = own.filter((w) => ms.hard.has(w));
      if (there.length === own.length) return true;
      // Every word the market adds is this outcome's, and one of them is this outcome's alone and long enough to be a name.
      if (!(extra.length > 0 && extra.every((w) => l.words.has(w)))) return false;
      // ... or two of its words together, when no other outcome has both ("Pope Leo" for "Pope Leo XIV").
      return extra.some((w) => w.length >= 5 && counts.get(w) === 1) || (extra.length >= 2 && labels.filter((x) => extra.every((w) => x.words.has(w))).length === 1);
    });
    if (named.length === 1) {
      const d = differs(ours, ms, es.year, named[0].words);
      if (noGap(d)) return same(`a yes/no market that names the outcome "${named[0].label}"`, [{ outcomeId: named[0].id, label: named[0].label, theirs: "Yes", chance: m.chance as number }], m.chance);
      const p = d.hardSame && !d.wording ? proxy(ours, ms, d, m, true) : null;
      return p ? { ...p, why: p.why.replace("not the same bet: ", `not the same bet: about "${named[0].label}", but `) } : null;
    }
    // A yes/no market about something that is not one of this bet's outcomes says little about them.
    return null;
  }
  return proxy(ours, ms, whole, m);
}

const PARTY_WORDS = new Set(["democrat", "republican", "independent", "libertarian", "green", "labour", "labor", "conservative", "liberal", "other"]);

/** A proxy must share a NAME with the event (a person, body, place or product), not only common words. */
function sharesName(ours: Sig, theirs: Sig): boolean {
  for (const n of ours.names) if (theirs.hard.has(n)) return true;
  return false;
}
function proxyText(closeness: number, gap: string, m: CrowdMarket): CrowdMatch {
  return { relation: "proxy", why: `Close proxy, not the same bet: ${gap}`, pairs: [], chance: m.type === "binary" ? m.chance : null, closeness };
}
/**
 * A close proxy: the same words with ONE stated difference of date, year or figure; or words that differ on one side
 * only (a narrower, broader or opposite question) with three quarters of them shared and nothing else different but
 * the deadline. Two-sided wording differences, far-apart dates and other events' months are never a proxy.
 */
function proxy(ours: Sig, theirs: Sig, g: Gap, m: CrowdMarket, named = false): CrowdMatch | null {
  if (noGap(g) || g.far || g.shared < 2) return null;
  if (!named && !sharesName(ours, theirs)) return null;
  const kinds = [g.year, g.figure, g.deadline].filter(Boolean).length;
  if (g.hardSame && !g.wording) return kinds <= (g.figure ? 1 : 2) ? proxyText(1, gapText(g), m) : null;
  if (!g.oneSided || g.closeness < PROXY_MIN || g.figure || g.year) return null;
  if (/"(?:[^"]*, )?(?:how|when)(?:, [^"]*)?"/.test(g.wording ?? "")) return null;
  return proxyText(g.closeness, gapText(g), m);
}
