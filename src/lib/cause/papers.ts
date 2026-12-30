// cause3 (2026-12-30-cause3-companies-own-words): the companies' own news papers, 8-Ks that are not results. Pure: which
// papers are read, the one address that holds all of a paper, what is taken from it, and how little of it is kept.
//
// One request a paper. The SEC keeps each filing whole in one text file, named in its own daily index as
// edgar/data/<number>/<accession>.txt: a head with the minute it was taken in, then the main paper, then its exhibits in
// order. The press release (exhibit 99) is read from that file and the rest is not waited for. The index page and the
// release apart would be two requests, with the main paper three.
// THE SHAPE IS FROM THE SEC'S DOCUMENTATION, not from a live answer: sec.gov is never asked from the builders' machine.
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { HELD_BACK } from "../rise/rises.ts";
import { folderUrl, htmlToText, itemSections } from "../smalldeals/edgar.ts";
import { nyToUtc } from "../halts.ts";
import { readPicks } from "./units.ts";

export const PAPERS_VERSION = 1;
/** The subjects read: an agreement made or ended, a deal closed, control changed, news under 7.01 or 8.01. */
export const SUBJECTS = ["1.01", "1.02", "2.01", "5.01", "7.01", "8.01"] as const;
/** The same for the store's query: an 8-K on one of them and not on results (2.02), whose releases another reader reads. */
export const SUBJECTS_SQL = "f.form = '8-K' and f.items ~ '(^|[^0-9.])(1\\.0[12]|2\\.01|5\\.01|[78]\\.01)([^0-9]|$)' and f.items !~ '(^|[^0-9.])2\\.02([^0-9]|$)'";
export const itemsOf = (items: string): string[] => items.split(/[,\s]+/).filter((x) => /^\d\.\d\d$/.test(x));
export const isWanted = (form: string, items: string): boolean => { const it = itemsOf(items); return form === "8-K" && !it.includes("2.02") && SUBJECTS.some((x) => it.includes(x)); };

/** Which list a paper was asked for by, in the order they are read. */
export const LISTS = { drawn: 1, all: 2, lot: 3 } as const;
export type List = keyof typeof LISTS;
/** A stock and the sessions a paper must first have been able to move: the day of a move and the one before, or one session. */
export type Day = { s: string; from: string; to: string };
const LINE = /^N ([A-Z0-9][A-Z0-9.-]{0,11}) (\d{4}-\d{2}-\d{2})$/;
export const closedDay = (d: string): boolean => d >= HELD_BACK.from && d <= HELD_BACK.to;
/** The days of a list in its order: a drawn move with its like stocks and ordinary days (units.ts), or "N ABC 2026-05-04", one session by lot. Closed years are dropped here and again where papers are chosen. */
export function daysFrom(text: string): Day[] {
  const out: Day[] = [];
  for (const l of text.split("\n")) {
    if (!l) continue;
    const n = LINE.exec(l);
    if (n) { out.push({ s: n[1], from: n[2], to: n[2] }); continue; }
    for (const p of readPicks(l)) out.push(...[p.s, ...p.like].map((s) => ({ s, from: p.from, to: p.to })), ...p.ordinary.map(([from, to]) => ({ s: p.s, from, to })));
  }
  return out.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.from) && /^\d{4}-\d{2}-\d{2}$/.test(d.to) && !closedDay(d.from) && !closedDay(d.to));
}

export function paperUrl(cik: string, accession: string): string | null {
  const f = folderUrl(cik, accession);
  return f ? `${f.slice(0, f.lastIndexOf("/"))}/${accession}.txt` : null;
}

// ---------------------------------------------------------------- the file
/** A press release's raw length that is enough: its title and first paragraphs stand at the top. */
const ENOUGH = 150_000;
/** Past this much of a file the reader stops waiting for a release: a merger agreement can stand before it. */
export const MOST_BYTES = 4_000_000;
const TEXT_FILE = /\.(htm|html|txt)$/i;
export type Seen = { /** the head's own time, New York digits */ taken: string | null; docs: number; main: string | null; release: string | null; done: boolean };
const tag = (head: string, name: string): string => new RegExp(`<${name}>([^\\n<]*)`, "i").exec(head)?.[1].trim() ?? "";
/** What a filing's text holds so far. `done` when no more of it is needed. */
export function readSoFar(body: string, ended = false): Seen {
  const out: Seen = { taken: /<ACCEPTANCE-DATETIME>\s*(\d{14})/i.exec(body.slice(0, 5000))?.[1] ?? null, docs: 0, main: null, release: null, done: ended };
  for (let at = body.indexOf("<DOCUMENT>"); at >= 0; ) {
    const text = body.indexOf("<TEXT>", at), next = body.indexOf("<DOCUMENT>", at + 10);
    if (text < 0 || (next >= 0 && next < text)) break;
    const head = body.slice(at, text), type = tag(head, "TYPE").toUpperCase(), name = tag(head, "FILENAME"), end = body.indexOf("</DOCUMENT>", text), whole = end >= 0;
    out.docs++;
    // pictures, tagged data and zipped files stand after the papers: nothing to read follows them
    if (/^(GRAPHIC|ZIP|EXCEL|XML|JSON|PDF)$|^EX-10[14]/.test(type) || (name && !TEXT_FILE.test(name) && !/^EX-99/.test(type) && out.main)) { out.done = true; break; }
    const inside = body.slice(text + 6, whole ? end : undefined);
    if (/^8-K/.test(type) && out.main == null && (whole || ended)) out.main = inside;
    if (/^EX-99/.test(type) && TEXT_FILE.test(name || "x.htm") && (whole || ended || inside.length >= ENOUGH)) {
      // a page of pictures alone is no release: the next exhibit may be
      if (htmlToText(inside.slice(0, ENOUGH)).length >= 200) { out.release = inside.slice(0, ENOUGH); out.done = true; break; }
    }
    at = whole ? body.indexOf("<DOCUMENT>", end) : -1;
  }
  return out;
}
/** Minutes the file's own time (New York) stands after the stored one; null when either is missing. */
export function minutesOff(taken: string | null, stored: string | null): number | null {
  const m = taken ? /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(taken) : null, at = m ? nyToUtc(`${m[1]}-${m[2]}-${m[3]}`, `${m[4]}:${m[5]}:${m[6]}`) : null;
  return at && stored ? Math.round((Date.parse(at) - Date.parse(stored)) / 60_000) : null;
}

// ---------------------------------------------------------------- the words kept
export const TITLE_MOST = 240, LEAD_MOST = 1100;
export type Words = { /** from the press release; else from the main paper */ rel: boolean; title: string; lead: string };
const cut = (s: string, n: number): string => { const t = s.replace(/\s+/g, " ").trim(); if (t.length <= n) return t; const p = t.slice(0, n), e = Math.max(p.lastIndexOf(". "), p.lastIndexOf("? "), p.lastIndexOf("! ")); return e > n * 0.6 ? p.slice(0, e + 1) : p.slice(0, Math.max(1, p.lastIndexOf(" "))); };
/** "NEW YORK, Dec. 30, 2026 (GLOBE NEWSWIRE) -- Acme ...": where the story starts. */
const MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?";
const DATELINE = new RegExp(`${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+20\\d\\d[^a-z]{0,60}?(?:\\(|/|-|:|\\bPRNewswire|\\bBUSINESS WIRE|\\bGLOBE)|\\((?:GLOBE NEWSWIRE|BUSINESS WIRE|ACCESSWIRE|Newsfile[^)]*)\\)|/\\s?PRNewswire`, "i");
const JUNK = /^(?:exhibit\s*(?:no\.?\s*)?99[\d.()a-z]*|ex-?99[\d.]*|(?:for )?immediate release:?|for (?:immediate )?(?:release|publication)[^a-z]*.{0,40}|press release|news release|news|page \d+.*|\d+|\[?(?:logo|graphic|image)\]?.*|(?:nasdaq|nyse|nyse american|tsx)[^a-z]{0,3}:.{0,20}|(?:media |investor |press )?contacts?:?.{0,80}|https?:\S+|www\.\S+|\S+@\S+|document|execution version)$/i;
const DAY_LINE = new RegExp(`^(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,?\\s+)?${MONTH}\\s+\\d{1,2},?\\s+20\\d\\d\\.?$`, "i");
/** A press release's title and first paragraphs. */
export function wordsOfRelease(raw: string): Words {
  const lines = htmlToText(raw).split("\n").map((l) => l.trim()).filter((l) => l && !JUNK.test(l) && !DAY_LINE.test(l));
  let k = lines.slice(0, 40).findIndex((l) => DATELINE.test(l) && l.length >= 60);
  if (k < 0) k = lines.slice(0, 40).findIndex((l) => l.length >= 180);
  if (k < 0) k = Math.min(1, lines.length);
  return { rel: true, title: cut(lines.slice(Math.max(0, k - 4), k).join(" "), TITLE_MOST), lead: cut(lines.slice(k).join(" "), LEAD_MOST) };
}
/** A paper without a release: the words under its own subjects, in their order. */
export function wordsOfMain(raw: string): Words {
  const by = itemSections(htmlToText(raw)), own = SUBJECTS.filter((x) => by[x]);
  const said = own.map((x) => by[x].replace(/\s+/g, " ").trim()), first = said.map((s, i) => `[${own[i]}] ${cut(s, Math.floor(LEAD_MOST / said.length) - 8)}`);
  return { rel: false, title: "", lead: cut(first.join(" "), LEAD_MOST) };
}
export function wordsOf(s: Seen): Words | null {
  const w = s.release ? wordsOfRelease(s.release) : s.main ? wordsOfMain(s.main) : null;
  return w && w.lead.length >= 40 ? w : null;
}
export const pack = (w: Words): Buffer => deflateRawSync(Buffer.from(JSON.stringify([w.rel ? 1 : 0, w.title, w.lead]), "utf8"));
export function unpack(b: Uint8Array): Words { const [r, title, lead] = JSON.parse(inflateRawSync(b).toString("utf8")) as [number, string, string]; return { rel: r === 1, title, lead }; }
