import { createServerFn } from "@tanstack/react-start";
import { buildIndex, impliedPoints, project, POSITIONS, type NflScores, type Pos, type Variant } from "@/lib/nfl-model";

export type NflPick = {
  pid: string;
  name: string;
  team: string;
  proj: number;
  games: number;
  touches: number;
  /** Context only. Neither multiplier moves the ranking unless the scored-best model uses it. */
  defense: number;
  gameTotal: number;
  /** "Questionable" and the like. Players listed as out are removed instead. */
  status: string | null;
};

export type NflGame = {
  id: string;
  when: string;
  state: "pre" | "in" | "post";
  home: string;
  away: string;
  line: string | null;
  total: number | null;
  homeImplied: number | null;
  awayImplied: number | null;
  weather: string | null;
  indoor: boolean;
  picks: Record<Pos, NflPick[]>;
  /** Projected players left out because they are listed as out or doubtful. */
  missing: string[];
};

export type NflBoard = {
  year: number;
  week: number;
  throughWeek: number;
  builtAt: string;
  /** True when a finished week is not in the dataset yet. */
  stale: boolean;
  variant: Variant;
  scores: NflScores | null;
  games: NflGame[];
};

const BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";

async function espn(path: string): Promise<unknown> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`ESPN ${res.status}`);
  return res.json();
}

type Event = {
  id: string;
  date: string;
  status?: { type?: { state?: string } };
  weather?: { displayValue?: string; temperature?: number };
  competitions?: Array<{
    venue?: { indoor?: boolean };
    odds?: Array<{ details?: string; overUnder?: number; spread?: number }>;
    competitors?: Array<{ homeAway?: string; team?: { abbreviation?: string } }>;
  }>;
};

type Injuries = { injuries?: Array<{ injuries?: Array<{ status?: string; athlete?: { id?: string } }> }> };

const SHOWN: Record<Pos, number> = { RB: 3, WR: 4, TE: 2 };

let cache: { at: number; board: NflBoard } | null = null;

export const loadNfl = createServerFn({ method: "GET" }).handler(async (): Promise<NflBoard> => {
  if (cache && Date.now() - cache.at < 5 * 60 * 1000) return cache.board;
  // The season file is large and only the server needs it.
  const { nflSeason } = await import("@/lib/nfl-season");
  const slate = (await espn("/scoreboard")) as { week?: { number?: number }; events?: Event[] };
  const week = slate.week?.number ?? nflSeason.throughWeek + 1;
  // Only games from earlier weeks are read, the same rule the scoring used.
  const index = buildIndex(nflSeason.games, nflSeason.pos, week);
  const variant: Variant = nflSeason.scores?.best ?? "season-average";
  const games: NflGame[] = [];
  const events = slate.events ?? [];
  for (let i = 0; i < events.length; i += 4) {
    await Promise.all(events.slice(i, i + 4).map(async (event) => {
      const comp = event.competitions?.[0];
      const home = comp?.competitors?.find((c) => c.homeAway === "home")?.team?.abbreviation;
      const away = comp?.competitors?.find((c) => c.homeAway === "away")?.team?.abbreviation;
      if (!home || !away) return;
      const odds = comp?.odds?.[0];
      const total = odds?.overUnder ?? null;
      const homeSpread = odds?.spread ?? null;
      const status = new Map<string, string>();
      try {
        const summary = (await espn(`/summary?event=${event.id}`)) as Injuries;
        for (const side of summary.injuries ?? []) {
          for (const row of side.injuries ?? []) if (row.athlete?.id && row.status) status.set(row.athlete.id, row.status);
        }
      } catch { /* a game without an injury report still gets projections */ }
      const picks: Record<Pos, NflPick[]> = { RB: [], WR: [], TE: [] };
      const missing: string[] = [];
      const names = new Map<string, string>();
      for (const game of nflSeason.games) for (const line of game.lines) names.set(line.pid, line.name);
      for (const [pid, team] of Object.entries(nflSeason.rosterTeam)) {
        if (team !== home && team !== away) continue;
        const position = nflSeason.pos[pid];
        const isHome = team === home;
        const opp = isHome ? away : home;
        const implied = impliedPoints(total, homeSpread, isHome);
        const made = project(index, variant, pid, position, team, opp, implied);
        if (!made) continue;
        const context = project(index, "recent+defense+game-total", pid, position, team, opp, implied);
        const flag = status.get(pid) ?? null;
        const name = names.get(pid) ?? pid;
        if (flag && /^(out|doubtful|injured reserve|ir)/i.test(flag)) {
          if (made.proj >= 6) missing.push(`${name} (${team}, ${flag.toLowerCase()})`);
          continue;
        }
        picks[position].push({
          pid, name, team, proj: made.proj, games: made.games, touches: made.touches,
          defense: context?.defense ?? 1, gameTotal: context?.gameTotal ?? 1, status: flag,
        });
      }
      for (const position of POSITIONS) picks[position] = picks[position].sort((a, b) => b.proj - a.proj).slice(0, SHOWN[position]);
      const state = event.status?.type?.state;
      games.push({
        id: event.id,
        when: event.date,
        state: state === "in" ? "in" : state === "post" ? "post" : "pre",
        home,
        away,
        line: odds?.details ?? null,
        total,
        homeImplied: impliedPoints(total, homeSpread, true),
        awayImplied: impliedPoints(total, homeSpread, false),
        weather: event.weather?.displayValue ? `${event.weather.displayValue}${event.weather.temperature != null ? `, ${event.weather.temperature}°F` : ""}` : null,
        indoor: comp?.venue?.indoor === true,
        picks,
        missing,
      });
    }));
  }
  games.sort((a, b) => a.when.localeCompare(b.when) || a.id.localeCompare(b.id));
  const board: NflBoard = {
    year: nflSeason.year,
    week,
    throughWeek: nflSeason.throughWeek,
    builtAt: nflSeason.builtAt,
    stale: nflSeason.throughWeek < week - 1,
    variant,
    scores: nflSeason.scores,
    games,
  };
  cache = { at: Date.now(), board };
  return board;
});
