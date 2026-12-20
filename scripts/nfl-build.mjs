// Builds this season's box scores and scores the projection model on them (nfl2, 2026-12-20: from nflverse).
//
//   npm run nfl:update                          writes data/nfl-<year>.json and src/lib/nfl-season.ts (the fallback
//                                               built into the site)
//   node --experimental-strip-types scripts/nfl-build.mjs --json out.json
//                                               writes the season record to out.json only (nfl-season.yml: the runner
//                                               sends it to the site's job route, which keeps it in the database;
//                                               nothing is committed)
//   --year 2026                                 a season other than the current one
//
// Until 2026-12-20 this read ESPN's site API, which refuses this site (on the refused list), so it stopped at its first
// request and the file stayed at week 12. It now reads only the nflverse release files on github.com, the host the
// site already reads them from (scripts/nfl-season-lib.mjs says which files and columns). One file at a time; a 403,
// 418, 429 or 451, or a web page where a data file was asked for, stops the build: it never retries around a refusal
// and never switches host. Every finished game in the last build is kept even when a new file leaves it out.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { refuseAtStart } from "./refused-guard.mjs";
import { PBP_COLS, buildSeason, diffSeason, pickCsv } from "./nfl-season-lib.mjs";

const BASE = "https://github.com/nflverse/nflverse-data/releases/download";
refuseAtStart([new URL(BASE).host], "nfl-build.mjs");

const args = process.argv.slice(2);
const argOf = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const now = new Date();
// The NFL season named by the year it starts in: August on is this year's, earlier months are last year's.
const year = Number(argOf("--year") ?? (now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1));
const jsonOut = argOf("--json");
const localDir = argOf("--from-dir");

const modelPath = new URL("../src/lib/nfl-model.ts", import.meta.url).href;
const { scoreSeason } = await import(modelPath);

const REFUSED = new Set([403, 418, 429, 451]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One release file as text (gunzipped for .gz). Stops the build on a refusal or a web page. --from-dir reads saved copies instead. */
async function file(path) {
  if (localDir) {
    const bytes = readFileSync(`${localDir}/${path.split("/").pop()}`);
    return (path.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8");
  }
  const res = await fetch(`${BASE}/${path}`, { headers: { "User-Agent": "PulseDesk/1.0 (personal research)", Accept: "*/*" }, signal: AbortSignal.timeout(120_000) });
  if (REFUSED.has(res.status)) throw new Error(`github.com refused ${path} (${res.status}). The build stops; it is not retried around a refusal.`);
  if (/text\/html/i.test(res.headers.get("content-type") ?? "")) throw new Error(`github.com answered a web page for ${path}. The build stops.`);
  if (!res.ok) throw new Error(`github.com answered ${res.status} for ${path}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  await sleep(1500);
  return (path.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8");
}

const scheduleText = await file("schedules/games.csv.gz");
const statsText = await file(`stats_player/stats_player_week_${year}.csv.gz`);
const rosterText = await file(`weekly_rosters/roster_weekly_${year}.csv.gz`);
const pbpRows = pickCsv(await file(`pbp/play_by_play_${year}.csv.gz`), PBP_COLS, "play-by-play");

const built = buildSeason({ season: year, scheduleText, statsText, rosterText, pbpRows, builtAt: now.toISOString() });
if (!built.games.length) throw new Error(`no finished ${year} games in nflverse's files; nothing written`);

// Every finished game of the last build is kept, even when a newer file leaves it out (it is reported).
const dataDir = fileURLToPath(new URL("../data/", import.meta.url));
const cachePath = `${dataDir}nfl-${year}.json`;
const prior = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : { games: [] };
const diff = diffSeason(prior, built);
const keptFromBefore = (prior.games ?? []).filter((g) => diff.dropped.includes(g.id)).map(({ v: _schema, ...g }) => g);
const games = [...built.games, ...keptFromBefore].sort((a, b) => a.week - b.week || a.id.localeCompare(b.id));

const scores = scoreSeason(games, built.pos);
const season = { ...built, games, keptFromBefore: keptFromBefore.map((g) => g.id), scores };

if (jsonOut) {
  writeFileSync(jsonOut, JSON.stringify(season));
} else {
  if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });
  // The cache keeps its schema marker (4: built from nflverse; 3 was ESPN's).
  writeFileSync(cachePath, JSON.stringify({ games: games.map((g) => ({ v: 4, ...g })) }));
  const header = `// Generated by \`npm run nfl:update\` (scripts/nfl-build.mjs, from nflverse). Do not edit by hand. The site reads the
// newer of this file and the copy nfl-season.yml keeps in the database (nfl-season.server.ts).
import type { GameRec, NflScores, Pos } from "./nfl-model.ts";

export type NflSeason = {
  year: number;
  builtAt: string;
  throughWeek: number;
  /** The newest finished game's kickoff (UTC ISO); absent in files built before 2026-12-20. */
  newestKickoff?: string | null;
  source?: string;
  /** The weekly roster file's newest week, which rosterTeam and reserve are read from. */
  rosterWeek?: number;
  pos: Record<string, Pos>;
  rosterTeam: Record<string, string>;
  /** Backs, receivers and tight ends on a reserve list (injured reserve, PUP, non-football injury) in rosterWeek. */
  reserve?: Record<string, { team: string; name: string }>;
  /** Finished games with a score but no player rows yet, left for the next build. */
  leftOut?: string[];
  keptFromBefore?: string[];
  scores: NflScores | null;
  games: GameRec[];
};

export const nflSeason: NflSeason = `;
  const out = fileURLToPath(new URL("../src/lib/nfl-season.ts", import.meta.url));
  writeFileSync(out, `${header}${JSON.stringify(season)};\n`);
  console.log(`Wrote ${out}`);
}

console.log(`${year} season: ${games.length} finished games through week ${season.throughWeek} (newest kickoff ${season.newestKickoff}); ${diff.added.length} new, ${diff.changed.length} changed, ${keptFromBefore.length} kept from the last build; ${built.leftOut.length} finished without player rows yet.`);
console.log(`${Object.keys(built.pos).length} backs, receivers and tight ends; ${Object.keys(built.rosterTeam).length} on a team in roster week ${built.rosterWeek}, ${Object.keys(built.reserve).length} on a reserve list.`);
if (scores) {
  const pc = (t) => `${((100 * t.hits) / Math.max(1, t.n)).toFixed(0)}% of ${t.n}`;
  console.log(`Scored weeks ${scores.fromWeek} to ${scores.toWeek}, each from earlier weeks only. Picking at random: RB ${(100 * scores.random1.RB).toFixed(0)}%, WR ${(100 * scores.random1.WR).toFixed(0)}%, TE ${(100 * scores.random1.TE).toFixed(0)}%.`);
  for (const v of scores.variants) console.log(`${v.variant.padEnd(28)} miss ${v.miss.toFixed(2)} over ${v.cases}  |  best in game: RB ${pc(v.top1.RB)}  WR ${pc(v.top1.WR)}  TE ${pc(v.top1.TE)}${v.variant === scores.best ? "  <- used" : ""}`);
}
