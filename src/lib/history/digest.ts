// Pure parts of the stage C history stores (datafound, 2026-12-13; migration 0089). The server parts are in
// sec-filings.server.ts, ftd.server.ts and keep.server.ts.
import { nyToUtc } from "../halts.ts";
import type { Form4Doc, Form4Ref } from "../outside/sec-form4.ts";
import { closeMinuteOf, isSession, newYorkNow, nextSession, previousSession } from "../nyse-calendar.ts";

// ---------------------------------------------------------------- the SEC's per-company filing list
/**
 * Forms kept (amendments by the same rule). Everything else on the list is skipped. smalldeals stage B added Form D
 * (exempt offerings), F-1 / F-3 (foreign issuers' registrations) and SCHEDULE 13D / 13G: since the structured-data
 * switch of December 2024 EDGAR files beneficial-ownership reports under those names, not "SC 13D" (both kept).
 */
export const KEPT_FORMS = /^(8-K|4|10-Q|10-K|6-K|20-F|S-1|S-3|F-1|F-3|424B[1-8]|SC 13D|SC 13G|SCHEDULE 13D|SCHEDULE 13G|D)(\/A)?$/;
/** Filings before this day are not kept (size: see the retention list on the Data status view). */
export const FILINGS_FROM = "2019-01-01";

export type FilingRow = { cik: string; accession: string; form: string; filed: string; accepted_at: string | null; accepted_raw: string | null; report_date: string | null; items: string; primary_doc: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ACC = /^\d{10}-\d{2}-\d{6}$/;

/**
 * data.sec.gov/submissions/CIK##########.json -> the kept filings in filings.recent (the SEC's newest 1,000 or the last
 * year, whichever is more; older pages are separate files and are not read). acceptanceDateTime is ISO with a "Z"
 * (see acceptedAt for the time zone). Shapes from the SEC's documentation and
 * the site's existing reader (sec-form4.ts parseSubmissions); no live answer was seen on this machine.
 */
export function digestFilings(cik: string, json: unknown): FilingRow[] {
  const recent = (json as { filings?: { recent?: Record<string, unknown> } } | null)?.filings?.recent;
  if (!recent) return [];
  const col = (k: string): unknown[] => (Array.isArray(recent[k]) ? (recent[k] as unknown[]) : []);
  const forms = col("form");
  const acc = col("accessionNumber");
  const filed = col("filingDate");
  const accepted = col("acceptanceDateTime");
  const report = col("reportDate");
  const items = col("items");
  const docs = col("primaryDocument");
  const c = String(Number(cik));
  const out: FilingRow[] = [];
  for (let i = 0; i < forms.length; i++) {
    const form = typeof forms[i] === "string" ? (forms[i] as string).trim() : "";
    const f = filed[i];
    const a = acc[i];
    if (!KEPT_FORMS.test(form) || typeof f !== "string" || !DAY.test(f) || f < FILINGS_FROM || typeof a !== "string" || !ACC.test(a)) continue;
    const r = report[i];
    out.push({
      cik: c, accession: a, form, filed: f, accepted_at: acceptedAt(accepted[i]), accepted_raw: typeof accepted[i] === "string" ? (accepted[i] as string).slice(0, 40) : null,
      report_date: typeof r === "string" && DAY.test(r) ? r : null,
      items: typeof items[i] === "string" ? (items[i] as string).slice(0, 200) : "",
      primary_doc: typeof docs[i] === "string" ? (docs[i] as string).slice(0, 200) : "",
    });
  }
  return out;
}

/**
 * The acceptance time as an instant. The submissions file writes e.g. "2024-11-01T16:30:12.000Z", but EDGAR's
 * acceptance clock is New York time and the "Z" in this file is, as far as known, a label rather than UTC: the
 * wall-clock part is read as New York time here. UNVERIFIED on this machine (no live read); the raw text is kept in
 * accepted_raw, and the J1 registration's alignment check (after-close results filings must react on the next
 * session) is the test of which reading is right.
 */
export function acceptedAt(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = v.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/);
  return m ? nyToUtc(m[1], m[2]) : null;
}

// ---------------------------------------------------------------- Form 4 transactions
export type InsiderRow = { accession: string; seq: number; symbol: string; cik: string | null; filed: string | null; owner: string; role: string; trade_day: string | null; code: string; acquired: boolean | null; shares: number | null; price: number | null; owned_after: number | null; direct: boolean | null; plan: boolean | null };

export function roleOf(doc: Form4Doc): string {
  const o = doc.owners[0];
  if (!o) return "";
  return [o.isDirector ? "director" : "", o.isOfficer ? o.officerTitle || "officer" : "", o.isTenPercentOwner ? "10% owner" : ""].filter(Boolean).join(", ").slice(0, 120);
}

/** Every parsed Form 4 of one company's kept copy -> rows. A filing asked for and unreadable (null) gives none. */
export function insiderRows(symbol: string, cik: string | null, refs: readonly Form4Ref[], docs: Record<string, Form4Doc | null>): InsiderRow[] {
  const filedOf = new Map(refs.map((r) => [r.accession, r.filed]));
  const out: InsiderRow[] = [];
  for (const [accession, doc] of Object.entries(docs)) {
    if (!doc) continue;
    doc.transactions.forEach((t, seq) =>
      out.push({
        accession, seq, symbol, cik: cik ? String(Number(cik)) : null, filed: filedOf.get(accession) ?? null,
        owner: (doc.owners[0]?.name ?? "").slice(0, 120), role: roleOf(doc), trade_day: t.date, code: t.code, acquired: t.acquired,
        shares: t.shares, price: t.price, owned_after: t.ownedAfter, direct: t.direct, plan: doc.plan,
      }),
    );
  }
  return out;
}

// ---------------------------------------------------------------- fails to deliver
/** The SEC's file for a half month: cnsfailsYYYYMMa (1st to 15th) and ...b (16th to the end). */
export function ftdFileName(month: string, half: "a" | "b"): string {
  return `cnsfails${month.replace("-", "")}${half}`;
}
export const FTD_URL = (name: string) => `https://www.sec.gov/files/data/fails-deliver-data/${name}.zip`;

/** The file names to read, newest first, for the `months` whole months before `today`'s month (the current month is not complete). */
export function ftdFiles(today: string, months: number): string[] {
  const out: string[] = [];
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  for (let i = 0; i < months; i++) {
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
    const mm = `${y}-${String(m).padStart(2, "0")}`;
    out.push(ftdFileName(mm, "b"), ftdFileName(mm, "a"));
  }
  return out;
}

export type FtdRow = { settle_day: string; symbol: string; cusip: string; quantity: number; price: number | null };

/**
 * One file's text: pipe-separated, header "SETTLEMENT DATE|CUSIP|SYMBOL|QUANTITY (FAILS)|DESCRIPTION|PRICE", dates as
 * YYYYMMDD, and a trailer line at the end. Columns are found by header name, so a reordered file still reads; a file
 * without those header names gives no rows. Format from the SEC's published description; UNVERIFIED on this machine.
 */
export function parseFtd(text: string, keep?: (symbol: string) => boolean): { rows: FtdRow[]; lines: number; skipped: number } {
  const lines = text.split(/\r?\n/);
  const head = (lines[0] ?? "").toUpperCase().split("|").map((s) => s.trim());
  const at = (name: RegExp) => head.findIndex((h) => name.test(h));
  const iDay = at(/^SETTLEMENT DATE$/);
  const iCusip = at(/^CUSIP$/);
  const iSym = at(/^SYMBOL$/);
  const iQty = at(/^QUANTITY/);
  const iPrice = at(/^PRICE$/);
  if (iDay < 0 || iSym < 0 || iQty < 0) return { rows: [], lines: lines.length, skipped: lines.length };
  const rows: FtdRow[] = [];
  let skipped = 0;
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const f = line.split("|");
    const d = (f[iDay] ?? "").trim();
    const sym = (f[iSym] ?? "").trim().toUpperCase();
    const qty = Number(f[iQty]);
    if (!/^\d{8}$/.test(d) || !sym || !Number.isFinite(qty) || qty < 0) {
      skipped++;
      continue;
    }
    if (keep && !keep(sym)) continue;
    const p = iPrice >= 0 ? Number(f[iPrice]) : NaN;
    rows.push({ settle_day: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, symbol: sym, cusip: iCusip >= 0 ? (f[iCusip] ?? "").trim() : "", quantity: qty, price: Number.isFinite(p) && p > 0 ? p : null });
  }
  return { rows, lines: lines.length, skipped };
}

// ---------------------------------------------------------------- J1: the session a filing's news reaches the price
const OPEN_MINUTE = 9 * 60 + 30;

/**
 * The session whose close-to-close return first contains a filing made public at `acceptedMs`: that day's session when
 * it was accepted before that session's close (before the open, or during it), else the next session.
 */
export function reactionSession(acceptedMs: number): string {
  const { day, minute } = newYorkNow(acceptedMs);
  if (isSession(day)) {
    const close = closeMinuteOf(day)!;
    if (minute < close) return day;
  }
  return nextSession(day);
}
/** Whether a filing came out before the open (true), during the session (false) or after the close / on a holiday (null). */
export function filedWhen(acceptedMs: number): "before open" | "during session" | "after close" {
  const { day, minute } = newYorkNow(acceptedMs);
  if (!isSession(day)) return "after close";
  if (minute < OPEN_MINUTE) return "before open";
  return minute < closeMinuteOf(day)! ? "during session" : "after close";
}
export { previousSession };
