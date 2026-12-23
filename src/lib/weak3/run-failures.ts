// weak3 (W5, 2026-12-23): the collector runs of the last two days that failed for a NEW reason (not a standing
// refusal), each with its step and note, for the cron-secret route /api/jobs?runs=failures. The Watch job turned red 8
// times on 2026-12-23 on "1 step failed in its last run for a new reason: crowd. The Record tab shows the notes.", and
// no read-only route said what the note was: only the family-locked Record page shows it. Pure fold; the read is in
// run-failures.server.ts.
import { splitFailures } from "../collector-budget.ts";

export type RunRow = { at: string; ok: boolean | null; note: string | null };
export type RunFailure = { at: string; step: string; note: string };

/** Each run stored not ok, split into its new failures (standing refusals left out), newest first. */
export function freshFailures(rows: readonly RunRow[]): { runs: number; notOk: number; failures: RunFailure[]; byStep: Record<string, number> } {
  const failures: RunFailure[] = [];
  let notOk = 0;
  for (const r of rows) {
    if (r.ok !== false || !r.note) continue;
    notOk++;
    for (const f of splitFailures(r.note).fresh) failures.push({ at: r.at, step: f.step, note: f.note.slice(0, 200) });
  }
  failures.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const byStep: Record<string, number> = {};
  for (const f of failures) byStep[f.step] = (byStep[f.step] ?? 0) + 1;
  return { runs: rows.length, notOk, failures: failures.slice(0, 60), byStep };
}

export const RUN_FAILURES_SQL = "select at::text as at, ok, note from collector_runs where at > now() - interval '48 hours' and note <> 'started' order by id desc limit 400";
