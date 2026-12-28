// buys8 item 2: what each stock forward record does with a company that stops trading before its horizon, read from the
// graders on 2026-12-28 (research/buys8/audit.md has file and line). Pure. Rules are frozen: this only says and counts.
export type IfStopped = "left out" | "waits" | "last price" | "flat" | "loss" | "mixed";
export const IF_STOPPED_WORDS: Record<IfStopped, string> = {
  "left out": "left out of the result", waits: "waits for a price, then is left out", "last price": "graded at its last price", flat: "counted as no change for the month",
  loss: "counted as a miss", mixed: "left out or counted as a miss, by what the price feed answers",
};
/** `sessions`: the record's longest horizon in NYSE sessions. Records that keep no list of their own share the list's row. */
export type RecordRule = { kind: string; ifStopped: IfStopped; sessions: number };
const r = (ifStopped: IfStopped, sessions: number, ...kinds: string[]): RecordRule[] => kinds.map((kind) => ({ kind, ifStopped, sessions }));
export const RECORDS: readonly RecordRule[] = [
  ...r("left out", 60, "screener2-wide-day", "screener4-best-day", "learn5-formula-day", "cheap-growth-base"),
  ...r("left out", 20, "screener3-opps-day", "learn1-wl-day", "signals1-day", "ratings4-challenger-day", "sig4-si-change", "buys1-strict-day", "squeeze-watch-day", "squeeze-v2-day", "big-calls-event", "big-calls-base", "options-card-day", "unusual-cluster-day", "drivers-readings-day", "sentiment-day", "sentiment-v2-day", "sentiment3-day", "m5-stock-ranges-day"),
  ...r("left out", 63, "value1-month"),
  ...r("left out", 21, "picks-buy", "picks-avoid", "rule-flag"),
  ...r("left out", 10, "squeeze-v3-day"),
  ...r("left out", 5, "explosive-board-day", "opt-base", "drivers-day", "coverage-spike-day"),
  ...r("waits", 60, "ratings6-insider-cluster"),
  ...r("waits", 126, "congress-lean-week"),
  ...r("waits", 20, "swing-setups-day", "swing2-top20-day", "m5-vol"),
  ...r("waits", 10, "explosive4-day", "explosive-closes-day"),
  ...r("last price", 120, "learn2-laggard-list"),
  ...r("last price", 60, "under10-setup-day", "exploder-pick", "exploder-week", "buys7-accel-list"),
  ...r("last price", 20, "cheap-base", "buys13-steady-day"),
  ...r("flat", 21, "picks-list", "model-portfolio"),
  ...r("mixed", 60, "explosive-v2-week", "breakout-day"),
];

export type Naming = { kind: string; day: string; symbol: string };
export type Stopped = { page: string; leftOn: string; lastDay: string | null };
export type RecordCount = { kind: string; ifStopped: IfStopped; words: string; sessions: number; /** Names on a list whose company left the exchanges inside the horizon. */ named: number; /** Of those, how many had no later close: the horizon has passed without a price. */ noPrice: number; companies: string[] };
/** Counts only, no return. `horizonOf`: the session `n` sessions after a day; `through`: the newest stored session. */
export function countStopped(namings: readonly Naming[], stopped: readonly Stopped[], horizonOf: (day: string, n: number) => string, through: string): RecordCount[] {
  const by = new Map<string, Stopped[]>(), ends = new Map<string, string>();
  const end = (day: string, n: number) => ends.get(`${day}|${n}`) ?? (ends.set(`${day}|${n}`, horizonOf(day, n)), ends.get(`${day}|${n}`)!);
  for (const s of stopped) by.set(s.page, [...(by.get(s.page) ?? []), s]);
  return RECORDS.map((rec) => {
    let named = 0, noPrice = 0;
    const companies = new Set<string>();
    for (const n of namings) {
      if (n.kind !== rec.kind) continue;
      const h = end(n.day, rec.sessions);
      const s = (by.get(n.symbol) ?? []).find((x) => n.day < x.leftOn && x.leftOn <= h);
      if (!s) continue;
      named++;
      companies.add(n.symbol);
      if (h <= through && (s.lastDay == null || s.lastDay < h)) noPrice++;
    }
    return { kind: rec.kind, ifStopped: rec.ifStopped, words: IF_STOPPED_WORDS[rec.ifStopped], sessions: rec.sessions, named, noPrice, companies: [...companies].sort() };
  });
}
