// algo8 (2026-12-28): the run times behind the Weather board's forecasts, kept so each Weather row can say which run it
// used and how old that run was. No chance reads them.
//
// Host: api.open-meteo.com, which the board already reads. One small file a model every two hours (three a read, 36 a
// day), which its maker says do not count toward its request limits; through the site's pacer (one at a time, no retry
// after a refusal, a day's pause), and none while the board itself is leaving the host alone. Off until the dry read
// (mode=algo8-runs-dry&dry=1, stores nothing) is clean and mode=algo8-runs-on is called.
import { BOARD_INPUTS_KEY } from "../audit14/weather-inputs.ts";
import { FeedRefused, safeFeed, type FeedDeps } from "../feed-cache.server.ts";
import { runReader } from "../ingest/reader.ts";
import { politeRequest } from "../polite-fetch.ts";
import type { Sql } from "../db.ts";
import { runAge as R } from "./run-params.ts";
import { mergeRuns, runOf, type RunRow, type RunsKept } from "./run-age.ts";

const SOURCE = "Open-Meteo (run times of the board's models)";
const UA = "PulseDesk/1.0 (+https://pulse-desk-kappa-two.vercel.app)";
const [HOUR, DAY] = [3600_000, 86_400_000];
const OFF = "run times reader off until the dry read and mode=algo8-runs-on";
export const metaUrl = (model: string) => `https://${R.host}/data/${model}/static/meta.json`;

/** One request a model. Throws FeedRefused on a refusal: nothing else is asked. */
export async function readRuns(fetchImpl: typeof fetch, now: number, budgetMs = 20_000): Promise<Array<{ model: string; run: [string, string] }>> {
  const deadline = Date.now() + budgetMs - 500;
  const out: Array<{ model: string; run: [string, string] }> = [];
  for (const [model, file] of R.models) {
    if (Date.now() > deadline - 1000) break;
    const r = await politeRequest(fetchImpl as never, metaUrl(file), { headers: { Accept: "application/json", "User-Agent": UA }, timeoutMs: 6000, deadline, retry: false }, (res) => res.json() as Promise<Parameters<typeof runOf>[0]>);
    if (r.kind === "refused") throw new FeedRefused(r.status, r.host);
    const run = r.kind === "ok" ? runOf(r.value, now) : null;
    if (run) out.push({ model, run });
  }
  return out;
}

const val = (v: unknown): Record<string, unknown> | null => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
};
async function kept(sql: Sql) {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${R.key}, ${R.modeKey}, ${R.triedKey}, ${BOARD_INPUTS_KEY})`;
  const of = (k: string) => val(rows.find((r) => r.key === k)?.value ?? null);
  const store = of(R.key), data = val(store?.data);
  return { store, data, rows: Array.isArray(data?.rows) ? (data.rows as RunRow[]) : [], on: of(R.modeKey)?.on === true, tried: Number(of(R.triedKey)?.at ?? NaN), boardCool: Number(val(of(BOARD_INPUTS_KEY)?.cool)?.[R.host] ?? NaN) };
}
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;

export async function setRunsMode(sql: Sql, on: boolean, now: number = Date.now()) {
  await put(sql, R.modeKey, { on, at: new Date(now).toISOString() });
  return { ok: true, on, key: R.modeKey };
}

const dueNow = (k: Awaited<ReturnType<typeof kept>>, now: number): boolean => {
  const every = R.everyHours * HOUR;
  if (!k.on) return k.store?.data == null && !(now - Number(k.store?.at ?? NaN) < every);
  return !(now - k.tried < every) && !(now - Number(k.store?.pausedAt ?? NaN) < DAY) && !(k.boardCool > now);
};
/** On: once every two hours, a failed attempt included. Off: only to renew the "off" marker (no request). */
export const runsDue = async (sql: Sql, now: number): Promise<boolean> => dueNow(await kept(sql), now);

/** The two-hourly read (feeds lane, job "algo8 runs"). The attempt is stamped before the read. Never throws. */
export async function warmRuns(sql: Sql, deps: FeedDeps & { now?: number } = {}) {
  const now = deps.now ?? Date.now();
  try {
    const k = await kept(sql);
    if (!dueNow(k, now)) return { note: "algo8 runs: not due" };
    if (!k.on) {
      await put(sql, R.key, { at: now, data: null, off: OFF, every: R.everyHours * HOUR });
      return { note: `algo8 runs: ${OFF}` };
    }
    await put(sql, R.triedKey, { at: now });
    const fetchImpl = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
    return await safeFeed(runReader<RunRow[], RunRow>({
      id: "open-meteo:run-times", key: R.key, source: SOURCE, host: R.host, lane: "feeds", cadenceMs: 60_000, budgetMs: 20_000, timeoutMs: 6000,
      read: async () => {
        const read = await readRuns(fetchImpl, now);
        return read.length ? mergeRuns(k.rows, read) : null;
      },
      parse: (raw) => raw,
      checks: [{ id: "models", level: "reject", test: (rows) => (rows.some((r) => r.runs.length) ? null : "no model with a run time") }],
    }, { ...deps, sql }), SOURCE);
  } catch (e) {
    return { note: `algo8 runs failed: ${String((e as Error)?.message ?? e).slice(0, 120)}` };
  }
}

/** One read, printed and not kept. */
export async function runsDry(sql: Sql, deps: { fetch?: typeof fetch; now?: number } = {}) {
  const now = deps.now ?? Date.now();
  const base = { at: new Date(now).toISOString(), host: R.host, stored: "nothing (dry read)" };
  try {
    if ((await kept(sql)).boardCool > now) return { ok: false, ...base, note: "the board is leaving this host alone after a refusal: not asked" };
    const read = await readRuns(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), now);
    return { ok: read.length === R.models.length, ...base, asked: R.models.length, answered: read.length, runs: read };
  } catch (e) {
    if (e instanceof FeedRefused) return { ok: false, ...base, refused: e.status, note: `refused ${e.status}: STOP. Not asked again from this route; never another host or client.` };
    return { ok: false, ...base, note: `error: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
  }
}

/** The kept run times as the Weather write reads them (one kv read; never throws). */
export async function storedRuns(sql: Sql): Promise<RunsKept> {
  try {
    const k = await kept(sql);
    if (!k.rows.length) return { rows: [], readAt: null, off: k.on ? "switched on; no run times read yet" : OFF };
    const at = Number(k.data?.fetchedAt ?? k.store?.at);
    return { rows: k.rows, readAt: Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null, off: null };
  } catch {
    return { rows: [], readAt: null, off: "the kept run times could not be read at this write" };
  }
}
