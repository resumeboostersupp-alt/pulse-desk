// algo23: the cheap-Yes test's result, beside any lean to a Yes priced 2 to 20 in 100 (src/lib/algo23/cheap-line.ts).
// Nothing is drawn for a No, or for a Yes at any other price.
import { cheapLimits, cheapRead, cheapYesLine } from "@/lib/algo23/cheap-line";

export function CheapYesLine({ className = "", ...x }: { venue: string; side: string | null | undefined; price: number | null | undefined; pair?: boolean; className?: string }) {
  const line = cheapYesLine(x);
  if (!line) return null;
  return (
    <span className={`block text-xs ${className}`} data-cheap-yes="" title={`Test ${cheapRead.id}, read once on ${cheapRead.on}.`}>
      <span className="text-warn">{line}</span> <span className="text-muted">{cheapLimits}</span>
    </span>
  );
}
