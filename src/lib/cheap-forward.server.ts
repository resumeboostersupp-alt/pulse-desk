// The forward record for the "Under $10" section (register 2026-12-02-cheap-stock-jump):
// the nightly writer, the grader and the loader. Rows go in the estimates table
// (migrations/0001) under their own kinds, so no new table is needed:
//
//   cheap-a / cheap-b   one row per flagged stock per session (at most 20 an arm),
//                       subject = symbol, slot = session day, quoted = the close.
//   cheap-base          one row per session, subject = "group", slot = session day,
//                       detail.members = every cheap-group stock and its close,
//                       detail.counted = the counted (first-in-20-sessions) flags of each arm.
//
// Every row is written after the close and before any outcome exists, and is
// never edited afterwards except to record that outcome. A repeat run is harmless:
// (kind, subject, slot) is unique and the insert does nothing on a conflict.
//
// The work is staged across collector runs, because one run cannot read a
// thousand charts inside its time limit: a run first reads every listed stock's
// recent closes in batches of twenty (the spark feed has no volume), then each
// run reads as many candidates' six-month charts as its budget allows, keeping
// progress in kv under "cheap-stage". When every candidate is read the session
// is written in one step.
//
// Host: query1.finance.yahoo.com only, identified as the collector identifies
// itself. A 403, a 429 or a web page is a refusal: it is written to kv under
// "cheap-refusal" and the section's reads stop for a day; no other client is tried.
import { getSql, type Sql } from "@/lib/db";
import { ARMS, armA, armBTop, CHEAP_RULE, dayStats, rankArm, type ArmId, type Bars, type DayStats } from "@/lib/cheap-screen";
import { armTally, BASE_KIND, baseTally, cheapCandidates, dueAtFor, FORWARD_KINDS, givenUp, gradeBase, gradeFlag, VANISHED, type ArmTally, type BaseAggregate, type BaseRecord, type BaseTally, type FlagRecord } from "@/lib/cheap-forward";
import { closeMinuteOf, lastClosedSession, newYorkNow } from "@/lib/nyse-calendar";

const UA = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const HOST = "query1.finance.yahoo.com";
const STAGE_KEY = "cheap-stage";
const REFUSAL_KEY = "cheap-refusal";
const COOL_OFF_MS = 24 * 3600 * 1000;

class Refused extends Error {
  constructor(readonly status: number) {
    super(`${HOST} refused (${status})`);
  }
}

async function getJson(url: string, ms = 20000): Promise<unknown> {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 403 || res.status === 429 || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(res.status);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`Upstream ${res.status}`);
  }
  return res.json();
}

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at } : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

async function noteRefusal(sql: Sql, status: number): Promise<void> {
  await writeKv(sql, REFUSAL_KEY, { host: HOST, status, at: new Date().toISOString() });
}

async function coolingOff(sql: Sql, now: Date): Promise<boolean> {
  const row = await readKv<{ at?: string }>(sql, REFUSAL_KEY);
  const at = row?.value?.at ? Date.parse(row.value.at) : NaN;
  return Number.isFinite(at) && now.getTime() - at < COOL_OFF_MS;
}

/** Minutes after the New York close before the day's bars are read as final. */
const SETTLE_MINUTES = 20;
/**
 * True from 20 minutes after the New York close (1 pm on a half day) until 9:00 the next session morning, and all day
 * on weekends and holidays. Read on New York time, so it does not shift with daylight saving.
 */
const afterClose = (now: Date) => {
  const { day, minute } = newYorkNow(now.getTime());
  const close = closeMinuteOf(day);
  return close == null || minute < 9 * 60 || minute >= close + SETTLE_MINUTES;
};
/** The session a run belongs to: the newest one that has closed. */
const sessionLabel = (now: Date) => lastClosedSession(now.getTime(), SETTLE_MINUTES);
/** Today's New York date while its session is open or still settling, else null: a bar with that date is not final. */
const unfinishedDay = (now: Date): string | null => {
  const { day } = newYorkNow(now.getTime());
  return closeMinuteOf(day) != null && lastClosedSession(now.getTime(), SETTLE_MINUTES) < day ? day : null;
};

type SparkSeries = { days: string[]; closes: number[] };

/** Daily closes with their dates, twenty symbols a request, five requests at a time. Throws Refused. Also read by the factor tilts (backdrop.server.ts), one request at a time. */
export async function sparkSeries(symbols: string[], range: string, opts: { /** false: a coarse first pass over the whole list, whose own charts are read next. */ fill?: boolean } = {}): Promise<Map<string, SparkSeries>> {
  const out = new Map<string, SparkSeries>();
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 20) chunks.push(symbols.slice(i, i + 20));
  let refused: Refused | null = null;
  for (let i = 0; i < chunks.length && !refused; i += 5) {
    await Promise.all(chunks.slice(i, i + 5).map(async (chunk) => {
      try {
        const url = `https://${HOST}/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=${range}&interval=1d`;
        const data = (await getJson(url)) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
        for (const row of data.spark?.result ?? []) {
          const stamps = row.response?.[0]?.timestamp ?? [];
          const raw = row.response?.[0]?.indicators?.quote?.[0]?.close ?? [];
          const days: string[] = [];
          const closes: number[] = [];
          raw.forEach((c, k) => {
            if (c == null || !Number.isFinite(c) || !(c > 0) || !stamps[k]) return;
            const day = new Date(stamps[k] * 1000).toISOString().slice(0, 10);
            if (days.length && days[days.length - 1] === day) closes[closes.length - 1] = c;
            else {
              days.push(day);
              closes.push(c);
            }
          });
          if (row.symbol && closes.length) out.set(row.symbol, { days, closes });
        }
      } catch (error) {
        if (error instanceof Refused) refused = error;
        /* otherwise one batch can fail */
      }
    }));
  }
  if (refused) throw refused;
  if (opts.fill === false) return out;
  // pipeline10: sessions Yahoo's answer left out, filled from the site's stored closes (pipeline10/dropped.ts).
  return (await (await import("./pipeline10/dropped.server.ts")).fillDropped(out)).series;
}

/** Six months of daily closes and volumes for one stock. Throws Refused. */
async function chartBars(symbol: string): Promise<Bars | null> {
  const result = ((await getJson(`https://${HOST}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=6mo`)) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null>; volume?: Array<number | null> }> } }> } }).chart?.result?.[0];
  const q = result?.indicators?.quote?.[0];
  const bars: Bars = { days: [], closes: [], volumes: [] };
  (result?.timestamp ?? []).forEach((t, k) => {
    const c = q?.close?.[k];
    const v = q?.volume?.[k];
    if (c == null || v == null || !Number.isFinite(c) || !(c > 0) || !Number.isFinite(v) || v < 0) return;
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    if (bars.days.length && bars.days[bars.days.length - 1] === day) {
      bars.closes[bars.closes.length - 1] = c;
      bars.volumes[bars.volumes.length - 1] = v;
      return;
    }
    bars.days.push(day);
    bars.closes.push(c);
    bars.volumes.push(v);
  });
  return bars.closes.length ? bars : null;
}

/** One stock's newest session, compact: [day, close, ret20, volumeMultiple, avgDollarVolume, high63, inGroup]. */
type Stat = [day: string, close: number, ret20: number, volumeMultiple: number, avgDollarVolume: number, high63: 0 | 1, inGroup: 0 | 1];

type Stage = { label: string; day: string | null; phase: "chart" | "done"; todo: string[]; stats: Record<string, Stat>; read: number; failed: number; note?: string };

const toStat = (s: DayStats): Stat => [s.day, s.close, s.ret20, s.volumeMultiple, s.avgDollarVolume, s.high63 ? 1 : 0, s.inGroup ? 1 : 0];
const fromStat = (t: Stat): DayStats => ({ day: t[0], close: t[1], ret20: t[2], volumeMultiple: t[3], avgDollarVolume: t[4], high63: t[5] === 1, inGroup: t[6] === 1 });

type BaseDetail = { day: string; members: Array<[string, number]>; counted: Record<ArmId, string[]>; raw: Record<ArmId, number>; candidates: number; read: number };
type FlagDetail = { day: string; close: number; ret20: number; volumeMultiple: number; rank: number; name: string };

/**
 * Once a session, after the close: each arm's flagged cheap stocks with the close,
 * written before any outcome exists. Staged across runs; each call spends at most
 * `budgetMs` on chart reads.
 */
export async function collectCheap(sql: Sql, options: { now?: Date; force?: boolean; budgetMs?: number } = {}): Promise<string> {
  const now = options.now ?? new Date();
  const budgetMs = options.budgetMs ?? 45_000;
  if (!options.force && !afterClose(now)) return "cheap waits for the close";
  if (await coolingOff(sql, now)) return `cheap paused for a day after ${HOST} refused`;
  const label = sessionLabel(now);
  let stage = (await readKv<Stage>(sql, STAGE_KEY))?.value ?? null;
  if (stage?.label === label && stage.phase === "done") return `cheap done for ${stage.day ?? label}`;

  try {
    if (!stage || stage.label !== label) {
      // Stage one: every listed stock's recent closes, to find the ones that could be cheap.
      const { cheapUniverse } = await import("@/lib/cheap-universe-data");
      const spark = await sparkSeries(cheapUniverse.markets.map((m) => m.s), "3mo", { fill: false });
      let newest: string | null = null;
      const closes = new Map<string, number[]>();
      // A forced run during the session must not write today's unfinished bar as a close.
      const openDay = unfinishedDay(now);
      for (const [s, raw] of spark) {
        const v = openDay && raw.days[raw.days.length - 1] === openDay ? { days: raw.days.slice(0, -1), closes: raw.closes.slice(0, -1) } : raw;
        closes.set(s, v.closes);
        const d = v.days[v.days.length - 1];
        if (d && (!newest || d > newest)) newest = d;
      }
      if (!newest) return "cheap: the price lookups failed";
      const [have] = await sql<{ n: number }>`select count(*) as n from estimates where kind = ${BASE_KIND} and slot = ${newest}`;
      if (have?.n) {
        await writeKv(sql, STAGE_KEY, { label, day: newest, phase: "done", todo: [], stats: {}, read: 0, failed: 0, note: "already stored" } satisfies Stage);
        return `cheap already stored for ${newest}`;
      }
      stage = { label, day: newest, phase: "chart", todo: cheapCandidates(closes), stats: {}, read: 0, failed: 0 };
      await writeKv(sql, STAGE_KEY, stage);
    }

    // Stage two: six-month charts for the candidates, as many as the budget allows, eight at a time.
    const started = Date.now();
    while (stage.todo.length && Date.now() - started < budgetMs) {
      const batch = stage.todo.slice(0, 8);
      const results = await Promise.allSettled(batch.map((s) => chartBars(s)));
      const refusal = results.find((r) => r.status === "rejected" && r.reason instanceof Refused);
      if (refusal) throw (refusal as PromiseRejectedResult).reason;
      results.forEach((r, k) => {
        const symbol = batch[k];
        if (r.status !== "fulfilled" || !r.value) {
          stage!.failed += 1;
          return;
        }
        stage!.read += 1;
        // The newest bar must be the session's: a bar from today before the close is not final.
        let bars = r.value;
        const cut = bars.days.findIndex((d) => d > stage!.day!);
        if (cut >= 0) bars = { days: bars.days.slice(0, cut), closes: bars.closes.slice(0, cut), volumes: bars.volumes.slice(0, cut) };
        const last = bars.days.length - 1;
        if (last < 0 || bars.days[last] !== stage!.day) return;
        const s = dayStats(bars, last);
        // Only the session's cheap group is kept; arm A reads high63 and the volume multiple from the stat.
        if (s?.inGroup) stage!.stats[symbol] = toStat(s);
      });
      stage.todo = stage.todo.slice(batch.length);
    }
    if (stage.todo.length) {
      await writeKv(sql, STAGE_KEY, stage);
      return `cheap read ${stage.read}, ${stage.todo.length} to go`;
    }
    const written = await writeSession(sql, stage);
    await writeKv(sql, STAGE_KEY, { ...stage, phase: "done", stats: {}, todo: [] } satisfies Stage);
    return written;
  } catch (error) {
    if (error instanceof Refused) {
      await noteRefusal(sql, error.status);
      if (stage) await writeKv(sql, STAGE_KEY, stage);
      return `cheap stopped: ${error.message}`;
    }
    throw error;
  }
}

/** The session's group, the counted flags of each arm and the written lists. */
async function writeSession(sql: Sql, stage: Stage): Promise<string> {
  const day = stage.day!;
  const { cheapUniverse } = await import("@/lib/cheap-universe-data");
  const names = new Map(cheapUniverse.markets.map((m) => [m.s, m.n]));
  const members = Object.entries(stage.stats)
    .map(([symbol, t]) => ({ symbol, ...fromStat(t) }))
    .filter((m) => m.inGroup);
  if (!members.length) return `cheap: no cheap-group stock had a bar for ${day}`;
  const rawA = new Set(members.filter((m) => armA(m)).map((m) => m.symbol));
  const rawB = armBTop(members.map((m) => ({ symbol: m.symbol, ret20: m.ret20 })));
  // First flag per 20 sessions: skip a stock counted in the same arm in any of the 19 stored sessions before this one.
  const prior = await sql<{ detail: unknown }>`select detail from estimates where kind = ${BASE_KIND} and slot < ${day} order by slot desc limit ${CHEAP_RULE.horizon - 1}`;
  const recent: Record<ArmId, Set<string>> = { A: new Set(), B: new Set() };
  for (const row of prior) {
    const d = asJson<BaseDetail>(row.detail);
    for (const arm of ["A", "B"] as ArmId[]) for (const s of d.counted?.[arm] ?? []) recent[arm].add(s);
  }
  const counted: Record<ArmId, string[]> = {
    A: [...rawA].filter((s) => !recent.A.has(s)).sort(),
    B: [...rawB].filter((s) => !recent.B.has(s)).sort(),
  };
  const due = dueAtFor(day);
  const base: BaseDetail = { day, members: members.map((m) => [m.symbol, m.close]), counted, raw: { A: rawA.size, B: rawB.size }, candidates: stage.read + stage.failed, read: stage.read };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${BASE_KIND}, ${"group"}, ${day}, ${due}::timestamptz, ${members.length}::float8, ${JSON.stringify(base)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  const notes: string[] = [];
  for (const arm of ARMS) {
    const pool = members.filter((m) => counted[arm.id].includes(m.symbol));
    const listed = rankArm(arm.id, pool);
    for (const [k, m] of listed.entries()) {
      const detail: FlagDetail = { day, close: m.close, ret20: m.ret20, volumeMultiple: m.volumeMultiple, rank: k + 1, name: names.get(m.symbol) ?? m.symbol };
      await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${FORWARD_KINDS[arm.id]}, ${m.symbol}, ${day}, ${due}::timestamptz, ${m.close}::float8, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing`;
    }
    notes.push(`${arm.id} ${listed.length}`);
  }
  return `cheap stored ${day}: group ${members.length}, ${notes.join(", ")}`;
}

/** Grades written rows whose 20 later sessions are now known. */
export async function gradeCheap(sql: Sql, now: Date = new Date()): Promise<string> {
  if (await coolingOff(sql, now)) return "cheap grading paused after a refusal";
  const due = await sql<{ id: number; kind: string; subject: string; slot: string; quoted: number | null; detail: unknown }>`
    select id, kind, subject, slot, quoted, detail from estimates
    where kind in (${FORWARD_KINDS.A}, ${FORWARD_KINDS.B}, ${BASE_KIND}) and graded_at is null and due_at < ${now.toISOString()}::timestamptz
    order by slot limit 400`;
  if (!due.length) return "cheap nothing to grade";
  const symbols = new Set<string>();
  const bases: Array<{ id: number; slot: string; detail: BaseDetail }> = [];
  for (const row of due) {
    if (row.kind === BASE_KIND) {
      const detail = asJson<BaseDetail>(row.detail);
      // Grade a few sessions of the base at a time; each is hundreds of symbols.
      if (bases.length >= 5) continue;
      bases.push({ id: row.id, slot: row.slot, detail });
      for (const [s] of detail.members) symbols.add(s);
    } else symbols.add(row.subject);
  }
  let series: Map<string, SparkSeries>;
  try {
    series = await sparkSeries([...symbols], "6mo");
  } catch (error) {
    if (error instanceof Refused) {
      await noteRefusal(sql, error.status);
      return `cheap grading stopped: ${error.message}`;
    }
    throw error;
  }
  let graded = 0;
  let closed = 0;
  let vanished = 0;
  // The newest session the market has closed, for grading a stock that stopped trading on the closes it has.
  const marketLast = lastClosedSession(now.getTime());
  for (const row of due) {
    if (row.kind === BASE_KIND) continue;
    const own = series.get(row.subject);
    const o = gradeFlag(row.slot, Number(row.quoted), own, marketLast);
    if (o) {
      await sql`update estimates set graded_at = now(), hit = ${o.jump}, outcome = ${JSON.stringify(o)}::jsonb where id = ${row.id} and graded_at is null`;
      graded += 1;
    } else if (givenUp(row.slot, now)) {
      // No series at all after every retry: the stock has left the feed, which for a cheap stock is mostly a
      // delisting. It is counted as a fall, not dropped (see cheap-forward.ts). A series without the flag day
      // (re-dated or re-adjusted) is still closed with no price.
      const outcome = own ? { noPrice: true } : VANISHED;
      await sql`update estimates set graded_at = now(), hit = ${own ? null : false}, outcome = ${JSON.stringify(outcome)}::jsonb where id = ${row.id} and graded_at is null`;
      if (own) closed += 1;
      else vanished += 1;
    }
  }
  for (const b of bases) {
    const agg = gradeBase(b.slot, b.detail.members, series, marketLast);
    if (agg) {
      await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(agg)}::jsonb where id = ${b.id} and graded_at is null`;
      graded += 1;
    } else if (givenUp(b.slot, now)) {
      await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ noPrice: true })}::jsonb where id = ${b.id} and graded_at is null`;
      closed += 1;
    }
  }
  return `cheap graded ${graded}${vanished ? `, ${vanished} gone from the feed counted as falls` : ""}${closed ? `, ${closed} closed without prices` : ""}`;
}

// ------------------------------------------------------------------ the board

export type CheapRow = { symbol: string; name: string; close: number; ret20: number; volumeMultiple: number; rank: number };

export type CheapBoard = {
  day: string | null;
  groupSize: number;
  arms: Array<{ id: ArmId; label: string; blurb: string; rows: CheapRow[]; counted: number; forward: ArmTally }>;
  base: BaseTally;
  /** Where the nightly writer is, if it is between runs. */
  stage: { label: string; day: string | null; phase: string; todo: number; read: number } | null;
  refusal: { status: number; at: string } | null;
};

/** The record's counts, kept in kv between views: they change only when a row is graded or the day changes. */
const TALLY_KEY = "cheap-tally";
type KeptTally = { key: string; arms: Record<ArmId, ArmTally>; base: BaseTally };

export async function loadCheapRecord(now: Date = new Date()): Promise<CheapBoard> {
  const sql = await getSql();
  const day = now.toISOString().slice(0, 10);
  // The flags are small (at most 40 a session). The base rows are not: each carries every member and every return,
  // so only what the board needs is read from them, and the full returns only when the counts must be redone.
  // The four reads are independent, so they go side by side (speed round 2026-12-07; they ran one after another, with
  // the stage and pause rows read last); the kept tally, the stage and the pause come back in one kv read.
  const [flagRows, [latestRow], [fingerprint], kvRows] = await Promise.all([
    sql<{ kind: string; subject: string; slot: string; detail: unknown; outcome: unknown }>`
    select kind, subject, slot, detail, outcome from estimates where kind in (${FORWARD_KINDS.A}, ${FORWARD_KINDS.B}) order by slot`,
    sql<{ slot: string; counted: unknown; members: number | null }>`
    select slot, detail->'counted' as counted, jsonb_array_length(detail->'members') as members from estimates where kind = ${BASE_KIND} order by slot desc limit 1`,
    sql<{ n: number; graded: number; last: string | null }>`
    select count(*)::int as n, count(graded_at)::int as graded, max(graded_at)::text as last from estimates where kind in (${FORWARD_KINDS.A}, ${FORWARD_KINDS.B}, ${BASE_KIND})`,
    sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[TALLY_KEY, STAGE_KEY, REFUSAL_KEY]}::text[])`,
  ]);
  const kvBy = new Map(kvRows.map((r) => [r.key, r.value]));
  const kvRead = <T,>(k: string): T | null => (kvBy.has(k) ? asJson<T>(kvBy.get(k)) : null);
  const key = `${day}|${fingerprint?.n ?? 0}|${fingerprint?.graded ?? 0}|${fingerprint?.last ?? ""}`;

  const flags: FlagRecord[] = [];
  const today: Record<ArmId, CheapRow[]> = { A: [], B: [] };
  for (const r of flagRows) {
    const outcome = r.outcome == null ? null : asJson<Record<string, unknown>>(r.outcome);
    const arm: ArmId = r.kind === FORWARD_KINDS.A ? "A" : "B";
    const noPrice = outcome?.noPrice === true;
    flags.push({ arm, symbol: r.subject, day: r.slot, outcome: outcome && !noPrice ? (outcome as unknown as FlagRecord["outcome"]) : null, noPrice });
    if (latestRow && r.slot === latestRow.slot) {
      const d = asJson<FlagDetail>(r.detail);
      today[arm].push({ symbol: r.subject, name: d.name, close: d.close, ret20: d.ret20, volumeMultiple: d.volumeMultiple, rank: d.rank });
    }
  }

  let kept = kvRead<KeptTally>(TALLY_KEY);
  if (!kept || kept.key !== key) {
    const baseRows = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${BASE_KIND} order by slot`;
    const base: BaseRecord[] = baseRows.map((r) => {
      const outcome = r.outcome == null ? null : asJson<Record<string, unknown>>(r.outcome);
      return { day: r.slot, agg: outcome && !outcome.noPrice ? (outcome as unknown as BaseAggregate) : null };
    });
    kept = { key, arms: { A: armTally("A", flags, base, day), B: armTally("B", flags, base, day) }, base: baseTally(base) };
    await writeKv(sql, TALLY_KEY, kept).catch(() => undefined);
  }
  const counted = latestRow?.counted == null ? null : asJson<Partial<Record<ArmId, string[]>>>(latestRow.counted);
  const stage = kvRead<Stage>(STAGE_KEY);
  const refusal = kvRead<{ status: number; at: string }>(REFUSAL_KEY);
  return {
    day: latestRow?.slot ?? null,
    groupSize: Number(latestRow?.members ?? 0),
    arms: ARMS.map((a) => ({
      ...a,
      rows: today[a.id].sort((x, y) => x.rank - y.rank),
      counted: counted?.[a.id]?.length ?? 0,
      forward: kept!.arms[a.id],
    })),
    base: kept.base,
    stage: stage ? { label: stage.label, day: stage.day, phase: stage.phase, todo: stage.todo.length, read: stage.read } : null,
    refusal: refusal && now.getTime() - Date.parse(refusal.at) < COOL_OFF_MS ? refusal : null,
  };
}
