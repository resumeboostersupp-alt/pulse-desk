// bp8 (beat the price, round 8 of 40, 2026-12-27): props-role-q-v1's one figure, frozen before any row exists
// (register 2026-12-27-bp8-props-role-questionable-forward). q is the share of QB/RB/WR/TE players who held a share in
// their club's previous three games, were listed Questionable on the final weekly report and did not play: 2024 0.403
// (n 303), 2025 0.374 (n 265), pooled 0.389, rounded (research/bp8/sit_rate.py on nflverse's files; no 2026 row and no
// Props price, chance or outcome set it). Every other figure is props-role-v1's (src/lib/bp2/params.ts), read, not
// refitted. A change to q is a new registered version with its expected answer first. Not advice.
export const bp8Params = {
  roleQ: {
    registerId: "2026-12-27-bp8-props-role-questionable-forward",
    version: "props-role-q-v1",
    /** The Questionable sit rate: the share of a Questionable teammate's recent share handed out (as if out with this chance). */
    q: 0.39,
  },
} as const;
