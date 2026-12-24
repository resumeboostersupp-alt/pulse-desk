// weak5 W3: the three team-spelling copies became one module (src/lib/team-spellings.ts) with exactly the old answers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { spellingsBoth, spellingsOneWay } from "../team-spellings.ts";
import { spellings as injurySpellings } from "./../weak4/props-injury.ts";

// The old maps, copied from the three files as they were on main before weak5 (e0239900).
const OLD_ONE_WAY: Record<string, string[]> = { JAX: ["JAC", "JAX"], WSH: ["WAS", "WSH"], LAR: ["LA", "LAR"], LV: ["LV", "LVR"] };
const OLD_TWO_WAY: Record<string, string[]> = { JAX: ["JAC", "JAX"], JAC: ["JAC", "JAX"], WSH: ["WAS", "WSH"], WAS: ["WAS", "WSH"], LAR: ["LA", "LAR"], LA: ["LA", "LAR"], LV: ["LV", "LVR"], LVR: ["LV", "LVR"] };
const ABBRS = ["JAX", "JAC", "WSH", "WAS", "LAR", "LA", "LV", "LVR", "KC", "BUF", "NYG", "", "jax"];

test("before/after: every abbreviation gets exactly the old answer from each lookup", () => {
  for (const a of ABBRS) {
    assert.deepEqual(spellingsOneWay(a), OLD_ONE_WAY[a] ?? [a], `one-way ${a}`);
    assert.deepEqual(spellingsBoth(a), OLD_TWO_WAY[a] ?? [a], `two-way ${a}`);
    assert.deepEqual(injurySpellings(a), OLD_ONE_WAY[a] ?? [a], `inj-props-v1 ${a}`);
  }
});

test("after: no file keeps its own copy of the map; each reads team-spellings.ts", () => {
  for (const f of ["src/lib/props.functions.ts", "src/lib/props-book-line.ts", "src/lib/weak4/props-injury.ts"]) {
    const src = readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
    assert.ok(!/const SPELLINGS\b/.test(src), `${f} still keeps its own map`);
    assert.ok(/team-spellings/.test(src), `${f} does not read team-spellings.ts`);
  }
});

test("a returned list is a copy: changing it does not change the next answer", () => {
  spellingsBoth("JAX").push("XXX");
  spellingsOneWay("JAX").push("XXX");
  assert.deepEqual(spellingsBoth("JAX"), ["JAC", "JAX"]);
  assert.deepEqual(spellingsOneWay("JAX"), ["JAC", "JAX"]);
});
