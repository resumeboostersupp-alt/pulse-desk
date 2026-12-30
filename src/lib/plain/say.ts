// The three-part plain line every insight gets: WHAT IT SAYS (one sentence, everyday words, the number with its
// unit), WHAT IT MEANS (how to read it, against what is usual where the card holds that), HOW MUCH TO TRUST IT (one
// of the fixed phrases in trust.ts). Each builder takes the figures its card already has and only words them: it
// never computes a new figure, never ranks, and never says what to do. Where a card holds no usual level the line
// says so (config.NO_YARDSTICK) and no scale word is given. Pure.
import { dollarPrice } from "../display-text.ts";
import { NO_YARDSTICK } from "./config.ts";
import { chanceWord, inHundredWords, NO_SCALE, placeOnly, scaleAgainstUsual, type Scale } from "./scale.ts";
import { trustFor, trustOfLabel, trustOfVerdict, type Trust, type TrustKind } from "./trust.ts";
import { dayShort, dayWords } from "./dates.ts";
import { sureWords } from "../buys13/sure.ts";

export type PlainLine = {
  says: string;
  means: string;
  /** The scale bar, or null when the card holds nothing to place the reading against. */
  scale: Scale | null;
  /** What the marker is, for the bar's text label ("79 in 100"). */
  scaleLabel: string | null;
  trust: Trust;
};

const fin = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
// A price is the site's one shared formatter (display-text.ts dollarPrice), so no card prints it a second way.
const usd = (n: number) => dollarPrice(n);
const money = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)} billion` : n >= 1e6 ? `$${(n / 1e6).toFixed(2)} million` : n >= 1e3 ? `$${Math.round(n / 1e3).toLocaleString("en-US")},000` : `$${Math.round(n)}`);
const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const list = (xs: readonly string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const stop = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

// ------------------------------------------------------------------ Explosive: the big-move list

export const BIG_MOVE_WHAT = "for the size of the move, not the direction";

export type BigMoveIn = {
  name: string;
  /** The calibrated chance 0 to 1; shown only when the group's display rule allows it. */
  p: number | null;
  showNumber: boolean;
  /** What the move is, in words the card already uses, e.g. "25% or more" or "twice its usual 10-day size (about 31%)". */
  move: string;
  days: number;
  dayUnit: "trading days" | "days";
  reasons: readonly string[];
  kind: TrustKind;
  /** Rows of the live record graded so far, or null when not read. */
  graded: number | null;
  testId?: string | null;
  /** What passed, when the card has to name the group the test took (sig24/tested-on.ts). */
  what?: string;
};

export function plainBigMove(r: BigMoveIn): PlainLine {
  const chance = r.showNumber ? inHundredWords(r.p) : null;
  const word = r.showNumber ? chanceWord(r.p) : null;
  const why = r.reasons.length ? ` Why it is on the list: ${list(r.reasons.slice(0, 3).map(lowerFirst))}.` : "";
  const record = r.graded == null ? null : r.graded > 0 ? `Live record: ${r.graded.toLocaleString("en-US")} graded so far.` : "Live record: nothing graded yet.";
  return {
    says: chance
      ? `The model puts the chance that ${r.name} moves ${r.move}, up or down, in the next ${r.days} ${r.dayUnit} at ${chance}.`
      : `${r.name} is on the list of names the model ranks as likely to move ${r.move}, up or down, in the next ${r.days} ${r.dayUnit}. No chance is shown.`,
    means: `${word ? `A big move is ${word}; which way is not known.` : "The order is the model's ranking only. It says nothing about which way."}${why}`,
    scale: chance ? placeOnly(r.p, 0, 1, "from 0 in 100 (left) to 100 in 100 (right)") : null,
    scaleLabel: chance,
    trust: trustFor(r.kind, { what: r.what ?? BIG_MOVE_WHAT, record, testId: r.testId }),
  };
}

// ------------------------------------------------------------------ Swing: the combined ranking

export type SwingIn = {
  symbol: string;
  rank: number;
  /** The model's own chance, 0 to 1. */
  p: number | null;
  /** How often stocks the model scored like this reached the upper line first on past data, 0 to 1. */
  realized: number | null;
  /** How often any stock did, 0 to 1. */
  baseRate: number | null;
  stop: number | null;
  target: number | null;
  days: number;
  narrow: boolean;
  /** From the ranking's own history verdict and live record: the card decides, this only words it. */
  kind: TrustKind;
  /** The test's own record, from swingRecord(). */
  record: string | null;
  testId?: string | null;
};

const signedPct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`;
/** The list's after-cost record on past data, without the research statistics (those stay in Detailed). */
export function swingRecord(a: { dates: number; net: number | null; universe: number | null; t?: number | null }): string | null {
  if (!fin(a.net) || !fin(a.universe)) return null;
  return `On ${a.dates.toLocaleString("en-US")} past dates this list made ${signedPct(a.net)} a trade after costs; the average stock made ${signedPct(a.universe)}${fin(a.t) ? ` (a gap ${sureWords(a.t)})` : ""}.`;
}

export function plainSwing(r: SwingIn): PlainLine {
  const chance = inHundredWords(r.p);
  const base = inHundredWords(r.baseRate);
  const real = inHundredWords(r.realized);
  const lines = fin(r.target) && fin(r.stop) ? ` to reach its upper reference line (${usd(r.target)}) before its lower one (${usd(r.stop)})` : " to reach its upper reference line before its lower one";
  let means: string;
  if (real && base) {
    const d = Math.round((r.realized as number) * 100) - Math.round((r.baseRate as number) * 100);
    means = `On past data, stocks the model scored like this got there first ${real}; any stock did ${base}. ${Math.abs(d) <= 2 ? "That is about the same as any stock, so a high place on this list is not a strong reading." : d > 0 ? `That is ${d} more in 100 than any stock.` : `That is ${-d} fewer in 100 than any stock.`}`;
  } else if (base) means = `On past data any stock got there first ${base}. Compare the model's figure with that.`;
  else means = `The usual rate for any stock is not stored with this row: ${NO_YARDSTICK}.`;
  if (r.narrow) means += " This stock trades in a very narrow range, so both lines sit close to the price.";
  return {
    says: `The model ranks ${r.symbol} number ${r.rank} today${chance ? ` and gives it ${chance}${lines} within ${r.days} trading days` : ""}.`,
    means,
    scale: fin(r.p) ? placeOnly(r.p, 0, 1, "from 0 in 100 (left) to 100 in 100 (right); the tick is the rate for any stock", r.baseRate) : null,
    scaleLabel: chance,
    trust: trustFor(r.kind, { what: "for picking stocks that beat the average stock after costs", record: r.record ? dayWords(r.record) : null, testId: r.testId }),
  };
}

// ------------------------------------------------------------------ Options: one unusual trade

export type OptionPrintIn = {
  symbol: string;
  type: "C" | "P";
  strike: number;
  /** ISO day the option runs out. */
  expiry: string;
  /** ISO time of the read. */
  at: string;
  dte: number;
  premium: number;
  spot: number | null;
  /** Today's volume over contracts already open. */
  volOi: number | null;
  dayVolume: number | null;
  /** The contract's own usual daily volume, when enough days are stored. */
  ownMean: number | null;
  side: "bought" | "sold" | "unknown" | string;
  /** Days since the list was last read, when it is stale; else null. */
  staleDays: number | null;
  nowMs?: number;
};

export function plainOptionPrint(r: OptionPrintIn): PlainLine {
  const kind = r.type === "C" ? "calls" : "puts";
  const gains = r.type === "C" ? "A call gains if the price rises." : "A put gains if the price falls.";
  const when = dayShort(r.at, r.nowMs);
  const runs = r.dte <= 0 ? "that ran out the same day" : `that run out ${dayShort(r.expiry, r.nowMs) ?? r.expiry}`;
  const scale = scaleAgainstUsual(r.dayVolume, r.ownMean, "from no trading (left) to four times this contract's usual day (right); the tick is its usual day");
  const parts: string[] = [];
  if (scale.word) parts.push(`Trading in this contract was ${scale.word} (${((r.dayVolume as number) / (r.ownMean as number)).toFixed(1)} times its own usual day).`);
  else parts.push(`How this compares with the contract's own usual day: ${NO_YARDSTICK}.`);
  if (fin(r.volOi)) parts.push(`${r.volOi >= 10 ? Math.round(r.volOi).toLocaleString("en-US") : r.volOi.toFixed(1)} times as many contracts traded as were already open${r.volOi > 1 ? ", which suggests new bets rather than old ones being closed" : ""}.`);
  parts.push(r.side === "bought" ? "The trade looks bought; that is a guess from its price, not a fact." : r.side === "sold" ? "The trade looks sold; that is a guess from its price, not a fact." : "Whether it was bought or sold is not known.");
  parts.push(r.type === "P" ? "A large put trade can be insurance on shares someone owns. It is not a forecast of a fall." : "A large call trade can be one leg of a bigger position. It is not a forecast of a rise.");
  return {
    says: `${when ? `On ${when}, about` : "About"} ${money(r.premium)} was paid for ${r.symbol} ${kind} at ${usd(r.strike)} ${runs}${fin(r.spot) ? ` (${r.symbol} was ${usd(r.spot)} then)` : ""}. ${gains}`,
    means: parts.join(" "),
    scale: scale.word ? scale : null,
    scaleLabel: scale.word,
    trust: trustFor("untested", { what: "", record: r.staleDays != null && r.staleDays >= 1 ? `This list is stale: last read ${r.staleDays} day${r.staleDays === 1 ? "" : "s"} ago.` : null }),
  };
}

// ------------------------------------------------------------------ The evidence block: one kind of evidence

const LEAN_SAYS: Record<string, string> = {
  up: "points up",
  down: "points down",
  either: "points to a bigger move, up or down",
  mixed: "is mixed: some of it points up and some down",
  quiet: "shows nothing unusual",
  unread: "has nothing stored, so it says nothing",
};

export type EvidenceIn = { label: string; lean: string; text: string; verdict: string; record: string; testId?: string | null };

/** Wraps the block's own sentences: its reading stays the "says", its record stays under the fixed trust phrase. */
export function plainEvidence(f: EvidenceIn): PlainLine {
  return {
    says: stop(dayWords(f.text)),
    means: `Right now this kind of evidence ${LEAN_SAYS[f.lean] ?? "is not read"}.${f.lean === "up" || f.lean === "down" ? " One kind of evidence pointing one way is a description, not a forecast." : ""}`,
    scale: null,
    scaleLabel: null,
    trust: trustOfVerdict(f.verdict, { what: "in the part its record names below", record: stop(dayWords(f.record)), testId: f.testId }),
  };
}

// ------------------------------------------------------------------ Breakout checklist: the so-what line

export type ChecklistIn = { symbol: string; total: number; met: number; passedTotal: number; passedMet: number };

export function plainChecklist(c: ChecklistIn): PlainLine {
  const rest = c.total - c.passedTotal;
  return {
    says: `${c.symbol} meets ${c.met} of the ${c.total} chart conditions listed here today.`,
    means: c.met === 0 ? "Nothing on this list is happening now, so the list has nothing to say about this stock today." : c.passedMet > 0 ? `${c.passedMet} of the conditions met ${c.passedMet === 1 ? "is one that" : "are ones that"} passed a test on past data; the others are descriptions.` : "None of the conditions it meets passed a test, so they describe the chart and do not predict it.",
    scale: placeOnly(c.met, 0, c.total, `from 0 (left) to ${c.total} conditions met (right)`),
    scaleLabel: `${c.met} of ${c.total}`,
    trust: trustFor(c.passedTotal === 0 ? "failed" : "part", { what: `for ${c.passedTotal} of the ${c.total} conditions, on past data`, not: `the other ${rest} showed no advantage on past data`, record: null }),
  };
}

// ------------------------------------------------------------------ Track record: said versus happened

export type CalibrationIn = { n: number; said: number | null; happened: number | null; worstGap: number | null; miss: number | null; baseMiss: number | null; whose: string; minForBands: number; testId?: string | null };

export function plainCalibration(c: CalibrationIn): PlainLine {
  const pct = (x: number | null) => (fin(x) ? `${Math.round(x * 100)}%` : "–");
  if (!c.n) return { says: "No call of this kind has a known result yet.", means: "There is nothing to compare, so nothing can be read from it.", scale: null, scaleLabel: null, trust: trustFor("too-few", { what: "", testId: c.testId }) };
  const few = c.n < c.minForBands;
  const gap = fin(c.said) && fin(c.happened) ? Math.abs(c.said - c.happened) * 100 : null;
  const close = gap == null ? "" : `On average the chance said and what happened were ${gap < 0.5 ? "under 1 point" : `${gap.toFixed(0)} point${gap.toFixed(0) === "1" ? "" : "s"}`} apart; a well-set chance keeps that gap small in every band.`;
  const missLine = fin(c.miss) && fin(c.baseMiss) ? ` Miss score ${c.miss.toFixed(4)}, ${c.miss < c.baseMiss ? "better than" : c.miss > c.baseMiss ? "worse than" : "the same as"} always guessing the average (${c.baseMiss.toFixed(4)}); 0 is perfect and lower is better.` : "";
  return {
    says: `Across ${c.n.toLocaleString("en-US")} calls with a known result, ${c.whose} said ${pct(c.said)} on average, and it happened ${pct(c.happened)} of the time.`,
    means: few ? `${c.n} results is too few to read anything from; the table needs at least ${c.minForBands}.` : `${close}${fin(c.worstGap) ? ` The furthest any band was off is ${c.worstGap.toFixed(0)} points.` : ""}${missLine}`,
    scale: !few && fin(c.miss) && fin(c.baseMiss) ? placeOnly(c.miss, 0, 0.25, "miss score from 0, perfect (left) to 0.25, a coin flip (right); the tick is always guessing the average", c.baseMiss) : null,
    scaleLabel: !few && fin(c.miss) ? `miss score ${c.miss.toFixed(4)}` : null,
    trust: few ? trustFor("too-few", { what: "", testId: c.testId }) : { ...trustFor("untested", { what: "", testId: c.testId }), phrase: "A count of what happened, not a forecast", line: `${c.n.toLocaleString("en-US")} results are the record so far. It shows how the chances did so far, not how they will do.`, mark: "≡" },
  };
}

// ------------------------------------------------------------------ Bets: a price gap between two exchanges, and a set that locks in

export type CrossGapIn = { cents: number; sameRules: boolean | null; ageWords: string | null };

export function plainCrossGap(g: CrossGapIn): PlainLine {
  const cost = (100 - g.cents).toFixed(1);
  return {
    says: `Buying Yes on one exchange and No on the other cost ${cost}¢ in all after fees, and exactly one of the two pays $1.`,
    means: `That would leave ${g.cents.toFixed(1)}¢ a pair${g.sameRules === true ? ", and both exchanges settle the question on the same source." : ", but only if both exchanges settle the question the same way, and their rules may differ."}`,
    scale: null,
    scaleLabel: null,
    trust: { ...trustFor("untested", { what: "" }), phrase: "Arithmetic on saved prices, not a tested signal", line: `Prices move${g.ageWords ? `; these were saved ${g.ageWords}` : ""}. Check the exchange's own page.`, mark: "≡" },
  };
}

// ------------------------------------------------------------------ What to buy and bet on: a list's own record badge

export type ListRecordIn = { list: string; graded: number; hits: number | null; verdictLabel: string; what: string; /** The site's own floor for reading a rate (call-scorecard MIN_FOR_BANDS). */ minToRead: number; testId?: string | null };

/** A list's live count for its badge: a hit rate is only written once there are enough results to read one. */
export function recordCountWords(graded: number, written: number, hitRate: number | null, minToRead: number): string {
  if (!graded) return `${written.toLocaleString("en-US")} written, 0 with a result yet`;
  if (graded < minToRead || !fin(hitRate)) return `${graded.toLocaleString("en-US")} with a result: too few to read a hit rate`;
  return `${graded.toLocaleString("en-US")} with a result, ${Math.round(hitRate * 100)}% right`;
}

/** "Untested: 1 graded, 100% hit" must not lead with a percentage of one result. */
export function plainListRecord(r: ListRecordIn): PlainLine {
  const few = r.graded < r.minToRead;
  const trust = few && trustOfLabel(r.verdictLabel, { what: r.what }).kind === "untested" ? trustFor("too-few", { what: r.what, testId: r.testId, record: `${r.graded} result${r.graded === 1 ? "" : "s"} so far.` }) : trustOfLabel(r.verdictLabel, { what: r.what, testId: r.testId });
  return {
    says: r.graded === 0 ? `Nothing on the ${r.list} list has a known result yet.` : `${r.graded.toLocaleString("en-US")} ${r.graded === 1 ? "row" : "rows"} of the ${r.list} list ${r.graded === 1 ? "has" : "have"} a known result${fin(r.hits) ? `; ${r.hits} came out right` : ""}.`,
    means: few ? `That is too few to say whether the list is any good: the site reads a rate only from ${r.minToRead} results up.` : "Enough results to start reading the list's record on the Track record page.",
    scale: null,
    scaleLabel: null,
    trust,
  };
}

// ------------------------------------------------------------------ Buying windows and Today's rule

/**
 * `earned`: whether any signal has earned a place in Best plays (best-plays.ts bestPlaysState). e2e2 (uiux8 finding 14):
 * the Buying windows tab said "Nothing has earned a place yet" while Today's card said only "A signal fired for ABTC
 * ... its buying window is open". Both were right: a window opens when the signal's registered test passed after costs;
 * Best plays also needs the whole-register false-discovery correction and a survivor-free test. With `earned: false`
 * the sentence says so; left out, it reads as before.
 */
export type WindowIn = { symbol: string; lean: "up" | "swings" | string; head: string; detail: string; since: string | null; leftWords: string | null; verdictLabel: string; testId?: string | null; nowMs?: number; earned?: boolean };

/** What Today's open-windows card is, in its eyebrow: a window list, not Best plays, until a signal earns a place. */
export function windowsTodayEyebrow(earned: boolean | null): string {
  return earned === false ? "Test passed, not yet a best play · not advice" : "Tested signals only · not advice";
}

export function plainWindow(w: WindowIn): PlainLine {
  const swings = w.lean !== "up";
  return {
    says: `A signal fired for ${w.symbol}${w.since ? ` on ${dayShort(w.since, w.nowMs) ?? w.since}` : ""} and its buying window is open${w.leftWords ? ` (${dayWords(w.leftWords)})` : ""}.${w.earned === false ? " Its test passed after costs, but it has not earned a place in Best plays (no signal has yet)." : ""}`,
    means: `${stop(w.head)} ${stop(dayWords(w.detail))}`,
    scale: null,
    scaleLabel: null,
    trust: trustOfLabel(w.verdictLabel, { what: swings ? "for bigger swings, either way, not for direction" : "for a lean up after the signal", testId: w.testId }),
  };
}

export type RuleIn = { holds: number; of: number; asOf: string | null; near: readonly string[]; nowMs?: number };

export function plainRule(r: RuleIn): PlainLine {
  return {
    says: `The site's one tested monthly rule holds ${r.holds} of its ${r.of} funds${r.asOf ? ` as of the ${dayShort(r.asOf, r.nowMs) ?? r.asOf} close` : ""}, and keeps the rest in cash.`,
    means: `At the last month-end check, ${r.holds} of the ${r.of} markets it follows ${r.holds === 1 ? "was" : "were"} above ${r.holds === 1 ? "its" : "their"} own ten-month average and ${r.of - r.holds} ${r.of - r.holds === 1 ? "was" : "were"} not. It is checked once a month${r.near.length ? `; ${list([...r.near])} ${r.near.length === 1 ? "is" : "are"} within 2% of changing at the next check` : ""}. It is the same for everyone and does not know what you own.`,
    scale: placeOnly(r.holds, 0, r.of, `from 0 (left) to all ${r.of} funds held (right)`),
    scaleLabel: `${r.holds} of ${r.of}`,
    trust: trustFor("passed", { what: "for falling less in bad stretches, at a lower return; not for earning more", record: "A stricter test could not tell it apart from simply holding less stock." }),
  };
}

// ------------------------------------------------------------------ Short interest (days to cover): figure, yardstick or none

export type DaysToCoverIn = { name: string; days: number | null; before: number | null };

export function plainDaysToCover(d: DaysToCoverIn): PlainLine | null {
  if (!fin(d.days)) return null;
  const scale = scaleAgainstUsual(d.days, d.before, "from 0 (left) to four times the report before (right); the tick is the report before");
  return {
    says: `At the usual pace of trading it would take about ${d.days.toFixed(1)} days to buy back every share of ${d.name} that has been sold short.`,
    means: fin(d.before) ? `The report before said ${d.before.toFixed(1)} days, so it is ${d.days > d.before * 1.05 ? "up" : d.days < d.before * 0.95 ? "down" : "about the same"}. A high figure means a crowded bet against the stock; it does not say which way the price goes.` : `Whether that is high for this stock: ${NO_YARDSTICK}. A high figure means a crowded bet against the stock; it does not say which way the price goes.`,
    scale: scale === NO_SCALE ? null : scale,
    scaleLabel: `${d.days.toFixed(1)} days`,
    trust: trustFor("untested", { what: "" }),
  };
}
