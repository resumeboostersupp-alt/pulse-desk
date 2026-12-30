// New filings the same day (earn2, 2026-12-30; research/earn/round2.md): the pure rules. No request, no store.
//
// Two of the SEC's own published files say who filed, so no company is asked on the off chance:
//   the feed   www.sec.gov/Archives/edgar/xbrlrss.all.xml: the newest 100 to 200 papers that carry tagged data (every
//              8-K, 10-Q, 10-K and 20-F has a tagged cover page), written anew every ten minutes while the SEC is open
//   the index  www.sec.gov/Archives/edgar/daily-index: every paper of a day, put out that evening (about 22:00 New York)
// The feed is early and can miss papers on a busy afternoon; the index is complete and closes the gaps the same night.
// The SEC's "latest filings" page (/cgi-bin/browse-edgar) is not used: its robots.txt is reported to bar /cgi-bin.
// SHAPES ARE FROM THE SEC'S DOCUMENTATION, NOT A LIVE ANSWER: sec.gov is never asked from the builders' machine.
import { KEPT_FORMS } from "../history/digest.ts";
import { kindOf } from "./define.ts";
import { isSession, newYorkNow } from "../nyse-calendar.ts";

export const FEED_URL = "https://www.sec.gov/Archives/edgar/xbrlrss.all.xml";
/** The papers looked for: results and news, yearly and quarterly reports, foreign companies' papers, late notices. */
export const NEW_FORMS = /^(8-K|10-Q|10-QT|10-K|10-KT|6-K|20-F|NT 10-K|NT 10-Q)(\/A)?$/;
/** Looked for, and of a kind the site keeps: a paper the store would drop could never be found and would read as a gap. */
export const wanted = (form: string): boolean => NEW_FORMS.test(form) && (KEPT_FORMS.test(form) || kindOf(form, "") != null);
/** The five kinds the lateness is measured on. */
export const FIVE = ["8-K", "10-Q", "10-K", "6-K", "20-F"] as const;

export type Seen = { cik: string; accession: string; form: string };
const ACC = /^\d{10}-\d{2}-\d{6}$/;
const tag = (item: string, name: string): string => new RegExp(`<(?:[a-z]+:)?${name}[^>]*>\\s*(?:<!\\[CDATA\\[)?([^<\\]]*)`, "i").exec(item)?.[1].trim() ?? "";

/** The feed -> its papers of the forms above. `items` counts every entry, so a changed shape is seen (items but none read). */
export function parseFeed(xml: string): { items: number; read: number; rows: Seen[] } {
  const out = new Map<string, Seen>();
  let items = 0, read = 0;
  for (const m of String(xml ?? "").matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    items++;
    const accession = tag(m[0], "accessionNumber"), cik = tag(m[0], "cikNumber"), form = tag(m[0], "formType").toUpperCase();
    if (!ACC.test(accession) || !/^\d{1,10}$/.test(cik) || !Number(cik) || !form) continue;
    read++;
    const c = String(Number(cik));
    if (wanted(form)) out.set(`${accession}|${c}`, { cik: c, accession, form });
  }
  return { items, read, rows: [...out.values()] };
}

// ---------------------------------------------------------------- when to ask
/** The SEC is open for papers 6:00 to 22:00 New York on weekdays; the feed is asked until half an hour after. */
export function feedOpen(now: number): boolean {
  const { day, minute } = newYorkNow(now);
  const wd = new Date(`${day}T12:00:00Z`).getUTCDay();
  return wd >= 1 && wd <= 5 && minute >= 6 * 60 && minute <= 22 * 60 + 30;
}
/** The feed is a new file every ten minutes; one look a window is enough and a second call in the same window asks nothing. */
export const FEED_AGAIN_MS = 15 * 60_000;

const add = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const INDEX_FROM_MIN = 22 * 60;
/** How many days back the first run looks: the lists were read once a week until now. */
export const FIRST_DAYS = 8;
/**
 * The weekdays whose index is not read yet and may be out: after `last`, up to the newest market session whose evening has
 * come (22:00 New York). A weekday with no session (a holiday, or Good Friday, when the SEC works) is looked for only once
 * a later session's index is due, so a closed day is never asked about on its own. Oldest first.
 */
export function indexDays(now: number, last: string | null): string[] {
  const { day, minute } = newYorkNow(now);
  let newest = minute >= INDEX_FROM_MIN ? day : add(day, -1);
  for (let i = 0; i < 10 && !isSession(newest); i++) newest = add(newest, -1);
  const out: string[] = [];
  for (let d = last ? add(last, 1) : add(newest, -FIRST_DAYS + 1); d <= newest && out.length < 15; d = add(d, 1)) {
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (wd >= 1 && wd <= 5) out.push(d);
  }
  return out;
}
/** The folder of a day's index is looked at again after this long when the day was not in it yet. */
export const INDEX_AGAIN_MS = 25 * 60_000;
const INDEX_ROOT = "https://www.sec.gov/Archives/edgar/daily-index/";
/**
 * The folders above a quarter's, from the top, with the name each must hold before the next is asked. The SEC answers a
 * missing file with 403, which reads as a refusal and stops every SEC reader for a day, and a new quarter's folder is
 * missing until its first index is out.
 */
export function foldersAbove(day: string): Array<{ url: string; must: string }> {
  const year = day.slice(0, 4), quarter = `QTR${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
  return [{ url: `${INDEX_ROOT}index.json`, must: year }, { url: `${INDEX_ROOT}${year}/index.json`, must: quarter }];
}
/** The names in a folder's listing (a folder may carry a slash at its end), or null when it is not a listing. */
export function folderNames(json: unknown): Set<string> | null {
  const items = (json as { directory?: { item?: unknown } } | null)?.directory?.item;
  return Array.isArray(items) ? new Set(items.map((i) => String((i as { name?: unknown })?.name ?? "").replace(/\/$/, "")).filter(Boolean)) : null;
}

// ---------------------------------------------------------------- what is still to be found in a company's list
export type Due = { c: string; a: string; f: string; /** first noticed */ at: string; by: "feed" | "index"; /** lists read that did not hold it yet */ t: number };
/** A paper its company's list has not shown after this many reads is a gap: kept, named by the alarm, not asked again. */
export const MOST_READS = 6;
export function addDue(due: readonly Due[], rows: readonly Seen[], by: Due["by"], at: string): Due[] {
  const have = new Set(due.map((d) => d.a));
  const out = [...due];
  for (const r of rows) if (!have.has(r.accession)) { have.add(r.accession); out.push({ c: r.cik, a: r.accession, f: r.form, at, by, t: 0 }); }
  return out;
}
/** The companies whose list to read, newest notice first, those read before without luck last. */
export function listOrder(due: readonly Due[]): string[] {
  const open = due.filter((d) => d.t < MOST_READS).sort((x, y) => x.t - y.t || (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
  return [...new Set(open.map((d) => d.c))];
}

// ---------------------------------------------------------------- the state kept between runs (kv "filings-new")
export type Counts = { feed: number; index: number; lists: number; papers: number; lastYear: number };
export const noCounts = (): Counts => ({ feed: 0, index: 0, lists: 0, papers: 0, lastYear: 0 });
export type NewState = {
  ranAt?: string;
  feed?: { at: string; items: number; read: number; ours: number };
  /** The SEC turned the feed's address down then: it is not asked again until the switch is set again. */
  feedRefused?: string;
  lastDay?: string;
  /** The quarter's folder known to exist, and when a day was last looked for in it in vain. */
  folder?: string; lookedAt?: string;
  /** Papers of ours each day's index named, and how many of them the site already held then. */
  days?: Record<string, { named: number; held: number; at: string }>;
  noIndex?: string[];
  due?: Due[];
  /** Requests to the SEC by UTC day and what they were for. */
  asked?: Record<string, Counts>;
};
const lastKeys = <T,>(o: Record<string, T>, n: number): Record<string, T> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, n));
/** What is worth keeping: two weeks of days, and no more gaps than an alarm can name. */
export function trimmed(s: NewState, now: number): NewState {
  const old = new Date(now - 14 * 86_400_000).toISOString();
  return { ...s, days: lastKeys(s.days ?? {}, 14), asked: lastKeys(s.asked ?? {}, 14), noIndex: (s.noIndex ?? []).slice(-10), due: (s.due ?? []).filter((d) => d.at >= old).slice(-5000) };
}

// ---------------------------------------------------------------- lateness and gaps, judged
export type Lateness = {
  on: boolean; since: string | null; paused: boolean; full: boolean;
  /** Hours from the SEC taking a paper in to its row on the site, papers of the five kinds. */
  listed: { n: number; median: number | null; worst: number | null; which: string | null };
  /** The same to its text being read here (reports and results releases). */
  read: { n: number; median: number | null; worst: number | null; which: string | null };
  /** Reports and releases listed but not read for a day or more. */
  unreadOverADay: number;
  /** Named by the SEC a day or more ago and still not on the site. */
  gaps: number; gapNames: string[];
  ranAt: string | null; lastDay: string | null; indexBehind: number; feedUnreadable: boolean; feedRefused: boolean;
  /** Papers whose time falls outside the SEC's opening hours: the clock is being read wrong. */
  outsideHours: number;
};
export const LIMITS = { runHours: 6, medianRed: 12, medianAmber: 3, worstAmber: 80, least: 20, gapsRed: 1, unreadRed: 50, unreadAmber: 1, indexBehindRed: 3 } as const;
export const hoursWords = (h: number): string => (h < 1 ? `${Math.max(1, Math.round(h * 60))} minutes` : h < 48 ? `${h < 10 ? Math.round(h * 10) / 10 : Math.round(h)} hours` : `${Math.round(h / 24)} days`);

export function judgeLateness(l: Lateness, now: number): { level: "green" | "amber" | "red"; text: string } {
  if (!l.on) return { level: "green", text: "The reader of new filings is off: a company's list is read about once a week." };
  const said = l.listed.n && l.listed.median != null && l.listed.worst != null
    ? `Half of the ${l.listed.n} new filings since ${l.since?.slice(0, 10)} were here within ${hoursWords(l.listed.median)}; the slowest${l.listed.which ? ` (${l.listed.which})` : ""} took ${hoursWords(l.listed.worst)}.`
    : "No new filing has come in since the reader was switched on.";
  if (l.paused) return { level: "amber", text: `New filings wait: the SEC turned a request down and every reader rests for a day. ${said}` };
  const red: string[] = [], amber: string[] = [];
  const ran = l.ranAt ? (now - Date.parse(l.ranAt)) / 3600_000 : null;
  // Just switched on: nothing has run yet, and that is not a fault for the first hours.
  const age = l.since ? (now - Date.parse(l.since)) / 3600_000 : null;
  if (l.full) red.push("The room for filings is full, so no new paper is read.");
  if (ran == null ? (age ?? 0) > LIMITS.runHours : ran > LIMITS.runHours) red.push(ran == null ? "The reader of new filings has not run since it was switched on." : `The reader of new filings last ran ${hoursWords(ran)} ago.`);
  if (l.gaps >= LIMITS.gapsRed) red.push(`${l.gaps} filing${l.gaps === 1 ? "" : "s"} the SEC named over a day ago ${l.gaps === 1 ? "is" : "are"} still not here${l.gapNames.length ? ` (${l.gapNames.join(", ")})` : ""}.`);
  if (l.indexBehind >= LIMITS.indexBehindRed) red.push(`The SEC's list of each day's filings has not been read for ${l.indexBehind} weekdays, so gaps cannot be seen.`);
  if (l.outsideHours > 0 && l.outsideHours * 50 > l.listed.n) red.push(`${l.outsideHours} filings carry a time when the SEC is closed: its clock is being read wrong.`);
  const many = l.listed.n >= LIMITS.least;
  if (many && (l.listed.median ?? 0) > LIMITS.medianRed) red.push("That is later than the same day.");
  else if (many && (l.listed.median ?? 0) > LIMITS.medianAmber) amber.push("That is slower than usual.");
  if (l.unreadOverADay >= LIMITS.unreadRed) red.push(`${l.unreadOverADay} reports and releases have waited over a day to be read.`);
  else if (l.unreadOverADay >= LIMITS.unreadAmber) amber.push(`${l.unreadOverADay} report${l.unreadOverADay === 1 ? " or release has" : "s and releases have"} waited over a day to be read.`);
  // A foreign company's paper of a Friday evening is named only in Monday evening's index: three days is the slowest usual way.
  if ((l.listed.worst ?? 0) > LIMITS.worstAmber) amber.push("The slowest came later than a weekend explains.");
  if (l.feedRefused) amber.push("The SEC turned down the feed of the newest filings, so filings arrive in the evening only.");
  else if (l.feedUnreadable) amber.push("The SEC's feed of the newest filings came in a shape the site cannot read, so filings arrive in the evening only.");
  return { level: red.length ? "red" : amber.length ? "amber" : "green", text: [...red, said, ...amber].join(" ") };
}
