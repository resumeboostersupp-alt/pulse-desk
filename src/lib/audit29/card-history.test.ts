// audit29 (2026-12-28): a stock's BUY is now the stricter rule's call, and its card says how that rule did. The older
// rule's past hit rate ("its strong BUYs beat SPY ...") stood under it as if it were the same call's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardHistoryLine, cardHistoryShown } from "../learn/learn8-words.ts";
import { learn8Bases } from "../learn/learn8-arms.ts";

test("the older rule's past record is not shown under a stock's stricter BUY", () => {
  assert.equal(cardHistoryShown({ reading: "buy", older: false }), false);
  assert.equal(cardHistoryShown({ reading: "buy", older: true }), true, "a fund or preferred keeps the older rule");
  assert.equal(cardHistoryShown({ reading: "sell", older: false }), true, "the SELL reading did not change");
  assert.equal(cardHistoryShown({ reading: "watch", older: false }), false);
  assert.match(cardHistoryLine(learn8Bases, "strong")!, /its strong BUYs beat SPY/);
});
