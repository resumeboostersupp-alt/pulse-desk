// The Sentiment tab's news-signal card (sentiment4 stage d): mood indices by class and sector, the biggest mood and buzz
// movers, and each registered signal's test status. Reads sentiment3's stored daily records and kv only.
import type { Sql } from "@/lib/db";
import type { S3Day } from "../sentiment3-day.ts";
import { indicesOf, moversOf, signalsOf, SIGNALS_VERSION, type IndexRow, type Signal } from "./signals.ts";

export type SignalsBoard = {
  day: string;
  earlierDay: string | null;
  version: number;
  byClass: IndexRow[];
  bySector: IndexRow[];
  moodMovers: Array<Signal & { change: number; name: string }>;
  buzzMovers: Array<Signal & { name: string }>;
  tests: Awaited<ReturnType<typeof import("./events.server.ts").sentiment4Tests>>;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export async function signalsBoard(sql: Sql, cls: "e" | "c" | "f" | "x" = "e"): Promise<SignalsBoard | null> {
  const recs = await sql<{ detail: unknown }>`select detail from estimates where kind = 'sentiment3-day' and (detail->>'skipped') is null order by slot desc limit 31`;
  if (!recs.length) return null;
  const days = recs.map((r) => asJson<S3Day>(r.detail)).reverse();
  const latest = days[days.length - 1];
  const earlier = days.length > 5 ? days[days.length - 6] : days.length > 1 ? days[0] : null;
  const [{ universe }, { sentiment4Tests }] = await Promise.all([import("../universe-data.ts"), import("./events.server.ts")]);
  const meta = new Map(universe.markets.map((m) => [m.s.toUpperCase(), m]));
  const sig = signalsOf(latest, days.slice(0, -1));
  const ix = indicesOf(sig, (s) => meta.get(s)?.sec || null);
  const mine = sig.filter((s) => s.cls === cls);
  const mv = moversOf(mine, earlier);
  const name = (s: string) => meta.get(s)?.n ?? s;
  return {
    day: latest.day,
    earlierDay: earlier?.day ?? null,
    version: SIGNALS_VERSION,
    byClass: ix.byClass,
    bySector: cls === "e" ? ix.bySector.slice(0, 12) : [],
    moodMovers: mv.mood.map((m) => ({ ...m, name: name(m.symbol) })),
    buzzMovers: mv.buzz.map((m) => ({ ...m, name: name(m.symbol) })),
    tests: await sentiment4Tests(sql),
  };
}
