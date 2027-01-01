// The database side of "What outside sources say" on every event (rules in crowd-match.ts, outside-read.ts,
// families.ts). betsmedia2, 2026-12-09.
//
// BETS-RUN STEP "bet outside" (runBetOutside; never throws; one note), called after the media step:
//   1. CROWDS. Reads the other crowds' open markets into crowd_markets: at most ONE list request a run. Manifold's
//      three lists (most liquid, most traded today, most popular; a thousand markets each) are each read every six
//      hours, PredictIt's one feed every hour. A refusal (403, 418, 429, 451) pauses that host for six hours, or for
//      as long as it asks; nothing else is tried in its place. Markets not seen for three days are removed.
//   2. MATCH. At most every 30 minutes, every open event is set against the stored markets (crowd-match.ts), the
//      other exchange's paired outcomes (the board's own pairing) and the references already written for its bets
//      (bet_refs), and bet_outside is rewritten. A multiple-choice Manifold market whose wording agrees but whose
//      answers are not stored yet has them read: at most four market reads a run.
//   3. kv "bet-outside-summary" keeps the counts by kind of question for the health page and the report.
// Neither exchange is asked anything.
//
// PAGE VIEW (outsideForCards, outsideForEvent): reads bet_outside only. An event with nothing stored gets the "why
// nothing" line of its kind of question. No outside request.
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node test can run this file.
import type { Sql } from "../db.ts";
import { lineWords } from "../game-start.ts";
import type { CrowdMarket } from "./crowd-match.ts";
import { MANIFOLD_LISTS, PREDICTIT_FEED, manifoldListUrl, manifoldMarketUrl, parseManifoldAnswers, parseManifoldList, parsePredictIt } from "./crowd-sources.ts";
import { OUTSIDE_FAMILIES, outsideFamilyOf, type OutsideFamilyId } from "./families.ts";
import { OUTSIDE_VERSION, buildOutside, crowdIndex, crowdRows, emptyOutside, type EventForOutside, type ExchangePair, type OutsideSummary, type RefIn } from "./outside-read.ts";

export const CROWD_STATE_KEY = "crowd-markets-state";
export const OUTSIDE_SUMMARY_KEY = "bet-outside-summary";
const UA = "PulseDesk/1.0";
const FETCH_MS = 12_000;
const MAX_BYTES = 6_000_000;
const MANIFOLD_EVERY_MS = 6 * 3600_000;
const PREDICTIT_EVERY_MS = 60 * 60_000;
const REFUSAL_HOLD_MS = 6 * 3600_000;
const KEEP_DAYS = 3;
const MATCH_EVERY_MIN = 30;
const ANSWER_READS = 4;
const ANSWERS_FRESH_MS = 12 * 3600_000;
const REFUSALS = new Set([403, 418, 429, 451]);

type ListState = { lastTry?: string; lastOk?: string; note?: string; n?: number };
type CrowdState = { lists?: Record<string, ListState>; held?: Record<string, { until: string; status: number }> };

const asJson = <T,>(v: unknown): T | null => {
  try {
    return (typeof v === "string" ? JSON.parse(v) : v) as T;
  } catch {
    return null;
  }
};
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [key])) as Array<{ value: unknown }>;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
}

export type CrowdDeps = { fetch?: typeof fetch; now?: number };

const LISTS: Array<{ id: string; host: string; url: string; every: number; parse: (json: unknown, now: number) => CrowdMarket[] }> = [
  ...MANIFOLD_LISTS.map((sort) => ({ id: `manifold:${sort}`, host: "api.manifold.markets", url: manifoldListUrl(sort), every: MANIFOLD_EVERY_MS, parse: (json: unknown) => parseManifoldList(json) })),
  { id: "predictit", host: "www.predictit.org", url: PREDICTIT_FEED, every: PREDICTIT_EVERY_MS, parse: parsePredictIt },
];

async function getJson(f: typeof fetch, url: string): Promise<{ status: number; json: unknown; retryAfter: number | null }> {
  const r = await f(url, { headers: { "User-Agent": UA, Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(FETCH_MS) });
  const ra = Number(r.headers.get("retry-after"));
  if (r.status !== 200) {
    await r.body?.cancel().catch(() => undefined);
    return { status: r.status, json: null, retryAfter: Number.isFinite(ra) && ra > 0 ? ra : null };
  }
  const text = (await r.text()).slice(0, MAX_BYTES);
  return { status: 200, json: asJson<unknown>(text), retryAfter: null };
}

async function storeMarkets(sql: Sql, markets: CrowdMarket[], now: number): Promise<number> {
  let n = 0;
  for (let i = 0; i < markets.length; i += 400) {
    const chunk = markets.slice(i, i + 400).map((m) => ({ source: m.source, id: m.id, question: m.question, url: m.url, type: m.type, chance: m.chance, answers: m.answers, traders: m.traders, closes_at: m.closesAt, as_of: m.asOf }));
    // A list read carries no answers for a multiple-choice Manifold market: the stored ones are kept.
    const rows = (await sql.query(
      `insert into crowd_markets (source, id, question, url, type, chance, answers, answers_at, traders, closes_at, as_of, fetched)
       select x.source, x.id, x.question, x.url, x.type, x.chance, x.answers, case when x.answers is null then null else $2::timestamptz end, x.traders, x.closes_at::timestamptz, x.as_of::timestamptz, $2::timestamptz
       from jsonb_to_recordset($1::jsonb) as x(source text, id text, question text, url text, type text, chance double precision, answers jsonb, traders integer, closes_at text, as_of text)
       on conflict (source, id) do update set question = excluded.question, url = excluded.url, type = excluded.type, chance = excluded.chance,
         answers = coalesce(excluded.answers, crowd_markets.answers), answers_at = coalesce(excluded.answers_at, crowd_markets.answers_at),
         traders = excluded.traders, closes_at = excluded.closes_at, as_of = excluded.as_of, fetched = excluded.fetched
       returning id`,
      [JSON.stringify(chunk), new Date(now).toISOString()],
    )) as unknown[];
    n += rows.length;
  }
  return n;
}

/** Step 1: at most one list read. Never throws. */
export async function collectCrowds(sql: Sql, deps: CrowdDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const f = deps.fetch ?? fetch;
  try {
    const state = (await kvGet<CrowdState>(sql, CROWD_STATE_KEY)) ?? {};
    const lists = state.lists ?? {};
    const held = state.held ?? {};
    const due = LISTS.filter((l) => !(held[l.host] && Date.parse(held[l.host].until) > now))
      .map((l) => ({ l, last: Date.parse(lists[l.id]?.lastTry ?? "") }))
      .filter(({ l, last }) => !Number.isFinite(last) || now - last >= l.every - 30_000)
      .sort((a, b) => (Number.isFinite(a.last) ? a.last : 0) - (Number.isFinite(b.last) ? b.last : 0))[0]?.l;
    if (!due) return "crowds: nothing due";
    lists[due.id] = { ...lists[due.id], lastTry: new Date(now).toISOString() };
    await kvSet(sql, CROWD_STATE_KEY, { lists, held });
    let note: string;
    try {
      const r = await getJson(f, due.url);
      if (REFUSALS.has(r.status)) {
        const until = new Date(now + Math.max(REFUSAL_HOLD_MS, (r.retryAfter ?? 0) * 1000)).toISOString();
        held[due.host] = { until, status: r.status };
        note = `${due.id} refused (${r.status}); ${due.host} left alone until ${until.slice(0, 16)}Z`;
        lists[due.id] = { ...lists[due.id], note: `answered ${r.status}` };
      } else if (r.status !== 200 || r.json == null) {
        note = `${due.id} answered ${r.status}`;
        lists[due.id] = { ...lists[due.id], note };
      } else {
        const markets = due.parse(r.json, now);
        const n = await storeMarkets(sql, markets, now);
        // kpm156: beside it, how each PredictIt figure was made, for version 2 of the outside view. Version 1 does not read it.
        if (due.id === "predictit" && n) await Promise.all([import("../kpm156/predictit-fields.ts"), import("../kpm156/newest.ts")]).then(([m, k]) => kvSet(sql, k.PREDICTIT_KEY, m.fieldsOfFeed(r.json, now))).catch(() => undefined);
        // kpm196: from the same answer, each question's end dates and both sides of its quotes. No request is added, and no version reads them yet.
        if (due.id === "predictit" && n) await import("../kpm196/words-kept.ts").then((m) => m.keepPredictItWords(sql, r.json, now)).catch(() => undefined);
        delete held[due.host];
        lists[due.id] = { ...lists[due.id], lastOk: new Date(now).toISOString(), note: `${n} markets`, n };
        note = `${due.id} ${n} markets`;
      }
    } catch (e) {
      note = `${due.id} did not answer (${e instanceof Error ? e.name : "error"})`;
      lists[due.id] = { ...lists[due.id], note };
    }
    await kvSet(sql, CROWD_STATE_KEY, { lists, held });
    await sql.query(`delete from crowd_markets where fetched < $1::timestamptz`, [new Date(now - KEEP_DAYS * 86400_000).toISOString()]).catch(() => undefined);
    return `crowds: ${note}`;
  } catch (e) {
    return `crowds failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

/** The stored crowd markets, as the matcher reads them. */
export async function storedCrowds(sql: Sql, now = Date.now()): Promise<{ markets: CrowdMarket[]; newest: string | null; answersAt: Map<string, number> }> {
  const rows = (await sql.query(`select source, id, question, url, type, chance, answers, answers_at, traders, closes_at, as_of, fetched from crowd_markets where fetched > $1::timestamptz and (closes_at is null or closes_at > $2::timestamptz) limit 12000`, [new Date(now - KEEP_DAYS * 86400_000).toISOString(), new Date(now).toISOString()]).catch(() => [])) as Array<Record<string, unknown>>;
  const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
  const answersAt = new Map<string, number>();
  let newest: string | null = null;
  const markets: CrowdMarket[] = rows.map((r) => {
    const fetched = iso(r.fetched);
    if (fetched && (!newest || fetched > newest)) newest = fetched;
    if (r.answers_at) answersAt.set(`${r.source}|${r.id}`, Date.parse(String(iso(r.answers_at))));
    return { source: String(r.source), id: String(r.id), question: String(r.question), url: String(r.url), type: r.type === "multi" ? "multi" : "binary", chance: r.chance == null ? null : Number(r.chance), answers: asJson<CrowdMarket["answers"]>(r.answers), traders: r.traders == null ? null : Number(r.traders), closesAt: iso(r.closes_at), asOf: iso(r.as_of) ?? fetched };
  });
  return { markets, newest, answersAt };
}

export type OutsideEvent = EventForOutside & { lead: Array<{ id: string; label: string }>; exchange: ExchangePair[]; dollarsDay: number };

/** How many of an event's outcomes the matchers read (the card shows six; a field of candidates has many more). */
export const EVENT_OUTCOMES = 40;

/** The open events with up to forty outcomes each and the other exchange's paired prices, most traded first. */
export async function openEventsWide(sql: Sql, now: number): Promise<OutsideEvent[]> {
  const [{ storedBoard }, { otherIndex }, { subjectOf, dollarsDay }] = await Promise.all([import("../bets-board.server.ts"), import("../bet-value.ts"), import("../bets-board.ts")]);
  const s = await storedBoard(sql, now);
  const rows = s.rows as Parameters<typeof otherIndex>[0];
  const otherFor = otherIndex(rows, s.matched);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    if (r.price == null || (r.closesAt && Date.parse(r.closesAt) <= now)) continue;
    const k = `${r.venue}|${r.eventId || r.id}`;
    const list = groups.get(k);
    if (list) list.push(r);
    else groups.set(k, [r]);
  }
  const out: OutsideEvent[] = [];
  for (const list of groups.values()) {
    const head = list[0];
    const exclusive = list.some((r) => r.exclusive) && list.length > 1;
    const sorted = [...list].sort((a, b) => (exclusive ? (b.price ?? -1) - (a.price ?? -1) : dollarsDay(b) - dollarsDay(a)) || a.outcome.localeCompare(b.outcome, "en"));
    const outcomes = sorted.slice(0, EVENT_OUTCOMES).map((r) => ({ id: r.id, label: r.outcome || r.event }));
    const exchange: ExchangePair[] = [];
    for (const r of sorted.slice(0, EVENT_OUTCOMES)) {
      const t = otherFor(r);
      if (t && t.price != null) exchange.push({ venue: t.venue, outcomeId: r.id, label: r.outcome || r.event, price: t.price, url: t.url ?? null, at: t.seenAt ?? null });
    }
    out.push({ venue: head.venue, eventId: head.eventId || head.id, title: head.event, subject: subjectOf(head.category, head.event), closesAt: list.map((r) => r.closesAt).filter((x): x is string => !!x).sort()[0] ?? null, outcomes, lead: outcomes.slice(0, 3), exchange, dollarsDay: list.reduce((a, r) => a + dollarsDay(r), 0) });
  }
  return out.sort((a, b) => b.dollarsDay - a.dollarsDay);
}

/** The references written in the last two days for these bets, newest per bet and family. */
async function storedRefs(sql: Sql, events: readonly OutsideEvent[], now: number): Promise<Map<string, RefIn[]>> {
  const out = new Map<string, RefIn[]>();
  const rows = (await sql.query(`select distinct on (r.venue, r.id, r.family) r.venue, r.id, r.event_id, r.family, r.outcome, r.p, r.inputs, r.source_as_of, r.test_id, to_jsonb(r)->>'starts_at' as starts_at from bet_refs r where r.at > now() - interval '2 days' order by r.venue, r.id, r.family, r.at desc limit 20000`).catch(() => [])) as Array<Record<string, unknown>>;
  if (!rows.length) return out;
  const { SPECS } = await import("../bet-models/types.ts");
  const known = new Map<string, OutsideEvent>();
  for (const e of events) for (const o of e.outcomes) known.set(`${e.venue}|${o.id}`, e);
  for (const r of rows) {
    const e = known.get(`${r.venue}|${r.id}`);
    if (!e) continue;
    const spec = (SPECS as Record<string, { method: string; testId: string } | undefined>)[String(r.family)];
    const past = r.family === "sports" ? lineWords({ venue: String(r.venue), id: String(r.id), stated: [r.starts_at == null ? null : String(r.starts_at)] }, now) : null;
    const label = e.outcomes.find((o) => o.id === r.id)?.label ?? String(r.outcome ?? "");
    const k = `${e.venue}|${e.eventId}`;
    out.set(k, [...(out.get(k) ?? []), { family: String(r.family), outcomeId: String(r.id), label, p: Number(r.p), method: spec?.method ?? "a reference from an outside source", asOf: String(r.source_as_of || "") || null, status: "untested", testId: spec?.testId ?? (String(r.test_id || "") || null), ...(past ? { past } : {}) }]);
  }
  return out;
}

export type OutsideCounts = { events: number; same: number; proxy: number; none: number };
export type OutsideBoardSummary = { at: string; events: number; done: number; same: number; proxy: number; none: number; consensus: number; crowdMarkets: number; crowdSources: string[]; crowdAt: string | null; byFamily: Record<string, OutsideCounts>; bySource: Record<string, number>; version: number };

/** "Bookmakers' line read Dec 30, 14:05 UTC: Rangers 62%, Celtic 38%." with why it is not compared; undefined with none. */
export function pastLine(refs: readonly RefIn[]): string | undefined {
  if (!refs.length) return undefined;
  const at = Date.parse(refs[0].asOf ?? "");
  const when = Number.isFinite(at) ? ` read ${new Date(at).toLocaleString("en-US", { timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} UTC` : "";
  return `${refs[0].past} Bookmakers' line${when}: ${refs.slice(0, 3).map((r) => `${r.label} ${Math.round(r.p * 100)}%`).join(", ")}.`;
}

/** Step 2 and 3. Pure but for the clock: every event's reading from the stored markets. */
export function readAllOutside(events: readonly OutsideEvent[], markets: readonly CrowdMarket[], refs: ReadonlyMap<string, RefIn[]>, checked: OutsideSummary["checked"], now: number, deadline = Infinity): { reads: Array<{ venue: string; eventId: string; read: OutsideSummary }>; need: string[]; done: number } {
  const { sigs, index } = crowdIndex(markets);
  const reads: Array<{ venue: string; eventId: string; read: OutsideSummary }> = [];
  const need = new Map<string, number>();
  let done = 0;
  for (const e of events) {
    if (Date.now() > deadline) break;
    done++;
    const { rows, needAnswers } = crowdRows(e, markets, sigs, index);
    // Most traded events first, so their markets' answers are read first.
    for (const id of needAnswers) if (!need.has(id)) need.set(id, need.size);
    // algo26: a line from before a game's start is said, not compared: no same-question row, no consensus, no gap.
    const mine = refs.get(`${e.venue}|${e.eventId}`) ?? [];
    reads.push({ venue: e.venue, eventId: e.eventId, read: buildOutside(e, { crowd: rows, exchange: e.exchange, refs: mine.filter((r) => !r.past), lead: e.lead, checked, past: pastLine(mine.filter((r) => r.past)) }, now) });
  }
  return { reads, need: [...need.keys()], done };
}

/** kv: the last event the matching pass reached. */
export const OUTSIDE_TURN_KEY = "bet-outside-reached";
const evKey = (e: { venue: string; eventId: string }) => `${e.venue}|${e.eventId}`;
/** The events in the order a run takes them: those with a figure as they come, then the others by name, going on after `after` and round again. */
export function inTurn<E extends { venue: string; eventId: string }>(events: readonly E[], has: (e: E) => boolean, after: string): E[] {
  const rest = events.filter((e) => !has(e)).sort((a, b) => (evKey(a) < evKey(b) ? -1 : evKey(a) > evKey(b) ? 1 : 0));
  const at = rest.findIndex((e) => evKey(e) > after);
  return [...events.filter(has), ...(at < 0 ? rest : [...rest.slice(at), ...rest.slice(0, at)])];
}

export async function matchBetOutside(sql: Sql, deps: CrowdDeps & { deadline?: number; force?: boolean; open?: typeof openEventsWide } = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const f = deps.fetch ?? fetch;
  try {
    const turn = (await sql.query(`insert into kv (key, value, at) values ('bet-outside-turn', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where $1::boolean or kv.at < now() - interval '${MATCH_EVERY_MIN} minutes' returning key`, [deps.force === true])) as unknown[];
    if (!turn.length) return "bet outside: matched recently";
    const [open, crowds] = await Promise.all([(deps.open ?? openEventsWide)(sql, now), storedCrowds(sql, now)]);
    const refs = await storedRefs(sql, open, now).catch(() => new Map<string, RefIn[]>());
    // kpm156 (register 2026-12-30-kpm156-outside-matching-resumes): the time given does not reach every event, so the ones
    // with a figure come first and the rest go on from where the last run stopped.
    const have = new Set(((await sql.query(`select venue, event_id from bet_outside`)) as Array<{ venue: string; event_id: string }>).map((r) => `${r.venue}|${r.event_id}`));
    const events = inTurn(open, (e) => have.has(evKey(e)) || refs.has(evKey(e)), (await kvGet<{ after?: string }>(sql, OUTSIDE_TURN_KEY))?.after ?? "");
    const sources = [...new Set(crowds.markets.map((m) => m.source))].map((s) => (s === "manifold" ? "Manifold" : s === "predictit" ? "PredictIt" : s)).sort();
    const checked = { crowdMarkets: crowds.markets.length, crowdSources: sources, crowdAt: crowds.newest };
    const { reads, need, done } = readAllOutside(events, crowds.markets, refs, checked, now, deps.deadline ?? Date.now() + 10_000);
    // Answers of the multiple-choice Manifold markets whose wording agrees: a few a run, the rest next run.
    let read = 0;
    const state = (await kvGet<CrowdState>(sql, CROWD_STATE_KEY)) ?? {};
    const heldUntil = Date.parse(state.held?.["api.manifold.markets"]?.until ?? "");
    const stale = [...crowds.markets.filter((m) => m.source === "manifold" && m.type === "multi" && m.answers && now - (crowds.answersAt.get(`manifold|${m.id}`) ?? 0) > ANSWERS_FRESH_MS && reads.some((r) => r.read.rows.some((x) => x.url === m.url))).map((m) => m.id)];
    if (!(Number.isFinite(heldUntil) && heldUntil > now)) {
      for (const id of [...need, ...stale].slice(0, ANSWER_READS)) {
        if (Date.now() > (deps.deadline ?? Infinity)) break;
        try {
          const r = await getJson(f, manifoldMarketUrl(id));
          if (REFUSALS.has(r.status)) {
            await kvSet(sql, CROWD_STATE_KEY, { lists: state.lists ?? {}, held: { ...(state.held ?? {}), "api.manifold.markets": { until: new Date(now + Math.max(REFUSAL_HOLD_MS, (r.retryAfter ?? 0) * 1000)).toISOString(), status: r.status } } });
            break;
          }
          const answers = r.status === 200 ? parseManifoldAnswers(r.json) : null;
          // kpm196: the same answer holds the market's own words on how it ends, kept for version 3's same-question check.
          if (r.status === 200) await import("../kpm196/words-kept.ts").then((m) => m.keepManifoldWords(sql, r.json, now)).catch(() => undefined);
          // A market with no readable answers is marked read, so it is not asked for again every run.
          await sql.query(`update crowd_markets set answers = $3::jsonb, answers_at = $4::timestamptz where source = 'manifold' and id = $1 and ($2::boolean or answers is null)`, [id, answers != null, JSON.stringify(answers ?? []), new Date(now).toISOString()]);
          read++;
        } catch {
          break;
        }
      }
    }
    const keep = reads.filter((r) => r.read.state !== "none" || r.read.past);
    for (let i = 0; i < keep.length; i += 300) {
      await sql.query(
        `insert into bet_outside (venue, event_id, at, read)
         select x.venue, x.event_id, $2::timestamptz, x.read from jsonb_to_recordset($1::jsonb) as x(venue text, event_id text, read jsonb)
         on conflict (venue, event_id) do update set at = excluded.at, read = excluded.read`,
        [JSON.stringify(keep.slice(i, i + 300).map((r) => ({ venue: r.venue, event_id: r.eventId, read: r.read }))), new Date(now).toISOString()],
      );
    }
    // A row goes when its event is no longer open, or was reached now and has nothing. Events not reached keep theirs.
    const waiting = events.slice(done);
    await sql.query(`delete from bet_outside b where b.at < $1::timestamptz and not exists (select 1 from unnest($2::text[], $3::text[]) as w(venue, event_id) where w.venue = b.venue and w.event_id = b.event_id)`, [new Date(now).toISOString(), waiting.map((e) => e.venue), waiting.map((e) => e.eventId)]);
    if (done) await kvSet(sql, OUTSIDE_TURN_KEY, { after: waiting.length ? evKey(events[done - 1]) : "" });
    const byFamily: OutsideBoardSummary["byFamily"] = {};
    const bySource: Record<string, number> = {};
    let consensus = 0;
    for (const r of reads) {
      const c = (byFamily[r.read.family] ??= { events: 0, same: 0, proxy: 0, none: 0 });
      c.events++;
      c[r.read.state]++;
      if (r.read.consensus) consensus++;
      for (const s of new Set(r.read.rows.filter((x) => x.relation === "same").map((x) => x.sourceName))) bySource[s] = (bySource[s] ?? 0) + 1;
    }
    const total = (k: "same" | "proxy" | "none") => reads.filter((r) => r.read.state === k).length;
    const summary: OutsideBoardSummary = { at: new Date(now).toISOString(), events: events.length, done, same: total("same"), proxy: total("proxy"), none: total("none"), consensus, crowdMarkets: crowds.markets.length, crowdSources: sources, crowdAt: crowds.newest, byFamily, bySource, version: OUTSIDE_VERSION };
    await kvSet(sql, OUTSIDE_SUMMARY_KEY, summary);
    return `bet outside: ${summary.same} of ${done} events with a same-question outside figure, ${summary.proxy} more with a labelled proxy (${crowds.markets.length} crowd markets${need.length ? `; ${read} of ${need.length} answer reads` : ""}${done < events.length ? `; ${events.length - done} left for the next run` : ""})`;
  } catch (e) {
    return `bet outside failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

/** The bets run's step. Never throws. */
export async function runBetOutside(sql: Sql, deadline = Date.now() + 12_000): Promise<string> {
  const crowds = await collectCrowds(sql).catch((e) => `crowds failed: ${e instanceof Error ? e.message : "unknown"}`);
  const match = Date.now() > deadline - 3000 ? "bet outside skipped: out of time" : await matchBetOutside(sql, { deadline }).catch((e) => `bet outside failed: ${e instanceof Error ? e.message : "unknown"}`);
  return `${crowds}; ${match}`;
}

// ------------------------------------------------------------------ the page

const isSummary = (x: unknown): x is OutsideSummary => !!x && typeof x === "object" && (x as OutsideSummary).v === 1 && Array.isArray((x as OutsideSummary).rows);

/** The stored outside readings of the given events, by "venue|eventId". Events with nothing stored get their kind's "why nothing" line. Reads only. */
export async function outsideForEvents(sql: Sql, events: ReadonlyArray<EventForOutside>, now = Date.now()): Promise<Record<string, OutsideSummary>> {
  const out: Record<string, OutsideSummary> = {};
  if (!events.length) return out;
  const [rows, board] = await Promise.all([
    sql.query(`select m.venue, m.event_id, m.read from bet_outside m join unnest($1::text[], $2::text[]) as k(venue, event_id) on m.venue = k.venue and m.event_id = k.event_id`, [events.map((e) => e.venue), events.map((e) => e.eventId)]).catch(() => []) as Promise<Array<{ venue: string; event_id: string; read: unknown }>>,
    kvGet<OutsideBoardSummary>(sql, OUTSIDE_SUMMARY_KEY).catch(() => null),
  ]);
  const kept = new Map(rows.map((r) => [`${r.venue}|${r.event_id}`, asJson<OutsideSummary>(r.read)]));
  const checked = { crowdMarkets: board?.crowdMarkets ?? 0, crowdSources: board?.crowdSources ?? [], crowdAt: board?.crowdAt ?? null };
  for (const e of events) {
    const k = `${e.venue}|${e.eventId}`;
    const read = kept.get(k);
    out[k] = isSummary(read) ? read : emptyOutside(e, checked, now);
  }
  return out;
}

/** What the health page says about the step: counts by kind of question, the crowd lists' ages and any held host. */
export async function outsideHealth(sql: Sql, now = Date.now()): Promise<{ summary: OutsideBoardSummary | null; lists: Record<string, ListState>; held: Record<string, { until: string; status: number }>; quiet: string[]; families: Array<{ id: string; label: string } & OutsideCounts> }> {
  const [summary, state] = await Promise.all([kvGet<OutsideBoardSummary>(sql, OUTSIDE_SUMMARY_KEY).catch(() => null), kvGet<CrowdState>(sql, CROWD_STATE_KEY).catch(() => null)]);
  const lists = state?.lists ?? {};
  // A list is quiet when its last good read is more than three intervals old.
  const quiet = LISTS.filter((l) => {
    const ok = Date.parse(lists[l.id]?.lastOk ?? "");
    return Number.isFinite(Date.parse(lists[l.id]?.lastTry ?? "")) && (!Number.isFinite(ok) || now - ok > 3 * l.every);
  }).map((l) => l.id);
  const families = Object.entries(summary?.byFamily ?? {}).map(([id, c]) => ({ id, label: OUTSIDE_FAMILIES[id as OutsideFamilyId]?.label ?? id, ...c }));
  return { summary, lists, held: state?.held ?? {}, quiet, families };
}

export { outsideFamilyOf };
