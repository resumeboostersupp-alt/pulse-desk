// proof41: can an open test still answer? The rule that sorts every open register entry, written and committed before any
// count was read (research/proof/round41.md, section 1). Pure: no store, no clock, no result of any test.
// It never says how a test is doing: it takes how many cases there are and how fast they come, never what they showed.

/** What a test measures. `spread`: the ordinary scatter of one independent case. `believable`: the largest true effect an
 *  honest person could hope for. Both are guesses fixed beforehand; `from` says whose. */
export type Measure = "money" | "chance" | "list" | "event" | "rank" | "size" | "share" | "cover" | "count";
export const MEASURES: Readonly<Record<Exclude<Measure, "count">, { spread: number; believable: number; unit: string; from: string }>> = {
  money: { spread: 0.469, believable: 0.04, unit: "dollars a $1 share", from: "kpm179: a believable gain is at most about 4 cents" },
  chance: { spread: 1, believable: 0.17, unit: "of a day's scatter", from: "algo10: the size left in the best weather idea after an honest correction (t 3.7 over 465 days)" },
  list: { spread: 3, believable: 1, unit: "points over the hold", from: "a guess: a list of 30 or more stocks against the market over 20 sessions; 1 point is the smallest edge buytest plans for" },
  event: { spread: 8, believable: 1, unit: "points over the hold", from: "a guess: one stock against the market over 20 sessions" },
  rank: { spread: 0.12, believable: 0.03, unit: "rank correlation", from: "the entries sentiment4-asset-ic and media6" },
  size: { spread: 0.3, believable: 0.25, unit: "of the log of the move", from: "the entry swing-scores-vs-implied" },
  share: { spread: 0.5, believable: 0.05, unit: "of 1", from: "the entry our-pick-rule: 55 against 45" },
  cover: { spread: 0.4, believable: 0.05, unit: "of 1", from: "a range meant to hold 8 in 10" },
};

/** Luck shared by two cases of one day, where a day holds several. */
export const TIE = 0.1;
/** One day's cases rest on the same few moves (all Bitcoin questions, all ranges of a day): a day is one case. */
export type Hangs = "apart" | "day";

export type Ask = {
  measure: Measure; /** sessions or days one case is held; cases that overlap are not separate */ hold?: number;
  /** the bar the entry itself sets, in standard errors; 3.66 where it must clear the whole register (kpm180) */ bar: number;
  hangs?: Hangs; /** spread of its own, where the entry names one */ spread?: number;
};
const POWER80 = 0.8416;

/** Separate cases in `units` units on `days` days. */
export function separate(units: number, days: number, a: Pick<Ask, "measure" | "hold" | "hangs">): number {
  if (units <= 0 || days <= 0) return 0;
  const hold = Math.max(1, a.hold ?? 1);
  // A list, a rank or a size is one figure a session, and sessions overlap while the hold lasts.
  if (a.measure === "list" || a.measure === "rank" || a.measure === "size" || a.measure === "chance" || a.hangs === "day") return Math.max(1, Math.min(units, days) / hold);
  const perDay = Math.max(1, units / days);
  return units / (1 + (perDay - 1) * TIE);
}
/** The smallest true effect found 8 times in 10, in the measure's own unit; null for a count. */
export function smallest(units: number, days: number, a: Ask): number | null {
  if (a.measure === "count") return null;
  const n = separate(units, days, a);
  if (!n) return null;
  const m = MEASURES[a.measure], long = a.measure === "list" || a.measure === "event" ? Math.sqrt(Math.max(1, a.hold ?? 20) / 20) : 1;
  return ((a.bar + POWER80) * (a.spread ?? m.spread) * long) / Math.sqrt(n);
}
/** The believable effect for this hold: a longer hold may earn more. */
export const believable = (a: Ask): number | null => (a.measure === "count" ? null : MEASURES[a.measure].believable * (a.measure === "list" || a.measure === "event" ? Math.max(1, (a.hold ?? 20) / 20) : 1));

export const SORTS = ["will answer", "only a large effect", "cannot answer by its day", "does not collect", "double of another", "no judge"] as const;
/** Two kinds of entry are no running question and are kept out of the six. */
export const ASIDE = ["a rule about the data, not a question", "a study of past days nobody has run"] as const;
/** Neither a count nor a planned pace is known: said as it is, and never as "will answer". */
export const UNKNOWN = "not counted";
export type Sort = (typeof SORTS)[number] | (typeof ASIDE)[number] | typeof UNKNOWN;

/** Counts only. `perWeek` is units written a week over the record so far. */
export type Count = { units: number; /** units with their answer in */ ready: number; days: number; first: string | null; last: string | null; perWeek: number | null };
export type Facts = {
  aside?: (typeof ASIDE)[number]; double?: string; judge: boolean;
  /** the first day a row could exist */ since: string; /** the last day it may be read */ by: string | null;
  /** its own least number of units, and of days or sessions */ needs: number | null; needsDays?: number | null;
  /** days with no new row after which its writer has stopped */ quiet?: number;
  /** its season is closed or its first case cannot be there yet: no row is no fault */ notYet?: string;
  ask: Ask; count: Count | null;
  /** where no count can be read: units and days by the calendar, as its entry plans them */ planned?: { units: number; days: number } | null;
};
export type Sorted = { sort: Sort; expected: number | null; expectedDays: number | null; smallest: number | null; believable: number | null; basis: "counted" | "calendar" | "none"; tight: boolean };
const DAY = 86_400_000, gap = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY;
export const START_DAYS = 10, QUIET_DAYS = 10;

/**
 * In this order: no question; does not collect; no judge; double; not counted; cannot; only large; will.
 * Does not collect: no row though ten days have gone by since the first could exist, or no new row for `quiet` days.
 * Cannot: at its present pace it ends below its own least number. Within a fifth of that number either way it is marked tight.
 * Only large: the smallest effect it finds 8 times in 10 is larger than the believable one.
 */
export function sortOf(f: Facts, today: string): Sorted {
  const c = f.count, left = f.by ? Math.max(0, gap(today, f.by)) : null;
  let units: number | null = null, days: number | null = null, basis: Sorted["basis"] = "none";
  if (c && c.first && left != null && c.perWeek != null) {
    const seen = Math.max(1, gap(c.first, today));
    units = Math.round(c.units + (c.perWeek / 7) * left);
    days = Math.round(c.days + (c.days / seen) * left);
    basis = "counted";
  } else if (c?.first && left == null) {
    // No last day: it ends at its count, so it gets there if it collects.
    units = Math.max(c.units, f.needs ?? c.units); days = Math.max(c.days, Math.round((units * c.days) / Math.max(1, c.units))); basis = "counted";
  } else if (f.planned) { units = f.planned.units; days = f.planned.days; basis = "calendar"; }
  const can = units == null || days == null ? null : smallest(units, days, f.ask), hope = believable(f.ask);
  const share = units != null && f.needs ? units / f.needs : null, shareDays = days != null && f.needsDays ? days / f.needsDays : null;
  const least = Math.min(share ?? Infinity, shareDays ?? Infinity);
  const out = (sort: Sort): Sorted => ({ sort, expected: units, expectedDays: days, smallest: can, believable: hope, basis, tight: least >= 0.8 && least <= 1.2 });
  if (f.aside) return out(f.aside);
  const silent = c != null && !f.notYet && (c.units === 0 ? gap(f.since, today) >= START_DAYS : c.last != null && gap(c.last, today) > (f.quiet ?? QUIET_DAYS));
  if (silent) return out("does not collect");
  if (!f.judge) return out("no judge");
  if (f.double) return out("double of another");
  if (units == null) return out(UNKNOWN);
  if (least < 1) return out("cannot answer by its day");
  if (can != null && hope != null && can > hope) return out("only a large effect");
  return out("will answer");
}
