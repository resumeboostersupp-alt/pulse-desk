// The collector's tail run (jobs1; rules and reasons in tail.ts). Called by /api/jobs?mode=collector-tail from the
// Watch (collect.yml) and the clock (rt-clock.mjs) right after their nudge has returned.
import type { Sql } from "../db.ts";
import { TICK_MS } from "../function-limits.ts";
import { claimJob, finishJob } from "./job-runs.ts";
import { halfHourOf, skippedForTime, TAIL_JOB, TAIL_SOURCE, tailWindowOpen } from "./tail.ts";

export type TailReport = { ran: boolean; slot: string; asked: string[]; ok: boolean | null; ms: number; note: string };

/** How long the tail waits for a collector run still holding the lease (the nudge's own run, or one begun beside it). */
const WAIT_MS = 60_000;
/** The tail's own lease (run-lock.ts), so two callers in one half hour never both run it. */
export const TAIL_LOCK_KEY = "collector-tail-claim";

export async function runCollectorTail(sql: Sql, opts: { now?: number; force?: boolean; waitMs?: number } = {}): Promise<TailReport> {
  const started = opts.now ?? Date.now();
  const slot = halfHourOf(started);
  const base: TailReport = { ran: false, slot, asked: [], ok: null, ms: 0, note: "" };
  if (!opts.force && !tailWindowOpen(new Date(started))) return { ...base, note: "outside the tail's window (the first 13 minutes of each half hour)" };
  // The newest finished collector run of this half hour (not a tail, not a lane).
  const rows = await sql.query<{ note: string | null }>(
    `select note from collector_runs where at >= $1::timestamptz and note is not null and note <> 'started' and note like 'via %' and note not like 'via ${TAIL_SOURCE} of %' and note not like 'via lane %' order by id desc limit 1`,
    [slot],
  );
  if (!rows.length) return { ...base, note: "no collector run in this half hour yet" };
  const { collectorSteps } = await import("../ledger.server.ts");
  const names = Object.keys(collectorSteps(sql, {}).steps);
  const asked = skippedForTime(rows[0].note, names);
  if (!asked.length) return { ...base, note: "the half hour's collector run skipped no step for want of time" };
  const holder = `tail@${started}-${Math.floor(Math.random() * 1e6)}`;
  if (!(await claimJob(sql, { job: TAIL_JOB, slot, lane: "house", holder, leaseMs: TICK_MS + 60_000 }))) return { ...base, asked, note: "the tail already ran in this half hour" };
  // Never beside a collector run: wait (at most WAIT_MS) while one holds the collector's lease. The tail then holds a
  // lease of its own (TAIL_LOCK_KEY), not the collector's: the nudge's "last run started 25 minutes ago" rule reads the
  // collector's lease, and a tail starting at :12 must not hold the :37 collector off.
  const { RUN_LOCK_KEY, STALE_MINUTES, claimRun, finishRun } = await import("../run-lock.ts");
  const waitUntil = Date.now() + (opts.waitMs ?? WAIT_MS);
  const t0 = Date.now();
  let report: Awaited<ReturnType<typeof import("../ledger.server.ts").runCollector>> | null = null;
  for (;;) {
    const [held] = await sql.query<{ held: boolean }>(`select not (value ? 'doneAt') and at > now() - make_interval(mins => $2::int) as held from kv where key = $1`, [RUN_LOCK_KEY, STALE_MINUTES]).catch(() => [] as Array<{ held: boolean }>);
    if (!held?.held) break;
    if (Date.now() + 5_000 > waitUntil) break;
    await new Promise((r) => setTimeout(r, 5_000));
  }
  const free = !(await sql.query<{ held: boolean }>(`select not (value ? 'doneAt') and at > now() - make_interval(mins => $2::int) as held from kv where key = $1`, [RUN_LOCK_KEY, STALE_MINUTES]).catch(() => [] as Array<{ held: boolean }>))[0]?.held;
  if (free && (await claimRun(sql, { key: TAIL_LOCK_KEY, holder }))) {
    try {
      const { runCollector } = await import("../ledger.server.ts");
      const run = () => runCollector({ source: `${TAIL_SOURCE} of ${slot}: ran ${asked.join(", ")}`, only: (name) => asked.includes(name), deadline: started + TICK_MS - 5_000 });
      // ownerdec1: with the lanes on, the tail can run beside them, so its shared-host requests take the host lock too.
      const { readJobsMode } = await import("./run-lane.server.ts");
      const lanesOn = (await readJobsMode(sql).catch(() => null))?.lanes === true;
      report = lanesOn ? (await (await import("./host-lease.server.ts")).withHostLeases(sql, holder, started + TICK_MS, run)).value : await run();
    } finally {
      await finishRun(sql, holder, TAIL_LOCK_KEY).catch(() => undefined);
    }
  }
  const ms = Date.now() - t0;
  const note = report ? `ran ${asked.length} skipped step${asked.length > 1 ? "s" : ""}: ${asked.join(", ")}` : "a collector run held its lease for the whole wait (or another tail held the tail's); the next half hour's tail tries again";
  await finishJob(sql, { job: TAIL_JOB, slot, holder, status: report ? (report.ok ? "ok" : "failed") : "degraded", ms, note }).catch(() => undefined);
  await (await import("../net-meter.ts")).flushNetMeter(sql).catch(() => 0);
  return { ran: report != null, slot, asked, ok: report?.ok ?? null, ms, note };
}
