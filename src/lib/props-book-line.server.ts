// The forward collector for register entry 2026-12-02-props-sportsbook-line (plan item 7). Runs on the deployed
// server only, inside the existing collector pass (/api/collect), so it keeps the collector's own schedule.
//
// Each run, for up to MAX_GAMES upcoming NFL games that kick off between 2 and 36 hours from now:
//   - Bovada: the NFL list (one request, kept ten minutes) and the game's own page data (one request);
//   - Kalshi, through the site's own queued reader (odds.functions kalshi): the open events of the three prop series
//     (one request each, kept ten minutes) and the game's markets for each stat (one request each);
//   - each Kalshi player's near-even rung is paired with Bovada's line for the same player and stat only when the
//     line is exactly the rung minus one half; the margin is removed by the power method; a pair is written only when
//     both prices were read within ten minutes of each other and kickoff is at least two hours away.
// Rows go to the existing `estimates` table (no new table): kind "props-book" (one row per pair, per ten-minute
// slot) and kind "props-book-tally" (what could not be paired, per game, stat and slot). Nothing else reads those
// kinds. Grading reads the exchange's own settlement for each written ticker after the game.
// Bovada is read from one place only; a 403 or 429 stops it for the rest of the server's life, never retried.
import type { Sql } from "@/lib/db";
import { MIN_HOURS_BEFORE, PAIR_GAP_MS, REGISTER_ID, gameKeyOf, kalshiEventFor, parseBookProps, parseNflList, pairStat, rungsOf, scheduleGameOf, slotOf, weekOfKickoff, type KMarket, type ScheduleGame } from "@/lib/props-book-line";
import type { Stat } from "@/lib/props-score";

const BOVADA = "https://www.bovada.lv/services/sports/event/coupon/events/A/description";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
export const MAX_GAMES = 6;
export const WINDOW_HOURS = 36;
const SERIES: Record<Stat, string> = { rush: "KXNFLRSHYDS", recyds: "KXNFLRECYDS", rec: "KXNFLREC" };
const KEEP_MS = 10 * 60_000;

let bovadaStopped = false;
let listKept: { at: number; body: unknown } | null = null;
const eventsKept = new Map<Stat, { at: number; tickers: string[] }>();
/** kv key written on Bovada's first 403 or 429, so every server instance (not just this one) stops for good. */
export const STOP_KEY = "props-book-bovada-stopped";
let stopSql: Sql | null = null;

async function bovada(path: string): Promise<unknown> {
  if (bovadaStopped) throw new Error("Bovada stopped after a refusal");
  const url = `${BOVADA}${path}`;
  const { hostOf, noteRefusal, refusedSince } = await import("@/lib/bets-guard");
  // The site's other Bovada reader (outside/bookmaker-lines.ts) shares this refusal record: one reader's refusal stops both.
  if (refusedSince(hostOf(url)) != null) throw new Error("Bovada is cooling off after a refusal");
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10000) });
  if (res.status === 403 || res.status === 429) {
    bovadaStopped = true;
    noteRefusal(hostOf(url));
    await res.body?.cancel().catch(() => undefined);
    if (stopSql) {
      const value = JSON.stringify({ at: new Date().toISOString(), status: res.status, path });
      await stopSql`insert into kv (key, value, at) values (${STOP_KEY}, ${value}::jsonb, now()) on conflict (key) do nothing`.catch(() => undefined);
    }
    throw new Error(`Bovada refused (${res.status}); stopped`);
  }
  if (!res.ok || !/json/i.test(res.headers.get("content-type") ?? "")) throw new Error(`Bovada ${res.status}`);
  return res.json();
}

async function kalshiGet(path: string, share: "grading" | "other" = "other"): Promise<unknown> {
  const { kalshi } = await import("@/lib/odds.functions");
  return kalshi(path, share, "props book");
}

async function openEventTickers(stat: Stat, now: number): Promise<string[]> {
  const kept = eventsKept.get(stat);
  if (kept && now - kept.at < KEEP_MS) return kept.tickers;
  const data = (await kalshiGet(`/events?series_ticker=${SERIES[stat]}&status=open&limit=200`)) as { events?: Array<{ event_ticker?: string }> };
  const tickers = (data.events ?? []).map((e) => e.event_ticker ?? "").filter(Boolean);
  eventsKept.set(stat, { at: now, tickers });
  return tickers;
}

/** Players' positions from the season file (RB, WR, TE), by name key. Missing is fine: the scoring script fills it. */
async function positions(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    const nflSeason = await (await import("@/lib/nfl-season.server")).loadNflSeason();
    const { nameKey } = await import("@/lib/props-book-line");
    for (const game of nflSeason.games) for (const line of game.lines) {
      const pos = nflSeason.pos[line.pid];
      if (pos) out.set(nameKey(line.name), pos);
    }
  } catch {
    /* no season file: positions are filled when scoring */
  }
  return out;
}

type Row = [kind: string, subject: string, slot: string, dueAt: string, quoted: number | null, detail: string];

async function write(sql: Sql, rows: Row[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 80) {
    const chunk = rows.slice(i, i + 80);
    const values = chunk.map((_, r) => `($${r * 6 + 1},$${r * 6 + 2},$${r * 6 + 3},$${r * 6 + 4}::timestamptz,$${r * 6 + 5}::float8,$${r * 6 + 6}::jsonb)`).join(",");
    await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ${values} on conflict (kind, subject, slot) do nothing`, chunk.flat());
  }
}

/** One collector step: write the pairs for the games due soonest. Never throws; returns a short note. */
export async function collectPropsBookLine(sql: Sql, now = Date.now()): Promise<string> {
  try {
    stopSql = sql;
    const [stopped] = await sql<{ value: unknown }>`select value from kv where key = ${STOP_KEY}`;
    if (stopped) {
      bovadaStopped = true;
      return "props-book stopped: Bovada refused once and is not asked again (kv props-book-bovada-stopped)";
    }
    const { loadNfl } = await import("@/lib/nfl.functions");
    const schedule: ScheduleGame[] = (await loadNfl()).games.filter((g) => g.state === "pre").map((g) => ({ away: g.away, home: g.home, when: g.when }));
    if (!listKept || now - listKept.at >= KEEP_MS) listKept = { at: now, body: await bovada("/football/nfl?marketFilterId=def&preMatchOnly=true&lang=en") };
    const due = parseNflList(listKept.body)
      .filter((e) => {
        const h = (Date.parse(e.start) - now) / 3600_000;
        return h >= MIN_HOURS_BEFORE && h <= WINDOW_HOURS;
      })
      .sort((a, b) => a.start.localeCompare(b.start));
    // Games already captured in this ten-minute slot are skipped, so the rest get their turn.
    const slot = slotOf(now);
    const done = new Set((await sql<{ subject: string }>`select subject from estimates where kind = 'props-book-tally' and slot = ${slot}`).map((r) => r.subject.split("|")[0]));
    const pos = await positions();
    let pairs = 0;
    let games = 0;
    const notes: string[] = [];
    for (const event of due) {
      if (games >= MAX_GAMES) break;
      const bookAt = Date.now();
      const props = parseBookProps(await bovada(`${event.link}?lang=en`));
      const game = scheduleGameOf(event, [...new Set(props.map((p) => p.team))], schedule);
      if (!game) {
        notes.push(`no schedule match for ${event.link.split("/").pop()}`);
        continue;
      }
      const rows: Row[] = [];
      let gameKey = "";
      for (const stat of ["rush", "recyds", "rec"] as Stat[]) {
        const eventTicker = kalshiEventFor(await openEventTickers(stat, now), SERIES[stat], game);
        if (!eventTicker) continue;
        gameKey = gameKeyOf(eventTicker);
        if (done.has(gameKey)) break;
        const data = (await kalshiGet(`/markets?event_ticker=${eventTicker}&status=open&limit=200`)) as { markets?: KMarket[] };
        const kalshiAt = Date.now();
        if (Math.abs(kalshiAt - bookAt) > PAIR_GAP_MS) continue;
        const hoursBefore = (Date.parse(event.start) - Math.max(kalshiAt, bookAt)) / 3600_000;
        if (hoursBefore < MIN_HOURS_BEFORE) continue;
        const { pairs: found, tally } = pairStat(stat, rungsOf(data.markets ?? []), props);
        const { season, week } = weekOfKickoff(event.start);
        const due = new Date(Date.parse(event.start) + 6 * 3600_000).toISOString();
        rows.push(["props-book-tally", `${gameKey}|${stat}`, slot, event.start, null, JSON.stringify({ registerId: REGISTER_ID, game: gameKey, stat, eventTicker, kickoff: event.start, hoursBefore, season, week, ...tally })]);
        for (const p of found) {
          rows.push(["props-book", `${gameKey}|${stat}|${p.playerKey}`, slot, due, p.crowd, JSON.stringify({ registerId: REGISTER_ID, game: gameKey, eventTicker, pos: pos.get(p.playerKey) ?? null, kickoff: event.start, hoursBefore, season, week, kalshiAt: new Date(kalshiAt).toISOString(), bookAt: new Date(bookAt).toISOString(), method: "power", bovadaLink: event.link, ...p })]);
        }
        pairs += found.length;
      }
      if (rows.length) {
        await write(sql, rows);
        games += 1;
      }
    }
    return `props-book ${pairs} pairs in ${games} games${notes.length ? ` (${notes.slice(0, 3).join("; ")})` : ""}`;
  } catch (error) {
    // audit12: Kalshi's own wait signal (a 429, the cooling-off pause after one, a full queue) is a run cut short, as
    // the graders already say (kalshi-grade-pace.ts); each game's rows are written as it is read, so nothing is lost.
    const { kalshiWaitReason } = await import("./kalshi-grade-pace.ts");
    const wait = kalshiWaitReason(error);
    if (wait) return `props-book partial: ${wait}, the rest wait for the next run`;
    return `props-book failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
}

/**
 * Grading: each written ticker's settlement, read from the exchange after the game (kickoff plus six hours). "yes"
 * and "no" are recorded as they settled (a player who did not play settles as the exchange says). A ticker still
 * unsettled 14 days after its game is closed as "unsettled" and never scored. At most `limit` tickers a run.
 */
export async function gradePropsBookLine(sql: Sql, limit = 40, deps: { kalshi?: (path: string) => Promise<unknown>; now?: number } = {}): Promise<string> {
  try {
    const now = deps.now ?? Date.now();
    const { askedBefore, kalshiWaitReason, partialNote, readSettlements } = await import("./kalshi-grade-pace.ts");
    const get = deps.kalshi ?? ((path: string) => kalshiGet(path, "grading"));
    // Least recently checked first, so tickers that are slow to settle cannot hold up the rest of the queue. bets12
    // (kalshi-grade-pace.ts): a ticker asked within the hour waits; Kalshi's own wait signal ends the asking, cut short.
    const open = await sql<{ ticker: string; due_at: string }>`select detail->>'ticker' as ticker, min(due_at) as due_at from estimates where kind = 'props-book' and graded_at is null and due_at < ${new Date(now).toISOString()}::timestamptz group by 1
      having max(outcome->>'checkedAt') is null or max(outcome->>'checkedAt')::timestamptz < ${askedBefore(now)}::timestamptz order by max(outcome->>'checkedAt') nulls first, 2 limit ${limit}`;
    // audit13: every due ticker in lists of 60 (kalshi-grade-pace.ts readSettlements), not one request each.
    // weak5: one shared grading wait (kalshi-grade-pace.ts): the real reader follows a wait another grader met this run.
    const read = await readSettlements(get, open.map((row) => row.ticker).filter(Boolean), Infinity, Date.now, { step: "grade props book", follow: !deps.kalshi });
    let graded = 0;
    for (const row of open) {
      if (!row.ticker || !read.asked.has(row.ticker)) continue;
      const market = read.markets.get(row.ticker);
      const result = String(market?.result ?? "");
      const settled = result === "yes" || result === "no";
      const stale = now - Date.parse(row.due_at) > 14 * 86400000;
      if (!settled && !stale) {
        const checked = JSON.stringify({ result: null, checkedAt: new Date(now).toISOString() });
        await sql`update estimates set outcome = ${checked}::jsonb where kind = 'props-book' and graded_at is null and detail->>'ticker' = ${row.ticker}`;
        continue;
      }
      const outcome = JSON.stringify({ result: settled ? result : "unsettled", status: market?.status ?? null });
      await sql`update estimates set graded_at = ${new Date(now).toISOString()}::timestamptz, hit = ${settled ? result === "yes" : null}, outcome = ${outcome}::jsonb where kind = 'props-book' and graded_at is null and detail->>'ticker' = ${row.ticker}`;
      graded += 1;
    }
    if (read.error != null) {
      const wait = kalshiWaitReason(read.error);
      if (wait) return partialNote("props-book", graded, wait);
      throw read.error;
    }
    return `props-book graded ${graded}`;
  } catch (error) {
    return `props-book grading failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
}

/**
 * What the scoring script reads (scripts/backtest-props-sportsbook-line.mjs --from <file>): the unit for each
 * player-stat-game (its last pair, all of which were written at least two hours before kickoff) with its settlement,
 * every pair's hours before kickoff (for the by-hours report), and the last tally per game and stat.
 */
export async function exportPropsBookLine(sql: Sql): Promise<{ registerId: string; exportedAt: string; units: unknown[]; tallies: unknown[] }> {
  const units = await sql`select distinct on (subject) subject, slot, quoted, detail, hit, outcome from estimates where kind = 'props-book' order by subject, slot desc`;
  const tallies = await sql`select distinct on (subject) subject, slot, detail from estimates where kind = 'props-book-tally' order by subject, slot desc`;
  return { registerId: REGISTER_ID, exportedAt: new Date().toISOString(), units, tallies };
}

// ---------------------------------------------------------------- what the page reads (read-only)

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const obj = (v: unknown): Record<string, unknown> => {
  try {
    const o = typeof v === "string" ? JSON.parse(v) : v;
    return o && typeof o === "object" ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** One stored pair: the exchange's price and the sportsbook's line for the same player and number, read minutes apart. */
export type PropsBookPair = {
  subject: string;
  slot: string;
  player: string | null;
  team: string | null;
  pos: string | null;
  stat: string | null;
  game: string | null;
  kickoff: string | null;
  hoursBefore: number | null;
  season: number | null;
  week: number | null;
  ticker: string | null;
  threshold: number | null;
  bid: number | null;
  ask: number | null;
  /** The exchange's middle price for "at least the threshold". */
  crowd: number | null;
  bookLine: number | null;
  overAmerican: string | null;
  underAmerican: string | null;
  overDec: number | null;
  underDec: number | null;
  /** The sportsbook's chance of the over once its margin is taken out. */
  book: number | null;
  overround: number | null;
  k: number | null;
  method: string | null;
  kalshiAt: string | null;
  bookAt: string | null;
  graded: boolean;
  hit: boolean | null;
  result: string | null;
  checkedAt: string | null;
};

/** What could not be paired for one game and stat, at its last reading. */
export type PropsBookTallyRow = { subject: string; slot: string; game: string | null; stat: string | null; kickoff: string | null; hoursBefore: number | null; season: number | null; week: number | null; players: number | null; paired: number | null; noExactMatch: number | null; wideDrops: number | null; oddBook: number | null };

export type PropsBookView = {
  /** Set when the sportsbook refused once; the reader never asks again. */
  stopped: { at: string | null; status: number | null } | null;
  counts: { rows: number; units: number; gradedUnits: number; yes: number; no: number; unsettled: number; waiting: number; firstAt: string | null; lastAt: string | null; tallyRows: number; tallyGames: number };
  /** The newest stored reading for each player, stat and game, newest first. */
  pairs: PropsBookPair[];
  tallies: PropsBookTallyRow[];
  /** The latest tallies added up. */
  tallyTotals: { players: number; paired: number; noExactMatch: number; wideDrops: number; oddBook: number };
};

/** The stored sportsbook-line rows for the page. Reads this site's own store only; asks no outside source and writes nothing. */
export async function loadPropsBookView(sql: Sql, limit = 60): Promise<PropsBookView> {
  const cap = Math.max(1, Math.min(200, Math.round(limit)));
  const [stopRow] = await sql<{ value: unknown }>`select value from kv where key = ${STOP_KEY}`;
  const stop = stopRow ? obj(stopRow.value) : null;
  const [c] = await sql<{ rows: number; units: number; first_at: string | null; last_at: string | null }>`
    select count(*)::int as rows, count(distinct subject)::int as units, min(made_at)::text as first_at, max(made_at)::text as last_at from estimates where kind = 'props-book'`;
  const [g] = await sql<{ graded: number; yes: number; no: number; unsettled: number }>`
    select count(*)::int as graded, count(*) filter (where hit = true)::int as yes, count(*) filter (where hit = false)::int as no, count(*) filter (where hit is null)::int as unsettled
    from (select distinct on (subject) subject, hit, graded_at from estimates where kind = 'props-book' order by subject, slot desc) u where graded_at is not null`;
  const [t] = await sql<{ rows: number; games: number }>`select count(*)::int as rows, count(distinct split_part(subject, '|', 1))::int as games from estimates where kind = 'props-book-tally'`;
  const rows = await sql<{ subject: string; slot: string; quoted: number | null; detail: unknown; hit: boolean | null; outcome: unknown; graded_at: string | null }>`
    select subject, slot, quoted, detail, hit, outcome, graded_at::text as graded_at from (
      select distinct on (subject) subject, slot, quoted, detail, hit, outcome, graded_at, made_at from estimates where kind = 'props-book' order by subject, slot desc
    ) u order by made_at desc, subject limit ${cap}`;
  const tallyRows = await sql<{ subject: string; slot: string; detail: unknown }>`
    select subject, slot, detail from (
      select distinct on (subject) subject, slot, detail, made_at from estimates where kind = 'props-book-tally' order by subject, slot desc
    ) u order by made_at desc, subject limit 400`;
  const pairs: PropsBookPair[] = rows.map((r) => {
    const d = obj(r.detail);
    const o = obj(r.outcome);
    return {
      subject: String(r.subject), slot: String(r.slot),
      player: str(d.player), team: str(d.team), pos: str(d.pos), stat: str(d.stat), game: str(d.game), kickoff: str(d.kickoff), hoursBefore: num(d.hoursBefore), season: num(d.season), week: num(d.week),
      ticker: str(d.ticker), threshold: num(d.threshold), bid: num(d.bid), ask: num(d.ask), crowd: num(d.crowd) ?? num(r.quoted),
      bookLine: num(d.bookLine), overAmerican: str(d.overAmerican), underAmerican: str(d.underAmerican), overDec: num(d.overDec), underDec: num(d.underDec), book: num(d.book), overround: num(d.overround), k: num(d.k), method: str(d.method),
      kalshiAt: str(d.kalshiAt), bookAt: str(d.bookAt),
      graded: r.graded_at != null, hit: typeof r.hit === "boolean" ? r.hit : null, result: str(o.result), checkedAt: str(o.checkedAt),
    };
  });
  const tallies: PropsBookTallyRow[] = tallyRows.map((r) => {
    const d = obj(r.detail);
    return { subject: String(r.subject), slot: String(r.slot), game: str(d.game), stat: str(d.stat), kickoff: str(d.kickoff), hoursBefore: num(d.hoursBefore), season: num(d.season), week: num(d.week), players: num(d.players), paired: num(d.paired), noExactMatch: num(d.noExactMatch), wideDrops: num(d.wideDrops), oddBook: num(d.oddBook) };
  });
  const tallyTotals = { players: 0, paired: 0, noExactMatch: 0, wideDrops: 0, oddBook: 0 };
  for (const row of tallies) for (const key of Object.keys(tallyTotals) as Array<keyof typeof tallyTotals>) tallyTotals[key] += row[key] ?? 0;
  const units = Number(c?.units ?? 0);
  const gradedUnits = Number(g?.graded ?? 0);
  return {
    stopped: stop ? { at: str(stop.at), status: num(stop.status) } : null,
    counts: { rows: Number(c?.rows ?? 0), units, gradedUnits, yes: Number(g?.yes ?? 0), no: Number(g?.no ?? 0), unsettled: Number(g?.unsettled ?? 0), waiting: Math.max(0, units - gradedUnits), firstAt: c?.first_at ?? null, lastAt: c?.last_at ?? null, tallyRows: Number(t?.rows ?? 0), tallyGames: Number(t?.games ?? 0) },
    pairs,
    tallies: tallies.slice(0, 60),
    tallyTotals,
  };
}
