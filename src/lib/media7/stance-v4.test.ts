// Rule reader v4 (register 2026-12-20-media7-scorer-v4): the four kinds of change in its header, one case each, and
// that the site still reads v3 until that entry passes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stanceOf } from "../sentiment-core/index.ts";
import { prepareV4, stanceOfV4, STANCE_V4, V4_TEST_ID } from "./stance-v4.ts";

test("inflections: plural targets, catches fire, won't is not 'won'", () => {
  assert.equal(stanceOfV4("equity", "Adobe faces tougher questions as analysts cut price targets").stance, "negative");
  assert.equal(stanceOfV4("commodity", "LNG tanker catches fire after projectile strike in Strait of Hormuz").stance, "positive");
  assert.notEqual(stanceOfV4("equity", "Its robotaxi won't carry riders until 2028").stance, "positive");
});

test("missing phrases: endpoints, FDA accepts, fair value trim, war cuts supply", () => {
  assert.equal(stanceOfV4("equity", "AbbVie Phase 3 trial meets primary, secondary endpoints in migraine").stance, "positive");
  assert.equal(stanceOfV4("equity", "FDA accepts Pfizer's filing for expanded use").stance, "positive");
  assert.equal(stanceOfV4("equity", "Intel stock gets fair value trim as analysts split").stance, "negative");
  assert.equal(stanceOfV4("commodity", "Global LNG hunt intensifies as Middle East war cuts supply").stance, "positive");
});

test("a statement before a closing question still counts", () => {
  assert.equal(prepareV4("Datadog Cuts Guidance, Is The Stock Still A Bargain?"), "Datadog Cuts Guidance. Is The Stock Still A Bargain?");
  assert.equal(stanceOfV4("equity", "Datadog Cuts Guidance, Is The Stock Still A Bargain?").stance, "negative");
  assert.equal(stanceOfV4("equity", "Is Netflix stock a buy?").stance, "neutral");
});

test("false leans: a comparison with the market, a price level, 'to beat', a product notice", () => {
  assert.equal(stanceOfV4("equity", "Amazon (AMZN) Exceeds Market Returns: Some Facts to Consider").stance, "neutral");
  assert.equal(stanceOfV4("equity", "Citigroup (C) Outperforms Broader Market: What You Need to Know").stance, "neutral");
  assert.equal(stanceOfV4("equity", "Salesforce unveiled its strategy to beat the slump").stance, "neutral");
  assert.equal(stanceOfV4("equity", "Wells Fargo unveils new custody platform for advisers").stance, "neutral");
  assert.equal(stanceOfV4("equity", "Nvidia beats estimates and raises its outlook").stance, "positive");
});

test("Treasury notes read toward their price", () => {
  assert.equal(stanceOfV4("rates", "Stablecoin demand lowers U.S. Treasury yields").stance, "positive");
  assert.equal(stanceOfV4("rates", "Treasury yields jump after hot inflation data").stance, "negative");
});

test("the site keeps reading v3 until the register entry passes", () => {
  assert.equal(STANCE_V4, "rules-v4");
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> };
  assert.ok(reg.entries.some((e) => e.id === V4_TEST_ID));
  const entity = readFileSync(new URL("../media6/entity.ts", import.meta.url), "utf8");
  assert.match(entity, /export const READER = "rules-v3"/);
  // v3 itself is untouched by v4 (v4 builds its own tables).
  assert.equal(stanceOf("equity", "Adobe faces tougher questions as analysts cut price targets").stance, "neutral");
});
