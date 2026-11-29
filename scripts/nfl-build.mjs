// Builds this season's box scores and scores the projection model on them.
//
//   npm run nfl:update
//
// Run it once a week after the games finish. Finished games are kept in
// data/nfl-<year>.json, so a re-run only fetches what is new. The result is
// written to src/lib/nfl-season.ts for the NFL tab.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const modelPath = new URL("../src/lib/nfl-model.ts", import.meta.url).href;
const { scoreSeason } = await import(modelPath);

const BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function get(path) {
  const res = await fetch(`${BASE}${path}`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(25000) });
  if (res.status === 429 || res.status === 403) throw new Error(`ESPN refused the request (${res.status}). Stop and try again later.`);
  if (!res.ok) throw new Error(`ESPN ${res.status} for ${path}`);
  await sleep(120);
  return res.json();
}

const num = (x) => {
  const n = Number(String(x ?? "").split("/")[0]);
  return Number.isFinite(n) ? n : 0;
};

/** Home spread from a line such as "HOU -12.5". Negative when the home team is favored. */
function homeSpread(details, home) {
  const match = String(details ?? "").match(/^([A-Z]{2,4})\s+(-?\d+(?:\.\d+)?)/);
  if (!match) return /^(EVEN|PK)/i.test(String(details ?? "")) ? 0 : null;
  const size = Math.abs(Number(match[2]));
  return match[1] === home ? -size : size;
}

function linesFrom(summary) {
  const lines = new Map();
  for (const side of summary.boxscore?.players ?? []) {
    const team = side.team?.abbreviation;
    for (const cat of side.statistics ?? []) {
      if (cat.name !== "rushing" && cat.name !== "receiving") continue;
      const at = (key) => cat.keys?.indexOf(key) ?? -1;
      for (const row of cat.athletes ?? []) {
        const pid = row.athlete?.id;
        if (!pid || !team) continue;
        const line = lines.get(pid) ?? { pid, name: row.athlete.displayName, team, ra: 0, ry: 0, rtd: 0, tgt: 0, rec: 0, recy: 0, rectd: 0 };
        const stat = (key) => (at(key) >= 0 ? num(row.stats?.[at(key)]) : 0);
        if (cat.name === "rushing") {
          line.ra = stat("rushingAttempts");
          line.ry = stat("rushingYards");
          line.rtd = stat("rushingTouchdowns");
        } else {
          line.tgt = stat("receivingTargets");
          line.rec = stat("receptions");
          line.recy = stat("receivingYards");
          line.rectd = stat("receivingTouchdowns");
        }
        lines.set(pid, line);
      }
    }
  }
  return [...lines.values()];
}

const board = await get("/scoreboard");
const year = board.season.year;
const thisWeek = board.week.number;
const dataDir = fileURLToPath(new URL("../data/", import.meta.url));
const cachePath = `${dataDir}nfl-${year}.json`;
if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });
const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : { games: [] };
const have = new Set(cache.games.map((g) => g.id));

for (let week = 1; week <= thisWeek; week++) {
  const slate = week === thisWeek ? board : await get(`/scoreboard?seasontype=2&week=${week}&dates=${year}`);
  for (const event of slate.events ?? []) {
    if (event.status?.type?.name !== "STATUS_FINAL" || have.has(event.id)) continue;
    const comp = event.competitions?.[0];
    const home = comp?.competitors?.find((c) => c.homeAway === "home");
    const away = comp?.competitors?.find((c) => c.homeAway === "away");
    if (!home || !away) continue;
    const summary = await get(`/summary?event=${event.id}`);
    const pick = summary.pickcenter?.[0] ?? comp.odds?.[0];
    cache.games.push({
      id: event.id,
      week,
      home: home.team.abbreviation,
      away: away.team.abbreviation,
      homePts: num(home.score),
      awayPts: num(away.score),
      total: pick?.overUnder ?? null,
      homeSpread: homeSpread(pick?.details, home.team.abbreviation),
      indoor: comp.venue?.indoor === true,
      lines: linesFrom(summary),
    });
    have.add(event.id);
    process.stdout.write(".");
  }
}

// Positions come from today's rosters. A player who has left the league since
// his games has no position here and is left out of every table.
const pos = {};
const rosterTeam = {};
const teams = (await get("/teams?limit=40")).sports?.[0]?.leagues?.[0]?.teams ?? [];
for (const { team } of teams) {
  const roster = await get(`/teams/${team.id}/roster`);
  for (const group of roster.athletes ?? []) {
    for (const item of group.items ?? []) {
      const p = item.position?.abbreviation;
      if (p === "RB" || p === "WR" || p === "TE") {
        pos[item.id] = p;
        rosterTeam[item.id] = team.abbreviation;
      }
    }
  }
  process.stdout.write("r");
}

cache.games.sort((a, b) => a.week - b.week || a.id.localeCompare(b.id));
writeFileSync(cachePath, JSON.stringify(cache));

const scores = scoreSeason(cache.games, pos);
const throughWeek = Math.max(0, ...cache.games.map((g) => g.week));
const season = { year, builtAt: new Date().toISOString(), throughWeek, pos, rosterTeam, scores, games: cache.games };
const header = `// Generated by \`npm run nfl:update\` (scripts/nfl-build.mjs). Do not edit by hand.
import type { GameRec, NflScores, Pos } from "./nfl-model.ts";

export type NflSeason = {
  year: number;
  builtAt: string;
  throughWeek: number;
  pos: Record<string, Pos>;
  rosterTeam: Record<string, string>;
  scores: NflScores | null;
  games: GameRec[];
};

export const nflSeason: NflSeason = `;
const out = fileURLToPath(new URL("../src/lib/nfl-season.ts", import.meta.url));
writeFileSync(out, `${header}${JSON.stringify(season)};\n`);

console.log(`\n\n${year} season: ${cache.games.length} finished games through week ${throughWeek}, ${Object.keys(pos).length} backs, receivers and tight ends on rosters.`);
if (scores) {
  const pc = (t) => `${((100 * t.hits) / Math.max(1, t.n)).toFixed(0)}% of ${t.n}`;
  console.log(`Scored weeks ${scores.fromWeek} to ${scores.toWeek}, each from earlier weeks only. Picking at random: RB ${(100 * scores.random1.RB).toFixed(0)}%, WR ${(100 * scores.random1.WR).toFixed(0)}%, TE ${(100 * scores.random1.TE).toFixed(0)}%.\n`);
  for (const v of scores.variants) {
    console.log(`${v.variant.padEnd(28)} miss ${v.miss.toFixed(2)} over ${v.cases}  |  best in game: RB ${pc(v.top1.RB)}  WR ${pc(v.top1.WR)}  TE ${pc(v.top1.TE)}${v.variant === scores.best ? "  <- used" : ""}`);
  }
}
console.log(`\nWrote ${out}`);
