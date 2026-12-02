// The collector and the grader.
//
// Each run stores the prices it sees, writes down the estimates the site is
// showing right now, and grades the older ones whose outcome is known. An
// estimate is always written before its outcome exists and is never edited
// afterwards except to record that outcome, so the Record tab is a forward
// test, not a backtest.
import { sayFor } from "./stack.ts";
import { dbSource, getSql, type Sql } from "@/lib/db";
import * as LIMITS from "@/lib/function-limits";
import { estimateBtc } from "@/lib/btc-estimate";
import { applySplits, CHALLENGE_RULE, CHALLENGE_SHARE, mark, openAccount, rebalance, type Account } from "@/lib/challenge";
import { SPIKE_KINDS, SPIKE_MOVE, SPIKE_VOLUME, spikeAt, type VolBar } from "@/lib/volume";
import { lastFullMonth } from "@/lib/buy-window";
import { entryLevels, entryVol, exitLevels, ENTRY_HORIZON, type DayBar } from "@/lib/entry";
import { entryResults } from "@/lib/entry-results";
import { bandOf, brier, PRICE_BANDS } from "@/lib/events";
import { listBoard, loadBoard, loadBtcPulse } from "@/lib/market.functions";
import { loadNfl } from "@/lib/nfl.functions";
import { FACTORS, topTenth } from "@/lib/factors";
import { points, POSITIONS, type Line, type Pos } from "@/lib/nfl-model";
import { loadEconomy, loadPolitics } from "@/lib/odds.functions";
import { loadProps } from "@/lib/props.functions";
import { loadWeather } from "@/lib/weather.functions";
import { metricsAt, SCREENS, SCREEN_HORIZON, type ScreenId } from "@/lib/screens";

const UA = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };

async function kalshiGate(url: string): Promise<void> {
  if (!url.includes("kalshi.com")) return;
  const { hostTurn, refusedSince, hostOf } = await import("@/lib/bets-guard");
  if (refusedSince(hostOf(url)) != null) throw new Error("Upstream cooling off after a refusal");
  if (!(await hostTurn(url, 8000))) throw new Error("Upstream queue is full");
}

async function getJson(url: string, ms = 15000): Promise<unknown> {
  // Kalshi requests take their turn in the site-wide queue and respect a refusal's cooling-off time.
  await kalshiGate(url);
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if ((res.status === 429 || res.status === 403) && url.includes("kalshi.com")) (await import("@/lib/bets-guard")).noteRefusal(new URL(url).host);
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
  const rows = quotes.filter((q) => q.asOf && Number.isFinite(q.price) && q.price > 0).map((q) => [q.feed ?? (q.kind === "crypto" ? `${q.id}@coinbase` : q.id), q.kind, new Date(q.asOf!).toISOString(), q.price]);
  // The quote's own time is the key, so a closed market adds nothing on a repeat run.
  await insertMany(sql, "insert into price_points (symbol, kind, at, price)", "on conflict do nothing", 4, rows, ["", "", "::timestamptz", "::float8"]);
  return `prices ${rows.length}`;
}

async function collectBtc(sql: Sql): Promise<string> {
  const pulse = await loadBtcPulse();
  if (!pulse?.model) return "btc no model";
  const left = Math.round((Date.parse(pulse.settle) - Date.now()) / 1000);
  // Too close to the bell and the estimate is just the current price.
  if (left < 300) return "btc window closing";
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
    if (game.homeWin != null) {
      // The betting line's favorite and the chance it implies.
      const side = game.homeWin >= 0.5 ? "home" : "away";
      const due = new Date(Date.parse(game.when) + 4.5 * 3600 * 1000).toISOString();
      rows.push(["game", game.id, "line", due, Math.max(game.homeWin, 1 - game.homeWin), JSON.stringify({ side, team: side === "home" ? game.home : game.away, game: `${game.away} at ${game.home}`, homeWin: game.homeWin, total: game.total, line: game.line, homeImplied: game.homeImplied, awayImplied: game.awayImplied })]);
    }
  }
  await writeEstimates(sql, rows);
  return `nfl ${rows.length}`;
}

/** Once a day per contract: the crowd's price for every event contract on the board, and ours beside it. */
async function collectCrowd(sql: Sql): Promise<string> {
  const cards = await loadBoard();
  const day = new Date().toISOString().slice(0, 10);
  const rows: EstimateRow[] = [];
  for (const card of cards) {
    // Weather contracts are written from the weather reader below, with the model's odds beside them.
    if (card.group === "Climate") continue;
    for (const row of card.rows) {
      if (!row.ticker || !row.closes || !(row.crowd > 0 && row.crowd < 1)) continue;
      // Settlement follows the close by an hour or two.
      const due = new Date(Date.parse(row.closes) + 2 * 3600 * 1000).toISOString();
      const hoursLeft = Math.round((Date.parse(row.closes) - Date.now()) / 3600000);
      if (hoursLeft < 0) continue;
      rows.push(["crowd", row.ticker, day, due, row.crowd, JSON.stringify({ group: card.group, title: card.title, label: row.label, ours: row.ours ?? null, hoursLeft, b: sayFor(card.group).b })]);
    }
  }
  // Economic and political contracts, when they settle soon enough to be worth a daily row.
  const soon = (closes: string | null) => closes != null && Date.parse(closes) > Date.now() && Date.parse(closes) - Date.now() < 45 * 86400000;
  const dueOf = (closes: string) => new Date(Date.parse(closes) + 2 * 3600 * 1000).toISOString();
  const hoursTo = (closes: string) => Math.round((Date.parse(closes) - Date.now()) / 3600000);
  for (const event of await loadEconomy().catch(() => [])) {
    for (const row of event.rows) {
      if (!soon(row.closes) || !(row.crowd > 0 && row.crowd < 1)) continue;
      rows.push(["crowd", row.ticker, day, dueOf(row.closes!), row.crowd, JSON.stringify({ group: "Economy", title: event.title, label: row.label, ours: row.ours ?? null, hoursLeft: hoursTo(row.closes!), b: sayFor("Economy").b })]);
    }
  }
  for (const city of await loadWeather().catch(() => [])) {
    for (const forecast of city.days) {
      // A day already under way is not a forecast any more: the crowd is reading
      // the thermometer. Only days that have not started are written down.
      if (forecast.settled || forecast.day < day) continue;
      for (const row of forecast.rows) {
        // Only an agreed price is written down for grading; a wide quote is not one.
        if (row.loose || !soon(row.closes) || !(row.crowd > 0 && row.crowd < 1)) continue;
        rows.push(["crowd", row.ticker, day, dueOf(row.closes!), row.crowd, JSON.stringify({ group: "Weather", title: `${city.place} ${city.kind}, ${forecast.day}`, label: row.label, ours: row.ours, hoursLeft: hoursTo(row.closes!), b: sayFor("Weather").b })]);
      }
    }
  }
  const props = await loadProps().catch(() => null);
  for (const game of props?.games ?? []) {
    for (const row of game.rows) {
      if (!soon(row.closes) || !(row.crowd > 0 && row.crowd < 1)) continue;
      rows.push(["crowd", row.ticker, day, dueOf(row.closes!), row.crowd, JSON.stringify({ group: "Props", title: game.label, label: `${row.player} ${row.threshold}+ ${row.stat}`, ours: row.ours, hoursLeft: hoursTo(row.closes!), b: sayFor("Props").b })]);
    }
  }
  const politics = await loadPolitics().catch(() => null);
  for (const field of politics?.kalshi ?? []) {
    if (!soon(field.closes)) continue;
    for (const outcome of field.outcomes) {
      if (!outcome.ticker || !(outcome.p > 0 && outcome.p < 1)) continue;
      rows.push(["crowd", outcome.ticker, day, dueOf(field.closes!), outcome.p, JSON.stringify({ group: "Politics", title: field.title, label: outcome.name, ours: field.ourPick?.basis === "source" && !field.ourPick.partial ? (field.ourPick.byTicker?.[outcome.ticker] ?? null) : null, hoursLeft: hoursTo(field.closes!), b: sayFor("Politics").b })]);
    }
  }
  await writeEstimates(sql, rows);
  return `crowd ${rows.length}`;
}

/** Six months of daily highs, lows and closes per market. One request each, a few at a time. */
async function recentRanges(symbols: string[]): Promise<Map<string, DayBar[]>> {
  const out = new Map<string, DayBar[]>();
  for (let i = 0; i < symbols.length; i += 8) {
    await Promise.all(symbols.slice(i, i + 8).map(async (symbol) => {
      try {
        const result = ((await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=6mo`)) as { chart?: { result?: Array<{ indicators?: { quote?: Array<{ close?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null> }> } }> } }).chart?.result?.[0];
        const quote = result?.indicators?.quote?.[0];
        const bars: DayBar[] = [];
        (quote?.close ?? []).forEach((c, k) => {
          const h = quote?.high?.[k];
          const l = quote?.low?.[k];
          if (c != null && Number.isFinite(c) && c > 0) bars.push(h != null && l != null && h > 0 && l > 0 ? { c, h: Math.max(h, c), l: Math.min(l, c) } : { c });
        });
        if (bars.length > 70) out.set(symbol, bars);
      } catch { /* one market can fail */ }
    }));
  }
  return out;
}

/** Daily closes for many symbols in a few requests. */
export async function recentCloses(symbols: string[]): Promise<Map<string, number[]>> {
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

/** True from the US close (21:00 UTC) until shortly before the next open (13:00 UTC). */
const afterClose = (now: Date) => now.getUTCHours() >= 21 || now.getUTCHours() < 13;

/** The session a run belongs to: today's once it has closed, otherwise the one before. */
const sessionDay = (now: Date) => new Date(now.getTime() - (now.getUTCHours() >= 21 ? 0 : 86400000)).toISOString().slice(0, 10);

/** Once a day, after the US close: the three entry levels for every market on the board. */
async function collectEntries(sql: Sql, force: boolean): Promise<string> {
  const now = new Date();
  // Any run between the US close and the next open will do: the last bar is final then.
  if (!force && !afterClose(now)) return "entries wait for the close";
  const day = sessionDay(now);
  const seen = await sql<{ n: number }>`select count(*) as n from estimates where kind = 'exit' and slot like ${`${day}|%`}`;
  if (seen[0]?.n) return "entries done for this session";
  // On a Saturday or Sunday session only coins have a new bar; every other market's last bar is still Friday's,
  // and writing it again would count Friday's levels two or three times.
  const weekend = [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
  const quotes = (await listBoard()).filter((q) => q.feed && (!weekend || q.kind === "crypto"));
  const history = await recentRanges(quotes.map((q) => q.feed!));
  // Five sessions can span a weekend and a holiday.
  const due = new Date(now.getTime() + 8 * 86400000).toISOString();
  const rows: EstimateRow[] = [];
  for (const quote of quotes) {
    const series = history.get(quote.feed!);
    const scored = entryResults.classes.find((cls) => cls.kind === quote.kind);
    const grid = scored?.grid;
    if (!series || !scored || !grid) continue;
    const vol = entryVol(series, series.length - 1);
    if (!vol) continue;
    const last = series[series.length - 1].c;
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

/** Daily closes and the date of the newest one, for many symbols at once. */
async function recentBars(symbols: string[]): Promise<Map<string, { closes: number[]; days: string[]; day: string }>> {
  const out = new Map<string, { closes: number[]; days: string[]; day: string }>();
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 20) chunks.push(symbols.slice(i, i + 20));
  // A few requests at a time: enough to finish in seconds, few enough to stay polite.
  for (let i = 0; i < chunks.length; i += 5) {
    await Promise.all(chunks.slice(i, i + 5).map(async (chunk) => {
      try {
        const url = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=6mo&interval=1d`;
        const data = (await getJson(url, 20000)) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
        for (const row of data.spark?.result ?? []) {
          const stamps = row.response?.[0]?.timestamp ?? [];
          const raw = row.response?.[0]?.indicators?.quote?.[0]?.close ?? [];
          const closes: number[] = [];
          const days: string[] = [];
          let last = 0;
          raw.forEach((c, k) => {
            if (c != null && Number.isFinite(c) && c > 0 && stamps[k]) {
              closes.push(c);
              days.push(new Date(stamps[k] * 1000).toISOString().slice(0, 10));
              last = stamps[k];
            }
          });
          if (row.symbol && closes.length > 70 && last) out.set(row.symbol, { closes, days, day: new Date(last * 1000).toISOString().slice(0, 10) });
        }
      } catch { /* one batch can fail */ }
    }));
  }
  return out;
}

/** Once a day, after the US close: every market in the universe, measured and flagged. */
async function collectScreen(sql: Sql, force: boolean): Promise<string> {
  if (!force) {
    if (!afterClose(new Date())) return "scan waits for the close";
    // On a weekend the newest session is already stored, so the run log is the guard.
    const recent = await sql<{ n: number }>`select count(*) as n from collector_runs where note like '%scan stored%' and at > now() - interval '20 hours'`;
    if (recent[0]?.n) return "scan done today";
  }
  const { universe } = await import("@/lib/universe-data");
  const bars = await recentBars(universe.markets.map((m) => m.s));
  const rows: unknown[][] = [];
  for (const [symbol, { closes, day }] of bars) {
    const m = metricsAt(closes, closes.length - 1);
    if (!m) continue;
    const flags = Object.fromEntries(SCREENS.map((screen) => [screen.id, screen.flag(m)])) as Record<ScreenId, boolean>;
    rows.push([symbol, day, m.close, m.ret1, m.ret5, m.ret20, m.z, flags.surge, flags.plunge, flags.high, flags.low]);
  }
  await insertMany(sql, "insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63)", "on conflict do nothing", 11, rows, ["", "::date", "::float8", "::float8", "::float8", "::float8", "::float8", "::boolean", "::boolean", "::boolean", "::boolean"]);
  return `scan stored ${rows.length} of ${universe.markets.length}`;
}

/**
 * Once a day: every stock in the universe ranked by each selection rule, from
 * ten years of month-end closes. The lists are stored for the Plays tab, and
 * once a month the twelve-month-strongest-tenth list is written down to be graded.
 */
async function collectPlays(sql: Sql, force: boolean): Promise<string> {
  if (!force) {
    // A month has ended and the stored ranking is from the one before: re-rank now, not at the next close.
    const [stored] = await sql<{ as_of: string | null; age: number | null }>`select value->>'asOf' as as_of, extract(epoch from (now() - at)) as age from kv where key = 'plays'`;
    const behind = stored?.as_of != null && stored.as_of < lastFullMonth(new Date());
    if (behind) {
      // If the feed has no finished month yet, try again in two hours rather than every run.
      if (Number(stored?.age ?? Infinity) < 2 * 3600) return "plays re-rank retries later";
    } else {
      const [fresh] = await sql<{ n: number }>`select count(*) as n from kv where key = 'plays' and at > now() - interval '20 hours'`;
      if (fresh?.n) return "plays fresh";
      if (!afterClose(new Date())) return "plays wait for the close";
    }
  }
  const { universe } = await import("@/lib/universe-data");
  const info = new Map(universe.markets.map((m) => [m.s, m]));
  const symbols = universe.markets.map((m) => m.s);
  const raw = new Map<string, Map<string, number>>();
  const months = new Set<string>();
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 20) chunks.push(symbols.slice(i, i + 20));
  for (let i = 0; i < chunks.length; i += 5) {
    await Promise.all(chunks.slice(i, i + 5).map(async (chunk) => {
      try {
        const data = (await getJson(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=2y&interval=1mo`, 20000)) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
        for (const row of data.spark?.result ?? []) {
          const byMonth = new Map<string, number>();
          (row.response?.[0]?.timestamp ?? []).forEach((stamp, k) => {
            const c = row.response?.[0]?.indicators?.quote?.[0]?.close?.[k];
            if (c != null && Number.isFinite(c) && c > 0) byMonth.set(new Date(stamp * 1000).toISOString().slice(0, 7), c);
          });
          if (row.symbol && byMonth.size >= 14) {
            raw.set(row.symbol, byMonth);
            for (const m of byMonth.keys()) months.add(m);
          }
        }
      } catch { /* one batch can fail */ }
    }));
  }
  // The running month is unfinished, so rankings are read at the last month that has ended.
  // Judged by the calendar, not by which bars the feed happens to have: on the first of a month,
  // before any trading, the newest bar is the month that just finished and must be kept.
  const finished = lastFullMonth(new Date());
  const calendar = [...months].sort().filter((m) => m <= finished);
  if (calendar.length < 13 || raw.size < 500) return `plays skipped: only ${raw.size} stocks loaded`;
  const series = new Map([...raw].map(([symbol, byMonth]) => [symbol, calendar.map((m) => byMonth.get(m) ?? null)]));
  const at = calendar.length - 1;
  const lists: Record<string, unknown[]> = {};
  // Also among the six-month winners: the narrowing of the list that beat the list itself in both halves of history.
  const sixRule = FACTORS.find((f) => f.id === "momentum6");
  const alsoSix = new Set(sixRule ? topTenth(sixRule, series, at).map((pick) => pick.symbol) : []);
  // How many month-ends running each name has been on the lead list, and who just left it.
  const past: Array<Set<string>> = [];
  for (let back = 1; back <= 12 && at - back >= 12; back++) past.push(new Set(topTenth(FACTORS[0], series, at - back).map((pick) => pick.symbol)));
  const runOf = (symbol: string) => {
    let run = 1;
    for (const members of past) {
      if (!members.has(symbol)) break;
      run += 1;
    }
    return run;
  };
  for (const factor of FACTORS) {
    // The lead rule keeps its whole top tenth, with what the Opportunities page needs to explain each name.
    const whole = factor.id === FACTORS[0].id;
    lists[factor.id] = topTenth(factor, series, at).slice(0, whole ? 400 : 40).map((pick, rank) => {
      const closes = series.get(pick.symbol)!;
      const now = closes[at];
      const yearAgo = closes[at - 12];
      const monthAgo = closes[at - 1];
      return {
        symbol: pick.symbol,
        name: info.get(pick.symbol)?.n ?? pick.symbol,
        sector: info.get(pick.symbol)?.sec ?? "",
        cap: info.get(pick.symbol)?.cap ?? 0,
        score: pick.score,
        rank: rank + 1,
        // Above where it stood twelve months ago, and how the latest month went.
        up12: now != null && yearAgo != null ? now > yearAgo : null,
        month1: now != null && monthAgo != null ? now / monthAgo - 1 : null,
        six: alsoSix.has(pick.symbol),
        months: whole ? runOf(pick.symbol) : undefined,
      };
    });
  }
  const current = new Set(topTenth(FACTORS[0], series, at).map((pick) => pick.symbol));
  const left = [...(past[0] ?? [])].filter((symbol) => !current.has(symbol)).map((symbol) => ({ symbol, name: info.get(symbol)?.n ?? symbol, sector: info.get(symbol)?.sec ?? "", cap: info.get(symbol)?.cap ?? 0, score: 0 })).sort((a, b) => b.cap - a.cap);
  const value = JSON.stringify({ asOf: calendar[at], stocks: series.size, lists, left });
  await sql`insert into kv (key, value, at) values ('plays', ${value}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  // The whole top tenth, not just the forty shown, is what gets graded.
  const whole = topTenth(FACTORS[0], series, at).map((pick) => pick.symbol);
  const due = new Date(Date.now() + 31 * 86400000).toISOString();
  await writeEstimates(sql, [["factor", FACTORS[0].id, calendar[at], due, null, JSON.stringify({ symbols: whole, asOf: calendar[at], from: new Date().toISOString().slice(0, 10) })]]);
  return `plays ${series.size} ranked`;
}

/** A month on: did the stocks a rule picked beat the average stock? Read from the nightly scans. */
async function gradePlays(sql: Sql): Promise<string> {
  const open = await openOf(sql, "factor", 12);
  if (!open.length) return "plays graded 0";
  const [end] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  if (!end?.day) return "plays graded 0";
  // Is any list old enough to grade? Checked before the download, which is only worth making once a month.
  const ready = open.filter((row) => Date.parse(end.day!) - Date.parse(String(asDetail(row.detail).from)) >= 27 * 86400000);
  if (!ready.length) return "plays graded 0";
  // Each stock's move is read from one freshly fetched series, which the feed has already
  // restated for splits. Stored closes from different days cannot be compared that way:
  // a two-for-one split between them would look like a fall of half.
  const { universe } = await import("@/lib/universe-data");
  const bars = await recentBars(universe.markets.map((m) => m.s));
  if (bars.size < 500) return "plays grading skipped: prices did not load";
  let done = 0;
  for (const row of ready) {
    const detail = asDetail(row.detail);
    const from = String(detail.from);
    const picks = (detail.symbols as string[]) ?? [];
    const moveOf = (symbol: string): { move: number; carried: boolean } | null => {
      const series = bars.get(symbol);
      if (!series) return null;
      const i0 = series.days.findIndex((day) => day >= from);
      if (i0 < 0) return null;
      // A stock whose prices stop early was acquired or delisted: it is counted at its last price.
      const carried = Date.parse(end.day!) - Date.parse(series.day) > 5 * 86400000;
      return { move: series.closes[series.closes.length - 1] / series.closes[i0] - 1, carried };
    };
    const top = picks.map(moveOf);
    const all = [...bars.keys()].map(moveOf).filter((m): m is { move: number; carried: boolean } => m != null);
    const held = top.filter((m): m is { move: number; carried: boolean } => m != null);
    if (held.length < 20 || all.length < 500) continue;
    const avg = (list: Array<{ move: number }>) => list.reduce((sum, m) => sum + m.move, 0) / list.length;
    await settle(sql, row.id, avg(held) > avg(all), {
      top: avg(held),
      all: avg(all),
      from,
      to: end.day,
      held: held.length,
      // Names on the list with no price series at all, and names whose series ended early.
      missing: top.length - held.length,
      carried: held.filter((m) => m.carried).length,
      basis: "one split-adjusted series per stock",
    });
    done += 1;
  }
  return `plays graded ${done}`;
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

type Side = { homeAway?: string; winner?: boolean; score?: string };
type Box = { boxscore?: { players?: Array<{ team?: { abbreviation?: string }; statistics?: Array<{ name?: string; keys?: string[]; athletes?: Array<{ athlete?: { id?: string; displayName?: string }; stats?: string[] }> }> }> }; header?: { competitions?: Array<{ status?: { type?: { completed?: boolean } }; competitors?: Side[] }> } };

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

/** Reads each closed contract's result from the exchange. Slowly: it allows only a modest request rate. */
async function gradeCrowd(sql: Sql): Promise<string> {
  const open = await openOf(sql, "crowd", 400);
  if (!open.length) return "crowd graded 0";
  let done = 0;
  const tickers = [...new Set(open.map((row) => row.subject))].slice(0, 60);
  for (const ticker of tickers) {
    let market: { result?: string; status?: string; expiration_value?: string } | undefined;
    let failed = false;
    try {
      market = ((await getJson(`https://api.elections.kalshi.com/trade-api/v2/markets/${encodeURIComponent(ticker)}`)) as { market?: typeof market }).market;
    } catch {
      failed = true;
    }
    if (!failed) await new Promise((resolve) => setTimeout(resolve, 150));
    if (market?.result !== "yes" && market?.result !== "no") {
      // A contract with no yes or no two weeks past its due time is closed without a score, as entry rows are,
      // so one delayed or voided event cannot fill the grading window and hold every other contract back.
      for (const row of open.filter((r) => r.subject === ticker)) {
        if (Date.now() - Date.parse(row.due_at) > 14 * 86400000) await settle(sql, row.id, null, { result: market?.result ?? null, unsettled: true });
      }
      continue;
    }
    for (const row of open.filter((r) => r.subject === ticker)) {
      await settle(sql, row.id, market.result === "yes", { result: market.result, value: market.expiration_value ?? null });
      done += 1;
    }
  }
  return `crowd graded ${done}`;
}

async function gradeNfl(sql: Sql): Promise<string> {
  const open = [...(await openOf(sql, "nfl-top", 120)), ...(await openOf(sql, "game", 60))];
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
    const sides = summary.header?.competitions?.[0]?.competitors ?? [];
    for (const row of open.filter((r) => r.subject === gameId)) {
      const detail = asDetail(row.detail);
      if (row.slot === "line") {
        const won = sides.find((side) => side.winner)?.homeAway ?? null;
        // A tie has no winner, so the favorite did not win.
        await settle(sql, row.id, won === detail.side, { winner: won, score: sides.map((side) => `${side.homeAway} ${side.score}`).join(", ") });
        done += 1;
        continue;
      }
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
        // Today's bar is unfinished until the close (and a coin's until midnight UTC): a level touched later in the
        // day would be scored as a miss, so it is left out until it is final.
        const clock = new Date();
        const today = clock.toISOString().slice(0, 10);
        const final = !/-USD$/.test(symbol) && clock.getUTCHours() >= 21;
        if (!final) bars = bars.filter((bar) => bar.day < today);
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

/**
 * Runs the collector only if it has not run in the last `minutes`. Safe to
 * call from anywhere, any number of times: the most a caller can do is make
 * the scheduled work happen on time.
 */
export async function runIfDue(source: string, minutes = 14): Promise<{ ran: boolean; report?: RunReport }> {
  const sql = await getSql();
  const [last] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(at))) as age from collector_runs`;
  if (last?.age != null && Number(last.age) < minutes * 60) return { ran: false };
  // Two callers can arrive together; the second sees this marker and stands down.
  await sql`insert into collector_runs (ok, ms, note) values (true, 0, 'started')`;
  return { ran: true, report: await runCollector({ source }) };
}

export type Spike = { symbol: string; ret1: number; z: number; volumeRatio: number; closeAt: number; close: number; kinds: string[] };

/**
 * Heavy-volume days from the latest stored session. The scan has no volume, so
 * the stocks that moved at least twice their usual amount are looked up one by
 * one, and the ones on at least three times their usual volume are kept.
 */
async function collectSpikes(sql: Sql): Promise<string> {
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  if (!meta?.day) return "spikes wait for a stored session";
  const [have] = await sql<{ n: number }>`select count(*) as n from kv where key = 'spikes' and value->>'day' = ${meta.day}`;
  if (have?.n) return "spikes up to date";
  const moved = await sql<{ symbol: string; z: number }>`select symbol, z from screen_days where day = ${meta.day}::date and z is not null and abs(z) >= ${SPIKE_MOVE} order by abs(z) desc limit 160`;
  const rows: Spike[] = [];
  let read = 0;
  for (let i = 0; i < moved.length; i += 8) {
    await Promise.all(moved.slice(i, i + 8).map(async ({ symbol }) => {
      try {
        const result = ((await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=3mo`, 15000)) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null>; volume?: Array<number | null> }> } }> } }).chart?.result?.[0];
        const q = result?.indicators?.quote?.[0];
        const bars: VolBar[] = [];
        let at = -1;
        (result?.timestamp ?? []).forEach((stamp, k) => {
          const c = q?.close?.[k];
          const h = q?.high?.[k];
          const l = q?.low?.[k];
          const v = q?.volume?.[k];
          if (c == null || h == null || l == null || v == null || !(c > 0)) return;
          bars.push({ c, h, l, v });
          if (new Date(stamp * 1000).toISOString().slice(0, 10) === meta.day) at = bars.length - 1;
        });
        read += 1;
        if (at < 0) return;
        const day = spikeAt(bars, at);
        if (!day || day.volumeRatio < SPIKE_VOLUME) return;
        const kinds = SPIKE_KINDS.filter((kind) => kind.is(day)).map((kind) => kind.id);
        if (kinds.length) rows.push({ symbol, ret1: day.ret1, z: day.z, volumeRatio: day.volumeRatio, closeAt: day.closeAt, close: bars[at].c, kinds });
      } catch { /* one stock can fail */ }
    }));
  }
  if (moved.length && !read) return "spikes: the volume lookups failed";
  rows.sort((a, b) => b.volumeRatio - a.volumeRatio);
  await sql`insert into kv (key, value, at) values ('spikes', ${JSON.stringify({ day: meta.day, checked: read, rows })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `spikes ${rows.length} of ${read} big movers`;
}

/**
 * The pretend $1,000 account. It holds the strongest half of this month's
 * strongest-tenth list in equal shares, bought at the last stored close, and is re-set when a new month's
 * ranking arrives. Its value is marked once per stored session.
 */
async function runChallenge(sql: Sql): Promise<string> {
  const stored = await sql<{ key: string; value: unknown }>`select key, value from kv where key in ('plays', 'challenge')`;
  const read = <T,>(key: string) => {
    const value = stored.find((row) => row.key === key)?.value;
    return value == null ? null : ((typeof value === "string" ? JSON.parse(value) : value) as T);
  };
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  if (!meta?.day) return "challenge waits for a stored session";
  const closes = await sql<{ symbol: string; close: number }>`select symbol, close from screen_days where day = ${meta.day}::date`;
  const prices = new Map(closes.map((row) => [row.symbol, Number(row.close)]));

  // What the rule in force names, the share of the account it invests, and the key that says when to re-set.
  let picks: Array<{ symbol: string; name: string }> = [];
  let invest = 1;
  let asOf = "";
  let day = meta.day;
  let benchMove: number | null = null;
  let what = "";
  if (CHALLENGE_RULE === "funds") {
    const { portfolioNow } = await import("@/lib/portfolio.functions");
    const now = await portfolioNow();
    if (!now) return "challenge waits for fund prices";
    const weights = now.rules.find((rule) => rule.id === "trend")?.weights ?? {};
    picks = now.funds.filter((fund) => (weights[fund.symbol] ?? 0) > 0).map((fund) => ({ symbol: fund.symbol, name: fund.name }));
    invest = picks.length / now.funds.length;
    // The rule reads month-end closes, so the holdings are set once for each month that has ended.
    asOf = lastFullMonth(new Date());
    // A fund month is only readable once its last session is in the prices.
    if (now.asOf.slice(0, 7) < asOf) return "challenge waits for the month's last fund prices";
    for (const fund of now.funds) prices.set(fund.symbol, fund.price);
    day = now.asOf > meta.day ? now.asOf : meta.day;
    benchMove = now.dayMove;
    what = `${picks.length} of ${now.funds.length} funds in uptrends, ${Math.round((1 - invest) * 100)}% in cash`;
  } else {
    const plays = read<{ asOf: string; lists: Record<string, Array<{ symbol: string; name: string; up12?: boolean | null }>> }>("plays");
    // The strongest half of the top tenth, in rank order, less any name that is below its level of a year ago.
    const ranked = plays?.lists.momentum ?? [];
    picks = ranked.slice(0, Math.ceil(ranked.length * CHALLENGE_SHARE)).filter((pick) => pick.up12 !== false);
    if (!plays || picks.length < 20) return "challenge waits for a ranking";
    asOf = plays.asOf;
    const [avg] = await sql<{ move: number | null }>`select avg(ret1) as move from screen_days where day = ${meta.day}::date`;
    benchMove = avg?.move == null ? null : Number(avg.move);
    what = `${picks.length} stocks from the strongest-tenth list`;
  }

  let account = read<Account>("challenge");
  let did = "marked";
  if (account) {
    // Before anything is valued or traded: has a holding split since the account was last valued?
    // Each stored day carries that day's own return, which a split does not disturb.
    const since = account.history.at(-1)?.day ?? account.opened;
    const mine = new Set(account.positions.map((p) => p.symbol));
    const rets = since < meta.day ? await sql<{ symbol: string; ret1: number }>`select symbol, ret1 from screen_days where day > ${since}::date and day <= ${meta.day}::date` : [];
    const moved = new Map<string, number>();
    for (const row of rets) if (mine.has(row.symbol)) moved.set(row.symbol, (moved.get(row.symbol) ?? 1) * (1 + Number(row.ret1)));
    account = applySplits(account, prices, moved, day);
  }
  const switching = !!account && (account.rule ?? "winners") !== CHALLENGE_RULE;
  if (!account) {
    account = { ...rebalance(openAccount(day), picks, prices, day, asOf, { invest }), rule: CHALLENGE_RULE };
    did = "opened";
  } else if (account.asOf !== asOf || (switching && account.asOf < asOf)) {
    const note = switching
      ? CHALLENGE_RULE === "funds"
        ? "Changed rules. The strongest-tenth stock list failed on complete data, among all stocks and among the biggest companies alone, so the account now follows the one rule that passed: nine broad funds, each held only while above its ten-month average, the rest in cash. From here the benchmark is all nine funds always held."
        : "Changed rules: the account now follows the strongest-tenth stock list."
      : undefined;
    account = { ...rebalance(account, picks, prices, day, asOf, { invest, note }), rule: CHALLENGE_RULE };
    did = "re-set";
  } else if (account.history.at(-1)?.day === day) {
    return "challenge up to date";
  }
  // Until the switch happens the old rule's benchmark stays in force.
  if ((account.rule ?? "winners") === "winners" && CHALLENGE_RULE === "funds") {
    const [avg] = await sql<{ move: number | null }>`select avg(ret1) as move from screen_days where day = ${meta.day}::date`;
    benchMove = avg?.move == null ? null : Number(avg.move);
    day = meta.day;
  }
  account = mark(account, prices, day, benchMove);
  await sql`insert into kv (key, value, at) values ('challenge', ${JSON.stringify(account)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `challenge ${did} at ${day}: $${account.history.at(-1)!.value.toFixed(2)}${did === "re-set" || did === "opened" ? ` (${what})` : ""}`;
}

/**
 * The stored estimates of one kind, newest first, exactly as written and as
 * graded. For checking a live record against its backtest; only the
 * collector's authorized caller can ask for it.
 */
export async function showEstimates(kind: string, limit = 200): Promise<unknown[]> {
  const sql = await getSql();
  const safe = Math.min(500, Math.max(1, Math.floor(limit)));
  return sql`select subject, slot, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') as made_at, quoted, detail, hit, outcome from estimates where kind = ${kind} order by id desc limit ${safe}`;
}

/**
 * The prediction-market list on its own. It is slow, so it is kept out of the
 * quarter-hourly pass and called separately a couple of times an hour; it does
 * nothing unless the stored list is four hours old.
 */
/**
 * How long one nudge may spend on the exchanges, all steps together. The host stops a function after its time
 * limit; a run cut off half-way leaves a step's claim taken and nothing written, so every step is given a share of
 * this and stops asking when its share is spent, and a step that would start with too little left is skipped.
 * Every figure here comes from src/lib/function-limits.ts, which also sets the host's limit in the build.
 */
export const BETS_RUN_MS = LIMITS.BETS_RUN_MS;

export async function runBets(force = false, deadline = Date.now() + BETS_RUN_MS): Promise<{ ok: boolean; note: string }> {
  const sql = await getSql();
  // Never plan past the host's limit, whatever a caller passes.
  const end = Math.min(deadline, Date.now() + BETS_RUN_MS);
  const left = () => end - Date.now();
  const share = (ms: number) => Math.min(end, Date.now() + ms);
  const failed = (what: string) => (error: unknown) => `${what} failed: ${error instanceof Error ? error.message : "unknown"}`;
  try {
    const bets = await import("@/lib/bets.server");
    // Each step fails alone: a refresh that throws must not stop grading or the record.
    const refreshed = await bets.refreshBets(sql, force, share(LIMITS.BETS_SHARES.refresh)).catch(failed("refresh"));
    // Grading is separate from refreshing: it runs a few hundred closed bets at a time, at most once every five minutes.
    const graded = left() < LIMITS.BETS_SHARES.gradeFloor ? "grading skipped: out of time" : !(await bets.claim(sql, "grade-run", 5)) ? "graded recently" : await bets.gradeBets(sql, share(LIMITS.BETS_SHARES.grade)).catch(failed("grading"));
    // The comparison of the two exchanges rides along, so a gap is written down within a quarter of an hour of opening.
    const watched = await bets.watchGaps(sql, share(LIMITS.BETS_SHARES.gaps)).catch(failed("gap check"));
    // The forward record of outside sources: as many questions as its share of the run allows, each once a day.
    const outside = await import("@/lib/outside-ledger.server").then((m) => m.markOutside(sql, end)).catch(failed("outside marks"));
    const note = `${refreshed} · ${graded} · ${watched} · ${outside}`;
    // The last five notes are kept so the health picture can show what the bets step last said, and when.
    try {
      const [kept] = await sql<{ value: unknown }>`select value from kv where key = 'bets-notes'`;
      const before = kept ? (typeof kept.value === "string" ? JSON.parse(kept.value) : kept.value) : [];
      const next = [{ at: new Date().toISOString(), ok: true, note }, ...(Array.isArray(before) ? before : [])].slice(0, 5);
      await sql`insert into kv (key, value, at) values ('bets-notes', ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    } catch {
      // Keeping the note is a convenience; the run itself has finished.
    }
    return { ok: true, note };
  } catch (error) {
    return { ok: false, note: `bets failed: ${error instanceof Error ? error.message : "unknown"}` };
  }
}

/** One pass: store, write down, grade. Each step fails alone. */
export async function runCollector(options: { forceEntries?: boolean; forceScan?: boolean; forcePlays?: boolean; source?: string } = {}): Promise<RunReport> {
  const started = Date.now();
  const sql = await getSql();
  // What set this run off, so the Record tab can show whether the schedule is doing its job.
  const notes: string[] = [`via ${options.source ?? "schedule"}`];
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
  await step("crowd", () => collectCrowd(sql));
  // Registered forward tests, each written before its outcome exists. Every one catches its own failures.
  await step("exams", async () => (await import("@/lib/exam-ledger.server")).collectExams(Date.now()));
  await step("weather forward", () => import("@/lib/weather-forward.server").then((m) => m.collectWeatherForward()));
  await step("props book", async () => (await import("@/lib/props-book-line.server")).collectPropsBookLine(sql));
  await step("props gate", async () => {
    // The freezer lists settled events on the exchange, so it takes one turn every six hours, not one a pass.
    const turn = await sql.query(`insert into kv (key, value, at) values ('props-gate-turn', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - interval '6 hours' returning key`);
    return turn.length ? (await import("@/lib/props-gate.server")).collectPropsGate(sql) : "props gate waits its turn";
  });
  await step("scan", () => collectScreen(sql, options.forceScan === true));
  await step("premarket", async () => (await import("@/lib/premarket.server")).collectPremarket(sql));
  await step("halts", async () => (await import("@/lib/halts.server")).collectHalts(sql));
  await step("cheap", async () => (await import("@/lib/cheap-forward.server")).collectCheap(sql, { force: options.forceScan === true }));
  await step("grade cheap", async () => (await import("@/lib/cheap-forward.server")).gradeCheap(sql));
  await step("exploder forward", async () => (await import("@/lib/exploder-forward.server")).collectExploderForward(sql));
  await step("grade exploder forward", async () => (await import("@/lib/exploder-forward.server")).gradeExploderForward(sql));
  await step("cheap growth", async () => (await import("@/lib/cheap-growth.server")).collectCheapGrowth(sql));
  await step("grade cheap growth", async () => (await import("@/lib/cheap-growth.server")).gradeCheapGrowth(sql));
  await step("analyst insider", async () => (await import("@/lib/analyst-insider.server")).collectAnalystInsider(sql));
  await step("options", async () => (await import("@/lib/options-activity.server")).collectOptions(sql));
  await step("grade options", async () => (await import("@/lib/options-activity.server")).gradeOptions(sql));
  await step("short interest", async () => (await import("@/lib/short-interest.server")).collectShortInterest(sql));
  await step("spikes", () => collectSpikes(sql));
  await step("plays", () => collectPlays(sql, options.forcePlays === true));
  await step("model portfolio", async () => (await import("@/lib/model-portfolio.server")).stepModelPortfolio(sql));
  await step("grade model portfolio", async () => (await import("@/lib/model-portfolio.server")).gradeModelPortfolio(sql));
  await step("picks", async () => (await import("@/lib/picks.server")).stepPicks(sql));
  await step("grade picks", async () => (await import("@/lib/picks.server")).gradePicks(sql));
  await step("grade earnings beat", async () => (await import("@/lib/earnings-outlook.server")).gradeEarningsBeat(sql));
  await step("grade plays", () => gradePlays(sql));
  await step("challenge", () => runChallenge(sql));
  await step("grade crowd", () => gradeCrowd(sql));
  await step("grade exams", async () => (await import("@/lib/exam-ledger.server")).settleExams(Date.now()));
  await step("settle weather forward", () => import("@/lib/weather-forward.server").then((m) => m.settleWeatherForward()));
  await step("grade props book", async () => (await import("@/lib/props-book-line.server")).gradePropsBookLine(sql));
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
  /** The betting line's favorite: how often it won against the chance the line implied. */
  games: { graded: number; hits: number; quoted: number | null; pending: number };
  /** Crowd prices on event contracts, by how high the price was, and ours on the same contracts. */
  crowd: {
    graded: number;
    pending: number;
    bands: Array<{ band: number; n: number; yes: number; price: number | null }>;
    /** Contracts where the site gave its own odds too: both miss scores, by kind of contract. */
    paired: Array<{ group: string; n: number; crowd: number; ours: number }>;
  };
  runs: Array<{ at: string; ok: boolean; ms: number; note: string }>;
};

export type ScreenRow = { symbol: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; surge: boolean; plunge: boolean; high63: boolean; low63: boolean };
export type ScreenTally = { id: ScreenId; flagged: number; up: number; avg: number | null };
export type ScreenBoard = {
  day: string | null;
  days: number;
  scanned: number;
  rows: ScreenRow[];
  /** Graded forward: flags whose close five sessions later is now known. */
  record: ScreenTally[];
  base: { n: number; up: number; avg: number | null };
};

/** The newest scan's flagged markets, and what past flags went on to do. */
export async function screenBoard(): Promise<ScreenBoard> {
  const sql = await getSql();
  const [meta] = await sql<{ day: string | null; days: number }>`select max(day)::text as day, count(distinct day) as days from screen_days`;
  if (!meta?.day) return { day: null, days: 0, scanned: 0, rows: [], record: [], base: { n: 0, up: 0, avg: null } };
  const [{ n: scanned }] = await sql<{ n: number }>`select count(*) as n from screen_days where day = ${meta.day}::date`;
  const rows = await sql<ScreenRow>`select symbol, close, ret1, ret5, ret20, z, surge, plunge, high63, low63 from screen_days where day = ${meta.day}::date and (surge or plunge or high63 or low63)`;
  const graded = await sql<Record<string, number | null>>`
    with later as (
      select surge, plunge, high63, low63, close, lead(close, ${SCREEN_HORIZON}) over (partition by symbol order by day) as then_close from screen_days
    )
    select count(*) as n, count(*) filter (where then_close > close) as up, avg(then_close / close - 1) as avg,
      count(*) filter (where surge) as surge_n, count(*) filter (where surge and then_close > close) as surge_up, avg(then_close / close - 1) filter (where surge) as surge_avg,
      count(*) filter (where plunge) as plunge_n, count(*) filter (where plunge and then_close > close) as plunge_up, avg(then_close / close - 1) filter (where plunge) as plunge_avg,
      count(*) filter (where high63) as high_n, count(*) filter (where high63 and then_close > close) as high_up, avg(then_close / close - 1) filter (where high63) as high_avg,
      count(*) filter (where low63) as low_n, count(*) filter (where low63 and then_close > close) as low_up, avg(then_close / close - 1) filter (where low63) as low_avg
    from later where then_close is not null`;
  const g = graded[0] ?? {};
  const num = (key: string) => Number(g[key] ?? 0);
  const avg = (key: string) => (g[key] == null ? null : Number(g[key]));
  return {
    day: meta.day,
    days: meta.days,
    scanned,
    rows,
    record: SCREENS.map((screen) => ({ id: screen.id, flagged: num(`${screen.id}_n`), up: num(`${screen.id}_up`), avg: avg(`${screen.id}_avg`) })),
    base: { n: num("n"), up: num("up"), avg: avg("avg") },
  };
}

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
  const [games] = await sql<{ graded: number; hits: number; quoted: number | null; pending: number }>`
    select count(*) filter (where hit is not null) as graded,
      count(*) filter (where hit) as hits,
      avg(quoted) filter (where hit is not null) as quoted,
      count(*) filter (where graded_at is null) as pending
    from estimates where kind = 'game'`;
  const settled = await sql<{ quoted: number; hit: boolean; ours: number | null; grp: string | null }>`
    select quoted, hit, (detail->>'ours')::float8 as ours, detail->>'group' as grp from estimates where kind = 'crowd' and hit is not null order by graded_at desc limit 8000`;
  const [{ n: crowdPending }] = await sql<{ n: number }>`select count(*) as n from estimates where kind = 'crowd' and graded_at is null`;
  const [{ n: crowdGraded }] = await sql<{ n: number }>`select count(*) as n from estimates where kind = 'crowd' and hit is not null`;
  const bands = PRICE_BANDS.map((_, band) => ({ band, n: 0, yes: 0, sum: 0 }));
  const paired = new Map<string, { n: number; crowd: number; ours: number }>();
  for (const row of settled) {
    const band = bands[bandOf(row.quoted)];
    if (band) {
      band.n += 1;
      band.sum += row.quoted;
      if (row.hit) band.yes += 1;
    }
    if (row.ours != null) {
      const group = row.grp === "Climate" ? "Weather" : row.grp ?? "Other";
      const cell = paired.get(group) ?? { n: 0, crowd: 0, ours: 0 };
      cell.n += 1;
      cell.crowd += brier(row.quoted, row.hit);
      cell.ours += brier(row.ours, row.hit);
      paired.set(group, cell);
    }
  }
  const runs = await sql<{ at: string; ok: boolean; ms: number; note: string }>`select to_char(at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at, ok, ms, note from collector_runs where note <> 'started' order by id desc limit 6`;
  return {
    persistent: dbSource === "neon",
    prices: prices ?? { points: 0, markets: 0, first: null, last: null },
    entry: entry.map((row) => ({ group: row.kind, label: `${Math.round(row.quoted * 100)}% level`, quoted: row.quoted, graded: row.graded, hits: row.hits, pending: row.pending })),
    exit: exit.map((row) => ({ group: row.kind, label: `${Math.round(row.quoted * 100)}% level`, quoted: row.quoted, graded: row.graded, hits: row.hits, pending: row.pending })),
    btc: { graded: btc?.graded ?? 0, hits: btc?.hits ?? 0, quoted: btc?.quoted ?? null, inRange: btc?.in_range ?? 0, pending: btc?.pending ?? 0 },
    games: { graded: games?.graded ?? 0, hits: games?.hits ?? 0, quoted: games?.quoted ?? null, pending: games?.pending ?? 0 },
    crowd: {
      graded: crowdGraded,
      pending: crowdPending,
      bands: bands.map((b) => ({ band: b.band, n: b.n, yes: b.yes, price: b.n ? b.sum / b.n : null })),
      paired: [...paired.entries()].map(([group, cell]) => ({ group, n: cell.n, crowd: cell.crowd / cell.n, ours: cell.ours / cell.n })),
    },
    nfl: nfl.map((row) => ({ group: "nfl", label: row.slot, quoted: null, graded: row.graded, hits: row.hits, pending: row.pending })),
    runs,
  };
}
