// uiux9's desk.tsx wiring (shipped as uiux9-desk.patch, because other builders change desk.tsx this round): the Best
// plays lead card above Today's open windows, Explosive's research fold built on first open, and the How-to-read row
// and Signals strip under the page's own header on the market page, the Screener and Bets.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const desk = readFileSync(new URL("../../components/desk.tsx", import.meta.url), "utf8");

test("Today: the Best plays card is drawn just before the open buying windows", () => {
  const best = desk.indexOf('{ tab: "today", id: "bestplays", title: "Best plays", node: <TodayBestPlays onGo={() => go("windows")} /> }');
  const windows = desk.indexOf('{ tab: "today", id: "windows", title: "Open buying windows"');
  assert.ok(best > 0 && windows > best);
});

test("Explosive › Research: the fold is built the first time it opens", () => {
  assert.match(desk, /<Fold lazy summary="Research behind this tab" hint="the signals tested, the exploder study and the research map"/);
});

test("the frame goes under the header where frameUnderHeader says, and is not drawn twice", () => {
  assert.match(desk, /const frameUnder = frameUnderHeader\(tab, !!selected\);/);
  assert.match(desk, /\{!frameUnder && <HowToRead tab=\{tab\} \/>\}/);
  assert.match(desk, /isStripTab\(tab\) && \(tab !== "markets" \|\| selected\) && !frameUnder \?/);
  assert.match(desk, /\{selected\.kind === "equity" && <MarketstackFacts symbol=\{selected\.id\} \/>\}\n\s*\{frameNode \? <div className="mt-3" data-frame-under-header="">\{frameNode\}<\/div> : null\}/);
  assert.match(desk, /<Screener\n\s*frame=\{frameNode\}/);
  assert.match(desk, /<\/section>\n\s*\{frame\}\n\n\s*<ViewBar \/>\n\s*<View k="every">/);
  assert.equal((desk.match(/frame=\{frameNode\}/g) ?? []).length, 4);
});
