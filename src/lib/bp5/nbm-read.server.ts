// bp5 (beat the price, round 5 of 30, 2026-12-26): the National Blend of Models' probabilistic station bulletin
// (blend_nbptx) for the Weather board's seven stations, read ONCE A UTC DAY by the site's server (owner decision 12-26
// item 5), for the challenger nbm-centre-v1 (register 2026-12-26-bp5-weather-nbm-centre-forward).
//
// Host: noaa-nbm-grib2-pds.s3.amazonaws.com, NOAA's open-data copy on AWS (the same public bucket sources round 3 and 4
// already read for nine research stations; those readers are not changed). Terms, docs and robots: research/bp5/audit.md.
// How it asks: the site's pacer (politeRequest: one request at a time per host, a day's pause and no retry after a
// 403/418/429/451 or a challenge, never another host or client), a User-Agent naming the site; at most 3 listings and
// bp5Params.nbm.maxRanges small byte ranges a read (the kept offsets of this copy and of sources4's copy are tried first,
// then a binary search, as sources4's NBP reader does). Asked ONLY by the collector's warm step (feeds lane, job
// "bp5 nbm"), at most once a UTC day from 14:30Z, and only after the integrator has run the dry read
// (mode=bp5-nbm-dry&dry=1, which stores nothing) and then mode=bp5-nbm-on. Context and a forward record only: in no
// shown chance.
import { FeedRefused, safeFeed, type FeedDeps, type FeedView } from "../feed-cache.server.ts";
import { runReader, type ReaderOut } from "../ingest/reader.ts";
import { politeRequest } from "../polite-fetch.ts";
import { NBM_BUCKET, NBM_WINDOW, nbmFileUrl, nextRange, type Probe } from "../outside/nbm-text.ts";
import { nbpCycles, nbpHeadersIn, nbpListUrl, parseNbpBlock, parseNbpList, type NbpStation } from "../sources4/parse.ts";
import { bp5Params } from "./params.ts";
import { keptNbm, keptWithSwitch, nbmDue, nbmRefreshMs, type NbmKept } from "./nbm-centre.ts";
import type { Sql } from "../db.ts";

const P = bp5Params.nbm;
export const NBM_HOST = new URL(NBM_BUCKET).host;
/** The site's own User-Agent with its address, so NOAA can tell who asks. */
export const BP5_UA = "PulseDesk/1.0 (+https://pulse-desk-kappa-two.vercel.app)";
const TRIED_KEY = "bp5-nbm-tried";
const SOURCE = "NOAA National Blend of Models, probabilistic station bulletin (AWS open data), board stations";
const RAW_FETCH: typeof fetch = (...a: Parameters<typeof fetch>) => fetch(...a);
/**
 * bp6: bytes read from a station's header when the range that found the header ends before the block does. A real block
 * is about 3.3 KB (header, three date rows, FHR, TXN mean/spread/five percentiles, then wind, gust, rain, snow, ice and
 * pressure percentiles); twice that leaves room for a longer one. Reader plumbing only: no figure of the chance.
 */
export const BLOCK_BYTES = 8000;

export type Bp5Deps = FeedDeps;
export type NbmRow = NbpStation & { offset: number | null; file: string };
export type NbmRead = { rows: NbmRow[]; file: string | null; size: number | null; listings: number; ranges: number; missing: string[]; completed?: string[] };

/**
 * bp6: the station's block from `at` in a chunk when the chunk holds all of it (the next station's header follows, or
 * the chunk reaches the file's end), else null. bp5's reader parsed whatever followed the header to the chunk's end, so
 * a header found near the end of a 6 KB probe kept a block cut before its TXN rows and the station was reported missing
 * (the 12-26 21:03Z dry read: KBOS and KMDW). Pure.
 */
export function wholeBlock(chunk: string, at: number, chunkFrom: number, size: number): string | null {
  const next = nbpHeadersIn(chunk.slice(at)).find((x) => x.at > 0);
  if (next) return chunk.slice(at, at + next.at);
  return chunkFrom + chunk.length >= size ? chunk.slice(at) : null;
}

const val = (v: unknown): Record<string, unknown> | null => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
};

/** Offsets to try first: this copy's, else sources4's copy of the same bulletin layout (pure). */
export function seedOffsets(...copies: unknown[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of copies) {
    const rows = val(val(c)?.data)?.rows;
    if (!Array.isArray(rows)) continue;
    for (const r of rows as Array<{ id?: unknown; offset?: unknown }>) {
      if (typeof r?.id === "string" && typeof r.offset === "number" && Number.isFinite(r.offset) && !(r.id in out)) out[r.id] = r.offset;
    }
  }
  return out;
}

/**
 * One read of the newest bulletin for the board's stations. Throws FeedRefused on a refusal (the caller stops; nothing
 * else is asked). `fetchImpl` is the only network.
 */
export async function readBoardBulletin(fetchImpl: typeof fetch, now: number, seeds: Record<string, number>, budgetMs = 25_000): Promise<NbmRead> {
  const deadline = Date.now() + budgetMs - 500;
  const out: NbmRead = { rows: [], file: null, size: null, listings: 0, ranges: 0, missing: [], completed: [] };
  const ask = async (url: string, headers: Record<string, string>, partial: boolean): Promise<string | null> => {
    const r = await politeRequest(fetchImpl as never, url, { headers: { "User-Agent": BP5_UA, ...headers }, timeoutMs: 6000, deadline, ...(partial ? { partial: true } : {}) }, (res) => res.text(), { shareHolds: false });
    if (r.kind === "refused") throw new FeedRefused(r.status, r.host);
    return r.kind === "ok" ? r.value : null;
  };
  let file: { key: string; size: number } | null = null;
  for (const c of nbpCycles(now)) {
    out.listings++;
    const xml = await ask(nbpListUrl(NBM_BUCKET, c.day, c.hour), { Accept: "application/xml" }, false);
    file = xml ? parseNbpList(xml) : null;
    if (file) break;
  }
  if (!file) return out;
  out.file = file.key;
  out.size = file.size;
  const range = (from: number, to: number) => {
    out.ranges++;
    return ask(nbmFileUrl(file!.key), { Range: `bytes=${from}-${to}` }, true);
  };
  const probes: Probe[] = [];
  for (const id of [...P.stations].sort()) {
    let block: string | null = null;
    let offset: number | null = null;
    const guess = seeds[id];
    if (guess != null && out.ranges < P.maxRanges) {
      const from = Math.max(0, guess - P.keptWindow);
      const text = await range(from, Math.min(file.size - 1, guess + P.keptWindow));
      const hs = text ? nbpHeadersIn(text) : [];
      const h = hs.find((x) => x.id === id);
      if (text && h) {
        offset = from + h.at;
        block = wholeBlock(text, h.at, from, file.size);
      } else for (const x of hs) probes.push({ at: from + x.at, id: x.id });
    }
    while (!block && offset == null && out.ranges < P.maxRanges && Date.now() < deadline) {
      const r = nextRange(id, probes, file.size);
      if ("found" in r) {
        offset = r.found;
        break;
      }
      const text = await range(r.from, r.to);
      if (!text) break;
      const hs = nbpHeadersIn(text);
      for (const x of hs) probes.push({ at: r.from + x.at, id: x.id });
      const h = hs.find((x) => x.id === id);
      if (h) {
        offset = r.from + h.at;
        block = wholeBlock(text, h.at, r.from, file.size);
      } else if (r.to - r.from > NBM_WINDOW + 1 || !hs.length) break;
    }
    // The header is located but the range that found it ended inside the block: read the block from its header.
    if (!block && offset != null && out.ranges < P.maxRanges && Date.now() < deadline) {
      const text = await range(offset, Math.min(file.size - 1, offset + BLOCK_BYTES - 1));
      const h = text ? nbpHeadersIn(text).find((x) => x.id === id && x.at === 0) : null;
      if (text && h) {
        block = wholeBlock(text, 0, offset, file.size) ?? text;
        out.completed!.push(id);
      }
    }
    const parsed = block ? parseNbpBlock(block, id) : null;
    if (parsed) out.rows.push({ ...parsed, offset, file: file.key });
    else out.missing.push(id);
  }
  return out;
}

async function kvValue(sql: Sql, key: string): Promise<unknown> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row?.value ?? null;
}

// ------------------------------------------------------------------ the switch (kv "bp5-nbm-mode")
export async function bp5NbmOn(sql: Sql): Promise<boolean> {
  try {
    return val(await kvValue(sql, P.modeKey))?.on === true;
  } catch {
    return false;
  }
}
export async function setBp5NbmMode(sql: Sql, on: boolean, now: number = Date.now()): Promise<{ ok: true; on: boolean; key: string }> {
  await sql`insert into kv (key, value, at) values (${P.modeKey}, ${JSON.stringify({ on, at: new Date(now).toISOString() })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true, on, key: P.modeKey };
}

// ------------------------------------------------------------------ the dry read (stores nothing)
/** One read, printed and not kept: what the warm job would keep. Reads the two kept copies for offsets only. */
export async function bp5NbmDry(sql: Sql | null, deps: { fetch?: typeof fetch; now?: number } = {}) {
  const now = deps.now ?? Date.now();
  const seeds = sql ? seedOffsets(await kvValue(sql, P.key).catch(() => null), await kvValue(sql, "feed:s4-nbm-nbp").catch(() => null)) : {};
  try {
    const r = await readBoardBulletin(deps.fetch ?? RAW_FETCH, now, seeds);
    const days = [0, 1, 2].map((k) => new Date(now + k * 86400_000).toISOString().slice(0, 10));
    return {
      ok: r.rows.length === P.stations.length,
      at: new Date(now).toISOString(),
      host: NBM_HOST,
      stored: "nothing (dry read)",
      file: r.file,
      size: r.size,
      requests: { listings: r.listings, ranges: r.ranges, seeded: Object.keys(seeds).filter((k) => (P.stations as readonly string[]).includes(k)), completed: r.completed ?? [] },
      stations: r.rows.map((s) => ({ id: s.id, cycle: s.cycle, offset: s.offset, temps: s.temps.filter((t) => days.includes(t.date)).map((t) => ({ kind: t.kind, date: t.date, p10: t.p10, p50: t.p50, p90: t.p90 })) })),
      missing: r.missing,
      note: r.file ? null : "no bulletin listed for the last three cycles",
    };
  } catch (e) {
    if (e instanceof FeedRefused) return { ok: false, at: new Date(now).toISOString(), host: NBM_HOST, stored: "nothing", refused: e.status, note: `refused ${e.status}: STOP. Not asked again from this route; never another host or client. Integrator and owner decide.` };
    return { ok: false, at: new Date(now).toISOString(), host: NBM_HOST, stored: "nothing", note: `error: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
  }
}

// ------------------------------------------------------------------ when the warm job is due (bp9)
const DAY = 86400_000;
const sameUtcDay = (a: number, b: number) => Math.floor(a / DAY) === Math.floor(b / DAY);
/**
 * bp9: whether the warm step should run the job now. The job's own registered rule decides (once a UTC day, at the
 * first warm step at or after 14:30Z), never the flat age of the kept row: the off marker carries its own write time,
 * and a flat 24 hours from it held the first read back from 12-27 14:30Z to about 21:00Z, then kept every later read
 * in the evening. On: due when it is 14:30Z or later, no copy was read and no attempt made since then, and no refusal
 * pause is running. Off: due only to renew a marker older than a day (no request).
 */
export async function bp5NbmDue(sql: Sql, now: number): Promise<boolean> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${P.key}, ${P.modeKey}, ${TRIED_KEY})`;
  const of = (k: string) => val(rows.find((r) => r.key === k)?.value ?? null);
  const store = of(P.key);
  if (of(P.modeKey)?.on !== true) return store?.data == null && !(now - Number(store?.at ?? NaN) < DAY);
  const { due, since } = nbmDue(keptNbm(store).readAt, now);
  if (!due || !sameUtcDay(since, now)) return false;
  if (Number(of(TRIED_KEY)?.at ?? NaN) >= since) return false;
  return !(now - Number(store?.pausedAt ?? NaN) < DAY);
}

// ------------------------------------------------------------------ the warm job (feeds lane, job "bp5 nbm")
/**
 * The once-a-day read. Off: leaves a marker (no data, "off") so the feed check sees the feed accounted for, and asks
 * nothing. On: asks only when nbmDue says so and no attempt was made since the day's read minute (one attempt a UTC day,
 * failed or not); the attempt is stamped before the read. The warm step asks bp5NbmDue first. Never throws.
 */
export async function warmBp5Nbm(sql: Sql, deps: Bp5Deps & { now?: number } = {}): Promise<FeedView<ReaderOut<NbmRow>> | { note: string }> {
  const now = deps.now ?? Date.now();
  try {
    const keptValue = await kvValue(sql, P.key).catch(() => null);
    if (!(await bp5NbmOn(sql))) {
      if (val(keptValue)?.data == null) await sql`insert into kv (key, value, at) values (${P.key}, ${JSON.stringify({ at: now, data: null, off: "off until the dry read and mode=bp5-nbm-on", every: 86400_000 })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
      return { note: "bp5 nbm: off until the dry read and mode=bp5-nbm-on" };
    }
    const kept = keptNbm(keptValue);
    const due = nbmDue(kept.readAt, now);
    if (!due.due) return { note: "bp5 nbm: read today already" };
    const tried = Number(val(await kvValue(sql, TRIED_KEY).catch(() => null))?.at);
    if (Number.isFinite(tried) && tried >= due.since) return { note: "bp5 nbm: tried today already" };
    if (!sameUtcDay(due.since, now)) return { note: "bp5 nbm: not before 14:30Z" };
    await sql`insert into kv (key, value, at) values (${TRIED_KEY}, ${JSON.stringify({ at: now })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    const seeds = seedOffsets(keptValue, await kvValue(sql, "feed:s4-nbm-nbp").catch(() => null));
    const fetchImpl = deps.fetch ?? RAW_FETCH;
    // algo14: the copy this read replaces is set aside for the morning Weather rows; this job's own rows never read it.
    await (await import("../algo14/morning-nbm.server.ts")).keepPrior(sql, keptValue);
    return await safeFeed(runReader<NbmRow[], NbmRow>({
      id: "noaa:nbm-nbp-board", key: P.key, source: SOURCE, host: NBM_HOST, lane: "feeds",
      cadenceMs: nbmRefreshMs(kept.readAt, now), budgetMs: 25_000, timeoutMs: 6000,
      read: async () => {
        const r = await readBoardBulletin(fetchImpl, now, seeds);
        return r.rows.length ? r.rows : null;
      },
      parse: (raw) => raw,
      checks: [{ id: "stations", level: "reject", test: (rows) => (rows.length ? null : "no station block parsed") }],
    }, { ...deps, sql }), SOURCE);
  } catch (e) {
    return { note: `bp5 nbm failed: ${String((e as Error)?.message ?? e).slice(0, 120)}` };
  }
}

/** The kept copy as the Weather write reads it, with the switch's word when nothing is kept (one kv read; never throws). */
export async function storedBoardNbm(sql: Sql): Promise<NbmKept> {
  try {
    const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${P.key}, ${P.modeKey}, ${TRIED_KEY})`;
    const of = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
    return keptWithSwitch(of(P.key), of(P.modeKey), of(TRIED_KEY));
  } catch {
    return { rows: [], readAt: null, off: "the kept bulletin could not be read at this write" };
  }
}
