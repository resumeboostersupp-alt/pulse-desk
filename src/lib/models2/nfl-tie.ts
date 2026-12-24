// models2 (register 2026-12-24-models2-nfl-favourite-tie-void): how an NFL "likelier team" row is graded. The row's
// chance is the betting line's two-way win chance, which leaves ties out (a two-way moneyline is refunded on a tie),
// so a game that ends level is void (hit null), not a miss for the favourite. Before, 2026_15_BAL_PIT (13 to 13,
// 2026-12-20) was graded a miss. Pure.
export type LineGrade = { hit: boolean | null; outcome: Record<string, unknown> };

export function gradeLineRow(homeScore: number, awayScore: number, side: unknown): LineGrade {
  const score = `home ${homeScore}, away ${awayScore}`;
  if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore)) return { hit: null, outcome: { winner: null, score, source: "nflverse", reason: "score is not a number" } };
  if (homeScore === awayScore) return { hit: null, outcome: { winner: null, score, source: "nflverse", tie: true, reason: "tie: the line's two-way chance leaves ties out" } };
  const winner = homeScore > awayScore ? "home" : "away";
  return { hit: winner === side, outcome: { winner, score, source: "nflverse" } };
}
