// sent4: reads what the lines need from the site's own store. No outside host, nothing written.
import type { Sql } from "../db.ts";
import { readSwitch } from "../history/switches.ts";
import { readPacks } from "../screener-every.server.ts";
import { readSeries } from "../store/pit.server.ts";
import { FLOWS, dvolSpec } from "../sent5/keep.ts";
import { surveyFirstRead } from "../sent5/keep.server.ts";
import { MORE_MARKETS } from "../sent5/words.ts";
import { fearReading, flowReading, fundingReading, lineOf, MARKETS, positionReading, surveyReading, swingReading, type Held, type Line, type Market, type Reading } from "./lines.ts";
import { RULE, type DayValue } from "./rule.ts";

const json = (v: unknown): unknown => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return null; } };
const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** A fund whose price jumped this much in one day most likely split its shares: no move is given over it. */
const SPLIT = 0.4;

function heldOf(value: unknown, net: "levNet" | "mmNet", place: "levPercentile" | "mmPercentile"): Map<string, Held> {
  const rows = json(value), out = new Map<string, Held>();
  if (Array.isArray(rows)) for (const r of rows as Array<Record<string, unknown> | null>) {
    const n = r?.[net], p = r?.[place];
    if (r && typeof r.code === "string" && typeof r.date === "string" && fin(n) && fin(r.weeks)) out.set(r.code, { date: r.date, net: n, place: fin(p) ? p : null, weeks: r.weeks });
  }
  return out;
}
const pairs = (v: unknown): DayValue[] => {
  const xs = json(v);
  return Array.isArray(xs) ? xs.flatMap((x): DayValue[] => (Array.isArray(x) && typeof x[0] === "string" && fin(x[1]) ? [[x[0].slice(0, 10), x[1]]] : [])).sort((a, b) => (a[0] < b[0] ? -1 : 1)) : [];
};

/** `more` adds sent5's four lines: households, money in bitcoin funds and the coins' options gauge. */
export async function buildLines(sql: Sql, now: number = Date.now(), more = false): Promise<{ lines: Line[]; noPrice: string[] }> {
  const [kept] = await sql<{ money: unknown; goods: unknown; vix: unknown }>`select
    (select value->'data' from kv where key = 'feed:macro-cftc-tff') as money,
    (select value->'data' from kv where key = 'feed:commod-cftc') as goods,
    (select value->'data'->'^VIX' from kv where key = 'feed:sentiment-vix') as vix`;
  const held = { money: heldOf(kept?.money, "levNet", "levPercentile"), goods: heldOf(kept?.goods, "mmNet", "mmPercentile") };
  const at = new Date(now).toISOString(), back = (n: number) => new Date(now - n * 86_400_000).toISOString().slice(0, 10);
  const packs = await readPacks(sql, [...new Set(MARKETS.flatMap((m) => (m.fund ? [m.fund] : [])))]);
  const series = new Map<string, DayValue[]>(), closes = new Map<string, DayValue[]>();
  for (const id of new Set(MARKETS.flatMap((m) => (m.series ? [m.series] : [])))) series.set(id, await readSeries(sql, id, { at, from: back(60) }));
  for (const [s, { pack, reseed }] of packs) {
    const xs = pack.d.flatMap((d, i): DayValue[] => { const c = pack.c[i]; return fin(c) && c > 0 && d >= back(60) ? [[d, c]] : []; });
    const jumped = xs.some((x, i) => { const p = xs[i - 1]; return p != null && Math.abs(x[1] / p[1] - 1) > SPLIT; });
    if (!reseed && !jumped) closes.set(s, xs);
  }
  const lines: Line[] = [];
  for (const m of MARKETS) {
    const r = m.kind === "fear" ? fearReading(pairs(kept?.vix), now)
      : m.kind === "funding" ? fundingReading(await readSeries(sql, `deribit:${m.code}-PERPETUAL:funding-8h-1d`, { at, from: back(RULE.funding.window + 20) }))
      : positionReading(held[m.report ?? "money"].get(m.code));
    lines.push(lineOf(m, r, (m.fund ? closes.get(m.fund) : m.series ? series.get(m.series) : undefined) ?? [], now));
  }
  // After the first line, fear in US stocks.
  if (more) lines.splice(1, 0, ...(await moreLines(sql, now, series)));
  return { lines, noPrice: lines.filter((l) => l.step && l.move == null).map((l) => l.id) };
}

async function moreLines(sql: Sql, now: number, series: ReadonlyMap<string, DayValue[]>): Promise<Line[]> {
  const at = new Date(now).toISOString(), from = new Date(now - (RULE.flows.window + 20) * 86_400_000).toISOString().slice(0, 10);
  const [row] = await sql<{ sce: unknown }>`select value->'data' as sce from kv where key = 'feed:sentiment-sce'`;
  const months = monthsOf(row?.sce), last = months.at(-1);
  // The month's end can lie ten weeks back, and the move before it four weeks more.
  const spy = (await readPacks(sql, ["SPY"])).get("SPY"), since = new Date(now - 130 * 86_400_000).toISOString().slice(0, 10);
  const stocks = spy && !spy.reseed ? spy.pack.d.flatMap((d, i): DayValue[] => { const c = spy.pack.c[i]; return fin(c) && c > 0 && d >= since ? [[d, c]] : []; }) : [];
  const jumped = stocks.some((x, i) => { const p = stocks[i - 1]; return p != null && Math.abs(x[1] / p[1] - 1) > SPLIT; });
  const readingOf = async (m: Market): Promise<Reading | null> =>
    m.kind === "survey" ? surveyReading(months, last ? await surveyFirstRead(sql, last[0]) : null)
      : m.kind === "flows" ? flowReading(await readSeries(sql, FLOWS.seriesId, { at, from }))
      : swingReading(await readSeries(sql, dvolSpec(m.code === "ETH" ? "ETH" : "BTC").seriesId, { at, from }));
  const out: Line[] = [];
  for (const m of MORE_MARKETS) out.push(lineOf(m, await readingOf(m), (m.series ? series.get(m.series) : jumped ? undefined : stocks) ?? [], now));
  return out;
}
const monthsOf = (v: unknown): DayValue[] => pairs(v).filter(([m]) => /^\d{4}-\d{2}$/.test(m));

let kept: { at: number; more: boolean; lines: Line[] } | null = null;
/** The lines for the page, or null while the switch is off. Worked out at most every ten minutes on one server. */
export async function pageLines(sql: Sql, now: number = Date.now()): Promise<Line[] | null> {
  if (!(await readSwitch(sql, "fear-lines"))) return null;
  const more = await readSwitch(sql, "mood-days-lines");
  if (!kept || kept.more !== more || now - kept.at > 600_000 || now < kept.at) kept = { at: now, more, lines: (await buildLines(sql, now, more)).lines };
  return kept.lines;
}
