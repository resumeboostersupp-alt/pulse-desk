// Written by scripts/sent5-count.mjs. Register: 2026-12-31-sent5-surveys-flows-and-uncounted-lines. To 2022-12-31; no price after a reading.
import type { Counted } from "../sent4/count.ts";
export const sent5Count: { registerId: string; countedOn: string; rows: Counted[]; forward: Partial<Record<"survey" | "positions", { needed: number; aYear: number; years: number; open: boolean }>> } = {
 "registerId": "2026-12-31-sent5-surveys-flows-and-uncounted-lines",
 "countedOn": "2027-01-01",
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
  },
  {
   "market": "bonds",
   "kind": "positions",
   "weeks": 760,
   "first": "2008-06-10",
   "last": "2022-12-27",
   "share": 3.2,
   "low": 0.4,
   "high": 18.1,
   "earlier": 2.4,
   "later": 5.7,
   "corr28": -0.16,
   "unusual": 331,
   "unusualAfterMove": 135,
   "spellsYear": 1.6,
   "moveSd": 1.8
  },
  {
   "market": "dollar",
   "kind": "positions",
   "weeks": 760,
   "first": "2008-06-10",
   "last": "2022-12-27",
   "share": 21.4,
   "low": 9.6,
   "high": 40.5,
   "earlier": 33.8,
   "later": 19.5,
   "corr28": 0.08,
   "unusual": 170,
   "unusualAfterMove": 86,
   "spellsYear": 1.9,
   "moveSd": 2.2
  },
  {
   "market": "bitcoin-funds",
   "kind": "positions",
   "weeks": 143,
   "first": "2020-04-07",
   "last": "2022-12-27",
   "share": null,
   "low": null,
   "high": null,
   "earlier": null,
   "later": null,
   "corr28": null,
   "unusual": 67,
   "unusualAfterMove": 23,
   "spellsYear": 1.5,
   "moveSd": 22.3
  },
  {
   "market": "ether-funds",
   "kind": "positions",
   "weeks": 0,
   "first": "",
   "last": "",
   "share": null,
   "low": null,
   "high": null,
   "earlier": null,
   "later": null,
   "corr28": null,
   "unusual": 0,
   "unusualAfterMove": 0,
   "spellsYear": 0,
   "moveSd": 0
  }
 ],
 "forward": {
  "survey": {
   "needed": 46,
   "aYear": 3.9,
   "years": 11.8,
   "open": false
  },
  "positions": {
   "needed": 8,
   "aYear": 5,
   "years": 1.6,
   "open": false
  }
 }
};
