// buys8: what is kept of a listing after it leaves the US listing files (table stopped_listings, migration 0366), and
// why it left (rule endings-v1, register 2026-12-28-buys8-stopped-company-endings, written before this file). Pure.
import { blankCheckName } from "../sig12/hand.ts";

export const ENDINGS_ID = "2026-12-28-buys8-stopped-company-endings";
/** Listing kinds kept: stocks, ADRs and funds (preferreds, warrants, units, rights and notes are not). */
export const KEPT_KINDS = ["s", "a", "f"] as const;
/** Days without a new close before a listing is taken to have stopped for good. */
export const QUIET_DAYS = 45;

const DAY_MS = 86_400_000;
export const plusDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const daysApart = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
const sameName = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");

// ------------------------------------------------------------------ the closes

export type Closes = { d: string[]; c: number[]; v: Array<number | null>; basis: "as stored" | "adjusted"; store: "pack" | "daily" };

/** When the ticker came back after `leftOn` (a new listing, or another company changing its ticker to this one): under the same company name, or as another company (nothing from that day on is this company's). */
export function afterLeaving(name: string, leftOn: string, listed: ReadonlyArray<{ day: string; name: string }>): { backOn: string | null; cut: string | null } {
  const next = [...listed].filter((x) => x.day > leftOn).sort((a, b) => (a.day < b.day ? -1 : 1))[0];
  if (!next) return { backOn: null, cut: null };
  return sameName(next.name, name) ? { backOn: next.day, cut: null } : { backOn: null, cut: next.day };
}

/** The series that reaches furthest before `cut` (then the longer one); null when neither store holds a close. */
export function bestCloses(series: ReadonlyArray<Closes | null>, cut: string | null): Closes | null {
  let best: Closes | null = null;
  for (const s of series) {
    if (!s) continue;
    const at = s.d.flatMap((d, i) => ((cut == null || d < cut) && s.c[i] > 0 ? [i] : []));
    if (!at.length) continue;
    const x: Closes = { ...s, d: at.map((i) => s.d[i]), c: at.map((i) => s.c[i]), v: at.map((i) => s.v[i] ?? null) };
    if (!best || x.d.at(-1)! > best.d.at(-1)! || (x.d.at(-1) === best.d.at(-1) && x.d.length > best.d.length)) best = x;
  }
  return best;
}

/** A kept copy is replaced only by one that reaches a later day, or as far with more closes: a reused ticker can never shorten it. */
export const replaces = (kept: Closes | null, got: Closes | null): boolean => {
  if (!got?.d.length) return false;
  if (!kept?.d.length) return true;
  // The two must be the same company's: the new copy has to hold the kept one's last day at the same price. (A price
  // feed gives a new holder's whole past under the ticker it took over.)
  const at = got.d.indexOf(kept.d.at(-1)!);
  if (at < 0 || Math.abs(got.c[at] / kept.c.at(-1)! - 1) > 0.02) return false;
  return got.d.at(-1)! > kept.d.at(-1)! || (got.d.at(-1) === kept.d.at(-1) && got.d.length > kept.d.length);
};

/** Whether nothing more is to come, and the stopped-on day once that is so. A listing back under its own name has not stopped. */
export function settle(o: { leftOn: string; lastDay: string | null; backOn: string | null; cut: string | null; today: string }): { settled: boolean; stoppedOn: string | null } {
  if (o.backOn) return { settled: true, stoppedOn: null };
  if (o.cut) return { settled: true, stoppedOn: o.lastDay };
  const from = o.lastDay != null && o.lastDay > o.leftOn ? o.lastDay : o.leftOn;
  const quiet = daysApart(from, o.today) > QUIET_DAYS;
  return { settled: quiet, stoppedOn: quiet ? o.lastDay : null };
}

// ------------------------------------------------------------------ why it left: endings-v1

export type Filing = [form: string, filed: string, items: string, accession: string];
export const ENDINGS = ["bankrupt", "bought", "blank-check", "notice", "dark", "none"] as const;
export type Ending = (typeof ENDINGS)[number];
export const ENDING_WORDS: Record<Ending, string> = {
  bankrupt: "went bankrupt", bought: "was bought or merged", "blank-check": "a blank check that was wound up", notice: "left after an exchange notice",
  dark: "left by its own filing", none: "no stored filing says",
};
const DEAL = /^(DEFM14A|PREM14A|DEFM14C|SC 14D9|SC TO-T|SC 13E3|S-4|425)(\/A)?$/;
const EXIT = /^(25|25-NSE|15-12B|15-12G|15-15D|15F-12B|15F-12G|15F-15D)(\/A)?$/;
/** The forms the rule reads: nothing else on a company's list is kept. */
export const isEndingForm = (form: string): boolean => /^8-K$/.test(form) || DEAL.test(form) || EXIT.test(form);
const ENDING_ITEMS = new Set(["1.03", "2.01", "3.01", "5.01"]);
const itemsOf = (s: string) => new Set(s.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean));
export const BEFORE_DAYS = 365, AFTER_DAYS = 90;

/** The filings the rule may read for a company that left on `leftOn`, oldest first, one row an accession. */
export function endingFilings(rows: readonly Filing[], leftOn: string): Filing[] {
  const from = plusDays(leftOn, -BEFORE_DAYS), to = plusDays(leftOn, AFTER_DAYS), by = new Map<string, Filing>();
  for (const r of rows) {
    const form = r[0].trim().toUpperCase();
    if (!isEndingForm(form) || r[1] < from || r[1] > to) continue;
    if (form === "8-K" && ![...itemsOf(r[2])].some((i) => ENDING_ITEMS.has(i))) continue;
    by.set(r[3], [form, r[1], r[2], r[3]]);
  }
  return [...by.values()].sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[3] < b[3] ? -1 : 1));
}

export function endingOf(o: { name: string; flag: string; leftOn: string; filings: readonly Filing[] }): { ending: Ending; form: string | null; filed: string | null } {
  const fs = endingFilings(o.filings, o.leftOn);
  const say = (ending: Ending, f?: Filing) => ({ ending, form: f ? (f[0] === "8-K" ? `8-K ${f[2]}`.trim() : f[0]) : null, filed: f?.[1] ?? null });
  const k = (f: Filing, ...items: string[]) => f[0] === "8-K" && items.every((i) => itemsOf(f[2]).has(i));
  const bust = fs.find((f) => k(f, "1.03"));
  if (bust || o.flag.includes("Q")) return say("bankrupt", bust);
  const near = (f: Filing) => Math.abs(daysApart(f[1], o.leftOn)) <= 30;
  const done = fs.find((f) => near(f) && (k(f, "5.01") || k(f, "2.01", "3.01")));
  if (done) return say("bought", done);
  const exit = fs.find((f) => EXIT.test(f[0])), notice = fs.find((f) => k(f, "3.01"));
  const deal = fs.find((f) => DEAL.test(f[0]) && f[1] <= o.leftOn);
  if (deal && (exit || notice)) return say("bought", deal);
  if (blankCheckName(o.name)) return say("blank-check", exit ?? notice);
  if (notice && daysApart(notice[1], o.leftOn) > 10) return say("notice", notice);
  if (/[DE]/.test(o.flag)) return say("notice");
  if (exit) return say("dark", exit);
  return say("none");
}

/** The rule's forms on one SEC filing list (data.sec.gov/submissions, filings.recent). */
export function filingsOfList(json: unknown, leftOn: string): Filing[] {
  const r = (json as { filings?: { recent?: Record<string, unknown> } } | null)?.filings?.recent;
  const col = (k: string): unknown[] => (Array.isArray(r?.[k]) ? (r![k] as unknown[]) : []);
  const forms = col("form"), filed = col("filingDate"), items = col("items"), acc = col("accessionNumber");
  return endingFilings(forms.flatMap((f, i): Filing[] => (typeof f === "string" && /^\d{4}-\d{2}-\d{2}$/.test(String(filed[i])) && /^\d{10}-\d{2}-\d{6}$/.test(String(acc[i])) ? [[f, String(filed[i]), typeof items[i] === "string" ? (items[i] as string).slice(0, 100) : "", String(acc[i])]] : [])), leftOn);
}

/** The filing list is asked on these days after a company left: the exit forms come up to three months later. */
export const LIST_DAYS = [2, 15, 50] as const;
export const listDueOn = (leftOn: string, reads: number, today: string): boolean => reads < LIST_DAYS.length && daysApart(leftOn, today) >= LIST_DAYS[reads];

// ------------------------------------------------------------------ the mix

export const MIN_EXPLAINED = 20;
export type Mix = { companies: number; endings: Record<Ending, number>; explained: number; bad: number; badShare: number | null; low: number | null; high: number | null };
export function mixOf(endings: readonly Ending[]): Mix {
  const by = Object.fromEntries(ENDINGS.map((e) => [e, 0])) as Record<Ending, number>;
  for (const e of endings) by[e]++;
  const bad = by.bankrupt + by.notice + by.dark, n = bad + by.bought;
  const out: Mix = { companies: endings.length, endings: by, explained: n, bad, badShare: null, low: null, high: null };
  if (n < MIN_EXPLAINED) return out;
  const p = bad / n, z = 1.96, q = 1 + (z * z) / n, mid = (p + (z * z) / (2 * n)) / q, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / q;
  return { ...out, badShare: p, low: Math.max(0, mid - half), high: Math.min(1, mid + half) };
}
