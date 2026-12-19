// learn1 stage 2: reads the survivorship check's totals (kv learn1-survivor) for Sources > Research. Reads no Tiingo
// table: the scorer (wl-survivor.server.ts) wrote totals only (no ticker, price, return series or chart).
import type { Sql } from "../db.ts";
import { SURVIVOR_KEY, type SurvivorView } from "./wl-survivor.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export async function readSurvivor(sql: Sql): Promise<SurvivorView | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SURVIVOR_KEY}`.catch(() => []);
  return row ? asJson<SurvivorView>(row.value) : null;
}
