// Plain reading (2026-12-12; owner: "make all of our insights as easy to read as possible ... so a novice stock
// trader can understand it"). The owner decisions of the round, one line each, so any of them is a one-line change.
// Display only: nothing here changes a figure, a rule, a ranking, a test or a verdict.

/** "seven": every ledger state keeps its own phrase. "four": the brief's first set (the qualifier moves to the line under it). */
export const TRUST_SET: "seven" | "four" = "seven";
/** What a browser that never chose sees. */
export const DEFAULT_READING_MODE: "simple" | "detailed" = "simple";
/** The visible word for a market session. Test names and ids keep "session". */
export const DAY_WORD: "trading day" | "session" = "trading day";
/** Simple shows "Fri Dec 11"; Detailed and the hover keep the ISO date. */
export const SIMPLE_DATES: "short" | "iso" = "short";
/** Research statistics (t, p, named corrections) in Simple: false keeps them in Detailed only. */
export const STATS_IN_SIMPLE = false;
/** What a card says where it holds no usual level to compare with. Never a guessed threshold. */
export const NO_YARDSTICK = "no usual level stored";
/** Where the browser keeps the reader's choice. */
export const READING_KEY = "pulse-desk-reading";
