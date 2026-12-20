// The props page's context loader. Asks no new host: everything comes from readers the site already runs, each under
// its own keep time and pause record.
//   usage and defense    nflverse release files on github.com, through the player-usage loader (nflverse-usage.server.ts,
//                        kept 12 hours, paused a day on a refusal); the props share is stored under kv "nflverse-props".
//   schedule, injuries   the NFL desk's core loader (nflverse games file and injury report, kept 6 hours).
//   kickoff weather      the NFL desk's weather loader (kv "nfl-desk-weather", api.open-meteo.com): one request for every
//                        outdoor stadium with a game in the next 7 days, at most every 3 hours, paused a day on a refusal.
//   red-zone touches     this site's own box-score file (nfl-season.ts, built by npm run nfl:update).
//   sportsbook lines     rows the props-book collector already stored (estimates kind "props-book"); nothing is read.
//   role news            items the "nfl role news" collector step stored (kv "nfl-role-news", nfl-role-news.server.ts):
//                        coach, coordinator and reporter claims about a player's role. Untested context; nothing is read.
import { canonTeam, playerContext, playerKey, type InjuryLine, type KickoffWeather, type PlayerContext, type RedZone } from "./props-context.ts";
import type { DefCell } from "./outside/nflverse-props.ts";
import type { Pos } from "./outside/nflverse-usage.ts";
import type { RoleItem } from "./nfl-role-news.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type GameContext = {
  id: string;
  away: string;
  home: string;
  kickoff: number | null;
  stadium: string;
  roof: string;
  weather: KickoffWeather | null;
  /** Skill players (and anyone) listed Out or Doubtful, and skill players listed Questionable, per side. */
  out: InjuryLine[];
  questionable: InjuryLine[];
  /** Each side's starting quarterback as the NFL desk reads him, with his injury status. */
  qb: Record<string, { name: string | null; status: string | null; note: string | null }>;
};

/** A stored sportsbook line for a player and number (props-book collector), the newest reading for an upcoming game. */
export type BookLine = { player: string; key: string; stat: string; threshold: number; line: number | null; book: number | null; over: string | null; under: string | null; at: string | null };

export type PropsContextView = {
  week: number | null;
  games: GameContext[];
  players: PlayerContext[];
  defence: Record<string, Partial<Record<Pos, DefCell>>>;
  defenceTeams: number;
  usageWeek: number | null;
  snapWeek: number | null;
  usageReadAt: string | null;
  boxThroughWeek: number | null;
  coreReadAt: string | null;
  weatherReadAt: string | null;
  book: BookLine[];
  /** Role news of the last 8 days (nfl-role-news.server.ts): context only, never in a number or a lean. */
  role: RoleItem[];
  notes: string[];
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Red-zone touches per game from the box-score file, by "TEAM|player key". */
export function redZoneByPlayer(games: Array<{ week: number; lines: Array<{ name: string; team: string; rz?: number }> }>, throughWeek: number): Map<string, RedZone> {
  const out = new Map<string, RedZone>();
  for (const game of [...games].sort((a, b) => a.week - b.week)) {
    for (const line of game.lines) {
      if (line.rz == null) continue;
      const key = `${canonTeam(line.team)}|${playerKey(line.name)}`;
      const z = out.get(key) ?? { weeks: [], throughWeek };
      z.weeks.push({ w: game.week, rz: line.rz });
      out.set(key, z);
    }
  }
  return out;
}

/** The newest stored sportsbook reading for each player, stat and number among games still to kick off. */
export async function storedBookLines(sql: Sql): Promise<BookLine[]> {
  const rows = await sql<{ detail: unknown; made_at: string }>`
    select detail, made_at::text as made_at from (
      select distinct on (subject) subject, detail, made_at from estimates where kind = 'props-book' and due_at > now() order by subject, slot desc
    ) u limit 600`;
  return rows.flatMap((r) => {
    const d = (typeof r.detail === "string" ? JSON.parse(r.detail) : r.detail) as Record<string, unknown>;
    const player = str(d?.player);
    const threshold = num(d?.threshold);
    if (!player || threshold == null) return [];
    return [{ player, key: playerKey(player), stat: str(d.stat) ?? "", threshold, line: num(d.bookLine), book: num(d.book), over: str(d.overAmerican), under: str(d.underAmerican), at: str(d.bookAt) ?? r.made_at }];
  });
}

export async function loadPropsContext(now: number = Date.now(), deps: { sql?: Sql } = {}): Promise<PropsContextView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const notes: string[] = [];
  const [{ loadNflCore, loadNflWeather }, usageMod] = await Promise.all([import("@/lib/nfl-data.server"), import("@/lib/nflverse-usage.server")]);
  const core = await loadNflCore(now, { sql }).catch(() => null);
  if (core?.note) notes.push(core.note);
  const weather = core?.data ? await loadNflWeather(core.data, now, { sql }).catch(() => null) : null;
  if (weather?.note) notes.push(weather.note);
  const usageView = await usageMod.loadNflverseUsage(now, { sql }).catch(() => null);
  let stored = await usageMod.readPropsUsage(sql).catch(() => null);
  if (!stored?.usage && usageView?.summary) {
    // The props share is new: the first read after it was added stores it, without waiting out the 12 hours.
    await usageMod.loadNflverseUsage(now, { sql, refresh: true }).catch(() => null);
    stored = await usageMod.readPropsUsage(sql).catch(() => null);
  }
  if (usageView?.note) notes.push(usageView.note);

  const data = core?.data ?? null;
  const upcoming = (data?.matchups ?? []).filter((m) => !m.played && m.week === data!.week);
  const teams = new Set(upcoming.flatMap((m) => [m.home.team, m.away.team]).map(canonTeam));
  const injuries: InjuryLine[] = (data?.teams ?? []).flatMap((t) => t.injuries.map((i) => ({ name: i.name, team: i.team, pos: i.pos, status: i.status, injury: i.injury })));

  let redZone = new Map<string, RedZone>();
  let boxThroughWeek: number | null = null;
  try {
    const nflSeason = await (await import("@/lib/nfl-season.server")).loadNflSeason();
    boxThroughWeek = nflSeason.throughWeek;
    redZone = redZoneByPlayer(nflSeason.games, nflSeason.throughWeek);
  } catch {
    notes.push("The site's box-score file could not be read, so red-zone touches are missing.");
  }

  const usage = stored?.usage ?? null;
  const players = (usage?.players ?? []).filter((p) => teams.has(canonTeam(p.team))).map((p) => playerContext(p, redZone.get(`${canonTeam(p.team)}|${playerKey(p.name)}`) ?? null, injuries));
  const defence: PropsContextView["defence"] = {};
  for (const t of teams) if (usage?.defence.cells[t]) defence[t] = usage.defence.cells[t];

  const games: GameContext[] = upcoming.map((m) => {
    const side = (s: typeof m.home) => ({ name: s.qb.qb?.name ?? null, status: s.qb.injury, note: s.qb.note });
    const line = (i: { name: string; team: string; pos: string; status: string; injury: string }): InjuryLine => ({ name: i.name, team: i.team, pos: i.pos, status: i.status, injury: i.injury });
    return {
      id: m.id,
      away: canonTeam(m.away.team),
      home: canonTeam(m.home.team),
      kickoff: m.kickoff,
      stadium: m.stadium,
      roof: m.roof,
      weather: weather?.data?.[m.id] ?? null,
      out: [...m.away.out, ...m.home.out].map(line),
      questionable: [...m.away.questionable, ...m.home.questionable].map(line),
      qb: { [canonTeam(m.away.team)]: side(m.away), [canonTeam(m.home.team)]: side(m.home) },
    };
  });

  const book = await storedBookLines(sql).catch(() => {
    notes.push("The stored sportsbook lines could not be read just now.");
    return [] as BookLine[];
  });

  const role = await import("./nfl-role-news.server.ts")
    .then((m) => m.readRoleItems(sql, now))
    .catch(() => [] as RoleItem[]);

  return {
    week: data?.week ?? null,
    games,
    players,
    defence,
    defenceTeams: usage?.defence.teams ?? 0,
    usageWeek: stored?.week ?? null,
    snapWeek: stored?.snapWeek ?? null,
    usageReadAt: stored?.readAt ?? null,
    boxThroughWeek,
    coreReadAt: core?.readAt ?? null,
    weatherReadAt: weather?.readAt ?? null,
    book,
    role,
    notes: [...new Set(notes)],
  };
}
