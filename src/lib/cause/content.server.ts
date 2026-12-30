// cause5: what the results said on a stock's newest big results days, from the study's own list. No store read, no request.
import { DAY0 } from "../rise/beside-words.ts";
import { CONTENT_DAYS } from "./content-days.ts";
import type { SaidDay } from "./content-words.ts";

export const SHOWN = 4;
let kept: Map<string, string> | null = null;
/** Newest first, four at most. Empty when none of the stock's results days moved it 15%, or nothing of them is held. */
export function resultsSaid(symbol: string): SaidDay[] {
  kept ??= new Map(CONTENT_DAYS.split("\n").map((l) => { const at = l.indexOf(":"); return [l.slice(0, at), l.slice(at + 1)]; }));
  const rows = kept.get(symbol)?.split(",") ?? [];
  return rows.slice(-SHOWN).reverse().map((z) => ({ day: new Date(Date.parse(DAY0) + parseInt(z.slice(0, 3), 36) * 86_400_000).toISOString().slice(0, 10), up: z[3] === "+", said: z.slice(4) }));
}
