import { createServerFn } from "@tanstack/react-start";
import { studyFloorOf } from "@/lib/volume";
import { plainUnavailable } from "./plain-unavailable.ts";

export type SpikeItem = { symbol: string; name: string; sector: string; cap: number; ret1: number; z: number; volumeRatio: number; closeAt: number; close: number; kinds: string[]; volume?: number; avgVolume?: number; /** The stock's move over the next stored session, once it exists. */ next?: { day: string; ret1: number } | null };
export type SpikesResult = {
  day: string | null;
  checked: number;
  rows: SpikeItem[];
  unavailable: string | null;
  /** The session before's list with each name's next-session move ("day 2"), from the stored scan. */
  previous?: { day: string; rows: SpikeItem[] } | null;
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
    const named = (row: Omit<SpikeItem, "name" | "sector" | "cap">): SpikeItem => ({ ...row, name: info.get(row.symbol)?.n ?? row.symbol, sector: info.get(row.symbol)?.sec ?? "", cap: info.get(row.symbol)?.cap ?? 0 });
    // Day 2: each listed stock's move over the next stored session, read from the scan (no outside request).
    const nextOf = async (day: string, symbols: string[]) => {
      if (!symbols.length) return new Map<string, { day: string; ret1: number }>();
      const rows = await sql<{ symbol: string; day: string; ret1: number }>`select distinct on (symbol) symbol, day::text as day, ret1 from screen_days where day > ${day}::date and symbol = any(${symbols}::text[]) and ret1 is not null order by symbol, day`;
      return new Map(rows.map((r) => [String(r.symbol), { day: String(r.day).slice(0, 10), ret1: Number(r.ret1) }]));
    };
    const latest = value.rows.map(named);
    const latestNext = await nextOf(value.day, latest.map((r) => r.symbol)).catch(() => new Map<string, { day: string; ret1: number }>());
    let previous: SpikesResult["previous"] = null;
    try {
      const { pickPreviousSpikeList } = await import("@/lib/volume");
      const kept = await sql<{ key: string; value: unknown }>`select key, value from kv where key in ('spikes-prev', 'spikes-history')`;
      const as = (v: unknown) => (v == null ? null : typeof v === "string" ? JSON.parse(v) : v);
      const prev = as(kept.find((r) => r.key === "spikes-prev")?.value) as { day: string; rows: Array<Omit<SpikeItem, "name" | "sector" | "cap">> } | null;
      const pick = pickPreviousSpikeList(value.day, prev, as(kept.find((r) => r.key === "spikes-history")?.value));
      if (pick) {
        const next = await nextOf(pick.day, pick.symbols);
        if (pick.source === "prev" && prev) {
          previous = { day: pick.day, rows: prev.rows.map((r) => ({ ...named(r), next: next.get(r.symbol) ?? null })) };
        } else {
          // The history keeps symbols and kinds only: the spike day's own move comes from the stored scan for that day.
          const own = await sql<{ symbol: string; ret1: number }>`select symbol, ret1 from screen_days where day = ${pick.day}::date and symbol = any(${pick.symbols}::text[]) and ret1 is not null`;
          const ret = new Map(own.map((r) => [String(r.symbol), Number(r.ret1)]));
          previous = {
            day: pick.day,
            rows: pick.symbols.filter((s) => ret.has(s)).map((s) => ({ ...named({ symbol: s, ret1: ret.get(s) as number, z: 0, volumeRatio: 0, closeAt: 0, close: 0, kinds: [] }), next: next.get(s) ?? null })),
          };
        }
      }
    } catch { /* the previous list is optional */ }
    return {
      day: value.day,
      checked: value.checked,
      rows: latest.map((r) => ({ ...r, next: latestNext.get(r.symbol) ?? null })),
      unavailable: null,
      scanned,
      studyFloor,
      previous,
    };
  } catch (error) {
    return { day: null, checked: 0, rows: [], unavailable: plainUnavailable(error, "The database did not answer.", "volume.functions.ts") };
  }
});
