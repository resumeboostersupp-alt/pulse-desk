import type { ReactNode } from "react";

export type PillTone = "up" | "down" | "accent" | "muted" | "warn";

const LOOK: Record<PillTone, { edge: string; dot: string }> = {
  up: { edge: "border-up/50 text-up", dot: "bg-up" },
  down: { edge: "border-down/50 text-down", dot: "bg-down" },
  accent: { edge: "border-primary/50 text-primary", dot: "bg-primary" },
  muted: { edge: "border-border text-muted", dot: "bg-muted" },
  // audit17: amber, for a state that is held by a standing decision (never a failure, never a pass).
  warn: { edge: "border-warn/50 text-warn", dot: "bg-warn" },
};

/**
 * The one badge style: a rounded outline in a tone, with an optional dot so the tone does not rest on colour alone.
 * Round 3: one size, never wraps ("Rule: / out" broke onto two lines), and a fixed minimum width so a row of pills lines up.
 */
export function Pill({ tone = "muted", dot = false, children, title }: { tone?: PillTone; dot?: boolean; children: ReactNode; title?: string }) {
  const look = LOOK[tone];
  return (
    <span title={title} className={`pill inline-flex min-w-[4.5rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium leading-5 ${look.edge}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${look.dot}`} aria-hidden="true" />}
      {children}
    </span>
  );
}
