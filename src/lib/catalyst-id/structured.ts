// Readings that a code decides, not words: 8-K item numbers, SEC form types, halt reason codes, calendar rows and
// registry rows. A code is definitional, so these are "firm" except where the code itself is coarse (an 8-K item 1.01
// "material agreement" can be a contract, a loan or a lease; a shelf registration is leave to sell, not a sale).
import type { CatalystType, Confidence, Direction, Timing } from "./types.ts";

export type CodeRead = { type: CatalystType; subtype: string; direction: Direction; confidence: Confidence; timing: Timing; why: string };

/** 8-K items in the order they decide the reading when a filing lists several. 7.01, 8.01 and 9.01 say nothing by themselves. */
export const ITEM_READS: ReadonlyArray<[string, Omit<CodeRead, "timing" | "why">]> = [
  ["1.03", { type: "distress", subtype: "bankruptcy", direction: "negative", confidence: "firm" }],
  ["4.02", { type: "distress", subtype: "restatement", direction: "negative", confidence: "firm" }],
  ["3.01", { type: "distress", subtype: "listing_notice", direction: "negative", confidence: "firm" }],
  ["2.02", { type: "earnings", subtype: "report", direction: "unknown", confidence: "firm" }],
  ["1.02", { type: "contract", subtype: "agreement_terminated", direction: "negative", confidence: "possible" }],
  ["2.01", { type: "mna", subtype: "completed", direction: "unknown", confidence: "firm" }],
  ["5.01", { type: "mna", subtype: "change_of_control", direction: "unknown", confidence: "firm" }],
  ["3.02", { type: "offering", subtype: "unregistered_sale", direction: "negative", confidence: "firm" }],
  ["2.06", { type: "distress", subtype: "impairment", direction: "negative", confidence: "possible" }],
  ["2.05", { type: "distress", subtype: "restructuring", direction: "unknown", confidence: "possible" }],
  ["4.01", { type: "distress", subtype: "auditor_change", direction: "unknown", confidence: "possible" }],
  ["1.01", { type: "contract", subtype: "material_agreement", direction: "unknown", confidence: "possible" }],
  ["5.02", { type: "mgmt", subtype: "officer_change", direction: "unknown", confidence: "firm" }],
];

const ITEM_WORD: Record<string, string> = {
  "1.01": "material agreement signed", "1.02": "material agreement ended", "1.03": "bankruptcy or receivership", "2.01": "acquisition or sale completed", "2.02": "results of operations",
  "2.05": "restructuring costs", "2.06": "impairment", "3.01": "listing rule notice or delisting", "3.02": "unregistered sale of shares", "4.01": "auditor change",
  "4.02": "earlier statements should not be relied on", "5.01": "change in control", "5.02": "director or officer change",
};

export function readItems(items: readonly string[]): CodeRead | null {
  const have = new Set(items.map((i) => i.trim()));
  for (const [item, read] of ITEM_READS) {
    if (have.has(item)) return { ...read, timing: item === "2.02" ? "scheduled" : "surprise", why: `8-K item ${item}: ${ITEM_WORD[item]}` };
  }
  return null;
}

export function readForm(form: string): CodeRead | null {
  const f = form.trim().toUpperCase();
  const mk = (type: CatalystType, subtype: string, direction: Direction, confidence: Confidence, why: string): CodeRead => ({ type, subtype, direction, confidence, timing: "surprise", why: `Form ${f}: ${why}` });
  if (/^(S-1|S-3|F-1|F-3)(\/A)?$|^S-[13]MEF$|^S-3ASR$/.test(f)) return mk("offering", "shelf", "negative", "possible", "a registration that lets the company sell shares");
  if (/^424B[1-8]$/.test(f)) return mk("offering", "prospectus", "negative", "firm", "an offering prospectus");
  if (/^SC 13D(\/A)?$|^SCHEDULE 13D(\/A)?$/.test(f)) return mk("activist", "thirteen_d", "unknown", "firm", "a holder of 5% or more with intent to influence");
  if (/^SC TO-T(\/A)?$/.test(f)) return mk("mna", "tender_offer", "positive", "firm", "a third party's tender offer for the shares");
  if (/^(DEFM14A|PREM14A)$/.test(f)) return mk("mna", "merger_vote", "unknown", "firm", "a merger proxy");
  if (/^NT 10-[KQ](\/A)?$/.test(f)) return mk("distress", "late_filing", "negative", "firm", "a notice that a report will be late");
  if (/^25(-NSE)?(\/A)?$/.test(f)) return mk("distress", "delisting", "negative", "firm", "removal from listing");
  if (/^15-12[BG]$|^15-15D$/.test(f)) return mk("distress", "deregistration", "negative", "firm", "ending registration");
  if (f === "4") return mk("insider", "form4", "unknown", "possible", "an insider's trade report (one filing is not a cluster)");
  return null;
}

export function readHalt(code: string): CodeRead | null {
  const c = code.trim().toUpperCase();
  const mk = (type: CatalystType, subtype: string, direction: Direction, why: string): CodeRead => ({ type, subtype, direction, confidence: "firm", timing: "surprise", why: `Halt code ${c}: ${why}` });
  if (c === "T1" || c === "T2") return mk("halt", "news_pending", "unknown", "halted for company news");
  if (c === "T3") return mk("halt", "news_out", "unknown", "the news is out and a restart is set");
  if (c === "LUDP" || c === "LUDS" || c === "T5" || c === "M") return mk("halt", "volatility_pause", "unknown", "an automatic pause after a sharp move");
  if (c === "H10") return mk("halt", "sec_suspension", "negative", "the SEC suspended trading");
  if (c === "H4" || c === "H9" || c === "H11" || c === "T12") return mk("halt", "regulatory", "negative", "a listing or regulatory halt");
  if (c === "D") return mk("distress", "delisting", "negative", "the stock is being removed from the quote listings");
  if (c === "R4" || c === "R9" || c === "C4" || c === "C9" || c === "C11") return mk("compliance", "halt_ended", "positive", "a regulatory halt ended");
  return null;
}

/** A Catalysts-calendar row kind (src/lib/catalysts.ts CatalystKind). Market-wide and macro rows are not company catalysts. */
export function readCalendar(calendarKind: string, title: string): CodeRead | null {
  const mk = (type: CatalystType, subtype: string, direction: Direction, why: string): CodeRead => ({ type, subtype, direction, confidence: "firm", timing: "scheduled", why });
  switch (calendarKind) {
    case "earnings": return mk("earnings", "scheduled", "unknown", "earnings date on the calendar");
    case "fda-adcomm": return mk("fda", "adcomm", "unknown", "FDA advisory committee meeting on the calendar");
    case "lockup": return mk("offering", "lockup_expiry", "negative", "lock-up ends: insiders may sell");
    case "split": return /\b1[- ](?:for|:)[- ]?\d|reverse/i.test(title) ? mk("reverse_split", "effective", "negative", "reverse split on the calendar") : null;
    case "ex-dividend": case "dividend-pay": return mk("payout", "regular_dividend", "unknown", "dividend date on the calendar");
    default: return null;
  }
}
