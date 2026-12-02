import { useState } from "react";
import type { MarketStatus } from "@/lib/status";

const TONE: Record<MarketStatus["tone"], { box: string; text: string; word: string }> = {
  clear: { box: "border-up/50 bg-up/10", text: "text-up", word: "Uptrend" },
  caution: { box: "border-down/50 bg-down/10", text: "text-down", word: "Below trend" },
  none: { box: "border-border bg-surface-2", text: "text-muted", word: "A description, not a verdict" },
};
const DOT: Record<string, string> = { pass: "bg-up", fail: "bg-down", na: "bg-border" };
/** Where the reading carries no verdict, the lights are plain: filled for above or on, hollow for below or off. */
const PLAIN: Record<string, string> = { pass: "bg-fg", fail: "border border-fg", na: "bg-border" };

/** Where a market stands against the scored checks, at a glance, with the reasons one click away. */
export function StatusStrip({ status, price, format }: { status: MarketStatus; price: number | null; format: (n: number) => string }) {
  const [open, setOpen] = useState(false);
  const tone = TONE[status.tone];
  return (
    <div className={`mb-4 min-w-0 overflow-hidden rounded-xl border ${tone.box}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <p className={`text-xs font-semibold uppercase tracking-wider ${tone.text}`}>Where it stands now · {tone.word}</p>
          <p className="mt-0.5 text-lg font-semibold">{status.headline}</p>
        </div>
        {status.line != null && price != null && (
          <p className="text-right font-mono text-xs text-muted">
            Now {format(price)}
            <span className="block">Trend line {format(status.line)}</span>
          </p>
        )}
      </div>
      <ul className="grid gap-px border-t border-border bg-border sm:grid-cols-3">
        {status.checks.map((check) => (
          <li key={check.id} className="bg-surface px-4 py-2.5">
            <p className="flex items-center gap-2 text-xs uppercase tracking-wider text-muted">
              <span className={`inline-block h-2 w-2 rounded-full ${(status.tone === "none" ? PLAIN : DOT)[check.state]}`} aria-hidden="true" />
              {check.label}
              <span className="sr-only">{check.state === "pass" ? "passes" : check.state === "fail" ? "fails" : "no reading"}</span>
            </p>
            <p className="mt-0.5 text-sm font-medium">{check.short}</p>
            {open && <p className="mt-1 text-sm text-muted">{check.detail}</p>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-border py-1 pl-4 pr-1 text-xs text-muted">
        <span className="py-2">These say where it stands against rules that were scored. None of them predicts the next move, and no rule here has been able to call a single stock a buy.</span>
        <button type="button" onClick={() => setOpen((cur) => !cur)} aria-expanded={open} className="inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium text-primary hover:bg-surface-2">
          {open ? "Hide the reasons" : "Why?"}
        </button>
      </div>
    </div>
  );
}
