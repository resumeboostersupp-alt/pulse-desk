// Small-company deals: pure readers of the SEC papers a deal is recorded in (smalldeals stage B). No I/O.
//
// SHAPES ARE FROM THE SEC'S DOCUMENTATION, NOT FROM A LIVE ANSWER: sec.gov refuses the machine this was written on, so
// every parser is tested on synthetic text written to the documented shape and is tolerant (a missing field is null,
// never a guess). The first stored answers on the deployed server are the check; the sample route shows them.
//   daily index   www.sec.gov/Archives/edgar/daily-index/YYYY/QTRn/form.YYYYMMDD.idx: fixed-width text, one filing a line
//   filing index  www.sec.gov/Archives/edgar/data/<cik>/<accession without dashes>/<accession>-index.htm: an HTML table
//                 (Seq, Description, Document, Type, Size) listing the main paper and its exhibits
//   8-K           the main paper (HTML): "Item 1.01 ..." and "Item 3.02 ..." sections in its text
//   Form D        primary_doc.xml in the filing folder (the SEC's Form D XML technical specification)
//   Schedule 13D  since December 2024 filed as XML (primary_doc.xml); older ones as HTML or text with the cover page

// ---------------------------------------------------------------- addresses

const ACC = /^\d{10}-\d{2}-\d{6}$/;

/** "2026-12-11" -> the daily form index for that day; null for a bad day. */
export function dailyIndexUrl(day: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const q = Math.floor((Number(m[2]) - 1) / 3) + 1;
  return `https://www.sec.gov/Archives/edgar/daily-index/${m[1]}/QTR${q}/form.${m[1]}${m[2]}${m[3]}.idx`;
}

/** The quarter's daily-index folder listing (EDGAR answers every Archives folder as index.json). */
export function dailyListingUrl(day: string): string | null {
  const u = dailyIndexUrl(day);
  return u ? u.replace(/form\.\d{8}\.idx$/, "index.json") : null;
}

/**
 * The days a quarter's listing names a form index for ("form.20261211.idx" -> "2026-12-11"); null when the answer is
 * not the listing's shape. EDGAR answers a file it does not hold with 403, the same status as a refusal, so the daily
 * reader asks only for days the listing names (smalldeals fix, 2026-12-14).
 */
export function parseDailyListing(json: unknown): Set<string> | null {
  let v: unknown = json;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  const items = (v as { directory?: { item?: unknown } } | null)?.directory?.item;
  if (!Array.isArray(items)) return null;
  const out = new Set<string>();
  for (const it of items) {
    const m = /^form\.(\d{4})(\d{2})(\d{2})\.idx$/.exec(String((it as { name?: unknown })?.name ?? ""));
    if (m) out.add(`${m[1]}-${m[2]}-${m[3]}`);
  }
  return out;
}

export function folderUrl(cik: string, accession: string): string | null {
  const c = String(Number(cik));
  if (!ACC.test(accession) || !/^\d+$/.test(c) || c === "0") return null;
  return `https://www.sec.gov/Archives/edgar/data/${c}/${accession.replace(/-/g, "")}`;
}

export function filingIndexUrl(cik: string, accession: string): string | null {
  const f = folderUrl(cik, accession);
  return f ? `${f}/${accession}-index.htm` : null;
}

/** A document of the filing by its file name (no folders, no "..": a name read from a page never leaves the folder). */
export function documentUrl(cik: string, accession: string, name: string): string | null {
  const f = folderUrl(cik, accession);
  const n = name.split("/").pop() ?? "";
  if (!f || !/^[A-Za-z0-9._-]{1,120}$/.test(n) || n.startsWith(".")) return null;
  return `${f}/${n}`;
}

/** The public page of a filing, for the reader's own browser (the site never asks it). */
export function filingPageUrl(cik: string, accession: string): string | null {
  return filingIndexUrl(cik, accession);
}

// ---------------------------------------------------------------- the daily index

export type IndexRow = { form: string; company: string; cik: string; day: string; accession: string };

/** Forms a deal can be recorded in. Amendments by the same rule. */
export const DEAL_FORMS = /^(8-K|6-K|D|SC 13D|SCHEDULE 13D)(\/A)?$/;

const ROW = /^(\S(?:.*?\S)?)\s{2,}(\S(?:.*?\S)?)\s{2,}(\d{1,10})\s+(\d{8}|\d{4}-\d{2}-\d{2})\s+(edgar\/data\/\S+)\s*$/;

/** The day's form index -> one row per filing (header lines and anything unreadable skipped). */
export function parseDailyIndex(text: string): IndexRow[] {
  const out: IndexRow[] = [];
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const m = ROW.exec(line);
    if (!m) continue;
    const file = m[5].split("/").pop() ?? "";
    const accession = file.replace(/\.txt$/i, "");
    if (!ACC.test(accession)) continue;
    const d = m[4].includes("-") ? m[4] : `${m[4].slice(0, 4)}-${m[4].slice(4, 6)}-${m[4].slice(6, 8)}`;
    out.push({ form: m[1].trim(), company: m[2].trim(), cik: String(Number(m[3])), day: d, accession });
  }
  return out;
}

// ---------------------------------------------------------------- HTML to text

const ENT: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: "-", mdash: "-", sect: "§", middot: "·", bull: "·" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff) return " ";
      const ch = String.fromCodePoint(n);
      return n === 160 ? " " : /[‘’]/.test(ch) ? "'" : /[“”]/.test(ch) ? '"' : /[–—]/.test(ch) ? "-" : ch;
    }
    return ENT[e.toLowerCase()] ?? all;
  });
}

/** A filing's HTML (or text) as plain text: blocks on their own lines, spaces collapsed. */
export function htmlToText(html: string): string {
  let s = String(html ?? "");
  s = s.replace(/<(script|style|head)[\s\S]*?<\/\1\s*>/gi, " ");
  s = s.replace(/<ix:header[\s\S]*?<\/ix:header\s*>/gi, " ");
  s = s.replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6]|table|center)\s*>/gi, "\n");
  s = s.replace(/<\/t[dh]\s*>/gi, " ");
  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  return s
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------- the filing index page

export type IndexDoc = { seq: string; description: string; name: string; type: string };

/** The filing index page -> its documents (main paper and exhibits), in the page's order. */
export function parseFilingIndex(html: string): IndexDoc[] {
  const out: IndexDoc[] = [];
  for (const tr of String(html ?? "").match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = tr.match(/<td[\s\S]*?<\/td>/gi);
    if (!cells || cells.length < 4) continue;
    const href = /href\s*=\s*"([^"]+)"/i.exec(cells[2])?.[1] ?? "";
    let name = href.split("/").pop() ?? "";
    // Inline XBRL viewer links look like /ix?doc=/Archives/.../file.htm: the file is the last part.
    name = name.replace(/^.*doc=/, "").split("/").pop() ?? "";
    const text = (c: string) => htmlToText(c).replace(/\s+/g, " ").trim();
    const type = text(cells[3]);
    if (!name || !type) continue;
    out.push({ seq: text(cells[0]), description: text(cells[1]), name, type });
  }
  return out;
}

const EXHIBIT_WORDS = /purchase agreement|subscription|investment agreement|securities purchase|stock purchase|share purchase|licen[cs]e|supply|distribution|offtake|joint venture|collaboration|strategic|note|warrant|preferred|certificate of designation/i;

/**
 * The exhibits worth reading for the deal's terms: agreements first (EX-10 with deal words, then any EX-10, then the
 * instruments EX-4), then the press release (EX-99.1). At most `max`.
 */
export function dealExhibits(docs: readonly IndexDoc[], max = 2): IndexDoc[] {
  const ex = docs.filter((d) => /^EX-/i.test(d.type) && /\.(htm|html|txt)$/i.test(d.name));
  const score = (d: IndexDoc): number => {
    const t = d.type.toUpperCase();
    const words = EXHIBIT_WORDS.test(`${d.description} ${d.name}`);
    if (/^EX-10/.test(t)) return words ? 0 : 2;
    if (/^EX-4/.test(t)) return words ? 1 : 3;
    if (/^EX-99\.1$/.test(t)) return 4;
    return 9;
  };
  return ex
    .map((d, i) => ({ d, i, s: score(d) }))
    .filter((x) => x.s < 9)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, max)
    .map((x) => x.d);
}

/** The main paper of the filing: the document whose type is the form itself (first one), else the first row. */
export function mainDocument(docs: readonly IndexDoc[], form: string): IndexDoc | null {
  const f = form.toUpperCase().replace(/\/A$/, "");
  return docs.find((d) => d.type.toUpperCase().replace(/\/A$/, "") === f && /\.(htm|html|txt|xml)$/i.test(d.name)) ?? docs.find((d) => /\.(htm|html|txt)$/i.test(d.name)) ?? null;
}

// ---------------------------------------------------------------- 8-K items

/** The text of each "Item N.NN" section of an 8-K, keyed "1.01", "3.02" ... (the first long section wins). */
export function itemSections(text: string): Record<string, string> {
  const t = String(text ?? "");
  const re = /(?:^|\n)\s*item\s+(\d)\.(\d{2})\b\.?/gi;
  const hits: Array<{ item: string; at: number; body: number }> = [];
  for (let m = re.exec(t); m; m = re.exec(t)) hits.push({ item: `${m[1]}.${m[2]}`, at: m.index, body: m.index + m[0].length });
  const out: Record<string, string> = {};
  for (let i = 0; i < hits.length; i++) {
    const body = t.slice(hits[i].body, i + 1 < hits.length ? hits[i + 1].at : t.length).trim();
    // A table of contents lists each item with no body: keep the longest section per item.
    if (body.length > (out[hits[i].item]?.length ?? 0)) out[hits[i].item] = body.slice(0, 20_000);
  }
  return out;
}

// ---------------------------------------------------------------- Form D

export type FormD = {
  issuer: string | null;
  industry: string | null;
  equity: boolean;
  debt: boolean;
  option: boolean;
  pooledFund: boolean;
  offered: number | null;
  /** "Indefinite" offerings carry no total. */
  indefinite: boolean;
  sold: number | null;
  investors: number | null;
  nonAccredited: boolean | null;
  firstSale: string | null;
  exemptions: string[];
  relatedPersons: Array<{ name: string; relationships: string[] }>;
  /** Brokers or finders paid on the sale (a placement agent). */
  salesRecipients: string[];
  amendment: boolean;
};

const tag = (xml: string, name: string): string | null => {
  const m = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, "i").exec(xml);
  return m ? decodeEntities(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : null;
};
const tags = (xml: string, name: string): string[] => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, "gi"))].map((m) => m[1]);
const num = (s: string | null): number | null => {
  if (s == null) return null;
  const n = Number(s.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const bool = (s: string | null): boolean | null => (s == null ? null : /^(true|y|yes|1)$/i.test(s.trim()) ? true : /^(false|n|no|0)$/i.test(s.trim()) ? false : null);

export function parseFormD(xml: string): FormD | null {
  const x = String(xml ?? "");
  if (!/<(?:\w+:)?edgarSubmission\b/i.test(x) || !/offeringData|primaryIssuer/i.test(x)) return null;
  const issuerBlock = tags(x, "primaryIssuer")[0] ?? x;
  const types = tags(x, "typesOfSecuritiesOffered")[0] ?? "";
  const amounts = tags(x, "offeringSalesAmounts")[0] ?? "";
  const offeredRaw = tag(amounts, "totalOfferingAmount");
  const investorsBlock = tags(x, "investors")[0] ?? "";
  const name = (b: string) => [tag(b, "firstName"), tag(b, "middleName"), tag(b, "lastName")].filter((p) => p && p !== "N/A").join(" ").trim();
  return {
    issuer: tag(issuerBlock, "entityName"),
    industry: tag(x, "industryGroupType"),
    equity: bool(tag(types, "isEquityType")) === true,
    debt: bool(tag(types, "isDebtType")) === true,
    option: bool(tag(types, "isOptionToAcquireType")) === true || bool(tag(types, "isSecurityToBeAcquiredType")) === true,
    pooledFund: bool(tag(types, "isPooledInvestmentFundType")) === true,
    offered: offeredRaw && /indefinite/i.test(offeredRaw) ? null : num(offeredRaw),
    indefinite: !!offeredRaw && /indefinite/i.test(offeredRaw),
    sold: num(tag(amounts, "totalAmountSold")),
    investors: num(tag(investorsBlock, "totalNumberAlreadyInvested")),
    nonAccredited: bool(tag(investorsBlock, "hasNonAccreditedInvestors")),
    firstSale: (() => {
      const v = tag(tags(x, "dateOfFirstSale")[0] ?? "", "value");
      return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    })(),
    exemptions: tags(tags(x, "federalExemptionsExclusions")[0] ?? "", "item").map((s) => s.trim()).filter(Boolean),
    relatedPersons: tags(x, "relatedPersonInfo").map((b) => ({ name: name(tags(b, "relatedPersonName")[0] ?? b), relationships: tags(b, "relationship").map((r) => r.trim()) })).filter((p) => p.name),
    salesRecipients: tags(x, "recipient").map((b) => tag(b, "recipientName") ?? "").filter((n) => n && !/^none$/i.test(n)),
    amendment: bool(tag(x, "isAmendment")) === true,
  };
}

// ---------------------------------------------------------------- Schedule 13D

export type Thirteen = {
  /** Reporting persons, as named on the cover. */
  persons: string[];
  /** The cover's "type of reporting person" codes: CO corporation, IN individual, PN partnership, IA adviser, HC holding company, OO other ... */
  types: string[];
  /** The largest percent of class on the cover. */
  percent: number | null;
  /** Source of funds codes: WC working capital, AF affiliate, OO other, PF personal, BK bank. */
  funds: string[];
  /** Item 4, purpose of the transaction (first 2,000 characters). */
  purpose: string | null;
};

/** A Schedule 13D, XML (since Dec 2024) or HTML/text with a cover page. Null when neither shape is found. */
export function parseThirteenD(doc: string): Thirteen | null {
  const d = String(doc ?? "");
  if (/<(?:\w+:)?edgarSubmission\b/i.test(d)) {
    const persons = [...tags(d, "reportingPersonName"), ...tags(d, "nameOfReportingPerson")].map((s) => decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()).filter(Boolean);
    const types = [...tags(d, "typeOfReportingPerson"), ...tags(d, "reportingPersonType")].flatMap((s) => s.toUpperCase().match(/\b[A-Z]{2}\b/g) ?? []);
    const pcts = [...tags(d, "percentOfClass"), ...tags(d, "classPercent")].map((s) => num(s.replace("%", ""))).filter((n): n is number => n != null);
    const funds = [...tags(d, "fundsSource"), ...tags(d, "sourceOfFunds")].flatMap((s) => s.toUpperCase().match(/\b(WC|AF|OO|PF|BK|SC)\b/g) ?? []);
    const purpose = tag(d, "transactionPurpose") ?? tag(d, "purposeOfTransaction");
    if (!persons.length && !pcts.length) return null;
    return { persons: [...new Set(persons)], types: [...new Set(types)], percent: pcts.length ? Math.max(...pcts) : null, funds: [...new Set(funds)], purpose: purpose ? purpose.slice(0, 2000) : null };
  }
  const t = /<[a-z]/i.test(d) ? htmlToText(d) : d;
  const after = (label: RegExp, len = 200): string[] => [...t.matchAll(new RegExp(`${label.source}[^\\n]*\\n?([^\\n]{1,${len}})`, "gi"))].map((m) => m[1].trim());
  const persons = after(/names? of reporting persons?[^\n]*/).map((s) => s.replace(/^[\d.\s)]+/, "").replace(/I\.R\.S\..*$/i, "").trim()).filter((s) => s && !/^\(?\d+\)?$/.test(s));
  const types = after(/type of reporting person[^\n]*/, 60).flatMap((s) => s.toUpperCase().match(/\b(CO|IN|PN|IA|HC|OO|BD|BK|IC|EP|CP|SV|FI)\b/g) ?? []);
  const pcts = after(/percent of class represented[^\n]*/, 40).map((s) => num((/(\d+(?:\.\d+)?)\s*%/.exec(s) ?? [])[1] ?? null)).filter((n): n is number => n != null);
  const funds = after(/source of funds[^\n]*/, 40).flatMap((s) => s.toUpperCase().match(/\b(WC|AF|OO|PF|BK|SC)\b/g) ?? []);
  const p = /item\s+4\.?\s*purpose of (?:the )?transaction\.?\s*([\s\S]{1,2000}?)(?:\n\s*item\s+5\b|$)/i.exec(t);
  if (!persons.length && !pcts.length) return null;
  return { persons: [...new Set(persons)], types: [...new Set(types)], percent: pcts.length ? Math.max(...pcts) : null, funds: [...new Set(funds)], purpose: p ? p[1].trim() : null };
}
