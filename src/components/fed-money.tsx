import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { RangeChips } from "@/components/ui/chart-kit";
import { axisMonth, chartSummary, fitRanges } from "@/lib/chart-kit";
import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FOMC_MEETINGS } from "@/lib/outside/release-calendar";
import { FeedBlock, Panel, Table, day, tone, usd, useFeed, when } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { loadFactorReturnsView, loadFedMoneyView } from "@/lib/fed-money.functions";
import { H41_PAGE, H8_PAGE, NYFED_RATES_PAGE, NYFED_RRP_PAGE, NYFED_SOMA_PAGE, REF_RATES, changeOver, daysAboveTop, policySpread, type H8Week, type RefRate } from "@/lib/outside/fed-money";
import { FRENCH_PAGE, lagDays } from "@/lib/outside/french-factors";
import { fmtSignedPct } from "@/components/ui/format";
import { signedMinus } from "@/lib/signed-text";

// Economy tab, "Fed and money markets", and What works tab, "Factor returns" (owner 2026-12-07). Every figure comes
// from the site's kept copy (the collector reads the sources); missing figures show "–". Context only: nothing here is
// a pick, a forecast or a score.

const DASH = "–";
const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const rate = (x: number | null | undefined) => (ok(x) ? `${x.toFixed(2)}%` : DASH);
const bpText = (x: number | null | undefined) => (ok(x) ? `${signedMinus(x, 0)} bp` : DASH);
/** Billions of dollars as money ("$2.91T", "$876.0M"). */
const bn = (x: number | null | undefined) => (ok(x) ? usd(x * 1e9) : DASH);
const bnSigned = (x: number | null | undefined) => (ok(x) ? `${x > 0 ? "+" : ""}${usd(x * 1e9)}` : DASH);
const pctSigned = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, DASH);
const t = (d: string) => Date.parse(`${d}T12:00:00Z`);
const axisDate = (x: number) => axisMonth(x);
const tipDate = (x: number) => new Date(x).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const NAMES: Record<RefRate, string> = {
  SOFR: "SOFR (secured overnight financing rate)",
  EFFR: "Effective fed funds rate",
  OBFR: "Overnight bank funding rate",
  TGCR: "Tri-party general collateral rate",
  BGCR: "Broad general collateral rate",
};

/** Fed decision days inside a chart's span (charts-b: release markers, from the site's FOMC calendar). */
function fedDays(data: Array<Record<string, number | null>>): number[] {
  const ts = data.map((d) => d.t).filter((x): x is number => typeof x === "number");
  if (ts.length < 2) return [];
  const a = Math.min(...ts);
  const b = Math.max(...ts);
  return FOMC_MEETINGS.map((m) => Date.parse(`${m.decision}T12:00:00Z`)).filter((x) => x >= a && x <= b);
}

function Chart({ data: all, lines, unit, label, fed = false }: { data: Array<Record<string, number | null>>; lines: Array<{ key: string; label: string; color: string; dash?: string }>; unit: "rate" | "bn"; label: string; fed?: boolean }) {
  // charts-d: range chips (1M, 6M, 1Y, 5Y), only the spans the kept series fills; the whole series by default.
  const ranges = useMemo(() => fitRanges(all.map((d) => ({ t: d.t as number, v: 0 }))).filter((r) => r.ms >= 28 * 86_400_000), [all]);
  const [range, setRange] = useState("All");
  const picked = ranges.find((r) => r.label === range) ?? null;
  const data = useMemo(() => {
    if (!picked || !all.length) return all;
    const end = Math.max(...all.map((d) => d.t as number));
    const cut = all.filter((d) => (d.t as number) >= end - picked.ms);
    return cut.length >= 2 ? cut : all;
  }, [all, picked]);
  if (all.length < 2) return <p className="text-sm text-muted">{DASH} Not enough history kept yet for a chart.</p>;
  const first = lines[0];
  const summary = chartSummary(data.map((d) => ({ t: d.t as number, v: d[first.key] as number })), unit === "rate" ? { unit: "level", suffix: "%", moveSuffix: " percentage points" } : { unit: "price", digits: 0, prefix: "$", suffix: "B" });
  const marks = fed ? fedDays(data) : [];
  return (
    <figure>
    {ranges.length > 0 && (
      <div className="mb-1">
        <RangeChips ranges={[...ranges, { label: "All", ms: Infinity, title: "Every point kept" }]} value={range} onChange={setRange} label={`${label}: time range`} />
      </div>
    )}
    <div className="h-44 w-full" role="group" aria-label={`${label}${summary ? `: ${first.label} ${summary}` : ""}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={axisDate} minTickGap={40} />
          <YAxis width={56} domain={["auto", "auto"]} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(x: number) => (unit === "rate" ? `${x.toFixed(2)}%` : x >= 1000 ? `$${(x / 1000).toFixed(1)}T` : `$${x.toFixed(0)}B`)} />
          <Tooltip
            formatter={(x: number, k: string) => [unit === "rate" ? rate(x) : bn(x), lines.find((l) => l.key === k)?.label ?? k]}
            labelFormatter={(x: number) => tipDate(x)}
            contentStyle={{ fontSize: 11 }}
          />
          {marks.map((m) => <ReferenceLine key={m} x={m} stroke="var(--color-muted)" strokeDasharray="2 3" strokeOpacity={0.7} label={{ value: "Fed", position: "insideTop", fontSize: 10, fill: "var(--color-muted)" }} />)}
          {lines.map((l) => (
            <Line key={l.key} dataKey={l.key} stroke={l.color} strokeDasharray={l.dash} dot={false} strokeWidth={1.5} isAnimationActive={false} connectNulls type={l.key === "lo" || l.key === "hi" ? "stepAfter" : "linear"} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
    {summary && <figcaption className="mt-1 text-sm">{first.label}: {summary}{marks.length ? ` Dotted lines: the ${marks.length} Fed decision days in this span (the Fed's published calendar).` : ""}</figcaption>}
    </figure>
  );
}

const Legend = ({ items }: { items: Array<{ label: string; color: string; dash?: boolean }> }) => (
  <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted">
    {items.map((i) => (
      <span key={i.label} className="inline-flex items-center gap-1">
        <svg width="18" height="6" aria-hidden="true"><line x1="0" y1="3" x2="18" y2="3" stroke={i.color} strokeWidth="2" strokeDasharray={i.dash ? "4 3" : undefined} /></svg>
        {i.label}
      </span>
    ))}
  </p>
);

/** "as of Dec 4, 2026 · read Dec 7, 3:04 PM EST" */
const Age = ({ asOf, readAt, every }: { asOf: string | null | undefined; readAt: string | null | undefined; every: string }) => (
  <span className="text-xs text-muted">
    Figures as of {asOf ? day(asOf) : DASH}; read {readAt ? when(readAt) : DASH} (the site's collector reads this source {every}).
  </span>
);

export function FedMoneyCard() {
  const v = useFeed(useServerFn(loadFedMoneyView));
  const ny = v === undefined ? undefined : v === null ? null : v.nyfed;
  const board = v === undefined ? undefined : v === null ? null : v.board;
  return (
    <Panel
      title="Fed and money markets"
      intro="What overnight borrowing costs against the Fed's target, how much cash the Fed's balance sheet leaves in the banking system, and what banks are doing with deposits and loans. From the New York Fed and the Federal Reserve Board."
    >
      <FeedBlock title="Overnight rates against the Fed's target range" feed={ny} href={NYFED_RATES_PAGE} hold="min-h-[40rem]">
        {(d) => {
          const r = d.rates;
          const s = policySpread(r);
          if (!r || !s) return <p className="text-sm text-muted">{DASH}</p>;
          const above = daysAboveTop(r, 90);
          const effrBy = new Map(r.EFFR.map((p) => [p.d, p]));
          let lastRange: { lo?: number; hi?: number } = {};
          const chart = r.SOFR.map((p) => {
            const e = effrBy.get(p.d);
            if (e?.lo != null) lastRange = { lo: e.lo, hi: e.hi };
            return { t: t(p.d), sofr: p.r, effr: e?.r ?? null, lo: lastRange.lo ?? null, hi: lastRange.hi ?? null };
          });
          const rows = REF_RATES.map((k) => {
            const list = r[k];
            const last = list[list.length - 1];
            const month = changeOver(list, (p) => p.r, 30);
            return [NAMES[k], last ? day(last.d) : DASH, rate(last?.r), ok(month?.diff) ? <span key="m" className={tone(month.diff)}>{bpText(month.diff * 100)}</span> : DASH, ok(last?.v) ? bn(last.v) : DASH];
          });
          return (
            <div className="space-y-2">
              <p className="text-sm">
                SOFR {rate(s.sofr)} on {day(s.date)}; the Fed's target range {ok(s.lo) && ok(s.hi) ? `${s.lo.toFixed(2)}% to ${s.hi.toFixed(2)}%` : DASH}. SOFR against the top of the range: <span className={tone(s.sofrVsTopBp)}>{bpText(s.sofrVsTopBp)}</span>; against the effective fed funds rate: {bpText(s.sofrVsEffrBp)}. The dearest 1% of SOFR trades against the top: {bpText(s.p99VsTopBp)}.
                {above && above.of > 0 ? ` SOFR printed above the top of the range on ${above.above} of the last ${above.of} published days (90 days).` : ""}
              </p>
              <Chart data={chart} unit="rate" fed label="Overnight rates against the Fed's target range" lines={[{ key: "sofr", label: "SOFR", color: "var(--color-primary)" }, { key: "effr", label: "EFFR", color: "var(--color-muted)", dash: "4 3" }, { key: "hi", label: "Top of range", color: "var(--color-border)" }, { key: "lo", label: "Bottom of range", color: "var(--color-border)" }]} />
              <Legend items={[{ label: "SOFR", color: "var(--color-primary)" }, { label: "Effective fed funds", color: "var(--color-muted)", dash: true }, { label: "Target range", color: "var(--color-border)" }]} />
              <Table head={["Rate", "Published for", "Rate", "Change, 30 days", "Volume"]} rows={rows} />
              <p className="text-xs text-muted">
                SOFR is the cost of borrowing cash overnight with Treasuries as security; the effective fed funds rate is what banks charge each other unsecured. The Fed steers both inside its target range. SOFR at or above the top of the range has in the past been a sign that cash was scarce in money markets (as at the September 2019 repo squeeze); well inside it, cash is plentiful. One point per published business day over the past year. <Age asOf={s.date} readAt={ny?.readAt} every="every 6 hours" />
              </p>
            </div>
          );
        }}
      </FeedBlock>

      <FeedBlock title="Bank reserves, the reverse repo and the Treasury's cash" feed={board} href={H41_PAGE}>
        {(d) => {
          const w = d.h41;
          const last = w?.[w.length - 1];
          if (!w || !last) return <p className="text-sm text-muted">{DASH}</p>;
          const rrp = ny?.data?.rp?.rrp ?? [];
          const rrpLast = rrp[rrp.length - 1];
          const repo = (ny?.data?.rp?.repo ?? []).filter((x) => rrpLast && t(x.d) > t(rrpLast.d) - 30 * 86400_000);
          const repoPeak = repo.reduce<{ d: string; bn: number } | null>((a, x) => (!a || x.bn > a.bn ? x : a), null);
          const res4 = changeOver(w, (x) => x.reserves, 28);
          return (
            <div className="space-y-2">
              <p className="text-sm">
                Reserves banks hold at the Fed: {bn(last.reserves)} on {day(last.d)} ({bnSigned(res4?.diff)} over four weeks). Overnight reverse repo: {bn(last.onrrp)}. Treasury General Account: {bn(last.tga)}.
                {rrpLast ? ` Latest daily reverse repo result: ${bn(rrpLast.bn)} from ${rrpLast.cpty ?? DASH} counterparties on ${day(rrpLast.d)}.` : ""}
                {repoPeak ? ` The Fed's repo operations lent at most ${bn(repoPeak.bn)} on one day in the last 30 days (${day(repoPeak.d)}).` : ""}
              </p>
              <Chart data={w.map((x) => ({ t: t(x.d), reserves: x.reserves, onrrp: x.onrrp, tga: x.tga }))} unit="bn" fed label="Bank reserves, the reverse repo and the Treasury's cash" lines={[{ key: "reserves", label: "Reserves", color: "var(--color-primary)" }, { key: "tga", label: "Treasury General Account", color: "var(--color-muted)", dash: "4 3" }, { key: "onrrp", label: "Overnight reverse repo", color: "var(--color-down)" }]} />
              <Legend items={[{ label: "Reserves", color: "var(--color-primary)" }, { label: "Treasury General Account", color: "var(--color-muted)", dash: true }, { label: "Overnight reverse repo", color: "var(--color-down)" }]} />
              <p className="text-xs text-muted">
                Reserves are the cash banks keep at the Fed. Money parked at the Fed's overnight reverse repo (by money-market funds, mostly) and the Treasury's own account at the Fed both draw cash out of the banking system, so when they rise reserves tend to fall, and the other way round. Wednesday levels from the H.4.1 release, published each Thursday; the last 60 weeks. Daily figures from the{" "}
                <a href={NYFED_RRP_PAGE} className="underline underline-offset-2" target="_blank" rel="noreferrer">New York Fed's operation results</a>. <Age asOf={last.d} readAt={board?.readAt} every="every 12 hours" />
              </p>
            </div>
          );
        }}
      </FeedBlock>

      <FeedBlock title="The Fed's balance sheet, week by week" feed={board} href={NYFED_SOMA_PAGE}>
        {(d) => {
          const w = d.h41;
          const soma = ny?.data?.soma ?? null;
          if (!w?.length && !soma?.length) return <p className="text-sm text-muted">{DASH}</p>;
          type Row<T extends { d: string }> = { label: string; rows: T[] | null | undefined; pick: (r: T) => number | null };
          const line = <T extends { d: string }>(x: Row<T>) => {
            const wk = changeOver(x.rows, x.pick, 7);
            const m = changeOver(x.rows, x.pick, 28);
            const y = changeOver(x.rows, x.pick, 364);
            const lastD = x.rows?.filter((r) => x.pick(r) != null).at(-1)?.d;
            const cell = (c: ReturnType<typeof changeOver>) => (ok(c?.diff) ? <span className={tone(c.diff)}>{bnSigned(c.diff)}</span> : DASH);
            return [x.label, lastD ? day(lastD) : DASH, bn(wk?.now), cell(wk), cell(m), cell(y)];
          };
          return (
            <div className="space-y-1">
              <Table
                head={["", "As of", "Level", "On the week", "Over 4 weeks", "Over a year"]}
                rows={[
                  line({ label: "Total assets (H.4.1)", rows: w, pick: (r) => r.totalAssets }),
                  line({ label: "Treasuries held (SOMA)", rows: soma, pick: (r) => r.tsy }),
                  line({ label: "Mortgage-backed securities held (SOMA)", rows: soma, pick: (r) => r.mbs }),
                ]}
              />
              <p className="text-xs text-muted">
                The Fed buys bonds to add cash to the system and lets them run off to take it out. Holdings are at face value from the New York Fed's System Open Market Account summary (each Wednesday); total assets from the Board's H.4.1 consolidated statement. <Age asOf={w?.at(-1)?.d ?? soma?.at(-1)?.d} readAt={board?.readAt} every="every 12 hours" />
              </p>
            </div>
          );
        }}
      </FeedBlock>

      <FeedBlock title="Bank deposits and loans" feed={board} href={H8_PAGE}>
        {(d) => {
          const h8 = d.h8;
          const last = h8?.[h8.length - 1];
          if (!h8 || !last) return <p className="text-sm text-muted">{DASH}</p>;
          const growth = (pick: (r: H8Week) => number | null) => {
            const y = changeOver(h8, pick, 364);
            const m = changeOver(h8, pick, 28);
            return { y: ok(y?.diff) && ok(y?.prior) && y.prior !== 0 ? y.diff / y.prior : null, m: ok(m?.diff) && ok(m?.prior) && m.prior !== 0 ? m.diff / m.prior : null };
          };
          const rows = (
            [
              ["Deposits", (r) => r.deposits],
              ["Loans and leases", (r) => r.loans],
              ["Securities", (r) => r.securities],
              ["Total assets", (r) => r.totalAssets],
            ] as Array<[string, (r: H8Week) => number | null]>
          ).map(([label, pick]) => {
            const g = growth(pick);
            return [label, bn(pick(last)), <span key="m" className={tone(g.m)}>{pctSigned(g.m)}</span>, <span key="y" className={tone(g.y)}>{pctSigned(g.y)}</span>];
          });
          return (
            <div className="space-y-2">
              <Chart data={h8.map((x) => ({ t: t(x.d), deposits: x.deposits, loans: x.loans }))} unit="bn" label="Bank deposits and loans" lines={[{ key: "deposits", label: "Deposits", color: "var(--color-primary)" }, { key: "loans", label: "Loans and leases", color: "var(--color-muted)", dash: "4 3" }]} />
              <Legend items={[{ label: "Deposits", color: "var(--color-primary)" }, { label: "Loans and leases", color: "var(--color-muted)", dash: true }]} />
              <Table head={[`Week to ${day(last.d)}`, "Level", "Over 4 weeks", "Over a year"]} rows={rows} />
              <p className="text-xs text-muted">
                All commercial banks in the US, seasonally adjusted, from the H.8 release (published each Friday for the week to the Wednesday nine days earlier; recent weeks are revised). Deposits shrinking while loans grow means banks are lending out more of what they hold; both shrinking has in the past gone with tighter credit. <Age asOf={last.d} readAt={board?.readAt} every="every 12 hours" />
              </p>
            </div>
          );
        }}
      </FeedBlock>
    </Panel>
  );
}

export function FactorReturnsCard() {
  const v = useFeed(useServerFn(loadFactorReturnsView));
  return (
    <Panel
      title="Factor returns (Fama-French)"
      intro="How the standard research factors have done lately: each is a paper portfolio long one group of US stocks and short another, before costs. From Kenneth R. French's data library, which every result on this tab is measured against."
    >
      <FeedBlock title="Last day, month to date, year to date and 12 months" feed={v} href={FRENCH_PAGE}>
        {(f) => {
          const lag = lagDays(f.asOfDay, Date.now());
          const cell = (x: number | null) => <span className={tone(x)}>{pctSigned(x, 2)}</span>;
          return (
            <div className="space-y-2">
              <p className="text-sm">
                The library's newest day is {day(f.asOfDay)}, {lag} days ago. It is rebuilt from the CRSP stock database about once a month{f.crsp ? ` (this build: ${f.crsp.slice(0, 4)}-${f.crsp.slice(4)})` : ""}, so its figures run one to two months behind the market. "Month to date" is the month of that day and "year to date" its year.
              </p>
              <Table
                head={["Factor", `Last day (${day(f.asOfDay)})`, "Month to date", "Year to date", f.twelveFrom ? `12 months (${f.twelveFrom} to ${f.asOfDay.slice(0, 7)})` : "12 months"]}
                rows={f.lines.map((l) => [`${l.label} (${l.id})`, cell(l.lastDay), cell(l.monthToDate), cell(l.yearToDate), cell(l.twelveMonths)])}
              />
              <Fold summary="What each factor is" hint="and how the figures are worked out">
                <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
                  {f.lines.map((l) => (
                    <li key={l.id}>
                      <span className="font-medium text-fg">{l.label} ({l.id})</span>: {l.plain}
                    </li>
                  ))}
                  <li>Daily returns are compounded within the month and the year; the 12-month figure compounds the library's own monthly returns when they reach the same month, else the daily ones. A window with a day the library marks missing shows "{DASH}".</li>
                  <li>These describe the past and are not signals. What the site's own tests found for stock-picking rules built on these sorts is in the sections above and on the Tests tab.</li>
                </ul>
              </Fold>
              <Age asOf={f.asOfDay} readAt={v?.readAt} every="once a day" />
            </div>
          );
        }}
      </FeedBlock>
    </Panel>
  );
}
