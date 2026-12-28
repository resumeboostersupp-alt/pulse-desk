// Register 2026-12-07-catalyst-window-forward, pure: which rows a session writes, how a row is graded, and the tally
// and verdict by the registered rule. The collector step and grader are in catalyst-window.server.ts.
import { earningsInsideWindow } from "./catalysts.ts";
import { nextSession } from "./nyse-calendar.ts";

export const WINDOW_RULE = Object.freeze({
  registerId: "2026-12-07-catalyst-window-forward",
  firstSession: "2026-12-07",
  endDay: "2027-12-31",
  judgeAt: 300,
  tooFewBelow: 100,
  spreadRatio: 1.25,
  tMin: 2,
  repeatSessions: 20,
  staleDays: 3,
});

export type WindowRow = {
  day: string;
  symbol: string;
  signal: string;
  horizon: number;
  earnings: "inside" | "outside" | "unknown";
  earningsDate: string | null;
  confirmed: boolean;
  /** Filled once, at grading. */
  r?: number | null;
  gradedAt?: string;
  noPrice?: boolean;
};

export type Named = { symbol: string; signal: string };

/** Holding window by signal: the breakout rules are graded over 60 sessions, everything else over 20. */
export const horizonOf = (signal: string) => (/^breakout/.test(signal) ? 60 : 20);

/** The n-th session after `day`. */
export function sessionAfter(day: string, n: number): string {
  let d = day;
  for (let k = 0; k < n; k++) d = nextSession(d);
  return d;
}

/**
 * The rows a session writes. `earnings(symbol)` gives the stored next-earnings date and whether the store is fresh
 * (null: never read). A pair written in the last 20 sessions is skipped.
 */
export function rowsFor(day: string, named: readonly Named[], earnings: (s: string) => { date: string | null; confirmed: boolean; fresh: boolean } | null, earlier: readonly WindowRow[]): WindowRow[] {
  const recent = new Map<string, string>();
  for (const r of earlier) {
    const k = `${r.symbol}|${r.signal}`;
    if (!recent.has(k) || recent.get(k)! < r.day) recent.set(k, r.day);
  }
  const out: WindowRow[] = [];
  const seen = new Set<string>();
  for (const n of named) {
    const k = `${n.symbol}|${n.signal}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const last = recent.get(k);
    if (last && sessionAfter(last, WINDOW_RULE.repeatSessions) > day) continue;
    const h = horizonOf(n.signal);
    const e = earnings(n.symbol);
    const where = !e || !e.fresh ? "unknown" : e.date ? earningsInsideWindow(e.date, day, h) : "outside";
    out.push({ day, symbol: n.symbol, signal: n.signal, horizon: h, earnings: where, earningsDate: e?.date ?? null, confirmed: !!e?.confirmed });
  }
  return out;
}

/** Entry and exit days of a row: the session after its day, and `horizon` sessions after entry. */
export function entryExit(row: Pick<WindowRow, "day" | "horizon">): { entry: string; exit: string } {
  const entry = nextSession(row.day);
  return { entry, exit: sessionAfter(entry, row.horizon) };
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a: number[]) => {
  if (a.length < 2) return NaN;
  const m = mean(a);
  return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1));
};

/** log(sd inside / sd outside) with a delete-one-session jackknife standard error (sessions are the clusters). */
export function spreadStat(rows: readonly WindowRow[]): { ratio: number | null; t: number | null } {
  const g = rows.filter((r) => typeof r.r === "number" && r.earnings !== "unknown");
  const stat = (list: readonly WindowRow[]) => {
    const a = list.filter((r) => r.earnings === "inside").map((r) => r.r as number);
    const b = list.filter((r) => r.earnings === "outside").map((r) => r.r as number);
    const v = Math.log(sd(a) / sd(b));
    return Number.isFinite(v) ? v : NaN;
  };
  const full = stat(g);
  if (!Number.isFinite(full)) return { ratio: null, t: null };
  const days = [...new Set(g.map((r) => r.day))];
  const jk = days.map((d) => stat(g.filter((r) => r.day !== d))).filter(Number.isFinite);
  if (jk.length < 2) return { ratio: Math.exp(full), t: null };
  const m = mean(jk);
  const se = Math.sqrt(((jk.length - 1) / jk.length) * jk.reduce((x, y) => x + (y - m) ** 2, 0));
  return { ratio: Math.exp(full), t: se > 0 ? full / se : null };
}

export type WindowTally = {
  written: number;
  graded: number;
  pending: number;
  unknown: number;
  inside: { graded: number; confirmed: number; mean: number | null; sd: number | null };
  outside: { graded: number; mean: number | null; sd: number | null };
  spreadRatio: number | null;
  t: number | null;
  status: "collecting" | "holds" | "no difference" | "too few to tell";
  note: string;
};

export function windowTally(written: readonly WindowRow[], today: string): WindowTally {
  // algo12: rows written before the window's last session was counted are read again from their own stored date.
  const rows = written.map((r) => (r.earnings === "unknown" || !r.earningsDate ? r : { ...r, earnings: earningsInsideWindow(r.earningsDate, r.day, r.horizon) }));
  const graded = rows.filter((r) => typeof r.r === "number");
  const ins = graded.filter((r) => r.earnings === "inside");
  const outs = graded.filter((r) => r.earnings === "outside");
  const vals = (l: WindowRow[]) => l.map((r) => r.r as number);
  const s = spreadStat(rows);
  const due = ins.length >= WINDOW_RULE.judgeAt || today >= WINDOW_RULE.endDay;
  let status: WindowTally["status"] = "collecting";
  if (due) {
    if (ins.length < WINDOW_RULE.tooFewBelow) status = "too few to tell";
    else {
      const days = [...new Set(graded.map((r) => r.day))].sort();
      const cut = days[Math.floor(days.length / 2)];
      const halves = [rows.filter((r) => r.day < cut), rows.filter((r) => r.day >= cut)].map((h) => spreadStat(h).ratio);
      status = s.ratio != null && s.t != null && s.ratio >= WINDOW_RULE.spreadRatio && s.t >= WINDOW_RULE.tMin && halves.every((x) => x != null && x > 1) ? "holds" : "no difference";
    }
  }
  const p = (x: number | null) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
  const note =
    status === "collecting"
      ? `Collecting: ${ins.length} graded rows with earnings inside the window of ${WINDOW_RULE.judgeAt} needed (or ${WINDOW_RULE.endDay}). Inside ${ins.length}, outside ${outs.length}${s.ratio != null ? `, spread ratio so far ${s.ratio.toFixed(2)} (not judged)` : ""}.`
      : `${status}: spread ratio ${s.ratio?.toFixed(2) ?? "–"} (t ${s.t?.toFixed(1) ?? "–"}); mean return inside ${p(ins.length ? mean(vals(ins)) : null)}, outside ${p(outs.length ? mean(vals(outs)) : null)} (reported, not judged).`;
  return {
    written: rows.length,
    graded: graded.length,
    pending: rows.filter((r) => r.r === undefined && !r.noPrice).length,
    unknown: rows.filter((r) => r.earnings === "unknown").length,
    inside: { graded: ins.length, confirmed: ins.filter((r) => r.confirmed).length, mean: ins.length ? mean(vals(ins)) : null, sd: ins.length > 1 ? sd(vals(ins)) : null },
    outside: { graded: outs.length, mean: outs.length ? mean(vals(outs)) : null, sd: outs.length > 1 ? sd(vals(outs)) : null },
    spreadRatio: s.ratio,
    t: s.t,
    status,
    note,
  };
}
