// weak3 (W1): the deployed ?quiet=1 answer still carried two pd_quiet cookies after weak2's fix (eeb557b4, 13:30Z).
// server/middleware/family-gate.ts sets the quiet cookie on the event's headers before the handler and again on the
// handler's Response; h3 then merges the event's headers into that Response, appending set-cookie (h3 2.0.1-rc.22,
// dist/h3.mjs prepareResponse / mergeHeaders: set-cookie is appended, every other name is set). The merge rule is
// copied here, so the test reproduces the deployed answer: two cookies before, one after. Pure: Headers only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { applyQuietView } from "../quiet-view.ts";

/** h3's merge of the event's prepared headers into a returned Response (same rule as its mergeHeaders$1). */
function h3Merge(target: Headers, prepared: Headers): Headers {
  for (const [name, value] of prepared) if (name === "set-cookie") target.append(name, value);
  else target.set(name, value);
  return target;
}

const url = "https://site.example/?quiet=1";
const quietCookies = (h: Headers) => h.getSetCookie().filter((c) => c.startsWith("pd_quiet="));

test("before: the event's headers and the Response each get the cookie, and h3's merge sends two (the deployed answer)", () => {
  const event = new Headers();
  applyQuietView(url, null, event);
  const response = new Headers();
  applyQuietView(url, null, response);
  assert.equal(quietCookies(h3Merge(response, event)).length, 2);
});

test("after: naming the event's headers, the Response does not add the cookie again: one after the merge", () => {
  const event = new Headers();
  applyQuietView(url, null, event);
  const response = new Headers();
  applyQuietView(url, null, response, [event]);
  const merged = h3Merge(response, event);
  assert.equal(quietCookies(merged).length, 1);
  assert.equal((merged.get("content-security-policy") ?? "").split("connect-src 'self';").length - 1, 1);
  assert.equal(merged.get("cache-control"), "private, no-store");
});

test("a Response with no event cookie (the gate's own answer) still gets its cookie once", () => {
  const response = new Headers();
  applyQuietView(url, null, response, [undefined]);
  assert.equal(quietCookies(response).length, 1);
});

test("ending the quiet view through both layers clears the cookie once", () => {
  const event = new Headers();
  applyQuietView("https://site.example/?quiet=0", "pd_quiet=1", event);
  const response = new Headers();
  applyQuietView("https://site.example/?quiet=0", "pd_quiet=1", response, [event]);
  assert.equal(h3Merge(response, event).getSetCookie().filter((c) => c.startsWith("pd_quiet=")).length, 1);
});

test("the middleware passes the event's headers to the Response's quiet step", () => {
  const src = readFileSync(fileURLToPath(new URL("../../../server/middleware/family-gate.ts", import.meta.url)), "utf8");
  assert.match(src, /withHeaders\(result, outcome\.gated, event\.req, event\.res\?\.headers\)/);
  assert.match(src, /applyQuietView\(req\.url, req\.headers\.get\("cookie"\), headers, \[eventHeaders\]\)/);
});
