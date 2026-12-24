// Trading halts and pauses in US-listed stocks, from Nasdaq Trader's public halts feed (pure part; the collector and
// loader are in halts.server.ts).
//
// THE FEED. GET https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts answers RSS 2.0 XML (content-type text/xml, a
// byte-order mark before the declaration). Read once on 2026-12-02 (saved in data/fixtures/nasdaq-halts/): 85 items,
// 67 dated that day, the rest older halts that had not been lifted (one dated 2019) plus two-day-old news halts whose
// restart fell on that day. So the feed is "today's halts plus every halt still open", not a full day's history.
// Each item carries its fields as ndaq:* elements: HaltDate (MM/DD/YYYY), HaltTime (HH:MM:SS, sometimes .mmm),
// IssueSymbol, IssueName, Market (seen: NASDAQ, NYSE, NYSE Arca, AMEX, "Non NASDAQ"), ReasonCode,
// PauseThresholdPrice (empty in every item read), ResumptionDate, ResumptionQuoteTime, ResumptionTradeTime (all three
// empty while a halt is open). The feed and the field page do not name a time zone; the times line up with New York
// time (pauses from 09:30 to 15:59, news halts at 19:50 after the close), so they are read as New York time. UNVERIFIED.
//
// REASON CODES. The words below rewrite Nasdaq Trader's own published list ("Trade Halt Codes", saved in the fixtures
// folder on 2026-12-02) in everyday language. A code not on that list is shown as "reason code X".
//
// POINT IN TIME. The halt time is when the exchange stopped trading; the time this site first saw the row is stored
// beside it and never changed (firstSeen). Nothing here has been tested for what a stock does after a halt.

export const HALTS_HOST = "www.nasdaqtrader.com";
export const HALTS_URL = `https://${HALTS_HOST}/rss.aspx?feed=tradehalts`;
/** estimates.kind for one stored halt; subject = symbol, slot = `${haltDate}T${haltTime}`. */
export const HALT_KIND = "halt";
/** Stored halts are kept this many days after this site first saw them (unless still listed in the feed). */
export const HALT_KEEP_DAYS = 60;
/** Reads: at most once every 5 minutes in the trading day, once an hour otherwise. */
export const READ_EVERY_TRADING_MS = 5 * 60_000;
export const READ_EVERY_QUIET_MS = 60 * 60_000;

export type HaltGroup = "pause" | "news" | "regulator" | "market-wide" | "listing" | "restart" | "other";

/** Plain words for each code on Nasdaq Trader's published list, and a rough group for display. */
export const REASON_CODES: Record<string, { words: string; group: HaltGroup }> = {
  T1: { words: "waiting for company news to come out", group: "news" },
  T2: { words: "company news is being released", group: "news" },
  T3: { words: "the news is out and restart times have been set", group: "news" },
  T5: { words: "a pause after the price moved 10% or more within five minutes", group: "pause" },
  T6: { words: "unusual trading that Nasdaq thinks may come from a system fault", group: "regulator" },
  T7: { words: "quotes are back but trading is still paused", group: "pause" },
  T8: { words: "a fund was halted because what it holds stopped trading", group: "other" },
  T12: { words: "Nasdaq asked the company for more information", group: "regulator" },
  H4: { words: "the company does not meet Nasdaq's listing rules", group: "regulator" },
  H9: { words: "the company is behind on the filings it must make", group: "regulator" },
  H10: { words: "the SEC suspended trading in the stock", group: "regulator" },
  H11: { words: "a regulatory concern, together with another market", group: "regulator" },
  O1: { words: "an operations halt", group: "other" },
  IPO1: { words: "a new listing that has not started trading yet", group: "listing" },
  M1: { words: "a corporate action", group: "other" },
  M2: { words: "no quote is available", group: "other" },
  LUDP: { words: "a short automatic pause after a sharp price move", group: "pause" },
  LUDS: { words: "a short automatic pause after a sharp price move (the kind Nasdaq calls a straddle condition)", group: "pause" },
  MWC1: { words: "the whole market was halted (level 1)", group: "market-wide" },
  MWC2: { words: "the whole market was halted (level 2)", group: "market-wide" },
  MWC3: { words: "the whole market was halted (level 3)", group: "market-wide" },
  MWC0: { words: "a whole-market halt carried over from the day before", group: "market-wide" },
  MWCQ: { words: "the whole market is restarting after a market-wide halt", group: "restart" },
  R4: { words: "listing questions were resolved and trading is to restart", group: "restart" },
  R9: { words: "the missing filings were made and trading is to restart", group: "restart" },
  C3: { words: "the expected company news is not coming and trading is to restart", group: "restart" },
  C4: { words: "a listing-rules halt ended and trading is to restart", group: "restart" },
  C9: { words: "a listing-rules halt ended after filings were made and trading is to restart", group: "restart" },
  C11: { words: "another regulator ended its halt and trading is to restart", group: "restart" },
  R1: { words: "a new issue is available to trade", group: "listing" },
  R2: { words: "the issue is available to trade", group: "listing" },
  IPOQ: { words: "a new listing is open for quotes", group: "listing" },
  IPOE: { words: "a new listing's opening window was extended", group: "listing" },
  M: { words: "a short automatic pause after a sharp price move, in a stock listed on another exchange", group: "pause" },
  D: { words: "the stock is being removed from the quote listings", group: "listing" },
};

/** The plain-words reason. An empty code is Nasdaq's "reason not available". */
export function reasonWords(code: string): string {
  const c = code.trim().toUpperCase();
  if (!c) return "no reason given";
  return REASON_CODES[c]?.words ?? `reason code ${c}`;
}

export function reasonGroup(code: string): HaltGroup {
  return REASON_CODES[code.trim().toUpperCase()]?.group ?? "other";
}

export type Resumption = {
  /** YYYY-MM-DD, New York. */
  date: string;
  /** HH:MM:SS, New York; quotes may restart before trades. Null when blank. */
  quoteTime: string | null;
  tradeTime: string | null;
  /** The trade restart as UTC ISO, or the quote restart when no trade time is given. */
  at: string | null;
};

export type Halt = {
  /** `${symbol}|${haltDate}T${haltTime}`, unique per halt. */
  key: string;
  symbol: string;
  name: string;
  market: string;
  code: string;
  /** YYYY-MM-DD, New York. */
  haltDate: string;
  /** HH:MM:SS or HH:MM:SS.mmm, New York, as the feed gives it. */
  haltTime: string;
  /** The halt moment as UTC ISO. */
  haltAt: string;
  pauseThreshold: number | null;
  resumption: Resumption | null;
};

export type HaltFeed = { pubDate: string | null; numItems: number | null; halts: Halt[] };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}

function field(item: string, name: string): string {
  const m = item.match(new RegExp(`<ndaq:${name}\\s*>([\\s\\S]*?)</ndaq:${name}>`));
  return m ? decodeXml(m[1]).trim() : "";
}

/** MM/DD/YYYY -> YYYY-MM-DD, or null. */
export function usDate(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [mo, d, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  // A day that does not exist (02/31) would roll over into the next month; refuse it instead.
  if (new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** HH:MM:SS with optional fraction, or null. */
export function clockTime(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})(\.\d{1,3})?$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59 || Number(m[3]) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}:${m[3]}${m[4] ?? ""}`;
}

const NY_PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short", hourCycle: "h23" });

function nyParts(ms: number): Record<string, string> {
  return Object.fromEntries(NY_PARTS.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
}

/** New York calendar day (YYYY-MM-DD), minutes since midnight and whether it is a weekday, at a moment. */
export function nyClock(ms: number): { day: string; minutes: number; weekday: boolean } {
  const p = nyParts(ms);
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: p.weekday !== "Sat" && p.weekday !== "Sun" };
}

/** A New York wall-clock moment (YYYY-MM-DD, HH:MM:SS[.mmm]) as UTC ISO. Handles daylight saving. */
export function nyToUtc(day: string, time: string): string | null {
  const d = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const t = time.match(/^(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/);
  if (!d || !t) return null;
  const msPart = t[4] ? Number(t[4].padEnd(3, "0")) : 0;
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]), Number(t[3]), msPart);
  const offsetAt = (ms: number) => {
    const p = nyParts(ms);
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - Math.floor(ms / 1000) * 1000;
  };
  let guess = wall - offsetAt(wall);
  guess = wall - offsetAt(guess);
  return new Date(guess).toISOString();
}

/** True when the text is the halts RSS feed (and not, say, a challenge page). */
export function looksLikeHaltFeed(text: string): boolean {
  const head = text.replace(/^\uFEFF/, "").slice(0, 600);
  return /<rss[\s>]/i.test(head) && /nasdaqtrader/i.test(head);
}

/**
 * What one answer means. "refused": a 403, 418, 429 or 451, a redirect, a challenge (cf-mitigated) or a web page in
 * place of the feed with a 2xx/4xx status (a block) - the host is paused and nothing else is tried. "failed": anything
 * else that is not the feed (a server error, an empty body) - tried again at the next allowed time. "feed": parse it.
 *
 * audit20: a server error (5xx) is "failed" even when its body is a web page. At 06:07Z on 2026-12-24 one web-page
 * answer (1 of about 45 that day) paused this host by hand-clear-only for the halts reader and the daily symbol files
 * together, while the request meter, which counts refusals by status (403, 418, 429, 451) or challenge header, counted
 * 0 refusals and 1 server failure for the host that day. A 5xx page is the host's own error page, not a turn-away;
 * the symbol files' reader (symbol-master.ts symbolAnswer) already pauses only on a web page sent with a 200. A
 * challenge sent with a 5xx still pauses (`challenge`, from the cf-mitigated header).
 */
export function answerVerdict(status: number, contentType: string, text: string, challenge = false): "feed" | "refused" | "failed" {
  if (challenge || status === 403 || status === 418 || status === 429 || status === 451 || (status >= 300 && status < 400)) return "refused";
  if (status >= 500) return "failed";
  if (/text\/html/i.test(contentType) || /^\s*<(!doctype|html)/i.test(text.replace(/^\uFEFF/, ""))) return "refused";
  if (status !== 200) return "failed";
  return looksLikeHaltFeed(text) ? "feed" : "failed";
}

/** Every item in the feed. Items without a symbol, a halt date or a halt time are left out. */
export function parseHaltFeed(xml: string): HaltFeed {
  const text = xml.replace(/^\uFEFF/, "");
  const channelHead = text.split("<item>")[0] ?? "";
  const pub = channelHead.match(/<pubDate>([^<]*)<\/pubDate>/)?.[1];
  const pubMs = pub ? Date.parse(pub) : NaN;
  const n = Number(channelHead.match(/<ndaq:numItems>\s*(\d+)\s*<\/ndaq:numItems>/)?.[1]);
  const halts: Halt[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = m[1];
    const symbol = (field(item, "IssueSymbol") || decodeXml(item.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "").trim()).toUpperCase();
    const haltDate = usDate(field(item, "HaltDate"));
    const haltTime = clockTime(field(item, "HaltTime"));
    if (!symbol || !haltDate || !haltTime) continue;
    const haltAt = nyToUtc(haltDate, haltTime);
    if (!haltAt) continue;
    const key = `${symbol}|${haltDate}T${haltTime}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const rDate = usDate(field(item, "ResumptionDate"));
    const quoteTime = clockTime(field(item, "ResumptionQuoteTime"));
    const tradeTime = clockTime(field(item, "ResumptionTradeTime"));
    const restartTime = tradeTime ?? quoteTime;
    const threshold = Number(field(item, "PauseThresholdPrice").replace(/[$,]/g, ""));
    halts.push({
      key,
      symbol,
      name: field(item, "IssueName"),
      market: field(item, "Market"),
      code: field(item, "ReasonCode").toUpperCase(),
      haltDate,
      haltTime,
      haltAt,
      pauseThreshold: field(item, "PauseThresholdPrice") && Number.isFinite(threshold) && threshold > 0 ? threshold : null,
      resumption: rDate ? { date: rDate, quoteTime, tradeTime, at: restartTime ? nyToUtc(rDate, restartTime) : null } : null,
    });
  }
  return { pubDate: Number.isFinite(pubMs) ? new Date(pubMs).toISOString() : null, numItems: Number.isFinite(n) ? n : null, halts };
}

/** The trading day for read pacing: weekdays 4:00 a.m. to 8:00 p.m. New York time, when US stocks can trade at all. */
export function inTradingDay(ms: number): boolean {
  const c = nyClock(ms);
  return c.weekday && c.minutes >= 4 * 60 && c.minutes < 20 * 60;
}

export function readEveryMs(ms: number): number {
  return inTradingDay(ms) ? READ_EVERY_TRADING_MS : READ_EVERY_QUIET_MS;
}

/** A halt as stored: the feed's fields plus when this site first saw it, and first saw its restart time. */
export type StoredHalt = Halt & { firstSeen: string; resumptionFirstSeen: string | null };

/** "15:59:38.080" -> "3:59 p.m." */
export function clockWords(time: string): string {
  const m = time.match(/^(\d{2}):(\d{2})/);
  if (!m) return time;
  const h = Number(m[1]);
  const suffix = h < 12 ? "a.m." : "p.m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${suffix}`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-12-02" -> "2 December 2026", or without the year when it is the given year. */
export function dayWords(day: string, thisYear?: string): string {
  const m = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return day;
  const base = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}`;
  return thisYear === m[1] ? base : `${base} ${m[1]}`;
}

/** The sentence for a halt with no restart time. It is about the last read, not about now. */
export const NO_RESTART_WORDS = "No restart time had been posted when this site last read the feed.";

/**
 * One sentence about the restart time the exchange posted, in plain words. It reports the posted time ("was set to"),
 * not that trading did restart, which the feed does not say. Code D (the stock is being removed from the quote
 * listings) comes with a placeholder time of 00:00:01 in the real feed, so for it only the date is given and it is
 * said plainly that this is not a restart.
 */
export function restartWords(h: Halt, today: string, nowMs?: number): string {
  const r = h.resumption;
  if (!r) return NO_RESTART_WORDS;
  const year = today.slice(0, 4);
  if (h.code.trim().toUpperCase() === "D") return `The feed gives ${dayWords(r.date, year)} as the date this takes effect. That is not a time when trading restarts.`;
  const on = r.date === today ? "" : ` on ${dayWords(r.date, year)}`;
  // A posted restart still in the future is "due"; one in the past was "set to" happen.
  const due = nowMs != null && r.at != null && Date.parse(r.at) > nowMs;
  if (r.tradeTime && r.quoteTime && r.quoteTime.slice(0, 5) !== r.tradeTime.slice(0, 5)) {
    return due ? `Quotes are due to restart at ${clockWords(r.quoteTime)} and trading at ${clockWords(r.tradeTime)}${on}, New York time.` : `Quotes were set to restart at ${clockWords(r.quoteTime)} and trading at ${clockWords(r.tradeTime)}${on}, New York time.`;
  }
  const t = r.tradeTime ?? r.quoteTime;
  if (!t) return `A restart date of ${dayWords(r.date, year)} was posted without a time.`;
  return due ? `Trading is due to restart at ${clockWords(t)}${on}, New York time.` : `Trading was set to restart at ${clockWords(t)}${on}, New York time.`;
}

/**
 * One spelling for a symbol, so the feed's class shares ("BRK.B") match the site's list ("BRK-B"). Upper case, with
 * dots, slashes and spaces turned into dashes.
 */
export function symbolKey(s: string): string {
  return s.trim().toUpperCase().replace(/[./ ]/g, "-");
}

/** Why the host was paused, as words that finish the sentence "On <time> the feed ...". */
export function refusalWhy(status: number, challenge = false): string {
  if (challenge) return `sent a challenge page (status ${status})`;
  if (status === 403) return "refused the request (status 403)";
  if (status === 418 || status === 451) return `refused the request (status ${status})`;
  if (status === 429) return "asked this site to slow down (status 429)";
  if (status >= 300 && status < 400) return `sent the request somewhere else (status ${status})`;
  return "answered with a web page instead of the feed";
}

/** Newest halt first. */
export function newestFirst<T extends Pick<Halt, "haltAt" | "symbol">>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => (a.haltAt < b.haltAt ? 1 : a.haltAt > b.haltAt ? -1 : a.symbol.localeCompare(b.symbol)));
}

/**
 * A plain-words note for one stock, from the halts this site has stored for it (any order). Null when there are none.
 * It says what happened and when, as of the site's last read; it says nothing about what the price will do. The
 * symbol may be spelled either way ("BRK-B" or "BRK.B").
 */
/**
 * sig6: while the reader is paused (a refusal), a halt with no posted restart cannot be followed. Said with the time
 * reading stopped, so a stock beside a buy reading is not left looking halted for good. `pausedAt` is an ISO time.
 */
export function pausedRestartWords(pausedAt: string, nowMs: number): string {
  const t = Date.parse(pausedAt);
  if (!Number.isFinite(t)) return NO_RESTART_WORDS;
  const at = nyClock(t);
  const hh = String(Math.floor(at.minutes / 60)).padStart(2, "0");
  const mm = String(at.minutes % 60).padStart(2, "0");
  return `No restart time had been posted when this site last read the feed. Reading has been paused since ${dayWords(at.day, nyClock(nowMs).day.slice(0, 4))} at ${clockWords(`${hh}:${mm}:00`)} New York time (the feed refused this site), so a later restart is not known here.`;
}

export function haltNote(symbol: string, rows: readonly StoredHalt[], nowMs: number, countSince: string | null, pausedAt: string | null = null): string | null {
  const mine = newestFirst(rows.filter((r) => symbolKey(r.symbol) === symbolKey(symbol)));
  if (!mine.length) return null;
  const today = nyClock(nowMs).day;
  const year = today.slice(0, 4);
  const last = mine[0];
  const when = last.haltDate === today ? "today" : `on ${dayWords(last.haltDate, year)}`;
  let note =
    last.resumption == null
      ? `Trading in ${symbol} was stopped ${when} at ${clockWords(last.haltTime)} New York time: ${reasonWords(last.code)}. ${pausedAt ? pausedRestartWords(pausedAt, nowMs) : NO_RESTART_WORDS}`
      : `Trading in ${symbol} was stopped ${when} at ${clockWords(last.haltTime)} New York time: ${reasonWords(last.code)}. ${restartWords(last, today, nowMs)}`;
  // `rows` must hold every stored halt since `countSince` for this symbol, so the count and its start date agree.
  if (mine.length > 1) note += ` This site has recorded ${mine.length} stops for it${countSince ? ` since ${dayWords(countSince, year)}` : ""}.`;
  return note;
}
