import { createServerFn } from "@tanstack/react-start";
import type { TrackRecord } from "@/lib/ledger.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { TrackRecord, RecordRow } from "@/lib/ledger.server";

/** The record, or the reason there is none (a host with no database attached). */
export type RecordResult = { record: TrackRecord; unavailable: null } | { record: null; unavailable: string };

export const loadRecord = createServerFn({ method: "GET" }).handler(async (): Promise<RecordResult> => {
  try {
    const { trackRecord } = await import("@/lib/ledger.server");
    return { record: await trackRecord(), unavailable: null };
  } catch (error) {
    return { record: null, unavailable: plainUnavailable(error, "The database did not answer.", "ledger.functions.ts") };
  }
});

export type { PickTally } from "@/lib/pick-record";

/** How the crowd's pick and this site's have done on settled events, by events page. Empty when there is no database. */
export const loadPickRecord = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/pick-record").PickTally[]> => {
  try {
    const [{ getSql }, { pickRecord }] = await Promise.all([import("@/lib/db"), import("@/lib/pick-record")]);
    const sql = await getSql();
    // oneWinner is written by the collector from 2026-12-05 (audit C4); older rows have none and pickRecord works it out.
    const rows = await sql<{ grp: string | null; title: string | null; slot: string; label: string | null; crowd: number; ours: number | null; b: number | null; hit: boolean; one_winner: string | null }>`
      select detail->>'group' as grp, detail->>'title' as title, slot, detail->>'label' as label, quoted as crowd, (detail->>'ours')::float8 as ours, (detail->>'b')::float8 as b, hit, detail->>'oneWinner' as one_winner
      from estimates where kind = 'crowd' and hit is not null and detail->>'ours' is not null order by graded_at desc limit 20000`;
    return pickRecord(rows.filter((r) => r.grp && r.title && r.label).map((r) => ({ group: r.grp as string, title: r.title as string, slot: String(r.slot), label: r.label as string, crowd: Number(r.crowd), ours: r.ours == null ? null : Number(r.ours), b: r.b == null ? null : Number(r.b), hit: r.hit, oneWinner: r.one_winner === "true" ? true : r.one_winner === "false" ? false : null })));
  } catch {
    return [];
  }
});
