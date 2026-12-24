// sig5 (brief item 1): the read-only check of the Picks month-end, for the integrator inside the window. Nothing is
// written or fetched. It answers: which month is next, when its reads may start and must end (the amended deadline,
// 2026-12-24-sig5-picks-first-session-deadline), whether a stage is under way and how far it got, whether a refusal
// pause would stop it, how many requests the month-end needs, the rule flags stored, and what the collector's own
// Picks notes said in its last runs (so a step that never runs, or always runs out of time, shows).
import type { Sql } from "../db.ts";
import { lastFullMonth } from "../buy-window.ts";
import { nextMonth } from "../model-portfolio.ts";
import { picksEngineResults } from "../picks-engine-results.ts";
import { writeDeadline } from "../picks.server.ts";
import { universe } from "../universe-data.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const REFUSAL_KEYS = ["picks-refusal", "model-portfolio-refusal", "exploder-forward-refusal"];
/** The stock Picks step's own notes (picks.server.ts stepPicks); the bets run's "picks:" notes are another step. */
const STOCK_PICKS_NOTE = /\bpicks(?: \d{4}-\d{2}| stops| paused| stopped| done| skipped|: history already holds|: the computed| skipped: out of time| failed)[^·]*/g;

/** Pure: the stock Picks notes in a collector run's joined note. */
export function picksNotes(note: string): string[] {
  return (note.match(STOCK_PICKS_NOTE) ?? []).map((x) => x.trim()).filter((x) => !/candidates|matched questions|ran recently/.test(x));
}

/** Pure: when month m's reads may start (the month flips at 00:00 UTC on the 1st) and must end. */
export function monthWindow(m: string): { opens: string; deadline: string; hours: number } {
  const opens = `${nextMonth(m)}-01T00:00:00.000Z`;
  const deadline = writeDeadline(m);
  return { opens, deadline, hours: Math.round(((Date.parse(deadline) - Date.parse(opens)) / 3_600_000) * 10) / 10 };
}

export async function picksReadiness(sql: Sql, now: Date = new Date()) {
  const kv = async <T,>(key: string): Promise<{ value: T; at: string } | null> => {
    const [r] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
    return r ? { value: asJson<T>(r.value), at: String(r.at) } : null;
  };
  const state = await kv<{ asOf?: string }>("picks-state");
  const stage = await kv<{ month: string; phase: string; cursor: number; read: number; failedChunks: number; daily?: string[]; dcursor?: number; deadline: string; note?: string }>("picks-stage");
  const skipped = await kv<Array<{ month: string; reason: string }>>("picks-skipped");
  const lastAct = state?.value?.asOf ?? picksEngineResults.statsUsedAt ?? picksEngineResults.lastLists.asOf;
  const due = lastFullMonth(now);
  const next = lastAct && due <= lastAct ? nextMonth(lastAct) : due;
  const refusals = [];
  for (const key of REFUSAL_KEYS) {
    const r = await kv<{ status?: number; at?: string }>(key);
    const at = r?.value?.at ? Date.parse(r.value.at) : NaN;
    if (Number.isFinite(at)) refusals.push({ key, status: r!.value.status ?? null, at: r!.value.at!, pausesUntil: new Date(at + 24 * 3_600_000).toISOString() });
  }
  const symbols = new Set(universe.markets.map((m) => m.s)).size;
  const flags = await sql<{ slot: string; n: number; graded: number }>`select slot, count(*)::int as n, count(graded_at)::int as graded from estimates where kind = 'rule-flag' group by slot order by slot`;
  const lists = await sql<{ slot: string; n: number }>`select slot, count(*)::int as n from estimates where kind = 'picks-list' group by slot order by slot`;
  const runs = await sql<{ at: string; note: string | null }>`select at::text as at, note from collector_runs where note is not null and note <> 'started' order by id desc limit 48`;
  const notes = runs.map((r) => ({ at: String(r.at), picks: picksNotes(String(r.note)) })).filter((r) => r.picks.length);
  const win = monthWindow(next);
  const blocking = refusals.filter((r) => Date.parse(r.pausesUntil) > Date.parse(win.opens));
  return {
    ok: true as const, registerId: "2026-12-02-picks-engine", readOnly: true,
    lastAct, nextMonth: next, window: win, firstLiveDue: !state,
    stage: stage ? { ...stage.value, daily: stage.value.daily?.length ?? 0, at: stage.at } : null,
    skipped: skipped?.value ?? [],
    refusals, refusalCoversWindowOpen: blocking.length > 0,
    requests: { monthly: Math.ceil(symbols / 20), symbols, daily: "one per BUY holding (20 at the first live month-end)" },
    ruleFlags: flags, picksLists: lists,
    collector: { runsRead: runs.length, withPicksNote: notes.length, notes: notes.slice(0, 12) },
    note: `Next month-end ${next}: reads from ${win.opens} to ${win.deadline} (${win.hours} h). ${flags.length ? `${flags.length} month(s) of rule flags stored` : "No rule flags stored yet"}; ${lists.length ? `${lists.length} month(s) of lists` : "no live lists yet"}. Read-only.`,
  };
}
