// rise7: the stock page's big one-day rises and what was found beside each (beside-words.ts, beside.server.ts), on made-up prices.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { sessionNumber } from "./bars.ts";
import { TO } from "./beside-days.ts";
import { forgetMovers, studiedMoved } from "./movers.server.ts";
import { besideRises, forgetKept, studied } from "./beside.server.ts";
import * as W from "./beside-words.ts";
import { closesOf } from "./in-falls.server.ts";

test("the words: nothing found is said plainly, several things are joined, filings not held are no 'nothing'", () => {
  assert.equal(W.foundWords(""), "We found no filing, news or market move that explains this.");
  assert.equal(W.foundWords("rG"), "Company results; its whole industry rose.");
  assert.match(W.foundWords("Q"), /Not looked up/);
  const r = (found: string) => ({ day: "2026-01-05", gain: 0.2, found });
  assert.equal(W.saidOf("ABC", [r(""), r("r"), r("Q")]), "Of the 2 rises we could look up, 1 had nothing we could name beside it.");
  assert.equal(W.saidOf("ABC", [r("r")]), "We found something beside the one rise we could look up.");
  assert.equal(W.saidOf("ABC", [r("Q")]), "We hold no filings of ABC for the days of these rises.");
  assert.ok(W.jumpedToday([{ c: 10 }, { c: 11.5 }]) && !W.jumpedToday([{ c: 10 }, { c: 11.4 }]) && !W.jumpedToday([{ c: 10 }]) && !W.jumpedToday(undefined));
  for (const t of [W.howOften, W.noHeadline("ABC", true), W.noHeadline("ABC", false)]) assert.doesNotMatch(t, /NaN|undefined|Infinity|\bbuy\b|\bsell\b/i);
});

test("the shares on the page are the study's own", () => {
  const c = JSON.parse(readFileSync(new URL("../../../research/rise/round8-moved-with.json", import.meta.url), "utf8"));
  for (const l of ["main", "small"] as const) { assert.deepEqual(W.SEEN[l], c[l].nothingFound.asShown); }
  let known = 0, none = 0;
  for (const [s, x] of studied()) for (const [day, found] of x) { assert.match(day, /^20(19|2[0-256])-\d\d-\d\d$/); assert.ok(day <= TO); if (found !== "Q") known++; if (found === "" && !studiedMoved(s, day)) none++; }
  assert.equal(known, W.SEEN.main.rises + W.SEEN.small.rises); assert.equal(none, W.SEEN.main.none + W.SEEN.small.none);
});

/** Sessions around the study's last day. */
const days: string[] = [];
for (let t = Date.UTC(2026, 10, 2); days.length < 60; t += 86_400_000) { const d = new Date(t).toISOString().slice(0, 10), y = new Date(t - 86_400_000).toISOString().slice(0, 10); if (sessionNumber(d) > sessionNumber(y)) days.push(d); }
const after = days.findIndex((d) => d > TO) + 2, day = days[after], before = days[after - 1];
const flat = (jump = 0) => days.map((_, i) => (i >= after ? 100 * (1 + jump) : 100));
/** A store with the made-up closes, one filing time and one day's rows of the market. */
function store(o: { filing?: string; market?: Array<{ symbol: string; g: number }>; asked?: string[] }): Sql {
  const sql = ((q: TemplateStringsArray, ...v: unknown[]) => {
    const text = q.join("?"); o.asked?.push(text);
    if (/select body/.test(text)) { const c = v[0] === "SPY" ? flat() : v[0] === "ZZTEST" ? flat(0.3) : null; return Promise.resolve(c ? [{ last: days[days.length - 1], body: gzipSync(JSON.stringify({ symbol: v[0], d: days, o: c, h: c, l: c, c, vol: c.map(() => 1e6), sf: c.map(() => 1), adj: c })) }] : []); }
    if (/from marketstack_eod x/.test(text)) return Promise.resolve((o.market ?? []).map((m) => ({ ...m, p: 20, usd: 5e6 })));
    if (/from securities/.test(text)) return Promise.resolve([{ cik: "1", s: "ZZTEST" }]);
    return Promise.resolve([]);
  }) as unknown as Sql;
  (sql as unknown as { query: (t: string) => Promise<unknown[]> }).query = (t) => Promise.resolve(/from sec_filings/.test(t) ? [{ cik: "1", form: "8-K", items: "2.02", filed: "2020-02-03", accepted_at: "2020-02-03T21:05:00Z" }, ...(o.filing ? [{ cik: "1", form: "8-K", items: "2.02", filed: before, accepted_at: `${before}T21:05:00Z` }] : [])] : []);
  return sql;
}
test("a rise after the study's last day is looked up from the stores", async () => {
  forgetKept();
  assert.ok(await closesOf(store({}), "ZZTEST"));
  const bare = await besideRises(store({}), "zztest");
  assert.deepEqual(bare?.rows.map((r) => [r.day, Number(r.gain.toFixed(4)), r.found]), [[day, 0.3, ""]]);
  const told = await besideRises(store({ filing: "yes" }), "ZZTEST");
  assert.equal(told?.rows[0].found, "r", "results filed after the close of the day before");
  assert.equal(await besideRises(store({}), "NOSUCH"), null);
});
test("a market full of jumps is named; a quiet one is not", async () => {
  forgetKept();
  const { universe } = await import("../universe-data.ts"), some = universe.markets.slice(0, 40).map((m) => m.s.toUpperCase().replace(/[-/]/g, "."));
  const at = async (g: number) => (forgetMovers(), await besideRises(store({ market: some.map((symbol) => ({ symbol, g })) }), "ZZTEST"))?.rows[0].found;
  assert.equal(await at(0.2), "C"); assert.equal(await at(0.01), "");
});
