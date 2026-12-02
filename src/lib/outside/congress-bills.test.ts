import { test } from "node:test";
import assert from "node:assert/strict";
import { billPage, buildBillRead, congressBillsReader, congressFor, ENV, findBill, loadBill, matchBillQuestion, parseBillResponse, resetCongressForTests } from "./congress-bills.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 2, 15);
const FAKE = "TESTKEYnotreal0000000000000000000000000";

const q = (title: string, rules = ""): OutsideQuestion => ({
  venue: "kalshi",
  title,
  category: "Politics",
  closesAt: null,
  rules,
  outcomes: [
    { label: "Yes", price: null },
    { label: "No", price: null },
  ],
});

// Shaped from BillEndpoint.md's bill item elements, in the format=json wrapper.
const BILL = {
  bill: {
    congress: 119,
    number: "4521",
    type: "HR",
    originChamber: "House",
    introducedDate: "2026-07-14",
    title: "Example Infrastructure Permitting Act",
    updateDate: "2026-11-30T10:00:00Z",
    latestAction: { actionDate: "2026-11-20", text: "Passed/agreed to in House: On passage Passed by recorded vote: 231 - 198." },
    policyArea: { name: "Transportation and Public Works" },
  },
  request: { billNumber: "4521", billType: "hr", congress: "119", format: "json" },
};

test("congress numbers and bill numbers", () => {
  assert.equal(congressFor(NOW), 119);
  assert.equal(congressFor(Date.UTC(2027, 5, 1)), 120);
  assert.deepEqual(findBill("Will H.R. 4521 become law?"), { type: "hr", number: 4521 });
  assert.deepEqual(findBill("HR 1 signed by July 4?"), { type: "hr", number: 1 });
  assert.deepEqual(findBill("Will S. 2296 pass the Senate?"), { type: "s", number: 2296 });
  assert.deepEqual(findBill("H.J.Res. 7 passes?"), { type: "hjres", number: 7 });
  assert.deepEqual(findBill("S.Con.Res.12 adopted?"), { type: "sconres", number: 12 });
  assert.equal(findBill("Will the US pass 2 bills?"), null);
  assert.equal(billPage({ congress: 119, type: "hr", number: 4521 }), "https://www.congress.gov/bill/119th-congress/house-bill/4521");
});

test("matches bill questions only with a number", () => {
  assert.deepEqual(matchBillQuestion(q("Will the permitting bill be signed into law in 2026?", "This market resolves Yes if H.R. 4521 is signed..."), NOW), { congress: 119, type: "hr", number: 4521 });
  assert.deepEqual(matchBillQuestion(q("Will S. 10 pass the Senate?", "118th Congress"), NOW), { congress: 118, type: "s", number: 10 });
  assert.equal(matchBillQuestion(q("Will the GENIUS Act be signed into law?"), NOW), null);
  assert.equal(matchBillQuestion(q("Will Trump sign an executive order?"), NOW), null);
  // Must NOT match: no bill number anywhere, or the "S." is not a Senate bill.
  assert.equal(matchBillQuestion(q("Will Bill Ackman sign the S&P 500 pledge?"), NOW), null);
  assert.equal(matchBillQuestion(q("Will the U.S. 10-year yield pass 5%?", "Per the U.S. Treasury"), NOW), null);
  assert.equal(matchBillQuestion(q("Will the UK Parliament pass bill 12?", "H.R. 3"), NOW), null);
});

test("parses the bill and checks it is the one asked for", () => {
  const ref = { congress: 119, type: "hr" as const, number: 4521 };
  const s = parseBillResponse(BILL, ref)!;
  assert.equal(s.title, "Example Infrastructure Permitting Act");
  assert.equal(s.actionDate, "2026-11-20");
  assert.equal(s.law, null);
  assert.equal(parseBillResponse(BILL, { ...ref, number: 1 }), null);
  assert.equal(parseBillResponse({ error: "x" }, ref), null);
  const enacted = parseBillResponse({ bill: { ...BILL.bill, laws: [{ number: "119-21", type: "Public Law" }] } }, ref)!;
  assert.equal(enacted.law, "Public Law 119-21");
  const read = buildBillRead(ref, enacted, NOW);
  assert.match(read.value, /^Became Public Law 119-21/);
  assert.equal(read.chance, undefined);
  assert.equal(read.url, "https://www.congress.gov/bill/119th-congress/house-bill/4521");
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
  resetCongressForTests();
  delete process.env[ENV];
  const f = withFetch(async () => new Response("{}"));
  try {
    assert.deepEqual(await congressBillsReader(q("Will H.R. 4521 become law?"), NOW), []);
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
});

test("with a key: header only, cached, key never in the read", async () => {
  resetCongressForTests();
  process.env[ENV] = FAKE;
  const f = withFetch(async () => new Response(JSON.stringify(BILL), { status: 200 }));
  try {
    const a = await congressBillsReader(q("Will H.R. 4521 become law?"), NOW);
    await congressBillsReader(q("Will H.R. 4521 be signed?"), NOW + 1000);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].url, "https://api.congress.gov/v3/bill/119/hr/4521?format=json");
    assert.equal((f.calls[0].init?.headers as Record<string, string>)["X-Api-Key"], FAKE);
    assert.equal(a.length, 1);
    assert.ok(!JSON.stringify(a).includes(FAKE));
  } finally {
    f.restore();
    delete process.env[ENV];
  }
});

test("a 403 stops further requests", async () => {
  resetCongressForTests();
  process.env[ENV] = FAKE;
  const f = withFetch(async () => new Response("", { status: 403 }));
  try {
    assert.equal(await loadBill({ congress: 119, type: "s", number: 1 }, NOW), null);
    assert.equal(await loadBill({ congress: 119, type: "s", number: 2 }, NOW), null);
    assert.equal(f.calls.length, 1);
  } finally {
    f.restore();
    delete process.env[ENV];
  }
});
