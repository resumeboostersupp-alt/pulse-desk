// Politicians' trades, the pure parts: the House index, the report parser, the filer match and the committee map.
// Saved House reports and congress-legislators excerpts in data/fixtures/congress/. No network.
//   node --experimental-strip-types --test src/lib/congress-trades.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractPdfText } from "./pdf-text.ts";
import { unzipEntry } from "./zip-entry.ts";
import { amountBounds, changeSince, daysBetween, looksScanned, nameIndex, parseHouseIndex, parsePtr, snapshotAt, splitAsset, tallyBuys, txOf, usDate } from "./congress-trades.ts";
import { JURISDICTION, congressOf, isLeadSeat, jurisdictionOf, leadershipOn, legislatorsFrom, matchFiler, overlapSeats, partyLetter, partyOn, seatsFrom, stateDistrict, tagsFor } from "./congress-committees.ts";

const bytes = (name: string) => new Uint8Array(readFileSync(new URL(`../../data/fixtures/congress/${name}`, import.meta.url)));
const json = (name: string) => JSON.parse(readFileSync(new URL(`../../data/fixtures/congress/${name}`, import.meta.url), "utf8"));
const report = (name: string) => parsePtr(extractPdfText(bytes(name)));

test("usDate turns m/d/yyyy into yyyy-mm-dd and refuses non-dates", () => {
  assert.equal(usDate("4/21/2026"), "2026-04-21");
  assert.equal(usDate("11/09/2026"), "2026-11-09");
  assert.equal(usDate("13/1/2026"), null);
  assert.equal(usDate("2026-04-21"), null);
});

test("the index zip: every row, typed; filing type P are the trade reports", () => {
  const txt = unzipEntry(bytes("2026FD.zip"), "2026FD.txt");
  assert.ok(txt);
  const all = parseHouseIndex(new TextDecoder().decode(txt!));
  assert.equal(all.length, 6);
  const ptr = all.filter((f) => f.filingType === "P");
  assert.deepEqual(
    ptr.map((f) => [f.docId, f.last, f.stateDst, f.filingDate]),
    [
      ["9116391", "Harshbarger", "TN01", "2026-10-27"],
      ["20024921", "Kustoff", "TN08", "2026-11-09"],
      ["20034836", "Pelosi", "CA11", "2026-06-23"],
      ["20034384", "Sewell", "AL07", "2026-04-21"],
    ],
  );
  assert.equal(ptr[3].first, "Terri A.");
  assert.equal(looksScanned("9116391"), true);
  assert.equal(looksScanned("20034384"), false);
  assert.equal(unzipEntry(bytes("2026FD.zip"), "2026FD.xml"), null);
});

test("amountBounds, splitAsset and txOf read the cells as filed", () => {
  assert.deepEqual(amountBounds("$15,001 - $50,000"), { lo: 15001, hi: 50000 });
  assert.deepEqual(amountBounds("Over $50,000,000"), { lo: 50000001, hi: null });
  assert.deepEqual(amountBounds("Spouse/DC Over $1,000,000"), { lo: 1000001, hi: null });
  assert.deepEqual(amountBounds("none"), { lo: null, hi: null });
  assert.deepEqual(splitAsset("Lam Research Corporation - Common Stock (LRCX) [ST]"), { asset: "Lam Research Corporation - Common Stock", ticker: "LRCX", code: "ST" });
  assert.deepEqual(splitAsset("Berkshire Hathaway Inc. (BRK.B) [ST]"), { asset: "Berkshire Hathaway Inc.", ticker: "BRK.B", code: "ST" });
  assert.deepEqual(splitAsset("US Treasury Bill [GS]"), { asset: "US Treasury Bill", ticker: null, code: "GS" });
  // A parenthesis that is not a ticker stays in the name.
  assert.deepEqual(splitAsset("Fund (Class 2) [MF]"), { asset: "Fund (Class 2)", ticker: null, code: "MF" });
  assert.equal(txOf("P"), "buy");
  assert.equal(txOf("S"), "sell");
  assert.equal(txOf("S (partial)"), "partial sale");
  assert.equal(txOf("E"), "exchange");
  assert.equal(txOf("X"), null);
});

test("an encrypted report: header and both rows exactly as filed", () => {
  const p = report("20034384.pdf");
  assert.equal(p.status, "text");
  assert.equal(p.filingId, "20034384");
  assert.equal(p.stateDst, "AL07");
  assert.equal(p.rows.length, 2);
  assert.deepEqual(
    p.rows.map((r) => [r.owner, r.ticker, r.code, r.assetType, r.tx, r.txDate, r.notifiedDate, r.amountLo, r.amountHi, r.filingStatus]),
    [
      ["self", "GEHC", "ST", "stock", "sell", "2026-03-25", "2026-03-26", 1001, 15000, "New"],
      ["self", "TPR", "ST", "stock", "sell", "2026-03-25", "2026-03-26", 15001, 50000, "New"],
    ],
  );
  // The cap-gains box is drawn, not written: never guessed.
  assert.ok(p.rows.every((r) => r.capGains === null));
});

test("an options report: spouse owner, option code, the description line kept", () => {
  const p = report("20034836.pdf");
  assert.equal(p.rows.length, 2);
  assert.deepEqual(
    p.rows.map((r) => [r.owner, r.ticker, r.assetType, r.tx, r.amountLo, r.amountHi]),
    [
      ["spouse", "INTC", "option", "buy", 1000001, 5000000],
      ["spouse", "UBER", "option", "buy", 500001, 1000000],
    ],
  );
  assert.match(p.rows[0].description ?? "", /call options with a strike price of \$50/);
});

test("an unencrypted report: joint owner and the account it sits in", () => {
  const p = report("20024921.pdf");
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].owner, "joint");
  assert.equal(p.rows[0].ticker, "WBD");
  assert.equal(p.rows[0].subholdingOf, "Fidelity Retail Account");
});

test("a 2022 report (older layout): lower-case header, full-word labels, the cap-gains box read", () => {
  const tesla = report("20020121.pdf");
  assert.equal(tesla.name, "Hon. Michael Garcia");
  assert.equal(tesla.rows.length, 2);
  assert.deepEqual(tesla.rows.map((r) => [r.ticker, r.tx, r.txDate, r.amountLo, r.filingStatus, r.capGains]), [
    ["TSLA", "buy", "2022-01-25", 15001, "New", false],
    ["TSLA", "buy", "2022-02-23", 15001, "New", false],
  ]);
  const wynn = report("20020135.pdf");
  assert.deepEqual(wynn.rows.map((r) => [r.ticker, r.tx, r.amount, r.subholdingOf, r.capGains]), [
    ["WYNN", "buy", "$50,001 - $100,000", "Iron Gate GA Brokerage Portfolio", false],
    ["WYNN", "sell", "$50,001 - $100,000", "Iron Gate GA Brokerage Portfolio", true],
  ]);
});

test("a scanned report is marked scanned with no rows (never guessed)", () => {
  const p = report("9116391.pdf");
  assert.equal(p.status, "scanned");
  assert.equal(p.rows.length, 0);
});

test("legislators, seats and the filer match", () => {
  const legs = legislatorsFrom(json("legislators-current.json"));
  // The senator in the excerpt served in the House in the 1990s: kept, but never matched to a 2026 House report.
  const house = legs.filter((l) => l.terms.some((t) => t.type === "rep"));
  assert.equal(house.length, 5);
  const sewell = matchFiler({ last: "Sewell", first: "Terri A.", stateDst: "AL07" }, house, "2026-04-21");
  assert.equal(sewell?.bioguide, "S001185");
  assert.equal(matchFiler({ last: "Pelosi", first: "Nancy", stateDst: "CA11" }, house, "2026-06-23")?.bioguide, "P000197");
  // Wrong state: no guess.
  assert.equal(matchFiler({ last: "Sewell", first: "Terri", stateDst: "GA07" }, house, "2026-04-21"), null);
  // Same state, wrong district, but first name matches: the redistricting rule finds her.
  assert.equal(matchFiler({ last: "Sewell", first: "Terri", stateDst: "AL02" }, house, "2026-04-21")?.bioguide, "S001185");
  // Same state, wrong district, different first name: unmatched.
  assert.equal(matchFiler({ last: "Sewell", first: "Robert", stateDst: "AL02" }, house, "2026-04-21"), null);
  // Out of office on the date: unmatched.
  assert.equal(matchFiler({ last: "Sewell", first: "Terri", stateDst: "AL07" }, house, "1990-01-01"), null);
  assert.equal(partyLetter(partyOn(sewell!, "2026-04-21")), "D");
  assert.equal(partyLetter(null), "–");
  assert.equal(leadershipOn(sewell!, "2026-04-21"), null);
  assert.deepEqual(stateDistrict("AK00"), { state: "AK", district: 0 });
  assert.deepEqual(stateDistrict("AKAL"), { state: "AK", district: 0 });
  assert.equal(stateDistrict("Alabama"), null);

  const seats = seatsFrom(json("committees-current.json"), json("committee-membership-current.json"));
  // Senate seats are left out; joint seats are kept.
  assert.equal(seats.has("C000127"), true, "joint seat kept");
  assert.ok(seats.get("C000127")!.every((s) => /^J/.test(s.code)));
  const harsh = seats.get("H001086")!;
  assert.ok(harsh.some((s) => s.code === "HSIF" && s.name === "Energy and Commerce"));
  assert.ok(harsh.some((s) => s.code === "HSIF14" && s.title === "Vice Chair"));
  assert.equal(harsh.some(isLeadSeat), false, "a subcommittee vice chair is not a lead seat");
  assert.equal(isLeadSeat({ code: "HSBA", committee: "HSBA", name: "Financial Services", title: "Chair" }), true);
  assert.equal(isLeadSeat({ code: "HSBA01", committee: "HSBA", name: "x", title: "Chair" }), false);
});

test("the committee map: tags, overlap, broad rows never count, crypto under digital assets", () => {
  assert.deepEqual(tagsFor("NOC", null, null).includes("defense"), true);
  assert.deepEqual(tagsFor("ZZZZ", "Industrials", "Military/Government/Technical"), ["defense"]);
  assert.deepEqual(tagsFor("ZZZZ", "Health Care", "Biotechnology: Pharmaceutical Preparations").includes("health"), true);
  assert.deepEqual(tagsFor("ABC", "Finance", "Something Else"), ["fintech"]);
  assert.deepEqual(tagsFor(null, null, null), []);
  const seats = seatsFrom(json("committees-current.json"), json("committee-membership-current.json"));
  const harsh = seats.get("H001086")!;
  // Energy and Commerce covers a drug maker; its subcommittees inherit the full committee's row.
  const health = overlapSeats(harsh, tagsFor("ZZZZ", "Health Care", null));
  assert.ok(health.includes("HSIF"));
  assert.ok(health.includes("HSIF14"));
  // Ways and Means is broad (taxes everything): never an overlap.
  const sewell = seats.get("S001185")!;
  assert.deepEqual(overlapSeats(sewell, tagsFor("ZZZZ", "Health Care", null)), []);
  assert.deepEqual(overlapSeats(sewell, ["defense", "banks", "health", "telecom"]), []);
  // Crypto: Financial Services covers digital assets.
  const fs = [{ code: "HSBA", committee: "HSBA", name: "Financial Services", title: null }];
  assert.deepEqual(overlapSeats(fs, [], "crypto"), ["HSBA"]);
  assert.deepEqual(overlapSeats(fs, []), []);
  // Every row explains itself; codes are unique.
  assert.ok(JURISDICTION.every((r) => r.why.length > 10));
  assert.equal(new Set(JURISDICTION.map((r) => r.code)).size, JURISDICTION.length);
  assert.equal(jurisdictionOf("HSWM")?.broad, true);
  assert.equal(jurisdictionOf("HSZZ"), null);
});

test("snapshots, Congress numbers and the small helpers", () => {
  assert.equal(congressOf("2026-04-21"), 119);
  assert.equal(congressOf("2025-01-02"), 118);
  assert.equal(congressOf("2025-01-03"), 119);
  assert.equal(congressOf("2022-06-30"), 117);
  const snaps = [
    { day: "2026-12-08", seats: { A: [["HSAS", null]] as Array<[string, string | null]> } },
    { day: "2027-02-01", seats: { A: [["HSBA", null]] as Array<[string, string | null]> } },
  ];
  assert.equal(snapshotAt(snaps, "2027-03-01", congressOf)?.snap.day, "2027-02-01");
  assert.equal(snapshotAt(snaps, "2027-01-15", congressOf)?.snap.day, "2026-12-08");
  // Before the first snapshot in the same Congress: the first one, marked not exact.
  assert.deepEqual(snapshotAt(snaps, "2026-06-01", congressOf), { snap: snaps[0], exact: false });
  // Before the first snapshot in an earlier Congress: nothing.
  assert.equal(snapshotAt(snaps, "2024-06-01", congressOf), null);
  assert.equal(daysBetween("2026-03-25", "2026-04-21"), 27);
  assert.equal(daysBetween(null, "2026-04-21"), null);
  assert.equal(changeSince(100, 110)!.toFixed(2), "0.10");
  assert.equal(changeSince(null, 110), null);
  const t = tallyBuys(
    [
      { tx: "buy", ticker: "A", pxDisclosed: 100, spyDisclosed: 100 },
      { tx: "buy", ticker: "B", pxDisclosed: 100, spyDisclosed: 100 },
      { tx: "sell", ticker: "A", pxDisclosed: 100, spyDisclosed: 100 },
      { tx: "buy", ticker: "C", pxDisclosed: null, spyDisclosed: 100 },
    ],
    (s) => ({ A: 120, B: 90, C: 50 })[s] ?? null,
    105,
  );
  assert.equal(t.buys, 3);
  assert.equal(t.priced, 2);
  assert.equal(t.beatSpy, 1);
  assert.ok(Math.abs(t.meanExcess!) < 1e-9);
  const names = nameIndex([
    ["AAPL", "Apple Inc. - Common Stock"],
    ["DUP1", "Same Name"],
    ["DUP2", "Same Name"],
  ]);
  assert.equal(names.get("apple inc. - common stock"), "AAPL");
  assert.equal(names.has("same name"), false, "an ambiguous name maps to nothing");
});
