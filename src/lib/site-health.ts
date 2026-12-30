// The site's health in one list (watch stage B, owner 2026-12-13: "Yes, queue both"): every item /api/health answers
// with, as green, amber or red, each with what to do in plain words. Read by the header's Health pill and by the
// health alert (scripts/health-alert.mjs, .github/workflows/health-alert.yml, every two hours), which fails, so GitHub
// emails the repository's owner, when any item is red and not an acknowledged owner decision; amber is reported only.
// Pure: tested in site-health.test.ts.

export type HealthLevel = "green" | "amber" | "red";
export type HealthGroup = "site" | "jobs" | "bets" | "quality" | "live-check" | "daily" | "sources" | "database" | "slo";
export type HealthItem = { id: string; group: HealthGroup; level: HealthLevel; text: string; todo: string };

/** An item amber this long is listed apart as a lasting backlog (it never fails the alert). */
export const AMBER_LIMIT_HOURS = 24;

const TODO: Record<string, string> = {
  collector: "The collector has stopped: look at the Watch workflow's last runs in GitHub Actions and the deployment on Vercel.",
  steps: "A collector step failed: the step and its error are on Track record › Collector.",
  "standing-refusals": "A source refused the site: Sources › Data status names it; leave it unless the owner clears it.",
  prices: "Prices have stopped arriving: look at the Watch workflow's last runs and the collector's price step.",
  scan: "The stock sessions are behind: look at the collector's scan step on Track record › Collector.",
  ranking: "The monthly ranking was not rebuilt: look at the collector's ranking step.",
  bets: "An exchange's list is not being read: look at the bets lane in the Watch workflow's last run.",
  database: "The database did not answer: look at the database's status and the Vercel deployment.",
  unreachable: "The site did not answer: open it; if it does not load, look at the Vercel deployment.",
};
const GROUP_TODO: Record<HealthGroup, string> = {
  site: "Sources › Data status and the Watch workflow's last run say more.",
  jobs: "A scheduled job has missed its run: open its workflow in GitHub Actions and read the last run's log.",
  bets: "See the exchange's tab, Record and proof sub-tab, for its status.",
  quality: "A data-quality cross-check found something: Sources › Data status lists it; usually a source is lagging.",
  "live-check": "Open the Live check workflow's last run: its report names each failing page; fix it, or add it to scripts/smoke-allowlist.json with a reason and an expiry day.",
  daily: "A red item of the daily health check: the Daily health workflow's last run lists it with the rest; fix it, or, when it waits on an owner decision, acknowledge it in scripts/health-alert-ack.json with the reason and an expiry day.",
  sources: "An alarm of the source watch (Sources › Data status): a source refusing or not answering for a day, or a reader that stopped itself. When it waits on an owner decision, acknowledge it in scripts/health-alert-ack.json with the reason and an expiry day.",
  database: "A problem the Database health workflow found: its last run's log names the steps or tables.",
  slo: "A service level is burning its 30-day error budget fast (src/lib/slo.ts): Sources › Data status shows which; the live check's recent runs (load, errors) or the tabs' freshness (fresh) say why.",
};

/** Groups whose items may be acknowledged (an owner decision pending). The site's own checks and the live check never. */
export const ACKABLE_GROUPS: ReadonlySet<HealthGroup> = new Set(["jobs", "bets", "quality", "daily", "sources", "database"]);

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const arr = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.map(obj).filter((v): v is Record<string, unknown> => v !== null) : []);
const text = (x: unknown): string => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, 400) : "");
const asLevel = (x: unknown): HealthLevel | null => (x === "green" || x === "amber" || x === "red" ? x : null);

/**
 * Every item of an /api/health answer (the body is kept on a 503). No body at all is one red item. The yes-or-no
 * checks are red when not ok; the scheduled jobs' ages and the data-quality findings amber at worst; an exchange's
 * finding red when "broken" and amber when "watch"; the live check as it says (liveCheck block, live-check.ts).
 */
export function healthItems(body: unknown, httpStatus: number | null = null): HealthItem[] {
  const b = obj(body);
  if (!b || !Array.isArray(b.checks)) {
    return [{ id: "unreachable", group: "site", level: "red", text: `The site's health check gave no readable answer${httpStatus ? ` (HTTP ${httpStatus})` : ""}.`, todo: TODO.unreachable }];
  }
  const out: HealthItem[] = [];
  for (const c of arr(b.checks)) {
    const id = text(c.id) || "check";
    const base = id.startsWith("bets") ? "bets" : id;
    out.push({ id: `check:${id}`, group: "site", level: c.ok === false ? "red" : "green", text: text(c.text), todo: TODO[base] ?? GROUP_TODO.site });
  }
  for (const c of arr(obj(b.daily)?.checks)) {
    const level = asLevel(c.level) ?? (c.ok === false ? "amber" : "green");
    out.push({ id: `job:${text(c.id)}`, group: "jobs", level: level === "red" ? "amber" : level, text: text(c.text), todo: GROUP_TODO.jobs });
  }
  for (const f of arr(obj(b.bets)?.findings)) {
    const level: HealthLevel = f.level === "broken" ? "red" : f.level === "watch" ? "amber" : "green";
    out.push({ id: `bets:${text(f.id)}`, group: "bets", level, text: text(f.text), todo: GROUP_TODO.bets });
  }
  for (const f of arr(obj(b.quality)?.findings)) {
    const level = asLevel(f.level) ?? "amber";
    out.push({ id: `quality:${text(f.id)}`, group: "quality", level: level === "red" ? "amber" : level, text: text(f.text), todo: GROUP_TODO.quality });
  }
  // The weekly digest's age (proof-digest.ts digestHealth): a scheduled job, so ackable; content-free by construction.
  const digest = obj(b.proofDigest);
  if (digest) out.push({ id: "job:proof-digest", group: "jobs", level: asLevel(digest.level) ?? "amber", text: text(digest.text), todo: "The weekly digest job (proof-digest.yml) has not written a digest: open its last run in GitHub Actions; /api/jobs?mode=proof-digest&force=1 inside the write window writes the missing week." });
  // rt2: each tab source behind its cadence while its market is open (tab-freshness.ts lateSources): amber reported,
  // red raises one GitHub issue per source. Ackable (group jobs) for a source that waits on an owner decision.
  for (const l of arr(obj(b.tabFreshness)?.lateSources)) {
    const tabs = Array.isArray(l.tabs) ? (l.tabs as unknown[]).map((x) => text(x)).filter(Boolean) : [];
    out.push({ id: `fresh:${text(l.id)}`, group: "jobs", level: asLevel(l.level) ?? "amber", text: `${text(l.text)} Shown on: ${tabs.join(", ")}.`, todo: "A tab's figure is behind its usual refresh while its market is open. Health > Jobs and the Clock workflow's last run say whether the collector ran; Sources > Data status names a source that refused. If it waits on an owner decision, acknowledge it in scripts/health-alert-ack.json with a reason and an expiry day." });
  }
  // fresh1 (owner 2026-12-21: "We must ensure no staleness"): the staleness alarm, each figure more than two of its own
  // cadences late (tab-freshness.ts staleAlarms). Red, so it raises one GitHub issue per source before the tab itself
  // turns red (left out once the late source is red itself, which already raised one); acknowledged like a late source when it waits on an owner decision.
  const redLate = new Set(arr(obj(b.tabFreshness)?.lateSources).filter((l) => l.level === "red").map((l) => text(l.id)));
  for (const a of arr(obj(b.tabFreshness)?.alarms).filter((a) => !redLate.has(text(a.id)))) {
    const tabs = Array.isArray(a.tabs) ? (a.tabs as unknown[]).map((x) => text(x)).filter(Boolean) : [];
    out.push({ id: `stale:${text(a.id)}`, group: "jobs", level: "red", text: `${text(a.text)} Shown on: ${tabs.join(", ")}.`, todo: "A figure has missed two of its own refreshes while its market is open. Health > Jobs and the Clock workflow's last run say whether the collector ran; Sources > Data status names a source that refused. If it waits on an owner decision, acknowledge it in scripts/health-alert-ack.json with a reason and an expiry day." });
  }
  // The clock (rt2, rt-clock-health.ts): red when neither chain has reported for over an hour.
  const clock = obj(b.clock);
  if (clock) out.push({ id: "job:clock", group: "jobs", level: asLevel(clock.level) ?? "amber", text: text(clock.text), todo: "The Clock workflow (rt-clock.yml) keeps the collector and the half-hourly jobs on time: open it in GitHub Actions and run it by hand with no chain (it starts whichever chain is missing); if it is disabled, press Enable workflow. docs/OWNER-RUNBOOK.md, 'The clock'." });
  // earn2: new company filings: hours from the SEC taking a paper in to the site showing it, and papers that never came.
  const filings = obj(b.newFilings);
  if (filings) out.push({ id: "filings:late", group: "jobs", level: asLevel(filings.level) ?? "amber", text: text(filings.text), todo: "New company filings are late or missing. Open the last run of the Filings features workflow in GitHub Actions: its first lines say what the SEC's feed, the day's index and the companies' lists gave. /api/jobs?filings=new-dry (it asks nothing outside) lists what is still looked for and the room left. If the SEC refused a request, leave it: reading starts again by itself after a day." });
  // cicd2: GitHub Actions' dead-man's switch (actions-silence.ts), carried in the clock block: red when GitHub has been
  // silent for 3 hours or the Health alert has not started for 6. Read by the header's pill, which needs no GitHub job.
  const quiet = obj(clock?.actions);
  if (quiet && asLevel(quiet.level) && asLevel(quiet.level) !== "green") out.push({ id: "job:github-silent", group: "jobs", level: asLevel(quiet.level) ?? "amber", text: text(quiet.text), todo: "Open GitHub Actions for the repository: if Actions or a workflow says it is disabled, enable it (Settings > Actions > General, or Enable workflow on the workflow's page); check githubstatus.com for an outage; then run Actions upkeep and Health alert by hand. docs/OWNER-RUNBOOK.md, 'Jobs stopped'." });
  // enterprise1: each service level that is amber or red (src/lib/slo.ts); never acknowledged.
  for (const s of arr(obj(b.slo)?.slos)) {
    const level = asLevel(s.level);
    if (level === "amber" || level === "red") out.push({ id: `slo:${text(s.id)}`, group: "slo", level, text: text(s.text), todo: GROUP_TODO.slo });
  }
  const live = obj(b.liveCheck);
  if (live) out.push({ id: "live-check", group: "live-check", level: asLevel(live.level) ?? "amber", text: text(live.text), todo: GROUP_TODO["live-check"] });
  // The last stored daily check's red items and the source watch's alarms (actionsgreen): the Daily health and Sources
  // jobs no longer fail on them, so they reach the owner here. Red as the site says; an owner decision is acknowledged.
  const findings = obj(b.findings);
  // dataaudit8 H2: one hold is one item. The daily check (once a day) and the source watch (every half hour) can both
  // list the same reader's hold ("pause-<key>" and "<key>"): the source watch's, the newer read, is kept.
  const watched = new Set(arr(findings?.sources).map((a) => text(a.id)));
  for (const d of arr(findings?.daily).filter((d) => !(text(d.id).startsWith("pause-") && watched.has(text(d.id).slice(6))))) out.push({ id: `daily:${text(d.id)}`, group: "daily", level: asLevel(d.level) ?? "red", text: text(d.text), todo: GROUP_TODO.daily });
  for (const a of arr(findings?.sources)) out.push({ id: `sources:${text(a.id)}`, group: "sources", level: "red", text: text(a.text), todo: GROUP_TODO.sources });
  // jobs1 (owner 2026-12-20: "make sure all of our jobs run correctly"): each GitHub workflow with a failed or timed-out
  // run in the last 24 hours (actions-runs.ts failureItems): red on main (one issue), amber on other branches.
  for (const f of arr(obj(b.actions)?.failed)) {
    const level = asLevel(f.level) ?? "amber";
    out.push({ id: `actions:${text(f.id)}`, group: "jobs", level, text: text(f.text), todo: "Open the run from Sources > Data status (Every GitHub job's last run) or GitHub Actions, read the failed step, and fix the cause; a run that is fixed by the next one clears this within 24 hours." });
  }
  // cicd1: each timed data job more than two cadences late (missed-runs.ts lateItems): amber, shown here and on
  // /api/health; the upkeep's stall rule opens the issue if it stays stopped.
  for (const l of arr(obj(b.actions)?.late)) out.push({ id: `actions:${text(l.id)}`, group: "jobs", level: "amber", text: text(l.text), todo: "Open the job in GitHub Actions: if it says it was disabled, press Enable workflow; otherwise run it by hand and check the Clock's health line (the clock restarts dropped half-hourly starts). docs/OWNER-RUNBOOK.md, 'Jobs stopped'." });
  // jobs1: the hand-kept tables (hand-tables.ts): amber 45 days and red 14 days before their test turns CI red.
  for (const h of arr(b.handTables)) {
    const level = asLevel(h.level);
    if (level && level !== "green") out.push({ id: `hand:${text(h.id)}`, group: "jobs", level, text: text(h.text), todo: text(h.todo) || GROUP_TODO.jobs });
  }
  // polish1: the standing data check (datacheck1, standing.ts judgeStanding). Each red item (a sampled table whose
  // disagreements with its stored rows rose since the last reading, or no run for six hours) is its own red item, so the
  // Health alert opens its issue; standing disagreements (already in an audit) are one amber item; green when all agreed.
  const dc = obj(b.dataCheck);
  if (dc) {
    const reds = arr(dc.items).filter((i) => i.level === "red");
    const todo = "The standing data check (Standing data check workflow, /api/collect?only=datacheck) recomputes a sample of the site's tables from their stored rows each half hour: its last run's summary names the table and three examples. A table that started to disagree is a new break: find the change that moved it. If the check stopped, open its workflow in GitHub Actions.";
    for (const r of reds) out.push({ id: `datacheck:${text(r.id)}`, group: "quality", level: "red", text: text(r.text), todo });
    const level = asLevel(dc.level) ?? "amber";
    if (!reds.length) out.push({ id: "datacheck", group: "quality", level: level === "red" ? "amber" : level, text: text(dc.text), todo });
  }
  return out;
}

/** A stable id for a problem sentence: its words without figures ("223 time(s)" and "19.8%" change every day). */
export const problemId = (p: string): string =>
  p
    .toLowerCase()
    .replace(/[\d.,%]+/g, " ")
    .replace(/[^a-z]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/** The Database health job's verdict is judged stale past this: the daily job has missed runs. */
export const DB_VERDICT_LIMIT_HOURS = 48;

/**
 * The Database health job's last verdict (db-verdict.json, kept in the Actions cache): one amber item per problem
 * (listed apart once it has lasted a day); an amber item when the verdict is missing or older than
 * DB_VERDICT_LIMIT_HOURS. Null input (no verdict file at all): one amber item. Amber is reported, never fails.
 */
export function dbVerdictItems(raw: unknown, nowMs: number): HealthItem[] {
  const v = obj(raw);
  const at = typeof v?.at === "string" ? Date.parse(v.at) : NaN;
  const out: HealthItem[] = [];
  if (!v || !Number.isFinite(at)) return [{ id: "database:verdict-age", group: "database", level: "amber", text: "No verdict of the Database health job was found.", todo: GROUP_TODO.database }];
  const hours = (nowMs - at) / 3_600_000;
  out.push({ id: "database:verdict-age", group: "database", level: hours > DB_VERDICT_LIMIT_HOURS ? "amber" : "green", text: `The Database health job's last verdict is ${Math.round(hours)} hours old (limit ${DB_VERDICT_LIMIT_HOURS}).`, todo: GROUP_TODO.database });
  for (const p of Array.isArray(v.problems) ? v.problems : []) {
    const t = text(p);
    if (t) out.push({ id: `database:${problemId(t)}`, group: "database", level: "amber", text: `${t} (Database health, ${String(v.at).slice(0, 16).replace("T", " ")} UTC).`, todo: GROUP_TODO.database });
  }
  return out;
}

const RANK: Record<HealthLevel, number> = { green: 0, amber: 1, red: 2 };
/** The worst level among the items (green when there are none). */
export function worstLevel(items: readonly { level: HealthLevel }[]): HealthLevel {
  return items.reduce<HealthLevel>((w, i) => (RANK[i.level] > RANK[w] ? i.level : w), "green");
}

/** When each item not green first turned so, carried from the last run: green items are forgotten. */
export function nextSince(prev: unknown, items: readonly HealthItem[], nowIso: string): Record<string, string> {
  const p = obj(prev) ?? {};
  const out: Record<string, string> = {};
  for (const i of items) {
    if (i.level === "green") continue;
    const was = p[i.id];
    out[i.id] = typeof was === "string" && Number.isFinite(Date.parse(was)) && Date.parse(was) <= Date.parse(nowIso) ? was : nowIso;
  }
  return out;
}

export type Ack = { id: string; reason: string; expires: string };
/**
 * Acknowledged items (scripts/health-alert-ack.json): an id, a reason and an expiry day. An amber item past a day, or
 * a red item of an ACKABLE_GROUPS group (one waiting on an owner decision), is listed instead of failing the run. The
 * site's own checks, an unreachable site and the live check are never acknowledged.
 */
export function parseAcks(raw: unknown, today: string): { active: Ack[]; expired: Ack[]; bad: unknown[] } {
  const list = Array.isArray(raw) ? raw : Array.isArray(obj(raw)?.items) ? (obj(raw)!.items as unknown[]) : [];
  const active: Ack[] = [];
  const expired: Ack[] = [];
  const bad: unknown[] = [];
  for (const e of list) {
    const o = obj(e);
    if (!o || typeof o.id !== "string" || !o.id || typeof o.reason !== "string" || o.reason.trim().length < 8 || typeof o.expires !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.expires)) {
      bad.push(e);
      continue;
    }
    const a = { id: o.id, reason: o.reason, expires: o.expires };
    (a.expires < today ? expired : active).push(a);
  }
  return { active, expired, bad };
}

export type AlertRow = HealthItem & { since: string | null; hours: number | null; ack?: Ack };
export type AlertVerdict = { fail: boolean; failing: AlertRow[]; waiting: AlertRow[]; amberLong: AlertRow[]; acknowledged: AlertRow[]; level: HealthLevel };

/**
 * The alert's verdict: fail on any red item that no active acknowledgement covers. Amber never fails the run (the
 * integrator, 2026-12-14: an alert job reports amber and fails only on red); an amber item older than
 * AMBER_LIMIT_HOURS is listed apart as "amber for more than a day", so a lasting backlog stays in plain view.
 */
export function judgeAlert(items: readonly HealthItem[], since: Readonly<Record<string, string>>, nowMs: number, acks: readonly Ack[] = []): AlertVerdict {
  const failing: AlertRow[] = [];
  const waiting: AlertRow[] = [];
  const amberLong: AlertRow[] = [];
  const acknowledged: AlertRow[] = [];
  for (const i of items) {
    if (i.level === "green") continue;
    const s = since[i.id] ?? null;
    const hours = s ? Math.max(0, (nowMs - Date.parse(s)) / 3_600_000) : null;
    const row: AlertRow = { ...i, since: s, hours };
    const ack = ACKABLE_GROUPS.has(i.group) ? acks.find((a) => a.id === i.id) : undefined;
    if (ack) acknowledged.push({ ...row, ack });
    else if (i.level === "red") failing.push(row);
    else if (hours != null && hours > AMBER_LIMIT_HOURS) amberLong.push(row);
    else waiting.push(row);
  }
  return { fail: failing.length > 0, failing, waiting, amberLong, acknowledged, level: worstLevel(items) };
}

const span = (h: number | null) => (h == null ? "just now" : h < 1 ? "under an hour" : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`);

/** The run's summary in plain words: each failing item, how long, and what to do. */
export function alertMarkdown(v: AlertVerdict, at: string): string {
  const lines: string[] = [];
  lines.push(`# Site health: ${v.fail ? "NEEDS A PERSON" : v.amberLong.length ? "amber (no red)" : v.level === "amber" ? "amber, not yet a day" : "all green"}`, "", `Checked ${at}.`);
  const block = (title: string, rows: AlertRow[], extra?: (r: AlertRow) => string) => {
    if (!rows.length) return;
    lines.push("", `## ${title} (${rows.length})`, "");
    for (const r of rows) lines.push(`- **${r.level.toUpperCase()}** for ${span(r.hours)} (\`${r.id}\`): ${r.text || r.id} What to do: ${r.todo}${extra ? ` ${extra(r)}` : ""}`);
  };
  block("Failing", v.failing);
  block(`Amber for more than ${AMBER_LIMIT_HOURS} hours (listed, not failing)`, v.amberLong);
  block(`Amber for less than ${AMBER_LIMIT_HOURS} hours`, v.waiting);
  block("Acknowledged (waiting on an owner decision)", v.acknowledged, (r) => (r.ack ? `Acknowledged until ${r.ack.expires}: ${r.ack.reason}` : ""));
  if (!v.failing.length && !v.waiting.length && !v.amberLong.length && !v.acknowledged.length) lines.push("", "Every item is green.");
  return lines.join("\n") + "\n";
}
