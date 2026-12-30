// "What outside sources say" about one event, from stored rows: the SAME component on every event card and on the bet's
// own page (betsmedia2, 2026-12-09). Other crowds asking the same question, the other exchange, and the references the
// site already works out, each with how it maps to this bet: "same question" or "close proxy" and why. A consensus
// line only when at least two independent same-question sources exist. When nothing prices the question it says why,
// for this kind of question, and what was checked. Nothing here asks an outside host, and none of it changes a pick.
import type { OutsideRow, OutsideSummary } from "@/lib/bet-outside/outside-read";
import { Fold } from "@/components/ui/fold";

const pct = (x: number) => (x < 0.01 ? "<1%" : x > 0.99 ? ">99%" : `${Math.round(x * 100)}%`);
const when = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "time not given";
  return new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
};

function RelationBadge({ r }: { r: OutsideRow }) {
  const same = r.relation === "same";
  return (
    <span className={`mr-1.5 inline-block rounded border px-1 py-px align-[1px] text-[10px] font-medium uppercase tracking-wide ${same ? "border-primary/50 text-primary" : "border-border text-muted"}`}>
      {same ? "Same question" : "Proxy"}
    </span>
  );
}

function Row({ r, priceOf, compact = false }: { r: OutsideRow; priceOf?: (outcomeId: string) => number | null; compact?: boolean }) {
  const pairs = r.pairs.slice(0, 4);
  return (
    <li className="py-1.5">
      <p className="leading-snug">
        <RelationBadge r={r} />
        {r.url ? (
          <a href={r.url} target="_blank" rel="noreferrer" className="font-medium hover:text-primary hover:underline">
            {r.sourceName} <span aria-hidden="true" className="text-xs text-muted">↗</span>
          </a>
        ) : (
          <span className="font-medium">{r.sourceName}</span>
        )}
        {r.relation === "same" ? (
          <span>
            {": "}
            {pairs.map((p, i) => {
              const ours = priceOf?.(p.outcomeId) ?? null;
              return (
                <span key={p.outcomeId}>
                  {i > 0 ? "; " : ""}
                  {p.label} <span className="font-mono">{pct(p.chance)}</span>
                  {ours != null && <span className="text-muted"> (here {pct(ours)})</span>}
                </span>
              );
            })}
            {r.pairs.length > pairs.length && <span className="text-muted"> and {r.pairs.length - pairs.length} more</span>}
          </span>
        ) : (
          <span>
            {": "}"{r.question}"{r.chance != null && <> at <span className="font-mono">{pct(r.chance)}</span></>}
          </span>
        )}
      </p>
      {/* uiux3: on a card the row is the source, its figures and their time; why it is here is in the "Why each source is here" fold. */}
      {compact ? (
        <p className="mt-0.5 text-[12px] text-muted" suppressHydrationWarning>
          {r.traders != null ? `${r.traders.toLocaleString("en-US")} traders · ` : ""}figure from {when(r.asOf)}
        </p>
      ) : (
      <p className="mt-0.5 text-[12px] text-muted" suppressHydrationWarning>
        {r.why}
        {r.kind === "crowd" && r.relation === "same" ? `: "${r.question}"` : ""}. {r.note ? `${r.note[0].toUpperCase()}${r.note.slice(1)}` : ""}
        {r.traders != null ? `, ${r.traders.toLocaleString("en-US")} traders` : ""} · figure from {when(r.asOf)}
      </p>
      )}
    </li>
  );
}

/**
 * The stored outside reading. `compact` is the card's form: the line, the top rows and the rest in a fold. `priceOf`
 * gives this exchange's own price for an outcome, set beside a same-question figure.
 */
export function OutsideStored({ outside: o, compact = false, heading, priceOf }: { outside: OutsideSummary | null | undefined; compact?: boolean; heading?: string; priceOf?: (outcomeId: string) => number | null }) {
  if (!o) return null;
  const same = o.rows.filter((r) => r.relation === "same");
  const proxies = o.rows.filter((r) => r.relation === "proxy");
  const top = compact ? [...same.slice(0, 2), ...(same.length ? [] : proxies.slice(0, 1))] : o.rows;
  const rest = o.rows.filter((r) => !top.includes(r));
  return (
    <section aria-label="What outside sources say">
      {heading && <p className="text-xs font-semibold uppercase tracking-wider text-muted">{heading}</p>}
      {/* With nothing found, the reason and what was checked are one paragraph; on a card, the reason alone. */}
      <p className={`mt-0.5 text-[13px] ${o.state === "none" ? "text-muted" : ""}`}>{o.state === "none" && !compact && o.whyNone ? o.whyNone : o.line}</p>
      {/* algo26: a line from before a game's start is said as that, never set beside a price from during it. */}
      {o.past && <p className="mt-1 text-[13px]" data-past-line="">{o.past}</p>}
      {top.length > 0 && (
        <ul className="mt-1 divide-y divide-border text-[13px]">
          {top.map((r, i) => (
            <Row key={`${r.source}-${r.url}-${i}`} r={r} priceOf={priceOf} compact={compact} />
          ))}
        </ul>
      )}
      {compact && top.length > 0 && (
        <Fold summary="Why each source is here" className="-mx-4">
          <ul className="space-y-1 px-4 pb-2 text-[12px] text-muted">
            {top.map((r, i) => (
              <li key={`${r.source}-${r.url}-${i}`}>
                <span className="font-medium text-fg">{r.sourceName}</span>: {r.why}
                {r.kind === "crowd" && r.relation === "same" ? `: "${r.question}"` : ""}. {r.note ? `${r.note[0].toUpperCase()}${r.note.slice(1)}` : ""}
              </li>
            ))}
          </ul>
        </Fold>
      )}
      {rest.length > 0 && (
        <Fold summary={`${rest.length} more outside ${rest.length === 1 ? "source" : "sources"}`} className="-mx-4">
          <ul className="divide-y divide-border px-4 pb-2 text-[13px]">
            {rest.map((r, i) => (
              <Row key={`${r.source}-${r.url}-${i}`} r={r} priceOf={priceOf} />
            ))}
          </ul>
        </Fold>
      )}
      {o.state === "proxy" && o.whyNone && !compact && <p className="mt-1 text-[12px] text-muted">{o.whyNone}</p>}
      {compact ? (
        <p className="mt-1 text-[11px] text-muted">{o.familyLabel}. A related question ("proxy") is a different bet and is never averaged in. Context only, not a signal.</p>
      ) : (
        <p className="mt-1 text-[11px] text-muted" suppressHydrationWarning>
          {o.familyLabel}: an outside figure can come from {o.where.join("; ")}.
          {o.checked.crowdMarkets > 0 ? ` ${o.checked.crowdMarkets.toLocaleString("en-US")} open markets on ${o.checked.crowdSources.join(" and ")} were checked${o.checked.crowdAt ? `, read ${when(o.checked.crowdAt)}` : ""}.` : " The other crowds' markets have not been read yet."}{" "}
          A proxy is a different bet and is never averaged with a same-question figure. Context only: no outside source has yet beaten the price in a test here.
        </p>
      )}
    </section>
  );
}
