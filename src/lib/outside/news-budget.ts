// The allowance a keyed news search may spend, shared by the three keyed headline helpers (guardian-news.ts,
// nyt-news.ts, gnews-news.ts). Each provider's free tier caps calls a day and a pace; this keeps every provider well
// under both, keeps each query's answer in memory, and stops asking a provider for good once it refuses (401 or 403)
// until the server restarts. A 429 is a rate limit: it is waited out, an hour and then doubling to a day (weak48). Nothing here sees a key: the gate is told only a provider's name and a query.
import type { MediaItem } from "../bet-media.ts";
import { waitFor } from "../ingest/stored-pauses.ts";

export type GateRules = {
  /** Calls this site allows itself per UTC day: below the provider's own daily cap. */
  perDay: number;
  /** Least time between two calls, from the provider's per-second or per-minute pace. */
  minGapMs: number;
  /** How long one query's answer is kept. */
  cacheMs: number;
};

export type Gate = {
  /** The kept answer for this query, when it is still fresh. */
  cached(query: string, now: number): MediaItem[] | null;
  /** Whether a call may go out now: not refused, under the day's allowance and past the pace gap. Counts the call when it may. */
  take(now: number): boolean;
  /** A response status: a refusal turns the provider off for the life of the process, a rate limit for a while. */
  note(status: number, now?: number): void;
  keep(query: string, now: number, items: MediaItem[]): void;
  /** For tests and a status line. */
  state(now?: number): { off: boolean; used: number; day: string; /** The status that turned it off, while it is off. */ refused: number | null };
};

const MAX_KEPT = 500;

export function makeGate(rules: GateRules): Gate {
  let refused: number | null = null;
  let until = 0;
  let limits = 0;
  const isOff = (now: number) => refused != null && now < until;
  let day = "";
  let used = 0;
  let lastAt = -Infinity;
  const kept = new Map<string, { at: number; items: MediaItem[] }>();
  return {
    cached(query, now) {
      const k = kept.get(query.toLowerCase());
      return k && now - k.at < rules.cacheMs ? k.items : null;
    },
    take(now) {
      if (isOff(now)) return false;
      const today = new Date(now).toISOString().slice(0, 10);
      if (today !== day) {
        day = today;
        used = 0;
      }
      if (used >= rules.perDay || now - lastAt < rules.minGapMs) return false;
      used++;
      lastAt = now;
      return true;
    },
    note(status, now = Date.now()) {
      if (status === 401 || status === 403) {
        refused = status;
        until = Number.POSITIVE_INFINITY;
      } else if (status === 429) {
        if (until === Number.POSITIVE_INFINITY) return;
        refused = status;
        until = now + waitFor(++limits);
      } else if (status < 400) limits = 0;
    },
    keep(query, now, items) {
      kept.set(query.toLowerCase(), { at: now, items });
      if (kept.size > MAX_KEPT) for (const [k, v] of kept) if (now - v.at >= rules.cacheMs || kept.size > MAX_KEPT) kept.delete(k);
    },
    state: (now = Date.now()) => ({ off: isOff(now), used, day, refused: isOff(now) ? refused : null }),
  };
}

/** The query's words with any search-operator syntax taken out: letters, digits, spaces and a few joiners only. */
export function plainQuery(query: string, maxLen = 200): string {
  const words = (query ?? "")
    .replace(/[^\p{L}\p{N}\s.'’&-]/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[.'’&-]+|[.'’&-]+$/g, ""))
    .filter((w) => w && !/^(AND|OR|NOT|NEAR)$/.test(w));
  let out = "";
  for (const w of words) {
    if ((out ? out.length + 1 : 0) + w.length > maxLen) break;
    out = out ? `${out} ${w}` : w;
  }
  return out;
}

export type NewsDeps = { env?: Record<string, string | undefined>; fetch?: typeof fetch };

/** ISO time of a provider's date string, or null. NYT writes "+0000", which some parsers refuse; it is made "+00:00". */
export function isoOf(s: unknown): string | null {
  if (typeof s !== "string" || !s) return null;
  const t = Date.parse(s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** An article link a person can open: https, on one of the allowed hosts when given, and never carrying the key. */
export function openableUrl(u: unknown, key: string, hosts?: RegExp): string | null {
  if (typeof u !== "string") return null;
  try {
    const url = new URL(u);
    if (url.protocol !== "https:") return null;
    if (hosts && !hosts.test(url.hostname)) return null;
    // A real key is long and random; a very short test value would match ordinary letters of an address.
    if (key.length >= 8 && u.includes(key)) return null;
    return url.toString();
  } catch {
    return null;
  }
}
