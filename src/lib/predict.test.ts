import assert from "node:assert/strict";
import { test } from "node:test";
import { accuracy } from "./accuracy-results.ts";
import { feeAt } from "./outside-ledger.ts";
import { leaderOf } from "./bets.ts";
import { AGREE_WITHIN, auditedBand, auditedChance, CLOSING_SOON_MS, FIRM_SPREAD, predict, STALE_QUOTE_MS, stampMs, THIN_SPREAD, type OutsideEvidence, type PredictInput } from "./predict.ts";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const LATER = "2026-12-10T12:00:00Z";
const near = (a: number | null | undefined, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} != ${b}`);

/** A yes-or-no question with one firm, live quote; `over` replaces any field. */
function yesNo(over: Partial<PredictInput> = {}, outcome: Partial<PredictInput["outcomes"][number]> = {}): PredictInput {
  return {
    venue: "polymarket",
    title: "Will it rain in Paris tomorrow?",
    closesAt: LATER,
    exclusive: false,
    outcomes: [{ id: "a", label: "Rain", price: 0.7, bid: 0.69, ask: 0.71, fresh: true, ...outcome }],
    now: NOW,
    ...over,
  };
}
const market = (chance: number, chanceFor = "Rain", id = "predictit") => ({ id, source: id, chance, chanceFor, method: "middle of the quote", comparable: true });
const model = (chance: number, chanceFor = "Rain", id = "espn-predictor") => ({ id, source: id, chance, chanceFor });

test("no priced outcome gives no prediction", () => {
  assert.equal(predict(yesNo({}, { price: null })), null);
  assert.equal(predict(yesNo({ outcomes: [] })), null);
});

test("a yes-or-no bet priced 70 is a Yes pick at the price, with its quote and its return after the fee", () => {
  const p = predict(yesNo())!;
  assert.equal(p.pick.label, "Yes");
  assert.equal(p.pick.no, false);
  assert.equal(p.pick.yesSide, true);
  assert.equal(p.basis, "price");
  near(p.chance, 0.7);
  near(p.price, 0.7);
  near(p.range!.low, 0.69);
  near(p.range!.high, 0.71);
  near(p.cost, 0.71);
  const fee = feeAt("polymarket", 0.71);
  near(p.fee, fee);
  near(p.returns, (1 - 0.71 - fee) / (0.71 + fee));
});

test("a long shot reads as a No pick, and every figure is turned to the No side", () => {
  const p = predict(yesNo({ venue: "kalshi" }, { price: 0.21, bid: 0.2, ask: 0.22 }))!;
  assert.equal(p.pick.label, "No");
  assert.equal(p.pick.no, true);
  assert.equal(p.pick.yesSide, false);
  near(p.chance, 0.79);
  near(p.range!.low, 0.78);
  near(p.range!.high, 0.8);
  // A "no" share is bought by selling "yes" at the bid.
  near(p.cost, 0.8);
  near(p.fee, feeAt("kalshi", 0.8));
  // An outside "yes" chance of 25 for the outcome is 75 for the No pick: 4 points off, so it agrees.
  const q = predict(yesNo({ venue: "kalshi", outside: [market(0.25)] }, { price: 0.21, bid: 0.2, ask: 0.22 }))!;
  const e = q.evidence.find((x): x is OutsideEvidence => x.kind === "outside")!;
  near(e.chance, 0.75);
  near(e.versus, 0.79);
  assert.equal(e.agrees, true);
  assert.equal(q.tier, "well supported");
});

test("the pick agrees with leaderOf, which the lists still use", () => {
  const cases: PredictInput[] = [
    yesNo({}, { price: 0.3, bid: 0.29, ask: 0.31 }),
    yesNo({ exclusive: true, outcomes: [{ label: "A", price: 0.2, bid: 0.19, ask: 0.21 }, { label: "B", price: 0.6, bid: 0.59, ask: 0.61 }] }),
    yesNo({ outcomes: [{ label: "Nuggets", other: "Pistons", price: 0.46, bid: 0.45, ask: 0.47 }] }),
  ];
  for (const c of cases) {
    const p = predict(c)!;
    const lead = leaderOf(c.outcomes.map((o) => ({ id: o.id ?? o.label, outcome: o.label, other: o.other ?? null, price: o.price, bid: o.bid, ask: o.ask })), c.exclusive)!;
    assert.equal(p.pick.label, lead.label);
    near(p.price, lead.chance);
    assert.equal(p.cost, lead.cost);
    assert.equal(p.pick.no, lead.against);
    assert.equal(p.pick.named, lead.named);
  }
});

test("in a one-winner field the pick is the highest-priced outcome, on its yes side", () => {
  const p = predict(yesNo({ exclusive: true, total: 3, outcomes: [{ label: "Ada", price: 0.25, bid: 0.24, ask: 0.26, fresh: true }, { label: "Bo", price: 0.62, bid: 0.61, ask: 0.63, fresh: true }, { label: "Cy", price: 0.1, bid: 0.09, ask: 0.11, fresh: true }] }))!;
  assert.equal(p.pick.label, "Bo");
  assert.equal(p.pick.named, true);
  assert.equal(p.pick.yesSide, true);
  near(p.chance, 0.62);
  near(p.cost, 0.63);
  const f = p.evidence.find((e) => e.kind === "field");
  assert.ok(f && f.kind === "field");
  near(f.sum, 0.97);
  assert.equal(f.whole, true);
  // The registered field scaling did not pass, so it is not applied.
  assert.equal(f.applied, null);
});

test("a field scaling is applied only where its registered test passed, and only on Polymarket with every outcome read", () => {
  const outcomes = [{ label: "Ada", price: 0.3, bid: 0.29, ask: 0.31, fresh: true }, { label: "Bo", price: 0.6, bid: 0.59, ask: 0.61, fresh: true }];
  const passed = { pass: true, enough: true, events: 500 };
  const p = predict(yesNo({ exclusive: true, outcomes, audit: { fieldCoherence: passed } }))!;
  assert.equal(p.basis, "field scaled");
  near(p.chance, 0.6 / 0.9);
  near(p.price, 0.6);
  assert.equal(predict(yesNo({ venue: "kalshi", exclusive: true, outcomes, audit: { fieldCoherence: passed } }))!.basis, "price");
  assert.equal(predict(yesNo({ exclusive: true, outcomes, total: 5, audit: { fieldCoherence: passed } }))!.basis, "price");
});

test("two named sides: the likelier is named; below 50 it is the second side, and figures turn", () => {
  const p = predict(yesNo({ outcomes: [{ label: "Nuggets", other: "Pistons", price: 0.46, bid: 0.45, ask: 0.47, fresh: true }] }))!;
  assert.equal(p.pick.label, "Pistons");
  assert.equal(p.pick.named, true);
  assert.equal(p.pick.no, false);
  assert.equal(p.pick.yesSide, false);
  near(p.chance, 0.54);
  near(p.cost, 0.55);
  const q = predict(yesNo({ outcomes: [{ label: "Nuggets", other: "Pistons", price: 0.56, bid: 0.55, ask: 0.57, fresh: true }] }))!;
  assert.equal(q.pick.label, "Nuggets");
  assert.equal(q.pick.yesSide, true);
});

test("a chance naming the second of two named sides is not turned around or compared", () => {
  const p = predict(yesNo({ outcomes: [{ label: "Nuggets", other: "Pistons", price: 0.46, bid: 0.45, ask: 0.47, fresh: true }], outside: [market(0.3, "Pistons")] }))!;
  const e = p.evidence.find((x): x is OutsideEvidence => x.kind === "outside")!;
  assert.equal(e.about, "nothing");
  assert.equal(e.gap, null);
  assert.equal(p.tier, "price only");
});

test("a missing ask: no two-sided quote, no cost for a yes pick, and the tier is thin or stale", () => {
  const p = predict(yesNo({}, { ask: null }))!;
  assert.equal(p.range, null);
  assert.equal(p.spread, null);
  assert.equal(p.cost, null);
  assert.equal(p.returns, null);
  assert.equal(p.tier, "thin or stale");
  // A "no" pick is bought at one minus the bid, so it keeps a cost without an ask.
  const q = predict(yesNo({}, { price: 0.2, bid: 0.19, ask: null }))!;
  near(q.cost, 0.81);
  assert.equal(q.tier, "thin or stale");
});

test("thin or stale: wide quote, stored quote, stopped outcome, closing within the hour", () => {
  assert.equal(predict(yesNo({ outside: [market(0.7)] }, { bid: 0.6, ask: 0.6 + THIN_SPREAD + 0.01 }))!.tier, "thin or stale");
  // A quote exactly THIN_SPREAD wide is not thin.
  assert.notEqual(predict(yesNo({}, { price: 0.65, bid: 0.6, ask: 0.6 + THIN_SPREAD }))!.tier, "thin or stale");
  const stored = predict(yesNo({ outside: [market(0.7)] }, { fresh: false, readAt: NOW - STALE_QUOTE_MS - 60000 }))!;
  assert.equal(stored.tier, "thin or stale");
  assert.ok(stored.why.some((w) => /stored/.test(w)));
  // A stored quote within the hour is current; the stored lists' own "YYYY-MM-DD HH:MM" UTC stamp is read.
  assert.equal(predict(yesNo({ outside: [market(0.7)] }, { fresh: false, readAt: "2026-12-01 11:30" }))!.tier, "well supported");
  assert.equal(predict(yesNo({ outside: [market(0.7)] }, { fresh: false, readAt: null }))!.tier, "thin or stale");
  assert.equal(predict(yesNo({ outside: [market(0.7)] }, { closed: true }))!.tier, "thin or stale");
  assert.equal(predict(yesNo({ outside: [market(0.7)], closed: true }))!.tier, "thin or stale");
  const soon = predict(yesNo({ outside: [market(0.7)], closesAt: new Date(NOW + CLOSING_SOON_MS - 60000).toISOString() }))!;
  assert.equal(soon.tier, "thin or stale");
  assert.ok(soon.why.some((w) => /within the hour/.test(w)));
  // Thin wins over contested: a shaky price cannot be contradicted.
  assert.equal(predict(yesNo({ outside: [market(0.3)] }, { ask: null }))!.tier, "thin or stale");
});

test("contested: a comparable market 5 points or more away, even when another agrees", () => {
  const p = predict(yesNo({ outside: [market(0.7 - AGREE_WITHIN)] }))!;
  assert.equal(p.tier, "contested");
  assert.equal(predict(yesNo({ outside: [market(0.71), market(0.8, "Rain", "smarkets")] }))!.tier, "contested");
  // 4.9 points is within.
  assert.equal(predict(yesNo({ outside: [market(0.749)] }))!.tier, "well supported");
  // The disagreeing source leads the evidence.
  const first = p.evidence[0];
  assert.equal(first.kind, "outside");
});

test("decimal noise never moves a rule's edge: 5 points made by subtraction still contests, 10 cents made by addition is not thin", () => {
  // 0.65 - 0.7 is -0.04999999999999993 in floating point: still 5 points.
  assert.equal(predict(yesNo({ outside: [market(0.65)] }))!.tier, "contested");
  assert.equal(predict(yesNo({ outside: [market(0.75)] }))!.tier, "contested");
  // A No pick: an outside "yes" of 0.35 against a "yes" price of 0.3 is 65 against 70 for No.
  assert.equal(predict(yesNo({ outside: [market(0.35)] }, { price: 0.3, bid: 0.29, ask: 0.31 }))!.tier, "contested");
  assert.notEqual(predict(yesNo({}, { price: 0.75, bid: 0.7, ask: 0.8 }))!.tier, "thin or stale");
  // A crossed quote (ask under bid) is not two-sided.
  assert.equal(predict(yesNo({}, { bid: 0.72, ask: 0.7 }))!.tier, "thin or stale");
  // A question already past its close is thin or stale too.
  assert.equal(predict(yesNo({ closesAt: new Date(NOW - 60000).toISOString() }))!.tier, "thin or stale");
});

test("well supported needs a firm quote; an agreeing market on a looser quote is price only", () => {
  assert.equal(predict(yesNo({ outside: [market(0.7)] }))!.tier, "well supported");
  const loose = predict(yesNo({ outside: [market(0.7)] }, { bid: 0.66, ask: 0.66 + FIRM_SPREAD + 0.02 }))!;
  assert.equal(loose.tier, "price only");
  assert.ok(loose.why.some((w) => /not firm/.test(w)));
});

test("price only: nothing comparable outside", () => {
  const p = predict(yesNo())!;
  assert.equal(p.tier, "price only");
  assert.equal(p.modelDisagrees, false);
});

test("a model or base rate disagreeing never contests the pick; it is flagged underneath", () => {
  const p = predict(yesNo({ outside: [model(0.4)] }))!;
  assert.equal(p.tier, "price only");
  assert.equal(p.modelDisagrees, true);
  const q = predict(yesNo({ outside: [model(0.4), market(0.71)] }))!;
  assert.equal(q.tier, "well supported");
  assert.equal(q.modelDisagrees, true);
});

test("comparability follows admitMark's allow-list when not given", () => {
  const reads = [
    { id: "manifold", source: "Manifold", chance: 0.3, chanceFor: "Rain" },
    { id: "predictit", source: "PredictIt", chance: 0.3, chanceFor: "Rain" }, // no method: a last trade
    { id: "open-meteo-ensemble", source: "Weather models", chance: 0.3, chanceFor: "Rain" },
  ];
  const p = predict(yesNo({ outside: reads }))!;
  assert.equal(p.tier, "price only");
  assert.equal(p.modelDisagrees, true);
  const q = predict(yesNo({ outside: [{ id: "predictit", source: "PredictIt", chance: 0.3, chanceFor: "Rain", method: "middle of a 4-cent quote" }] }))!;
  assert.equal(q.tier, "contested");
});

test("a read about another outcome or with no chance is listed, never counted", () => {
  const outcomes = [{ label: "Ada", price: 0.3, bid: 0.29, ask: 0.31, fresh: true }, { label: "Bo", price: 0.6, bid: 0.59, ask: 0.61, fresh: true }];
  const p = predict(yesNo({ exclusive: true, outcomes, outside: [market(0.1, "Ada"), { id: "wikipedia", source: "Wikipedia", label: "Polls", value: "Bo +4" }] }))!;
  assert.equal(p.tier, "price only");
  const other = p.evidence.find((x): x is OutsideEvidence => x.kind === "outside" && x.about === "another outcome")!;
  near(other.chance, 0.1);
  near(other.versus, 0.3);
  assert.ok(p.evidence.some((x) => x.kind === "outside" && x.about === "nothing" && x.chance == null));
  // An outcome label named twice is not matched.
  const twice = predict(yesNo({ exclusive: true, outcomes: [...outcomes, { label: "ada", price: 0.05, bid: 0.04, ask: 0.06 }], outside: [market(0.1, "Ada")] }))!;
  assert.ok(twice.evidence.some((x) => x.kind === "outside" && x.about === "nothing"));
});

test("the other exchange's stored middle is turned to the pick and compared", () => {
  const p = predict(yesNo({}, { price: 0.2, bid: 0.19, ask: 0.21, elsewhere: { venue: "kalshi", bid: 0.22, ask: 0.26 } }))!;
  const e = p.evidence.find((x) => x.kind === "other exchange");
  assert.ok(e && e.kind === "other exchange");
  near(e.chance, 0.76);
  near(e.gap, -0.04);
  assert.equal(e.agrees, false);
  // It is evidence, not a comparable source: the tier does not move.
  assert.equal(p.tier, "price only");
});

test("the audited band is looked up by the yes price and turned to the pick", () => {
  const band = auditedBand("polymarket", 0.2);
  const p = predict(yesNo({}, { price: 0.2, bid: 0.19, ask: 0.21 }))!;
  const a = p.evidence.find((x) => x.kind === "audit");
  if (band) {
    assert.ok(a && a.kind === "audit");
    near(a.came, 1 - band.band.came);
    assert.equal(a.band.from, band.band.from);
  } else assert.equal(a, undefined);
  assert.equal(auditedBand("nowhere", 0.5), null);
  // A band with fewer than 100 settled bets says nothing.
  for (const b of accuracy.polymarket.bands) if (b.n < 100) assert.equal(auditedBand("polymarket", b.from), null);
});

test("a registered correction, where one passed, sets the chance; none passes today", () => {
  assert.equal(auditedChance("polymarket", 0.3), accuracy.polymarket.use ? auditedChance("polymarket", 0.3) : null);
  const fake = structuredClone(accuracy);
  fake.polymarket.use = "recalibrated";
  fake.polymarket.corrections = [{ id: "recalibrated", b: 1, shifts: { all: 0.5 }, check: { bets: 1, blocks: 1, mean: 0, se: 0, t: 3 }, test: { bets: 1, blocks: 1, mean: 0, se: 0, t: 3 }, placebo: { check: 0, test: 0, pass: true }, enough: true, pass: true }];
  const yesCorrected = 1 / (1 + Math.exp(-(0.5 + Math.log(0.2 / 0.8))));
  const p = predict(yesNo({ audit: { accuracy: fake } }, { price: 0.2, bid: 0.19, ask: 0.21 }))!;
  assert.equal(p.basis, "corrected");
  near(p.chance, 1 - yesCorrected);
  near(p.price, 0.8);
});

test("the site's own record: loading, unreadable, too few, enough", () => {
  const bands = [{ from: 0.6, to: 0.75, n: 40, right: 0.7, said: 0.68, cost: 0.69, result: 0.01, t: 0.3 }];
  const kinds = (p: ReturnType<typeof predict>) => p!.evidence.filter((e) => e.kind === "record");
  assert.equal(kinds(predict(yesNo())).length, 0);
  assert.deepEqual(kinds(predict(yesNo({ audit: { record: "loading" } }))), [{ kind: "record", state: "loading" }]);
  assert.deepEqual(kinds(predict(yesNo({ audit: { record: null } }))), [{ kind: "record", state: "unread" }]);
  const enough = kinds(predict(yesNo({ audit: { record: { bands, since: "2026-11-01" } } })))[0];
  assert.equal(enough.kind === "record" && enough.state, "enough");
  const few = kinds(predict(yesNo({ audit: { record: { bands: [{ ...bands[0], n: 5 }], since: "2026-11-01" } } })))[0];
  assert.equal(few.kind === "record" && few.state, "too few");
});

test("stamps: ISO, epoch, and the stored lists' UTC minute", () => {
  assert.equal(stampMs("2026-12-01 11:30"), Date.parse("2026-12-01T11:30:00Z"));
  assert.equal(stampMs("2026-12-01T11:30:00Z"), Date.parse("2026-12-01T11:30:00Z"));
  assert.equal(stampMs(5), 5);
  assert.equal(stampMs(""), null);
  assert.equal(stampMs("nonsense"), null);
});

// ------------------------------------------------------------------ Kalshi's record for bets like this (archive atlas)

test("Kalshi's record for bets like this: the cell's sentence, stated for the pick's side, never moving the chance or tier", async () => {
  const { archiveAtlas } = await import("./archive-atlas-results.ts");
  const { atlasEvidence } = await import("./predict.ts");
  const cells = archiveAtlas.cells.filter((c) => c.shown && c.avgPrice != null && c.cameTrue != null);
  const seen = cells.find((c) => c.seen)!;
  const unseen = cells.find((c) => !c.seen)!;
  assert.ok(seen && unseen);
  const per100 = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);

  // A "yes" pick at 70 with an unseen cell: the cell as it is, in the fixed words.
  const base = yesNo({ venue: "kalshi" });
  const without = predict(base)!;
  const withCell = predict({ ...base, atlas: { a: unseen } })!;
  const e = withCell.evidence.find((x) => x.kind === "atlas");
  assert.ok(e && e.kind === "atlas");
  assert.equal(e.markets, unseen.markets);
  near(e.came, unseen.cameTrue as number);
  near(e.price, unseen.avgPrice as number);
  assert.equal(e.seen, false);
  assert.equal(e.sentence, `Bets like this came true ${per100(unseen.cameTrue as number)} in 100, priced ${per100(unseen.avgPrice as number)}, ${unseen.markets.toLocaleString("en-US")} past bets`);
  assert.equal(withCell.chance, without.chance);
  assert.equal(withCell.tier, without.tier);
  assert.deepEqual(withCell.why, without.why);
  assert.equal(withCell.basis, without.basis);

  // A "No" pick: the same bets stated for "no", the share and the price each one minus the cell's.
  const longShot = yesNo({ venue: "kalshi", atlas: { a: seen } }, { price: 0.21, bid: 0.2, ask: 0.22 });
  const noPick = predict(longShot)!;
  const n = noPick.evidence.find((x) => x.kind === "atlas");
  assert.ok(n && n.kind === "atlas");
  near(n.came, 1 - (seen.cameTrue as number));
  near(n.price, 1 - (seen.avgPrice as number));
  assert.equal(n.sentence, `Bets like this came true ${per100(1 - (seen.cameTrue as number))} in 100, priced ${per100(1 - (seen.avgPrice as number))}, ${seen.markets.toLocaleString("en-US")} past bets (includes bets used in an earlier test)`);
  const noWithout = predict({ ...longShot, atlas: undefined })!;
  assert.equal(noPick.chance, noWithout.chance);
  assert.equal(noPick.tier, noWithout.tier);
  assert.deepEqual(atlasEvidence(seen, false), n);

  // Only for Kalshi, only for the pick's own outcome, and nothing for a null cell.
  assert.equal(predict({ ...yesNo(), atlas: { a: unseen } })!.evidence.some((x) => x.kind === "atlas"), false);
  assert.equal(predict({ ...base, atlas: { b: unseen } })!.evidence.some((x) => x.kind === "atlas"), false);
  assert.equal(predict({ ...base, atlas: { a: null } })!.evidence.some((x) => x.kind === "atlas"), false);
  assert.equal(predict({ ...base, atlas: {} })!.evidence.some((x) => x.kind === "atlas"), false);
});
