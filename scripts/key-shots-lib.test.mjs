// weak1 (W1 b): the key-page list and the quiet-view verdict.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KEY_SHOTS, KEY_VIEWPORTS, keyShotsMarkdown, quietVerdict, shotName, CSP_REFUSAL } from "./key-shots-lib.mjs";

test("the brief's key pages, at 1440 and 375 px", () => {
  assert.deepEqual(KEY_VIEWPORTS.map((v) => v.width), [1440, 375]);
  const ids = KEY_SHOTS.map((s) => s.id);
  for (const id of ["ccl-1d", "ccl-5d", "today", "kalshi-bet-panel", "site-status", "track-record-scorecard", "screener", "quiet-today"]) assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of KEY_SHOTS) {
    assert.match(s.path, /^\/(\?|$)/, "a path on the site, never another host");
    assert.equal(/quiet=1/.test(s.path), !!s.quiet);
  }
  assert.equal(shotName(KEY_SHOTS[0], "phone"), "ccl-1d@phone.png");
});

test("a quiet load is clean only with no outside request, no socket, the note and the policy", () => {
  assert.deepEqual(quietVerdict({ outsideHosts: {}, socketsHeld: [], note: true, cspHeader: true, cspRefusals: ["Refused to load the script 'https://grok.com/x'"] }), { clean: true, problems: [], refusedInBrowser: 1 });
  const dirty = quietVerdict({ outsideHosts: { "grok.com": 1 }, socketsHeld: ["ws.kraken.com"], note: false, cspHeader: false });
  assert.equal(dirty.clean, false);
  assert.equal(dirty.problems.length, 4);
  assert.ok(CSP_REFUSAL.test("Refused to connect to 'wss://ws.kraken.com/v2' because it violates the following Content Security Policy directive"));
  assert.match(keyShotsMarkdown([{ id: "quiet-today", viewport: "wide", file: "quiet-today@wide.png", quiet: true, outsideHosts: {}, socketsHeld: [], note: true, cspHeader: true }]), /quiet: clean/);
});

test("the live check runs it after the page loads, never failing the job, inside the uploaded folder", () => {
  const wf = readFileSync(new URL("../.github/workflows/live-check.yml", import.meta.url), "utf8");
  const at = wf.indexOf("node scripts/key-shots.mjs");
  assert.ok(at > wf.indexOf("name: Load every page"), "after the main load");
  assert.ok(at < wf.indexOf("name: Keep the report"), "before the artifact is kept");
  const step = wf.slice(wf.lastIndexOf("- name:", at), at);
  assert.match(step, /if: always\(\)/);
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /KEY_OUT: live-check\/key-shots/);
});

test("tabs36: a step that misses is written down and the photo is still taken", async () => {
  const { runStep, shotNote } = await import("./key-shots-lib.mjs");
  const rec = { id: "kalshi-bet-panel", viewport: "phone", quiet: false };
  const done = [];
  assert.equal(await runStep(rec, "load", async () => done.push("load")), true);
  assert.equal(await runStep(rec, "open main button", async () => { throw new Error("locator.click: Timeout 20000ms exceeded.\nCall log: ..."); }), false);
  // The photo step after the miss still runs (key-shots.mjs takes it whatever runStep answered).
  done.push("photo");
  assert.deepEqual(done, ["load", "photo"]);
  assert.deepEqual(rec.missed, [{ step: "open main button", error: "locator.click: Timeout 20000ms exceeded." }]);
  assert.equal(shotNote(rec), "missed open main button: locator.click: Timeout 20000ms exceeded.");
  assert.match(keyShotsMarkdown([{ ...rec, file: "kalshi-bet-panel@phone.png", outsideHosts: {}, socketsHeld: [] }]), /kalshi-bet-panel@phone\.png \| none \| none \| missed open main button/);
  // The script itself: no step is awaited bare inside the photo's try, so none can throw past the screenshot.
  const src = readFileSync(new URL("./key-shots.mjs", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("async function shoot"), src.indexOf("page.screenshot"));
  for (const bare of [/^\s*await page\.goto/m, /^\s*await page\.getByRole\([^)]*\)[^;]*\.click/m, /^\s*await page\.locator\([^;]*\.click/m, /^\s*await target\.scrollIntoViewIfNeeded/m]) assert.doesNotMatch(body, bare);
  assert.equal((body.match(/runStep\(rec, /g) ?? []).length, 4);
});
