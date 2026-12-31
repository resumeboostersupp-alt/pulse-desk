// kpm171 (register 2026-12-31-kpm171-listings-that-leave): listings that leave the stored list of open bets: the four doors, what
// counts as leaving early, and the limits of the alarm. Pure. Limits as registered; a change is a new entry.
export const GONE_ID = "2026-12-31-kpm171-listings-that-leave";
export const DOORS = ["event read again", "end of a pass", "exchange says closed", "two days unread"] as const;
export type Door = (typeof DOORS)[number];
const MIN = 60_000;
export const GONE = { fromMin: 60, toMin: 100, limit: 0.05, leastRead: 200, backLimit: 0.05, leastLogged: 100, keepDays: 3, runs: 96, lateHours: 3 } as const;

/** One listing with a stored price in the window. `at`: when that price was read. `log`: its row in the log, if it has one. */
export type Read = { venue: string; at: number; listed: { subject: string; closesAt: number | null } | null; log: { subject: string; closesAt: number | null } | null };
/** `read`, `gone`: all. `ahead`: not a sports bet and its close still ahead, or gone early. `early`: gone early. `noLog`: gone without a row in the log. */
export type Share = { read: number; gone: number; ahead: number; early: number; noLog: number };
export type Shares = { kalshi: Share; polymarket: Share };
const none = (): Share => ({ read: 0, gone: 0, ahead: 0, early: 0, noLog: 0 });

/** `since`: when the log began. A listing gone without a row counts as early, unless its price is older than the log. */
export function sharesOf(rows: readonly Read[], now: number, since: number): Shares {
  const out: Shares = { kalshi: none(), polymarket: none() };
  for (const r of rows) {
    const s = r.venue === "kalshi" ? out.kalshi : r.venue === "polymarket" ? out.polymarket : null;
    if (!s) continue;
    s.read += 1;
    const facts = r.listed ?? r.log;
    if (!r.listed) s.gone += 1;
    if (!facts) {
      if (r.at < since) continue;
      s.noLog += 1;
      s.ahead += 1;
      s.early += 1;
    } else if (facts.subject !== "Sports" && (facts.closesAt == null || facts.closesAt > now)) {
      s.ahead += 1;
      if (!r.listed) s.early += 1;
    }
  }
  return out;
}

export type Run = { at: string; shares: Shares; logged: number; back: number };
const per100 = (n: number, of: number) => (of ? `${Math.round((n / of) * 1000) / 10} in 100` : "none read");
/** What the health row says of the last run: over a limit, late, or fine. */
export function goneSays(run: Run | null, now: number): { ok: boolean; ageHours: number | null; text: string } {
  if (!run) return { ok: false, ageHours: null, text: "Bets that leave our price list: the count has not run yet." };
  const age = Math.round(((now - Date.parse(run.at)) / (60 * MIN)) * 10) / 10, over: string[] = [];
  for (const [venue, name] of [["kalshi", "Kalshi"], ["polymarket", "Polymarket"]] as const) {
    const s = run.shares[venue];
    if (s.ahead >= GONE.leastRead && s.early / s.ahead > GONE.limit) over.push(`${per100(s.early, s.ahead)} of ${name}'s left before their close within about an hour (limit 5)`);
  }
  if (run.logged >= GONE.leastLogged && run.back / run.logged > GONE.backLimit) over.push(`${per100(run.back, run.logged)} of those that left in a day came back (limit 5)`);
  if (age > GONE.lateHours) over.push(`last counted ${age} hours ago (limit ${GONE.lateHours})`);
  const { kalshi: k, polymarket: p } = run.shares;
  return { ok: !over.length, ageHours: age, text: `Bets that leave our price list: ${over.length ? over.join("; ") : `left before their close within about an hour: Kalshi ${per100(k.early, k.ahead)}, Polymarket ${per100(p.early, p.ahead)}; came back: ${per100(run.back, run.logged)}`}.` };
}
