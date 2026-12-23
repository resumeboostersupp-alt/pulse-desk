// tabs35, round 4 of the tab track (owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as
// well"). Pure functions where there is one; source checks for page changes that have none. The local walk
// (research/tabs35/audit.md) shows each one drawn.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BAR_LABEL_MAX, BAR_SHORT, barLabel } from "./bar-label.ts";
import { rowGap } from "./extra-rows.ts";
import { NAV_ITEMS } from "../nav.ts";
import { PHONE_FIRST, PHONE_PAGE } from "../screener-columns.ts";
import { picksTimingHeader, readTopPicksTimed } from "../top-picks.server.ts";

// No test here may reach a network: any real request fails the test.
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`tabs35 tests: a real request was attempted (${String(input).slice(0, 80)})`);
}) as typeof fetch;

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
const src = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");

test("the phone bar's fifth label: every page name fits whole or has a short name that fits", () => {
  for (const item of NAV_ITEMS) {
    const label = barLabel(item.id, item.label);
    assert.ok(label.length <= BAR_LABEL_MAX, `${item.id}: "${label}" is longer than ${BAR_LABEL_MAX}`);
    assert.doesNotMatch(label, /…$/, `${item.id}: "${label}" is cut; give it a short name in BAR_SHORT`);
    if (item.label.length <= BAR_LABEL_MAX) assert.equal(label, item.label);
  }
  for (const [id, short] of Object.entries(BAR_SHORT)) assert.ok(short.length <= BAR_LABEL_MAX, `${id}: "${short}"`);
  assert.equal(barLabel("swing", "Swing setups"), "Swing");
  assert.equal(barLabel("new-page", "A page added later with a long name"), "A page ad…");
  const desk = comp("desk.tsx");
  assert.match(desk, /barLabel\(page\.id, page\.label\)/);
  // The full name stays the button's accessible name and its title.
  assert.match(desk, /title=\{page\.label\}><span aria-hidden="true">\{barLabel\(page\.id, page\.label\)\}<\/span><span className="sr-only">\{page\.label\}, more pages<\/span>/);
});

test("Track record: a failed read shows the failed-read line with Try again, not 'Loading the record…' for good", () => {
  const desk = comp("desk.tsx");
  assert.match(desk, /<RecordPage record=\{record\} failed=\{failedNote\(\[\["record", "track record"\]\]\)\} \/>/);
  assert.match(desk, /if \(!result\) return failed \? <>\{failed\}<\/> : <p className="text-sm text-muted">Loading the record…<\/p>;/);
  // The record task marks the feed failed on an error and clears it on an answer (Try again re-runs the task).
  const task = desk.slice(desk.indexOf("record: () => held(fetchRecord())"), desk.indexOf("pulse: () => held(fetchPulse())"));
  assert.match(task, /answered\("record"\)/);
  assert.match(task, /failed\("record"\)\(err\)/);
});

test("desk.tsx: the stored entry and macro results, the free-sweep cards, Politics' groups and the Weather pick tables are not in its first chunk", () => {
  const desk = comp("desk.tsx");
  assert.doesNotMatch(desk, /^import \{[^}]*\} from "@\/lib\/(macro|entry)-results";/m);
  assert.match(desk, /^import type \{ MacroResults, MacroRow \} from "@\/lib\/macro-results";/m);
  assert.match(desk, /^import type \{ EntryResults \} from "@\/lib\/entry-results";/m);
  assert.match(desk, /const loadEntryResults = \(\) => import\("@\/lib\/entry-results"\);/);
  assert.match(desk, /const loadMacroResults = \(\) => import\("@\/lib\/macro-results"\);/);
  for (const m of ["free-sweep", "free-sweep-2", "politics-groups", "weather-pick-tables"]) {
    assert.doesNotMatch(desk, new RegExp(`from "@/components/${m}";`), `${m} is imported by the desk directly`);
  }
  const doors = comp("tabs35-doors.tsx");
  for (const name of ["CheapSweepCard", "WeatherSweep2Card", "TodaySweep2Card", "PoliticsGroups", "WeatherPickTables"]) assert.match(doors, new RegExp(`export const ${name} = door\\(`));
  assert.doesNotMatch(doors, /^import \{[^}]*\} from "@\/components\/(free-sweep|politics-groups|weather-pick-tables)/m);
});

test("the shared change table: a row missing its later figures says why once, across the cells it lacks", () => {
  const full = { price: 1.08, closes: 260, d1: 0.002, w1: 0.01, m1: -0.02, y1: 0.03, place52: 0.4 };
  assert.equal(rowGap(full), null);
  const jump = rowGap({ ...full, w1: null, m1: null, y1: null, place52: null, d1From: "board" });
  assert.deepEqual([jump?.from, jump?.span, jump?.place], ["w1", 4, false]);
  assert.match(jump!.why, /jumps at its last step/);
  // A bar far from the live price: no change at all, the 52-week place kept in its own cell.
  const off = rowGap({ ...full, d1: null, w1: null, m1: null, y1: null, barOff: true });
  assert.deepEqual([off?.from, off?.span, off?.place], ["d1", 4, true]);
  const none = rowGap({ price: null, closes: 0, d1: null, w1: null, m1: null, y1: null, place52: null }, { feed: "USDNGN=X", at: "2026-12-22T00:00:00Z", none: true });
  assert.deepEqual([none?.from, none?.span], ["price", 6]);
  assert.match(none!.why, /no daily history at the source/);
  const few = rowGap({ price: 480, closes: 1, d1: null, w1: null, m1: null, y1: null, place52: null });
  assert.deepEqual([few?.from, few?.span], ["d1", 5]);
  // Cells drawn per row always add up to the header's (Last close, 4 changes, Place = 6).
  for (const g of [jump!, off!, none!, few!]) {
    const cells = (g.from === "price" ? 0 : 1) + (g.from === "w1" ? 1 : 0) + g.span + (g.place ? 1 : 0);
    assert.equal(cells, 6, JSON.stringify(g));
  }
  const table = comp("market-extra.tsx");
  assert.match(table, /const gap = rowGap\(r\.changes, r\.source\);/);
  assert.match(table, /<td colSpan=\{gap\.span\}/);
  assert.match(table, /<td className="sticky left-0 z-10 bg-surface py-1\.5 pr-3">/);
});

test("long phone lists start short: the alerts list eight events, the screener fifteen cards", () => {
  assert.equal(PHONE_FIRST, 15);
  assert.ok(PHONE_PAGE >= PHONE_FIRST);
  assert.match(comp("screener-table.tsx"), /useState\(PHONE_FIRST\)/);
  assert.match(comp("board.tsx"), /<PhoneList first=\{8\} total=\{events\.length\} noun="events"/);
});

test("What to buy's read says how it went: the kept picture or a rebuild, timed per step", async () => {
  let t = 0;
  const clock = () => (t += 5);
  const fresh = new Date().toISOString();
  const keptView = { v: 1, best: { any: true } };
  // The read is one kv row through sql.query; a fake answering it with a picture kept a minute ago (no database).
  const asked: string[] = [];
  const sql = { query: async (text: string, args: unknown[]) => (asked.push(`${text}|${String(args[0])}`), [{ value: keptView, at: fresh }]) } as never;
  const read = await readTopPicksTimed(sql, Date.parse(fresh) + 60_000, clock);
  assert.equal(read.source, "kept");
  assert.equal(read.buildMs, null);
  assert.equal(read.keptMs, 5);
  assert.deepEqual(asked, ["select value, at from kv where key = $1|top-picks-view"]);
  assert.equal(picksTimingHeader({ source: "kept", keptMs: 3.21, buildMs: null }, 1.5), 'db;dur=1.5, kv;desc="kept";dur=3.2');
  assert.equal(picksTimingHeader({ source: "built", keptMs: 2, buildMs: 2310.04 }, 0), 'db;dur=0.0, kv;desc="built";dur=2.0, build;dur=2310.0');
  assert.equal(picksTimingHeader({ source: "kept", keptMs: Number.NaN, buildMs: null }, -1), 'db;dur=0.0, kv;desc="kept";dur=0.0');
  const fn = src("src/lib/top-picks.functions.ts");
  assert.match(fn, /setResponseHeader\("Server-Timing", picksTimingHeader\(read, dbMs\)\)/);
  assert.match(src("scripts/smoke.mjs"), /entry\.serverTiming = String\(st\)\.slice\(0, 200\)/);
});

test("key shots: the Kalshi bet panel opens on the Events view, where the rows with a panel are; a tall section's photo starts at its top", () => {
  // Read as text: the list's module is plain JavaScript without types, and a typed import would type-check it.
  assert.match(src("scripts/key-shots-lib.mjs"), /\{ id: "kalshi-bet-panel", path: "\/\?tab=kalshi&v=events", open: 'main button\[aria-haspopup="dialog"\]' \}/);
  // The Events view draws RowList, whose row buttons open the panel (aria-haspopup="dialog").
  const value = comp("bet-value.tsx");
  assert.ok(value.indexOf('<View k="events"') >= 0 && value.indexOf("<RowList", value.indexOf('<View k="events"')) > 0);
  assert.match(comp("ui/detail-drawer.tsx"), /className="row-item" aria-haspopup="dialog"/);
  const shots = src("scripts/key-shots.mjs");
  // tabs36: the offset under the pinned bars is measured on the page (see src/lib/tabs36/tabs.test.ts).
  assert.match(shots, /el\.scrollIntoView\(\{ block: "start" \}\);/);
  assert.match(shots, /\.click\(\{ timeout: 20_000 \}\)/);
});

test("Today's signal lists: each column may shrink, so a long one-line row is cut inside the card on a phone", () => {
  const today = comp("signals-today.tsx");
  const cols = today.match(/<div className="min-w-0">\s*<h3 className="text-sm font-semibold">(Your starred markets|Today&apos;s)/g) ?? [];
  assert.equal(cols.length, 4, "both columns, in the list and in its placeholder");
});

test("figure columns are right-aligned in the tables that had none (desk research tables, What passed, bet tables)", () => {
  // Header and cell of each figure column carry text-right; text columns (verdicts, names) stay left.
  const count = (f: string) => (comp(f).match(/<th\b[^>]*text-right/g) ?? []).length;
  const floor: Record<string, number> = { "desk.tsx": 111, "works.tsx": 31, "bets.tsx": 12, "bet-gaps.tsx": 18, "bets-strategy.tsx": 13, "challenge.tsx": 19, "macro-markets.tsx": 8, "pm-edge.tsx": 5, "model-portfolio.tsx": 16 };
  for (const [f, n] of Object.entries(floor)) assert.ok(count(f) >= n, `${f}: ${count(f)} right-aligned headers, expected at least ${n}`);
  // A verdict column stays left: the macro test table's Verdict header has no text-right.
  assert.match(comp("desk.tsx"), /<th className="py-1 font-medium">Verdict<\/th>/);
});

test("phone cards: a long column name gets the lines it needs above its figure instead of one cut line", async () => {
  const { labelLines } = await import("./card-label.ts");
  assert.equal(labelLines("Graded"), 1);
  assert.equal(labelLines("Their government money"), 1, "22 characters fit one line of a 375 px card column");
  assert.equal(labelLines("Miss score, ours vs that figure"), 2);
  assert.equal(labelLines("Against the figure it has to beat"), 2);
  assert.equal(labelLines("A column name long enough to need more than three lines of the small type"), 3);
  const wide = comp("ui/wide-table.tsx");
  assert.match(wide, /cell\.setAttribute\("data-label-lines", String\(lines\)\)/);
  const css = src("src/styles.css");
  assert.match(css, /td\[data-label-lines="2"\]:not\(:first-child\) \{\s*padding-top: 2\.25rem !important;/);
  assert.match(css, /td\[data-label-lines\]:not\(:first-child\)::after \{\s*white-space: normal;/);
});
