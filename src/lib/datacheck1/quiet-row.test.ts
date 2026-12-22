// datacheck1: bets12's read at 18:30Z on 2026-12-22 found Polymarket's oldest open row 2,877 minutes old (re-read only
// while its event is among the 600 most traded). Every bet row already shows its read time; a row past two hours now
// also says why it is old, on both exchanges, and the facts line draws it (bet-card-line.tsx). Failing first: main has
// no quietWords.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as card from "../bet-card.ts";

const now = Date.parse("2026-12-22T18:30:00Z");

test("a Polymarket row read 2,877 minutes ago says it is a quiet question not re-read; a fresh one says nothing", () => {
  const quietWords = (card as Record<string, unknown>).quietWords as typeof card.quietWords | undefined;
  assert.equal(typeof quietWords, "function", "quietWords exists");
  const old = new Date(now - 2877 * 60_000).toISOString();
  assert.equal(quietWords!("polymarket", old, now)?.text, "quiet: not re-read");
  assert.match(quietWords!("polymarket", old, now)!.title, /600 most traded events/);
  assert.equal(quietWords!("kalshi", new Date(now - 207 * 60_000).toISOString(), now)?.text, "waiting for its part of the list");
  assert.equal(quietWords!("polymarket", new Date(now - 29 * 60_000).toISOString(), now), null);
  assert.equal(quietWords!("polymarket", null, now), null);
});

test("the facts line every bet row uses draws the reason beside the read time", () => {
  const src = readFileSync(new URL("../../components/ui/bet-card-line.tsx", import.meta.url), "utf8");
  assert.match(src, /quietWords\(venue, readAt/);
  assert.match(src, /data-quiet-row/);
});
