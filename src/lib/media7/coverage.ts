// media7 coverage audit (2026-12-20). Pure: which listed stocks have any news, sentiment or catalyst reading, how fresh,
// from which sources, and the biggest gaps. The store reads are in coverage.server.ts; the numbers are served by
// /api/sentiment3?part=gaps and feed the news reader's gap-first rotation (gapQueue).
//
// A "story" is a stored headline the news store tagged with the ticker (news_items.tickers) in the window; "independent"
// is one from a media outlet of tier 1-3 (sentiment-core outlets), not the company's own release or a paid one. A
// "level" is a non-null media6 sentiment level (2+ stories about it in 7 days). A "catalyst" is a company date on the
// Catalysts calendar in its next 92 days.

/** cap: market value in $ millions. */
export type Listing = { symbol: string; cap: number | null; dollarVol: number | null; buy: boolean; under10: boolean };
export type NewsTally = { stories7: number; stories37: number; independent37: number; newest: number | null; sources: readonly string[] };
export type Tier = "large" | "mid" | "small" | "micro" | "unknown";

export const TIER_WORD: Record<Tier, string> = {
  large: "$10B and over",
  mid: "$2B to $10B",
  small: "$300M to $2B",
  micro: "under $300M",
  unknown: "market value not stored",
};

/** Market value in $ millions (the Screener store's unit) to a tier. */
export function tierOf(capM: number | null): Tier {
  if (capM == null || !Number.isFinite(capM) || capM <= 0) return "unknown";
  if (capM >= 10_000) return "large";
  if (capM >= 2_000) return "mid";
  if (capM >= 300) return "small";
  return "micro";
}

export type TierLine = {
  tier: Tier;
  label: string;
  listings: number;
  story7: number;
  story37: number;
  independent37: number;
  level: number;
  catalyst: number;
  /** Median hours since the newest stored story, over listings with one in 37 days. */
  medianAgeHours: number | null;
};

export type Gap = { symbol: string; cap: number | null; dollarVol: number | null; buy: boolean; why: string };

export type CoverageAudit = {
  at: string;
  windowDays: 37;
  listings: number;
  tiers: TierLine[];
  buy: Omit<TierLine, "tier" | "label" | "medianAgeHours"> & { label: string };
  under10: Omit<TierLine, "tier" | "label" | "medianAgeHours"> & { label: string };
  /** Share of tagged stories in the window by source id, largest first. */
  bySource: Array<{ source: string; stories: number; tickers: number }>;
  /** The 25 most traded listings with no story at all in 37 days. */
  gaps: Gap[];
  note: string;
};

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

type Counts = { listings: number; story7: number; story37: number; independent37: number; level: number; catalyst: number };
function countOf(list: readonly Listing[], news: ReadonlyMap<string, NewsTally>, levels: ReadonlySet<string>, catalysts: ReadonlySet<string>): Counts {
  let story7 = 0, story37 = 0, independent37 = 0, level = 0, catalyst = 0;
  for (const l of list) {
    const n = news.get(l.symbol);
    if (n && n.stories7 > 0) story7++;
    if (n && n.stories37 > 0) story37++;
    if (n && n.independent37 > 0) independent37++;
    if (levels.has(l.symbol)) level++;
    if (catalysts.has(l.symbol)) catalyst++;
  }
  return { listings: list.length, story7, story37, independent37, level, catalyst };
}

/** The audit from the stores' rows (coverage.server.ts reads them). */
export function auditCoverage(
  listings: readonly Listing[],
  news: ReadonlyMap<string, NewsTally>,
  levels: ReadonlySet<string>,
  catalysts: ReadonlySet<string>,
  bySource: Array<{ source: string; stories: number; tickers: number }>,
  nowMs: number,
): CoverageAudit {
  const tiers: TierLine[] = (Object.keys(TIER_WORD) as Tier[]).map((tier) => {
    const list = listings.filter((l) => tierOf(l.cap) === tier);
    const ages = list.map((l) => news.get(l.symbol)?.newest).filter((t): t is number => t != null && Number.isFinite(t)).map((t) => (nowMs - t) / 3_600_000);
    const m = median(ages);
    return { tier, label: TIER_WORD[tier], ...countOf(list, news, levels, catalysts), medianAgeHours: m == null ? null : Math.round(m * 10) / 10 };
  });
  const gaps = listings
    .filter((l) => !(news.get(l.symbol)?.stories37 ?? 0))
    .sort((a, b) => (b.dollarVol ?? -1) - (a.dollarVol ?? -1) || (b.cap ?? -1) - (a.cap ?? -1) || a.symbol.localeCompare(b.symbol))
    .slice(0, 25)
    .map((l) => ({ symbol: l.symbol, cap: l.cap, dollarVol: l.dollarVol, buy: l.buy, why: "no stored headline tagged with this ticker in 37 days" }));
  return {
    at: new Date(nowMs).toISOString(),
    windowDays: 37,
    listings: listings.length,
    tiers,
    buy: { label: "BUY on the Screener", ...countOf(listings.filter((l) => l.buy), news, levels, catalysts) },
    under10: { label: "under $10 a share", ...countOf(listings.filter((l) => l.under10), news, levels, catalysts) },
    bySource: [...bySource].sort((a, b) => b.stories - a.stories || a.source.localeCompare(b.source)),
    gaps,
    note: "Listings: every US listing in the Screener's store with a stored close. A story counts by the news store's own ticker tag (before the page's about/mention check), so these are upper bounds on what a page shows. Level: a media6 sentiment level (two or more stories about it in 7 days). Catalyst: a company date on the Catalysts calendar.",
  };
}

/**
 * The per-ticker news reader's order: listings with no story in 7 days first, BUY verdicts before the rest, then the
 * most traded; plain US tickers only (the feed's address takes 1-5 letters). Recomputed from the stores once a day.
 */
export function gapQueue(listings: readonly Listing[], news: ReadonlyMap<string, NewsTally>, max = 400): string[] {
  return listings
    .filter((l) => /^[A-Z]{1,5}$/.test(l.symbol) && !(news.get(l.symbol)?.stories7 ?? 0) && (l.dollarVol ?? 0) > 0)
    .sort((a, b) => Number(b.buy) - Number(a.buy) || (b.dollarVol ?? 0) - (a.dollarVol ?? 0) || a.symbol.localeCompare(b.symbol))
    .slice(0, max)
    .map((l) => l.symbol);
}

/** The per-ticker reader's list: three gap names, then one of its own large-company list, in turn (no repeats). */
export function mixRotation(gaps: readonly string[], large: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (s: string | undefined) => {
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  };
  let g = 0;
  let l = 0;
  while (g < gaps.length || l < large.length) {
    for (let k = 0; k < 3 && g < gaps.length; k++) push(gaps[g++]);
    if (l < large.length) push(large[l++]);
  }
  return out;
}
