// Small-company deals, companies' own newsrooms (owneryes, owner 2026-12-14: "https://wallbox.com/en/newsroom/
// wallbox-45m-strategic-investment - look for articles this and put them in the small company deals tab"). Pure.
//
// Most small companies post a deal on their own newsroom or investor-relations page before (or instead of) a wire.
// For each band company with a known website (its SEC record, the "About" paragraph of its own release, or the short
// list below), the server reads robots.txt, finds the newsroom's RSS or Atom feed (else its press-release listing page),
// and reads it a few times a day. A headline with a deal phrase becomes a news row under "From the news, awaiting the
// filing"; the filing-backed row replaces it once the reader finds the filing (keywords.ts mergeLeads).
import { phraseIn } from "./keywords.ts";

export const UA = "PulseDesk/1.0";
/** Items older than this are not shown as waiting for a filing. */
export const NEWSROOM_DAYS = 120;

/** Sites the owner pointed at (2026-12-14), used when the SEC record names none. */
export const SITE_OVERRIDES: Readonly<Record<string, { site: string; list?: string }>> = {
  WBX: { site: "https://wallbox.com/", list: "https://wallbox.com/en/newsroom" },
};

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—" };
export function plainText(s: string): string {
  return String(s ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

const dayOf = (s: string | null | undefined): string | null => {
  if (!s) return null;
  const t = Date.parse(s.trim());
  return Number.isFinite(t) ? iso(t) : null;
};

export type NewsroomItem = { title: string; url: string; day: string | null; summary: string };

const tag = (block: string, name: string): string | null => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : null;
};

/** RSS items or Atom entries: headline, link, day and summary. */
export function parseFeed(xml: string): NewsroomItem[] {
  const out: NewsroomItem[] = [];
  const s = String(xml ?? "");
  for (const m of s.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const b = m[1];
    const title = plainText(tag(b, "title") ?? "");
    const url = plainText(tag(b, "link") ?? "") || plainText(tag(b, "guid") ?? "");
    if (!title || !/^https?:\/\//i.test(url)) continue;
    out.push({ title, url, day: dayOf(plainText(tag(b, "pubDate") ?? tag(b, "dc:date") ?? "")), summary: plainText(tag(b, "description") ?? "").slice(0, 600) });
  }
  for (const m of s.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)) {
    const b = m[1];
    const title = plainText(tag(b, "title") ?? "");
    const links = [...b.matchAll(/<link\b([^>]*)\/?>/gi)].map((l) => l[1]);
    const alt = links.find((l) => /rel=["']alternate["']/i.test(l)) ?? links.find((l) => !/rel=/i.test(l)) ?? links[0];
    const url = alt?.match(/href=["']([^"']+)["']/i)?.[1] ?? "";
    if (!title || !/^https?:\/\//i.test(url)) continue;
    out.push({ title, url, day: dayOf(plainText(tag(b, "published") ?? tag(b, "updated") ?? "")), summary: plainText(tag(b, "summary") ?? tag(b, "content") ?? "").slice(0, 600) });
  }
  return out;
}

const resolve = (href: string, base: string): string | null => {
  try {
    const u = new URL(href.replace(/&amp;/g, "&"), base);
    return /^https?:$/.test(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
};

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec";
/** A day printed near a listing link: a <time datetime>, an ISO day, "December 9, 2026" or "9 December 2026". */
function dayNear(html: string): string | null {
  const dt = html.match(/<time[^>]*datetime=["'](\d{4}-\d{2}-\d{2})/i)?.[1];
  if (dt) return dt;
  const text = plainText(html);
  const isoDay = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1];
  if (isoDay) return isoDay;
  const md = text.match(new RegExp(`\\b(${MONTHS})\\.?\\s+(\\d{1,2}),?\\s+(20\\d{2})\\b`, "i"));
  if (md) return dayOf(`${md[1]} ${md[2]}, ${md[3]} 12:00 UTC`);
  const dm = text.match(new RegExp(`\\b(\\d{1,2})\\s+(${MONTHS})\\.?,?\\s+(20\\d{2})\\b`, "i"));
  if (dm) return dayOf(`${dm[2]} ${dm[1]}, ${dm[3]} 12:00 UTC`);
  return null;
}

/** A press-release listing page: links on the company's own site that look like releases, with the day printed by each. */
export function parseListPage(html: string, base: string): NewsroomItem[] {
  const baseHost = new URL(base).hostname;
  const basePath = new URL(base).pathname.replace(/\/$/, "");
  const out: NewsroomItem[] = [];
  const seen = new Set<string>();
  const s = String(html ?? "");
  const anchors = [...s.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  anchors.forEach((m, i) => {
    const url = resolve(m[1], base);
    if (!url) return;
    const u = new URL(url);
    if (!sameSite(u.hostname, baseHost) || seen.has(url)) return;
    const path = u.pathname.replace(/\/$/, "");
    if (path === basePath || path.split("/").filter(Boolean).length < 2) return;
    const title = plainText(m[2]);
    if (title.length < 15) return;
    const end = (m.index ?? 0) + m[0].length;
    const next = anchors[i + 1]?.index ?? s.length;
    const startOfItem = Math.max(0, s.lastIndexOf("<li", m.index ?? 0));
    const window = s.slice(Math.max(startOfItem, (m.index ?? 0) - 200), Math.min(next, end + 300));
    seen.add(url);
    out.push({ title, url, day: dayNear(window), summary: "" });
  });
  return out;
}

const EXTRA: ReadonlyArray<[string, RegExp]> = [
  ["$ million investment from a company", /\$\s?\d[\d.,]*\s*(?:million|billion|mn|m|bn|b)\b[^.]{0,40}?\binvestment\s+(?:from|by)\s+[A-Z]/],
  ["memorandum of understanding", /\bMOU\b|\bmemorandum of understanding\b/i],
  ["collaboration", /\bcollaborat(?:ion|e|es|ing)\b/i],
  ["license", /\blicen[sc](?:e|es|ing|ed)\b/i],
  ["strategic investment", /\bstrategic\s+investors?\b/i],
  ["partnership", /\bpartnership\b|\bpartners with\b/i],
];

/** The deal phrase in a company's own release, or null. The company is known (its own newsroom), so no name is needed. */
export function newsroomPhrase(text: string): string | null {
  const p = phraseIn(text);
  if (p) return p;
  for (const [label, re] of EXTRA) if (re.test(text)) return label;
  return null;
}

export type NewsroomHit = { title: string; url: string; day: string; dated: boolean; phrase: string };

/** Items of the last NEWSROOM_DAYS with a deal phrase in the headline, the summary or the release address. */
export function newsroomDeals(items: readonly NewsroomItem[], now: number, days = NEWSROOM_DAYS): NewsroomHit[] {
  const from = iso(now - days * 86_400_000);
  const out: NewsroomHit[] = [];
  for (const it of items) {
    if (it.day && it.day < from) continue;
    let slug = "";
    try {
      slug = decodeURIComponent(new URL(it.url).pathname.split("/").filter(Boolean).pop() ?? "").replace(/[-_]+/g, " ");
    } catch {
      slug = "";
    }
    const phrase = newsroomPhrase(`${it.title}. ${it.summary}. ${slug}`);
    if (!phrase) continue;
    out.push({ title: it.title.slice(0, 300), url: it.url, day: it.day ?? iso(now), dated: !!it.day, phrase });
  }
  return out;
}

// ---------------------------------------------------------------- robots.txt and finding the newsroom

/** Whether robots.txt lets this reader ask for a path: our own group if named, else the group for every agent; the longest rule wins, Allow on a tie. */
export function robotsAllows(robots: string, path: string, ua = "PulseDesk"): boolean {
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }> }> = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of String(robots ?? "").split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && cur) {
      lastWasAgent = false;
      if (val) cur.rules.push({ allow: key === "allow", path: val });
    } else lastWasAgent = false;
  }
  const me = ua.toLowerCase();
  const group = groups.find((g) => g.agents.some((a) => a !== "*" && me.includes(a))) ?? groups.find((g) => g.agents.includes("*"));
  if (!group) return true;
  let best: { allow: boolean; len: number } | null = null;
  for (const r of group.rules) {
    const re = new RegExp(`^${r.path.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*").replace(/\\\$$/, "$")}`);
    if (!re.test(path)) continue;
    const len = r.path.length;
    if (!best || len > best.len || (len === best.len && r.allow)) best = { allow: r.allow, len };
  }
  return best ? best.allow : true;
}

const SECOND_LEVEL = /^(co|com|net|org|gov|ac|edu)\.[a-z]{2}$/;
/** The registrable part of a host name (the last two labels, three for names such as example.co.uk). */
export function siteOf(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  const two = parts.slice(-2).join(".");
  return SECOND_LEVEL.test(two) ? parts.slice(-3).join(".") : two;
}
export const sameSite = (a: string, b: string): boolean => siteOf(a) === siteOf(b);

/** RSS or Atom feeds a page names, on the company's own site only. */
export function feedLinks(html: string, base: string): string[] {
  const baseHost = new URL(base).hostname;
  const out: string[] = [];
  for (const m of String(html ?? "").matchAll(/<link\b([^>]*)>/gi)) {
    const a = m[1];
    if (!/rel=["']?alternate/i.test(a) || !/type=["']application\/(?:rss|atom)\+xml/i.test(a)) continue;
    const href = a.match(/href=["']([^"']+)["']/i)?.[1];
    const url = href ? resolve(href, base) : null;
    if (url && sameSite(new URL(url).hostname, baseHost) && !out.includes(url)) out.push(url);
  }
  for (const m of String(html ?? "").matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (!/(?:\/rss(?:\.xml)?|\/feed\/?|\.rss|press[^"']*\.xml)$/i.test(m[1])) continue;
    const url = resolve(m[1], base);
    if (url && sameSite(new URL(url).hostname, baseHost) && !out.includes(url)) out.push(url);
  }
  return out;
}

/** The company's press-release or newsroom listing linked from a page, on its own site; press releases first. */
export function listLink(html: string, base: string): string | null {
  const baseHost = new URL(base).hostname;
  const found: Array<{ url: string; rank: number }> = [];
  for (const m of String(html ?? "").matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const text = plainText(m[2]);
    const both = `${text} ${m[1]}`;
    const rank = /press[\s_-]*releases?/i.test(both) ? 0 : /news[\s_-]*room/i.test(both) ? 1 : /\bnews\b/i.test(both) ? 2 : -1;
    if (rank < 0) continue;
    const url = resolve(m[1], base);
    if (url && sameSite(new URL(url).hostname, baseHost)) found.push({ url, rank });
  }
  found.sort((a, b) => a.rank - b.rank);
  return found[0]?.url ?? null;
}

// ---------------------------------------------------------------- where a company's site comes from

const NOT_COMPANY_SITE = /(^|\.)(sec\.gov|prnewswire\.com|businesswire\.com|globenewswire\.com|accesswire\.com|accessnewswire\.com|newsfilecorp\.com|newswire\.ca|nasdaq\.com|nyse\.com|otcmarkets\.com|twitter\.com|x\.com|linkedin\.com|facebook\.com|youtube\.com|instagram\.com|google\.com|cision\.com|edgar-online\.com|investing\.com|yahoo\.com)$/i;

const originOf = (raw: string): string | null => {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    if (!u.hostname.includes(".") || NOT_COMPANY_SITE.test(u.hostname)) return null;
    return `https://${u.hostname.toLowerCase()}/`;
  } catch {
    return null;
  }
};

/** The site in the SEC's record of a company (data.sec.gov submissions: website, else investorWebsite). */
export function siteFromSubmissions(json: unknown): string | null {
  const j = (json ?? {}) as { website?: unknown; investorWebsite?: unknown };
  return originOf(typeof j.website === "string" ? j.website : "") ?? originOf(typeof j.investorWebsite === "string" ? j.investorWebsite : "");
}

/** The company's own site from the "About" paragraph of its release (a www. or https:// address, never a wire's). */
export function siteFromText(text: string): string | null {
  const s = String(text ?? "");
  const at = s.search(/\bAbout [A-Z][^\n]{0,80}/g);
  const part = at >= 0 ? s.slice(at, at + 2500) : s;
  for (const m of part.matchAll(/(^|[^@\w.])((?:https?:\/\/)?www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+|https?:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)) {
    const o = originOf(m[2].replace(/[.,;)]+$/, ""));
    if (o) return o;
  }
  return null;
}

/** A refusal: 403, 418, 429 or 451, or a bot check served in place of the page. */
export function isRefusal(status: number, body: string): boolean {
  if ([403, 418, 429, 451].includes(status)) return true;
  return /<title>\s*just a moment|cf-chl-|challenge-platform|cf_chl_opt|attention required! \| cloudflare|verify you are human|captcha/i.test(String(body ?? "").slice(0, 20_000));
}
