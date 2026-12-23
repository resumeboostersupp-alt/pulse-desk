import { createServerFn } from "@tanstack/react-start";
import type { S3View } from "@/lib/sentiment3";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { S3View, S3Item } from "@/lib/sentiment3";

/** "What people are saying" for one market page: stored reads only (no outside host). */
export const loadSentiment3 = createServerFn({ method: "POST" })
  .validator((input: { symbol: string; kind: string; name?: string | null }) => input)
  .handler(async ({ data }): Promise<{ view: S3View | null; unavailable: string | null }> => {
    try {
      const kind = String(data?.kind ?? "");
      if (kind !== "equity" && kind !== "crypto" && kind !== "futures" && kind !== "fx") return { view: null, unavailable: null };
      const [{ getSql }, { sentiment3For }] = await Promise.all([import("@/lib/db"), import("@/lib/sentiment3.server")]);
      return { view: await sentiment3For(await getSql(), { symbol: String(data?.symbol ?? ""), kind, name: data?.name ?? null, reader: "rules-v4" }), unavailable: null };
    } catch (error) {
      return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "sentiment3.functions.ts") };
    }
  });

export type { S3BoardView } from "@/lib/sentiment3-day.server";

/** The Sentiment boards and the Today summary: the newest daily record (store only). */
export const loadSentiment3Board = createServerFn({ method: "GET" }).handler(async (): Promise<{ board: import("@/lib/sentiment3-day.server").S3BoardView | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { loadSentimentBoard }] = await Promise.all([import("@/lib/db"), import("@/lib/sentiment3-day.server")]);
    return { board: await loadSentimentBoard(await getSql()), unavailable: null };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "sentiment3.functions.ts") };
  }
});
