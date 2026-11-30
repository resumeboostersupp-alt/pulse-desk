import { createServerFn } from "@tanstack/react-start";

export type SpikeItem = { symbol: string; name: string; sector: string; cap: number; ret1: number; z: number; volumeRatio: number; closeAt: number; close: number; kinds: string[] };
export type SpikesResult = { day: string | null; checked: number; rows: SpikeItem[]; unavailable: string | null };

export const loadSpikes = createServerFn({ method: "GET" }).handler(async (): Promise<SpikesResult> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { universe } = await import("@/lib/universe-data");
    const sql = await getSql();
    const stored = await sql<{ value: unknown }>`select value from kv where key = 'spikes'`;
    const raw = stored[0]?.value;
    if (!raw) return { day: null, checked: 0, rows: [], unavailable: null };
    const value = (typeof raw === "string" ? JSON.parse(raw) : raw) as { day: string; checked: number; rows: Array<Omit<SpikeItem, "name" | "sector" | "cap">> };
    const info = new Map(universe.markets.map((m) => [m.s, m]));
    return {
      day: value.day,
      checked: value.checked,
      rows: value.rows.map((row) => ({ ...row, name: info.get(row.symbol)?.n ?? row.symbol, sector: info.get(row.symbol)?.sec ?? "", cap: info.get(row.symbol)?.cap ?? 0 })),
      unavailable: null,
    };
  } catch (error) {
    return { day: null, checked: 0, rows: [], unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
