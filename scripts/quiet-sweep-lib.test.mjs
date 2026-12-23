// weak2 (W1): the quiet load of every page. Pure: made-up records, the workflow read as text. No network, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QUIET_BLANK_CHARS, policyReports, quietTabShots, sweepMarkdown, sweepVerdict } from "./quiet-sweep-lib.mjs";

const clean = (tab, extra = {}) => ({ tab, outsideHosts: {}, socketsHeld: [], cspRefusals: [], note: true, cspHeader: true, textChars: 5000, file: null, error: null, ...extra });

test("one quiet load per tab, each once; Today is the bare address", () => {
  const s = quietTabShots(["today", "kalshi", "kalshi", "", null, "record"]);
  assert.deepEqual(s.map((x) => x.path), ["/?quiet=1", "/?tab=kalshi&quiet=1", "/?tab=record&quiet=1"]);
  assert.ok(s.every((x) => x.quiet && x.id === `quiet-tab-${x.tab}`));
});

test("a page is dirty when it reached outside, held a socket, lacked the policy, failed to load or drew nothing", () => {
  assert.equal(sweepVerdict(clean("today")).clean, true);
  assert.match(sweepVerdict(clean("a", { textChars: QUIET_BLANK_CHARS - 1 })).problems.join(), /blank in the quiet view \(199 characters in main\)/);
  assert.equal(sweepVerdict(clean("a", { textChars: QUIET_BLANK_CHARS })).clean, true);
  assert.match(sweepVerdict(clean("a", { error: "Timeout" })).problems.join(), /did not load: Timeout/);
  assert.match(sweepVerdict(clean("a", { outsideHosts: { "x.example": 2 } })).problems.join(), /asked outside hosts: x\.example/);
  assert.match(sweepVerdict(clean("a", { socketsHeld: ["ws.example"] })).problems.join(), /opened outside sockets/);
  assert.match(sweepVerdict(clean("a", { cspHeader: false })).problems.join(), /no site-only policy/);
  const md = sweepMarkdown([clean("today"), clean("kalshi", { textChars: 12, file: "quiet-tab-kalshi@wide.png" })]);
  assert.match(md, /every page at wide: 1 of 2 clean/);
  assert.match(md, /\| kalshi \| quiet-tab-kalshi@wide\.png \| blank in the quiet view/);
  assert.doesNotMatch(md, /\| today \|/);
});

test("every tab in the nav is swept, and the live check runs the sweep as a silent step after the key shots", async () => {
  const nav = await import("../src/lib/nav.ts").catch(() => null);
  if (nav) {
    const shots = quietTabShots(nav.TAB_IDS);
    assert.equal(shots.length, new Set(nav.TAB_IDS).size);
    assert.ok(shots.length >= 40, String(shots.length));
  }
  const wf = readFileSync(new URL("../.github/workflows/live-check.yml", import.meta.url), "utf8");
  const at = wf.indexOf("- name: Quiet view of every page (judges nothing)");
  assert.ok(at > wf.indexOf("- name: Key-page screenshots and the quiet view (judges nothing)"));
  const step = wf.slice(at, wf.indexOf("\n      - name:", at + 10) > 0 ? wf.indexOf("\n      - name:", at + 10) : undefined);
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /node --experimental-strip-types scripts\/quiet-sweep\.mjs \|\| echo "::warning title=Quiet view::/);
  assert.doesNotMatch(step, /exit 1/);
});

// weak3: the text every page of live check 51338110528 carried once (49 of 49 quiet pages), in the old string shape.
const EVAL = "Evaluating a string as JavaScript violates the following Content Security Policy directive because 'unsafe-eval' is not an allowed source of script: \"script-src 'self' 'unsafe-inline' https://grok.com";

test("weak3: policy reports are counted per kind and source; the old string records still count, with no location", () => {
  const before = policyReports([clean("today", { cspRefusals: [EVAL] }), clean("kalshi", { cspRefusals: [EVAL] }), clean("record")]);
  assert.deepEqual(before, { pages: 2, of: 3, kinds: [{ kind: "eval", source: "(no location)", n: 2 }] });
  const traced = policyReports([
    clean("today", { cspRefusals: [{ text: EVAL, at: "https://site.example/assets/index-AbC123.js?v=1:3:9001" }] }),
    clean("bets", { cspRefusals: [{ text: "Refused to connect to 'wss://ws.kraken.com/' because it violates connect-src", at: "https://site.example/assets/stream-x.js:1:20" }] }),
  ]);
  assert.deepEqual(traced.kinds, [{ kind: "connect", source: "stream-x.js", n: 1 }, { kind: "eval", source: "index-AbC123.js", n: 1 }]);
  assert.deepEqual(policyReports([clean("a"), clean("b")]), { pages: 0, of: 2, kinds: [] });
  assert.match(sweepMarkdown([clean("today", { cspRefusals: [EVAL] }), clean("b")]), /Policy reports: 1 of 2 pages \(eval from \(no location\) ×1\)\./);
  assert.match(sweepMarkdown([clean("today")]), /Policy reports: 0 of 1 pages\./);
  // A report alone never makes a page dirty: the verdict is unchanged.
  assert.equal(sweepVerdict(clean("today", { cspRefusals: [{ text: EVAL, at: "" }] })).clean, true);
});

test("weak3: the sweep keeps each report's location (the console message's script and line)", () => {
  const src = readFileSync(new URL("./quiet-sweep.mjs", import.meta.url), "utf8");
  assert.match(src, /m\.location\(\)/);
  assert.match(src, /cspRefusals\.push\(\{ text: t\.slice\(0, 200\), at:/);
});
