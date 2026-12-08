// The Sources tab's two lists stay true to the code: nothing listed as "not used yet" is a source the site already
// reads (CONNECTIONS, connections.ts), except the few entries that name the PART of a source still unread.
//
//   node --experimental-strip-types --test src/lib/sources.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { SOURCES_MISSING, SOURCES_USED } from "./sources.ts";
import { CONNECTIONS } from "./connections.ts";

/**
 * Entries that share a name with a CONNECTIONS row but still read nothing a page shows: built and waiting for a key,
 * built and switched off, or a part of a host the site does not read yet.
 */
const PARTLY_READ: Record<string, string> = {
};

const firstWord = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/)[0];

test("no source listed as not used yet is one the site already reads", () => {
  const read = new Set(CONNECTIONS.flatMap((c) => [firstWord(c.name), c.id.split("-")[0]]));
  for (const s of SOURCES_MISSING) {
    if (PARTLY_READ[s.name]) continue;
    assert.ok(!read.has(firstWord(s.name)), `"${s.name}" is listed as not used yet, but CONNECTIONS reads it`);
  }
  for (const name of Object.keys(PARTLY_READ)) assert.ok(SOURCES_MISSING.some((s) => s.name === name), `${name} is no longer listed; drop it here`);
});

test("nflverse is read (CONNECTIONS) and not listed as missing", () => {
  assert.ok(CONNECTIONS.some((c) => c.id === "nflverse"));
  assert.ok(!SOURCES_MISSING.some((s) => /nflverse/i.test(s.name)));
});

test("the groups of sources in use are not empty and name each source once", () => {
  const names = SOURCES_USED.flatMap((g) => g.sources.map((s) => s.name));
  assert.ok(names.length > 0);
  assert.equal(new Set(names).size, names.length);
});
