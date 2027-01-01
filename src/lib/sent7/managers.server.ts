// sent7: what managers in the euro area answer each month (European Commission's business surveys), from Eurostat, a host the
// site already reads. One request a day, no key, off until /api/jobs?mode=managers-survey-on. Terms: research/sent/sources.json (ec-surveys).
import { FeedRefused, loadFeed, makeGetter, safeFeed, type FeedDeps, type FeedView } from "../feed-cache.server.ts";
import { ruleFor } from "../feed-classes.ts";
import { readSwitch } from "../history/switches.ts";
import { oldPauseLapsed } from "../ingest/stored-pauses.ts";
import type { Sql } from "../db.ts";
import type { DayValue } from "../sent4/rule.ts";
import type { Sector } from "./lines.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const MANAGERS_KEY = "feed:managers-ec", MANAGERS_SOURCE = "European Commission business surveys (Eurostat)";
const INDIC: Record<Sector, string> = { industry: "BS-ICI-BAL", services: "BS-SCI-BAL" };
/** The euro area under each name it has had: the one with the newest month is taken. 150 months hold the ten years and room. */
export const MANAGERS_URL = `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/ei_bssi_m_r2?geo=EA&geo=EA20&geo=EA21&s_adj=SA&indic=${INDIC.industry}&indic=${INDIC.services}&lastTimePeriod=150`;
export type Managers = Record<Sector, DayValue[]>;

/** JSON-stat to months, oldest first; null when it is not this table or a sector is missing. */
export function parseManagers(json: unknown): Managers | null {
  const j = json as { id?: string[]; size?: number[]; value?: Record<string, number>; dimension?: Record<string, { category?: { index?: Record<string, number> } }> } | null;
  if (!Array.isArray(j?.id) || !Array.isArray(j.size) || !j.value || !j.dimension) return null;
  const { id, size, value, dimension } = j, pos = (d: string) => id.indexOf(d), index = (d: string) => dimension[d]?.category?.index ?? {};
  if (["indic", "geo", "time"].some((d) => pos(d) < 0) || size.some((n, i) => n !== 1 && ![pos("indic"), pos("geo"), pos("time")].includes(i))) return null;
  const stride = size.map((_, i) => size.slice(i + 1).reduce((a, b) => a * b, 1));
  const months = Object.entries(index("time")).filter(([m]) => /^\d{4}-\d{2}$/.test(m)).sort((a, b) => a[0].localeCompare(b[0]));
  const of = (indic: string): DayValue[] => {
    const k = index("indic")[indic];
    if (k == null) return [];
    const all = Object.values(index("geo")).map((g) => months.flatMap(([m, t]): DayValue[] => { const v = value[String(k * stride[pos("indic")] + g * stride[pos("geo")] + t * stride[pos("time")])]; return typeof v === "number" && Number.isFinite(v) ? [[m, v]] : []; }));
    return all.sort((a, b) => (b.at(-1)?.[0] ?? "").localeCompare(a.at(-1)?.[0] ?? "") || b.length - a.length)[0] ?? [];
  };
  const out: Managers = { industry: of(INDIC.industry), services: of(INDIC.services) };
  return out.industry.length && out.services.length ? out : null;
}

async function kv(sql: Sql): Promise<Record<string, unknown> | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${MANAGERS_KEY}`;
  const v = typeof row?.value === "string" ? (JSON.parse(row.value) as unknown) : row?.value;
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}
const put = (sql: Sql, value: unknown) => sql`insert into kv (key, value, at) values (${MANAGERS_KEY}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
export async function loadManagers(deps: FeedDeps & { sql: Sql }): Promise<FeedView<Managers>> {
  return loadFeed<Managers>({
    key: "feed:managers-ec", source: "European Commission business surveys (Eurostat)", refreshMs: DAY, budgetMs: 14_000, timeoutMs: 12_000,
    read: async (get) => parseManagers(await get(MANAGERS_URL)),
  }, { ...deps, sql: deps.sql as FeedDeps["sql"] });
}
/** On: once a day, two hours after a failed read, a day after a refusal. Off: only to renew the marker. */
export async function managersDue(sql: Sql, now: number): Promise<boolean> {
  const store = await kv(sql), at = Number(store?.at ?? NaN);
  if (!(await readSwitch(sql, "managers-survey"))) return store?.data == null && !(now - at < 6 * HOUR);
  if (store?.off) return true;
  if (now - Number(store?.triedAt ?? NaN) < 2 * HOUR || (now - Number(store?.pausedAt ?? NaN) < DAY && !oldPauseLapsed(ruleFor(MANAGERS_KEY)?.hosts ?? [], store))) return false;
  return store?.data == null || !(now - at < DAY - 10 * 60_000);
}
export const MANAGERS_OFF = "off until its dry read is clean and mode=managers-survey-on is called";
export async function warmManagers(sql: Sql, deps: FeedDeps = {}): Promise<unknown> {
  const now = deps.now ?? Date.now(), store = await kv(sql);
  if (!(await readSwitch(sql, "managers-survey"))) {
    if (store?.data == null) await put(sql, { at: now, data: null, off: MANAGERS_OFF, every: 6 * HOUR });
    return { note: `managers survey: ${MANAGERS_OFF}` };
  }
  if (store?.off) await put(sql, {});
  return safeFeed(loadManagers({ ...deps, sql, now }), MANAGERS_SOURCE);
}
/** One read, nothing stored, no value printed. */
export async function dryManagers(deps: FeedDeps = {}) {
  const base = { at: new Date(deps.now ?? Date.now()).toISOString(), host: "ec.europa.eu", stored: "nothing (dry read)" };
  try {
    const got = parseManagers(await makeGetter(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), 12_000, Date.now() + 20_000)(MANAGERS_URL));
    return got ? { ok: true, ...base, months: Object.fromEntries(Object.entries(got).map(([k, v]) => [k, { n: v.length, first: v[0]?.[0], last: v.at(-1)?.[0] }])) } : { ok: false, ...base, note: "not the table we expect" };
  } catch (e) {
    return e instanceof FeedRefused ? { ok: false, ...base, refused: e.status, note: `refused ${e.status}: STOP. Not asked again from this route; never another host or client.` } : { ok: false, ...base, note: `error: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
  }
}
