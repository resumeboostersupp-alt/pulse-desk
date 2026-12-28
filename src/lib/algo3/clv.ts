// algo3 (the learning engine, round 3 of 175; trader item TR1): closing line value, pure. Registered first:
// 2026-12-27-algo3-clv-leads-weather-forward and -props-forward (research/register.json), whose close rule this file
// carries word for word:
//   the START of a contract: game groups (Props, NFL, NBA) the kickoff (detail.kickoffAt of any crowd row of the same
//     game, the ticker's second segment), else 14:00Z of the game date in that segment; station-day groups (Weather,
//     and Climate rows on a station's daily high or low) local standard midnight of the ticker's date at the station;
//     every other group due_at. Never later than due_at.
//   the CLOSE: the quoted of the contract's last crowd row made strictly before its start; the OPEN: the quoted of its
//     first made row (bp2's scoreboard row, the price at our write). A CLV exists only when the close row is later
//     than the first row.
//   CLV of a forecast f: (close - open) x sign(f - open), in probability points: positive when the market moved
//     toward f.
// Descriptive: the price is the yardstick only; CLV never changes a shown chance. Per registered challenger field the
// CLV is a price-only figure (no outcome is read with a challenger's value: the fence of algo1 holds). The agreement
// of CLV with the Brier gap (the entries' statistic) is computed here only on HISTORY rows (made before forwardFrom);
// on forward rows this file returns counts only, and `forwardAgreement` refuses before the entry's first checkpoint.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { clustered, statOfTicker, stationOfTicker } from "../bp2/scoreboard.ts";
import { clvRule as R, SERIES_STD_OFFSET } from "./params.ts";

/** One crowd row as the CLV read sees it: no hit, outcome or graded_at. `ch` holds the registered challenger fields that are numbers. */
export type ClvInputRow = { subject: string; made: string; due: string; quoted: number | null; group: string | null; ours: number | null; kickoffAt: string | null; ch?: Record<string, number> };

/** One contract with a close. */
export type ClvContract = {
  subject: string; group: string; sub: string; made: string; due: string; day: string; start: string; startRule: "kickoff" | "kickoff-fallback" | "station-midnight" | "due";
  open: number; close: number; closeAt: string; hoursBeforeStart: number; ours: number | null; clvOurs: number | null; ch: Record<string, number>; chClv: Record<string, number>;
};

const H = 3600_000;
const MONTHS: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
const rd = (x: number, k = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** k) / 10 ** k : null);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** "26DEC03KCLAR" or "26DEC26" -> 2026-12-03 / 2026-12-26 at 00:00Z (ms), or null. */
export function tickerDate(seg: string | undefined): number | null {
  const m = /^(\d{2})([A-Z]{3})(\d{2})/.exec(seg ?? "");
  if (!m || !(m[2] in MONTHS)) return null;
  const t = Date.UTC(2000 + Number(m[1]), MONTHS[m[2]], Number(m[3]));
  return Number.isFinite(t) ? t : null;
}

/** The game a contract belongs to: the ticker's second segment (KXNFLREC-26DEC03KCLAR-... -> 26DEC03KCLAR). */
export const gameOf = (ticker: string) => ticker.split("-")[1] ?? "";

/** CLV of a forecast f against the move from open to close (probability points). */
export function clvOf(f: number, open: number, close: number): number {
  const s = f > open ? 1 : f < open ? -1 : 0;
  return (close - open) * s;
}

export const subOfTicker = (group: string, t: string) => (group === "Props" ? statOfTicker(t) : stationOfTicker(t));

/** The start of a contract (ms) and the rule that set it. `kickoffs`: game -> kickoffAt from any crowd row of that game. */
export function startOf(group: string, subject: string, dueMs: number, kickoffs: ReadonlyMap<string, number>): { at: number; rule: ClvContract["startRule"] } {
  const seg = gameOf(subject);
  let at: number | null = null;
  let rule: ClvContract["startRule"] = "due";
  if (R.gameGroups.includes(group)) {
    const k = kickoffs.get(seg);
    if (k != null) {
      at = k;
      rule = "kickoff";
    } else {
      const d = tickerDate(seg);
      if (d != null) {
        at = d + R.fallbackKickoffHourUtc * H;
        rule = "kickoff-fallback";
      }
    }
  } else if (R.stationGroups.includes(group)) {
    const off = SERIES_STD_OFFSET[subject.split("-")[0]];
    const d = tickerDate(seg);
    if (off != null && d != null) {
      at = d + off * H;
      rule = "station-midnight";
    }
  }
  if (at == null || at > dueMs) return { at: dueMs, rule: at == null ? "due" : rule };
  return { at, rule };
}

/** Every contract that has a close (a later row than its first, made before its start), from all its crowd rows. */
export function closes(rows: ClvInputRow[]): { contracts: ClvContract[]; noClose: Record<string, number>; byRule: Record<string, number> } {
  const kickoffs = new Map<string, number>();
  for (const r of rows) {
    const k = r.kickoffAt ? Date.parse(r.kickoffAt) : NaN;
    if (Number.isFinite(k)) kickoffs.set(gameOf(r.subject), k);
  }
  const by = new Map<string, ClvInputRow[]>();
  for (const r of rows) by.set(r.subject, [...(by.get(r.subject) ?? []), r]);
  const contracts: ClvContract[] = [];
  const noClose: Record<string, number> = {};
  const byRule: Record<string, number> = {};
  for (const [subject, rs] of by) {
    const sorted = [...rs].sort((a, b) => (a.made < b.made ? -1 : a.made > b.made ? 1 : 0));
    const first = sorted[0];
    const group = first.group ?? "unknown";
    const dueMs = Date.parse(first.due);
    if (first.quoted == null || !(first.quoted > 0 && first.quoted < 1) || !Number.isFinite(dueMs)) continue;
    const st = startOf(group, subject, dueMs, kickoffs);
    const before = sorted.filter((r) => Date.parse(r.made) < st.at && r.quoted != null && r.quoted > 0 && r.quoted < 1);
    const last = before[before.length - 1];
    if (!last || last === first || !(last.made > first.made) || Date.parse(first.made) >= st.at) {
      noClose[group] = (noClose[group] ?? 0) + 1;
      continue;
    }
    const open = first.quoted;
    const close = last.quoted as number;
    const ours = first.ours != null && Number.isFinite(first.ours) ? Math.min(1, Math.max(0, first.ours)) : null;
    const ch = first.ch ?? {};
    const chClv: Record<string, number> = {};
    for (const [f, v] of Object.entries(ch)) if (Number.isFinite(v)) chClv[f] = clvOf(v, open, close);
    byRule[st.rule] = (byRule[st.rule] ?? 0) + 1;
    contracts.push({
      subject, group, sub: subOfTicker(group, subject), made: first.made, due: first.due, day: first.due.slice(0, 10), start: new Date(st.at).toISOString(), startRule: st.rule,
      open, close, closeAt: last.made, hoursBeforeStart: Math.round(((st.at - Date.parse(last.made)) / H) * 10) / 10, ours, clvOurs: ours == null ? null : clvOf(ours, open, close), ch, chClv,
    });
  }
  return { contracts, noClose, byRule };
}

/** Mean CLV with a 95% interval clustered by due day, the share of rows whose price moved and the share moving toward f. */
export function clvStats(xs: Array<{ day: string; clv: number; moved: boolean }>) {
  if (!xs.length) return { n: 0, days: 0, mean: null, ci95: null, moved: null, toward: null, away: null };
  const byDay = new Map<string, number[]>();
  for (const x of xs) byDay.set(x.day, [...(byDay.get(x.day) ?? []), x.clv]);
  const c = clustered(byDay);
  return {
    n: xs.length, days: byDay.size, mean: rd(mean(xs.map((x) => x.clv)), 5),
    ci95: c ? ([rd(c.m - 1.96 * c.se, 5), rd(c.m + 1.96 * c.se, 5)] as [number | null, number | null]) : null,
    moved: rd(xs.filter((x) => x.moved).length / xs.length, 3), toward: rd(xs.filter((x) => x.clv > 0).length / xs.length, 3), away: rd(xs.filter((x) => x.clv < 0).length / xs.length, 3),
  };
}

/** The descriptive CLV table: per group and per group x stat or station, ours; per group, each challenger field that speaks. */
export function clvTable(contracts: ClvContract[], minRows = 30) {
  const groups = [...new Set(contracts.map((c) => c.group))].sort();
  const out: Array<{ group: string; cell: string; who: string; stats: ReturnType<typeof clvStats> }> = [];
  for (const g of groups) {
    const gc = contracts.filter((c) => c.group === g);
    const ours = (cs: ClvContract[]) => cs.filter((c) => c.clvOurs != null).map((c) => ({ day: c.day, clv: c.clvOurs as number, moved: c.close !== c.open }));
    out.push({ group: g, cell: "all", who: "ours", stats: clvStats(ours(gc)) });
    for (const s of [...new Set(gc.map((c) => c.sub))].sort()) {
      const xs = ours(gc.filter((c) => c.sub === s));
      if (xs.length >= minRows) out.push({ group: g, cell: s, who: "ours", stats: clvStats(xs) });
    }
    const fields = [...new Set(gc.flatMap((c) => Object.keys(c.chClv)))].sort();
    for (const f of fields) {
      const xs = gc.filter((c) => f in c.chClv).map((c) => ({ day: c.day, clv: c.chClv[f], moved: c.close !== c.open }));
      if (xs.length) out.push({ group: g, cell: "all", who: f, stats: clvStats(xs) });
    }
  }
  return out;
}

/** A graded first row (bp2's board) for ours only: subject -> outcome. */
export type Graded = { subject: string; y: 0 | 1 };

export type Unit = { group: string; sub: string; day: string; rows: number; clv: number; gapGain: number; tie: boolean; agree: 0 | 1 | null };

/**
 * The entries' units: per group x stat or station x due UTC day, the rows carrying a CLV of ours and graded yes or no.
 * c_u = mean CLV of ours; b_u = mean (price - y)^2 - mean (ours - y)^2 (positive: ours closer to the outcome); a tie
 * (either 0) is left out; agree = sign(c_u) = sign(b_u).
 */
export function units(contracts: ClvContract[], graded: ReadonlyMap<string, 0 | 1>, group: string, minRows = R.minUnitRows[group] ?? 5): Unit[] {
  const by = new Map<string, Array<{ c: ClvContract; y: 0 | 1 }>>();
  for (const c of contracts) {
    if (c.group !== group || c.clvOurs == null || c.ours == null) continue;
    const y = graded.get(c.subject);
    if (y == null) continue;
    const k = `${c.sub}|${c.day}`;
    by.set(k, [...(by.get(k) ?? []), { c, y }]);
  }
  const out: Unit[] = [];
  for (const [k, xs] of [...by.entries()].sort()) {
    if (xs.length < minRows) continue;
    const [sub, day] = k.split("|");
    const clv = mean(xs.map((x) => x.c.clvOurs as number));
    const gapGain = mean(xs.map((x) => (x.c.open - x.y) ** 2 - ((x.c.ours as number) - x.y) ** 2));
    // Prices are whole or half cents: a mean this near 0 is a sum that cancels, left over by the arithmetic (algo11).
    const tie = Math.abs(clv) < 1e-9 || Math.abs(gapGain) < 1e-12;
    out.push({ group, sub, day, rows: xs.length, clv: rd(clv, 6) ?? 0, gapGain: rd(gapGain, 6) ?? 0, tie, agree: tie ? null : Math.sign(clv) === Math.sign(gapGain) ? 1 : 0 });
  }
  return out;
}

/** The entries' statistic on units: agreement share, mean d = agree - 0.5 clustered by due day, both halves. */
export function agreement(us: Unit[]) {
  const live = us.filter((u) => u.agree != null);
  if (!live.length) return { units: us.length, ties: us.length, agree: null, t: null, days: 0, halves: [null, null] as Array<number | null> };
  const byDay = new Map<string, number[]>();
  for (const u of live) byDay.set(u.day, [...(byDay.get(u.day) ?? []), (u.agree as number) - 0.5]);
  const c = clustered(byDay);
  const days = [...byDay.keys()].sort();
  const h = Math.floor(days.length / 2);
  const share = (ds: string[]) => {
    const xs = live.filter((u) => ds.includes(u.day));
    return xs.length ? rd(xs.filter((u) => u.agree === 1).length / xs.length, 3) : null;
  };
  return { units: us.length, ties: us.length - live.length, agree: rd(live.filter((u) => u.agree === 1).length / live.length, 3), t: c && c.t != null ? rd(c.t, 2) : null, days: byDay.size, halves: [share(days.slice(0, h)), share(days.slice(h))] };
}

/** History replay of the entries' statistic: rows made before forwardFrom only (ideas, never the verdict). */
export function historyAgreement(contracts: ClvContract[], graded: ReadonlyMap<string, 0 | 1>, group: string) {
  const hist = contracts.filter((c) => c.made < R.forwardFrom);
  return { group, rows: "made before " + R.forwardFrom, ...agreement(units(hist, graded, group)) };
}

/** Forward rows: counts only (contracts with a CLV of ours, made from forwardFrom), never an outcome. */
export function forwardCounts(contracts: ClvContract[]) {
  const out: Record<string, { contracts: number; days: number; firstLook: string | null }> = {};
  for (const c of contracts) {
    if (c.made < R.forwardFrom || c.clvOurs == null) continue;
    const o = (out[c.group] ??= { contracts: 0, days: 0, firstLook: R.firstLook[c.group] ?? null });
    o.contracts++;
  }
  for (const g of Object.keys(out)) out[g].days = new Set(contracts.filter((c) => c.group === g && c.made >= R.forwardFrom && c.clvOurs != null).map((c) => c.day)).size;
  return out;
}

/** The forward statistic, only on or after the entry's first checkpoint date (a builder round records the look). */
export function forwardAgreement(contracts: ClvContract[], graded: ReadonlyMap<string, 0 | 1>, group: string, today: string) {
  const first = R.firstLook[group];
  if (!first || today < first) throw new Error(`the ${group} CLV entry's first checkpoint is ${first ?? "not set"}: no forward agreement before it (today ${today})`);
  // The entries' cell: due before the look's date minus 2 days.
  const by = Date.parse(`${today}T00:00:00Z`) - 2 * 86_400_000;
  const fwd = contracts.filter((c) => c.made >= R.forwardFrom && c.group === group && Date.parse(c.due) < by);
  return { group, ...agreement(units(fwd, graded, group)) };
}
