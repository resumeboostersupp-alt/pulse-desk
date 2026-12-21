// sentiment4 stages d and e, collector side (STORE ONLY: no outside host is asked).
//   "sentiment4 events"  after session D closes, writes D's news events once (estimates kind 'sentiment4-events',
//                        subject 'day', slot D): items first fetched before D's close and after the previous one, whose
//                        ingest kinds include rating / guidance / legal / fda / contract, for stocks of the $1B universe
//                        named with high confidence. Never rewritten.
//   "grade sentiment4"   grades event days once their 20th session's closes exist (screen_days), keeps the event tally
//                        (kv sentiment4-events-tally) and, once a calendar month, the IC re-check of sentiment3's graded
//                        records (kv sentiment4-ic: one report per month, so decay shows before the judging date).
import type { Sql } from "@/lib/db";
import { lastClosedSession, previousSession } from "../nyse-calendar.ts";
import { EVENTS_KIND, EVENT_RULE, eventTally, eventWindow, gradeEvents, pickEvents, sessionsFrom, type Candidate, type EventDay, type EventOutcome } from "./events.ts";
import { icReport } from "./signals.ts";

export const EVENTS_TALLY_KEY = "sentiment4-events-tally";
export const IC_KEY = "sentiment4-ic";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const safe = async <T,>(p: Promise<T>, d: T): Promise<T> => p.catch(() => d);

export async function collectSentiment4Events(sql: Sql, now: Date = new Date()): Promise<string> {
  const day = lastClosedSession(now.getTime());
  if (day < EVENT_RULE.firstDay) return `sentiment4 events: starts ${EVENT_RULE.firstDay}`;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${EVENTS_KIND} and subject = 'day' and slot = ${day}`;
  if ((have?.n ?? 0) > 0) return `sentiment4 events: ${day} already written`;
  // The real closes, half days and daylight saving included (amendment 2026-12-21-formulas1-sentiment4-session-close).
  const { from, to } = eventWindow(day);
  const rows = await sql<{ id: string; title: string; snippet: string; fetched: string; tags: unknown; kinds: string[] }>`
    select id, title, snippet, fetched::text as fetched, tags, kinds from news_items
    where fetched >= ${from}::timestamptz and fetched < ${to}::timestamptz and kinds && ${[...EVENT_RULE.kinds]}::text[]`;
  const [{ universe }, { stanceOf }] = await Promise.all([import("../universe-data.ts"), import("../sentiment-core/stance.ts")]);
  const cap = new Map(universe.markets.map((m) => [m.s.toUpperCase(), m.cap]));
  const cands: Candidate[] = [];
  for (const r of rows) {
    const tags = asJson<Array<{ symbol?: string; confidence?: string }>>(r.tags) ?? [];
    const stance = stanceOf("equity", r.title, r.snippet).stance;
    for (const t of tags) {
      const s = String(t?.symbol ?? "").toUpperCase();
      if (t?.confidence !== "high" || !cap.has(s)) continue;
      cands.push({ id: r.id, title: r.title, fetched: new Date(r.fetched).toISOString(), ticker: s, kinds: r.kinds ?? [], stance, cap: cap.get(s) ?? null });
    }
  }
  const prior: string[] = [];
  for (let i = 1, d = day; i <= EVENT_RULE.gapSessions - 1; i++) prior.push((d = previousSession(d)));
  const kept = await safe(sql<{ detail: unknown }>`select detail from estimates where kind = ${EVENTS_KIND} and subject = 'day' and slot = any(${prior}::text[])`, []);
  const recent = new Set(kept.flatMap((k) => asJson<EventDay>(k.detail).events.map((e) => `${e[0]}|${e[1]}`)));
  const rec: EventDay = { day, writtenAt: now.toISOString(), version: 1, events: pickEvents(day, cands, recent) };
  const due = `${sessionsFrom(day, 20)}T21:00:00.000Z`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${EVENTS_KIND}, ${"day"}, ${day}, ${due}::timestamptz, ${rec.events.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  return `sentiment4 events: ${day} ${rec.events.length} events from ${rows.length} items`;
}

export async function gradeSentiment4(sql: Sql, now: Date = new Date()): Promise<string> {
  const pending = await sql<{ id: number; detail: unknown }>`select id, detail from estimates where kind = ${EVENTS_KIND} and graded_at is null order by slot`;
  const [latest] = await safe(sql<{ day: string | null }>`select max(day)::text as day from screen_days`, [{ day: null }]);
  let graded = 0;
  for (const row of pending) {
    const rec = asJson<EventDay>(row.detail);
    const end = sessionsFrom(rec.day, 19);
    if (!(latest?.day && latest.day >= end)) continue;
    const sessions = [sessionsFrom(rec.day, -1), ...EVENT_RULE.horizons.map((h) => sessionsFrom(rec.day, h - 1))];
    const syms = [...new Set([...rec.events.map((e) => e[0]), "SPY"])];
    const got = await safe(sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from screen_days where symbol = any(${syms}::text[]) and day = any(${sessions}::date[])`, []);
    const closes = new Map<string, Map<string, number>>();
    for (const g of got) {
      if (!closes.has(g.symbol)) closes.set(g.symbol, new Map());
      closes.get(g.symbol)!.set(g.day, Number(g.close));
    }
    const out = gradeEvents(rec, closes, now.toISOString());
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id}`;
    graded++;
  }
  const notes = [`${graded} event days graded`];
  if (graded) {
    const all = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${EVENTS_KIND} and slot <= ${EVENT_RULE.eventsBy} order by slot`;
    const cells = eventTally(all.map((r) => ({ rec: asJson<EventDay>(r.detail), out: r.outcome == null ? null : asJson<EventOutcome>(r.outcome) })));
    await sql`insert into kv (key, value, at) values (${EVENTS_TALLY_KEY}, ${JSON.stringify({ at: now.toISOString(), cells })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    notes.push(`primary ${cells[0].events} events`);
  }
  // Monthly IC re-check on sentiment3's graded records.
  const month = now.toISOString().slice(0, 7);
  const kept = await safe(sql<{ value: unknown }>`select value from kv where key = ${IC_KEY}`, []);
  const months = kept[0] ? asJson<Record<string, unknown>>(kept[0].value) ?? {} : {};
  if (!months[month]) {
    const recs = await safe(sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = 'sentiment3-day' and (detail->>'skipped') is null and slot <= '2027-05-31' order by slot`, []);
    const report = icReport(recs.map((r) => {
      const o = r.outcome == null ? null : asJson<{ skipped?: string; r5?: Record<string, number> }>(r.outcome);
      return { rec: asJson(r.detail), out: o && !o.skipped && o.r5 ? (o as never) : null };
    }));
    months[month] = { ...report, checkedAt: now.toISOString() };
    await sql`insert into kv (key, value, at) values (${IC_KEY}, ${JSON.stringify(months)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    notes.push(`IC re-check ${month}: ${report.cells[0].sessions} sessions`);
  }
  return `grade sentiment4: ${notes.join("; ")}`;
}

/** The newest IC re-check and event tally, for the Sentiment tab and Data status. */
export async function sentiment4Tests(sql: Sql): Promise<{ ic: { month: string; at: string | null; checkedAt?: string; cells: ReturnType<typeof icReport>["cells"] } | null; events: { at: string; cells: ReturnType<typeof eventTally> } | null; eventDays: number; eventsWritten: number }> {
  const kv = await safe(sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[IC_KEY, EVENTS_TALLY_KEY]}::text[])`, []);
  const get = (k: string) => kv.find((r) => r.key === k)?.value;
  const months = get(IC_KEY) ? asJson<Record<string, { at: string | null; checkedAt?: string; cells: ReturnType<typeof icReport>["cells"] }>>(get(IC_KEY)) : {};
  const last = Object.keys(months).sort().pop();
  const [n] = await safe(sql<{ days: number; events: number }>`select count(*)::int as days, coalesce(sum(quoted), 0)::int as events from estimates where kind = ${EVENTS_KIND}`, [{ days: 0, events: 0 }]);
  return { ic: last ? { month: last, ...months[last] } : null, events: get(EVENTS_TALLY_KEY) ? asJson(get(EVENTS_TALLY_KEY)) : null, eventDays: n?.days ?? 0, eventsWritten: n?.events ?? 0 };
}
