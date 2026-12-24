// audit16 formulas: the Polymarket fee at an exact half rounds up (the live value check's six 1e-7 mismatches); the
// cross-exchange gap and the one-winner fields after fees, by the site's functions and by plain SQL on stored rows.
//
//   node --experimental-strip-types --test src/lib/audit16/formulas.test.ts
import "../../../scripts/no-real-fetch.mjs"; // no request leaves the machine (scripts/fetch-guard.test.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import { crossLegs, fieldFee, legFee, pairBest } from "../bets-strategy.ts";

test("Polymarket's fee at an exact half rounds up, as the published rule and the database do (12-23 live check: 6 of 4,000 quotes 1e-7 off)", () => {
  // 100 x 0.05 x 0.037 x 0.963 = 0.178155 dollars: an exact half of the fifth decimal. Floating point holds 17815.4999...
  assert.equal(Math.round(100 * 0.05 * 0.037 * (1 - 0.037) * 1e5), 17815, "the old rule rounded the half down");
  assert.ok(Math.abs(legFee("polymarket", 0.037, 0.05, 100) - 0.0017816) < 1e-15, String(legFee("polymarket", 0.037, 0.05, 100)));
  // Not an exact half: unchanged either way.
  assert.equal(legFee("polymarket", 0.5, 0.02, 100), Math.round(100 * 0.02 * 0.25 * 1e5) / 1e5 / 100);
  assert.equal(legFee("polymarket", 0.61, 0.02, 1), Math.round(0.02 * 0.61 * 0.39 * 1e5) / 1e5);
  // Kalshi untouched (rounded up to the cent for the order).
  assert.equal(legFee("kalshi", 0.34, null, 100), Math.ceil(0.07 * 100 * 0.34 * 0.66 * 100 - 1e-9) / 100 / 100);
});

test("the cross gap: one way at most has a gap, and crossLegs' net is that gap less both one-contract fees", () => {
  const g = crossLegs(0.4, 0.42, null, 0.45, 0.47, 0.02);
  assert.equal(g.cheap, "kalshi");
  assert.ok(Math.abs(g.gap - 0.03) < 1e-12);
  assert.ok(Math.abs(g.net - (0.03 - legFee("kalshi", 0.42, null) - legFee("polymarket", 0.55, 0.02))) < 1e-12);
  const b = pairBest({ venue: "kalshi", bid: 0.4, ask: 0.42, feeRate: null }, { venue: "polymarket", bid: 0.45, ask: 0.47, feeRate: 0.02 }, 100)!;
  assert.equal(b.way, "yes here, no there");
});

test("a one-winner field pays its published fees: ten 11-cent Kalshi bids leave nothing (the list showed 3 cents a set); Polymarket legs are charged", () => {
  const ten = Array.from({ length: 10 }, () => ({ bid: 0.11, rate: null }));
  const old = 10 * 0.11 - 1 - 10 * 0.07 * 0.11 * 0.89;
  assert.ok(old > 0.03, `the old figure: ${old}`);
  assert.ok(Math.abs(fieldFee("kalshi", ten) - 0.1) < 1e-12, "a cent a leg, rounded up");
  assert.ok(!(10 * 0.11 - 1 - fieldFee("kalshi", ten) > 1e-12));
  // Polymarket: charged at the listed rate (was free), the 5% ceiling when no rate is stored, nothing at a listed 0.
  assert.ok(fieldFee("polymarket", [{ bid: 0.5, rate: 0.02 }]) > 0);
  assert.equal(fieldFee("polymarket", [{ bid: 0.5, rate: 0 }]), 0);
  assert.equal(fieldFee("polymarket", [{ bid: 0.5, rate: null }]), legFee("polymarket", 0.5, 0.05));
  assert.equal(fieldFee("kalshi", [{ bid: 0, rate: null }, { bid: 1, rate: null }]), 0, "no leg at 0 or 1");
});

test("the gap route on stored rows: the site's cross net, board pays and field net agree with plain SQL; the fields shown paying before are counted", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const closes = new Date(Date.now() + 20 * 86400_000).toISOString();
  const seen = new Date(Date.now() - 600_000).toISOString();
  const put = (venue: string, id: string, event: string, bid: number, ask: number, rate: number | null, key: string, exclusive = false) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, price, bid, ask, volume_day, fee_rate, match_key, closes_at, seen_at, exclusive) values ($1, $2, $3, $3, 'o', $4, $4, $5, 10, $6, $7, $8, $9, $10)`,
      [venue, id, event, bid, ask, rate, key, closes, seen, exclusive],
    );
  // Cross pairs: a gap Kalshi-cheap at the default rate, a gap Polymarket-cheap at a series rate and the ceiling, an exact-half fee, no gap.
  await put("kalshi", "K1", "ek1", 0.4, 0.42, null, "m1");
  await put("polymarket", "P1", "ep1", 0.45, 0.47, 0.02, "m1");
  await put("kalshi", "K2", "ek2", 0.6, 0.61, 0.035, "m2");
  await put("polymarket", "P2", "ep2", 0.55, 0.57, null, "m2");
  await put("kalshi", "K3", "ek3", 0.04, 0.05, null, "m3");
  await put("polymarket", "P3", "ep3", 0.036, 0.037, 0.05, "m3");
  await put("kalshi", "K4", "ek4", 0.5, 0.52, null, "m4");
  await put("polymarket", "P4", "ep4", 0.49, 0.51, 0.02, "m4");
  // Fields: ten 11c Kalshi legs (paying before, not now); three 36c Polymarket legs at 2%.
  for (let i = 0; i < 10; i++) await put("kalshi", `F${i}`, "field-k", 0.11, 0.12, null, "", true);
  for (let i = 0; i < 3; i++) await put("polymarket", `G${i}`, "field-p", 0.36, 0.37, 0.02, "", true);
  const { readGapCheck } = await import("./gap-recompute.server.ts");
  const r = (await readGapCheck(sql)).check;
  assert.equal(r.pairs, 4);
  assert.equal(r.gapped, 3);
  assert.deepEqual(r.mismatches, [], JSON.stringify(r.mismatches));
  assert.equal(r.fields.checked, 2);
  assert.deepEqual(r.fields.mismatches, [], JSON.stringify(r.fields.mismatches));
  assert.equal(r.fields.shownPayingBefore, 2, "both fields showed money left over under the old fee");
  // audit21 (owner yes 2026-12-24, one figure everywhere): a field is costed on 100 sets a leg, so the Kalshi field's
  // cent-a-leg minimum spreads over 100 contracts and it pays (eaten on one set, counted in eatenOnOne).
  assert.equal(r.fields.payingNow, 2, "both fields pay on 100 sets");
  assert.deepEqual(r.fields.examples.map((e) => e.event), []);
  assert.equal(r.fields.eatenOnOne, 1, "the Kalshi field is eaten on one set and pays on 100");
  // A planted fault is named: the compare step against a SQL figure a cent off.
  const { compareGaps } = await import("./gap-recompute.ts");
  const bad = compareGaps([{ kId: "a", pId: "b", kBid: 0.4, kAsk: 0.42, kRate: null, pBid: 0.45, pAsk: 0.47, pRate: 0.02, sqlNet1: 0.03, sqlPays100: 0 }], []);
  assert.deepEqual(bad.mismatches.map((m) => m.what), ["list net", "board pays"]);
});
