// kpm195: does a BUY speak of exactly the bet it names? A second, small program: it shares no arithmetic with the code that
// makes a BUY (no legFee, no flagFor, no clashes), reads what the BUY itself says, and answers with the faults it finds.
// The kinds are typed from the site's own lists, so a new kind of BUY does not compile, and fails its test, until it is
// given a line here. No ending of a bet is read and no BUY is changed, hidden or moved by this file. Pure.
import type { AnyEdgeKind } from "../bet-verdict.ts";
import type { ReasonType } from "../best-bets.ts";

/** What stands behind each kind: `chance` a chance of its own, `pair` two bets bought together, `price` only prices. */
export const BOARD_KINDS: Record<AnyEdgeKind, "chance" | "pair" | "price"> = { cross: "pair", ladder: "pair", history: "price", fair: "chance", own: "chance" };
export const BEST_KINDS: Record<ReasonType, "chance" | "pair" | "price"> = { "lock-in": "pair", "outside-view": "chance", "model-flag": "chance", "price-saving": "price", divergence: "price" };

export const FAULTS = {
  unchecked: "a kind of BUY this check does not know",
  number: "the name's number is not in the rule",
  direction: "the name says above and the rule below, or the other way round",
  equal: "the name counts the number itself and the rule does not, or the other way round",
  day: "the name's day is not the rule's",
  hour: "the name and the rule give different hours of the day",
  place: "the rule does not name the place the name does",
  who: "the rule does not speak of the one the name speaks of",
  late: "the rule runs on past the end the exchange lists",
  moment: "the chance is for another moment than the one the bet settles at",
  oldChance: "the chance was read an hour or more before the price",
  started: "the price is from after the start and the chance from before it",
  floor: "the source cannot show a lower figure, so its lowest may be too high",
  side: "the words name the other side",
  swapped: "the price is the other side's",
  noLead: "the chance for the named side does not beat the cost",
  price: "the price is not the one on offer",
  fee: "price and fee do not add to the cost, or the fee is not the exchange's",
  old: "the price is older than the board allows",
  size: "less is on offer at the price than the words say",
  lead: "the stated lead is not the chance less the cost",
  limit: "the most to pay leaves no lead after the fee",
  words: "a figure in the reason is not the BUY's own",
  otherSide: "the reason sets the market's figure for the other side beside this one's",
  opposite: "both sides of one bet are a BUY",
  twoWinners: "a Yes on several outcomes of which one can win, with chances that add to over 1",
  ladder: "a harder step is given a higher chance than an easier one",
  twice: "one bet is counted more than once",
  noSides: "a set of bets does not say which side of each to buy",
} as const;
export type Fault = keyof typeof FAULTS;

export type Traced = {
  where: "board" | "best";
  kind: string;
  venue: string; id: string; eventId?: string; side: "yes" | "no";
  event: string; outcome: string; rule: string; closesAt: string | null;
  /** Only one outcome of the event can win. */
  exclusive?: boolean;
  /** The listing's own quote, where the BUY's moment is the quote's moment. */
  quote?: { bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null } | null;
  /** null: the exchange lists none, so its usual one; absent: not kept with this BUY, so only the sum is checked. */
  feeRate?: number | null;
  price: number; fee: number; cost: number;
  /** Shares the fee is worked out for. */
  order: number;
  priceAt: string | null;
  /** When a board made the BUY from that price. */
  madeAt?: string | null;
  /** The chance of the NAMED SIDE, when it was read, and the moment it is for. */
  chance?: number | null; chanceAt?: string | null; chanceFor?: string | null;
  /** The lowest chance the one source behind it can show (PredictIt: 1 cent). */
  floor?: number | null;
  /** When the game starts, where known. */
  startsAt?: string | null;
  /** The lead the BUY states, per share; the most it says to pay; the shares it says are there. */
  lead?: number | null; most?: number | null; saidSize?: number | null;
  reason: string;
  /** A pair's other bet; its cost per share with the fee. */
  other?: { venue: string; id: string; side: "yes" | "no"; cost: number } | null;
  /** A kept set: each leg as the page words it. */
  legs?: string[] | null;
  /** The name of the one bet two listings stand for. */
  sameBet?: string | null;
};

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const MON = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const time = (x: string | null | undefined): number | null => { const t = Date.parse(x ?? ""); return Number.isFinite(t) ? t : null; };
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by + 1e-9;

// ---------------------------------------------------------------- the name and the rule, read side by side
const BIG: Record<string, number> = { k: 1e3, m: 1e6, thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
const plain = (s: string) => s.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(\d+(?:\.\d+)?) ?(k|m|thousand|million|billion|trillion)\b/gi, (_, n: string, w: string) => String(Math.round(Number(n) * BIG[w.toLowerCase()] * 100) / 100)).replace(/\\?["“”]/g, '"').replace(/\s+/g, " ");
type Level = { n: number; way: "up" | "down"; with: boolean };
const N = "\\$?(-?\\d+(?:\\.\\d+)?)";
const WAYS: Array<[RegExp, "up" | "down", boolean]> = [
  [new RegExp(`(?:at least|(?:greater|more|higher) than or equal to|(?:at|equal to) or (?:above|over)|no less than) ${N}`, "gi"), "up", true],
  [new RegExp(`(?:at most|(?:less|lower|fewer) than or equal to|(?:at|equal to) or (?:below|under)|no more than) ${N}`, "gi"), "down", true],
  [new RegExp(`${N}(?:°F?|%|¢)?(?:\\+| or (?:above|more|higher|greater|over)\\b)`, "gi"), "up", true],
  [new RegExp(`${N}(?:°F?|%|¢)? or (?:below|less|lower|fewer|under)\\b`, "gi"), "down", true],
  [new RegExp(`\\b(?:above|over|more than|greater than|higher than|exceeds?) ${N}`, "gi"), "up", false],
  [new RegExp(`\\b(?:below|under|less than|fewer than|lower than) ${N}`, "gi"), "down", false],
];
export function levels(text: string): Level[] {
  const t = plain(text), out: Level[] = [];
  for (const [re, way, w] of WAYS) for (const m of t.matchAll(re)) {
    const n = Number(m[1]);
    // "above 5 or more" style repeats: the inclusive reading, found first, stands.
    if (!out.some((x) => x.n === n && x.way === way)) out.push({ n, way, with: w });
  }
  return out;
}
/** Days a text names, as day numbers; "before" a day is the day before it. A day without a year takes the year that puts it nearest `by`. */
export function days(text: string, by: number | null): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(before |prior to )?\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?\b(?:,? (20\d\d))?/gi)) {
    const at = (y: number) => Date.UTC(y, MON.indexOf(m[2].toLowerCase()), Number(m[3])), now = by == null ? null : new Date(by).getUTCFullYear();
    const y = m[4] ? Number(m[4]) : now == null ? null : [now - 1, now, now + 1].sort((a, b) => Math.abs(at(a) - by!) - Math.abs(at(b) - by!))[0];
    if (y == null || Number(m[3]) < 1 || Number(m[3]) > 31) continue;
    const late = /^,? ?(?:at )?11:59/i.test(text.slice((m.index ?? 0) + m[0].length));
    out.push(at(y) / DAY - (m[1] && !late ? 1 : 0));
  }
  for (const m of text.matchAll(/\bbefore (20\d\d)\b(?!-)/gi)) out.push(Date.UTC(Number(m[1]), 0, 1) / DAY - 1);
  return out;
}
/** Hours of the day a text names, as minutes after midnight; "noon" and "midnight" too. */
const hours = (s: string): number[] => [...[...s.matchAll(/\b(\d{1,2})(?::(\d\d))?(?::\d\d)? ?([ap])\.?m\b/gi)].map((m) => ((Number(m[1]) % 12) + (/p/i.test(m[3]) ? 12 : 0)) * 60 + Number(m[2] ?? 0)), ...(/\bnoon\b/i.test(s) ? [720] : []), ...(/\bmidnight\b/i.test(s) ? [0] : [])];
/** The place a weather question names ("Highest temperature in Denver on ..."). */
const PLACE = /\b(?:temperature|rain|snow|wave height)\b.*?\b(?:in|at) ((?:(?:St\.|[A-Z][\p{L}'.-]+) ?){1,3})/u;
/** The first sentence that says what Yes needs. */
const main = (rule: string): string => plain(rule).split(/(?<=[a-z)"”]\.) (?=[A-Z])/).find((s) => /\bresolves?\b/i.test(s)) ?? plain(rule);
/** The last day a rule gives the event to happen ("by December 31, 2027"). */
export function ruleEnds(rule: string): number | null {
  const at = [...main(rule).matchAll(/\b(?:by|before|through|until|on or before) ((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}, 20\d\d)/gi)].flatMap((m) => days(m[1], null));
  return at.length ? Math.max(...at) : null;
}

export function nameFaults(b: Pick<Traced, "event" | "outcome" | "rule" | "closesAt"> & { venue?: string }): Fault[] {
  const out: Fault[] = [], rule = main(b.rule);
  if (!b.rule.trim()) return out;
  const said = levels(b.outcome).length ? levels(b.outcome) : levels(b.event), held = levels(rule);
  // "higher than the price specified in the title" holds no number: only the way can be read.
  for (const s of said.slice(0, 1)) {
    // "46,250 or above" and a rule of "above 46249.99" are one line, as are "66 or below" and "less than 67" in whole degrees.
    const step = (h: Level) => h.way === s.way && s.with && !h.with && h.n !== s.n && Math.abs(h.n - s.n) <= Math.max(1e-4 * Math.abs(s.n), Number.isInteger(h.n) && Number.isInteger(s.n) ? 1 : 0.0101);
    if (held.some(step)) continue;
    const same = held.filter((h) => h.n === s.n);
    if (held.length && !same.length) out.push("number");
    else if (same.length && !same.some((h) => h.way === s.way)) out.push("direction");
    else if (same.length && !same.some((h) => h.way === s.way && h.with === s.with) && same.some((h) => h.way === s.way)) out.push("equal");
    else if (!held.length && /(?:higher|lower|above|below) than the (?:price|level|number) specified/i.test(rule) && !(s.way === "up" ? /(?:higher|above) than the/i : /(?:lower|below) than the/i).test(rule)) out.push("direction");
  }
  const close = time(b.closesAt), asked = days(b.outcome, close).length ? days(b.outcome, close) : days(b.event, close), ruled = days(rule, close);
  // Only the first 400 letters of a rule are kept: a sentence cut short may hold its day further on.
  if (asked.length && ruled.length && !rule.endsWith("…") && !asked.some((a) => ruled.some((r) => near(a, r, 1)))) out.push("day");
  const who = /^(?:If|Will) /.test(b.rule) && /^[A-Z][\p{L}.'’-]+(?: [\p{L}.'’-]+){0,3}$/u.test(b.outcome.trim()) && !/^(?:Yes|No|Tie|Draw|Over|Under|Before|Above|Below|Other|None|Democratic|Republican)\b/i.test(b.outcome) ? b.outcome.trim() : null;
  const flat = (s: string) => s.normalize("NFD").replace(/\p{M}|[^\p{L}\p{N} ]/gu, "").toLowerCase();
  if (who && !flat(who).split(" ").some((w) => w.length > 2 && ` ${flat(b.rule)} `.includes(` ${w} `))) out.push("who");
  // "2:15 pm" and a rule of "2:14:59 PM" are one moment, as are midnight and 11:59 pm.
  const [h, g] = [hours(`${b.event} ${b.outcome}`), hours(rule)], apart = (x: number, y: number) => Math.min(Math.abs(x - y), 1440 - Math.abs(x - y));
  if (h.length && g.length && !rule.endsWith("…") && !h.some((x) => g.some((y) => apart(x, y) <= 1))) out.push("hour");
  // Polymarket's rules name an airport and not the town, so this is read on Kalshi only.
  const place = b.venue === "kalshi" ? PLACE.exec(b.event)?.[1] : null;
  if (place && !flat(place).split(" ").some((w) => w.length > 1 && ` ${flat(b.rule)} `.includes(` ${w} `))) out.push("place");
  const ends = ruleEnds(b.rule);
  if (ends != null && close != null && ends * DAY - close > 2 * DAY) out.push("late");
  return out;
}

// ---------------------------------------------------------------- one BUY's own figures
/** The exchange's fee a share: its rate times p(1 - p); Kalshi rounds an order up to the cent. */
function feeOk(b: Traced): boolean {
  if (b.feeRate === undefined) return true;
  const rate = b.feeRate ?? (b.venue === "kalshi" ? 0.07 : 0.05), raw = rate * b.price * (1 - b.price);
  return b.fee >= raw - 0.00011 && b.fee <= raw + (b.venue === "kalshi" ? 0.01 / Math.max(1, Math.min(b.order, 100)) : 0) + 0.00011;
}
const pctIn = (s: string): number | null => (s === "under 1%" ? 0.0025 : s === "over 99%" ? 0.9975 : Number(s.replace("%", "")) / 100);
const PCT = "(under 1%|over 99%|\\d+(?:\\.\\d+)?%)";

export function buyFaults(b: Traced): Fault[] {
  const held = b.where === "board" ? BOARD_KINDS[b.kind as AnyEdgeKind] : BEST_KINDS[b.kind as ReasonType];
  if (!held) return ["unchecked"];
  if (b.legs?.length) return b.legs.every((l) => /\b(?:yes|no)\b/i.test(l)) ? [] : ["noSides"];
  const out = nameFaults(b), add = (f: Fault, when: boolean) => { if (when && !out.includes(f)) out.push(f); };
  const q = b.quote, mine = q ? (b.side === "yes" ? q.ask : q.bid == null ? null : 1 - q.bid) : null, theirs = q ? (b.side === "yes" ? (q.bid == null ? null : 1 - q.bid) : q.ask) : null;
  if (q && (mine == null || !near(mine, b.price, 0.0006))) add(theirs != null && near(theirs, b.price, 0.0006) ? "swapped" : "price", true);
  add("fee", !near(b.price + b.fee, b.cost, 0.00011) || !feeOk(b));
  const there = q ? (b.side === "yes" ? q.askSize : q.bidSize) : null;
  add("size", b.saidSize != null && there != null && b.saidSize > there + 1);
  // A board acts on no price older than 45 minutes (bet-verdict.ts VERDICT_RULE.maxQuoteAgeMin, written out again here).
  add("old", b.where === "board" && b.madeAt != null && !((time(b.madeAt) ?? NaN) - (time(b.priceAt) ?? NaN) <= 45 * MIN));
  const at = time(b.priceAt), chanceAt = time(b.chanceAt), close = time(b.closesAt), start = time(b.startsAt);
  if (held === "chance") {
    add("noLead", b.chance == null || !(b.chance > b.cost));
    add("floor", b.floor != null && b.chance != null && b.side === "yes" && b.chance <= b.floor + 1e-9);
    add("oldChance", at != null && chanceAt != null && at - chanceAt >= HOUR);
    add("moment", b.chanceFor != null && close != null && !near(time(b.chanceFor) ?? -1, close, 30 * MIN));
    add("started", start != null && at != null && at >= start && (chanceAt == null || chanceAt < start));
    add("lead", b.lead != null && b.chance != null && !near(b.lead, b.chance - b.cost, 0.0011));
    if (b.most != null && b.chance != null) add("limit", !(b.chance - b.most - (b.feeRate ?? (b.venue === "kalshi" ? 0.07 : 0.05)) * b.most * (1 - b.most) > -0.0011));
  }
  if (held === "pair") add("lead", b.lead != null && b.other != null && !near(b.lead, 1 - b.cost - b.other.cost, 0.0011));
  for (const f of wordFaults(b)) add(f, true);
  return out;
}

/** What the reason says, against the figures: the side, the cost, the chance, and the market's own figure. */
export function wordFaults(b: Traced): Fault[] {
  const out: Fault[] = [], t = b.reason, Side = b.side === "yes" ? "Yes" : "No", Else = b.side === "yes" ? "No" : "Yes";
  const puts = new RegExp(`\\bputs? (Yes|No) at ${PCT}`).exec(t) ?? (/fair value|our own chance/.test(t) ? new RegExp(`(?:fair value|our own chance) ${PCT} for (Yes|No)`).exec(t) : null);
  if (puts) {
    const [side, pct] = /^(Yes|No)$/.test(puts[1]) ? [puts[1], puts[2]] : [puts[2], puts[1]];
    if (side === Else) out.push("side");
    else if (b.chance != null && !near(pctIn(pct)!, b.chance, 0.0056)) out.push("words");
    const one = new RegExp(`^One outside source puts (?:Yes|No) at ${PCT} \\([^()]*? ${PCT}\\)`).exec(t);
    if (one && one[1] !== one[2]) out.push("words");
  }
  const leg = /: (Yes|No) here at /.exec(t) ?? /\b(Yes|No) costs \d/.exec(t);
  if (leg && leg[1] !== Side) out.push("side");
  const cost = /(?:against|vs|costs|against a cost of) (\d+(?:\.\d+)?)¢ (?:here )?with the fee/.exec(t);
  if (cost && !near(Number(cost[1]) / 100, b.cost, 0.0011)) out.push("words");
  const market = new RegExp(`(\\d+(?:\\.\\d+)?)¢ from the market's ${PCT}( for No)?`).exec(t);
  if (market && b.chance != null) {
    // The gap, the chance and the market's figure must be of one side: chance - gap = market.
    const m = pctIn(market[2])!, want = b.chance - Number(market[1]) / 100;
    if (!near(m, want, 0.011)) out.push(near(1 - m, want, 0.011) ? "otherSide" : "words");
    else if (b.side === "no" && !market[3] && !near(m, 0.5, 0.02)) out.push("otherSide");
  }
  return [...new Set(out)];
}

// ---------------------------------------------------------------- several BUYs at once
const listing = (b: { venue: string; id: string }) => `${b.venue}|${b.id}`;
/** Faults only a whole list can show; each is given to every BUY it touches, by place in the list. */
export function listFaults(all: readonly Traced[]): Array<Fault[]> {
  const out = all.map(() => [] as Fault[]), add = (i: number, f: Fault) => { if (!out[i].includes(f)) out[i].push(f); };
  const single = (b: Traced) => !b.legs?.length && !b.other;
  const held = (b: Traced) => (b.where === "board" ? BOARD_KINDS[b.kind as AnyEdgeKind] : BEST_KINDS[b.kind as ReasonType]) === "chance" && b.chance != null;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (!single(a) || !single(b) || a.where !== b.where) continue;
    const one = listing(a) === listing(b) || (a.sameBet != null && a.sameBet === b.sameBet);
    if (one) { const f = a.side === b.side ? "twice" : "opposite"; add(i, f); add(j, f); continue; }
    if (a.venue !== b.venue || !a.eventId || a.eventId !== b.eventId || !held(a) || !held(b)) continue;
    const la = levels(a.outcome)[0], lb = levels(b.outcome)[0] ?? null, bare = (s: string) => (/^\$?[\d,.]+$/.test(s.trim()) && /\babove\b/i.test(a.event) ? Number(s.replace(/[$,]/g, "")) : null);
    const na = la?.way === "up" ? la.n : bare(a.outcome), nb = lb?.way === "up" ? lb.n : bare(b.outcome);
    if (na != null && nb != null && na !== nb) {
      const yes = (x: Traced) => (x.side === "yes" ? x.chance! : 1 - x.chance!), [hard, easy] = na > nb ? [a, b] : [b, a];
      if (yes(hard) > yes(easy) + 0.005) { add(i, "ladder"); add(j, "ladder"); }
    }
  }
  const groups = new Map<string, number[]>();
  all.forEach((b, i) => { if (single(b) && held(b) && b.exclusive && b.eventId && b.side === "yes") { const k = `${b.where}|${b.venue}|${b.eventId}`; groups.set(k, [...(groups.get(k) ?? []), i]); } });
  for (const g of groups.values()) if (g.length > 1 && g.reduce((s, i) => s + all[i].chance!, 0) > 1.02) g.forEach((i) => add(i, "twoWinners"));
  return out;
}

export type TraceCount = { looked: number; clean: number; faults: Partial<Record<Fault, number>> };
/** Every BUY followed: counts by kind and exchange, and nothing that names a bet. */
export function traceAll(all: readonly Traced[]): { byKind: Record<string, TraceCount>; faults: Array<Fault[]> } {
  const many = listFaults(all), faults = all.map((b, i) => [...new Set([...buyFaults(b), ...many[i]])]), byKind: Record<string, TraceCount> = {};
  all.forEach((b, i) => {
    const k = `${b.where} ${b.kind} ${b.venue}`, c = (byKind[k] ??= { looked: 0, clean: 0, faults: {} });
    c.looked++;
    if (!faults[i].length) c.clean++;
    for (const f of faults[i]) c.faults[f] = (c.faults[f] ?? 0) + 1;
  });
  return { byKind, faults };
}
