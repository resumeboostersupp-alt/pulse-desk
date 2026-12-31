// Written by scripts/sent5-count.mjs. Register: 2026-12-31-sent5-surveys-flows-and-uncounted-lines. To 2022-12-31; no price after a reading.
import type { Counted } from "../sent4/count.ts";
export const sent5Count: { registerId: string; countedOn: string; rows: Counted[]; forward: Partial<Record<"survey" | "positions", { needed: number; aYear: number; years: number; open: boolean }>> } = {
 "registerId": "2026-12-31-sent5-surveys-flows-and-uncounted-lines",
 "countedOn": "2026-12-31",
 "rows": [
  {
   "market": "survey-stocks",
   "kind": "survey",
   "weeks": 91,
   "first": "2015-06-30",
   "last": "2022-12-31",
   "share": 4.9,
   "low": 0,
   "high": 29.4,
   "earlier": 20.9,
   "later": 5.5,
   "corr28": 0.14,
   "unusual": 29,
   "unusualAfterMove": 21,
   "spellsYear": 3.9,
   "moveSd": 4.8
  }
 ],
 "forward": {
  "survey": {
   "needed": 46,
   "aYear": 3.9,
   "years": 11.8,
   "open": false
  }
 }
};
