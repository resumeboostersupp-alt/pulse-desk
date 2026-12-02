import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStormReads, matchStormQuestion, parseArchive, parseCurrentStorms, seasonCounts } from "./hurricanes.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from www.nhc.noaa.gov/archive/2026/ (2026-12-01).
const ARCHIVE = `<td valign="top" headers="at">
  <!-- atcf_index=al01 --><a href="ARTHUR.shtml?">Tropical Storm ARTHUR</a><br>
  <!-- atcf_index=al02 --><a href="BERTHA.shtml?">Tropical Storm BERTHA</a><br>
  <!-- atcf_index=al09 --><a href="ISAIAS.shtml?">Hurricane ISAIAS</a><br>
  <!-- atcf_index=al10 --><a href="JOSEPHINE.shtml?">Subtropical Storm JOSEPHINE</a><br>
</td>
<td valign="top" headers="ep">
  <!-- atcf_index=ep06 --><a href="FAUSTO.shtml?">Hurricane FAUSTO</a> (also in CP)<br>
  <!-- atcf_index=ep19 --><a href="NINETEEN-E.shtml?">Tropical Depression NINETEEN-E</a><br>
</td>
<td valign="top" headers="cp">
  <!-- atcf_index=ep06 --><a href="FAUSTO.shtml?">Hurricane FAUSTO</a> (also in EP)<br>
  <!-- atcf_index=cp02 --><a href="MOKE.shtml?">Tropical Storm MOKE</a><br>
</td>`;
// www.nhc.noaa.gov/CurrentStorms.json had no active storms on 2026-12-01 ({"activeStorms": []}); this entry follows
// the feed's published field names, with figures made up for the test.
const CURRENT = { activeStorms: [{ id: "al092026", binNumber: "AT4", name: "Isaias", classification: "HU", intensity: "75", pressure: "987", latitudeNumeric: 25.1, longitudeNumeric: -78.2, movementDir: 315, movementSpeed: 10, lastUpdate: "2026-08-02T15:00:00.000Z", publicAdvisory: { advNum: "17", url: "https://www.nhc.noaa.gov/text/refresh/MIATCPAT4+shtml/021452.shtml" } }] };

const NOW = Date.parse("2026-12-01T20:00:00Z");
const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "polymarket", title: "How many named storms in the 2026 Atlantic hurricane season?", category: "Weather", closesAt: "2026-12-01T04:59:00Z",
  rules: "Resolves to the number of named storms in the Atlantic basin per the National Hurricane Center.", outcomes: [{ label: "10-12", price: 0.5 }, { label: "13+", price: 0.5 }], ...over,
});

test("NHC bodies parse", () => {
  assert.deepEqual(parseCurrentStorms({ activeStorms: [] }), []);
  assert.equal(parseCurrentStorms("<html>"), null);
  const active = parseCurrentStorms(CURRENT)!;
  assert.equal(active[0].name, "ISAIAS");
  assert.equal(active[0].basin, "al");
  assert.equal(active[0].knots, 75);
  const archive = parseArchive(ARCHIVE);
  assert.equal(archive.length, 7, "FAUSTO is listed twice but counted once");
  assert.deepEqual(seasonCounts(archive, "al"), { named: 4, hurricanes: 1, depressionsOnly: 0, names: ["ARTHUR", "BERTHA", "ISAIAS", "JOSEPHINE"] });
  assert.equal(seasonCounts(archive, "ep").named, 1);
  assert.equal(seasonCounts(archive, "ep").depressionsOnly, 1);
});

test("storm questions match", () => {
  assert.deepEqual(matchStormQuestion(q({}), NOW), { basin: "al", year: 2026, storm: null, topic: "count" });
  assert.equal(matchStormQuestion(q({ title: "Will a hurricane make landfall in Florida in 2026?" }), NOW)?.topic, "landfall");
  const named = matchStormQuestion(q({ title: "Hurricane Isaias landfall in the Bahamas?" }), NOW);
  assert.equal(named?.storm, "ISAIAS");
  assert.equal(matchStormQuestion(q({ title: "Will Tropical Storm Moke become a hurricane?", rules: "" }), NOW)?.storm, "MOKE");
});

test("questions that must not match", () => {
  for (const over of [
    { title: "Carolina Hurricanes vs. Florida Panthers", category: "Sports" },
    { title: "Will the Miami Hurricanes win the ACC?" },
    { title: "Typhoon to hit Japan in December?" },
    { title: "Will FEMA's hurricane budget be cut?" },
    { title: "How many named storms in the 2025 Atlantic hurricane season?" },
    { title: "Hurricane season insurance losses above $50B?" },
    { title: "Will a hurricane hit somewhere?", rules: "" },
  ]) assert.equal(matchStormQuestion(q(over), NOW), null, over.title);
});

test("reads say what is active and the season so far, with no chance", () => {
  const question = q({});
  const reads = buildStormReads({ question, match: matchStormQuestion(question, NOW)!, now: NOW, active: [], archive: parseArchive(ARCHIVE) });
  assert.equal(reads.length, 2);
  assert.equal(reads[0].value, "None");
  assert.equal(reads[1].value, "4 named storms, 1 of them hurricanes");
  assert.ok(reads.every((r) => r.chance == null && r.chanceFor == null));
  const named = q({ title: "Will Tropical Storm Moke become a hurricane?", rules: "" });
  const nr = buildStormReads({ question: named, match: matchStormQuestion(named, NOW)!, now: NOW, active: parseCurrentStorms(CURRENT), archive: parseArchive(ARCHIVE) });
  assert.equal(nr[0].value, "Not active");
  assert.match(nr[1].label, /central Pacific/);
  const live = q({ title: "Hurricane Isaias landfall in the Bahamas?" });
  const lr = buildStormReads({ question: live, match: matchStormQuestion(live, NOW)!, now: NOW, active: parseCurrentStorms(CURRENT), archive: null });
  assert.match(lr[0].value, /Hurricane Isaias, winds about 85 mph/);
});
