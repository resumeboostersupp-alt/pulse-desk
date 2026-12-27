// models10: writes the committed season record (src/lib/nfl-season.ts) as plain JSON for the offline script. No network.
//   node --experimental-strip-types research/models10/season-dump.mts <out.json>
import { writeFileSync } from "node:fs";
const root = new URL("../../src/lib/", import.meta.url).href;
const { nflSeason: s } = await import(root + "nfl-season.ts");
const { propsResults } = await import(root + "props-results.ts");
const { nameKey } = await import(root + "odds.ts");
const { spellingsOneWay } = await import(root + "team-spellings.ts");
const teams = [...new Set(s.games.flatMap((g: { home: string; away: string }) => [g.home, g.away]))] as string[];
const keys: Record<string, string> = {};
for (const g of s.games) for (const l of g.lines) keys[l.name] = nameKey(l.name);
writeFileSync(process.argv[2], JSON.stringify({ throughWeek: s.throughWeek, pos: s.pos, cal: propsResults.calibration, keys, spell: Object.fromEntries(teams.map((t) => [t, spellingsOneWay(t)])), games: s.games.map((g: Record<string, unknown>) => ({ week: g.week, kickoff: g.kickoff, home: g.home, away: g.away, lines: g.lines })) }));
