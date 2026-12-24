// audit17: the weather forward record's hand clear (owner yes 2026-12-24), behind /api/collect?only=weather-forward-clear
// (cron secret, database window only). dry (the default, and &dry=1) reads the kv row and prints the plan; &dry=0 writes
// it: the row keeps only the keys the plan keeps, and what was cleared is appended to kv
// "weather-forward-refusals:cleared" (who cleared what, when), so the hold's history is not lost. No outside request.
import type { Sql } from "@/lib/db";
import { clearPlan, WEATHER_FORWARD_KEY, type ClearPlan } from "./weather-forward-clear.ts";

export const CLEARED_LOG_KEY = `${WEATHER_FORWARD_KEY}:cleared`;

export type ClearAnswer = { ok: boolean; dry: boolean; key: string; storedAt: string | null; wrote: boolean; error?: string } & Partial<ClearPlan>;

export async function weatherForwardClear(sql: Sql, opts: { dry: boolean; host: string | null; now?: number }): Promise<ClearAnswer> {
  const [row] = (await sql`select value, at from kv where key = ${WEATHER_FORWARD_KEY}`) as unknown as Array<{ value: unknown; at: string | Date | null }>;
  const storedAt = row?.at == null ? null : new Date(row.at as string).toISOString();
  const plan = clearPlan(row?.value ?? null, opts.host);
  if ("error" in plan) return { ok: false, dry: opts.dry, key: WEATHER_FORWARD_KEY, storedAt, wrote: false, error: plan.error };
  if (opts.dry || !plan.clear.length) return { ok: true, dry: opts.dry, key: WEATHER_FORWARD_KEY, storedAt, wrote: false, ...plan };
  const at = new Date(opts.now ?? Date.now()).toISOString();
  const entry = { at, cleared: plan.clear.map((h) => ({ host: h.host, held: h.raw })), by: "weather-forward-clear route (owner yes 2026-12-24)" };
  await sql`insert into kv (key, value, at) values (${WEATHER_FORWARD_KEY}, ${JSON.stringify(plan.after)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  await sql`insert into kv (key, value, at) values (${CLEARED_LOG_KEY}, ${JSON.stringify([entry])}::jsonb, now()) on conflict (key) do update set value = (case when jsonb_typeof(kv.value) = 'array' then kv.value else '[]'::jsonb end) || excluded.value, at = excluded.at`;
  return { ok: true, dry: false, key: WEATHER_FORWARD_KEY, storedAt, wrote: true, ...plan };
}
