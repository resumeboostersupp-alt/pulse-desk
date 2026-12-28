// e2e9: read-only checks, through GET /api/collect?only=audit1&family=e2e9&step=<step> (cron secret; run by a person
// inside the database window). Store reads only, nothing written, no outside request.
//   step=kept-joins[&since=YYYY-MM-DD]  the kept futures roll log (kv commod-roll-log:v1) and, on both commodity direction
//                                      records since `since` (default 2026-12-26), the rows with kept rolls laid (kj),
//                                      and those whose event differs without them (s against s0): the expected answers of
//                                      2026-12-26-e2e9-futures-tab-kept-rolls-direction and -roll-clean
//   step=div-disagree                  the payments over 25% of their month's close that Marketstack lists at another
//                                      amount on today's share basis, and how many sit inside a shown 5- or 10-year
//                                      total return, with the move Marketstack's amount would make (size only)
//   step=coin-basis                    Kraken coins' 24-hour change on the board's kv copy worked again from the kept
//                                      half-hourly samples (kv coin-day-samples:v1)
import type { Sql } from "../db.ts";
import { checkCoinBasis, type BoardRow } from "./coin-basis.ts";
import { sizeOne, summarise, type DivEvent, type MonthBar, type ShownRow } from "./div-disagree.ts";

const asJson = <T,>(v: unknown): T | null => {
  if (v == null) return null;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function kv<T>(sql: Sql, key: string): Promise<{ value: T | null; at: string | null }> {
  const [r] = await sql<{ value: unknown; at: string | null }>`select value, at::text as at from kv where key = ${key}`;
  return { value: r ? asJson<T>(r.value) : null, at: r?.at ?? null };
}

type RecRow = { id: string; s?: number; s0?: number; kj?: number; call?: number; roll?: boolean | null };

export async function keptJoinsCheck(sql: Sql, since: string): Promise<unknown> {
  if (!DAY.test(since)) return { ok: false, error: "since must be YYYY-MM-DD" };
  const [{ COMMOD_ROLL_LOG_KEY }, { KIND }, { ROLL_KIND }] = await Promise.all([import("../e2e6/roll-log.ts"), import("../explosive-direction-forward.server.ts"), import("../roll-clean-direction.server.ts")]);
  const log = await kv<Record<string, Array<{ day: string; gap: number }>>>(sql, COMMOD_ROLL_LOG_KEY);
  const recs = await sql<{ kind: string; slot: string; rows: unknown }>`select kind, slot::text as slot, detail->'rows' as rows from estimates where kind = any(${[KIND, ROLL_KIND]}::text[]) and slot >= ${since} order by slot`;
  const by = (kind: string) => {
    const days = recs.filter((r) => r.kind === kind);
    const rows = days.flatMap((d) => (asJson<RecRow[]>(d.rows) ?? []).map((r) => ({ ...r, slot: d.slot })));
    const withKj = rows.filter((r) => typeof r.kj === "number" && r.kj > 0);
    const changed = withKj.filter((r) => r.s0 !== undefined && r.s0 !== r.s);
    return {
      days: days.length, rows: rows.length, withKj: withKj.length, eventChanged: changed.length,
      callsWithKj: withKj.filter((r) => r.call).length,
      // Expected answer (1): s differs from s0 only on rows with kj, so a row without kj never carries s0.
      s0WithoutKj: rows.filter((r) => r.s0 !== undefined && !(typeof r.kj === "number" && r.kj > 0)).length,
      changedExamples: changed.slice(0, 20).map((r) => ({ day: r.slot, id: r.id, s: r.s, s0: r.s0, kj: r.kj, call: r.call })),
    };
  };
  const joins = Object.entries(log.value ?? {}).map(([symbol, list]) => ({ symbol, joins: (Array.isArray(list) ? list : []).map((j) => ({ day: j.day, gap: j.gap })) }));
  const direction = by(KIND);
  const rollClean = by(ROLL_KIND);
  // 2026-12-26-e2e9-roll-clean-roll-day-raw-step expected answer (2): each kept roll since `since` on a listed market has a
  // roll-clean row on the same session marked roll true.
  const { commodityItems } = await import("../explosive-direction-forward.server.ts");
  const idOf = new Map(commodityItems().map((i) => [i.feed, i.id]));
  const rcRows = new Map(recs.filter((r) => r.kind === ROLL_KIND).flatMap((d) => (asJson<RecRow[]>(d.rows) ?? []).map((r) => [`${d.slot}|${r.id}`, r] as const)));
  const kept = joins.flatMap((j) => j.joins.filter((x) => x.day >= since && idOf.has(j.symbol)).map((x) => ({ symbol: j.symbol, id: idOf.get(j.symbol)!, day: x.day })));
  const matched = kept.map((k) => ({ ...k, row: rcRows.get(`${k.day}|${k.id}`) ?? null }));
  const rollDays = {
    keptJoins: kept.length,
    rowFound: matched.filter((m) => m.row).length,
    markedRoll: matched.filter((m) => m.row?.roll === true).length,
    notMarked: matched.filter((m) => m.row && m.row.roll !== true).map((m) => ({ day: m.day, id: m.id, roll: m.row!.roll ?? null })),
  };
  return {
    since,
    rollLog: { at: log.at, symbols: joins.length, joins: joins.reduce((a, j) => a + j.joins.length, 0), bySymbol: joins },
    direction,
    rollClean,
    rollDays,
    lines: [
      log.value ? `kept roll log: ${joins.reduce((a, j) => a + j.joins.length, 0)} joins on ${joins.length} markets (written ${log.at})` : "kept roll log: no row yet (no roll found at the newest bar inside the database window since e2e6's deploy)",
      `direction record since ${since}: ${direction.rows} rows on ${direction.days} days, ${direction.withKj} with kept rolls, ${direction.eventChanged} whose event differs without them`,
      `roll-clean record since ${since}: ${rollClean.rows} rows on ${rollClean.days} days, ${rollClean.withKj} with kept rolls, ${rollClean.eventChanged} whose event differs without them`,
      `kept rolls on listed markets since ${since}: ${rollDays.keptJoins}, of them ${rollDays.rowFound} with a roll-clean row that session, ${rollDays.markedRoll} marked a roll day`,
    ],
  };
}

export async function divDisagreeCheck(sql: Sql, now: number = Date.now()): Promise<unknown> {
  const { CHECKS } = await import("../audit1/checks.ts");
  const k = CHECKS.find((c) => c.id === "div-event-yield");
  if (!k) return { ok: false, error: "the dividend check is missing" };
  const apart = await sql.query<{ symbol: string; day: string; amount: number; ms_amount: number; later_splits: number | null }>(
    `select symbol, day, amount, ms_amount, later_splits from (${k.bad}) b where cause = 'Marketstack lists another amount'`,
  );
  const view = await kv<{ rows?: ShownRow[] }>(sql, "dividends-view");
  const rows = new Map((view.value?.rows ?? []).map((r) => [r.s, r]));
  const syms = [...new Set(apart.map((a) => a.symbol))];
  const profiles = syms.length ? await sql.query<{ symbol: string; months: unknown; events: unknown }>("select symbol, months, events from dividend_profiles where ok and symbol = any($1::text[])", [syms]) : [];
  const prof = new Map(profiles.map((p) => [p.symbol, { months: asJson<MonthBar[]>(p.months) ?? [], events: asJson<DivEvent[]>(p.events) ?? [] }]));
  const today = new Date(now).toISOString().slice(0, 10);
  const sized = apart.map((a) => {
    const p = prof.get(a.symbol) ?? { months: [], events: [] };
    const basis = Number(a.later_splits) > 0 ? Number(a.later_splits) : 1;
    return sizeOne({ symbol: a.symbol, day: a.day, amount: Number(a.amount), msToday: Number(a.ms_amount) / basis }, rows.get(a.symbol), p.months, p.events, today);
  });
  const sum = summarise(sized);
  return { at: new Date(now).toISOString(), viewAt: view.at, ...sum, list: sized.map((s) => ({ symbol: s.symbol, day: s.day, amount: s.amount, msToday: Math.round(s.msToday * 1e6) / 1e6, windows: s.windows })) };
}

export async function coinBasisCheck(sql: Sql): Promise<unknown> {
  const [{ COIN_SAMPLES_KEY }] = await Promise.all([import("../e2e3/coin-day-base.server.ts")]);
  const samples = await kv<{ at?: number; rows?: Record<string, Array<[number, number]>> }>(sql, COIN_SAMPLES_KEY);
  const copies = await Promise.all(["board-quotes:v1:crypto", "board-quotes:v1:all"].map((key) => kv<{ at?: number; rows?: BoardRow[] }>(sql, key).then((r) => ({ key, ...r }))));
  const usable = copies.filter((c) => typeof c.value?.at === "number" && (c.value?.rows ?? []).some((r) => r.venue === "kraken")).sort((a, b) => (b.value!.at as number) - (a.value!.at as number));
  const pick = usable[0];
  const out = checkCoinBasis(pick ? { at: pick.value!.at as number, rows: pick.value!.rows ?? [] } : null, samples.value?.rows ?? null);
  return {
    boardKey: pick?.key ?? null,
    samplesAt: typeof samples.value?.at === "number" ? new Date(samples.value.at).toISOString() : null,
    ...out,
    line: pick ? `${out.coins} Kraken coins on the board copy read ${out.at}: ${out.rolling} over 24 hours, ${out.utcDay} since 00:00 UTC; ${out.agree} agree with the kept samples` : "no board copy holds a Kraken coin",
  };
}

/**
 * e2e13: which build made each stored answer (page:* and the Patterns reading): after a deploy each key should carry the
 * new build after its next refresh. The stamp and time only, never the answer.
 */
export async function keptBuildsCheck(sql: Sql): Promise<unknown> {
  const { BUILD_ID } = await import("../build-id.ts");
  const rows = await sql.query<{ key: string; build: string | null; at: string | null }>("select key, value->>'build' as build, value->>'at' as at from kv where key like 'page:%' or key = 'setups' order by key", []);
  const list = rows.map((r) => ({ key: r.key, build: r.build?.slice(0, 8) ?? null, thisBuild: r.build === BUILD_ID, at: r.at && Number.isFinite(Number(r.at)) ? new Date(Number(r.at)).toISOString() : null }));
  return { build: BUILD_ID.slice(0, 8), copies: list.length, thisBuild: list.filter((r) => r.thisBuild).length, otherBuild: list.filter((r) => !r.thisBuild && r.build).length, unstamped: list.filter((r) => !r.build).length, list };
}

export async function runE2e9(sql: Sql, params: URLSearchParams): Promise<unknown> {
  const step = params.get("step") ?? "";
  if (step === "kept-joins") return keptJoinsCheck(sql, params.get("since") ?? "2026-12-26");
  if (step === "div-disagree") return divDisagreeCheck(sql);
  if (step === "coin-basis") return coinBasisCheck(sql);
  if (step === "kept-builds") return keptBuildsCheck(sql);
  return { ok: false, error: "step must be one of kept-joins, div-disagree, coin-basis, kept-builds" };
}
