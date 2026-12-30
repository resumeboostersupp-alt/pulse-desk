// audit32: at which end of its day a daily "close" was really taken (rule: 2026-12-30-audit32-price-clock-rule).
// Yahoo's finished daily bar of a currency pair carries, on most days since 2010, a close from the START of that London
// day. Its open, high and low belong to the day, so the end of day D is read as the open of the next bar. Pure.

/** One daily bar, oldest first in a list. */
export type OBar = { o: number; h: number; l: number; c: number };

export const CLOCK = {
  /** Finished bars looked at, newest last; bars with one price all day say nothing and are left out. */
  window: 60,
  /** Under this many usable bars the series is "too few to say". */
  least: 20,
  /** A close within this share of the day's own range of the open counts as "at the open". */
  near: 0.05,
  /** Share of days at the open from which a close may be the day's start; a real close gives about 0.05. Some real closes */
  /** of markets quoted in coarse steps reach it too, so the change must also go with the day before at least this closely. */
  atOpen: 0.5,
  withIt: 0.7,
  /** Or, whatever the open says: the change goes with the day before at least this closely, and by this much more than with its own day. */
  yesterday: 0.9,
  lead: 0.5,
} as const;

export type ClockSeen = {
  /** Usable bars. */
  n: number;
  /** Share of them whose close lies at their own open. */
  atOpen: number | null;
  /** How the close's daily change goes, by rank, with the change from open to open of the day before, and of its own day. */
  withYesterday: number | null;
  withToday: number | null;
  says: "end" | "start" | "too few";
};

const corr = (x: readonly number[], y: readonly number[]): number | null => {
  const n = x.length;
  if (n < CLOCK.least) return null;
  const a = x.reduce((s, v) => s + v, 0) / n, b = y.reduce((s, v) => s + v, 0) / n;
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) { xy += (x[i] - a) * (y[i] - b); xx += (x[i] - a) ** 2; yy += (y[i] - b) ** 2; }
  return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : null;
};
/** Places in order (ties share the middle place), so one jump cannot carry the figure. */
const places = (x: readonly number[]): number[] => {
  const by = x.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]), out = new Array<number>(x.length);
  for (let i = 0; i < by.length; ) {
    let j = i;
    while (j + 1 < by.length && by[j + 1][0] === by[i][0]) j++;
    for (let k = i; k <= j; k++) out[by[k][1]] = (i + j) / 2;
    i = j + 1;
  }
  return out;
};
const round = (x: number | null) => (x == null ? null : Math.round(x * 100) / 100);
const good = (b: OBar | undefined): b is OBar => !!b && [b.o, b.h, b.l, b.c].every((x) => Number.isFinite(x) && x > 0);

/** What a list of FINISHED daily bars says about the moment of its closes. */
export function clockOf(all: readonly OBar[]): ClockSeen {
  const bars = all.slice(-CLOCK.window - 2);
  const usable = bars.slice(-CLOCK.window).filter((b) => good(b) && b.h > b.l);
  const n = usable.length;
  if (n < CLOCK.least) return { n, atOpen: null, withYesterday: null, withToday: null, says: "too few" };
  const atOpen = usable.filter((b) => Math.abs(b.c - b.o) <= CLOCK.near * (b.h - b.l)).length / n;
  const r: number[] = [], before: number[] = [], own: number[] = [];
  for (let i = 1; i + 1 < bars.length; i++) {
    const [a, b, c] = [bars[i - 1], bars[i], bars[i + 1]];
    if (![a, b, c].every((x) => good(x) && x.h > x.l)) continue;
    r.push(Math.log(b.c / a.c));
    before.push(Math.log(b.o / a.o));
    own.push(Math.log(c.o / b.o));
  }
  const ranked = places(r), withYesterday = corr(ranked, places(before)), withToday = corr(ranked, places(own));
  if (withYesterday == null || withToday == null) return { n, atOpen: round(atOpen), withYesterday: null, withToday: null, says: "too few" };
  const start = (atOpen >= CLOCK.atOpen && withYesterday >= CLOCK.withIt) || (withYesterday >= CLOCK.yesterday && withYesterday - withToday >= CLOCK.lead);
  return { n, atOpen: round(atOpen), withYesterday: round(withYesterday), withToday: round(withToday), says: start ? "start" : "end" };
}

/** Where the site keeps what each chart said (clocks.server.ts). */
export const CLOCKS_KEY = "price-clocks";
/** Series other than currencies whose close is not from the end of the day, seen in the last week. */
export const CLOCK_ALARM_SQL = `select count(*)::int as bad, string_agg(k || ' (' || lower(v->>'kind') || ')', ', ' order by k) as which
  from kv, lateral jsonb_each(value) as e(k, v) where key = '${CLOCKS_KEY}' and v->>'says' = 'start' and v->>'kind' <> 'CURRENCY' and (v->>'at')::timestamptz > now() - interval '7 days'`;
