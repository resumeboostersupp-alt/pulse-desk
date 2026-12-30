// sig23: the arithmetic of "follow the page" against holding the same names and against cash (register
// 2026-12-29-sig23-*-page-reading-record). Pure. Rows are recorded days in order; the reading in row k is acted on at
// the close of row k+1, so it earns from there to the close of row k+2. The close a reading was made on is never a
// price paid. One figure a day, every name with the same share of the money.
import { nwSe } from "../squeeze.ts";

/** One name on one recorded day: the page's verdict code (1 or 2 is BUY, -1 a Sell signal, null no reading), its close, and
 *  for a currency the price at the end of the day (its close is from the start of it). */
export type Cell = { v: number | null; c: number; e?: number };
export type Day = { day: string; cells: ReadonlyMap<string, Cell> };
export type Options = {
  main: ReadonlySet<string>;
  cost: (id: string) => number;
  /** What cash earns between two rows, as a fraction (0 where a price change is already the gain over cash). */
  cash: (from: string, to: string) => number;
  /** The gain of one name between two rows; default, close over close. Null: not known, the name is out that day. */
  gain?: (id: string, k: number) => number | null;
  /** Act on the very close the reading was made on (flattering; described only). */
  sameClose?: boolean;
  noCosts?: boolean;
  /** Names whose close stopped are counted as a full loss. */
  stoppedLost?: boolean;
  /** Leave out one-day moves over this many times. */
  skipMoves?: number;
  lags: number;
};
export type Stat = { days: number; perDay: number; se: number | null; firstHalf: number; secondHalf: number };
export type Followed = { days: number; names: number; share: number; changes: number; costs: number; cash: Stat | null; hold: Stat | null; even: Stat | null; stopped: string[] };

export const isBuy = (x: Cell | undefined): boolean => x?.v === 1 || x?.v === 2;
const mean = (x: readonly number[]) => x.reduce((a, b) => a + b, 0) / x.length;

export function statOf(x: readonly number[], lags: number): Stat | null {
  if (x.length < 2) return null;
  const h = Math.floor(x.length / 2);
  return { days: x.length, perDay: mean(x), se: nwSe(x, lags), firstHalf: mean(x.slice(0, h)), secondHalf: mean(x.slice(h)) };
}

/** Names seen with a close whose close is missing from every one of the last 10 rows, with the row of their last close. */
export function stoppedNames(days: readonly Day[], ids: Iterable<string>): Map<string, number> {
  const out = new Map<string, number>();
  if (days.length < 11) return out;
  const tail = days.slice(-10);
  for (const id of ids) {
    if (tail.some((d) => d.cells.has(id))) continue;
    for (let k = days.length - 11; k >= 0; k--) if (days[k].cells.has(id)) {
      out.set(id, k);
      break;
    }
  }
  return out;
}

const gainOf = (days: readonly Day[], o: Options, id: string, k: number): number | null => {
  const a = days[k].cells.get(id), b = days[k + 1].cells.get(id);
  if (!a || !b) return null;
  if (o.gain) return o.gain(id, k);
  return b.c / a.c - 1;
};
const big = (r: number, times: number) => 1 + r > times || 1 + r < 1 / times;

export function follow(days: readonly Day[], o: Options): Followed {
  const seen = new Set<string>();
  for (const d of days) for (const id of d.cells.keys()) if (o.main.has(id)) seen.add(id);
  const stopped = stoppedNames(days, seen);
  const inAt = new Map<string, boolean>();
  type Row = { net: number; hold: number; cash: number };
  const out: Row[] = [];
  let held = 0, cells = 0, changes = 0, costs = 0;
  for (let k = o.sameClose ? 0 : 1; k + 1 < days.length; k++) {
    const cash = o.cash(days[k].day, days[k + 1].day);
    const read = days[o.sameClose ? k : k - 1];
    let net = 0, hold = 0, n = 0;
    for (const id of seen) {
      const was = inAt.get(id) ?? false;
      // The last close of a name that stopped: out at that close, half a round trip paid; or, in the harsh count, all lost.
      if (stopped.get(id) === k) {
        const now = isBuy(read.cells.get(id));
        const half = o.noCosts ? 0 : o.cost(id) / 2;
        if (o.stoppedLost) {
          n++;
          cells++;
          hold += -1;
          net += now ? -1 - (was ? 0 : half) : cash - (was ? half : 0);
          if (now) held++;
        } else if (was) {
          net -= half;
          changes++;
          costs += half;
        }
        inAt.set(id, false);
        continue;
      }
      const r = gainOf(days, o, id, k);
      if (r == null || (o.skipMoves && big(r, o.skipMoves))) continue;
      const now = isBuy(read.cells.get(id));
      n++;
      cells++;
      hold += r;
      net += now ? r : cash;
      if (now) held++;
      if (now !== was) {
        const half = o.noCosts ? 0 : o.cost(id) / 2;
        net -= half;
        costs += half;
        changes++;
      }
      inAt.set(id, now);
    }
    if (n) out.push({ net: net / n, hold: hold / n, cash });
  }
  const share = cells ? held / cells : 0;
  return {
    days: out.length,
    names: seen.size,
    share,
    changes,
    costs,
    cash: statOf(out.map((x) => x.net - x.cash), o.lags),
    hold: statOf(out.map((x) => x.net - x.hold), o.lags),
    even: statOf(out.map((x) => x.net - (share * x.hold + (1 - share) * x.cash)), o.lags),
    stopped: [...stopped.keys()].sort(),
  };
}

/** A new BUY held `hold` rows whatever the page says next, less its round trip, beside every name's average over as many rows. */
export function newBuys(days: readonly Day[], o: Options, hold: number): { buys: number; days: number; after: number | null; all: number | null } {
  const run = (id: string, k: number): number | null => {
    let f = 1;
    for (let j = k; j < k + hold; j++) {
      const r = gainOf(days, o, id, j);
      if (r == null) return null;
      f *= 1 + r;
    }
    return f - 1;
  };
  const per: number[] = [], all: number[] = [];
  let buys = 0;
  for (let k = 1; k + 1 + hold < days.length; k++) {
    const got: number[] = [], every: number[] = [];
    for (const id of o.main) {
      const r = run(id, k + 1);
      if (r == null) continue;
      every.push(r);
      const before = days[k - 1].cells.get(id);
      if (before && !isBuy(before) && isBuy(days[k].cells.get(id))) got.push(r - o.cost(id));
    }
    if (every.length) all.push(mean(every));
    if (got.length) {
      per.push(mean(got));
      buys += got.length;
    }
  }
  return { buys, days: per.length, after: per.length ? mean(per) : null, all: all.length ? mean(all) : null };
}

/** The day after the reader could act on a Sell signal: that day's names less every name, one figure a day. */
export function afterSell(days: readonly Day[], o: Options): Stat | null {
  const x: number[] = [];
  for (let k = 1; k + 1 < days.length; k++) {
    const s: number[] = [], all: number[] = [];
    for (const id of o.main) {
      const r = gainOf(days, o, id, k);
      if (r == null) continue;
      all.push(r);
      if (days[k - 1].cells.get(id)?.v === -1) s.push(r);
    }
    if (s.length) x.push(mean(s) - mean(all));
  }
  return statOf(x, o.lags);
}

/** Every one-day move over `times` times, either way. */
export function bigMoves(days: readonly Day[], o: Options, times: number): Array<{ id: string; day: string; times: number }> {
  const out: Array<{ id: string; day: string; times: number }> = [];
  for (let k = 0; k + 1 < days.length; k++) for (const id of days[k].cells.keys()) {
    const r = gainOf(days, o, id, k);
    if (r != null && big(r, times)) out.push({ id, day: days[k + 1].day, times: 1 + r });
  }
  return out;
}

/** Everything an entry says is reported. */
export function describe(days: readonly Day[], o: Options, more: { hold: number; bigMove: number; others: ReadonlySet<string> }) {
  const others = { ...o, main: more.others };
  return {
    rule: follow(days, o),
    beforeCosts: follow(days, { ...o, noCosts: true }),
    paidTheCloseReadOn: follow(days, { ...o, sameClose: true }),
    stoppedCountedLost: follow(days, { ...o, stoppedLost: true }),
    withoutBigMoves: follow(days, { ...o, skipMoves: more.bigMove }),
    newBuys: newBuys(days, o, more.hold),
    afterSell: afterSell(days, o),
    otherNames: more.others.size ? follow(days, others) : null,
    bigMoves: bigMoves(days, o, more.bigMove),
  };
}
