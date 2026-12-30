// rise4 (2026-12-30-rise4-after-company-news): what stocks did after each kind of company news, by rise3's entry, costs
// and test (after.ts) and rise2's like stocks (like.ts). Here only what is new: how often one kind counts for one
// company, what "with results" means, the groups named in the entry, and what a table of past events shows. Pure.
import * as A from "./after.ts";
import type { Kind } from "./events.ts";
import * as L from "./like.ts";

export const NEWS = { horizons: [21, 63], half: "2022-01-01", from: "2019-01-01", least: 1000, near: 1, seed: "rise4" } as const;
/** Kinds held since 2019 that no earlier test has judged on these days, in the site's words. */
export const FRESH: Readonly<Partial<Record<Kind, string>>> = {
  agreement: "Signed a major agreement (8-K 1.01)", "deal-closed": "Closed a deal, or control changed (8-K 2.01, 5.01)", "share-sale": "Sold shares privately (8-K 3.02)", chiefs: "Change of chiefs or directors (8-K 5.02)",
  "other-news": "Other company news (8-K 7.01, 8.01)", "passive-stake": "Passive stake over 5% (13G)", "insider-forms": "Run of insider forms (three in ten sessions)",
};
/** Kinds an earlier registered test already judged on the same days, with that test: counted, never scored here. */
export const JUDGED: Readonly<Partial<Record<Kind, string>>> = {
  activist: "2026-12-21-learn8-edge-scan (bought, 60 sessions)", offering: "2026-12-21-learn8-edge-scan (sold, 60 sessions)", "listing-notice": "2026-12-22-ratings5-edge-family (sold, 60 sessions)", results: "2026-12-30-rise3-after-results (both ways, 21 and 63 sessions)",
};

/** One event: `e` the first session the news could move, entered at the open of the session after it. */
export type News = { e: number; x: A.Results; withResults: boolean };
/** A kind's events of one company with each window of h sessions counted once: the first, then the next that starts after it ended. */
export function newsOf(sessions: readonly number[], results: readonly number[], h: number): News[] {
  const out: News[] = [];
  for (const e of [...sessions].sort((p, q) => p - q)) {
    if (e < 1 || (out.length && e - out[out.length - 1].e < h)) continue;
    out.push({ e, x: { base: e - 1, entry: e + 1, from: "filing", when: "not known" }, withResults: results.some((r) => Math.abs(r - e) <= NEWS.near) });
  }
  return out;
}
/** What the matcher sees of a stock: all its events of the kind; a stock whose filing list does not reach back 20 sessions is never "without the event". */
export const seenBy = (sessions: readonly number[] | undefined, listFrom: number | undefined, e: number): readonly number[] | undefined => (listFrom === undefined || listFrom > e - L.LIKE.quiet ? [e] : sessions);

/** The groups of the entry: all events alone, then its three splits. */
export const PARTS: ReadonlyArray<{ id: string; what: string; in: (f: A.Facts & { withResults: boolean }) => boolean }> = [
  { id: "alone", what: "Not next to results", in: (f) => !f.withResults },
  { id: "results", what: "With results", in: (f) => f.withResults },
  { id: "up", what: "Alone, had risen 3% or more by that open", in: (f) => !f.withResults && f.move >= 0.03 },
  { id: "flat", what: "Alone, had moved less than 3%", in: (f) => !f.withResults && Math.abs(f.move) < 0.03 },
  { id: "down", what: "Alone, had fallen 3% or more", in: (f) => !f.withResults && f.move <= -0.03 },
  { id: "small", what: "Alone, trades $1M to $10M a day", in: (f) => !f.withResults && f.dollars < 1e7 },
  { id: "large", what: "Alone, trades $10M a day or more", in: (f) => !f.withResults && f.dollars >= 1e7 },
];

/** The smallest mean lead n events could show 8 times in 10 at a one-sided p, months moving together by `share`. */
export function smallestLead(sd: number, n: number, p: number, share = 0, perMonth = 1): number {
  return ((L.zOf(1 - p) + L.zOf(0.8)) * sd * Math.sqrt(1 + Math.max(0, perMonth - 1) * share)) / Math.sqrt(n);
}
/** The value below which a share q of the numbers lies, between neighbours by distance. */
export function pointAt(x: readonly number[], q: number): number {
  const s = [...x].sort((a, b) => a - b), k = (s.length - 1) * q, lo = Math.floor(k);
  return s[lo] + (k - lo) * ((s[lo + 1] ?? s[lo]) - s[lo]);
}
/** One line of "events like this one": how many, rose, fell, and where the middle half and the middle eight in ten ended. */
export function likeThis(rows: ReadonlyArray<{ r: number }>): { n: number; rose: number; fell: number; mid: number; half: [number, number]; eightInTen: [number, number] } | null {
  if (!rows.length) return null;
  const r = rows.map((q) => q.r), n = r.length;
  return { n, rose: r.filter((x) => x > 0).length / n, fell: r.filter((x) => x < 0).length / n, mid: pointAt(r, 0.5), half: [pointAt(r, 0.25), pointAt(r, 0.75)], eightInTen: [pointAt(r, 0.1), pointAt(r, 0.9)] };
}
/** Three years' worth of a kind for a company that is gone: half of what a held company with the kind had in six open years, one at least. */
export const goneEach = (events: number, stocks: number): number => Math.max(1, events / stocks / 2);
