// bets14: the job of the bet-stance trade (register 2026-12-23-bets14-stance-first-seen-history and -forward). Store
// only and inside the database window: sent_bet_stance, sent_links, bets (category), bet_ticks, bet_snaps, bet_marks,
// bet_results, bet_stance_paper and kv. No exchange or other host is asked, and no order of any kind is placed: a paper
// row is a stored row only. Served by /api/bets14?mode=stance (bets-grade.yml, after the maker recorder).
//
// Each call:
//   1. HISTORY, once: when kv bets14-stance-history-v2 is empty (v1 was written on zero rows: amendment 2026-12-23-bets14-stance-model-key-amendment), scores every unit with T before the registration time
//      whose exit is known, and keeps the answer there (written once, never rewritten). Later calls return the kept one.
//   2. FORWARD: writes a paper row for each unit with T from 2026-12-24 whose entry quote is stored (or its drop
//      reason), grades open rows once their exit is stored or their market settled, and keeps a running tally (kv
//      bets14-stance-tally) for the bet cards. On or after the judge day, judges once (kv bets14-stance-forward-judged).
// dry=1 reads only and prints counts: no return, entry price or exit is computed or printed, nothing is written.
import type { Sql } from "@/lib/db";
import { CLAIM_VERSION, IDS, MODEL, RULE, dayOf, firstQuote, scoreAll, scoreCell, tradeOf, unitKey, unitsOf, type CellScore, type Quote, type QuoteFrom, type Scored, type StanceRow, type Trade, type Unit } from "./stance-edge.ts";

export const KEYS = { history: "bets14-stance-history-v2", tally: "bets14-stance-tally", judged: "bets14-stance-forward-judged" } as const;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const num = (x: unknown): number | null => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const iso = (ms: number) => new Date(ms).toISOString();

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [key])) as unknown as Array<{ value: unknown }>;
  return row ? asJson<T>(row.value) : null;
}
/** Written once: a second write of the same key is ignored. */
async function kvOnce(sql: Sql, key: string, value: unknown): Promise<boolean> {
  const rows = (await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing returning key`, [key, JSON.stringify(value)])) as unknown as unknown[];
  return rows.length > 0;
}
async function kvPut(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
}

/** The model's yes/no stances with the time the site could have known each (T = the later of first seen and scored). */
export const STANCE_SQL = `select s.venue, s.event_id, s.outcome_id, s.news_id, s.stance,
    extract(epoch from l.first_seen) * 1000 as seen, extract(epoch from s.scored_at) * 1000 as scored, coalesce(b.category, '') as category
  from sent_bet_stance s
  join sent_links l on l.venue = s.venue and l.event_id = s.event_id and l.news_id = s.news_id
  left join bets b on b.venue = s.venue and b.id = s.outcome_id
  where s.model = $1 and s.claim_version = $2 and s.stance in ('yes', 'no') and s.outcome_id <> ''
    and greatest(l.first_seen, s.scored_at) >= $3::timestamptz and greatest(l.first_seen, s.scored_at) < $4::timestamptz`;

export async function readStances(sql: Sql, from: number, before: number): Promise<StanceRow[]> {
  const raw = (await sql.query(STANCE_SQL, [MODEL, CLAIM_VERSION, iso(Math.max(0, from)), iso(before)])) as unknown as Array<Record<string, unknown>>;
  const out: StanceRow[] = [];
  for (const r of raw) {
    const seen = num(r.seen);
    if (seen == null) continue;
    out.push({ venue: String(r.venue), event: String(r.event_id), outcome: String(r.outcome_id), news: String(r.news_id), stance: r.stance === "yes" ? "yes" : r.stance === "no" ? "no" : "neutral", seen, scored: num(r.scored) ?? seen, category: String(r.category ?? "") });
  }
  return out;
}

/** Every stored quote of the given outcome markets between two times, oldest first, and their stored results. */
export async function readQuotes(sql: Sql, keys: ReadonlyArray<{ venue: string; id: string }>, from: number, to: number): Promise<{ quotes: Map<string, Quote[]>; results: Map<string, boolean | null> }> {
  const quotes = new Map<string, Quote[]>();
  const results = new Map<string, boolean | null>();
  const add = (k: string, q: Quote) => {
    if (!quotes.has(k)) quotes.set(k, []);
    quotes.get(k)!.push(q);
  };
  const uniq = [...new Map(keys.map((k) => [`${k.venue}|${k.id}`, k])).values()];
  for (let i = 0; i < uniq.length; i += 500) {
    const part = uniq.slice(i, i + 500);
    const venues = part.map((k) => k.venue);
    const ids = part.map((k) => k.id);
    const args = [venues, ids, iso(from), iso(to)];
    const ticks = (await sql.query(`select t.venue, t.id, extract(epoch from t.at) * 1000 as at, t.bid, t.ask, t.bid_size, t.ask_size from bet_ticks t join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = t.venue and k.id = t.id where t.at >= $3::timestamptz and t.at <= $4::timestamptz`, args)) as unknown as Array<Record<string, unknown>>;
    for (const t of ticks) add(`${t.venue}|${t.id}`, { at: Number(t.at), bid: num(t.bid), ask: num(t.ask), bidSize: num(t.bid_size), askSize: num(t.ask_size), from: "tick" });
    const snaps = (await sql.query(`select s.venue, s.id, extract(epoch from s.at) * 1000 as at, s.bid, s.ask from bet_snaps s join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = s.venue and k.id = s.id where s.at >= $3::timestamptz and s.at <= $4::timestamptz`, args)) as unknown as Array<Record<string, unknown>>;
    for (const s of snaps) add(`${s.venue}|${s.id}`, { at: Number(s.at), bid: num(s.bid), ask: num(s.ask), bidSize: null, askSize: null, from: "snap" });
    const marks = (await sql.query(`select m.venue, m.id, extract(epoch from coalesce(m.marked_at, (m.day + 1)::timestamptz)) * 1000 as at, m.bid, m.ask from bet_marks m join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = m.venue and k.id = m.id where m.day >= ($3::timestamptz)::date - 1 and m.day <= ($4::timestamptz)::date`, args)) as unknown as Array<Record<string, unknown>>;
    for (const m of marks) add(`${m.venue}|${m.id}`, { at: Number(m.at), bid: num(m.bid), ask: num(m.ask), bidSize: null, askSize: null, from: "mark" });
    const res = (await sql.query(`select r.venue, r.id, r.yes from bet_results r join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = r.venue and k.id = r.id`, [venues, ids])) as unknown as Array<{ venue: string; id: string; yes: boolean | null }>;
    for (const r of res) results.set(`${r.venue}|${r.id}`, r.yes == null ? null : r.yes === true);
  }
  for (const qs of quotes.values()) qs.sort((a, b) => a.at - b.at || (a.from === "tick" ? -1 : b.from === "tick" ? 1 : 0));
  return { quotes, results };
}

export type HistoryAnswer = { registerId: string; scoredAt: string; before: string; model: string; claimVersion: number; scored: Scored };

/** The history, scored once and kept; later calls return the kept answer. */
export async function historyOnce(sql: Sql, now: number, opts: { dry?: boolean } = {}): Promise<{ already: boolean; answer: HistoryAnswer | null; note: string }> {
  const kept = await kvGet<HistoryAnswer>(sql, KEYS.history);
  if (kept) return { already: true, answer: kept, note: `history scored once at ${kept.scoredAt}; kept, not re-scored` };
  const rows = await readStances(sql, 0, RULE.historyBefore);
  const units = unitsOf(rows, -Infinity, RULE.historyBefore);
  if (opts.dry) {
    const events = new Set(units.map((u) => `${u.venue}|${u.event}`)).size;
    const byVenue = units.reduce<Record<string, number>>((m, u) => ((m[u.venue] = (m[u.venue] ?? 0) + 1), m), {});
    return { already: false, answer: null, note: `dry run: history not scored yet; ${rows.length} yes/no stances, ${units.length} units (${Object.entries(byVenue).map(([v, n]) => `${v} ${n}`).join(", ") || "none"}) on ${events} events would be scored` };
  }
  const minT = units.length ? units[0].known : now;
  const { quotes, results } = await readQuotes(sql, units.map((u) => ({ venue: u.venue, id: u.outcome })), minT, Math.min(now, RULE.historyBefore + RULE.entryWithinMs + RULE.exitWithinMs + 3_600_000));
  const scored = scoreAll(units, (v, o) => quotes.get(`${v}|${o}`) ?? [], (v, o) => results.get(`${v}|${o}`) ?? null, now, rows.length);
  const answer: HistoryAnswer = { registerId: IDS.history, scoredAt: iso(now), before: iso(RULE.historyBefore), model: MODEL, claimVersion: CLAIM_VERSION, scored };
  const wrote = await kvOnce(sql, KEYS.history, answer);
  if (!wrote) {
    const other = await kvGet<HistoryAnswer>(sql, KEYS.history);
    return { already: true, answer: other, note: "history was scored by another call at the same moment; that answer is kept" };
  }
  return { already: false, answer, note: `history scored once now: ${scored.units} units, ${scored.cells.map((c) => `${c.cell} ${c.units}`).join(", ")}` };
}

// ------------------------------------------------------------------ the forward record

type PaperRow = {
  venue: string; event_id: string; outcome_id: string; day: string; known_at: number; news_id: string; side: "yes" | "no"; category: string; state: string;
  entry_at: number | null; entry_from: string | null; entry_bid: number | null; entry_ask: number | null; entry_bid_size: number | null; entry_ask_size: number | null;
  exit_at: number | null; exit_bid: number | null; exit_ask: number | null; settled_yes: boolean | null;
};

const PAPER_COLS = `venue, event_id, outcome_id, day::text as day, extract(epoch from known_at) * 1000 as known_at, news_id, side, category, state,
  extract(epoch from entry_at) * 1000 as entry_at, entry_from, entry_bid, entry_ask, entry_bid_size, entry_ask_size,
  extract(epoch from exit_at) * 1000 as exit_at, exit_bid, exit_ask, settled_yes`;

function paperOf(r: Record<string, unknown>): PaperRow {
  return {
    venue: String(r.venue), event_id: String(r.event_id), outcome_id: String(r.outcome_id), day: String(r.day).slice(0, 10), known_at: Number(r.known_at), news_id: String(r.news_id), side: r.side === "no" ? "no" : "yes", category: String(r.category ?? ""), state: String(r.state),
    entry_at: num(r.entry_at), entry_from: r.entry_from == null ? null : String(r.entry_from), entry_bid: num(r.entry_bid), entry_ask: num(r.entry_ask), entry_bid_size: num(r.entry_bid_size), entry_ask_size: num(r.entry_ask_size),
    exit_at: num(r.exit_at), exit_bid: num(r.exit_bid), exit_ask: num(r.exit_ask), settled_yes: r.settled_yes == null ? null : r.settled_yes === true,
  };
}

const unitOfPaper = (p: PaperRow): Unit => ({ venue: p.venue, event: p.event_id, outcome: p.outcome_id, day: p.day, known: p.known_at, news: p.news_id, side: p.side, category: p.category });

/** A graded paper row's trade, rebuilt from its stored entry and exit quotes (so the placebo can swap the side). */
export function tradeOfPaper(p: PaperRow): Trade | null {
  if (p.state !== "graded" || p.entry_at == null) return null;
  const qs: Quote[] = [{ at: p.entry_at, bid: p.entry_bid, ask: p.entry_ask, bidSize: p.entry_bid_size, askSize: p.entry_ask_size, from: (p.entry_from as QuoteFrom) ?? "mark" }];
  if (p.exit_at != null) qs.push({ at: p.exit_at, bid: p.exit_bid, ask: p.exit_ask, bidSize: null, askSize: null, from: "mark" });
  const r = tradeOf(unitOfPaper(p), qs, p.exit_at != null ? null : p.settled_yes, Number.POSITIVE_INFINITY);
  return "trade" in r ? r.trade : null;
}

export type ForwardTally = { at: string; written: number; graded: number; waiting: number; dropped: Record<string, number>; kalshi: Pick<CellScore, "units" | "events" | "meanCents" | "t"> | null; polymarket: Pick<CellScore, "units" | "events" | "meanCents" | "t"> | null; firstGrade: string | null; judgeOn: string };

export type ForwardRun = { written: number; graded: number; droppedNow: number; waiting: number; judgedNow: boolean; tally: ForwardTally | null; note: string };

export async function forwardStep(sql: Sql, now: number, opts: { dry?: boolean } = {}): Promise<ForwardRun> {
  if (now < RULE.forwardFrom) {
    return { written: 0, graded: 0, droppedNow: 0, waiting: 0, judgedNow: false, tally: null, note: `forward record starts with stories scored on or after ${iso(RULE.forwardFrom)}; nothing to write yet` };
  }
  const rows = await readStances(sql, RULE.forwardFrom, now);
  const units = unitsOf(rows, RULE.forwardFrom, now);
  const papers = ((await sql.query(`select ${PAPER_COLS} from bet_stance_paper`)) as unknown as Array<Record<string, unknown>>).map(paperOf);
  const have = new Set(papers.map((p) => unitKey(unitOfPaper(p))));
  const fresh = units.filter((u) => !have.has(unitKey(u)));
  const open = papers.filter((p) => p.state === "open");
  if (opts.dry) {
    return { written: 0, graded: 0, droppedNow: 0, waiting: open.length, judgedNow: false, tally: null, note: `dry run, nothing written: ${units.length} forward units, ${fresh.length} without a paper row yet, ${open.length} open rows waiting for their exit` };
  }
  const keys = [...fresh.map((u) => ({ venue: u.venue, id: u.outcome })), ...open.map((p) => ({ venue: p.venue, id: p.outcome_id }))];
  const minAt = Math.min(now, ...fresh.map((u) => u.known), ...open.map((p) => p.entry_at ?? now));
  const { quotes, results } = keys.length ? await readQuotes(sql, keys, minAt, now) : { quotes: new Map<string, Quote[]>(), results: new Map<string, boolean | null>() };
  let written = 0;
  let droppedNow = 0;
  for (const u of fresh) {
    const qs = quotes.get(`${u.venue}|${u.outcome}`) ?? [];
    const e = firstQuote(qs, u.known, u.known + RULE.entryWithinMs);
    if (!e && u.known + RULE.entryWithinMs > now) continue; // its entry window is still open
    const state = e ? "open" : "no entry quote";
    if (!e) droppedNow++;
    const ins = (await sql.query(
      `insert into bet_stance_paper (venue, event_id, outcome_id, day, known_at, news_id, side, category, state, entry_at, entry_from, entry_bid, entry_ask, entry_bid_size, entry_ask_size)
       values ($1, $2, $3, $4::date, $5::timestamptz, $6, $7, $8, $9, $10::timestamptz, $11, $12, $13, $14, $15) on conflict do nothing returning venue`,
      [u.venue, u.event, u.outcome, u.day, iso(u.known), u.news, u.side, u.category, state, e ? iso(e.at) : null, e?.from ?? null, e?.bid ?? null, e?.ask ?? null, e?.bidSize ?? null, e?.askSize ?? null],
    )) as unknown as unknown[];
    if (ins.length && e) {
      written++;
      open.push({ venue: u.venue, event_id: u.event, outcome_id: u.outcome, day: u.day, known_at: u.known, news_id: u.news, side: u.side, category: u.category, state: "open", entry_at: e.at, entry_from: e.from, entry_bid: e.bid, entry_ask: e.ask, entry_bid_size: e.bidSize, entry_ask_size: e.askSize, exit_at: null, exit_bid: null, exit_ask: null, settled_yes: null });
    }
  }
  let graded = 0;
  let waiting = 0;
  for (const p of open) {
    if (p.entry_at == null) continue;
    const qs = quotes.get(`${p.venue}|${p.outcome_id}`) ?? [];
    const x = firstQuote(qs, p.entry_at + RULE.holdMs, p.entry_at + RULE.exitWithinMs);
    const res = results.get(`${p.venue}|${p.outcome_id}`) ?? null;
    if (x || res != null) {
      const settled = !x;
      const t = tradeOfPaper({ ...p, state: "graded", exit_at: x?.at ?? null, exit_bid: x?.bid ?? null, exit_ask: x?.ask ?? null, settled_yes: settled ? res : null });
      const leg = t ? (p.side === "yes" ? t.yes : t.no) : null;
      await sql.query(
        `update bet_stance_paper set state = 'graded', exit_at = $6::timestamptz, exit_bid = $7, exit_ask = $8, settled_yes = $9, net = $10, graded_at = now()
         where venue = $1 and event_id = $2 and outcome_id = $3 and day = $4::date and news_id = $5 and state = 'open'`,
        [p.venue, p.event_id, p.outcome_id, p.day, p.news_id, x ? iso(x.at) : null, x?.bid ?? null, x?.ask ?? null, settled ? res : null, leg?.net ?? null],
      );
      graded++;
    } else if (p.entry_at + RULE.exitWithinMs <= now) {
      await sql.query(`update bet_stance_paper set state = 'no exit', graded_at = now() where venue = $1 and event_id = $2 and outcome_id = $3 and day = $4::date and news_id = $5 and state = 'open'`, [p.venue, p.event_id, p.outcome_id, p.day, p.news_id]);
      droppedNow++;
    } else waiting++;
  }
  // The running tally (no verdict), and the judgement once on the judge day.
  const all = ((await sql.query(`select ${PAPER_COLS} from bet_stance_paper`)) as unknown as Array<Record<string, unknown>>).map(paperOf);
  const trades = all.map(tradeOfPaper).filter((t): t is Trade => t != null);
  const cellOf = (venue: string, judged: boolean) => scoreCell(venue === "kalshi" ? "K24" : "P24", trades.filter((t) => t.unit.venue === venue && (!judged || t.unit.known < RULE.forwardLastT)), judged ? {} : { draws: 0 });
  const short = (c: CellScore) => ({ units: c.units, events: c.events, meanCents: c.meanCents, t: c.t });
  const dropped = all.reduce<Record<string, number>>((m, p) => (p.state === "open" || p.state === "graded" ? m : ((m[p.state] = (m[p.state] ?? 0) + 1), m)), {});
  const firstEntry = all.filter((p) => p.entry_at != null).reduce<number | null>((m, p) => (m == null || (p.entry_at as number) < m ? (p.entry_at as number) : m), null);
  const tally: ForwardTally = {
    at: iso(now),
    written: all.length,
    graded: trades.length,
    waiting: all.filter((p) => p.state === "open").length,
    dropped,
    kalshi: trades.some((t) => t.unit.venue === "kalshi") ? short(cellOf("kalshi", false)) : null,
    polymarket: trades.some((t) => t.unit.venue === "polymarket") ? short(cellOf("polymarket", false)) : null,
    firstGrade: firstEntry == null ? null : dayOf(firstEntry + RULE.holdMs),
    judgeOn: RULE.judgeOn,
  };
  await kvPut(sql, KEYS.tally, tally);
  let judgedNow = false;
  if (dayOf(now) >= RULE.judgeOn && !(await kvGet(sql, KEYS.judged))) {
    judgedNow = await kvOnce(sql, KEYS.judged, { registerId: IDS.forward, judgedAt: iso(now), cells: [cellOf("kalshi", true), cellOf("polymarket", true)], dropped });
  }
  return { written, graded, droppedNow, waiting, judgedNow, tally, note: `forward: ${written} written, ${graded} graded, ${droppedNow} dropped, ${waiting} waiting; ${tally.graded} graded in all` };
}

export type StanceJobRun = { ok: true; ran: boolean; dry: boolean; history: { already: boolean; note: string; answer: HistoryAnswer | null }; forward: ForwardRun; note: string };

export async function runStanceJob(sql: Sql, opts: { now?: number; dry?: boolean } = {}): Promise<StanceJobRun> {
  const now = opts.now ?? Date.now();
  const dry = opts.dry === true;
  const history = await historyOnce(sql, now, { dry });
  // A forward step that fails (for example before migration 0351 is applied) leaves the history answer standing.
  const forward = await forwardStep(sql, now, { dry }).catch((error: unknown): ForwardRun => ({ written: 0, graded: 0, droppedNow: 0, waiting: 0, judgedNow: false, tally: null, note: `forward step failed: ${error instanceof Error ? error.message : "unknown"}` }));
  return { ok: true, ran: !dry, dry, history, forward, note: `${dry ? "dry run, nothing written: " : ""}${history.note}; ${forward.note}` };
}

/** What the bet cards and the edge table read: the kept history figures and the running tally. Store only. */
export async function stanceRecordRead(sql: Sql): Promise<{ history: HistoryAnswer | null; tally: ForwardTally | null }> {
  const [history, tally] = await Promise.all([kvGet<HistoryAnswer>(sql, KEYS.history).catch(() => null), kvGet<ForwardTally>(sql, KEYS.tally).catch(() => null)]);
  return { history, tally };
}
