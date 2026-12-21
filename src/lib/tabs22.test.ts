// tabs22 (every tab, next round): the market page's name no longer flips and reads its cards twice; the desk's feeds
// for other tabs no longer hold the open page's own parts back; one price-target read per stock page; Best buys rows
// say when the company next reports. Made-up rows; no outside host; dates passed in.
//
//   node --experimental-strip-types --test src/lib/tabs22.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { migratedDb } from "./test-pglite.ts";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ---------------------------------------------------------------- item 1: the market's name, read once
// Live check 50713420589 (c78f9d2a), markets:stock: the Breakout checklist, the Saying block, the attention card and the
// context card each asked the server a second time at 7.3 s (wide) and 8.8 s (phone), when the address's own entry for
// AAPL (its name "AAPL") landed under the price list's row ("Apple"); the page settled at 8.8 s and 9.8 s.

test("market page: the address's bare entry gives way to the list row, so the re-applied update changes nothing", async () => {
  const { addressMarketUpdate, firstMarketUpdate, isBareEntryOf } = await import("./selected-market.ts");
  const apple = { id: "AAPL", symbol: "AAPL", name: "Apple", kind: "equity" as const, price: 200, change: 1 };
  const rows = [apple, { id: "SPY", symbol: "SPY", name: "S&P 500 ETF", kind: "equity" as const, price: 1, change: 0 }];
  const search = "?tab=markets&s=AAPL&k=equity";
  const first = firstMarketUpdate(rows, search, "/");
  const address = addressMarketUpdate(new URLSearchParams(search), "AAPL", "equity");
  // What the page drew while the address's update waited: the list row.
  const drawn = first(null);
  assert.equal(drawn, apple);
  // React re-applies both from the base once the waiting one lands: the result is the same object, so nothing reads again.
  assert.equal(first(address(null)), drawn);
  assert.equal(first(address(null)), first(address(null)));
  // A market opened by the visitor (another id, or the same one with a price) is kept.
  const msft = { id: "MSFT", symbol: "MSFT", name: "Microsoft", kind: "equity" as const, price: 0, change: 0 };
  assert.equal(first(msft), msft);
  const priced = { ...apple, price: 201 };
  assert.equal(first(priced), priced);
  assert.equal(isBareEntryOf(address(null), apple), true);
  assert.equal(isBareEntryOf(apple, apple), false);
  assert.equal(isBareEntryOf({ ...address(null), kind: "crypto" }, apple), false);
  // No market in the address: an open one is kept as before.
  assert.equal(firstMarketUpdate(rows, "?tab=markets", "/")(msft), msft);
});

test("Breakout checklist: read once per market, not again when the name arrives", () => {
  const s = src("components/breakout.tsx");
  const at = s.indexOf("export function BreakoutChecklist");
  const body = s.slice(at, s.indexOf("if (kind === \"fx\") return null;", at));
  assert.match(body, /\}, \[fetchCheck, id, kind\]\);/);
  assert.doesNotMatch(body, /\[fetchCheck, id, kind, name\]/);
  assert.match(body, /name: nameRef\.current/);
});

// ---------------------------------------------------------------- items 1 and 2: the feeds for other tabs are held

test("feed hold: reads run at once, their answers land together when released, failures too", async () => {
  const { feedHold } = await import("./feed-hold.ts");
  let fire: (() => void) | null = null;
  const timers = { setTimeout: (fn: () => void) => ((fire = fn), 1), clearTimeout: () => void (fire = null) };
  const h = feedHold(12_000, timers);
  // Before start: straight through.
  assert.equal(await h.wrap(Promise.resolve(1)), 1);
  assert.equal(h.takeHeld(), null);
  h.start();
  assert.equal(h.holding(), true);
  const landed: string[] = [];
  const a = h.wrap(Promise.resolve("a")).then((v) => landed.push(v));
  const answered = h.takeHeld();
  assert.ok(answered);
  const b = h.wrap(Promise.reject(new Error("no"))).catch((e: Error) => landed.push(e.message));
  assert.ok(h.takeHeld());
  assert.equal(h.takeHeld(), null, "taken once");
  await answered;
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(landed, [], "held until released");
  h.release();
  await Promise.all([a, b]);
  assert.deepEqual(landed.sort(), ["a", "no"]);
  assert.equal(fire, null, "the timer is cleared");
  // After release nothing is held again, even if started again.
  h.start();
  assert.equal(h.holding(), false);
  assert.equal(await h.wrap(Promise.resolve(2)), 2);
});

test("feed hold: lets go by itself after its limit", async () => {
  const { feedHold, FEED_HOLD_MS } = await import("./feed-hold.ts");
  let fire: (() => void) | null = null;
  let asked = 0;
  const h = feedHold(FEED_HOLD_MS, { setTimeout: (fn: () => void, ms: number) => ((fire = fn), (asked = ms), 1), clearTimeout: () => {} });
  h.start();
  assert.equal(asked, FEED_HOLD_MS);
  assert.ok(FEED_HOLD_MS < 45_000, "under a feed's deadline");
  const v = h.wrap(Promise.resolve("late"));
  fire!();
  assert.equal(await v, "late");
});

test("desk: every start-up feed's read goes through the hold, which starts with the other tabs' lanes and lets go on a tab switch, a retry and the queue's end", () => {
  const s = src("components/desk.tsx");
  const a = s.indexOf("const tasks: Record<FeedKey, () => Promise<unknown>> = {");
  const b = s.indexOf("\n    };", a);
  const tasks = s.slice(a, b);
  const keys = [...tasks.matchAll(/^ {6}([a-z]+): \(\) =>/gm)].map((m) => m[1]);
  assert.equal(keys.length, 17);
  // tabs28: the macro read is held too, through the page's shared read (the drivers panel asks the same question).
  const HELD = /held\((?:sharedPageRead\("[a-z-]+", \(\) => )?fetch[A-Za-z]+\(/g;
  assert.equal((tasks.match(HELD) ?? []).length, 17, "one held read per feed");
  assert.doesNotMatch(tasks.replace(HELD, ""), /\bfetch(?:Series|Record|Pulse|Screener|Nfl|Economy|Politics|Macro|Catalysts|Context|Events|Plays|Portfolio|Weather|Props|Setups)\(/);
  assert.match(s, /const hold = feedHold\(FEED_HOLD_MS\);/);
  assert.match(s, /hold\.start\(\);\n {4}try \{\n {6}await Promise\.all\(\[lane\(\), lane\(\), lane\(\)\]\);\n {4}\} finally \{\n {6}hold\.release\(\);/);
  assert.match(s, /if \(keys\.length\) hold\.release\(\);/);
  assert.match(s, /retryFeed\.current = \(k\) => \{\n {6}hold\.release\(\);/);
  // A lane moves on when the read answers, not when its held answer is drawn (else the lanes would wait on themselves).
  assert.match(s, /const answered = hold\.takeHeld\(\);/);
  assert.match(s, /return answered \? Promise\.race\(\[answered, watched\]\) : watched;/);
  // The open tab's own feeds start before the hold does.
  assert.ok(s.indexOf("const firstFeeds = Promise.all([...first].map(run));") < s.indexOf("hold.start();"));
});

// ---------------------------------------------------------------- item 1: one price-target read per page

test("shared reads: one answer for one question asked twice, a failure forgotten, kept for its time only", async () => {
  const { sharedReads } = await import("./shared-read.ts");
  let t = 0;
  const shared = sharedReads(60_000, () => t);
  let asked = 0;
  const ask = () => {
    asked++;
    return Promise.resolve({ n: asked });
  };
  const a = shared("price-target:AAPL", ask);
  const b = shared("price-target:AAPL", ask);
  assert.equal(a, b);
  assert.equal(asked, 1);
  shared("price-target:MSFT", ask);
  assert.equal(asked, 2);
  t = 60_000;
  await shared("price-target:AAPL", ask);
  assert.equal(asked, 3, "asked again once its time is up");
  let fails = 0;
  const bad = () => {
    fails++;
    return Promise.reject(new Error("down"));
  };
  await shared("x", bad).catch(() => {});
  await new Promise((r) => setTimeout(r, 0));
  await shared("x", bad).catch(() => {});
  assert.equal(fails, 2, "a failed read is not handed out again");
  for (const p of ["components/price-target.tsx", "components/price-chart.tsx"]) assert.match(src(p), /sharedPageRead\(`price-target:\$\{symbol\}`/);
});

// ---------------------------------------------------------------- item 5: Best buys, the next earnings date

test("next earnings: the stored date read for today, in plain words, amber when the date was read long ago", async () => {
  const { nextEarningsOf, earningsLine, EARNINGS_OLD_DAYS } = await import("./next-earnings.ts");
  const today = "2027-03-01";
  const now = Date.parse("2027-03-01T15:00:00Z");
  const rec = (date: string | null, timing: "before the open" | "after the close" | null, at: string | null, confirmed = true) => ({
    earningsAt: at,
    earnings: date == null && timing == null ? null : { date, timing, fiscalQuarter: null, consensus: null, confirmed, sources: [] },
  });
  assert.equal(nextEarningsOf(null, today), null);
  assert.equal(nextEarningsOf(rec("2027-03-10", "after the close", null), today), null, "never read");
  const e = nextEarningsOf(rec("2027-03-10", "after the close", "2027-02-28T12:00:00Z"), today)!;
  assert.deepEqual(e, { date: "2027-03-10", timing: "a", confirmed: true, readAt: "2027-02-28T12:00:00Z" });
  assert.deepEqual(earningsLine(e, today, now), { text: "Earnings Wed Mar 10 after close, in 9 days", old: false, title: earningsLine(e, today, now).title });
  assert.match(earningsLine(e, today, now).title, /read Feb 28 \(1 day ago\)/);
  // A date already past is not the next one.
  const past = nextEarningsOf(rec("2027-02-20", "before the open", "2027-02-28T12:00:00Z"), today)!;
  assert.equal(past.date, null);
  assert.equal(earningsLine(past, today, now).text, "Earnings: none on the calendar ahead (read Feb 28)");
  assert.equal(earningsLine(nextEarningsOf(rec("2027-03-01", "before the open", "2027-03-01T10:00:00Z"), today), today, now).text, "Earnings Mon Mar 1 before open, today");
  assert.equal(earningsLine(nextEarningsOf(rec("2027-03-02", null, "2027-03-01T10:00:00Z", false), today), today, now).text, "Earnings Tue Mar 2, tomorrow (expected)");
  const old = nextEarningsOf(rec("2027-04-20", "after the close", new Date(now - (EARNINGS_OLD_DAYS + 1) * 86_400_000).toISOString()), today);
  assert.equal(earningsLine(old, today, now).old, true);
  assert.equal(earningsLine(undefined, today, now).text, "Earnings: not read for this company");
  assert.equal(nextEarningsOf(rec("not a day", null, "2027-03-01T10:00:00Z"), today)!.date, null);
});

test("next earnings: one query for the page's rows; Best buys carries the dates and draws them on each row", async () => {
  const sql = await migratedDb();
  const { readNextEarnings } = await import("./next-earnings.server.ts");
  const today = "2027-03-01";
  const put = (s: string, v: unknown) => sql`insert into kv (key, value, at) values (${`catalysts:${s}`}, ${JSON.stringify(v)}::jsonb, now())`;
  await put("AGR", { symbol: "AGR", earningsAt: "2027-02-28T12:00:00Z", earnings: { date: "2027-03-04", timing: "before the open", fiscalQuarter: "Q4 2026", consensus: 1.2, confirmed: true, sources: ["x"] } });
  await put("OLD", { symbol: "OLD", earningsAt: "2027-02-28T12:00:00Z", earnings: { date: "2027-02-01", timing: null, fiscalQuarter: null, consensus: null, confirmed: true, sources: [] } });
  await put("NEV", { symbol: "NEV", earningsAt: null, earnings: null });
  const got = await readNextEarnings(sql, ["AGR", "OLD", "NEV", "MISSING", "AGR", "bad sym!"], today);
  assert.deepEqual(Object.keys(got).sort(), ["AGR", "OLD"]);
  assert.deepEqual(got.AGR, { date: "2027-03-04", timing: "b", confirmed: true, readAt: "2027-02-28T12:00:00Z" });
  assert.equal(got.OLD.date, null);
  assert.deepEqual(await readNextEarnings(sql, [], today), {});
  const server = src("lib/screener-best.server.ts");
  assert.match(server, /const earnings = await readNextEarnings\(sql, \[\.\.\.rows, \.\.\.hard\]\.map\(\(b\) => b\.symbol\), today\)\.catch\(\(\) => null\);/);
  const ui = src("components/screener-best.tsx");
  assert.match(ui, /<EarningsNext e=\{view\.earnings \? view\.earnings\[b\.symbol\] : undefined\} known=\{view\.earnings != null\} today=\{view\.today\} \/>/);
  assert.match(ui, /LEVEL_TEXT\[line\.old \? "amber" : "fresh"\]/);
});

// ---------------------------------------------------------------- learn7's desk.tsx wording (research/learn7/audit.md)

test("desk wording: figures say what their record is (learn7 item 1, applied here because tabs22 holds desk.tsx)", () => {
  const s = src("components/desk.tsx");
  assert.match(s, /<Badge tone="none">Range scored; direction untested<\/Badge>/);
  assert.match(s, /\(untested: record 2026-12-12-m5-btc15-forward running\)/);
  for (const t of ["Coins", "Futures", "Currencies", "Commodities"]) {
    assert.equal(s.split(`${t} ranked for a big move (the test did not pass)`).length - 1, 2, `${t}: title and its loading name`);
    assert.doesNotMatch(s, new RegExp(`${t} most likely to move big`));
  }
  assert.equal(s.split("Coins, futures and currencies ranked for a big move (the test did not pass)").length - 1, 2);
  assert.match(s, /Likely laggards \(a sell-side warning: led its history test but did not pass it; live record running\)/);
  assert.match(s, /<Badge tone="none">Described only<\/Badge>/);
  assert.doesNotMatch(s, /Picks scored/);
  assert.match(s, /Best back, receiver and tight end in each game, by a described-only projection/);
  assert.match(s, /headline: "Likeliest names \(described only\)",\n {20}tone: "none",/);
  assert.doesNotMatch(s, /headline: "Top picks"/);
  const pv = src("lib/page-views.ts");
  assert.doesNotMatch(pv, /Likely best back|(Coins|Futures|Currencies|Commodities) most likely to move big/);
});

// ---------------------------------------------------------------- item 4: each main figure says how fresh it is

test("session freshness: a close-built figure is fresh while its session is the newest due, amber one behind, red three", async () => {
  const { sessionFresh, SESSION_WRITE_MINUTES } = await import("./session-fresh.ts");
  const { lastClosedSession, previousSession } = await import("./nyse-calendar.ts");
  const now = Date.now();
  const due = lastClosedSession(now, SESSION_WRITE_MINUTES);
  assert.equal(sessionFresh(due, now)!.level, "fresh");
  assert.match(sessionFresh(due, now)!.text, /^as of the [A-Z][a-z]{2} \d{1,2} close$/);
  const one = previousSession(due);
  assert.equal(sessionFresh(one, now)!.level, "amber");
  assert.match(sessionFresh(one, now)!.text, /^late: .* close, 1 session behind$/);
  const three = previousSession(previousSession(one));
  assert.equal(sessionFresh(three, now)!.level, "red");
  assert.equal(sessionFresh(null, now), null);
  assert.equal(sessionFresh("soon", now), null);
  // A weekend is not "late": Friday's close is the newest due all Saturday and Sunday.
  const sat = Date.parse("2027-03-06T18:00:00Z");
  assert.equal(sessionFresh("2027-03-05", sat)!.level, "fresh");
});

test("main figures carry their as-of chip: Best buys, Undervalued, Dividends, Heavy-volume days, Signals today, a stock's catalysts, short interest", () => {
  const chips: Array<[string, RegExp]> = [
    ["components/screener-best.tsx", /<SessionAsOf day=\{view\.last\}/],
    ["components/undervalued-tab.tsx", /<SessionAsOf day=\{meta\.day\}/],
    ["components/dividends-tab.tsx", /<SessionAsOf day=\{view\.day\}/],
    ["components/spikes.tsx", /<SessionAsOf day=\{result\.day\}/],
    ["components/signals-today.tsx", /<SessionAsOf day=\{v\.day\}/],
    ["components/catalysts.tsx", /<ReadAt at=\{view\.readAt\} every="3 days" from="earnings-date" \/>/],
    ["components/short-interest.tsx", /<ReadAt at=\{board\.firstSeen\} every="16 days" from="short-share" \/>/],
  ];
  for (const [p, re] of chips) assert.match(src(p), re, p);
});

test("item 3: Today's board holds a screen while it is read, so the alerts under it are not pushed off", () => {
  assert.match(src("components/board.tsx"), /\{load === undefined && <p className="min-h-\[100dvh\] text-sm text-muted" data-board-loading="">Loading…<\/p>\}/);
});

test("item 3: the daily health panel and Potential shortages hold a screen while they are read", () => {
  assert.match(src("components/health-dot.tsx"), /min-h-\[100dvh\] text-muted`\} data-health-loading="">Reading the daily health check…/);
  assert.match(src("components/shortages.tsx"), /className="min-h-\[100dvh\] rounded-xl[^"]*" data-shortages-loading="">Reading stocks, curves/);
});
