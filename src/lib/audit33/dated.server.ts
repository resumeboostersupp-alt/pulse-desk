// audit33, the store side of dated.ts: which answers are stored (by the name of their key only; no answer is opened) and the
// list the Data status page names. Written once a day by the health check; no outside request.
import type { Sql } from "../db.ts";
import type { Entry } from "../algo10/calendar.ts";
import { algo11Params } from "../algo11/params.ts";
import { SEQUENTIAL_LOOKS } from "../bp7/sequential-looks.ts";
import { DAYS_KEY, GRACE_DAYS, passedDays, READINGS, type Passed } from "./dated.ts";

const VIEW_KEYS: Readonly<Record<string, string>> = { "2026-12-12-bet-outside-view-history": "bet-view-grade-history", "2026-12-12-bet-outside-view-forward": "bet-view-grade-forward" };

/** The tests named today. A look counts as stored when a first reading of it, whole or in parts, is kept. */
export async function passedNow(sql: Sql, now: number, entries: readonly Entry[], open: (id: string) => boolean): Promise<Passed[]> {
  const prefix = algo11Params.keyPrefix;
  const rows = await sql<{ key: string }>`select key from kv where key like ${`${prefix}%`} or key = any(${Object.values(VIEW_KEYS)}::text[])`;
  const looks = new Set(rows.map((r) => r.key.replace(prefix, "").replace(/#[^:]*/, "")));
  return passedDays(entries, new Date(now).toISOString().slice(0, 10), open, (id) => SEQUENTIAL_LOOKS[id]?.length ?? 0, (id, look) => looks.has(`${id}:${look - 1}`) || looks.has(VIEW_KEYS[id] ?? "-"));
}

export async function keepPassedDays(sql: Sql, now: number, entries: readonly Entry[], open: (id: string) => boolean): Promise<Passed[]> {
  const passed = await passedNow(sql, now, entries, open);
  await sql`insert into kv (key, value, at) values (${DAYS_KEY}, ${JSON.stringify({ graceDays: GRACE_DAYS, passed })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return passed;
}

/** /api/jobs?mode=test-days: what somebody has to start, by day, and what was missed. */
export async function testDays(sql: Sql, now: number = Date.now(), register?: Entry[]) {
  const { verdictFor, verdictState } = await import("../test-ledger.ts");
  const entries = register ?? (JSON.parse((await import("../../../research/register.json?raw")).default as string) as { entries: Entry[] }).entries;
  const open = new Set<string>();
  for (const e of entries) if (verdictState((await verdictFor(e.id, entries)).verdict) === "open") open.add(e.id);
  const today = new Date(now).toISOString().slice(0, 10);
  const waiting = READINGS.filter((r) => !r.written).map((r) => ({ id: r.id, from: r.from, to: r.to ?? null, heldUntil: r.heldUntil ?? null, call: r.call, how: r.how, due: (r.heldUntil && r.heldUntil > r.from ? r.heldUntil : r.from) <= today }));
  return { ok: true, today, waiting, passed: await passedNow(sql, now, entries, (id) => open.has(id)) };
}
