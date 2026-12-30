// rise3-a: the SEC filings before 2019 as [day, kind], packed one string a company (research/rise/backfill-plan.md; table
// early_filings, migration 0370). Pure: no request, no store. The kinds are those the site already gives a stored filing
// (catalysts5/study.ts filingTypes), "insider-form" for a Form 4, and nine more kept here alone (rise4-b), because the
// pages are read once only; the day is the first session the filing could move,
// by the export's own rule (catalysts5/export.server.ts sessionOf).
import { filingTypes } from "../catalysts5/study.ts";
import { insideEdgarHours } from "../filings/clock.ts";
import { acceptedAt, reactionSession } from "../history/digest.ts";

export const KINDS = [
  "earnings", "agreement", "agreement-ended", "acquisition-done", "bankruptcy", "listing-notice", "unregistered-sale", "exec-change", "charter",
  "other-events", "offering", "activist", "passive-stake", "insider-form",
  // rise4-b. A kind's place is its letter in the packed row: new ones go at the end, none is moved or taken out.
  "new-debt", "debt-called", "closing-costs", "write-down", "auditor-change", "figures-withdrawn", "control-change", "yearly-report", "quarterly-report",
] as const;
export type Kind = (typeof KINDS)[number];
/** The 8-K items kept here and not by filingTypes. 5.01 also stays inside "acquisition-done", as every other study has it. */
const MORE_ITEMS: ReadonlyArray<readonly [item: string, kind: Kind]> = [
  ["2.03", "new-debt"], ["2.04", "debt-called"], ["2.05", "closing-costs"], ["2.06", "write-down"], ["4.01", "auditor-change"], ["4.02", "figures-withdrawn"], ["5.01", "control-change"],
];
export type DayKind = readonly [day: string, kind: Kind];

/** The study's years, and the last day kept: 2019 rides along where a page already read holds it, for the check. */
export const FROM = "2011-01-01", STUDY_TO = "2018-12-31", KEEP_TO = "2019-12-31";
/** 2019's first and last days are left out of the check: a filing of the evening before is dated into them on one side only. */
export const CHECK_FROM = "2019-01-03", CHECK_TO = "2019-12-30";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The SEC names a company's older pages like this; anything else is never put in an address. */
const pageName = (cik: string) => new RegExp(`^CIK${cik}-submissions-\\d{3,4}\\.json$`);

export type Page = { name: string; from: string; to: string };
/**
 * The older pages a first list names (filings.files), or null when the reply is not a filing list or names a page this
 * reader does not understand: such a company is marked, never read as one with no older filings.
 */
export function olderPages(cik10: string, json: unknown): Page[] | null {
  const f = (json as { filings?: { recent?: { form?: unknown }; files?: unknown } } | null)?.filings;
  if (!f || !Array.isArray(f.recent?.form) || !Array.isArray(f.files)) return null;
  const name = pageName(cik10), out: Page[] = [];
  for (const x of f.files as Array<Record<string, unknown> | null>) {
    const n = x?.name, a = x?.filingFrom, z = x?.filingTo;
    if (typeof n !== "string" || !name.test(n) || typeof a !== "string" || !DAY.test(a) || typeof z !== "string" || !DAY.test(z) || a > z) return null;
    out.push({ name: n, from: a, to: z });
  }
  return out;
}
const touches = (p: Page, from: string, to: string) => p.from <= to && p.to >= from;
export const studyPages = (pages: readonly Page[]) => pages.filter((p) => touches(p, FROM, STUDY_TO));
/** Whether the pages read for the study, with the first list, also hold all of 2019. */
export const whole2019 = (pages: readonly Page[]) => pages.every((p) => !touches(p, "2019-01-01", KEEP_TO) || touches(p, FROM, STUDY_TO));

/** One filing's kinds. The 2019 check puts the site's stored filings through this same rule. Amended reports are left out. */
export function kindsOf(form: string, items: string): Kind[] {
  const f = form.trim();
  if (f === "4") return ["insider-form"];
  if (f === "10-K") return ["yearly-report"];
  if (f === "10-Q") return ["quarterly-report"];
  const known = filingTypes(f, items) as Kind[];
  if (f !== "8-K") return known;
  const it = new Set(items.split(/[,\s]+/));
  return [...known, ...MORE_ITEMS.filter(([x]) => it.has(x)).map(([, k]) => k)];
}
export const sessionOf = (acceptedIso: string | null, filed: string): string => {
  const ms = acceptedIso ? Date.parse(acceptedIso) : Number.NaN;
  return Number.isFinite(ms) ? reactionSession(ms) : filed;
};

/** Papers with a time, and those whose time falls when the SEC takes none in. Only days are kept, so the clock can only be checked while reading (earn3). */
export type Hours = { timed: number; outside: number };
/** Whether a company's times are on another clock than the one they are read by: on the wrong one a tenth or more fall outside. */
export const clockWrong = (h: Hours): boolean => h.timed >= 20 && h.outside > 0.05 * h.timed;

/** One page's columns -> its [day, kind] pairs filed from FROM to KEEP_TO. Null when the columns are not what the site knows. */
export function readPage(page: unknown, hours?: Hours): DayKind[] | null {
  const p = page as Record<string, unknown> | null, col = (k: string) => (Array.isArray(p?.[k]) ? (p[k] as unknown[]) : null);
  const forms = col("form"), filed = col("filingDate"), accepted = col("acceptanceDateTime"), items = col("items");
  if (!forms || !filed || !accepted || !items || [filed, accepted, items].some((c) => c.length !== forms.length)) return null;
  const out: DayKind[] = [];
  for (let i = 0; i < forms.length; i++) {
    const f = filed[i];
    if (typeof forms[i] !== "string" || typeof f !== "string" || !DAY.test(f)) return null;
    if (f < FROM || f > KEEP_TO) continue;
    const kinds = kindsOf(forms[i] as string, typeof items[i] === "string" ? (items[i] as string) : "");
    if (kinds.length) {
      const at = acceptedAt(accepted[i]), day = sessionOf(at, f);
      if (at && hours) { hours.timed++; if (!insideEdgarHours(Date.parse(at))) hours.outside++; }
      for (const k of kinds) out.push([day, k]);
    }
  }
  return out;
}

const no = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000), START = no(FROM);
const key = ([d, k]: DayKind) => `${d}|${String(KINDS.indexOf(k)).padStart(2, "0")}`;
/** Each day and kind once, in order. */
export function distinct(rows: readonly DayKind[]): DayKind[] {
  return [...new Map(rows.map((r) => [key(r), r] as const))].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, r]) => r);
}
/** "days since the last one, in base 36, then the kind as a capital letter", run together: "a7A0B1c..." without spaces. */
export function pack(rows: readonly DayKind[]): string {
  let last = START, out = "";
  for (const [d, k] of distinct(rows)) { const n = no(d); if (n < START) throw new Error("a day before the first kept"); out += (n - last).toString(36) + String.fromCharCode(65 + KINDS.indexOf(k)); last = n; }
  return out;
}
const LAST = String.fromCharCode(64 + KINDS.length), WHOLE = new RegExp(`^(?:[0-9a-z]+[A-${LAST}])*$`), ONE = new RegExp(`([0-9a-z]+)([A-${LAST}])`, "g");
export function unpack(body: string): DayKind[] {
  let at = START;
  if (!WHOLE.test(body)) throw new Error("not a packed filing row");
  return [...body.matchAll(ONE)].map((m) => { at += parseInt(m[1], 36); return [new Date(at * 86_400_000).toISOString().slice(0, 10), KINDS[m[2].charCodeAt(0) - 65]] as const; });
}

/** 2019's days and kinds on both sides: in both, only in the packed row, only in the site's own store. */
export function compare2019(packed: readonly DayKind[], stored: readonly DayKind[]): { both: number; packedOnly: number; storedOnly: number } {
  const within = (rows: readonly DayKind[]) => new Set(rows.filter(([d]) => d >= CHECK_FROM && d <= CHECK_TO).map(key));
  const a = within(packed), b = within(stored), both = [...a].filter((x) => b.has(x)).length;
  return { both, packedOnly: a.size - both, storedOnly: b.size - both };
}
