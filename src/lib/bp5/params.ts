// bp5 (beat the price, round 5 of 30, 2026-12-26): the frozen rule of nbm-centre-v1 (register
// 2026-12-26-bp5-weather-nbm-centre-forward), set before any row exists. A change to any figure here is a new registered
// version with its expected answer first. No figure was fitted on any row or reading. Not advice.
export const bp5Params = {
  nbm: {
    registerId: "2026-12-26-bp5-weather-nbm-centre-forward",
    version: "nbm-centre-v1",
    /** The kept copy (feed-classes.ts feed:bp5-nbm) and the switch (off until the dry read and mode=bp5-nbm-on). */
    key: "feed:bp5-nbm",
    modeKey: "bp5-nbm-mode",
    /** The board's seven stations (weather-forward.ts FORWARD_STATIONS), the bulletin's ids. */
    stations: ["KAUS", "KBOS", "KDCA", "KLAX", "KMDW", "KMIA", "KNYC"],
    /** Once a UTC day, from the first warm step at or after this minute of the day (the 13 UTC cycle). */
    readFromMinuteUtc: 14 * 60 + 30,
    /** A station block whose cycle is older than this at the write is not used. */
    maxCycleAgeHours: 36,
    /** At most this many byte ranges a read (the first read locates KBOS and KDCA by a binary search). */
    maxRanges: 80,
    /** Byte window read around a kept offset. */
    keptWindow: 12_000,
  },
} as const;
