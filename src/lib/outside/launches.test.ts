import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLaunchReads, endOfDayEt, matchLaunchQuestion, parseLaunches, precisionWords, rulesDeadline, statusWords, LAUNCH_PAGE } from "./launches.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from ll.thespacedevs.com/2.2.0/launch/previous/?search=starship&net__gte=2026-01-01T00:00:00Z&mode=list (2026-12-01).
const PREVIOUS = { count: 2, next: null, previous: null, results: [
  { id: "a", slug: "starship-starlink-group-31-2-starship-flight-15", name: "Starship | Starlink Group 31-2 (Starship Flight 15)", status: { id: 3, name: "Launch Successful", abbrev: "Success" }, net: "2026-11-13T22:47:36Z", net_precision: { id: 1, name: "Second", abbrev: "SEC" }, lsp_name: "SpaceX" },
  { id: "b", slug: "starship-flight-13", name: "Starship | Flight 13", status: { id: 3, name: "Launch Successful", abbrev: "Success" }, net: "2026-07-24T22:51:00Z", lsp_name: "SpaceX" },
] };
// Trimmed from .../launch/upcoming/?search=starship&mode=list.
const UPCOMING = { count: 2, next: null, previous: null, results: [
  { id: "c", slug: "starship-spacex-hls-leo-demo", name: "Starship | SpaceX HLS LEO Demo", status: { id: 2, name: "To Be Determined", abbrev: "TBD" }, net: "2027-06-30T00:00:00Z", net_precision: { id: 7, name: "Month", abbrev: "M" }, lsp_name: "SpaceX" },
  { id: "d", slug: "falcon-9-block-5-chorus", name: "Falcon 9 Block 5 | CHORUS", status: { id: 1, name: "Go for Launch", abbrev: "Go" }, net: "2026-12-04T12:55:00Z", net_precision: { id: 2, name: "Minute", abbrev: "MIN" }, lsp_name: "SpaceX" },
] };

const NOW = Date.parse("2026-12-01T20:00:00Z");
const FT16_RULES = "If the 16th SpaceX Starship flight test lifts off from its launch pad by December 15, 2026, 11:59 PM ET, this market will resolve to \"Yes\". Otherwise, this market will resolve to \"No\". Liftoff is defined as the vehicle rising off the launch mount under its own power.";
const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "polymarket", title: "SpaceX Starship Flight Test 16?: December 31, 2026", category: "Science", closesAt: "2027-01-01T04:59:00Z", rules: FT16_RULES.replace("December 15", "December 31"), outcomes: [{ label: "December 31, 2026", price: 0.27 }], ...over,
});

test("Launch Library bodies parse", () => {
  const p = parseLaunches(PREVIOUS)!;
  assert.equal(p.count, 2);
  assert.equal(p.launches[0].status, "Success");
  assert.equal(parseLaunches({ detail: "Request was throttled. Expected available in 900 seconds." }), null);
  assert.equal(parseLaunches("<html>"), null);
  const u = parseLaunches(UPCOMING)!.launches;
  assert.equal(statusWords(u[0]), "date not yet set (a placeholder)");
  assert.equal(precisionWords(u[0].precision), " (month only, a rough estimate)");
  assert.equal(precisionWords("Minute"), "");
});

test("deadlines read as the end of the day in New York", () => {
  assert.equal(new Date(endOfDayEt("December 15, 2026")!).toISOString(), "2026-12-16T04:59:59.000Z");
  assert.equal(new Date(endOfDayEt("June 30, 2027")!).toISOString(), "2027-07-01T03:59:59.000Z");
  assert.equal(new Date(rulesDeadline(FT16_RULES)!).toISOString(), "2026-12-16T04:59:59.000Z");
  assert.equal(endOfDayEt("by year end"), null);
});

test("launch questions match", () => {
  const m = matchLaunchQuestion(q({}), NOW);
  assert.equal(m?.kind, "by-date");
  assert.equal(m?.kind === "by-date" && m.flight, 16);
  const neutron = matchLaunchQuestion(q({ title: "Rocket Lab’s Neutron Rocket Launch by December 31?", outcomes: [{ label: "Rocket Lab’s Neutron Rocket Launch by December 31?", price: 0.02 }], rules: "If Rocket Lab’s Neutron rocket successfully launches from its launch pad by December 31, 2026, 11:59 PM ET, this market will resolve to \"Yes\"." }), NOW);
  assert.equal(neutron?.kind === "by-date" && neutron.vehicle.key, "neutron");
  const count = matchLaunchQuestion(q({ title: "How many SpaceX launches in 2026?", outcomes: [{ label: "140-159", price: 0.7 }, { label: "160-179", price: 0.01 }] }), NOW);
  assert.equal(count?.kind === "count" && count.company?.key, "spacex");
  const ship = matchLaunchQuestion(q({ title: "How many SpaceX Starship launches reach space in 2026?", outcomes: [{ label: "<5", price: 0.7 }, { label: "5-6", price: 0.25 }] }), NOW);
  assert.equal(ship?.kind === "count" && ship.vehicle?.key, "starship");
});

test("questions that must not match", () => {
  for (const over of [
    { title: "SpaceX Starship Flight Test 16?: Chopsticks catch Super Heavy booster?", outcomes: [{ label: "Chopsticks catch Super Heavy booster?", price: 0.6 }] },
    { title: "SpaceX Starship Flight Test 16?: Super Heavy booster explodes?", outcomes: [{ label: "Super Heavy booster explodes?", price: 0.2 }] },
    { title: "SpaceX Starship fully reusable before 2027?" },
    { title: "Will the Doge-1 Lunar Mission launch by...?: June 30, 2027", outcomes: [{ label: "June 30, 2027", price: 0.1 }] },
    { title: "SpaceX IPO by June 30, 2027?" },
    { title: "How many SpaceX employees in 2026?" },
    { title: "Will Starship launch by December 31, 2025?", outcomes: [{ label: "Yes", price: 0 }] },
    { title: "Human moon landing in 2027?" },
    { title: "Starship vs New Glenn: which launches first?" },
    { title: "SpaceX Starship Florida Launch by…?: December 31, 2026", outcomes: [{ label: "December 31, 2026", price: 0.05 }] },
    { title: "Starship launch by December 31?", rules: "If the SpaceX Starship successfully launches from a launch pad in Florida by the listed date, 11:59 PM ET, this market will resolve to \"Yes\"." },
  ]) assert.equal(matchLaunchQuestion(q(over), NOW), null, over.title);
});

test("a by-date read gives the schedule and the last flight, with no chance", () => {
  const question = q({});
  const match = matchLaunchQuestion(question, NOW)!;
  const reads = buildLaunchReads({ question, match, now: NOW, upcoming: parseLaunches(UPCOMING)!.launches, previous: parseLaunches(PREVIOUS) });
  assert.equal(reads.length, 2);
  assert.equal(reads[0].value, "Not listed");
  assert.match(reads[0].detail, /next Starship launch it lists is "Starship \| SpaceX HLS LEO Demo" on 2027-06-30 \(month only/);
  assert.equal(reads[1].value, "2026-11-13, flew successfully");
  assert.ok(reads.every((r) => r.chance == null));
});

test("a count read counts the rocket's own launches and firm upcoming dates", () => {
  const question = q({ title: "How many SpaceX Starship launches reach space in 2026?", outcomes: [{ label: "<5", price: 0.7 }, { label: "5-6", price: 0.25 }] });
  const match = matchLaunchQuestion(question, NOW)!;
  const reads = buildLaunchReads({ question, match, now: NOW, upcoming: parseLaunches(UPCOMING)!.launches, previous: parseLaunches(PREVIOUS) });
  assert.equal(reads[0].value, "2 (2 listed as successful); 0 more with a firm date before the year ends");
  const sx = q({ title: "How many SpaceX launches in 2026?", outcomes: [{ label: "140-159", price: 0.7 }] });
  const r2 = buildLaunchReads({ question: sx, match: matchLaunchQuestion(sx, NOW)!, now: NOW, upcoming: parseLaunches(UPCOMING)!.launches, previous: { count: 151, launches: [] } });
  assert.equal(r2[0].value, "151; 1 more with a firm date before the year ends");
});

test("one question with several date outcomes reads the schedule without claiming one deadline", () => {
  const question = q({ title: "SpaceX Starship Flight Test 16?", outcomes: [{ label: "December 15, 2026", price: 0.02 }, { label: "December 31, 2026", price: 0.27 }, { label: "January 31, 2027", price: 0.85 }] });
  const match = matchLaunchQuestion(question, NOW);
  assert.equal(match?.kind === "by-date" && match.deadline, null);
  const reads = buildLaunchReads({ question, match: match!, now: NOW, upcoming: parseLaunches(UPCOMING)!.launches, previous: parseLaunches(PREVIOUS) });
  assert.ok(reads.every((r) => !/deadline of/.test(r.detail)));
  assert.ok(reads.every((r) => r.url === LAUNCH_PAGE));
});
