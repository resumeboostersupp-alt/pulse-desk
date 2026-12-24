import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { coveredMs, readsOnly, shortSql, timedSql, timeStages } from "./read-timing.ts";
import type { Sql } from "./db.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

function fakeSql(seen: Array<{ text: string; params: unknown[] }>, rows: unknown[] = [{ a: 1 }]): Sql {
  const run = async (text: string, params: unknown[] = []) => {
    seen.push({ text, params });
    if (/boom/.test(text)) throw new Error("boom");
    return rows;
  };
  const f = ((s: TemplateStringsArray, ...v: unknown[]) => run(s.join("?"), v)) as unknown as Sql;
  f.query = ((text: string, params?: unknown[]) => run(text, params)) as Sql["query"];
  return f;
}

test("a timing read sends reads only", async () => {
  for (const ok of ["select 1", " with a as (select 1) select * from a", "-- note\nselect value from kv where key = $1", "select updated_at from bets"]) assert.equal(readsOnly(ok), true, ok);
  for (const no of ["insert into kv (key) values ($1)", "update kv set value = $1", "delete from kv", "with x as (delete from kv returning 1) select * from x", "with x as (insert into kv values (1)) select 1", "with x as (update bets b set price = 1 returning 1) select 1", "select 1 from kv for update", "truncate kv"]) assert.equal(readsOnly(no), false, no);
  const seen: Array<{ text: string; params: unknown[] }> = [];
  const t = timedSql(fakeSql(seen));
  assert.deepEqual(await t.sql`select value from kv where key = ${"a"} and at > ${5}`, [{ a: 1 }]);
  assert.deepEqual(await t.sql`insert into kv (key) values (${"a"})`, []);
  assert.deepEqual(seen, [{ text: "select value from kv where key = $1 and at > $2", params: ["a", 5] }]);
  assert.equal(t.skippedWrites(), 1);
});

test("each stage says its time, its statements, their rows and bytes, and a failure does not stop the next", async () => {
  let now = 0;
  const stages = await timeStages(fakeSql([], [{ a: "xyz" }]), [
    { stage: "one", run: async (sql) => { await sql`select 1`; now += 30; await sql.query("select   2\n from kv"); } },
    { stage: "bad", run: async (sql) => sql`select boom` },
    { stage: "last", run: async () => { now += 5; } },
  ], () => now);
  assert.equal(stages[0].ms, 30);
  assert.equal(stages[0].queries.length, 2);
  assert.deepEqual(stages[0].queries.map((q) => [q.sql, q.rows, q.bytes]), [["select 1", 1, 11 + 2], ["select 2 from kv", 1, 13]]);
  assert.equal(stages[1].failed, "boom");
  assert.equal(stages[1].queries[0].failed, "boom");
  assert.equal(stages[2].ms, 5);
  assert.equal(coveredMs([{ startMs: 0, ms: 10 }, { startMs: 5, ms: 10 }, { startMs: 30, ms: 1 }]), 16);
  assert.ok(shortSql("x".repeat(300)).length === 110);
});

test("the timing read sits behind the cron secret, in the database window, with outside requests refused", () => {
  const jobs = read("src/routes/api/jobs.ts");
  const at = jobs.indexOf('const timingArg = params.get("timing")');
  assert.ok(at > jobs.indexOf("GET: async ({ request }) => {\n        if (!allowed(request))"));
  assert.match(jobs.slice(at, at + 1200), /tickWindowOpen\(new Date\(\)\)\) return[^\n]+409/);
  assert.match(read("src/lib/read-timing.server.ts"), /withoutOutside\(\(\) => timeStages/);
});

test("a phone's cut rows are hidden by a rule that beats the phone card's own, and the button says how many there are", () => {
  const css = read("src/styles.css");
  const card = css.indexOf(".wt-cards tbody > tr {\n    display: grid;");
  const cut = css.indexOf(".wt-cards tbody > tr.phone-cut,\n  .phone-cut {\n    display: none;");
  assert.ok(card > 0 && cut > card, "the cut comes after the card rule, outside every layer");
  // No row inside a WideTable may be hidden with a Tailwind class: the card rule wins over it.
  assert.doesNotMatch(read("src/components/bets-strategy.tsx"), /max-sm:hidden/);
  const list = read("src/components/ui/phone-list.tsx");
  assert.match(list, /const cut = !all && total > first \+ 1;/);
  assert.match(list, /rowClass: \(i\) => \(cut && i >= first \? "phone-cut" : ""\)/);
  assert.equal(list.match(/Show all \{total\.toLocaleString\("en-US"\)\} \{noun\}/g)?.length, 2);
});

test("Track record's scorecard belongs to Calls graded, so the other sub-tabs start at their own part", () => {
  const desk = read("src/components/desk.tsx");
  const page = desk.slice(desk.indexOf("function RecordPage("), desk.indexOf("function CollectorRuns("));
  const bar = page.indexOf("<ViewBar />");
  const calls = page.indexOf('<View k="calls" className="space-y-4">');
  const card = page.indexOf("<CallScorecardPanel />");
  const events = page.indexOf('<View k="events">');
  assert.ok(bar > 0 && calls > bar && card > calls && page.indexOf("<BestBuysRecord />") > card && events > card);
});

test("the live check's tallest parts leave out what a closed fold hides", () => {
  assert.match(read("scripts/smoke.mjs"), /\.filter\(\(el\) => \(el\.checkVisibility \? el\.checkVisibility\(\) : true\)\)\n\s*\.map\(\(el\) => \(\{ el, h: el\.getBoundingClientRect\(\)\.height \}\)\)/);
});

test("a bet's break-even is the price paid plus the fee, each side as the chance of Yes; null without a two-sided quote", async () => {
  const { breakEven, costNow } = await import("./bets-board.ts");
  const { takerFeeOne } = await import("./bets-strategy.ts");
  const b = breakEven("polymarket", 0.4, 0.44, 0.02)!;
  assert.ok(Math.abs(b.yes - (0.44 + takerFeeOne("polymarket", 0.44, 0.02))) < 1e-12);
  assert.ok(Math.abs(b.no - (0.4 - takerFeeOne("polymarket", 0.6, 0.02))) < 1e-12);
  const c = costNow("polymarket", 0.4, 0.44, 0.02)!;
  assert.ok(Math.abs(b.yes - 0.42 - c.yes) < 1e-12 && Math.abs(0.42 - b.no - c.no) < 1e-12, "the same money as the cost to buy, from the middle");
  assert.equal(breakEven("kalshi", null, 0.4), null);
  assert.equal(breakEven("kalshi", 0.5, 0.4), null);
});

test("one band replay answers every redraw that carries the same finished days", async () => {
  const src = read("src/lib/signals/use-verdict-band.ts");
  assert.match(src, /if \(held\.current && sameInput\(held\.current, made\)\) return held\.current;/);
  assert.match(src, /w\.postMessage\(\{ drop: id \}\)/);
  assert.match(read("src/lib/signals/verdict-band.worker.ts"), /queue\.splice\(at, 1\)/);
});

test("a page's congress reads share one build, and stale kept answers are dated, not called fresh", () => {
  const congress = read("src/lib/congress-trades.server.ts");
  assert.match(congress, /if \(building\) return building;/);
  assert.match(read("src/lib/bets.functions.ts"), /name: `bet-picks-\$\{venue\}`,\n  refreshMs: 10 \* 60_000,\n  priced: true,/, "exchange quotes are never served past the ten minutes they had");
  // tabs30: a page view no longer asks; the kept figures are dated and say why they were not read again.
  assert.match(read("src/components/macro-extra.tsx"), /Kept figures, read \{moment\(meta\.readAt\)\}/);
  assert.match(read("src/components/bets.tsx"), /counted <ReadAt at=\{record\.asOf\} every="30 min" \/>/);
});

test("what lands above other parts holds its place while it loads (live check 50776002164)", () => {
  const c = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");
  assert.match(c("screener-best.tsx"), /if \(!view\) return <p className="min-h-\[100dvh\][^>]*data-best-held/);
  assert.match(c("screener-scans.tsx"), /if \(!view\) return <p className="min-h-\[100dvh\][^>]*data-scans-held/);
  assert.match(c("squeeze-watch.tsx"), /<p className="min-h-\[100dvh\] text-sm text-muted" data-loading="">Loading the squeeze watch/);
  assert.match(c("explosive-v2.tsx"), /\{loading && <li className="min-h-\[100dvh\]/);
  assert.match(c("bet-value.tsx"), /\{!board && !failed && <div className="min-h-\[100dvh\]" data-events-held=""/);
  assert.match(c("fx-extra.tsx"), /\{!key && <p className="mt-2 min-h-\[100dvh\]/);
  for (const f of ["rates-extra-body.tsx", "market-wide.tsx"]) assert.match(c(f), /view === undefined \? "min-h-\[100dvh\]" : undefined/);
  assert.match(c("model-page.tsx"), /register === undefined \? <div className="max-sm:min-h-\[49rem\] sm:min-h-\[26rem\]"/);
  const desk = c("desk.tsx");
  for (const n of ["Short squeeze watch", "Chain explorer"]) assert.ok(desk.includes(`<PartLoading name="${n}" screen />`), n);
  assert.match(c("dividends-tab.tsx"), /\{!onMethod && \(\s*<div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Filters/);
});

test("tabs30: the leads that landed late hold their place, long lists start short on a phone, Weather waits 2 s at most", () => {
  const u = read("src/components/undervalued-tab.tsx");
  assert.match(u, /const fresh = p0\?\.meta \? valueLead\(/, "the Undervalued lead is worked out in the same render as the list");
  assert.doesNotMatch(u, /setLead\(valueLead/);
  assert.match(read("src/components/proof-tabs.tsx"), /data-macro-lead-hold/);
  assert.match(read("src/components/bet-tab-leads.tsx"), /data-weather-lead-hold/);
  assert.match(read("src/components/free-sweep-2.tsx"), /feed=\{tff\} hold="min-h-\[17rem\]"/);
  assert.match(read("src/components/screener-scans.tsx"), /<PhoneList as="ol" first=\{10\} total=\{Math\.min\(200, view\.added\.length\)\}/);
  assert.match(read("src/components/bet-board.tsx"), /<PhoneList first=\{3\} total=\{board\.picks\.rows\.length\} noun="picks"/);
  assert.match(read("src/lib/weather-live.functions.ts"), /PAGE_BUDGET_MS = 2_000;[\s\S]*loadWeatherLive\(Date\.now\(\), \{ budgetMs: PAGE_BUDGET_MS \}\)/);
});
