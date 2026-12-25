// src5 (free sources round 5 of 10, 2026-12-25): the props gate's two procedural amendments, server side.
//   register 2026-12-25-src5-props-gate-settlement-value: readGateSettlements(sql, { write }) asks Kalshi's own
//     settlement fields for every frozen gate unit whose stored result is neither yes nor no (at most 4 requests:
//     live GET /markets?tickers= first, the archive GET /historical/markets?tickers= for the rest), and with write
//     keeps them in kv src5-gate-settlements. The frozen units are never rewritten; nothing is scored.
//   register 2026-12-25-src5-event-candles-same-quote: probeEventCandles(sql) reads at most 3 live LEARN events'
//     candles in one request each and compares every rung the freezer read per rung; stores nothing.
//   setEventCandles(sql, on): the freezer's switch (kv src5-event-candles), off until the probe passes.
// Routes (cron secret, database window): /api/jobs?mode=src5-gate-settle&dry=1 | &write=1,
// mode=src5-event-candles-probe&dry=1, mode=src5-event-candles-on|off (patches/src5-jobs.patch). Not advice.
import type { Sql } from "@/lib/db";
import { SETTLE_KEY, SETTLE_MAX_REQUESTS, SETTLE_UNITS, archiveTickersPath, batchesOf, liveTickersPath, settleLine, settlementOf, summarise, type SettleUnit, type Settlement } from "@/lib/src5/gate-settle";
import { EVENT_CANDLES_SWITCH, PROBE_EVENTS, compareRungs, eventCandlesPath, eventRange, parseEventCandles, storedRungs, verdictOf, type EventCandles, type StoredRung } from "@/lib/src5/event-candles";

const GATE_REGISTER = "2026-12-02-props-model-gate";
const SETTLE_REGISTER = "2026-12-25-src5-props-gate-settlement-value";
const CANDLES_REGISTER = "2026-12-25-src5-event-candles-same-quote";
const SERIES: Record<string, string> = { rush: "KXNFLRSHYDS", recyds: "KXNFLRECYDS", rec: "KXNFLREC" };

async function kalshiGet(path: string): Promise<unknown> {
  const { kalshi } = await import("@/lib/odds.functions");
  return kalshi(path, "other", "props gate");
}

const obj = (v: unknown): Record<string, unknown> => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return o && typeof o === "object" ? (o as Record<string, unknown>) : {};
};
const num = (v: unknown): number | null => (v == null || (typeof v === "string" && v.trim() === "") ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** A refusal stops the run (the pacer's rule); any other error is reported and the run goes on. */
function refusalOf(e: unknown): string | null {
  const msg = String((e as Error)?.message ?? e);
  const m = /Kalshi (403|418|429|451)|cooling off|queue is full/.exec(msg);
  return m ? (m[1] ? `refused ${m[1]}: stop` : `${m[0]}: stop`) : null;
}

export type ProbeLine = { id: string; path: string; outcome: string; rows: number };

// ---------------------------------------------------------------- settlement values

/** Frozen gate units whose stored result is neither yes nor no. Reads the store only. */
export async function unsettledGateUnits(sql: Sql): Promise<SettleUnit[]> {
  const rows = await sql<{ subject: string; quoted: number | null; detail: unknown; outcome: unknown }>`
    select subject, quoted, detail, outcome from estimates
     where kind = 'props-gate' and hit is null and coalesce(outcome->>'result', '') not in ('yes', 'no')
     order by subject`;
  return rows
    .map((r) => {
      const d = obj(r.detail);
      return {
        subject: String(r.subject), ticker: typeof d.ticker === "string" ? d.ticker : "", player: typeof d.player === "string" ? d.player : null, stat: typeof d.stat === "string" ? d.stat : null,
        week: num(d.week), kickoffDay: typeof d.kickoffDay === "string" ? d.kickoffDay : null, crowd: num(d.crowd) ?? num(r.quoted), wide: d.wide === true, result: String(obj(r.outcome).result ?? ""),
      };
    })
    .filter((u) => u.ticker);
}

export async function readGateSettlements(sql: Sql, opts: { write: boolean }): Promise<Record<string, unknown>> {
  const units = await unsettledGateUnits(sql);
  const lines: ProbeLine[] = [];
  const found = new Map<string, Settlement>();
  let requests = 0;
  let stopped: string | null = null;
  const ask = async (route: Settlement["route"], tickers: string[]) => {
    if (stopped || requests >= SETTLE_MAX_REQUESTS || !tickers.length) return;
    const path = route === "live" ? liveTickersPath(tickers) : archiveTickersPath(tickers);
    requests += 1;
    try {
      const raw = obj(await kalshiGet(path));
      const markets = Array.isArray(raw.markets) ? raw.markets : [];
      let n = 0;
      for (const m of markets) {
        const s = settlementOf(m, route);
        if (s && tickers.includes(s.ticker) && !found.has(s.ticker)) {
          found.set(s.ticker, s);
          n += 1;
        }
      }
      lines.push({ id: `kalshi-${route}:tickers`, path: path.slice(0, 120), outcome: n ? "ok" : "answered, but none of these tickers", rows: n });
    } catch (e) {
      const r = refusalOf(e);
      if (r) stopped = r;
      lines.push({ id: `kalshi-${route}:tickers`, path: path.slice(0, 120), outcome: r ?? `error: ${String((e as Error)?.message ?? e).slice(0, 120)}`, rows: 0 });
    }
  };
  const tickers = units.map((u) => u.ticker);
  for (const b of batchesOf(tickers)) await ask("live", b);
  for (const b of batchesOf(tickers.filter((t) => !found.has(t)))) await ask("archive", b);
  const summary = summarise(units, [...found.values()]);
  const asOf = new Date().toISOString();
  const source = "Kalshi GET /markets?tickers= (live), else GET /historical/markets?tickers= (archive)";
  const kept = { registerId: SETTLE_REGISTER, amends: GATE_REGISTER, asOf, source, units: SETTLE_UNITS, requests, stopped, summary: { ...summary, rows: undefined }, rows: summary.rows };
  let wrote = false;
  if (opts.write && !stopped && summary.answered > 0) {
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [SETTLE_KEY, JSON.stringify(kept)]);
    wrote = true;
  }
  return { ok: !stopped && summary.notAnswered.length < units.length, wrote, dry: !opts.write, asOf, requests, stopped, lines, summary: kept.summary, rows: summary.rows.map((r) => ({ subject: r.subject, ticker: r.ticker, player: r.player, week: r.week, crowd: r.crowd, wide: r.wide, stored: r.result, kind: r.kind, value: r.settlement?.settlementValue ?? null, expirationValue: r.settlement?.expirationValue ?? null, settledAt: r.settlement?.settlementTs ?? null, route: r.settlement?.route ?? null })) };
}

/** The Props page's line from the kept row (store only; null when nothing is kept). */
export async function loadGateSettleLine(sql: Sql) {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SETTLE_KEY}`;
  return row ? settleLine(obj(row.value)) : null;
}

// ---------------------------------------------------------------- event candlesticks

export async function setEventCandles(sql: Sql, on: boolean): Promise<{ ok: true; on: boolean }> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [EVENT_CANDLES_SWITCH, JSON.stringify({ on, at: new Date().toISOString(), registerId: CANDLES_REGISTER })]);
  return { ok: true, on };
}

/** The switch (kv src5-event-candles { on: true }); off, missing or unreadable is off. */
export async function eventCandlesOn(sql: Sql): Promise<boolean> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${EVENT_CANDLES_SWITCH}`;
    return obj(row?.value).on === true;
  } catch {
    return false;
  }
}

export async function probeEventCandles(sql: Sql): Promise<Record<string, unknown>> {
  // The newest still-live LEARN events the freezer read per rung (archived units carry detail.source and are left out).
  const events = await sql<{ event: string; stat: string; day: string }>`
    select detail->>'eventTicker' as event, max(detail->>'stat') as stat, max(detail->>'kickoffDay') as day from estimates
     where kind = 'props-gate' and detail->>'phase' = 'learn' and detail->>'source' is null and detail->>'eventTicker' is not null
     group by 1 order by 3 desc, 1 limit ${PROBE_EVENTS}`;
  const lines: ProbeLine[] = [];
  const answers = new Map<string, EventCandles>();
  const rungs: StoredRung[] = [];
  let stopped: string | null = null;
  for (const e of events) {
    const units = await sql<{ subject: string; detail: unknown }>`select subject, detail from estimates where kind = 'props-gate' and detail->>'eventTicker' = ${e.event}`;
    const mine: StoredRung[] = [];
    for (const u of units) {
      const d = obj(u.detail);
      if (typeof d.close === "string") mine.push(...storedRungs(e.event, u.subject, d.close, d.ladder));
    }
    const range = eventRange(units.map((u) => String(obj(u.detail).close ?? "")));
    const series = SERIES[e.stat];
    if (stopped || !range || !series || !mine.length) continue;
    const path = eventCandlesPath(series, e.event, range.start, range.end);
    try {
      const ev = parseEventCandles(await kalshiGet(path));
      answers.set(e.event, ev);
      rungs.push(...mine);
      lines.push({ id: "kalshi-event-candles", path, outcome: ev.byTicker.size ? "ok" : "answered, but empty", rows: ev.byTicker.size });
    } catch (err) {
      const r = refusalOf(err);
      if (r) stopped = r;
      lines.push({ id: "kalshi-event-candles", path, outcome: r ?? `error: ${String((err as Error)?.message ?? err).slice(0, 120)}`, rows: 0 });
    }
  }
  const c = compareRungs(rungs, answers);
  return {
    ok: !stopped && lines.length > 0 && lines.every((l) => l.outcome === "ok"),
    registerId: CANDLES_REGISTER,
    at: new Date().toISOString(),
    stopped,
    lines,
    events: events.map((e) => ({ event: e.event, stat: e.stat, kickoffDay: e.day })),
    compared: { ...c, differ: c.differ.slice(0, 20), differCount: c.differ.length },
    verdict: stopped ? "does not pass" : verdictOf(c),
    note: "Each rung's T-6h is taken from its unit's stored close time (the ladder keeps no close per rung); the per-rung window [close - 12 h, close - 6 h] and the gate's own quote rule are used. Nothing stored. The switch stays off unless the verdict is 'passes'.",
  };
}
