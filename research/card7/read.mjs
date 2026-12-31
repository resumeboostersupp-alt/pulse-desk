// card7: the history file as days of games, in date order. Games of the calendar years 2023 and 2024 are dropped here, before
// anything sees them. "made" gives made-up games with known strengths, to try the programs on.
import { readFileSync } from "node:fs";
export const CLOSED = ["2023", "2024"];
export function load(file) {
  const [head, ...lines] = readFileSync(file, "utf8").trim().split(/\r?\n/), col = Object.fromEntries(head.split(",").map((c, i) => [c, i])), by = new Map();
  for (const l of lines) {
    const v = l.split(","), day = v[col.date];
    if (day < "2003-07-01" || CLOSED.includes(day.slice(0, 4))) continue;
    // Two rows a game. The home side's row is taken; on a neutral floor the one whose name comes first.
    const neutral = v[col.neutral] === "1", home = neutral ? v[col.team1] < v[col.team2] : v[col.is_home] === "1";
    if (!home) continue;
    const g = { day, season: Number(v[col.season]), home: v[col.team1], away: v[col.team2], neutral, homePts: Number(v[col.score1]), awayPts: Number(v[col.score2]) };
    if (!(g.homePts > 0) || !(g.awayPts > 0) || g.homePts === g.awayPts) throw new Error(`a game without a result: ${l}`);
    by.set(day, [...(by.get(day) ?? []), g]);
  }
  return [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, games]) => ({ day, season: games[0].season, games }));
}
