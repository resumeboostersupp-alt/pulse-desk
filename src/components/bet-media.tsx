import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { isFailed, loadBetMedia, type Failed } from "@/lib/bets.functions";
import { leaderOf } from "@/lib/bets";
import type { BetDetail } from "@/lib/bet-detail.server";
import type { MediaRead } from "@/lib/bet-media";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import type { ReactNode } from "react";

const ago = (iso: string) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "date not given";
  const days = Math.floor((Date.now() - t) / 86400000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

/** A count that may be missing from an older stored answer: never NaN or undefined on the page. */
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-US") : "–");
/** The day a headline was printed, e.g. "Dec 2"; nothing when the feed gave no date. */
const day = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString([], { month: "short", day: "numeric" }) : "";
};
/** When the news search was read, on the visitor's clock. */
const readAt = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? `at ${new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : "at a time that was not kept";
};

/**
 * What news outlets have printed about this question in the last two weeks, set beside what the price says.
 * It is a count of headlines, read by matching words: reading for the visitor, not a forecast, and never part of
 * the prediction above it.
 */
export function BetMedia({ detail, venue, questionKey }: { detail: BetDetail; venue: string; questionKey: string }) {
  const fetchMedia = useServerFn(loadBetMedia);
  const [media, setMedia] = useState<MediaRead | Failed | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setMedia(undefined);
    fetchMedia({ data: { venue, key: questionKey } })
      .then((m) => live && setMedia(m ?? null))
      .catch(() => live && setMedia({ failed: "The news search could not be read just now." }));
    return () => {
      live = false;
    };
  }, [fetchMedia, venue, questionKey, attempt]);

  const shell = (body: ReactNode) => (
    <Panel label="What the media is predicting">
      <PanelHeader as="h3" eyebrow="Background · news" title="What the media is predicting" />
      {body}
    </Panel>
  );
  if (media === undefined) return shell(<Status kind="loading">Looking for what the media is saying about this…</Status>);
  if (isFailed(media))
    return shell(
      <div className="flex flex-wrap items-center justify-between gap-x-2 pb-3 pr-4 sm:pb-0">
        <Status kind="error">{media.failed}</Status>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-4 min-h-11 rounded-md border border-border px-3 text-sm text-primary hover:bg-surface-2">Try again</button>
      </div>,
    );
  // null is the news search not answering with nothing found before, which is not the same as no headlines.
  if (!media) return shell(<Status kind="empty">The news search did not answer, so nothing can be said about coverage right now.</Status>);
  if (media.found === 0) return shell(<Status kind="empty">No headlines about this question were found in the last two weeks.</Status>);

  const lead = leaderOf(detail.outcomes, detail.exclusive);
  const named = Array.isArray(media.named) ? media.named : [];
  const headlines = Array.isArray(media.headlines) ? media.headlines : [];
  const top = named[0];
  const favourite = lead?.named ? lead.label : null;
  const same = top && favourite ? top.label.toLowerCase() === favourite.toLowerCase() : null;
  return (
    <Panel label="What the media is predicting">
      <PanelHeader as="h3" eyebrow="Background · news" title="What the media is predicting">
        {media.found} headline{media.found === 1 ? "" : "s"} in the last {media.days} days. Attention, not a forecast.
      </PanelHeader>
      <div className="px-4 py-3 sm:px-5">
        {top ? (
          <p className="text-sm">
            {/* The list is ranked by headlines that make a call first, so the leader is "named most" only when none makes a call. */}
            <span className="font-medium">{top.label}</span> {top.calls > 0 ? `is the outcome most named in headlines that make a call (words like "favored", "expected", "leads"): ${top.calls}, out of ${top.headlines} of the ${media.found} headlines in the last ${media.days} days that name it` : `is the outcome headlines name most: ${top.headlines} of ${media.found} in the last ${media.days} days`}.{" "}
            {same === true ? "That is also the price's favourite." : same === false && favourite ? `The price's favourite is ${favourite}, so the coverage and the money point at different outcomes.` : ""}
          </p>
        ) : (
          <p className="text-sm">
            {media.found} headlines from {media.outlets} outlets in the last {media.days} days. {media.likely + media.unlikely === 0 ? "None uses a word that says which way it will go." : `${media.likely} use words that say it is likely ("expected to", "set to", "likely") and ${media.unlikely} words that say it is not ("unlikely", "won't", "doubt").`}
          </p>
        )}
        {named.length > 1 && (
          <p className="mt-1 text-sm text-muted">
            Then: {named.slice(1).map((n) => `${n.label} (${n.headlines}${n.calls ? `, ${n.calls} calls` : ""})`).join(", ")}.
          </p>
        )}
        <p className="mt-1 text-sm text-muted" suppressHydrationWarning>
          The counts: {num(media.found)} {media.found === 1 ? "headline" : "headlines"} from {num(media.outlets)} {media.outlets === 1 ? "outlet" : "outlets"}; {num(media.likely)} use words that say it is likely ("expected to", "set to", "likely") and {num(media.unlikely)} words that say it is not ("unlikely", "won't", "doubt"). The news search was read {readAt(media.at)}{headlines.length ? `; the ${headlines.length === 1 ? "headline" : `${headlines.length} headlines`} below ${headlines.length === 1 ? "is" : "are"} from that read` : ""}.
        </p>
      </div>
      {headlines.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {headlines.map((h, i) => (
            <li key={`${h.url}-${i}`}>
              <a href={h.url} target="_blank" rel="noreferrer" className="block min-h-11 px-4 py-2 text-sm hover:bg-surface-2 sm:px-5">
                {h.call === true && <span className="mr-1.5 rounded bg-surface-2 px-1.5 py-0.5 text-xs text-muted" title='This headline uses a forecasting word such as "favored", "expected" or "likely"'>makes a call</span>}
                <span className="text-fg">{h.title}</span>{" "}
                <span className="text-xs text-muted" suppressHydrationWarning>
                  {h.outlet}, printed {ago(h.date)}{day(h.date) ? ` (${day(h.date)})` : ""}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-border px-4 py-3 text-xs text-muted sm:px-5">
        Headlines from a public news search, matched to this question by its words, so some may be about something else. "Makes a call" marks a headline that uses a forecasting word; it is a word match, not a judgement of what the article says. Being named often is attention, not a forecast. Whether coverage predicts outcomes better than the price has not been tested here, so it does not change the prediction above.
      </p>
    </Panel>
  );
}
