// The collector and the grader.
//
// Each run stores the prices it sees, writes down the estimates the site is
// showing right now, and grades the older ones whose outcome is known. An
// estimate is always written before its outcome exists and is never edited
// afterwards except to record that outcome, so the Record tab is a forward
// test, not a backtest.
import { dbSource, getSql, type Sql } from "@/lib/db";
import { estimateBtc } from "@/lib/btc-estimate";
import { dailyVol, entryLevels, exitLevels, ENTRY_HORIZON } from "@/lib/entry";
import { entryResults } from "@/lib/entry-results";
import { listBoard, loadBtcPulse } from "@/lib/market.functions";
import { loadNfl } from "@/lib/nfl.functions";
import { points, POSITIONS, type Line, type Pos } from "@/lib/nfl-model";

const UA = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };

async function getJson(url: string, ms = 15000): Promise<unknown> {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`Upstream ${res.status}`);
  return res.json();
}

/** Multi-row insert that works on both Postgres and the in-memory fallback. */
async function insertMany(sql: Sql, head: string, tail: string, width: number, rows: unknown[][], casts: string[] = []): Promise<void> {
  for (let i = 0; i < rows.length; i += 80) {
    const chunk = rows.slice(i, i + 80);
    const values = chunk.map((_, r) => `(${Array.from({ length: width }, (_, c) => `$${r * width + c + 1}${casts[c] ?? ""}`).join(",")})`).join(",");
    await sql.query(`${head} values ${values} ${tail}`, chunk.flat());
  }
}

type EstimateRow = [kind: string, subject: string, slot: string, dueAt: string, quoted: number | null, detail: string];

const writeEstimates = (sql: Sql, rows: EstimateRow[]) =>
  insertMany(sql, "insert into estimates (kind, subject, slot, due_at, quoted, detail)", "on conflict (kind, subject, slot) do nothing", 6, rows, ["", "", "", "::timestamptz", "::float8", "::jsonb"]);

// ---------------------------------------------------------------- collecting

async function collectPrices(sql: Sql): Promise<string> {
  const quotes = await listBoard();
  const rows = quotes.filter((q) => q.asOf && Number.isFinite(q.price) && q.price > 0).map((q) => [q.feed ?? q.id, q.kind, new Date(q.asOf!).toISOString(), q.price]);
  // The quote's own time is the key, so a closed market adds nothing on a repeat run.
  await insertMany(sql, "insert into price_points (symbol, kind, at, price)", "on conflict do nothing", 4, rows, ["", "", "::timestamptz", "::float8"]);
  return `prices ${rows.length}`;
}

async function collectBtc(sql: Sql): Promise<string> {
  const pulse = await loadBtcPulse();
  if (!pulse?.model) return "btc no model";
  const left = Math.round((Date.parse(pulse.settle) - Date.now()) / 1000);
  // Too close to the bell and the estimate is just the current price.
  if (left < 60) return "btc window closing";
  const est = estimateBtc(pulse.model, pulse.line, pulse.last, left);
  const side = est.pAbove >= 0.5 ? "above" : "below";
  await writeEstimates(sql, [["btc15", "BTC-USD", pulse.settle, pulse.settle, Math.max(est.pAbove, 1 - est.pAbove), JSON.stringify({ side, pAbove: est.pAbove, low: est.low, high: est.high, mid: est.mid, line: pulse.line, price: pulse.last, secondsLeft: left })]]);
  return "btc 1";
}

async function collectNfl(sql: Sql): Promise<string> {
  const board = await loadNfl();
  const rows: EstimateRow[] = [];
  for (const game of board.games) {
    if (game.state !== "pre") continue;
    for (const position of POSITIONS) {
      const pick = game.picks[position][0];
      if (!pick) continue;
      // Graded once the game should be over: kickoff plus four and a half hours.
      const due = new Date(Date.parse(game.when) + 4.5 * 3600 * 1000).toISOString();
      rows.push(["nfl-top", game.id, position, due, null, JSON.stringify({ pid: pick.pid, name: pick.name, team: pick.team, proj: pick.proj, game: `${game.away} at ${game.home}`, week: board.week, method: board.variant })]);
    }
  }
  await writeEstimates(sql, rows);
  return `nfl ${rows.length}`;
}

/** Daily closes for many symbols in a few requests. */
async function recentCloses(symbols: string[]): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  for (let i = 0; i < symbols.length; i += 20) {
    try {
      const url = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${symbols.slice(i, i + 20).map(encodeURIComponent).join(",")}&range=3mo&interval=1d`;
      const data = (await getJson(url)) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
      for (const row of data.spark?.result ?? []) {
        const closes = (row.response?.[0]?.indicators?.quote?.[0]?.close ?? []).filter((c): c is number => c != null && Number.isFinite(c) && c > 0);
        if (row.symbol && closes.length > 25) out.set(row.symbol, closes);
      }
    } catch { /* one batch can fail */ }
  }
  return out;
}

/** Once a day, after the US close: the three entry levels for every market on the board. */
async function collectEntries(sql: Sql, force: boolean): Promise<string> {
  const now = new Date();
  if (!force && now.getUTCHours() < 21) return "entries wait for the close";
  const day = now.toISOString().slice(0, 10);
  const seen = await sql<{ n: number }>`select count(*) as n from estimates where kind = 'exit' and slot like ${`${day}|%`}`;
  if (seen[0]?.n) return "entries done today";
  const quotes = (await listBoard()).filter((q) => q.feed);
  const closes = await recentCloses(quotes.map((q) => q.feed!));
  // Five sessions can span a weekend and a holiday.
  const due = new Date(now.getTime() + 8 * 86400000).toISOString();
  const rows: EstimateRow[] = [];
  for (const quote of quotes) {
    const series = closes.get(quote.feed!);
    const scored = entryResults.classes.find((cls) => cls.kind === quote.kind);
    const grid = scored?.grid;
    if (!series || !scored || !grid) continue;
    const vol = dailyVol(series, series.length - 1, 20);
    if (!vol) continue;
    const last = series[series.length - 1];
    for (const level of entryLevels(grid, last, vol)) {
      rows.push(["entry", quote.feed!, `${day}|${level.odds}`, due, level.odds, JSON.stringify({ kind: quote.kind, level: level.price, last, day })]);
    }
    for (const level of exitLevels(scored.riseGrid, last, vol)) {
      rows.push(["exit", quote.feed!, `${day}|${level.odds}`, due, level.odds, JSON.stringify({ kind: quote.kind, level: level.price, last, day })]);
    }
  }
  await writeEstimates(sql, rows);
  return `entries ${rows.length}`;
}

// ------------------------------------------------------------------- grading

type Open = { id: number; subject: string; slot: string; detail: Record<string, unknown>; made_at: string; due_at: string };

const openOf = (sql: Sql, kind: string, limit: number) =>
  sql<Open>`select id, subject, slot, detail, made_at, due_at from estimates where kind = ${kind} and graded_at is null and due_at < now() order by due_at limit ${limit}`;

const settle = (sql: Sql, id: number, hit: boolean | null, outcome: unknown) =>
  sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(outcome)}::jsonb where id = ${id} and graded_at is null`;

const asDetail = (value: unknown) => (typeof value === "string" ? (JSON.parse(value) as Record<string, unknown>) : (value as Record<string, unknown>));

async function gradeBtc(sql: Sql): Promise<string> {
  const open = await openOf(sql, "btc15", 200);
  if (!open.length) return "btc graded 0";
  const result = ((await getJson("https://query1.finance.yahoo.com/v8/finance/chart/BTC-USD?interval=5m&range=5d")) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> } }).chart?.result?.[0];
  const closeAt = new Map<number, number>();
  (result?.timestamp ?? []).forEach((stamp, i) => {
    const c = result?.indicators?.quote?.[0]?.close?.[i];
    if (stamp % 300 === 0 && c != null && Number.isFinite(c)) closeAt.set(stamp, c);
  });
  let done = 0;
  for (const row of open) {
    const end = Math.floor(Date.parse(row.slot) / 1000);
    // The window's last 5-minute bar starts five minutes before the bell.
    const close = closeAt.get(end - 300);
    const detail = asDetail(row.detail);
    if (close == null) {
      // The feed keeps five days. Past that the window can no longer be checked.
      if (Date.now() - Date.parse(row.due_at) > 4 * 86400000) await settle(sql, row.id, null, { missing: true });
      continue;
    }
    const above = close > Number(detail.line);
    await settle(sql, row.id, above === (detail.side === "above"), { close, above, inRange: close >= Number(detail.low) && close <= Number(detail.high) });
    done += 1;
  }
  return `btc graded ${done}`;
}

type Box = { boxscore?: { players?: Array<{ team?: { abbreviation?: string }; statistics?: Array<{ name?: string; keys?: string[]; athletes?: Array<{ athlete?: { id?: string; displayName?: string }; stats?: string[] }> }> }> }; header?: { competitions?: Array<{ status?: { type?: { completed?: boolean } } }> } };

function boxLines(summary: Box): Line[] {
  const lines = new Map<string, Line>();
  const num = (x: unknown) => Number(String(x ?? "").split("/")[0]) || 0;
  for (const side of summary.boxscore?.players ?? []) {
    for (const cat of side.statistics ?? []) {
      if (cat.name !== "rushing" && cat.name !== "receiving") continue;
      const at = (key: string) => cat.keys?.indexOf(key) ?? -1;
      for (const row of cat.athletes ?? []) {
        const pid = row.athlete?.id;
        if (!pid) continue;
        const line = lines.get(pid) ?? { pid, name: row.athlete?.displayName ?? pid, team: side.team?.abbreviation ?? "", ra: 0, ry: 0, rtd: 0, tgt: 0, rec: 0, recy: 0, rectd: 0 };
        const stat = (key: string) => (at(key) >= 0 ? num(row.stats?.[at(key)]) : 0);
        if (cat.name === "rushing") {
          line.ra = stat("rushingAttempts");
          line.ry = stat("rushingYards");
          line.rtd = stat("rushingTouchdowns");
        } else {
          line.tgt = stat("receivingTargets");
          line.rec = stat("receptions");
          line.recy = stat("receivingYards");
          line.rectd = stat("receivingTouchdowns");
        }
        lines.set(pid, line);
      }
    }
  }
  return [...lines.values()];
}

async function gradeNfl(sql: Sql): Promise<string> {
  const open = await openOf(sql, "nfl-top", 120);
  if (!open.length) return "nfl graded 0";
  const { nflSeason } = await import("@/lib/nfl-season");
  let done = 0;
  for (const gameId of [...new Set(open.map((row) => row.subject))]) {
    let summary: Box;
    try {
      summary = (await getJson(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${gameId}`)) as Box;
    } catch {
      continue;
    }
    if (!summary.header?.competitions?.[0]?.status?.type?.completed) continue;
    const lines = boxLines(summary);
    for (const row of open.filter((r) => r.subject === gameId)) {
      const detail = asDetail(row.detail);
      const field = lines.filter((l) => nflSeason.pos[l.pid] === (row.slot as Pos)).sort((a, b) => points(b) - points(a));
      const rank = field.findIndex((l) => l.pid === detail.pid);
      // A pick who never touched the ball is a miss, not a void.
      await settle(sql, row.id, rank === 0, { rank: rank < 0 ? null : rank + 1, of: field.length, best: field[0]?.name ?? null, bestPoints: field[0] ? points(field[0]) : null, pickPoints: rank >= 0 ? points(field[rank]) : 0 });
      done += 1;
    }
  }
  return `nfl graded ${done}`;
}

async function gradeEntries(sql: Sql): Promise<string> {
  const open = [...(await openOf(sql, "entry", 600)).map((row) => ({ ...row, side: "entry" as const })), ...(await openOf(sql, "exit", 600)).map((row) => ({ ...row, side: "exit" as const }))];
  if (!open.length) return "entries graded 0";
  let done = 0;
  // A bounded number of markets per run keeps a backlog from timing the run out.
  const symbols = [...new Set(open.map((row) => row.subject))].slice(0, 60);
  for (let i = 0; i < symbols.length; i += 8) {
    await Promise.all(symbols.slice(i, i + 8).map(async (symbol) => {
      let bars: Array<{ day: string; low: number; high: number }> = [];
      try {
        const result = ((await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1mo`)) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ low?: Array<number | null>; high?: Array<number | null>; close?: Array<number | null> }> } }> } }).chart?.result?.[0];
        const quote = result?.indicators?.quote?.[0];
        bars = (result?.timestamp ?? []).map((stamp, k) => ({
          day: new Date(stamp * 1000).toISOString().slice(0, 10),
          low: Math.min(quote?.low?.[k] ?? Infinity, quote?.close?.[k] ?? Infinity),
          high: Math.max(quote?.high?.[k] ?? -Infinity, quote?.close?.[k] ?? -Infinity),
        })).filter((bar) => Number.isFinite(bar.low) && Number.isFinite(bar.high));
      } catch {
        return;
      }
      for (const row of open.filter((r) => r.subject === symbol)) {
        const detail = asDetail(row.detail);
        const after = bars.filter((bar) => bar.day > String(detail.day)).slice(0, ENTRY_HORIZON);
        if (after.length < ENTRY_HORIZON) {
          if (Date.now() - Date.parse(row.due_at) > 14 * 86400000) await settle(sql, row.id, null, { missing: true });
          continue;
        }
        const low = Math.min(...after.map((bar) => bar.low));
        const high = Math.max(...after.map((bar) => bar.high));
        // A buy level trades when the low reaches down to it; a sell level when the high reaches up.
        const traded = row.side === "entry" ? low <= Number(detail.level) : high >= Number(detail.level);
        await settle(sql, row.id, traded, { low, high, through: after[after.length - 1].day });
        done += 1;
      }
    }));
  }
  return `levels graded ${done}`;
}

// ----------------------------------------------------------------- the run

export type RunReport = { ok: boolean; ms: number; notes: string[]; persistent: boolean };

/** One pass: store, write down, grade. Each step fails alone. */
export async function runCollector(options: { forceEntries?: boolean } = {}): Promise<RunReport> {
  const started = Date.now();
  const sql = await getSql();
  const notes: string[] = [];
  let ok = true;
  const step = async (name: string, work: () => Promise<string>) => {
    try {
      notes.push(await work());
    } catch (error) {
      ok = false;
      notes.push(`${name} failed: ${error instanceof Error ? error.message : "unknown"}`);
    }
  };
  await step("prices", () => collectPrices(sql));
  await step("btc", () => collectBtc(sql));
  await step("nfl", () => collectNfl(sql));
  await step("entries", () => collectEntries(sql, options.forceEntries === true));
  await step("grade btc", () => gradeBtc(sql));
  await step("grade nfl", () => gradeNfl(sql));
  await step("grade entries", () => gradeEntries(sql));
  const ms = Date.now() - started;
  await sql`insert into collector_runs (ok, ms, note) values (${ok}, ${ms}, ${notes.join(" · ")})`;
  return { ok, ms, notes, persistent: dbSource === "neon" };
}

// --------------------------------------------------------------- the record

export type RecordRow = { group: string; label: string; quoted: number | null; graded: number; hits: number; pending: number };

export type TrackRecord = {
  persistent: boolean;
  prices: { points: number; markets: number; first: string | null; last: string | null };
  entry: RecordRow[];
  exit: RecordRow[];
  btc: { graded: number; hits: number; quoted: number | null; inRange: number; pending: number };
  nfl: RecordRow[];
  runs: Array<{ at: string; ok: boolean; ms: number; note: string }>;
};

export async function trackRecord(): Promise<TrackRecord> {
  const sql = await getSql();
  const [prices] = await sql<{ points: number; markets: number; first: string | null; last: string | null }>`select count(*) as points, count(distinct symbol) as markets, to_char(min(at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as first, to_char(max(at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as last from price_points`;
  const entry = await sql<{ kind: string; quoted: number; graded: number; hits: number; pending: number }>`
    select detail->>'kind' as kind, quoted,
      count(*) filter (where hit is not null) as graded,
      count(*) filter (where hit) as hits,
      count(*) filter (where graded_at is null) as pending
    from estimates where kind = 'entry' group by 1, 2 order by 1, 2 desc`;
  const exit = await sql<{ kind: string; quoted: number; graded: number; hits: number; pending: number }>`
    select detail->>'kind' as kind, quoted,
      count(*) filter (where hit is not null) as graded,
      count(*) filter (where hit) as hits,
      count(*) filter (where graded_at is null) as pending
    from estimates where kind = 'exit' group by 1, 2 order by 1, 2 desc`;
  const [btc] = await sql<{ graded: number; hits: number; quoted: number | null; in_range: number; pending: number }>`
    select count(*) filter (where hit is not null) as graded,
      count(*) filter (where hit) as hits,
      avg(quoted) filter (where hit is not null) as quoted,
      count(*) filter (where (outcome->>'inRange')::boolean) as in_range,
      count(*) filter (where graded_at is null) as pending
    from estimates where kind = 'btc15'`;
  const nfl = await sql<{ slot: string; graded: number; hits: number; pending: number }>`
    select slot,
      count(*) filter (where hit is not null) as graded,
      count(*) filter (where hit) as hits,
      count(*) filter (where graded_at is null) as pending
    from estimates where kind = 'nfl-top' group by 1 order by 1`;
  const runs = await sql<{ at: string; ok: boolean; ms: number; note: string }>`select to_char(at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at, ok, ms, note from collector_runs order by id desc limit 6`;
  return {
    persistent: dbSource === "neon",
    prices: prices ?? { points: 0, markets: 0, first: null, last: null },
    entry: entry.map((row) => ({ group: row.kind, label: `${Math.round(row.quoted * 100)}% level`, quoted: row.quoted, graded: row.graded, hits: row.hits, pending: row.pending })),
    exit: exit.map((row) => ({ group: row.kind, label: `${Math.round(row.quoted * 100)}% level`, quoted: row.quoted, graded: row.graded, hits: row.hits, pending: row.pending })),
    btc: { graded: btc?.graded ?? 0, hits: btc?.hits ?? 0, quoted: btc?.quoted ?? null, inRange: btc?.in_range ?? 0, pending: btc?.pending ?? 0 },
    nfl: nfl.map((row) => ({ group: "nfl", label: row.slot, quoted: null, graded: row.graded, hits: row.hits, pending: row.pending })),
    runs,
  };
}
