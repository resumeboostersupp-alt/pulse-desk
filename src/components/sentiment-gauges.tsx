// tabs34: a thin door to sentiment-gauges-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/sentiment-gauges-body";

const SentimentGaugesPart = lazy(() => import("@/components/sentiment-gauges-body").then((x) => ({ default: x.SentimentGauges })));
export function SentimentGauges(props: ComponentProps<typeof Body.SentimentGauges>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading market sentiment gauges" className="min-h-48" />}>
      <SentimentGaugesPart {...props} />
    </Suspense>
  );
}

