// Apple's public feed of the top free iPhone apps in the US App Store (rss.marketingtools.apple.com, no key), for
// "#1 free app" questions: the top ten now and where each of the question's named apps stands in the top 50.
// Context only: the chart moves hour by hour, and the feed can lag the App Store's own chart page a little.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const FEED = "https://rss.marketingtools.apple.com/api/v2/us/apps/top-free/50/apps.json";
const PAGE = "https://apps.apple.com/us/charts/iphone/top-free-apps/36";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };

export type AppQuestion = { place: number };

/**
 * Whether a question settles on a place in the US App Store's top free apps chart. Strict: paid, grossing, Google
 * Play, iPad, Mac and other-country charts do not match, nor do questions about an app's downloads or ratings.
 */
export function matchAppQuestion(q: Pick<OutsideQuestion, "title" | "rules">): AppQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  const text = `${title} ${rules}`;
  const m = title.match(/(?:^|\s)(?:#\s?([123])|top|number one)\s+free\s+app\b|(?:^|\s)#\s?([123])\s+app\b.*\bfree\b/i);
  if (!m) return null;
  if (!/app store|apple|apps\.apple\.com/i.test(text)) return null;
  if (/\bpaid\b|grossing|google play|android|\bipad\b|\bmac\b|\bdownloads\b|\brating/i.test(title)) return null;
  if (/top paid|top grossing|google play/i.test(rules)) return null;
  // The US chart only: the question must name the US store, and one naming another country's store as well does not
  // match (the feed read here is the US one).
  if (!/\bUS\b|\bU\.S\./.test(text) && !/united states|apps\.apple\.com\/us\//i.test(text)) return null;
  if (/\b(uk|united kingdom|canada|japan|india|germany|france|australia|brazil|mexico|korea|china|spain|italy)\b|apps\.apple\.com\/(?!us\/)[a-z]{2}\//i.test(text)) return null;
  const place = Number(m[1] ?? m[2] ?? 1);
  return { place };
}

export type App = { rank: number; name: string; publisher: string; url: string };
export type Feed = { apps: App[]; updated: string };

/** The feed's apps, in chart order. */
export function parseFeed(body: unknown): Feed | null {
  const feed = (body as { feed?: { results?: unknown; updated?: unknown } } | null)?.feed;
  if (!feed || !Array.isArray(feed.results)) return null;
  const apps: App[] = [];
  for (const r of feed.results as Array<Record<string, unknown> | null>) {
    if (!r || typeof r.name !== "string") continue;
    apps.push({ rank: apps.length + 1, name: r.name, publisher: typeof r.artistName === "string" ? r.artistName : "", url: typeof r.url === "string" ? r.url : "" });
  }
  return apps.length ? { apps, updated: typeof feed.updated === "string" ? feed.updated : "" } : null;
}

const key = (s: string) => (s ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** An app's name without its store subtitle: "ChatGPT", "Claude" for "Claude by Anthropic", "Temu" for "Temu: Shop…". */
export function baseName(name: string): string {
  return key((name ?? "").split(/\s*[:–—|]\s*|\s+-\s+|\s+by\s+/i)[0]);
}

/**
 * The app an outcome label names: the same full name, else the same base name. A name that only starts with the label
 * ("TikTok Pro - Events" for "TikTok") is a different app and does not count.
 */
export function findApp(apps: App[], label: string): App | null {
  const k = key(label);
  if (!k) return null;
  for (const test of [(a: App) => key(a.name) === k, (a: App) => baseName(a.name) === k]) {
    const hits = apps.filter(test);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return null;
  }
  return null;
}

/** The read for a matched question. Pure. */
export function buildAppRead(question: OutsideQuestion, match: AppQuestion, feed: Feed, now: number): OutsideRead | null {
  if (feed.apps.length < 10) return null;
  const holder = feed.apps[match.place - 1];
  const named = (question.outcomes ?? [])
    .map((o) => o.label)
    .filter((l) => l && !/^(other|yes|no|app [a-z0-9])$/i.test(l.trim()))
    .slice(0, 8)
    .map((l) => {
      const a = findApp(feed.apps, l);
      return a ? `${l} #${a.rank}` : `${l} not in the top ${feed.apps.length}`;
    });
  const updated = Date.parse(feed.updated);
  return {
    id: "apple-top-free",
    source: "Apple App Store (top free apps feed)",
    url: PAGE,
    label: `#${match.place} free iPhone app in the US App Store now`,
    value: `${holder.name} (${holder.publisher})`,
    detail:
      `Top ten now: ${feed.apps.slice(0, 10).map((a) => `${a.rank}. ${a.name}`).join("; ")}.` +
      (named.length ? ` This question's apps: ${named.join("; ")}.` : "") +
      ` The chart moves through the day with downloads, so the order at the question's check time can differ; Apple's feed can also trail the store's own chart a little.`,
    asOf: new Date(Number.isFinite(updated) ? updated : now).toISOString(),
  };
}

// Every app question reads the same feed; it is kept for 10 minutes.
let CACHE: { at: number; feed: Feed } | null = null;
const CACHE_MS = 10 * 60_000;

export const appRanksReader: OutsideReader = async (question, now) => {
  try {
    const match = matchAppQuestion(question);
    if (!match) return [];
    let feed = CACHE && now - CACHE.at < CACHE_MS ? CACHE.feed : null;
    if (!feed) {
      const res = await politeFetch(FEED, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
      if (res.status !== 200) return [];
      const text = await res.text();
      if (!text.trim().startsWith("{")) return [];
      feed = parseFeed(JSON.parse(text));
      if (!feed) return [];
      CACHE = { at: now, feed };
    }
    const read = buildAppRead(question, match, feed, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default appRanksReader;
