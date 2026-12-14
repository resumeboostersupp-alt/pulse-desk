// The price path of one bet, read for what a bettor asks first (betsnext stage C, 2026-12-14): when did it move most,
// and what had the site stored for that day. Timing only: a story on the day of a move is never said to have caused it.
// Pure; the drawer (bet-detail.tsx) calls it with the month of prices the exchange gave and the catalysts it holds.

const num = (x: unknown): number | null => {
  const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) ? v : null;
};

/** Kalshi candlestick volume (contracts traded in the candle), by its end time in seconds. Both `volume` and `volume_fp` are read. */
export function candleVolumes(body: unknown): Map<number, number> {
  const list = (body as { candlesticks?: unknown } | null)?.candlesticks;
  const out = new Map<number, number>();
  for (const c of Array.isArray(list) ? (list as Array<Record<string, unknown> | null>) : []) {
    if (!c) continue;
    const t = num(c.end_period_ts);
    const v = num(c.volume_fp) ?? num(c.volume);
    if (t != null && v != null && v >= 0) out.set(t, v);
  }
  return out;
}

export type Move = { from: string; to: string; before: number; after: number; /** after less before, in chance (0.19 is 19 points). */ points: number };
const dayOf = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);

/** The largest change between one UTC day's last price and the next day's in the path (seconds, chance 0..1). null under two days or under a point of move. */
export function biggestMove(points: ReadonlyArray<{ t: number; p: number }>, minPoints = 0.01): Move | null {
  const byDay = new Map<string, number>();
  for (const x of [...points].filter((x) => x && Number.isFinite(x.t) && Number.isFinite(x.p)).sort((a, b) => a.t - b.t)) byDay.set(dayOf(x.t), x.p);
  const days = [...byDay.entries()];
  let best: Move | null = null;
  for (let i = 1; i < days.length; i++) {
    const d = days[i][1] - days[i - 1][1];
    if (Math.abs(d) >= minPoints - 1e-12 && (!best || Math.abs(d) > Math.abs(best.points))) best = { from: days[i - 1][0], to: days[i][0], before: days[i - 1][1], after: days[i][1], points: d };
  }
  return best;
}

export type MovedEvent = { id: string; title: string; source: string; date: string; session?: string | null; url?: string | null };
export type WhatMoved = { move: Move; events: MovedEvent[]; sentence: string };

const in100 = (p: number) => (p * 100).toFixed(p < 0.1 || p > 0.9 ? 1 : 0);
const when = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * "What moved it", in one line: the biggest day's move in the window and the stored stories and events whose reaction
 * day is that day (their session, else their date). It names timing only. null when the path is too short to tell.
 */
export function whatMoved(points: ReadonlyArray<{ t: number; p: number }>, events: readonly MovedEvent[]): WhatMoved | null {
  const move = biggestMove(points);
  if (!move) return null;
  const same = events.filter((e) => (e.session ?? e.date) === move.to);
  const pts = Math.abs(move.points * 100);
  const head = `Its biggest day in this window was ${when(move.to)}: ${move.points > 0 ? "up" : "down"} ${pts.toFixed(pts < 10 ? 1 : 0)} points, from ${in100(move.before)} to ${in100(move.after)} in 100.`;
  const tail = same.length
    ? ` The site has ${same.length} ${same.length === 1 ? "story or event" : "stories or events"} on the same day, which is timing, not proof that ${same.length === 1 ? "it" : "they"} moved it: ${same.slice(0, 3).map((e) => `"${e.title}" (${e.source})`).join("; ")}${same.length > 3 ? `; and ${same.length - 3} more` : ""}.`
    : " The site has nothing stored for that day, so it cannot say what came with the move.";
  return { move, events: same, sentence: head + tail };
}
