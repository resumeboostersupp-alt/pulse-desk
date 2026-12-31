// The stored side of kpm156/reading.ts: its switch, and which open Kalshi listings have an outside chance. Asks nobody anything.
import type { Sql } from "@/lib/db";
import { CHANCE_SWITCH_KEY, chanceFill, type ChanceListing } from "@/lib/kpm156/reading";
import { readShut } from "@/lib/shut-markets.server";

export type Switch = { on: boolean; since: string | null };
const parsed = (v: unknown): unknown => (typeof v === "string" ? JSON.parse(v) : v);

/** Off when the row is absent or cannot be read. */
export async function readSwitch(sql: Sql, key: string): Promise<Switch> {
  try {
    const [row] = (await sql.query(`select value from kv where key = $1`, [key])) as Array<{ value: unknown }>;
    const v = parsed(row?.value) as { on?: unknown; since?: unknown } | null | undefined;
    return { on: v?.on === true, since: typeof v?.since === "string" ? v.since : null };
  } catch {
    return { on: false, since: null };
  }
}
export async function setSwitch(sql: Sql, key: string, on: boolean, now = Date.now()): Promise<Switch> {
  const was = await readSwitch(sql, key);
  const next: Switch = { on, since: on ? (was.on && was.since ? was.since : new Date(now).toISOString()) : null };
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(next)]);
  return next;
}

/** Open Kalshi listings with an outside chance and their newest read; [] while the switch is off. */
export async function chanceListings(sql: Sql, now = Date.now(), whatever = false): Promise<ChanceListing[]> {
  if (!whatever && !(await readSwitch(sql, CHANCE_SWITCH_KEY)).on) return [];
  const [{ liveKept }, { newestAll }] = await Promise.all([import("@/lib/bet-models/reference.server"), import("@/lib/bets-board.server")]);
  // kpm158: questions with our own coin chance want a fresh price too; none while its switch is off or its step fails.
  const coins = import("@/lib/kpm158/live.server").then((m) => m.coinKalshiIds(sql, now)).catch(() => [] as string[]);
  // kpm166: so do games with a bookmakers' line, before their start; none while that recording is off.
  const games = import("@/lib/kpm166/lines.server").then((m) => m.lineKalshiIds(sql, now)).catch(() => [] as string[]);
  // card2: one side of each game whose lines are about to be read; none while that switch is off.
  const soon = import("@/lib/card2/read.server").then((m) => m.onTimeKalshiIds(sql, now)).catch(() => [] as string[]);
  const [live, outside, newest, ours, lined, timed] = await Promise.all([
    liveKept(sql, now),
    sql.query(`select distinct p->>'outcomeId' as id from bet_outside o, jsonb_array_elements(o.read->'rows') r, jsonb_array_elements(r->'pairs') p where o.venue = 'kalshi' and o.read->>'state' = 'same' and r->>'relation' = 'same' limit 2000`) as unknown as Promise<Array<{ id: unknown }>>,
    newestAll(sql),
    coins,
    games,
    soon,
  ]);
  const kept = new Set((live?.refs ?? []).filter((r) => r.venue === "kalshi").map((r) => r.id));
  const ids = [...new Set([...kept, ...outside.map((r) => String(r.id)), ...ours, ...lined, ...timed])];
  if (!ids.length) return [];
  const rows = (await sql.query(`select id, seen_at from bets where venue = 'kalshi' and id = any($1::text[]) and (closes_at is null or closes_at > now())`, [ids])) as Array<{ id: unknown; seen_at: unknown }>;
  return rows.map((r) => {
    const id = String(r.id), stored = r.seen_at == null ? NaN : new Date(r.seen_at as string).getTime(), later = Date.parse(newest.get(`kalshi|${id}`)?.at ?? "");
    const at = Math.max(Number.isFinite(stored) ? stored : -Infinity, Number.isFinite(later) ? later : -Infinity);
    return { id, seenAt: Number.isFinite(at) ? new Date(at).toISOString() : null, kept: kept.has(id) };
  });
}

/** What fills the places left in the matched re-read's last request. Needs the reading plan's switch too, since its store keeps the answers. Never throws. */
export async function fillFor(sql: Sql, taken: ReadonlySet<string>, free: number, now = Date.now()): Promise<string[]> {
  if (free <= 0) return [];
  try {
    const { readPlanSwitch } = await import("@/lib/reading-plan.server");
    if (!(await readPlanSwitch(sql)).on) return [];
    const list = await chanceListings(sql, now);
    return list.length ? chanceFill(list, taken, await readShut(sql), free, now) : [];
  } catch {
    return [];
  }
}
