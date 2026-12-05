// The "Under $10" breakout checklist's loader: reads the site's own store only (the cheap context kv value the
// collector writes, and the stored FINRA short-interest reports). No outside request is made here; the chart digests
// and the FINRA short-sale files are read by the cheap context collector step (cheap-context.server.ts), and the
// short-interest reports by short-interest.server.ts. DISPLAY ONLY: nothing here is read by any list, rule, grade or
// verdict, and nothing here writes anything.
import type { Sql } from "./company-fundamentals.server.ts";
import { kvGet } from "./company-fundamentals.server.ts";
import { CONTEXT_KEY } from "./cheap-context.server.ts";
import type { StoredContext } from "./cheap-context.ts";
import { CHECK_RULES, setupsLine, shortFive, type BreakoutDigest, type DtcRead, type ShortFive } from "./cheap-breakout.ts";
import type { Reading } from "./short-interest.ts";

export type BreakoutRow = {
  digest: BreakoutDigest | null;
  /** When the chart behind the digest was read (ISO), or null. */
  chartAt: string | null;
  dtc: DtcRead | null;
  short5: ShortFive | null;
};

export type RuleWord = { id: string; label: string; words: string; state: string; statusText: string; beatAverage: boolean };

export type CheapBreakoutView = {
  rows: Record<string, BreakoutRow>;
  /** Each checklist rule's registered test status for stocks (2026-12-05-breakout-rules-history), read from the results file. */
  rules: RuleWord[];
  setupsLine: string;
  /** The FINRA short-sale files stored (newest first, a day FINRA had no file for marked), and the short-interest report shown. */
  finraDays: Array<{ day: string; read: boolean }>;
  siDate: string | null;
};

/** Everything the checklist needs, from the store. `readings` is the short-interest reader (short-interest.server.ts readingsFor). */
export async function loadCheapBreakout(deps: { sql?: Sql; readings?: (symbols: string[]) => Promise<Map<string, Reading>> } = {}): Promise<CheapBreakoutView> {
  const sql = deps.sql ?? ((await (await import("@/lib/db")).getSql()) as unknown as Sql);
  const stored: StoredContext | null = await kvGet<StoredContext>(sql, CONTEXT_KEY);
  const symbols = Object.keys(stored?.symbols ?? {}).sort();
  const readings = symbols.length
    ? await (deps.readings ?? (async (s: string[]) => (await import("./short-interest.server.ts")).readingsFor(s)))(symbols).catch(() => new Map<string, Reading>())
    : new Map<string, Reading>();
  const norm = (s: string) => s.trim().toUpperCase().replace(/[./ ]/g, "-");
  const rows: Record<string, BreakoutRow> = {};
  let siDate: string | null = null;
  for (const s of symbols) {
    const part = stored!.symbols[s];
    const r = readings.get(norm(s)) ?? null;
    if (r && (!siDate || r.date > siDate)) siDate = r.date;
    rows[s] = {
      digest: part?.breakout?.data ?? null,
      chartAt: part?.breakout?.at ? new Date(part.breakout.at).toISOString() : null,
      dtc: r ? { date: r.date, daysToCover: r.daysToCover, short: r.short, adv: r.adv, change: r.change, firstSeen: r.firstSeen } : null,
      short5: shortFive(s, stored?.finraDays),
    };
  }
  const { ruleStatus } = await import("./breakout-status.ts");
  const rules: RuleWord[] = CHECK_RULES.map((id) => {
    const st = ruleStatus(id, "equity");
    return { id, label: st.label, words: st.words, state: st.state, statusText: st.statusText, beatAverage: st.beatAverage };
  });
  return {
    rows,
    rules,
    setupsLine: setupsLine(rules),
    finraDays: (stored?.finraDays ?? []).map((d) => ({ day: d.day, read: d.v != null })),
    siDate,
  };
}
