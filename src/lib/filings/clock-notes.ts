// One plain line for each test whose filing times were read 4 to 5 hours late (earn3; register
// 2026-12-30-earn3-filing-clock-correction). No verdict or figure is changed by it. Pure.
export const CORRECTION_ID = "2026-12-30-earn3-filing-clock-correction";
export const AGAIN_ID = "2026-12-30-earn3-company-news-right-clock";

const LATE = "The site read the SEC's clock 4 to 5 hours late here, so a paper filed in the middle of the day counted from the next trading day. It never counted early.";
/** Judged on the late times. */
export const JUDGED: readonly string[] = [
  "2026-12-19-learn1-wl-challenger-a2-history", "2026-12-19-learn2-a2-rerun-fixed-export", "2026-12-20-learn3-event-family", "2026-12-20-learn3-combined-score",
  "2026-12-21-learn6-signal-inputs-challenger", "2026-12-21-learn7-quality-value-challenger", "2026-12-21-learn8-edge-scan", "2026-12-22-ratings5-edge-family",
  "2026-12-30-rise2-events-at-rises-first-look",
];
export const WAVES_AGAIN_ID = "2026-12-30-earn3-sector-waves-right-clock";
/** Judged on the late times and run once more with the right ones (earn4): the test that did it, and what it found. */
const SAME = "Its answer stands as it was given. Run once more with the right times, the answer is the same:";
export const AGAIN: Readonly<Record<string, { by: string; said: string }>> = {
  "2026-12-30-rise3-after-results": { by: AGAIN_ID, said: "results are no reason to buy or sell." },
  "2026-12-30-rise4-after-company-news": { by: AGAIN_ID, said: "none of the seven kinds of news is a reason to buy or sell." },
  "2026-12-30-rise5-sector-waves": { by: WAVES_AGAIN_ID, said: "the others move the same day, and nothing is left by the next open." },
};
/** The test that asked the same question again on the right times, or null. */
export const askedAgain = (id: string): string | null => (Object.hasOwn(AGAIN, id) ? AGAIN[id].by : null);
/** Still running, by the late reading they were written down with. */
export const RUNNING: readonly string[] = [
  "2026-12-14-smalldeals-forward", "2026-12-14-filings-d1-forward", "2026-12-20-screener3-opportunities-forward", "2026-12-21-screener4-best-buys-forward", "2026-12-22-ratings5-insider-cluster-forward",
];

export function clockNote(id: string): string | null {
  if (RUNNING.includes(id)) return `${LATE} This test keeps that rule to its end, so its rows stay alike.`;
  if (Object.hasOwn(AGAIN, id)) return `${LATE} ${SAME} ${AGAIN[id].said}`;
  return JUDGED.includes(id) ? `${LATE} Its answer stands as it was given.` : null;
}
/** For the list of ideas searched for an edge: four of them start from a filing. */
export const EDGE_NOTE = "Four of these ideas start from a company filing: late reports, share offerings, activist stakes and listing notices. The site read the SEC's clock 4 to 5 hours late there, so some were entered a trading day late, never early. Their answers stand as they were given.";
/** For the small-company deals' forward test. */
export const DEALS_NOTE = "One known fault: the site read the SEC's clock 4 to 5 hours late when this test began, so a deal filed in the middle of a trading day is followed from the next day's close. The test keeps that rule to its end.";
