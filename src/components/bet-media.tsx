import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBetReading, type Failed } from "@/lib/bet-media/media.functions";
import type { MediaRead } from "@/lib/bet-media/read";
import { MediaSection } from "@/components/bet-media-sections";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";

const isFailed = (x: unknown): x is Failed => x != null && typeof x === "object" && typeof (x as Failed).failed === "string";

/**
 * What the media is saying about one question, on its own page: the SAME component as the event cards (MediaSection):
 * stories about this question, then labelled background about the people and topic in it, and when both are empty what
 * was searched and which sources would cover it. It reads the database; it
 * no longer runs a news search when the page is opened. Reading for the visitor, not a forecast, and never part of the
 * prediction above it.
 */
export function BetMedia({ venue, questionKey }: { detail?: unknown; venue: string; questionKey: string }) {
  const fetchReading = useServerFn(loadBetReading);
  const [media, setMedia] = useState<MediaRead | Failed | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setMedia(undefined);
    fetchReading({ data: { venue, key: questionKey } })
      .then((m) => live && setMedia(m ?? null))
      .catch(() => live && setMedia({ failed: "The stored coverage could not be read just now." }));
    return () => {
      live = false;
    };
  }, [fetchReading, venue, questionKey, attempt]);
  const shell = (body: ReactNode) => (
    <Panel label="What the media is saying">
      <PanelHeader as="h3" eyebrow="Background · news" title="What the media is saying" />
      {body}
    </Panel>
  );
  if (media === undefined) return shell(<Status kind="loading">Reading the stored coverage of this question…</Status>);
  if (isFailed(media))
    return shell(
      <div className="flex flex-wrap items-center justify-between gap-x-2 pb-3 pr-4 sm:pb-0">
        <Status kind="error">{media.failed}</Status>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-4 min-h-11 rounded-md border border-border px-3 text-sm text-primary hover:bg-surface-2">Try again</button>
      </div>,
    );
  if (!media) return shell(<Status kind="empty">This question is no longer in the stored list.</Status>);
  return shell(
    <div className="px-4 py-3 text-sm sm:px-5">
      <MediaSection media={media} heading={false} />
    </div>,
  );
}
