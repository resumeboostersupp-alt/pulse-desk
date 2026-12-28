// DFS salaries and player pools: reading, storing and grading (pure parts in dfs.ts).
//
//   www.dailyfantasyfuel.com   the ONE reader for this host. Eight pages (NFL, NBA, NHL, MLB x DraftKings, FanDuel),
//                              each read at most once every 2 hours, and only by the collector (a page view never
//                              asks the host anything). Plain User-Agent, a timeout per request, failure-silent. Its
//                              robots file disallows only /lineup/*. A 403, 418, 429 or 451, or a bot-check page,
//                              STOPS the whole host: nothing is asked again until the owner clears kv "dfs-reader"
//                              (stopped). The refusal is recorded there and shown on the page.
//   api-web.nhle.com           the host the site's hockey reader already reads: for grading only, after an NHL slate's
//                              games are final, /v1/score/<day> and /v1/gamecenter/<id>/boxscore.
//   github.com (nflverse)      the release file the site's player-usage reader already reads
//                              (stats_player_week_<season>.csv.gz): for grading only, after an NFL slate's games.
//   kv nfl-desk-core           the site's stored NFL schedule (kickoffs, finals), read only.
//   kv feed:sports-nhl         the site's stored NHL week (start times), read only.
//
// Never asked: any draftkings.com host (api.draftkings.com answered 403; www.draftkings.com's robots file disallows its
// contest and lineup pages), ESPN and cdn.nba.com (both refused on 2026-12-07), so NBA slates are stored but not graded.
import { readCsv, seasonFor, statsUrl, NflverseRefused, type FetchLike } from "./outside/nflverse-usage.ts";
import {
  DFF_HOST,
  DFF_SOURCE,
  DFS_REGISTER_ID,
  DFS_SITES,
  DFS_SPORTS,
  GRADED_SPORTS,
  baselineK,
  dffUrl,
  dkNflPoints,
  dkNhlGoalie,
  dkNhlSkater,
  easternDate,
  isChallenge,
  nameKey,
  nflTeam,
  nhlTeam,
  parseDffPage,
  scoreSlate,
  sportVerdict,
  toiSeconds,
  type DfsSite,
  type DfsSport,
  type DffPage,
  type GradedSlate,
  type SportVerdict,
} from "./dfs.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const DFS_UA = "PulseDesk/1.0 (personal research)";
export const READER_KEY = "dfs-reader";
export const DFS_REFRESH_MS = 2 * 3600_000;
/** A page that showed no slate (MLB in the off-season) is asked again after 12 hours, not 2. */
export const DFS_EMPTY_REFRESH_MS = 12 * 3600_000;
/** A slate whose games are not final, or whose box scores are not posted, is tried again after 3 hours. */
export const GRADE_RETRY_MS = 3 * 3600_000;
/** A slate that cannot be graded within 10 days of its date is dropped (and counted). */
export const GRADE_GIVE_UP_DAYS = 10;
const REFUSED = new Set([403, 418, 429, 451]);
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type PageState = { at?: number; rows?: number; status?: number; note?: string };
export type ReaderState = {
  pages: Record<string, PageState>;
  /** Set on a refusal or a bot check: the host is not asked again until this is cleared by hand. */
  stopped?: { at: number; status: number | null; url: string; why: string };
  /** nflverse refused the grader: not asked again for a day. */
  nflversePausedAt?: number;
  nhlPausedAt?: number;
};

async function readKv<T>(sql: Sql, key: string): Promise<T | null> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
    return row ? asJson<T>(row.value) : null;
  } catch {
    return null;
  }
}
async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
}
export async function readReader(sql: Sql): Promise<ReaderState> {
  const s = (await readKv<ReaderState>(sql, READER_KEY)) ?? { pages: {} };
  s.pages ??= {};
  return s;
}

export type DffAnswer = { kind: "ok"; html: string } | { kind: "refused"; status: number } | { kind: "challenge"; status: number } | { kind: "failed"; why: string };

/** One request to the DFF host: plain User-Agent, a timeout, never retried. */
export async function fetchDff(url: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<DffAnswer> {
  if (new URL(url).host !== DFF_HOST) return { kind: "failed", why: "not the DFF host" };
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: { "User-Agent": DFS_UA, Accept: "text/html" }, redirect: "manual", signal: AbortSignal.timeout(Math.max(1000, timeoutMs)) });
  } catch (e) {
    return { kind: "failed", why: e instanceof Error ? e.name : "error" };
  }
  if (REFUSED.has(res.status)) return { kind: "refused", status: res.status };
  let html = "";
  try {
    html = await res.text();
  } catch {
    return { kind: "failed", why: "body" };
  }
  if (isChallenge(res.status, html)) return { kind: "challenge", status: res.status };
  if (res.status !== 200) return { kind: "failed", why: `status ${res.status}` };
  return { kind: "ok", html };
}

/** Appends one read of a page: one row per player, keyed by sport, site, slate day, slate code, player and read time. */
export async function storeSnapshot(sql: Sql, page: DffPage, readAt: number): Promise<number> {
  if (!page.slateDate || !page.players.length) return 0;
  const rows = page.players.map((p) => ({
    sport: page.sport,
    site: page.site,
    slate_date: page.slateDate,
    slate_id: page.slateId,
    player_id: p.playerId,
    read_at: new Date(readAt).toISOString(),
    dff_updated_at: page.dffUpdatedAt,
    week: p.week,
    name: p.name,
    first_name: p.firstName,
    last_name: p.lastName,
    pos: p.pos,
    pos_alt: p.posAlt,
    team: p.team,
    opp: p.opp,
    loc: p.loc,
    spread: p.spread,
    over_under: p.overUnder,
    rest: p.rest,
    inj: p.inj,
    team_total: p.teamTotal,
    salary: p.salary,
    opp_rank: p.oppRank,
    l5_avg: p.l5,
    l10_avg: p.l10,
    szn_avg: p.szn,
    proj: p.proj,
    value_proj: p.value,
    starter_flag: p.starter,
    depth_rank: p.depthRank,
    extra: p.extra,
  }));
  await sql.query(
    `insert into dfs_snapshots (sport, site, slate_date, slate_id, player_id, read_at, dff_updated_at, week, name, first_name, last_name, pos, pos_alt, team, opp, loc, spread, over_under, rest, inj, team_total, salary, opp_rank, l5_avg, l10_avg, szn_avg, proj, value_proj, starter_flag, depth_rank, extra)
     select sport, site, slate_date, slate_id, player_id, read_at, dff_updated_at, week, name, first_name, last_name, pos, pos_alt, team, opp, loc, spread, over_under, rest, inj, team_total, salary, opp_rank, l5_avg, l10_avg, szn_avg, proj, value_proj, starter_flag, depth_rank, extra
       from jsonb_to_recordset($1::jsonb) as r(sport text, site text, slate_date date, slate_id text, player_id text, read_at timestamptz, dff_updated_at timestamptz, week integer, name text, first_name text, last_name text, pos text, pos_alt text, team text, opp text, loc text, spread real, over_under real, rest integer, inj text, team_total real, salary integer, opp_rank integer, l5_avg real, l10_avg real, szn_avg real, proj real, value_proj real, starter_flag integer, depth_rank integer, extra jsonb)
     on conflict do nothing`,
    [JSON.stringify(rows)],
  );
  return rows.length;
}

export type DfsDeps = { sql?: Sql; fetch?: typeof fetch; now?: number; budgetMs?: number };

/**
 * The collector's step: reads each due page (oldest first), stores what it finds, and stops the host for good on a
 * refusal or a bot check. Never throws.
 */
export async function collectDfs(deps: DfsDeps = {}): Promise<string> {
  try {
    const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
    const now = deps.now ?? Date.now();
    const fetchImpl = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
    const deadline = Date.now() + (deps.budgetMs ?? 30_000);
    const state = await readReader(sql);
    if (state.stopped) return `dfs paused for good since ${new Date(state.stopped.at).toISOString().slice(0, 16)} (${state.stopped.why}); ${DFF_HOST} not asked until the owner clears it`;
    const due = DFS_SPORTS.flatMap((sport) => DFS_SITES.map((site) => ({ sport, site, key: `${sport}/${site}` })))
      .filter(({ key }) => {
        const p = state.pages[key];
        if (!p?.at) return true;
        return now - p.at >= (p.rows === 0 ? DFS_EMPTY_REFRESH_MS : DFS_REFRESH_MS);
      })
      .sort((a, b) => (state.pages[a.key]?.at ?? 0) - (state.pages[b.key]?.at ?? 0));
    if (!due.length) return "dfs: every page read within 2 hours";
    const notes: string[] = [];
    let stored = 0;
    for (const { sport, site, key } of due) {
      const left = deadline - Date.now();
      if (left < 2000) {
        notes.push(`${due.length - notes.length} pages left for the next pass`);
        break;
      }
      const url = dffUrl(sport, site);
      const answer = await fetchDff(url, fetchImpl, Math.min(12_000, left));
      if (answer.kind === "refused" || answer.kind === "challenge") {
        state.stopped = { at: now, status: answer.status, url, why: answer.kind === "refused" ? `answered ${answer.status}` : `bot check (answer ${answer.status})` };
        await writeKv(sql, READER_KEY, state);
        notes.push(`${key} ${state.stopped.why}: host stopped`);
        break;
      }
      if (answer.kind === "failed") {
        state.pages[key] = { ...state.pages[key], at: now, status: 0, note: answer.why };
        notes.push(`${key} not read (${answer.why})`);
        continue;
      }
      const page = parseDffPage(answer.html, sport, site);
      if (!page) {
        state.pages[key] = { at: now, rows: 0, status: 200, note: "not a projections page" };
        notes.push(`${key} not a projections page`);
        continue;
      }
      const n = await storeSnapshot(sql, page, now).catch(() => -1);
      state.pages[key] = { at: now, rows: page.players.length, status: 200, note: n < 0 ? "store failed" : undefined };
      if (n > 0) stored += n;
      notes.push(`${key} ${page.players.length}`);
    }
    await writeKv(sql, READER_KEY, state);
    return `dfs: stored ${stored} player rows (${notes.join(", ")})`;
  } catch (e) {
    return `dfs skipped: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`;
  }
}

// ---------------------------------------------------------------- grading (DraftKings only)

type SnapRow = { player_id: string; name: string; first_name: string; last_name: string; pos: string; team: string; opp: string; salary: number | null; proj: number | null; week: number | null; read_at: string };
type Candidate = { sport: DfsSport; slate_date: string; slate_id: string };
type Finals = { lockAt: number; teams: Set<string> } | { wait: string } | { drop: string };

/** The slate's frozen snapshot: the last DraftKings read before the lock. */
async function frozenRows(sql: Sql, c: Candidate, lockAt: number): Promise<SnapRow[]> {
  return (await sql.query(
    `select player_id, name, first_name, last_name, pos, team, opp, salary, proj, week, read_at::text as read_at
       from dfs_snapshots
      where sport = $1 and site = 'draftkings' and slate_date = $2::date and slate_id = $3
        and read_at = (select max(read_at) from dfs_snapshots where sport = $1 and site = 'draftkings' and slate_date = $2::date and slate_id = $3 and read_at < $4::timestamptz)`,
    [c.sport, c.slate_date, c.slate_id, new Date(lockAt).toISOString()],
  )) as SnapRow[];
}

async function slateTeams(sql: Sql, c: Candidate): Promise<string[]> {
  const rows = (await sql.query(`select distinct team, opp from dfs_snapshots where sport = $1 and site = 'draftkings' and slate_date = $2::date and slate_id = $3`, [c.sport, c.slate_date, c.slate_id])) as Array<{ team: string; opp: string }>;
  return [...new Set(rows.flatMap((r) => [r.team, r.opp]).filter(Boolean))];
}

type NflCoreLite = { matchups?: Array<{ day: string; week: number; season: number; kickoff: number | null; played: boolean; home: { team: string }; away: { team: string } }> };

/** NFL: the slate's games from the stored schedule; their lock (first kickoff) once every one is final. */
async function nflFinals(sql: Sql, c: Candidate): Promise<Finals & { week?: number; season?: number }> {
  const core = (await readKv<{ data?: NflCoreLite }>(sql, "nfl-desk-core"))?.data;
  const teams = new Set((await slateTeams(sql, c)).map(nflTeam));
  const games = (core?.matchups ?? []).filter((m) => m.day === c.slate_date && (teams.has(m.home.team) || teams.has(m.away.team)));
  if (!games.length) return { wait: "the stored NFL schedule does not list this slate's games" };
  if (games.some((g) => !g.played)) return { wait: "games not final" };
  const kicks = games.map((g) => g.kickoff).filter((k): k is number => typeof k === "number");
  if (!kicks.length) return { drop: "no kickoff times" };
  return { lockAt: Math.min(...kicks), teams: new Set(games.flatMap((g) => [g.home.team, g.away.team])), week: games[0].week, season: games[0].season };
}

/** nflverse weekly statistics for one week and a set of teams, as DraftKings points keyed team|name. */
async function nflActuals(season: number, week: number, teams: Set<string>, fetchImpl: FetchLike, budgetMs: number): Promise<Map<string, number> | null> {
  const out = new Map<string, number>();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), budgetMs);
  try {
    const got = await readCsv(
      statsUrl(season),
      (col) => {
        const c = Object.fromEntries(["player_display_name", "team", "week", "season_type", "passing_yards", "passing_tds", "passing_interceptions", "rushing_yards", "rushing_tds", "receptions", "receiving_yards", "receiving_tds", "sack_fumbles_lost", "rushing_fumbles_lost", "receiving_fumbles_lost", "passing_2pt_conversions", "rushing_2pt_conversions", "receiving_2pt_conversions", "special_teams_tds", "fumble_recovery_tds"].map((n) => [n, col(n)]));
        const v = (row: string[], n: string) => {
          const x = Number(row[c[n]] ?? "");
          return c[n] >= 0 && Number.isFinite(x) ? x : 0;
        };
        return (row) => {
          if (Number(row[c.week]) !== week) return;
          const team = (row[c.team] ?? "").toUpperCase();
          if (!teams.has(team)) return;
          const pts = dkNflPoints({
            passYds: v(row, "passing_yards"),
            passTd: v(row, "passing_tds"),
            int: v(row, "passing_interceptions"),
            rushYds: v(row, "rushing_yards"),
            rushTd: v(row, "rushing_tds"),
            rec: v(row, "receptions"),
            recYds: v(row, "receiving_yards"),
            recTd: v(row, "receiving_tds"),
            fumLost: v(row, "sack_fumbles_lost") + v(row, "rushing_fumbles_lost") + v(row, "receiving_fumbles_lost"),
            twoPt: v(row, "passing_2pt_conversions") + v(row, "rushing_2pt_conversions") + v(row, "receiving_2pt_conversions"),
            stTd: v(row, "special_teams_tds"),
            fumRecTd: v(row, "fumble_recovery_tds"),
          });
          out.set(`${team}|${nameKey(row[c.player_display_name] ?? "")}`, pts);
        };
      },
      { fetch: fetchImpl, signal: stop.signal },
    );
    if (got === "missing") return null;
  } finally {
    clearTimeout(timer);
  }
  return out;
}

type NhlScoreGame = { id: number; gameState: string; gameScheduleState?: string; startTimeUTC: string; homeTeam: { abbrev: string }; awayTeam: { abbrev: string } };
type NhlBoxPlayer = { name?: { default?: string }; goals?: number; assists?: number; sog?: number; blockedShots?: number; decision?: string; saves?: number; goalsAgainst?: number; toi?: string };
type NhlBox = { awayTeam?: { abbrev: string }; homeTeam?: { abbrev: string }; playerByGameStats?: Record<"awayTeam" | "homeTeam", { forwards?: NhlBoxPlayer[]; defense?: NhlBoxPlayer[]; goalies?: NhlBoxPlayer[] }> };

class NhlRefused extends Error {}
async function nhlGet<T>(url: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<T | null> {
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: { "User-Agent": DFS_UA, Accept: "application/json" }, signal: AbortSignal.timeout(Math.max(1000, timeoutMs)) });
  } catch {
    return null;
  }
  if (REFUSED.has(res.status)) throw new NhlRefused(String(res.status));
  if (res.status !== 200) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** The NHL box-score key for a player: team | first initial | last name ("W. Smith" in the box score). */
export const nhlKey = (team: string, first: string, last: string) => `${team}|${nameKey(first).slice(0, 1)}|${nameKey(last)}`;
function nhlBoxKey(team: string, shown: string): string {
  const m = shown.match(/^\s*([^.\s]+)\.\s*(.+)$/);
  return m ? nhlKey(team, m[1], m[2]) : nhlKey(team, "", shown);
}

/** NHL: the slate's games from the NHL's own day page; DraftKings points from each final game's box score. */
async function nhlGrade(c: Candidate, slateTeamsDff: string[], fetchImpl: typeof fetch, deadline: number): Promise<{ finals: Finals; actuals?: Map<string, number> }> {
  const teams = new Set(slateTeamsDff.map(nhlTeam));
  const day = await nhlGet<{ games?: NhlScoreGame[] }>(`https://api-web.nhle.com/v1/score/${c.slate_date}`, fetchImpl, Math.min(10_000, deadline - Date.now()));
  if (!day?.games) return { finals: { wait: "the NHL day was not readable" } };
  const games = day.games.filter((g) => teams.has(g.homeTeam.abbrev) || teams.has(g.awayTeam.abbrev)).filter((g) => (g.gameScheduleState ?? "OK") === "OK");
  if (!games.length) return { finals: { drop: "the NHL lists none of this slate's games that day" } };
  if (games.some((g) => g.gameState !== "OFF" && g.gameState !== "FINAL")) return { finals: { wait: "games not final" } };
  const lockAt = Math.min(...games.map((g) => Date.parse(g.startTimeUTC)).filter(Number.isFinite));
  const actuals = new Map<string, number>();
  for (const g of games) {
    if (deadline - Date.now() < 1500) return { finals: { wait: "out of time reading box scores" } };
    const box = await nhlGet<NhlBox>(`https://api-web.nhle.com/v1/gamecenter/${g.id}/boxscore`, fetchImpl, Math.min(10_000, deadline - Date.now()));
    if (!box?.playerByGameStats) return { finals: { wait: `box score ${g.id} not readable yet` } };
    for (const side of ["awayTeam", "homeTeam"] as const) {
      const team = box[side]?.abbrev ?? (side === "homeTeam" ? g.homeTeam.abbrev : g.awayTeam.abbrev);
      const st = box.playerByGameStats[side] ?? {};
      for (const p of [...(st.forwards ?? []), ...(st.defense ?? [])]) {
        actuals.set(nhlBoxKey(team, p.name?.default ?? ""), dkNhlSkater({ goals: p.goals ?? 0, assists: p.assists ?? 0, sog: p.sog ?? 0, blocks: p.blockedShots ?? 0 }));
      }
      for (const p of st.goalies ?? []) {
        const toi = toiSeconds(p.toi);
        if (toi === 0) continue; // dressed, did not play
        actuals.set(nhlBoxKey(team, p.name?.default ?? ""), dkNhlGoalie({ decision: p.decision ?? null, saves: p.saves ?? 0, goalsAgainst: p.goalsAgainst ?? 0, toiSeconds: toi }));
      }
    }
  }
  return { finals: { lockAt, teams: new Set(games.flatMap((g) => [g.homeTeam.abbrev, g.awayTeam.abbrev])) }, actuals };
}

async function writeGrade(sql: Sql, c: Candidate, g: { status: string; note: string; lockAt?: number | null; frozenAt?: string | null; score?: ReturnType<typeof scoreSlate> | null; k?: number | null; unmatched?: number | null; players?: unknown[]; graded?: boolean }, now: number) {
  const s = g.score ?? null;
  await sql.query(
    `insert into dfs_slate_grades (sport, site, slate_date, slate_id, status, tried_at, graded_at, lock_at, frozen_read_at, n, unmatched, rho_proj, rho_salary, mae_proj, mae_salary, k, sum_actual, sum_salary, note, players)
     values ($1, 'draftkings', $2::date, $3, $4, $5::timestamptz, $6::timestamptz, $7::timestamptz, $8::timestamptz, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb)
     on conflict (sport, site, slate_date, slate_id) do update set status = excluded.status, tried_at = excluded.tried_at, graded_at = excluded.graded_at, lock_at = excluded.lock_at, frozen_read_at = excluded.frozen_read_at,
       n = excluded.n, unmatched = excluded.unmatched, rho_proj = excluded.rho_proj, rho_salary = excluded.rho_salary, mae_proj = excluded.mae_proj, mae_salary = excluded.mae_salary, k = excluded.k,
       sum_actual = excluded.sum_actual, sum_salary = excluded.sum_salary, note = excluded.note, players = excluded.players
     where dfs_slate_grades.status = 'waiting'`,
    [c.sport, c.slate_date, c.slate_id, g.status, new Date(now).toISOString(), g.graded ? new Date(now).toISOString() : null, g.lockAt != null ? new Date(g.lockAt).toISOString() : null, g.frozenAt ?? null, s?.n ?? null, g.unmatched ?? null, s?.rhoProj ?? null, s?.rhoSalary ?? null, s?.maeProj ?? null, s?.maeSalary ?? null, g.k ?? null, s?.sumActual ?? null, s?.sumSalary ?? null, g.note, JSON.stringify(g.players ?? [])],
  );
}

/**
 * The collector's grading step: at most one NFL and one NHL slate a pass. Waits (and tries again after 3 hours) while
 * games are not final or box scores are not posted; drops a slate after 10 days. Never throws.
 */
export async function gradeDfs(deps: DfsDeps = {}): Promise<string> {
  try {
    const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
    const now = deps.now ?? Date.now();
    const fetchImpl = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
    const deadline = Date.now() + (deps.budgetMs ?? 25_000);
    const today = easternDate(now);
    const state = await readReader(sql);
    const open = (await sql.query(
      `select s.sport, s.slate_date::text as slate_date, s.slate_id
         from (select distinct sport, slate_date, slate_id from dfs_snapshots where site = 'draftkings' and sport = any($1::text[]) and slate_date <= $2::date) s
         left join dfs_slate_grades g on g.sport = s.sport and g.site = 'draftkings' and g.slate_date = s.slate_date and g.slate_id = s.slate_id
        where g.sport is null or (g.status = 'waiting' and g.tried_at < $3::timestamptz)
        order by s.slate_date, s.sport, s.slate_id`,
      [GRADED_SPORTS as unknown as string[], today, new Date(now - GRADE_RETRY_MS).toISOString()],
    )) as Candidate[];
    const notes: string[] = [];
    const done = new Set<string>();
    for (const c of open) {
      if (done.has(c.sport) || deadline - Date.now() < 3000) continue;
      done.add(c.sport);
      const age = (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${c.slate_date}T12:00:00Z`)) / 86400_000;
      const wait = async (why: string) => {
        if (age > GRADE_GIVE_UP_DAYS) {
          await writeGrade(sql, c, { status: "dropped", note: `not gradable within ${GRADE_GIVE_UP_DAYS} days: ${why}` }, now);
          notes.push(`${c.sport} ${c.slate_date} dropped (${why})`);
        } else {
          await writeGrade(sql, c, { status: "waiting", note: why }, now);
          notes.push(`${c.sport} ${c.slate_date} waiting (${why})`);
        }
      };
      let lockAt: number;
      let actuals: Map<string, number> | null = null;
      let keyOf: (r: SnapRow) => string;
      if (c.sport === "nfl") {
        const f = await nflFinals(sql, c);
        if ("wait" in f) {
          await wait(f.wait);
          continue;
        }
        if ("drop" in f) {
          await writeGrade(sql, c, { status: "dropped", note: f.drop }, now);
          continue;
        }
        const paused = [state.nflversePausedAt, (await readKv<{ pausedAt?: number }>(sql, "nflverse-usage"))?.pausedAt, (await readKv<{ pausedAt?: number }>(sql, "nfl-desk-core"))?.pausedAt].some((p) => p != null && now - p < 86400_000);
        if (paused) {
          await wait("GitHub turned a request down within the last day");
          continue;
        }
        lockAt = f.lockAt;
        try {
          actuals = await nflActuals(f.season ?? seasonFor(lockAt), f.week ?? 0, f.teams, fetchImpl as unknown as FetchLike, Math.max(2000, Math.min(20_000, deadline - Date.now() - 1000)));
        } catch (e) {
          if (e instanceof NflverseRefused) {
            state.nflversePausedAt = now;
            await writeKv(sql, READER_KEY, state);
          }
          await wait(e instanceof NflverseRefused ? "GitHub turned the statistics file down" : "the statistics file was not readable");
          continue;
        }
        const teamsWithRows = new Set([...(actuals?.keys() ?? [])].map((k) => k.split("|")[0]));
        if (!actuals || [...f.teams].some((t) => !teamsWithRows.has(t))) {
          await wait("nflverse has not posted this week's statistics for every slate team yet");
          continue;
        }
        keyOf = (r) => `${nflTeam(r.team)}|${nameKey(r.name)}`;
      } else {
        if (state.nhlPausedAt != null && now - state.nhlPausedAt < 86400_000) {
          await wait("the NHL turned a request down within the last day");
          continue;
        }
        let got: Awaited<ReturnType<typeof nhlGrade>>;
        try {
          got = await nhlGrade(c, await slateTeams(sql, c), fetchImpl, deadline);
        } catch (e) {
          if (e instanceof NhlRefused) {
            state.nhlPausedAt = now;
            await writeKv(sql, READER_KEY, state);
            await wait("the NHL turned a request down");
            continue;
          }
          throw e;
        }
        if ("wait" in got.finals) {
          await wait(got.finals.wait);
          continue;
        }
        if ("drop" in got.finals) {
          await writeGrade(sql, c, { status: "dropped", note: got.finals.drop }, now);
          continue;
        }
        lockAt = got.finals.lockAt;
        actuals = got.actuals ?? new Map();
        keyOf = (r) => nhlKey(nhlTeam(r.team), r.first_name || r.name.split(" ")[0], r.last_name || r.name.split(" ").slice(1).join(" "));
      }
      const frozen = await frozenRows(sql, c, lockAt);
      if (!frozen.length) {
        await writeGrade(sql, c, { status: "no pre-lock read", note: "no read of this slate before its first game started", lockAt, graded: true }, now);
        notes.push(`${c.sport} ${c.slate_date} no pre-lock read`);
        continue;
      }
      const scored: Array<{ id: string; name: string; team: string; pos: string; salary: number; proj: number; actual: number }> = [];
      let unmatched = 0;
      for (const r of frozen) {
        if (r.salary == null || r.proj == null) continue;
        if (c.sport === "nfl" && (r.pos === "DST" || r.pos === "K")) continue; // not in nflverse's player file
        const a = actuals!.get(keyOf!(r));
        if (a == null) {
          unmatched++;
          continue;
        }
        scored.push({ id: r.player_id, name: r.name, team: r.team, pos: r.pos, salary: r.salary, proj: r.proj, actual: a });
      }
      const earlier = (await sql.query(`select sum_actual, sum_salary from dfs_slate_grades where sport = $1 and site = 'draftkings' and status = 'graded' and slate_date < $2::date`, [c.sport, c.slate_date])) as Array<{ sum_actual: number | null; sum_salary: number | null }>;
      const k = baselineK(c.sport, earlier.map((e) => ({ sumActual: Number(e.sum_actual ?? 0), sumSalary: Number(e.sum_salary ?? 0) })));
      const score = scoreSlate(scored, k);
      await writeGrade(sql, c, { status: "graded", note: `${score.n} players scored, ${unmatched} not found in the box scores (left out)`, lockAt, frozenAt: frozen[0].read_at, score, k, unmatched, players: scored, graded: true }, now);
      notes.push(`${c.sport} ${c.slate_date} graded (${score.n} players)`);
    }
    return notes.length ? `grade dfs: ${notes.join("; ")}` : "grade dfs: nothing to grade";
  } catch (e) {
    return `grade dfs skipped: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`;
  }
}

// ---------------------------------------------------------------- the page

export type DfsPlayerView = {
  id: string;
  name: string;
  pos: string;
  team: string;
  opp: string;
  loc: string;
  salary: number | null;
  proj: number | null;
  inj: string;
  l5: number | null;
  l10: number | null;
  szn: number | null;
  teamTotal: number | null;
  spread: number | null;
};
export type DfsSlateView = {
  sport: DfsSport;
  site: DfsSite;
  slateDate: string;
  slateId: string;
  readAt: string;
  dffUpdatedAt: string | null;
  games: string[];
  /** The first game's start (ISO) from the site's own stored schedule, or null when the site holds none. */
  lockAt: string | null;
  players: DfsPlayerView[];
};
export type DfsView = {
  source: string;
  slates: DfsSlateView[];
  verdicts: SportVerdict[];
  graded: Record<string, { graded: number; waiting: number; noPreLock: number; dropped: number }>;
  stopped: ReaderState["stopped"] | null;
  pagesReadAt: Record<string, string | null>;
  registerId: string;
  now: number;
};

const n = (x: unknown): number | null => (x == null || x === "" ? null : Number.isFinite(Number(x)) ? Number(x) : null);

/** Lock times from the site's own stores: NFL from nfl-desk-core, NHL from the kept NHL week. */
async function lockFor(sql: Sql, sport: DfsSport, day: string, teams: string[]): Promise<string | null> {
  if (sport === "nfl") {
    const core = (await readKv<{ data?: NflCoreLite }>(sql, "nfl-desk-core"))?.data;
    const t = new Set(teams.map(nflTeam));
    const ks = (core?.matchups ?? []).filter((m) => m.day === day && (t.has(m.home.team) || t.has(m.away.team))).map((m) => m.kickoff).filter((k): k is number => typeof k === "number");
    return ks.length ? new Date(Math.min(...ks)).toISOString() : null;
  }
  if (sport === "nhl") {
    const week = (await readKv<{ data?: { games?: Array<{ day: string; start: string; home: { abbrev: string }; away: { abbrev: string } }> } }>(sql, "feed:sports-nhl"))?.data;
    const t = new Set(teams.map(nhlTeam));
    const ks = (week?.games ?? []).filter((g) => g.day === day && (t.has(g.home.abbrev) || t.has(g.away.abbrev))).map((g) => Date.parse(g.start)).filter(Number.isFinite);
    return ks.length ? new Date(Math.min(...ks)).toISOString() : null;
  }
  return null;
}

/** What the DFS section shows. Reads the site's own store only; asks no outside host. */
export async function loadDfsView(sports: readonly DfsSport[], deps: { sql?: Sql; now?: number } = {}): Promise<DfsView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const now = deps.now ?? Date.now();
  const state = await readReader(sql);
  const latest = (await sql.query(
    `select distinct on (sport, site) sport, site, slate_date::text as slate_date, slate_id, read_at
       from dfs_snapshots where sport = any($1::text[]) order by sport, site, read_at desc`,
    [sports as unknown as string[]],
  )) as Array<{ sport: DfsSport; site: DfsSite; slate_date: string; slate_id: string; read_at: string | Date }>;
  const slates: DfsSlateView[] = [];
  for (const l of latest) {
    const readAt = new Date(l.read_at).toISOString();
    const rows = (await sql.query(
      `select player_id, name, pos, team, opp, loc, salary, proj, inj, l5_avg, l10_avg, szn_avg, team_total, spread, dff_updated_at
         from dfs_snapshots where sport = $1 and site = $2 and slate_date = $3::date and slate_id = $4 and read_at = $5::timestamptz
        order by proj desc nulls last, salary desc nulls last`,
      [l.sport, l.site, l.slate_date, l.slate_id, readAt],
    )) as Array<Record<string, unknown>>;
    const games = [...new Set(rows.map((r) => (r.loc === "@" ? `${r.team}@${r.opp}` : `${r.opp}@${r.team}`)))].sort();
    const teams = [...new Set(rows.flatMap((r) => [String(r.team), String(r.opp)]))];
    const upd = rows.find((r) => r.dff_updated_at)?.dff_updated_at;
    slates.push({
      sport: l.sport,
      site: l.site,
      slateDate: l.slate_date,
      slateId: l.slate_id,
      readAt,
      dffUpdatedAt: upd ? new Date(upd as string).toISOString() : null,
      games,
      lockAt: await lockFor(sql, l.sport, l.slate_date, teams).catch(() => null),
      players: rows.map((r) => ({
        id: String(r.player_id),
        name: String(r.name),
        pos: String(r.pos ?? ""),
        team: String(r.team ?? ""),
        opp: String(r.opp ?? ""),
        loc: String(r.loc ?? ""),
        salary: n(r.salary),
        proj: n(r.proj),
        inj: String(r.inj ?? ""),
        l5: n(r.l5_avg),
        l10: n(r.l10_avg),
        szn: n(r.szn_avg),
        teamTotal: n(r.team_total),
        spread: n(r.spread),
      })),
    });
  }
  const grades = (await sql.query(
    `select sport, slate_date::text as slate_date, slate_id, status, n, rho_proj, rho_salary, mae_proj, mae_salary from dfs_slate_grades where site = 'draftkings' and sport = any($1::text[])`,
    [sports as unknown as string[]],
  )) as Array<{ sport: DfsSport; slate_date: string; slate_id: string; status: string; n: number | null; rho_proj: number | null; rho_salary: number | null; mae_proj: number | null; mae_salary: number | null }>;
  const graded: DfsView["graded"] = {};
  for (const s of sports) graded[s] = { graded: 0, waiting: 0, noPreLock: 0, dropped: 0 };
  for (const g of grades) {
    const b = graded[g.sport];
    if (!b) continue;
    if (g.status === "graded") b.graded++;
    else if (g.status === "waiting") b.waiting++;
    else if (g.status === "no pre-lock read") b.noPreLock++;
    else b.dropped++;
  }
  const verdicts = sports
    .filter((s) => GRADED_SPORTS.includes(s))
    .map((s) =>
      sportVerdict(
        s,
        grades
          .filter((g) => g.sport === s && g.status === "graded")
          .map((g): GradedSlate => ({ slateDate: g.slate_date, slateId: g.slate_id, n: Number(g.n ?? 0), rhoProj: n(g.rho_proj), rhoSalary: n(g.rho_salary), maeProj: n(g.mae_proj), maeSalary: n(g.mae_salary) })),
        new Date(now).toISOString().slice(0, 10),
      ),
    );
  const pagesReadAt: Record<string, string | null> = {};
  for (const s of sports) for (const site of DFS_SITES) pagesReadAt[`${s}/${site}`] = state.pages[`${s}/${site}`]?.at ? new Date(state.pages[`${s}/${site}`].at!).toISOString() : null;
  return { source: DFF_SOURCE, slates, verdicts, graded, stopped: state.stopped ?? null, pagesReadAt, registerId: DFS_REGISTER_ID, now };
}
