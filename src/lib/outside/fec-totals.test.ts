import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFecRead, displayName, ENV, fecTotalsReader, findPerson, loadRace, matchRace, namedPeople, parseTotals, raceQuery, racePage, resetFecForTests } from "./fec-totals.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 2, 15);
const FAKE = "TESTKEYnotreal1111111111111111111111111";

const q = (title: string, outcomes: string[] = ["Yes", "No"]): OutsideQuestion => ({
  venue: "polymarket",
  title,
  category: "Politics",
  closesAt: null,
  rules: "",
  outcomes: outcomes.map((label) => ({ label, price: null })),
});

// Shaped like CandidateHistoryTotalPage in the openFEC spec (fictional candidates).
const TOTALS = {
  api_version: "1.0",
  pagination: { count: 4, page: 1, pages: 1, per_page: 20, is_count_exact: true },
  results: [
    { candidate_id: "S6TX00001", name: "DOE, JANE", party: "DEM", office: "S", state: "TX", district: "00", election_year: 2026, receipts: 21_400_000.5, disbursements: 15_000_000, cash_on_hand_end_period: 8_100_000, coverage_end_date: "2026-09-30T00:00:00", candidate_inactive: false },
    { candidate_id: "S6TX00002", name: "ROE, RICHARD A.", party: "REP", office: "S", state: "TX", district: "00", election_year: 2026, receipts: 30_250_000, cash_on_hand_end_period: 12_000_000, coverage_end_date: "2026-10-15T00:00:00", candidate_inactive: false },
    { candidate_id: "S6TX00003", name: "SMITH, ALEX", party: "LIB", receipts: 95_000, cash_on_hand_end_period: 4_000, coverage_end_date: "2026-09-30T00:00:00" },
    { candidate_id: "bad", name: "X", receipts: 1 },
  ],
};

test("race matching", () => {
  assert.deepEqual(matchRace(q("Who will win the 2026 Texas Senate race?")), { office: "S", state: "TX", district: null, year: 2026 });
  assert.deepEqual(matchRace(q("TX-28 House election 2026 winner?")), { office: "H", state: "TX", district: "28", year: 2026 });
  assert.deepEqual(matchRace(q("Who wins New Mexico's 2nd congressional district in 2026?")), { office: "H", state: "NM", district: "02", year: 2026 });
  assert.deepEqual(matchRace(q("Who will win the 2028 presidential election?")), { office: "P", state: null, district: null, year: 2028 });
  assert.equal(matchRace(q("Who will win the 2026 Texas governor race?")), null);
  assert.equal(matchRace(q("Will the Senate confirm the nominee in 2026?")), null);
  assert.equal(matchRace(q("2027 Kentucky Senate special?")), null);
  assert.equal(matchRace(q("Canada 2026 Senate appointment?")), null);
  assert.deepEqual(matchRace(q("2026 West Virginia Senate race")), { office: "S", state: "WV", district: null, year: 2026 });
  // Must NOT match: a chamber vote or a senator's career is not a race, even with a state, a year and "Senate".
  assert.equal(matchRace(q("Will the Senate confirm the Ohio judge nominee in 2026?")), null);
  assert.equal(matchRace(q("Will the Texas Senate delegation pass the farm bill in 2026?")), null);
  assert.equal(matchRace(q("Will a Georgia senator resign in 2026?")), null);
  assert.equal(matchRace(q("Ohio Senate hearing on tariffs in 2026?")), null);
});

test("parsing, names and lookup", () => {
  const t = parseTotals(TOTALS)!;
  assert.deepEqual(t.map((x) => x.id), ["S6TX00002", "S6TX00001", "S6TX00003"]);
  assert.equal(t[0].through, "2026-10-15");
  assert.equal(parseTotals({ message: "error" }), null);
  assert.equal(displayName("ROE, RICHARD A."), "Richard A. Roe");
  assert.deepEqual(namedPeople(q("Texas Senate 2026", ["Jane Doe", "Richard Roe", "Other"])), ["Jane Doe", "Richard Roe"]);
  assert.deepEqual(namedPeople(q("Will Jane Doe win the 2026 Texas Senate race?")), ["Jane Doe"]);
  assert.equal(findPerson("Jane Doe", t)?.id, "S6TX00001");
  assert.equal(findPerson("Pat Nobody", t), null);
});

test("read: named candidates first, top raisers otherwise, no chance", () => {
  const race = matchRace(q("Who will win the 2026 Texas Senate race?"))!;
  const t = parseTotals(TOTALS)!;
  const named = buildFecRead(q("Who will win the 2026 Texas Senate race?", ["Jane Doe", "Richard Roe"]), race, t, NOW)!;
  assert.equal(named.value, "Jane Doe (DEM) raised $21.4M, $8.1M on hand through 2026-09-30; Richard A. Roe (REP) raised $30.3M, $12.0M on hand through 2026-10-15");
  assert.equal(named.url, "https://www.fec.gov/data/elections/senate/TX/2026/");
  assert.equal(named.chance, undefined);
  const party = buildFecRead(q("Which party wins the 2026 Texas Senate race?", ["Republican", "Democratic"]), race, t, NOW)!;
  assert.match(party.label, /^Top fundraisers/);
  assert.equal(racePage({ office: "H", state: "TX", district: "28", year: 2026 }), "https://www.fec.gov/data/elections/house/TX/28/2026/");
  assert.equal(raceQuery(race), "election_year=2026&office=S&election_full=true&is_active_candidate=true&sort=-receipts&per_page=20&state=TX");
});

function withFetch(impl: () => Promise<Response>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(u), init });
    return impl();
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = orig) };
}

test("no key: nothing and no request", async () => {
  resetFecForTests();
  delete process.env[ENV];
  const f = withFetch(async () => new Response("{}"));
  try {
    assert.deepEqual(await fecTotalsReader(q("Who will win the 2026 Texas Senate race?"), NOW), []);
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
});

test("with a key: header only, cached per race, key never in the read", async () => {
  resetFecForTests();
  process.env[ENV] = FAKE;
  const f = withFetch(async () => new Response(JSON.stringify(TOTALS), { status: 200 }));
  try {
    const a = await fecTotalsReader(q("Who will win the 2026 Texas Senate race?", ["Jane Doe", "Richard Roe"]), NOW);
    await fecTotalsReader(q("Will Jane Doe win the 2026 Texas Senate race?"), NOW + 1000);
    assert.equal(f.calls.length, 1);
    assert.ok(!f.calls[0].url.includes(FAKE));
    assert.equal((f.calls[0].init?.headers as Record<string, string>)["X-Api-Key"], FAKE);
    assert.equal(a.length, 1);
    assert.ok(!JSON.stringify(a).includes(FAKE));
  } finally {
    f.restore();
    delete process.env[ENV];
  }
});

test("a 429 stops further requests", async () => {
  resetFecForTests();
  process.env[ENV] = FAKE;
  const f = withFetch(async () => new Response("", { status: 429 }));
  try {
    assert.equal(await loadRace({ office: "S", state: "TX", district: null, year: 2026 }, NOW), null);
    assert.equal(await loadRace({ office: "S", state: "GA", district: null, year: 2026 }, NOW), null);
    assert.equal(f.calls.length, 1);
  } finally {
    f.restore();
    delete process.env[ENV];
  }
});
