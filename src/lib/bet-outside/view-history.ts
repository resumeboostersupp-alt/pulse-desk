// The outside view rebuilt from stored point-in-time rows, for registered test 2026-12-12-bet-outside-view-history
// (betsmedia3 stage C, 2026-12-13). Pure.
//
// What was stored at the time, per bet and UTC day, and is used here:
//   bet_refs       a reference worked out for the bet by a family (fed, crypto, econ, weather, sports): its chance p,
//                  when its inputs were read (source_as_of), and the exchange's bid, ask and fee rate at that moment
//   outside_marks  PredictIt's chance for the same outcome (source 'predictit', the only crowd the record admits),
//                  with the exchange's bid and ask at that moment
// Each becomes one same-question source and the outside view is computed by the SAME code as the cards
// (outside-view.ts, OUTSIDE_VIEW_VERSION 1): a family reference is an untested reference (0.6; every family test was
// open on the registration date), PredictIt a real-money crowd (0.7), recency from source_as_of against the row's own
// time, no trader count (liquidity 1). The market's chance is the middle of the stored bid and ask; a day with no
// two-sided quote gives no mark. NOT rebuilt: the other exchange (no point-in-time pairing is stored) and Manifold (no
// point-in-time row): the rebuilt view is therefore thinner than the card's.
import { outsideView } from "./outside-view.ts";
import type { OutsideRow } from "./outside-read.ts";
import type { GradeMark } from "./view-grade.ts";

export type RefRow = { venue: string; id: string; family: string; day: string; at: string; eventId: string; p: number; sourceAsOf: string; bid: number | null; ask: number | null; feeRate: number | null };
export type CrowdRow = { venue: string; id: string; source: string; day: string; at: string; eventId: string; chance: number; sourceAsOf: string; bid: number | null; ask: number | null };

/** The subject a family's bets belong to; a bet with only a PredictIt row is Politics. */
export const FAMILY_SUBJECT: Record<string, string> = { fed: "Economy", econ: "Economy", crypto: "Crypto", weather: "Weather", sports: "Sports", predictit: "Politics" };

const ok = (x: number | null): x is number => typeof x === "number" && Number.isFinite(x) && x > 0 && x < 1;

export function historyMarks(refs: readonly RefRow[], crowds: readonly CrowdRow[]): GradeMark[] {
  type Group = { venue: string; id: string; day: string; eventId: string; rows: OutsideRow[]; at: string; bid: number | null; ask: number | null; feeRate: number | null; quoteAt: string; families: string[] };
  const groups = new Map<string, Group>();
  const take = (venue: string, id: string, day: string, eventId: string, at: string, bid: number | null, ask: number | null, feeRate: number | null, row: OutsideRow, family: string) => {
    const k = `${venue}|${id}|${day}`;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { venue, id, day, eventId, rows: [], at, bid: null, ask: null, feeRate: null, quoteAt: "", families: [] }));
    if (at > g.at) g.at = at;
    // The quote: the latest two-sided one of the day's rows.
    if (ok(bid) && ok(ask) && ask >= bid && at >= g.quoteAt) Object.assign(g, { bid, ask, quoteAt: at, feeRate: feeRate ?? g.feeRate });
    g.rows.push(row);
    g.families.push(family);
  };
  const base = (source: string, kind: OutsideRow["kind"], id: string, chance: number, asOf: string, note: string): OutsideRow => ({ source, sourceName: source, kind, relation: "same", why: "stored point-in-time row", question: "", url: "", asOf: asOf || null, pairs: [{ outcomeId: id, label: "", theirs: "", chance }], chance: null, note, traders: null });
  for (const r of refs) if (Number.isFinite(r.p) && r.p >= 0 && r.p <= 1) take(r.venue, r.id, r.day, r.eventId, r.at, r.bid, r.ask, r.feeRate, base(r.family, "reference", r.id, r.p, r.sourceAsOf, "untested reference"), r.family);
  for (const c of crowds) if (c.source === "predictit" && Number.isFinite(c.chance) && c.chance >= 0 && c.chance <= 1) take(c.venue, c.id, c.day, c.eventId, c.at, c.bid, c.ask, null, base("predictit", "crowd", c.id, c.chance, c.sourceAsOf, "real money, small position limits"), "predictit");
  const out: GradeMark[] = [];
  for (const g of groups.values()) {
    if (!ok(g.bid) || !ok(g.ask)) continue;
    const price = (g.bid + g.ask) / 2;
    const v = outsideView(g.venue, { id: g.id, label: "", price, bid: g.bid, ask: g.ask, feeRate: g.feeRate }, { rows: g.rows, state: "same" }, null, Date.parse(g.at));
    const fam = g.families.find((f) => f !== "predictit") ?? "predictit";
    out.push({ venue: g.venue, eventId: g.eventId || g.id, day: g.day, version: 1, subject: FAMILY_SUBJECT[fam] ?? "Other", outcomeId: g.id, price, bid: g.bid, ask: g.ask, feeRate: g.feeRate, chance: v.chance, n: v.n, weight: v.weight, gap: v.gap, verdict: v.verdict, sources: v.sources.map((s) => ({ source: s.source, kind: s.kind, weight: s.weight })) });
  }
  // Within one event and day the leading outcome (highest market price) comes first, so the grader's "first
  // qualifying mark" of an event is its leading qualifying outcome on its first qualifying day.
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.venue.localeCompare(b.venue) || a.eventId.localeCompare(b.eventId) || (b.price ?? 0) - (a.price ?? 0) || a.outcomeId.localeCompare(b.outcomeId));
}
