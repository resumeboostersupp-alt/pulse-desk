// sent1 (2026-12-30; register 2026-12-30-sent1-how-a-voice-source-is-added): from an outside page to plain items, with
// nothing about the writer but a hash. Pure: no request, no store, no clock of its own.
//
// What leaves this file for the store: the source, a hash of the item's own number, its own time, its words with handles,
// links and mail addresses taken out, a salted hash of the writer, and three marks (a program's, a link passed on, the
// language). No name, handle, profile or link.
import { createHash } from "node:crypto";
import { tidy } from "../sentiment-core/text.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const WORDS_MAX = 600;
/** An item's own time is believed from seven days before it was read to five minutes after (clocks differ a little). */
export const OLDEST_MS = 7 * DAY, AHEAD_MS = 5 * 60_000;

export type VoiceSource = "mastodon" | "lemmy";
export type RawItem = { source: VoiceSource; number: string; at: string; writer: string; words: string; ownWords: number; program: boolean; link: boolean; lang: string | null; /** What the item was found under: a tag or a community. */ under: string };
export type VoiceItem = Omit<RawItem, "number" | "writer" | "ownWords" | "under"> & { id: string; writer: string; same: string | null };

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Handles, mail addresses and web addresses inside plain words. */
export function blank(s: string): string {
  return s
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ")
    .replace(/(^|[^\w])@[\w.-]+(?:@[\w.-]+)?/g, "$1 ")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, " ")
    .replace(/(^|[\s(])\/?u\/[\w-]+/g, "$1 ")
    .replace(/(^|[\s(])![\w-]+@?/g, "$1 ");
}
/** A post's HTML as words: a tag's word stays without its mark, every other link goes. */
export function htmlWords(html: string): string {
  const kept = html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs: string, inner: string) => (/hashtag|rel="[^"]*\btag\b/i.test(attrs) ? ` #${inner.replace(/<[^>]+>/g, "").replace(/^\s*#/, "").trim()} ` : " "));
  return clean(tidy(kept.replace(/<\/p>|<br\s*\/?>/gi, " \n ").replace(/<[^>]+>/g, "")));
}
/** A comment's markdown as words: quoted lines are someone else's and go; a link's own text stays. */
export function markdownWords(md: string): string {
  const own = md.split("\n").filter((l) => !/^\s*>/.test(l)).join(" \n ").replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_~`]{1,3}|^#+\s/gm, "");
  return clean(tidy(own));
}
const clean = (s: string): string => blank(s).replace(/\s+/g, " ").trim();
/** The words with tag words taken out: what the writer said themselves. */
const withoutTags = (s: string): string => s.replace(/#[\p{L}\p{N}_]+/gu, " ").replace(/\s+/g, " ").trim();
/** Letters and digits only, lower case: what "the same words" means. */
export const plain = (s: string): string => withoutTags(s).toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const count = (s: string): number => (s ? s.split(" ").length : 0);
/** As the matcher reads it: "#Nvidia" is Nvidia. A row of tags at the end stays a row, so a tag list is not a sentence. */
export const forMatcher = (words: string): string => words.replace(/#([\p{L}\p{N}_]+)/gu, "$1");

export const hash = (...parts: string[]): string => createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 24);

/** One page of public posts under a tag, or null when the answer is not the expected shape. */
export function mastodonItems(page: unknown, under: string): RawItem[] | null {
  if (!Array.isArray(page)) return null;
  const out: RawItem[] = [];
  let shaped = 0;
  for (const v of page) {
    const p = obj(v), a = obj(p.account), at = Date.parse(str(p.created_at));
    if (!str(p.id) || !str(a.id) || !Number.isFinite(at)) continue;
    shaped++;
    // Public posts only; a passed-on post is not this writer's; an account that asks not to be indexed or read by programs is left alone.
    if (p.visibility !== "public" || p.reblog != null || a.noindex === true || a.locked === true || /#?no(?:bot|index|archive)\b/i.test(str(a.note).replace(/<[^>]+>/g, ""))) continue;
    const words = htmlWords(str(p.content)), own = plain(words), card = plain(tidy(str(obj(p.card).title)));
    const linked = p.card != null || /<a\b(?![^>]*(?:hashtag|mention))[^>]*href=/i.test(str(p.content));
    out.push({ source: "mastodon", number: str(p.uri) || str(p.id), at: new Date(at).toISOString(), writer: str(a.uri) || str(a.id), words: words.slice(0, WORDS_MAX), ownWords: count(own), program: a.bot === true, link: linked && (count(own) < 4 || (card.length > 0 && (own === card || own.startsWith(card) && count(own) - count(card) < 4))), lang: str(p.language).slice(0, 5) || null, under });
  }
  return page.length && !shaped ? null : out;
}
/** One page of public comments in a community. */
export function lemmyItems(page: unknown, under: string): RawItem[] | null {
  const list = obj(page).comments;
  if (!Array.isArray(list)) return null;
  const out: RawItem[] = [];
  let shaped = 0;
  for (const v of list) {
    const c = obj(obj(v).comment), w = obj(obj(v).creator), at = Date.parse(str(c.published));
    if (typeof c.id !== "number" || !Number.isFinite(at) || typeof c.content !== "string") continue;
    shaped++;
    if (c.removed === true || c.deleted === true || w.banned === true || /#?no(?:bot|index|archive)\b/i.test(str(w.bio))) continue;
    const words = markdownWords(c.content), own = plain(words);
    if (!own) continue;
    out.push({ source: "lemmy", number: str(c.ap_id) || String(c.id), at: new Date(at).toISOString(), writer: str(w.actor_id) || String(w.id ?? ""), words: words.slice(0, WORDS_MAX), ownWords: count(own), program: w.bot_account === true, link: count(own) < 4 && /https?:\/\//.test(c.content), lang: null, under });
  }
  return list.length && !shaped ? null : out;
}

/** Drops an own time that cannot be true, folds the number and the writer into hashes. The salt never leaves the store. */
export function toStore(raw: readonly RawItem[], salt: string, readMs: number): { items: VoiceItem[]; leftOut: number } {
  const seen = new Map<string, VoiceItem>();
  let leftOut = 0;
  for (const r of raw) {
    const t = Date.parse(r.at);
    if (t > readMs + AHEAD_MS || t < readMs - OLDEST_MS || !r.writer) { leftOut++; continue; }
    const id = hash(r.source, r.number), p = plain(r.words);
    if (seen.has(id)) continue;
    seen.set(id, { source: r.source, id, at: r.at, writer: hash(salt, r.source, r.writer), words: r.words, same: r.ownWords >= 4 ? hash("words", p) : null, program: r.program, link: r.link, lang: r.lang });
  }
  return { items: [...seen.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)), leftOut };
}

// ------------------------------------------------------------------ the clock check

export const CLOCK_MIN = 100;
export type ClockVerdict = "writer's own minute" | "a batch" | "a day only" | "not clear, treated as a batch" | "not known yet, treated as a batch";
export type Clock = { items: number; fives: number[]; fullestFive: number | null; oneMinute: number | null; verdict: ClockVerdict };
/** Are an own time's minutes the writer's, or a reader's batch? (registered rule "clock") */
export function clockOf(minutesOfDay: readonly number[]): Clock {
  const fives = Array.from({ length: 12 }, () => 0), minute = new Map<number, number>(), n = minutesOfDay.length;
  for (const m of minutesOfDay) { fives[Math.floor((m % 60) / 5)]++; minute.set(m, (minute.get(m) ?? 0) + 1); }
  const top = n ? Math.max(...fives) / n : null, one = n ? Math.max(...minute.values()) / n : null;
  const verdict: ClockVerdict = n < CLOCK_MIN ? "not known yet, treated as a batch" : one! >= 0.5 ? "a day only" : top! >= 0.5 ? "a batch" : top! < 0.25 ? "writer's own minute" : "not clear, treated as a batch";
  return { items: n, fives, fullestFive: top, oneMinute: one, verdict };
}
export const minuteOfDay = (iso: string): number => { const d = new Date(iso); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

// ------------------------------------------------------------------ central banks' speeches

/** sent3 (2026-12-31): what the banks' own economists write, beside what their heads say. */
export const WRITING = {
  liberty: { who: "Federal Reserve Bank of New York, its economists", host: "libertystreeteconomics.newyorkfed.org", url: "https://libertystreeteconomics.newyorkfed.org/feed/" },
  "feds-notes": { who: "Federal Reserve Board, its economists", host: "www.federalreserve.gov", url: "https://www.federalreserve.gov/feeds/feds_notes.xml" },
  "ecb-blog": { who: "European Central Bank, its blog", host: "www.ecb.europa.eu", url: "https://www.ecb.europa.eu/rss/blog.html" },
} as const;
export type WritingSource = keyof typeof WRITING;

export type Speech = { source: "bis" | "fed" | WritingSource; id: string; day: string; /** The minute the publisher gives, or null when it gives a day only. */ at: string | null; who: string; title: string; link: string };
const tagText = (x: string, name: string): string => tidy((new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(x)?.[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, "")).replace(/<[^>]+>/g, "").trim();
/** The bank a speech is from, out of "Speech by Mr X, Governor of the Bank of Y, at ...": the bank, not the speaker. */
export function bankOf(description: string): string {
  const d = description.replace(/\(.*?\)/g, " ").replace(/\s+/g, " ");
  const m = /\b(?:of|at) (?:the |Board of Governors of the )*((?:European Central Bank|Federal Reserve System|Federal Reserve Bank of [A-Z][\w.]+(?: [A-Z]\w+)*|Swiss National Bank|(?:[A-Z][\w'’-]+ )*Monetary Authority(?: of [A-Z]\w+)*|(?:[A-Z][\w'’-]+ )*(?:Bank|Riksbank|Nationalbank)(?: of (?:the )?[A-Z][\w'’-]+(?: [A-Z][\w'’-]+)*)?))/.exec(d) ?? /\b(SNB|Norges Bank|Sveriges Riksbank|Danmarks Nationalbank)\b/.exec(d);
  const bank = m?.[1]?.trim();
  return !bank ? "a central bank" : bank === "SNB" ? "Swiss National Bank" : bank === "Federal Reserve System" ? "Federal Reserve Board" : bank;
}
export function bisSpeeches(xml: string): Speech[] | null {
  const items = xml.match(/<item\b[\s\S]*?<\/item>/g);
  if (!items) return null;
  return items.flatMap((x) => {
    const link = tagText(x, "link"), title = tagText(x, "title"), day = tagText(x, "dc:date").slice(0, 10);
    return /^https:\/\/www\.bis\.org\//.test(link) && title && /^\d{4}-\d\d-\d\d$/.test(day) ? [{ source: "bis" as const, id: hash("bis", link), day, at: null, who: bankOf(tagText(x, "description")), title: title.slice(0, 240), link }] : [];
  });
}
export function fedSpeeches(xml: string): Speech[] | null {
  const items = xml.match(/<item\b[\s\S]*?<\/item>/g);
  if (!items) return null;
  return items.flatMap((x) => {
    const link = tagText(x, "link"), t = Date.parse(tagText(x, "pubDate"));
    // "Surname, Title": the title is kept, the name is not.
    const title = tagText(x, "title").replace(/^[A-Z][\w'’-]+(?: [A-Z][\w'’-]+)?,\s+/, "");
    if (!/^https:\/\/www\.federalreserve\.gov\//.test(link) || !title || !Number.isFinite(t)) return [];
    const at = new Date(t).toISOString();
    return [{ source: "fed" as const, id: hash("fed", link), day: at.slice(0, 10), at, who: "Federal Reserve Board", title: title.slice(0, 240), link }];
  });
}
/** One of the banks' feeds of articles: title, minute and link; the writers' names are not read. Null when it is no feed. */
export function bankWriting(xml: string, source: WritingSource): Speech[] | null {
  const items = xml.match(/<item\b[\s\S]*?<\/item>/g);
  if (!items) return null;
  const { who, host } = WRITING[source];
  return items.flatMap((x) => {
    const link = tagText(x, "link"), title = tagText(x, "title"), t = Date.parse(tagText(x, "pubDate") || tagText(x, "dc:date"));
    if (!link.startsWith(`https://${host}/`) || !title || !Number.isFinite(t)) return [];
    const at = new Date(t).toISOString();
    return [{ source, id: hash(source, link), day: at.slice(0, 10), at, who, title: title.slice(0, 240), link }];
  });
}
