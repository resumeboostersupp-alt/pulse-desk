// Builds this season's box scores and scores the projection model on them.
//
//   npm run nfl:update
//
// Run it once a week after the games finish. Finished games are kept in
// data/nfl-<year>.json, so a re-run only fetches what is new. The result is
// written to src/lib/nfl-season.ts for the NFL tab.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { refuseAtStart } from "./refused-guard.mjs";
// dataaudit9 stage B: ESPN's API hosts are on the refused list (scope everywhere): stop before any request.
refuseAtStart(["site.api.espn.com", "sports.core.api.espn.com"], "nfl-build.mjs");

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

/** The passer with the most attempts for each team abbreviation. */
function passersFrom(summary) {
  const out = {};
  for (const side of summary.boxscore?.players ?? []) {
    const cat = (side.statistics ?? []).find((c) => c.name === "passing");
    const at = cat?.keys?.indexOf("completions/passingAttempts") ?? -1;
    let best = null;
    for (const row of cat?.athletes ?? []) {
      const attempts = Number(String(row.stats?.[at] ?? "").split("/")[1]) || 0;
      if (row.athlete?.id && (!best || attempts > best.attempts)) best = { pid: row.athlete.id, name: row.athlete.displayName, attempts };
    }
    if (best && side.team?.abbreviation) out[side.team.abbreviation] = { pid: best.pid, name: best.name };
  }
  return out;
}

/** Carries and targets that started inside the 20, and touchdowns scored on them, per player. */
async function redZone(eventId) {
  const res = await fetch(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${eventId}/competitions/${eventId}/plays?limit=400`, {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 429 || res.status === 403) throw new Error(`ESPN refused the request (${res.status}). Stop and try again later.`);
  if (!res.ok) throw new Error(`ESPN ${res.status} for plays of ${eventId}`);
  await sleep(120);
  const out = new Map();
  for (const play of (await res.json()).items ?? []) {
    const kind = play.type?.text ?? "";
    const rush = /^Rush/.test(kind);
    const pass = /^Pass(ing)? /.test(kind) && !/Interception/.test(kind);
    if ((!rush && !pass) || !(play.start?.yardsToEndzone <= 20)) continue;
    const seen = new Set();
    for (const part of play.participants ?? []) {
      if (part.type !== (rush ? "rusher" : "receiver")) continue;
      const pid = part.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1];
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      const cell = out.get(pid) ?? { rz: 0, rztd: 0 };
      cell.rz += 1;
      if (/Touchdown/.test(kind) && play.scoringPlay) cell.rztd += 1;
      out.set(pid, cell);
    }
  }
  return out;
}

// Bump when a game record gains a field, so older cached games are fetched again.
const SCHEMA = 3;

const board = await get("/scoreboard");
const year = board.season.year;
const thisWeek = board.week.number;
const dataDir = fileURLToPath(new URL("../data/", import.meta.url));
const cachePath = `${dataDir}nfl-${year}.json`;
if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });
const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : { games: [] };
cache.games = cache.games.filter((g) => g.v === SCHEMA);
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
    const inside = await redZone(event.id);
    const passers = passersFrom(summary);
    const lines = linesFrom(summary).map((line) => ({ ...line, rz: inside.get(line.pid)?.rz ?? 0, rztd: inside.get(line.pid)?.rztd ?? 0 }));
    cache.games.push({
      v: SCHEMA,
      id: event.id,
      date: String(event.date ?? "").slice(0, 10),
      week,
      home: home.team.abbreviation,
      away: away.team.abbreviation,
      homePts: num(home.score),
      awayPts: num(away.score),
      total: pick?.overUnder ?? null,
      homeSpread: homeSpread(pick?.details, home.team.abbreviation),
      indoor: comp.venue?.indoor === true,
      qb: { home: passers[home.team.abbreviation], away: passers[away.team.abbreviation] },
      lines,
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
// The cache's schema marker is bookkeeping for this script, not part of a game.
const season = { year, builtAt: new Date().toISOString(), throughWeek, pos, rosterTeam, scores, games: cache.games.map(({ v: _schema, ...game }) => game) };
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
