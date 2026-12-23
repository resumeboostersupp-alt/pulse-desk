// bets14: a bet story's stance as a trade after costs (register 2026-12-23-bets14-stance-first-seen-history and
// -forward, written before this code and before any return was read). Pure: no database, network or clock.
//
//   unit    one per (venue, event, outcome, UTC day of T); T = the later of when the site first saw the story linked to
//           the event (sent_links.first_seen) and when its stance was scored (sent_bet_stance.scored_at). The signal is
//           the unit's first yes/no story by T; later stories of the same unit are ignored.
//   entry   the first two-sided stored quote in [T, T + 24 h], at the ask of the side (Yes: ask; No: 1 - bid)
//   exit    the first two-sided stored quote in [entry + 24 h, entry + 48 h], at the bid of the side (Yes: bid; No:
//           1 - ask); none there and the market's result stored: held to settlement (1 or 0, no exit fee)
//   costs   the site's taker fee (outside-ledger.ts feeAt) on the entry price and on the exit price
// No order of any kind is placed anywhere: a paper row is a stored row only.
import { feeAt } from "../outside-ledger.ts";

export const IDS = { history: "2026-12-23-bets14-stance-first-seen-history", forward: "2026-12-23-bets14-stance-first-seen-forward" } as const;
/** The stored model key (sentiment4 modelKey: model@revision12#c<claim version>); amendment 2026-12-23-bets14-stance-model-key-amendment. */
export const MODEL = "MoritzLaurer/deberta-v3-base-zeroshot-v2.0@8e7e5af5983a#c1";
export const CLAIM_VERSION = 1;
const H = 3_600_000;
export const RULE = {
  /** History units: T before this entry's registration time. */
  historyBefore: Date.parse("2026-12-23T00:10:00Z"),
  /** Forward units: T at or after this. */
  forwardFrom: Date.parse("2026-12-24T00:00:00Z"),
  /** Forward units judged: T before this. */
  forwardLastT: Date.parse("2027-06-27T00:00:00Z"),
  judgeOn: "2027-06-30",
  entryWithinMs: 24 * H,
  holdMs: 24 * H,
  exitWithinMs: 48 * H,
  minEventsHalf: 60,
  tBar: 2.0,
  laterTBar: 1.0,
  q: 0.05,
  placeboDraws: 200,
  placeboSeed: 20261223,
  placeboVoidShare: 0.05,
} as const;

export type Side = "yes" | "no";
export type StanceRow = { venue: string; event: string; outcome: string; news: string; stance: "yes" | "no" | "neutral"; seen: number; scored: number; category?: string };
export type QuoteFrom = "tick" | "snap" | "mark";
export type Quote = { at: number; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; from: QuoteFrom };
export type Unit = { venue: string; event: string; outcome: string; day: string; known: number; news: string; side: Side; category: string };

export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const knownAt = (r: Pick<StanceRow, "seen" | "scored">): number => Math.max(r.seen, Number.isFinite(r.scored) ? r.scored : r.seen);
export const unitKey = (u: Pick<Unit, "venue" | "event" | "outcome" | "day">): string => `${u.venue}|${u.event}|${u.outcome}|${u.day}`;

/** One unit per (venue, event, outcome, UTC day of T): the first yes/no story by T (ties by news id). */
export function unitsOf(rows: readonly StanceRow[], from = -Infinity, before = Infinity): Unit[] {
  const best = new Map<string, Unit>();
  for (const r of rows) {
    if ((r.stance !== "yes" && r.stance !== "no") || !r.outcome || !Number.isFinite(r.seen)) continue;
    const known = knownAt(r);
    if (!(known >= from && known < before)) continue;
    const u: Unit = { venue: r.venue, event: r.event, outcome: r.outcome, day: dayOf(known), known, news: r.news, side: r.stance, category: r.category ?? "" };
    const k = unitKey(u);
    const had = best.get(k);
    if (!had || known < had.known || (known === had.known && u.news < had.news)) best.set(k, u);
  }
  return [...best.values()].sort((a, b) => a.known - b.known || unitKey(a).localeCompare(unitKey(b)));
}

export const twoSided = (q: Quote): boolean => q.bid != null && q.ask != null && q.bid > 0 && q.ask < 1 && q.ask > q.bid;

/** The first two-sided quote at or after `from` and no later than `to` (quotes sorted by time). */
export function firstQuote(quotes: readonly Quote[], from: number, to: number): Quote | null {
  let lo = 0;
  let hi = quotes.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (quotes[m].at < from) lo = m + 1;
    else hi = m;
  }
  for (let i = lo; i < quotes.length && quotes[i].at <= to; i++) if (twoSided(quotes[i])) return quotes[i];
  return null;
}

/** Both sides' figures for one unit, so the placebo can swap a side without reading anything new. */
export type Leg = { paid: number; feeIn: number; value: number; feeOut: number; net: number; gross: number; size: number | null };
export type Trade = { unit: Unit; entryAt: number; entryFrom: QuoteFrom; exitAt: number | null; settled: boolean; yes: Leg; no: Leg };
export type Dropped = "no entry quote" | "no exit" | "exit not due";

/**
 * The trade of one unit, or why there is none. `result` is the market's stored result (true: Yes won), null when not
 * known; `now` decides whether a missing exit is still waiting (exit not due) or dropped (no exit).
 */
export function tradeOf(u: Unit, quotes: readonly Quote[], result: boolean | null, now: number): { trade: Trade } | { dropped: Dropped; entry?: Quote } {
  const entry = firstQuote(quotes, u.known, u.known + RULE.entryWithinMs);
  if (!entry) return { dropped: u.known + RULE.entryWithinMs > now ? "exit not due" : "no entry quote" };
  const bid = entry.bid as number;
  const ask = entry.ask as number;
  const exit = firstQuote(quotes, entry.at + RULE.holdMs, entry.at + RULE.exitWithinMs);
  let yesValue: number;
  let noValue: number;
  let feeOutYes = 0;
  let feeOutNo = 0;
  let midOut: number;
  let settled = false;
  if (exit) {
    yesValue = exit.bid as number;
    noValue = 1 - (exit.ask as number);
    feeOutYes = feeAt(u.venue, yesValue);
    feeOutNo = feeAt(u.venue, noValue);
    midOut = ((exit.bid as number) + (exit.ask as number)) / 2;
  } else if (result != null) {
    yesValue = result ? 1 : 0;
    noValue = result ? 0 : 1;
    midOut = yesValue;
    settled = true;
  } else {
    return { dropped: entry.at + RULE.exitWithinMs > now ? "exit not due" : "no exit", entry };
  }
  const midIn = (bid + ask) / 2;
  const leg = (paid: number, value: number, feeOut: number, gross: number, size: number | null): Leg => {
    const feeIn = feeAt(u.venue, paid);
    return { paid, feeIn, value, feeOut, net: value - feeOut - paid - feeIn, gross, size };
  };
  return {
    trade: {
      unit: u,
      entryAt: entry.at,
      entryFrom: entry.from,
      exitAt: exit ? exit.at : null,
      settled,
      yes: leg(ask, yesValue, feeOutYes, midOut - midIn, entry.askSize),
      no: leg(1 - bid, noValue, feeOutNo, midIn - midOut, entry.bidSize),
    },
  };
}

export const legOf = (t: Trade, side: Side = t.unit.side): Leg => (side === "yes" ? t.yes : t.no);

// ------------------------------------------------------------------ statistics

/** Mean, CR1 standard error clustered by group (G/(G-1)), t. */
export function clustered(xs: ReadonlyArray<{ g: string; x: number }>): { n: number; groups: number; mean: number | null; se: number | null; t: number | null } {
  const n = xs.length;
  if (!n) return { n: 0, groups: 0, mean: null, se: null, t: null };
  const mean = xs.reduce((s, r) => s + r.x, 0) / n;
  const sums = new Map<string, number>();
  for (const r of xs) sums.set(r.g, (sums.get(r.g) ?? 0) + (r.x - mean));
  const G = sums.size;
  if (G < 2) return { n, groups: G, mean, se: null, t: null };
  let s2 = 0;
  for (const v of sums.values()) s2 += v * v;
  const se = Math.sqrt((G / (G - 1)) * s2) / n;
  return { n, groups: G, mean, se, t: se > 0 ? mean / se : null };
}

/** Standard normal upper tail, 1 - Phi(z) (Abramowitz and Stegun 7.1.26 on erfc; error under 1.5e-7). */
export function upperTail(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfc = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
  return z >= 0 ? erfc / 2 : 1 - erfc / 2;
}

/** mulberry32, the register's usual seeded draw. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const median = (xs: readonly number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const quantile = (xs: readonly number[], q: number): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
};
const r4 = (x: number | null): number | null => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const cents = (x: number | null): number | null => (x == null ? null : r4(x * 100));
const eventOf = (t: Trade) => `${t.unit.venue}|${t.unit.event}`;

export type HalfStat = { units: number; events: number; meanCents: number | null; t: number | null };
export type CellName = "K24" | "P24";
/** A cell before the whole-register correction (the results script applies it). */
export type CellScore = {
  cell: CellName;
  units: number;
  events: number;
  meanCents: number | null;
  seCents: number | null;
  t: number | null;
  /** One-sided, from the normal tail of t. */
  p: number | null;
  halves: { splitDay: string | null; earlier: HalfStat; later: HalfStat };
  placebo: { draws: number; reach: number; share: number | null; changeable: number };
  capacity: { withSize: number; share: number | null; medianContracts: number | null; q1: number | null; q3: number | null; dollarsPerUnitAtMedian: number | null };
  grossMeanCents: number | null;
  costMeanCents: number | null;
  exTopEvent: { event: string | null; units: number; meanCents: number | null; t: number | null };
  settledShare: number | null;
  entryDelayHoursP50: number | null;
  entryFrom: Record<QuoteFrom, number>;
  sides: { yes: number; no: number };
  byCategory: Array<{ category: string; units: number; meanCents: number | null }>;
  /** The registered rule before the correction: 'meets the bar before the correction', 'did not pass', 'too few to tell' or 'void'. */
  before: "meets the bar before the correction" | "did not pass" | "too few to tell" | "void";
  reasons: string[];
};

function half(ts: readonly Trade[]): HalfStat {
  const c = clustered(ts.map((t) => ({ g: eventOf(t), x: legOf(t).net })));
  return { units: c.n, events: c.groups, meanCents: cents(c.mean), t: r4(c.t) };
}

/** The placebo: within each event and UTC day, the units' sides permuted among them; a lone unit flipped with probability 1/2. */
export function placeboT(ts: readonly Trade[], R: () => number): number | null {
  const groups = new Map<string, number[]>();
  ts.forEach((t, i) => {
    const k = `${eventOf(t)}|${t.unit.day}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(i);
  });
  const side: Side[] = ts.map((t) => t.unit.side);
  for (const idx of groups.values()) {
    if (idx.length === 1) {
      if (R() < 0.5) side[idx[0]] = side[idx[0]] === "yes" ? "no" : "yes";
      continue;
    }
    const s = idx.map((i) => side[i]);
    for (let i = s.length - 1; i > 0; i--) {
      const j = Math.floor(R() * (i + 1));
      [s[i], s[j]] = [s[j], s[i]];
    }
    idx.forEach((i, k) => (side[i] = s[k]));
  }
  return clustered(ts.map((t, i) => ({ g: eventOf(t), x: legOf(t, side[i]).net }))).t;
}

/** One cell's whole registered arithmetic. */
export function scoreCell(cell: CellName, ts: readonly Trade[], opts: { draws?: number; seed?: number } = {}): CellScore {
  const c = clustered(ts.map((t) => ({ g: eventOf(t), x: legOf(t).net })));
  const sorted = [...ts].sort((a, b) => a.unit.known - b.unit.known);
  const splitDay = sorted.length ? sorted[Math.floor(sorted.length / 2)].unit.day : null;
  const earlier = splitDay ? sorted.filter((t) => t.unit.day < splitDay) : [];
  const later = splitDay ? sorted.filter((t) => t.unit.day >= splitDay) : [];
  const he = half(earlier);
  const hl = half(later);
  // Placebo.
  const draws = opts.draws ?? RULE.placeboDraws;
  const R = rng(opts.seed ?? RULE.placeboSeed);
  let reach = 0;
  for (let d = 0; d < draws && c.t != null; d++) {
    const pt = placeboT(ts, R);
    if (pt != null && pt >= c.t) reach++;
  }
  const byGroup = new Map<string, Set<Side>>();
  for (const t of ts) {
    const k = `${eventOf(t)}|${t.unit.day}`;
    if (!byGroup.has(k)) byGroup.set(k, new Set());
    byGroup.get(k)!.add(t.unit.side);
  }
  const groupSize = new Map<string, number>();
  for (const t of ts) groupSize.set(`${eventOf(t)}|${t.unit.day}`, (groupSize.get(`${eventOf(t)}|${t.unit.day}`) ?? 0) + 1);
  const changeable = ts.filter((t) => {
    const k = `${eventOf(t)}|${t.unit.day}`;
    return groupSize.get(k) === 1 || (byGroup.get(k)?.size ?? 0) > 1;
  }).length;
  // Capacity: contracts quoted at the price paid (stored ticks only).
  const sizes = ts.map((t) => legOf(t).size).filter((x): x is number => x != null && Number.isFinite(x) && x >= 0);
  const medSize = median(sizes);
  // The event with the most units left out.
  const counts = new Map<string, number>();
  for (const t of ts) counts.set(eventOf(t), (counts.get(eventOf(t)) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? null;
  const ex = clustered(ts.filter((t) => top == null || eventOf(t) !== top[0]).map((t) => ({ g: eventOf(t), x: legOf(t).net })));
  const gross = ts.length ? ts.reduce((s, t) => s + legOf(t).gross, 0) / ts.length : null;
  const cost = ts.length ? ts.reduce((s, t) => s + (legOf(t).gross - legOf(t).net), 0) / ts.length : null;
  const cats = new Map<string, number[]>();
  for (const t of ts) {
    const k = t.unit.category || "(none)";
    if (!cats.has(k)) cats.set(k, []);
    cats.get(k)!.push(legOf(t).net);
  }
  const entryFrom: Record<QuoteFrom, number> = { tick: 0, snap: 0, mark: 0 };
  for (const t of ts) entryFrom[t.entryFrom]++;
  // The registered bar.
  const reasons: string[] = [];
  let before: CellScore["before"];
  if (he.events < RULE.minEventsHalf || hl.events < RULE.minEventsHalf) {
    before = "too few to tell";
    reasons.push(`fewer than ${RULE.minEventsHalf} events in a half (${he.events} earlier, ${hl.events} later)`);
  } else {
    if (!(c.mean != null && c.mean > 0)) reasons.push("mean net not above zero");
    if (!(c.t != null && c.t >= RULE.tBar)) reasons.push(`clustered t under ${RULE.tBar}`);
    if (!((he.meanCents ?? 0) > 0 && (hl.meanCents ?? 0) > 0)) reasons.push("a half's mean not above zero");
    if (!(hl.t != null && hl.t >= RULE.laterTBar)) reasons.push(`later half's t under ${RULE.laterTBar}`);
    before = reasons.length ? "did not pass" : "meets the bar before the correction";
    if (!reasons.length && draws > 0 && reach / draws > RULE.placeboVoidShare) {
      before = "void";
      reasons.push(`${reach} of ${draws} placebo draws reach its t`);
    }
  }
  return {
    cell,
    units: c.n,
    events: c.groups,
    meanCents: cents(c.mean),
    seCents: cents(c.se),
    t: r4(c.t),
    p: c.t == null ? null : r4(upperTail(c.t)),
    halves: { splitDay, earlier: he, later: hl },
    placebo: { draws: c.t == null ? 0 : draws, reach, share: c.t == null || !draws ? null : r4(reach / draws), changeable },
    capacity: { withSize: sizes.length, share: ts.length ? r4(sizes.length / ts.length) : null, medianContracts: medSize, q1: quantile(sizes, 0.25), q3: quantile(sizes, 0.75), dollarsPerUnitAtMedian: c.mean != null && medSize != null ? r4(c.mean * medSize) : null },
    grossMeanCents: cents(gross),
    costMeanCents: cents(cost),
    exTopEvent: { event: top ? top[0] : null, units: top ? top[1] : 0, meanCents: cents(ex.mean), t: r4(ex.t) },
    settledShare: ts.length ? r4(ts.filter((t) => t.settled).length / ts.length) : null,
    entryDelayHoursP50: r4(median(ts.map((t) => (t.entryAt - t.unit.known) / H))),
    entryFrom,
    sides: { yes: ts.filter((t) => t.unit.side === "yes").length, no: ts.filter((t) => t.unit.side === "no").length },
    byCategory: [...cats.entries()].map(([category, xs]) => ({ category, units: xs.length, meanCents: cents(xs.reduce((s, x) => s + x, 0) / xs.length) })).sort((a, b) => b.units - a.units).slice(0, 12),
    before,
    reasons,
  };
}

export type Scored = { cells: CellScore[]; units: number; dropped: Record<Dropped, number>; stories: number };

/** Every unit's trade, then both cells. Units of other venues are counted and left out. */
export function scoreAll(units: readonly Unit[], quotesOf: (venue: string, outcome: string) => readonly Quote[], resultOf: (venue: string, outcome: string) => boolean | null, now: number, stories: number, opts: { draws?: number; seed?: number } = {}): Scored {
  const dropped: Record<Dropped, number> = { "no entry quote": 0, "no exit": 0, "exit not due": 0 };
  const trades: Trade[] = [];
  for (const u of units) {
    const r = tradeOf(u, quotesOf(u.venue, u.outcome), resultOf(u.venue, u.outcome), now);
    if ("trade" in r) trades.push(r.trade);
    else dropped[r.dropped]++;
  }
  return {
    cells: [scoreCell("K24", trades.filter((t) => t.unit.venue === "kalshi"), opts), scoreCell("P24", trades.filter((t) => t.unit.venue === "polymarket"), opts)],
    units: units.length,
    dropped,
    stories,
  };
}

// ------------------------------------------------------------------ the line on the bet card and the edge table

type Short = { units: number; events: number; meanCents: number | null; t: number | null };
/** The kept history answer as the cards read it (kv bets14-stance-history-v2), structurally. */
export type KeptHistory = { scoredAt: string; scored: { cells: ReadonlyArray<Short & { cell: string }> } };
/** The forward tally (kv bets14-stance-tally), structurally. */
export type KeptTally = { graded: number; waiting: number; kalshi: Short | null; firstGrade: string | null; judgeOn: string };
export type StanceRecordView = { line: string; word: string; historyId: string; forwardId: string };

const c1 = (x: number | null) => (x == null ? "–" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)}¢`);
const t1 = (x: number | null) => (x == null ? "–" : x.toFixed(1));

/**
 * One plain record line: what buying the side a story leans to has made after the spread and fees, and where both
 * tests stand. Never a pick: the word is the history test's verdict (from the results file, after the whole-register
 * correction), or "not tested yet" before that file exists.
 */
export function recordView(history: KeptHistory | null, tally: KeptTally | null, historyResult: { verdict?: unknown } | null, forwardResult: { verdict?: unknown } | null): StanceRecordView {
  const k = history?.scored.cells.find((c) => c.cell === "K24") ?? null;
  const verdict = typeof historyResult?.verdict === "string" ? historyResult.verdict : null;
  const hist = !history || !k
    ? "Buying the side a story leans to and selling a day later, after the spread and fees, is scored once on the stored history after the next deploy."
    : `On the stored history, buying the side a story leans to and selling a day later made ${c1(k.meanCents)} a contract on Kalshi after the spread and fees (${k.units} trades on ${k.events} events, t ${t1(k.t)})${verdict ? `: ${verdict}` : ", before the whole-register check"}.`;
  const fv = typeof forwardResult?.verdict === "string" ? forwardResult.verdict : null;
  const fwd = fv
    ? `Forward record: ${fv}.`
    : tally && tally.graded > 0
      ? `Forward record: ${tally.graded} graded${tally.kalshi ? `, ${c1(tally.kalshi.meanCents)} a contract on Kalshi so far` : ""}; judged ${tally.judgeOn}.`
      : `Forward record from stories scored on or after 2026-12-24${tally?.firstGrade ? `, first grade ${tally.firstGrade}` : ""}; judged ${RULE.judgeOn}.`;
  return { line: `${hist} ${fwd} Not a pick.`, word: verdict ?? "not tested yet", historyId: IDS.history, forwardId: IDS.forward };
}
