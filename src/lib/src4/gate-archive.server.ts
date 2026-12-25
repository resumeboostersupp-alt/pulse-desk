// src4 (register 2026-12-25-src4-props-gate-archive-amendment): the integrator's dry probe of Kalshi's archive routes
// for the props gate, the switch, and a read-only count. Route: /api/jobs (cron secret, database window):
//   mode=src4-gate-probe&dry=1   at most 3 requests through the site's Kalshi queue, NOTHING stored: (1) the archive's
//                                cutoff, (2) the archived markets of the oldest LEARN event the gate froze (or of an
//                                event the gate wrote "done" with 0 players, when there is one), (3) one archived
//                                market's hourly candles at its T-6h, compared with the quote the gate froze live for
//                                that ticker when it has one (the amendment's expected answer: the same quote).
//   mode=src4-gate-on|src4-gate-off   the switch (kv src4-gate-archive).
//   mode=src4-check&dry=1        counts only (asks nothing): the gate's events by slot, units by source and phase,
//                                whether b is frozen; and the Sleeper record's counts and cells.
// A refusal is reported as "refused <status>: stop" and the probe asks nothing further. Not advice.
import type { Sql } from "@/lib/db";
import { GATE_ARCHIVE_SWITCH, historicalCandlesPath, historicalEventMarketsPath, quoteAtAny, type ArchiveProbeLine } from "@/lib/src4/gate-archive";

async function kalshiGet(path: string): Promise<unknown> {
  const { kalshi } = await import("@/lib/odds.functions");
  return kalshi(path, "other", "props gate");
}

export async function setGateArchive(sql: Sql, on: boolean): Promise<{ ok: true; on: boolean }> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [GATE_ARCHIVE_SWITCH, JSON.stringify({ on, at: new Date().toISOString() })]);
  return { ok: true, on };
}

const obj = (v: unknown): Record<string, unknown> => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return o && typeof o === "object" ? (o as Record<string, unknown>) : {};
};

export async function probeGateArchive(sql: Sql): Promise<{ ok: boolean; at: string; lines: ArchiveProbeLine[] }> {
  const lines: ArchiveProbeLine[] = [];
  const one = async (id: string, path: string, rows: (raw: unknown) => number, sample: (raw: unknown) => unknown): Promise<unknown | null> => {
    try {
      const raw = await kalshiGet(path);
      const n = rows(raw);
      lines.push({ id, path, outcome: n > 0 ? "ok" : "answered, but empty (see sample)", rows: n, sample: sample(raw) });
      return n > 0 ? raw : null;
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      const refused = /Kalshi (403|418|429|451)|cooling off/.exec(msg);
      lines.push({ id, path, outcome: refused ? `refused ${refused[1] ?? "(cooling off)"}: stop` : `error: ${msg.slice(0, 120)}`, rows: 0, sample: null });
      return null;
    }
  };
  const cutoff = await one("kalshi-archive:cutoff", "/historical/cutoff", (r) => (Object.keys(obj(r)).length ? 1 : 0), (r) => obj(r));
  if (cutoff) {
    // An event the gate wrote done with nobody in it is the case the amendment fixes; else the oldest event it froze.
    const [empty] = await sql<{ subject: string }>`select subject from estimates where kind = 'props-gate-event' and slot in ('done', 'empty') and coalesce((detail->>'players')::int, 0) = 0 order by due_at limit 1`;
    const [unit] = await sql<{ ticker: string; event: string; t6: string; bid: number | null; ask: number | null; close: string }>`
      select detail->>'ticker' as ticker, detail->>'eventTicker' as event, detail->>'t6' as t6, (detail->>'bid')::float8 as bid, (detail->>'ask')::float8 as ask, detail->>'close' as close
        from estimates where kind = 'props-gate' and detail->>'bid' is not null order by detail->>'kickoffDay', subject limit 1`;
    const event = empty?.subject ?? unit?.event ?? null;
    if (event) {
      const mk = (await one("kalshi-archive:event-markets", historicalEventMarketsPath(event), (r) => (Array.isArray(obj(r).markets) ? (obj(r).markets as unknown[]).length : 0), (r) => ({
        event, why: empty ? "an event the gate wrote done with 0 players" : "the oldest LEARN event the gate froze live",
        markets: ((obj(r).markets as unknown[]) ?? []).slice(0, 3).map((m) => ({ ticker: obj(m).ticker, yes_sub_title: obj(m).yes_sub_title, result: obj(m).result, close_time: obj(m).close_time, status: obj(m).status })),
      }))) as { markets?: Array<{ ticker?: string; close_time?: string }> } | null;
      const tickers = new Set((mk?.markets ?? []).map((m) => m.ticker));
      const target = unit && !empty && tickers.has(unit.ticker) ? { ticker: unit.ticker, close: unit.close } : (mk?.markets ?? []).find((m) => m.ticker && m.close_time) ?? null;
      const ticker = target ? ("ticker" in target ? target.ticker : null) : null;
      const close = target ? ("close" in target ? (target as { close: string }).close : (target as { close_time?: string }).close_time) : null;
      if (ticker && close && Number.isFinite(Date.parse(close))) {
        const when = Math.floor(Date.parse(close) / 1000) - 6 * 3600;
        await one("kalshi-archive:candles", historicalCandlesPath(ticker, when - 6 * 3600, when), (r) => (Array.isArray(obj(r).candlesticks) ? (obj(r).candlesticks as unknown[]).length : 0), (r) => {
          const q = quoteAtAny((obj(r).candlesticks as Parameters<typeof quoteAtAny>[0]) ?? [], when);
          const live = unit && unit.ticker === ticker ? { bid: unit.bid, ask: unit.ask } : null;
          return { ticker, t6: new Date(when * 1000).toISOString(), archiveQuote: q, liveQuoteFrozen: live, same: live && q ? Math.abs((live.bid ?? NaN) - q.bid) < 1e-9 && Math.abs((live.ask ?? NaN) - q.ask) < 1e-9 : null, first: ((obj(r).candlesticks as unknown[]) ?? []).slice(-1) };
        });
      }
    }
  }
  return { ok: lines.length === 3 && lines.every((l) => l.outcome === "ok"), at: new Date().toISOString(), lines };
}

/** Counts only: asks no outside host and writes nothing. */
export async function src4Check(sql: Sql): Promise<Record<string, unknown>> {
  const events = await sql<{ slot: string; n: number; zero: number }>`select slot, count(*)::int as n, count(*) filter (where coalesce((detail->>'players')::int, 0) = 0)::int as zero from estimates where kind = 'props-gate-event' group by slot order by slot`;
  const units = await sql<{ phase: string | null; source: string | null; n: number }>`select detail->>'phase' as phase, coalesce(detail->>'source', 'live') as source, count(*)::int as n from estimates where kind = 'props-gate' group by 1, 2 order by 1, 2`;
  const [frozen] = await sql<{ value: unknown }>`select value from kv where key = 'props-gate-frozen'`;
  const [sw] = await sql<{ value: unknown }>`select value from kv where key = ${GATE_ARCHIVE_SWITCH}`;
  const { readSleeperProps } = await import("@/lib/src4/sleeper-props.server");
  return {
    gate: { events, units, bFrozen: frozen ? obj(frozen.value) : null, archiveSwitch: sw ? obj(sw.value) : null },
    sleeperProps: await readSleeperProps(sql),
  };
}
