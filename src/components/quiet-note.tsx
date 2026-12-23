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
  return (
    <>
      <div aria-hidden="true" data-quiet-spacer="" className="h-10 lg:hidden" />
      <p
        data-quiet-note
        title="Quiet view: no live streams; prices are the site's own reads."
        className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] right-2 z-50 whitespace-nowrap rounded-md lg:bottom-2 border border-border bg-bg/90 px-2 py-0.5 text-[11px] text-muted shadow-sm backdrop-blur"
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
