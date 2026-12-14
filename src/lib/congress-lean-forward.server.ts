// Collector steps "congress lean record" and "grade congress lean" (register 2026-12-12-congress-lean-forward; rules
// in congress-lean-forward.ts). Store only: the House rows as the Politicians' trades tab reads them (buildViews), the
// scan's split-basis closes (screen_days_adj) and SPY's kept closes (kv swing-spy, the swing steps' copy; the scan's
// own SPY rows fill a gap). Asks no outside host. A failure here never touches the congress collector.
import type { Sql } from "./db.ts";
import { leanLists, leanScores } from "./congress-lean.ts";
import { lastClosedSession } from "./nyse-calendar.ts";
import { HORIZONS, KIND, entriesFor, horizonFor, mondayOf, scanSymbol, sessionsAfter, tally, tickersOf, weekRecord, type Closes, type LeanOutcome, type LeanTally, type LeanWeek } from "./congress-lean-forward.ts";

const SPY_KEY = "swing-spy";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const nyDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

export type LeanForwardDeps = { now?: Date; rows?: () => Promise<Parameters<typeof leanScores>[0]> };

async function storedRows(sql: Sql, now: number) {
  const { buildViews, leanRows } = await import("./congress-trades.server.ts");
  return leanRows((await buildViews(sql, now)).views);
}

/** Collector step "congress lean record": the week's two lists, once a week, never rewritten. */
export async function collectLeanRecord(sql: Sql, deps: LeanForwardDeps = {}): Promise<string> {
  const now = deps.now ?? new Date();
  const day = nyDay(now.getTime());
  const week = mondayOf(day);
  const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${KIND} and slot = ${week}`;
  if ((have?.n ?? 0) > 0) return `congress lean record: week of ${week} already written`;
  const rows = await (deps.rows ?? (() => storedRows(sql, now.getTime())))();
  const lists = leanLists(leanScores(rows, day), 10);
  if (!lists.bought.length && !lists.sold.length) return `congress lean record: no stock has a score on ${day}; nothing written`;
  const rec: LeanWeek = weekRecord(day, lists);
  // Due when the longest exit can be stored: 126 sessions after the latest possible entry.
  const due = `${sessionsAfter(day, 1 + 4 + 126)}T23:00:00.000Z`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${KIND}, ${"lists"}, ${week}, ${due}::timestamptz, ${rec.bought.length + rec.sold.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  return `congress lean record: week of ${week} written on ${day} (${rec.bought.length} most bought, ${rec.sold.length} most sold)`;
}

async function closesFor(sql: Sql, tickers: string[], from: string, to: string): Promise<{ closes: Closes; spy: Closes }> {
  const syms = [...new Set([...tickers.map(scanSymbol), "SPY"])];
  const rows = await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close_adj as close from screen_days_adj where symbol = any(${syms}::text[]) and day between ${from}::date and ${to}::date`;
  const by = new Map(rows.map((r) => [`${r.symbol}|${String(r.day).slice(0, 10)}`, Number(r.close)]));
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${SPY_KEY}`;
  const k = kept ? asJson<{ days?: string[]; closes?: number[] }>(kept.value) : null;
  const spyKept = new Map((k?.days ?? []).map((d, i) => [d, Number(k!.closes?.[i])]));
  return { closes: (s, d) => by.get(`${s}|${d}`), spy: (_s, d) => spyKept.get(d) ?? by.get(`SPY|${d}`) };
}

/** Collector step "grade congress lean": entries once, then each horizon once when due. Store only. */
export async function gradeLeanRecord(sql: Sql, deps: { now?: Date } = {}): Promise<string> {
  const now = deps.now ?? new Date();
  // The newest session the scan has stored (not the calendar's last close: the scan writes after the close).
  const [m] = await sql<{ d: string | null }>`select max(day)::text as d from screen_days`;
  const lastStored = m?.d ? String(m.d).slice(0, 10) : null;
  if (!lastStored || lastStored > lastClosedSession(now.getTime(), 0)) return "grade congress lean: no stored closes yet";
  const open = await sql<{ id: number; detail: unknown; outcome: unknown }>`select id, detail, outcome from estimates where kind = ${KIND} and graded_at is null order by slot limit 30`;
  if (!open.length) return "grade congress lean: nothing open";
  let entered = 0;
  let exits = 0;
  let closed = 0;
  const stopAt = Date.now() + 3_500; // inside the lane plan's declared 4 s (the grade lane is full); unfinished rows wait for the next run
  for (const row of open) {
    if (Date.now() >= stopAt) break;
    const w = asJson<LeanWeek>(row.detail);
    const out: LeanOutcome = row.outcome == null ? {} : asJson<LeanOutcome>(row.outcome);
    const to = sessionsAfter(w.writtenOn, 1 + 4 + 126 + 10);
    const { closes, spy } = await closesFor(sql, tickersOf(w), w.writtenOn, to < lastStored ? to : lastStored);
    let changed = false;
    if (!out.entryDone) {
      const e = entriesFor(w, closes, spy, lastStored);
      if (e) {
        // Written once: names already entered keep their stored entry.
        out.entries = { ...e.entries, ...(out.entries ?? {}) };
        out.notEntered = e.notEntered.filter((t) => !out.entries![t]);
        out.entryDone = e.done;
        changed = true;
        entered++;
      }
    }
    if (out.entryDone) {
      out.exits ??= {};
      for (const h of HORIZONS) {
        if (out.exits[`${h}`]) continue;
        const r = horizonFor(h, out.entries ?? {}, closes, spy, lastStored);
        if (!r) break;
        out.exits[`${h}`] = r;
        changed = true;
        exits++;
      }
    }
    const done = !!out.entryDone && HORIZONS.every((h) => out.exits?.[`${h}`]);
    if (done) {
      await sql`update estimates set graded_at = ${now.toISOString()}::timestamptz, outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id} and graded_at is null`;
      closed++;
    } else if (changed) await sql`update estimates set outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id} and graded_at is null`;
  }
  return `grade congress lean: ${entered} weeks entered, ${exits} horizon exits written, ${closed} weeks closed`;
}

/** For the tab and the ledger: the record's counts and running means (nothing judged here). */
export async function readLeanTally(sql: Sql): Promise<LeanTally | null> {
  try {
    const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${KIND} order by slot`;
    return tally(rows.map((r) => ({ week: asJson<LeanWeek>(r.detail), outcome: r.outcome == null ? null : asJson<LeanOutcome>(r.outcome) })));
  } catch {
    return null;
  }
}
