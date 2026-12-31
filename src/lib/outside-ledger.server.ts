import { observeOutside } from "@/lib/outside-observe.server";
import type { Sql } from "@/lib/db";
import { READERS } from "@/lib/outside/readers";
import type { OutsideQuestion, OutsideRead } from "@/lib/outside/types";
import { admitMark } from "@/lib/outside-ledger";
import { beforeStart, BOOK_SOURCES, isBookSource, questionStart } from "@/lib/game-start";
import { hasColumn } from "@/lib/game-start.server";
import { missId, orderOutside, pipeline, seenKey, SKIP } from "@/lib/outside-collect";
import { family, NAMES, recordBuilder, type Mark, type OutsideGap, type OutsideRecord } from "@/lib/outside-record";
import type { Prediction, PredictInput } from "@/lib/predict";
import type { RowQuote } from "@/lib/favourite-quote";

/** The most questions one run may take on; the time budget usually ends a run first. */
const PER_RUN = 150;
/** Kalshi questions read live in one run of the collector: a run comes every fifteen minutes. */
const KALSHI_PER_RUN = 10;
/** Candidate questions looked at per run, in pages of searchQuestions (fifty to a page): the most traded and the soonest closing. */
const VOLUME_PAGES = 15;
const CLOSING_PAGES = 6;
/** Questions whose outside sources are read at the same time, while the next one is asked of its exchange. */
const READ_WIDTH = 6;
/** The longest any one question's sources are waited for. */
const READ_WAIT_MS = 12000;

/** Waits for a promise for at most `ms`, then gives `fallback`; the timer is cleared either way. */
function capped<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p.catch(() => fallback), new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), Math.max(0, ms)); })]).finally(() => clearTimeout(timer));
}

/**
 * One pass of the forward record (2026-12-02-outside-forward): takes questions closing in the next fourteen days that
 * have not been asked about today (never-read ones first, closing soonest first; then the most traded), reads each
 * one live from its exchange (quotes and rules), asks the outside readers that could apply to it, and writes down
 * each chance a source implies beside the bid and ask of that moment. Rows are never edited.
 *
 * The exchanges are asked one question at a time; the outside sources for several questions are read meanwhile,
 * through one shared memory of source pages (src/lib/fetch-memo.ts), so a feed read for one question is not fetched
 * again for the next. The run stops starting new questions when its share of the time is nearly spent.
 */
export async function markOutside(sql: Sql, deadline = Date.now() + 30000): Promise<string> {
  const started = Date.now();
  const { OUTSIDE_RUN_MS } = await import("@/lib/function-limits");
  const end = Math.min(deadline, started + OUTSIDE_RUN_MS);
  // Each question takes an exchange request and up to twelve seconds of outside sources: with less left, wait for the next run.
  if (end - started < 16000) return "outside: skipped, too little time left in this run";
  const { searchQuestions, claim } = await import("@/lib/bets.server");
  // Two nudges at once would ask the same questions twice; the second stands down.
  if (!(await claim(sql, "outside-run", 4))) return "outside: a run is already going";
  const { betDetail } = await import("@/lib/bet-detail.server");
  const { readersFor } = await import("@/lib/outside-prefilter");
  const { withFetchMemo, outsideMemo } = await import("@/lib/fetch-memo");
  const seenToday = new Set((await sql<{ venue: string; event_id: string }>`select venue, event_id from outside_seen where day = current_date`).map((r) => seenKey(r.venue, r.event_id)));
  // Candidates: the most traded, then the soonest closing. Listing stops early if it is eating the run's time.
  const rows: Array<{ venue: string; key: string; closesAt: string | null; volumeDay: number }> = [];
  const listUntil = started + Math.min(15000, (end - started) / 4);
  for (const [sort, pages] of [["volume", VOLUME_PAGES], ["closing", CLOSING_PAGES]] as const) {
    // All of a list's pages come in one read of the stored bets (they used to be asked for fifty at a time, one pass
    // over every open bet per page); the outcomes under each question are not needed here.
    if (Date.now() >= listUntil) break;
    const found = await searchQuestions(sql, { offset: 0, decided: true, floor: "any", sort }, { pageSize: pages * 50, outcomes: false });
    rows.push(...found.rows.map((q) => ({ venue: q.venue, key: q.key, closesAt: q.closesAt, volumeDay: q.volumeDay })));
  }
  // Which candidates were read on some earlier day (misses do not count as reads).
  const keys = [...new Set(rows.map((r) => r.key))];
  const everRead = new Set<string>();
  if (keys.length) {
    const prior = (await sql.query(`select distinct venue, event_id from outside_seen where event_id = any($1::text[])`, [keys])) as unknown as Array<{ venue: string; event_id: string }>;
    for (const r of prior) everRead.add(seenKey(r.venue, r.event_id));
  }
  // Each Kalshi question costs that exchange one request (audit15: the page-only extras, a month of candles and the
  // book, are no longer read for it), and Kalshi refuses bursts: only a few are read per run.
  // Polymarket questions fill the rest of the run. Kalshi questions left out keep their turn for a later run.
  let kalshiTaken = 0;
  const picked = orderOutside(rows, seenToday, everRead, Date.now(), PER_RUN * 3)
    .filter((c) => c.venue !== "kalshi" || ++kalshiTaken <= KALSHI_PER_RUN)
    .slice(0, PER_RUN);
  if (!picked.length) return "outside: every question asked today";
  // audit17: the picked Kalshi questions' markets in one read (60 tickers a request) instead of one request each; a
  // question the batch did not fully answer asks on its own inside betDetail, as before.
  const { detailTickers, readKalshiBatch } = await import("@/lib/bet-detail.server");
  const kalshiKeys = picked.filter((q) => q.venue === "kalshi").map((q) => q.key);
  const tickers = kalshiKeys.length ? await detailTickers(sql, kalshiKeys).catch(() => new Map<string, string[]>()) : new Map<string, string[]>();
  const pre = tickers.size ? await readKalshiBatch(sql, [...tickers.values()].flat(), Math.min(Date.now() + 8000, end - 14000)).catch(() => undefined) : undefined;
  // An exchange that refused a request is not asked again this run; its questions keep their turn for a later run.
  const refused = new Set<string>();
  let asked = 0;
  let written = 0;
  // algo26: the game's start goes in with its line; the column arrives by migration 0378 and is left out until then.
  const starts = await hasColumn(sql, "outside_marks", "starts_at").catch(() => false);
  const done = await pipeline<(typeof picked)[number], { detail: Awaited<ReturnType<typeof betDetail>> }>(picked, {
    concurrency: READ_WIDTH,
    // A new question needs time for its exchange request, its sources and its writes.
    mayFetch: () => end - Date.now() > 16000,
    fetch: async (q) => {
      if (refused.has(q.venue)) return SKIP;
      const detail = await betDetail(sql, q.venue, q.key, Math.min(Date.now() + 8000, end - 14000), q.venue === "kalshi" ? pre : undefined).catch(() => null);
      if (detail && !detail.live && /refused/i.test(detail.note ?? "")) refused.add(q.venue);
      return { detail };
    },
    read: async (q, { detail }) => {
      // Only a question the exchange answered just now is written down: its quotes are of this moment and its
      // rules are in hand. One that did not answer is tried once more today and then left until tomorrow, so
      // that a run of unanswered questions cannot hold the front of the queue.
      if (!detail || !detail.live || detail.closed) {
        await sql`insert into outside_seen (venue, event_id, day) values (${q.venue}, ${missId(q, seenToday)}, current_date) on conflict do nothing`;
        return;
      }
      await sql`insert into outside_seen (venue, event_id, day) values (${q.venue}, ${q.key}, current_date) on conflict do nothing`;
      const question: OutsideQuestion = { venue: detail.venue, title: detail.title, category: detail.category, closesAt: detail.closesAt, rules: detail.rules, outcomes: detail.outcomes.slice(0, 40).map((o) => ({ label: o.outcome, price: o.price })), start: questionStart(detail) };
      // One slow source cannot hold up the rest, and none can run past the run's own end. Readers that could not
      // apply to this question (src/lib/outside-prefilter.ts) are not asked.
      const wait = Math.min(READ_WAIT_MS, end - Date.now() - 2000);
      const reads = (await withFetchMemo(outsideMemo, () => Promise.all(readersFor(READERS, question).map((reader) => capped(reader(question, Date.now()), wait, [] as OutsideRead[])))))
        .flat()
        .filter((r): r is OutsideRead => r != null && typeof r === "object");
      asked += 1;
      for (const read of reads) {
        if (typeof read.chance !== "number" || !(read.chance >= 0 && read.chance <= 1) || !read.chanceFor) continue;
        // The outcome must be named exactly once, and its quote must be the one the exchange gave just now: an
        // outcome the live answer left out keeps its stored quote, which may be hours old.
        const named = detail.outcomes.filter((o) => o.outcome.toLowerCase() === String(read.chanceFor).toLowerCase());
        const row = named.length === 1 ? named[0] : null;
        if (!row || !row.fresh || row.closed) continue;
        // Amendment 1: only a chance that is comparable to the exchange's price is written, and how it was made is kept.
        // The closing time written is this outcome's own (as the exchange gave it just now), not the question's
        // earliest open close: outcomes of one question can close on different dates (audit C2). The test of the
        // mark (admitMark) still uses the question's close, as it always has, so which marks are admitted is unchanged.
        if (!admitMark(read, { title: detail.title, rules: detail.rules, closesAt: detail.closesAt }, Date.now())) continue;
        // algo26: a line whose stated start does not fit the bet's own day or time is another game's (the second of two on one
        // day, or a game put off), so it is not comparable and is not written.
        if (isBookSource(read.id) && read.startsAt && !beforeStart({ venue: detail.venue, id: row.id, stated: [read.startsAt] }, Date.now())) continue;
        const mark = [detail.venue, row.id, String(read.id).slice(0, 60), q.key, detail.title, row.outcome, detail.url, read.chance, row.bid, row.ask, row.closesAt ?? detail.closesAt, String(read.method ?? "").slice(0, 600), String(read.asOf ?? "").slice(0, 40)];
        await sql.query(
          `insert into outside_marks (venue, id, source, day, event_id, event, outcome, url, chance, bid, ask, closes_at, rev, method, source_as_of${starts ? ", starts_at" : ""})
           values ($1, $2, $3, current_date, $4, $5, $6, $7, $8, $9, $10, $11, 2, $12, $13${starts ? ", $14" : ""}) on conflict do nothing`,
          starts ? [...mark, read.startsAt && Number.isFinite(Date.parse(read.startsAt)) ? new Date(read.startsAt).toISOString() : null] : mark,
        );
        written += 1;
      }
      // Every checkable figure any reader stated is written down too, apart from the paper record, so each source earns a track record.
      await observeOutside(sql, detail, reads, q.key);
    },
  });
  // algo28: the lists just read name every game of their league; their starts are kept, not only the one asked about. No request.
  if (end - Date.now() > 3000) await import("@/lib/algo28/lists.server").then((m) => m.keepHeldStarts(sql)).catch(() => 0);
  // kpm166: and the bookmakers' line on every game of those lists, not only the one asked about. No request; off until switched on.
  if (end - Date.now() > 2000) await import("@/lib/kpm166/lines.server").then((m) => m.keepLines(sql)).catch(() => 0);
  const secs = Math.round((Date.now() - started) / 1000);
  return `outside: asked about ${asked} question${asked === 1 ? "" : "s"} of ${picked.length} due in ${secs}s, wrote ${written} mark${written === 1 ? "" : "s"}${done.skipped ? `, ${done.skipped} left for later (exchange refused)` : ""}${pre ? `; Kalshi ${kalshiKeys.length} question${kalshiKeys.length === 1 ? "" : "s"} in ${pre.requests} batched request${pre.requests === 1 ? "" : "s"}` : ""}`;
}

export type { OutsideGap, OutsideSource, OutsideRecord } from "@/lib/outside-record";

const BOOK_LIST = BOOK_SOURCES.map((s) => `'${s}'`).join(", ");
/** Marks read per page. The record reads every mark, in the order written, a page at a time. */
const PAGE = 5000;
/** The record changes at most once a collector run; two lists opened together share one read for this long. */
const RECORD_MS = 60000;
let lastRecord: { at: number; p: Promise<OutsideRecord> } | null = null;

/** The forward record so far: per source, the paper trades the registered rule made and how the settled ones did; and the gaps open now. */
export function outsideRecord(sql: Sql): Promise<OutsideRecord> {
  if (lastRecord && Date.now() - lastRecord.at < RECORD_MS) return lastRecord.p;
  const p = readRecord(sql);
  lastRecord = { at: Date.now(), p };
  p.catch(() => {
    if (lastRecord?.p === p) lastRecord = null;
  });
  return p;
}

async function readRecord(sql: Sql): Promise<OutsideRecord> {
  const build = recordBuilder();
  const now = Date.now();
  // Read in pages, in the order the marks were written (ties broken by bet and source), so no mark is left out
  // however large the table grows and no page has to hold them all. The same rows in the same order as one read.
  let after: { at: string; venue: string; id: string; source: string } | null = null;
  for (let page = 0; page < 10000; page++) {
    const rows = (await sql.query(
      `select m.venue, m.id, m.source, to_char(m.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at, m.at::text as at_key, m.event_id, m.event, m.outcome, m.url, m.chance, m.bid, m.ask, m.method, m.source_as_of, case when m.source in (${BOOK_LIST}) then to_jsonb(m)->>'starts_at' end as starts_at,
         to_char(m.closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes_at, r.yes, (r.venue is not null) as settled
       from outside_marks m left join bet_results r on r.venue = m.venue and r.id = m.id
       where m.rev >= 2 and ($1::timestamptz is null or (m.at, m.venue, m.id, m.source) > ($1::timestamptz, $2::text, $3::text, $4::text))
       order by m.at, m.venue, m.id, m.source limit ${PAGE}`,
      [after?.at ?? null, after?.venue ?? "", after?.id ?? "", after?.source ?? ""],
    )) as unknown as Array<Mark & { at_key: string }>;
    for (const m of rows) build.add(m, now);
    if (rows.length < PAGE) break;
    const last = rows[rows.length - 1];
    after = { at: last.at_key, venue: last.venue, id: last.id, source: last.source };
  }
  return build.finish(now);
}

export type Pick = {
  venue: string;
  key: string;
  title: string;
  url: string;
  closesAt: string | null;
  /**
   * bets12: the pick's tested status and its price band's result after the fee, in one line (bet-evidence.ts), from
   * the kept value record. Absent from boards kept before bets12, or when that record could not be read.
   */
  tested?: string | null;
  /**
   * The prediction for the question, built by the same engine as the prediction box on the question itself
   * (src/lib/predict.ts): the pick, its chance, its quote, what a dollar returns if right after the fee, the
   * evidence (forward-record sources from the last two days, the audited band) and the confidence tier.
   */
  prediction: Prediction;
  /**
   * The money line for buying the favourite at the ask (src/lib/favourite-quote.ts): both sides' bid and ask, the
   * spread, the depth at the ask, the fee, the break-even and the named thin/stale reasons. Read live for the rows
   * shown (favourite-quotes.server.ts), else from the stored list. Absent from boards built before 2026-12-07.
   */
  quote?: RowQuote | null;
};
export type Upside = OutsideGap & { /** What a dollar staked returns if the source is right, after the fee. */ returns: number; /** The return to expect per dollar if the source's chance is the true one. */ expected: number };
export type PicksBoard = {
  winners: Pick[];
  wrong: Upside[];
  marks: number;
  since: string | null;
  /** Sources the forward record has found usable so far. */
  usable: string[];
  /** When the shown rows' quotes were asked of the exchanges, and whether one refused (then the stored quotes stand). */
  quotesAt?: string | null;
  quotesRefused?: boolean;
};

/** Above this a favourite is all but settled and pays almost nothing; below the floor there is no clear favourite. */
const PICK_FLOOR = 0.6;
const PICK_CEILING = 0.95;
/** A pick whose asking price is further than this from its chance has a stale or one-sided quote: its return would mislead. */
const COST_DRIFT = 0.06;

/**
 * The two lists a visitor wants first: the likeliest winners among heavily traded questions closing within a
 * month, each checked against whatever outside sources have said about it; and the bets where an outside source
 * says the price is wrong, ordered by what they would return if the source is right. The first list is the
 * exchange's own price, which the audit found accurate. The second is unproven until the forward record matures.
 */
export async function picksBoard(sql: Sql, venueIn?: string): Promise<PicksBoard> {
  const venue = venueIn === "kalshi" || venueIn === "polymarket" ? venueIn : undefined;
  const { searchQuestions } = await import("@/lib/bets.server");
  const { feeAt } = await import("@/lib/outside-ledger");
  const { predict } = await import("@/lib/predict");
  const rows: Awaited<ReturnType<typeof searchQuestions>>["rows"] = [];
  // tabs26: the outside record needs nothing from the lists below, so it is read beside them, not after.
  const recordRead = outsideRecord(sql);
  recordRead.catch(() => undefined);
  // The stored lists' time: every quote on this board is a stored one, current only while that time is recent.
  let asOf: string | null = null;
  // The most traded questions, in order of trading; those with a clear favourite are kept below and shown surest first.
  // The first 900, in one read of the stored bets (they were asked for fifty at a time: eighteen passes over every
  // open bet; database health 2026-12-06).
  {
    const page = await searchQuestions(sql, { venue, offset: 0 }, { pageSize: 900 });
    asOf = page.asOf;
    rows.push(...page.rows);
  }
  // One pick per family of questions: a ladder of "Bitcoin above ___" bets is one question asked many ways.
  const families = new Set<string>();
  // Only rows written under Amendment 1 (rev 2), which admitMark let through: each is comparable to the price.
  const recent = await sql<{ venue: string; id: string; source: string; chance: number; at: string; method: string | null; source_as_of: string | null; starts_at: string | null }>`
    select distinct on (venue, id, source) venue, id, source, chance, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at, method, source_as_of, to_jsonb(outside_marks)->>'starts_at' as starts_at
    from outside_marks where rev >= 2 and at > now() - interval '2 days' order by venue, id, source, at desc`;
  const byBet = new Map<string, Array<{ id: string; name: string; chance: number; at: string; method: string; sourceAsOf: string }>>();
  const now = Date.now();
  for (const m of recent) {
    // algo26: a bookmaker's line is no evidence beside the price of a game that starts within the hour, has started, or has no known start.
    if (isBookSource(m.source) && !beforeStart({ venue: m.venue, id: m.id, stated: [m.starts_at] }, now)) continue;
    const k = `${m.venue}|${m.id}`;
    const name = NAMES[family(m.source)] ?? family(m.source);
    if (!byBet.has(k)) byBet.set(k, []);
    if (!byBet.get(k)!.some((x) => x.name === name)) byBet.get(k)!.push({ id: m.source, name, chance: Number(m.chance), at: m.at, method: typeof m.method === "string" ? m.method : "", sourceAsOf: typeof m.source_as_of === "string" ? m.source_as_of : "" });
  }
  const month = now + 30 * 86400000;
  const due = rows.filter((q) => q.closesAt && Date.parse(q.closesAt) <= month && Date.parse(q.closesAt) >= now);
  // When each listed outcome's stored quote was last read. The list's own time is the newest read of the whole
  // exchange (and, with both exchanges, the older of the two), so a row the last refresh skipped, or one exchange
  // falling behind, would otherwise pass for current: the prediction box on the question reads its own row's time.
  const seenAt = new Map<string, string>();
  const sizes = new Map<string, { bidSize: number | null; askSize: number | null; feeRate: number | null }>();
  const ids = [...new Set(due.flatMap((q) => (Array.isArray(q.top) ? q.top : []).map((t) => t.id)))];
  if (ids.length) {
    const seen = (await sql.query(`select venue, id, to_char(seen_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as seen, bid_size, ask_size, fee_rate from bets where id = any($1::text[])`, [ids])) as unknown as Array<{ venue: string; id: string; seen: string | null; bid_size: number | null; ask_size: number | null; fee_rate: number | null }>;
    for (const r of seen) {
      if (r.seen) seenAt.set(`${r.venue}|${r.id}`, r.seen);
      sizes.set(`${r.venue}|${r.id}`, { bidSize: r.bid_size == null ? null : Number(r.bid_size), askSize: r.ask_size == null ? null : Number(r.ask_size), feeRate: r.fee_rate == null ? null : Number(r.fee_rate) });
    }
  }
  const winners: Pick[] = [];
  const inputs = new Map<Pick, PredictInput>();
  for (const q of due) {
    if (winners.length >= 30) break;
    const top = Array.isArray(q.top) ? q.top : [];
    const input: PredictInput = {
      venue: q.venue,
      title: q.title,
      category: q.category,
      closesAt: q.closesAt,
      exclusive: q.exclusive,
      total: q.outcomes,
      outcomes: top.map((t) => ({ id: t.id, label: t.outcome, other: t.other || null, price: t.price, bid: t.bid, ask: t.ask, fresh: false, readAt: seenAt.get(`${q.venue}|${t.id}`) ?? t.at ?? null })),
      // A mark is filed under the outcome it was written for, so its chance is for that outcome's "yes".
      outside: top.flatMap((t) => (byBet.get(`${q.venue}|${t.id}`) ?? []).map((x) => ({ id: x.id, source: x.name, chance: x.chance, chanceFor: t.outcome, asOf: x.sourceAsOf || x.at, method: x.method, comparable: true }))),
      now,
    };
    const prediction = predict(input);
    if (!prediction || prediction.price < PICK_FLOOR || prediction.price > PICK_CEILING) continue;
    const stem = `${q.venue}|${q.title.split(":")[0].replace(/\d[\d,.]*/g, "#").trim().toLowerCase()}`;
    if (families.has(stem)) continue;
    if (prediction.cost == null || Math.abs(prediction.cost - prediction.price) > COST_DRIFT) continue;
    families.add(stem);
    winners.push({ venue: q.venue, key: q.key, title: q.title, url: q.url, closesAt: q.closesAt, prediction });
    inputs.set(winners[winners.length - 1], input);
  }
  winners.sort((a, b) => b.prediction.chance - a.prediction.chance);
  winners.splice(14);
  // The fourteen shown are asked of the exchanges now (one Kalshi request through the paced queue, one gamma and one
  // CLOB request for Polymarket): the stored Kalshi quotes are up to two and a half hours old, which made every row
  // "thin or stale". A row the exchange did not answer for keeps its stored quote, stated with its age.
  const live = await liveFor(winners).catch(() => null);
  if (live?.refused) {
    const { saveRefusals } = await import("@/lib/bets.server");
    await saveRefusals(sql).catch(() => undefined);
  }
  const { favouriteLine, storedQuote, closeInfo } = await import("@/lib/favourite-quote");
  const { stampMs } = await import("@/lib/predict");
  const stampIso = (at: string | number | null | undefined) => {
    const ms = stampMs(at ?? null);
    return ms == null ? null : new Date(ms).toISOString();
  };
  for (let i = 0; i < winners.length; i++) {
    let w = winners[i];
    const id = w.prediction.pick.outcomeId;
    if (!id) continue;
    const k = `${w.venue}|${id}`;
    const fresh = live?.quotes.get(k) ?? null;
    const input = inputs.get(w);
    // The tier is worked out again on the live quote, so a quote read just now is never called stale.
    if (fresh && input) {
      const redone = predict({ ...input, now, outcomes: input.outcomes.map((o) => (o.id === id ? { ...o, bid: fresh.yesBid, ask: fresh.yesAsk, readAt: fresh.readAt } : o)) });
      if (redone) w = { ...w, prediction: redone };
    }
    const top = input?.outcomes.find((o) => o.id === id);
    const s = sizes.get(k);
    const quote = fresh ?? storedQuote({ bid: top?.bid ?? null, ask: top?.ask ?? null, bidSize: s?.bidSize, askSize: s?.askSize, closesAt: w.closesAt, readAt: stampIso(top?.readAt ?? null), feeRate: w.venue === "polymarket" ? s?.feeRate ?? null : undefined });
    winners[i] = { ...w, quote: { line: favouriteLine(w.venue, w.prediction.pick.yesSide ? "yes" : "no", quote, now), quote, close: closeInfo(quote.closeTime ?? w.closesAt, quote.eventTime), source: fresh ? "live" : "stored" } };
  }
  // bets12: each pick's one line (tested status, then its band's result after the fee), from the kept value record.
  try {
    const [{ valueRecord }, { pickEvidenceLine }, { subjectOf }] = await Promise.all([import("@/lib/bet-value.server"), import("@/lib/bet-evidence"), import("@/lib/bets-board")]);
    const rec = await valueRecord(sql);
    // The winners were copied above (quotes), so the inputs map is read by venue and key, not by object.
    const categoryOf = new Map<string, string>([...inputs].map(([p, inp]): [string, string] => [`${p.venue}|${p.key}`, inp.category ?? ""]));
    for (let i = 0; i < winners.length; i++) {
      const w = winners[i];
      winners[i] = { ...w, tested: pickEvidenceLine(rec, w.venue, subjectOf(categoryOf.get(`${w.venue}|${w.key}`) ?? "", w.title), w.prediction.price) };
    }
  } catch {
    /* the picks keep no line; the page says the record could not be read */
  }
  const record = await recordRead;
  const wrong = record.gaps
    .filter((g) => !venue || g.venue === venue)
    .map((g) => {
      const fee = feeAt(g.venue, g.price);
      const side = g.side === "yes" ? g.chance : 1 - g.chance;
      return { ...g, returns: (1 - g.price - fee) / (g.price + fee), expected: side / (g.price + fee) - 1 };
    })
    .sort((a, b) => b.expected - a.expected)
    .slice(0, 12);
  return { winners, wrong, marks: record.marks, since: record.since, usable: record.sources.filter((s) => s.verdict === "usable").map((s) => s.name), quotesAt: live?.at ?? null, quotesRefused: live?.refused ?? false };
}

/** The live quotes for the rows shown; null when nothing could be asked. */
async function liveFor(winners: Pick[]): Promise<{ quotes: Map<string, import("@/lib/favourite-quote").TwoSidedQuote>; refused: boolean; at: string } | null> {
  const ids = { kalshi: [] as string[], polymarket: [] as string[] };
  for (const w of winners) {
    const id = w.prediction.pick.outcomeId;
    if (id && (w.venue === "kalshi" || w.venue === "polymarket")) ids[w.venue].push(id);
  }
  if (!ids.kalshi.length && !ids.polymarket.length) return null;
  const { winnerQuotes } = await import("@/lib/favourite-quotes.server");
  const got = await winnerQuotes(ids);
  return { quotes: got.quotes, refused: got.refused, at: new Date().toISOString() };
}
