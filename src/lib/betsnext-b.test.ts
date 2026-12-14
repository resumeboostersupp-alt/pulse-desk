// betsnext stage B (betsread2's list): display fixes on the betting tabs, each written failing first.
//   node --experimental-strip-types --test src/lib/betsnext-b.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { pathTone } from "./bet-value.ts";
import { spellCities } from "./bet-media/teams.ts";

test("a day path whose ends read the same in cents is flat (grey), however the floats differ", () => {
  // The charts review: "6.7¢ to 6.7¢" was drawn green from a sub-cent difference.
  assert.equal(pathTone(0.0669, 0.0671), "flat");
  assert.equal(pathTone(0.42, 0.424), "flat");
  assert.equal(pathTone(0.42, 0.43), "up");
  assert.equal(pathTone(0.067, 0.066), "down");
  assert.equal(pathTone(0.95, 0.9502), "flat");
  assert.equal(pathTone(0.95, 0.951), "up");
});

test("Kalshi's shared-city team labels are spelled out for display, by the event's league", () => {
  assert.equal(spellCities("Los Angeles C vs San Antonio (LAC vs SAS (Dec 13))", "KXNBAGAME-26DEC13LACSAS"), "Los Angeles Clippers vs San Antonio (LAC vs SAS (Dec 13))");
  assert.equal(spellCities("Los Angeles C", "KXNBAGAME-26DEC13LACSAS"), "Los Angeles Clippers");
  assert.equal(spellCities("Los Angeles C", "KXNFLGAME-26DEC14LACKC"), "Los Angeles Chargers");
  assert.equal(spellCities("New York G at Washington", "KXNFLGAME-26DEC14NYGWAS"), "New York Giants at Washington");
  assert.equal(spellCities("Chicago WS vs New York Y", "KXMLBGAME-27APR01CWSNYY"), "Chicago White Sox vs New York Yankees");
  assert.equal(spellCities("New York R vs New York I", "KXNHLGAME-26DEC14NYRNYI"), "New York Rangers vs New York Islanders");
  // A city no other team of the league shares is left as the exchange wrote it; so is any event with no league.
  assert.equal(spellCities("San Antonio", "KXNBAGAME-26DEC13LACSAS"), "San Antonio");
  assert.equal(spellCities("Los Angeles C", "KXCITYTEMP-26DEC14"), "Los Angeles C");
  assert.equal(spellCities("Over 235.5 points", "KXNBATOTAL-26DEC13LACSAS"), "Over 235.5 points");
});
