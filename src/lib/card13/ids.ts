// card13: names, days and figures the page and the judges need too. Pure, and it never loads the fitted figures (fit.ts).
export const HISTORY_ID = "2026-12-31-card13-weather-high-history";
export const RECORD_ID = "2026-12-31-card13-weather-high-forward";
/** The same record for questions whose rule names The Weather Company (wx1): the same chance, another reader of the rule, its own rows. */
export const SOURCE_RECORD_ID = "2026-12-31-wx1-weather-high-source-forward";
export type Source = "nws" | "twc";
export const SOURCES: Readonly<Record<Source, { name: string; id: string; /** the rows of its record */ version: string }>> = {
  nws: { name: "National Weather Service", id: RECORD_ID, version: "wx-card-v1" },
  twc: { name: "The Weather Company", id: SOURCE_RECORD_ID, version: "wx-card-v1-twc" },
};
/** Its judge asks besides: on how many of 100 city days the official reading must fit how the bets were settled, and from how many days. */
export const SAME = { of100: 97, cityDays: 100 } as const;
export const WX_CARDS_ID = "2026-12-31-card13-weather-cards-forward";
/** The judge of our chance: once, on days up to `through`. */
export const RECORD_JUDGE = { on: "2028-01-08", through: "2027-12-15", cityDays: 500, days: 100, t: 2, gap: 0.05, tenthRows: 200 } as const;
/** The judge of the cards, in the shape kpm157's own judge reads. */
export const WX_JUDGE = { on: "2028-01-08", eventBy: "2027-12-15", units: 100, days: 60, t: 2.5 } as const;
/** The entries' figures: hours of UTC, hours of age, days, dollars, degrees, rows. */
export const LIVE = { fromHour: 1, toHour: 5, forecastMaxH: 3, missesMaxH: 12, leastDays: 10, leastWeek: 5, payMore: 0.01, checkOff: 4, cardRowsPerDay: 10, keepDaysAfterJudge: 90 } as const;
/** What picks like these did on the days kept aside (weather-high-results.ts): 53 of 337 came true. By price only to say how often one loses. */
export const PAST = { picks: 337, came: 53 / 337, cost: 0.11, cheap: 0.086, dearer: 0.247, cheapTo: 0.1 } as const;

export type WxFacts = {
  city: string; place: string; /** the day, YYYY-MM-DD */ day: string; /** whole degrees F, both ends in; null = no such end */ lo: number | null; hi: number | null;
  /** The newest official forecast of the high the site held, and when it was read; null when it held none. */ nws: number | null; nwsAt: string | null;
  /** When the three forecasts were read. */ forecastAt: string;
  /** Who decides, by the rule. A card without it is of before wx1: the Weather Service. */ by?: Source;
};
