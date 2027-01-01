// kpm193: names, parts and days of 2027-01-01-kpm193-own-chance-share-real, as registered. A change of any is a new entry. Pure.
import type { Sort } from "../audit34/held.ts";
export const SHARE_ID = "2027-01-01-kpm193-own-chance-share-real";
export const SWITCH = "kpm193-share-real-switch";
export const KEEP = { fromDay: "2027-01-02", /** only chances this many minutes old: the first price after them is then final */ settledMin: 60, backHours: 12, mostRows: 300_000 } as const;
export type Part = { part: string; on: string; /** the last day of its rows */ through: string; sort: Sort; /** how an ending is known */ ends: "ledger" | "results" | "score" };
export const PARTS: readonly Part[] = [
  { part: "weather-board", on: "2028-01-10", through: "2027-12-31", sort: "weather", ends: "ledger" },
  { part: "weather-morning", on: "2028-01-10", through: "2027-12-31", sort: "weather", ends: "ledger" },
  { part: "weather-evening", on: "2028-01-10", through: "2027-12-31", sort: "weather", ends: "results" },
  { part: "weather-evening-twc", on: "2028-01-10", through: "2027-12-31", sort: "weather", ends: "results" },
  { part: "coins", on: "2028-01-10", through: "2027-12-31", sort: "coins", ends: "results" },
  { part: "props", on: "2028-02-18", through: "2028-02-14", sort: "props", ends: "ledger" },
  { part: "hockey", on: "2028-07-10", through: "2027-04-20", sort: "sports", ends: "score" },
  { part: "nba", on: "2028-07-10", through: "2027-06-20", sort: "sports", ends: "score" },
];
