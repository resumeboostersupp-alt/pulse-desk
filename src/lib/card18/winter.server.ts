// card18: the switch for the words and the picture of winter.ts on the bet cards. OFF until switched on. It changes no amount and no row.
import type { Sql } from "../db.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import { practiceSeasons } from "./season-results.ts";
import { SEASONS_ID, togetherWords, WINTER_LABEL, WINTER_SWITCH_KEY, winterWords } from "./winter.ts";

export const winterOn = async (sql: Sql): Promise<boolean> => (await readSwitch(sql, WINTER_SWITCH_KEY)).on;
export const setWinter = (sql: Sql, on: boolean) => setSwitch(sql, WINTER_SWITCH_KEY, on);
/** The switch and the words. No row of a card is read. */
export const winterStatus = async (sql: Sql) => ({
  ok: true, ...(await readSwitch(sql, WINTER_SWITCH_KEY)), register: SEASONS_ID, label: WINTER_LABEL,
  says: { ...Object.fromEntries(["nhl-spread-before", "coin-day", "wx-high", "nba-winner", "line-winner"].map((k) => [k, winterWords(k)])), together: togetherWords([{ kind: "coin-day" }, { kind: "nba-winner" }]) },
  limitsTried: practiceSeasons.limitsTried, limitsThatPassed: practiceSeasons.limitsThatPassed, note: "Words and one small picture. No amount on any card is changed.",
});
