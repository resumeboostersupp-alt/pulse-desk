// buys13: writes and grades the steadier stock list's shadow record (steady.ts; register
// 2026-12-28-buys13-steady-buy-forward). Last inside the learn5-card call of learn1-ratings.yml. Store only, no outside host.
// Its notes, its kv card and the dry route hold counts, never a return: returns are read at the registered looks only.
import type { Sql } from "../db.ts";
import { lastClosedSession, sessionsBetween } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import * as S from "./steady.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const day10 = (v: unknown) => String(v).slice(0, 10);
const num = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/** The session's list from the store, or why it waits. */
export async function buildSteady(sql: Sql, day: string): Promise<S.SteadyDetail | string> {
  const { sessionCoverage } = await import("../screener-opps.server.ts");
  const { unread } = await sessionCoverage(sql, day);
  if (unread) return unread;
  const spy = await sql<{ day: string; c: number }>`select day::text as day, close * adj_factor as c from closes_daily where symbol = 'SPY' and day <= ${day}::date order by day desc limit ${S.S13.closes}`;
  if (day10(spy[0]?.day ?? "") !== day || spy.length < S.S13.closes) return `SPY's stored closes do not reach ${day} with ${S.S13.closes} sessions`;
  spy.reverse();
  const rows = await sql<{ symbol: string; close: number; verdict: number | null; dollar_vol: number | null; dv_basis: string | null; cap: number | null; sector: string | null; built: string | null }>`
    select symbol, close, verdict, dollar_vol, dv_basis, cap, sector, sector_asof::text as built from screener_rows
    where day = ${day}::date and in_scan and kind = 'stock' and verdict is not null and close >= ${S.S13.close} and dv_basis = 'usual' and dollar_vol >= ${S.S13.dv}`;
  if (!rows.length) return "no stock easy to trade was read for the session";
  const symbols = rows.map((r) => String(r.symbol)), sessions = spy.map((r) => day10(r.day));
  const closes = new Map((await sql<{ symbol: string; c: number[] }>`select symbol, json_agg(close * adj_factor order by day) as c from closes_daily
    where symbol = any(${symbols}::text[]) and day = any(${sessions}::date[]) group by symbol having count(*) = ${S.S13.closes}`).map((r) => [String(r.symbol), asJson<number[]>(r.c).map(Number)]));
  const { readCiks } = await import("../sig7/one-class.server.ts");
  const { secKey } = await import("../sig7/one-class.ts");
  const ciks = await readCiks(sql, symbols), companies = [...new Set(ciks.values())];
  const reports = new Set((await sql<{ cik: string }>`select distinct ltrim(cik, '0') as cik from filing_queue where kind = 'periodic' and ltrim(cik, '0') = any(${companies}::text[])`).map((r) => String(r.cik)));
  return S.steadyOf(day, rows.map((r) => {
    const s = String(r.symbol), c = closes.get(s) ?? null, company = ciks.get(secKey(s)) ?? null, built = r.built ? sessions.filter((d) => d <= day10(r.built)).length - 1 : -1;
    return { symbol: s, close: Number(r.close), dollarVol: num(r.dollar_vol), dvBasis: r.dv_basis, verdict: num(r.verdict), cap: num(r.cap), sector: r.sector, company, reports: company != null && reports.has(company), closes: c, builtClose: c && built >= 0 ? c[built] : null };
  }), spy.map((r) => Number(r.c)));
}

/** Once a session, the newest closed one, written once. */
export async function writeSteady(sql: Sql, day: string): Promise<string> {
  if (day < S.S13.from) return `starts with the ${S.S13.from} session`;
  const [had] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${S.STEADY_KIND} and subject = 'stocks' and slot = ${day}`;
  if (Number(had?.n ?? 0)) return `${day} already written`;
  const d = await buildSteady(sql, day);
  if (typeof d === "string") return `waits: ${d}`;
  const due = new Date(Date.parse(`${sessionAfter(day, S.S13.h)}T21:00:00Z`)).toISOString();
  const ins = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${S.STEADY_KIND}, 'stocks', ${day}, ${due}::timestamptz, ${d.counts.buys}::float8, ${JSON.stringify(d)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
  return ins.length ? `${day} written (${d.counts.buys} BUYs among ${d.counts.pool} companies)` : `${day} already written`;
}

const listOn = async (sql: Sql, day: string): Promise<S.SteadyDetail | null> => {
  const [r] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${S.STEADY_KIND} and subject = 'stocks' and slot = ${day}`;
  return r ? asJson<S.SteadyDetail>(r.detail) : null;
};

export async function gradeSteadies(sql: Sql, o: { stored: string | null; until: number }): Promise<{ graded: number; waiting: number }> {
  const { spyOn } = await import("../screener-forward.server.ts");
  const { twinWindows } = await import("../buys8/strict-stopped.server.ts");
  let graded = 0, waiting = 0;
  for (const row of await sql<{ id: number; slot: string }>`select id, slot::text as slot from estimates where kind = ${S.STEADY_KIND} and subject = 'stocks' and graded_at is null order by slot`) {
    const day = day10(row.slot), hd = sessionAfter(day, S.S13.h);
    if (!o.stored || hd > o.stored || Date.now() > o.until) { waiting++; continue; }
    const d = (await listOn(sql, day))!, past = sessionsBetween(hd, o.stored), next = await listOn(sql, hd);
    // The list at the horizon is written the same evening or the next morning: its turnover is waited for, not guessed.
    if (!next && past < S.S13.waitSessions) { waiting++; continue; }
    const windows = await twinWindows(sql, d.rows.map((x) => x[0]), day, hd);
    if (S.steadyShare(d, hd, windows) < S.S13.decided && past < S.S13.waitSessions) { waiting++; continue; }
    const spy = await spyOn(sql, [day, hd]), out = S.gradeSteady(d, hd, windows, [spy.get(day) ?? null, spy.get(hd) ?? null], next);
    if (!out) { waiting++; continue; }
    await sql`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, outcome, detail)
      values (${S.STEADY_KIND_20}, 'stocks', ${day}, now(), now(), ${d.counts.held}::float8, ${JSON.stringify(out)}::jsonb, ${JSON.stringify({ registerId: S.STEADY_ID, day })}::jsonb) on conflict (kind, subject, slot) do nothing`;
    await sql`update estimates set graded_at = now() where id = ${row.id} and graded_at is null`;
    graded++;
  }
  return { graded, waiting };
}

export async function steadyCard(sql: Sql): Promise<S.SteadyCard> {
  const [w] = await sql<{ n: number; a: string | null; b: string | null }>`select count(*)::int as n, min(slot)::text as a, max(slot)::text as b from estimates where kind = ${S.STEADY_KIND} and subject = 'stocks'`;
  const [g] = await sql<{ n: number; stopped: number; left_out: number }>`select count(*)::int as n, coalesce(sum((outcome->'counts'->>'stopped')::int), 0)::int as stopped, coalesce(sum((outcome->'counts'->>'left out')::int), 0)::int as left_out from estimates where kind = ${S.STEADY_KIND_20} and subject = 'stocks'`;
  const newest = w?.b ? await listOn(sql, day10(w.b)) : null;
  return { registerId: S.STEADY_ID, written: Number(w?.n ?? 0), firstDay: w?.a ? day10(w.a) : null, lastDay: w?.b ? day10(w.b) : null, graded: Number(g?.n ?? 0), newest: newest?.counts ?? null, beta: newest?.beta ?? null, stopped: Number(g?.stopped ?? 0), leftOut: Number(g?.left_out ?? 0) };
}

/** The learn5-card call's last step: write the newest closed session, grade what is due, keep the counts. */
export async function runSteady(sql: Sql, now: Date = new Date()): Promise<string> {
  const wrote = await writeSteady(sql, lastClosedSession(now.getTime(), 15));
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const g = await gradeSteadies(sql, { stored: latest?.day ? day10(latest.day) : null, until: Date.now() + 10_000 });
  const card = await steadyCard(sql);
  if (card.written) await sql`insert into kv (key, value, at) values (${S.STEADY_CARD_KEY}, ${JSON.stringify(card)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `steadier stock list (shadow): ${wrote}; graded ${g.graded}, waiting ${g.waiting}`;
}

/** /api/jobs?mode=buys13-dry: the list the newest closed session would get, counts and the largest weights. Writes nothing, reads no return. */
export async function steadyDry(sql: Sql, now: Date = new Date()): Promise<Record<string, unknown>> {
  const day = lastClosedSession(now.getTime(), 15), t = Date.now(), d = await buildSteady(sql, day), card = await steadyCard(sql);
  if (typeof d === "string") return { ok: false, day, note: d, card, ms: Date.now() - t };
  return { ok: true, day, note: "a list can be written", counts: d.counts, beta: d.beta, poolBeta: d.poolBeta, largest: d.rows.slice(0, 10).map(([s, , share, weight]) => [s, share, weight]), card, ms: Date.now() - t };
}
