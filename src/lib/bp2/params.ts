// bp2 (beat the price, round 2 of 30, 2026-12-26): props-role-v1's figures, set a priori and frozen before any row
// exists (register 2026-12-26-bp2-props-role-forward). A change to any figure here is a new registered version with
// its expected answer first. No figure was fitted on a 2026 row; rho is the share-out weight gate-v1 fitted on
// nflverse 2024 (data/props-gate-model.json params.rho 0.398728), rounded, read and not refitted. Not advice.
export const bp2Params = {
  role: {
    registerId: "2026-12-26-bp2-props-role-forward",
    version: "props-role-v1",
    /** His recent share: over his last this-many games for the team. */
    recentGames: 3,
    /** A same-position teammate counts for the share-out when he has a line in one of the team's last this-many games. */
    shareOutGames: 2,
    /** Silent under this many games for the team. */
    minGames: 3,
    /** Weight of the recent share against the season share (half the move, against regression to the mean). */
    w: 0.5,
    /** Share of a listed-out teammate's recent share handed to the active same-position players. */
    rho: 0.4,
    /** The role ratio is held to this range. */
    minRatio: 0.6,
    maxRatio: 1.6,
  },
} as const;
