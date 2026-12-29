// "What the evidence says" (insights round, owner 2026-12-12: "make sure we are actually producing actionable
// insights"). One block per stock: each INDEPENDENT family of evidence the site stores, with the family's reading
// now, its direction, the registered test that judged it, and its as-of; then how many families are active and how
// many point the same way. The rules of every family are fixed here and written into the register entry
// 2026-12-12-confluence-forward BEFORE any outcome was read, so the block on the page and the forward record use the
// same arithmetic.
//
// What this is NOT: a claim that agreement predicts anything. That claim is the registered test's, and until it is
// judged the block is labelled context. No family here is new data: each reads a store another step already fills.
// A model that is built from several families' inputs (the big-move chance) is shown beside the families and is
// never counted as one (the same evidence reached by a second route is not a second piece of evidence).
//
// Pure: no database, no network, no clock, no runtime import. evidence.server.ts reads the stores and calls these.

import type { Tab } from "./nav.ts";
import { signedMinus } from "./signed-text.ts";

export const CONFLUENCE_ID = "2026-12-12-confluence-forward";
export const CONFLUENCE_KIND = "confluence-day";
export const CONFLUENCE_TALLY_KEY = "confluence-tally";

/** Every constant of the registered rule. Changing one is a new version and a new register entry. */
export const EVIDENCE_RULE = Object.freeze({
  version: "confluence-v1",
  /** Entry is the close of the session after the record's session D (every reading was stored before it); the outcome close is this many sessions after the entry. */
  horizon: 10,
  /** Daily log returns behind the stock's own swing (the sessions up to and including D), and the fewest allowed. */
  sigmaSessions: 60,
  sigmaMin: 40,
  /** Size arm: stocks with this many families active, against stocks with at most `quietMax`. */
  activeMin: 3,
  quietMax: 1,
  /** Direction arms: this many families pointing one way and none the other. */
  agreeMin: 2,
  /** Round-trip cost charged to the up arm. */
  cost: 0.005,
  /** A session counts for an arm with at least this many stocks in the group and in the comparison group. */
  minGroup: 5,
  minQuiet: 30,
  /** Judged at this many counted sessions, or on the end day with at least `minSessions`. */
  judgeAt: 120,
  minSessions: 60,
  endDay: "2027-12-31",
  /** Newey-West lag: outcomes of neighbouring sessions overlap by horizon - 1 sessions. */
  lag: 9,
  passT: 2,
  /** Family windows. */
  congressDays: 30,
  form4Days: 91,
  form4FreshDays: 7,
  newsFreshDays: 3,
  growthFreshDays: 120,
  /** A stored close more than this factor from the previous stored close drops the stock from that day's grade. */
  splitFactor: 2,
});

export type FamilyId = "price" | "fundamentals" | "positioning" | "insiders" | "news" | "catalyst";
export const FAMILY_IDS: readonly FamilyId[] = ["price", "fundamentals", "positioning", "insiders", "news", "catalyst"];

/**
 * up / down: the family's reading points that way. either: the family is active and says a larger move is likelier,
 * not which way. mixed: its own parts point both ways. quiet: read, and nothing unusual. unread: nothing stored for
 * this stock, so the family says nothing (it is never counted as quiet agreement).
 */
export type Lean = "up" | "down" | "either" | "mixed" | "quiet" | "unread";
export const isActive = (l: Lean) => l === "up" || l === "down" || l === "either" || l === "mixed";

export type FamilyMeta = {
  id: FamilyId;
  label: string;
  /** What the family reads, in plain words. */
  reads: string;
  /** The registered tests that judged this family's readings (the first decides the badge). */
  registerIds: readonly string[];
  /** What those tests found, in one honest line (figures are the results files' own; checked by evidence.test.ts). */
  record: string;
  /** The page with the detail. */
  tab: Tab;
};

export const FAMILIES: Readonly<Record<FamilyId, FamilyMeta>> = {
  price: {
    id: "price",
    label: "Price and volume",
    reads: "the nightly scan's flags for the last session: an unusually large one-day rise or fall, a 63-session high or low",
    registerIds: ["2026-12-06-indicator-direction-baselines", "2026-12-08-swing-setups-history"],
    record: "Chart readings did not tell next week's direction (did not pass); no swing setup beat the average stock after costs.",
    tab: "swing",
  },
  fundamentals: {
    id: "fundamentals",
    label: "Revenue growth",
    reads: "the growth card's estimate from the company's SEC quarters",
    registerIds: ["2026-12-08-revgrowth-a-keeps-growing-history", "2026-12-08-revgrowth-c-next-quarter-range-history"],
    record: "The chance that revenue keeps growing ranks companies well but did not pass (its numbers are off in the worst tenth); the next-quarter range passed.",
    tab: "cheap",
  },
  positioning: {
    id: "positioning",
    label: "Options and short positioning",
    reads: "the last session's call and put volume against other stocks (top or bottom fifth), and the short squeeze watch",
    registerIds: ["2026-12-05-options-lean-history", "2026-12-07-squeeze-rebuilt-history"],
    record: "Heaviest call buying passed in part: ahead of the average stock over the next 20 sessions on history, before costs, and not over 5; heavy put buying showed no edge. The rebuilt squeeze score passed: its likely group reached +25% in 10 sessions more often than all stocks, and fell 25% more often too.",
    tab: "options",
  },
  insiders: {
    id: "insiders",
    label: "Insiders and politicians",
    reads: "House members' disclosed trades in the last 30 days, and officers' and directors' Form 4 purchases and sales in the last 91 days where the site has read them",
    registerIds: ["2026-12-07-congress-trades-history", "2026-12-08-sig-11-opportunistic-insider-buys"],
    record: "Copying House members' disclosed buys lost to SPY after costs (did not pass). Insider buying is written down as a test and has not been run.",
    tab: "congress",
  },
  news: {
    id: "news",
    label: "News and coverage",
    reads: "the tone of the newest stored headlines, and whether coverage is far above the stock's usual",
    registerIds: ["2026-12-06-sentiment-agreement-forward", "2026-12-08-coverage-spike-forward"],
    record: "Untested: both forward records are still filling.",
    tab: "events",
  },
  catalyst: {
    id: "catalyst",
    label: "Catalyst ahead",
    reads: "an earnings report dated inside the next 10 sessions",
    registerIds: ["2026-12-07-catalyst-range-coverage", "2026-12-07-catalyst-size-history"],
    record: "In earnings weeks the usual 80% weekly range held 61.9% of the time against 83.2% in other weeks (passed in part; every listed report counted); the size score ranks how big the report move is (passed). Neither says which way.",
    tab: "equity",
  },
};

export type FamilyReading = {
  id: FamilyId;
  lean: Lean;
  /** What the stored reading is, in plain words. */
  text: string;
  /** What would flip or clear this family's reading. */
  wouldChange: string;
  source: string;
  asOf: string | null;
};

// ------------------------------------------------------------------ the six rules

export type PriceIn = { day: string; surge: boolean; plunge: boolean; high63: boolean; low63: boolean; ret1: number | null; ret20: number | null } | null | undefined;

const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? null : `${signedMinus(x * 100, d)}%`);

export function priceFamily(p: PriceIn): FamilyReading {
  const source = "the site's nightly scan of stored closes";
  if (!p) return { id: "price", lean: "unread", text: "The nightly scan holds no row for this stock's last session.", wouldChange: "A scan row for the session.", source, asOf: null };
  const ups = [p.surge ? "an unusually large one-day rise" : null, p.high63 ? "a 63-session high" : null].filter((x): x is string => !!x);
  const downs = [p.plunge ? "an unusually large one-day fall" : null, p.low63 ? "a 63-session low" : null].filter((x): x is string => !!x);
  const moves = [pct(p.ret1) ? `${pct(p.ret1)} on the day` : null, pct(p.ret20) ? `${pct(p.ret20)} over 20 sessions` : null].filter(Boolean).join(", ");
  const lean: Lean = ups.length && downs.length ? "mixed" : ups.length ? "up" : downs.length ? "down" : "quiet";
  const text = lean === "quiet" ? `Nothing unusual at the last close${moves ? ` (${moves})` : ""}.` : `${[...ups, ...downs].join(" and ")} at the last close${moves ? ` (${moves})` : ""}.`.replace(/^./, (c) => c.toUpperCase());
  const wouldChange = lean === "quiet" ? "A one-day move far outside the stock's usual, or a new 63-session high or low." : "The flag is for one session: it clears at the next close unless the move repeats.";
  return { id: "price", lean, text, wouldChange, source, asOf: p.day };
}

export type GrowthIn = { slot: string; madeAt: string; cls: string | null; growthNow: number | null; pGrow: number | null; pPace: number | null } | null | undefined;

/** The growth card's own words (revgrowth-card.ts verdictWords, the registered thresholds), kept in step by a test. */
export function growthWords(e: { growthNow: number | null; pGrow: number | null; pPace: number | null }): string | null {
  if (e.pGrow == null || e.growthNow == null) return null;
  if (e.growthNow <= 0) return e.pGrow >= 0.5 ? "may return to growth" : "likely to keep shrinking";
  if (e.pGrow >= 0.8) {
    if (e.pPace != null && e.pPace >= 0.6) return "likely to continue";
    if (e.pPace != null && e.pPace < 0.4) return "likely to keep growing but slow sharply";
    return "likely to keep growing, pace uncertain";
  }
  return e.pGrow >= 0.5 ? "more likely than not to keep growing" : "at risk of turning negative";
}
const GROWTH_UP: readonly string[] = ["likely to continue", "likely to keep growing, pace uncertain"];
const GROWTH_DOWN: readonly string[] = ["at risk of turning negative", "likely to keep shrinking", "likely to keep growing but slow sharply"];

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86400_000);

/** What the growth card on the same page reads now (growth-card.server.ts growthCardFor), for the display only. */
export type GrowthCardSays = { verdict: string | null; chance: string | null; range: string | null; why: string | null; readAt: string | null };

/**
 * DISPLAY ONLY (2026-12-12, after the first live check): the family's reading beside what the growth card on the same
 * page says, so the two never disagree in silence. The lean is NOT changed: rule confluence-v1 counts only a
 * written-down 'revgrowth-est' estimate, and the forward record keeps counting exactly that. When no estimate is
 * stored the line now says so, says the family is out of the count, and quotes the card; when one is stored and the
 * card (worked from the newest stored figures) reads differently, the card's words are added.
 */
export function growthBeside(r: FamilyReading, card: GrowthCardSays | null): FamilyReading {
  if (r.id !== "fundamentals" || !card) return r;
  const says = card.verdict ? `${card.verdict}${card.chance ? ` (${card.chance})` : ""}${card.range ? `; ${card.range}` : ""}` : null;
  if (r.lean === "unread") {
    if (!says) return card.why ? { ...r, text: `${r.text.replace(/\.$/, "")}: ${card.why.replace(/\.$/, "")}.` } : r;
    return { ...r, text: `Not counted: no written-down growth estimate is stored for this company, so this family stays out of the count above and out of the forward record. The growth card on this page, worked from the company's stored quarterly figures, reads: ${says}.`, wouldChange: "A written-down estimate for this company (they are written for companies in the revenue-growth forward test), or a new version of this record's rule that counts the growth card's own reading.", asOf: card.readAt?.slice(0, 10) ?? r.asOf };
  }
  if (says && card.verdict && !r.text.includes(card.verdict)) return { ...r, text: `${r.text} The growth card on this page, worked from the newest stored figures, now reads: ${says}; the count above uses the written-down estimate.` };
  return r;
}

/**
 * A fund's page (stocks6, 2026-12-14; the live check read SPY's block as "No growth estimate is stored for this
 * company" and "No earnings calendar read is stored for this stock"): the two company-only families say they do not
 * apply to a fund instead of sounding like a gap. Words only: the lean stays "unread", so the count, the headline and
 * the forward record (rule confluence-v1) are unchanged.
 */
export function fundWords(r: FamilyReading, fund: boolean): FamilyReading {
  if (!fund || r.lean !== "unread") return r;
  if (r.id === "fundamentals") return { ...r, text: "Does not apply: this is a fund, not a company, so there is no revenue growth estimate. Out of the count above.", wouldChange: "Nothing: a fund files no quarterly revenue.", source: "the listing directory (fund flag)" };
  if (r.id === "catalyst") return { ...r, text: "Does not apply: a fund reports no earnings. Its holdings' reports are on their own pages. Out of the count above.", wouldChange: "Nothing: a fund has no earnings date.", source: "the listing directory (fund flag)" };
  return r;
}

export function growthFamily(g: GrowthIn, day: string): FamilyReading {
  const source = "the growth card's estimate (SEC quarterly revenue)";
  const none = (text: string): FamilyReading => ({ id: "fundamentals", lean: "unread", text, wouldChange: "A stored estimate from the company's own quarterly figures.", source, asOf: g?.madeAt?.slice(0, 10) ?? null });
  if (!g) return none("No growth estimate is stored for this company.");
  if (daysBetween(g.madeAt, day) > EVIDENCE_RULE.growthFreshDays) return none(`The stored growth estimate is from ${g.madeAt.slice(0, 10)}, too old to count.`);
  if (g.cls && g.cls !== "ok") return none("The company's quarters do not support an estimate (a very small base, a one-off jump or too few quarters).");
  const words = growthWords(g);
  if (!words) return none("The stored estimate has no chance to read.");
  const chance = g.pGrow == null ? "" : ` (${Math.round(g.pGrow * 100)} in 100 that next quarter beats the same quarter a year ago)`;
  const lean: Lean = GROWTH_UP.includes(words) ? "up" : GROWTH_DOWN.includes(words) ? "down" : "quiet";
  return { id: "fundamentals", lean, text: `Revenue growth: ${words}${chance}. A reading about the business, not the share price.`, wouldChange: "The next quarterly report: the estimate is redone when a new quarter is filed.", source, asOf: g.madeAt.slice(0, 10) };
}

export type PositioningIn = {
  /** The stock's place among stocks with enough contracts that session, or null when it had too few or none. */
  options: { day: string; fifth: "top" | "bottom" | null; share: number } | null;
  /** Whether an options day is stored at all. */
  optionsDay: string | null;
  squeeze: { day: string | null; watch: boolean; score: number | null } | null;
};

export function positioningFamily(p: PositioningIn): FamilyReading {
  const source = "OCC daily option volume; the site's short squeeze watch (FINRA short interest and short volume)";
  const asOf = p.options?.day ?? p.squeeze?.day ?? p.optionsDay;
  if (!p.optionsDay && !p.squeeze) return { id: "positioning", lean: "unread", text: "No option volume and no short-squeeze reading is stored for this stock.", wouldChange: "A stored option day or a squeeze score.", source, asOf: null };
  const o = p.options?.fifth ?? null;
  const share = p.options ? `${Math.round(p.options.share * 100)}% of contracts were calls` : null;
  const parts: string[] = [];
  if (o === "top") parts.push(`Call buying in the top fifth of stocks (${share})`);
  else if (o === "bottom") parts.push(`Put buying in the top fifth of stocks (${share})`);
  else if (p.options) parts.push(`Option volume balanced (${share})`);
  else if (p.optionsDay) parts.push("Too few option contracts traded to read a lean");
  if (p.squeeze?.watch) parts.push(`on the short squeeze watch${p.squeeze.score != null ? ` (score ${p.squeeze.score.toFixed(1)})` : ""}: larger moves both ways`);
  const lean: Lean = o === "top" ? "up" : o === "bottom" ? "down" : p.squeeze?.watch ? "either" : "quiet";
  return { id: "positioning", lean, text: `${parts.join("; ")}.`, wouldChange: lean === "quiet" ? "Call or put volume moving into the top fifth of stocks, or the stock joining the squeeze watch." : "Option volume is read each session: the lean changes when the call share leaves the top or bottom fifth.", source, asOf };
}

export type InsidersIn = {
  /** House disclosures filed in the window, by transaction side; null when the table could not be read. */
  congress: { buys: number; sells: number; newest: string | null } | null;
  /** Form 4 purchases and sales by transaction day in the window, where a read is stored and fresh; else null. */
  form4: { bought: number; sold: number; readAt: string } | null;
};

export function insidersFamily(i: InsidersIn): FamilyReading {
  const source = "House financial disclosures; SEC Form 4 (where the site has read this company)";
  if (!i.congress && !i.form4) return { id: "insiders", lean: "unread", text: "No disclosure store could be read for this stock.", wouldChange: "A stored read.", source, asOf: null };
  const buys = (i.congress?.buys ?? 0) + (i.form4?.bought ?? 0);
  const sells = (i.congress?.sells ?? 0) + (i.form4?.sold ?? 0);
  const parts: string[] = [];
  if (i.congress) parts.push(i.congress.buys || i.congress.sells ? `House members disclosed ${i.congress.buys} ${i.congress.buys === 1 ? "purchase" : "purchases"} and ${i.congress.sells} ${i.congress.sells === 1 ? "sale" : "sales"} in ${EVIDENCE_RULE.congressDays} days` : `no House disclosure in ${EVIDENCE_RULE.congressDays} days`);
  parts.push(i.form4 ? `insiders reported ${i.form4.bought} open-market ${i.form4.bought === 1 ? "purchase" : "purchases"} and ${i.form4.sold} ${i.form4.sold === 1 ? "sale" : "sales"} in ${EVIDENCE_RULE.form4Days} days` : "Form 4 filings not read for this company in the last week (open the Company tab to read them)");
  const lean: Lean = buys && sells ? "mixed" : buys ? "up" : sells ? "down" : "quiet";
  const text = `${parts.join("; ")}.`.replace(/^./, (c) => c.toUpperCase());
  return { id: "insiders", lean, text, wouldChange: lean === "quiet" ? "A new disclosed purchase or sale." : "Disclosures leave the window after 30 days (House) and 91 days (Form 4); a trade on the other side makes the reading mixed.", source, asOf: i.congress?.newest ?? i.form4?.readAt.slice(0, 10) ?? null };
}

export type NewsIn = {
  tone: { label: "leaning good" | "mixed" | "leaning bad" | "–"; count: number | null; readAt: string } | null;
  spike: { z: number; n24: number; at: string } | null;
  /** Whether the coverage store was read (a stock not in it is simply not spiking). */
  coverageRead: boolean;
};

export function newsFamily(n: NewsIn, day: string): FamilyReading {
  const source = "stored headlines for this stock; the site's coverage counts";
  const fresh = n.tone && daysBetween(n.tone.readAt, day) <= EVIDENCE_RULE.newsFreshDays ? n.tone : null;
  if (!fresh && !n.spike) {
    const why = n.tone ? `The newest headline read is from ${n.tone.readAt.slice(0, 10)}, too old to count` : "No headlines have been read for this stock";
    return { id: "news", lean: n.coverageRead && n.tone ? "quiet" : "unread", text: `${why}${n.coverageRead ? "; coverage is not above its usual" : ""}.`, wouldChange: "A fresh headline read, or coverage far above the stock's usual.", source, asOf: n.tone?.readAt.slice(0, 10) ?? null };
  }
  const parts: string[] = [];
  if (fresh && fresh.label !== "–") parts.push(`headlines ${fresh.label}${fresh.count != null ? ` (${fresh.count} read)` : ""}`);
  else if (fresh) parts.push("too few headlines to read a tone");
  if (n.spike) parts.push(`coverage far above usual (${n.spike.n24} stories in 24 hours, ${n.spike.z.toFixed(1)} standard deviations above its own usual)`);
  const lean: Lean = fresh?.label === "leaning good" ? "up" : fresh?.label === "leaning bad" ? "down" : fresh?.label === "mixed" ? "mixed" : n.spike ? "either" : "quiet";
  const text = `${parts.join("; ")}.`.replace(/^./, (c) => c.toUpperCase());
  return { id: "news", lean, text, wouldChange: "Headlines are re-read as they land: the tone follows the newest stories, and a coverage spike clears when the count falls back.", source, asOf: (n.spike?.at ?? fresh?.readAt ?? "").slice(0, 10) || null };
}

export type CatalystIn = { earnings: { date: string; confirmed: boolean } | null; read: boolean; at: string | null; windowEnd: string };

export function catalystFamily(c: CatalystIn, day: string): FamilyReading {
  const source = "the site's stored earnings calendar";
  if (!c.read) return { id: "catalyst", lean: "unread", text: "No earnings calendar read is stored for this stock.", wouldChange: "A stored calendar read.", source, asOf: c.at?.slice(0, 10) ?? null };
  const inside = !!c.earnings && c.earnings.date > day && c.earnings.date <= c.windowEnd;
  if (!inside) return { id: "catalyst", lean: "quiet", text: c.earnings ? `Next earnings report ${c.earnings.date}, outside the next ${EVIDENCE_RULE.horizon} sessions.` : `No earnings report dated in the next ${EVIDENCE_RULE.horizon} sessions.`, wouldChange: "An earnings date moving inside the next 10 sessions.", source, asOf: c.at?.slice(0, 10) ?? null };
  return { id: "catalyst", lean: "either", text: `Earnings report ${c.earnings!.date}${c.earnings!.confirmed ? "" : " (not confirmed by the company)"}, inside the next ${EVIDENCE_RULE.horizon} sessions: a larger move than usual is likelier, either way.`, wouldChange: "The report itself, or the company moving the date.", source, asOf: c.at?.slice(0, 10) ?? null };
}

// ------------------------------------------------------------------ the count

export type Confluence = {
  /** Families with a stored reading (not "unread"). */
  read: number;
  active: number;
  up: number;
  down: number;
  either: number;
  mixed: number;
  /** "up" or "down" when at least agreeMin families point that way and none the other; else null. */
  agree: "up" | "down" | null;
  /** In the registered size arm's group (activeMin or more active). */
  big: boolean;
  /** In the comparison group (at most quietMax active). */
  quiet: boolean;
};

export function confluenceOf(leans: readonly Lean[]): Confluence {
  const n = (l: Lean) => leans.filter((x) => x === l).length;
  const up = n("up"), down = n("down"), either = n("either"), mixed = n("mixed");
  const active = up + down + either + mixed;
  const agree = up >= EVIDENCE_RULE.agreeMin && down === 0 ? "up" : down >= EVIDENCE_RULE.agreeMin && up === 0 ? "down" : null;
  return { read: leans.length - n("unread"), active, up, down, either, mixed, agree, big: active >= EVIDENCE_RULE.activeMin, quiet: active <= EVIDENCE_RULE.quietMax };
}

/** The block's headline, in words that claim nothing the test has not shown. */
export function headline(c: Confluence): string {
  const of = FAMILY_IDS.length;
  if (c.read === 0) return "No family of evidence has a stored reading for this stock yet.";
  const lead = `${c.active} of ${of} independent families of evidence ${c.active === 1 ? "is" : "are"} active`;
  const dir = c.up || c.down ? `${c.up} ${c.up === 1 ? "points" : "point"} up, ${c.down} down` : "none points a direction";
  const size = c.either ? `, ${c.either} ${c.either === 1 ? "says" : "say"} only that a larger move is likelier` : "";
  const mixed = c.mixed ? `, ${c.mixed} mixed` : "";
  const unread = of - c.read ? ` ${of - c.read} ${of - c.read === 1 ? "has" : "have"} nothing stored and ${of - c.read === 1 ? "says" : "say"} nothing.` : "";
  return `${lead}: ${dir}${size}${mixed}.${unread}`;
}

/** What would change the count, in plain words: the nearest things that add or remove an active or agreeing family. */
export function whatWouldChange(readings: readonly FamilyReading[]): string[] {
  const out: string[] = [];
  const c = confluenceOf(readings.map((r) => r.lean));
  const act = readings.filter((r) => isActive(r.lean));
  if (c.up && c.down) out.push("The families disagree on direction. A reading on one side clearing would leave the other unopposed.");
  for (const r of act) out.push(`${FAMILIES[r.id].label}: ${r.wouldChange}`);
  const unread = readings.filter((r) => r.lean === "unread");
  if (unread.length) out.push(`Not read yet: ${unread.map((r) => FAMILIES[r.id].label.toLowerCase()).join(", ")}. A stored reading there could add to either side.`);
  if (!act.length) out.push("Any family turning active: the list above says what each one watches for.");
  return out;
}

// ------------------------------------------------------------------ the forward record (register 2026-12-12-confluence-forward)

const CODE: Record<Lean, string> = { up: "u", down: "d", either: "e", mixed: "m", quiet: "q", unread: "-" };
const LEAN_OF: Record<string, Lean> = { u: "up", d: "down", e: "either", m: "mixed", q: "quiet", "-": "unread" };

/** One stock with at least one active family on one session: [symbol, six letters in FAMILY_IDS order]. */
export type RecRow = [string, string];
/** `rest`: the other scanned stocks (no active family), symbols joined by single spaces. rows + rest is the session's universe. */
export type DayDetail = { v: string; day: string; rows: RecRow[]; rest: string; families: readonly FamilyId[]; note: string | null; writtenAt: string };

export const packLeans = (leans: readonly Lean[]): string => leans.map((l) => CODE[l]).join("");
export const unpackLeans = (s: string): Lean[] => [...s].map((c) => LEAN_OF[c] ?? "unread");

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** The stock's own daily swing: the standard deviation of its last sigmaSessions daily log returns up to D. */
export function ownSigma(closes: readonly number[]): number | null {
  const c = closes.slice(-(EVIDENCE_RULE.sigmaSessions + 1));
  const r: number[] = [];
  for (let i = 1; i < c.length; i++) {
    if (!(c[i] > 0) || !(c[i - 1] > 0)) return null;
    const ratio = c[i] / c[i - 1];
    if (ratio > EVIDENCE_RULE.splitFactor || ratio < 1 / EVIDENCE_RULE.splitFactor) return null;
    r.push(Math.log(ratio));
  }
  if (r.length < EVIDENCE_RULE.sigmaMin) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - m) * (b - m), 0) / (r.length - 1);
  return v > 0 ? Math.sqrt(v) : null;
}

export type StockOutcome = { symbol: string; leans: Lean[]; /** Outcome close over entry close, minus 1. */ ret: number; /** |log return| over sigma * sqrt(horizon). */ size: number };

export type DayOutcome = {
  day: string;
  outDay: string;
  scored: number;
  dropped: number;
  /** Size arm: mean size in own-swing units for the active group and the quiet group. */
  big: { n: number; mean: number | null };
  quiet: { n: number; mean: number | null };
  /** All scored stocks' mean return over the horizon (the same-day average). */
  avgRet: number | null;
  up: { n: number; mean: number | null };
  down: { n: number; mean: number | null };
};

/** One session's grade from each scored stock's outcome. Pure. */
export function gradeDay(day: string, outDay: string, stocks: readonly StockOutcome[], dropped: number): DayOutcome {
  const cs = stocks.map((s) => ({ s, c: confluenceOf(s.leans) }));
  const grp = (xs: typeof cs, f: (s: StockOutcome) => number) => ({ n: xs.length, mean: mean(xs.map((x) => f(x.s))) });
  return {
    day,
    outDay,
    scored: stocks.length,
    dropped,
    big: grp(cs.filter((x) => x.c.big), (s) => s.size),
    quiet: grp(cs.filter((x) => x.c.quiet), (s) => s.size),
    avgRet: mean(stocks.map((s) => s.ret)),
    up: grp(cs.filter((x) => x.c.agree === "up"), (s) => s.ret),
    down: grp(cs.filter((x) => x.c.agree === "down"), (s) => s.ret),
  };
}

export type ArmTally = { sessions: number; mean: number | null; t: number | null; tFirst: number | null; tSecond: number | null };
export type ConfluenceTally = {
  registerId: string;
  graded: number;
  written: number;
  firstDay: string | null;
  lastDay: string | null;
  /** Size: mean (active group - quiet group) in own-swing units. Up: mean return over the same-day average, after the cost. Down: the same-day average minus the group's mean return (a loss avoided; no cost). */
  size: ArmTally;
  up: ArmTally;
  down: ArmTally;
  status: "filling in" | "judged" | "too few to tell";
  /** Once judged: each cell's word by the entry (algo12: the code stopped at "ready to judge" and gave none). */
  cells?: Record<"size" | "up" | "down", "passed" | "did not pass" | "too few to tell">;
  line: string;
};

export type NwT = (xs: readonly number[], lag: number) => { t: number | null; mean: number | null };

/** The entry's rule at its one judging: above 0 with t of 2 overall and in each half, then Benjamini-Hochberg at 0.10 across the three cells (a cell with too few counts as p = 1). `pOf` is the one-sided p of a t. */
export function judgeConfluence(t: Pick<ConfluenceTally, "size" | "up" | "down">, pOf: (t: number) => number): NonNullable<ConfluenceTally["cells"]> {
  const ids = ["size", "up", "down"] as const, few = (k: (typeof ids)[number]) => t[k].sessions < EVIDENCE_RULE.minSessions;
  const ps = ids.map((k) => ({ k, p: few(k) || t[k].t == null ? 1 : pOf(t[k].t as number) })).sort((a, b) => a.p - b.p);
  let keep = 0;
  ps.forEach((x, i) => { if (x.p <= ((i + 1) / ids.length) * 0.1) keep = i + 1; });
  const through = new Set(ps.slice(0, keep).map((x) => x.k));
  const word = (k: (typeof ids)[number]) => few(k) ? "too few to tell" : (t[k].mean ?? 0) > 0 && [t[k].t, t[k].tFirst, t[k].tSecond].every((x) => (x ?? 0) >= 2) && through.has(k) ? "passed" : "did not pass";
  return { size: word("size"), up: word("up"), down: word("down") };
}

/** The running tally, and at the entry's count or last day its verdict. `nw` and `pOf` are harness figures (handed in so this file imports nothing). */
export function tallyOf(days: readonly DayOutcome[], written: number, nw: NwT, today: string, pOf: (t: number) => number = () => 1): ConfluenceTally {
  const R = EVIDENCE_RULE;
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const arm = (xs: number[]): ArmTally => {
    const all = nw(xs, R.lag);
    const h = Math.floor(xs.length / 2);
    return { sessions: xs.length, mean: xs.length ? all.mean : null, t: all.t, tFirst: h >= 3 ? nw(xs.slice(0, h), R.lag).t : null, tSecond: xs.length - h >= 3 ? nw(xs.slice(h), R.lag).t : null };
  };
  const size = arm(sorted.filter((d) => d.big.n >= R.minGroup && d.quiet.n >= R.minQuiet && d.big.mean != null && d.quiet.mean != null).map((d) => d.big.mean! - d.quiet.mean!));
  const up = arm(sorted.filter((d) => d.up.n >= R.minGroup && d.up.mean != null && d.avgRet != null).map((d) => d.up.mean! - d.avgRet! - R.cost));
  const down = arm(sorted.filter((d) => d.down.n >= R.minGroup && d.down.mean != null && d.avgRet != null).map((d) => d.avgRet! - d.down.mean!));
  const ended = today >= R.endDay && size.sessions < R.minSessions;
  const ready = size.sessions >= R.judgeAt || (today >= R.endDay && size.sessions >= R.minSessions);
  const cells = ready ? judgeConfluence({ size, up, down }, pOf) : null;
  const line = `${sorted.length} of ${written} written sessions graded; counted so far: size ${size.sessions}, agree-up ${up.sessions}, agree-down ${down.sessions} (judged at ${R.judgeAt} counted sessions, or on ${R.endDay} with at least ${R.minSessions}).`;
  return { registerId: CONFLUENCE_ID, graded: sorted.length, written, firstDay: sorted[0]?.day ?? null, lastDay: sorted[sorted.length - 1]?.day ?? null, size, up, down, status: ready ? "judged" : ended ? "too few to tell" : "filling in", ...(cells ? { cells } : {}), line: cells ? `Judged once: size ${cells.size}, agree-up ${cells.up}, agree-down ${cells.down}. ${line}` : ended ? `Too few to tell. ${line}` : line };
}

export const CONTEXT_LABEL = "Context: agreement between families is not yet tested";
export const CONTEXT_LINE = "How many families are active, and whether they agree, has not been shown to predict anything. The test is written down (2026-12-12-confluence-forward) and is filling in; until it is judged this block is context, not a call.";
