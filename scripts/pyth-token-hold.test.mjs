// weak5 W4: the live check sends the site's Pyth token route once a run, not once a load.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isPythTokenRequest, pythTokenHold } from "./pyth-token-hold.mjs";

const HOST = "pulse-desk-kappa-two.vercel.app";

test("before/after: 526 loads of a run send 1 token request to the site, not 526", () => {
  const h = pythTokenHold(HOST);
  const sent = Array.from({ length: 526 }, () => h.decide(`https://${HOST}/api/pyth-token`)).filter((d) => d === "site").length;
  assert.equal(sent, 1);
  assert.deepEqual(h.counts, { asked: 1, held: 525 });
  assert.match(h.note(), /^Pyth token route: 1 request sent to the site, 525 answered in the browser/);
});

test("only the site's own token route is held; other paths, hosts and look-alikes go on", () => {
  const h = pythTokenHold(HOST);
  assert.equal(h.decide(`https://${HOST}/api/pyth-token?check=1`), "site");
  assert.equal(h.decide(`https://${HOST}/api/pyth-token`), "hold");
  for (const u of [`https://${HOST}/api/quotes`, `https://${HOST}/api/pyth-tokens`, "https://pyth.dourolabs.app/v1/auth/token", `https://evil.example/api/pyth-token`, "not a url"]) assert.equal(h.decide(u), "other", u);
  assert.equal(isPythTokenRequest(`https://${HOST.toUpperCase()}/api/pyth-token`, HOST), true);
});

test("the smoke run wires it into its request routing, before the page's own requests continue", () => {
  const src = readFileSync(new URL("./smoke.mjs", import.meta.url), "utf8");
  assert.match(src, /import \{ pythTokenHold \} from "\.\/pyth-token-hold\.mjs";/);
  assert.match(src, /pythHold\.decide\(u\) === "hold"/);
  assert.match(src, /route\.fulfill\(\{ status: 204/);
  assert.ok(src.indexOf('pythHold.decide(u) === "hold"') < src.indexOf("return route.continue();"));
  assert.match(src, /console\.log\(pythHold\.note\(\)\)/);
});
