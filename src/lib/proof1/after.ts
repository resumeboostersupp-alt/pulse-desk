// proof1 (register 2027-01-01-proof1-what-happened-to-our-picks): what a price did after a pick, rises and falls by the same marks. The
// first of two programs; the sums are written out in research/proof/rules.md, and research/proof/second/after.py does them again. Pure:
// it is given prices and fetches none. In round 1 it has only ever seen made-up ones (made-up.ts).
export const WINDOWS = [1, 5, 21, 63] as const;
export type Window = (typeof WINDOWS)[number];
export const LINE: Readonly<Record<Window, number>> = { 1: 0.15, 5: 0.25, 21: 0.4, 63: 0.75 };
/** The same size the other way: the fall that takes that rise to make good. */
export const downLine = (h: Window): number => 1 / (1 + LINE[h]) - 1;
export const SPLIT_SIZES = [2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 30, 40, 50] as const;
const NEAR = 1e-9, WAIT_MS = 30 * 60_000, AFTER = 5;

export type Input = {
  sessions: Array<{ day: string; opens: string }>; through: string; openChecked: boolean; payoutsHeld: boolean;
  prices: Record<string, Record<string, [number | null, number | null]>>;
  splits: Array<[string, string, number]>; payouts: Array<[string, string, number]>; renames: Array<[string, string, string]>;
  taken: Array<[string, string]>; ends: Array<[string, string, string | null]>; real: Array<[string, string]>;
  picks: Array<{ list: string; symbol: string; written: string; price: number | null }>;
};
export type At = [change: number, day: string];
export type Span = { over: boolean; end: [number | null, string | null]; up: string | null; down: string | null; plainDown: string | null; first: "up" | "down" | null; gaveBack: boolean; doubt: boolean; stopped: boolean; nothing: boolean };
export type Followed = {
  list: string; symbol: string; state: "followed" | "not bought" | "waiting"; gone: string | null; start: { day: string; price: number; at: "open" | "close" } | null; page: number | null;
  best: At | null; worst: At | null; newest: At | null; doubt: string[]; windows: Record<Window, Span> | null;
};
export type Row = Record<"picks" | "notBought" | "waiting" | "tooEarly" | "doubt" | "n" | "up" | "down" | "plainDown" | "both" | "upFirst" | "neither" | "gaveBack" | "stopped" | "downAtNothing" | "alreadyUp" | "alreadyDown" | "stocks" | "stocksUp" | "stocksDown", number>;

const held = (x: number | null | undefined): x is number => x != null && Number.isFinite(x) && x > 0;

function follow(x: Input, p: Input["picks"][number]): Followed {
  const since = p.written.slice(0, 10), lastOver = x.sessions.reduce((k, s, i) => (s.day <= x.through ? i : k), -1);
  const renames = x.renames.filter((r) => r[2] > since).sort((a, b) => (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
  const nameOn = (day: string): string => renames.reduce((n, [from, to, d]) => (d <= day && from === n ? to : n), p.symbol);
  let gone: string | null = null, why: string | null = null;
  for (const [s, day, reason] of [...x.ends, ...x.taken.map(([s, d]): [string, string, null] => [s, d, null])])
    if (day > since && nameOn(day) === s && (gone == null || day < gone)) { gone = day; why = reason; }
  const quote = (day: string) => (gone != null && day >= gone ? undefined : x.prices[nameOn(day)]?.[day]);
  const out: Followed = { list: p.list, symbol: p.symbol, state: "waiting", gone: gone != null && gone <= x.through ? gone : null, start: null, page: p.price, best: null, worst: null, newest: null, doubt: [], windows: null };

  const f = x.sessions.findIndex((s) => Date.parse(s.opens) >= Date.parse(p.written) + WAIT_MS);
  if (f < 0) return out;
  let b = -1;
  for (let i = f; i <= f + AFTER && i <= lastOver; i++) {
    const day = x.sessions[i].day, q = quote(day);
    if (gone != null && day >= gone) { out.state = "not bought"; return out; }
    if (x.openChecked && held(q?.[0])) out.start = { day, price: q![0]!, at: "open" };
    else if (held(q?.[1])) out.start = { day, price: q![1]!, at: "close" };
    if (out.start) { b = i; break; }
  }
  if (!out.start) { if (f + AFTER <= lastOver) out.state = "not bought"; return out; }
  out.state = "followed";
  const bought = out.start, i0 = bought.at === "open" ? b : b + 1;

  // Every close since, on the share count of the first price.
  const mine = <T extends [string, string, ...unknown[]]>(rows: readonly T[], day: string) => rows.filter((r) => r[1] > bought.day && r[1] <= day && nameOn(r[1]) === r[0]);
  const factor = (day: string) => mine(x.splits, day).reduce((k, r) => k * r[2], 1);
  const closes = new Map<number, { day: string; change: number; doubt: boolean }>();
  let before = bought.price;
  for (let i = i0; i <= lastOver; i++) {
    const day = x.sessions[i].day, c = quote(day)?.[1];
    if (!held(c)) continue;
    const price = c * factor(day), paid = x.payoutsHeld ? mine(x.payouts, day).reduce((s, r) => s + r[2] * factor(r[1]), 0) : 0;
    const step = Math.max(price, before) / Math.min(price, before);
    const doubt = SPLIT_SIZES.some((k) => step >= 0.98 * k && step <= 1.02 * k) && !x.real.some((r) => r[1] === day && r[0] === nameOn(day));
    closes.set(i, { day, change: (price + paid) / bought.price - 1, doubt });
    if (doubt) out.doubt.push(day);
    before = price;
  }
  for (const c of closes.values()) {
    if (!out.best || c.change > out.best[0]) out.best = [c.change, c.day];
    if (!out.worst || c.change < out.worst[0]) out.worst = [c.change, c.day];
    out.newest = [c.change, c.day];
  }

  const goneBy = (i: number) => gone != null && x.sessions[i].day >= gone;
  const span = (h: Window): Span => {
    const last = i0 + h - 1;
    let over = false, stopped = false, unknown = false, to = Math.min(last, lastOver);
    if (last <= lastOver) {
      if (goneBy(last)) { over = stopped = true; unknown = why == null; }
      else if (closes.has(last)) over = true;
      else {
        for (let i = last + 1; i <= last + AFTER && i <= lastOver && !over; i++) {
          if (goneBy(i)) { over = stopped = true; unknown = why == null; }
          else if (closes.has(i)) { over = true; to = i; }
        }
        if (!over && last + AFTER <= lastOver) over = stopped = unknown = true;
      }
    }
    const inside = [...closes].filter(([i]) => i <= to).map(([, c]) => c), end = inside[inside.length - 1];
    const firstDay = (hit: (c: number) => boolean) => inside.find((c) => hit(c.change))?.day ?? null;
    const up = firstDay((c) => c >= LINE[h] - NEAR), down = firstDay((c) => c <= downLine(h) + NEAR);
    return {
      over, end: over ? (end ? [end.change, end.day] : [0, null]) : [null, null], up, down, plainDown: firstDay((c) => c <= -LINE[h] + NEAR),
      first: up && down ? (up < down ? "up" : "down") : null, gaveBack: over && up != null && end != null && end.change < LINE[h] / 2, doubt: inside.some((c) => c.doubt), stopped, nothing: stopped && unknown,
    };
  };
  out.windows = Object.fromEntries(WINDOWS.map((h) => [h, span(h)])) as Record<Window, Span>;
  return out;
}

function rowOf(ps: readonly Followed[], h: Window): Row {
  const at = ps.flatMap((p) => (p.windows ? [{ s: p.symbol, w: p.windows[h] }] : [])), sure = at.filter((a) => a.w.over && !a.w.doubt), open = at.filter((a) => !a.w.over && !a.w.doubt);
  const many = (xs: typeof at, is: (w: Span) => boolean) => xs.filter((a) => is(a.w)).length, stocks = (xs: typeof at) => new Set(xs.map((a) => a.s)).size;
  return {
    picks: ps.length, notBought: ps.filter((p) => p.state === "not bought").length, waiting: ps.filter((p) => p.state === "waiting").length, tooEarly: many(at, (w) => !w.over), doubt: many(at, (w) => w.over && w.doubt),
    n: sure.length, up: many(sure, (w) => w.up != null), down: many(sure, (w) => w.down != null), plainDown: many(sure, (w) => w.plainDown != null), both: many(sure, (w) => w.first != null), upFirst: many(sure, (w) => w.first === "up"),
    neither: many(sure, (w) => !w.up && !w.down), gaveBack: many(sure, (w) => w.gaveBack), stopped: many(sure, (w) => w.stopped), downAtNothing: many(sure, (w) => w.down != null || w.nothing),
    alreadyUp: many(open, (w) => w.up != null), alreadyDown: many(open, (w) => w.down != null), stocks: stocks(sure), stocksUp: stocks(sure.filter((a) => a.w.up)), stocksDown: stocks(sure.filter((a) => a.w.down)),
  };
}

export function after(x: Input): { picks: Followed[]; table: Record<string, Record<Window, Row>> } {
  const picks = x.picks.map((p) => follow(x, p));
  return { picks, table: Object.fromEntries([...new Set(picks.map((p) => p.list))].map((l) => [l, Object.fromEntries(WINDOWS.map((h) => [h, rowOf(picks.filter((p) => p.list === l), h)])) as Record<Window, Row>])) };
}
