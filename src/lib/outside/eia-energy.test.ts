import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEiaRead, eiaEnergyReader, ENV, loadEiaSeries, matchEiaQuestion, parseEiaResponse, resetEiaForTests } from "./eia-energy.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 2, 15);
const FAKE = "test-key-not-real-0001";

const q = (title: string, outcomes: string[] = ["Yes", "No"], rules = ""): OutsideQuestion => ({
  venue: "kalshi",
  title,
  category: "Economics",
  closesAt: null,
  rules,
  outcomes: outcomes.map((label) => ({ label, price: null })),
});

// Shaped like the documented API v2 /data response (response.data rows: period, facet columns, value, units).
const GAS = {
  response: {
    total: 1700,
    dateFormat: "YYYY-MM-DD",
    frequency: "weekly",
    data: [
      { period: "2026-11-24", duoarea: "NUS", "area-name": "U.S.", product: "EPMR", "product-name": "Regular Gasoline", process: "PTE", "process-name": "Retail Sales", series: "EMM_EPMR_PTE_NUS_DPG", "series-description": "U.S. Regular All Formulations Retail Gasoline Prices (Dollars per Gallon)", value: "3.061", units: "$/GAL" },
      { period: "2026-11-30", series: "EMM_EPMR_PTE_NUS_DPG", value: 3.044, units: "$/GAL" },
      { period: "2026-11-17", series: "EMM_EPMR_PTE_NUS_DPG", value: null, units: "$/GAL" },
      { period: "2026-11-10", series: "OTHER", value: "9.99", units: "$/GAL" },
    ],
  },
  request: { command: "/v2/petroleum/pri/gnd/data/" },
  apiVersion: "2.1.0",
};
const WTI = { response: { data: [{ period: "2026-11-28", series: "RWTC", value: 58.41, units: "$/BBL" }, { period: "2026-11-27", series: "RWTC", value: "59.02", units: "$/BBL" }] } };

test("parses rows newest first and drops blanks and other series", () => {
  const pts = parseEiaResponse(GAS, "EMM_EPMR_PTE_NUS_DPG")!;
  assert.deepEqual(pts, [
    { period: "2026-11-30", value: 3.044 },
    { period: "2026-11-24", value: 3.061 },
  ]);
  assert.equal(parseEiaResponse({ response: {} }, "X"), null);
  assert.equal(parseEiaResponse({ error: "API_KEY_INVALID" }, "X"), null);
  assert.equal(parseEiaResponse(null, "X"), null);
  assert.equal(parseEiaResponse({ response: { data: [{ period: "bad", value: 1 }] } }, "X"), null);
});

test("matches gas, diesel, oil and natural gas questions", () => {
  assert.equal(matchEiaQuestion(q("Gas prices on Dec 8?"))?.id, "gas");
  assert.equal(matchEiaQuestion(q("What will gas hit in December?"))?.touch, true);
  assert.equal(matchEiaQuestion(q("US diesel price above $3.80 this week?"))?.id, "diesel");
  assert.equal(matchEiaQuestion(q("WTI crude oil price on Dec 5?"))?.id, "wti");
  assert.equal(matchEiaQuestion(q("Brent crude above $65 on Friday?"))?.id, "brent");
  assert.equal(matchEiaQuestion(q("Natural gas price on Dec 5?"))?.id, "henryhub");
  assert.equal(matchEiaQuestion(q("Gas prices in California on Dec 8?")), null);
  assert.equal(matchEiaQuestion(q("Will ExxonMobil oil company shares rise?")), null);
  assert.equal(matchEiaQuestion(q("US crude oil inventories up this week?")), null);
  assert.equal(matchEiaQuestion(q("Natural gas storage report above 50 Bcf?")), null);
  assert.equal(matchEiaQuestion(q("Will the Fed cut rates?")), null);
  // Must NOT match: the words name a person, a university or a policy, not a price.
  assert.equal(matchEiaQuestion(q("Will Brent Faiyaz release a new album in 2026?")), null);
  assert.equal(matchEiaQuestion(q("Will West Texas A&M win on Saturday?")), null);
  assert.equal(matchEiaQuestion(q("Will New York ban natural gas in new buildings?")), null);
  assert.equal(matchEiaQuestion(q("Will Brent hit #1 on the Billboard Hot 100?")), null);
  assert.equal(matchEiaQuestion(q("WTI price on Dec 5?", ["Yes", "No"], "Settles on the EIA Cushing spot price"))?.settlesOnEia, true);
});

test("builds a context read with the range the latest figure is in", () => {
  const pts = parseEiaResponse(WTI, "RWTC")!;
  const question = q("WTI crude oil price on Dec 5?", ["$57.00-57.99", "$58.00-58.99", "$59.00-59.99"]);
  const read = buildEiaRead(question, matchEiaQuestion(question)!, pts, NOW)!;
  assert.equal(read.id, "eia-wti");
  assert.match(read.value, /\$58\.41 a barrel on 2026-11-28; \$59\.02/);
  assert.match(read.detail, /"\$58\.00-58\.99"/);
  assert.equal(read.chance, undefined);
  assert.ok(!/api\.eia\.gov|api_key/.test(read.url));
  assert.equal(read.asOf, "2026-11-28T12:00:00.000Z");
});

function withFetch(impl: (url: string, init?: RequestInit) => Promise<Response>) {
  const calls: string[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = u instanceof Request ? u.url : String(u);
    calls.push(url);
    return impl(url, init);
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = orig) };
}

test("no key: returns nothing and makes no request", async () => {
  resetEiaForTests();
  delete process.env[ENV];
  const f = withFetch(async () => new Response("{}"));
  try {
    assert.deepEqual(await eiaEnergyReader(q("Gas prices on Dec 8?"), NOW), []);
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
});

test("with a key: one request, cached, key only in the request URL", async () => {
  resetEiaForTests();
  process.env[ENV] = FAKE;
  const f = withFetch(async () => new Response(JSON.stringify(GAS), { status: 200, headers: { "content-type": "application/json" } }));
  try {
    const a = await eiaEnergyReader(q("Gas prices on Dec 8?", ["$3.00-3.049", "$3.05-3.099"]), NOW);
    const b = await eiaEnergyReader(q("Gas prices on Dec 9?"), NOW + 60_000);
    assert.equal(f.calls.length, 1);
    assert.match(f.calls[0], /^https:\/\/api\.eia\.gov\/v2\/petroleum\/pri\/gnd\/data\/\?/);
    assert.match(f.calls[0], /facets%5Bseries%5D%5B%5D=EMM_EPMR_PTE_NUS_DPG/);
    assert.equal(a.length, 1);
    assert.equal(b.length, 1);
    assert.ok(!JSON.stringify(a).includes(FAKE));
    assert.match(a[0].detail, /"\$3\.00-3\.049"/);
  } finally {
    f.restore();
    delete process.env[ENV];
  }
});

test("a 429 stops the host for the life of the process", async () => {
  resetEiaForTests();
  process.env[ENV] = FAKE;
  const f = withFetch(async () => new Response("slow down", { status: 429 }));
  try {
    assert.equal(await loadEiaSeries("wti", NOW), null);
    assert.equal(await loadEiaSeries("brent", NOW), null);
    assert.equal(f.calls.length, 1);
  } finally {
    f.restore();
    delete process.env[ENV];
  }
});

test("questions read at the same moment share one request; a failure is not retried at once", async () => {
  resetEiaForTests();
  process.env[ENV] = FAKE;
  const f = withFetch(async () => new Response(JSON.stringify(WTI), { status: 200 }));
  try {
    const [a, b] = await Promise.all([loadEiaSeries("wti", NOW), loadEiaSeries("wti", NOW)]);
    assert.equal(f.calls.length, 1);
    assert.equal(a?.length, 2);
    assert.equal(b?.length, 2);
  } finally {
    f.restore();
  }
  resetEiaForTests();
  const g = withFetch(async () => new Response("oops", { status: 500 }));
  try {
    assert.equal(await loadEiaSeries("wti", NOW), null);
    assert.equal(await loadEiaSeries("wti", NOW + 60_000), null);
    assert.equal(g.calls.length, 1);
  } finally {
    g.restore();
    delete process.env[ENV];
  }
});

test("the key never reaches the shared fetch memo: the request is a Request object, not a URL string", async () => {
  resetEiaForTests();
  process.env[ENV] = FAKE;
  const seen: unknown[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: unknown) => {
    seen.push(u);
    return new Response(JSON.stringify(WTI), { status: 200 });
  }) as typeof fetch;
  try {
    await loadEiaSeries("wti", NOW);
    assert.equal(seen.length, 1);
    assert.ok(seen[0] instanceof Request);
  } finally {
    globalThis.fetch = orig;
    delete process.env[ENV];
  }
});

test("a thrown fetch gives nothing", async () => {
  resetEiaForTests();
  process.env[ENV] = FAKE;
  const f = withFetch(async () => {
    throw new Error("network");
  });
  try {
    assert.deepEqual(await eiaEnergyReader(q("WTI crude oil price on Dec 5?"), NOW), []);
  } finally {
    f.restore();
    delete process.env[ENV];
  }
});
