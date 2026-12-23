// tabs34: a thin door to crypto-mood-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/crypto-mood-body";

const CryptoMoodPart = lazy(() => import("@/components/crypto-mood-body").then((x) => ({ default: x.CryptoMood })));
export function CryptoMood(props: ComponentProps<typeof Body.CryptoMood>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading crypto mood and fund flows" className="min-h-48" />}>
      <CryptoMoodPart {...props} />
    </Suspense>
  );
}
