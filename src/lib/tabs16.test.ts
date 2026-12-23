// tabs16: the chart's BUY history replayed in a worker (same function, same days, same answer), with the page's own
// sliced replay as the fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { replayBand } from "./signals/verdict-band-replay.ts";
import { verdictPointAt } from "./signals/verdict-history.ts";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function series(n: number, seed: number) {
  const days = [] as Array<{ day: string; close: number; volume: number | null }>;
  let p = 100;
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const start = Date.UTC(2020, 0, 1);
  for (let i = 0; i < n; i++) {
    p *= 1 + Math.sin(i / 23) * 0.012 + (rnd() - 0.5) * 0.03;
    days.push({ day: new Date(start + i * 86_400_000).toISOString().slice(0, 10), close: p, volume: 1e6 * (1 + rnd()) });
  }
  return days;
}

test("the worker's replay gives exactly the days the page's sliced replay gives", () => {
  const days = series(700, 7);
  const benchDays = series(700, 11).map((d) => ({ ...d, volume: null }));
  const start = 150;
  const whole = replayBand({ days, benchDays, kind: "equity", start });
  assert.equal(whole.length, days.length - start);
  for (let i = start; i < days.length; i++) assert.deepEqual(whole[i - start], verdictPointAt(days, benchDays, "equity", i));
  assert.ok(whole.some((p) => p.code != null), "some days are read");
  assert.deepEqual(replayBand({ days, benchDays, kind: "equity", start: days.length }), []);
});

test("the band asks its worker first and keeps the sliced replay as the fallback", () => {
  const hook = src("lib/signals/use-verdict-band.ts");
  assert.match(hook, /new Worker\(new URL\("\.\/verdict-band\.worker\.ts", import\.meta\.url\), \{ type: "module" \}\)/);
  assert.match(hook, /guard = setTimeout\(fallBack, WORKER_WAIT_MS\)/);
  assert.match(hook, /typeof window === "undefined" \|\| typeof Worker === "undefined"/);
  assert.match(src("lib/signals/verdict-band.worker.ts"), /postMessage\(\{ id: job\.id, points: replayBand\(job\) \}\)/);
});

test("the opportunities board shows its kept copy first and asks for a full read only when that copy is stale", () => {
  const page = src("components/bet-value.tsx");
  assert.match(page, /if \(!b\.kept\?\.stale\) return;/);
  assert.match(page, /read\(\{ data: \{ \.\.\.data, fresh: true \} \}\)/);
  const fn = src("lib/bet-value.functions.ts");
  assert.match(fn, /if \(plain && data\?\.fresh !== true\)/);
  assert.match(fn, /if \(plain\) await m\.keepBoard\(/);
});

test("long phone pages draw their top first: halts, a page of questions, buying windows, each commodity group", () => {
  assert.match(src("components/halts-body.tsx"), /useShowFirst\(all, FIRST_ROWS, "halts"\)/);
  assert.match(src("components/bets.tsx"), /useShowFirst\(result\?\.rows \?\? NO_ROWS, FIRST_ROWS, "questions on this page"\)/);
  assert.match(src("components/bets.tsx"), /\{questionRows\.map\(\(row, index\) =>/);
  const windows = src("components/buying-windows.tsx");
  assert.match(windows, /export const FIRST_CARDS = 10;/);
  assert.match(windows, /useState\(FIRST_CARDS\)/);
  const commodities = src("components/commodities.tsx");
  assert.match(commodities, /first=\{group === "All" \? GROUP_FIRST : Infinity\}/);
  // A card picked from the overview opens its own group, where every card is drawn, so the scroll finds it.
  assert.match(commodities, /setGroup\(COMMODITIES\.find\(\(c\) => c\.id === id\)\?\.group \?\? "All"\)/);
});

test("empty cells say why: an unread events calendar and a sportsbook with no line at that number", () => {
  const screener = src("components/screener-table.tsx");
  assert.match(screener, />calendar not read</);
  assert.match(screener, />none found</);
  assert.match(src("components/props-week.tsx"), /: <span className="text-xs">no line<\/span>/);
});

// tabs19 item 1: the live check of 41c1f20b traced the phone market pages' shift (AAPL 0.98, EURUSD=X 0.74, BTC 0.66):
// at about 2.4 s every block under the header moved down 41 px when the sticky "On this page" row first appeared. The
// market pages always grow long, so the row holds its place from the first paint there; other pages keep the old rule.
test("tabs19: the market pages reserve the On this page row from the first paint", () => {
  const bar = src("components/ui/page-sections.tsx");
  assert.match(bar, /reserve = false/);
  assert.match(bar, /if \(subTabs \|\| \(!ready && !reserve\)\) return null;/);
  assert.match(bar, /const shown = ready \? sections : \[\];/);
  assert.doesNotMatch(bar.slice(bar.indexOf("const shown = ready")), /\{sections\.map\(/, "the reserved row lists no section before the page is read");
  assert.match(src("components/desk.tsx"), /<JumpBar tab=\{tab\} onSeen=\{onSeenSections\} reserve=\{reservesJumpBar\(tab\)\} \/>/);
  assert.match(bar, /LONG_IN_FULL: ReadonlySet<string> = new Set\(\[[^\]]*"markets"/);
});

// tabs19 item 4: the display spec (display-spec.ts) over the live check of 41c1f20b found 181 hyphen-minus cells on 9
// tabs. The shared formatters behind the biggest columns now write the true minus.
test("tabs19: Breakout, Strategic and the other leftover columns write the true minus", async () => {
  const { cellProblems } = await import("./display-spec.ts");
  const { pctText } = await import("./breakout-rules.ts");
  const { pctSigned } = await import("./strategic.ts");
  for (const [text, want] of [[pctText(-0.032), "−3.2%"], [pctText(0.5), "50.0%"], [pctText(-0.0004), "0.0%"], [pctSigned(-0.051), "−5.1%"], [pctSigned(0.02), "+2.0%"]] as const) {
    assert.equal(text, want);
    assert.deepEqual(cellProblems(text), [], `${text} passes the display spec`);
  }
  for (const f of ["components/options-chain.tsx", "components/options-explorer.tsx", "components/entry-spread-body.tsx", "components/undervalued-tab.tsx", "components/short-interest.tsx", "components/commodity-companies.tsx"]) assert.match(src(f), /signedMinus\(/, `${f} writes signs with signedMinus`);
});
