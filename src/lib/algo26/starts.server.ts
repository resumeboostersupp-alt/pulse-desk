// algo26, item 1 (GET /api/jobs?mode=algo26-starts[&record=<name>][&from=day&to=day], cron secret): how many rows of each forward record on
// game questions were written more than an hour before the start, within the hour, after it, or with no start on record.
// TIMES AND IDS ONLY. No statement here reads how a bet ended, whether a row was graded, a side, a price or a profit
// (starts.server.test.ts holds the list of words). Read only; asks nobody anything.
import type { Sql } from "../db.ts";
import { newestLines } from "../game-start.server.ts";
import { BOOK_SOURCES, startBounds, startState } from "../game-start.ts";

/** Most rows read per record; more than this is said, never hidden. */
export const ROWS_MAX = 40_000;
const MONTHS = "JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC";
/** A Kalshi ticker shaped like a game's (game-day.ts GAME_SHAPE), in SQL. */
const gameSql = (col: string) => `${col} ~ '-[0-9]{2}(${MONTHS})[0-9]{2}([0-9]{4})?[A-Z0-9]{4}'`;
const BOOKS = BOOK_SOURCES.map((s) => `'${s}'`).join(", ");
const GAMES = `(venue = 'kalshi' and ${gameSql("ID")}) or exists (select 1 from outside_marks g where g.venue = T.venue and g.id = ID and g.source in (${BOOKS}))`;
const games = (t: string, id: string) => GAMES.replaceAll("ID", `${t}.${id}`).replaceAll("T.venue", `${t}.venue`).replace("(venue =", `(${t}.venue =`);

type Row = { venue: string; id: string; at: unknown; starts?: unknown; closes?: unknown; quote?: unknown; line?: unknown; grp?: string | null; first?: boolean | null };
type Rec = { name: string; registers: string; what: string; sql: string; heavy?: true };

/** Every forward record that writes rows on game questions and keeps the bet's id. */
export const RECORDS: readonly Rec[] = [
  { name: "flags", registers: "2026-12-08-bm-flags-sports-forward", what: "flags on game winners (bet_ref_flags)", sql: `select f.venue, f.id, f.at, to_jsonb(f)->>'starts_at' as starts, f.closes_at as closes, to_jsonb(f)->>'quote_at' as quote, to_jsonb(f)->>'line_at' as line, true as first from bet_ref_flags f where f.family = 'sports' order by f.at desc` },
  { name: "references", registers: "2026-12-08-bm-flags-sports-forward (reported beside the flags)", what: "references on game winners, one a bet a day (bet_refs)", sql: `select r.venue, r.id, r.at, to_jsonb(r)->>'starts_at' as starts, r.closes_at as closes, r.quote_at as quote, nullif(r.source_as_of, '') as line, not exists (select 1 from bet_refs e where e.venue = r.venue and e.id = r.id and e.family = r.family and e.day < r.day) as first from bet_refs r where r.family = 'sports' order by r.at desc` },
  { name: "lines", registers: "2026-12-02-outside-forward", what: "bookmakers' lines beside the price of the same moment (outside_marks)", sql: `select m.venue, m.id, m.at, to_jsonb(m)->>'starts_at' as starts, m.closes_at as closes, m.at as quote, nullif(m.source_as_of, '') as line, m.source as grp from outside_marks m where m.source in (${BOOKS}) order by m.at desc` },
  { name: "picks", registers: "2026-12-08-picks-bets-forward", what: "the picks list, picks on game winners", sql: `select e.detail->>'venue' as venue, e.detail->>'id' as id, e.made_at as at, e.detail->>'startsAt' as starts, e.detail->>'closesAt' as closes, e.detail->>'quoteAt' as quote, nullif(e.detail->>'refAsOf', '') as line, (e.detail->>'first')::boolean as first from estimates e where e.kind = 'pick' and e.subject like 'bets:%' and e.detail->>'family' = 'sports' order by e.made_at desc` },
  { name: "best-bets", registers: "2026-12-12 bestbets records (one entry a reason)", what: "best bets right now, rows with a game in them", sql: `select l.x->>'venue' as venue, l.x->>'id' as id, e.made_at as at, e.detail->>'closesAt' as closes, e.detail->>'reason' as grp, (e.detail->>'first')::boolean as first from estimates e cross join lateral (select y as x from jsonb_array_elements(case when jsonb_typeof(e.detail->'legs') = 'array' then e.detail->'legs' else '[]'::jsonb end) y where (y->>'venue' = 'kalshi' and ${gameSql("(y->>'id')")}) or exists (select 1 from outside_marks g where g.venue = y->>'venue' and g.id = y->>'id' and g.source in (${BOOKS})) limit 1) l where e.kind = 'best-bet' order by e.made_at desc` },
  { name: "verdicts", registers: "2026-12-14-bets5-verdict-forward and the entries of its later kinds", what: "BUY rows of the boards, by kind (bet_verdicts)", sql: `select v.venue, v.id, v.at, v.closes_at as closes, v.kind as grp from bet_verdicts v where ${games("v", "id")} order by v.at desc` },
  { name: "outside-view", registers: "2026-12-12-bet-outside-view-forward", what: "the outside view, one a question a day (bet_view_marks)", sql: `select v.venue, v.outcome_id as id, v.at, v.closes_at as closes, 'version ' || v.version as grp from bet_view_marks v where ${games("v", "outcome_id")} order by v.at desc` },
  { name: "ladder", registers: "2026-12-22-outside1-ladder-forward", what: "the source ladder's daily rows (bet_ladder_marks)", sql: `select v.venue, v.outcome_id as id, v.at, v.closes_at as closes, 'version ' || v.version as grp from bet_ladder_marks v where ${games("v", "outcome_id")} order by v.at desc` },
  { name: "mood", registers: "2026-12-14-sentiment4-mood-calibration", what: "news mood rows with an outcome named (bet_mood_marks)", sql: `select v.venue, v.outcome_id as id, v.at from bet_mood_marks v where v.outcome_id <> '' and (${games("v", "outcome_id")}) order by v.at desc` },
  { name: "stance", registers: "2026-12-14-sentiment4-bet-stance-model, 2026-12-23-weak1-stance-fast-entry-forward", what: "paper entries after a news item (bet_stance_paper), by the entry's quote time", sql: `select v.venue, v.outcome_id as id, v.entry_at as at from bet_stance_paper v where v.entry_at is not null and (${games("v", "outcome_id")}) order by v.entry_at desc` },
  { name: "late", registers: "2026-12-08-late-favourite-drift-forward", what: "late favourites, by the entry's quote time (bet_late)", sql: `select v.venue, v.id, v.entry_at as at, v.closes_at as closes from bet_late v where ${games("v", "id")} order by v.entry_at desc` },
  { name: "maker", registers: "2026-12-08-kalshi-dear-maker-tapes-forward", what: "resting paper orders (maker_orders)", sql: `select 'kalshi' as venue, m.ticker as id, m.placed_at as at, m.close_at as closes from maker_orders m where ${gameSql("m.ticker")} order by m.placed_at desc` },
  { name: "pairs", registers: "2026-12-06-h10-gap-sightings", what: "matched-pair gaps, by when first seen (arb_sightings)", sql: `select 'kalshi' as venue, split_part(a.key, '|', 2) as id, a.first_seen as at from arb_sightings a where a.key like 'cross|%' and ${gameSql("split_part(a.key, '|', 2)")} order by a.first_seen desc` },
  { name: "daily-prices", registers: "2026-12-08-favourite-longshot-bands-forward and the daily price records", what: "each bet's daily price (bet_marks); a large table, so only when asked for", heavy: true, sql: `select v.venue, v.id, v.marked_at as at, v.closes_at as closes, v.marked_at as quote from bet_marks v where v.marked_at is not null and v.venue = 'kalshi' and ${gameSql("v.id")} order by v.day desc` },
];

/** Records that carry their own kickoff in the row: counted in the database, by kind. */
export const KICKOFF_SQL = `with x as (select kind, made_at, coalesce((detail->>'kickoff')::timestamptz, case when kind in ('nfl-top', 'game') then due_at - interval '4 hours 30 minutes' end) as k
    from estimates where (kind like 'props-%' or kind like 'nfl-%' or kind = 'game') and kind not like 'props-gate%')
  select kind, count(*)::int as rows, (count(*) filter (where made_at < k - interval '1 hour'))::int as before, (count(*) filter (where made_at >= k - interval '1 hour' and made_at < k))::int as inside,
    (count(*) filter (where made_at >= k))::int as started, (count(*) filter (where k is null))::int as unknown from x group by kind order by kind`;
export const NHL_SQL = `select (count(*))::int as rows, (count(*) filter (where w < s - 3600000))::int as before, (count(*) filter (where w >= s - 3600000 and w < s))::int as inside, (count(*) filter (where w >= s))::int as started, (count(*) filter (where s is null or w is null))::int as unknown
  from (select (e.value->>'start')::float8 as s, (e.value->>'writtenAt')::float8 as w from kv, jsonb_each(case when jsonb_typeof(kv.value->'rows') = 'object' then kv.value->'rows' else '{}'::jsonb end) e where kv.key = 'sports-favourites-forward') x`;

export type StartTally = { rows: number; before: number; inside: number; started: number; unknown: number };
export type StartCount = StartTally & {
  record: string;
  registers: string;
  what: string;
  /** Why a start is not known: only the day is in the ticker, only a line shows it, nothing does, or two facts disagree. */
  unknownWhy: { day: number; line: number; none: number; clash: number };
  /** The rows a judge counts: each bet's first. Absent where the table keeps no such mark. */
  firsts?: StartTally;
  groups?: Record<string, StartTally>;
  /** Rows whose price was read after the start, and rows written after the stated close. */
  priceAfterStart: number;
  afterClose: number;
  /** Hours from the line's own time to the row, where both are stored. */
  lineAge: { n: number; median: number | null; most: number | null };
  cut?: true;
};

const tally = (): StartTally => ({ rows: 0, before: 0, inside: 0, started: 0, unknown: 0 });
const bump = (t: StartTally, s: "ahead" | "inside" | "started" | "unknown") => {
  t.rows += 1;
  t[s === "ahead" ? "before" : s] += 1;
};
const iso = (x: unknown): string | null => {
  const t = x == null || x === "" ? NaN : x instanceof Date ? x.getTime() : Date.parse(String(x));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** One record's rows against their starts. Pure. */
export function countStarts(rec: Pick<Rec, "name" | "registers" | "what">, rows: readonly Row[], lines: ReadonlyMap<string, string>): StartCount {
  const out: StartCount = { record: rec.name, registers: rec.registers, what: rec.what, ...tally(), unknownWhy: { day: 0, line: 0, none: 0, clash: 0 }, priceAfterStart: 0, afterClose: 0, lineAge: { n: 0, median: null, most: null } };
  const ages: number[] = [];
  for (const r of rows) {
    const at = Date.parse(iso(r.at) ?? "");
    const facts = { venue: String(r.venue), id: String(r.id), stated: [iso(r.starts)], line: lines.get(`${r.venue}|${r.id}`) ?? null };
    const s = startState(facts, at);
    bump(out, s);
    if (s === "unknown") {
      const k = startBounds(facts).known;
      out.unknownWhy[k === "time" ? "none" : k] += 1;
    }
    if (r.first === true) bump((out.firsts ??= tally()), s);
    if (r.grp) bump(((out.groups ??= {})[r.grp] ??= tally()), s);
    const quote = iso(r.quote), closes = iso(r.closes), line = iso(r.line);
    if (quote && startState(facts, Date.parse(quote)) === "started") out.priceAfterStart += 1;
    if (closes && at >= Date.parse(closes)) out.afterClose += 1;
    if (line && Number.isFinite(at)) ages.push((at - Date.parse(line)) / 3600_000);
  }
  ages.sort((a, b) => a - b);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  if (ages.length) out.lineAge = { n: ages.length, median: r1(ages[Math.floor((ages.length - 1) / 2)]), most: r1(ages[ages.length - 1]) };
  return out;
}

export async function countAllStarts(sql: Sql, only?: string | null, days: { from?: string | null; to?: string | null } = {}): Promise<{ ok: boolean; note: string; records: Array<StartCount | { record: string; failed: string }>; kickoffs: unknown; nhl: unknown }> {
  const lines = await newestLines(sql);
  const day = (x: string | null | undefined) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
  const [from, to] = [day(days.from), day(days.to)];
  const inDays = (r: Row) => {
    const d = iso(r.at)?.slice(0, 10) ?? "";
    return (!from || d >= from) && (!to || d <= to);
  };
  const records: Array<StartCount | { record: string; failed: string }> = [];
  for (const rec of RECORDS) {
    if (only ? rec.name !== only : rec.heavy) continue;
    try {
      const rows = (await sql.query(`${rec.sql} limit ${ROWS_MAX + 1}`)) as unknown as Row[];
      const c = countStarts(rec, rows.slice(0, ROWS_MAX).filter(inDays), lines);
      records.push(rows.length > ROWS_MAX ? { ...c, cut: true } : c);
    } catch (e) {
      records.push({ record: rec.name, failed: e instanceof Error ? e.message.slice(0, 200) : "could not be read" });
    }
  }
  const one = async (q: string) => (only ? null : await sql.query(q).catch((e: unknown) => ({ failed: e instanceof Error ? e.message.slice(0, 200) : "could not be read" })));
  return {
    ok: records.length > 0,
    note: "Times and ids only: no result, grade, side or price is read. 'before' is more than an hour before the start. A start is the one stored with the row, the time in a Kalshi ticker, or, with only its day, that whole New York day; a later bookmaker line on the same bet also shows the game had not started. A Polymarket game is known here only when a bookmaker's line was ever stored for it. The daily prices are counted with record=daily-prices. Rows read back from finished games on purpose (props-gate) are not counted.",
    records,
    kickoffs: await one(KICKOFF_SQL),
    nhl: await one(NHL_SQL),
  };
}
