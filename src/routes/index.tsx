import { createFileRoute, useLocation } from "@tanstack/react-router";
import { Desk } from "@/components/desk";
import { firstTab } from "@/lib/tab-shell";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  // The address's page is drawn first, on the server as in the browser (stocks round 5): ?tab=exploder never paints Today.
  const search = useLocation({ select: (l) => l.search as Record<string, unknown> });
  // tabs21: and the address's sub-tab (?v=), so the first paint is the asked part, not the tab's default swapped out at
  // hydration (Stocks › Catalysts painted the 79,722 px price table first: 0.68-0.76 of layout shift, live check of 3b3698d7).
  return <Desk initialTab={firstTab(search?.tab, search?.s)} initialView={typeof search?.v === "string" ? search.v : null} />;
}
