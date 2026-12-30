// earn3: the events by day a study is run again from: whole and of one clock, or refused.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { daysOf } from "./rise2-events.mjs";

test("the days are read whole and of one clock, or not at all", () => {
  const dir = mkdtempSync(`${tmpdir()}/days-`), put = (part, clock, s) => writeFileSync(`${dir}/days-000${part}.json.gz`, gzipSync(JSON.stringify({ clock, part, parts: 2, symbols: [{ s, ev: [[18000, "earnings"]], f4: [] }] })));
  try {
    put(0, "right", "ZZAA");
    assert.throws(() => daysOf(dir), /1 of 2 parts/);
    put(1, "late", "ZZBB");
    assert.throws(() => daysOf(dir), /clocks/);
    put(1, "right", "ZZBB");
    assert.deepEqual([...daysOf(dir).keys()], ["ZZAA", "ZZBB"]);
  } finally { rmSync(dir, { recursive: true }); }
});
