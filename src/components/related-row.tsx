// tabs2 B (tabs1-review section 3, item 3: "the commonest weakness is a tab that ends in itself"): one row at the foot
// of a page with two to four pages a reader goes to next. The map is src/lib/tabs2-b.ts (RELATED), tested.
import { SiteLink } from "@/components/ui/site-link";
import { pageTitle, type Tab } from "@/lib/nav";
import { relatedOf } from "@/lib/tabs2-b";

export function RelatedRow({ tab }: { tab: string }) {
  const list = relatedOf(tab);
  if (!list.length) return null;
  return (
    <nav aria-label="Related pages" className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-3 text-sm">
      <span className="text-xs uppercase tracking-wider text-muted">Related</span>
      {list.map((t) => (
        <SiteLink key={t} to={{ tab: t as Tab }} className="inline-flex min-h-9 items-center">
          {pageTitle(t as Tab)}
        </SiteLink>
      ))}
    </nav>
  );
}
