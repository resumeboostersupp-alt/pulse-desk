import { createServerFn } from "@tanstack/react-start";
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

const SHOWN: Record<Pos, number> = { RB: 3, WR: 4, TE: 2 };

/** A status that means the player will not take the field: ruled out, on a reserve list, suspended, or not on the active roster. */
const isOut = (flag: string | null | undefined) => !!flag && /^(out|doubtful|injured reserve|ir\b|reserve|suspen|physically unable|pup\b|non-football|practice squad)/i.test(flag);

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

/**
 * The board, built from the nflverse copy the NFL desk keeps (nfl-slate.ts; feeds round 2, 2026-12-08). ESPN refuses
 * this site, so nothing here asks it; reading the kept copy makes no outside request. Throws when there is no kept copy
 * yet, so the stored answer keeps its last board.
 */
async function readNfl(): Promise<NflBoard> {
  const readAt = new Date().toISOString();
  const now = Date.now();
  // The season file is large and only the server needs it.
  const [nflSeason, { getSql }, { slateFromCore, statusByPid, RESERVE_NOTE }, { CORE_KEY }] = await Promise.all([(async () => (await import("@/lib/nfl-season.server")).loadNflSeason())(), import("@/lib/db"), import("@/lib/nfl-slate"), import("@/lib/nfl-data.server")]);
  const sql = await getSql();
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${CORE_KEY}`;
  const kept = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { data?: import("@/lib/nfl-data").NflCore | null } | undefined;
  const slate = slateFromCore(kept?.data ?? null, now);
  if (!slate) throw new Error("nflverse schedule not stored yet");
  const week = slate.week;
  // Only games from earlier weeks are read, the same rule the scoring used.
  const index = buildIndex(nflSeason.games, nflSeason.pos, week);
  const variant: Variant = nflSeason.scores?.best ?? "season-average";
  const games: NflGame[] = [];
  const { nflBooks, bookLine } = await import("./book-consensus");
  const { teamName } = await import("./nfl-data");
  const bookList = await nflBooks(Date.now());
  const names = new Map<string, string>();
  for (const game of nflSeason.games) for (const line of game.lines) names.set(line.pid, line.name);
  // book-consensus matches on full team names; nflverse writes the Rams and Commanders as LA and WAS.
  const fullName = (abbr: string) => teamName(abbr === "LAR" ? "LA" : abbr === "WSH" ? "WAS" : abbr);
  for (const event of slate.games) {
    {
      const { home, away, total, homeSpread } = event;
      const homeName = fullName(home);
      const awayName = fullName(away);
      const status = statusByPid(event.injuries, names, nflSeason.rosterTeam);
      const picks: Record<Pos, NflPick[]> = { RB: [], WR: [], TE: [] };
      const missing: string[] = [];
      // Out on the injury report, or on a reserve list in the newest weekly roster (injured reserve, PUP, non-football
      // injury: nfl2, 2026-12-20; the ESPN rosters of 2026-12-01 listed them on their teams and they were projected).
      const reserveHere = Object.entries(nflSeason.reserve ?? {}).filter(([, r]) => r.team === home || r.team === away);
      const absent = [...[...status.entries()].filter(([, flag]) => isOut(flag)).map(([pid]) => pid), ...reserveHere.map(([pid]) => pid)];
      const notes: string[] = [];
      notes.push(RESERVE_NOTE);
      for (const team of [home, away]) {
        const qb = index.usualQb.get(team);
        const flag = qb ? status.get(qb.pid) : null;
        if (qb && isOut(flag)) notes.push(`${qb.name}, ${team}'s usual quarterback, is listed as ${flag!.toLowerCase()}. No method here adjusts for a change of quarterback, so treat ${team}'s receivers with care.`);
      }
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
      for (const [pid, r] of reserveHere) {
        const position = nflSeason.pos[pid];
        if (!position) continue;
        const isHome = r.team === home;
        const made = project(index, variant, pid, position, r.team, isHome ? away : home, impliedPoints(total, homeSpread, isHome), absent);
        if (made && made.proj >= 6) missing.push(`${names.get(pid) ?? r.name} (${r.team}, on a reserve list)`);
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
      const state = event.state;
      games.push({
        id: event.id,
        when: event.when,
        state,
        home,
        away,
        line: event.line,
        total,
        homeImplied: impliedPoints(total, homeSpread, true),
        awayImplied: impliedPoints(total, homeSpread, false),
        weather: null,
        indoor: event.indoor,
        homeWin: event.homeWin,
        books: bookList && homeName && awayName && state !== "post" ? bookLine(bookList.events, homeName, awayName, event.when, bookList.at) : null,
        picks,
        missing,
        notes,
      });
    }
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
