// Free sources, round 2 of 10 (owner 2026-12-24: "10 rounds of trying to add as many free sources as possible").
//
// 1. NWS GFS MOS (MAV) station guidance from api.weather.gov: one ReaderSpec run through runReader (ingest/reader.ts):
//    polite requests (one at a time per host), a day's pause after any 403/418/429/451 or challenge and no retry,
//    never another host or client, the last good copy kept on a failure, the shared quota taken BEFORE each request,
//    and the rows checked before they replace the kept copy. Asked ONLY by the collector's warm step (feeds lane, job
//    "src2"), and only after the integrator has run the dry probe (mode=src2-probe&dry=1) and then mode=src2-on.
//    Pages and the outside reader read the kept copy (storeOnly). Context only: in no score and no pick.
// 2. cflmi-ue-v1 (register 2026-12-25-src2-cflmi-unemployment-chance-forward): a forward record written from the
//    STORE only (the kept Chicago Fed copy from src1 and the day's crowd rows); no outside request, so it is not behind
//    the switch. Never shown as this site's chance; graded store-only from the same contract's crowd row.
//
// Requests a day: api.weather.gov MAV 4 per station (see src2/catalog.ts). Terms, limits: src2/catalog.ts and
// research/src2/audit.md.
import { FeedRefused, makeGetter, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { runReader, type ReaderOut, type ReaderSpec } from "./ingest/reader.ts";
import { MOS_RETIRED, MOS_STATIONS, S2_SOURCES, s2ById } from "./src2/catalog.ts";
import {
  CFLMI_UE, MOS_TYPE, NWS_HOST, mosLatestUrl, mosLocationsUrl, mosTypesUrl, parseMosBulletin, parseProductTypes, parseTypeLocations, productText,
  ueChance, ueMonthOfTitle, ueRungOfLabel, type MosStation,
} from "./src2/parse.ts";
import type { CflmiMonth } from "./src1/parse.ts";
import type { Sql } from "./db.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export type S2Deps = FeedDeps;
type View<Row> = FeedView<ReaderOut<Row>>;
const LD = { headers: { Accept: "application/ld+json" } } as const;

/** Takes a further request of one read from the quota; false = spent (as src1.server.ts another()). */
async function another(deps: S2Deps, quota: string, now: number): Promise<boolean> {
  if (deps.fetch || typeof process === "undefined" || !process.env?.DATABASE_URL) return true;
  const [{ getSql }, q] = await Promise.all([import("./db.ts"), import("./ingest/quota.server.ts")]);
  return (await q.takeQuota(deps.sql ?? (await getSql()), quota, now)).ok;
}

// ------------------------------------------------------------------ NWS GFS MOS (MAV)
export const MOS_KEY = "feed:s2-mos";
/** A kept station block older than this is dropped when a read did not refresh it. */
const MOS_KEEP_MS = 36 * HOUR;

export const MOS_SPEC = (deps: S2Deps, kept: () => Promise<MosStation[]> = async () => []): ReaderSpec<MosStation[], MosStation> => ({
  id: "nws:mos-mav", key: MOS_KEY, source: "NOAA National Weather Service (GFS MOS)", host: NWS_HOST, lane: "feeds",
  cadenceMs: 6 * HOUR, quota: "nwsmos", budgetMs: 24_000, timeoutMs: 6000,
  read: async (get, now) => {
    const fresh: MosStation[] = [];
    let first = true;
    for (const st of MOS_STATIONS) {
      if (!first && !(await another(deps, "nwsmos", now))) break;
      first = false;
      const raw = await get(mosLatestUrl(st.loc), LD);
      const p = productText(raw);
      if (!p) continue;
      const block = parseMosBulletin(p.text).find((b) => b.id === st.id);
      if (block) fresh.push(block);
    }
    if (!fresh.length) return null;
    // Stations this read did not reach keep their last block while it is recent.
    const have = new Set(fresh.map((b) => b.id));
    const old = (await kept()).filter((b) => !have.has(b.id) && now - Date.parse(b.cycle) < MOS_KEEP_MS);
    return [...fresh, ...old].sort((a, b) => a.id.localeCompare(b.id));
  },
  parse: (raw) => raw,
  checks: [
    { id: "stations", level: "reject", test: (rows) => (rows.length ? null : "no station block parsed") },
    { id: "range", level: "reject", test: (rows) => (rows.every((r) => r.temps.every((t) => t.f >= -60 && t.f <= 130)) ? null : "a temperature outside -60 to 130 °F") },
  ],
});
export async function loadMos(deps: S2Deps = {}): Promise<View<MosStation>> {
  const kept = async () => (deps.storeOnly ? [] : ((await safeFeed(runReader({ ...MOS_SPEC(deps), read: async () => null }, { ...deps, storeOnly: true }), "GFS MOS")).data?.rows ?? []));
  return runReader(MOS_SPEC(deps, kept), deps);
}

// ------------------------------------------------------------------ the switch (kv "src2-mode")
export const SRC2_MODE_KEY = "src2-mode";
export async function src2On(deps: S2Deps = {}): Promise<boolean> {
  try {
    const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SRC2_MODE_KEY}`;
    const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { on?: boolean } | null;
    return v?.on === true;
  } catch {
    return false;
  }
}
export async function setSrc2Mode(on: boolean, deps: S2Deps = {}): Promise<{ ok: true; on: boolean }> {
  const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
  await sql`insert into kv (key, value, at) values (${SRC2_MODE_KEY}, ${JSON.stringify({ on, at: new Date(deps.now ?? Date.now()).toISOString() })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true, on };
}
export const S2_KEYS: readonly string[] = S2_SOURCES.flatMap((x) => x.keys);
async function markWaiting(deps: S2Deps): Promise<void> {
  try {
    const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
    const at = deps.now ?? Date.now();
    for (const key of S2_KEYS) {
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
      const v = row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { data?: unknown } | null) : null;
      if (v?.data != null) continue;
      await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify({ at, data: null, off: MOS_RETIRED, every: DAY })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    }
  } catch {
    /* a convenience for the feed check only */
  }
}

// ------------------------------------------------------------------ cflmi-ue-v1: the forward record (store only)
type CrowdRow = { subject: string; due_at: string | Date; quoted: number | null; made_at: string | Date; title: string | null; label: string | null };
export type UePlanRow = { ticker: string; due: string; chance: number; detail: Record<string, unknown> };

/**
 * Pure: the rows to write from the day's open unemployment-rate crowd rows and the kept Chicago Fed table. A contract
 * speaks only when the table holds a forecast for exactly the question's month, its label is a rung the rule reads,
 * and it closes more than an hour after `now`. One row per contract per day; the crowd's price is never read into it.
 */
export function uePlan(crowd: readonly CrowdRow[], months: readonly CflmiMonth[], cflmiReadAt: string | null, now: number): { rows: UePlanRow[]; why: Record<string, number> } {
  const why: Record<string, number> = {};
  const skip = (w: string) => void (why[w] = (why[w] ?? 0) + 1);
  const rows: UePlanRow[] = [];
  const seen = new Set<string>();
  for (const c of crowd) {
    const month = ueMonthOfTitle(c.title ?? "");
    if (!month) { skip("not a US unemployment-rate month question"); continue; }
    const rung = ueRungOfLabel(c.label ?? "");
    if (!rung) { skip("label not a rung the rule reads"); continue; }
    const due = new Date(c.due_at).getTime();
    if (!(due > now + HOUR)) { skip("closes within the hour"); continue; }
    const f = months.find((m) => m.month === month && m.forecast != null);
    if (!f || f.forecast == null) { skip("no Chicago Fed forecast for that month yet"); continue; }
    if (seen.has(c.subject)) continue;
    seen.add(c.subject);
    rows.push({
      ticker: c.subject, due: new Date(due).toISOString(), chance: ueChance(f.forecast, rung),
      detail: { v: CFLMI_UE.version, registerId: CFLMI_UE.registerId, month, rung, forecast: f.forecast, sigma: CFLMI_UE.sigma, report: f.report ?? null, estimateMonth: f.estimateMonth ?? null, weekEnding: f.weekEnding ?? null, cflmiReadAt, title: c.title, label: c.label },
    });
  }
  return { rows, why };
}

/** One turn: write today's rows (insert, on conflict nothing). A short note. Never throws. */
export async function writeCflmiUe(sql: Sql, now: number = Date.now(), months?: { rows: CflmiMonth[]; readAt: string | null }): Promise<string> {
  try {
    const kept = months ?? (await (async () => {
      const v = await (await import("./src1.server.ts")).loadCflmi({ sql, storeOnly: true });
      return { rows: v.data?.rows ?? [], readAt: v.readAt };
    })());
    if (!kept.rows.length) return "cflmi-ue: no Chicago Fed table kept yet";
    const crowd = await sql<CrowdRow>`select subject, due_at, quoted, made_at, detail->>'title' as title, detail->>'label' as label from estimates
      where kind = 'crowd' and graded_at is null and due_at > ${new Date(now).toISOString()}::timestamptz and detail->>'title' ilike '%unemployment rate%' order by made_at desc limit 200`;
    const plan = uePlan(crowd, kept.rows, kept.readAt, now);
    const day = new Date(now).toISOString().slice(0, 10);
    let wrote = 0;
    for (const r of plan.rows) {
      const got = await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${CFLMI_UE.kind}, ${r.ticker}, ${day}, ${r.due}::timestamptz, ${r.chance}::float8, ${JSON.stringify(r.detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
      wrote += got.length;
    }
    const skipped = Object.entries(plan.why).map(([w, n]) => `${n} ${w}`).join(", ");
    return `cflmi-ue ${day}: wrote ${wrote} of ${plan.rows.length}${skipped ? ` (skipped: ${skipped})` : ""}`;
  } catch (e) {
    return `cflmi-ue failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
  }
}

/** Store only: each due row takes its contract's graded crowd row's hit (the exchange's settlement), void when void. */
export async function gradeCflmiUe(sql: Sql, now: number = Date.now()): Promise<string> {
  try {
    const got = await sql.query(
      `update estimates l set graded_at = $1::timestamptz, hit = c.hit, outcome = jsonb_build_object('from', 'crowd', 'crowdId', c.id, 'result', c.outcome->'result')
       from (select distinct on (subject) id, subject, hit, outcome from estimates
             where kind = 'crowd' and graded_at is not null and subject in (select subject from estimates where kind = $2 and graded_at is null and due_at < $1::timestamptz)
             order by subject, graded_at desc) c
       where l.kind = $2 and l.graded_at is null and l.due_at < $1::timestamptz and c.subject = l.subject returning l.id`,
      [new Date(now).toISOString(), CFLMI_UE.kind],
    );
    return `cflmi-ue graded ${got.length}`;
  } catch (e) {
    return `cflmi-ue grade failed: ${e instanceof Error ? e.message.slice(0, 100) : "unknown"}`;
  }
}

// ------------------------------------------------------------------ the collector's job (feeds lane, warm job "src2")
type Job = { name: string; budgetMs: number; run: (d: S2Deps) => Promise<FeedView<unknown>> };
/** src4: no reader is left in this job (GFS MOS is retired, catalog.ts MOS_RETIRED); the forward record still runs. */
export const S2_JOBS: readonly Job[] = [];

export async function warmSrc2(until: number, deps: S2Deps = {}, jobs: readonly Job[] = S2_JOBS, on: () => Promise<boolean> = () => src2On(deps)): Promise<string> {
  const parts: string[] = [];
  // The forward record reads the store only, so it runs whether or not the readers are on.
  if (deps.sql) {
    const now = deps.now ?? Date.now();
    parts.push(await writeCflmiUe(deps.sql, now), await gradeCflmiUe(deps.sql, now));
  }
  if (!jobs.length) {
    await markWaiting(deps);
    return ["free sources round 2: GFS MOS retired (api.weather.gov carries no MOS product)", ...parts].join("; ");
  }
  if (!(await on())) {
    await markWaiting(deps);
    return ["free sources round 2: readers off until the dry probe has answered and /api/jobs?mode=src2-on is run", ...parts].join("; ");
  }
  let short = false;
  for (const job of jobs) {
    const started = Date.now();
    if (until - started < job.budgetMs + 2000) {
      parts.unshift(`${job.name} waits its turn`);
      short = true;
      continue;
    }
    const at = deps.now ?? started;
    const v = await safeFeed(job.run(deps), job.name);
    if (v.off) parts.unshift(`${job.name} off`);
    else if (v.note && /turned a request down|refus/i.test(v.note)) parts.unshift(`${job.name} paused after a refusal`);
    else if (v.note) {
      parts.unshift(`${job.name} not read this time`);
      short = true;
    } else parts.unshift(v.readAt != null && Date.parse(v.readAt) >= at - 1000 ? `${job.name} read` : `${job.name} up to date`);
  }
  return `free sources round 2${short ? " partial" : ""}: ${parts.join("; ")}`;
}

// ------------------------------------------------------------------ the dry probe (cron secret, run once in a DB window)
export type ProbeLine = { id: string; host: string; url: string; outcome: string; rows: number; sample: unknown };
/**
 * The first live requests of this round's reader, through the same polite getter, NOTHING stored: (1) the API's
 * product type list (is MAV carried?), (2) MAV's location list (which of our station codes it has), (3) the latest
 * MAV bulletin for the first of our codes it lists, parsed by the reader's parser. A refusal is reported as
 * "refused <status>: stop" (api.weather.gov is shared with the weather readers: the integrator decides), and the
 * probe asks nothing further after it.
 */
export async function probeSrc2(deps: S2Deps = {}): Promise<{ ok: boolean; at: string; lines: ProbeLine[] }> {
  const now = deps.now ?? Date.now();
  const get = makeGetter(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), 15_000, Date.now() + 60_000);
  const lines: ProbeLine[] = [];
  const one = async <T,>(id: string, url: string, parse: (raw: unknown) => T[], ok: (rows: T[]) => boolean, sample: (rows: T[]) => unknown): Promise<T[] | null> => {
    try {
      const raw = await get(url, LD);
      if (raw == null) return void lines.push({ id, host: NWS_HOST, url, outcome: "no answer (not 200, or timed out)", rows: 0, sample: null }), null;
      const rows = parse(raw);
      lines.push({ id, host: NWS_HOST, url, outcome: ok(rows) ? "ok" : "answered, but not what the reader needs (see sample)", rows: rows.length, sample: sample(rows) });
      return ok(rows) ? rows : null;
    } catch (e) {
      lines.push({ id, host: NWS_HOST, url, outcome: e instanceof FeedRefused ? `refused ${e.status}: stop (api.weather.gov is shared with the weather readers; integrator decides)` : `error: ${String((e as Error)?.message ?? e).slice(0, 120)}`, rows: 0, sample: null });
      return null;
    }
  };
  const types = await one("nwsmos:types", mosTypesUrl(), parseProductTypes, (r) => r.some((t) => t.code === MOS_TYPE), (r) => r.filter((t) => /^(MAV|MEX|MET|NBS|NBE|NBH|ECS|ECX)$/.test(t.code)));
  if (types) {
    const ours = new Set(MOS_STATIONS.map((s) => s.loc));
    const locs = await one("nwsmos:locations", mosLocationsUrl(), parseTypeLocations, (r) => r.some((l) => ours.has(l)), (r) => ({ ours: MOS_STATIONS.map((s) => `${s.loc}:${r.includes(s.loc) ? "listed" : "missing"}`), first: r.slice(0, 12) }));
    const loc = locs?.find((l) => ours.has(l)) ?? null;
    if (loc) {
      const st = MOS_STATIONS.find((s) => s.loc === loc)!;
      await one("nwsmos:latest", mosLatestUrl(loc), (raw) => {
        const p = productText(raw);
        if (!p) return [];
        const blocks = parseMosBulletin(p.text);
        const head = p.text.split("\n").slice(0, 8).map((l) => l.slice(0, 120));
        const mine = blocks.find((b) => b.id === st.id);
        // Not found: one empty line still carries the head and the blocks it did find, for the next round to read.
        return [{ id: st.id, cycle: mine?.cycle ?? null, issued: p.issued, temps: mine?.temps ?? [], head, blocks: blocks.map((b) => b.id).slice(0, 12) }];
      }, (r) => r.length > 0 && r[0].temps.length > 0, (r) => r.slice(0, 1).map((b) => ({ ...b, temps: b.temps.slice(0, 4) })));
    }
  }
  return { ok: lines.length === 3 && lines.every((l) => l.outcome === "ok"), at: new Date(now).toISOString(), lines };
}

export { S2_SOURCES };
