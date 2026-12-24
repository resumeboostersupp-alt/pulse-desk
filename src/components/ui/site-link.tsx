import type { ReactNode } from "react";
import { goTo, hrefOf, marketLink, testLink, type GoDetail } from "@/lib/go-event";

/**
 * A link to a page and a place on this site (round 4). A plain click opens it in place; a modified click (new tab,
 * copy link) uses the real address.
 */
export function SiteLink({ to, children, className = "", title }: { to: GoDetail; children: ReactNode; className?: string; title?: string }) {
  return (
    <a
      href={hrefOf(to)}
      title={title}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        goTo(to);
      }}
      className={`underline decoration-border-strong underline-offset-2 hover:text-primary hover:decoration-primary ${className}`}
    >
      {children}
    </a>
  );
}

/** A registered test's id, linked to its entry (verdict and figures) on the Model tab. */
export function TestLink({ id, children, className = "" }: { id: string; children?: ReactNode; className?: string }) {
  return (
    <SiteLink to={testLink(id)} className={className} title={`Open test ${id} on the Model tab`}>
      {children ?? id}
    </SiteLink>
  );
}

/** A ticker, linked to its market page. */
export function TickerLink({ symbol, name, kind = "equity", className = "" }: { symbol: string; name?: string | null; kind?: "equity" | "crypto" | "futures" | "fx"; className?: string }) {
  return (
    <SiteLink to={marketLink(symbol, name, kind)} className={`cell-tap font-mono no-underline ${className}`} title={`Open ${symbol}'s page`}>
      {symbol}
    </SiteLink>
  );
}
