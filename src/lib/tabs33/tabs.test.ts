// tabs33 round 2 of the tab track (owner 2026-12-23: "do that at least 5 times and make sure you get meaningful upgrades
// each time"): source checks for the page changes that have no pure function of their own. The local walk
// (research/tabs33/audit.md) shows each one drawn.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");

test("Today leads with its heading; the lead's place is held only while the board is read; Signals today sits under it", () => {
  const desk = comp("desk.tsx");
  const today = desk.slice(desk.indexOf("function Today({"));
  assert.match(today, /<TabLead className="mt-1" hold=\{!board && !boardError\} text=\{todayText\} \/>/);
  assert.ok(today.indexOf("{signals ?") > today.indexOf('<h1 className="text-2xl font-semibold tracking-tight">Today</h1>'), "Signals today is drawn under the heading");
  assert.ok(today.indexOf("{signals ?") < today.indexOf("<ProofStrip />"));
  // The desk hands it in instead of drawing it above Today.
  assert.match(desk, /signals=\{<SignalsToday watch=\{watch\}/);
  assert.doesNotMatch(desk, /\{tab === "today" && <SignalsToday /);
});

test("Today's tiles: a failed board is one line with Try again; a market missing from the board is one line, not dashes", () => {
  const desk = comp("desk.tsx");
  const today = desk.slice(desk.indexOf("function Today({"));
  assert.match(today, /\{boardNote \?\? <ul aria-label="Market strip"/);
  assert.match(today, /if \(board && !has\) \{[\s\S]{0,300}data-tile-missing=""[\s\S]{0,200}No price on the board just now/);
});

test("Try again reads the price board alone; its line shows on Today, the four price lists and the market list", () => {
  const desk = comp("desk.tsx");
  const retry = desk.slice(desk.indexOf("const retryBoard = () => {"), desk.indexOf("const boardNote ="));
  assert.match(retry, /readWithin\(fetchBoard\(\), "The price board", BOARD_DEADLINE_MS\)/);
  assert.match(retry, /\.then\(\(rows\) => takeBoard\(rows\)\)/);
  assert.doesNotMatch(retry, /refresh\(\)/, "not the whole page's refresh");
  assert.match(desk, /const boardNote = boardError && boardFailedAt != null && !board \? <FeedFailedNote failures=\{\{ board: \{ at: boardFailedAt, why: boardError \} \}\} feeds=\{\[\["board", "price board"\]\]\} onRetry=\{retryBoard\} \/> : null;/);
  assert.match(desk, /setBoardError\(err instanceof Error \? err\.message : "Could not load markets"\);\s*setBoardFailedAt\(Date\.now\(\)\);\s*note\("Prices failed"\);/);
  assert.match(desk, /\{boardNote\}\s*\{\/\* UI round 5: the page's figures at a glance/);
  assert.match(desk, /\{boardError \? <div className="px-3 pt-3">\{boardNote \?\?/);
  // The failed list's download button is held out of sight, as while loading ("Download 0 (CSV)").
  assert.match(desk, /className=\{loading \|\| \(error && !total\) \? "invisible" : undefined\}/);
});

test("Site status on a phone: two rows and two lines of what fixes them per group, the rest a tap away", () => {
  const s = comp("site-status.tsx");
  assert.match(s, /export const PHONE_ROWS = 2;/);
  assert.match(s, /open\.has\(todo\) \? undefined : "max-sm:\[&>li:nth-child\(n\+3\)\]:hidden"/);
  assert.match(s, /open\.has\(todo\) \? "" : "max-sm:line-clamp-2"/);
  assert.match(s, /\(list\.length > PHONE_ROWS \|\| todo\.length > PHONE_FIX_CHARS\) && !open\.has\(todo\)/);
  assert.match(s, /className="ml-4 min-h-11 text-xs text-primary underline underline-offset-2 sm:hidden" data-status-more=""/);
  // An owner decision's reason: two lines on a phone, with a button for the rest; the expiry stays in the first line.
  assert.match(s, /Owner decision \(until \{r\.ack\.expires\}\): /);
  assert.match(s, /Read the whole decision/);
});

test("the Signal card's sources are one line that opens; the line that these are not orders stays open", () => {
  const s = comp("signal-card.tsx");
  const card = s.slice(s.indexOf("export function SignalCard"));
  const fold = card.indexOf('data-signal-sources=""');
  assert.ok(fold > 0);
  assert.ok(card.indexOf("Computed from {read.source}") > fold, "the source line is inside the fold");
  const notOrders = card.indexOf("These are rule readings and their records, not orders");
  assert.ok(notOrders > card.indexOf("</details>", fold), "outside the fold");
});

test("sixteen more single-tab parts load their code when their tab opens, each in a Suspense that holds its place", () => {
  const desk = comp("desk.tsx");
  const parts: Array<[string, string]> = [["CheapStocks", "cheap-stocks"], ["Commodities", "commodities"], ["StrategicMaterials", "strategic"], ["LiveMonitorPage", "live-monitor"], ["OptionsActivity", "options-activity"], ["ScreenAll", "screen-all"], ["EveryStock", "screener-every"], ["MacroExtraSection", "macro-extra"], ["CryptoBoard", "crypto-board"], ["EconCalendar", "econ-calendar"], ["NflverseUsage", "nflverse-usage"], ["SpikesPanel", "spikes"], ["SportsSlate", "sports-slate"], ["PropsBook", "props-book"], ["WeatherForwardRecord", "weather-forward-record"], ["ScreenerTable", "screener-table"]];
  for (const [name, mod] of parts) {
    assert.ok(desk.includes(`const ${name} = lazy(() => import("@/components/${mod}").then((x) => ({ default: x.${name} })));`), name);
    assert.ok(!new RegExp(`^import \\{[^}]*\\b${name}\\b[^}]*\\} from "@/components/${mod}";`, "m").test(desk), `${name} is not imported up front`);
    const uses = [...desk.matchAll(new RegExp(`<${name}\\b`, "g"))].map((m) => m.index ?? 0);
    assert.ok(uses.length > 0, name);
    for (const at of uses) assert.match(desk.slice(Math.max(0, at - 120), at), /<Suspense fallback=\{<PartLoading name="[^"]+" rows=\{8\}( screen)? \/>\}>$/, `${name} at ${at}`);
  }
  // Nothing else the first load draws imports them up front.
  for (const f of ["app-shell.tsx", "tab-shell.tsx", "signals-today.tsx", "board.tsx"]) assert.doesNotMatch(comp(f), /from "@\/components\/(cheap-stocks|commodities|strategic|live-monitor|options-activity|screen-all|screener-every|macro-extra|crypto-board)"/, f);
});

test("the Glossary on a phone: three words a group until opened; a search, a jump link or a link to a word opens it", () => {
  const s = comp("plain/glossary-page.tsx");
  assert.match(s, /export const GLOSSARY_PHONE_ROWS = 3;/);
  assert.match(s, /const whole = !!q\.trim\(\) \|\| open\.has\(group\);/);
  assert.match(s, /whole \? "" : "max-sm:\[&>div:nth-child\(n\+4\)\]:hidden"/);
  assert.match(s, /href=\{`#\$\{glossaryAnchor\(g\)\}`\} onClick=\{\(\) => openGroup\(g\)\}/);
  assert.match(s, /window\.location\.hash\.replace\(\/\^#term-\/, ""\)/);
  assert.match(s, /Show all \{rows\.length\} words in \{group\}/);
});

test("the header: the breadcrumb is clipped, the search box keeps one word (an icon from 1024 to 1535 px since uiux8), nothing overlaps", () => {
  const desk = comp("desk.tsx");
  assert.match(desk, /<nav aria-label="Breadcrumb" className="crumb hidden overflow-hidden lg:flex">/);
  // uiux8: the page's name comes from crumbOf (src/lib/uiux8/wayfinding.ts).
  assert.match(desk, /<span className="min-w-0 truncate font-medium text-fg" aria-current="page" title=\{crumb\.page\}>\{crumb\.page\}<\/span>/);
  assert.match(desk, /<div className="min-w-0 flex-1 lg:mx-auto lg:max-w-md lg:max-2xl:flex-none 2xl:min-w-\[7\.5rem\]">/);
  assert.match(desk, /lg:max-2xl:w-11 lg:max-2xl:pr-0 2xl:pr-14"/);
  assert.match(desk, /<span className="truncate lg:max-2xl:sr-only"><span className="2xl:hidden">Search<\/span><span className="hidden 2xl:inline">Search a ticker, page, section, test or source<\/span><\/span>/);
});

test("a failed read is not an empty list: buying windows (tab and Today's card) and the swing ranking's record", () => {
  const bw = comp("buying-windows.tsx");
  assert.match(bw, /if \(!r\.value && !r\.loading && r\.failed\) return \{ load: \{ store: null, unavailable: WINDOWS_READ_FAILED \}, copyAt: null \};/);
  const sw = comp("swing2-panel.tsx");
  const track = sw.slice(sw.indexOf("export function Swing2Track"));
  assert.ok(track.indexOf("could not be read just now") < track.indexOf(`<EmptyState title="No list written yet."`), "the failed read is said before the empty state");
});

test("the price pages' glance tiles give a move with the same two decimals as the rest of the page", () => {
  assert.match(comp("board-kpis.tsx"), /`Biggest fall \$\{b\.worst\.symbol\} \$\{fmtPct\(b\.worst\.change, 2\)\}`/);
});
