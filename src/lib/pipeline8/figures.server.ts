// pipeline8: the reads behind figures.ts and callmoves.ts, one entry per tab family, run by pipeline7's checkPages
// inside the nightly reconciliation. Store only (kv, price_points, poll_daily, poll_reads, bets, estimates,
// closes_daily): no outside request, nothing written. A row that is not kept yet compares nothing.
import type { Sql } from "../db.ts";
import type { ReconcileKind, Subject } from "../reconcile/reconcile.ts";
import { sampleRows } from "../pipeline7/pages.ts";
import { MOVE_KINDS, movesOf, moveSubject, type Close, type GradedRow, type Move } from "./callmoves.ts";
import { boardFigures, cryptoFigures, futuresFigures, fxFigures, FX_READ_SYMBOLS, macroFigures, noonNewYork, pairOfStored, pollFigures, sportsFigures, weatherFigures, type PollDay, type PollRead } from "./figures.ts";

export type FigureCheck = { tab: string; run: (sql: Sql, ctx: { seed: string; n: number; day: string }) => Promise<Partial<Record<ReconcileKind, Array<Subject | null>>>> };

type Row = { value: any; at: number };
const json = (v: unknown): any => {
  if (typeof v !== "string") return v ?? null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};
/** Kept rows by key: the row's own answer (`data`, or the value itself) and when it was read. */
async function keptRows(sql: Sql, keys: readonly string[]): Promise<Map<string, Row>> {
  const rows = await sql.query<{ key: string; value: unknown; at: unknown }>("select key, value, (extract(epoch from at) * 1000)::float8 as at from kv where key = any($1::text[])", [[...keys]]);
  return new Map(rows.map((r) => {
    const v = json(r.value);
    const read = v?.readAt ?? v?.at;
    const at = typeof read === "number" ? read : Date.parse(String(read ?? ""));
    return [r.key, { value: v && typeof v === "object" && !Array.isArray(v) && "data" in v ? v.data : v, at: Number.isFinite(at) ? at : Number(r.at) }];
  }));
}
const MIN = 60_000;
/** The newest call moves compared each night. */
export const CALL_ROWS = 400;

const BANKS = ["usd", "eur", "gbp", "cad", "aud", "chf", "nok", "sek", "jpy", "nzd"].map((c) => `feed:macro-rate-${c}`);

export const FIGURE_CHECKS: readonly FigureCheck[] = [
  {
    tab: "Weather",
    run: async (sql) => {
      const v = (await keptRows(sql, ["page:weather"])).get("page:weather")?.value;
      return { "tab-weather": weatherFigures(Array.isArray(v) ? v : v?.cities) };
    },
  },
  {
    tab: "Politics",
    run: async (sql, ctx) => {
      const [days, reads] = await Promise.all([
        sql.query<PollDay>(`select day::text as day, poll_type as type, subject, choice, pct::float8 as pct, polls, newest::text as newest, oldest::text as oldest, (extract(epoch from read_at) * 1000)::float8 as "readAt"
          from poll_daily where source = 'votehub' and day > $1::date - 30`, [ctx.seed]),
        sql.query<Omit<PollRead, "answers"> & { answers: unknown }>(`select poll_type as type, subject, pollster, end_date::text as end, answers, (extract(epoch from first_seen) * 1000)::float8 as "firstSeen"
          from poll_reads where source = 'votehub' and end_date > $1::date - 120`, [ctx.seed]),
      ]);
      const polls = pollFigures(days, reads.map((r) => ({ ...r, answers: json(r.answers) ?? [] })));
      const { storedPoliticsFields } = await import("../politics-stored.server.ts");
      const f = await storedPoliticsFields(sql);
      const all = [...f.kalshi.map((x) => ({ x, venue: "kalshi" })), ...f.poly.map((x) => ({ x, venue: "polymarket" }))]
        .flatMap(({ x, venue }) => x.outcomes.map((o) => ({ symbol: `${venue}:${x.id}:${o.name}`, event: `${venue}:${x.id}`, id: x.id, venue, title: x.title, outcome: o.name, p: o.p, at: x.storedAt ?? null })));
      const some = sampleRows(all, ctx.n, ctx.seed);
      const rows = await sql.query<{ venue: string; event_id: string; outcome: string; price: number | null; bid: number | null; ask: number | null }>(
        "select venue, event_id, outcome, price, bid, ask from bets where event_id = any($1::text[]) and (closes_at is null or closes_at > now())", [[...new Set(some.map((s) => s.id))]]);
      const by = new Map<string, { price: unknown; bid: unknown; ask: unknown }>();
      const twice = new Set<string>();
      for (const r of rows) {
        const k = `${r.venue}:${r.event_id}|${r.outcome}`;
        // Two contracts under one name (two strikes, two dates) cannot be told apart from the page's row.
        if (by.has(k)) twice.add(k);
        by.set(k, r);
      }
      for (const k of twice) by.delete(k);
      return { "tab-politics": [...polls, ...boardFigures(some, by)] };
    },
  },
  {
    tab: "Sports",
    run: async (sql) => {
      const [{ FAV_KEY }, { favTally }] = await Promise.all([import("../sports-slate.server.ts"), import("../sports-slate.ts")]);
      const s = (await keptRows(sql, [FAV_KEY])).get(FAV_KEY)?.value;
      if (!s?.rows) return {};
      return { "tab-sports": sportsFigures(favTally(s.rows, [], 0, s.finals ?? {}), s.rows, s.finals ?? {}) };
    },
  },
  {
    tab: "Macro and Economy",
    run: async (sql) => {
      const k = await keptRows(sql, ["feed:macro-tsy-curve", "macro-readings", "feed:census-currentdata", "feed:sweep-bls-extras", "feed:fed-path", "feed:sweep2-umich", "feed:oecd-macro", "macro-extra:claims", "feed:eia-weekly", "market-wide:ofr-fsi", "market-wide:bis-cbpol", ...BANKS]);
      const v = (key: string) => k.get(key)?.value ?? null;
      return { "tab-macro": macroFigures({
        curve: v("feed:macro-tsy-curve"), fred: v("macro-readings")?.rows ?? null, census: v("feed:census-currentdata"), bls: v("feed:sweep-bls-extras"), fedPath: v("feed:fed-path"), umich: v("feed:sweep2-umich"),
        oecd: v("feed:oecd-macro"), claims: v("macro-extra:claims"), eia: v("feed:eia-weekly"), fsi: v("market-wide:ofr-fsi"), bis: v("market-wide:bis-cbpol"), banks: BANKS.map(v),
      }) };
    },
  },
  {
    tab: "Crypto",
    run: async (sql) => {
      const k = await keptRows(sql, ["feed:tftc-etf-flows", "feed:sweep2-llama-stables", "feed:deribit-oi-days", "feed:sweep-paprika", "feed:sweep2-deribit-basis"]);
      const b = k.get("feed:sweep2-deribit-basis");
      const rows = Array.isArray(b?.value) ? b!.value : [];
      const near = rows.length ? await sql.query<{ symbol: string; at: number; price: number }>(
        "select symbol, (extract(epoch from at) * 1000)::float8 as at, price from price_points where symbol = any($1::text[]) and at between to_timestamp($2::float8 / 1000) and to_timestamp($3::float8 / 1000)",
        [rows.map((r: { coin: string }) => `${r.coin}-USD`), b!.at - 15 * MIN, b!.at + 15 * MIN]) : [];
      return { "tab-crypto": cryptoFigures({
        etf: k.get("feed:tftc-etf-flows")?.value, stables: k.get("feed:sweep2-llama-stables")?.value, oi: k.get("feed:deribit-oi-days")?.value, paprika: k.get("feed:sweep-paprika")?.value,
        basis: rows.length ? { at: b!.at, rows } : null, prices: near.map((r) => ({ coin: r.symbol.replace(/-USD$/, ""), at: Number(r.at), price: Number(r.price) })),
      }) };
    },
  },
  {
    tab: "Currencies",
    run: async (sql) => {
      const k = await keptRows(sql, ["feed:sweep-h10", "feed:sweep-treasury-fx"]);
      const h10 = k.get("feed:sweep-h10")?.value;
      const last = h10?.dates?.at?.(-1);
      const noon = typeof last === "string" ? noonNewYork(last) : NaN;
      const pts = Number.isFinite(noon) ? await sql.query<{ symbol: string; at: number; price: number }>(
        "select symbol, (extract(epoch from at) * 1000)::float8 as at, price from price_points where kind = 'fx' and symbol = any($1::text[]) and at between to_timestamp($2::float8 / 1000) and to_timestamp($3::float8 / 1000)",
        [FX_READ_SYMBOLS, noon - 45 * MIN, noon + 45 * MIN]) : [];
      return { "tab-fx": fxFigures({ h10, treasury: k.get("feed:sweep-treasury-fx")?.value, points: pts.map((p) => ({ pair: pairOfStored(p.symbol), at: Number(p.at), price: Number(p.price) })) }) };
    },
  },
  {
    tab: "Futures and Commodities",
    run: async (sql) => {
      const k = await keptRows(sql, ["feed:macro-fin-curve", "feed:commod-curve", "feed:commod-prices", "feed:commod-pink", "feed:macro-cftc-tff"]);
      const v = (key: string) => k.get(key)?.value ?? null;
      return { "tab-futures": futuresFigures({ fin: v("feed:macro-fin-curve"), curves: v("feed:commod-curve"), prices: v("feed:commod-prices"), pink: v("feed:commod-pink"), tff: v("feed:macro-cftc-tff") }) };
    },
  },
  {
    tab: "Calls since they were made",
    run: async (sql, ctx) => {
      // The newest graded rows of each kind; the big day rows are sampled by stock, never read whole twice.
      const rows = await sql.query<GradedRow>(
        `select kind, subject, slot::text as slot, outcome from (
           select kind, subject, slot, outcome, row_number() over (partition by kind order by graded_at desc, slot desc, subject) as i
           from estimates where kind = any($1::text[]) and graded_at > now() - interval '45 days' and outcome is not null) x where i <= 60`, [MOVE_KINDS]);
      const by = new Map<string, Move[]>();
      for (const r of rows) for (const m of movesOf({ ...r, outcome: json(r.outcome) })) by.set(m.kind, [...(by.get(m.kind) ?? []), m]);
      const each = Math.max(ctx.n, Math.floor(CALL_ROWS / Math.max(1, by.size)));
      const some = [...by.values()].flatMap((ms) => sampleRows(ms, each, ctx.seed));
      if (!some.length) return {};
      const got = await sql.query<{ symbol: string; day: string; close: number; f: number }>(
        "select symbol, day::text as day, close, adj_factor as f from closes_daily where symbol = any($1::text[]) and day = any($2::date[])",
        [[...new Set(["SPY", ...some.map((m) => m.symbol)])], [...new Set(some.flatMap((m) => [m.from, m.to]))]]);
      const closes = new Map<string, Map<string, Close>>();
      for (const r of got) {
        if (!closes.has(r.symbol)) closes.set(r.symbol, new Map());
        closes.get(r.symbol)!.set(String(r.day).slice(0, 10), { raw: Number(r.close), adj: Number(r.close) * Number(r.f) });
      }
      return { "call-move": some.map((m) => moveSubject(m, closes)) };
    },
  },
];
