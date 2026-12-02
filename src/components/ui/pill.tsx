import type { ReactNode } from "react";

export type PillTone = "up" | "down" | "accent" | "muted";

const LOOK: Record<PillTone, { edge: string; dot: string }> = {
  up: { edge: "border-up/50 text-up", dot: "bg-up" },
  down: { edge: "border-down/50 text-down", dot: "bg-down" },
  accent: { edge: "border-primary/50 text-primary", dot: "bg-primary" },
  muted: { edge: "border-border text-muted", dot: "bg-muted" },
};

/** The one badge style: a rounded outline in a tone, with an optional dot so the tone does not rest on colour alone. */
export function Pill({ tone = "muted", dot = false, children, title }: { tone?: PillTone; dot?: boolean; children: ReactNode; title?: string }) {
  const look = LOOK[tone];
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${look.edge}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${look.dot}`} aria-hidden="true" />}
      {children}
    </span>
  );
}
