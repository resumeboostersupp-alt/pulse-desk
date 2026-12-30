import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { isFailed, loadBetOutside, type Failed } from "@/lib/bets.functions";
import type { BetDetail } from "@/lib/bet-detail.server";
import type { OutsideReads } from "@/lib/outside.server";
import type { OutsideRead } from "@/lib/outside/types";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { GROUPS, groupOf, rankReads } from "@/components/ui/read-groups";
import { loadBetOutsideStored, loadBetView } from "@/lib/bet-media/media.functions";
import type { OutsideView } from "@/lib/bet-outside/outside-view";
import type { Voices } from "@/lib/bet-outside/voices";
import { OutsideViewSection } from "@/components/bet-outside-view";
import type { OutsideSummary } from "@/lib/bet-outside/outside-read";
import { OutsideStored } from "@/components/bet-outside-stored";

const pts = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);
/** When a source's figure is from, on the visitor's clock; the source's own text when it is not a time; nothing when it gave none. */
const figureTime = (iso: unknown): string | null => {
  if (typeof iso !== "string" || !iso.trim()) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso.trim().slice(0, 40);
  // A bare date carries no clock time, so none is invented for it.
  return /^\d{4}-\d{2}-\d{2}$/.test(iso.trim()) ? new Date(t).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

export { groupOf };

type Quote = { price: number | null; stored: boolean } | null;

/** One read, one shape: the source as a link, the figure large, one plain line, and the method behind "how". */
function ReadRow({ r, quote }: { r: OutsideRead; quote: Quote }) {
  const price = quote?.price ?? null;
  const hasChance = typeof r.chance === "number" && !!r.chanceFor;
  const gap = price != null && typeof r.chance === "number" ? r.chance - price : null;
  return (
    <li className="px-4 py-3 sm:px-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm font-medium text-fg underline decoration-border underline-offset-2 hover:decoration-fg">
            {r.source}
          </a>
          <p className="text-xs text-muted">{r.label}</p>
          <p className="text-xs text-muted" suppressHydrationWarning>{figureTime(r.asOf) ? `Figure from ${figureTime(r.asOf)}` : "The source gave no time for this figure"}</p>
        </div>
        <p className="max-w-[45%] shrink-0 break-words text-right font-mono text-lg font-semibold leading-tight">{r.value}</p>
      </div>
      {hasChance && (
        <p className="mt-1 text-sm">
          Implies <span className="font-mono">{pts(r.chance as number)} in 100</span> for "{r.chanceFor}"
          {price != null && gap != null ? (
            <span className={Math.abs(gap) >= 0.05 ? "text-fg" : "text-muted"}>
              {" "}against the exchange's {quote?.stored ? "stored " : ""}{pts(price)}{Math.abs(gap) >= 0.05 ? `: ${pts(Math.abs(gap))} ${gap > 0 ? "higher" : "lower"}` : ", about the same"}.
            </span>
          ) : "."}
        </p>
      )}
      <p className="mt-1 text-sm text-muted">{r.detail}</p>
      {r.method && (
        <details className="mt-1">
          <summary className="inline-flex min-h-11 list-none items-center gap-1.5 text-sm text-primary [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="fold-chev">›</span> How
          </summary>
          <p className="text-sm text-muted">{r.method}</p>
        </details>
      )}
    </li>
  );
}

/** One heading: its two most relevant reads, the rest one tap away. */
function Group({ title, blurb, reads, quoteOf }: { title: string; blurb: string; reads: OutsideRead[]; quoteOf: (r: OutsideRead) => Quote }) {
  const [all, setAll] = useState(false);
  // Most relevant first: a read whose chance sits beside one of this question's quoted outcomes, then any read
  // that states a chance, then the rest, each in the readers' own order (readers.ts).
  const ranked = rankReads(reads, (r) => quoteOf(r)?.price != null);
  const shown = all ? ranked : ranked.slice(0, 2);
  const more = ranked.length - 2;
  return (
    <section className="border-t border-border">
      <header className="px-4 pt-3 sm:px-5">
        <h4 className="text-sm font-semibold">
          {title} <span className="font-normal text-muted">· {reads.length}</span>
        </h4>
        <p className="text-xs text-muted">{blurb}</p>
      </header>
      <ul className="divide-y divide-border">
        {shown.map((r, i) => (
          <ReadRow key={`${r.id}-${i}`} r={r} quote={quoteOf(r)} />
        ))}
      </ul>
      {more > 0 && (
        <button type="button" onClick={() => setAll((open) => !open)} aria-expanded={all} className="flex min-h-11 w-full items-center gap-2 border-t border-border px-4 text-left text-sm font-medium text-primary hover:bg-surface-2 sm:px-5">
          <span aria-hidden="true">{all ? "−" : "+"}</span>
          {all ? "Show the top two" : `${more} more`}
        </button>
      )}
    </section>
  );
}

/**
 * What sources outside the exchange say about this question: the options market, futures, other forecasting
 * sites, official forecasts, models. Each is named and linked. Where one implies a chance for an outcome it is
 * set beside the exchange's price. None of it changes the prediction: no outside source has yet passed a test
 * against the price here.
 */
export function BetOutside({ detail, venue, questionKey }: { detail: BetDetail; venue: string; questionKey: string }) {
  const fetchOutside = useServerFn(loadBetOutside);
  const [outside, setOutside] = useState<OutsideReads | Failed | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  // The stored reading (betsmedia2): the same question on other venues, the other exchange, stored references, or why
  // nothing prices this kind of question. It is the same component the event cards show, and it reads stored rows only.
  const fetchStored = useServerFn(loadBetOutsideStored);
  const [stored, setStored] = useState<OutsideSummary | null>(null);
  // The outside view against the market (betsmedia3): the same reading the event card shows, from the same stored rows.
  const fetchView = useServerFn(loadBetView);
  const [view, setView] = useState<{ view: OutsideView; voices: Voices | null } | null>(null);
  useEffect(() => {
    let live = true;
    setStored(null);
    setView(null);
    fetchStored({ data: { venue, key: questionKey } })
      .then((o) => live && setStored(o ?? null))
      .catch(() => undefined);
    fetchView({ data: { venue, key: questionKey } })
      .then((v) => live && setView(v ?? null))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [fetchStored, fetchView, venue, questionKey]);
  const priceOfId = (id: string): number | null => detail.outcomes.find((o) => o.id === id)?.price ?? null;
  const storedBlock = stored || view ? (
    <>
      {stored && (
        <div className="border-t border-border px-4 py-3 text-sm sm:px-5">
          <OutsideStored outside={stored} heading="The same question elsewhere" priceOf={priceOfId} />
        </div>
      )}
      {view && (
        <div className="border-t border-border px-4 py-3 text-sm sm:px-5">
          <OutsideViewSection view={view.view} voices={view.voices} venue={venue} />
        </div>
      )}
    </>
  ) : null;
  useEffect(() => {
    let live = true;
    setOutside(undefined);
    fetchOutside({ data: { venue, key: questionKey } })
      .then((o) => live && setOutside(o ?? null))
      .catch(() => live && setOutside({ failed: "The outside sources could not be read just now." }));
    return () => {
      live = false;
    };
  }, [fetchOutside, venue, questionKey, attempt]);

  // A source this site has stopped reading is named where its figure used to stand, never replaced by an old one.
  const stoppedLines = outside && !isFailed(outside) && Array.isArray(outside.stopped) ? outside.stopped.filter((t) => typeof t === "string") : [];
  const stoppedBlock = stoppedLines.map((t) => <p key={t} className="border-t border-border px-4 py-3 text-xs text-muted sm:px-5">{t}</p>);

  const shell = (body: ReactNode) => (
    <Panel label="What outside sources say">
      <PanelHeader as="h3" eyebrow="Outside sources" title="What outside sources say" />
      {storedBlock}
      {body}
      {stoppedBlock}
    </Panel>
  );
  if (outside === undefined) return shell(<Status kind="loading">Asking outside sources about this question…</Status>);
  if (isFailed(outside))
    return shell(
      <div className="flex flex-wrap items-center justify-between gap-x-2 pb-3 pr-4 sm:pb-0">
        <Status kind="error">{outside.failed}</Status>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-4 min-h-11 rounded-md border border-border px-3 text-sm text-primary hover:bg-surface-2">Try again</button>
      </div>,
    );
  const reads = Array.isArray(outside?.reads) ? outside.reads.filter((r) => r && typeof r.source === "string") : [];
  if (!outside || reads.length === 0) {
    // With a stored reading above, the family's own reason has already been given: the bare count adds nothing.
    if (stored) return shell(stored.state === "none" ? null : <p className="border-t border-border px-4 py-3 text-xs text-muted sm:px-5">The site's other {outside?.asked ?? ""} readers (options, futures, forecasts, models) have no further figure for this question.</p>);
    return shell(<Status kind="empty">{outside ? `None of the ${outside.asked} sources this site reads has a figure for this question.` : "This question is no longer in the stored list."}</Status>);
  }
  // The exchange's figure beside each source is the one this panel shows: live where the exchange answered, else stored.
  const priceOf = (label: string): Quote => {
    const o = detail.outcomes.find((x) => typeof x.outcome === "string" && x.outcome.toLowerCase() === label.toLowerCase());
    return o ? { price: o.price, stored: !detail.live || !o.fresh } : null;
  };
  const quoteOf = (r: OutsideRead): Quote => (typeof r.chance === "number" && r.chanceFor ? priceOf(String(r.chanceFor)) : null);
  const readAt = Date.parse(outside.at);
  const grouped = GROUPS.map((g) => ({ ...g, reads: reads.filter((r) => groupOf(r.id) === g.id) })).filter((g) => g.reads.length > 0);
  return (
    <Panel label="What outside sources say">
      <PanelHeader as="h3" eyebrow="Outside sources" title="What outside sources say">
        {reads.length} reading{reads.length === 1 ? "" : "s"} from the {outside.asked} sources this site asks. None changes the prediction above.
        {outside.kept && Number.isFinite(readAt) && (
          <span className="mt-1 block text-fg" suppressHydrationWarning>
            The sources did not answer just now, so these are what they said at {new Date(readAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.
          </span>
        )}
      </PanelHeader>
      {storedBlock}
      {grouped.map((g) => (
        <Group key={g.id} title={g.title} blurb={g.blurb} reads={g.reads} quoteOf={quoteOf} />
      ))}
      {stoppedBlock}
      <p className="border-t border-border px-4 py-3 text-xs text-muted sm:px-5">
        Each source is matched to this question by its words and may be answering a slightly different one. A gap between a source and the exchange is something to look into, not a finding: none of these sources has yet beaten the exchange's price in a test here, so none changes the prediction above.
      </p>
    </Panel>
  );
}
