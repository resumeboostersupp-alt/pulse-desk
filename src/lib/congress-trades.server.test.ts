// The "congress trades" collector step and the page loaders against an in-memory Postgres (every migration applied)
// and a fake fetch serving saved House reports and congress-legislators excerpts. No network.
//   node --experimental-strip-types --test src/lib/congress-trades.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migratedDb } from "./test-pglite.ts";
import {
  INDEX_FEED,
  LEGISLATORS_FEED,
  REFUSAL_KEY,
  SEAT_DAYS_KEY,
  collectCongressTrades,
  congressActivityFrom,
  congressBuysFrom,
  filterViews,
  forgetViews,
  loadCongressLeanFrom,
  loadCongressMemberFrom,
  loadCongressPageFrom,
  loadCongressStockFrom,
  loadCongressSummaryFrom,
  senateReader,
  useHistory,
  type CollectOptions,
} from "./congress-trades.server.ts";

// These tests read only what the collector stores; the shipped 2022-2026 record is tested in congress-history.test.ts.
useHistory(null);

const fixture = (name: string) => readFileSync(new URL(`../../data/fixtures/congress/${name}`, import.meta.url));
const NOW = Date.parse("2026-12-07T15:00:00Z");

type Opts = { houseStatus?: number; htmlFor?: RegExp };
function fakeFetch(o: Opts = {}) {
  const calls: string[] = [];
  const f = async (url: string) => {
    calls.push(url);
    const u = new URL(url);
    if (o.htmlFor?.test(url)) return new Response("<!doctype html><html>challenge</html>", { status: 200, headers: { "content-type": "text/html" } });
    if (u.host === "disclosures-clerk.house.gov") {
      if (o.houseStatus) return new Response("no", { status: o.houseStatus });
      const zip = /\/financial-pdfs\/(\d{4})FD\.zip$/.exec(u.pathname);
      if (zip) return zip[1] === "2026" ? new Response(fixture("2026FD.zip"), { headers: { "content-type": "application/zip" } }) : new Response("", { status: 404 });
      const pdf = /\/ptr-pdfs\/2026\/(\d+)\.pdf$/.exec(u.pathname);
      if (pdf) {
        try {
          return new Response(fixture(`${pdf[1]}.pdf`), { headers: { "content-type": "application/pdf" } });
        } catch {
          return new Response("", { status: 404 });
        }
      }
      return new Response("", { status: 404 });
    }
    if (u.host === "raw.githubusercontent.com") {
      const name = u.pathname.split("/").pop()!;
      return new Response(fixture(name), { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    return new Response("unexpected host", { status: 500 });
  };
  return { f: f as unknown as NonNullable<CollectOptions["fetchImpl"]>, calls };
}

/** Daily closes from 2026-01-02 for every symbol asked: a straight line, so the stored prices can be checked. */
function fakeSpark() {
  const asked: string[][] = [];
  const days: string[] = [];
  for (let t = Date.parse("2026-01-02T00:00:00Z"); t <= Date.parse("2026-12-04T00:00:00Z"); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    days.push(d.toISOString().slice(0, 10));
  }
  const spark = async (symbols: string[]) => {
    asked.push(symbols);
    return new Map(symbols.map((s) => [s, { days, closes: days.map((_, i) => (s === "SPY" ? 500 : 100) + i) }]));
  };
  return { spark, asked, days };
}

test("one run: members and seats, the index, every listed report, and prices", async () => {
  const sql = await migratedDb();
  const { f, calls } = fakeFetch();
  const { spark, asked, days } = fakeSpark();
  forgetViews();
  const note = await collectCongressTrades(sql, { fetchImpl: f, spark, gapMs: 0, budgetMs: 120_000, now: () => NOW });
  assert.match(note, /House members read/);
  assert.match(note, /index: 4 new reports listed/);
  assert.match(note, /4 of 4 reports read/);
  // This year's index and last year's (no copy kept yet); no other host than the two.
  assert.ok(calls.some((c) => c.endsWith("/2026FD.zip")));
  assert.ok(calls.some((c) => c.endsWith("/2025FD.zip")));
  assert.ok(calls.every((c) => /^https:\/\/(disclosures-clerk\.house\.gov|raw\.githubusercontent\.com)\//.test(c)));
  // Newest first.
  const pdfs = calls.filter((c) => c.endsWith(".pdf")).map((c) => c.split("/").pop());
  assert.deepEqual(pdfs, ["20024921.pdf", "9116391.pdf", "20034836.pdf", "20034384.pdf"]);

  const filings = await sql<{ doc_id: string; status: string; rows: number; bioguide: string | null }>`select doc_id, status, rows, bioguide from congress_filings order by doc_id`;
  assert.deepEqual(
    filings.map((r) => [r.doc_id, r.status, r.rows, r.bioguide]),
    [
      ["20024921", "text", 1, "K000392"],
      ["20034384", "text", 2, "S001185"],
      ["20034836", "text", 2, "P000197"],
      ["9116391", "scanned", 0, "H001086"],
    ],
  );
  const trades = await sql<{ doc_id: string; n: number; ticker: string; tx: string; px_trade: number | null; px_disclosed: number | null; px_disclosed_day: unknown; spy_disclosed: number | null }>`
    select doc_id, n, ticker, tx, px_trade, px_disclosed, px_disclosed_day, spy_disclosed from congress_trades order by doc_id, n`;
  assert.equal(trades.length, 5);
  // Sewell's GEHC sale: traded 2026-03-25, disclosed 2026-04-21 (a Tuesday); the entry is the next session's close.
  const gehc = trades.find((t) => t.ticker === "GEHC")!;
  const at = (d: string) => days.indexOf(d);
  assert.equal(Number(gehc.px_trade), 100 + at("2026-03-25"));
  assert.equal(String(gehc.px_disclosed_day instanceof Date ? gehc.px_disclosed_day.toISOString().slice(0, 10) : gehc.px_disclosed_day).slice(0, 10), "2026-04-22");
  assert.equal(Number(gehc.px_disclosed), 100 + at("2026-04-22"));
  assert.equal(Number(gehc.spy_disclosed), 500 + at("2026-04-22"));
  assert.ok(asked[0].includes("SPY"));

  const legs = await sql<{ value: { members: unknown[]; at: number } }>`select value from kv where key = ${LEGISLATORS_FEED}`;
  assert.equal(typeof legs[0].value.at, "number", "health-daily reads a numeric at");
  const idx = await sql<{ value: { at: number; years: number[] } }>`select value from kv where key = ${INDEX_FEED}`;
  assert.deepEqual(idx[0].value.years, [2025, 2026]);
  const seatDays = await sql<{ value: string[] }>`select value from kv where key = ${SEAT_DAYS_KEY}`;
  assert.equal(seatDays[0].value.length, 1);

  // A second run the same day: nothing is asked again of either host.
  const again = fakeFetch();
  const note2 = await collectCongressTrades(sql, { fetchImpl: again.f, spark, gapMs: 0, budgetMs: 120_000, now: () => NOW + 3_600_000 });
  assert.deepEqual(again.calls, []);
  assert.doesNotMatch(note2, /reports read/);

  // The page: views with seats and overlap, filters, the scanned list.
  forgetViews();
  const page = await loadCongressPageFrom(sql, {});
  assert.equal(page.total, 5);
  assert.equal(page.meta.counts.reports, 4);
  assert.equal(page.meta.counts.scanned, 1);
  assert.equal(page.meta.counts.matchedReports, 4);
  assert.equal(page.scanned.length, 1);
  assert.equal(page.scanned[0].docId, "9116391");
  assert.match(page.scanned[0].pdf, /\/ptr-pdfs\/2026\/9116391\.pdf$/);
  const sewell = page.rows.find((r) => r.ticker === "TPR")!;
  assert.equal(sewell.party, "D");
  assert.equal(sewell.lagDays, 27);
  assert.ok(sewell.seats.some((s) => s.code === "HSWM" && s.broad));
  assert.equal(sewell.overlap, false);
  assert.ok(page.members.some((m) => m.bioguide === "P000197" && m.trades === 2));
  assert.ok(page.committees.some((c) => c.code === "HSWM"));
  assert.equal((await loadCongressPageFrom(sql, { buysOnly: true })).total, 2);
  assert.equal((await loadCongressPageFrom(sql, { ticker: "intc" })).total, 1);
  assert.equal((await loadCongressPageFrom(sql, { member: "S001185" })).total, 2);
  assert.equal((await loadCongressPageFrom(sql, { amountMin: 500_001 })).total, 2);
  assert.equal((await loadCongressPageFrom(sql, { committee: "HSWM" })).total, 3);
  assert.equal((await loadCongressPageFrom(sql, { q: "warner" })).total, 1);
  assert.equal((await loadCongressPageFrom(sql, { from: "2026-06-01", to: "2026-06-30" })).total, 2);
  assert.equal(filterViews(page.rows, { party: "R" }).length, 1);

  // Chips: buys in the 90 days before a date.
  forgetViews();
  const buys = await congressBuysFrom(sql, ["intc", "UBER", "GEHC", "AAPL"], 90, Date.parse("2026-07-01T00:00:00Z"));
  assert.equal(buys.INTC?.count, 1);
  assert.equal(buys.INTC?.last.party, "D");
  assert.equal(buys.GEHC, null, "a sale is not a buy");
  assert.equal(buys.AAPL, null);
  forgetViews();
  const later = await congressBuysFrom(sql, ["INTC"], 90, NOW);
  assert.equal(later.INTC, null, "older than 90 days");
  forgetViews();
});

test("a refusal pauses that host for the day and no other client is tried", async () => {
  const sql = await migratedDb();
  const { f, calls } = fakeFetch({ houseStatus: 429 });
  const { spark } = fakeSpark();
  const note = await collectCongressTrades(sql, { fetchImpl: f, spark, gapMs: 0, budgetMs: 120_000, now: () => NOW });
  assert.match(note, /disclosures-clerk\.house\.gov refused \(429\); paused for the day/);
  assert.equal(calls.filter((c) => c.includes("house.gov")).length, 1, "one request, then stop");
  const rec = await sql<{ value: Record<string, { status: number }> }>`select value from kv where key = ${REFUSAL_KEY}`;
  assert.equal(rec[0].value["disclosures-clerk.house.gov"].status, 429);

  // Within the day: the House is not asked; a day later it is.
  const soon = fakeFetch();
  await collectCongressTrades(sql, { fetchImpl: soon.f, spark, gapMs: 0, budgetMs: 120_000, now: () => NOW + 6 * 3_600_000 });
  assert.equal(soon.calls.filter((c) => c.includes("house.gov")).length, 0);
  const next = fakeFetch();
  await collectCongressTrades(sql, { fetchImpl: next.f, spark, gapMs: 0, budgetMs: 120_000, now: () => NOW + 25 * 3_600_000 });
  assert.ok(next.calls.some((c) => c.includes("house.gov")));
  forgetViews();
});

test("a web page where JSON was expected is a refusal too", async () => {
  const sql = await migratedDb();
  const { f } = fakeFetch({ htmlFor: /raw\.githubusercontent\.com/ });
  const note = await collectCongressTrades(sql, { fetchImpl: f, spark: fakeSpark().spark, gapMs: 0, budgetMs: 120_000, now: () => NOW });
  assert.match(note, /raw\.githubusercontent\.com refused/);
  const legs = await sql`select 1 from kv where key = ${LEGISLATORS_FEED}`;
  assert.equal(legs.length, 0);
  // Reports are still read; unmatched filers are stored without a member id, never guessed.
  const unmatched = await sql<{ n: number }>`select count(*)::int as n from congress_filings where status <> 'pending' and bioguide is null`;
  assert.equal(unmatched[0].n, 4);
  forgetViews();
});

test("the Senate reader is not built (owner decision)", () => {
  assert.equal(senateReader, null);
});

test("upgrade: SPY at the trade date, sells and kind filters, the summary views and the per-stock activity", async () => {
  const sql = await migratedDb();
  const { f } = fakeFetch();
  const { spark, days } = fakeSpark();
  forgetViews();
  await collectCongressTrades(sql, { fetchImpl: f, spark, gapMs: 0, budgetMs: 120_000, now: () => NOW });
  const at = (d: string) => days.indexOf(d);
  const gehc = (await sql<{ spy_trade: number | null; px_trade: number | null }>`select spy_trade, px_trade from congress_trades where ticker = 'GEHC'`)[0];
  assert.equal(Number(gehc.spy_trade), 500 + at("2026-03-25"), "SPY on the same day as the stock's trade-date close");
  forgetViews();
  const page = await loadCongressPageFrom(sql, {});
  const row = page.rows.find((r) => r.ticker === "GEHC")!;
  assert.equal(row.spyTrade, 500 + at("2026-03-25"));
  // Sells (full and partial) and buys split the rows; the kind filter keeps stocks.
  const sells = await loadCongressPageFrom(sql, { tx: "sell" });
  const buys = await loadCongressPageFrom(sql, { tx: "buy" });
  assert.equal(buys.total, 2);
  assert.equal(sells.total + buys.total + (await loadCongressPageFrom(sql, { tx: "other" })).total, page.total);
  assert.ok(sells.rows.every((r) => r.tx === "sell" || r.tx === "partial sale"));
  assert.ok((await loadCongressPageFrom(sql, { assetType: "stock" })).rows.every((r) => r.assetType === "stock"));
  assert.ok((await loadCongressPageFrom(sql, { fastOnly: true })).rows.every((r) => r.lagDays != null && r.lagDays <= 10));

  // The summary: windows end on the given day; every stock row names its members; members and committees are listed.
  forgetViews();
  const sum = await loadCongressSummaryFrom(sql, { days: 365, now: NOW });
  assert.equal(sum.asOf, "2026-12-07");
  assert.ok(sum.stocks.rows.some((s) => s.ticker === "INTC" && s.buyers.length === 1));
  assert.ok(sum.stocks.rows.some((s) => s.ticker === "GEHC" && s.sellers.length === 1 && s.net === -1));
  assert.ok(sum.members.some((m) => m.bioguide === "P000197" && m.trades === 2));
  assert.ok(sum.committees.some((c) => c.key === "HSWM"));
  assert.ok(sum.sectors.length > 0);
  assert.equal(sum.clusters.length, 0, "no stock has three members in the fixtures");

  // Activity per stock: buys and sells in the 90 days before the day; nothing for a stock nobody traded.
  forgetViews();
  const act = await congressActivityFrom(sql, ["intc", "GEHC", "AAPL"], 90, Date.parse("2026-07-01T15:00:00Z"));
  assert.equal(act.INTC?.buyers, 1);
  assert.equal(act.INTC?.sellers, 0);
  assert.equal(act.GEHC?.sellers, 1);
  assert.equal(act.GEHC?.buyers, 0);
  assert.equal(act.AAPL, null);
  forgetViews();
});

test("congress4: what recent trades point to, on the lists, each trade row, each stock and each member, with its as-of day", async () => {
  const sql = await migratedDb();
  const { f } = fakeFetch();
  const { spark } = fakeSpark();
  forgetViews();
  await collectCongressTrades(sql, { fetchImpl: f, spark, gapMs: 0, budgetMs: 120_000, now: () => NOW });
  forgetViews();
  const JULY = Date.parse("2026-07-01T15:00:00Z");
  const lean = await loadCongressLeanFrom(sql, {}, JULY);
  assert.equal(lean.asOf, "2026-07-01");
  assert.equal(lean.version, 1);
  assert.equal(lean.filtered, false);
  // The fixtures hold Sewell's two stock sales (made public 2026-04-21) and Pelosi's two option buys (2026-06-23).
  const gehc = lean.sold.find((s) => s.ticker === "GEHC")!;
  const tpr = lean.sold.find((s) => s.ticker === "TPR")!;
  assert.ok(gehc && tpr, "a disclosed stock sale leans to selling");
  assert.deepEqual(lean.sold.map((s) => s.ticker), ["TPR", "GEHC"], "the larger sale ranks first");
  // GEHC: one member, lowest band (0.5), made public 71 days ago (x 0.5), a full sale (x 1.1).
  assert.equal(gehc.score, -0.28);
  assert.equal(gehc.lean, "light selling");
  assert.equal(gehc.short, "light selling (0 buyers, 1 seller, 90 days)");
  assert.equal(gehc.words, "A little selling: 0 buyers, 1 seller in 90 days (none in the last 30), about $1K–$15K sold, newest disclosure Apr 21");
  assert.equal(gehc.first, "2026-04-21");
  assert.ok(gehc.pxFirst != null && gehc.spyFirst != null, "the stored close after the first disclosure rides along");
  assert.ok(gehc.chips.some((c) => c.key === "who") && gehc.chips.some((c) => c.key === "recent"));
  assert.equal(lean.bought.length, 0, "option rows are not counted: an option's direction is not in the row");
  assert.ok(lean.sold.every((s) => s.score < 0));
  assert.equal(lean.rows, 2);
  assert.equal(lean.scored, 2);

  // Each trade row's stock carries the same reading, and so do the stock's own panel and the By stock table.
  const page = await loadCongressPageFrom(sql, {}, JULY);
  assert.equal(page.leanAsOf, "2026-07-01");
  assert.equal(page.leans.GEHC.short, gehc.short);
  assert.equal(page.leans.TPR.lean, tpr.lean);
  assert.equal(page.leans.INTC, undefined, "no reading where only options were traded");
  const stock = await loadCongressStockFrom(sql, "GEHC", JULY);
  assert.equal(stock.lean?.score, gehc.score);
  assert.equal(stock.leanAsOf, "2026-07-01");
  assert.equal((await loadCongressStockFrom(sql, "INTC", JULY)).lean, null);
  const sum = await loadCongressSummaryFrom(sql, { days: 365, now: JULY });
  assert.equal(sum.leans.GEHC.short, gehc.short);

  // Each member's row: what their own recent trades point to.
  const sewell = sum.members.find((m) => m.bioguide === "S001185")!;
  assert.deepEqual(sewell.recent?.selling.map((x) => x.ticker), ["TPR", "GEHC"]);
  assert.equal(sewell.recent?.words, "Selling TPR, GEHC (90 days, newest Apr 21)");
  assert.equal(sum.members.find((m) => m.bioguide === "P000197")!.recent, null, "option buys are not counted");
  const card = await loadCongressMemberFrom(sql, "S001185", JULY);
  assert.deepEqual(card?.recent, sewell.recent);
  assert.equal(card?.recentAsOf, "2026-07-01");

  // Filters make a labelled filtered view; a bar no stock clears empties the lists.
  const none = await loadCongressLeanFrom(sql, { minMembers: 5 }, JULY);
  assert.equal(none.filtered, true);
  assert.equal(none.bought.length + none.sold.length, 0);
  const own = await loadCongressLeanFrom(sql, { ownOnly: true }, JULY);
  assert.equal(own.filtered, true);
  assert.ok(own.scored <= lean.scored);
  assert.equal((await loadCongressLeanFrom(sql, { party: "D" }, JULY)).scored, 2);
  assert.equal((await loadCongressLeanFrom(sql, { party: "R" }, JULY)).scored, 0);
  assert.equal((await loadCongressLeanFrom(sql, { minDollars: 15000 }, JULY)).sold.length, 1);

  // Long after the last disclosure nothing is "recent": no list, no reading on a row.
  forgetViews();
  const later = await loadCongressLeanFrom(sql, {}, Date.parse("2027-06-01T15:00:00Z"));
  assert.equal(later.bought.length + later.sold.length, 0);
  assert.deepEqual((await loadCongressPageFrom(sql, {}, Date.parse("2027-06-01T15:00:00Z"))).leans, {});
  forgetViews();
});
