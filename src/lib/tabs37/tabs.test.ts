// tabs37, round 6 of the tab track (owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as
// well"). Pure functions where there is one; source checks for page changes that have none. The local walk
// (research/tabs37/audit.md) shows each one drawn.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inExCalendar, passedExText, upcomingEx } from "./ex-day.ts";
import { movedView } from "../page-views.ts";

// No test here may reach a network: any real request fails the test.
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`tabs37 tests: a real request was attempted (${String(input).slice(0, 80)})`);
}) as typeof fetch;

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
const src = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test("dividends: a stored next ex-day estimate that has passed is not a next ex-day", () => {
  const today = day(0);
  assert.equal(upcomingEx(day(-9), today), null, "nine days ago (the live table on 2026-12-23) is not next");
  assert.equal(upcomingEx(today, today), null, "today is not after today (summarise's rule)");
  assert.equal(upcomingEx(day(1), today), day(1));
  assert.equal(upcomingEx(null, today), null);
  assert.equal(upcomingEx("not a day", today), null);
  assert.equal(inExCalendar(day(-1), today, day(60)), false);
  assert.equal(inExCalendar(day(5), today, day(60)), true);
  assert.equal(inExCalendar(day(61), today, day(60)), false);
  assert.match(passedExText(day(-3), today) ?? "", new RegExp(`^~${day(-3)} has passed; a new estimate comes with the payer's next read$`));
  assert.equal(passedExText(day(3), today), null);
  const tab = comp("dividends-tab.tsx");
  assert.match(tab, /only: \(r\) => inExCalendar\(r\.nextEst, horizon\.today, horizon\.to\)/);
  assert.match(tab, /value: \(r\) => upcomingEx\(r\.nextEst, newYorkNow\(Date\.now\(\)\)\.day\)/);
  assert.match(tab, /const nextEst = upcomingEx\(stored, today\);/);
  assert.match(tab, /\["Next ex-day", upcomingEx\(row\.nextEst, newYorkNow\(Date\.now\(\)\)\.day\)/);
});

test("futures: the sessions table starts with 12 markets on a phone and keeps the market in view", () => {
  const m = comp("macro-markets.tsx");
  assert.match(m, /const phone = usePhoneRows\(12, drawn\.length, "markets"\);/);
  assert.match(m, /<tr key=\{r\.id\} className=\{`border-b border-border\/60 align-top \$\{phone\.rowClass\(place\.get\(r\.id\) \?\? 0\)\}`\}>/);
  assert.match(m, /<tr className=\{phone\.rowClass\(place\.get\(inGroup\(g\)\[0\]\?\.id \?\? ""\) \?\? 0\)\}>/);
  assert.match(m, /\{rows\.length > 0 && phone\.more\}/);
  assert.match(m, /<table className="first-frozen w-full min-w-\[720px\] text-sm">/);
});

test("text tables wider than a phone keep their first column in view", () => {
  assert.match(comp("analyst-insider-body.tsx"), /<table className="first-frozen w-full min-w-\[36rem\] text-left text-sm">/);
  assert.match(comp("data-status.tsx"), /<table className="first-frozen w-full min-w-\[40rem\] text-left text-xs">\n[^\n]*\n\s*<thead className="sticky top-0 z-10 bg-surface text-muted">\n\s*<tr>\n\s*<th className="py-1 pr-2 font-medium">Provider<\/th>/);
  // model health: the name first (the one-word state was first), frozen, under a header that stays on top.
  const mh = comp("model-health.tsx");
  assert.match(mh, /<table className="first-frozen w-full min-w-\[44rem\] text-left text-xs">\n\s*<thead className="sticky top-0 z-10 bg-surface text-muted">\n\s*<tr>\n\s*<th className="py-1 pr-2 font-medium">Model or record<\/th>\n\s*<th className="py-1 pr-2 font-medium">State<\/th>/);
  assert.ok(mh.indexOf("{r.name}") < mh.indexOf("{LEVEL_WORDS[r.level]}"), "the row's cells follow the header's order");
  const pm = comp("pm-edge.tsx");
  assert.equal((pm.match(/<table className="first-frozen /g) ?? []).length, 3);
  assert.match(pm, /<td className="py-2 pr-3 max-sm:max-w-\[10rem\]">\n\s*<span className="block">\{r\.question\}<\/span>/);
});

test("an old address whose sub-tab moved is drawn on its new page from the first paint", () => {
  assert.deepEqual(movedView("record", "edge"), { tab: "report", v: "edge" });
  assert.equal(movedView("record", "calls"), null);
  const route = src("src/routes/index.tsx");
  assert.match(route, /const moved = movedView\(first, view\);\n\s*return <Desk initialTab=\{moved\?\.tab \?\? first\} initialView=\{moved\?\.v \?\? view\} \/>;/);
});

test("the phone's page row leaves out a group name that a page in it already carries", () => {
  assert.match(comp("desk.tsx"), /\{!hereMenu\.items\.some\(\(item\) => item\.label === \(hereMenu\.short \?\? hereMenu\.label\)\) && <span className="t-label shrink-0 pr-1">\{hereMenu\.short \?\? hereMenu\.label\}<\/span>\}/);
});

test("live check: tallest parts count a scroll box's height and name what a dominant part is made of", async () => {
  const { tallestWords } = (await import("../../../scripts/smoke-lib.mjs")) as { tallestWords: (t: unknown) => string };
  assert.equal(
    tallestWords([{ what: 'section "AAPLApple"', h: 15_194, inside: [{ what: 'div "Signals and tests"', h: 5_000 }, { what: 'div "Company and events"', h: 4_500.2 }, { what: "x", h: Number.NaN }] }, { what: "ul", h: 2_600 }]),
    '; tallest parts: section "AAPLApple" 15,194 px (inside: div "Signals and tests" 5,000 px, div "Company and events" 4,500 px), ul 2,600 px',
  );
  assert.equal(tallestWords([{ what: "ul", h: 2_600, inside: [] }]), "; tallest parts: ul 2,600 px");
  const smoke = src("scripts/smoke.mjs");
  const weight = smoke.slice(smoke.indexOf("const WEIGHT = () => {"), smoke.indexOf("return { domWords, pageHeightPx, tallest };"));
  // page.evaluate sends only WEIGHT's own text, so its helpers must be defined inside it.
  assert.match(weight, /const scrollBoxHeight = \(el\) => \{/);
  assert.match(weight, /const insideOf = \(el, label\) => \{/);
  assert.match(weight, /\.map\(\(b\) => \(\{ el: b\.el, h: Math\.min\(b\.h, scrollBoxHeight\(b\.el\)\) \}\)\)/);
  assert.match(weight, /\.\.\.\(b\.h >= pageHeightPx \* 0\.5 \? \{ inside: insideOf\(b\.el, label\) \} : \{\}\)/);
});

test("live check: the health page quoting an earlier \"Infinity\" finding is not itself a leak", () => {
  const smokeLib = src("scripts/smoke-lib.mjs");
  const m = smokeLib.match(/\{ id: "Infinity", re: (\/.+\/) \}/);
  assert.ok(m, "the Infinity text rule is where it was");
  const re = new Function(`return ${m![1]};`)() as RegExp;
  // report/health@phone and @wide, live check 51349838008 (a8d607d6): the daily check line quoting the live check.
  assert.equal(re.test('"Infinity" in the page: …age loads (first: report/health@phone, "Infinity" in the page: …22 page loads (first: ch…'), false);
  assert.equal(re.test("gain Infinity%"), true);
});
