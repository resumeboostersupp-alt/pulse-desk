// weak1 (W2, 2026-12-23): bets14's bet-stance trade with only its entry delay changed (register
// 2026-12-23-weak1-stance-fast-entry-history and -forward). Entry: the first two-sided bet_ticks quote within 60
// minutes of T. Exit: the first two-sided tick or daily mark 24 to 48 hours after entry, else settlement. bet_snaps are
// not used at either leg (kept 30 hours only, so a later scorer would see a different set). Units, fees, cells'
// statistics, halves, placebo and bar are bets14's own functions. Pure; no order of any kind exists here.
import { feeAt } from "../outside-ledger.ts";
import { firstQuote, scoreCell, type CellScore, type Leg, type Quote, type Trade, type Unit } from "../bets14/stance-edge.ts";

const H = 3_600_000;
export const FAST_IDS = { history: "2026-12-23-weak1-stance-fast-entry-history", forward: "2026-12-23-weak1-stance-fast-entry-forward" } as const;
export const FAST = {
  entryWithinMs: 60 * 60_000,
  holdMs: 24 * H,
  exitWithinMs: 48 * H,
  /** bets14's own history cut (its registration time). */
  historyBefore: Date.parse("2026-12-23T00:10:00Z"),
  forwardFrom: Date.parse("2026-12-24T00:00:00Z"),
  forwardLastT: Date.parse("2027-06-27T00:00:00Z"),
  judgeOn: Date.parse("2027-06-30T00:00:00Z"),
} as const;

export type FastDropped = "no tick within 60 min" | "no exit" | "exit not due";
export type FastCell = Omit<CellScore, "cell"> & { cell: "K1h" | "P1h"; entryDelayMinutesP90: number | null };
export type FastScored = { cells: FastCell[]; units: number; dropped: Record<FastDropped, number>; keptShare: number | null; stories: number };

/** The trade of one unit under the fast rule, or why there is none. `quotes` sorted by time (any source). */
export function fastTradeOf(u: Unit, quotes: readonly Quote[], result: boolean | null, now: number): { trade: Trade } | { dropped: FastDropped } {
  const entry = firstQuote(quotes.filter((q) => q.from === "tick"), u.known, u.known + FAST.entryWithinMs);
  if (!entry) return { dropped: u.known + FAST.entryWithinMs > now ? "exit not due" : "no tick within 60 min" };
  const bid = entry.bid as number;
  const ask = entry.ask as number;
  const exit = firstQuote(quotes.filter((q) => q.from !== "snap"), entry.at + FAST.holdMs, entry.at + FAST.exitWithinMs);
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
    return { dropped: entry.at + FAST.exitWithinMs > now ? "exit not due" : "no exit" };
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

const p90 = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor(0.9 * (s.length - 1)))] * 10) / 10;
};

/** Every unit's fast trade, then both cells with bets14's statistics (renamed K1h and P1h). */
export function scoreFast(units: readonly Unit[], quotesOf: (venue: string, outcome: string) => readonly Quote[], resultOf: (venue: string, outcome: string) => boolean | null, now: number, stories: number, opts: { draws?: number; seed?: number } = {}): FastScored {
  const dropped: Record<FastDropped, number> = { "no tick within 60 min": 0, "no exit": 0, "exit not due": 0 };
  const trades: Trade[] = [];
  for (const u of units) {
    const r = fastTradeOf(u, quotesOf(u.venue, u.outcome), resultOf(u.venue, u.outcome), now);
    if ("trade" in r) trades.push(r.trade);
    else dropped[r.dropped]++;
  }
  const cell = (name: "K1h" | "P1h", venue: string): FastCell => {
    const ts = trades.filter((t) => t.unit.venue === venue);
    const s = scoreCell(name === "K1h" ? "K24" : "P24", ts, opts);
    return { ...s, cell: name, entryDelayMinutesP90: p90(ts.map((t) => (t.entryAt - t.unit.known) / 60_000)) };
  };
  return { cells: [cell("K1h", "kalshi"), cell("P1h", "polymarket")], units: units.length, dropped, keptShare: units.length ? Math.round((trades.length / units.length) * 10_000) / 10_000 : null, stories };
}
