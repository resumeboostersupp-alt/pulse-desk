// Dead-man checks (datafound stage A, defect D2): the age of everything the site writes about itself on a schedule.
// From 2026-12-08 to 2026-12-12 no GitHub Actions run started (a GitHub billing failure), so the daily check, the source
// watch, the saved copies and the macro snapshot stopped, and /api/health still said "ok": none of their ages was one
// of its checks. Each is now a check in /api/health's "daily" block, judged by the one age helper (health.ts ageCheck).
//
// AMBER ONLY (owner decision A1, default "amber only"): a late job never changes "ok" or the status code. collect.yml
// fails its run on any answer but 200, every half hour, and the collector cannot mend a job that runs elsewhere, so a
// 503 here would have stayed on for five days and hidden every other fault. Pure.
import { ageCheck, DAILY_VERDICT_LIMIT_HOURS, type AgeCheck } from "../health.ts";

export type DeadMan = { id: string; name: string; limitHours: number; /** kv key whose `at` is the job's last write; absent for a non-kv source. */ kv?: string; missed: string };

export const DEAD_MEN: readonly DeadMan[] = [
  { id: "daily-health-age", name: "The daily health check", kv: "daily-health", limitHours: DAILY_VERDICT_LIMIT_HOURS, missed: "the daily job has missed a run, and what it last said is out of date" },
  { id: "source-watch-age", name: "The daily source watch", kv: "source-watch", limitHours: DAILY_VERDICT_LIMIT_HOURS, missed: "the daily job has missed a run, and what it last said is out of date" },
  // Written by the collector's warm-feeds step every half hour.
  { id: "feed-monitors-age", name: "The feed monitors", kv: "feed-monitors", limitHours: 3, missed: "the collector's warm-feeds step has not reached them" },
  // The cross-source price checks run at most once every 20 hours.
  { id: "quality-report-age", name: "The cross-source price checks", kv: "data-quality", limitHours: 30, missed: "the collector's data-quality step has not run" },
  { id: "saved-under-10-age", name: "The saved copy of the Under $10 lists", kv: "saved-copy:under-10", limitHours: 30, missed: "the collector's saved-copies step has not stored one" },
  { id: "saved-explosive-age", name: "The saved copy of the Explosive board", kv: "saved-copy:explosive", limitHours: 30, missed: "the collector's saved-copies step has not stored one" },
  // Marketstack runs every 30 minutes (marketstack.yml) and in the collector.
  { id: "marketstack-age", name: "The Marketstack run", kv: "marketstack-state", limitHours: 6, missed: "Marketstack has not been read; check that its mode is on" },
  // The macro snapshot is taken off the host by a weekday GitHub job (FRED refuses the host), so four days covers a weekend.
  { id: "macro-snapshot-age", name: "The macro snapshot", limitHours: 96, missed: "the weekday GitHub job has not refreshed it; the copy is used when FRED refuses the host" },
  { id: "data-status-age", name: "The data-status check", limitHours: 3, missed: "the collector's data-status step has not run" },
  // sentiment4: the bet stance scoring job runs hourly (sentiment-score.yml); its newest run in sent_runs.
  { id: "bet-stance-age", name: "The bet stance scoring", limitHours: 6, missed: "the hourly GitHub job has not stored scores, so new stories have no model read and moods are not refreshed" },
];

/** Every dead-man check from the ages found (hours; null when nothing is stored). */
export function deadManChecks(ages: Readonly<Record<string, number | null>>): AgeCheck[] {
  return DEAD_MEN.map((d) => ageCheck(d.id, d.name, ages[d.id] ?? null, d.limitHours, d.missed));
}

/** The block's level: amber when any check is late or empty, else green. Never red: see the file's note. */
export function deadManLevel(checks: readonly AgeCheck[]): "green" | "amber" {
  return checks.some((c) => c.level === "amber") ? "amber" : "green";
}
