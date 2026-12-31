// algo10 (the learning engine, round 10 of 175, the retrospective): every look due in a year, read out of the register's
// own entries, pure. No date, count or bar is typed here: a sequential entry gives its own checkpoints; any other entry
// gives the date its own judging words name. What cannot be read that way is listed by id, never guessed or dropped.
//   lookOf / looksIn   which looks an entry names, with the rows it asks for.
//   chanceReady        from the rows graded a day so far, how likely the count is reached by the date; null where the
//                      record is too short or the season makes a pace meaningless.
// Nothing here reads an outcome, a score or a chance.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { normCdf } from "../bp7/sequential.ts";

export type Entry = { id: string; [k: string]: unknown };
export type Look = {
  id: string; date: string; /** which look of how many */ look: number; of: number;
  /** rows this look asks for; the last look of a sequential design only needs its floor */ needs: number | null; unit: string | null;
  /** "on" the date; "by" the date or sooner, once the count is there */ when: "on" | "by";
  from: "sequential design" | "judging words";
};

/** The fields in which an entry states when and on what it is judged, the binding one first. */
const JUDGING = ["judgeOn", "readDate", "judge", "judged", "passRule", "pass", "test", "forward", "firstGrade", "grader", "oneCount", "kill", "amendment1"] as const;
const DATE = String.raw`(20\d\d-\d\d-\d\d)`;
/** In order: a date that ends the rows ("due before D", "closed by D", "dated up to D") matches none of them. */
const LOOKS: readonly RegExp[] = [
  new RegExp(String.raw`(?:judged|read|scored|graded|decided)\s+(?:only\s+)?(?:once|one time)?,?\s*(?:on or after|on)\s+${DATE}`, "i"),
  new RegExp(String.raw`(?:judged|decided|END DATE|runs? (?:to|until)|final read)\s+${DATE}`, "i"),
  new RegExp(String.raw`(?:run|window|grading|read|decided|judged)\s+(?:from|after|on or after)\s+${DATE}`, "i"),
  new RegExp(String.raw`\bor\s+(?:(?:the first (?:read|grading) )?(?:on|at)\s+)?${DATE}`, "i"),
  new RegExp(String.raw`(?:rows|events|sessions|firings|windows|days|weeks|months|calls|pairs|decided)\s*,?\s+or\s+(?:the grading after\s+|by\s+)?${DATE}`, "i"),
  new RegExp(String.raw`(?:TOO FEW TO TELL|too few to tell|VOID|closes)\s+(?:on|at)\s+${DATE}`, "i"),
  new RegExp(String.raw`\bfirst of:?\s+${DATE}`, "i"),
  new RegExp(String.raw`\bon\s+${DATE}`, "i"),
  new RegExp(String.raw`\bby\s+${DATE}[^.;]{0,60}(?:TOO FEW|VOID|closes)`, "i"),
  new RegExp(String.raw`(?:TOO FEW|VOID|closes)[^.;]{0,80}\bby\s+${DATE}`, "i"),
];
const text = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : JSON.stringify(v));
const n = (s: string) => Number(s.replace(/,/g, ""));

/** The rows an entry's judging words ask for, with the word it counts in: "at least 300 rows", "at 60 graded sessions". */
export function needsOf(words: string): { needs: number; unit: string } | null {
  const what = String.raw`((?:[a-z][\w-]*\s+){0,3}?(?:rows|units|flags|events|sessions|windows|firings|calls|pairs|pair-days|station-days|station-times|stock-sessions|months|weeks|days|games|markets|bets|picks|filings|clusters|contracts|orders|intervals|marks|settlements))\b`;
  const m = new RegExp(String.raw`(?:at least|once there are(?: at least)?|there are(?: at least)?|until|when|once|at)\s+(\d[\d,]*)\s+${what}`, "i").exec(words) ?? new RegExp(String.raw`(?:fewer than|under|below)\s+(\d[\d,]*)\s+${what}`, "i").exec(words);
  return m ? { needs: n(m[1]), unit: m[2].replace(/\s+/g, " ") } : null;
}

/** The look an entry without a sequential design names in its own judging words, or null. */
export function lookOf(e: Entry): Look | null {
  const registered = text(e.registered).slice(0, 10);
  for (const f of JUDGING) {
    const words = text(e[f]);
    const plain = f === "judgeOn" || f === "readDate" ? new RegExp(String.raw`^\s*${DATE}`).exec(words) : null;
    for (const re of plain ? [] : LOOKS) {
      for (const m of words.matchAll(new RegExp(re.source, "gi"))) {
        if (m[1] <= registered || !Number.isFinite(Date.parse(m[1]))) continue;
        const need = needsOf(text(e.passRule) || words) ?? needsOf(words);
        const sooner = /whichever|first of|or on|or by|reached the minimum|once there|(?:^|\s)at \d/i.test(words.slice(Math.max(0, m.index - 160), m.index + 160));
        return { id: e.id, date: m[1], look: 1, of: 1, needs: need?.needs ?? null, unit: need?.unit ?? null, when: sooner ? "by" : "on", from: "judging words" };
      }
    }
    if (plain && plain[1] > registered) {
      const need = needsOf(text(e.passRule));
      return { id: e.id, date: plain[1], look: 1, of: 1, needs: need?.needs ?? null, unit: need?.unit ?? null, when: "on", from: "judging words" };
    }
  }
  return null;
}

type Design = { checkpoints?: Array<{ date: string; rows?: number }>; minRows?: number };
export function looksOf(e: Entry): Look[] {
  const cps = (e.sequential as Design | undefined)?.checkpoints;
  if (Array.isArray(cps) && cps.length) return cps.map((c, i) => ({ id: e.id, date: c.date, look: i + 1, of: cps.length, needs: c.rows ?? (e.sequential as Design).minRows ?? null, unit: "rows", when: "on", from: "sequential design" }));
  // audit35: an entry may name a day for each of its questions ("winner": "2029-02-20, once", "total": "2031-02-20, once").
  // Each day is a look; which question's count belongs to which day is left to the entry's own judge.
  if (e.judgeOn && typeof e.judgeOn === "object") {
    const registered = text(e.registered).slice(0, 10), first = new RegExp(String.raw`^\s*${DATE}`);
    const days = [...new Set(Object.values(e.judgeOn).flatMap((v) => first.exec(text(v))?.[1] ?? []))].filter((d) => d > registered).sort();
    if (days.length) return days.map((date, i) => ({ id: e.id, date, look: i + 1, of: days.length, needs: null, unit: null, when: "on", from: "judging words" }));
  }
  const one = lookOf(e);
  return one ? [one] : [];
}

/** Every look the register names in a year, by date; `unread`: entries whose judging words hold a date of that year this file could not place. */
export function looksIn(entries: readonly Entry[], year: string, open: (id: string) => boolean = () => true): { looks: Look[]; unread: string[] } {
  const looks: Look[] = [];
  const unread: string[] = [];
  for (const e of entries) {
    if (!open(e.id)) continue;
    const mine = looksOf(e);
    looks.push(...mine.filter((l) => l.date.startsWith(year)));
    if (!mine.length && JUDGING.some((f) => new RegExp(String.raw`${year}-\d\d-\d\d`).test(text(e[f])))) unread.push(e.id);
  }
  return { looks: looks.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : x.look - y.look)), unread };
}

export type SoFar = { rows: number; /** graded rows by due day (ISO), days without rows left out */ byDay: Readonly<Record<string, number>>; group: string };
export const ready = { minDays: 5, /** a Props pace says nothing beyond the football season */ propsDays: 60 } as const;

/**
 * The chance the count is there on the date. Each day ahead is a draw like the days so far: the total is normal with the
 * days' own mean and spread, and the mean is itself known only as well as the days so far fix it. A calendar day without
 * rows counts as a zero day.
 */
export function chanceReady(l: Pick<Look, "date" | "needs">, s: SoFar | null, today: string): { chance: number | null; expected: number | null; why: string | null } {
  const none = (why: string) => ({ chance: null, expected: null, why });
  if (l.needs == null) return none("the entry names no count this route can read");
  if (!s) return none("this route has no counter for the entry's rows");
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
  const left = Math.max(0, days(today, l.date));
  if (s.rows >= l.needs) return { chance: 1, expected: s.rows, why: null };
  if (left === 0) return { chance: 0, expected: s.rows, why: null };
  const first = Object.keys(s.byDay).sort()[0];
  const seen = first ? days(first, today) : 0;
  if (seen < ready.minDays) return none(`${seen} days of rows so far: ${ready.minDays} are needed to name a pace`);
  if (s.group === "Props" && left > ready.propsDays) return none("football stops before then: today's pace says nothing about that date");
  const xs = Array.from({ length: seen }, (_, i) => s.byDay[new Date(Date.parse(first) + i * 86_400_000).toISOString().slice(0, 10)] ?? 0);
  const m = xs.reduce((a, b) => a + b, 0) / seen;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, seen - 1));
  const expected = s.rows + m * left;
  const se = sd * Math.sqrt(left + (left * left) / seen);
  const chance = se > 0 ? normCdf((expected - l.needs) / se) : expected >= l.needs ? 1 : 0;
  return { chance: Math.round(Math.min(0.99, Math.max(0.01, chance)) * 100) / 100, expected: Math.round(expected), why: null };
}
