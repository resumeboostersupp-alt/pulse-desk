// What game-start.ts needs from the database (algo26, algo27, algo28). Store only.
import type { Sql } from "./db.ts";
import { gameStartOf, TICKER_MONTHS } from "./game-day.ts";
import { addLine, addStart, BOOK_SOURCES, emptyBook, gameKeys, sameGame, tickerDate, type StartBook, type StartFact } from "./game-start.ts";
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
function scheduled(league: "NFL" | "NHL", start: unknown, home: unknown, away: unknown, said: { first?: string | null; last?: string | null } = {}): StartFact[] {
  const startsAt = isoOf(start);
  if (!startsAt || typeof home !== "string" || typeof away !== "string" || !home || !away) return [];
  const codes = (t: string) => (league === "NFL" ? kalshiCodes(t) : [t]);
  const day = tickerDate(easternDay(Date.parse(startsAt)));
  return codes(home).flatMap((h) => codes(away).flatMap((a) => [`${a}${h}`, `${h}${a}`].map((pair) => ({ game: `${league}|${day}${pair}`, source: league.toLowerCase(), startsAt, saidOf: `${league}|${day}${pair}`, ...said }))));
}

/**
 * The starts in the two schedules the site keeps. Pure. A game put off or called off gives none. `now`: the week's schedule is
 * read anew, so it says its starts now; the forward records only repeat the start they were written with.
 */
export function scheduleFacts(kv: ReadonlyMap<string, unknown>, now: string | null = null): StartFact[] {
  const out: StartFact[] = [];
  for (const g of Object.values(obj(obj(kv.get("nfl-exchange-close")).games)).map(obj)) {
    const startsAt = isoOf(g.kickoff);
    if (!startsAt) continue;
    for (const venue of ["kalshi", "polymarket"]) {
      const id = obj(obj(g.markets)[venue]).id;
      const k = typeof id === "string" ? gameKeys(venue, id) : null;
      if (k) out.push({ game: k.untimed, source: "nfl", startsAt, saidOf: k.untimed });
    }
  }
  for (const r of Object.values(obj(obj(kv.get("nfl-game-forward")).rows)).map(obj)) out.push(...scheduled("NFL", r.kickoff, r.home, r.away));
  for (const r of Object.values(obj(obj(kv.get("sports-favourites-forward")).rows)).map(obj)) out.push(...scheduled("NHL", r.start, r.home, r.away));
  const week = obj(obj(kv.get("feed:sports-nhl")).data).games;
  for (const g of (Array.isArray(week) ? week : []).map(obj)) {
    if (g.scheduleState && g.scheduleState !== "OK") continue;
    out.push(...scheduled("NHL", g.start, obj(g.home).abbrev, obj(g.away).abbrev, { last: now }));
  }
  return out;
}

/** algo28: the kick-offs in the season's own file (nfl-season.server.ts: the newer of the site's file and the daily copy). They say what was said when it was built. */
export const seasonFacts = (season: { builtAt?: string; games?: ReadonlyArray<{ kickoff?: unknown; home?: unknown; away?: unknown }> }): StartFact[] =>
  (season.games ?? []).flatMap((g) => scheduled("NFL", g.kickoff, g.home, g.away, { first: isoOf(season.builtAt) }));

/** Every start the site's stores give right now. A store that cannot be read gives none; the others still count. */
export async function gatherStarts(sql: Sql, now = Date.now()): Promise<StartFact[]> {
  const out: StartFact[] = [];
  const said = new Date(now).toISOString();
  const read = async (q: string, args: unknown[] = []) => ((await sql.query(q, args).catch(() => [])) as unknown as Array<Record<string, unknown>>) ?? [];
  const put = (venue: unknown, id: unknown, source: string, at: unknown, when: { first?: string | null; last?: string | null } = {}) => {
    const k = gameKeys(String(venue), String(id));
    const startsAt = isoOf(at);
    if (k && startsAt) for (const game of new Set([k.own, k.untimed])) out.push({ game, source, startsAt, saidOf: k.own, ...when });
  };
  for (const r of await read(`select venue, id, source, starts_at, min(at) as first, max(at) as last from outside_marks where source = any($1::text[]) and starts_at is not null group by venue, id, source, starts_at`, [[...BOOK_SOURCES]])) put(r.venue, r.id, String(r.source), r.starts_at, { first: isoOf(r.first), last: isoOf(r.last) });
  for (const r of await read(`select venue, id, terms->>'starts' as starts_at from bet_rules where terms->>'starts' is not null`)) put(r.venue, r.id, "rules", r.starts_at, { last: said });
  for (const r of await read(`select distinct split_part(id, '-', 1) || '-' || split_part(id, '-', 2) as id from bets where venue = 'kalshi' and ${gameSql("id", true)}`)) put("kalshi", r.id, "ticker", gameStartOf(String(r.id)));
  const kv = await read(`select key, value from kv where key = any($1::text[])`, [["nfl-exchange-close", "nfl-game-forward", "sports-favourites-forward", "feed:sports-nhl"]]);
  out.push(...scheduleFacts(new Map(kv.map((r) => [String(r.key), r.value])), said));
  const season = await import("./nfl-season.server.ts").then((m) => m.loadNflSeason({ sql: sql as never })).catch(() => null);
  if (season) out.push(...seasonFacts(season));
  out.push(...(await import("./algo28/lists.server.ts").then((m) => m.keptListFacts(sql, now)).catch(() => [])));
  // One line for each start a source gives of one ticker or game: the first and the last time it was said.
  const one = new Map<string, StartFact>();
  for (const f of out) {
    const key = `${f.game}~${f.source}~${f.saidOf ?? ""}~${f.startsAt}`;
    const had = one.get(key);
    if (!had) one.set(key, f);
    else one.set(key, { ...had, first: [had.first, f.first].filter((x): x is string => !!x).sort()[0] ?? null, last: [had.last, f.last].filter((x): x is string => !!x).sort().pop() ?? null });
  }
  return [...one.values()];
}

/**
 * Keeps what the stores say now (migration 0383; who spoke of what and when: 0392). Nothing before the first of them. A start
 * is never edited or removed; only when it was last said is moved on, where the same source has said another start since.
 */
export async function keepStarts(sql: Sql, now = Date.now()): Promise<number> {
  if (!(await hasColumn(sql, "game_start_facts", "starts_at"))) return 0;
  const n = await writeStarts(sql, await gatherStarts(sql, now));
  await keepSays(sql).catch(() => 0);
  return n;
}

/** Writes stated starts; returns how many are new. */
export async function writeStarts(sql: Sql, all: readonly StartFact[]): Promise<number> {
  const whose = await hasColumn(sql, "game_start_facts", "said_at");
  // One row a game, source and start: the table's own key. Two tickers of one source with one start are one row.
  const facts = [...new Map(all.map((f) => [`${f.game}~${f.source}~${f.startsAt}`, f])).values()];
  let n = 0;
  for (let i = 0; i < facts.length; i += 2000) {
    const part = facts.slice(i, i + 2000);
    const three = [part.map((f) => f.game), part.map((f) => f.source), part.map((f) => f.startsAt)];
    if (!whose) {
      n += ((await sql.query(`insert into game_start_facts (game, source, starts_at) select * from unnest($1::text[], $2::text[], $3::timestamptz[]) on conflict do nothing returning 1`, three)) as unknown[]).length;
      continue;
    }
    n += ((await sql.query(
      `insert into game_start_facts (game, source, starts_at, said_of, said_at)
       select x.game, x.source, x.starts_at, x.said_of, coalesce(x.first, x.last, now()) from unnest($1::text[], $2::text[], $3::timestamptz[], $4::text[], $5::timestamptz[], $6::timestamptz[]) as x(game, source, starts_at, said_of, first, last)
       on conflict do nothing returning 1`,
      [...three, part.map((f) => f.saidOf ?? null), part.map((f) => f.first ?? null), part.map((f) => f.last ?? null)],
    )) as unknown[]).length;
    await sql.query(
      `update game_start_facts g set said_of = coalesce(g.said_of, x.said_of), said_at = greatest(coalesce(g.said_at, g.first_seen), case when o.newer then x.last end)
         from unnest($1::text[], $2::text[], $3::timestamptz[], $4::text[], $5::timestamptz[]) as x(game, source, starts_at, said_of, last)
         cross join lateral (select exists (select 1 from game_start_facts h where h.game = x.game and h.source = x.source and h.said_of = x.said_of and h.starts_at <> x.starts_at
                                              and coalesce(h.said_at, h.first_seen) > (select coalesce(m.said_at, m.first_seen) from game_start_facts m where m.game = x.game and m.source = x.source and m.starts_at = x.starts_at)) as newer) o
        where g.game = x.game and g.source = x.source and g.starts_at = x.starts_at and x.said_of is not null
          and (g.said_of is null or (g.said_of = x.said_of and o.newer and x.last > coalesce(g.said_at, g.first_seen)))`,
      [...three, part.map((f) => f.saidOf ?? null), part.map((f) => f.last ?? null)],
    );
  }
  return n;
}

/** algo28: the exchanges' other times for a game, kept from the listings' own answers. None of them is a start (migration 0392). */
export async function keepSays(sql: Sql): Promise<number> {
  if (!(await hasColumn(sql, "game_time_says", "says_at"))) return 0;
  const rows = (await sql.query(
    `select distinct r.venue, case when r.venue = 'kalshi' then split_part(r.id, '-', 1) || '-' || split_part(r.id, '-', 2) else r.id end as id, f.field, f.says_at
       from bet_rules r cross join lateral (values ('due', r.terms->>'due'), ('occurrence', r.terms->>'occ'), ('game start', r.terms->>'game')) as f(field, says_at)
      where f.says_at is not null and ((r.venue = 'kalshi' and f.field <> 'game start' and ${gameSql("r.id")}) or (r.venue = 'polymarket' and f.field = 'game start'))`,
  )) as unknown as Array<{ venue: string; id: string; field: string; says_at: string }>;
  const c: [string[], string[], string[], string[]] = [[], [], [], []];
  for (const r of rows) {
    const k = gameKeys(r.venue, r.id);
    const at = isoOf(r.says_at);
    if (!k || !at) continue;
    [k.own, r.venue === "kalshi" ? r.id.split("-")[0] : "", r.field, at].forEach((v, i) => c[i].push(v));
  }
  if (!c[0].length) return 0;
  return ((await sql.query(`insert into game_time_says (game, series, field, says_at) select * from unnest($1::text[], $2::text[], $3::text[], $4::timestamptz[]) on conflict do nothing returning 1`, c)) as unknown[]).length;
}

type KeptStart = { game: string; source: string; starts_at: unknown; said_of?: string | null; said_at?: unknown };
/** The kept starts, all or for a few keys, under the league's own name. Before migration 0392 they carry no "who of what and when". */
async function keptStarts(sql: Sql, keys?: readonly string[]): Promise<KeptStart[]> {
  const only = keys ? " where game = any($1::text[])" : "";
  const q = (cols: string) => sql.query(`select game, source, starts_at${cols} from game_start_facts${only}`, keys ? [[...keys]] : []) as unknown as Promise<KeptStart[]>;
  return q(", said_of, coalesce(said_at, first_seen) as said_at").catch(() => q("")).catch(() => []);
}
function addKept(book: StartBook, rows: readonly KeptStart[]): void {
  for (const r of rows) addStart(book, sameGame(r.game), isoOf(r.starts_at), { source: r.source, saidOf: r.said_of ? sameGame(r.said_of) : null, at: isoOf(r.said_at) });
}

/** The whole start book: what the stores say now, what they said before, and the bookmakers' lines. */
export async function startBook(sql: Sql, now = Date.now()): Promise<StartBook> {
  const book = emptyBook();
  for (const f of await gatherStarts(sql, now)) addStart(book, f.game, f.startsAt, { source: f.source, saidOf: f.saidOf, at: f.last ?? f.first ?? null });
  addKept(book, await keptStarts(sql));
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
  const games = new Set(ids.flatMap((id) => gameKeys(venue, id)?.own ?? []));
  // Rows kept before algo28 stand under the whole series.
  if (venue === "kalshi") for (const id of ids) for (const g of [...games]) games.add(`${id.split("-")[0]}${g.slice(g.indexOf("|"))}`);
  if (!games.size) return book;
  addKept(book, await keptStarts(sql, [...games]));
  return book;
}
