// "What to buy and bet on" (picks round, owner 2026-12-08: "The goal should be on telling them what to buy and bet
// on"; owner decision: "Rank all, label honestly"). The rules of the page: how a bet reference becomes a ranked row,
// which rows are picks, what a row may say, and how each section's forward record is scored. Design and every
// constant: research/picks-design.md; tests: register 2026-12-08-picks-{bets,movers,coins,stocks-monthly}-forward.
//
// This file CONSUMES other rounds' models (betsmodel references, explosive4 chances, the picks engine's score); it
// fits nothing. No stake, number of shares or order anywhere. Pure: no database, no network.
import { noPrice } from "./bet-format-num.ts";
import { feePerShare, groupedMean } from "./bet-value.ts";
import { benjaminiHochberg, neweyWestT, normCdf, reliability, wilson, type ReliabilityBin } from "./harness.ts";
import type { StartState } from "./game-start.ts";
import { MAX_SPREAD } from "./bet-models/mismatch.ts";
import { halves } from "./bet-models/record.ts";
import type { Arm, Family, FamilyRecord, RefInput } from "./bet-models/types.ts";

export type Section = "bets" | "movers" | "stocks" | "coins";
export const SECTIONS: readonly Section[] = ["bets", "movers", "stocks", "coins"];
export const SECTION_LABEL: Record<Section, string> = { bets: "Bets", movers: "Big movers to watch", stocks: "Stocks to own (monthly)", coins: "Coins" };
export const TEST_ID: Record<Section, string> = {
  bets: "2026-12-08-picks-bets-forward",
  movers: "2026-12-08-picks-movers-forward",
  coins: "2026-12-08-picks-coins-forward",
  stocks: "2026-12-08-picks-stocks-monthly-forward",
};
/** estimates.kind of every pick row; subject `${section}:${key}`, slot = the UTC day, session or month. */
export const PICK_KIND = "pick";
/** Rows with a slot before this day (bets, movers, coins) are not part of any registered record. */
export const RECORD_FROM = "2026-12-10";
/** The first month-end list the monthly test counts. */
export const RECORD_FROM_MONTH = "2026-12";
export const TOP_N: Record<Section, number> = { bets: 10, movers: 10, stocks: 10, coins: 5 };
/** Most picks a day from one question group (one ladder's levels settle on one outcome). */
export const PER_EVENT = 2;
/** The bets snapshot is the first run at or after this UTC hour, from a kept picture no older than SNAPSHOT_MAX_AGE_MS. */
export const SNAPSHOT_HOUR_UTC = 14;
export const SNAPSHOT_MAX_AGE_MS = 60 * 60_000;
export const MIN_TO_CLOSE_MS = 60 * 60_000;
/** How much of a stated edge is kept: all of it once the family's test passed, a quarter before (a prior, not a fit). */
export const RELIABILITY = { passed: 1, untested: 0.25 } as const;
/** What the monthly list is charged each month, as if it were replaced whole. */
export const MONTHLY_COST = 0.003;
export const BETS_JUDGE_ON = "2027-06-30";
export const BETS_CLOSES_BY = "2027-06-15T23:59:59Z";
export const BETS_BAR = { minDates: 40, minPicks: 200 } as const;
export const LIST_BAR = { minSessions: 60, judgeAt: 120, judgeOn: "2027-12-31", lag: 9 } as const;
export const MONTHLY_BAR = { months: 24, judgeOn: "2029-12-31" } as const;
const EPS = 1e-9;

// ------------------------------------------------------------------ bets: one ranked row per reference

/** What the betsmodel step keeps per reference (reference.server.ts LiveRef), cut to what the ranking reads. */
export type RefLite = {
  venue: string;
  id: string;
  eventId: string;
  event: string;
  outcome: string;
  url: string;
  closesAt: string | null;
  family: Family;
  p: number;
  low: number;
  high: number;
  /** algo26: when the game starts, on a game's line. */
  startsAt?: string | null;
  arms: Arm[];
  inputs: RefInput[];
  asOf: string | null;
  bid: number | null;
  ask: number | null;
  feeRate: number | null;
  quoteAt: string | null;
  staleQuote: boolean;
  bidSize: number | null;
  askSize: number | null;
};

export type FamilyState = "passed" | "untested" | "no edge";
export const familyState = (r: FamilyRecord | null | undefined): FamilyState => (r?.state === "passed" ? "passed" : r?.state === "no edge" ? "no edge" : "untested");

export type Band = "A" | "B" | "none";
export type Agreement = { agree: number; of: number; names: string[]; against: string[] };
export type BetRow = {
  key: string;
  venue: string;
  id: string;
  eventId: string;
  title: string;
  url: string;
  closesAt: string | null;
  family: Family;
  familyState: FamilyState;
  /** Null when the quote cannot be priced (one-sided, crossed). */
  side: "yes" | "no" | null;
  price: number | null;
  fee: number | null;
  cost: number | null;
  /** The reference's chance for the side, and its range for that side (near end first). */
  chance: number | null;
  near: number | null;
  far: number | null;
  centreEdge: number | null;
  nearEdge: number | null;
  /** Expected value per $1 paid if the reference is right: a price comparison, not a stake. */
  ev: number | null;
  score: number | null;
  band: Band;
  /** Why a row is not ranked ("" when it is). */
  unranked: string;
  /** Shares resting at the price the side would pay, when stored. */
  size: number | null;
  reasons: string[];
  sources: Agreement;
  asOf: string | null;
  quoteAt: string | null;
  startsAt?: string | null;
  bid: number | null;
  ask: number | null;
  rank: number | null;
};

const twoSided = (bid: number | null, ask: number | null): boolean => bid != null && ask != null && bid > 0 && ask < 1 && ask > bid;

/** The provider behind a source arm: arms from one provider are ONE source ("never doubling one source reached two ways"). */
export function providerOf(armId: string): string {
  if (armId.startsWith("deribit")) return "Deribit options";
  if (armId.startsWith("open-meteo")) return "Open-Meteo weather models";
  if (armId.startsWith("nws")) return "National Weather Service";
  if (armId.startsWith("football-data")) return "football-data.co.uk book lines";
  if (armId === "the-odds-api") return "Bookmakers' average (The Odds API)";
  if (armId.startsWith("bovada")) return "Bovada";
  if (armId.startsWith("cme") || armId.includes("fed-funds") || armId.includes("fedfunds")) return "Fed funds futures";
  if (armId.includes("cleveland") || armId.includes("nowcast")) return "Cleveland Fed nowcast";
  return armId;
}

export type Outside = { name: string; chance: number };

/**
 * How many independent sources put the picked side's chance above what it costs. Arms are grouped by provider (the
 * mean of a provider's arms speaks for it); `others` are the other exchange's middle price and other crowds, each
 * already one source. A description only: no test says more agreeing sources makes a better pick.
 */
export function agreement(arms: readonly Arm[], side: "yes" | "no", cost: number, others: readonly Outside[] = []): Agreement {
  const by = new Map<string, number[]>();
  for (const a of arms) {
    if (!Number.isFinite(a.chance)) continue;
    const k = providerOf(a.id);
    by.set(k, [...(by.get(k) ?? []), a.chance]);
  }
  const all: Outside[] = [...by.entries()].map(([name, xs]) => ({ name, chance: xs.reduce((s, x) => s + x, 0) / xs.length }));
  const seen = new Set(all.map((x) => x.name));
  for (const o of others) {
    if (!Number.isFinite(o.chance) || seen.has(o.name)) continue;
    seen.add(o.name);
    all.push(o);
  }
  const forSide = (c: number) => (side === "yes" ? c : 1 - c);
  const names = all.filter((x) => forSide(x.chance) > cost + EPS).map((x) => x.name);
  const against = all.filter((x) => !(forSide(x.chance) > cost + EPS)).map((x) => x.name);
  return { agree: names.length, of: all.length, names, against };
}

/**
 * One reference as a ranked row. The side is the one with the larger edge at the range's near end after the fee
 * (register 2026-12-08-picks-bets-forward); band A when that edge is above zero, B when only the centre is.
 */
export function betRow(l: RefLite, state: FamilyState, now: number, others: readonly Outside[] = []): BetRow {
  const title = l.outcome && l.outcome !== l.event ? `${l.event}: ${l.outcome}` : l.event;
  const base = { key: `${l.venue}:${l.id}`, venue: l.venue, id: l.id, eventId: l.eventId, title, url: l.url, closesAt: l.closesAt, family: l.family, familyState: state, asOf: l.asOf, quoteAt: l.quoteAt, ...(l.family === "sports" ? { startsAt: l.startsAt ?? null } : {}), bid: l.bid, ask: l.ask, rank: null, reasons: l.inputs.slice(0, 3).map((i) => `${i.name} ${i.value}`.trim()) };
  const none = (unranked: string): BetRow => ({ ...base, side: null, price: null, fee: null, cost: null, chance: null, near: null, far: null, centreEdge: null, nearEdge: null, ev: null, score: null, band: "none", unranked, size: null, sources: { agree: 0, of: 0, names: [], against: [] } });
  if (!twoSided(l.bid, l.ask)) return none("no two-sided quote stored");
  if (!(l.low <= l.p + EPS && l.p <= l.high + EPS)) return none("the reference's range does not hold its centre");
  const bid = l.bid as number;
  const ask = l.ask as number;
  const make = (side: "yes" | "no") => {
    const price = side === "yes" ? ask : noPrice(bid);
    const fee = feePerShare(l.venue, price, l.feeRate);
    const cost = price + fee;
    const chance = side === "yes" ? l.p : 1 - l.p;
    const near = side === "yes" ? l.low : 1 - l.high;
    const far = side === "yes" ? l.high : 1 - l.low;
    return { side, price, fee, cost, chance, near, far, centreEdge: chance - cost, nearEdge: near - cost };
  };
  const y = make("yes");
  const n = make("no");
  const s = n.nearEdge > y.nearEdge + EPS ? n : y;
  const closes = l.closesAt ? Date.parse(l.closesAt) : NaN;
  let unranked = "";
  if (state === "no edge") unranked = "this kind of reference did not pass its test";
  else if (l.staleQuote) unranked = "the stored quote is over 30 minutes old";
  else if (ask - bid > MAX_SPREAD + EPS) unranked = "the quote is more than 10¢ wide";
  else if (Number.isFinite(closes) && closes - now < MIN_TO_CLOSE_MS) unranked = "closes within the hour";
  else if (!(s.cost > 0 && s.cost < 1)) unranked = "the cost with the fee is not between 0 and $1";
  const band: Band = unranked ? "none" : s.nearEdge > EPS ? "A" : s.centreEdge > EPS ? "B" : "none";
  const rel = state === "passed" ? RELIABILITY.passed : RELIABILITY.untested;
  return {
    ...base,
    ...s,
    ev: s.cost > 0 ? s.centreEdge / s.cost : null,
    score: band === "A" ? rel * s.nearEdge : band === "B" ? rel * s.centreEdge : null,
    band,
    unranked: unranked || (band === "none" ? "the reference does not beat the price after the fee" : ""),
    size: s.side === "yes" ? l.askSize : l.bidSize,
    sources: agreement(l.arms, s.side, s.cost, others),
  };
}

const bandOrder: Record<Band, number> = { A: 0, B: 1, none: 2 };

/** Band A, then B, then the rest; inside a band by score, passed families first at equal score, then ev, then key. Ranks are 1-based over A and B. */
export function rankBets(rows: readonly BetRow[]): BetRow[] {
  const out = [...rows].sort(
    (a, b) =>
      bandOrder[a.band] - bandOrder[b.band] ||
      (b.score ?? -Infinity) - (a.score ?? -Infinity) ||
      Number(b.familyState === "passed") - Number(a.familyState === "passed") ||
      (b.ev ?? -Infinity) - (a.ev ?? -Infinity) ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
  let k = 0;
  return out.map((r) => (r.band === "none" ? { ...r, rank: null } : { ...r, rank: ++k }));
}

/** The day's picks from a ranked list: band A only, the top `n`, at most `perEvent` from one question group. */
export function betPicks(ranked: readonly BetRow[], n = TOP_N.bets, perEvent = PER_EVENT): BetRow[] {
  const per = new Map<string, number>();
  const out: BetRow[] = [];
  for (const r of ranked) {
    if (r.band !== "A") continue;
    const k = `${r.venue}|${r.eventId}`;
    const have = per.get(k) ?? 0;
    if (have >= perEvent) continue;
    per.set(k, have + 1);
    out.push(r);
    if (out.length >= n) break;
  }
  return out;
}

/** True when a bets snapshot may be written now: at or after the snapshot hour, from a fresh picture. */
export function snapshotDue(now: number, pictureAt: string | null, doneDay: string | null): string | null {
  const d = new Date(now);
  const day = d.toISOString().slice(0, 10);
  if (day < RECORD_FROM || doneDay === day || d.getUTCHours() < SNAPSHOT_HOUR_UTC) return null;
  const at = pictureAt ? Date.parse(pictureAt) : NaN;
  if (!Number.isFinite(at) || now - at > SNAPSHOT_MAX_AGE_MS || at > now + 60_000) return null;
  return day;
}

// ------------------------------------------------------------------ wording: firm only after a registered test passed

export type SectionState = "collecting" | "passed" | "no edge" | "too few to tell";
/** sig1: the history tests of the picks engine behind the monthly stocks list; each did not pass (sig1.test.ts pins it). */
export const PICKS_ENGINE_HISTORY = ["2026-12-02-picks-engine", "2026-12-07-picks-engine-harness", "2026-12-07-picks-boosted-trees-holdout"] as const;

export type Wording = { firm: boolean; text: string; badge: "Passed" | "Untested" | "Did not pass" | "Too few to tell" };

const cents = (x: number) => `${Math.round(x * 100)}¢`;

/**
 * What a row may say. Firm buy or bet wording needs the section's own registered test to have passed (and, for a
 * bet, the family's own test too); otherwise the row is "Our lean … (untested)". Never a stake or an order.
 */
export function wording(section: Section, state: SectionState, row?: { side?: "yes" | "no" | null; cost?: number | null; familyState?: FamilyState; movePct?: number | null; modelPassed?: boolean }): Wording {
  const badge: Wording["badge"] = state === "passed" ? "Passed" : state === "no edge" ? "Did not pass" : state === "too few to tell" ? "Too few to tell" : "Untested";
  if (state === "no edge" || state === "too few to tell") return { firm: false, badge, text: state === "no edge" ? "Not a pick: the test did not pass" : "Not a pick: too few graded to tell" };
  const firm = state === "passed" && (section !== "bets" || row?.familyState === "passed");
  const side = row?.side === "no" ? "No" : "Yes";
  if (section === "bets") {
    if (!row?.side) return { firm: false, badge, text: "No lean: no price to compare" };
    return firm && row.cost != null ? { firm, badge, text: `Bet ${side} at ${cents(row.cost)} or better` } : { firm: false, badge: state === "passed" && !firm ? "Untested" : badge, text: `Our lean: ${side} (untested)` };
  }
  // sig1: the picks engine behind the monthly stocks list did not pass its history tests (PICKS_ENGINE_HISTORY and the
  // harness and boosted-trees retests), so its row says so rather than "untested" while the live check collects.
  if (section === "stocks") return firm ? { firm, badge, text: "Buy and hold for the month" } : { firm: false, badge, text: "Our lean: own for the month (the model did not pass its history tests; live check pending)" };
  const move = section === "movers" ? "25%+ within 10 sessions" : "its 2-sigma move within 10 days";
  // The model behind a movers list can have passed its own history test while this list's forward record is still
  // collecting: say both, so the row agrees with the model's own page ("passed on history · live check pending").
  if (!firm && row?.modelPassed) return { firm: false, badge, text: "Our lean: a big move, either way (the model passed on history, on all stocks and not on a picked list; this list's live check is pending)" };
  return firm ? { firm, badge, text: `Likely to move ${move}, either way` } : { firm: false, badge, text: "Our lean: a big move, either way (untested)" };
}

// ------------------------------------------------------------------ the forward records

export type Calibration = ReliabilityBin[];
export type SectionRecord = {
  section: Section;
  testId: string;
  state: SectionState;
  /** The primary t the family step reads; null before the judge date or count. */
  judgedT: number | null;
  judgeOn: string;
  written: number;
  /** The test's units written (bets: first picks; lists: sessions or months), graded and counted. */
  units: number;
  graded: number;
  /** Pick rows graded, and how many hit. */
  picksGraded: number;
  hits: number;
  hitRate: number | null;
  hitLo: number | null;
  hitHi: number | null;
  /** What the hit rate is set against, and what that is in words. */
  baseRate: number | null;
  baseWords: string;
  /** Bets: average near-end and centre edge promised, and the mean result per share and per $1 after fees. */
  promisedNear: number | null;
  promisedCentre: number | null;
  realised: number | null;
  realisedSe: number | null;
  perDollar: number | null;
  /** Lists: mean of the unit gaps (top rate less the rest's rate; monthly return gap after cost). */
  gap: number | null;
  gapT: number | null;
  calibration: Calibration;
  from: string | null;
  line: string;
};

const empty = (section: Section, judgeOn: string, baseWords: string): SectionRecord => ({ section, testId: TEST_ID[section], state: "collecting", judgedT: null, judgeOn, written: 0, units: 0, graded: 0, picksGraded: 0, hits: 0, hitRate: null, hitLo: null, hitHi: null, baseRate: null, baseWords, promisedNear: null, promisedCentre: null, realised: null, realisedSe: null, perDollar: null, gap: null, gapT: null, calibration: [], from: null, line: "" });
const pctText = (x: number | null) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(0)}%`);
const centsSigned = (x: number) => `${x < 0 ? "−" : "+"}${Math.abs(x * 100).toFixed(1)}¢`;

/** algo26 (register 2026-12-30-algo26-rows-after-the-start, rule 6): the same reading without the picks on games not shown to be written over an hour before the start. The verdict stays on all picks, as registered. */
export function withoutLateGames(xs: ReadonlyArray<{ v: number; q: string; r: BetPickRow }>, firsts: readonly BetPickRow[]): string {
  const late = firsts.filter((r) => r.start != null && r.start !== "ahead").length;
  if (!late) return "";
  const kept = xs.filter((x) => x.r.start == null || x.r.start === "ahead");
  return ` ${late} of the picks ${late === 1 ? "is" : "are"} on games and not shown to be written over an hour before the start.${kept.length ? ` Without ${late === 1 ? "it" : "them"}: ${centsSigned(groupedMean(kept.map((x) => ({ v: x.v, q: x.q }))).mean)} a share on ${kept.length} settled.` : ""}`;
}

/** One stored bet pick with how its bet settled (null: not settled or voided). */
export type BetPickRow = { key: string; slot: string; first: boolean; side: "yes" | "no"; cost: number; chance: number; nearEdge: number; centreEdge: number; closesAt: string | null; yes: boolean | null; /** The day it was graded (algo12: a pick graded after the judge date is not in the verdict). */ gradedOn?: string | null; /** algo26, picks on games only: where the pick stood against the game's start when it was written. */ start?: StartState };

export const betResult = (r: Pick<BetPickRow, "side" | "cost">, yes: boolean) => ((r.side === "yes") === yes ? 1 : 0) - r.cost;

/** The bets section's record: first picks only, clustered by close date; the verdict only on or after the judge date. */
export function betsRecord(rows: readonly BetPickRow[], now: number): SectionRecord {
  const out = empty("bets", BETS_JUDGE_ON, "the average cost paid (the break-even)");
  const mine = rows.filter((r) => r.slot >= RECORD_FROM);
  const firsts = mine.filter((r) => r.first);
  const graded = firsts.filter((r) => r.yes != null);
  const xs = graded.map((r) => ({ v: betResult(r, r.yes as boolean), q: (r.closesAt ?? "").slice(0, 10) || r.slot, won: (r.side === "yes") === r.yes, r }));
  const g = groupedMean(xs.map((x) => ({ v: x.v, q: x.q })));
  const won = xs.filter((x) => x.won).length;
  const w = wilson(won, xs.length);
  const avg = (f: (r: BetPickRow) => number) => (graded.length ? graded.reduce((s, r) => s + f(r), 0) / graded.length : null);
  let state: SectionState = "collecting";
  let judgedT: number | null = null;
  if (now >= Date.parse(`${BETS_JUDGE_ON}T00:00:00Z`)) {
    const inTime = xs.filter((x) => !!x.r.closesAt && x.r.closesAt <= BETS_CLOSES_BY && (x.r.gradedOn == null || x.r.gradedOn <= BETS_JUDGE_ON)).map((x) => ({ v: x.v, q: x.q }));
    const [a, b] = halves(inTime, (r) => r.q);
    const all = groupedMean(inTime);
    const ga = groupedMean(a);
    const gb = groupedMean(b);
    const clears = (x: { mean: number; se: number }) => x.se > 0 && x.mean / x.se >= 2;
    judgedT = all.se > 0 ? all.mean / all.se : null;
    if (ga.groups < BETS_BAR.minDates || gb.groups < BETS_BAR.minDates || inTime.length < BETS_BAR.minPicks) state = "too few to tell";
    else state = clears(all) && clears(ga) && clears(gb) ? "passed" : "no edge";
  }
  const line = !firsts.length
    ? `No pick written yet. Judged on ${BETS_JUDGE_ON}.`
    : !xs.length
      ? `${firsts.length} ${firsts.length === 1 ? "pick" : "picks"} written, none settled yet. Judged on ${BETS_JUDGE_ON}.`
      : `${firsts.length} ${firsts.length === 1 ? "pick" : "picks"} written, ${xs.length} settled: the picked side won ${won} of ${xs.length} (${pctText(w.p)}) against an average cost of ${pctText(avg((r) => r.cost))}; ${centsSigned(g.mean)} a share after fees.${state === "collecting" ? ` Too early to judge (${BETS_JUDGE_ON}).` : ""}${withoutLateGames(xs, firsts)}`;
  return {
    ...out,
    state,
    judgedT,
    written: mine.length,
    units: firsts.length,
    graded: xs.length,
    picksGraded: xs.length,
    hits: won,
    hitRate: w.p,
    hitLo: w.lo,
    hitHi: w.hi,
    baseRate: avg((r) => r.cost),
    promisedNear: avg((r) => r.nearEdge),
    promisedCentre: avg((r) => r.centreEdge),
    realised: xs.length ? g.mean : null,
    realisedSe: xs.length && g.groups >= 2 ? g.se : null,
    perDollar: xs.length ? xs.reduce((s, x) => s + x.v / x.r.cost, 0) / xs.length : null,
    calibration: xs.length ? reliability(xs.map((x) => x.r.chance), xs.map((x) => (x.won ? 1 : 0)), 5) : [],
    from: mine.map((r) => r.slot).sort()[0] ?? null,
    line,
  };
}

/** One session (or day) of a ranked list: each scored row's chance and, once graded, whether the move happened (null: not priced). */
export type ListSession = { day: string; rows: Array<{ id: string; p: number; hit: 0 | 1 | null }>; graded: boolean };

/** The top `n` of a session by chance, ties by id: the rule the pick rows are written by. */
export function topOf<T extends { id: string; p: number }>(rows: readonly T[], n: number): T[] {
  return [...rows].sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, n);
}

/** The movers and coins records: a session's top n against the rest of that session's scored list. */
export function listRecord(section: "movers" | "coins", sessions: readonly ListSession[], now: number): SectionRecord {
  const n = TOP_N[section];
  const need = section === "movers" ? { top: 8, rest: 30 } : { top: 4, rest: 10 };
  const out = empty(section, LIST_BAR.judgeOn, "the rest of the same days' scored list");
  const mine = sessions.filter((s) => s.day >= RECORD_FROM && s.rows.length > 0).sort((a, b) => (a.day < b.day ? -1 : 1));
  const ds: number[] = [];
  const ps: number[] = [];
  const ys: number[] = [];
  let topN = 0;
  let topHit = 0;
  let restN = 0;
  let restHit = 0;
  let graded = 0;
  for (const s of mine) {
    if (!s.graded) continue;
    graded++;
    const top = topOf(s.rows, n);
    const ids = new Set(top.map((r) => r.id));
    const tp = top.filter((r) => r.hit != null);
    const rp = s.rows.filter((r) => !ids.has(r.id) && r.hit != null);
    for (const r of tp) {
      ps.push(r.p);
      ys.push(r.hit as number);
    }
    topN += tp.length;
    topHit += tp.reduce((a, r) => a + (r.hit as number), 0);
    if (tp.length < need.top || rp.length < need.rest) continue;
    restN += rp.length;
    restHit += rp.reduce((a, r) => a + (r.hit as number), 0);
    ds.push(tp.reduce((a, r) => a + (r.hit as number), 0) / tp.length - rp.reduce((a, r) => a + (r.hit as number), 0) / rp.length);
  }
  const nw = ds.length ? neweyWestT(ds, LIST_BAR.lag) : null;
  const w = wilson(topHit, topN);
  let state: SectionState = "collecting";
  let judgedT: number | null = null;
  if (ds.length >= LIST_BAR.judgeAt || now >= Date.parse(`${LIST_BAR.judgeOn}T00:00:00Z`)) {
    const counted = ds.slice(0, LIST_BAR.judgeAt);
    const t = counted.length ? neweyWestT(counted, LIST_BAR.lag) : null;
    const half = Math.ceil(counted.length / 2);
    const m = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0);
    judgedT = t?.t ?? null;
    if (counted.length < LIST_BAR.minSessions) state = "too few to tell";
    else state = t != null && t.mean > 0 && (t.t ?? 0) >= 2 && m(counted.slice(0, half)) > 0 && m(counted.slice(half)) > 0 ? "passed" : "no edge";
  }
  const unit = section === "movers" ? "sessions" : "days";
  const units = (k: number) => `${k} ${k === 1 ? unit.slice(0, -1) : unit}`;
  const line = !mine.length
    ? `No list written yet. Judged at ${LIST_BAR.judgeAt} counted ${unit} or on ${LIST_BAR.judgeOn}.`
    : !graded
      ? `${units(mine.length)} written, none graded yet (a list is graded 10 ${unit} later).`
      : `${units(mine.length)} written, ${graded} graded, ${ds.length} counted: ${topHit} of ${topN} picks made the move (${pctText(w.p)}) against ${pctText(restN ? restHit / restN : null)} for the rest of the list.${state === "collecting" ? " Too early to judge." : ""}`;
  return { ...out, state, judgedT, written: mine.length, units: mine.length, graded: ds.length, picksGraded: topN, hits: topHit, hitRate: w.p, hitLo: w.lo, hitHi: w.hi, baseRate: restN ? restHit / restN : null, gap: nw?.mean ?? null, gapT: nw?.t ?? null, calibration: ps.length ? reliability(ps, ys, 5) : [], from: mine[0]?.day ?? null, line };
}

/** One month of the monthly list: each pick's next-month return (null: no price) and the average stock's. */
export type MonthRow = { month: string; rets: Array<number | null>; yard: number | null; allBeat?: { n: number; beat: number } };

/** The monthly record: the top 10's equal-weight return less 0.30% against the average stock. */
export function monthlyRecord(months: readonly MonthRow[], now: number): SectionRecord {
  const out = empty("stocks", MONTHLY_BAR.judgeOn, "the share of every graded BUY row that beat the average stock");
  const mine = months.filter((m) => m.month >= RECORD_FROM_MONTH).sort((a, b) => (a.month < b.month ? -1 : 1));
  const gaps: number[] = [];
  let n = 0;
  let beat = 0;
  let allN = 0;
  let allBeat = 0;
  for (const m of mine) {
    if (m.yard == null) continue;
    const priced = m.rets.filter((r): r is number => r != null && Number.isFinite(r));
    n += priced.length;
    beat += priced.filter((r) => r > (m.yard as number)).length;
    allN += m.allBeat?.n ?? 0;
    allBeat += m.allBeat?.beat ?? 0;
    if (priced.length < 8) continue;
    gaps.push(priced.reduce((a, r) => a + r, 0) / priced.length - MONTHLY_COST - m.yard);
  }
  const mean = gaps.length ? gaps.reduce((a, x) => a + x, 0) / gaps.length : null;
  const sdv = gaps.length > 1 && mean != null ? Math.sqrt(gaps.reduce((a, x) => a + (x - mean) ** 2, 0) / (gaps.length - 1)) : null;
  const t = mean != null && sdv != null && sdv > 0 ? mean / (sdv / Math.sqrt(gaps.length)) : null;
  const w = wilson(beat, n);
  let state: SectionState = "collecting";
  let judgedT: number | null = null;
  if (gaps.length >= MONTHLY_BAR.months || now >= Date.parse(`${MONTHLY_BAR.judgeOn}T00:00:00Z`)) {
    const counted = gaps.slice(0, MONTHLY_BAR.months);
    const m = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0);
    const mu = m(counted);
    const s = counted.length > 1 ? Math.sqrt(counted.reduce((a, x) => a + (x - mu) ** 2, 0) / (counted.length - 1)) : 0;
    judgedT = s > 0 ? mu / (s / Math.sqrt(counted.length)) : null;
    const half = Math.ceil(counted.length / 2);
    if (counted.length < MONTHLY_BAR.months) state = "too few to tell";
    else state = (judgedT ?? 0) >= 2 && mu > 0 && m(counted.slice(0, half)) > 0 && m(counted.slice(half)) > 0 ? "passed" : "no edge";
  }
  const line = !mine.length
    ? `No monthly list written yet (the picks engine writes one at each month-end). Judged at ${MONTHLY_BAR.months} graded months.`
    : !gaps.length
      ? `${mine.length} monthly ${mine.length === 1 ? "list" : "lists"} written, none graded yet (graded a month later).`
      : `${mine.length} ${mine.length === 1 ? "month" : "months"} written, ${gaps.length} counted: after the 0.30% cost the list ${mean != null && mean >= 0 ? "beat" : "trailed"} the average stock by ${Math.abs((mean ?? 0) * 100).toFixed(2)}% a month; ${beat} of ${n} picks beat it.${state === "collecting" ? ` Judged at ${MONTHLY_BAR.months} months.` : ""}`;
  return { ...out, state, judgedT, written: mine.length, units: mine.length, graded: gaps.length, picksGraded: n, hits: beat, hitRate: w.p, hitLo: w.lo, hitHi: w.hi, baseRate: allN ? allBeat / allN : null, gap: mean, gapT: t, from: mine[0]?.month ?? null, line };
}

/**
 * The family step (register family picks-2026-12-08): a section is "passed" only if its own bar is met AND its
 * one-sided p survives Benjamini-Hochberg at q = 0.10 across the four primaries (a section not at "passed" is p = 1).
 */
export function applySectionRule(records: readonly SectionRecord[], q = 0.1): SectionRecord[] {
  const ps = records.map((r) => (r.state === "passed" && r.judgedT != null ? 1 - normCdf(r.judgedT) : 1));
  const { survives } = benjaminiHochberg(ps, q);
  return records.map((r, i) => (r.state === "passed" && !survives[i] ? { ...r, state: "no edge" as const, line: `${r.line} It did not survive the check across the four sections, so it does not count as passed.` } : r));
}

// ------------------------------------------------------------------ what the page reads

export type RiskLevel = "warn" | "note" | "clear" | "unread";
export type RiskItem = { id: string; level: RiskLevel; label: string; text: string; source: string; asOf: string | null };

export type MoverRow = {
  id: string;
  name: string;
  price: number | null;
  barDay: string | null;
  /** The model's chance of the move; null where the register's display rule withholds the number (coins). */
  p: number | null;
  movePct: number | null;
  implied: number | null;
  reasons: string[];
  catalyst: string | null;
  sources: Agreement;
  rank: number;
  risk: RiskItem[];
};
export type StockRow = { symbol: string; name: string; sector: string; close: number | null; score: number | null; place: number | null; monthsHeld: number; reasons: string[]; rank: number; risk: RiskItem[] };
export type Coming = { id: string; title: string; from: string; line: string; /** Set once the list is live on its own page but not yet ranked here. */ liveOn?: "swing" | "cheap" | "screener" };

/** Sections that slot in when their builders land; nothing is built for them here. */
export const COMING: readonly Coming[] = [
  { id: "swing-up", title: "Stocks about to swing up", from: "swing2", liveOn: "swing", line: "The combined swing ranking is live on the Swing setups tab with its own tested record (direction did not pass there). It is not ranked on this page yet." },
  { id: "revgrowth", title: "Likely to keep growing revenue", from: "revgrowth", liveOn: "cheap", line: "The Under $10 growth cards now say what the next comparison looks like and what the latest report shows; the estimate itself waits for its history test. It is not ranked on this page yet." },
  { id: "dilution", title: "Likely to sell shares", from: "dilution", line: "A dilution record and forecast per company. It will replace the cash-runway and share-count lines in the risk strip." },
  { id: "catalysts", title: "Upward catalysts ahead", from: "catalysts3", line: "Dated events ranked by how much events of that kind have moved stocks." },
  { id: "screener", title: "Every buy signal in one table", from: "screener3", liveOn: "screener", line: "Live on the Screener: Every stock lists each reading, and Best buys and Opportunities hold the stock BUYs. It is not ranked on this page." },
  { id: "intel", title: "What changed, and why it moved", from: "intel-1", line: "The reasons behind each row's move since yesterday." },
];
