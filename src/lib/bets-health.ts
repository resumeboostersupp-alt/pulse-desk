// Is the Kalshi and Polymarket data flowing? Pure rules that turn a picture of the whole pipeline, read from the
// database by src/lib/bets-health.server.ts, into a short list of plain findings: each "ok", "watch" or "broken",
// with one sentence and the number behind it. Each exchange is judged on its own, so one can be dead for days
// while the other keeps refreshing, and the page and the health endpoint both say which.
// Nothing here asks an exchange or the database: every rule can be tested on a made-up picture.
import { refusalKind, type RefusalPicture } from "./exchange-queue.ts";
import { BETS_LIMIT_MIN } from "./health.ts";
import { GRADE_ALERT_HOURS } from "./bets-guard.ts";

import type { ExchangeRequests } from "./exchange-pacer.ts";

export type Venue = "kalshi" | "polymarket";
export const VENUES: readonly Venue[] = ["kalshi", "polymarket"];
export const VENUE_NAME: Record<Venue, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
/** Which exchange a refused host belongs to (bets-guard writes refusals down by host, e.g. "api.elections.kalshi.com"). */
export const venueOfHost = (host: string): Venue | null => (/(^|\.)kalshi\.com$/i.test(host) ? "kalshi" : /(^|\.)polymarket\.com$/i.test(host) ? "polymarket" : null);

/** One exchange's part of the pipeline, all read from the database. Times are ISO strings in UTC; ages are minutes or hours as named. */
export type VenuePicture = {
  venue: Venue;
  /** Open bets stored (one row per outcome that can be bought) and the questions they make up. */
  open: number;
  questions: number;
  /** The newest and oldest time an open bet was last seen on the exchange, and how long ago, in minutes. */
  newestSeen: string | null;
  oldestSeen: string | null;
  newestAgeMin: number | null;
  oldestAgeMin: number | null;
  /** How many open bets were seen in the last 30, 120 and 1,440 minutes. */
  seen30: number;
  seen120: number;
  seen1440: number;
  /** Quote checks, each a count of open bets: a bid and an ask both present; a bid above the ask; a price, bid or ask outside 0 to 1; an empty outcome label; a closing time over a day past. */
  twoSided: number;
  bidAboveAsk: number;
  outsideUnit: number;
  emptyOutcome: number;
  closedListed: number;
  /** The last time this exchange refused a request from this site (any of its hosts), and whether it is still cooling off (not asked again). */
  refusedAt: string | null;
  refusedAgeMin: number | null;
  coolingUntil: string | null;
  /** Grading: settled bets written in the last day (with how many were written as void), bets closed over two hours ago still waiting, how many of those have waited over a day, and the oldest wait in hours. */
  gradedDay: number;
  voidDay: number;
  waiting: number;
  waitingOverDay: number;
  oldestWaitHours: number | null;
  /**
   * Of `waiting`, the bets waiting on this site's grading (betsnext 2026-12-14): never asked though due for over an
   * hour, or not asked again within an hour of their recheck time (bets-guard overdueSql). Target zero; any is a watch.
   */
  waitingOnUs?: number;
  /** Of `waiting`, the bets asked in time that the exchange has not settled yet (in review, disputed, still trading). */
  waitingOnExchange?: number;
  /** kpm198: of `waiting`, the bets Kalshi settled at a part of a dollar: final, neither yes nor no, asked about once a week. */
  paidInPart?: number;
  /** How long ago the oldest bet waiting on us closed, in hours. */
  oldestOnUsHours?: number | null;
  /** The daily record of prices (bet_marks): rows written today, and the last day anything was written. */
  marksToday: number;
  lastMarkDay: string | null;
  /** The forward record's run (outside_seen): questions read live today, and questions whose exchange did not answer live today, once or twice. */
  askedToday: number;
  missedOnce: number;
  missedTwice: number;
};

export type SourceRow = { source: string; rev: number; today: number; all: number; settled: number };
export type ObservationRow = { source: string; today: number; all: number };
export type CollectorNote = { at: string; ok: boolean; note: string; /** audit19: each part of the exchanges' run with its seconds (jobs/bets-parts.ts), slowest first, when kept. */ parts?: Array<[string, number]> };

export type BetsPicture = {
  /** The database's own clock, and how many hours into its day (UTC) it is: "today" below means its day. */
  at: string;
  today: string;
  hoursIntoDay: number;
  /** Set when the database could not be read at all; everything else is then empty. */
  error: string | null;
  venues: Record<Venue, VenuePicture>;
  refresh: {
    /** The last refresh that stored something (kv 'bets-cover') and the last one started (kv 'bets-started'). */
    lastStoredAt: string | null;
    lastStoredAgeMin: number | null;
    lastTriedAt: string | null;
    lastTriedAgeMin: number | null;
    /** What the last stored refresh covered; refused is true when either exchange refused during it. */
    cover: { kalshiWhole: boolean; kalshiPages: number; polymarketEvents: number; refused: boolean } | null;
    /** Kalshi's list is read over several refreshes: whether one is part-way, and when that pass began. */
    kalshiMidPass: boolean;
    kalshiPassStartedAt: string | null;
  };
  gaps: { lastCheckAt: string | null; lastCheckAgeMin: number | null; checksDay: number };
  forward: { rows: SourceRow[]; today: number; all: number; settled: number; rev2All: number; lastAt: string | null; lastAgeMin: number | null };
  observations: { rows: ObservationRow[]; today: number; all: number; lastAgeMin: number | null };
  /**
   * When the stored-list counts (open, seen in the last 30/120/1,440 minutes, the quote checks, closed but listed) were
   * counted, if they come from the summary the exchanges' run keeps (bets-health.server.ts, LIST_SUMMARY_KEY) rather
   * than a pass over every stored bet; absent or null when counted live. The ages are always worked out now.
   */
  listAsOf?: string | null;
  /** The bets step's own notes, newest first, when the collector keeps them (kv 'bets-notes'); notesKept is false when it does not. */
  notes: CollectorNote[];
  notesKept: boolean;
  /**
   * Requests this site sent to each exchange in the last hour and day, by pacer share (lists, grading, live, trades,
   * other), refusals and the last Retry-After, added up from every server process's counts (exchange-pacer.ts).
   * Absent when no process has written counts yet.
   */
  requests?: Record<Venue, ExchangeRequests> | null;
  /** kpm3-a: Kalshi's kept refusals, each with its status, who asked and what the site had sent in the ten seconds before (exchange-queue.ts). */
  refusals?: RefusalPicture | null;
};

export type Level = "ok" | "watch" | "broken";
export type Finding = { id: string; venue: Venue | null; level: Level; text: string; figure: number | null };

// ------------------------------------------------------------------ thresholds

/** Polymarket is re-read every half hour and Kalshi's list a part at a time each half hour: a newest quote over an hour old means a refresh was missed. */
export const STALE_WATCH_MIN = 60;
/** Past the health endpoint's own limit (two hours) an exchange's list is called stale: what the page shows are stored quotes. */
export const STALE_BROKEN_MIN = BETS_LIMIT_MIN;
/** Kalshi's whole list takes four or five refreshes; Polymarket's least-traded events drop off its first pages. Under half the stored bets seen in a day means most of what is shown is old. */
export const SEEN_DAY_WATCH_SHARE = 0.5;
/** Under this share of open bets with both a bid and an ask, the "who to pick" board has little to work with. */
export const TWO_SIDED_WATCH_SHARE = 0.3;
/** The store's guard drops any bid above the ask and any price outside 0 to 1, so even one stored means the guard was bypassed. */
export const BAD_QUOTE_BROKEN = 1;
/** Bets whose closing time is over a day past but are still listed: a few are exchanges running late; more than this share means closed bets are not being taken off. */
export const CLOSED_LISTED_WATCH_SHARE = 0.05;
/** Grading looks at bets two hours after they close; any bet still waiting after a day is worth a look. */
export const GRADE_WAIT_WATCH_HOURS = 24;
/** A bet with no result two weeks after closing is written as void, so anything older than this (with a day's slack) means grading has stopped for it. */
export const GRADE_WAIT_BROKEN_HOURS = 15 * 24;
/** The day's prices are written by the first refresh of the day; allow this many hours into the day before calling a missing day a fault. */
export const MARK_GRACE_HOURS = 2;
/** The forward record's run takes questions through the day; allow this many hours before an empty day is called not filling. */
export const FORWARD_GRACE_HOURS = 3;
/** The gap check runs every quarter of an hour at most; an hour without one means it has stopped riding along. */
export const GAPS_WATCH_MIN = 60;

// ------------------------------------------------------------------ wording

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** The verb that agrees with a count: verb(1, "shows", "show") is "shows". */
const verb = (n: number, one: string, many: string) => (n === 1 ? one : many);
/** "7 hours", "45 minutes", "3 days": the age in the largest whole unit that reads naturally. */
export function sinceWords(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 90) return plural(m, "minute");
  const h = Math.round(m / 60);
  if (h < 48) return plural(h, "hour");
  return plural(Math.round(h / 24), "day");
}
/** The default clock: HH:MM in UTC, said as such. The page passes the visitor's own clock. */
export const utcClock = (iso: string): string => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "an unknown time";
  return `${new Date(t).toISOString().slice(11, 16)} UTC`;
};
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
/** Under this age a time is said by the clock alone ("09:14"); older, a bare clock time would read as today's, so the age is said instead. */
export const CLOCK_WITHIN_MIN = 12 * 60;
/** When something happened: "at 09:14" within the last twelve hours, "2 days ago" before that. */
export function whenWords(iso: string, ageMin: number | null, clock: (iso: string) => string = utcClock): string {
  if (ageMin != null && Number.isFinite(ageMin) && ageMin > CLOCK_WITHIN_MIN) return `${sinceWords(ageMin)} ago`;
  return `at ${clock(iso)}`;
}

// ------------------------------------------------------------------ rules

/** The findings for one exchange. */
export function venueFindings(p: BetsPicture, venue: Venue, clock: (iso: string) => string = utcClock): Finding[] {
  const v = p.venues[venue];
  const name = VENUE_NAME[venue];
  const out: Finding[] = [];
  const add = (id: string, level: Level, text: string, figure: number | null) => out.push({ id: `${venue}-${id}`, venue, level, text, figure });
  const cooling = v.coolingUntil != null;

  // Is the list being refreshed? A refusal is named with it, said by the clock only when it was recent, so an old
  // refusal is never read as today's.
  const refusal = v.refusedAt ? `; it last refused this site's requests ${whenWords(v.refusedAt, v.refusedAgeMin, clock)}` : "";
  if (!v.open || v.newestAgeMin == null) {
    // Stored bets not seen for two days are deleted, so an exchange dead for longer than that leaves nothing here.
    add("list", "broken", `No open ${name} bets are stored: its list has not been read in the last two days, or it was emptied${refusal}.`, 0);
  } else if (v.newestAgeMin > STALE_BROKEN_MIN) {
    add("list", "broken", `${name}'s list has not been refreshed for ${sinceWords(v.newestAgeMin)}${refusal}. Its prices on this site are stored ones, last read ${v.newestSeen ? whenWords(v.newestSeen, v.newestAgeMin, clock) : "then"}.`, Math.round(v.newestAgeMin));
  } else if (v.newestAgeMin > STALE_WATCH_MIN) {
    add("list", "watch", `${name}'s list was last refreshed ${sinceWords(v.newestAgeMin)} ago, later than its half-hourly round.`, Math.round(v.newestAgeMin));
  } else {
    add("list", "ok", `${name} is refreshing normally: its newest quote was read ${sinceWords(v.newestAgeMin)} ago.`, Math.round(v.newestAgeMin));
  }

  // A refusal still cooling off: the exchange is not asked again until it has passed.
  if (cooling && v.refusedAt) {
    add("refused", "watch", `${name} refused this site's requests at ${clock(v.refusedAt)}; it is not asked again until ${clock(v.coolingUntil as string)}, so its prices until then are stored ones.`, v.refusedAgeMin == null ? null : Math.round(v.refusedAgeMin));
  }

  // kpm3-a: a block is no matter of pace: asking less or later would not cure it, so it is named apart.
  if (venue === "kalshi" && p.refusals && p.refusals.blocks > 0) {
    const last = p.refusals.last.find((r) => refusalKind(r.status, r.challenge) === "block");
    add("blocked", "watch", `${name} answered ${last?.challenge ? "with a check for a person" : `"not allowed" (${last?.status ?? "no status"})`} ${p.refusals.blocks === 1 ? "once" : `${p.refusals.blocks} times`} in the last week. That is not a request limit, so asking less does not cure it.`, p.refusals.blocks);
  }

  if (v.open) {
    // Counted from the summary the exchanges' run keeps: said with the time it was counted (its windows end then).
    const asOf = p.listAsOf ? ` (counted ${whenWords(p.listAsOf, null, clock)})` : "";
    // How much of what is shown was read recently.
    const dayShare = v.seen1440 / v.open;
    if (dayShare < SEEN_DAY_WATCH_SHARE) add("stored", "watch", `${v.seen1440 ? `Only ${pct(v.seen1440, v.open)}%` : "None"} of the ${plural(v.open, "open bet")} stored for ${name} were read in the last day${asOf}; ${v.seen1440 ? "the rest are" : "all are"} stored quotes up to two days old.`, v.seen1440);
    // Quotes the store should never hold.
    if (v.bidAboveAsk >= BAD_QUOTE_BROKEN) add("crossed", "broken", `${plural(v.bidAboveAsk, "stored bet")} for ${name} ${verb(v.bidAboveAsk, "shows", "show")} a bid above the ask, which the store is meant to refuse.`, v.bidAboveAsk);
    if (v.outsideUnit >= BAD_QUOTE_BROKEN) add("unit", "broken", `${plural(v.outsideUnit, "stored bet")} for ${name} ${verb(v.outsideUnit, "carries", "carry")} a price outside 0 to 1, which the store is meant to refuse.`, v.outsideUnit);
    if (v.emptyOutcome > 0) add("label", "watch", `${plural(v.emptyOutcome, "stored bet")} for ${name} ${verb(v.emptyOutcome, "has", "have")} no outcome name.`, v.emptyOutcome);
    if (v.twoSided / v.open < TWO_SIDED_WATCH_SHARE) add("quotes", "watch", `Only ${pct(v.twoSided, v.open)}% of ${name}'s stored bets have both a price to buy and a price to sell (a two-sided quote).`, v.twoSided);
    // Polymarket keeps a market open, and taking orders, after its scheduled end date until it is resolved, sometimes for
    // months (checked 2026-12-14: its own list of active markets holds hundreds whose end date passed, back to 2025), so
    // a Polymarket bet past its date and still listed is the exchange's state, not a stale store (actionsgreen).
    if (venue === "polymarket" && v.closedListed / v.open > CLOSED_LISTED_WATCH_SHARE) add("closed", "ok", `${plural(v.closedListed, "bet")} on ${name} ${verb(v.closedListed, "is", "are")} past ${v.closedListed === 1 ? "its" : "their"} scheduled end date and still open on Polymarket, which closes a market only when it is resolved${asOf}.`, v.closedListed);
    else if (v.closedListed / v.open > CLOSED_LISTED_WATCH_SHARE) add("closed", "watch", `${plural(v.closedListed, "bet")} on ${name} closed over a day ago but ${verb(v.closedListed, "is", "are")} still listed${asOf}.`, v.closedListed);
  }

  // Grading of settled bets. betsnext 2026-12-14: when the picture carries the grading queue's memory, only the wait on
  // this site is a fault (any bet past its recheck time by over an hour is a watch); bets the exchange has not settled
  // yet are said apart, never as a fault. A picture without it (kept from before migration 0109) is judged as before.
  if (v.waitingOnUs != null) {
    const onUs = v.waitingOnUs;
    const onThem = v.waitingOnExchange ?? Math.max(0, v.waiting - onUs);
    // audit21: the third part of the waiting count, so the three add up to it: bets closed within the first-ask window
    // (bets-guard overdueSql: 2 + GRADE_ALERT_HOURS hours) and not asked yet. At 19:30Z on 2026-12-24 Kalshi's waiting
    // count was 1,313 with 0 on this site and 1,291 on Kalshi: 22 were said nowhere.
    const inPart = v.paidInPart ?? 0;
    const notYet = v.waitingOnExchange != null ? Math.max(0, v.waiting - onUs - onThem - inPart) : 0;
    const fresh = notYet ? `${plural(notYet, "bet")} closed in the last ${2 + GRADE_ALERT_HOURS} hours ${verb(notYet, "is", "are")} not yet due to be asked` : "";
    const them = [onThem ? `${plural(onThem, "closed bet")} ${verb(onThem, "waits", "wait")} on ${name} to settle (in review, disputed or still trading past ${onThem === 1 ? "its" : "their"} date)` : "", inPart ? `${plural(inPart, "closed bet")} ${verb(inPart, "was", "were")} paid out in part by ${name}, neither yes nor no` : "", fresh].filter(Boolean).join("; ");
    const graded = v.gradedDay ? `${plural(v.gradedDay, "bet")} graded in the last day` : "none graded in the last day";
    if (v.oldestOnUsHours != null && v.oldestOnUsHours > GRADE_WAIT_BROKEN_HOURS) {
      add("grading", "broken", `${plural(onUs, "closed bet")} on ${name} ${verb(onUs, "waits", "wait")} on this site's grading, the oldest closed ${sinceWords(v.oldestOnUsHours * 60)} ago${them ? `; ${them}` : ""}.`, onUs);
    } else if (onUs > 0) {
      add("grading", "watch", `${plural(onUs, "closed bet")} on ${name} ${verb(onUs, "has", "have")} waited over an hour for this site to ask about ${onUs === 1 ? "its" : "their"} result; ${graded}${them ? `; ${them}` : ""}.`, onUs);
    } else {
      add("grading", "ok", `No ${name} bet waits on this site's grading; ${graded}${them ? `; ${them}` : ""}.`, v.gradedDay);
    }
  } else if (v.oldestWaitHours != null && v.oldestWaitHours > GRADE_WAIT_BROKEN_HOURS) {
    add("grading", "broken", `${plural(v.waiting, "closed bet")} on ${name} ${verb(v.waiting, "waits", "wait")} to be graded, the oldest for ${sinceWords(v.oldestWaitHours * 60)}: past the two weeks after which a bet the exchange reports no result for is written as void.`, v.waiting);
  } else if (v.waitingOverDay > 0) {
    add("grading", "watch", `${plural(v.waitingOverDay, "closed bet")} on ${name} ${v.waitingOverDay === 1 ? "has" : "have"} waited more than a day to be graded${v.gradedDay ? `; ${plural(v.gradedDay, "was", "were")} graded in the last day` : "; none was graded in the last day"}.`, v.waitingOverDay);
  } else {
    add("grading", "ok", v.gradedDay ? `${plural(v.gradedDay, "settled bet")} on ${name} graded in the last day; none has waited over a day.` : `No ${name} bet is waiting to be graded.`, v.gradedDay);
  }

  // The daily record of prices.
  if (v.marksToday === 0 && p.hoursIntoDay >= MARK_GRACE_HOURS && v.open) {
    add("marks", "watch", `No ${name} price has been written to the daily record today${v.lastMarkDay ? `; the last was on ${v.lastMarkDay}` : ""}.`, 0);
  }

  // The forward record's run asked this exchange's questions live; a run of misses means it would not answer.
  if (v.askedToday === 0 && v.missedOnce + v.missedTwice > 0) {
    add("live", "watch", `${name} answered none of the ${plural(v.missedOnce, "question")} asked of it live today; ${v.missedOnce === 1 ? "it is" : "they are"} left for later.`, v.missedOnce);
  }
  return out;
}

/** The findings that do not belong to one exchange: the forward record, the outside sources' track record and the gap check. */
export function sharedFindings(p: BetsPicture): Finding[] {
  const out: Finding[] = [];
  const add = (id: string, level: Level, text: string, figure: number | null) => out.push({ id, venue: null, level, text, figure });
  if (p.forward.today > 0) add("forward", "ok", `The forward record is filling: ${plural(p.forward.today, "outside mark")} written today, ${p.forward.all.toLocaleString("en-US")} in all, ${p.forward.settled.toLocaleString("en-US")} settled.`, p.forward.today);
  else if (p.hoursIntoDay >= FORWARD_GRACE_HOURS) add("forward", "broken", `No outside mark has been written today: the forward record is not filling${p.forward.lastAgeMin != null ? ` (the last was ${sinceWords(p.forward.lastAgeMin)} ago)` : ""}.`, 0);
  else add("forward", "ok", `No outside mark yet today; the day is ${plural(Math.floor(p.hoursIntoDay), "hour")} old.`, 0);
  if (p.observations.today === 0 && p.hoursIntoDay >= FORWARD_GRACE_HOURS) add("observations", "watch", "No outside source's figure has been written to its track record today.", 0);
  if (p.gaps.lastCheckAgeMin == null) add("gaps", "watch", "The check for prices that contradict each other has never run.", null);
  else if (p.gaps.lastCheckAgeMin > GAPS_WATCH_MIN) add("gaps", "watch", `The check for prices that contradict each other last ran ${sinceWords(p.gaps.lastCheckAgeMin)} ago.`, Math.round(p.gaps.lastCheckAgeMin));
  return out;
}

/** Every finding: the database first, then each exchange, then the shared steps. */
export function judgeBets(p: BetsPicture, clock: (iso: string) => string = utcClock): Finding[] {
  if (p.error) return [{ id: "database", venue: null, level: "broken", text: `${p.error} Nothing can be said about the exchanges until it can.`, figure: null }];
  return [...VENUES.flatMap((venue) => venueFindings(p, venue, clock)), ...sharedFindings(p)];
}

const RANK: Record<Level, number> = { ok: 0, watch: 1, broken: 2 };
export const worst = (findings: Finding[]): Level => findings.reduce<Level>((w, f) => (RANK[f.level] > RANK[w] ? f.level : w), "ok");

/** Whether an exchange's list is within the health endpoint's limit: the one fact that turns the endpoint red. */
export function listFresh(p: BetsPicture, venue: Venue): boolean {
  const age = p.venues[venue]?.newestAgeMin;
  return !p.error && age != null && age <= BETS_LIMIT_MIN;
}

export type StatusLine = { level: Level; line: string; findings: Finding[] };

/**
 * The status line for the top of one exchange's tab: one line when all is well, the plainest reason when not.
 * Uses this exchange's findings and the shared ones; the other exchange's trouble is not this tab's.
 */
export function statusLine(p: BetsPicture, venue: Venue, clock: (iso: string) => string = utcClock): StatusLine {
  const findings = judgeBets(p, clock).filter((f) => f.venue === venue || f.venue == null);
  const level = worst(findings);
  if (level !== "ok") {
    const lead = findings.find((f) => f.level === level) as Finding;
    return { level, line: lead.text, findings };
  }
  const v = p.venues[venue];
  const parts = [`${VENUE_NAME[venue]} prices refreshed ${v.newestAgeMin == null ? "at an unknown time" : `${sinceWords(v.newestAgeMin)} ago`}`];
  parts.push(v.gradedDay ? "graded in the last day" : v.waiting ? `${plural(v.waiting, "closed bet")} waiting to be graded` : "nothing waiting to be graded");
  if (p.forward.today > 0) parts.push("forward record filling");
  return { level, line: parts.join(" · "), findings };
}
