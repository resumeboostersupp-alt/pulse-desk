// Options lean, read from what the collector already stores: the OCC days (estimates kind "options-day", subject
// "occ", one row per session; src/lib/options-activity.server.ts) and the forward test's kept tally (kv
// "options-tally"). NO NEW HOST: nothing here asks OCC or anyone else. Display only: nothing here feeds a score.
import type { Sql } from "@/lib/db";
import { leanEvidence, leanFrom, USUAL_SESSIONS, type LeanDay, type LeanEvidence, type LeanHistoryRead, type OptionsLean, type ShortSignalRead, type UnusualForwardRead } from "./options-lean.ts";

/** Key names owned by src/lib/options-activity.server.ts (not imported: that file pulls in the collector). */
const DAY_KIND = "options-day";
const TALLY_KEY = "options-tally";
const SYMBOL = /^[A-Z]{1,5}(-[A-Z])?$/;
/** The most symbols one list read asks for. */
export const BADGE_MAX = 300;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

const cell = (v: unknown): [number, number] | null => {
  const a = v == null ? null : asJson<unknown>(v);
  return Array.isArray(a) && a.length === 2 && a.every((x) => typeof x === "number" && Number.isFinite(x) && x >= 0) ? [a[0], a[1]] : null;
};

/** OCC writes class shares without the dash (BRKB); the site's list writes BRK-B. */
const occSymbol = (s: string) => s.replace(/-/g, "");

/** The latest USUAL_SESSIONS + 1 stored sessions for each symbol, oldest first, in one query. */
export async function readLeans(sql: Sql, symbols: string[]): Promise<Record<string, OptionsLean>> {
  const wanted = [...new Set(symbols.map((s) => String(s).trim().toUpperCase()).filter((s) => SYMBOL.test(s)))].slice(0, BADGE_MAX);
  if (!wanted.length) return {};
  const occ = wanted.map(occSymbol);
  const rows = await sql<{ slot: string; v: unknown }>`
    select slot, (select jsonb_object_agg(k, detail->'v'->k) from unnest(${occ}::text[]) as k where detail->'v'->k is not null) as v
    from estimates where kind = ${DAY_KIND} and subject = 'occ' order by slot desc limit ${USUAL_SESSIONS + 1}`;
  const ordered = [...rows].reverse();
  const out: Record<string, OptionsLean> = {};
  for (const s of wanted) {
    const key = occSymbol(s);
    const days: LeanDay[] = ordered.map((r) => {
      const v = r.v == null ? null : asJson<Record<string, unknown>>(r.v);
      const cp = v ? cell(v[key]) : null;
      return cp ? { day: r.slot, calls: cp[0], puts: cp[1] } : { day: r.slot, calls: null, puts: null };
    });
    out[s] = leanFrom(s, days);
  }
  return out;
}

/** What the tests say, from the generated results files and the forward test's kept tally. Never throws. */
export async function readEvidence(sql: Sql | null): Promise<LeanEvidence> {
  let history: LeanHistoryRead = null;
  try {
    const r = (await import("./options-lean-results.ts")).optionsLeanResults;
    history = { registerId: r.registerId, from: r.from, to: r.to, counted: r.counted, void: r.void, tooFew: r.tooFew, cells: r.cells.map((c) => ({ id: c.id, arm: c.arm, horizon: c.horizon, label: c.label, verdict: c.verdict, pass: c.pass, usable: c.usable, whole: { mean: c.whole.mean, t: c.whole.t } })), siteSentence: r.siteSentence };
  } catch {
    history = null;
  }
  let published: ShortSignalRead = [];
  try {
    const r = (await import("./short-signal-results.ts")).shortSignalResults;
    published = r.rows
      .filter((x) => x.id === "dVolCall" || x.id === "skew1")
      .map((x) => ({ id: x.id, what: x.what, verdict: x.verdict, from: x.sized.from ?? "", to: x.sized.to ?? "", firstGap: x.sized.first.gap, firstT: x.sized.first.t, secondGap: x.sized.second.gap, secondT: x.sized.second.t }));
  } catch {
    published = [];
  }
  let forward: UnusualForwardRead = null;
  if (sql) {
    try {
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${TALLY_KEY}`;
      const arms = row ? asJson<{ arms?: Array<{ arm: "call" | "put"; status: string; graded: number }> }>(row.value).arms : undefined;
      forward = Array.isArray(arms) ? arms.map((a) => ({ arm: a.arm, status: String(a.status), graded: Number(a.graded) || 0 })) : null;
    } catch {
      forward = null;
    }
  }
  return leanEvidence(history, published, forward);
}

export type OptionsLeanView = { lean: OptionsLean; evidence: LeanEvidence };
export type OptionsLeanBadges = { leans: Record<string, OptionsLean>; evidence: LeanEvidence };

export async function loadOptionsLean(symbol: string): Promise<OptionsLeanView> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const s = String(symbol).trim().toUpperCase();
  const leans = await readLeans(sql, [s]);
  return { lean: leans[s] ?? leanFrom(s, []), evidence: await readEvidence(sql) };
}

export async function loadOptionsLeanBadges(symbols: string[]): Promise<OptionsLeanBadges> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  return { leans: await readLeans(sql, symbols), evidence: await readEvidence(sql) };
}
