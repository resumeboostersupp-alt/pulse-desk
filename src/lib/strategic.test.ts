// The Strategic materials list and its arithmetic: every row is sourced and dated, each dollar is counted once, the
// first-action close, the move since, sorts, filters, the by-material summary and the new-award match. No network.
//
//   node --experimental-strip-types --test src/lib/strategic.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { STRATEGIC, STRATEGIC_CHECKED, STRATEGIC_DROPPED, type StrategicRow } from "./strategic-data.ts";
import { IMPORTANCE, MATERIAL_IDS } from "./strategic-importance.ts";
import { allRecipients, biggestAction, byMaterial, capNow, closeOnOrAfter, firstAction, moveSince, newAwardBodies, newAwardsFrom, passes, shareOfCap, sortRows, tableRow, totalOf, usdShort, AWARD_GROUPS, AWARD_NAMES_PER_SEARCH } from "./strategic.ts";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

test("every row is dated, listed on a US exchange, sourced on every action, and names known materials", () => {
  const tickers = new Set<string>();
  for (const r of STRATEGIC) {
    assert.ok(!tickers.has(r.ticker), `${r.ticker} listed twice`);
    tickers.add(r.ticker);
    assert.equal(r.checked, STRATEGIC_CHECKED);
    assert.ok(["NYSE", "Nasdaq", "NYSE American", "OTC"].includes(r.exchange));
    assert.ok(r.materials.length > 0 && r.materials.every((m) => IMPORTANCE[m]), r.ticker);
    assert.ok(r.actions.length > 0, `${r.ticker} has no government action`);
    for (const a of r.actions) {
      assert.match(a.date, ISO, `${r.ticker} ${a.what}`);
      assert.ok(a.date <= STRATEGIC_CHECKED, `${r.ticker} action dated after the check`);
      assert.ok(a.sources.length > 0 && a.sources.every((s) => /^https:\/\//.test(s.url) && s.name), `${r.ticker} ${a.what} has no source`);
      assert.ok(a.amount == null || (Number.isFinite(a.amount) && a.amount > 0));
      if (a.paid != null) assert.ok(a.amount != null && a.paid <= a.amount + 1, `${r.ticker} paid more than the award`);
    }
    assert.ok(r.recipients.length > 0);
  }
  assert.ok(STRATEGIC.some((r) => r.ticker === "LAC"), "the model row (Lithium Americas) is on the list");
});

test("OTC rows are listed only with $25 million or more of confirmed federal money", () => {
  for (const r of STRATEGIC.filter((x) => x.exchange === "OTC")) assert.ok(totalOf(r) >= 25e6, r.ticker);
});

test("a superseded loan commitment is shown but not counted, and draws never add to a loan", () => {
  const ionr = STRATEGIC.find((r) => r.ticker === "IONR")!;
  assert.equal(totalOf(ionr), 968_000_000);
  assert.equal(firstAction(ionr)?.date, "2023-01-11");
  assert.equal(biggestAction(ionr)?.amount, 968_000_000);
  const lac = STRATEGIC.find((r) => r.ticker === "LAC")!;
  assert.equal(totalOf(lac), 1_970_000_002 + 11_813_395);
  assert.equal(lac.stakePct, 5);
});

test("the dropped list says why each candidate is out, and none of them is on the list", () => {
  assert.ok(STRATEGIC_DROPPED.length > 0);
  for (const d of STRATEGIC_DROPPED) assert.ok(d.why.length > 10);
  assert.ok(!STRATEGIC.some((r) => ["NB", "METC", "ELVR", "FCX"].includes(r.ticker)));
});

test("every material has its official status, an import figure or a stated reason, and a sentence", () => {
  for (const id of MATERIAL_IDS) {
    const m = IMPORTANCE[id];
    assert.equal(m.id, id);
    assert.ok(m.usgs2025 && m.doe);
    assert.ok(m.importText.length > 0 && m.sentence.length > 20);
    assert.ok(m.importPct == null || (m.importPct > 0 && m.importPct <= 100));
    assert.match(m.source, /^https:\/\/(pubs\.usgs\.gov|www\.usgs\.gov)/);
  }
  assert.equal(IMPORTANCE.antimony.importPct, 91);
  assert.equal(IMPORTANCE.graphite.importPct, 100);
  assert.equal(IMPORTANCE.uranium.importPct, null);
});

test("the close on the first action's day, or the next trading day, and only inside the history read", () => {
  const days = ["2024-03-11", "2024-03-12", "2024-03-14"];
  const closes = [3, 4, 5];
  assert.deepEqual(closeOnOrAfter(days, closes, "2024-03-12"), { day: "2024-03-12", close: 4 });
  assert.deepEqual(closeOnOrAfter(days, closes, "2024-03-13"), { day: "2024-03-14", close: 5 });
  assert.equal(closeOnOrAfter(days, closes, "2020-01-01"), null, "older than the history: no base");
  assert.equal(closeOnOrAfter(days, closes, "2024-03-15"), null);
  assert.equal(closeOnOrAfter([], [], "2024-03-12"), null);
});

test("moves, market value and the money's share of it", () => {
  assert.equal(moveSince(4, 5), 0.25);
  assert.equal(moveSince(null, 5), null);
  assert.equal(moveSince(0, 5), null);
  assert.equal(capNow(100e6, 2, 3), 150e6);
  assert.equal(capNow(100e6, null, 3), 100e6, "no price at the build: the build's figure");
  assert.equal(capNow(null, 2, 3), null);
  assert.equal(shareOfCap(50e6, 100e6), 0.5);
  assert.equal(shareOfCap(0, 100e6), null);
});

test("sorts put missing figures last and filters by material and support", () => {
  const rows = STRATEGIC.map((r, i) => tableRow(r, { price: 10, change: 0, cap: i % 2 ? 1e9 : null, base: i % 3 ? { day: "2025-01-02", close: 5 + i } : null }));
  const byMoney = sortRows(rows, "money");
  for (let i = 1; i < byMoney.length; i++) assert.ok(byMoney[i - 1].total >= byMoney[i].total);
  const byShare = sortRows(rows, "share");
  const firstMissing = byShare.findIndex((r) => r.share == null);
  assert.ok(firstMissing > 0 && byShare.slice(firstMissing).every((r) => r.share == null));
  const byMove = sortRows(rows, "move");
  assert.ok(byMove[byMove.length - 1].move == null);
  const rel = sortRows(rows, "reliance");
  assert.ok((rel[0].reliance ?? 0) >= (rel[rel.length - 1].reliance ?? 0));
  const antimony = rows.filter((r) => passes(r, { material: "antimony", kind: "all" }));
  assert.deepEqual(antimony.map((r) => r.row.ticker).sort(), ["PPTA", "UAMY"]);
  const equity = rows.filter((r) => passes(r, { material: "all", kind: "equity" }));
  assert.ok(equity.every((r) => r.row.actions.some((a) => a.kind === "equity")) && equity.length >= 3);
});

test("by material: ranked by import reliance, companies counted under each of their materials", () => {
  const s = byMaterial();
  assert.equal(s[0].importPct, 100);
  for (let i = 1; i < s.length; i++) assert.ok((s[i - 1].importPct ?? -1) >= (s[i].importPct ?? -1));
  const lithium = s.find((m) => m.id === "lithium")!;
  assert.ok(lithium.tickers.includes("LAC") && lithium.tickers.includes("IONR"));
  assert.equal(lithium.money, STRATEGIC.filter((r) => r.materials.includes("lithium")).reduce((t, r) => t + totalOf(r), 0));
});

test("new awards: exact recipient match, known awards and strangers ignored, each award once", () => {
  const rows: StrategicRow[] = [{ ...STRATEGIC.find((r) => r.ticker === "UAMY")! }];
  const answer = {
    results: [
      { "Recipient Name": "UNITED STATES ANTIMONY CORPORATION", "Award Amount": 29978736, generated_internal_id: "CONT_AWD_SP800026F0030_9700_SP800025D0007_9700", "Start Date": "2026-06-26", "Awarding Agency": "Department of Defense", Description: "ANTIMONY METAL DO 4" },
      { "Recipient Name": "United States Antimony Corporation", "Award Amount": 5_000_000, generated_internal_id: "CONT_AWD_NEW1", "Start Date": "2026-12-20", "Awarding Agency": "Department of Defense", Description: "ANTIMONY   METAL DO 5" },
      { "Recipient Name": "ANTIMONY TRADERS LLC", "Award Amount": 9, generated_internal_id: "CONT_AWD_OTHER", "Start Date": "2026-12-20" },
    ],
  };
  const loans = { results: [{ "Recipient Name": "UNITED STATES ANTIMONY CORPORATION", "Loan Value": 7_000_000, generated_internal_id: "ASST_NON_LOAN1", "Issued Date": "2026-12-21", "Awarding Agency": "EXIM" }, { "Recipient Name": "UNITED STATES ANTIMONY CORPORATION", "Award Amount": 1, generated_internal_id: "CONT_AWD_NEW1" }] };
  const out = newAwardsFrom([answer, loans, null, { detail: "error" }], rows);
  assert.deepEqual(Object.keys(out), ["UAMY"]);
  assert.deepEqual(out.UAMY.map((a) => a.id), ["ASST_NON_LOAN1", "CONT_AWD_NEW1"]);
  assert.equal(out.UAMY[1].description, "ANTIMONY METAL DO 5");
  assert.equal(out.UAMY[0].date, "2026-12-21");
  assert.match(out.UAMY[0].link, /^https:\/\/www\.usaspending\.gov\/award\//);
});

test("the search bodies ask each award group for every listed recipient since the check date, at most 8 names a search", () => {
  // USAspending answers 503 to a search naming more than about 10 recipients (2026-12-13: 8 names 200; 12, 16, 22
  // and all 29 names 503), so every collector run since the list grew failed its award check (debugall A4).
  assert.equal(AWARD_GROUPS.length, 3);
  assert.ok(AWARD_NAMES_PER_SEARCH <= 8);
  for (const g of AWARD_GROUPS) {
    const bodies = newAwardBodies(g, "2026-12-20").map((x) => JSON.parse(x));
    assert.equal(bodies.length, Math.ceil(allRecipients().length / AWARD_NAMES_PER_SEARCH));
    const names: string[] = [];
    for (const b of bodies) {
      assert.ok(b.filters.recipient_search_text.length >= 1 && b.filters.recipient_search_text.length <= AWARD_NAMES_PER_SEARCH, `${b.filters.recipient_search_text.length} names in one search`);
      assert.deepEqual(b.filters.award_type_codes, g.codes);
      assert.deepEqual(b.filters.time_period, [{ start_date: STRATEGIC_CHECKED, end_date: "2026-12-20" }]);
      assert.ok(b.fields.includes(g.amountField) && b.fields.includes("generated_internal_id"));
      names.push(...b.filters.recipient_search_text);
    }
    assert.deepEqual(names, allRecipients(), "every listed recipient once, in order");
  }
});

test("money in words", () => {
  assert.equal(usdShort(1_970_000_002), "$1.97 billion");
  assert.equal(usdShort(17_827_787), "$17.8 million");
  assert.equal(usdShort(400_000_000), "$400 million");
  assert.equal(usdShort(null), "–");
});
