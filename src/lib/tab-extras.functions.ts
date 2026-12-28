import { createServerFn } from "@tanstack/react-start";
import type { BoardItem, FuturesExtra, FxExtra } from "@/lib/tab-extras.server";

export type { ExtraRow, FuturesExtra, FxExtra } from "@/lib/tab-extras.server";

const items = (input: { items?: unknown }) => ({
  items: (Array.isArray(input?.items) ? input.items : []).slice(0, 80).map((x) => {
    const r = (x ?? {}) as Partial<BoardItem>;
    return { id: String(r.id ?? "").slice(0, 20), symbol: String(r.symbol ?? "").slice(0, 20), name: String(r.name ?? "").slice(0, 60), feed: String(r.feed ?? "").slice(0, 20) };
  }),
});

/** The Futures tab's extra section: changes, 52-week place and CFTC positioning per future, plus Treasury yields and the VIX. Null when it failed. */
export const loadFuturesExtraView = createServerFn({ method: "POST" })
  .validator(items)
  .handler(async ({ data }): Promise<FuturesExtra | null> => {
    try {
      return await (await import("@/lib/tab-extras.server")).loadFuturesExtra(data);
    } catch {
      return null;
    }
  });

/** The Currencies tab's extra section: changes, 52-week place, CFTC where it maps, policy rates and the gap per pair. Null when it failed. */
export const loadFxExtraView = createServerFn({ method: "POST" })
  .validator(items)
  .handler(async ({ data }): Promise<FxExtra | null> => {
    try {
      const [{ loadFxExtra }, shared] = await Promise.all([import("@/lib/tab-extras.server"), import("@/lib/src21/copies.server")]);
      const origin = await shared.pageOrigin();
      if (!origin) return await loadFxExtra(data);
      // src21-c: each pair's closes from one read every five minutes for all the servers, each with its own read time.
      const at = new Map<string, number>();
      return await loadFxExtra(data, {
        closesMany: async (feeds) => {
          const got = await shared.sharedFxCloses(feeds, origin);
          for (const [feed, t] of got.at) at.set(feed, t);
          return got.closes;
        },
        closesAt: (feed) => at.get(feed),
      });
    } catch {
      return null;
    }
  });
