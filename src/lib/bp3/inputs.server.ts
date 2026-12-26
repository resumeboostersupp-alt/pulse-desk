// bp3 (beat the price, round 3 of 30, 2026-12-26): the two stored inputs props-book-v1 and props-count-v1 read at the
// daily crowd write, and the read-only counts route. This site's store only: no request leaves the server.
//   sportsbook pairs   estimates kind "props-book": ONLY the book's own fields (ticker, threshold, book, bookAt). The
//                      pair's Kalshi bid, ask and mid (and the row's quoted) are never selected (bp3.test.ts guards it).
//   game lines         estimates kind "game", slot "line": the game's label, when the row was written, implied points.
// bp3Check counts rows written by version, source and silent reason; it never reads an outcome (no hit, no grade).
import type { Sql } from "@/lib/db";
import type { StoredBook, StoredGameLine } from "./props-book";

const num = (v: unknown): number | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** The stored sportsbook pairs (book fields only) read at most `hours` before `writeAt`, and the game line rows. */
export async function readBookInputs(sql: Sql, writeAt: number, hours = 48): Promise<{ books: StoredBook[]; gameLines: StoredGameLine[] }> {
  const at = new Date(writeAt).toISOString();
  const since = new Date(writeAt - hours * 3600_000).toISOString();
  const bookRows = await sql<{ ticker: string | null; threshold: unknown; book: unknown; book_at: string | null }>`
    select detail->>'ticker' as ticker, detail->>'threshold' as threshold, detail->>'book' as book, detail->>'bookAt' as book_at
    from estimates where kind = 'props-book' and made_at <= ${at}::timestamptz and made_at >= ${since}::timestamptz`;
  const books: StoredBook[] = bookRows.flatMap((r) => {
    const threshold = num(r.threshold);
    const book = num(r.book);
    return r.ticker && r.book_at && threshold != null && book != null ? [{ ticker: r.ticker, threshold, book, bookAt: r.book_at }] : [];
  });
  const lineRows = await sql<{ game: string | null; made_at: string; home: unknown; away: unknown }>`
    select detail->>'game' as game, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made_at, detail->>'homeImplied' as home, detail->>'awayImplied' as away
    from estimates where kind = 'game' and slot = 'line' and made_at <= ${at}::timestamptz and due_at >= ${since}::timestamptz`;
  const gameLines: StoredGameLine[] = lineRows.flatMap((r) => (r.game ? [{ game: r.game, madeAt: String(r.made_at), homeImplied: num(r.home), awayImplied: num(r.away) }] : []));
  return { books, gameLines };
}

export type Bp3Check = {
  ok: boolean;
  registerIds: string[];
  book: Array<{ day: string; rows: number; spoke: number; spoke2: number; book: number; game: number; held: number }>;
  bookSilent: Array<{ why: string; rows: number }>;
  count: Array<{ day: string; rows: number; spoke: number }>;
  countSilent: Array<{ why: string; rows: number }>;
  ratio: { p10: number | null; p50: number | null; p90: number | null; n: number };
  note: string;
};

/** Read only: props-book-v1 and props-count-v1 rows by write day and silent reason. Counts only, never an outcome. */
export async function bp3Check(sql: Sql): Promise<Bp3Check> {
  const book = await sql<{ day: string; rows: number; spoke: number; spoke2: number; book: number; game: number; held: number }>`
    select slot as day, count(*)::int as rows, count(*) filter (where detail->>'oursBook' is not null)::int as spoke,
      count(*) filter (where detail->>'oursBook2' is not null)::int as spoke2,
      count(*) filter (where detail->>'bookSrc' = 'book')::int as book, count(*) filter (where detail->>'bookSrc' = 'game')::int as game,
      count(*) filter (where detail->>'bookWhy' like '%ratio held%')::int as held
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'bookV' is not null group by 1 order by 1 desc limit 30`;
  const bookSilent = await sql<{ why: string; rows: number }>`
    select coalesce(detail->>'bookWhy', 'none') as why, count(*)::int as rows from estimates
    where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'bookV' is not null and detail->>'oursBook' is null group by 1 order by 2 desc limit 20`;
  const count = await sql<{ day: string; rows: number; spoke: number }>`
    select slot as day, count(*)::int as rows, count(*) filter (where detail->>'oursCount' is not null)::int as spoke
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'countV' is not null group by 1 order by 1 desc limit 30`;
  const countSilent = await sql<{ why: string; rows: number }>`
    select coalesce(detail->>'countWhy', 'none') as why, count(*)::int as rows from estimates
    where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'countV' is not null and detail->>'oursCount' is null group by 1 order by 2 desc limit 20`;
  const [r] = await sql<{ p10: unknown; p50: unknown; p90: unknown; n: number }>`
    select percentile_cont(0.1) within group (order by (detail->>'bookRatio')::float8) as p10, percentile_cont(0.5) within group (order by (detail->>'bookRatio')::float8) as p50,
      percentile_cont(0.9) within group (order by (detail->>'bookRatio')::float8) as p90, count(*)::int as n
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'bookSrc' = 'book'`;
  const rows = book.reduce((s, b) => s + b.rows, 0);
  return {
    ok: true,
    registerIds: ["2026-12-26-bp3-props-book-forward", "2026-12-26-bp3-props-book-v2-forward", "2026-12-26-bp3-props-count-forward"],
    book: book.map((b) => ({ day: String(b.day), rows: Number(b.rows), spoke: Number(b.spoke), spoke2: Number(b.spoke2), book: Number(b.book), game: Number(b.game), held: Number(b.held) })),
    bookSilent: bookSilent.map((b) => ({ why: String(b.why), rows: Number(b.rows) })),
    count: count.map((c) => ({ day: String(c.day), rows: Number(c.rows), spoke: Number(c.spoke) })),
    countSilent: countSilent.map((c) => ({ why: String(c.why), rows: Number(c.rows) })),
    ratio: { p10: num(r?.p10), p50: num(r?.p50), p90: num(r?.p90), n: Number(r?.n ?? 0) },
    note: rows ? `${rows} Props rows carry props-book-v1 so far; counts only, nothing graded is read.` : "No Props row carries props-book-v1 yet (written from the first daily write after deploy).",
  };
}
