// "News and sentiment" (media5): the same three lines on every market page, commodity card and bet: the lean now and
// as it stood 24 hours and 7 days before, the articles and sources behind it, and its tested status. Theme colours only.
import { TestLink } from "@/components/ui/site-link";
import { NS_STATUS, NS_TEST_ID, movesLine, spreadLine, type NsMoves, type NsSpread } from "@/lib/media5/news-sentiment";
import type { Evidence5 } from "@/lib/sentiment5/score";

export function NewsSentimentLine({ score, moves, spread, worded = true, testId, compact = false, evidence, noTone }: { score: number | null; moves: NsMoves | null | undefined; spread: NsSpread | null | undefined; /** False when the page's own rule does not word a lean for this kind of asset: counts only. */ worded?: boolean; /** The page's own registered test, shown beside the shared next-move test. */ testId?: string; compact?: boolean; /** sentiment5: the score's as-of (newest counted story's publish time), its stale guard and tested status. */ evidence?: Evidence5 | null; /** sentiment7 (no-lean rule): the sentence shown in place of any tone, for a market whose headline matching is under the bar. */ noTone?: string | null }) {
  // sentiment7: a market whose headline matching is under the bar shows no tone at all: no lean, move or stale lean.
  if (noTone) {
    return (
      <div className={`${compact ? "mt-1" : "mt-2"} text-xs`} data-news-sentiment data-no-tone>
        <p>
          <span className="font-medium">News and sentiment: </span>
          {noTone}
        </p>
        {spread && <p className="text-muted">{spread.articles} counted stor{spread.articles === 1 ? "y" : "ies"} from {spread.sources} outlet{spread.sources === 1 ? "" : "s"}, listed below as stored.</p>}
      </div>
    );
  }
  // sentiment5: a score whose newest counted story is past its class's limit is said to be stale, not worded as a lean.
  const stale = !!evidence && evidence.n > 0 && evidence.fresh.stale;
  return (
    <div className={`${compact ? "mt-1" : "mt-2"} text-xs`} data-news-sentiment>
      <p>
        <span className="font-medium">News and sentiment: </span>
        {stale ? `${evidence!.asOf}${evidence!.undatedNote ? ` ${evidence!.undatedNote}` : ""}` : worded && moves ? movesLine(score, moves) : "No lean is worded for this kind of asset yet; the counts are shown."}{" "}
        <span className="ml-1 inline-block rounded border border-border px-1 py-px align-[1px] text-[10px] font-medium uppercase tracking-wide text-muted" title="Whether the lean matches the next move is a registered test that has not been judged: until it passes, this is context, not a call.">
          {NS_STATUS}
        </span>
      </p>
      {spread && <p className="text-muted">{spreadLine(spread)}{evidence && !stale && evidence.n > 0 ? ` ${evidence.asOf}${evidence.undatedNote ? ` ${evidence.undatedNote}` : ""}` : ""}</p>}
      {evidence && <p className="text-[11px] text-muted" data-sentiment-evidence>{evidence.tested}</p>}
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
