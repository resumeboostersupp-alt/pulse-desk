// "Today's 10" collector step (src/lib/explosive-today.ts holds the rules). NO OUTSIDE HOST: every figure is read
// from what other steps already stored:
//   kv "explosive4-view"          the frozen explosive4 stock list of the session (explosive4.server.ts);
//   kv "explosive-board-stage"    each charted stock's bar readings (x4: [0] ln 20-session sd, [10] ln dollars a day);
//   kv "explosive-board"          how many stocks were eligible, shortlisted and charted that session;
//   kv "cheap-context"            the filings and chart context the Under $10 step has read, by symbol;
//   estimates "explosive4-day"    the session's and the earlier session's written lists, and their graded labels;
//   closes_daily                  stored daily closes, for the largest move inside a graded window (description only).
// It writes kv "explosive-today-view" (the page's one read) and the forward record 2026-12-12-explosive-top10-forward
// (estimates kind "explosive-top-day"), once per session, and grades a session of it once explosive4's own record
// for that session carries its labels.
import type { Sql } from "./db.ts";
import { contextRow, type StoredContext } from "./cheap-context.ts";
import { E4_DAY_KIND, E4_VIEW_KEY, type E4Day, type E4Outcome, type E4View } from "./explosive4.ts";
import {
  SPARK_FIRST_DAY, SPARK_KIND, TODAY_VIEW_KEY, TOP_FIRST_DAY, TOP_KIND,
  dollarsFromLn, gradeSpark, gradeTop, sparkRecord, sparkTally, largestMove, listMoves, placesBy, riskFacts, sdFromLn, tickShare, topRecord, topTally,
  type SparkGrade, type SparkRec, type SparkTally,
  type TodayRow, type TodayView, type TopGrade, type TopRec, type TopTally, type Universe,
} from "./explosive-today.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

type StageLite = { day?: string; built?: boolean; bars?: Record<string, { x4?: number[] | null }> };
type BoardLite = { universe?: { eligible?: number; shortlist?: number; charted?: number } | null };

/** The day's rows from the stored parts. Pure apart from its inputs (tested). */
export function todayRows(args: { view: E4View["stocks"]; stage: StageLite | null; context: StoredContext | null; prev: readonly string[] | null; today: string }): TodayRow[] {
  const { view, stage, context } = args;
  const sameDay = !!stage?.day && stage.day === view.day;
  const base = view.rows.filter((r) => r.group === "stocks").map((r) => {
    const x4 = sameDay ? stage?.bars?.[r.id]?.x4 ?? null : null;
    const ok = !!x4 && x4.length === 12 && x4.every(Number.isFinite);
    return { r, sd20: ok ? sdFromLn(x4![0]) : null, dollarVol: ok ? dollarsFromLn(x4![10]) : null };
  });
  const byP = placesBy(base.map((b) => ({ id: b.r.id, p: b.r.p })), (x) => x.p);
  const bySd = placesBy(base.map((b) => ({ id: b.r.id, sd: b.sd20 })), (x) => x.sd);
  const was = new Map((args.prev ?? []).map((s, i) => [s, i + 1]));
  const rows: TodayRow[] = base.map(({ r, sd20, dollarVol }) => {
    const stored = context?.symbols?.[r.id];
    const ctx = stored ? contextRow(r.id, stored, context?.finra ?? null, null, null, args.today) : null;
    const facts = riskFacts(ctx, dollarVol);
    return {
      id: r.id, name: r.name, price: r.price, band: r.band, p: r.p,
      rank: byP.get(r.id) ?? 0,
      swingsRank: bySd.get(r.id) ?? null,
      sd20, dollarVol, tick: tickShare(r.price),
      rankWas: was.get(r.id) ?? null,
      isNew: !!args.prev && !was.has(r.id),
      reasons: r.reasons, catalyst: r.catalyst, context: r.context,
      risks: facts.risks, helps: facts.helps, filingsRead: facts.read,
    };
  });
  return rows.sort((a, b) => a.rank - b.rank);
}

async function recordedIds(sql: Sql, before: string): Promise<{ day: string; ids: string[] } | null> {
  const [row] = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${E4_DAY_KIND} and subject = 'stocks' and slot < ${before} order by slot desc limit 1`;
  if (!row) return null;
  const rec = asJson<E4Day>(row.detail);
  const ids = rec.rows.slice().sort((a, b) => b[2] - a[2] || (a[0] < b[0] ? -1 : 1)).map((r) => r[0]);
  return { day: row.slot, ids };
}

/** Grade every written session whose explosive4 record now carries labels. Returns how many were graded this run. */
export async function gradeTopRecords(sql: Sql, now: Date): Promise<number> {
  const open = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${TOP_KIND} and subject = 'stocks' and graded_at is null order by slot limit 20`;
  let done = 0;
  for (const o of open) {
    const [e4] = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${E4_DAY_KIND} and subject = 'stocks' and slot = ${o.slot} and graded_at is not null`;
    if (!e4 || e4.outcome == null) continue;
    const out = asJson<E4Outcome & { noPrice?: boolean }>(e4.outcome);
    if (out.noPrice || !out.big) continue;
    const rec = asJson<TopRec>(o.detail);
    const e4Ids = asJson<E4Day>(e4.detail).rows.map((r) => r[0]);
    const listed = [...new Set([...rec.model50, ...rec.swings50, ...rec.random10])];
    // The largest move inside the window, from stored closes only (description; a stock without them is left null).
    const closes = await sql<{ symbol: string; d: string[]; c: number[] }>`
      select symbol, array_agg(day::text order by day) as d, array_agg(close * adj_factor order by day) as c
      from closes_daily where symbol in (select jsonb_array_elements_text(${JSON.stringify(listed)}::jsonb)) and day >= ${rec.day}::date and day <= ${rec.day}::date + 24 group by symbol`.catch(() => []);
    const maxMove: Record<string, number | null> = {};
    for (const r of closes) maxMove[r.symbol] = largestMove(r.d.map((x) => String(x).slice(0, 10)), r.c.map(Number), rec.day);
    const grade: TopGrade = gradeTop(rec, e4Ids, out.big, maxMove, now.toISOString());
    const hit = grade.model10.rate != null && grade.swings10.rate != null ? grade.model10.rate > grade.swings10.rate : null;
    await sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(grade)}::jsonb where id = ${o.id} and graded_at is null`;
    done++;
  }
  return done;
}

export async function readTopTally(sql: Sql, now: Date): Promise<TopTally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${TOP_KIND} and subject = 'stocks' and slot >= ${TOP_FIRST_DAY} order by slot`;
  return topTally(rows.map((r) => ({ rec: asJson<TopRec>(r.detail), grade: r.outcome == null ? null : asJson<TopGrade>(r.outcome) })), now.toISOString());
}

/** Grade every written spark session whose explosive4 record now carries labels (register 2026-12-13-explosive-fuel-spark-forward). */
export async function gradeSparkRecords(sql: Sql, now: Date): Promise<number> {
  const open = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${SPARK_KIND} and subject = 'stocks' and graded_at is null order by slot limit 20`;
  let done = 0;
  for (const o of open) {
    const [e4] = await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${E4_DAY_KIND} and subject = 'stocks' and slot = ${o.slot} and graded_at is not null`;
    if (!e4 || e4.outcome == null) continue;
    const out = asJson<E4Outcome & { noPrice?: boolean }>(e4.outcome);
    if (out.noPrice || !out.big) continue;
    const grade: SparkGrade = gradeSpark(asJson<SparkRec>(o.detail), out.big, now.toISOString());
    await sql`update estimates set graded_at = now(), hit = ${grade.d == null ? null : grade.d > 0}, outcome = ${JSON.stringify(grade)}::jsonb where id = ${o.id} and graded_at is null`;
    done++;
  }
  return done;
}

export async function readSparkTally(sql: Sql, now: Date): Promise<SparkTally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${SPARK_KIND} and subject = 'stocks' and slot >= ${SPARK_FIRST_DAY} order by slot`;
  return sparkTally(rows.map((r) => ({ rec: asJson<SparkRec>(r.detail), grade: r.outcome == null ? null : asJson<SparkGrade>(r.outcome) })), now.toISOString());
}

function dueAt(day: string): string {
  // Graded from explosive4's own labels, which come due 11 sessions on; a fortnight and a day is always after that.
  return new Date(Date.parse(`${day}T21:00:00Z`) + 16 * 86400_000).toISOString();
}

/**
 * Collector step "explosive today": build the page's view; write the session's record once the Explosive board has
 * finished the session (the list is then whole) and never before TOP_FIRST_DAY; grade what explosive4 has labelled.
 */
export async function collectExplosiveToday(sql: Sql, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const [e4, stage, board, context] = await Promise.all([
    kvGet<E4View>(sql, E4_VIEW_KEY),
    kvGet<StageLite>(sql, "explosive-board-stage"),
    kvGet<BoardLite>(sql, "explosive-board"),
    kvGet<StoredContext>(sql, "cheap-context").catch(() => null),
  ]);
  const notes: string[] = [];
  const day = e4?.stocks.day ?? null;
  let view: TodayView;
  if (!e4 || !day || !e4.stocks.rows.length) {
    view = { v: 1, builtAt: now.toISOString(), day, prevDay: null, universe: null, rows: [], joined: [], left: [], tally: null, note: "The big-move list has not been built yet." };
  } else {
    const prev = await recordedIds(sql, day).catch(() => null);
    const rows = todayRows({ view: e4.stocks, stage, context, prev: prev?.ids ?? null, today: now.toISOString().slice(0, 10) });
    const moves = listMoves(prev?.ids ?? null, rows.map((r) => r.id));
    const u = board?.universe;
    const universe: Universe | null = u && Number.isFinite(u.eligible) && Number.isFinite(u.shortlist) ? { eligible: Number(u.eligible), shortlist: Number(u.shortlist), charted: Number(u.charted ?? 0) } : null;
    const sameDay = !!stage?.day && stage.day === day;
    view = {
      v: 1, builtAt: now.toISOString(), day, prevDay: prev?.day ?? null, universe, rows, joined: moves.joined, left: moves.left, tally: null,
      note: sameDay ? e4.stocks.note : "The board is reading a newer session: this is the last finished list, so its trading and swing figures are not shown.",
    };
    notes.push(`${rows.length} rows for ${day}, ${moves.joined.length} joined, ${moves.left.length} left`);
    if (sameDay && stage?.built && day >= TOP_FIRST_DAY) {
      const rec = topRecord(day, rows.map((r) => ({ id: r.id, p: r.p, sd20: r.sd20, price: r.price })));
      if (rec) {
        const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${TOP_KIND}, 'stocks', ${day}, ${dueAt(day)}::timestamptz, ${rec.n}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
        if (res.length) notes.push(`record for ${day} written (${rec.n} names, ${rec.shared10} shared by the two top tens)`);
      }
    }
    if (sameDay && stage?.built && day >= SPARK_FIRST_DAY) {
      const sp = sparkRecord(day, rows.map((r) => ({ id: r.id, p: r.p, report: !!r.catalyst })));
      if (sp) {
        const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${SPARK_KIND}, 'stocks', ${day}, ${dueAt(day)}::timestamptz, ${sp.top.length}::float8, ${JSON.stringify(sp)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
        if (res.length) notes.push(`spark record for ${day} written (${sp.top.length} top names, ${sp.top.filter((t) => t[2] === 1).length} reporting)`);
      }
    }
  }
  const graded = await gradeTopRecords(sql, now).catch(() => 0);
  if (graded) notes.push(`${graded} session${graded === 1 ? "" : "s"} graded`);
  const sparkGraded = await gradeSparkRecords(sql, now).catch(() => 0);
  if (sparkGraded) notes.push(`${sparkGraded} spark session${sparkGraded === 1 ? "" : "s"} graded`);
  view.tally = await readTopTally(sql, now).catch(() => null);
  view.spark = await readSparkTally(sql, now).catch(() => null);
  await kvSet(sql, TODAY_VIEW_KEY, view);
  return `explosive today: ${notes.length ? notes.join("; ") : "nothing to build yet"}`;
}

/** The page's one read. */
export async function readExplosiveToday(sql: Sql): Promise<TodayView | null> {
  return kvGet<TodayView>(sql, TODAY_VIEW_KEY);
}
