// fund2: what a reader is shown on the tab "Hedge funds and other big investors" and on a stock's page, drawn from a made-up
// store with nothing, one quarter and two. The sentences at the top and the two dates beside the figures are tested here, and
// so is what must never stand there: a claim that somebody is a hedge fund, advice, an arrow, a score, a gain, a stock number.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Sql } from "../db.ts";
import { migratedDb } from "../test-pglite.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import * as C from "./changes.server.ts";
import { see } from "./basis.ts";
import { basisBetween, changesOf, noBasis, quarterFromPacks, shapeChanges, type PackedReport } from "./changes.ts";
import { madeStore } from "./made-store.ts";
import type { Move } from "./moves.ts";
import * as V from "./view.server.ts";
import * as W from "./view.ts";

tsxImports();
const Page = await import("../../components/funds-tab.tsx");
const draw = (c: unknown, props: object = {}) => wordsOf(renderToStaticMarkup(createElement(c as ComponentType<object>, props)));
const Q = "2026-09-30", B = "2026-06-30", NUMBER = /ZZ0\d{5}\d/, open = () => undefined;
const NEVER = /\bBUY\b|[▲▼↑↓→←➜]|\bscores?\b|\bgain(s|ed)?\b|\bprofit|\breturns?\b|\badvice\b|you should|smart money|follow/i;
const DATES = /[Aa]s of 30 Sep 2026, filed \d{1,2} (Oct|Nov) 2026/;

/** The lists put up without the job: the same steps, in one go. */
async function putUp(sql: Sql) {
  const d = await C.due(sql); assert.ok(d.go);
  const packs = (q: string) => sql<PackedReport>`select accession, cik, role, double_of, unit, encode(held, 'base64') as held from fund_reports where quarter = ${q}::date and held is not null order by accession`, refs = await C.refs(sql, Q), before = d.before ? await C.refs(sql, B) : [], b = quarterFromPacks(await packs(Q), refs), a = d.before ? quarterFromPacks(await packs(B), before) : null, seen = a && see(a, b), c = changesOf(a, b, a ? basisBetween(a, b, { split: Object.fromEntries(seen!.split), link: Object.fromEntries([...seen!.link].map(([s, l]) => [s, [l.to, l.f]])) }, new Map()) : noBasis()), { rows, blob } = shapeChanges(Q, d.before, c, refs, before, 0, { now: b.unfit, before: a?.unfit ?? [] });
  await C.storeChanges(sql, Q, rows); await C.storeTurned(sql, Q, c.turned); assert.equal((await C.storeLists(sql, Q, { print: d.print, rows: rows.length, blob })).ok, true);
  return { c, blob };
}
// the page is tested as it will stand once the lists are checked
V.LISTS_SHOWN.checked = true;
const home = async (sql: Sql) => { const h = await V.loadHome(sql); assert.ok(h.ready); return h; };
const body = (h: W.Home) => draw(Page.FundsBody, { home: h, fund: "", stock: "", open, back: open });

test("lists that nobody has checked are not shown, though they are stored", async () => {
  const { sql } = await madeStore({}); await putUp(sql); V.LISTS_SHOWN.checked = false;
  try { assert.deepEqual(await V.loadHome(sql), { ready: false }); assert.deepEqual(await V.search(sql, "made up"), { managers: [], stocks: [] }); assert.equal(await V.loadManager(sql, "1000"), null); assert.equal(await V.loadStock(sql, "1"), null); }
  finally { V.LISTS_SHOWN.checked = true; }
});

test("nothing read yet: one honest line, nothing on a stock's page, and nothing to find", async () => {
  const sql = await migratedDb(); assert.deepEqual(await V.loadHome(sql), { ready: false }); assert.equal(draw(Page.NothingYet), W.NOTHING_YET); assert.match(W.NOTHING_YET, /^We took the lists on this page down/);
  assert.equal(await V.loadStockLine(sql, "AAA"), null); assert.equal(await V.loadManager(sql, "1000"), null); assert.equal(await V.loadStock(sql, "1"), null); assert.deepEqual(await V.search(sql, "made up"), { managers: [], stocks: [] });
  // stored but with no lists made: still nothing
  const { sql: half } = await madeStore({ only: 1 }); assert.deepEqual(await V.loadHome(half), { ready: false });
});

test("one quarter: the two lists it allows, and no word of buying or selling as a figure", async () => {
  const { sql } = await madeStore({ only: 1 }); await putUp(sql); const h = await home(sql), page = body(h);
  assert.deepEqual(W.listsFor(h.stamp).map((l) => l.label), ["Most widely held", "Biggest bets"]); assert.match(page, /held by \d+/); assert.ok(page.includes(W.ONE_QUARTER)); assert.doesNotMatch(page, /\d+ bought|Most bought|New positions|a quarter earlier/); assert.ok(page.includes(W.topWords(h.stamp)) && page.includes(W.NOBODY));
  const m = (await V.loadManager(sql, h.managers[0].cik))!, one = draw(Page.ManagerPage, { v: m, open }); assert.equal(m.moves, null); assert.doesNotMatch(one, /first report|Bought more|swapped/); assert.match(one, DATES);
  const s = (await V.loadStock(sql, String(h.lists.stocks.widelyHeld![0].s)))!, two = draw(Page.StockPage, { v: s, open }); assert.equal(s.buyers, null); assert.doesNotMatch(two, /bought|sold|first report/i); assert.match(two, DATES);
});

test("two quarters: every figure on the page is the store's, with both dates beside it", async () => {
  const { sql, market } = await madeStore({}), { c } = await putUp(sql), h = await home(sql), page = body(h), t = market.truth;
  assert.deepEqual(W.listsFor(h.stamp).map((l) => l.label), ["Most bought", "Most sold", "New positions", "Closed positions", "Most widely held", "Biggest bets"]);
  assert.match(page, /What large managers of US stocks held at the end of September 2026, as they told the SEC up to 45 days later\. No short positions, no price paid, no day of purchase\. They may have sold since\./); assert.match(page, /We call nobody here a hedge fund yet/);
  assert.match(page, /Changes since 30 Jun 2026/); assert.ok((page.match(/As of 30 Sep 2026, filed \d+ Oct 2026 to \d+ Nov 2026/g) ?? []).length >= 2, "beside the list and beside the managers"); assert.ok(page.includes(W.MONEY_NOTE));
  // a manager's page: the same changes as in the lists, each in its own part
  for (const cik of ["1003", t.wrongUnit, t.parent]) {
    const m = (await V.loadManager(sql, cik))!, mine = c.moves.filter((x) => x.fund === cik), n = (k: string) => mine.filter((x) => x.told === k).length; assert.ok(m.moves, cik);
    for (const k of ["bought", "sold", "new", "closed"] as const) { assert.equal(m.moves[k].n, n(k), `${cik} ${k}`); const rows: W.Position[] = m.moves[k].rows; for (const r of rows) { const x: Move = mine.find((y) => y.s === r.s)!; assert.equal(r.told, x.told); assert.ok(Math.abs(r.change! - (x.now - x.before)) < 1e-6); if (x.money != null) assert.ok(Math.abs(r.money! - x.money) <= 1e-6 * Math.abs(x.money)); } }
    assert.ok(m.holds.every((r, i) => !i || (m.holds[i - 1].value ?? 0) >= (r.value ?? 0))); const drawn = draw(Page.ManagerPage, { v: m, open }); assert.match(drawn, DATES); assert.doesNotMatch(drawn, NEVER); assert.match(drawn, /swapped in the quarter/);
  }
  const child = (await V.loadManager(sql, t.child))!; assert.equal(child.moves, null); assert.match(draw(Page.ManagerPage, { v: child, open }), /also reported by MADE UP MANAGER 900000, so this report is left out/);
  const late = (await V.loadManager(sql, t.noEarlier))!; assert.equal(late.moves, null); assert.match(draw(Page.ManagerPage, { v: late, open }), /filed no report for 30 Jun 2026, so nothing can be called bought or new/); assert.equal(await V.loadManager(sql, t.noLater), null, "no report in the newest quarter"); assert.equal(await V.loadManager(sql, "x"), null);
  // a stock's page: its holders, those who bought and those who sold
  for (const s of [h.lists.stocks.mostBought![0].s, h.lists.stocks.closedPositions![0].s, h.lists.stocks.mostSold![0].s]) {
    const v = (await V.loadStock(sql, String(s)))!, l = c.lines.get(s)!; assert.deepEqual([v.holders, v.buyers, v.sellers, v.opened, v.closed], [l.holders, l.buyers, l.sellers, l.opened, l.closed]); assert.ok(v.bought.every((x) => x.now > x.before) && v.sold.every((x) => x.now < x.before)); assert.equal(v.sold.length, Math.min(10, l.sellers)); const drawn = draw(Page.StockPage, { v, open }); assert.match(drawn, /As of 30 Sep 2026, filed/); assert.doesNotMatch(drawn, NEVER);
  }
  // the stock under a new number has its holders of before, and nobody closed it
  const [, to] = [...c.basis.renamed.values()].map((r) => [0, r.to])[0], moved = (await V.loadStock(sql, String(to)))!; assert.ok(moved.was! > 5);
  assert.doesNotMatch(page, NEVER); for (const x of [JSON.stringify(h), page, JSON.stringify(moved)]) assert.doesNotMatch(x, NUMBER);
});

test("a report whose figures cannot be right counts nowhere, and its manager's page says so and tells no change", async () => {
  const { sql } = await madeStore({}), with_ = await putUp(sql), all = (await home(sql)).counts; assert.equal(all.unfit, 0);
  const s = [...with_.c.b.funds.get("1003")!.keys()].find((x) => with_.c.lines.get(x)!.holders > 5)!, was = with_.c.lines.get(s)!.holders;
  await sql`update fund_reports set unit = 0 where cik = '1003' and quarter = ${Q}::date`; await sql`delete from kv where key = ${C.LISTS_KEY}`; await putUp(sql);
  const h = await home(sql), m = (await V.loadManager(sql, "1003"))!, page = draw(Page.ManagerPage, { v: m, open }); assert.equal(h.counts.managers, all.managers - 1); assert.equal(h.counts.unfit, 1); assert.ok(!h.managers.some((x) => x.cik === "1003")); assert.match(body(h), /1 report has share counts or amounts that cannot be right, so it is left out of every figure here/);
  assert.equal(m.moves, null); assert.equal(m.unfit, "now"); assert.match(page, /We do not trust the figures in this report/); assert.match(page, /not to be trusted/); assert.ok(m.holds.length > 0); assert.equal((await V.loadStock(sql, String(s)))!.holders, was - 1);
  await sql`update fund_reports set unit = 1 where cik = '1003' and quarter = ${Q}::date`; await sql`update fund_reports set unit = 0 where cik = '1003' and quarter = ${B}::date`; await sql`delete from kv where key = ${C.LISTS_KEY}`; await putUp(sql);
  const then = (await V.loadManager(sql, "1003"))!; assert.equal(then.unfit, "before"); assert.equal(then.moves, null); assert.match(draw(Page.ManagerPage, { v: then, open }), /We do not trust the figures in its report for 30 Jun 2026, so no change since then is told/);
});

test("lists made by older rules are as good as none", async () => {
  const { sql } = await madeStore({}); await putUp(sql); await home(sql); await sql`update kv set value = jsonb_set(value, '{v}', '1') where key = ${C.LISTS_KEY}`; assert.deepEqual(await V.loadHome(sql), { ready: false }); assert.equal((await C.due(sql)).go, true);
});

test("search by name and ticker, and the line on a stock's page", async () => {
  const { sql } = await madeStore({}); await putUp(sql); const h = await home(sql), top = h.lists.stocks.widelyHeld![0];
  await sql`insert into securities (security_id, kind, name, first_seen, last_seen) values ('US-A', 's', 'A', '2026-01-01', '2027-01-01')`; await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('US-A', 'yahoo', 'AAA', '2026-01-01')`; await sql`update fund_stocks set security_id = 'US-A' where s = ${top.s}`;
  const f = await V.search(sql, "aaa"); assert.deepEqual(f.stocks.map((x) => [x.s, x.ticker]), [[top.s, "AAA"]]); assert.ok((await V.search(sql, "made up manager 1003")).managers.some((m) => m.cik === "1003")); assert.deepEqual(await V.search(sql, "%"), { managers: [], stocks: [] }); assert.deepEqual((await V.search(sql, "%%")).managers, [], "a percent sign is a letter, not everything");
  const l = (await V.loadStockLine(sql, "AAA"))!, words = draw(Page.FundLineText, { l, symbol: "AAA" }); assert.match(words, /^\d+ large managers held it on 30 Sep 2026; since 30 Jun 2026, \d+ bought and \d+ sold\. Filed up to 45 days later\. Who holds AAA$/); assert.doesNotMatch(words, NEVER); assert.equal(await V.loadStockLine(sql, "ZZZ"), null); assert.equal((await V.loadStock(sql, "aaa"))!.s, top.s);
  assert.equal((await home(sql)).lists.stocks.widelyHeld![0].ticker, "AAA");
});

test("the words: dates, money, missing figures never a zero, one and many", () => {
  assert.equal(W.dayWords("2026-09-05"), "5 Sep 2026"); assert.equal(W.dollars(2_140_000_000), "$2.1 billion"); assert.equal(W.dollars(-3_000_000), "$3.0 million"); assert.equal(W.dollars(250_000_000_000), "$250 billion"); assert.equal(W.dollars(999_960_000), "$1.0 billion"); assert.equal(W.dollars(950_000), "$950,000"); assert.equal(W.dollars(null), "not known"); assert.equal(W.share(null), "not known"); assert.equal(W.share(0.0004), "under 0.1%");
  const r = { s: 1, holders: 1, was: null, value: null, buyers: null, sellers: null, opened: null, closed: null, net: null, bets: 0 }; assert.deepEqual(W.rowWords("widelyHeld", r), { figure: "held by 1", under: "" }); assert.equal(W.rowWords("mostSold", { ...r, net: -2e9, buyers: 3, sellers: 1200 }).figure, "$2.0 billion less"); assert.equal(W.rowWords("mostSold", { ...r, net: -2e9, buyers: 3, sellers: 1200 }).under, "3 bought, 1,200 sold");
  assert.equal(W.toldWords(null, true), "first report"); assert.equal(W.toldWords("not told", true), "too small to tell"); assert.equal(W.didWords("not told", 5, true), "too small to tell"); assert.equal(W.didWords("bought", 1200, true), "bought 1,200 more"); assert.equal(W.didWords("sold", -300, true), "sold 300"); assert.equal(W.didWords("closed", -5000, true), "closed, had 5,000"); assert.equal(W.didWords(null, 7, true), "first report");
  const all = [W.NOBODY, W.NOTHING_YET, W.ONE_QUARTER, W.MONEY_NOTE, ...W.LISTS.flatMap((l) => [l.label, l.what]), ...W.leftOut({ managers: 1, both: 1, doubles: 1, unfit: 1, oneManager: 1, noTicker: 0.1, unclear: 1 })]; for (const x of all) assert.doesNotMatch(x, NEVER, x); assert.match(W.NOBODY, /has not been judged/);
});
