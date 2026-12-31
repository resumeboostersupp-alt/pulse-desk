// card10: Retrosheet's gameinfo.csv as days of games, in date order. Games of the calendar years 2023 and 2024 are dropped here, before
// anything sees them; so are the All-Star game and games planned for seven innings. Seven columns are taken by name and nothing else.
import { readFileSync } from "node:fs";
export const CLOSED = ["2023", "2024"], FIRST = 2003;
/** Retrosheet's short names to the site's; a franchise that moved keeps its numbers. */
const NAMES = { ANA: "LAA", CHA: "CWS", CHN: "CHC", KCA: "KC", LAN: "LAD", NYA: "NYY", NYN: "NYM", SDN: "SD", SFN: "SF", SLN: "STL", TBA: "TB", WAS: "WSH", MON: "WSH", FLO: "MIA", OAK: "ATH" };
export const nameOf = (t) => NAMES[t] ?? t;
/** One line of the file into its fields; a field may stand in quotes. */
function fields(l) { if (!l.includes('"')) return l.split(","); const out = []; let v = "", q = false; for (const c of l) { if (c === '"') q = !q; else if (c === "," && !q) { out.push(v); v = ""; } else v += c; } out.push(v); return out; }
export function load(file) {
  const [head, ...lines] = readFileSync(file, "latin1").split(/\r?\n/), col = Object.fromEntries(head.split(",").map((c, i) => [c, i])), by = new Map(), left = { sevenInnings: 0, allStar: 0 };
  for (const l of lines) {
    if (!l) continue;
    const v = fields(l), d = v[col.date], year = d.slice(0, 4);
    if (Number(year) < FIRST || CLOSED.includes(year)) continue;
    if (v[col.gametype] === "allstar") { left.allStar++; continue; }
    if (v[col.innings] === "7") { left.sevenInnings++; continue; }
    const day = `${year}-${d.slice(4, 6)}-${d.slice(6, 8)}`, h = v[col.hruns], a = v[col.vruns];
    if (!/^\d+$/.test(h) || !/^\d+$/.test(a)) throw new Error(`a game without runs on ${day}`);
    by.set(day, [...(by.get(day) ?? []), { day, season: Number(year), home: nameOf(v[col.hometeam]), away: nameOf(v[col.visteam]), park: v[col.site], homeRuns: Number(h), awayRuns: Number(a) }]);
  }
  return { left, days: [...by].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([day, games]) => ({ day, season: games[0].season, games })) };
}
