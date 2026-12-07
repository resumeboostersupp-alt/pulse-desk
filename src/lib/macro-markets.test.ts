// Futures and Currencies tabs, 2026-12-07: parsers against fixtures trimmed from live replies read on 2026-12-06, the
// pure arithmetic, and the loaders against a fake fetch and an in-memory kv table (PGLite). No network.
//
//   node --experimental-strip-types --test src/lib/macro-markets.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeFetch, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import {
  CB_MEETINGS,
  FIN_FUTURES,
  TFF_CODES,
  carryTable,
  curveSpreads,
  finCurveSymbols,
  fromDisagg,
  fromTff,
  frontNext,
  nextMeeting,
  parseCurveCsv,
  parseNorges,
  parseNyFed,
  parseRba,
  parseRiksbank,
  parseSnb,
  parseTff,
  realizedVol,
  rootOf,
  sessionState,
  tffUrl,
} from "./macro-markets.ts";
import { parseSpark } from "./outside/commodities.ts";
import { collectMacroMarkets, loadMacro } from "./macro-markets.server.ts";

const F = new URL("./__fixtures__/macro-markets/", import.meta.url);
const text = (n: string) => readFileSync(new URL(n, F), "utf8");
const json = (n: string) => JSON.parse(text(n).replace(/^\uFEFF/, "")) as unknown;

// Sunday 2026-12-06, 12:00 New York (17:00 UTC).
const NOW = Date.UTC(2026, 11, 6, 17, 0, 0);
const DAY = 86400_000;

test("CFTC TFF: newest week, change, three-year place, asset managers", () => {
  const rows = parseTff(json("cftc-tff.json"));
  assert.ok(rows);
  const es = rows.find((r) => r.code === "13874A")!;
  assert.equal(es.date, "2026-12-01");
  assert.equal(es.levNet, 181845 - 430205);
  assert.equal(es.levChange, -15923);
  assert.equal(es.weeks, 158);
  assert.equal(es.levPercentile, 0.911);
  assert.equal(es.amNet, 1151873 - 220517);
  assert.equal(es.openInterest, 2093279);
  const eur = rows.find((r) => r.code === "099741")!;
  assert.equal(eur.levNet, -62701);
  assert.equal(eur.levChange, -6478);
  // Three weeks only: no percentile (under 52 weeks), never a made-up place.
  const yen = rows.find((r) => r.code === "097741")!;
  assert.equal(yen.weeks, 3);
  assert.equal(yen.levPercentile, null);
  assert.equal(parseTff("nonsense"), null);
  assert.equal(parseTff([{ cftc_contract_market_code: "X", report_date_as_yyyy_mm_dd: "bad" }]), null);
});

test("positioning: a report over five weeks old says nothing; both reports share one shape", () => {
  const es = parseTff(json("cftc-tff.json"))!.find((r) => r.code === "13874A")!;
  assert.equal(fromTff(es, NOW)?.who, "Leveraged funds");
  assert.equal(fromTff(es, NOW + 40 * DAY), null);
  const d = fromDisagg({ date: "2026-12-01", mmNet: 100, mmChange: -5, mmNetShare: 0.1, mmPercentile: 0.5, weeks: 157 }, NOW);
  assert.deepEqual([d?.who, d?.net, d?.report], ["Managed money", 100, "Disaggregated"]);
});

test("the TFF request names every code once, one dataset, newest first", () => {
  const u = new URL(tffUrl("2023-11-24"));
  assert.equal(u.host, "publicreporting.cftc.gov");
  assert.match(u.pathname, /gpe5-46if\.json$/);
  assert.equal(new Set(TFF_CODES).size, TFF_CODES.length);
  for (const c of TFF_CODES) assert.ok(u.searchParams.get("$where")!.includes(`'${c}'`), c);
  assert.equal(u.searchParams.get("$order"), "report_date_as_yyyy_mm_dd DESC");
});

test("front vs next contract from Yahoo's contract months", () => {
  const closes = parseSpark(json("yahoo-fin-curve.json"));
  const es = FIN_FUTURES.find((f) => f.root === "ES")!;
  assert.deepEqual(finCurveSymbols(es, NOW).map((s) => s.symbol), ["ESZ26.CME", "ESH27.CME", "ESM27.CME"]);
  const fn = frontNext(es, closes, NOW)!;
  assert.equal(fn.front.symbol, "ESZ26.CME");
  assert.equal(fn.next.symbol, "ESH27.CME");
  assert.ok(Math.abs(fn.spread - (7372.25 / 7305 - 1)) < 1e-5);
  assert.equal(fn.shape, "contango");
  const zn = frontNext(FIN_FUTURES.find((f) => f.root === "ZN")!, closes, NOW)!;
  assert.equal(zn.shape, "backwardation");
  // Only one euro contract answered: no spread, never a guess.
  assert.equal(frontNext(FIN_FUTURES.find((f) => f.root === "6E")!, closes, NOW), null);
  assert.equal(rootOf("ES=F"), "ES");
  assert.equal(rootOf("^N225"), null);
});

test("Treasury curve: 2s10s and 3m10y now, a month and a year ago, inverted days", () => {
  const rows = [...(parseCurveCsv(text("treasury-2025.csv")) ?? []), ...(parseCurveCsv(text("treasury-2026.csv")) ?? [])];
  const c = curveSpreads(rows)!;
  assert.equal(c.date, "2026-12-04");
  assert.deepEqual([c.m3, c.y2, c.y10], [4.34, 4.79, 5.01]);
  assert.equal(c.s2s10, 0.22);
  assert.equal(c.s3m10, 0.67);
  assert.ok(c.s2s10Month != null && c.s2s10Year != null && c.s3m10Year != null);
  assert.ok(c.days >= 240 && c.days <= 260, `${c.days} days in a year`);
  assert.equal(c.history.length, c.days);
  assert.ok(c.history[0].date > "2025-12-04");
  assert.ok(c.inverted2s10Days >= 0 && c.inverted2s10Days <= c.days);
  assert.equal(parseCurveCsv("<html>blocked</html>"), null);
  assert.equal(curveSpreads([]), null);
});

test("policy-rate parsers: NY Fed range, SNB, Norges Bank, Riksbank, RBA", () => {
  assert.deepEqual(parseNyFed(json("nyfed-effr.json")), { date: "2026-12-03", rate: 3.875, lo: 3.75, hi: 4 });
  assert.deepEqual(parseSnb(text("snb-rates.csv")), { date: "2026-11-27", rate: 0 });
  assert.deepEqual(parseNorges(text("norges-policy.csv")), { date: "2026-12-03", rate: 4.5 });
  assert.deepEqual(parseRiksbank(json("riksbank-latest.json")), { date: "2026-12-04", rate: 2 });
  // The newest row (4 December) has no cash-rate figure yet: the newest row WITH one is used.
  assert.deepEqual(parseRba(text("rba-f1.csv")), { date: "2026-12-03", rate: 4.85 });
  assert.equal(parseNyFed({}), null);
  assert.equal(parseSnb(null), null);
  assert.equal(parseRba("no table"), null);
});

test("sessions: open, closed with the reopening time, own exchange hours", () => {
  // Sunday noon New York: futures reopen at 6 PM the same day.
  assert.deepEqual(sessionState("futures", "ES=F", NOW), { open: false, text: "closed · reopens 6 PM ET", nextOpen: Date.UTC(2026, 11, 6, 23, 0, 0) });
  // Saturday: "Sun 6 PM ET".
  assert.equal(sessionState("futures", "CL=F", NOW - DAY).text, "closed · reopens Sun 6 PM ET");
  // Monday 10:00 New York: futures and currencies open; Tokyo shut until its Tuesday morning (Monday 7 PM New York).
  const mon = Date.UTC(2026, 11, 7, 15, 0, 0);
  assert.equal(sessionState("futures", "ES=F", mon).text, "open");
  assert.equal(sessionState("fx", "EURUSD", mon).text, "open");
  assert.equal(sessionState("futures", "^N225", mon).text, "closed · reopens 7 PM ET");
  // Corn: Monday 10:00 New York is 9:00 Chicago, inside the day session.
  assert.equal(sessionState("futures", "ZC=F", mon).open, true);
  assert.equal(sessionState("crypto", "BTC-USD", NOW).open, true);
});

test("realized volatility: annualised, null when the history is short", () => {
  const flat = Array.from({ length: 30 }, (_, i) => ({ t: i * DAY, c: 100 }));
  assert.equal(realizedVol(flat, 20), 0);
  const zig = Array.from({ length: 61 }, (_, i) => ({ t: i * DAY, c: i % 2 ? 101 : 100 }));
  const v = realizedVol(zig, 60)!;
  assert.ok(Math.abs(v - Math.log(1.01) * Math.sqrt(60 / 59) * Math.sqrt(252)) < 1e-3, String(v));
  assert.equal(realizedVol(flat.slice(0, 10), 20), null);
});

test("meetings: next day from each bank's table, '–' with the reason past it", () => {
  assert.equal(nextMeeting("USD", NOW)?.date, "2026-12-09");
  assert.equal(nextMeeting("EUR", NOW)?.date, "2026-12-17");
  assert.equal(nextMeeting("CHF", NOW)?.date, "2026-12-10");
  assert.equal(nextMeeting("AUD", NOW)?.date, "2026-12-08");
  const cad = nextMeeting("CAD", NOW)!;
  assert.equal(cad.date, null);
  assert.match(cad.note ?? "", /refused/);
  // Norges Bank's calendar as read went to March 2027 only.
  const nok = nextMeeting("NOK", Date.UTC(2027, 5, 1))!;
  assert.equal(nok.date, null);
  assert.match(nok.note ?? "", /went only to 2027-03-18/);
  for (const b of CB_MEETINGS) {
    assert.ok(/^https:\/\//.test(b.source), b.ccy);
    assert.deepEqual([...b.decisions].sort(), b.decisions, `${b.ccy} dates in order`);
    for (const d of b.decisions) assert.ok(!b.through || d <= b.through, `${b.ccy} ${d} within its read`);
  }
});

test("carry: ranked against the dollar; a rate older than the bank's last announcement is flagged, not ranked", () => {
  const rows = carryTable(
    {
      USD: { rate: 3.875, date: "2026-12-10", bank: "Federal Reserve" },
      AUD: { rate: 4.85, date: "2026-12-09", bank: "RBA" },
      CHF: { rate: 0, date: "2026-11-27", bank: "SNB" },
      EUR: { rate: 2, date: "2026-12-04", bank: "ECB" },
    },
    Date.UTC(2026, 11, 11, 17),
  );
  assert.deepEqual(rows.map((r) => [r.ccy, r.rank]), [["AUD", 1], ["EUR", 2], ["CHF", null]]);
  assert.equal(rows[0].vsUsd, 0.975);
  // The SNB announced on 10 December; a figure from 27 November may be out of date.
  assert.match(rows[2].stale ?? "", /2026-12-10/);
  // A dollar rate from before the Fed's 9 December announcement leaves every gap out.
  const old = carryTable({ USD: { rate: 3.875, date: "2026-12-03", bank: "Fed" }, EUR: { rate: 2, date: "2026-12-10", bank: "ECB" } }, Date.UTC(2026, 11, 11, 17));
  assert.equal(old[0].vsUsd, null);
  assert.match(old[0].stale ?? "", /Fed announcement/);
});

test("loaders: one read per feed, kept copies reused, a refusal pauses only that feed", async () => {
  const sql = await memory();
  const routes = (snb: unknown) =>
    fakeFetch([
      [/publicreporting\.cftc\.gov/, text("cftc-tff.json")],
      [/query1\.finance\.yahoo\.com/, text("yahoo-fin-curve.json")],
      [/par-yield-curve-rates-2026/, text("treasury-2026.csv")],
      [/par-yield-curve-rates-2025/, text("treasury-2025.csv")],
      [/markets\.newyorkfed\.org/, text("nyfed-effr.json")],
      [/data\.snb\.ch/, snb],
      [/data\.norges-bank\.no/, text("norges-policy.csv")],
      [/api\.riksbank\.se/, text("riksbank-latest.json")],
      [/www\.rba\.gov\.au/, text("rba-f1.csv")],
    ]);
  const f = routes(status(403));
  const v = await loadMacro({ sql, fetch: f.fetch, now: NOW, commodities: async () => null });
  assert.equal(v.tff.data?.length, 3);
  assert.equal(v.finCurves.data?.ES?.shape, "contango");
  assert.equal(v.treasury.data?.s2s10, 0.22);
  const byCcy = Object.fromEntries(v.rates.map((r) => [r.data?.ccy ?? r.source, r]));
  assert.equal(byCcy.USD.data?.rate, 3.875);
  assert.equal(byCcy.AUD.data?.rate, 4.85);
  assert.equal(byCcy["Swiss National Bank"].data, null);
  assert.match(byCcy["Swiss National Bank"].note ?? "", /turned a request down/);
  // Yahoo asked one request at a time, the CFTC once, each bank once.
  assert.equal(f.calls.filter((c) => /cftc/.test(c.url)).length, 1);
  assert.equal(f.calls.filter((c) => /snb/.test(c.url)).length, 1);
  assert.ok(f.calls.every((c) => !/fred\.stlouisfed|cdn\.cboe\.com|stooq|cmegroup|www\.bls\.gov/.test(c.url)), "no refused host");
  // Ten minutes later: everything from kv, and the paused SNB is not asked again even though it would answer now.
  const g = routes(text("snb-rates.csv"));
  const again = await loadMacro({ sql, fetch: g.fetch, now: NOW + 10 * 60_000, commodities: async () => null });
  assert.equal(g.calls.length, 0);
  assert.equal(again.tff.data?.length, 3);
  // The collector step reports what it holds.
  const line = await collectMacroMarkets(sql, { budgetMs: 10_000, fetch: g.fetch, now: NOW + 20 * 60_000 });
  assert.match(line, /^macro markets \d+ of 8 feeds hold figures/);
});

test("when the Commodities tab's Yahoo read was refused this run, this tab's Yahoo read makes no request", async () => {
  const sql = await memory();
  const f = fakeFetch([]);
  const refused = { source: "Yahoo", data: null, readAt: null, note: "Yahoo turned a request down just now (answer 429), so the site is not asking it again for a day.", off: null };
  const plain = { source: "x", data: null, readAt: null, note: null, off: null };
  await loadMacro({ sql, fetch: f.fetch, now: NOW, commodities: async () => ({ prices: refused, curves: plain, seasons: plain, cot: plain }) as never });
  assert.equal(f.calls.filter((c) => /yahoo/.test(c.url)).length, 0);
});
