// The one simple card: what the registered tests say about one market, as four one-line answers and one fold.
// Build spec: research/levels-and-card-2026-12-02.md, "THE SIMPLE CARD: BUILD SPEC".
//
// Pure: no React, no network. Every sentence the card prints is built here, from the results files and from the
// live readings the host hands in (the nine funds' ten-month readings, the issued ranges). Nothing is typed in by
// hand that a results file holds. The site's own voice never says buy, sell, should or will: a rule's reading is the
// rule's, and ranges say how far, not which way.
import { sellCall, type SellFund } from "./holdings.ts";
import { FORECAST_TESTS, SELL_TESTS, afterOutLine, freshLabel, pastFlipRate } from "./sell-tests.ts";
import { matchedRisk } from "./matched-risk-results.ts";
import { rangeCalibration } from "./range-calibration-results.ts";
import { classFacts, marketFor, type ClassFacts, type IssuedRange } from "./ranges.ts";
import { stockFundRange } from "./stock-fund-range-results.ts";
import { stockRanges } from "./stock-ranges-results.ts";
import { catalystRangeResults } from "./catalyst-range-results.ts";
import { EARNINGS_WEEKS } from "./tests2/earnings-weeks.ts";
import { levelsFill } from "./levels-fill-results.ts";
import { levelsWait } from "./levels-wait-results.ts";
import { swingSize } from "./swing-size-results.ts";
import { optionsSwing } from "./options-swing-results.ts";
import { outsideCheck } from "./outside-check.ts";
import type { FundRange } from "./stock-ranges-live.ts";

// ------------------------------------------------------------------ shapes

export type CardKind = "equity" | "crypto" | "fx" | "futures";
export type CardMarket = { id: string; symbol: string; name: string; kind: CardKind };
export type Tone = "up" | "down" | "accent" | "muted";
/** A piece of an answer: plain words, or a figure set in the tabular font. */
export type Seg = string | { mono: string };
export type Evidence =
  | { kind: "text"; text: string }
  | { kind: "facts"; rows: Array<{ label: string; value: string }> }
  | { kind: "link"; text: string; go: "works" | "report" };
export type LineId = "hold" | "move" | "levels" | "wait";
export type CardLine = {
  id: LineId;
  q: string;
  /** A short state name, for tests and for the component's loading and error look. */
  state: string;
  answer: Seg[];
  caption: string[];
  /** A short label shown as a chip under the answer (the registered kill label of the matched-risk test). */
  chip: string | null;
  pill: { tone: Tone; text: string } | null;
  evidence: Evidence[];
  /** loading: role=status; error: role=alert. */
  status: "loading" | "error" | null;
};

/** The parts of the live readings the card reads (shapes of PortfolioNow, RangesNow and FundRangesNow). */
export type PortfolioLike = { asOf: string; funds: Array<SellFund & { name?: string }> };
export type RangesLike = { classes: ClassFacts[]; markets: Array<{ yahoo: string; horizons: Array<{ horizon: "week" | "month"; issued: IssuedRange }> }> };
export type FundRangesLike = { markets: Array<{ symbol: string; issued: FundRange | null }> };

export type CardInput = {
  market: CardMarket;
  /** Today as YYYY-MM-DD (UTC), for the stale checks. */
  today: string;
  /** The visitor holds it: line 4 uses the sell-side sentence. Never the price paid. */
  held?: boolean;
  /** undefined while loading, null when it failed. */
  portfolio: PortfolioLike | null | undefined;
  ranges: RangesLike | null | undefined;
  fundRanges: FundRangesLike | null | undefined;
  /** The stock's next stored earnings date, when the host has read one (insights round): the move line says so when it falls in the next 7 days. */
  earnings?: { date: string; confirmed: boolean } | null;
};

/** Days ahead of `today` an earnings date counts as "this week" on the move line. */
export const EARNINGS_NOTE_DAYS = 7;

/**
 * The earnings-week note (register 2026-12-07-catalyst-range-coverage, passed in part): every figure is the results
 * file's own. Null when no date is stored or it is outside the next EARNINGS_NOTE_DAYS days. Size, never direction.
 */
export function earningsWeekNote(today: string, earnings: { date: string; confirmed: boolean } | null | undefined): string | null {
  if (!earnings || !/^\d{4}-\d{2}-\d{2}$/.test(earnings.date)) return null;
  const days = Math.round((Date.parse(`${earnings.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (!(days >= 0 && days <= EARNINGS_NOTE_DAYS)) return null;
  const r = catalystRangeResults;
  const names = Object.keys(r.medianMoveByName).length;
  return `Earnings report ${earnings.date}${earnings.confirmed ? "" : " (date not confirmed by the company)"}: expect a larger move than a usual week, either way. On ${names} large US stocks (${r.weeks.from.slice(0, 4)}-${r.weeks.to.slice(0, 4)}) the usual 80-in-100 weekly range held ${in100(EARNINGS_WEEKS.held)} in 100 in earnings weeks against ${in100(EARNINGS_WEEKS.other)} in 100 in other weeks. Passed in part: the gap held in both halves; the widening that was tested did not repair it, so no widened range is shown. Register entry ${r.registerId}.`;
}

export const QUESTIONS: Record<LineId, string> = {
  hold: "Hold or not?",
  move: "How far might it move this week?",
  levels: "Where could a buy or sell order sit?",
  wait: "What does waiting cost?",
};

/** The nine funds the ten-month rule was scored on. */
export const NINE = ["SPY", "IWM", "EFA", "EEM", "VNQ", "TLT", "IEF", "GLD", "DBC"] as const;

// ------------------------------------------------------------------ words shared with the holding card

/** Written exactly as sellCall writes the level and the day in its own sentences (src/lib/holdings.ts), so the two agree. */
export const exitWords = (x: number) => (x >= 100 ? x.toFixed(2) : x.toFixed(x < 20 ? 3 : 2));
export const dayWords = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
/** The ten-month rule's state, as one pill. "Out" is muted, never red: an out reading is not a forecast of a fall. */
export const SELL_LOOK: Record<"in" | "watch" | "out" | "none", { text: string; tone: Tone }> = {
  in: { text: "Rule: in", tone: "up" },
  watch: { text: "Rule: in, below level", tone: "accent" },
  out: { text: "Rule: out", tone: "muted" },
  none: { text: "No tested rule", tone: "muted" },
};

export const text = (segs: Seg[]) => segs.map((s) => (typeof s === "string" ? s : s.mono)).join("");
const in100 = (x: number) => Math.round(100 * x);
const lowerFirst = (s: string) => (s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s);
const upperFirst = (s: string) => s[0].toUpperCase() + s.slice(1);
const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const amount = (x: number, fund: boolean) => (fund ? `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : x.toLocaleString("en-US", { minimumFractionDigits: x < 10 ? 4 : 2, maximumFractionDigits: x < 10 ? 4 : 2 }));
const span = (h: string) => (h === "week" ? "weekly" : "monthly");
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const line = (id: LineId, rest: Omit<CardLine, "id" | "q" | "chip" | "status"> & { chip?: string | null; status?: CardLine["status"] }): CardLine => ({ id, q: QUESTIONS[id], chip: null, status: null, ...rest });

const EARLIER_CHECK = "An earlier check of these levels was not registered: its method was chosen on the same 2023-2026 data it was scored on, so its odds are not shown here. They stay on the Tests page, labelled.";
const SAME_FOR_ALL = "The same for everyone who opens this page. Not advice.";

/** The id the results files and the board use for a market. */
function keyOf(m: CardMarket): string {
  return NINE.includes(m.symbol as (typeof NINE)[number]) ? m.symbol : m.id;
}

// ------------------------------------------------------------------ which test covers which market

export type LevelClass = "single-stocks" | "us-stock-funds" | "foreign-stock-funds" | "bond-funds" | "commodity-funds" | "currencies" | "us-index-long";
const FUND_CLASS: Record<string, LevelClass> = { SPY: "us-stock-funds", IWM: "us-stock-funds", VNQ: "us-stock-funds", EFA: "foreign-stock-funds", EEM: "foreign-stock-funds", TLT: "bond-funds", IEF: "bond-funds", GLD: "commodity-funds", DBC: "commodity-funds" };
/** The large US companies the stock tests read: the 2004 Dow members of the levels tests and the current Dow names of the stock-range test. */
export const LARGE_US = new Set<string>([...(levelsFill.site.rows.find((r) => r.kind === "single-stocks")?.symbolsScored ?? []), ...stockRanges.site.scope.names]);

/** The class of the levels tests a market falls in, or null when it was not in them (coins, futures, other pairs, other stocks). */
export function levelClassOf(m: CardMarket): LevelClass | null {
  const key = keyOf(m);
  if (FUND_CLASS[key]) return FUND_CLASS[key];
  if (key === "^GSPC" || m.symbol === "^GSPC") return "us-index-long";
  if (m.kind === "fx") return marketFor(m.id)?.cls === "currencies" || marketFor(m.symbol)?.cls === "currencies" ? "currencies" : null;
  if (m.kind === "equity" && (LARGE_US.has(m.symbol) || LARGE_US.has(m.id))) return "single-stocks";
  return null;
}

const FACTS = classFacts(rangeCalibration);
const weekFacts = (cls: string) => FACTS.find((f) => f.cls === cls && f.horizon === "week") ?? null;
const monthFacts = (cls: string) => FACTS.find((f) => f.cls === cls && f.horizon === "month") ?? null;

/** The registered sentence for a class-horizon of the range test that shows no range (as src/components/range-line.tsx words it). */
export function noRangeSentence(f: ClassFacts): string | null {
  if (f.tooFew) return `${upperFirst(span(f.horizon))}, ${lowerFirst(f.label)}: too little clean history to test; no range shown.`;
  if (f.notCalibratedHeld80 != null) return `${upperFirst(span(f.horizon))}: Ranges for ${lowerFirst(f.label)} did not hold as often as stated on past data (80-in-100 ranges held ${in100(f.notCalibratedHeld80)} in 100). No range is shown.${f.partlySeenLabel ? ` Marked ${f.partlySeenLabel}: an earlier test had already read part of this history.` : ""}`;
  return null;
}

// ------------------------------------------------------------------ line 1: hold or not?

export function holdLine(input: CardInput): CardLine {
  const { market, portfolio, today } = input;
  const symbol = market.symbol;
  const go: Evidence = { kind: "link", text: "How this rule was tested", go: "works" };
  if (!NINE.includes(keyOf(market) as (typeof NINE)[number])) {
    const none = sellCall(symbol, undefined, null);
    return line("hold", {
      state: "none",
      pill: { tone: "muted", text: SELL_LOOK.none.text },
      answer: [`No tested rule says when to buy or sell ${symbol}.`],
      caption: [market.kind === "equity" ? "Every stock-picking rule tried here failed once failed companies were counted." : "Patterns, trend rules and macro states were tested for direction; none held up."],
      evidence: [...none.lines.map((t) => ({ kind: "text" as const, text: t })), go],
    });
  }
  if (portfolio === undefined) return line("hold", { state: "loading", status: "loading", pill: { tone: "muted", text: "Loading" }, answer: ["Reading the ten-month rule…"], caption: [], evidence: [] });
  if (portfolio === null) return line("hold", { state: "error", status: "error", pill: { tone: "muted", text: "No data" }, answer: ["Fund prices did not load, so the ten-month rule cannot be read just now."], caption: ["The refresh button at the top tries again."], evidence: [] });
  const fund = portfolio.funds.find((f) => f.symbol === keyOf(market));
  if (!fund || fund.up == null || fund.exit == null) {
    return line("hold", { state: "too-new", pill: { tone: "muted", text: "No reading" }, answer: [`Too little history to read the ten-month rule for ${symbol}.`], caption: [], evidence: [go] });
  }
  const sell = sellCall(symbol, fund, { pass: matchedRisk.pass === true }, freshLabel(keyOf(market)));
  const state = sell.state as "in" | "watch" | "out";
  const L = `about ${exitWords(fund.exit)}`;
  const check = dayWords(fund.checkOn);
  const gap = fund.price / fund.exit - 1;
  const pct = `${Math.abs(gap * 100).toFixed(1)}%`;
  let answer: Seg[] =
    state === "in"
      ? ["Ten-month rule: in. It stays in if the ", check, " close is above ", { mono: L }, "."]
      : state === "watch"
        ? ["Ten-month rule: in until the ", check, " check. Today is ", { mono: pct }, " below ", { mono: L }, ", the level that check uses."]
        : ["Ten-month rule: out, in cash. It comes back in if the ", check, " close is above ", { mono: L }, "."];
  const caption: string[] = [];
  const stale = daysBetween(portfolio.asOf, today) > 4;
  if (stale) {
    answer = [`As of the ${portfolio.asOf} close: `, ...answer];
    caption.push("Prices may be out of date.");
  }
  const after = state === "out" ? afterOutLine(keyOf(market)) : null;
  if (after) caption.push(after);
  const flip = state === "in" ? pastFlipRate(gap) : null;
  const evidence: Evidence[] = [
    { kind: "facts", rows: [{ label: "Level the check uses", value: exitWords(fund.exit) }, { label: "Next check", value: `${check} close` }, { label: "Today against that level", value: `${gap >= 0 ? "+" : "−"}${pct}` }] },
    ...(flip ? [{ kind: "text" as const, text: `In a century of US industry baskets, when the price stood ${flip.band.replace(" above L", "")} above the level, the month-end check turned the rule to sell ${Math.round(flip.rate * 100)} times in 100 (${flip.months.toLocaleString("en-US")} cases). That is a past rate for baskets of stocks, not a forecast for this fund.` }] : []),
    ...sell.lines.map((t) => ({ kind: "text" as const, text: t })),
    go,
  ];
  return line("hold", {
    state: stale ? `${state}-stale` : state,
    pill: { tone: SELL_LOOK[state].tone, text: SELL_LOOK[state].text },
    answer,
    caption,
    // The registered kill label of 2026-12-01-derisking-matched-risk, while that test has not passed.
    chip: matchedRisk.pass !== true ? "Same as a smaller stock holding" : null,
    evidence,
  });
}

// ------------------------------------------------------------------ line 2: how far might it move this week?

const NOT_ISSUED = "This week's range could not be issued: the price history did not load or is out of date.";

function rangeNotes(fund: boolean, f: ClassFacts): Evidence[] {
  return [
    ...(fund ? [{ kind: "text" as const, text: "Value including payouts: the range is for the fund's value with any payout added back. A payout inside the period lowers the quoted price by about that amount." }] : []),
    { kind: "text", text: "An 80-in-100 range is set so that about 80 in 100 periods like this end inside it. It is issued at the last close before the period starts and held unchanged to its end date; it is not redrawn during the period." },
    { kind: "text", text: `Earlier work that had read part of this history: ${f.touchedBy}` },
    { kind: "text", text: `${SAME_FOR_ALL} Register entry 2026-12-02-range-calibration.` },
  ];
}

export function moveLine(input: CardInput): CardLine {
  const { market, ranges, fundRanges } = input;
  const key = keyOf(market);

  // Stock funds: register 2026-12-02-stock-fund-range-repair decides (it replaced the failed range for them).
  const sf = stockFundRange.site.classes.find((c) => c.funds.includes(key));
  if (sf) {
    const earlier = weekFacts(sf.cls);
    const earlierLine = earlier ? noRangeSentence(earlier) : null;
    if (!sf.showRange) {
      return line("move", {
        state: "not-calibrated",
        pill: { tone: "muted", text: "No range" },
        answer: ["No range shown."],
        caption: [sf.wording.card],
        evidence: [
          ...(earlierLine ? [{ kind: "text" as const, text: `The first test: ${earlierLine}` }] : []),
          { kind: "text", text: `${SAME_FOR_ALL} Register entries 2026-12-02-range-calibration and ${stockFundRange.registerId}.` },
        ],
      });
    }
    if (fundRanges === undefined) return line("move", { state: "loading", status: "loading", pill: { tone: "muted", text: "Loading" }, answer: ["Reading this week's range…"], caption: [], evidence: [] });
    if (fundRanges === null) return line("move", { state: "error", status: "error", pill: { tone: "muted", text: "No data" }, answer: ["This week's range did not load."], caption: [], evidence: [] });
    const issued = fundRanges.markets.find((x) => x.symbol === key)?.issued ?? null;
    if (!issued) return line("move", { state: "not-issued", pill: { tone: "muted", text: "No range" }, answer: [NOT_ISSUED], caption: [], evidence: [{ kind: "text", text: `${SAME_FOR_ALL} Register entry ${stockFundRange.registerId}.` }] });
    const w = sf.wording;
    const d = issued.payoutTotal > 0 ? issued.payoutTotal : 0;
    const r80 = issued.ranges[1];
    const A = amount(r80[3] - d, true), B = amount(r80[4] - d, true);
    const date = shortDay(issued.targetFriday);
    // The registered card sentence, with <date>, $A and $B filled from the live origin; its first sentence is the
    // answer and the rest the caption, word for word.
    const filled = w.card.replace("<date>", date).replace("$A", A).replace("$B", B);
    const cut = filled.indexOf("(set at last week's close).") + "(set at last week's close).".length;
    const answer: Seg[] = ["Range for the week ending Fri ", date, ": ", { mono: A }, " to ", { mono: B }, " (set at last week's close)."];
    const caption = [filled.slice(cut).trim()];
    if (d > 0 && w.payout) caption.push(w.payout.replace("$<d>", amount(d, true)));
    const other = [0, 2].map((li) => `${Math.round(issued.ranges[li][0] * 100)}-in-100 range: ${amount(issued.ranges[li][3] - d, true)} to ${amount(issued.ranges[li][4] - d, true)}.`);
    return line("move", {
      state: "shown",
      pill: { tone: "accent", text: "Range tested" },
      answer,
      caption,
      evidence: [
        ...(w.edges ? [{ kind: "text" as const, text: w.edges }] : []),
        ...(d === 0 && w.payoutUnknown ? [{ kind: "text" as const, text: w.payoutUnknown }] : []),
        ...other.map((t) => ({ kind: "text" as const, text: t })),
        { kind: "text" as const, text: `Set at the ${shortDay(issued.originDate)} close and not redrawn during the week. This week's swing counted as ${issued.label}; ranges are wider in wild weeks and narrower in calm ones.` },
        { kind: "text" as const, text: `Tested on value including payouts, on markets that were ${sf.armLabel}.` },
        { kind: "text" as const, text: `${upperFirst(sf.widthLabel ?? "")}${sf.widthLabel ? ": a range of a fixed width might have done as well." : ""}`.trim() },
        { kind: "text" as const, text: `${SAME_FOR_ALL} Register entry ${stockFundRange.registerId}.` },
      ].filter((e) => e.kind !== "text" || e.text.length > 0),
    });
  }

  // Bond funds, commodity funds, Bitcoin, Ether and three currency pairs: register 2026-12-02-range-calibration.
  const m = marketFor(key) ?? marketFor(market.symbol);
  if (m) {
    const week = weekFacts(m.cls);
    const month = monthFacts(m.cls);
    if (week && !week.showRange) {
      return line("move", {
        state: week.tooFew ? "too-few" : "not-calibrated",
        pill: { tone: "muted", text: week.tooFew ? "Too few to tell" : "No range" },
        answer: ["No range shown."],
        caption: [noRangeSentence(week) ?? ""],
        evidence: [...(month ? [{ kind: "text" as const, text: noRangeSentence(month) ?? "" }] : []), { kind: "text" as const, text: `${SAME_FOR_ALL} Register entry 2026-12-02-range-calibration.` }].filter((e) => e.text),
      });
    }
    if (week) {
      if (ranges === undefined) return line("move", { state: "loading", status: "loading", pill: { tone: "muted", text: "Loading" }, answer: ["Reading this week's range…"], caption: [], evidence: [] });
      if (ranges === null) return line("move", { state: "error", status: "error", pill: { tone: "muted", text: "No data" }, answer: ["This week's range did not load."], caption: [], evidence: [] });
      const fund = m.kind === "fund";
      const entry = ranges.markets.find((x) => x.yahoo === m.yahoo);
      const facts = ranges.classes.find((c) => c.cls === m.cls && c.horizon === "week") ?? week;
      const issued = entry?.horizons.find((h) => h.horizon === "week")?.issued ?? null;
      if (!issued || !facts.held) return line("move", { state: "not-issued", pill: { tone: "muted", text: "No range" }, answer: [NOT_ISSUED], caption: [], evidence: rangeNotes(fund, facts) });
      const r80 = issued.ranges[1];
      const basis = fund ? "value including payouts" : "price";
      const answer: Seg[] = ["80-in-100 range for ", longDay(issued.targetDate), ": ", { mono: amount(r80[3], fund) }, " to ", { mono: amount(r80[4], fund) }, ` (${basis}), issued ${longDay(issued.originDate)}.`];
      const caption = [`This is how far it may move, not which way. Ranges like this held ${in100(facts.held[1].held)} in 100 on ${lowerFirst(facts.label)} history this forecast never scored (${facts.fromYear}-${facts.toYear}).${facts.widthLabel ? ` ${upperFirst(facts.widthLabel)}.` : ""}`];
      const others = [0, 2].map((li) => `${Math.round(issued.ranges[li][0] * 100)}-in-100 range: ${amount(issued.ranges[li][3], fund)} to ${amount(issued.ranges[li][4], fund)} (held ${in100(facts.held![li].held)} in 100).`);
      const monthIssued = entry?.horizons.find((h) => h.horizon === "month")?.issued ?? null;
      const monthLine = month
        ? month.showRange
          ? monthIssued && month.held
            ? `Monthly: 80-in-100 range for ${longDay(monthIssued.targetDate)}: ${amount(monthIssued.ranges[1][3], fund)} to ${amount(monthIssued.ranges[1][4], fund)} (${basis}), issued ${longDay(monthIssued.originDate)}. Ranges like this held ${in100(month.held[1].held)} in 100.${month.widthLabel ? ` ${upperFirst(month.widthLabel)}.` : ""}`
            : "This month's range could not be issued: the price history did not load or is out of date."
          : noRangeSentence(month)
        : null;
      return line("move", {
        state: "shown",
        pill: { tone: "accent", text: "Range tested" },
        answer,
        caption,
        evidence: [
          { kind: "text", text: `It ended below the range ${in100(facts.held[1].below)} in 100 times and above it ${in100(facts.held[1].above)} in 100.` },
          ...(facts.widthLabel ? [{ kind: "text" as const, text: "Width not shown to beat a constant range: the swing forecast that sets the width was not shown to beat plain yardsticks, so a range of a fixed width might have done as well." }] : []),
          ...others.map((t) => ({ kind: "text" as const, text: t })),
          ...(monthLine ? [{ kind: "text" as const, text: monthLine }] : []),
          ...rangeNotes(fund, facts),
        ],
      });
    }
  }

  // Not covered by a range that may be shown.
  if (market.kind === "equity") {
    return line("move", {
      state: "not-calibrated",
      pill: { tone: "muted", text: "No range" },
      answer: ["No range shown."],
      caption: [stockRanges.site.wording.card, ...(earningsWeekNote(input.today, input.earnings) ? [earningsWeekNote(input.today, input.earnings)!] : [])],
      evidence: [
        ...(LARGE_US.has(market.symbol) ? [] : [{ kind: "text" as const, text: `${stockRanges.site.scope.otherHolding} The test did not cover small or fast-moving stocks, or funds outside the nine.` }]),
        { kind: "text", text: `${SAME_FOR_ALL} Register entry ${stockRanges.registerId}.` },
      ],
    });
  }
  const pairs = rangeCalibration.site.markets.filter((x) => x.cls === "currencies" && x.card === true).map((x) => x.series.replace(/=X$/, ""));
  const caption =
    market.kind === "crypto"
      ? "No weekly range was tested for this coin. For Bitcoin and Ether there was too little clean history to test."
      : market.kind === "fx"
        ? `Weekly ranges were tested on ${pairs.join(", ")}; this pair was not in that test.`
        : "No weekly range was tested for futures contracts.";
  return line("move", { state: "not-covered", pill: { tone: "muted", text: "Not tested" }, answer: ["No range shown."], caption: [caption], evidence: [{ kind: "text", text: SAME_FOR_ALL }] });
}

// ------------------------------------------------------------------ line 3: where could a buy or sell order sit?

export function levelsLine(input: CardInput): CardLine {
  const { market } = input;
  const cls = levelClassOf(market);
  const earlier: Evidence[] = [{ kind: "text", text: EARLIER_CHECK }, { kind: "link", text: "See the earlier check", go: "report" }];
  const asked = "What was tested: whether an order resting a stated distance below the last close (to buy) or above it (to sell), the distance scaled to that market's swing, trades within five trading days about as often as stated.";
  if (levelsFill.void) {
    return line("levels", { state: "void", pill: { tone: "muted", text: "Decided nothing" }, answer: ["No price levels shown."], caption: ["The test's own check of its method failed, so nothing was decided."], evidence: [{ kind: "text", text: asked }, ...earlier] });
  }
  if (!cls) {
    // levelsFill.site.untested and singleStockGuard: distances only with "odds untested"; the card shows no level.
    const word = market.kind === "equity" ? "Odds untested for this stock." : "Odds untested for this market.";
    return line("levels", {
      state: "untested",
      pill: { tone: "muted", text: "Not tested" },
      answer: ["No price levels shown."],
      caption: [word],
      evidence: [{ kind: "text", text: asked }, { kind: "text", text: `Tested on large US companies, six fund classes, three currency pairs and the US stock index; ${market.kind === "crypto" ? "coins were" : market.kind === "futures" ? "futures were" : market.kind === "fx" ? "other currency pairs were" : "other stocks and funds were"} not in it.` }, ...earlier, { kind: "text", text: `Register entry ${levelsFill.registerId}.` }],
    });
  }
  const c = levelsFill.classes.find((x) => x.id === cls);
  const sentence = levelsFill.site.sentences.find((s) => s.kind === cls);
  const row = levelsFill.site.rows.find((r) => r.kind === cls && r.odds === 0.5 && r.side === "buy");
  const scope = cls === "single-stocks"
    ? `Tested on ${row?.symbolsScored.length ?? 28} large US companies (Dow members from 2004), ${row?.fromYear}-${row?.toYear}. For other stocks the odds are untested.`
    : `Tested on ${c ? lowerFirst(c.label) : cls}${row ? `, ${row.fromYear}-${row.toYear}` : ""}.`;
  const verdict = c?.verdict ?? "too few to tell";
  const why = verdict === "too few to tell"
    ? "Too few to tell: the test's own check, on made-up histories where the stated odds were right by construction, did not pass often enough, so the real result cannot be read."
    : verdict === "odds do not hold" ? "Levels like these did not trade as often as stated." : `Verdict: ${verdict}.`;
  if (verdict === "holds as stated") {
    // No class has passed. A pass would need the levels built live from the frozen curve, which this card does not
    // do yet; until then it shows no level rather than an untested one.
    return line("levels", { state: "held-not-built", pill: { tone: "accent", text: "Tested: held as stated" }, answer: ["No price levels shown yet."], caption: ["Price levels for this market held their test; they are not built into this card yet."], evidence: [{ kind: "text", text: asked }, { kind: "text", text: scope }, ...earlier] });
  }
  return line("levels", {
    state: verdict === "too few to tell" ? "too-few" : "did-not-hold",
    pill: { tone: "muted", text: verdict === "too few to tell" ? "Too few to tell" : "Did not hold" },
    answer: ["No price levels shown."],
    caption: [sentence?.line ?? "Not enough clean history to test odds."],
    evidence: [{ kind: "text", text: asked }, { kind: "text", text: scope }, { kind: "text", text: why }, ...earlier, { kind: "text", text: `${SAME_FOR_ALL} Register entry ${levelsFill.registerId}.` }],
  });
}

// ------------------------------------------------------------------ line 4: what does waiting cost?

const COST_WORDS = (cost: number, oneWay: number) => (cost === 0 ? "with no trading cost" : Math.abs(cost - oneWay) < 1e-9 ? "at the stated cost" : Math.abs(cost - 2 * oneWay) < 1e-9 ? "at double the stated cost" : `at a cost of ${cost}%`);

export function waitLine(input: CardInput): CardLine {
  const { market, held } = input;
  const cls = levelClassOf(market);
  const ci = cls ? levelsWait.classes.findIndex((c) => c.id === cls) : -1;
  if (ci < 0) {
    return line("wait", {
      state: "not-tested",
      pill: { tone: "muted", text: "Not tested" },
      answer: ["Not tested for this kind of market."],
      caption: [],
      evidence: [{ kind: "text", text: "The waiting test covered large US companies, six fund classes and three currency pairs. The earlier figure that said waiting for a dip cost buyers money was never registered and is withdrawn." }, { kind: "text", text: `Register entry ${levelsWait.registerId}.` }],
    });
  }
  const c = levelsWait.classes[ci];
  if (c.void) return line("wait", { state: "void", pill: { tone: "muted", text: "Decided nothing" }, answer: ["Not shown."], caption: ["The test's own check of its method failed, so nothing was decided."], evidence: [{ kind: "text", text: `Register entry ${levelsWait.registerId}.` }] });
  const side = held ? "sell" : "buy";
  const row = levelsWait.site.rows.find((r) => r.kind === cls && r.side === side && r.odds === 0.5);
  const otherRow = levelsWait.site.rows.find((r) => r.kind === cls && r.side !== side && r.odds === 0.5);
  const scope = cls === "single-stocks" ? `Tested on large US companies (Dow members from 2004), ${row?.fromYear}-${row?.toYear}` : `Tested on ${lowerFirst(c.label)}, ${row?.fromYear}-${row?.toYear}`;
  // The results file's shape note: NOW is the next open, except for currencies, which trade around the clock and use the last close.
  const now = cls === "currencies" ? "the last close" : "the next open";
  const caption = [`${scope}, against trading at ${now}, counting the times the order never traded, after costs.`];
  const pillText = row?.verdict === "costs" ? "Costs on average" : row?.verdict === "saves" ? "Saves on average" : row?.verdict === "no clear difference" ? "No clear difference" : "Not shown";
  // Every 25 and 75 cell, by its words; the cost readings where they differ (the registered details).
  const details: Evidence[] = c.cells
    .filter((x) => x.p !== 0.5)
    .map((x) => {
      const costs = x.verdictAtCost.map((v) => `${v.verdict} ${COST_WORDS(v.costPct, c.oneWayCostPct)}`);
      const differs = new Set(x.verdictAtCost.map((v) => v.verdict)).size > 1;
      return { kind: "text" as const, text: `An order to ${x.side} ${x.side === "buy" ? "below" : "above"} the price at the ${Math.round(x.p * 100)}-in-100 level: ${differs ? costs.join("; ") : x.verdict}.${differs && x.verdict !== "no clear difference" ? " Most of that gain is the spread saved when the order trades." : ""}` };
    });
  return line("wait", {
    state: row?.siteSentence ? (row.verdict === "no clear difference" ? "no-clear-difference" : row.verdict) : "no-sentence",
    pill: { tone: "muted", text: pillText },
    answer: [row?.siteSentence ?? "Not shown."],
    caption,
    evidence: [
      ...(otherRow?.siteSentence ? [{ kind: "text" as const, text: `For an order to ${otherRow.side} ${otherRow.side === "buy" ? "below" : "above"} the price: ${otherRow.siteSentence}` }] : []),
      ...details,
      { kind: "text", text: "The earlier figure that said waiting for a dip cost buyers money was never registered and is withdrawn." },
      { kind: "text", text: `It says nothing about which way prices go. ${SAME_FOR_ALL} Register entry ${levelsWait.registerId}.` },
    ],
  });
}

export function cardLines(input: CardInput): [CardLine, CardLine, CardLine, CardLine] {
  return [holdLine(input), moveLine(input), levelsLine(input), waitLine(input)];
}

// ------------------------------------------------------------------ the fold: what has been tested about this

export type Group = "Holding and selling" | "How far prices move" | "Price levels and waiting" | "Which way prices go";
export const GROUPS: Group[] = ["Holding and selling", "How far prices move", "Price levels and waiting", "Which way prices go"];
export type TestedRow = {
  /** The register id shown on the row (a ledger key, or a sub-rule id such as century-trend-yearly-1). */
  id: string;
  /** The key in src/lib/test-ledger.ts whose verdict the row shows; null for a row that is not a register entry. */
  ledgerId: string | null;
  group: Group;
  asked: string;
  /** What it found, word for word from its line in sell-tests.ts, or the results file's sentence. */
  found: string[];
  /** What it found for this market's class, where the test was scored class by class. */
  here: string | null;
  /** A fixed pill for a row that is not a register entry; otherwise the ledger's verdict decides. */
  pill: { tone: Tone; text: string } | null;
  /** The sync pass flag, used until the ledger verdict is read. */
  pass: boolean;
};

const LINES = new Map([...SELL_TESTS, ...FORECAST_TESTS].map((t) => [t.id, t]));
const ledgerKey = (id: string) => id.replace(/^(2026-12-01-century-trend-yearly)-\d$/, "$1");

function fromLines(id: string, group: Group, here: string | null = null): TestedRow | null {
  const t = LINES.get(id);
  if (!t) return null;
  return { id, ledgerId: ledgerKey(id), group, asked: t.asked, found: [t.found], here, pill: null, pass: t.pass };
}
function custom(id: string, ledgerId: string | null, group: Group, asked: string, found: string[], pass: boolean, here: string | null = null, pill: TestedRow["pill"] = null): TestedRow {
  return { id, ledgerId, group, asked, found, here, pill, pass };
}

function rangeHere(cls: string | null): string | null {
  const w = cls ? weekFacts(cls) : null;
  return w ? `For ${lowerFirst(w.label)}, weekly: ${w.verdict}${w.widthLabel ? `, ${w.widthLabel}` : ""}.` : null;
}
function swingHere(cls: string | null): string | null {
  const c = cls ? swingSize.cells.find((x) => x.cls === cls && x.horizon === "week") : null;
  return c ? `For ${lowerFirst(c.label)}, weekly: ${c.verdict}.` : null;
}

/**
 * A test scored class by class shows the verdict for THIS market's class on its pill, not the test's overall verdict:
 * a test that passed for bond funds must not read "Passed" on a stock's card. `verdict` is the class's own verdict
 * string from the results file; null means this market was not in the test.
 */
const NOT_HERE: TestedRow["pill"] = { tone: "muted", text: "Not tested here" };
function classPill(verdict: string | null): { pill: NonNullable<TestedRow["pill"]>; pass: boolean } {
  if (verdict == null) return { pill: NOT_HERE!, pass: false };
  const v = verdict.toLowerCase();
  if (v.startsWith("passes") || v === "calibrated" || v === "holds as stated") return { pill: { tone: "accent", text: "Passed" }, pass: true };
  if (v === "too few to tell") return { pill: { tone: "muted", text: "Too few to tell" }, pass: false };
  if (v === "void" || v === "decided nothing") return { pill: { tone: "muted", text: "Decided nothing" }, pass: false };
  if (v === "no clear difference") return { pill: { tone: "muted", text: "No clear difference" }, pass: false };
  if (v === "costs") return { pill: { tone: "muted", text: "Costs on average" }, pass: true };
  if (v === "saves") return { pill: { tone: "muted", text: "Saves on average" }, pass: true };
  return { pill: { tone: "muted", text: "Did not pass" }, pass: false };
}
function scoped(row: TestedRow | null, verdict: string | null, here?: string | null): TestedRow | null {
  if (!row) return null;
  const { pill, pass } = classPill(verdict);
  return { ...row, pill, pass, here: here === undefined ? row.here : here };
}

/** The registered tests that speak to this market, grouped, with the earlier unregistered check always last. */
export function testedAbout(market: CardMarket, opts: { held?: boolean; holdingNote?: { headline: string; why: string[] } | null } = {}): TestedRow[] {
  const key = keyOf(market);
  const nine = NINE.includes(key as (typeof NINE)[number]);
  const rangeCls = marketFor(key)?.cls ?? null;
  const lvl = levelClassOf(market);
  const rows: Array<TestedRow | null> = [];
  const fillLabel = lvl ? levelsFill.classes.find((c) => c.id === lvl)?.label : null;
  const waitClass = lvl ? levelsWait.classes.find((c) => c.id === lvl) : undefined;
  const waitRow = lvl ? levelsWait.site.rows.find((r) => r.kind === lvl && r.side === (opts.held ? "sell" : "buy") && r.odds === 0.5) : undefined;
  const levelRows = () => {
    const fill = lvl ? levelsFill.classes.find((c) => c.id === lvl) : undefined;
    rows.push(scoped(fromLines(levelsFill.registerId, "Price levels and waiting"), fill ? fill.verdict : null, fillLabel && fill ? `For ${lowerFirst(fillLabel)}: ${fill.verdict}.` : "This market was not in the test."));
    rows.push(scoped(fromLines(levelsWait.registerId, "Price levels and waiting"), waitClass ? (waitClass.void ? "void" : (waitRow?.verdict ?? null)) : null, waitClass && waitRow ? `For ${lowerFirst(waitClass.label)}, at the level a card would use: ${waitRow.verdict}.` : "This market was not in the test."));
  };
  // The weekly cells of the two how-far tests for the class this market was actually scored in (null: not in them).
  const swingVerdict = rangeCls ? (swingSize.cells.find((x) => x.cls === rangeCls && x.horizon === "week")?.verdict ?? null) : null;
  const rangeVerdict = rangeCls ? (weekFacts(rangeCls)?.verdict ?? null) : null;

  if (nine) {
    rows.push(custom(matchedRisk.registerId, matchedRisk.registerId, "Holding and selling", "Does the ten-month rule do more than simply holding less stock?", [`${upperFirst(matchedRisk.verdict)}.`], matchedRisk.pass === true));
    for (const t of SELL_TESTS) if (t.id !== levelsWait.registerId) rows.push(fromLines(t.id, "Holding and selling"));
    rows.push(fromLines("2026-12-02-xasset-swing-within-v2", "Holding and selling"));
    rows.push(fromLines("2026-12-02-xasset-flip-recal-v2", "Holding and selling"));
    rows.push(custom("2026-11-30-fund-entry-exit", "2026-11-30-fund-entry-exit", "Holding and selling", "For the nine funds, is there a better moment to get in, or a better way to get out, than the month-end check?", [], false));
    rows.push(custom("2026-11-30-pullback-corrected", "2026-11-30-pullback-corrected", "Holding and selling", "Does buying a fund on a pullback day inside an uptrend earn more than buying on any uptrend day?", [
      "The entry test that used the chart's old 1.5× and 2.2× lines did not replicate, so they are not prices to aim at.",
      "The green line was not a price target.",
    ], false));
    if (opts.holdingNote) rows.push(custom("holding-readings", null, "Holding and selling", `What the site's other readings say about this holding: ${opts.holdingNote.headline}`, opts.holdingNote.why, false, null, { tone: "muted", text: "A description" }));
    rows.push(scoped(fromLines(swingSize.registerId, "How far prices move", swingHere(rangeCls)), swingVerdict));
    rows.push(scoped(custom("2026-12-02-range-calibration", "2026-12-02-range-calibration", "How far prices move", "Not a way to buy or sell, but a forecast: do weekly ranges of how far a market may move hold as often as they say?", [], rangeCalibration.pass === true, rangeHere(rangeCls)), rangeVerdict));
    if (stockFundRange.site.classes.some((c) => c.funds.includes(key))) {
      const c = stockFundRange.site.classes.find((x) => x.funds.includes(key))!;
      rows.push(scoped(fromLines(stockFundRange.registerId, "How far prices move"), c.void ? "void" : c.verdict, `For ${c.cls === "us-stock-funds" ? "US" : "foreign"} stock funds: ${c.verdict}.`));
    }
    if (optionsSwing.cells.some((c) => String(c.market).includes(key))) rows.push(custom(optionsSwing.registerId, optionsSwing.registerId, "How far prices move", "Not a way to buy or sell, but a forecast: does the options market's own swing figure forecast next week's or next month's move better than the model?", [], optionsSwing.pass === true));
    if (opts.held) rows.push(fromLines("2026-12-02-portfolio-comovement", "How far prices move"));
    levelRows();
    rows.push(custom("2026-12-01-turn-of-month", "2026-12-01-turn-of-month", "Which way prices go", "Do US stocks earn more around the turn of the month than on other days?", [], false));
  } else if (market.kind === "equity") {
    const outside = outsideCheck();
    rows.push(custom("strongest-tenth", null, "Holding and selling", "The strongest-tenth list: do this month's strongest stocks keep beating the average?", [outside.note, ...(opts.holdingNote ? [`For this holding: ${opts.holdingNote.headline}.`, ...opts.holdingNote.why] : [])], outside.confirmed, null, outside.confirmed ? { tone: "accent", text: "Held on complete data" } : { tone: "muted", text: "Lead, not proven" }));
    rows.push(custom(swingSize.registerId, null, "How far prices move", "Not a way to buy or sell, but a forecast: can the size of next week's move be forecast?", ["Single stocks were not in this test."], false, null, { tone: "muted", text: "Not tested on single stocks" }));
    rows.push(fromLines(stockRanges.registerId, "How far prices move"));
    levelRows();
    rows.push(custom("2026-12-01-short-horizon-signals", "2026-12-01-short-horizon-signals", "Which way prices go", "Do published signals meant to catch a stock just before it moves beat the market over the next month?", [], false));
    rows.push(custom("2026-11-30-published-signals", "2026-11-30-published-signals", "Which way prices go", "Do the best-evidenced published stock signals still beat the market since 2001, on complete data?", [], false));
    rows.push(custom("2026-12-01-lowvar-alpha", "2026-12-01-lowvar-alpha", "Which way prices go", "Do the calmest US stocks earn more than their market exposure explains?", [], false));
    rows.push(custom("2026-12-01-turn-of-month", "2026-12-01-turn-of-month", "Which way prices go", "Do US stocks earn more around the turn of the month than on other days?", [], false));
  } else {
    if (market.kind !== "futures") {
      // A coin or pair outside the scored ones says so, rather than borrowing the class's verdict.
      const notIn = rangeCls ? undefined : market.kind === "crypto" ? "This coin was not in the test; it covered Bitcoin and Ether." : "This pair was not in the test.";
      rows.push(scoped(fromLines(swingSize.registerId, "How far prices move", swingHere(rangeCls)), swingVerdict, notIn));
      rows.push(scoped(custom("2026-12-02-range-calibration", "2026-12-02-range-calibration", "How far prices move", "Not a way to buy or sell, but a forecast: do weekly ranges of how far a market may move hold as often as they say?", [], rangeCalibration.pass === true, rangeHere(rangeCls)), rangeVerdict, notIn));
    }
    if (opts.holdingNote) rows.push(custom("holding-readings", null, "Holding and selling", `What the site's other readings say about this holding: ${opts.holdingNote.headline}`, opts.holdingNote.why, false, null, { tone: "muted", text: "A description" }));
    levelRows();
    if (market.kind === "futures") rows.push(custom("futures-none", null, "Holding and selling", "No buy or sell rule was tested for futures contracts.", [], false, null, { tone: "muted", text: "Not tested" }));
  }
  rows.push(custom("earlier-levels-check", null, "Price levels and waiting", "An earlier check of price levels (not registered)", ["Its method was chosen on the same 2023-2026 data it was scored on, so it carries no figure here. It stays on the Tests page, labelled."], false, null, { tone: "muted", text: "Not registered" }));
  const out = rows.filter((r): r is TestedRow => r != null);
  // Grouped in the fixed order, the earlier check last.
  return GROUPS.flatMap((g) => out.filter((r) => r.group === g && r.id !== "earlier-levels-check")).concat(out.filter((r) => r.id === "earlier-levels-check"));
}

/** The pill a ledger verdict shows on the card (src/lib/test-ledger.ts Verdict). */
export function verdictPill(verdict: string): { tone: Tone; text: string } {
  switch (verdict) {
    case "passed": return { tone: "accent", text: "Passed" };
    case "passed in part": return { tone: "accent", text: "Passed in part" };
    case "did not pass": return { tone: "muted", text: "Did not pass" };
    case "too few to tell": return { tone: "muted", text: "Too few to tell" };
    case "void": return { tone: "muted", text: "Decided nothing" };
    case "withdrawn": return { tone: "muted", text: "Withdrawn" };
    case "descriptive record": return { tone: "muted", text: "A record, no verdict" };
    case "running": return { tone: "muted", text: "Running, not yet decided" };
    case "will not be run": return { tone: "muted", text: "Will not be run" };
    case "not yet run": return { tone: "muted", text: "Not yet run" };
    default: return { tone: "muted", text: "See the Tests page" };
  }
}

export const TESTED_FOOTER = "These are the same for everyone who opens this page. They know nothing about your taxes, your other holdings or what you can afford to lose. Not advice.";
