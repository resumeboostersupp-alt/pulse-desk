// weak2 (W1): the quiet load of every page. Pure: made-up records, the workflow read as text. No network, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QUIET_BLANK_CHARS, quietTabShots, sweepMarkdown, sweepVerdict } from "./quiet-sweep-lib.mjs";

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
