import { createServerFn } from "@tanstack/react-start";

/**
 * learn2 stage 2: the likely-laggard list for Stocks and the Signal card (register 2026-12-20-learn2-laggard-forward).
 * Three kv rows in one read (the latest list, the live record, the one judgement), kept five minutes. No outside host
 * is asked on a page view. A sell-side warning only: never a BUY, an order or a size.
 */
export type LaggardAnswer = {
  registerId: string;
  /** "Likely laggard: led its history test but did not pass it; live record running" until judged; null once judged and not passed (nothing is shown). */
  words: string | null;
  /** The live record beside the warning. */
  record: string;
  /** The latest list: its session, how many names of how many eligible; null before the first list (January 2027). */
  day: string | null;
  names: number;
  eligible: number;
  symbols: string[];
  /** One line on the history test behind it. */
  history: string;
  verdict: string | null;
};

let kept: { at: number; answer: LaggardAnswer } | null = null;
const KEEP_MS = 5 * 60_000;

async function answer(): Promise<LaggardAnswer> {
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.answer;
  const [G, { learn2TradeLess }] = await Promise.all([import("@/lib/learn/laggard"), import("@/lib/learn/learn2-arms")]);
  const arm = (learn2TradeLess?.horizons ?? []).find((h: { h: number }) => h.h === 120)?.arms?.primary?.find((a: { rule: string; side: string }) => a.rule === "M" && a.side === "SELL") ?? null;
  const history = arm
    ? `History (${arm.from} to ${arm.to}, today's listed stocks only): the monthly list trailed SPY by ${(arm.meanNet * 100).toFixed(2)}% a month after its trading costs (t ${Number(arm.t).toFixed(2)}, ${arm.periods} months), the strongest of 8 tested ways, but not strong enough once all 8 are counted (register 2026-12-19-learn2-wl-trade-less-history). Harder checks of the same list as a short later broke its result (2026-12-22-ratings6-lag-short-attack). So it is shown as a warning until its live record decides.`
    : "History: the trade-less test's result is not in this build.";
  const base: LaggardAnswer = { registerId: G.LAGGARD_ID, words: G.WORDING, record: "no list graded yet", day: null, names: 0, eligible: 0, symbols: [], history, verdict: null };
  let out = base;
  try {
    const [{ getSql }, { readLaggards }] = await Promise.all([import("@/lib/db"), import("@/lib/learn/laggard.server")]);
    const r = await readLaggards(await getSql());
    out = {
      ...base,
      words: G.warningWords(r.verdict?.verdict ?? null),
      record: r.record ? G.recordLine(r.record) : base.record,
      day: r.view?.day ?? null,
      names: r.view?.names ?? 0,
      eligible: r.view?.eligible ?? 0,
      symbols: r.view?.symbols ?? [],
      verdict: r.verdict?.verdict ?? null,
    };
  } catch {
    out = base;
  }
  kept = { at: Date.now(), answer: out };
  return out;
}

/** A class share is BRK.B in one store and BRK-B in another: one spelling before two symbols are compared. */
const dash = (s: string) => s.toUpperCase().replace(/\./g, "-");

export const loadLaggards = createServerFn({ method: "POST" }).handler(async (): Promise<LaggardAnswer> => answer());

export const loadLaggardFor = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input.symbol ?? "").toUpperCase().slice(0, 24) }))
  .handler(async ({ data }): Promise<(Omit<LaggardAnswer, "symbols"> & { listed: boolean }) | null> => {
    const a = await answer();
    const { symbols, ...rest } = a;
    return { ...rest, listed: symbols.some((s) => dash(s) === dash(data.symbol)) };
  });
