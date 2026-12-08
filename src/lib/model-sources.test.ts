// Model sources (2026-12-07): the World Bank and Our World in Data parsers on real answers saved as fixtures, the
// point-in-time cut-offs, the yearly signals, the evaluator, the generated results against the register, and the
// catalogue against the owner's list and the refused hosts. No network.
//
//   node --experimental-strip-types --test src/lib/model-sources.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fetchWorldBankHistory, parseWorldBankHistory } from "./outside/world-data.ts";
import { fetchOwidWorld, OwidRefused, parseOwidWorld } from "./outside/owid.ts";
import { FEATURES, SOURCES, growthGapSignal, inflationGapSignal, latestUsableYear, sessionOnOrAfter, supplySignal, yearReturn, yearlyUsableFrom } from "./model-features.ts";
import { evaluator, localEvaluator, tStat, yearlyVerdict } from "./model-sources-eval.ts";
import { modelSourcesResults } from "./model-sources-results.ts";
import { feedMaxAgeHours } from "./source-watch.ts";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const FIX = at("./__fixtures__/model-sources/");
const register = (JSON.parse(readFileSync(at("../../research/register.json"), "utf8")) as { entries: Array<{ id: string }> }).entries;

test("World Bank history: every country and year from the real answer, with its update date", () => {
  const g = parseWorldBankHistory(JSON.parse(readFileSync(`${FIX}wb-NY.GDP.MKTP.KD.ZG.json`, "utf8")))!;
  assert.ok(g);
  assert.match(g.updated ?? "", /^\d{4}-\d{2}-\d{2}$/);
  for (const c of ["US", "EMU", "GB", "JP", "AU", "NZ", "CA", "CH"]) assert.ok(Object.keys(g.byCountry[c] ?? {}).length >= 18, `${c} has years`);
  assert.ok(g.byCountry.US[2020] < 0, "US GDP fell in 2020");
  assert.ok(g.byCountry.US[2021] > 4, "and rebounded in 2021");
  const i = parseWorldBankHistory(JSON.parse(readFileSync(`${FIX}wb-FP.CPI.TOTL.ZG.json`, "utf8")))!;
  assert.ok(i.byCountry.US[2022] > 7, "US inflation 2022 was about 8%");
  assert.equal(parseWorldBankHistory({ message: "bad" }), null);
  assert.deepEqual(parseWorldBankHistory([{}, [{ country: { id: "US" }, date: "2020", value: null }]])?.byCountry, {});
});

test("Our World in Data: the World row by year from the real CSVs; other shapes are null", () => {
  const oil = parseOwidWorld(readFileSync(`${FIX}owid-oil-production.csv`, "utf8"), "oil")!;
  assert.equal(oil.lastYear, 2025);
  assert.equal(oil.byYear[2025], 54673.586);
  assert.ok(oil.byYear[1965] > 0 && oil.byYear[2020] < oil.byYear[2019], "2020 production fell");
  const gas = parseOwidWorld(readFileSync(`${FIX}owid-gas-production.csv`, "utf8"), "gas")!;
  assert.equal(gas.byYear[2025], 41964.707);
  assert.equal(parseOwidWorld("entity,code,year,coal_production_twh\nWorld,OWID_WRL,2025,1", "oil"), null);
  assert.equal(parseOwidWorld("", "gas"), null);
});

test("point-in-time: a year's figure is usable only from 1 July of the next year", () => {
  assert.equal(yearlyUsableFrom(2024), "2025-07-01");
  assert.equal(latestUsableYear("2026-06-30"), 2024);
  assert.equal(latestUsableYear("2026-07-01"), 2025);
  assert.equal(latestUsableYear("2026-12-07"), 2025);
  // A figure for the very year being decided (or one published later) is never read.
  const g = { US: { 2024: 2, 2025: 9 }, GB: { 2024: 3, 2025: 0 } };
  assert.equal(growthGapSignal(g, "GB", "2025-07-01"), 1, "uses 2024 (GB 3 > US 2), not 2025");
  assert.equal(growthGapSignal(g, "GB", "2025-06-30"), null, "2023 missing: no signal rather than a later year");
  assert.equal(inflationGapSignal({ US: { 2024: 3 }, JP: { 2024: 2 } }, "JP", "2025-08-01"), 1);
  assert.equal(inflationGapSignal({ US: { 2024: 3 }, JP: { 2024: 4 } }, "JP", "2025-08-01"), -1);
});

test("supply signal: latest growth against the five years before; later years ignored", () => {
  const byYear: Record<number, number> = { 2018: 100, 2019: 102, 2020: 104, 2021: 106, 2022: 108, 2023: 110, 2024: 110.5, 2025: 200 };
  assert.equal(supplySignal(byYear, "2025-07-01"), 1, "2024 grew 0.45% against ~2% a year: favour the commodity");
  assert.equal(supplySignal({ ...byYear, 2024: 120 }, "2025-07-01"), -1);
  assert.equal(supplySignal(byYear, "2019-07-01"), null, "too few earlier years");
});

test("yearly returns: 1 July to 1 July, inverted for dollar-first quotes, last close only 200+ sessions later", () => {
  const days: string[] = [];
  const close: number[] = [];
  for (let k = 0; k < 600; k++) {
    const d = new Date(Date.UTC(2020, 6, 1) + k * 86400000).toISOString().slice(0, 10);
    days.push(d);
    close.push(100 + k * 0.1);
  }
  const c = { days, close };
  assert.equal(sessionOnOrAfter(c, "2020-07-01"), 0);
  const r = yearReturn(c, 2020)!;
  assert.equal(r.from, "2020-07-01");
  assert.equal(r.to, "2021-07-01");
  assert.ok(Math.abs(r.r - (136.5 / 100 - 1)) < 1e-9);
  const inv = yearReturn(c, 2020, false)!;
  assert.ok(Math.abs(inv.r - (100 / 136.5 - 1)) < 1e-9);
  assert.equal(yearReturn(c, 2021)!.to, days[599], "past the cache: the last close, 234 sessions on");
  assert.equal(yearReturn({ days: days.slice(0, 500), close: close.slice(0, 500) }, 2021), null, "under 200 sessions: no return");
});

test("evaluator: mean per period, plain and Newey-West t, halves, and the registered yearly bar", () => {
  assert.equal(tStat([1, 2]), null);
  assert.ok(Math.abs(tStat([1, 2, 3])! - 2 / Math.sqrt(1 / 3)) < 1e-9);
  assert.ok(tStat([1, 2, 3, 4, 5, 6], 2)! > 0);
  const s = localEvaluator.periodStats([
    { period: "2001", value: 0.1 },
    { period: "2001", value: 0.3 },
    { period: "2002", value: 0.1 },
    { period: "2003", value: -0.1 },
    { period: "2004", value: 0.3 },
  ]);
  assert.equal(s.periods, 4);
  assert.ok(Math.abs(s.mean! - 0.125) < 1e-12);
  assert.deepEqual(s.halves.map((h) => h.from), ["2001", "2003"]);
  assert.equal(yearlyVerdict({ ...s, periods: 11 }), "too few to tell");
  assert.equal(yearlyVerdict({ periods: 15, mean: 0.05, t: 2.6, halves: [{ from: "a", mean: 0.01 }, { from: "b", mean: 0.02 }] }), "passed");
  assert.equal(yearlyVerdict({ periods: 15, mean: 0.05, t: 2.6, halves: [{ from: "a", mean: -0.01 }, { from: "b", mean: 0.1 }] }), "did not pass");
  assert.equal(yearlyVerdict({ periods: 15, mean: 0.05, t: 2.4, halves: [{ from: "a", mean: 0.01 }, { from: "b", mean: 0.02 }] }), "did not pass");
  assert.equal(evaluator, localEvaluator, "swap point for model-eval.ts");
});

test("the generated results follow the registered rule and the register entries they were run under", () => {
  for (const t of [modelSourcesResults.worldBankFx, modelSourcesResults.owidCommodities]) {
    const entry = register.find((e) => e.id === t.registerId);
    assert.ok(entry, `${t.registerId} is registered`);
    assert.equal(t.entrySha256, createHash("sha256").update(JSON.stringify(entry)).digest("hex"), `${t.registerId} changed after it was scored`);
    for (const f of t.features) {
      const v = yearlyVerdict({ periods: f.periods, mean: f.mean, t: f.t, halves: [{ from: f.halves[0].from, mean: f.halves[0].mean }, { from: f.halves[1].from, mean: f.halves[1].mean }] });
      assert.equal(f.verdict, v, `${f.key}'s verdict follows its numbers`);
      assert.ok(f.periods >= 12, `${f.key} has its years`);
    }
  }
  assert.equal(modelSourcesResults.cost, 0.005);
});

test("the catalogue: every source on the owner's list, refused hosts never read, every tested feature registered", () => {
  assert.equal(SOURCES.length, 14);
  for (const name of ["FRED", "SEC EDGAR", "Yahoo", "Stooq", "Alpha Vantage", "World Bank", "IMF", "Dukascopy", "Census", "Comtrade", "Our World in Data", "Google Trends", "Pew", "Statista"]) assert.ok(SOURCES.some((s) => s.name.includes(name)), name);
  for (const id of ["stooq", "google-trends", "imf"]) assert.equal(SOURCES.find((s) => s.id === id)?.status, "refused");
  for (const id of ["alpha-vantage", "comtrade", "pew", "statista"]) assert.equal(SOURCES.find((s) => s.id === id)?.status, "owner decision");
  assert.equal(SOURCES.find((s) => s.id === "census")?.status, "read", "read keyless from www.census.gov since 2026-12-08");
  const refusedHosts = ["stooq", "gdelt", "wikimedia", "www.imf.org", "www.bls.gov", "sec.gov/"];
  for (const s of SOURCES) if (s.host) for (const h of refusedHosts) assert.ok(!s.host.includes(h), `${s.id} names refused host ${h}`);
  const ids = new Set(register.map((e) => e.id));
  for (const f of FEATURES) {
    if (f.registerId) assert.ok(ids.has(f.registerId), `${f.id}: ${f.registerId} not registered`);
    assert.ok(SOURCES.some((s) => s.id === f.source), `${f.id} names a listed source`);
    assert.ok(f.feeds.length > 0);
  }
  for (const k of ["feed:model-worldbank", "feed:model-owid", "feed:sec-history"]) assert.ok(feedMaxAgeHours(k) != null, `${k} has a max age`);
});

test("readers: Our World in Data stops on a refusal and is silent on a failure; World Bank is silent", async () => {
  const answer = (status: number, body = "") => (async () => new Response(body, { status })) as unknown as typeof fetch;
  await assert.rejects(fetchOwidWorld("oil", answer(429)), OwidRefused);
  await assert.rejects(fetchOwidWorld("oil", answer(403)), OwidRefused);
  assert.equal(await fetchOwidWorld("oil", answer(500)), null);
  assert.equal(await fetchOwidWorld("oil", (async () => { throw new Error("offline"); }) as unknown as typeof fetch), null);
  const csv = readFileSync(`${FIX}owid-gas-production.csv`, "utf8");
  assert.equal((await fetchOwidWorld("gas", answer(200, csv)))?.lastYear, 2025);
  assert.equal(await fetchWorldBankHistory("NY.GDP.MKTP.KD.ZG", 2000, 2025, answer(503)), null);
  assert.equal(await fetchWorldBankHistory("NY.GDP.MKTP.KD.ZG", 2000, 2025, answer(200, "not json")), null);
});
