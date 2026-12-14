// The System section's server half (infra-b, 2026-12-14; lines in system-view.ts). Store reads only, the same ones
// /api/health?detail=1 makes for its database, network, marketstack and universe blocks; no outside request.
import type { Sql } from "./db.ts";
import { systemLines, type SystemLine } from "./system-view.ts";

async function storedDatabase(sql: Sql): Promise<{ at: string | null; level: string; items: Array<{ id: string; level: string; text: string }> } | null> {
  const [row] = await sql<{ items: unknown; at: string | null }>`select value->'items' as items, value->>'at' as at from kv where key = 'daily-health'`;
  const raw = typeof row?.items === "string" ? JSON.parse(row.items) : row?.items;
  if (!Array.isArray(raw)) return null;
  const items = raw.filter((i) => i && i.group === "database").map((i) => ({ id: String(i.id), level: String(i.level), text: String(i.text) }));
  return { at: row?.at ?? null, level: items.some((i) => i.level === "red") ? "red" : items.some((i) => i.level === "amber") ? "amber" : "green", items };
}

export type SystemView = { at: string; databaseAt: string | null; lines: SystemLine[] };

export async function systemView(sql: Sql): Promise<SystemView> {
  const [database, network, marketstack, universe] = await Promise.all([
    storedDatabase(sql).catch(() => null),
    import("./net-tally.server.ts").then((m) => m.networkBlock(sql)).catch(() => null),
    import("./marketstack.server.ts").then((m) => m.marketstackHealth(sql) as Promise<{ pace?: { text?: string }; updates?: string }>).catch(() => null),
    import("./universe-wide.server.ts").then((m) => m.universeHealth(sql) as Promise<{ text?: string }>).catch(() => null),
  ]);
  return { at: new Date().toISOString(), databaseAt: database?.at ?? null, lines: systemLines({ database, network, marketstack, universe }) };
}
