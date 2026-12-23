// outside3: the outside views' live record and their disagreement. Pure (the server half is record.server.ts).
//   disagreeOf   register 2026-12-22-outside3-disagreement: rung a/b (another venue or a stored forecast) and rung c (the
//                base rate) DISAGREE when |a - c| > max(0.10, 2 x sqrt(c (1 - c) / n)); said in words, never averaged
//   liveCells    register 2026-12-22-outside3-live-record-display: the forward record (bet_ladder_marks) per rung and
//                family, version 1 rows as the grade reads them, with "too few to tell" until 300 settled events from 50
//                questions; a running Brier difference only from that size, labelled "running, not the verdict"
//   disagreementUnits / gradeDisagreement  the disagreement test's units and its registered grade (judged once, from
//                2027-03-22)
import { fmtSigned } from "../../components/ui/format.ts";
import { FAMILIES, FAMILY_WORD, LADDER_RULE, bandOf, bhAdjust, clustered, upperTail, type Family } from "../outside1/ladder.ts";

export const RECORD_IDS = Object.freeze({ disagreement: "2026-12-22-outside3-disagreement", live: "2026-12-22-outside3-live-record-display", forward: "2026-12-22-outside1-ladder-forward" });
export const DISAGREE_RULE = Object.freeze({ floor: 0.1, se: 2 });
export const RECORD_DATES = Object.freeze({ judgeOn: "2027-03-22", lastOn: "2027-06-30" });

/** The disagreement rule. a: rung a/b's chance; c and n: the base rate and its settled sides. */
export function disagreeOf(a: number | null | undefined, c: number | null | undefined, n: number | null | undefined): { by: number; bar: number } | null {
  if (a == null || c == null || n == null || !(n > 0) || !Number.isFinite(a) || !Number.isFinite(c)) return null;
  const bar = Math.max(DISAGREE_RULE.floor, DISAGREE_RULE.se * Math.sqrt((c * (1 - c)) / n));
  const by = Math.abs(a - c);
  return by > bar ? { by, bar } : null;
}

const pts = (x: number) => `${Math.round(x * 100)}`;

/** The plain sentence a card shows when its views disagree (display rule of the disagreement entry). */
export function disagreeLine(aName: string, a: number, c: number, d: { by: number; bar: number }): string {
  return `The outside views disagree: ${aName} ${pts(a)}%, the base rate ${pts(c)}%, ${pts(d.by)} points apart, more than their own error (${pts(d.bar)} points). Neither is averaged; neither is a pick.`;
}

// ------------------------------------------------------------------ the live record

export type RecordRow = { venue: string; event_id: string; day: string; version: number; family: string; price: number | null; view_chance: number | null; base_chance: number | null; even_chance: number | null; yes: boolean | null };
export type RungKey = "a" | "c" | "d";
export const RUNG_NAME: Record<RungKey, string> = { a: "another venue or forecast", c: "base rate", d: "even split" };
export type LiveCell = { rung: RungKey; family: Family | "all"; events: number; settled: number; first: string | null; last: string | null; questions: number; state: "too few to tell" | "running" | "never scored"; running: { n: number; diff: number | null; se: number | null } | null };
export type LiveRecord = { readAt: string; version: number; rows: number; first: string | null; last: string | null; later: { rows: number; events: number }; cells: LiveCell[]; judgeOn: string; lastOn: string };

const famOf = (f: string): Family => ((FAMILIES as readonly string[]).includes(f) ? (f as Family) : "other");
const colOf = (r: RungKey): "view_chance" | "base_chance" | "even_chance" => (r === "a" ? "view_chance" : r === "c" ? "base_chance" : "even_chance");

/** The live record of version 1 rows, per rung and family (and all families). Each event once, at its first mark with that rung's figure. */
export function liveCells(rows: readonly RecordRow[], now: number, version = 1, totals?: { rows: number; first: string | null; last: string | null; later: { rows: number; events: number } }): LiveRecord {
  const v = rows.filter((r) => r.version === version);
  const days = v.map((r) => r.day).sort();
  const laterRows = rows.filter((r) => r.version !== version);
  const t = totals ?? { rows: v.length, first: days[0] ?? null, last: days[days.length - 1] ?? null, later: { rows: laterRows.length, events: new Set(laterRows.map((r) => `${r.venue}|${r.event_id}`)).size } };
  const cells: LiveCell[] = [];
  for (const rung of ["a", "c", "d"] as const) {
    const col = colOf(rung);
    const first = new Map<string, RecordRow>();
    for (const r of [...v].sort((x, y) => x.day.localeCompare(y.day))) {
      const k = `${r.venue}|${r.event_id}`;
      if (r[col] != null && !first.has(k)) first.set(k, r);
    }
    for (const family of ["all", ...FAMILIES] as const) {
      const xs = [...first.values()].filter((r) => family === "all" || famOf(r.family) === family);
      if (!xs.length && family !== "all") continue;
      const done = xs.filter((r) => r.yes != null && r.price != null && r.price > LADDER_RULE.priceLow && r.price < LADDER_RULE.priceHigh);
      const d = clustered(done.map((r) => ({ v: (r.price! - (r.yes ? 1 : 0)) ** 2 - (r[col]! - (r.yes ? 1 : 0)) ** 2, q: `${r.venue}|${r.event_id}` })));
      const big = done.length >= LADDER_RULE.minBets && d.groups >= LADDER_RULE.minCellQuestions;
      const ds = xs.map((r) => r.day).sort();
      cells.push({ rung, family, events: xs.length, settled: done.length, first: ds[0] ?? null, last: ds[ds.length - 1] ?? null, questions: d.groups, state: rung === "d" ? "never scored" : big ? "running" : "too few to tell", running: rung !== "d" && big ? { n: done.length, diff: d.mean, se: d.se } : null });
    }
  }
  return { readAt: new Date(now).toISOString(), version, rows: t.rows, first: t.first, last: t.last, later: t.later, cells, judgeOn: RECORD_DATES.judgeOn, lastOn: RECORD_DATES.lastOn };
}

/** One line of a rung's live record, for the bet panel's fold and the edge page. */
export function liveLine(c: LiveCell | undefined, rung: RungKey, family: Family): string {
  const fam = FAMILY_WORD[family];
  if (!c || !c.events) return `Live record (${fam}): no daily marks with this view yet; the record is graded from ${RECORD_DATES.judgeOn}.`;
  const span = c.first === c.last ? `on ${c.first}` : `from ${c.first} to ${c.last}`;
  if (rung === "d") return `Live record (${fam}): marked on ${c.events.toLocaleString("en-US")} events ${span}; a floor, never scored.`;
  if (c.state === "running" && c.running) {
    const s = fmtSigned(c.running.diff, 4);
    return `Live record (${fam}): ${c.settled.toLocaleString("en-US")} of ${c.events.toLocaleString("en-US")} events marked ${span} have settled; Brier difference against the market ${s} (positive: the view was closer). Running, not the verdict: judged on ${RECORD_DATES.judgeOn}.`;
  }
  return `Live record (${fam}): ${c.settled.toLocaleString("en-US")} of ${c.events.toLocaleString("en-US")} events marked ${span} have settled: too few to tell (a verdict needs 300 settled from 50 questions; judged on ${RECORD_DATES.judgeOn}).`;
}

// ------------------------------------------------------------------ the disagreement test

export type DisagreeRow = { venue: string; event_id: string; day: string; outcome_id: string; price: number | null; view_chance: number | null; base_chance: number | null; base_n: number | null };
export type DisagreeUnit = { event: string; day: string; band: number; move: number; disagree: boolean; toward: number | null };

const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);

/** The registered units: an event-day with both figures, priced 2-98 cents, and the same outcome's row on the next UTC day. */
export function disagreementUnits(rows: readonly DisagreeRow[]): DisagreeUnit[] {
  const at = new Map(rows.map((r) => [`${r.venue}|${r.event_id}|${r.outcome_id}|${String(r.day).slice(0, 10)}`, r]));
  const out: DisagreeUnit[] = [];
  for (const r of rows) {
    const day = String(r.day).slice(0, 10);
    if (r.view_chance == null || r.base_chance == null || r.price == null || !(r.price > LADDER_RULE.priceLow && r.price < LADDER_RULE.priceHigh)) continue;
    const nx = at.get(`${r.venue}|${r.event_id}|${r.outcome_id}|${nextDay(day)}`);
    if (!nx || nx.price == null) continue;
    const move = nx.price - r.price;
    const d = disagreeOf(r.view_chance, r.base_chance, r.base_n);
    out.push({ event: `${r.venue}|${r.event_id}`, day, band: bandOf(r.price), move, disagree: d != null, toward: d ? Math.sign(r.view_chance - r.price) * move : null });
  }
  return out;
}

export type DisagreeCell = { cell: "D1" | "D2"; n: number; events: number; agreeing: number; mean: number | null; se: number | null; p: number | null; bh: number | null; halves: [number | null, number | null]; verdict: string };

/** The registered grade (D1 excess absolute move, D2 move toward rung a/b), with the rest of the register's p values. */
export function gradeDisagreement(units: readonly DisagreeUnit[], others: readonly number[]): DisagreeCell[] {
  const agree = units.filter((u) => !u.disagree);
  const dis = units.filter((u) => u.disagree);
  const bandMean = new Map<number, number>();
  for (const b of new Set(agree.map((u) => u.band))) {
    const xs = agree.filter((u) => u.band === b);
    bandMean.set(b, xs.reduce((s, u) => s + Math.abs(u.move), 0) / xs.length);
  }
  const d1 = dis.filter((u) => bandMean.has(u.band)).map((u) => ({ v: Math.abs(u.move) - bandMean.get(u.band)!, q: u.event, day: u.day }));
  const d2 = dis.map((u) => ({ v: u.toward ?? 0, q: u.event, day: u.day }));
  const mk = (cell: "D1" | "D2", xs: Array<{ v: number; q: string; day: string }>): DisagreeCell => {
    const c = clustered(xs);
    const days = xs.map((x) => x.day).sort();
    const med = days.length ? days[Math.floor((days.length - 1) / 2)] : "";
    const half = (ys: typeof xs) => (ys.length ? ys.reduce((s, x) => s + x.v, 0) / ys.length : null);
    return { cell, n: xs.length, events: c.groups, agreeing: agree.length, mean: c.mean, se: c.se, p: c.mean != null && c.se != null && c.se > 0 ? upperTail(c.mean / c.se) : null, bh: null, halves: [half(xs.filter((x) => x.day <= med)), half(xs.filter((x) => x.day > med))], verdict: "" };
  };
  const cells = [mk("D1", d1), mk("D2", d2)];
  const adj = bhAdjust([...others, ...cells.map((c) => c.p ?? 1)]).slice(others.length);
  cells.forEach((c, i) => {
    c.bh = adj[i];
    const big = c.n >= 100 && c.events >= 30 && (c.cell === "D2" || c.agreeing >= 300);
    c.verdict = !big ? "too few to tell" : c.bh <= LADDER_RULE.q && (c.halves[1] ?? -1) > 0 ? (c.cell === "D1" ? "the price moved more when the views disagreed" : "the price moved toward the outside view") : "does not predict the market moving";
  });
  return cells;
}
