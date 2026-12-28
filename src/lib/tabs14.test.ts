// tabs14 (2026-12-20): Under $10's share-growth line on the Undervalued list's share count, the futures whose change is
// since the session's own last trade, and the Bollinger list's volumes from the Screener's packs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { digestShares } from "./cheap-context.ts";
import type { FundPeriod, Fundamentals } from "./outside/sec-facts.ts";
import { settleFutures, SINCE_LAST_TRADE } from "./futures-prior.ts";
import { packVolumes } from "./bb-squeeze.server.ts";

const M = 1e6;
function period(end: string, p: Partial<FundPeriod> = {}): FundPeriod {
  return { end, form: "10-Q", revenue: null, grossProfit: null, operatingIncome: null, netIncome: null, epsDiluted: null, operatingCashFlow: null, capex: null, freeCashFlow: null, cash: null, totalDebt: null, netDebt: null, totalAssets: null, equity: null, sharesOutstanding: null, dilutedShares: null, grossMargin: null, operatingMargin: null, netMargin: null, derived: [], ...p };
}
const fund = (shares: Fundamentals["shares"], quarters: FundPeriod[]): Fundamentals =>
  ({ entity: null, quarters, years: [], ttm: { end: null, basis: null, revenue: null, netIncome: null, eps: null, operatingCashFlow: null, freeCashFlow: null }, shares, latest: null, filed: null, tags: {} });

test("Under $10 share growth: a one-class cover count is compared on the diluted averages, the registered input unchanged", () => {
  // Several classes: the cover page and the balance sheet count one class (60M a year ago, 66.6M now); diluted 350M -> 360M.
  const f = fund({ value: 66.6 * M, asOf: "2026-10-20", basis: "cover page" }, [
    period("2025-09-30", { sharesOutstanding: 60 * M, dilutedShares: 350 * M }),
    period("2026-03-31", { sharesOutstanding: 63 * M, dilutedShares: 355 * M }),
    period("2026-09-30", { sharesOutstanding: 66 * M, dilutedShares: 360 * M }),
  ]);
  const d = digestShares(f)!;
  assert.equal(d.now, 360 * M);
  assert.equal(d.nowAsOf, "2026-09-30");
  assert.equal(d.yearAgoAsOf, "2025-09-30");
  assert.ok(Math.abs(d.growth! - (360 / 350 - 1)) < 1e-12, "about +2.9%, not the one class's +11%");
  assert.ok(Math.abs(d.growthAsRegistered! - (66.6 / 60 - 1)) < 1e-12, "the forward record's input is the filed counts' change, as registered");
});

test("Under $10 share growth: a stale count with no trusted diluted average gives no share change", () => {
  // Chewy-like: a 2019 count of 100 shares; the diluted average disagrees with profit over profit a share (1,000x).
  const f = fund({ value: 100, asOf: "2019-06-17", basis: "balance sheet" }, [
    period("2025-11-01", { sharesOutstanding: 400 * M }),
    period("2026-11-01", { dilutedShares: 420e9, netIncome: 42 * M, epsDiluted: 0.1 }),
  ]);
  const d = digestShares(f)!;
  assert.equal(d.now, null);
  assert.equal(d.growth, null);
});

test("Under $10 share growth: an ordinary count is read as before", () => {
  const f = fund({ value: 80 * M, asOf: "2026-10-20", basis: "cover page" }, [
    period("2025-09-30", { sharesOutstanding: 50 * M, dilutedShares: 49 * M }),
    period("2026-09-30", { sharesOutstanding: 79 * M, dilutedShares: 78 * M }),
  ]);
  const d = digestShares(f)!;
  assert.equal(d.now, 80 * M);
  assert.equal(d.yearAgo, 50 * M);
  assert.ok(Math.abs(d.growth! - 0.6) < 1e-12);
  assert.equal(d.growthAsRegistered, d.growth);
});

test("futures: a finished contract with no known settlement is marked 'since last trade'; known ones and trading ones are not", () => {
  const at = Date.parse("2026-12-18T21:59:00Z");
  const now = Date.parse("2026-12-20T22:00:00Z");
  const kept = { "CL=F": { session: "2026-12-18", prev: 81.513, at } };
  const rows = ["CL=F", "HO=F", "RB=F"].map((feed) => ({ feed, price: 80, change: -0.0027, asOf: at }));
  assert.deepEqual(settleFutures(rows, kept, now, {}).filter((r) => r.sinceLastTrade).map((r) => r.feed), ["HO=F", "RB=F"]);
  assert.equal(settleFutures(rows, kept, at + 30_000, {}), rows, "a session still trading (16:59 New York) is left alone");
  assert.match(SINCE_LAST_TRADE.title, /not the day's change/);
});

test("Bollinger volumes from a pack: only sessions through the day with a volume, the last 45", () => {
  const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 8, 1) + i * 86_400_000).toISOString().slice(0, 10));
  const v = days.map((_, i) => (i % 7 === 3 ? null : i === 5 ? 0 : 1000 + i));
  const got = packVolumes({ d: days, v }, days[55]);
  assert.ok(got.d.every((d) => d <= days[55]));
  assert.ok(got.v.every((x) => x != null && x > 0));
  assert.equal(got.d.length, got.v.length);
  assert.ok(got.d.length <= 45);
  assert.equal(got.d.at(-1), days[55]);
});
