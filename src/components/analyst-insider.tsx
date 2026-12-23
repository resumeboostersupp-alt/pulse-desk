// tabs34: a thin door to analyst-insider-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/analyst-insider-body";

const AnalystInsiderPart = lazy(() => import("@/components/analyst-insider-body").then((x) => ({ default: x.AnalystInsider })));
export function AnalystInsider(props: ComponentProps<typeof Body.AnalystInsider>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading analysts and insiders" className="min-h-48" />}>
      <AnalystInsiderPart {...props} />
    </Suspense>
  );
}
