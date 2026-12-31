// audit34: the judge of two news tests, each read once on 2027-06-30 by /api/jobs?mode=looks:
//   2026-12-14-sentiment4-asset-ic      do three news signals rank the next 5 and 20 sessions' returns? (main cell: S1 at 5)
//   2026-12-14-sentiment4-event-study   do stocks go the way a headline's stance says, after costs? (main cell: all kinds at 5)
// Records written to 2027-05-31 only. The cells are the ones the entries' own code already works out (signals.ts, events.ts);
// the main cell is worked out a second time below by other sums, and where the two part nothing is kept. Its bars are held to
// the unrounded t. Counts only before the day. Store only.
import { studentUpper } from "../algo1/scan.ts";
import type { OnceCell } from "../algo11/cells.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import type { Sql } from "../db.ts";
import type { S3Day, S3Outcome } from "../sentiment3-day.ts";
import { EVENT_RULE, EVENTS_KIND, eventTally, type EventDay, type EventOutcome } from "../sentiment4/events.ts";
import { icCell, icReport, SIG_RULE, SIGNAL_DEFS, signalsOf, type SignalId } from "../sentiment4/signals.ts";

export const IC_ID = "2026-12-14-sentiment4-asset-ic", EVENT_ID = "2026-12-14-sentiment4-event-study";
export const NEWS_JUDGE = { on: "2027-06-30", writtenBy: "2027-05-31" } as const;
export type NewsDay = { rec: S3Day; out: S3Outcome | null };
export type StudyDay = { rec: EventDay; out: EventOutcome | null };
const json = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const DAY = 86_400_000;

type Main = { sessions: number; units: number; mean: number; t: number; halves: [number, number]; net: number };
const sums = (xs: readonly number[]) => { const n = xs.length, s = xs.reduce((a, x) => a + x, 0), q = xs.reduce((a, x) => a + x * x, 0), v = n > 1 ? (q - (s * s) / n) / (n - 1) : 0, cut = Math.floor(n / 2); return { mean: s / n, t: n > 2 && v > 1e-18 ? s / Math.sqrt(n * v) : NaN, halves: [mean(xs.slice(0, cut)), mean(xs.slice(cut))] as [number, number] }; };

/** S1 at 5 sessions again: a rank is one plus the smaller values and half the equal ones; the fifths are cut from one sorted list. */
export function icAgain(days: readonly NewsDay[]): Main {
  const ics: number[] = [], nets: number[] = [];
  let before: string[] | null = null, units = 0;
  for (const { rec, out } of days) {
    if (!out) continue;
    const xs = rec.rows.flatMap((r) => { const y = out.r5[r[0]]; return r[1] === "e" && r[11] % 2 === 1 && r[2] != null && typeof y === "number" && Number.isFinite(y) ? [{ s: r[0], v: r[2], y }] : []; });
    const n = xs.length;
    if (n < SIG_RULE.minNames) continue;
    const rank = (of: (x: (typeof xs)[number]) => number) => xs.map((x) => xs.reduce((a, o) => a + (of(o) < of(x) ? 1 : of(o) === of(x) ? 0.5 : 0), 0) - n / 2);
    const a = rank((x) => x.v), b = rank((x) => x.y), dot = (p: number[], q: number[]) => p.reduce((s, x, i) => s + x * (q[i] ?? 0), 0), size = Math.sqrt(dot(a, a) * dot(b, b));
    if (!(size > 0)) continue;
    units += n;
    ics.push(dot(a, b) / size);
    const list = xs.sort((p, q) => p.v - q.v || p.s.localeCompare(q.s)), k = Math.max(1, Math.trunc(n / 5)), top = list.slice(n - k), names = top.map((x) => x.s);
    const fresh = before === null ? 1 : names.filter((s) => !before!.includes(s)).length / k;
    before = names;
    nets.push(mean(top.map((x) => x.y)) - mean(list.slice(0, k).map((x) => x.y)) - 2 * SIG_RULE.cost.e * fresh);
  }
  return { sessions: ics.length, units, ...sums(ics), net: mean(nets) };
}
/** All five kinds at 5 sessions again, from one flat list of events. */
export function eventsAgain(days: readonly StudyDay[]): Main {
  const by = new Map<string, { n: number; s: number }>();
  for (const { rec, out } of days) rec.events.forEach((e, i) => {
    const c = out?.car["5"]?.[i];
    if (c == null || e[3] === 0) return;
    const g = by.get(rec.day) ?? { n: 0, s: 0 };
    g.n++; g.s += (e[3] === 1 ? c : -c) - 0.002;
    by.set(rec.day, g);
  });
  const xs = [...by.values()].map((g) => g.s / g.n), r = sums(xs);
  return { sessions: xs.length, units: [...by.values()].reduce((a, g) => a + g.n, 0), ...r, net: r.mean };
}

const near = (a: number | null, b: number, by: number) => (a == null ? !Number.isFinite(b) : Math.abs(a - b) <= by);
const rd = (x: number, k: number) => (Number.isFinite(x) ? Math.round(x * 10 ** k) / 10 ** k : null);
function cellOf(m: Main, enough: boolean, ok: boolean, theirs: string): OnceCell {
  const verdict = !enough ? "TOO FEW TO TELL" : ok ? "PASSES" : "DID NOT PASS";
  // Their word may differ in one case only: a t that reaches the bar by rounding. The unrounded one counts.
  if (theirs !== { "TOO FEW TO TELL": "too few to tell", PASSES: "passes", "DID NOT PASS": "does not pass" }[verdict] && Math.abs(m.t - SIG_RULE.passT) > 0.005) throw new Error("the two programs do not agree on the word");
  return { rows: m.units, dueDays: m.sessions, meanD: rd(m.mean, 6), t: rd(m.t, 3), z: null, halves: m.halves.map((h) => rd(h, 6)), p: Number.isFinite(m.t) ? studentUpper(m.t, m.sessions - 1) : null, enough, barsOk: enough && ok, own: { verdict } };
}
export function icMain(days: readonly NewsDay[], again = icAgain): OnceCell {
  const a = icReport(days).cells.find((c) => c.signal === "S1" && c.horizon === 5)!, b = again(days);
  if (a.sessions !== b.sessions || !near(a.meanIc, b.mean, 6e-5) || !near(a.t, b.t, 6e-3) || !near(a.spreadNet, b.net, 6e-5)) throw new Error("the two programs do not agree");
  return cellOf(b, b.sessions >= SIG_RULE.minSessions, b.mean > 0 && b.t >= SIG_RULE.passT && b.halves[0] > 0 && b.halves[1] > 0 && b.net > 0, a.verdict);
}
export function eventMain(days: readonly StudyDay[], again = eventsAgain): OnceCell {
  const a = eventTally(days)[0]!, b = again(days);
  if (a.events !== b.units || a.sessions !== b.sessions || !near(a.meanNet, b.mean, 6e-6) || !near(a.t, b.t, 6e-3)) throw new Error("the two programs do not agree");
  return cellOf(b, b.units >= EVENT_RULE.minEvents && b.sessions >= EVENT_RULE.minSessions, b.mean > 0 && b.t >= EVENT_RULE.passT, a.verdict);
}

/** The longest wait in days between one written day and the next, the end of the reading included. */
const longestGap = (days: readonly string[]) => days.reduce((m, d, i) => Math.max(m, (Date.parse(days[i + 1] ?? NEWS_JUDGE.writtenBy) - Date.parse(d)) / DAY), 0);

export function newsJudges(sql: Sql): OnceEntry[] {
  const news = async (): Promise<NewsDay[]> => (await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = 'sentiment3-day' and (detail->>'skipped') is null and slot <= ${NEWS_JUDGE.writtenBy} order by slot`).map((r) => {
    const o = r.outcome == null ? null : json<(Partial<S3Outcome> & { skipped?: string }) | null>(r.outcome);
    return { rec: json<S3Day>(r.detail), out: o && !o.skipped && o.r5 && o.r20 ? (o as S3Outcome) : null };
  });
  const study = async (): Promise<StudyDay[]> => (await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${EVENTS_KIND} and slot >= ${EVENT_RULE.firstDay} and slot <= ${NEWS_JUDGE.writtenBy} order by slot`).map((r) => ({ rec: json<EventDay>(r.detail), out: r.outcome == null ? null : json<EventOutcome>(r.outcome) }));
  const counts = (kind: string, note: string) => async () => {
    const [c] = await sql<{ units: number; graded: number }>`select count(*)::int as units, count(graded_at)::int as graded from estimates where kind = ${kind} and (detail->>'skipped') is null and slot <= ${NEWS_JUDGE.writtenBy}`;
    return { units: Number(c?.units ?? 0), graded: Number(c?.graded ?? 0), dueDays: Number(c?.graded ?? 0), note };
  };
  return [
    { id: IC_ID, date: NEWS_JUDGE.on, bar: "own", counts: counts("sentiment3-day", "units are sessions"), cell: async () => icMain(await news()), also: async () => {
      const days = await news(), sig = days.map((d, i) => ({ ...d, sig: signalsOf(d.rec, days.slice(Math.max(0, i - 30), i).map((x) => x.rec)) }));
      return { note: "main cell: S1 at 5 sessions; the others cannot lift it; a pass at 20 sessions counts days twice, so its t is too high", cells: icReport(days).cells, coins: (Object.keys(SIGNAL_DEFS) as SignalId[]).flatMap((s) => ([5, 20] as const).map((h) => icCell(sig, s, h, "c"))), recordsWithoutResults: days.filter((d) => !d.out).length, longestGapDays: longestGap(days.map((d) => d.rec.day)) };
    } },
    { id: EVENT_ID, date: NEWS_JUDGE.on, bar: "own", counts: counts(EVENTS_KIND, "units are sessions"), cell: async () => eventMain(await study()), also: async () => {
      const days = await study(), all = days.flatMap((d) => d.rec.events.map((e, i) => ({ day: d.rec.day, kind: e[1], missing: d.out != null && d.out.car["5"]?.[i] == null }))), graded = days.filter((d) => d.out).reduce((a, d) => a + d.rec.events.length, 0);
      const byMonth: Record<string, number> = {};
      for (const e of all) { const k = `${e.kind} ${e.day.slice(0, 7)}`; byMonth[k] = (byMonth[k] ?? 0) + 1; }
      return { note: "main cell: all kinds at 5 sessions; the others cannot lift it", cells: eventTally(days), byMonth, missingCloses: graded ? rd(all.filter((e) => e.missing).length / graded, 4) : null, longestGapDays: Object.fromEntries(EVENT_RULE.kinds.map((k) => [k, longestGap([...new Set(all.filter((e) => e.kind === k).map((e) => e.day))])])) };
    } },
  ];
}
