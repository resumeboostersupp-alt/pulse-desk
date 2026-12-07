import { createServerFn } from "@tanstack/react-start";
import { fairHomeChance } from "@/lib/events";
import { buildIndex, impliedPoints, project, POSITIONS, type NflScores, type Pos, type Variant } from "@/lib/nfl-model";

export type NflPick = {
  pid: string;
  name: string;
  team: string;
  proj: number;
  games: number;
  /** Carries plus targets a game, how many start inside the 20, and his share of his position's work. */
  looks: number;
  redZone: number;
  share: number | null;
  /** Context only. None of these moves the ranking unless the scored-best method uses it. */
  defense: number;
  gameTotal: number;
  absence: number;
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
  /** Home team's chance to win from the betting line, with the bookmaker's margin removed. */
  homeWin: number | null;
  /** The same chance averaged over every listed bookmaker, with the spread across them. Null without the key or a match. */
  books: import("./book-consensus").BookLine | null;
  picks: Record<Pos, NflPick[]>;
  /** Projected players left out because they are listed as out or doubtful. */
  missing: string[];
  /** Things no method here accounts for, such as a missing quarterback. */
  notes: string[];
};

export type NflBoard = {
  year: number;
  week: number;
  throughWeek: number;
  builtAt: string;
  /** When this site read the schedule, lines and injury lists (ISO). A kept copy keeps its first read time (audit H4). */
  readAt?: string;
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
    odds?: Array<{ details?: string; overUnder?: number; spread?: number; pointSpread?: { home?: { close?: { line?: string } } }; moneyline?: { home?: { close?: { odds?: string } }; away?: { close?: { odds?: string } } } }>;
    competitors?: Array<{ homeAway?: string; team?: { id?: string; abbreviation?: string; displayName?: string } }>;
  }>;
};

type Injuries = { injuries?: Array<{ injuries?: Array<{ status?: string; athlete?: { id?: string } }> }> };

const SHOWN: Record<Pos, number> = { RB: 3, WR: 4, TE: 2 };

/** A status that means the player will not take the field: ruled out, on a reserve list, suspended, or not on the active roster. */
const isOut = (flag: string | null | undefined) => !!flag && /^(out|doubtful|injured reserve|ir\b|reserve|suspen|physically unable|pup\b|non-football|practice squad)/i.test(flag);

type Roster = { athletes?: Array<{ items?: Array<{ id?: string; status?: { name?: string }; injuries?: Array<{ status?: string }> }> }> };
/**
 * The game-day injury list leaves out everyone already on injured reserve, so a player lost for the season
 * stayed in the projections with his old numbers. The team's roster does carry them, and practice-squad
 * players too. One read per team per refresh.
 */
async function rosterStatus(teamId: string, into: Map<string, string>): Promise<void> {
  try {
    const roster = (await espn(`/teams/${teamId}/roster`)) as Roster;
    for (const group of roster.athletes ?? []) {
      for (const athlete of group.items ?? []) {
        if (!athlete.id) continue;
        const listed = athlete.injuries?.[0]?.status;
        const name = athlete.status?.name;
        if (listed && isOut(listed)) into.set(athlete.id, listed);
        else if (name && isOut(name)) into.set(athlete.id, name);
      }
    }
  } catch { /* without the roster the game-day list is still used */ }
}

/**
 * The NFL slate from its stored copy (stored-answer.server.ts, latency round 2026-12-07; about 1.2 s inline). The copy
 * keeps its first read time. Game states, betting lines and injury lists move on game days, so it is served only
 * inside the five minutes the in-memory copy was kept before (priced), with the refresh starting at half that.
 */
export const nflAnswer = {
  name: "nfl",
  refreshMs: 5 * 60 * 1000,
  priced: true,
  compute: () => readNfl(),
  keep: (board: NflBoard) => board.games.length > 0,
};

export const loadNfl = createServerFn({ method: "GET" }).handler(async (): Promise<NflBoard> => {
  const { storedAnswer } = await import("@/lib/stored-answer.server");
  return storedAnswer(nflAnswer);
});

async function readNfl(): Promise<NflBoard> {
  const readAt = new Date().toISOString();
  // The season file is large and only the server needs it.
  const { nflSeason } = await import("@/lib/nfl-season");
  type Slate = { week?: { number?: number }; events?: Event[] };
  let slate = (await espn("/scoreboard")) as Slate;
  let week = slate.week?.number ?? nflSeason.throughWeek + 1;
  // The feed keeps showing a finished week for a day or two. Once every game on it is final, the next week is what matters.
  if ((slate.events ?? []).length && (slate.events ?? []).every((event) => event.status?.type?.state === "post")) {
    try {
      const next = (await espn(`/scoreboard?week=${week + 1}`)) as Slate;
      if ((next.events ?? []).length) {
        slate = next;
        week += 1;
      }
    } catch { /* the finished week is still shown */ }
  }
  // Only games from earlier weeks are read, the same rule the scoring used.
  const index = buildIndex(nflSeason.games, nflSeason.pos, week);
  const variant: Variant = nflSeason.scores?.best ?? "season-average";
  const games: NflGame[] = [];
  const events = slate.events ?? [];
  const { nflBooks, bookLine } = await import("./book-consensus");
  const bookList = await nflBooks(Date.now());
  for (let i = 0; i < events.length; i += 4) {
    await Promise.all(events.slice(i, i + 4).map(async (event) => {
      const comp = event.competitions?.[0];
      const home = comp?.competitors?.find((c) => c.homeAway === "home")?.team?.abbreviation;
      const away = comp?.competitors?.find((c) => c.homeAway === "away")?.team?.abbreviation;
      if (!home || !away) return;
      const homeName = comp?.competitors?.find((c) => c.homeAway === "home")?.team?.displayName;
      const awayName = comp?.competitors?.find((c) => c.homeAway === "away")?.team?.displayName;
      const odds = comp?.odds?.[0];
      const total = odds?.overUnder ?? null;
      // The home side's spread, negative when it is favored. The closing line names the home side outright;
      // the bare "spread" figure is used only when that is missing.
      const closing = Number(odds?.pointSpread?.home?.close?.line);
      const homeSpread = odds?.pointSpread?.home?.close?.line != null && Number.isFinite(closing) ? closing : (odds?.spread ?? null);
      const status = new Map<string, string>();
      try {
        const summary = (await espn(`/summary?event=${event.id}`)) as Injuries;
        for (const side of summary.injuries ?? []) {
          for (const row of side.injuries ?? []) if (row.athlete?.id && row.status) status.set(row.athlete.id, row.status);
        }
      } catch { /* a game without an injury report still gets projections */ }
      // Reserve lists and the practice squad, which the game-day list does not carry. A game-day status wins where both exist.
      const reserve = new Map<string, string>();
      await Promise.all((comp?.competitors ?? []).map((side) => (side.team?.id ? rosterStatus(side.team.id, reserve) : Promise.resolve())));
      for (const [pid, flag] of reserve) if (!status.has(pid) || !isOut(status.get(pid))) status.set(pid, flag);
      const picks: Record<Pos, NflPick[]> = { RB: [], WR: [], TE: [] };
      const missing: string[] = [];
      const absent = [...status.entries()].filter(([, flag]) => isOut(flag)).map(([pid]) => pid);
      const notes: string[] = [];
      for (const team of [home, away]) {
        const qb = index.usualQb.get(team);
        const flag = qb ? status.get(qb.pid) : null;
        if (qb && isOut(flag)) notes.push(`${qb.name}, ${team}'s usual quarterback, is listed as ${flag!.toLowerCase()}. No method here adjusts for a change of quarterback, so treat ${team}'s receivers with care.`);
      }
      const names = new Map<string, string>();
      for (const game of nflSeason.games) for (const line of game.lines) names.set(line.pid, line.name);
      for (const [pid, team] of Object.entries(nflSeason.rosterTeam)) {
        if (team !== home && team !== away) continue;
        const position = nflSeason.pos[pid];
        const isHome = team === home;
        const opp = isHome ? away : home;
        const implied = impliedPoints(total, homeSpread, isHome);
        const made = project(index, variant, pid, position, team, opp, implied, absent);
        if (!made) continue;
        const context = project(index, "recent+defense+game-total", pid, position, team, opp, implied, absent);
        const room = project(index, "season+absences", pid, position, team, opp, implied, absent);
        const flag = status.get(pid) ?? null;
        const name = names.get(pid) ?? pid;
        if (isOut(flag)) {
          if (made.proj >= 6) missing.push(`${name} (${team}, ${flag!.toLowerCase()})`);
          continue;
        }
        picks[position].push({
          pid, name, team, proj: made.proj, games: made.games, looks: made.looks, redZone: made.redZone, share: made.share,
          defense: context?.defense ?? 1, gameTotal: context?.gameTotal ?? 1, absence: room?.absence ?? 0, status: flag,
        });
      }
      for (const position of POSITIONS) {
        // One share per team and position, over the players who are expected to play, so the shares of a group add to 100.
        for (const team of [home, away]) {
          const group = picks[position].filter((pick) => pick.team === team);
          const looks = group.reduce((sum, pick) => sum + pick.looks, 0);
          for (const pick of group) pick.share = looks > 0 ? pick.looks / looks : null;
        }
        picks[position] = picks[position].sort((a, b) => b.proj - a.proj).slice(0, SHOWN[position]);
      }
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
        homeWin: fairHomeChance(odds?.moneyline?.home?.close?.odds, odds?.moneyline?.away?.close?.odds),
        books: bookList && homeName && awayName && state !== "post" ? bookLine(bookList.events, homeName, awayName, event.date, bookList.at) : null,
        picks,
        missing,
        notes,
      });
    }));
  }
  // Games still to be played or under way come first; finished ones follow.
  games.sort((a, b) => Number(a.state === "post") - Number(b.state === "post") || a.when.localeCompare(b.when) || a.id.localeCompare(b.id));
  const board: NflBoard = {
    year: nflSeason.year,
    week,
    throughWeek: nflSeason.throughWeek,
    builtAt: nflSeason.builtAt,
    readAt,
    stale: nflSeason.throughWeek < week - 1,
    variant,
    scores: nflSeason.scores,
    games,
  };
  return board;
}
