// cicd5 2 and 3 (2026-12-29): a release that does not need the Mac, and the undo made ready. Pure rules; scripts/
// release.mjs reads GitHub and the site and does what they say. Both parts are off (scripts/release-switch.json).
//
// Why: a release waited a whole night because the tool that moves main runs on a Mac that slept and lost its network.
// A GitHub job may now move main, and only so:
//   - started by GitHub alone, when a CI run ends (workflow_run always runs main's own copy of the job, so no other
//     branch, fork or pull request can change what it does);
//   - only for a push to this repository's own builder/integrator, still that branch's newest commit;
//   - only forward: main must be an ancestor, and git refuses anything else (no force anywhere);
//   - only with ci-check and ci-safety green on that exact commit, and nothing else red on main (or the commit says
//     which red run it mends: a line "Mends-Red: <run id>");
//   - never a commit that changes .github/workflows: GitHub does not let a job's own token push those, and a person
//     should. The Mac's tool still releases them.
// Run twice, or beside the Mac's tool, it finds main already there and only does the checking.
import { CHECKS, checkState } from "./release-gate-lib.mjs";
import { servesBuild } from "./ship-lib.mjs";

export const RELEASE_BRANCH = "builder/integrator";
const short = (s) => String(s ?? "").slice(0, 8);

/** The switches; anything unreadable or not exactly true is off. */
export function switches(text) {
  try {
    const s = JSON.parse(String(text));
    return { autoRelease: s?.autoRelease === true, pageAlarm: s?.pageAlarm === true };
  } catch {
    return { autoRelease: false, pageAlarm: false };
  }
}

/** Run ids a commit message says it mends. */
export const mends = (message) => [...String(message ?? "").matchAll(/^Mends-Red:[ \t]*(\d{6,})[ \t]*$/gm)].map((m) => m[1]);

/**
 * Whether main may move. a: { on, repo, run (the finished CI run), tip (builder/integrator now), compare (GitHub's
 * compare of main with the commit), rows (its check runs), reds (what is red on main, null when unreadable), message }.
 * Returns { go: "move" | "check" | "stop", why }. "check": main is there already, so only the pages are checked.
 */
export function releaseDecision(a) {
  const stop = (why) => ({ go: "stop", why });
  if (!a.on) return stop("releases by GitHub are switched off (scripts/release-switch.json)");
  const r = a.run ?? {};
  if (r.path !== ".github/workflows/ci.yml") return stop("not the CI workflow");
  if (r.event !== "push" || r.head_branch !== RELEASE_BRANCH || r.head_repository?.full_name !== a.repo) return stop(`not a push to this repository's own ${RELEASE_BRANCH}`);
  if (r.status !== "completed" || r.conclusion !== "success") return stop(`CI ended ${r.conclusion ?? r.status}`);
  const sha = r.head_sha;
  if (a.tip !== sha) return stop(`${RELEASE_BRANCH} has moved on to ${short(a.tip)}`);
  for (const c of CHECKS) if (checkState(a.rows, c, sha) !== "green") return stop(`${c} is ${checkState(a.rows, c, sha)} on ${short(sha)}`);
  const c = a.compare ?? {};
  if (c.status === "identical") return { go: "check", why: `main is already ${short(sha)}` };
  if (c.status !== "ahead" || c.behind_by !== 0) return stop(`${short(sha)} does not contain main: put it on main's newest commit first`);
  // GitHub lists at most 300 files; a longer list could hide a workflow.
  if (!Array.isArray(c.files) || c.files.length >= 300) return stop("too many changed files to read: release it from the Mac");
  const wf = c.files.find((f) => [f.filename, f.previous_filename].some((n) => String(n ?? "").startsWith(".github/workflows/")));
  if (wf) return stop(`it changes ${wf.filename}, which a job may not push: release it from the Mac`);
  if (!Array.isArray(a.reds)) return stop("what is red on main could not be read");
  const mine = mends(a.message);
  const left = a.reds.filter((x) => !mine.includes(String(x.run)));
  if (left.length) return stop(`main is red (${left.map((x) => `${x.kind}, run ${x.run}: ${x.tests[0] ?? "no test named"}`).join("; ")}); a release that mends it says "Mends-Red: ${left[0].run}" on a line of its commit message`);
  return { go: "move", why: `${short(sha)} is green and contains main` };
}

/** One page's answer: "" when it is fine, else what is wrong. No connection at all is "unreachable", judged apart. */
export function pageFault({ status, body }) {
  if (status === 0) return "unreachable";
  if (status !== 200) return `HTTP ${status}`;
  if (/Something went wrong/i.test(String(body))) return "says something went wrong";
  return String(body).length < 1000 ? "is almost empty" : "";
}

/**
 * The verdict on a release from two rounds of the same pages, a minute apart. A page counts only when both rounds
 * fault it. A source being down does not count: the pages answer 200 and say so in their own words.
 * Returns { ok, broken: ["/ HTTP 500"], unsure }.
 */
export function pagesVerdict(first, second) {
  const again = new Map(second.map((p) => [p.path, pageFault(p)]));
  const both = first.map((p) => ({ path: p.path, a: pageFault(p), b: again.get(p.path) ?? "" })).filter((p) => p.a && p.b);
  // Every page unreachable from here is this runner's network as likely as the site.
  if (both.length && both.length === first.length && both.every((p) => p.b === "unreachable")) return { ok: false, unsure: true, broken: both.map((p) => `${p.path} ${p.b}`) };
  return { ok: !both.length, unsure: false, broken: both.map((p) => `${p.path} ${p.b}`) };
}

/**
 * The exact undo of a release, in the order to try it. bad: the commit; good: { sha, url } the last commit before it
 * whose deploy finished (url: its page in Vercel, from GitHub's own commit status), or null; commits: how many the
 * release holds. The database needs nothing: migrations only add (scripts/undo-schema.test.mjs).
 */
export function undoSteps({ bad, good, commits }) {
  if (!good) return [`No earlier finished deploy was found. Vercel, Deployments: Promote the newest one before ${short(bad)} that says Ready.`];
  return [
    `1. At once, building nothing: open ${good.url || "Vercel, Deployments"}, the deployment of ${short(good.sha)}, and press Promote (or Instant Rollback). The site serves it within a minute, whatever its checks say today. The database stays as it is.`,
    `2. Then take the change out, so that the next release does not bring it back: git fetch origin && git switch --detach ${bad} && git revert --no-edit ${good.sha}..${bad}, put any migration files back (git checkout ${bad} -- migrations && git commit --amend --no-edit: the database keeps them), and release the result as usual (${commits ? `${commits} commit${commits === 1 ? "" : "s"} undone` : "every commit since"}).`,
    `3. After step 1 Vercel stops putting new deploys live by itself: Promote the next good one.`,
  ];
}

/** The Health alert's item from the last release's result; null result: nothing released this way yet. */
export function releaseItems(raw) {
  if (!raw || typeof raw !== "object" || raw.ok === true || !raw.sha) return [];
  return [{ id: "release:last", group: "release", level: "red", text: `The release of ${short(raw.sha)} ${raw.what}.`, todo: (Array.isArray(raw.undo) ? raw.undo : []).join(" ") || "Open the Release run in GitHub Actions and read its last step. docs/OWNER-RUNBOOK.md, 'Undo a release'." }];
}

export { servesBuild };
