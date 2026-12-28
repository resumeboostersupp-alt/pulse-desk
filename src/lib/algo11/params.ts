// algo11 (the learning engine, round 11 of 175): the frozen figures of the looks this round gives a judge. Copied from
// research/register.json, never changed here (a change is a new entry); a test holds each to the register word for word.
//
// IMPORTS: types only, so the node test runs this file.
import type { SequentialDesign } from "../bp7/sequential.ts";

type Seq = { id: string; registered: string; sequential: SequentialDesign & { hash: string } };
export const seqEntries = {
  src7: { id: "2026-12-27-src7-weather-more-stations-nbm-forward", registered: "2026-12-27", sequential: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 1200, "checkpoints": [{"date": "2027-01-18", "rows": 300}, {"date": "2027-02-08", "rows": 700}, {"date": "2027-03-01"}], "minRows": 300, "statistic": "mean d per unit (unit = the first wx-more row per ticker with oursNbm, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df", "hash": "b2581ccafd0128d5"} },
  clvWeather: { id: "2026-12-27-algo3-clv-leads-weather-forward", registered: "2026-12-27", sequential: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 360, "checkpoints": [{"date": "2027-01-20", "rows": 120}, {"date": "2027-02-10", "rows": 240}, {"date": "2027-03-03"}], "minRows": 100, "statistic": "rows = units (station-days with at least 3 rows carrying a CLV); per unit d = agree - 0.5; mean d clustered by due UTC day (CR1), t to z through the Student tail with G - 1 df", "hash": "7654dfdb38c75be7"} },
  clvProps: { id: "2026-12-27-algo3-clv-leads-props-forward", registered: "2026-12-27", sequential: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 50, "checkpoints": [{"date": "2027-01-27", "rows": 25}, {"date": "2027-02-24"}], "minRows": 20, "statistic": "rows = units (stat-days with at least 5 rows carrying a CLV); per unit d = agree - 0.5; mean d clustered by due UTC day (CR1), t to z through the Student tail with G - 1 df", "hash": "160e16c0a303e91e"} },
  clv2: { id: "2026-12-27-algo4-clv-v2-props-last-price-forward", registered: "2026-12-27", sequential: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 34, "checkpoints": [{"date": "2027-01-30", "rows": 22}, {"date": "2027-02-24"}], "minRows": 20, "statistic": "rows = units (stat-days with at least 5 rows carrying a v2 CLV of ours); per unit d = agree - 0.5; mean d clustered by due UTC day (CR1), t to z through the Student tail with G - 1 df", "hash": "e319485897e52445"} },
  feesProps: { id: "2026-12-28-bp13-props-after-fees-forward", registered: "2026-12-28", sequential: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 4000, "checkpoints": [{"date": "2027-02-17", "rows": 500}, {"date": "2027-11-17", "rows": 2000}, {"date": "2028-02-16"}], "minRows": 300, "statistic": "mean result per flagged share after the fee (unit = the first row per ticker with a flag, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df", "hash": "a487cfa3279abb58"} },
  feesWeather: { id: "2026-12-28-bp13-weather-after-fees-forward", registered: "2026-12-28", sequential: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 9000, "checkpoints": [{"date": "2027-03-31", "rows": 1500}, {"date": "2027-06-30", "rows": 4000}, {"date": "2027-12-31"}], "minRows": 300, "statistic": "mean result per flagged share after the fee (unit = the first row per ticker with a flag, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df", "hash": "688ba3a2b64dceb3"} },
} satisfies Record<string, Seq>;

/** The bars the designs do not hold. */
export const bars = {
  clvAgree: 0.55,
  feesDays: { Props: 20, Weather: 60 },
  /** The learning rule's two cells and the day its rows end; its date is algo2/params.ts judgeOn. */
  rule: { Props: { rows: 400, days: 5 }, Weather: { rows: 600, days: 20 }, dueBefore: "2027-02-16T12:00:00Z", differs: 0.01 },
  coverageP: 0.025,
} as const;

export const algo11Params = { version: "algo11-v1", summaryKey: "algo11", /** the night counts a look from this many days before it */ nightDays: 7, /** the one key every first reading is kept under */ keyPrefix: "algo7-look:" } as const;
