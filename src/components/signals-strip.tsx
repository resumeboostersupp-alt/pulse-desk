import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSignalsStrip, type StripLoad, type StripRow } from "@/lib/signals/strip.functions";
import { CHIP_WORDS, byVerdict, type StripTab } from "@/lib/signals/registry";
import { isRetired } from "@/lib/holds-up";
import type { EdgeVerdict } from "@/lib/edge-ledger";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { TestLink } from "@/components/ui/site-link";

// The "Signals firing" strip (signals2, 2026-12-08; owner: "keep upgrading our buying signals across all tabs"): one
// row per signal the site computes for this tab, from src/lib/signals/registry.ts. Each says what it fires on, today's
// list where one is kept (only the rows this page shows, when the page passes them), and its after-cost verdict chip
// with a link to its test. A signal with "no edge" is folded as context, never listed as a pick. No orders or advice.
// Retirement rule (nextlevel bet 12, owner yes 2026-12-14; holds-up.ts isRetired): a signal whose registered test failed
// ("no edge") is RETIRED: it sits in the "Retired" fold with its test link and shows no firing list, so it is never
// read as a lean. Proof's "What holds up" lists every retired signal and the pages it was on.

const TONE: Record<EdgeVerdict, PillTone> = { "real edge after costs": "up", "edge before costs only": "accent", "not yet testable": "muted", "no edge": "muted" };
const SHOW = 8;

export function VerdictChip({ verdict, title, chip }: { verdict: EdgeVerdict; title?: string; /** Words in place of the verdict's own: a passed size forecast. */ chip?: string | null }) {
  return (
    <Pill tone={chip ? "accent" : TONE[verdict]} dot={verdict === "real edge after costs"} title={title ?? `After trading costs: ${verdict}`}>
      {chip ?? CHIP_WORDS[verdict]}
    </Pill>
  );
}

/** What fires on the rows shown: the board's list cut to `shown` when the page passes its rows. */
export function firingOnShown(row: Pick<StripRow, "firing">, shown: ReadonlySet<string> | null): { symbols: string[]; of: number | null } | null {
  if (!row.firing) return null;
  const all = row.firing.symbols.map((s) => s.symbol.toUpperCase());
  if (!shown) return { symbols: all, of: row.firing.total };
  return { symbols: all.filter((s) => shown.has(s)), of: null };
}

function Row({ r, shown, page, retired = false }: { r: StripRow; shown: ReadonlySet<string> | null; page: ReadonlyMap<string, readonly string[]> | null; retired?: boolean }) {
  const hit = retired ? null : firingOnShown(r, shown);
  const pageHit = !retired && r.pageFiring ? page?.get(r.id) ?? null : null;
  const syms = hit?.symbols ?? (pageHit ? [...pageHit] : null);
  return (
    <li className="flex flex-col gap-1 border-b border-border py-2 last:border-b-0 sm:flex-row sm:items-start sm:gap-3">
      <div className={`shrink-0 ${r.chip ? "sm:w-52" : "sm:w-36"}`}><VerdictChip verdict={r.verdict} title={r.line} chip={r.chip} /></div>
      <div className="min-w-0 flex-1 text-sm">
        <p>
          <span className="font-medium">{r.name}</span>
          <span className="text-muted"> · fires on {r.firesOn}; horizon {r.horizon}</span>
        </p>
        <p className="text-xs text-muted">
          {retired ? (
            "Retired: its registered test failed, so it is not shown as a lean on any page."
          ) : syms && syms.length ? (
            <>
              Firing{shown ? " on rows shown" : ""}: <span className="font-mono text-fg">{syms.slice(0, SHOW).join(", ")}</span>
              {syms.length > SHOW ? ` and ${syms.length - SHOW} more` : ""}
              {hit?.of != null && hit.of > syms.length ? ` (${hit.of} in full)` : ""}
            </>
          ) : syms ? (
            shown ? "None of the rows shown." : r.firing?.emptyNote ?? "Nothing today."
          ) : r.pageFiring ? (
            "Marked on the rows below where the page reads it."
          ) : (
            r.firingWhy ?? "No daily list kept."
          )}
          {r.firing?.asOf ? ` As of ${r.firing.asOf}.` : ` Data as of ${r.asOf}.`}
        </p>
        <p className="text-xs text-muted">
          After costs: {r.line} {r.from === "registered test" ? "(read from its registered test; the edge ledger has no row for it) " : ""}
          <TestLink id={r.testId} className="font-mono text-[11px]">test</TestLink>
          {r.family ? <span> · family {r.family}, to be judged together (BH q = 0.10 across all 25, not yet applied while most are unscored)</span> : null}
        </p>
      </div>
    </li>
  );
}

/**
 * The strip. `symbols`: the rows the page shows (upper-case tickers), so the board's lists are cut to them; omit to show
 * the whole list. `page`: signals the page marks itself (registry id → the symbols it marks).
 */
export function SignalsStrip({ tab, symbols, page }: { tab: StripTab; symbols?: readonly string[] | null; page?: ReadonlyMap<string, readonly string[]> | null }) {
  const load = useServerFn(loadSignalsStrip);
  const [state, setState] = useState<StripLoad | null>(null);
  useEffect(() => {
    let live = true;
    setState(null);
    load({ data: { tab } })
      .then((s) => live && setState(s))
      .catch((e: unknown) => live && setState({ view: null, unavailable: e instanceof Error ? e.message : "The strip could not be read." }));
    return () => {
      live = false;
    };
  }, [tab, load]);
  const shown = useMemo(() => (symbols && symbols.length ? new Set(symbols.map((s) => s.toUpperCase())) : null), [symbols]);
  const rows = state?.view ? byVerdict(state.view.rows) : [];
  const lead = rows.filter((r) => !isRetired(r.verdict));
  const context = rows.filter((r) => isRetired(r.verdict));
  const real = rows.filter((r) => r.verdict === "real edge after costs").length;
  return (
    <section aria-label="Signals firing" data-signals-strip={tab} className="card mb-4">
      <Fold
        hintLine
        lazy
        summary={`Signals firing on this page (${rows.length || "–"})`}
        hint={!state ? "reading…" : state.unavailable ? state.unavailable : real ? `${real} with an edge after costs` : "none has shown an edge after costs yet"}
      >
        {!state ? (
          <p className="text-muted">Reading the signal list…</p>
        ) : !state.view ? (
          <p className="text-muted">{state.unavailable}</p>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted">
              Every signal the site computes for this page, with its verdict after realistic trading costs (the edge ledger). Only a real edge after costs would be shown as a pick{real ? "" : "; none here has one yet"}. Not advice.
            </p>
            {lead.length ? (
              <ul>{lead.map((r) => <Row key={r.id} r={r} shown={shown} page={page ?? null} />)}</ul>
            ) : (
              <p className="text-muted">No signal here is above "no edge" yet.</p>
            )}
            {context.length ? (
              <Fold summary={`Retired (${context.length})`} hint="failed their registered tests: no lean shown, test linked" inset className="mt-2">
                <ul>{context.map((r) => <Row key={r.id} r={r} shown={shown} page={page ?? null} retired />)}</ul>
              </Fold>
            ) : null}
          </>
        )}
      </Fold>
    </section>
  );
}
