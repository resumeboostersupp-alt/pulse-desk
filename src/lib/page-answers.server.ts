// The collector's warm-up of every stored page answer (latency round 2026-12-07; stored-answer.server.ts). Each pass
// reads the answers that are missing or close to due, all at once inside the step's budget, so a visitor rarely meets
// a stale copy. Live prices are not here and never stored (owner 2026-12-07: "I don't want to compromise live data").
import type { AnswerSpec } from "./stored-answer.server.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** Every stored page answer, loaded lazily (each lives beside its server function). */
export async function pageAnswers(): Promise<Array<AnswerSpec<unknown>>> {
  const [w, o, p, n, m, pl, h, r, b, c, bb] = await Promise.all([
    import("@/lib/weather.functions"),
    import("@/lib/odds.functions"),
    import("@/lib/props.functions"),
    import("@/lib/nfl.functions"),
    import("@/lib/market.functions"),
    import("@/lib/plays.functions"),
    import("@/lib/holds-up.functions"),
    import("@/lib/ranges.functions"),
    import("@/lib/bets.functions"),
    import("@/lib/congress-answers.server"),
    import("@/lib/bets-board.functions"),
  ]);
  // NFL before props: the props read asks the NFL slate first and finds it stored. tabs12: "What holds up" (Today, Proof).
  return [n.nflAnswer, w.weatherAnswer, o.economyAnswer, o.politicsAnswer, p.propsAnswer, m.contextAnswer, m.catalystsAnswer, pl.playsAnswer, h.holdsUpAnswer, r.rangesAnswer, b.betRecordAnswer("kalshi"), b.betRecordAnswer("polymarket"), c.congressPageAnswer, c.congressTodayAnswer, c.congressLeanAnswer, c.congressSummaryAnswer, bb.kalshiExchangeAnswer] as Array<AnswerSpec<unknown>>;
}

/** One collector pass: warm what is due, within the budget; drops server-time counts older than a week. */
export async function warmPageAnswers(sql: Sql, opts: { budgetMs: number; specs?: Array<AnswerSpec<unknown>> }): Promise<string> {
  const { pruneLatency, warmAnswer } = await import("./stored-answer.server.ts");
  await pruneLatency(sql);
  const specs = opts.specs ?? (await pageAnswers());
  const notes = new Map<string, string>();
  const all = Promise.all(specs.map(async (spec) => notes.set(spec.name, await warmAnswer(spec, { sql, earlyMs: 2 * 60_000 }))));
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([all, new Promise<void>((resolve) => (timer = setTimeout(resolve, Math.max(0, opts.budgetMs))))]);
  if (timer) clearTimeout(timer);
  const out = specs.map((s) => notes.get(s.name) ?? `${s.name} still reading at the step's end`);
  return `page answers: ${out.join(", ")}`;
}
