// Steam's own player counts (Valve's public web API, no key): how many people are playing a named game on Steam right
// now (ISteamUserStats/GetNumberOfCurrentPlayers), and, for the 100 most-played games, today's peak as Steam's "Most
// Played" chart shows it (ISteamChartsService/GetGamesByConcurrentPlayers). The game's Steam app id is found with the
// store's search (store.steampowered.com/api/storesearch), taking only a game whose name is exactly the question's.
// For questions about a game's player counts on Steam (a peak, a launch, "hit N concurrent players").
//
// Context only: a count now is not the peak a question asks about, and all-time peaks are recorded by third-party
// trackers (SteamDB, SteamCharts) that this reader does not read; a question that settles on one of them can differ
// from Steam's own figure by when the count was sampled. Three requests at most per question: the search (kept 6
// hours per name), the count now (kept 10 minutes per game) and the chart (one list for every question, kept 10
// minutes). All three answered a plain script request on 2026-12-02. Steam's Web API terms allow this kind of use
// within its rate limits; no key is needed for these three calls.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { parseAmount } from "./gas-prices.ts";

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const SEARCH = "https://store.steampowered.com/api/storesearch/?cc=us&l=en&term=";
const CURRENT = "https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=";
const CHART = "https://api.steampowered.com/ISteamChartsService/GetGamesByConcurrentPlayers/v1/?input_json=%7B%7D";
export const CHART_PAGE = "https://store.steampowered.com/charts/mostplayed";

export type SteamApp = { id: number; name: string };
export type ChartRow = { rank: number; appid: number; now: number; peakToday: number };
export type Chart = { updated: string | null; rows: ChartRow[] };

/** A game name for comparing: lowercase, ™/®, accents and punctuation dropped, roman numerals kept as words. */
export function gameKey(s: string): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[™®©]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const COUNT_WORDS = /\b(?:concurrent|simultaneous|peak|all[- ]time peak|player count|players|ccu|playing)\b/i;
const NOT_COUNT = /\bsteam (?:deck|machine|controller|frame|sale|summer sale|winter sale|awards?)\b|\bvalve (?:index|stock)\b|\bowners?\b|\bsales?\b|\bunits? sold\b|\bcopies\b|\breviews?\b|\brating\b|\bmetacritic\b|\btwitch\b|\bviewers\b|\bstreamers?\b|\bwishlist|\bon steam by\b|\brelease(?:d|s)? on steam\b|\bcome to steam\b|\bdelist/i;

/**
 * The game a question asks about, when it asks about the game's player count on Steam. Strict: the title (or the
 * rules) must name Steam, the title must speak of players, a peak or concurrent users, and a game name must be read
 * from one of the usual title shapes. Steam's own all-platform user count, sales, reviews and viewers are refused.
 */
export function matchSteamQuestion(q: Pick<OutsideQuestion, "title" | "rules">): { game: string } | null {
  const title = (q.title ?? "").replace(/[“”]/g, '"').trim();
  const rules = q.rules ?? "";
  if (!/\bsteam\b/i.test(`${title}\n${rules}`) || !COUNT_WORDS.test(title) || NOT_COUNT.test(title)) return null;
  // A comparison between games ("more players than Dota 2", "X vs Y") is not one game's count.
  if (/\bthan (?!\$?\d)|\bvs\.?\b|\bversus\b|\bor\b.*\?/i.test(title)) return null;
  const quoted = title.match(/"([^"]{2,80})"/)?.[1];
  let game = quoted ?? null;
  if (!game) {
    const shapes = [
      /^will (.{2,80}?) (?:hit|reach|surpass|exceed|top|pass|break|get|have|peak (?:at|above|over)) /i,
      /^(.{2,80}?)(?:'s)? (?:all[- ]time |launch |day[- ]one |opening |24[- ]hour )?(?:peak|concurrent|player count|players|ccu)\b/i,
      /(?:players|ccu|peak) (?:for|of|in|on) (.{2,80}?)(?: on steam| at launch| by| in \d{4}|\?|$)/i,
    ];
    for (const re of shapes) {
      const m = title.match(re);
      if (m) {
        game = m[1];
        break;
      }
    }
  }
  if (!game) return null;
  game = game.replace(/\bon steam\b|\bsteam\b|\bpeak\b|\bconcurrent\b|\bplayers?\b|\bplayer count\b/gi, " ").replace(/^(?:the )?(?:highest|most|how many|what will)\b.*$/i, "").replace(/\s+/g, " ").trim();
  if (game.length < 2 || /^(?:steam|valve|it|game|any game|a game)$/i.test(game)) return null;
  return { game };
}

type StoreItem = { type?: unknown; name?: unknown; id?: unknown };

/** The one app in a store search whose name is exactly the game's (™ and punctuation aside). Null when none or several. */
export function pickApp(body: unknown, game: string): SteamApp | null {
  const items = (body as { items?: StoreItem[] })?.items;
  if (!Array.isArray(items)) return null;
  const key = gameKey(game);
  const hits = items.filter((i) => i?.type === "app" && typeof i.name === "string" && typeof i.id === "number" && gameKey(i.name) === key);
  if (hits.length !== 1) return null;
  return { id: hits[0].id as number, name: hits[0].name as string };
}

/** Players now from GetNumberOfCurrentPlayers. Null unless result is 1 and the count is a whole number. */
export function parseCurrent(body: unknown): number | null {
  const r = (body as { response?: { player_count?: unknown; result?: unknown } })?.response;
  if (!r || r.result !== 1 || typeof r.player_count !== "number" || !Number.isInteger(r.player_count) || r.player_count < 0) return null;
  return r.player_count;
}

/** The Most Played chart: each game's players now and its peak today. */
export function parseChart(body: unknown): Chart | null {
  const r = (body as { response?: { last_update?: unknown; ranks?: unknown } })?.response;
  if (!r || !Array.isArray(r.ranks)) return null;
  const rows: ChartRow[] = [];
  for (const x of r.ranks as Array<Record<string, unknown>>) {
    if (typeof x?.appid === "number" && typeof x.concurrent_in_game === "number" && typeof x.peak_in_game === "number" && typeof x.rank === "number") rows.push({ rank: x.rank, appid: x.appid, now: x.concurrent_in_game, peakToday: x.peak_in_game });
  }
  const updated = typeof r.last_update === "number" ? new Date(r.last_update * 1000).toISOString() : null;
  return rows.length ? { updated, rows } : null;
}

/** A player-count threshold named in the title ("hit 500k", "over 1 million", "1,000,000+"). */
export function titleThreshold(title: string): number | null {
  for (const m of (title ?? "").matchAll(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|m|thousand|million)?\b/gi)) {
    const unit = (m[2] ?? "").toLowerCase();
    // A bare year ("in 2026") is not a player count.
    if (!unit && /^(?:19|20)\d\d$/.test(m[1])) continue;
    const n = parseAmount(`${m[1]}${unit === "thousand" ? "k" : unit === "million" ? "m" : unit}`);
    if (n != null && n >= 1000) return n;
  }
  return null;
}

const fmt = (n: number) => n.toLocaleString("en-US");

/** The read for a matched game. Pure. */
export function buildSteamRead(q: OutsideQuestion, app: SteamApp, now: number | null, chart: Chart | null, at: number): OutsideRead | null {
  const row = chart?.rows.find((r) => r.appid === app.id) ?? null;
  const players = now ?? row?.now ?? null;
  if (players == null) return null;
  const parts = [`${fmt(players)} playing on Steam now`];
  if (row) parts.push(`peak today ${fmt(row.peakToday)} (#${row.rank} on Steam's Most Played chart)`);
  const line = titleThreshold(q.title ?? "");
  const vs = line != null ? `The question's line of ${fmt(line)} is ${players >= line ? "below" : "above"} the count now${row ? ` and ${row.peakToday >= line ? "below" : "above"} today's peak` : ""}. ` : "";
  return {
    id: "steam-players",
    source: "Steam (Valve's player counts)",
    url: row ? CHART_PAGE : `https://store.steampowered.com/app/${app.id}/`,
    label: `Players on Steam for ${app.name}`,
    value: parts.join("; "),
    detail:
      `Steam counts everyone signed in and playing the game at this moment ("concurrent players"); a game's numbers rise and fall through the day and peak on weekend evenings. ${vs}` +
      `${row ? "" : "The game is not in Steam's top 100 today, so no daily peak is shown. "}` +
      `This is a count now, not the peak a question asks about; all-time peaks are recorded by trackers such as SteamDB, which this reader does not read.`,
    asOf: row && chart?.updated && now == null ? chart.updated : new Date(at).toISOString(),
  };
}

const memo = new Map<string, { at: number; value: unknown }>();

async function getJson(url: string, now: number, keepMs: number): Promise<unknown> {
  const hit = memo.get(url);
  if (hit && now - hit.at < keepMs) return hit.value;
  try {
    const res = await politeFetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/json/i.test(res.headers.get("content-type") ?? "")) return null;
    const value = await res.json();
    if (memo.size > 300) memo.clear();
    memo.set(url, { at: now, value });
    return value;
  } catch {
    return null;
  }
}

export const steamChartsReader: OutsideReader = async (question, now) => {
  try {
    const m = matchSteamQuestion(question);
    if (!m) return [];
    const app = pickApp(await getJson(`${SEARCH}${encodeURIComponent(m.game)}`, now, 6 * 3600_000), m.game);
    if (!app) return [];
    const [cur, chart] = await Promise.all([getJson(`${CURRENT}${app.id}`, now, 10 * 60_000), getJson(CHART, now, 10 * 60_000)]);
    const read = buildSteamRead(question, app, parseCurrent(cur), parseChart(chart), now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default steamChartsReader;
