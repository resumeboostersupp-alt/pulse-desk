// Is the site doing its job unattended? One judgement from a few facts the
// database already holds, so a watcher outside the site can ask and be told
// yes or no. Pure: the route gathers the facts and this decides.

export type HealthFacts = {
  /** Minutes since the collector last finished a run, and whether that run reported a failed step. null when it has never run. */
  runAgeMin: number | null;
  runOk: boolean | null;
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
  if (f.runOk != null) checks.push({ id: "steps", ok: f.runOk, text: f.runOk ? "Its last run finished every step." : "A step failed in its last run. The Record tab shows which." });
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
