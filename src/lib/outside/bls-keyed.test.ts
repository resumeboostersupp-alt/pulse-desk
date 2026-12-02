import { test } from "node:test";
import assert from "node:assert/strict";
import { blsFetch, blsKeyed, ENV, V1, V2 } from "./bls-keyed.ts";
import { parseBlsResponse } from "./bls.ts";

const FAKE = "testkeynotreal0123456789abcdef";
// Shaped like the documented v2 response (same as v1's).
const V2_BODY = {
  status: "REQUEST_SUCCEEDED",
  responseTime: 32,
  message: [],
  Results: { series: [{ seriesID: "LNS14000000", data: [{ year: "2026", period: "M10", periodName: "October", latest: "true", value: "4.4", footnotes: [{}] }] }] },
};

function recorder(body: unknown) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher = (async (u: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(u), init });
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { calls, fetcher };
}

test("no key: the same v1 GET bls.ts makes today", async () => {
  delete process.env[ENV];
  assert.equal(blsKeyed(), false);
  const r = recorder(V2_BODY);
  await blsFetch("LNS14000000", r.fetcher);
  assert.equal(r.calls[0].url, `${V1}LNS14000000`);
  assert.equal(r.calls[0].init?.method, undefined);
  assert.equal(r.calls[0].init?.body, undefined);
});

test("with a key: a v2 POST, key in the body only, response parses with bls.ts", async () => {
  process.env[ENV] = FAKE;
  try {
    assert.equal(blsKeyed(), true);
    const r = recorder(V2_BODY);
    const res = await blsFetch("LNS14000000", r.fetcher);
    assert.equal(r.calls[0].url, V2);
    assert.ok(!r.calls[0].url.includes(FAKE));
    assert.equal(r.calls[0].init?.method, "POST");
    assert.deepEqual(JSON.parse(String(r.calls[0].init?.body)), { seriesid: ["LNS14000000"], registrationkey: FAKE });
    const pts = parseBlsResponse(await res.json(), "LNS14000000");
    assert.equal(pts?.[0].value, 4.4);
  } finally {
    delete process.env[ENV];
  }
});

test("a key with a space or newline is ignored (no header or body injection)", async () => {
  process.env[ENV] = "abc def\nxyz12345";
  try {
    assert.equal(blsKeyed(), false);
  } finally {
    delete process.env[ENV];
  }
});
