// kpm166: the stored side of the bookmakers' lines (register 2026-12-31-kpm166-listed-games-matched and -game-lines-forward).
// 1. keepLines: when a list of The Odds API is read (by the pass or a page) and when the outside pass ends, every game of the
//    lists in hand is kept. Asks nobody.
// 2. runLineStep: a last step of the BUY job, twice an hour: the open winner questions are set beside the kept lines by two
//    programs, the result goes into one stored value, and once a question the line is written beside the price.
// Both are OFF until switched on (/api/jobs?mode=kpm166-on&what=record). Nothing here writes to outside_marks, bet_refs or any
// other record, and our own chance reads none of it. How a contract ended is never read here.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { codesOf, type SideRow } from "../algo28/lists.ts";
import { flagFor } from "../bet-models/mismatch.ts";
import { fillFor } from "../bets6.ts";
import type { HotQuote } from "../bets-board.ts";
import { beforeStart, gameKeys } from "../game-start.ts";
import { ROW } from "../card2/ids.ts";
import { FORWARD, RULE } from "./ids.ts";
import { bovadaLine, footballDataLine, oddsApiLine, type GameLine } from "./lines.ts";
import { bySource, matchBoth } from "./match.ts";
import { lineTables } from "./table.server.ts";
import { lineOn, together, type KeptLines, type LineGates, type LineOnBet, type ShownLines } from "./show.ts";

export const SWITCH = "kpm166-switch", KEPT = "kpm166-lines";
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => { const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`; return ((typeof r?.value === "string" ? JSON.parse(r.value) : r?.value) ?? null) as T | null; };
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
const iso = (t: number) => new Date(t).toISOString();
const add = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };

export type LineSwitch = { record: boolean; show: boolean; call: boolean };
export async function lineSwitch(sql: Sql): Promise<LineSwitch> {
  const v = await kv<Partial<LineSwitch>>(sql, SWITCH);
  return { record: v?.record === true, show: v?.show === true, call: v?.call === true };
}
export async function setLineSwitch(sql: Sql, what: string | null, on: boolean) {
  if (what !== "record" && what !== "show" && what !== "call") return { ok: false, note: "what must be record (keep and match the lines), show (the sentence on a bet) or call (the outside kind of BUY)" };
  if (on && !(await lineTables(sql))) return { ok: false, note: "migration 0400 has not run" };
  const now = { ...(await lineSwitch(sql)), [what]: on };
  await put(sql, SWITCH, now);
  return { ok: true, ...now };
}

/** The lines on the lists this process holds. Asks nothing. */
export async function heldLines(): Promise<GameLine[]> {
  const [odds, fd, bov] = await Promise.all([import("../outside/the-odds-api.ts"), import("../outside/soccer-odds.ts"), import("../outside/bookmaker-lines.ts")]);
  const file = fd.heldFixtures();
  return [
    ...odds.heldEvents().flatMap((h) => h.events.map((e) => oddsApiLine(e, h.at))),
    ...bov.heldCoupons().flatMap((h) => h.events.map((e) => bovadaLine(e, h.at))),
    ...(file ? file.matches.map((m) => footballDataLine(m, file.at, file.fileAt)) : []),
  ].filter((l): l is GameLine => l != null);
}

/** Keeps the newest line of every listed game still ahead. Returns how many rows were new or newer. */
export async function keepLines(sql: Sql, now: number = Date.now(), lines?: GameLine[]): Promise<number> {
  if (!(await lineSwitch(sql)).record || !(await lineTables(sql))) return 0;
  const newest = new Map<string, GameLine>();
  for (const l of lines ?? (await heldLines())) {
    const k = `${l.source}|${l.game}`, had = newest.get(k);
    if (Date.parse(l.start) > now && (!had || l.read > had.read)) newest.set(k, l);
  }
  return writeLines(sql, now, [...newest.values()]);
}
/** The rows themselves, one a game and source. card2 writes the lists it reads on time with it, under ids of its own. */
export async function writeLines(sql: Sql, now: number, newest: readonly GameLine[]): Promise<number> {
  await sql`delete from game_lines where starts_at < ${iso(now - RULE.lineDays * DAY)}::timestamptz`;
  if (!newest.length) return 0;
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from game_lines`;
  const full = Number(n) >= RULE.lineCeiling;
  const cols = "source text, game text, sport text, league text, names text, women boolean, home text, away text, starts_at timestamptz, books int, p float8[], low float8[], high float8[], said timestamptz, read_at timestamptz";
  const names = cols.split(", ").map((c) => c.split(" ")[0]);
  const rows = newest.slice(0, RULE.lineCeiling).map((l) => ({ ...l, starts_at: l.start, read_at: l.read }));
  const wrote = (await sql.query(
    `insert into game_lines (${names.join(", ")}) select ${names.map((c) => `x.${c}`).join(", ")} from jsonb_to_recordset($1::jsonb) as x(${cols})
      ${full ? "where exists (select 1 from game_lines g where g.source = x.source and g.game = x.game)" : "where true"}
      on conflict (source, game) do update set ${names.slice(2).map((c) => `${c} = excluded.${c}`).join(", ")} where excluded.read_at > game_lines.read_at returning 1`,
    [JSON.stringify(rows)])) as unknown[];
  return wrote.length;
}

/** The lines of games ahead. Rows that card2 read on time ("card2|", a request added for its cards) are its own: this record is fed by none of them. */
export async function storedLines(sql: Sql, now: number, onTime = false): Promise<GameLine[]> {
  const rows = await sql<Record<string, unknown>>`select source, game, sport, league, names, women, home, away, starts_at, books, to_jsonb(p) as p, to_jsonb(low) as low, to_jsonb(high) as high, said, read_at from game_lines where starts_at > ${iso(now)}::timestamptz and starts_with(game, ${ROW}) = ${onTime} order by starts_at, source, game`;
  const three = (x: unknown) => (typeof x === "string" ? JSON.parse(x) : x) as GameLine["p"], at = (x: unknown) => new Date(x as string).toISOString();
  return rows.map((r) => ({ source: r.source, game: r.game, sport: r.sport, league: r.league ?? null, names: r.names, women: r.women === true, home: r.home, away: r.away, start: at(r.starts_at), books: Number(r.books), p: three(r.p), low: three(r.low), high: three(r.high), said: at(r.said), read: at(r.read_at) }) as GameLine);
}

type Listing = { venue: string; id: string; event_id: string; event: string; outcome: string; closes: string | null; rule: string | null; game: string | null; bid: number | null; ask: number | null; bid_size: number | null; ask_size: number | null; fee_rate: number | null; seen: string | null };
export type LineRun = { on: boolean; lines: number; matched: number; written: number; flags: number; full: boolean; note: string };

/** One run. `newest`: the newest re-read price of each bet (bets-board.server.ts newestAll); it stands where it is later than the stored one. */
export async function runLineStep(sql: Sql, now: number, newest: ReadonlyMap<string, HotQuote> = new Map()): Promise<LineRun> {
  const run: LineRun = { on: false, lines: 0, matched: 0, written: 0, flags: 0, full: false, note: "" };
  const say = (note: string): LineRun => ({ ...run, note: `bookmakers' lines (kpm166): ${note}` });
  if (!(await lineSwitch(sql)).record) return say("off");
  if (!(await lineTables(sql))) return say("its tables are not there yet");
  run.on = true;
  const lines = await storedLines(sql, now), before = await kv<KeptLines>(sql, KEPT);
  run.lines = lines.length;
  const listed = await sql<Listing>`
    select b.venue, b.id, b.event_id, b.event, b.outcome, b.closes_at as closes, r.rule, r.terms->>'game' as game, b.bid::float8 as bid, b.ask::float8 as ask, b.bid_size::float8 as bid_size, b.ask_size::float8 as ask_size, b.fee_rate::float8 as fee_rate, b.seen_at as seen
    from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id
    where (b.closes_at is null or (b.closes_at > ${iso(now)}::timestamptz and b.closes_at < ${iso(now + 45 * DAY)}::timestamptz)) and b.seen_at > ${iso(now - 12 * HOUR)}::timestamptz
      and ((b.venue = 'kalshi' and split_part(b.id, '-', 1) ~ '(GAME|MATCH|FIGHT)$') or (b.venue = 'polymarket' and b.event ~* '\\mvs\\M' and b.event !~* '(: *(spread|o/u|[^:]*o/u)| - )'))
    order by b.closes_at, b.venue, b.id limit 12000`;
  const codes = codesOf(listed.filter((b) => b.venue === "kalshi") as SideRow[]);
  const kept: KeptLines = { at: iso(now), version: RULE.version, rows: {}, gates: {}, unsure: {}, left: {}, lists: {}, leagues: {}, waiting: [], missed: before?.missed ?? 0 };
  const sources = bySource(lines), used = new Set<string>(), leagues = new Map<string, Set<string>>();
  const marks: Array<Record<string, string | number | boolean | null>> = [];
  for (const b of listed) {
    const closes = b.closes ? iso(new Date(b.closes).getTime()) : null;
    const v = matchBoth({ venue: b.venue, id: b.id, event: b.event, outcome: b.outcome, closes, rule: b.rule, game: b.game }, sources, codes);
    if ("no" in v) { add(kept.left, v.no); continue; }
    if (b.venue === "kalshi") { const k = gameKeys("kalshi", b.id)?.untimed; if (k) { const cut = k.indexOf("|"), l = k.slice(0, cut); (leagues.get(l) ?? leagues.set(l, new Set()).get(l)!).add(k); } }
    const g: LineGates = (kept.gates[b.venue] ??= { questions: 0, onAList: 0, beforeStart: 0, lineUnderHour: 0, twoSided: 0, together: 0, gapAnyAge: 0, gapTogether: 0 });
    g.questions += 1;
    if ("unsure" in v) { add(kept.unsure, v.unsure); continue; }
    g.onAList += 1;
    const { line, side } = v.found, i = side === "home" ? 0 : side === "draw" ? 1 : 2, key = `${b.venue}|${b.id}`;
    used.add(`${line.source}|${line.game}`);
    if (!beforeStart({ venue: b.venue, id: b.id, stated: [line.start] }, now)) continue;
    g.beforeStart += 1;
    const r4 = (x: number) => Math.round(x * 1e4) / 1e4, start = Date.parse(line.start), said = Date.parse(line.said);
    kept.rows[key] = [r4(line.p[i]!), r4(line.low[i]!), r4(line.high[i]!), line.books, line.source, said, start];
    const l: LineOnBet = lineOn(kept.rows, b.venue, b.id)!;
    const later = newest.get(key), stored = b.seen ? new Date(b.seen).getTime() : NaN, late = later && !(Date.parse(later.at) <= stored) ? later : null;
    const quote = late ? { bid: late.bid, ask: late.ask, bidSize: late.bidSize ?? null, askSize: late.askSize ?? null, feeRate: b.fee_rate } : { bid: b.bid, ask: b.ask, bidSize: b.bid_size, askSize: b.ask_size, feeRate: b.fee_rate };
    const seenAt = late ? late.at : Number.isFinite(stored) ? iso(stored) : null;
    const under = now - said <= RULE.apartMin * MIN;
    if (under) g.lineUnderHour += 1;
    const two = quote.bid != null && quote.ask != null && quote.bid > 0 && quote.ask < 1 && quote.ask > quote.bid;
    const f = two ? flagFor(b.venue, l, quote) : null, flag = f && fillFor(quote, f.side)?.fills !== false ? f : null;
    if (flag) g.gapAnyAge += 1;
    const pair = together(l, seenAt);
    if (under && two) { g.twoSided += 1; if (pair) { g.together += 1; if (flag) g.gapTogether += 1; } }
    if (start - now > RULE.fromHours * HOUR) continue;
    kept.waiting.push([key, start]);
    if (!two || !pair || now - Date.parse(seenAt!) > RULE.quoteMin * MIN) continue;
    marks.push({ venue: b.venue, id: b.id, at: iso(now), version: RULE.version, source: line.source, sport: line.sport, books: line.books, said: line.said, starts_at: line.start, closes_at: closes, early: start < Date.parse(RULE.firstDay), p: line.p[i], low: line.low[i], high: line.high[i], bid: quote.bid, ask: quote.ask, quote_at: seenAt, fee_rate: quote.feeRate, side: flag?.side ?? null, cost: flag?.cost ?? null });
  }
  run.matched = Object.keys(kept.rows).length;
  for (const l of lines) { const s = (kept.lists[`${l.source} ${l.league ?? l.sport}`] ??= { games: 0, withQuestion: 0, newest: l.said }); s.games += 1; if (used.has(`${l.source}|${l.game}`)) s.withQuestion += 1; if (l.said > s.newest) s.newest = l.said; }
  kept.leagues = Object.fromEntries([...leagues].map(([l, s]) => [l, s.size] as const).sort((x, y) => y[1] - x[1]).slice(0, 60));

  if (marks.length) {
    const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from game_line_marks`;
    const room = Math.max(0, Math.min(RULE.perRun, RULE.ceiling - Number(n)));
    run.full = Number(n) >= RULE.ceiling;
    const cols = "venue text, id text, at timestamptz, version text, source text, sport text, books int, said timestamptz, starts_at timestamptz, closes_at timestamptz, early boolean, p float8, low float8, high float8, bid float8, ask float8, quote_at timestamptz, fee_rate float8, side text, cost float8";
    const names = cols.split(", ").map((c) => c.split(" ")[0]).join(", ");
    // Rows already written are left out before the limit a run, so a full run never blocks the ones behind it.
    const wrote = room ? ((await sql.query(`insert into game_line_marks (${names}) select ${names} from jsonb_to_recordset($1::jsonb) as x(${cols}) where not exists (select 1 from game_line_marks c where c.venue = x.venue and c.id = x.id) order by x.starts_at, x.venue, x.id limit ${room} on conflict do nothing returning side`, [JSON.stringify(marks)])) as unknown as Array<{ side: string | null }>) : [];
    run.written = wrote.length;
    run.flags = wrote.filter((r) => r.side).length;
  }
  // Questions whose hour before the start came without a row: counted once, on the first run after it.
  const still = new Set(kept.waiting.map(([k]) => k)), gone = (before?.waiting ?? []).filter(([k, start]) => !still.has(k) && start - now <= HOUR).map(([k]) => k);
  if (gone.length) { const [{ n }] = await sql.query<{ n: number }>(`select count(*)::int as n from game_line_marks where venue || '|' || id = any($1::text[])`, [gone]); kept.missed += gone.length - Number(n); }
  await put(sql, KEPT, kept);
  if (now > Date.parse(FORWARD.sequential.checkpoints[FORWARD.sequential.checkpoints.length - 1].date) + RULE.keepDays * DAY) await sql`delete from game_line_marks`;
  return say(`${run.lines} listed games ahead, ${run.matched} questions with a line; ${run.written} written beside the price, ${run.flags} of them flagged${run.full ? "; THE TABLE IS AT ITS CEILING, nothing more is written" : ""}`);
}

/** What the last run kept; null when older than two hours. Every line still carries its own time. */
async function fresh(sql: Sql, now: number): Promise<KeptLines | null> {
  const v = await kv<KeptLines>(sql, KEPT);
  return v && v.version === RULE.version && now - Date.parse(v.at) < 2 * HOUR ? v : null;
}
/** For the pages: null while both switches are off. */
export async function shownGameLines(sql: Sql, now: number): Promise<ShownLines | null> {
  const on = await lineSwitch(sql), v = on.show || on.call ? await fresh(sql, now) : null;
  return v && { lines: v.rows, show: on.show, call: on.call };
}
/** The lines themselves, whatever the switches of the pages say: for bet cards (show.ts gameCard). */
export async function gameLines(sql: Sql, now: number): Promise<ReadonlyMap<string, LineOnBet>> {
  const v = await fresh(sql, now);
  return new Map(Object.keys(v?.rows ?? {}).map((k) => { const cut = k.indexOf("|"); return [k, lineOn(v!.rows, k.slice(0, cut), k.slice(cut + 1))!]; }));
}
/** Open Kalshi questions with a line and over an hour to the start, for the free places of the re-reads (kpm156). None while recording is off. */
export async function lineKalshiIds(sql: Sql, now: number = Date.now()): Promise<string[]> {
  if (!(await lineSwitch(sql)).record) return [];
  return [...(await gameLines(sql, now))].filter(([k, l]) => k.startsWith("kalshi|") && Date.parse(l.start) - now > HOUR).map(([k]) => k.slice(7));
}
/** Counts only. Never how a question ended. */
export async function lineStatus(sql: Sql, now: number = Date.now()) {
  const on = await lineSwitch(sql);
  if (!(await lineTables(sql))) return { ok: true, switch: on, note: "migration 0400 has not run" };
  const v = await kv<KeptLines>(sql, KEPT);
  const written = await sql`select venue, source, early, count(*)::int as rows, count(side)::int as flags, count(distinct (starts_at at time zone 'UTC')::date)::int as days, max(at) as last, round(avg(abs(extract(epoch from said - quote_at)) / 60)::numeric, 1)::float8 as minutes_apart from game_line_marks group by 1, 2, 3 order by 1, 2, 3`;
  const [size] = await sql<{ a: number; b: number }>`select pg_total_relation_size('game_lines')::float8 as a, pg_total_relation_size('game_line_marks')::float8 as b`;
  const { rows, waiting, ...counts } = v ?? { rows: {}, waiting: [] };
  return { ok: true, switch: on, last: v ? { ...counts, minutesOld: Math.round((now - Date.parse(v.at)) / MIN), withALine: Object.keys(rows).length, inTheirLastDay: waiting.length } : null, written, megabytes: { lines: Math.round(Number(size.a) / 1e4) / 100, marks: Math.round(Number(size.b) / 1e4) / 100 }, note: "Counts only. How these questions ended is read by the judge alone, on a look's day." };
}
