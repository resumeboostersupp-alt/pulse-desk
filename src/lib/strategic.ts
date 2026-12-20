// Pure arithmetic for the Strategic materials tab: the government money on each row (counted once), the first
// government action, the share move since it, the market value now, sorting and filtering, the by-material summary,
// and matching USAspending's answer to the listed recipients for the daily new-award check. No network, no store.
// Nothing here is a forecast: government backing has not been tested as a sign of where a share price goes.

import { STRATEGIC, STRATEGIC_CHECKED, type GovAction, type StrategicRow, type SupportKind } from "./strategic-data.ts";
import { IMPORTANCE, MATERIAL_IDS, type MaterialId } from "./strategic-importance.ts";
import { signedMinus } from "./signed-text.ts";

/** Actions counted in the row's total: a dollar figure, and not replaced by a later action. */
export const counted = (a: GovAction): boolean => a.amount != null && Number.isFinite(a.amount) && a.countInTotal !== false;

/** The row's government money: every counted action's dollars, each once. */
export function totalOf(row: Pick<StrategicRow, "actions">): number {
  return row.actions.reduce((sum, a) => (counted(a) ? sum + (a.amount as number) : sum), 0);
}

/** The counted action with the most dollars (the first listed on a tie); null when none has a figure. */
export function biggestAction(row: Pick<StrategicRow, "actions">): GovAction | null {
  let best: GovAction | null = null;
  for (const a of row.actions) if (counted(a) && (best == null || (a.amount as number) > (best.amount as number))) best = a;
  return best;
}

/** The earliest action of any kind, the conditional ones included: the day the government first stepped in. */
export function firstAction(row: Pick<StrategicRow, "actions">): GovAction | null {
  let first: GovAction | null = null;
  for (const a of row.actions) if (first == null || a.date < first.date) first = a;
  return first;
}

/** The actions oldest first, for the row's timeline. */
export const timeline = (row: Pick<StrategicRow, "actions">): GovAction[] => [...row.actions].sort((a, b) => a.date.localeCompare(b.date));

/** The kinds of support on a row, in a fixed order. */
export const KIND_ORDER: SupportKind[] = ["equity", "loan", "grant", "contract", "purchase", "price floor", "offtake"];
export const kindsOf = (row: Pick<StrategicRow, "actions">): SupportKind[] => KIND_ORDER.filter((k) => row.actions.some((a) => a.kind === k));

/** Words for each kind of support, for the filter and the timeline. */
export const KIND_WORDS: Record<SupportKind, string> = {
  equity: "Equity stake",
  loan: "Loan",
  grant: "Grant or award",
  contract: "Contract",
  purchase: "Stockpile or reserve purchase",
  "price floor": "Price floor",
  offtake: "Offtake",
};

/**
 * The close on the day of `date`, or the first trading day after it, from daily closes oldest first. Null when the
 * date is before the first close read (the price history does not reach back that far) or after the last.
 */
export function closeOnOrAfter(days: readonly string[], closes: readonly number[], date: string): { day: string; close: number } | null {
  if (!days.length || date < days[0]) return null;
  for (let i = 0; i < days.length; i++) if (days[i] >= date && Number.isFinite(closes[i]) && closes[i] > 0) return { day: days[i], close: closes[i] };
  return null;
}

/** The fraction moved from a base price to now (0.25 is +25%); null when either is missing. */
export function moveSince(base: number | null | undefined, now: number | null | undefined): number | null {
  return base != null && now != null && Number.isFinite(base) && Number.isFinite(now) && base > 0 && now > 0 ? now / base - 1 : null;
}

/**
 * Market value now: the value at the list's build scaled by the price move since (the share count is taken as
 * unchanged since that day). Null when any part is missing.
 */
export function capNow(capAtBuild: number | null | undefined, lastAtBuild: number | null | undefined, price: number | null | undefined): number | null {
  if (capAtBuild == null || !(capAtBuild > 0)) return null;
  if (price == null || lastAtBuild == null || !(price > 0) || !(lastAtBuild > 0)) return capAtBuild;
  return capAtBuild * (price / lastAtBuild);
}

/** Government money as a share of market value (1.5 is 150%). */
export const shareOfCap = (money: number, cap: number | null): number | null => (cap != null && cap > 0 && money > 0 ? money / cap : null);

// ------------------------------------------------------------------ the table's rows, sorts and filters

export type Figures = {
  price: number | null;
  change: number | null;
  cap: number | null;
  /** The close on (or just after) the first action's date. */
  base: { day: string; close: number } | null;
};

export type TableRow = {
  row: StrategicRow;
  total: number;
  biggest: GovAction | null;
  first: GovAction | null;
  share: number | null;
  /** The highest import reliance among the row's materials (for sorting). */
  reliance: number | null;
  move: number | null;
  figures: Figures;
};

export function tableRow(row: StrategicRow, figures: Figures): TableRow {
  const total = totalOf(row);
  const rel = row.materials.map((m) => IMPORTANCE[m]?.importPct).filter((x): x is number => x != null);
  return {
    row,
    total,
    biggest: biggestAction(row),
    first: firstAction(row),
    share: shareOfCap(total, figures.cap),
    reliance: rel.length ? Math.max(...rel) : null,
    move: moveSince(figures.base?.close, figures.price),
    figures,
  };
}

export type SortKey = "money" | "share" | "reliance" | "move" | "day";
// tabs7: "day" sorts by the live day change from the shared price stream.
export const SORT_WORDS: Record<SortKey, string> = { money: "Government money", share: "Money as a share of market value", reliance: "Import reliance", move: "Move since the first action", day: "Today's move" };

/** Largest first; rows without the figure go last, then by ticker so the order is stable. */
export function sortRows(rows: TableRow[], key: SortKey): TableRow[] {
  const v = (r: TableRow): number | null => (key === "money" ? r.total : key === "share" ? r.share : key === "reliance" ? r.reliance : key === "day" ? r.figures.change : r.move);
  return [...rows].sort((a, b) => {
    const x = v(a);
    const y = v(b);
    if (x == null && y == null) return a.row.ticker.localeCompare(b.row.ticker);
    if (x == null) return 1;
    if (y == null) return -1;
    return y - x || a.row.ticker.localeCompare(b.row.ticker);
  });
}

export type Filters = { material: MaterialId | "all"; kind: SupportKind | "all" };
export const passes = (r: Pick<TableRow, "row">, f: Filters): boolean =>
  (f.material === "all" || r.row.materials.includes(f.material)) && (f.kind === "all" || r.row.actions.some((a) => a.kind === f.kind));

// ------------------------------------------------------------------ by material

export type MaterialSummary = { id: MaterialId; label: string; importPct: number | null; importText: string; companies: number; money: number; tickers: string[] };

/**
 * Each material with how many listed companies work it and their government money. A company with two materials
 * counts under both, so the money column does not add up to the list's total.
 */
export function byMaterial(rows: readonly StrategicRow[] = STRATEGIC): MaterialSummary[] {
  const out: MaterialSummary[] = [];
  for (const id of MATERIAL_IDS) {
    const named = rows.filter((r) => r.materials.includes(id));
    if (!named.length) continue;
    const imp = IMPORTANCE[id];
    out.push({ id, label: imp.label, importPct: imp.importPct, importText: imp.importText, companies: named.length, money: named.reduce((s, r) => s + totalOf(r), 0), tickers: named.map((r) => r.ticker) });
  }
  // Highest import reliance first; a net exporter or an unpublished figure goes last.
  return out.sort((a, b) => (b.importPct ?? -1) - (a.importPct ?? -1) || b.money - a.money);
}

// ------------------------------------------------------------------ the new-award check

export type NewAward = { id: string; recipient: string; amount: number | null; agency: string; date: string | null; description: string; link: string };

const norm = (s: string) => s.toUpperCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();

/**
 * USAspending's search answers (any award group), matched to the listed rows by exact recipient name. An award whose
 * id is already on its row is not new; anything else for a listed recipient is. Other recipients that the text
 * search happened to match are ignored. Pure.
 */
export function newAwardsFrom(answers: readonly unknown[], rows: readonly StrategicRow[] = STRATEGIC): Record<string, NewAward[]> {
  const byName = new Map<string, StrategicRow>();
  for (const r of rows) for (const n of r.recipients) byName.set(norm(n), r);
  const out: Record<string, NewAward[]> = {};
  const seen = new Set<string>();
  for (const answer of answers) {
    const results = (answer as { results?: unknown } | null)?.results;
    if (!Array.isArray(results)) continue;
    for (const a of results as Array<Record<string, unknown>>) {
      const name = typeof a["Recipient Name"] === "string" ? (a["Recipient Name"] as string) : "";
      const row = byName.get(norm(name));
      const id = typeof a.generated_internal_id === "string" ? a.generated_internal_id : "";
      if (!row || !id || row.knownAwards.includes(id) || seen.has(id)) continue;
      seen.add(id);
      const raw = a["Award Amount"] ?? a["Loan Value"];
      const amount = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
      const date = (a["Start Date"] ?? a["Issued Date"] ?? a["Base Obligation Date"]) as unknown;
      const desc = String(a.Description ?? "").replace(/\s+/g, " ").trim();
      (out[row.ticker] ??= []).push({
        id,
        recipient: name,
        amount,
        agency: String(a["Awarding Agency"] ?? "–"),
        date: typeof date === "string" ? date.slice(0, 10) : null,
        description: desc.length > 160 ? `${desc.slice(0, 157)}…` : desc,
        link: `https://www.usaspending.gov/award/${encodeURIComponent(id)}`,
      });
    }
  }
  for (const k of Object.keys(out)) out[k].sort((x, y) => (y.amount ?? 0) - (x.amount ?? 0));
  return out;
}

/** The award groups the daily check asks about, one request each (USAspending will not mix groups in one search). */
export const AWARD_GROUPS: Array<{ label: string; codes: string[]; sort: string; amountField: string; dateField: string }> = [
  { label: "contracts", codes: ["A", "B", "C", "D"], sort: "Award Amount", amountField: "Award Amount", dateField: "Start Date" },
  { label: "grants", codes: ["02", "03", "04", "05"], sort: "Award Amount", amountField: "Award Amount", dateField: "Start Date" },
  { label: "loans", codes: ["07", "08"], sort: "Loan Value", amountField: "Loan Value", dateField: "Issued Date" },
];

/** Every listed recipient name, once. */
export const allRecipients = (rows: readonly StrategicRow[] = STRATEGIC): string[] => [...new Set(rows.flatMap((r) => r.recipients))];

/**
 * Recipient names per search. USAspending answers 503 to a search naming more than about 10 recipients (2026-12-13:
 * 8 names 200; 12, 16, 22 and the whole list of 29 names 503), so the list is asked in groups (debugall A4).
 */
export const AWARD_NAMES_PER_SEARCH = 8;

/** One search body: awards with any action from the list's check date to `today`, for the given recipients. */
export function newAwardBody(group: (typeof AWARD_GROUPS)[number], today: string, rows: readonly StrategicRow[] = STRATEGIC, names: readonly string[] = allRecipients(rows)): string {
  return JSON.stringify({
    filters: { award_type_codes: group.codes, recipient_search_text: names, time_period: [{ start_date: STRATEGIC_CHECKED, end_date: today }] },
    fields: ["Award ID", "Recipient Name", group.amountField, "Awarding Agency", group.dateField, "Description", "generated_internal_id"],
    sort: group.sort,
    order: "desc",
    limit: 100,
    page: 1,
  });
}

/** Every search body for one award group: the listed recipients in groups of AWARD_NAMES_PER_SEARCH, in list order. */
export function newAwardBodies(group: (typeof AWARD_GROUPS)[number], today: string, rows: readonly StrategicRow[] = STRATEGIC): string[] {
  const names = allRecipients(rows);
  const out: string[] = [];
  for (let i = 0; i < names.length; i += AWARD_NAMES_PER_SEARCH) out.push(newAwardBody(group, today, rows, names.slice(i, i + AWARD_NAMES_PER_SEARCH)));
  return out;
}

// ------------------------------------------------------------------ words

export const usdShort = (x: number | null | undefined): string => {
  if (x == null || !Number.isFinite(x)) return "–";
  const a = Math.abs(x);
  if (a >= 1e9) return `$${(x / 1e9).toFixed(a >= 1e10 ? 1 : 2)} billion`;
  if (a >= 1e6) return `$${(x / 1e6).toFixed(a >= 1e8 ? 0 : 1)} million`;
  if (a >= 1e3) return `$${Math.round(x / 1e3)} thousand`;
  return `$${Math.round(x)}`;
};

export const pctSigned = (x: number | null | undefined, digits = 1): string => (x == null || !Number.isFinite(x) ? "–" : `${signedMinus(x * 100, digits)}%`);
