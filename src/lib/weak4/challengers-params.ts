// weak4: the forward challengers' parameters, set a priori (not fitted) and frozen before any forward row exists.
// Register 2026-12-24-weak4-weather-observed-today-forward, -props-injury-news-forward, -gas-rbob-forward and
// -rain-month-forward: a change to any figure here is a new register entry. No challenger reads the exchange price.
// Not advice.
export const weak4ChallengerParams = {
  weather: {
    registerId: "2026-12-24-weak4-weather-observed-today-forward",
    version: "wx-obs-v1",
    /** Weight of today's observed miss in the station correction: shift' = (1 - w) shift + w (running high - today's blend). */
    w: 0.4,
    /** The METAR read must be at most this old at the write, and made at or before it. */
    maxObsAgeMin: 90,
    /** Reports counted inside today's climate day. */
    minReports: 10,
    /** The station's local standard hour at the write must be this or later (the day's high has usually been reached). */
    minLocalHour: 15,
    /** High-temperature stations only: at the daily write (about 00:00Z) a low's day is far from over. */
    kinds: ["high"] as const,
  },
  props: {
    registerId: "2026-12-24-weak4-props-injury-news-forward",
    version: "inj-props-v1",
    /** The player's own listing: Out or on a reserve list gives this flat chance; the others scale his past games. */
    outChance: 0.03,
    doubtful: 0.5,
    questionable: 0.92,
    /** Each listed-out teammate of the same group with a higher season average in the stat. */
    teammateOut: 1.12,
    teammateCap: 1.25,
    /** A teammate counts only with at least this many games this season. */
    teammateMinGames: 3,
    /** The cell: rows where the two chances differ by at least this. */
    minDiff: 0.005,
  },
  gas: {
    registerId: "2026-12-24-weak4-gas-rbob-forward",
    version: "gas-rbob-v1",
    /** The frozen weekly gas fit's drift weights and error table are used as they are (gas-fit.ts, 2026-12-02). */
    fitEntry: "2026-12-02-gas-weekly-3day",
    /** Added to EIA's weekly retail figure to stand for AAA's daily one: set to 0 a priori (no stored pairs to fit). */
    surveyOffset: 0,
    /** The stored RBOB front-month read must be at most this old at the write. */
    maxRbobAgeHours: 96,
    /** The stored EIA weekly figure must be at most this old (days from its date to the write). */
    maxAnchorAgeDays: 8,
  },
  rain: {
    registerId: "2026-12-24-weak4-rain-month-forward",
    version: "rain-month-v1",
    /** Speak only when the forecast grid (about 7 days) reaches the month's end: at most this many days left. */
    maxDaysLeft: 7,
    /** The rest of the month's rain ~ Gamma(shape, mean = max(grid inches, minMean)). */
    shape: 0.6,
    minMean: 0.02,
  },
} as const;
