import { createServerFn } from "@tanstack/react-start";
import { studyFloorOf } from "@/lib/volume";

export type SpikeItem = { symbol: string; name: string; sector: string; cap: number; ret1: number; z: number; volumeRatio: number; closeAt: number; close: number; kinds: string[] };
export type SpikesResult = {
  day: string | null;
  checked: number;
  rows: SpikeItem[];
  unavailable: string | null;
  /** How many stocks the scan covers today. null when the list was not read. */
  scanned?: number | null;
  /** The market value ($ millions) of the smallest of the 400 largest stocks on today's list: the size the history rates were scored on (scripts/backtest-volume.mjs). */
  studyFloor?: number | null;
};


export const loadSpikes = createServerFn({ method: "GET" }).handler(async (): Promise<SpikesResult> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { universe } = await import("@/lib/universe-data");
    const sql = await getSql();
    const stored = await sql<{ value: unknown }>`select value from kv where key = 'spikes'`;
    const raw = stored[0]?.value;
    const scanned = universe.markets.length;
    const studyFloor = studyFloorOf(universe.markets.map((m) => m.cap));
    if (!raw) return { day: null, checked: 0, rows: [], unavailable: null, scanned, studyFloor };
    const value = (typeof raw === "string" ? JSON.parse(raw) : raw) as { day: string; checked: number; rows: Array<Omit<SpikeItem, "name" | "sector" | "cap">> };
    const info = new Map(universe.markets.map((m) => [m.s, m]));
    return {
      day: value.day,
      checked: value.checked,
      rows: value.rows.map((row) => ({ ...row, name: info.get(row.symbol)?.n ?? row.symbol, sector: info.get(row.symbol)?.sec ?? "", cap: info.get(row.symbol)?.cap ?? 0 })),
      unavailable: null,
      scanned,
      studyFloor,
    };
  } catch (error) {
    return { day: null, checked: 0, rows: [], unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
