// Where the market is wrong, and where it has been: the arithmetic behind the board on the exchange tabs, kept apart
// from the database and the exchanges so it can be tested.
//
// Two kinds of "wrong" are kept strictly apart here. PROVABLE: two or more prices on one exchange that cannot all be
// right, so that buying a set of them pays more than it costs whatever happens (nested deadlines, thresholds that go
// the wrong way, a one-winner field priced under a dollar). DISAGREEMENT: an outside market says a different chance;
// that is unproven, and the forward record is what says whether a source has ever been right to disagree.
// Nothing here forecasts anything, and the registered arithmetic (gap-math.ts, outside-ledger.ts) is only called.
import { notLockIn, type PairCheck } from "./pair-check.ts";
import { easierOf, kalshiRateOf, rungOf, type Rung } from "./bets.ts";
import { cashEarned, walkPair, type Level, type Walk } from "./gap-math.ts";
import { feeAt, NEEDED_BLOCKS } from "./outside-ledger.ts";
import type { OutsideGap, OutsideSource } from "./outside-record.ts";

/** One stored bet, as the related-question checks read it. Prices are for "yes", 0 to 1. */
export type StoredBet = { venue: string; id: string; eventId: string; event: string; outcome: string; exclusive: boolean; bid: number | null; ask: number | null; closesAt: string | null; url: string };

const DAY_MS = 86400000;
/** A contradiction smaller than this at the top of the book is rounding, not money. The ladder check uses the same. */
export const MIN_GAP = 0.004;

const twoSided = (b: StoredBet) => b.bid != null && b.ask != null && b.bid > 0 && b.ask < 1 && b.ask >= b.bid;

/** Lower case, accents and punctuation out, single spaces: two texts that differ only in these are the same words. */
export const words = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9#]+/g, " ")
    .trim();

// ------------------------------------------------------------------ (a) nested deadlines

const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
/** A month and day (year optional), a month and year, "end of" a year, or a bare year. Seven capture groups. */
const DATE = `(?:${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?!\\d)|${MON},?\\s+(\\d{4})(?!\\d)|(?:the\\s+)?end\\s+of\\s+(\\d{4})(?!\\d)|(\\d{4})(?![\\d.,%])(?!\\s+[a-z]))`;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** A question with the date left as a blank, the way Polymarket lists "X by...?" with the dates as its outcomes. */
const BLANK = /\b(by|before)\s*(?:\.{2,}|…|_{2,})/i;

/**
 * Words that make a deadline question about a state on the day rather than a thing that happens once ("Will X still be
 * CEO by June?", "Will the rate be above 4% by March?"): such a question can be "yes" in March and "no" in June, so an
 * earlier date proves nothing about a later one, and the question is never paired.
 */
export const STATE = /\b(remain|remains|stay|stays|still|continue|continues|keep|keeps|retain|retains)\b|\b(be|is|are)\s+(?:[\w$.,%'-]+\s+){0,4}?(above|below|over|under|higher|lower|ahead|leading|in the lead|the largest|the biggest|the top|top|#1|number one|at least|at most|more than|less than|between)\b/i;

export type DatePhrase = { at: number; kind: "md" | "my" | "ey" | "y" };

/**
 * Reads one date phrase's capture groups as a moment (midnight UTC of that day). A month and day with no year takes the
 * year that puts it nearest the bet's own closing date, which is how exchanges list them ("December 31" on a bet that
 * closes on 2026-12-31). With no year and no closing date there is no date. A day that does not exist gives null.
 */
function dateOf(g: Array<string | undefined>, closesAt: string | null): DatePhrase | null {
  const month = (s: string | undefined) => (s ? MONTHS.indexOf(s.toLowerCase().slice(0, 3)) : -1);
  const okYear = (y: number) => y >= 2020 && y <= 2100;
  if (g[0]) {
    const m = month(g[0]);
    const d = Number(g[1]);
    let y = g[2] ? Number(g[2]) : NaN;
    if (!g[2]) {
      const c = closesAt ? Date.parse(closesAt) : NaN;
      if (!Number.isFinite(c)) return null;
      y = new Date(c).getUTCFullYear();
      const t = Date.UTC(y, m, d);
      if (t > c + 45 * DAY_MS) y -= 1;
      else if (t < c - 320 * DAY_MS) y += 1;
    }
    if (m < 0 || !okYear(y)) return null;
    const at = Date.UTC(y, m, d);
    if (new Date(at).getUTCDate() !== d) return null;
    return { at, kind: "md" };
  }
  if (g[3]) {
    const m = month(g[3]);
    const y = Number(g[4]);
    return m >= 0 && okYear(y) ? { at: Date.UTC(y, m + 1, 0), kind: "my" } : null;
  }
  if (g[5]) return okYear(Number(g[5])) ? { at: Date.UTC(Number(g[5]), 11, 31), kind: "ey" } : null;
  if (g[6]) return okYear(Number(g[6])) ? { at: Date.UTC(Number(g[6]), 0, 1), kind: "y" } : null;
  return null;
}

export type Deadline = { at: number; day: string; key: string };

/**
 * The deadline a bet asks about, and a key that is equal only for bets that are word for word the same question apart
 * from that date. Two shapes are read:
 * - a question with a blank ("Jensen Huang out as NVIDIA CEO by...?") whose outcome is the date ("March 31, 2027");
 * - a question or outcome that says "by" or "before" a date, once (or several times, all the same date).
 * The word ("by" or "before") and the way the date is written stay in the key, so "by 2027" is never set against
 * "before 2027" or against "by March 31, 2027". A one-winner field is never read: there, each outcome's chance
 * depends on the others ("the next leader out before 2027"), and an earlier date need not imply a later one.
 */
export function deadlineOf(bet: StoredBet): Deadline | null {
  if (bet.exclusive || STATE.test(`${bet.event} ${bet.outcome}`)) return null;
  const label = bet.outcome.trim();
  const day = (at: number) => new Date(at).toISOString().slice(0, 10);
  const blank = bet.event.match(BLANK);
  if (blank) {
    const whole = label.match(new RegExp(`^(?:(?:by|before)\\s+)?${DATE}$`, "i"));
    if (!whole) return null;
    const date = dateOf(whole.slice(1), bet.closesAt);
    return date ? { at: date.at, day: day(date.at), key: `${bet.venue}|${words(bet.event)}|${blank[1].toLowerCase()}|${date.kind}` } : null;
  }
  const text = words(label) === words(bet.event) ? bet.event : `${bet.event} || ${label}`;
  const found: Array<{ word: string; date: DatePhrase }> = [];
  const replaced = text.replace(new RegExp(`\\b(by|before)\\s+(?:the\\s+)?${DATE}`, "gi"), (...m: unknown[]) => {
    const date = dateOf((m as Array<string | undefined>).slice(2, 9), bet.closesAt);
    if (!date) return String(m[0]);
    found.push({ word: String(m[1]).toLowerCase(), date });
    return ` ${String(m[1]).toLowerCase()} #${date.kind} `;
  });
  if (!found.length || found.some((f) => f.date.at !== found[0].date.at || f.date.kind !== found[0].date.kind)) return null;
  return { at: found[0].date.at, day: day(found[0].date.at), key: `${bet.venue}|${words(replaced)}` };
}

/** One side of a contradiction: the bet, and the price it is bought at ("yes" at the ask, "no" at one dollar less the bid). */
export type PairSide = { id: string; event: string; label: string; price: number; url: string; closesAt: string | null };
export type PairCandidate = {
  kind: "deadline" | "threshold";
  venue: string;
  /** Bought "yes" on: the later deadline, or the easier threshold. It comes true whenever the other one does. */
  yes: PairSide;
  /** Bought "no" on: the earlier deadline, or the harder threshold. */
  no: PairSide;
  /** The stored "yes" bid of the harder one less the stored ask of the easier one: what one pair locks in before fees. */
  gap: number;
  /** The later of the two closing dates: money is tied up until then. */
  closesAt: string | null;
};

const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : Date.parse(a) >= Date.parse(b) ? a : b);

function pairOf(kind: PairCandidate["kind"], easy: StoredBet, hard: StoredBet): PairCandidate {
  return {
    kind,
    venue: easy.venue,
    yes: { id: easy.id, event: easy.event, label: easy.outcome, price: easy.ask as number, url: easy.url, closesAt: easy.closesAt },
    no: { id: hard.id, event: hard.event, label: hard.outcome, price: 1 - (hard.bid as number), url: hard.url, closesAt: hard.closesAt },
    gap: (hard.bid as number) - (easy.ask as number),
    closesAt: later(easy.closesAt, hard.closesAt),
  };
}

/** The widest contradiction in each group of bets that differ only in one figure; the others in a group are the same mistake seen again. */
function widest(groups: Map<string, StoredBet[]>, order: (a: StoredBet, b: StoredBet) => { easy: StoredBet; hard: StoredBet } | null, kind: PairCandidate["kind"]): { pairs: PairCandidate[]; groups: number } {
  const pairs: PairCandidate[] = [];
  let looked = 0;
  for (const list of groups.values()) {
    if (list.length < 2 || list.length > 200) continue;
    looked += 1;
    let worst: PairCandidate | null = null;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const o = order(list[i], list[j]);
        if (!o) continue;
        const gap = (o.hard.bid as number) - (o.easy.ask as number);
        if (gap > MIN_GAP && (!worst || gap > worst.gap)) worst = pairOf(kind, o.easy, o.hard);
      }
    }
    if (worst) pairs.push(worst);
  }
  return { pairs: pairs.sort((a, b) => b.gap - a.gap), groups: looked };
}

/**
 * "X by March" can never be likelier than "X by June" when the two questions are otherwise the same words: if it
 * happens by March it has happened by June. Where "yes" on the later date can be bought for less than "yes" on the
 * earlier one can be sold for, buying "yes" on the later and "no" on the earlier pays at least a dollar (two if it
 * happens in between) for less than a dollar. Pairs the ladder check already reads (two "By <date>" outcomes of one
 * question) are left to it.
 */
export function findDeadlinePairs(rows: StoredBet[]): { pairs: PairCandidate[]; groups: number } {
  const groups = new Map<string, Array<StoredBet & { deadline: Deadline }>>();
  for (const row of rows) {
    if (!twoSided(row)) continue;
    const deadline = deadlineOf(row);
    if (!deadline) continue;
    const list = groups.get(deadline.key) ?? [];
    list.push({ ...row, deadline });
    groups.set(deadline.key, list);
  }
  const ladderReads = (a: StoredBet, b: StoredBet) => a.eventId === b.eventId && rungOf(a.outcome)?.kind === "by" && rungOf(b.outcome)?.kind === "by";
  return widest(groups as Map<string, StoredBet[]>, (a, b) => {
    const x = a as StoredBet & { deadline: Deadline };
    const y = b as StoredBet & { deadline: Deadline };
    if (x.deadline.day === y.deadline.day || x.id === y.id || ladderReads(a, b)) return null;
    return x.deadline.at > y.deadline.at ? { easy: x, hard: y } : { easy: y, hard: x };
  }, "deadline");
}

// ------------------------------------------------------------------ (b) thresholds the ladder check does not read

const UNITS: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mm: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, trillion: 1e12 };
const SUFFIX = /^\$?(-?[\d,]*\.?\d+)\s*(k|m|mm|b|bn|t|thousand|million|billion|trillion)?\s*(%|percent|degrees|°f?|points?|pts|[a-z]{0,12})?\s+or\s+(below|less|fewer|lower|under|more|greater|above|higher|over)$/i;

/**
 * Thresholds written with the direction after the figure that the ladder check (rungOf in bets.ts) does not read:
 * "3% or below", "40 or fewer", "250 points or more", "$100k or greater". A label rungOf already reads gives null
 * here, so no pair is ever checked twice.
 */
export function suffixRungOf(label: string): Rung | null {
  const s = label.trim();
  if (rungOf(s)) return null;
  if ((s.match(/\d[\d,]*\.?\d*/g) ?? []).length !== 1) return null;
  const m = s.match(SUFFIX);
  if (!m) return null;
  const at = Number(m[1].replace(/,/g, "")) * (UNITS[(m[2] ?? "").toLowerCase()] ?? 1);
  if (!Number.isFinite(at)) return null;
  const down = /^(below|less|fewer|lower|under)$/i.test(m[4]);
  return { kind: down ? "down" : "up", at, shape: `${(m[3] ?? "").toLowerCase()}|or ${m[4].toLowerCase()}` };
}

/**
 * On one question's ladder the easier threshold happens whenever the harder one does, so it can never be cheaper.
 * Same arithmetic as the ladder check, for the rungs it cannot read.
 */
export function findThresholdPairs(rows: StoredBet[]): { pairs: PairCandidate[]; groups: number } {
  const groups = new Map<string, Array<StoredBet & { rung: Rung }>>();
  for (const row of rows) {
    if (row.exclusive || !twoSided(row)) continue;
    const rung = suffixRungOf(row.outcome);
    if (!rung) continue;
    const key = `${row.venue}|${row.eventId}|${rung.kind}|${rung.shape}`;
    const list = groups.get(key) ?? [];
    list.push({ ...row, rung });
    groups.set(key, list);
  }
  return widest(groups as Map<string, StoredBet[]>, (a, b) => {
    const o = easierOf((a as StoredBet & { rung: Rung }).rung, (b as StoredBet & { rung: Rung }).rung);
    if (!o) return null;
    return o.easy === (a as StoredBet & { rung: Rung }).rung ? { easy: a, hard: b } : { easy: b, hard: a };
  }, "threshold");
}

// ------------------------------------------------------------------ (c) one-winner fields priced under a dollar

/**
 * Labels that MAY stand for everyone not named. A label proves nothing: any of them can also be a name. On 2026-12-30 a
 * film called "Nobody" was read as one, and ten titles nobody expected to win were shown as a set that "locks in $54.36
 * on $16.64". So this only picks which fields are worth asking the exchange about; restStated below decides.
 */
export const CATCH_ALL = /^(other|others|any other\b.*|another (candidate|person|team|player|country|company|party)|someone else|anyone else|the field|field|none of the above|none of these|not listed)$/i;

const REST_RULE = /\bnot (?:explicitly |individually |separately |otherwise )?(?:listed|named)\b|\bother than (?:those|any of (?:those|the)|the)\b[^.;]{0,60}\b(?:listed|named|above)\b|\bnone of the\b[^.;]{0,40}\b(?:listed|named|above)\b/i;
/**
 * Whether the exchange itself says this outcome wins when none of the named ones does (kpm2). Polymarket flags it
 * (negRiskOther). Kalshi has no such flag, so its rules must say so in one sentence that resolves to Yes. Real sets
 * whose rules word it another way are lost on purpose.
 */
export function restStated(venue: string, m: Record<string, unknown>): boolean {
  if (venue === "polymarket") return m.negRiskOther === true;
  const text = [m.rules_primary, m.rules_secondary].filter((x): x is string => typeof x === "string").join(". ");
  return text.split(/[.;]\s/).some((line) => REST_RULE.test(line) && /\bresolves? (?:to )?["“]?yes\b/i.test(line) && !/\bresolves? (?:to )?["“]?no\b/i.test(line));
}

/** One outcome as its exchange lists it: its label and its own first rule. */
export type NamedOutcome = { id: string; label: string; rule: string };
const oneSpace = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
const groupName = (s: string) => oneSpace(s).replace(/^the /, "").replace(/ conference$/, "");
const THEN_YES = String.raw`,? then (?:the|this) market resolves to ["“]?yes["”]?\.?$`;
const OUTSIDE = new RegExp(String.raw`^if any (?:[\w'.-]+ ){0,4}team outside (?:of )?(.+?) (wins .+?)${THEN_YES}`, "i");
const OTHER_CONFERENCE = new RegExp(String.raw`^if an independent or (?:a|any) team from any conference other than (.+?) (wins .+?)${THEN_YES}`, "i");
const NONE_NAMED = new RegExp(String.raw`^if none of the [a-z]+(?: [a-z]+)? named in this event (?:is|are) (.+?)${THEN_YES}`, "i");
/**
 * kpm3-b: three more ways Kalshi says an outcome wins when none of the others does, read on 2026-12-30: "any team outside
 * the A, B and C wins", "an Independent or a team from any conference other than A, B and C wins" (without "an
 * Independent" a team of no conference is left out, so that is refused), and "none of the officials named in this event
 * is ...". The sentence proves nothing alone: every group it names must be an outcome of the set, and for the last one
 * every other outcome the exchange lists; and each of those must be settled by the very same words (the same title won,
 * the same act by the same date), or a winner could fall between them. Pure.
 */
export function restCovers(rest: NamedOutcome, listed: readonly NamedOutcome[], ours: readonly string[]): boolean {
  return restGaps(rest, listed, ours)?.length === 0;
}

/**
 * Why restCovers refuses (kpm4): null when the sentence is none of the three wordings; else what is missing, by name: an
 * outcome not in the set, one whose own rule is not at hand (the store keeps rules only of outcomes traded in the last
 * day), or one settled on other words. An empty list is the only acceptance. Pure.
 */
export function restGaps(rest: NamedOutcome, listed: readonly NamedOutcome[], ours: readonly string[]): string[] | null {
  const text = oneSpace(rest.rule);
  const others = listed.filter((o) => o.id !== rest.id);
  const inSet = new Set(ours);
  if (!inSet.has(rest.id) || !others.length) return ["the set itself"];
  const same = (o: NamedOutcome, clause: string) => {
    const said = oneSpace(o.rule);
    const at = said.indexOf(clause);
    const before = at < 0 ? "" : said.slice(0, at);
    // It says so of the outcome itself, and says it happens: "if Alice is not ..." is the opposite.
    if (!before.includes(groupName(o.label)) || /\b(?:not|no|nobody|none|never|neither|unless|except|excluding|outside|other than|without)\b/.test(before)) return false;
    // The clause ends where the sentence does: the same words with a condition after them are another bet.
    return /^,? then (?:the|this) market resolves to ["“]?yes/.test(said.slice(at + clause.length));
  };
  const none = NONE_NAMED.exec(text);
  const lacks = (o: NamedOutcome, clause: string): string[] =>
    !inSet.has(o.id) ? [`${o.label}: not in the set`] : same(o, clause) ? [] : [`${o.label}: ${o.rule.trim() ? "settles on other words" : "no rule stored"}`];
  if (none) return others.flatMap((o) => lacks(o, none[1]));
  const m = OUTSIDE.exec(text) ?? OTHER_CONFERENCE.exec(text);
  if (!m) return null;
  const named = m[1].split(/,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+/).map(groupName);
  return named.flatMap((n) => {
    const hits = others.filter((o) => n !== "" && groupName(o.label) === n).map((o) => lacks(o, m[2]));
    return hits.some((h) => !h.length) ? [] : (hits[0] ?? [`${n || "a group with no name"}: not an outcome of the set`]);
  });
}

/** `feeRate`: a Kalshi outcome's series rate when stored (dataaudit3 item 5); 0.07 when null. */
export type FieldRow = { venue: string; eventId: string; event: string; url: string; closesAt: string | null; outcomes: Array<{ id: string; label: string; ask: number | null; feeRate?: number | null }> };
export type FieldCandidate = FieldRow & { asks: number; fees: number; net: number; exhaustive: boolean };

/**
 * One-winner questions whose "yes" asks add to less than a dollar after the fees: buying one "yes" of every outcome
 * costs under a dollar and pays a dollar when one of them wins. That is only certain when one of them must win, so a
 * field is asked about only when it lists a catch-all ("Other", "Someone else"), and shown only when the exchange says
 * that outcome covers every winner not named (restStated); without one, a winner nobody listed loses every leg, and the field is set aside, counted but not shown as money. The stored fee rates are
 * Kalshi's standard seven cents and Polymarket's none; the live check uses each market's own.
 * (The reverse, betting against every outcome when the bids add to more than a dollar, is the existing field check.)
 */
export function findFieldYes(fields: FieldRow[]): { found: FieldCandidate[]; setAside: number; looked: number } {
  const found: FieldCandidate[] = [];
  let setAside = 0;
  let looked = 0;
  for (const f of fields) {
    if (f.outcomes.length < 2 || /\bvs\.?(\s|$)/i.test(f.event)) continue;
    looked += 1;
    if (f.outcomes.some((o) => o.ask == null || !(o.ask > 0 && o.ask < 1))) continue;
    const asks = f.outcomes.reduce((s, o) => s + (o.ask as number), 0);
    const fees = f.venue === "kalshi" ? f.outcomes.reduce((s, o) => s + kalshiRateOf(o.feeRate) * (o.ask as number) * (1 - (o.ask as number)), 0) : 0;
    const net = 1 - asks - fees;
    if (!(net > MIN_GAP)) continue;
    const exhaustive = f.outcomes.some((o) => CATCH_ALL.test(o.label.trim()));
    if (!exhaustive) {
      setAside += 1;
      continue;
    }
    found.push({ ...f, asks, fees, net, exhaustive });
  }
  return { found: found.sort((a, b) => b.net - a.net), setAside, looked };
}

/**
 * What the exchange's own answer says of one outcome (kpm2). "no": its final result is stored and is No, the only thing
 * that means it cannot win. "yes": it has won. "open": trading now. Anything else, closed and waiting, paused, disputed,
 * not open yet, or a word not seen before, "could" still win.
 */
export type OutcomeState = "open" | "no" | "yes" | "could";
export function outcomeState(venue: string, m: Record<string, unknown>): OutcomeState {
  if (venue === "kalshi") {
    const status = String(m.status ?? "").toLowerCase();
    if (status === "active" || status === "open") return "open";
    const result = String(m.result ?? "").toLowerCase();
    if (result === "yes") return "yes";
    return result === "no" && /^(determined|finalized|settled)$/.test(status) ? "no" : "could";
  }
  if (m.closed !== true) return m.active === false ? "could" : "open";
  let p: unknown = m.outcomePrices;
  try {
    if (typeof p === "string") p = JSON.parse(p);
  } catch {
    p = null;
  }
  // Polymarket gives a settled market's result as its two final prices, exactly 1 and 0.
  const [yes, no] = Array.isArray(p) ? p.map((x) => (x == null || x === "" ? NaN : Number(x))) : [NaN, NaN];
  return yes === 1 && no === 0 ? "yes" : yes === 0 && no === 1 ? "no" : "could";
}

/**
 * Whether a field's stored outcomes are all of the outcomes that could still win, each trading now, as the exchange
 * lists the question. The stored list leaves out outcomes with no quote and no trade, and Polymarket keeps unnamed
 * placeholder outcomes that are not open yet; a winner among those would lose every leg of the set. A question the
 * exchange says can gain new outcomes later ("open-ended": Polymarket's augmented fields, whose "Other" shrinks as names
 * are added) is never certain either. Only "complete" fields are shown as money. Until kpm2 a Kalshi outcome that was
 * closed and waiting for its result counted as one that could not win.
 */
export function fieldComplete(ours: string[], live: Array<{ id: string; state: OutcomeState; /** restStated: the exchange says it wins when no named one does. */ rest?: boolean }> | null, openEnded: boolean): "complete" | "missing" | "open-ended" | "decided" | "no catch-all" | "unknown" {
  if (!live || !live.length) return "unknown";
  if (openEnded) return "open-ended";
  if (live.some((m) => m.state === "yes")) return "decided";
  const have = new Set(ours);
  if (live.some((m) => m.state !== "no" && !have.has(m.id))) return "missing";
  const open = new Set(live.filter((m) => m.state === "open").map((m) => m.id));
  if (!ours.every((id) => open.has(id))) return "missing";
  return live.some((m) => m.rest === true && have.has(m.id)) ? "complete" : "no catch-all";
}

/** The rule a kept "one Yes of every outcome" set was made by. A copy kept before it carries no number and is not shown. */
export const FIELD_RULE = 2;
/** The age past which a kept set is not shown as one that can be bought: the verdicts' own limit (VERDICT_RULE.maxQuoteAgeMin). */
export const SET_SHOWN_MIN = 45;
/** Whether a kept set still proves what it says: every kind but the field one is arithmetic on two nested or opposite bets. */
export const setProven = (s: { kind: string; title: string; rule?: number | null }): boolean =>
  s.kind !== "field-yes" || (s.rule === FIELD_RULE && !fieldMayEndWithNoWinner(s.title));
/** Whether its check is recent enough to act on; a time that cannot be read is not. */
export const setFresh = (checkedAt: string | null | undefined, now: number): boolean => {
  const text = String(checkedAt ?? "").trim();
  const age = now - Date.parse(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text) ? `${text.replace(" ", "T")}Z` : text);
  return Number.isFinite(age) && age <= SET_SHOWN_MIN * 60_000;
};

/** One "yes" leg of a field as asked of the exchange now: its best ask, the shares standing there, and the market's fee rate. */
export type FieldLeg = { ask: number; size: number | null; rate: number; roundUp: boolean };
export type FieldSet = { sets: number | null; costPerSet: number; outlay: number; profit: number };

/**
 * What buying one "yes" of every outcome locks in at the best asks. The number of sets is the smallest size standing
 * at any of them; Kalshi rounds each order's fee up to the cent, which is applied to the order for that many sets.
 * With a size missing the figures are for one set, and `sets` is null.
 */
export function fieldYesSet(legs: FieldLeg[]): FieldSet | null {
  if (!legs.length || legs.some((l) => !(l.ask > 0 && l.ask < 1))) return null;
  const costPerSet = legs.reduce((s, l) => s + l.ask + l.rate * l.ask * (1 - l.ask), 0);
  const sizes = legs.map((l) => l.size);
  const sets = sizes.every((x) => x != null && x >= 1) ? Math.floor(Math.min(...(sizes as number[]))) : null;
  const n = sets ?? 1;
  const fee = (l: FieldLeg) => {
    const raw = l.rate * l.ask * (1 - l.ask) * n;
    return l.roundUp ? Math.ceil(raw * 100 - 1e-9) / 100 : raw;
  };
  const outlay = legs.reduce((s, l) => s + l.ask * n + fee(l), 0);
  return { sets, costPerSet, outlay, profit: n - outlay };
}

// ------------------------------------------------------------------ the rows of part 1

export type LockedLeg = { side: "yes" | "no"; label: string; event: string; price: number; url: string };
export type LockedRow = {
  key: string;
  kind: "deadline" | "threshold" | "field-yes" | "cross" | "ladder" | "field-no";
  /** FIELD_RULE for a "one Yes of every outcome" set (kpm2); absent on one kept before it. */
  rule?: number;
  /** "kalshi", "polymarket", or "both" for a pair across the two. */
  venue: string;
  title: string;
  legs: LockedLeg[];
  /** kpm182: the listing of each leg, in the legs' order, for the line on a call-off alone (kpm177/whole.server.ts). Absent on a set kept before it. */
  ids?: string[];
  /** What one set costs (prices and fees) and the least it pays, when known. */
  costPerSet: number | null;
  paysPerSet: number | null;
  /** How many sets stand at those prices. null when an exchange does not publish the size. */
  sets: number | null;
  /** The shares on offer were never read, so nobody can say one set could be done: listed last, with no money figure (kpm2-d). */
  noSize?: true;
  /** Dollars in (fees included) and dollars locked in, for all the sets that can be done at once. */
  outlay: number;
  profit: number;
  percent: number;
  /** When the prices were last asked of the exchange, and by what: this page just now, or the regular quarter-hourly check. */
  checkedAt: string;
  how: "live" | "regular check";
  /** The latest closing date among the bets: money is tied up until then. */
  closesAt: string | null;
  days: number | null;
  /** What must hold for the set to pay, when it is not certain from prices alone. */
  condition: string | null;
  url: string;
  /** What the same outlay would earn in Treasury bills until the set pays. null when the rate or the date is not known. */
  cash?: number | null;
};

const daysUntil = (iso: string | null, now: number) => (iso && Number.isFinite(Date.parse(iso)) ? Math.max(0, Math.ceil((Date.parse(iso) - now) / DAY_MS)) : null);

/**
 * A pair asked of the exchange again, bought down both books for as long as a pair still pays after that exchange's
 * fee (walkPair from gap-math). null when nothing can be locked in at the live prices.
 */
export function pairLocked(c: PairCandidate, yesLevels: Level[], noLevels: Level[], rates: { yes: number; no: number }, checkedAt: string, now: number): LockedRow | null {
  const roundUp = c.venue === "kalshi";
  const walk: Walk = walkPair({ levels: yesLevels, rate: rates.yes, roundUp }, { levels: noLevels, rate: rates.no, roundUp });
  if (!(walk.pairs > 0) || !(walk.profit > 0)) return null;
  const top = (levels: Level[]) => levels.filter((l) => l.price > 0 && l.price < 1 && l.size >= 1).sort((a, b) => a.price - b.price)[0]?.price ?? null;
  const yesTop = top(yesLevels);
  const noTop = top(noLevels);
  return {
    key: `${c.kind}|${c.venue}|${c.yes.id}|${c.no.id}`,
    kind: c.kind,
    venue: c.venue,
    title: c.yes.event,
    legs: [
      { side: "yes", label: c.yes.label, event: c.yes.event, price: yesTop ?? c.yes.price, url: c.yes.url },
      { side: "no", label: c.no.label, event: c.no.event, price: noTop ?? c.no.price, url: c.no.url },
    ],
    ids: [c.yes.id, c.no.id],
    costPerSet: walk.outlay / walk.pairs,
    paysPerSet: 1,
    sets: walk.pairs,
    outlay: walk.outlay,
    profit: walk.profit,
    percent: walk.profit / walk.outlay,
    checkedAt,
    how: "live",
    closesAt: c.closesAt,
    days: daysUntil(c.closesAt, now),
    condition:
      c.kind === "deadline"
        ? "Pays as stated only if the exchange settles the two questions under the same rules: they are matched on their words, not on their rules, so read both before relying on it."
        : "Both are outcomes of one question, settled from the same figure; the exchange's rules decide where each threshold falls.",
    url: c.yes.url || c.no.url,
  };
}

const RACE_TO_A_DATE = /\b(first to|before|until|by (?:the )?(?:end of |year[- ]end|eoy|q[1-4]|\d{4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*))/i;

/**
 * True when a one-winner question can end with NO outcome winning: a race to something by a date ("which will be first
 * to … before 2027"). Its "Other" covers a winner who is not named, not nobody winning, so a "yes" on every outcome is
 * not a lock there (dataaudit M2: a Text Arena field read "locks in $1,106 on $777"). kpm2: a label such as "Nobody" no
 * longer changes the answer, since a label can be a name.
 */
export function fieldMayEndWithNoWinner(title: string): boolean {
  return RACE_TO_A_DATE.test(String(title));
}

/**
 * A field asked of the exchange again. null when the live asks no longer add to under a dollar after fees, and null
 * when the question can end with no listed outcome winning (the set then pays nothing, so it locks in nothing).
 */
export function fieldLocked(f: FieldCandidate, legs: FieldLeg[], checkedAt: string, now: number): LockedRow | null {
  if (fieldMayEndWithNoWinner(f.event)) return null;
  const set = fieldYesSet(legs);
  if (!set || !(set.profit > 0)) return null;
  return {
    key: `field-yes|${f.venue}|${f.eventId}`,
    kind: "field-yes",
    rule: FIELD_RULE,
    venue: f.venue,
    title: f.event,
    legs: f.outcomes.map((o, i) => ({ side: "yes" as const, label: o.label, event: f.event, price: legs[i]?.ask ?? (o.ask as number), url: f.url })),
    ids: f.outcomes.map((o) => o.id),
    costPerSet: set.costPerSet,
    paysPerSet: 1,
    sets: set.sets,
    outlay: set.outlay,
    profit: set.profit,
    percent: set.profit / set.outlay,
    checkedAt,
    how: "live",
    closesAt: f.closesAt,
    days: daysUntil(f.closesAt, now),
    condition: "Pays only if the exchange settles one listed outcome \"yes\": the exchange's whole list of outcomes was read just now and every one that can still win is in the set, with the catch-all covering anyone not named; a question cancelled or settled with no winner would lose every leg.",
    url: f.url,
  };
}

/** One row of the regular check's record (gapLog in bets.server.ts), in the shape the board shows. */
export type LogRow = { key: string; kind: string; label: string; url: string; profit: number; outlay: number };

/**
 * The contradictions the existing checks found (across the two exchanges, on ladders, and fields whose bids add to
 * more than a dollar), as the regular check last saw them live. A row's venue is read from its key; a pair across
 * the exchanges belongs to both tabs.
 */
export function fromGapLog(rows: LogRow[], lastAt: string | null, closes: Record<string, string | null>, venue: string | undefined, now: number): LockedRow[] {
  const out: LockedRow[] = [];
  for (const r of rows) {
    const parts = r.key.split("|");
    const rowVenue = r.kind === "cross" ? "both" : parts[1] ?? "";
    if (venue && rowVenue !== "both" && rowVenue !== venue) continue;
    if (!(r.profit > 0) || !(r.outlay > 0) || !lastAt) continue;
    const kind = r.kind === "cross" ? "cross" : r.kind === "ladder" ? "ladder" : r.kind === "field" ? "field-no" : null;
    if (!kind) continue;
    const ids = r.kind === "cross" ? [`kalshi|${parts[1]}`, `polymarket|${parts[2]}`] : r.kind === "ladder" ? [`${parts[1]}|${parts[2]}`, `${parts[1]}|${parts[3]}`] : [`${parts[1]}|${parts[2]}`];
    const closesAt = ids.map((id) => closes[id] ?? null).reduce<string | null>((a, b) => later(a, b), null);
    out.push({
      key: r.key,
      kind,
      venue: rowVenue,
      title: r.label,
      legs: [],
      costPerSet: null,
      paysPerSet: null,
      sets: null,
      outlay: r.outlay,
      profit: r.profit,
      percent: r.profit / r.outlay,
      checkedAt: lastAt,
      how: "regular check",
      closesAt,
      days: daysUntil(closesAt, now),
      condition: r.kind === "cross" ? "Both exchanges must settle the question the same way; their rules are set side by side in the full list below." : null,
      url: r.url,
      // The regular check reads the bids of a Polymarket field but not the shares behind them.
      ...(kind === "field-no" && rowVenue === "polymarket" ? { noSize: true as const } : {}),
    });
  }
  return out;
}

/** kpm5: the sets that lock money in, and the pairs that do not because the rule check does not accept their two questions as one bet, each with the reason as its condition. */
export function splitLocked(rows: LockedRow[], checks: ReadonlyMap<string, PairCheck> | null): { rows: LockedRow[]; unsure: LockedRow[] } {
  const out = { rows: [] as LockedRow[], unsure: [] as LockedRow[] };
  for (const r of rows) {
    const why = notLockIn({ kind: r.kind, check: r.kind === "cross" ? checks?.get(r.key.split("|").slice(1, 3).join("|")) : null });
    if (why == null) out.rows.push(r);
    else out.unsure.push({ ...r, condition: why });
  }
  return out;
}

/** Biggest dollars that can actually be locked in first; the same key once (a live reading beats the record's). */
export function sortLocked(rows: LockedRow[]): LockedRow[] {
  const byKey = new Map<string, LockedRow>();
  for (const r of rows) {
    const had = byKey.get(r.key);
    if (!had || (had.how !== "live" && r.how === "live")) byKey.set(r.key, r);
  }
  return [...byKey.values()].sort((a, b) => Number(a.noSize === true) - Number(b.noSize === true) || b.profit - a.profit || b.percent - a.percent);
}

/**
 * Sets what each row's outlay would earn left in cash (Treasury bills, at a yearly rate) until it pays, from the days
 * left. A few cents on a dollar tied up for two years can be worth less than doing nothing.
 */
export function withCash(rows: LockedRow[], rate: number | null): LockedRow[] {
  return rows.map((r) => ({ ...r, cash: rate != null && r.days != null ? cashEarned(r.outlay, rate, r.days / 365.25) : null }));
}

/** The headline of part 1, over the sets whose size is known: how many lock in money, the dollars locked in on the dollars put in, and how many of them beat cash over the wait. */
export function lockedHeadline(all: LockedRow[]): { count: number; profit: number; outlay: number; beatCash: number; cashKnown: number } {
  const rows = all.filter((r) => !r.noSize);
  const known = rows.filter((r) => r.cash != null);
  return { count: rows.length, profit: rows.reduce((s, r) => s + r.profit, 0), outlay: rows.reduce((s, r) => s + r.outlay, 0), beatCash: known.filter((r) => r.profit > (r.cash as number)).length, cashKnown: known.length };
}

// ------------------------------------------------------------------ part 2: another market disagrees (unproven)

export type DisagreeRow = {
  venue: string;
  event: string;
  outcome: string;
  url: string;
  /** Who disagrees, the chance it gives the side it favours, and the exchange's asking price for that side (fee apart). */
  source: string;
  side: "yes" | "no";
  sourceChance: number;
  price: number;
  fee: number;
  /** When the source and the quote were read together for the forward record. */
  readAt: string;
  closesAt: string | null;
  /** What a dollar returns if the side wins, on average if the source's chance is the true one, and on average if the exchange's middle price is. */
  ifWins: number;
  ifSourceRight: number;
  ifExchangeRight: number | null;
  /** That source's running forward record: settled questions, average result per dollar, and the registered verdict. */
  record: { settled: number; needed: number; mean: number; verdict: OutsideSource["verdict"] } | null;
};

/**
 * The forward record's open gaps (every one passed admitMark when it was written, and still triggers the registered
 * rule at its latest reading: 5 points or more past the asking price after the fee), with each source's record beside
 * it. Nothing is read anew here. Ordered by what a dollar returns if the source is right, as the picks board does.
 */
export function disagreeRows(gaps: OutsideGap[], sources: OutsideSource[], venue: string | undefined, limit = 12): { rows: DisagreeRow[]; total: number } {
  const byName = new Map(sources.map((s) => [s.name, s]));
  const all = gaps
    .filter((g) => !venue || g.venue === venue)
    .map((g): DisagreeRow => {
      const fee = feeAt(g.venue, g.price);
      const cost = g.price + fee;
      const sourceChance = g.side === "yes" ? g.chance : 1 - g.chance;
      const mid = g.bid != null && g.ask != null && g.ask > g.bid ? (Number(g.bid) + Number(g.ask)) / 2 : null;
      const midSide = mid == null ? null : g.side === "yes" ? mid : 1 - mid;
      const s = byName.get(g.source);
      return {
        venue: g.venue,
        event: g.event,
        outcome: g.outcome,
        url: g.url,
        source: g.source,
        side: g.side,
        sourceChance,
        price: g.price,
        fee,
        readAt: g.at,
        closesAt: g.closesAt,
        ifWins: (1 - cost) / cost,
        ifSourceRight: sourceChance / cost - 1,
        ifExchangeRight: midSide == null ? null : midSide / cost - 1,
        record: s ? { settled: s.settled.blocks, needed: NEEDED_BLOCKS, mean: s.settled.mean, verdict: s.verdict } : null,
      };
    })
    .sort((a, b) => b.ifSourceRight - a.ifSourceRight);
  return { rows: all.slice(0, limit), total: all.length };
}
