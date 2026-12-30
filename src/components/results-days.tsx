// cause9: how often results days brought a big rise and how often a big fall, for stocks that had moved a lot on their last ones
// and for all. The past, described: no score, no arrow, no advice.
import { resultsSmall, resultsWords, type LastResults } from "@/lib/cause/state-words";

export function ResultsDays({ symbol, last }: { symbol: string; last: LastResults | null }) {
  const said = resultsWords(symbol, last);
  if (!said) return null;
  return (
    <div className="mt-3" data-testid="results-days">
      <p className="font-medium">When results came out</p>
      <p className="mt-1">{said}</p>
      <p className="mt-1 text-xs text-muted">{resultsSmall}</p>
    </div>
  );
}
