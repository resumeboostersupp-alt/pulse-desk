// The drawn page's figures (dataaudit4, owner 2026-12-14: "I want 0 incorrect data on any tab"). Pure: tested in
// dataaudit4.test.ts. The accuracy check (scripts/accuracy.mjs) reads each page's visible text after it settles and
// runs these rules over it, so a figure worked out in the browser is judged as drawn, not only through its inputs:
// a value that is not a number, a chance above 100% or below 0%, a negative volume, an "as of" date or a "read N ago"
// in the future, a minus zero. A rule names the line it found, cut short.
//
// Tolerances: dates are compared by New York calendar day with one day of slack (a page drawn at 23:59 New York); a
// clock time is not judged (a schedule says "at 8:30 AM"). Words that look like a figure but are not one (a
// changelog's "NaN" in prose, a glossary entry) are left to the page list in accuracy.mjs, not to these rules.

export type DomFinding = { rule: string; severity: "fail" | "warn"; text: string };

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const DAY_MS = 86_400_000;

const cut = (s: string): string => (s.length > 140 ? `${s.slice(0, 137)}…` : s).replace(/\s+/g, " ").trim();

/** The New York calendar day (as a UTC midnight in ms) of a moment. */
export function nyDay(ms: number): number {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"));
}

/** A date written after "as of", "read", "updated", "checked", "last print", "closed" or "settled": its UTC midnight, or null. */
function stampedDate(s: string): number | null {
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const md = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.? (\d{1,2}),? (\d{4})\b/i.exec(s);
  if (md) return Date.UTC(Number(md[3]), MONTHS[md[1].toLowerCase()], Number(md[2]));
  const dm = /\b(\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]* (\d{4})\b/i.exec(s);
  if (dm) return Date.UTC(Number(dm[3]), MONTHS[dm[2].toLowerCase()], Number(dm[1]));
  return null;
}

// The stamp word right before its date ("as of Dec 20, 2026", "read 2026-12-14", "updated on 14 Dec 2026"): a date further
// along the sentence is usually a schedule ("none settled yet. Judged once on 2027-06-30"), and a weekday between
// ("positions as of Tuesday 2026-12-15") is a release calendar's next report. Ids like "2026-12-06-paper-..." follow no word.
const DATE = String.raw`(\d{4}-\d{2}-\d{2}(?![\w-])|(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4}|\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]* \d{4})`;
const STAMP = new RegExp(String.raw`\b(?:as of|as at|read|updated|checked|last print|last trade|closed|settled|filed|published|reported)(?: on| at)?:? ${DATE}`, "gi");

/**
 * Every rule over one page's visible text (innerText). Lines are judged one at a time.
 */
export function checkPageText(text: string, nowMs: number, tally: Record<string, number> = {}): DomFinding[] {
  const out: DomFinding[] = [];
  const count = (rule: string) => (tally[rule] = (tally[rule] ?? 0) + 1);
  const today = nyDay(nowMs);
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    count("dom-line");
    // Not a number drawn as one.
    if (/(?<![\w-])(NaN|undefined|-?Infinity)(?![\w-])|\bnull ?(%|¢|bp)|\$ ?(NaN|undefined|null)\b/.test(line)) out.push({ rule: "dom-number", severity: "fail", text: cut(line) });
    // Minus zero: "-0.00%", "−0.0%", "-$0.00".
    if (/(^|[\s(])[-−]\$?0(\.0+)?(%|¢| bp)?(?![\d.])/.test(line)) out.push({ rule: "dom-minus-zero", severity: "warn", text: cut(line) });
    // A chance outside 0..100%.
    for (const m of line.matchAll(/(-?\d{1,4}(?:\.\d+)?)\s?%\s+(chance|probability|likely|implied chance|to win|odds)\b|\b(chance|probability|implied chance)( of [\w\s]{1,30})?:?\s+(-?\d{1,4}(?:\.\d+)?)\s?%/gi)) {
      const v = Number(m[1] ?? m[5]);
      count("dom-chance");
      if (v > 100 || v < 0) out.push({ rule: "dom-chance", severity: "fail", text: cut(line) });
    }
    // A negative volume or count of contracts/shares traded.
    if (/\b(volume|vol\.|shares traded|contracts traded|open interest)\b:?\s+[-−]\d/i.test(line)) out.push({ rule: "dom-volume", severity: "fail", text: cut(line) });
    // A "read N ago" that is negative.
    if (/[-−]\d+(\.\d+)? ?(s|sec|seconds?|m|min|minutes?|h|hours?|d|days?) ago\b/i.test(line)) out.push({ rule: "dom-ago", severity: "fail", text: cut(line) });
    // A stamped date in the future (an "as of", "read", "updated" ... date, not a schedule).
    for (const m of line.matchAll(STAMP)) {
      const d = stampedDate(m[0]);
      if (d == null) continue;
      count("dom-date");
      if (d > today + DAY_MS) out.push({ rule: "dom-date", severity: "fail", text: cut(line) });
    }
  }
  return out;
}

/** Pages whose text is prose about figures (the changelog quotes "NaN" when it says what was fixed): no text rules. */
export const PROSE_PAGES = new Set(["changelog", "glossary", "works", "report"]);
