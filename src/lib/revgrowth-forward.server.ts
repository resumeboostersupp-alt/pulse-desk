// Writer, grader and reader of the revenue-continuation forward record (register 2026-12-08-revgrowth-forward; pure
// rules in revgrowth-forward.ts). Store only: it WRITES from the figures the Under $10 cards show
// (kv "cheap-growth-figs:<SYMBOL>") and GRADES from those plus the SEC-filed figures feeds round 4 keeps
// (kv "sec-fundamentals:<SYMBOL>", through its own lookup). Rows are `estimates` of kind "revgrowth-est". No host is contacted.
// Nothing is written until the history run has produced a scored model (src/lib/revgrowth-results.ts).
import type { Sql } from "./db.ts";
import { quartersOf, type CardQuarter } from "./revgrowth-card.ts";
import { FORWARD_KIND, forwardRow, forwardTally, gradeForward, mergeQuarters, type ForwardDetail, type ForwardOutcome, type ForwardTally } from "./revgrowth-forward.ts";
import { secFiguresFor } from "./sec-figures.server.ts";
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

/** Writes one row per company and newest stored quarter that has none yet. Silent until a scored model exists. */
export async function writeRevgrowthForward(sql: Sql, results: RevgrowthResults, now: Date = new Date()): Promise<string> {
  const model = results.status === "scored" ? results.scored?.model ?? null : null;
  if (!model) return "revgrowth forward: waits for the scored history model";
  const today = now.toISOString().slice(0, 10);
  const rows: Array<{ kind: string; subject: string; slot: string; due_at: string; quoted: number | null; detail: ForwardDetail }> = [];
  for (const [symbol, quarters] of await figures(sql)) {
    const row = forwardRow(quartersOf(quarters.filter((q) => q.end <= today)), model, results.scored?.forwardBaselines ?? null);
    if (row) rows.push({ kind: FORWARD_KIND, subject: symbol, slot: row.slot, due_at: row.dueAt, quoted: row.detail.pGrow, detail: row.detail });
  }
  if (!rows.length) return "revgrowth forward: no company with usable quarters";
  const written = await sql<{ id: number }>`
    insert into estimates (kind, subject, slot, due_at, quoted, detail)
    select r.kind, r.subject, r.slot, r.due_at::timestamptz, r.quoted, r.detail
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(kind text, subject text, slot text, due_at text, quoted float8, detail jsonb)
    on conflict (kind, subject, slot) do nothing
    returning id`;
  return `revgrowth forward: ${written.length} new estimate${written.length === 1 ? "" : "s"} of ${rows.length} companies`;
}

/** Grades every open row whose next quarter is now stored (or whose wait is over). */
export async function gradeRevgrowthForward(sql: Sql, now: Date = new Date()): Promise<string> {
  const open = await sql<{ id: number; subject: string; slot: string; detail: unknown }>`select id, subject, slot, detail from estimates where kind = ${FORWARD_KIND} and graded_at is null`;
  if (!open.length) return "revgrowth forward: nothing to grade";
  const today = now.toISOString().slice(0, 10);
  const figs = await figures(sql, new Set(open.map((r) => r.subject)));
  // The next report can arrive through the SEC-filed figures (feeds round 4) while the card's own source is stopped.
  const sec = await secFiguresFor(sql, [...new Set(open.map((r) => r.subject))]).catch(() => new Map<string, { figures: { quarters?: CardQuarter[] } | null }>());
  let graded = 0;
  for (const r of open) {
    const detail = asJson<ForwardDetail>(r.detail);
    const o = gradeForward(r.slot, detail, quartersOf(mergeQuarters(figs.get(r.subject) ?? [], sec.get(r.subject)?.figures?.quarters ?? null)), today);
    if (!o) continue;
    const hit = "grew" in o && detail.pGrow != null ? (detail.pGrow >= 0.5) === (o.grew === 1) : null;
    await sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(o)}::jsonb where id = ${r.id} and graded_at is null`;
    graded++;
  }
  return `revgrowth forward: ${graded} graded of ${open.length} open`;
}

/** The record's tally for the page (store only). */
export async function readRevgrowthForward(sql: Sql): Promise<ForwardTally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${FORWARD_KIND}`;
  return forwardTally(rows.map((r) => ({ detail: asJson<ForwardDetail>(r.detail), outcome: r.outcome == null ? null : asJson<ForwardOutcome>(r.outcome) })));
}
