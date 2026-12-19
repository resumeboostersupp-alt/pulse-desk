// The clock's heartbeat on the site (rt2; the clock itself: scripts/rt-clock.mjs, rt-clock.yml). Each chain posts one
// beat per database window (POST /api/jobs?clock=beat, minutes 8 and 9 of each half hour); health reads the kv row.
// Pure apart from storeBeat and readClock (one kv row); tested in rt-clock-health.test.ts.
//
// Levels: green while some chain beat within 35 minutes (one window and its margin), amber past that or while one
// chain has been silent for over 65 minutes (the other restarts it within about 2 minutes, so a lasting silence means
// starts are failing), red when neither chain has beaten for 65 minutes: the clock has stopped and the collector is
// back to GitHub's own schedule.
import type { Sql } from "./db.ts";

export const CLOCK_KEY = "rt-clock";
const MIN = 60_000;
export const GREEN_MIN = 35;
export const RED_MIN = 65;

export type ClockBeat = { v: 1; chain: "a" | "b"; runId: string; startedAt: string; at: string; nudges: number; starts: Array<{ file: string; due: string; at: string }>; watch: { checks: number; restarted: string[] }; apiCalls: number };
export type ClockRow = { a?: ClockBeat; b?: ClockBeat };

const isIso = (s: unknown): s is string => typeof s === "string" && Number.isFinite(Date.parse(s));
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
const str = (v: unknown, max = 40) => String(v ?? "").replace(/[^\w:.\-]/g, "").slice(0, max);

/** The POST body checked (at most 20 starts kept, every string trimmed to its shape); null when it is not a beat. */
export function cleanBeat(json: unknown, nowMs: number): ClockBeat | null {
  const b = json as Partial<ClockBeat> | null;
  if (!b || typeof b !== "object" || b.v !== 1 || (b.chain !== "a" && b.chain !== "b") || !isIso(b.at) || !isIso(b.startedAt)) return null;
  if (Math.abs(Date.parse(b.at) - nowMs) > 10 * MIN) return null;
  const starts = (Array.isArray(b.starts) ? b.starts : []).slice(-20).map((s) => ({ file: str(s?.file, 60), due: str(s?.due), at: str(s?.at) }));
  const restarted = (Array.isArray(b.watch?.restarted) ? b.watch!.restarted : []).slice(-20).map((x) => str(x));
  return { v: 1, chain: b.chain, runId: str(b.runId, 20), startedAt: b.startedAt, at: b.at, nudges: n(b.nudges), starts, watch: { checks: n(b.watch?.checks), restarted }, apiCalls: n(b.apiCalls) };
}

export type ClockHealth = { level: "green" | "amber" | "red"; text: string; chains: Record<"a" | "b", { ageMin: number | null; runId: string | null; runMin: number | null; nudges: number; starts: number }> };

export function clockHealth(row: ClockRow | null | undefined, nowMs: number): ClockHealth {
  const one = (c: "a" | "b") => {
    const b = row?.[c];
    return { ageMin: b ? Math.max(0, Math.round((nowMs - Date.parse(b.at)) / MIN)) : null, runId: b?.runId ?? null, runMin: b ? Math.round((Date.parse(b.at) - Date.parse(b.startedAt)) / MIN) : null, nudges: b?.nudges ?? 0, starts: b?.starts.length ?? 0 };
  };
  const chains = { a: one("a"), b: one("b") };
  const ages = [chains.a.ageMin, chains.b.ageMin].filter((x): x is number => x != null);
  if (!ages.length) return { level: "amber", text: "The clock (two GitHub jobs that start the collector and the half-hourly jobs on time) has not reported yet.", chains };
  const best = Math.min(...ages);
  const said = (c: "a" | "b") => (chains[c].ageMin == null ? `chain ${c} never reported` : `chain ${c} ${chains[c].ageMin} min ago`);
  const words = `${said("a")}, ${said("b")}`;
  if (best > RED_MIN) return { level: "red", text: `The clock has stopped: no heartbeat for ${best} minutes (${words}); the collector is back to GitHub's own schedule.`, chains };
  if (best > GREEN_MIN) return { level: "amber", text: `The clock missed a window: newest heartbeat ${best} minutes ago (${words}).`, chains };
  const silent = (["a", "b"] as const).filter((c) => chains[c].ageMin == null || chains[c].ageMin! > RED_MIN);
  if (silent.length) return { level: "amber", text: `One clock chain is silent (${words}); the other keeps time and restarts it.`, chains };
  return { level: "green", text: `The clock keeps time: ${words}.`, chains };
}

/** One row, one chain's beat replaced in place (jsonb_set), so the two chains never overwrite each other. */
export async function storeBeat(sql: Sql, beat: ClockBeat): Promise<void> {
  const v = JSON.stringify(beat);
  await sql`insert into kv (key, value, at) values (${CLOCK_KEY}, jsonb_build_object(${beat.chain}::text, ${v}::jsonb), now()) on conflict (key) do update set value = jsonb_set(coalesce(kv.value, '{}'::jsonb), array[${beat.chain}::text], ${v}::jsonb, true), at = now()`;
}

export async function readClock(sql: Sql): Promise<ClockRow | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${CLOCK_KEY}`;
  return row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as ClockRow) : null;
}
