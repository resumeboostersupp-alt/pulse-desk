// A company's dated filing history from the SEC filing list the site already reads (catalysts4 stage B). Pure.
//
// The Under $10 context step (cheap-context.server.ts) fetches data.sec.gov/submissions/CIK##########.json once a day
// per tracked company and keeps only the newest 8-K. The same answer lists up to about 1,000 recent filings with form,
// filing day, acceptance time and 8-K item numbers: years of typed, timed event history. This file keeps the rows the
// catalyst identifier can type (structured.ts readForm / readItems), so the event study can later be run on them.
// No extra request is made for it. Only the "recent" block is read: older pages ("files") are not fetched.
import { readForm, readItems } from "./structured.ts";

export type FilingRow = { accession: string; symbol: string; form: string; day: string; acceptedAt: string | null; items: string[] };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ACC_RE = /^\d{10}-\d{2}-\d{6}$/;
/** Forms kept even when the identifier gives them no type, because the study needs them as context (results). */
const ALWAYS = /^8-K$/;

/** Rows to keep from one submissions answer: 8-Ks (with items) and every form the identifier types, except Form 4 (kept elsewhere). */
export function filingRows(json: unknown, symbol: string, today: string): FilingRow[] {
  const recent = (json as { filings?: { recent?: Record<string, unknown> } } | null)?.filings?.recent;
  if (!recent || !Array.isArray(recent.form) || !Array.isArray(recent.filingDate) || !Array.isArray(recent.accessionNumber)) return [];
  const col = (k: string): unknown[] => (Array.isArray(recent[k]) ? (recent[k] as unknown[]) : []);
  const forms = col("form"), days = col("filingDate"), accs = col("accessionNumber"), items = col("items"), accepted = col("acceptanceDateTime");
  const out: FilingRow[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < forms.length; i++) {
    const form = typeof forms[i] === "string" ? (forms[i] as string).trim().toUpperCase() : "";
    const day = days[i];
    const acc = accs[i];
    if (!form || form === "4" || typeof day !== "string" || !DAY_RE.test(day) || day > today || typeof acc !== "string" || !ACC_RE.test(acc) || seen.has(acc)) continue;
    const its = typeof items[i] === "string" ? (items[i] as string).split(/[,\s]+/).filter((x) => /^\d\.\d{2}$/.test(x)) : [];
    const typed = /^8-K/.test(form) ? readItems(its) != null || ALWAYS.test(form) : readForm(form) != null;
    if (!typed) continue;
    const at = typeof accepted[i] === "string" && !Number.isNaN(Date.parse(accepted[i] as string)) ? new Date(accepted[i] as string).toISOString() : null;
    seen.add(acc);
    out.push({ accession: acc, symbol: symbol.toUpperCase(), form, day, acceptedAt: at, items: its });
  }
  return out;
}

/** The type the identifier gives a stored filing row (for counts): the form decides, else the 8-K items, else "8-K, other items". */
export function filingTypeKey(form: string, items: readonly string[]): string {
  const f = readForm(form);
  if (f) return `${f.type}:${f.subtype}`;
  const it = /^8-K/i.test(form) ? readItems(items) : null;
  return it ? `${it.type}:${it.subtype}` : "other:8k_other";
}
