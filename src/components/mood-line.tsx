// The coverage mood line (sentiment4): one plain sentence about what the matched coverage says toward the outcome, its
// "not tested yet" badge linked to the registered test, and the stories it counted. For the bets builder to place on
// any card; the opened card's media section shows it already. Theme colours only.
import type { CardMood } from "@/lib/sentiment4/card";
import { noMoodLine } from "@/lib/sentiment4/card";
import { TestLink } from "@/components/ui/site-link";
import { NS_TEST_ID, movesLine, spreadLine } from "@/lib/media5/news-sentiment";
import { moodEvidence } from "@/lib/sentiment5/score";

export function MoodLine({ mood, state, compact = false }: { mood: CardMood | null | undefined; state?: "coverage" | "older" | "none" | "not-news"; compact?: boolean }) {
  if (!mood) return <p className="mt-1 text-[12px] text-muted">{noMoodLine(state)}</p>;
  const from = mood.source === "rules-v1" ? "read by the site's stance rules" : "read by the stance model";
  // sentiment5: the mood's as-of is its newest counted story's publish time; past a week the lean is not worded.
  const ev = moodEvidence(mood, Date.now());
  const stale = !!ev && ev.fresh.stale;
  return (
    <div className="mt-1 text-[12px]" aria-label="Coverage mood">
      <p>
        <span className="font-medium">{stale ? ev!.asOf : mood.line}</span>{" "}
        <span className="ml-1 inline-block rounded border border-border px-1 py-px align-[1px] text-[10px] font-medium uppercase tracking-wide text-muted" title={`Context only: whether this mood says anything the price does not is a registered test that has not been judged (${mood.registerId}). Each story's stance is ${from}.`}>
          {mood.badge}
        </span>
        {mood.buzz != null && mood.buzz >= 2 && <span className="ml-1 text-muted">Coverage today is {mood.buzz.toFixed(1)} times this question's usual day.</span>}
      </p>
      {(mood.moves || mood.spread) && (
        <p className="mt-0.5 text-muted" data-news-sentiment>
          {mood.moves ? movesLine(mood.score ?? null, mood.moves) : ""} {mood.spread ? spreadLine(mood.spread) : ""} {!compact && <>Also tested: <TestLink id={NS_TEST_ID} />.</>}
        </p>
      )}
      {!compact && mood.evidence.length > 0 && (
        <ul className="mt-0.5 text-muted">
          {mood.evidence.map((a) => (
            <li key={a.url} className="truncate">
              <a href={a.url} target="_blank" rel="noopener noreferrer" className="underline decoration-dotted">
                {a.title}
              </a>{" "}
              · {a.outlet}
            </li>
          ))}
        </ul>
      )}
      {ev && !stale && <p className="mt-0.5 text-[11px] text-muted" data-sentiment-evidence>{ev.asOf}</p>}
      {!compact && (
        <p className="mt-0.5 text-[11px] text-muted">
          Test: <TestLink id={mood.registerId} /> {ev ? `· ${ev.tested}` : ""}
        </p>
      )}
    </div>
  );
}
