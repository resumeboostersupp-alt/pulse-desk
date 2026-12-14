// node --test scripts/figure-findings.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { figureFindings } from "./smoke-lib.mjs";

test("page against store: a mismatch is hard; an unread figure or a missing endpoint is soft; matches and settling lists say nothing", () => {
  assert.deepEqual(figureFindings(null), []);
  const out = figureFindings({ checked: [
    { ref: "spikes|rows[symbol=A].ret1", text: "+4.3%", state: "mismatch", why: "shown 4.3 but stored 4.2" },
    { ref: "spikes|rows[symbol=B].ret1", text: "+1.0%", state: "match" },
    { ref: "spikes|rows[symbol=C].ret1", text: "+1.0%", state: "settling" },
    { ref: "x|a", text: "1", state: "unread", why: "no stored row" },
  ] });
  assert.equal(out.length, 2);
  assert.equal(out[0].hard, true);
  assert.match(out[0].text, /does not match the stored value/);
  assert.equal(out[1].hard, false);
  assert.equal(figureFindings({ error: "/api/figures answered HTTP 404", checked: [] })[0].hard, false);
});
