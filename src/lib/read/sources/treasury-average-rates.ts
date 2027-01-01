import { cashRateOf } from "../../bets.ts";
import type { Source } from "../card.ts";

type Answer = { data: Array<{ record_date: string; security_desc: string; avg_interest_rate_amt: string }>; "total-pages"?: number };

export const treasuryAverageRates: Source = {
  card: {
    id: "treasury-average-rates",
    publisher: "US Treasury, Fiscal Data: average interest rates on US Treasury securities",
    addresses: ["api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates"],
    measures: "the average rate the Treasury pays on all its bills outstanding at a month's end; not today's rate on a new bill",
    unit: "per cent a year, as text (\"4.101\" is 4.101 per cent); we keep a fraction",
    smallestStep: "0.001 per cent",
    time: { is: "the month's last day, the day counted, not the day published", zone: "a date, no clock" },
    published: "once a month, in the first days of the next one",
    corrected: "not said; the newest month is read again each day, so a correction would come in",
    missing: "the text \"null\" or no row",
    description: { from: "the answer itself", where: "its meta block names each column and calls the rate a PERCENTAGE of form 10.2%" },
    reader: { file: "src/lib/bets.ts", names: ["cashRateOf"] },
    key: ["what"],
    fields: [{ name: "rate", is: "fraction a year", within: 1e-9 }, { name: "asOf", is: "month's last day" }],
    raws: [
      { file: "src/lib/__fixtures__/free-feeds/sweep2-fd-avgrates.json", real: true, note: "98 rows of every kind of security, newest first" },
      { file: null, real: false, note: "another security stands first", made: { data: [{ record_date: "2026-11-30", security_desc: "Treasury Bonds", avg_interest_rate_amt: "3.300" }, { record_date: "2026-11-30", security_desc: "Treasury Bills", avg_interest_rate_amt: "4.101" }] } },
      { file: null, real: false, note: "a month that is not there yet", made: { data: [{ record_date: "2026-12-31", security_desc: "Treasury Bills", avg_interest_rate_amt: "null" }] } },
    ],
    checked: { on: "2027-01-01", round: 1, verdict: "mended", says: "the figure and its month are right; our reader took the first row whatever it was about and now looks for the bills" },
    open: [[5, "when the Treasury does not answer, the last figure stays with its own month beside it"]],
  },
  ours: (raw) => { const r = cashRateOf(raw); return r ? [{ what: "bills", ...r }] : []; },
  second(raw) {
    const bills = (raw as Answer).data.filter((x) => x.security_desc === "Treasury Bills" && /^\d+\.\d+$/.test(x.avg_interest_rate_amt));
    const last = bills.sort((a, b) => a.record_date.localeCompare(b.record_date)).at(-1);
    return last ? [{ what: "bills", rate: parseFloat(last.avg_interest_rate_amt) / 100, asOf: last.record_date }] : [];
  },
};
