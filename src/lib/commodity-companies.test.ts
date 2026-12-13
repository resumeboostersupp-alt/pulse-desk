import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMMODITY_COMPANIES, BENCHMARK_FUNDS } from "./commodity-companies-data.ts";
import {
  BASKET_MIN, EVENT_GAP_DAYS, MARKET_SYMBOL, PURITY_WEIGHT, REGISTER_PRODUCERS, TEST_COST,
  basketOf, eventOutcome, exposuresOf, fillEvent, hurtOutcome, pairedMoves, panelSymbols, producerEvents, producerTally, rankScore, sensRow, sensSentence, sensitivity, symbolsToRead,
  type ClosePanel, type DayClose, type ProducerEvent,
} from "./commodity-companies.ts";
import { COMMODITIES } from "./outside/commodities.ts";
import { IMPORTANCE } from "./strategic-importance.ts";
import { cheapUniverse } from "./cheap-universe-data.ts";
import { companiesJson } from "../../scripts/write-commodity-companies.mjs";
import type { Level } from "./shortages.ts";

const day = (i: number) => new Date(Date.UTC(2026, 0, 5) + i * 86400_000).toISOString().slice(0, 10);

test("the JSON file is the source list, written by its script", () => {
  const onDisk = readFileSync(new URL("../../data/commodity-companies.json", import.meta.url), "utf8");
  assert.equal(onDisk, companiesJson(), "run: node --experimental-strip-types scripts/write-commodity-companies.mjs");
});

test("every company is in the site's stock list, every fund is flagged and named, and nothing claims a checked filing", () => {
  const listed = new Set(cheapUniverse.markets.map((m) => m.s.toUpperCase()));
  const futures = new Set(COMMODITIES.map((c) => c.id));
  const ids = new Set<string>();
  for (const g of COMMODITY_COMPANIES) {
    assert.ok(!ids.has(g.id), `group ${g.id} twice`);
    ids.add(g.id);
    assert.ok(BENCHMARK_FUNDS[g.benchmark], `${g.id}: comparison fund ${g.benchmark} has no name`);
    for (const r of g.rows) assert.ok(futures.has(r) || r === "FERT" || (r.startsWith("mineral:") && r.slice(8) in IMPORTANCE), `${g.id}: row ${r} is not a shortage row`);
    const seen = new Set<string>();
    for (const l of g.links) {
      assert.ok(!seen.has(l.ticker), `${g.id}: ${l.ticker} twice`);
      seen.add(l.ticker);
      assert.ok(l.basis.length >= 8 && l.basis.length <= 140, `${g.id} ${l.ticker}: basis length`);
      assert.doesNotMatch(l.basis, /will benefit|stands to|should rise|buy\b/i);
      assert.equal(l.filing, null, "no link is typed in as filing-checked: only the deployed reader may set it");
      assert.equal(l.sic, null);
      assert.equal(l.revenueShare, null);
      if (l.role === "fund") {
        assert.ok(l.fundOf && l.name, `${g.id} ${l.ticker}: a fund says what it holds and its name`);
      } else {
        assert.equal(l.fundOf, undefined);
        assert.ok(listed.has(l.ticker), `${g.id}: ${l.ticker} is not in the site's stock list`);
      }
    }
  }
  assert.ok(COMMODITY_COMPANIES.reduce((s, g) => s + g.links.length, 0) >= 250);
});

test("symbols to read: every share, series, comparison fund and the market, once", () => {
  const syms = symbolsToRead();
  assert.equal(new Set(syms).size, syms.length);
  for (const s of ["SPY", "CL=F", "XLE", "XOM", "USO", "URNM", "MOS"]) assert.ok(syms.includes(s), s);
  assert.ok(syms.length <= 300, `${syms.length} symbols: fifteen requests of twenty at most`);
  const panel = panelSymbols();
  assert.ok(panel.includes(MARKET_SYMBOL) && panel.includes("XME") && panel.includes("FCX") && panel.includes("DAL"));
  assert.ok(!panel.includes("SBUX"), "coffee has no producers' basket, so its buyers are not kept for the test");
});

test("sensitivity: slope, correlation and the market-free correlation on made-up series", () => {
  // The series moves by a fixed pattern; the share moves 0.5 times the series plus the market; the market is separate.
  const series: DayClose[] = [], share: DayClose[] = [], market: DayClose[] = [];
  let s = 100, a = 50, m = 400;
  for (let i = 0; i < 300; i++) {
    const rs = 0.01 * Math.sin(i * 1.7), rm = 0.008 * Math.cos(i * 0.9);
    s *= Math.exp(rs); m *= Math.exp(rm); a *= Math.exp(0.5 * rs + rm);
    series.push({ d: day(i), c: s }); market.push({ d: day(i), c: m }); share.push({ d: day(i), c: a });
  }
  const moves = pairedMoves(share, series, market);
  assert.equal(moves.days.length, 299);
  const long = sensitivity(moves, 250)!;
  assert.equal(long.n, 250);
  assert.ok(Math.abs(long.beta - 0.5) < 0.08, `slope ${long.beta}`);
  assert.ok(long.corr > 0.3 && long.corr < 0.9);
  assert.ok(long.partial != null && long.partial > 0.99, `with the market taken out the link is exact: ${long.partial}`);
  assert.equal(long.to, day(299));
  assert.equal(sensitivity(moves, 60)!.n, 60);
  // Too few pairs: no figure.
  assert.equal(sensitivity(pairedMoves(share.slice(0, 100), series, market), 250), null);
  assert.equal(sensitivity(pairedMoves(share.slice(0, 30), series, market), 60), null);
  // A missing session in the series drops the moves on both sides of it.
  const gappy = series.filter((_, i) => i !== 150);
  assert.equal(pairedMoves(share, gappy, market).days.length, 297);
  const row = sensRow(share, series, market);
  assert.ok(row.long && row.short && row.lastDay === day(299));
  assert.deepEqual(sensRow(undefined, series, market), { long: null, short: null, last: null, lastDay: null });
});

test("rank and sentence: purity times how closely the shares have moved, past tense only", () => {
  const s = (corr: number) => ({ long: { beta: corr, se: 0.05, corr, partial: corr, n: 250, from: "2025-12-12", to: "2026-12-11" }, short: null, last: 1, lastDay: "2026-12-11" });
  assert.equal(rankScore({ role: "producer", purity: "pure" }, s(0.6)), 0.6);
  assert.equal(rankScore({ role: "producer", purity: "diversified" }, s(0.6)), Math.round(PURITY_WEIGHT.diversified * 0.6 * 1000) / 1000);
  assert.equal(rankScore({ role: "producer", purity: "pure" }, s(-0.3)), 0);
  assert.equal(rankScore({ role: "hurt", purity: "mostly" }, s(-0.3)), 0.21);
  assert.ok(rankScore({ role: "producer", purity: "pure" }, null) < 0, "no figure ranks below every measured company");
  const line = sensSentence("WTI crude front-month future", s(0.6).long, "producer");
  assert.match(line, /moved \+0\.60% on average/);
  assert.match(line, /over 250 sessions from 2025-12-12 to 2026-12-11/);
  assert.doesNotMatch(line, /will|benefit|should|expect/i);
  assert.match(sensSentence("x", s(0.4).long, "hurt"), /have not moved against it/);
  assert.match(sensSentence("x", null, "producer"), /Too few shared sessions/);
});

test("exposures of a ticker: each commodity it is listed under, with role and purity", () => {
  const fcx = exposuresOf("fcx");
  assert.deepEqual(fcx.map((e) => [e.group, e.role, e.purity]), [["copper", "producer", "mostly"]]);
  assert.ok(exposuresOf("DAL").every((e) => e.role === "hurt"));
  assert.equal(exposuresOf("AAPL").length, 0);
});

const lv = (o: Record<string, Level | null>) => new Map(Object.entries(o));

test("producer events: a crossing to Tight after a recorded day below it, once per 90 days, never on the first day", () => {
  assert.equal(REGISTER_PRODUCERS, "2026-12-12-shortage-producers-forward");
  const below = lv({ CL: "Tightening", BZ: "Normal", HG: "Normal", KC: "Normal" });
  const tight = lv({ CL: "Tight", BZ: "Normal", HG: "Normal", KC: "Shortage signals" });
  assert.deepEqual(producerEvents(null, { day: "2026-12-14", levels: tight }, []), [], "no earlier day: no event");
  const ev = producerEvents({ day: "2026-12-14", levels: below }, { day: "2026-12-15", levels: tight }, []);
  assert.deepEqual(ev.map((e) => e.group), ["crude"], "coffee has no basket of three producers; copper did not cross");
  assert.equal(ev[0].benchmark, "XLE");
  assert.ok(ev[0].basket.includes("FANG") && !ev[0].basket.includes("XOM") && !ev[0].basket.includes("USO"), "pure and mostly producers only, no funds");
  assert.ok(ev[0].basket.length >= BASKET_MIN && ev[0].hurt.includes("DAL"));
  // Already tight the day before: not a crossing.
  assert.deepEqual(producerEvents({ day: "2026-12-15", levels: tight }, { day: "2026-12-16", levels: tight }, ev), []);
  // A second crossing inside the gap is skipped; after it, counted.
  assert.equal(EVENT_GAP_DAYS, 90);
  assert.deepEqual(producerEvents({ day: "2027-01-20", levels: below }, { day: "2027-01-21", levels: tight }, ev), []);
  assert.equal(producerEvents({ day: "2027-03-22", levels: below }, { day: "2027-03-23", levels: tight }, ev).length, 1);
  // A group with no level the day before is not known to have been below.
  assert.deepEqual(producerEvents({ day: "2026-12-14", levels: lv({ HG: "Normal" }) }, { day: "2026-12-15", levels: tight }, []), []);
});

test("an event's entry and exits are filled once from the kept closes, and the outcome is basket less fund less costs", () => {
  const e0: ProducerEvent = { group: "x", day: day(0), basket: ["A", "B", "C", "D"], benchmark: "F", hurt: ["H"], entryDay: null, entry: null, exits: {} };
  const days = Array.from({ length: 70 }, (_, i) => day(i));
  const flat = (v: number) => days.map(() => v);
  const panel: ClosePanel = { days, by: { A: flat(10), B: flat(20), C: flat(30), D: days.map(() => null), F: flat(100), H: flat(5), [MARKET_SYMBOL]: flat(400) } };
  panel.by.A[21] = 11; panel.by.B[21] = 22; panel.by.C[21] = 33; panel.by.F[21] = 104; panel.by.H[21] = 4.5; panel.by[MARKET_SYMBOL][21] = 404;
  // Only the first 15 sessions are kept so far: the entry is written, no exit yet.
  const early = fillEvent(e0, { days: days.slice(0, 15), by: Object.fromEntries(Object.entries(panel.by).map(([k, v]) => [k, v.slice(0, 15)])) });
  assert.equal(early.entryDay, day(1));
  assert.deepEqual(Object.keys(early.entry!).sort(), ["A", "B", "C", "F", "H", MARKET_SYMBOL].sort(), "D has no close and is left out");
  assert.equal(eventOutcome(early, 20), null);
  const full = fillEvent(early, panel);
  assert.equal(full.exits["20"]!.day, day(21));
  assert.equal(full.exits["60"]!.day, day(61));
  const o = eventOutcome(full, 20)!;
  assert.ok(Math.abs(o.basket - 0.1) < 1e-9 && Math.abs(o.benchmark - 0.04) < 1e-9);
  assert.ok(Math.abs(o.excess - (0.1 - 0.04 - TEST_COST)) < 1e-9);
  assert.equal(o.members, 3);
  const h = hurtOutcome(full, 20)!;
  assert.ok(Math.abs(h.excess - (-0.1 - 0.01)) < 1e-9);
  // A later panel with different closes never rewrites what was written.
  const later = fillEvent(full, { days, by: { ...panel.by, A: flat(99) } });
  assert.deepEqual(later, full);
  // Fewer than three members with a close: no entry.
  assert.equal(fillEvent(e0, { days, by: { A: flat(1), B: flat(1), F: flat(1) } }).entryDay, null);
});

test("the tally: too few until 20 events over 8 months, then mean, t and both halves decide", () => {
  const mk = (i: number, excess: number): ProducerEvent => {
    const d = new Date(Date.UTC(2027, 0, 4) + i * 15 * 86400_000).toISOString().slice(0, 10);
    const up = 1 + excess + TEST_COST;
    return { group: `g${i % 5}`, day: d, basket: ["A", "B", "C"], benchmark: "F", hurt: [], entryDay: d, entry: { A: 1, B: 1, C: 1, F: 1 }, exits: { "20": { day: d, closes: { A: up, B: up, C: up, F: 1 } } } };
  };
  assert.equal(producerTally(Array.from({ length: 10 }, (_, i) => mk(i, 0.02)), 20).verdict, "too few to tell");
  const good = producerTally(Array.from({ length: 24 }, (_, i) => mk(i, 0.02 + (i % 3) * 0.005)), 20);
  assert.equal(good.events, 24);
  assert.ok(good.months >= 8 && good.t != null && good.t > 2);
  assert.equal(good.verdict, "passed");
  assert.equal(producerTally(Array.from({ length: 24 }, (_, i) => mk(i, i % 2 ? 0.05 : -0.05)), 20).verdict, "did not pass");
  assert.equal(producerTally(Array.from({ length: 24 }, (_, i) => mk(i, 0.02)), 60).verdict, "too few to tell", "no 60-session exits yet");
  assert.ok(basketOf(COMMODITY_COMPANIES.find((g) => g.id === "gold")!).length >= BASKET_MIN);
});
