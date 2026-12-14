// One daily count for EVERY GNews request the site makes (sentiment4 a0, 2026-12-14). dataaudit4 saw 185 GNews asks in
// 24 hours on the free plan's 100 a day: the headline helper (gnews-news.ts) counted in each server instance's memory
// (90 a day per instance) and the bets event search (bet-media/search.server.ts) counted its own 60 a day apart. Both
// now take one request from the database quota "gnews" (ingest/quota.ts: 90 a day = the plan's 100 minus a margin of
// 10) before asking, so all instances and both callers share one count. Their own caps still apply under it.
import type { Sql } from "../db.ts";

export const GNEWS_QUOTA_ID = "gnews";
/** The free plan's stated limit (https://gnews.io/pricing, read 2026-12-02) and the margin kept under it. */
export const GNEWS_PLAN = Object.freeze({ perDay: 100, margin: 10 });

export type QuotaTake = (now: number) => Promise<boolean>;

/**
 * Takes one GNews request from the shared database count. True when the request may go out. With no database
 * configured (tests, a local run) it is true and the caller's own caps hold; a database that does not answer is also
 * true (takeQuota's documented rule: an outage never stops a reader that is within its own caps).
 */
export async function takeGnews(now: number, sql?: Sql): Promise<boolean> {
  if (!sql && (typeof process === "undefined" || !process.env?.DATABASE_URL)) return true;
  try {
    const q = await import("../ingest/quota.server.ts");
    const db = sql ?? (await (await import("../db.ts")).getSql());
    return (await q.takeQuota(db, GNEWS_QUOTA_ID, now)).ok;
  } catch {
    return true;
  }
}
