// Collector step "explosive closes" (register 2026-12-14-explosive-closes-only; rules in src/lib/explosive-closes.ts).
// NO OUTSIDE HOST: every figure is read from what other steps stored:
//   screen_days + closes_daily   every scanned stock's stored closes (the union the Swing ranking reads, loadUnion);
//   kv "catalysts-next"          stored earnings dates (as explosive4.server.ts earningsParts reads them).
// Writes once per stored session, before the next open: estimates kind "explosive-closes-day" (every scored stock's
// chance and close; on conflict nothing is rewritten), and kv "explosive-closes-view" (the page's one read). Grades a
// written session from the same stored closes once 10 later sessions are stored; a stock still short of 10 later closes
// 20 sessions on is dropped and counted.
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import type { FrozenModel } from "./explosive4.ts";
import {
  CLOSES_FIRST_DAY, CLOSES_ID, CLOSES_KIND, CLOSES_RULES, CLOSES_VIEW_KEY,
  closesChance, closesLabel, closesTally, closesVector, gradeSession,
  type ClosesOutcome, type ClosesRecord, type ClosesTally, type ClosesView,
} from "./explosive-closes.ts";

type Market = { s: string; n: string };
type Lite = { e?: [string, "b" | "a" | "-", 0 | 1] };
type Opts = { now?: Date; markets?: readonly Market[]; frozen?: FrozenModel | null; force?: boolean };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function frozenModel(): Promise<FrozenModel | null> {
  try {
    const { explosiveClosesOnly } = await import("./explosive-closes-results.ts");
    return (explosiveClosesOnly.frozen as unknown as FrozenModel | null) ?? null;
  } catch {
    return null;
  }
}

function dueAt(day: string): string {
  return new Date(Date.parse(`${day}T21:00:00Z`) + 16 * 86400_000).toISOString();
}

/** Sessions stored after `day` (screen_days), oldest first. */
async function laterSessions(sql: Sql, day: string): Promise<string[]> {
  const rows = await sql<{ day: string }>`select distinct day::text as day from screen_days where day > ${day}::date order by day limit 40`;
  return rows.map((r) => String(r.day).slice(0, 10));
}

export async function gradeClosesRecords(sql: Sql, series: ReadonlyMap<string, { d: string[]; c: number[] }>): Promise<number> {
  const open = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${CLOSES_KIND} and subject = 'stocks' and graded_at is null order by slot limit 10`;
  let done = 0;
  for (const o of open) {
    const later = await laterSessions(sql, o.slot);
    if (later.length < CLOSES_RULES.h) continue;
    const rec = asJson<ClosesRecord>(o.detail);
    const labels = new Map<string, 0 | 1>();
    let waiting = 0;
    for (const [s, , close] of rec.rows) {
      const ser = series.get(s);
      const k = ser ? ser.d.indexOf(rec.day) : -1;
      const after = ser && k >= 0 ? ser.c.slice(k + 1) : [];
      // The record's own close is the base (a later split re-basing the stored series would read as a move otherwise).
      const scale = ser && k >= 0 && ser.c[k] > 0 ? close / ser.c[k] : 1;
      const y = closesLabel(close, after.map((x) => x * scale));
      if (y == null) waiting++;
      else labels.set(s, y);
    }
    if (waiting && later.length < CLOSES_RULES.dropAfter) continue;
    const out: ClosesOutcome | null = gradeSession(rec, labels);
    await sql`update estimates set graded_at = now(), hit = ${out ? out.gain > 0 : null}, outcome = ${JSON.stringify(out ?? { n: 0, big: 0, meanP: 0, gain: 0, dropped: rec.rows.length })}::jsonb where id = ${o.id} and graded_at is null`;
    done++;
  }
  return done;
}

export async function readClosesTally(sql: Sql, now: Date): Promise<ClosesTally> {
  const rows = await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${CLOSES_KIND} and subject = 'stocks' and slot >= ${CLOSES_FIRST_DAY} order by slot`;
  const outs = rows.filter((r) => r.outcome != null).map((r) => asJson<ClosesOutcome>(r.outcome)).filter((o) => o.n > 0);
  return keepVerdict(sql, CLOSES_ID, closesTally(rows.length, outs, now.toISOString().slice(0, 10)), (x) => x.state !== "filling in");
}

export async function collectExplosiveCloses(sql: Sql, opts: Opts = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const frozen = opts.frozen !== undefined ? opts.frozen : await frozenModel();
  if (!frozen) return "explosive closes: no frozen closes-only fit on this build (the fit has not run, or a control voided it)";
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return "explosive closes: no scan stored yet";
  const [prev] = await sql<{ value: unknown }>`select value from kv where key = ${CLOSES_VIEW_KEY}`;
  const had = prev ? asJson<ClosesView>(prev.value) : null;
  if (had?.day === day && !opts.force) return `explosive closes done for ${day}`;
  const markets = opts.markets ?? (await import("./universe-data.ts")).universe.markets;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from screen_days where day = ${day}::date`;
  if (Number(have?.n ?? 0) < markets.length * 0.6) return `explosive closes waits for the scan of ${day} (${have?.n ?? 0} of ${markets.length} stored)`;
  const [{ loadUnion }, { earningsParts }] = await Promise.all([import("./closes-daily.server.ts"), import("./explosive4.server.ts")]);
  const union = await loadUnion(sql, day);
  const [nextRow] = await sql<{ value: unknown }>`select value from kv where key = 'catalysts-next'`.catch(() => [] as Array<{ value: unknown }>);
  const recs = nextRow ? (asJson<{ recs?: Record<string, Lite> }>(nextRow.value).recs ?? {}) : {};
  const scored: Array<{ s: string; n: string; p: number; close: number }> = [];
  for (const m of markets) {
    const ser = union.series.get(m.s);
    if (!ser || ser.d[ser.d.length - 1] !== day) continue;
    const e = earningsParts(day, recs[m.s], null);
    const x = closesVector(ser.c, { ahead: e.ahead, since: e.since });
    if (!x) continue;
    const p = closesChance(frozen, x);
    if (p == null) continue;
    scored.push({ s: m.s, n: m.n, p, close: ser.c[ser.c.length - 1] });
  }
  scored.sort((a, b) => b.p - a.p || (a.s < b.s ? -1 : 1));
  const notes: string[] = [`${scored.length} of ${markets.length} stocks scored for ${day}`];
  if (day >= CLOSES_FIRST_DAY && scored.length) {
    const rec: ClosesRecord = { v: 1, day, month: frozen.month, base: frozen.base, n: scored.length, rows: scored.map((r) => [r.s, Math.round(r.p * 1e5) / 1e5, r.close]) };
    const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${CLOSES_KIND}, 'stocks', ${day}, ${dueAt(day)}::timestamptz, ${rec.n}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
    if (res.length) notes.push("record written");
  }
  const graded = await gradeClosesRecords(sql, union.series).catch(() => 0);
  if (graded) notes.push(`${graded} session${graded === 1 ? "" : "s"} graded`);
  const view: ClosesView = {
    v: 1, day, builtAt: now.toISOString(), scored: scored.length,
    top: scored.slice(0, 10),
    tally: await readClosesTally(sql, now).catch(() => null),
    note: day < CLOSES_FIRST_DAY ? `The record starts with the ${CLOSES_FIRST_DAY} session.` : null,
  };
  await sql`insert into kv (key, value, at) values (${CLOSES_VIEW_KEY}, ${JSON.stringify(view)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `explosive closes: ${notes.join("; ")}`;
}

/** The page's one read. */
export async function readExplosiveCloses(sql: Sql): Promise<ClosesView | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${CLOSES_VIEW_KEY}`;
  return row ? asJson<ClosesView>(row.value) : null;
}
