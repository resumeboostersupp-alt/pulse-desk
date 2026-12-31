// earn11: "Worth checking in its papers": which papers of one company stand on a page, what came afterwards, and the words. Pure.
// Register 2026-12-31-earn11-signs-of-trouble; research/earn/round11.md. Facts with their papers: no score, no number of signs, no call.
// earn12 adds the company's own sentences about doubt and weak controls, taken only by the finders that passed (said-results.ts), behind a
// switch of their own: they are worked out and shown only while it is on. research/earn/round12.md.
import { HEADS, figuresOf, headOf, type Line, type Shown } from "./numbers-page.ts";
import { SIDE } from "./numbers.ts";
import { daysBetween } from "./rule.ts";

export const SIGNS = ["withdrawn", "late", "cash-low", "doubt", "weak"] as const;
export type Sign = (typeof SIGNS)[number];
/** The two that rest on a sentence, not on the kind of a paper. */
export const SAID = ["doubt", "weak"] as const satisfies readonly Sign[];
export type SaidKind = (typeof SAID)[number];
/** The filters of the list. Cash running low has its own in "What the numbers show". */
export const LISTED_SIGNS = ["late", "withdrawn", "doubt", "weak"] as const satisfies readonly Sign[];
export type ListedSign = (typeof LISTED_SIGNS)[number];
export const DAYS = 365, MOST_LINES = 4;
export const isSaid = (k: Sign): k is SaidKind => k === "doubt" || k === "weak";
/** One stored paper. `items` is the SEC's list of headings of an 8-K. */
export type Paper = { accession: string; form: string; items: string; filed: string; period: string | null };
export type Ref = { form: string; day: string; url: string | null };
/** `after`: the paper that came afterwards. `matched` false: the store cannot say which report the notice was about. */
export type PaperSign = { kind: "late" | "withdrawn"; paper: Ref; period: string | null; after: Ref | null; matched: boolean };
export type CashSign = { kind: "cash-low"; line: Line };
/** `after`: the newest later report we read, when none of its sentences holds the words; `again`: that report, when one does. */
export type SaidSign = { kind: SaidKind; paper: Ref; quote: string; after: Ref | null; again: Ref | null };
export type AnySign = PaperSign | CashSign | SaidSign;
export type Ordinary = { kind: "auditor" | "shelf" | "sale"; paper: Ref };
export type StockSigns = { name: string | null; signs: AnySign[]; ordinary: Ordinary[]; good: Line[]; /** good trends its figures do not let us check; null: none of its numbers can be read */ unread: Shown[] | null };
export type SignsMeta = { v: 1; asOf: string; builtAt: string; companies: number; /** companies with a sign that is no sentence, for when the sentences are switched off */ unsaid?: number; bySign: Record<Sign, number> };
export type SignsRow = StockSigns & { s: string };

const LATE = /^NT 10-[KQ]$/, YEARLY = /^10-KT?$/, QUARTERLY = /^10-QT?$/, CHANGED = /^10-[KQ]T?\/A$/, SHELF = /^[SF]-3$/, SALE = /^424B[1-8]$/;
export const hasItem = (items: string, item: string): boolean => items.split(/[,\s]+/).includes(item);
/** Papers of 2023 and 2024 stay closed. */
export const open = (day: string): boolean => day >= "2025-01-01";
const newest = (ps: readonly Paper[]): Paper | undefined => [...ps].sort((a, b) => (a.filed < b.filed ? 1 : a.filed > b.filed ? -1 : a.accession < b.accession ? 1 : -1))[0];
const oldest = (ps: readonly Paper[]): Paper | undefined => [...ps].sort((a, b) => (a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : a.accession < b.accession ? -1 : 1))[0];

/** The signs one company's papers give, filed after `from` (a day) and by `asOf`. `url` links a paper. */
export function papersSay(papers: readonly Paper[], from: string, asOf: string, url: (accession: string) => string | null): { signs: PaperSign[]; ordinary: Ordinary[] } {
  const ps = papers.filter((p) => open(p.filed) && p.filed > from && p.filed <= asOf), ref = (p: Paper): Ref => ({ form: p.form, day: p.filed, url: url(p.accession) }), signs: PaperSign[] = [], ordinary: Ordinary[] = [];
  const old = newest(ps.filter((p) => p.form === "8-K" && hasItem(p.items, "4.02")));
  if (old) { const next = oldest(ps.filter((p) => CHANGED.test(p.form) && p.filed >= old.filed)); signs.push({ kind: "withdrawn", paper: ref(old), period: null, after: next ? ref(next) : null, matched: true }); }
  const late = newest(ps.filter((p) => LATE.test(p.form)));
  if (late) {
    const kind = late.form === "NT 10-K" ? YEARLY : QUARTERLY, since = ps.filter((p) => kind.test(p.form) && p.filed >= late.filed), came = late.period ? oldest(since.filter((p) => p.period === late.period)) : undefined;
    // A later report whose period the store does not hold might be the one: then nothing is said about whether it came.
    signs.push({ kind: "late", paper: ref(late), period: late.period, after: came ? ref(came) : null, matched: came != null || (late.period != null && since.every((p) => p.period != null)) });
  }
  const auditor = newest(ps.filter((p) => p.form === "8-K" && hasItem(p.items, "4.01"))), share = newest(ps.filter((p) => SHELF.test(p.form) || SALE.test(p.form)));
  if (auditor) ordinary.push({ kind: "auditor", paper: ref(auditor) });
  if (share) ordinary.push({ kind: SALE.test(share.form) ? "sale" : "shelf", paper: ref(share) });
  return { signs, ordinary };
}
const dayOf = (s: AnySign): string => (s.kind === "cash-low" ? s.line.to.day : s.paper.day);
/** One company's page, or null when no sign stands: papers that are ordinary for many companies never stand alone. */
export function assembleSigns(name: string | null, said: ReturnType<typeof papersSay>, numbers: { lines: readonly Line[]; unread: readonly Shown[] } | null, sentences: readonly SaidSign[] = []): StockSigns | null {
  const cash = numbers?.lines.find((l) => l.kind === "cash-low"), signs: AnySign[] = [...said.signs, ...sentences, ...(cash ? [{ kind: "cash-low" as const, line: cash }] : [])].sort((a, b) => (dayOf(a) < dayOf(b) ? 1 : dayOf(a) > dayOf(b) ? -1 : SIGNS.indexOf(a.kind) - SIGNS.indexOf(b.kind))).slice(0, MOST_LINES);
  if (!signs.length) return null;
  return { name, signs, ordinary: said.ordinary.slice(0, MOST_LINES - signs.length), good: numbers ? numbers.lines.filter((l) => SIDE[l.kind] === "good") : [], unread: numbers ? numbers.unread.filter((k) => SIDE[k] === "good") : null };
}

// ---------------------------------------------------------------- the words
export const SIGN_HEADS: Readonly<Record<Sign, string>> = { withdrawn: "Said some of its old figures can no longer be relied on", late: "Said a report would be late", "cash-low": HEADS["cash-low"], doubt: "Said there is doubt that it can stay in business", weak: "Said the checks on its own bookkeeping are weak" };
export const SIGN_EXPLAIN: Readonly<Record<ListedSign, string>> = {
  late: "A company that cannot hand in its yearly or quarterly report on time must tell the SEC. Many hand it in some days later",
  withdrawn: "A company must tell the SEC when figures it has published should no longer be relied on, most often because of a mistake in them",
  doubt: "A report must say so when it is doubtful that the company can pay its bills for the next year. It is not a forecast. We list it when the report before had no such words",
  weak: "A report must say so when the company's checks could miss a large mistake in its figures. It does not say that there is a mistake. We list it when the report before had no such words",
};
export type Words = { head: string; what: string; paper: Ref & { label: string }; then: string; after: (Ref & { label: string }) | null };
const daysAfter = (a: string, b: string): string => { const n = daysBetween(a, b); return n < 1 ? "the same day" : `${n} day${n === 1 ? "" : "s"} after this notice`; };
/** `day` writes a day out. */
export function signWords(s: AnySign, day: (d: string) => string, asOf: string): Words {
  if (s.kind === "cash-low") { const [now, before] = figuresOf(s.line); return { head: headOf(s.line), what: `${now} Money raised since then is not counted.`, paper: { form: "report", day: s.line.to.day, url: s.line.to.url, label: `report of ${day(s.line.to.day)}` }, then: before, after: null }; }
  if (s.kind === "doubt" || s.kind === "weak") {
    const x: SaidSign = s, report = (r: Ref) => ({ ...r, label: `report of ${day(r.day)}` }), later = x.after ?? x.again;
    return {
      head: SIGN_HEADS[x.kind], what: `Its ${x.paper.form.startsWith("10-K") ? "yearly" : "quarterly"} report of ${day(x.paper.day)} says: "${x.quote}" The report just before it had no such words. ${x.kind === "weak" ? "A material weakness is a fault in the checks that could let a large mistake through. It does not mean that there is a mistake." : "A going concern is a company that can stay in business. This is not a forecast."}`, paper: report(x.paper),
      then: x.after ? `We found no such sentence in its report of ${day(x.after.day)}. This does not prove that the ${x.kind === "weak" ? "weakness is mended" : "doubt is over"}.` : x.again ? `Its newest report we have read, of ${day(x.again.day)}, uses such words too. We did not check if they say that the ${x.kind === "weak" ? "weakness is still there or was mended" : "doubt is still there or is over"}.` : "We have not read a later report of this company yet.",
      after: later ? report(later) : null,
    };
  }
  const paper = { ...s.paper, label: `paper of ${day(s.paper.day)}` };
  if (s.kind === "late") {
    const which = `${s.paper.form === "NT 10-K" ? "yearly" : "quarterly"} report`, after = s.after ? { ...s.after, label: `report of ${day(s.after.day)}` } : null;
    return { head: SIGN_HEADS.late, what: `It told the SEC on ${day(s.paper.day)} that its ${which}${s.period ? ` for the time up to ${day(s.period)}` : ""} would be late. Such a notice gives it ${s.paper.form === "NT 10-K" ? 15 : 5} more days.`, paper, then: after ? `The report came on ${day(after.day)}, ${daysAfter(s.paper.day, after.day)}.` : s.matched ? `We had not seen that report by ${day(asOf)}.` : "We cannot tell from what we hold whether that report has come.", after };
  }
  const after = s.after ? { ...s.after, label: `changed report of ${day(s.after.day)}` } : null;
  return { head: SIGN_HEADS.withdrawn, what: `It told the SEC this on ${day(s.paper.day)}. The paper says which figures and why.`, paper, then: after ? `It handed in a changed report on ${day(after.day)}. We did not check if that holds the corrected figures.` : `We had not seen a changed report by ${day(asOf)}. The corrected figures may also stand in a later ordinary report.`, after };
}
export const ORDINARY_WORDS: Readonly<Record<Ordinary["kind"], string>> = { auditor: "It reported a change of auditor", shelf: "It handed in a paper that lets shares or debt be sold later", sale: "It handed in a paper about a sale of shares or debt" };
/** A good trend: its head and both figures. */
export const goodWords = (l: Line): string => `${headOf(l)}${l.kind === "shares-fewer" ? ", so each one is a bigger part of the company" : " than a year ago"}. ${figuresOf(l).join(" ")}`;
/** Numbers beside a notice that figures are taken back: we cannot tell whether they are among them. */
export const DOUBTED = "This company said that some of its figures can no longer be relied on. We do not know if the numbers shown here are among them.";
/** A stored sentence as it is shown: the store cuts it at 400 characters. */
export const quoted = (text: string): string => { const s = text.replace(/\s+/g, " ").trim(); return s.length >= 398 || !/[.;:!?"')]$/.test(s) ? `${s} …` : s; };
/** What stands while the sentences are switched off. */
export const withoutSaid = (stock: StockSigns): StockSigns | null => { const signs = stock.signs.filter((s) => !isSaid(s.kind)); return signs.length ? { ...stock, signs } : null; };
const OWN = /^(Company|Companys|Partnership|Trust|Corporation|Fund|Bank|Registrant|Group|Entity|REIT|Issuer|Firm|Operating|Our|The|Its)$/i;
/** A sentence on doubt that names somebody whose name is not in this company's: a tenant or a customer, most likely. Then it names nobody here. */
export function aboutAnother(quote: string, name: string | null): boolean {
  if (/\b(tenant|lessee|portfolio company)\b/i.test(quote)) return true;
  const own = (name ?? "").toLowerCase();
  return [...quote.replace(/[’‘]/g, "'").matchAll(/([A-Z][\w&-]+)[,.\]]*(?: Inc\.?| Corp\.?| Ltd\.?| LLC)?\]?'s? (?:\w+ )?ability/g)].some((m) => { const w = m[1] ?? ""; return !OWN.test(w) && !own.includes(w.toLowerCase()); });
}
