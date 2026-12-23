// tabs34: a thin door to insider-filings-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/insider-filings-body";

const InsiderFilingsPart = lazy(() => import("@/components/insider-filings-body").then((x) => ({ default: x.InsiderFilings })));
export function InsiderFilings(props: ComponentProps<typeof Body.InsiderFilings>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading insider filings" className="min-h-48" />}>
      <InsiderFilingsPart {...props} />
    </Suspense>
  );
}
