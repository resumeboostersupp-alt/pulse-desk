import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, dash, num, tone, useFeed } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { loadGlobalCommoditiesView, loadWorldEconomyView, type GlobalCommodities } from "@/lib/global-macro.functions";
import { OECD_CLI_PAGE, OECD_CPI_PAGE, OECD_UNE_PAGE, cliWords, monthLabel, type CliRow, type LatestRow } from "@/lib/outside/oecd";
import { PORTWATCH_CREDIT, PORTWATCH_PAGE, type Chokepoint } from "@/lib/outside/portwatch";
import { JODI_PAGE, type JodiSeriesView } from "@/lib/outside/jodi";
import { fmtSignedPct } from "@/components/ui/format";
import { signedMinus } from "@/lib/signed-text";

// Global macro sources (2026-12-07): the Economy tab's "World economy" section (OECD), the oil card's JODI block and
// the shipping chokepoints card (IMF PortWatch) on the Commodities tab. Every figure carries its source and month or
// day; missing figures read "–". Context only; none is used in any score.

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const signed = (x: number | null | undefined, d = 2, unit = "") => (ok(x) ? `${signedMinus(x, d)}${unit}` : dash);
const pctOf = (x: number | null | undefined) => fmtSignedPct(x, 1, dash);
const fixed = (x: number | null | undefined, d = 1) => (ok(x) ? x.toFixed(d) : dash);
const dayLabel = (iso: string | null | undefined) => {
  if (!iso) return dash;
  const t = Date.parse(`${iso}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : dash;
};

/** A small line of finite values, oldest on the left; an optional dashed level (100 for the CLI). */
function Spark({ values, label, level }: { values: number[]; label: string; level?: number }) {
  const xs = values.filter((v) => Number.isFinite(v));
  if (xs.length < 2) return <span className="text-muted">{dash}</span>;
  const w = 96;
  const h = 24;
  const all = level != null ? [...xs, level] : xs;
  const max = Math.max(...all);
  const min = Math.min(...all);
  const span = max - min || 1;
  const y = (v: number) => (h - 2 - ((v - min) / span) * (h - 4)).toFixed(1);
  const points = xs.map((v, i) => `${((i / (xs.length - 1)) * (w - 2) + 1).toFixed(1)},${y(v)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className="inline-block h-6 w-24 align-middle text-fg">
      {level != null && <line x1="0" x2={w} y1={y(level)} y2={y(level)} stroke="currentColor" strokeOpacity="0.3" strokeDasharray="2 2" />}
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

// ------------------------------------------------------------------ Economy tab: World economy

function CliTable({ rows }: { rows: CliRow[] }) {
  if (!rows.length) return <p className="text-sm text-muted">{dash}</p>;
  return (
    <Table
      head={["Economy", "Month", "Level", "1 month", "3 months", "Last 12 months", "In plain words"]}
      min={680}
      rows={rows.map((r) => [
        r.name,
        monthLabel(r.period),
        fixed(r.level, 2),
        <span key="1" className={tone(r.ch1)}>{signed(r.ch1)}</span>,
        <span key="3" className={tone(r.ch3)}>{signed(r.ch3)}</span>,
        <Spark key="s" values={r.series.map((o) => o.value)} level={100} label={`${r.name} leading indicator, ${monthLabel(r.series[0]?.period ?? "")} to ${monthLabel(r.period)}`} />,
        <span key="w" className="font-sans">{cliWords(r)}</span>,
      ])}
    />
  );
}

function LatestTable({ rows, unit, prevLabel }: { rows: LatestRow[]; unit: string; prevLabel: string }) {
  if (!rows.length) return <p className="text-sm text-muted">{dash}</p>;
  return (
    <Table
      head={["Economy", "Month", "Latest", prevLabel, "A year earlier"]}
      min={480}
      rows={rows.map((r) => [r.name, monthLabel(r.period), `${fixed(r.value)}${unit}`, ok(r.prev) ? `${fixed(r.prev)}${unit}` : dash, ok(r.yearAgo) ? `${fixed(r.yearAgo)}${unit}` : dash])}
    />
  );
}

/**
 * uiux3: each block holds about its drawn height while the OECD read is out. The three arrived together from one-line
 * "Reading…" placeholders and pushed the rest of Economy › World down: 0.089 of layout shift at 1440 px (0.002 a run
 * before; live check after tabs31: the leading-indicator block 41 → 504 px, the card 235 → 1,305 px).
 */
const WORLD_HOLD = { cli: "min-h-[30rem]", table: "min-h-[18rem]" } as const;

export function WorldEconomyCard() {
  const v = useFeed(useServerFn(loadWorldEconomyView), 30 * 60_000);
  const oecd = v === undefined ? undefined : v === null ? null : v.oecd;
  return (
    <Panel title="World economy" intro="The OECD's leading indicators, unemployment and inflation for the big economies, read from the OECD's own data API. Monthly figures, each with its month.">
      <FeedBlock title="Composite leading indicators (amplitude adjusted)" feed={oecd} href={OECD_CLI_PAGE} hold={WORLD_HOLD.cli}>
        {(d) => (
          <div className="space-y-1">
            <CliTable rows={d.cli} />
            <p className="text-xs text-muted">
              The OECD builds each economy&apos;s indicator from data that tend to turn before the business cycle does (orders, confidence, building permits, share prices, interest-rate spreads). 100 is the economy&apos;s long-run trend: above 100 means activity is expected above trend in the coming months, and a rising line means growth is expected to pick up. Changes are in index points. The OECD no longer publishes an &quot;OECD total&quot; leading indicator, so the G20 is shown instead.
            </p>
          </div>
        )}
      </FeedBlock>
      <FeedBlock title="Unemployment rate (harmonised, seasonally adjusted)" feed={oecd} href={OECD_UNE_PAGE} hold={WORLD_HOLD.table}>
        {(d) => <LatestTable rows={d.unemployment} unit="%" prevLabel="Month before" />}
      </FeedBlock>
      <FeedBlock title="Consumer prices, change on a year earlier" feed={oecd} href={OECD_CPI_PAGE} hold={WORLD_HOLD.table}>
        {(d) => (
          <div className="space-y-1">
            <LatestTable rows={d.cpi} unit="%" prevLabel="Month before" />
            <p className="text-xs text-muted">All-items consumer price index as each country publishes it. An economy the OECD did not answer for shows no row.</p>
          </div>
        )}
      </FeedBlock>
      <p className="text-xs text-muted">
        IMF World Economic Outlook projections are not shown: the IMF&apos;s site (www.imf.org) turned down this site&apos;s first request on Dec 7, 2026 (answer 403), so it is not asked again and no other site is used for the same figures.
      </p>
    </Panel>
  );
}

// ------------------------------------------------------------------ Commodities tab: one shared read

let shared: { at: number; value: Promise<GlobalCommodities | null> } | null = null;
const SHARED_MS = 10 * 60_000;

/** The Commodities tab's global feeds, fetched once for the page however many blocks ask, and again after ten minutes. */
function useGlobalCommodities(): GlobalCommodities | null | undefined {
  const read = useServerFn(loadGlobalCommoditiesView);
  const [v, setV] = useState<GlobalCommodities | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (!shared || Date.now() - shared.at > SHARED_MS) shared = { at: Date.now(), value: read().catch(() => null) };
    shared.value.then((x) => alive && setV((old) => x ?? old ?? null));
    return () => {
      alive = false;
    };
  }, [read]);
  return v;
}

const s = <T,>(x: T[] | null | undefined): T[] => x ?? [];
const JODI_ROWS = ["production", "stocks", "demand"] as const;

function JodiSeriesTable({ s }: { s: JodiSeriesView }) {
  const shown = s.economies.filter((e) => e.latest);
  return (
    <div>
      <p className="text-xs font-medium">
        {s.label} <span className="font-normal text-muted">({s.units})</span>
      </p>
      {shown.length ? (
        <Table
          head={["Economy", "Month", "Latest", "On the month"]}
          min={320}
          rows={shown.map((e) => [e.name, monthLabel(e.latest!.month), num(e.latest!.value), e.prev ? <span key="c" className={tone(e.latest!.value - e.prev.value)}>{signed(e.latest!.value - e.prev.value, 0)}</span> : dash])}
        />
      ) : (
        <p className="text-xs text-muted">{dash}</p>
      )}
      {s.reporters ? (
        <p className="mt-1 text-[11px] text-muted">
          Sum of the {s.reporters.economies} economies that reported both {monthLabel(s.reporters.prevMonth)} and {monthLabel(s.reporters.month)}: {num(s.reporters.total)} in {monthLabel(s.reporters.month)} (<span className={tone(s.reporters.change)}>{signed(s.reporters.change, 0)}</span> on the month). Not a world total.
        </p>
      ) : null}
    </div>
  );
}

/** The oil card's block: JODI monthly crude production, closing stocks and oil demand. */
export function JodiOilBlock() {
  const v = useGlobalCommodities();
  const f = v?.jodi;
  const missing = s(f?.data?.series)
    .filter((x) => JODI_ROWS.includes(x.id as (typeof JODI_ROWS)[number]))
    .flatMap((x) => x.economies.filter((e) => !e.latest).map((e) => e.name));
  const blank = [...new Set(missing)].filter((n) => missing.filter((m) => m === n).length === JODI_ROWS.length);
  return (
    <section>
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted">Oil supply and demand (JODI)</h4>
      {v === undefined && <p className="mt-1 text-xs text-muted">Reading…</p>}
      {v === null && <p className="mt-1 text-xs text-muted">{dash} Could not be read just now.</p>}
      {f && !f.data && <p className="mt-1 text-xs text-muted">{dash} {f.note ?? ""}</p>}
      {f?.data && (
        <Fold summary={`Monthly, to ${monthLabel(f.data.latestMonth ?? "")}`} hint="production, stocks, demand by country" className="mt-1 rounded-lg border border-border bg-bg">
          <div className="space-y-3">
            {f.data.series
              .filter((x) => JODI_ROWS.includes(x.id as (typeof JODI_ROWS)[number]))
              .map((x) => (
                <JodiSeriesTable key={x.id} s={x} />
              ))}
            {blank.length > 0 && <p className="text-[11px] text-muted">No figure in JODI&apos;s public file for: {blank.join(", ")} (blank or confidential there).</p>}
          </div>
        </Fold>
      )}
      <p className="mt-1 text-[11px] text-muted">
        Source:{" "}
        <a href={JODI_PAGE} target="_blank" rel="noreferrer" className="underline underline-offset-2">
          JODI-Oil World Database
        </a>
        {f?.readAt ? `, stored ${dayLabel(f.readAt.slice(0, 10))}` : ""}. Each country&apos;s own latest month; JODI publishes about two months behind. {f?.data && f.note ? f.note : ""}
      </p>
    </section>
  );
}
/** How a chokepoint's traffic compares with a year earlier, in a word. Descriptive bands, fixed here; not a forecast. */
export function chokeBand(vsYear: number | null | undefined): { word: string; cls: string } {
  if (!ok(vsYear)) return { word: "no year-ago figure", cls: "border-border text-muted" };
  if (vsYear <= -0.25) return { word: "far below a year ago", cls: "border-down text-down" };
  if (vsYear <= -0.1) return { word: "below a year ago", cls: "border-down/60 text-down" };
  if (vsYear >= 0.1) return { word: "busier than a year ago", cls: "border-up/60 text-up" };
  return { word: "about the same as a year ago", cls: "border-border text-muted" };
}

/** Daily ships as a filled line, with the year-earlier average as a dashed level and each day readable on hover. */
function TransitChart({ daily, yearAgo, name }: { daily: Array<{ date: string; ships: number }>; yearAgo: number | null; name: string }) {
  const xs = daily.filter((d) => Number.isFinite(d.ships));
  if (xs.length < 2) return <div className="grid h-20 place-items-center text-xs text-muted">no daily figures</div>;
  const w = 280, h = 80, padT = 6, padB = 4;
  const vals = xs.map((d) => d.ships);
  const all = ok(yearAgo) ? [...vals, yearAgo] : vals;
  const max = Math.max(...all), min = Math.min(...all);
  const span = max - min || 1;
  const x = (i: number) => (i / (xs.length - 1)) * w;
  const y = (v: number) => padT + (1 - (v - min) / span) * (h - padT - padB);
  const line = xs.map((d, i) => `${x(i).toFixed(1)},${y(d.ships).toFixed(1)}`).join(" ");
  const below = ok(yearAgo) && vals[vals.length - 1] < yearAgo * 0.9;
  const above = ok(yearAgo) && vals[vals.length - 1] > yearAgo * 1.1;
  const tint = below ? "var(--color-down)" : above ? "var(--color-up)" : "var(--color-primary)";
  const id = `tc-${name.replace(/[^a-z]/gi, "")}`;
  const step = w / xs.length;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={`${name}: ships a day, ${dayLabel(xs[0].date)} to ${dayLabel(xs[xs.length - 1].date)}${ok(yearAgo) ? `; dashed line: ${yearAgo.toFixed(1)} a day a year earlier` : ""}`} className="block h-20 w-full">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={tint} stopOpacity="0.35" />
          <stop offset="100%" stopColor={tint} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${h} ${line} ${w},${h}`} fill={`url(#${id})`} />
      {ok(yearAgo) && <line x1="0" x2={w} y1={y(yearAgo)} y2={y(yearAgo)} stroke="var(--color-muted)" strokeOpacity="0.7" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
      <polyline points={line} fill="none" stroke={tint} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {xs.map((d, i) => (
        <rect key={d.date} x={Math.max(0, x(i) - step / 2)} y="0" width={step} height={h} fill="transparent">
          <title>{`${dayLabel(d.date)}: ${d.ships} ships`}</title>
        </rect>
      ))}
    </svg>
  );
}

/** All chokepoints at a glance: this week's traffic against a year earlier, bars out from a centre line, most reduced first. */
function ChokeCompare({ points }: { points: Chokepoint[] }) {
  const rows = points.filter((p) => ok(p.vsYear)).sort((a, b) => a.vsYear! - b.vsYear!);
  const [grown, setGrown] = useState(false);
  useEffect(() => { const t = setTimeout(() => setGrown(true), 30); return () => clearTimeout(t); }, []);
  if (rows.length < 2) return null;
  const max = Math.max(...rows.map((p) => Math.abs(p.vsYear!)), 0.05);
  return (
    <div className="rounded-lg border border-border bg-bg px-3 py-3">
      <h4 className="text-sm font-semibold">Traffic against a year earlier</h4>
      <p className="text-xs text-muted">Ships a day over the newest seven days, as a change on the same days a year before. Left of the line is fewer ships.</p>
      <ol className="mt-2 space-y-1.5">
        {rows.map((p) => {
          const neg = p.vsYear! < 0;
          const tint = neg ? "var(--color-down)" : "var(--color-up)";
          return (
            <li key={p.id} className="grid grid-cols-[8.5rem_1fr_4rem] items-center gap-2 text-sm sm:grid-cols-[11rem_1fr_4.5rem]">
              <span className="truncate">{p.name}</span>
              <span className="relative h-3 rounded-full bg-border/60" aria-hidden>
                <span className="absolute inset-y-0 left-1/2 w-px bg-border-strong" />
                <span className="absolute inset-y-0 rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none" style={{ background: `linear-gradient(${neg ? 270 : 90}deg, color-mix(in srgb, ${tint} 25%, transparent), ${tint})`, width: grown ? `${Math.max(1, (Math.abs(p.vsYear!) / max) * 50)}%` : "0%", ...(neg ? { right: "50%" } : { left: "50%" }) }} />
              </span>
              <span className={`text-right font-mono tabular-nums ${tone(p.vsYear)}`}>{pctOf(p.vsYear)}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Commodities tab: ships a day through the main sea chokepoints, seven-day average against the same days a year earlier. */
export function ChokepointsCard() {
  const v = useGlobalCommodities();
  const f = v === undefined ? undefined : v === null ? null : v.portwatch;
  return (
    <Panel title="Shipping chokepoints (IMF PortWatch)" intro="Ships a day through the sea lanes most trade and oil pass through, counted from satellite ship-position signals.">
      {/* tabs44: the block's place is held while it reads. "Reading…" held 41 px and the chokepoint cards landed 1,405 px
          tall at 1440, pushing the Marketstack block below off the screen (commodities/lanes 0.11 wide, live check
          51689189383). The hold is under the landed height at every width (one, two, three columns). */}
      <FeedBlock title="Transits, seven-day average" feed={f} href={PORTWATCH_PAGE} hold="min-h-[60rem] xl:min-h-[80rem]">
        {(d) => (
          <div className="space-y-3">
            <ChokeCompare points={d.points} />
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {d.points.map((p) => {
                const band = chokeBand(p.vsYear);
                const share = ok(p.tankers) && ok(p.ships) && p.ships > 0 ? Math.min(1, p.tankers / p.ships) : null;
                const lo = p.daily.length ? Math.min(...p.daily.map((x) => x.ships)) : null;
                const hi = p.daily.length ? Math.max(...p.daily.map((x) => x.ships)) : null;
                return (
                  <li key={p.id} className="rounded-lg border border-border bg-bg p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="truncate text-sm font-semibold">{p.name}</h4>
                        <p className="truncate text-xs text-muted">{p.note}</p>
                      </div>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] ${band.cls}`}>{band.word}</span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="font-mono text-2xl font-semibold tabular-nums">{fixed(p.ships)}</span>
                      <span className="text-xs text-muted">ships a day</span>
                      <span className={`ml-auto font-mono text-sm tabular-nums ${tone(p.vsYear)}`} title={ok(p.yearAgoShips) ? `${fixed(p.yearAgoShips)} a day a year earlier` : undefined}>{pctOf(p.vsYear)} <span className="font-sans text-xs text-muted">on the year</span></span>
                    </div>
                    <div className="mt-2"><TransitChart daily={p.daily} yearAgo={p.yearAgoShips} name={p.name} /></div>
                    <div className="mt-1 flex justify-between font-mono text-[11px] text-muted">
                      <span>{dayLabel(p.daily[0]?.date)}</span>
                      <span>{ok(lo) && ok(hi) ? `low ${lo} · high ${hi}` : ""}</span>
                      <span>{dayLabel(p.to)}</span>
                    </div>
                    <div className="mt-2 text-xs text-muted">
                      <div className="flex justify-between"><span>Tankers</span><span className="font-mono tabular-nums text-fg">{fixed(p.tankers)} a day{share != null ? ` · ${Math.round(share * 100)}% of ships` : ""}</span></div>
                      {share != null && <div className="mt-1 h-1.5 rounded-full bg-border/60" aria-hidden><div className="h-1.5 rounded-full bg-info" style={{ width: `${Math.max(2, share * 100)}%` }} /></div>}
                    </div>
                    <p className="mt-2 text-[11px] text-muted">Dashed line: {ok(p.yearAgoShips) ? `${fixed(p.yearAgoShips)} a day a year earlier` : "no year-ago figure"}. Seven days to {dayLabel(p.to)}.</p>
                  </li>
                );
              })}
            </ul>
            <Fold summary="All figures as a table">
              <Table
                head={["Chokepoint", "Seven days to", "Ships a day", "Tankers a day", "A year earlier", "On the year", "Daily, recent weeks"]}
                min={720}
                rows={d.points.map((p) => [
                  <span key="n">
                    {p.name} <span className="text-muted">({p.note})</span>
                  </span>,
                  dayLabel(p.to),
                  fixed(p.ships),
                  fixed(p.tankers),
                  fixed(p.yearAgoShips),
                  <span key="y" className={tone(p.vsYear)}>{pctOf(p.vsYear)}</span>,
                  <Spark key="s" values={p.daily.map((x) => x.ships)} label={`${p.name}, ships a day, ${dayLabel(p.daily[0]?.date)} to ${dayLabel(p.to)}`} />,
                ])}
              />
            </Fold>
            <p className="text-xs text-muted">
              Averages of the newest seven days PortWatch has (it updates about once a week, so the newest day is usually a week or more old) against the same seven weekdays 52 weeks earlier. A ship is counted once when it crosses the chokepoint&apos;s boundary. The words on each card (&quot;below a year ago&quot; and so on) describe that change in fixed bands: 10% and 25% either way; they are not a forecast. {PORTWATCH_CREDIT}
            </p>
          </div>
        )}
      </FeedBlock>
    </Panel>
  );
}
