import { useEffect } from "react";
import { usePageView } from "@/components/ui/page-views";
import { ALL_VIEW } from "@/lib/page-views";
import { docTitle } from "@/lib/uiux8/wayfinding";
import type { Tab } from "@/lib/nav";

/**
 * uiux8: the browser tab and the history name the page the way the breadcrumb does, the most specific part first
 * ("Opportunities · Both exchanges · Bets · Pulse Desk"; a market page: "AAPL · Apple · Pulse Desk"). Drawn inside the
 * page's sub-tab provider so the open sub-tab is part of the name. Draws nothing.
 */
export function DocTitle({ tab, market }: { tab: Tab; market: string | null }) {
  const { views, active } = usePageView();
  const view = views.length && active !== ALL_VIEW ? (views.find((v) => v.key === active)?.label ?? null) : null;
  const want = docTitle(tab, { view, market });
  useEffect(() => {
    document.title = want;
  }, [want]);
  return null;
}
