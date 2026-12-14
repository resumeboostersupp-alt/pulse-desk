// owneryes (2026-12-14): owner decisions, verbatim: "This is just for me it's not commercial. Yes to anything that adds
// capabilities to the platform". One failing-first test per decision.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BET_NEWS_NOT_ADDED, BET_NEWS_SOURCES, enabledSources } from "./bet-media/sources.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("1. ProPublica, The Conversation and VOA are read behind the non-commercial switch (owner yes 2026-12-14)", () => {
  const on = enabledSources(undefined, { noncommercial: true }).map((s) => s.id);
  for (const id of ["propublica", "conversation", "voa-usa"]) assert.ok(on.includes(id), `${id} is read while the site is non-commercial`);
  const off = enabledSources(undefined, { noncommercial: false }).map((s) => s.id);
  for (const id of ["propublica", "conversation", "voa-usa"]) assert.ok(!off.includes(id), `${id} stops with the switch`);
  assert.ok(!BET_NEWS_NOT_ADDED.some((x) => x.host === "www.voanews.com"), "VOA is no longer in the not-added list");
  const voa = BET_NEWS_SOURCES.find((s) => s.id === "voa-usa");
  assert.ok(voa && voa.everyMin >= 1440, "VOA's feed is read at most once a day");
});

test("4. a rise in short interest is shown in a neutral colour (owner 2026-12-14)", () => {
  const src = read("../components/squeeze-watch.tsx");
  assert.ok(!/toneOfText\(signed\(r\.si\?\.change\)\)/.test(src), "the shares-short change is not coloured up or down");
  assert.match(src, /data-si-change/);
});

test("3. the swing drawer shows both 20-session ranges, each with its own test status", () => {
  const src = read("../components/swing2-panel.tsx");
  assert.match(src, /data-swing-ranges/);
  assert.match(src, /Current range/);
  assert.match(src, /Newer range \(conformal\)/);
  const lines = read("../components/models5-lines.tsx");
  assert.match(lines, /data-conformal-status/, "the conformal line names its test status");
});
