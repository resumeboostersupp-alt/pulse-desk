// GovInfo (api.govinfo.gov, the US Government Publishing Office): the Federal Register, public laws and enrolled
// bills, kept for settlement facts on executive-order and law questions, a "Federal actions" list on the Strategic
// materials tab and a "New in the Federal Register today" line on the News tab. Pure: parsing, tagging, keeping and
// matching. The reading and storing is in govinfo.server.ts. Context only: no lean, no score, nothing tested.
//
// KEY: DATA_GOV_API_KEY, the api.data.gov key that already serves Congress.gov and openFEC (congress-bills.ts,
// fec-totals.ts). api.data.gov takes it in the X-Api-Key header, so no URL built here ever holds it.
//
// RESPONSE SHAPES relied on (read 2026-12-07 with the public DEMO_KEY; trimmed copies in src/lib/__fixtures__/govinfo):
//  - GET /collections/{FR|PLAW|BILLS}/{lastModifiedStart}?pageSize=&offsetMark=* gives { count, nextPage, packages:
//    [{ packageId, lastModified, dateIssued, docClass, title, congress }] }.
//  - GET /packages/FR-YYYY-MM-DD/mods is the whole issue's MODS record (about 640 KB for a 114-document issue): one
//    <relatedItem type="constituent"> per document with <granuleClass> (PRESDOCU, RULE, PRORULE, NOTICE...),
//    <frDocNumber>, <agency order="n">, <abstract>, <action>, <identifier type="FR citation">, and on presidential
//    documents <presidentialDoc date="2025-04-02" number="14257" type="EXECORD"/>.
//  - GET /packages/PLAW-119publ149/mods names the law's bills: <bill congress="119" number="8552" priority="primary"
//    type="HR"/> (a companion bill comes with priority="secondary").
// GovInfo restamps lastModified on whole collections now and then (every public law was restamped on 2026-12-02 and
// 2026-12-07), so a lastModified window can hold thousands of old packages: the reader pages with a cap and filters.

export const GOVINFO_API = "https://api.govinfo.gov";
export const ENV = "DATA_GOV_API_KEY";
export const SOURCE = "GovInfo (US Government Publishing Office)";

/** Bill types as GovInfo writes them in package ids (BILLS-119hr8552enr) and in law records (type="HR"). */
export type BillType = "hr" | "s" | "hjres" | "sjres" | "hconres" | "sconres" | "hres" | "sres";
const BILL_TYPES = new Set<BillType>(["hr", "s", "hjres", "sjres", "hconres", "sconres", "hres", "sres"]);
export const SHOW_TYPE: Record<BillType, string> = { hr: "H.R.", s: "S.", hjres: "H.J.Res.", sjres: "S.J.Res.", hconres: "H.Con.Res.", sconres: "S.Con.Res.", hres: "H.Res.", sres: "S.Res." };

export type Topic = "presidential" | "trade" | "s232" | "minerals" | "dpa" | "energy" | "sanctions" | "sec" | "cftc" | "fda";
export const TOPIC_WORDS: Record<Topic, string> = {
  presidential: "Presidential document",
  trade: "Tariffs and trade",
  s232: "Section 232 (imports and national security)",
  minerals: "Critical minerals",
  dpa: "Defense Production Act",
  energy: "Energy",
  sanctions: "Sanctions (OFAC)",
  sec: "SEC rule",
  cftc: "CFTC rule",
  fda: "FDA",
};

/** One Federal Register document the site keeps. */
export type FrDoc = {
  /** FR document number, e.g. "2025-06063". */
  id: string;
  /** The issue's date (YYYY-MM-DD). */
  date: string;
  /** GovInfo's class: PRESDOCU, RULE, PRORULE, NOTICE. */
  cls: string;
  title: string;
  agencies: string[];
  /** e.g. "90 FR 15041". */
  cite: string | null;
  url: string;
  topics: Topic[];
  /** Presidential documents only: "EXECORD", "PROCLAMATION"... as GovInfo writes it. */
  pdType?: string;
  /** Presidential documents only: the executive order or proclamation number. */
  pdNumber?: number;
  /** Presidential documents only: the date it was signed (YYYY-MM-DD). */
  signed?: string;
};

export type PublicLaw = {
  congress: number;
  number: number;
  title: string;
  date: string;
  url: string;
  /** The law's bills from its MODS record; null until that record has been read. */
  bills: Array<{ type: BillType; number: number; primary: boolean }> | null;
};

export type EnrolledBill = { congress: number; type: BillType; number: number; title: string; date: string; url: string };

export type CollectionPackage = { packageId: string; lastModified: string; dateIssued: string; title: string; docClass: string; congress: number | null };

const str = (v: unknown) => (typeof v === "string" ? v : "");
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// ------------------------------------------------------------------------------------------------ addresses

/** A collection's packages changed since a time. Holds no key: the key travels in the X-Api-Key header. */
export function collectionUrl(collection: "FR" | "PLAW" | "BILLS", sinceIso: string, opts: { offsetMark?: string; pageSize?: number; congress?: number; docClass?: string; billVersion?: string } = {}): string {
  const since = new Date(sinceIso).toISOString().replace(/\.\d{3}Z$/, "Z");
  const q = new URLSearchParams({ pageSize: String(opts.pageSize ?? 100), offsetMark: opts.offsetMark ?? "*" });
  if (opts.congress) q.set("congress", String(opts.congress));
  if (opts.docClass) q.set("docClass", opts.docClass);
  if (opts.billVersion) q.set("billVersion", opts.billVersion);
  return `${GOVINFO_API}/collections/${collection}/${since}?${q.toString()}`;
}

export const packageModsUrl = (packageId: string) => `${GOVINFO_API}/packages/${encodeURIComponent(packageId)}/mods`;
export const detailsUrl = (packageId: string, granuleId?: string) => `https://www.govinfo.gov/app/details/${packageId}${granuleId ? `/${granuleId}` : ""}`;

/** The offsetMark to ask for next, read from a nextPage link; null at the end. */
export function nextOffsetMark(nextPage: unknown): string | null {
  if (typeof nextPage !== "string" || !nextPage) return null;
  try {
    return new URL(nextPage).searchParams.get("offsetMark");
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------------------------------------ parsing

/** A collection page: its packages (malformed rows dropped) and the next offsetMark. Null when it is not one. */
export function parseCollection(json: unknown): { packages: CollectionPackage[]; next: string | null } | null {
  const j = json as { packages?: unknown; nextPage?: unknown } | null;
  if (!j || typeof j !== "object" || !Array.isArray(j.packages)) return null;
  const packages: CollectionPackage[] = [];
  for (const raw of j.packages) {
    const p = raw as Record<string, unknown>;
    const packageId = str(p?.packageId);
    const dateIssued = str(p?.dateIssued);
    if (!packageId || !ISO_DAY.test(dateIssued)) continue;
    const c = Number(p.congress);
    packages.push({ packageId, lastModified: str(p.lastModified), dateIssued, title: str(p.title).trim(), docClass: str(p.docClass), congress: Number.isInteger(c) && c > 0 ? c : null });
  }
  return { packages, next: nextOffsetMark(j.nextPage) };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function unescapeXml(s: string): string {
  return s
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, k: string) => ENTITIES[k])
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, " ")
    .trim();
}
const tag = (block: string, re: RegExp) => {
  const m = re.exec(block);
  return m ? unescapeXml(m[1]) : null;
};

/** The documents in an FR issue's MODS record, or in one document's own record. Unrecognised blocks are skipped. */
export function parseFrMods(xml: string, packageId: string): FrDoc[] {
  if (typeof xml !== "string" || !xml.includes("<mods")) return [];
  const dateM = /^FR-(\d{4}-\d{2}-\d{2})$/.exec(packageId);
  const issueDate = dateM?.[1] ?? tag(xml, /<dateIssued[^>]*>([^<]+)<\/dateIssued>/) ?? "";
  if (!ISO_DAY.test(issueDate)) return [];
  const pieces = xml.split('<relatedItem type="constituent"');
  const blocks = pieces.length > 1 ? pieces.slice(1) : [xml];
  const out: FrDoc[] = [];
  for (const b of blocks) {
    const id = tag(b, /<frDocNumber>([^<]+)<\/frDocNumber>/);
    const cls = tag(b, /<granuleClass>([^<]+)<\/granuleClass>/);
    const title = tag(b, /<titleInfo>\s*<title>([^<]+)<\/title>/);
    if (!id || !cls || !title || !/^[\w-]{4,40}$/.test(id)) continue;
    const agencies = [...b.matchAll(/<agency order="\d+">([^<]+)<\/agency>/g)].map((m) => unescapeXml(m[1])).slice(0, 3);
    const abstract = tag(b, /<abstract>([^<]*)<\/abstract>/) ?? "";
    const action = tag(b, /<action>([^<]*)<\/action>/) ?? "";
    const cite = tag(b, /<identifier type="FR citation">([^<]+)<\/identifier>/);
    const doc: FrDoc = { id, date: issueDate, cls, title: title.slice(0, 300), agencies, cite, url: detailsUrl(packageId, id), topics: [] };
    if (cls === "PRESDOCU") {
      const pd = /<presidentialDoc\s([^>]*)\/?>/.exec(b);
      const attr = (name: string) => (pd ? (new RegExp(`\\b${name}="([^"]*)"`).exec(pd[1])?.[1] ?? null) : null);
      const type = attr("type");
      const num = Number(attr("number") ?? NaN);
      const eoText = tag(b, /<identifier type="presidential executive order number">Executive Order (\d+)<\/identifier>/);
      if (type) doc.pdType = type.toUpperCase();
      if (Number.isInteger(num) && num > 0) doc.pdNumber = num;
      else if (eoText && Number.isInteger(Number(eoText))) {
        doc.pdNumber = Number(eoText);
        doc.pdType ??= "EXECORD";
      }
      const signed = attr("date");
      if (signed && ISO_DAY.test(signed)) doc.signed = signed;
    }
    doc.topics = topicsOf({ cls, title, agencies, abstract, action });
    out.push(doc);
  }
  return out;
}

/** A public law's record: its bills (primary first). Null when the record names none. */
export function parseLawMods(xml: string): PublicLaw["bills"] {
  if (typeof xml !== "string") return null;
  const bills: NonNullable<PublicLaw["bills"]> = [];
  for (const m of xml.matchAll(/<bill\s([^>]*)\/?>/g)) {
    const attr = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(m[1])?.[1] ?? "";
    const type = attr("type").toLowerCase() as BillType;
    const number = Number(attr("number"));
    if (!BILL_TYPES.has(type) || !Number.isInteger(number) || number < 1) continue;
    const primary = attr("priority") === "primary";
    const k = `${type}${number}`;
    const had = bills.find((x) => `${x.type}${x.number}` === k);
    if (had) {
      had.primary ||= primary;
      continue;
    }
    bills.push({ type, number, primary });
  }
  bills.sort((a, b) => Number(b.primary) - Number(a.primary));
  return bills.length ? bills : null;
}

/** A public law from a PLAW package row (PLAW-119publ149). Null for private laws and anything unrecognised. */
export function lawFromPackage(p: CollectionPackage): PublicLaw | null {
  const m = /^PLAW-(\d{2,3})publ(\d{1,4})$/.exec(p.packageId);
  if (!m) return null;
  return { congress: Number(m[1]), number: Number(m[2]), title: p.title.slice(0, 300), date: p.dateIssued, url: detailsUrl(p.packageId), bills: null };
}

/** An enrolled bill (passed both chambers in the same text) from a BILLS package row (BILLS-119hr8552enr). */
export function enrolledFromPackage(p: CollectionPackage): EnrolledBill | null {
  const m = /^BILLS-(\d{2,3})(hr|s|hjres|sjres|hconres|sconres|hres|sres)(\d{1,5})enr$/.exec(p.packageId);
  if (!m) return null;
  return { congress: Number(m[1]), type: m[2] as BillType, number: Number(m[3]), title: p.title.slice(0, 300), date: p.dateIssued, url: detailsUrl(p.packageId) };
}

// ------------------------------------------------------------------------------------------------ the market-relevant list

/**
 * The fixed list of market-relevant documents. Every presidential document is kept. Rules and notices are kept when
 * their title (or, for rules, their summary) names one of a few topics. Routine filings that would bury the list
 * are left out on purpose: exchange rule filings (SEC "Self-Regulatory Organizations" notices), anti-dumping and
 * countervailing duty reviews of single products, and FERC's daily filing notices.
 */
export function topicsOf(d: { cls: string; title: string; agencies: string[]; abstract?: string; action?: string }): Topic[] {
  const t = d.title;
  const isRule = d.cls === "RULE" || d.cls === "PRORULE";
  const text = isRule || d.cls === "PRESDOCU" ? `${t} ${d.abstract ?? ""} ${d.action ?? ""}` : t;
  const ag = d.agencies.join(" | ").toLowerCase();
  const out = new Set<Topic>();
  if (d.cls === "PRESDOCU") out.add("presidential");
  const routineTrade = /\bantidumping\b|\bcountervailing\b|foreign-trade zone/i.test(t) && !/section 232|section 301/i.test(t);
  if (!routineTrade && (/\btariffs?\b|section 232|section 301|reciprocal trade|harmonized tariff|entity list|export administration regulations/i.test(text) || ag.includes("united states trade representative") || (ag.includes("bureau of industry and security") && isRule))) out.add("trade");
  if (/critical minerals?|rare earth|\blithium\b|\bcobalt\b|\bgraphite\b|\bgallium\b|\bgermanium\b|\bantimony\b|\btungsten\b|national defense stockpile|strategic and critical materials/i.test(isRule || d.cls === "PRESDOCU" ? text : t)) out.add("minerals");
  if (/section 232|adjusting imports of/i.test(text)) out.add("s232");
  if (/defense production act|priorities and allocations?\b/i.test(text)) out.add("dpa");
  const ferc = ag.includes("federal energy regulatory commission");
  if ((ag.includes("department of energy") && !ferc && isRule) || /strategic petroleum reserve|liquefied natural gas|\blng\b|energy emergency/i.test(t)) out.add("energy");
  if (ag.includes("office of foreign assets control") || /\bsanctions?\b/i.test(t)) out.add("sanctions");
  if (ag.includes("securities and exchange commission") && isRule) out.add("sec");
  if (ag.includes("commodity futures trading commission") && isRule) out.add("cftc");
  if (ag.includes("food and drug administration") && /\bapprov|\blicen[cs]e\b|withdrawal of approval|revocation/i.test(t)) out.add("fda");
  return [...out];
}

// ------------------------------------------------------------------------------------------------ the kept store

export type GovInfoStore = {
  /** FR: the lastModified cursor (ISO) the next list starts from, and an offsetMark when a list was cut short. */
  fr: {
    since: string | null;
    resume?: { since: string; mark: string } | null;
    /** Issues read, by package id, with their date (kept 30 days so a restamped issue is not read twice). */
    done: Record<string, string>;
    /** Issues found but not read yet. */
    pending?: Array<{ packageId: string; dateIssued: string }>;
    docs: FrDoc[];
    /** The dates of every issue read (30 days), so a "no match" can say which issues it covers. */
    issues: string[];
  };
  laws: { since: string | null; resume?: { since: string; mark: string } | null; items: PublicLaw[]; plain?: boolean };
  enr: { since: string | null; resume?: { since: string; mark: string } | null; items: EnrolledBill[]; off?: string | null };
  /** When the last full read finished (ms). */
  at?: number;
};

export const emptyStore = (): GovInfoStore => ({ fr: { since: null, done: {}, docs: [], issues: [] }, laws: { since: null, items: [] }, enr: { since: null, items: [] } });

const DAY = 86400_000;
/** Presidential documents are kept 400 days, so an executive-order question can be checked against a year of them. */
export const KEEP_PRESIDENTIAL_DAYS = 400;
export const KEEP_OTHER_DAYS = 60;
export const MAX_DOCS = 1200;

/** Adds an issue's kept documents, drops old ones, and keeps the list newest first. Pure. */
export function mergeDocs(old: FrDoc[], add: FrDoc[], now: number): FrDoc[] {
  const byId = new Map<string, FrDoc>();
  for (const d of [...old, ...add]) byId.set(d.id, d);
  const cutoff = (days: number) => new Date(now - days * DAY).toISOString().slice(0, 10);
  const keepP = cutoff(KEEP_PRESIDENTIAL_DAYS);
  const keepO = cutoff(KEEP_OTHER_DAYS);
  return [...byId.values()]
    .filter((d) => d.topics.length > 0 && d.date >= (d.cls === "PRESDOCU" ? keepP : keepO))
    .sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date < b.date ? 1 : -1))
    .slice(0, MAX_DOCS);
}

// ------------------------------------------------------------------------------------------------ questions

/** The executive order a text names by number: "Executive Order 14257", "EO 14257", "E.O. 14,257". */
export function findEoNumber(text: string): number | null {
  const m = /\b(?:executive\s+order|e\.?\s?o\.?)\s*(?:no\.?\s*|number\s*|#\s*)?(1\d)[,]?(\d{3})\b/i.exec(text ?? "");
  return m ? Number(`${m[1]}${m[2]}`) : null;
}

export const EO_WORDS = /\bexecutive orders?\b|\b(?:e\.o\.|eo)\s*#?\s*1\d,?\d{3}\b|\bproclamation\b/i;
const STOP = new Set("the a an of to in on for and or by with will trump biden president presidents sign signs signed issue issues issued executive order orders eo before after end this that be is are any new us u.s. united states federal 2025 2026 2027 2028 january february march april may june july august september october november december dec jan feb mar apr jun jul aug sep sept oct nov".split(" "));
const wordsOf = (s: string) => (s.toLowerCase().match(/[a-z][a-z'-]{2,}/g) ?? []).map((w) => w.replace(/'s$/, "")).filter((w) => !STOP.has(w));

export type Fact = { kind: "settled" | "possible" | "none"; text: string; url: string; asOf: string };

const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const pdWord = (t: string | undefined) => (!t ? "Presidential document" : /EXECORD/.test(t) ? "EO" : /PROC/.test(t) ? "Proclamation" : /MEMO/.test(t) ? "Memorandum" : /DETERM/.test(t) ? "Determination" : "Presidential document");
const FR_SEARCH = "https://www.govinfo.gov/app/collection/fr";

/**
 * What the Federal Register says about an executive-order question. An order named by number is settled only by that
 * exact number; a question that names no number gets at most a "possible match" on its title's words, never a
 * settlement. Null when the question is not about an executive order or nothing has been read yet.
 */
export function eoFact(q: { title: string; rules?: string }, store: Pick<GovInfoStore, "fr">): Fact | null {
  const title = q.title ?? "";
  const number = findEoNumber(title) ?? (EO_WORDS.test(title) ? findEoNumber(q.rules ?? "") : null);
  if (number == null && !/\bexecutive orders?\b/i.test(title)) return null;
  const issues = [...store.fr.issues].sort();
  if (!issues.length) return null;
  const first = issues[0];
  const through = issues[issues.length - 1];
  const gaps = (store.fr.pending ?? []).length;
  const gapNote = gaps ? ` ${gaps} issue${gaps === 1 ? " is" : "s are"} in that span still to be read.` : "";
  const eos = store.fr.docs.filter((d) => d.cls === "PRESDOCU" && d.pdType === "EXECORD" && d.pdNumber != null);
  if (number != null) {
    const hit = eos.find((d) => d.pdNumber === number);
    if (hit) return { kind: "settled", text: `GovInfo: EO ${number} signed ${hit.signed ? longDate(hit.signed) : "(date not given)"}${hit.cite ? ` (${hit.cite})` : ""}, "${hit.title}"`, url: hit.url, asOf: hit.date };
    const nums = eos.map((d) => d.pdNumber as number);
    if (nums.length && number < Math.min(...nums)) return { kind: "none", text: `EO ${number} is older than the Federal Register issues this site has read (${longDate(first)} to ${longDate(through)}), so it is not checked here.`, url: FR_SEARCH, asOf: through };
    return { kind: "none", text: `No EO ${number} in the Federal Register issues read from ${longDate(first)} through ${longDate(through)}. An order is printed there a few days after it is signed.${gapNote}`, url: FR_SEARCH, asOf: through };
  }
  // No number: compare the question's own words with the titles of the orders read.
  const want = new Set(wordsOf(title));
  if (want.size === 0) return null;
  let best: { d: FrDoc; n: number } | null = null;
  for (const d of eos) {
    const n = new Set(wordsOf(d.title).filter((w) => want.has(w))).size;
    if (n >= 2 && (!best || n > best.n || (n === best.n && d.date > best.d.date))) best = { d, n };
  }
  if (best) return { kind: "possible", text: `Possible match, not settled: EO ${best.d.pdNumber} "${best.d.title}" signed ${best.d.signed ? longDate(best.d.signed) : "(date not given)"}${best.d.cite ? ` (${best.d.cite})` : ""}. Matched on title words only; check it against the question's rules.`, url: best.d.url, asOf: best.d.date };
  return { kind: "none", text: `No executive order with a title sharing this question's words in the Federal Register issues read from ${longDate(first)} through ${longDate(through)}. Titles can be worded differently, and an order is printed a few days after it is signed.${gapNote}`, url: FR_SEARCH, asOf: through };
}

export type BillAsk = { congress: number; type: BillType; number: number };

/** The "<Name> Act" a question names, e.g. "the GENIUS Act" → "genius act". Null when none. */
export function actName(title: string): string | null {
  const m = /\b((?:[A-Z][\w'’.&-]*\s+){0,8}?(?:[A-Z][\w'’.&-]*)\s+Act)\b/.exec(title ?? "");
  if (!m) return null;
  const name = m[1].replace(/^(?:Will|Does|Did|Is|The|Congress|Trump|Biden|President|Senate|House)\s+/g, "").replace(/^(?:the|The)\s+/, "");
  const norm = name.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
  return norm.split(" ").length >= 2 ? norm : null;
}

/**
 * What GovInfo says about a law question. A bill named by number is settled only when a public law's own record names
 * that bill as its primary bill; a law found only by the act's name is a "possible match". `lawsComplete` says every
 * kept law's record has been read and the list itself was read to the end (`complete`); until then a "no law" answer
 * is not given.
 */
export function lawFact(ask: BillAsk | null, title: string, store: Pick<GovInfoStore, "laws" | "enr">, lawsAsOf: string | null, complete = true): Fact | null {
  const laws = store.laws.items;
  if (!laws.length || !lawsAsOf) return null;
  const through = lawsAsOf.slice(0, 10);
  if (ask) {
    const name = `${SHOW_TYPE[ask.type]} ${ask.number}`;
    const ofCongress = laws.filter((l) => l.congress === ask.congress);
    const primary = ofCongress.find((l) => l.bills?.some((b) => b.primary && b.type === ask.type && b.number === ask.number));
    if (primary) return { kind: "settled", text: `GovInfo: ${name} became Public Law ${primary.congress}-${primary.number}, dated ${longDate(primary.date)} ("${primary.title}")`, url: primary.url, asOf: primary.date };
    const companion = ofCongress.find((l) => l.bills?.some((b) => b.type === ask.type && b.number === ask.number));
    if (companion) return { kind: "possible", text: `Possible match, not settled: ${name} is listed as a companion of Public Law ${companion.congress}-${companion.number} ("${companion.title}"), which was enacted from a different bill.`, url: companion.url, asOf: companion.date };
    const enr = store.enr.items.find((e) => e.congress === ask.congress && e.type === ask.type && e.number === ask.number);
    const unread = !complete || ofCongress.some((l) => l.bills == null);
    if (enr) return { kind: "none", text: `GovInfo: ${name} passed both chambers (enrolled bill printed ${longDate(enr.date)}); ${unread ? "the public laws are still being checked" : `no public law from it through ${longDate(through)}`}.`, url: enr.url, asOf: enr.date };
    if (unread) return null;
    return { kind: "none", text: `No public law from ${name} (${ask.congress}th Congress) in GovInfo through ${longDate(through)}.`, url: "https://www.govinfo.gov/app/collection/plaw", asOf: through };
  }
  const act = actName(title);
  if (!act) return null;
  const has = (t: string) => t.toLowerCase().replace(/[’']/g, "'").includes(act);
  const law = laws.find((l) => has(l.title));
  if (law) return { kind: "possible", text: `Possible match, not settled: Public Law ${law.congress}-${law.number} "${law.title}", dated ${longDate(law.date)}. Matched on the act's name only; check it is the same act.`, url: law.url, asOf: law.date };
  const enr = store.enr.items.find((e) => has(e.title));
  if (enr) return { kind: "possible", text: `Possible match, not settled: an enrolled bill "${enr.title}" (${SHOW_TYPE[enr.type]} ${enr.number}) passed both chambers, printed ${longDate(enr.date)}. Matched on the act's name only.`, url: enr.url, asOf: enr.date };
  return null;
}

// ------------------------------------------------------------------------------------------------ page lists

export type GovInfoDigest = {
  /** The newest issue read (YYYY-MM-DD) and its market-relevant presidential documents. */
  today: { date: string; docs: FrDoc[] } | null;
  /** DPA, Section 232 and critical-minerals documents of the last 60 days, newest first. */
  federalActions: FrDoc[];
  readAt: string | null;
  note: string | null;
};

/** The News line and the Strategic list from the store. Pure. `today` is the New York date. */
export function digestOf(store: GovInfoStore | null, today: string, readAt: string | null, note: string | null): GovInfoDigest {
  if (!store) return { today: null, federalActions: [], readAt, note };
  const issues = store.fr.issues.filter((d) => d <= today).sort();
  const newest = issues[issues.length - 1] ?? null;
  const todayDocs = newest ? store.fr.docs.filter((d) => d.date === newest && d.cls === "PRESDOCU") : [];
  const federalActions = store.fr.docs.filter((d) => d.topics.includes("dpa") || d.topics.includes("minerals") || d.topics.includes("s232")).slice(0, 40);
  return { today: newest ? { date: newest, docs: todayDocs } : null, federalActions, readAt, note };
}
