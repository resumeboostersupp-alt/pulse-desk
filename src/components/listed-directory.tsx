// tabs34: a thin door to listed-directory-body.tsx, so this part (drawn on one tab) is fetched when its tab draws it,
// not in every page's first load. Its own code, words and tests live in the body file.
import { lazy, Suspense, type ComponentProps } from "react";
import { Skeleton } from "@/components/ui/states";
import type * as Body from "@/components/listed-directory-body";

const ListedDirectoryPart = lazy(() => import("@/components/listed-directory-body").then((x) => ({ default: x.ListedDirectory })));
export function ListedDirectory(props: ComponentProps<typeof Body.ListedDirectory>) {
  return (
    <Suspense fallback={<Skeleton rows={8} label="Loading the listed directory" className="min-h-48" />}>
      <ListedDirectoryPart {...props} />
    </Suspense>
  );
}
