// cause6 (2026-12-30): decisions of the FDA and first postings of trial results, from the public registers, laid on the
// market's calendar beside the companies' own papers. Pure: register rows and sessions in, events out. No price is read here.
//
// The clock. A decision's date is the day the FDA took it, so the public cannot have known it earlier; it says nothing of
// when the public did know. That is shown by the company's own news paper (8-K 7.01 or 8.01, or a foreign company's 6-K):
// the decision counts from the session that paper could first move, and only when that is the decision's own session or the
// next one. A first posting of results is public by being posted. Everything else has no public day and is left out.
import { makerOf, type Book, type Fit } from "./drug-names.ts";

export const KINDS = [
  { id: "new-drug", what: "A new drug or biologic approved", good: true },
  { id: "new-use", what: "A new use of an approved drug", good: true },
  { id: "rejection", what: "The FDA declined to approve (complete response letter)", good: false },
  { id: "device-approved", what: "A high-risk or first-of-its-kind device approved", good: true },
  { id: "device-cleared", what: "A device cleared as like one already sold (510(k))", good: true },
  { id: "results-posted", what: "Results of a trial first posted on ClinicalTrials.gov", good: null },
] as const;
export type Kind = (typeof KINDS)[number]["id"];
/** One line of a register: the maker's name as written there, its day, what it is about, and the page to look at. */
export type Entry = { kind: Kind; maker: string; day: string; id: string; what: string };
const iso = (d: unknown): string | null => { const s = String(d ?? ""), m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(s) ?? null, u = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); return m ? `${m[1]}-${m[2]}-${m[3]}` : u ? `${u[3]}-${u[1]}-${u[2]}` : null; };
type Row = Record<string, unknown>;
const list = (x: unknown): Row[] => (Array.isArray(x) ? (x as Row[]) : []), text = (x: unknown): string => String(x ?? "").replace(/\s+/g, " ").trim();

/** openFDA drugsfda: first approvals of an application, and approvals of a new use. Generics (ANDA), labels and factories are left out. */
export function fromDrugs(rows: readonly Row[]): Entry[] {
  const out: Entry[] = [];
  for (const r of rows) {
    const id = text(r.application_number);
    if (!/^(NDA|BLA)/.test(id)) continue;
    const p = list(r.products)[0], brand = text(p?.brand_name) || text(list(p?.active_ingredients)[0]?.name) || id;
    for (const s of list(r.submissions)) {
      const day = iso(s.submission_status_date), first = s.submission_type === "ORIG", use = s.submission_type === "SUPPL" && s.submission_class_code === "EFFICACY";
      if (day && s.submission_status === "AP" && (first || use) && s.submission_class_code !== "MEDGAS") out.push({ kind: first ? "new-drug" : "new-use", maker: text(r.sponsor_name), day, id, what: brand });
    }
  }
  return out;
}
/** openFDA complete response letters. The letter's day; the FDA published most letters years later. */
export const fromLetters = (rows: readonly Row[]): Entry[] => rows.flatMap((r) => {
  const day = iso(r.letter_date), file = text(r.file_name), id = /\d{6}/.exec(file)?.[0] ?? file;
  return day && text(r.company_name) ? [{ kind: "rejection" as const, maker: text(r.company_name), day, id, what: `application ${id}` }] : [];
});
/** openFDA PMA: first approvals and those that went the panel's way (new uses). Changes of factories and labels are left out. */
export const fromPma = (rows: readonly Row[]): Entry[] => rows.flatMap((r) => {
  const day = iso(r.decision_date), first = !text(r.supplement_number);
  return day && r.decision_code === "APPR" && (first || r.supplement_type === "Panel Track") ? [{ kind: "device-approved" as const, maker: text(r.applicant), day, id: text(r.pma_number), what: text(r.trade_name) || text(r.generic_name) }] : [];
});
/** openFDA 510(k): cleared devices, and De Novo grants, which are first of their kind. */
export const fromCleared = (rows: readonly Row[]): Entry[] => rows.flatMap((r) => {
  const day = iso(r.decision_date), code = text(r.decision_code), id = text(r.k_number);
  if (!day || !/^(SES|SEKD|DENG)/.test(code)) return [];
  return [{ kind: code === "DENG" || /^DEN/.test(id) ? ("device-approved" as const) : ("device-cleared" as const), maker: text(r.applicant), day, id, what: text(r.device_name) }];
});
/** ClinicalTrials.gov: the day a trial's results were first posted there (days marked as estimates are left out). */
export const fromTrials = (studies: readonly Row[]): Entry[] => studies.flatMap((s) => {
  const p = s.protocolSection as Record<string, Row> | undefined, d = p?.statusModule?.resultsFirstPostDateStruct as Row | undefined, day = iso(d?.date);
  return day && d?.type === "ACTUAL" ? [{ kind: "results-posted" as const, maker: text((p?.sponsorCollaboratorsModule?.leadSponsor as Row | undefined)?.name), day, id: text(p?.identificationModule?.nctId), what: text(p?.identificationModule?.briefTitle) }] : [];
});

/** Where a visitor can look the entry up. */
export function pageOf(kind: Kind, id: string): string {
  if (kind === "results-posted") return `https://clinicaltrials.gov/study/${id}`;
  if (/^(NDA|BLA)/.test(id)) return `https://www.accessdata.fda.gov/scripts/cder/daf/index.cfm?event=overview.process&ApplNo=${id.slice(3)}`;
  if (/^P/.test(id)) return `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpma/pma.cfm?id=${id}`;
  if (/^DEN/.test(id)) return `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/denovo.cfm?id=${id}`;
  if (/^K/.test(id)) return `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm?ID=${id}`;
  return "https://open.fda.gov/apis/transparency/completeresponseletters/";
}

/** Applications the registers show under today's owner that another company held on the day: application, and the day the owner
 * had it. Found by reading every decision that stands beside a company's own paper. */
export const SOLD_LATER: Readonly<Record<string, string>> = { NDA214783: "2021-11-09" /* Rezurock: Kadmon */, P200036: "2025-01-01" /* eCoin: Valencia Technologies */, NDA214900: "2023-03-30" /* Brexafemme: Scynexis */, NDA200327: "2020-05-08", NDA204370: "2020-05-08", NDA211765: "2020-05-08", NDA206494: "2020-05-08" /* Teflaro, Vraylar, Ubrelvy, Avycaz: Allergan */ };

/** An entry that belongs to a listed maker, on the market's calendar. `t`: the session its day falls on or the next one. */
export type Found = Entry & { s: string; how: Fit["how"]; t: number };
export function belong(entries: readonly Entry[], book: Book, sessionOn: (day: string) => number): Found[] {
  return entries.flatMap((e) => { const f = makerOf(book, e.maker, e.day), t = f ? sessionOn(e.day) : -1; return f && t >= 0 && !(e.day < (SOLD_LATER[e.id] ?? "")) ? [{ ...e, s: f.s, how: f.how, t }] : []; });
}
/** The company's own news papers: the sessions they could first move, sorted. */
export type Papers = (symbol: string) => ArrayLike<number> | undefined;
/** The session of the first own paper on the decision's session or up to `wait` later; -1 without one. */
export function toldOn(sessions: ArrayLike<number> | undefined, t: number, wait = 1): number { if (sessions) for (let k = 0; k < sessions.length; k++) if (sessions[k] >= t && sessions[k] <= t + wait) return sessions[k]; return -1; }
/** One event a stock, kind and session: several applications decided together are one piece of news. */
export type Event = { s: string; kind: Kind; t: number; /** The session of the register's day. */ d: number; items: Found[] };
export function eventsOf(found: readonly Found[], papers: Papers, wait = 1): { events: Event[]; untold: Found[] } {
  const by = new Map<string, Event>(), untold: Found[] = [];
  for (const f of found) {
    const t = f.kind === "results-posted" ? f.t : toldOn(papers(f.s), f.t, wait);
    if (t < 0) { untold.push(f); continue; }
    const k = `${f.s}|${f.kind}|${t}`, e = by.get(k);
    if (e) { e.items.push(f); e.d = Math.min(e.d, f.t); } else by.set(k, { s: f.s, kind: f.kind, t, d: f.t, items: [f] });
  }
  return { events: [...by.values()].sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : a.s > b.s ? 1 : a.kind < b.kind ? -1 : 1)), untold };
}
