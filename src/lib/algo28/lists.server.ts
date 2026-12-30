// algo28: the lists of games the site holds, handed to lists.ts. NO REQUEST IS MADE HERE: the stored copies come from kv, and a
// bookmaker's or a rating site's list from what its reader still has in memory after the outside run read it for a question.
// CollegeBasketballData's lists are private: a start read off them is stored with the site's other starts, and the lists
// themselves are never shown or returned.
import type { Sql } from "../db.ts";
import type { StartFact } from "../game-start.ts";
import { hasColumn, writeStarts } from "../game-start.server.ts";
import { codesOf, FD_LEAGUES, listFacts, ODDS_LEAGUES, type Codes, type GameList, type ListGame, type SideRow } from "./lists.ts";

const DAY = 86_400_000;
/** Every league a list may be in. */
const LEAGUES = [...new Set([...Object.values(ODDS_LEAGUES).map((x) => x.league), ...Object.values(FD_LEAGUES)])];

const parsed = (x: unknown): Record<string, unknown> => {
  try {
    const v = typeof x === "string" ? JSON.parse(x) : x;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const rows = (x: unknown): Array<Record<string, unknown>> => (Array.isArray(x) ? x.filter((r) => r && typeof r === "object") : []);
const text = (x: unknown): string => (typeof x === "string" ? x : "");
const isoOf = (x: unknown): string | null => {
  const t = typeof x === "number" ? x : typeof x === "string" && x ? Date.parse(x) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** The team codes on the exchange's own winner questions: the ones listed now, and the ones a source was ever set beside. */
export async function storedCodes(sql: Sql): Promise<Map<string, Codes>> {
  const series = LEAGUES.map((l) => `KX${l}GAME`);
  const got = (await sql.query(
    `select id, outcome from bets where venue = 'kalshi' and split_part(id, '-', 1) = any($1::text[])
      union select id, outcome from outside_marks where venue = 'kalshi' and split_part(id, '-', 1) = any($1::text[])`,
    [series],
  )) as unknown as SideRow[];
  return codesOf(got);
}

/** The two college lists kept in kv. A basketball copy over ten days old says nothing new and is not read. */
export function keptLists(kv: ReadonlyArray<{ key: string; value: unknown }>, now: number): GameList[] {
  const out: GameList[] = [];
  for (const r of kv) {
    const v = parsed(r.value);
    if (r.key.startsWith("bp15-cbb-dry:")) {
      const at = isoOf(v.at);
      if (!at || now - Date.parse(at) > 10 * DAY) continue;
      out.push({ source: "college basketball list", league: "NCAAMB", names: "school", at, games: rows(v.list).map((g): ListGame => ({ start: isoOf(g.start), a: text(parsed(g.home).team), b: text(parsed(g.away).team), notSet: g.tbd === true })) });
    } else if (r.key === "feed:s4-cfbd-ref") {
      const data = parsed(v.data);
      const at = isoOf(data.fetchedAt) ?? isoOf(v.at);
      if (at) out.push({ source: "college football list", league: "NCAAF", names: "school", at, games: rows(data.rows).map((g) => ({ start: isoOf(g.start), a: text(g.home), b: text(g.away) })) });
    }
  }
  return out;
}

/** The starts in the kept college lists. */
export async function keptListFacts(sql: Sql, now: number): Promise<StartFact[]> {
  const kv = (await sql.query(`select key, value from kv where key like 'bp15-cbb-dry:%' or key = 'feed:s4-cfbd-ref'`)) as unknown as Array<{ key: string; value: unknown }>;
  const lists = keptLists(kv, now);
  if (!lists.length) return [];
  const codes = await storedCodes(sql);
  return lists.flatMap((l) => listFacts(l, codes));
}

/** The lists the outside readers still hold in this process. */
export async function heldLists(): Promise<GameList[]> {
  const [odds, fd, dr] = await Promise.all([import("../outside/the-odds-api.ts"), import("../outside/soccer-odds.ts"), import("../outside/basketball-model.ts")]);
  const out: GameList[] = [];
  for (const h of odds.heldEvents()) {
    const to = ODDS_LEAGUES[h.sport];
    if (to) out.push({ source: "the-odds-api", ...to, at: new Date(h.at).toISOString(), games: h.events.map((e) => ({ start: e.commence, a: e.home, b: e.away })) });
  }
  const file = fd.heldFixtures();
  if (file) {
    const said = file.fileAt ?? new Date(file.at).toISOString();
    for (const [div, league] of Object.entries(FD_LEAGUES)) {
      const games = file.matches.filter((m) => m.div === div);
      if (games.length) out.push({ source: "football-data", league, names: "football-data", at: said, games: games.map((m) => ({ start: m.kickoff, a: m.home, b: m.away })) });
    }
  }
  for (const p of dr.heldPages("nba-basketball-predictions")) out.push({ source: "dratings", league: "NBA", names: "nba", at: new Date(p.at).toISOString(), games: p.page.games.map((g) => ({ start: g.start, a: g.a, b: g.b })) });
  return out;
}

/** After an outside run: the starts of every game in the lists it read. Returns how many are new. Nothing before migration 0383. */
export async function keepHeldStarts(sql: Sql, lists?: GameList[]): Promise<number> {
  const held = lists ?? (await heldLists());
  if (!held.length || !(await hasColumn(sql, "game_start_facts", "starts_at"))) return 0;
  const codes = await storedCodes(sql);
  return writeStarts(sql, held.flatMap((l) => listFacts(l, codes)));
}
