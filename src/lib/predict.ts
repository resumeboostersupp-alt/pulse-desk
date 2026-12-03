// One prediction engine. Given a question as plain data (its quotes, what outside sources say, the audit tables),
// it says what this site predicts, where that number comes from, what backs it, and how far to trust it. The
// prediction box on a question and the "Who to pick" board both build from this, so the two cannot disagree.
//
// Nothing here fetches or writes anything. Nothing here is a new forecast: the chance is the exchange's price
// unless a registered test passed for a correction (src/lib/accuracy-results.ts, src/lib/field-coherence-results.ts),
// and at present none has. Outside sources are evidence beside the price; none changes it.

import { accuracy as auditTables, type AccuracyBand, type AccuracyVenue } from "./accuracy-results.ts";
import { fieldCoherence as fieldTables } from "./field-coherence-results.ts";
import { admitMark, feeAt, MAX_SPREAD } from "./outside-ledger.ts";
import type { OutsideRead } from "./outside/types.ts";
import { byPriceThenName, type SureBand } from "./bets.ts";
import type { ArchiveAtlasCell } from "./archive-atlas-results.ts";

// ------------------------------------------------------------------ the rules, each one named

/** A quote whose buyers and sellers are this close (in dollars a share, so 0.03 is 3 cents) is "firm". */
export const FIRM_SPREAD = 0.03;
/** Up to this wide a quote is "fairly firm"; wider is "wide". Wording only: the tier uses FIRM_SPREAD and MAX_SPREAD. */
export const FAIR_SPREAD = 0.06;
/**
 * Wider than this (10 cents) and the quote is too loose to stand behind: the tier is "thin or stale". The same
 * figure the forward record's registered entry rule uses (outside-ledger.ts MAX_SPREAD), so a quote this site
 * would not paper-trade against is never called well supported.
 */
export const THIN_SPREAD = MAX_SPREAD;
/**
 * An outside chance this close to the price (under 5 points) agrees with it; this far or more disagrees. The same
 * 5 points the forward record and the "Where the market may be wrong" board use.
 */
export const AGREE_WITHIN = 0.05;
/**
 * A quote stored this long ago or less still counts as current. The stored lists are refreshed every half hour, so
 * one hour allows one missed refresh; a quote older than that may have moved and makes the tier "thin or stale".
 * A quote the exchange gave just now (fresh) is always current.
 */
export const STALE_QUOTE_MS = 60 * 60 * 1000;
/** A question closing within this long is "thin or stale": its last hour's quotes are often pulled or one-sided. */
export const CLOSING_SOON_MS = 60 * 60 * 1000;
/** The other exchange's middle agrees with this one's price when it is this close or closer. Wording only. */
export const EXCHANGES_AGREE = 0.02;
/** Fewer of this site's own settled predictions at a level than this, and the track record says too few to tell. */
export const RECORD_MIN = 20;
/** Fewer settled audited bets in a price band than this, and the audit says nothing about that band. */
export const AUDIT_MIN = 100;
/** A band's gap between priced and came-true is called wider than chance at this many standard errors. */
export const AUDIT_Z = 2;
/** Tolerance for prices held as decimals: 0.65 - 0.60 is 0.05000000000000004, and 5 points must count as 5. */
const EPS = 1e-9;

// ------------------------------------------------------------------ input

/** One outcome as the exchange quotes it, "yes" prices from 0 to 1. */
export type PredictOutcome = {
  id?: string;
  /** The outcome's name, or the first of two named sides. */
  label: string;
  /** For a bet between two named sides, the second side ("no" on this outcome is a bet on it). */
  other?: string | null;
  price: number | null;
  bid: number | null;
  ask: number | null;
  /** True when the exchange gave this quote just now. */
  fresh?: boolean;
  /** When a stored quote was read: ISO, epoch ms, or the stored lists' "YYYY-MM-DD HH:MM" (UTC). */
  readAt?: string | number | null;
  /** True when the exchange says this outcome has stopped trading. */
  closed?: boolean;
  /** The same bet on the other exchange, when every word of question and outcome agrees. Its quote is stored. */
  elsewhere?: { venue: string; bid: number | null; ask: number | null } | null;
};

/** What an outside source said, as a reader returns it or as the forward record stored it. */
export type OutsideInput = Pick<OutsideRead, "id" | "source"> &
  Partial<Omit<OutsideRead, "id" | "source">> & {
    /**
     * Set when it is already known whether the chance is comparable to the price; the forward record's rows passed
     * admitMark when written, so they are. Left out, admitMark (Amendment 1's allow-list) decides here.
     */
    comparable?: boolean;
  };

/** The site's own track record at this exchange: omitted when not asked for, "loading", or null when unreadable. */
export type RecordInput = { bands: SureBand[]; since: string | null } | null | "loading";

export type PredictInput = {
  venue: string;
  title: string;
  category?: string;
  rules?: string;
  closesAt: string | null;
  /** Exactly one outcome must win (a field of named candidates). */
  exclusive: boolean;
  outcomes: PredictOutcome[];
  /** How many outcomes the question has in all; `outcomes` may hold only the likeliest. Defaults to outcomes.length. */
  total?: number;
  /** True when every outcome has stopped trading. */
  closed?: boolean;
  outside?: OutsideInput[];
  /** The audit tables. Defaults to the generated results files; tests pass their own. */
  audit?: { accuracy?: typeof auditTables; fieldCoherence?: Pick<typeof fieldTables, "pass" | "enough" | "events">; record?: RecordInput };
  /**
   * Kalshi's record for bets like each outcome: the shown archive-atlas cell per outcome id, as atlasCell()
   * (src/lib/atlas-lookup.ts) found it for that outcome's ticker, title, close and "yes" price; null or left out
   * where there is none. Evidence only: it never changes the chance or the tier.
   */
  atlas?: Record<string, ArchiveAtlasCell | null | undefined>;
  now: number;
};

// ------------------------------------------------------------------ output

export type Tier = "well supported" | "contested" | "price only" | "thin or stale";

export type QuoteEvidence = {
  kind: "quote";
  /** Ask minus bid, or null without a two-sided quote. */
  spread: number | null;
  firmness: "firm" | "fairly firm" | "wide" | "none";
  /** The exchange gave it just now. */
  live: boolean;
  /** Live, or stored within STALE_QUOTE_MS. */
  current: boolean;
  closed: boolean;
  /** When a stored quote was read, as given. */
  readAt: string | null;
};
export type OtherExchangeEvidence = { kind: "other exchange"; venue: string; /** Middle of its stored quote, for the pick. */ chance: number; gap: number; agrees: boolean };
export type OutsideEvidence = {
  kind: "outside";
  id: string;
  source: string;
  url: string;
  label: string;
  value: string;
  detail: string;
  method: string;
  /** When the source's figure is from, as the reader or the forward record gave it (an ISO time); null when it gave none. Shown only: it never changes the chance or the tier. */
  asOf: string | null;
  /** Market-derived and comparable to the price (Amendment 1's allow-list). Everything else is a model, a base rate or background. */
  comparable: boolean;
  /** Whether its chance is for the pick, for another outcome of the question, or it gives no chance. */
  about: "pick" | "another outcome" | "nothing";
  outcome: string | null;
  /** Its chance, turned to the pick's side when about the pick; for its own outcome's "yes" otherwise. */
  chance: number | null;
  /** The exchange's price it is set against, the same way round. */
  versus: number | null;
  gap: number | null;
  agrees: boolean | null;
};
export type FieldEvidence = { kind: "field"; outcomes: number; total: number; whole: boolean; sum: number; /** The leader scaled to a sum of 100, when the registered test passed and it is applied. */ applied: number | null; tested: boolean; events: number };
export type AuditEvidence = {
  kind: "audit";
  venue: string;
  band: AccuracyBand;
  from: string | null;
  to: string | null;
  /** How often bets priced like the pick came true, turned to the pick's side. */
  came: number;
  /** The gap is wider than chance for this row (AUDIT_Z standard errors). */
  wide: boolean;
  /** The corrected chance, when a registered correction passed and is applied. */
  corrected: number | null;
};
export type RecordEvidence =
  | { kind: "record"; state: "loading" }
  | { kind: "record"; state: "unread" }
  | { kind: "record"; state: "enough"; band: SureBand }
  | { kind: "record"; state: "too few"; band: SureBand | null; since: string | null };
/**
 * Kalshi's record for bets like this: one shown cell of the archive atlas (register entry
 * 2026-12-02-archive-calibration-atlas), stated for the pick's side.
 */
export type AtlasEvidence = {
  kind: "atlas";
  /** The cell's id, category, horizon and band, as the results file has them. */
  cell: string;
  category: string;
  horizon: string;
  band: string;
  /** How many past bets the cell holds. */
  markets: number;
  /** Their average price and the share that came true, both turned to the pick's side. */
  price: number;
  came: number;
  /** Some of the cell's bets were used in an earlier test. */
  seen: boolean;
  /** The line the site-use notes fix: "Bets like this came true N in 100, priced P, M past bets". */
  sentence: string;
};
export type Evidence = QuoteEvidence | OtherExchangeEvidence | OutsideEvidence | FieldEvidence | AuditEvidence | RecordEvidence | AtlasEvidence;

export type Prediction = {
  venue: string;
  pick: {
    /** In words: a name, or "Yes" / "No". */
    label: string;
    /** True when the pick is the "No" side of a yes-or-no bet. */
    no: boolean;
    /** True when the pick is a named side (a candidate, a team). */
    named: boolean;
    /** True when the pick is "yes" on the outcome the exchange lists; false for "no" or the second of two named sides. */
    yesSide: boolean;
    /** The listed outcome whose quote this is. */
    outcome: string;
    outcomeId: string | null;
  };
  /** The stated chance for the pick. */
  chance: number;
  /** The exchange's price for the pick (its "yes" price, or one minus it for the other side). */
  price: number;
  /** Where the chance comes from. */
  basis: "price" | "field scaled" | "corrected";
  /** The quote turned to the pick's side: from the lower to the higher end. Null without a two-sided quote. */
  range: { low: number; high: number } | null;
  spread: number | null;
  /** What one share of the pick costs now, the fee on it, and what a dollar staked returns if the pick is right. */
  cost: number | null;
  fee: number | null;
  returns: number | null;
  tier: Tier;
  /** Each reason the tier is what it is, in plain words. */
  why: string[];
  /** A model, base rate or other source that is not a price disagrees by AGREE_WITHIN or more. Never changes the tier. */
  modelDisagrees: boolean;
  /** Strongest first. */
  evidence: Evidence[];
};

// ------------------------------------------------------------------ the audit helpers (moved from bet-accuracy.tsx)

const venueTable = (table: typeof auditTables, venue: string): AccuracyVenue | null => (venue === "kalshi" ? table.kalshi : venue === "polymarket" ? table.polymarket : null);

/** The audited record for the price band a "yes" price falls in, or null where too few bets settled there to say. */
export function auditedBand(venue: string, yesPrice: number, table: typeof auditTables = auditTables): { band: AccuracyBand; venue: AccuracyVenue } | null {
  const v = venueTable(table, venue);
  if (!v) return null;
  const band = v.bands.find((b) => yesPrice >= b.from && (b.to >= 1 ? yesPrice <= 1 : yesPrice < b.to));
  return band && band.n >= AUDIT_MIN ? { band, venue: v } : null;
}

/**
 * The site's own chance for a "yes" priced at `p`, where the audit found a correction that beat the price on
 * later bets. Null where none passed, which leaves the exchange's price as the prediction.
 */
export function auditedChance(venue: string, p: number, table: typeof auditTables = auditTables): number | null {
  const v = venueTable(table, venue);
  const c = v?.corrections.find((x) => x.id === v.use && x.pass);
  // Only a correction for the whole exchange can be applied here: one with a shift for each category would need the
  // audit's own category of this question, which the page does not have.
  if (!v || !c || c.shifts.all == null) return null;
  const hold = Math.min(0.995, Math.max(0.005, p));
  const shift = c.shifts.all;
  return 1 / (1 + Math.exp(-(shift + c.b * Math.log(hold / (1 - hold)))));
}

// ------------------------------------------------------------------ Kalshi's record for bets like this

/** A share as "N in 100": whole points, with one decimal near the ends so 0.4 is not shown as 0. */
const per100 = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);

/**
 * The atlas cell as evidence for the pick. The cell is stated for "yes" (the archive's price and came-true share are of
 * the "yes" side). For a pick of "no", or of the second of two named sides, the same bets are stated for the pick's
 * side: the share that came true becomes one minus it, and the price one minus the average price.
 */
export function atlasEvidence(cell: ArchiveAtlasCell, yesSide: boolean): AtlasEvidence | null {
  if (!cell || typeof cell.cameTrue !== "number" || typeof cell.avgPrice !== "number" || !(cell.markets > 0)) return null;
  const came = yesSide ? cell.cameTrue : 1 - cell.cameTrue;
  const price = yesSide ? cell.avgPrice : 1 - cell.avgPrice;
  const seen = cell.seen === true;
  return {
    kind: "atlas",
    cell: cell.id,
    category: cell.category,
    horizon: cell.horizon,
    band: cell.band,
    markets: cell.markets,
    price,
    came,
    seen,
    sentence: `Bets like this came true ${per100(came)} in 100, priced ${per100(price)}, ${cell.markets.toLocaleString("en-US")} past bets${seen ? " (includes bets used in an earlier test)" : ""}`,
  };
}

// ------------------------------------------------------------------ helpers

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** A stamp as epoch ms: ISO, epoch ms, or the stored lists' "YYYY-MM-DD HH:MM" in UTC. */
export function stampMs(at: string | number | null | undefined): number | null {
  if (typeof at === "number") return Number.isFinite(at) ? at : null;
  if (typeof at !== "string" || !at) return null;
  const t = /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(at) ? Date.parse(`${at.replace(" ", "T")}${at.length === 16 ? ":00" : ""}Z`) : Date.parse(at);
  return Number.isFinite(t) ? t : null;
}

function firmnessOf(spread: number | null): QuoteEvidence["firmness"] {
  if (spread == null) return "none";
  if (spread <= FIRM_SPREAD + EPS) return "firm";
  if (spread <= FAIR_SPREAD + EPS) return "fairly firm";
  return "wide";
}

/** Strongest first: a comparable source that disagrees, one that agrees, the quote, the other exchange, the audit, the rest. */
function weight(e: Evidence): number {
  switch (e.kind) {
    case "outside":
      if (e.about === "pick" && e.comparable && e.gap != null) return e.agrees ? 90 + Math.abs(e.gap) : 100 + Math.abs(e.gap);
      if (e.about === "pick" && e.gap != null) return 40 + (e.agrees ? 0 : 5);
      return 10;
    case "quote":
      return 80;
    case "other exchange":
      return 70;
    case "audit":
      return 60;
    case "atlas":
      return 58;
    case "field":
      return 55;
    case "record":
      return e.state === "enough" ? 50 : 20;
  }
}

// ------------------------------------------------------------------ the engine

/**
 * The prediction for one question. Null when no outcome has a price.
 *
 * The pick: in a field (exactly one of several outcomes wins), the highest-priced outcome (equal prices: the first by
 * name, then id, whatever order they came in). Otherwise the first
 * priced outcome is the bet, and the pick is whichever side its price favours: "yes" at 50 or more, "no" below, so a
 * long shot at 3 reads as "No, 97 in 100". For two named sides, "no" is the second side by name.
 *
 * The tier, decided in this order, the first that holds:
 * 1. "thin or stale": no two-sided quote on the pick, a quote wider than THIN_SPREAD, a quote that is not current
 *    (neither given just now nor stored within STALE_QUOTE_MS, or the outcome has stopped trading), or the
 *    question closes within CLOSING_SOON_MS. The price itself is shaky, so nothing can confirm it.
 * 2. "contested": a comparable market-derived source (admitMark's allow-list) is AGREE_WITHIN or more from the price.
 * 3. "well supported": a firm quote (FIRM_SPREAD) and at least one comparable source within AGREE_WITHIN.
 * 4. "price only": anything else: nothing comparable outside, or sources agree but the quote is not firm.
 * A model, base rate or background source never moves the tier; one that disagrees sets `modelDisagrees`.
 */
export function predict(input: PredictInput): Prediction | null {
  const { venue, now } = input;
  const outcomes = Array.isArray(input.outcomes) ? input.outcomes : [];
  const priced = outcomes.filter((o) => num(o.price) != null && (o.price as number) >= 0 && (o.price as number) <= 1);
  if (!priced.length) return null;
  const table = input.audit?.accuracy ?? auditTables;
  const coherence = input.audit?.fieldCoherence ?? fieldTables;

  // ---- the pick
  const field = input.exclusive && priced.length > 1;
  // Equal prices at the top are settled by name, then id, as leaderOf() does, so the pick never depends on the order
  // the outcomes arrive in (the list and this panel read them from the database separately).
  const o = field ? [...priced].sort(byPriceThenName((x: PredictOutcome) => x.label))[0] : priced[0];
  const p = o.price as number;
  const yesSide = field || p >= 0.5;
  const named = field || !!o.other;
  const label = field ? o.label : o.other ? (yesSide ? o.label : o.other) : yesSide ? "Yes" : "No";
  /** A "yes" figure for the listed outcome, turned to the pick's side. */
  const turn = (x: number) => (yesSide ? x : 1 - x);
  const price = turn(p);

  // ---- the quote
  const bid = num(o.bid);
  const ask = num(o.ask);
  const twoSided = bid != null && ask != null && ask >= bid;
  const spread = twoSided ? (ask as number) - (bid as number) : null;
  const range = twoSided ? { low: Math.min(turn(bid as number), turn(ask as number)), high: Math.max(turn(bid as number), turn(ask as number)) } : null;
  const cost = yesSide ? ask : bid != null ? 1 - bid : null;
  const usableCost = cost != null && cost > 0 && cost < 1 ? cost : null;
  const fee = usableCost != null ? feeAt(venue, usableCost) : null;
  const returns = usableCost != null && fee != null ? (1 - usableCost - fee) / (usableCost + fee) : null;
  const live = o.fresh === true && !o.closed && !input.closed;
  const readMs = stampMs(o.readAt ?? null);
  const current = !o.closed && !input.closed && (o.fresh === true || (readMs != null && Math.abs(now - readMs) <= STALE_QUOTE_MS));
  const quote: QuoteEvidence = { kind: "quote", spread, firmness: firmnessOf(spread), live, current, closed: !!(o.closed || input.closed), readAt: typeof o.readAt === "string" ? o.readAt : readMs != null ? new Date(readMs).toISOString() : null };

  // ---- the chance: the price, unless a registered correction passed
  const total = Math.max(num(input.total) ?? outcomes.length, outcomes.length);
  const whole = total <= outcomes.length;
  const sum = field ? outcomes.reduce((a, x) => a + (num(x.price) ?? 0), 0) : null;
  const scaled = field && coherence.pass && venue === "polymarket" && whole && sum != null && sum > 0 ? p / sum : null;
  // The audit is stated for "yes" prices; a pick of "no" at 80 is a "yes" priced 20.
  const yesPrice = p;
  const correctedYes = scaled == null ? auditedChance(venue, yesPrice, table) : null;
  const corrected = correctedYes == null ? null : turn(correctedYes);
  const chance = scaled ?? corrected ?? price;
  const basis: Prediction["basis"] = scaled != null ? "field scaled" : corrected != null ? "corrected" : "price";

  const evidence: Evidence[] = [quote];

  // ---- the other exchange
  const there = o.elsewhere;
  if (there && num(there.bid) != null && num(there.ask) != null) {
    const mid = turn(((there.bid as number) + (there.ask as number)) / 2);
    evidence.push({ kind: "other exchange", venue: there.venue, chance: mid, gap: mid - price, agrees: Math.abs(mid - price) <= EXCHANGES_AGREE + EPS });
  }

  // ---- outside sources
  const question = { title: input.title ?? "", rules: input.rules ?? "", closesAt: input.closesAt };
  for (const r of Array.isArray(input.outside) ? input.outside : []) {
    if (!r || typeof r.id !== "string" || typeof r.source !== "string") continue;
    const c = num(r.chance);
    const hasChance = c != null && c >= 0 && c <= 1 && typeof r.chanceFor === "string" && r.chanceFor !== "";
    // The outcome must be named exactly once. A chance naming the second of two named sides is not turned around:
    // the forward record drops those rather than guess (audit 2026-12-02, section 2.C.3), and so does this.
    const matches = hasChance ? outcomes.filter((x) => x.label.toLowerCase() === String(r.chanceFor).toLowerCase()) : [];
    const target = matches.length === 1 ? matches[0] : null;
    const comparable = typeof r.comparable === "boolean" ? r.comparable : admitMark({ id: r.id, method: r.method }, question, now);
    const about: OutsideEvidence["about"] = !hasChance || !target || num(target.price) == null ? "nothing" : target === o ? "pick" : "another outcome";
    const chanceOut = about === "pick" ? turn(c as number) : about === "another outcome" ? (c as number) : null;
    const versus = about === "pick" ? price : about === "another outcome" ? (target!.price as number) : null;
    const gap = chanceOut != null && versus != null ? chanceOut - versus : null;
    evidence.push({
      kind: "outside",
      id: r.id,
      source: r.source,
      url: typeof r.url === "string" ? r.url : "",
      label: typeof r.label === "string" ? r.label : "",
      value: typeof r.value === "string" ? r.value : "",
      detail: typeof r.detail === "string" ? r.detail : "",
      method: typeof r.method === "string" ? r.method : "",
      asOf: typeof r.asOf === "string" && r.asOf ? r.asOf : null,
      comparable: comparable && hasChance,
      about,
      outcome: hasChance ? String(r.chanceFor) : null,
      chance: about === "nothing" ? (hasChance ? (c as number) : null) : chanceOut,
      versus,
      gap,
      agrees: gap == null ? null : Math.abs(gap) < AGREE_WITHIN - EPS,
    });
  }

  // ---- the rest of the question (a field)
  if (field && sum != null) evidence.push({ kind: "field", outcomes: outcomes.length, total, whole, sum, applied: scaled, tested: coherence.enough, events: coherence.events });

  // ---- the audit for this price band
  const band = auditedBand(venue, yesPrice, table);
  if (band) evidence.push({ kind: "audit", venue, band: band.band, from: band.venue.from, to: band.venue.to, came: turn(band.band.came), wide: Math.abs(band.band.z) >= AUDIT_Z, corrected });

  // ---- Kalshi's record for bets like this (evidence only: read after the chance and never by the tier)
  const cell = venue === "kalshi" && o.id != null && input.atlas && Object.prototype.hasOwnProperty.call(input.atlas, o.id) ? input.atlas[o.id] : null;
  const atlas = cell ? atlasEvidence(cell, yesSide) : null;
  if (atlas) evidence.push(atlas);

  // ---- this site's own record, by how sure the pick is
  const record = input.audit?.record;
  if (record === "loading") evidence.push({ kind: "record", state: "loading" });
  else if (record === null) evidence.push({ kind: "record", state: "unread" });
  else if (record !== undefined) {
    const bands = Array.isArray(record.bands) ? record.bands : [];
    const at = bands.find((b) => price >= b.from && price < b.to) ?? null;
    evidence.push(at && at.n >= RECORD_MIN ? { kind: "record", state: "enough", band: at } : { kind: "record", state: "too few", band: at, since: record.since });
  }

  // ---- the tier
  const onPick = evidence.filter((e): e is OutsideEvidence => e.kind === "outside" && e.about === "pick" && e.gap != null);
  const markets = onPick.filter((e) => e.comparable);
  const against = markets.filter((e) => !e.agrees);
  const with_ = markets.filter((e) => e.agrees);
  const models = onPick.filter((e) => !e.comparable);
  const modelDisagrees = models.some((e) => !e.agrees);
  const closesMs = stampMs(input.closesAt);
  const why: string[] = [];
  if (!twoSided) why.push("nobody is both buying and selling, so the price is a last trade");
  else if ((spread as number) > THIN_SPREAD + EPS) why.push(`buyers and sellers are more than ${Math.round(THIN_SPREAD * 100)} cents apart`);
  if (!current) why.push(quote.closed ? "the outcome has stopped trading" : "the quote is stored, not current");
  if (closesMs != null && closesMs - now < CLOSING_SOON_MS) why.push("the question closes within the hour");
  let tier: Tier;
  if (why.length) tier = "thin or stale";
  else if (against.length) {
    tier = "contested";
    why.push(`${against.map((e) => e.source).join(", ")} ${against.length === 1 ? "is" : "are"} ${Math.round(AGREE_WITHIN * 100)} points or more from the price`);
  } else if (quote.firmness === "firm" && with_.length) {
    tier = "well supported";
    why.push(`a firm quote, and ${with_.map((e) => e.source).join(", ")} ${with_.length === 1 ? "agrees" : "agree"} within ${Math.round(AGREE_WITHIN * 100)} points`);
  } else {
    tier = "price only";
    why.push(with_.length ? `${with_.map((e) => e.source).join(", ")} ${with_.length === 1 ? "agrees" : "agree"}, but the quote is not firm` : "no source outside the two exchanges gives a comparable market figure");
  }

  evidence.sort((a, b) => weight(b) - weight(a));
  return {
    venue,
    pick: { label, no: !named && !yesSide, named, yesSide, outcome: o.label, outcomeId: o.id ?? null },
    chance,
    price,
    basis,
    range,
    spread,
    cost: usableCost,
    fee,
    returns,
    tier,
    why,
    modelDisagrees,
    evidence,
  };
}

/** Each tier's badge: its words and its tone (green for support, red for a disagreement, grey otherwise). */
export const TIER_BADGE: Record<Tier, { label: string; tone: "up" | "down" | "muted" }> = {
  "well supported": { label: "Well supported", tone: "up" },
  contested: { label: "Contested", tone: "down" },
  "price only": { label: "Price only", tone: "muted" },
  "thin or stale": { label: "Thin or stale quote", tone: "muted" },
};

/** Plain-words description of each tier, for a legend. */
export const TIER_MEANING: Record<Tier, string> = {
  "well supported": `A firm quote (buyers and sellers within ${Math.round(FIRM_SPREAD * 100)} cents), and at least one other market's figure for the same outcome within ${Math.round(AGREE_WITHIN * 100)} points, with none further away.`,
  contested: `Another market's figure for the same outcome is ${Math.round(AGREE_WITHIN * 100)} points or more from the price.`,
  "price only": "No source outside the two exchanges gives a comparable market figure (or one agrees but the quote is not firm): the prediction rests on the exchange's price alone.",
  "thin or stale": `No two-sided quote, a quote wider than ${Math.round(THIN_SPREAD * 100)} cents, a quote more than ${Math.round(STALE_QUOTE_MS / 60000)} minutes old, or a question closing within the hour: the price itself may be off.`,
};
