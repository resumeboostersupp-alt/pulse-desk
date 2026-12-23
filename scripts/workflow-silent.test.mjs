// cicd1 (owner 2026-12-21: "audit our Cicd pipelines and implement any fixes"): no workflow step may pass without doing
// its work unless this list says why. The shapes (scripts/workflow-silent.mjs): `continue-on-error: true`; a curl whose
// failure is thrown away (`|| true`, `|| :`, `|| echo ...` with no answer kept); an HTTP status captured into a variable
// and never judged. On 2026-12-21 every data save already judged its answer; this keeps it so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { silentShapes, uncheckedCodes, curlOrTrue, continueOnError } from "./workflow-silent.mjs";

const DIR = new URL("../.github/workflows/", import.meta.url);

/** Each allowed shape, by file, "kind: step name", with the reason the step may pass without its work. */
export const ALLOWED = {
  "collect.yml": {
    "continue-on-error: Store the GitHub jobs' recent runs for Data status": "the run list is a report; a stale list raises failed:list-old after 3 hours",
    "curl failure ignored: Store the GitHub jobs' recent runs for Data status": "same step; outside the database window the site answers 409 and the next Watch stores it",
    "curl failure ignored: Keep the record of which data sources are answering current": "a warm-up; Sources (sources.yml) judges the same answer daily",
    "curl failure ignored: Nudge the collector inside its tick window": "the lanes after it are judged by the last step (200 or 409, else the run fails)",
    "curl failure ignored: Run the collector, since the site is not healthy": "the next step asks /api/health again and fails the run when it is still not 200",
  },
  "live-check.yml": {
    "continue-on-error: The last finished run's report (for the completeness trend; none is fine)": "an input for the trend; the first run has none",
    "continue-on-error: Warm the slow routes (judges nothing)": "a warm-up; the next step judges every page",
    "continue-on-error: Key-page screenshots and the quiet view (judges nothing)": "photos for the integrator (weak1); the quiet-view check is a ::warning:: until a few runs are clean, the step before judges every page",
    "continue-on-error: Quiet view of every page (judges nothing)": "weak2: a quiet load of every page, ::warning:: lines until a few runs are clean; the smoke step before judges every page",
    "continue-on-error: Deploy guard, before the check (puts this deploy live when an earlier rollback paused production)": "the guard needs Vercel keys the repository does not hold (owner decision); the check's own verdict stands",
    "continue-on-error: Deploy guard, judge the new build": "same: the guard is advisory until the Vercel keys exist",
    "continue-on-error: Deploy guard, load the newly broken pages again": "same",
    "continue-on-error: Deploy guard, roll back when the second load agrees": "same",
  },
  "market-refresh.yml": {
    "curl failure ignored: Ask the fast lane's shared board copies once": "a cache warm-up; the refresh's own call before it is judged",
  },
  "revgrowth-history.yml": {
    "curl failure ignored: Run the step until it is scored (a refusal by the SEC stops the job)": "a hand-run study's polling loop; the loop fails the job when the stage never reaches scored",
  },
};

test("the detectors see each silent shape, and not a judged one", () => {
  const bad = `jobs:\n  a:\n    steps:\n      - name: Save\n        run: |\n          code=$(curl -sS -o o.json -w "%{http_code}" https://x/api || echo 000)\n          echo "HTTP $code"\n      - name: Ping\n        run: curl -sS https://x/ping || true\n      - name: Soft\n        continue-on-error: true\n        run: echo hi\n`;
  assert.deepEqual(uncheckedCodes(bad), [6]);
  assert.deepEqual(curlOrTrue(bad), [9]);
  assert.deepEqual(continueOnError(bad), [11]);
  const good = `jobs:\n  a:\n    steps:\n      - name: Save\n        run: |\n          code=$(curl -sS -o o.json -w "%{http_code}" \\\n            https://x/api || echo 000)\n          echo "HTTP $code"\n          test "$code" = "200"\n      - name: Kept\n        run: |\n          c=$(curl -sS -w "%{http_code}" https://x || echo 000); echo "lane $c" >> lanes.txt\n`;
  assert.deepEqual(silentShapes(good), []);
});

test("no workflow step passes without doing its work unless ALLOWED gives the reason", () => {
  const found = {};
  for (const f of readdirSync(DIR).filter((x) => /\.ya?ml$/.test(x)).sort()) {
    const shapes = silentShapes(readFileSync(new URL(f, DIR), "utf8"));
    for (const s of shapes) {
      assert.ok(ALLOWED[f]?.[s], `${f}: "${s}". Judge the answer (test "$code" = "200", or fail the step), or add it to ALLOWED in scripts/workflow-silent.test.mjs with the reason it may pass silently.`);
      (found[f] ??= new Set()).add(s);
    }
  }
  // Every allowance is still needed (a fixed step leaves the list).
  for (const [f, list] of Object.entries(ALLOWED)) for (const s of Object.keys(list)) assert.ok(found[f]?.has(s), `ALLOWED lists ${f}: "${s}", which is no longer there: remove it`);
});
