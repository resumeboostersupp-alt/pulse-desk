// Politicians' trades, Senate side (owneryes, 2026-12-14): the pure parts of the eFD Periodic Transaction Report reader.
// No request is made here; senate-trades.server.ts reads (on the deployed server only) and stores.
//
// THE OWNER'S DECISION. The Senate's eFD site (efdsearch.senate.gov) asks each visitor to tick an agreement before
// searching. Owner, 2026-12-14: "This is just for me it's not commercial. Yes to anything that adds capabilities to the
// platform" - the owner accepts the site's terms. The agreement restates the law that also binds the House reports
// (5 U.S.C. § 13107(c), quoted in congress-trades.ts LAW_LINE): no commercial use other than by news media, no credit
// rating, no soliciting. This feature stays non-commercial exactly as the House one.
//
// THE PAGES. /search/home/ carries a form (csrfmiddlewaretoken + prohibition_agreement=1); posting it starts a session.
// /search/report/data/ answers JSON for a DataTables grid: data = [first, last, "Last, First (Senator)", link html,
// "mm/dd/yyyy" filed]. An e-filed PTR links /search/view/ptr/<uuid>/ (an HTML table: #, Transaction Date, Owner,
// Ticker, Asset Name, Asset Type, Type, Amount, Comment); a paper filing links /search/view/paper/<uuid>/ (scanned
// images, not read; listed with its link).
import { amountBounds, type AssetType, type Owner, type TxType } from "./congress-trades.ts";

export const EFD_HOST = "efdsearch.senate.gov";
export const EFD_ROOT = `https://${EFD_HOST}`;
export const LANDING_URL = `${EFD_ROOT}/search/home/`;
export const SEARCH_URL = `${EFD_ROOT}/search/`;
export const REPORTS_URL = `${EFD_ROOT}/search/report/data/`;
/** eFD's report-type code for a Periodic Transaction Report. */
export const PTR_TYPE = 11;

export const ptrPageUrl = (kind: "ptr" | "paper", id: string): string => `${EFD_ROOT}/search/view/${kind}/${id}/`;

/** "11/22/2026" (or "1/5/2026") -> "2026-11-22"; null when not a date. */
export function senateDate(s: string): string | null {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(String(s ?? ""));
  if (!m) return null;
  const [mo, d, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "2026-11-22" -> "11/22/2026 00:00:00", the form's date filter. */
export const efdDateTime = (day: string): string => `${day.slice(5, 7)}/${day.slice(8, 10)}/${day.slice(0, 4)} 00:00:00`;

export function csrfFromHtml(html: string): string | null {
  const m = /name=["']csrfmiddlewaretoken["'][^>]*value=["']([^"']+)["']/i.exec(html) ?? /value=["']([^"']+)["'][^>]*name=["']csrfmiddlewaretoken["']/i.exec(html);
  return m ? m[1] : null;
}

/** A bot check, a block page or a captcha instead of the page asked for. */
export function isChallenge(html: string): boolean {
  return /access denied|captcha|verify (?:that )?you are (?:a )?human|request (?:was )?blocked|are you a robot|cf-chl|challenge-platform|incapsula|_Incapsula_Resource|akamai.*reference/i.test(String(html ?? ""));
}

export type ReportRow = { id: string; kind: "ptr" | "paper"; first: string; last: string; office: string; filed: string; title: string };

const strip = (s: string) =>
  String(s ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

/** The report/data JSON: the reports it lists (rows without a report link or a date are left out). */
export function parseReportList(json: unknown): { total: number; rows: ReportRow[] } {
  const j = json as { recordsTotal?: unknown; recordsFiltered?: unknown; data?: unknown };
  const data = Array.isArray(j?.data) ? (j.data as unknown[]) : [];
  const rows: ReportRow[] = [];
  for (const r of data) {
    if (!Array.isArray(r) || r.length < 5) continue;
    const link = /href=["']\/search\/view\/(ptr|paper)\/([0-9a-fA-F-]{36})\/?["']/.exec(String(r[3]));
    const filed = senateDate(String(r[4]));
    if (!link || !filed) continue;
    rows.push({ id: link[2].toLowerCase(), kind: link[1] as "ptr" | "paper", first: strip(String(r[0])), last: strip(String(r[1])), office: strip(String(r[2])), filed, title: strip(String(r[3])).slice(0, 200) });
  }
  const total = Number(j?.recordsFiltered ?? j?.recordsTotal);
  return { total: Number.isFinite(total) ? total : rows.length, rows };
}

export type SenateRow = { n: number; txDate: string | null; owner: Owner; ticker: string | null; asset: string; assetType: AssetType; tx: TxType | null; amount: string; amountLo: number | null; amountHi: number | null; comment: string | null };

const OWNERS: Record<string, Owner> = { self: "self", spouse: "spouse", joint: "joint", child: "dependent", dependent: "dependent" };

function assetTypeOf(s: string): AssetType {
  const t = s.toLowerCase();
  if (/option/.test(t)) return "option";
  if (/stock|equity|common/.test(t)) return "stock";
  if (/fund|etf|mutual/.test(t)) return "fund";
  if (/bond|note|treasury|municipal|corporate debt/.test(t)) return "bond";
  if (/crypto/.test(t)) return "crypto";
  return "other";
}

function txOfSenate(s: string): TxType | null {
  const t = s.toLowerCase();
  if (/^purchase/.test(t)) return "buy";
  if (/sale\s*\(partial\)/.test(t)) return "partial sale";
  if (/^sale/.test(t)) return "sell";
  if (/^exchange/.test(t)) return "exchange";
  return null;
}

/** An e-filed PTR page's transaction table. */
export function parsePtrPage(html: string): SenateRow[] {
  const body = /<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(String(html ?? ""));
  if (!body) return [];
  const out: SenateRow[] = [];
  for (const tr of body[1].match(/<tr\b[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = (tr.match(/<td\b[^>]*>([\s\S]*?)<\/td>/gi) ?? []).map((c) => strip(c.replace(/^<td\b[^>]*>/i, "").replace(/<\/td>$/i, "")));
    if (cells.length < 8) continue;
    const n = Number(cells[0]);
    if (!Number.isInteger(n) || n < 1) continue;
    const tick = cells[3].replace(/\s+/g, "").toUpperCase();
    const b = amountBounds(cells[7]);
    const comment = cells[8] && cells[8] !== "--" ? cells[8].slice(0, 500) : null;
    out.push({
      n,
      txDate: senateDate(cells[1]),
      owner: OWNERS[cells[2].trim().toLowerCase()] ?? "self",
      ticker: /^[A-Z]{1,5}(?:[.-][A-Z]{1,2})?$/.test(tick) ? tick : null,
      asset: cells[4].slice(0, 300),
      assetType: assetTypeOf(cells[5]),
      tx: txOfSenate(cells[6]),
      amount: cells[7].slice(0, 60),
      amountLo: b.lo,
      amountHi: b.hi,
      comment,
    });
  }
  return out;
}

export const SENATE_LINE_READ =
  "Senate trades: the owner accepted the Senate eFD site's agreement (2026-12-14). Its e-filed Periodic Transaction Reports are read on the deployed server once a day, politely (one reader, a pause between pages, and any refusal or bot check stops the reader until a person clears it); paper filings are scans, listed with their links and not read.";
