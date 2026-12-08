import { createFileRoute, useLocation } from "@tanstack/react-router";
import { Desk } from "@/components/desk";
import { firstTab } from "@/lib/tab-shell";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  // The address's page is drawn first, on the server as in the browser (stocks round 5): ?tab=exploder never paints Today.
  const search = useLocation({ select: (l) => l.search as Record<string, unknown> });
  return <Desk initialTab={firstTab(search?.tab, search?.s)} />;
}
