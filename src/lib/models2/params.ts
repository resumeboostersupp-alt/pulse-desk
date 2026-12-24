// models2 (prediction models audit, round 2, 2026-12-24): the forward voices' station shift, frozen before any forward
// row exists. Register 2026-12-24-models2-weather-voices-station-shift-forward: a change to any figure here is a new
// register entry. Nothing here reads the exchange price. Not advice.
export const models2Params = {
  voices: {
    registerId: "2026-12-24-models2-weather-voices-station-shift-forward",
    version: "wx-fwd-shift-v1",
    /** The voices shifted; the Weather Service's own figure (nws) is not (its bias was +0.35 F). */
    voices: ["nbm", "hrrr"] as const,
    /** Climate days before D whose own misses count: slots D-22 to D-2 (the newest a full day before the write). */
    windowDays: 21,
    /** Fewer misses than this at the station: no shifted figure. */
    minMisses: 7,
    /** Spread = min(maxSpread, max(minSpread, sd of the misses)), in F; minSpread is the frozen voices' 2.5 F. */
    minSpread: 2.5,
    maxSpread: 6,
  },
} as const;
