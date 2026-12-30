// cause9 and cause5: how often results days brought a big rise and how often a big fall, and what the results said on the days
// they moved this stock. The past, described: no score, no arrow, no advice.
import { daySaid, oftenOf, saidIntro, saidSmall, type SaidDay } from "@/lib/cause/content-words";
import { resultsSmall, resultsWords, type LastResults } from "@/lib/cause/state-words";

const dayWords = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });

export function ResultsDays({ symbol, last, said = [] }: { symbol: string; last: LastResults | null; said?: readonly SaidDay[] }) {
  const words = resultsWords(symbol, last);
  if (!words && !said.length) return null;
  return (
    <div className="mt-3" data-testid="results-days">
      <p className="font-medium">When results came out</p>
      {words && <><p className="mt-1">{words}</p><p className="mt-1 text-xs text-muted">{resultsSmall}</p></>}
      {said.length > 0 && <ResultsSaid symbol={symbol} said={said} />}
    </div>
  );
}
function ResultsSaid({ symbol, said }: { symbol: string; said: readonly SaidDay[] }) {
  return (
    <div className="mt-2" data-testid="results-said">
      <p>{saidIntro(symbol)}</p>
      <ul className="mt-1 list-disc pl-5">{said.map((d) => <li key={d.day}>{dayWords(d.day)}, a {d.up ? "rise" : "fall"}: {daySaid(d)}.</li>)}</ul>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="text-xs text-muted"><tr><th className="py-1 pr-3 font-normal">Of 1,000 results days of all stocks with</th><th className="py-1 pr-3 font-normal">Rose 15% or more</th><th className="py-1 font-normal">Fell 15% or more</th></tr></thead>
          <tbody>{oftenOf(said).map((r) => <tr key={r.what} className="border-t border-border align-top"><td className="py-1.5 pr-3">{r.what}</td><td className="py-1.5 pr-3">{r.rises}</td><td className="py-1.5">{r.falls}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-muted">{saidSmall}</p>
    </div>
  );
}
