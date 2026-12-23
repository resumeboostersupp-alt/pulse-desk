// tabs34: a thin door to holdings-extra-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/holdings-extra-body";

const HoldingsExtraPart = lazy(() => import("@/components/holdings-extra-body").then((x) => ({ default: x.HoldingsExtra })));
export function HoldingsExtra(props: ComponentProps<typeof Body.HoldingsExtra>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading the holdings" className="min-h-48" />}>
      <HoldingsExtraPart {...props} />
    </Suspense>
  );
}
