// card15: the switch for the days and shares of know.ts on the cards and on the Tests page. OFF until switched on.
import type { Sql } from "../db.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import { KNOW, KNOW_SWITCH_KEY, knowWords } from "./know.ts";

export const knowOn = async (sql: Sql): Promise<boolean> => (await readSwitch(sql, KNOW_SWITCH_KEY)).on;
export const setKnow = (sql: Sql, on: boolean) => setSwitch(sql, KNOW_SWITCH_KEY, on);
/** The switch and the words. No row of a card is read. */
export const knowStatus = async (sql: Sql) => ({ ok: true, ...(await readSwitch(sql, KNOW_SWITCH_KEY)), says: KNOW.map((k) => ({ kind: k.name, day: k.on, words: knowWords(k) })) });
