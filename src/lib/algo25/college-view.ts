// algo25 (2026-12-30): what the site says about its own view of men's college basketball: it has none that was tested, and
// no live test is running (register 2026-12-30-algo25-no-college-live-test, research/algo25/audit.md). Pure. Change these
// words on the day a test of that sport is registered, or when one is read.
import { isMensGame } from "../outside/college-hoops.ts";
import type { OutsideQuestion } from "../outside/types.ts";

export const COLLEGE_VIEW = {
  registerId: "2026-12-30-algo25-no-college-live-test",
  league: "NCAAMB",
  decided: "2026-12-30",
  text: "We have no tested view of men's college basketball. On December 30, 2026 we decided not to start a live test this season: the games left are too few to prove that a forecast of ours beats the price. No chance shown for these games is a forecast of ours.",
} as const;

/** The line under a league's heading on the Other sports tab, or null. */
export const leagueView = (code: string): string | null => (code === COLLEGE_VIEW.league ? COLLEGE_VIEW.text : null);

/** The same line on the page of a question about who wins one men's college game. */
export const questionView = (q: OutsideQuestion): string[] => (isMensGame(q) ? [COLLEGE_VIEW.text] : []);
