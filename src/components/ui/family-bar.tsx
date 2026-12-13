import { familyOf, type Tab } from "@/lib/nav";

/**
 * The part row of a merged tab (tabs1, owner 2026-12-13: "Yes merge all the tabs"): Bets shows Kalshi, Polymarket and
 * Both exchanges; Proof shows What passed, Tests and How the model works; and so on (src/lib/nav.ts TAB_FAMILIES). It
 * sits above the page and wraps it: each part is still its own page with its own id, address and sub-tabs, untouched.
 * Nothing shows on a page that is not part of a family.
 */
export function FamilyBar({ tab, onGo }: { tab: Tab; onGo: (tab: Tab) => void }) {
  const family = familyOf(tab);
  if (!family) return null;
  return (
    <nav aria-label={`${family.label}: parts`} data-family={family.host} className="mb-4 flex flex-wrap items-center gap-2">
      <span className="t-label shrink-0">{family.label}</span>
      <div className="no-scrollbar flex min-w-0 max-w-full gap-0.5 overflow-x-auto rounded-lg border border-border bg-surface p-0.5">
        {family.parts.map((part) => {
          const on = part.tab === tab;
          return (
            <button
              key={part.tab}
              type="button"
              data-part={part.tab}
              onClick={() => !on && onGo(part.tab)}
              aria-current={on ? "page" : undefined}
              className={`min-h-11 shrink-0 whitespace-nowrap rounded-md px-3 text-sm sm:min-h-8 ${on ? "bg-surface-3 font-medium text-fg shadow-[inset_0_-2px_0_var(--color-primary)]" : "text-muted hover:bg-surface-2 hover:text-fg"}`}
            >
              {part.label}
            </button>
          );
        })}
      </div>
      {family.note ? <p className="w-full text-xs text-muted">{family.note}</p> : null}
    </nav>
  );
}
