import { createServerFn } from "@tanstack/react-start";
import type { MediaRead } from "@/lib/bet-media/read";

export type Failed = { failed: string };

/** Kept per server instance for five minutes: the stored headlines the matcher reads. */
let kept: { at: number; value: Promise<import("@/lib/bet-media/read").Article[]> } | null = null;

/**
 * "What the media is saying" about one question, for its own page: the same matcher and quality rules as the event
 * cards, over the headlines the site already stores. Reads the database only; it never asks a news host on a page view
 * (this replaced the question page's live news search on 2026-12-08).
 */
export const loadBetReading = createServerFn({ method: "POST" })
  .validator((input: { venue: string; key: string }) => input)
  .handler(async ({ data }): Promise<MediaRead | Failed | null> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { betDetail } = await import("@/lib/bet-detail.server");
      const { storedArticles } = await import("@/lib/bet-media/media.server");
      const { readMedia } = await import("@/lib/bet-media/read");
      const { subjectOf } = await import("@/lib/bets-board");
      const sql = await getSql();
      const detail = await betDetail(sql, String(data?.venue ?? ""), String(data?.key ?? ""));
      if (!detail) return null;
      const now = Date.now();
      if (!kept || now - kept.at > 5 * 60_000) {
        const value = storedArticles(sql, now);
        kept = { at: now, value };
        value.catch(() => {
          if (kept?.value === value) kept = null;
        });
      }
      const outcomes = detail.outcomes.slice(0, 30).map((o, i) => ({ id: String(i), label: o.outcome }));
      return readMedia({ title: detail.title, subject: subjectOf(detail.category, detail.title), closesAt: detail.closesAt, outcomes }, await kept.value, now, outcomes.slice(0, 3));
    } catch {
      return { failed: "The stored coverage could not be read just now." };
    }
  });
