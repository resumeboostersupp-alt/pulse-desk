// The keep rule of each store, as it is today and as proposed (datafound stage C). Nothing here deletes anything: a
// rule changes only by an owner decision, carried out in its own change. The Data status view shows each dataset's
// measured size (pg_total_relation_size of its tables) beside these words. A dataset not listed here is "kept for
// good, no rule" and the proposal is to keep it (small, or history the site cannot rebuild).
export type KeepRule = { now: string; proposed: string };

export const KEEP_RULES: Record<string, KeepRule> = {
  "screen-days": { now: "kept for good", proposed: "keep: the scan's own record; never rewritten (the close reader adjusts it)" },
  "closes-daily": { now: "kept for good", proposed: "keep: proposed record of a daily close (decision B1)" },
  "marketstack-eod": { now: "kept for good", proposed: "keep 2 years of rows; older sessions are inside the packed history" },
  "marketstack-history": {
    now: "kept for good, uncapped (owner 2026-12-20: keep the full 15-year history). It grows by about 43 kB a listing as the paid backfill reaches each one, up to the projected size beside it; that growth is expected, not a fault",
    proposed: "keep (paid data, the 15-year sample)",
  },
  "tiingo-history": { now: "kept for good", proposed: "keep (the survivor-free sample; licence: internal research only)" },
  "pit-store": { now: "kept for good", proposed: "keep: point-in-time history cannot be read again" },
  "voices": { now: "words 72 hours, the writer's hash 48 hours, the row 8 days (at most 40,000 rows); hourly sums kept for good, at most 400,000 rows", proposed: "keep" },
  "bank-speeches": { now: "kept for good, at most 20,000 titles", proposed: "keep" },
  "buy-traces": { now: "30 days", proposed: "keep" },
  "news": { now: "per the news store's own trim", proposed: "unchanged" },
  "forward-ledger": { now: "kept for good", proposed: "keep: every badge is graded from it" },
  "halts-history": { now: "kept for good (the estimates rows it copies are deleted after 60 days)", proposed: "keep" },
  "short-interest-history": { now: "kept for good (the kv copy keeps six reports)", proposed: "keep" },
  "sec-filings": { now: "kept for good; the backfill stops at 600 MB (raised from 400 MB by owner decision 2026-12-26)", proposed: "keep filings since 2019; raise the cap only by owner decision" },
  "insider-trades": { now: "kept for good", proposed: "keep" },
  "fails-to-deliver": { now: "kept for good; 12 months read", proposed: "keep; read further back only by owner decision" },
  "snapshots": { now: "kept for good; a row only when the content changed", proposed: "keep; review when past 200 MB" },
  "small-deals": { now: "off; when on, kept for good (about 2 KB a deal, no raw text)", proposed: "keep: the deals' forward test is graded from it" },
  "small-deal-prices": { now: "kept for good (deal stocks for 200 days after a deal, 12 funds)", proposed: "keep" },
  "climate-reports": { now: "kept for good (about 3,000 small rows a year)", proposed: "keep: the weather desk's own history of the Weather Service's daily reports; api.weather.gov lists only about a week" },
  "asset-features": { now: "off; when on, kept for good", proposed: "keep 3 years of rows (about 150,000 a session)" },
};

export const DEFAULT_RULE: KeepRule = { now: "kept for good, no rule", proposed: "keep" };

export function megabytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} kB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 100 * 1024 * 1024 ? 1 : 0)} MB`;
}
