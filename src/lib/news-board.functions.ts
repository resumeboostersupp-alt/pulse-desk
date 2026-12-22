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
      // sentiment6: the keyless readers come from the collector's kept copy (no request from a page view); the keyed
      // searches keep their own allowance and are asked here. With no kept copy yet, every reader is asked, as before.
      const value = import("@/lib/news-board.server").then(async (m) => {
        const kept = await m.loadNewsBoardKept({ now, storeOnly: true }).catch(() => null);
        if (!kept?.data || !kept.readAt || now - Date.parse(kept.readAt) > m.NEWS_BOARD_STALE_MS) return m.loadNewsBoardData({ now });
        return m.mergeBoards(kept.data, await m.loadNewsBoardData({ now, only: "keyed" }));
      });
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
