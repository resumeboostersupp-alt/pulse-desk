// Sources round 2 of the "more free sources" brief (sources2, owner 2026-12-14: "continue looking for more free
// sources to add as well"). Research and terms: research/sources2-candidates.md.
//
// Senate roll-call votes (www.senate.gov), one ReaderSpec through runReader (ingest/reader.ts): one host, polite
// requests, a day's pause after any refusal and no retry, the last good copy kept on a failure, quality checks before
// a read replaces the copy. Read ONLY by the collector's "more keyless feeds" step (sources3.server.ts S3_JOBS); the
// question pages read the kept copy (storeOnly) and ask nothing.
//   www.senate.gov   1 file every 12 h (2 in January)   ~190 KB a file   kept copy <= 700 votes (~150 KB)
// Context only: none of it is used in any score.
import { safeFeed, type FeedDeps, type FeedView, type Getter } from "./feed-cache.server.ts";
import { checks, runReader, type ReaderOut } from "./ingest/reader.ts";
import { CM_HOST, CM_SOURCE, cmAsOfRows, cmUrl, mergeCm, parseCmPage, summarizeCm, type CmDay, type CmSummary } from "./outside/coinmetrics.ts";
import { findNewest, HOUSE_HOST, HOUSE_READS_PER_RUN, HOUSE_SOURCE, houseRollUrl, houseWalk, houseYears, mergeHouse, parseHouseRoll, type HouseVote } from "./outside/house-votes.ts";
import { mergeVotes, parseSenateMenu, senateMenuUrl, sessionsToRead, SENATE_HOST, SENATE_SOURCE, type SenateVote } from "./outside/senate-votes.ts";

const HOUR = 3600_000;
export const SENATE_KEY = "feed:s2-senate-votes";
export const SENATE_EVERY_MS = 12 * HOUR;

export function loadSenateVotes(deps: FeedDeps = {}): Promise<FeedView<ReaderOut<SenateVote>>> {
  return runReader<string[], SenateVote>({
    id: "senate:roll-call-votes", key: SENATE_KEY, source: SENATE_SOURCE, host: SENATE_HOST, lane: "feeds",
    cadenceMs: SENATE_EVERY_MS, budgetMs: 20_000, timeoutMs: 15_000,
    read: async (get, now) => {
      const files: string[] = [];
      for (const s of sessionsToRead(now)) {
        const xml = await get(senateMenuUrl(s.congress, s.session), { as: "text" });
        if (typeof xml === "string") files.push(xml);
      }
      return files.length ? files : null;
    },
    parse: (raw) => mergeVotes(...raw.map(parseSenateMenu)),
    checks: [
      checks.nonEmpty<SenateVote>(),
      { id: "dates", level: "reject", test: (rows) => (rows.some((r) => !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) ? "a vote without a readable day" : null) },
      checks.range<SenateVote>((r) => (r.yeas == null ? null : r.yeas + (r.nays ?? 0)), 0, 101, "tallies"),
      checks.uniqueBy<SenateVote>((r) => `${r.congress}-${r.session}-${r.number}`, "votes"),
    ],
  }, deps);
}

/** The kept votes (no request), for question pages. */
export async function keptSenateVotes(deps: FeedDeps = {}): Promise<{ votes: SenateVote[]; readAt: string | null }> {
  const v = await safeFeed(loadSenateVotes({ ...deps, storeOnly: true }), SENATE_SOURCE);
  return { votes: v.data?.rows ?? [], readAt: v.readAt };
}

// ---------------------------------------------------------------- sources2 round 2 (2026-12-19)
// Coin Metrics Community (community-api.coinmetrics.io, keyless, CC BY-NC 4.0; research/sources2.md row 1): bitcoin and
// ether exchange flows, coins on exchanges, MVRV and active addresses, one request a day (two pages at most, under its
// 10-requests-per-6-seconds limit), by the collector's "more keyless feeds" step only. Pages read the kept copy.
//   community-api.coinmetrics.io   1 request a day   ~120 KB   kept copy 2 assets x 400 days
// Each fresh read is also written to outside_asof (migration 0280) as vintages: a value is a new row only when it
// differs from the newest one known for its day, so revised exchange flows keep their earlier values.

export const CM_KEY = "feed:s2-coinmetrics";
export const CM_EVERY_MS = 24 * HOUR;

export function loadCoinMetrics(deps: FeedDeps = {}): Promise<FeedView<ReaderOut<CmDay>>> {
  return runReader<CmDay[][], CmDay>({
    id: "coinmetrics:onchain", key: CM_KEY, source: CM_SOURCE, host: CM_HOST, lane: "feeds",
    cadenceMs: CM_EVERY_MS, budgetMs: 20_000, timeoutMs: 15_000,
    read: async (get, now) => {
      const pages: CmDay[][] = [];
      let url: string | null = cmUrl(now);
      for (let i = 0; url && i < 3; i++) {
        const json = await get(url);
        if (json == null) break;
        const p = parseCmPage(json);
        pages.push(p.rows);
        url = p.next && new URL(p.next).host === CM_HOST ? p.next : null;
      }
      return pages.length ? pages : null;
    },
    parse: (raw) => mergeCm(...raw),
    checks: [
      checks.nonEmpty<CmDay>(),
      { id: "assets", level: "reject", test: (rows) => (["BTC", "ETH"].every((a) => rows.some((r) => r.asset === a)) ? null : "bitcoin or ether missing") },
      checks.range<CmDay>((r) => r.mvrv, 0.05, 50, "MVRV values"),
      checks.range<CmDay>((r) => r.inUsd, 0, 1e12, "exchange inflows"),
      checks.range<CmDay>((r) => r.outUsd, 0, 1e12, "exchange outflows"),
      { id: "exchange-share", level: "reject", test: (rows) => (rows.some((r) => r.exSupply != null && r.supply != null && r.exSupply > r.supply) ? "more coins on exchanges than in all" : null) },
      checks.uniqueBy<CmDay>((r) => `${r.asset}|${r.day}`, "days"),
    ],
  }, deps);
}

type AsOfSql = Awaited<ReturnType<typeof import("./db.ts").getSql>>;

/** Writes the rows' figures to outside_asof as vintages (a new row only when the value changed). Returns rows written. */
export async function writeOutsideAsOf(sql: AsOfSql, rows: Array<{ series: string; id: string; asOf: string; value: number }>, knownAt: string): Promise<number> {
  if (!rows.length) return 0;
  const got = await sql<{ series: string }>`insert into outside_asof (series, id, as_of, known_at, value)
    select t.s, t.i, t.a::timestamptz, ${knownAt}::timestamptz, t.v
    from unnest(${rows.map((r) => r.series)}::text[], ${rows.map((r) => r.id)}::text[], ${rows.map((r) => r.asOf)}::text[], ${rows.map((r) => r.value)}::float8[]) as t(s, i, a, v)
    left join lateral (select o.value from outside_asof o where o.series = t.s and o.id = t.i and o.as_of = t.a::timestamptz order by o.known_at desc limit 1) l on true
    where l.value is null or abs(l.value - t.v) > 1e-9 * greatest(abs(t.v), 1e-9)
    on conflict do nothing returning series`;
  return got.length;
}

/** The collector job: a due read, then its figures into the as-of store. A store-only call asks nothing and writes nothing. */
export async function collectCoinMetrics(deps: FeedDeps = {}): Promise<FeedView<ReaderOut<CmDay>>> {
  const at = deps.now ?? Date.now();
  const v = await loadCoinMetrics(deps);
  const fresh = !deps.storeOnly && v.data && v.readAt && Date.parse(v.readAt) >= at - 1_000;
  if (fresh && (deps.sql || (typeof process !== "undefined" && process.env?.DATABASE_URL))) {
    try {
      const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
      await writeOutsideAsOf(sql, cmAsOfRows(v.data!.rows), new Date(v.data!.fetchedAt).toISOString());
    } catch {
      // The kept copy is already saved; the as-of rows are written again on the next read (vintages skip repeats).
    }
  }
  return v;
}

export type OnchainView = FeedView<{ btc: CmSummary | null; eth: CmSummary | null; warnings: string[] }>;

/** The kept on-chain figures (no request), summarised for the Crypto tab. */
export async function keptOnchain(deps: FeedDeps = {}): Promise<OnchainView> {
  const v = await safeFeed(loadCoinMetrics({ ...deps, storeOnly: true }), CM_SOURCE);
  const rows = v.data?.rows ?? [];
  return { ...v, data: rows.length ? { btc: summarizeCm(rows, "BTC"), eth: summarizeCm(rows, "ETH"), warnings: v.data?.warnings ?? [] } : null };
}

/** The stored as-of figures for models: only rows known at or before `before`, the newest vintage of each day. */
export async function readOutsideAsOf(sql: AsOfSql, a: { before: string; series?: string | null; ids?: string[]; limit?: number }): Promise<Array<{ series: string; id: string; asOf: string; knownAt: string; value: number }>> {
  const before = Number.isFinite(Date.parse(a.before)) ? new Date(Date.parse(a.before)).toISOString() : new Date().toISOString();
  const limit = Math.max(1, Math.min(20_000, Math.floor(a.limit ?? 5_000)));
  const ids = (a.ids ?? []).map((x) => String(x).trim().toUpperCase()).filter(Boolean).slice(0, 100);
  const rows = await sql<{ series: string; id: string; as_of: string; known_at: string; value: number }>`select distinct on (series, id, as_of) series, id, as_of::text as as_of, known_at::text as known_at, value
    from outside_asof
    where known_at <= ${before}::timestamptz and as_of <= ${before}::timestamptz and (${a.series ?? null}::text is null or series = ${a.series ?? null}) and (${ids.length === 0}::boolean or id = any(${ids}::text[]))
    order by series, id, as_of desc, known_at desc limit ${limit}`;
  return rows.map((r) => ({ series: r.series, id: r.id, asOf: new Date(r.as_of).toISOString(), knownAt: new Date(r.known_at).toISOString(), value: Number(r.value) }));
}

// House roll-call votes (clerk.house.gov, US government work; research/sources2.md row 2). One file per vote and no
// index, so the walk is incremental (outside/house-votes.ts): new numbers after the newest kept one until the first
// missing one, then older numbers until the year is whole; a first read looks for the newest number by doubling and
// halving. At most HOUSE_READS_PER_RUN files (~95 KB each) a run, every 6 hours, by the "more keyless feeds" step only.
//   clerk.house.gov   <= 14 files a run, 4 runs a day   kept copy <= 900 votes (~220 KB)

export const HOUSE_KEY = "feed:s2-house-votes";
export const HOUSE_EVERY_MS = 6 * HOUR;

function houseSpec(kept: readonly HouseVote[]) {
  return {
    id: "house:roll-call-votes", key: HOUSE_KEY, source: HOUSE_SOURCE, host: HOUSE_HOST, lane: "feeds" as const,
    cadenceMs: HOUSE_EVERY_MS, budgetMs: 25_000, timeoutMs: 12_000,
    read: async (get: Getter, now: number) => {
      const got: HouseVote[] = [];
      let left = HOUSE_READS_PER_RUN;
      const ask = async (year: number, n: number): Promise<HouseVote | null> => {
        if (left <= 0) return null;
        left--;
        const v = parseHouseRoll((await get(houseRollUrl(year, n), { as: "text" })) as string);
        if (v) got.push(v);
        return v;
      };
      for (const year of houseYears(now)) {
        const walk = houseWalk(kept, year);
        if (!kept.some((v) => v.year === year)) {
          const found = await findNewest((n) => ask(year, n), Math.min(left, 24));
          // Then the newest votes downward from the newest held, as far as the run allows.
          for (let n = found.newest - 1; n >= 1 && left > 0; n--) if (!got.some((v) => v.year === year && v.number === n)) await ask(year, n);
          continue;
        }
        let n = walk.forwardFrom;
        while (left > 0 && (await ask(year, n))) n++;
        const have = new Set(kept.filter((v) => v.year === year).map((v) => v.number));
        for (let b = walk.backFrom; b != null && b >= 1 && left > 0; b--) if (!have.has(b) && !(await ask(year, b))) break;
      }
      return got.length || kept.length ? mergeHouse(kept, got) : null;
    },
    parse: (raw: HouseVote[]) => raw,
    checks: [
      checks.nonEmpty<HouseVote>(),
      { id: "dates", level: "reject" as const, test: (rows: readonly HouseVote[]) => (rows.some((r) => !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) ? "a vote without a readable day" : null) },
      checks.range<HouseVote>((r) => (r.yeas == null ? null : r.yeas + (r.nays ?? 0)), 0, 436, "tallies"),
      checks.uniqueBy<HouseVote>((r) => `${r.year}-${r.number}`, "votes"),
    ],
  };
}

export async function loadHouseVotes(deps: FeedDeps = {}): Promise<FeedView<ReaderOut<HouseVote>>> {
  const kept = deps.storeOnly ? [] : ((await safeFeed(runReader<HouseVote[], HouseVote>(houseSpec([]), { ...deps, storeOnly: true }), HOUSE_SOURCE)).data?.rows ?? []);
  return runReader<HouseVote[], HouseVote>(houseSpec(kept), deps);
}

/** The kept House votes (no request), for question pages. */
export async function keptHouseVotes(deps: FeedDeps = {}): Promise<{ votes: HouseVote[]; readAt: string | null }> {
  const v = await safeFeed(loadHouseVotes({ ...deps, storeOnly: true }), HOUSE_SOURCE);
  return { votes: v.data?.rows ?? [], readAt: v.readAt };
}
