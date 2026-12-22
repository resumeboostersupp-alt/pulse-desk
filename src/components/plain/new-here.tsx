// "New here? Start with these five things" (plain reading stage C): a short guide at the top of Today for a first
// visit. It can be closed, and stays closed in this browser; the steps live in src/lib/plain/new-here.ts.
import { useEffect, useState } from "react";
import { NEW_HERE, NEW_HERE_CLOSED_ATTR, NEW_HERE_KEY, newHereShown } from "@/lib/plain/new-here";
import { SiteLink } from "@/components/ui/site-link";

export function NewHere() {
  // tabs15: drawn by the server for everyone, so nothing under it moves when the page's script starts. A visitor who
  // closed it is hidden before the first paint by the head script (NEW_HERE_HEAD_SCRIPT) and the stylesheet; after
  // the first paint the stored choice also removes it from the page.
  const [shown, setShown] = useState(true);
  useEffect(() => {
    try {
      setShown(newHereShown(window.localStorage.getItem(NEW_HERE_KEY)));
    } catch {
      setShown(true);
    }
  }, []);
  if (!shown) return null;
  const close = () => {
    try {
      window.localStorage.setItem(NEW_HERE_KEY, "closed");
    } catch {
      // A browser that refuses storage still hides it for this visit.
    }
    document.documentElement.setAttribute(NEW_HERE_CLOSED_ATTR, "");
    setShown(false);
  };
  // uiux3: one line, closed, on the first screen. Open, the five steps filled a phone's whole first screen (812 px) and a
  // third of a wide one, so Today's answer ("Signals today") started below the fold for every first visit (live check
  // after tabs31, today/now). The steps and the note are unchanged inside; the summary is one line at every width, so
  // nothing under it moves when the page's script runs.
  return (
    <section aria-labelledby="new-here-title" className="mb-4 rounded-lg border border-primary/40 bg-surface px-4 py-1" data-new-here="">
      <details>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          <span aria-hidden="true" className="fold-chev text-muted">›</span>
          <h2 id="new-here-title" className="min-w-0 flex-1 text-sm font-semibold">New here? Start with these five things</h2>
        </summary>
        <ol className="mt-1 list-decimal space-y-2 pl-5 text-sm">
          {NEW_HERE.map((s) => (
            <li key={s.title}>
              <span className="font-medium">{s.title}.</span> {s.what} <span className="text-muted">{s.why}</span>{" "}
              <SiteLink to={{ tab: s.tab }} className="whitespace-nowrap text-primary">
                {s.link} →
              </SiteLink>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-xs text-muted">Nothing on this site is advice. It does not know your money, your goals or your risk.</p>
        <button type="button" onClick={close} className="mb-2 mt-1 min-h-11 text-xs text-muted hover:text-fg">
          Close this guide
        </button>
      </details>
    </section>
  );
}
