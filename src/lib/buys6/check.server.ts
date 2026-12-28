// buys6: /api/jobs?mode=buys6-check, reads only. For the newest stored session: how many stock BUYs each surface would
// have drawn under the older rule and how many it draws now, whether any two surfaces disagree about one stock, and how
// many live bet calls each kind of edge makes, so "no BUY rests on history at this price" can be read off one answer.
// Counts, never a list of names. Before the first Screener lap has stored the session's answer it is worked out here and
// not kept.
import type { Sql } from "../db.ts";
import type { SignalLite, VerdictCode } from "../signals/asset-signal.ts";
import type { StrictDays } from "./shown.ts";
import { listDay, shownCode, shownNames, strictOn } from "./shown.ts";
import { oneMisses, readStrictDays, strictDayOf } from "./shown.server.ts";
import { shownBuysOf, shownRow, shownToday, shownWordOf } from "./shown-views.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const page = (s: string) => s.toUpperCase().replace(/[./]/g, "-");
const isBuy = (v: unknown) => Number(v) === 1 || Number(v) === 2;

export type SurfaceRow = { surface: string; day: string | null; listed: number; before: number; now: number };
export type BetCalls = { markets: number; calls: Record<string, number>; historyOnly: number };
export type Buys6Check = {
  ok: boolean; day: string | null; stored: boolean; why: string | null; spyAbove200: boolean | null; laggardList: string | null;
  strict: number; missed: Record<string, number>; surfaces: SurfaceRow[]; disagree: number;
  /** buys9: how many stocks miss exactly one condition, by condition; every condition worked out for every stock. */
  oneMiss: Awaited<ReturnType<typeof oneMisses>>;
  /** buys9: where the changeover to the newest close stands: the session lists are drawn on, whether the newest answer is still open, and when each part was stored. */
  changeover: { listedOn: string | null; open: boolean; settled: number; keptWord: number; answerAt: string | null; viewDay: string | null; viewAt: string | null };
  /** buys11: how many separate stocks each kept session's BUYs had moved like, and the line drawn for it. */
  crowd: Array<{ day: string; names: number; read: number; bets: number; r: number; sector: { sector: string; n: number; share: number } | null; line: string | null } | { day: string; names: number; read: null }>;
  bets: BetCalls | { unavailable: string };
};

/** Live bet calls by exchange and edge kind, from the verdicts every bet surface reads (boardVerdicts). */
export function betCalls(verdicts: ReadonlyMap<string, { call: string; kind: string | null; edges: ReadonlyArray<{ kind: string }> }>): BetCalls {
  const calls: Record<string, number> = {};
  let historyOnly = 0;
  for (const [key, v] of verdicts) {
    const k = `${key.split("|")[0]} ${v.call === "NO BET" ? "NO BET" : v.kind}`;
    calls[k] = (calls[k] ?? 0) + 1;
    if (v.call !== "NO BET" && v.kind === "history") historyOnly++;
  }
  return { markets: verdicts.size, calls, historyOnly };
}

async function betsPart(sql: Sql, now: number): Promise<Buys6Check["bets"]> {
  try {
    const [{ displayBoard, boardVerdicts }, { verdictContext }] = await Promise.all([import("../bets-board.server.ts"), import("../bet-verdict.server.ts")]);
    const s = await displayBoard(sql, now);
    return betCalls(boardVerdicts(s, await verdictContext(sql, now).catch(() => null), now));
  } catch (e) {
    return { unavailable: e instanceof Error ? e.message.slice(0, 120) : "unknown" };
  }
}

export async function buys6Check(sql: Sql, now: number = Date.now(), withBets = true): Promise<Buys6Check> {
  const every = await sql<{ symbol: string; day: string; kind: string; in_scan: boolean; liquidity: string | null; verdict: number | null }>`
    select symbol, day::text as day, kind, in_scan, liquidity, verdict from screener_rows where day = (select max(day) from screener_rows where kind in ('stock', 'adr')) and kind in ('stock', 'adr')`;
  const day = every[0] ? String(every[0].day).slice(0, 10) : null;
  let days: StrictDays = await readStrictDays(sql), why: string | null = null;
  const stored = !!strictOn(days, day);
  if (!stored && day) {
    const d = await strictDayOf(sql, day, now);
    if (typeof d === "string") why = d;
    else days = [d, ...days];
  }
  const d = strictOn(days, day);
  const said = new Map<string, Set<boolean>>();
  const say = (s: string, buy: boolean) => said.set(page(s), (said.get(page(s)) ?? new Set()).add(buy));
  const surfaces: SurfaceRow[] = [];
  const put = (surface: string, on: string | null, rows: ReadonlyArray<{ s: string; was: boolean; now: boolean }>) => {
    // Only the session checked can be compared: another day's list has another day's answer.
    if (on === day) for (const r of rows) say(r.s, r.now);
    surfaces.push({ surface, day: on, listed: rows.length, before: rows.filter((r) => r.was).length, now: rows.filter((r) => r.now).length });
  };
  const old = new Map(every.map((r) => [page(r.symbol), r.verdict == null ? null : Number(r.verdict)]));
  const rowsOf = (xs: typeof every) => xs.map((r) => ({ s: r.symbol, was: isBuy(r.verdict), now: isBuy(shownRow({ symbol: r.symbol, day, kind: r.kind, verdict: r.verdict == null ? null : Number(r.verdict) }, days).verdict) }));
  put("Every stock", day, rowsOf(every));
  put("Every stock, $1M a day or more", day, rowsOf(every.filter((r) => r.liquidity === "liquid")));
  const listed = (surface: string, on: string | null, symbols: readonly string[]) => put(surface, on, symbols.map((s) => {
    const code = old.get(page(s)) ?? null;
    return { s, was: isBuy(code), now: code != null && shownCode({ symbol: s, day, code: code as VerdictCode }, days) === 2 };
  }));

  const { readSignalsToday } = await import("../signals/today.server.ts");
  const view = await readSignalsToday(sql).catch(() => null);
  if (view) {
    const drawn = shownToday(view, days);
    const on = String(view.day).slice(0, 10);
    put("Signal card and Today", on, Object.entries(view.all).map(([s, x]) => ({ s, was: isBuy(x[2] ?? (x[0] === "buy" ? 1 : 0)), now: isBuy(drawn.all[s][2]) })));
    put("Today's strongest list", on, view.top.map((x: SignalLite) => ({ s: x.s, was: isBuy(x.v ?? (x.r === "buy" ? 1 : 0)), now: isBuy(drawn.top.find((y) => y.s === x.s)?.v) })));
  }
  if (day) {
    const { readOppInputs } = await import("../screener-opps.server.ts");
    const { inputs } = await readOppInputs(sql, day);
    const kept = new Set(shownBuysOf(inputs, days).map((x) => x.symbol));
    put("Best buys and Opportunities (every BUY they can list)", day, inputs.map((x) => ({ s: x.symbol, was: true, now: kept.has(x.symbol) })));
  }
  const value = await sql<{ symbol: string; day: string; not_buy: number; code: number | null }>`select symbol, day::text as day, not_buy, (row->'signalVerdict'->>'code')::int as code from value_rows`.catch(() => []);
  put("Undervalued", value[0] ? String(value[0].day).slice(0, 10) : null, value.map((r) => ({ s: r.symbol, was: Number(r.not_buy) === 0, now: shownWordOf({ symbol: r.symbol, day: String(r.day).slice(0, 10), card: r.code == null ? null : Number(r.code) }, days).buy })));
  // The lists that only show each stock's shared reading beside their own rows.
  const latest = async (kind: string) => {
    const [r] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${kind} order by slot desc limit 1`.catch(() => []);
    return r ? asJson<Record<string, unknown[][]>>(r.detail) : null;
  };
  listed("Swing setups", day, [...new Set(((await latest("swing-setups-day"))?.rows ?? []).map((r) => String(r[0])))]);
  const { SETUP_KIND, armGroups } = await import("../under10-setup.ts");
  const under = await latest(SETUP_KIND);
  listed("Under $10, the setup's top fifth", day, under ? armGroups(under as never).top.map(String) : []);
  const picks = await sql<{ subject: string }>`select subject from estimates where kind = 'picks-buy' and slot = (select max(slot) from estimates where kind = 'picks-buy')`.catch(() => []);
  listed("Picks, monthly stocks", day, picks.map((r) => r.subject));

  const { REASON_WORDS } = await import("../signals/asset-signal.ts");
  const missed: Record<string, number> = {};
  for (const c of Object.values(d?.missed ?? {})) missed[REASON_WORDS[c]] = (missed[REASON_WORDS[c]] ?? 0) + 1;
  const [{ liveCrowd }, { crowdLine }] = await Promise.all([import("../buys11/crowd.server.ts"), import("../buys11/words.ts")]);
  const crowd: Buys6Check["crowd"] = [];
  for (const x of days) {
    const c = await liveCrowd(sql, x.day, x.names.map((n) => n[0])).catch(() => null);
    crowd.push(c ? { ...c, line: crowdLine(c) } : { day: x.day, names: x.names.length, read: null });
  }
  const on = day && listDay(days, day), names = shownNames(days, day);
  const settled = d ? d.names.length + Object.keys(d.missed).length + Object.keys(d.gone ?? {}).length : 0;
  return {
    oneMiss: day ? await oneMisses(sql, day) : null,
    changeover: { listedOn: on, open: !!d?.open, settled, keptWord: names.filter((x) => x.day !== day).length, answerAt: stored ? d!.at : null, viewDay: view ? String(view.day).slice(0, 10) : null, viewAt: view?.at ?? null },
    crowd, ok: !why, day, stored, why, spyAbove200: d?.up ?? null, laggardList: d?.laggard ?? null, strict: d?.names.length ?? 0, missed, surfaces,
    disagree: [...said.values()].filter((x) => x.size > 1).length, bets: withBets ? await betsPart(sql, now) : { unavailable: "not asked" },
  };
}
