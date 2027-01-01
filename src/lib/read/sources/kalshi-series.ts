import { kalshiSeriesRate } from "../../bets.ts";
import { parseSeriesMeta } from "../../kalshi-sources.ts";
import type { Source } from "../card.ts";

type Answer = { series: { ticker: string; title: string; frequency: string; category: string; fee_type: string; fee_multiplier: number } };
const one = (ticker: string, fee_type: string, fee_multiplier: number): Answer => ({ series: { ticker, title: "A", frequency: "daily", category: "Politics", fee_type, fee_multiplier } });

export const kalshiSeries: Source = {
  card: {
    id: "kalshi-series",
    publisher: "Kalshi, what it says of a family of questions",
    addresses: ["api.elections.kalshi.com/trade-api/v2/series/*"],
    measures: "what a trade costs in this family: the kind of fee and its multiplier",
    unit: "a multiplier of the usual fee, which is 7 cents on the dollar of price times (1 - price)",
    smallestStep: "not said",
    time: { is: "none: it holds as of the answer", zone: "none" },
    published: "when Kalshi changes it; we keep an answer for up to a week",
    corrected: "a change is not marked",
    missing: "the field is absent",
    description: { from: "our notes", where: "src/lib/kalshi-sources.ts, src/lib/bets.ts" },
    reader: { file: "src/lib/bets.ts", names: ["kalshiSeriesRate"] },
    key: ["ticker"],
    fields: [{ name: "rate", is: "fee as a fraction of price times (1 - price); nothing when it is a fixed sum", within: 1e-9 }],
    raws: [
      { file: null, real: false, note: "the usual fee", made: one("KXA", "quadratic", 1) },
      { file: null, real: false, note: "half the usual fee", made: one("KXB", "quadratic_with_maker_fees", 0.5) },
      { file: null, real: false, note: "a fixed sum: not a share of anything", made: one("KXC", "flat", 1) },
    ],
    checked: { on: "2027-01-01", round: 1, verdict: "waits", says: "agrees on made-up answers; no true one is kept" },
    open: [[3, "a fee changed today is charged at the old rate for up to a week"]],
  },
  ours: (raw) => { const m = parseSeriesMeta(raw); return m ? [{ ticker: m.ticker, rate: kalshiSeriesRate(m) }] : []; },
  second: (raw) => { const s = (raw as Answer).series; return [{ ticker: s.ticker, rate: s.fee_type.includes("quadratic") ? (7 * s.fee_multiplier) / 100 : null }]; },
};
