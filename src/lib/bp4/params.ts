// bp4 (beat the price, round 4 of 30, 2026-12-26): the frozen figures of wx-sday-v1 (register
// 2026-12-26-bp4-weather-settlement-day-forward) and of the btc15 exchange quote's one request (register
// 2026-12-26-bp4-btc15-exchange-quote-forward), set before any row exists. A change to any figure here is a new
// registered version with its expected answer first. Nothing here was fitted on any outcome. Not advice.
export const bp4Params = {
  sday: {
    registerId: "2026-12-26-bp4-weather-settlement-day-forward",
    version: "wx-sday-v1",
    /** The estimates kind the rows are written under (a record: never graded in the store; labelled at the judge date). */
    kind: "wx-sday",
    /** The station's local standard hours that write; the first collector run inside each hour writes. */
    hours: [13, 14, 15, 16] as readonly number[],
    /** The stored METAR read must be made at or before the write and at most this old. */
    maxObsAgeMin: 90,
    /** Reports counted inside today's climate day (s4's rule: at least 6 before 13:00). */
    minReports: 6,
    /** Every chance written is held to this range (log loss is the score). */
    floor: 0.01,
    cap: 0.99,
    /** High-temperature stations only. */
    kinds: ["high"] as const,
  },
  btc: {
    registerId: "2026-12-26-bp4-btc15-exchange-quote-forward",
    version: "btc15-kx-v1",
    series: "KXBTC15M",
    /** The one request asks for markets closing from this long before the write to the window's end plus the slack. */
    lookBackSec: 2 * 3600,
    closeSlackSec: 60,
    limit: 20,
    /** The request's own timeout (the row is never held up longer). */
    timeoutMs: 6000,
  },
} as const;
