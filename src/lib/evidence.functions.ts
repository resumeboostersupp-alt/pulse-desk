import { createServerFn } from "@tanstack/react-start";
import type { EvidenceCount, EvidenceView } from "@/lib/evidence.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { EvidenceCount, EvidenceView, FamilyRow, BesideLine } from "@/lib/evidence.server";

/** "What the evidence says" for one stock: stored reads only (no outside host). */
export const loadEvidence = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => input)
  .handler(async ({ data }): Promise<{ view: EvidenceView | null; unavailable: string | null }> => {
    try {
      const [{ getSql }, { evidenceFor }] = await Promise.all([import("@/lib/db"), import("@/lib/evidence.server")]);
      return { view: await evidenceFor(await getSql(), String(data?.symbol ?? "")), unavailable: null };
    } catch (error) {
      return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "evidence.functions.ts") };
    }
  });

/** The family counts for a list of stocks (pick rows): one shared read for the lot. */
export const loadEvidenceCounts = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => input)
  .handler(async ({ data }): Promise<{ day: string | null; rows: EvidenceCount[] }> => {
    try {
      const [{ getSql }, { evidenceCounts }] = await Promise.all([import("@/lib/db"), import("@/lib/evidence.server")]);
      return await evidenceCounts(await getSql(), Array.isArray(data?.symbols) ? data.symbols.map(String) : []);
    } catch {
      return { day: null, rows: [] };
    }
  });

/** The stock's next stored earnings date (kv "catalysts-next"), for the earnings-week note on the market card's move line. One stored read. */
export const loadEarningsAhead = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => input)
  .handler(async ({ data }): Promise<{ earnings: { date: string; confirmed: boolean } | null }> => {
    try {
      const [{ getSql }, { earningsAhead }] = await Promise.all([import("@/lib/db"), import("@/lib/evidence.server")]);
      return { earnings: await earningsAhead(await getSql(), String(data?.symbol ?? "")) };
    } catch {
      return { earnings: null };
    }
  });
