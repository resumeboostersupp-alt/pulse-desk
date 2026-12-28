import { createServerFn } from "@tanstack/react-start";
import { loadNfl } from "@/lib/nfl.functions";
import { nflSeasonFacts } from "@/lib/nfl-season-health";
import { seasonBehind, type SeasonBehind } from "@/lib/models2/season-age";
import { kalshi } from "@/lib/odds.functions";
import { nameKey } from "@/lib/odds";
import { logFor, notStarted, PROP_INFO, PROP_STATS, PROPS_PAGES, propsMarketsPath, parseProp, parsePropEvent, propChance, recalibrate, statOf, type PlayerLog, type PropStat } from "@/lib/props";
import { propsResults } from "@/lib/props-results";
import { rungsOf, withoutRungs, type Listed, type Rung } from "@/lib/algo9/rungs";
import { spellingsOneWay } from "@/lib/team-spellings";

export type PropRow = {
  player: string;
  team: string;
  stat: PropStat;
  /** The total he must reach: this is the contract nearest to even money for him. */
  threshold: number;
  crowd: number;
  /** The model's chance, from his earlier games. null when he has fewer than three. */
  ours: number | null;
  games: number;
  average: number | null;
  ticker: string;
  closes: string | null;
  /** bp13: the quote `crowd` is the middle of. */
  bid?: number;
  ask?: number;
  /** algo9: our chance and the quote for the neighbouring rungs; for the ledger row only, never sent to a browser. */
  rungs?: Rung[] | null;
};
export type PropGame = { key: string; day: string; label: string; when: string | null; rows: PropRow[] };

// The exchange and the scoreboard spell a few teams differently (one map for the site: team-spellings.ts, weak5).
const spellings = spellingsOneWay;
export type PropBoard = {
  games: PropGame[];
  contracts: number;
  throughWeek: number;
  /** When this site read Kalshi's contracts (ISO). A kept copy keeps its first read time (audit H4). */
  readAt?: string;
  /** Stats whose contract list failed or stopped part way, so some of their ladders may be missing (audit H3). */
  partial?: PropStat[];
  /** weak2: when the season record the model read was built, and which copy it was (nfl-season.server.ts), so each ledger row can say how old its inputs were. */
  seasonBuiltAt?: string;
  seasonFrom?: "database" | "file";
  /** models2: finished games (more than two days ago) the season record lacks; null when the schedule was not there to compare with. */
  seasonBehind?: SeasonBehind | null;
};

type KMarket = { ticker?: string; event_ticker?: string; title?: string; yes_sub_title?: string; yes_bid_dollars?: string; yes_ask_dollars?: string; close_time?: string };

/**
 * The props board from its stored copy (stored-answer.server.ts, latency round 2026-12-07; about 3.3 s inline). The
 * copy keeps its first read time and carries Kalshi's prices, so it is never served past the ten minutes (one minute
 * after a partial read) the in-memory copy was kept before. Games that have kicked off are dropped at every answer.
 */
export const propsAnswer = {
  name: "props",
  refreshMs: 10 * 60 * 1000,
  priced: true,
  compute: () => readProps(),
  keep: (board: PropBoard) => board.games.length > 0,
  // A read where a stat's list stopped part way is kept for a minute only, so truncated ladders are not served for ten (audit H3).
  refreshFor: (board: PropBoard) => (board.partial?.length ? 60 * 1000 : 10 * 60 * 1000),
};

export const loadProps = createServerFn({ method: "GET" }).handler(async (): Promise<PropBoard> => withoutRungs(await loadPropsWithRungs()));

/** algo9: the same board with the rungs the price did not pick, for the ledger's daily rows (server side only). */
export async function loadPropsWithRungs(): Promise<PropBoard> {
  const { storedAnswer } = await import("@/lib/stored-answer.server");
  return notStarted(await storedAnswer(propsAnswer));
}

/** models2: the season record's missing finished games, from the NFL desk's stored schedule (kv nfl-desk-core, no request). */
async function seasonBehindNow(season: Parameters<typeof nflSeasonFacts>[0]): Promise<SeasonBehind | null> {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const [row] = await sql<{ value: unknown }>`select value from kv where key = 'nfl-desk-core'`;
    const core = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { data?: { matchups?: Array<{ id: string; season: number; played: boolean; kickoff: number | null }> } | null } | undefined;
    const matchups = Array.isArray(core?.data?.matchups) ? core!.data!.matchups! : null;
    return seasonBehind(nflSeasonFacts(season, matchups), Date.now());
  } catch {
    return null;
  }
}

async function readProps(): Promise<PropBoard> {
  const readAt = new Date().toISOString();
  const nflSeason = await (await import("@/lib/nfl-season.server")).loadNflSeason();
  // Every player's earlier games, by player id, and the ids that go by each name. Only finished games are in the season file.
  const byPid = new Map<string, PlayerLog>();
  const pidsByName = new Map<string, string[]>();
  for (const game of [...nflSeason.games].sort((a, b) => a.week - b.week)) {
    for (const line of game.lines) {
      const id = line.pid || `name:${nameKey(line.name)}`;
      const list = byPid.get(id) ?? [];
      list.push({ team: line.team, rush: statOf(line, "rush"), recyds: statOf(line, "recyds"), rec: statOf(line, "rec") });
      byPid.set(id, list);
      const key = nameKey(line.name);
      const ids = pidsByName.get(key) ?? [];
      if (!ids.includes(id)) ids.push(id);
      pidsByName.set(key, ids);
    }
  }
  // Only games that have not kicked off are shown. Once a game starts, the
  // crowd's price follows the score and the model's does not, so comparing
  // them would be meaningless.
  const upcoming = new Map<string, { label: string; when: string }>();
  try {
    for (const game of (await loadNfl()).games) {
      if (game.state !== "pre") continue;
      for (const away of spellings(game.away)) for (const home of spellings(game.home)) upcoming.set(`${away}${home}`, { label: `${game.away} at ${game.home}`, when: game.when });
    }
  } catch { /* with no schedule nothing can be shown as upcoming */ }
  const games = new Map<string, PropGame>();
  let contracts = 0;
  // algo4: every rung's quote of this read, so a written contract the board stops showing keeps its price (algo4/offline.ts).
  const rungs = new Map<string, { mid: number; when: string | null }>();
  const partial: PropStat[] = [];
  for (const stat of PROP_STATS) {
    const markets: KMarket[] = [];
    let cursor = "";
    // A full slate runs to a few thousand contracts a stat. Stopping early left whole games out and could cut a player's ladder in two.
    for (let page = 0; page < PROPS_PAGES; page++) {
      try {
        // The place in the list is passed encoded (audit M7): a raw "+", "/" or "=" broke the next page. audit14: a
        // thousand contracts a page (props.ts PROPS_PAGE), not 200.
        const data = (await kalshi(propsMarketsPath(PROP_INFO[stat].series, cursor))) as { markets?: KMarket[]; cursor?: string };
        markets.push(...(data.markets ?? []));
        cursor = data.cursor ?? "";
        if (!cursor) break;
        // Paced, so a full slate is not sixty requests in a row.
        await new Promise((resolve) => setTimeout(resolve, 150));
      } catch {
        // A page that failed leaves this stat's list short; the read is marked partial and kept only briefly.
        partial.push(stat);
        break;
      }
    }
    // For each player, keep the one contract priced nearest to even money: his line.
    const lines = new Map<string, PropRow & { key: string; day: string; teams: string }>();
    // algo9: every rung listed for him, whatever its quote, and his past games: what the row keeps beside its own contract.
    const ladders = new Map<string, Listed[]>();
    const past = new Map<string, number[]>();
    const chanceOf = (history: number[], threshold: number) => ((raw) => (raw == null ? null : recalibrate(raw, propsResults.calibration)))(propChance(history, threshold, PROP_INFO[stat].cv));
    for (const m of markets) {
      const bid = Number(m.yes_bid_dollars);
      const ask = Number(m.yes_ask_dollars);
      const prop = parseProp(m.yes_sub_title ?? m.title);
      const event = parsePropEvent(m.event_ticker);
      if (!prop || !event || !m.ticker || !upcoming.has(event.teams)) continue;
      const id = `${event.day}|${event.teams}|${nameKey(prop.name)}`;
      ladders.set(id, [...(ladders.get(id) ?? []), { threshold: prop.threshold, bid: m.yes_bid_dollars != null && Number.isFinite(bid) ? bid : null, ask: m.yes_ask_dollars != null && Number.isFinite(ask) ? ask : null, ticker: m.ticker }]);
      // A wide quote is not a price anyone agreed on.
      if (!Number.isFinite(bid) || !Number.isFinite(ask) || ask < bid || ask <= 0 || ask - bid > 0.1) continue;
      contracts += 1;
      const crowd = (bid + ask) / 2;
      rungs.set(m.ticker, { mid: crowd, when: upcoming.get(event.teams)?.when ?? null });
      const seen = lines.get(id);
      if (seen && Math.abs(seen.crowd - 0.5) <= Math.abs(crowd - 0.5)) continue;
      const log = logFor(byPid, pidsByName, prop.name, event.teams, spellings);
      const history = log.map((g) => g[stat]);
      past.set(id, history);
      lines.set(id, {
        key: `${event.day}|${event.teams}`,
        day: event.day,
        teams: event.teams,
        player: prop.name,
        team: log.at(-1)?.team ?? "",
        stat,
        threshold: prop.threshold,
        crowd,
        // The raw chance is too sure of itself; this is the correction scored on later weeks.
        ours: chanceOf(history, prop.threshold),
        games: history.length,
        average: history.length ? history.reduce((a, b) => a + b, 0) / history.length : null,
        ticker: m.ticker,
        closes: m.close_time ?? null,
        bid,
        ask,
      });
    }
    for (const [id, row] of lines) {
      const fixture = upcoming.get(row.teams);
      const game = games.get(row.key) ?? { key: row.key, day: row.day, label: fixture?.label ?? row.teams, when: fixture?.when ?? null, rows: [] };
      const { key: _key, day: _day, teams: _teams, ...rest } = row;
      game.rows.push({ ...rest, rungs: rungsOf(ladders.get(id) ?? [], row, (threshold) => chanceOf(past.get(id) ?? [], threshold)) });
      games.set(row.key, game);
    }
  }
  // algo4 (register 2026-12-27-algo4-clv-v2-props-last-price-forward): store only, from quotes already read; it never throws.
  if (rungs.size) {
    const shown = new Set([...games.values()].flatMap((game) => game.rows.map((r) => r.ticker)));
    try {
      const [{ getSql }, { keepOffline }] = await Promise.all([import("@/lib/db"), import("@/lib/algo4/offline.server")]);
      await keepOffline(await getSql(), rungs, shown, readAt);
    } catch { /* the board is served without it */ }
  }
  const board: PropBoard = {
    games: [...games.values()].map((game) => ({ ...game, rows: game.rows.sort((a, b) => a.player.localeCompare(b.player) || a.stat.localeCompare(b.stat)) })).sort((a, b) => (a.when ?? a.day).localeCompare(b.when ?? b.day) || a.label.localeCompare(b.label)),
    contracts,
    throughWeek: nflSeason.throughWeek,
    readAt,
    partial,
    seasonBuiltAt: nflSeason.builtAt,
    seasonFrom: nflSeason.from,
    seasonBehind: await seasonBehindNow(nflSeason),
  };
  return board;
}
