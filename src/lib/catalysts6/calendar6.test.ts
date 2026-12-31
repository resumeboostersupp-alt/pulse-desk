// catalysts6 pure parts: earnings beyond 45 days, ex-dividend from three stores, IPOs and lock-ups from the SEC, past
// move sizes around a company's own results, filing links and the week view. Synthetic inputs only.
//
//   node --experimental-strip-types --test src/lib/catalysts6/calendar6.test.ts
import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AV_HORIZON_DAYS, classifyIpo, dividendEvents, earningsFromStore, filingLinks, ipoEvents, ipoIndexRows, pastMoves, sourceState, weekView,
} from "./calendar6.ts";

test("earningsFromStore: every listed symbol in the stored calendar inside the window, once, skipping ones already dated", () => {
  const store = { source: "Alpha Vantage earnings calendar", readAt: "2026-12-14T09:00:00Z", days: {
    "2026-12-15": { at: "x", ok: true, rows: [["AAA", "a", "Nov 2026", 0.1], ["ZZZ", "b", null, null]] as Array<[string, "b" | "a" | "-", string | null, number | null]> },
    "2027-02-25": { at: "x", ok: true, rows: [["BBB", "b", null, null], ["AAA", "-", null, null]] as Array<[string, "b" | "a" | "-", string | null, number | null]> },
    "2027-04-01": { at: "x", ok: true, rows: [["CCC", "-", null, null]] as Array<[string, "b" | "a" | "-", string | null, number | null]> },
  } };
  const got = earningsFromStore(store, "2026-12-14", "2027-03-14", new Set(["AAA"]), (s) => s !== "ZZZ");
  assert.deepEqual(got.map((e) => [e.symbol, e.date, e.title]), [["BBB", "2027-02-25", "before the open"]]);
  assert.equal(got[0].confidence, "estimated");
  assert.match(got[0].source, /Alpha Vantage/);
  assert.ok(AV_HORIZON_DAYS >= 90, "the whole 3-month horizon is kept");
});

test("dividendEvents: a declared Marketstack ex-day replaces the rhythm estimate near it; held back when its gate is shut", () => {
  const est = [
    { s: "PAY", nextEst: "2026-12-20", freq: "quarterly", variable: false, lastAmt: 0.5, lastDay: "2026-09-19" },
    { s: "EST", nextEst: "2027-01-05", freq: "monthly", variable: false, lastAmt: 0.1, lastDay: "2026-12-05" },
    { s: "TWI", nextEst: "2027-02-01", freq: "twice a year", variable: false, lastAmt: 1, lastDay: "2026-08-01" },
    { s: "VAR", nextEst: "2027-01-05", freq: "irregular", variable: true, lastAmt: 1, lastDay: "2026-06-01" },
    { s: "OLD", nextEst: "2026-12-01", freq: "quarterly", variable: false, lastAmt: 1, lastDay: "2026-09-01" },
  ];
  const declared = [{ symbol: "PAY", exDay: "2026-12-18", amount: 0.52, payDay: "2027-01-02", declaredDay: "2026-12-01" }];
  const open = dividendEvents({ declared, declaredShown: true, estimates: est, today: "2026-12-14", until: "2027-03-14" });
  assert.deepEqual(open.events.map((e) => [e.symbol, e.date, e.confidence]), [["PAY", "2026-12-18", "declared"], ["EST", "2027-01-05", "estimated"], ["TWI", "2027-02-01", "estimated"]]);
  assert.match(open.events[0].title, /\$0\.52/);
  assert.match(open.events[1].source, /estimate from past ex-days/i);
  assert.equal(open.heldBack, 0);
  const shut = dividendEvents({ declared, declaredShown: false, estimates: est, today: "2026-12-14", until: "2027-03-14" });
  assert.deepEqual(shut.events.map((e) => [e.symbol, e.confidence]), [["PAY", "estimated"], ["EST", "estimated"], ["TWI", "estimated"]]);
  assert.equal(shut.heldBack, 1);
});

test("ipoIndexRows keeps only the forms an IPO leaves (424B4, EFFECT, S-1, F-1 and amendments)", () => {
  const rows = [
    { form: "424B4", company: "Newco Inc", cik: "1", day: "2026-12-11", accession: "0000000001-26-000001" },
    { form: "8-K", company: "Oldco", cik: "2", day: "2026-12-11", accession: "0000000002-26-000001" },
    { form: "EFFECT", company: "Nextco", cik: "3", day: "2026-12-11", accession: "9999999995-26-000001" },
    { form: "S-1/A", company: "Nextco", cik: "3", day: "2026-12-10", accession: "0000000003-26-000002" },
    { form: "424B5", company: "Shelfco", cik: "4", day: "2026-12-11", accession: "0000000004-26-000001" },
  ];
  assert.deepEqual(ipoIndexRows(rows).map((r) => r.form), ["424B4", "EFFECT", "S-1/A"]);
});

test("classifyIpo: an S-1 then the first 424B4 with no earlier annual report is an IPO; a seasoned filer is not", () => {
  const sub = (forms: string[], dates: string[], acc: string[]) => ({ name: "Newco Inc", tickers: ["NEWC"], exchanges: ["Nasdaq"], filings: { recent: { form: forms, filingDate: dates, accessionNumber: acc } } });
  const ipo = classifyIpo(sub(["424B4", "EFFECT", "S-1/A", "S-1"], ["2026-12-11", "2026-12-10", "2026-11-20", "2026-10-01"], ["a4", "e", "a2", "a1"]), "2026-12-11");
  assert.equal(ipo.ipo, true);
  assert.equal(ipo.ticker, "NEWC");
  assert.equal(ipo.registration, "S-1");
  const seasoned = classifyIpo(sub(["424B4", "S-1", "10-K"], ["2026-12-11", "2026-11-01", "2026-03-01"], ["b", "c", "d"]), "2026-12-11");
  assert.equal(seasoned.ipo, false);
  assert.match(seasoned.why, /annual report/);
  const again = classifyIpo(sub(["424B4", "424B4", "S-1"], ["2026-12-11", "2026-06-01", "2026-05-01"], ["x", "y", "z"]), "2026-12-11");
  assert.equal(again.ipo, false);
  const shelf = classifyIpo(sub(["424B4", "S-3"], ["2026-12-11", "2026-11-01"], ["x", "y"]), "2026-12-11");
  assert.equal(shelf.ipo, false);
  assert.equal(classifyIpo(null, "2026-12-11").ipo, false);
});

test("ipoEvents: a priced IPO gives an estimated lock-up end at +180 days; an effective registration with no pricing gives 'may price'", () => {
  const today = "2026-12-14";
  const got = ipoEvents([
    { cik: "1", company: "Newco Inc", ticker: "NEWC", priced: "2026-07-01", effective: "2026-06-30", accession: "0000000001-26-000001", ipo: true },
    { cik: "3", company: "Nextco", ticker: null, priced: null, effective: "2026-12-11", accession: null, ipo: true },
    { cik: "5", company: "Stale", ticker: "STL", priced: null, effective: "2026-10-01", accession: null, ipo: true },
    { cik: "6", company: "Follow", ticker: "FOL", priced: "2026-07-01", effective: null, accession: "0000000006-26-000001", ipo: false },
  ], today, "2027-03-14");
  const lock = got.find((e) => e.kind === "lockup")!;
  assert.equal(lock.symbol, "NEWC");
  assert.equal(lock.date, "2026-12-28");
  assert.equal(lock.confidence, "estimated");
  assert.match(lock.url ?? "", /sec\.gov\/Archives\/edgar\/data\/1\//);
  const may = got.find((e) => e.kind === "ipo")!;
  assert.equal(may.symbol, "CIK3");
  assert.match(may.title, /Nextco/);
  assert.equal(got.some((e) => e.symbol === "STL"), false, "an effective registration older than 30 days is dropped");
  assert.equal(got.some((e) => e.symbol === "FOL"), false);
});

test("pastMoves: two-session move SIZES around each past results day, newest first, with median and largest", () => {
  const closes = [
    { day: "2026-07-29", close: 10 }, { day: "2026-07-30", close: 10.5 }, { day: "2026-07-31", close: 12 },
    { day: "2026-10-28", close: 20 }, { day: "2026-10-29", close: 19 }, { day: "2026-10-30", close: 18 },
  ];
  const got = pastMoves(["2026-07-30", "2026-10-29", "2026-04-30"], closes);
  assert.equal(got.n, 2);
  assert.deepEqual(got.moves.map((m) => m.day), ["2026-10-29", "2026-07-30"]);
  assert.ok(Math.abs(got.moves[1].size - 0.2) < 1e-9);
  assert.ok(Math.abs(got.moves[0].size - 0.1) < 1e-9, "a fall is a size too: no sign kept");
  assert.equal(got.maxDay, "2026-07-30");
  assert.ok(Math.abs((got.median ?? 0) - 0.15) < 1e-9);
  assert.equal(pastMoves([], closes).n, 0);
});

test("audit35: a report beside the day of mourning of 2025-01-09 is measured from the closes there were", () => {
  const closes = [{ day: "2025-01-07", close: 9 }, { day: "2025-01-08", close: 10 }, { day: "2025-01-10", close: 11 }, { day: "2025-01-13", close: 12 }];
  const got = pastMoves(["2025-01-10", "2025-01-08"], closes);
  assert.deepEqual(got.moves.map((m) => [m.day, Number(m.size.toFixed(6))]), [["2025-01-10", 0.2], ["2025-01-08", 0.222222]]);
});

test("filingLinks: the last results 8-K, the newest 10-Q or 10-K and the company's filing list", () => {
  const links = filingLinks("320193", [
    { form: "8-K", items: "2.02,9.01", filed: "2026-10-30", accession: "0000320193-26-000100", primary_doc: "a8k.htm" },
    { form: "10-K", items: "", filed: "2026-10-31", accession: "0000320193-26-000101", primary_doc: "k.htm" },
    { form: "8-K", items: "5.02", filed: "2026-11-15", accession: "0000320193-26-000102", primary_doc: "b.htm" },
    { form: "8-K", items: "2.02", filed: "2026-07-30", accession: "0000320193-26-000050", primary_doc: "old.htm" },
  ]);
  assert.deepEqual(links.map((l) => l.label), ["Last results 8-K (2026-10-30)", "Latest 10-K (2026-10-31)", "All SEC filings"]);
  assert.equal(links[0].url, "https://www.sec.gov/Archives/edgar/data/320193/000032019326000100/a8k.htm");
  assert.match(links[2].url, /cgi-bin\/browse-edgar\?action=getcompany&CIK=0000320193/);
  assert.deepEqual(filingLinks(null, []), []);
});

test("sourceState says which of five states a calendar source is in", () => {
  assert.equal(sourceState({ readAt: null, rows: 0, retired: false, held: 0 }), "not read yet");
  assert.equal(sourceState({ readAt: "2026-12-14T00:00:00Z", rows: 0, retired: false, held: 0 }), "read: nothing in the window");
  assert.equal(sourceState({ readAt: "2026-12-14T00:00:00Z", rows: 3, retired: false, held: 0 }), "read");
  assert.equal(sourceState({ readAt: null, rows: 0, retired: true, held: 0 }), "retired by rule");
  assert.equal(sourceState({ readAt: "2026-12-14T00:00:00Z", rows: 0, retired: false, held: 4 }), "held back behind its check");
});

test("weekView: the next 5 sessions day by day, watch list first, market dates beside; an empty day says why", () => {
  const row = (date: string, symbol: string, kind = "earnings") => ({ date, symbol, kind }) as never;
  const w = weekView({
    rows: [row("2026-12-15", "BBB"), row("2026-12-15", "AAA"), row("2026-12-17", "CCC", "ex-dividend"), row("2026-12-28", "LATE")],
    market: [{ date: "2026-12-16", kind: "fomc", title: "FOMC decision", scope: "market", source: "Fed" }],
    from: "2026-12-14", sessions: 5, watch: new Set(["BBB"]), earningsThrough: "2026-12-17",
  });
  assert.deepEqual(w.map((d) => d.day), ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
  assert.deepEqual(w[1].rows.map((r) => (r as { symbol: string }).symbol), ["BBB", "AAA"]);
  assert.equal(w[2].market.length, 1);
  assert.equal(w[0].empty, "No company date stored for this day.");
  assert.match(w[4].empty ?? "", /earnings calendar is read only through 2026-12-17/);
  assert.equal(w[1].empty, null);
});

test("dividendsAheadPick: regular payers due within 45 days, largest first, at most 100, once a week", async () => {
  const { dividendsAheadPick, weekOf, DIVIDENDS_AHEAD_MAX } = await import("./calendar6.ts");
  const rows = [
    { s: "BIG", nextEst: "2026-12-20", freq: "quarterly", variable: false, cap: 50_000 },
    { s: "SMALL", nextEst: "2026-12-21", freq: "monthly", variable: false, cap: 100 },
    { s: "FAR", nextEst: "2027-03-01", freq: "quarterly", variable: false, cap: 90_000 },
    { s: "VAR", nextEst: "2026-12-20", freq: "irregular", variable: true, cap: 90_000 },
    { s: "BRK-B", nextEst: "2026-12-22", freq: "quarterly", variable: false, cap: null },
  ];
  assert.deepEqual(dividendsAheadPick(rows, "2026-12-14"), ["BIG", "SMALL", "BRK.B"]);
  assert.equal(DIVIDENDS_AHEAD_MAX, 100);
  const many = Array.from({ length: 150 }, (_, i) => ({ s: `S${i}`, nextEst: "2026-12-20", freq: "quarterly", variable: false, cap: i }));
  assert.equal(dividendsAheadPick(many, "2026-12-14").length, 100);
  assert.equal(weekOf("2026-12-16"), "2026-12-14");
  assert.equal(weekOf("2026-12-20"), "2026-12-14");
});

test("Alpha Vantage's calendar is kept for its whole 3-month horizon, not cut at the list pages' 45 days", async () => {
  const { aliasImports } = await import("../test-pglite.ts");
  aliasImports();
  const { calendarFromAlphaVantage, calendarThrough } = await import("../catalysts.server.ts");
  const rows = [
    { symbol: "AAPL", reportDate: "2026-12-10", fiscalDateEnding: "2026-09-30", estimate: 1, currency: "USD", timing: "a" as const },
    { symbol: "NKE", reportDate: "2027-02-26", fiscalDateEnding: "2026-11-30", estimate: 1, currency: "USD", timing: "a" as const },
  ];
  const store = calendarFromAlphaVantage(rows, "2026-12-08", "2026-12-08T22:00:00Z");
  assert.deepEqual(store.days["2027-02-26"]?.rows.map((r) => r[0]), ["NKE"], "80 days ahead is kept");
  assert.ok(calendarThrough(store, "2026-12-08", Date.parse("2026-12-08T22:00:00Z"))! <= "2027-01-22", "the list pages' 45-day read-through is unchanged");
});
