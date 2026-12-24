import { useEffect, useState } from "react";
import { Analytics } from "@vercel/analytics/react";
import { isQuietView, quietOffHref } from "@/lib/quiet-view";

// weak1 (W1): the quiet view's one line, bottom right. Drawn after the first paint only (the server never knows the
// session store), so the server's HTML and the first client render agree.
export function QuietNote() {
  const [off, setOff] = useState<string | null>(null);
  useEffect(() => {
    if (isQuietView()) setOff(quietOffHref(window.location.pathname, window.location.search));
  }, []);
  if (!off) return null;
  // tabs36: on a phone the note was two lines over the last line of the page above the bottom bar (key shot
  // quiet-today@phone, run 51329525211). A phone now gets one short line, and a spacer of the same height at the end of
  // the page, so the last line can always be scrolled clear of it. The full sentence stays the note's title on a phone.
  // tabs38: below the computer width the note no longer floats over the right end of a row (key shot quiet-today@phone,
  // runs 51425063224 and 51508659654: over a "LEANS UP strong" row); it is a full-width strip resting on the bottom bar,
  // the bar's own colour and border, so it reads as part of the bar. The computer width keeps the corner pill.
  return (
    <>
      <div aria-hidden="true" data-quiet-spacer="" className="h-10 lg:hidden" />
      <p
        data-quiet-note
        title="Quiet view: no live streams; prices are the site's own reads."
        className="fixed inset-x-0 bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] z-50 whitespace-nowrap border-t border-border bg-surface/95 px-2 py-0.5 text-center text-[11px] text-muted backdrop-blur lg:inset-x-auto lg:bottom-2 lg:right-2 lg:rounded-md lg:border lg:bg-bg/90 lg:text-left lg:shadow-sm"
      >
        <span className="sm:hidden">Quiet view, no live streams. </span>
        <span className="max-sm:hidden">Quiet view: no live streams; prices are the site's own reads. </span>
        <a href={off} className="underline underline-offset-2 hover:text-fg">
          End
        </a>
      </p>
    </>
  );
}

/**
 * Vercel Web Analytics (owner 2026-12-14: page views only), drawn after the first paint and only outside the quiet view:
 * a quiet load is the desk's own check, not a visitor, and it asks for no analytics script at all (in development that
 * script comes from another host).
 */
export function SiteAnalytics() {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(!isQuietView()), []);
  return on ? <Analytics /> : null;
}
