// pipeline13 (brief item 4; owner: "We must ensure no staleness"): the Crypto tab's mood block (alternative.me's Fear
// and Greed Index and bitbo.io's US bitcoin fund flows) from kept copies the collector writes, like the Macro sections
// (tabs30). Before, a page view asked both hosts itself and kept the answer half an hour in one server's memory: a
// quiet night left nothing kept, every new server instance asked again, and neither copy was judged by feed-cadence.
// Now the warm job "crypto mood" (feeds lane, each collector run) reads each when due; a page view reads kv only and
// asks no source, and a copy past its time says when it was read.
import { loadFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { FNG_API, FNG_PAGE, parseFng, type FngDay } from "./outside/crypto-sentiment.ts";
import { FLOWS_URL, parseFlows, type FlowDay } from "./outside/etf-flows.ts";
import type { CryptoMood } from "./macro-extra.server.ts";

export const MOOD_FNG_KEY = "feed:crypto-mood-fng";
export const MOOD_FLOWS_KEY = "feed:crypto-mood-flows";
const HOUR = 3600_000;
/** alternative.me publishes one value a day (00:00 UTC) and fund flows come after the US close: read hourly. */
export const MOOD_EVERY_MS = HOUR;

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

const fngFeed = (deps: FeedDeps): Promise<FeedView<FngDay[]>> =>
  loadFeed<FngDay[]>({ key: MOOD_FNG_KEY, source: "alternative.me", refreshMs: MOOD_EVERY_MS, read: async (get) => { const d = parseFng(await get(FNG_API)).slice(0, 31); return d.length ? d : null; } }, deps);
const flowsFeed = (deps: FeedDeps): Promise<FeedView<FlowDay[]>> =>
  loadFeed<FlowDay[]>({ key: MOOD_FLOWS_KEY, source: "bitbo.io", refreshMs: MOOD_EVERY_MS, read: async (get) => { const html = await get(FLOWS_URL, { as: "text" }); const d = typeof html === "string" ? parseFlows(html).slice(0, 10) : []; return d.length ? d : null; } }, deps);

export type MoodMeta = { readAt: string | null; everyMs: number; note: string | null };
export type KeptCryptoMood = CryptoMood & { meta: { fng: MoodMeta; flows: MoodMeta } };

function shape(now: number, fngV: FeedView<FngDay[]>, flowsV: FeedView<FlowDay[]>): KeptCryptoMood {
  const days = (fngV.data ?? []).filter((d) => finite(d.value) && finite(d.time)).slice(0, 31);
  const flowDays = (flowsV.data ?? []).filter((d) => finite(d.total)).slice(0, 10);
  const funds = [...new Set(flowDays.flatMap((d) => Object.keys(d.byFund)))];
  const meta = (v: FeedView<unknown>): MoodMeta => ({ readAt: v.readAt, everyMs: v.everyMs ?? MOOD_EVERY_MS, note: v.note });
  return {
    at: new Date(now).toISOString(),
    fng: days.length ? { page: FNG_PAGE, days } : null,
    flows: flowDays.length ? { page: FLOWS_URL, funds, days: flowDays } : null,
    meta: { fng: meta(fngV), flows: meta(flowsV) },
  };
}

/** The page's read: kept copies only, no outside request. */
export async function loadCryptoMoodKept(now: number = Date.now(), deps: Omit<FeedDeps, "storeOnly" | "now"> = {}): Promise<KeptCryptoMood> {
  const d: FeedDeps = { ...deps, now, storeOnly: true };
  const [a, b] = await Promise.all([fngFeed(d), flowsFeed(d)]);
  return shape(now, a, b);
}

/** The collector's warm job: each copy past its time asks its host once (pause and retry rules of feed-cache). One line for the run log. */
export async function collectCryptoMood(deps: FeedDeps = {}): Promise<string> {
  const [a, b] = await Promise.all([fngFeed(deps), flowsFeed(deps)]);
  const one = (name: string, v: FeedView<unknown>) => `${name} ${v.readAt ? `read ${v.readAt.slice(0, 16)}Z` : "never read"}${v.note ? ` (${v.note})` : ""}`;
  return `crypto mood: ${one("fear and greed", a)}; ${one("fund flows", b)}`;
}
