/**
 * tabs29: a tab's first sentence (src/lib/tab-leads.ts): the visitor's question answered from figures the page holds.
 * `hold` keeps its place while they are read, so it never pushes the page down when it lands; a lead that arrives
 * together with the block it opens needs none.
 */
export function TabLead({ text, hold = false, className = "" }: { text: string | null; hold?: boolean; className?: string }) {
  if (!text && !hold) return null;
  return (
    <p data-tab-lead="" aria-hidden={text ? undefined : true} className={`max-w-5xl text-base font-medium leading-snug text-fg ${hold ? "min-h-[6.875rem] sm:min-h-[2.75rem]" : ""} ${className}`} suppressHydrationWarning>
      {text}
    </p>
  );
}
