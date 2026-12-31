// The database side of the bet stance pipeline (sentiment4, 2026-12-14). Called only through /api/jobs (CRON_SECRET) by
// the scoring workflow (sentiment-score.yml), inside the database window; a page view only reads bet_mood.
//
//   pending  reads the stored media readings of open events (most traded first), stamps every listed story's link in
//            sent_links the first time it is seen (point in time), refreshes those events' moods, and returns the
//            (headline, claim) pairs the current model has not scored yet, at most `limit`.
//   store    takes the job's probabilities, turns them into stances with the registered rule (model-config.ts),
//            appends them to sent_bet_stance, records the run (sent_runs) and refreshes the touched events' moods.
//   moods    one mood per leading outcome (mood.ts) from the stories as this site first saw them; the stance is the
//            model's only once its registered check passed (MODEL_CONFIG.approved), else the rule reader's. Once a UTC
//            day, from 12:00, each event's moods are also written to bet_mood_marks (never rewritten).
import type { Sql } from "../db.ts";
import { newsId } from "../bet-media/media.server.ts";
import { stanceTargets, type MediaRead, type ShownArticle } from "../bet-media/read.ts";
import { stanceOf, type Stance } from "../bet-media/stance.ts";
import { CLAIM_VERSION, claimOf } from "./claim.ts";
import { MODEL_CONFIG, decide, modelKey, type NliRow } from "./model-config.ts";
import { MOOD_VERSION, moodOf, type Mood, type MoodStory } from "./mood.ts";

export const PENDING_RULE = Object.freeze({ events: 1500, limit: 4000, maxLimit: 8000, outcomesPerEvent: 30, markHourUtc: 12 });
export type PendingPair = { k: string; premise: string; pro: string; con: string };
export type EventMood = { v: 1; at: string; source: string; moods: Mood[]; versions: string };

type EventRow = { venue: string; event_id: string; read: unknown; title: string; category: string; closes: string | null; vol: unknown };
type Ev = { venue: string; eventId: string; title: string; category: string; closesAt: number | null; read: MediaRead; outcomes: Array<{ id: string; label: string }> };

const asRead = (x: unknown): MediaRead | null => {
  const r = typeof x === "string" ? (JSON.parse(x) as MediaRead) : (x as MediaRead);
  return r && r.v === 1 ? r : null;
};
/** The stories a mood counts: media only (an official source or a party's own release is its own voice), no older background. */
export const countedStories = (r: MediaRead): ShownArticle[] => (r.state === "coverage" ? [...r.shown, ...r.more].filter((a) => !a.official && a.label !== "older background") : []);
const keyOf = (venue: string, eventId: string, outcome: string, news: string) => `${venue}|${eventId}|${outcome}|${news}`;
export const VERSIONS = () => `claim${CLAIM_VERSION}.mood${MOOD_VERSION}.${MODEL_CONFIG.approved ? `model:${modelKey()}` : "rules-v1"}`;

async function loadEvents(sql: Sql, now: number, only?: ReadonlyArray<{ venue: string; eventId: string }>): Promise<Ev[]> {
  const iso = new Date(now).toISOString();
  const rows = (only
    ? await sql.query(
        `with k as (select * from unnest($2::text[], $3::text[]) as k(venue, event_id)),
         ev as (select b.venue, b.event_id, max(b.event) as title, max(b.category) as category, min(b.closes_at)::text as closes, sum(b.volume_day) as vol from bets b join k on k.venue = b.venue and k.event_id = b.event_id where b.closes_at > $1::timestamptz group by b.venue, b.event_id)
         select m.venue, m.event_id, m.read, ev.title, ev.category, ev.closes, ev.vol from bet_media m join ev on ev.venue = m.venue and ev.event_id = m.event_id`,
        [iso, only.map((o) => o.venue), only.map((o) => o.eventId)],
      )
    : await sql.query(
        `with ev as (select venue, event_id, max(event) as title, max(category) as category, min(closes_at)::text as closes, sum(volume_day) as vol from bets where closes_at > $1::timestamptz group by venue, event_id)
         select m.venue, m.event_id, m.read, ev.title, ev.category, ev.closes, ev.vol from bet_media m join ev on ev.venue = m.venue and ev.event_id = m.event_id
         where m.read->>'state' = 'coverage' order by ev.vol desc nulls last limit $2`,
        [iso, PENDING_RULE.events],
      )) as EventRow[];
  if (!rows.length) return [];
  const outs = (await sql.query(
    `select venue, event_id, id, outcome from (select b.venue, b.event_id, b.id, b.outcome, row_number() over (partition by b.venue, b.event_id order by b.volume_day desc, b.id) as r from bets b join unnest($1::text[], $2::text[]) as k(venue, event_id) on k.venue = b.venue and k.event_id = b.event_id where b.closes_at > $3::timestamptz) x where r <= $4`,
    [rows.map((r) => r.venue), rows.map((r) => r.event_id), iso, PENDING_RULE.outcomesPerEvent],
  )) as Array<{ venue: string; event_id: string; id: string; outcome: string }>;
  const outOf = new Map<string, Array<{ id: string; label: string }>>();
  for (const o of outs) {
    const k = `${o.venue}|${o.event_id}`;
    if (!outOf.has(k)) outOf.set(k, []);
    outOf.get(k)!.push({ id: o.id, label: o.outcome });
  }
  const out: Ev[] = [];
  for (const r of rows) {
    const read = asRead(r.read);
    if (!read || read.state !== "coverage") continue;
    const closes = r.closes ? Date.parse(r.closes) : NaN;
    out.push({ venue: r.venue, eventId: r.event_id, title: r.title, category: r.category ?? "", closesAt: Number.isFinite(closes) ? closes : null, read, outcomes: outOf.get(`${r.venue}|${r.event_id}`) ?? [] });
  }
  return out;
}

/** The outcomes a mood is read toward: the reading's own stance targets (its leading three), else the question's Yes. */
const targetsOf = (e: Ev): Array<{ id: string; label: string }> => (e.read.stance?.length ? e.read.stance.map((s) => ({ id: s.outcomeId ?? "", label: s.label })) : stanceTargets([]));
const eventIn = (e: Ev) => ({ title: e.title, subject: e.category, closesAt: e.closesAt == null ? null : new Date(e.closesAt).toISOString(), outcomes: e.outcomes.length ? e.outcomes : targetsOf(e) });

/** Stamps first_seen for every listed story of these events (a story already stamped keeps its first time). */
async function stampLinks(sql: Sql, events: readonly Ev[], now: number): Promise<number> {
  const rows: Array<{ venue: string; event_id: string; news_id: string; published: string | null; outlet: string }> = [];
  for (const e of events) for (const a of countedStories(e.read)) rows.push({ venue: e.venue, event_id: e.eventId, news_id: newsId(a.url), published: Number.isFinite(Date.parse(a.at)) ? a.at : null, outlet: a.outlet });
  if (!rows.length) return 0;
  const got = (await sql.query(
    `insert into sent_links (venue, event_id, news_id, first_seen, published, outlet, matcher)
     select x.venue, x.event_id, x.news_id, $2::timestamptz, x.published, x.outlet, $3 from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, news_id text, published timestamptz, outlet text)
     on conflict do nothing returning news_id`,
    [JSON.stringify(rows), new Date(now).toISOString(), "bet-media"],
  )) as unknown[];
  return got.length;
}

/** The quote a mood mark was written beside: the bet as last seen, with when. */
type Entry = { bid: number; ask: number; fee: number | null; at: string };
/** Computes and keeps the moods of these events (bet_mood), and once a UTC day from 12:00 their forward marks. */
export async function refreshMoods(sql: Sql, events: readonly Ev[], now: number): Promise<{ moods: number; marks: number }> {
  if (!events.length) return { moods: 0, marks: 0 };
  const venues = events.map((e) => e.venue);
  const ids = events.map((e) => e.eventId);
  const links = (await sql.query(`select l.venue, l.event_id, l.news_id, l.first_seen::text as first_seen from sent_links l join unnest($1::text[], $2::text[]) as k(venue, event_id) on k.venue = l.venue and k.event_id = l.event_id where l.first_seen > $3::timestamptz - interval '30 days'`, [venues, ids, new Date(now).toISOString()])) as Array<{ venue: string; event_id: string; news_id: string; first_seen: string }>;
  const seen = new Map(links.map((l) => [`${l.venue}|${l.event_id}|${l.news_id}`, Date.parse(l.first_seen)]));
  const linkTimes = new Map<string, number[]>();
  for (const l of links) {
    const k = `${l.venue}|${l.event_id}`;
    if (!linkTimes.has(k)) linkTimes.set(k, []);
    linkTimes.get(k)!.push(Date.parse(l.first_seen));
  }
  const model = MODEL_CONFIG.approved ? modelKey() : null;
  const scored = new Map<string, Stance>();
  if (model) {
    const rows = (await sql.query(`select s.venue, s.event_id, s.outcome_id, s.news_id, s.stance from sent_bet_stance s join unnest($1::text[], $2::text[]) as k(venue, event_id) on k.venue = s.venue and k.event_id = s.event_id where s.model = $3 and s.claim_version = $4`, [venues, ids, model, CLAIM_VERSION])) as Array<{ venue: string; event_id: string; outcome_id: string; news_id: string; stance: Stance }>;
    for (const r of rows) scored.set(keyOf(r.venue, r.event_id, r.outcome_id, r.news_id), r.stance);
  }
  const source = model ? `model:${model}` : "rules-v1";
  const at = new Date(now).toISOString();
  const moodRows: Array<{ venue: string; event_id: string; mood: EventMood }> = [];
  for (const e of events) {
    const ei = eventIn(e);
    const stories = countedStories(e.read);
    const moods = targetsOf(e).map((t) => {
      const list: MoodStory[] = stories.flatMap((a) => {
        const id = newsId(a.url);
        const first = seen.get(`${e.venue}|${e.eventId}|${id}`);
        if (first == null || !Number.isFinite(first)) return [];
        const rules = a.stance?.find((x) => (x.o ?? "") === t.id)?.s ?? stanceOf(ei, t, a.title).stance;
        const stance = model ? (scored.get(keyOf(e.venue, e.eventId, t.id, id)) ?? rules) : rules;
        const pub = Date.parse(a.at);
        return [{ newsId: id, title: a.title, outlet: a.outlet, tier: a.tier, firstSeen: first, published: Number.isFinite(pub) ? pub : null, stance }];
      });
      return moodOf({ outcomeId: t.id || null, label: t.label, stories: list, closesAt: e.closesAt, now, source, eventLinkTimes: linkTimes.get(`${e.venue}|${e.eventId}`) ?? [] });
    });
    moodRows.push({ venue: e.venue, event_id: e.eventId, mood: { v: 1, at, source, moods, versions: VERSIONS() } });
  }
  await sql.query(
    `insert into bet_mood (venue, event_id, at, mood) select x.venue, x.event_id, $2::timestamptz, x.mood from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, mood jsonb)
     on conflict (venue, event_id) do update set at = excluded.at, mood = excluded.mood`,
    [JSON.stringify(moodRows), at],
  );
  let marks = 0;
  if (new Date(now).getUTCHours() >= PENDING_RULE.markHourUtc) {
    const cat = new Map(events.map((e) => [`${e.venue}|${e.eventId}`, e.category]));
    const markRows = moodRows.flatMap((r) => r.mood.moods.map((m) => ({ venue: r.venue, event_id: r.event_id, outcome_id: m.outcomeId ?? "", category: cat.get(`${r.venue}|${r.event_id}`) ?? "", mood: { ...m, entry: null as Entry | null } })));
    // audit35: the entry quote with its time, as 2026-12-14-sentiment4-bet-leadlag asks. The list of bets keeps only its last
    // quote, so one not written down with the mark is gone by the day the entry is judged.
    const quotes = (await sql.query(`select b.venue, b.id, b.bid, b.ask, b.fee_rate, b.seen_at from bets b join unnest($1::text[], $2::text[]) as k(venue, id) on b.venue = k.venue and b.id = k.id where b.bid is not null and b.ask is not null and b.seen_at <= $3::timestamptz`, [markRows.map((r) => r.venue), markRows.map((r) => r.outcome_id), at]).catch(() => [])) as Array<{ venue: string; id: string; bid: unknown; ask: unknown; fee_rate: unknown; seen_at: string | Date }>;
    const quoteOf = new Map(quotes.map((q) => [`${q.venue}|${q.id}`, { bid: Number(q.bid), ask: Number(q.ask), fee: q.fee_rate == null ? null : Number(q.fee_rate), at: new Date(q.seen_at).toISOString() }]));
    for (const r of markRows) r.mood.entry = quoteOf.get(`${r.venue}|${r.outcome_id}`) ?? null;
    const got = (await sql.query(
      `insert into bet_mood_marks (venue, event_id, outcome_id, day, at, category, mood, versions)
       select x.venue, x.event_id, x.outcome_id, $2::date, $3::timestamptz, x.category, x.mood, $4 from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, outcome_id text, category text, mood jsonb)
       on conflict do nothing returning event_id`,
      [JSON.stringify(markRows), at.slice(0, 10), at, VERSIONS()],
    )) as unknown[];
    marks = got.length;
  }
  return { moods: moodRows.length, marks };
}

/** The pending read: stamps links, refreshes moods, and returns the pairs the current model has not scored. */
export async function pendingPairs(sql: Sql, now: number, limit: number = PENDING_RULE.limit): Promise<{ model: string; modelId: string; revision: string | null; claimVersion: number; events: number; stamped: number; moods: number; marks: number; pairs: PendingPair[]; byCategory: Record<string, number>; waiting: number }> {
  const events = await loadEvents(sql, now);
  const stamped = await stampLinks(sql, events, now);
  const { moods, marks } = await refreshMoods(sql, events, now);
  const model = modelKey();
  const done = new Set(
    ((await sql.query(`select s.venue, s.event_id, s.outcome_id, s.news_id from sent_bet_stance s join unnest($1::text[], $2::text[]) as k(venue, event_id) on k.venue = s.venue and k.event_id = s.event_id where s.model like $3 and s.claim_version = $4`, [events.map((e) => e.venue), events.map((e) => e.eventId), `${MODEL_CONFIG.model}@%#c${MODEL_CONFIG.version}`, CLAIM_VERSION])) as Array<{ venue: string; event_id: string; outcome_id: string; news_id: string }>).map((r) => keyOf(r.venue, r.event_id, r.outcome_id, r.news_id)),
  );
  const pairs: PendingPair[] = [];
  const byCategory: Record<string, number> = {};
  let waiting = 0;
  const cap = Math.max(1, Math.min(PENDING_RULE.maxLimit, limit));
  for (const e of events) {
    const ei = eventIn(e);
    for (const t of targetsOf(e)) {
      const c = claimOf(ei, t);
      if (!c) continue;
      for (const a of countedStories(e.read)) {
        const k = keyOf(e.venue, e.eventId, t.id, newsId(a.url));
        if (done.has(k)) continue;
        waiting++;
        if (pairs.length >= cap) continue;
        pairs.push({ k, premise: a.title, pro: c.pro, con: c.con });
        byCategory[e.category || "Other"] = (byCategory[e.category || "Other"] ?? 0) + 1;
      }
    }
  }
  // Nothing waiting is a finished run, not a missing one (ops1, 2026-12-19): the job sends nothing back then, so without
  // this row sent_runs aged and the health check said "the hourly job has not stored scores" while every run had
  // succeeded with no new story to score. One row per hour at most (the run id names the hour), pairs 0.
  if (!waiting) {
    const hour = new Date(Math.floor(now / 3_600_000) * 3_600_000).toISOString().slice(0, 13);
    await sql.query(
      `insert into sent_runs (run_id, at, model, pairs, scored, failed, note) values ($1, $2::timestamptz, $3, 0, 0, 0, $4)
       on conflict (run_id) do update set at = excluded.at`,
      [`idle-${hour}`, new Date(now).toISOString(), model, "nothing waiting: every counted story already has this model's stance"],
    ).catch(() => undefined);
  }
  return { model, modelId: MODEL_CONFIG.model, revision: MODEL_CONFIG.revision, claimVersion: CLAIM_VERSION, events: events.length, stamped, moods, marks, pairs, byCategory, waiting };
}

export type StoreBody = { run: string; model: string; revision: string; ms: number; failed?: number; rows: Record<string, [number, number, number | null]> };

/** Checks the job's answer: every key one of ours, every probability in [0, 1]. Null when it is not one. */
export function cleanStore(raw: unknown): StoreBody | null {
  const b = raw as StoreBody;
  if (!b || typeof b !== "object" || typeof b.run !== "string" || !/^[\w.-]{1,80}$/.test(b.run) || b.model !== MODEL_CONFIG.model || typeof b.revision !== "string" || !/^[0-9a-f]{7,64}$/.test(b.revision)) return null;
  if (!b.rows || typeof b.rows !== "object") return null;
  const p = (x: unknown) => typeof x === "number" && x >= 0 && x <= 1;
  const rows: StoreBody["rows"] = {};
  for (const [k, v] of Object.entries(b.rows)) {
    if (k.split("|").length !== 4 || k.length > 400 || !Array.isArray(v) || !p(v[0]) || !p(v[1]) || !(v[2] == null || p(v[2]))) return null;
    rows[k] = [v[0], v[1], v[2] ?? null];
  }
  return { run: b.run, model: b.model, revision: b.revision, ms: Number.isFinite(b.ms) ? Math.round(b.ms) : 0, failed: Number.isFinite(b.failed) ? Math.round(b.failed ?? 0) : 0, rows };
}

/** The store: appends the stances, records the run with its latency, refreshes the touched events' moods. */
export async function storeScores(sql: Sql, body: StoreBody, now: number): Promise<{ written: number; events: number; moods: number; marks: number; latencyP50H: number | null }> {
  const model = modelKey(body.revision);
  const keys = Object.keys(body.rows);
  const evKeys = [...new Set(keys.map((k) => k.split("|").slice(0, 2).join("|")))].map((k) => ({ venue: k.split("|")[0], eventId: k.split("|")[1] }));
  const events = await loadEvents(sql, now, evKeys);
  // The rule reader's stance, for the "rules-first" mode: from the stored reading's per-story tag.
  const rulesOf = new Map<string, Stance>();
  for (const e of events) {
    const ei = eventIn(e);
    for (const a of countedStories(e.read)) for (const t of targetsOf(e)) rulesOf.set(keyOf(e.venue, e.eventId, t.id, newsId(a.url)), a.stance?.find((x) => (x.o ?? "") === t.id)?.s ?? stanceOf(ei, t, a.title).stance);
  }
  const rows = keys.map((k) => {
    const [venue, event_id, outcome_id, news_id] = k.split("|");
    const r = body.rows[k] as NliRow;
    return { venue, event_id, outcome_id, news_id, e_pro: r[0], e_con: r[1], c_pro: r[2], stance: decide(r, MODEL_CONFIG.decision, rulesOf.get(k) ?? "neutral") };
  });
  let written = 0;
  for (let i = 0; i < rows.length; i += 1000) {
    const got = (await sql.query(
      `insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, e_pro, e_con, c_pro, stance, run_id, scored_at)
       select x.venue, x.event_id, x.outcome_id, x.news_id, $2, $3, x.e_pro, x.e_con, x.c_pro, x.stance, $4, $5::timestamptz from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, outcome_id text, news_id text, e_pro real, e_con real, c_pro real, stance text)
       on conflict do nothing returning news_id`,
      [JSON.stringify(rows.slice(i, i + 1000)), model, CLAIM_VERSION, body.run, new Date(now).toISOString()],
    )) as unknown[];
    written += got.length;
  }
  // Publish-to-score latency of this run's stories: from the story's own date (else first seen) to now.
  const lat = (await sql.query(
    `select percentile_cont(0.5) within group (order by h) as p50, percentile_cont(0.9) within group (order by h) as p90 from (
       select extract(epoch from ($4::timestamptz - coalesce(l.published, l.first_seen))) / 3600 as h from sent_links l
       join (select distinct venue, event_id, news_id from sent_bet_stance where run_id = $1 and model = $2 and claim_version = $3) s on s.venue = l.venue and s.event_id = l.event_id and s.news_id = l.news_id) x`,
    [body.run, model, CLAIM_VERSION, new Date(now).toISOString()],
  ).catch(() => [])) as Array<{ p50: unknown; p90: unknown }>;
  const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 10) / 10);
  const p50 = num(lat[0]?.p50);
  await sql.query(
    `insert into sent_runs (run_id, at, model, pairs, scored, failed, ms, latency_p50_h, latency_p90_h, note) values ($1, $2::timestamptz, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (run_id) do update set pairs = sent_runs.pairs + excluded.pairs, scored = sent_runs.scored + excluded.scored, failed = sent_runs.failed + excluded.failed, ms = coalesce(sent_runs.ms, 0) + coalesce(excluded.ms, 0), latency_p50_h = excluded.latency_p50_h, latency_p90_h = excluded.latency_p90_h, at = excluded.at`,
    [body.run, new Date(now).toISOString(), model, keys.length, written, body.failed ?? 0, body.ms, p50, num(lat[0]?.p90), MODEL_CONFIG.approved ? "shown on cards" : "shadow record: the registered check has not passed"],
  );
  const { moods, marks } = MODEL_CONFIG.approved ? await refreshMoods(sql, events, now) : { moods: 0, marks: 0 };
  return { written, events: events.length, moods, marks, latencyP50H: p50 };
}

/** The stored moods of these events, for the cards (one query; a page view never computes one). */
export async function moodsFor(sql: Sql, keys: ReadonlyArray<{ venue: string; eventId: string }>): Promise<Record<string, EventMood>> {
  if (!keys.length) return {};
  const rows = (await sql.query(`select m.venue, m.event_id, m.mood from bet_mood m join unnest($1::text[], $2::text[]) as k(venue, event_id) on k.venue = m.venue and k.event_id = m.event_id`, [keys.map((k) => k.venue), keys.map((k) => k.eventId)]).catch(() => [])) as Array<{ venue: string; event_id: string; mood: unknown }>;
  const out: Record<string, EventMood> = {};
  for (const r of rows) {
    const m = (typeof r.mood === "string" ? JSON.parse(r.mood) : r.mood) as EventMood;
    if (m && m.v === 1) out[`${r.venue}|${r.event_id}`] = m;
  }
  return out;
}

/** The scoring's state for Data status and the health alert: the newest run, the last day's runs, and the backlog. */
export async function scoringStatus(sql: Sql, now: number): Promise<{ lastRunAt: string | null; ageHours: number | null; runsDay: number; scoredDay: number; failedDay: number; latencyP50H: number | null; moods: number; model: string; approved: boolean }> {
  const [r] = (await sql.query(`select max(at)::text as last, count(*) filter (where at > $1::timestamptz - interval '1 day')::int as runs, coalesce(sum(scored) filter (where at > $1::timestamptz - interval '1 day'), 0)::int as scored, coalesce(sum(failed) filter (where at > $1::timestamptz - interval '1 day'), 0)::int as failed, (array_agg(latency_p50_h order by at desc))[1] as p50 from sent_runs`, [new Date(now).toISOString()]).catch(() => [{}])) as Array<{ last: string | null; runs: number; scored: number; failed: number; p50: unknown }>;
  const [m] = (await sql.query(`select count(*)::int as n from bet_mood where at > $1::timestamptz - interval '1 day'`, [new Date(now).toISOString()]).catch(() => [{ n: 0 }])) as Array<{ n: number }>;
  const last = r?.last ?? null;
  return { lastRunAt: last, ageHours: last ? Math.round(((now - Date.parse(last)) / 3600_000) * 10) / 10 : null, runsDay: r?.runs ?? 0, scoredDay: r?.scored ?? 0, failedDay: r?.failed ?? 0, latencyP50H: r?.p50 == null ? null : Number(r.p50), moods: m?.n ?? 0, model: modelKey(), approved: MODEL_CONFIG.approved };
}

// ------------------------------------------------------------------ stage b: the Bets view, lineage and the coverage alarm

export type MoodBoardRow = { venue: string; eventId: string; event: string; category: string; outcome: string; word: string; line: string; n: number; newToday: number; buzz: number | null; price: number | null; changeDay: number | null; url: string };
export type MoodBoard = { at: string | null; covered: number; leaning: number; source: string; gaps: MoodBoardRow[]; buzz: MoodBoardRow[]; byCategory: Array<{ category: string; covered: number; leaning: number }>; registerIds: string[] };
export const BOARD_RULE = Object.freeze({ rows: 15, /** A day move this small or against the lean counts as "the price has not followed". */ followed: 0.01, minBuzz: 2 });

/** Pure: the gap and buzz lists from mood rows joined to their outcome's stored price. */
export function moodBoardOf(rows: ReadonlyArray<Omit<MoodBoardRow, never>>): Pick<MoodBoard, "gaps" | "buzz"> {
  const lean = rows.filter((r) => r.word === "leans yes" || r.word === "leans no");
  const gaps = lean
    .filter((r) => r.price != null && r.changeDay != null && (r.word === "leans yes" ? r.changeDay <= BOARD_RULE.followed : r.changeDay >= -BOARD_RULE.followed))
    .sort((a, b) => b.n - a.n || b.newToday - a.newToday || a.event.localeCompare(b.event))
    .slice(0, BOARD_RULE.rows);
  const buzz = rows.filter((r) => r.buzz != null && r.buzz >= BOARD_RULE.minBuzz).sort((a, b) => (b.buzz ?? 0) - (a.buzz ?? 0) || b.n - a.n).slice(0, BOARD_RULE.rows);
  return { gaps, buzz };
}

/** The Bets view: every covered event's mood toward its first outcome, with the outcome's stored price and day move. */
export async function moodBoard(sql: Sql, now: number = Date.now()): Promise<MoodBoard> {
  // Judged by the caller's clock, the one the moods were written with (ops1, 2026-12-19).
  const rows = (await sql.query(
    `select m.venue, m.event_id, m.at::text as at, m.mood, b.event, b.category, b.outcome, b.price, b.change_day, b.url
     from bet_mood m
     left join lateral (select event, category, outcome, price, change_day, url from bets b where b.venue = m.venue and b.event_id = m.event_id and b.closes_at > $1::timestamptz and (b.id = m.mood->'moods'->0->>'outcomeId' or (m.mood->'moods'->0->>'outcomeId') is null) order by b.volume_day desc limit 1) b on true
     where m.at > $1::timestamptz - interval '1 day' and b.event is not null`,
    [new Date(now).toISOString()],
  ).catch(() => [])) as Array<{ venue: string; event_id: string; at: string; mood: unknown; event: string; category: string; outcome: string; price: unknown; change_day: unknown; url: string }>;
  const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  let source = "rules-v1";
  let at: string | null = null;
  const list: MoodBoardRow[] = rows.flatMap((r) => {
    const em = (typeof r.mood === "string" ? JSON.parse(r.mood) : r.mood) as EventMood;
    const m = em?.moods?.[0];
    if (!m) return [];
    source = em.source;
    if (!at || r.at > at) at = r.at;
    return [{ venue: r.venue, eventId: r.event_id, event: r.event, category: r.category || "Other", outcome: m.outcomeId == null ? "Yes" : m.label, word: m.word, line: m.line, n: m.n, newToday: m.newToday, buzz: m.buzz?.ratio ?? null, price: num(r.price), changeDay: num(r.change_day), url: r.url }];
  });
  const cats = new Map<string, { covered: number; leaning: number }>();
  for (const r of list) {
    const c = cats.get(r.category) ?? { covered: 0, leaning: 0 };
    if (r.n > 0) c.covered++;
    if (r.word === "leans yes" || r.word === "leans no") c.leaning++;
    cats.set(r.category, c);
  }
  return {
    at,
    covered: list.filter((r) => r.n > 0).length,
    leaning: list.filter((r) => r.word === "leans yes" || r.word === "leans no").length,
    source,
    ...moodBoardOf(list),
    byCategory: [...cats.entries()].map(([category, c]) => ({ category, ...c })).sort((a, b) => b.covered - a.covered),
    registerIds: ["2026-12-14-sentiment4-bet-gap", "2026-12-14-sentiment4-bet-leadlag"],
  };
}

/** Lineage for Data status: the newest runs, and how many covered events have a mood with 3+ articles now vs a week. */
export async function scoringLineage(sql: Sql, now: number): Promise<{ runs: Array<{ run: string; at: string; model: string; pairs: number; scored: number; failed: number; seconds: number | null; latencyP50H: number | null }>; moodsWith3: number; usualWith3: number | null; marksDays: number }> {
  const iso = new Date(now).toISOString();
  const runs = (await sql.query(`select run_id, at::text as at, model, pairs, scored, failed, ms, latency_p50_h from sent_runs order by at desc limit 10`).catch(() => [])) as Array<{ run_id: string; at: string; model: string; pairs: number; scored: number; failed: number; ms: number | null; latency_p50_h: unknown }>;
  const [cur] = (await sql.query(`select count(*)::int as n from bet_mood where at > $1::timestamptz - interval '1 day' and exists (select 1 from jsonb_array_elements(mood->'moods') x where (x->>'n')::int >= 3)`, [iso]).catch(() => [{ n: 0 }])) as Array<{ n: number }>;
  const days = (await sql.query(`select day, count(distinct (venue, event_id))::int as n from bet_mood_marks where day < $1::date and day >= $1::date - 7 and (mood->>'n')::int >= 3 group by day`, [iso.slice(0, 10)]).catch(() => [])) as Array<{ day: string; n: number }>;
  const sorted = days.map((d) => d.n).sort((a, b) => a - b);
  const usual = sorted.length >= 3 ? sorted[Math.floor(sorted.length / 2)] : null;
  return { runs: runs.map((r) => ({ run: r.run_id, at: r.at, model: r.model, pairs: r.pairs, scored: r.scored, failed: r.failed, seconds: r.ms == null ? null : Math.round(r.ms / 1000), latencyP50H: r.latency_p50_h == null ? null : Number(r.latency_p50_h) })), moodsWith3: cur?.n ?? 0, usualWith3: usual, marksDays: sorted.length };
}

/** Pure: the coverage alarm. Amber when today's events with a 3+ article mood fall under half the median of the last 7 days (needs 3 days). */
export function coverageCheck(l: { moodsWith3: number; usualWith3: number | null; marksDays: number }): { id: string; ok: boolean; level: "green" | "amber"; ageHours: null; limitHours: number; text: string } {
  if (l.usualWith3 == null) return { id: "bet-mood-coverage", ok: true, level: "green", ageHours: null, limitHours: 0, text: `Bet coverage moods: ${l.moodsWith3} events with 3 or more matched articles; fewer than 3 earlier days kept, so no usual to compare yet.` };
  const low = l.moodsWith3 < 0.5 * l.usualWith3;
  return { id: "bet-mood-coverage", ok: !low, level: low ? "amber" : "green", ageHours: null, limitHours: 0, text: `Bet coverage moods: ${l.moodsWith3} events with 3 or more matched articles against a usual of ${l.usualWith3} (median of ${l.marksDays} days)${low ? ": under half, so the news readers or the matcher may have stopped." : "."}` };
}
