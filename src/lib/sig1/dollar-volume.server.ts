// sig1: stored median dollar volumes for many stocks at once (see dollar-volume.ts). Reads marketstack_eod (close x
// volume of the same row) and, for stocks it holds too few sessions of, the Screener's packs (universe_bars: the nightly
// scans' close x session volume). Store only; no outside host.
import type { Sql } from "../db.ts";
import { toMs } from "../marketstack.ts";
import { pickDollarVolume, type DvRow } from "./dollar-volume.ts";

export type StoredDv = { dv: number | null; source: "marketstack" | "pack" | null; stored: number };

/** For each symbol (closes_daily spelling), its median dollar volume over the sessions `days` (sorted, oldest first). */
export async function storedDollarVolumes(sql: Sql, symbols: readonly string[], days: readonly string[]): Promise<Map<string, StoredDv>> {
  const out = new Map<string, StoredDv>();
  if (!symbols.length || !days.length) return out;
  const first = days[0].slice(0, 10), last = days[days.length - 1].slice(0, 10);
  const back = new Map<string, string[]>();
  for (const s of symbols) {
    const k = toMs(s);
    const a = back.get(k);
    if (a) a.push(s); else back.set(k, [s]);
  }
  const ms = new Map<string, DvRow[]>();
  try {
    const rows = await sql<{ symbol: string; day: string; close: number | null; volume: number | null }>`
      select symbol, day::text as day, close, volume from marketstack_eod
      where symbol = any(${[...back.keys()]}::text[]) and day >= ${first}::date and day <= ${last}::date and volume is not null`;
    for (const r of rows) for (const s of back.get(String(r.symbol)) ?? []) {
      const a = ms.get(s);
      const row = { day: String(r.day), close: r.close == null ? null : Number(r.close), volume: r.volume == null ? null : Number(r.volume) };
      if (a) a.push(row); else ms.set(s, [row]);
    }
  } catch {
    /* no Marketstack store: the packs are tried for every stock */
  }
  const firstPass = new Map<string, StoredDv>();
  const lacking: string[] = [];
  for (const s of symbols) {
    const got = pickDollarVolume(ms.get(s) ?? [], [], days);
    firstPass.set(s, got);
    if (got.source !== "marketstack") lacking.push(s);
  }
  const packs = new Map<string, DvRow[]>();
  if (lacking.length) {
    try {
      const { readPacks } = await import("../screener-every.server.ts");
      for (let i = 0; i < lacking.length; i += 500) {
        const got = await readPacks(sql, lacking.slice(i, i + 500));
        for (const [s, p] of got) packs.set(s, p.pack.d.map((d, j) => ({ day: d, close: p.pack.c[j] ?? null, volume: p.pack.v[j] ?? null })));
      }
    } catch {
      /* no packs: those stocks keep what Marketstack gave */
    }
  }
  const lack = new Set(lacking);
  for (const s of symbols) out.set(s, lack.has(s) ? pickDollarVolume(ms.get(s) ?? [], packs.get(s) ?? [], days) : firstPass.get(s)!);
  return out;
}
