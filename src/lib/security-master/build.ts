// The security master's daily build (datafound stage B, defect D7). Pure: the collector step (master.server.ts) reads
// today's listing master, the stored master and the identifier sources, and this says what to write.
//
// Identity. Each security gets an id of the site's own, "US-<the first ticker it was seen under>", that never changes.
// A ticker that is new today belongs to an existing security when (1) the listing master's own diff pairs it with a
// ticker that left today (same name, exchange and kind: listing-history.ts), or (2) exactly one ticker that left today
// has the same SEC company number (CIK) and kind: the second rule is new, so a rename with a ticker change is no
// longer a delisting plus a listing. Otherwise it is a new security; a ticker used before by another security gets the
// next free suffix ("US-ABC-2").
//
// Dated identifiers. security_ids keeps one row per (scheme, value) for the span it named the security: valid_from the
// first day, valid_to the first day it no longer did (null while it still does). Derived spellings (yahoo, sec, alpaca,
// marketstack) are rewritten the same way when they change. The CIK is a column of the security (one company number
// covers several share classes, so it is not an identifier of one security).
import type { ListedRow } from "../symbol-master.ts";
import { toAlpaca, toSec, toYahoo } from "../symbols.ts";

export type Scheme = "ticker" | "yahoo" | "sec" | "alpaca" | "marketstack";
export const SCHEMES: readonly Scheme[] = ["ticker", "yahoo", "sec", "alpaca", "marketstack"];

export type IdRow = { securityId: string; scheme: Scheme; value: string; validFrom: string };
export type Security = { securityId: string; kind: string; name: string; exchange: string; cik: string | null; active: boolean; firstSeen: string; lastSeen: string };

export type MasterInputs = {
  today: string;
  directory: readonly ListedRow[];
  /** Open identifier rows (valid_to null). */
  open: readonly IdRow[];
  /** Every stored security, active or not (for the id suffixes and the CIK pairing). */
  securities: readonly Security[];
  /** Today's ticker changes from the listing master's diff: from -> to. */
  changes: ReadonlyArray<{ from: string; to: string }>;
  /** SEC ticker (BRK-B) -> CIK, zero-padded or not. */
  ciks: ReadonlyMap<string, string>;
  /** Exchange spelling -> Marketstack's symbol, from its queue. */
  marketstack: ReadonlyMap<string, string>;
};

export type MasterPlan = {
  securities: Security[];
  close: Array<{ scheme: Scheme; value: string; validFrom: string; validTo: string }>;
  open: Array<IdRow & { source: string }>;
  counts: { listed: number; added: number; carried: number; renamedByMaster: number; renamedByCik: number; left: number; idChanges: number };
  skipped: string | null;
};

/** Fewer rows than this means the master looks cut off: nothing is written (symbol-master.ts MIN_DIRECTORY_ROWS). */
export const MIN_ROWS = 5000;

const normCik = (c: string | null | undefined) => (c ? String(Number(c)) : null);

export function derivedIds(symbol: string, marketstack: ReadonlyMap<string, string>): Record<Exclude<Scheme, "ticker">, string | null> {
  return { yahoo: toYahoo(symbol), sec: toSec(symbol), alpaca: toAlpaca(symbol), marketstack: marketstack.get(symbol) ?? null };
}

export function planMaster(m: MasterInputs): MasterPlan {
  const empty: MasterPlan = { securities: [], close: [], open: [], counts: { listed: m.directory.length, added: 0, carried: 0, renamedByMaster: 0, renamedByCik: 0, left: 0, idChanges: 0 }, skipped: null };
  if (m.directory.length < MIN_ROWS) return { ...empty, skipped: `the listing master has ${m.directory.length} rows (under ${MIN_ROWS}): it looks cut off, nothing written` };
  const today = m.today;
  const byTicker = new Map<string, IdRow>();
  for (const r of m.open) if (r.scheme === "ticker") byTicker.set(r.value, r);
  const sec = new Map(m.securities.map((s) => [s.securityId, s]));
  const listed = new Map(m.directory.map((r) => [r[0], r]));
  const plan: MasterPlan = { ...empty, counts: { ...empty.counts } };
  const cikOf = (symbol: string) => normCik(m.ciks.get(toSec(symbol) ?? "") ?? null);

  // Tickers that left today, available to be paired with a new one.
  const gone = new Map([...byTicker].filter(([t]) => !listed.has(t)));
  const used = new Set(m.securities.map((s) => s.securityId));
  const assigned = new Map<string, string>(); // ticker -> security id
  const take = (ticker: string) => gone.delete(ticker);

  const fresh = m.directory.filter((r) => !byTicker.has(r[0]));
  for (const r of m.directory) if (byTicker.has(r[0])) assigned.set(r[0], byTicker.get(r[0])!.securityId);
  plan.counts.carried = assigned.size;
  // (1) the master's own pairing
  const changeTo = new Map(m.changes.map((c) => [c.to, c.from]));
  for (const r of fresh) {
    const from = changeTo.get(r[0]);
    const old = from ? gone.get(from) : undefined;
    if (old) {
      assigned.set(r[0], old.securityId);
      take(from!);
      plan.counts.renamedByMaster++;
    }
  }
  // (2) the CIK pairing: exactly one ticker that left today with the same company number and kind
  for (const r of fresh) {
    if (assigned.has(r[0])) continue;
    const cik = cikOf(r[0]);
    if (!cik) continue;
    const match = [...gone.values()].filter((g) => {
      const s = sec.get(g.securityId);
      return s && normCik(s.cik) === cik && s.kind === r[3];
    });
    if (match.length === 1) {
      assigned.set(r[0], match[0].securityId);
      take(match[0].value);
      plan.counts.renamedByCik++;
    }
  }
  // (3) new securities
  for (const r of fresh) {
    if (assigned.has(r[0])) continue;
    let id = `US-${r[0]}`;
    for (let k = 2; used.has(id); k++) id = `US-${r[0]}-${k}`;
    used.add(id);
    assigned.set(r[0], id);
    plan.counts.added++;
  }
  // Every open row of a security, by scheme.
  const openOf = new Map<string, Map<Scheme, IdRow>>();
  for (const r of m.open) {
    if (!openOf.has(r.securityId)) openOf.set(r.securityId, new Map());
    openOf.get(r.securityId)!.set(r.scheme, r);
  }
  const closeRow = (r: IdRow) => plan.close.push({ scheme: r.scheme, value: r.value, validFrom: r.validFrom, validTo: today });
  // Securities whose ticker left and was not paired: every open identifier closes; the security goes inactive.
  for (const g of gone.values()) {
    for (const r of openOf.get(g.securityId)?.values() ?? []) closeRow(r);
    const s = sec.get(g.securityId);
    if (s) plan.securities.push({ ...s, active: false });
    plan.counts.left++;
  }
  // Listed securities: upsert, and rewrite each identifier that changed.
  for (const r of m.directory) {
    const id = assigned.get(r[0])!;
    const prev = sec.get(id);
    plan.securities.push({ securityId: id, kind: r[3], name: r[1], exchange: r[2], cik: cikOf(r[0]) ?? prev?.cik ?? null, active: true, firstSeen: prev?.firstSeen ?? today, lastSeen: today });
    const want: Record<Scheme, string | null> = { ticker: r[0], ...derivedIds(r[0], m.marketstack) };
    const have = openOf.get(id) ?? new Map<Scheme, IdRow>();
    for (const scheme of SCHEMES) {
      const cur = have.get(scheme);
      const value = want[scheme];
      if (cur && cur.value === value) continue;
      if (cur) {
        closeRow(cur);
        plan.counts.idChanges++;
      }
      if (value) plan.open.push({ securityId: id, scheme, value, validFrom: today, source: scheme === "ticker" ? "listing master" : scheme === "marketstack" ? "marketstack queue" : "symbols.ts" });
    }
  }
  return plan;
}

/** One line for the collector's notes. */
export function masterNote(p: MasterPlan): string {
  if (p.skipped) return `security master: ${p.skipped}`;
  const c = p.counts;
  return `security master: ${c.listed} listed (${c.carried} carried, ${c.added} new, ${c.renamedByMaster + c.renamedByCik} ticker changes of which ${c.renamedByCik} paired by CIK, ${c.left} left); ${p.open.length} identifiers opened, ${p.close.length} closed`;
}
