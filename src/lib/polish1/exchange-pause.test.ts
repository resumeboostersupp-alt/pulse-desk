// polish1 item 3: a board priced from Kalshi that is empty during Kalshi's pause names the pause on the page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { activePauses, pauseLine } from "../exchange-pause.ts";

const NOW = Date.parse("2026-12-22T17:08:00Z");

test("a running Kalshi pause gives the line with its start and end; an ended one or another host gives none", () => {
  const pauses = activePauses({
    "api.elections.kalshi.com/trade-api": { at: Date.parse("2026-12-22T17:01:00Z"), until: Date.parse("2026-12-22T17:16:00Z") },
    "api.elections.kalshi.com/series": { at: Date.parse("2026-12-22T16:00:00Z"), until: Date.parse("2026-12-22T16:15:00Z") },
    "aaa.com/prices": { at: NOW - 60_000, until: NOW + 3600_000 },
  }, NOW);
  assert.equal(pauseLine(pauses, "kalshi"), "Kalshi paused after a refusal at 17:01 UTC, until 17:16 UTC; showing nothing rather than stale prices.");
  assert.equal(pauseLine(pauses, "polymarket"), null);
  assert.deepEqual(activePauses({ "api.elections.kalshi.com/x": { at: NOW - 900_000, until: NOW - 1 } }, NOW), []);
});

test("the weather, economy and props boards draw the note under their empty line", () => {
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
  assert.match(read("components/weather-today.tsx"), /today\.length === 0 &&[\s\S]{0,400}<ExchangePauseNote/);
  assert.match(read("components/desk.tsx"), /events && !events\.length && [\s\S]{0,400}<ExchangePauseNote/);
  assert.match(read("components/props-week.tsx"), /board && !board\.games\.length && [\s\S]{0,400}<ExchangePauseNote/);
});
