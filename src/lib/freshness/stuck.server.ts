// The stuck list from what is stored (pipeline4; pure judging in stuck.ts): the data-status step's newest row per
// dataset (data_status, written about hourly) and the nightly repo-file check (kv "repo-files:v1").
import { DATASETS } from "../data-status/registry.ts";
import { stuckLevel, stuckList, type StuckItem } from "./stuck.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type StuckBlock = { level: "red" | "green"; items: StuckItem[]; filesCheckedAt: string | null };

export async function stuckBlock(sql: Sql, now: number = Date.now()): Promise<StuckBlock> {
  const [{ loadDataStatus }, { loadRepoFiles }] = await Promise.all([import("../data-status/run.server.ts"), import("./repo-files.server.ts")]);
  const stored = await loadDataStatus(sql).catch(() => ({ rows: [] as Array<{ id: string; state: string; newestAt: string | null }> }));
  const byId = new Map(stored.rows.map((r) => [r.id, r]));
  const rows = DATASETS.flatMap((d) => {
    const r = byId.get(d.id);
    return r ? [{ d, state: r.state as never, newestAt: r.newestAt ?? null }] : [];
  });
  const files = await loadRepoFiles(sql).catch(() => null);
  const items = stuckList(rows, files?.files ?? null, now);
  return { level: stuckLevel(items), items, filesCheckedAt: files?.at ?? null };
}
