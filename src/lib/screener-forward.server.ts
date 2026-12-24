// screener3: the grading job of register 2026-12-20-screener2-wide-indicator-forward, run as its own /api/jobs mode
// (screener=grade, .github/workflows/screener-grade.yml, once a day inside the database's write window). Not a
// collector step: it takes nothing from the grade lane. Store only: the recorded sessions (estimates kind
// screener2-wide-day), each name's own universe_bars pack, SPY in closes_daily. No outside host. Rules in
// screener-forward.ts.
//
// Each call, oldest first and within `budgetMs`: grades every recorded session whose 20th later NYSE session is stored
// (outcome written once: graded_at set, never rewritten), writes the 60-session figure (described only) once its
// window closes, keeps the live record (kv screener2-wide-record), and when the entry is due writes the judgement ONCE
// (kv screener2-wide-verdict) and never again.
import { wideOwnCost, wideOwnCostSummary } from "./sig5/own-cost-lines.ts";
import type { Reread } from "./sig3/own-cost.ts";
import type { Sql } from "./db.ts";
import { dropSplitLabels, labelMap, type LabelMap } from "./sig2/pack-splits.ts";
import { sessionsBetween } from "./nyse-calendar.ts";
import { readPacks } from "./screener-every.server.ts";
import {
  DAY_KIND, FORWARD_ID, HORIZON, HORIZON_60, KIND_60, gradeSession, isDue, judge, readyToGrade, sessionAfter, summarise,
  type Judgement, type LiveRecord, type RecordRow, type SessionOutcome,
} from "./screener-forward.ts";

export const RECORD_KEY = "screener2-wide-record";
export const VERDICT_KEY = "screener2-wide-verdict";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
type Detail = { registerId: string; day: string; rows: RecordRow[] };

export async function spyOn(sql: Sql, days: readonly string[]): Promise<Map<string, number>> {
  const rows = await sql<{ day: string; c: number }>`select day::text as day, close * adj_factor as c from closes_daily where symbol = 'SPY' and day = any(${[...days]}::date[])`;
  return new Map(rows.map((r) => [String(r.day).slice(0, 10), Number(r.c)]));
}

/**
 * symbol -> [close on `day`, close on `h`] from each name's own pack (null where the pack lacks that day). sig2 (register
 * 2026-12-23-sig2-pack-label-splits): a pack is never re-based after a split, so a name with a stored split after `day`
 * and on or before `h` gets no `h` close (never a +900% label from a reverse split); the map's `split` names them.
 */
export async function packCloses(sql: Sql, symbols: readonly string[], day: string, h: string): Promise<LabelMap> {
  const out = new Map<string, [number | null, number | null]>();
  for (let i = 0; i < symbols.length; i += 1000) {
    const part = symbols.slice(i, i + 1000);
    const packs = await readPacks(sql, part);
    for (const s of part) {
      const p = packs.get(s)?.pack;
      const a = p ? p.d.indexOf(day) : -1;
      const b = p ? p.d.indexOf(h) : -1;
      out.set(s, [a >= 0 ? p!.c[a] : null, b >= 0 ? p!.c[b] : null]);
    }
  }
  const { storedSplits } = await import("./sig2/pack-splits.server.ts");
  const got = dropSplitLabels(out, symbols.length ? await storedSplits(sql, symbols, day, h) : new Map(), day, h);
  return labelMap(got.closes, got.split);
}

/**
 * ratings2 (amendment 2026-12-21-ratings2-scan-stock-label-closes): the Opportunities, Best buys and learn5 formula labels. A $1B+
 * stock's pack holds one close a night as traded and is not read again after a split, so it is labelled from closes_daily x
 * adj_factor (null where that store lacks the day); every other listing from its own pack, as packCloses.
 */
export async function labelCloses(sql: Sql, symbols: readonly string[], day: string, h: string): Promise<LabelMap> {
  const big = new Set((await import("./universe-data.ts")).universe.markets.map((m) => m.s));
  const out = await packCloses(sql, symbols.filter((s) => !big.has(s)), day, h);
  const scan = symbols.filter((s) => big.has(s));
  for (const s of scan) out.set(s, [null, null]);
  if (scan.length) {
    for (const r of await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${scan}::text[]) and day = any(${[day, h]}::date[])`) {
      out.get(String(r.symbol))![String(r.day).slice(0, 10) === day ? 0 : 1] = Number(r.c);
    }
  }
  return out;
}

export type GradeRun = { ok: true; graded: number; graded60: number; waiting: number; noSpy: number; judged: Judgement["verdict"] | null; note: string };

export async function runScreenerGrade(sql: Sql, opts: { now?: Date; budgetMs?: number } = {}): Promise<GradeRun> {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 40_000);
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = latest?.day ? String(latest.day).slice(0, 10) : null;
  // Outcomes without their per-name lists (the summaries need only the arms); a session's names are read when graded.
  const all = await sql<{ id: number; slot: string; graded: boolean; outcome: unknown }>`
    select id, slot::text as slot, graded_at is not null as graded, outcome - 'names' as outcome from estimates where kind = ${DAY_KIND} and subject = 'stocks' order by slot`;
  const done60 = new Set((await sql<{ slot: string }>`select slot::text as slot from estimates where kind = ${KIND_60} and subject = 'stocks'`).map((r) => String(r.slot).slice(0, 10)));
  let graded = 0;
  let graded60 = 0;
  let waiting = 0;
  let noSpy = 0;
  const work = async (d: Detail, horizon: number): Promise<SessionOutcome | "wait" | "nospy"> => {
    const h = sessionAfter(d.day, horizon);
    if (!stored || h > stored) return "wait";
    const closes = await packCloses(sql, d.rows.map((r) => r[0]), d.day, h);
    if (!readyToGrade(d.rows, closes, sessionsBetween(h, stored), closes.split)) return "wait";
    const spy = await spyOn(sql, [d.day, h]);
    const out = gradeSession(d.day, d.rows, closes, [spy.get(d.day) ?? null, spy.get(h) ?? null], horizon);
    // sig2: the names a split left unlabelled, counted and named (2026-12-23-sig2-pack-label-splits).
    if (out && closes.split?.length) out.splitUnlabelled = closes.split;
    // sig5 (descriptive, 2026-12-24-sig3-own-cost-reread): the liquid BUYs re-read at the site's own costs, kept with the grade.
    if (out) (out as SessionOutcome & { ownCost?: Reread }).ownCost = wideOwnCost(out.names, new Map(d.rows.map((r) => [r[0], Number(r[3])])));
    return out ?? "nospy";
  };
  for (const row of all) {
    if (Date.now() > until) break;
    const day = String(row.slot).slice(0, 10);
    if (row.graded && done60.has(day)) continue;
    const [got] = await sql<{ detail: unknown }>`select detail from estimates where id = ${row.id}`;
    const d = got ? asJson<Detail>(got.detail) : null;
    if (!d?.day || !Array.isArray(d.rows)) continue;
    if (!row.graded) {
      const out = await work(d, HORIZON);
      if (out === "wait") waiting++;
      else if (out === "nospy") noSpy++;
      else {
        await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id} and graded_at is null`;
        row.graded = true;
        row.outcome = out;
        graded++;
      }
    }
    if (row.graded && !done60.has(d.day) && Date.now() < until) {
      const out = await work(d, HORIZON_60);
      if (out !== "wait" && out !== "nospy") {
        // Described only (2026-12-20-screener3-wide-60-describe); written once, never rewritten.
        await sql`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, outcome, detail)
          values (${KIND_60}, 'stocks', ${d.day}, now(), now(), null, ${JSON.stringify(out)}::jsonb, ${JSON.stringify({ registerId: out.registerId, day: d.day })}::jsonb)
          on conflict (kind, subject, slot) do nothing`;
        done60.add(d.day);
        graded60++;
      }
    }
  }
  // stage D: the Opportunities record (register 2026-12-20-screener3-opportunities-forward), same labels.
  let opps: { graded: number; waiting: number; error?: string } = { graded: 0, waiting: 0 };
  try {
    const { gradeOppsRecords } = await import("./screener-opps.server.ts");
    opps = await gradeOppsRecords(sql, { stored, until, today: now.toISOString().slice(0, 10), closesFor: (syms, a, b) => labelCloses(sql, syms, a, b), spyFor: (days) => spyOn(sql, days) });
  } catch (e) {
    opps = { graded: 0, waiting: 0, error: e instanceof Error ? e.message.slice(0, 80) : "unknown" }; // tried again on the next run
  }
  // screener4 BEST: the Best buys report card at 5, 20 and 60 sessions (2026-12-21-screener4-best-buys-forward), and each
  // registered record's line for the Best buys rows. Same labels, same job; nothing here is a collector step.
  let best: { graded: number; waiting: number; error?: string } = { graded: 0, waiting: 0 };
  try {
    const b = await import("./screener-best.server.ts");
    best = await b.gradeBestRecords(sql, { stored, until, today: now.toISOString().slice(0, 10), closesFor: (syms, a, c) => labelCloses(sql, syms, a, c), spyFor: (days) => spyOn(sql, days) });
    await b.writeRuleLines(sql, now);
  } catch (e) {
    best = { graded: 0, waiting: 0, error: e instanceof Error ? e.message.slice(0, 80) : "unknown" };
  }
  const outcomes20 = all.filter((r) => r.graded && r.outcome).map((r) => asJson<SessionOutcome>(r.outcome));
  const outcomes60 = (await sql<{ outcome: unknown }>`select outcome - 'names' as outcome from estimates where kind = ${KIND_60} and subject = 'stocks' and outcome is not null order by slot`).map((r) => asJson<SessionOutcome>(r.outcome));
  // The judgement, once.
  let judged: Judgement["verdict"] | null = null;
  const [have] = await sql<{ value: unknown }>`select value from kv where key = ${VERDICT_KEY}`;
  let verdict = have ? asJson<Judgement>(have.value) : null;
  const today = now.toISOString().slice(0, 10);
  if (!verdict && isDue(today, outcomes20.length)) {
    const j = judge(outcomes20, today, all.length);
    await sql`insert into kv (key, value, at) values (${VERDICT_KEY}, ${JSON.stringify(j)}::jsonb, now()) on conflict (key) do nothing`;
    verdict = j;
    judged = j.verdict;
  }
  const first = all[0] ? String(all[0].slot).slice(0, 10) : null;
  const record: LiveRecord = {
    registerId: FORWARD_ID, at: now.toISOString(), written: all.length, firstDay: first, firstGradeDay: first ? sessionAfter(first, HORIZON) : null,
    graded: outcomes20.length, waiting: all.length - outcomes20.length,
    s20: outcomes20.length ? summarise(outcomes20) : null, s60: outcomes60.length ? summarise(outcomes60) : null, verdict,
    ownCost20: wideOwnCostSummary(outcomes20 as Array<SessionOutcome & { ownCost?: Reread }>),
  };
  await sql`insert into kv (key, value, at) values (${RECORD_KEY}, ${JSON.stringify(record)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const note = `screener grade (${FORWARD_ID}): ${all.length} session(s) written, ${graded} graded now (${outcomes20.length} in all), ${waiting} waiting for their 20th session${noSpy ? `, ${noSpy} waiting for SPY's closes` : ""}; ${graded60} 60-session figure(s) written (described only)${judged ? `; judged once: ${judged}` : verdict ? "; already judged" : ""}`;
  return { ok: true, graded, graded60, waiting, noSpy, judged, note: `${note}; opportunities: ${opps.error ? `not graded (${opps.error})` : `${opps.graded} graded, ${opps.waiting} waiting`}; best buys: ${best.error ? `not graded (${best.error})` : `${best.graded} graded, ${best.waiting} waiting`}` };
}

/** The live record (one kv read), or null before the first grading run. */
export async function readScreenerRecord(sql: Sql): Promise<LiveRecord | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${RECORD_KEY}`.catch(() => []);
  return row ? asJson<LiveRecord>(row.value) : null;
}
