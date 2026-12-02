import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBetMedia } from "@/lib/bets.functions";
import { leaderOf } from "@/lib/bets";
import type { BetDetail } from "@/lib/bet-detail.server";
import type { MediaRead } from "@/lib/bet-media";

const ago = (iso: string) => {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

/**
 * What news outlets have printed about this question in the last two weeks, set beside what the price says.
 * It is a count of headlines, read by matching words: reading for the visitor, not a forecast, and never part of
 * the prediction above it.
 */
export function BetMedia({ detail, venue, questionKey }: { detail: BetDetail; venue: string; questionKey: string }) {
  const fetchMedia = useServerFn(loadBetMedia);
  const [media, setMedia] = useState<MediaRead | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setMedia(undefined);
    fetchMedia({ data: { venue, key: questionKey } })
      .then((m) => live && setMedia(m))
      .catch(() => live && setMedia(null));
    return () => {
      live = false;
    };
  }, [fetchMedia, venue, questionKey]);

  if (media === undefined) return <p className="rounded-lg border border-border px-4 py-3 text-xs text-muted">Looking for what the media is saying about this…</p>;
  if (!media || media.found === 0) return <p className="rounded-lg border border-border px-4 py-3 text-xs text-muted">What the media is predicting: no headlines about this question were found in the last two weeks.</p>;

  const lead = leaderOf(detail.outcomes, detail.exclusive);
  const top = media.named[0];
  const favourite = lead?.named ? lead.label : null;
  const same = top && favourite ? top.label.toLowerCase() === favourite.toLowerCase() : null;
  return (
    <div className="rounded-lg border border-border bg-surface px-4 py-3">
      <p className="text-[11px] uppercase tracking-wider text-muted">What the media is predicting</p>
      {top ? (
        <p className="mt-0.5 text-sm">
          {/* The list is ranked by headlines that make a call first, so the leader is "named most" only when none makes a call. */}
          <span className="font-medium">{top.label}</span> {top.calls > 0 ? `is the outcome most named in headlines that make a call (words like "favored", "expected", "leads"): ${top.calls}, out of ${top.headlines} of the ${media.found} headlines in the last ${media.days} days that name it` : `is the outcome headlines name most: ${top.headlines} of ${media.found} in the last ${media.days} days`}.{" "}
          {same === true ? "That is also the price's favourite." : same === false && favourite ? `The price's favourite is ${favourite}, so the coverage and the money point at different outcomes.` : ""}
        </p>
      ) : (
        <p className="mt-0.5 text-sm">
          {media.found} headlines from {media.outlets} outlets in the last {media.days} days. {media.likely + media.unlikely === 0 ? "None uses a word that says which way it will go." : `${media.likely} use words that say it is likely ("expected to", "set to", "likely") and ${media.unlikely} words that say it is not ("unlikely", "won't", "doubt").`}
        </p>
      )}
      {media.named.length > 1 && (
        <p className="mt-1 text-xs text-muted">
          Then: {media.named.slice(1).map((n) => `${n.label} (${n.headlines}${n.calls ? `, ${n.calls} calls` : ""})`).join(", ")}.
        </p>
      )}
      <ul className="mt-2 space-y-1 text-xs">
        {media.headlines.map((h) => (
          <li key={h.url}>
            <a href={h.url} target="_blank" rel="noreferrer" className="hover:underline">
              {h.title}
            </a>{" "}
            <span className="text-muted" suppressHydrationWarning>
              {h.outlet}, {ago(h.date)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted">
        Headlines from a public news search, matched to this question by its words, so some may be about something else. Being named often is attention, not a forecast. Whether coverage predicts outcomes better than the price has not been tested here, so it does not change the prediction above.
      </p>
    </div>
  );
}
