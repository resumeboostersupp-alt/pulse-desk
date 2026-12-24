// bets6 item 6: the bets jobs wait for the database's write window instead of giving up when GitHub starts them late.
//   node --test scripts/wait-db-window.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const script = new URL("./wait-db-window.sh", import.meta.url).pathname;
const waits = (iso, first, last) =>
  Number(execFileSync("bash", [script, String(first), String(last)], { env: { ...process.env, WAIT_DRY: "1", WAIT_NOW_EPOCH: String(Date.parse(iso) / 1000) } }).toString().trim());

test("inside the window: no wait", () => {
  assert.equal(waits("2026-12-19T22:02:10Z", 0, 5), 0);
  assert.equal(waits("2026-12-19T22:35:59Z", 0, 5), 0);
  assert.equal(waits("2026-12-19T22:00:00Z", 0, 5), 0);
});

test("started late (the 22:23 and 22:49 runs of 12-19): waits for the next :30 or :00", () => {
  assert.equal(waits("2026-12-19T22:23:32Z", 0, 5), 6 * 60 + 28);
  assert.equal(waits("2026-12-19T22:49:29Z", 0, 5), 10 * 60 + 31);
  assert.equal(waits("2026-12-19T22:06:00Z", 0, 5), 24 * 60);
});

test("a window that starts later in the half hour (the verdict job at minute 5)", () => {
  assert.equal(waits("2026-12-19T22:01:00Z", 5, 8), 4 * 60);
  assert.equal(waits("2026-12-19T22:09:00Z", 5, 8), 26 * 60);
  assert.equal(waits("2026-12-19T22:07:30Z", 5, 8), 0);
});

test("never waits a whole half hour", () => {
  for (let s = 0; s < 1800; s += 7) {
    const w = waits(new Date(Date.UTC(2026, 11, 19, 22, 0, 0) + s * 1000).toISOString(), 0, 5);
    assert.ok(w >= 0 && w < 1800, `${s}: ${w}`);
  }
});

// bets7: the window-gated jobs that run less than hourly (rt2's clock restarts only the half-hourly and hourly ones, so
// a late start of these lost the day) wait too, and bets7's backtest job from its first version.
const DAILY = ["learn1-ratings.yml", "signals1-grade.yml", "value1-grade.yml", "media6-features.yml", "senate-ptr.yml", "proof-digest.yml", "bets7-history.yml", "screener-grade.yml", "reconcile.yml", "si-change-grade.yml"];
for (const [file, cap] of [["bets-grade.yml", 30 + 8], ["bets5-verdicts.yml", 30 + 4], ...DAILY.map((f) => [f, 30 + 2])]) {
  test(`${file} waits for the window and its time cap covers the wait`, () => {
    const yml = readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), "utf8");
    assert.match(yml, /scripts\/wait-db-window\.sh/);
    assert.doesNotMatch(yml, /Started outside the write window; nothing asked/);
    const minutes = Number(/timeout-minutes:\s*(\d+)/.exec(yml)?.[1]);
    assert.ok(minutes >= cap, `${file}: timeout ${minutes} min, needs ${cap}`);
  });
}

test("bets7: no window-gated job that runs less than hourly still quits when it starts late", async () => {
  const { readdirSync } = await import("node:fs");
  const dir = new URL("../.github/workflows/", import.meta.url);
  for (const f of readdirSync(dir)) {
    const yml = readFileSync(new URL(f, dir), "utf8");
    // A step that starts by quitting outside the window (a loop that stops when the window closes is fine).
    if (/run: \|\n\s+if \[ \$\(\( \$\(date -u \+%M[^\n]*% 30 \)\) -ge \d+ \]; then[\s\S]{0,240}?exit 0/.test(yml)) {
      const crons = [...yml.matchAll(/cron: "([^"]+)"/g)].map((m) => m[1]);
      const halfHourly = crons.some((c) => /^\d+,\d+ \* \* \* \*$/.test(c));
      assert.ok(halfHourly, `${f} quits outside the window but is not restarted by the clock (crons ${crons.join(", ")})`);
    }
  }
});
