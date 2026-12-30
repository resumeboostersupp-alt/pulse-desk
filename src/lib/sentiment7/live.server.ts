// sentiment7 item 1: the writer and the grader of the live record (register 2026-12-22-sentiment7-live-record). STORE
// ONLY: no outside host is asked. Its own job (/api/sentiment7?mode=live, .github/workflows/sentiment7-live.yml),
// database window only; never the collector's grade lane (lanes.ts is full). Pure parts in live.ts.
//   write   session D's record once, from D's close plus 30 minutes until 13:30 UTC on the next session (estimates
//           kind 'sentiment7-live', subject 'day', slot D); sessions from 2026-12-28 with no record by then are written
//           SKIPPED. Never rewritten.
//   grade   records whose 5th session's closes exist (or 10 days after it regardless): stocks and funds from
//           screen_days (SPY the benchmark), coins and futures from the breakout records ('breakout-day'; BTC-USD the
//           coins' benchmark, futures raw), as the sentiment3 record does. Tally in kv 'sentiment7-live-tally'.
import type { Sql } from "@/lib/db";
import { lastClosedSession, nextSession, sessionCloseMs } from "../nyse-calendar.ts";
import { excessOver } from "../sentiment3-day.ts";
import { coinClosesByDay, isCoinId } from "../audit32/coin-closes.server.ts";
import { benchReady } from "../sentiment3-day.server.ts";
import type { S3View } from "../sentiment3.ts";
import { LIVE_KIND, LIVE_RULE, LIVE_TALLY_KEY, liveState, liveTally, shownTally, type LiveDay, type LiveOutcome, type LiveRow, type LiveTally, type PriceKind } from "./live.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const safe = async <T,>(p: Promise<T>, d: T): Promise<T> => p.catch(() => d);
const after = (day: string, n: number) => {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
};
/** The last moment session D's record may be written: 13:30 UTC on the next session. */
export const liveWriteBy = (day: string) => Date.parse(`${nextSession(day)}T${LIVE_RULE.writeByUtc}:00Z`);

/** One record row from a built view: what its page shows at the view's time. */
export async function liveRowOf(view: S3View, price: PriceKind, fund: boolean): Promise<LiveRow> {
  const [{ viewEvidence }, { toneGate }] = await Promise.all([import("../sentiment5/score.ts"), import("../sentiment-core/measured.ts")]);
  const m = view.media;
  const ev = viewEvidence(view, fund);
  const at = Date.parse(view.at);
  const newest = ev.fresh.newestAt ? Math.round(((at - Date.parse(ev.fresh.newestAt)) / 3_600_000) * 10) / 10 : null;
  const score = m.score.score == null ? null : Math.round(m.score.score);
  const state = liveState({ score, toneShown: toneGate(view.cls).shown, worded: m.gate.shown, stale: ev.n > 0 && ev.fresh.stale });
  return [view.symbol, view.cls, score, m.counts.independent, newest, state, price];
}

async function write(sql: Sql, rec: LiveDay): Promise<void> {
  const due = `${after(rec.day, LIVE_RULE.horizon)}T21:00:00.000Z`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${LIVE_KIND}, ${"day"}, ${rec.day}, ${due}::timestamptz, ${rec.rows.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
}

/** Writes session D's record once inside its window; missed sessions since the first day are written SKIPPED. */
export async function writeLive(sql: Sql, now: number, budgetMs = 120_000): Promise<string> {
  const day = lastClosedSession(now, LIVE_RULE.settleMinutes);
  if (day < LIVE_RULE.firstDay) return `records start with the ${LIVE_RULE.firstDay} session`;
  const written = new Set((await sql<{ slot: string }>`select slot from estimates where kind = ${LIVE_KIND} and slot >= ${LIVE_RULE.firstDay}`).map((r) => r.slot));
  let missed = 0;
  for (let d: string = LIVE_RULE.firstDay; d < day; d = nextSession(d)) {
    if (written.has(d)) continue;
    await write(sql, { day: d, writtenAt: new Date(now).toISOString(), version: 1, rows: [], skipped: "no run between its close and the next open" });
    missed++;
  }
  const tail = missed ? `; ${missed} earlier session${missed === 1 ? "" : "s"} written as missed` : "";
  if (written.has(day)) return `${day} already written${tail}`;
  if (now >= liveWriteBy(day)) {
    await write(sql, { day, writtenAt: new Date(now).toISOString(), version: 1, rows: [], skipped: "no run between its close and the next open" });
    return `${day} missed (first run after the next open)${tail}`;
  }
  const asOf = Math.min(now, sessionCloseMs(day) ?? now);
  const [{ universe }, { breakoutForwardList }, { fundUnderlying }, s3] = await Promise.all([import("../universe-data.ts"), import("../breakout-forward-list.ts"), import("../sentiment-core/relevance.ts"), import("../sentiment3.server.ts")]);
  const rows: LiveRow[] = [];
  const notes: string[] = [];
  const until = Date.now() + budgetMs;
  // Stocks and funds on the $1 billion list, read as their pages read them (stance reader v4); a fund that holds one
  // market is read as that market (sentiment6 FUND_UNDERLYING), one page view each.
  const list = universe.markets.map((m) => ({ symbol: m.s.toUpperCase(), name: m.n }));
  const plain = list.filter((l) => !fundUnderlying(l.symbol));
  const funds = list.filter((l) => fundUnderlying(l.symbol));
  for (const v of await s3.equityViews(sql, plain, asOf, now, "rules-v4")) rows.push(await liveRowOf(v, "e", false));
  let left = 0;
  for (const f of funds) {
    if (Date.now() > until) {
      left++;
      continue;
    }
    const v = await safe(s3.sentiment3For(sql, { symbol: f.symbol, kind: "equity", name: f.name, reader: "rules-v4" }, asOf), null);
    if (v) rows.push(await liveRowOf(v, "e", true));
  }
  for (const [id, , name, kind] of breakoutForwardList.markets) {
    if (kind === "equity") continue;
    if (Date.now() > until) {
      left++;
      continue;
    }
    const v = await safe(s3.sentiment3For(sql, { symbol: id, kind, name, reader: "rules-v4" }, asOf), null);
    if (v) rows.push(await liveRowOf(v, kind === "crypto" ? "c" : "f", false));
  }
  if (left) notes.push(`${left} funds, coins or futures left out: out of time`);
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  await write(sql, { day, writtenAt: new Date(now).toISOString(), version: 1, rows, ...(notes.length ? { notes } : {}) });
  const shown = rows.filter((r) => r[5] === "shown").length;
  return `wrote ${day}: ${rows.length} assets, ${shown} with a shown tone${notes.length ? `; ${notes.join("; ")}` : ""}${tail}`;
}

/** What a row waits for: its benchmark, and for a coin always bitcoin's close, which is stored later than the stocks'. */
const waitsFor = (r: LiveRow) => (r[6] === "c" ? "BTC-USD" : bench(r));
const bench = (r: LiveRow) => (r[6] === "e" ? "SPY" : r[6] === "c" && r[0] !== "BTC-USD" ? "BTC-USD" : null);

/** The 5-session excess returns of one record (pure apart from the closes it is handed). */
export function gradeLive(rec: LiveDay, closes: ReadonlyMap<string, ReadonlyMap<string, number>>, gradedAt: string): LiveOutcome {
  const d0 = rec.day;
  const d5 = after(d0, LIVE_RULE.horizon);
  const out: LiveOutcome = { gradedAt, r5: {}, dropped: [] };
  for (const r of rec.rows) {
    const b = bench(r);
    const c = closes.get(r[0]);
    const bc = b ? closes.get(b) : null;
    const e0 = c?.get(d0) ?? null;
    const x5 = c?.get(d5) ?? null;
    const v = e0 == null || x5 == null ? null : excessOver(b != null, e0, x5, b ? bc?.get(d0) ?? null : null, b ? bc?.get(d5) ?? null : null);
    if (v == null) out.dropped.push(r[0]);
    else out.r5[r[0]] = Math.round(v * 1e5) / 1e5;
  }
  return out;
}

async function closesFor(sql: Sql, rec: LiveDay, sessions: string[]): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  const put = (sym: string, day: string, c: number) => {
    if (!(c > 0)) return;
    if (!out.has(sym)) out.set(sym, new Map());
    out.get(sym)!.set(day, c);
  };
  const stocks = [...new Set([...rec.rows.filter((r) => r[6] === "e").map((r) => r[0]), "SPY"])];
  for (const g of await safe(sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from screen_days where symbol = any(${stocks}::text[]) and day = any(${sessions}::date[])`, [])) put(g.symbol, g.day, Number(g.close));
  for (const b of await safe(sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = 'breakout-day' and subject = 'day' and slot = any(${sessions}::text[])`, [])) {
    const d = asJson<{ ids?: string[]; closes?: number[] }>(b.detail);
    (d.ids ?? []).forEach((id, i) => { if (!isCoinId(id)) put(id, b.slot, Number(d.closes?.[i])); });
  }
  // A coin's close is the close of that very UTC day (2026-12-30-audit32-coin-close-of-its-day).
  for (const [k, c] of await safe(coinClosesByDay(sql, sessions), new Map<string, number>())) put(k.split("|")[0], k.split("|")[1], c);
  // algo12: SPY is not a row of screen_days on every session; its stored daily close fills the days that are missing.
  for (const g of await safe(sql<{ day: string; close: number }>`select day::text as day, close * adj_factor as close from closes_daily where symbol = 'SPY' and day = any(${sessions}::date[])`, [])) if (!out.get("SPY")?.has(g.day)) put("SPY", g.day, Number(g.close));
  return out;
}

/** Grades due records and refreshes the tally. */
export async function gradeLiveDue(sql: Sql, now: number): Promise<{ graded: number; tally: LiveTally | null }> {
  const pending = await sql<{ id: number; detail: unknown }>`select id, detail from estimates where kind = ${LIVE_KIND} and graded_at is null order by slot`;
  const [latest] = await safe(sql<{ day: string | null }>`select max(day)::text as day from screen_days`, [{ day: null }]);
  let graded = 0;
  for (const row of pending) {
    const rec = asJson<LiveDay>(row.detail);
    if (rec.skipped) {
      await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ skipped: rec.skipped })}::jsonb where id = ${row.id}`;
      graded++;
      continue;
    }
    const d5 = after(rec.day, LIVE_RULE.horizon);
    const late = now > Date.parse(`${d5}T00:00:00Z`) + LIVE_RULE.lateDays * 86_400_000;
    if (!(latest?.day && latest.day >= d5) && !late) continue;
    const closes = await closesFor(sql, rec, [rec.day, d5]);
    if (!late && !benchReady(closes, [rec.day, d5], rec.rows.map(waitsFor))) continue;
    const out = gradeLive(rec, closes, new Date(now).toISOString());
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id}`;
    graded++;
  }
  const kept = await safe(sql<{ value: unknown }>`select value from kv where key = ${LIVE_TALLY_KEY}`, []);
  const prev = kept[0] ? asJson<LiveTally>(kept[0].value) : null;
  if (prev?.status === "judged") return { graded, tally: prev };
  const nowDay = new Date(now).toISOString().slice(0, 10);
  if (!graded && prev && nowDay < LIVE_RULE.judgeOn) return { graded, tally: prev };
  const all = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${LIVE_KIND} order by slot`;
  const days = all.map((r) => {
    const o = r.outcome == null ? null : asJson<LiveOutcome & { skipped?: string }>(r.outcome);
    return { rec: asJson<LiveDay>(r.detail), out: o && !o.skipped ? (o as LiveOutcome) : null };
  });
  const tally = liveTally(days, nowDay);
  await sql`insert into kv (key, value, at) values (${LIVE_TALLY_KEY}, ${JSON.stringify(tally)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { graded, tally };
}

/** The job: write, then grade. The answer is counts and one line (the Actions log is public). */
export async function runSentiment7Live(sql: Sql, opts: { now?: number; budgetMs?: number } = {}): Promise<{ ok: true; wrote: string; graded: number; status: string | null; note: string }> {
  const now = opts.now ?? Date.now();
  const wrote = await writeLive(sql, now, opts.budgetMs);
  const { graded, tally } = await gradeLiveDue(sql, now);
  const primary = tally?.cells.find((c) => c.cell === "L5(equity)");
  return { ok: true, wrote, graded, status: tally?.status ?? null, note: `sentiment7 live: ${wrote}; ${graded} graded; ${tally ? `${tally.status}, L5(equity) ${primary?.sessions ?? 0} counted sessions` : "no tally yet"}` };
}

export type LiveStatus = { at: string; firstDay: string; firstGrade: string; judgeOn: string; records: number; skipped: number; graded: number; newest: { day: string; writtenAt: string; rows: number; byClass: Record<string, Record<string, number>>; notes: string[] } | null; tally: LiveTally | null };

/** The dry-run read: how many records exist, the newest one's rows by class and state, and the kept tally. Read only. */
export async function liveStatus(sql: Sql, now = Date.now()): Promise<LiveStatus> {
  const [counts] = await sql<{ n: number; skipped: number; graded: number }>`select count(*)::int as n, count(*) filter (where (detail->>'skipped') is not null)::int as skipped, count(*) filter (where graded_at is not null)::int as graded from estimates where kind = ${LIVE_KIND}`;
  const [last] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${LIVE_KIND} and (detail->>'skipped') is null order by slot desc limit 1`;
  const kept = await safe(sql<{ value: unknown }>`select value from kv where key = ${LIVE_TALLY_KEY}`, []);
  let newest: LiveStatus["newest"] = null;
  if (last) {
    const rec = asJson<LiveDay>(last.detail);
    const byClass: Record<string, Record<string, number>> = {};
    for (const r of rec.rows) {
      byClass[r[1]] ??= {};
      byClass[r[1]][r[5]] = (byClass[r[1]][r[5]] ?? 0) + 1;
    }
    newest = { day: rec.day, writtenAt: rec.writtenAt, rows: rec.rows.length, byClass, notes: rec.notes ?? [] };
  }
  return { at: new Date(now).toISOString(), firstDay: LIVE_RULE.firstDay, firstGrade: LIVE_RULE.firstGrade, judgeOn: LIVE_RULE.judgeOn, records: counts?.n ?? 0, skipped: counts?.skipped ?? 0, graded: counts?.graded ?? 0, newest, tally: kept[0] ? shownTally(asJson<LiveTally>(kept[0].value)) : null };
}
