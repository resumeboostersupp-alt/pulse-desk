// tabs34: a thin door to hazards-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/hazards-body";

const HazardsPart = lazy(() => import("@/components/hazards-body").then((x) => ({ default: x.Hazards })));
export function Hazards(props: ComponentProps<typeof Body.Hazards>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading hazards" className="min-h-48" />}>
      <HazardsPart {...props} />
    </Suspense>
  );
}
