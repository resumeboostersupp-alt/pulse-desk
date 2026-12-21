// pipeline6 item 1 (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas"): the further-coin
// lists (scripts/build-more-coins.mjs, scripts/build-venue-coins.mjs) were rebuilt from one 24-hour read each, so a
// quiet weekend cut them: the 2026-12-20 Sunday run kept 21 of 33 Coinbase coins (-36%) and 42 of 71 venue coins
// (-41%), and coins people had opened would have vanished for a day's thin trading. Now a coin already on a list
// stays while its venue still trades it, whatever the day's volume. It leaves only when
//   - its venue marks it delisted (Coinbase's product status "delisted"), or
//   - it is missing from its venue's read (not traded, not priced) on MAX_MISSES rebuilds in a row (the rebuilds are
//     weekly, so four weeks), or
//   - a rule that does not depend on the day says it is not a further coin (it is on the board or an earlier list
//     now, a currency, a peg, a copy of another coin).
// New coins still need the volume bar to join. The count of reads each kept coin has been missing is kept in the
// generated file, so the next build carries it on. Pure.

export const MAX_MISSES = 4;

export type KeepInput<R> = {
  /** The list as committed (the previous build). */
  prev: readonly R[];
  /** Reads in a row each kept coin was missing from its venue (the previous build's count). */
  prevMisses: Readonly<Record<string, number>>;
  /** This read's coins that pass every rule, the volume bar included. */
  fresh: readonly R[];
  idOf: (r: R) => string;
  /** How this read sees a previous coin: still traded (with this read's row, for its newer volume), missing, delisted, or no longer a further coin (and why). */
  statusOf: (r: R) => { state: "traded"; row?: R } | { state: "missing" } | { state: "delisted" } | { state: "ruled out"; why: string };
  maxMisses?: number;
};

export type KeepResult<R> = {
  rows: R[];
  misses: Record<string, number>;
  /** Previous coins kept though this read alone would not list them. */
  kept: Array<{ id: string; why: string }>;
  dropped: Array<{ id: string; why: string }>;
  added: string[];
};

export function keepListed<R>(o: KeepInput<R>): KeepResult<R> {
  const max = o.maxMisses ?? MAX_MISSES;
  const fresh = new Map(o.fresh.map((r) => [o.idOf(r), r]));
  const prevIds = new Set(o.prev.map(o.idOf));
  const rows: R[] = [...o.fresh];
  const misses: Record<string, number> = {};
  const kept: KeepResult<R>["kept"] = [];
  const dropped: KeepResult<R>["dropped"] = [];
  for (const p of o.prev) {
    const id = o.idOf(p);
    if (fresh.has(id)) continue;
    const s = o.statusOf(p);
    if (s.state === "delisted") dropped.push({ id, why: "delisted by its venue" });
    else if (s.state === "ruled out") dropped.push({ id, why: s.why });
    else if (s.state === "traded") {
      rows.push(s.row ?? p);
      kept.push({ id, why: "still traded, under the volume bar this read" });
    } else {
      const n = (o.prevMisses[id] ?? 0) + 1;
      if (n >= max) dropped.push({ id, why: `missing from its venue's read ${n} rebuilds in a row` });
      else {
        rows.push(p);
        misses[id] = n;
        kept.push({ id, why: `missing from its venue's read (${n} of ${max} in a row)` });
      }
    }
  }
  return { rows, misses, kept, dropped, added: o.fresh.map(o.idOf).filter((id) => !prevIds.has(id)) };
}

/** The share a list shrank by (0 when it grew): the 2% rule the integrator commits a rebuild under. */
export const shrinkShare = (before: number, after: number): number => (before > 0 && after < before ? (before - after) / before : 0);
