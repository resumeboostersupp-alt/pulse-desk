// "News and sentiment" folded into a price card (media5): the Commodities tab's cards, one per contract. The stored read
// (sentiment3, store only, no outside host) is asked only when the fold is opened, so a tab of thirty cards does not
// ask thirty times. Theme colours only.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSentiment3, type S3View } from "@/lib/sentiment3.functions";
import { MEDIA_TEST_ID } from "@/lib/sentiment3";
import { Fold } from "@/components/ui/fold";
import { NewsSentimentLine } from "@/components/news-sentiment-line";
import { OutsideViews } from "@/components/outside-views";
import { Media6Features } from "@/components/media6-features";
import { viewEvidence } from "@/lib/sentiment5/score";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function Body({ symbol, kind, name }: { symbol: string; kind: "futures" | "fx" | "crypto" | "equity"; name: string }) {
  const load = useServerFn(loadSentiment3);
  const [state, setState] = useState<{ view: S3View | null; unavailable: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    void load({ data: { symbol, kind, name } })
      .then((r) => live && setState(r))
      .catch(() => live && setState({ view: null, unavailable: "The page could not reach the server." }));
    return () => {
      live = false;
    };
  }, [load, symbol, kind, name]);
  if (!state) return <p className="text-xs text-muted">Reading the stored news…</p>;
  if (state.unavailable) return <p className="text-xs text-muted">Not available just now ({state.unavailable}).</p>;
  const m = state.view?.media;
  if (!m) return <p className="text-xs text-muted">The site has no name list for {name}, so no headline can be matched to it.</p>;
  const items = m.picks.length ? m.picks : m.all.filter((i) => i.level === "about").slice(0, 5);
  // sentiment7 (no-lean rule): a market whose headline matching is under the bar shows no tone, no stance per story.
  const noTone = m.tone && !m.tone.shown ? m.tone.line : null;
  return (
    <div data-news-sentiment-fold>
      {state.view?.views && <div className="mb-2"><OutsideViews part={state.view.views} /></div>}
      <NewsSentimentLine score={m.score.score} moves={m.moves} spread={m.spread} worded={m.gate.shown} testId={MEDIA_TEST_ID} compact evidence={state.view ? viewEvidence(state.view) : null} noTone={noTone} />
      {!noTone && <Media6Features features={state.view?.features} compact />}
      {m.stopped && <p className="mt-1 text-xs text-muted" data-news-stopped>{m.stopped}</p>}
      {items.length ? (
        <ul className="mt-2">
          {items.slice(0, 5).map((i) => (
            <li key={i.url} className="border-t border-border py-1.5 first:border-t-0">
              <a href={i.url} target="_blank" rel="noreferrer noopener" className="text-sm underline-offset-2 hover:underline">
                {i.title}
              </a>
              <span className="block text-[11px] text-muted">
                {i.outlet} · {day(i.at)}{noTone ? "" : ` · ${i.stance}`} · matched: {i.levelWhy}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-muted">No stored story is about {name} in the last 37 days. Looked for: {m.lookedFor}</p>
      )}
    </div>
  );
}

export function NewsSentimentFold({ symbol, kind, name }: { symbol: string; kind: "futures" | "fx" | "crypto" | "equity"; name: string }) {
  return (
    <Fold summary="News and sentiment" hint="stored headlines, and their lean where matching is checked" lazy inset>
      <Body symbol={symbol} kind={kind} name={name} />
    </Fold>
  );
}
