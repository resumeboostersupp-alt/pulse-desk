// The "What to buy and bet on" step and the page's one read (picks round 2026-12-08; rules in top-picks.ts, design in
// research/picks-design.md). NO OUTSIDE HOST: everything is read from what other steps already stored:
//   kv "bet-models-live"        the betsmodel step's references, quotes and family records (reference.server.ts);
//   bets, bet_results           stored quotes, settlement text, matched pairs and settled results;
//   outside_marks, arb_sightings   bookmakers' lines with the margin removed, and earlier cross-exchange gap sightings;
//   kv "explosive4-view", estimates kind "explosive4-day"   the big-move lists, their record and its grading;
//   kv "picks-state", estimates kind "picks-buy"            the stored picks engine's monthly list and its grading;
//   kv "cheap-context", "catalysts-next", "feed:squeeze-threshold", "explosive-board", estimates kind "halt"   the risk strip.
// Each run it (1) writes the day's picks once (estimates kind "pick", on conflict do nothing: a row is never edited
// except to record its outcome), (2) grades open picks from stored results, (3) keeps the page's picture in kv
// "top-picks-view". No advice, stake or order anywhere.
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import { FOMC_MEETINGS } from "./outside/release-calendar.ts";
import { thresholdFor, type ThresholdStore } from "./squeeze-v2.ts";
import type { FilingsDigest, SharesDigest } from "./cheap-context.ts";
import type { Arm, Family, FamilyRecord, RefInput } from "./bet-models/types.ts";
import { FAMILIES, SPECS } from "./bet-models/types.ts";
import { E4_DAY_KIND, E4_TALLY_KEY, E4_VIEW_KEY, type E4Day, type E4Outcome, type E4Row, type E4Tally, type E4View } from "./explosive4.ts";
import { explosive4Assets, explosive4Stocks } from "./explosive4-results.ts";
import { picksEngineResults } from "./picks-engine-results.ts";
import { yearlyBasisHeadline } from "./model-portfolio.ts";
import { beforeStart, refStands, startState } from "./game-start.ts";
import { newestLines } from "./game-start.server.ts";
import { PAIR_FRESH_SQL } from "./bet-gap-sql.ts";
import { priceRow, sortPriceRows, type PriceRow, type VenueQuote } from "./best-price.ts";
import { betRisk, stockRisk, type StockFacts } from "./risk-strip.ts";
import type { BestBetsPart } from "./best-bets.ts";
import {
  MONTHLY_COST,
  PICK_KIND,
  RECORD_FROM,
  RECORD_FROM_MONTH,
  TEST_ID,
  TOP_N,
  applySectionRule,
  betPicks,
  betRow,
  betsRecord,
  familyState,
  listRecord,
  monthlyRecord,
  rankBets,
  snapshotDue,
  topOf,
  type Agreement,
  type BetPickRow,
  type BetRow,
  type ListSession,
  type MonthRow,
  type MoverRow,
  type Outside,
  type RefLite,
  type RiskItem,
  type Section,
  type SectionRecord,
  type StockRow,
} from "./top-picks.ts";

export const VIEW_KEY = "top-picks-view";
export const BETS_DONE_KEY = "top-picks-bets-day";
/** The bet picture is shown as current for this long; past it the section says how old it is and ranks nothing. */
export const PICTURE_MAX_AGE_MS = 6 * 3600_000;
export const MODEL = { bets: "betsmodel references", movers: "explosive4 stocks", coins: "explosive4 coins", stocks: "picks engine" } as const;
const DAY_MS = 86400_000;
const BUY_KIND = "picks-buy";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const num = (x: unknown): number | null => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const iso = (x: unknown): string | null => {
  if (x == null || x === "") return null;
  const t = x instanceof Date ? x.getTime() : Date.parse(String(x));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
async function kvGet<T>(sql: Sql, key: string): Promise<{ value: T; at: string | null } | null> {
  const rows = (await sql.query(`select value, at from kv where key = $1`, [key])) as Array<{ value: unknown; at: unknown }>;
  if (!rows.length) return null;
  try {
    return { value: asJson<T>(rows[0].value), at: iso(rows[0].at) };
  } catch {
    return null;
  }
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
}
const FED_DAYS = FOMC_MEETINGS.map((m) => m.decision);
const nyDay = (now: number) => new Date(now).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

// ------------------------------------------------------------------ the picture

export type BetsPart = { at: string | null; rows: Array<BetRow & { risk: RiskItem[] }>; ranked: number; candidates: number; unranked: number; families: Array<{ family: Family; label: string; refs: number; state: string; testId: string }>; writtenToday: string[]; note: string | null };
export type PricesPart = { rows: PriceRow[]; pairs: number; gaps: number; note: string | null };
export type ListPart = { day: string | null; rows: MoverRow[]; scored: number; note: string | null; model: { verdict: string; testId: string; headline: string; baseRate: number | null; showNumber: boolean } };
export type StocksPart = { month: string | null; rows: StockRow[]; note: string | null; model: { verdict: string; testId: string; headline: string } };
export type TopPicksView = {
  v: 1;
  builtAt: string;
  bets: BetsPart;
  /** "Best bets right now": one ranked list of outcomes with the reason for each (best-bets.ts). Absent on a picture kept before it. */
  best?: BestBetsPart;
  prices: PricesPart;
  movers: ListPart;
  coins: ListPart;
  stocks: StocksPart;
  records: SectionRecord[];
  /** Other ranked lists' own records, for the per-list record section. */
  others: { families: FamilyRecord[]; e4: E4Tally | null };
};

type LiveRefStored = RefLite & { at?: string };
type LiveStored = { at: string | null; records: FamilyRecord[]; refs: LiveRefStored[]; crowds?: Array<{ venue: string; id: string; source: string; chance: number }> };

type BetExtra = { settles: string; otherVenue: string | null; otherBid: number | null; otherAsk: number | null; otherSettles: string | null };

async function betExtras(sql: Sql, refs: readonly RefLite[]): Promise<Map<string, BetExtra>> {
  const out = new Map<string, BetExtra>();
  if (!refs.length) return out;
  const rows = (await sql
    .query(
      `select a.venue, a.id, a.settles, o.venue as ovenue, o.bid as obid, o.ask as oask, o.settles as osettles
       from unnest($1::text[], $2::text[]) as k(venue, id) join bets a on a.venue = k.venue and a.id = k.id
       left join lateral (select b.venue, b.bid, b.ask, b.settles from bets b where a.match_key <> '' and b.match_key = a.match_key and b.venue <> a.venue and b.closes_at > now() order by b.volume_day desc limit 1) o on true`,
      [refs.map((r) => r.venue), refs.map((r) => r.id)],
    )
    .catch(() => [])) as Array<Record<string, unknown>>;
  for (const r of rows) out.set(`${r.venue}:${r.id}`, { settles: String(r.settles ?? ""), otherVenue: r.ovenue ? String(r.ovenue) : null, otherBid: num(r.obid), otherAsk: num(r.oask), otherSettles: r.ovenue ? String(r.osettles ?? "") : null });
  return out;
}

const VENUE_NAME: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };

export async function buildBets(sql: Sql, now: number): Promise<{ part: BetsPart; ranked: BetRow[]; pictureAt: string | null; families: FamilyRecord[] }> {
  const kept = await kvGet<LiveStored>(sql, "bet-models-live");
  // algo26: the kept picture can be hours old; a game that has come within the hour of its start since is no longer ranked.
  const live = kept?.value && Array.isArray(kept.value.refs) ? { ...kept.value, refs: kept.value.refs.filter((r) => refStands(r, now)) } : null;
  const records = live?.records ?? [];
  const familiesOf = (refs: readonly RefLite[]) => FAMILIES.map((f) => ({ family: f, label: SPECS[f].label, refs: refs.filter((r) => r.family === f).length, state: familyState(records.find((r) => r.family === f)), testId: SPECS[f].testId }));
  const emptyPart = (note: string): BetsPart => ({ at: live?.at ?? null, rows: [], ranked: 0, candidates: 0, unranked: 0, families: familiesOf([]), writtenToday: [], note });
  if (!live || !live.at) return { part: emptyPart("No reference has been worked out yet. The collector's bets step writes the first ones on its next run."), ranked: [], pictureAt: null, families: records };
  const age = now - Date.parse(live.at);
  if (!(age <= PICTURE_MAX_AGE_MS)) return { part: emptyPart(`The last set of references is ${Math.round(age / 3600_000)} hours old, so nothing is ranked until the bets step runs again.`), ranked: [], pictureAt: live.at, families: records };
  const extras = await betExtras(sql, live.refs);
  const crowds = new Map<string, Outside[]>();
  for (const c of live.crowds ?? []) crowds.set(`${c.venue}:${c.id}`, [...(crowds.get(`${c.venue}:${c.id}`) ?? []), { name: c.source, chance: c.chance }]);
  const rows = live.refs.map((l) => {
    const x = extras.get(`${l.venue}:${l.id}`);
    const others: Outside[] = [...(crowds.get(`${l.venue}:${l.id}`) ?? [])];
    if (x?.otherVenue && x.otherBid != null && x.otherAsk != null && x.otherBid > 0 && x.otherAsk < 1 && x.otherAsk > x.otherBid) others.push({ name: `${VENUE_NAME[x.otherVenue] ?? x.otherVenue}'s price`, chance: (x.otherBid + x.otherAsk) / 2 });
    return { row: betRow(l, familyState(records.find((r) => r.family === l.family)), now, others), l, x };
  });
  const ranked = rankBets(rows.map((r) => r.row));
  const byKey = new Map(rows.map((r) => [r.row.key, r]));
  const shown = [...ranked.filter((r) => r.band !== "none").slice(0, 60), ...ranked.filter((r) => r.band === "none").slice(0, 15)].map((r) => {
    const src = byKey.get(r.key)!;
    return { ...r, risk: betRisk({ venue: r.venue, bid: r.bid, ask: r.ask, size: r.size, quoteAt: r.quoteAt, closesAt: r.closesAt, settles: src.x ? src.x.settles : undefined, otherSettles: src.x?.otherSettles ?? undefined, otherVenue: src.x?.otherVenue ? (VENUE_NAME[src.x.otherVenue] ?? src.x.otherVenue) : null, aboutFed: r.family === "fed", now }, FED_DAYS) };
  });
  const part: BetsPart = { at: live.at, rows: shown, ranked: ranked.filter((r) => r.band !== "none").length, candidates: ranked.filter((r) => r.band === "A").length, unranked: ranked.filter((r) => r.band === "none").length, families: familiesOf(live.refs), writtenToday: [], note: live.refs.length ? null : "The bets step found no question with an independent reference on its last run." };
  return { part, ranked, pictureAt: live.at, families: records };
}

const PAIRS_SQL = `with one as (select match_key from bets where match_key <> '' and closes_at > now() group by match_key
    having count(*) filter (where venue = 'kalshi') = 1 and count(*) filter (where venue = 'polymarket') = 1 and count(*) = 2)
  select one.match_key, k.event, k.outcome, k.id as kid, k.url as kurl, k.bid as kbid, k.ask as kask, k.bid_size as kbs, k.ask_size as kas, k.fee_rate as kfee, k.settles as ksettles, k.closes_at as kcloses, k.seen_at as kseen,
    p.id as pid, p.url as purl, p.bid as pbid, p.ask as pask, p.bid_size as pbs, p.ask_size as pas, p.fee_rate as pfee, p.settles as psettles, p.closes_at as pcloses, p.seen_at as pseen
  from one join bets k on k.match_key = one.match_key and k.venue = 'kalshi' join bets p on p.match_key = one.match_key and p.venue = 'polymarket'
  where ${PAIR_FRESH_SQL}
  order by (k.volume_day + p.volume_day) desc limit 400`;
/** Sources of outside_marks that are bookmakers' lines with the margin removed (bet-models/families.ts, family sports). */
const BOOK_SOURCES = ["the-odds-api", "football-data-pinnacle", "football-data-average", "bovada-moneyline"];
const BOOK_NAME: Record<string, string> = { "the-odds-api": "bookmakers' average", "football-data-pinnacle": "Pinnacle's line", "football-data-average": "bookmakers' average line", "bovada-moneyline": "Bovada's line" };

export async function buildPrices(sql: Sql, now = Date.now()): Promise<PricesPart> {
  const rows = (await sql.query(PAIRS_SQL).catch(() => null)) as Array<Record<string, unknown>> | null;
  if (!rows) return { rows: [], pairs: 0, gaps: 0, note: "The matched questions could not be read just now." };
  if (!rows.length) return { rows: [], pairs: 0, gaps: 0, note: "No question on both exchanges has two stored prices read in the last 12 hours and within 2 hours of each other just now. The Both board reads newer prices." };
  const kids = rows.map((r) => String(r.kid));
  const pids = rows.map((r) => String(r.pid));
  const books = new Map<string, { chance: number; source: string; asOf: string | null }>();
  const marks = (await sql
    .query(`select distinct on (venue, id) venue, id, source, chance, at, to_jsonb(outside_marks)->>'starts_at' as starts_at from outside_marks where at > now() - interval '26 hours' and source = any($1::text[]) and ((venue = 'kalshi' and id = any($2::text[])) or (venue = 'polymarket' and id = any($3::text[]))) order by venue, id, at desc`, [BOOK_SOURCES, kids, pids])
    .catch(() => [])) as Array<Record<string, unknown>>;
  for (const m of marks) {
    const c = num(m.chance);
    // algo26: never beside a price from within the hour of the start or from during the game.
    if (c != null && beforeStart({ venue: String(m.venue), id: String(m.id), stated: [iso(m.starts_at)] }, now)) books.set(`${m.venue}:${m.id}`, { chance: c, source: BOOK_NAME[String(m.source)] ?? String(m.source), asOf: iso(m.at) });
  }
  const sightings = new Map<string, { spells: number; lastSeen: string | null; best: number | null }>();
  const seen = (await sql.query(`select key, count(*)::int as spells, max(last_seen) as last, max(best_profit) as best from arb_sightings where key = any($1::text[]) group by key`, [rows.map((r) => `cross|${r.kid}|${r.pid}`)]).catch(() => [])) as Array<Record<string, unknown>>;
  for (const s of seen) sightings.set(String(s.key), { spells: Number(s.spells) || 0, lastSeen: iso(s.last), best: num(s.best) });
  const q = (venue: "kalshi" | "polymarket", r: Record<string, unknown>, k: string): VenueQuote => ({ venue, id: String(r[`${k}id`]), url: String(r[`${k}url`] ?? ""), bid: num(r[`${k}bid`]), ask: num(r[`${k}ask`]), bidSize: num(r[`${k}bs`]), askSize: num(r[`${k}as`]), feeRate: num(r[`${k}fee`]), settles: String(r[`${k}settles`] ?? ""), closesAt: iso(r[`${k}closes`]), seenAt: iso(r[`${k}seen`]) });
  const all = rows.map((r) =>
    priceRow({
      key: String(r.match_key),
      title: r.outcome && r.outcome !== r.event ? `${r.event}: ${r.outcome}` : String(r.event),
      kalshi: q("kalshi", r, "k"),
      polymarket: q("polymarket", r, "p"),
      books: books.get(`kalshi:${r.kid}`) ?? books.get(`polymarket:${r.pid}`) ?? null,
      sightings: sightings.get(`cross|${r.kid}|${r.pid}`) ?? null,
    }),
  );
  const usable = all.filter((r) => r.yes.best || r.no.best);
  return { rows: sortPriceRows(usable).slice(0, 80), pairs: usable.length, gaps: usable.filter((r) => r.gapLabel !== "none").length, note: usable.length ? null : "No matched question has a quote on both exchanges right now." };
}

// ------------------------------------------------------------------ the risk strip's stored facts

type Part<T> = { at: number; data: T | null };
type Lite = { e?: [string, string, 0 | 1] };

/** The risk strip for stocks, from what is stored. `eitherWay` adds the size-not-direction line. Never throws. */
export async function stockRiskFor(sql: Sql, symbols: readonly string[], day: string, windowSessions: number, now: number, eitherWay = false): Promise<Map<string, RiskItem[]>> {
  const out = new Map<string, RiskItem[]>();
  if (!symbols.length) return out;
  const syms = [...new Set(symbols.map((s) => s.toUpperCase()))];
  const safe = async <T,>(p: Promise<T>, d: T): Promise<T> => p.catch(() => d);
  const [ctx, next, thr, board, halts] = await Promise.all([
    safe(sql.query(`select s as symbol, value->'symbols'->s->'shares' as shares, value->'symbols'->s->'filings' as filings from kv, unnest($1::text[]) as s where key = 'cheap-context'`, [syms]) as Promise<Array<Record<string, unknown>>>, []),
    safe(sql.query(`select s as symbol, value->'recs'->s as rec, value->>'at' as at from kv, unnest($1::text[]) as s where key = 'catalysts-next'`, [syms]) as Promise<Array<Record<string, unknown>>>, []),
    safe(kvGet<ThresholdStore>(sql, "feed:squeeze-threshold"), null),
    safe(kvGet<{ day?: string | null; builtAt?: string | null; rows?: Array<{ s: string; dollarVol?: number | null }> }>(sql, "explosive-board"), null),
    safe(sql.query(`select upper(subject) as symbol, slot, detail->>'code' as code from estimates where kind = 'halt' and slot >= $1 and upper(subject) = any($2::text[])`, [nyDay(now), syms]) as Promise<Array<Record<string, unknown>>>, null),
  ]);
  const ctxBy = new Map(ctx.map((r) => [String(r.symbol), r]));
  const nextBy = new Map(next.map((r) => [String(r.symbol), r]));
  const haveNext = next.length > 0;
  const volBy = new Map((board?.value?.rows ?? []).map((r) => [String(r.s).toUpperCase(), r.dollarVol ?? null]));
  for (const s of syms) {
    const c = ctxBy.get(s);
    const shares = c?.shares ? asJson<Part<SharesDigest>>(c.shares) : null;
    const filings = c?.filings ? asJson<Part<FilingsDigest>>(c.filings) : null;
    const rec = nextBy.get(s)?.rec ? asJson<Lite>(nextBy.get(s)!.rec) : null;
    const t = thr?.value ? thresholdFor(s, thr.value) : null;
    const facts: StockFacts = {
      symbol: s,
      day,
      windowSessions,
      runwayQuarters: shares?.data?.runwayQuarters ?? null,
      noBurn: shares?.data?.noBurn ?? null,
      cashAsOf: shares?.data?.cashAsOf ?? null,
      shareGrowth: shares?.data?.growth ?? null,
      sharesAsOf: shares?.data?.nowAsOf ?? null,
      offerings365: filings?.data ? filings.data.offerings365 : null,
      filingsAt: filings?.at ? new Date(filings.at).toISOString() : null,
      earnings: !haveNext ? undefined : rec?.e?.[0] ? { date: rec.e[0], confirmed: rec.e[2] === 1 } : null,
      earningsAt: (nextBy.get(s)?.at as string | undefined) ?? null,
      haltsToday: halts == null ? undefined : halts.filter((h) => String(h.symbol) === s).map((h) => ({ at: String(h.slot), code: String(h.code ?? "") })),
      threshold: t ? { on: t.on, days: t.days, read: t.read, newest: t.newest } : thr?.value ? null : undefined,
      dollarVolume: volBy.get(s) ?? null,
      dollarVolumeAsOf: board?.value?.builtAt ?? board?.at ?? null,
      spread: null,
      eitherWay,
    };
    out.set(s, stockRisk(facts, FED_DAYS));
  }
  return out;
}

// ------------------------------------------------------------------ big movers, coins, stocks to own

const groupOf = (g: "stocks" | "coins") => (g === "stocks" ? explosive4Stocks : explosive4Assets).groups.find((x) => x.group === g) ?? null;

function moverSources(r: E4Row, baseRate: number | null, coin: boolean): Agreement {
  const names = [coin ? "The model (price bars)" : "The model (price bars, FINRA short data, earnings date)"];
  const against: string[] = [];
  if (r.implied && baseRate != null) (r.implied.p >= baseRate ? names : against).push(coin ? "Deribit's implied volatility" : "The options chain");
  if (r.context.some((c) => c.label.startsWith("News coverage"))) names.push("A news-coverage spike");
  return { agree: names.length, of: names.length + against.length, names, against };
}

export async function buildMovers(sql: Sql, view: E4View | null, now: number): Promise<ListPart> {
  const g = groupOf("stocks");
  const j = g?.primary.judge;
  const model = { verdict: g?.verdict ?? "not yet run", testId: explosive4Stocks.registerId, headline: g ? `On history the model ${g.verdict} its test for the SIZE of moves (${j!.rows.toLocaleString("en-US")} held-out stock-dates, ${j!.big.toLocaleString("en-US")} moved 25% either way${j!.up != null ? `, ${Math.round(j!.up * 100)}% of those up` : ""}). It says nothing about direction.` : "The model's history test has not been scored.", baseRate: j?.rate ?? null, showNumber: g?.showNumber ?? false };
  if (!view) return { day: null, rows: [], scored: 0, note: "The big-move step has not stored a list yet.", model };
  const top = topOf(view.stocks.rows.map((r) => ({ ...r })), TOP_N.movers);
  if (!top.length) return { day: view.stocks.day, rows: [], scored: 0, note: `No stock is scored right now. ${view.stocks.note ?? ""} The list is scored from the charts the Explosive board reads each session, and the board needs a listing source to start one; it fills when the board next completes a session. No row is shown from an older list.`.replace(/\s+/g, " ").trim(), model };
  const risk = await stockRiskFor(sql, top.map((r) => r.id), view.stocks.day ?? nyDay(now), 10, now, true);
  const rows: MoverRow[] = top.map((r, i) => ({ id: r.id, name: r.name, price: r.price, barDay: r.barDay, p: model.showNumber ? r.p : null, movePct: r.movePct, implied: r.implied?.p ?? null, reasons: r.reasons.slice(0, 3), catalyst: r.catalyst ? `${r.catalyst.what} ${r.catalyst.date}` : null, sources: moverSources(r, model.baseRate, false), rank: i + 1, risk: risk.get(r.id.toUpperCase()) ?? [] }));
  return { day: view.stocks.day, rows, scored: view.stocks.scored, note: null, model };
}

export function buildCoins(view: E4View | null): ListPart {
  const g = groupOf("coins");
  const model = { verdict: g?.verdict ?? "not yet run", testId: explosive4Assets.registerId, headline: g ? `On history the coin model ${g.verdict} its test${g.showNumber ? "" : ", so its chance is not shown as a number: the order is the model's, and the claim is small"}.` : "The coin model's history test has not been scored.", baseRate: g?.primary.judge.rate ?? null, showNumber: g?.showNumber ?? false };
  if (!view) return { day: null, rows: [], scored: 0, note: "The big-move step has not stored a list yet.", model };
  const coins = view.assets.rows.filter((r) => r.group === "coins");
  const top = topOf(coins, TOP_N.coins);
  if (!top.length) return { day: view.assets.day, rows: [], scored: 0, note: view.assets.note ?? "No coin is scored right now: the breakout collector stores the coin readings after its next read.", model };
  const rows: MoverRow[] = top.map((r, i) => ({ id: r.id, name: r.name, price: r.price, barDay: r.barDay, p: model.showNumber ? r.p : null, movePct: r.movePct, implied: r.implied?.p ?? null, reasons: r.reasons.slice(0, 3), catalyst: null, sources: moverSources(r, model.baseRate, true), rank: i + 1, risk: [{ id: "either-way", level: "note", label: "Either way", text: "This ranking finds falls as often as rises: it is a size call, not a direction.", source: "the site's own tests", asOf: null }] }));
  return { day: view.assets.day, rows, scored: coins.length, note: null, model };
}

type EngineBuy = { symbol: string; name: string; sector: string; close: number | null; score: number | null; place: number | null; monthsHeld: number; readings?: Array<{ label: string; push: number; rank: number }> };
type EngineState = { asOf: string; first?: boolean; buy: EngineBuy[] };

/** The monthly list's top rows by score, ties by symbol. */
export function topStocks(buy: readonly EngineBuy[], n = TOP_N.stocks): EngineBuy[] {
  return [...buy].filter((b) => b.score != null && Number.isFinite(b.score)).sort((a, b) => (b.score as number) - (a.score as number) || (a.symbol < b.symbol ? -1 : 1)).slice(0, n);
}

export async function buildStocks(sql: Sql, now: number): Promise<StocksPart> {
  const model = { verdict: picksEngineResults.verdicts.buy === "PASS ON HISTORY" ? "passed" : picksEngineResults.verdicts.buy === "NO EDGE" ? "did not pass" : "void", testId: picksEngineResults.registerId, headline: yearlyBasisHeadline(picksEngineResults.headline.buy) };
  const state = (await kvGet<EngineState>(sql, "picks-state").catch(() => null))?.value ?? null;
  if (!state || !Array.isArray(state.buy) || !state.buy.length) return { month: state?.asOf ?? null, rows: [], note: "The picks engine has not written a monthly list yet. It writes one after each month-end.", model };
  const top = topStocks(state.buy);
  const risk = await stockRiskFor(sql, top.map((b) => b.symbol), nyDay(now), 21, now, false);
  const rows: StockRow[] = top.map((b, i) => ({
    symbol: b.symbol,
    name: b.name,
    sector: b.sector,
    close: b.close,
    score: b.score,
    place: b.place,
    monthsHeld: b.monthsHeld,
    reasons: [...(b.readings ?? [])].sort((x, y) => y.push - x.push).filter((r) => r.push > 0).slice(0, 3).map((r) => `${r.label} (rank ${Math.round(r.rank * 100)} of 100)`),
    rank: i + 1,
    risk: risk.get(b.symbol.toUpperCase()) ?? [],
  }));
  return { month: state.asOf, rows, note: state.first ? "This is the list the rule held when its history ended; the first live month-end list replaces it." : null, model };
}

// ------------------------------------------------------------------ writing picks (once, before the outcome)

type PickInsert = { subject: string; slot: string; due: string; quoted: number | null; detail: Record<string, unknown> };

async function insertPicks(sql: Sql, rows: PickInsert[]): Promise<number> {
  if (!rows.length) return 0;
  // "first" is settled by the database at insert time: no earlier pick row with this subject.
  const got = (await sql.query(
    `insert into estimates (kind, subject, slot, due_at, quoted, detail)
     select $1, x.subject, x.slot, x.due::timestamptz, x.quoted, x.detail || jsonb_build_object('first', not exists (select 1 from estimates e where e.kind = $1 and e.subject = x.subject))
     from jsonb_to_recordset($2::jsonb) as x(subject text, slot text, due text, quoted float8, detail jsonb)
     on conflict (kind, subject, slot) do nothing returning subject`,
    [PICK_KIND, JSON.stringify(rows)],
  )) as unknown[];
  return got.length;
}

export async function writeBetPicks(sql: Sql, ranked: readonly BetRow[], pictureAt: string | null, now: number): Promise<{ wrote: number; day: string | null }> {
  const done = (await kvGet<{ day: string }>(sql, BETS_DONE_KEY))?.value?.day ?? null;
  const day = snapshotDue(now, pictureAt, done);
  if (!day) return { wrote: 0, day: null };
  const picks = betPicks(ranked);
  const rows: PickInsert[] = picks.map((r, i) => ({
    subject: `bets:${r.venue}:${r.id}`,
    slot: day,
    due: r.closesAt ?? new Date(now + 30 * DAY_MS).toISOString(),
    quoted: r.price,
    detail: { section: "bets", model: MODEL.bets, version: SPECS[r.family].testId, testId: TEST_ID.bets, rank: i + 1, listRank: r.rank, title: r.title, url: r.url, venue: r.venue, id: r.id, eventId: r.eventId, family: r.family, familyState: r.familyState, side: r.side, price: r.price, fee: r.fee, cost: r.cost, chance: r.chance, near: r.near, far: r.far, nearEdge: r.nearEdge, centreEdge: r.centreEdge, ev: r.ev, score: r.score, bid: r.bid, ask: r.ask, quoteAt: r.quoteAt, refAsOf: r.asOf, closesAt: r.closesAt, ...(r.family === "sports" ? { startsAt: r.startsAt ?? null } : {}), sources: { agree: r.sources.agree, of: r.sources.of }, pictureAt, writtenAt: new Date(now).toISOString() },
  }));
  const wrote = await insertPicks(sql, rows);
  // The day is marked done even with no candidate: the snapshot is the list as it stood, empty or not.
  await kvSet(sql, BETS_DONE_KEY, { day, at: new Date(now).toISOString(), candidates: picks.length });
  return { wrote, day };
}

/** The movers and coins picks of every explosive4 record not yet copied: its top rows by chance, written once. */
export async function writeListPicks(sql: Sql, now: number): Promise<number> {
  const recs = (await sql.query(
    `select d.subject, d.slot, d.due_at, d.detail from estimates d where d.kind = $1 and d.subject in ('stocks', 'coins') and d.slot >= $2 and d.graded_at is null
       and not exists (select 1 from estimates p where p.kind = $3 and p.slot = d.slot and p.subject like (case when d.subject = 'stocks' then 'movers:%' else 'coins:%' end))
     order by d.slot limit 12`,
    [E4_DAY_KIND, RECORD_FROM, PICK_KIND],
  )) as Array<Record<string, unknown>>;
  let wrote = 0;
  for (const rec of recs) {
    const day = asJson<E4Day>(rec.detail);
    const section: Section = rec.subject === "stocks" ? "movers" : "coins";
    const top = topOf(day.rows.map((r) => ({ id: r[0], p: r[2], implied: r[3], thr: r[4], barDay: r[5] })), TOP_N[section]);
    wrote += await insertPicks(
      sql,
      top.map((r, i) => ({ subject: `${section}:${r.id}`, slot: String(rec.slot), due: iso(rec.due_at) ?? new Date(now + 20 * DAY_MS).toISOString(), quoted: null, detail: { section, model: MODEL[section], version: day.v, testId: TEST_ID[section], rank: i + 1, id: r.id, p: r.p, implied: r.implied, threshold: r.thr, barDay: r.barDay, scored: day.rows.length, writtenAt: new Date(now).toISOString() } })),
    );
  }
  return wrote;
}

/** The month's top 10 of the picks engine's BUY rows, written once the engine has written the month. */
export async function writeStockPicks(sql: Sql, now: number): Promise<number> {
  const months = (await sql.query(
    `select b.slot from estimates b where b.kind = $1 and b.slot >= $2 and b.graded_at is null and not exists (select 1 from estimates p where p.kind = $3 and p.slot = b.slot and p.subject like 'stocks:%') group by b.slot order by b.slot limit 2`,
    [BUY_KIND, RECORD_FROM_MONTH, PICK_KIND],
  )) as Array<{ slot: string }>;
  let wrote = 0;
  for (const m of months) {
    const rows = (await sql.query(`select subject, quoted, due_at, detail->>'score' as score, detail->>'name' as name, detail->>'place' as place from estimates where kind = $1 and slot = $2`, [BUY_KIND, m.slot])) as Array<Record<string, unknown>>;
    const top = topStocks(rows.map((r) => ({ symbol: String(r.subject), name: String(r.name ?? r.subject), sector: "", close: num(r.quoted), score: num(r.score), place: num(r.place), monthsHeld: 0 })));
    const due = iso(rows[0]?.due_at) ?? new Date(now + 62 * DAY_MS).toISOString();
    wrote += await insertPicks(sql, top.map((b, i) => ({ subject: `stocks:${b.symbol}`, slot: m.slot, due, quoted: b.close, detail: { section: "stocks", model: MODEL.stocks, version: "2026-12-02-picks-engine", testId: TEST_ID.stocks, rank: i + 1, symbol: b.symbol, name: b.name, score: b.score, place: b.place, close: b.close, cost: MONTHLY_COST, writtenAt: new Date(now).toISOString() } })));
  }
  return wrote;
}

// ------------------------------------------------------------------ grading, from stored results only

export async function gradeTopPicks(sql: Sql): Promise<{ bets: number; lists: number; stocks: number }> {
  // Bets: the exchanges' settled result the bets step stored. A bet with no result 30 days after its close is closed unscored.
  const bets = (await sql.query(
    `select e.id, e.detail->>'side' as side, (e.detail->>'cost')::float8 as cost, r.yes, r.reason, e.due_at < now() - interval '30 days' as late
     from estimates e left join bet_results r on r.venue = e.detail->>'venue' and r.id = e.detail->>'id'
     where e.kind = $1 and e.subject like 'bets:%' and e.graded_at is null and e.due_at < now() and (r.yes is not null or e.due_at < now() - interval '30 days') limit 500`,
    [PICK_KIND],
  )) as Array<Record<string, unknown>>;
  for (const b of bets) {
    if (b.yes == null) {
      await sql.query(`update estimates set graded_at = now(), hit = null, outcome = $2::jsonb where id = $1 and graded_at is null`, [b.id, JSON.stringify({ void: true, reason: b.reason ?? "no result stored 30 days after the close" })]);
      continue;
    }
    const yes = b.yes === true;
    const won = (b.side === "yes") === yes;
    const cost = Number(b.cost);
    await sql.query(`update estimates set graded_at = now(), hit = $2, outcome = $3::jsonb where id = $1 and graded_at is null`, [b.id, won, JSON.stringify({ yes, won, result: (won ? 1 : 0) - cost, perDollar: cost > 0 ? ((won ? 1 : 0) - cost) / cost : null })]);
  }
  // Movers and coins: explosive4's own graded record for the same session.
  const lists = (await sql.query(
    `select e.id, e.detail->>'id' as rid, d.outcome from estimates e join estimates d on d.kind = $2 and d.slot = e.slot and d.subject = (case when e.subject like 'movers:%' then 'stocks' else 'coins' end)
     where e.kind = $1 and (e.subject like 'movers:%' or e.subject like 'coins:%') and e.graded_at is null and d.graded_at is not null limit 500`,
    [PICK_KIND, E4_DAY_KIND],
  )) as Array<Record<string, unknown>>;
  for (const l of lists) {
    const o = l.outcome == null ? null : asJson<Partial<E4Outcome> & { noPrice?: boolean }>(l.outcome);
    const big = o && !o.noPrice ? o.big?.[String(l.rid)] : undefined;
    await sql.query(`update estimates set graded_at = now(), hit = $2, outcome = $3::jsonb where id = $1 and graded_at is null`, [l.id, big == null ? null : big === 1, JSON.stringify(big == null ? { noPrice: true } : { big })]);
  }
  // Stocks to own: the picks engine's graded BUY row for the same stock and month.
  const stocks = (await sql.query(
    `select e.id, b.outcome from estimates e join estimates b on b.kind = $2 and b.slot = e.slot and b.subject = e.detail->>'symbol'
     where e.kind = $1 and e.subject like 'stocks:%' and e.graded_at is null and b.graded_at is not null limit 200`,
    [PICK_KIND, BUY_KIND],
  )) as Array<Record<string, unknown>>;
  for (const s of stocks) {
    const o = s.outcome == null ? null : asJson<{ ret?: number; yard?: number; noPrice?: boolean }>(s.outcome);
    const ok = o && !o.noPrice && typeof o.ret === "number" && typeof o.yard === "number";
    await sql.query(`update estimates set graded_at = now(), hit = $2, outcome = $3::jsonb where id = $1 and graded_at is null`, [s.id, ok ? (o.ret as number) - MONTHLY_COST > (o.yard as number) : null, JSON.stringify(ok ? { ret: o.ret, yard: o.yard, net: (o.ret as number) - MONTHLY_COST, gap: (o.ret as number) - MONTHLY_COST - (o.yard as number) } : { noPrice: true })]);
  }
  return { bets: bets.length, lists: lists.length, stocks: stocks.length };
}

// ------------------------------------------------------------------ the records

export async function sectionRecords(sql: Sql, now: number): Promise<SectionRecord[]> {
  // algo26: where each pick on a game stood against its start, from stored times only.
  const lines = await newestLines(sql).catch(() => new Map<string, string>());
  const betRows = ((await sql.query(`select subject, slot, made_at, detail, outcome, to_char(graded_at at time zone 'UTC', 'YYYY-MM-DD') as graded_on from estimates where kind = $1 and subject like 'bets:%' order by slot`, [PICK_KIND])) as Array<Record<string, unknown>>).map((r): BetPickRow => {
    const d = asJson<Record<string, unknown>>(r.detail);
    const o = r.outcome == null ? null : asJson<{ yes?: boolean; void?: boolean }>(r.outcome);
    return { key: String(r.subject), slot: String(r.slot), first: d.first === true, side: d.side === "no" ? "no" : "yes", cost: Number(d.cost), chance: Number(d.chance), nearEdge: Number(d.nearEdge), centreEdge: Number(d.centreEdge), closesAt: (d.closesAt as string) ?? null, yes: o && !o.void && typeof o.yes === "boolean" ? o.yes : null, gradedOn: r.graded_on == null ? null : String(r.graded_on), ...(d.family === "sports" ? { start: startState({ venue: String(d.venue), id: String(d.id), stated: [iso(d.startsAt)], line: lines.get(`${d.venue}|${d.id}`) ?? null }, Date.parse(iso(r.made_at) ?? "")) } : {}) };
  });
  const list = async (section: "movers" | "coins"): Promise<ListSession[]> => {
    const rows = (await sql.query(
      `select d.slot, d.detail, d.outcome from estimates d where d.kind = $1 and d.subject = $2 and d.slot >= $3 and exists (select 1 from estimates p where p.kind = $4 and p.slot = d.slot and p.subject like $5) order by d.slot`,
      [E4_DAY_KIND, section === "movers" ? "stocks" : "coins", RECORD_FROM, PICK_KIND, `${section}:%`],
    )) as Array<Record<string, unknown>>;
    return rows.map((r) => {
      const rec = asJson<E4Day>(r.detail);
      const o = r.outcome == null ? null : asJson<Partial<E4Outcome> & { noPrice?: boolean }>(r.outcome);
      const graded = !!o && !o.noPrice && !!o.big;
      return { day: String(r.slot), graded, rows: rec.rows.map((x) => ({ id: x[0], p: x[2], hit: graded ? (o!.big![x[0]] ?? null) : null })) };
    });
  };
  const monthRows = (await sql.query(`select slot, outcome from estimates where kind = $1 and subject like 'stocks:%' order by slot`, [PICK_KIND])) as Array<Record<string, unknown>>;
  const allBuy = (await sql.query(`select slot, count(*)::int as n, count(*) filter (where hit)::int as beat from estimates where kind = $1 and graded_at is not null and hit is not null and slot >= $2 group by slot`, [BUY_KIND, RECORD_FROM_MONTH])) as Array<Record<string, unknown>>;
  const months = new Map<string, MonthRow>();
  for (const r of monthRows) {
    const m = months.get(String(r.slot)) ?? { month: String(r.slot), rets: [], yard: null };
    const o = r.outcome == null ? null : asJson<{ ret?: number; yard?: number; noPrice?: boolean }>(r.outcome);
    m.rets.push(o && !o.noPrice && typeof o.ret === "number" ? o.ret : null);
    if (o && typeof o.yard === "number") m.yard = o.yard;
    months.set(m.month, m);
  }
  for (const a of allBuy) {
    const m = months.get(String(a.slot));
    if (m) m.allBeat = { n: Number(a.n), beat: Number(a.beat) };
  }
  const out: SectionRecord[] = [];
  // algo12: each section is judged once; its first verdict (after the family step) stands.
  for (const rec of applySectionRule([betsRecord(betRows, now), listRecord("movers", await list("movers"), now), monthlyRecord([...months.values()], now), listRecord("coins", await list("coins"), now)])) out.push(await keepVerdict(sql, rec.testId, rec, (x) => x.state !== "collecting"));
  return out;
}

// ------------------------------------------------------------------ the step and the page's read

export async function buildView(sql: Sql, now: number): Promise<{ view: TopPicksView; ranked: BetRow[]; pictureAt: string | null }> {
  const e4 = (await kvGet<E4View>(sql, E4_VIEW_KEY).catch(() => null))?.value ?? null;
  const [bets, prices, movers, stocks, records, tally] = await Promise.all([
    buildBets(sql, now),
    buildPrices(sql, now),
    buildMovers(sql, e4, now),
    buildStocks(sql, now),
    sectionRecords(sql, now).catch(() => [] as SectionRecord[]),
    kvGet<E4Tally>(sql, E4_TALLY_KEY).catch(() => null),
  ]);
  const best = await import("./best-bets.server.ts").then(async (m) => m.withRecords(await m.buildBest(sql, bets.ranked, now), await m.bestRecords(sql, now).catch(() => []))).catch(async () => (await import("./best-bets.ts")).emptyBestBets(now, "The best-bets list could not be worked out just now."));
  const today = new Date(now).toISOString().slice(0, 10);
  const written = ((await sql.query(`select subject from estimates where kind = $1 and slot = $2 and subject like 'bets:%'`, [PICK_KIND, today]).catch(() => [])) as Array<{ subject: string }>).map((r) => r.subject.slice(5));
  const view: TopPicksView = { v: 1, builtAt: new Date(now).toISOString(), bets: { ...bets.part, writtenToday: written }, best, prices, movers, coins: buildCoins(e4), stocks, records, others: { families: bets.families, e4: tally?.value ?? null } };
  return { view, ranked: bets.ranked, pictureAt: bets.pictureAt };
}

/** One run of the step: write today's picks once, grade what has settled, keep the page's picture. Never throws for a missing input. */
export async function runTopPicks(sql: Sql, now = Date.now()): Promise<string> {
  const first = await buildView(sql, now);
  const wroteBets = await writeBetPicks(sql, first.ranked, first.pictureAt, now).catch(() => ({ wrote: 0, day: null }));
  const wroteLists = await writeListPicks(sql, now).catch(() => 0);
  const wroteStocks = await writeStockPicks(sql, now).catch(() => 0);
  const graded = await gradeTopPicks(sql).catch(() => ({ bets: 0, lists: 0, stocks: 0 }));
  // Best bets right now: the day's list as shown is written once, and written rows are graded as their bets settle.
  const bestMod = await import("./best-bets.server.ts");
  const wroteBest = await bestMod.writeBestPicks(sql, first.view.best, now).catch(() => ({ wrote: 0, day: null }));
  const gradedBest = await bestMod.gradeBestPicks(sql).catch(() => 0);
  // The picture is rebuilt only when something it shows changed; otherwise the first build is kept.
  const changed = wroteBets.wrote + wroteLists + wroteStocks + graded.bets + graded.lists + graded.stocks + wroteBest.wrote + gradedBest > 0;
  const view = changed ? (await buildView(sql, now)).view : first.view;
  await kvSet(sql, VIEW_KEY, view);
  return `picks: ${view.bets.candidates} bet candidates of ${view.bets.ranked} ranked, ${view.prices.pairs} matched questions, ${view.movers.rows.length} movers, ${view.stocks.rows.length} monthly stocks, ${view.coins.rows.length} coins; wrote ${wroteBets.wrote} bets${wroteBets.day ? ` (snapshot ${wroteBets.day})` : ""}, ${wroteLists} list, ${wroteStocks} monthly; graded ${graded.bets + graded.lists + graded.stocks}`;
}

/** The page's read: the kept picture; built on the spot (nothing written) when none is kept yet or it is over an hour old. */
export async function readTopPicks(sql: Sql, now = Date.now()): Promise<TopPicksView> {
  return (await readTopPicksTimed(sql, now)).view;
}

/**
 * tabs35: the same read, saying which way it went and how long each step took, so a slow What to buy page (buy/record
 * settled at 4.3-6.5 s in the live check) can be told apart: a kept picture read in milliseconds, or a rebuild.
 * `clock` is injected by tests.
 */
export async function readTopPicksTimed(sql: Sql, now = Date.now(), clock: () => number = () => performance.now()): Promise<{ view: TopPicksView; source: "kept" | "built"; keptMs: number; buildMs: number | null }> {
  const t0 = clock();
  const kept = await kvGet<TopPicksView>(sql, VIEW_KEY).catch(() => null);
  const keptMs = clock() - t0;
  if (kept?.value?.v === 1 && kept.value.best && kept.at && now - Date.parse(kept.at) < 3600_000) return { view: kept.value, source: "kept", keptMs, buildMs: null };
  const t1 = clock();
  const view = (await buildView(sql, now)).view;
  return { view, source: "built", keptMs, buildMs: clock() - t1 };
}

/** A Server-Timing header value for that read: "kv;dur=4.1, build;desc=\"built\";dur=2310.0" (shown in a browser's tools, kept by the live check). */
export function picksTimingHeader(read: { source: "kept" | "built"; keptMs: number; buildMs: number | null }, dbMs: number): string {
  const ms = (x: number) => (Number.isFinite(x) && x >= 0 ? x : 0).toFixed(1);
  const parts = [`db;dur=${ms(dbMs)}`, `kv;desc="${read.source}";dur=${ms(read.keptMs)}`];
  if (read.buildMs != null) parts.push(`build;dur=${ms(read.buildMs)}`);
  return parts.join(", ");
}

/** The market page's strip for one stock: the same stored facts, a 10-session window. */
export async function riskStripFor(sql: Sql, symbol: string, now = Date.now()): Promise<RiskItem[]> {
  const s = symbol.trim().toUpperCase();
  if (!/^[A-Z0-9.-]{1,12}$/.test(s)) return [];
  return (await stockRiskFor(sql, [s], nyDay(now), 10, now)).get(s) ?? [];
}

export type { Arm, RefInput };
