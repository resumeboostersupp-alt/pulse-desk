import { createFileRoute, useLocation } from "@tanstack/react-router";
import { Desk } from "@/components/desk";
import { firstTab } from "@/lib/tab-shell";
import { movedView } from "@/lib/page-views";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  // The address's page is drawn first, on the server as in the browser (stocks round 5): ?tab=exploder never paints Today.
  const search = useLocation({ select: (l) => l.search as Record<string, unknown> });
  // tabs21: and the address's sub-tab (?v=), so the first paint is the asked part, not the tab's default swapped out at
  // hydration (Stocks › Catalysts painted the 79,722 px price table first: 0.68-0.76 of layout shift, live check of 3b3698d7).
  const first = firstTab(search?.tab, search?.s);
  const view = typeof search?.v === "string" ? search.v : null;
  // tabs37: a sub-tab that moved to another page (?tab=record&v=edge, now Tests › Do we have an edge?) is drawn on its
  // new page from the first paint. Drawn first on the old page, the address effect rewrote it to the old page without
  // the sub-tab and then to ?tab=report (live check "moved:record/edge": the page stayed at ?tab=report).
  const moved = movedView(first, view);
  return <Desk initialTab={moved?.tab ?? first} initialView={moved?.v ?? view} />;
}
