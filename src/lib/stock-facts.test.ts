import { test } from "node:test";
import assert from "node:assert/strict";
import { optionsSentence, FACT_ORDER, FACT_LABELS } from "./stock-facts.ts";
import type { ChainSummary } from "./options-activity.ts";

const chain = (over: Partial<ChainSummary>): ChainSummary => ({ symbol: "AMD", at: "2026-12-02T20:00:00Z", asOf: null, spot: 100, calls: 600, puts: 400, contracts: 50, largest: [], move: { expiry: "2026-12-18", strike: 100, straddle: 12.4, move: 0.124, spot: 100 }, source: "alpaca", ...over });

test("optionsSentence: the move, its date and source; the call share only for a whole chain", () => {
  const s = optionsSentence(chain({}))!;
  assert.match(s, /about 12\.4% either way by Dec 18 \(read Dec 2 from Alpaca, quotes 15 minutes late\)/);
  assert.match(s, /60% of the contracts traded were calls/);
  assert.match(s, /not a direction/);
  assert.ok(!/calls/.test(optionsSentence(chain({ partial: true }))!), "a part-read chain gives no call share");
  assert.ok(!/calls/.test(optionsSentence(chain({ calls: 5, puts: 5 }))!), "too few contracts");
  assert.match(optionsSentence(chain({ source: undefined }))!, /from Cboe/);
  assert.equal(optionsSentence(chain({ move: null })), null);
});

test("every fact has a label", () => {
  for (const k of FACT_ORDER) assert.ok(FACT_LABELS[k]);
});
