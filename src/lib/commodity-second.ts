// commodities4 (2026-12-20): each commodity's last close against a second stored source, Marketstack's daily
// commodity price (marketstack.server.ts keeps one row a market a day in marketstack_asof, series "commodity"; the
// Commodities loader reads the newest rows from the database, no outside request). Pure.
//
// What it found on its first read (Marketstack rows for 2026-12-18, the tab's closes the same session): corn, cotton,
// gasoline, platinum, sugar and wheat within 0.1%; soybeans 0.18%; Brent, coffee and aluminium about 2.5% apart.
// Marketstack does not name the contract month it prices, and its aluminium is not the COMEX contract the tab shows, so
// a gap there can be a different month, spot or exchange rather than a wrong price: the line says which agree and which
// do not, and never replaces either figure.
import { COMMODITIES } from "./outside/commodities.ts";
import type { PriceRow } from "./outside/commodities.ts";

/** Marketstack's commodity names (marketstack.ts COMMODITIES) and the tab's market ids. */
export const MS_COMMODITY_IDS: Readonly<Record<string, string>> = {
  gold: "GC", silver: "SI", copper: "HG", platinum: "PL", aluminum: "ALI", "crude oil": "CL", brent: "BZ", "natural gas": "NG",
  gasoline: "RB", "heating oil": "HO", corn: "ZC", wheat: "ZW", soybeans: "ZS", coffee: "KC", sugar: "SB", cotton: "CT", "live cattle": "LE", "lean hogs": "HE",
};
/** Two closes of the same session agree within this share. */
export const AGREE = 0.005;

export type SecondRow = { id: string; asOf: string; value: number };
export type SecondGap = { id: string; name: string; ours: number; theirs: number; gap: number; dp: number };
export type SecondCheck = { day: string; checked: number; agree: number; apart: SecondGap[]; otherDay: number };

const ET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** One market's two closes of the same New York session (the tab's and Marketstack's). */
export type SecondPair = { id: string; name: string; day: string; ours: number; theirs: number; dp: number };

/**
 * The tab's last daily close (its bar is stamped on its New York trade date) against Marketstack's newest stored price
 * for the same market, for the markets whose newest Marketstack day is the close's day; `otherDay` counts the rest.
 * Shared by the overview's line and the nightly reconciliation (pipeline5). Pure.
 */
export function secondPairsOf(rows: PriceRow[] | null | undefined, ms: SecondRow[] | null | undefined): { pairs: SecondPair[]; otherDay: number } {
  const pairs: SecondPair[] = [];
  let otherDay = 0;
  if (!rows?.length || !ms?.length) return { pairs, otherDay };
  const newest = new Map<string, SecondRow>();
  for (const r of ms) {
    const id = MS_COMMODITY_IDS[r.id];
    if (!id || !finite(r.value) || r.value <= 0 || !Number.isFinite(Date.parse(r.asOf))) continue;
    const had = newest.get(id);
    if (!had || r.asOf > had.asOf) newest.set(id, r);
  }
  for (const [id, m] of newest) {
    const row = rows.find((r) => r.id === id);
    const c = row?.changes;
    if (!c || !finite(c.price) || c.price <= 0 || !finite(c.lastAt)) continue;
    const theirDay = m.asOf.slice(0, 10);
    if (ET.format(new Date(c.lastAt)) !== theirDay) {
      otherDay++;
      continue;
    }
    const def = COMMODITIES.find((d) => d.id === id);
    pairs.push({ id, name: def?.name ?? id, day: theirDay, ours: c.price, theirs: m.value, dp: def?.dp ?? 2 });
  }
  return { pairs, otherDay };
}
export const secondPairs = (rows: PriceRow[] | null | undefined, ms: SecondRow[] | null | undefined): SecondPair[] => secondPairsOf(rows, ms).pairs;

/**
 * The tab's last daily close against Marketstack's newest stored price for the same market and the same session.
 * Markets whose newest Marketstack day is not the close's day are counted in `otherDay`, not compared. Null when
 * nothing could be compared. Pure.
 */
export function secondSourceCheck(rows: PriceRow[] | null | undefined, ms: SecondRow[] | null | undefined): SecondCheck | null {
  const { pairs, otherDay } = secondPairsOf(rows, ms);
  let agree = 0;
  let day = "";
  const apart: SecondGap[] = [];
  for (const p of pairs) {
    if (p.day > day) day = p.day;
    const gap = Math.round((p.theirs / p.ours - 1) * 10_000) / 10_000;
    if (Math.abs(gap) <= AGREE) agree++;
    else apart.push({ id: p.id, name: p.name, ours: p.ours, theirs: p.theirs, gap, dp: p.dp });
  }
  apart.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
  return pairs.length ? { day, checked: pairs.length, agree, apart, otherDay } : null;
}

const num = (x: number, dp: number) => x.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const signedPct = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(1)}%`;
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The one line under the overview. Pure. */
export function secondSourceLine(c: SecondCheck): string {
  const head = `Second source: a second stored price for ${shortDay(c.day)} agrees within ${(AGREE * 100).toFixed(1)}% on ${c.agree} of ${c.checked} markets`;
  if (!c.apart.length) return `${head}.`;
  const list = c.apart.map((g) => `${g.name} ${num(g.ours, g.dp)} here, ${num(g.theirs, g.dp)} there (${signedPct(g.gap)})`).join("; ");
  return `${head}; apart: ${list}. The second source does not name the contract month or exchange it prices, so a gap can be another month, spot or exchange rather than a wrong price.`;
}
