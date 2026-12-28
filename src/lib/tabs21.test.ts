// tabs21: pages hold still while they load (source checks; the live check measures the shift itself), the sub-tab in
// the address is drawn from the first paint, and the round's "what's missing" additions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { firstView } from "./first-view.ts";
import { ALL_VIEW, viewsOf } from "./page-views.ts";

const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
const comp = (f: string) => read(`../components/${f}`);

test("market header: one row from the small width up, a one-line name row, and the price's age on its own line", () => {
  const desk = comp("desk.tsx");
  const at = desk.indexOf("data-market-header>");
  assert.ok(at > 0);
  const open = desk.slice(desk.lastIndexOf("<div", at), at);
  assert.match(open, /sm:flex-nowrap/, "the price no longer wraps under the name block when the verdict lands");
  const head = desk.slice(at, at + 6000);
  assert.match(head, /className="flex flex-nowrap items-center gap-x-1" data-market-name-row/, "the name row never wraps when the name arrives");
  assert.match(head, /<h1 data-market-h1 className="min-w-0 truncate /);
  // Both header buttons keep their size, so the cut falls on the name.
  assert.equal((head.match(/inline-(?:grid|flex) (?:h-11 w-11|min-h-11) shrink-0/g) ?? []).length, 3);
  const th = comp("ticker-header.tsx");
  const price = th.slice(th.indexOf("export function TickerPrice"), th.indexOf("// ------------------------------------------------------------------ the strip"));
  assert.match(price, /<p className="whitespace-nowrap font-mono text-2xl" data-ticker-price="">\s*<LiveQuote [^>]*showAge=\{false\}/);
  assert.match(price, /<QuoteAge id=\{streamId\} kind=\{market\.kind\} fallback=\{fallback\} className="h-4" \/>/);
  const lq = comp("ui/live-quote.tsx");
  const age = lq.slice(lq.indexOf("export function QuoteAge"), lq.indexOf("export function StreamStatusLine"));
  assert.match(age, /block truncate leading-4/, "one line, cut rather than wrapped");
  assert.match(age, /<PriceAt asOf=\{shown\.asOf\}/, "the same words LiveQuote writes");
});

test("pages that loaded a short line above their method section hold a screen while they read", () => {
  assert.match(comp("dividends-tab.tsx"), /\{load === undefined && <p className=\{`text-sm text-muted \$\{onMethod \? "[^"]*" : "min-h-\[100dvh\]"\}`\} data-dividends-loading="">Loading…<\/p>\}/);
  assert.match(comp("small-deals.tsx"), /\{data === undefined && <p className="min-h-\[100dvh\] text-sm text-muted" data-deals-loading="">Loading…<\/p>\}/);
  const sp = comp("spikes.tsx");
  assert.match(sp, /\{!result && <div aria-hidden="true" className=\{`rounded-xl border border-border bg-bg \$\{SPIKES_ANSWER_HOLD\}`\}/, "the answer line's room is held");
  assert.match(sp, /<AnswerLine\s+className=\{SPIKES_ANSWER_HOLD\}/, "and the line itself keeps that height");
  assert.match(sp, /<section className=\{`rounded-xl border border-primary\/40 bg-surface \$\{result \? "" : "min-h-\[100dvh\]"\}`\}>/);
});

test("Under $10: the business notes are drawn after the price lists", () => {
  const cs = comp("cheap-stocks.tsx");
  assert.match(cs, /<CheapGrowthLists live=\{liveMap\} load=\{growth\} kit=\{kit\} notesApart \/>/);
  const lists = cs.indexOf("<CheapGrowthLists");
  const priceView = cs.indexOf('<View k="price" className="space-y-4">');
  const notes = cs.indexOf("<CheapPriceNotes live={liveMap} load={growth} />");
  assert.ok(lists > 0 && priceView > lists && notes > priceView, "notes come after the price lists");
  const cg = comp("cheap-growth.tsx");
  assert.match(cg, /\{!props\.notesApart && board && notes\.length > 0 && <PriceFlagNotes /, "the lists' own copy stays for other callers");
});

test("the first paint draws the address's sub-tab", () => {
  assert.equal(firstView("equity", "catalysts"), "catalysts");
  assert.equal(firstView("equity", "CATALYSTS"), "catalysts");
  assert.equal(firstView("equity", "all"), ALL_VIEW);
  assert.equal(firstView("equity", "nonsense"), viewsOf("equity")!.fallback, "an unknown key falls back to the default");
  assert.equal(firstView("equity", null), viewsOf("equity")!.fallback);
  assert.equal(firstView("dividends", "method"), "method");
  const route = read("../routes/index.tsx");
  assert.match(route, /const view = typeof search\?\.v === "string" \? search\.v : null;/); // tabs37: named, so a moved sub-tab can replace it
  const desk = comp("desk.tsx");
  assert.match(desk, /<PageViewsProvider tab=\{tab\} initialView=\{tab === initialTab \? initialView : null\}>/);
  assert.match(comp("ui/page-views.tsx"), /useState<\{ tab: Tab; key: string \}>\(\(\) => \(\{ tab, key: firstView\(tab, initialView\) \}\)\)/);
});

// ------------------------------------------------------------------ item 4: what's missing

test("Bets: a lock-in set says what it is worth for the time the money is tied up, against Treasury bills", async () => {
  const { lockWorth, opportunities } = await import("./bet-value.ts");
  // The board's first lock on 2026-12-20: $452 on $87,638, paying when a 2028 question closes.
  const slow = lockWorth({ profit: 452, outlay: 87_638, days: 740, cash: 7_000 });
  assert.equal(slow.text, "locks in $452 on $87,638 after fees: 0.52% paid in about 24 months, about 0.25% a year; Treasury bills would earn about $7,000 on the same money, more than this");
  assert.equal(slow.beatsBills, false);
  const quick = lockWorth({ profit: 30, outlay: 1_000, days: 10, cash: 1.1 });
  assert.equal(quick.text, "locks in $30.00 on $1,000 after fees: 3.0% paid in about 10 days; Treasury bills would earn about $1.10 on the same money, less than this");
  assert.equal(quick.beatsBills, true);
  assert.equal(lockWorth({ profit: 5, outlay: 100, days: null, cash: null }).text, "locks in $5.00 on $100 after fees (5.0%; when it pays is not known)");
  assert.equal(lockWorth({ profit: 5, outlay: 100 }).beatsBills, null, "rows kept before this change carry no days");
  const ops = opportunities({ rows: [], matched: new Set(), cells: [], locks: [{ kind: "deadline", venue: "kalshi", title: "T", legs: [], profit: 452, outlay: 87_638, checkedAt: "2026-12-20T20:30:00Z", url: "", days: 740, cash: 7_000 }], hourAgo: new Map(), venue: "both", now: Date.parse("2026-12-20T21:00:00Z") });
  assert.equal(ops[0].detail, slow.text, "the Opportunities board shows the same words");
  const server = read("./bet-value.server.ts");
  assert.match(server, /days: num\(r\.days\), cash: num\(r\.cash\) \}\);/, "related-question sets keep the regular check's days and bill estimate");
  assert.match(server, /days: num\(g\.years\) != null \? \(num\(g\.years\) as number\) \* 365 : null, cash: num\(live\.cash\) \}\);/, "and so do cross-exchange pairs");
});

test("the buy lists say how far the price has moved since the close the reading was made on", async () => {
  const { closeEndMs, sinceCall } = await import("./since-call.ts");
  const day = "2026-12-18";
  const end = closeEndMs(day, "equity") as number;
  assert.equal(new Date(end).toISOString(), "2026-12-18T21:00:00.000Z");
  assert.equal(new Date(closeEndMs(day, "crypto") as number).toISOString(), "2026-12-18T23:59:59.000Z");
  assert.equal(closeEndMs("18 Dec", "equity"), null);
  assert.deepEqual(sinceCall(12.1, day, "equity", null), { text: "Dec 18 close 12.10", move: null, at: null });
  // A print on the close's own day (before its end) is not newer than the close.
  assert.equal(sinceCall(12.1, day, "equity", { price: 12.4, asOf: end - 60_000 })?.move, null);
  const after = sinceCall(12.1, day, "equity", { price: 12.4, asOf: end + 3_600_000 });
  assert.equal(after?.text, "Dec 18 close 12.10 · now 12.40, +2.5%");
  assert.ok(Math.abs((after?.move ?? 0) - (12.4 / 12.1 - 1)) < 1e-12);
  assert.equal(sinceCall(12.1, day, "equity", { price: 10.89, asOf: end + 1 })?.text, "Dec 18 close 12.10 · now 10.89, −10.0%");
  assert.equal(sinceCall(12.1, day, "equity", { price: 40, asOf: end + 1 })?.move, null, "a move past 90% is treated as a bad print");
  assert.equal(sinceCall(0, day, "equity", null), null, "no usable close, no line");
  assert.equal(sinceCall(0.5123, day, "crypto", null)?.text, "Dec 18 close 0.5123");
  const st = comp("signals-today.tsx");
  assert.match(st, /<SinceCall symbol=\{x\.s\} kind=\{x\.kind\} close=\{x\.close\} day=\{x\.day\} \/>/, "Today's LEANS UP and starred rows");
  assert.match(st, /Reading: Buy signal · Not tested yet<\/span>\s*<span className="block truncate text-\[11px\] text-muted">Dec 18 close 12\.10<\/span>/, "the holder keeps the row's new height");
  assert.match(comp("screener-best.tsx"), /<SinceCall symbol=\{b\.symbol\} kind="equity" close=\{b\.close\} day=\{b\.day\} \/>/, "Screener › Best buys: each row's own close (buys9)");
  assert.match(comp("undervalued-tab.tsx"), /<SinceCall symbol=\{r\.s\} kind="equity" close=\{r\.close\} day=\{r\.day\} compact \/>/, "Undervalued's price cell");
  const sc = comp("since-call.tsx");
  assert.match(sc, /useStreamPrice\(symbol, streamSourceOf\(symbol, kind\), ref\)/, "asked only while on screen");
  assert.match(sc, /block truncate text-\[11px\]/, "one fixed line, so a row never grows when a print lands");
});

// ------------------------------------------------------------------ item 5: lineage notes on more main panels

test("item 5: more main panels carry their figure's lineage note", async () => {
  const { FIGURES, lineageNote } = await import("./lineage.ts");
  const panel = comp("ui/panel.tsx");
  assert.match(panel, /data-lineage=\{lineage\} title=\{lineage \? lineageNote\(lineage, \{ readAt \}\) : undefined\}/, "PanelHeader puts the note on its heading");
  const want: Array<[string, string]> = [
    ["bet-value.tsx", 'title="Today\'s opportunities" lineage="bet-price"'],
    ["bet-board.tsx", '<PanelHeader lineage="bet-price"'],
    ["live-top.tsx", 'title="What matters right now" tone="accent" as="h1" lineage="live-price"'],
    ["live-monitor.tsx", 'title="Every market we watch, live" lineage="live-price"'],
    ["catalysts.tsx", 'title="Upcoming catalysts" lineage="earnings-date"'],
    ["after-hours.tsx", 'title="After-hours and pre-market movers" lineage="live-price"'],
    ["screener-best.tsx", 'data-lineage="stock-close" title={lineageNote("stock-close")}'],
    ["signals-today.tsx", 'data-lineage="stock-close" title={lineageNote("stock-close")}>Signals today'],
    ["spikes.tsx", 'data-lineage="stock-close" title={lineageNote("stock-close")}>Heavy-volume days'],
    ["cheap-stocks.tsx", 'data-lineage="stock-close" title={lineageNote("stock-close")}>Stocks under $10'],
    ["small-deals.tsx", 'data-testid="deals-band" data-lineage="sec-filing" title={lineageNote("sec-filing")}'],
  ];
  for (const [f, s] of want) {
    assert.ok(comp(f).includes(s), `${f}: ${s}`);
    const id = /lineage(?:="|Note\(")([a-z0-9-]+)"/.exec(s)?.[1] as keyof typeof FIGURES;
    assert.ok(id && id in FIGURES, `${f}: ${id} is a lineage figure`);
    assert.match(lineageNote(id), /^.+: .+\. From .+\. How fresh each store is: Sources › Data status\.$/);
  }
});

test("item 6: read-clock.ts no longer carries the retired FRED petroleum window", () => {
  const rc = read("./read-clock.ts");
  assert.doesNotMatch(rc, /WPSR_FRED|WCESTUS1/);
  assert.match(rc, /const WPSR: Release = \{ days: \[3\]/, "EIA's own Wednesday window stays");
});
