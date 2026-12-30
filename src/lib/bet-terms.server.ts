// kpm4: how much of what a visitor needs the stored rules say, by exchange, and where a name or the other exchange's rule
// disagrees with the rule. Stored rows only, on request (/api/jobs?mode=rule-terms, database window); asks no exchange.
import type { Sql } from "./db.ts";
import { asTerms, clashes, pairDifferences, storedTerms } from "./bet-terms.ts";
import { sameSource } from "./best-price.ts";

const PIECES = ["must", "by", "tie", "off", "gap", "early", "can", "part", "due", "last", "wait", "starts"] as const;
const PAGE = 3000;

type Row = { venue: string; id: string; event: string; outcome: string | null; closes_at: string | Date | null; match_key: string | null; rule: string | null; terms: unknown };

export async function ruleTermsCount(sql: Sql) {
  const venues: Record<string, { rules: number; kept: number; says: Record<string, number>; clash: Record<string, number> }> = {};
  const examples: Array<{ venue: string; id: string; words: string }> = [];
  const matched = new Map<string, Partial<Record<string, Row>>>();
  // Paged by the table's key, so no one read holds every rule at once.
  for (let at: [string, string] = ["", ""]; ; ) {
    const rows = (await sql.query(
      `select b.venue, b.id, b.event, b.outcome, b.closes_at, b.match_key, r.rule, to_jsonb(r)->'terms' as terms
         from bet_rules r join bets b on b.venue = r.venue and b.id = r.id
        where (r.venue, r.id) > ($1, $2) order by r.venue, r.id limit ${PAGE}`,
      at,
    )) as unknown as Row[];
    for (const r of rows) {
      const v = (venues[r.venue] ??= { rules: 0, kept: 0, says: {}, clash: {} });
      v.rules += 1;
      const t = asTerms(r.terms);
      // Only the whole rule text can show that a point is absent, so rows still on the short text are counted apart.
      if (t) {
        v.kept += 1;
        for (const p of PIECES) if (t[p] != null) v.says[p] = (v.says[p] ?? 0) + 1;
      }
      for (const c of clashes({ event: r.event, outcome: r.outcome ?? "" }, t ?? storedTerms(r.venue, r.rule, null))) {
        v.clash[c.kind] = (v.clash[c.kind] ?? 0) + 1;
        if (examples.length < 20) examples.push({ venue: r.venue, id: r.id, words: c.words });
      }
      if (r.match_key) matched.set(r.match_key, { ...matched.get(r.match_key), [r.venue]: r });
    }
    if (rows.length < PAGE) break;
    at = [rows.at(-1)!.venue, rows.at(-1)!.id];
  }
  let pairs = 0;
  let differ = 0;
  const pairExamples: string[] = [];
  for (const m of matched.values()) {
    if (!m.kalshi || !m.polymarket) continue;
    pairs += 1;
    const side = (r: Row) => ({ terms: storedTerms(r.venue, r.rule, r.terms), closesAt: r.closes_at ? new Date(r.closes_at).toISOString() : null });
    const d = pairDifferences(side(m.kalshi), side(m.polymarket), sameSource);
    if (!d.length) continue;
    differ += 1;
    if (pairExamples.length < 20) pairExamples.push(`${m.kalshi.id}: ${d.join(" ")}`);
  }
  return { ok: true, venues, pairs, pairsDiffering: differ, examples, pairExamples, note: "says counts only rows whose whole rule text has been read (kept); a missing piece means the listing's rules did not say it in a sentence this reading knows" };
}
