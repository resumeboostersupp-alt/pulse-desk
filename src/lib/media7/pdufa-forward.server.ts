// The PDUFA run-up forward record's store side (register 2026-12-20-media7-pdufa-runup-forward; rules in
// pdufa-forward.ts). Store only: rows in `estimates`, closes from closes_daily. Called by the Catalysts calendar build
// (catalysts5/calendar.server.ts), which already holds the dated FDA decisions, so no new collector step or host.
import type { Sql } from "../db.ts";
import { lastClosedSession, nextSession, previousSession, sessionsBetween } from "../nyse-calendar.ts";
import type { NewsDate } from "./news-dates.ts";
import { gradeHold, judge, loggable, PDUFA_FORWARD_ID, PDUFA_FORWARD_KIND, PDUFA_FORWARD_VERSION, type Judgement } from "./pdufa-forward.ts";

const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** One row per (symbol, decision date), the first time it is seen; never rewritten. Returns how many were written. */
export async function recordPdufaForward(sql: Sql, logDay: string, dated: readonly NewsDate[]): Promise<number> {
  let n = 0;
  for (const d of dated) {
    if (d.kind !== "fda-decision" || !loggable(logDay, d.date)) continue;
    const entryDay = nextSession(logDay);
    const exitDay = previousSession(d.date);
    const detail = { v: PDUFA_FORWARD_VERSION, registerId: PDUFA_FORWARD_ID, logDay, decisionDate: d.date, entryDay, exitDay, asOf: d.asOf, url: d.url, title: d.title };
    for (const symbol of d.symbols) {
      const got = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${PDUFA_FORWARD_KIND}, ${symbol}, ${d.date}, ${`${exitDay}T21:30:00Z`}::timestamptz, ${null}, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
      n += got.length;
    }
  }
  return n;
}

async function closeOn(sql: Sql, symbol: string, day: string): Promise<number | null> {
  const [r] = await sql<{ close: number }>`select close * adj_factor as close from closes_daily where symbol = ${symbol} and day = ${day}::date`;
  return r && Number.isFinite(Number(r.close)) ? Number(r.close) : null;
}

/** Grades every row whose exit session has closed: once, from the closes stored for its entry and exit days. */
export async function gradePdufaForward(sql: Sql, nowMs: number): Promise<number> {
  const through = lastClosedSession(nowMs);
  const open = await sql<{ id: number; subject: string; detail: unknown }>`select id, subject, detail from estimates where kind = ${PDUFA_FORWARD_KIND} and graded_at is null and due_at <= ${new Date(nowMs).toISOString()}::timestamptz order by id limit 500`;
  let n = 0;
  for (const r of open) {
    const d = asJson<{ entryDay: string; exitDay: string }>(r.detail);
    if (!d || d.exitDay > through) continue;
    const [entry, exit, spyEntry, spyExit] = await Promise.all([closeOn(sql, r.subject, d.entryDay), closeOn(sql, r.subject, d.exitDay), closeOn(sql, "SPY", d.entryDay), closeOn(sql, "SPY", d.exitDay)]);
    const g = gradeHold({ entry, exit, spyEntry, spyExit }, sessionsBetween(d.entryDay, d.exitDay));
    await sql`update estimates set graded_at = now(), hit = ${"net" in g ? g.net > 0 : null}, outcome = ${JSON.stringify(g)}::jsonb where id = ${r.id}`;
    n++;
  }
  return n;
}

export type PdufaTally = { rows: number; graded: number; ungraded: number; firstDay: string | null; judgement: Judgement };

/** The record so far, for the Research ledger line. */
export async function pdufaTally(sql: Sql, today: string): Promise<PdufaTally> {
  const rows = await sql<{ outcome: unknown; graded: boolean; detail: unknown }>`select outcome, graded_at is not null as graded, detail from estimates where kind = ${PDUFA_FORWARD_KIND}`.catch(() => []);
  const events: Array<{ net: number; entryClose: number }> = [];
  let ungraded = 0;
  let firstDay: string | null = null;
  for (const r of rows) {
    const d = asJson<{ logDay?: string }>(r.detail);
    if (d?.logDay && (!firstDay || d.logDay < firstDay)) firstDay = d.logDay;
    if (!r.graded) continue;
    const o = asJson<{ net?: number; entryClose?: number }>(r.outcome);
    if (o && typeof o.net === "number" && typeof o.entryClose === "number") events.push({ net: o.net, entryClose: o.entryClose });
    else ungraded++;
  }
  return { rows: rows.length, graded: events.length, ungraded, firstDay, judgement: judge(events, today) };
}
