// tabs39, round 8 of the tab track (owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as
// well"). Pure functions where there is one; source checks for page changes that have none. The local walk
// (research/tabs39/audit.md) shows each one drawn where a bet tab is not involved.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { closeAfter } from "../test-pglite.ts";
import { loadRevenueLag } from "../revenue-lag.server.ts";
import { chipWords, earningsLine, nextEarningsOf } from "../next-earnings.ts";
import type { SecFacts } from "../outside/sec-facts.ts";

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
const lib = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  return (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
}

const facts = (vals: number[]): SecFacts => ({
  quarters: vals.map((val, i) => ({ end: new Date(Date.UTC(2026, 9 - 3 * (vals.length - 1 - i), 0)).toISOString().slice(0, 10), val, form: "10-Q" })),
  filed: "2026-11-05", tag: "Revenues",
});
const closes = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => ({ day: new Date(Date.UTC(2026, 7, 1) + i * 86_400_000).toISOString().slice(0, 10), close: from + ((to - from) * i) / (n - 1) }));

test("setups/revenue: the stored copy is served with no SEC or price request, and matches what the full read stored", async () => {
  const sql = await memory();
  const now = Date.parse("2026-12-02T15:00:00Z");
  const companies: Array<[string, string]> = [["AAA", "Aaa"], ["BBB", "Bbb"]];
  let asked = 0;
  const full = {
    sql, companies,
    tickers: async () => { asked += 1; return { AAA: "0000000001", BBB: "0000000002" }; },
    facts: async (cik: string) => { asked += 1; return cik.endsWith("1") ? facts([100, 130]) : facts([100, 101]); },
    closes: async () => { asked += 1; return closes(120, 100, 105); },
  };
  // An empty store: the stored read answers at once with nothing read, and asks nobody.
  const refuse = async () => { throw new Error("the stored read must not ask any source"); };
  const none = { sql, companies, tickers: refuse, facts: refuse, closes: refuse, storedOnly: true };
  const empty = await loadRevenueLag(now, none);
  assert.deepEqual([empty.read, empty.waiting, empty.rows.length, empty.readAt], [0, 2, 0, null]);
  const v = await loadRevenueLag(now, full);
  assert.ok(asked > 0, "positive control: the full read asked its sources");
  const kept = await loadRevenueLag(now + 30 * 86_400_000, none);
  assert.deepEqual(kept, v, "a month later the stored read still serves the last figures read, unchanged");
  assert.equal(kept.hits, 1);
});

test("setups/revenue: the page asks for the stored copy first, then the full read; a stored answer never replaces a newer one", () => {
  const fns = lib("revenue-lag.functions.ts");
  assert.match(fns, /\.validator\(\(input\?: \{ stored\?: boolean \}\) => \(\{ stored: input\?\.stored === true \}\)\)/);
  assert.match(fns, /loadRevenueLag\(Date\.now\(\), \{ storedOnly: data\.stored \}\)/);
  const body = comp("revenue-lag-body.tsx");
  const first = body.indexOf("fetchView({ data: { stored: true } })");
  const second = body.indexOf("fetchView({ data: {} })");
  assert.ok(first > 0 && second > first, "stored first, then the full read");
  assert.match(body, /alive && v && v\.read > 0 && setView\(\(old\) => old \?\? v\)/, "only into an empty page, and only when something is stored");
  assert.match(body, /checking && <span className="text-muted" data-revenue-checking="">/);
  // The server reads the store before any outside request when storedOnly is set.
  const server = lib("revenue-lag.server.ts");
  assert.ok(server.indexOf("if (deps.storedOnly) return viewOf(") < server.indexOf("await tickers("), "the stored answer returns before the SEC list is read");
});

test("the ticker header's earnings chip: 'none ahead' in a box that follows its text when it wraps", () => {
  const today = "2030-12-22";
  const e = nextEarningsOf({ earnings: { date: "2030-12-19", timing: "before the open", fiscalQuarter: null, consensus: null, confirmed: true, sources: [] }, earningsAt: "2030-12-18T12:00:00Z" } as never, today);
  const line = earningsLine(e, today, Date.parse("2030-12-22T12:00:00Z")).text;
  assert.equal(line, "Earnings: none on the calendar ahead (read Dec 18)", "the full line elsewhere is unchanged");
  assert.equal(chipWords(line), "Next earnings: none ahead (read Dec 18)");
  assert.ok(chipWords(line).length <= 40, "fits one line of a 375 px phone");
  assert.equal(chipWords("Earnings Wed Mar 26 before open, in 94 days (expected)"), "Next earnings: Wed Mar 26 before open, in 94 days (expected)");
  assert.equal(chipWords("Earnings: not read for this company"), "Next earnings: not read for this company");
  const cell = comp("ui/earnings-cell.tsx");
  assert.match(cell, /<span className=\{`rounded-2xl border border-border px-2 py-0\.5 \$\{full\.old/);
  assert.match(cell, /\{chipWords\(full\.text\)\}/);
});

test("Where prices are heading: on a phone the direction answer stays in view and why opens with one tap", () => {
  const h = comp("heading-block.tsx");
  assert.match(h, /Direction<span className="normal-case tracking-normal sm:hidden">: \{dir\.says\}<\/span>/);
  assert.match(h, /<PhoneFold holds="why, and the test behind it"><SaysMeansTrust says=\{dir\.says\} means=\{dir\.means\} trust=\{dir\.trust\} \/><\/PhoneFold>/);
  // PhoneFold shows its contents on a computer (max-sm:hidden only).
  assert.match(comp("ui/phone-list.tsx"), /<div className=\{open \? "" : "max-sm:hidden"\}>\{children\}<\/div>/);
});

test("Today: each call's reading line may take two lines, so the rule's record is read, not cut", () => {
  const s = comp("signals-today.tsx");
  assert.match(s, /<span className="line-clamp-2 text-\[11px\] text-muted" data-reading-line="">\{x\.r === "buy" && isBuyCode\(codeOf\(x\.r, x\.v\)\) \? "" : `Reading: \$\{READING_WORDS\[x\.r\]\} · `\}\{x\.note \?\? /);
  assert.doesNotMatch(s, /block truncate text-\[11px\] text-muted">Reading: \{READING_WORDS/);
});

test("four long tables scroll in their own box with the header kept in view", () => {
  const cases: Array<[string, RegExp, RegExp]> = [
    // tabs40: on a phone the two options tables are cards; the boxed table is drawn from the small width up (hidden sm:block).
    ["options-big.tsx", /<div className="mt-2 hidden max-h-\[75vh\] overflow-auto sm:block" tabIndex=\{0\} aria-label="Big and unusual calls, scrolls">\n\s+<table className="w-full text-left text-sm">\n\s+<thead className="sticky top-0 z-10 bg-surface text-xs text-muted">/, /./],
    ["options-unusual.tsx", /<div className="hidden max-h-\[75vh\] overflow-auto sm:block" tabIndex=\{0\} aria-label="Unusual options, scrolls">\n\s+<table className="unusual-table w-full text-left text-sm">\n\s+<thead className="sticky top-0 z-10 bg-surface text-xs text-muted">/, /<\/table>\n\s+<\/div>\n\s+\{noOwnAvg &&/],
    // tabs41: a computer's box (a phone draws the trades as one line each).
    ["challenge.tsx", /<div className="hidden max-h-\[70vh\] overflow-auto sm:block" tabIndex=\{0\} aria-label="Every pretend trade, scrolls">\n\s+<table className="w-full text-left text-xs">\n\s+<thead className="sticky top-0 z-10 bg-surface text-\[11px\] uppercase tracking-wider text-muted">/, /./],
    ["cheap-context.tsx", /<div className="mt-3 hidden max-h-\[75vh\] overflow-auto sm:block" tabIndex=\{0\} aria-label="Flags still running, scrolls">\n\s+<table className=\{`w-full text-sm/, /<thead className="sticky top-0 z-20 bg-surface">/],
  ];
  for (const [f, box, more] of cases) {
    const s = comp(f);
    assert.match(s, box, f);
    assert.match(s, more, f);
  }
  // The flags table's frozen Stock column stays under the sticky header when both scroll (z-10 under z-20).
  assert.match(comp("cheap-context.tsx"), /<th className="sticky left-0 z-10 bg-surface py-1 pr-3 font-medium">Stock<\/th>/);
});

test("Weather › Ladders: a station with only a folded day no longer stretches to its neighbour's height, and the key shot finds a drawn pick", async () => {
  const desk = comp("desk.tsx");
  assert.match(desk, /<PhoneList as="div" first=\{3\} total=\{\(cities \?\? \[\]\)\.length\} noun="stations' ladders" className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">/);
  // The folded decided day holds its whole day block (and its pick pair) inside a closed fold.
  assert.match(desk, /summary=\{`\$\{forecast\.day\}: all but decided`\}[^\n]*\n\s+\{dayBlock\(forecast\)\}/);
  const { KEY_SHOTS } = (await import(new URL("../../../scripts/key-shots-lib.mjs", import.meta.url).href)) as { KEY_SHOTS: Array<{ id: string; scrollTo?: string }> };
  assert.equal(KEY_SHOTS.find((s) => s.id === "weather-pick")?.scrollTo, '[data-pick-pair="Weather"]:visible');
  // key-shots.mjs hands scrollTo to page.locator(), whose CSS engine takes Playwright's :visible (checked against a
  // hidden-then-shown page: the plain selector found the folded pair, :visible the drawn one; research/tabs39/audit.md).
  assert.match(readFileSync(new URL("../../../scripts/key-shots.mjs", import.meta.url), "utf8"), /const target = page\.locator\(shot\.scrollTo\)\.first\(\);/);
});
