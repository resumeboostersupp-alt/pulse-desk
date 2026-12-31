// sig17 (signals, round 17 of 50, 2026-12-27; register 2026-12-27-sig17-weekly-scorecard-read, descriptive): the
// weekly progress scorecard (owner decision 2026-12-26 item 7). Pure: the rows come from scorecard.server.ts.
//   1. weeklyGroups  per crowd group per ISO week of the due UTC day: the first made row per subject, graded yes or no,
//                    by bp2's scoreboard rules, aggregated per due day in the database. Brier of the site's own shown
//                    chance (detail.ours) and of the stored price, the gap ours minus the price (above 0: the price was
//                    closer), its t and 95% interval clustered by due UTC day (CR1, bp2's clustered()). Rows closed with
//                    no yes or no (exchange void, Kalshi part-value 'scalar', the 120-day ceiling) are counted, never scored.
//   2. weeklyBtc     btc15 per ISO week: counts only, until its exchange comparison is judged (both of its registered
//                    entries say "counts only before the read").
//   3. registerView  every judged register entry with its verdict and date; every other entry only as "waiting until".
// No forward challenger's field and no learning-rule blend reaches this file: only ours, the price and the grade.
// Not advice; the price is never read into our chance.
//
// IMPORTS: type-only, so the node test runs this file.
import type { Verdict, VerdictState } from "../test-ledger.ts";

export const REGISTER_ID = "2026-12-27-sig17-weekly-scorecard-read";
/** The btc15 comparison whose verdict unseals its Brier (read at 500 pairs, or too few to tell on 2027-06-30). */
export const BTC_GATE_ID = "2026-12-26-bp4-btc15-exchange-quote-forward";
export const BTC_GATE_WORDS = "until its exchange comparison is read at 500 paired windows (2026-12-26-bp4-btc15-exchange-quote-forward), or on 2027-06-30 at the latest";
/** The groups the owner named, in this order; any other crowd group is listed after them. */
export const GROUPS = ["Props", "Weather", "Climate", "Economy"] as const;
/** A week reads only on at least this many rows over at least two due days; a reading needs |t| of 2 or more. */
export const READ_MIN = { rows: 30, days: 2, t: 2 } as const;
/**
 * audit29 (register 2026-12-28-audit29-weekly-scorecard-shown-wording): the word the page shows. A t clustered on G days
 * has G - 1 degrees of freedom: on two days |t| passes 2 by chance 30 times in 100. So a side is named only on 5 due days
 * or more, past Student's two-sided 5% point for that many days. The registered reading above is still computed.
 */
export const SHOWN_ID = "2026-12-28-audit29-weekly-scorecard-shown-wording";
export const SHOWN_MIN = { rows: 30, days: 5, t: { 5: 2.776, 6: 2.571, 7: 2.447 } as Readonly<Record<number, number>> } as const;

/** One crowd group's first rows on one due UTC day, summed in the database. sq* are sums of squared misses. */
export type DayAgg = { group: string; day: string; n: number; sqOurs: number; sqPrice: number; voided: number; waiting: number };
export type BtcDay = { day: string; graded: number; quoted: number; voided: number; waiting: number };

const DAY_MS = 86400_000;
const rd = (x: number, k = 4): number | null => (Number.isFinite(x) ? Math.round(x * 10 ** k) / 10 ** k : null);
const fin = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : 0);

/** The ISO week (Monday start) of a UTC day "YYYY-MM-DD": its label and its Monday and Sunday. Null for a bad day. */
export function isoWeek(day: string): { week: string; from: string; to: string } | null {
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) return null;
  const t = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  const dow = (new Date(t).getUTCDay() + 6) % 7; // Monday 0 .. Sunday 6
  const monday = t - dow * DAY_MS;
  const thursday = monday + 3 * DAY_MS;
  const year = new Date(thursday).getUTCFullYear();
  const jan4 = Date.UTC(year, 0, 4);
  const week1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY_MS;
  const n = Math.round((monday - week1) / (7 * DAY_MS)) + 1;
  const iso = (x: number) => new Date(x).toISOString().slice(0, 10);
  return { week: `${year}-W${String(n).padStart(2, "0")}`, from: iso(monday), to: iso(monday + 6 * DAY_MS) };
}

export type Reading = "the price closer" | "ours closer" | "no clear difference" | "too few to read";
export type WeekCell = {
  week: string; from: string; to: string; rows: number; days: number; voided: number; waiting: number;
  brierOurs: number | null; brierPrice: number | null; gap: number | null; t: number | null; ci95: [number, number] | null; reads: Reading;
};
/** A week as listed: the registered reading, and the word the page shows. */
export type ShownWeek = WeekCell & { shown: Reading };

/** Rows, due days and the unrounded gap, its clustered spread and t. */
function pooled(days: readonly DayAgg[]) {
  const scored = days.filter((d) => d.n > 0);
  const n = scored.reduce((a, d) => a + d.n, 0);
  const so = scored.reduce((a, d) => a + fin(d.sqOurs), 0);
  const sp = scored.reduce((a, d) => a + fin(d.sqPrice), 0);
  const m = n ? (so - sp) / n : 0;
  const G = scored.length;
  let se: number | null = null;
  if (G >= 2) {
    let s = 0;
    for (const d of scored) s += (fin(d.sqOurs) - fin(d.sqPrice) - d.n * m) ** 2;
    se = Math.sqrt((G / (G - 1)) * s) / n;
  }
  return { n, G, so, sp, m, se, t: se != null && se > 0 ? m / se : null };
}

/** The word the page shows for one week's due days (SHOWN_MIN). */
export function shownWord(days: readonly DayAgg[]): Reading {
  const { n, G, t } = pooled(days);
  const need = SHOWN_MIN.t[G];
  if (n < SHOWN_MIN.rows || G < SHOWN_MIN.days || need == null || t == null) return "too few to read";
  return t >= need ? "the price closer" : t <= -need ? "ours closer" : "no clear difference";
}

/**
 * The cell of a set of due days: bp2's score() on the same rows, from per-day sums. The mean paired difference m is
 * (sum sqOurs - sum sqPrice) / n; CR1 with one cluster per due day: se = sqrt(G / (G - 1) * sum_g (S_g - n_g m)^2) / n.
 */
export function cellOf(days: readonly DayAgg[]): Omit<WeekCell, "week" | "from" | "to"> {
  const { n, G, so, sp, m, se, t: rawT } = pooled(days);
  const voided = days.reduce((a, d) => a + fin(d.voided), 0);
  const waiting = days.reduce((a, d) => a + fin(d.waiting), 0);
  if (!n) return { rows: 0, days: 0, voided, waiting, brierOurs: null, brierPrice: null, gap: null, t: null, ci95: null, reads: "too few to read" };
  const t = rawT != null ? rd(rawT, 2) : null;
  const lo = se != null ? rd(m - 1.96 * se) : null;
  const hi = se != null ? rd(m + 1.96 * se) : null;
  const reads: Reading = n < READ_MIN.rows || G < READ_MIN.days || t == null ? "too few to read" : t >= READ_MIN.t ? "the price closer" : t <= -READ_MIN.t ? "ours closer" : "no clear difference";
  return { rows: n, days: G, voided, waiting, brierOurs: rd(so / n), brierPrice: rd(sp / n), gap: rd(m), t, ci95: lo != null && hi != null ? [lo, hi] : null, reads };
}

export type GroupCard = { group: string; named: boolean; total: Omit<WeekCell, "week" | "from" | "to">; weeks: ShownWeek[] };

/** Per group, newest week first, every week from the group's first due day to `now`'s week (empty weeks included). */
export function weeklyGroups(days: readonly DayAgg[], now: number): GroupCard[] {
  const byGroup = new Map<string, DayAgg[]>();
  for (const d of days) if (isoWeek(d.day)) byGroup.set(d.group, [...(byGroup.get(d.group) ?? []), d]);
  const order = [...GROUPS.filter((g) => byGroup.has(g)), ...[...byGroup.keys()].filter((g) => !(GROUPS as readonly string[]).includes(g)).sort()];
  // A named group with no row at all is still listed, so the page says so instead of leaving it out.
  for (const g of GROUPS) if (!order.includes(g)) order.splice(GROUPS.indexOf(g), 0, g);
  const nowWeek = isoWeek(new Date(now).toISOString().slice(0, 10));
  return order.map((group) => {
    const rows = byGroup.get(group) ?? [];
    const weeks = new Map<string, { from: string; to: string; days: DayAgg[] }>();
    for (const d of rows) {
      const w = isoWeek(d.day)!;
      const was = weeks.get(w.week) ?? { from: w.from, to: w.to, days: [] };
      was.days.push(d);
      weeks.set(w.week, was);
    }
    // Fill the empty weeks between the first and `now`'s week (or the last row's week, if later), so a week with no
    // graded row reads as such instead of vanishing.
    const firstDay = rows.map((d) => d.day).sort()[0];
    if (firstDay && nowWeek) {
      const lastFrom = [...weeks.values()].map((w) => w.from).sort().at(-1)!;
      const end = Math.max(Date.parse(`${nowWeek.from}T00:00:00Z`), Date.parse(`${lastFrom}T00:00:00Z`));
      for (let t = Date.parse(`${isoWeek(firstDay)!.from}T00:00:00Z`); t <= end; t += 7 * DAY_MS) {
        const w = isoWeek(new Date(t).toISOString().slice(0, 10))!;
        if (!weeks.has(w.week)) weeks.set(w.week, { from: w.from, to: w.to, days: [] });
      }
    }
    const list = [...weeks.entries()].sort((a, b) => (a[1].from < b[1].from ? 1 : -1)).map(([week, w]) => ({ week, from: w.from, to: w.to, ...cellOf(w.days), shown: shownWord(w.days) }));
    return { group, named: (GROUPS as readonly string[]).includes(group), total: cellOf(rows), weeks: list };
  });
}

/** How many weekly calls of one side the registered reading makes, and how many the shown word does not repeat. */
export function shownCalls(cards: readonly GroupCard[]): { called: number; changed: number; toTooFew: number; toNoClear: number } {
  const called = cards.flatMap((c) => c.weeks).filter((w) => w.reads === "the price closer" || w.reads === "ours closer");
  const changed = called.filter((w) => w.shown !== w.reads);
  return { called: called.length, changed: changed.length, toTooFew: changed.filter((w) => w.shown === "too few to read").length, toNoClear: changed.filter((w) => w.shown === "no clear difference").length };
}

export type BtcWeek = { week: string; from: string; to: string; graded: number; quoted: number; voided: number; waiting: number };
export type BtcCard = { sealed: boolean; why: string; total: Omit<BtcWeek, "week" | "from" | "to">; weeks: BtcWeek[] };

/** btc15 per ISO week of its window: counts only while sealed. */
export function weeklyBtc(days: readonly BtcDay[], gateState: VerdictState | null): BtcCard {
  const weeks = new Map<string, BtcWeek>();
  const total = { graded: 0, quoted: 0, voided: 0, waiting: 0 };
  for (const d of days) {
    const w = isoWeek(d.day);
    if (!w) continue;
    const c = weeks.get(w.week) ?? { week: w.week, from: w.from, to: w.to, graded: 0, quoted: 0, voided: 0, waiting: 0 };
    for (const k of ["graded", "quoted", "voided", "waiting"] as const) {
      c[k] += fin(d[k]);
      total[k] += fin(d[k]);
    }
    weeks.set(w.week, c);
  }
  const judged = gateState != null && gateState !== "open" && gateState !== "record";
  return {
    sealed: true,
    why: judged
      ? "The exchange comparison has been judged: its verdict and figures are on the Tests tab. This section keeps counts only."
      : `Counts only: the Bitcoin chance's misses against the outcome and against the exchange's price stay unread ${BTC_GATE_WORDS}.`,
    total,
    weeks: [...weeks.values()].sort((a, b) => (a.from < b.from ? 1 : -1)),
  };
}

// ------------------------------------------------------------------------------------------- 3. the register

export const JUDGED_STATES: readonly VerdictState[] = ["pass", "part", "fail", "too few", "void"];
const DATE = /(20\d\d-\d\d-\d\d)/;
/** Judge-date phrases a register entry or its ledger line uses, strongest first. */
const JUDGE_PATTERNS: readonly RegExp[] = [
  /judged\s+(?:once|ONCE)?,?\s*(?:on or after|on)\s+(20\d\d-\d\d-\d\d)/i,
  /(?:read|scored|graded|judged)\s+(?:once\s+)?on or after\s+(20\d\d-\d\d-\d\d)/i,
  /is judged on\s+(20\d\d-\d\d-\d\d)/i,
];
/** Date keys a results file states its own run under, in this order. */
export const FILE_DATE_KEYS = ["generatedAt", "ranAt", "scoredAt", "readAt", "at", "generated"] as const;

export type RegisterLite = { id: string; registered?: unknown; judgeOn?: unknown; [k: string]: unknown };
export type VerdictLite = { verdict: Verdict; state: VerdictState; name: string | null; said: string | null; file: string | null };

/** The judge date an unjudged entry states (its judgeOn, else its ledger line, else its pass rule, else anywhere), after its registration. */
export function judgeDateOf(e: RegisterLite, said: string | null): string | null {
  const reg = typeof e.registered === "string" ? e.registered : "";
  const ok = (d: string | null | undefined) => (d && DATE.test(d) && Number.isFinite(Date.parse(`${d.slice(0, 10)}T00:00:00Z`)) && d.slice(0, 10) > reg ? d.slice(0, 10) : null);
  if (typeof e.judgeOn === "string" && ok(e.judgeOn)) return ok(e.judgeOn);
  const texts = [said ?? "", typeof e.passRule === "string" ? e.passRule : "", JSON.stringify(e)];
  for (const text of texts) {
    for (const re of JUDGE_PATTERNS) {
      const m = text.match(re);
      if (m && ok(m[1])) return ok(m[1]);
    }
  }
  return null;
}

/** From the collector's verdict changes (newest first or any order): per id, the time it first changed into the verdict it holds now. */
export function seenJudged(flips: ReadonlyArray<{ id: string; from: string | null; to: string; at: string }>, now: ReadonlyMap<string, Verdict>): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of flips) {
    if (!f || typeof f.id !== "string" || typeof f.at !== "string") continue;
    if (now.get(f.id) !== f.to) continue;
    const was = out.get(f.id);
    if (!was || f.at < was) out.set(f.id, f.at);
  }
  return out;
}

/** The date a results export states, at its top level or one level down (YYYY-MM-DD), else null. */
export function fileDateOf(obj: unknown): string | null {
  const at = (o: unknown): string | null => {
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    for (const k of FILE_DATE_KEYS) {
      const v = (o as Record<string, unknown>)[k];
      if (typeof v === "string" && DATE.test(v) && Number.isFinite(Date.parse(v.slice(0, 10)))) return v.match(DATE)![1];
    }
    return null;
  };
  const top = at(obj);
  if (top) return top;
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    for (const v of Object.values(obj as Record<string, unknown>)) {
      const d = at(v);
      if (d) return d;
    }
  }
  return null;
}

export type DateFrom = "verdict change seen" | "results file" | "registered";
export type JudgedItem = { id: string; name: string; verdict: Verdict; date: string | null; dateFrom: DateFrom | null; week: string | null };
export type WaitingItem = { id: string; name: string; verdict: Verdict; until: string | null; words: string };
export type RegisterView = {
  entries: number; judged: number; records: number; waiting: number; withDate: number;
  byVerdict: Record<string, number>;
  judgedByWeek: Array<{ week: string; from: string; to: string; items: JudgedItem[] }>;
  undated: JudgedItem[];
  waitingList: WaitingItem[];
};

const nameOf = (e: RegisterLite, v: VerdictLite) => {
  if (v.name) return v.name;
  const c = typeof e.claim === "string" ? e.claim.trim() : "";
  const first = c.match(/^(.+?[.?!])(?:\s|$)/)?.[1] ?? c;
  return (first || e.id).slice(0, 220);
};

/**
 * The register as the scorecard shows it: judged entries by the ISO week of their date; the rest as waiting. An entry's
 * date: when the collector's verdict snapshot first saw it change into its judged verdict (`seen`, id to ISO time), else
 * the date its results file states (`file`, id to day), else its registered date; each is marked with where it came from.
 */
export function registerView(entries: readonly RegisterLite[], verdicts: ReadonlyMap<string, VerdictLite>, dates: { file: Readonly<Record<string, string>>; seen?: ReadonlyMap<string, string> }, now?: number): RegisterView {
  const today = now != null && Number.isFinite(now) ? new Date(now).toISOString().slice(0, 10) : null;
  const judged: JudgedItem[] = [];
  const waitingList: WaitingItem[] = [];
  const byVerdict: Record<string, number> = {};
  let records = 0;
  for (const e of entries) {
    const v = verdicts.get(e.id);
    if (!v) continue;
    byVerdict[v.verdict] = (byVerdict[v.verdict] ?? 0) + 1;
    if (v.state === "record" || v.state === "closed") { // closed: neither judged nor waiting (algo30)
      records++;
      continue;
    }
    if ((JUDGED_STATES as readonly string[]).includes(v.state)) {
      const day = (x: unknown) => (typeof x === "string" && DATE.test(x) && isoWeek(x.match(DATE)![1]) ? x.match(DATE)![1] : null);
      const seen = day(dates.seen?.get(e.id));
      const fd = day(dates.file[e.id]);
      const reg = day(e.registered);
      const date = seen ?? fd ?? reg;
      const dateFrom: DateFrom | null = seen ? "verdict change seen" : fd ? "results file" : reg ? "registered" : null;
      judged.push({ id: e.id, name: nameOf(e, v), verdict: v.verdict, date, dateFrom, week: date ? isoWeek(date)?.week ?? null : null });
      continue;
    }
    const until = judgeDateOf(e, v.said);
    // A judge date already passed with no verdict yet is still waiting: it is never shown as a result.
    const words = !until ? "waiting until its registered read (no fixed date)" : today && until < today ? `waiting until ${until} (that date has passed; the read is due)` : `waiting until ${until}`;
    waitingList.push({ id: e.id, name: nameOf(e, v), verdict: v.verdict, until, words });
  }
  const weeks = new Map<string, { week: string; from: string; to: string; items: JudgedItem[] }>();
  for (const j of judged) {
    if (!j.date) continue;
    const w = isoWeek(j.date)!;
    const c = weeks.get(w.week) ?? { ...w, items: [] };
    c.items.push(j);
    weeks.set(w.week, c);
  }
  for (const w of weeks.values()) w.items.sort((a, b) => (a.date! < b.date! ? 1 : a.date! > b.date! ? -1 : a.id < b.id ? -1 : 1));
  waitingList.sort((a, b) => (a.until && b.until ? (a.until < b.until ? -1 : a.until > b.until ? 1 : a.id < b.id ? -1 : 1) : a.until ? -1 : b.until ? 1 : a.id < b.id ? -1 : 1));
  return {
    entries: entries.length, judged: judged.length, records, waiting: waitingList.length, withDate: waitingList.filter((w) => w.until).length, byVerdict,
    judgedByWeek: [...weeks.values()].sort((a, b) => (a.from < b.from ? 1 : -1)),
    undated: judged.filter((j) => !j.date),
    waitingList,
  };
}

// ------------------------------------------------------------------------------------------- display words

/** A Brier or gap for the page: three decimals, a sign on the gap, an en dash for none. Never NaN or undefined. */
export const fmtScore = (x: number | null | undefined, signed = false): string => {
  if (x == null || !Number.isFinite(x)) return "–";
  const s = x.toFixed(3);
  return signed && x > 0 ? `+${s}` : s === "-0.000" ? "0.000" : s;
};
export const fmtT = (t: number | null | undefined): string => (t == null || !Number.isFinite(t) ? "–" : t.toFixed(1));

/** One plain line for a group: its newest week that reads, and the all-weeks gap. */
/** The Monday of the week that holds every Climate row the group's old name covered (bp12, research/bp12/audit.md). */
const CLIMATE_OLD_WEEK = "2026-11-30";
/** What the Climate line's rows are, while no later one is graded: Weather's own first day, before the station correction. */
function climateNote(c: GroupCard): string {
  if (c.group !== "Climate" || !c.total.rows || c.weeks.some((w) => w.rows > 0 && w.from > CLIMATE_OLD_WEEK)) return "";
  return " These are temperature contracts from the record's first day, 29 November, before our station correction; a few days cannot prove a gap.";
}

export function groupLine(c: GroupCard): string {
  if (!c.total.rows) return `${c.group}: no graded row yet${c.total.waiting ? ` (${c.total.waiting.toLocaleString("en-US")} waiting)` : ""}.`;
  const tot = `all weeks ${c.total.rows.toLocaleString("en-US")} graded, ours ${fmtScore(c.total.brierOurs)} against the price's ${fmtScore(c.total.brierPrice)} (gap ${fmtScore(c.total.gap, true)}, t ${fmtT(c.total.t)})`;
  const last = c.weeks.find((w) => w.rows > 0);
  const lastWords = last ? `latest graded week ${last.week}: ${last.shown}` : "";
  return `${c.group}: ${tot}${lastWords ? `; ${lastWords}` : ""}.${climateNote(c)}`;
}

// ------------------------------------------------------------------------------------------- the page's slice

export const PAGE = { weeks: 8, judgedWeeks: 2, waitingShown: 10 } as const;

/** What the Track record tab draws: the newest weeks, the newest judged weeks and the next dated waits, with counts. */
export function pageSlice<T extends { groups: GroupCard[]; btc15: BtcCard; register: RegisterView; readAt: string; rule: string; notes: string[] }>(card: T) {
  const r = card.register;
  return {
    readAt: card.readAt,
    rule: card.rule,
    notes: card.notes,
    groups: card.groups.map((g) => ({ ...g, weeks: g.weeks.slice(0, PAGE.weeks), olderWeeks: Math.max(0, g.weeks.length - PAGE.weeks) })),
    btc15: { ...card.btc15, weeks: card.btc15.weeks.slice(0, PAGE.weeks) },
    register: {
      entries: r.entries, judged: r.judged, records: r.records, waiting: r.waiting, withDate: r.withDate, byVerdict: r.byVerdict,
      judgedByWeek: r.judgedByWeek.slice(0, PAGE.judgedWeeks),
      // Older weeks as counts by verdict only, so the page does not list the whole register.
      olderWeeks: r.judgedByWeek.slice(PAGE.judgedWeeks).map((w) => ({ week: w.week, from: w.from, to: w.to, count: w.items.length, byVerdict: Object.entries(w.items.reduce<Record<string, number>>((a, i) => ((a[i.verdict] = (a[i.verdict] ?? 0) + 1), a), {})).sort((x, y) => y[1] - x[1]) })),
      undated: r.undated.length,
      nextWaiting: r.waitingList.filter((w) => w.until).slice(0, PAGE.waitingShown),
    },
  };
}
export type ScorecardPage = ReturnType<typeof pageSlice>;
