// "What people are saying", one record a session: the writer, the grader and the board reads (sentiment3 stages B and
// C, 2026-12-13). STORE ONLY: no outside host is asked. Pure parts in sentiment3-day.ts.
//
// Collector steps (ledger.server.ts):
//   "sentiment3 day"        after session D closes and before 13:30 UTC on the next session, writes D's record once
//                           (estimates kind 'sentiment3-day', subject 'day', slot D): every stock and fund on the
//                           $1 billion list and the Under $10 wide list, the coins and futures of the breakout list, and
//                           the currency pairs the site has names for. A session with no run in its window is written
//                           SKIPPED. Never rewritten.
//   "grade sentiment3"      grades records once their 20th session's closes exist (or 10 days late regardless):
//                           stocks and funds from screen_days (SPY as their benchmark), coins and futures from the
//                           breakout forward records ('breakout-day') of the same sessions (BTC-USD the coins'
//                           benchmark). Tallies in kv 'sentiment3-tally'; judged once on 2027-06-30 and then kept.
// Boards and Today read the newest record and the one five sessions before it; nothing is computed on a page view.
import type { Sql } from "@/lib/db";
import { coinClosesByDay, isCoinId } from "./audit32/coin-closes.server.ts";
import { lastClosedSession, nextSession, previousSession, sessionCloseMs } from "./nyse-calendar.ts";
import { boardRows, FLAG, marketSummary, PRIMARY_CELLS, rowOf, S3_DAY_KIND, S3_RULE, tallyS3, excessOver, type BoardRow, type MarketSummary, type S3Day, type S3Outcome, type S3Row, type S3Tally } from "./sentiment3-day.ts";
import { SENTIMENT3_VERSION, type S3Kind, type S3View } from "./sentiment3.ts";

export const S3_TALLY_KEY = "sentiment3-tally";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const safe = async <T,>(p: Promise<T>, d: T): Promise<T> => p.catch(() => d);

const sessionsAfter = (day: string, n: number) => {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
};
const sessionsBefore = (day: string, n: number) => {
  let d = day;
  for (let i = 0; i < n; i++) d = previousSession(d);
  return d;
};
export const writeByMs = (day: string) => Date.parse(`${nextSession(day)}T${S3_RULE.writeByUtc}:00Z`);
/**
 * The previous session's close: stories after it are "fresh" for session D. dataaudit10 F1b: the real close (20:00 UTC
 * in daylight time, 18:00 UTC on a half day), not a fixed 21:00 UTC that drops the 16:00-17:00 ET stories from D+1.
 */
export const freshSince = (day: string): number => sessionCloseMs(previousSession(day)) ?? Date.parse(`${previousSession(day)}T21:00:00Z`);
/**
 * The instant session D's record is read as of (dataaudit10 F1): D's close. The record is written after the close and is
 * graded from D's close, so a story published after the bell (and the gap it causes) must not count in D's record.
 */
export const s3AsOf = (day: string, now: number): number => Math.min(now, sessionCloseMs(day) ?? now);

async function write(sql: Sql, rec: S3Day): Promise<void> {
  const due = `${sessionsAfter(rec.day, 20)}T21:00:00.000Z`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${S3_DAY_KIND}, ${"day"}, ${rec.day}, ${due}::timestamptz, ${rec.rows.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
}

export type S3Universe = { stocks: Array<{ symbol: string; name: string; flags: number }>; others: Array<{ symbol: string; kind: S3Kind; name: string; flags: number }> };

/** Who is in a record: the $1 billion list (graded), the Under $10 wide list, the breakout list's coins and futures (graded), the named currency pairs. */
export async function s3Universe(sql: Sql): Promise<S3Universe> {
  const [{ universe }, { breakoutForwardList }, { MACRO }] = await Promise.all([import("./universe-data.ts"), import("./breakout-forward-list.ts"), import("./sentiment-core/relevance.ts")]);
  const stocks = new Map<string, { symbol: string; name: string; flags: number }>();
  for (const m of universe.markets) stocks.set(m.s.toUpperCase(), { symbol: m.s.toUpperCase(), name: m.n, flags: FLAG.graded });
  const wide = await safe(sql<{ value: unknown }>`select value from kv where key = 'under10-wide'`, []);
  const members = wide[0] ? asJson<{ members?: Record<string, { name?: string }> }>(wide[0].value)?.members ?? {} : {};
  for (const [s, m] of Object.entries(members)) {
    const k = s.toUpperCase();
    const was = stocks.get(k);
    stocks.set(k, { symbol: k, name: was?.name ?? m?.name ?? k, flags: (was?.flags ?? 0) | FLAG.under10 });
  }
  const others: S3Universe["others"] = [];
  for (const [id, , name, kind] of breakoutForwardList.markets) if (kind !== "equity") others.push({ symbol: id, kind, name, flags: FLAG.graded });
  for (const [id, row] of Object.entries(MACRO)) if (row.cls === "fx") others.push({ symbol: id, kind: "fx", name: row.short, flags: 0 });
  return { stocks: [...stocks.values()], others };
}

/** Writes session D's record once, between D's close and the next open; older sessions without a record are written SKIPPED. */
export async function collectSentiment3Day(sql: Sql, opts: { now?: Date; universe?: S3Universe; budgetMs?: number } = {}): Promise<string> {
  const now = (opts.now ?? new Date()).getTime();
  const day = lastClosedSession(now, 30);
  if (day < S3_RULE.firstDay) return `sentiment3 day: records start with the ${S3_RULE.firstDay} session`;
  const written = new Set((await sql<{ slot: string }>`select slot from estimates where kind = ${S3_DAY_KIND} and slot >= ${S3_RULE.firstDay}`).map((r) => r.slot));
  let missed = 0;
  for (let d: string = S3_RULE.firstDay; d < day; d = nextSession(d)) {
    if (written.has(d)) continue;
    await write(sql, { day: d, writtenAt: new Date(now).toISOString(), version: SENTIMENT3_VERSION, rows: [], skipped: "no run between its close and the next open" });
    missed++;
  }
  const tail = missed ? `; ${missed} earlier session${missed === 1 ? "" : "s"} written as missed` : "";
  if (written.has(day)) return `sentiment3 day: ${day} already written${tail}`;
  if (now >= writeByMs(day)) {
    await write(sql, { day, writtenAt: new Date(now).toISOString(), version: SENTIMENT3_VERSION, rows: [], skipped: "no run between its close and the next open" });
    return `sentiment3 day: ${day} missed (first run after the next open)${tail}`;
  }
  const uni = opts.universe ?? (await s3Universe(sql));
  const { equityViews, sentiment3For } = await import("./sentiment3.server.ts");
  const since = freshSince(day);
  const asOf = s3AsOf(day, now);
  const rows: S3Row[] = [];
  const notes: string[] = [];
  // Stories are cut at D's close (asOf); the screen and options evidence is read for the run's own time, which is before
  // the next open, so it is session D's (at exactly the close lastClosedSession still answers D-1).
  const views = await equityViews(sql, uni.stocks, asOf, now);
  const flagOf = new Map(uni.stocks.map((s) => [s.symbol, s.flags]));
  for (const v of views) rows.push(rowOf(v, flagOf.get(v.symbol) ?? 0, since));
  // The time budget runs on the wall clock from here, not from `now` (the record's logical time, which a test or a
  // re-run may set to another day): mixing the two left every coin out once the real date passed `now` (ops1, 12-19).
  const until = Date.now() + (opts.budgetMs ?? 60_000);
  let left = 0;
  for (const o of uni.others) {
    if (Date.now() > until) {
      left++;
      continue;
    }
    const v: S3View | null = await safe(sentiment3For(sql, { symbol: o.symbol, kind: o.kind, name: o.name }, asOf), null);
    if (v) rows.push(rowOf(v, o.flags, since));
  }
  if (left) notes.push(`${left} coins, futures or currencies left out: out of time`);
  rows.sort((a, b) => (a[1] === b[1] ? (a[0] < b[0] ? -1 : 1) : a[1] < b[1] ? -1 : 1));
  await write(sql, { day, writtenAt: new Date(now).toISOString(), version: SENTIMENT3_VERSION, rows, ...(notes.length ? { notes } : {}) });
  const scored = rows.filter((r) => r[5] != null).length;
  const media = rows.filter((r) => r[2] != null).length;
  return `sentiment3 day: wrote ${day} with ${rows.length} assets (${scored} with an expert blend, ${media} with a media score)${notes.length ? `; ${notes.join("; ")}` : ""}${tail}`;
}

/** Closes for grading: stocks from screen_days, coins and futures from the breakout records, by session. */
async function closesFor(sql: Sql, rec: S3Day, sessions: string[]): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  const put = (sym: string, day: string, c: number) => {
    if (!(c > 0)) return;
    const m = out.get(sym) ?? new Map<string, number>();
    m.set(day, c);
    out.set(sym, m);
  };
  const stocks = [...new Set([...rec.rows.filter((r) => r[1] === "e" && (r[11] & FLAG.graded) !== 0).map((r) => r[0]), "SPY"])];
  const got = await safe(sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from screen_days where symbol = any(${stocks}::text[]) and day = any(${sessions}::date[])`, []);
  for (const g of got) put(g.symbol, g.day, Number(g.close));
  const bo = await safe(sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = 'breakout-day' and subject = 'day' and slot = any(${sessions}::text[])`, []);
  for (const b of bo) {
    const d = asJson<{ ids?: string[]; closes?: number[] }>(b.detail);
    (d.ids ?? []).forEach((id, i) => { if (!isCoinId(id)) put(id, b.slot, Number(d.closes?.[i])); });
  }
  // A coin's close is the close of that very UTC day (2026-12-30-audit32-coin-close-of-its-day).
  for (const [k, c] of await safe(coinClosesByDay(sql, sessions), new Map<string, number>())) put(k.split("|")[0], k.split("|")[1], c);
  // algo12: SPY is not a row of screen_days on every session; its stored daily close fills the days that are missing.
  for (const g of await safe(sql<{ day: string; close: number }>`select day::text as day, close * adj_factor as close from closes_daily where symbol = 'SPY' and day = any(${sessions}::date[])`, [])) if (!out.get("SPY")?.has(g.day)) put("SPY", g.day, Number(g.close));
  return out;
}

/** algo12: a record waits (to its usual limit) for the closes of the benchmarks its rows name, so a late one does not leave them out. */
export const benchReady = (closes: ReadonlyMap<string, ReadonlyMap<string, number>>, days: readonly string[], need: ReadonlyArray<string | null>) => [...new Set(need)].every((b) => b == null || days.every((d) => closes.get(b)?.has(d)));
const bench = (r: S3Row) => (r[1] === "e" ? "SPY" : r[1] === "c" && r[0] !== "BTC-USD" ? "BTC-USD" : null);

/** What a row waits for: its benchmark, and for a coin always bitcoin's close, which is stored later than the stocks'. */
const waitsFor = (r: S3Row) => (r[1] === "c" ? "BTC-USD" : bench(r));

/** The excess returns of one record (pure apart from the closes it is handed). */
export function gradeRecord(rec: S3Day, closes: Map<string, Map<string, number>>, gradedAt: string): S3Outcome {
  const d0 = rec.day;
  const d5 = sessionsAfter(d0, 5);
  const d20 = sessionsAfter(d0, 20);
  const dm5 = sessionsBefore(d0, 5);
  const out: S3Outcome = { gradedAt, r5: {}, r20: {}, pre5: {}, dropped: [] };
  for (const r of rec.rows) {
    if ((r[11] & FLAG.graded) === 0) continue;
    const c = closes.get(r[0]);
    const b = bench(r);
    const bc = b ? closes.get(b) : null;
    const at = (m: Map<string, number> | null | undefined, d: string) => m?.get(d) ?? null;
    const e0 = at(c, d0);
    if (e0 == null) {
      out.dropped.push(r[0]);
      continue;
    }
    const x5 = at(c, d5);
    const x20 = at(c, d20);
    const p = at(c, dm5);
    const v5 = x5 == null ? null : excessOver(b != null, e0, x5, b ? at(bc, d0) : null, b ? at(bc, d5) : null);
    const v20 = x20 == null ? null : excessOver(b != null, e0, x20, b ? at(bc, d0) : null, b ? at(bc, d20) : null);
    const vp = p == null ? null : excessOver(b != null, p, e0, b ? at(bc, dm5) : null, b ? at(bc, d0) : null);
    if (v5 != null) out.r5[r[0]] = Math.round(v5 * 1e5) / 1e5;
    if (v20 != null) out.r20[r[0]] = Math.round(v20 * 1e5) / 1e5;
    if (vp != null) out.pre5[r[0]] = Math.round(vp * 1e5) / 1e5;
    if (v5 == null && v20 == null) out.dropped.push(r[0]);
  }
  return out;
}

/** Grades records whose 20th session's closes exist (or 10 days after it regardless); refreshes the tallies. */
export async function gradeSentiment3Day(sql: Sql, now: Date = new Date()): Promise<string> {
  const pending = await sql<{ id: number; detail: unknown }>`select id, detail from estimates where kind = ${S3_DAY_KIND} and graded_at is null order by slot`;
  const [latest] = await safe(sql<{ day: string | null }>`select max(day)::text as day from screen_days`, [{ day: null }]);
  let graded = 0;
  for (const row of pending) {
    const rec = asJson<S3Day>(row.detail);
    if (rec.skipped) {
      await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ skipped: rec.skipped })}::jsonb where id = ${row.id}`;
      graded++;
      continue;
    }
    const d20 = sessionsAfter(rec.day, 20);
    const late = now.getTime() > Date.parse(`${d20}T00:00:00Z`) + 10 * 86_400_000;
    if (!(latest?.day && latest.day >= d20) && !late) continue;
    const sessions = [sessionsBefore(rec.day, 5), rec.day, sessionsAfter(rec.day, 5), d20];
    const closes = await closesFor(sql, rec, sessions);
    if (!late && !benchReady(closes, [rec.day, sessionsAfter(rec.day, 5), d20], rec.rows.filter((r) => (r[11] & FLAG.graded) !== 0).map(waitsFor))) continue;
    const out = gradeRecord(rec, closes, now.toISOString());
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id}`;
    graded++;
  }
  // The tally reads every record: only when something was graded, while judging, or when none is kept yet.
  const kept = await safe(sql<{ value: unknown }>`select value from kv where key = ${S3_TALLY_KEY}`, []);
  const prev = kept[0] ? asJson<S3Tally>(kept[0].value) : null;
  const judging = now.toISOString().slice(0, 10) >= S3_RULE.judgeOn && prev?.status !== "judged";
  if (!graded && prev && !judging) return `grade sentiment3: nothing due; ${prev.status}`;
  const tally = await refreshTally(sql, now);
  const c = (k: string) => `${k} ${tally.cells[k]?.sessions ?? 0}`;
  return `grade sentiment3: ${graded} graded; ${tally.status}: ${[c("M20"), c("E20"), c("D20"), c("A20"), c("P-after")].join(", ")} sessions`;
}

async function refreshTally(sql: Sql, now: Date): Promise<S3Tally> {
  const kept = await safe(sql<{ value: unknown }>`select value from kv where key = ${S3_TALLY_KEY}`, []);
  const prev = kept[0] ? asJson<S3Tally>(kept[0].value) : null;
  // Judged once: a judged tally is kept as it was.
  if (prev?.status === "judged") return prev;
  const all = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${S3_DAY_KIND} order by slot`;
  const days = all.map((r) => {
    const out = r.outcome == null ? null : asJson<S3Outcome & { skipped?: string }>(r.outcome);
    return { rec: asJson<S3Day>(r.detail), out: out && !out.skipped ? (out as S3Outcome) : null };
  });
  const nowDay = now.toISOString().slice(0, 10);
  // From the judging day: one primary cell's placebo (200 draws) a run, kept, until all six are in; then judged and kept.
  const known = prev?.placebo ?? {};
  let tally = tallyS3(days, nowDay, { known });
  if (tally.status === "judging") {
    const next = PRIMARY_CELLS.find((id) => tally.cells[id].verdict === "collecting");
    if (next) tally = tallyS3(days, nowDay, { known, placeboFor: new Set([next]) });
  }
  await sql`insert into kv (key, value, at) values (${S3_TALLY_KEY}, ${JSON.stringify(tally)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return tally;
}

// ------------------------------------------------------------------------------------------------ board reads

export type S3BoardView = {
  day: string;
  earlierDay: string | null;
  writtenAt: string;
  rows: Array<BoardRow & { name: string; sector: string | null }>;
  summary: MarketSummary;
  tally: S3Tally | null;
  notes: string[];
};

/** The newest written record and the one five sessions before it, as board rows and the market-wide summary. */
export async function loadSentimentBoard(sql: Sql): Promise<S3BoardView | null> {
  const recs = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${S3_DAY_KIND} and (detail->>'skipped') is null order by slot desc limit 8`;
  if (!recs.length) return null;
  const latest = asJson<S3Day>(recs[0].detail);
  const target = sessionsBefore(latest.day, 5);
  const older = recs.slice(1).map((r) => asJson<S3Day>(r.detail));
  const earlier = older.find((r) => r.day <= target) ?? null;
  const [{ universe }, { breakoutForwardList }, { MACRO }, wide, kept] = await Promise.all([
    import("./universe-data.ts"),
    import("./breakout-forward-list.ts"),
    import("./sentiment-core/relevance.ts"),
    safe(sql<{ value: unknown }>`select value from kv where key = 'under10-wide'`, []),
    safe(sql<{ value: unknown }>`select value from kv where key = ${S3_TALLY_KEY}`, []),
  ]);
  const names = new Map<string, { name: string; sector: string | null }>();
  for (const m of universe.markets) names.set(m.s.toUpperCase(), { name: m.n, sector: m.sec || null });
  const members = wide[0] ? asJson<{ members?: Record<string, { name?: string; sec?: string }> }>(wide[0].value)?.members ?? {} : {};
  for (const [s, m] of Object.entries(members)) if (!names.has(s.toUpperCase())) names.set(s.toUpperCase(), { name: m?.name ?? s, sector: m?.sec || null });
  for (const [id, , name] of breakoutForwardList.markets) if (!names.has(id)) names.set(id, { name, sector: null });
  for (const [id, row] of Object.entries(MACRO)) if (!names.has(id)) names.set(id, { name: row.short, sector: null });
  const rows = boardRows(latest, earlier).map((r) => ({ ...r, name: names.get(r.symbol)?.name ?? r.symbol, sector: names.get(r.symbol)?.sector ?? null }));
  return {
    day: latest.day,
    earlierDay: earlier?.day ?? null,
    writtenAt: latest.writtenAt,
    rows,
    summary: marketSummary(latest, earlier, (s) => names.get(s)?.sector ?? null),
    tally: kept[0] ? asJson<S3Tally>(kept[0].value) : null,
    notes: latest.notes ?? [],
  };
}
