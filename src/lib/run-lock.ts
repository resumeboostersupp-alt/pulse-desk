// One collector run at a time (audit 2026-12, H5). A lease in the kv table, taken and checked in ONE statement, the
// same pattern as the props-gate turn in ledger.server.ts, so two callers that arrive together cannot both start.
//
//   claimRun   takes the lease when no run holds it: the last run finished, or it started so long ago (past the host's
//              300 s limit plus a margin) that it was killed. With `dueMinutes`, also only when the last run STARTED at
//              least that long ago (the tick's "not run in the last 14 minutes"); a forced run passes 0.
//   finishRun  marks the lease done, so the next claim does not wait for it to go stale.
//
// kv row: key "collector-claim", value { holder, startedAt, doneAt? }, at = when the holding run started.
// Nothing is ever deleted: the one row is overwritten by each run that takes it.
import type { Sql } from "./db.ts";

export const RUN_LOCK_KEY = "collector-claim";
/** A run that has held the lease this long without finishing was stopped by the host (300 s) and is ignored. */
export const STALE_MINUTES = 7;

export type Claim = { key?: string; holder: string; dueMinutes?: number; staleMinutes?: number };

/** True when this caller now holds the lease and should run; false when another run holds it, or ran too recently. */
export async function claimRun(sql: Sql, claim: Claim): Promise<boolean> {
  const key = claim.key ?? RUN_LOCK_KEY;
  const stale = Math.max(1, Math.round(claim.staleMinutes ?? STALE_MINUTES));
  const due = Math.max(0, Math.round(claim.dueMinutes ?? 0));
  const rows = await sql.query<{ key: string }>(
    `insert into kv (key, value, at) values ($1, jsonb_build_object('holder', $2::text, 'startedAt', now()), now())
     on conflict (key) do update set value = excluded.value, at = excluded.at
     where (kv.value ? 'doneAt' or kv.at < now() - make_interval(mins => $3::int))
       and kv.at <= now() - make_interval(mins => $4::int)
     returning key`,
    [key, claim.holder, stale, due],
  );
  return rows.length > 0;
}

/** Marks the holder's run finished. Does nothing when another run has since taken the lease. */
export async function finishRun(sql: Sql, holder: string, key: string = RUN_LOCK_KEY): Promise<void> {
  await sql.query(`update kv set value = value || jsonb_build_object('doneAt', now()) where key = $1 and value->>'holder' = $2`, [key, holder]);
}

/** A holder name that is unique enough for one claim: where the run came from and when. */
export const holderName = (source: string, now: number = Date.now()) => `${source.replace(/[^a-z0-9 -]/gi, "").slice(0, 40)}@${now}-${Math.floor(Math.random() * 1e6)}`;
