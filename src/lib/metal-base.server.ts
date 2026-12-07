// Collector step "metal base" and the live snapshot's read of it (metal-base.ts says what the base is and why).
import type { Sql } from "./db.ts";
import { closesFromTicks, inMetalBreak, mergeBases, METAL_BASE_KEY, METAL_SYMBOL, nyDayOf, type MetalBases } from "./metal-base.ts";

type Latest = (symbols: string[]) => Promise<{ status: number | null; ticks: Array<{ feedId: number; price: number; asOf: number }>; error: string | null }>;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readBases(sql: Sql): Promise<MetalBases | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${METAL_BASE_KEY}`;
  return row ? asJson<MetalBases>(row.value) : null;
}

/** One pass: during the 17:00-18:00 ET break, read Pyth's frozen close once a day and keep it. */
export async function collectMetalBase(sql: Sql, opts: { now?: number; latest?: Latest } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  if (!inMetalBreak(now)) return "metal base waits for the 17:00-18:00 ET break";
  const kept = await readBases(sql).catch(() => null);
  const day = nyDayOf(now);
  if (Object.keys(METAL_SYMBOL).every((id) => kept?.[id]?.day === day)) return `metal base kept for ${day}`;
  const latest: Latest = opts.latest ?? (async (symbols) => {
    const { pythKeySet, pythLatest } = await import("./pyth.server.ts");
    return pythKeySet() ? pythLatest(symbols) : { status: null, ticks: [], error: "no key" };
  });
  const got = await latest(Object.values(METAL_SYMBOL));
  if (got.error === "no key") return "metal base off (the Pyth Pro key is not set)";
  const closes = closesFromTicks(got.ticks, now);
  if (!closes.length) return `metal base: no close in Pyth's answer (status ${got.status ?? "none"})`;
  await sql`insert into kv (key, value, at) values (${METAL_BASE_KEY}, ${JSON.stringify(mergeBases(kept, closes))}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `metal base stored for ${day}: ${closes.map((c) => `${c.id} ${c.base}`).join(", ")}`;
}

let memo: { at: number; bases: MetalBases | null } | null = null;
/** The kept bases for the live snapshot, read from kv at most every five minutes per server instance. */
export async function metalBasesForSnapshot(sql: Sql, now = Date.now()): Promise<MetalBases | null> {
  if (memo && now - memo.at < 5 * 60_000) return memo.bases;
  const bases = await readBases(sql).catch(() => null);
  memo = { at: now, bases };
  return bases;
}
