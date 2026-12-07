// The forward record of every Drivers reading that leans the count (register 2026-12-07-drivers-readings-forward,
// committed before this file existed). Collector step "drivers readings record" writes, after each close, every
// equity row of the Explosive and Under $10 drivers views with its close and its leaning readings; "grade drivers
// readings" grades a session 20 sessions later (5- and 20-session returns) through the Explosive board's Yahoo spark
// reader. From the store only; no host of its own. Nothing here changes a lean, a count or a score.
import type { Sql } from "./db.ts";
import { lastClosedSession, nextSession } from "./nyse-calendar.ts";
import { afterClose, SETTLE_MINUTES } from "./collector-rules.ts";
import { READINGS_FORWARD_ID, engineCards, type DriverInput } from "./drivers-live.ts";
import { readDriversView } from "./drivers.server.ts";

export const KIND = "drivers-readings-day";
export const FIRST_DAY = "2026-12-08";
export const HS = [5, 20] as const;
export const COST = 0.005;
export const MIN_FLAGGED = 5;
const GIVE_UP_DAYS = 45;
const MARKET_WIDE = new Set(["macro", "regime"]);

export type ReadingsRow = { s: string; close: number; leans: Array<[string, 1 | -1]> };
export type ReadingsDay = { registerId: string; day: string; rows: ReadingsRow[] };
/** Per reading key and horizon: flagged stocks and the mean signed excess (before cost) for that session. */
export type ReadingsGraded = { day: string; n: number; keys: Record<string, Array<{ h: number; flagged: number; d: number | null }>> };

/** A reading's key without any date part, so one reading is one key across sessions (e.g. "cat:earnings:2026-12-09" -> "cat:earnings"). */
export const keyOf = (k: string): string => k.replace(/:\d{4}-\d{2}-\d{2}$/, "");

/** The session's rows from drivers inputs (pure): equities whose session change is for `day`, with their leaning readings. */
export function readingsRows(inputs: readonly DriverInput[], day: string): ReadingsRow[] {
  const seen = new Set<string>();
  const out: ReadingsRow[] = [];
  for (const d of inputs) {
    if (d.kind !== "equity" || !d.price || d.chg?.at !== day || seen.has(d.symbol)) continue;
    seen.add(d.symbol);
    const leans = new Map<string, 1 | -1>();
    for (const c of engineCards(d, null)) {
      if (MARKET_WIDE.has(c.id)) continue;
      for (const r of c.readings) if (r.lean !== 0 && !leans.has(keyOf(r.key))) leans.set(keyOf(r.key), r.lean);
    }
    out.push({ s: d.symbol, close: d.price.v, leans: [...leans] });
  }
  return out;
}

/** Grades one record from closes by symbol (pure). Rows without a close at D and D+h are left out of that horizon. */
export function gradeReadings(rec: ReadingsDay, closes: ReadonlyMap<string, { days: string[]; closes: number[] }>): ReadingsGraded {
  const rets = rec.rows.map((r) => {
    const c = closes.get(r.s);
    const i = c ? c.days.indexOf(rec.day) : -1;
    return HS.map((h) => (c && i >= 0 && i + h < c.closes.length && r.close > 0 ? c.closes[i + h] / r.close - 1 : null));
  });
  const mean = HS.map((_, k) => {
    const xs = rets.map((x) => x[k]).filter((x): x is number => x != null);
    return xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null;
  });
  const acc = new Map<string, Array<{ sum: number; n: number }>>();
  rec.rows.forEach((r, j) => {
    for (const [key, lean] of r.leans) {
      if (!acc.has(key)) acc.set(key, HS.map(() => ({ sum: 0, n: 0 })));
      HS.forEach((_, k) => {
        const x = rets[j][k];
        const m = mean[k];
        if (x == null || m == null) return;
        const a = acc.get(key)![k];
        a.sum += lean * (x - m);
        a.n++;
      });
    }
  });
  const keys: ReadingsGraded["keys"] = {};
  for (const [key, a] of acc) keys[key] = HS.map((h, k) => ({ h, flagged: a[k].n, d: a[k].n >= MIN_FLAGGED ? a[k].sum / a[k].n : null }));
  return { day: rec.day, n: rets.filter((x) => x[0] != null).length, keys };
}

/** Graded from 21:00 UTC on the session 20 after D (both horizons are read then). */
export function dueAt(day: string): string {
  let d = day;
  for (let k = 0; k < HS[HS.length - 1]; k++) d = nextSession(d);
  return `${d}T21:00:00.000Z`;
}

/** Collector step "drivers readings record": after the close, before the next open. Never rewrites a day. */
export async function collectReadingsRecord(sql: Sql, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const day = lastClosedSession(now.getTime(), SETTLE_MINUTES);
  if (day < FIRST_DAY) return `drivers readings record: first record is ${FIRST_DAY}`;
  if (!afterClose(now.getTime())) return "drivers readings record: waiting for the close";
  if (now.toISOString() >= `${nextSession(day)}T13:30:00.000Z`) return `drivers readings record: the window for ${day} has shut`;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${KIND} and slot = ${day}`;
  if ((have?.n ?? 0) > 0) return `drivers readings record: ${day} already written`;
  const views = await Promise.all((["explosive", "under10"] as const).map((l) => readDriversView(sql, l, now.getTime())));
  const rows = readingsRows(views.flatMap((v) => v.rows), day);
  if (rows.length < 20) return `drivers readings record: only ${rows.length} stocks have ${day}'s session yet; waiting`;
  const rec: ReadingsDay = { registerId: READINGS_FORWARD_ID, day, rows };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${KIND}, ${"drivers-readings"}, ${day}, ${dueAt(day)}::timestamptz, ${rows.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  const leaning = rows.reduce((a, r) => a + r.leans.length, 0);
  return `drivers readings record: ${rows.length} stocks, ${leaning} leaning readings written for ${day}`;
}

/** Collector step "grade drivers readings": due sessions, closes through the Explosive board's spark reader. */
export async function gradeReadingsRecord(sql: Sql, opts: { now?: Date; budgetMs?: number } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 30_000);
  const due = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${KIND} and graded_at is null and due_at <= ${now.toISOString()}::timestamptz order by slot limit 1`;
  if (!due.length) return "grade drivers readings: nothing due";
  const eb = await import("./explosive-board.server.ts");
  const stop = await eb.yahooStop(sql, now.getTime());
  if (stop) return `grade drivers readings: ${stop}`;
  const row = due[0];
  const rec = (typeof row.detail === "string" ? JSON.parse(row.detail) : row.detail) as ReadingsDay;
  if (Date.parse(`${rec.day}T00:00:00Z`) < now.getTime() - GIVE_UP_DAYS * 86400000) {
    await sql`update estimates set graded_at = ${now.toISOString()}::timestamptz, outcome = ${JSON.stringify({ gaveUp: true })}::jsonb where kind = ${KIND} and slot = ${row.slot}`;
    return `grade drivers readings: gave up on ${rec.day}`;
  }
  const closes = new Map<string, { days: string[]; closes: number[] }>();
  const syms = rec.rows.map((r) => r.s);
  for (let i = 0; i < syms.length && Date.now() < until; i += 20) {
    try {
      const got = await eb.spark((u, init) => fetch(u, init), syms.slice(i, i + 20));
      for (const [k, v] of got) closes.set(k, v);
    } catch (e) {
      return `grade drivers readings: ${e instanceof Error ? e.message : "spark refused"}; stopped`;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (closes.size < syms.length * 0.5) return `grade drivers readings: ${closes.size} of ${syms.length} closes read for ${rec.day}; try later`;
  const g = gradeReadings(rec, closes);
  await sql`update estimates set graded_at = ${now.toISOString()}::timestamptz, outcome = ${JSON.stringify(g)}::jsonb where kind = ${KIND} and slot = ${row.slot}`;
  return `grade drivers readings: ${rec.day} graded (${g.n} stocks, ${Object.keys(g.keys).length} readings)`;
}

export type ReadingsTally = { written: number; graded: number; first: string | null; counted: Record<string, number> };

/** For the card: sessions written and graded, and per reading the counted sessions so far (nothing is judged here). */
export async function readReadingsTally(sql: Sql): Promise<ReadingsTally> {
  const rows = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${KIND} order by slot`;
  const counted: Record<string, number> = {};
  let graded = 0;
  for (const r of rows) {
    const o = r.outcome == null ? null : ((typeof r.outcome === "string" ? JSON.parse(r.outcome) : r.outcome) as Partial<ReadingsGraded>);
    if (!o?.keys) continue;
    graded++;
    for (const [k, hz] of Object.entries(o.keys)) if (hz.some((x) => x.d != null)) counted[k] = (counted[k] ?? 0) + 1;
  }
  return { written: rows.length, graded, first: rows[0]?.slot ?? null, counted };
}
