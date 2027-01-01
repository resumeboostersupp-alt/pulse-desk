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
import { applySplits, CHALLENGE_RULE, CHALLENGE_SHARE, creditDistributions, mark, openAccount, rebalance, type Account, type DayMove, type Distribution } from "@/lib/challenge";
import { isMarketOpen, isSession, lastClosedSession } from "@/lib/nyse-calendar";
import { afterClose as afterCloseAt, coinClosesReady, coinGap, COIN_RETRY_DAYS, coinsToWrite, entriesNote, finishedUtcDay, lastUsableBar, playsSpan, scanDone, sessionDay as sessionDayAt, SETTLE_MINUTES, spanIndexes, spikesDone } from "@/lib/collector-rules";
import { collectorDeadline, planStep, quarterHour, runState, stepDeadline, stepOrder, timedNote } from "@/lib/collector-budget";
import { claimRun, finishRun, holderName } from "@/lib/run-lock";
import { windowStart } from "@/lib/retention";
import { crowdBandsDaily, crowdBandsLast, crowdPaired, kindCounts, screenTallySql, type BandCell, type KindCount } from "@/lib/ledger-sql";
import { SPIKE_KINDS, SPIKE_MOVE, SPIKE_VOLUME, spikeAt } from "@/lib/volume";
import { lastFullMonth } from "@/lib/buy-window";
import { entryLevels, entryVol, exitLevels, ENTRY_HORIZON, type DayBar } from "@/lib/entry";
import { entryResults } from "@/lib/entry-results";
import { crowdSettlement } from "@/lib/bets-guard";
// scoredBoardQuotes is the board as it stood before it was widened on 2026-12-05: the prices stored and the entry and
// exit levels written here cover the same markets as before.
import { btcPulseNow, buildBoardRead, scoredBoardQuotes } from "@/lib/market.functions";
import { loadNfl } from "@/lib/nfl.functions";
import { FACTORS, topTenth } from "@/lib/factors";
import { points, POSITIONS, type Line, type Pos } from "@/lib/nfl-model";
import { loadEconomy, politicsForRecord } from "@/lib/odds.functions";
import { loadPropsWithRungs } from "@/lib/props.functions";
import { loadWeather } from "@/lib/weather.functions";
import { SCREENS, SCREEN_HORIZON, sessionMetrics, type ScreenId } from "@/lib/screens";
import { climateOursWhy } from "@/lib/bp4/check.server";

const UA = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };

async function getJson(url: string, ms = 15000, share: "grading" | "other" = "other", caller?: import("@/lib/exchange-pacer").Caller): Promise<unknown> {
  // Kalshi requests take their turn in the site-wide queue and respect a refusal's cooling-off time. audit28: through
  // audit28/kalshi-json.ts, which names the caller and writes a refusal down with Kalshi's Retry-After, shape and caller.
  if (url.includes("kalshi.com")) return (await import("@/lib/audit28/kalshi-json")).kalshiJson(url, ms, share, caller);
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

/**
 * NFL pre-game rows (audit C6): re-written on every run until an hour before kickoff, then frozen, so the recorded
 * pick and line are the ones that stood an hour before the game, not the first sighting days earlier. A row is due
 * four and a half hours after kickoff, so "an hour before kickoff" is five and a half hours before it is due.
 * A row already graded is never touched.
 */
export const NFL_FREEZE_SQL = `on conflict (kind, subject, slot) do update set made_at = now(), due_at = excluded.due_at, quoted = excluded.quoted, detail = excluded.detail
  where estimates.graded_at is null and now() < estimates.due_at - interval '5 hours 30 minutes'`;
const writeNflEstimates = (sql: Sql, rows: EstimateRow[]) =>
  insertMany(sql, "insert into estimates (kind, subject, slot, due_at, quoted, detail)", NFL_FREEZE_SQL, 6, rows, ["", "", "", "::timestamptz", "::float8", "::jsonb"]);

// ---------------------------------------------------------------- collecting

async function collectPrices(sql: Sql): Promise<string> {
  const quotes = await scoredBoardQuotes();
  // pipeline2: every quote passes price_points' declared shape (ingest/door.ts) before the write; a quote that breaks
  // it (no time, a zero or impossible price, a time in the future) is kept in ingest_quarantine with the reason,
  // counted by its feed's source, instead of being dropped without a word.
  const [{ PRICE_POINT, sortAtDoor }, { quarantine }] = await Promise.all([import("./ingest/door.ts"), import("./ingest/door.server.ts")]);
  const now = Date.now();
  const views = quotes.map((q) => ({ symbol: q.feed ?? (q.kind === "crypto" ? `${q.id}@coinbase` : q.id), kind: q.kind, at: q.asOf ?? null, price: q.price }));
  const sorted = sortAtDoor(PRICE_POINT, views, { now });
  const bySource = new Map<string, typeof sorted.bad>();
  for (const b of sorted.bad) {
    const src = b.row.symbol.split("@")[1] ?? b.row.kind;
    bySource.set(src, [...(bySource.get(src) ?? []), b]);
  }
  for (const [src, bad] of bySource) await quarantine(sql, PRICE_POINT.dataset, src, bad, now);
  // pipeline3: the source → store hop (freshness-chain.ts): how old each quote was when stored, closed markets left out.
  {
    const [{ batchLag, STALE_QUOTE_MS }, { noteHop }] = await Promise.all([import("./freshness-chain.ts"), import("./freshness-chain.server.ts")]);
    await noteHop(sql, "prices", batchLag(sorted.good.map((v) => v.at), Date.now(), STALE_QUOTE_MS));
  }
  const rows = sorted.good.map((v) => [v.symbol, v.kind, new Date(v.at!).toISOString(), v.price]);
  // The quote's own time is the key, so a closed market adds nothing on a repeat run.
  await insertMany(sql, "insert into price_points (symbol, kind, at, price)", "on conflict do nothing", 4, rows, ["", "", "::timestamptz", "::float8"]);
  return `prices ${rows.length}${sorted.bad.length ? ` (${sorted.bad.length} turned away at the door)` : ""}`;
}

async function collectBtc(sql: Sql): Promise<string> {
  // src21-c: the page's card may share a copy a few seconds old; this record reads its own, exactly as it always has.
  const pulse = await btcPulseNow();
  if (!pulse?.model) return "btc no model";
  const left = Math.round((Date.parse(pulse.settle) - Date.now()) / 1000);
  // Too close to the bell and the estimate is just the current price.
  if (left < 300) return "btc window closing";
  const est = estimateBtc(pulse.model, pulse.line, pulse.last, left);
  const side = est.pAbove >= 0.5 ? "above" : "below";
  // bp4 (register 2026-12-26-bp4-btc15-exchange-quote-forward; owner decision 12-26 item 4): Kalshi's own price for the
  // same window, from ONE request per write through the site-wide Kalshi queue (src/lib/bp4/write.server.ts btcQuote),
  // stored beside the estimate as kx / kxPast and never read into it. A failure leaves kx null with kxWhy.
  let answer: unknown = null; // card5: the same answer also holds the number on offer
  const hear = (json: unknown) => (answer = json);
  const quote = await (async () => {
    try {
      return await (await import("@/lib/bp4/write.server")).btcQuote((url, ms) => getJson(url, ms, "other", "btc quote").then(hear), pulse.settle);
    } catch {
      return { kx: null, kxWhy: "quote step failed", kxPast: [], kxV: "btc15-kx-v1" };
    }
  })();
  await writeEstimates(sql, [["btc15", "BTC-USD", pulse.settle, pulse.settle, Math.max(est.pAbove, 1 - est.pAbove), JSON.stringify({ side, pAbove: est.pAbove, low: est.low, high: est.high, mid: est.mid, line: pulse.line, price: pulse.last, secondsLeft: left, ...quote })]]);
  // card5 (register 2026-12-31-card5-btc15-after-fees-forward): off until switched on. After the row, never before it; a failure here
  // is kept out of this step. When on it may wait 20 seconds and ask Kalshi once more, for the open window only.
  const buys = await import("@/lib/card5/record.server").then((m) => m.recordBuy(sql, { settle: pulse.settle, pAbove: est.pAbove, line: pulse.line, kx: quote.kx, answer }, { getJson: (url, ms) => getJson(url, ms, "other", "btc quote") })).catch(() => "buy record: not written this time");
  // The note never repeats kxWhy: its words ("failed", "refused") would mark the whole step failed (FAILED_NOTE).
  return `btc 1${quote.kx ? " (exchange quote stored)" : " (no exchange quote this time; the row says why)"}${buys ? `; ${buys}` : ""}`;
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
    // An even line names no favorite: a row for it would grade as a coin toss called "home" (audit C6).
    if (game.homeWin != null && game.homeWin !== 0.5) {
      // The betting line's favorite and the chance it implies.
      const side = game.homeWin >= 0.5 ? "home" : "away";
      const due = new Date(Date.parse(game.when) + 4.5 * 3600 * 1000).toISOString();
      rows.push(["game", game.id, "line", due, Math.max(game.homeWin, 1 - game.homeWin), JSON.stringify({ side, team: side === "home" ? game.home : game.away, game: `${game.away} at ${game.home}`, homeWin: game.homeWin, total: game.total, line: game.line, homeImplied: game.homeImplied, awayImplied: game.awayImplied })]);
    }
  }
  await writeNflEstimates(sql, rows);
  return `nfl ${rows.length}`;
}

/** The temperature series the weather reader writes as Weather rows (market.functions.ts climateCards). */
export const CLIMATE_TEMP_SERIES = /^KX(HIGH|LOW)/;

/** Once a day per contract: the crowd's price for every event contract on the board, and ours beside it. */
async function collectCrowd(sql: Sql): Promise<string> {
  // Climate (weak3, owner 2026-12-24: log Climate again): only the monthly rain and global-temperature cards are built
  // (about 10 requests a run, not the ~60 of apiaudit 2026-12-08); the temperature cards' contracts are the Weather rows
  // written from the weather reader below, so a Climate card on a temperature series is still skipped.
  // A Kalshi group whose read failed is named in the note (betsnext2, debugall C1), not counted as "no markets".
  // weak2 (W3): every crowd row says when its price was read (priceAt) and, where the model has a slower input, how old
  // that input was, so a later read can rule stale inputs in or out per group (register 2026-12-23-weak2-bet-input-age-read
  // found no group storing the price's read time and props' season record stuck at week 12 from 12-01 to 12-20).
  const boardAt = new Date().toISOString();
  const { cards, unread, unreadWhy } = await buildBoardRead({ climate: "no-temps" });
  const { unreadNote } = await import("@/lib/board-reads");
  const day = new Date().toISOString().slice(0, 10);
  const rows: EstimateRow[] = [];
  for (const card of cards) {
    // Weather contracts are written from the weather reader below, with the model's odds beside them.
    if (card.group === "Climate" && CLIMATE_TEMP_SERIES.test(card.rows[0]?.ticker ?? card.title)) continue;
    // models9 (register 2026-12-26-models9-gtemp-ytd-forward): the yearly global temperature card's own chance
    // (gtemp-ytd-v1, from the kept GISTEMP and ERA5 copies, never the price) rides on its crowd rows as oursGtemp.
    for (const row of card.rows) {
      if (!row.ticker || !row.closes || !(row.crowd > 0 && row.crowd < 1)) continue;
      // Settlement follows the close by an hour or two.
      const due = new Date(Date.parse(row.closes) + 2 * 3600 * 1000).toISOString();
      const hoursLeft = Math.round((Date.parse(row.closes) - Date.now()) / 3600000);
      if (hoursLeft < 0) continue;
      // bp4 item 3: a Climate contract with no chance of our own says why (oursWhy), so the group's silence since 11-30
      // (its temperature contracts are written as Weather rows) reads as the design it is, not as a writer that stopped.
      rows.push(["crowd", row.ticker, day, due, row.crowd, JSON.stringify({ group: card.group, title: card.title, label: row.label, ours: row.ours ?? null, hoursLeft, b: sayFor(card.group).b, priceAt: boardAt, ...(card.rain ? (card.rain.byTicker[row.ticker] ?? { oursRain: null }) : {}), ...(card.group === "Climate" && row.ours == null ? { oursWhy: climateOursWhy(card) } : {}), ...(card.gtemp ? (card.gtemp.byTicker[row.ticker] ?? { oursGtemp: null }) : {}) })]);
    }
  }
  // Economic and political contracts, when they settle soon enough to be worth a daily row.
  const soon = (closes: string | null) => closes != null && Date.parse(closes) > Date.now() && Date.parse(closes) - Date.now() < 45 * 86400000;
  const dueOf = (closes: string) => new Date(Date.parse(closes) + 2 * 3600 * 1000).toISOString();
  const hoursTo = (closes: string) => Math.round((Date.parse(closes) - Date.now()) / 3600000);
  // weak4 W3 (owner 2026-12-24): our own gas forecast from stored inputs, price-free (register 2026-12-24-weak4-gas-rbob-forward;
  // src/lib/weak4/gas-rbob.ts): EIA's weekly retail figure from the stored macro copy and the stored RBOB future.
  const gasAt = Date.now();
  const gasInputs = await (async () => {
    try {
      const [{ macroCopy }, { storedRbob }] = await Promise.all([import("@/lib/saved-snapshots.server"), import("@/lib/weak4/gas-rbob")]);
      const [kept] = await sql<{ value: unknown }>`select value from kv where key = 'feed:commod-prices'`;
      return { weekly: (await macroCopy()).series.GASREGW ?? [], rbob: storedRbob(kept?.value) };
    } catch {
      return null;
    }
  })();
  const { econOursWhy } = await import("@/lib/bp5/nbm-centre");
  for (const event of await loadEconomy().catch(() => [])) {
    let gas: Map<string, Record<string, unknown>> = new Map();
    if (event.series === "KXAAAGASW" && gasInputs && event.curve && event.when) {
      const [{ gasChallenger, levelOfLabel }, { nyDay }] = await Promise.all([import("@/lib/weak4/gas-rbob"), import("@/lib/outside/treasury-yields")]);
      const strikes = event.curve.map(([k]) => k);
      const levels = new Map(event.rows.map((r) => [r.ticker, levelOfLabel(r.label, strikes)] as const));
      const res = gasChallenger([...levels.values()].filter((l): l is number => l != null), nyDay(Date.parse(event.when)), gasInputs.weekly, gasInputs.rbob, gasAt);
      gas = new Map([...levels].flatMap(([t, l]) => (l != null && res.byLevel.has(l) ? [[t, res.byLevel.get(l)!] as const] : [])));
    }
    for (const row of event.rows) {
      if (!soon(row.closes) || !(row.crowd > 0 && row.crowd < 1)) continue;
      // A ladder of "above X" rungs is not one-winner: its card's pick is the middle, so no row of it is scored as a pick (audit C4).
      // bp5 (brief item 3): each Economy row names its pick's basis and, when it carries no own chance, why (econOursWhy).
      rows.push(["crowd", row.ticker, day, dueOf(row.closes!), row.crowd, JSON.stringify({ group: "Economy", title: event.title, label: row.label, ours: row.ours ?? null, hoursLeft: hoursTo(row.closes!), b: sayFor("Economy").b, oneWinner: !event.ladder, priceAt: event.readAt ?? null, ...(event.series === "KXAAAGASW" ? (gas.get(row.ticker) ?? { oursGas: null }) : {}), ...econOursWhy(event.ourPick, row.ticker, event.reads?.length ?? 0, (event.reads ?? []).filter((r) => typeof r.chance === "number" && !!r.chanceFor).length) })]);
    }
  }
  // weak4 W3: two price-free forward challengers written beside our own stored chance (register
  // 2026-12-24-weak4-weather-observed-today-forward and -props-injury-news-forward; src/lib/weak4/). Inputs are only
  // what the site already stores (kv weather-live:metar, kv nfl-desk-core, the season record), read here, at the write.
  // models8 (register 2026-12-26-models8-weather-challengers-write-time): the Weather board is read BEFORE the write time
  // is stamped. Stamped first, a fresh board read fell after it and silenced wx-nws-v1 and wx-ens-v1 on every row
  // ("board read after the write") although the board is always read before any row is written.
  const weatherBoard = await loadWeather().catch(() => []);
  const writeAt = Date.now();
  const { obsChallenger, storedMetar } = await import("@/lib/weak4/weather-obs");
  const metarKv = await sql<{ value: unknown }>`select value from kv where key = 'weather-live:metar'`.then((r) => storedMetar(r[0]?.value)).catch(() => storedMetar(null));
  // models1: the price-free challenger wx-nws-v1 (register 2026-12-24-models1-weather-nws-blend-forward): the centre
  // moved a quarter of the way to the Weather Service's own figure the board already holds for the day.
  const { nwsChallenger } = await import("@/lib/models1/weather-nws");
  // models2: a row the challenger is silent on says why (oursNwsWhy), and every row names the version (nwsV), so the
  // forward count can tell a missing NWS figure from a plumbing fault before the 2027-02-15 judgement.
  const { models1Params } = await import("@/lib/models1/params");
  // models3: the price-free challenger wx-ens-v1 (register 2026-12-25-models3-weather-voices-ensemble-forward): the
  // centre at the mean of the forward log's stored shifted NBM, shifted HRRR and NWS figures for the station-day,
  // written at or before this write (src/lib/models3/weather-ens.ts). One store read; no request.
  const { ensChallenger, ensFields, ensVoicesOf } = await import("@/lib/models3/weather-ens");
  const fwdRows = await sql<{ subject: string; slot: string; made_at: string; detail: unknown }>`
    select subject, slot::text as slot, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made_at, detail from estimates
    where kind = 'weather-fwd' and slot >= ${day} and made_at <= ${new Date(writeAt).toISOString()}::timestamptz`.catch(() => []);
  const ensVoicesFor = (station: string, date: string) => ensVoicesOf(fwdRows, station, date);
  // models4: each Weather row stores its station's stored METAR read with today's reports (register
  // 2026-12-25-models4-weather-obs-trail-read; src/lib/models4/obs-trail.ts): the same kv read as above, nothing after
  // the write, no chance changed.
  const { obsTrailOf } = await import("@/lib/models4/obs-trail");
  // bp5 (register 2026-12-26-bp5-weather-nbm-centre-forward): nbm-centre-v1, the stored chance's range rule centred on the
  // blend's station median kept once a day by the warm job "bp5 nbm" (src/lib/bp5). One kv read; no request.
  const [{ nbmChallenger, nbmFields }, { storedBoardNbm }] = await Promise.all([import("@/lib/bp5/nbm-centre"), import("@/lib/bp5/nbm-read.server")]);
  const nbmKept = await storedBoardNbm(sql);
  // algo5 (registers 2026-12-28-algo5-weather-width-forward and -weather-which-model-forward): the stored chance with its
  // spread moved by how far the three models disagree, and with its centre moved by which one stands apart. No request.
  const { wxShadow, wxFields } = await import("@/lib/algo5/weather-shadow");
  // algo6 (register 2026-12-28-algo6-weather-joint-forward): wx-joint-v1, the same chance with which model, rain, wind and
  // disagreement fitted together; rain and wind from the copy the warm job "algo6 air" keeps. One kv read; no request.
  const [{ jointShadow, jointFields }, { storedAir }] = await Promise.all([import("@/lib/algo6/wx-joint"), import("@/lib/algo6/air-read.server")]);
  const airKept = await storedAir(sql);
  // bp13 (registers 2026-12-28-bp13-weather-after-fees-forward and -props-after-fees-forward): each Weather and Props row
  // keeps the quote its price came from and whether our own chance clears the frozen flag rule there. Changes no chance.
  const { feeFields } = await import("@/lib/bp13/own-fees");
  // weak46 (register 2026-12-28-weak46-own-chance-version): each row names the version of the formula behind `ours`.
  const { oursField } = await import("@/lib/weak46/ours-version");
  // algo8: which forecast run the row rests on and its age at the write, with our own centre and spread. One kv read; no
  // request; nothing of it enters a chance.
  const [{ runFields }, { storedRuns }] = await Promise.all([import("@/lib/algo8/run-age"), import("@/lib/algo8/run-read.server")]);
  const runsKept = await storedRuns(sql);
  for (const city of weatherBoard) {
    for (const forecast of city.days) {
      const obs = obsChallenger(city, metarKv.rows.find((m) => m.station === city.station) ?? null, metarKv.at, writeAt);
      // A day already under way is not a forecast any more: the crowd is reading
      // the thermometer. Only days that have not started AT THE STATION (its own
      // standard-time date, not the UTC date) are written down (audit M1).
      if (forecast.settled || forecast.day <= city.today) continue;
      const nws = nwsChallenger(city, forecast, writeAt);
      const ens = ensChallenger(city, forecast, ensVoicesFor(city.station, forecast.day), writeAt);
      const trail = obsTrailOf(metarKv.rows.find((m) => m.station === city.station) ?? null, metarKv.at, writeAt);
      const nbm = nbmChallenger({ station: city.station, kind: city.kind, spread: city.spread ?? null, readAt: city.readAt }, forecast, nbmKept, writeAt);
      const shadow = wxShadow(city, forecast, writeAt);
      const joint = jointShadow(city, forecast, airKept, writeAt);
      for (const row of forecast.rows) {
        // Only an agreed price is written down for grading; a wide quote is not one. audit14: each row names when its
        // forecast and its station correction were read (the board keeps both between reads: audit14/weather-inputs.ts).
        if (row.loose || !soon(row.closes) || !(row.crowd > 0 && row.crowd < 1)) continue;
        rows.push(["crowd", row.ticker, day, dueOf(row.closes!), row.crowd, JSON.stringify({ group: "Weather", title: `${city.place} ${city.kind}, ${forecast.day}`, label: row.label, ours: row.ours, ...oursField("Weather", row.ours), oursRaw: row.oursRaw ?? null, correctedBy: city.shift != null ? "cli-store" : null, forecastAt: city.inputs?.forecastAt ?? null, correctionAt: city.inputs?.correctionAt ?? null, correctionDays: city.inputs?.correctionDays ?? null, hoursLeft: hoursTo(row.closes!), b: sayFor("Weather").b, oneWinner: true, priceAt: city.readAt ?? null, ...feeFields(row.ours, row.bid, row.ask, city.readAt, writeAt), ...(obs.rows.get(row.ticker) ?? { oursObs: null }), ...(nws.rows.get(row.ticker) ?? { oursNws: null }), ...(nws.rows.has(row.ticker) ? {} : { oursNwsWhy: nws.why ?? "no range for this contract" }), nwsV: models1Params.weather.version, ...wxFields(shadow, row.ticker), ...jointFields(joint, row.ticker), centre: forecast.center ?? null, spread: city.spread ?? null, ...runFields(runsKept, city.inputs?.forecastAt, writeAt), ...nbmFields(nbm, row.ticker), ...ensFields(ens, row.ticker), ...trail })]);
      }
    }
  }
  const props = await loadPropsWithRungs().catch(() => null);
  type InjMap = Map<string, { oursInj: number; injAt: string; injWhy: string }>;
  // models5 (register 2026-12-25-models5-props-injury-team-week-forward): the same report and season record also feed
  // inj-props-v2, weak4's rule with the week being played read per team (inj-props-v1 below is unchanged).
  // bp2 (register 2026-12-26-bp2-props-role-forward): props-role-v1, the stored chance moved by the player's recent share
  // of his team's carries or targets and the share of listed-out same-position teammates handed to him, from the same
  // season record and report (src/lib/bp2/props-role.ts). Price-free; a failure never takes the injury versions with it.
  type RoleMap = Map<string, import("@/lib/bp2/props-role").RoleOut>;
  const { roleFields } = await import("@/lib/bp2/props-role");
  // bp8 (register 2026-12-27-bp8-props-role-questionable-forward): props-role-q-v1, props-role-v1 with a Questionable
  // same-position teammate's share handed out at the measured sit rate; its own try, so it never takes v1's rows.
  const { roleQFields } = await import("@/lib/bp8/props-role-q");
  let roleQ: Map<string, import("@/lib/bp8/props-role-q").RoleQOut> = new Map();
  // bp7 (owner lever 3): when the stored injury report copy was read, for each Props row's news flag (bp7/news.ts).
  let reportAt: number | null = null;
  const { inj, inj2, inj2Fields, role } = await (async () => {
    const { inj2Fields } = await import("@/lib/models5/team-week");
    const none = { inj: new Map() as InjMap, inj2: new Map() as InjMap, inj2Fields, role: new Map() as RoleMap };
    if (!props) return none;
    let role: RoleMap = new Map();
    try {
      const [{ injuryChallenger }, { injuryChallengerTeamWeek }, { loadNflSeason }, { propsResults }] = await Promise.all([import("@/lib/weak4/props-injury"), import("@/lib/models5/team-week"), import("@/lib/nfl-season.server"), import("@/lib/props-results")]);
      const [row] = await sql<{ value: unknown }>`select value from kv where key = 'nfl-desk-core'`;
      const core = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { at?: number; data?: { report?: Array<{ name: string; team: string; pos: string; week: number; status: string }> } } | null;
      const injAt = typeof core?.at === "number" && core.at <= writeAt ? core.at : null;
      reportAt = injAt;
      const season = await loadNflSeason();
      const report = core?.data?.report ?? [];
      // Before inj-props-v1, so a failure of either injury version never takes props-role-v1's rows with it.
      try {
        role = (await import("@/lib/bp2/props-role")).roleChallenger(props.games, season, report, injAt, propsResults.calibration);
      } catch { /* props-role-v1 silent this run */ }
      try {
        roleQ = (await import("@/lib/bp8/props-role-q")).roleQChallenger(props.games, season, report, injAt, propsResults.calibration);
      } catch { /* props-role-q-v1 silent this run */ }
      const inj = injuryChallenger(props.games, season, report, injAt, propsResults.calibration);
      // A failure of the new version never takes inj-props-v1's rows with it.
      let inj2: InjMap = new Map();
      try {
        inj2 = injuryChallengerTeamWeek(props.games, season, report, injAt, propsResults.calibration);
      } catch { /* inj-props-v2 silent this run */ }
      return { inj, inj2, inj2Fields, role };
    } catch {
      return { ...none, role };
    }
  })();
  // bp3 (registers 2026-12-26-bp3-props-book-forward and -props-count-forward): props-book-v1, the stored chance re-centred
  // on the stored sportsbook line (else the stored game line's implied points), and props-count-v1, the props gate's frozen
  // count model for receptions (src/lib/bp3). Stored inputs only, read at this write; the exchange price is never read.
  // A failure of either leaves its fields silent and never takes another version's rows with it.
  const [{ bookFields }, { countFields }] = await Promise.all([import("@/lib/bp3/props-book"), import("@/lib/bp3/props-count")]);
  const { book, count } = await (async () => {
    const out = { book: new Map() as Map<string, import("@/lib/bp3/props-book").BookOut>, count: new Map() as Map<string, import("@/lib/bp3/props-count").CountOut> };
    if (!props) return out;
    try {
      const [{ readBookInputs }, { bookChallenger }, { countChallenger }, { loadNflSeason }, { propsResults }] = await Promise.all([import("@/lib/bp3/inputs.server"), import("@/lib/bp3/props-book"), import("@/lib/bp3/props-count"), import("@/lib/nfl-season.server"), import("@/lib/props-results")]);
      const [{ books, gameLines }, season] = await Promise.all([readBookInputs(sql, writeAt), loadNflSeason()]);
      try {
        out.book = bookChallenger(props.games, season, propsResults.calibration, books, gameLines, writeAt);
      } catch { /* props-book-v1 silent this run */ }
      try {
        const [row] = await sql<{ value: unknown }>`select value from kv where key = 'nfl-desk-core'`;
        const core = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { at?: number; data?: { report?: Array<{ name: string; team: string; pos: string; week: number; status: string }> } } | null;
        const injAt = typeof core?.at === "number" && core.at <= writeAt ? core.at : null;
        out.count = countChallenger(props.games, season, core?.data?.report ?? [], injAt, gameLines, writeAt);
      } catch { /* props-count-v1 silent this run */ }
    } catch { /* both silent this run */ }
    return out;
  })();
  // e2e10 (register 2026-12-26-e2e10-props-hours-to-kickoff): Kalshi closes each player contract 48 hours after kickoff,
  // so hoursLeft (to the close) is not the hours before the game; each row also stores the board's kickoff and the hours to it.
  const { kickoffFields } = await import("@/lib/e2e10/props-trace");
  // bp7 (owner lever 3, research/bp7/news-timing.md): every Props row says which official post it may predate
  // (inactives, the injuries file rewrite), and a store-only kind "props-news" keeps the same row once right after
  // inactives and once a day after a newer report copy, so the price's move across the news can be read forward.
  const { newsFields, newsSlot, bp7News } = await import("@/lib/bp7/news");
  const news: EstimateRow[] = [];
  // algo9 (register 2026-12-28-algo9-props-rungs-record): our chance and the quote for the rungs the price did not pick.
  const { rungFields } = await import("@/lib/algo9/rungs");
  // algo6 (register 2026-12-28-algo6-props-shape-forward): props-shape-v1, the site's formula with a skewed curve that
  // leaves room for a short night, beside the same formula with only its line refitted. Its own try; no request.
  const { shapeChallenger, shapeFields } = await import("@/lib/algo6/props-shape");
  const shape = await (async () => {
    try {
      if (!props) return new Map();
      const [{ loadNflSeason }, { propsResults }] = await Promise.all([import("@/lib/nfl-season.server"), import("@/lib/props-results")]);
      return shapeChallenger(props.games, await loadNflSeason(), propsResults.calibration);
    } catch {
      return new Map();
    }
  })();
  // models10: each Props row keeps how many past games our chance was read from and their average (research/models10: rows
  // with 3 to 6 past games are 13% of the graded rows and 62% of the gap to the price). Stored only; no chance reads them.
  for (const game of props?.games ?? []) {
    const kick = game.when ? Date.parse(game.when) : NaN;
    const kickMs = Number.isFinite(kick) ? kick : null;
    const slot = newsSlot(kickMs, writeAt, reportAt);
    for (const row of game.rows) {
      if (!soon(row.closes) || !(row.crowd > 0 && row.crowd < 1)) continue;
      if (slot) news.push([bp7News.kind, row.ticker, slot, dueOf(row.closes!), row.crowd, JSON.stringify({ group: "Props", title: game.label, label: `${row.player} ${row.threshold}+ ${row.stat}`, ours: row.ours, ...oursField("Props", row.ours), ...kickoffFields(game.when, writeAt), priceAt: props?.readAt ?? null, reportAt: reportAt != null ? new Date(reportAt).toISOString() : null, ...newsFields(kickMs, writeAt, reportAt), ...(inj.get(row.ticker) ?? { oursInj: null }), ...inj2Fields(inj2, row.ticker), ...roleFields(role, row.ticker), ...roleQFields(roleQ, row.ticker), ...bookFields(book, row.ticker) })]);
      rows.push(["crowd", row.ticker, day, dueOf(row.closes!), row.crowd, JSON.stringify({ group: "Props", title: game.label, label: `${row.player} ${row.threshold}+ ${row.stat}`, ours: row.ours, ...oursField("Props", row.ours), ...shapeFields(shape, row.ticker), pastGames: row.games, pastAverage: row.average, hoursLeft: hoursTo(row.closes!), ...kickoffFields(game.when, Date.now()), b: sayFor("Props").b, priceAt: props?.readAt ?? null, ...feeFields(row.ours, row.bid, row.ask, props?.readAt, writeAt), ...rungFields(row), throughWeek: props?.throughWeek ?? null, seasonAt: props?.seasonBuiltAt ?? null, seasonFrom: props?.seasonFrom ?? null, seasonMissing: props?.seasonBehind ? props.seasonBehind.missing : null, ...newsFields(kickMs, writeAt, reportAt), ...(inj.get(row.ticker) ?? { oursInj: null }), ...bookFields(book, row.ticker), ...countFields(count, row.ticker, row.stat), ...roleQFields(roleQ, row.ticker), ...inj2Fields(inj2, row.ticker), ...roleFields(role, row.ticker) })]);
    }
  }
  // kpm178: the record's own way to the politics answer: always a walk of Kalshi's whole list, whatever a page load read since.
  const politics = await politicsForRecord().catch(() => null);
  for (const field of politics?.kalshi ?? []) {
    for (const outcome of field.outcomes) {
      // Each outcome is due at its own close, not the event's earliest (audit M6).
      const closes = outcome.closes ?? field.closes;
      if (!soon(closes)) continue;
      if (!outcome.ticker || !(outcome.p > 0 && outcome.p < 1)) continue;
      // Ours is the named source's own chance for this outcome; a set of separate yes/no questions is not one-winner (audit C4).
      rows.push(["crowd", outcome.ticker, day, dueOf(closes!), outcome.p, JSON.stringify({ group: "Politics", title: field.title, label: outcome.name, ours: field.sourceChances?.[outcome.ticker] ?? null, hoursLeft: hoursTo(closes!), b: sayFor("Politics").b, oneWinner: field.exclusive === true, priceAt: politics?.readAt ?? null })]);
    }
  }
  // algo21 (register 2026-12-29-algo21-overlapping-tests-end): an overlapping test that has had its last look writes no
  // new chance of its own. The shown chance, the price and every other test's chance stay as they are.
  const ended = await (await import("@/lib/algo21/stops.server")).endedTests(sql);
  const { endedDetail } = await import("@/lib/algo21/stops");
  if (ended.size) for (const r of rows) r[5] = endedDetail(r[5], ended);
  await writeEstimates(sql, rows);
  // A failure of the news rows never takes the crowd rows with them (they are written first).
  if (news.length) await writeEstimates(sql, news).catch(() => undefined);
  const { pausedFor } = await import("@/lib/bets-guard");
  // audit18: each unread read's own reason, so a pause, a full queue or a 429 inside the step reads as the wait it was.
  const missed = unreadNote("Kalshi", unread, pausedFor("https://api.elections.kalshi.com/trade-api/v2/markets"), unreadWhy);
  return `crowd ${rows.length}${missed ? `; ${missed}` : ""}`;
}

/**
 * bp4 (register 2026-12-26-bp4-weather-settlement-day-forward; owner decision 12-26 item 3): on each high station's own
 * climate day, at its 13:00-16:00 local standard hours, the range chance that knows the airport's highest reading so far
 * (wx-sday-v1, src/lib/bp4/settlement-day.ts), with the card's own same-day chance beside it. The Weather board answer
 * is the stored one the crowd step refreshes every run and the METAR read is the warm feeds step's: no new request.
 */
async function collectSettlementDay(sql: Sql): Promise<string> {
  const board = await loadWeather().catch(() => []);
  const sdayAt = Date.now();
  const [{ storedMetar }, { writeSettlementDay }] = await Promise.all([import("@/lib/weak4/weather-obs"), import("@/lib/bp4/write.server")]);
  const metar = await sql<{ value: unknown }>`select value from kv where key = 'weather-live:metar'`.then((r) => storedMetar(r[0]?.value)).catch(() => storedMetar(null));
  return writeSettlementDay(sql, board, metar, sdayAt);
}

/** Six months of daily highs, lows and closes per market, with each bar's date. One request each, a few at a time. */
async function recentRanges(symbols: string[]): Promise<Map<string, { bars: DayBar[]; days: string[] }>> {
  const out = new Map<string, { bars: DayBar[]; days: string[] }>();
  for (let i = 0; i < symbols.length; i += 8) {
    await Promise.all(symbols.slice(i, i + 8).map(async (symbol) => {
      try {
        const result = ((await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=6mo`)) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null> }> } }> } }).chart?.result?.[0];
        const quote = result?.indicators?.quote?.[0];
        const stamps = result?.timestamp ?? [];
        const bars: DayBar[] = [];
        const days: string[] = [];
        (quote?.close ?? []).forEach((c, k) => {
          const h = quote?.high?.[k];
          const l = quote?.low?.[k];
          if (c != null && Number.isFinite(c) && c > 0) {
            bars.push(h != null && l != null && h > 0 && l > 0 ? { c, h: Math.max(h, c), l: Math.min(l, c) } : { c });
            days.push(stamps[k] ? new Date(stamps[k] * 1000).toISOString().slice(0, 10) : "");
          }
        });
        if (bars.length > 70) out.set(symbol, { bars, days });
      } catch { /* one market can fail */ }
    }));
  }
  return out;
}

// The calendar rules (when the close has settled, which day a run belongs to, a coin's finished day) live in
// collector-rules.ts, with their tests.
const afterClose = (now: Date) => afterCloseAt(now.getTime());
const sessionDay = (now: Date) => sessionDayAt(now.getTime());

/**
 * Once a day per market class: the entry and exit levels for every market on the board.
 *
 * Stocks, funds, currencies and futures: once per NYSE session, after its close has settled, keyed to that session
 * (a weekday holiday is not a session, so the day before is no longer written twice; audit M3, H2).
 * Coins: once per UTC day, every day of the week as before, anchored on the newest FINISHED daily bar and keyed to
 * that bar's date (a low reached in the running day before the levels were written cannot count as a fill; audit L16).
 */
async function collectEntries(sql: Sql, force: boolean): Promise<string> {
  const now = new Date();
  const equitiesOpen = force ? !isMarketOpen(now.getTime()) : afterClose(now);
  const day = sessionDay(now);
  const coinDay = finishedUtcDay(now.getTime());
  const [seen] = await sql<{ others: number }>`
    select count(*)::int as others from estimates where kind = 'exit' and detail->>'kind' <> 'crypto' and slot like ${`${day}|%`}`;
  // Coins are judged one by one (coinsToWrite): one coin written used to close the day for the rest.
  // Feeds round 3: a missing coin is retried from the last COIN_RETRY_DAYS days' coins, and no coin is read before the
  // price source has published the finished day's close (COIN_CLOSE_WAIT_MS after midnight UTC).
  const prevCoinDays = Array.from({ length: COIN_RETRY_DAYS }, (_, k) => finishedUtcDay(now.getTime() - (k + 1) * 86_400_000));
  const coinRows = await sql<{ subject: string; d: string }>`
    select distinct subject, split_part(slot, '|', 1) as d from estimates
    where kind = 'exit' and detail->>'kind' = 'crypto' and split_part(slot, '|', 1) = any(${[coinDay, ...prevCoinDays]}::text[])`;
  const coins = coinsToWrite(coinRows.filter((r) => r.d === coinDay).map((r) => r.subject), coinRows.filter((r) => prevCoinDays.includes(r.d)).map((r) => r.subject));
  const wantOthers = equitiesOpen && isSession(day) && !Number(seen?.others);
  const wantCoins = coins.want && coinClosesReady(now.getTime());
  if (!wantOthers && !wantCoins) return equitiesOpen ? "entries done for this session" : "entries wait for the close";
  const quotes = (await scoredBoardQuotes()).filter((q) => q.feed && (q.kind === "crypto" ? wantCoins && (!coins.only || coins.only.has(q.feed)) : wantOthers));
  const history = await recentRanges(quotes.map((q) => q.feed!));
  // Five sessions can span a weekend and a holiday.
  const due = new Date(now.getTime() + 8 * 86400000).toISOString();
  const rows: EstimateRow[] = [];
  // Coins whose finished day has no close at the source (Yahoo left 2026-12-05 blank for every coin). Their levels
  // wait rather than anchor on an older bar, and the run says so instead of reading as a failed load.
  let noCloseCoins = 0;
  // Coins whose source has no bar with a close for the finished day yet (read just after 00:00 UTC): they wait too.
  let notYetCoins = 0;
  for (const quote of quotes) {
    const got = history.get(quote.feed!);
    let series: DayBar[] | undefined = got?.bars;
    let rowDay = day;
    if (got) {
      // Coins: the running UTC day's bar is dropped, and the newest kept bar must be the finished day the rows are
      // keyed to. Others: a bar after the session (the next morning's pre-market) is not part of it.
      const coin = quote.kind === "crypto";
      rowDay = coin ? coinDay : day;
      const end = lastUsableBar(got.days, rowDay, coin);
      series = end >= 0 ? got.bars.slice(0, end + 1) : undefined;
      if (coin && end < 0) {
        if (coinGap(got.days, rowDay, now.getTime()) === "no close") noCloseCoins++;
        else notYetCoins++;
      }
    }
    const scored = entryResults.classes.find((cls) => cls.kind === quote.kind);
    const grid = scored?.grid;
    if (!series || !scored || !grid) continue;
    const vol = entryVol(series, series.length - 1);
    if (!vol) continue;
    const last = series[series.length - 1].c;
    for (const level of entryLevels(grid, last, vol)) {
      rows.push(["entry", quote.feed!, `${rowDay}|${level.odds}`, due, level.odds, JSON.stringify({ kind: quote.kind, level: level.price, last, day: rowDay })]);
    }
    for (const level of exitLevels(scored.riseGrid, last, vol)) {
      rows.push(["exit", quote.feed!, `${rowDay}|${level.odds}`, due, level.odds, JSON.stringify({ kind: quote.kind, level: level.price, last, day: rowDay })]);
    }
  }
  await writeEstimates(sql, rows);
  // A run that only has to wait reads as waiting, a source that answered nothing as failed with its reason (entriesNote).
  return entriesNote({ rows: rows.length, asked: quotes.length, loaded: history.size, noClose: noCloseCoins, notYet: notYetCoins, wantOthers, retry: coins.only ? coins.only.size : null, coinDay });
}

/** Daily closes and their dates, for many symbols at once. No batch starts after `until`, so a slow host cannot spend the run. */
export async function recentBars(symbols: string[], until = Infinity, onAnswer?: (json: unknown) => void, range: "6mo" | "2y" = "6mo"): Promise<Map<string, { closes: number[]; days: string[]; day: string }>> {
  // One string a day, shared by every stock (the two-year read is about 1.2 million bars).
  const dayText = new Map<number, string>();
  const dayOf = (stamp: number) => {
    const key = Math.floor(stamp / 86400);
    let d = dayText.get(key);
    if (!d) dayText.set(key, (d = new Date(stamp * 1000).toISOString().slice(0, 10)));
    return d;
  };
  const out = new Map<string, { closes: number[]; days: string[]; day: string }>();
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 20) chunks.push(symbols.slice(i, i + 20));
  // A few requests at a time: enough to finish in seconds, few enough to stay polite.
  for (let i = 0; i < chunks.length; i += 5) {
    if (Date.now() > until) break;
    await Promise.all(chunks.slice(i, i + 5).map(async (chunk) => {
      try {
        const url = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=${range}&interval=1d`;
        const data = (await getJson(url, 20000)) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
        // The day's listing keeps each answer's close and session volume (day-listing.server.ts); no extra request.
        onAnswer?.(data);
        for (const row of data.spark?.result ?? []) {
          const stamps = row.response?.[0]?.timestamp ?? [];
          const raw = row.response?.[0]?.indicators?.quote?.[0]?.close ?? [];
          const closes: number[] = [];
          const days: string[] = [];
          let last = 0;
          raw.forEach((c, k) => {
            if (c != null && Number.isFinite(c) && c > 0 && stamps[k]) {
              closes.push(c);
              days.push(dayOf(stamps[k]));
              last = stamps[k];
            }
          });
          if (row.symbol && closes.length > 70 && last) out.set(row.symbol, { closes, days, day: dayOf(last) });
        }
      } catch { /* one batch can fail */ }
    }));
  }
  return out;
}

/** The benchmark the scan also keeps in the long store (closes_daily), though it is not a universe stock. */
export const BENCH_SYMBOL = "SPY";

/**
 * Once a day, after the US close: every market in the universe, measured and flagged.
 *
 * Done when the newest closed session (New York time, holidays and half days included) is stored for most of the
 * universe, read from screen_days itself, not from a run note that a killed run never wrote (audit H1, H4). Never
 * during the session, even when forced: the bars then are not closes (H2). The newest session is written with
 * "do update" (a partial bar stored earlier is replaced by the close), and up to nine earlier sessions the scan
 * missed are filled in. Bars after the session are dropped.
 */
async function collectScreen(sql: Sql, force: boolean, until = Infinity): Promise<string> {
  // A forced scan during the session would store partial bars as closes (audit H2).
  if (isMarketOpen(Date.now())) return "scan not run: the market is open, so today's bars are not closes";
  const { universe } = await import("@/lib/universe-data");
  const want = sessionDay(new Date());
  if (!force) {
    if (!afterClose(new Date())) return "scan waits for the close";
    const [have] = await sql<{ n: number; newest: string | null }>`select count(*) filter (where day = ${want}::date)::int as n, max(day)::text as newest from screen_days where day >= ${want}::date`;
    if (have?.newest != null && have.newest >= want && scanDone(Number(have.n), universe.markets.length)) return "scan done today";
    // A short or failed scan is tried again, at most once an hour.
    const [tried] = await sql<{ n: number }>`select count(*)::int as n from kv where key = 'scan-tried' and value->>'day' = ${want} and at > now() - interval '1 hour'`;
    if (Number(tried?.n)) return "scan waits: tried within the hour";
  }
  await sql`insert into kv (key, value, at) values ('scan-tried', ${JSON.stringify({ day: want })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  // The same answers feed the day's listing (kv "day-quotes"): close, previous close and all-exchange volume for `want`.
  const { collectQuotes, noteDayQuotes } = await import("@/lib/day-listing.server");
  const quotes = new Map<string, import("@/lib/day-listing").DayQuote>();
  // Two years of daily closes in the same requests that used to ask for six months (closesfill, 2026-12-08): the
  // measures below read only the 63 closes before each day, so they are unchanged; the whole answer is kept in
  // closes_daily at the end (closes-daily.server.ts), which is what the swing steps' year-long rules read.
  // tabs8: SPY rides along in the same requests for the long store only (never a scan row): the signals' 3-month
  // strength against SPY, the signals grader and the asset cards read SPY's closes from closes_daily, and SPY is not
  // in the universe file, so without this every stock's indicator reading was empty (2026-12-18: 18 of 2,478 read).
  const symbols = universe.markets.map((m) => m.s);
  const bars = await recentBars(symbols.includes(BENCH_SYMBOL) ? symbols : [...symbols, BENCH_SYMBOL], until, (json) => collectQuotes(quotes, json, want), "2y");
  await noteDayQuotes(sql, want, quotes).catch(() => undefined);
  const rows: unknown[][] = [];
  const backfill: unknown[][] = [];
  // pipeline7: a session's figures are counted in NYSE sessions (screens.ts sessionMetrics), so a session missing from
  // Yahoo's answer gives that day no row (held back with its reason) instead of a day return spanning two sessions.
  const heldBack: Array<{ row: { symbol: string; day: string; close: number }; reason: string }> = [];
  // pipeline10: a session the answer left out (its close sits on the line between its neighbours) is taken from the
  // site's stored closes, so the stock is measured tonight. closes_daily below is still written from the answer itself.
  const { fillDropped, droppedNote } = await import("./pipeline10/dropped.server.ts");
  const whole = await fillDropped(bars, { sql, sessions: 80 });
  // datacheck2: the figures are measured on the long store's share basis (closes_daily close * adj_factor), the rule
  // pipeline7's remeasure and the standing check use, so a share change Yahoo's chart lacks (CBSH's 5% stock dividend,
  // EMBJ's 4-for-1) no longer flips the Screener's 5- and 20-session moves each night. Only rows with a factor are read.
  const { onStoreBasis } = await import("./datacheck2/scan-basis.ts");
  const factorBy = new Map<string, Array<{ day: string; close: number; factor: number }>>();
  for (const r of await sql<{ symbol: string; day: string; close: number; adj_factor: number }>`select symbol, day::text as day, close, adj_factor from closes_daily where adj_factor <> 1 and day > ${want}::date - 130`.catch(() => [])) {
    const list = factorBy.get(String(r.symbol)) ?? [];
    list.push({ day: String(r.day).slice(0, 10), close: Number(r.close), factor: Number(r.adj_factor) });
    factorBy.set(String(r.symbol), list);
  }
  for (const [symbol, { closes, days }] of whole.series) {
    if (symbol === BENCH_SYMBOL && !universe.markets.some((m) => m.s === BENCH_SYMBOL)) continue; // long store only
    let end = days.length - 1;
    while (end >= 0 && days[end] > want) end--;
    const measured = onStoreBasis(days, closes, factorBy.get(symbol));
    for (let k = Math.max(0, end - 9); k <= end; k++) {
      // sessionMetrics reads closes[0..k] only.
      const { m, why } = sessionMetrics(measured, days, k);
      if (!m) {
        if (why && k >= 63) heldBack.push({ row: { symbol, day: days[k], close: closes[k] }, reason: `screen day not measured: ${why}` });
        continue;
      }
      const flags = Object.fromEntries(SCREENS.map((screen) => [screen.id, screen.flag(m)])) as Record<ScreenId, boolean>;
      // The row keeps the close as read (its own day's basis); only the figures are on the long store's basis.
      (k === end ? rows : backfill).push([symbol, days[k], closes[k], m.ret1, m.ret5, m.ret20, m.z, flags.surge, flags.plunge, flags.high, flags.low]);
    }
  }
  const casts = ["", "::date", "::float8", "::float8", "::float8", "::float8", "::float8", "::boolean", "::boolean", "::boolean", "::boolean"];
  const cols = "insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63)";
  // pipeline3: screen_days' declared shape (ingest/door.ts SCREEN_DAY) before the write; a row with an impossible
  // close or return (a split or unit slip) is quarantined with its reason instead of reaching the Screener and grading.
  const { SCREEN_DAY, sortAtDoor } = await import("./ingest/door.ts");
  const asRow = (r: unknown[]) => ({ symbol: r[0], day: r[1], close: r[2], ret1: r[3], ret5: r[4], ret20: r[5], z: r[6] });
  const doorNow = Date.now();
  const today = sortAtDoor(SCREEN_DAY, rows, { now: doorNow, through: want }, asRow);
  const older = sortAtDoor(SCREEN_DAY, backfill, { now: doorNow, through: want }, asRow);
  const turned: Array<{ row: unknown; reason: string }> = [...today.bad, ...older.bad].map((b) => ({ row: asRow(b.row), reason: b.reason }));
  turned.push(...heldBack);
  if (turned.length) await (await import("./ingest/door.server.ts")).quarantine(sql, SCREEN_DAY.dataset, "yahoo-spark", turned, doorNow);
  rows.length = 0;
  rows.push(...today.good);
  const update = "on conflict (symbol, day) do update set close = excluded.close, ret1 = excluded.ret1, ret5 = excluded.ret5, ret20 = excluded.ret20, z = excluded.z, surge = excluded.surge, plunge = excluded.plunge, high63 = excluded.high63, low63 = excluded.low63";
  await insertMany(sql, cols, update, 11, rows, casts);
  // pipeline7 (audit1 closes-vs-screen: 74 pre-close closes kept by "do nothing"): the earlier sessions are rewritten
  // from tonight's answer, so the official close replaces a read taken before it, unless the stock's share basis moved
  // between the two reads (backfillRewrite: a split in the window leaves the stored rows on their own basis).
  const { backfillRewrite } = await import("./pipeline7/scan-repair.ts");
  const storedOlder = older.good.length
    ? await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from screen_days where day > ${want}::date - 16 and day < ${want}::date`
    : [];
  const split = backfillRewrite(older.good.map((r) => ({ symbol: String(r[0]), day: String(r[1]), close: Number(r[2]) })), storedOlder.map((r) => ({ symbol: String(r.symbol), day: String(r.day).slice(0, 10), close: Number(r.close) })));
  const rewrite = new Set(split.rewrite.map((r) => `${r.symbol}|${r.day}`));
  // A row that already reads the same is not written again.
  const changedOnly = `${update} where (screen_days.close, screen_days.ret1, screen_days.ret5, screen_days.ret20, screen_days.z, screen_days.high63, screen_days.low63) is distinct from (excluded.close, excluded.ret1, excluded.ret5, excluded.ret20, excluded.z, excluded.high63, excluded.low63)`;
  await insertMany(sql, cols, changedOnly, 11, older.good.filter((r) => rewrite.has(`${r[0]}|${r[1]}`)), casts);
  await insertMany(sql, cols, "on conflict do nothing", 11, older.good.filter((r) => !rewrite.has(`${r[0]}|${r[1]}`)), casts);
  // pipeline3: the source → store hop for the session's closes: now less that session's close.
  if (today.good.length) {
    const [{ sessionCloseMs }, { noteHop }] = await Promise.all([import("./nyse-calendar.ts"), import("./freshness-chain.server.ts")]);
    const close = sessionCloseMs(want);
    if (close != null) await noteHop(sql, "scan", { lagMs: Date.now() - close, maxMs: Date.now() - close, n: today.good.length });
  }
  // The Screener's tallies are worked out once here and kept, not on every page view (audit M24).
  if (rows.length) await storeScreenBoard(sql).catch(() => undefined);
  // The long store, from the same bars, with the time the step has left; its trouble never fails the scan.
  let closesNote = "";
  if (rows.length) {
    try {
      closesNote = `; ${await (await import("@/lib/closes-daily.server")).storeCloses(sql, bars, want, { until: until - 4_000, universe: universe.markets.length })}`;
    } catch (error) {
      closesNote = `; daily closes skipped: ${error instanceof Error ? error.message.slice(0, 80) : "unknown"}`;
    }
  }
  const keptNote = split.basisMoved + split.apart ? ` (${split.basisMoved ? `${split.basisMoved} on another share basis` : ""}${split.basisMoved && split.apart ? ", " : ""}${split.apart ? `${split.apart} more than 10% apart` : ""} kept as stored)` : "";
  return `scan stored ${rows.length} of ${universe.markets.length}${backfill.length ? `, ${backfill.length} earlier rows filled in or kept, ${split.rewrite.length} rewritten from the newer answer${keptNote}` : ""}${heldBack.length ? `, ${heldBack.length} days held back (a session missing from the answer)` : ""}${droppedNote(whole.count)}${closesNote}`;
}

/** The ranking's note when it has nothing to do this run (fresh, waiting, or retrying later), else null: the download is due. */
async function playsIdle(sql: Sql): Promise<string | null> {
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
  return null;
}

/**
 * Once a day: every stock in the universe ranked by each selection rule, from
 * ten years of month-end closes. The lists are stored for the Plays tab, and
 * once a month the twelve-month-strongest-tenth list is written down to be graded.
 */
async function collectPlays(sql: Sql, force: boolean): Promise<string> {
  if (!force) {
    const idle = await playsIdle(sql);
    if (idle) return idle;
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
/** A list that still cannot be graded this long after it was written is closed without a verdict (audit L6). */
const PLAYS_VOID_DAYS = 60;

/** The ranking lists old enough to grade, and the newest stored session; none ready means no download this run. */
async function playsReady(sql: Sql): Promise<{ ready: Open[]; day: string | null }> {
  const open = await openOf(sql, "factor", 12);
  if (!open.length) return { ready: [], day: null };
  const [end] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  if (!end?.day) return { ready: [], day: null };
  // Is any list old enough to grade? Checked before the download, which is only worth making once a month.
  return { ready: open.filter((row) => end.day! >= playsSpan(String(asDetail(row.detail).asOf ?? row.slot)).to), day: end.day };
}

async function gradePlays(sql: Sql, until = Infinity): Promise<string> {
  const { ready } = await playsReady(sql);
  if (!ready.length) return "plays graded 0";
  const span = (row: Open) => playsSpan(String(asDetail(row.detail).asOf ?? row.slot));
  // Each stock's move is read from one freshly fetched series, which the feed has already
  // restated for splits. Stored closes from different days cannot be compared that way:
  // a two-for-one split between them would look like a fall of half.
  const { universe } = await import("@/lib/universe-data");
  const read = await recentBars(universe.markets.map((m) => m.s), until);
  // pipeline10: a month-end close the answer left out is the stored one, not the close of the day before.
  const bars = (await (await import("./pipeline10/dropped.server.ts")).fillDropped(read, { sql, sessions: 130 })).series;
  if (bars.size < 500) return "plays grading skipped: prices did not load";
  let done = 0;
  for (const row of ready) {
    const detail = asDetail(row.detail);
    const { from, to } = span(row);
    const picks = (detail.symbols as string[]) ?? [];
    const moveOf = (symbol: string): { move: number; carried: boolean } | null => {
      const series = bars.get(symbol);
      if (!series) return null;
      // The close on the ranking month-end (or the last before it) and on the next month-end (or the last before it).
      const at = spanIndexes(series.days, from, to);
      if (!at) return null;
      const { i0, i1 } = at;
      // A stock whose prices stop early was acquired or delisted: it is counted at its last price.
      const carried = series.days[i1] < to;
      return { move: series.closes[i1] / series.closes[i0] - 1, carried };
    };
    const top = picks.map(moveOf);
    const all = [...bars.keys()].map(moveOf).filter((m): m is { move: number; carried: boolean } => m != null);
    const held = top.filter((m): m is { move: number; carried: boolean } => m != null);
    if (held.length < 20 || all.length < 500) {
      // Six months of prices reach back past the list's start for about four months. A list that has not been
      // gradable for 60 days never will be: it is closed without a verdict rather than left open for ever (audit L6).
      if (Date.now() - Date.parse(row.made_at) > PLAYS_VOID_DAYS * 86400000) {
        await settle(sql, row.id, null, { unsettled: true, reason: `could not be graded within ${PLAYS_VOID_DAYS} days`, held: held.length, all: all.length, from, to });
      }
      continue;
    }
    const avg = (list: Array<{ move: number }>) => list.reduce((sum, m) => sum + m.move, 0) / list.length;
    await settle(sql, row.id, avg(held) > avg(all), {
      top: avg(held),
      all: avg(all),
      from,
      to,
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

/**
 * When each ticker was last asked about, per server (audit M5). A ticker asked within the hour is skipped, so tickers
 * that are unsettled but not yet old cannot take the first sixty places on every run and starve newer rows.
 */
const crowdAskedAt = new Map<string, number>();
const CROWD_ASK_GAP_MS = 3600_000;

/**
 * The most open crowd rows one run reads, and the most distinct tickers it asks about (CROWD_TICKERS_PER_RUN / 60
 * requests). audit13: was 400 rows and 60 tickers, one request each.
 */
export const CROWD_ROWS_PER_RUN = 1500;
export const CROWD_TICKERS_PER_RUN = 300;

/**
 * Reads each closed contract's result from the exchange, CROWD_TICKERS_PER_RUN tickers a run in lists of 60
 * (kalshi-grade-pace.ts readSettlements). audit13: one GET /markets/{ticker} per ticker reached only the 60 oldest
 * open tickers a run; the same tickers, when still unsettled, came back first on every run whose server process had
 * no memory of asking them, and newer rows waited (156 crowd rows over 3 days past due, 2026-12-22).
 */
export async function gradeCrowd(sql: Sql, until = Infinity): Promise<string> {
  // src7 (register 2026-12-27-src7-weather-more-stations-nbm-forward): the more-stations Weather record's rows (kind
  // wx-more, Kalshi contracts like the crowd's) come after every crowd row, so their tickers take only the slots of the
  // run's CROWD_TICKERS_PER_RUN that the crowd rows leave: a crowd grade is never delayed, and the step's time bound is
  // unchanged (the same lists of 60, the same cap).
  const { src7Params } = await import("@/lib/src7/params");
  const open = [...(await openOf(sql, "crowd", CROWD_ROWS_PER_RUN)), ...(await openOf(sql, src7Params.more.kind, src7Params.more.gradeRows).catch(() => [] as Open[]))];
  if (!open.length) return "crowd graded 0";
  let done = 0;
  let voided = 0;
  const now = Date.now();
  for (const [ticker, at] of crowdAskedAt) if (now - at >= CROWD_ASK_GAP_MS) crowdAskedAt.delete(ticker);
  const tickers = [...new Set(open.map((row) => row.subject))].filter((ticker) => !crowdAskedAt.has(ticker)).slice(0, CROWD_TICKERS_PER_RUN);
  const { readSettlements } = await import("@/lib/kalshi-grade-pace");
  // weak5: the crowd grader shares its Kalshi wait with the props graders after it (kalshi-grade-pace.ts SHARED_WAIT_MS).
  const read = await readSettlements((path) => getJson(`https://api.elections.kalshi.com/trade-api/v2${path}`, 15000, "grading", "grade crowd"), tickers, until, Date.now, { step: "grade crowd", follow: true });
  for (const ticker of read.asked) crowdAskedAt.set(ticker, Date.now());
  for (const row of open) {
    if (!read.asked.has(row.subject)) continue;
    // A ticker left out of an answered list says nothing: no settlement, asked again after the hour.
    const market = read.markets.get(row.subject);
    const verdict = crowdSettlement({ failed: false, market, dueAt: row.due_at });
    if (!verdict.settle) continue;
    if (verdict.hit == null) {
      // Void only when Kalshi itself said void, or the row is past the long ceiling and Kalshi does not say it is trading.
      // algo2: a part-value settlement keeps Kalshi's own settlement value beside its result word (never a hit or miss).
      await settle(sql, row.id, null, { result: market?.result ?? null, unsettled: true, reason: verdict.reason ?? null, ...(verdict.reason === "exchange-part-value" ? { value: market?.settlement_value_dollars ?? market?.expiration_value ?? null } : {}) });
      voided += 1;
      continue;
    }
    await settle(sql, row.id, verdict.hit, { result: market?.result ?? null, value: market?.expiration_value ?? null });
    done += 1;
  }
  // A failed request (a refusal, cooling off, a full queue, a timeout) is no answer: the run stops asking, since the
  // next list would meet the same refusal (audit C3).
  // weak4 W5: a pause the pacer asked for (cool-off, a full queue, a 429) is a wait, not a failure; any other stop keeps
  // its reason (src/lib/weak4/crowd-wait.ts).
  const { crowdGradeNote } = await import("@/lib/weak4/crowd-wait");
  return crowdGradeNote(done, voided, read.error, read.outOfTime);
}

const NFL_VOID_DAYS = 7;

/** Whether `pid` scored the most points at its position, a tie for the top counting as the top (audit L9). */
export function topPick(field: Array<{ pid: unknown; points: number }>, pid: unknown): boolean {
  if (!field.length) return false;
  const best = Math.max(...field.map((l) => l.points));
  const mine = field.find((l) => l.pid === pid);
  return mine != null && mine.points === best;
}

/**
 * One top-scorer row ("nfl-top") graded from the season's box scores (nfl2, 2026-12-20: nflverse's player lines, the
 * record nfl-season.server.ts reads), by the rule the ESPN grader used until 2026-12-08: a hit when the pick scored the
 * most points (points() in nfl-model.ts) among every player at his position in the game, both teams; a tie with the
 * top is a hit; a pick who never touched the ball is a miss. The row's game is found by nflverse's id (rows from
 * 2026-12-08) or ESPN's (rows before, which the season record keeps). Null while the game is not in the record. Pure.
 */
export function gradeTopRow(season: { games: Array<{ id: string; gameId?: string; lines: Line[] }>; pos: Record<string, Pos> }, subject: string, slot: string, pid: unknown): { hit: boolean; outcome: Record<string, unknown> } | null {
  const game = season.games.find((g) => g.gameId === subject || g.id === subject);
  if (!game) return null;
  const field = game.lines.filter((l) => season.pos[l.pid] === (slot as Pos)).sort((a, b) => points(b) - points(a));
  const rank = field.findIndex((l) => l.pid === pid);
  return {
    hit: topPick(field.map((l) => ({ pid: l.pid, points: points(l) })), pid),
    outcome: { rank: rank < 0 ? null : rank + 1, of: field.length, best: field[0]?.name ?? null, bestPoints: field[0] ? points(field[0]) : null, pickPoints: rank >= 0 ? points(field[rank]) : 0, source: "nflverse" },
  };
}

/**
 * Grades the NFL rows without ESPN (feeds round 2, 2026-12-08: ESPN refuses this site, and its game summaries were the
 * box scores). The favourite rows ("line") are graded from nflverse's final scores in the NFL desk's kept copy (kv
 * "nfl-desk-core", no outside request), for games the board now lists under nflverse's game ids. The top-scorer rows
 * ("nfl-top") waited from 2026-12-08 to 2026-12-20 for an allowed box-score source; they are graded from the season's
 * nflverse box scores (gradeTopRow), and a row whose game is not in them yet waits (never voided or guessed).
 */
export async function gradeNfl(sql: Sql): Promise<string> {
  const top = await gradeNflTop(sql);
  const open = await openOf(sql, "game", 60);
  if (!open.length) return `nfl graded 0; ${top}`;
  const { CORE_KEY } = await import("@/lib/nfl-data.server");
  const { gradeLineRow } = await import("@/lib/models2/nfl-tie");
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${CORE_KEY}`;
  const kept = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { data?: { results?: Array<{ id: string; homeScore: number; awayScore: number }>; matchups?: Array<{ id: string; played: boolean }> } | null } | undefined;
  const results = new Map((kept?.data?.results ?? []).map((r) => [r.id, r]));
  // Games nflverse's schedule lists without a final score: a postponed or cancelled game never gets one (audit M4).
  const unplayed = new Set((kept?.data?.matchups ?? []).filter((m) => !m.played).map((m) => m.id));
  let done = 0;
  for (const r of open) {
    if (r.slot !== "line") continue;
    const res = results.get(r.subject);
    if (!res) {
      // Only a game the schedule itself still lists unplayed, seven days past due, is closed without a score.
      if (unplayed.has(r.subject) && Date.now() - Date.parse(r.due_at) > NFL_VOID_DAYS * 86400000) await settle(sql, r.id, null, { unsettled: true, reason: "not completed 7 days after due" });
      continue;
    }
    const detail = asDetail(r.detail);
    // models2 (register 2026-12-24-models2-nfl-favourite-tie-void): a game that ends level is void, not a miss for the
    // favourite (the line's two-way chance leaves ties out); see models2/nfl-tie.ts.
    const g = gradeLineRow(res.homeScore, res.awayScore, detail.side);
    await settle(sql, r.id, g.hit, g.outcome);
    done += 1;
  }
  return `nfl graded ${done}; ${top}`;
}

/** The top-scorer rows past due, graded from the season's box scores (no outside request). Never throws. */
async function gradeNflTop(sql: Sql): Promise<string> {
  try {
    const open = await openOf(sql, "nfl-top", 300);
    if (!open.length) return "top scorers graded 0";
    const { loadNflSeason } = await import("@/lib/nfl-season.server");
    const season = await loadNflSeason({ sql });
    let done = 0;
    for (const r of open) {
      const g = gradeTopRow(season, r.subject, r.slot, asDetail(r.detail).pid);
      if (!g) continue;
      await settle(sql, r.id, g.hit, g.outcome);
      done += 1;
    }
    return `top scorers graded ${done} of ${open.length} due (box scores through week ${season.throughWeek})`;
  } catch (e) {
    return `top scorers not graded: ${e instanceof Error ? e.message.slice(0, 100) : "error"}`;
  }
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
        const result = ((await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=3mo`)) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ low?: Array<number | null>; high?: Array<number | null>; close?: Array<number | null> }> } }> } }).chart?.result?.[0];
        const quote = result?.indicators?.quote?.[0];
        bars = (result?.timestamp ?? []).map((stamp, k) => ({
          day: new Date(stamp * 1000).toISOString().slice(0, 10),
          low: Math.min(quote?.low?.[k] ?? Infinity, quote?.close?.[k] ?? Infinity),
          high: Math.max(quote?.high?.[k] ?? -Infinity, quote?.close?.[k] ?? -Infinity),
        })).filter((bar) => Number.isFinite(bar.low) && Number.isFinite(bar.high));
        // Today's bar is unfinished until the close (and a coin's until midnight UTC): a level touched later in the
        // day would be scored as a miss, so it is left out until it is final. The close is New York's, holidays and
        // half days included (audit H2).
        const clock = new Date();
        if (/-USD$/.test(symbol)) {
          const today = clock.toISOString().slice(0, 10);
          bars = bars.filter((bar) => bar.day < today);
        } else {
          const closed = lastClosedSession(clock.getTime(), SETTLE_MINUTES);
          bars = bars.filter((bar) => bar.day <= closed);
        }
      } catch {
        return;
      }
      for (const row of open.filter((r) => r.subject === symbol)) {
        const detail = asDetail(row.detail);
        // The fetched bars must reach back to the level's own day, or the first sessions after it are missing and a
        // later five would be graded instead (audit M26).
        const reaches = bars.length > 0 && bars[0].day <= String(detail.day);
        const after = reaches ? bars.filter((bar) => bar.day > String(detail.day)).slice(0, ENTRY_HORIZON) : [];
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

export type RunReport = { ok: boolean; ms: number; notes: string[]; persistent: boolean; /** Each step's start, time and note (absent on reports from before the lanes). */ steps?: StepTiming[] };

/**
 * Runs the collector only if it has not run in the last `minutes`. Safe to
 * call from anywhere, any number of times: the most a caller can do is make
 * the scheduled work happen on time.
 */
export async function runIfDue(source: string, minutes = 14, started = Date.now(), opts: { only?: (name: string) => boolean; reserveMs?: number } = {}): Promise<{ ran: boolean; report?: RunReport }> {
  const sql = await getSql();
  // Check-then-insert let two callers both pass. One statement claims the run: only one caller gets the lease, and
  // only when the last run started at least `minutes` ago and has finished (or was killed long ago) (audit H5, M25).
  const holder = holderName(source);
  if (!(await claimRun(sql, { holder, dueMinutes: minutes }))) return { ran: false };
  try {
    return { ran: true, report: await runCollector({ source, deadline: collectorDeadline(started, opts.reserveMs), only: opts.only }) };
  } finally {
    await finishRun(sql, holder).catch(() => undefined);
  }
}

/** A run asked for directly (/api/collect): the same lease, so it never overlaps a nudge's run. null when one is under way. */
export async function runClaimed(options: Parameters<typeof runCollector>[0] & { source: string }, started = Date.now()): Promise<RunReport | null> {
  const sql = await getSql();
  const holder = holderName(options.source);
  if (!(await claimRun(sql, { holder, dueMinutes: 0 }))) return null;
  try {
    return await runCollector({ ...options, deadline: options.deadline ?? collectorDeadline(started, 0) });
  } finally {
    await finishRun(sql, holder).catch(() => undefined);
  }
}

export type Spike = { symbol: string; ret1: number; z: number; volumeRatio: number; closeAt: number; close: number; kinds: string[]; /** Shares traded that day and the average of the 20 sessions before (display only; absent on rows stored before 2026-12-05). */ volume?: number; avgVolume?: number };

/** The newest stored session and what the spikes step has done for it. */
async function spikesState(sql: Sql): Promise<{ day: string | null; have: { checked: number | null; moved: number | null; tries: number | null } | undefined }> {
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  if (!meta?.day) return { day: null, have: undefined };
  const [have] = await sql<{ checked: number | null; moved: number | null; tries: number | null }>`select (value->>'checked')::int as checked, (value->>'moved')::int as moved, coalesce((value->>'tries')::int, 1) as tries from kv where key = 'spikes' and value->>'day' = ${meta.day}`;
  return { day: meta.day, have };
}

/** The spikes step's note when it has nothing to read this run, else null. */
async function spikesIdle(sql: Sql): Promise<string | null> {
  const { day, have } = await spikesState(sql);
  if (!day) return "spikes wait for a stored session";
  // Done when every big mover was read, or after three tries for the session (audit M15).
  return spikesDone(have) ? "spikes up to date" : null;
}

/**
 * Heavy-volume days from the latest stored session. The scan has no volume, so
 * the stocks that moved at least twice their usual amount are looked up one by
 * one, and the ones on at least three times their usual volume are kept.
 */
async function collectSpikes(sql: Sql): Promise<string> {
  const { day, have } = await spikesState(sql);
  if (!day) return "spikes wait for a stored session";
  // Done when every big mover was read, or after three tries for the session (audit M15).
  if (spikesDone(have)) return "spikes up to date";
  const meta = { day };
  const moved = await sql<{ symbol: string; z: number }>`select symbol, z from screen_days where day = ${meta.day}::date and z is not null and abs(z) >= ${SPIKE_MOVE} order by abs(z) desc limit 160`;
  const rows: Spike[] = [];
  let read = 0;
  for (let i = 0; i < moved.length; i += 8) {
    await Promise.all(moved.slice(i, i + 8).map(async ({ symbol }) => {
      try {
        const result = ((await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=3mo`, 15000)) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null>; volume?: Array<number | null> }> } }> } }).chart?.result?.[0];
        // e2e2: bars kept and checked by session (e2e2/spike-bars.ts): a session missing inside the window gives no
        // reading, never one counted across it.
        const { spikeBarsOf } = await import("./e2e2/spike-bars.ts");
        const { bars, at } = spikeBarsOf(result?.timestamp ?? [], result?.indicators?.quote?.[0], meta.day);
        read += 1;
        if (at < 0) return;
        const day = spikeAt(bars, at);
        if (!day || day.volumeRatio < SPIKE_VOLUME) return;
        const kinds = SPIKE_KINDS.filter((kind) => kind.is(day)).map((kind) => kind.id);
        const avgVolume = at >= 20 ? bars.slice(at - 20, at).reduce((sum, bar) => sum + bar.v, 0) / 20 : NaN;
        if (kinds.length) rows.push({ symbol, ret1: day.ret1, z: day.z, volumeRatio: day.volumeRatio, closeAt: day.closeAt, close: bars[at].c, kinds, volume: bars[at].v, ...(Number.isFinite(avgVolume) ? { avgVolume } : {}) });
      } catch { /* one stock can fail */ }
    }));
  }
  if (moved.length && !read) return "spikes: the volume lookups failed";
  rows.sort((a, b) => b.volumeRatio - a.volumeRatio);
  // The previous session's list is kept once, so the page can show how each name did the next day ("day 2").
  await sql`insert into kv (key, value, at) select 'spikes-prev', value, at from kv where key = 'spikes' and value->>'day' <> ${meta.day} on conflict (key) do update set value = excluded.value, at = excluded.at`;
  await sql`insert into kv (key, value, at) values ('spikes', ${JSON.stringify({ day: meta.day, checked: read, moved: moved.length, tries: Number(have?.tries ?? 0) + 1, rows })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  // Every session's list is also kept (symbol and kinds only, about 400 days), so the Volume spikes tab can show what
  // stored spikes went on to do (daily-tabs.ts followThrough). Display only; no test reads it.
  try {
    const { appendSpikeHistory } = await import("@/lib/daily-tabs");
    const [h] = await sql<{ value: unknown }>`select value from kv where key = 'spikes-history'`;
    const prior = h?.value == null ? null : ((typeof h.value === "string" ? JSON.parse(h.value) : h.value) as import("@/lib/daily-tabs").SpikeHistory);
    await sql`insert into kv (key, value, at) values ('spikes-history', ${JSON.stringify(appendSpikeHistory(prior, meta.day, rows))}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  } catch { /* the history is optional */ }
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
  // One session's move, or every session's move since the last mark (compounded by mark(); audit C2).
  let benchMove: number | null | DayMove[] = null;
  // Dividends the funds paid, by ex-date (audit C3).
  let payouts: Distribution[] = [];
  let what = "";
  // The average stock's move on every stored session after `after`, up to the newest one.
  const stockMoves = async (after: string): Promise<DayMove[]> =>
    (await sql<{ day: string; move: number | null }>`select day::text as day, avg(ret1) as move from screen_days where day > ${after}::date and day <= ${meta.day}::date group by day`)
      .filter((row) => row.move != null && Number.isFinite(Number(row.move)))
      .map((row) => ({ day: row.day, move: Number(row.move) }));
  const lastMarked = read<Account>("challenge")?.history.at(-1)?.day ?? meta.day;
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
    // A fund read older than the newest stored session would mark today with an older session's prices, and every
    // later run would then say "up to date" (audit C1). Wait for the read to catch up instead.
    if (now.asOf < meta.day) return `challenge waits for fund prices of ${meta.day} (the read is from ${now.asOf})`;
    for (const fund of now.funds) prices.set(fund.symbol, fund.price);
    day = now.asOf;
    benchMove = now.dayMoves;
    payouts = now.distributions;
    what = `${picks.length} of ${now.funds.length} funds in uptrends, ${Math.round((1 - invest) * 100)}% in cash`;
  } else {
    const plays = read<{ asOf: string; lists: Record<string, Array<{ symbol: string; name: string; up12?: boolean | null }>> }>("plays");
    // The strongest half of the top tenth, in rank order, less any name that is below its level of a year ago.
    const ranked = plays?.lists.momentum ?? [];
    picks = ranked.slice(0, Math.ceil(ranked.length * CHALLENGE_SHARE)).filter((pick) => pick.up12 !== false);
    if (!plays || picks.length < 20) return "challenge waits for a ranking";
    asOf = plays.asOf;
    benchMove = await stockMoves(lastMarked);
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
    // Dividends since the last mark go to cash; the yardstick's adjusted closes already include them (audit C3).
    if ((account.rule ?? "winners") === "funds") account = creditDistributions(account, payouts, day);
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
    benchMove = await stockMoves(lastMarked);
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
    // audit19: which part is running, kept in memory, so a run the lane leaves at its deadline names it (jobs/bets-parts.ts).
    const { part, partSeconds, startTrail } = await import("./jobs/bets-parts.ts");
    const trail = startTrail();
    // Each step fails alone: a refresh that throws must not stop grading or the record.
    const refreshed = await part(trail, "refresh", () => bets.refreshBets(sql, force, share(LIMITS.BETS_SHARES.refresh)).catch(failed("refresh")));
    // The question grouping the lists read, worked out once per pass instead of on every list load (audit 2026-12-06).
    const fieldsKept = await part(trail, "question groups", () => bets.refreshBetFields(sql).catch(failed("question groups")));
    // The list's counts for the health picture, kept right after every refresh (the only writer to bets), so health
    // reads one kv row instead of passing over every stored bet (collector round 2026-12-08). Never throws.
    const listKept = await part(trail, "list counts", () => import("@/lib/bets-health.server").then((m) => m.storeListSummary(sql)).catch(failed("list counts")));
    // The event cards' price path and the late-drift record, copied from the list just stored (betsvalue 2026-12-08). No request.
    const valueKept = await part(trail, "value snaps", () => import("@/lib/bet-value.server").then((m) => m.writeValueSnaps(sql)).catch(failed("value snaps")));
    // Grading is separate from refreshing: it runs a few hundred closed bets at a time, at most once every five minutes.
    // betsnext 2026-12-14: grading has its own job (bets-grade.yml -> /api/jobs?mode=bets-grade); this step grades only
    // as a fallback, when the job has not graded in the last 65 minutes.
    const graded = await part(trail, "grading", async () => ((await bets.gradingJobRecent(sql)) ? "graded by the grading job" : left() < LIMITS.BETS_SHARES.gradeFloor ? "grading skipped: out of time" : !(await bets.claim(sql, "grade-run", 5)) ? "graded recently" : await bets.gradeBets(sql, share(LIMITS.BETS_SHARES.grade)).catch(failed("grading"))));
    // The comparison of the two exchanges rides along, so a gap is written down within a quarter of an hour of opening.
    const watched = await part(trail, "gap check", () => bets.watchGaps(sql, share(LIMITS.BETS_SHARES.gaps)).catch(failed("gap check")));
    // kpm174: what the list and the check read, kept now: the note below is lost when the lane leaves this run at its deadline.
    await import("./kpm174/late.server.ts").then((m) => m.keepListNote(sql, refreshed, watched)).catch(() => undefined);
    // algo35: one reading of the stored prices' age; nothing waits for it until the end, so no part below begins later.
    const aged = import("./algo35/live.server.ts").then((m) => m.keepAge(sql, refreshed)).catch(() => undefined);
    // The forward record of outside sources: as many questions as its share of the run allows, each once a day.
    // audit20: within its own share (function-limits.ts BETS_SHARES.outside), not the run's whole end.
    const outside = await part(trail, "outside marks", () => import("@/lib/outside-ledger.server").then((m) => m.markOutside(sql, share(LIMITS.BETS_SHARES.outside))).catch(failed("outside marks")));
    // The reference chances and mismatch flags (betsmodel 2026-12-08), from the marks just written and Deribit's option
    // chain (at most two requests, at most every ten minutes). It asks neither exchange anything.
    const models = left() < 8_000 ? "bet models skipped: out of time" : await part(trail, "bet models", () => import("@/lib/bet-models/reference.server").then((m) => m.runBetModels(sql)).catch(failed("bet models")));
    // "What to buy and bet on" (picks round 2026-12-08): today's picks written once from the references just kept and
    // from the stored big-move and monthly lists, open picks graded from stored results, the page's picture kept. No request.
    // At most every ten minutes, like the references it reads.
    const picks = left() < 6_000 ? "picks skipped: out of time" : await part(trail, "picks", async () => (!(await bets.claim(sql, "top-picks-run", 10)) ? "picks: ran recently" : await import("@/lib/top-picks.server").then((m) => m.runTopPicks(sql)).catch(failed("picks"))));
    // "What the media is saying" on the event cards (betsmedia 2026-12-08): the general-news feeds that are switched on, the
    // match of stored headlines to open events (at most every 30 minutes) and the day's forward record. Neither exchange is asked.
    const media = left() < 12_000 ? "bet media skipped: out of time" : await part(trail, "bet media", () => import("@/lib/bet-media/media.server").then((m) => m.runBetMedia(sql, share(15_000))).catch(failed("bet media")));
    // The strategy view's forward tests (registered 2026-12-06): quotes and trade tapes, at most every ten minutes. Runs
    // last, with what time is left, so it never squeezes the list refresh, grading or the outside marks.
    const strategy = left() < 10_000 ? "strategy skipped: out of time" : await part(trail, "strategy", () => import("@/lib/bets-strategy.server").then((m) => m.collectStrategy(sql, share(25_000))).catch(failed("strategy")));
    await aged;
    // algo35 (register 2027-01-01-algo35-lost-half-hours): last of all, the pages a lost half hour left unread. Off until switched on: nothing is asked.
    const caught = await part(trail, "catch-up", () => import("./algo35/live.server.ts").then((m) => m.catchUp(sql, refreshed, left())).catch(failed("catch-up")));
    const note = `${refreshed} · ${fieldsKept} · ${listKept} · ${valueKept} · ${graded} · ${watched} · ${outside} · ${models} · ${picks} · ${media} · ${strategy}${caught ? ` · ${caught}` : ""}`;
    // The last five notes are kept so the health picture can show what the bets step last said, and when.
    try {
      const [kept] = await sql<{ value: unknown }>`select value from kv where key = 'bets-notes'`;
      const before = kept ? (typeof kept.value === "string" ? JSON.parse(kept.value) : kept.value) : [];
      // audit19: with each part's seconds, slowest first (jobs/bets-parts.ts), so a slow part shows before it hangs a run.
      const next = [{ at: new Date().toISOString(), ok: true, note, parts: partSeconds(trail) }, ...(Array.isArray(before) ? before : [])].slice(0, 5);
      await sql`insert into kv (key, value, at) values ('bets-notes', ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    } catch {
      // Keeping the note is a convenience; the run itself has finished.
    }
    return { ok: true, note };
  } catch (error) {
    return { ok: false, note: `bets failed: ${error instanceof Error ? error.message : "unknown"}` };
  }
}

/** Totals of the price store, kept in kv so the Record page never counts the whole table (audit L17, retention.ts). */
async function storeStats(sql: Sql): Promise<string> {
  const [fresh] = await sql<{ n: number }>`select count(*)::int as n from kv where key = 'store-stats' and at > now() - interval '1 hour'`;
  if (Number(fresh?.n)) return "store stats up to date";
  const [prices] = await sql<{ points: number; markets: number; first: string | null; last: string | null }>`select count(*)::int as points, count(distinct symbol)::int as markets, to_char(min(at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as first, to_char(max(at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as last from price_points`;
  await sql`insert into kv (key, value, at) values ('store-stats', ${JSON.stringify({ prices: prices ?? null })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `store stats ${Number(prices?.points ?? 0)} prices`;
}

export type CollectorOptions = { forceEntries?: boolean; forceScan?: boolean; forcePlays?: boolean };
export type CollectorStep = (until: number) => Promise<string>;

/**
 * Every collector step by name, and the idle checks of the heavy ones (collector-budget.ts). One table for the single
 * collector (runCollector) and the five lanes (jobs/run-lane.server.ts, backend plan phase 1): a step's code, inputs and
 * rules are the same whichever runs it. The order of the keys is the collector's own order.
 */
export function collectorSteps(sql: Sql, options: CollectorOptions = {}): { steps: Record<string, CollectorStep>; idle: Record<string, () => Promise<string | null>> } {
  const steps: Record<string, CollectorStep> = {
    prices: () => collectPrices(sql),
    btc: () => collectBtc(sql),
    nfl: () => collectNfl(sql),
    entries: () => collectEntries(sql, options.forceEntries === true),
    // kpm194: the time its fewer requests save is handed back inside the step (nothing while that switch is off).
    crowd: async () => (await import("./kpm194/asks.server.ts")).inStep(() => collectCrowd(sql)),
    "grade crowd": (until) => gradeCrowd(sql, until),
    "grade exams": async () => (await import("@/lib/exam-ledger.server")).settleExams(Date.now()),
    "settle weather forward": () => import("@/lib/weather-forward.server").then((m) => m.settleWeatherForward()),
    "grade props book": async () => (await import("@/lib/props-book-line.server")).gradePropsBookLine(sql),
    "grade btc": () => gradeBtc(sql),
    "grade nfl": () => gradeNfl(sql),
    "grade entries": () => gradeEntries(sql),
    // Registered forward tests, each written before its outcome exists. Every one catches its own failures.
    exams: async () => (await import("@/lib/exam-ledger.server")).collectExams(Date.now()),
    "weather forward": () => import("@/lib/weather-forward.server").then((m) => m.collectWeatherForward()),
    // bp4: the settlement-day Weather record (register 2026-12-26-bp4-weather-settlement-day-forward): store only.
    "weather settlement day": () => collectSettlementDay(sql),
    // algo9: our Weather chance on the morning of the day (register 2026-12-28-algo9-weather-morning-forward): store only.
    "weather morning": async () => (await import("@/lib/algo9/morning.server")).collectWeatherMorning(sql),
    // src7: the more-stations Weather record (register 2026-12-27-src7-weather-more-stations-nbm-forward): off until its dry read.
    "weather more": async () => (await import("@/lib/src7/write.server")).collectWeatherMore(sql),
    "props book": async () => (await import("@/lib/props-book-line.server")).collectPropsBookLine(sql),
    "nfl desk": async () => (await import("@/lib/nfl-data.server")).collectNflDesk(sql),
    // Other sports tab (2026-12-07): the NHL week and forward record 2026-12-07-sports-exchange-favourites-forward. One
    // capped request at most every 30 minutes (kept feed), the rest from the site's own bets table; never throws.
    "sports slate": async () => (await import("@/lib/sports-slate.server")).collectSportsSlate(sql),
    // DFS salaries (2026-12-07): Daily Fantasy Fuel's eight projections pages, each at most every 2 hours; a refusal or a
    // bot check stops the host for good. Grading of forward test 2026-12-07-dfs-projection-vs-salary-forward after the
    // games (nflverse, api-web.nhle.com). Both never throw.
    dfs: async (until) => (await import("@/lib/dfs.server")).collectDfs({ sql, budgetMs: Math.max(0, Math.min(25_000, until - Date.now() - 2_000)) }),
    "grade dfs": async (until) => (await import("@/lib/dfs.server")).gradeDfs({ sql, budgetMs: Math.max(0, Math.min(20_000, until - Date.now() - 2_000)) }),
    "props gate": async () => {
      // The freezer lists settled events on the exchange, so it takes one turn every six hours, not one a pass.
      const turn = await sql.query(`insert into kv (key, value, at) values ('props-gate-turn', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - interval '6 hours' returning key`);
      return turn.length ? (await import("@/lib/props-gate.server")).collectPropsGate(sql) : "props gate waits its turn";
    },
    // Forward record 2026-12-07-props-usage-matchup-forward: at most once an hour (its own kv turn), no outside request of its own.
    // The props page's nflverse share: stored by the collector (longer read budget than a page load) when it is missing.
    "nflverse props": async () => {
      const m = await import("@/lib/nflverse-usage.server");
      const have = await m.readPropsUsage(sql);
      if (have.usage) return `nflverse props stored (week ${have.week ?? "–"})`;
      const v = await m.loadNflverseUsage(Date.now(), { sql, refresh: true, budgetMs: 25_000 });
      const after = await m.readPropsUsage(sql);
      if (after.usage) return `nflverse props stored now (week ${after.week ?? "–"})`;
      // No request was made this run: the last read failed under half an hour ago and the loader keeps its retry gap.
      // That is a step held back, not a failed read, so the note says "skipped" (degraded), not "could not" (failed).
      if (/a little while ago/.test(v.note ?? "")) return "nflverse props skipped: its last try came under half an hour ago without a read, so this run asked nothing (asked again after the retry gap)";
      const [row] = await sql<{ value: unknown }>`select value from kv where key = 'nflverse-usage'`;
      const err = row && typeof row.value === "object" && row.value ? (row.value as { lastError?: string }).lastError : undefined;
      return `nflverse props not stored: ${v.note ?? "no props share in the read"}${err ? ` (${err})` : ""}`;
    },
    "props agree": async () => (await import("@/lib/props-agree.server")).collectPropsAgree(sql),
    // NFL role news (2026-12-07, nfl-role-news.server.ts): CBS Sports' fantasy news sitemap at most every 30 minutes, at most
    // 4 of its item pages a run (role claims only, to read who said it), and at most 2 Google News searches a run through
    // bet-media's reader; a refusal pauses the host for good. Writes the forward record 2026-12-07-nfl-role-news-forward.
    "nfl role news": async (until) => (await import("@/lib/nfl-role-news.server")).collectRoleNews(sql, { budgetMs: Math.max(0, Math.min(30_000, until - Date.now() - 3_000)) }),
    "grade nfl role news": async () => (await import("@/lib/nfl-role-news.server")).gradeRoleNews(sql),
    // NFL injury news and who gains (2026-12-08, nfl-injury.server.ts): at most once every 55 minutes (its own kv turn).
    // The injury report comes from the NFL desk's stored read and the usage table from the player-usage loader; of its
    // own it reads nflverse's weekly roster file (reserve list) at most every 20 hours and last season's two usage
    // files once, through politeFetch, sharing github.com's day pause. Writes forward record
    // 2026-12-08-nfl-injury-benefit-forward (estimates kind nfl-injury-benefit) for games 1 hour to 7 days away.
    "nfl injury": async (until) => (await import("@/lib/nfl-injury.server")).collectNflInjury(sql, { until }),
    "grade nfl injury": async () => (await import("@/lib/nfl-injury.server")).gradeNflInjury(sql),
    "grade props agree": async () => (await import("@/lib/props-agree.server")).gradePropsAgree(sql),
    scan: (until) => collectScreen(sql, options.forceScan === true, until),
    // Every US listing (symbol-master.server.ts): Nasdaq Trader's two symbol files once a day into kv, on the halts
    // reader's host and refusal record.
    listings: async () => (await import("@/lib/symbol-master.server")).collectListings(sql),
    // The wider scan: every other listed common stock and ADR, measured with the same rules after the main scan is
    // stored, a slice a run (one kv row; browsing only, nothing scored reads it).
    "scan wide": async (until) => {
      const now = new Date();
      const { universe } = await import("@/lib/universe-data");
      const day = sessionDay(now);
      const open = isMarketOpen(now.getTime());
      const settled = afterClose(now);
      // The main scan's count is only read when the pass could run.
      const [have] = !open && settled ? await sql<{ n: number }>`select count(*)::int as n from screen_days where day = ${day}::date` : [];
      return (await import("@/lib/symbol-master.server")).collectWideScan(sql, until, {
        day,
        open,
        afterClose: settled,
        mainDone: scanDone(Number(have?.n ?? 0), universe.markets.length),
        mainSymbols: new Set(universe.markets.map((m) => m.s.toUpperCase())),
        // The $100M list's stocks first, so the day's listing (day-listing.server.ts) is whole for the site's lists early in the pass.
        first: !open && settled ? new Set((await import("@/lib/cheap-universe-data")).cheapUniverse.markets.map((m) => m.s.toUpperCase())) : undefined,
      });
    },
    premarket: async () => (await import("@/lib/premarket.server")).collectPremarket(sql),
    // After hours, overnight and pre-market (after-hours.server.ts): reads only from the close to 20:00 and 04:00 to the
    // open (and once after 20:00 for the evening snapshot); writes the snapshots of 2026-12-07-after-hours-forward.
    "after hours": async (until) => (await import("@/lib/after-hours.server")).collectAfterHours(sql, { budgetMs: Math.max(0, Math.min(30_000, until - Date.now() - 12_000)) }),
    "grade after hours": async (until) => (await import("@/lib/after-hours.server")).gradeAfterHours(sql, { budgetMs: Math.max(0, Math.min(15_000, until - Date.now())) }),
    halts: async () => (await import("@/lib/halts.server")).collectHalts(sql),
    // Crypto developer activity (crypto-dev.server.ts, crypto round 2, 2026-12-07): the site's one GitHub reader for crypto,
    // a few repositories a run within its own hourly cap, npm downloads weekly, and forward record 2026-12-07-crypto-dev-forward.
    "crypto dev": async (until) => (await import("@/lib/crypto-dev.server")).collectCryptoDev(sql, { budgetMs: Math.max(0, Math.min(15_000, until - Date.now() - 3_000)) }),
    // The news pipeline (news-pipeline.server.ts, media round 2, 2026-12-07): 17 free press-release, regulator, markets and
    // crypto feeds, each at its own interval, one read per host a run, a refused host paused until a person clears it.
    "news sources": async (until) => (await import("@/lib/news-pipeline.server")).collectNewsSources(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now() - 3_000)) }),
    // Forward record 2026-12-07-news-press-events-forward: written after each close from the store, graded from screen_days.
    "news events record": async () => (await import("@/lib/news-pipeline.server")).collectNewsEventsRecord(sql),
    "grade news events": async () => (await import("@/lib/news-pipeline.server")).gradeNewsEventsRecord(sql),
    // Commodities supply-shock watch (supply-shock.server.ts, 2026-12-07): the news pipeline's stored items and at most
    // three Google News searches a run through bet-media's reader (each topic every 6 hours, paused for good on a
    // refusal), plus the forward record 2026-12-07-commodity-shock-headlines-forward; graded from the kept closes only.
    "supply shock": async (until) => (await import("@/lib/supply-shock.server")).collectSupplyShock(sql, { budgetMs: Math.max(0, Math.min(30_000, until - Date.now() - 3_000)) }),
    "grade supply shock": async () => (await import("@/lib/supply-shock.server")).gradeSupplyShock(sql),
    // The kept-copy feeds below ask their hosts only when stale, so most runs pass them in no time. They used to run
    // last and were squeezed out of time at the end of long runs (debug 2026-12-07); the steps that read as much as
    // the time left allows and carry the rest over (growth any, analyst-insider, options flow) now come after them.
    // The Economy tab's "Fed and money markets" (fed-money.server.ts): New York Fed rates, repo and SOMA every 6 hours,
    // the Board's H.4.1 and H.8 every 12, into kv only; each host's existing pause record is honoured and shared.
    "fed money": async (until) => (await import("@/lib/fed-money.server")).collectFedMoney({ sql, budgetMs: Math.max(0, Math.min(25_000, until - Date.now() - 5_000)) }),
    // The What works tab's factor returns: the Ken French library's four factor files, at most once a day.
    "french factors": async (until) => (await import("@/lib/fed-money.server")).collectFrenchFactors({ sql, budgetMs: Math.max(0, Math.min(30_000, until - Date.now() - 5_000)) }),
    // Global macro (global-macro.server.ts, 2026-12-07): OECD leading indicators, IMF PortWatch chokepoints and JODI oil;
    // each asks its host only when its kept copy is stale (OECD and JODI daily at most, PortWatch every 12 hours).
    "global macro": async (until) => (await import("@/lib/global-macro.server")).collectGlobalMacro({ sql, budgetMs: Math.max(0, Math.min(30_000, until - Date.now() - 2_000)) }),
    // Model sources (sec-history.server.ts, 2026-12-07): World Bank and Our World in Data yearly figures at most once a
    // week; SEC companyfacts for 8 Under $10 companies a run and their 5-year closes, for the registered history test
    // of four Drivers readings (2026-12-07-sec-fundamentals-history), judged once when 1,000 companies are covered.
    "model sources": async () => (await import("@/lib/sec-history.server")).collectModelSources(sql),
    "sec history facts": async (until) => (await import("@/lib/sec-history.server")).collectSecHistoryFacts(sql, { budgetMs: Math.max(0, Math.min(8_000, until - Date.now() - 3_000)) }),
    "sec history prices": async (until) => (await import("@/lib/sec-history.server")).collectSecHistoryPrices(sql, { budgetMs: Math.max(0, Math.min(10_000, until - Date.now() - 3_000)) }),
    "score sec history": async () => (await import("@/lib/sec-history.server")).scoreSecHistoryStep(sql),
    cheap: async () => (await import("@/lib/cheap-forward.server")).collectCheap(sql, { force: options.forceScan === true }),
    "grade cheap": async () => (await import("@/lib/cheap-forward.server")).gradeCheap(sql),
    "exploder forward": async () => (await import("@/lib/exploder-forward.server")).collectExploderForward(sql),
    "grade exploder forward": async () => (await import("@/lib/exploder-forward.server")).gradeExploderForward(sql),
    "breakout forward": async (until) => (await import("@/lib/breakout-forward.server")).collectBreakoutForward(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now())) }),
    // tabs11 (owner 2026-12-20): the Signal reading for the 34 world stock indexes (neither the scan nor the breakout
    // list holds them), from Yahoo's daily chart through the breakout reader, honouring its refusal pause; each index
    // once a session, at most 12 a run; each run stores and reports its cost (requests, bytes, seconds).
    "signals world": async (until) => (await import("@/lib/signals/world-indexes.server")).collectSignalWorld(sql, { budgetMs: Math.max(0, Math.min(15_000, until - Date.now() - 2_000)) }),
    // sig23 (2026-12-29): one row a market a day of what the coin, commodity and currency pages read, before the first
    // price a reader could have had (register 2026-12-29-sig23-*-page-reading-record: described, no verdict). Off until
    // mode=sig23-on. At most 30 Yahoo daily charts a run through the breakout reader, its refusal pause honoured.
    "readings record": async (until) => (await import("@/lib/sig23/record.server")).collectReadings(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now() - 2_000)) }),
    "explosive direction record": async () => (await import("@/lib/explosive-direction-forward.server")).collectDirectionRecord(sql),
    "grade explosive direction": async () => (await import("@/lib/explosive-direction-forward.server")).gradeDirectionRecord(sql),
    // The Politicians' trades score's forward record (register 2026-12-12-congress-lean-forward; backlog 2026-12-14):
    // the week's two lists once a week, then entries and the 21/63/126-session exits from the stored closes. Store only.
    "congress lean record": async () => (await import("@/lib/congress-lean-forward.server")).collectLeanRecord(sql),
    "grade congress lean": async () => (await import("@/lib/congress-lean-forward.server")).gradeLeanRecord(sql),
    // The roll-clean twin of the record above (roll-clean-direction.server.ts, 2026-12-14-m6-commodity-direction-roll-clean-forward):
    // the board's own change for each contract, contract rolls marked and never events; the original record is untouched.
    "roll-clean direction record": async () => (await import("@/lib/roll-clean-direction.server")).collectRollCleanRecord(sql),
    "grade roll-clean direction": async () => (await import("@/lib/roll-clean-direction.server")).gradeRollCleanRecord(sql),
    "explosive forward": async (until) => (await import("@/lib/explosive-forward.server")).collectExplosiveForward(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now())) }),
    "cheap growth": async () => (await import("@/lib/cheap-growth.server")).collectCheapGrowth(sql),
    // Splits on the stored closes (price-adjustments.server.ts, feeds round 4): suspect jumps in screen_days checked
    // against Yahoo's split events, at most 8 stocks a run; rows go to price_adjustments, screen_days is never rewritten.
    "price adjustments": async (until) => (await import("@/lib/price-adjustments.server")).collectPriceAdjustments(sql, { budgetMs: Math.max(0, Math.min(10_000, until - Date.now() - 3_000)) }),
    // Company figures from SEC filings (sec-figures.server.ts, feeds round 4): the route that replaces the Nasdaq
    // company pages since that host refused the site. data.sec.gov through the one existing companyfacts reader.
    "sec figures": async (until) => (await import("@/lib/sec-figures.server")).collectSecFigures(sql, { budgetMs: Math.max(0, Math.min(30_000, until - Date.now() - 3_000)) }), // 30 s only while a backlog waits (sec-figures.ts passPlan); 20 s otherwise
    // The Dividends tab's store (dividends.server.ts, 2026-12-12): one Yahoo monthly chart with dividend events per
    // listing, at most 16 a pass and 12 seconds, through politeFetch; summaries are re-worked from the store when the
    // "sec figures" step above has read a company again, and the page's table is rebuilt. No registered record reads it.
    "dividends": async (until) => (await import("@/lib/dividends.server")).collectDividends(sql, { budgetMs: Math.max(0, Math.min(12_000, until - Date.now() - 3_000)) }),
    "growth any": async (until) => (await import("@/lib/growth-any.server")).collectGrowthAny(sql, { budgetMs: Math.max(0, Math.min(30_000, until - Date.now())) }),
    "explosive board": async (until) => (await import("@/lib/explosive-board.server")).collectExplosiveBoard(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now())) }),
    "grade explosive board": async (until) => (await import("@/lib/explosive-board.server")).gradeExplosiveBoard(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now())) }),
    // The short squeeze watch (squeeze.server.ts): built from the store only (no host), after the board; writes the
    // forward record 2026-12-07-squeeze-watch-forward once per session and the two squeeze alert kinds.
    // Squeeze-v2 context feeds (squeeze-evidence.server.ts): NYSE threshold lists (www.nyse.com, one day a run, hourly),
    // the Nasdaq list copied from the Under $10 sweep's own reader, and 20 sessions of FINRA short-sale volume (one file
    // a run). Read before the watch so its v2 lines use them; context only, never in a score.
    "squeeze evidence": async (until) => (await import("@/lib/squeeze-evidence.server")).collectSqueezeEvidence(sql, { budgetMs: Math.max(0, Math.min(12_000, until - Date.now() - 5_000)) }),
    "squeeze watch": async () => (await import("@/lib/squeeze.server")).collectSqueezeWatch(sql),
    "grade squeeze watch": async (until) => (await import("@/lib/squeeze.server")).gradeSqueezeWatch(sql, { budgetMs: Math.max(0, Math.min(15_000, until - Date.now())) }),
    // catalysts4 "most likely to explode next" (catalyst-explode.server.ts): built from the stores only (no host). Writes the
    // forward record 2026-12-13-catalysts4-explode-next-forward once per session after 16:30 New York; graded from
    // closes_daily the session after each report.
    "catalyst explode forward": async () => (await import("@/lib/catalyst-explode.server")).recordExplodeForward(sql),
    "grade catalyst explode": async () => (await import("@/lib/catalyst-explode.server")).gradeExplodeForward(sql),
    // catalysts5 (catalysts5/calendar.server.ts): the Catalysts tab's Upcoming view, built from the stores only (no host)
    // every 3 hours into kv "catalysts5-calendar"; its forward record 2026-12-14-catalysts5-calendar-forward, written once
    // per session after 16:30 New York and graded from closes_daily the session after each event.
    // catalysts6 (catalysts6/ipos.server.ts; migration 0150): IPOs and lock-ups from the SEC's daily form index and each
    // new filer's own filing list, through the one SEC helper, 250 ms apart; stops on the shared SEC pause. Before the
    // calendar view so its lock-up and "may price" rows are current.
    "catalysts6 ipos": async (until) => (await import("@/lib/catalysts6/ipos.server")).runIpos(sql, Math.min(until, Date.now() + 25_000)),
    "catalysts5 calendar": async () => (await import("@/lib/catalysts5/calendar.server")).collectCalendarView(sql),
    "catalysts5 forward": async () => (await import("@/lib/catalysts5/calendar.server")).recordCalendarForward(sql),
    "grade catalysts5 forward": async () => (await import("@/lib/catalysts5/calendar.server")).gradeCalendarForward(sql),
    // Squeeze-v2's forward record (2026-12-07-squeeze-v2-forward), written by "squeeze watch" from 2026-12-08; graded
    // 20 sessions later through the same Yahoo spark reader.
    "grade squeeze v2": async (until) => (await import("@/lib/squeeze.server")).gradeSqueezeV2(sql, { budgetMs: Math.max(0, Math.min(10_000, until - Date.now())) }),
    // The Swing setups tab (swing.server.ts, 2026-12-08; register 2026-12-08-swing-setups-forward): after the scan, the
    // stored closes pick the stocks a family's close-only rule triggers; only those get a 3-month Yahoo chart (politeFetch,
    // at most 120 a run, the rest carried over), and the session's list and forward record are written. Graded from the
    // store only (screen_days and the kept SPY closes) after each record's longest window.
    "swing setups": async (until) => (await import("@/lib/swing.server")).collectSwing(sql, { budgetMs: Math.max(0, Math.min(30_000, until - Date.now() - 5_000)) }),
    "grade swing setups": async () => (await import("@/lib/swing.server")).gradeSwing(sql),
    // Swing round 2 (swing2.server.ts, 2026-12-08; register 2026-12-08-sw2-ensemble-forward): once the five-family step
    // has finished the session, the frozen close-only baseline ranks every scanned stock from the store; the 60 highest
    // and 15 context symbols get one 6-month Yahoo chart each, inside what is left of the SAME 120-chart cap that step
    // uses in this run. The frozen ensemble ranks the stocks read; the top 20 are written before any later close exists.
    "swing candidates": async (until) => (await import("@/lib/swing2.server")).collectSwing2(sql, { budgetMs: Math.max(0, Math.min(25_000, until - Date.now() - 5_000)) }),
    "grade swing candidates": async () => (await import("@/lib/swing2.server")).gradeSwing2(sql),
    // The Swing tab's "Tightest Bollinger bands" list (bb-squeeze.server.ts, bbsqueeze 2026-12-14): from the store only
    // (the stored closes the ranking reads, marketstack_eod volumes where stored), once per stored session. Descriptive.
    "bb squeeze": async () => (await import("@/lib/bb-squeeze.server")).collectBbSqueeze(sql),
    // The closes-only big-move version's forward record (register 2026-12-14-explosive-closes-only; explosive-closes.server.ts):
    // every scanned stock's chance from the stored closes, once per stored session, graded from the same closes. Store only.
    "explosive closes": async () => (await import("@/lib/explosive-closes.server")).collectExplosiveCloses(sql),
    // signals1 (2026-12-14): every scanned stock's Signal reading (the Today strip, the list columns) and the forward
    // record of 2026-12-14-signals1-indicator-rule-forward, from the store only, once per stored session. Not a grader.
    // buys9: each $1B+ stock's shown BUY word is settled just before the view that carries its new reading is stored
    // (buys6/shown.server.ts, one kv value, display only), instead of waiting for the next Screener call.
    "signals today": async () => {
      let shown = "";
      const note = await (await import("@/lib/signals/today.server")).collectSignalsToday(sql, { beforeView: async (view) => { shown = await (await import("@/lib/buys6/shown.server")).writeStrictDay(sql, view.day, Date.now(), view); } });
      return note + shown;
    },
    // The Undervalued tab (value1, 2026-12-14; src/lib/value/view.server.ts): the whole list from the store (SEC copies,
    // the Dividends reader's month bars, stored closes and context tables), after the Signal card's step (its reading is the score's tilt), at most once a session and every six hours,
    // and the monthly forward record of 2026-12-14-value1-value-score-forward. No host is asked. Not a grader.
    "value view": async () => (await import("@/lib/value/view.server")).collectValueView(sql),
    // Squeeze-v3's forward record (2026-12-08-squeeze-v3-forward), written by "squeeze watch" from 2026-12-09 once its
    // history file is scored; graded 10 sessions later (up 25% / down 25% / which first) through the same Yahoo reader.
    "grade squeeze v3": async (until) => (await import("@/lib/squeeze.server")).gradeSqueezeV3(sql, { budgetMs: Math.max(0, Math.min(10_000, until - Date.now())) }),
    // Explosive round 4 (explosive4.server.ts, 2026-12-08): the "Most likely to move big" lists, from the store only
    // (the board's charts, the breakout collector's coin and futures bars, FINRA, catalysts, option chains, DVOL);
    // writes the forward record 2026-12-08-explosive4-forward once per group and session; graded 10 sessions/bars
    // later through the board's Yahoo spark reader, one record a run.
    explosive4: async () => (await import("@/lib/explosive4.server")).collectExplosive4(sql),
    // u10explode stage A (explosive-today.server.ts, 2026-12-12): "Today's 10" on the Explosive tab, from the store only
    // (explosive4's view, the board's bar readings, the Under $10 context store, stored closes); writes the forward record
    // 2026-12-12-explosive-top10-forward once per finished session from 2026-12-14 and grades it from explosive4's own labels.
    "explosive today": async () => (await import("@/lib/explosive-today.server")).collectExplosiveToday(sql),
    // u10explode stage B (under10-setup.server.ts, 2026-12-13): the wide Under $10 list's six setup parts and risk facts,
    // from the store only (the wide view, stored closes, the squeeze watch, the catalyst index, the Under $10 context store);
    // writes the forward record 2026-12-13-under10-setup-forward once per session from 2026-12-14 and grades it at 20 and 60 sessions.
    "under10 setup": async () => (await import("@/lib/under10-setup.server")).collectUnder10Setup(sql),
    "grade explosive4": async (until) => (await import("@/lib/explosive4.server")).gradeExplosive4(sql, { budgetMs: Math.max(0, Math.min(12_000, until - Date.now() - 2_000)) }),
    // The drivers ensemble's forward record (drivers.server.ts, register 2026-12-07-drivers-ensemble-forward): from the
    // store only, after the board; graded 5 sessions later through the Explosive board's Yahoo spark reader.
    "drivers record": async () => (await import("@/lib/drivers.server")).collectDriversRecord(sql),
    // The drivers panel's page copies (speed round 2026-12-07): both lists' views stored packed in kv so a page view is
    // one read; rebuilt when older than twenty minutes, from the store only.
    "drivers views": async () => (await import("@/lib/drivers.server")).collectDriversViews(sql),
    "grade drivers record": async (until) => (await import("@/lib/drivers.server")).gradeDriversRecord(sql, { budgetMs: Math.max(0, Math.min(15_000, until - Date.now())) }),
    // Every leaning Drivers reading, written after each close and graded 20 sessions later (register
    // 2026-12-07-drivers-readings-forward); from the store only, closes through the Explosive board's spark reader.
    "drivers readings record": async () => (await import("@/lib/drivers-readings.server")).collectReadingsRecord(sql),
    "grade drivers readings": async (until) => (await import("@/lib/drivers-readings.server")).gradeReadingsRecord(sql, { budgetMs: Math.max(0, Math.min(10_000, until - Date.now())) }),
    "grade cheap growth": async () => (await import("@/lib/cheap-growth.server")).gradeCheapGrowth(sql),
    "cheap context": async (until) => (await import("@/lib/cheap-context.server")).collectCheapContext(sql, until),
    "analyst insider": async () => (await import("@/lib/analyst-insider.server")).collectAnalystInsider(sql),
    // Politicians' trades (congress-trades.server.ts, 2026-12-07): the House Clerk's index once a day, at most 6 new
    // report PDFs a run (each read once, newest first), members and seats from congress-legislators once a day, and
    // the prices each trade needs once (Yahoo spark). House only; the Senate waits for the owner's OK on its terms.
    "congress trades": async (until) => (await import("@/lib/congress-trades.server")).collectCongressTrades(sql, { budgetMs: Math.max(0, Math.min(25_000, until - Date.now() - 3_000)) }),
    // Upcoming catalysts (api.nasdaq.com one stock at a time, after the other Nasdaq readers; agency calendars once a day).
    catalysts: async (until) => (await import("@/lib/catalysts.server")).collectCatalysts(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now())) }),
    // Data-quality cross-checks, once a day (data-quality.server.ts): two sources per number, split adjustment, stale financials.
    "data quality": async () => (await import("@/lib/data-quality.server")).collectDataQuality(sql),
    // Free-source sweep 3 (sweep3.server.ts): FDIC bank failures and industry totals, every 12 hours, api.fdic.gov.
    "sweep 3": async () => (await import("@/lib/sweep3.server")).collectSweep3({ sql }),
    "catalyst forward": async () => (await import("@/lib/catalyst-window.server")).collectCatalystWindow(sql),
    "grade catalyst forward": async () => (await import("@/lib/catalyst-window.server")).gradeCatalystWindow(sql),
    // Catalyst size (catalyst-size.server.ts): each upcoming report's expected size from the store only, once per closed
    // session, and the forward record 2026-12-07-catalyst-size-forward (written before each report, graded after it).
    "catalyst size": async () => (await import("@/lib/catalyst-size.server")).collectCatalystSize(sql),
    "grade catalyst size": async () => (await import("@/lib/catalyst-size.server")).gradeCatalystSize(sql),
    options: async () => (await import("@/lib/options-activity.server")).collectOptions(sql),
    "grade options": async () => (await import("@/lib/options-activity.server")).gradeOptions(sql),
    // Contract-level chains and the big and unusual calls (options-flow.server.ts): api.nasdaq.com, paced 1.1 s, at most
    // 25 s and 40 chains a pass; the forward test 2026-12-07-big-calls-forward is written by the same step.
    "options flow": async (until) => (await import("@/lib/options-flow.server")).collectOptionsFlow(sql, { budgetMs: Math.max(0, Math.min(25_000, until - Date.now())) }),
    "grade options flow": async () => (await import("@/lib/options-flow.server")).gradeOptionsFlow(sql),
    // Options round 2 (options-unusual.server.ts, 2026-12-07): the options flow step above also reads hot-name snapshots
    // and the coverage rotation and stores each stock's options card and unusual prints; this grades the round's five
    // forward records (one session of card rows and one cluster list a pass) through Yahoo's spark feed.
    "grade options cards": async (until) => (await import("@/lib/options-unusual.server")).gradeOptionsCards(sql, { budgetMs: Math.max(0, Math.min(15_000, until - Date.now())) }),
    sentiment: async (until) => (await import("@/lib/sentiment.server")).collectSentiment(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now())) }),
    "grade sentiment": async () => (await import("@/lib/sentiment.server")).gradeSentiment(sql),
    // Tone v2 and attention acceleration forward records (sentiment-v2.server.ts, store only), and the market-wide
    // sentiment gauges (sentiment-gauges.server.ts: put/call from stored OCC days, the gauge feeds when stale, a daily snapshot).
    "sentiment v2": async () => (await import("@/lib/sentiment-v2.server")).collectSentimentV2(sql),
    "grade sentiment v2": async () => (await import("@/lib/sentiment-v2.server")).gradeSentimentV2(sql),
    // What people are saying (sentiment3-day.server.ts, store only): one record a session for the Sentiment boards,
    // the Today summary and five forward tests; written after the close and before the next open, graded at 20 sessions.
    "sentiment3 day": async (until) => (await import("@/lib/sentiment3-day.server")).collectSentiment3Day(sql, { budgetMs: Math.max(0, Math.min(40_000, until - Date.now())) }),
    "grade sentiment3": async () => (await import("@/lib/sentiment3-day.server")).gradeSentiment3Day(sql),
    // sentiment4 (events.server.ts, store only): the forward event study's events once a session, their grading at 20
    // sessions, and the monthly IC re-check of sentiment3's graded records (register 2026-12-14-sentiment4-*).
    "sentiment4 events": async () => (await import("@/lib/sentiment4/events.server")).collectSentiment4Events(sql),
    "grade sentiment4": async () => (await import("@/lib/sentiment4/events.server")).gradeSentiment4(sql),
    "sentiment gauges": async (until) => (await import("@/lib/sentiment-gauges.server")).collectSentimentGauges(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now())) }),
    "short interest": async () => (await import("@/lib/short-interest.server")).collectShortInterest(sql),
    // Commodities tab feeds (kv only; each asks its host only when its kept copy is stale).
    commodities: async (until) => (await import("@/lib/commodities.server")).collectCommodities(sql, { budgetMs: Math.max(0, Math.min(30_000, until - Date.now())) }),
    // Potential shortages (shortages.server.ts, 2026-12-12): three more EIA weekly pages when stale (days of supply), the
    // curve log, level changes and the forward record 2026-12-12-shortage-tightness-forward; everything else is kept copies.
    shortages: async (until) => (await import("@/lib/shortages.server")).collectShortages(sql, { budgetMs: Math.max(0, Math.min(25_000, until - Date.now() - 2_000)) }),
    // Strategic materials tab (strategic.server.ts, 2026-12-07): once a day, one Yahoo spark read for the listed tickers' first-action
    // closes and three USAspending searches for awards to the listed recipients since the hand-checked list's date (kv only).
    "strategic materials": async (until) => (await import("@/lib/strategic.server")).collectStrategic(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now() - 2_000)) }),
    // GovInfo (govinfo.server.ts, 2026-12-07): new Federal Register issues, public laws and enrolled bills, at most every 2 hours on weekdays (kv only).
    govinfo: async (until) => (await import("@/lib/govinfo.server")).collectGovInfo({ budgetMs: Math.max(0, Math.min(25_000, until - Date.now() - 2_000)) }),
    // Futures and Currencies tab feeds (kv only): CFTC TFF, contract months, the Treasury curve and five policy rates.
    "macro markets": async (until) => (await import("@/lib/macro-markets.server")).collectMacroMarkets(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now())) }),
    spikes: () => collectSpikes(sql),
    plays: () => collectPlays(sql, options.forcePlays === true),
    "model portfolio": async () => (await import("@/lib/model-portfolio.server")).stepModelPortfolio(sql),
    "grade model portfolio": async () => (await import("@/lib/model-portfolio.server")).gradeModelPortfolio(sql),
    // sig5: the month-end reads keep to the run's deadline (picks-budget.ts); before, 20 s whatever was left.
    picks: async (until) => (await import("@/lib/picks.server")).stepPicks(sql, new Date(), { budgetMs: (await import("@/lib/sig5/picks-budget")).picksBudget(until, Date.now()) }),
    "grade picks": async () => (await import("@/lib/picks.server")).gradePicks(sql),
    "grade earnings beat": async () => (await import("@/lib/earnings-outlook.server")).gradeEarningsBeat(sql),
    "grade plays": (until) => gradePlays(sql, until),
    challenge: () => runChallenge(sql),
    // Today's board, alert events and forward scoreboard, from the stores above; at most every 20 minutes (board.server.ts).
    board: async (until) => (await import("@/lib/board.server")).collectBoard(sql, { budgetMs: Math.max(0, Math.min(15_000, until - Date.now())) }),
    // Buying windows (buying-windows.server.ts, 2026-12-07): windows from the board's passed signals, re-worked when the board
    // changes or a session closes; writes and grades register 2026-12-07-buying-windows-forward. Yahoo spark only, shared refusal records.
    "buying windows": async (until) => (await import("@/lib/buying-windows.server")).collectBuyingWindows(sql, { budgetMs: Math.max(0, Math.min(15_000, until - Date.now() - 2_000)) }),
    // Coin order flow (coin-desk.server.ts): one hourly summary per top coin (OKX taker volume, Coinbase book and
    // candles), written once between :02 and :55 after the hour for register 2026-12-07-crypto-orderflow-forward.
    "coin flow hour": async (until) => (await import("@/lib/coin-desk.server")).collectCoinFlowHour(sql, { budgetMs: Math.max(0, Math.min(25_000, until - Date.now())) }),
    "grade coin flow": async (until) => (await import("@/lib/coin-desk.server")).gradeCoinFlow(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now())) }),
    // The ten crypto drivers (crypto-drivers.server.ts): one snapshot per coin and UTC day, written between 00:05 and
    // 12:00 UTC over as many passes as the budget needs (register 2026-12-07-crypto-drivers-forward), plus the strip.
    "coin drivers day": async (until) => (await import("@/lib/crypto-drivers.server")).collectCoinDriversDay(sql, { budgetMs: Math.max(0, Math.min(25_000, until - Date.now())) }),
    // tabs9 (2026-12-20): the Signal reading (BUY / NOT A BUY, signals1's rule) for every board coin the breakout
    // collector does not read, from the daily closes its page's chart reads (Coinbase's kept feed, Kraken, the further
    // exchanges' shared reader), each coin once per UTC day, at most 30 a run; a coin the rule cannot read gets its reason.
    "signals coins": async (until) => (await import("@/lib/signals/coins.server")).collectSignalCoins(sql, { budgetMs: Math.max(0, Math.min(20_000, until - Date.now() - 2_000)) }),
    "grade coin drivers": async (until) => (await import("@/lib/crypto-drivers.server")).gradeCoinDrivers(sql, { budgetMs: Math.max(0, Math.min(15_000, until - Date.now())) }),
    // The picker rows' factor-tilt chips (backdrop.server.ts, 2026-12-07): each stock's two years of daily closes from
    // Yahoo's spark feed regressed on the kept factor files, one cycle a day spread over as many runs as it needs.
    "factor tilts": async (until) => (await import("@/lib/backdrop.server")).collectFactorTilts({ sql, budgetMs: Math.max(0, Math.min(20_000, until - Date.now() - 3_000)) }),
    "store stats": () => storeStats(sql),
    // Database upkeep (database health round 2026-12-07, db-health.server.ts): at most hourly, removes page-lock rows
    // past their own expiry and re-analyses tables whose statistics are stale. Deletes nothing else.
    "db upkeep": async (until) => (await import("@/lib/db-health.server")).dbUpkeep(sql, { budgetMs: Math.max(0, Math.min(10_000, until - Date.now() - 2_000)) }),
    // Data status (datafound stage A, data-status/run.server.ts): about once an hour, every dataset of the registry read
    // with small probes from the store (no outside request) and its freshness, coverage and validity kept in data_status.
    "data status": async (until) => (until - Date.now() < 8_000 ? "data status skipped: out of time" : (await import("@/lib/data-status/run.server")).runDataStatus(sql, { until: Math.min(until - 1_000, Date.now() + 15_000) })),
    // Saved copies (datafound stage A): the Under $10 lists and the Explosive board kept in kv every 6 hours from the
    // store, so /api/snapshot can hand the GitHub job a good copy when a live read fails.
    "saved copies": async (until) => (await import("@/lib/data-status/run.server")).runSavedCopies(sql, Math.min(until, Date.now() + 20_000)),
    // The daily health check when GitHub Actions has not run it for 26 hours (datafound stage A). No outside request.
    // One of FIRST_STEPS (collector-budget.ts): its idle check answers "not due" from one kv read on every other run.
    "daily check": async (until) => (await import("@/lib/data-status/run.server")).runDailyCheck(sql, until),
    // datafound stage B, store reads only. The security master (security-master/): one id per security that outlives a
    // ticker change, with dated vendor spellings; rebuilt once per new listing-master read.
    "security master": async (until) => (await import("@/lib/security-master/master.server")).runSecurityMaster(sql, { until }),
    // Snapshots (snapshots.server.ts): stores that are overwritten in place copied with their known-at time, only when
    // their content changed.
    "snapshots": async (until) => (await import("@/lib/snapshots.server")).runSnapshots(sql, Math.min(until, Date.now() + 10_000)),
    // datafound stage C (history/): halts and short-interest reports copied out of the stores that drop them, and each
    // results filing (8-K item 2.02) joined to its reaction session (J1). Store reads only.
    "history keep": async () => (await import("@/lib/history/keep.server")).runHistoryKeep(sql),
    // algo2: the learning engine's nightly run (scan + the registered learning rule's shadow), once a UTC night from
    // 00:30Z, only while kv algo-engine is on; every other ask answers from one read. Store only; proposes only.
    "algo engine": async () => (await import("@/lib/algo2/nightly.server")).runAlgoNightly(sql),
    "filing reactions": async (until) => (await import("@/lib/history/keep.server")).runFilingReactions(sql, Math.min(until, Date.now() + 10_000)),
    // The SEC filing lists of the scan's companies (30 a run, 250 ms apart, the shared SEC pause respected) and the SEC's
    // fails-to-deliver files (one half-month file a run, the last 12 months). Both OFF until the owner decides
    // (/api/jobs?mode=sec-filings-on, mode=ftd-on). Nothing is asked without the contact header.
    "sec filings": async (until) => (await import("@/lib/history/sec-filings.server")).runSecBackfill(sql, Math.min(until, Date.now() + 15_000)),
    // rise3: the filings from 2011 to 2018 as days and kinds, one packed row a company. OFF (mode=filings-before-2019-on).
    "filings before 2019": async (until) => (await import("@/lib/rise/early.server")).runEarlyFilings(sql, Math.min(until, Date.now() + 30_000)),
    "fails to deliver": async (until) => (await import("@/lib/history/ftd.server")).runFtd(sql, Math.min(until, Date.now() + 40_000)),
    // Small-company deals (smalldeals stage B, smalldeals/reader.server.ts): the day's EDGAR index, band companies' deal
    // filings read and classified (OFF: /api/jobs?mode=smalldeals-on), the one-off labelling sample (OFF:
    // mode=smalldeals-sample-on), and each session's closes of the deal stocks and benchmark funds (store reads only).
    "small deals": async (until) => (await import("@/lib/smalldeals/reader.server")).runSmallDeals(sql, Math.min(until, Date.now() + 35_000)),
    "small deals sample": async (until) => (await import("@/lib/smalldeals/reader.server")).runSmallDealsSample(sql, Math.min(until, Date.now() + 20_000)),
    "small deal prices": async () => (await import("@/lib/smalldeals/reader.server")).runSmallDealPrices(sql),
    // The shown-price audit (price-audit.server.ts): once a US session day, Yahoo's spark against Coinbase, Pyth Pro,
    // the ECB fix and the stored Treasury curve; the daily health check lists it.
    "price audit": async () => (await import("@/lib/price-audit.server")).collectPriceAudit(sql),
    // Spot gold and silver's day-change base (metal-base.ts): Pyth's close, read in the 17:00-18:00 ET break.
    "metal base": async () => (await import("@/lib/metal-base.server")).collectMetalBase(sql),
    // The stored page answers (latency round 2026-12-07, page-answers.server.ts): weather, economy, politics, props,
    // NFL, context, catalysts and plays read here when due, so a visitor is answered from the store at once.
    "page answers": async (until) => (await import("@/lib/page-answers.server")).warmPageAnswers(sql, { budgetMs: Math.max(0, Math.min(25_000, until - Date.now() - 2_000)) }),
    // FINRA's weekly ATS store, the Census indicators and USDA crop progress (keyed-sources.server.ts, 2026-12-08): read
    // here when due (last among the collecting steps: it uses the time left and starts a reader only when that reader's
    // whole budget fits, so it never starves the steps before it), so a page view only reads the store (FINRA's page reads never ask FINRA at all).
    "keyless feeds": async (until) => (await import("@/lib/keyed-sources.server")).warmKeylessFeeds(until),
    // Market-wide context (market-wide.server.ts, feeds round 2 2026-12-08): the OFR stress index and money fund holdings
    // and the BIS policy rates, each read only when its kept copy is due (12 or 24 hours), at most 5 requests a day; a
    // page view reads the kept copies only. Skipped when under 22 s are left, so it never starves the steps before it.
    "market wide feeds": async (until) => (until - Date.now() < 22_000 ? "market wide feeds skipped: out of time" : (await import("@/lib/market-wide.server")).collectMarketWide(Date.now(), { budgetMs: Math.min(20_000, until - Date.now() - 2_000) })),
    // The point-in-time feature store (store/collect.server.ts, models4 2026-12-08): copies the kept OFR, BIS, CFTC and
    // CoinGecko readings into observations (vintages, never overwritten), reads its own fund, coin and funding closes at
    // most once a day (7 requests), and writes the day's features for the signals family (sig-02/03/04/15/17/19/21/25).
    // Macro vintages (store/alfred.server.ts, feeds round 4): ALFRED's first prints and revisions for 14 headline
    // series into the point-in-time store, 3 series a run, each at most once every 20 hours (owner's FRED key).
    "macro vintages": async (until) => (until - Date.now() < 8_000 ? "macro vintages skipped: out of time" : (await import("@/lib/store/alfred.server")).collectVintages(sql, { budgetMs: Math.max(0, Math.min(15_000, until - Date.now() - 3_000)) })),
    "feature store": async (until) => (until - Date.now() < 12_000 ? "feature store skipped: out of time" : (await import("@/lib/store/collect.server")).collectFeatureStore(sql, { budgetMs: Math.min(25_000, until - Date.now() - 3_000) })),
    // USDA NASS Quick Stats (nass-quickstats.server.ts, feeds round 2 2026-12-08): farm prices received, grain stocks and
    // herd counts with the owner's key, each read only when due (24 or 72 hours), about 9 requests a day; no key, no
    // request. A page view reads the kept copies only. Skipped when under 22 s are left.
    "nass quick stats": async (until) => (until - Date.now() < 22_000 ? "nass quick stats skipped: out of time" : (await import("@/lib/nass-quickstats.server")).collectNassQuickStats(Date.now(), { budgetMs: Math.min(25_000, until - Date.now() - 2_000) })),
    // Sources round 3 (sources3.server.ts, 2026-12-08): Deribit and Bitfinex open interest, CDC NHSN, BLS dates from FRED,
    // the Atlanta Fed tracker, NBM station text, crates.io, CoinGecko community, and TMDB/CFBD warm-ups, each when due.
    "more keyless feeds": async (until) => (await import("@/lib/sources3.server")).warmSources3(until),
    // Feeds round 3 (feed-warm.server.ts, 2026-12-08, "feeds always live"): every WARMED feed of feed-classes.ts read
    // here when its kept copy is due (weather, NWS, METAR, climate reports, hazards, tides, rates, fiscal, crypto
    // structure, context feeds), most overdue first, each job only when its whole budget fits; one step per lane, as
    // each lane owns its hosts. The feeds step ends with the half-hourly always-live sample (feed-live.ts).
    "warm feeds": async (until) => (await import("@/lib/feed-warm.server")).warmFeeds(sql, "feeds", until),
    "warm exchange feeds": async (until) => (await import("@/lib/feed-warm.server")).warmFeeds(sql, "bets", until),
    "warm stock feeds": async (until) => (await import("@/lib/feed-warm.server")).warmFeeds(sql, "stocks", until),
    // The news coverage engine (coverage.ts): distinct stories per company, coin, sector and topic against their own
    // 30-day usual, from the kept headlines only (no outside request); after 21:00 UTC also the day's forward record.
    "news coverage": async () => (await import("@/lib/coverage.server")).collectCoverage(sql),
    // "What the evidence says" forward record (evidence.server.ts; register 2026-12-12-confluence-forward): store
    // only, no outside request. Writes the last closed session's family counts once for every scanned stock, grades
    // records whose outcome close is stored, and keeps the running tally (kv "confluence-tally").
    "confluence record": async () => (await import("@/lib/evidence.server")).runConfluence(sql),
    // "What changed" on Today (insights stage C): keeps every registered test's verdict and notes when one changes.
    // Register and results files only, no outside request; looks again at most every 6 hours.
    "verdict snapshot": async () => (await import("@/lib/what-changed.server")).runVerdictSnapshot(sql),
    // models5 stage A (2026-12-13): the forward record of every shown range (register 2026-12-12-m5-shown-ranges-forward,
    // 2026-12-12-m5-conformal-stocks-forward, 2026-12-13-m5-conformal-assets-forward, 2026-12-13-m5-drawer-horizons-forward;
    // range-record.server.ts). Writes the open period's issued ranges at most every 6 hours (Yahoo's daily chart, the
    // readers' own hour-long cache), the week's stock row from the store on the week's last session, grades due rows
    // (one Yahoo read per market, a day's pause after a refusal) and keeps kv "m5-range-record".
    "range record": async (until) => (await import("@/lib/range-record.server")).runRangeRecord(sql, until),
    // The forward reads of the chances with a models5 entry (chance-record.server.ts): store only, at most once an hour.
    "chance record": async () => (await import("@/lib/chance-record.server")).runChanceRecord(sql),
    // The revenue-growth history test, run where the SEC contact is (revgrowth-history.server.ts, 2026-12-09): off
    // until /api/jobs?mode=revgrowth-on. Last, so it never takes time from another step: one quarterly SEC data-set
    // file a pass (one request to www.sec.gov), only with 45 s left; its scoring waits for a call of its own.
    "revgrowth history": async (until) => (await (await import("@/lib/revgrowth-history.server")).runRevgrowthHistory(sql, { until, source: "collector", maxFiles: 1 })).note,
    // Tiingo, research only (tiingo-research.server.ts, 2026-12-09): off until /api/jobs?mode=tiingo-on. Daily bars for
    // a fixed random sample of US stocks including those that no longer trade, three tickers a pass at most, inside
    // 80% of the plan's stated limits. Stored for the registered tests only; shown on no page (Tiingo's licence).
    "tiingo history": async (until) => (await (await import("@/lib/tiingo-research.server")).runTiingoHistory(sql, { until, source: "collector", maxTickers: 3 })).note,
    // Marketstack on the owner's paid plan (marketstack.server.ts, 2026-12-09): off until /api/jobs?mode=marketstack-on.
    // The directory, end-of-day rows, 15-year history, later tabs' stores and the accuracy comparison, 14 requests a
    // pass at most, every one counted in api_quota first (hard stop at 97,000 a month: past the plan's 100,000 each
    // request is billed).
    "marketstack": async (until) => (await (await import("@/lib/marketstack.server")).runMarketstack(sql, { until, source: "collector" })).note,
    // The shared per-asset feature table, f1 (datafound stage B, features/): off until /api/jobs?mode=features-on; once
    // per stored session, after Marketstack so its open, high, low and volume are in. Store reads only.
    "features": async (until) => (await import("@/lib/features/write.server")).runFeatures(sql, { until }),
  };
  // Idle checks for the heavy steps (collector-budget.ts, round 2026-12-08): each returns the step's own note when it
  // has no work due this run, else null. With less than a heavy floor left, a step whose check says idle is written
  // down with that note instead of "skipped: out of time"; due work keeps its floor.
  const idle: Record<string, () => Promise<string | null>> = {
    plays: () => (options.forcePlays === true ? Promise.resolve(null) : playsIdle(sql)),
    "grade plays": async () => ((await playsReady(sql)).ready.length ? null : "plays graded 0"),
    spikes: () => spikesIdle(sql),
    "daily check": async () => (await import("@/lib/data-status/run.server")).dailyCheckIdle(sql),
  };
  return { steps, idle };
}

/** One step as a run took it: when it started (ms after the run began), how long it took and its note. */
export type StepTiming = { name: string; startMs: number; ms: number; note: string };

/**
 * One pass: store, write down, grade. Each step fails alone.
 *
 * The run keeps to a deadline (audit C1): a nudge's share of the host's limit (collector-budget.ts). A step that
 * would start with too little time left is skipped and named in the notes; the heavy downloads get a ceiling of their
 * own. Collecting and grading steps take turns going first (stepOrder), so a run cut short still grades every other
 * time. A step's note that says it did not do its work fails the run, as a thrown error does (H3). Each note carries
 * the step's time. The run row is written in `finally`, so a step that throws past its own catch still leaves one.
 */
export async function runCollector(options: CollectorOptions & { source?: string; deadline?: number; /** Only the steps this accepts (the lanes' shadow week runs the grading steps alone). */ only?: (name: string) => boolean } = {}): Promise<RunReport> {
  const started = Date.now();
  const sql = await getSql();
  const deadline = options.deadline ?? collectorDeadline(started);
  // Marks the start, so a run the host kills shows as started and never finished (the daily health check counts them).
  await sql`insert into collector_runs (ok, ms, note) values (true, 0, 'started')`.catch(() => undefined);
  // What set this run off, so the Record tab can show whether the schedule is doing its job.
  const notes: string[] = [`via ${options.source ?? "schedule"}`];
  const stepNotes: string[] = [];
  const timings: StepTiming[] = [];
  let threw = false;
  const { steps, idle } = collectorSteps(sql, options);
  const names = Object.keys(steps).filter((name) => (options.only ? options.only(name) : true));
  const order = stepOrder(names, quarterHour(started));
  // audit18: each step's shared-host requests are counted under its name in the run's lease counts (host-lease.server.ts),
  // so the grading collector's note can say which grader held Yahoo's lease. Nothing changes outside a lease scope.
  const { withLeaseStep } = await import("@/lib/jobs/host-lease.server");
  const step = async (name: string, work: (until: number) => Promise<string>) => {
    const until = stepDeadline(name, order, deadline);
    const t0 = Date.now();
    const timed = (note: string) => timings.push({ name, startMs: t0 - started, ms: Date.now() - t0, note });
    let plan = planStep(name, t0, until);
    if (!plan.run && idle[name] && planStep(name, t0, until, { idle: true }).run) {
      const quiet = await idle[name]().catch(() => null);
      if (quiet != null) {
        stepNotes.push(quiet);
        notes.push(timedNote(quiet, Date.now() - t0));
        timed(quiet);
        return;
      }
      plan = planStep(name, Date.now(), until);
    }
    if (!plan.run) {
      stepNotes.push(plan.note);
      notes.push(plan.note);
      timed(plan.note);
      return;
    }
    try {
      const note = await withLeaseStep(name, () => work(plan.until));
      // The note's own words decide too: "scan stored 0 of 2488" is a failure even though nothing threw (audit H3).
      stepNotes.push(note);
      notes.push(timedNote(note, Date.now() - t0));
      timed(note);
    } catch (error) {
      threw = true;
      const note = `${name} failed: ${error instanceof Error ? error.message : "unknown"}`;
      stepNotes.push(note);
      notes.push(timedNote(note, Date.now() - t0));
      timed(note);
    }
  };
  let ok = true;
  try {
    for (const name of order) await step(name, steps[name]);
  } finally {
    ok = runState(stepNotes, threw) !== "failed";
    const ms = Date.now() - started;
    await sql`insert into collector_runs (ok, ms, note) values (${ok}, ${ms}, ${notes.join(" · ")})`;
  }
  return { ok, ms: Date.now() - started, notes, persistent: dbSource === "neon", steps: timings };
}

// --------------------------------------------------------------- the record

export type RecordRow = { group: string; label: string; quoted: number | null; graded: number; hits: number; pending: number };

export type TrackRecord = {
  /** tabs29: when the store was counted (the answer is kept a few minutes); absent on a copy kept before this. */
  at?: string;
  persistent: boolean;
  prices: { points: number; markets: number; first: string | null; last: string | null };
  /** Every estimate kind in the table: graded (a yes or no), hits, voided and waiting (audit M4). */
  kinds: KindCount[];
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
    /** Every settled daily price, bucketed in the database with no row limit (audit M5). */
    bands: BandCell[];
    /** One row per contract: the last price written before it closed. */
    lastBands: BandCell[];
    /** Contracts where the site gave its own odds too: both miss scores, by kind of contract. */
    paired: Array<{ group: string; n: number; crowd: number; ours: number }>;
  };
  runs: Array<{ id: number; at: string; ok: boolean; ms: number; note: string }>;
};

export type ScreenRow = { symbol: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; surge: boolean; plunge: boolean; high63: boolean; low63: boolean };
export type ScreenTally = { id: ScreenId; flagged: number; up: number; avg: number | null };
export type ScreenBoard = {
  day: string | null;
  days: number;
  scanned: number;
  rows: ScreenRow[];
  /** Graded forward: flags whose next five stored sessions are now known. */
  record: ScreenTally[];
  base: { n: number; up: number; avg: number | null };
};

/** The newest scan's flagged markets, and what past flags went on to do, worked out from the table. */
async function computeScreenBoard(sql: Sql): Promise<ScreenBoard> {
  const [meta] = await sql<{ day: string | null; days: number }>`select max(day)::text as day, count(distinct day)::int as days from screen_days`;
  if (!meta?.day) return { day: null, days: 0, scanned: 0, rows: [], record: [], base: { n: 0, up: 0, avg: null } };
  const [{ n: scanned }] = await sql<{ n: number }>`select count(*)::int as n from screen_days where day = ${meta.day}::date`;
  const rows = await sql<ScreenRow>`select symbol, close, ret1, ret5, ret20, z, surge, plunge, high63, low63 from screen_days where day = ${meta.day}::date and (surge or plunge or high63 or low63)`;
  // Each flag graded on the next SCREEN_HORIZON stored sessions' own returns, compounded (audit C4).
  const graded = await sql.query<Record<string, number | null>>(screenTallySql(SCREEN_HORIZON));
  const g = graded[0] ?? {};
  const num = (key: string) => Number(g[key] ?? 0);
  const avg = (key: string) => (g[key] == null ? null : Number(g[key]));
  return {
    day: meta.day,
    days: Number(meta.days),
    scanned: Number(scanned),
    rows,
    record: SCREENS.map((screen) => ({ id: screen.id, flagged: num(`${screen.id}_n`), up: num(`${screen.id}_up`), avg: avg(`${screen.id}_avg`) })),
    base: { n: num("n"), up: num("up"), avg: avg("avg") },
  };
}

/** Works the Screener out once after a scan and keeps it in kv 'screen-board' (audit M24). */
async function storeScreenBoard(sql: Sql): Promise<void> {
  const board = await computeScreenBoard(sql);
  await sql`insert into kv (key, value, at) values ('screen-board', ${JSON.stringify(board)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** The Screener: the copy kept after the last scan when it is for the newest stored session, else worked out now. */
export async function screenBoard(): Promise<ScreenBoard> {
  const sql = await getSql();
  const [kept] = await sql<{ value: unknown; newest: string | null }>`select value, (select max(day)::text from screen_days) as newest from kv where key = 'screen-board'`;
  const board = kept ? ((typeof kept.value === "string" ? JSON.parse(kept.value) : kept.value) as ScreenBoard) : null;
  if (board?.day && kept?.newest && board.day >= kept.newest) return board;
  const fresh = await computeScreenBoard(sql);
  if (fresh.day) await storeScreenBoard(sql).catch(() => undefined);
  return fresh;
}

/** How long the record is reused: it changes when a grading step runs (the collector, every half hour at most). */
export const TRACK_RECORD_TTL_MS = 5 * 60_000;

/**
 * The track record through the shared cached read (store/cached-read.server.ts, pipeline2): every page load asks for
 * it in the background, and it is eleven passes over the estimates store (about 520 loads in 45 minutes on
 * 2026-12-19, 90 s of database time). Worked out at most every five minutes for the whole site.
 */
export async function trackRecord(): Promise<TrackRecord> {
  const sql = await getSql();
  const { cachedRead } = await import("./store/cached-read.server.ts");
  return (await cachedRead(sql, "track-record", TRACK_RECORD_TTL_MS, () => trackRecordFresh(sql))).value;
}

/** The track record read now, from the store. */
export async function trackRecordFresh(sql: Sql): Promise<TrackRecord> {
  // Every read below is independent, so they go side by side (speed round 2026-12-07; they ran one after another).
  // Price-store totals come from kv (kept by the collector at most an hour old); the table is counted only when
  // nothing is kept yet (audit L17).
  const at = new Date().toISOString();
  const since = windowStart("collector_runs", Date.now()) ?? new Date(Date.now() - 7 * 86400000).toISOString();
  const keptP = sql<{ value: unknown }>`select value from kv where key = 'store-stats'`;
  const entryP = sql<{ kind: string; quoted: number; graded: number; hits: number; pending: number }>`
    select detail->>'kind' as kind, quoted,
      count(*) filter (where hit is not null)::int as graded,
      count(*) filter (where hit)::int as hits,
      count(*) filter (where graded_at is null)::int as pending
    from estimates where kind = 'entry' group by 1, 2 order by 1, 2 desc`;
  const exitP = sql<{ kind: string; quoted: number; graded: number; hits: number; pending: number }>`
    select detail->>'kind' as kind, quoted,
      count(*) filter (where hit is not null)::int as graded,
      count(*) filter (where hit)::int as hits,
      count(*) filter (where graded_at is null)::int as pending
    from estimates where kind = 'exit' group by 1, 2 order by 1, 2 desc`;
  const btcP = sql<{ graded: number; hits: number; quoted: number | null; in_range: number; pending: number }>`
    select count(*) filter (where hit is not null)::int as graded,
      count(*) filter (where hit)::int as hits,
      avg(quoted) filter (where hit is not null) as quoted,
      count(*) filter (where (outcome->>'inRange')::boolean)::int as in_range,
      count(*) filter (where graded_at is null)::int as pending
    from estimates where kind = 'btc15'`;
  const nflP = sql<{ slot: string; graded: number; hits: number; pending: number }>`
    select slot,
      count(*) filter (where hit is not null)::int as graded,
      count(*) filter (where hit)::int as hits,
      count(*) filter (where graded_at is null)::int as pending
    from estimates where kind = 'nfl-top' group by 1 order by 1`;
  const gamesP = sql<{ graded: number; hits: number; quoted: number | null; pending: number }>`
    select count(*) filter (where hit is not null)::int as graded,
      count(*) filter (where hit)::int as hits,
      avg(quoted) filter (where hit is not null) as quoted,
      count(*) filter (where graded_at is null)::int as pending
    from estimates where kind = 'game'`;
  // The last week of finished runs (retention.ts: collector_runs is kept whole, pages read a window of it).
  const runsP = sql<{ id: number; at: string; ok: boolean; ms: number; note: string }>`select id, to_char(at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at, ok, ms, note from collector_runs where note <> 'started' and at > ${since}::timestamptz order by id desc limit 6`;
  const [[kept], entry, exit, [btc], nfl, [games], kinds, bands, lastBands, paired, runs] = await Promise.all([keptP, entryP, exitP, btcP, nflP, gamesP, kindCounts(sql), crowdBandsDaily(sql), crowdBandsLast(sql), crowdPaired(sql), runsP]);
  const keptPrices = kept ? ((typeof kept.value === "string" ? JSON.parse(kept.value) : kept.value) as { prices?: TrackRecord["prices"] | null }).prices : null;
  const [counted] = keptPrices ? [null] : await sql<{ points: number; markets: number; first: string | null; last: string | null }>`select count(*)::int as points, count(distinct symbol)::int as markets, to_char(min(at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as first, to_char(max(at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as last from price_points`;
  const prices = keptPrices ?? counted;
  const crowdKind = kinds.find((k) => k.kind === "crowd");
  const n = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? 0 : Number(v));
  const nOrNull = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const row = (r: { kind: string; quoted: number; graded: number; hits: number; pending: number }) => ({ group: r.kind, label: `${Math.round(Number(r.quoted) * 100)}% level`, quoted: nOrNull(r.quoted), graded: n(r.graded), hits: n(r.hits), pending: n(r.pending) });
  return {
    at,
    persistent: dbSource === "neon",
    prices: prices ? { points: n(prices.points), markets: n(prices.markets), first: prices.first ?? null, last: prices.last ?? null } : { points: 0, markets: 0, first: null, last: null },
    kinds,
    entry: entry.map(row),
    exit: exit.map(row),
    btc: { graded: n(btc?.graded), hits: n(btc?.hits), quoted: nOrNull(btc?.quoted), inRange: n(btc?.in_range), pending: n(btc?.pending) },
    games: { graded: n(games?.graded), hits: n(games?.hits), quoted: nOrNull(games?.quoted), pending: n(games?.pending) },
    crowd: {
      graded: crowdKind?.graded ?? 0,
      pending: crowdKind?.waiting ?? 0,
      bands,
      lastBands,
      paired,
    },
    nfl: nfl.map((r) => ({ group: "nfl", label: r.slot, quoted: null, graded: n(r.graded), hits: n(r.hits), pending: n(r.pending) })),
    runs: runs.map((r) => ({ id: Number(r.id), at: String(r.at), ok: !!r.ok, ms: Number(r.ms), note: String(r.note) })),
  };
}
