// Writer, grader and reader of the revenue-continuation forward record (register 2026-12-08-revgrowth-forward; pure
// rules in revgrowth-forward.ts). Store only: it WRITES from the figures the Under $10 cards show
// (kv "cheap-growth-figs:<SYMBOL>") and GRADES from those plus the SEC-filed figures feeds round 4 keeps
// (kv "sec-fundamentals:<SYMBOL>", through its own lookup). Rows are `estimates` of kind "revgrowth-est". No host is contacted.
// Nothing is written until the history run has produced a scored model (src/lib/revgrowth-results.ts).
import type { Sql } from "./db.ts";
import { quartersOf, type CardQuarter } from "./revgrowth-card.ts";
import { FORWARD_KIND, forwardRow, forwardTally, gradeForward, mayWrite, mergeQuarters, notForwardWhy, type ForwardDetail, type ForwardOutcome, type ForwardTally } from "./revgrowth-forward.ts";
import { daysApart } from "./revgrowth.ts";
import { secFiguresFor, secFilingFor } from "./sec-figures.server.ts";
import type { RevgrowthResults } from "./revgrowth-score.ts";

const FIGS = "cheap-growth-figs:";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
type StoredFigs = { figures?: { quarters?: CardQuarter[] } | null };

async function figures(sql: Sql, only?: ReadonlySet<string>): Promise<Map<string, CardQuarter[]>> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${`${FIGS}%`}`;
  const out = new Map<string, CardQuarter[]>();
  for (const r of rows) {
    const s = r.key.slice(FIGS.length);
    if (only && !only.has(s)) continue;
    const qs = asJson<StoredFigs>(r.value)?.figures?.quarters;
    if (Array.isArray(qs) && qs.length) out.set(s, qs);
  }
  return out;
}

/**
 * Writes one row per company and newest stored quarter that has none yet. Silent until a scored model exists.
 * A row is written only while the next quarter is not on file with the SEC (revgrowth-forward.ts mayWrite).
 */
export async function writeRevgrowthForward(sql: Sql, results: RevgrowthResults, now: Date = new Date()): Promise<string> {
  const model = results.status === "scored" ? results.scored?.model ?? null : null;
  if (!model) return "revgrowth forward: waits for the scored history model";
  const today = now.toISOString().slice(0, 10);
  const rows: Array<{ kind: string; subject: string; slot: string; due_at: string; quoted: number | null; detail: ForwardDetail }> = [];
  const figs = await figures(sql);
  const have = new Set((await sql<{ k: string }>`select subject || '|' || slot as k from estimates where kind = ${FORWARD_KIND}`).map((r) => r.k));
  const filing = await secFilingFor(sql, [...figs.keys()]);
  const held = new Map<string, number>();
  let usable = 0;
  for (const [symbol, quarters] of figs) {
    const row = forwardRow(quartersOf(quarters.filter((q) => q.end <= today)), model, results.scored?.forwardBaselines ?? null);
    if (!row) continue;
    usable++;
    if (have.has(`${symbol}|${row.slot}`)) continue;
    const may = mayWrite(row.slot, filing.get(symbol), today);
    if (!may.ok) {
      held.set(may.why, (held.get(may.why) ?? 0) + 1);
      continue;
    }
    rows.push({ kind: FORWARD_KIND, subject: symbol, slot: row.slot, due_at: row.dueAt, quoted: row.detail.pGrow, detail: { ...row.detail, writtenAt: now.toISOString() } });
  }
  const heldNote = held.size ? `; not written: ${[...held].map(([why, n]) => `${n} ${why}`).join(", ")}` : "";
  if (!usable) return "revgrowth forward: no company with usable quarters";
  if (!rows.length) return `revgrowth forward: 0 new estimates of ${usable} companies${heldNote}`;
  const written = await sql<{ id: number }>`
    insert into estimates (kind, subject, slot, due_at, quoted, detail)
    select r.kind, r.subject, r.slot, r.due_at::timestamptz, r.quoted, r.detail
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(kind text, subject text, slot text, due_at text, quoted float8, detail jsonb)
    on conflict (kind, subject, slot) do nothing
    returning id`;
  return `revgrowth forward: ${written.length} new estimate${written.length === 1 ? "" : "s"} of ${usable} companies${heldNote}`;
}

/** Grades every open row whose next quarter is now stored (or whose wait is over). */
export async function gradeRevgrowthForward(sql: Sql, now: Date = new Date()): Promise<string> {
  const open = await sql<{ id: number; subject: string; slot: string; detail: unknown; made: string }>`select id, subject, slot, detail, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as made from estimates where kind = ${FORWARD_KIND} and graded_at is null`;
  if (!open.length) return "revgrowth forward: nothing to grade";
  const today = now.toISOString().slice(0, 10);
  const figs = await figures(sql, new Set(open.map((r) => r.subject)));
  // The next report can arrive through the SEC-filed figures (feeds round 4) while the card's own source is stopped.
  const sec = await secFiguresFor(sql, [...new Set(open.map((r) => r.subject))]).catch(() => new Map<string, { figures: { quarters?: CardQuarter[] } | null }>());
  const filing = await secFilingFor(sql, [...new Set(open.map((r) => r.subject))]).catch(() => new Map());
  let graded = 0;
  let notForward = 0;
  for (const r of open) {
    const detail = asJson<ForwardDetail>(r.detail);
    const card = figs.get(r.subject) ?? [];
    const g = gradeForward(r.slot, detail, quartersOf(mergeQuarters(card, sec.get(r.subject)?.figures?.quarters ?? null)), today);
    if (!g) continue;
    let o: ForwardOutcome = g;
    if ("grew" in g) {
      // A FORWARD row's answer was not public when it was written (graderfix 2026-12-09): the next quarter must be in
      // the card's own figures, or its SEC filing day must be after the day the row was written.
      const fromCard = card.some((q) => q.revenue && Math.abs(daysApart(q.end, g.nextEnd)) <= 10);
      const bad = notForwardWhy(g.nextEnd, (detail.writtenAt ?? r.made).slice(0, 10), fromCard, filing.get(r.subject));
      if (bad) {
        o = { notForward: true, why: bad.why, filed: bad.filed, seen: { grew: g.grew, nextGrowth: g.nextGrowth, keptPace: g.keptPace, nextEnd: g.nextEnd }, gradedOn: today };
        notForward++;
      }
    }
    const hit = "grew" in o && detail.pGrow != null ? (detail.pGrow >= 0.5) === (o.grew === 1) : null;
    await sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(o)}::jsonb where id = ${r.id} and graded_at is null`;
    graded++;
  }
  return `revgrowth forward: ${graded} graded of ${open.length} open${notForward ? ` (${notForward} closed as not forward: the next quarter was on file before the estimate)` : ""}`;
}

/** The record's tally for the page (store only). */
export async function readRevgrowthForward(sql: Sql): Promise<ForwardTally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${FORWARD_KIND}`;
  return forwardTally(rows.map((r) => ({ detail: asJson<ForwardDetail>(r.detail), outcome: r.outcome == null ? null : asJson<ForwardOutcome>(r.outcome) })));
}
