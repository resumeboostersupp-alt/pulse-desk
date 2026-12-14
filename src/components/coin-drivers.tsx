import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { when } from "@/components/feed-panel";
import { loadCoinDriversView, loadCoinDriverStripView, type CoinDriversView } from "@/lib/crypto-drivers.functions";
import { coinOf } from "@/lib/coin-flow";
import { CONTEXT, DASH, stripSummary, type DriverCard, type StripItem, type Tag } from "@/lib/coin-drivers";
import { fmtSignedPct } from "@/components/ui/format";

// "What's pushing this coin" (owner 2026-12-06: the ten crypto price drivers on every coin): one card per driver with
// its readings, source and read time, the forces each way, "–" with the reason when missing, and the register tag.
// The outlook line shows a chance of rise or a range only where 2026-12-07-crypto-drivers-history passed; otherwise
// "No tested edge". Nothing here is advice: no buy or sell, no sizing.

const memo = new Map<string, { at: number; p: Promise<CoinDriversView | null> }>();

function useCoinDrivers(id: string): CoinDriversView | null | undefined {
  const read = useServerFn(loadCoinDriversView);
  const coin = coinOf(id);
  const [v, setV] = useState<CoinDriversView | null | undefined>(undefined);
  useEffect(() => {
    if (!coin) {
      setV(null);
      return;
    }
    let alive = true;
    let hit = memo.get(coin);
    // The page's book depth is read at most once a minute per coin (coin-desk); the drivers panel asks every 5 minutes.
    if (!hit || Date.now() - hit.at > 5 * 60_000) {
      hit = { at: Date.now(), p: read({ data: { id: coin } }).catch(() => null) };
      memo.set(coin, hit);
    }
    setV(undefined);
    hit.p.then((x) => alive && setV(x));
    return () => {
      alive = false;
    };
  }, [read, coin]);
  return v;
}

const TAG_STYLE: Record<Tag["word"], string> = {
  passed: "border-up text-up",
  "no edge": "border-border text-muted",
  inconclusive: "border-border text-muted",
  untested: "border-border text-muted",
  running: "border-border text-muted",
};

function TagChip({ t }: { t: Tag }) {
  return (
    <span title={`${t.note}${t.registerId ? ` (${t.registerId})` : ""}`} className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider ${TAG_STYLE[t.word]}`}>
      {t.word}
    </span>
  );
}

function DriverCardView({ c }: { c: DriverCard }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">
          <span className="text-muted">{c.n}.</span> {c.title}
        </h3>
        <span className="flex flex-wrap gap-1">
          {c.weight != null && <span className="text-[11px] text-muted" title="The owner's illustrative weight, not validated">weight {c.weight}</span>}
          {[...new Map(c.tags.map((t) => [t.word + (t.registerId ?? ""), t])).values()].map((t) => <TagChip key={t.word + (t.registerId ?? "")} t={t} />)}
        </span>
      </div>
      <ul className="mt-2 space-y-1 text-xs">
        {c.readings.map((r) => (
          <li key={r.label}>
            <span className="text-muted">{r.label}:</span> <span className={`font-mono ${r.missing ? "text-muted" : ""}`}>{r.value}</span>
            <span className="text-[11px] text-muted"> · {r.source}{r.at ? `, read ${when(r.at)}` : ""}</span>
          </li>
        ))}
      </ul>
      {(c.bullish.length > 0 || c.bearish.length > 0) && (
        <div className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-up">Pushing up</p>
            {c.bullish.length ? <ul className="list-disc pl-4">{c.bullish.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="text-muted">{DASH}</p>}
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-down">Pushing down</p>
            {c.bearish.length ? <ul className="list-disc pl-4">{c.bearish.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="text-muted">{DASH}</p>}
          </div>
        </div>
      )}
      <p className="mt-2 text-[11px] text-muted">{c.tags.map((t) => t.note).join(" ")}</p>
    </div>
  );
}

const pc = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, DASH);

/** The coin page's drivers panel. */
export function CoinDrivers({ id, name }: { id: string; name: string }) {
  const v = useCoinDrivers(id);
  if (v === undefined) return <p className="text-sm text-muted">Reading what is pushing {name}…</p>;
  if (v === null) return <p className="text-sm text-muted">{DASH} The driver readings could not be read just now.</p>;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <p className="text-[11px] uppercase tracking-wider text-muted">Drivers</p>
        <h2 className="text-base font-semibold">What's pushing {name}</h2>
        <p className="mt-1 text-xs text-muted">The ten things that move a coin's price, each with today's readings and where they come from. Direction and size are different questions: a chance of rise or a range is shown only where it was tested and passed.</p>
      </div>
      <div className="space-y-4 px-4 py-3">
        <div className="rounded-lg border border-border p-3">
          <h3 className="text-sm font-medium">Outlook</h3>
          <dl className="mt-2 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-border bg-border text-xs sm:grid-cols-3">
            {v.outlook.rows.map((o) => (
              <div key={o.h} className="bg-surface px-3 py-2">
                <dt className="text-[11px] uppercase tracking-wider text-muted">Next {o.h === 1 ? "day" : `${o.h} days`}</dt>
                <dd className={`font-mono text-sm ${o.tested ? "" : "text-muted"}`}>{o.text}</dd>
              </div>
            ))}
          </dl>
          {v.outlook.context && <p className="mt-2 text-xs text-muted">{v.outlook.context} Shown as history, not a forecast.</p>}
          <p className="mt-1 text-[11px] text-muted">
            History test ({v.history.registerId}, {v.history.coins} coins): {v.history.verdict}. {v.history.headline}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {v.cards.map((c) => <DriverCardView key={c.id} c={c} />)}
        </div>

        <div className="rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium">Price against use</h3>
            <span className="text-[11px] text-muted">untested</span>
          </div>
          <table className="mt-2 w-full text-xs">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-muted">
                <th className="py-1 font-medium">Measure</th>
                <th className="py-1 text-right font-medium">30 days</th>
                <th className="py-1 text-right font-medium">90 days</th>
              </tr>
            </thead>
            <tbody>
              {v.divergence.rows.map((r) => (
                <tr key={r.label} className="border-t border-border">
                  <td className="py-1">{r.label}</td>
                  <td className="py-1 text-right font-mono">{pc(r.usage30, 0)}</td>
                  <td className="py-1 text-right font-mono">{pc(r.usage90, 0)}</td>
                </tr>
              ))}
              <tr className="border-t border-border">
                <td className="py-1 font-medium">Price</td>
                <td className="py-1 text-right font-mono">{pc(v.divergence.price30, 0)}</td>
                <td className="py-1 text-right font-mono">{pc(v.divergence.price90, 0)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs">{v.divergence.reading}</p>
          <p className="mt-1 text-[11px] text-muted">
            Does the token capture its use? {v.divergence.capture.kind}: {v.divergence.capture.note} Source: {v.divergence.capture.source}. Usage only counts for the price if the token captures it.
          </p>
        </div>

        <div className="rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium">The owner's combination: {v.combo.present} of {v.combo.known} known parts present</h3>
            <span className="text-[11px] text-muted">display only, untested here</span>
          </div>
          <ul className="mt-2 space-y-1 text-xs">
            {v.combo.parts.map((p) => (
              <li key={p.id}>
                <span className={p.present === true ? "text-up" : p.present === false ? "text-down" : "text-muted"}>{p.present === true ? "Yes" : p.present === false ? "No" : DASH}</span> · {p.label}: <span className="font-mono">{p.reading}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-muted">Network growth, rising spot volume, funding not overheated, no big unlock, falling exchange reserves and a friendly macro backdrop. Two parts have no free data. The history test reports how often the testable parts together were followed by a rise (Tests tab).</p>
        </div>

        <Fold summary="How this is built" hint="weights, sources, the forward record" className="rounded-lg border border-border px-3 py-2">
          <div className="space-y-2 text-xs text-muted">
            <p>
              Owner's illustrative weights (not validated): spot flows {v.weights.spot}, network {v.weights.network}, liquidity {v.weights.liquidity}, derivatives {v.weights.derivatives}, macro {v.weights.macro}, news {v.weights.news}, tokenomics {v.weights.tokenomics}, sentiment {v.weights.sentiment}.
              {v.score ? ` Today's weighted score: ${(v.score.value * 100).toFixed(0)} of 100 (50 is neutral), from where each driver sits against this coin's own past year.` : ""}
            </p>
            <p>{CONTEXT} Unless a card's tag says passed, its readings are not used to forecast anything.</p>
            <p>
              Forward record (2026-12-07-crypto-drivers-forward): {v.forward ? `${v.forward.written} coin-days written over ${v.forward.days} days; graded 1 day ${v.forward.graded["1"] ?? 0}, 7 days ${v.forward.graded["7"] ?? 0}, 30 days ${v.forward.graded["30"] ?? 0}; ${v.forward.verdict}.` : "filling in from 2026-12-07; judged 2027-06-30."}
            </p>
            <ul>
              {v.sources.map((s) => (
                <li key={s.name}>
                  {s.name}: {s.readAt ? `read ${when(s.readAt)}` : "not read yet"}
                  {s.note ? ` · ${s.note}` : ""}
                </li>
              ))}
            </ul>
          </div>
        </Fold>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ the compact strip

let stripMemo: { at: number; p: Promise<{ day: string | null; at: string | null; coins: Record<string, StripItem[]> } | null> } | null = null;

const STRIP_TONE: Record<StripItem["tone"], string> = { up: "border-up text-up", down: "border-down text-down", flat: "border-border text-fg", missing: "border-border text-muted" };

/** A row of driver chips for one coin (Crypto tab table, Explosive coin rows), from the last daily snapshot. */
export function CoinDriverStrip({ coin, className = "" }: { coin: string; className?: string }) {
  const read = useServerFn(loadCoinDriverStripView);
  const [v, setV] = useState<Awaited<NonNullable<typeof stripMemo>["p"]> | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (!stripMemo || Date.now() - stripMemo.at > 10 * 60_000) stripMemo = { at: Date.now(), p: read().catch(() => null) };
    stripMemo.p.then((x) => alive && setV(x));
    return () => {
      alive = false;
    };
  }, [read]);
  const c = coinOf(coin);
  const items = c ? v?.coins[c] : undefined;
  if (!items) return null;
  // charts-d (tabs1-review): one summary cell in place of seven unexplained chips; the chips and a legend open on a tap.
  const sum = stripSummary(items);
  return (
    <details className={`group text-[11px] ${className}`} onClick={(e) => e.stopPropagation()}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded border border-border px-1.5 leading-5 text-muted marker:hidden hover:text-fg [&::-webkit-details-marker]:hidden" title={`Drivers as of the ${v?.day ?? DASH} UTC close. ${CONTEXT}`}>
        <span className="text-fg">Drivers</span>
        {sum.up > 0 && <span className="text-up">{sum.up} up</span>}
        {sum.down > 0 && <span className="text-down">{sum.down} down</span>}
        <span>{sum.read ? `${sum.read} of ${sum.of} read` : `none of ${sum.of} read`}</span>
        {sum.combo && <span className="text-fg">· {sum.combo}</span>}
        <span aria-hidden="true" className="group-open:rotate-90">›</span>
      </summary>
      <span className="mt-1 flex flex-wrap gap-1">
        {items.map((i) => (
          <span key={i.id} title={i.title} className={`rounded border px-1 text-[10px] leading-4 ${STRIP_TONE[i.tone]}`}>
            {i.label}
            <span className="sr-only">: {i.title}</span>
          </span>
        ))}
      </span>
      <span className="mt-1 block text-[10px] text-muted">Green reads as a tailwind for the coin, red as a headwind, plain as neutral, grey as not read; hover or focus a chip for its figure. As of the {v?.day ?? DASH} UTC close. {CONTEXT}</span>
    </details>
  );
}
