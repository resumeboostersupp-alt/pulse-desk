// rise6: the words and the stored study figures of the stock page's "its accounts beside past long winners". Apart from
// accounts.ts, so that the browser loads nothing else. The numbers are research/rise/round6-look.json's; a test holds them to it.
export const STUDY = {
  /** A first reading: the stored accounts are still being loaded. */
  loaded: 1957, of: 4319, from: 2013, to: 2019, starts: 222, companies: 135,
  /** [id, words, of the long winners, of like stocks that did not go on], shares at the start. */
  marks: [
    ["sales10", "Sales up 10% or more on the year", 0.5816, 0.4963],
    ["profit", "Made a profit over twelve months", 0.7632, 0.7939],
    ["cash", "Took in cash from its business", 0.8649, 0.8867],
    ["shares", "Share count up by 2% or less", 0.5969, 0.694],
    ["four", "All four of these", 0.1696, 0.2051],
    ["sales25", "Sales up 25% or more", 0.2553, 0.1944],
    ["turned", "Turned from a loss to a profit within the year", 0.0727, 0.0515],
    ["margin10", "Kept 10% or more of sales as profit", 0.3571, 0.3398],
    ["marginUp", "Kept more of its sales than a year before", 0.6525, 0.4885],
    ["debt30", "Long-term debt under 30% of what it owns", 0.5755, 0.5811],
  ] as const,
  /** Every case with all four marks, and every case known to lack one. */
  four: { cases: 592, went: 31, lower: 191, without: 2787, withoutWent: 147 },
  /** For each 100 stocks held, how many more traded at the start and have since gone: least and most over the starts. */
  gone: [67, 102] as const,
} as const;

export const inHundred = (x: number): string => `${Math.round(100 * x)} in 100`;
export const markWords = (v: boolean | null | undefined): string => (v == null ? "Not known" : v ? "Yes" : "No");
const S = STUDY.four;
/** What followed the same accounts, said once for every company. */
export const followed = `Good accounts did not tell long winners from the rest. Of ${S.cases} past cases with all four marks, ${S.went} went on to a long, slow rise, about ${inHundred(S.went / S.cases)}. Without all four it was also about ${inHundred(S.withoutWent / S.without)}. And ${inHundred(S.lower / S.cases)} of the cases with all four stood lower three years later.`;
