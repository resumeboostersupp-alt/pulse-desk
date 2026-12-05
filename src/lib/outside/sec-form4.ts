// Insider filings (SEC Form 4): what a company's officers, directors and owners of over 10% reported buying, selling
// or being granted, from the SEC's own files (EDGAR). No key; the SEC asks only that an automated reader name a
// contact in its User-Agent (see sec-contact.ts). Without one nothing here makes a request.
//
// Two reads:
//   1. https://data.sec.gov/submissions/CIK##########.json: the company's list of filings. `filings.recent` holds
//      parallel arrays (accessionNumber, filingDate, reportDate, form, primaryDocument, ...), newest first.
//   2. For each Form 4, its primary XML document at
//      https://www.sec.gov/Archives/edgar/data/<cik without leading zeros>/<accession without dashes>/<document>.
//      The list often names the document as "xslF345X05/name.xml", which is the SEC's styled page; the raw XML is the
//      same name without the "xsl..." folder.
//
// NO LIVE ANSWER WAS SEEN HERE. sec.gov cannot be reached from the machine this was written on, so the shapes below
// are from the SEC's published description of the submissions file and of the ownership XML (ownershipDocument,
// schema X0306 to X0508). FORM4_ASSUMPTIONS lists what should be checked against a real answer.
//
// The XML reader is a small one with no dependency. It only reads the handful of plain elements a Form 4 uses; it
// is not a general XML parser.
import { secRequest } from "./sec-facts.ts";

type Fetch = typeof fetch;

export const FORM4_ASSUMPTIONS = [
  "filings.recent in the submissions file is a set of parallel arrays with the keys accessionNumber, filingDate, reportDate, form and primaryDocument",
  "a Form 4's primaryDocument is the styled path (xslF345X0N/<name>.xml) and the raw XML is served at the same folder under <name>.xml",
  "the raw XML's root is ownershipDocument, with reportingOwner, nonDerivativeTable > nonDerivativeTransaction and values wrapped in <value>",
  "yes/no fields (isDirector, isOfficer, isTenPercentOwner, aff10b5One) are written as 1/0 or true/false",
  "aff10b5One (filings since April 2023) marks a trade made under a plan set up in advance",
];

export type Form4Ref = { accession: string; filed: string; reportDate: string | null; doc: string; styled: string | null };

const ACCESSION = /^\d{10}-\d{2}-\d{6}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DOC = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.xml$/;

/** The raw XML's file name from the name the filing list gives ("xslF345X05/doc.xml" -> "doc.xml"); null when it is not an XML file. */
export function rawXmlName(primaryDocument: unknown): string | null {
  if (typeof primaryDocument !== "string") return null;
  const name = primaryDocument.trim().replace(/^xsl[^/]*\//i, "");
  return DOC.test(name) ? name : null;
}

/**
 * The company's filing list -> its newest Form 4 filings (form exactly "4"; amendments "4/A" are left out), at most
 * `max`, newest first, plus the filing day of every Form 4 in the list so a page can say how much the newest few cover.
 */
export function parseSubmissions(json: unknown, max = 12): { refs: Form4Ref[]; form4Days: string[] } {
  const recent = (json as { filings?: { recent?: Record<string, unknown> } } | null)?.filings?.recent;
  const col = (k: string): unknown[] => (recent && Array.isArray(recent[k]) ? (recent[k] as unknown[]) : []);
  const forms = col("form");
  const accs = col("accessionNumber");
  const filedOn = col("filingDate");
  const reportOn = col("reportDate");
  const docs = col("primaryDocument");
  const all: Form4Ref[] = [];
  const form4Days: string[] = [];
  for (let i = 0; i < forms.length; i++) {
    if (forms[i] !== "4") continue;
    const filed = filedOn[i];
    if (typeof filed !== "string" || !DAY_RE.test(filed)) continue;
    form4Days.push(filed);
    const accession = accs[i];
    const doc = rawXmlName(docs[i]);
    if (typeof accession !== "string" || !ACCESSION.test(accession) || !doc) continue;
    const report = reportOn[i];
    const styled = typeof docs[i] === "string" && /^xsl[A-Za-z0-9]+\/[A-Za-z0-9._-]+\.xml$/i.test(docs[i] as string) ? (docs[i] as string) : null;
    all.push({ accession, filed, reportDate: typeof report === "string" && DAY_RE.test(report) ? report : null, doc, styled });
  }
  // The list is newest first already; the sort only guards against a list that is not, and keeps its order on ties.
  const refs = all.map((r, i) => ({ r, i })).sort((a, b) => (a.r.filed === b.r.filed ? a.i - b.i : a.r.filed < b.r.filed ? 1 : -1)).slice(0, Math.max(0, max)).map((x) => x.r);
  return { refs, form4Days: form4Days.sort().reverse() };
}

const folder = (cik: string, accession: string) => `https://www.sec.gov/Archives/edgar/data/${String(Number(cik))}/${accession.replace(/-/g, "")}`;
/** Where a filing's raw XML lives; null when the pieces are not what the SEC's addresses are made of. */
export function form4Url(cik: string, ref: Pick<Form4Ref, "accession" | "doc">): string | null {
  if (!/^\d{1,10}$/.test(cik) || !(Number(cik) > 0) || !ACCESSION.test(ref.accession) || !DOC.test(ref.doc)) return null;
  return `${folder(cik, ref.accession)}/${ref.doc}`;
}
/** The page a reader can open: the SEC's styled copy when the list named one, else the filing's folder. */
export function form4Page(cik: string, ref: Form4Ref): string | null {
  if (!/^\d{1,10}$/.test(cik) || !(Number(cik) > 0) || !ACCESSION.test(ref.accession)) return null;
  return ref.styled ? `${folder(cik, ref.accession)}/${ref.styled}` : `${folder(cik, ref.accession)}/`;
}

export type Form4Owner = { name: string; isDirector: boolean; isOfficer: boolean; isTenPercentOwner: boolean; officerTitle: string | null };
export type Form4Txn = {
  date: string | null;
  /** The SEC's one-letter code: P purchase, S sale, A award, M option exercise, F tax withholding, G gift, and others. */
  code: string;
  security: string | null;
  shares: number | null;
  /** Price a share; null when the filing gives none (often an award or a gift). */
  price: number | null;
  /** True when shares were acquired, false when disposed of. */
  acquired: boolean | null;
  ownedAfter: number | null;
  /** True when held directly, false when through someone else (a trust, a fund). */
  direct: boolean | null;
};
export type Form4Doc = {
  owners: Form4Owner[];
  /** True when the filing ticks the box for a trade made under a plan set up in advance; null when the form has no such box. */
  plan: boolean | null;
  periodOfReport: string | null;
  transactions: Form4Txn[];
};

// ---- the small XML reader ----
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-z]{2,5});/g, (whole, e: string) => {
    if (e[0] !== "#") return ENT[e] ?? whole;
    const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
const clean = (s: string) => decode(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
/** The inside of every <tag>...</tag> in order. Form 4 never nests an element inside one of the same name. */
const blocks = (xml: string, tag: string): string[] => {
  const out: string[] = [];
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}\\s*>`, "g");
  for (let m = re.exec(xml); m; m = re.exec(xml)) out.push(m[1]);
  return out;
};
const first = (xml: string | null, tag: string): string | null => (xml == null ? null : blocks(xml, tag)[0] ?? null);
/** An element's text: Form 4 wraps most values in <value>; a few are written bare. */
const text = (xml: string | null, tag: string): string | null => {
  const inner = first(xml, tag);
  if (inner == null) return null;
  const v = first(inner, "value");
  const t = clean(v ?? (/<[A-Za-z]/.test(inner) ? "" : inner));
  return t ? t.slice(0, 200) : null;
};
const num = (xml: string | null, tag: string): number | null => {
  const t = text(xml, tag);
  if (t == null) return null;
  const n = Number(t.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const flag = (xml: string | null, tag: string): boolean | null => {
  const t = text(xml, tag)?.toLowerCase();
  if (t == null) return null;
  if (t === "1" || t === "true" || t === "y" || t === "yes") return true;
  if (t === "0" || t === "false" || t === "n" || t === "no") return false;
  return null;
};
const dayOf = (xml: string | null, tag: string): string | null => {
  const t = text(xml, tag)?.slice(0, 10) ?? null;
  return t && DAY_RE.test(t) ? t : null;
};

/** One Form 4's raw XML -> who filed it and each transaction in ordinary shares (the non-derivative table). Null when it is not an ownership document. Pure. */
export function parseForm4Xml(xml: unknown): Form4Doc | null {
  if (typeof xml !== "string" || xml.length > 3_000_000) return null;
  const body = first(xml.replace(/<!--[\s\S]*?-->/g, ""), "ownershipDocument");
  if (body == null) return null;
  const owners: Form4Owner[] = [];
  for (const o of blocks(body, "reportingOwner")) {
    const name = text(o, "rptOwnerName");
    if (!name) continue;
    const rel = first(o, "reportingOwnerRelationship");
    owners.push({ name, isDirector: flag(rel, "isDirector") === true, isOfficer: flag(rel, "isOfficer") === true, isTenPercentOwner: flag(rel, "isTenPercentOwner") === true, officerTitle: text(rel, "officerTitle") });
  }
  const table = first(body, "nonDerivativeTable") ?? "";
  const transactions: Form4Txn[] = [];
  for (const t of blocks(table, "nonDerivativeTransaction")) {
    const code = (text(first(t, "transactionCoding"), "transactionCode") ?? "").toUpperCase().slice(0, 2);
    if (!/^[A-Z]{1,2}$/.test(code)) continue;
    const amounts = first(t, "transactionAmounts");
    const ad = text(amounts, "transactionAcquiredDisposedCode")?.toUpperCase() ?? null;
    const how = text(first(t, "ownershipNature"), "directOrIndirectOwnership")?.toUpperCase() ?? null;
    const shares = num(amounts, "transactionShares");
    const price = num(amounts, "transactionPricePerShare");
    const after = num(first(t, "postTransactionAmounts"), "sharesOwnedFollowingTransaction");
    transactions.push({
      date: dayOf(t, "transactionDate"), code, security: text(t, "securityTitle"),
      shares: shares != null && shares >= 0 ? shares : null, price: price != null && price >= 0 ? price : null,
      acquired: ad === "A" ? true : ad === "D" ? false : null, ownedAfter: after != null && after >= 0 ? after : null,
      direct: how === "D" ? true : how === "I" ? false : null,
    });
  }
  return { owners, plan: flag(body, "aff10b5One"), periodOfReport: dayOf(body, "periodOfReport"), transactions };
}

/** The company's filing list; null when the SEC has none for the CIK, the read failed, or no contact is set. Throws SecRefused on 403/429. */
export async function fetchSubmissions(cik: string, fetchImpl: Fetch = fetch): Promise<unknown | null> {
  if (!/^\d{10}$/.test(cik)) return null;
  const res = await secRequest(`https://data.sec.gov/submissions/CIK${cik}.json`, fetchImpl, 15_000);
  return res ? res.json() : null;
}

/** One Form 4's parsed document; null when it could not be read or is not an ownership document. Throws SecRefused on 403/429. */
export async function fetchForm4(cik: string, ref: Form4Ref, fetchImpl: Fetch = fetch): Promise<Form4Doc | null> {
  const url = form4Url(cik, ref);
  if (!url) return null;
  const res = await secRequest(url, fetchImpl, 12_000, "application/xml, text/xml;q=0.9, */*;q=0.5");
  return res ? parseForm4Xml(await res.text()) : null;
}

/** Spaces request starts at least `gapMs` apart, across everything that shares the pacer. */
export function makePacer(gapMs: number, clock: () => number = Date.now, sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {
  let next = 0;
  let chain: Promise<void> = Promise.resolve();
  return (): Promise<void> => {
    chain = chain.then(async () => {
      const wait = next - clock();
      if (wait > 0) await sleep(wait);
      next = Math.max(clock(), next) + gapMs;
    });
    return chain;
  };
}

export type Form4Filing = Form4Doc & { accession: string; filed: string; page: string | null };

/** What each code means, in plain words. Codes not listed are shown as "other". */
export const FORM4_CODES: Record<string, string> = {
  P: "Bought on the open market or in a private deal",
  S: "Sold on the open market or in a private deal",
  A: "Award: shares granted by the company, usually as pay",
  M: "Option exercise: turned options or similar rights into shares",
  F: "Tax withholding: shares handed back to the company to cover tax on an award",
  G: "Gift: shares given away or received as a gift",
  D: "Returned to the company",
  C: "Conversion of another security into shares",
  X: "Exercise of an option that was in the money",
  J: "Other: explained in the filing's footnotes",
  W: "Passed on by will or inheritance",
  I: "Chosen by the person in a company plan",
  L: "Small purchase",
  U: "Shares handed over in a takeover offer",
  Z: "Moved into or out of a voting trust",
};
export const codeGloss = (code: string): string => FORM4_CODES[code] ?? "Other: see the filing";

export type InsiderSide = { shares: number; dollars: number; trades: number; unpriced: number };
export type InsiderWindow = { days: number; bought: InsiderSide; sold: InsiderSide };
export type InsiderTotals = { m3: InsiderWindow; m12: InsiderWindow };

/** Purchases (code P) and sales (code S) in the last 91 and 365 days, by transaction day. Dollars leave out trades with no price. Pure. */
export function insiderTotals(filings: Form4Filing[], today: string): InsiderTotals {
  const window = (days: number): InsiderWindow => {
    const side = (): InsiderSide => ({ shares: 0, dollars: 0, trades: 0, unpriced: 0 });
    const w: InsiderWindow = { days, bought: side(), sold: side() };
    const t0 = Date.parse(`${today}T00:00:00Z`);
    for (const f of filings) {
      for (const t of f.transactions) {
        if (t.code !== "P" && t.code !== "S") continue;
        const day = t.date ?? f.filed;
        const age = Math.round((t0 - Date.parse(`${day}T00:00:00Z`)) / 86400_000);
        if (!Number.isFinite(age) || age < 0 || age > days || t.shares == null || !(t.shares > 0)) continue;
        const s = t.code === "P" ? w.bought : w.sold;
        s.trades += 1;
        s.shares += t.shares;
        if (t.price != null && t.price > 0) s.dollars += t.shares * t.price;
        else s.unpriced += 1;
      }
    }
    return w;
  };
  return { m3: window(91), m12: window(365) };
}
