// e2e11 (2026-12-26, data end to end round 11 of 40): fixes found tracing the Politicians' trades page (the round's
// untraced page).
//   node --experimental-strip-types --test src/lib/e2e11/e2e11.test.ts   (or scripts/e2e11-suite.test.mjs)
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { stockSums, type Trade } from "../congress-signals.ts";

const T = (o: Partial<Trade>): Trade => ({ bioguide: "M1", member: "Ann Lee", party: "D", district: "CA12", ticker: "AAA", asset: "Aaa Inc", assetType: "stock", tx: "buy", txDate: "2026-11-01", disclosed: "2026-11-20", lagDays: 19, amountLo: 1001, amountHi: 15000, overlap: false, sector: "Technology", seats: [], ...o }) as Trade;

test("Politicians' trades: a sale's open range ('Over $1,000,000') leaves the bought range closed, and the other way", () => {
  const rows = [T({}), T({ bioguide: "M2", member: "Bo Diaz", tx: "sell", amountLo: 1_000_001, amountHi: null })];
  const a = stockSums(rows, "2026-10-01").find((s) => s.ticker === "AAA")!;
  assert.equal(a.buyOpen, false, "the buys' range has a ceiling");
  assert.equal(a.sellOpen, true);
  assert.equal(a.openCeil, true, "kept for older callers: either side");
  const b = stockSums([T({ amountLo: 50_000_001, amountHi: null }), T({ bioguide: "M2", member: "Bo Diaz", tx: "sell" })], "2026-10-01").find((s) => s.ticker === "AAA")!;
  assert.equal(b.buyOpen, true);
  assert.equal(b.sellOpen, false);
});

test("Politicians' trades lean words: dollars on the side with no members say whose they were", async () => {
  const { leanWords } = await import("../congress-lean.ts");
  const base = { lean: "net buying", buyers: 3, sellers: 0, buyers30: 3, sellers30: 0, buyLo: 6006, buyHi: 90000, sellLo: 3003, sellHi: 45000, newest: "2026-12-22" } as const;
  assert.match(leanWords(base as never, 2026), /about \$6K–\$90K bought, \$3K–\$45K sold by members who bought more,/);
  assert.match(leanWords({ ...base, lean: "net selling", buyers: 0, sellers: 4 } as never, 2026), /about \$6K–\$90K bought by members who sold more, \$3K–\$45K sold,/);
  assert.doesNotMatch(leanWords({ ...base, sellers: 1 } as never, 2026), /who bought more/);
});

test("Politicians' trades prices: only finished sessions are a close; a price read on its own day is read again", async () => {
  const { finishedSessions, SAME_DAY_PRICE_SQL } = await import("../congress-trades.server.ts");
  const s = { days: ["2026-12-04", "2026-12-07", "2026-12-08"], closes: [469.16, 475.33, 476.71] };
  assert.deepEqual(finishedSessions(s, "2026-12-08"), { days: ["2026-12-04", "2026-12-07"], closes: [469.16, 475.33] }, "the running Dec 8 bar is not Dec 8's close");
  assert.deepEqual(finishedSessions(s, "2026-12-09"), s);
  const { PGlite } = await import("@electric-sql/pglite");
  const { closeAfter } = await import("../test-pglite.ts");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table t (id int, px_disclosed float8, px_disclosed_day date, px_disclosed_at timestamptz);
    insert into t values (1, 476.71, '2026-12-08', '2026-12-08T19:10:00Z'), (2, 478.61, '2026-12-08', '2026-12-09T15:00:00Z'), (3, 478.61, '2026-12-08', '2026-12-09T03:00:00Z'), (4, null, null, null);`);
  const hit = (await pg.query<{ id: number }>(`select id from t where ${SAME_DAY_PRICE_SQL} order by id`)).rows.map((r) => r.id);
  // 3 is 22:00 on Dec 8 in New York: after the close, but still that day, so it is read once more (the same close).
  assert.deepEqual(hit, [1, 3]);
});

test("the price step clears exactly the rows SAME_DAY_PRICE_SQL names", async () => {
  const { readFileSync } = await import("node:fs");
  const { SAME_DAY_PRICE_SQL } = await import("../congress-trades.server.ts");
  const src = readFileSync(new URL("../congress-trades.server.ts", import.meta.url), "utf8");
  const update = src.slice(src.indexOf("with r as (update congress_trades"), src.indexOf("returning 1) select count"));
  assert.ok(update.includes(SAME_DAY_PRICE_SQL), "the update's where clause drifted from the tested one");
});
