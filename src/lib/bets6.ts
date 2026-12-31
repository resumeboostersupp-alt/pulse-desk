// bets6 (owner 2026-12-19: "Continue upgrading our kalshi and polymarket tabs"; earlier "keep upgrading kalshi and
// polymarket to give us the best edges on bets"; "be thoughtful on each upgrade providing value"). What the boards show
// on top of the registered verdict (bet-verdict.ts, register 2026-12-14-bets5-verdict-forward), pure:
//
//   fill    the contracts resting at the price a BUY pays (the exchange's best ask for Yes, its best bid for No), their
//           dollars, and whether a $25 order fits there. A BUY that cannot fill $25 at the price is shown as NO BET
//           with that reason: past the best price the stored list holds no book, so the rest of the order's price is
//           unknown and the edge after fees is not what the row says.
//   as-of   when the quote the verdict read was taken and when the verdict was worked out. The page greys a BUY whose
//           quote is older than the list's half-hour re-read (the as-of line turns amber), so a page left open cannot
//           show a confident BUY on an old price.
//
//   ladder  two rungs of one question's ladder on one exchange whose prices say the harder rung is likelier: Yes on the
//           easier rung at its ask and No on the harder at one less its bid cost under $1 after both fees, and pay at
//           least $1 however the question ends (register 2026-12-19-bets6-ladder-forward). The gap scanner already
//           finds these for the strategy view (bets.server.ts ladderGaps); the boards' verdicts now read them.
//
// The bets5 forward record is NOT changed: the bets5 job writes every BUY of the registered rule as before (rawVerdicts in
// bets-board.server.ts), so the record keeps measuring the rule it registered. Never a stake, a size or an order: $25
// is the size the board checks a price can be acted on at, nothing more.
import { centsWord, clustered, EDGE_NAMES, JUDGE, marketFlags, restingContracts, VERDICT_RULE, type Edge, type Verdict, type VerdictMarket } from "./bet-verdict.ts";
import { PAIR_GAP_CEILING } from "./bet-value.ts";
import { legFee } from "./bets-strategy.ts";
import { easierOf, rungOf } from "./bets.ts";

/** The register entry of the ladder edge and the $25 fill rule. */
export const LADDER_ID = "2026-12-19-bets6-ladder-forward";

export const SHOW_RULE = {
  /** A BUY must fit an order of this many dollars at the price it pays, where the exchange lists the size. */
  fillDollars: 25,
  /** The stored list is re-read twice an hour: a quote older than this (minutes) is past its cadence. */
  cadenceMin: 30,
} as const;

export type Fill = {
  side: "yes" | "no";
  /** The price a BUY pays for the side (no fee). */
  price: number;
  /** Contracts and dollars resting at that price; null where the exchange lists no size. */
  contracts: number | null;
  dollars: number | null;
  /** Whether a fillDollars order fits at the price: null when the size is unknown. */
  fills: boolean | null;
  /** Contracts a fillDollars order buys at the price. */
  wants: number;
  words: string;
};

const dollarsWord = (x: number) => (x >= 1000 ? `$${(x / 1000).toFixed(x >= 10000 ? 0 : 1)}k` : `$${x >= 100 ? Math.round(x) : x.toFixed(x >= 10 ? 0 : 2)}`);

/** The depth behind a BUY: what rests at the price it pays and whether $25 fits there. */
export function fillFor(m: Pick<VerdictMarket, "bid" | "ask" | "bidSize" | "askSize">, side: "yes" | "no"): Fill | null {
  const price = side === "yes" ? m.ask : m.bid != null ? 1 - m.bid : null;
  if (price == null || !Number.isFinite(price) || price <= 0 || price >= 1) return null;
  const contracts = restingContracts(m, side);
  const wants = Math.ceil(SHOW_RULE.fillDollars / price);
  if (contracts == null) return { side, price, contracts: null, dollars: null, fills: null, wants, words: `size at ${centsWord(price)} not listed: a $${SHOW_RULE.fillDollars} order's fill is unknown` };
  const dollars = contracts * price;
  const fills = contracts >= wants;
  const at = `${Math.floor(contracts).toLocaleString("en-US")} contracts (${dollarsWord(dollars)}) at ${centsWord(price)}`;
  return {
    side,
    price,
    contracts,
    dollars,
    fills,
    wants,
    words: fills ? `${at}: $${SHOW_RULE.fillDollars} fills at the price, no slippage` : `only ${at}: $${SHOW_RULE.fillDollars} (${wants} contracts) would not fill at the price`,
  };
}

/** The verdict as the board shows it: the registered verdict, its fill, the quote's time, and NO BET when $25 cannot fill. */
export type ShownVerdict = Verdict & {
  /** bets6: the depth behind the BUY (absent for NO BET and from an older server). */
  fill?: Fill | null;
  /** bets6: when the quote the verdict read was taken, and when the verdict was worked out (ISO). */
  quoteAt?: string | null;
  at?: string;
  /** bets6: the registered verdict's call when the board shows NO BET because $25 cannot fill (else absent). */
  wasCall?: Verdict["call"];
  /** buys14: the call is our own forecast's, whose forward test passed: the plain word, and the entry its rule is in. */
  proven?: true;
  /** algo29: our own chance on an NFL or NHL game, before the start or with the score, as a line on the row; it never changes the call. */
  score?: import("./algo29/buy.ts").ScoreLine;
  /** kpm158: our own chance on a daily Bitcoin or Ether question, as one sentence on the bet; it never changes the call. */
  coin?: import("./kpm158/show.ts").CoinLine;
  /** kpm166: the bookmakers' chance on a game's question, as one sentence on the bet; an outside chance, never our own. */
  line?: import("./kpm166/show.ts").LineOnBet;
  ruleId?: string;
  /** card3: on a BUY that is two bets bought together, until when the money is tied up; put on for the page only. */
  wait?: import("./card3/wait.ts").Wait;
};

/**
 * The verdict as the board shows it. A ladder edge (when given) joins the registered verdict: it makes the call when
 * the registered verdict found no edge, agrees with a BUY on the same side, and turns a BUY on the other side into NO
 * BET (edges disagree); it never overrides a veto (old, one-sided, closing or near-empty quote). Then the $25 fill rule:
 * the side's resting contracts must fill $25 at the price, and a pair must hold for as many contracts as $25 buys.
 */
export function shownVerdict(v: Verdict, m: Pick<VerdictMarket, "bid" | "ask" | "bidSize" | "askSize" | "seenAt"> & Partial<VerdictMarket>, now: number, ladder: Edge | null = null, ladderRecord: string | null = null): ShownVerdict {
  const base: ShownVerdict = { ...v, quoteAt: m.seenAt ?? null, at: new Date(now).toISOString() };
  let shown: ShownVerdict = base;
  const vetoed = m.venue != null && marketFlags(m as VerdictMarket, now).veto != null;
  if (ladder && !vetoed) {
    if (v.call === "NO BET" && !v.edges.length) {
      shown = { ...base, call: ladder.side === "yes" ? "BUY YES" : "BUY NO", kind: "ladder", edge: ladder.edge, reason: ladder.reason, record: ladderRecord ?? `not tested yet (judged ${JUDGE.on})`, edges: [ladder] };
    } else if (v.call !== "NO BET" && v.kind) {
      const top = v.edges.find((e) => e.kind === v.kind);
      if (top && top.side !== ladder.side) {
        const edges = [...v.edges, ladder].sort((a, b) => b.edge - a.edge);
        shown = { ...base, call: "NO BET", kind: null, edge: null, record: "", reason: `edges disagree: ${edges.map((e) => `${EDGE_NAMES[e.kind].toLowerCase()} says ${e.side === "yes" ? "Yes" : "No"}`).join(", ")}`, edges };
      } else shown = { ...base, edges: [...v.edges, ladder].sort((a, b) => b.edge - a.edge) };
    }
  }
  if (shown.call === "NO BET" || !shown.kind) return shown;
  const top = shown.edges.find((e) => e.kind === shown.kind);
  if (!top) return shown;
  const fill = fillFor(m, top.side);
  if (fill && fill.fills === false) {
    return { ...shown, call: "NO BET", kind: null, edge: null, record: "", reason: `${fill.words}: not acted on`, fill, wasCall: shown.call };
  }
  // A pair is two orders: it holds for the smaller resting size of its two legs.
  if (top.other && top.contracts != null) {
    const pairCost = top.cost + top.other.cost;
    const wants = Math.ceil(SHOW_RULE.fillDollars / pairCost);
    if (top.contracts < wants) {
      const words = `the pair holds for only ${top.contracts.toLocaleString("en-US")} contracts (${dollarsWord(top.contracts * pairCost)}): $${SHOW_RULE.fillDollars} (${wants} pairs) would not fill at these prices`;
      return { ...shown, call: "NO BET", kind: null, edge: null, record: "", reason: `${words}: not acted on`, fill: fill ? { ...fill, fills: false, words } : null, wasCall: shown.call };
    }
  }
  return { ...shown, fill };
}

// ------------------------------------------------------------------ the ladder edge (register 2026-12-19-bets6-ladder-forward)

export const LADDER_RULE = {
  /** The smallest locked gap a pair must leave after both fees, and the most (wider is two different bets). */
  min: VERDICT_RULE.crossMin,
  max: PAIR_GAP_CEILING,
  maxQuoteAgeMin: VERDICT_RULE.maxQuoteAgeMin,
  maxLegApartMin: VERDICT_RULE.maxLegApartMin,
  minMinutesToClose: VERDICT_RULE.minMinutesToClose,
  defaultContracts: VERDICT_RULE.defaultContracts,
} as const;

export type LadderRow = VerdictMarket & { eventId: string; outcome: string };

const okP = (x: number | null | undefined): x is number => x != null && Number.isFinite(x) && x > 0 && x < 1;
const minutesSince = (iso: string | null | undefined, now: number) => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) ? (now - t) / 60000 : null;
};

/**
 * Every ladder contradiction on the board: for each exchange, event and rung shape, the pair of rungs leaving the most
 * after both fees (one pair per easier rung and per harder rung, widest first), as an edge on each rung: BUY YES on the
 * easier and BUY NO on the harder, each naming the other as its second leg. Keyed "venue|id". Pure.
 */
export function ladderEdges(rows: readonly LadderRow[], now: number): Map<string, Edge> {
  const groups = new Map<string, Array<{ r: LadderRow; rung: NonNullable<ReturnType<typeof rungOf>> }>>();
  for (const r of rows) {
    if (!okP(r.bid) || !okP(r.ask) || r.ask < r.bid) continue;
    if (r.volumeDay != null && Number.isFinite(r.volumeDay) && r.volumeDay <= 0) continue;
    const age = minutesSince(r.seenAt, now);
    if (age == null || age > LADDER_RULE.maxQuoteAgeMin) continue;
    const toClose = r.closesAt ? (Date.parse(r.closesAt) - now) / 60000 : null;
    if (toClose != null && Number.isFinite(toClose) && toClose <= LADDER_RULE.minMinutesToClose) continue;
    const rung = rungOf(r.outcome ?? "");
    if (!rung) continue;
    const key = `${r.venue}|${r.eventId}|${rung.kind}|${rung.shape}`;
    const list = groups.get(key) ?? [];
    list.push({ r, rung });
    groups.set(key, list);
  }
  type Pair = { easy: LadderRow; hard: LadderRow; pays: number; contracts: number | null; n: number; costEasy: number; costHard: number; feeEasy: number; feeHard: number };
  const pairs: Pair[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const p = easierOf({ ...list[i].rung, row: list[i].r }, { ...list[j].rung, row: list[j].r });
        if (!p) continue;
        const easy = p.easy.row;
        const hard = p.hard.row;
        const a = minutesSince(easy.seenAt, now) as number;
        const b = minutesSince(hard.seenAt, now) as number;
        if (Math.abs(a - b) > LADDER_RULE.maxLegApartMin) continue;
        const yes = easy.ask as number;
        const no = 1 - (hard.bid as number);
        if (!(yes + no < 1)) continue;
        const sizes = [restingContracts(easy, "yes"), restingContracts(hard, "no")].filter((x): x is number => x != null);
        const contracts = sizes.length ? Math.max(1, Math.floor(Math.min(...sizes))) : null;
        const n = contracts ?? LADDER_RULE.defaultContracts;
        const feeEasy = legFee(easy.venue, yes, easy.feeRate, n);
        const feeHard = legFee(hard.venue, no, hard.feeRate, n);
        const pays = 1 - (yes + feeEasy) - (no + feeHard);
        if (pays < LADDER_RULE.min - 1e-9 || pays > LADDER_RULE.max) continue;
        pairs.push({ easy, hard, pays, contracts, n, costEasy: yes + feeEasy, costHard: no + feeHard, feeEasy, feeHard });
      }
    }
  }
  pairs.sort((x, y) => y.pays - x.pays);
  const out = new Map<string, Edge>();
  const pct = (x: number) => `${(Math.round(x * 1000) / 10).toFixed(1)}%`;
  for (const p of pairs) {
    const ek = `${p.easy.venue}|${p.easy.id}`;
    const hk = `${p.hard.venue}|${p.hard.id}`;
    if (out.has(ek) || out.has(hk)) continue;
    const sized = p.contracts != null ? `for ${p.contracts.toLocaleString("en-US")} contracts` : `on a ${p.n}-contract order (no size listed)`;
    const words = `ladder: "${p.easy.outcome}" happens whenever "${p.hard.outcome}" does, yet costs less: Yes on it at ${centsWord(p.easy.ask as number)} + No on "${p.hard.outcome}" at ${centsWord(1 - (p.hard.bid as number))} pays at least $1, locking ${centsWord(p.pays)} a pair (${pct(p.pays / (p.costEasy + p.costHard))}) after fees ${sized}`;
    out.set(ek, { kind: "ladder", side: "yes", edge: p.pays, pct: p.pays / (p.costEasy + p.costHard), contracts: p.contracts, price: p.easy.ask as number, fee: p.feeEasy, cost: p.costEasy, other: { venue: p.hard.venue, id: p.hard.id, side: "no", price: 1 - (p.hard.bid as number), cost: p.costHard }, reason: words });
    out.set(hk, { kind: "ladder", side: "no", edge: p.pays, pct: p.pays / (p.costEasy + p.costHard), contracts: p.contracts, price: 1 - (p.hard.bid as number), fee: p.feeHard, cost: p.costHard, other: { venue: p.easy.venue, id: p.easy.id, side: "yes", price: p.easy.ask as number, cost: p.costEasy }, reason: words });
  }
  return out;
}

// ------------------------------------------------------------------ the ladder record (judged as registered)

export const LADDER_JUDGE = { on: JUDGE.on, closesBy: JUDGE.closesBy, minRows: 30, minDays: 10, t: 2, halfT: 1 } as const;
export type LadderRecord = { registerId: string; judged: boolean; graded: number; voided: number; days: number; mean: number | null; t: number | null; edge: number | null; paidZero: number; state: "collecting" | "passed" | "did not pass" | "too few to tell"; /** The count and mean in a few words, for the boards' record line. */ words: string; line: string };

/** The ladder cell as registered: collecting before the judge date, judged once on or after it. */
export function ladderRecord(rows: ReadonlyArray<{ kind: string; result: number | null; edge: number; closeDay: string; closesAt: string; won?: boolean | null }>, now: number): LadderRecord {
  const due = now >= Date.parse(`${LADDER_JUDGE.on}T00:00:00Z`);
  const own = rows.filter((r) => r.kind === "ladder" && (!due || r.closesAt <= LADDER_JUDGE.closesBy));
  const graded = own.filter((r) => r.result != null);
  const all = clustered(graded.map((r) => ({ cluster: r.closeDay, x: r.result as number })));
  const sorted = [...graded].sort((a, b) => (a.closesAt < b.closesAt ? -1 : a.closesAt > b.closesAt ? 1 : 0));
  const mid = sorted.length ? sorted[Math.ceil(sorted.length / 2) - 1].closesAt : "";
  const early = clustered(sorted.filter((r) => r.closesAt <= mid).map((r) => ({ cluster: r.closeDay, x: r.result as number })));
  const late = clustered(sorted.filter((r) => r.closesAt > mid).map((r) => ({ cluster: r.closeDay, x: r.result as number })));
  let state: LadderRecord["state"] = "collecting";
  if (due) {
    if (graded.length < LADDER_JUDGE.minRows || all.clusters < LADDER_JUDGE.minDays) state = "too few to tell";
    else state = (all.mean ?? 0) > 0 && (all.t ?? 0) >= LADDER_JUDGE.t && (early.t ?? 0) >= LADDER_JUDGE.halfT && (late.t ?? 0) >= LADDER_JUDGE.halfT ? "passed" : "did not pass";
  }
  const paidZero = graded.filter((r) => r.won === false).length;
  const mean = all.mean;
  const words = graded.length ? `${graded.length.toLocaleString("en-US")} graded so far${due && mean != null ? `, ${mean >= 0 ? "+" : ""}${centsWord(mean)} a pair after fees` : ""}${due && paidZero ? `, ${paidZero} paid nothing (not one ladder)` : ""}` : "none graded yet";
  const line = state === "collecting" ? `not tested yet: ${words}, judged ${LADDER_JUDGE.on}` : `tested: ${state} (${words})`;
  return { registerId: LADDER_ID, judged: due, graded: graded.length, voided: own.length - graded.length, days: all.clusters, mean, t: all.t, edge: graded.length ? graded.reduce((a, r) => a + r.edge, 0) / graded.length : null, paidZero, state, words, line };
}

/** Minutes past the list's re-read cadence the quote is at `now` (0 within it); null when the time is unknown. */
export function minutesPastCadence(quoteAt: string | null | undefined, now: number): number | null {
  const t = Date.parse(String(quoteAt ?? ""));
  if (!Number.isFinite(t)) return null;
  return Math.max(0, (now - t) / 60000 - SHOW_RULE.cadenceMin);
}
