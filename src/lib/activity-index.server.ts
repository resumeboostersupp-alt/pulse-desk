// Two weekly real-activity gauges for the Macro tab: Indeed Hiring Lab's job postings index and the Dallas Fed's
// Weekly Economic Index. Context only: nothing here feeds a forecast, a pick or a score on the site.
// Kept in kv under `activity-index:<section>`; see feed-store.server.ts for the refresh, retry and refusal rules.
// Requests: one CSV from raw.githubusercontent.com and one .xlsx from www.dallasfed.org, each at most every 12 hours
// (both update about weekly).

import { INDEED_URL, parseIndeed, parseWei, WEI_URL, type IndeedView, type IndexTrail } from "./outside/activity-feeds.ts";
import { runSections, type FeedDeps, type Getter, type Section } from "./feed-store.server.ts";

export const ACTIVITY_PREFIX = "activity-index";
const HOUR = 3600_000;

export const activitySections = {
  indeed: { id: "indeed", host: "raw.githubusercontent.com", freshMs: 12 * HOUR, read: async (get: Getter) => parseIndeed(await get.text(INDEED_URL)) } satisfies Section<IndeedView>,
  wei: {
    id: "dallas-wei",
    host: "www.dallasfed.org",
    freshMs: 12 * HOUR,
    read: async (get: Getter) => parseWei(await get.bytes(WEI_URL, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, */*")),
  } satisfies Section<IndexTrail>,
};

export type ActivityMeta = { readAt: string | null; note: string | null };
export type ActivityIndexView = { indeed: IndeedView | null; wei: IndexTrail | null; meta: { indeed: ActivityMeta; wei: ActivityMeta } };

export async function loadActivityIndex(now: number = Date.now(), deps: FeedDeps = {}): Promise<ActivityIndexView> {
  const s = await runSections(ACTIVITY_PREFIX, activitySections, now, deps);
  return {
    indeed: s.indeed.data,
    wei: s.wei.data,
    meta: { indeed: { readAt: s.indeed.readAt, note: s.indeed.note }, wei: { readAt: s.wei.readAt, note: s.wei.note } },
  };
}
