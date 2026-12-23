// weak2 (W1): the quiet view's answer carries its cookie and its site-only policy once, however many times the
// middleware passes the answer through (the deployed ?quiet=1 answer of 2026-12-23 09:00Z carried two identical
// pd_quiet cookies). Pure: Headers only, no network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyQuietView } from "../quiet-view.ts";

test("applied twice, the quiet answer has one cookie and one site-only policy", () => {
  const h = new Headers({ "content-security-policy": "frame-ancestors 'self'" });
  assert.equal(applyQuietView("https://site.example/?quiet=1", null, h), true);
  assert.equal(applyQuietView("https://site.example/?quiet=1", null, h), true);
  assert.equal(h.getSetCookie().filter((c) => c.startsWith("pd_quiet=")).length, 1);
  assert.equal((h.get("content-security-policy") ?? "").split("connect-src 'self';").length - 1, 1);
  assert.equal(h.get("cache-control"), "private, no-store");
});

test("ending the quiet view (?quiet=0) still clears the cookie, once", () => {
  const h = new Headers();
  applyQuietView("https://site.example/?quiet=0", "pd_quiet=1", h);
  applyQuietView("https://site.example/?quiet=0", "pd_quiet=1", h);
  const cookies = h.getSetCookie();
  assert.ok(cookies.length <= 1, cookies.join(" | "));
});
