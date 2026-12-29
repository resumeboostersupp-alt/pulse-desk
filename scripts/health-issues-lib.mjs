// The health alert's GitHub issues (ops1, 2026-12-19; owner: alerts must reach the owner without a Claude session).
// One issue per red key: opened (and assigned to the repository owner, so GitHub emails them) the first run the key
// is red and not acknowledged; its body is rewritten while it stays red (an edit sends no email); closed with a
// comment once the key has not been red for CLOSE_AFTER_HOURS (so a key that flaps does not open and close every two
// hours); reopened, not duplicated, when the same key goes red again within REOPEN_WITHIN_DAYS of closing.
// Pure: the caller (scripts/health-issues.mjs) reads the issues and carries out the plan. Tested in
// health-issues-lib.test.mjs.

export const LABEL = "health-alert";
export const CLOSE_AFTER_HOURS = 6;
export const REOPEN_WITHIN_DAYS = 14;
/** cicd5: keys whose every new run is news: an open issue gets a comment (an e-mail) when its text names another run.
 * CI's issue stood open through several reds in December, and an edit of an open issue tells nobody. */
export const TELL_EACH_RUN = new Set(["actions:failed:ci"]);
const runsIn = (text) => [...String(text ?? "").matchAll(/\/actions\/runs\/(\d+)/g)].map((m) => m[1]);
const MARK = (id) => `<!-- health-key: ${id} -->`;
const SEEN = /<!-- last-red: ([0-9TZ:.-]+) -->/;

/** The key an issue tracks, from its body's marker; null for an issue this job did not open. */
export function keyOf(issue) {
  const m = /<!-- health-key: ([^ ]+) -->/.exec(issue?.body ?? "");
  return m ? m[1] : null;
}

/** When the issue last saw its key red (written into the body by this job), as ms; null when unknown. */
export function lastRedOf(issue) {
  const m = SEEN.exec(issue?.body ?? "");
  const t = m ? Date.parse(m[1]) : NaN;
  return Number.isFinite(t) ? t : null;
}

export const titleOf = (row) => `Site health: ${row.id} is red`;

/** The issue's body in plain words: what is wrong, since when, what to do, and how it closes. */
export function bodyOf(row, nowIso, runUrl) {
  const since = row.since ? `Red since ${row.since.slice(0, 16).replace("T", " ")} UTC` : "Red as of this check";
  return [
    MARK(row.id),
    `<!-- last-red: ${nowIso} -->`,
    `**What is wrong:** ${row.text || row.id}`,
    "",
    `**What to do:** ${row.todo}`,
    "",
    `${since}; last seen red ${nowIso.slice(0, 16).replace("T", " ")} UTC${runUrl ? ` ([the check's run](${runUrl}))` : ""}.`,
    "",
    `This issue is kept by the Health alert job (.github/workflows/health-alert.yml). It is updated while the problem lasts and closed by itself once the item has not been red for ${CLOSE_AFTER_HOURS} hours. If the problem waits on your decision, add the key \`${row.id}\` to scripts/health-alert-ack.json with a reason and an expiry day. What every alert means: docs/OWNER-RUNBOOK.md.`,
  ].join("\n");
}

/**
 * The plan for one run. failing: the verdict's failing rows (red, not acknowledged). issues: this job's issues
 * (label LABEL), open and recently closed, as the API lists them ({ number, state, body, closed_at }).
 * Returns actions: { op: "open", row } | { op: "update", number, row, tell } (tell: also comment, TELL_EACH_RUN) | { op: "reopen", number, row } |
 * { op: "close", number, id }.
 */
export function issuePlan(failing, issues, nowMs, runUrl = "") {
  const nowIso = new Date(nowMs).toISOString();
  const byKey = new Map();
  for (const i of issues) {
    const k = keyOf(i);
    if (!k) continue;
    const prev = byKey.get(k);
    // Prefer the open one, else the newest closed one.
    if (!prev || (i.state === "open" && prev.state !== "open") || (i.state === prev.state && i.number > prev.number)) byKey.set(k, i);
  }
  const red = new Set(failing.map((r) => r.id));
  const plan = [];
  for (const row of failing) {
    const i = byKey.get(row.id);
    const body = bodyOf(row, nowIso, runUrl);
    if (i?.state === "open") plan.push({ op: "update", number: i.number, row, body, tell: TELL_EACH_RUN.has(row.id) && runsIn(row.text).some((r) => !runsIn(i.body).includes(r)) });
    else if (i && i.closed_at && nowMs - Date.parse(i.closed_at) < REOPEN_WITHIN_DAYS * 86_400_000) plan.push({ op: "reopen", number: i.number, row, body });
    else plan.push({ op: "open", row, title: titleOf(row), body });
  }
  for (const [k, i] of byKey) {
    if (i.state !== "open" || red.has(k)) continue;
    const last = lastRedOf(i);
    if (last == null || nowMs - last >= CLOSE_AFTER_HOURS * 3_600_000) plan.push({ op: "close", number: i.number, id: k });
  }
  return plan;
}
