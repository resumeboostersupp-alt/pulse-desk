// sentiment-core / text: the small text helpers every other file in this folder stands on (sentiment3, 2026-12-12).
// PURE AND DEPENDENCY-FREE: nothing in src/lib/sentiment-core imports from outside the folder, so the bet cards
// (src/lib/bet-media/sentiment-port.ts), the catalysts readers and the market pages can all import it.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: "-", mdash: "-", hellip: "..." };

/** Feed summaries arrive with HTML entities ("&#8217;", "&rsquo;"); this turns the common ones back into characters. */
export function unescapeHtml(s: string): string {
  return String(s ?? "")
    .replace(/&#(\d{2,5});/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]{2,4});/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[String(n).toLowerCase()] ?? m);
}

/** Straight quotes and dashes, entities decoded, tags dropped, single spaces. Case is kept. */
export function tidy(s: string): string {
  return unescapeHtml(String(s ?? ""))
    .replace(/<[^>]{0,200}>/g, " ")
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, " - ")
    .replace(/\s+/g, " ")
    .trim();
}

/** `tidy`, lower case. Punctuation is kept: the clause splitter needs it. */
export const norm = (s: string): string => tidy(s).toLowerCase();

/** Lower case, letters and digits only, single spaces. */
export const plainWords = (s: string): string => norm(s).replace(/[^a-z0-9]+/g, " ").trim();

/** The key two syndicated copies share: the title without a trailing " - Outlet" / " | Outlet", letters and digits only. */
export function syndicationKey(title: string): string {
  return plainWords(tidy(title).replace(/\s+[-|]\s+[^-|]{2,40}$/, ""));
}

/** Two headlines are one story when their words are the same, or eight in ten are shared on titles of six words or more. */
export function sameStory(a: string, b: string): boolean {
  const x = syndicationKey(a);
  const y = syndicationKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const wa = new Set(x.split(" "));
  const wb = new Set(y.split(" "));
  if (wa.size < 6 || wb.size < 6) return false;
  let both = 0;
  for (const w of wa) if (wb.has(w)) both++;
  return both / Math.max(wa.size, wb.size) >= 0.8;
}

/**
 * One story once: copies of the same story inside `hours` of each other are folded into the earliest, which keeps
 * the outlets of the others in `alsoOn`. Items come back oldest first. `better(a, b)` may promote a later copy (for
 * example the higher-tier outlet) to stand for the story; the story's time stays the earliest copy's.
 */
export function foldSyndicated<T extends { title: string; at: string; outlet?: string }>(items: readonly T[], hours = 72, better?: (a: T, b: T) => boolean): Array<T & { alsoOn: string[]; firstAt: string }> {
  const out: Array<T & { alsoOn: string[]; firstAt: string }> = [];
  const sorted = [...items].filter((i) => Number.isFinite(Date.parse(i.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const item of sorted) {
    const t = Date.parse(item.at);
    const at = out.findIndex((o) => t - Date.parse(o.firstAt) <= hours * 3600_000 && sameStory(o.title, item.title));
    if (at < 0) {
      out.push({ ...item, alsoOn: [], firstAt: item.at });
      continue;
    }
    const kept = out[at];
    if (better && better(item, kept)) {
      const also = [...kept.alsoOn];
      if (kept.outlet && kept.outlet !== item.outlet && !also.includes(kept.outlet)) also.push(kept.outlet);
      out[at] = { ...item, alsoOn: also, firstAt: kept.firstAt };
    } else if (item.outlet && item.outlet !== kept.outlet && !kept.alsoOn.includes(item.outlet)) kept.alsoOn.push(item.outlet);
  }
  return out;
}

export const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
