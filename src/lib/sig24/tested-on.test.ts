// sig24: a page that shows a chance or list to other stocks than its test took has to say so, in words the stored result
// backs. These tests fail when a page drops the line, or claims its test covered the group it shows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { trustKindOfLabel } from "../plain/trust.ts";
import { TESTED_FACTS } from "./tested-on-facts.ts";
import { BIG_MOVE_JUDGED_BY, BIG_MOVE_STOCKS_WHAT, perDay, testedOn, type TestedList } from "./tested-on.ts";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const LISTS: TestedList[] = ["big-move", "squeeze", "swing"];

test("the figures are the stored results' own", async () => {
  const { facts } = await import("../../../scripts/sig24-tested-on.mjs" as string);
  assert.deepEqual(JSON.parse(JSON.stringify(TESTED_FACTS)), JSON.parse(JSON.stringify(await facts())));
  const { big, squeeze } = TESTED_FACTS;
  assert.match(testedOn("big-move").short, new RegExp(`about ${perDay(big.stockDays, big.days).toLocaleString("en-US")} stocks a day`));
  assert.match(testedOn("squeeze").full, new RegExp(`about ${perDay(squeeze.stockDays, squeeze.days).toLocaleString("en-US")} a day`));
  assert.match(testedOn("big-move", 1234).full, /the 1,234 stocks scored here were picked first/);
});

test("the last judging day is the registered one", () => {
  type Entry = { id: string; passRule?: string };
  const reg = JSON.parse(read("research/register.json")) as { entries?: Entry[] } | Entry[];
  const e = (Array.isArray(reg) ? reg : reg.entries!).find((x) => x.id === "2026-12-08-explosive4-forward")!;
  assert.ok(e.passRule!.includes(BIG_MOVE_JUDGED_BY));
});

test("each line says the test took another group, in plain words", () => {
  for (const l of LISTS) {
    const t = testedOn(l);
    assert.equal(t.sameGroup, false);
    assert.ok(t.short.length <= 190, `${l}: the card's line is short (${t.short.length})`);
    for (const s of [t.short, t.full]) assert.doesNotMatch(s, /AUC|Brier|walk-forward|calibrat|stock-dates|undefined|NaN|null/i, `${l}: ${s}`);
  }
  for (const l of ["big-move", "squeeze"] as const) for (const s of [testedOn(l).short, testedOn(l).full]) assert.match(s, /do not yet know if the chances? holds?/);
  assert.match(testedOn("swing").full, /The rules are the same; the group is not/);
  assert.equal(trustKindOfLabel("size test passed on history, on all stocks · live check on picked ones pending"), trustKindOfLabel("size test passed on history · live check pending"), "the chip still reads as the same trust kind");
});

/** Every place that prints one of these chances or lists, and how often it has to carry the line. */
const PLACES: Array<[file: string, list: TestedList, times: number]> = [
  ["src/components/explosive4.tsx", "big-move", 4], // the list, the stock page's line, the chip's title, the fold
  ["src/components/explosive-today.tsx", "big-move", 2],
  ["src/components/squeeze-watch.tsx", "squeeze", 4], // the watch, each row's detail and the stock page, the title, the fold
  ["src/components/swing-tab.tsx", "swing", 2],
  ["src/lib/evidence.server.ts", "big-move", 1], // the stock page's evidence
  ["src/lib/buying-windows-evidence.ts", "squeeze", 2],
  ["src/lib/holds-up.ts", "big-move", 1], // Proof
  ["src/lib/model-scorecard.ts", "squeeze", 1], // Proof
  ["src/lib/stock-signals.ts", "swing", 1], // the stock page's signal record
];

test("every page that prints the chance or the list carries its line", () => {
  for (const [file, list, times] of PLACES) assert.ok(read(file).split(`testedOn("${list}"`).length - 1 >= times, `${file} needs testedOn("${list}") ${times} times`);
  for (const file of ["src/components/explosive4.tsx", "src/lib/explosive-today.ts"]) assert.ok(read(file).includes("BIG_MOVE_STOCKS_WHAT"), file);
  assert.match(BIG_MOVE_STOCKS_WHAT, /on all eligible stocks rather than a picked list/);
});

test("no page says the test covered the stocks it shows, or that the chance passed without naming the group", () => {
  const files = [...new Set([...PLACES.map((p) => p[0]), "src/lib/top-picks.ts", "src/lib/explosive-today.ts", "src/lib/signals/registry.ts", "src/components/top-picks.tsx"])];
  const claims = [
    /tested on (these|this list|the stocks (shown|here|on this))/i,
    /(test|history) covered (these|this list|the stocks (shown|here))/i,
    /"tested, passed"/,
    /the model passed on history;/,
    /tested on past data for size; live/,
    /every stock, coin and future with a full read/,
  ];
  for (const f of files) for (const c of claims) assert.doesNotMatch(read(f), c, `${f} claims ${c}`);
  // A pass worded for the stocks' chance goes through the wording that names the group.
  assert.doesNotMatch(read("src/lib/explosive-today.ts"), /BIG_MOVE_WHAT\b/);
});
