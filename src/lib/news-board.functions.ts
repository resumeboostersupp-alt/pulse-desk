import { createServerFn } from "@tanstack/react-start";
import type { NewsBoard } from "@/lib/news-board.server";

export type { NewsBoard, NewsItem, SourceStatus, Topic } from "@/lib/news-board.server";

/** Kept per server instance for ten minutes; two visitors at once share one read. */
const KEEP_MS = 10 * 60_000;
let kept: { at: number; value: Promise<NewsBoard> } | null = null;

/** The News tab's headlines from every reader the site has, grouped by topic. Null when it could not be read. */
export const loadNewsBoard = createServerFn({ method: "GET" }).handler(async (): Promise<NewsBoard | null> => {
  try {
    const now = Date.now();
    if (!kept || now - kept.at >= KEEP_MS) {
      const value = import("@/lib/news-board.server").then((m) => m.loadNewsBoardData({ now }));
      kept = { at: now, value };
      value.catch(() => {
        if (kept?.value === value) kept = null;
      });
    }
    return await kept.value;
  } catch {
    return null;
  }
});
