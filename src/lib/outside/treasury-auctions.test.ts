import { test } from "node:test";
import assert from "node:assert/strict";
import { AUCTIONS_URL, auctionsView, fetchAuctions, parseAuctions } from "./treasury-auctions.ts";

// Thirteen rows of the real answer from api.fiscaldata.treasury.gov on 2026-12-02 (of 100 asked for), unchanged
// except that the other rows were dropped. Every value is a string and a missing one is the string "null".
const FIXTURE = {
  data: [
    {"record_date":"2026-10-30","cusip":"91282CRR4","security_type":"Note","security_term":"5-Year","original_security_term":"5-Year","auction_date":"2026-10-22","issue_date":"2026-10-30","maturity_date":"2031-10-15","announcemt_date":"2026-10-15","high_yield":"null","high_discnt_rate":"null","high_investment_rate":"null","high_discnt_margin":"null","int_rate":"null","bid_to_cover_ratio":"null","offering_amt":"26000000000","total_accepted":"null","total_tendered":"null","comp_accepted":"null","indirect_bidder_accepted":"null","primary_dealer_accepted":"null","direct_bidder_accepted":"null","reopening":"No","floating_rate":"No","inflation_index_security":"Yes","cash_management_bill_cmb":"No","closing_time_comp":"01:00 PM"},
    {"record_date":"2026-10-23","cusip":"912810UX4","security_type":"Bond","security_term":"19-Year 10-Month","original_security_term":"20-Year","auction_date":"2026-10-21","issue_date":"2026-10-23","maturity_date":"2046-08-15","announcemt_date":"2026-10-15","high_yield":"null","high_discnt_rate":"null","high_investment_rate":"null","high_discnt_margin":"null","int_rate":"5.125000","bid_to_cover_ratio":"null","offering_amt":"13000000000","total_accepted":"null","total_tendered":"null","comp_accepted":"null","indirect_bidder_accepted":"null","primary_dealer_accepted":"null","direct_bidder_accepted":"null","reopening":"Yes","floating_rate":"No","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"01:00 PM"},
    {"record_date":"2026-10-22","cusip":"912797VA2","security_type":"Bill","security_term":"6-Week","original_security_term":"26-Week","auction_date":"2026-10-20","issue_date":"2026-10-22","maturity_date":"2026-12-03","announcemt_date":"2026-10-15","high_yield":"null","high_discnt_rate":"null","high_investment_rate":"null","high_discnt_margin":"null","int_rate":"null","bid_to_cover_ratio":"null","offering_amt":"95000000000","total_accepted":"null","total_tendered":"null","comp_accepted":"null","indirect_bidder_accepted":"null","primary_dealer_accepted":"null","direct_bidder_accepted":"null","reopening":"Yes","floating_rate":"No","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"11:30 AM"},
    {"record_date":"2026-10-22","cusip":"912797WV5","security_type":"Bill","security_term":"26-Week","original_security_term":"26-Week","auction_date":"2026-10-19","issue_date":"2026-10-22","maturity_date":"2027-04-22","announcemt_date":"2026-10-15","high_yield":"null","high_discnt_rate":"null","high_investment_rate":"null","high_discnt_margin":"null","int_rate":"null","bid_to_cover_ratio":"null","offering_amt":"82000000000","total_accepted":"null","total_tendered":"null","comp_accepted":"null","indirect_bidder_accepted":"null","primary_dealer_accepted":"null","direct_bidder_accepted":"null","reopening":"No","floating_rate":"No","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"11:30 AM"},
    {"record_date":"2026-10-20","cusip":"912797WF0","security_type":"Bill","security_term":"8-Week","original_security_term":"17-Week","auction_date":"2026-10-15","issue_date":"2026-10-20","maturity_date":"2026-12-15","announcemt_date":"2026-10-13","high_yield":"null","high_discnt_rate":"4.050000","high_investment_rate":"4.132000","high_discnt_margin":"null","int_rate":"null","bid_to_cover_ratio":"2.260000","offering_amt":"105000000000","total_accepted":"112075623300","total_tendered":"244853623300","comp_accepted":"102055227000","indirect_bidder_accepted":"47892307000","primary_dealer_accepted":"48345400000","direct_bidder_accepted":"5817520000","reopening":"Yes","floating_rate":"No","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"11:30 AM"},
    {"record_date":"2026-10-20","cusip":"912797WZ6","security_type":"Bill","security_term":"17-Week","original_security_term":"17-Week","auction_date":"2026-10-14","issue_date":"2026-10-20","maturity_date":"2027-02-16","announcemt_date":"2026-10-13","high_yield":"null","high_discnt_rate":"4.195000","high_investment_rate":"4.313000","high_discnt_margin":"null","int_rate":"null","bid_to_cover_ratio":"2.790000","offering_amt":"75000000000","total_accepted":"80054540100","total_tendered":"214414714400","comp_accepted":"73541490700","indirect_bidder_accepted":"39855200700","primary_dealer_accepted":"27777600000","direct_bidder_accepted":"5908690000","reopening":"No","floating_rate":"No","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"11:30 AM"},
    {"record_date":"2026-10-15","cusip":"912810UW6","security_type":"Bond","security_term":"29-Year 10-Month","original_security_term":"30-Year","auction_date":"2026-10-08","issue_date":"2026-10-15","maturity_date":"2056-08-15","announcemt_date":"2026-10-01","high_yield":"5.6180","high_discnt_rate":"null","high_investment_rate":"null","high_discnt_margin":"null","int_rate":"5.125000","bid_to_cover_ratio":"2.540000","offering_amt":"22000000000","total_accepted":"22522535300","total_tendered":"56435875700","comp_accepted":"21939603600","indirect_bidder_accepted":"15866059500","primary_dealer_accepted":"1490500000","direct_bidder_accepted":"4583044100","reopening":"Yes","floating_rate":"No","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"01:00 PM"},
    {"record_date":"2026-10-15","cusip":"91282CRF0","security_type":"Note","security_term":"9-Year 10-Month","original_security_term":"10-Year","auction_date":"2026-10-07","issue_date":"2026-10-15","maturity_date":"2036-08-15","announcemt_date":"2026-10-01","high_yield":"5.3000","high_discnt_rate":"null","high_investment_rate":"null","high_discnt_margin":"null","int_rate":"4.625000","bid_to_cover_ratio":"2.770000","offering_amt":"39000000000","total_accepted":"39926321900","total_tendered":"108995289900","comp_accepted":"38665438000","indirect_bidder_accepted":"31063238000","primary_dealer_accepted":"984000000","direct_bidder_accepted":"6618200000","reopening":"Yes","floating_rate":"No","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"01:00 PM"},
    {"record_date":"2026-10-15","cusip":"91282CRQ6","security_type":"Note","security_term":"3-Year","original_security_term":"3-Year","auction_date":"2026-10-06","issue_date":"2026-10-15","maturity_date":"2029-10-15","announcemt_date":"2026-10-01","high_yield":"4.9320","high_discnt_rate":"null","high_investment_rate":"null","high_discnt_margin":"null","int_rate":"4.875000","bid_to_cover_ratio":"2.620000","offering_amt":"58000000000","total_accepted":"59377561000","total_tendered":"153096023500","comp_accepted":"56995537500","indirect_bidder_accepted":"32826490000","primary_dealer_accepted":"6121437500","direct_bidder_accepted":"18047610000","reopening":"No","floating_rate":"No","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"01:00 PM"},
    {"record_date":"2026-10-01","cusip":"912797WJ2","security_type":"Bill","security_term":"52-Week","original_security_term":"52-Week","auction_date":"2026-09-29","issue_date":"2026-10-01","maturity_date":"2027-09-30","announcemt_date":"2026-09-24","high_yield":"null","high_discnt_rate":"4.400000","high_investment_rate":"4.616000","high_discnt_margin":"null","int_rate":"null","bid_to_cover_ratio":"3.070000","offering_amt":"54000000000","total_accepted":"59167062200","total_tendered":"171170537700","comp_accepted":"52606739500","indirect_bidder_accepted":"37284242000","primary_dealer_accepted":"12916972500","direct_bidder_accepted":"2405525000","reopening":"No","floating_rate":"No","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"11:30 AM"},
    {"record_date":"2026-09-30","cusip":"91282CRM5","security_type":"Note","security_term":"7-Year","original_security_term":"7-Year","auction_date":"2026-09-24","issue_date":"2026-09-30","maturity_date":"2033-09-30","announcemt_date":"2026-09-17","high_yield":"5.0850","high_discnt_rate":"null","high_investment_rate":"null","high_discnt_margin":"null","int_rate":"5.000000","bid_to_cover_ratio":"2.420000","offering_amt":"44000000000","total_accepted":"50624250500","total_tendered":"113215981000","comp_accepted":"43480804500","indirect_bidder_accepted":"24869544500","primary_dealer_accepted":"5447550000","direct_bidder_accepted":"13163710000","reopening":"No","floating_rate":"No","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"01:00 PM"},
    {"record_date":"2026-09-25","cusip":"91282CRD5","security_type":"Note","security_term":"1-Year 10-Month","original_security_term":"2-Year","auction_date":"2026-09-23","issue_date":"2026-09-25","maturity_date":"2028-07-31","announcemt_date":"2026-09-17","high_yield":"null","high_discnt_rate":"null","high_investment_rate":"null","high_discnt_margin":"0.040000","int_rate":"null","bid_to_cover_ratio":"2.630000","offering_amt":"28000000000","total_accepted":"28000087000","total_tendered":"73508324500","comp_accepted":"27989762500","indirect_bidder_accepted":"16537912500","primary_dealer_accepted":"11451850000","direct_bidder_accepted":"0","reopening":"Yes","floating_rate":"Yes","inflation_index_security":"No","cash_management_bill_cmb":"No","closing_time_comp":"11:30 AM"},
    {"record_date":"2026-09-30","cusip":"91282CRE3","security_type":"Note","security_term":"9-Year 10-Month","original_security_term":"10-Year","auction_date":"2026-09-17","issue_date":"2026-09-30","maturity_date":"2036-07-15","announcemt_date":"2026-09-10","high_yield":"2.6530","high_discnt_rate":"null","high_investment_rate":"null","high_discnt_margin":"null","int_rate":"2.375000","bid_to_cover_ratio":"2.240000","offering_amt":"19000000000","total_accepted":"21860454000","total_tendered":"45346430000","comp_accepted":"18883984000","indirect_bidder_accepted":"11164960000","primary_dealer_accepted":"2300024000","direct_bidder_accepted":"5419000000","reopening":"Yes","floating_rate":"No","inflation_index_security":"Yes","cash_management_bill_cmb":"No","closing_time_comp":"01:00 PM"},
  ],
  meta: { count: 13 },
};

const close = (a: number | null, b: number, eps = 0.01) => a != null && Math.abs(a - b) < eps;

test("parses the real shape: strings, the string \"null\", and each kind of rate", () => {
  const rows = parseAuctions(FIXTURE)!;
  assert.equal(rows.length, 13);
  assert.deepEqual(rows.map((r) => r.auctionDate), [...rows.map((r) => r.auctionDate)].sort().reverse(), "newest auction day first");

  const ten = rows.find((r) => r.auctionDate === "2026-10-07")!;
  assert.equal(ten.kind, "note");
  assert.equal(ten.term, "10-Year", "a reopened note is named by the term it was first sold with");
  assert.equal(ten.remaining, "9-Year 10-Month");
  assert.equal(ten.reopening, true);
  assert.equal(ten.rateKind, "yield");
  assert.equal(ten.rate, 5.3);
  assert.equal(ten.bidToCover, 2.77);
  assert.equal(ten.offered, 39_000_000_000);
  assert.equal(ten.accepted, 39_926_321_900);
  assert.ok(close(ten.indirectShare, 80.34) && close(ten.dealerShare, 2.54) && close(ten.directShare, 17.12));
  assert.ok(close(ten.indirectShare! + ten.dealerShare! + ten.directShare!, 100, 1e-6), "the three kinds of bidder add up to all of it");
  assert.equal(ten.hasResult, true);

  const bill = rows.find((r) => r.auctionDate === "2026-10-15")!;
  assert.equal(bill.kind, "bill");
  assert.equal(bill.term, "8-Week", "a bill is named by the time it has left, not the 17 weeks it was first sold for");
  assert.equal(bill.remaining, null);
  assert.equal(bill.rateKind, "discount");
  assert.equal(bill.rate, 4.05);
  assert.equal(bill.investmentRate, 4.132);

  const frn = rows.find((r) => r.auctionDate === "2026-09-23")!;
  assert.equal(frn.flavour, "frn");
  assert.equal(frn.rateKind, "margin");
  assert.equal(frn.rate, 0.04);
  assert.equal(frn.directShare, 0, "a published zero is a zero, not a gap");

  const tips = rows.find((r) => r.auctionDate === "2026-09-17")!;
  assert.equal(tips.flavour, "tips");
  assert.equal(tips.rate, 2.653);

  const announced = rows.find((r) => r.auctionDate === "2026-10-22")!;
  assert.equal(announced.hasResult, false);
  for (const key of ["rate", "rateKind", "bidToCover", "accepted", "indirectShare", "dealerShare", "directShare", "investmentRate"] as const) assert.equal(announced[key], null, `${key} is null with no result`);
  assert.equal(announced.offered, 26_000_000_000);
  assert.equal(announced.closes, "01:00 PM");
  assert.ok(!JSON.stringify(rows).includes("NaN"));
});

test("unknown shapes give null and bad rows are skipped", () => {
  for (const bad of [null, undefined, "x", 3, {}, { data: "no" }, { data: [] }, { data: [null, 5, { security_type: "Note" }] }]) assert.equal(parseAuctions(bad), null);
  const rows = parseAuctions({ data: [{ security_type: "CMB?", security_term: "3-Day", auction_date: "2026-10-01" }, { security_type: "Bill", security_term: "4-Week", auction_date: "10/01/2026" }, { security_type: "Bill", security_term: "4-Week", auction_date: "2026-10-01", bid_to_cover_ratio: "abc", offering_amt: "" }] })!;
  assert.equal(rows.length, 1, "an unknown security type and an unreadable day are left out");
  assert.equal(rows[0].bidToCover, null);
  assert.equal(rows[0].offered, null);
  assert.equal(rows[0].hasResult, false);
});

test("the view: newest results by kind, and announced sales split by whether their day has passed", () => {
  const rows = parseAuctions(FIXTURE)!;
  const late = auctionsView(rows, "2026-12-02")!;
  assert.deepEqual(late.bills.map((a) => a.auctionDate), ["2026-10-15", "2026-10-14", "2026-09-29"]);
  assert.deepEqual(late.notes.map((a) => a.auctionDate), ["2026-10-07", "2026-10-06", "2026-09-24", "2026-09-23", "2026-09-17"]);
  assert.deepEqual(late.bonds.map((a) => a.term), ["30-Year"]);
  assert.deepEqual(late.upcoming, [], "an announced sale whose day is past is not upcoming");
  assert.deepEqual(late.awaiting.map((a) => a.auctionDate), ["2026-10-22", "2026-10-21", "2026-10-20", "2026-10-19"]);
  assert.equal(late.newest, "2026-10-15");
  assert.equal(late.oldest, "2026-09-17");

  const early = auctionsView(rows, "2026-10-20")!;
  assert.deepEqual(early.upcoming.map((a) => a.auctionDate), ["2026-10-20", "2026-10-21", "2026-10-22"], "soonest first, today counts");
  assert.deepEqual(early.awaiting.map((a) => a.auctionDate), ["2026-10-19"]);
  assert.equal(auctionsView([], "2026-12-02"), null);
});

test("fetchAuctions makes one request, reports the status and never throws", async () => {
  const asked: string[] = [];
  const ok = await fetchAuctions(0, (async (url: string) => (asked.push(String(url)), new Response(JSON.stringify(FIXTURE), { status: 200 }))) as unknown as typeof fetch);
  assert.equal(ok.status, 200);
  assert.equal(ok.rows!.length, 13);
  assert.deepEqual(asked, [AUCTIONS_URL]);
  assert.ok(/^https:\/\/api\.fiscaldata\.treasury\.gov\//.test(AUCTIONS_URL) && AUCTIONS_URL.includes("sort=-auction_date"));
  assert.deepEqual(await fetchAuctions(0, (async () => new Response("slow down", { status: 429 })) as unknown as typeof fetch), { status: 429, rows: null });
  assert.deepEqual(await fetchAuctions(0, (async () => { throw new Error("offline"); }) as unknown as typeof fetch), { status: 0, rows: null });
  assert.deepEqual(await fetchAuctions(0, (async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch), { status: 0, rows: null });
});
