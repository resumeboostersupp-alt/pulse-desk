// cicd2 round 2 (owner 2026-12-21: "Do another ci/cd audit round after this one"; "We must ensure no staleness"): the
// failures round 1's guards let through when each was planted on purpose (research/cicd2/audit.md).
//   node --test scripts/cicd2r2-guards.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { lostExitCodes, runBlocks, stepAt } from "./workflow-silent.mjs";

const DIR = new URL("../.github/workflows/", import.meta.url);
const files = readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f)).sort();
const read = (f) => readFileSync(new URL(f, DIR), "utf8");
const timed = files.filter((f) => /^\s*-\s*cron:/m.test(read(f)));
const step = (body) => `jobs:\n  a:\n    steps:\n      - name: S\n        run: |\n${body.split("\n").map((l) => `          ${l}`).join("\n")}\n`;
const kinds = (body) => lostExitCodes(step(body)).map((x) => x.kind);

test("the detector sees an exit code hidden by a pipe, by || true and by set +e, and not a kept one", () => {
  assert.deepEqual(kinds("node scripts/x.mjs a | tee out.log"), ["pipe without pipefail"]);
  assert.deepEqual(kinds("node scripts/x.mjs \\\n  --long | tee out.log"), ["pipe without pipefail"]);
  assert.deepEqual(kinds("python3 judge.py | tail -5"), ["pipe without pipefail"]);
  assert.deepEqual(kinds("node scripts/x.mjs a || true"), ["exit code ignored"]);
  assert.deepEqual(kinds("set +e\nnode scripts/x.mjs"), ["set +e"]);
  assert.deepEqual(kinds("set -o pipefail\nnode scripts/x.mjs a | tee out.log"), []);
  assert.deepEqual(kinds("set -euo pipefail\nnode scripts/x.mjs a | tee out.log"), []);
  assert.deepEqual(kinds('node scripts/x.mjs "a|b" || exit 1\nnode scripts/y.mjs\necho hi | tee x\njq . a.json || true'), []);
});

test("no workflow step throws away the exit code of the program that does its work", () => {
  const found = files.flatMap((f) => lostExitCodes(read(f)).map((x) => `${f}:${x.line} ${x.kind} (${stepAt(read(f), x.line)}): add set -o pipefail, or let the step fail`));
  assert.deepEqual(found, []);
});

/**
 * Timed jobs whose site call may answer HTTP 200 with ok:false on a green run, each with its reason. Every other timed
 * job that calls /api/jobs reads `.ok` in the same step and fails (or, for a stated hold, warns) when it is not true.
 */
export const OK_NOT_JUDGED = {
  "alerts-send.yml": "the route answers ok:false only with HTTP 409 (outside the window)",
  "backup.yml": "reads pages, not a job: the table list and each page's HTTP code are judged, and drill 3 of the month restores the file",
  "bets-grade.yml": "ok:false is an exchange's refusal, which holds that exchange until the next window by design",
  "bets5-verdicts.yml": "the route answers ok:false only with HTTP 409",
  "bets7-history.yml": "the route answers ok:false only with HTTP 409",
  "collect.yml": "the lanes' and the tail's HTTP codes are judged; a skipped or failed step is kept with the run and judged by db-health and /api/health",
  "learn1-ratings.yml": "only the survivorship check, started by hand: it stops on its own done flag (the timed ratings step does read ok)",
  "learn2-laggards.yml": "ok:false on the first of a month before any session is stored; the list is due once a month and the note says why",
  "market-refresh.yml": "a cache warm-up that writes nothing; ran:false is a closed market",
  "marketstack.yml": "ok is read from the note's words, and \"0 failed\" in a pass that worked answers false; a pause is the plan's own limit",
  "media6-features.yml": "the route answers ok:false only with HTTP 409",
  "macro.yml": "the store route answers a snapshot it refuses with HTTP 4xx, which fails the run",
  "nfl-season.yml": "the store route answers a snapshot it refuses with HTTP 4xx, which fails the run",
  "proof-digest.yml": "a digest that is not written shows as late on /api/health",
  "screener-grade.yml": "the route answers ok:false only with HTTP 409",
  "senate-ptr.yml": "ok:false is the Senate site's refusal, held until a person clears it; Data status shows the hold",
  "si-change-grade.yml": "a stated hold (sig5): any answer but ok:true warns and never fails the run; the record is read by mode=sig4-si-change and its grades are written once",
  "signals1-grade.yml": "the route answers ok:false only with HTTP 409",
  "smalldeals-backfill.yml": "ok:false is the SEC's refusal, held by design; the summary says so",
  "smalldeals-newsrooms.yml": "a company site's refusal is held by design; the note counts them",
  "value1-grade.yml": "the route answers ok:false only with HTTP 409",
};

const JOB_CALL = /\/api\/jobs\b/;
const judgesOk = (body) => /jq -r '\.ok' \S+\)" (?:!= "true"|= "false") \]/.test(body) && /::error::/.test(body);
const unjudgedOk = (text) => runBlocks(text).filter((b) => JOB_CALL.test(b.lines.join("\n")) && !judgesOk(b.lines.join("\n"))).map((b) => b.start);

test("a timed job that asks the site to do work reads the answer's ok, or says here why not", () => {
  assert.equal(unjudgedOk(step('code=$(curl "https://x/api/jobs?mode=a")\ntest "$code" = "200"')).length, 1);
  assert.equal(unjudgedOk(step('code=$(curl "https://x/api/jobs?mode=a")\nif [ "$(jq -r \'.ok\' o.json)" != "true" ]; then echo "::error::no"; exit 1; fi')).length, 0);
  const offenders = timed.filter((f) => unjudgedOk(read(f)).length && !OK_NOT_JUDGED[f]);
  assert.deepEqual(offenders, [], "read .ok and fail, or add the workflow to OK_NOT_JUDGED with the reason");
  for (const f of Object.keys(OK_NOT_JUDGED)) assert.ok(files.includes(f) && unjudgedOk(read(f)).length, `${f} is listed but no longer needs it: remove it`);
});

test("the ratings step, the every-stock pass and the Screener's build each read ok", () => {
  assert.match(read("learn1-ratings.yml"), /"\$\(jq -r '\.ok' run\.json\)" = "false" \]; then echo "::error::\$mode wrote nothing/);
  assert.equal(unjudgedOk(read("universe.yml")).length, 0);
});

test("a saved copy that was not stored fails its run (both snapshot jobs only warned)", () => {
  for (const f of ["under-10-snapshot.yml", "explosive-snapshot.yml"]) assert.match(read(f), /!= "true" \]; then echo "::error::[^\n]*not stored[^\n]*exit 1; fi/, f);
});

/** Timed jobs that call the site's job or collector routes and do not wait for the write window, each with its reason. */
export const NO_WAIT = {
  "backup.yml": "reads only",
  "collect.yml": "the site's own tick window refuses a late start (409) and the next Watch, or the clock, does the work",
  "db-health.yml": "a read-only audit",
  "filings-features.yml": "scripts/filings-features.mjs waits for the window itself",
  "market-refresh.yml": "writes nothing to the database",
  "marketstack.yml": "writes only its own tables, outside the window by the owner's rule stated in the file",
  "universe.yml": "waiting would push a second pass past the window's end; the clock starts it within 6 minutes and its lease allows one pass at a time",
};
// Read from the commands, not the comments: a file that only mentions the script does not wait.
const waits = (text) => runBlocks(text).some((b) => /scripts\/wait-db-window\.sh|"\$code" = "409" \]; then sleep/.test(b.lines.join("\n")));

test("a timed job that writes through the site waits for the database window, or says here why not", () => {
  const callers = timed.filter((f) => runBlocks(read(f)).some((b) => /\/api\/(?:jobs|collect)\b/.test(b.lines.join("\n"))) || /filings-features\.mjs/.test(read(f)));
  assert.ok(callers.length > 15, `found ${callers.length}`);
  assert.deepEqual(callers.filter((f) => !waits(read(f)) && !NO_WAIT[f]), []);
  for (const f of Object.keys(NO_WAIT)) assert.ok(callers.includes(f) && !waits(read(f)), `${f} is listed but no longer needs it: remove it`);
});

test("every uploaded artifact says how long it is kept, 90 days at most", () => {
  const bad = [];
  for (const f of files) {
    for (const part of read(f).split(/uses: actions\/upload-artifact@/).slice(1)) {
      const days = Number(/^\s+retention-days:\s*(\d+)/m.exec(part.split(/\n\s*- /)[0])?.[1]);
      if (!(days >= 1 && days <= 90)) bad.push(f);
    }
  }
  assert.deepEqual(bad, []);
});

/** Every repository secret a workflow may name. Not set on 2026-12-21: read as empty, so its step does nothing (stated). */
export const SECRETS = {
  CRON_SECRET: "set",
  BACKUP_PASSPHRASE: "set",
  DATABASE_URL: "not set: backfill-store.yml is started by hand only and stops without it",
  VERCEL_TOKEN: "not set: the deploy guard's rollback (owner decision)",
  VERCEL_ORG_ID: "not set: same",
  VERCEL_PROJECT_ID: "not set: same",
  SMOKE_FAMILY_COOKIE: "not set: the Live check's signed-in page loads (owner decision)",
};

test("a workflow names only secrets on the list (a misspelt or unset one reads as an empty string)", () => {
  const named = new Set(files.flatMap((f) => [...read(f).split("\n").filter((l) => !/^\s*#/.test(l)).join("\n").matchAll(/\bsecrets\.([A-Za-z_]\w*)/g)].map((m) => m[1])));
  assert.deepEqual([...named].filter((n) => !SECRETS[n]), [], "set the secret (an owner decision), then add its name to SECRETS");
  assert.deepEqual(Object.keys(SECRETS).filter((n) => !named.has(n)), [], "no workflow names it any more: remove it");
});

test("the run list the missed-run alarm reads is stored by its own job, not after the lanes", () => {
  const yml = read("collect.yml");
  const at = yml.indexOf("\n  run-list:");
  assert.ok(at > 0);
  assert.match(yml.slice(at), /jobs\?actions=store/);
  assert.doesNotMatch(yml.slice(0, at), /jobs\?actions=store/);
  assert.doesNotMatch(yml.slice(at), /^\s+needs:/m);
});

test("the typecheck states its memory limit", () => {
  assert.match(read("ci.yml"), /- run: npm run typecheck\n\s+env:\n\s+NODE_OPTIONS: --max-old-space-size=6144/);
});
