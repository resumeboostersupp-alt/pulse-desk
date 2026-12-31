// card8: nflverse's games file as weeks of games, in order. Seven columns are taken by name and nothing else: the file also holds
// bookmakers' lines, which must not reach the model. Games of the calendar years 2023 and 2024 are dropped here, before anything sees
// them. Credit: nflverse (github.com/nflverse/nflverse-data), CC BY 4.0.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const WANT = ["season", "week", "gameday", "away_team", "away_score", "home_team", "home_score", "location"];
export function load(file) {
  const b = readFileSync(file), [head, ...lines] = (file.endsWith(".gz") ? gunzipSync(b) : b).toString("utf8").trim().split(/\r?\n/), names = head.split(","), at = WANT.map((n) => names.indexOf(n)), by = new Map();
  if (at.some((i) => i < 0 || i > 11)) throw new Error("the file's columns have moved"); // the first 12 columns hold no quoted text
  for (const l of lines) {
    const v = l.split(",", 12), [season, week, day, away, awayPts, home, homePts, place] = at.map((i) => v[i]);
    if (Number(season) < 2006 || day.startsWith("2023") || day.startsWith("2024") || awayPts === "" || awayPts === "NA") continue;
    const g = { season: Number(season), week: Number(week), day, home, away, neutral: place === "Neutral", homePts: Number(homePts), awayPts: Number(awayPts) };
    if (![g.season, g.week, g.homePts, g.awayPts].every(Number.isInteger) || !/^\d{4}-\d\d-\d\d$/.test(day) || !["Home", "Neutral"].includes(place)) throw new Error(`a row that cannot be read: ${v.slice(0, 4)}`);
    const k = g.season * 100 + g.week;
    by.set(k, [...(by.get(k) ?? []), g]);
  }
  return [...by].sort((a, b) => a[0] - b[0]).map(([, games]) => games.sort((a, b) => (a.home < b.home ? -1 : 1)));
}
/** The only games on which a number is chosen. */
export const inFit = (g) => g.season >= 2020 && g.season <= 2022 && g.day <= "2022-12-31" && !g.neutral;
/** Games of 2012 to 2019 by margin either way and by total. */
export function countsOf(weeks) {
  const margin = [], total = [];
  for (const g of weeks.flat()) if (g.season >= 2012 && g.season <= 2019) for (const [a, k] of [[margin, Math.abs(g.homePts - g.awayPts)], [total, g.homePts + g.awayPts]]) { while (a.length <= k) a.push(0); a[k]++; }
  return { margin, total };
}
