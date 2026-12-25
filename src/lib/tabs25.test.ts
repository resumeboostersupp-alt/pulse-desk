// tabs25: places held while pages load, phone lists, the kept policy rates' short wait. Reads the sources; no network.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fillGrowth, growthFlags, type RadarRow } from "./breakout-forward.ts";
import { PAGE_VIEWS } from "./page-views.ts";

const comp = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");
const desk = comp("desk.tsx");

test("the price book's header has one shape before and after the board: its title takes the row, its late lines hold a place", () => {
  const head = desk.slice(desk.indexOf('data-book-head=""') - 40, desk.indexOf("How these prices update"));
  assert.match(head, /<div className="w-full" data-book-head="">/);
  // tabs44: 13rem on a phone, the lead's height once its movers are full-size taps.
  assert.match(head, /min-h-\[13rem\] sm:min-h-\[3\.75rem\]" data-book-lead="">/);
  assert.match(head, /disabled=\{!sectorList\.length\}/, "the sector list is drawn before its sectors are known");
  assert.match(head, /<span className=\{loading( \|\| \(error && !total\))? \? "invisible" : undefined\}[^>]*><CsvButton /, "the CSV button's place is kept");
  assert.doesNotMatch(head, /streamNote/, "the changing stream note is in the fold, not above the table");
  assert.match(desk, /data-stream-note="">\{streamNote\}/);
});

test("the Related row stays below one screen of the page's own part", () => {
  const i = desk.indexOf('data-page-body=""');
  const j = desk.indexOf("<RelatedRow tab={tab} />");
  assert.ok(i > 0 && j > i);
  assert.match(desk.slice(i - 60, i), /min-h-\[calc\(100dvh-3rem\)\]/);
});

test("an age chip that is still being read keeps its line", () => {
  assert.match(comp("ui/read-at.tsx"), /if \(!s\) return hold \? <span aria-hidden="true" data-chip-hold=""/);
  assert.match(comp("ui/session-as-of.tsx"), /if \(!s\) return hold \? <span aria-hidden="true" data-chip-hold=""/);
  assert.match(comp("board.tsx"), /<SessionAsOf day=\{board\?\.day\} hold \/>/);
  assert.match(comp("strategic.tsx"), /prefix="Stored closes " hold \/>/);
});

test("News signals and the likely laggards each show in one sub-tab, not above every one", () => {
  assert.equal(PAGE_VIEWS.equity?.cards?.signals, "sentiment");
  assert.equal(PAGE_VIEWS.equity?.cards?.laggards, "catalysts");
  assert.equal(PAGE_VIEWS.crypto?.cards?.signals, "sentiment");
});

test("the Screener's title is fixed and its counts are one held line", () => {
  assert.match(desk, /<h1 className="mt-1 text-2xl font-semibold">Every US stock and fund the site holds a price for<\/h1>/);
  assert.match(desk, /min-h-\[6\.25rem\][^"]*" data-every-counts>/);
  assert.match(desk, /data-every-coverage>\{coverageLine\(every\)\}/, "the coverage line is still on the page");
  assert.match(desk, /data-every-why-no>/, "and so are the reasons a listing has no reading");
});

test("a phone starts a long list with its first rows; a computer and an opened list show all", async () => {
  const src = comp("ui/phone-list.tsx");
  for (const [first, next] of [[1, 2], [3, 4], [4, 5], [8, 9], [10, 11]]) assert.ok(src.includes(`${first}: "max-sm:[&>*:nth-child(n+${next})]:hidden"`), `${first} rows, hidden from row ${next}`);
  assert.match(src, /all \|\| total <= first \+ 1 \? "" : CUT\[first\]/);
  assert.match(comp("bet-board.tsx"), /<PhoneList first=\{2\} total=\{rows\.length\} noun="markets"/); // two since tabs27
  assert.match(comp("cheap-growth.tsx"), /<PhoneList first=\{3\} total=\{notes\.length\}/);
  assert.match(comp("cheap-breakout.tsx"), /<PhoneList first=\{8\} total=\{list\.length\}/);
  assert.match(comp("commodities.tsx"), /first === Infinity \? "" : phoneCut\(1, defs\.length, all\)/, "a chosen group is never cut");
  assert.match(desk, /max-sm:\[&_li:nth-child\(n\+2\)\]:hidden/);
});

test("kept policy rates read in the last 12 hours answer at once; older or none wait for the banks", async () => {
  const { KEPT_RATES_RECENT_MS, KEPT_RATES_WAIT_MS, RATES_WAIT_MS, ratesWait } = await import("./tab-extras.server.ts");
  const now = Date.now();
  const kept = (age: number) => ({ value: { USD: {} }, at: now - age }) as never as Parameters<typeof ratesWait>[0];
  assert.equal(ratesWait(kept(3600_000), now), KEPT_RATES_WAIT_MS);
  assert.equal(ratesWait(kept(KEPT_RATES_RECENT_MS + 1), now), RATES_WAIT_MS);
  assert.equal(ratesWait(null, now), RATES_WAIT_MS);
  assert.equal(ratesWait({ value: {}, at: now }, now), RATES_WAIT_MS, "an empty kept set is not an answer");
});

test("growth read after the session fills only the stocks whose stored row has none", () => {
  const g = (eps: number) => ({ epsYoy: [eps], salesYoy: [0.1], epsAccelerating: false, salesAccelerating: false, canslim: eps > 0.25, newestEnd: "2026-09-30" }) as never as NonNullable<RadarRow["extras"]>["growth"];
  const row = (id: string, kind: string, growth: unknown, growthAt: number | null) => ({ id, kind, flags: { watchlist: true, canslim: null }, extras: { growth, growthAt, daysToCover: 2, shortShare: null, shortDate: null } }) as never as RadarRow;
  const rows = [row("A", "equity", null, null), row("B", "equity", g(0.1), 5), row("C", "equity", null, null), row("BTC-USD", "crypto", null, null)];
  const out = fillGrowth(rows, new Map([["A", { at: 9, growth: g(0.5) }], ["B", { at: 9, growth: g(0.9) }], ["BTC-USD", { at: 9, growth: g(0.5) }]]));
  assert.equal(out[0].extras?.growthAt, 9);
  assert.equal(out[0].extras?.daysToCover, 2, "the row's other figures stay");
  assert.equal(out[0].flags.watchlistGrowth, true);
  assert.equal(out[1], rows[1], "a figure the session had is not replaced");
  assert.equal(out[2], rows[2], "nothing read, nothing filled");
  assert.equal(out[3], rows[3]);
  assert.deepEqual(growthFlags(null, null), { epsAccelerating: null, salesAccelerating: null, canslim: null, watchlistGrowth: null });
});

test("Signals today: a stock that reports within ten days says when; an old, far or missing date says nothing", async () => {
  const { reportSoon } = await import("./report-soon.ts");
  const e = (date: string, confirmed = true) => ({ date, timing: "after the close" as const, confirmed });
  assert.equal(reportSoon(e("2027-02-03"), "2027-02-03")?.word, "reports today");
  assert.equal(reportSoon(e("2027-02-04"), "2027-02-03")?.word, "reports tomorrow");
  assert.equal(reportSoon(e("2027-02-10", false), "2027-02-03")?.word, "reports Feb 10 (est.)");
  assert.equal(reportSoon(e("2027-02-14"), "2027-02-03"), null);
  assert.equal(reportSoon(e("2027-02-02"), "2027-02-03"), null);
  assert.equal(reportSoon(null, "2027-02-03"), null);
  assert.match(comp("signals-today.tsx"), /data-report-soon="">\{soon\.word\}/);
});
