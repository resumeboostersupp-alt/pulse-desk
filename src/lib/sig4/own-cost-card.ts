// sig4 (register 2026-12-24-sig3-own-cost-reread, descriptive): the Best buys report card's figures re-read at the site's
// own cost line, kept on the card beside the registered ones and shown only where the registered figure is shown
// (RECORD_SHOW_MIN graded sessions). Decides nothing. Pure.
import { reread } from "../sig3/own-cost.ts";

export type OwnCostCell = { sessions: number; under10: number; recorded: number | null; ownCost: number | null };
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r6 = (x: number | null) => (x == null ? null : Math.round(x * 1e6) / 1e6);

/**
 * One horizon: the mean of per-session means as the card's own cell counts it (sessions with a labelled name), once at
 * the record's costs and once at the site's line. `closes`: each name's close on its recorded session.
 */
export function ownCostCell(rows: ReadonlyArray<{ names: ReadonlyArray<readonly [string, number]>; closes: ReadonlyMap<string, number> }>): OwnCostCell {
  const rec: number[] = [];
  const own: number[] = [];
  let under10 = 0;
  for (const r of rows) {
    const x = reread(r.names, r.closes);
    if (!x.n || x.recorded == null || x.ownCost == null) continue;
    rec.push(x.recorded);
    own.push(x.ownCost);
    under10 += x.under10;
  }
  return { sessions: rec.length, under10, recorded: r6(mean(rec)), ownCost: r6(mean(own)) };
}

const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`;

/** The card's line, or null while no horizon has RECORD_SHOW_MIN graded sessions (the registered figures' own gate). */
export function ownCostLine(cells: Partial<Record<number, OwnCostCell>> | null | undefined, showMin: number): string | null {
  if (!cells) return null;
  const parts = Object.entries(cells)
    .filter((e): e is [string, OwnCostCell] => !!e[1] && e[1].sessions >= showMin && e[1].ownCost != null)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([h, c]) => `${h} sessions ${pct(c.ownCost!)} a name`);
  if (!parts.length) return null;
  return `At the site's own trading costs (2% a round trip under $5, 1% from $5 to $10, 0.5% above, where the figures above charge 1% under $5 and 0.5% otherwise): ${parts.join(", ")}. Shown for reading only; the registered figures are judged.`;
}
