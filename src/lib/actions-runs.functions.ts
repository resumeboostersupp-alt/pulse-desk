import { createServerFn } from "@tanstack/react-start";
import type { ActionsLog } from "@/lib/actions-runs";

export type ActionsRunsView = { log: ActionsLog | null; headline: string; lines: Array<{ workflow: string; text: string; url: string | null; failed: boolean }>; unavailable: string | null };

/** The GitHub jobs' last runs as the Watch job last stored them (kv "actions-runs"), for Sources › Data status. Store only. */
export const loadActionsRunsView = createServerFn({ method: "GET" }).handler(async (): Promise<ActionsRunsView> => {
  const { ACTIONS_RUNS_KEY, refreshLine, runLine } = await import("@/lib/actions-runs");
  const now = Date.now();
  try {
    const sql = await (await import("@/lib/db")).getSql();
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${ACTIONS_RUNS_KEY}`;
    const raw = (typeof row?.value === "string" ? JSON.parse(row.value) : (row?.value ?? null)) as ActionsLog | null;
    const log = raw && Array.isArray(raw.latest) && typeof raw.storedAt === "number" ? raw : null;
    const lines = (log?.latest ?? []).map((r) => ({ workflow: r.workflow, text: runLine(r, now), url: r.url, failed: r.conclusion === "failure" || r.conclusion === "timed_out" }));
    return { log, headline: refreshLine(log, now), lines, unavailable: null };
  } catch (error) {
    return { log: null, headline: "Market-hours refresh: the store could not be read just now.", lines: [], unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
