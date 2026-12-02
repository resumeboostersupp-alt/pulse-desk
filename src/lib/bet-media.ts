// What recent headlines say about a question on an exchange. Pure text handling, kept apart from the fetching
// so it can be tested. Nothing here is a forecast of this site's: it counts what news outlets printed.

export type MediaItem = { title: string; outlet: string; url: string; date: string };
export type MediaRead = {
  /** Headlines found in the window, and how many different outlets printed them. */
  found: number;
  outlets: number;
  days: number;
  /** For a question with named outcomes: how many headlines name each, most first. `calls` are those that also use a forecasting word. */
  named: Array<{ label: string; headlines: number; calls: number }>;
  /** For a yes-or-no question: headlines using words that say it is likely, and words that say it is not. */
  likely: number;
  unlikely: number;
  /** Up to eight headlines, those making a call first, newest first within each. */
  headlines: Array<MediaItem & { call: boolean }>;
  at: string;
};

const STOP = new Set("will the a an of in on at by to for be is are was who what which when where how and or than from with before after next this that does do did have has its it as win wins".split(" "));

/** The words of a question worth searching news for: its names and nouns, without the question's scaffolding. */
export function queryFor(title: string): string {
  const words = title.replace(/[^\p{L}\p{N}\s.'’&%$-]/gu, " ").split(/\s+/).filter((w) => w && !STOP.has(w.toLowerCase()));
  return words.slice(0, 9).join(" ");
}

const text = (s: string) => s.replace(/<!\[CDATA\[(.*?)\]\]>/gs, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/<[^>]+>/g, "").trim();

/** Items of a news search feed. The feed writes each title as "Headline - Outlet". */
export function parseFeed(xml: string): MediaItem[] {
  const out: MediaItem[] = [];
  for (const m of xml.matchAll(/<item>(.*?)<\/item>/gs)) {
    const pick = (tag: string) => text(m[1].match(new RegExp(`<${tag}[^>]*>(.*?)</${tag}>`, "s"))?.[1] ?? "");
    const outlet = pick("source");
    let title = pick("title");
    if (outlet && title.endsWith(` - ${outlet}`)) title = title.slice(0, -outlet.length - 3);
    const url = pick("link");
    const when = Date.parse(pick("pubDate"));
    if (!title || !/^https:\/\//.test(url) || !Number.isFinite(when)) continue;
    out.push({ title, outlet: outlet || "Unknown outlet", url, date: new Date(when).toISOString() });
  }
  return out;
}

const CALL = /\b(predict\w*|forecast\w*|project\w*|expect\w*|favou?r\w*|likely|unlikely|odds|poised|set to|on track|front-?runner|leads?|leading|ahead|poll\w*|bets? on|tipped|outlook)\b/i;
// "will" is left out: it opens nearly every question headline ("Will X win?") and says nothing about which way.
const LIKELY = /\b(likely|expected to|set to|poised to|on track|favou?red to|odds-on|all but certain|imminent)\b/i;
const UNLIKELY = /\b(unlikely|won'?t|will not|doubt\w*|rules? out|ruled out|no longer|long shot|slim|fading|off the table|not expected)\b/i;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** How a headline would have to mention an outcome: its whole label, or for a person's name, the surname. */
export function mentions(label: string): RegExp | null {
  const clean = label.trim();
  if (clean.length < 3 || /^(yes|no|other|none|another .*|someone else|field)$/i.test(clean)) return null;
  const parts = clean.split(/\s+/);
  const last = parts.at(-1) ?? "";
  // A surname is how headlines name a person; a place's last word ("City") or a number alone would match anything.
  const GENERIC = /^(City|State|United|Party|Club|County|Republic|Kingdom|Island|Islands|Bay|York|Angeles|Rate|Rates|Points)$/;
  const surname = parts.length === 2 && /^\p{Lu}\p{L}{3,}$/u.test(last) && /^\p{Lu}\p{L}+$/u.test(parts[0]) && !GENERIC.test(last) ? last : null;
  return new RegExp(`(?<![\\p{L}\\p{N}])(${escape(clean)}${surname ? `|${escape(surname)}` : ""})(?![\\p{L}\\p{N}])`, "iu");
}

export function readMedia(items: MediaItem[], labels: string[], now: number, days = 14): MediaRead {
  const since = now - days * 86400000;
  const seen = new Set<string>();
  const fresh = items
    .filter((i) => Date.parse(i.date) >= since && Date.parse(i.date) <= now + 86400000)
    .filter((i) => {
      const key = i.title.toLowerCase().replace(/\W+/g, " ").trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const named = [...new Set(labels)]
    .map((label) => ({ label, re: mentions(label) }))
    .filter((x): x is { label: string; re: RegExp } => x.re != null)
    .map(({ label, re }) => {
      const hit = fresh.filter((i) => re.test(i.title));
      return { label, headlines: hit.length, calls: hit.filter((i) => CALL.test(i.title)).length };
    })
    .filter((x) => x.headlines > 0)
    .sort((a, b) => b.calls - a.calls || b.headlines - a.headlines)
    .slice(0, 6);
  const flagged = fresh.map((i) => ({ ...i, call: CALL.test(i.title) }));
  return {
    found: fresh.length,
    outlets: new Set(fresh.map((i) => i.outlet)).size,
    days,
    named,
    likely: fresh.filter((i) => LIKELY.test(i.title) && !UNLIKELY.test(i.title)).length,
    unlikely: fresh.filter((i) => UNLIKELY.test(i.title)).length,
    headlines: [...flagged.filter((i) => i.call), ...flagged.filter((i) => !i.call)].slice(0, 8),
    at: new Date(now).toISOString(),
  };
}
