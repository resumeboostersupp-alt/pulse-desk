// algo27 (register 2026-12-30-algo27-prices-during-games, rules 2 and 3). GET /api/jobs?mode=algo27-prices[&what=buys][&after=<id>]:
// the whole table of daily bet prices on Kalshi games, counted against each game's start, walked in parts. One call reads as
// many parts as its time allows and answers `next`; the next call carries it as `after`, until `done`. what=buys walks the
// boards' BUY rows on games the same way, by week, for the question of a limit before the start.
// TIMES AND IDS ONLY: no statement here reads how a bet ended, a side, a price or a profit (prices.server.test.ts).
import type { Sql } from "../db.ts";
import { gameSql, newestLines, startBook } from "../game-start.server.ts";
import { bookFacts, gameKeys, startBounds, stateIn, type StartBook, type StartState } from "../game-start.ts";
import { dueBounds } from "../algo28/says.server.ts";

/** Rows in one read, and how long one call goes on starting new reads. The route's own limit is 60 seconds. */
export const PART_ROWS = 25_000;
export const CALL_MS = 25_000;
const HOUR = 3600_000, DAY = 24 * HOUR;

export type Tally = { rows: number; before: number; inside: number; started: number; unknown: number };
export const tally = (): Tally => ({ rows: 0, before: 0, inside: 0, started: 0, unknown: 0 });
const bump = (t: Tally, s: StartState) => {
  t.rows += 1;
  t[s === "ahead" ? "before" : s] += 1;
};
const into = (m: Record<string, Tally>, k: string, s: StartState) => bump((m[k] ??= tally()), s);

export type MarkRow = { id: string; day: string; at: number; closes: number };
/** Which of one bet's daily prices a test reads, by its own words on time. A band of prices is not applied here, so each count is a ceiling. */
export const READS: ReadonlyArray<{ name: string; entry: string; pick: (rows: readonly MarkRow[]) => MarkRow[] }> = [
  { name: "long-shot and favourite bands", entry: "2026-12-08-favourite-longshot-bands-forward", pick: (x) => last(x.filter((r) => r.day >= "2026-12-09" && r.at <= r.closes - DAY && r.closes <= r.at + 42 * DAY)) },
  { name: "cheap yes, before its band of prices", entry: "2026-12-01-cheap-yes-forward", pick: (x) => last(x.filter((r) => r.day >= "2026-12-02" && r.at <= r.closes - DAY)) },
  { name: "thin quotes, every bet's first price (the test takes one bet a game question)", entry: "2026-12-02-live-scorecard-tier-test", pick: (x) => x.filter((r) => r.day >= "2026-12-02" && r.at <= x[0].closes - DAY).slice(0, 1) },
  { name: "history v2, history v3 and time decay (read once, 20 December): one price a bet for each stretch of days to the close", entry: "2026-12-20-bets7-history-v2-backtest, 2026-12-20-bets7-time-decay-backtest, 2026-12-20-bets8-history-v3-backtest", pick: (x) => firstPerStretch(x.filter((r) => r.day < "2026-12-21")) },
  { name: "the record cells behind the boards' history BUYs: the last price a day before the close", entry: "2026-12-14-bets5-verdict-forward (its history rule)", pick: (x) => last(x.filter((r) => r.day <= new Date(r.closes - DAY).toISOString().slice(0, 10))) },
];
function last(x: readonly MarkRow[]): MarkRow[] {
  return x.slice(-1);
}
function firstPerStretch(x: readonly MarkRow[]): MarkRow[] {
  const seen = new Map<number, MarkRow>();
  for (const r of x) {
    const h = (r.closes - r.at) / HOUR;
    if (h < 6 || h > 1080) continue;
    const k = h < 24 ? 0 : h < 72 ? 1 : h < 168 ? 2 : h < 336 ? 3 : 4;
    if (!seen.has(k)) seen.set(k, r);
  }
  return [...seen.values()];
}

export type Counts = {
  /** Every daily price on a game: by what the bet alone shows (algo26), and with the start book (algo27). */
  alone: Tally;
  all: Tally;
  /** Why a start is still not known, with the book. */
  unknownWhy: { day: number; line: number; none: number; clash: number };
  byTest: Record<string, Tally>;
  /** Kalshi series, for the ones with the most unknown starts. */
  bySeries: Record<string, Tally>;
  byWeek: Record<string, Tally>;
  /** algo28, rule 5: prices still not known above that were taken after a bound on the start. Said apart: a bound is no start. */
  afterBound: number;
};
export const emptyCounts = (): Counts => ({ alone: tally(), all: tally(), unknownWhy: { day: 0, line: 0, none: 0, clash: 0 }, byTest: {}, bySeries: {}, byWeek: {}, afterBound: 0 });

/** The Monday (UTC) of a moment's week. */
export const weekOf = (at: number): string => new Date(Math.floor((at / DAY + 3) / 7) * 7 * DAY - 3 * DAY).toISOString().slice(0, 10);

/** One bet's rows, in order of day, into the counts. Pure. */
export function countBet(out: Counts, rows: readonly MarkRow[], book: StartBook, alone: ReadonlyMap<string, string>, latest: ReadonlyMap<string, number> = new Map()): void {
  const id = rows[0].id;
  const facts = bookFacts(book, "kalshi", id);
  const bounds = startBounds(facts), own = startBounds({ venue: "kalshi", id, line: alone.get(id) ?? null });
  const bound = latest.get(`${id.split("-")[0]}~${gameKeys("kalshi", id)?.own}`);
  for (const r of rows) {
    const s = stateIn(bounds, r.at);
    if (s === "unknown" && bound != null && r.at >= bound) out.afterBound += 1;
    bump(out.alone, stateIn(own, r.at));
    bump(out.all, s);
    into(out.bySeries, id.split("-")[0], s);
    into(out.byWeek, weekOf(r.at), s);
    if (s === "unknown") out.unknownWhy[bounds.known === "time" ? "none" : bounds.known] += 1;
  }
  for (const t of READS) for (const r of t.pick(rows)) into(out.byTest, t.name, stateIn(bounds, r.at));
}

export const MARKS_SQL = `select v.id, v.day::text as day, extract(epoch from v.marked_at)::float8 * 1000 as at, extract(epoch from v.closes_at)::float8 * 1000 as closes
  from bet_marks v where v.venue = 'kalshi' and v.id > $1 and v.marked_at is not null and v.closes_at is not null and ${gameSql("v.id")} order by v.id, v.day limit $2`;
export const BUYS_SQL = `select v.id, v.kind, extract(epoch from v.at)::float8 * 1000 as at
  from bet_verdicts v where v.venue = 'kalshi' and v.id > $1 and ${gameSql("v.id")} order by v.id, v.kind limit $2`;

/** Reads on by id until the table or the time ends. A bet cut in two by the size of a read is left whole to the next one. */
export async function walk<R extends { id: string }>(sql: Sql, q: string, after: string, o: { rows: number; until: number }, each: (bet: R[]) => void): Promise<{ next: string | null; reads: number }> {
  let from = after, reads = 0;
  do {
    const rows = (await sql.query(q, [from, o.rows])) as unknown as R[];
    reads += 1;
    const whole = rows.length < o.rows;
    const tail = rows[rows.length - 1]?.id;
    const keep = whole ? rows : rows.filter((r) => r.id !== tail);
    if (!whole && !keep.length) throw new Error(`one bet holds more than ${o.rows} rows`);
    for (let i = 0; i < keep.length; ) {
      let j = i + 1;
      while (j < keep.length && keep[j].id === keep[i].id) j += 1;
      each(keep.slice(i, j));
      i = j;
    }
    if (whole) return { next: null, reads };
    from = keep[keep.length - 1].id;
  } while (Date.now() < o.until);
  return { next: from, reads };
}

export type PricesAnswer = { ok: true; what: "prices" | "buys"; note: string; done: boolean; next: string | null; reads: number; seconds: number; counts?: Counts; buys?: Record<string, Record<string, Tally>> };

export async function countPrices(sql: Sql, what: string | null, after: string | null, o: { rows?: number; ms?: number } = {}): Promise<PricesAnswer> {
  const began = Date.now();
  const book = await startBook(sql);
  const limits = { rows: o.rows ?? PART_ROWS, until: began + (o.ms ?? CALL_MS) };
  const end = (w: { next: string | null; reads: number }) => ({ done: w.next == null, next: w.next, reads: w.reads, seconds: Math.round((Date.now() - began) / 1000) });
  const words = "Times and ids only. 'before' is more than an hour before the start, 'inside' within that hour, 'started' after it. Add the parts up (research/algo27/add-parts.mjs).";
  if (what === "buys") {
    const buys: Record<string, Record<string, Tally>> = {};
    const w = await walk<{ id: string; kind: string; at: number }>(sql, BUYS_SQL, after ?? "", limits, (bet) => {
      const bounds = startBounds(bookFacts(book, "kalshi", bet[0].id));
      for (const r of bet) into((buys[r.kind] ??= {}), weekOf(Number(r.at)), stateIn(bounds, Number(r.at)));
    });
    return { ok: true, what: "buys", note: `The boards' BUY rows on Kalshi games, by kind and by week from Monday. ${words}`, ...end(w), buys };
  }
  // What the bet alone shows, as algo26 counted it: its own ticker and a line on that same bet.
  const alone = new Map([...(await newestLines(sql))].flatMap(([k, at]) => (k.startsWith("kalshi|") ? [[k.slice(7), at] as [string, string]] : [])));
  const latest = await dueBounds(sql, book);
  const counts = emptyCounts();
  const w = await walk<MarkRow>(sql, MARKS_SQL, after ?? "", limits, (bet) => countBet(counts, bet.map((r) => ({ id: r.id, day: r.day, at: Number(r.at), closes: Number(r.closes) })), book, alone, latest));
  return { ok: true, what: "prices", note: `The daily prices on Kalshi games. 'alone' is what each bet itself shows; 'all' adds what the site knows of its game from elsewhere. ${words}`, ...end(w), counts };
}
