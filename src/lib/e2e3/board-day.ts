// e2e3 (e2e2's ranked item 1): the board's day is New York's date, not the UTC date. From 7 pm New York in winter (8 pm
// in summer) the UTC date is already tomorrow's, so the board, its scoreboard's days left and the alerts were labelled
// a day ahead, while buying windows and the scan count New York's sessions. Pure.
import { newYorkNow } from "../nyse-calendar.ts";

export function boardDayOf(ms: number): string {
  return newYorkNow(ms).day;
}
