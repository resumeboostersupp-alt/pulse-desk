// audit20: the store half of halts-clear.ts, behind /api/collect?only=halts-clear (cron secret, database window only).
// dry (the default, and &dry=1) reads kv "halts-state" and the log of clears and prints the plan; &dry=0&since=<the
// pause's time to the minute> removes `paused` from the row only if it is still the pause the dry run printed
// (compare-and-set), and appends what was cleared to kv "halts-state:cleared". No outside request.
import type { Sql } from "@/lib/db";
import { HALTS_CLEARED_KEY, HALTS_STATE_KEY, haltsClearPlan, type HaltsClearPlan } from "./halts-clear.ts";

export type HaltsClearAnswer = { ok: boolean; dry: boolean; key: string; wrote: boolean; error?: string } & HaltsClearPlan;

export async function haltsClear(sql: Sql, opts: { dry: boolean; since: string | null; now?: number }): Promise<HaltsClearAnswer> {
  const rows = (await sql`select key, value from kv where key in (${HALTS_STATE_KEY}, ${HALTS_CLEARED_KEY})`) as unknown as Array<{ key: string; value: unknown }>;
  const state = rows.find((r) => r.key === HALTS_STATE_KEY)?.value ?? null;
  const log = rows.find((r) => r.key === HALTS_CLEARED_KEY)?.value ?? null;
  if (!opts.dry && !opts.since) return { ok: false, dry: false, key: HALTS_STATE_KEY, wrote: false, error: "a write names the pause it clears: &since=<the paused time the dry route prints, to the minute>", ...haltsClearPlan(state, log, null) };
  const plan = haltsClearPlan(state, log, opts.dry ? null : opts.since);
  if (opts.dry || !plan.mayClear || !plan.paused) return { ok: opts.dry || plan.mayClear, dry: opts.dry, key: HALTS_STATE_KEY, wrote: false, ...(opts.dry ? {} : { error: plan.why ?? undefined }), ...plan };
  const at = new Date(opts.now ?? Date.now()).toISOString();
  // Only the pause the plan read: a newer pause written since is left in place (the update matches nothing).
  const done = (await sql`update kv set value = (value - 'paused') || ${JSON.stringify({ lastNote: `pause of ${plan.paused.at.slice(0, 16)} cleared by hand at ${at.slice(0, 16)} (owner yes 2026-12-24)` })}::jsonb, at = now()
    where key = ${HALTS_STATE_KEY} and value->'paused'->>'at' = ${plan.paused.at} returning key`) as unknown as Array<{ key: string }>;
  if (!done.length) return { ok: false, dry: false, key: HALTS_STATE_KEY, wrote: false, error: "the pause changed between the read and the write; nothing was cleared", ...plan };
  const entry = { at, host: plan.host, paused: plan.paused, by: "halts-clear route (owner yes 2026-12-24)" };
  await sql`insert into kv (key, value, at) values (${HALTS_CLEARED_KEY}, ${JSON.stringify([entry])}::jsonb, now()) on conflict (key) do update set value = (case when jsonb_typeof(kv.value) = 'array' then kv.value else '[]'::jsonb end) || excluded.value, at = excluded.at`;
  return { ok: true, dry: false, key: HALTS_STATE_KEY, wrote: true, ...plan };
}
