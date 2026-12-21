// A job that calls the site fails when the site does not answer 200 or 409 (cicd2 2, CI/CD audit 2 item 4,
// 2026-12-20). Before, seven daily graders and recorders ran `curl ... || echo 000`, printed the code and ended green
// on HTTP 500 or no answer at all, so a grading job could be broken for weeks with every run green. 409 is the site's
// "outside the database window / another pass holds it" answer, which is not a failure.
//   node --test scripts/site-answers.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../.github/workflows/", import.meta.url);
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
const read = (f) => readFileSync(new URL(f, dir), "utf8");

/** Calls that are judged elsewhere on purpose, with the reason. Key: "file:what the call asks for". */
const JUDGED_ELSEWHERE = {
  "collect.yml:/api/jobs?mode=collector-tail": "its code goes into lanes.txt, which the run's last step judges with the five lanes (200 or 409, else the run fails)",
  "collect.yml:/api/tick?then=lanes": "a best-effort nudge before the lanes; the lanes' own answers fail the run",
  "collect.yml:/api/sources?quiet=1": "a best-effort record of the sources; sources.yml is the source watch and fails on a bad answer",
  "collect.yml:/api/health": "the answer is a reading (503 means unhealthy and starts the fallback collector); the second ask fails the run",
  "collect.yml:/api/collect": "the fallback collector; the health ask after it fails the run when the site is still not healthy",
  "collect.yml:/api/jobs?actions=store": "continue-on-error by design: Data status's run list must never fail the Watch",
  "market-refresh.yml:/api/quotes?board=$b": "best-effort warm reads of the public board copies; the warm call before them fails the run",
  "revgrowth-history.yml:/api/jobs?revgrowth=run": "hand-run study: the loop reads the stage and fails the run unless it reached scored or ready",
  "revgrowth-history.yml:/api/jobs?revgrowth=status": "hand-run study: the loop reads the stage and fails the run unless it reached scored or ready",
  "health-alert.yml:/api/health": "scripts/health-alert.mjs judges the code it is handed (jobs1 owns this workflow)",
  "health-daily.yml:/api/health/daily": "the python judge fails on anything but 200 or 503 with a stored result",
  "sources.yml:/api/sources": "the python judge fails on anything but 200 or 503 with a verdict",
};

const SITE = /pulse-desk-kappa-two\.vercel\.app|\$SITE\b|\$\{SITE\}|\$url\b|\$base\b/;

/** Every curl to the site: the file, its line, what it asks for, and the run block it sits in. */
export function siteCalls(file, text) {
  const lines = text.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/\bcurl\b/.test(lines[i]) || /^\s*#/.test(lines[i])) continue;
    let end = i;
    while (/\\\s*$/.test(lines[end]) && end + 1 < lines.length) end++;
    const call = lines.slice(i, end + 1).join(" ");
    if (!SITE.test(call)) continue;
    const ask = (/(?:vercel\.app|\$SITE|\$\{SITE\})(\/api\/[^"'\s$]*(?:\$\w+)?[^"'\s]*)/.exec(call)?.[1] ?? "?").replace(/[&?](force|part)=.*$/, "");
    let stop = end + 1;
    while (stop < lines.length && !/^      - /.test(lines[stop])) stop++;
    out.push({ file, line: i + 1, ask, call, after: lines.slice(end + 1, stop).join("\n") });
  }
  return out;
}

/** Whether the step judges the code it captured: a failure path for anything but 200 (or 200 and 409). */
export function judged({ call, after }) {
  const v = /(\w+)=\$\(curl\b/.exec(call)?.[1];
  if (!v) return /\bcurl\b[^|]*\s(-f(sS)?|-sS --fail|--fail)\b/.test(call) && !/\|\|\s*true/.test(call);
  const ref = `"\\$${v}"`;
  return [
    new RegExp(`case ${ref} in 200(\\|409)?\\)`),
    new RegExp(`\\[ ${ref} != "200" \\]`),
    new RegExp(`test ${ref} = "200"`),
    new RegExp(`echo "\\$lane \\$${v}" \\| tee -a lanes\\.txt`),
  ].some((re) => re.test(after) || re.test(call));
}

test("the detector finds a call and tells a judged code from an unjudged one", () => {
  const bad = siteCalls("x.yml", '      - run: |\n          code=$(curl -sS -o r.json -w "%{http_code}" "https://pulse-desk-kappa-two.vercel.app/api/jobs?mode=a" || echo 000)\n          echo "HTTP $code"\n');
  assert.equal(bad.length, 1);
  assert.equal(bad[0].ask, "/api/jobs?mode=a");
  assert.equal(judged(bad[0]), false);
  const good = siteCalls("x.yml", '      - run: |\n          code=$(curl -sS \\\n            "https://pulse-desk-kappa-two.vercel.app/api/jobs?mode=a" || echo 000)\n          case "$code" in 200|409) ;; *) exit 1 ;; esac\n');
  assert.equal(judged(good[0]), true);
  assert.equal(judged(siteCalls("x.yml", '        run: curl -fsS "$SITE/api/jobs?mode=b"\n')[0]), true);
  assert.equal(judged(siteCalls("x.yml", '        run: curl -sS "$SITE/api/jobs?mode=b" || true\n')[0]), false);
  // cicd2 round 2: backup.yml's address sits in $base, which this did not see.
  assert.equal(judged(siteCalls("x.yml", '          curl -sS "$base?backup=list" -o list.json\n')[0]), false);
});

test("every call to the site fails its run on an answer other than 200 or 409, or is judged elsewhere for a stated reason", () => {
  const all = files.flatMap((f) => siteCalls(f, read(f)));
  assert.ok(all.length > 30, `found ${all.length} site calls`);
  const unjudged = all.filter((c) => !judged(c) && !JUDGED_ELSEWHERE[`${c.file}:${c.ask}`]).map((c) => `${c.file}:${c.line} ${c.ask}`);
  assert.deepEqual(unjudged, []);
});

test("every reason in the list is still needed", () => {
  const all = files.flatMap((f) => siteCalls(f, read(f)));
  for (const key of Object.keys(JUDGED_ELSEWHERE)) {
    assert.ok(all.some((c) => `${c.file}:${c.ask}` === key && !judged(c)), `${key} is listed but no longer needs it`);
  }
});

test("no job that writes in the database window ends green outside it without waiting (scripts/wait-db-window.sh)", () => {
  const silent = /% 30 \)\) -ge \d+ \]; then echo "[^"]*"(?:; echo "[^"]*" >> "\$GITHUB_STEP_SUMMARY")?; exit 0; fi/;
  const offenders = [];
  for (const f of files) {
    const text = read(f);
    for (const [i, line] of text.split("\n").entries()) {
      // A window test inside a loop that already made calls (stop when the window closes) is fine; one before any call is not.
      if (silent.test(line) && !/\$\(\(i-1\)\)/.test(line)) offenders.push(`${f}:${i + 1}`);
    }
  }
  assert.deepEqual(offenders, []);
});
