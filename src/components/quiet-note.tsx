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
  return (
    <p
      data-quiet-note
      className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-2 z-50 rounded-md lg:bottom-2 border border-border bg-bg/90 px-2 py-1 text-[11px] text-muted shadow-sm backdrop-blur"
    >
      Quiet view: no live streams; prices are the site's own reads.{" "}
      <a href={off} className="underline underline-offset-2 hover:text-fg">
        End
      </a>
    </p>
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
