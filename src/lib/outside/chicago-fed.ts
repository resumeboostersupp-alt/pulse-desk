// Chicago Fed data (api.data.chicagofed.org, no key): the National Financial Conditions Index (NFCI, weekly) and the
// Chicago Fed Advance Retail Trade Summary (CARTS, a weekly-updated estimate of the month's retail sales). Pure: no
// request is made here.
//
// Addresses: the bank's data portal (data.chicagofed.org/cfed-drm-chicago/NFCI and /CARTS) lists its files on
// api.data.chicagofed.org; the older www.chicagofed.org/-/media NFCI file stopped updating in April 2026.
// Formats relied on (confirmed with one live request each on 2026-12-05):
//  - nfci-data-series-csv.csv: "Friday_of_Week,NFCI,ANFCI,Risk,Credit,Leverage,Nonfinancial_Leverage", rows from
//    01/08/1971 to the latest Friday (11/27/2026 on the day read), dates MM/DD/YYYY.
//  - recent_monthly_values.csv: ",Oct `26,Sep,Aug,Jul,Jun,May" then "Retail & food services sales ex. auto,+1.0*,+0.9,..."
//    and "Inflation-adjusted,+0.6*,-0.3*,...": month-on-month percent changes; the bank's table note says the latest
//    values are its projections, and a "*" marks a projection.
// Terms: the Chicago Fed's site terms were not read; figures are shown with the bank named as the source.
// Context only; not used in any score.
import { csvLine, num } from "./feed-parse.ts";

export const NFCI_CSV = "https://api.data.chicagofed.org/NFCI/nfci-data-series-csv.csv";
export const CARTS_CSV = "https://api.data.chicagofed.org/CARTS/recent_monthly_values.csv";
export const NFCI_PAGE = "https://www.chicagofed.org/research/data/nfci/current-data";
export const CARTS_PAGE = "https://www.chicagofed.org/research/data/carts/current-data";

export type NfciWeek = { date: string; nfci: number; anfci: number | null; risk: number | null; credit: number | null; leverage: number | null };
export type NfciView = { latest: NfciWeek; weekAgo: NfciWeek | null; monthAgo: NfciWeek | null; yearAgo: NfciWeek | null; highYear: number | null; lowYear: number | null };

const usDate = (s: string): string | null => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
};

/** The NFCI file: the latest week, the weeks one, four and fifty-two back, and the year's range. Pure. */
export function parseNfci(text: unknown): NfciView | null {
  if (typeof text !== "string") return null;
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return null;
  const head = csvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const col = (n: string) => head.indexOf(n);
  const [iDate, iN, iA, iR, iC, iL] = [col("friday_of_week"), col("nfci"), col("anfci"), col("risk"), col("credit"), col("leverage")];
  if (iDate < 0 || iN < 0) return null;
  const weeks: NfciWeek[] = [];
  for (const l of lines.slice(1)) {
    const c = csvLine(l);
    const date = usDate(c[iDate] ?? "");
    const nfci = num(c[iN]);
    if (!date || nfci == null) continue;
    const at = (i: number) => (i >= 0 ? num(c[i]) : null);
    weeks.push({ date, nfci, anfci: at(iA), risk: at(iR), credit: at(iC), leverage: at(iL) });
  }
  if (!weeks.length) return null;
  weeks.sort((a, b) => a.date.localeCompare(b.date));
  const n = weeks.length;
  const back = (k: number) => (n - 1 - k >= 0 ? weeks[n - 1 - k] : null);
  const year = weeks.slice(Math.max(0, n - 52)).map((w) => w.nfci);
  return { latest: weeks[n - 1], weekAgo: back(1), monthAgo: back(4), yearAgo: back(52), highYear: Math.max(...year), lowYear: Math.min(...year) };
}

export type CartsCell = { value: number | null; projected: boolean };
export type CartsMonth = { label: string; nominal: CartsCell; real: CartsCell };
export type CartsView = { months: CartsMonth[] };

const cell = (s: string | undefined): CartsCell => {
  const t = (s ?? "").trim();
  return { value: num(t.replace(/\*/g, "").replace(/^\+/, "")), projected: t.includes("*") };
};

/** The CARTS table: month-on-month changes in retail and food services sales excluding autos, newest month first. Pure. */
export function parseCarts(text: unknown): CartsView | null {
  if (typeof text !== "string") return null;
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return null;
  const head = csvLine(lines[0]);
  const rows = lines.slice(1).map(csvLine);
  const nominal = rows.find((r) => /retail/i.test(r[0] ?? "") && !/inflation/i.test(r[0] ?? ""));
  const real = rows.find((r) => /inflation-adjusted|real/i.test(r[0] ?? ""));
  if (!nominal) return null;
  const months: CartsMonth[] = [];
  for (let i = 1; i < head.length; i++) {
    const label = head[i].replace(/`/g, "'").trim();
    if (!label) continue;
    const m = { label, nominal: cell(nominal[i]), real: cell(real?.[i]) };
    if (m.nominal.value == null && m.real.value == null) continue;
    months.push(m);
  }
  return months.length ? { months } : null;
}
