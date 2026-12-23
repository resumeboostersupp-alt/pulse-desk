// tabs34: a thin door to halts-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/halts-body";

const HaltsPart = lazy(() => import("@/components/halts-body").then((x) => ({ default: x.Halts })));
export function Halts(props: ComponentProps<typeof Body.Halts>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading trading halts" className="min-h-48" />}>
      <HaltsPart {...props} />
    </Suspense>
  );
}
