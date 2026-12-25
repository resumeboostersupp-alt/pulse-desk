// weak8 W4: no browser token minted while the Pyth key may read no feed, behind PYTH_MINT_ONLY_ENTITLED (off = today).
// A browser given an empty feed list subscribes to nothing, so such a token opens no stream. Fake answers; no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { browserSignIn, PYTH_MINT_ONLY_ENTITLED } from "../pyth.server.ts";

const counting = (feeds: number[] | null) => {
  const asked = { token: 0, feeds: 0 };
  return {
    asked,
    deps: {
      token: async () => (asked.token++, { token: "t", expiresAt: Date.now() + 900_000 }),
      feeds: async () => (asked.feeds++, feeds),
    },
  };
};

test("off (today's behaviour, the default): the token and the list are asked together, even with no feed", async () => {
  assert.equal(PYTH_MINT_ONLY_ENTITLED, false, "the owner decides Pyth; the flag ships off");
  const c = counting([]);
  const r = await browserSignIn({ ...c.deps });
  assert.deepEqual(c.asked, { token: 1, feeds: 1 });
  assert.equal(r.token?.token, "t");
  assert.deepEqual(r.feeds, []);
});

test("on: an empty list mints nothing; feeds or an unknown list mint as today", async () => {
  const empty = counting([]);
  const r = await browserSignIn({ onlyEntitled: true, ...empty.deps });
  assert.deepEqual(empty.asked, { token: 0, feeds: 1 });
  assert.equal(r.token, null);
  assert.equal(r.held, true);
  const some = counting([1, 2]);
  assert.equal((await browserSignIn({ onlyEntitled: true, ...some.deps })).token?.token, "t");
  assert.deepEqual(some.asked, { token: 1, feeds: 1 });
  const unknown = counting(null);
  assert.equal((await browserSignIn({ onlyEntitled: true, ...unknown.deps })).token?.token, "t");
  assert.deepEqual(unknown.asked, { token: 1, feeds: 1 });
});

test("the route signs browsers in through browserSignIn, so the flag governs it; a null token is the 204", () => {
  const src = readFileSync(new URL("../../routes/api/pyth-token.ts", import.meta.url), "utf8");
  assert.match(src, /const \{ token, feeds \} = await browserSignIn\(\);/);
  assert.match(src, /if \(!token\) return new Response\(null, \{ status: 204/);
});
