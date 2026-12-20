// Stuck, end to end (pipeline4, owner 2026-12-20). Pure. One list of everything whose newest copy is older than two of
// its expected cadences: each stored dataset (data-status/registry.ts, its age rule doubled) and each file built in the
// repo (repo-files.ts). Kept feeds already go late at twice their refresh time (feed-cadence.ts) and stay on their own
// Data status list. Data status shows the list first; /api/health carries it as its own block, red when anything is
// stuck, and outside "ok" and the status code (owner decision A1: the collector's own runs fail on any answer but 200,
// and it cannot mend a job that runs elsewhere).
import { judgeDataset, type Dataset, type DataState } from "../data-status/registry.ts";
import type { RepoJudged } from "./repo-files.ts";

export const STUCK_FACTOR = 2;

export type StuckItem = { kind: "dataset" | "file"; id: string; name: string; newest: string | null; text: string };

/** Whether a dataset is stuck: its newest row older than twice its age rule, judged now. Waiting rows (an owner switch off) and rules of "none" never are. */
export function datasetStuck(d: Dataset, state: DataState, newestAt: string | null, now: number): StuckItem | null {
  if (!newestAt || d.rule.kind === "none" || d.waiting || state === "waiting" || state === "empty" || state === "unread") return null;
  const j = judgeDataset({ ...d, waiting: undefined, waitsOn: undefined }, { newest: newestAt }, now);
  if (d.rule.kind === "hours" && j.ageHours != null && j.ageHours > STUCK_FACTOR * d.rule.hours) {
    return { kind: "dataset", id: d.id, name: d.name, newest: newestAt, text: `${d.name}: newest row ${Math.floor(j.ageHours)} h old, past twice its ${d.rule.hours} h limit.` };
  }
  if (d.rule.kind === "sessions" && j.lag != null && j.lag > STUCK_FACTOR * d.rule.sessions) {
    return { kind: "dataset", id: d.id, name: d.name, newest: newestAt, text: `${d.name}: newest row ${j.lag} sessions behind, past twice its ${d.rule.sessions}-session limit.` };
  }
  return null;
}

/** Every stuck dataset and file, datasets first, each list in its registry's order. */
export function stuckList(rows: ReadonlyArray<{ d: Dataset; state: DataState; newestAt: string | null }>, files: readonly RepoJudged[] | null | undefined, now: number): StuckItem[] {
  const out: StuckItem[] = [];
  for (const r of rows) {
    const s = datasetStuck(r.d, r.state, r.newestAt, now);
    if (s) out.push(s);
  }
  for (const f of files ?? []) if (f.state === "stuck") out.push({ kind: "file", id: f.id, name: f.name, newest: f.newest, text: f.text });
  return out;
}

export function stuckLevel(items: readonly StuckItem[]): "red" | "green" {
  return items.length ? "red" : "green";
}
