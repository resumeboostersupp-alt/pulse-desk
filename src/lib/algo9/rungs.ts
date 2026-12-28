// algo9 item 3 (register 2026-12-28-algo9-props-rungs-record): the rungs of a player's ladder the price did not pick. The
// Props board keeps the one contract priced nearest even money, so every stored Props row was chosen by the price, and no
// test on those rows can say how good our chance is where the price did not choose. Each daily row also keeps our chance
// and the quote for the neighbouring rungs, from the quotes the board's read already holds. Which contract is shown,
// written or judged does not change. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { rungParams as R } from "./params.ts";

/** One contract as listed: a missing or one-sided quote stays as it is, so the quote never decides what is kept. */
export type Listed = { threshold: number; bid: number | null; ask: number | null; ticker: string };
/** [threshold, our chance, bid, ask], and the contract's name when it is not the row's own with another last part. */
export type Rung = [threshold: number, ours: number, bid: number | null, ask: number | null, ticker?: string];

const nearest = (average: number) => (a: { threshold: number }, b: { threshold: number }) => Math.abs(a.threshold - average) - Math.abs(b.threshold - average) || a.threshold - b.threshold;
const price = (x: number | null) => (x == null ? null : Math.round(x * 1e4) / 1e4);

export function rungsOf(listed: readonly Listed[], own: { ticker: string; games: number; average: number | null }, chance: (threshold: number) => number | null): Rung[] | null {
  if (own.average == null || own.games < R.minGames) return null;
  const stem = own.ticker.slice(0, own.ticker.lastIndexOf("-") + 1);
  const picked = [...listed].sort(nearest(own.average)).slice(0, R.max).sort((a, b) => a.threshold - b.threshold);
  const out = picked.flatMap((l): Rung[] => {
    const p = chance(l.threshold);
    return p == null ? [] : [[l.threshold, Math.round(p * 1e4) / 1e4, price(l.bid), price(l.ask), ...(l.ticker === `${stem}${l.threshold}` ? [] : [l.ticker])] as Rung];
  });
  return out.length ? out : null;
}

/** The one rung a later test may use: nearest his average of past games, ties to the lower. It reads no price. */
export const fairRung = (rungs: readonly Rung[], average: number): Rung | null => [...rungs].sort((a, b) => nearest(average)({ threshold: a[0] }, { threshold: b[0] }))[0] ?? null;

type Row = { rungs?: Rung[] | null };
/** The board as a browser gets it: without the field. */
export function withoutRungs<B extends { games: Array<{ rows: Row[] }> }>(board: B): B {
  return { ...board, games: board.games.map((g) => ({ ...g, rows: g.rows.map(({ rungs: _rungs, ...row }) => row) })) };
}
/** What a ledger row stores. */
export const rungFields = (row: Row) => ({ rungs: row.rungs ?? null, rungsV: R.version });
