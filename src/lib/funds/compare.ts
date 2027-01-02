// fund2b (research/fund/round2b.md): a manager's report as the SEC's own page shows it, laid beside what we stored of it.
// The page is the one text file the SEC keeps for a filing (the header, the cover and the list of holdings, as XML); our copy
// came from the SEC's quarterly set, so the two are read by two parsers from two files. Pure. The answer names a position by
// the store's own number, never by the one others own.
import type { Held } from "./pack.ts";
import { amount, fullNumber } from "./tables.ts";

/** One line of the page's list of holdings. pc: 0 shares, 1 puts, 2 calls; prn: a bond's amount, not shares. */
export type PageLine = { number: string; pc: 0 | 1 | 2; prn: boolean; sh: number | null; val: number | null };
export type Page = { accession: string; form: string; quarter: string; filed: string; name: string; statedLines: number | null; statedValue: number | null; lines: PageLine[] };

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITY[e]).replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/\s+/g, " ").trim();
/** The text of the first element of that name, whatever prefix stands before it; "" when it is not there. */
const inside = (xml: string, tag: string): string => plain(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${tag}>`, "i").exec(xml)?.[1] ?? "");
const day8 = (s: string | undefined): string => (/^\d{8}$/.test(s ?? "") ? `${s!.slice(0, 4)}-${s!.slice(4, 6)}-${s!.slice(6)}` : "");
/** The page read whole, or null when it is not a holdings report as expected (a cut file has no end). */
export function readPage(text: string): Page | null {
  const end = text.search(/<SEC-HEADER>|<XML>/i), head = text.slice(0, 20_000), line = (w: string) => new RegExp(`^\\s*${w}:\\s*(.+?)\\s*$`, "im").exec(head)?.[1];
  if (end < 0 || !/<\/SEC-DOCUMENT>/i.test(text.slice(-400))) return null;
  const accession = line("ACCESSION NUMBER"), quarter = day8(line("CONFORMED PERIOD OF REPORT")), filed = day8(line("FILED AS OF DATE")), form = line("CONFORMED SUBMISSION TYPE");
  if (!accession || !quarter || !filed || !form) return null;
  const lines = [...text.matchAll(/<(?:\w+:)?infoTable(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?infoTable>/gi)].map(([, x]): PageLine => {
    const put = inside(x, "putCall").toLowerCase();
    return { number: inside(x, "cusip"), pc: put === "put" ? 1 : put === "call" ? 2 : 0, prn: inside(x, "sshPrnamtType").toUpperCase() === "PRN", sh: amount(inside(x, "sshPrnamt")), val: amount(inside(x, "value")) };
  });
  const manager = /<(?:\w+:)?filingManager(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?filingManager>/i.exec(text)?.[1] ?? "";
  return { accession, form, quarter, filed, name: inside(manager, "name"), statedLines: amount(inside(text, "tableEntryTotal")), statedValue: amount(inside(text, "tableValueTotal")), lines };
}

export type OurReport = { accession: string; quarter: string; filed: string; name: string; lines: number; unit: number; unitWhy: string; value: number | null; held: readonly Held[] };
export type Apart = { s: number | null; pc: 0 | 1 | 2; page: number | null; ours: number | null; what: "shares" | "money" | "only on the page" | "only with us" };
export type Compared = { accession: string; manager: string; filed: string; right: boolean; why: string[]; page: { lines: number; statedLines: number | null; statedValue: number | null; positions: number; bonds: number; unread: number }; ours: { lines: number; positions: number; value: number | null; unit: string }; same: number; apart: number; shown: Apart[] };
const SHOWN = 10, letters = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "");
/** numberOf: the store's own number for a holding's full number. Shares must be equal to the share; money to the thousand dollars we keep. */
export function compare(page: Page, ours: OurReport, numberOf: ReadonlyMap<string, number>): Compared {
  const on = new Map<string, { s: number | null; pc: 0 | 1 | 2; sh: number; val: number }>(), have = new Map(ours.held.map((h) => [`${h.s}|${h.pc}`, h])), apart: Apart[] = [], why: string[] = [];
  let unread = 0, same = 0;
  for (const l of page.lines) {
    if (l.prn) continue;
    const full = fullNumber(l.number);
    if (!full || !l.sh || l.val == null) { unread++; continue; }
    // a number the store does not know is told as "only on the page", under no name
    const s = numberOf.get(full) ?? null, k = s == null ? `?${full}|${l.pc}` : `${s}|${l.pc}`, had = on.get(k);
    if (had) { had.sh += l.sh; had.val += l.val; } else on.set(k, { s, pc: l.pc, sh: l.sh, val: l.val });
  }
  for (const [k, p] of on) {
    const h = have.get(k), money = ours.unit ? Math.round((p.val * ours.unit) / 1000) * 1000 : null;
    if (!h) apart.push({ s: p.s, pc: p.pc, page: p.sh, ours: null, what: "only on the page" });
    else if (Math.round(p.sh) !== h.sh) apart.push({ s: p.s, pc: p.pc, page: p.sh, ours: h.sh, what: "shares" });
    else if (money !== h.val) apart.push({ s: p.s, pc: p.pc, page: money, ours: h.val, what: "money" });
    else same++;
  }
  for (const [k, h] of have) if (!on.has(k)) apart.push({ s: h.s, pc: h.pc, page: null, ours: h.sh, what: "only with us" });
  if (page.accession !== ours.accession) why.push("another report");
  if (page.quarter !== ours.quarter) why.push("another quarter");
  if (page.filed !== ours.filed) why.push("another filing day");
  if (letters(page.name) !== letters(ours.name)) why.push("another name");
  if (page.lines.length !== ours.lines) why.push("another number of lines");
  if (apart.length) why.push("positions apart");
  return { accession: ours.accession, manager: ours.name, filed: ours.filed, right: why.length === 0, why, page: { lines: page.lines.length, statedLines: page.statedLines, statedValue: page.statedValue, positions: on.size, bonds: page.lines.filter((l) => l.prn).length, unread }, ours: { lines: ours.lines, positions: ours.held.length, value: ours.value, unit: ours.unitWhy }, same, apart: apart.length, shown: apart.slice(0, SHOWN) };
}
