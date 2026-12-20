import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseDebt, parseMts, parseRrp, parseSecured, parseSoma, parseTd, parseTga, trail } from "./outside/rates-feeds.ts";
import { loadRatesExtra } from "./rates-extra.server.ts";

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8"));
const near = (a: number | null | undefined, b: number, eps = 1e-6) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} ≈ ${b}`);

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  return (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
}

test("New York Fed: secured rates newest first, reverse repo in billions, SOMA with its four-week and year changes", () => {
  const s = parseSecured(fx("nyfed-sofr.json"))!;
  assert.deepEqual(s.map((r) => [r.date, r.rate]), [["2026-12-03", 3.93], ["2026-12-02", 3.99], ["2026-12-01", 4.02]]);
  assert.equal(s[0].volumeBn, 3298);
  assert.equal(parseSecured({}), null);
  const rrp = parseRrp(fx("nyfed-rrp.json"))!;
  assert.equal(rrp[0].date, "2026-12-04");
  near(rrp[0].acceptedBn, 0.504);
  const soma = parseSoma(fx("nyfed-soma.json"))!;
  assert.equal(soma.latest.date, "2026-12-02");
  near(soma.latest.totalBn, 6359.7696480674, 1e-6);
  assert.ok(soma.fourWeeksAgo && soma.fourWeeksAgo.date < soma.latest.date);
  assert.ok(soma.yearAgo == null || soma.yearAgo.date < soma.fourWeeksAgo.date);
});

test("Fiscal Data: TGA closing balance, debt to the penny, and the monthly deficit placed by line number", () => {
  const tga = parseTga(fx("fiscal-tga.json"))!;
  assert.equal(tga.latest.date, "2026-12-03");
  near(tga.latest.value, 888.126);
  assert.equal(tga.weekAgo, null, "the saved answer holds three days only");
  const t = trail([{ date: "2026-12-03", value: 3 }, { date: "2026-11-28", value: 2 }, { date: "2026-11-26", value: 1 }, { date: "2026-10-30", value: 0 }])!;
  assert.deepEqual([t.weekAgo?.date, t.monthAgo?.date], ["2026-11-26", "2026-10-30"]);
  const debt = parseDebt(fx("fiscal-debt.json"))!;
  assert.equal(debt.latest.date, "2026-12-03");
  near(debt.latest.value, 40809.29587088548, 1e-6);
  near(debt.heldByPublicBn, 33066.27732301421, 1e-6);
  const mts = parseMts(fx("fiscal-mts1.json"))!;
  assert.equal(mts.asOf, "2026-10-31");
  assert.equal(mts.fiscalYear, "FY 2027");
  assert.equal(mts.month?.month, "October");
  near(mts.month?.deficitBn, 773.00366648036 - 368.94011860277, 1e-6);
  near(mts.sameMonthLastYear?.deficitBn, 688.70409297207 - 404.3713489737, 1e-6);
  near(mts.priorFiscalYear?.deficitBn, 7395.89687127893 - 5403.32790559358, 1e-6);
  assert.equal(parseMts({ data: [] }), null);
});

test("TreasuryDirect: results newest first with the high rate or yield, bid-to-cover and indirect share; upcoming soonest first", () => {
  const done = parseTd(fx("td-auctioned.json"), "newest")!;
  const bill = done.find((a) => a.cusip === "912797WN3")!;
  assert.equal(bill.security, "4-Week Bill");
  assert.deepEqual([bill.auctionDate, bill.high, bill.highLabel, bill.investmentRate, bill.bidToCover, bill.reopening], ["2026-12-03", 4.1, "rate", 4.17, 2.96, true]);
  near(bill.indirectShare, 61299719500 / (61299719500 + 3763580000 + 27345060000));
  const note = done.find((a) => a.cusip === "91282CSA0")!;
  assert.deepEqual([note.high, note.highLabel], [4.708, "yield"]);
  assert.ok(done[0].auctionDate! >= done[done.length - 1].auctionDate!);
  const up = parseTd(fx("td-upcoming.json"), "soonest")!;
  assert.ok(up.length > 0 && up[0].auctionDate! <= up[up.length - 1].auctionDate!);
  assert.equal(up[0].high, null);
  assert.equal(parseTd({}, "soonest"), null);
});

test("the loader: every section from its own host, cached, and a refusal pauses only that host", async () => {
  const sql = await memory();
  const now = Date.parse("2026-12-05T18:00:00Z");
  const asked: string[] = [];
  let tdRefuses = false;
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetch = async (url: string) => {
    asked.push(url);
    if (url.includes("/rates/secured/")) return ok(fx("nyfed-sofr.json"));
    if (url.includes("/reverserepo/")) return ok(fx("nyfed-rrp.json"));
    if (url.includes("/soma/")) return ok(fx("nyfed-soma.json"));
    if (url.includes("operating_cash_balance")) return ok(fx("fiscal-tga.json"));
    if (url.includes("debt_to_penny")) return ok(fx("fiscal-debt.json"));
    if (url.includes("mts_table_1")) return ok(fx("fiscal-mts1.json"));
    if (url.includes("treasurydirect.gov")) return tdRefuses ? new Response("", { status: 451 }) : ok(fx(url.includes("upcoming") ? "td-upcoming.json" : "td-auctioned.json"));
    throw new Error(url);
  };
  const v = await loadRatesExtra(now, { sql, fetch });
  assert.equal(asked.length, 10);
  assert.equal(v.secured?.sofr?.[0].rate, 3.93);
  assert.equal(v.rrp?.[0].date, "2026-12-04");
  assert.equal(v.mts?.month?.month, "October");
  assert.ok(v.auctioned && v.upcoming);
  await loadRatesExtra(now + 10 * 60_000, { sql, fetch });
  assert.equal(asked.length, 10, "all fresh");
  tdRefuses = true;
  const v2 = await loadRatesExtra(now + 2.5 * 3600_000, { sql, fetch });
  assert.match(v2.meta.auctioned.note ?? "", /turned a request down/);
  assert.ok(v2.auctioned && v2.auctioned.length > 0, "old results kept");
  assert.equal(v2.meta.secured.note, null);
  const td = () => asked.filter((u) => u.includes("treasurydirect")).length;
  const n = td();
  tdRefuses = false;
  await loadRatesExtra(now + 8 * 3600_000, { sql, fetch });
  assert.equal(td(), n, "paused for a day");
});
