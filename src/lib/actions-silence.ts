// The site's own dead-man's switch for GitHub Actions (cicd2 4, CI/CD audit 2 item 5, 2026-12-20). Every alarm that
// reaches the owner (the Health alert's issues, the upkeep's restarts, the clock) runs inside GitHub Actions, so if
// Actions stops (disabled for the account or the repository, the 60-day public-repository switch-off, an outage) the
// alarms stop too, and silence looks like health. The site keeps two things GitHub's jobs write: the clock's heartbeat
// (kv rt-clock, every half hour) and the Watch's list of every workflow's newest run (kv actions-runs). /api/health
// reads both, and the header's Health pill on every page turns red from this, with no GitHub job needed.
// Pure; tested in actions-silence.test.ts.

export const HEALTH_ALERT_WORKFLOW = "Health alert";
/** Nothing from GitHub (no clock beat, no stored run list, no run started) for this long: red. */
export const QUIET_RED_HOURS = 3;
/** The Health alert (cron every 2 hours, restarted by the upkeep when dropped) not started for this long: red. */
export const HEALTH_ALERT_RED_HOURS = 6;

export type SilenceLog = { storedAt: number; latest: Array<{ workflow: string; at: number }> } | null;
export type Silence = { level: "green" | "amber" | "red"; text: string; quietHours: number | null; healthAlertHours: number | null };

const H = 3_600_000;
const hours = (ms: number) => Math.round(ms / H);

/**
 * @param log the Watch's stored run list (kv actions-runs) or null
 * @param clockBeats the clock chains' newest beat times (ISO), any that exist
 */
export function actionsSilence(log: SilenceLog, clockBeats: Array<string | null | undefined>, nowMs: number): Silence {
  const times: number[] = [];
  if (log && Number.isFinite(log.storedAt)) times.push(log.storedAt);
  for (const r of log?.latest ?? []) if (Number.isFinite(r.at)) times.push(r.at);
  for (const b of clockBeats) {
    const t = typeof b === "string" ? Date.parse(b) : NaN;
    if (Number.isFinite(t)) times.push(t);
  }
  if (!times.length) return { level: "amber", text: "GitHub's jobs have not reported to the site yet (no clock heartbeat and no stored run list).", quietHours: null, healthAlertHours: null };
  const quiet = Math.max(0, nowMs - Math.max(...times));
  const ha = (log?.latest ?? []).find((r) => r.workflow === HEALTH_ALERT_WORKFLOW);
  const haAge = ha && Number.isFinite(ha.at) ? Math.max(0, nowMs - ha.at) : null;
  const base = { quietHours: quiet / H, healthAlertHours: haAge == null ? null : haAge / H };
  if (quiet > QUIET_RED_HOURS * H) {
    return { ...base, level: "red", text: `GitHub Actions has been silent for ${hours(quiet)} hours: no clock heartbeat, no stored run list and no job started. While it is silent no job runs and no alert or issue can reach you; this page is the only alarm.` };
  }
  // The log only says the Health alert is late when the log itself is fresh enough to know.
  if (haAge != null && haAge > HEALTH_ALERT_RED_HOURS * H) {
    return { ...base, level: "red", text: `The Health alert (the job that opens an issue for each red item) last started ${hours(haAge)} hours ago; until it runs again, red items show only on this page.` };
  }
  if (log && !ha) return { ...base, level: "amber", text: "The stored run list has no Health alert run, so the site cannot tell whether red items reach you." };
  return { ...base, level: "green", text: `GitHub's jobs are reporting (newest sign ${Math.round(quiet / 60_000)} min ago${haAge != null ? `; Health alert started ${hours(haAge)} h ago` : ""}).` };
}
