// models9 check (mode=models9-check): the pure folds of the read-only route. No network, no database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cityOf, foldCities, type CityRow } from "./check.server.ts";

test("cityOf keeps the city and kind before the date, and a title with no comma whole", () => {
  assert.equal(cityOf("Boston high, 2026-12-27"), "Boston high");
  assert.equal(cityOf("New York low, 2026-12-27"), "New York low");
  assert.equal(cityOf("Miami high"), "Miami high");
  assert.equal(cityOf(null), "(no title)");
  assert.equal(cityOf("  "), "(no title)");
});

test("foldCities: rows are counted once (the nws field), spoke plus every reason adds to the rows, a missing reason is kept", () => {
  const rows: CityRow[] = [
    { day: "2026-12-26", city: "Boston high", field: "nws", spoke: true, why: null, n: 3 },
    { day: "2026-12-26", city: "Boston high", field: "nws", spoke: false, why: "board read after the write", n: 2 },
    { day: "2026-12-26", city: "Boston high", field: "ens", spoke: false, why: "no nbm figure stored", n: 4 },
    { day: "2026-12-26", city: "Boston high", field: "ens", spoke: false, why: null, n: 1 },
    { day: "2026-12-25", city: "Miami high", field: "nws", spoke: true, why: null, n: 6 },
    { day: "2026-12-25", city: "Miami high", field: "ens", spoke: true, why: null, n: 6 },
  ];
  const out = foldCities(rows);
  assert.deepEqual(out.map((d) => `${d.day} ${d.city}`), ["2026-12-25 Miami high", "2026-12-26 Boston high"]);
  const bos = out[1];
  assert.equal(bos.rows, 5);
  assert.equal(bos.nws, 3);
  assert.equal(bos.ens, 0);
  assert.deepEqual(bos.nwsWhy, { "board read after the write": 2 });
  assert.deepEqual(bos.ensWhy, { "no nbm figure stored": 4, "(no reason stored)": 1 });
  for (const d of out) {
    assert.equal(d.nws + Object.values(d.nwsWhy).reduce((a, b) => a + b, 0), d.rows);
    assert.equal(d.ens + Object.values(d.ensWhy).reduce((a, b) => a + b, 0), d.rows);
  }
});
