// algo22: the arithmetic of 2026-12-14-catalysts5-calendar-forward. Which events are read is register entry
// 2026-12-29-algo22-catalysts-calendar-rows: the first 1,000 graded ones, a move of 25% being a stored MOVE of 0.25. Pure.
//   part 1   a type with 100 graded events that show a history figure: the share that moved lies inside the stored 95%
//            intervals averaged over its events.
//   part 2   earnings with a set-up score: the top fifth against the rest, z of 2 or more and 1.3 times the share.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { rd, type OnceCell } from "../algo11/cells.ts";
import { clusterZ, mhRatio, RULE } from "../catalysts5/study.ts";

export const calendarRule = { needs: 1000, endsOn: "2027-12-31", big: 0.25, perType: 100, z: 2, times: 1.3 } as const;
export type Written = { subject: string; slot: string; /** ms */ gradedAt: number };
export type CalendarEvent = Written & { kind: string; eventDate: string; move: number; price: number | null; share: number | null; interval: readonly [number, number] | null; topFifth: boolean | null };

export const slotParts = (slot: string) => { const [day, eventDate, kind] = slot.split(":"); return { day, eventDate, kind }; };
/** The newest day before the event on which the record was written at all. */
const newestBefore = (days: readonly string[], eventDate: string) => { let last: string | null = null; for (const d of days) if (d < eventDate) last = d; else break; return last; };
/** The graded events in the order they were graded, and how many had left the calendar before their day. `days` oldest first. */
export function inOrder<T extends Written>(rows: readonly T[], days: readonly string[]): { events: T[]; left: T[] } {
  const events: T[] = [], left: T[] = [];
  for (const r of rows) { const s = slotParts(r.slot); (newestBefore(days, s.eventDate) === s.day ? events : left).push(r); }
  events.sort((a, b) => a.gradedAt - b.gradedAt || (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : a.slot < b.slot ? -1 : 1));
  return { events, left };
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const hit = (e: CalendarEvent) => (e.move >= calendarRule.big ? 1 : 0);
export function calibration(events: readonly CalendarEvent[]) {
  return [...new Set(events.map((e) => e.kind))].sort().map((kind) => {
    const all = events.filter((e) => e.kind === kind), shown = all.filter((e) => e.share != null && e.interval != null);
    const observed = mean(shown.map(hit)), lo = mean(shown.map((e) => e.interval![0])), hi = mean(shown.map((e) => e.interval![1]));
    const word = all.length < calendarRule.perType ? "TOO FEW TO TELL" : !shown.length ? "NO FIGURE WAS SHOWN" : shown.length < calendarRule.perType ? "TOO FEW TO TELL" : observed! >= lo! && observed! <= hi! ? "PASSES" : "DID NOT PASS";
    return { kind, graded: all.length, withFigure: shown.length, observed, shown: mean(shown.map((e) => e.share!)), lo, hi, word };
  });
}
export function ranking(events: readonly CalendarEvent[]) {
  const e = events.filter((x) => x.kind === "earnings" && x.topFifth != null), top = e.filter((x) => x.topFifth), rest = e.filter((x) => !x.topFifth);
  const a = mean(top.map(hit)), b = mean(rest.map(hit)), p = mean(e.map(hit)), se = p != null && top.length && rest.length ? Math.sqrt(p * (1 - p) * (1 / top.length + 1 / rest.length)) : 0;
  const z = a != null && b != null && se > 0 ? (a - b) / se : null;
  return { top: top.length, rest: rest.length, shareTop: a, shareRest: b, z, word: z == null ? "TOO FEW TO TELL" : z >= calendarRule.z && a! >= calendarRule.times * b! ? "PASSES" : "DID NOT PASS" };
}
export function calendarCell(events: readonly CalendarEvent[]): OnceCell {
  const cal = calibration(events), rank = ranking(events);
  return {
    rows: events.length, dueDays: new Set(events.map((e) => e.eventDate)).size, meanD: rd(rank.shareTop != null && rank.shareRest != null ? rank.shareTop - rank.shareRest : null, 6), t: null, z: rd(rank.z, 4), halves: [], p: null,
    enough: events.length >= calendarRule.needs, barsOk: rank.word === "PASSES" && cal.every((c) => c.word !== "DID NOT PASS"),
    own: { ...Object.fromEntries(cal.map((c) => [`history figure, ${c.kind}`, c.word])), "top fifth by set-up score": rank.word },
  };
}

/** Part 2 against equally volatile stocks (2026-12-14-m9-catalysts5-vol-companion). `tercile`: 1 to 3 on the event's day, 0 not known. It changes no verdict. */
export function companion(events: readonly CalendarEvent[], tercile: (e: CalendarEvent) => number) {
  const S = RULE.setup, band = (p: number | null) => (p == null || p < 1 ? 0 : p < 5 ? 1 : p < 10 ? 2 : 3);
  const items = events.filter((e) => e.kind === "earnings" && e.topFifth != null).map((e) => ({ w: e.topFifth === true, hit: hit(e), band: band(e.price) * 4 + tercile(e), day: e.eventDate, terc: tercile(e) }));
  const without = items.filter((x) => !x.w), withG = items.filter((x) => x.w), months = new Map<string, { o: number; e: number }>();
  for (const x of withG) {
    const g = without.filter((y) => y.band === x.band);
    if (!g.length) continue;
    const m = months.get(x.day.slice(0, 7)) ?? { o: 0, e: 0 };
    m.o += x.hit; m.e += g.filter((y) => y.hit).length / g.length; months.set(x.day.slice(0, 7), m);
  }
  const days = items.map((x) => x.day).sort(), med = days[days.length >> 1] ?? "", halves = [items.filter((x) => x.day < med), items.filter((x) => x.day >= med)].map(mhRatio), ratio = mhRatio(items), z = months.size ? clusterZ(months) : null;
  const enough = withG.length >= S.nWith && without.length >= S.nWithout;
  return {
    registerId: "2026-12-14-m9-catalysts5-vol-companion", note: "beside the verdict, never in place of it", top: withG.length, rest: without.length, ratio: rd(ratio, 3), z: rd(z, 3), halves: halves.map((h) => rd(h, 3)),
    topTercile: items.filter((x) => x.terc === 3).length, noVolatility: items.filter((x) => x.terc === 0).length,
    word: !enough ? "TOO FEW TO TELL" : (ratio ?? 0) >= S.ratio && (z ?? 0) >= S.z && halves.every((h) => (h ?? 0) >= S.halfRatio) ? "PASSES" : "DID NOT PASS",
  };
}
