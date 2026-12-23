// tabs34: a thin door to entry-spread-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/entry-spread-body";

const EntrySpreadPart = lazy(() => import("@/components/entry-spread-body").then((x) => ({ default: x.EntrySpread })));
export function EntrySpread(props: ComponentProps<typeof Body.EntrySpread>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading the entry spread table" className="min-h-48" />}>
      <EntrySpreadPart {...props} />
    </Suspense>
  );
}
