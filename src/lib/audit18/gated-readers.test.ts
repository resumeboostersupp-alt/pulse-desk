// audit18 (audit17's next round, Edges 2): every reader that names a gated host says the same state, so no page or
// check calls a host the site stopped asking "failed", "retired" or green-and-quiet while another calls it held.
// Two kinds of gated host, each through every reader that judges one:
//  - an owner pause (api.eia.gov, www.eia.gov, owner 2026-12-24): every reader says "paused (owner 2026-12-24)";
//  - a standing refusal kept held by the owner (api.nasdaq.com, owner 2026-12-24 "keep holding"): every reader names
//    the host, says it is not asked, and never says the record failed. The Record tab, the Catalysts tab and the daily
//    check's stale kinds say "held" (audit17). PENDING_HELD lists the readers that still say "retired by rule" for it:
//    turning them amber "held" waits on the owner's answer (audit17 owner question 1; the change is ready as
//    ~/.config/pulse-desk/patches/audit18-nasdaq-held.patch, which empties this list).
// Pure: every reader is called on made-up rows; nothing is fetched.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gatedHost, OWNER_PAUSE_ON, OWNER_PAUSE_WORDS, OWNER_PAUSES } from "../ingest/refused-hosts.ts";
import { gateNote } from "../connections.ts";
import { monitorOf } from "../feed-cadence.ts";
import { judgeSources, type Pause } from "../source-watch.ts";
import { pauseItem } from "../health-daily.ts";
import { ownerPausedList, pausedSentence } from "../net-tally.server.ts";
import { heldWhy, heldWords, NASDAQ_HELD_KINDS } from "../audit17/nasdaq-held.ts";

const NOW = Date.parse("2026-12-24T07:00:00Z");
const pause = (hosts: string[], over: Partial<Pause> = {}): Pause => ({ key: "feed:x:pause", source: "a reader", rule: "manual", at: new Date(NOW - 20 * 3600_000).toISOString(), until: null, hours: 20, active: true, retry: false, connections: [], hosts, gated: hosts.every((h) => gatedHost(h) != null), ...over });

/** Each reader's words for a host held off by the gate. */
function readers(host: string, feedKey: string): Record<string, string> {
  const watch = judgeSources({}, [pause([host])], NOW, [], [{ id: "s", name: "Stored figures", hours: 200, limitHours: 48, hosts: [host] }]);
  return {
    "connections.gateNote": gateNote({ host }) ?? "",
    "feed-cadence.monitorOf": monitorOf({ key: feedKey, value: { at: NOW - 2 * 86400_000 } }, NOW).reason,
    "source-watch pause": watch.watch.find((w) => w.id === "feed:x:pause")?.text ?? watch.alarms.find((w) => w.id === "feed:x:pause")?.text ?? "",
    "source-watch stored": watch.watch.find((w) => w.id === "stored-s")?.text ?? watch.alarms.find((w) => w.id === "stored-s")?.text ?? "",
    "health-daily.pauseItem": pauseItem(pause([host])).text,
  };
}

test("an owner-paused host reads 'paused (owner 2026-12-24)' in every reader, never refused, retired or failed", () => {
  assert.deepEqual(OWNER_PAUSES.map((p) => p.host), ["api.eia.gov", "www.eia.gov"]);
  // Passes before and after the owner lifts the pause (OWNER_PAUSE_ON false): then no reader names it at all.
  if (!OWNER_PAUSE_ON) {
    assert.equal(gateNote({ host: "api.eia.gov" }), null);
    assert.deepEqual(ownerPausedList(new Map()), []);
    for (const [reader, text] of Object.entries(readers("api.eia.gov", "feed:eia-weekly"))) assert.ok(!text.includes(OWNER_PAUSE_WORDS), `${reader} still says the pause: ${text}`);
    return;
  }
  for (const host of ["api.eia.gov"]) {
    const words = readers(host, "feed:eia-weekly");
    for (const [reader, text] of Object.entries(words)) {
      assert.ok(text.includes(OWNER_PAUSE_WORDS), `${reader} says: ${text}`);
      assert.doesNotMatch(text, /retired by rule|refused this site|\bfailed\b/i, `${reader} says: ${text}`);
    }
    // Never an alarm, and the daily check's item is not red.
    const watch = judgeSources({}, [pause([host])], NOW, [], [{ id: "s", name: "Stored figures", hours: 200, limitHours: 48, hosts: [host] }]);
    assert.deepEqual(watch.alarms, []);
    assert.notEqual(pauseItem(pause([host])).level, "red");
  }
  // health's network block names both EIA hosts whether or not anything was asked (carried item: the words were missing).
  const list = ownerPausedList(new Map([["api.eia.gov", 3]]));
  assert.deepEqual(list.map((p) => [p.host, p.state, p.stoppedHere]), [["api.eia.gov", OWNER_PAUSE_WORDS, 3], ["www.eia.gov", OWNER_PAUSE_WORDS, 0]]);
  assert.match(pausedSentence(list), /^ api\.eia\.gov and www\.eia\.gov: paused \(owner 2026-12-24\), not asked by any route until the owner lifts the pause/);
  assert.deepEqual(ownerPausedList(new Map(), false), [], "the pause lifted in code: nothing is named");
  assert.equal(pausedSentence([]), "");
});

/** Readers whose Nasdaq words wait on the owner's answer (audit17 owner question 1): they say "retired by rule" today. */
export const PENDING_HELD: string[] = []; // audit18-nasdaq-held.patch: both read held now
const NOW_HELD = ["source-watch pause", "health-daily.pauseItem"];

test("a refusal the owner keeps held (api.nasdaq.com): every reader names the host and that it is not asked; none says failed", () => {
  const host = "api.nasdaq.com";
  // Passes before and after the owner clears the host: then nothing is held and no record says it is.
  if (!gatedHost(host)) {
    for (const kind of NASDAQ_HELD_KINDS) assert.equal(heldWords(kind), null);
    return;
  }
  const words = readers(host, "feed:x-nasdaq-test");
  // feed-cadence judges a kept feed by its rule's hosts, and no kept feed's rule names api.nasdaq.com today.
  assert.doesNotMatch(readFileSync(new URL("../feed-classes.ts", import.meta.url), "utf8"), /"api\.nasdaq\.com"/);
  delete words["feed-cadence.monitorOf"];
  for (const [reader, text] of Object.entries(words)) {
    assert.ok(text.includes(host) || /refused/.test(text), `${reader} names neither the host nor the refusal: ${text}`);
    assert.doesNotMatch(text, /\bfailed\b|did not answer/i, `${reader} says: ${text}`);
    assert.match(text, /not asked|no request is made|is not asked/i, `${reader} does not say it is not asked: ${text}`);
    if (PENDING_HELD.includes(reader)) assert.match(text, /retired by rule|held/, `${reader}: ${text}`);
    if (NOW_HELD.includes(reader)) assert.match(text, /held: api\.nasdaq\.com refused since 12-08 \(owner 2026-12-24: keep holding\)/, `${reader}: ${text}`);
  }
  // The held readers (audit17): the Record tab's scorecard and the Catalysts tab share one sentence.
  for (const kind of NASDAQ_HELD_KINDS) {
    assert.equal(heldWords(kind), "held: api.nasdaq.com refused since 12-08");
    assert.match(String(heldWhy(kind)), /^Held, not failed: api\.nasdaq\.com refused this site on 2026-12-08/);
  }
  // Every reader in PENDING_HELD is one of the readers checked here (a reader dropped from the list must say held).
  for (const r of [...PENDING_HELD, ...NOW_HELD]) assert.ok(r in words, r);
  // The daily check's Nasdaq hold is amber, never green-and-quiet, never red.
  assert.equal(pauseItem(pause([host])).level, "amber");
});
