// tabs13 stage b (2026-12-20): the futures prior close of a smaller contract, the Bollinger "Vol on break" cell's
// words, and the SEC step's Undervalued quality fill (pace unchanged).
import assert from "node:assert/strict";
import { test } from "node:test";
import { sameContractPriors, SAME_CONTRACT } from "./futures-prior.ts";
import { SAME_CONTRACT as PAIRS } from "./signals/same-contract.ts";
import { BB, volXGap } from "./bb-squeeze.ts";
import { SEC_FIGS_PER_PASS, qualityFill } from "./sec-figures.ts";
import { collectSecFigures } from "./sec-figures.server.ts";

test("a micro contract with no bars of its own takes its full-size contract's settled prior, only when both are due and agree on price", () => {
  // The live Futures list, Sunday 2026-12-20: CL=F 80.69 from the bars' Thursday settlement, MCL=F 80.69 on Yahoo's own.
  const settled = new Map([["CL=F", 81.513], ["GC=F", 3734.66]]);
  const due = new Set(["CL=F", "MCL=F", "GC=F", "MGC=F", "QM=F", "HO=F"]);
  const prices = new Map([["CL=F", 80.69], ["MCL=F", 80.69], ["GC=F", 3677.9], ["MGC=F", 3677.9], ["QM=F", 79.0], ["HO=F", 3.34]]);
  const got = sameContractPriors(settled, due, prices, PAIRS);
  assert.deepEqual([...got.entries()].sort(), [["MCL=F", 81.513], ["MGC=F", 3734.66]]);
  assert.ok(Math.abs(80.69 / got.get("MCL=F")! - 1 - (80.69 / 81.513 - 1)) < 1e-12, "the same change as the full-size contract");
  // QM=F is 2% off CL=F: another month, so it keeps its own; HO=F has no full-size pair.
  assert.ok(Math.abs(79 / 80.69 - 1) > SAME_CONTRACT);
  // A smaller contract still trading (not due) keeps Yahoo's prior, which is then the last settlement.
  assert.equal(sameContractPriors(settled, new Set(["CL=F", "GC=F"]), prices, PAIRS).size, 0);
  // One with its own bars prior keeps it.
  assert.equal(sameContractPriors(new Map([...settled, ["MCL=F", 81.4]]), due, prices, PAIRS).has("MCL=F"), false);
});

test("the Bollinger list's 'Vol on break' cell says no break or not stored instead of a bare dash", () => {
  const none = volXGap({ brk: null });
  assert.equal(none?.text, "no break");
  assert.match(none!.title, new RegExp(`last ${BB.breakLook} sessions`));
  const brk = { dir: "up" as const, day: "2026-12-04", ago: 10, volX: null, trend: null };
  const finra = volXGap({ brk, volFrom: "FINRA 2026-11-28" });
  assert.equal(finra?.text, "not stored");
  assert.match(finra!.title, /FINRA 2026-11-28/);
  assert.match(finra!.title, /reads NOT A BUY/);
  const down = volXGap({ brk: { ...brk, dir: "down" as const } });
  assert.equal(down?.text, "not stored");
  assert.doesNotMatch(down!.title, /BUY/);
  assert.equal(volXGap({ brk: { ...brk, volX: 2.1 } }), null, "a ratio is shown as before");
});

test("the SEC step's leftover slots go to copies without the current value figures, oldest first, over a day old", () => {
  const now = Date.parse("2026-12-20T08:00:00Z");
  const day = 86_400_000;
  const kept = new Map([
    ["HAS", { at: now - 3 * day, ok: true, v: 1 }],
    ["OLDV", { at: now - 2 * day, ok: true, v: 0 }],
    ["NONE", { at: now - 4 * day, ok: true, v: null }],
    ["YOUNG", { at: now - 3_600_000, ok: true, v: null }],
    ["FAILED", { at: now - 5 * day, ok: false, v: null }],
    ["DUE", { at: now - 9 * day, ok: true, v: null }],
  ]);
  assert.deepEqual(qualityFill(["DUE"], kept, 1, now), ["NONE", "OLDV"]);
});

test("the fill reads only in the slots a pass leaves: same pass size, time limit and pause as before", async () => {
  const now = Date.parse("2026-12-20T08:00:00Z");
  const day = 86_400_000;
  const universe = Array.from({ length: 40 }, (_, i) => `U${String(i).padStart(2, "0")}`);
  // Every universe copy is 2 days old (not due for the weekly re-read) and has no value figures.
  const rows = universe.map((s, i) => ({ key: `sec-fundamentals:${s}`, at: String(now - 2 * day - i * 1000), ok: "true", vv: null }));
  const sql = (async (strings: TemplateStringsArray) => (strings.join("?").includes("value->'value'->>'v'") ? rows : [])) as never;
  const asked: string[] = [];
  const deps = { contact: true, onLists: ["NEW"], cheap: [], asked: [], wide: null, universe, payers: [], chase: new Set<string>(), pauseMs: 0, read: async (s: string) => { asked.push(s); return { paused: false, status: "ok" }; } };
  const note = await collectSecFigures(sql, { now, deps });
  // One company due (never read): the ordinary pass of 25, the due one first, then the oldest copies.
  assert.equal(asked.length, SEC_FIGS_PER_PASS);
  assert.equal(asked[0], "NEW");
  assert.equal(asked[1], "U39");
  assert.match(note, /; 0 due;/);
  assert.match(note, /24 read for the Undervalued quality figures, 16 still without them/);
  assert.match(note, /had 20 s/, "the ordinary pass's time limit: the fill does not switch on the backlog limits");
  // With the fill off, only the due company is read.
  asked.length = 0;
  const off = await collectSecFigures(sql, { now, deps: { ...deps, valueVersion: null } });
  assert.deepEqual(asked, ["NEW"]);
  assert.doesNotMatch(off, /Undervalued quality/);
});
