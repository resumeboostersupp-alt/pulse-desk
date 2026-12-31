// sent1 (2026-12-30): what people and central banks say, three new stored inputs, each off until its dry read
// (/api/jobs?mode=voices-dry&feed=...&dry=1, stores nothing) is clean and mode=voices-on&feed=... is called.
//
//   feed:voices-mastodon   mastodon.social         7 public tag pages every half hour, 2.5 seconds apart, no key
//   feed:voices-lemmy      lemmy.world             1 public community page every half hour (its robots file: 60 s), no key
//   feed:voices-speeches   www.bis.org, www.federalreserve.gov   one feed each every six hours, no key
//   feed:voices-writing    libertystreeteconomics.newyorkfed.org, www.federalreserve.gov, www.ecb.europa.eu   sent3: what
//                          the banks' economists write, one feed each every twelve hours, no key
//
// Terms, read before the first request: research/sent/sources.json. The rules (once, clock, people) are the register's:
// 2026-12-30-sent1-how-a-voice-source-is-added. Only the collector's warm step asks. A refusal pauses the feed for a day
// and no other host or client is tried. No chance, rule, test or word on the site reads the counts.
import { randomBytes } from "node:crypto";
import { FeedRefused, loadFeed, makeGetter, safeFeed, type FeedDeps, type FeedView, type Getter } from "../feed-cache.server.ts";
import { ruleFor } from "../feed-classes.ts";
import { oldPauseLapsed } from "../ingest/stored-pauses.ts";
import type { Sql } from "../db.ts";
import { bankWriting, bisSpeeches, clockOf, fedSpeeches, hash, lemmyItems, mastodonItems, minuteOfDay, toStore, type RawItem, type Speech, type VoiceItem, type VoiceSource, WRITING, type WritingSource } from "./items.ts";
import { makeMatcher, RULES_VERSION, subjectsOf, type Matcher } from "./match.ts";
import { BIS_HOST, BIS_URL, COMMUNITIES, communityUrl, FED_HOST, FED_URL, LEMMY_HOST, MASTODON_HOST, TAG_GAP_MS, TAGS, TAGS_A_RUN, tagUrl, turn } from "./places.ts";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const FEEDS = ["mastodon", "lemmy", "speeches", "writing"] as const;
export type VoiceFeed = (typeof FEEDS)[number];
export const KEY: Record<VoiceFeed, string> = { mastodon: "feed:voices-mastodon", lemmy: "feed:voices-lemmy", speeches: "feed:voices-speeches", writing: "feed:voices-writing" };
export const EVERY_MS: Record<VoiceFeed, number> = { mastodon: 30 * MIN, lemmy: 30 * MIN, speeches: 6 * HOUR, writing: 12 * HOUR };
export const SOURCE: Record<VoiceFeed, string> = { mastodon: "Mastodon (public posts under fixed tags)", lemmy: "Lemmy (lemmy.world communities)", speeches: "Central bank speeches (BIS and Federal Reserve)", writing: "Central banks' economists (New York Fed, Federal Reserve, ECB)" };
export const modeKey = (feed: VoiceFeed) => `voices-${feed}-mode`;
export const offText = (feed: VoiceFeed) => `off until its dry read is clean and mode=voices-on&feed=${feed} is called`;
/** Rows a table may hold; at the ceiling its reader stops until the owner decides. */
export const CEILING = { voice_items: 40_000, voice_hours: 400_000, bank_speeches: 20_000 } as const;
/** The words go before 72 hours, the writer's hash before 48: an hour early, because the cleaner runs each half hour. */
export const KEEP = { wordsMs: 71 * HOUR, writerMs: 47 * HOUR, rowMs: 8 * DAY } as const;
const SALT_KEY = "voices-salt";

export type VoicesDeps = FeedDeps & { sleep?: (ms: number) => Promise<void>; matcher?: Matcher };
const obj = (v: unknown): Record<string, unknown> | null => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v) as unknown; } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
};
async function kv(sql: Sql, key: string): Promise<Record<string, unknown> | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return obj(row?.value ?? null);
}
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
export const isOn = async (sql: Sql, feed: VoiceFeed): Promise<boolean> => (await kv(sql, modeKey(feed)))?.on === true;
export async function setVoices(sql: Sql, feed: VoiceFeed, on: boolean, now: number = Date.now()) {
  await put(sql, modeKey(feed), { on, at: new Date(now).toISOString() });
  return { ok: true, feed, on, key: modeKey(feed) };
}

let memo: Matcher | null = null;
async function siteMatcher(): Promise<Matcher> {
  if (memo) return memo;
  const [{ universe }, { cheapUniverse }] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts")]);
  return (memo = makeMatcher([...universe.markets, ...cheapUniverse.markets].map((m) => ({ symbol: m.s, name: m.n }))));
}
/** Today's salt. A new UTC day draws a new one over the old, so yesterday's writers cannot be known again. */
async function saltOf(sql: Sql, now: number): Promise<string> {
  const day = new Date(now).toISOString().slice(0, 10), kept = await kv(sql, SALT_KEY);
  if (kept?.day === day && typeof kept.salt === "string") return kept.salt;
  const salt = randomBytes(24).toString("hex");
  await put(sql, SALT_KEY, { day, salt });
  return salt;
}

// ------------------------------------------------------------------ the reads

type Page = { raw: RawItem[]; asked: number; read: number; next: number };
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** The next few pages in turn, one at a time. Null when none could be read; a refusal ends the run (FeedRefused). */
async function readPages(get: Getter, feed: "mastodon" | "lemmy", from: number, sleep: (ms: number) => Promise<void>, many?: number): Promise<Page | null> {
  const t = feed === "mastodon" ? turn(TAGS, from, many ?? TAGS_A_RUN) : turn(COMMUNITIES, from, 1), raw: RawItem[] = [];
  let read = 0;
  for (const [i, place] of t.read.entries()) {
    if (i) await sleep(TAG_GAP_MS);
    const page = await get(feed === "mastodon" ? tagUrl(place) : communityUrl(place));
    const items = feed === "mastodon" ? mastodonItems(page, place) : lemmyItems(page, place);
    if (items) { read++; raw.push(...items); }
  }
  return read ? { raw, asked: t.read.length, read, next: t.next } : null;
}
async function readSpeeches(get: Getter): Promise<{ rows: Speech[]; bis: number; fed: number } | null> {
  const bis = bisSpeeches(String((await get(BIS_URL, { as: "text" })) ?? "")), fed = fedSpeeches(String((await get(FED_URL, { as: "text" })) ?? ""));
  return bis?.length || fed?.length ? { rows: [...(bis ?? []), ...(fed ?? [])], bis: bis?.length ?? 0, fed: fed?.length ?? 0 } : null;
}
type Written = { rows: Speech[]; by: Record<WritingSource, number | null> };
/** The three feeds one after the other. One that does not answer leaves the others; a refusal ends the run. */
async function readWriting(get: Getter): Promise<Written | null> {
  const rows: Speech[] = [], by = { liberty: null, "feds-notes": null, "ecb-blog": null } as Written["by"];
  for (const s of Object.keys(WRITING) as WritingSource[]) {
    const got = await get(WRITING[s].url, { as: "text" }).then((x) => bankWriting(String(x ?? ""), s), (e) => { if (e instanceof FeedRefused) throw e; return null; });
    if (got) { by[s] = got.length; rows.push(...got); }
  }
  return rows.length ? { rows, by } : null;
}

// ------------------------------------------------------------------ the store

const full = async (sql: Sql, table: keyof typeof CEILING): Promise<boolean> => {
  const [r] = table === "voice_items" ? await sql<{ n: number }>`select count(*)::int as n from voice_items` : table === "voice_hours" ? await sql<{ n: number }>`select count(*)::int as n from voice_hours` : await sql<{ n: number }>`select count(*)::int as n from bank_speeches`;
  return Number(r.n) >= CEILING[table];
};
export type Added = { read: number; added: number; repeated: number; named: number };
/** Stores the new items and adds them to their hours. An item already held changes nothing. */
export async function storeItems(sql: Sql, source: VoiceSource, items: readonly VoiceItem[], matcher: Matcher, now: number): Promise<Added> {
  const readAt = new Date(now).toISOString();
  let added = 0, repeated = 0, named = 0;
  if (items.length) {
    const held = new Set((await sql<{ id: string }>`select id from voice_items where source = ${source} and id = any(${items.map((i) => i.id)}::text[])`).map((r) => r.id));
    const fresh = items.filter((i) => !held.has(i.id));
    // The same words within a day, from any source, held or in this very read: the first read stands.
    const seen = new Map<string, number[]>();
    for (const r of await sql<{ same: string; at: string | Date }>`select same, at from voice_items where same = any(${fresh.flatMap((i) => (i.same ? [i.same] : []))}::text[]) and not repeated`) seen.set(r.same, [...(seen.get(r.same) ?? []), new Date(r.at).getTime()]);
    const rows = fresh.map((i) => {
      const t = Date.parse(i.at), again = i.same != null && (seen.get(i.same) ?? []).some((x) => Math.abs(x - t) <= DAY);
      if (i.same && !again) seen.set(i.same, [...(seen.get(i.same) ?? []), t]);
      const s = subjectsOf(matcher, i.words, i.lang);
      if (again) repeated++;
      if (s.length) named++;
      return { id: i.id, at: i.at, read_at: readAt, writer: i.writer, words: i.words, same: i.same, program: i.program, link: i.link, repeated: again, subjects: s.map((x) => x.subject), tones: s.map((x) => x.tone) };
    });
    if (rows.length) {
      const got = await sql`insert into voice_items (source, id, at, read_at, writer, words, same, program, link, repeated, subjects, tones)
        select ${source}, r.id, r.at, r.read_at, r.writer, r.words, r.same, r.program, r.link, r.repeated, array(select jsonb_array_elements_text(r.subjects)), array(select jsonb_array_elements_text(r.tones)::smallint)
        from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(id text, at timestamptz, read_at timestamptz, writer text, words text, same text, program boolean, link boolean, repeated boolean, subjects jsonb, tones jsonb)
        on conflict do nothing returning id`;
      added = got.length;
    }
  }
  // One statement: an item is marked counted and added to its hours together, or neither. "Before" reads the rows as they
  // stood, so a writer already counted for that subject and hour is not counted again.
  await sql`with fresh as (
      update voice_items set counted = true where source = ${source} and not counted returning id, at, read_at, writer, program, link, repeated, subjects, tones
    ), told as (
      select f.id, date_trunc('hour', f.at) as hour, f.read_at, f.writer, f.program, f.link, f.repeated, u.subject, u.tone, not (f.program or f.link or f.repeated) as own
      from fresh f cross join lateral unnest(array_append(f.subjects, 'all'), array_append(f.tones, 0::smallint)) as u(subject, tone)
    ), marked as (
      select t.*, t.own and not exists (select 1 from voice_items b where b.source = ${source} and b.counted and b.writer = t.writer and not (b.program or b.link or b.repeated)
        and b.at >= t.hour and b.at < t.hour + interval '1 hour' and (t.subject = 'all' or t.subject = any(b.subjects))) as first_word
      from told t
    )
    insert into voice_hours (source, subject, hour, rules, items, voices, links, programs, doubles, good, bad, first_read_at, last_read_at)
    select ${source}, subject, hour, ${RULES_VERSION}::int, count(*) filter (where not repeated), count(distinct writer) filter (where first_word),
      count(*) filter (where link and not program and not repeated), count(*) filter (where program and not repeated), count(*) filter (where repeated),
      count(distinct writer) filter (where first_word and tone > 0), count(distinct writer) filter (where first_word and tone < 0), min(read_at), max(read_at)
    from marked group by subject, hour
    on conflict (source, subject, hour, rules) do update set items = voice_hours.items + excluded.items, voices = voice_hours.voices + excluded.voices, links = voice_hours.links + excluded.links,
      programs = voice_hours.programs + excluded.programs, doubles = voice_hours.doubles + excluded.doubles, good = voice_hours.good + excluded.good, bad = voice_hours.bad + excluded.bad, last_read_at = greatest(voice_hours.last_read_at, excluded.last_read_at)`;
  return { read: items.length, added, repeated, named };
}
export async function storeSpeeches(sql: Sql, rows: readonly Speech[], now: number): Promise<number> {
  const got = await sql`insert into bank_speeches (source, id, day, at, read_at, who, title, link)
    select r.source, r.id, r.day, r.at, ${new Date(now).toISOString()}::timestamptz, r.who, r.title, r.link
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(source text, id text, day date, at timestamptz, who text, title text, link text) on conflict do nothing returning id`;
  return got.length;
}
/** The registered privacy rule, carried out: runs whether or not a reader is on. */
export async function cleanVoices(sql: Sql, now: number = Date.now()) {
  const before = (ms: number) => new Date(now - ms).toISOString();
  const words = await sql`update voice_items set words = '', same = null where read_at < ${before(KEEP.wordsMs)}::timestamptz and (words <> '' or same is not null) returning id`;
  const writers = await sql`update voice_items set writer = null where read_at < ${before(KEEP.writerMs)}::timestamptz and writer is not null returning id`;
  const rows = await sql`delete from voice_items where read_at < ${before(KEEP.rowMs)}::timestamptz returning id`;
  const salt = await sql`delete from kv where key = ${SALT_KEY} and value->>'day' < ${new Date(now).toISOString().slice(0, 10)} returning key`;
  return { words: words.length, writers: writers.length, rows: rows.length, salt: salt.length };
}
async function toClean(sql: Sql, now: number): Promise<boolean> {
  const before = (ms: number) => new Date(now - ms).toISOString();
  const [r] = await sql<{ due: boolean }>`select exists(select 1 from voice_items where (read_at < ${before(KEEP.wordsMs)}::timestamptz and (words <> '' or same is not null)) or (read_at < ${before(KEEP.writerMs)}::timestamptz and writer is not null) or read_at < ${before(KEEP.rowMs)}::timestamptz)
    or exists(select 1 from kv where key = ${SALT_KEY} and value->>'day' < ${new Date(now).toISOString().slice(0, 10)}) as due`;
  return r?.due === true;
}

// ------------------------------------------------------------------ the feeds

export type PagesKept = Added & { asked: number; pages: number; next: number; leftOut: number };
async function takePages(sql: Sql, get: Getter, feed: "mastodon" | "lemmy", from: number, deps: VoicesDeps, now: number): Promise<PagesKept | null> {
  if ((await full(sql, "voice_items")) || (await full(sql, "voice_hours"))) throw new Error("its table is at its ceiling");
  const page = await readPages(get, feed, from, deps.sleep ?? wait);
  if (!page) return null;
  const { items, leftOut } = toStore(page.raw, await saltOf(sql, now), now);
  const got = await storeItems(sql, feed, items, deps.matcher ?? (await siteMatcher()), now);
  return { ...got, asked: page.asked, pages: page.read, next: page.next, leftOut };
}
const nextOf = async (sql: Sql, feed: "mastodon" | "lemmy"): Promise<number> => Number(obj((await kv(sql, KEY[feed]))?.data)?.next ?? 0);
async function loadMastodon(sql: Sql, deps: VoicesDeps): Promise<FeedView<PagesKept>> {
  const now = deps.now ?? Date.now(), from = await nextOf(sql, "mastodon");
  return loadFeed<PagesKept>({
    key: "feed:voices-mastodon", source: SOURCE.mastodon, refreshMs: EVERY_MS.mastodon, budgetMs: 50_000, timeoutMs: 10_000,
    read: (get) => takePages(sql, get, "mastodon", from, deps, now),
  }, { ...deps, sql: sql as FeedDeps["sql"], now });
}
async function loadLemmy(sql: Sql, deps: VoicesDeps): Promise<FeedView<PagesKept>> {
  const now = deps.now ?? Date.now(), from = await nextOf(sql, "lemmy");
  return loadFeed<PagesKept>({
    key: "feed:voices-lemmy", source: SOURCE.lemmy, refreshMs: EVERY_MS.lemmy, budgetMs: 15_000, timeoutMs: 10_000,
    read: (get) => takePages(sql, get, "lemmy", from, deps, now),
  }, { ...deps, sql: sql as FeedDeps["sql"], now });
}
export type SpeechesKept = { bis: number; fed: number; added: number };
async function loadSpeeches(sql: Sql, deps: VoicesDeps): Promise<FeedView<SpeechesKept>> {
  const now = deps.now ?? Date.now();
  return loadFeed<SpeechesKept>({
    key: "feed:voices-speeches", source: SOURCE.speeches, refreshMs: EVERY_MS.speeches, budgetMs: 20_000, timeoutMs: 9000,
    read: async (get) => {
      if (await full(sql, "bank_speeches")) throw new Error("its table is at its ceiling");
      const got = await readSpeeches(get);
      return got ? { bis: got.bis, fed: got.fed, added: await storeSpeeches(sql, got.rows, now) } : null;
    },
  }, { ...deps, sql: sql as FeedDeps["sql"], now });
}
export type WritingKept = Written["by"] & { added: number };
async function loadWriting(sql: Sql, deps: VoicesDeps): Promise<FeedView<WritingKept>> {
  const now = deps.now ?? Date.now();
  return loadFeed<WritingKept>({
    key: "feed:voices-writing", source: SOURCE.writing, refreshMs: EVERY_MS.writing, budgetMs: 28_000, timeoutMs: 9000,
    read: async (get) => {
      if (await full(sql, "bank_speeches")) throw new Error("its table is at its ceiling");
      const got = await readWriting(get);
      return got ? { ...got.by, added: await storeSpeeches(sql, got.rows, now) } : null;
    },
  }, { ...deps, sql: sql as FeedDeps["sql"], now });
}

/** Due: on, and the copy older than its refresh time. Off: only to renew the marker. The first feed also carries the cleaner. */
export async function voicesDue(sql: Sql, feed: VoiceFeed, now: number): Promise<boolean> {
  if (feed === "mastodon" && (await toClean(sql, now))) return true;
  return readDue(sql, feed, now);
}
async function readDue(sql: Sql, feed: VoiceFeed, now: number): Promise<boolean> {
  const [store, on] = [await kv(sql, KEY[feed]), await isOn(sql, feed)];
  const at = Number(store?.at ?? NaN), every = EVERY_MS[feed];
  if (!on) return store?.data == null && !(now - at < 6 * HOUR);
  if (store?.off) return true;
  // A failed read waits two hours and a refused one a day, so a source that keeps failing is not asked every half hour.
  if (now - Number(store?.triedAt ?? NaN) < 2 * HOUR || (now - Number(store?.pausedAt ?? NaN) < DAY && !oldPauseLapsed(ruleFor(KEY[feed])?.hosts ?? [], store))) return false;
  return store?.data == null || !(now - at < every - 10 * MIN);
}
export async function warmVoices(sql: Sql, feed: VoiceFeed, deps: VoicesDeps = {}): Promise<unknown> {
  const now = deps.now ?? Date.now();
  if (feed === "mastodon") {
    await cleanVoices(sql, now);
    if (!(await readDue(sql, feed, now))) return { note: "voices: cleaned; no read due" };
  }
  const store = await kv(sql, KEY[feed]);
  if (!(await isOn(sql, feed))) {
    if (store?.data == null) await put(sql, KEY[feed], { at: now, data: null, off: offText(feed), every: 6 * HOUR });
    return { note: `voices ${feed}: ${offText(feed)}` };
  }
  // The "off" marker holds a read time but no figures; it is cleared so the first read after the switch is not put off.
  if (store?.off) await put(sql, KEY[feed], {});
  const d = { ...deps, now };
  return feed === "writing" ? safeFeed(loadWriting(sql, d), SOURCE.writing) : feed === "speeches" ? safeFeed(loadSpeeches(sql, d), SOURCE.speeches) : feed === "mastodon" ? safeFeed(loadMastodon(sql, d), SOURCE.mastodon) : safeFeed(loadLemmy(sql, d), SOURCE.lemmy);
}

// ------------------------------------------------------------------ the dry reads: counts printed, nothing kept, no words

const HOSTS: Record<VoiceFeed, string> = { mastodon: MASTODON_HOST, lemmy: LEMMY_HOST, speeches: `${BIS_HOST}, ${FED_HOST}`, writing: Object.values(WRITING).map((w) => w.host).join(", ") };
export async function dryVoices(feed: VoiceFeed, deps: VoicesDeps = {}) {
  const now = deps.now ?? Date.now(), base = { feed, at: new Date(now).toISOString(), host: HOSTS[feed], stored: "nothing (dry read)" };
  const get = makeGetter(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), 10_000, Date.now() + 40_000);
  try {
    if (feed === "writing") {
      const got = await readWriting(get);
      return got ? { ok: Object.values(got.by).every((n) => (n ?? 0) > 0), ...base, ...got.by, newest: got.rows.map((r) => r.at ?? r.day).sort().at(-1), clock: clockOf(got.rows.flatMap((r) => (r.at ? [minuteOfDay(r.at)] : []))), titles: Object.keys(WRITING).flatMap((s) => got.rows.filter((r) => r.source === s).slice(0, 2).map((r) => `${s}: ${r.title}`)) } : { ok: false, ...base, note: "no article could be read" };
    }
    if (feed === "speeches") {
      const got = await readSpeeches(get);
      return got ? { ok: got.bis > 0 && got.fed > 0, ...base, bis: got.bis, fed: got.fed, newest: got.rows.map((r) => r.day).sort().at(-1), bankNotNamed: got.rows.filter((r) => r.who === "a central bank").length, titles: got.rows.slice(0, 3).map((r) => `${r.who}: ${r.title}`) } : { ok: false, ...base, note: "no speech could be read" };
    }
    const page = await readPages(get, feed, 0, deps.sleep ?? wait, 3);
    if (!page) return { ok: false, ...base, note: "no page in the expected shape" };
    const { items, leftOut } = toStore(page.raw, randomBytes(8).toString("hex"), now), m = deps.matcher ?? (await siteMatcher());
    const told = items.flatMap((i) => subjectsOf(m, i.words, i.lang).map((s) => s.subject)), by: Record<string, number> = {};
    for (const s of told) by[s] = (by[s] ?? 0) + 1;
    const ages = items.map((i) => (now - Date.parse(i.at)) / MIN).sort((a, b) => a - b);
    return { ok: page.read === page.asked && items.length > 0, ...base, pagesAsked: page.asked, pagesRead: page.read, items: items.length, leftOut, writers: new Set(items.map((i) => i.writer)).size, programs: items.filter((i) => i.program).length, linksPassedOn: items.filter((i) => i.link).length, newestMinutes: Math.round(ages[0] ?? NaN), middleHours: ages.length ? Math.round(ages[Math.floor(ages.length / 2)] / 6) / 10 : null, clock: clockOf(items.map((i) => minuteOfDay(i.at))), subjects: by };
  } catch (e) {
    return e instanceof FeedRefused ? { ok: false, ...base, refused: e.status, note: `refused ${e.status}: STOP. Not asked again from this route; never another host or client.` } : { ok: false, ...base, note: `error: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
  }
}

/** Counts only, from the store: what each feed holds, the clock check, and whether the privacy rule holds. */
export async function checkVoices(sql: Sql, now: number = Date.now()) {
  const feeds = await Promise.all(FEEDS.map(async (f) => { const k = await kv(sql, KEY[f]); return { feed: f, on: await isOn(sql, f), readAt: k?.data != null && Number.isFinite(Number(k.at)) ? new Date(Number(k.at)).toISOString() : null, last: k?.data ?? null, paused: k?.pausedAt != null }; }));
  const [held] = await sql<Record<string, unknown>>`select count(*)::int as items, count(*) filter (where words <> '')::int as with_words, count(*) filter (where writer is not null)::int as with_writer, min(read_at) filter (where words <> '') as oldest_words, min(read_at) filter (where writer is not null) as oldest_writer from voice_items`;
  const at = await sql<{ source: string; at: string | Date }>`select source, at from voice_items`;
  const clocks = Object.fromEntries((["mastodon", "lemmy"] as const).map((s) => [s, clockOf(at.filter((r) => r.source === s).map((r) => minuteOfDay(new Date(r.at).toISOString())))]));
  const kinds = await sql`select source, split_part(subject, ':', 1) as kind, count(distinct subject)::int as subjects, sum(voices)::int as voices, sum(links)::int as links, sum(programs)::int as programs, sum(doubles)::int as doubles, sum(good)::int as good, sum(bad)::int as bad from voice_hours where hour > ${new Date(now - DAY).toISOString()}::timestamptz group by 1, 2 order by 1, 2`;
  const top = await sql`select source, subject, sum(voices)::int as voices from voice_hours where hour > ${new Date(now - DAY).toISOString()}::timestamptz and subject <> 'all' group by 1, 2 order by 3 desc, 2 limit 25`;
  const [hours] = await sql<{ n: number; mb: string }>`select count(*)::int as n, pg_size_pretty(pg_total_relation_size('voice_hours') + pg_total_relation_size('voice_items') + pg_total_relation_size('bank_speeches')) as mb from voice_hours`;
  const written = await sql<{ source: string; at: string | Date }>`select source, at from bank_speeches where at is not null`;
  const minutes = Object.fromEntries([...new Set(written.map((r) => r.source))].map((s) => [s, clockOf(written.filter((r) => r.source === s).map((r) => minuteOfDay(new Date(r.at).toISOString())))]));
  const [speeches] = await sql<Record<string, unknown>>`select count(*)::int as n, max(day)::text as newest from bank_speeches`;
  return { ok: true, at: new Date(now).toISOString(), rules: RULES_VERSION, feeds, held, clocks, lastDay: kinds, mostNamed: top, hoursKept: hours.n, room: hours.mb, speeches, bankClocks: minutes };
}

/** For our own hand reading only (register, "matching"): the drawn lot, words and subject, no writer, no number. Never into the repository, a page or a log. */
export async function voicesLot(sql: Sql, source: VoiceSource, seed: string, count = 200) {
  const rows = await sql<{ id: string; words: string; subjects: string[]; program: boolean; link: boolean }>`select id, words, subjects, program, link from voice_items where source = ${source} and words <> '' and not repeated and cardinality(subjects) > 0`;
  const pairs = rows.flatMap((r) => r.subjects.map((subject) => ({ order: hash(seed, r.id), subject, program: r.program, link: r.link, words: r.words }))).sort((a, b) => a.order.localeCompare(b.order) || a.subject.localeCompare(b.subject));
  return { ok: true, source, seed, held: pairs.length, pairs: pairs.slice(0, count).map(({ order: _order, ...p }, i) => ({ n: i + 1, ...p })) };
}
