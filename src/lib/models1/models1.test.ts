// models1 (prediction models audit round 1 of 20, 2026-12-24): display and wording fixes. Source checks, as the tabs
// tests do; no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { weak3ChallengerParams } from "../weak3/challengers-params.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const econ = () => {
  const src = read("../../components/desk.tsx");
  const at = src.indexOf("function EconPicks(");
  return src.slice(at, src.indexOf("\nfunction ", at + 10));
};

test("Economy: with no outside source of our own, the card shows no 'Our pick' (owner: our pick never copies the price)", () => {
  const f = econ();
  assert.doesNotMatch(f, /we have no independent view/);
  const early = f.indexOf("if (!own) {");
  assert.ok(early > 0, "a card without our own pick returns early");
  const box = f.indexOf(">Our pick</p>");
  assert.ok(box > early, "the 'Our pick' box comes only after the early return");
  assert.match(f.slice(early, box), /No pick of our own here/);
  assert.doesNotMatch(f.slice(early, box), /BetterPick/, "the better-record line is not offered with the crowd's pick as ours");
});

test("Economy: the 'Our pick' box and the better-record line never fall back to the crowd's text", () => {
  const f = econ();
  assert.doesNotMatch(f, /own \? oursText : crowdText/);
  assert.match(f, /<BetterPick group="Economy" crowd=\{crowdText\} ours=\{oursText\} \/>/);
  // A source with a split rung but no middle names its side of that rung.
  assert.match(f, /ours\.split \? `\$\{ours\.split\.label\}: \$\{ours\.split\.ours >= 0\.5 \? "yes" : "no"\}`/);
});

test("test ledger: weak3's Weather challenger is not called sharper when its frozen k flattens the chances", () => {
  const k = weak3ChallengerParams.weather.k;
  const src = read("../test-ledger.ts");
  const line = src.split("\n").find((l) => l.includes('"2026-12-24-weak3-weather-sharpened-forward": {'))!;
  assert.ok(line, "the ledger row exists");
  const name = line.match(/name: "([^"]*(?:\\"[^"]*)*)"/)![1];
  if (k < 1) {
    assert.doesNotMatch(name.replace(/registered as 'made sharper'/, ""), /sharper/);
    assert.match(name, /flattens/);
  }
});
