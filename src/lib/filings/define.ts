// What the companies' own filings say (filings, 2026-12-14; register family filings-2026-12-14). Pure: no I/O.
// Version fl1. Every definition here is frozen by the register entries 2026-12-14-filings-*: a changed definition is a
// new feature name or a new version, never an edit.
//
// SHAPES ARE FROM THE SEC'S DOCUMENTATION, NOT FROM A LIVE ANSWER: sec.gov refuses the machine this was written on. The
// submissions file (data.sec.gov/submissions/CIK##########.json) holds filings.recent as column arrays plus
// filings.files[] naming older pages (CIK##########-submissions-NNN.json) whose top level is the same column arrays.
import { acceptedAt } from "./clock.ts";
import { isSession, nextSession } from "../nyse-calendar.ts";

export const VERSION = "fl1";
/** Pass 1 reads 2018 onward (2018 only as the year-earlier comparison); pass 2 reads 2001 to 2018 (2018 again, for the chain). */
export const PASS1_FROM = "2018-01-01";
export const PASS2_FROM = "2001-01-01";
export const PASS2_TO = "2018-12-31";

// ---------------------------------------------------------------- the queue

/** periodic: read the main paper. pr: a results 8-K (item 2.02), read its EX-99.1. auditor: an 8-K item 4.01, read its main paper. event: no document read. */
export type QueueKind = "periodic" | "pr" | "auditor" | "event";
export type QueueRow = { cik: string; accession: string; form: string; filed: string; accepted_at: string | null; /** the SEC's own text of that time (earn3, migration 0374) */ accepted_raw: string | null; report_date: string | null; items: string; primary_doc: string; kind: QueueKind };

export const PERIODIC = /^(10-K|10-K405|10-KT|10-Q|10-QT)$/;
const AMENDED_PERIODIC = /^(10-K|10-K405|10-KT|10-Q|10-QT)\/A$/;
const LATE = /^NT 10-[KQ](\/A)?$/;

export function kindOf(form: string, items: string): QueueKind | null {
  const f = form.trim().toUpperCase();
  if (PERIODIC.test(f)) return "periodic";
  if (AMENDED_PERIODIC.test(f) || LATE.test(f)) return "event";
  if (f === "8-K") {
    const it = items.split(/[,\s]+/);
    if (it.includes("2.02")) return "pr";
    if (it.includes("4.01")) return "auditor";
    if (it.includes("4.02")) return "event";
  }
  return null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ACC = /^\d{10}-\d{2}-\d{6}$/;

/** One page of a submissions file (filings.recent, or an older page) -> the queue rows filed in [from, to]. */
export function digestQueue(cik: string, page: unknown, from: string, to = "9999-12-31"): QueueRow[] {
  const p = page as Record<string, unknown> | null;
  const cols = ((p?.filings as { recent?: unknown } | undefined)?.recent ?? p) as Record<string, unknown> | null;
  if (!cols || typeof cols !== "object") return [];
  const col = (k: string): unknown[] => (Array.isArray(cols[k]) ? (cols[k] as unknown[]) : []);
  const forms = col("form");
  const acc = col("accessionNumber");
  const filed = col("filingDate");
  const accepted = col("acceptanceDateTime");
  const report = col("reportDate");
  const items = col("items");
  const docs = col("primaryDocument");
  const c = String(Number(cik));
  const out: QueueRow[] = [];
  for (let i = 0; i < forms.length; i++) {
    const form = typeof forms[i] === "string" ? (forms[i] as string).trim().toUpperCase() : "";
    const f = filed[i];
    const a = acc[i];
    if (typeof f !== "string" || !DAY.test(f) || f < from || f > to || typeof a !== "string" || !ACC.test(a)) continue;
    const it = typeof items[i] === "string" ? (items[i] as string).slice(0, 200) : "";
    const kind = kindOf(form, it);
    if (!kind) continue;
    const r = report[i];
    out.push({
      cik: c, accession: a, form, filed: f, accepted_at: acceptedAt(accepted[i]), accepted_raw: typeof accepted[i] === "string" ? (accepted[i] as string).slice(0, 40) : null, report_date: typeof r === "string" && DAY.test(r) ? r : null,
      items: it, primary_doc: typeof docs[i] === "string" ? (docs[i] as string).slice(0, 200) : "", kind,
    });
  }
  return out;
}

/** The older pages a submissions file names that may hold filings on or after `from` (by their filingTo). */
export function olderPages(json: unknown, from: string): string[] {
  const files = (json as { filings?: { files?: unknown } } | null)?.filings?.files;
  if (!Array.isArray(files)) return [];
  const out: string[] = [];
  for (const f of files) {
    const name = String((f as { name?: unknown })?.name ?? "");
    const toDay = String((f as { filingTo?: unknown })?.filingTo ?? "9999-12-31");
    if (/^CIK\d{10}-submissions-\d{3}\.json$/.test(name) && toDay >= from) out.push(name);
  }
  return out;
}

// ---------------------------------------------------------------- timing

/** "YYYY-MM-DD" of the New York wall clock and minutes since midnight there. */
function newYork(ms: number): { day: string; minute: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

/** The session whose OPEN is the first one strictly after acceptance (the registered entry for every event test). */
export function entrySession(acceptedMs: number): string {
  const { day, minute } = newYork(acceptedMs);
  if (isSession(day) && minute < 9 * 60 + 30) return day;
  return nextSession(day);
}

// ---------------------------------------------------------------- text

/** A sentence as it is compared: lower case, digits as '#', spaces collapsed. Null when it is too short to count. */
export function normalizeSentence(s: string): string | null {
  const t = s.toLowerCase().replace(/\d/g, "#").replace(/[^a-z#%$&' ]+/g, " ").replace(/\s+/g, " ").trim();
  return t.split(" ").length >= 4 ? t : null;
}

/** Plain text -> sentences (split at . ! ? followed by a space and a capital or quote, and at line ends). */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const line of String(text ?? "").split(/\n+/)) {
    for (const s of line.split(/(?<=[.!?])\s+(?=[A-Z"'(])/)) {
      const t = s.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK = (1n << 64n) - 1n;

/** FNV-1a 64-bit of the UTF-8 bytes, as a signed decimal string (fits a Postgres int8). */
export function hash64(s: string): string {
  let h = FNV_OFFSET;
  for (const b of new TextEncoder().encode(s)) {
    h ^= BigInt(b);
    h = (h * FNV_PRIME) & MASK;
  }
  return BigInt.asIntN(64, h).toString();
}

/** The set of a text's normalized sentence hashes. */
export function sentenceSet(text: string): Set<string> {
  const out = new Set<string>();
  for (const s of splitSentences(text)) {
    const n = normalizeSentence(s);
    if (n) out.add(hash64(n));
  }
  return out;
}

/** Jaccard similarity of two sets; null when both are empty. */
export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number | null {
  if (!a.size && !b.size) return null;
  let both = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const x of small) if (big.has(x)) both++;
  return both / (a.size + b.size - both);
}

export type SectionId = "1A" | "3" | "7" | "9A" | "Q2" | "QII1" | "QII1A";

/**
 * The registered sections of a 10-K (Items 1A, 3, 7, 9A) or a 10-Q (Part I Item 2 = Q2, Part II Items 1 and 1A),
 * found by heading lines ("Item 1A. Risk Factors"). A table of contents names every item too, but its entries are short
 * (the next item follows on the next line), so for each item the longest span of at least 200 characters up to the next
 * heading is taken.
 */
export function sections(text: string, form: string): Partial<Record<SectionId, string>> {
  const lines = String(text ?? "").split("\n");
  const q = /^10-Q/.test(form.toUpperCase());
  type Head = { at: number; key: string };
  const heads: Head[] = [];
  let part = "I";
  lines.forEach((l, i) => {
    const t = l.trim();
    const p = /^part\s+(i{1,3}|iv)\b/i.exec(t);
    if (p && t.length < 120) part = p[1].toUpperCase();
    const m = /^item\s*(\d{1,2}[a-c]?)\s*[.:\-–—]?\s*(.{0,120})$/i.exec(t);
    if (m && t.length < 160) heads.push({ at: i, key: q ? `${part}:${m[1].toUpperCase()}` : m[1].toUpperCase() });
  });
  const want: Record<string, SectionId> = q ? { "I:2": "Q2", "II:1": "QII1", "II:1A": "QII1A" } : { "1A": "1A", "3": "3", "7": "7", "9A": "9A" };
  const best: Partial<Record<SectionId, string>> = {};
  for (let h = 0; h < heads.length; h++) {
    const id = want[heads[h].key];
    if (!id) continue;
    const end = h + 1 < heads.length ? heads[h + 1].at : lines.length;
    const body = lines.slice(heads[h].at + 1, end).join("\n");
    if (body.length >= 200 && body.length > (best[id]?.length ?? 0)) best[id] = body;
  }
  return best;
}

// ---------------------------------------------------------------- the registered text flags (B1)

const words = (s: string) => s.toLowerCase().replace(/[^a-z' ]+/g, " ").split(/\s+/).filter(Boolean);

/** 'substantial doubt' within 30 words of 'going concern'. Returns the sentence that says it, or null. */
export function goingConcern(text: string): string | null {
  for (const s of splitSentences(text)) {
    const w = words(s);
    const sd: number[] = [];
    const gc: number[] = [];
    for (let i = 0; i + 1 < w.length; i++) {
      if (w[i] === "substantial" && w[i + 1] === "doubt") sd.push(i);
      if (w[i] === "going" && w[i + 1] === "concern") gc.push(i);
    }
    if (sd.some((a) => gc.some((b) => Math.abs(a - b) <= 30))) return s.slice(0, 400);
  }
  return null;
}

/** 'material weakness' (or weaknesses) not preceded within 8 words by 'no' or 'not'. Returns the sentence, or null. */
export function materialWeakness(text: string): string | null {
  for (const s of splitSentences(text)) {
    const w = words(s);
    for (let i = 0; i + 1 < w.length; i++) {
      if (w[i] !== "material" || !/^weakness(es)?$/.test(w[i + 1])) continue;
      const before = w.slice(Math.max(0, i - 8), i);
      if (!before.includes("no") && !before.includes("not")) return s.slice(0, 400);
    }
  }
  return null;
}

/** An 8-K item 4.01 saying the accountant resigned or declined to stand for re-election. Returns the sentence, or null. */
export function auditorResigned(text: string): string | null {
  for (const s of splitSentences(text)) {
    if (/\b(resign(ed|ation)?|declin(ed|es) to stand for re-?election|will not stand for re-?election)\b/i.test(s) && /\b(accountant|auditor|accounting firm|LLP)\b/i.test(s)) return s.slice(0, 400);
  }
  return null;
}

// ---------------------------------------------------------------- changed sentences (display)

/** Up to `max` sentences of `now` that are not in `before` (and the reverse), longest first, for the panel. */
export function changedSentences(now: string, before: string, max = 5): { added: string[]; removed: string[]; shareNew: number | null } {
  const index = (t: string) => {
    const m = new Map<string, string>();
    for (const s of splitSentences(t)) {
      const n = normalizeSentence(s);
      if (n && !m.has(hash64(n))) m.set(hash64(n), s);
    }
    return m;
  };
  const a = index(now);
  const b = index(before);
  const pick = (from: Map<string, string>, other: Map<string, string>) =>
    [...from.entries()].filter(([h]) => !other.has(h)).map(([, s]) => s).filter((s) => s.length >= 60 && s.length <= 600).sort((x, y) => y.length - x.length).slice(0, max);
  let fresh = 0;
  for (const h of a.keys()) if (!b.has(h)) fresh++;
  return { added: pick(a, b), removed: pick(b, a), shareNew: a.size ? fresh / a.size : null };
}

/** 10-K405 (used until 2003) is a 10-K for comparison. */
export const formClass = (form: string): string => (form.toUpperCase() === "10-K405" ? "10-K" : form.toUpperCase());

/** The prior comparable filing for year-over-year similarity: the same form accepted 300 to 430 days earlier, nearest to 365. */
export function priorComparable<T extends { form: string; filed: string }>(now: T, earlier: readonly T[]): T | null {
  const t = Date.parse(now.filed);
  let best: T | null = null;
  let gap = Infinity;
  for (const e of earlier) {
    if (formClass(e.form) !== formClass(now.form)) continue;
    const d = (t - Date.parse(e.filed)) / 86_400_000;
    if (d < 300 || d > 430) continue;
    if (Math.abs(d - 365) < gap) {
      gap = Math.abs(d - 365);
      best = e;
    }
  }
  return best;
}
