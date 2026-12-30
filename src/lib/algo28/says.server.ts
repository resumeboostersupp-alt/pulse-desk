// algo28 (register 2026-12-30-algo28-starts-still-not-known). GET /api/jobs?mode=algo28-starts: where the known starts come from
// (rule 2), what the exchanges' other times lie from them (rules 5 and 6), and how old the prices behind each new BUY were
// (rule 7). what=late walks the boards' BUY rows made after a known start, by league and time since it.
// TIMES AND IDS ONLY: no statement here reads how a bet ended, a side, a price or a profit (says.test.ts).
import type { Sql } from "../db.ts";
import { BUYS_SQL, CALL_MS, PART_ROWS, walk } from "../algo27/prices.server.ts";
import { hasColumn, startBook } from "../game-start.server.ts";
import { bookFacts, gameKeys, startBounds, type StartBook } from "../game-start.ts";

const MIN = 60_000;
/** Rule 5: this many games, and all gaps within this many minutes, before an expected result time bounds a start. */
export const BOUND_GAMES = 100;
export const BOUND_SPREAD_MIN = 30;

export type Say = { game: string; series: string; field: string; at: number };
export type Gap = { games: number; shortestMin: number; middleMin: number; longestMin: number };

/** The bet a kept key stands for, enough to ask what is known of its start. */
const idOf = (s: Say): { venue: string; id: string } => {
  const cut = s.game.indexOf("|");
  return s.game.startsWith("polymarket|") ? { venue: "polymarket", id: s.game.slice(cut + 1) } : { venue: "kalshi", id: `${s.series}-${s.game.slice(cut + 1)}-X` };
};
const startKnown = (book: StartBook, s: Say): number | null => {
  const b = idOf(s);
  const k = startBounds(bookFacts(book, b.venue, b.id));
  return k.known === "time" ? k.lo : null;
};

/** One time a game, series and field. A game given two different ones is left out (rule 5). */
export function single(says: readonly Say[]): Say[] {
  const by = new Map<string, Say | null>();
  for (const s of says) {
    const key = `${s.series}~${s.field}~${s.game}`;
    const had = by.get(key);
    by.set(key, had === undefined ? s : had && had.at === s.at ? had : null);
  }
  return [...by.values()].filter((s): s is Say => s != null);
}

/** Minutes from the known start to the other time, by field and series. */
export function gaps(says: readonly Say[], book: StartBook): Record<string, Record<string, Gap>> {
  const all = new Map<string, number[]>();
  for (const s of single(says)) {
    const start = startKnown(book, s);
    if (start == null) continue;
    const key = `${s.field}~${s.series || "Polymarket"}`;
    all.set(key, [...(all.get(key) ?? []), (s.at - start) / MIN]);
  }
  const out: Record<string, Record<string, Gap>> = {};
  for (const [key, list] of [...all].sort((a, b) => b[1].length - a[1].length)) {
    const [field, series] = key.split("~");
    const x = list.sort((a, b) => a - b);
    (out[field] ??= {})[series] = { games: x.length, shortestMin: x[0], middleMin: x[Math.floor((x.length - 1) / 2)], longestMin: x[x.length - 1] };
  }
  return out;
}

export const bounds = (g: Gap): boolean => g.games >= BOUND_GAMES && g.longestMin - g.shortestMin < BOUND_SPREAD_MIN;

/** Rule 5: the latest a game may have started, keyed "series~game", for the series that pass and the games whose start is not known. A BOUND, never a start. */
export function boundsOf(says: readonly Say[], book: StartBook): Map<string, number> {
  const due = single(says.filter((s) => s.field === "due" && s.series));
  const by = gaps(due, book).due ?? {};
  return new Map(due.flatMap((s) => (by[s.series] && bounds(by[s.series]) && startKnown(book, s) == null ? [[`${s.series}~${s.game}`, s.at - by[s.series].shortestMin * MIN] as [string, number]] : [])));
}

/** The other times kept (migration 0392); none before it. */
async function keptSays(sql: Sql): Promise<Say[]> {
  if (!(await hasColumn(sql, "game_time_says", "says_at"))) return [];
  const rows = (await sql.query(`select game, series, field, extract(epoch from says_at)::float8 * 1000 as at from game_time_says`)) as unknown as Say[];
  return rows.map((r) => ({ ...r, at: Number(r.at) }));
}
export const dueBounds = async (sql: Sql, book: StartBook): Promise<Map<string, number>> => boundsOf(await keptSays(sql).catch(() => []), book);

// ---------------------------------------------------------------- rule 7: the age of each price
export type Ages = { rows: number; middleMin: number | null; nineInTenMin: number | null; oldestMin: number | null; over10: number; over30: number; over60: number };
export function agesOf(minutes: readonly number[]): Ages {
  const x = minutes.filter(Number.isFinite).sort((a, b) => a - b);
  const at = (q: number) => (x.length ? Math.round(x[Math.min(x.length - 1, Math.ceil(q * x.length) - 1)] * 10) / 10 : null);
  return { rows: x.length, middleMin: at(0.5), nineInTenMin: at(0.9), oldestMin: at(1), over10: x.filter((v) => v > 10).length, over30: x.filter((v) => v > 30).length, over60: x.filter((v) => v > 60).length };
}
export const BUY_AGES_SQL = `select v.kind, extract(epoch from v.at - v.quote_at)::float8 / 60 as age, extract(epoch from v.at - v.other_quote_at)::float8 / 60 as other_age from bet_verdicts v where v.quote_at is not null`;
export const PICK_AGES_SQL = `select e.detail->>'reason' as kind, extract(epoch from e.made_at)::float8 * 1000 as at, e.detail->'legs'->0->>'quoteAt' as one, coalesce(e.detail->'legs'->1->>'quoteAt', e.detail->'other'->>'quoteAt') as two
  from estimates e where e.kind = 'best-bet' and e.detail->'legs'->0->>'quoteAt' is not null`;

async function priceAges(sql: Sql) {
  const say = (rows: Array<{ kind: string; one: number; two: number }>) =>
    Object.fromEntries([...new Set(rows.map((r) => r.kind))].sort().map((kind) => {
      const mine = rows.filter((r) => r.kind === kind);
      const both = mine.filter((r) => Number.isFinite(r.two));
      return [kind, { firstPrice: agesOf(mine.map((r) => r.one)), secondPrice: agesOf(both.map((r) => r.two)), apart: agesOf(both.map((r) => Math.abs(r.one - r.two))) }];
    }));
  const n = (x: unknown) => (x == null ? NaN : Number(x));
  const buys = (await hasColumn(sql, "bet_verdicts", "quote_at")) ? ((await sql.query(BUY_AGES_SQL)) as unknown as Array<{ kind: string; age: unknown; other_age: unknown }>) : [];
  const picks = (await sql.query(PICK_AGES_SQL)) as unknown as Array<{ kind: string; at: unknown; one: string; two: string | null }>;
  return {
    boardBuys: say(buys.map((r) => ({ kind: r.kind, one: n(r.age), two: n(r.other_age) }))),
    bestBets: say(picks.map((r) => ({ kind: r.kind, one: (n(r.at) - Date.parse(r.one)) / MIN, two: r.two ? (n(r.at) - Date.parse(r.two)) / MIN : NaN }))),
  };
}

// ---------------------------------------------------------------- BUYs made after a known start
export const SINCE = ["under 1 hour", "1 to 2 hours", "2 to 3 hours", "3 to 4 hours", "4 to 6 hours", "6 to 12 hours", "12 hours or more", "the day is over, start not known to the minute"] as const;
export function sinceWord(startedAt: number | null, at: number): (typeof SINCE)[number] {
  if (startedAt == null) return SINCE[7];
  const h = (at - startedAt) / 3600_000;
  return h < 1 ? SINCE[0] : h < 2 ? SINCE[1] : h < 3 ? SINCE[2] : h < 4 ? SINCE[3] : h < 6 ? SINCE[4] : h < 12 ? SINCE[5] : SINCE[6];
}
export type Late = { rows: number; since: Partial<Record<(typeof SINCE)[number], number>> };

/** Where the site stores a live score or game state, by league. Read off the code on 2026-12-30 (research/algo28/audit.md); no other league has one. */
export const LIVE_STATE: Record<string, string> = { NHL: "kv feed:sports-nhl (sports-slate.server.ts loadNhlWeek): score and state, read at most every 30 minutes, only the newest copy kept" };

export async function countStarts(sql: Sql, what: string | null, after: string | null, o: { rows?: number; ms?: number } = {}) {
  const began = Date.now();
  const book = await startBook(sql);
  const seconds = () => Math.round((Date.now() - began) / 1000);
  if (what === "late") {
    const leagues: Record<string, Late> = {};
    const w = await walk<{ id: string; kind: string; at: number }>(sql, BUYS_SQL, after ?? "", { rows: o.rows ?? PART_ROWS, until: began + (o.ms ?? CALL_MS) }, (bet) => {
      const b = startBounds(bookFacts(book, "kalshi", bet[0].id));
      if (b.known === "clash") return;
      const league = gameKeys("kalshi", bet[0].id)?.own.split("|")[0] ?? "";
      for (const r of bet) {
        if (!(Number(r.at) >= b.hi)) continue;
        const l = (leagues[league] ??= { rows: 0, since: {} });
        const word = sinceWord(b.known === "time" ? b.lo : null, Number(r.at));
        l.rows += 1;
        l.since[word] = (l.since[word] ?? 0) + 1;
      }
    });
    return { ok: true as const, what: "late", note: "The boards' BUY rows on Kalshi games made after a known start, by league and time since the start. Times and ids only. Call again with after=<next> until done, and add the parts up.", done: w.next == null, next: w.next, seconds: seconds(), leagues, liveStateStored: LIVE_STATE };
  }
  const from = (await sql.query(`select case when game like 'polymarket|%' then 'Polymarket' else split_part(game, '|', 1) end as league, source, count(distinct game)::int as games from game_start_facts group by 1, 2 order by 3 desc limit 400`).catch(() => [])) as unknown as Array<{ league: string; source: string; games: number }>;
  const says = await keptSays(sql);
  const beside = gaps(says, book);
  const passing = Object.entries(beside.due ?? {}).filter(([, g]) => bounds(g)).map(([series]) => series);
  return {
    ok: true as const, what: "sources",
    note: `Times and ids only. 'beside' is minutes from a known start to the exchange's other time; none of those times is taken for a start. A series' expected result time gives a bound only with ${BOUND_GAMES} games or more and under ${BOUND_SPREAD_MIN} minutes between its shortest and longest gap.`,
    seconds: seconds(), keptStarts: from, otherTimesKept: says.length, beside, bound: { series: passing, games: boundsOf(says, book).size }, priceAges: await priceAges(sql), liveStateStored: LIVE_STATE,
  };
}
