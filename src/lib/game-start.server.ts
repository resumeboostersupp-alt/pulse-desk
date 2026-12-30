// What game-start.ts needs from the database (algo26, algo27). Store only.
import type { Sql } from "./db.ts";
import { gameStartOf, TICKER_MONTHS } from "./game-day.ts";
import { addLine, addStart, BOOK_SOURCES, emptyBook, gameKeys, tickerDate, type StartBook, type StartFact } from "./game-start.ts";
import { kalshiCodes } from "./nfl-data.ts";
import { easternDay } from "./sports-slate.ts";

/** True once a column of a later migration is there; a writer leaves it out until then, so a deploy ahead of its migration still writes. */
export async function hasColumn(sql: Sql, table: string, column: string): Promise<boolean> {
  const rows = (await sql.query(`select 1 as ok from information_schema.columns where table_schema = current_schema() and table_name = $1 and column_name = $2`, [table, column])) as unknown[];
  return rows.length > 0;
}

/** When the newest bookmaker chance on each bet was stored, keyed "venue|id": it shows the game had not started then. */
export async function newestLines(sql: Sql): Promise<Map<string, string>> {
  const rows = (await sql.query(`select venue, id, max(at) as at from outside_marks where source = any($1::text[]) and chance is not null group by venue, id`, [[...BOOK_SOURCES]])) as unknown as Array<{ venue: string; id: string; at: unknown }>;
  return new Map(rows.map((r) => [`${r.venue}|${r.id}`, new Date(r.at as string).toISOString()]));
}

/** A Kalshi ticker shaped like a game's (game-day.ts GAME_SHAPE), in SQL; `timed`: only those that carry the start. */
export const gameSql = (col: string, timed = false): string => `${col} ~ '-[0-9]{2}(${TICKER_MONTHS.join("|")})[0-9]{2}${timed ? "[0-9]{4}" : "([0-9]{4})?"}[A-Z0-9]{4}'`;

const obj = (x: unknown): Record<string, unknown> => {
  try {
    const v = typeof x === "string" ? JSON.parse(x) : x;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const isoOf = (x: unknown): string | null => {
  const t = x == null || x === "" ? NaN : typeof x === "number" ? x : x instanceof Date ? x.getTime() : Date.parse(String(x));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** A scheduled game under every way its ticker could be written: the teams in either order, in each code Kalshi uses. */
function scheduled(league: "NFL" | "NHL", start: unknown, home: unknown, away: unknown): StartFact[] {
  const startsAt = isoOf(start);
  if (!startsAt || typeof home !== "string" || typeof away !== "string" || !home || !away) return [];
  const codes = (t: string) => (league === "NFL" ? kalshiCodes(t) : [t]);
  const day = tickerDate(easternDay(Date.parse(startsAt)));
  return codes(home).flatMap((h) => codes(away).flatMap((a) => [`${a}${h}`, `${h}${a}`].map((pair) => ({ game: `${league}|${day}${pair}`, source: league.toLowerCase(), startsAt }))));
}

/** The starts in the two schedules the site keeps. Pure. A game put off or called off gives none. */
export function scheduleFacts(kv: ReadonlyMap<string, unknown>): StartFact[] {
  const out: StartFact[] = [];
  for (const g of Object.values(obj(obj(kv.get("nfl-exchange-close")).games)).map(obj)) {
    const startsAt = isoOf(g.kickoff);
    if (!startsAt) continue;
    for (const venue of ["kalshi", "polymarket"]) {
      const id = obj(obj(g.markets)[venue]).id;
      const k = typeof id === "string" ? gameKeys(venue, id) : null;
      if (k) out.push({ game: k.untimed, source: "nfl", startsAt });
    }
  }
  for (const r of Object.values(obj(obj(kv.get("nfl-game-forward")).rows)).map(obj)) out.push(...scheduled("NFL", r.kickoff, r.home, r.away));
  for (const r of Object.values(obj(obj(kv.get("sports-favourites-forward")).rows)).map(obj)) out.push(...scheduled("NHL", r.start, r.home, r.away));
  const week = obj(obj(kv.get("feed:sports-nhl")).data).games;
  for (const g of (Array.isArray(week) ? week : []).map(obj)) {
    if (g.scheduleState && g.scheduleState !== "OK") continue;
    out.push(...scheduled("NHL", g.start, obj(g.home).abbrev, obj(g.away).abbrev));
  }
  return out;
}

/** Every start the site's stores give right now. A store that cannot be read gives none; the others still count. */
export async function gatherStarts(sql: Sql): Promise<StartFact[]> {
  const out: StartFact[] = [];
  const read = async (q: string, args: unknown[] = []) => ((await sql.query(q, args).catch(() => [])) as unknown as Array<Record<string, unknown>>) ?? [];
  const put = (venue: unknown, id: unknown, source: string, at: unknown) => {
    const k = gameKeys(String(venue), String(id));
    const startsAt = isoOf(at);
    if (k && startsAt) for (const game of new Set([k.own, k.untimed])) out.push({ game, source, startsAt });
  };
  for (const r of await read(`select distinct venue, id, source, starts_at from outside_marks where source = any($1::text[]) and starts_at is not null`, [[...BOOK_SOURCES]])) put(r.venue, r.id, String(r.source), r.starts_at);
  for (const r of await read(`select venue, id, terms->>'starts' as starts_at from bet_rules where terms->>'starts' is not null`)) put(r.venue, r.id, "rules", r.starts_at);
  for (const r of await read(`select distinct split_part(id, '-', 1) || '-' || split_part(id, '-', 2) as id from bets where venue = 'kalshi' and ${gameSql("id", true)}`)) put("kalshi", r.id, "ticker", gameStartOf(String(r.id)));
  const kv = await read(`select key, value from kv where key = any($1::text[])`, [["nfl-exchange-close", "nfl-game-forward", "sports-favourites-forward", "feed:sports-nhl"]]);
  out.push(...scheduleFacts(new Map(kv.map((r) => [String(r.key), r.value]))));
  return [...new Map(out.map((f) => [`${f.game}~${f.source}~${f.startsAt}`, f])).values()];
}

/** Keeps what the stores say now (migration 0383). Nothing before the migration. Never edits or removes a row. */
export async function keepStarts(sql: Sql): Promise<number> {
  if (!(await hasColumn(sql, "game_start_facts", "starts_at"))) return 0;
  const facts = await gatherStarts(sql);
  let n = 0;
  for (let i = 0; i < facts.length; i += 2000) {
    const part = facts.slice(i, i + 2000);
    n += ((await sql.query(`insert into game_start_facts (game, source, starts_at) select * from unnest($1::text[], $2::text[], $3::timestamptz[]) on conflict do nothing returning 1`, [part.map((f) => f.game), part.map((f) => f.source), part.map((f) => f.startsAt)])) as unknown[]).length;
  }
  return n;
}

/** The whole start book: what the stores say now, what they said before, and the bookmakers' lines. */
export async function startBook(sql: Sql): Promise<StartBook> {
  const book = emptyBook();
  for (const f of await gatherStarts(sql)) addStart(book, f.game, f.startsAt);
  for (const r of (await sql.query(`select game, starts_at from game_start_facts`).catch(() => [])) as unknown as Array<{ game: string; starts_at: unknown }>) addStart(book, r.game, isoOf(r.starts_at));
  for (const [key, at] of await newestLines(sql)) {
    const cut = key.indexOf("|");
    const k = gameKeys(key.slice(0, cut), key.slice(cut + 1));
    if (k) for (const game of new Set([k.own, k.untimed])) addLine(book, game, at);
  }
  return book;
}

/** The start book for a few bets of one question page: read by key from what is kept, not from every store. */
export async function startsFor(sql: Sql, venue: string, ids: readonly string[]): Promise<StartBook> {
  const book = emptyBook();
  const games = [...new Set(ids.flatMap((id) => gameKeys(venue, id)?.own ?? []))];
  if (!games.length) return book;
  for (const r of (await sql.query(`select game, starts_at from game_start_facts where game = any($1::text[])`, [games]).catch(() => [])) as unknown as Array<{ game: string; starts_at: unknown }>) addStart(book, r.game, isoOf(r.starts_at));
  return book;
}
