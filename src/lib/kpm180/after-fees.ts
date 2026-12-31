// kpm180: the after-fee tests that count EVERY bet of a kind, not one card. They answer sooner than any card, and the fold "Bets
// without a card" of "When will we know?" (card42) left them out. Days and numbers needed come from the files their judges read.
// The words may name a count, a day and a number needed; no result can reach them. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { FORWARD as SCORE, BEFORE_FORWARD } from "../algo29/ids.ts";
import { bars, seqEntries } from "../algo11/params.ts";
import type { designOf } from "../bp7/sequential.ts";
import { FORWARD as COINS, RULE as COIN_RULE } from "../kpm158/ids.ts";
import { FORWARD as LINES, RULE as LINE_RULE } from "../kpm166/ids.ts";
import { dayWords } from "../kpm157/card.ts";
import { ownAnswer, standsAt, type Looks, type Standing } from "./own-answer.ts";

export type FeeId = "fees-weather" | "fees-props" | "fees-coins" | "fees-hockey-before" | "fees-hockey-during" | "fees-lines";
export type FeeTest = {
  id: FeeId; name: string; /** its register entry */ entry: string;
  /** what is bought on paper, in one sentence */ buys: string;
  /** bets that must be over, and days they must fall on, by the first day */ needs: number; days: number; firstDay: string;
  /** every day it is read on */ looks: readonly string[]; stands: (today: string, looks?: Looks) => Standing;
  /** what else a reader should know */ says: string;
};
type Seq = Parameters<typeof designOf>[0] & { sequential: { checkpoints: Array<{ date: string; rows?: number }>; minRows: number } };
const first = (e: Seq) => ({ needs: e.sequential.checkpoints[0].rows ?? e.sequential.minRows, firstDay: e.sequential.checkpoints[0].date, looks: e.sequential.checkpoints.map((c) => c.date) });
/** Judged once, on one day: nothing of it is recorded as a look. */
const once = (on: string) => (today: string): Standing => (today < on ? { is: "waiting", on, read: 0 } : { is: "over", on });
/** None of these tests has a rule that names a loss: they end as "passed" or "did not pass". */
const WIN = "This day can show that such bets win money. It cannot show that they lose money.", LATER = " That later look has almost no way to pass.";
const BUYS14 = "If it passes, our bet pages may call such bets a BUY.";
export const FEES_ABOUT = "Tests that say \"We count\" take in all bets of a kind. This is on paper only, with no real money. BUY is a word on our bet pages. It names no amount, and it is not the BET on a card.";

export const FEE_TESTS: readonly FeeTest[] = [
  { id: "fees-weather", name: "Temperatures", entry: seqEntries.feesWeather.id, buys: "We count every temperature bet on Kalshi that looks cheap to us, even after the fee.", ...first(seqEntries.feesWeather), days: bars.feesDays.Weather, stands: (t, l) => ownAnswer("weatherOwn", t, l), says: `${BUYS14} Kalshi decides which bets won. Kalshi uses one weather company, and our own chance uses other weather data.` },
  { id: "fees-props", name: "Football players", entry: seqEntries.feesProps.id, buys: "We count every bet on a football player's numbers that looks cheap to us, even after the fee.", ...first(seqEntries.feesProps), days: bars.feesDays.Props, stands: (t, l) => ownAnswer("propsOwn", t, l), says: BUYS14 },
  { id: "fees-coins", name: "Bitcoin and Ether at a set time", entry: COINS.id, buys: "We count every such bet that looks cheap to us, even after the fee.", ...first(COINS), days: COIN_RULE.minDays, stands: (t, l) => standsAt(COINS, t, l), says: BUYS14 },
  { id: "fees-hockey-before", name: "Hockey, before the game", entry: BEFORE_FORWARD.NHL, buys: "We count every hockey bet that looks cheap to us, even after the fee.", needs: 100, days: 20, firstDay: SCORE.NHL.judgeOn, looks: [SCORE.NHL.judgeOn], stands: once(SCORE.NHL.judgeOn), says: "" },
  { id: "fees-hockey-during", name: "Hockey, during the game", entry: SCORE.NHL.id, buys: "We count the same bets, made while the game is on. By then we know the score so far.", needs: 100, days: 20, firstDay: SCORE.NHL.judgeOn, looks: [SCORE.NHL.judgeOn], stands: once(SCORE.NHL.judgeOn), says: "" },
  { id: "fees-lines", name: "Who wins a game, by bookmakers' odds", entry: LINES.id, buys: "We count every bet that looks cheap next to the bookmakers' odds, even after the fee.", ...first(LINES), days: LINE_RULE.minDays, stands: (t, l) => standsAt(LINES, t, l), says: "" },
];

export type FeeCount = { cases: number; days: number };
export type FeeLine = { id: FeeId; name: string; day: string; on: string; text: string };
const num = (n: number) => n.toLocaleString("en-US");
/** `counts` null: no fresh count, and then only the day is said. */
export function feeLine(t: FeeTest, counts: Partial<Record<FeeId, FeeCount>> | null, today: string, looks?: Looks): FeeLine {
  const at = t.stands(today, looks), c = counts?.[t.id];
  const so = c ? (c.cases ? `${num(c.cases)} so far.` : "None so far.") : "We have no fresh count right now.";
  const later = at.is === "waiting" ? t.looks.find((d) => d > at.on) : undefined;
  const can = `${t.id === "fees-weather" ? `${WIN} ` : ""}${later ? `If it is not clear, we look again on ${dayWords(later)}.${t.id === "fees-weather" ? LATER : ""}` : "We do not look again after it."}`;
  const what = at.is === "passed" || at.is === "over" ? "The day has come. The answer is on the Tests page."
    : at.is === "late" ? `The day has come, but there is no answer yet. ${so}`
      : at.read > 0 ? `We have looked before, and it was not clear. ${so} ${can} ${t.says}`
        : `${so} It needs ${num(t.needs)} bets that have ended, on ${t.days} or more days. ${can} ${t.says}`;
  return { id: t.id, name: t.name, day: dayWords(at.on), on: at.on, text: `${t.buys} ${what}`.trim() };
}
