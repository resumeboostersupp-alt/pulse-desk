// kpm156, part 1: from every stored question to the BUYs a visitor sees, with a count at each gate, for each board and
// each kind of BUY. It holds no rule of its own: each gate asks the function that makes the verdict (bet-verdict.ts,
// bets6.ts), so a count can never say something the board does not do. No ending of any bet is read. Pure.
import { feePerShare, type RecordCell } from "../bet-value.ts";
import { cellFor, crossEdge, fairEdge, historyEdge, marketFlags, VERDICT_RULE, type AnyEdgeKind, type Edge, type FairRef, type VerdictMarket, type VerdictOther } from "../bet-verdict.ts";
import type { ShownVerdict } from "../bets6.ts";
import { crossGap, isOpen, subjectOf, type BoardBet, type OtherSide } from "../bets-board.ts";
import { rungOf } from "../bets.ts";
import { refStands } from "../game-start.ts";
import { ageGroup } from "../kpm151/count.ts";

export type Board = "kalshi" | "polymarket" | "both";
export const BOARDS: readonly Board[] = ["kalshi", "polymarket", "both"];
export type Gate = { gate: string; n: number };
/** `closest`: over the questions that reached the price gate, what the best of them has left after fees, in dollars; negative is a loss. `needs`: what the rule asks for. */
export type KindFunnel = { kind: AnyEdgeKind; gates: Gate[]; closest: number | null; needs: number };
export type BoardFunnel = {
  board: Board;
  /** Outcomes stored for this board; still open; open with a price one could pay now (two-sided, read in the last 45 minutes, not about to close). */
  stored: number;
  open: number;
  payable: number;
  /** Why the open ones without such a price have none. */
  notPayable: Record<string, number>;
  /** Age of the price of every open one, by exchange (both sides, on the Both board). */
  priceAge: Record<string, Record<string, number>>;
  newest: Record<string, string | null>;
  /** Outside chances by family, and how old each chance and the price beside it are. */
  chances: Record<string, number>;
  chanceAge: Record<string, number>;
  /** Of those, the chance and the price were read within an hour of each other. */
  together: number;
  kinds: KindFunnel[];
  buys: number;
};

export type FunnelDeps = {
  other: (r: BoardBet) => OtherSide | null;
  /** Whether the rule check calls the two listings one bet (pair-check.ts). */
  oneBet: (r: BoardBet) => boolean;
  ref: (key: string) => FairRef | null;
  cells: readonly RecordCell[];
  ladders: ReadonlyMap<string, Edge>;
  /** What a visitor sees. */
  shown: ReadonlyMap<string, ShownVerdict>;
  /** The outcomes one of our own forecasts speaks for, once a forecast has passed its test after fees; null while none has. */
  own: ReadonlySet<string> | null;
};

const add = (o: Record<string, number>, k: string) => void (o[k] = (o[k] ?? 0) + 1);
const minutes = (at: string | null | undefined, now: number): number | null => {
  const t = Date.parse(at ?? "");
  return Number.isFinite(t) ? Math.max(0, (now - t) / 60_000) : null;
};
const why = (veto: string): string => (/^quote \d|^quote time/.test(veto) ? "price over 45 minutes old" : /^closes in|past its close/.test(veto) ? "closing within 10 minutes" : /^no quote/.test(veto) ? "no price on either side" : "a price on one side only");
const most = (a: number | null, b: number | null): number | null => (b == null ? a : a == null ? b : Math.max(a, b));

export function funnelOf(board: Board, all: readonly BoardBet[], d: FunnelDeps, now: number): BoardFunnel {
  const rows = all.filter((r) => (board === "both" ? r.venue === "kalshi" && d.other(r) != null : r.venue === board));
  const f: BoardFunnel = { board, stored: rows.length, open: 0, payable: 0, notPayable: {}, priceAge: {}, newest: {}, chances: {}, chanceAge: {}, together: 0, kinds: [], buys: 0 };
  const n = { matched: 0, bothFresh: 0, pays: 0, oneBet: 0, cross: 0, cell: 0, cheap: 0, history: 0, chance: 0, chanceYoung: 0, chancePrice: 0, clears: 0, fair: 0, rung: 0, ladder: 0, ladderShown: 0, ownRows: 0, ownPrice: 0, own: 0 };
  let [nearCross, nearFair, nearHistory]: Array<number | null> = [null, null, null];
  const rungs = new Map<string, number>();
  const seen = (venue: string, at: string | null) => {
    add((f.priceAge[venue] ??= {}), ageGroup(minutes(at, now)));
    if (at && !(f.newest[venue] && Date.parse(f.newest[venue]!) >= Date.parse(at))) f.newest[venue] = at;
  };
  for (const r of rows) {
    if (!isOpen(r, now)) continue;
    f.open++;
    const key = `${r.venue}|${r.id}`, m = r as VerdictMarket, there = d.other(r), said = d.shown.get(key), buy = said && said.call !== "NO BET" ? said.kind : null;
    seen(r.venue, r.seenAt);
    if (board === "both" && there) seen(there.venue, there.seenAt);
    const veto = marketFlags(m, now).veto;
    if (veto) add(f.notPayable, why(veto));
    else f.payable++;
    if (buy) f.buys++;
    // Both sides across the two exchanges.
    if (there) {
      n.matched++;
      const t = minutes(there.seenAt, now), two = there.bid != null && there.ask != null && there.bid > 0 && there.ask < 1;
      if (!veto && two && t != null && t <= VERDICT_RULE.maxQuoteAgeMin) {
        n.bothFresh++;
        const left = crossGap(r, there).afterFees, pays = crossEdge(m, there as VerdictOther, now);
        // A gap the rule itself throws out (a dead book, two different bets) is no near miss.
        if (pays || (left != null && left < VERDICT_RULE.crossMin)) nearCross = most(nearCross, left);
        if (pays) {
          n.pays++;
          if (d.oneBet(r)) n.oneBet++;
        }
      }
      if (buy === "cross") n.cross++;
    }
    // What bets at this price did before.
    if (!veto && m.ask! - m.bid! <= VERDICT_RULE.maxSpread + 1e-9) {
      const subject = subjectOf(r.category, r.event), sides = (["yes", "no"] as const).map((side) => ({ side, cell: cellFor(d.cells, r.venue, subject, side === "yes" ? r.price! : 1 - r.price!) })).filter((x) => x.cell);
      if (sides.length) n.cell++;
      for (const { side, cell } of sides) {
        const price = side === "yes" ? m.ask! : 1 - m.bid!;
        nearHistory = most(nearHistory, cell!.cell.won - price - feePerShare(r.venue, price, r.feeRate));
      }
      if (historyEdge(m, d.cells)) n.cheap++;
    }
    if (buy === "history") n.history++;
    // An outside chance.
    const ref = d.ref(key);
    if (ref) {
      n.chance++;
      add(f.chances, ref.family);
      const src = minutes(ref.asOf, now), made = minutes(ref.at, now), price = minutes(r.seenAt, now);
      add(f.chanceAge, ageGroup(src));
      if (src != null && price != null && Math.abs(src - price) <= 60) f.together++;
      if (made != null && made <= VERDICT_RULE.refMaxAgeMin && (src == null || src <= VERDICT_RULE.sourceMaxHours * 60) && refStands({ family: ref.family, venue: r.venue, id: r.id, startsAt: ref.startsAt }, now)) {
        n.chanceYoung++;
        if (!veto) {
          n.chancePrice++;
          const yes = m.ask!, no = 1 - m.bid!;
          nearFair = most(nearFair, Math.max(ref.low - yes - feePerShare(r.venue, yes, r.feeRate), 1 - ref.high - no - feePerShare(r.venue, no, r.feeRate)));
          if (fairEdge(m, ref, now)) n.clears++;
        }
      }
    }
    if (buy === "fair") n.fair++;
    // Two levels of one question.
    const rung = veto ? null : rungOf(r.outcome ?? "");
    if (rung) {
      const k = `${r.venue}|${r.eventId}|${rung.kind}|${rung.shape}`;
      rungs.set(k, (rungs.get(k) ?? 0) + 1);
    }
    if (d.ladders.has(key)) n.ladder++;
    if (buy === "ladder") n.ladderShown++;
    // Our own forecasts.
    if (d.own?.has(r.id)) {
      n.ownRows++;
      if (!veto) n.ownPrice++;
    }
    if (buy === "own") n.own++;
  }
  for (const k of rungs.values()) if (k > 1) n.rung += k;
  const g = (...xs: Array<[string, number]>): Gate[] => xs.map(([gate, x]) => ({ gate, n: x }));
  f.kinds = [
    { kind: "cross", closest: nearCross, needs: VERDICT_RULE.crossMin, gates: g(["listed on both exchanges", n.matched], ["both prices read in the last 45 minutes", n.bothFresh], ["both sides cost under $1 after fees", n.pays], ["the rule check calls them one bet", n.oneBet], ["shown as a BUY ($25 would fill)", n.cross]) },
    { kind: "fair", closest: nearFair, needs: 0.02, gates: g(["has an outside chance", n.chance], ["the chance is young enough and stands", n.chanceYoung], ["has a price one could pay now", n.chancePrice], ["beats that price by 2¢ after the fee, at the careful end", n.clears], ["shown as a BUY ($25 would fill)", n.fair]) },
    { kind: "history", closest: nearHistory, needs: VERDICT_RULE.historyMin, gates: g(["has a price one could pay now", f.payable], ["there is a past record at this price", n.cell], ["that record beats the price by 2¢ after the fee", n.cheap], ["shown as a BUY (its study must have passed)", n.history]) },
    { kind: "ladder", closest: null, needs: VERDICT_RULE.crossMin, gates: g(["has a price one could pay now", f.payable], ["one of several levels of one question", n.rung], ["an easier level costs less than a harder one, after fees", n.ladder], ["shown as a BUY ($25 would fill)", n.ladderShown]) },
    { kind: "own", closest: null, needs: 0.02, gates: g(["has a forecast of ours whose test after fees has passed", n.ownRows], ["has a price one could pay now", n.ownPrice], ["shown as a BUY", n.own]) },
  ];
  return f;
}

const NAME: Record<Board, string> = { kalshi: "Kalshi", polymarket: "Polymarket", both: "both exchanges" };
const c1 = (x: number) => `${(Math.abs(x) * 100).toFixed(1)}¢`;
const n0 = (x: number) => x.toLocaleString("en-US");
const at = (f: BoardFunnel, kind: AnyEdgeKind, i: number) => f.kinds.find((k) => k.kind === kind)!.gates[i].n;
const clock = (iso: string) => `${new Date(iso).toISOString().slice(11, 16)} UTC`;

/** The line under an empty board: why, with the counts. Null when it has a BUY. It names what stopped it, and promises nothing. */
export function emptyLine(f: BoardFunnel, now: number): string | null {
  if (f.buys) return null;
  const cross = f.kinds.find((k) => k.kind === "cross")!, fair = f.kinds.find((k) => k.kind === "fair")!;
  const late = Object.entries(f.newest).filter(([, t]) => t && (minutes(t, now) ?? 0) > VERDICT_RULE.maxQuoteAgeMin).map(([v, t]) => `${NAME[v as Board]}'s newest price is from ${clock(t!)}`);
  const pair = (): string => {
    if (!at(f, "cross", 1)) return "";
    if (at(f, "cross", 2) && !at(f, "cross", 3)) return `${n0(at(f, "cross", 2))} ${at(f, "cross", 2) === 1 ? "adds" : "add"} up to under $1 after fees, but the two rules are not the same bet`;
    if (at(f, "cross", 3)) return `${n0(at(f, "cross", 3))} ${at(f, "cross", 3) === 1 ? "adds" : "add"} up to under $1 after fees, but too little is on offer to fill $25`;
    if (cross.closest == null) return "none has a price for both sides";
    return cross.closest < 0 ? `the cheapest costs ${c1(cross.closest)} more than the $1 it pays, after fees` : `the best leaves ${c1(cross.closest)} after fees, under the 0.5¢ our rule asks for`;
  };
  if (f.board === "both") {
    const said = pair();
    return `No BUY right now. Of ${n0(f.open)} ${f.open === 1 ? "question" : "questions"} on both exchanges, ${n0(at(f, "cross", 1))} ${at(f, "cross", 1) === 1 ? "has" : "have"} two prices from the last 45 minutes${said ? `; ${said}` : ""}.${late.length ? ` ${late.join("; ")}.` : ""}`;
  }
  const parts: string[] = [];
  const priced = at(f, "fair", 2);
  parts.push(priced === 0 ? "none of those has an outside chance to set against its price" : at(f, "fair", 3) === 0 ? `${n0(priced)} of those ${priced === 1 ? "has" : "have"} an outside chance, and none beats its price by 2¢ after the fee${fair.closest != null && fair.closest > 0 ? ` (the best has ${c1(fair.closest)} left)` : ""}` : `${n0(at(f, "fair", 3))} of those ${at(f, "fair", 3) === 1 ? "beats its" : "beat their"} price on an outside chance, but too little is on offer or another reading disagrees`);
  if (at(f, "cross", 1)) parts.push(`of ${n0(at(f, "cross", 1))} also priced on the other exchange, ${pair()}`);
  const cheap = at(f, "history", 2);
  return `No BUY right now. ${n0(f.payable)} of ${n0(f.open)} open outcomes here have a price from the last 45 minutes that one could pay. ${parts.join("; ").replace(/^./, (x) => x.toUpperCase())}.${cheap ? ` ${n0(cheap)} ${cheap === 1 ? "looks" : "look"} cheap on past results, but that rule has not passed its study, so it makes no BUY.` : ""}${late.length ? ` ${late.join("; ")}.` : ""}`;
}
