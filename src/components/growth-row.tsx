// The richer row of the Under $10 "is the business growing?" lists (owner 2026-12-07). The plain-English sentence stays
// first; under it, a compact visual line: revenue bars with each quarter's change on a year earlier and the
// acceleration marker, gross margin and cash from the business, the cash runway as a filled bar, the share count change,
// the next report and its expected size, squeeze badges, and the headlines behind the lean. Every figure comes from the
// row the loader built (src/lib/growth-row.ts); a missing figure is "–". Display only: none of this changes a list.
import { fmtSigned, fmtPct } from "@/components/ui/format";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadExplosiveV2View, type ExplosiveV2Load } from "@/lib/explosive-v2.functions";
import { STAGE6_WORDS, type Stage6 } from "@/lib/explosive-lifecycle";
import type { GrowthRow } from "@/lib/cheap-growth.functions";
import { GROWTH_RULE } from "@/lib/cheap-growth";
import { nextReport, UNTESTED, type RowHeadline, type RowTrend } from "@/lib/growth-row";
import { capGrowth, outlook, type Outlook } from "@/lib/revgrowth-card";
import type { RevgrowthResults } from "@/lib/revgrowth-score";
import { Pill } from "@/components/ui/pill";
import { NOT_IN_FIGURES, evidenceHint, filingLink, type Evidence } from "@/lib/revgrowth-evidence";
import { nameForms, readHeadline, summarise, summaryWords, type HeadlineRead } from "@/lib/headline-relevance";
import { CatalystChip, EarningsWindowChip } from "@/components/catalysts";
import { SqueezeChips } from "@/components/squeeze-watch";
import type { SqueezeViewRow } from "@/lib/squeeze.functions";

type LivePrices = Record<string, { price: number; asOf: number | null }>;

const money = (x: number) => (Number.isFinite(x) ? `$${x.toFixed(x < 2 ? 3 : 2)}` : "–");
const signed = (x: number) => (Number.isFinite(x) ? fmtPct(x, 1) : "–");
const usd = (x: number | null | undefined) => {
  if (x == null || !Number.isFinite(x)) return "–";
  const a = Math.abs(x);
  const sign = x < 0 ? "−" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${Math.round(a / 1e3)}K`;
  return `${sign}$${Math.round(a)}`;
};
const pct0 = (x: number) => fmtSigned(x * 100, 0, "%");
const shortQ = (end: string) => {
  const [y, m] = end.split("-");
  return `Q${Math.ceil(Number(m) / 3)} '${y.slice(2)}`;
};
export const AMBER = "text-amber-700 dark:text-amber-400";

/** Revenue bars for up to eight quarters; a rounded figure is drawn as a range (solid to its lowest value, faint to its highest). */
export function RevenueBars({ t, notATrend }: { t: RowTrend; notATrend?: string | null }) {
  const bars = t.bars;
  if (!bars.length) return <p className="text-[11px] text-muted">Revenue: –</p>;
  const max = Math.max(...bars.map((b) => b.revenue?.hi ?? 0), 1);
  const a = t.accel;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-muted">Revenue, last {bars.length} quarters</span>
        {notATrend ? (
          <span className={`rounded bg-amber-500/10 px-1 text-[10px] ${AMBER}`} title="A change measured against a tiny or one-off quarter is not a growth rate, so no 'speeding up' or 'slowing down' is shown and the bar labels are capped at 10x.">
            {notATrend}
          </span>
        ) : a.state === "speeding up" ? (
          <span className="rounded bg-up/15 px-1 text-[10px] font-semibold text-up" title={`Year-on-year growth rose ${a.run} quarters in a row over the whole range the rounded figures allow. ${UNTESTED}; its forward test is in the record strip above.`}>
            ▲ {a.text}
          </span>
        ) : a.state === "slowing down" ? (
          <span className="rounded bg-down/10 px-1 text-[10px] text-down" title="Year-on-year growth fell two quarters in a row.">▼ {a.text}</span>
        ) : (
          <span className="text-[10px] text-muted" title="Acceleration needs year-on-year growth rising two quarters in a row, beyond what rounding could explain.">{a.text}</span>
        )}
      </div>
      <div className="mt-1 flex items-end gap-1" role="img" aria-label={`Revenue by quarter: ${bars.map((b) => `${b.end} ${usd(b.revenue?.lo)}`).join(", ")}`}>
        {bars.map((b) => {
          const lo = b.revenue ? Math.max(0, b.revenue.lo) / max : 0;
          const hi = b.revenue ? Math.max(0, b.revenue.hi) / max : 0;
          const ranged = !!b.revenue && b.revenue.lo !== b.revenue.hi;
          const exactYoy = b.yoyLo != null && b.yoyHi != null && Number.isFinite(b.yoyHi) && Math.round(b.yoyLo * 100) === Math.round(b.yoyHi * 100);
          // A change of ten times or more is a jump from a small base, not a rate: the label is capped (owner 2026-12-08, "+4650%").
          const capped = b.fromNil ? null : capGrowth(b.yoyLo);
          const yoyText = b.fromNil ? "new" : capped ?? (b.yoyLo != null && b.yoyHi != null && Number.isFinite(b.yoyHi) ? (exactYoy ? pct0(b.yoyLo) : `≈${pct0((b.yoyLo + b.yoyHi) / 2)}`) : "–");
          const yoyFull = capped ? "more than 10 times (a jump from a small or one-off quarter, not a growth rate)" : b.yoyLo != null && b.yoyHi != null && Number.isFinite(b.yoyHi) && !exactYoy ? `${pct0(b.yoyLo)} to ${pct0(b.yoyHi)} (a range: the source rounds one of the two quarters to whole millions; the label is the middle)` : yoyText;
          const tone = b.yoyLo != null && b.yoyLo > 0 ? "text-up" : b.yoyHi != null && b.yoyHi < 0 ? "text-down" : "text-muted";
          return (
            <div key={b.end} className="flex w-8 min-w-0 flex-col items-center" title={`Quarter to ${b.end}: ${b.revenue ? (ranged ? `${usd(b.revenue.lo)} to ${usd(b.revenue.hi)} (the source rounds it)` : usd(b.revenue.lo)) : "–"}; on a year earlier ${yoyFull}`}>
              <div className="relative h-10 w-5 rounded-sm bg-border/40">
                <div className="absolute bottom-0 w-full rounded-sm bg-primary/30" style={{ height: `${hi * 100}%` }} />
                <div className="absolute bottom-0 w-full rounded-sm bg-primary" style={{ height: `${lo * 100}%` }} />
              </div>
              <span className={`mt-0.5 whitespace-nowrap text-[9px] leading-tight ${tone}`}>{yoyText}</span>
              <span className="text-[9px] leading-tight text-muted">{shortQ(b.end)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Operating cash flow per quarter as bars either side of zero, with the gross margin trend above. */
export function CashAndMargin({ t }: { t: RowTrend }) {
  const m = t.margins.slice(-4);
  const ocf = t.ocf.slice(-6);
  const max = Math.max(...ocf.map((x) => Math.abs(x.ocf)), 1);
  return (
    <div className="space-y-1">
      <p className="text-[11px]">
        <span className="text-muted">Gross margin </span>
        {m.length ? (
          <span className="font-mono">
            {m.map((x, i) => (
              <span key={x.end} title={`Quarter to ${x.end}`} className={i > 0 ? (x.margin > m[i - 1].margin + 0.005 ? "text-up" : x.margin < m[i - 1].margin - 0.005 ? "text-down" : "") : ""}>
                {i > 0 ? " → " : ""}
                {x.approx ? "≈" : ""}
                {Math.round(x.margin * 100)}%
              </span>
            ))}
          </span>
        ) : (
          <span className="font-mono" title={t.marginsWhy ?? undefined}>
            –{t.marginsWhy ? <span className="font-sans text-muted"> ({t.marginsWhy})</span> : null}
          </span>
        )}
      </p>
      <div>
        <span className="text-[11px] text-muted">Cash from the business{ocf.length ? `, latest ${usd(ocf[ocf.length - 1].ocf)}` : " –"}</span>
        {ocf.length > 0 && (
          <div className="mt-0.5 flex h-8 items-center gap-1" role="img" aria-label={`Operating cash flow by quarter: ${ocf.map((x) => `${x.end} ${usd(x.ocf)}`).join(", ")}`}>
            {ocf.map((x) => {
              const h = (Math.abs(x.ocf) / max) * 50;
              return (
                <div key={x.end} className="relative h-full w-4" title={`Quarter to ${x.end}: ${usd(x.ocf)}`}>
                  <div className="absolute left-0 right-0 top-1/2 h-px bg-border" />
                  <div className={`absolute left-0 right-0 rounded-sm ${x.ocf >= 0 ? "bg-up" : "bg-down"}`} style={x.ocf >= 0 ? { bottom: "50%", height: `${h}%` } : { top: "50%", height: `${h}%` }} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/** How many quarters the cash covers at the latest quarter's burn, as a bar out of eight; "no burn" fills it green. */
export function RunwayBar({ t }: { t: RowTrend }) {
  const r = t.runway;
  if (!r || r.cash == null) return <p className="text-[11px] text-muted">Cash runway: –</p>;
  const q = r.quarters;
  const fill = r.noBurn ? 1 : q != null ? Math.min(q, 8) / 8 : 0;
  const tone = r.noBurn ? "bg-up" : q != null && q < 4 ? "bg-down" : "bg-primary";
  const words = r.noBurn ? "no burn: operations brought cash in" : q == null ? "–" : q < 1 ? "covers less than a quarter" : q > 40 ? "covers more than 40 quarters" : `covers ~${Math.round(q)} quarter${Math.round(q) === 1 ? "" : "s"}`;
  return (
    <div title={`${usd(r.cash)} of cash and short-term investments${r.noBurn ? "" : " over the latest quarter's operating outflow"}. Ignores debt and money the company could raise.`}>
      <p className="text-[11px]">
        <span className="text-muted">Cash runway </span>
        <span className={r.noBurn ? "text-up" : q != null && q < 4 ? "text-down" : ""}>{words}</span>
      </p>
      <div className="mt-0.5 h-2 w-full max-w-[10rem] overflow-hidden rounded-full bg-border/60">
        <div className={`h-full ${tone}`} style={{ width: `${Math.max(fill * 100, 3)}%` }} />
      </div>
      {!r.noBurn && <p className="text-[9px] text-muted">bar = 8 quarters</p>}
    </div>
  );
}

export function DilutionLine({ t }: { t: RowTrend }) {
  const d = t.dilution;
  if (!d) return <p className="text-[11px]"><span className="text-muted">Shares in a year </span>–</p>;
  const g = d.growth;
  const tone = g == null ? "text-muted" : g > 0.2 ? "font-semibold text-down" : g > 0.1 ? AMBER : "";
  return (
    <p className="text-[11px]" title={`Shares outstanding from the company's SEC filings${d.asOf ? `, ${d.asOf}` : ""}${d.yearAgoAsOf ? ` against ${d.yearAgoAsOf}` : ""}. New shares split the company into more pieces; for under-$10 names a big rise is a warning sign.`}>
      <span className="text-muted">Shares in a year </span>
      <span className={tone}>{g == null ? `– (${d.note})` : d.note.replace(/^shares /, "")}</span>
      {g != null && g > 0.2 && <span className="text-down"> · big dilution</span>}
    </p>
  );
}

const READ_LOOK: Record<NonNullable<HeadlineRead["lean"]>, string> = { good: "text-up", bad: "text-down", neutral: "text-muted" };

/** The company's short name for "none about Cronos". */
const shortName = (name: string, symbol: string): string => {
  // The shortest way a headline names it ("Cronos"), never a lone ordinary word ("Digital" stays "Digital Ally").
  const n = nameForms(symbol, name).names;
  return n.length ? n[n.length - 1] : symbol;
};

function HeadlineItem({ x, read }: { x: RowHeadline; read: HeadlineRead }) {
  const about = read.relevance === "about";
  const label = about ? read.lean ?? "neutral" : read.relevance === "mention" ? "mention" : "not about it";
  const tip = about
    ? `About the company: ${read.why}. Reads ${read.lean}${read.score ? ` (${read.score > 0 ? "+" : ""}${read.score})` : ""}${read.drivers.length ? ` from ${read.drivers.join(", ")}` : ", no good or bad words found"}. A word count with negation, plus share offerings, lawsuits, contracts and buybacks; untested, context only.`
    : `Hidden by default: ${read.why}.`;
  return (
    <li className="flex gap-2">
      <span className={`w-16 shrink-0 text-[10px] ${about ? READ_LOOK[read.lean ?? "neutral"] : "text-muted"}`} title={tip}>
        {label}
      </span>
      <span className={`min-w-0 ${about ? "" : "text-muted"}`}>
        <a href={x.url} target="_blank" rel="noreferrer" className="underline decoration-border underline-offset-2 hover:decoration-fg" title={tip}>{x.title}</a>
        <span className="text-muted"> · {x.source} · {x.date.slice(0, 10)}</span>
      </span>
    </li>
  );
}

/**
 * The row's headlines, checked against the company (owner 2026-12-07: headlines "actually positive or negative to a
 * stock", not ones where the ticker turns up in some other story). Only headlines about the company show by default,
 * each marked good, bad or neutral; roundups, comparisons and stories that do not name it are hidden behind a toggle.
 * The registered "with good news" list (and its count in `summary`) keeps its frozen word rule on every feed headline.
 */
export function HeadlineList({ t, summary, symbol, name }: { t: RowTrend; summary: string; symbol: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const h = t.headlines;
  const reads = useMemo(() => h.map((x) => readHeadline(x.title, symbol, name)), [h, symbol, name]);
  if (!h.length) return <p className="text-[11px] text-muted">Headlines: none stored{t.headlinesReadAt ? ` (read ${t.headlinesReadAt.slice(0, 10)})` : ""}.</p>;
  const sum = summarise(reads);
  const about = h.map((x, i) => ({ x, r: reads[i] })).filter((p) => p.r.relevance === "about");
  const hidden = h.map((x, i) => ({ x, r: reads[i] })).filter((p) => p.r.relevance !== "about");
  const words = summaryWords(sum, shortName(name, symbol));
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="min-h-8 text-left text-[11px] underline decoration-border underline-offset-2 hover:decoration-fg">
        {open ? "Hide" : "Show"} headlines · {words}
      </button>
      {open && (
        <ul className="mt-1 space-y-1 text-xs">
          {about.length === 0 && <li className="text-[11px] text-muted">No stored headline is about {name || symbol} itself.</li>}
          {about.map(({ x, r }) => <HeadlineItem key={`${x.url}|${x.date}`} x={x} read={r} />)}
          {hidden.length > 0 && (
            <li>
              <button type="button" onClick={() => setShowHidden((v) => !v)} aria-expanded={showHidden} className="min-h-8 text-left text-[11px] text-muted underline decoration-border underline-offset-2 hover:decoration-fg">
                {showHidden ? "Hide" : "Show"} {hidden.length} not about it ({sum.mention ? `${sum.mention} only mention it in a roundup or list` : ""}{sum.mention && sum.unrelated ? ", " : ""}{sum.unrelated ? `${sum.unrelated} don't name it` : ""})
              </button>
            </li>
          )}
          {showHidden && hidden.map(({ x, r }) => <HeadlineItem key={`h|${x.url}|${x.date}`} x={x} read={r} />)}
          <li className="text-[10px] text-muted">
            {t.headlinesReadAt ? `Read from Yahoo Finance's company feed ${t.headlinesReadAt.slice(0, 16).replace("T", " ")} UTC; newest first. ` : ""}
            "About" means the headline names the company (its name or its ticker as a listing) and is not a roundup or comparison. Good or bad is a word count with negation plus share offerings, lawsuits, contracts and buybacks; untested, context only. The list's headline count ({summary}) still uses its frozen registered word rule on every feed headline.
          </li>
        </ul>
      )}
    </div>
  );
}

export const BADGE_LOOK: Record<Outlook["badge"], { tone: "up" | "down" | "muted"; label: string }> = {
  passed: { tone: "up", label: "passed its test" },
  untested: { tone: "muted", label: "untested" },
  "did not pass": { tone: "down", label: "did not pass" },
};
const MARK: Record<Outlook["tone"], { mark: string; look: string; word: string }> = {
  supports: { mark: "▲", look: "text-up", word: "supports" },
  warns: { mark: "▼", look: "text-down", word: "warns" },
  neutral: { mark: "•", look: "text-muted", word: "context" },
};

/**
 * "Will revenue growth continue?" (owner 2026-12-08): one line at the top of the card, above the bars. The verdict words,
 * the chance and the range when a scored model exists, the test badge, up to four reasons as facts, the record of past
 * companies like it, and the next report. Colour only on a passed test; an untested estimate reads in the plain text colour.
 */
const capFirst = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t);

export function GrowthOutlookLine({ o, next, compact }: { o: Outlook; next: string | null; compact?: boolean }) {
  const b = BADGE_LOOK[o.badge];
  const look = o.notATrend ? AMBER : o.firm ? (o.tone === "supports" ? "text-up" : o.tone === "warns" ? "text-down" : "") : "";
  // The chance (register entry a) and the range (entry c) were judged separately, so each carries its own badge
  // (under10all, 2026-12-12: one badge for the line read "did not pass" beside a range that had passed). A copy saved
  // before the range had its own badge keeps the single badge for the whole line.
  const split = !!o.range && o.rangeBadge != null;
  const rb = split ? BADGE_LOOK[o.rangeBadge as Outlook["badge"]] : null;
  const detail = [o.chance, split ? null : o.range].filter(Boolean).join("; ");
  return (
    <div className="mt-1.5 rounded-md border border-border bg-surface/60 px-2 py-1.5" data-testid="growth-outlook">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-snug">
        <span>
          <span className="text-muted">Revenue growth: </span>
          <span className={`font-semibold ${look}`}>{o.verdict}</span>
          {detail && <span> ({detail})</span>}
        </span>
        <Pill tone={b.tone} title={o.badgeTitle}>{split && o.chance ? `chance: ${b.label}` : b.label}</Pill>
      </p>
      {split && rb && (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-snug" data-testid="growth-range">
          <span>
            {/* A copy saved before the range named its own basis reads "expected ..." and keeps the lead-in. */}
            {o.range?.startsWith("expected") && <span className="text-muted">Next quarter's revenue against the same quarter a year ago: </span>}
            <span className={o.rangeBadge === "passed" ? "font-semibold" : ""}>{o.range?.startsWith("expected") ? o.range : capFirst(o.range ?? "")}</span>
            <span className="text-muted">{o.rangeBadge === "passed" ? " (8 in 10 past cases landed inside a range drawn this way)" : " (a range meant to hold 8 in 10 cases)"}</span>
          </span>
          <Pill tone={rb.tone} title={o.rangeBadgeTitle ?? undefined}>range: {rb.label}</Pill>
        </p>
      )}
      {o.conflict && <p className={`mt-1 text-[12px] leading-snug ${AMBER}`} data-testid="growth-conflict">{o.conflict}</p>}
      {!compact && o.yearOn && <p className="text-[11px] text-muted">A year on: {o.yearOn}.</p>}
      {!compact && o.reasons.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-[11px] leading-snug">
          {o.reasons.map((r) => (
            <li key={r.text} className="flex gap-1.5">
              <span className={`w-3 shrink-0 ${MARK[r.tone].look}`} title={MARK[r.tone].word} aria-label={MARK[r.tone].word}>{MARK[r.tone].mark}</span>
              <span>{r.text}</span>
            </li>
          ))}
        </ul>
      )}
      {!compact && (
        <p className="mt-1 text-[11px] text-muted">
          {o.baseRate ?? (o.cls === "ok" || o.notATrend ? "Record of past companies like it: shown once the history of SEC filings has been scored (not run yet)." : "")}
          {next && o.cls === "ok" ? ` The next report is the next test of this (${next}).` : ""}
        </p>
      )}
    </div>
  );
}

const EVIDENCE_LOOK: Record<Evidence["items"][number]["tone"], string> = { supports: "text-up", warns: "text-down", context: "text-muted" };

/**
 * "Evidence from the latest report" (owner 2026-12-08): what the company's own 10-Q/10-K figures beyond the revenue line
 * say, each tagged supports / warns / context with its period and filing day and a link to the filing. Shown as
 * evidence; none of it is in the estimate unless its own registered test passes.
 */
export function EvidenceFold({ e }: { e: Evidence | null | undefined }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="min-h-8 text-left text-[11px] underline decoration-border underline-offset-2 hover:decoration-fg">
        {open ? "Hide" : "Show"} evidence from the latest report · {evidenceHint(e)}
      </button>
      {open && (
        <ul className="mt-1 space-y-1 text-xs">
          {!e && <li className="text-[11px] text-muted">Not read yet. The company's filed figures are read from the SEC on the server, a few companies a run; this fills in when its turn comes.</li>}
          {e?.items.map((i) => {
            const href = filingLink(e.cik, i.accn);
            return (
              <li key={i.key} className="flex gap-2">
                <span className={`w-16 shrink-0 text-[10px] ${EVIDENCE_LOOK[i.tone]}`}>{i.tone}</span>
                <span className="min-w-0">
                  <span className="font-medium">{i.label}.</span> {i.text}
                  <span className="text-muted"> · {i.asOf ? `quarter to ${i.asOf}` : ""}{i.filed ? `, filed ${i.filed}` : ""}{href ? " · " : ""}</span>
                  {href && <a href={href} target="_blank" rel="noreferrer" className="text-muted underline decoration-border underline-offset-2 hover:decoration-fg">the filing</a>}
                </span>
              </li>
            );
          })}
          {e && e.items.length === 0 && <li className="text-[11px] text-muted">The latest report tags nothing beyond the revenue line that bears on growth (no deferred revenue, contracted work, receivables or inventory figures).</li>}
          {NOT_IN_FIGURES.map((t) => (
            <li key={t} className="flex gap-2 text-[11px] text-muted"><span className="w-16 shrink-0 text-[10px]">not read</span><span>{t}</span></li>
          ))}
          <li className="text-[10px] text-muted">
            From the company's own quarterly and annual reports at the SEC{e?.period ? ` (quarter to ${e.period}${e.filed ? `, filed ${e.filed}` : ""})` : ""}. Evidence only: none of this is in the estimate above unless its own test passes.
          </li>
        </ul>
      )}
    </div>
  );
}

/** The figures' age with when newer ones are due, so 65 days reads as normal and a missed report reads amber. */
export function FreshnessLine({ r, today, earnings }: { r: GrowthRow; today: string; earnings: { date: string; confirmed: boolean } | null }) {
  const f = r.facts;
  if (!f) return null;
  const n = nextReport(f.latestEnd, today, earnings);
  return (
    <p className={`text-[11px] ${n.late ? AMBER : "text-muted"}`} title={n.basis === "usual filing time" ? "No earnings date is stored; small companies file a quarterly report within 45 days of the quarter's end (90 for the annual one)." : `From the catalyst store's ${n.basis}.`}>
      {r.ageNote ?? `Figures for the quarter to ${f.latestEnd}.`} {n.late ? "⚠ " : ""}{n.text[0].toUpperCase()}{n.text.slice(1)}.
    </p>
  );
}

// ------------------------------------------------------------------ explosive lifecycle stage (Explosive tab, v2 cards)

let stagesMemo: Promise<ExplosiveV2Load | null> | null = null;

/** Symbol -> six-stage lifecycle stage, from the Explosive tab's stored v2 cards (its weekly top 60), read once a page. */
export function useExplosiveStages(): Map<string, { stage: Stage6; ranBy: number | null }> | null {
  const fetchV2 = useServerFn(loadExplosiveV2View);
  const [load, setLoad] = useState<ExplosiveV2Load | null>(null);
  useEffect(() => {
    let live = true;
    stagesMemo ??= fetchV2().catch(() => null);
    void stagesMemo.then((l) => live && setLoad(l));
    return () => {
      live = false;
    };
  }, [fetchV2]);
  return useMemo(() => {
    const cards = load?.view?.cards;
    if (!cards) return null;
    const m = new Map<string, { stage: Stage6; ranBy: number | null }>();
    for (const c of cards) if (c.stage6 != null && c.stage6 >= 1 && c.stage6 <= 6) m.set(c.symbol.toUpperCase(), { stage: c.stage6 as Stage6, ranBy: c.ranBy });
    return m;
  }, [load]);
}

/** The lifecycle stage chip, only for a stock on the Explosive tab's cards this week. Descriptive: the stages did not predict on history. */
export function StageChip({ symbol, stages }: { symbol: string; stages: Map<string, { stage: Stage6; ranBy: number | null }> | null }) {
  const s = stages?.get(symbol.toUpperCase());
  if (!s) return null;
  const w = STAGE6_WORDS[s.stage];
  return (
    <span className="rounded border border-border px-1 text-[10px] text-muted" title={`Explosive tab lifecycle stage: ${w.line}. Descriptive only; on history the stages did not predict (2026-12-07-explosive-lifecycle-history). ${UNTESTED}.`}>
      Explosive stage {s.stage}. {w.chip}
    </span>
  );
}

/** For a saved copy written before the outlook existed: the facts-only line (never a chance), worked out on the page. */
const FACTS_ONLY: RevgrowthResults = { family: "revgrowth-2026-12-08", status: "not run", scoredAt: null, headline: "", coverage: null, scored: null };

export type RowExtras = { earnings: { date: string; confirmed: boolean } | null; stages?: Map<string, { stage: Stage6; ranBy: number | null }> | null };

/** The row's "will revenue growth continue?" reading: the stored one, else worked out from its quarters (a saved copy from before the outlook existed). */
function outlookOf(r: GrowthRow): Outlook | null {
  return r.outlook ?? (r.quarters?.length ? outlook({ quarters: r.quarters, results: FACTS_ONLY, facts: r.facts ? { runway: r.facts.runway, noBurn: r.facts.noBurn } : null, shareGrowth: r.trend?.dilution?.growth ?? null, rounded: r.quarters.slice(-8).some((q) => !!q.revenue && q.revenue.lo !== q.revenue.hi), bars: r.trend?.bars ?? null }) : null);
}

/**
 * One company on a single line (nav2, 2026-12-08: the Under $10 cards were a screen tall each): ticker, name, the
 * card's own top line ("Revenue growth: …" with its test badge), the start of its sentence, and the price. Every word
 * and figure is the card's; pressing the line opens the whole card. No row is dropped from a list.
 */
export function GrowthRowLine({ r, live, day }: { r: GrowthRow; live?: LivePrices; day: string | null }) {
  const now = live?.[r.symbol];
  const fresh = now && Number.isFinite(now.price) && now.price > 0 ? now : null;
  const o = useMemo(() => outlookOf(r), [r]);
  const b = o ? BADGE_LOOK[o.badge] : null;
  const look = o ? (o.notATrend ? AMBER : o.firm ? (o.tone === "supports" ? "text-up" : o.tone === "warns" ? "text-down" : "") : "") : "";
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 font-mono font-semibold text-fg">{r.symbol}</span>
          <span className="truncate text-xs text-muted">{r.name}</span>
        </span>
        {o ? (
          <span className="block truncate text-xs" title={`${o.text} ${r.summary}`}>
            <span className="text-muted">Revenue growth: </span>
            <span className={`font-medium ${look}`}>{o.verdict}</span>
          </span>
        ) : (
          <span className="block truncate text-xs text-muted" title={r.summary}>{r.summary}</span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5 sm:flex-row sm:items-center sm:gap-3">
        {o && b && <Pill tone={b.tone} title={o.badgeTitle}>{b.label}</Pill>}
        <span className="whitespace-nowrap text-right font-mono text-fg sm:w-[7.5rem]">
          {fresh ? (
            <span title={`Live. Close on ${day} was ${money(r.close)}.`}>
              {money(fresh.price)} {Number.isFinite(r.close) && r.close > 0 && <span className={`text-xs ${fresh.price >= r.close ? "text-up" : "text-down"}`}>{signed(fresh.price / r.close - 1)}</span>}
            </span>
          ) : (
            <span title={`Close on ${day}`}>{money(r.close)}</span>
          )}
        </span>
      </span>
    </span>
  );
}

/** One company: ticker, name, live price, the sentence, then the visual line. */
export function GrowthRowCard({ r, live, day, today, extras, sq, compact, children }: { r: GrowthRow; live?: LivePrices; day: string | null; today: string; extras: RowExtras; sq: Map<string, SqueezeViewRow> | null; compact: boolean; children?: React.ReactNode }) {
  const now = live?.[r.symbol];
  const fresh = now && Number.isFinite(now.price) && now.price > 0 ? now : null;
  const t = r.trend;
  const look = useMemo(() => outlookOf(r), [r]);
  const leanWords = useMemo(() => (r.lean ? (r.lean.count === 0 ? "no headlines in the 14 days to the list's day" : `${r.lean.count} in the 14 days to ${day ?? "the list's day"}, ${r.lean.lean === "positive" ? "leaning positive" : r.lean.lean === "negative" ? "leaning negative" : "no lean either way"}`) : "headlines not read for the list"), [r.lean, day]);
  return (
    <li className="rounded-lg border border-border p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0">
          <span className="font-mono font-semibold">{r.symbol}</span> <span className="text-xs text-muted">{r.name}</span>
          {!r.counted && <span className="ml-1 text-[10px] text-muted" title={`Already counted in this list in the last ${GROWTH_RULE.horizon} sessions, so not counted again in the record.`}>· listed earlier</span>}
        </span>
        <span className="shrink-0 font-mono text-sm">
          {fresh ? (
            <span title={`Live. Close on ${day} was ${money(r.close)}.`}>
              {money(fresh.price)} {Number.isFinite(r.close) && r.close > 0 && <span className={`text-xs ${fresh.price >= r.close ? "text-up" : "text-down"}`}>{signed(fresh.price / r.close - 1)}</span>}
            </span>
          ) : (
            <span title={`Close on ${day}`}>{money(r.close)}</span>
          )}
        </span>
      </div>
      {look && <GrowthOutlookLine o={look} next={r.facts ? nextReport(r.facts.latestEnd, today, extras.earnings).text : null} compact={compact} />}
      <p className="mt-1 leading-snug">{r.summary}</p>
      <FreshnessLine r={r} today={today} earnings={extras.earnings} />
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <CatalystChip symbol={r.symbol} />
        <EarningsWindowChip symbol={r.symbol} sessions={GROWTH_RULE.horizon} />
        <StageChip symbol={r.symbol} stages={extras.stages ?? null} />
      </div>
      {!compact && <SqueezeChips symbol={r.symbol} map={sq} />}
      {t && !compact && (
        <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 border-t border-border pt-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <RevenueBars t={t} notATrend={look?.notATrend ?? null} />
          <CashAndMargin t={t} />
          <div className="space-y-1.5">
            <RunwayBar t={t} />
            <DilutionLine t={t} />
          </div>
        </div>
      )}
      {t && !compact && (
        <div className="mt-1.5">
          <HeadlineList t={t} summary={leanWords} symbol={r.symbol} name={r.name} />
        </div>
      )}
      {!compact && look && look.cls !== "too-few" && look.cls !== "no-revenue" && <EvidenceFold e={r.evidence} />}
      {children}
    </li>
  );
}
