import assert from "node:assert/strict";
import { test } from "node:test";
import { chartRows } from "../chart-rows.ts";
import { withLaterClaims } from "../macro-extra.server.ts";
import { withDirectSales, type Auction } from "../outside/treasury-auctions.ts";
import { sessionMissing } from "../prev-close.ts";
import { centRounded, dividendCause, dividendSubjects } from "../reconcile/wider.ts";
import { reconcileKind, symbolKey } from "../reconcile/reconcile.ts";
import { oncePerPayment, unmatchedPayments } from "./dividend-lists.ts";
import { fillHoles, packApart, packHoles } from "./pack-holes.ts";
import { withMissing, type DivRow } from "../dividends.ts";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { addScanDays, readPacks, writePacks } from "../screener-every.server.ts";
import { runPipeline7 } from "../pipeline7/run.server.ts";
import { readDividendGaps } from "./dividend-gaps.server.ts";

aliasImports({ "@/lib/db": DB_STUB });

// The dividend pairs, the repeats and VSH's closes of 2026-11-18, 11-19 are stored rows read 2026-12-21 at 12:30Z
// (closes_daily, dividend_profiles, marketstack_dividends, marketstack_splits); the rest are made up to test the rule.

test("VSH: the session its stored closes lack is filled when the closes either side agree, and only then", () => {
  const pack = { d: ["2026-11-17", "2026-11-18", "2026-11-20", "2026-11-23"], c: [25.4, 25.19, 24.9, 25], v: [1, 2, 3, 4] };
  assert.deepEqual(packHoles(pack), ["2026-11-19"]);
  const closes = new Map([["2026-11-18", 25.19], ["2026-11-19", 25.05], ["2026-11-20", 24.9]]);
  const got = fillHoles(pack, packHoles(pack), closes);
  assert.deepEqual(got.filled, ["2026-11-19"]);
  assert.deepEqual(got.pack.d, ["2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-23"]);
  assert.deepEqual(got.pack.c, [25.4, 25.19, 25.05, 24.9, 25]);
  assert.deepEqual(got.pack.v, [1, 2, null, 3, 4]);
  // Another share basis on one side: left as it was, and counted.
  const other = new Map([["2026-11-18", 50.38], ["2026-11-19", 50.1], ["2026-11-20", 24.9]]);
  assert.deepEqual(fillHoles(pack, packHoles(pack), other).filled, []);
  assert.deepEqual(packApart(pack, other), [{ day: "2026-11-18", pack: 25.19, daily: 50.38 }]);
  // Thanksgiving (2026-11-26) is no hole.
  assert.deepEqual(packHoles({ d: ["2026-11-25", "2026-11-27"], c: [1, 1], v: [null, null] }), []);
});

test("a payment listed on two sessions in a row is one payment, on the later day", () => {
  const bap = [{ day: "2019-05-10", amount: 8.4 }, { day: "2020-04-08", amount: 8.803 }, { day: "2020-04-09", amount: 8.803 }, { day: "2021-10-18", amount: 1.26 }];
  assert.deepEqual(oncePerPayment(bap).map((e) => e.day), ["2019-05-10", "2020-04-09", "2021-10-18"]);
  const au = [{ day: "2024-03-13", amount: 0.19 }, { day: "2024-03-14", amount: 0.19 }];
  assert.deepEqual(oncePerPayment(au).map((e) => e.day), ["2024-03-14"]);
  // Across a weekend it is still the session before; two different amounts, or a session between, are two payments.
  assert.equal(oncePerPayment([{ day: "2026-12-11", amount: 1 }, { day: "2026-12-14", amount: 1 }]).length, 1);
  assert.equal(oncePerPayment([{ day: "2026-12-10", amount: 1 }, { day: "2026-12-14", amount: 1 }]).length, 2);
  assert.equal(oncePerPayment([{ day: "2026-12-11", amount: 1 }, { day: "2026-12-14", amount: 1.1 }]).length, 2);
  // A weekly payer keeps everything.
  const weekly = ["2026-11-06", "2026-11-13", "2026-11-20", "2026-11-23", "2026-12-01"].map((day) => ({ day, amount: 0.1 }));
  assert.equal(oncePerPayment(weekly).length, 5);
});

const paid = (days: string[]) => days.map((day) => ({ day, amount: 1 }));
test("payments Yahoo's list lacks are named, and a payer is not called overdue for one", () => {
  const hmc = [{ day: "2025-03-28", amount: 0.68 }];
  assert.deepEqual(unmatchedPayments(hmc, paid(["2025-09-29", "2026-03-30", "2026-03-31", "2026-09-30"]), "2026-12-20").map((e) => e.day), ["2026-03-31", "2026-09-30"], "older than a year is left out, and two ex-days a day apart are one payment");
  assert.deepEqual(unmatchedPayments([{ day: "2026-03-28", amount: 1 }], paid(["2026-03-31"]), "2026-12-20"), []);
  const row = { lastDay: "2026-03-30", traps: ["late", "cut"] } as unknown as DivRow;
  assert.deepEqual(withMissing(row, { days: ["2026-09-30"] }).traps, ["missing", "cut"]);
  assert.deepEqual(withMissing(row, { days: ["2026-01-05"] }).traps, ["missing", "late", "cut"]);
  assert.equal(withMissing(row, null), row);
});

test("the nine unexplained dividend pairs: seven are settled, AU and ELPC stay unexplained", () => {
  const rows = [
    { s: "SCCO", lastDay: "2026-08-11", lastAmt: 1.076238 }, { s: "CBSH", lastDay: "2026-12-01", lastAmt: 0.262 }, { s: "EMBJ", lastDay: "2026-09-23", lastAmt: 0.04125 },
    { s: "BAP", lastDay: "2026-05-18", lastAmt: 14.276 }, { s: "GRFS", lastDay: "2026-12-03", lastAmt: 0.162 }, { s: "RCI", lastDay: "2026-12-08", lastAmt: 0.351 }, { s: "HMC", lastDay: "2025-03-28", lastAmt: 0.712 },
    { s: "AU", lastDay: "2026-11-27", lastAmt: 0.71 }, { s: "ELPC", lastDay: "2026-12-02", lastAmt: 0.199 },
  ];
  const ms = [["SCCO", 1.1], ["CBSH", 0.275], ["EMBJ", 0.17], ["BAP", 1.46], ["GRFS", 0.17], ["RCI", 0.36], ["HMC", 0.7], ["AU", 1.3], ["ELPC", 0.11]].map(([symbol, amount]) => ({ symbol: String(symbol), ex_day: rows.find((r) => r.s === symbol)!.lastDay, amount: Number(amount) }));
  const splits = new Map([["SCCO", [{ day: "2026-08-11", ratio: 1.012 }, { day: "2026-11-03", ratio: 1.01 }]], ["EMBJ", [{ day: "2026-11-16", ratio: 4 }]]]);
  const stock = new Map([["CBSH", [{ day: "2026-12-01", ratio: 1.05 }]]]);
  const subs = dividendSubjects(rows, ms, symbolKey, splits, stock);
  const kind = reconcileKind("dividend-amount", subs, 20, { agrees: centRounded, causeOf: dividendCause });
  assert.deepEqual([kind.compared, kind.apart], [9, 6]);
  const why = (s: string) => dividendCause(subs.find((x) => x.subject === s)!);
  assert.match(why("BAP"), /ten times/);
  for (const s of ["GRFS", "RCI", "HMC"]) assert.match(why(s), /foreign payment/, s);
  for (const s of ["AU", "ELPC"]) assert.equal(why(s), "unexplained", s);
  // A stock dividend on the day changes nothing where the two already agree.
  const same = dividendSubjects([{ s: "X", lastDay: "2026-12-01", lastAmt: 0.5 }], [{ symbol: "X", ex_day: "2026-12-01", amount: 0.5 }], symbolKey, new Map(), new Map([["X", [{ day: "2026-12-01", ratio: 1.05 }]]]));
  assert.equal(reconcileKind("dividend-amount", same).apart, 0);
});

test("a US stock's daily chart names the missing session instead of giving a two-session change", () => {
  const bar = (day: string, c: number) => ({ t: Date.parse(`${day}T14:30:00Z`), c });
  const bars = [bar("2026-12-15", 10), bar("2026-12-17", 11), bar("2026-12-18", 12.1)];
  const us = chartRows(bars, 60, { usSessions: true });
  assert.deepEqual([us[1].chg, us[1].noPrev], [null, "2026-12-16"]);
  assert.ok(Math.abs(us[2].chg! - 0.1) < 1e-9);
  assert.equal(chartRows(bars, 1, { usSessions: true })[0].noPrev, undefined);
  assert.ok(chartRows(bars, 60)[1].chg! > 0.09, "a coin or a foreign listing is as before");
  assert.equal(sessionMissing("2026-12-18", "2026-12-21"), null, "a weekend");
  assert.equal(sessionMissing("2025-01-08", "2025-01-10"), null, "2025-01-09: a day of mourning, no session");
  assert.equal(sessionMissing("2012-10-26", "2012-10-31"), null, "two days shut for a storm");
});

test("claims: FRED's later weeks are added and marked, the database's own weeks stay", () => {
  const own = [["2026-10-31", 210000], ["2026-11-07", 215000], ["2026-11-14", 221000], ["2026-11-21", 218000]].map(([weekEnded, sa]) => ({ weekEnded: String(weekEnded), sa: Number(sa), sa4: 1 }));
  const got = withLaterClaims(own, [{ d: "2026-11-21", v: 999 }, { d: "2026-11-28", v: 181000 }, { d: "2026-12-05", v: 193000 }]);
  assert.deepEqual(got.slice(-3), [own[3], { weekEnded: "2026-11-28", sa: 181000, sa4: 208750, via: "FRED" }, { weekEnded: "2026-12-05", sa: 193000, sa4: 203250, via: "FRED" }]);
  // Weeks missing between: no four-week average is made of them.
  assert.equal(withLaterClaims(own, [{ d: "2026-12-05", v: 193000 }]).at(-1)!.sa4, null);
  assert.deepEqual(withLaterClaims(own, []), own);
});

test("auctions: a sale with no result in the dataset takes TreasuryDirect's; a result there is never replaced", () => {
  const row = (over: Partial<Auction>): Auction => ({ kind: "note", term: "10-Year", remaining: "9-Year 11-Month", flavour: null, reopening: true, auctionDate: "2026-12-09", issueDate: null, announcedDate: null, closes: null, rateKind: null, rate: null, investmentRate: null, bidToCover: null, offered: 39e9, accepted: null, indirectShare: null, dealerShare: null, directShare: null, hasResult: false, ...over });
  const sale = { security: "9-Year 11-Month Note", type: "Note", auctionDate: "2026-12-09", issueDate: "2026-12-15", offeringBn: 39, high: 4.2, highLabel: "yield" as const, investmentRate: null, bidToCover: 2.6, indirectShare: 0.7, reopening: true };
  const bill = { ...sale, security: "4-Week Bill", type: "Bill", auctionDate: "2026-12-17", high: 3.5, highLabel: "rate" as const, investmentRate: 3.56, reopening: false };
  const got = withDirectSales([row({})], [sale, bill, { ...sale, security: "30-Year Bond", high: null, highLabel: null }]);
  assert.equal(got.length, 2, "a sale with no result yet adds nothing");
  assert.deepEqual([got[0].term, got[0].rate, got[0].hasResult, got[0].via, got[0].accepted, Math.round(got[0].indirectShare!)], ["10-Year", 4.2, true, "TreasuryDirect", null, 70]);
  assert.deepEqual([got[1].kind, got[1].term, got[1].rateKind, got[1].rate, got[1].offered], ["bill", "4-Week", "discount", 3.5, 39e9]);
  const own = row({ hasResult: true, rate: 4.1 });
  assert.equal(withDirectSales([own], [sale])[0], own);
  const tips = withDirectSales([], [{ ...sale, security: "5-Year Note TIPS" }]);
  assert.equal(tips[0].flavour, "tips");
});

test("on the database: the pack-holes route counts and fills, the nightly scan step fills, and the dividend gaps are read", async () => {
  const sql = await migratedDb();
  // Yahoo's newest session here is 2026-12-18; VSH's pack lacks 2026-11-19.
  const pack = { d: ["2026-11-17", "2026-11-18", "2026-11-20", "2026-12-17"], c: [25.4, 25.19, 24.9, 26], v: [1, 2, 3, 4] };
  await writePacks(sql, [{ symbol: "VSH", pack, longRead: null, reseed: false }]);
  for (const [d, c] of [["2026-11-18", 25.19], ["2026-11-19", 25.05], ["2026-11-20", 24.9], ["2026-12-17", 26]]) await sql.query("insert into closes_daily (symbol, day, close, adj_factor, source) values ('VSH', $1::date, $2, 1, 'yahoo-spark')", [d, c]);
  const now = () => Date.parse("2026-12-21T12:40:00Z");
  const dry = (await runPipeline7(sql, new URLSearchParams("step=pack-holes&s=VSH"), now)) as { filled: number; written: number; examples: Array<{ filled: string[] }>; shown: Record<string, unknown[]> };
  assert.deepEqual([dry.filled, dry.written, dry.examples[0].filled], [1, 0, ["2026-11-19"]]);
  assert.equal(dry.shown.VSH.length, 4);
  assert.equal((await readPacks(sql, ["VSH"])).get("VSH")!.pack.d.length, 4, "a dry run writes nothing");
  assert.deepEqual(await runPipeline7(sql, new URLSearchParams("step=pack-holes&s=VSH&apply=1"), now), { error: "writes only in minutes 00-09 and 30-39 of the hour", wrote: false });
  await sql.query("insert into universe_names (symbol, name, venue, ms_symbol) values ('VSH', 'Vishay', 'listed', 'VSH')");
  await sql.query("insert into kv (key, value, at) values ('day-quotes', $1::jsonb, now())", [JSON.stringify({ day: "2026-12-18", rows: { VSH: [26.64, 26, 900] } })]);
  assert.equal(await addScanDays(sql), 1);
  const after = (await readPacks(sql, ["VSH"])).get("VSH")!.pack;
  assert.deepEqual(after.d, ["2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-12-17", "2026-12-18"]);
  assert.equal(after.c[2], 25.05);

  await sql.query("insert into marketstack_queue (symbol, ms_symbol, scope, rank) values ('HMC', 'HMC', 'us', 1), ('BAP', 'BAP', 'us', 2)");
  await sql.query("insert into marketstack_dividends (symbol, ex_day, amount) values ('HMC', '2025-03-28', 0.7), ('HMC', '2026-03-30', 0.62816), ('HMC', '2026-09-30', 0.805), ('BAP', '2026-05-18', 1.46)");
  const put = (s: string, ev: unknown) => sql.query("insert into dividend_profiles (symbol, read_at, ok, payer, source, months, events, splits) values ($1, '2026-12-20T03:00:00Z', true, true, 'Yahoo', '[]', $2::jsonb, '[]')", [s, JSON.stringify(ev)]);
  await put("HMC", [{ day: "2025-03-28", amount: 0.712 }]);
  await put("BAP", [{ day: "2020-04-08", amount: 8.803 }, { day: "2020-04-09", amount: 8.803 }, { day: "2026-05-18", amount: 14.276 }]);
  const gaps = (await readDividendGaps(sql)) as { repeats: { rows: unknown }; missing: { rows: unknown } };
  assert.deepEqual(gaps.repeats.rows, [{ symbol: "BAP", dropped: ["2020-04-08"] }]);
  assert.deepEqual(gaps.missing.rows, [{ symbol: "HMC", days: ["2026-03-30", "2026-09-30"], short: { ours: 0, both: 2 } }]);
});
