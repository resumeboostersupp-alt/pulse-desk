// sent7: reads what the lines need from the site's own store. No outside host, nothing written.
import type { Sql } from "../db.ts";
import { readSwitch } from "../history/switches.ts";
import { readPacks } from "../screener-every.server.ts";
import { surveyReading } from "../sent4/lines.ts";
import type { DayValue } from "../sent4/rule.ts";
import { readSeries } from "../store/pit.server.ts";
import { makeMatcher, subjectsOf } from "../voices/match.ts";
import { managersLine, saidLines, SUBJECTS, WINDOW_DAYS, type Counted, type ManagersLine } from "./lines.ts";
import { ecbSaid, SAME_WITHIN_DAYS, withoutSpeaker, type Piece } from "./pieces.ts";

const DAY = 86_400_000;
/** A fund whose price jumped this much in one day most likely split its shares: no move is given over it (as sent4). */
const SPLIT = 0.4;
const dayOf = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

/** The pieces of the window, and as far back as a double can lie. */
export async function readPieces(sql: Sql, now: number): Promise<Piece[]> {
  const from = new Date(now - (WINDOW_DAYS + SAME_WITHIN_DAYS) * DAY).toISOString().slice(0, 10);
  const kept = await sql<{ source: string; who: string; day: string; title: string; link: string }>`select source, who, day::text as day, title, link from bank_speeches where day >= ${from}::date`;
  const press = await sql<{ title: string; url: string; day: unknown }>`select title, url, coalesce(published, fetched) as day from news_items where source = 'ecb-press' and coalesce(published, fetched) >= ${from}::timestamptz`;
  return [...kept, ...press.filter((r) => ecbSaid(r.url)).map((r) => ({ source: "ecb-press", who: "European Central Bank", day: dayOf(r.day), title: withoutSpeaker(r.title), link: r.url }))];
}
async function readCloses(sql: Sql, now: number): Promise<Map<string, DayValue[]>> {
  const out = new Map<string, DayValue[]>(), from = new Date(now - 110 * DAY).toISOString().slice(0, 10), at = new Date(now).toISOString();
  for (const s of SUBJECTS) if (s.series) out.set(s.id, await readSeries(sql, s.series, { at, from }));
  const packs = await readPacks(sql, SUBJECTS.flatMap((s) => (s.fund ? [s.fund] : [])));
  for (const s of SUBJECTS) {
    const held = s.fund ? packs.get(s.fund) : undefined;
    if (!held || held.reseed) continue;
    const xs = held.pack.d.flatMap((d, i): DayValue[] => { const c = held.pack.c[i]; return typeof c === "number" && Number.isFinite(c) && c > 0 && d >= from ? [[d, c]] : []; });
    if (!xs.some((x, i) => { const p = xs[i - 1]; return p != null && Math.abs(x[1] / p[1] - 1) > SPLIT; })) out.set(s.id, xs);
  }
  return out;
}
export type Said = Counted & { managers: ManagersLine[] };
/** `managers` only when their reader is on. */
export async function buildSaid(sql: Sql, now: number = Date.now()): Promise<Said> {
  const rows = await readPieces(sql, now), closes = await readCloses(sql, now), m = makeMatcher([]);
  const counted = saidLines(rows, (t) => subjectsOf(m, t, "en").map((s) => s.subject), (s) => closes.get(s.id) ?? [], now);
  if (!(await readSwitch(sql, "managers-survey"))) return { ...counted, managers: [] };
  const [row] = await sql<{ data: unknown }>`select value->'data' as data from kv where key = 'feed:managers-ec'`;
  const data = (typeof row?.data === "string" ? JSON.parse(row.data) : row?.data) as Partial<Record<"industry" | "services", DayValue[]>> | null | undefined;
  const euro = closes.get("euro") ?? [];
  return { ...counted, managers: (["industry", "services"] as const).map((k) => managersLine(k, Array.isArray(data?.[k]) ? surveyReading(data[k], null) : null, euro, now)) };
}

/** Counts only, no title: what is held by source and age, and how many pieces each line would rest on. */
export async function checkSaid(sql: Sql, now: number = Date.now()) {
  const at = new Date(now).toISOString();
  const held = await sql`select source, count(*)::int as n, count(*) filter (where day > ${at}::date - 7)::int as last7, count(*) filter (where day > ${at}::date - 30)::int as last30, min(day)::text as first, max(day)::text as newest, max(read_at) as last_read from bank_speeches group by 1 order by 1`;
  const said = await buildSaid(sql, now);
  return { ok: true, at, on: await readSwitch(sql, "said-lines"), managersOn: await readSwitch(sql, "managers-survey"), held, pieces30: said.pieces, doubles: said.doubles, elsewhere: said.elsewhere,
    lines: said.lines.map((l) => ({ id: l.id, n30: l.n30, n7: l.n7, newest: l.newest, price: !/no price/.test(l.before) })), managers: said.managers.map((m) => ({ id: m.id, step: m.step, age: m.age })) };
}

let kept: { at: number; said: Said } | null = null;
/** For the pages, or null while the switch is off. Worked out at most every ten minutes on one server. */
export async function pageSaid(sql: Sql, now: number = Date.now()): Promise<Said | null> {
  if (!(await readSwitch(sql, "said-lines"))) return null;
  if (!kept || now - kept.at > 600_000 || now < kept.at) kept = { at: now, said: await buildSaid(sql, now) };
  return kept.said;
}
