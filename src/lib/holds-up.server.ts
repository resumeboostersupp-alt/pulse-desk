// "What holds up": the reads (rules in holds-up.ts). The test ledger's verdicts for the listed claims, the retirement
// rule's signals and the survivor's same-volatility test (read from the shipped results files, kept in memory for the
// life of the function instance), and the Track record's own scorecard (callScorecardCached: its leaderboard, record
// rows and the exchanges' price record, already cached for 10 minutes). No new query; no outside host.
import { HOLDS_UP, holdsUpView, keptRecord, retiredSignals, type BoardLite, type CalibLite, type HoldsUpView, type KindLite, type LedgerRead } from "./holds-up.ts";
import type { RegisterEntry } from "./test-ledger.ts";
import type { CallScorecard } from "./call-scorecard.server.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** The Under $10 arms' same-volatility test (models7), read for the direction line. */
export const SURVIVOR_CHECK_ID = "2026-12-14-m7-cheap-arms-vol-matched";

let reads: Map<string, LedgerRead> | null = null;

async function register(): Promise<RegisterEntry[]> {
  const raw = (await import("../../research/register.json?raw")).default as string;
  return ((JSON.parse(raw) as { entries?: RegisterEntry[] }).entries ?? []).filter((e) => typeof e?.id === "string");
}

/** Ledger verdicts for these ids, memoised (the results files are shipped with the build, so they cannot change). */
export async function ledgerReads(ids: readonly string[]): Promise<Map<string, LedgerRead>> {
  if (!reads) reads = new Map();
  const missing = [...new Set(ids)].filter((id) => !reads!.has(id));
  if (missing.length) {
    const [{ verdictFor }, entries] = await Promise.all([import("./test-ledger.ts"), register()]);
    for (const id of missing) {
      const v = await verdictFor(id, entries).catch(() => null);
      if (v) reads.set(id, { verdict: v.verdict, said: v.said ?? null, parts: v.parts ?? null });
    }
  }
  return reads;
}

/** The view from a scorecard already read (the weekly digest passes the one it read), or null when it could not be. */
export async function holdsUpFrom(card: CallScorecard | null): Promise<HoldsUpView> {
  const [{ SIGNALS_REGISTRY }, { edgeLedger }, { m6RegisterFdr }, { CATALOGUE }, { verdictState }] = await Promise.all([
    import("./signals/registry.ts"),
    import("./edge-ledger-results.ts"),
    import("./m6-register-fdr-results.ts"),
    import("./leaderboard.ts"),
    import("./test-ledger.ts"),
  ]);
  const ids = [...HOLDS_UP.flatMap((e) => (e.live && "test" in e.live ? [e.registerId, e.live.test] : [e.registerId])), SURVIVOR_CHECK_ID, ...SIGNALS_REGISTRY.map((s) => s.registerIds[0])];
  const ledger = await ledgerReads(ids);
  const retired = retiredSignals(edgeLedger, (id) => {
    const r = ledger.get(id);
    return r ? { state: verdictState(r.verdict), word: r.verdict } : null;
  });
  const lb = card?.models5?.leaderboard ?? null;
  const board: BoardLite[] | null = lb
    ? lb.map((b) => {
        const c = CATALOGUE.find((x) => x.id === b.id);
        return { id: b.id, forward: b.forward, forwardN: b.forwardN, skill: b.skill, status: b.status, kinds: c ? [...c.kinds] : [], kept: c ? keptRecord(c) : false };
      })
    : null;
  const kinds: KindLite[] | null = card ? card.records.map((r) => ({ kind: r.kind, scored: r.scored, closed: r.closed, waiting: r.waiting, lastGraded: r.lastGraded, stateWords: r.stateWords })) : null;
  const crowdCal = card?.calibrations.find((c) => c.kind === "crowd") ?? null;
  const crowd: CalibLite | null = crowdCal ? { kind: crowdCal.kind, n: crowdCal.n, line: crowdCal.line } : null;
  return holdsUpView({
    ledger: Object.fromEntries(ledger),
    board,
    kinds,
    fdr: m6RegisterFdr,
    crowd,
    retired,
    survivorCheck: { registerId: SURVIVOR_CHECK_ID, read: ledger.get(SURVIVOR_CHECK_ID) ?? null },
  });
}

/** The page's read: the scorecard (cached), then the view. A scorecard that cannot be read leaves the backtests shown. */
export async function holdsUp(sql: Sql): Promise<HoldsUpView> {
  const { callScorecardCached } = await import("./call-scorecard.server.ts");
  const card = await callScorecardCached(sql).catch(() => null);
  return holdsUpFrom(card);
}
