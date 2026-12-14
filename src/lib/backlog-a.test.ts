// backlog stage A (2026-12-14): findings from earlier studies that no queued round owns (research/backlog-findings.md).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { staleBannerText } from "../components/ui/read-at-text.ts";
import { positioningGap } from "./macro-markets.ts";
import { npmGapWords } from "./crypto-dev.ts";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("B5: a stale list says so across the card; a fresh or unknown read says nothing", () => {
  const now = Date.parse("2026-12-14T15:00:00Z");
  assert.equal(staleBannerText(now - 60 * 60_000, "30 min", now, "NHL schedule"), null, "two cycles old is not stale");
  assert.equal(staleBannerText(null, "30 min", now, "NHL schedule"), null);
  assert.equal(staleBannerText("not a time", "30 min", now, "NHL schedule"), null);
  const t = staleBannerText(new Date(now - 5 * 3600_000).toISOString(), "30 min", now, "NHL schedule");
  assert.equal(t, "This NHL schedule was last read 5 hours ago; it is normally re-read every 30 min. Read it as of then, not as now.");
});

test("B4: an empty positioning cell names its reason instead of a dash", () => {
  const now = Date.parse("2026-12-14T15:00:00Z");
  assert.equal(positioningGap(null, [], now).words, "not in the CFTC report");
  assert.equal(positioningGap("13874A", null, now).words, "report not read");
  assert.equal(positioningGap("13874A", [{ code: "099741", date: "2026-12-09" }], now).words, "not in the report read");
  assert.equal(positioningGap("13874A", [{ code: "13874A", date: "2026-10-01" }], now).words, "report of 2026-10-01, too old");
});

test("B4: an empty kit-downloads cell says whether the project publishes a kit at all", () => {
  assert.equal(npmGapWords({ npmKits: 0 }), "no kit published");
  assert.equal(npmGapWords({ npmKits: 2 }), "not read yet");
  assert.equal(npmGapWords({}), "not read yet");
});

test("B1/B2: no build command on a public page line, and counts of one read in the singular", () => {
  const desk = src("components/desk.tsx");
  assert.doesNotMatch(desk, /npm run universe:update/);
  assert.match(desk, /\$\{dropped\} of the top tenth \$\{dropped === 1 \? "was" : "were"\} left out/);
  assert.match(src("components/nfl-desk.tsx"), /\$\{af\.graded === 1 \? "game" : "games"\} graded so far/);
});

test("B5: the stale banner is on the NHL schedule and the developer table", () => {
  assert.match(src("components/sports-slate.tsx"), /<StaleBanner at=\{view\.nhl\.readAt\} every="30 min"/);
  assert.match(src("components/crypto-dev.tsx"), /<StaleBanner at=\{view\.rows\.map\(\(r\) => r\.githubAt\)/);
});
