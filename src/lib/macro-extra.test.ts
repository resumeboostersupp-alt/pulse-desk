import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fenced,
  fetchBlsBatch,
  fetchClaims,
  fetchEiaStocks,
  FRESH_MS,
  loadCryptoMood,
  loadMacroExtra,
  loadMacroExtraPage,
  collectMacroExtra,
  memoryStore,
  parseEiaStocks,
  PAUSE_MS,
  pauseKey,
  resetMacroExtraForTests,
  RETRY_MS,
  storeKey,
  triedKey,
  type MacroExtra,
  type MacroExtraDeps,
} from "./macro-extra.server.ts";
import type { Auction } from "./outside/treasury-auctions.ts";
import { SERIES_IDS } from "./outside/bls.ts";
import { V1 as BLS_V1, V2 as BLS_V2 } from "./outside/bls-keyed.ts";

const NOW = Date.UTC(2026, 11, 2, 15);
const HOUR = 3600 * 1000;
const SECTIONS: Array<keyof MacroExtra> = ["nowcast", "bls", "claims", "yields", "banks", "boe", "mortgage", "gas", "tsa", "fomc", "eia", "stocks", "auctions", "releases"];
const BLS_IDS = [SERIES_IDS.cpiNsa, SERIES_IDS.coreNsa, SERIES_IDS.unemployment, SERIES_IDS.payrolls];

/** Monthly index points, newest first, the way the BLS parser returns them: 14 months so a year-over-year change exists. */
const blsPoints = () => Array.from({ length: 14 }, (_, i) => ({ year: i < 10 ? 2026 : 2025, month: (9 - i + 12) % 12, value: 300 - i, preliminary: false }));
/** A swap curve dated a week ago with a flat 3.6% over 24 months. */
const curve = () => ({ date: "2026-11-25", points: Array.from({ length: 24 }, (_, i) => ({ months: i + 1, rate: 3.6 })) });
const auction = (over: Partial<Auction>): Auction => ({
  kind: "note", term: "10-Year", remaining: null, flavour: null, reopening: false, auctionDate: "2026-11-12", issueDate: null, announcedDate: null, closes: "01:00 PM",
  rateKind: "yield", rate: 4.3, investmentRate: null, bidToCover: 2.5, offered: 42e9, accepted: 42e9, indirectShare: 70, dealerShare: 10, directShare: 20, hasResult: true, ...over,
});

function fakeDeps(calls: Record<string, number> = {}, store = memoryStore()): MacroExtraDeps & { store: ReturnType<typeof memoryStore> } {
  const hit = (name: string) => {
    calls[name] = (calls[name] ?? 0) + 1;
  };
  return {
    timeoutMs: 40,
    store,
    nowcast: async (measure) => (hit("nowcast"), { measure, asOf: "2026-12-01", targets: [{ year: 2026, month: 10, latest: { cpi: 0.21, coreCpi: 0.25 }, errors: {} }] }),
    bls: async (ids) => (hit("bls"), { status: 200, limit: false, series: Object.fromEntries(ids.map((id) => [id, blsPoints()])) }),
    claims: async () => (hit("claims"), { status: 200, weeks: [{ weekEnded: "2026-11-14", sa: 221000, sa4: 223500, nsa: 230000, factor: 96 }, { weekEnded: "2026-11-21", sa: 218000, sa4: 222000, nsa: 250000, factor: 115 }, { weekEnded: "2026-11-28", sa: null, sa4: null, nsa: null, factor: 104 }] }),
    yields: async () => (hit("yields"), Array.from({ length: 12 }, (_, i) => ({ date: `2026-11-${String(16 + i).padStart(2, "0")}`, values: { "2": 3.5 + i / 100, "5": 3.7, "10": 4.1, "30": 4.7 } }))),
    bank: async () => (hit("bank"), { policy: [{ date: "2026-06-01", value: 4 }, { date: "2026-09-01", value: 3.75 }, { date: "2026-12-01", value: 3.75 }], overnight: [{ date: "2026-12-01", value: 3.72 }] }),
    curve: async () => (hit("curve"), curve()),
    pmms: async () => (hit("pmms"), Array.from({ length: 12 }, (_, i) => ({ date: `2026-09-${String(3 + i).padStart(2, "0")}`, rate30: 6 + i / 100 }))),
    aaa: async () => (hit("aaa"), { current: 3.05, yesterday: 3.06, weekAgo: 3.1, monthAgo: 3.2, yearAgo: 3.0, asOf: "2026-12-02" }),
    tsa: async () => (hit("tsa"), [{ date: "2025-12-01", count: 2500000 }, ...Array.from({ length: 9 }, (_, i) => ({ date: `2026-11-${String(22 + i).padStart(2, "0")}`, count: 2400000 + i }))]),
    fomc: () => (hit("fomc"), { start: "2026-12-08", decision: "2026-12-09", statementAt: "2026-12-09T19:00:00.000Z", projections: true }),
    eia: async () => (hit("eia"), [{ period: "2026-11-30", value: 3.01 }, { period: "2026-11-23", value: 3.04 }]),
    stocks: async () => (hit("stocks"), { status: 200, series: { crude: [{ period: "2026-11-27", value: 430000 }, { period: "2026-11-20", value: 431500 }], gasoline: [{ period: "2026-11-27", value: 210000 }], distillate: [] } }),
    auctions: async () => (hit("auctions"), { status: 200, rows: [auction({}), auction({ kind: "bill", term: "13-Week", rateKind: "discount", rate: 3.9, auctionDate: "2026-11-30" }), auction({ auctionDate: "2026-12-09", hasResult: false, rate: null, rateKind: null, bidToCover: null, accepted: null })] }),
    schedule: async (q) => (hit("schedule"), /PCE/.test(q.title) && /November/.test(q.title) ? [{ id: "release-calendar", source: "Bureau of Economic Analysis (release schedule)", url: "https://www.bea.gov/news/schedule", label: "x", value: "Wednesday, December 23, 2026 at 8:30 a.m. Eastern", detail: "", asOf: "" }] : []),
    keySet: (env) => env === "EIA_API_KEY",
  };
}

test("every section is present when every reader answers, and each is kept in kv under macro-extra:", async () => {
  resetMacroExtraForTests();
  const deps = fakeDeps();
  const data = await loadMacroExtra(NOW, deps);
  for (const key of SECTIONS) assert.notEqual(data[key], null, `${key} should be present`);
  assert.equal(data.nowcast!.rows.length, 2, "one target month for each of the two measures");
  assert.equal(data.bls!.length, 4);
  assert.ok(data.bls!.every((line) => line.summary && line.summary.value.length > 0));
  assert.deepEqual(data.claims!.weeks.map((w) => w.weekEnded), ["2026-11-21", "2026-11-14"], "newest first, and the week with no figure yet is left out");
  assert.equal(data.yields!.date, "2026-11-27");
  assert.equal(data.yields!.weekAgoDate, "2026-11-20");
  assert.deepEqual(data.yields!.rows.find((r) => r.tenor === "2"), { tenor: "2", now: 3.61, weekAgo: 3.54 });
  assert.deepEqual(data.banks!.map((b) => b.bank), ["boc", "ecb", "boe"]);
  assert.deepEqual(data.banks![0].changed, { date: "2026-09-01", from: 4, to: 3.75 });
  assert.ok(data.boe!.decision > "2026-12-02" && Math.abs(data.boe!.rate - 3.6) < 1e-9);
  assert.equal(data.mortgage!.length, 8);
  assert.equal(data.mortgage![0].date, "2026-09-14", "newest first");
  assert.equal(data.gas!.current, 3.05);
  assert.equal(data.tsa!.length, 7);
  assert.equal(data.tsa![0].yearAgo, 2500000, "364 days earlier is 2025-12-01");
  assert.equal(data.eia!.length, 5);
  assert.deepEqual(data.stocks!.lines.map((l) => [l.id, l.latest?.value ?? null, l.prior?.value ?? null]), [["crude", 430000, 431500], ["gasoline", 210000, null], ["distillate", null, null]]);
  assert.equal(data.auctions!.notes.length, 1);
  assert.equal(data.auctions!.bills.length, 1);
  assert.deepEqual(data.auctions!.upcoming.map((a) => a.auctionDate), ["2026-12-09"]);
  assert.deepEqual(data.releases!.map((r) => [r.id, r.period, r.at]), [["pce", "November 2026", "2026-12-23T13:30:00.000Z"]]);
  assert.deepEqual(data.claimsRelease, { weekEnded: "2026-11-28", at: "2026-12-03T13:30:00.000Z" });
  assert.ok(data.blsScheduleNote.length > 20);
  assert.deepEqual(data.keys.eia, { env: "EIA_API_KEY", also: ["EIA_API_Key"], set: true });
  assert.equal(data.keys.bls.env, "BLS_API_KEY");
  assert.equal(data.keys.bls.set, false);
  for (const key of SECTIONS.filter((k) => k !== "fomc") as Array<keyof MacroExtra["meta"]>) {
    assert.equal(data.meta[key].state, "fresh", key);
    assert.equal(data.meta[key].readAt, new Date(NOW).toISOString(), key);
    assert.ok(deps.store.data.has(storeKey(key)), `${key} kept in kv`);
  }
  assert.ok([...deps.store.data.keys()].every((k) => k.startsWith("macro-extra:")), "nothing outside macro-extra: is written");
  const json = JSON.stringify(data);
  assert.ok(!/NaN|undefined|Invalid Date/.test(json));
});

test("the Bureau of Labor Statistics is asked once, for all four series together", async () => {
  resetMacroExtraForTests();
  const asked: string[][] = [];
  const deps = { ...fakeDeps(), bls: async (ids: string[]) => (asked.push(ids), { status: 200, limit: false, series: Object.fromEntries(ids.map((id) => [id, blsPoints()])) }) };
  await loadMacroExtra(NOW, deps);
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0], BLS_IDS);
});

test("a failed read shows the kept figures with the time they were read; nothing kept gives none", async () => {
  resetMacroExtraForTests();
  const store = memoryStore();
  await loadMacroExtra(NOW, fakeDeps({}, store));
  resetMacroExtraForTests();
  const later = NOW + 7 * HOUR; // past every section's refresh time
  const down = async () => { throw new Error("down"); };
  const data = await loadMacroExtra(later, { ...fakeDeps({}, store), bls: down, claims: async () => ({ status: 500, weeks: [] }) });
  assert.equal(data.bls!.length, 4, "the kept BLS figures are shown");
  assert.equal(data.meta.bls.state, "stored");
  assert.equal(data.meta.bls.readAt, new Date(NOW).toISOString());
  assert.equal(data.claims!.weeks[0].weekEnded, "2026-11-21");
  assert.equal(data.meta.claims.state, "stored");
  assert.equal(data.meta.gas.state, "fresh");
  assert.equal(data.meta.gas.readAt, new Date(later).toISOString());

  resetMacroExtraForTests();
  const empty = await loadMacroExtra(NOW, { ...fakeDeps({}, memoryStore()), bls: down });
  assert.equal(empty.bls, null);
  assert.deepEqual(empty.meta.bls, { state: "none", readAt: null, pausedUntil: null, pauseWhy: null, everyMs: 6 * HOUR }, "fresh1: everyMs is the section's own refresh time, for the shared as-of line");
});

test("a kept answer inside its refresh time is shown without asking the source", async () => {
  resetMacroExtraForTests();
  const store = memoryStore();
  await loadMacroExtra(NOW, fakeDeps({}, store));
  resetMacroExtraForTests();
  const calls: Record<string, number> = {};
  const data = await loadMacroExtra(NOW + 2 * HOUR, fakeDeps(calls, store));
  assert.equal(calls.bls, undefined, "BLS is kept six hours");
  assert.equal(calls.claims, undefined, "claims are kept three hours");
  assert.equal(calls.stocks, undefined);
  assert.equal(calls.aaa, 1, "half-hourly sections are asked again");
  assert.equal(data.meta.bls.state, "fresh");
  assert.equal(data.meta.bls.readAt, new Date(NOW).toISOString());
  assert.ok(FRESH_MS.bls >= 6 * HOUR);
});

test("a 403 or 429 pauses that host for a day, in kv, and the card is told", async () => {
  resetMacroExtraForTests();
  const store = memoryStore();
  const first = await loadMacroExtra(NOW, { ...fakeDeps({}, store), auctions: async () => ({ status: 429, rows: null }), claims: async () => ({ status: 403, weeks: [] }) });
  assert.equal(first.auctions, null);
  assert.equal(first.meta.auctions.pauseWhy, "refused");
  assert.equal(first.meta.auctions.pausedUntil, new Date(NOW + PAUSE_MS).toISOString());
  assert.ok(store.data.has(pauseKey("api.fiscaldata.treasury.gov")));
  assert.ok(store.data.has(pauseKey("oui.doleta.gov")));
  resetMacroExtraForTests();
  const calls: Record<string, number> = {};
  const second = await loadMacroExtra(NOW + 20 * HOUR, fakeDeps(calls, store));
  assert.equal(calls.auctions, undefined, "still paused: not asked");
  assert.equal(calls.claims, undefined);
  assert.equal(second.meta.auctions.state, "none");
  assert.ok(second.meta.auctions.pausedUntil);
  resetMacroExtraForTests();
  const calls2: Record<string, number> = {};
  const third = await loadMacroExtra(NOW + 25 * HOUR, fakeDeps(calls2, store));
  assert.equal(calls2.auctions, 1, "a day later it is asked again");
  assert.notEqual(third.auctions, null);
  assert.equal(third.meta.auctions.pausedUntil, null);
});

test("the Bureau's spent daily allowance pauses it for a day, labelled as the allowance", async () => {
  resetMacroExtraForTests();
  const store = memoryStore();
  await loadMacroExtra(NOW, fakeDeps({}, store));
  resetMacroExtraForTests();
  const data = await loadMacroExtra(NOW + 7 * HOUR, { ...fakeDeps({}, store), bls: async () => ({ status: 200, limit: true, series: {} }) });
  assert.equal(data.meta.bls.pauseWhy, "limit");
  assert.equal(data.meta.bls.state, "stored");
  assert.equal(data.bls!.length, 4);
});

test("e2e14: a section made by an older version of its parser is read again in the collector's turn for it, and says its version", async () => {
  const { rereadOlderParsers } = await import("./parser-reread.server.ts");
  resetMacroExtraForTests();
  const store = memoryStore();
  await collectMacroExtra(NOW, fakeDeps({}, store));
  const kept = store.data.get("macro-extra:bls") as { pv?: number };
  assert.equal(kept.pv, 1);
  store.data.set("macro-extra:bls", { ...kept, pv: 0 });
  const calls: Record<string, number> = {};
  await collectMacroExtra(NOW + HOUR, fakeDeps(calls, store));
  assert.equal(calls.bls, undefined, "not in another job's turn");
  await rereadOlderParsers(() => collectMacroExtra(NOW + HOUR, fakeDeps(calls, store)));
  assert.equal(calls.bls, 1);
  assert.equal((store.data.get("macro-extra:bls") as { pv?: number }).pv, 1);
});

test("after a failed read the host is not asked again for two hours", async () => {
  resetMacroExtraForTests();
  const store = memoryStore();
  let asked = 0;
  const failing = async () => (asked++, { status: 0, limit: false, series: {} });
  await loadMacroExtra(NOW, { ...fakeDeps({}, store), bls: failing });
  assert.equal(asked, 1);
  assert.ok(store.data.has(triedKey("bls")));
  resetMacroExtraForTests();
  await loadMacroExtra(NOW + HOUR, { ...fakeDeps({}, store), bls: failing });
  assert.equal(asked, 1, "within two hours: not asked");
  resetMacroExtraForTests();
  await loadMacroExtra(NOW + RETRY_MS + 1000, { ...fakeDeps({}, store), bls: failing });
  assert.equal(asked, 2);
});

test("a reader that throws leaves only its own section empty", async () => {
  for (const [dep, section] of [["nowcast", "nowcast"], ["bls", "bls"], ["claims", "claims"], ["yields", "yields"], ["bank", "banks"], ["curve", "boe"], ["pmms", "mortgage"], ["aaa", "gas"], ["tsa", "tsa"], ["fomc", "fomc"], ["eia", "eia"], ["stocks", "stocks"], ["auctions", "auctions"], ["schedule", "releases"]] as Array<[keyof MacroExtraDeps, keyof MacroExtra]>) {
    resetMacroExtraForTests();
    const deps = { ...fakeDeps(), [dep]: () => { throw new Error("boom"); } } as MacroExtraDeps;
    const data = await loadMacroExtra(NOW, deps);
    for (const key of SECTIONS) {
      if (key === section) assert.equal(data[key], null, `${section} should be null when ${dep} throws`);
      else assert.notEqual(data[key], null, `${key} should survive ${dep} throwing`);
    }
  }
});

test("a store that fails or hangs does not stop the figures", async () => {
  resetMacroExtraForTests();
  const broken = { load: async () => { throw new Error("db down"); }, save: () => new Promise<void>(() => {}) };
  const data = await loadMacroExtra(NOW, { ...fakeDeps(), store: broken } as unknown as MacroExtraDeps);
  assert.notEqual(data.bls, null);
  assert.notEqual(data.gas, null);
});

test("a reader that never answers is cut off and leaves only its own section empty", async () => {
  resetMacroExtraForTests();
  const started = Date.now();
  const data = await loadMacroExtra(NOW, { ...fakeDeps(), claims: () => new Promise(() => {}), curve: () => new Promise(() => {}) });
  assert.ok(Date.now() - started < 2000, "the 40 ms test limit applies, not the hang");
  assert.equal(data.claims, null);
  assert.equal(data.boe, null);
  for (const key of SECTIONS.filter((k) => k !== "claims" && k !== "boe")) assert.notEqual(data[key], null, `${key} should be present`);
});

test("one failing series inside a section leaves the others in it", async () => {
  resetMacroExtraForTests();
  const base = fakeDeps();
  const data = await loadMacroExtra(NOW, { ...base, bank: async (match, now) => (match.bank === "ecb" ? null : base.bank(match, now)), bls: async (ids) => ({ status: 200, limit: false, series: Object.fromEntries(ids.filter((id) => id !== SERIES_IDS.payrolls).map((id) => [id, blsPoints()])) }) });
  assert.equal(data.banks!.find((b) => b.bank === "ecb")!.rate, null);
  assert.equal(data.banks!.find((b) => b.bank === "boe")!.rate, 3.75);
  assert.equal(data.bls!.find((l) => l.topic === "payrolls")!.summary, null);
  assert.ok(data.bls!.find((l) => l.topic === "cpi")!.summary);
});

test("a second call inside thirty minutes is served from memory", async () => {
  resetMacroExtraForTests();
  const calls: Record<string, number> = {};
  const deps = fakeDeps(calls);
  const first = await loadMacroExtra(NOW, deps);
  const after = { ...calls };
  const second = await loadMacroExtra(NOW + 29 * 60 * 1000, deps);
  assert.equal(second, first, "the same object comes back");
  assert.deepEqual(calls, after, "no reader was called again");
  const third = await loadMacroExtra(NOW + 31 * 60 * 1000, deps);
  assert.notEqual(third, first);
  assert.ok(calls.aaa === after.aaa + 1, "after thirty minutes the half-hourly readers are asked again");
});

test("kept upcoming auctions whose day has passed are no longer called upcoming", async () => {
  resetMacroExtraForTests();
  const store = memoryStore();
  await loadMacroExtra(NOW, fakeDeps({}, store));
  resetMacroExtraForTests();
  const data = await loadMacroExtra(Date.UTC(2026, 11, 10, 15), { ...fakeDeps({}, store), auctions: async () => ({ status: 0, rows: null }) });
  assert.equal(data.meta.auctions.state, "stored");
  assert.deepEqual(data.auctions!.upcoming, []);
  assert.deepEqual(data.auctions!.awaiting.map((a) => a.auctionDate), ["2026-12-09"]);
});

test("fetchBlsBatch: one POST with every series, no key in the result, the allowance message spotted", async () => {
  const saved = { a: process.env.BLS_API_KEY, b: process.env.BLS_DATA_KEY };
  delete process.env.BLS_API_KEY;
  delete process.env.BLS_DATA_KEY;
  try {
    const sent: Array<{ url: string; body: unknown }> = [];
    const answer = { status: "REQUEST_SUCCEEDED", Results: { series: BLS_IDS.map((id) => ({ seriesID: id, data: [{ year: "2026", period: "M10", value: "300.1", footnotes: [{}] }] })) } };
    const got = await fetchBlsBatch(BLS_IDS, NOW, (async (url: string, init: RequestInit) => (sent.push({ url: String(url), body: JSON.parse(String(init.body)) }), new Response(JSON.stringify(answer), { status: 200 }))) as unknown as typeof fetch);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, BLS_V1, "no key: the key-less endpoint");
    assert.deepEqual(sent[0].body, { seriesid: BLS_IDS });
    assert.deepEqual(Object.keys(got.series), BLS_IDS);
    assert.equal(got.limit, false);

    process.env.BLS_API_KEY = "testkey-123456";
    const keyed: Array<{ url: string; body: { registrationkey?: string } }> = [];
    const refused = await fetchBlsBatch(BLS_IDS, NOW, (async (url: string, init: RequestInit) => (keyed.push({ url: String(url), body: JSON.parse(String(init.body)) }), new Response(JSON.stringify({ status: "REQUEST_NOT_PROCESSED", message: ["Daily threshold for total number of requests allocated is reached."] }), { status: 200 }))) as unknown as typeof fetch);
    assert.equal(keyed[0].url, BLS_V2);
    assert.equal(keyed[0].body.registrationkey, "testkey-123456");
    assert.deepEqual(refused, { status: 200, limit: true, series: {} });
    assert.ok(!JSON.stringify(refused).includes("testkey"));
    assert.deepEqual(await fetchBlsBatch(BLS_IDS, NOW, (async () => new Response("", { status: 429 })) as unknown as typeof fetch), { status: 429, limit: false, series: {} });
    assert.deepEqual(await fetchBlsBatch(BLS_IDS, NOW, (async () => { throw new Error("offline"); }) as unknown as typeof fetch), { status: 0, limit: false, series: {} });
  } finally {
    if (saved.a === undefined) delete process.env.BLS_API_KEY;
    else process.env.BLS_API_KEY = saved.a;
    if (saved.b !== undefined) process.env.BLS_DATA_KEY = saved.b;
  }
});

test("fetchClaims keeps the status and parses the XML", async () => {
  const xml = "<r><week><weekEnded>11/21/2026</weekEnded><InitialClaims><NSA>250,000</NSA><SF>115.0</SF><SA>218,000</SA><SA4WK>222,000</SA4WK></InitialClaims></week></r>";
  const ok = await fetchClaims(NOW, (async () => new Response(xml, { status: 200 })) as unknown as typeof fetch);
  assert.equal(ok.status, 200);
  assert.equal(ok.weeks[0].sa, 218000);
  assert.deepEqual(await fetchClaims(NOW, (async () => new Response("no", { status: 403 })) as unknown as typeof fetch), { status: 403, weeks: [] });
  assert.deepEqual(await fetchClaims(NOW, (async () => { throw new Error("x"); }) as unknown as typeof fetch), { status: 0, weeks: [] });
});

test("EIA weekly stocks: no key, no request; with a key, one request for the three series", async () => {
  const saved = { a: process.env.EIA_API_KEY, b: process.env.EIA_API_Key };
  delete process.env.EIA_API_KEY;
  delete process.env.EIA_API_Key;
  try {
    let asked = 0;
    assert.equal(await fetchEiaStocks(NOW, (async () => (asked++, new Response("{}"))) as unknown as typeof fetch), null);
    assert.equal(asked, 0);
    process.env.EIA_API_KEY = "eia-test-key-1";
    const rows = [
      { period: "2026-11-27", series: "WCESTUS1", value: "430000", units: "MBBL" },
      { period: "2026-11-20", series: "WCESTUS1", value: 431500, units: "MBBL" },
      { period: "2026-11-27", series: "WGTSTUS1", value: "210000", units: "MBBL" },
      { period: "2026-11-27", series: "WDISTUS1", value: "abc", units: "MBBL" },
      { period: "2026-11-27", series: "WCESTUS1", value: "1", units: "MMBBL" },
    ];
    const urls: string[] = [];
    const got = (await fetchEiaStocks(NOW, (async (req: Request) => (urls.push(req.url), new Response(JSON.stringify({ response: { data: rows } }), { status: 200 }))) as unknown as typeof fetch))!;
    assert.equal(urls.length, 1);
    assert.ok(urls[0].startsWith("https://api.eia.gov/v2/petroleum/stoc/wstk/data/"));
    assert.deepEqual(got.series.crude, [{ period: "2026-11-27", value: 430000 }, { period: "2026-11-20", value: 431500 }]);
    assert.deepEqual(got.series.gasoline, [{ period: "2026-11-27", value: 210000 }]);
    assert.equal(got.series.distillate, undefined);
    assert.ok(!JSON.stringify(got).includes("eia-test-key"));
    assert.deepEqual(parseEiaStocks(null, "WCESTUS1"), []);
  } finally {
    delete process.env.EIA_API_KEY;
    if (saved.a !== undefined) process.env.EIA_API_KEY = saved.a;
    if (saved.b !== undefined) process.env.EIA_API_Key = saved.b;
  }
});

test("fenced gives null on a throw, a rejection and a slow answer, and the value otherwise", async () => {
  assert.equal(await fenced(() => 7, 20), 7);
  assert.equal(await fenced(async () => "ok", 20), "ok");
  assert.equal(await fenced(() => { throw new Error("x"); }, 20), null);
  assert.equal(await fenced(() => Promise.reject(new Error("x")), 20), null);
  assert.equal(await fenced(() => new Promise((resolve) => setTimeout(() => resolve(1), 200)), 20), null);
});

test("crypto mood: each reader is fenced and the result is kept", async () => {
  resetMacroExtraForTests();
  const fng = [{ value: 31, label: "Fear", time: NOW }, { value: 40, label: "Fear", time: NOW - 86400000 }];
  const flows = [{ date: "2026-12-01", total: 120.5, byFund: { IBIT: 100, FBTC: 20.5 } }];
  const half = await loadCryptoMood(NOW, { fng: async () => fng, flows: () => new Promise(() => {}), timeoutMs: 30 });
  assert.equal(half.fng!.days.length, 2);
  assert.equal(half.flows, null);
  let asked = 0;
  const again = await loadCryptoMood(NOW + 60000, { fng: async () => (asked++, fng), flows: async () => flows });
  assert.equal(again, half, "served from memory");
  assert.equal(asked, 0);
  resetMacroExtraForTests();
  const full = await loadCryptoMood(NOW, { fng: async () => { throw new Error("down"); }, flows: async () => flows });
  assert.equal(full.fng, null);
  assert.deepEqual(full.flows!.funds, ["IBIT", "FBTC"]);
});

test("sources3: while EIA refuses, the Energy prices come from FRED's copy, labelled; FRED is not asked while EIA's are fresh; accuracy2: FRED is never asked for the weekly stocks it does not carry", async () => {
  resetMacroExtraForTests();
  const calls: Record<string, number> = {};
  const asked: string[] = [];
  const fredPts = (id: string) => (id.startsWith("W") ? [{ d: "2026-11-20", v: 431000 }, { d: "2026-11-27", v: 428500 }] : [{ d: "2026-11-30", v: 3.02 }, { d: "2026-11-23", v: 3.05 }]);
  // pipeline9: the claims card asks FRED for ICSA beside the Labor Department; only the energy series are counted here.
  const fred = async (id: string) => (id === "ICSA" ? null : (asked.push(id), fredPts(id)));
  // EIA answering: FRED never asked.
  const ok = await loadMacroExtra(NOW, { ...fakeDeps(calls), fred });
  assert.deepEqual(asked, []);
  assert.equal(ok.eia![0].via, undefined);
  assert.equal("stocksFred" in ok, false);
  // EIA refusing (403 on the stocks route, nothing on the prices): one FRED read of each of the five price series, none
  // of the weekly stocks (FRED's WCESTUS1, WGTSTUS1, WDISTUS1 do not exist: commodities4, 2026-12-20).
  resetMacroExtraForTests();
  const refused = { ...fakeDeps(), eia: async () => null, stocks: async () => ({ status: 403, series: {} }), fred };
  const r = await loadMacroExtra(NOW, refused);
  assert.equal(asked.length, 5);
  assert.deepEqual(new Set(asked), new Set(["GASREGW", "GASDESW", "DCOILWTICO", "DCOILBRENTEU", "DHHNGSP"]));
  assert.equal(r.eia!.length, 5);
  assert.ok(r.eia!.every((l) => /FRED/.test(l.via ?? "") && /fred\.stlouisfed\.org\/series\//.test(l.page)));
  assert.deepEqual(r.eia![0].latest, { period: "2026-11-30", value: 3.02 });
  // The weekly stocks: EIA's own section only (refused here, nothing kept), never a FRED copy.
  assert.equal(r.stocks, null);
  assert.notEqual(r.meta.stocks.state, "fresh");
  // The EIA host is paused for a day; the next gather inside FRED's refresh time asks nobody.
  resetMacroExtraForTests();
  await loadMacroExtra(NOW + HOUR, refused);
  assert.equal(asked.length, 5);
  // No FRED key (the reader gives null): the cards stay as before, saying EIA was not read.
  resetMacroExtraForTests();
  const none = await loadMacroExtra(NOW, { ...fakeDeps(), eia: async () => null, stocks: async () => ({ status: 0, series: {} }), fred: async () => null });
  assert.equal(none.eia, null);
  assert.equal(none.stocks, null);
});

test("tabs30: a page gets the kept copy and asks no source; the collector reads what is due", async () => {
  resetMacroExtraForTests();
  const store = memoryStore();
  await collectMacroExtra(NOW, fakeDeps({}, store));
  const later = NOW + HOUR; // past the half-hour sections, inside the slow ones
  const pageCalls: Record<string, number> = {};
  const data = await loadMacroExtraPage(later, fakeDeps(pageCalls, store));
  assert.deepEqual(Object.keys(pageCalls).filter((k) => k !== "fomc"), [], "a page view asks no source");
  assert.equal(data.tsa!.length, 7, "the kept figures are shown");
  assert.deepEqual([data.meta.tsa.state, data.meta.tsa.readAt, data.meta.tsa.due, data.meta.tsa.asking], ["stored", new Date(NOW).toISOString(), true, undefined], "never called fresh, and dated when it was read");
  assert.deepEqual([data.meta.bls.state, data.meta.bls.due], ["fresh", undefined], "a section inside its refresh time is as before");
  const calls: Record<string, number> = {};
  const note = await collectMacroExtra(later, fakeDeps(calls, store));
  assert.equal(calls.tsa, 1);
  assert.equal(calls.bls, undefined, "a section that is not due is not asked");
  assert.match(note, /^macro extra: \d+ fresh/);
  const kept = store.data.get(storeKey("tsa")) as { at?: unknown; readAt?: unknown };
  assert.equal(kept.at, later, "the kept copy carries its read time in ms for the warm step and the feeds health page");
  const again = await loadMacroExtraPage(later + 15_000, fakeDeps({}, store));
  assert.deepEqual([again.meta.tsa.state, again.meta.tsa.readAt, again.meta.tsa.due], ["fresh", new Date(later).toISOString(), undefined]);
});

test("tabs30: with nothing kept a page still asks nothing; a failed collector read is named with its status", async () => {
  resetMacroExtraForTests();
  const store = memoryStore();
  const calls: Record<string, number> = {};
  const first = await loadMacroExtraPage(NOW, fakeDeps(calls, store));
  assert.deepEqual(Object.keys(calls).filter((k) => k !== "fomc"), []);
  assert.deepEqual([first.meta.tsa.state, first.meta.tsa.due, first.tsa], ["none", true, null]);
  await collectMacroExtra(NOW, fakeDeps({}, store));
  const later = NOW + 4 * HOUR;
  const refusing = { ...fakeDeps({}, store), claims: async () => ({ status: 503, weeks: [] }) };
  await collectMacroExtra(later, refusing);
  const page = await loadMacroExtraPage(later + 60_000, fakeDeps({}, store));
  assert.deepEqual([page.meta.claims.state, page.meta.claims.readAt, page.meta.claims.failedAt, page.meta.claims.failedStatus], ["stored", new Date(NOW).toISOString(), new Date(later).toISOString(), 503]);
  const blocked = { ...fakeDeps({}, store), claims: async () => ({ status: 403, weeks: [] }) };
  await collectMacroExtra(later + 3 * HOUR, blocked);
  const kept = store.data.get(storeKey("claims")) as { pausedAt?: unknown; readAt?: unknown };
  assert.deepEqual([kept.readAt, kept.pausedAt], [new Date(NOW).toISOString(), later + 3 * HOUR], "a refusal marks the kept copy paused and keeps its read time");
  const paused = await loadMacroExtraPage(later + 3 * HOUR + 60_000, fakeDeps({}, store));
  assert.equal(paused.meta.claims.pauseWhy, "refused");
});

test("pipeline9: the claims and auctions sections add the newer rows the site already reads, inside the kept copy", async () => {
  resetMacroExtraForTests();
  const deps = { ...fakeDeps(), fred: async (id: string) => (id === "ICSA" ? [{ d: "2026-11-21", v: 1 }, { d: "2026-11-28", v: 181000 }] : null), directSales: async () => [{ security: "4-Week Bill", type: "Bill", auctionDate: "2026-12-01", issueDate: null, offeringBn: 80, high: 3.5, highLabel: "rate" as const, investmentRate: 3.56, bidToCover: 2.9, indirectShare: 0.6, reopening: false }] };
  const data = await loadMacroExtra(NOW, deps);
  assert.deepEqual(data.claims!.weeks.slice(0, 2).map((w) => [w.weekEnded, w.sa, w.via]), [["2026-11-28", 181000, "FRED"], ["2026-11-21", 218000, undefined]]);
  assert.deepEqual([data.auctions!.newest, data.auctions!.bills[0].via], ["2026-12-01", "TreasuryDirect"]);
  // The Labor Department turning the request down is not filled from elsewhere.
  resetMacroExtraForTests();
  const refused = await loadMacroExtra(NOW, { ...deps, store: memoryStore(), claims: async () => ({ status: 403, weeks: [] }) });
  assert.equal(refused.claims, null);
});
