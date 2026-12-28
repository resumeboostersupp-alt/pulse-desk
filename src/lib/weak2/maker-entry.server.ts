// weak2 (W2): the job of 2026-12-23-weak2-stance-maker-entry-history and -forward, served by
// /api/bets14?mode=maker-entry (not scheduled: the integrator calls it inside the database window). Store only:
// sent_bet_stance, sent_links, bets, bet_ticks, bet_trades, bet_marks, bet_results and kv, through bets14's readers and
// one tape read. No exchange or other host is asked; no order exists.
//   part=history (default): scores the history once into kv weak2-maker-entry-history (written once, never rewritten).
//   part=forward:           refuses before 2027-06-30; then scores once into kv weak2-maker-entry-forward.
// dry=1 reads counts only (stances, units, units with a tick to post at, and how many of those markets have any tape
// print in the fill window); no fill, exit or return is computed or printed, and nothing is written.
import type { Sql } from "@/lib/db";
import { stepNote } from "../algo14/register-step.ts";
import { CLAIM_VERSION, MODEL, firstQuote, unitsOf, type Unit } from "../bets14/stance-edge.ts";
import { readQuotes, readStances } from "../bets14/stance-edge.server.ts";
import { MAKER, MAKER_IDS, scoreMaker, type MakerScored, type Print } from "./maker-entry.ts";

export const MAKER_KEYS = { history: "weak2-maker-entry-history", forward: "weak2-maker-entry-forward" } as const;
const iso = (ms: number) => new Date(ms).toISOString();
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = (await sql.query(`select value from kv where key = $1`, [key])) as unknown as Array<{ value: unknown }>;
  return row ? asJson<T>(row.value) : null;
}
async function kvOnce(sql: Sql, key: string, value: unknown): Promise<boolean> {
  const rows = (await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing returning key`, [key, JSON.stringify(value)])) as unknown as unknown[];
  return rows.length > 0;
}

/** The stored tape of the given markets between two times, by "venue|id", oldest first. */
export async function readPrints(sql: Sql, keys: ReadonlyArray<{ venue: string; id: string }>, from: number, to: number): Promise<Map<string, Print[]>> {
  const out = new Map<string, Print[]>();
  const uniq = [...new Map(keys.map((k) => [`${k.venue}|${k.id}`, k])).values()];
  for (let i = 0; i < uniq.length; i += 500) {
    const part = uniq.slice(i, i + 500);
    const rows = (await sql.query(
      `select t.venue, t.id, extract(epoch from t.at) * 1000 as at, t.yes_price, t.size, t.taker_side from bet_trades t join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = t.venue and k.id = t.id where t.at >= $3::timestamptz and t.at <= $4::timestamptz order by t.at`,
      [part.map((k) => k.venue), part.map((k) => k.id), iso(from), iso(to)],
    )) as unknown as Array<Record<string, unknown>>;
    for (const r of rows) {
      const taker = r.taker_side === "yes" ? "yes" : r.taker_side === "no" ? "no" : null;
      const yesPrice = Number(r.yes_price);
      if (!taker || !Number.isFinite(yesPrice)) continue;
      const k = `${r.venue}|${r.id}`;
      if (!out.has(k)) out.set(k, []);
      out.get(k)!.push({ at: Number(r.at), yesPrice, size: Number(r.size) || 0, taker });
    }
  }
  for (const ps of out.values()) ps.sort((a, b) => a.at - b.at);
  return out;
}

export type MakerAnswer = { registerId: string; scoredAt: string; from: string | null; before: string; model: string; claimVersion: number; scored: MakerScored };
export type MakerRun = { ok: boolean; part: "history" | "forward"; dry: boolean; already: boolean; answer: MakerAnswer | null; note: string };

export async function runMakerEntry(sql: Sql, opts: { now?: number; dry?: boolean; part?: "history" | "forward" } = {}): Promise<MakerRun> {
  const now = opts.now ?? Date.now();
  const dry = opts.dry === true;
  const part = opts.part === "forward" ? "forward" : "history";
  const key = MAKER_KEYS[part];
  const kept = await kvGet<MakerAnswer>(sql, key);
  if (kept) return { ok: true, part, dry, already: true, answer: kept, note: `${part} scored once at ${kept.scoredAt}; kept, not re-scored.${stepNote(kept.scored.cells, `scripts/stance-variants-results.mjs maker${part === "forward" ? "-forward" : ""}`)}` };
  const from = part === "history" ? 0 : MAKER.forwardFrom;
  const before = part === "history" ? MAKER.historyBefore : MAKER.forwardLastT;
  if (part === "forward" && now < MAKER.judgeOn && !dry) return { ok: true, part, dry, already: false, answer: null, note: `the forward record is judged once on or after ${iso(MAKER.judgeOn).slice(0, 10)}; nothing scored` };
  const rows = await readStances(sql, from, Math.min(before, now));
  const units = unitsOf(rows, from, before);
  const events = new Set(units.map((u) => `${u.venue}|${u.event}`)).size;
  const minT = units.length ? units[0].known : now;
  const to = Math.min(now, before + MAKER.postWithinMs + MAKER.fillWithinMs + MAKER.exitWithinMs + 3_600_000);
  const keys = units.map((u) => ({ venue: u.venue, id: u.outcome }));
  const { quotes, results } = await readQuotes(sql, keys, minT, to);
  const quotesOf = (v: string, o: string) => quotes.get(`${v}|${o}`) ?? [];
  const prints = await readPrints(sql, keys, minT, to);
  const printsOf = (v: string, o: string) => prints.get(`${v}|${o}`) ?? [];
  if (dry) {
    // Counts only: units with a tick to post at, and how many of those markets have any print in the fill window.
    const postOf = (u: Unit) => firstQuote(quotesOf(u.venue, u.outcome).filter((q) => q.from === "tick"), u.known, u.known + MAKER.postWithinMs);
    const postable = units.filter((u) => postOf(u) != null);
    const taped = postable.filter((u) => {
      const p = postOf(u)!;
      return printsOf(u.venue, u.outcome).some((x) => x.at > p.at && x.at <= p.at + MAKER.fillWithinMs);
    });
    const k = (xs: Unit[]) => xs.filter((u) => u.venue === "kalshi").length;
    return { ok: true, part, dry, already: false, answer: null, note: `dry run: ${part} not scored; ${rows.length} yes/no stances, ${units.length} units (kalshi ${k(units)}) on ${events} events; ${postable.length} units (kalshi ${k(postable)}) have a tick to post at within 60 minutes of T; ${taped.length} units (kalshi ${k(taped)}) have any tape print in the 24 hours after it` };
  }
  const scored = scoreMaker(units, quotesOf, printsOf, (v, o) => results.get(`${v}|${o}`) ?? null, now, rows.length);
  const answer: MakerAnswer = { registerId: MAKER_IDS[part], scoredAt: iso(now), from: part === "forward" ? iso(from) : null, before: iso(before), model: MODEL, claimVersion: CLAIM_VERSION, scored };
  if (!(await kvOnce(sql, key, answer))) {
    const other = await kvGet<MakerAnswer>(sql, key);
    return { ok: true, part, dry, already: true, answer: other, note: `${part} was scored by another call at the same moment; that answer is kept` };
  }
  return { ok: true, part, dry, already: false, answer, note: `${part} scored once now: ${scored.units} units, ${scored.cells.map((c) => `${c.cell} ${c.units} filled of ${c.posted} posted`).join(", ")}.${stepNote(answer.scored.cells, `scripts/stance-variants-results.mjs maker${part === "forward" ? "-forward" : ""}`)}` };
}
