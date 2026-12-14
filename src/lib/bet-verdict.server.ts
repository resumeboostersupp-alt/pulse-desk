// The database side of the bets verdict (bet-verdict.ts holds every rule). Requests: NONE to either exchange or any
// other host. One context per server instance and database, kept five minutes: the record cells (kv bet-value-record,
// worked out at most every six hours by one caller), the outside fair values (kv bet-models-live, written by the bet
// models step), this rule's own graded record (kv bets5-verdict-record, written by its job) and the related register
// entries' verdicts (the test ledger, read in the bundle). A failed read leaves that edge out, never an error.
import type { Sql } from "@/lib/db";
import { RELATED, RELATED_NAMES, VERDICT_ID, type EdgeKind, type FairRef, type RecordIn } from "@/lib/bet-verdict";
import type { RecordCell } from "@/lib/bet-value";

export const VERDICT_CTX_KEPT_MS = 5 * 60_000;
/** kv key of this rule's graded record (written by the bets5-verdicts job). */
export const RECORD_KEY = "bets5-verdict-record";

export type VerdictContext = { at: number; cells: RecordCell[]; refs: Map<string, FairRef>; record: RecordIn };

const FAMILY_STATE: Record<string, string> = { collecting: "collecting, judged 2027-06-30", passed: "passed", "no edge": "no edge", "too few to tell": "too few to tell" };

async function relatedVerdicts(): Promise<RecordIn["related"]> {
  const { verdictFor, LEDGER } = await import("@/lib/test-ledger");
  const ids = [...new Set(Object.values(RELATED).flat())];
  const out: NonNullable<RecordIn["related"]> = {};
  await Promise.all(
    ids.map(async (id) => {
      const v = await verdictFor(id, []).catch(() => null);
      if (v) out[id] = { name: RELATED_NAMES[id] ?? LEDGER[id]?.name ?? id, verdict: v.verdict };
    }),
  );
  return out;
}

/** This rule's own record per edge kind, as its job keeps it in kv; absent before the first grading. */
export async function ownRecord(sql: Sql): Promise<RecordIn["own"]> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [RECORD_KEY]).catch(() => [])) as Array<{ value: unknown }>;
  if (!row) return undefined;
  const v = (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { registerId?: string; cells?: Record<string, { graded?: unknown; mean?: unknown; state?: unknown }> } | null;
  if (!v || v.registerId !== VERDICT_ID || !v.cells) return undefined;
  const out: NonNullable<RecordIn["own"]> = {};
  for (const k of ["cross", "history", "fair"] as EdgeKind[]) {
    const c = v.cells[k];
    if (!c) continue;
    const mean = Number(c.mean);
    out[k] = { graded: Number(c.graded) || 0, mean: c.mean == null || !Number.isFinite(mean) ? null : mean, state: String(c.state ?? "collecting") };
  }
  return out;
}

async function loadContext(sql: Sql, now: number): Promise<VerdictContext> {
  const [cells, live, own, related] = await Promise.all([
    import("@/lib/bet-value.server").then((m) => m.valueRecord(sql)).then((r) => r.cells).catch(() => [] as RecordCell[]),
    import("@/lib/bet-models/reference.server").then((m) => m.liveKept(sql)).catch(() => null),
    ownRecord(sql).catch(() => undefined),
    relatedVerdicts().catch(() => ({})),
  ]);
  const refs = new Map<string, FairRef>();
  const states = new Map((live?.records ?? []).map((r) => [r.family as string, r.state as string]));
  for (const l of live?.refs ?? []) {
    if (!Number.isFinite(l.p) || !Number.isFinite(l.low) || !Number.isFinite(l.high)) continue;
    const state = states.get(l.family);
    refs.set(`${l.venue}|${l.id}`, {
      family: l.family,
      p: l.p,
      low: l.low,
      high: l.high,
      at: l.at ?? null,
      asOf: l.asOf ?? null,
      sources: [...new Set((l.arms ?? []).map((a) => a.source).filter(Boolean))],
      testState: state ? (FAMILY_STATE[state] ?? state) : null,
    });
  }
  return { at: now, cells, refs, record: { own, related } };
}

const kept = new WeakMap<object, { at: number; p: Promise<VerdictContext> }>();
/** The verdict context, read at most once every five minutes per server instance and database. */
export function verdictContext(sql: Sql, now = Date.now()): Promise<VerdictContext> {
  const k = kept.get(sql as object);
  if (k && now - k.at < VERDICT_CTX_KEPT_MS) return k.p;
  const p = loadContext(sql, now);
  kept.set(sql as object, { at: now, p });
  p.catch(() => kept.delete(sql as object));
  return p;
}
