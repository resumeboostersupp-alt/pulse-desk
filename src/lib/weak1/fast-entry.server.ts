// weak1 (W2): the job of 2026-12-23-weak1-stance-fast-entry-history and -forward, served by /api/bets14?mode=fast-entry
// (not scheduled: the integrator calls it inside the database window). Store only: sent_bet_stance, sent_links, bets,
// bet_ticks, bet_marks, bet_results and kv, through bets14's readers. No exchange or other host is asked; no order exists.
//   part=history (default): scores the history once into kv weak1-fast-entry-history (written once, never rewritten);
//                           later calls return the kept answer.
//   part=forward:           refuses before 2027-06-30; then scores once into kv weak1-fast-entry-forward.
// dry=1 reads counts only (stances, units, and how many units have a tick within 60 minutes); no entry price, exit or
// return is computed or printed, and nothing is written.
import type { Sql } from "@/lib/db";
import { stepNote } from "../algo14/register-step.ts";
import { CLAIM_VERSION, MODEL, unitsOf, type Unit } from "../bets14/stance-edge.ts";
import { readQuotes, readStances } from "../bets14/stance-edge.server.ts";
import { FAST, FAST_IDS, scoreFast, type FastScored } from "./fast-entry.ts";

export const FAST_KEYS = { history: "weak1-fast-entry-history", forward: "weak1-fast-entry-forward" } as const;
const iso = (ms: number) => new Date(ms).toISOString();
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [key])) as unknown as Array<{ value: unknown }>;
  return row ? asJson<T>(row.value) : null;
}
async function kvOnce(sql: Sql, key: string, value: unknown): Promise<boolean> {
  const rows = (await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing returning key`, [key, JSON.stringify(value)])) as unknown as unknown[];
  return rows.length > 0;
}

export type FastAnswer = { registerId: string; scoredAt: string; from: string | null; before: string; model: string; claimVersion: number; scored: FastScored };
export type FastRun = { ok: boolean; part: "history" | "forward"; dry: boolean; already: boolean; answer: FastAnswer | null; note: string };

/** Counts a dry run may print: how many units, and how many have a two-sided tick within 60 minutes of T. */
function tickCoverage(units: readonly Unit[], quotesOf: (v: string, o: string) => ReadonlyArray<{ at: number; bid: number | null; ask: number | null; from: string }>): number {
  let n = 0;
  for (const u of units) {
    if (quotesOf(u.venue, u.outcome).some((q) => q.from === "tick" && q.at >= u.known && q.at <= u.known + FAST.entryWithinMs && q.bid != null && q.ask != null && q.bid > 0 && q.ask < 1 && q.ask > q.bid)) n++;
  }
  return n;
}

export async function runFastEntry(sql: Sql, opts: { now?: number; dry?: boolean; part?: "history" | "forward" } = {}): Promise<FastRun> {
  const now = opts.now ?? Date.now();
  const dry = opts.dry === true;
  const part = opts.part === "forward" ? "forward" : "history";
  const key = FAST_KEYS[part];
  const kept = await kvGet<FastAnswer>(sql, key);
  if (kept) return { ok: true, part, dry, already: true, answer: kept, note: `${part} scored once at ${kept.scoredAt}; kept, not re-scored.${stepNote(kept.scored.cells, `scripts/stance-variants-results.mjs fast${part === "forward" ? "-forward" : ""}`)}` };
  const from = part === "history" ? 0 : FAST.forwardFrom;
  const before = part === "history" ? FAST.historyBefore : FAST.forwardLastT;
  if (part === "forward" && now < FAST.judgeOn && !dry) return { ok: true, part, dry, already: false, answer: null, note: `the forward record is judged once on or after ${iso(FAST.judgeOn).slice(0, 10)}; nothing scored` };
  const rows = await readStances(sql, from, Math.min(before, now));
  const units = unitsOf(rows, from, before);
  const events = new Set(units.map((u) => `${u.venue}|${u.event}`)).size;
  const minT = units.length ? units[0].known : now;
  const to = Math.min(now, before + FAST.entryWithinMs + FAST.exitWithinMs + 3_600_000);
  const { quotes, results } = await readQuotes(sql, units.map((u) => ({ venue: u.venue, id: u.outcome })), minT, to);
  const quotesOf = (v: string, o: string) => quotes.get(`${v}|${o}`) ?? [];
  if (dry) {
    const byVenue = units.reduce<Record<string, number>>((m, u) => ((m[u.venue] = (m[u.venue] ?? 0) + 1), m), {});
    const kalshi = units.filter((u) => u.venue === "kalshi");
    return { ok: true, part, dry, already: false, answer: null, note: `dry run: ${part} not scored; ${rows.length} yes/no stances, ${units.length} units (${Object.entries(byVenue).map(([v, n]) => `${v} ${n}`).join(", ") || "none"}) on ${events} events; ${tickCoverage(units, quotesOf)} units (kalshi ${tickCoverage(kalshi, quotesOf)}) have a two-sided tick within 60 minutes of T` };
  }
  const scored = scoreFast(units, quotesOf, (v, o) => results.get(`${v}|${o}`) ?? null, now, rows.length);
  const answer: FastAnswer = { registerId: FAST_IDS[part], scoredAt: iso(now), from: part === "forward" ? iso(from) : null, before: iso(before), model: MODEL, claimVersion: CLAIM_VERSION, scored };
  if (!(await kvOnce(sql, key, answer))) {
    const other = await kvGet<FastAnswer>(sql, key);
    return { ok: true, part, dry, already: true, answer: other, note: `${part} was scored by another call at the same moment; that answer is kept` };
  }
  return { ok: true, part, dry, already: false, answer, note: `${part} scored once now: ${scored.units} units, ${scored.cells.map((c) => `${c.cell} ${c.units}`).join(", ")}.${stepNote(answer.scored.cells, `scripts/stance-variants-results.mjs fast${part === "forward" ? "-forward" : ""}`)}` };
}
