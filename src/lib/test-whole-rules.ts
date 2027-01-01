// kpm192: for tests. Two made-up rules, in the two exchanges' ways of writing, that say the same on every point the pair check asks
// (pair-points.ts), so a test that needs a pair accepted as one bet can store them.
import type { Sql } from "./db.ts";

export const wholeRules = (name: string): { kalshi: string; polymarket: string } => ({
  kalshi: `If ${name} wins in 2027, then the market resolves to Yes. If several names share the win, each of them resolves to Yes. If no winner is announced by December 31, 2027, the market resolves to No.`,
  polymarket: `This market will resolve to "Yes" if ${name} wins in 2027. If several names share the win, each of them will resolve to "Yes". If no winner has been announced by December 31, 2027, this market will resolve to "No".`,
});
export const putWholeRules = async (sql: Sql, name: string, kalshi: string, polymarket: string): Promise<void> => {
  const r = wholeRules(name);
  await sql.query(`insert into bet_rules (venue, id, rule) values ('kalshi', $1, $2), ('polymarket', $3, $4) on conflict (venue, id) do update set rule = excluded.rule, terms = null`, [kalshi, r.kalshi, polymarket, r.polymarket]);
};
