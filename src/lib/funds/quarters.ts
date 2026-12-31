// fund1 (2026-12-30-fund1-what-funds-hold): which quarter ends are open, and in which of the SEC's quarterly 13F sets the
// first filings of a quarter end stand. Pure.
import { touchesHeldBack } from "../rise/rises.ts";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");
export const FIRST_QUARTER = "2013-06-30";
/** Days after a set's last filing day before the site looks for it (assumption: the SEC puts it out some weeks later). */
export const SET_LAG_DAYS = 14;

export const isQuarterEnd = (q: string): boolean => /^\d{4}-(03-31|06-30|09-30|12-31)$/.test(q);
/** The quarter end `n` quarters after q (n may be negative). */
export function addQuarters(q: string, n: number): string {
  const y = Number(q.slice(0, 4)), m = Number(q.slice(5, 7));
  return iso(Date.UTC(y, m + 3 * n, 0));
}
/** The last day for filing: 45 days after the quarter's end (weekends push it on; the closed-year rule uses the plain day). */
export const lastFilingDay = (q: string): string => iso(Date.parse(`${q}T00:00:00Z`) + 45 * DAY);
/** Register "years": closed when the quarter's end or its last filing day falls in 2023 or 2024. */
export const isOpen = (q: string): boolean => isQuarterEnd(q) && q >= FIRST_QUARTER && !touchesHeldBack(q, q) && !touchesHeldBack(lastFilingDay(q), lastFilingDay(q));

export type SetOf = { name: string; from: string; to: string };
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const short = (d: string) => `${d.slice(8, 10)}${MON[Number(d.slice(5, 7)) - 1]}${d.slice(0, 4)}`;
/**
 * The set that holds the filings made up to the last filing day of q. Until the end of 2023 a set is a calendar quarter
 * of filing days ("2022q4"); from March 2024 it is three months from March, June, September or December
 * ("01mar2025-31may2025"), so that one set holds one quarter's filings. Both from the SEC's own list as known, not seen.
 */
export function setOf(q: string): SetOf {
  const due = lastFilingDay(q), y = Number(due.slice(0, 4)), m = Number(due.slice(5, 7));
  if (due < "2024-01-01") {
    const k = Math.ceil(m / 3);
    return { name: `${y}q${k}`, from: `${y}-${pad(3 * k - 2)}-01`, to: iso(Date.UTC(y, 3 * k, 0)) };
  }
  const start = m === 2 ? Date.UTC(y - 1, 11, 1) : Date.UTC(y, m - 3, 1), from = iso(start), to = iso(Date.UTC(new Date(start).getUTCFullYear(), new Date(start).getUTCMonth() + 3, 0));
  return { name: `${short(from)}-${short(to)}`, from, to };
}
export const SETS_PAGE = "https://www.sec.gov/data-research/sec-markets-data/form-13f-data-sets";
/** fund2: from the set of June 2026 on the SEC keeps the files in another folder (its page of the sets, read by the probe on 2026-12-31). */
export const NEW_FOLDER_FROM = "2026-06-01";
/** Our own guess at a set's address, for when the page of the sets has not named it. */
export const setUrl = (name: string): string => {
  const m = /^(\d{2})([a-z]{3})(\d{4})-/.exec(name), from = m ? `${m[3]}-${pad(MON.indexOf(m[2]) + 1)}-${m[1]}` : "";
  return `https://www.sec.gov/files/${from >= NEW_FOLDER_FROM ? "datastandardsinnovation" : "structureddata"}/data/form-13f-data-sets/${name}_form13f.zip`;
};
/** The open quarter ends whose set should be out, newest first. */
export function openQuarters(now: number): string[] {
  const out: string[] = [];
  const d = new Date(now);
  let q = iso(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 0));
  for (; q >= FIRST_QUARTER; q = addQuarters(q, -1)) if (isOpen(q) && Date.parse(`${setOf(q).to}T00:00:00Z`) + SET_LAG_DAYS * DAY <= now) out.push(q);
  return out;
}
