// "Evidence from the latest report" (owner 2026-12-08: "you can analyze this with earnings reports as well"): what a
// company's own 10-Q/10-K figures, beyond the revenue line, say about whether growth can continue. Pure: the SEC
// company-facts file the deployed reader ALREADY fetches for the share count (cheap-context.server.ts) goes in, a short
// list of facts comes out, each tagged supports / warns / context with the period and the day it was filed. No new
// request is made for any of this.
//
// What XBRL carries: deferred revenue / contract liabilities, remaining performance obligations, receivables and
// inventory against sales, gross margin, cash paid for acquisitions, revenue that is not from customers (grants,
// collaborations: often one-off). What it does not: guidance, backlog (no standard tag), bookings, retention, customer
// counts, and the words of the outlook. Those need the release text (revgrowth-text.ts); this file says so rather
// than guess, and never says "no guidance given" from figures alone.
//
// None of these is in the tested estimate: each group becomes a model input only if it passes
// 2026-12-08-revgrowth-extras-history. They are shown as evidence either way.
//
// The file's shape is from the SEC's documentation and the site's other readers of it (outside/sec-facts.ts); sec.gov
// refuses the machine this was written on, so it is tested on hand-made files in that shape.
import { fmtUsd } from "../components/ui/format.ts";
import { parseFundamentals } from "./outside/sec-facts.ts";

export type EvidenceTone = "supports" | "warns" | "context";
export type EvidenceItem = {
  key: "deferred" | "rpo" | "receivables" | "inventory" | "margin" | "acquired" | "oneOff";
  label: string;
  text: string;
  tone: EvidenceTone;
  /** The period the figure is for and the day its filing reached the SEC. */
  asOf: string | null;
  filed: string | null;
  /** The filing's accession number, for a link to it; null when the figure spans filings. */
  accn?: string | null;
};
export type Evidence = {
  /** The company's SEC number, for links to its filings. */
  cik?: string | null;
  /** The newest quarter the figures cover, and the day that report was filed. */
  period: string | null;
  filed: string | null;
  /** Year-on-year revenue growth of that quarter, when both quarters are on file. */
  salesGrowth: number | null;
  items: EvidenceItem[];
  /** What the tagged figures cannot answer, said plainly. */
  notRead: string[];
};

type RawFact = { start?: string; end?: string; val?: number; form?: string; filed?: string; accn?: string };
type Book = Record<string, { units?: Record<string, RawFact[] | undefined> } | undefined>;
const FORMS = new Set(["10-Q", "10-K", "10-Q/A", "10-K/A"]);
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const usd = (x: number) => fmtUsd(x, 1);
const upDown = (x: number) => (Math.abs(x) < 0.005 ? "unchanged" : `${x > 0 ? "up" : "down"} ${Math.round(Math.abs(x) * 100)}%`);

type Point = { end: string; val: number; filed: string; accn: string | null };

/** A balance (no start date) per day from the first tag that has one near `near`; the newest filing wins a day. */
function balances(gaap: Book, tags: readonly string[]): Point[] {
  for (const tag of tags) {
    const m = new Map<string, Point>();
    for (const f of gaap[tag]?.units?.USD ?? []) {
      if (!f || f.start || !f.end || !ok(f.val) || !f.form || !FORMS.has(f.form)) continue;
      const cur = m.get(f.end);
      if (!cur || (f.filed ?? "") > cur.filed) m.set(f.end, { end: f.end, val: f.val, filed: f.filed ?? "", accn: typeof f.accn === "string" ? f.accn : null });
    }
    if (m.size) return [...m.values()].sort((a, b) => (a.end < b.end ? -1 : 1));
  }
  return [];
}

/** The balance on `end` (within 10 days) and the one a year before it; the change when both are above zero. */
function yearChange(points: Point[], end: string): { now: Point; before: Point | null; change: number | null } | null {
  const now = [...points].reverse().find((p) => Math.abs(days(p.end, end)) <= 10);
  if (!now) return null;
  const before = points.find((p) => { const g = days(p.end, now.end); return g >= 345 && g <= 385; }) ?? null;
  return { now, before, change: before && before.val > 0 && now.val >= 0 ? now.val / before.val - 1 : null };
}

/** A flow over the fiscal year to date ending on `end`, from the first tag that has one. */
function yearToDate(gaap: Book, tags: readonly string[], end: string): { val: number; months: number; filed: string } | null {
  for (const tag of tags) {
    let best: { val: number; months: number; filed: string } | null = null;
    for (const f of gaap[tag]?.units?.USD ?? []) {
      if (!f?.start || !f.end || !ok(f.val) || !f.form || !FORMS.has(f.form) || Math.abs(days(f.end, end)) > 10) continue;
      const months = Math.round(days(f.start, f.end) / 30.4);
      if (!best || months > best.months || (months === best.months && (f.filed ?? "") > best.filed)) best = { val: f.val, months, filed: f.filed ?? "" };
    }
    if (best) return best;
  }
  return null;
}

/** A three-month flow ending on `end`, from the first tag that has one. */
function quarterFlow(gaap: Book, tags: readonly string[], end: string): { tag: string; val: number } | null {
  for (const tag of tags) {
    for (const f of gaap[tag]?.units?.USD ?? []) {
      if (!f?.start || !f.end || !ok(f.val) || !f.form || !FORMS.has(f.form) || Math.abs(days(f.end, end)) > 10) continue;
      const span = days(f.start, f.end);
      if (span >= 80 && span <= 100) return { tag, val: f.val };
    }
  }
  return null;
}

export const DEFERRED_TAGS = ["ContractWithCustomerLiabilityCurrent", "ContractWithCustomerLiability", "DeferredRevenueCurrent", "DeferredRevenue"] as const;
export const RPO_TAGS = ["RevenueRemainingPerformanceObligation"] as const;
export const ACQUISITION_TAGS = ["PaymentsToAcquireBusinessesNetOfCashAcquired", "PaymentsToAcquireBusinessesGross"] as const;
/** Revenue that is not from selling to customers: grants, collaboration and licence income. Often one-off. */
export const ONE_OFF_TAGS = ["RevenueNotFromContractWithCustomer", "RevenueFromCollaborativeArrangementExcludingRevenueFromContractWithCustomer", "RevenueNotFromContractWithCustomerExcludingInterestIncome"] as const;

/** Where each company's evidence is kept (one small row a company; written by the Under $10 context's SEC read). */
export const EVIDENCE_PREFIX = "revgrowth-evidence:";

export const NOT_IN_FIGURES = [
  "Guidance: not read. A company's own outlook is in its earnings release and report text, not in the tagged figures; nothing here says whether it gave one.",
  "Backlog and bookings: no standard tag; shown only where the company reports remaining performance obligations.",
];

/** data.sec.gov companyfacts JSON -> the evidence list. Null when the file holds no quarter with revenue. Never throws. */
export function evidenceFromFacts(json: unknown): Evidence | null {
  let f: ReturnType<typeof parseFundamentals>;
  try {
    f = parseFundamentals(json);
  } catch {
    return null;
  }
  const qs = f.quarters.filter((q) => q.revenue != null);
  const last = qs[qs.length - 1];
  if (!last) return null;
  const gaap: Book = ((json as { facts?: { "us-gaap"?: Book } } | null)?.facts?.["us-gaap"] ?? {}) as Book;
  const end = last.end;
  const ya = qs.find((q) => { const g = days(q.end, end); return g >= 345 && g <= 385; }) ?? null;
  const sales = ya && ok(ya.revenue) && ya.revenue > 0 && ok(last.revenue) ? last.revenue / ya.revenue - 1 : null;
  const items: EvidenceItem[] = [];
  const vsSales = sales == null ? "" : `; sales were ${upDown(sales)}`;

  const def = yearChange(balances(gaap, DEFERRED_TAGS), end);
  if (def && def.change != null) {
    const tone: EvidenceTone = sales != null && def.change > sales + 0.05 && def.change > 0 ? "supports" : def.change < -0.05 || (sales != null && def.change < sales - 0.15) ? "warns" : "context";
    items.push({ key: "deferred", label: "Deferred revenue", text: `Money received for work not yet delivered was ${usd(def.now.val)}, ${upDown(def.change)} on a year earlier${vsSales}.`, tone, asOf: def.now.end, filed: def.now.filed || null, accn: def.now.accn });
  }
  const rpo = yearChange(balances(gaap, RPO_TAGS), end);
  if (rpo) {
    const tone: EvidenceTone = rpo.change == null ? "context" : rpo.change > 0.1 ? "supports" : rpo.change < -0.1 ? "warns" : "context";
    items.push({ key: "rpo", label: "Contracted work not yet delivered", text: `Remaining performance obligations were ${usd(rpo.now.val)}${rpo.change == null ? " (no figure a year earlier)" : `, ${upDown(rpo.change)} on a year earlier`}${ok(last.revenue) && last.revenue > 0 ? `: about ${(rpo.now.val / last.revenue).toFixed(1)} quarters of sales at the latest rate` : ""}.`, tone, asOf: rpo.now.end, filed: rpo.now.filed || null, accn: rpo.now.accn });
  }
  const ar = yearChange(balances(gaap, ["AccountsReceivableNetCurrent"]), end);
  if (ar && ar.change != null && sales != null) {
    const gap = ar.change - sales;
    items.push({ key: "receivables", label: "Receivables against sales", text: `Money owed by customers was ${upDown(ar.change)} on a year earlier${vsSales}.`, tone: gap > 0.2 ? "warns" : "context", asOf: ar.now.end, filed: ar.now.filed || null, accn: ar.now.accn });
  }
  const inv = yearChange(balances(gaap, ["InventoryNet"]), end);
  if (inv && inv.change != null && sales != null) {
    const gap = inv.change - sales;
    items.push({ key: "inventory", label: "Inventory against sales", text: `Inventory was ${upDown(inv.change)} on a year earlier${vsSales}.`, tone: gap > 0.2 ? "warns" : "context", asOf: inv.now.end, filed: inv.now.filed || null, accn: inv.now.accn });
  }
  if (ya && ok(last.grossMargin) && ok(ya.grossMargin)) {
    const d = last.grossMargin - ya.grossMargin;
    items.push({ key: "margin", label: "Gross margin", text: `Gross margin was ${Math.round(last.grossMargin * 100)}%, ${Math.abs(d) < 0.005 ? "level with" : `${d > 0 ? "up" : "down"} ${Math.abs(d * 100).toFixed(0)} points on`} a year earlier.`, tone: d >= 0.02 ? "supports" : d <= -0.02 ? "warns" : "context", asOf: end, filed: f.filed });
  }
  const acq = yearToDate(gaap, ACQUISITION_TAGS, end);
  const fourQ = qs.slice(-4).reduce((a, q) => a + (q.revenue ?? 0), 0);
  if (acq && Math.abs(acq.val) > 0 && fourQ > 0 && Math.abs(acq.val) / fourQ >= 0.03) {
    items.push({ key: "acquired", label: "Organic or acquired", text: `The company paid ${usd(Math.abs(acq.val))} for acquisitions in the ${acq.months} months to ${end}: part of the growth is bought, not organic.`, tone: "warns", asOf: end, filed: acq.filed || null });
  }
  const one = quarterFlow(gaap, ONE_OFF_TAGS, end);
  if (one && ok(last.revenue) && last.revenue > 0 && one.val / last.revenue >= 0.2) {
    items.push({ key: "oneOff", label: "One-off revenue", text: `${Math.round((one.val / last.revenue) * 100)}% of the quarter's revenue (${usd(one.val)}) was not from selling to customers (grants, collaboration or licence income), which often does not repeat.`, tone: "warns", asOf: end, filed: f.filed });
  }
  const rawCik = (json as { cik?: unknown } | null)?.cik;
  const cik = typeof rawCik === "number" || (typeof rawCik === "string" && /^\d+$/.test(rawCik)) ? String(Number(rawCik)) : null;
  return { cik, period: end, filed: f.filed, salesGrowth: sales, items, notRead: [...NOT_IN_FIGURES] };
}

/** "3 items: 1 supports, 2 warn", for the fold's summary. */
export function evidenceHint(e: Evidence | null | undefined): string {
  if (!e) return "not read yet";
  if (!e.items.length) return "nothing beyond revenue is tagged";
  const s = e.items.filter((i) => i.tone === "supports").length;
  const w = e.items.filter((i) => i.tone === "warns").length;
  return [`${e.items.length} item${e.items.length === 1 ? "" : "s"}`, s ? `${s} support${s === 1 ? "s" : ""}` : "", w ? `${w} warn${w === 1 ? "s" : ""}` : ""].filter(Boolean).join(", ").replace(", ", ": ");
}


/** A link a reader can follow to the filing itself (never fetched by the site from here): the filing's index page, else the company's filing list. */
export function filingLink(cik: string | null | undefined, accn: string | null | undefined): string | null {
  if (!cik || !/^\d+$/.test(cik)) return null;
  if (accn && /^\d{10}-\d{2}-\d{6}$/.test(accn)) return `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replace(/-/g, "")}/${accn}-index.htm`;
  return `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10&dateb=&owner=include&count=10`;
}
