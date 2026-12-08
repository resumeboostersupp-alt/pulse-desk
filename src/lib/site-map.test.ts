import { test } from "node:test";
import assert from "node:assert/strict";
import { SITE_MAP, SITE_SECTIONS } from "./site-map.ts";
import { FEED_SOURCES } from "./feed-sources.ts";
import { TAB_IDS } from "./nav.ts";
import { usableHeading } from "../components/ui/tab-finder-logic.ts";
import { SECTION_ALIASES } from "./palette.ts";

test("the site map has every page, and only pages that exist", () => {
  for (const id of TAB_IDS) assert.ok(id in SITE_MAP, `no entry for ${id}`);
  for (const id of Object.keys(SITE_MAP)) assert.ok((TAB_IDS as string[]).includes(id), `${id} is not a page`);
});

test("most pages were read with their sections; headings are the kind that stay put", () => {
  const read = TAB_IDS.filter((id) => (SITE_MAP[id] ?? []).length >= 3);
  assert.ok(read.length >= 30, `only ${read.length} pages have 3+ sections`);
  for (const [id, list] of Object.entries(SITE_SECTIONS)) for (const h of list) assert.ok(usableHeading(h), `${id}: "${h}" changes with every read`);
});

test("the 'shows' lines carry no live figure", () => {
  for (const list of Object.values(SITE_MAP)) for (const s of list) if (s.shows) assert.ok(!/\d/.test(s.shows), s.shows);
});

test("every plain-word alias points at a page the map knows", () => {
  for (const a of SECTION_ALIASES) assert.ok(a.tab in SITE_MAP, a.tab);
});

test("feed sources were read from the code", () => {
  assert.ok(Object.keys(FEED_SOURCES).length >= 50);
  assert.equal(FEED_SOURCES["coin-tape"], "Coinbase Exchange");
});
