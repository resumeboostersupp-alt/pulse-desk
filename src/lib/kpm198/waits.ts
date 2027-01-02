// kpm198 (register 2027-01-02-kpm198-ask-old-bets-less-often): how long a closed bet that is not settled waits before its exchange is
// asked about it again. Until its switch is on the waits are those of bets-guard.ts (recheckSql), to the letter. The rule is written
// twice, once as SQL for the queue and once as plain arithmetic for the tests, which hold the two against each other. Pure.

export const WAITS_ID = "2027-01-02-kpm198-ask-old-bets-less-often", WAITS_SWITCH = "kpm198-waits-switch";
/** The entry's figures, in hours. `steps`: until this age, this wait; `old`: after them. */
export const WAITS = { steps: [[72, 1], [168, 3]], old: 6, part: 168, evening: 21, monthFrom: 29 * 24, monthTo: 31 * 24, ceiling: 120 * 24, goneAsks: 10, goneAge: 168 } as const;

const h = (n: number) => `interval '${n} hours'`;
/** SQL: the switch is on. One look at a stored value per statement. */
export const ON_SQL = `(coalesce((select k.value->>'on' from kv k where k.key = '${WAITS_SWITCH}'), 'false') = 'true')`;
/**
 * SQL: the wait of a check row `c`. `closes`: the close our records hold, for a bet the exchange gave none for; `today`: the older wait
 * (recheckSql), which holds while the switch is off and, when it is on, for everything but the three answers named here.
 */
export const waitSql = (c: string, closes: string, today: string): string =>
  `(case when ${ON_SQL} then case when ${c}.verdict = 'part' then ${h(WAITS.part)} when ${c}.verdict in ('pending', 'missing') then case ${WAITS.steps.map(([age, wait]) => `when coalesce(${c}.closes_at, ${closes}) > now() - ${h(age)} then ${h(wait)}`).join(" ")} else ${h(WAITS.old)} end else (${today}) end else (${today}) end)`;
/** SQL: the bet may be asked about now. `month`: true while a record's close of it lies 29 to 31 days back. */
export const dueSql = (c: string, closes: string, today: string, month: string): string =>
  `(${c}.asked_at is null or ${c}.asked_at <= now() - ${waitSql(c, closes, today)}
          or (${ON_SQL} and ${c}.verdict <> 'part' and (${month} or extract(hour from now() at time zone 'UTC') >= ${WAITS.evening}) and ${c}.asked_at <= now() - greatest((${today}), ${h(1)}))
          or (${ON_SQL} and ${c}.verdict = 'part' and ${c}.closes_at < now() - ${h(WAITS.ceiling)} and ${c}.asked_at < ${c}.closes_at + ${h(WAITS.ceiling)}))`;
/** SQL: a name the exchange no longer returns. */
export const goneSql = (c: string, closes: string): string => `(${c}.verdict = 'missing' and ${c}.asks >= ${WAITS.goneAsks} and coalesce(${c}.closes_at, ${closes}) < now() - ${h(WAITS.goneAge)})`;

export type Said = "pending" | "missing" | "part" | "open" | "failed";
/** The older wait, in hours (bets-guard.ts RECHECK_HOURS and FRESH_OPEN). */
export const todayHours = (said: Said, age: number): number => (said === "pending" ? 1 : said === "open" ? (age < 24 ? 2 : 6) : 0);
/** The same rule as waitSql, for a bet closed `age` hours ago. */
export function waitHours(said: Said, age: number): number {
  if (said === "part") return WAITS.part;
  if (said !== "pending" && said !== "missing") return todayHours(said, age);
  return WAITS.steps.find(([until]) => age < until)?.[1] ?? WAITS.old;
}
/** The same rule as dueSql: asked `ago` hours ago, `hour` of the day in UTC. */
export function isDue(said: Said, age: number, ago: number, hour: number): boolean {
  if (ago >= waitHours(said, age)) return true;
  if (said === "part") return age > WAITS.ceiling && age - ago < WAITS.ceiling;
  return (hour >= WAITS.evening || (age >= WAITS.monthFrom && age <= WAITS.monthTo)) && ago >= Math.max(1, todayHours(said, age));
}
