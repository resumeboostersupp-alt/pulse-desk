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
//   - what a refusal does depends on what it said (weak48, 2026-12-29; gnKind below). Every reader waits together:
//       a plain rate limit (429, 418): the wait the host asks for, else an hour, doubling to a day at each one in a row;
//         and for GN_FEWER_DAYS after it half the searches (GN_FEWER);
//       a bot check, or a 451: off until the integrator lifts it (/api/collect?only=host-pauses). Never by a date;
//       anything else (a 403, a redirect, a web page in place of the feed): 7 days, then 14, then 28, as before.
//     The answer's own words are kept with the pause. Until weak48 they were not, so the 429 of 2026-12-22 19:07 UTC
//     cannot be told from a bot check, and its pause keeps its own end (2027-01-05 19:07 UTC).
//   - never shorter than the 2026-12-15 floor that followed the original 429, and never cleared early by the code.
//
// FEWER ASKS (weak48). After the pause that ended on 2026-12-22 the host refused the THIRD ask in 65 minutes, under a
// cap of 48 a day and 4 an hour. The cap is now 12 a day, one in two hours: a quarter of the day and an eighth of the
// hour. The bet-question searches matter least (Bing, Hacker News and GNews search the same questions) and get none;
// the commodity watch and the NFL role news each feed a registered forward record from this host and share the 12.

import { waitFor } from "../ingest/stored-pauses.ts";

export const GN_HOST = "news.google.com";
/** The original 429 (2026-12-08) paused the host until this moment. Nothing here asks the host before it. */
export const GN_RESUME_FLOOR = Date.parse("2026-12-15T00:00:00Z");
export const GN_STATE_KEY = "google-news-state";
export const GN_QUOTA_ID = "google-news";
export type GnCaps = Readonly<{ perDay: number; perHour: number; gapMinutes: number }>;
/** The site's own ceiling: one search per two-hour slot (weak48; 48 a day, 4 an hour and 5 minutes before). */
export const GN_CAPS: GnCaps = Object.freeze({ perDay: 12, perHour: 1, gapMinutes: 120 });
/** For GN_FEWER_DAYS after a rate limit: half of that. */
export const GN_FEWER: GnCaps = Object.freeze({ perDay: 6, perHour: 1, gapMinutes: 240 });
export const GN_FEWER_DAYS = 7;
/** Two searches are never closer than half a slot, whatever slots they fall in: an hour, two in the week after a rate limit. */
export const leastGapMs = (caps: GnCaps): number => caps.gapMinutes * 30_000;
export type GnCaller = "events" | "supply-shock" | "nfl" | "bet-media";
/** Each caller's share of the day (sums to GN_CAPS.perDay). A share of 0 reads the cache only. */
export const GN_SHARES: Readonly<Record<GnCaller, number>> = Object.freeze({ events: 0, "supply-shock": 6, nfl: 6, "bet-media": 0 });
/** The caps and shares that hold now. */
export function capsNow(state: GnState | null | undefined, nowMs: number): { caps: GnCaps; share: (c: GnCaller) => number } {
  const until = Date.parse(state?.fewerUntil ?? "");
  const fewer = Number.isFinite(until) && nowMs < until;
  return { caps: fewer ? GN_FEWER : GN_CAPS, share: (c) => (fewer ? Math.floor((GN_SHARES[c] * GN_FEWER.perDay) / GN_CAPS.perDay) : GN_SHARES[c]) };
}
export const GN_CALLER_WORD: Readonly<Record<GnCaller, string>> = Object.freeze({ events: "bet questions (cache only)", "supply-shock": "commodity supply watch", nfl: "NFL role news", "bet-media": "question page (cache only)" });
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
  /** weak48: set by a bot check or a 451 and taken away only by the integrator's release. */
  off?: boolean;
  /** Plain rate limits in a row (a good answer ends the run), and until when only GN_FEWER may be asked. */
  rateRun?: number;
  fewerUntil?: string | null;
  /** What the last refusal said. */
  kind?: GnKind | null;
  says?: string | null;
  type?: string | null;
  retryAfterSec?: number | null;
  /** The pause as the source watch reads it (source-watch.ts PAUSE_KEYS). */
  hold?: { at: string; until: string; why: string } | null;
};

export type GnKind = "rate" | "bot" | "other";
/** The pause's end while the host is off: not a date anyone waits for. */
export const GN_OFF_UNTIL = Date.parse("9999-01-01T00:00:00Z");

const BOT_WORDS = /unusual traffic|automated (?:queries|requests)|not a robot|captcha|google\.com\/sorry|cf-chl-|challenge-platform|just a moment/i;
/** What kind of refusal an answer is. Google's own check page comes with a 429 or a redirect, so the words decide first. */
export function gnKind(a: { status: number | null; challenge?: boolean; location?: string | null; body?: string | null }): GnKind {
  if (a.challenge || a.status === 451 || BOT_WORDS.test(a.location ?? "") || BOT_WORDS.test(a.body ?? "")) return "bot";
  return a.status === 429 || a.status === 418 ? "rate" : "other";
}

export type GnItem = { t: string; u: string; o: string; p: string };

/** The moment the host may be asked again: the latest of the floor, the stored pause and a host_state pause. */
export function resumesAt(state: GnState | null | undefined, hostPausedUntil: string | null = null): number {
  if (state?.off) return GN_OFF_UNTIL;
  const stored = state?.pausedUntil ? Date.parse(state.pausedUntil) : NaN;
  const host = hostPausedUntil ? Date.parse(hostPausedUntil) : NaN;
  return Math.max(GN_RESUME_FLOOR, Number.isFinite(stored) ? stored : 0, Number.isFinite(host) ? host : 0);
}

export type GnRefusal = { status: number | null; why: string; kind: GnKind; retryAfterMs?: number | null; says?: string | null; type?: string | null };
/** The state after a refusal at `nowMs` (the rules at the top of this file), never shorter than what stands. */
export function afterRefusal(state: GnState | null | undefined, nowMs: number, r: GnRefusal): GnState {
  const n = Math.max(0, state?.refusals ?? 0);
  const at = new Date(nowMs).toISOString();
  const rateRun = r.kind === "rate" ? Math.max(0, state?.rateRun ?? 0) + 1 : (state?.rateRun ?? 0);
  const asked = r.retryAfterMs ?? null;
  const wait =
    r.kind === "rate"
      ? asked != null ? Math.max(1000, asked, rateRun > 1 ? waitFor(rateRun) : 0) : waitFor(rateRun)
      : GN_PAUSE_DAYS[Math.min(n, GN_PAUSE_DAYS.length - 1)] * 86_400_000;
  const off = state?.off === true || r.kind === "bot";
  const until = new Date(off ? GN_OFF_UNTIL : Math.max(nowMs + wait, resumesAt(state))).toISOString();
  return {
    ...state,
    ...(off ? { off } : {}),
    pausedUntil: until,
    pausedAt: at,
    why: r.why,
    refusals: n + 1,
    lastAsk: at,
    lastStatus: r.status,
    rateRun,
    ...(r.kind === "rate" ? { fewerUntil: new Date(Date.parse(until) + GN_FEWER_DAYS * 86_400_000).toISOString() } : {}),
    kind: r.kind,
    says: r.says ?? null,
    type: r.type ?? null,
    retryAfterSec: asked == null ? null : Math.round(asked / 1000),
    hold: { at, until, why: r.why },
  };
}

/** One spelling per search: case and spacing do not make a second search. */
export function queryKey(query: string, days: number): string {
  return `${String(query ?? "").toLowerCase().replace(/\s+/g, " ").trim()}|${Math.max(1, Math.round(days))}d`;
}

export function searchUrl(query: string, days: number): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:${Math.max(1, Math.round(days))}d`)}&hl=en-US&gl=US&ceid=US:en`;
}

/** The UTC day, hour and slot (of `gapMinutes`, counted from midnight) a time falls in: the quota periods. */
export function gnPeriods(nowMs: number, gapMinutes: number = GN_CAPS.gapMinutes): { day: string; hour: string; slot: string } {
  const iso = new Date(nowMs).toISOString();
  const gap = gapMinutes * 60_000;
  return { day: iso.slice(0, 10), hour: iso.slice(0, 13), slot: new Date(Math.floor(nowMs / gap) * gap).toISOString().slice(0, 16) };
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
  off?: boolean;
  /** Minutes between searches now, and until when fewer are asked after a rate limit. */
  gapMinutes?: number;
  fewerUntil?: string | null;
};

const when = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

/** The Data status line, in plain words. */
export function gnStatusLine(s: GnStatus): string {
  const head = s.off ? `Off until the integrator lifts it${s.why ? ` (${s.why})` : ""}.` : s.paused ? `Paused until ${when(s.resumesAt)}${s.why ? ` (${s.why})` : ""}.` : "Reading.";
  const used = `Used ${s.usedToday} of ${s.capDay} today (UTC), ${s.usedHour} of ${s.capHour} this hour; one search per ${s.gapMinutes ?? GN_CAPS.gapMinutes} minutes at most${s.fewerUntil ? `, half as many as usual until ${when(s.fewerUntil)} after a rate limit` : ""}.`;
  const shares = `Shares: ${s.byCaller.map((c) => `${GN_CALLER_WORD[c.caller]} ${c.used} of ${c.share}`).join(", ")}.`;
  const last = s.lastAsk ? ` Last asked ${when(s.lastAsk)}${s.lastStatus != null ? ` (answered ${s.lastStatus})` : ""}.` : " Not asked by the shared reader yet.";
  return `${head} ${used} ${shares} ${s.cached} searches kept for ${GN_CACHE_HOURS} hours and shared by every caller.${last}`;
}
