// tabs34: a thin door to company-fundamentals-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/company-fundamentals-body";

const CompanyFundamentalsPart = lazy(() => import("@/components/company-fundamentals-body").then((x) => ({ default: x.CompanyFundamentals })));
export function CompanyFundamentals(props: ComponentProps<typeof Body.CompanyFundamentals>) {
  return (
    <Suspense fallback={<Skeleton rows={6} label="Loading the company's figures" className="min-h-48" />}>
      <CompanyFundamentalsPart {...props} />
    </Suspense>
  );
}
