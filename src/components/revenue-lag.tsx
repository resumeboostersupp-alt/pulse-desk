// tabs34: a thin door to revenue-lag-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/revenue-lag-body";

const RevenueLagPart = lazy(() => import("@/components/revenue-lag-body").then((x) => ({ default: x.RevenueLag })));
export function RevenueLag(props: ComponentProps<typeof Body.RevenueLag>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading the latest filed revenue" className="min-h-[100dvh]" />}>
      <RevenueLagPart {...props} />
    </Suspense>
  );
}
