// sig24: wherever the site prints the strict BUY's past lead over stocks as easy to trade, it says the lead is not clear of chance.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buys1Results } from "../buys1/results.ts";
import { SOURCES } from "../buys1/truth-table.ts";
import { strictLedger } from "../buys1/words.ts";
import { NOT_CLEAR, STRICT_REREAD } from "./reread.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");

test("the figures are the register's, and the scored ones are untouched", () => {
  const e = (JSON.parse(read("research/register.json")) as { entries: Array<{ id: string; found?: string[] }> }).entries.find((x) => x.id === STRICT_REREAD.registerId)!;
  assert.ok(e.found!.some((f) => f.includes(`${STRICT_REREAD.any.t.toFixed(2)} with the 24 sessions`)));
  assert.deepEqual([buys1Results!.strict.verdict, buys1Results!.strict.confirmation.any.t], ["did not pass", 2.029479]);
});

test("both places that print the lead say it is not clear of chance", async () => {
  assert.ok(strictLedger().said.includes(NOT_CLEAR));
  assert.equal(strictLedger().verdict, "did not pass");
  assert.ok((await SOURCES.find((s) => s.id === "strict")!.note!())!.includes(NOT_CLEAR));
});

test("no other shown sentence claims the lead", () => {
  for (const f of ["src/lib/buys6/shown.ts", "src/lib/buys11/words.ts", "src/lib/rating-words.ts", "src/components/signal-card.tsx", "src/components/buy-truth-table.tsx", "src/components/screener-best.tsx", "src/components/screener-opps.tsx"])
    assert.doesNotMatch(read(f), /(better than|ahead of|lead over|beat) [^.]{0,40}(tradable|easy to trade|similar stocks)/i, f);
});
