// polish1 item 2: tables datacheck1 listed with no as-of time (research/datacheck1/audit.md, section 1) show one from
// their stored read, through the shared age component (ReadAt: "as of 3 min ago", amber past one cycle, red past three).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("each table draws ReadAt from the time its stored rows were written", () => {
  assert.match(src("components/props-book.tsx"), /<ReadAt prefix="Newest reading " at=\{book\.counts\.lastAt\}/, "props book: the newest stored reading (max made_at)");
  assert.match(src("components/senate-trades.tsx"), /list last read <ReadAt at=\{page\.listedAt\} every="1 day" \/>/, "Senate trades: when the eFD list was last read");
  assert.match(src("components/model-health.tsx"), /<ReadAt prefix="Built from the stored grades " at=\{view\.at\}/, "model health: the scorecard's own time");
  assert.match(src("components/slo-panel.tsx"), /<ReadAt prefix="newest sample " at=\{view\.at\}/, "service levels: the newest stored sample");
  assert.match(src("components/weather-forward-record.tsx"), /<ReadAt prefix="Newest row written " at=\{load\.result\.newestAt\} every="1 day" \/>/, "weather forward record: the newest stored row");
});

test("the service levels and the weather forward record carry their newest stored time", async () => {
  assert.match(src("lib/slo.server.ts"), /at: rows\.length \? new Date\(Number\(rows\[rows\.length - 1\]\.ms\)\)\.toISOString\(\) : null/);
  assert.match(src("lib/weather-forward.server.ts"), /const newestAt = parsed\.reduce/);
});
