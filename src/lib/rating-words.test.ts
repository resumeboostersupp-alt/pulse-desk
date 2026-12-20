// learn5 item 2: one helper decides a rating's words from the register verdicts. Per board: the verdict the helper holds
// is the ledger's verdict for that board's record (so it cannot drift from the register), a call whose record has not
// passed never reads an unqualified BUY, and only a passed record (or a call from a rule whose own test passed) does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LEDGER, type RegisterEntry } from "./test-ledger.ts";
import { BOARD_RECORDS, LEAN_WORD, NOT_PROVEN, PROVEN_WORD, modelRatingWords, ratingWords, type Board, type Call } from "./rating-words.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries;
const boards = Object.keys(BOARD_RECORDS) as Board[];
const callOf = (b: Board): Call => (b === "kalshi" || b === "polymarket" ? "yes" : b === "stocks-laggard" ? "sell" : "buy");

for (const b of boards) {
  test(`${b}: the helper's verdicts are the ledger's`, async () => {
    const r = BOARD_RECORDS[b];
    assert.ok(register.some((e) => e.id === r.forward), `${r.forward} is in the register`);
    assert.equal((await LEDGER[r.forward].read(register)).verdict, r.forwardVerdict, `${b}: forward verdict`);
    if (r.history) assert.equal((await LEDGER[r.history].read(register)).verdict, r.historyVerdict, `${b}: history verdict`);
  });

  test(`${b}: no unqualified BUY while its record has not passed; plain words once it has`, () => {
    const c = callOf(b);
    const now = ratingWords(b, c);
    if (BOARD_RECORDS[b].forwardVerdict !== "passed") {
      assert.equal(now.proven, false);
      assert.equal(now.word, LEAN_WORD[c]);
      assert.equal(now.note, NOT_PROVEN);
      assert.match(now.phrase, /^Leans (up|down|yes|no), not a proven edge$/i);
      assert.ok(!/^BUY/.test(now.word), "never an unqualified BUY");
      assert.ok(now.why.includes(BOARD_RECORDS[b].forward));
    }
    for (const v of ["did not pass", "running", "too few to tell", "void", "not yet run", "passed in part"] as const) assert.equal(ratingWords(b, c, { verdict: v }).proven, false, v);
    const ok = ratingWords(b, c, { verdict: "passed" });
    assert.deepEqual([ok.proven, ok.word, ok.note], [true, PROVEN_WORD[c], ""]);
    assert.equal(ratingWords(b, c, { passingRule: true }).word, PROVEN_WORD[c]);
  });
}

test("a passed history test alone does not make a live call proven", () => {
  const w = ratingWords("stocks-model", "buy", { verdict: "running" });
  assert.equal(w.proven, false);
});

test("the model rating: HOLD stays HOLD; BUY and SELL bands are qualified until its live record passes", () => {
  assert.deepEqual(modelRatingWords("HOLD"), { word: "HOLD — no reliable call", note: "" });
  assert.equal(modelRatingWords("STRONG BUY").note, "leans up, not a proven edge");
  assert.equal(modelRatingWords("SELL").note, "leans down, not a proven edge");
  assert.equal(modelRatingWords("BUY", "passed").note, "");
});
