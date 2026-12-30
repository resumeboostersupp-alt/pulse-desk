// cause1: one page of the news feed as the few things the program keeps, and the form they are kept in. The rules are the
// register's (2026-12-30-cause1-news-archive-and-its-clock). Pure; no text, summary, author, picture or link is kept.
import { gunzipSync, gzipSync } from "node:zlib";
import { talkOf, type Talk } from "./talk.ts";

export const MOST_TICKERS = 10, CHANGED_AFTER_S = 60, HEADLINE = 300;
/** `made` and `changed` in seconds since 1970; `n` tickers in all, `t` at most ten of them. */
export type Story = { id: number; made: number; changed: number; h: string; t: string[]; n: number; src: string; talk: Talk };
export type Page = { stories: Story[]; bad: number; next: string | null };

const secs = (v: unknown): number | null => { const ms = typeof v === "string" ? Date.parse(v) : Number.NaN; return Number.isFinite(ms) ? Math.floor(ms / 1000) : null; };
const siteOf = (v: unknown): string => { try { return new URL(String(v)).hostname.replace(/^www\./, "").toLowerCase().slice(0, 60); } catch { return ""; } };
/** A US stock's ticker as the site writes it; coins and pairs are left out. */
export const isStock = (s: string): boolean => /^[A-Z]{1,5}(?:\.[A-Z]{1,2})?$/.test(s);

/** A page of the feed's answer. Null when it is not the documented shape. `asked` tickers are kept first. */
export function readPage(body: unknown, asked: readonly string[] = []): Page | null {
  const b = body as { news?: unknown; next_page_token?: unknown } | null;
  if (!b || typeof b !== "object" || !(Array.isArray(b.news) || b.news === null)) return null;
  const stories: Story[] = [], want = new Set(asked);
  let bad = 0;
  for (const x of (b.news ?? []) as Array<Record<string, unknown> | null>) {
    const id = Number(x?.id), made = secs(x?.created_at), changed = secs(x?.updated_at) ?? made, h = typeof x?.headline === "string" ? x.headline.replace(/\s+/g, " ").trim().slice(0, HEADLINE) : "";
    if (!x || !Number.isSafeInteger(id) || id <= 0 || made == null || changed == null || !h) { bad++; continue; }
    const all = [...new Set((Array.isArray(x.symbols) ? x.symbols : []).map((s) => String(s).toUpperCase()))].filter(isStock);
    const t = [...all.filter((s) => want.has(s)), ...all.filter((s) => !want.has(s))].slice(0, MOST_TICKERS);
    stories.push({ id, made, changed: Math.max(made, changed), h, t, n: all.length, src: `${String(x.source ?? "").toLowerCase().slice(0, 40)}|${siteOf(x.url)}`, talk: talkOf(h) });
  }
  return { stories, bad, next: typeof b.next_page_token === "string" && b.next_page_token ? b.next_page_token : null };
}

/** The register's rule for changed stories: from when the words we hold count. */
export const wordsFrom = (s: Pick<Story, "made" | "changed">): number => (s.changed - s.made <= CHANGED_AFTER_S ? s.made : s.changed);

type Row = [id: number, made: number, later: number, h: string, t: string, n: number, src: number, talk: Talk];
export function pack(stories: readonly Story[]): Buffer {
  const src = [...new Set(stories.map((s) => s.src))], at = new Map(src.map((s, i) => [s, i]));
  const r: Row[] = [...stories].sort((a, b) => a.id - b.id).map((s) => [s.id, s.made, s.changed - s.made, s.h, s.t.join(" "), s.n, at.get(s.src) as number, s.talk]);
  return gzipSync(Buffer.from(JSON.stringify({ v: 1, src, r }), "utf8"), { level: 9 });
}
export function unpack(b: Uint8Array): Story[] {
  const j = JSON.parse(gunzipSync(b).toString("utf8")) as { v: number; src: string[]; r: Row[] };
  if (j.v !== 1) throw new Error("a pack of another version");
  return j.r.map(([id, made, later, h, t, n, s, talk]) => ({ id, made, changed: made + later, h, t: t ? t.split(" ") : [], n, src: j.src[s], talk }));
}
/** Two lots of stories as one: a story met twice is kept as last changed. */
export function joined(a: readonly Story[], b: readonly Story[]): Story[] {
  const m = new Map(a.map((s) => [s.id, s]));
  for (const s of b) { const had = m.get(s.id); if (!had || s.changed >= had.changed) m.set(s.id, s); }
  return [...m.values()];
}
/** The same from a database's base64. */
export const unpack64 = (b: string): Story[] => unpack(Buffer.from(b.replace(/\s+/g, ""), "base64"));
