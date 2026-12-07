import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, dash, num, tone, useFeed } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { loadGlobalCommoditiesView, loadWorldEconomyView, type GlobalCommodities } from "@/lib/global-macro.functions";
import { OECD_CLI_PAGE, OECD_CPI_PAGE, OECD_UNE_PAGE, cliWords, monthLabel, type CliRow, type LatestRow } from "@/lib/outside/oecd";
import { PORTWATCH_CREDIT, PORTWATCH_PAGE } from "@/lib/outside/portwatch";
import { JODI_PAGE, type JodiSeriesView } from "@/lib/outside/jodi";

// Global macro sources (2026-12-07): the Economy tab's "World economy" section (OECD), the oil card's JODI block and
// the shipping chokepoints card (IMF PortWatch) on the Commodities tab. Every figure carries its source and month or
// day; missing figures read "–". Context only; none is used in any score.

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const signed = (x: number | null | undefined, d = 2, unit = "") => (ok(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}${unit}` : dash);
const pctOf = (x: number | null | undefined) => (ok(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(1)}%` : dash);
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

export function WorldEconomyCard() {
  const v = useFeed(useServerFn(loadWorldEconomyView), 30 * 60_000);
  const oecd = v === undefined ? undefined : v === null ? null : v.oecd;
  return (
    <Panel title="World economy" intro="The OECD's leading indicators, unemployment and inflation for the big economies, read from the OECD's own data API. Monthly figures, each with its month.">
      <FeedBlock title="Composite leading indicators (amplitude adjusted)" feed={oecd} href={OECD_CLI_PAGE}>
        {(d) => (
          <div className="space-y-1">
            <CliTable rows={d.cli} />
            <p className="text-xs text-muted">
              The OECD builds each economy&apos;s indicator from data that tend to turn before the business cycle does (orders, confidence, building permits, share prices, interest-rate spreads). 100 is the economy&apos;s long-run trend: above 100 means activity is expected above trend in the coming months, and a rising line means growth is expected to pick up. Changes are in index points. The OECD no longer publishes an &quot;OECD total&quot; leading indicator, so the G20 is shown instead.
            </p>
          </div>
        )}
      </FeedBlock>
      <FeedBlock title="Unemployment rate (harmonised, seasonally adjusted)" feed={oecd} href={OECD_UNE_PAGE}>
        {(d) => <LatestTable rows={d.unemployment} unit="%" prevLabel="Month before" />}
      </FeedBlock>
      <FeedBlock title="Consumer prices, change on a year earlier" feed={oecd} href={OECD_CPI_PAGE}>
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
/** Commodities tab: ships a day through the main sea chokepoints, seven-day average against the same days a year earlier. */
export function ChokepointsCard() {
  const v = useGlobalCommodities();
  const f = v === undefined ? undefined : v === null ? null : v.portwatch;
  return (
    <Panel title="Shipping chokepoints (IMF PortWatch)" intro="Ships a day through the sea lanes most trade and oil pass through, counted from satellite ship-position signals.">
      <FeedBlock title="Transits, seven-day average" feed={f} href={PORTWATCH_PAGE}>
        {(d) => (
          <div className="space-y-1">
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
            <p className="text-xs text-muted">
              Averages of the newest seven days PortWatch has (it updates about once a week, so the newest day is usually a week or more old) against the same seven weekdays 52 weeks earlier. A ship is counted once when it crosses the chokepoint&apos;s boundary. {PORTWATCH_CREDIT}
            </p>
          </div>
        )}
      </FeedBlock>
    </Panel>
  );
}
