// The owner's switches for the stage C steps that would make new requests to the SEC (datafound, 2026-12-13). Both are
// OFF until the owner decides (/api/jobs?mode=sec-filings-on|off and mode=ftd-on|off). What the site's existing readers
// already fetch is stored whatever these say.
type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const SWITCHES = {
  "sec-filings": { key: "sec-filings-mode", name: "SEC filing-history backfill", step: "sec filings", why: "about 4,600 SEC filing-list reads for the listed companies not yet held" },
  ftd: { key: "ftd-mode", name: "SEC fails-to-deliver files", step: "fails to deliver", why: "new reads of www.sec.gov, one half-month file a run" },
  // smalldeals stage B (src/lib/smalldeals/reader.server.ts).
  smalldeals: { key: "smalldeals-mode", name: "Small-company deals", step: "small deals", why: "about 80 to 120 SEC requests a weekday: the day's filing index, band companies' filing lists and deal papers" },
  // filings (src/lib/filings/reader.server.ts; integrator go 2026-12-14 under the owner's "analyze all existing company documents").
  filings: { key: "filings-mode", name: "Company filings reader", step: "filings", why: "about 40,000 SEC requests a day at 2 a second inside the database window until the 2001-onward backfill is done, then about 400 a day" },
  // earn2 (src/lib/filings/new.server.ts; research/earn/round2.md): needs the filings switch on as well.
  "filings-new": { key: "filings-new-mode", name: "New filings the same day", step: "new filings", why: "the SEC's feed of the newest papers about 33 times a weekday, each day's index once, then one list for each company that filed and the papers themselves, at the filings reader's own pace and ahead of its back years" },
  // buys2 (src/lib/filings/history.ts, migration 0365): needs the filings switch on as well.
  "filings-history": { key: "filings-history-mode", name: "Company figures back to 2009", step: "filings history", why: "about 4,300 SEC reads once, one a company, at the filings reader's own pace and in its place in the queue; none after that beyond what the reader already asks" },
  // buys10 (src/lib/buys10/fails-trial.server.ts; register 2026-12-28-buys8-fails-file-prices-dry): one file, counts only.
  "fails-trial": { key: "buys10-fails-trial-mode", name: "One SEC fails-to-deliver file, counted once", step: "fails trial", why: "one read of www.sec.gov, to see whether the file holds prices of companies that no longer trade" },
  // rise3 (src/lib/rise/early.server.ts, migration 0370; research/rise/backfill-plan.md).
  "filings-before-2019": { key: "filings-before-2019-mode", name: "Company filings from 2011 to 2018", step: "filings before 2019", why: "about 6,000 SEC reads once: each company's filing list and the older pages it names" },
  // cause1 (src/lib/cause/reader.server.ts, migration 0386; research/cause/round1.md).
  "cause-news": { key: "cause-news-mode", name: "Past headlines, the days drawn by lot", step: "past headlines", why: "about 1,200 to 5,000 requests once to the news feed the site's market-data key reads, 30 a minute, for research only" },
  "cause-papers": { key: "cause-papers-mode", name: "Companies' own news papers", step: "companies' own words", why: "about 9,000 to 13,000 SEC requests once, at most 30 a run and 900 a day, after every other filing reader, for research only" },
  // fund1 (src/lib/funds/store.server.ts, migration 0395; research/fund/round1.md).
  "fund-holdings": { key: "fund-holdings-mode", name: "What funds hold, the newest two quarters", step: "what funds hold", why: "about 60 SEC requests and 200 MB read once, then about 30 a quarter; last in line after every other SEC reader; about 45 to 65 MB kept, the lists of what was bought and sold and their holders included" },
  "fund-holdings-back": { key: "fund-holdings-back-mode", name: "What funds hold, older quarters", step: "what funds hold", why: "43 more quarters, about 900 requests, kept as sums at about 4 MB each until the table's own limit; needs the switch above as well" },
  // earn6 (src/lib/trends/, migration 0398; research/earn/round6.md).
  "company-figures": { key: "company-figures-mode", name: "First-filed figures of every company", step: "sec figures", why: "no request of its own: it keeps inventories, money owed by customers, debt due soon and plant spending out of the SEC file already downloaded for each stock page; at most 30 MB" },
  "report-words": { key: "report-words-mode", name: "Words of yearly and quarterly reports", step: "words of the reports", why: "at most 10 SEC requests a run and 240 a day, last in line after every other SEC reader; counts and short passages, at most 60 MB; on no page until its finders are judged" },
  // earn8 (src/lib/trends/numbers.server.ts, migration 0413; research/earn/round8.md).
  "number-figures": { key: "number-figures-mode", name: "Six more first-filed figures of every company", step: "sec figures", why: "no request of its own: it keeps cash from the business, sales, gross and operating margin, share count and book value out of the SEC file already downloaded for each stock page; at most 12 MB" },
  "number-trends": { key: "number-trends-mode", name: "What the numbers show", step: "turns in company reports", why: "no request: worked out once a weekday from stored figures and shown on stock pages and beside the filings search; about 1 MB; feeds no BUY" },
  // earn11 (src/lib/trends/signs.server.ts; src/lib/filings/view.server.ts; research/earn/round11.md).
  "company-signs": { key: "company-signs-mode", name: "Worth checking in company papers", step: "turns in company reports", why: "no request: late notices, withdrawn figures and cash running low, with their papers and what came afterwards, beside the good trends; under 1 MB; needs What the numbers show; feeds no BUY" },
  "filing-label-strict": { key: "filing-label-strict-mode", name: "Labels on doubt and weak controls only where the sentence says so", step: "filings", why: "no request: the label Material weakness was right for 8 of 102 stored sentences; with this on, it and the one on going-concern doubt stand only where the stored sentence states it; no stored row and no BUY changes" },
  // earn12 (src/lib/trends/signs.server.ts, src/lib/trends/picked.server.ts; research/earn/round12.md).
  "company-signs-said": { key: "company-signs-said-mode", name: "What companies write about doubt and weak controls", step: "turns in company reports", why: "no request: two more facts on Worth checking in company papers, each with the company's sentence; right 98 and 92 times in 100 on sentences kept apart; the labels on lists use the same finders; under 1 MB; feeds no BUY" },
  "report-said": { key: "report-said-mode", name: "The sentence that states it, picked from each new report", step: "filings", why: "no request: one row a company from reports the filings reader reads anyway, at most 4 MB, gone after 400 days; shown nowhere until its own test" },
  // earn13 (src/lib/trends/report-names.server.ts, migration 0421; research/earn/round13.md).
  "report-names": { key: "report-names-mode", name: "Sentences that name another listed company, from each new report", step: "filings", why: "no request: at most five sentences of a yearly and two of a quarterly report the filings reader reads anyway, at most 20 MB, gone after 400 days; shown nowhere until its own test" },
  // sent4 (src/lib/sent4/lines.server.ts; research/sent/round4.md).
  "fear-lines": { key: "fear-lines-mode", name: "Fear and big traders' bets, market by market", step: "none, read with the Sentiment tab", why: "no request and nothing stored: one line a market on the Sentiment tab, worked out from kept readings; feeds no BUY" },
  // sent5 (src/lib/sent5/keep.server.ts, src/lib/sent4/lines.server.ts; research/sent/round5.md).
  "mood-days": { key: "mood-days-mode", name: "A longer past for bitcoin fund money and the coins' options gauge", step: "etf flows, crypto derivatives, sentiment sce", why: "no request of its own: three numbers a day and one a month out of answers the site already downloads (the options gauge's is asked for 400 days instead of 31 until its past is filled); at most 5,000 rows, about 1.2 MB, each gone after three years" },
  "mood-days-lines": { key: "mood-days-lines-mode", name: "Lines on households, bitcoin fund money and the coins' options gauge", step: "none, read with the Sentiment tab", why: "no request and nothing stored: four more lines beside Fear and big traders' bets, which must be on as well; feeds no BUY" },
  // sent7 (src/lib/sent7/; research/sent/round7.md).
  "said-lines": { key: "said-lines-mode", name: "What central banks said, currency by currency", step: "none, read with the Sentiment tab and a market's page", why: "no request and nothing stored: speeches and articles already kept by title, one line a currency or market with the price move before; feeds no BUY" },
  "managers-survey": { key: "managers-survey-mode", name: "What managers in the euro area answer each month", step: "managers survey", why: "one request a day to Eurostat, which the site reads already; 150 months of two figures, about 6 kB, written over each day; two more lines under What central banks said, which must be on as well; feeds no BUY" },
  // sent8 (src/lib/sent8/; research/sent/round8.md).
  "one-reading": { key: "one-reading-mode", name: "One short reading a market, with the rest behind Show me more", step: "none, read with the Sentiment tab and a market's page", why: "no request and nothing stored: the lines of Fear and big traders' bets (which must be on) and the managers' lines, put into one short text a market; feeds no BUY" },
  // cause2 (src/lib/cause/minutes.server.ts, migration 0391; research/cause/round2.md).
  "cause-minutes": { key: "cause-minutes-mode", name: "Past minute prices, the days drawn by lot", step: "minute prices", why: "about 6,000 requests once to the price feed the site's market-data key reads, 30 a minute and never beside the past headlines, for research only; no price is stored" },
  "cause-news-days": { key: "cause-news-days-mode", name: "Past headlines, every day", step: "past headlines", why: "whole days, newest first, after the drawn ones; needs the switch above as well" },
  "smalldeals-sample": { key: "smalldeals-sample-mode", name: "Small-company deals labelling sample", step: "small deals sample", why: "about 560 SEC requests once: 225 band filings' papers kept for hand labelling" },
  // read1 (src/lib/read/samples.server.ts, migration 0426; research/read/round1.md).
  "read-samples": { key: "read-samples-mode", name: "One raw answer of each source that has none kept", step: "none, taken as answers pass by", why: "no request of its own: eight answers the site gets anyway, each kept once and cut short, so that a second reader can be held beside ours; under 2 MB in all, nothing a month after that; no result of a bet, no name and no key in them" },
} as const;
export type SwitchId = keyof typeof SWITCHES;

export const OFF_WORDS = "built, off: owner decision";

/** Off unless the kv value says { on: true }: a missing row, a bad row or a failed read is off. */
export function switchOn(value: unknown): boolean {
  const v = typeof value === "string" ? (() => { try { return JSON.parse(value); } catch { return null; } })() : value;
  return (v as { on?: unknown } | null)?.on === true;
}

export async function readSwitch(sql: Sql, id: SwitchId): Promise<boolean> {
  const rows = await sql<{ value: unknown }>`select value from kv where key = ${SWITCHES[id].key}`.catch(() => []);
  return switchOn(rows[0]?.value ?? null);
}

export async function setSwitch(sql: Sql, id: SwitchId, on: boolean): Promise<{ on: boolean }> {
  await sql`insert into kv (key, value, at) values (${SWITCHES[id].key}, ${JSON.stringify({ on })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { on };
}

/** Each switch in words for the Data status view. */
export async function switchLines(sql: Sql): Promise<Array<{ name: string; on: boolean; words: string }>> {
  return Promise.all(
    (Object.keys(SWITCHES) as SwitchId[]).map(async (id) => {
      const on = await readSwitch(sql, id);
      return { name: SWITCHES[id].name, on, words: on ? "on (the owner switched it on)" : `${OFF_WORDS} (${SWITCHES[id].why})` };
    }),
  );
}
