// models1 (prediction models audit, round 1 of 20, 2026-12-24): the forward challenger's parameters, frozen before any
// forward row exists. Register 2026-12-24-models1-weather-nws-blend-forward: a change to any figure here is a new
// register entry. The challenger never reads the exchange price. Not advice.
export const models1Params = {
  weather: {
    registerId: "2026-12-24-models1-weather-nws-blend-forward",
    version: "wx-nws-v1",
    /**
     * Weight of the Weather Service's own figure for the day in our centre: centre' = (1 - w) (three-model blend +
     * station shift) + w NWS. Chosen between 0.25 and 0.5 on 137 stored station-days (2026-12-03 to 12-22) before
     * registration, so it is in-sample; only forward rows judge it.
     */
    w: 0.25,
    /** The NWS figure must be within this many degrees of the corrected blend; further apart it is read as a bad grid value and the challenger does not speak. */
    maxApartF: 12,
  },
} as const;
