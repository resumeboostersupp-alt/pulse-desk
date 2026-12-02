// The forward record of the 34 tested buy and sell rules (register 2026-12-02-rule-sweep, forward amendment).
// At each month-end, when the Picks step has the month-end closes of every stock in hand, each rule's flagged
// stocks are stored BEFORE the next month's prices exist; a month later the stored flags are graded with the same
// gap the history test used (buy: flagged return less 0.10% cost on new names, minus the average stock; sell: the
// average stock minus the flagged). Asks no outside source: it only reads the prices the Picks step already read.
// It must never break that step: the caller wraps it, and every write is a no-op when repeated.
import { monthCuts, readings, RULES, WINDOW, type Readings } from "../../scripts/rule-sweep-lib.mjs";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export const RULE_KIND = "rule-flag";
const COST = 0.001;
const MIN_FLAGGED = 10;
export type PanelStock = { symbol: string; sector: string; closes: Array<number | null> };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** Every rule's flagged symbols at month index i, computed exactly as the history run did. Pure. */
export function flagsAt(stocks: PanelStock[], i: number): { eligible: string[]; flags: Record<string, string[]> } {
  const rows: Readings[] = [];
  const who: PanelStock[] = [];
  if (i >= WINDOW - 1)
    for (const s of stocks) {
      const rd = readings(s.closes.slice(i - 36, i + 1) as number[]);
      if (!rd) continue;
      rows.push(rd);
      who.push(s);
    }
  const bySector = new Map<string, [number, number]>();
  rows.forEach((rd, k) => {
    const a = bySector.get(who[k].sector) ?? [0, 0];
    a[0] += rd.r12;
    a[1] += 1;
    bySector.set(who[k].sector, a);
  });
  rows.forEach((rd, k) => {
    const a = bySector.get(who[k].sector)!;
    rd.rel = rd.r12 - a[0] / a[1];
  });
  const cuts = rows.length ? monthCuts(rows) : {};
  const flags: Record<string, string[]> = {};
  for (const rule of RULES) flags[rule.id] = rows.length ? who.filter((_, k) => rule.test(rows[k], cuts)).map((s) => s.symbol) : [];
  return { eligible: who.map((s) => s.symbol), flags };
}

/** One rule's graded month from its stored flags and the month's returns. Null when too few were flagged or priced. Pure. */
export function gradeRule(side: "buy" | "sell", flagged: string[], eligible: string[], newShare: number, ret: (symbol: string) => number | null): { gap: number; flaggedReturn: number; average: number; n: number; beat: number } | null {
  const all = eligible.map(ret).filter((x): x is number => x != null);
  const fl = flagged.map(ret).filter((x): x is number => x != null);
  if (fl.length < MIN_FLAGGED || !all.length) return null;
  const average = all.reduce((s, x) => s + x, 0) / all.length;
  const flaggedReturn = fl.reduce((s, x) => s + x, 0) / fl.length;
  const gap = side === "buy" ? flaggedReturn - COST * newShare - average : average - flaggedReturn;
  return { gap, flaggedReturn, average, n: fl.length, beat: fl.filter((x) => (side === "buy" ? x > average : x < average)).length / fl.length };
}

/** Grade last month's stored flags with this month's closes, then store this month's flags. Returns a short note. */
export async function stepRuleForward(sql: Sql, month: string, calendar: string[], stocks: PanelStock[]): Promise<string> {
  const i = calendar.indexOf(month);
  if (i < WINDOW - 1) return "rule flags: too little history";
  const bySymbol = new Map(stocks.map((s) => [s.symbol, s.closes]));
  const open = await sql<{ id: number; subject: string; slot: string; detail: unknown }>`select id, subject, slot, detail from estimates where kind = ${RULE_KIND} and graded_at is null and slot < ${month}`;
  // The eligible list is stored once a month, on the first rule's row.
  const shared = open.length ? await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${RULE_KIND} and subject = ${RULES[0].id} and slot < ${month}` : [];
  const eligibleOf = new Map(shared.map((r) => [r.slot, asJson<{ eligible?: string[] }>(r.detail).eligible ?? []]));
  let graded = 0;
  for (const row of open) {
    const j = calendar.indexOf(row.slot);
    const d = asJson<{ symbols?: string[]; newShare?: number }>(row.detail);
    const rule = RULES.find((r) => r.id === row.subject);
    // Only the month straight after the flags is a fair grade; an older row whose month was missed is closed ungraded.
    if (!rule || j !== i - 1) {
      await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify({ skipped: "the month after these flags was not read" })}::jsonb where id = ${row.id} and graded_at is null`;
      continue;
    }
    const ret = (s: string) => {
      const c = bySymbol.get(s);
      const a = c?.[j], b = c?.[i];
      return a != null && b != null && a > 0 && b > 0 ? b / a - 1 : null;
    };
    const g = gradeRule(rule.side, d.symbols ?? [], eligibleOf.get(row.slot) ?? [], d.newShare ?? 1, ret);
    await sql`update estimates set graded_at = now(), hit = ${g ? g.gap > 0 : null}, outcome = ${JSON.stringify(g ? { ...g, to: month } : { tooFew: true, to: month })}::jsonb where id = ${row.id} and graded_at is null`;
    graded += 1;
  }
  const { eligible, flags } = flagsAt(stocks, i);
  if (!eligible.length) return `rule flags ${month}: no stock had 37 month-end closes; ${graded} graded`;
  const prev = await sql<{ subject: string; detail: unknown }>`select subject, detail from estimates where kind = ${RULE_KIND} and slot = ${calendar[i - 1]}`;
  const before = new Map(prev.map((r) => [r.subject, new Set(asJson<{ symbols?: string[] }>(r.detail).symbols ?? [])]));
  const due = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) + 1, 1)).toISOString();
  const rows = RULES.map((rule) => {
    const symbols = flags[rule.id];
    const old = before.get(rule.id);
    const newShare = symbols.length ? (old ? symbols.filter((s) => !old.has(s)).length / symbols.length : 1) : 0;
    return { subject: rule.id, quoted: symbols.length, detail: { registerId: "2026-12-02-rule-sweep", month, side: rule.side, symbols, newShare, eligible: rule.id === RULES[0].id ? eligible : undefined, eligibleCount: eligible.length } };
  });
  // The eligible list is the same for every rule; it is stored once (on the first rule) and shared when grading.
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) select ${RULE_KIND}, x.subject, ${month}, ${due}::timestamptz, x.quoted, x.detail from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(subject text, quoted float8, detail jsonb) on conflict (kind, subject, slot) do nothing`;
  return `rule flags ${month}: ${RULES.length} rules stored over ${eligible.length} stocks; ${graded} graded`;
}

export type RuleForward = { firstMonth: string | null; lastMonth: string | null; rules: Record<string, { stored: number; graded: number; meanGap: number | null; monthsAhead: number; flaggedNow: number | null }> };

/** The forward tally of every rule, for the rules table. */
export async function loadRuleForward(sqlIn?: Sql): Promise<RuleForward> {
  const sql = sqlIn ?? (await (await import("@/lib/db")).getSql());
  const rows = await sql<{ subject: string; slot: string; quoted: number | null; hit: boolean | null; gap: number | null }>`select subject, slot, quoted, hit, (outcome->>'gap')::float8 as gap from estimates where kind = ${RULE_KIND} order by slot`;
  const out: RuleForward = { firstMonth: rows[0]?.slot ?? null, lastMonth: rows.length ? rows[rows.length - 1].slot : null, rules: {} };
  for (const r of rows) {
    const t = (out.rules[r.subject] ??= { stored: 0, graded: 0, meanGap: null, monthsAhead: 0, flaggedNow: null });
    t.stored += 1;
    if (r.slot === out.lastMonth) t.flaggedNow = r.quoted;
    if (r.gap != null && Number.isFinite(r.gap)) {
      t.meanGap = ((t.meanGap ?? 0) * t.graded + r.gap) / (t.graded + 1);
      t.graded += 1;
      if (r.hit) t.monthsAhead += 1;
    }
  }
  return out;
}
