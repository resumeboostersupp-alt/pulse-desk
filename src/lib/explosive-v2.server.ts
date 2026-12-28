// explosive-v2's weekly writer and the page loader (register 2026-12-07-explosive-v2-forward). The arithmetic is in
// src/lib/explosive-v2-forward.ts and src/lib/explosive-v2.ts.
//
// The writer is called by the exploder forward collector (src/lib/exploder-forward.server.ts), which already reads
// every stock's daily bars once a week: during that read each stock's bar-only v2 readings are kept in kv
// "explosive-v2-readings:<D>:<n>" (a few numbers a stock), and right after the exploder week row is written this
// module writes estimates kind "explosive-v2-week" (subject "week", slot D) and deletes its readings. Grading needs no
// read: it uses the exploder week's own graded outcome. Any failure here is caught by the caller and never stops the
// exploder test. The row is written with graded_at set (it is never graded itself), so it never counts as a grading
// backlog. This module imports only relative files and types; the loader imports "@/lib/db" lazily.
import type { Sql } from "@/lib/db";
import { keepVerdict } from "./algo12/kept.server.ts";
import { cheapUniverse } from "./cheap-universe-data.ts";
import type { Scored } from "./exploder-forward.ts";
import { buildV2Week, CHAR_STAGE, scoreWeek, v2ForwardTally, type ExploderOutcome, type V2Bar, type V2ForwardTally, type V2Week, type V2WeekScore } from "./explosive-v2-forward.ts";
import { FORWARD_ID, LINES, type IngredientId, type Stage } from "./explosive-v2.ts";
import { explosiveV2Results } from "./explosive-v2-results.ts";
import { rankScore } from "./explosive-lifecycle.ts";

export const READINGS_PREFIX = "explosive-v2-readings:";
export const WEEK_KIND = "explosive-v2-week";
const EXPLODER_WEEK_KIND = "exploder-week";
const LISTING_KEY = "explosive-board-listing";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const norm = (s: string) => s.trim().toUpperCase().replace(/[./ ]/g, "-");
const IND = new Map(cheapUniverse.markets.map((m) => [norm(m.s), m.ind || null]));
const META = new Map(cheapUniverse.markets.map((m) => [norm(m.s), m]));

/** The frozen EXPLODE60 fits from the history file. */
export function frozenModels() {
  const t = explosiveV2Results.targets.find((x) => x.target === "EXPLODE60")!;
  return { model: t.model, v1Model: t.v1Model, base: t.trainBase ?? 0 };
}

/** Keeps one run's slice of v2 readings (called by the exploder collector beside its own slice). */
export async function writeV2Slice(sql: Sql, day: string, n: number, slice: Record<string, V2Bar>): Promise<void> {
  if (!Object.keys(slice).length) return;
  await sql`insert into kv (key, value, at) values (${`${READINGS_PREFIX}${day}:${n}`}, ${JSON.stringify(slice)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** Writes the week once the exploder week row exists. Returns a note for the collector's log. */
export async function writeV2Week(sql: Sql, day: string, members: ReadonlyArray<{ symbol: string; close: number }>, ranked: readonly Scored[]): Promise<string> {
  const rows = await sql<{ value: unknown }>`select value from kv where key like ${`${READINGS_PREFIX}${day}:%`}`;
  const readings = new Map<string, V2Bar>();
  for (const r of rows) for (const [s, v] of Object.entries(asJson<Record<string, V2Bar>>(r.value))) if (!readings.has(s)) readings.set(s, v);
  const { model, v1Model } = frozenModels();
  const week = buildV2Week(day, FORWARD_ID, members, ranked, readings, (s) => IND.get(s) ?? null, model, v1Model);
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, outcome) values (${WEEK_KIND}, ${"week"}, ${day}, now(), ${week.covered}::float8, ${JSON.stringify(week)}::jsonb, now(), ${JSON.stringify({ gradedVia: "exploder-week outcome" })}::jsonb) on conflict (kind, subject, slot) do nothing`;
  await sql`delete from kv where key like ${`${READINGS_PREFIX}%`}`;
  return `explosive-v2 wrote ${day}: ${week.covered} of ${members.length} stocks with readings${week.same ? " (v2 equals v1)" : ""}`;
}

/** Drops readings left by a skipped week (the exploder collector calls this when it clears its own). */
export async function clearV2Readings(sql: Sql): Promise<void> {
  await sql`delete from kv where key like ${`${READINGS_PREFIX}%`}`;
}

// ------------------------------------------------------------------ the page

export type V2Card = {
  symbol: string;
  name: string;
  sector: string;
  close: number;
  v1: number;
  v1Rank: number;
  v2: number;
  v2Rank: number;
  decile: number;
  stage: Stage;
  /** Six-stage lifecycle, 1..6, or null when not read. */
  stage6: number | null;
  /** Market value $10 billion or more on the site's list (the lifecycle table's size class). */
  big: boolean;
  /** 0-100 from v2's rank this week: a ranking, not a probability. */
  rankScore: number;
  ranBy: number | null;
  flags: Partial<Record<IngredientId, boolean | null>>;
};
export type V2StripRow = { day: string; symbol: string; name: string; close: number; last: number | null; move: number | null; outcome: "exploded" | "up" | "flat" | "fell" | "collapsed" | "–"; graded: boolean };
export type V2View = {
  day: string | null;
  writtenAt: string | null;
  eligible: number;
  covered: number;
  cards: V2Card[];
  tally: V2ForwardTally;
  strip: V2StripRow[];
  listingAt: string | null;
};

const FLAG_IDS: IngredientId[] = ["N1", "N2", "N3", "N4", "N5"];
const fromChar = (c: string | undefined): boolean | null => (c === "1" ? true : c === "0" ? false : null);

export function cardsOf(w: V2Week, max = 60): V2Card[] {
  const order = w.symbols.map((_, k) => k).sort((a, b) => w.v2[b] - w.v2[a] || (w.symbols[a] < w.symbols[b] ? -1 : 1));
  const v1Order = w.symbols.map((_, k) => k).sort((a, b) => w.v1[b] - w.v1[a] || (w.symbols[a] < w.symbols[b] ? -1 : 1));
  const v1Rank = new Map(v1Order.map((k, r) => [k, r + 1]));
  return order.slice(0, max).map((k, r) => {
    const m = META.get(w.symbols[k]);
    const flags: Partial<Record<IngredientId, boolean | null>> = {};
    FLAG_IDS.forEach((id, j) => (flags[id] = fromChar(w.flags[k]?.[j])));
    return { symbol: w.symbols[k], name: m?.n ?? w.symbols[k], sector: m?.sec ?? "", close: w.closes[k], v1: w.v1[k], v1Rank: v1Rank.get(k)!, v2: w.v2[k], v2Rank: r + 1, decile: 10 - Math.min(9, Math.floor((10 * r) / w.symbols.length)), stage: CHAR_STAGE[w.stage[k]] ?? "quiet", stage6: w.stage6 && w.stage6[k] && w.stage6[k] !== "0" ? Number(w.stage6[k]) : null, big: (m?.cap ?? 0) >= 10_000, rankScore: rankScore(r + 1, w.symbols.length), ranBy: w.ranBy[k], flags };
  });
}

/** "How the last 30 days went": each written week's v2 top 20 since its list, from the board's latest listing (ungraded) or the graded outcome. */
export function stripOf(weeks: ReadonlyArray<{ w: V2Week; o: ExploderOutcome | null }>, last: ReadonlyMap<string, number>, today: string): V2StripRow[] {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10);
  const out: V2StripRow[] = [];
  for (const { w, o } of weeks) {
    if (w.day < from) continue;
    const order = w.symbols.map((_, k) => k).sort((a, b) => w.v2[b] - w.v2[a] || (w.symbols[a] < w.symbols[b] ? -1 : 1)).slice(0, LINES.top);
    for (const k of order) {
      const s = w.symbols[k];
      const lp = last.get(s) ?? null;
      const move = lp != null && w.closes[k] > 0 ? lp / w.closes[k] - 1 : null;
      const graded = !!o && (o.s[k] === "o" || o.s[k] === "n");
      const outcome: V2StripRow["outcome"] = graded ? (o!.e[k] === "1" ? "exploded" : o!.c[k] === "1" ? "collapsed" : move == null ? "–" : move > 0.02 ? "up" : move < -0.02 ? "fell" : "flat") : move == null ? "–" : move >= 0.5 ? "exploded" : move <= -0.4 ? "collapsed" : move > 0.02 ? "up" : move < -0.02 ? "fell" : "flat";
      out.push({ day: w.day, symbol: s, name: META.get(s)?.n ?? s, close: w.closes[k], last: lp, move, outcome, graded });
    }
  }
  return out;
}

export async function readV2View(sql: Sql, now: Date = new Date()): Promise<V2View> {
  const weeksRaw = await sql<{ slot: string; detail: unknown; at: string | null }>`select slot, detail, made_at::text as at from estimates where kind = ${WEEK_KIND} and subject = ${"week"} order by slot`;
  const weeks = weeksRaw.map((r) => ({ w: asJson<V2Week>(r.detail), at: r.at }));
  const outRows = weeks.length ? await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${EXPLODER_WEEK_KIND} and subject = ${"week"} and outcome is not null` : [];
  const outcomes = new Map(outRows.map((r) => [r.slot, asJson<ExploderOutcome | { skipped: true }>(r.outcome)]));
  const { base } = frozenModels();
  const scores: V2WeekScore[] = [];
  const paired = weeks.map(({ w }) => {
    const o = outcomes.get(w.day);
    const oc = o && "e" in o ? (o as ExploderOutcome) : null;
    if (oc) {
      const s = scoreWeek(w, oc, base);
      if (s) scores.push(s);
    }
    return { w, o: oc };
  });
  const today = now.toISOString().slice(0, 10);
  // algo12: judged once, at 26 graded weeks or on the last day; a week graded later cannot turn a too-few into a verdict.
  const tally = await keepVerdict(sql, FORWARD_ID, v2ForwardTally(weeks.map((x) => x.w), scores, today), (x) => x.status !== "collecting" && x.status !== "V2 EQUALS V1");
  const listingRow = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${LISTING_KEY}`.catch(() => []);
  const last = new Map<string, number>();
  if (listingRow[0]) {
    const v = asJson<{ rows?: Record<string, unknown> } | Record<string, unknown>>(listingRow[0].value);
    const rows = (v as { rows?: Record<string, unknown> }).rows ?? v;
    for (const [s, r] of Object.entries(rows ?? {})) {
      const p = Array.isArray(r) ? r[0] : (r as { price?: number; p?: number })?.price ?? (r as { p?: number })?.p;
      if (typeof p === "number" && Number.isFinite(p) && p > 0) last.set(norm(s), p);
    }
  }
  const latest = weeks[weeks.length - 1] ?? null;
  return {
    day: latest?.w.day ?? null,
    writtenAt: latest?.at ?? null,
    eligible: latest?.w.symbols.length ?? 0,
    covered: latest?.w.covered ?? 0,
    cards: latest ? cardsOf(latest.w) : [],
    tally,
    strip: stripOf(paired, last, today),
    listingAt: listingRow[0]?.at ?? null,
  };
}

export async function loadExplosiveV2(): Promise<V2View> {
  const { getSql } = await import("@/lib/db");
  return readV2View(await getSql());
}
