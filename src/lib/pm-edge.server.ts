// The data behind "Do we have an edge?" on the Record page: every prediction-market test's verdict read through the
// ledger, the per-source tallies of the 2 December forward record, and the registered scoring of
// 2026-12-07-pm-source-vs-mid-forward over outside_observations. Read at most once every ten minutes per server.
import type { Sql } from "@/lib/db";
import type { RegisterEntry } from "@/lib/test-ledger";
import { DATA_PAIRS, FORWARD_FROM, FORWARD_ID, PM_TESTS, edgeWord, scoreForward, type DataPair, type EdgeWord, type FamilyScore, type ForwardRow } from "@/lib/pm-edge";

export type EdgeRow = { id: string; name: string | null; question: string; against: string; settles: string; kind: string; /** Whether the test was against the exchange's price (false: two methods compared). */ vsPrice: boolean; registered: string | null; verdict: string; word: EdgeWord; said: string | null; file: string | null };
export type OutsideTally = { source: string; name: string; blocks: number; entries: number; mean: number; t: number; verdict: string; sourceLoss: number | null; priceLoss: number | null; scored: number };
export type PmEdgeView = {
  readAt: string;
  rows: EdgeRow[];
  counts: Record<EdgeWord, number>;
  outside: { since: string | null; needed: number; sources: OutsideTally[] } | null;
  forward: { id: string; from: string; families: FamilyScore[]; rows: number; failed: string | null };
  pairs: DataPair[];
  /** outside3 (register 2026-12-22-outside3-live-record-display): the outside views' forward record per view and kind of question. */
  live?: import("@/lib/outside3/record").LiveRecord | null;
};

const KEEP_MS = 10 * 60_000;
const kept = new WeakMap<object, { at: number; p: Promise<PmEdgeView> }>();

async function registerEntries(): Promise<RegisterEntry[]> {
  const raw = (await import("../../research/register.json?raw")).default as string;
  return ((JSON.parse(raw) as { entries?: RegisterEntry[] }).entries ?? []).filter((e) => typeof e?.id === "string");
}

/** Forward rows for the registered test: chance rows written from FORWARD_FROM, with the settled result if any. */
export const FORWARD_SQL = `select o.venue, o.id, o.source, o.event_id, to_char(o.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at,
    to_char(o.closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes_at, o.chance, o.bid, o.ask, r.yes
  from outside_observations o left join bet_results r on r.venue = o.venue and r.id = o.id
  where o.kind = 'chance' and o.chance is not null and o.at >= $1::timestamptz and o.closes_at is not null
    and o.at >= o.closes_at - interval '36 hours' and o.at <= o.closes_at - interval '12 hours'`;

export type PmEdgeDeps = { /** The register's entries (default: research/register.json, inlined at build time). */ register?: () => Promise<RegisterEntry[]> };

async function read(sql: Sql, now: number, deps: PmEdgeDeps): Promise<PmEdgeView> {
  const { verdictFor } = await import("@/lib/test-ledger");
  const entries = await (deps.register ?? registerEntries)();
  const byId = new Map(entries.map((e) => [e.id, e]));
  const rows: EdgeRow[] = [];
  for (const t of PM_TESTS) {
    if (!byId.has(t.id)) continue;
    const v = await verdictFor(t.id, entries);
    rows.push({ id: t.id, name: v.name, question: t.question, against: t.against, settles: t.settles, kind: t.kind, vsPrice: t.vsPrice !== false, registered: typeof byId.get(t.id)?.registered === "string" ? String(byId.get(t.id)?.registered) : null, verdict: v.verdict, word: edgeWord(v.verdict, t.kind), said: v.said ?? null, file: v.file });
  }
  const counts = Object.fromEntries(["passed", "passed in part", "failed", "too few to tell", "void", "still collecting", "not yet run", "descriptive", "a rule, not a test"].map((w) => [w, rows.filter((r) => r.word === w).length])) as Record<EdgeWord, number>;
  let outside: PmEdgeView["outside"] = null;
  try {
    const { outsideRecord } = await import("@/lib/outside-ledger.server");
    const rec = await outsideRecord(sql);
    outside = { since: rec.since, needed: rec.needed, sources: rec.sources.map((s) => ({ source: s.source, name: s.name, blocks: s.settled.blocks, entries: s.settled.entries, mean: s.settled.mean, t: s.settled.t, verdict: s.verdict, sourceLoss: s.sourceLoss, priceLoss: s.priceLoss, scored: s.scored })) };
  } catch {
    outside = null;
  }
  let families: FamilyScore[] = [];
  let failed: string | null = null;
  let n = 0;
  try {
    const raw = (await sql.query(FORWARD_SQL, [FORWARD_FROM])) as unknown as Array<Record<string, unknown>>;
    n = raw.length;
    const fr: ForwardRow[] = raw.map((r) => ({ venue: String(r.venue), id: String(r.id), source: String(r.source), event_id: String(r.event_id ?? ""), at: String(r.at), closes_at: r.closes_at == null ? null : String(r.closes_at), chance: Number(r.chance), bid: r.bid == null ? null : Number(r.bid), ask: r.ask == null ? null : Number(r.ask), yes: r.yes == null ? null : r.yes === true }));
    families = scoreForward(fr, new Date(now).toISOString().slice(0, 10));
  } catch {
    failed = "The forward rows could not be read just now.";
  }
  const live = await import("@/lib/outside3/record.server").then((m) => m.liveRecordCached(sql, now)).catch(() => null);
  return { readAt: new Date(now).toISOString(), rows, counts, outside, forward: { id: FORWARD_ID, from: FORWARD_FROM, families, rows: n, failed }, pairs: DATA_PAIRS, live };
}

export function pmEdge(sql: Sql, now = Date.now(), deps: PmEdgeDeps = {}): Promise<PmEdgeView> {
  const k = kept.get(sql as object);
  if (k && now - k.at < KEEP_MS) return k.p;
  const p = read(sql, now, deps);
  kept.set(sql as object, { at: now, p });
  p.catch(() => kept.delete(sql as object));
  return p;
}
