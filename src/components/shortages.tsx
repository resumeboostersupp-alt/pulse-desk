import { useServerFn } from "@tanstack/react-start";
import { useFeed, when, day, dash } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { PhoneList } from "@/components/ui/phone-list";
import { UntestedChip } from "@/components/ui/untested-chip";
import { loadShortagesFn, type MineralDepth, type ShortagesView } from "@/lib/shortages.functions";
import { COMMODITY_COMPANIES } from "@/lib/commodity-companies-data";
import { tightnessLine } from "@/lib/shortage-grade";
import { ALERT_KIND_WORDS, kindOn } from "@/lib/board";
import { KINDS_EVENT, readKinds, setKind } from "@/components/alerts-poller";
import { useEffect, useState } from "react";
import { Plain } from "@/components/plain/plain";
import { plainShortage } from "@/lib/plain/say-b";
import { LEVELS, LEVEL_CUTS, MARKET_ONLY, PART_LABELS, REGISTER_FORWARD, REGISTER_HISTORY, type Level, type Part, type PartId, type ShortageRow } from "@/lib/shortages";

// The Commodities tab's "Potential shortages" (2026-12-12; owner: "add any potential shortages in the commodities
// tab"). One row per commodity, tightest first: a tightness score from stated parts, each shown with its figure, its
// date and its source, a level word, one sentence of reason and what would ease it. The score describes the present.
// Whether it says anything about the next price is two registered tests, neither judged, so every reading carries the
// untested note and nothing here is worded as a forecast.

const UNTESTED_NOTE = "Not a forecast: a description of how tight supply reads today, from the parts listed. The part of the score that has a history showed no edge on price, and the whole score is untested.";

const LEVEL_CLASS: Record<Level, string> = {
  Normal: "bg-surface-2 text-muted",
  Tightening: "bg-primary/15 text-fg",
  Tight: "bg-warn/20 text-fg",
  "Shortage signals": "bg-down/20 text-down",
};
const BAR_CLASS: Record<Level, string> = { Normal: "bg-muted/50", Tightening: "bg-primary/60", Tight: "bg-warn", "Shortage signals": "bg-down" };

function LevelBadge({ level }: { level: Level | null }) {
  if (!level) return <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">Too little to say</span>;
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${LEVEL_CLASS[level]}`}>{level}</span>;
}

/** 0 to 100 with the three cut-offs marked. */
function ScoreBar({ score, level }: { score: number | null; level: Level | null }) {
  const tip = score == null ? "No fresh part to score" : `Tightness ${score.toFixed(0)} of 100 (50 is normal; ${LEVEL_CUTS.tightening} tightening, ${LEVEL_CUTS.tight} tight, ${LEVEL_CUTS.shortage} shortage signals)`;
  return (
    <div role="img" aria-label={tip} title={tip} className="relative h-2 w-full rounded-full bg-surface-2">
      {score != null && <div className={`h-2 rounded-full ${level ? BAR_CLASS[level] : "bg-muted/40"}`} style={{ width: `${Math.max(2, score)}%` }} />}
      {[50, LEVEL_CUTS.tightening, LEVEL_CUTS.tight, LEVEL_CUTS.shortage].map((c) => (
        <span key={c} aria-hidden="true" className="absolute top-0 h-2 w-px bg-border" style={{ left: `${c}%` }} />
      ))}
    </div>
  );
}

/** The company list a shortage row belongs to (commodity-companies-data.ts), if any. */
const companiesOf = (id: string) => COMMODITY_COMPANIES.find((g) => g.rows.includes(id))?.id ?? null;

const ageWords = (p: Part) => (p.ageDays == null ? dash : p.ageDays === 0 ? "today" : p.ageDays === 1 ? "1 day old" : `${p.ageDays} days old`);

function PartLine({ p, weights }: { p: Part; weights: Record<PartId, number> }) {
  if (p.score == null) {
    return (
      <li className="text-muted">
        <span className="font-medium text-fg">{p.label}</span>: not read. {p.missing ? `${p.missing[0].toUpperCase()}${p.missing.slice(1)}.` : ""}
      </li>
    );
  }
  return (
    <li>
      <span className="font-medium">{p.label}</span> <span className="font-mono">{p.score.toFixed(0)}</span>
      <span className="text-muted"> of 100 · weight {weights[p.id]}</span>
      {p.stale && <span className="text-down"> · stale, left out of the score</span>}
      <span className="block">{p.detail}.</span>
      <span className="block text-[11px] text-muted">
        {p.source}, {p.asOf ? day(p.asOf) : dash} · {ageWords(p)}
        {MARKET_ONLY.includes(p.id) ? " · says the market agrees, not that supply is short" : ""}
      </span>
    </li>
  );
}

const money = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(1)} billion` : x >= 1e6 ? `$${Math.round(x / 1e6)} million` : `$${Math.round(x).toLocaleString("en-US")}`);

/** Federal support on file for a critical mineral (the Strategic materials list): display only, not in the score. */
function Depth({ d }: { d: MineralDepth }) {
  if (!d.companies.length) return <p className="text-[11px] text-muted">Federal support on file: no listed company in the Strategic materials list works this mineral (list checked {day(d.checked)}).</p>;
  return (
    <p className="text-[11px] text-muted">
      Federal support on file: {d.companies.length} listed compan{d.companies.length === 1 ? "y" : "ies"} ({d.companies.join(", ")}), {d.actions} government action{d.actions === 1 ? "" : "s"}, {money(d.total)} counted once each (Strategic materials list, checked {day(d.checked)})
      {d.newAwards ? `; ${d.newAwards} new USAspending award${d.newAwards === 1 ? "" : "s"} found since` : ""}{d.awardsReadAt ? `, awards read ${when(d.awardsReadAt)}` : ""}. Shown beside the reading, not part of the score.
    </p>
  );
}

function AlertSwitch() {
  const [kinds, setKinds] = useState<{ on: Set<string>; off: Set<string> }>({ on: new Set(), off: new Set() });
  useEffect(() => {
    const read = () => setKinds(readKinds());
    read();
    window.addEventListener(KINDS_EVENT, read);
    return () => window.removeEventListener(KINDS_EVENT, read);
  }, []);
  return (
    <label className="flex min-h-9 items-center gap-1 text-xs" title="Browser notifications for starred futures only; off by default because the level is untested.">
      <input type="checkbox" checked={kindOn("shortage-level", kinds.on, kinds.off)} onChange={(e) => setKind("shortage-level", e.target.checked)} /> Alert: {ALERT_KIND_WORDS["shortage-level"]}
    </label>
  );
}

function Row({ row, rank, weights, anchor, depth }: { row: ShortageRow; rank: number | null; weights: Record<PartId, number>; anchor?: string; depth?: MineralDepth }) {
  const stale = row.parts.filter((p) => p.stale && p.score != null).length;
  return (
    <li id={`shortage-${row.id.replace(/[^A-Za-z0-9-]/g, "-")}`} className="scroll-mt-24 space-y-2 rounded-lg border border-border px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="min-w-0">
          {rank != null && <span className="mr-2 font-mono text-xs text-muted">{rank}</span>}
          {anchor ? <a href={`#${anchor}`} className="cell-tap font-medium">{row.name}</a> : <span className="font-medium">{row.name}</span>}
          <span className="ml-2 text-[11px] text-muted">{row.group}</span>
        </span>
        <span className="flex items-center gap-2">
          <span className="font-mono text-sm" title="Tightness, 0 to 100; 50 is normal">{row.score != null ? row.score.toFixed(0) : dash}</span>
          <LevelBadge level={row.level} />
        </span>
      </div>
      {/* Plain reading (stage B): Simple leads with what the score says, what it means and how far to trust it. */}
      <Plain line={plainShortage({ name: row.name, score: row.score, level: row.level, reason: row.reason, eases: row.level && row.level !== "Normal" ? row.ease : null, parts: { scored: row.read, of: row.of } })} compact className="simple-only" />
      <div className="detail-only space-y-2">
      <ScoreBar score={row.score} level={row.level} />
      <p className="text-sm">{row.reason}</p>
      {row.level && row.level !== "Normal" && (
        <p className="text-xs text-muted">
          <span className="font-medium text-fg">What would ease it:</span> {row.ease}
        </p>
      )}
      <p className="text-[11px] text-muted">
        {row.read} of {row.of} parts read
        {row.oldestDays != null ? ` · oldest figure ${row.oldestDays === 0 ? "from today" : `${row.oldestDays} day${row.oldestDays === 1 ? "" : "s"} old`}` : ""}
        {stale ? ` · ${stale} stale and left out` : ""}
        {!row.physical && row.level && row.level !== "Normal" ? " · no stock figure is read for this market: the level rests on the curve, price, positioning and headlines" : ""}
        {row.capped ? " · held at Tightening: only price and positioning read high, and they say the market agrees, not that supply is short" : ""}
        {row.level == null && row.score != null ? " · a level needs three parts, or two with a stock figure among them" : ""}
      </p>
      </div>
      {companiesOf(row.id) && (
        <p className="text-xs">
          <a href={`#companies-${companiesOf(row.id)}`} className="row-title underline">
            Companies tied to {row.name.toLowerCase()}, and how their shares have moved with it
          </a>
        </p>
      )}
      {depth && <Depth d={depth} />}
      <Fold lazy summary="Every part, with its figure, date and source" className="rounded-lg border border-border bg-bg">
        <ul className="space-y-2 text-xs">
          {row.parts.map((p) => (
            <PartLine key={p.id} p={p} weights={weights} />
          ))}
        </ul>
      </Fold>
    </li>
  );
}

function Trust({ v }: { v: ShortagesView }) {
  return (
    <div className="space-y-1">
      <p className="text-sm">
        <UntestedChip note="Untested as a forecast." /> <span className="text-muted">{UNTESTED_NOTE}</span>
      </p>
      <p className="text-xs text-muted">
        The record: from {day(v.record.firstDay)} each weekday&apos;s scores are written down as shown, before any later price, and compared with each commodity&apos;s move 20 and 60 sessions on (test {REGISTER_FORWARD}). {tightnessLine(v.grades?.tightness ?? null)}{" "}
        {v.grades?.tightness.state === "judged" ? `Verdict: ${v.grades.tightness.verdict}.` : "Nothing has been judged, so the whole score is untested."}
      </p>
      <p className="text-xs text-muted">
        <span className="font-medium text-fg">What history says about the parts that have one ({v.history.verdict}):</span> {v.history.headline} <span className="whitespace-nowrap">(test {REGISTER_HISTORY}, run {day(v.history.scoredAt)}).</span> A high score has not come before a rise.
      </p>
    </div>
  );
}

const anchorOf = (id: string) => (/^[A-Z]+$/.test(id) && id !== "FERT" ? `commod-${id}` : undefined);

export function Shortages() {
  const v = useFeed(useServerFn(loadShortagesFn), 10 * 60_000);
  // tabs22: holds a screen while read; "Who has moved with each commodity" sat under it and was pushed off when the list
  // landed (0.38 wide, 0.22 phone of commodities/shortages, live check 50717983861).
  if (v === undefined) return <section className="min-h-[100dvh] rounded-xl border border-border bg-surface p-4 text-sm text-muted" data-shortages-loading="">Reading stocks, curves, positioning and stored headlines…</section>;
  if (v === null) return <section className="rounded-xl border border-border bg-surface p-4 text-sm text-muted">The shortage readings could not be read just now.</section>;
  return <ShortagesBody v={v} />;
}

/** The section from a loaded view (split out so it can be drawn without a server). */
export function ShortagesBody({ v }: { v: ShortagesView }) {
  // tabs31: a link to one commodity's row (#commod-… or #shortage-…) opens the phone's short lists, so the row it names is drawn.
  const [linked, setLinked] = useState(false);
  useEffect(() => setLinked(/^#(commod|shortage)-/.test(window.location.hash)), []);
  const levelled = v.rows.filter((r) => r.level != null);
  const unlevelled = v.rows.filter((r) => r.level == null);
  const count = (l: Level) => levelled.filter((r) => r.level === l).length;
  const flagged = levelled.filter((r) => r.level !== "Normal");
  const normal = levelled.filter((r) => r.level === "Normal");
  const top = flagged.filter((r) => r.level === "Tight" || r.level === "Shortage signals");
  const backed = top.filter((r) => r.physical).length;
  const lead =
    levelled.length === 0
      ? "Nothing can be ranked yet: the stock, curve and price figures have not been read."
      : top.length
        ? `${top.length} of ${levelled.length} commodities read tight or worse today: ${top.slice(0, 4).map((r) => r.name).join(", ")}${top.length > 4 ? ` and ${top.length - 4} more` : ""}. ${backed === 0 ? "None has a stock figure behind it" : `${backed} ${backed === 1 ? "has" : "have"} a stock figure behind ${backed === 1 ? "it" : "them"}`}; the rest rest on the curve, price and positioning.`
        : flagged.length
          ? `No commodity reads tight today; ${flagged.length} of ${levelled.length} read tightening: ${flagged.slice(0, 4).map((r) => r.name).join(", ")}${flagged.length > 4 ? ` and ${flagged.length - 4} more` : ""}.`
          : `None of the ${levelled.length} commodities with enough figures reads tight today.`;
  return (
    <section id="shortages" className="scroll-mt-20 space-y-3 rounded-xl border border-border bg-surface p-4">
      {/* uiux7: the answer first (the lead and the count at each level), then what the score is made of and how far to
          trust it; the words are unchanged. h2: the section sits right under the page's h1. */}
      <div>
        <h2 className="text-base font-semibold">Potential shortages</h2>
        <p className="mt-1 text-base font-semibold">{lead}</p>
      </div>
      <ul className="flex flex-wrap gap-2 text-xs" aria-label="Commodities at each level">
        {[...LEVELS].reverse().map((l) => (
          <li key={l} className={`rounded-full px-2 py-0.5 ${LEVEL_CLASS[l]}`}>
            {l}: {count(l)}
          </li>
        ))}
        <li className="rounded-full bg-surface-2 px-2 py-0.5 text-muted">Too little to say: {unlevelled.length}</li>
      </ul>
      <p className="text-xs text-muted">
        How tight each commodity&apos;s supply reads today, from what is on file: stocks against the same week&apos;s five-year average, stocks against use, the futures curve (buyers paying more for prompt delivery), price, who holds the contracts, supply-disruption headlines and drought. Each part is shown with its figure, date and source; a stale or missing part is left out and named.
      </p>
      <Trust v={v} />
      <AlertSwitch />
      {v.changes.length > 0 && (
        <div className="rounded-lg border border-border bg-bg px-3 py-2 text-xs">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Level changes</p>
          <ul className="mt-1 space-y-0.5">
            {v.changes.slice(0, 6).map((c, i) => (
              <li key={i}>
                {day(c.day)}: {c.name} moved from {c.from ?? "too little to say"} to {c.to ?? "too little to say"}
                {c.score != null ? ` (score ${c.score.toFixed(0)})` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      {flagged.length > 0 && (
        // tabs31: every flagged commodity drawn open made this page 16,006 px tall on a phone; a phone starts with four.
        <PhoneList as="ol" first={4} total={flagged.length} noun="commodities reading tightening or worse" className="space-y-2" open={linked}>
          {flagged.map((r, i) => (
            <Row key={r.id} row={r} rank={i + 1} weights={v.weights} anchor={anchorOf(r.id)} />
          ))}
        </PhoneList>
      )}
      {normal.length > 0 && (
        <Fold lazy summary={`Reading normal (${normal.length})`} hint="ranked, with every part" className="rounded-lg border border-border bg-bg">
          <ol className="space-y-2">
            {normal.map((r, i) => (
              <Row key={r.id} row={r} rank={flagged.length + i + 1} weights={v.weights} anchor={anchorOf(r.id)} />
            ))}
          </ol>
        </Fold>
      )}
      {unlevelled.length > 0 && (
        <Fold summary={`Too little to say (${unlevelled.length})`} hint="fewer than three parts, or no stock figure among two" className="rounded-lg border border-border bg-bg">
          <ul className="space-y-2">
            {unlevelled.map((r) => (
              <Row key={r.id} row={r} rank={null} weights={v.weights} anchor={anchorOf(r.id)} />
            ))}
          </ul>
        </Fold>
      )}
      <div className="space-y-2">
        <h4 className="text-sm font-medium">Critical minerals and fertiliser: what can be read</h4>
        <p className="text-xs text-muted">
          These have no future the site reads and no free stock figure, so they are not ranked beside the markets above. What is on file is how much the US imports, who mines it, export controls, and for a few a monthly world price. That says how exposed supply is, not that it is short today.
        </p>
        <PhoneList first={3} total={v.limited.length} noun="minerals and fertiliser" className="space-y-2">
          {v.limited.map((r) => (
            <Row key={r.id} row={r} rank={null} weights={v.weights} depth={v.minerals?.[r.id]} />
          ))}
        </PhoneList>
      </div>
      <Fold lazy summary="How the score is made, and how far to trust it" className="rounded-lg border border-border bg-bg">
        <div className="space-y-2 text-xs text-muted">
          <p>Each part is put on a scale from 0 to 100 where 50 is normal and higher is tighter. The scales and weights were fixed and written into the test register before any result was looked at:</p>
          <ul className="list-disc space-y-1 pl-4">
            <li>{PART_LABELS.inventories} (weight {v.weights.inventories}): the weekly stock against the same week in the five years before. 12.5% below = 100, level = 50, 12.5% above = 0. Where EIA publishes days of supply, the same scale on that figure is averaged in. Crude, gasoline, distillate and natural gas only.</li>
            <li>{PART_LABELS.stocksToUse} (weight {v.weights.stocksToUse}, in place of inventories for crops and meat): USDA&apos;s projected ending stocks as a share of use against the mean of the earlier years in the same report. 40% below = 100, 40% above = 0. For beef and pork, forecast production against the year before (10% lower = 100).</li>
            <li>{PART_LABELS.curve} (weight {v.weights.curve}): how far the front month stands above the month about a year out, per year. 20% a year of backwardation = 100, flat = 50, 20% of contango = 0. Once 20 sessions are kept ({v.curveSessions} so far), the change over those sessions moves it by up to 10 points. Some curves slope with the season (natural gas, grains across a harvest, hogs); the figure does not correct for that.</li>
            <li>{PART_LABELS.price} (weight {v.weights.price}): half the place in the 52-week range, half the one-month change (20% up = 100).</li>
            <li>{PART_LABELS.positioning} (weight {v.weights.positioning}): where managed money&apos;s net position sits among the last three years of weekly reports.</li>
            <li>{PART_LABELS.shocks} (weight {v.weights.shocks}): disruption headlines minus relief headlines over seven days from the Supply-shock watch, 5 points each, plus 15 for a burst against the commodity&apos;s own usual.</li>
            <li>{PART_LABELS.weather} (weight {v.weights.weather}, US-grown crops and cattle only): the share of the US in drought (30% = 50) and its change in a month. The whole country, not the crop&apos;s own area.</li>
            <li>{PART_LABELS.reliance} (weight {v.weights.reliance}, minerals only): the mean of US net import reliance and the leading producer&apos;s share of world output, plus 10 with an export control on file (USGS, yearly).</li>
          </ul>
          <p>
            The score is the weighted mean of the parts that have a fresh figure. A part older than its limit (stocks and positioning {v.maxAge.inventories} days, the USDA report {v.maxAge.stocksToUse}, curve and price {v.maxAge.price}, headlines {v.maxAge.shocks}, drought {v.maxAge.weather}) is shown as stale and left out. Levels: under {LEVEL_CUTS.tightening} Normal, {LEVEL_CUTS.tightening} to under {LEVEL_CUTS.tight} Tightening, {LEVEL_CUTS.tight} to under {LEVEL_CUTS.shortage} Tight, {LEVEL_CUTS.shortage} and over Shortage signals. A level needs three parts, or two with a stock figure among them. Price and positioning only say the market already agrees: a row where nothing else reads 55 or more is held at Tightening.
          </p>
          <p>
            What the score is not: a forecast, or advice. A high score says today&apos;s figures look like tight supply; markets usually know that already. Two tests were written down before any result. The one on nine years of history, for the parts that have a history (inventories, price, positioning), did not pass: commodities with a high score did not rise more than those with a low one, and over 20 sessions they did worse. That test read Yahoo&apos;s front-month series, which steps at each contract roll without adjustment: a tight market (backwardated) steps down at the roll, so the test understates what holding a tight market returned. The bias runs against the score and was written down with the test, not corrected. The forward test of the whole score is running. Read this as a description.
          </p>
          <p>Not read, because no free and lawful source exists: exchange warehouse stocks (COMEX, LME, Shanghai, ICE), freight indices (Baltic Exchange), and prices for uranium, lithium, rare earths, antimony, graphite, helium and other rare gases. World stocks-to-use for coffee, cocoa, sugar and rice (USDA&apos;s world database) is not read either: an owner decision.</p>
          <p className="text-[11px]">
            Figures as of: {v.feeds.map((f) => `${f.label} ${f.asOf ? day(f.asOf.length === 7 ? `${f.asOf}-15` : f.asOf) : f.readAt ? `read ${when(f.readAt)}` : "not read"} (${f.source})`).join(" · ")}.
          </p>
        </div>
      </Fold>
    </section>
  );
}
