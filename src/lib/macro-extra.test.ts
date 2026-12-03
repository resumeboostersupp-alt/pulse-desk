import { test } from "node:test";
import assert from "node:assert/strict";
import { fenced, loadCryptoMood, loadMacroExtra, resetMacroExtraForTests, type MacroExtra, type MacroExtraDeps } from "./macro-extra.server.ts";

const NOW = Date.UTC(2026, 11, 2, 15);
const SECTIONS: Array<keyof MacroExtra> = ["nowcast", "bls", "claims", "yields", "banks", "boe", "mortgage", "gas", "tsa", "fomc", "eia"];

/** Monthly index points, newest first, the way the BLS reader returns them: 14 months so a year-over-year change exists. */
const blsPoints = () => Array.from({ length: 14 }, (_, i) => ({ year: i < 10 ? 2026 : 2025, month: (9 - i + 12) % 12, value: 300 - i, preliminary: false }));
/** A swap curve dated a week ago with a flat 3.6% over 24 months. */
const curve = () => ({ date: "2026-11-25", points: Array.from({ length: 24 }, (_, i) => ({ months: i + 1, rate: 3.6 })) });

function fakeDeps(calls: Record<string, number> = {}): MacroExtraDeps {
  const hit = (name: string) => {
    calls[name] = (calls[name] ?? 0) + 1;
  };
  return {
    timeoutMs: 40,
    nowcast: async (measure) => (hit("nowcast"), { measure, asOf: "2026-12-01", targets: [{ year: 2026, month: 10, latest: { cpi: 0.21, coreCpi: 0.25 }, errors: {} }] }),
    bls: async () => (hit("bls"), blsPoints()),
    claims: async () => (hit("claims"), [{ weekEnded: "2026-11-14", sa: 221000, sa4: 223500, nsa: 230000, factor: 96 }, { weekEnded: "2026-11-21", sa: 218000, sa4: 222000, nsa: 250000, factor: 115 }, { weekEnded: "2026-11-28", sa: null, sa4: null, nsa: null, factor: 104 }]),
    yields: async () => (hit("yields"), Array.from({ length: 12 }, (_, i) => ({ date: `2026-11-${String(16 + i).padStart(2, "0")}`, values: { "2": 3.5 + i / 100, "5": 3.7, "10": 4.1, "30": 4.7 } }))),
    bank: async () => (hit("bank"), { policy: [{ date: "2026-06-01", value: 4 }, { date: "2026-09-01", value: 3.75 }, { date: "2026-12-01", value: 3.75 }], overnight: [{ date: "2026-12-01", value: 3.72 }] }),
    curve: async () => (hit("curve"), curve()),
    pmms: async () => (hit("pmms"), Array.from({ length: 12 }, (_, i) => ({ date: `2026-09-${String(3 + i).padStart(2, "0")}`, rate30: 6 + i / 100 }))),
    aaa: async () => (hit("aaa"), { current: 3.05, yesterday: 3.06, weekAgo: 3.1, monthAgo: 3.2, yearAgo: 3.0, asOf: "2026-12-02" }),
    tsa: async () => (hit("tsa"), [{ date: "2025-12-01", count: 2500000 }, ...Array.from({ length: 9 }, (_, i) => ({ date: `2026-11-${String(22 + i).padStart(2, "0")}`, count: 2400000 + i }))]),
    fomc: () => (hit("fomc"), { start: "2026-12-08", decision: "2026-12-09", statementAt: "2026-12-09T19:00:00.000Z", projections: true }),
    eia: async () => (hit("eia"), [{ period: "2026-11-30", value: 3.01 }, { period: "2026-11-23", value: 3.04 }]),
  };
}

test("every section is present when every reader answers", async () => {
  resetMacroExtraForTests();
  const data = await loadMacroExtra(NOW, fakeDeps());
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
  assert.equal(data.tsa![0].date, "2026-11-30");
  assert.equal(data.tsa![0].yearAgo, 2500000, "364 days earlier is 2025-12-01");
  assert.equal(data.eia!.length, 5);
  assert.equal(data.eia![0].latest!.value, 3.01);
  // Nothing here may be a number a page would print as NaN.
  assert.ok(!JSON.stringify(data).includes("null,null,null,null,null,null,null,null,null,null"));
});

test("a reader that throws leaves only its own section null", async () => {
  for (const [dep, section] of [["nowcast", "nowcast"], ["bls", "bls"], ["claims", "claims"], ["yields", "yields"], ["bank", "banks"], ["curve", "boe"], ["pmms", "mortgage"], ["aaa", "gas"], ["tsa", "tsa"], ["fomc", "fomc"], ["eia", "eia"]] as Array<[keyof MacroExtraDeps, keyof MacroExtra]>) {
    resetMacroExtraForTests();
    const deps = { ...fakeDeps(), [dep]: () => { throw new Error("boom"); } } as MacroExtraDeps;
    const data = await loadMacroExtra(NOW, deps);
    for (const key of SECTIONS) {
      if (key === section) assert.equal(data[key], null, `${section} should be null when ${dep} throws`);
      else assert.notEqual(data[key], null, `${key} should survive ${dep} throwing`);
    }
  }
});

test("a reader that rejects, or returns nothing, leaves only its own section null", async () => {
  resetMacroExtraForTests();
  const data = await loadMacroExtra(NOW, { ...fakeDeps(), aaa: async () => Promise.reject(new Error("refused")), tsa: async () => [], eia: async () => null });
  assert.equal(data.gas, null);
  assert.equal(data.tsa, null);
  assert.equal(data.eia, null, "no key on the host: the whole energy section is not read");
  for (const key of SECTIONS.filter((k) => k !== "gas" && k !== "tsa" && k !== "eia")) assert.notEqual(data[key], null, `${key} should be present`);
});

test("a reader that never answers is cut off and leaves only its own section null", async () => {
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
  const data = await loadMacroExtra(NOW, { ...base, bank: async (match, now) => (match.bank === "ecb" ? null : base.bank(match, now)), eia: async (id, now) => (id === "wti" ? null : base.eia(id, now)) });
  assert.equal(data.banks!.find((b) => b.bank === "ecb")!.rate, null);
  assert.equal(data.banks!.find((b) => b.bank === "boe")!.rate, 3.75);
  assert.equal(data.eia!.find((e) => e.id === "wti")!.latest, null);
  assert.equal(data.eia!.find((e) => e.id === "brent")!.latest!.value, 3.01);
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
  assert.ok(calls.aaa === after.aaa + 1, "after thirty minutes the readers are asked again");
});

test("a result with no reader answering is not kept", async () => {
  resetMacroExtraForTests();
  const dead = Object.fromEntries(Object.keys(fakeDeps()).filter((k) => k !== "timeoutMs" && k !== "fomc").map((k) => [k, async () => { throw new Error("down"); }]));
  const empty = await loadMacroExtra(NOW, { ...fakeDeps(), ...dead } as MacroExtraDeps);
  assert.notEqual(empty.fomc, null, "the Fed date comes from a table and still shows");
  assert.equal(empty.gas, null);
  const next = await loadMacroExtra(NOW + 1000, fakeDeps());
  assert.notEqual(next.gas, null, "the next call tried again");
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
