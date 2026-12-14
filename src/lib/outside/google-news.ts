// The site's one Google News reader: the rules (media5, 2026-12-14). Pure: no network, no database, no clock (every
// judge is handed "now"). google-news.server.ts asks the host, keeps the budget and the cache, and writes the pause.
//
// WHY THIS EXISTS. news.google.com answered 429 on 2026-12-08 and was paused for seven days. Four parts of the site were
// asking it separately, each with its own memory of refusals and none with a shared count:
//   - the question page's news box (bet-media.server.ts betMedia): one search per question opened, kept 6 hours per
//     question, no pause record at all; the live check opens hundreds of question pages a run;
//   - the NFL role-news step: 96 fixed searches (three a team), each once a day, two a collector run;
//   - the Commodities supply-shock watch: 16 topic searches, each every 6 hours (up to 64 a day), three a run;
//   - the connections check: one probe search every 30 minutes and on page views (48+ a day).
// Together that was a few hundred searches a day in bursts, from the shared addresses of a hosting provider.
//
// NOW. Every caller goes through one reader with one budget, counted in the database for every server instance:
//   - at most GN_CAPS.perDay searches a UTC day and GN_CAPS.perHour an hour, one per GN_CAPS.gapMinutes;
//   - each caller has a daily share (GN_SHARES); a caller with share 0 reads only what is cached;
//   - every answer is cached by its query for GN_CACHE_HOURS and served to any caller that asks the same search;
//   - queries are written per topic (one search a team, one a commodity group, one a story), never per item;
//   - the first refusal (403, 418, 429, 451, a redirect, or a web page where the feed was expected) pauses the host:
//     7 days, then 14, then 28 for each refusal after a pause; never shorter than the 2026-12-15 floor that followed
//     the original 429, and never cleared early by the code.

export const GN_HOST = "news.google.com";
/** The original 429 (2026-12-08) paused the host until this moment. Nothing here asks the host before it. */
export const GN_RESUME_FLOOR = Date.parse("2026-12-15T00:00:00Z");
export const GN_STATE_KEY = "google-news-state";
export const GN_QUOTA_ID = "google-news";
/**
 * The site's own ceiling: about a fifth of what the four readers could ask before the 429 (NFL 96 + supply shock 64 +
 * probes 48 a day, plus every question page opened). One search per five minutes at most, four an hour.
 */
export const GN_CAPS = Object.freeze({ perDay: 48, perHour: 4, gapMinutes: 5 });
export type GnCaller = "events" | "supply-shock" | "nfl" | "bet-media";
/** Each caller's share of the day (sums to GN_CAPS.perDay). The old question-page box reads the cache only. */
export const GN_SHARES: Readonly<Record<GnCaller, number>> = Object.freeze({ events: 20, "supply-shock": 14, nfl: 14, "bet-media": 0 });
export const GN_CALLER_WORD: Readonly<Record<GnCaller, string>> = Object.freeze({ events: "bet questions", "supply-shock": "commodity supply watch", nfl: "NFL role news", "bet-media": "question page (cache only)" });
export const GN_CACHE_HOURS = 6;
/** Cached answers older than this are dropped; a caller held by the pause or the budget may still be served one. */
export const GN_KEEP_HOURS = 72;
export const GN_PAUSE_DAYS = [7, 14, 28] as const;
/** At most this many items of one answer are kept (Google returns up to 100). */
export const GN_KEEP_ITEMS = 40;

export type GnState = {
  /** No request before this (ISO). */
  pausedUntil?: string | null;
  pausedAt?: string | null;
  why?: string | null;
  /** Refusals counted since the reader was built; each one lengthens the next pause. */
  refusals?: number;
  lastAsk?: string | null;
  lastStatus?: number | null;
  lastOk?: string | null;
};

export type GnItem = { t: string; u: string; o: string; p: string };

/** The moment the host may be asked again: the latest of the floor, the stored pause and a host_state pause. */
export function resumesAt(state: GnState | null | undefined, hostPausedUntil: string | null = null): number {
  const stored = state?.pausedUntil ? Date.parse(state.pausedUntil) : NaN;
  const host = hostPausedUntil ? Date.parse(hostPausedUntil) : NaN;
  return Math.max(GN_RESUME_FLOOR, Number.isFinite(stored) ? stored : 0, Number.isFinite(host) ? host : 0);
}

/** The state after a refusal at `nowMs`: the next pause in the 7/14/28-day ladder, never shorter than what stands. */
export function afterRefusal(state: GnState | null | undefined, nowMs: number, status: number | null, why: string): GnState {
  const n = Math.max(0, state?.refusals ?? 0);
  const days = GN_PAUSE_DAYS[Math.min(n, GN_PAUSE_DAYS.length - 1)];
  const until = Math.max(nowMs + days * 86_400_000, resumesAt(state));
  return { ...state, pausedUntil: new Date(until).toISOString(), pausedAt: new Date(nowMs).toISOString(), why, refusals: n + 1, lastAsk: new Date(nowMs).toISOString(), lastStatus: status };
}

/** One spelling per search: case and spacing do not make a second search. */
export function queryKey(query: string, days: number): string {
  return `${String(query ?? "").toLowerCase().replace(/\s+/g, " ").trim()}|${Math.max(1, Math.round(days))}d`;
}

export function searchUrl(query: string, days: number): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:${Math.max(1, Math.round(days))}d`)}&hl=en-US&gl=US&ceid=US:en`;
}

/** The UTC day, hour and five-minute slot a time falls in (the quota periods). */
export function gnPeriods(nowMs: number): { day: string; hour: string; slot: string } {
  const iso = new Date(nowMs).toISOString();
  const slotMin = Math.floor(new Date(nowMs).getUTCMinutes() / GN_CAPS.gapMinutes) * GN_CAPS.gapMinutes;
  return { day: iso.slice(0, 10), hour: iso.slice(0, 13), slot: `${iso.slice(0, 14)}${String(slotMin).padStart(2, "0")}` };
}

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** The items of a Google News search feed, compact: title (outlet suffix removed), https link, outlet, ISO time. */
export function compactFeed(xml: string, max = GN_KEEP_ITEMS): GnItem[] {
  const out: GnItem[] = [];
  for (const m of String(xml ?? "").matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const pick = (tag: string) => decode(m[1].match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] ?? "");
    const o = pick("source").slice(0, 80);
    let t = pick("title");
    if (o && t.endsWith(` - ${o}`)) t = t.slice(0, -(o.length + 3));
    const u = pick("link");
    const when = Date.parse(pick("pubDate"));
    if (!t || !/^https:\/\//.test(u) || !Number.isFinite(when)) continue;
    out.push({ t: t.slice(0, 300), u: u.slice(0, 600), o, p: new Date(when).toISOString() });
    if (out.length >= max) break;
  }
  return out;
}

const cdata = (s: string) => `<![CDATA[${String(s).replace(/\]\]>/g, "]] >")}]]>`;

/** A minimal RSS feed of kept items, in the shape every caller's parser already reads (title " - outlet", source). */
export function feedOf(items: readonly GnItem[]): string {
  const body = items
    .map((i) => `<item><title>${cdata(i.o ? `${i.t} - ${i.o}` : i.t)}</title><link>${cdata(i.u)}</link><pubDate>${new Date(i.p).toUTCString()}</pubDate>${i.o ? `<source url="https://news.google.com">${cdata(i.o)}</source>` : ""}</item>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Google News (kept copy)</title>${body}</channel></rss>`;
}

export type GnStatus = {
  resumesAt: string;
  paused: boolean;
  why: string | null;
  refusals: number;
  usedToday: number;
  capDay: number;
  usedHour: number;
  capHour: number;
  byCaller: Array<{ caller: GnCaller; used: number; share: number }>;
  lastAsk: string | null;
  lastStatus: number | null;
  lastOk: string | null;
  cached: number;
};

const when = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

/** The Data status line, in plain words. */
export function gnStatusLine(s: GnStatus): string {
  const head = s.paused ? `Paused until ${when(s.resumesAt)}${s.why ? ` (${s.why})` : ""}.` : "Reading.";
  const used = `Used ${s.usedToday} of ${s.capDay} today (UTC), ${s.usedHour} of ${s.capHour} this hour; one search per ${GN_CAPS.gapMinutes} minutes at most.`;
  const shares = `Shares: ${s.byCaller.map((c) => `${GN_CALLER_WORD[c.caller]} ${c.used} of ${c.share}`).join(", ")}.`;
  const last = s.lastAsk ? ` Last asked ${when(s.lastAsk)}${s.lastStatus != null ? ` (answered ${s.lastStatus})` : ""}.` : " Not asked by the shared reader yet.";
  return `${head} ${used} ${shares} ${s.cached} searches kept for ${GN_CACHE_HOURS} hours and shared by every caller.${last}`;
}
