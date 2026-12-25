// tabs32 round 1 (owner 2026-12-22: "Upgrade every tab as well. Audit everything"): source checks for the tab fixes that
// have no pure function of their own. The local walk (research/tabs32/audit.md) shows each one drawn.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");

test("the Signal card's readings lead with label and value; the line is one line that opens, with the record or source in it", () => {
  const s = comp("signal-card.tsx");
  const cell = s.slice(s.indexOf("function ReadingCell"), s.indexOf("function ChipBox"));
  assert.match(cell, /data-reading-value=""\>\{value\}/);
  assert.match(cell, /<details className="group mt-0\.5" data-reading-fold="">/);
  assert.match(cell, /<summary[^>]*title=\{line\}>/);
  assert.match(cell, /truncate group-open:whitespace-normal">\{line\}/);
  assert.ok(cell.indexOf("{note}") > cell.indexOf("</summary>"), "the record or source line is inside the fold");
  // Both the indicator chips and the context readings use it; the as-of date stays on the closed cell.
  assert.match(s, /<ReadingCell id=\{chip\.id\} kind="chip"/);
  assert.match(s, /<ReadingCell key=\{c\.id\} id=\{c\.id\} kind="context"[^>]*asOf=\{c\.asOf\}/);
  assert.match(cell, /\{asOf \? <span className="ml-auto shrink-0 text-\[11px\]"/);
});

test("a read that failed says so instead of an empty list or Loading… for good", () => {
  const desk = comp("desk.tsx");
  // The price lists: "0 names" only when the read worked.
  // tabs33: the Try again button sits on the failed-board line above the list, so the list's own words stay short.
  assert.match(desk, /!total && error && !query \? `The price list could not be read just now\. \$\{blurb\}`/);
  // Today's board: a failed read (null) is not "not worked out yet".
  assert.match(comp("board.tsx"), /load === null \? "The board could not be read just now; reloading the page asks again\." : "The board has not been worked out yet\."/);
  // Catalysts: a failed request sets `unavailable`, which every panel already shows.
  assert.match(comp("catalysts-tab.tsx"), /\.catch\(\(\) => !cancel && setGot\(\{ unavailable: CATALYSTS_READ_FAILED \} as T\)\)/);
  // Screener and Top-ranked stocks: the failed-feed line with its Try again button, and no endless Loading.
  // uiux9: the desk may hand the Screener its How-to-read row and Signals strip (frame) first.
  assert.match(desk, /\{failedNote\(\[\["screener", "stock scan"\]\]\)\}\s*<Screener\s*(?:frame=\{frameNode\}\s*)?failed=\{!screener && !!feedFailed\.screener\}/);
  assert.match(desk, /failed \? "The latest scan did not load; the line above says why, with a button to ask again\." : "Loading the latest scan…"/);
  // The two feeds record a failure (failedNote reads it) and clear it when they answer.
  for (const k of ["screener", "plays"]) {
    const task = desk.slice(desk.indexOf(`      ${k}: () => held(`), desk.indexOf(`      ${k}: () => held(`) + 700);
    assert.match(task, new RegExp(`answered\\("${k}"\\);[\\s\\S]*\\.catch\\(\\(err\\) => \\{[\\s\\S]*failed\\("${k}"\\)\\(err\\);`), k);
  }
  assert.match(desk, /\{failedNote\(\[\["plays", "stored rankings"\]\]\)\}\s*<PlaysPage\s*result=\{plays\}\s*failed=\{!plays && !!feedFailed\.plays\}/);
});

test("the Screener tab reads its own scan with the price board, not after other tabs' feeds", () => {
  const desk = comp("desk.tsx");
  const feeds = desk.slice(desk.indexOf("const TAB_FEEDS"), desk.indexOf("export function Desk("));
  assert.match(feeds, /\n  screener: \["screener"\],/);
});

test("pages drawn on one tab only load their code when that tab opens; the changelog is read after the first paint", () => {
  const desk = comp("desk.tsx");
  for (const [name, mod] of [["ModelPortfolio", "model-portfolio"], ["Picks", "picks"], ["HoldingsPage", "holdings"], ["ChallengePage", "challenge"], ["ModelPage", "model-page"], ["WorksPage", "works"], ["BetsPage", "bets"], ["NflDesk", "nfl-desk"], ["PropsWeek", "props-week"], ["ChangelogPage", "changelog"]]) {
    assert.ok(desk.includes(`const ${name} = lazy(() => import("@/components/${mod}").then((m) => ({ default: m.${name} })));`), name);
    assert.ok(!new RegExp(`^import \\{[^}]*\\b${name}\\b[^}]*\\} from "@/components/${mod}";`, "m").test(desk), `${name} is not imported up front`);
    // Every place it is drawn sits in a Suspense boundary that holds the place.
    const uses = [...desk.matchAll(new RegExp(`<${name}\\b`, "g"))].map((m) => m.index ?? 0);
    assert.ok(uses.length > 0, name);
    for (const at of uses) {
      const before = desk.slice(Math.max(0, at - 200), at);
      assert.match(before, /<Suspense fallback=\{<PartLoading name="[^"]+" rows=\{8\} screen \/>\}>\s*(<NflHold>)?\s*$/, `${name} at ${at}`);
    }
  }
  assert.doesNotMatch(desk, /^import \{ CHANGELOG \} from "@\/lib\/changelog";/m);
  assert.match(desk, /void import\("@\/lib\/changelog"\)\.then\(\(m\) => alive && setReleaseDates\(m\.CHANGELOG\.map\(\(r\) => \(\{ date: r\.date \}\)\)\)\)/);
  // No other component the first page load draws imports the changelog list or these pages up front.
  for (const f of ["app-shell.tsx", "health-pill.tsx", "health-dot.tsx", "site-status.tsx", "tab-shell.tsx"]) assert.doesNotMatch(comp(f), /from "@\/lib\/changelog"|from "@\/components\/(bets|model-page|picks|works|changelog)"/, f);
});
