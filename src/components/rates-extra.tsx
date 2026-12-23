// tabs34: a thin door to rates-extra-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense } from "react";
import { Skeleton } from "@/components/ui/states";

const RatesExtraPart = lazy(() => import("@/components/rates-extra-body").then((x) => ({ default: x.RatesExtra })));
export function RatesExtra() {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading the rates" className="min-h-[100dvh]" />}>
      <RatesExtraPart />
    </Suspense>
  );
}
