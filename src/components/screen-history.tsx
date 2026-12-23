// tabs34: a thin door to screen-history-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/screen-history-body";

const ScreenHistoryPart = lazy(() => import("@/components/screen-history-body").then((x) => ({ default: x.ScreenHistory })));
export function ScreenHistory(props: ComponentProps<typeof Body.ScreenHistory>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading the screen's history" className="min-h-48" />}>
      <ScreenHistoryPart {...props} />
    </Suspense>
  );
}
