// screener4 stage BEST: the Best buys view's reads, its once-a-session report card, the card's grading and each rule's
// record line (rules and the order in screener-best.ts; register 2026-12-21-screener4-best-buys-forward). Store only:
// no outside host. The page reads today's BUY rows, Today's board and two kv rows; the grading and the rule records are
// worked out in the Screener's own grading job (screener-forward.server.ts runScreenerGrade, /api/jobs?screener=grade,
// screener-grade.yml), never in the collector and never on a page load.
import { hitHidden } from "./algo14/no-hit.ts";
import type { Sql } from "./db.ts";
import { lastClosedSession, newYorkNow, sessionCloseMs, sessionsBetween } from "./nyse-calendar.ts";
import { readNextEarnings } from "./next-earnings.server.ts";
import type { NextEarnings } from "./next-earnings.ts";
import {
  BEST_FROM, BEST_HORIZONS, BEST_ID, BEST_JUDGED_AT, BEST_KIND, BEST_KIND_AT, bestIsDue, bestRecordOf, cellOf, gradeBest, judgeBest, passingFor, rankBest, ruleLineText,
  type Best, type BestCard, type BestDetail, type BestHorizon, type BestInput, type BestOutcome, type BestRow, type RuleLine,
} from "./screener-best.ts";
import { readOppInputs, sessionCoverage, writeCountsOf } from "./screener-opps.server.ts";
import { oppCost } from "./screener-opps.ts";
import { decidedShare, type LabelMap } from "./sig2/pack-splits.ts";
import { readUnlabelledLast } from "./sig2/unlabelled.server.ts";
import { boardFiringSession } from "./sig3/asof.ts";
import type { UnlabelledLast } from "./sig2/unlabelled.ts";
import { neweyWestT, sessionAfter } from "./signals/forward.ts";

export const BEST_CARD_KEY = "screener4-best-card";
export const BEST_RULES_KEY = "screener4-best-rules";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const page = (x: string) => x.replace(/\./g, "-");

/**
 * symbol -> the passing rules (register ids) that picked it, each with the session it was read for: tested board rules
 * and active learned rules. sig2: the session lets a firing count only for a BUY of that session (firingSession).
 */
export async function passingRules(sql: Sql): Promise<{ by: Map<string, Array<{ id: string; day: string | null }>>; names: Map<string, { name: string; line: string }>; boardAt: string | null }> {
  const by = new Map<string, Array<{ id: string; day: string | null }>>();
  const names = new Map<string, { name: string; line: string }>();
  const add = (s: string, id: string, day: string | null) => by.set(page(s), [...(by.get(page(s)) ?? []), { id, day }]);
  const [{ readBoardLite }, { BOARD_MARKET_RULES, boardRuleRecord }, { recordPasses, recordLine }] = await Promise.all([
    import("./signals/strip.server.ts"), import("./signals/records.ts"), import("./signals/asset-signal.ts"),
  ]);
  const board = await readBoardLite(sql).catch(() => null);
  for (const sig of board?.signals ?? []) {
    if (!BOARD_MARKET_RULES.includes(sig.id)) continue;
    const r = boardRuleRecord(sig.id);
    if (!r || !recordPasses(r.record)) continue;
    names.set(r.record.registerId, { name: r.name, line: recordLine(r.record) });
    // sig3 (register 2026-12-23-sig3-tier-a-board-sessions): the options list counts from the session after its OCC day.
    const day = boardFiringSession(sig.id, sig.asOf, (ms) => lastClosedSession(ms, 15));
    for (const f of sig.firings ?? []) add(String(f.symbol), r.record.registerId, day);
  }
  const learned = await (await import("./signals/tested-rules.server.ts")).testedRulesFiring(sql).catch(() => new Map());
  for (const [s, rules] of learned as Map<string, Array<{ name: string; record: import("./signals/asset-signal.ts").RuleRecord; day?: string }>>) {
    for (const f of rules) {
      if (!recordPasses(f.record)) continue;
      names.set(f.record.registerId, { name: f.name, line: recordLine(f.record) });
      add(s, f.record.registerId, f.day ?? null);
    }
  }
  return { by, names, boardAt: board?.at ?? null };
}

export async function readBestInputs(sql: Sql, last: string, also: readonly string[] = []): Promise<{ inputs: BestInput[]; names: Map<string, { name: string; line: string }>; valueAsOf: string | null; laggardAsOf: string | null; boardAt: string | null }> {
  const [got, pass] = await Promise.all([readOppInputs(sql, last, also), passingRules(sql)]);
  // A board rule names a $1B+ scan stock on the board's own session; it counts only for a BUY on that session's close
  // (sig2, register 2026-12-23-sig2-best-tier-a-session: checked, not assumed).
  return {
    inputs: got.inputs.map((x) => ({ ...x, passing: x.inScan ? passingFor(pass.by.get(x.symbol) ?? [], x.day) : [] })),
    names: pass.names, valueAsOf: got.valueAsOf, laggardAsOf: got.laggardAsOf, boardAt: pass.boardAt,
  };
}

export type BestPage = {
  last: string; total: number; tradable: number; byTier: Record<"a" | "b" | "c", number>;
  rows: Best[]; hard: Best[];
  rules: RuleLine[]; rulesAt: string | null; passingNames: Record<string, { name: string; line: string }>;
  card: BestCard | null; valueAsOf: string | null; laggardAsOf: string | null;
  /** The combined best-buy formula's latest written session (2026-12-20-learn5-best-buy-formula): tested forward, not yet proven. */
  formula: { day: string; top: string[]; pool: number } | null;
  /** tabs22: each shown row's stored next earnings date (next-earnings.ts); null when the read failed, absent for a company never read. */
  earnings: Record<string, NextEarnings> | null;
  /** The New York day the dates were judged against. */
  today: string;
  /** sig7: [left-out class, the class kept] for companies with more than one class among the BUYs. */
  oneClass?: Array<[string, string]>;
  /** sig13: blank-check listings in the trust band, not read and left out (sorted symbols). */
  trustBand?: string[];
  /** buys6: what the list rests on, and its words when it is empty. */
  strictNote?: string; empty?: string;
  /** buys11: how many separate stocks the BUYs have moved like; null with fewer than five readable ones. */
  crowd?: string | null;
};

/** The page's names in its order, and nothing of how any list did (proof1 keeps the list from here). */
export async function shownBest(sql: Sql, now: number = Date.now()) {
  // buys6: the page lists the shown BUYs (the stricter rule); the record below keeps its own registered input. buys9:
  // until the newest close is checked the list stands on the last finished session, each word with its own date.
  const [{ readStrictDays }, { shownBuysOf }, { listDay, shownNames }] = await Promise.all([import("./buys6/shown.server.ts"), import("./buys6/shown-views.ts"), import("./buys6/shown.ts")]);
  const strict = await readStrictDays(sql), last = listDay(strict, lastClosedSession(now, 15));
  const got = await readBestInputs(sql, last, shownNames(strict, last).map((x) => x.symbol));
  // sig13 (2026-12-25-sig13-blank-check-trust-band): trust-band blank-check listings are not read.
  const trust = (await import("./sig13/trust-band.ts")).leaveOutTrustBand(shownBuysOf(got.inputs, strict));
  // sig7 (2026-12-24-sig7-one-class-per-company): one share class per company, the most liquid kept.
  const one = await (await import("./sig7/one-class.server.ts")).oneClassOf(sql, trust.kept);
  const ranked = rankBest(one.kept);
  return { strict, last, got, trust, one, ranked };
}

/** The page: the first 100 tradable names and the first 40 that are not, in the order. */
export async function bestPage(sql: Sql, now: number = Date.now()): Promise<BestPage> {
  const [{ strict, last, got, trust, one, ranked }, { emptyLine, shownNames, strictNote }, { liveCrowd }, { buyNote, crowdLine }] = await Promise.all([shownBest(sql, now), import("./buys6/shown.ts"), import("./buys11/crowd.server.ts"), import("./buys11/words.ts")]);
  const byTier = { a: 0, b: 0, c: 0 };
  for (const b of ranked) byTier[b.tier]++;
  const kv = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[BEST_CARD_KEY, BEST_RULES_KEY]}::text[])`.catch(() => []);
  const of = <T,>(k: string) => {
    const r = kv.find((x) => x.key === k);
    return r ? asJson<T>(r.value) : null;
  };
  const rules = of<{ at: string; rules: RuleLine[] }>(BEST_RULES_KEY);
  const [fx] = await sql<{ detail: unknown }>`select detail from estimates where kind = 'learn5-formula-day' and subject = 'stocks' order by slot desc limit 1`.catch(() => []);
  const fd = fx ? asJson<{ day: string; top: Array<[string, ...unknown[]]>; pool: unknown[] }>(fx.detail) : null;
  const rows = ranked.filter((b) => b.tradable).slice(0, 100);
  const hard = ranked.filter((b) => !b.tradable).slice(0, 40);
  const today = newYorkNow(now).day;
  const buys = shownNames(strict, last).filter((x) => x.day === last);
  const crowd = crowdLine(await liveCrowd(sql, last, buys.map((x) => x.symbol)).catch(() => null));
  const earnings = await readNextEarnings(sql, [...rows, ...hard].map((b) => b.symbol), today).catch(() => null);
  return {
    last, total: ranked.length, tradable: ranked.filter((b) => b.tradable).length, byTier,
    rows, hard, earnings, today,
    rules: rules?.rules ?? [], rulesAt: rules?.at ?? null, passingNames: Object.fromEntries(got.names),
    card: of<BestCard>(BEST_CARD_KEY), valueAsOf: got.valueAsOf, laggardAsOf: got.laggardAsOf,
    formula: fd?.top?.length ? { day: fd.day, top: fd.top.map((r) => String(r[0])), pool: fd.pool?.length ?? 0 } : null,
    oneClass: one.dropped,
    trustBand: trust.left,
    strictNote: (buys.length ? buyNote : strictNote)(strict, last), empty: emptyLine(strict, last), crowd,
  };
}

/** The Record tab's card: one kv read. */
export async function readBestCard(sql: Sql): Promise<BestCard | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${BEST_CARD_KEY}`.catch(() => []);
  return r ? asJson<BestCard>(r.value) : null;
}

/** Once per session, the same settle rule as the other Screener records: the day's top 10 and the placebo pool. */
export async function writeBest(sql: Sql, last: string, now: number): Promise<string> {
  if (last < BEST_FROM) return "";
  const { FORWARD_SETTLE_MS } = await import("./screener-every.server.ts");
  const close = sessionCloseMs(last);
  if (close == null || now - close < FORWARD_SETTLE_MS) return "";
  const [had] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${BEST_KIND} and subject = 'stocks' and slot = ${last}`;
  if (Number(had?.n ?? 0)) return "";
  const { unread, coverage } = await sessionCoverage(sql, last);
  if (unread) return `; best buys report card waits: ${unread}`;
  const got = await readBestInputs(sql, last);
  const onDay = got.inputs.filter((x) => x.day === last);
  // sig13 (2026-12-25-sig13-blank-check-trust-band): from the first session written with it, trust-band blank-check
  // listings are left out before one class per company, so they are in neither the ranked list, the top 10 nor the pool.
  const trust = (await import("./sig13/trust-band.ts")).leaveOutTrustBand(onDay);
  // sig7 (2026-12-24-sig7-one-class-per-company): from the first session written with it, one class per company.
  const one = await (await import("./sig7/one-class.server.ts")).oneClassOf(sql, trust.kept);
  const ranked = rankBest(one.kept);
  const d: BestDetail & { oneClass: typeof one.dropped; trustBand: string[]; writeCounts?: import("./e2e6/write-counts.ts").WriteCounts } = Object.assign(bestRecordOf(last, ranked), { oneClass: one.dropped, trustBand: trust.left });
  // e2e6 (2026-12-25-e2e6-record-write-counts, descriptive): what was read and what was left out, kept with the card.
  const { OUTSIDE_RECORD_NOTE } = await import("./screener-scan.ts");
  const outside = one.kept.filter((x) => (x.reason ?? "").includes(OUTSIDE_RECORD_NOTE)).map((x) => x.symbol);
  const writeCounts = await writeCountsOf(sql, { at: now, buysRead: got.inputs.length, otherSession: got.inputs.length - onDay.length, outside, trustBand: trust.left.length, oneClass: one.dropped.length, kept: ranked.length, coverage, notTradable: ranked.filter((b) => !b.tradable).length, pool: d.pool.length });
  d.writeCounts = writeCounts;
  // signals1 amendment (2026-12-21-signals1-empty-session-not-recorded): no tradable BUY read for the session means the
  // day's rows were not read, not a day without buys; nothing is written and the next grading run tries again.
  if (!d.pool.length) return "; best buys report card waits: no tradable BUY read for the session yet";
  const due = new Date(Date.parse(`${last}T21:00:00Z`) + 100 * 86_400_000).toISOString();
  const ins = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${BEST_KIND}, 'stocks', ${last}, ${due}::timestamptz, ${d.top.length}::float8, ${JSON.stringify({ ...d, valueAsOf: got.valueAsOf, laggardAsOf: got.laggardAsOf })}::jsonb)
    on conflict (kind, subject, slot) do nothing returning id`;
  return ins.length ? `; best buys report card written (${d.top.length} names, pool ${d.pool.length})` : "";
}

type Deps = {
  stored: string | null; until: number; today: string;
  closesFor: (symbols: readonly string[], a: string, b: string) => Promise<Map<string, [number | null, number | null]>>;
  spyFor: (days: readonly string[]) => Promise<Map<string, number>>;
  /** sig2: the last-close read of unlabelled names (tests inject it); default: the store. */
  lastFor?: (names: ReadonlyArray<readonly [string, number]>, day: string, h: string) => Promise<UnlabelledLast[]>;
};

/**
 * Grades every recorded session at 5, 20 and 60 sessions once each horizon's close is stored (each outcome written once,
 * as its own row: kinds screener4-best-5/20/60, on conflict nothing), then keeps the card (kv screener4-best-card)
 * with the 20-session judgement written once when due.
 */
export async function gradeBestRecords(sql: Sql, o: Deps): Promise<{ graded: number; waiting: number }> {
  const days = await sql<{ id: number; slot: string; graded: boolean }>`select id, slot::text as slot, graded_at is not null as graded from estimates where kind = ${BEST_KIND} and subject = 'stocks' order by slot`;
  const have = new Map<BestHorizon, Set<string>>();
  for (const h of BEST_HORIZONS) have.set(h, new Set((await sql<{ slot: string }>`select slot::text as slot from estimates where kind = ${BEST_KIND_AT[h]} and subject = 'stocks'`).map((r) => String(r.slot).slice(0, 10))));
  let graded = 0;
  let waiting = 0;
  for (const row of days) {
    if (row.graded) continue;
    const day = String(row.slot).slice(0, 10);
    let detail: BestDetail | null = null;
    for (const h of BEST_HORIZONS) {
      if (have.get(h)!.has(day)) continue;
      const hd = sessionAfter(day, h);
      if (!o.stored || hd > o.stored || Date.now() > o.until) {
        waiting++;
        continue;
      }
      if (!detail) {
        const [d] = await sql<{ detail: unknown }>`select detail from estimates where id = ${row.id}`;
        detail = d ? asJson<BestDetail>(d.detail) : null;
      }
      if (!detail?.top) break;
      const syms = [...new Set([...detail.top.map((r) => r[0]), ...detail.pool.map((r) => r[0])])];
      const closes = await o.closesFor(syms, day, hd);
      // sig1 (register 2026-12-23-sig1-insider-evidence-known-by-close): wait for 95% of the names, as Opportunities does.
      // sig2 (2026-12-23-sig2-pack-label-splits): a name left out only by a split counts as decided.
      const split = ((closes as LabelMap).split ?? []).filter((s) => detail!.top.some((r) => r[0] === s));
      if (detail.top.length && decidedShare(detail.top.map((r) => r[0]), closes, split) < 0.95 && sessionsBetween(hd, o.stored) < 3) {
        waiting++;
        continue;
      }
      const spy = await o.spyFor([day, hd]);
      const out = gradeBest(detail, h, hd, closes, [spy.get(day) ?? null, spy.get(hd) ?? null]);
      if (!out) {
        waiting++;
        continue;
      }
      if (split.length) out.splitUnlabelled = split;
      // sig2 (descriptive, 2026-12-23-sig2-unlabelled-last-close-read): the top's other unlabelled names.
      const sp = new Set(split);
      const unl = detail.top.filter((r) => !sp.has(r[0]) && !((closes.get(r[0])?.[0] ?? 0) > 0 && (closes.get(r[0])?.[1] ?? 0) > 0)).map((r) => [r[0], r[3]] as const);
      if (unl.length) out.unlabelledLast = await (o.lastFor ?? ((n, a, b) => readUnlabelledLast(sql, n, a, b, oppCost)))(unl, day, hd).catch(() => []);
      await sql`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, outcome, detail)
        values (${BEST_KIND_AT[h]}, 'stocks', ${day}, now(), now(), ${out.top.mean}, ${JSON.stringify(out)}::jsonb, ${JSON.stringify({ registerId: BEST_ID, day, horizon: h })}::jsonb)
        on conflict (kind, subject, slot) do nothing`;
      have.get(h)!.add(day);
      graded++;
    }
    // The day's row closes once its last horizon is written.
    if (BEST_HORIZONS.every((h) => have.get(h)!.has(day))) await sql`update estimates set graded_at = now() where id = ${row.id} and graded_at is null`;
  }
  const cells = {} as BestCard["cells"];
  for (const h of BEST_HORIZONS) {
    const outs = (await sql<{ outcome: unknown }>`select outcome - 'names' as outcome from estimates where kind = ${BEST_KIND_AT[h]} and subject = 'stocks' and outcome is not null order by slot`).map((r) => asJson<BestOutcome>(r.outcome));
    cells[h] = cellOf(outs, neweyWestT);
  }
  // sig4 (descriptive, 2026-12-24-sig3-own-cost-reread): each horizon at the site's own cost line, from each session's top closes.
  const { ownCostCell } = await import("./sig4/own-cost-card.ts");
  const topCloses = new Map((await sql<{ slot: string; top: unknown }>`select slot::text as slot, detail->'top' as top from estimates where kind = ${BEST_KIND} and subject = 'stocks'`).map((r) => [String(r.slot).slice(0, 10), new Map((asJson<BestRow[] | null>(r.top) ?? []).map((t) => [String(t[0]), Number(t[3])]))]));
  const ownCost: NonNullable<BestCard["ownCost"]> = {};
  for (const h of BEST_HORIZONS) {
    const outs = await sql<{ slot: string; names: unknown }>`select slot::text as slot, outcome->'names' as names from estimates where kind = ${BEST_KIND_AT[h]} and subject = 'stocks' and outcome is not null order by slot`;
    ownCost[h] = ownCostCell(outs.map((r) => ({ names: asJson<Array<[string, number]> | null>(r.names) ?? [], closes: topCloses.get(String(r.slot).slice(0, 10)) ?? new Map() })));
  }
  const [prev] = await sql<{ value: unknown }>`select value from kv where key = ${BEST_CARD_KEY}`;
  const before = prev ? asJson<BestCard>(prev.value) : null;
  // Judged once: a verdict, once written, is kept as it was.
  const verdict = before?.verdict ?? (bestIsDue(o.today, cells[BEST_JUDGED_AT].sessions) ? judgeBest(cells[BEST_JUDGED_AT], o.today) : null);
  const card: BestCard = { registerId: BEST_ID, written: days.length, firstDay: days[0] ? String(days[0].slot).slice(0, 10) : null, cells, ownCost, verdict };
  await sql`insert into kv (key, value, at) values (${BEST_CARD_KEY}, ${JSON.stringify(card)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { graded, waiting };
}

/**
 * Each registered record a BUY row can rest on, in one line (kv screener4-best-rules): the indicator rule on the $1B+
 * scan (signals1-day, BUY arm), on every other listing (screener2-wide-day, BUY on a name trading $1M a day or more),
 * and the agreement test (screener3-opps-record). Read from the stored outcomes only; nothing is re-graded here.
 */
export async function writeRuleLines(sql: Sql, now: Date): Promise<RuleLine[]> {
  const lines: RuleLine[] = [];
  const arm = async (kind: string, armKey: string, liquidOnly = false) => {
    const [a] = await sql<{ sessions: number; names: number; hits: number; mean: number | null }>`
      select count(*) filter (where (outcome->'arms'->${armKey}->>'n')::int > 0)::int as sessions,
        coalesce(sum((outcome->'arms'->${armKey}->>'n')::int), 0)::int as names,
        (select count(*)::int from estimates e2, jsonb_array_elements(e2.outcome->'names') n where e2.kind = ${kind} and e2.subject = 'stocks' and e2.outcome is not null and n->>1 = ${armKey} and (n->>2)::float8 > 0) as hits,
        avg((outcome->'arms'->${armKey}->>'mean')::float8) filter (where (outcome->'arms'->${armKey}->>'n')::int > 0) as mean
      from estimates where kind = ${kind} and subject = 'stocks' and outcome is not null`;
    // signals1: the base rate beside the hit rate, from every graded name of the same record (all readings). ratings2: an
    // arm that holds liquid names only is compared with the liquid names (the recorded row's 6th column), not thin ones.
    const [all] = await sql<{ n: number; hits: number }>`
      select count(*)::int as n, count(*) filter (where (n->>2)::float8 > 0)::int as hits
      from estimates e2, jsonb_array_elements(e2.outcome->'names') n where e2.kind = ${kind} and e2.subject = 'stocks' and e2.outcome is not null
        and (not ${liquidOnly}::boolean or n->>0 in (select d->>0 from jsonb_array_elements(e2.detail->'rows') d where d->>5 = 'liquid'))`;
    return {
      graded: Number(a?.sessions ?? 0), names: Number(a?.names ?? 0), hitRate: Number(a?.names ?? 0) ? Number(a.hits) / Number(a.names) : null, mean: a?.mean == null ? null : Number(a.mean),
      baseRate: Number(all?.n ?? 0) ? Number(all.hits) / Number(all.n) : null,
      ...(liquidOnly ? { baseOf: "every name of $1M+ a day it read" } : {}),
    };
  };
  const verdictOf = async (key: string) => {
    const [v] = await sql<{ verdict: string | null }>`select value->>'verdict' as verdict from kv where key = ${key}`.catch(() => []);
    return v?.verdict ?? "running";
  };
  // algo14: a record whose entry says "never a hit rate" while it is open keeps none in the stored line either.
  const push = (r: Omit<RuleLine, "line">) => {
    const x = hitHidden(r.registerId, r.status) ? { ...r, hitRate: null, baseRate: null } : r;
    lines.push({ ...x, line: ruleLineText(x) });
  };
  const s1 = await arm("signals1-day", "buy");
  push({ registerId: "2026-12-14-signals1-indicator-rule-forward", label: "Indicator rule, $1B+ scan stocks", status: await verdictOf("signals1-forward-verdict"), ...s1, horizon: "20 sessions" });
  const s2 = await arm("screener2-wide-day", "buyLiquid", true);
  push({ registerId: "2026-12-20-screener2-wide-indicator-forward", label: "Indicator rule, every other listing ($1M a day or more)", status: await verdictOf("screener2-wide-verdict"), ...s2, horizon: "20 sessions" });
  const [op] = await sql<{ value: unknown }>`select value from kv where key = 'screener3-opps-record'`.catch(() => []);
  const os = op ? asJson<{ graded?: number; summary?: { verdict: string | null; agree: number | null; agreeNames: number; sessions: number } | null }>(op.value) : null;
  push({
    registerId: "2026-12-20-screener3-opportunities-forward", label: "Two or more readings agreeing", status: os?.summary?.verdict ?? "running",
    graded: Number(os?.graded ?? 0), names: os?.summary?.agreeNames ?? null, hitRate: null, mean: os?.summary?.agree ?? null, horizon: "20 sessions",
  });
  await sql`insert into kv (key, value, at) values (${BEST_RULES_KEY}, ${JSON.stringify({ at: now.toISOString(), rules: lines })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return lines;
}
