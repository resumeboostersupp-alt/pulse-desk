// sig24: which stocks a shown chance or list was tested on, and which it is shown for. In three places they are not the
// same stocks (research/sig24/audit.md, "What the pages should tell visitors"), and a page may not let a reader think
// they are. Every figure is read from the test's stored result or the rule's own constants (tested-on-facts.ts). Words
// only: nothing here changes a chance, a verdict or a list.
import { TESTED_FACTS as F } from "./tested-on-facts.ts";

export type TestedList = "big-move" | "squeeze" | "swing";
export type TestedOn = {
  list: TestedList;
  registerId: string;
  /** Whether the test covered the stocks the page shows, picked the way the page picks them. No list here may claim it. */
  sameGroup: false;
  /** For the card: two short sentences. */
  short: string;
  /** For behind "how this is made": the whole of it. */
  full: string;
};

/** The big-move record's last judging day, as registered (2026-12-08-explosive4-forward; tested-on.test.ts reads the entry). */
export const BIG_MOVE_JUDGED_BY = "2027-12-31";

const n = (x: number) => x.toLocaleString("en-US");
/** Stocks a tested day, to the nearest hundred. */
export const perDay = (stockDays: number, days: number) => Math.round(stockDays / days / 100) * 100;

const bigDay = n(perDay(F.big.stockDays, F.big.days));
const sqDay = n(perDay(F.squeeze.stockDays, F.squeeze.days));
const volFailed: boolean = (F.squeeze.sameSwings as string) !== "PASS ON HISTORY";
const dollars = `$${F.swing.minDollarVolume / 1e6} million`;
/** The Swing list's floor on company size; the test had none. */
const cap = `$${F.swing.listMinCap / 1e9} billion`;

/** `shown`: how many stocks the page's own list holds now, when the page has read it. */
export function testedOn(list: TestedList, shown: number | null = null): TestedOn {
  const picked = shown != null && shown > 0 ? `the ${n(shown)} stocks scored here` : "the stocks scored here";
  if (list === "big-move") return {
    list, sameGroup: false, registerId: F.big.registerId,
    short: `Tested on about ${bigDay} stocks a day, not on a picked list like this one. We do not yet know if the chance holds here.`,
    full: `This chance was tested on about ${bigDay} stocks a day. But ${picked} were picked first because they already look unusual, and we do not yet know if the chance holds for picked stocks. The live record will say, by ${BIG_MOVE_JUDGED_BY} at the latest. It is a chance of a big move up or down, not of a rise.`,
  };
  if (list === "squeeze") return {
    list, sameGroup: false, registerId: F.squeeze.registerId,
    short: `Tested on every eligible stock, about ${sqDay} a day, not on a picked list like this one. We do not yet know if the chance holds here.`,
    full: `The squeeze chances were tested on every eligible stock, about ${sqDay} a day. But ${picked} were picked first, and we do not yet know if the chances hold for them.${volFailed ? " Against stocks that swing as much, the likeliest squeezes did no better." : ""} The live record will say, by ${F.squeeze.judgedBy} at the latest.`,
  };
  return {
    list, sameGroup: false, registerId: F.swing.registerId,
    short: `The test took every stock with ${dollars} a day traded. This list takes only companies worth ${cap} or more.`,
    full: `The test looked at ${n(F.swing.stocks)} stocks and took every one with ${dollars} a day traded and a year of prices. This list takes companies worth ${cap} or more, on a three-month chart. The rules are the same; the group is not.`,
  };
}

/** What passed, for the fixed trust phrase of the stocks' big-move chance: names the group with the pass. */
export const BIG_MOVE_STOCKS_WHAT = "for the size of the move, not the direction, on all eligible stocks rather than a picked list";
