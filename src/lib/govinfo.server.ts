// GovInfo reader and store (parsing, tagging and matching are in govinfo.ts).
//
// One reader for api.govinfo.gov, run by the collector at most every 2 hours on New York weekdays (step "govinfo" in
// ledger.server.ts). Each run asks, one request at a time:
//   1. the Federal Register issues changed since the last run (1 page of up to 1,000, at most 2), then each new issue's whole MODS
//      record (one request per issue, at most 3 a run; about 1 a day once caught up);
//   2. the public laws of the current Congress changed since the last run (1, at most 2 pages), then the record of
//      each law not yet read, to learn which bill it came from (at most 16 a run; a few a month once caught up);
//   3. the enrolled bills of the current Congress (1 page).
// So a weekday is about 12 runs x 3 list requests + about 3 records = about 40 requests, and the first fill adds
// about 150 law records spread over the first ten runs or so. api.data.gov allows 1,000 an hour for the key, shared with
// Congress.gov and openFEC, so this stays far inside it. A 403, 418, 429 or 451 pauses the reader for a day (kv
// "govinfo-refusal"); the site never switches host or client (federalregister.gov showed a builder a bot challenge and is
// never asked, by the owner's stop of 2026-12-28; src21/fr-news.ts takes its news items from the issues read here, once
// mode=src21-on&feed=news is called). The key is read from process.env only, sent in the X-Api-Key header, and never logged, stored or put in a
// note or an error.

import { envKey } from "./outside/env-key.ts";
import { FeedRefused, makeGetter, type Getter } from "./feed-cache.server.ts";
import { matchBillQuestion } from "./outside/congress-bills.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./outside/types.ts";
import type { NameIndex } from "./news-pipeline.ts";
import {
  ENV,
  SOURCE,
  EO_WORDS,
  collectionUrl,
  digestOf,
  emptyStore,
  enrolledFromPackage,
  eoFact,
  lawFact,
  lawFromPackage,
  mergeDocs,
  packageModsUrl,
  parseCollection,
  parseFrMods,
  parseLawMods,
  type CollectionPackage,
  type Fact,
  type GovInfoDigest,
  type GovInfoStore,
  type PublicLaw,
} from "./govinfo.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const STORE_KEY = "feed:govinfo";
export const PAUSE_KEY = "govinfo-refusal";
const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const EVERY_MS = 2 * HOUR;
const FIRST_FR_DAYS = 30;
const MAX_FR_ISSUES = 3;
const MAX_LAW_RECORDS = 16;

/** The New York date and whether it is a weekday. */
export function newYorkDay(now: number): { date: string; weekday: boolean } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(new Date(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, weekday: !["Sat", "Sun"].includes(get("weekday")) };
}

/** The Congress in session (the 119th runs 2025-2026) and the day it began (3 January of its first year). */
export function congressNow(now: number): { congress: number; start: string } {
  const y = new Date(now).getUTCFullYear();
  const congress = Math.floor((y - 1789) / 2) + 1;
  const first = 1789 + (congress - 1) * 2;
  return { congress, start: `${first}-01-03T00:00:00Z` };
}

type Kept = { store: GovInfoStore; at: number | null };
type Pause = { at: string; status: number; until: string };

export type GovInfoDeps = { sql?: Sql; fetch?: typeof fetch; now?: number; budgetMs?: number; clock?: () => number; /** The listing index the news items are tagged with (tests); default: the site's own. */ newsIndex?: NameIndex };

async function sqlOf(deps: GovInfoDeps): Promise<Sql> {
  return deps.sql ?? (await (await import("@/lib/db")).getSql());
}
const asJson = <T,>(v: unknown): T | null => {
  try {
    return (typeof v === "string" ? JSON.parse(v) : v) as T;
  } catch {
    return null;
  }
};

export async function readKept(sql: Sql): Promise<Kept> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${STORE_KEY}`.catch(() => [] as Array<{ value: unknown }>);
  const v = row ? asJson<{ store?: GovInfoStore; at?: number }>(row.value) : null;
  const base = emptyStore();
  const s = v?.store;
  if (!s || typeof s !== "object") return { store: base, at: null };
  return {
    store: {
      fr: { ...base.fr, ...(s.fr ?? {}), done: s.fr?.done ?? {}, docs: Array.isArray(s.fr?.docs) ? s.fr.docs : [], issues: Array.isArray(s.fr?.issues) ? s.fr.issues : [] },
      laws: { ...base.laws, ...(s.laws ?? {}), items: Array.isArray(s.laws?.items) ? s.laws.items : [] },
      enr: { ...base.enr, ...(s.enr ?? {}), items: Array.isArray(s.enr?.items) ? s.enr.items : [] },
    },
    at: typeof v?.at === "number" ? v.at : null,
  };
}

async function save(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
}

async function readPause(sql: Sql): Promise<Pause | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${PAUSE_KEY}`.catch(() => [] as Array<{ value: unknown }>);
  const p = row ? asJson<Pause>(row.value) : null;
  return p && typeof p.until === "string" ? p : null;
}

/** Reads up to `maxPages` pages of one collection list. `ok` is false when a page could not be read. */
async function listPages(get: Getter, build: (mark: string) => string, startMark: string, maxPages: number): Promise<{ ok: boolean; packages: CollectionPackage[]; next: string | null }> {
  const packages: CollectionPackage[] = [];
  let mark: string | null = startMark;
  for (let i = 0; i < maxPages && mark; i++) {
    const page = parseCollection(await get(build(mark)));
    if (!page) return { ok: false, packages, next: mark };
    packages.push(...page.packages);
    mark = page.next;
  }
  return { ok: true, packages, next: mark };
}

/** src21: a new issue's documents for the stored news, while that switch is on. A failure here never fails the read. */
async function keepFrNews(sql: Sql, xml: string, p: { packageId: string; dateIssued: string }, now: number, index?: NameIndex): Promise<number> {
  try {
    const [{ frNewsRows, isFrNews }, { isOn }] = await Promise.all([import("./src21/fr-news.ts"), import("./src21/feeds.server.ts")]);
    if (!isFrNews(p.dateIssued, now) || !(await isOn(sql, "news"))) return 0;
    const { listingIndex, storeRows } = await import("./news-pipeline.server.ts");
    return (await storeRows(sql, frNewsRows(xml, p.packageId, index ?? (await listingIndex()).index, now))).length;
  } catch {
    return 0;
  }
}

/** src21: the newest issue as news items, printed and not kept (two requests). */
export async function dryFrNews(deps: GovInfoDeps = {}) {
  const now = deps.now ?? Date.now();
  const base = { feed: "news", at: new Date(now).toISOString(), host: "api.govinfo.gov", stored: "nothing (dry read)" };
  const key = envKey(ENV);
  if (!key) return { ok: false, ...base, note: "no api.data.gov key set on this server" };
  const { refusedOr } = await import("./src21/feeds.server.ts");
  try {
    const { frNewsItems, frNewsRows } = await import("./src21/fr-news.ts");
    const get = makeGetter(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), 20_000, Date.now() + 45_000);
    const ask = (url: string, as: "json" | "text") => get(url, { as, headers: { "X-Api-Key": key } });
    const list = parseCollection(await ask(collectionUrl("FR", new Date(now - 6 * DAY).toISOString(), { offsetMark: "*", pageSize: 1000 }), "json"));
    const newest = (list?.packages ?? []).filter((p) => /^FR-\d{4}-\d{2}-\d{2}$/.test(p.packageId)).sort((a, b) => b.dateIssued.localeCompare(a.dateIssued))[0];
    if (!newest) return { ok: false, ...base, note: "no Federal Register issue in the last six days was listed" };
    const xml = await ask(packageModsUrl(newest.packageId), "text");
    if (typeof xml !== "string") return { ok: false, ...base, issue: newest.packageId, note: "the issue's record did not answer" };
    const items = frNewsItems(xml, newest.packageId);
    const rows = frNewsRows(xml, newest.packageId, deps.newsIndex ?? (await (await import("./news-pipeline.server.ts")).listingIndex()).index, now);
    const high = rows.filter((r) => r.tags.some((t) => t.confidence === "high")).length;
    return { ok: items.length > 0, ...base, issue: newest.packageId, documents: items.length, kept: rows.length, withCompany: rows.filter((r) => r.tags.length).length, highConfidence: high, eventKinds: rows.flatMap((r) => r.kinds), sample: rows.slice(0, 12).map((r) => ({ title: r.title.slice(0, 140), tickers: r.tickers, kinds: r.kinds, url: r.url })) };
  } catch (e) {
    return refusedOr(e, base);
  }
}

/**
 * The collector step. Does nothing without the key, on a weekend, within 2 hours of the last read, or while paused.
 * Returns a one-line note for the run list; never throws and never names the key.
 */
export async function collectGovInfo(deps: GovInfoDeps = {}): Promise<string> {
  const key = envKey(ENV);
  if (!key) return "govinfo: switched off (no api.data.gov key set)";
  const now = deps.now ?? Date.now();
  const sql = await sqlOf(deps);
  const pause = await readPause(sql);
  if (pause && Date.parse(pause.until) > now) return `govinfo paused: GovInfo turned a request down (answer ${pause.status}); asking again after ${pause.until.slice(0, 16)}Z`;
  const kept = await readKept(sql);
  const ny = newYorkDay(now);
  if (kept.at != null && !ny.weekday) return "govinfo waits for a weekday";
  if (kept.at != null && now - kept.at < EVERY_MS) return "govinfo up to date";

  const clock = deps.clock ?? Date.now;
  const started = clock();
  const deadline = started + Math.max(3_000, deps.budgetMs ?? 25_000);
  const base = makeGetter(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), 15_000, deadline, clock);
  const get: Getter = (url, init = {}) => base(url, { ...init, headers: { ...(init.headers ?? {}), "X-Api-Key": key } });
  const store = kept.store;
  const { congress, start } = congressNow(now);
  // The next list starts an hour before this run, so a package stamped while this run was reading is not missed.
  const runSince = new Date(now - HOUR).toISOString();
  const notes: string[] = [];
  let failed = 0;

  try {
    // 1. Federal Register issues.
    const frSince = store.fr.resume?.since ?? store.fr.since ?? new Date(now - FIRST_FR_DAYS * DAY).toISOString();
    const fr = await listPages(get, (mark) => collectionUrl("FR", frSince, { offsetMark: mark, pageSize: 1000 }), store.fr.resume?.mark ?? "*", 2);
    const oldest = new Date(now - FIRST_FR_DAYS * DAY).toISOString().slice(0, 10);
    const isIssue = (p: Pick<CollectionPackage, "packageId" | "dateIssued">) => /^FR-\d{4}-\d{2}-\d{2}$/.test(p.packageId) && p.dateIssued >= oldest && !store.fr.done[p.packageId];
    // Issues found but not read yet wait in `pending`, so the cursor can always move on.
    const pending = new Map((store.fr.pending ?? []).filter(isIssue).map((p) => [p.packageId, p]));
    for (const p of fr.packages) if (isIssue(p)) pending.set(p.packageId, { packageId: p.packageId, dateIssued: p.dateIssued });
    if (!fr.ok) failed++;
    else if (fr.next) store.fr.resume = { since: frSince, mark: fr.next };
    else {
      store.fr.resume = null;
      store.fr.since = runSince;
    }
    const queue = [...pending.values()].sort((a, b) => a.dateIssued.localeCompare(b.dateIssued));
    let issuesRead = 0;
    let docsKept = 0;
    let news = 0;
    for (const p of queue.slice(0, MAX_FR_ISSUES)) {
      if (clock() > deadline - 2_000) break;
      const xml = await get(packageModsUrl(p.packageId), { as: "text", timeoutMs: 20_000 });
      if (typeof xml !== "string") {
        failed++;
        continue;
      }
      const docs = parseFrMods(xml, p.packageId).filter((d) => d.topics.length > 0);
      store.fr.docs = mergeDocs(store.fr.docs, docs, now);
      store.fr.done[p.packageId] = p.dateIssued;
      store.fr.issues = [...new Set([...store.fr.issues, p.dateIssued])].sort().filter((d) => d >= oldest);
      pending.delete(p.packageId);
      issuesRead++;
      docsKept += docs.length;
      news += await keepFrNews(sql, xml, p, now, deps.newsIndex);
    }
    store.fr.pending = [...pending.values()];
    store.fr.done = Object.fromEntries(Object.entries(store.fr.done).filter(([, d]) => d >= oldest));
    notes.push(`FR ${issuesRead} new issue${issuesRead === 1 ? "" : "s"} (${docsKept} documents kept${news ? `, ${news} news items added` : ""}${pending.size ? `, ${pending.size} left for the next run` : ""})`);

    // 2. Public laws of this Congress and the last one.
    const lawSince = store.laws.resume?.since ?? store.laws.since ?? congressNow(now - 2 * 365 * DAY).start;
    // The congress and docClass filters keep the list short; if GovInfo will not take them, the plain list is read
    // once (it holds every law restamped since the cursor, filtered here) and the plain form is used from then on.
    const lawUrl = (plain: boolean) => (mark: string) => collectionUrl("PLAW", lawSince, { offsetMark: mark, pageSize: 1000, ...(plain ? {} : { congress, docClass: "PUBLIC" }) });
    let lawList = await listPages(get, lawUrl(store.laws.plain === true), store.laws.resume?.mark ?? "*", 2);
    if (!lawList.ok && !store.laws.plain && !store.laws.resume && clock() < deadline - 2_000) {
      lawList = await listPages(get, lawUrl(true), "*", 2);
      if (lawList.ok) store.laws.plain = true;
    }
    if (!lawList.ok) failed++;
    else {
      const byKey = new Map<string, PublicLaw>(store.laws.items.map((l) => [`${l.congress}-${l.number}`, l]));
      for (const p of lawList.packages) {
        const law = lawFromPackage(p);
        if (!law || law.congress < congress - 1) continue;
        const had = byKey.get(`${law.congress}-${law.number}`);
        byKey.set(`${law.congress}-${law.number}`, had ? { ...law, bills: had.bills } : law);
      }
      store.laws.items = [...byKey.values()].sort((a, b) => b.congress - a.congress || b.number - a.number);
      if (lawList.next) store.laws.resume = { since: lawSince, mark: lawList.next };
      else {
        store.laws.resume = null;
        store.laws.since = runSince;
      }
    }

    // 3. Enrolled bills of this Congress (passed both chambers). One page; if GovInfo does not filter by version,
    // the page holds other versions and the list is switched off rather than paged through 150,000 bills.
    if (!store.enr.off && clock() < deadline - 2_000) {
      const enrSince = store.enr.since ?? start;
      const enr = await listPages(get, (mark) => collectionUrl("BILLS", enrSince, { offsetMark: mark, pageSize: 1000, congress, billVersion: "enr" }), "*", 1);
      if (!enr.ok) failed++;
      else if (enr.packages.some((p) => !/enr$/.test(p.packageId))) store.enr.off = "GovInfo's list did not filter to enrolled bills, so they are not read.";
      else {
        const seen = new Map(store.enr.items.map((e) => [`${e.congress}${e.type}${e.number}`, e]));
        for (const p of enr.packages) {
          const e = enrolledFromPackage(p);
          if (e && e.congress >= congress - 1) seen.set(`${e.congress}${e.type}${e.number}`, e);
        }
        store.enr.items = [...seen.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 1500);
        if (!enr.next) store.enr.since = runSince;
      }
    }

    // 4. The records of laws not yet read, newest first, one at a time.
    const unread = store.laws.items.filter((l) => l.bills == null).slice(0, MAX_LAW_RECORDS);
    let records = 0;
    for (const l of unread) {
      if (clock() > deadline - 2_000) break;
      const xml = await get(packageModsUrl(`PLAW-${l.congress}publ${l.number}`), { as: "text" });
      if (typeof xml !== "string") continue;
      // A record that names no bill is kept as an empty list, so it is not asked for again.
      l.bills = parseLawMods(xml) ?? [];
      records++;
    }
    const stillUnread = store.laws.items.filter((l) => l.bills == null).length;
    notes.push(`laws ${store.laws.items.length} (${records} records read${stillUnread ? `, ${stillUnread} still to read` : ""})`);
    notes.push(store.enr.off ? "enrolled bills off" : `enrolled bills ${store.enr.items.length}`);
  } catch (e) {
    if (e instanceof FeedRefused) {
      await save(sql, STORE_KEY, { store, at: kept.at });
      await save(sql, PAUSE_KEY, { at: new Date(now).toISOString(), status: e.status, until: new Date(now + DAY).toISOString() } satisfies Pause);
      return `govinfo paused: GovInfo turned a request down (answer ${e.status}), not asked again for a day`;
    }
    failed++;
  }
  // The time moves on even after a failed request, so a source that keeps failing is asked at most every 2 hours.
  await save(sql, STORE_KEY, { store, at: now });
  return `govinfo: ${notes.join(", ")}${failed ? `; ${failed} request${failed === 1 ? "" : "s"} could not be read` : ""}`;
}

// ------------------------------------------------------------------------------------------------ reading the store

let memo: { at: number; kept: Kept } | null = null;
const MEMO_MS = 5 * 60_000;

/** The kept store, at most 5 minutes old (one database read per server instance every 5 minutes). */
export async function loadKept(deps: GovInfoDeps = {}): Promise<Kept | null> {
  const now = deps.now ?? Date.now();
  if (memo && now - memo.at < MEMO_MS) return memo.kept;
  try {
    const kept = await readKept(await sqlOf(deps));
    memo = { at: now, kept };
    return kept;
  } catch {
    return null;
  }
}
export function resetGovInfoForTests(): void {
  memo = null;
}

const LABEL: Record<Fact["kind"], string> = { settled: "Settlement fact (GovInfo)", possible: "Possible match (GovInfo)", none: "Checked in GovInfo" };

function factRead(id: string, f: Fact, what: string): OutsideRead {
  return {
    id,
    source: SOURCE,
    url: f.url,
    label: LABEL[f.kind],
    value: f.text,
    detail:
      f.kind === "settled"
        ? `${what} The exchange's own rules decide how the question settles; this is the official record it would rest on.`
        : f.kind === "possible"
          ? `${what} A match on words is shown so a person can check it; it settles nothing.`
          : `${what} GovInfo publishes the official Federal Register and the public laws; a document can reach it days after the event.`,
    asOf: /^\d{4}-\d{2}-\d{2}$/.test(f.asOf) ? `${f.asOf}T12:00:00.000Z` : f.asOf,
  };
}

/** The bets reader over a store loader. Reads only the store: no request to GovInfo is made on a page view. */
export function makeGovInfoReader(load: () => Promise<Kept | null>): OutsideReader {
  return async (q: OutsideQuestion, now: number) => {
    try {
      const title = q.title ?? "";
      const isEo = EO_WORDS.test(title);
      const ask = matchBillQuestion(q, now);
      const actTitle = !ask && /\bAct\b/.test(title) && /\b(law|sign\w*|enact\w*)\b/i.test(title);
      if (!isEo && !ask && !actTitle) return [];
      const kept = await load();
      if (!kept) return [];
      const out: OutsideRead[] = [];
      if (isEo) {
        const f = eoFact(q, kept.store);
        if (f) out.push(factRead("govinfo-eo", f, "From the Federal Register as printed by GovInfo."));
      }
      if (ask || actTitle) {
        const lawsAt = kept.at ? new Date(kept.at).toISOString() : null;
        const complete = kept.store.laws.since != null && !kept.store.laws.resume;
        const f = lawFact(ask ? { congress: ask.congress, type: ask.type, number: ask.number } : null, title, kept.store, lawsAt, complete);
        if (f) out.push(factRead("govinfo-law", f, "From GovInfo's public laws and enrolled bills."));
      }
      return out;
    } catch {
      return [];
    }
  };
}

const govinfoReader: OutsideReader = async (q, now) => (envKey(ENV) ? makeGovInfoReader(() => loadKept())(q, now) : []);
export default govinfoReader;

/** The News line and the Strategic list. Store only. */
export async function loadGovInfoDigest(deps: GovInfoDeps = {}): Promise<GovInfoDigest> {
  const now = deps.now ?? Date.now();
  if (!envKey(ENV)) return digestOf(null, newYorkDay(now).date, null, "GovInfo is switched off until the api.data.gov key is set.");
  const kept = await loadKept(deps);
  const sql = await sqlOf(deps).catch(() => null);
  const pause = sql ? await readPause(sql) : null;
  const note = pause && Date.parse(pause.until) > now ? `GovInfo turned a request down (answer ${pause.status}); the list below is the last one read.` : null;
  return digestOf(kept?.store ?? null, newYorkDay(now).date, kept?.at ? new Date(kept.at).toISOString() : null, note);
}
