// The nightly reconciliation's issues (pipeline4): one issue per kind newly apart, none for a kind already open.
//   node --test scripts/reconcile-issues.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bodyOf, newKinds, titleOf } from "./reconcile-issues.mjs";

const view = {
  at: "2026-12-19T06:33:00.000Z",
  day: "2026-12-18",
  notes: [],
  kinds: [
    { kind: "close", label: "A stock's close, store against store", tolerance: "within 0.5%", compared: 3, apart: 0, top: [] },
    { kind: "index-day-change", label: "An index's day change: the board against the overnight backdrop", tolerance: "within 0.3 points", compared: 1, apart: 1, top: [{ subject: "^HSI", day: "2026-12-18", spread: 0.0038, copies: [{ where: "board", value: 0.0061 }, { where: "overnight backdrop", value: 0.0023 }] }] },
    { kind: "close-second-source", label: "A stock's close against Marketstack's end-of-day bar (a second source)", tolerance: "within 1%", compared: 2, apart: 1, top: [{ subject: "BRK-B", day: "2026-12-18", spread: 0.0196, copies: [{ where: "Yahoo (day's closes)", value: 500 }, { where: "Marketstack", value: 510 }] }] },
  ],
};

test("only kinds apart with no open issue get one", () => {
  assert.deepEqual(newKinds(view, []).map((k) => k.kind), ["index-day-change", "close-second-source"]);
  assert.deepEqual(newKinds(view, [titleOf(view.kinds[1])]).map((k) => k.kind), ["close-second-source"]);
  assert.deepEqual(newKinds({ kinds: [] }, []), []);
});

test("the body names every copy, in points for changes and as a share for closes", () => {
  const b = bodyOf(view, view.kinds[1], "https://example.invalid/run/1");
  assert.match(b, /\| \^HSI \| 0\.38 pts \| board 0\.61%; overnight backdrop 0\.23% \|/);
  assert.match(b, /Run: https:\/\/example\.invalid\/run\/1/);
  assert.match(bodyOf(view, view.kinds[2]), /\| BRK-B \| 1\.96% \| Yahoo \(day's closes\) 500; Marketstack 510 \|/);
});

test("the workflow reads the site's store-only route with the cron secret, inside the write window, and commits nothing", () => {
  const wf = readFileSync(new URL("../.github/workflows/reconcile.yml", import.meta.url), "utf8");
  assert.match(wf, /\/api\/collect\?only=reconcile/);
  assert.match(wf, /Authorization: Bearer \$CRON_SECRET/);
  const cron = /cron: "(\d+) /.exec(wf);
  assert.ok(cron && ((+cron[1] >= 0 && +cron[1] <= 9) || (+cron[1] >= 30 && +cron[1] <= 39)), "minute inside :00-:09 or :30-:39");
  assert.doesNotMatch(wf, /git (commit|push)/);
  assert.match(wf, /contents: read/);
});
