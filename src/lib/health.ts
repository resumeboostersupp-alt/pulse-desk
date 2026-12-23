// Is the site doing its job unattended? One judgement from a few facts the
// database already holds, so a watcher outside the site can ask and be told
// yes or no. Pure: the route gathers the facts and this decides.

import { splitFailures } from "./collector-budget.ts";

export type HealthFacts = {
  /** Minutes since the collector last finished a run, and whether that run reported a failed step. null when it has never run. */
  runAgeMin: number | null;
  runOk: boolean | null;
  /**
   * The last run's note (its step notes joined with " · "). With it, a run whose only failed steps are held by a host
   * the site no longer asks (a standing refusal, collector-budget.ts splitFailures) does not fail the check: those are
   * listed apart, so a step that fails for a new reason is what turns the answer red. Left out: runOk decides alone.
   */
  runNote?: string | null;
  /** Minutes since the newest stored price point. Coins trade every hour of the week, so this should stay small. */
  priceAgeMin: number | null;
  /** Days since the newest stored stock session. Weekends and holidays make three or four normal. */
  scanAgeDays: number | null;
  /** The ranking month stored and the latest month that has ended. */
  playsAsOf: string | null;
  lastFullMonth: string;
  /** Hours since the month rolled over, so a ranking is not called late in the first hours of a new month. */
  hoursIntoMonth: number;
  /** Minutes since the Kalshi and Polymarket lists were last read. Left out by callers that do not check it. */
  betsAgeMin?: number | null;
};

/** The id of the check that lists steps held by a standing refusal. Always ok: it informs, it never alarms. */
export const STANDING_ID = "standing-refusals";

export type HealthCheck = { id: string; ok: boolean; text: string };
export type Health = { ok: boolean; checks: HealthCheck[] };

/** The collector is nudged every fifteen minutes; three misses in a row is a fault. */
export const RUN_LIMIT_MIN = 50;
export const PRICE_LIMIT_MIN = 90;
export const SCAN_LIMIT_DAYS = 5;
/** The exchange lists are re-read every half hour; two hours without one is a fault. */
export const BETS_LIMIT_MIN = 120;
/** A new month's ranking should be stored within this many hours of the month ending. */
export const RANKING_GRACE_HOURS = 6;

export function judgeHealth(f: HealthFacts): Health {
  const checks: HealthCheck[] = [];
  checks.push(
    f.runAgeMin == null
      ? { id: "collector", ok: false, text: "The collector has never run." }
      : { id: "collector", ok: f.runAgeMin <= RUN_LIMIT_MIN, text: `The collector last ran ${Math.round(f.runAgeMin)} minutes ago (limit ${RUN_LIMIT_MIN}).` },
  );
  if (f.runOk != null) {
    const split = f.runOk || f.runNote == null ? null : splitFailures(f.runNote);
    const names = (list: Array<{ step: string }>) => [...new Set(list.map((x) => x.step))].join(", ");
    if (!split || (!split.fresh.length && !split.standing.length)) {
      checks.push({ id: "steps", ok: f.runOk, text: f.runOk ? "Its last run finished every step." : "A step failed in its last run. The Record tab shows which." });
    } else {
      // tabs32: count steps, not failure notes. One step can fail twice in a run's note ("props-book" for two exchanges),
      // and "3 steps failed ...: crowd, props-book" named two (owner's header 2026-12-22).
      const n = new Set(split.fresh.map((x) => x.step)).size;
      checks.push(
        n
          ? { id: "steps", ok: false, text: `${n} ${n === 1 ? "step" : "steps"} failed in its last run for a new reason: ${names(split.fresh)}. The Record tab shows the notes.` }
          : { id: "steps", ok: true, text: "Its last run finished every step it may run." },
      );
      if (split.standing.length) {
        const k = new Set(split.standing.map((x) => x.step)).size;
        const hosts = [...new Set(split.standing.map((x) => x.host))].join(", ");
        checks.push({ id: STANDING_ID, ok: true, text: `${k} ${k === 1 ? "step is" : "steps are"} held by a standing refusal (${hosts}; not asked again until the owner clears it): ${names(split.standing)}.` });
      }
    }
  }
  checks.push(
    f.priceAgeMin == null
      ? { id: "prices", ok: false, text: "No price has been stored." }
      : { id: "prices", ok: f.priceAgeMin <= PRICE_LIMIT_MIN, text: `The newest stored price is ${Math.round(f.priceAgeMin)} minutes old (limit ${PRICE_LIMIT_MIN}).` },
  );
  checks.push(
    f.scanAgeDays == null
      ? { id: "scan", ok: false, text: "No stock session has been stored." }
      : { id: "scan", ok: f.scanAgeDays <= SCAN_LIMIT_DAYS, text: `The newest stored stock session is ${f.scanAgeDays} day${f.scanAgeDays === 1 ? "" : "s"} old (limit ${SCAN_LIMIT_DAYS}).` },
  );
  const late = f.playsAsOf != null && f.playsAsOf < f.lastFullMonth && f.hoursIntoMonth > RANKING_GRACE_HOURS;
  checks.push(
    f.playsAsOf == null
      ? { id: "ranking", ok: false, text: "No ranking has been stored." }
      : { id: "ranking", ok: !late, text: late ? `The ranking is from ${f.playsAsOf}; ${f.lastFullMonth} has ended and should have replaced it.` : `The ranking is from ${f.playsAsOf}.` },
  );
  if (f.betsAgeMin !== undefined) {
    checks.push(
      f.betsAgeMin == null
        ? { id: "bets", ok: false, text: "The Kalshi and Polymarket lists have never been read." }
        : { id: "bets", ok: f.betsAgeMin <= BETS_LIMIT_MIN, text: `The Kalshi and Polymarket lists were last read ${Math.round(f.betsAgeMin)} minutes ago (limit ${BETS_LIMIT_MIN}).` },
    );
  }
  return { ok: checks.every((check) => check.ok), checks };
}

// ------------------------------------------------------------------ the once-a-day jobs' own age (dataaudit M1)

/** A once-a-day verdict older than this many hours has missed a run: a fault in its own right. */
export const DAILY_VERDICT_LIMIT_HOURS = 36;

/** A length of time in words: "5 hours" under two days, else "3 days". The one age wording the age checks share. */
export function spanWords(ageHours: number): string {
  return ageHours < 48 ? `${Math.round(ageHours)} hours` : `${Math.round(ageHours / 24)} days`;
}

/** A dead-man check: green while young enough, amber past its limit or with nothing stored. Never a status code. */
export type AgeCheck = HealthCheck & { level: "green" | "amber"; ageHours: number | null; limitHours: number };

/**
 * THE age helper (datafound stage A): one check on how old the last thing a job stored is. Every once-a-day job's own
 * age in /api/health (the daily check, the source watch, the feed monitors, the quality report, the saved copies, the
 * macro snapshot, the Marketstack run, the data-status step) goes through this, so each is judged and worded alike.
 * `missed` is what it means when it is late, said after the age.
 */
export function ageCheck(id: string, name: string, ageHours: number | null, limitHours: number, missed = "the job has missed a run, and what it last said is out of date"): AgeCheck {
  if (ageHours == null || !Number.isFinite(ageHours)) return { id, ok: false, level: "amber", ageHours: null, limitHours, text: `${name} has stored no result.` };
  const old = ageHours > limitHours;
  return { id, ok: !old, level: old ? "amber" : "green", ageHours, limitHours, text: `${name} last wrote a result ${spanWords(ageHours)} ago (limit ${limitHours} hours)${old ? `: ${missed}.` : "."}` };
}

/**
 * One check per once-a-day job on the AGE of what it last stored. The daily health check and the source watch wrote
 * nothing from 2026-12-09 to 2026-12-12 and /api/health still said ok: their own age was checked nowhere.
 */
export function dailyVerdictCheck(id: string, name: string, ageHours: number | null): HealthCheck {
  const c = ageCheck(id, name, ageHours, DAILY_VERDICT_LIMIT_HOURS, "the daily job has missed a run, and what it last said is out of date");
  return { id: c.id, ok: c.ok, text: c.text };
}

/** The header chip's word when the daily check's result is over 30 hours old: its age, ahead of any count from it. */
export function lateCheckWord(ageHours: number | null | undefined): string | null {
  if (ageHours == null || !Number.isFinite(ageHours) || ageHours <= 30) return null;
  return ageHours < 48 ? "Check is a day late" : `Check is ${Math.round(ageHours / 24)} days old`;
}
