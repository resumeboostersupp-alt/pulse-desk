import { createServerFn } from "@tanstack/react-start";
import type { ActionsLog } from "@/lib/actions-runs";

export type ActionsRunsView = { log: ActionsLog | null; headline: string; lines: Array<{ workflow: string; text: string; url: string | null; failed: boolean }>; /** jobs1: every failed run in the last 24 hours, any branch. */ failed24: Array<{ key: string; text: string; url: string | null }>; unavailable: string | null };

/** The GitHub jobs' last runs as the Watch job last stored them (kv "actions-runs"), for Sources › Data status. Store only. */
export const loadActionsRunsView = createServerFn({ method: "GET" }).handler(async (): Promise<ActionsRunsView> => {
  const { ACTIONS_RUNS_KEY, FAILED_WINDOW_MS, refreshLine, runLine } = await import("@/lib/actions-runs");
  const now = Date.now();
  try {
    const sql = await (await import("@/lib/db")).getSql();
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${ACTIONS_RUNS_KEY}`;
    const raw = (typeof row?.value === "string" ? JSON.parse(row.value) : (row?.value ?? null)) as ActionsLog | null;
    const log = raw && Array.isArray(raw.latest) && typeof raw.storedAt === "number" ? raw : null;
    const lines = (log?.latest ?? []).map((r) => ({ workflow: r.workflow, text: runLine(r, now), url: r.url, failed: r.conclusion === "failure" || r.conclusion === "timed_out" }));
    const failed24 = (log?.failed24 ?? []).filter((r) => now - r.at <= FAILED_WINDOW_MS).map((r) => ({ key: r.url ?? `${r.workflow}|${r.at}`, text: `${runLine(r, now)}${r.branch ? ` on ${r.branch}` : ""}`, url: r.url }));
    return { log, headline: refreshLine(log, now), lines, failed24, unavailable: null };
  } catch (error) {
    return { log: null, headline: "Market-hours refresh: the store could not be read just now.", lines: [], failed24: [], unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
