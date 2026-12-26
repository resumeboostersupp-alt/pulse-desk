// bp3 (beat the price, round 3 of 30, 2026-12-26): the frozen figures of props-book-v1 and -v2 (registers
// 2026-12-26-bp3-props-book-forward and -props-book-v2-forward) and props-count-v1 (register
// 2026-12-26-bp3-props-count-forward), set before any row exists. A change to any figure here is a new registered version with its expected answer first. No figure was
// fitted on a 2026 row: the game term's league points and elasticities are gate-v1's, fitted on nflverse 2024 and frozen
// in data/props-gate-model.json (src/lib/models7/params.ts GATE_PARAMS, generated from that file), read and not refitted
// (bp3.test.ts checks the copies below equal them). Not advice.
export const bp3Params = {
  book: {
    registerId: "2026-12-26-bp3-props-book-forward",
    version: "props-book-v1",
    /** 2026-12-26-bp3-props-book-v2-forward: v1 plus the anchor's log-odds residual (book source only). */
    registerId2: "2026-12-26-bp3-props-book-v2-forward",
    version2: "props-book-v2",
    /** The history scale s is searched in this range (bisection). */
    minRatio: 0.4,
    maxRatio: 2.5,
    bisectSteps: 60,
    /** A stored sportsbook pair older than this at the write is not used. */
    maxBookAgeHours: 48,
    /** Silent under this many past games. */
    minGames: 3,
    /** gate-v1's league mean implied team points (2024 closing lines) and its volume elasticities, copied. */
    leagueImplied: 22.173713,
    gamma: { carries: 0.134479, targets: 0.021913 },
  },
  count: {
    registerId: "2026-12-26-bp3-props-count-forward",
    version: "props-count-v1",
    /** gate-v1's frozen figures' hash (models7/params.ts GATE_PARAMS_HASH at registration); another hash: silent. */
    gateHash: "4e25164a8ebe849ff5d0b7c0f7c0316c6126765d33bdbeb7df8f13e1574d21bf",
  },
} as const;
