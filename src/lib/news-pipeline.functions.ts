import { createServerFn } from "@tanstack/react-start";
import type { NewsStream } from "@/lib/news-pipeline";
import type { AssetNewsContext } from "@/lib/news-pipeline.server";
import type { EventTally } from "@/lib/news-events";

export type { NewsStream, StreamItem } from "@/lib/news-pipeline";
export type { AssetNewsContext } from "@/lib/news-pipeline.server";

/** Kept per server instance for two minutes; two visitors at once share one read. */
const KEEP_MS = 2 * 60_000;
let kept: { at: number; value: Promise<NewsStream> } | null = null;

/** The News tab's unified stream from the stored feeds, with the sources table. Null when the store could not be read. */
export const loadNewsStreamFn = createServerFn({ method: "GET" }).handler(async (): Promise<(NewsStream & { record: EventTally | null }) | null> => {
  try {
    const now = Date.now();
    if (!kept || now - kept.at >= KEEP_MS) {
      const value = import("@/lib/news-pipeline.server").then((m) => m.loadNewsStream(undefined, now));
      kept = { at: now, value };
      value.catch(() => {
        if (kept?.value === value) kept = null;
      });
    }
    const [stream, record] = await Promise.all([kept.value, import("@/lib/news-pipeline.server").then((m) => m.loadNewsEventsTally()).catch(() => null)]);
    return { ...stream, record };
  } catch {
    return null;
  }
});

/** One asset's stored news (stocks by ticker tag, coins by coin tag). Null when the store could not be read. */
export const loadAssetNewsFn = createServerFn({ method: "GET" })
  .validator((d: { symbol: string; kind: string }) => ({ symbol: String(d?.symbol ?? "").slice(0, 20), kind: String(d?.kind ?? "equity").slice(0, 10) }))
  .handler(async ({ data }): Promise<AssetNewsContext | null> => {
    try {
      return await (await import("@/lib/news-pipeline.server")).loadAssetNewsContext(data.symbol, data.kind);
    } catch {
      return null;
    }
  });
