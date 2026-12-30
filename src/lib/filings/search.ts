// The search over stored company filings (earn1, 2026-12-30; research/earn/round1.md). Pure: no request, no store.
//
// Two things are searched: the site's list of filings (who, what kind, when), and the few sentences it keeps from the
// papers it has read: the results release's sentence about guidance, sentences new in the latest 10-K or 10-Q, and the
// sentence behind a registered warning. Whole papers are not kept, so a word not found here may still be in the paper;
// the page says so. No sentence is called good or bad news: no finder has passed its check yet.
export const KINDS = ["results", "annual", "quarterly", "news", "offering", "foreign", "all"] as const;
export type SearchKind = (typeof KINDS)[number];
export const KIND_WORDS: Record<SearchKind, string> = {
  all: "Every kind",
  results: "Results (8-K)",
  annual: "Annual report (10-K, 20-F)",
  quarterly: "Quarterly report (10-Q)",
  news: "Other company news (8-K)",
  offering: "Share sale papers",
  foreign: "Foreign company news (6-K)",
};
const OFFERING = ["S-1", "S-3", "F-1", "F-3", "424B1", "424B2", "424B3", "424B4", "424B5", "424B7", "424B8"];
/** The forms a kind reads, as the store writes them. Amended papers (/A) are left out. */
export const FORMS: Record<SearchKind, readonly string[]> = {
  results: ["8-K"], news: ["8-K"], annual: ["10-K", "20-F"], quarterly: ["10-Q"], offering: OFFERING, foreign: ["6-K"],
  all: ["8-K", "10-K", "20-F", "10-Q", "6-K", ...OFFERING],
};

/** The SEC's own 8-K item numbers, in plain words. 9.01 (a list of attachments) says nothing on its own. */
export const ITEM_WORDS: Readonly<Record<string, string>> = {
  "1.01": "New agreement", "1.02": "Agreement ended", "1.03": "Bankruptcy", "1.05": "Cyber attack",
  "2.01": "Deal closed", "2.02": "Results", "2.03": "New debt", "2.04": "Debt called early", "2.05": "Closing or layoff costs", "2.06": "Write-down",
  "3.01": "Listing notice", "3.02": "Private share sale", "3.03": "Change to holders' rights",
  "4.01": "Change of auditor", "4.02": "Earlier figures withdrawn",
  "5.01": "Change of control", "5.02": "Change of chiefs or directors", "5.03": "Change of company rules", "5.07": "Shareholder vote",
  "7.01": "News shared with investors", "8.01": "Other news",
};
export function whatWords(form: string, items: string): string {
  if (form !== "8-K") return /^10-K|^20-F/.test(form) ? "Annual report" : form === "10-Q" ? "Quarterly report" : form === "6-K" ? "Foreign company news" : /^(S-|F-|424B)/.test(form) ? "Share sale papers" : form;
  const said = [...new Set(items.split(/[,\s]+/).map((x) => ITEM_WORDS[x]).filter(Boolean))];
  return said.length ? said.join(", ") : "Company news";
}

export type SearchInput = { company: string; words: string; kind: SearchKind; days: number };
export const DAY_CHOICES = [7, 30, 90, 365] as const;
export const DEFAULT_INPUT: SearchInput = { company: "", words: "", kind: "results", days: 30 };
/** What a visitor (or anyone calling the address) may ask: anything else becomes the default. */
export function cleanInput(x: unknown): SearchInput {
  const v = (x ?? {}) as Record<string, unknown>;
  const text = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  return {
    company: text(v.company, 60), words: text(v.words, 80),
    kind: (KINDS as readonly unknown[]).includes(v.kind) ? (v.kind as SearchKind) : DEFAULT_INPUT.kind,
    days: (DAY_CHOICES as readonly unknown[]).includes(v.days) ? (v.days as number) : DEFAULT_INPUT.days,
  };
}

/**
 * The words to look for: "in quotes" is an exact phrase, every other word is looked for by its beginning ("rais" finds
 * raised). Only letters, digits and the marks inside a figure or a name are kept, so no part can act as a pattern.
 */
export function terms(words: string): string[] {
  const out: string[] = [], clean = (s: string) => s.toLowerCase().replace(/[’]/g, "'").split(/[^a-z0-9.,%'&-]+/).map((w) => w.replace(/^[^a-z0-9]+|[^a-z0-9%]+$/g, "")).filter(Boolean);
  const rest = words.replace(/[“”]/g, '"').replace(/"([^"]*)"/g, (_, p: string) => { const w = clean(p); if (w.length) out.push(w.join(" ")); return " "; });
  out.push(...clean(rest));
  return [...new Set(out)].filter((t) => t.length >= 2).slice(0, 6);
}
const escaped = (t: string) => t.replace(/\./g, "\\.").replace(/'/g, "['’]").replace(/ /g, "[^a-z0-9]+");
/** The term as a Postgres pattern (case is ignored there): from the start of a word. A phrase also ends at a word's end. */
export const sqlPattern = (t: string) => `\\m${escaped(t)}${t.includes(" ") && /[a-z0-9]$/.test(t) ? "\\M" : ""}`;
const jsPattern = (t: string) => new RegExp(`(^|[^a-z0-9])(${escaped(t)}${t.includes(" ") && /[a-z0-9]$/.test(t) ? "(?![a-z0-9])" : ""})`, "gi");

/** A sentence cut where the words were found, for the page to mark. */
export function marked(sentence: string, ts: readonly string[]): Array<{ text: string; hit: boolean }> {
  const on = new Array<boolean>(sentence.length).fill(false);
  for (const t of ts) for (const m of sentence.matchAll(jsPattern(t))) for (let i = m.index + m[1].length; i < m.index + m[0].length; i++) on[i] = true;
  const out: Array<{ text: string; hit: boolean }> = [];
  for (let i = 0; i < sentence.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === on[i]) last.text += sentence[i];
    else out.push({ text: sentence[i], hit: on[i] });
  }
  return out;
}

/** Where a kept sentence comes from, in words. */
export const FROM_WORDS: Readonly<Record<string, string>> = {
  PR: "From the results release, on its forecast", "1A": "New in Risk factors", QII1A: "New in Risk factors", "3": "New in Legal proceedings", QII1: "New in Legal proceedings",
  "7": "New in Management's discussion", Q2: "New in Management's discussion", "9A": "New in Controls", WARN: "The sentence behind a warning",
};

export type SearchRow = { cik: string; symbol: string | null; name: string; form: string; what: string; filed: string; acceptedAt: string | null; url: string | null; read: "yes" | "waiting" | "not read here"; sentences: Array<{ from: string; text: string }> };
export type SearchCoverage = { companies: number; companiesRead: number; withSentences: number; newestAccepted: string | null; oldestListRead: string | null; /** earn2: measured hours from the SEC to here, once the same-day reader is on and has seen enough papers. */ late: { n: number; median: number; worst: number } | null };
export type SearchAnswer = { rows: SearchRow[]; more: boolean; note: string | null; terms: string[]; coverage: SearchCoverage | null };

/** "Dec 29, 2026, 4:05 PM" in New York: the moment the SEC took the paper in, which is when it became public. */
export const acceptedWords = (iso: string | null, filed: string): string => {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isFinite(ms)) return `${new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} New York`;
  return `${new Date(`${filed}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}, hour not given`;
};

/** The New York day of a moment (or of now), for "today's papers". */
export const newYorkDay = (ms: number): string => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
/** Whether the SEC took the paper in today, New York time. */
export const isToday = (r: { acceptedAt: string | null; filed: string }, now: number): boolean => (r.acceptedAt ? newYorkDay(Date.parse(r.acceptedAt)) : r.filed) === newYorkDay(now);
/** "4:05 PM New York" for a paper of today; its day is said by the heading. */
export const clockWords = (iso: string): string => `${new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} New York`;
const lateWord = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} minutes` : h < 48 ? `${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"}` : `${Math.round(h / 24)} days`);
/** How soon a new filing is here: as measured, or the old weekly round while there is no measurement. */
export const lateWords = (l: SearchCoverage["late"]): string => (l ? `Half of the last ${l.n.toLocaleString("en-US")} new filings were here within ${lateWord(l.median)} of reaching the SEC; the slowest took ${lateWord(l.worst)}` : "A company's list is read again about once a week, so a new filing can take that long to appear");
