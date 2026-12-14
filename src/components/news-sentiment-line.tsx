// "News and sentiment" (media5): the same three lines on every market page, commodity card and bet: the lean now and
// as it stood 24 hours and 7 days before, the articles and sources behind it, and its tested status. Theme colours only.
import { TestLink } from "@/components/ui/site-link";
import { NS_STATUS, NS_TEST_ID, movesLine, spreadLine, type NsMoves, type NsSpread } from "@/lib/media5/news-sentiment";

export function NewsSentimentLine({ score, moves, spread, worded = true, testId, compact = false }: { score: number | null; moves: NsMoves | null | undefined; spread: NsSpread | null | undefined; /** False when the page's own rule does not word a lean for this kind of asset: counts only. */ worded?: boolean; /** The page's own registered test, shown beside the shared next-move test. */ testId?: string; compact?: boolean }) {
  return (
    <div className={`${compact ? "mt-1" : "mt-2"} text-xs`} data-news-sentiment>
      <p>
        <span className="font-medium">News and sentiment: </span>
        {worded && moves ? movesLine(score, moves) : "No lean is worded for this kind of asset yet; the counts are shown."}{" "}
        <span className="ml-1 inline-block rounded border border-border px-1 py-px align-[1px] text-[10px] font-medium uppercase tracking-wide text-muted" title="Whether the lean matches the next move is a registered test that has not been judged: until it passes, this is context, not a call.">
          {NS_STATUS}
        </span>
      </p>
      {spread && <p className="text-muted">{spreadLine(spread)}</p>}
      {!compact && (
        <p className="text-[11px] text-muted">
          Tests: <TestLink id={NS_TEST_ID} />
          {testId ? (
            <>
              {" · "}
              <TestLink id={testId} />
            </>
          ) : null}
        </p>
      )}
    </div>
  );
}
