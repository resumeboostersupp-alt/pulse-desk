// ratings6: the job of 2026-12-22-ratings5-insider-cluster-forward (/api/jobs?mode=ratings6-insider-grade, write
// window only; dry=1 writes nothing). Store only, no outside host. Each run forms the clusters again from the stored,
// insert-only Form 4 rows (ratings5's isPurchase and clustersOf, unchanged), writes each new cluster once (estimates kind
// ratings6-insider-cluster, subject = symbol, slot = firing session; on conflict nothing), labels it at 20 and 60
// sessions from closes_daily when those closes are stored, keeps the record in kv ratings6-insider-record, and judges
// once when due into kv ratings6-insider-verdict.
import type { Sql } from "../db.ts";
import { lateAcceptedSql } from "../filings/clock.ts";
import { reactionSession } from "../history/digest.ts";
import { nextSession } from "../nyse-calendar.ts";
import { WORLD_SUFFIX } from "../marketstack.ts";
import { clustersOf, type Purchase } from "../ratings5/edge.ts";
import * as G from "./insider-grade.ts";
import { storedDollarVolumes } from "../sig1/dollar-volume.server.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const msOf = (v: unknown): number => (v instanceof Date ? v.getTime() : v ? Date.parse(String(v)) : Number.NaN);
const dayOf = (v: unknown): string => String(v instanceof Date ? v.toISOString() : v).slice(0, 10);
const foreign = (s: string) => { const m = /\.([A-Z]{4,5})$/.exec(s.toUpperCase()); return m != null && m[1] in WORLD_SUFFIX; };

/** A purchase's known session: the first session whose close is after the later of its acceptance (else the day after its filing) and its storage. */
export function knownSession(accepted: unknown, filed: unknown, firstSeen: unknown): string {
  const a = msOf(accepted), f = msOf(firstSeen);
  const fromAccept = Number.isFinite(a) ? reactionSession(a) : nextSession(dayOf(filed));
  const fromSeen = Number.isFinite(f) ? reactionSession(f) : fromAccept;
  return fromAccept > fromSeen ? fromAccept : fromSeen;
}

type Detail = { registerId: string; symbol: string; day: string; close: number | null; dv: number | null; cost: number | null; why: string | null; /** sig1: decided again once with the stored dollar volume. */ redecided?: boolean };

/** Every eligible US closes_daily name's net from session k over h sessions (the registered baseline), and one stock's own. */
async function netsAt(sql: Sql, k: string, end: string, days20: readonly string[]) {
  const rows = await sql<{ symbol: string; c0: number; raw: number; c1: number | null }>`
    with a as (select symbol, close * adj_factor as c0, close as raw from closes_daily where day = ${k}::date),
         b as (select symbol, close * adj_factor as c1 from closes_daily where day = ${end}::date)
    select a.symbol, a.c0, a.raw, b.c1 from a left join b using (symbol)`;
  const kept = rows.filter((r) => !foreign(r.symbol));
  // sig1 (register 2026-12-23-sig1-insider-cluster-dollar-volume): closes_daily stores no volume, so the baseline's
  // dollar volumes come from stored rows that carry one (dollar-volume.server.ts), as the clusters' own do.
  const dvs = await storedDollarVolumes(sql, kept.map((r) => r.symbol), days20);
  return kept.map((r) => ({ ...r, dv: dvs.get(r.symbol)?.dv ?? null }));
}

/** The text a cluster gets when its close or stored dollar volume is under the registered floor. */
export const INELIGIBLE = "ineligible: close under $1 or median dollar volume under $1M";
/** sig1: a row written ineligible only because closes_daily's volume read as 0 (close $1 or more, dv 0 or none), with no label yet. */
export const ineligibleByZeroVolume = (d: { why: string | null; close: number | null; dv: number | null; redecided?: boolean } | null, outcome: unknown): boolean =>
  d != null && !d.redecided && d.why === INELIGIBLE && d.close != null && d.close >= 1 && (d.dv == null || d.dv === 0) && outcome == null;

export async function runInsiderGrade(sql: Sql, opts: { now?: Date; dry?: boolean; budgetMs?: number } = {}): Promise<{ ok: true; dry: boolean; source: { newestFirstSeen: string | null; rowsLast7Days: number; namesLast7Days: number; stale: boolean }; clusters: number; newClusters: number; labelled: number; waiting: number; record: G.CellRecord[]; judged: string | null; note: string }> {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 30_000);
  const sessions = (await sql<{ day: string }>`select day::text as day from closes_daily where symbol = 'SPY' and day >= '2026-06-01' order by day`).map((r) => r.day.slice(0, 10));
  const stored = sessions.at(-1) ?? null;
  // earn3: this record was registered while the SEC's times were read 4 to 5 hours late, and its clusters are formed again
  // on every run. It keeps that reading, or a cluster already written would fire a second time on another day
  // (research/earn/round3.md section 4; a record on the right clock would be a new entry).
  const rows = await sql.query<{ symbol: string; owner: string; code: string; plan: boolean | null; shares: number | null; price: number | null; trade_day: unknown; filed: unknown; accepted_at: unknown; first_seen: unknown }>(`
    select t.symbol, t.owner, t.code, t.plan, t.shares, t.price, t.trade_day, t.filed, ${lateAcceptedSql("f")} as accepted_at, t.first_seen
    from insider_trades t left join sec_filings f on f.accession = t.accession
    where t.code = 'P' and t.trade_day >= '2026-06-01'`);
  // The source: insider_trades, kept from the SEC's own Form 4 files by the company page's insider panel
  // (insider-filings.server.ts, server side, view-driven: a company nobody opened is not read). Not the Nasdaq
  // analyst-insider rows. A stale source is said, never read as a quiet zero.
  const [fresh] = await sql<{ newest: unknown; rows7: number; names7: number }>`
    select max(first_seen) as newest, count(*) filter (where first_seen > now() - interval '7 days')::int as rows7,
      count(distinct symbol) filter (where first_seen > now() - interval '7 days')::int as names7 from insider_trades`;
  const newest = fresh?.newest ? dayOf(fresh.newest) : null;
  const staleDays = newest ? Math.floor((now.getTime() - Date.parse(`${newest}T00:00:00Z`)) / 86_400_000) : null;
  const stale = staleDays == null || staleDays > G.IC.staleAfterDays;
  const source = { newestFirstSeen: newest, rowsLast7Days: fresh?.rows7 ?? 0, namesLast7Days: fresh?.names7 ?? 0, stale };
  const by = new Map<string, Purchase[]>();
  for (const r of rows) {
    const s = r.symbol.toUpperCase();
    if (foreign(s) || !r.trade_day) continue;
    const p: Purchase = { symbol: s, owner: r.owner ?? "", code: r.code, plan: r.plan, shares: r.shares == null ? null : Number(r.shares), price: r.price == null ? null : Number(r.price), tradeDay: dayOf(r.trade_day), knownSession: knownSession(r.accepted_at, r.filed, r.first_seen) };
    const a = by.get(s);
    if (a) a.push(p); else by.set(s, [p]);
  }
  const fired: Array<{ symbol: string; day: string }> = [];
  for (const [s, ps] of by) for (const day of clustersOf(ps, sessions, G.IC.firstAllowed)) fired.push({ symbol: s, day });
  const have = await sql<{ subject: string; slot: string; detail: unknown; outcome: unknown }>`select subject, slot, detail, outcome from estimates where kind = ${G.IC.kind}`;
  const known = new Map(have.map((r) => [`${r.subject}|${r.slot}`, r]));
  let newClusters = 0, labelled = 0, waiting = 0, left = 0, redecided = 0;
  const outs: G.ClusterOutcome[] = [];
  const all = [...fired].sort((a, b) => (a.day < b.day ? -1 : 1));
  // algo12: a pass that ran out of time holds only part of the clusters, so it judges nothing; the next one goes on.
  let whole = true;
  for (const c of all) {
    if (Date.now() > until) { whole = false; break; }
    const key = `${c.symbol}|${c.day}`;
    const idx = sessions.indexOf(c.day);
    const row = known.get(key);
    let detail = row ? asJson<Detail>(row.detail) : null;
    const days20 = sessions.slice(Math.max(0, idx - 19), idx + 1);
    if (!detail) {
      const [me] = await sql<{ raw: number }>`select close as raw from closes_daily where symbol = ${c.symbol} and day = ${c.day}::date`;
      const close = me?.raw == null ? null : Number(me.raw);
      const dv = close == null ? null : (await storedDollarVolumes(sql, [c.symbol], days20)).get(c.symbol)?.dv ?? null;
      const why = close == null ? "no closes_daily row on its firing session (unlabelled, counted)" : !G.eligible(close, dv ?? 0) ? INELIGIBLE : null;
      detail = { registerId: G.IC.registerId, symbol: c.symbol, day: c.day, close, dv, cost: close == null || dv == null ? null : G.costOf(close, dv), why };
      if (!opts.dry) await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail)
        values (${G.IC.kind}, ${c.symbol}, ${c.day}, ${new Date(Date.parse(`${sessions[idx] ?? c.day}T21:00:00Z`) + 90 * 86_400_000).toISOString()}::timestamptz, ${close}::float8, ${JSON.stringify(detail)}::jsonb)
        on conflict (kind, subject, slot) do nothing`;
      newClusters++;
    } else if (ineligibleByZeroVolume(detail, row?.outcome)) {
      // sig1: decided again once, with the stored dollar volume; firing session, close and price stay as written.
      const dv = (await storedDollarVolumes(sql, [c.symbol], days20)).get(c.symbol)?.dv ?? null;
      const why = G.eligible(detail.close!, dv ?? 0) ? null : INELIGIBLE;
      detail = { ...detail, dv, redecided: true, cost: dv == null ? null : G.costOf(detail.close!, dv), why };
      if (!opts.dry) await sql`update estimates set detail = ${JSON.stringify(detail)}::jsonb where kind = ${G.IC.kind} and subject = ${c.symbol} and slot = ${c.day} and outcome is null`;
      redecided++;
    }
    const prev = row?.outcome ? asJson<G.ClusterOutcome>(row.outcome) : null;
    const out: G.ClusterOutcome = prev ?? { symbol: c.symbol, day: c.day, close: detail.close ?? 0, dv: detail.dv ?? 0, cost: detail.cost ?? 0, h20: null, h60: null };
    if (detail.why) { left++; continue; }
    let changed = false;
    for (const h of G.IC.horizons) {
      const k2 = h === 20 ? "h20" : "h60";
      if (out[k2]) continue;
      const end = sessions[idx + h];
      if (!end || !stored || end > stored) { waiting++; continue; }
      const nets = await netsAt(sql, c.day, end, days20);
      const spy = nets.find((r) => r.symbol === "SPY");
      const me = nets.find((r) => r.symbol === c.symbol);
      if (!spy?.c1 || !me?.c1) { waiting++; continue; }
      const base: number[] = [];
      for (const r of nets) {
        if (r.symbol === "SPY" || r.c1 == null || r.dv == null || !G.eligible(Number(r.raw), Number(r.dv))) continue;
        base.push(G.netOf(Number(r.c0), Number(r.c1), Number(spy.c0), Number(spy.c1), G.costOf(Number(r.raw), Number(r.dv))));
      }
      out[k2] = { net: G.netOf(Number(me.c0), Number(me.c1), Number(spy.c0), Number(spy.c1), detail.cost ?? 0.01), base: base.length ? base.reduce((a, b) => a + b, 0) / base.length : null };
      changed = true;
      labelled++;
    }
    if (changed && !opts.dry) await sql`update estimates set outcome = ${JSON.stringify(out)}::jsonb, graded_at = ${out.h20 && out.h60 ? now.toISOString() : null}::timestamptz, hit = ${out.h60 ? out.h60.net > 0 : null}
      where kind = ${G.IC.kind} and subject = ${c.symbol} and slot = ${c.day}`;
    outs.push(out);
  }
  const record = [G.cellRecord(outs, "C20"), G.cellRecord(outs, "C60")];
  let judged: string | null = null;
  if (!opts.dry) {
    await sql`insert into kv (key, value, at) values (${G.IC.recordKey}, ${JSON.stringify({ at: now.toISOString(), source, clusters: all.length, unlabelledOrIneligible: left, waiting, cells: record })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    const today = now.toISOString().slice(0, 10);
    const [done] = await sql<{ value: unknown }>`select value from kv where key = ${G.IC.verdictKey}`;
    const graded60 = outs.filter((o) => o.h60 != null).length;
    if (!done && whole && G.isDue(today, graded60)) {
      const j = { registerId: G.IC.registerId, judgedOn: today, cells: [G.judgeCell(outs, "C20"), G.judgeCell(outs, "C60")] };
      await sql`insert into kv (key, value, at) values (${G.IC.verdictKey}, ${JSON.stringify(j)}::jsonb, now()) on conflict (key) do nothing`;
      judged = j.cells.map((x) => `${x.cell} ${x.verdict}`).join("; ");
    }
  }
  const staleNote = stale ? `no clusters collected: source stale since ${newest ?? "never (no Form 4 row stored)"}; ` : "";
  return { ok: true, dry: !!opts.dry, source, clusters: all.length, newClusters, labelled, waiting, record, judged, note: `${staleNote}insider clusters: ${all.length} fired after ${G.IC.firstAllowed} (${newClusters} new${redecided ? `, ${redecided} decided again with stored dollar volume` : ""}), ${labelled} label(s) ${opts.dry ? "would be written" : "written"}, ${waiting} waiting${judged ? `; judged once: ${judged}` : ""}` };
}
