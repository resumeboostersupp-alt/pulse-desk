// "Best bets right now" (owner 2026-12-12, looking at "Best price across venues, after fees": "Can we upgrade this.
// We need the best bets and the reason why."). One ranked list of single OUTCOMES, each named in full, with the best
// price after fees, a plain reason built only from stored facts, that reason's tested status, what would make it
// wrong, and each venue's settlement rule. Matched questions that are not the same bet never appear in the list: they
// are set aside with the specific reason and shown only on request.
//
// Five fixed reason types, strongest first (BEST_BETS_RULE.order). The order and every weight below were written down
// before any outcome was read; a change is a new version, never an edit:
//   1 lock-in        Yes on one venue plus No on the other costs under $1 after both fees AND both listings name the
//                    same settlement source and close within a day of each other AND both books are two-sided and the
//                    gap is no wider than 25 cents (a wider one is a different bet or a dead book: dataaudit M3); or a
//                    set the regular check kept at live prices that pays whatever happens (never a set that can end
//                    with no winner: dataaudit M2; kpm5: nor a pair across the exchanges the rule check does not
//                    accept as the same bet, pair-check.ts). Ranked by return after fees.
//   2 outside view   the outside view (bet-outside/outside-view.ts: other exchange, real-money crowd, reference
//                    models) differs from this price by more than its own spread PLUS the cost to act PLUS what the
//                    quote's age can move. Ranked by the gap left over, weighted by the number of independent sources
//                    and the quote's freshness.
//   3 model flag     the site's own reference for this kind of market clears its whole range after the fee
//                    (bet-models; top-picks.ts band A). Ranked by what is left at the range's near end.
//   4 price saving   the same contract costs less on the other venue after both fees: a saving, not an edge. Ranked
//                    by the saving left after the age allowance.
//   5 divergence     the price moved 5 points or more in a day with no matched story stored, or the stance of matched
//                    headlines moved and the price did not. Untested; ranked last.
// Every row is labelled untested until a registered test of its reason type passes (owner decision "Rank all, label
// honestly"). No stake, size of a position, order or advice anywhere. Pure: no database, no network.
import { FIELD_RULE, setFresh } from "./mispriced.ts";
import { FIELD_WHOLE, PAIR_GAP_CEILING } from "./bet-value.ts";
import { compareRules, sideCost, type VenueQuote } from "./best-price.ts";
import { DEADLINE_WORDS, UNCHECKED, notLockIn, type PairCheck } from "./pair-check.ts";
import type { PointDiff } from "./pair-points.ts";
import type { RealCost } from "./real-cost.ts";
import { cheapRead, isCheapYes } from "./algo23/cheap-line.ts";
import { outsideView, type OutsideView } from "./bet-outside/outside-view.ts";
import type { OutsideRow, OutsideSummary } from "./bet-outside/outside-read.ts";
import { sameContract, type Picked } from "./kpm156/newest.ts";
import type { StanceBalance } from "./bet-media/stance.ts";
import type { BetRow } from "./top-picks.ts";
import { SPECS } from "./bet-models/types.ts";
import type { OneRow } from "./kpm164/one-row.ts";

export const BEST_BETS_VERSION = 1;
export type ReasonType = "lock-in" | "outside-view" | "model-flag" | "price-saving" | "divergence";
export type VenueId = "kalshi" | "polymarket";

export const BEST_BETS_RULE = Object.freeze({
  order: Object.freeze(["lock-in", "outside-view", "model-flag", "price-saving", "divergence"] as const),
  /** A quote older than this many minutes is called stale on its row and down-weighted. */
  staleMinutes: 60,
  /** Freshness weight by the age of the older quote behind a row: [up to minutes, weight]; older still gets `freshOld`. */
  fresh: Object.freeze([
    [30, 1],
    [120, 0.75],
    [360, 0.5],
  ] as ReadonlyArray<readonly [number, number]>),
  freshOld: 0.25,
  /** Weight by the number of independent same-question sources behind an outside view. */
  sources: Object.freeze([0.5, 0.75, 1] as const),
  /**
   * What a quote's age can move, where the site holds no price path for the market: one cent for each hour of age,
   * at most six cents. A written-down allowance, not a measurement. Where a path is stored (bet_snaps, 30 hours) the
   * largest move that path made over a span as long as the quote's age is used instead.
   */
  agePerHour: 0.01,
  ageCap: 0.06,
  /** A day's move this large with no matched story stored is a divergence. */
  moveNoNews: 0.05,
  /** sentiment5 (2026-12-22-sentiment5-inputs-fresh-and-matched, rule 3): an event's media reading older than this counts as no reading (the bets step rewrites it every 30 minutes). */
  mediaMaxMinutes: 120,
  /** "The price has not moved": under this in a day while the headlines' stance moved. */
  flat: 0.01,
  /** A divergence needs this many dollars traded in the day and a quote no wider than this. */
  minDollars: 1000,
  maxSpread: 0.1,
  /** Rows shown, and most rows from one event. */
  top: 40,
  perEvent: 4,
  /** Stored outcomes of a one-winner question totalling under this are not the whole question (dataaudit M4). */
  wholeField: FIELD_WHOLE,
});

export const REASON_LABEL: Record<ReasonType, string> = {
  "lock-in": "Lock-in",
  "outside-view": "Outside view differs",
  "model-flag": "Model flag",
  "price-saving": "Cheaper on one venue",
  divergence: "News and price apart",
};
export const REASON_WHAT: Record<ReasonType, string> = {
  "lock-in": "Both sides of one question bought across the two exchanges for under $1 after fees, or a kept set that pays whatever happens.",
  "outside-view": "Sources outside this exchange price the same outcome differently by more than their own spread, the cost to act and the quote's age.",
  "model-flag": "The site's own reference for this kind of market clears its whole range after the fee.",
  "price-saving": "The same contract costs less on the other exchange after both fees. A saving, not an edge.",
  divergence: "The price moved with no matched story stored, or the headlines' stance moved and the price did not.",
};

// ------------------------------------------------------------------ names, ages, returns

const isYesNo = (s: string) => /^(yes|no)$/i.test(s.trim());

/** The outcome of an event as its own words: "" when the listing's outcome only repeats the question or says Yes. */
export function outcomeLabel(event: string, outcome: string): string {
  const o = (outcome ?? "").trim();
  return !o || o === event.trim() || isYesNo(o) ? "" : o;
}

/** An outcome named in full: the event's title and the outcome or strike. Never a title alone when the event has several outcomes. */
export function fullName(event: string, outcome: string): string {
  const o = outcomeLabel(event, outcome);
  return o ? `${event.trim()}: ${o}` : event.trim();
}

/** "Yes on Sam Altman", or "Yes" for a plain yes-or-no question. */
export function sideName(side: "yes" | "no", event: string, outcome: string): string {
  const o = outcomeLabel(event, outcome);
  const s = side === "yes" ? "Yes" : "No";
  return o ? `${s} on ${o}` : s;
}

export const ageMinutes = (at: string | null | undefined, now: number): number | null => {
  const t = at ? Date.parse(at) : NaN;
  return Number.isFinite(t) ? Math.max(0, (now - t) / 60000) : null;
};

/** The freshness weight of a quote of this age; an unknown age is treated as the oldest. */
export function freshness(ageMin: number | null): number {
  if (ageMin == null) return BEST_BETS_RULE.freshOld;
  return BEST_BETS_RULE.fresh.find(([m]) => ageMin <= m)?.[1] ?? BEST_BETS_RULE.freshOld;
}

/**
 * What a quote of this age can have moved since it was read, in dollars a share. With a stored price path of four or
 * more points: the largest move the path made over any span no longer than the age. Without one: the written-down
 * allowance (a cent an hour, at most six). An unknown age gets the cap.
 */
export function ageMove(ageMin: number | null, path?: ReadonlyArray<readonly [number, number]> | null): { move: number; measured: boolean } {
  const R = BEST_BETS_RULE;
  if (ageMin == null) return { move: R.ageCap, measured: false };
  if (path && path.length >= 4) {
    const span = ageMin * 60000;
    let most = 0;
    for (let i = 0; i < path.length; i++) for (let j = i + 1; j < path.length && path[j][0] - path[i][0] <= span; j++) most = Math.max(most, Math.abs(path[j][1] - path[i][1]));
    return { move: Math.round(most * 10000) / 10000, measured: true };
  }
  return { move: Math.min(R.ageCap, Math.round((ageMin / 60) * R.agePerHour * 10000) / 10000), measured: false };
}

export type Payoff = { days: number | null; perShare: number; pct: number; annual: number | null; line: string };

/**
 * What a share pays if the bet is right: $1 less the cost with the fee, per share and as a share of the cost; and the
 * same as a simple yearly rate only when it settles in 7 to 365 days (shorter, a yearly rate misleads; longer, it is
 * not a yearly rate at all).
 */
export function payoff(cost: number, closesAt: string | null, now: number): Payoff {
  const perShare = 1 - cost;
  const pct = cost > 0 ? perShare / cost : 0;
  const t = closesAt ? Date.parse(closesAt) : NaN;
  const days = Number.isFinite(t) ? Math.max(0, (t - now) / 86400_000) : null;
  const annual = days != null && days >= 7 && days < 365 ? pct * (365 / days) : null;
  const when = days == null ? "no close time is stored" : days < 1 ? "closes within a day" : `closes in ${Math.round(days)} ${Math.round(days) === 1 ? "day" : "days"}`;
  const tied = days == null ? "The money is tied up until it settles." : `The money is tied up until it settles (${when}; settlement can come later than the close).`;
  const yearly = annual != null ? ` That is ${(annual * 100).toFixed(0)}% a year at a simple rate.` : days != null && days >= 365 ? " Over a year away: no yearly rate is shown." : days != null ? " Under a week away: a yearly rate would mislead, so none is shown." : "";
  return { days, perShare, pct, annual, line: `If right, a share pays $1 for ${cents(cost)}: ${cents(perShare)} a share, ${(pct * 100).toFixed(pct < 0.1 ? 1 : 0)}% on the cost, after the fee.${yearly} ${tied}` };
}

const cents = (x: number) => `${(x * 100).toFixed(1)}¢`;
const pctOf = (x: number) => (x < 0.005 ? "under 1%" : x > 0.995 ? "over 99%" : `${Math.round(x * 100)}%`);
const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
export const agoWords = (m: number | null) => (m == null ? "at a time not stored" : m < 60 ? `${Math.round(m)} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`);

// ------------------------------------------------------------------ the stored facts of one listing, and its rule

/** One listing as stored (bets, with the rule text of bet_rules where kept). */
export type Fact = {
  venue: VenueId;
  id: string;
  eventId: string;
  event: string;
  outcome: string;
  exclusive: boolean;
  price: number | null;
  bid: number | null;
  ask: number | null;
  bidSize: number | null;
  askSize: number | null;
  feeRate: number | null;
  /** The settlement source the listing names ("" when none), and the start of its rule text ("" when not stored). */
  settles: string;
  rule: string;
  closesAt: string | null;
  seenAt: string | null;
  url: string;
  changeDay: number | null;
  dollarsDay: number;
  /** Where `settles` came from: the listing's own rule (absent) or, for Kalshi, the sources Kalshi lists for its series. */
  settlesFrom?: "rule" | "series";
  /** Contracts (Kalshi) or dollars (Polymarket) traded in the last day as stored; null or absent when not given. */
  volumeDay?: number | null;
};

export type RuleSide = { venue: VenueId; source: string; rule: string; closesAt: string | null; url: string; stored: "rule and source" | "rule only" | "source only" | "none"; words: string };

/** What the site holds about how one listing settles, in words, never as a bare "none named". */
export function ruleSide(f: Pick<Fact, "venue" | "settles" | "rule" | "closesAt" | "url" | "settlesFrom">): RuleSide {
  const source = (f.settles ?? "").trim();
  const rule = (f.rule ?? "").trim();
  const stored: RuleSide["stored"] = source && rule ? "rule and source" : rule ? "rule only" : source ? "source only" : "none";
  const v = VENUE[f.venue];
  const words =
    stored === "rule and source"
      ? `${v} settles on ${source}${f.settlesFrom === "series" ? " (the source Kalshi lists for this series of questions; the listing's own rule text does not name it)" : ""}.`
      : stored === "rule only"
        ? `${v}'s rule is stored but names no outside source in words the site can read: read the rule itself.`
        : stored === "source only"
          ? `${v} names ${source}${f.settlesFrom === "series" ? " for this series of questions" : ""}; the rule's own text is not stored yet (it is kept from the next reading of the list).`
          : `${v}: rule not stored. The site keeps the source a listing's rule names and, for questions on both exchanges, the start of the rule; this listing's rule named no source${f.venue === "kalshi" ? ", no source is stored yet for its series (a few series are read each run)," : ""} and its text has not been kept yet. It does not mean the listing has no rule: read it on ${v}'s own page. Until both listings' sources are stored, the two cannot be shown to be the same bet, so the pair is never ranked.`;
  return { venue: f.venue, source, rule, closesAt: f.closesAt, url: f.url, stored, words };
}

export type Comparable = { verdict: "same" | "differ" | "not comparable"; words: string; differences: string[] };

/**
 * Whether two listings of "the same" question are the same bet, as far as stored facts can show. "same" needs both
 * to name a source, the two names to be one source, and the closes within a day. Anything else names the specific
 * difference. A verdict of "same" is the strongest the stored text allows, and the rule texts are shown beside it.
 * `pays` (kpm5, bet-terms.ts pairParts): what the two rules pay on differently, in sentences; any of it means two bets,
 * whatever the sources say. A later close alone is not called another bet: on the pairs read by hand it never was one.
 */
export function comparable(k: Pick<Fact, "settles" | "closesAt">, p: Pick<Fact, "settles" | "closesAt">, pays: readonly string[] = [], points: readonly PointDiff[] = []): Comparable {
  // kpm192: where nothing else tells the two apart, a point the two rules settle two ways, or that one of them leaves open.
  if (points.length) {
    const plain = comparable(k, p, pays);
    if (plain.verdict !== "same") return plain;
    const apart = points.filter((d) => d.kind === "pays").map((d) => d.words), said = apart.length ? apart : points.map((d) => d.words);
    return { verdict: apart.length ? "differ" : "not comparable", words: `${apart.length ? "Not the same bet." : "Cannot be shown to be the same bet."} ${said.join(" ")}`, differences: said };
  }
  const r = compareRules(k, p);
  const differences: string[] = [];
  const ks = (k.settles ?? "").trim();
  const ps = (p.settles ?? "").trim();
  if (r.source === "different") differences.push(`Kalshi settles on "${ks}", Polymarket on "${ps}"`);
  if (r.source === "unknown") differences.push(!ks && !ps ? "neither listing's stored rule names its settlement source" : `${!ks ? "Kalshi's" : "Polymarket's"} stored rule names no settlement source (${!ks ? "Polymarket" : "Kalshi"} names "${ks || ps}")`);
  const gap = r.closeGapHours;
  if (gap != null && gap > 24) differences.push(`the two close ${gap >= 48 ? `${Math.round(gap / 24)} days` : `${Math.round(gap)} hours`} apart`);
  if (gap == null) differences.push("one listing has no close time stored");
  const verdict: Comparable["verdict"] = pays.length > 0 || r.source === "different" || (gap != null && gap > 24) ? "differ" : r.source === "unknown" || gap == null ? "not comparable" : "same";
  const words = verdict === "same" ? `Same bet as far as the stored rules show: both name ${ks}, and the two close ${gap! < 1 ? "within the hour" : `${Math.round(gap!)} hours apart`}. Read both rules before relying on it.` : pays.length ? `Not the same bet. ${pays.join(" ")}${differences.length ? ` Also: ${differences.join("; ")}.` : ""}` : verdict === "differ" ? `${r.source === "different" ? "Not the same bet" : "Not confirmed as the same bet"}: ${differences.join("; ")}.` : `Cannot be shown to be the same bet: ${differences.join("; ")}.`;
  return { verdict, words, differences: [...pays, ...differences] };
}

/** Whether a one-winner question's stored outcomes are the whole question (dataaudit M4): shared with the event cards. */
export { fieldCoverage } from "./bet-value.ts";

// ------------------------------------------------------------------ Kalshi's series settlement sources

/**
 * Kalshi names a market's settlement source on its SERIES (GET /series/{ticker}: settlement_sources [{name, url}]),
 * rarely in the market's own rule text, so "Kalshi: none named" was the usual reading (owner's photo, 2026-12-12).
 * The bets run reads the series of questions also listed on Polymarket, a few a run, and keeps them here (kv).
 */
export const SERIES_SOURCES_KEY = "kalshi-series-sources";
export const SERIES_RULE = Object.freeze({ perRun: 8, maxAgeDays: 7, keep: 2000 });
export type SeriesSources = Record<string, { s: string; at: string }>;

/** The series ticker of a Kalshi listing: the event ticker's first part ("KXTIMEPOY-27" -> "KXTIMEPOY"). */
export const seriesOf = (eventId: string, id: string): string => String(eventId || id || "").split("-")[0].trim().toUpperCase();

/** One line for a series' sources: "TIME (time.com)", several joined with " / ". "" when none is listed. */
export function seriesSourceText(list: ReadonlyArray<{ name: string; url: string }>): string {
  const host = (u: string) => {
    try {
      return new URL(u).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  };
  return list
    .map((x) => {
      const h = x.url ? host(x.url) : "";
      const n = (x.name ?? "").trim();
      return n && h && !n.toLowerCase().includes(h.toLowerCase()) ? `${n} (${h})` : n || h;
    })
    .filter(Boolean)
    .join(" / ")
    .slice(0, 160);
}

/** Which series to read this run: never read first, then the oldest past maxAgeDays; at most perRun. Pure. */
export function seriesDue(kept: SeriesSources | null | undefined, wanted: readonly string[], now: number): string[] {
  const R = SERIES_RULE;
  const age = (k: string) => {
    const t = kept?.[k]?.at ? Date.parse(kept[k].at) : NaN;
    return Number.isFinite(t) ? now - t : Infinity;
  };
  return [...new Set(wanted.filter(Boolean))]
    .filter((k) => age(k) > R.maxAgeDays * 86400_000)
    .sort((a, b) => (age(a) === age(b) ? (a < b ? -1 : 1) : age(b) > age(a) ? 1 : -1))
    .slice(0, R.perRun);
}

/** A Kalshi listing whose own rule named no source takes its series' sources, marked as such. Pure. */
export function withSeriesSource<F extends Pick<Fact, "venue" | "eventId" | "id" | "settles" | "settlesFrom">>(f: F, kept: SeriesSources | null | undefined): F {
  if (f.venue !== "kalshi" || (f.settles ?? "").trim()) return f;
  const s = kept?.[seriesOf(f.eventId, f.id)]?.s ?? "";
  return s ? { ...f, settles: s, settlesFrom: "series" } : f;
}

/** The rule check of a matched pair from a board's own rows, the Kalshi listing first, with Kalshi's series sources (kpm5): the check above, for the boards and cards. */
export const pairCheckOf =
  (kept: SeriesSources | null | undefined, pays?: ReadonlyMap<string, readonly string[]> | null, points?: ReadonlyMap<string, readonly PointDiff[]> | null) =>
  (k: { id: string; eventId?: string; settles?: string | null; closesAt?: string | null }, p: { settles?: string | null; closesAt?: string | null }): PairCheck => {
    const c = comparable(withSeriesSource({ venue: "kalshi", id: k.id, eventId: k.eventId ?? "", settles: k.settles ?? "", closesAt: k.closesAt ?? null }, kept), { settles: p.settles ?? "", closesAt: p.closesAt ?? null }, pays?.get(k.id), points?.get(k.id));
    return { same: c.verdict === "same", words: c.words, ...(pays?.get(k.id)?.length || points?.get(k.id)?.some((d) => d.kind === "pays") ? { apart: true as const } : {}) };
  };

// ------------------------------------------------------------------ rows

export type Tested = { badge: "Untested" | "Passed" | "Did not pass" | "Too few to tell"; testId: string | null; record: string };
export type Leg = { venue: VenueId; side: "yes" | "no"; id: string; url: string; price: number; fee: number; cost: number; size: number | null; quoteAt: string | null; ageMin: number | null; /** The market's own fee rate (kpm3-c): the shown cost is worked out again for the shares on offer. Absent where it was not carried. */ feeRate?: number | null; /** Set when shown (best-bets-shown.ts). */ real?: RealCost };

export type BestBet = {
  key: string;
  /** kpm5: where the listing's name and its rule say different things (rule-marks.server.ts); absent when none was seen. Shown only: no order reads it. */
  clash?: string[];
  /** kpm5: the exchanges whose stated end is when the event starts, by the listing's own rules; never called a close. */
  starts?: VenueId[];
  /** kpm195: the rule's own last day, where it runs on past the end the exchange lists. Shown only: no order or record reads it. */
  until?: string;
  /** True for a model row whose reference only leans this way: its own range reaches the price. Ranked under every flag. */
  lean?: boolean;
  rank: number;
  score: number;
  /** How the score was made, in words. */
  scoreLine: string;
  eventKey: string;
  eventTitle: string;
  /** The outcome or strike in its own words; "" for a plain yes-or-no question. */
  outcome: string;
  name: string;
  /** The side and venue with the best price after fees. A lock-in has a second leg. */
  leg: Leg;
  second: Leg | null;
  /** The same side's cost on the other venue, where the two listings are the same bet. */
  other: { venue: VenueId; id: string; cost: number; /** When that price was read (kpm2). */ quoteAt?: string | null } | null;
  /** The listed side's chance according to the reason, where the reason implies one (outside view, model). */
  implied?: number | null;
  cost: number;
  stale: boolean;
  staleLine: string | null;
  /** kpm151: an outside figure read an hour or more before the price it is set against, or at a time not stored. Shown only: no order or record reads it. */
  sourceLine?: string;
  /** kpm151: what newer readings, already stored when the list was made, leave of the row's gap. Shown only, as above. */
  newerLine?: string;
  /** kpm156, version 2 of the outside view only: no outside figure was read within an hour of the price; listed under the gaps that have one. */
  noFresh?: string;
  /** kpm196, version 3 only: `implied` is the near end of a range, so the chance is that or more. */
  orMore?: true;
  /** kpm196, version 3 only: how many outside sources are behind the row, and whether one of them is not shown to ask the same question. */
  outside?: { n: number; unsure: boolean };
  /** kpm156, version 2 only: what was done to a figure, or left out. */
  said?: string[];
  /** kpm156, version 2 only: other listings set against the very same outside contract, same side, named here instead of in rows of their own. */
  twins?: Array<{ venue: VenueId; id: string; cost: number; quoteAt: string | null; url: string }>;
  lead: string;
  reason: { type: ReasonType; label: string; sentence: string };
  /** Weaker reasons that also hold for this outcome and side. */
  also: Array<{ type: ReasonType; label: string; sentence: string }>;
  tested: Tested;
  wrongIf: string;
  closesAt: string | null;
  /** card3: a kept set only: when its last leg settles, as the regular check kept it. Shown only: no order or record reads it. */
  tiedUntil?: string | null;
  payoff: Payoff;
  rules: RuleSide[];
  comparable: Comparable | null;
  /** kpm2: the rule a "one Yes of every outcome" set was made by; absent on other rows and on a list kept before it. */
  setRule?: number | null;
  /** kpm5: a kept pair the rule check accepted as the same bet. Absent on other rows, and on a pair kept before pairs were checked. */
  pairChecked?: true;
  /** A kept set's legs, for a lock-in the regular check found on one exchange. */
  setLegs: string[];
  /** The listing the bet drawer opens. */
  drawer: { venue: VenueId; id: string };
  /** kpm164: set when shown, while its switch is on (kpm164/one-row.ts). No stored list or record holds it. */
  one?: OneRow;
};

export type SetAside = {
  key: string;
  eventTitle: string;
  outcome: string;
  name: string;
  why: "rules differ" | "rules not comparable" | "dead book or too wide" | "no winner possible";
  /** kpm192: set aside by the points of pair-points.ts alone. Such a pair is no lock-in, but each listing by itself is listed and priced as before. */
  points?: "pays" | "open";
  reason: string;
  /** Yes on one venue plus No on the other, after fees, as stored: shown so the reader sees what was set aside. */
  pairAfterFees: number | null;
  kalshi: { yes: number | null; no: number | null; ageMin: number | null; url: string };
  polymarket: { yes: number | null; no: number | null; ageMin: number | null; url: string };
  rules: RuleSide[];
};

export type BestBetsHeader = {
  lockIns: number;
  outsideGaps: number;
  modelFlags: number;
  /** Model rows where the reference leans one way but its own range reaches the price: listed under the flags, never counted as one. */
  modelLeans: number;
  savings: number;
  divergences: number;
  /** kpm156, version 2 only: gaps with no outside figure within an hour of the price; not in outsideGaps. */
  noFresh?: number;
  /** Matched questions read, and how many of them were set aside, by why. */
  pairs: number;
  setAside: number;
  setAsideWhy: Array<{ why: SetAside["why"]; n: number }>;
  /** Pairs whose stored quotes sum under $1 after fees before any check: the figure the old table led with. */
  rawUnderDollar: number;
  /** A gap that was real on paper but smaller than what its quotes' age can move. */
  belowNoise: number;
  quotesFrom: string | null;
  quotesTo: string | null;
  line: string;
};

/** One reason's forward record as the page shows it (best-bets-record.ts ReasonRecord, kept loose here so this file imports nothing from it). */
export type ReasonRecordView = { type: ReasonType; testId: string; state: "collecting" | "passed" | "no edge" | "too few"; judgeOn: string; written: number; first: number; graded: number; voided: number; hits: number; hitRate: number | null; mean: number | null; se: number | null; line: string };
export type BestBetsPart = { v: 1; /** card20: the easier words, only while their switch is on; no stored list has it. */ easy?: true; /** kpm177: by row key, what each site's rule holds on a call-off, for a row of two bets on two sites; only while its switch is on, on no stored list. */ callOffs?: Record<string, string>; /** kpm156: 2 on a list made on the newest chance and price; absent on version 1's. */ /** kpm196: 3 on a list that also reads a source's lowest price as "this or less". */ view?: 2 | 3; /** kpm156: outcomes whose only outside figure is not counted, and why. */ notCounted?: Array<{ name: string; why: string }>; /** kpm164: when the additions this shown list was made with were worked out; absent on every stored list. */ one?: string; /** kpm5: BEST_ORDER; absent on a list made under the first order. */ order?: number; at: string; rows: BestBet[]; total: number; setAside: SetAside[]; header: BestBetsHeader; note: string | null; records?: ReasonRecordView[]; /** kpm5: kept pairs under $1 that are not lock-ins. Absent on a list kept before it. */ notLockIns?: NotLockIn[]; /** kpm2-b: keys of rows with a leg its exchange has said is not trading, worked out when the page is read; never stored. */ notTrading?: string[] };

type Cand = Omit<BestBet, "rank" | "also" | "tested" | "lead"> & { merge: string; contract?: string };

const untested = (type: ReasonType, testId: string | null, extra = ""): Tested => ({
  badge: "Untested",
  testId,
  record: `Untested: no registered test of bets listed for this reason has passed.${extra ? ` ${extra}` : ""} A forward record of each day's list starts with its registered test.`.replace(/\s+/g, " "),
});
/** What a model row is called when its reference's own range reaches the price. */
export const MODEL_LEAN_LABEL = "Model lean";
const signedCents = (x: number) => `${x < 0 ? "−" : "+"}${(Math.abs(x) * 100).toFixed(1)}¢`;
export const REASON_TESTS: Record<ReasonType, string | null> = { "lock-in": null, "outside-view": "2026-12-12-bet-outside-view-forward", "model-flag": "2026-12-08-picks-bets-forward", "price-saving": null, divergence: null };

const legOf = (f: Fact, side: "yes" | "no", now: number): Leg | null => {
  const c = sideCost(quoteOf(f), side);
  return c ? { venue: f.venue, side, id: f.id, url: f.url, price: c.price, fee: c.fee, cost: c.cost, size: c.size, quoteAt: f.seenAt, ageMin: ageMinutes(f.seenAt, now), feeRate: f.feeRate } : null;
};
const quoteOf = (f: Fact): VenueQuote => ({ venue: f.venue, id: f.id, url: f.url, bid: f.bid, ask: f.ask, bidSize: f.bidSize, askSize: f.askSize, feeRate: f.feeRate, settles: f.settles, closesAt: f.closesAt, seenAt: f.seenAt });
const twoSided = (f: Fact) => f.bid != null && f.ask != null && f.bid > 0 && f.ask < 1 && f.ask > f.bid;
const older = (a: number | null, b: number | null) => (a == null || b == null ? null : Math.max(a, b));
/**
 * kpm151: an outside figure from well before the price beside it. A gap between the two can then be news the price has
 * and the figure has not; until now the row gave the price's age and never the figure's.
 */
export function sourceLine(sources: ReadonlyArray<{ name: string; asOf: string | null }>, quoteAt: string | null): string | null {
  const q = Date.parse(quoteAt ?? "");
  const older: string[] = [], unknown: string[] = [];
  for (const s of sources) {
    const t = Date.parse(s.asOf ?? "");
    if (!Number.isFinite(t)) unknown.push(s.name);
    else if (Number.isFinite(q) && q - t >= 3600_000) older.push(`${s.name}: ${agoWords((q - t) / 60_000).replace(/ ago$/, "")} older than the price here`);
  }
  const parts = [older.length ? `${older.join("; ")}. What happened in between is in the price and not in that figure.` : "", unknown.length ? `When it was read is not stored: ${unknown.join(", ")}.` : ""].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}

/**
 * kpm151: the row's gap worked out again on readings the site already held when the list was made: a newer price than the
 * list's own, and today's newest chance where the row used the day's first one. The row, its place and its record stay as
 * the registered rule made them (2026-12-12-bestbets-outside-forward); this says what is left. Null when nothing newer was
 * held, or when it takes less than a cent off the gap.
 */
export function newerLine(row: { implied: number | null; cost: number; quoteAt: string | null }, newer: { price?: { cost: number; at: string } | null; chance?: { p: number; at: string } | null }, madeAt: number): string | null {
  if (row.implied == null) return null;
  const later = newer.price && Date.parse(newer.price.at) > (Date.parse(row.quoteAt ?? "") || 0) && Date.parse(newer.price.at) <= madeAt ? newer.price : null;
  if (!later && !newer.chance) return null;
  const was = row.implied - row.cost, is = (newer.chance?.p ?? row.implied) - (later?.cost ?? row.cost);
  if (was - is < 0.01) return null;
  const ago = (at: string) => agoWords(Math.max(0, (madeAt - Date.parse(at)) / 60_000)).replace(/ ago$/, " before the list was made");
  const facts = [newer.chance ? `the source's newest chance is ${pctOf(newer.chance.p)}, not ${pctOf(row.implied)}` : "", later ? `the price is ${cents(later.cost)} with the fee, read ${ago(later.at)}` : ""].filter(Boolean).join(" and ");
  return `Newer readings say less: ${facts}. ${is > 0 ? `That leaves ${cents(is)} after the fee, not ${cents(was)}.` : `That leaves nothing after the fee (this row counted ${cents(was)}).`}`;
}

export const staleLine = (ageMin: number | null, limit: number = BEST_BETS_RULE.staleMinutes) => (ageMin == null ? "The quote's time is not stored: treat the price as stale." : ageMin > limit ? `Stale: the quote was read ${agoWords(ageMin)}, so this row is ranked lower and the price may be gone.` : null);
const sizeWords = (l: Leg) => (l.size != null ? `about ${Math.round(l.size).toLocaleString("en-US")} shares at that price` : "size at that price not stored");

export type PairIn = { key: string; kalshi: Fact; polymarket: Fact; /** What the two rules pay on differently, in sentences (kpm5); empty or absent when nothing was seen. */ pays?: readonly string[]; /** kpm192: where the two rules differ or leave a point open (pair-points.ts); absent where it was not asked. */ points?: readonly PointDiff[] };
export type OutsideIn = { venue: VenueId; eventId: string; read: Pick<OutsideSummary, "rows" | "state"> };
export type MediaIn = { state: string; n7: number; stance: Array<{ outcomeId: string | null; balance: StanceBalance }>; /** When the reading was written (bet_media.at); missing or older than the rule's limit counts as no reading. */ at?: string | null };

/** Whether an event's media reading is too old (or undated) to tell "no news" from "not looked". */
export function mediaStale(m: Pick<MediaIn, "at">, now: number): boolean {
  const t = Date.parse(m.at ?? "");
  return !Number.isFinite(t) || now - t > BEST_BETS_RULE.mediaMaxMinutes * 60_000;
}
/** A kept pair that adds to under $1 but is not called a lock-in, with what differs or cannot be confirmed (kpm5). */
export type NotLockIn = { key: string; name: string; why: string };

export type LockIn = { /** kpm195: the side to buy of each leg (bet-value.ts KeptLock). */ sides?: Array<"yes" | "no">; /** kpm182: each leg's listing, of a set on one exchange (bet-value.ts KeptLock); no row of the list carries it. */ ids?: string[]; /** The rule check of a pair of questions; absent = not checked, so not a lock-in. */ check?: PairCheck | null; kind: string; venue: string; title: string; legs: Array<{ event: string; url: string }>; labels?: string[]; rule?: number | null; profit: number; outlay: number; checkedAt: string; url: string ; /** card3: days from the check to the last leg's close (bet-value.ts KeptLock). */ days?: number | null; /** kpm164: a pair's two listings, and the exchange its Yes was bought on (bet-value.ts KeptLock). */ pair?: { kalshi: string; polymarket: string }; yesOn?: VenueId };
/** kpm195: what to buy on one leg of a kept set, before its question: "Yes on Kalshi: ", "No on Above 3%: ". A set that did not keep its sides reads as before. */
function legSide(l: LockIn, i: number, label: string | undefined): string {
  const side = l.sides?.length === l.legs.length ? (l.sides[i] === "yes" ? "Yes" : "No") : "";
  const on = l.kind === "cross" ? (side ? (i === 0 ? VENUE.kalshi : VENUE.polymarket) : "") : (label ?? "");
  return !side || /^(?:yes|no)\b/i.test(on) ? (on ? `${on}: ` : "") : `${side}${on ? ` on ${on}` : ""}: `;
}
export type Paths = ReadonlyMap<string, ReadonlyArray<readonly [number, number]>>;

export type BestBetsInput = {
  pairs: readonly PairIn[];
  /** Ranked reference rows (top-picks.ts rankBets); band A rows are model flags. */
  flags: readonly BetRow[];
  outside: readonly OutsideIn[];
  /** Listings with a large day move or a stored stance, and the media reading of each one's event by `${venue}|${eventId}`. */
  moved: readonly Fact[];
  media: ReadonlyMap<string, MediaIn>;
  locks: readonly LockIn[];
  /** Every listing a candidate may name, by `${venue}|${id}`. */
  facts: ReadonlyMap<string, Fact>;
  paths: Paths;
  /** kpm156 (register 2026-12-30-kpm156-outside-view-v2-forward): the rows version 2 counts for an outcome. Absent: version 1, unchanged. */
  newest?: {
    pick: (rows: ReadonlyArray<OutsideRow>, f: Fact, other: Fact | undefined, points?: readonly PointDiff[]) => Picked & { unsure?: boolean };
    /** kpm196, version 3 only: the view joined from what was picked, each end of a range apart. Absent: the plain view. */
    join?: (picked: Picked, f: Fact, label: string) => OutsideView & { range?: readonly [number, number] };
    /** Every outcome looked at, with version 1's rows for it: what the forward record is written from. */
    seen?: (x: { f: Fact; rowsOne: ReadonlyArray<OutsideRow>; picked: Picked; view: OutsideView; /** what the quote's age can move */ allow: number }) => void;
    /** kpm164: a listing named in another row (`of`, that row's key), with the row it would have had. Told only: the list is the same with or without it. */
    twin?: (x: { of: string; row: BestBet }) => void;
  };
};

const fk = (venue: string, id: string) => `${venue}|${id}`;

/** A matched pair that may not be listed, with the specific reason; null when the two are the same bet with live books. */
export function setAsideOf(p: PairIn, now: number): SetAside | null {
  const { kalshi: k, polymarket: q } = p;
  const cmp = comparable(k, q, p.pays, p.points);
  const ky = sideCost(quoteOf(k), "yes");
  const kn = sideCost(quoteOf(k), "no");
  const py = sideCost(quoteOf(q), "yes");
  const pn = sideCost(quoteOf(q), "no");
  const ways = [ky && pn ? 1 - (ky.cost + pn.cost) : null, py && kn ? 1 - (py.cost + kn.cost) : null].filter((x): x is number => x != null);
  const pair = ways.length ? Math.max(...ways) : null;
  const dead = !twoSided(k) || !twoSided(q);
  // dataaudit patch B's rule (bet-value.ts pairGapShown): a listing past its close, or known to have had no trade in a
  // day, is what was left behind, not a live book (the Victoria third-place pair, an election already held).
  const over = (f: Fact) => !!f.closesAt && Number.isFinite(Date.parse(f.closesAt)) && Date.parse(f.closesAt) <= now;
  const idle = (f: Fact) => f.volumeDay != null && Number.isFinite(f.volumeDay) && f.volumeDay <= 0;
  const gone = over(k) || over(q) || idle(k) || idle(q);
  const wide = pair != null && pair > PAIR_GAP_CEILING;
  let why: SetAside["why"] | null = null;
  let reason = "";
  let points: SetAside["points"];
  if (dead || gone || wide) {
    why = "dead book or too wide";
    const who = (bad: (f: Fact) => boolean) => (bad(k) && bad(q) ? "Both exchanges" : bad(k) ? "Kalshi" : "Polymarket");
    reason = dead
      ? `${!twoSided(k) ? "Kalshi" : "Polymarket"} has no two-sided quote for it (no bid, or no ask), so its price is not a price anyone can trade at: a finished question or an empty book.`
      : over(k) || over(q)
        ? `${who(over)} ${over(k) && over(q) ? "list" : "lists"} it as closed already: the event has happened or the listing has ended, and the quotes left are what was left behind, not a price.`
        : idle(k) || idle(q)
          ? `${who(idle)} stored no trade in it in the last day: a quote nobody trades at is not a price two listings can be compared on.`
          : `The two prices are ${cents(pair as number)} a pair apart, more than the ${Math.round(PAIR_GAP_CEILING * 100)}¢ at which two listings can still be one bet: they are different outcomes joined by their wording, or one book has stopped trading.`;
  } else if (cmp.verdict !== "same") {
    why = cmp.verdict === "differ" ? "rules differ" : "rules not comparable";
    reason = cmp.words;
    if (p.points?.length && comparable(k, q, p.pays).verdict === "same") points = p.points.some((d) => d.kind === "pays") ? "pays" : "open";
  }
  if (!why) return null;
  return {
    key: p.key,
    eventTitle: k.event,
    outcome: outcomeLabel(k.event, k.outcome),
    name: fullName(k.event, k.outcome),
    why,
    reason,
    ...(points ? { points } : {}),
    pairAfterFees: pair,
    kalshi: { yes: ky?.cost ?? null, no: kn?.cost ?? null, ageMin: ageMinutes(k.seenAt, now), url: k.url },
    polymarket: { yes: py?.cost ?? null, no: pn?.cost ?? null, ageMin: ageMinutes(q.seenAt, now), url: q.url },
    rules: [ruleSide(k), ruleSide(q)],
  };
}

const base = (f: Fact, leg: Leg, now: number, head?: { key: string; title: string }) => ({
  eventKey: head?.key ?? fk(f.venue, f.eventId || f.id),
  eventTitle: head?.title ?? f.event,
  outcome: outcomeLabel(f.event, f.outcome),
  name: fullName(f.event, f.outcome),
  leg,
  cost: leg.cost,
  closesAt: f.closesAt,
  payoff: payoff(leg.cost, f.closesAt, now),
  drawer: { venue: f.venue, id: f.id },
  setLegs: [] as string[],
});

/**
 * Every candidate row from the stored facts, the matched pairs set aside, and the header's counts. A row's own
 * figures (price, fee, cost, size, quote time) are the cheaper venue's when the two listings are the same bet.
 */
export function buildBestBets(input: BestBetsInput, now: number): BestBetsPart {
  const R = BEST_BETS_RULE;
  const cands: Cand[] = [];
  const setAside: SetAside[] = [];
  let rawUnderDollar = 0;
  let belowNoise = 0;
  const sameBet = new Map<string, Fact>(); // venue|id -> the same bet on the other venue
  const canon = new Map<string, string>(); // venue|id -> the merge key of its pair
  const badPair = new Set<string>(); // listings whose pair was set aside
  const pointsAt = new Map<string, readonly PointDiff[]>(); // kpm196: where the two rules of a listing's pair differ
  const cmpOf = new Map<string, Comparable>(); // venue|id -> the rule check of its pair
  // One heading for a question listed on both exchanges: Kalshi's event stands for the pair.
  const headOf = new Map<string, { key: string; title: string }>();
  const head = (f: Fact) => headOf.get(fk(f.venue, f.id));
  const pathOf = (f: Fact) => input.paths.get(fk(f.venue, f.id)) ?? null;
  const noise = (f: Fact) => ageMove(ageMinutes(f.seenAt, now), pathOf(f)).move;

  // ---- matched pairs: lock-ins, savings, and the pairs that are not the same bet
  for (const p of input.pairs) {
    const { kalshi: k, polymarket: q } = p;
    const aside = setAsideOf(p, now);
    const raw = aside ? aside.pairAfterFees : null;
    if (aside) {
      if (raw != null && raw > 0.001) rawUnderDollar += 1;
      setAside.push(aside);
      if (!aside.points) {
        badPair.add(fk(k.venue, k.id));
        badPair.add(fk(q.venue, q.id));
        continue;
      }
    }
    sameBet.set(fk(k.venue, k.id), q);
    sameBet.set(fk(q.venue, q.id), k);
    for (const f of [k, q]) pointsAt.set(fk(f.venue, f.id), p.points ?? []);
    canon.set(fk(k.venue, k.id), `pair|${p.key}`);
    canon.set(fk(q.venue, q.id), `pair|${p.key}`);
    const pairHead = { key: fk(k.venue, k.eventId || k.id), title: k.event };
    headOf.set(fk(k.venue, k.id), pairHead);
    headOf.set(fk(q.venue, q.id), pairHead);
    const cmp = comparable(k, q, p.pays, p.points);
    cmpOf.set(fk(k.venue, k.id), cmp);
    cmpOf.set(fk(q.venue, q.id), cmp);
    const rules = [ruleSide(k), ruleSide(q)];
    const allow = noise(k) + noise(q);
    const age = older(ageMinutes(k.seenAt, now), ageMinutes(q.seenAt, now));
    // Lock-in: Yes on one plus No on the other under $1 after both fees, by more than the quotes' age can move.
    const ways = (
      [
        [legOf(k, "yes", now), legOf(q, "no", now)],
        [legOf(q, "yes", now), legOf(k, "no", now)],
      ] as Array<[Leg | null, Leg | null]>
    )
      .filter((w): w is [Leg, Leg] => !!w[0] && !!w[1])
      .map(([y, n]) => ({ y, n, left: 1 - (y.cost + n.cost) }))
      .sort((a, b) => b.left - a.left);
    const best = aside ? undefined : ways[0];
    if (best && best.left > 0.001) {
      rawUnderDollar += 1;
      if (best.left > allow) {
        const outlay = best.y.cost + best.n.cost;
        const ret = best.left / outlay;
        const f = best.y.venue === "kalshi" ? k : q;
        cands.push({
          ...base(f, best.y, now, pairHead),
          key: `lock-in:${p.key}`,
          merge: `pair|${p.key}|lock`,
          second: best.n,
          other: null,
          cost: outlay,
          payoff: payoff(outlay, [k.closesAt, q.closesAt].filter((x): x is string => !!x).sort().pop() ?? null, now),
          score: ret * freshness(age),
          scoreLine: `return after both fees ${(ret * 100).toFixed(1)}% × freshness ${freshness(age)} (older quote ${agoWords(age)})`,
          stale: age == null || age > R.staleMinutes,
          staleLine: staleLine(age),
          reason: {
            type: "lock-in",
            label: REASON_LABEL["lock-in"],
            sentence: `Yes on ${VENUE[best.y.venue]} at ${cents(best.y.price)} plus No on ${VENUE[best.n.venue]} at ${cents(best.n.price)} costs ${cents(outlay)} with both fees (${cents(best.y.fee)} and ${cents(best.n.fee)}) and pays $1 whichever way it settles: ${cents(best.left)} a pair, more than the ${cents(allow)} these quotes' age can move. Both listings name ${k.settles} and close within a day of each other. ${sizeWords(best.y)} on the Yes leg, ${sizeWords(best.n)} on the No leg.`,
          },
          wrongIf: "It is wrong if the two listings settle differently after all (a void on one, a different reading of the source, an early close), or if either quote is gone or smaller than shown before both legs fill: a pair needs both.",
          rules,
          comparable: cmp,
        });
      } else belowNoise += 1;
    }
    // Saving: the same side cheaper on one venue after both fees.
    if (aside?.points === "pays") continue;
    for (const side of ["yes", "no"] as const) {
      const a = legOf(k, side, now);
      const b = legOf(q, side, now);
      if (!a || !b) continue;
      const [cheap, dear] = a.cost <= b.cost ? [a, b] : [b, a];
      const saving = dear.cost - cheap.cost;
      if (saving <= 0.001) continue;
      if (saving <= allow) {
        belowNoise += 1;
        continue;
      }
      const f = cheap.venue === "kalshi" ? k : q;
      cands.push({
        ...base(f, cheap, now, pairHead),
        key: `price-saving:${p.key}:${side}`,
        merge: `pair|${p.key}|${side}`,
        second: null,
        other: { venue: dear.venue, id: dear.id, cost: dear.cost, quoteAt: dear.quoteAt },
        score: (saving - allow) * freshness(age),
        scoreLine: `saving ${cents(saving)} less ${cents(allow)} for the quotes' age × freshness ${freshness(age)}`,
        stale: age == null || age > R.staleMinutes,
        staleLine: staleLine(age),
        reason: {
          type: "price-saving",
          label: REASON_LABEL["price-saving"],
          sentence: `${sideName(side, f.event, f.outcome)} costs ${cents(cheap.cost)} with the fee on ${VENUE[cheap.venue]} against ${cents(dear.cost)} on ${VENUE[dear.venue]}: ${cents(saving)} less for ${aside ? "what reads as the same question" : "the same contract"} (${sizeWords(cheap)}). A saving on a bet you already want, not an edge: it says nothing about whether ${side === "yes" ? "Yes" : "No"} is right.`,
        },
        wrongIf: "It is wrong if the two listings are not the same contract after all (read both rules), or the cheaper quote is gone by the time you look.",
        rules,
        comparable: cmp,
      });
    }
  }

  // ---- kept sets that pay whatever happens (the regular check's live prices)
  const notLockIns: NotLockIn[] = [];
  for (const l of input.locks) {
    if (!(l.profit >= 0.005) || !(l.outlay >= 0.005)) continue;
    const unsure = notLockIn(l);
    if (unsure) {
      notLockIns.push({ key: `${l.kind}:${l.title}`, name: l.title, why: unsure });
      continue;
    }
    const age = ageMinutes(l.checkedAt, now);
    const ret = l.profit / l.outlay;
    const venue: VenueId = l.venue === "polymarket" ? "polymarket" : "kalshi";
    const labels = (l.labels ?? []).filter(Boolean);
    const leg: Leg = { venue, side: "yes", id: "", url: l.url, price: l.outlay, fee: 0, cost: l.outlay, size: null, quoteAt: l.checkedAt, ageMin: age };
    cands.push({
      key: `lock-in:set:${l.kind}:${l.title}`,
      merge: `set|${l.kind}|${l.title}`,
      eventKey: `set|${l.title}`,
      eventTitle: l.title,
      outcome: "",
      name: l.title,
      leg,
      second: null,
      other: null,
      cost: l.outlay,
      closesAt: null,
      payoff: { days: null, perShare: l.profit, pct: ret, annual: null, line: `The set costs $${l.outlay.toFixed(2)} and pays $${(l.outlay + l.profit).toFixed(2)} whichever way it settles: ${(ret * 100).toFixed(1)}% after fees, at the sizes the check found. The money is tied up until every leg settles.` },
      tiedUntil: l.days != null && Number.isFinite(l.days) && Number.isFinite(Date.parse(l.checkedAt)) ? new Date(Date.parse(l.checkedAt) + l.days * 86400_000).toISOString() : null,
      drawer: { venue, id: "" },
      ...(l.kind === "field-yes" ? { setRule: l.rule ?? null } : {}),
      ...(l.check?.same ? { pairChecked: true as const } : {}),
      setLegs: l.legs.map((g, i) => `${legSide(l, i, labels[i])}${g.event}`),
      score: ret * freshness(age),
      scoreLine: `return after fees ${(ret * 100).toFixed(1)}% × freshness ${freshness(age)} (checked ${agoWords(age)})`,
      stale: age == null || age > R.staleMinutes,
      staleLine: age != null && age > R.staleMinutes ? `Stale: the check ran ${agoWords(age)}; these prices move fast and may be gone.` : null,
      reason: {
        type: "lock-in",
        label: REASON_LABEL["lock-in"],
        sentence: `${l.kind === "cross" ? "A pair across the two exchanges" : `A set of ${l.legs.length} bets on ${VENUE[venue] ?? "one exchange"}`} cost $${l.outlay.toFixed(2)} and pays $${(l.outlay + l.profit).toFixed(2)} whichever way it settles, at the live prices and sizes the regular check read ${agoWords(age)}: $${l.profit.toFixed(2)} after fees.${l.check?.same ? ` ${l.check.words}` : ""}`,
      },
      wrongIf: "It is wrong if a leg's price or size is gone before every leg fills, or a leg is voided: the set pays only when all of it is held.",
      rules: [],
      comparable: null,
    });
  }

  // ---- the outside view differs by more than its spread, the cost to act and the quote's age
  let viewsRead = 0;
  const notCounted: Array<{ name: string; why: string }> = [];
  for (const o of input.outside) {
    if (o.read.state !== "same") continue;
    const ids = new Set(o.read.rows.filter((r) => r.relation === "same").flatMap((r) => r.pairs.map((x) => x.outcomeId)));
    for (const id of ids) {
      const f = input.facts.get(fk(o.venue, id));
      if (!f || f.price == null || !twoSided(f)) continue;
      // The other exchange's price counts only when the two listings are the same bet.
      const rows = badPair.has(fk(f.venue, f.id)) || !sameBet.has(fk(f.venue, f.id)) ? o.read.rows.filter((r) => r.kind !== "exchange") : o.read.rows;
      const joins = input.newest?.join, points = joins ? pointsAt.get(fk(f.venue, f.id)) : undefined;
      const picked = input.newest?.pick(rows, f, sameBet.get(fk(f.venue, f.id)), points), label = outcomeLabel(f.event, f.outcome) || f.event;
      const view: OutsideView & { range?: readonly [number, number] } = joins && picked ? joins(picked, f, label) : outsideView(f.venue, { id: f.id, label, price: f.price, bid: f.bid, ask: f.ask, feeRate: f.feeRate }, { rows: picked?.rows ?? rows, state: o.read.state }, null, now);
      viewsRead += 1;
      if (picked) {
        input.newest!.seen?.({ f, rowsOne: rows, picked, view, allow: noise(f) });
        if (!picked.rows.length && picked.said.length) notCounted.push({ name: fullName(f.event, f.outcome), why: picked.said.join(" ") });
      }
      if (!view.beyond || view.gap == null || view.cost == null || view.chance == null) continue;
      const side = view.gap > 0 ? "yes" : "no";
      const here = legOf(f, side, now);
      if (!here) continue;
      const allow = noise(f);
      const left = Math.abs(view.gap) - view.cost - (view.spread ?? 0) - allow;
      if (!(left > 0)) {
        if (Math.abs(view.gap) - view.cost - (view.spread ?? 0) > 0) belowNoise += 1;
        continue;
      }
      // The best price for that side: the other venue's when it is the same bet and cheaper.
      // kpm196: with version 3, a listing whose rule pays on something else is not this bet at another price.
      const there = points?.some((d) => d.kind === "pays") ? undefined : sameBet.get(fk(f.venue, f.id));
      const thereLeg = there ? legOf(there, side, now) : null;
      const useThere = !!(there && thereLeg && thereLeg.cost < here.cost);
      const leg = useThere ? (thereLeg as Leg) : here;
      const lf = useThere ? (there as Fact) : f;
      const srcW = R.sources[Math.min(view.n, R.sources.length) - 1];
      const fr = freshness(leg.ageMin);
      const sideChance = side === "yes" ? view.chance : 1 - view.chance;
      cands.push({
        ...base(lf, leg, now, head(f)),
        key: `outside-view:${f.venue}:${f.id}:${side}`,
        merge: `${canon.get(fk(f.venue, f.id)) ?? fk(f.venue, f.id)}|${side}`,
        second: null,
        other: there && thereLeg ? { venue: useThere ? f.venue : there.venue, id: useThere ? f.id : there.id, cost: useThere ? here.cost : thereLeg.cost, quoteAt: useThere ? here.quoteAt : thereLeg.quoteAt } : null,
        implied: sideChance,
        score: left * srcW * fr,
        scoreLine: `gap ${cents(Math.abs(view.gap))} less cost ${cents(view.cost)}, spread ${cents(view.spread ?? 0)} and age ${cents(allow)} = ${cents(left)} × ${srcW} for ${view.n} ${view.n === 1 ? "source" : "sources"} × freshness ${fr}`,
        stale: leg.ageMin == null || leg.ageMin > R.staleMinutes,
        staleLine: staleLine(leg.ageMin),
        ...((l) => (l ? { sourceLine: l } : {}))(picked?.noFresh ? null : sourceLine(view.sources, leg.quoteAt)),
        ...(picked?.noFresh ? { noFresh: picked.noFresh } : {}),
        ...(view.range ? { orMore: true as const } : {}),
        ...(joins ? { outside: { n: view.n, unsure: picked?.unsure === true } } : {}),
        ...(picked?.said.length ? { said: picked.said } : {}),
        ...((k) => (k ? { contract: `${k}|${side}` } : {}))(picked ? sameContract(rows, f.id) : null),
        reason: {
          type: "outside-view",
          label: REASON_LABEL["outside-view"],
          sentence: `${view.n === 1 ? "One outside source puts" : `${view.n} independent outside sources put`} ${side === "yes" ? "Yes" : "No"} at ${view.range ? "no less than " : ""}${pctOf(sideChance)} (${view.sources.map((s) => `${s.name} ${pctOf(side === "yes" ? s.chance : 1 - s.chance)}`).join(", ")}) against ${cents(leg.cost)} here with the fee: ${cents(Math.abs(view.gap))} from the market's ${pctOf(view.market as number)}, more than the cost to act (${cents(view.cost)})${view.spread != null ? `, the sources' own spread (${cents(view.spread)})` : ""} and what the quote's age can move (${cents(allow)}) together.${view.n === 1 ? " It rests on one source." : ""}`,
        },
        wrongIf: `It is wrong if the outside ${view.n === 1 ? "source is" : "sources are"} off and the market is right: whether such a gap says anything the price does not is exactly what its test measures, and it has not been judged. ${view.change}`,
        rules: there && sameBet.has(fk(f.venue, f.id)) ? [ruleSide(f.venue === "kalshi" ? f : there), ruleSide(f.venue === "kalshi" ? there : f)] : [ruleSide(f)],
        comparable: there ? cmpOf.get(fk(f.venue, f.id)) ?? null : null,
      });
    }
  }

  // ---- the site's own reference clears its whole range after the fee
  for (const r of input.flags) {
    if ((r.band !== "A" && r.band !== "B") || !r.side || r.cost == null || r.price == null || r.fee == null || r.nearEdge == null || r.centreEdge == null || r.chance == null || r.near == null || r.far == null) continue;
    // Band B: the reference's centre beats the cost but its own range reaches the price. A lean, listed under every flag.
    const lean = r.band === "B";
    if (lean && !(r.centreEdge > 0)) continue;
    const venue: VenueId = r.venue === "polymarket" ? "polymarket" : "kalshi";
    const f = input.facts.get(fk(venue, r.id));
    const event = f?.event ?? r.title;
    const outcome = f?.outcome ?? "";
    const age = ageMinutes(r.quoteAt, now);
    const leg: Leg = { venue, side: r.side, id: r.id, url: r.url, price: r.price, fee: r.fee, cost: r.cost, size: r.size, quoteAt: r.quoteAt, ageMin: age, ...(f ? { feeRate: f.feeRate } : {}) };
    const fam = SPECS[r.family];
    const rel = r.familyState === "passed" ? 1 : 0.25;
    const there = sameBet.get(fk(venue, r.id));
    cands.push({
      eventKey: (f && head(f)?.key) || fk(venue, r.eventId || r.id),
      eventTitle: (f && head(f)?.title) || event,
      outcome: outcomeLabel(event, outcome),
      name: f ? fullName(event, outcome) : r.title,
      leg,
      cost: r.cost,
      closesAt: r.closesAt,
      payoff: payoff(r.cost, r.closesAt, now),
      drawer: { venue, id: r.id },
      setLegs: [],
      key: `model-flag:${venue}:${r.id}:${r.side}`,
      implied: r.chance,
      ...(lean ? { lean: true } : {}),
      merge: `${canon.get(fk(venue, r.id)) ?? fk(venue, r.id)}|${r.side}`,
      second: null,
      other: null,
      score: lean ? r.centreEdge * rel * freshness(age) : r.nearEdge * rel * freshness(age),
      scoreLine: `${lean ? `a lean, under every flag: ${cents(r.centreEdge)} left at the reference's centre` : `${cents(r.nearEdge)} left at the range's near end`} × ${rel} (${r.familyState === "passed" ? "its reference passed its test" : "its reference is untested"}) × freshness ${freshness(age)}`,
      stale: age == null || age > R.staleMinutes,
      staleLine: staleLine(age),
      reason: {
        type: "model-flag",
        label: lean ? MODEL_LEAN_LABEL : REASON_LABEL["model-flag"],
        sentence: `The site's ${fam.label.toLowerCase()} reference puts ${r.side === "yes" ? "Yes" : "No"} at ${pctOf(r.chance)} (its own range ${pctOf(Math.min(r.near, r.far))} to ${pctOf(Math.max(r.near, r.far))}) against a cost of ${cents(r.cost)} with the fee: ${lean ? `${cents(r.centreEdge)} a share is left if the reference is exactly right, but its own range reaches the price (${signedCents(r.nearEdge)} at the near end), so this is a lean, not a flag.` : `${cents(r.nearEdge)} a share is left even at the range's near end.`}${r.reasons.length ? ` From ${r.reasons.join("; ")}.` : ""} That kind of reference is ${r.familyState === "passed" ? "tested and passed" : r.familyState === "no edge" ? "tested and did not pass" : "untested"}.`,
      },
      wrongIf: `It is wrong if the reference is off by more than its own range (the true chance of ${r.side === "yes" ? "Yes" : "No"} under ${pctOf(r.cost)}), or the quote has moved since it was read.`,
      rules: f ? (there ? [ruleSide(venue === "kalshi" ? f : there), ruleSide(venue === "kalshi" ? there : f)] : [ruleSide(f)]) : [],
      comparable: f && there ? cmpOf.get(fk(venue, r.id)) ?? null : null,
    });
  }

  // ---- news and price apart (untested)
  for (const f of input.moved) {
    if (f.price == null || !twoSided(f) || (f.ask as number) - (f.bid as number) > R.maxSpread || f.dollarsDay < R.minDollars) continue;
    const m = input.media.get(fk(f.venue, f.eventId || f.id));
    if (!m || mediaStale(m, now)) continue; // No reading stored for the event, or an old one: "no news" cannot be told from "not looked".
    const move = f.changeDay;
    const st = m.stance.find((s) => s.outcomeId === f.id)?.balance ?? null;
    let side: "yes" | "no" | null = null;
    let sentence = "";
    let wrongIf = "";
    let value = 0;
    if (move != null && Math.abs(move) >= R.moveNoNews && m.n7 === 0 && (m.state === "none" || m.state === "older")) {
      // The price moved with no matched story in 7 days: the lean is back toward where it was.
      side = move > 0 ? "no" : "yes";
      value = Math.abs(move);
      sentence = `The price moved ${move > 0 ? "up" : "down"} ${Math.round(Math.abs(move) * 100)} points in a day to ${pctOf(f.price)}, and no story matched to this question is stored from the last 7 days. A move with no news the site can find sometimes fades; the lean is back toward where it was. Untested.`;
      wrongIf = "It is wrong if the move had a cause the site's news sources did not carry (most do): the market usually knows first.";
    } else if (st && st.reliable && (st.trend === "more toward yes" || st.trend === "more toward no") && move != null && Math.abs(move) < R.flat) {
      side = st.trend === "more toward yes" ? "yes" : "no";
      value = (st.now.yes + st.now.no) / 100;
      sentence = `Matched headlines moved ${st.trend === "more toward yes" ? "toward yes" : "toward no"} (${st.now.yes} for yes, ${st.now.no} for no, ${st.now.neutral} neither in 7 days; ${st.prior.yes}, ${st.prior.no}, ${st.prior.neutral} the week before) while the price moved under a point in a day (${pctOf(f.price)}). Untested: a count of headlines is not a chance.`;
      wrongIf = "It is wrong if the price already holds what the headlines say (the usual case), or the stance reading misjudged the headlines.";
    }
    if (!side) continue;
    const leg = legOf(f, side, now);
    if (!leg) continue;
    cands.push({
      ...base(f, leg, now, head(f)),
      key: `divergence:${f.venue}:${f.id}:${side}`,
      merge: `${canon.get(fk(f.venue, f.id)) ?? fk(f.venue, f.id)}|${side}`,
      second: null,
      other: null,
      score: value * freshness(leg.ageMin),
      scoreLine: `size of the divergence ${value.toFixed(2)} × freshness ${freshness(leg.ageMin)}; ranked after every other reason`,
      stale: leg.ageMin == null || leg.ageMin > R.staleMinutes,
      staleLine: staleLine(leg.ageMin),
      reason: { type: "divergence", label: REASON_LABEL.divergence, sentence },
      wrongIf,
      rules: [ruleSide(f)],
      comparable: null,
    });
  }

  // ---- one row per outcome and side: the strongest reason stands, the others are listed under it
  const sorted = [...cands].sort(byPlace);
  const seen = new Map<string, BestBet>();
  const kept: BestBet[] = [];
  const perEvent = new Map<string, number>();
  const counts: Record<ReasonType, number> = { "lock-in": 0, "outside-view": 0, "model-flag": 0, "price-saving": 0, divergence: 0 };
  let leans = 0;
  let noFresh = 0;
  const byContract = new Map<string, BestBet>();
  for (const c of sorted) {
    const had = seen.get(c.merge);
    if (had) {
      had.also.push(c.reason);
      continue;
    }
    // kpm156, version 2 only: two listings of one outside contract and side are one opinion, so the second is named in the first's row.
    const twin = c.contract ? byContract.get(c.contract) : undefined;
    if (twin) {
      (twin.twins ??= []).push({ venue: c.leg.venue, id: c.leg.id, cost: c.leg.cost, quoteAt: c.leg.quoteAt, url: c.leg.url });
      seen.set(c.merge, twin);
      input.newest?.twin?.({ of: twin.key, row: rowOf(c) });
      continue;
    }
    if (c.lean) leans += 1;
    else if (c.noFresh) noFresh += 1;
    else counts[c.reason.type] += 1;
    const { contract } = c;
    const row = rowOf(c);
    seen.set(c.merge, row);
    const n = perEvent.get(c.eventKey) ?? 0;
    if (n >= R.perEvent) continue;
    perEvent.set(c.eventKey, n + 1);
    kept.push(row);
    if (contract) byContract.set(contract, row);
  }
  const rows = orderCheapYes(kept.slice(0, R.top)).map((r, i) => ({ ...r, rank: i + 1 }));

  const whyN = new Map<SetAside["why"], number>();
  for (const s of setAside) whyN.set(s.why, (whyN.get(s.why) ?? 0) + 1);
  const times = [...input.pairs.flatMap((p) => [p.kalshi.seenAt, p.polymarket.seenAt]), ...rows.map((r) => r.leg.quoteAt)].filter((x): x is string => !!x).sort();
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const header: BestBetsHeader = {
    lockIns: counts["lock-in"],
    outsideGaps: counts["outside-view"],
    modelFlags: counts["model-flag"],
    modelLeans: leans,
    savings: counts["price-saving"],
    divergences: counts.divergence,
    ...(input.newest ? { noFresh } : {}),
    pairs: input.pairs.length,
    setAside: setAside.length,
    setAsideWhy: [...whyN].map(([why, n]) => ({ why, n })).sort((a, b) => b.n - a.n),
    rawUnderDollar,
    belowNoise,
    quotesFrom: times[0] ?? null,
    quotesTo: times[times.length - 1] ?? null,
    line: `${counts["lock-in"] === 0 ? "No true lock-in right now" : plural(counts["lock-in"], "true lock-in", "true lock-ins")}; ${plural(counts["outside-view"], "outside-view gap", "outside-view gaps")} beyond cost${noFresh ? ` and ${noFresh} with no fresh chance` : ""} (${viewsRead} outcomes had an outside source); ${plural(counts["model-flag"], "model flag", "model flags")}${leans ? ` and ${plural(leans, "weaker model lean", "weaker model leans")}` : ""}; ${plural(counts["price-saving"], "price saving", "price savings")}; ${plural(counts.divergence, "news-and-price divergence", "news-and-price divergences")}. ${setAside.length} of ${input.pairs.length} matched questions set aside as not the same bet.`,
  };
  return { v: 1, ...(input.newest ? { view: input.newest.join ? (3 as const) : (2 as const), ...(notCounted.length ? { notCounted } : {}) } : {}), order: BEST_ORDER, at: new Date(now).toISOString(), rows, total: kept.length, setAside: [...setAside].sort((a, b) => (b.pairAfterFees ?? -1) - (a.pairAfterFees ?? -1) || (a.key < b.key ? -1 : 1)), header, note: null, ...(notLockIns.length ? { notLockIns } : {}) };
}

/** The list's order: the reason, leans under flags, gaps with no fresh chance under the others, then the score. */
export function byPlace(a: Pick<BestBet, "reason" | "lean" | "noFresh" | "score" | "key">, b: Pick<BestBet, "reason" | "lean" | "noFresh" | "score" | "key">): number {
  const tier = (t: ReasonType) => BEST_BETS_RULE.order.indexOf(t);
  return tier(a.reason.type) - tier(b.reason.type) || Number(!!a.lean) - Number(!!b.lean) || Number(!!a.noFresh) - Number(!!b.noFresh) || b.score - a.score || (a.key < b.key ? -1 : 1);
}
function rowOf({ merge: _merge, contract: _contract, ...rest }: Cand): BestBet {
  return { ...rest, rank: 0, also: [], tested: testedOf(rest), lead: leadOf(rest) };
}

/** The part with nothing in it and a line saying why, for a picture built when the stored rows could not be read. */
export function emptyBestBets(now: number, note: string): BestBetsPart {
  return { ...buildBestBets({ pairs: [], flags: [], outside: [], moved: [], media: new Map(), locks: [], facts: new Map(), paths: new Map() }, now), note };
}

function testedOf(c: Pick<Cand, "reason">): Tested {
  const t = c.reason.type;
  if (t === "lock-in") return untested(t, REASON_TESTS[t], "The sum is arithmetic on quotes; whether lock-ins listed here could be filled and settled as one bet is not yet recorded.");
  if (t === "outside-view") return untested(t, REASON_TESTS[t], "The outside view's own forward test is judged once on 2027-06-30.");
  if (t === "model-flag") return untested(t, REASON_TESTS[t], "Each day's top reference picks are written down and graded; that test is judged on 2027-06-30.");
  if (t === "price-saving") return untested(t, null, "Paying less for the same contract needs no forecast, but that the two listings settled the same way is not yet recorded.");
  return untested(t, null);
}

/** What the row may say first. Firm wording only once its reason's test has passed; today none has. */
function leadOf(c: Pick<Cand, "reason" | "leg">): string {
  if (c.reason.type === "lock-in") return "Lock-in as listed (untested)";
  if (c.reason.type === "price-saving") return `Cheapest ${c.leg.side === "yes" ? "Yes" : "No"}: ${VENUE[c.leg.venue]}`;
  return `Our lean: ${c.leg.side === "yes" ? "Yes" : "No"} (untested)`;
}

/** Rows grouped under their event's heading, events in the order of their best row. Ranks stay the list's own. */
/**
 * accuracy2 (2026-12-21): the ranked rows drawn before "Show all": What to buy › Bets measured 35,130 px on a phone
 * (live check 2026-12-20), most of it the forty rows of this list, each with its plain and its detailed reading. The
 * order, the ranks and the rows written down as picks are unchanged; only how many are drawn until asked.
 */
export const BEST_SHOWN_FIRST = 10;

/** The rows drawn: the first BEST_SHOWN_FIRST until the list is opened. Pure. */
export function shownBestRows<T>(rows: readonly T[], all: boolean, first = BEST_SHOWN_FIRST): T[] {
  return all ? [...rows] : rows.slice(0, first);
}

/** Which order a list, and each row written from it, was made under: 2 puts cheap Yes bets last within their reason; none is the first order. */
export const BEST_ORDER = 2;

/** One Yes bought alone at 2 to 20 cents, both ends in, by the asking price the row prints (before the fee): the bets of the cheap Yes test. A pair or a kept set is not one. */
export const cheapYesRow = (r: Pick<BestBet, "leg" | "second" | "setLegs">): boolean => !r.second && !r.setLegs.length && isCheapYes(r.leg.side, r.leg.price);

/**
 * The owner's order of 2026-12-30 (register 2026-12-30-kpm5-cheap-yes-below): within each reason, and leans apart from
 * flags, cheap Yes bets after the others, each part in the order it had. Nothing is added or removed. Used once, when the
 * list is built; the page and the daily record both read that list.
 */
export function orderCheapYes<T extends Pick<BestBet, "leg" | "second" | "setLegs" | "reason" | "lean" | "noFresh">>(rows: readonly T[]): T[] {
  const part = (r: T) => `${r.reason.type}|${!!r.lean}|${!!r.noFresh}`;
  return [...new Set(rows.map(part))].flatMap((p) => {
    const mine = rows.filter((r) => part(r) === p);
    return [...mine.filter((r) => !cheapYesRow(r)), ...mine.filter(cheapYesRow)];
  });
}

/** Why cheap Yes bets come lower, in the finished test's own figures; null for a list made under the first order. */
export function cheapOrderLine(part: Pick<BestBetsPart, "order">): string | null {
  if (part.order !== BEST_ORDER) return null;
  const { kalshi: k, polymarket: p, bets } = cheapRead;
  return `Yes bets priced 2¢ to 20¢ come after the others listed for the same reason, because they lost money in our test. Of ${bets} on each exchange, asked about ${Math.round(k.asked)}¢, ${Math.round(k.came)}% came true on ${k.name} and ${Math.round(p.came)}% on ${p.name}.`;
}

/** The rows under their event's heading, in list order. A cheap Yes keeps its own lower place, under a second heading if need be, and is not lifted to its event's first row. */
export function groupByEvent(rows: readonly BestBet[]): Array<{ eventKey: string; title: string; rows: BestBet[] }> {
  const out: Array<{ eventKey: string; title: string; rows: BestBet[] }> = [];
  const keyOf = (r: BestBet) => (cheapYesRow(r) ? `${r.eventKey}|cheap|${r.reason.type}|${!!r.lean}` : r.eventKey);
  const at = new Map<string, number>();
  for (const r of rows) {
    const i = at.get(keyOf(r));
    if (i == null) {
      at.set(keyOf(r), out.length);
      out.push({ eventKey: keyOf(r), title: r.eventTitle, rows: [r] });
    } else out[i].rows.push(r);
  }
  return out;
}

/** "How this is ranked", as the page prints it: the fixed order and every weight. */
export function rankingText(): string[] {
  const R = BEST_BETS_RULE;
  const fresh = `${R.fresh.map(([m, w]) => `${w} up to ${m >= 60 ? `${m / 60} h` : `${m} min`}`).join(", ")}, ${R.freshOld} older`;
  return [
    `Rows are ordered by reason type first, always in this order: lock-ins, outside-view gaps, model flags, price savings, news-and-price divergences. A weaker reason never outranks a stronger one. Within a reason, a single Yes at 2¢ to 20¢ (both ends in, by its asking price before the fee) goes after the others, since 30 December 2026.`,
    `Lock-ins: by the return after both fees (what is left of $1, over what the pair costs), times a freshness weight for the older of the two quotes (${fresh}).`,
    `Outside-view gaps: the gap between the outside view and the market, less the cost to act, the outside sources' own spread and what the quote's age can move; times ${R.sources[0]} for one source, ${R.sources[1]} for two, ${R.sources[2]} for three or more; times the same freshness weight.`,
    `Model flags: what is left after the fee at the near end of the reference's own range, times 1 if that kind of reference passed its test and 0.25 while it is untested, times freshness. A model lean (the reference's centre beats the cost but its own range reaches the price) is listed under every flag, by what is left at the centre, and is never counted as a flag.`,
    `Price savings: the saving after both fees less what the two quotes' age can move, times freshness.`,
    `Divergences: by the size of the day's move (or the number of headlines taking a side), last of all.`,
    `What a quote's age can move: where the site holds a price path for the market, the largest move that path made over a span as long as the quote's age; otherwise ${(R.agePerHour * 100).toFixed(0)}¢ for each hour of age, at most ${(R.ageCap * 100).toFixed(0)}¢ (a written-down allowance, not a measurement). A gap no larger than that is not listed as a gap.`,
    `A quote read more than ${R.staleMinutes} minutes ago is marked stale. At most ${R.perEvent} rows from one question, ${R.top} rows in all. An outcome with two reasons is one row: the stronger reason stands and the other is listed under it.`,
    `A matched pair is the same bet only when both listings name the same settlement source, close within a day of each other, both have a bid and an ask, and are no more than ${Math.round(PAIR_GAP_CEILING * 100)}¢ a pair apart, and neither is past its close or untraded for a day. Kalshi names most sources on the series rather than in a market's rule: where its rule names none, the source Kalshi lists for the series is used, and the row says so. Every other pair is set aside and never ranked.`,
  ];
}

const usd = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The price line of a kept set (a lock-in the regular check found), or null for any other row, whose legs are drawn
 * one contract at a time. A set's figures are the whole set at the sizes the check found, in dollars: drawn as one
 * contract's price in cents they read "Yes at 452967.9¢" (debug2, 2026-12-13).
 */
export function priceLine(r: Pick<BestBet, "setLegs" | "cost" | "payoff" | "leg">): string | null {
  if (!r.setLegs.length) return null;
  const pays = r.cost + (r.payoff.perShare ?? 0);
  return `The whole set: ${usd(r.cost)} for every leg at the sizes the check found, paying ${usd(pays)} whichever way it settles · checked ${agoWords(r.leg.ageMin)}`;
}

/**
 * What the Today card says a row costs: a kept set's whole outlay in dollars, any other row one contract's cost in
 * cents with its side and venue. A set drawn as one contract read "Yes on Kalshi 2513788.6¢ after the fee" (debug2).
 */
export function glanceCost(r: Pick<BestBet, "setLegs" | "cost" | "leg">, venueName: (v: string) => string): string {
  if (r.setLegs.length) return `the whole set ${usd(r.cost)} with fees`;
  return `${r.leg.side === "yes" ? "Yes" : "No"} on ${venueName(r.leg.venue)} ${(r.leg.cost * 100).toFixed(1)}¢ after the fee`;
}

/**
 * The kept list as a page may show it (kpm2): without the kept sets the current rule does not prove, or whose check is
 * past the age limit, their count taken off the header. kpm5: a pair kept before pairs were checked is named apart with
 * the reason the same list set it aside for, never as a lock-in. The stored list and the day's written rows are not changed.
 */
export function heldSets(part: BestBetsPart, now: number): BestBetsPart {
  const unsure = part.rows.filter((r) => /^lock-in:set:(cross|deadline):/.test(r.key) && !r.pairChecked);
  const rows = part.rows.filter((r) => !unsure.includes(r) && (!r.setLegs.length || ((!r.key.startsWith("lock-in:set:field-yes:") || r.setRule === FIELD_RULE) && setFresh(r.leg.quoteAt, now))));
  const gone = part.rows.length - rows.length;
  if (!gone) return part;
  const lockIns = Math.max(0, part.header.lockIns - gone);
  const said = part.header.line.replace(/^(No true lock-in right now|\d+ true lock-ins?)/, lockIns === 0 ? "No true lock-in right now" : `${lockIns} true ${lockIns === 1 ? "lock-in" : "lock-ins"}`);
  const apart = unsure.map((r) => ({ key: r.key, name: r.name, why: part.setAside.find((s) => s.name === r.name)?.reason ?? (r.key.startsWith("lock-in:set:deadline:") ? DEADLINE_WORDS : UNCHECKED.words) }));
  return { ...part, ...(apart.length ? { notLockIns: [...(part.notLockIns ?? []), ...apart] } : {}), rows: rows.map((r, i) => ({ ...r, rank: i + 1 })), total: Math.max(0, part.total - gone), header: { ...part.header, lockIns, line: said } };
}
