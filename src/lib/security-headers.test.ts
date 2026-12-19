import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ENFORCED_CSP, REPORT_ONLY_CSP, SECURITY_HEADERS, SOCKET_HOSTS, applySecurityHeaders } from "./security-headers.ts";

test("every answer gets each security header; a route's own value is kept", () => {
  const h = new Headers({ "content-security-policy": "default-src 'none'" });
  applySecurityHeaders(h);
  for (const k of Object.keys(SECURITY_HEADERS)) assert.ok(h.has(k), k);
  assert.equal(h.get("content-security-policy"), "default-src 'none'", "the sign-in page keeps its stricter policy");
  assert.match(h.get("strict-transport-security") ?? "", /max-age=31536000/);
  assert.doesNotMatch(h.get("strict-transport-security") ?? "", /preload|includeSubDomains/, "preload is an owner decision");
});

test("the enforced policy only refuses framing, plugins and <base>; it cannot block a script, style or request", () => {
  assert.doesNotMatch(ENFORCED_CSP, /default-src|script-src|connect-src|style-src|img-src/);
  assert.match(ENFORCED_CSP, /frame-ancestors 'self'/);
  assert.match(ENFORCED_CSP, /object-src 'none'/);
});

test("the report-only policy allows each socket the pages open", () => {
  const src = readFileSync(new URL("./stream-client.ts", import.meta.url), "utf8");
  for (const m of src.matchAll(/"(wss:\/\/[^/"?]+)/g)) {
    assert.ok(SOCKET_HOSTS.some((h) => h === m[1] || (h.includes("*.") && m[1].endsWith(h.split("*")[1]))), `${m[1]} is missing from connect-src`);
  }
  assert.match(REPORT_ONLY_CSP, /connect-src 'self' wss:/);
});

test("the family gate middleware applies the headers on both paths", () => {
  const mw = readFileSync(new URL("../../server/middleware/family-gate.ts", import.meta.url), "utf8");
  assert.equal(mw.match(/applySecurityHeaders\(/g)?.length, 2);
});
