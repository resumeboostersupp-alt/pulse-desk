// earn10: a company named in a made-up sentence, the ordinary words that are names too, and what is counted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { NEEDED, TIES, counter, enough, nameList, namedIn, othersIn, shortName, tiesIn, type Count } from "./who-names.ts";

const LIST = nameList([
  ["ACME", "Acme Robotics Inc."], ["TGT", "Target Corporation"], ["GAP", "Gap Inc. (The)"], ["XYZ", "Block Inc. Class A"], ["V", "Visa Inc."], ["AMZN", "Amazon.com Inc."],
  ["WMT", "Walmart Inc."], ["LLY", "Eli Lilly and Company"], ["GOOGL", "Alphabet Inc."], ["GOOG", "Alphabet Inc."], ["WLK", "Westlake Corporation"], ["WLKP", "Westlake Chemical Partners LP"],
  ["USAU", "U.S. Gold Corp."], ["GSK", "GSK plc American Depositary Shares"], ["IES", "IES Holdings Inc."],
]);
const found = (s: string, self = "ACME") => namedIn(s, LIST, self).map((n) => `${n.symbol}${n.sure ? "" : "?"}`);

test("a name as others write it: no share class, no Inc., no The", () => {
  assert.deepEqual(["Target Corporation", "Gap Inc. (The)", "The Cigna Group", "Eli Lilly and Company", "GSK plc American Depositary Shares", "Merck & Company Inc.", "Patria Investments Limited Class A", "UDR Inc.", "Ordinary Folk Inc."].map(shortName),
    ["Target", "Gap", "Cigna", "Eli Lilly", "GSK", "Merck", "Patria Investments", "UDR", ""]);
});
test("another company is found once, by its longest name; the company itself and its parent are not", () => {
  assert.deepEqual(found("We sell to Walmart Inc., Amazon and Walmart's stores."), ["WMT", "AMZN"]);
  assert.deepEqual(found("Our license from Eli Lilly and Company ended; Google and Alphabet Inc. did not reply."), ["LLY", "GOOGL"]);
  assert.deepEqual(found("Acme Robotics Inc. grew."), []); assert.deepEqual(found("Westlake Corporation buys our ethylene.", "WLKP"), []); assert.deepEqual(found("Westlake Corporation buys our ethylene."), ["WLK"]);
  assert.deepEqual(found("Sales in the U.S. rose; the Walmarts of this world, Pre-Walmart and eGSK do not count."), []);
});
test("an ordinary word is a company only with its ending beside it", () => {
  assert.deepEqual(found("Target sales were met, the Gap narrowed, Block 7 was drilled and Visa rules changed."), ["TGT?", "GAP?", "XYZ?", "V?"]);
  assert.deepEqual(found("We sell to Target Corporation, Gap, Inc., Block, Inc. and Visa Inc."), ["TGT", "GAP", "XYZ", "V"]);
  assert.deepEqual(found("RemoteMore (the \"Target Company\") and Olde Gap, Inc. are others; The Gap, Inc. is not."), ["TGT?", "GAP"]); assert.deepEqual(found("Olde Gap, Inc. is another."), ["GAP?"]);
  assert.deepEqual(found("The IES program ended. Later, IES Holdings paid."), ["IES"]);
});
test("the words of a tie, and those of banks, mergers and courts apart", () => {
  assert.deepEqual(tiesIn("Walmart accounted for 21% of our net sales."), ["customer"]); assert.deepEqual(tiesIn("We buy chips under a supply agreement with GSK."), ["supplier"]);
  assert.deepEqual(tiesIn("A license agreement with GSK."), ["partner"]); assert.deepEqual(tiesIn("We compete with Amazon."), ["rival"]);
  assert.deepEqual(tiesIn("Our general partner approved a payment."), []); assert.deepEqual(othersIn("The credit agreement with the bank as administrative agent."), ["lender"]);
});
test("the count: a sentence that comes back each quarter counts once in what a lot could use, and at most two a company", () => {
  const c = counter(LIST);
  for (const q of ["June", "September"]) assert.ok(c.add("ACME", `Sales to Walmart rose in ${q}.`));
  c.add("ACME", "We compete with Amazon."); c.add("ACME", "A joint venture with GSK."); c.add("ACME", "Target sales were met."); c.add("ACME", "Walmart opened a shop."); c.add("ACME", "Nothing here."); c.add("", "We compete with Walmart."); c.add("ACME", "The bank Walmart owns is a lender.");
  const d = c.done();
  assert.deepEqual([d.sentences, d.naming, d.namingCompanies, d.onlyOrdinary, d.tied, d.tiedCompanies, d.usable, d.lot, d.pairs], [9, 7, 2, 1, 5, 2, 3, 3, 4]);
  assert.deepEqual(d.ties, { customer: 2, supplier: 0, partner: 1, rival: 2 }); assert.deepEqual(d.usableBy, { customer: 1, supplier: 0, partner: 1, rival: 2 }); assert.deepEqual(d.other, { lender: 1, deal: 0, court: 0, none: 1 }); assert.equal(enough(d), false);
  const full: Count = { ...d, lot: NEEDED.sentences, usableBy: { customer: NEEDED.aKind, supplier: NEEDED.aKind, partner: NEEDED.aKind, rival: NEEDED.aKind } }; assert.equal(enough(full), true); assert.equal(enough({ ...full, lot: NEEDED.sentences - 1 }), false);
  for (const t of TIES) assert.equal(enough({ ...full, usableBy: { ...full.usableBy, [t]: NEEDED.aKind - 1 } }), false, "each kind needs enough of its own");
});
