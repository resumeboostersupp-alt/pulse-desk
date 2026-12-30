// "Does the outside view match the market?" for one bet (betsmedia3, 2026-12-12): the SAME component on every event
// card, in the drawer and on the bet's own page. One consensus chance from the sources that price the same question
// (each with its weight, written down before any outcome was read), the market's chance beside it, the gap in points
// against what it costs to act on it here and against the sources' own spread, one of five fixed wordings, and what
// would change it. Never "bet yes" or "bet no"; every gap is untested until its registered test passes. Reads only
// what the card was given: nothing here asks an outside host.
import { CheapYesLine } from "@/components/cheap-yes-line";
import type { OutsideView, ViewSource } from "@/lib/bet-outside/outside-view";
import { OUTSIDE_VIEW_RULE, OUTSIDE_VIEW_TESTS, viewChip } from "@/lib/bet-outside/outside-view";
import type { VoiceItem, VoiceSide, Voices } from "@/lib/bet-outside/voices";
import { Fold } from "@/components/ui/fold";
import { Plain } from "@/components/plain/plain";
import { plainOutsideView } from "@/lib/plain/say-b";

const pct = (x: number | null) => (x == null ? "–" : x < 0.005 ? "<1%" : x > 0.995 ? ">99%" : `${Math.round(x * 100)}%`);
const pts = (x: number | null, signed = false) => {
  if (x == null) return "–";
  const p = Math.round(Math.abs(x) * 1000) / 10;
  const text = p < 9.95 ? p.toFixed(1).replace(/\.0$/, "") : String(Math.round(p));
  return `${signed ? (x > 0 ? "+" : x < 0 ? "−" : "") : ""}${text}`;
};
const age = (h: number | null) => (h == null ? "time not given" : h < 1 ? "under an hour old" : h < 48 ? `${Math.round(h)} h old` : `${Math.round(h / 24)} days old`);
const UNTESTED = `Untested: whether a gap between outside sources and the price says anything the price does not is being recorded forward (test ${OUTSIDE_VIEW_TESTS.forward}) and has not been judged.`;

const VERDICT_TONE: Record<OutsideView["verdict"], string> = { agree: "border-border text-fg", higher: "border-primary/50 text-primary", lower: "border-primary/50 text-primary", disagree: "border-border text-fg", thin: "border-border text-muted" };

function Source({ s }: { s: ViewSource }) {
  const how = `Weight ${s.weight.toFixed(2)} = kind ${s.parts.kind} × recency ${s.parts.recency} × liquidity ${s.parts.liquidity}. ${s.note}`;
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 py-1">
      {s.url ? (
        <a href={s.url} target="_blank" rel="noreferrer" className="font-medium hover:text-primary hover:underline">
          {s.name} <span aria-hidden="true" className="text-xs text-muted">↗</span>
        </a>
      ) : (
        <span className="font-medium">{s.name}</span>
      )}
      <span className="font-mono">{pct(s.chance)}</span>
      <span className="text-[12px] text-muted" title={how}>
        weight {s.weight.toFixed(2)} · {s.kind === "exchange" ? "the other exchange" : s.kind === "reference" ? "forecast or model" : "another crowd"} · {age(s.ageHours)}
      </span>
      {s.stale && <span className="rounded border border-border px-1 text-[10px] font-medium uppercase tracking-wide text-muted">stale</span>}
    </li>
  );
}

const STANCE_WORD = { yes: "supports yes", no: "supports no", neutral: "neutral" } as const;
const STANCE_TONE = { yes: "border-up/50 text-up", no: "border-down/50 text-down", neutral: "border-border text-muted" } as const;
const day = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }) : null;
};

function VoiceLine({ i, reliable }: { i: VoiceItem; reliable: boolean }) {
  const body = (
    <>
      <span className="font-medium">{i.who}</span>
      {i.chance != null ? <span className="font-mono"> {pct(i.chance)}</span> : <span>: {i.text}</span>}
    </>
  );
  return (
    <li className="py-1 leading-snug">
      {i.url ? (
        <a href={i.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">
          {body} <span aria-hidden="true" className="text-xs text-muted">↗</span>
        </a>
      ) : (
        body
      )}
      <span className="block text-[11px] text-muted" suppressHydrationWarning>
        {i.tag}
        {day(i.at) ? ` · ${day(i.at)}` : ""}
        {i.stale ? " · stale" : ""}
        {!i.counted ? " · not counted" : ""}
        {i.stance && (
          <span title={reliable ? `${i.cue ? `"${i.cue}": ` : ""}${i.why ?? ""}` : "Unclear: the stance rules are under their bar on the labelled check."} className={`ml-1.5 inline-block rounded border px-1 py-px text-[10px] font-medium uppercase tracking-wide ${reliable ? STANCE_TONE[i.stance] : "border-border text-muted"}`}>
            {reliable ? STANCE_WORD[i.stance] : "unclear"}
          </span>
        )}
      </span>
    </li>
  );
}

function Side({ title, who, side, reliable }: { title: string; who: string; side: VoiceSide; reliable: boolean }) {
  const empty = side.items.length === 0;
  return (
    <div className="rounded-md border border-border px-2 py-1.5">
      <p className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted" title={who}>{title}</span>
        <span className="font-mono text-[13px] tabular-nums">
          {side.chance != null ? `${pct(side.chance)} · ${side.n} ${side.n === 1 ? "source" : "sources"}` : side.stance && side.stance.n > 0 ? `${side.stance.yes} yes · ${side.stance.no} no · ${side.stance.neutral} neutral` : "nothing yet"}
        </span>
      </p>
      <p className={`mt-0.5 text-[12px] ${empty ? "text-muted" : ""}`}>{side.summary}</p>
      {!empty && <p className="mt-0.5 text-[11px] text-muted">{side.trend}</p>}
      {!empty && (
        <ul className="mt-0.5 divide-y divide-border text-[12px]">
          {side.items.map((i, n) => (
            <VoiceLine key={`${i.who}-${n}`} i={i} reliable={reliable} />
          ))}
        </ul>
      )}
      {side.more > 0 && <p className="text-[11px] text-muted">and {side.more} more, in the lists on this card.</p>}
    </div>
  );
}

/** Experts beside public and media, then where they disagree and whether either matches the market. */
export function VoicesBlock({ voices: v, reliable }: { voices: Voices; reliable: boolean }) {
  return (
    <div className="mt-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Who is saying it, about "{v.label}"</p>
      <div className="mt-1 grid gap-2 sm:grid-cols-2">
        <Side title="Experts" who="People with money on it or a record: the other exchange's traders, a real-money crowd, the site's stored forecasts and models; and forecasts quoted in the press, listed and not counted." side={v.experts} reliable={reliable} />
        <Side title="Public & media" who="A play-money crowd, and the stance of matched headlines by outlet tier. An official source or a party's own release is its own voice and is not counted as media." side={v.public} reliable={reliable} />
      </div>
      {v.byTier.length > 0 && reliable && (
        <p className="mt-1 text-[11px] text-muted">
          Listed coverage by outlet tier, 7 days: {v.byTier.map((t) => `${t.tier} ${t.yes} yes, ${t.no} no, ${t.neutral} neutral`).join("; ")}.
        </p>
      )}
      <p className="mt-1 text-[12px]"><span className="font-medium">Where they disagree:</span> {v.disagree}</p>
      <p className="mt-0.5 text-[12px]"><span className="font-medium">Does either match the market:</span> {v.match}</p>
    </div>
  );
}

/** The chip for a card's header and its one-line form. */
export function ViewChip({ view }: { view: OutsideView | null | undefined }) {
  if (!view) return null;
  return (
    <span title={`${view.line} ${UNTESTED}`} className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs ${view.beyond ? "border-primary/50 text-primary" : "border-border text-muted"}`}>
      {viewChip(view)}
    </span>
  );
}

export function OutsideViewSection({ view: v, voices, heading = "Does the outside view match the market?", compact = false, venue }: { /** algo23: the exchange, for the cheap-Yes line under a lean to a cheap Yes. Left out where the row above already has it. */ venue?: string;  view: OutsideView | null | undefined; voices?: Voices | null; heading?: string | null; compact?: boolean }) {
  if (!v) return null;
  const figures: Array<[string, string, string]> = [
    ["Outside view", pct(v.chance), "The weighted consensus of the sources that price this same outcome. Proxies and media stance are never in it."],
    ["Market", pct(v.market), "This exchange's own stored chance for the outcome."],
    ["Gap", v.gap == null ? "–" : `${pts(v.gap, true)} pts`, "Outside view minus the market's chance, in points."],
    ["Cost to act", v.cost == null ? "–" : `${pts(v.cost)} pts`, `What this exchange charges to take the side the gap points to: ${v.costNote}.`],
    ["Sources apart", v.spread == null ? (v.n === 1 ? "one source" : "–") : `${pts(v.spread)} pts`, "The highest same-question chance minus the lowest: how much the outside sources disagree with each other."],
    ["Sources", String(v.n), "Independent same-question sources behind the number; two markets on one venue count once."],
  ];
  const sources = v.sources.length > 0 && (
    <ul className="divide-y divide-border text-[13px]">
      {v.sources.map((s) => (
        <Source key={s.source} s={s} />
      ))}
    </ul>
  );
  return (
    <section aria-label="Does the outside view match the market?">
      {heading && <p className="text-xs font-semibold uppercase tracking-wider text-muted">{heading}</p>}
      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`inline-block rounded-md border px-2 py-0.5 text-[13px] font-semibold ${VERDICT_TONE[v.verdict]}`}>{v.words[0].toUpperCase() + v.words.slice(1)}</span>
        <span className="rounded border border-border px-1 py-px text-[10px] font-medium uppercase tracking-wide text-muted" title={UNTESTED}>Not tested yet</span>
        <span className="text-[12px] text-muted">about "{v.label}"</span>
      </p>
      {venue && v.verdict === "higher" ? <CheapYesLine venue={venue} side="yes" price={v.ask} className="mt-1" /> : null}
      {/* Plain reading (stage B): Simple says it in three parts; Detailed keeps the six figures and the card's own lines. */}
      <Plain line={plainOutsideView({ label: v.label, chance: v.chance, market: v.market, gap: v.gap, cost: v.cost, spread: v.spread, n: v.n, beyond: v.beyond, change: v.change, testId: OUTSIDE_VIEW_TESTS.forward })} compact className="simple-only mt-1.5" />
      <div className="detail-only">
      <dl className="mt-1.5 grid grid-cols-3 gap-x-3 gap-y-1 text-[12px] sm:grid-cols-6">
        {figures.map(([k, val, title]) => (
          <div key={k} title={title}>
            <dt className="text-muted">{k}</dt>
            <dd className="font-mono text-[13px] tabular-nums">{val}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 text-[13px]">{v.line}</p>
      <p className="mt-0.5 text-[12px] text-muted">What would change it: {v.change}</p>
      </div>
      {voices && <VoicesBlock voices={voices} reliable={v.media?.reliable ?? true} />}
      {v.stale.length > 0 && <p className="mt-0.5 text-[12px] text-muted">Stale: {v.stale.join("; ")}. A stale figure counts for little ({OUTSIDE_VIEW_RULE.recencyOld} of its weight) and is marked.</p>}
      {v.media && <p className="mt-1 text-[12px]">{v.media.line}{v.mediaBeside ? ` ${v.mediaBeside}` : ""} <span className="text-muted">Stance is counted beside the number, never inside it.</span></p>}
      {/* uiux3: on a card the sources, the related questions beside it and the weights are one fold; the page keeps them open. */}
      {compact ? (
        <Fold summary={`How the ${pct(v.chance)} is made`} hint={`${v.n} ${v.n === 1 ? "source" : "sources"}${v.proxies.length ? `; ${v.proxies.length} related ${v.proxies.length === 1 ? "question" : "questions"} beside it` : ""}`} className="-mx-4">
          <div className="px-0 pb-1">
            {sources}
            {v.proxies.length > 0 && (
        <p className="mt-1 text-[12px] text-muted">
          Related questions beside it, not counted in the figure: {v.proxies.slice(0, 2).map((p, i) => (
            <span key={`${p.name}-${i}`}>{i > 0 ? "; " : ""}{p.name}'s "{p.question}"{p.chance != null ? ` at ${pct(p.chance)}` : ""} (a proxy: a different bet)</span>
          ))}.
        </p>
      )}
            <p className="mt-1 text-[11px] text-muted">
        Weights were fixed before any outcome was read: the other exchange {OUTSIDE_VIEW_RULE.kind.exchange}, a forecast or model {OUTSIDE_VIEW_RULE.kind.reference} ({OUTSIDE_VIEW_RULE.kind.referencePassed} once its test passed), a real-money crowd {OUTSIDE_VIEW_RULE.kind.crowdReal}, a play-money crowd {OUTSIDE_VIEW_RULE.kind.crowdPlay}; less for an old figure or few traders. Not advice and not a pick: {UNTESTED.replace(/^Untested: /, "")}
      </p>
          </div>
        </Fold>
      ) : (
        <>
          {sources && <div className="mt-1">{sources}</div>}
      {v.proxies.length > 0 && (
        <p className="mt-1 text-[12px] text-muted">
          Related questions beside it, not counted in the figure: {v.proxies.slice(0, 2).map((p, i) => (
            <span key={`${p.name}-${i}`}>{i > 0 ? "; " : ""}{p.name}'s "{p.question}"{p.chance != null ? ` at ${pct(p.chance)}` : ""} (a proxy: a different bet)</span>
          ))}.
        </p>
      )}
      <p className="mt-1 text-[11px] text-muted">
        Weights were fixed before any outcome was read: the other exchange {OUTSIDE_VIEW_RULE.kind.exchange}, a forecast or model {OUTSIDE_VIEW_RULE.kind.reference} ({OUTSIDE_VIEW_RULE.kind.referencePassed} once its test passed), a real-money crowd {OUTSIDE_VIEW_RULE.kind.crowdReal}, a play-money crowd {OUTSIDE_VIEW_RULE.kind.crowdPlay}; less for an old figure or few traders. Not advice and not a pick: {UNTESTED.replace(/^Untested: /, "")}
      </p>
        </>
      )}
    </section>
  );
}
