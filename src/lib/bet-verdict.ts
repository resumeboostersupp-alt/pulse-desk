// One verdict per Kalshi or Polymarket market (bets5, owner 2026-12-14: "keep upgrading kalshi and polymarket to give
// us the best edges on bets"; "You need To clearly indicate if something is a buy or not"; "make sure everything is
// being displayed accurately"). Pure: no database, no network, so every rule is tested on made-up rows
// (bet-verdict.test.ts).
//
// Every market reads BUY YES, BUY NO or NO BET, with one reason line and one line naming the edge's tested record. The
// rule is frozen in the register (2026-12-14-bets5-verdict-forward) before any verdict was written or graded. Three
// edges are measured, each after the fee the exchange would charge on the order, at the market's own fee rate:
//
//   cross   the same question on the other exchange: Yes here and No there (or the reverse) costs under $1 after both
//           fees, at the size resting at both best prices. A locked-in gap in cents, in percent of the outlay, and the
//           contracts it holds for. The match is word for word on question and outcome; the two rules are not compared.
//   history the site's own graded marks (bet-value.ts recordCells): sides priced in the same band, on the same exchange
//           and in the same subject (every subject when the subject's cell has too few), won often enough that even
//           the LOW end of the 95% interval of the win rate beats today's cost with the fee.
//   fair    an outside fair value the site already stores (bet-models: options, fed funds futures, the inflation
//           nowcast, weather models, sportsbook lines): the registered flag rule (bet-models/mismatch.ts flagFor), set
//           beside today's quote, with the source's age.
//
// A market whose quote is too old, too close to its close, one-sided or with almost nothing resting reads NO BET with
// that reason, whatever an edge says, and edges that point at opposite sides cancel. Never a stake, a size to bet or
// an order: "BUY YES" names the side an edge after fees favours and nothing more; the record line says how the rule
// has done so far, or "not tested yet".
import { bandOf, bandText, feePerShare, PAIR_GAP_CEILING, type RecordCell } from "./bet-value.ts";
import { legFee } from "./bets-strategy.ts";
import { subjectOf, type Subject } from "./bets-board.ts";
import { isLateRow, refStands, type StartState } from "./game-start.ts";
import { flagFor } from "./bet-models/mismatch.ts";

export const VERDICT_ID = "2026-12-14-bets5-verdict-forward";

export type Call = "BUY YES" | "BUY NO" | "NO BET";
export type EdgeKind = "cross" | "history" | "fair";
export const EDGE_KINDS: readonly EdgeKind[] = ["cross", "history", "fair"];
/** bets6: the boards also read ladder contradictions (bets6.ts ladderEdges, register 2026-12-19-bets6-ladder-forward). */
/** buys14: "own" is our own forecast, read only once its after-fee test has passed (buys14/own-buy.ts). */
export type AnyEdgeKind = EdgeKind | "ladder" | "own";
export const EDGE_NAMES: Record<AnyEdgeKind, string> = { cross: "Cross-exchange gap after fees", history: "History at this price", fair: "Outside fair value", ladder: "Ladder contradiction after fees", own: "Our own forecast after fees" };

/** The frozen rule (register 2026-12-14-bets5-verdict-forward). */
export const VERDICT_RULE = {
  /** A quote older than this (minutes) is not acted on: the bet list is re-read twice an hour, plus slack. */
  maxQuoteAgeMin: 45,
  /** The two legs of a cross gap must have been read within this many minutes of each other. */
  maxLegApartMin: 45,
  /** Closing in fewer minutes than this: no bet (the quote cannot be acted on in time). */
  minMinutesToClose: 10,
  /** History and fair value: a spread wider than this is not a price (cross gaps use the asks and are exempt). */
  maxSpread: 0.1,
  /** Under this many dollars resting at the price bought (where the exchange gives sizes): no bet. */
  minRestingDollars: 10,
  /** Thin is flagged under this many dollars resting (bet-card.ts LIQ_RULE.thinDollars). */
  thinDollars: 100,
  /** The smallest locked-in gap a pair must leave after both fees, in dollars a pair. */
  crossMin: 0.005,
  /** History: the win rate's centre less today's cost with the fee must be at least this, and its low end above 0. */
  historyMin: 0.02,
  /** Fair value: the reference may be at most this many minutes old, and its source's figure at most sourceMaxHours. */
  refMaxAgeMin: 180,
  sourceMaxHours: 24,
  /** Contracts assumed for the fee where the exchange lists no size on either leg. */
  defaultContracts: 100,
} as const;

/** The register entries each edge relates to, quoted beside it (their verdicts as the test ledger reads them). */
export const RELATED: Record<AnyEdgeKind, readonly string[]> = {
  ladder: ["2026-12-12-bestbets-lockin-forward"],
  cross: ["2026-12-12-bestbets-lockin-forward", "2026-12-14-cross-venue-match-precision"],
  history: ["2026-12-08-favourite-longshot-bands-forward", "2026-11-30-likelier-side", "2026-12-01-polymarket-cheap-yes", "2026-12-02-kalshi-longshot-fills"],
  fair: ["2026-12-12-bet-outside-view-forward"],
  own: [],
};
/** Short names for the related entries, as the record line quotes them. */
export const RELATED_NAMES: Record<string, string> = {
  "2026-12-12-bestbets-lockin-forward": "lock-ins pay $1 (forward)",
  "2026-12-14-cross-venue-match-precision": "word-for-word matches are one bet",
  "2026-12-08-favourite-longshot-bands-forward": "price bands after fees (forward)",
  "2026-11-30-likelier-side": "likelier side a day out",
  "2026-12-01-polymarket-cheap-yes": "cheap Yes on Polymarket",
  "2026-12-02-kalshi-longshot-fills": "Kalshi long shots and resting orders",
  "2026-12-12-bet-outside-view-forward": "outside view vs price (forward)",
};

/** A market as the verdict reads it (a board row, with the other exchange's listing when matched). */
export type VerdictMarket = {
  venue: string;
  id: string;
  event: string;
  category: string;
  price: number | null;
  bid: number | null;
  ask: number | null;
  bidSize: number | null;
  askSize: number | null;
  feeRate: number | null;
  closesAt: string | null;
  seenAt: string | null;
  volumeDay?: number | null;
};
export type VerdictOther = { venue: string; id?: string; bid: number | null; ask: number | null; bidSize?: number | null; askSize?: number | null; feeRate: number | null; seenAt: string | null; closesAt?: string | null; volumeDay?: number | null };
/** An outside fair value as bet-models keeps it (kv bet-models-live refs). */
export type FairRef = { family: string; p: number; low: number; high: number; at: string | null; asOf: string | null; sources: string[]; testState?: string | null; testId?: string | null; /** algo26: when the game starts, on a game's line. */ startsAt?: string | null };

export type Edge = {
  kind: AnyEdgeKind;
  side: "yes" | "no";
  /** Dollars a share (cross: a pair) after fees: locked in for cross, expected for history and fair. */
  edge: number;
  /** cross only: edge as a share of the outlay, and the contracts it holds for. */
  pct?: number;
  contracts?: number | null;
  /** The price paid for the side bought here, its fee, and the two together. */
  price: number;
  fee: number;
  cost: number;
  /** cross only: the other leg (exchange, id, side bought there and its cost with the fee). */
  other?: { venue: string; id: string; side: "yes" | "no"; price: number; cost: number } | null;
  /** history and fair: the opposite side here at the same moment, with its fee (the registered placebo). */
  oppositeCost?: number | null;
  reason: string;
};

export type Verdict = {
  call: Call;
  /** The edge the call rests on (null for NO BET). */
  kind: AnyEdgeKind | null;
  /** Dollars a share after fees (null for NO BET). */
  edge: number | null;
  reason: string;
  /** The tested record of the edge's rule, or "not tested yet"; empty for NO BET. */
  record: string;
  /** Liquidity and time flags, each a few words. */
  flags: string[];
  /** Every edge found, best first (the call's own first). */
  edges: Edge[];
};

const ok = (x: number | null | undefined): x is number => x != null && Number.isFinite(x) && x > 0 && x < 1;
const minutesSince = (iso: string | null | undefined, now: number) => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) ? (now - t) / 60000 : null;
};
const minutesTo = (iso: string | null | undefined, now: number) => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) ? (t - now) / 60000 : null;
};
export const centsWord = (x: number) => {
  const c = Math.round(x * 1000) / 10;
  return `${Number.isInteger(c) ? c.toFixed(0) : c.toFixed(1)}¢`;
};
const pctWord = (x: number) => `${(Math.round(x * 1000) / 10).toFixed(1)}%`;
const ageWord = (min: number) => (min < 90 ? `${Math.max(0, Math.round(min))} min` : min < 48 * 60 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`);
const dollarsWord = (x: number) => (x >= 1000 ? `$${(x / 1000).toFixed(x >= 10000 ? 0 : 1)}k` : `$${Math.round(x)}`);
const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const venueName = (v: string) => VENUE[v] ?? v;

/** Contracts resting at the price a side is bought at: Yes at the ask (askSize), No at one less the bid (bidSize). */
export const restingContracts = (m: { bidSize?: number | null; askSize?: number | null }, side: "yes" | "no"): number | null => {
  const s = side === "yes" ? m.askSize : m.bidSize;
  return s != null && Number.isFinite(s) && s > 0 ? s : null;
};

// ------------------------------------------------------------------ edge 1: the same question on the other exchange

/**
 * The locked-in gap of a matched pair at the size resting on both books: the better of Yes here + No there and No here
 * + Yes there, each leg charged legFee for the whole order (Kalshi rounds the order's fee up to the cent). Contracts are
 * the smaller of the two resting sizes; one known size is used alone; neither known: defaultContracts, said so.
 */
export function crossEdge(here: VerdictMarket, there: VerdictOther | null, now: number): Edge | null {
  if (!there) return null;
  if (!(ok(here.bid) && ok(there.bid))) return null; // a one-sided book is not a market (bet-value.ts pairGapShown)
  const idle = (v: number | null | undefined) => v != null && Number.isFinite(v) && v <= 0;
  if (idle(here.volumeDay) || idle(there.volumeDay)) return null;
  const ageThere = minutesSince(there.seenAt, now);
  const ageHere = minutesSince(here.seenAt, now);
  if (ageThere == null || ageThere > VERDICT_RULE.maxQuoteAgeMin) return null;
  if (ageHere != null && Math.abs(ageHere - ageThere) > VERDICT_RULE.maxLegApartMin) return null;
  const closeThere = minutesTo(there.closesAt, now);
  if (closeThere != null && closeThere <= VERDICT_RULE.minMinutesToClose) return null;
  let best: Edge | null = null;
  const tryWay = (side: "yes" | "no", pHere: number | null, pThere: number | null, sizeHere: number | null, sizeThere: number | null) => {
    if (!ok(pHere) || !ok(pThere)) return;
    const sizes = [sizeHere, sizeThere].filter((s): s is number => s != null);
    const contracts = sizes.length ? Math.max(1, Math.floor(Math.min(...sizes))) : null;
    const n = contracts ?? VERDICT_RULE.defaultContracts;
    const feeHere = legFee(here.venue, pHere, here.feeRate, n);
    const costHere = pHere + feeHere;
    const costThere = pThere + legFee(there.venue, pThere, there.feeRate, n);
    const pays = 1 - costHere - costThere;
    if (pays > PAIR_GAP_CEILING) return; // that far apart is two different bets or a dead book, not money on the table
    if (best && pays <= best.edge) return;
    const other = side === "yes" ? "No" : "Yes";
    const sized = contracts != null ? `for ${contracts.toLocaleString("en-US")} contracts${sizes.length < 2 ? ` (${venueName(sizeHere == null ? here.venue : there.venue)} lists no size)` : ""}` : `on a ${n}-contract order (neither exchange lists the size)`;
    best = {
      kind: "cross",
      side,
      edge: pays,
      pct: pays / (costHere + costThere),
      contracts,
      price: pHere,
      fee: feeHere,
      cost: costHere,
      other: { venue: there.venue, id: there.id ?? "", side: side === "yes" ? "no" : "yes", price: pThere, cost: costThere },
      reason: `locked gap after fees ${centsWord(pays)} a pair (${pctWord(pays / (costHere + costThere))}) ${sized}: ${side === "yes" ? "Yes" : "No"} here at ${centsWord(pHere)} + ${other} on ${venueName(there.venue)} at ${centsWord(pThere)}`,
    };
  };
  tryWay("yes", here.ask, there.bid != null ? 1 - there.bid : null, restingContracts(here, "yes"), restingContracts(there, "no"));
  tryWay("no", here.bid != null ? 1 - here.bid : null, there.ask, restingContracts(here, "no"), restingContracts(there, "yes"));
  const b = best as Edge | null;
  return b && b.edge >= VERDICT_RULE.crossMin - 1e-9 ? b : null;
}

/** The other side of a market bought at the same moment with its fee (Yes at the ask, No at one less the bid). */
function oppositeCost(m: VerdictMarket, side: "yes" | "no"): number | null {
  const buy = side === "yes" ? (ok(m.bid) ? 1 - m.bid : null) : ok(m.ask) ? m.ask : null;
  return buy == null ? null : buy + feePerShare(m.venue, buy, m.feeRate);
}

// ------------------------------------------------------------------ edge 2: calibration from the site's graded history

/** The record cell for a side: its subject's when that cell has enough sides, else every subject on the exchange. */
const cellIndex = new WeakMap<readonly RecordCell[], Map<string, RecordCell>>();
export function cellFor(cells: readonly RecordCell[], venue: string, subject: Subject, price: number): { cell: RecordCell; pooled: boolean } | null {
  const band = bandOf(price);
  if (band < 0) return null;
  // Indexed once per cells array: the board works out every stored market's verdict at once.
  let idx = cellIndex.get(cells);
  if (!idx) {
    idx = new Map();
    for (const c of cells) if (!idx.has(`${c.venue}|${c.subject}|${c.band}`)) idx.set(`${c.venue}|${c.subject}|${c.band}`, c);
    cellIndex.set(cells, idx);
  }
  const own = idx.get(`${venue}|${subject}|${band}`);
  if (own && own.verdict !== "too few") return { cell: own, pooled: false };
  const all = idx.get(`${venue}|All|${band}`);
  return all && all.verdict !== "too few" ? { cell: all, pooled: true } : null;
}

/**
 * History: for Yes (priced at the price, bought at the ask) and No (priced at one less the price, bought at one less
 * the bid), the cell of sides priced in the same band; an edge when even the low end of the cell's 95% win-rate
 * interval beats today's cost with the fee, and the centre beats it by historyMin. The better side, if any.
 */
export function historyEdge(m: VerdictMarket, cells: readonly RecordCell[]): Edge | null {
  if (!ok(m.price) || !ok(m.bid) || !ok(m.ask) || m.ask < m.bid) return null;
  if (m.ask - m.bid > VERDICT_RULE.maxSpread + 1e-9) return null;
  const subject = subjectOf(m.category, m.event);
  let best: Edge | null = null;
  for (const side of ["yes", "no"] as const) {
    const price = side === "yes" ? m.price : 1 - m.price;
    const buy = side === "yes" ? m.ask : 1 - m.bid;
    const got = cellFor(cells, m.venue, subject, price);
    if (!got) continue;
    const fee = feePerShare(m.venue, buy, m.feeRate);
    const cost = buy + fee;
    const edge = got.cell.won - cost;
    if (got.cell.wonLo - cost <= 0 || edge < VERDICT_RULE.historyMin - 1e-9) continue;
    if (best && edge <= best.edge) continue;
    const who = `${venueName(m.venue)} ${got.pooled ? "sides (all subjects)" : `${subject} sides`}`;
    best = {
      kind: "history",
      side,
      edge,
      price: buy,
      fee,
      cost,
      oppositeCost: oppositeCost(m, side),
      reason: `history: ${who} priced ${bandText(got.cell.band)} won ${pctWord(got.cell.won)} (95%: ${pctWord(got.cell.wonLo)}–${pctWord(got.cell.wonHi)}, ${got.cell.n.toLocaleString("en-US")} sides); ${side === "yes" ? "Yes" : "No"} costs ${centsWord(cost)} with the fee`,
    };
  }
  return best;
}

// ------------------------------------------------------------------ edge 3: an outside fair value already stored

/** Fair value: the registered flag rule (bet-models flagFor) on today's quote, from a reference fresh enough to read. */
export function fairEdge(m: VerdictMarket, ref: FairRef | null | undefined, now: number): Edge | null {
  if (!ref || !Number.isFinite(ref.p)) return null;
  // algo26: a bookmaker's line is no fair value once its game is within the hour of its start, has started, or has no known start.
  if (!refStands({ family: ref.family, venue: m.venue, id: m.id, startsAt: ref.startsAt }, now)) return null;
  const refAge = minutesSince(ref.at, now);
  if (refAge == null || refAge > VERDICT_RULE.refMaxAgeMin) return null;
  const srcAge = minutesSince(ref.asOf, now);
  if (srcAge != null && srcAge > VERDICT_RULE.sourceMaxHours * 60) return null;
  const flag = flagFor(m.venue, ref, { bid: m.bid, ask: m.ask, feeRate: m.feeRate });
  if (!flag) return null;
  const chance = flag.side === "yes" ? ref.p : 1 - ref.p;
  const src = ref.sources.length ? ref.sources.slice(0, 2).join(" + ") : ref.family;
  return {
    kind: "fair",
    side: flag.side,
    edge: flag.edge,
    price: flag.price,
    fee: flag.fee,
    cost: flag.cost,
    oppositeCost: oppositeCost(m, flag.side),
    reason: `fair value ${pctWord(chance)} for ${flag.side === "yes" ? "Yes" : "No"} (${src}${srcAge != null ? `, ${ageWord(srcAge)} old` : ""}) vs ${centsWord(flag.cost)} with the fee: ${centsWord(flag.edge)} after fees, ${centsWord(flag.edgeNear)} at the range's near end`,
  };
}

// ------------------------------------------------------------------ the verdict

/** Liquidity and time: the reasons a market cannot be acted on (vetoes), and the flags shown either way. */
export function marketFlags(m: VerdictMarket, now: number): { veto: string | null; flags: string[] } {
  const flags: string[] = [];
  if (!ok(m.bid) && !ok(m.ask)) return { veto: "no quote", flags: ["no quote"] };
  if (!ok(m.bid) || !ok(m.ask) || (m.ask as number) < (m.bid as number)) return { veto: !ok(m.bid) ? "no bid: a one-sided book" : !ok(m.ask) ? "no ask: a one-sided book" : "crossed quote", flags: ["one-sided"] };
  const toClose = minutesTo(m.closesAt, now);
  if (toClose != null && toClose <= 0) return { veto: "past its close", flags: ["closed"] };
  const age = minutesSince(m.seenAt, now);
  const spread = (m.ask as number) - (m.bid as number);
  if (age != null && age > VERDICT_RULE.maxQuoteAgeMin) flags.push(`quote ${ageWord(age)} old`);
  if (spread > VERDICT_RULE.maxSpread + 1e-9) flags.push(`spread ${centsWord(spread)}`);
  if (toClose != null && toClose <= 24 * 60) flags.push(`closes in ${ageWord(toClose)}`);
  const resting = (["yes", "no"] as const)
    .map((side) => {
      const n = restingContracts(m, side);
      return n == null ? null : n * (side === "yes" ? (m.ask as number) : 1 - (m.bid as number));
    })
    .filter((x): x is number => x != null);
  if (resting.length && Math.min(...resting) < VERDICT_RULE.thinDollars) flags.push(`thin: ${dollarsWord(Math.min(...resting))} resting`);
  if (age == null) return { veto: "quote time unknown", flags };
  if (age > VERDICT_RULE.maxQuoteAgeMin) return { veto: `quote ${ageWord(age)} old`, flags };
  if (toClose != null && toClose <= VERDICT_RULE.minMinutesToClose) return { veto: `closes in ${ageWord(toClose)}`, flags };
  return { veto: null, flags };
}

/** The record line for an edge: this rule's own record when it has one, else "not tested yet"; related tests after. */
export type RecordIn = {
  /** This rule's graded record per edge kind, as the grader keeps it; absent: nothing graded yet. */
  own?: Partial<Record<AnyEdgeKind, { graded: number; mean: number | null; state: string; /** bets6: hit rate against the prices paid (absent from an older record). */ hits?: HitSummary | null }>>;
  /** bets6: the same per exchange, so a Kalshi market quotes Kalshi's BUYs (absent from an older record). */
  byVenue?: Record<string, Partial<Record<AnyEdgeKind, HitSummary>>>;
  /** Related register entries: plain name and verdict word. */
  related?: Record<string, { name: string; verdict: string }>;
};

export function recordLine(kind: AnyEdgeKind, rec: RecordIn = {}, fairTest: FairRef | null = null, venue: string | null = null): string {
  const own = rec.own?.[kind];
  // bets6: the exchange's own BUYs of this kind when the record splits them, else every exchange's.
  const mine = venue ? rec.byVenue?.[venue]?.[kind] : null;
  const hits = mine && mine.graded ? { ...mine, where: `${venueName(venue as string)} ` } : own?.hits && own.hits.graded ? { ...own.hits, where: "" } : null;
  const head =
    own && own.state !== "collecting" && own.state !== "running"
      ? `tested: ${own.state}`
      : hits
        ? `not tested yet: ${hits.where}BUYs so far ${countWords(hits)}, judged 2027-06-30`
        : own && own.graded > 0
          ? `not tested yet: ${own.graded.toLocaleString("en-US")} graded so far, judged 2027-06-30`
          : "not tested yet (judged 2027-06-30)";
  const rel = RELATED[kind]
    .map((id) => rec.related?.[id])
    .filter((r): r is { name: string; verdict: string } => !!r)
    .map((r) => `${r.name}: ${r.verdict}`);
  if (kind === "fair" && fairTest?.testState) rel.unshift(`${fairTest.family} reference test: ${fairTest.testState}`);
  return [head, ...rel].join(" · ");
}

/**
 * The verdict for one market. Vetoes first (no quote, past or near its close, quote too old); then every edge; edges
 * pointing at opposite sides give NO BET; otherwise the largest edge after fees decides the side. Nothing found: NO
 * BET with what was checked.
 */
export function verdictFor(m: VerdictMarket, ctx: { other?: VerdictOther | null; cells?: readonly RecordCell[]; ref?: FairRef | null; record?: RecordIn }, now: number): Verdict {
  const { veto, flags } = marketFlags(m, now);
  const none = (reason: string, edges: Edge[] = []): Verdict => ({ call: "NO BET", kind: null, edge: null, reason, record: "", flags, edges });
  if (veto) return none(veto === "no quote" ? "no quote to read" : `${veto}: not acted on`);
  const edges = [crossEdge(m, ctx.other ?? null, now), historyEdge(m, ctx.cells ?? []), fairEdge(m, ctx.ref, now)].filter((e): e is Edge => !!e).sort((a, b) => b.edge - a.edge);
  // Almost nothing resting at the price bought: no bet (where the exchange gives sizes).
  const usable = edges.filter((e) => {
    const n = restingContracts(m, e.side);
    return n == null || n * (e.side === "yes" ? (m.ask as number) : 1 - (m.bid as number)) >= VERDICT_RULE.minRestingDollars;
  });
  if (edges.length && !usable.length) return none(`only ${flags.find((f) => f.startsWith("thin")) ?? "a few dollars resting"} at the price: not acted on`, edges);
  if (!usable.length) {
    const checked = [ctx.other ? "the other exchange" : null, "history at this price", ctx.ref ? "the outside fair value" : null].filter(Boolean).join(", ");
    return none(`no edge after fees (checked ${checked})`, edges);
  }
  const sides = new Set(usable.map((e) => e.side));
  if (sides.size > 1) return none(`edges disagree: ${usable.map((e) => `${EDGE_NAMES[e.kind].toLowerCase()} says ${e.side === "yes" ? "Yes" : "No"}`).join(", ")}`, usable);
  const top = usable[0];
  return { call: top.side === "yes" ? "BUY YES" : "BUY NO", kind: top.kind, edge: top.edge, reason: top.reason, record: recordLine(top.kind, ctx.record, top.kind === "fair" ? (ctx.ref ?? null) : null, m.venue), flags, edges: usable };
}

/**
 * bets6: the verdict rule's forward record on one exchange as the board's answer line says it, per edge kind (the
 * server orders them): the graded count while the test is open, the result once it is judged (kv bets5-verdict-record, written by its own job).
 */
export function recordSentence(record: { kinds: ReadonlyArray<{ name: string; words: string }> } | null | undefined, name: string): string {
  if (!record) return 'Each BUY says "not tested yet" until the rule is judged on 2027-06-30.';
  return `${name}'s BUYs so far (not tested yet, judged 2027-06-30): ${record.kinds.map((k) => `${k.name.toLowerCase()} ${k.words}`).join("; ")}.`;
}

/**
 * tests1: the chip over an exchange's whole list. "Passed" only when every picking test on that exchange passed; one that
 * passed speaks for its own picks, which name it, and our own forecasts' BUYs carry their test on their own rows.
 */
export function picksTrust(tests: ReadonlyArray<{ verdict: string }>): "passed" | "no edge" | "untested" {
  const judged = tests.filter((t) => t.verdict !== "running");
  if (!judged.length) return "untested";
  if (judged.length === tests.length && judged.every((t) => t.verdict === "passed")) return "passed";
  return judged.some((t) => t.verdict === "passed") ? "untested" : "no edge";
}

/** Board order for "Bets only": the largest edge after fees first, then by money traded. */
export function byEdge<T extends { verdict?: Pick<Verdict, "edge"> | null; dollarsDay?: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (b.verdict?.edge ?? -Infinity) - (a.verdict?.edge ?? -Infinity) || (b.dollarsDay ?? 0) - (a.dollarsDay ?? 0));
}

// ------------------------------------------------------------------ the forward record (register 2026-12-14-bets5-verdict-forward)

export const JUDGE = { on: "2027-06-30", closesBy: "2027-06-15T23:59:59Z", minRows: 100, minDays: 20, t: 2, halfT: 1, alpha: 0.05 } as const;

/** One written verdict as graded: its result after fees (null when voided), the placebo's, and the close's UTC day. */
export type GradedVerdict = {
  kind: AnyEdgeKind;
  result: number | null;
  placebo: number | null;
  edge: number;
  closeDay: string;
  closesAt: string;
  /** bets6: the exchange it was written on, the price paid for the side bought (no fee), and whether it won (a cross
   * pair: whether it paid back its dollar). Absent from rows read before bets6. */
  venue?: string;
  price?: number | null;
  won?: boolean | null;
  /** algo27, filled on the judge's day only: where the row's games stood when it was written; null when none of its bets is a game. */
  start?: StartState | null;
};

/**
 * bets6 (owner 2026-12-19: "Continue upgrading our kalshi and polymarket tabs"): how one edge kind's written BUYs have
 * done so far, in the words a bettor checks first. Descriptive only: the registered judgement (verdictRecord's state) is
 * untouched. hitRate is the share of graded BUYs that won; implied is the average price paid for them (the chance the
 * price implied, before the fee); gap is the mean of won less price, with its t clustered by close day. worse: the
 * BUYs won less often than their prices implied, by a clustered t of 2 or more (history and fair only: a cross pair
 * is bought to pay back its dollar whichever way the question ends, so its price implies nothing about winning).
 */
export type HitSummary = { graded: number; hits: number; hitRate: number | null; implied: number | null; mean: number | null; gap: number | null; gapT: number | null; worse: boolean };

export function hitSummary(rows: readonly GradedVerdict[], kind: AnyEdgeKind): HitSummary {
  const graded = rows.filter((r) => r.kind === kind && r.result != null);
  const known = graded.filter((r) => r.won != null);
  const hits = known.filter((r) => r.won === true).length;
  const priced = known.filter((r) => r.price != null && Number.isFinite(r.price));
  const g = kind === "cross" || kind === "ladder" ? null : clustered(priced.map((r) => ({ cluster: r.closeDay, x: (r.won ? 1 : 0) - (r.price as number) })));
  const mean = graded.length ? graded.reduce((a, r) => a + (r.result as number), 0) / graded.length : null;
  return {
    graded: graded.length,
    hits,
    hitRate: known.length ? hits / known.length : null,
    implied: kind === "cross" || kind === "ladder" || !priced.length ? null : priced.reduce((a, r) => a + (r.price as number), 0) / priced.length,
    mean,
    gap: g?.mean ?? null,
    gapT: g?.t ?? null,
    worse: g != null && g.mean != null && g.mean < 0 && g.t != null && g.t <= -JUDGE.t,
  };
}

/** tests1: a test that is still open shows its count alone; its running result is an outcome nobody should act on yet. */
export const openState = (state: string | null | undefined): boolean => state == null || state === "collecting" || state === "running";
export const countWords = (h: { graded: number } | null | undefined): string => (h && h.graded ? `${h.graded.toLocaleString("en-US")} graded` : "none graded yet");
/** One JUDGED edge kind's record in a few words (countWords while it is open): "547 graded, won 41% vs 44% its prices implied, -3.1¢ a share after fees". */
export function hitWords(h: HitSummary | null | undefined): string {
  if (!h || !h.graded) return "none graded yet";
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const won = h.hitRate == null ? "" : h.implied != null ? `, won ${pct(h.hitRate)} vs ${pct(h.implied)} its prices implied` : `, ${pct(h.hitRate)} paid back their dollar`;
  const mean = h.mean == null ? "" : `, ${h.mean >= 0 ? "+" : ""}${centsWord(h.mean)} a share after fees`;
  return `${h.graded.toLocaleString("en-US")} graded${won}${mean}${h.worse ? ": worse than its prices implied so far" : ""}`;
}
export type CellRecord = { kind: EdgeKind; graded: number; voided: number; days: number; mean: number | null; t: number | null; edge: number | null; early: { mean: number | null; t: number | null }; late: { mean: number | null; t: number | null }; placebo: { mean: number | null; t: number | null }; state: "collecting" | "passed" | "did not pass" | "too few to tell" | "void" };
export type VerdictRecord = {
  registerId: string;
  judged: boolean;
  cells: Record<EdgeKind, CellRecord>;
  line: string;
  /** bets6: each kind's hit rate against the prices paid, in all and per exchange (descriptive; see hitSummary). */
  hits?: Record<EdgeKind, HitSummary>;
  byVenue?: Record<string, Record<EdgeKind, HitSummary>>;
  /** algo27: once judged, the same reading without rows on games not shown to be written over an hour before the start. It decides nothing. */
  withoutLateGames?: { rowsLeftOut: Record<EdgeKind, number>; cells: Record<EdgeKind, CellRecord> };
};

type StatT = { n: number; clusters: number; mean: number | null; se: number | null; t: number | null };
export function clustered(rows: Array<{ cluster: string; x: number }>): StatT {
  const n = rows.length;
  if (!n) return { n: 0, clusters: 0, mean: null, se: null, t: null };
  const mean = rows.reduce((a, r) => a + r.x, 0) / n;
  const g = new Map<string, number>();
  for (const r of rows) g.set(r.cluster, (g.get(r.cluster) ?? 0) + (r.x - mean));
  if (g.size < 2) return { n, clusters: g.size, mean, se: null, t: null };
  let ss = 0;
  for (const v of g.values()) ss += v * v;
  const se = Math.sqrt((g.size / (g.size - 1)) * ss) / n;
  return { n, clusters: g.size, mean, se, t: se > 0 ? mean / se : null };
}
/** One-sided normal p, P(Z >= t). */
function pUpper(t: number): number {
  const z = Math.abs(t);
  const k = 1 / (1 + 0.2316419 * z);
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const tail = d * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return t >= 0 ? tail : 1 - tail;
}

/**
 * The record of the three cells as registered: described ("collecting") before the judge date; judged once on or after
 * it, on verdicts whose markets close by JUDGE.closesBy. A cell passes with a mean above 0 at clustered t >= 2 (by
 * close day), t >= 1 in each half split at its median close, at least 100 graded rows over 20 close days, a placebo
 * that is not itself positive at t >= 2, and Holm at 0.05 across the three cells.
 */
export function verdictRecord(rows: readonly GradedVerdict[], now: number): VerdictRecord {
  const due = now >= Date.parse(`${JUDGE.on}T00:00:00Z`);
  const cells = {} as Record<EdgeKind, CellRecord>;
  for (const kind of EDGE_KINDS) {
    const own = rows.filter((r) => r.kind === kind && (!due || r.closesAt <= JUDGE.closesBy));
    const graded = own.filter((r) => r.result != null);
    const all = clustered(graded.map((r) => ({ cluster: r.closeDay, x: r.result as number })));
    const sorted = [...graded].sort((a, b) => (a.closesAt < b.closesAt ? -1 : a.closesAt > b.closesAt ? 1 : 0));
    const mid = sorted.length ? sorted[Math.ceil(sorted.length / 2) - 1].closesAt : "";
    const early = clustered(sorted.filter((r) => r.closesAt <= mid).map((r) => ({ cluster: r.closeDay, x: r.result as number })));
    const late = clustered(sorted.filter((r) => r.closesAt > mid).map((r) => ({ cluster: r.closeDay, x: r.result as number })));
    const pl = clustered(graded.filter((r) => r.placebo != null).map((r) => ({ cluster: r.closeDay, x: r.placebo as number })));
    cells[kind] = {
      kind,
      graded: graded.length,
      voided: own.length - graded.length,
      days: all.clusters,
      mean: all.mean,
      t: all.t,
      edge: graded.length ? graded.reduce((a, r) => a + r.edge, 0) / graded.length : null,
      early: { mean: early.mean, t: early.t },
      late: { mean: late.mean, t: late.t },
      placebo: { mean: pl.mean, t: pl.t },
      state: "collecting",
    };
  }
  if (due) {
    const enough = EDGE_KINDS.filter((k) => cells[k].graded >= JUDGE.minRows && cells[k].days >= JUDGE.minDays);
    // Holm across the three cells (those too thin count at p = 1).
    const ps = EDGE_KINDS.map((k) => ({ k, p: enough.includes(k) && cells[k].t != null ? pUpper(cells[k].t as number) : 1 })).sort((a, b) => a.p - b.p);
    const holm = new Set<EdgeKind>();
    for (let i = 0; i < ps.length; i++) {
      if (ps[i].p <= JUDGE.alpha / (ps.length - i)) holm.add(ps[i].k);
      else break;
    }
    for (const k of EDGE_KINDS) {
      const c = cells[k];
      if (!enough.includes(k)) c.state = "too few to tell";
      else if (c.placebo.t != null && c.placebo.mean != null && c.placebo.mean > 0 && c.placebo.t >= JUDGE.t) c.state = "void";
      else c.state = (c.mean ?? 0) > 0 && (c.t ?? 0) >= JUDGE.t && (c.early.t ?? 0) >= JUDGE.halfT && (c.late.t ?? 0) >= JUDGE.halfT && holm.has(k) ? "passed" : "did not pass";
    }
  }
  const words = EDGE_KINDS.map((k) => `${EDGE_NAMES[k].toLowerCase()} ${cells[k].state}${cells[k].graded ? ` (${cells[k].graded} graded${due && cells[k].mean != null ? `, ${cells[k].mean! >= 0 ? "+" : ""}${centsWord(cells[k].mean!)} a share` : ""})` : ""}`);
  const all = rows.filter((r) => !due || r.closesAt <= JUDGE.closesBy);
  const summaries = (xs: readonly GradedVerdict[]) => Object.fromEntries(EDGE_KINDS.map((k) => [k, hitSummary(xs, k)])) as Record<EdgeKind, HitSummary>;
  const byVenue: Record<string, Record<EdgeKind, HitSummary>> = {};
  for (const v of [...new Set(all.map((r) => r.venue).filter((x): x is string => !!x))].sort()) byVenue[v] = summaries(all.filter((r) => r.venue === v));
  // algo27 (register 2026-12-30-algo27-prices-during-games, rule 6): the verdict above is on every row, as registered.
  const left = due ? all.filter((r) => r.result != null && isLateRow(r.start) && (EDGE_KINDS as readonly string[]).includes(r.kind)) : [];
  const again = left.length ? { rowsLeftOut: Object.fromEntries(EDGE_KINDS.map((k) => [k, left.filter((r) => r.kind === k).length])) as Record<EdgeKind, number>, cells: verdictRecord(rows.filter((r) => !isLateRow(r.start)), now).cells } : null;
  const beside = again ? ` Read again without the rows on games not shown to be written over an hour before the start, which decides nothing: ${EDGE_KINDS.filter((k) => again.rowsLeftOut[k]).map((k) => `${EDGE_NAMES[k].toLowerCase()} ${again.cells[k].state} (${again.cells[k].graded} graded, ${again.rowsLeftOut[k]} left out)`).join("; ")}.` : "";
  return { registerId: VERDICT_ID, judged: due, cells, line: `${due ? "Judged" : `Collecting until ${JUDGE.on}`}: ${words.join("; ")}.${beside}`, hits: summaries(all), byVenue, ...(again ? { withoutLateGames: again } : {}) };
}
