// rise6 (2026-12-30): a company's own filed accounts beside those of past long, slow winners. Reads only when opened.
// The past, described: no score and no advice.
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { loadOwnAccounts, type OwnAccountsLoad } from "@/lib/own-accounts.functions";
import { followed, inHundred, markWords, STUDY } from "@/lib/rise/accounts-words";

export function OwnAccountsTable({ symbol }: { symbol: string }) {
  const read = useServerFn(loadOwnAccounts);
  const [got, setGot] = useState<OwnAccountsLoad | null>(null);
  useEffect(() => {
    let live = true;
    setGot(null);
    read({ data: { symbol } }).then((r) => live && setGot(r)).catch(() => live && setGot({ accounts: null, unavailable: "This part could not be read just now." }));
    return () => { live = false; };
  }, [symbol, read]);
  if (!got) return <p className="text-muted">Loading…</p>;
  if (!got.accounts) return <p className="text-muted">{got.unavailable ?? `No filed accounts of ${symbol} are stored. They are still being loaded, and funds and many foreign companies file none in this form.`}</p>;
  const { figures, marks, newest } = got.accounts;
  if (!figures) return <p className="text-muted">The newest accounts of {symbol} we hold cover a period that ended more than 200 days ago, so they are not shown{newest ? ` (last filed ${newest})` : ""}.</p>;
  return (
    <div data-testid="own-accounts">
      <p>{followed}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="text-xs text-muted">
            <tr><th className="py-1 pr-3 font-normal">In the accounts</th><th className="py-1 pr-3 font-normal">{symbol} now</th><th className="py-1 pr-3 font-normal">Long winners, at the start</th><th className="py-1 font-normal">Similar stocks that did not go on</th></tr>
          </thead>
          <tbody>
            {STUDY.marks.map(([id, words, had, like]) => (
              <tr key={id} className="border-t border-border align-top">
                <td className="py-1.5 pr-3">{words}</td>
                <td className={`py-1.5 pr-3${marks[id] == null ? " text-muted" : ""}`}>{markWords(marks[id])}</td>
                <td className="py-1.5 pr-3">{inHundred(had)}</td>
                <td className="py-1.5">{inHundred(like)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        {symbol}: twelve months to {figures.end}, as first filed on {figures.filed}. A long, slow rise here means three years after which $100 in the stock was worth at least half as much again as $100 in SPY, with the stock ahead in each year and no more than a quarter of its lead from one day. We looked from each June, {STUDY.from} to {STUDY.to}, and found {STUDY.starts} such rises by {STUDY.companies} companies.
      </p>
      <p className="mt-1 text-xs text-muted">
        Read with care. This is a first reading, with the accounts of {STUDY.loaded.toLocaleString("en-US")} of {STUDY.of.toLocaleString("en-US")} companies. For every 100 stocks we hold, {STUDY.gone[0]} to {STUDY.gone[1]} others traded then and have since gone, failed companies among them, so the true share that went on may well be lower. Prices only, without dividends. This is the past, not a forecast.
      </p>
    </div>
  );
}
