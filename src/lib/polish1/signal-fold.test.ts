// polish1 item 6: on a phone the Signal card (at the top of every stock, fund, coin and futures page) starts with its
// verdict, reading and rule record; its indicator chips and context readings are one line a phone opens (PhoneFold:
// the content stays in the page, hidden by a max-sm class, and a computer draws it as before).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("the Signal card folds its indicators and context on a phone, below the verdict and the rule's record", () => {
  const s = readFileSync(new URL("../../components/signal-card.tsx", import.meta.url), "utf8");
  const card = s.slice(s.indexOf("export function SignalCard"));
  const fold = card.indexOf("<PhoneFold holds=");
  assert.ok(fold > 0, "a PhoneFold in the card");
  assert.ok(card.indexOf("data-signal-verdict") < fold && card.indexOf("<RecordText record={card.record} />") < fold, "the verdict and the record stay on top");
  const inside = card.slice(fold, card.indexOf("</PhoneFold>"));
  assert.match(inside, /aria-label="Indicators"/);
  assert.match(inside, /aria-label="Context"/);
  assert.match(card.slice(card.indexOf("</PhoneFold>")), /These are rule readings and their records, not orders/, "the source line stays open");
});
