// The season file's builder (nfl2, 2026-12-20). The NFL tab's box scores (data/nfl-<year>.json and the generated
// src/lib/nfl-season.ts) were built from ESPN's site API until ESPN refused this site; the build then stopped at its
// first request and the file stayed at week 12 (built 2026-12-01, 179 games). It is now built from the nflverse release
// files the site already reads (github.com/nflverse/nflverse-data, CC BY 4.0, no key):
//   schedules/games.csv.gz                     game, week, kickoff (US Eastern), teams, final score, closing spread and
//                                              total, roof, and ESPN's own game id (column "espn")
//   stats_player/stats_player_week_<y>.csv.gz  each player's carries, rushing yards and touchdowns, targets, catches,
//                                              receiving yards and touchdowns, and passes thrown, per game
//   pbp/play_by_play_<y>.csv.gz                carries and targets that started inside the opponent's 20 (red zone)
//   weekly_rosters/roster_weekly_<y>.csv.gz    each player's position, team and roster status by week, and his ESPN id
//
// IDS. Rows built before keep joining: a game keeps ESPN's id when the schedule names it (column "espn"), a player
// keeps ESPN's id when the roster file names it (column "espn_id"); only a game or player with no ESPN id takes the
// nflverse id. Team abbreviations stay as the file always wrote them (ESPN's LAR and WSH; nflverse writes LA and WAS).
//
// Pure: text in, records out; no request and no clock here (the caller passes the build time).

/** nflverse -> the season file's abbreviations (the file was built from ESPN, which writes the Rams and Commanders so). */
export const TO_SEASON = { LA: "LAR", WAS: "WSH" };
export const seasonTeam = (t) => TO_SEASON[t] ?? t;

/** A CSV text as rows of cells (quoted cells, doubled quotes and newlines inside quotes handled). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Rows as objects keyed by the header. Throws when a needed column is missing (a renamed column must stop the build). */
export function table(text, need, what) {
  const rows = parseCsv(text);
  const head = rows.shift() ?? [];
  const missing = need.filter((n) => !head.includes(n));
  if (missing.length) throw new Error(`${what}: missing column(s) ${missing.join(", ")}`);
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

/**
 * Only the named columns of a large CSV (the play-by-play file has about 370), as objects. One pass; the cells of
 * other columns are skipped without being built. Throws when a needed column is missing.
 */
export function pickCsv(text, need, what) {
  const nl = text.indexOf("\n");
  const head = parseCsv(text.slice(0, nl < 0 ? text.length : nl))[0] ?? [];
  const idx = need.map((n) => head.indexOf(n));
  const missing = need.filter((_, i) => idx[i] < 0);
  if (missing.length) throw new Error(`${what}: missing column(s) ${missing.join(", ")}`);
  const want = new Map(idx.map((ix, i) => [ix, need[i]]));
  const rows = [];
  let col = 0;
  let cur = {};
  let cell = "";
  let quoted = false;
  let keep = want.has(0);
  const endCell = () => {
    if (keep) cur[want.get(col)] = cell;
    cell = "";
    col++;
    keep = want.has(col);
  };
  for (let i = nl + 1; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          if (keep) cell += '"';
          i++;
        } else quoted = false;
      } else if (keep) cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") endCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endCell();
      if (col > 1) rows.push(cur);
      cur = {};
      col = 0;
      keep = want.has(0);
    } else if (keep) cell += c;
  }
  if (col > 0 || cell !== "") {
    endCell();
    rows.push(cur);
  }
  return rows;
}

const n0 = (x) => {
  const v = Number(x);
  return Number.isFinite(v) ? v : 0;
};
const nOrNull = (x) => (x === "" || x == null || x === "NA" ? null : Number.isFinite(Number(x)) ? Number(x) : null);

/**
 * A kickoff in US Eastern time (the schedule's gameday and gametime) as a UTC instant. The schedule writes local New
 * York time; the offset (4 or 5 hours) is read from the time-zone database for that day, never assumed.
 */
export function easternToUtc(gameday, gametime) {
  const [y, m, d] = String(gameday).split("-").map(Number);
  const [hh, mm] = String(gametime || "13:00").split(":").map(Number);
  if (![y, m, d, hh, mm].every(Number.isFinite)) return null;
  const asUtc = Date.UTC(y, m - 1, d, hh, mm);
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  for (const offset of [4, 5]) {
    const t = asUtc + offset * 3600_000;
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    if (Number(p.year) === y && Number(p.month) === m && Number(p.day) === d && Number(p.hour) === hh && Number(p.minute) === mm) return t;
  }
  return null;
}

export const GAME_COLS = ["game_id", "season", "game_type", "week", "gameday", "gametime", "away_team", "away_score", "home_team", "home_score", "spread_line", "total_line", "roof", "espn"];
export const STAT_COLS = ["player_id", "player_display_name", "team", "game_id", "week", "season_type", "carries", "rushing_yards", "rushing_tds", "targets", "receptions", "receiving_yards", "receiving_tds", "attempts"];
export const ROSTER_COLS = ["season", "team", "position", "status", "full_name", "gsis_id", "espn_id", "week"];
export const PBP_COLS = ["game_id", "play_type", "yardline_100", "rusher_player_id", "receiver_player_id", "touchdown", "td_player_id", "two_point_attempt", "interception", "posteam", "passer_player_id", "pass_attempt", "sack"];

/**
 * Each side's quarterback in each game from play-by-play (register 2026-12-20-nfl2-qb-starter-from-play-by-play): the
 * passer with the most pass attempts for that side (pass_attempt 1, not a sack, not a two-point try); a tie goes to the
 * passer who took the side's first dropback in play order (his first play as passer, sacks included). The schedule's
 * named starter was wrong for 20 of 422 sides of 2026 (12 named quarterbacks threw no pass). Rows in file order.
 * Returns a Map of "game_id|posteam" (nflverse team codes) to { gsis, attempts }.
 */
export function startersFrom(pbpRows) {
  const sides = new Map();
  pbpRows.forEach((p, i) => {
    const pid = p.passer_player_id;
    if (!pid || pid === "NA" || !p.posteam || p.posteam === "NA") return;
    const key = `${p.game_id}|${p.posteam}`;
    const side = sides.get(key) ?? new Map();
    const cell = side.get(pid) ?? { att: 0, first: i };
    if (p.pass_attempt === "1" && p.sack !== "1" && p.two_point_attempt !== "1") cell.att += 1;
    side.set(pid, cell);
    sides.set(key, side);
  });
  const out = new Map();
  for (const [key, side] of sides) {
    let best = null;
    for (const [gsis, c] of side) if (!best || c.att > best.attempts || (c.att === best.attempts && c.first < best.first)) best = { gsis, attempts: c.att, first: c.first };
    if (best && best.attempts > 0) out.set(key, { gsis: best.gsis, attempts: best.attempts });
  }
  return out;
}

/** Finished regular-season games of one season from the schedule, oldest first. */
export function finishedGames(rows, season) {
  return rows
    .filter((r) => Number(r.season) === season && r.game_type === "REG" && r.home_score !== "" && r.away_score !== "" && r.home_score !== "NA")
    .sort((a, b) => Number(a.week) - Number(b.week) || a.game_id.localeCompare(b.game_id));
}

/**
 * Red-zone looks per game and player (gsis id): carries and targets on plays that started inside the opponent's 20,
 * and touchdowns scored by that player on them. The same rule the ESPN build used: a run or a pass that was not
 * intercepted; two-point tries, penalties with no play, kneels and spikes are not looks.
 */
export function redZoneFrom(pbpRows) {
  const out = new Map();
  for (const p of pbpRows) {
    if (p.play_type !== "run" && p.play_type !== "pass") continue;
    if (p.two_point_attempt === "1" || p.interception === "1") continue;
    const yl = nOrNull(p.yardline_100);
    if (yl == null || yl > 20) continue;
    const pid = p.play_type === "run" ? p.rusher_player_id : p.receiver_player_id;
    if (!pid || pid === "NA") continue;
    const key = `${p.game_id}|${pid}`;
    const cell = out.get(key) ?? { rz: 0, rztd: 0 };
    cell.rz += 1;
    if (p.touchdown === "1" && p.td_player_id === pid) cell.rztd += 1;
    out.set(key, cell);
  }
  return out;
}

/**
 * Each player's ESPN id, position and team from the weekly roster file: the newest week a player appears in gives
 * his position and team. `active`: players on the active roster or inactive for the game in the newest week of the
 * file (status ACT or INA), by ESPN id where there is one. `reserve`: players on a reserve list in the newest week
 * (status RES: injured reserve, PUP, non-football injury), with the roster's own code, so the tab can say they are out.
 */
export function rosterIndex(rows, season) {
  const mine = rows.filter((r) => Number(r.season) === season);
  const espn = new Map();
  const newest = new Map();
  for (const r of mine) {
    if (!r.gsis_id) continue;
    const e = String(r.espn_id ?? "").replace(/\.0$/, "");
    if (e && e !== "NA") espn.set(r.gsis_id, e);
    const cur = newest.get(r.gsis_id);
    if (!cur || Number(r.week) >= Number(cur.week)) newest.set(r.gsis_id, r);
  }
  const lastWeek = Math.max(0, ...mine.map((r) => Number(r.week) || 0));
  return { espn, newest, lastWeek };
}

const SKILL = new Set(["RB", "WR", "TE"]);

/**
 * The season record the NFL tab reads: every finished game with its box-score lines, plus positions and today's teams.
 * `prior` (the file as last built) is only used to report what changed; no figure is copied from it.
 */
export function buildSeason({ season, scheduleText, statsText, rosterText, pbpRows, builtAt }) {
  const games = finishedGames(table(scheduleText, GAME_COLS, "schedule"), season);
  const stats = table(statsText, STAT_COLS, "player stats").filter((r) => r.season_type === "REG" || r.season_type === "");
  const roster = rosterIndex(table(rosterText, ROSTER_COLS, "weekly rosters"), season);
  const rz = redZoneFrom(pbpRows);
  const starters = startersFrom(pbpRows);
  const pidOf = (gsis) => roster.espn.get(gsis) ?? gsis;
  const byGame = new Map();
  for (const s of stats) {
    const list = byGame.get(s.game_id) ?? [];
    list.push(s);
    byGame.set(s.game_id, list);
  }
  const out = [];
  const leftOut = [];
  for (const g of games) {
    const lines = byGame.get(g.game_id) ?? [];
    if (!lines.length) {
      // A final score with no player rows yet (the statistics file trails the schedule by hours): left for the next build.
      leftOut.push(g.game_id);
      continue;
    }
    const home = seasonTeam(g.home_team);
    const away = seasonTeam(g.away_team);
    const passers = {};
    const rows = [];
    for (const s of lines) {
      const team = seasonTeam(s.team);
      const att = n0(s.attempts);
      if (att > 0 && (!passers[team] || att > passers[team].attempts)) passers[team] = { pid: pidOf(s.player_id), name: s.player_display_name, attempts: att, gsis: s.player_id };
      const ra = n0(s.carries);
      const tgt = n0(s.targets);
      const rec = n0(s.receptions);
      if (ra === 0 && tgt === 0 && rec === 0) continue;
      const red = rz.get(`${g.game_id}|${s.player_id}`) ?? { rz: 0, rztd: 0 };
      rows.push({ pid: pidOf(s.player_id), name: s.player_display_name, team, ra, ry: n0(s.rushing_yards), rtd: n0(s.rushing_tds), tgt, rec, recy: n0(s.receiving_yards), rectd: n0(s.receiving_tds), rz: red.rz, rztd: red.rztd });
    }
    const kickoff = easternToUtc(g.gameday, g.gametime);
    const spread = nOrNull(g.spread_line);
    const espnId = String(g.espn ?? "").replace(/\.0$/, "");
    // The side's quarterback from play-by-play (startersFrom); the weekly statistics' most attempts only where the
    // play-by-play has no passer for the side yet. gsis is the id the schedule's home_qb_id / away_qb_id use.
    const nameOf = new Map(lines.map((s) => [s.player_id, s.player_display_name]));
    const qbOf = (t, raw) => {
      const st = starters.get(`${g.game_id}|${raw}`);
      if (st) return { pid: pidOf(st.gsis), name: nameOf.get(st.gsis) ?? st.gsis, gsis: st.gsis };
      return passers[t] ? { pid: passers[t].pid, name: passers[t].name, gsis: passers[t].gsis } : undefined;
    };
    out.push({
      id: espnId && espnId !== "NA" ? espnId : g.game_id,
      gameId: g.game_id,
      date: kickoff == null ? g.gameday : new Date(kickoff).toISOString().slice(0, 10),
      kickoff: kickoff == null ? null : new Date(kickoff).toISOString(),
      week: Number(g.week),
      home,
      away,
      homePts: n0(g.home_score),
      awayPts: n0(g.away_score),
      total: nOrNull(g.total_line),
      // nflverse's spread_line is the points the home side is favoured by; the file's homeSpread is negative when the home side is favoured.
      homeSpread: spread == null ? null : spread === 0 ? 0 : -spread,
      indoor: g.roof === "dome" || g.roof === "closed",
      qb: { home: qbOf(home, g.home_team), away: qbOf(away, g.away_team) },
      lines: rows.sort((a, b) => a.team.localeCompare(b.team) || b.ra + b.tgt - (a.ra + a.tgt) || a.pid.localeCompare(b.pid)),
    });
  }
  const pos = {};
  const rosterTeam = {};
  const reserve = {};
  for (const [gsis, r] of roster.newest) {
    if (!SKILL.has(r.position)) continue;
    const pid = pidOf(gsis);
    pos[pid] = r.position;
    if (Number(r.week) !== roster.lastWeek) continue;
    if (r.status === "ACT" || r.status === "INA") rosterTeam[pid] = seasonTeam(r.team);
    else if (r.status === "RES") reserve[pid] = { team: seasonTeam(r.team), name: r.full_name };
  }
  out.sort((a, b) => a.week - b.week || a.id.localeCompare(b.id));
  const throughWeek = Math.max(0, ...out.map((g) => g.week));
  const newestKickoff = out.map((g) => g.kickoff).filter(Boolean).sort().pop() ?? null;
  return {
    year: season,
    builtAt,
    throughWeek,
    newestKickoff,
    source: "nflverse (github.com/nflverse/nflverse-data, CC BY 4.0): schedules, stats_player_week, play_by_play, weekly_rosters",
    rosterWeek: roster.lastWeek,
    pos,
    rosterTeam,
    reserve,
    leftOut,
    games: out,
  };
}

/** What changed against the file as last built: games added, and stored games whose score or teams differ. */
export function diffSeason(prior, next) {
  const before = new Map((prior?.games ?? []).map((g) => [g.id, g]));
  const added = next.games.filter((g) => !before.has(g.id)).map((g) => g.id);
  const changed = [];
  for (const g of next.games) {
    const b = before.get(g.id);
    if (!b) continue;
    if (b.homePts !== g.homePts || b.awayPts !== g.awayPts || b.home !== g.home || b.away !== g.away || b.week !== g.week) changed.push(g.id);
  }
  const dropped = [...before.keys()].filter((id) => !next.games.some((g) => g.id === id));
  return { added, changed, dropped };
}
