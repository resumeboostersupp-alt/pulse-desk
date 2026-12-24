import { nyToday } from "@/lib/game-day";
import { pctPlace } from "@/lib/ordinal";
import { axisMonth, chartSummary } from "@/lib/chart-kit";
import { UntestedChip } from "@/components/ui/untested-chip";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, BarChart, Cell } from "recharts";
import type { Quote } from "@/lib/market.functions";
import { loadMacroView, type MacroView } from "@/lib/macro-markets.functions";
import { loadFxExtraView, type FxExtra } from "@/lib/tab-extras.functions";
import { day, tone, useFeed } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { usePhoneRows } from "@/components/ui/phone-list";
import { ReadAt } from "@/components/ui/read-at";
import { nyTime, priceAge } from "@/lib/feed-freshness";
import { pairOf, pctText } from "@/lib/tab-extras";
import { FULL_MONTH, commodityById, type Curve, type Season } from "@/lib/outside/commodities";
import {
  CB_MEETINGS,
  CCY_FUTURE,
  CFTC_TFF_PAGE,
  DASH,
  carryTable,
  FX_ONLY_TFF,
  UNTESTED,
  curveNote,
  finFuture,
  fromDisagg,
  fromTff,
  positioningGap,
  nextMeeting,
  percentileText,
  ptsText,
  rootOf,
  sessionState,
  signedCount,
  type FrontNext,
  type Positioning,
} from "@/lib/macro-markets";
import { signedFixed } from "@/lib/signed-text";

// Futures, Currencies and market pages, 2026-12-07: session state per row, front against next contract, positioning
// (CFTC) for every group carried, the Treasury curve's 2s10s and 3m10y spreads with their year, policy-rate carry,
// central-bank meeting days, and a "What moves this" panel. Display only: every figure carries its source and date,
// missing figures show "–" with the reason, and nothing here is used in any score or tells which way a price will go.

const ext = { target: "_blank", rel: "noreferrer", className: "underline underline-offset-2" } as const;
const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** The clock, once a minute: session states move with it. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function useMacro(): MacroView | null | undefined {
  return useFeed(useServerFn(loadMacroView), 10 * 60_000);
}

const FUTURES_ORDER = ["Stock indexes", "Interest rates", "Energy", "Metals", "Grains", "Softs", "Livestock", "Currencies", "Crypto", "World stock indexes", "Treasury yields"];

/** The positioning a board future maps to: leveraged funds (TFF) for financial futures, managed money (Disaggregated) for commodities. */
export function positioningFor(id: string, v: MacroView | null | undefined, now: number): Positioning | null {
  const root = rootOf(id);
  if (!root || !v) return null;
  const fin = finFuture(root);
  if (fin) return fromTff(v.tff.data?.find((t) => t.code === fin.cftc), now);
  const def = commodityById(root);
  if (def?.cftc) return fromDisagg(v.commodities?.cot.data?.find((c) => c.code === def.cftc), now);
  return null;
}

type CurveView = { spread: number | null; shape: string | null; front: string; next: string; date: string } | null;
/** Front against next contract, from the financial curve feed or the Commodities tab's curve feed. */
export function curveFor(id: string, v: MacroView | null | undefined): CurveView {
  const root = rootOf(id);
  if (!root || !v) return null;
  const f: FrontNext | undefined = v.finCurves.data?.[root];
  if (f) return { spread: f.spread, shape: f.shape, front: `${f.front.label} ${f.front.price}`, next: `${f.next.label} ${f.next.price}`, date: f.next.date };
  const c: Curve | undefined = v.commodities?.curves.data?.[root];
  if (c && c.points.length >= 2) return { spread: c.frontToNext, shape: c.shape, front: `${c.points[0].label} ${c.points[0].price}`, next: `${c.points[1].label} ${c.points[1].price}`, date: c.points[1].date };
  return null;
}

/** The CFTC contract code a board future's positioning would come from, and the week's rows of that report. */
function positioningSource(id: string, v: MacroView | null | undefined): { code: string | null; rows: ReadonlyArray<{ code: string; date: string }> | null | undefined } {
  const root = rootOf(id);
  const fin = root ? finFuture(root) : null;
  if (fin) return { code: fin.cftc ?? null, rows: v?.tff.data };
  const def = root ? commodityById(root) : undefined;
  return { code: def?.cftc ?? null, rows: v?.commodities?.cot.data };
}

function PosCell({ p, id, v, now }: { p: Positioning | null; id: string; v: MacroView | null | undefined; now: number }) {
  if (!p) {
    const src = positioningSource(id, v);
    const g = positioningGap(src.code, src.rows, now);
    return <span className="text-xs text-muted" title={g.title}>{g.words}</span>;
  }
  return (
    <span title={`${p.who}, CFTC ${p.report} report, positions as of ${p.date}. Net is long less short contracts; ${p.share != null ? `${(p.share * 100).toFixed(1)}% of open interest; ` : ""}place among ${p.weeks} weeks read (about three years).`}>
      <span className="text-xs text-muted">{p.who === "Leveraged funds" ? "Lev. funds" : "Mgd money"} </span>
      <span className={`font-mono ${tone(p.net)}`}>{signedCount(p.net)}</span>
      <span className="ml-1 font-mono text-xs text-muted">({signedCount(p.change)} wk)</span>
      <span className="block text-[11px] text-muted">{ok(p.percentile) ? `${pctPlace(p.percentile)} pct of 3 yrs` : "– (under a year read)"} · {day(p.date)}</span>
    </span>
  );
}

function CurveCell({ c, id }: { c: CurveView; id: string }) {
  const root = rootOf(id);
  if (!c) return <span className="text-muted" title={root ? "No second contract answered on an allowed host" : "No contract months: an index or a yield, not a future"}>{DASH}</span>;
  return (
    <span title={`${c.front} → ${c.next} (closes of ${c.date}). ${root ? curveNote(root) : ""}`}>
      <span className={`font-mono ${tone(c.spread)}`}>{pctText(c.spread, 2)}</span> <span className="text-xs text-muted">{c.shape ?? DASH}</span>
    </span>
  );
}

// ------------------------------------------------------------------ the Treasury curve

function TreasuryCurve({ v }: { v: MacroView }) {
  const t = v.treasury.data;
  const data = useMemo(() => (t?.history ?? []).map((h) => ({ t: Date.parse(`${h.date}T12:00:00Z`), a: h.s2s10, b: h.s3m10 })), [t]);
  return (
    <section className="rounded-lg border border-border p-3">
      <h3 className="text-sm font-medium">Treasury curve: 2s10s and 3m10y</h3>
      {t ? (
        <>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              ["3-month", t.m3],
              ["2-year", t.y2],
              ["10-year", t.y10],
            ].map(([k, x]) => (
              <div key={k as string} className="rounded border border-border px-2 py-1.5">
                <p className="text-xs text-muted">{k as string}</p>
                <p className="font-mono">{ok(x) ? `${x.toFixed(2)}%` : DASH}</p>
              </div>
            ))}
            {[
              ["10y less 2y", t.s2s10, t.s2s10Month, t.s2s10Year],
              ["10y less 3m", t.s3m10, t.s3m10Month, t.s3m10Year],
            ].map(([k, x, m, y]) => (
              <div key={k as string} className="rounded border border-border px-2 py-1.5">
                <p className="text-xs text-muted">{k as string}</p>
                <p className={`font-mono ${tone(x as number | null)}`}>{ptsText(x as number | null)}</p>
                <p className="text-[11px] text-muted">month ago {ptsText(m as number | null)}, year ago {ptsText(y as number | null)}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 h-44">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(x: number) => axisMonth(x)} minTickGap={40} />
                <YAxis width={48} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(x: number) => `${x > 0 ? "+" : ""}${x.toFixed(2)}`} />
                <Tooltip formatter={(x: number, k: string) => [ptsText(x), k === "a" ? "10y less 2y" : "10y less 3m"]} labelFormatter={(x: number) => new Date(x).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} contentStyle={{ fontSize: 11 }} />
                <ReferenceLine y={0} stroke="var(--color-border)" />
                <Line dataKey="a" stroke="var(--color-primary)" dot={false} strokeWidth={1.5} isAnimationActive={false} connectNulls />
                <Line dataKey="b" stroke="var(--color-muted)" dot={false} strokeWidth={1.5} strokeDasharray="4 3" isAnimationActive={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
          {(() => {
            // charts-a: the one plain line, from the drawn 2s10s points (lib/chart-kit chartSummary).
            const line = chartSummary(data.filter((d) => d.a != null).map((d) => ({ t: d.t, v: d.a as number })), { unit: "level", digits: 2, moveSuffix: " percentage points" });
            return line ? <p className="mt-1 text-sm">10-year less 2-year: {line}</p> : null;
          })()}
          <p className="mt-1 text-xs text-muted">
            Solid: 10-year less 2-year; dashed: 10-year less 3-month, in percentage points, one point per published day over the past year. Below zero the curve is inverted: in the past year 2s10s was inverted on {t.inverted2s10Days} and 3m10y on {t.inverted3m10Days} of {t.days} days. US Treasury daily par yield curve, {day(t.date)} <ReadAt at={v.treasury.readAt} every="6 hours" />. An inverted curve has come before past US recessions, but with long and uneven lags; it has not been tested here as a signal.
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted">{DASH} {v.treasury.note ?? "The Treasury's file has not been read yet."}</p>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ the Futures tab

export function FuturesMacro({ board }: { board: Quote[] | null | undefined }) {
  const v = useMacro();
  const now = useMinute();
  const rows = useMemo(() => (board ?? []).filter((q) => q.kind === "futures"), [board]);
  const groups = FUTURES_ORDER.filter((g) => rows.some((r) => (r.group ?? "Other") === g));
  if (rows.some((r) => !FUTURES_ORDER.includes(r.group ?? "Other"))) groups.push("Other");
  const inGroup = (g: string) => rows.filter((r) => (FUTURES_ORDER.includes(r.group ?? "Other") ? r.group : "Other") === g);
  // tabs37: a phone starts with the first 12 markets as drawn (the 134-row table was 8,643 of futures/context's
  // 12,430 px on a phone, live check of 87d463a7); a group's heading goes with its first row.
  const drawn = groups.flatMap(inGroup);
  const place = new Map(drawn.map((r, i) => [r.id, i]));
  const phone = usePhoneRows(12, drawn.length, "markets");
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Sessions, curves and positioning</h2>
      <p className="text-sm text-muted">Each market&apos;s session now, its front contract against the next, and how the CFTC&apos;s largest speculative traders are positioned. {UNTESTED}</p>
      {v === undefined && <p className="mt-2 text-sm text-muted">Reading the CFTC reports, contract months and the Treasury curve…</p>}
      {v === null && <p className="mt-2 text-sm text-muted">These figures did not load just now; the price list above is unaffected.</p>}
      {v && <div className="mt-3"><TreasuryCurve v={v} /></div>}
      {!rows.length && <p className="mt-2 text-sm text-muted">Waiting for the futures price list.</p>}
      {rows.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          {/* tabs37: the market stays in view while its session, curve and positioning scroll sideways on a phone. */}
          <table className="first-frozen w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted">
                <th className="py-1.5 pr-3 font-medium">Market</th>
                <th className="py-1.5 pr-3 font-medium">Session (New York time)</th>
                <th className="py-1.5 pr-3 font-medium text-right">Last quote</th>
                <th className="py-1.5 pr-3 font-medium text-right">Next vs front contract</th>
                <th className="py-1.5 pr-3 font-medium text-right">Positioning (CFTC)</th>
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g}>
                <tr className={phone.rowClass(place.get(inGroup(g)[0]?.id ?? "") ?? 0)}>
                  <td colSpan={5} className="pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-muted">{g}</td>
                </tr>
                {inGroup(g)
                  .map((r) => {
                    const s = sessionState("futures", r.id, now);
                    const age = priceAge(r.asOf ?? null, "futures", now, r.id);
                    return (
                      <tr key={r.id} className={`border-b border-border/60 align-top ${phone.rowClass(place.get(r.id) ?? 0)}`}>
                        <td className="py-1.5 pr-3">
                          <span className="font-medium">{r.symbol}</span> <span className="text-xs text-muted">{r.name}</span>
                        </td>
                        <td className={`py-1.5 pr-3 text-xs ${s.open ? "text-up" : "text-muted"}`}>{s.text}</td>
                        <td className={`py-1.5 pr-3 text-xs ${age.state === "late" ? "text-down" : "text-muted"} text-right`} title={age.text}>
                          {nyTime(r.asOf ?? null, now)}
                          {age.state === "late" ? " · late" : ""}
                        </td>
                        <td className="py-1.5 pr-3 text-right"><CurveCell c={curveFor(r.id, v)} id={r.id} /></td>
                        <td className="py-1.5 pr-3 text-right"><PosCell p={positioningFor(r.id, v, now)} id={r.id} v={v} now={now} /></td>
                      </tr>
                    );
                  })}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {rows.length > 0 && phone.more}
      {v && (
        <Fold summary="How these are read" hint="sessions, contract months, CFTC reports" className="mt-3 rounded-lg border border-border">
          <div className="space-y-2 p-3 text-xs text-muted">
            <p>Sessions: futures Sunday 6 PM to Friday 5 PM New York time with a daily 5 to 6 PM break; grains, softs, livestock, lumber, world indexes and yield indexes by their own exchange hours (src/lib/feed-freshness.ts). Exchange holidays are not known here, so on a holiday the reopening time shown can be early. The last quote&apos;s time is the source&apos;s own trade time, marked late when it is older than the market&apos;s session allows.</p>
            <p>Next vs front: the last close of the second listed contract against the first, from Yahoo Finance&apos;s contract-month quotes (financial futures <ReadAt at={v.finCurves.readAt} every="2 hours" />; commodities <ReadAt at={v.commodities?.curves.readAt} every="2 hours" />). Above zero is contango, below is backwardation. For stock-index, Treasury and currency futures the gap mostly reflects financing cost, dividends or coupons and the rate difference, not supply. World indexes and Treasury yield indexes have no contract months: “–”. {v.finCurves.note ?? ""}</p>
            <p>
              Positioning: the CFTC&apos;s Commitments of Traders. Financial futures (stock indexes, rates, currencies, crypto) use the Traders in Financial Futures report&apos;s leveraged funds (hedge funds and trading advisers) <ReadAt at={v.tff.readAt} every="12 hours" />; commodities use the Disaggregated report&apos;s managed money <ReadAt at={v.commodities?.cot.readAt} every="12 hours" />. Net is long less short contracts; the change is on the week before; the percentile is the share of the other weeks read (about three years) with a lower net. Positions are counted on Tuesday and published on Friday. Shown only where the CFTC carries the contract, and only when the report is under five weeks old. <a href={CFTC_TFF_PAGE} {...ext}>cftc.gov</a>. {v.tff.note ?? ""}
            </p>
            <p>None of this has been tested here as a signal, and nothing reliably predicts where a futures price goes next.</p>
          </div>
        </Fold>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ the Currencies tab

/** Carry (policy rate against the dollar) and the currencies' CFTC positioning and meeting days. Rates come from the FX batch. */
export function FxMacro({ rates }: { rates: FxExtra["rates"] | null | undefined }) {
  const v = useMacro();
  const now = useMinute();
  const r = rates?.value ?? {};
  const usd = r.USD;
  const ccys = ["EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD", "NOK", "SEK"];
  const table = carryTable(Object.fromEntries(Object.entries(r).filter(([, x]) => x != null).map(([c, x]) => [c, { rate: x!.rate, date: x!.date, bank: x!.bank }])), now);
  const carry = [
    ...table.map((t) => ({ ccy: t.ccy, x: r[t.ccy], stale: t.stale, gap: t.vsUsd, rank: t.rank })),
    ...ccys.filter((c) => !table.some((t) => t.ccy === c)).map((ccy) => ({ ccy, x: undefined, stale: null, gap: null, rank: null })),
  ];
  const tffRow = (ccy: string) => {
    const root = CCY_FUTURE[ccy];
    const code = root ? finFuture(root)?.cftc : FX_ONLY_TFF.find((f) => f.ccy === ccy)?.cftc;
    return code ? fromTff(v?.tff.data?.find((t) => t.code === code), now) : null;
  };
  const posCcys = [...Object.keys(CCY_FUTURE), ...FX_ONLY_TFF.map((f) => f.ccy)];
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Carry, positioning and central-bank days</h2>
      <p className="text-sm text-muted">Each currency&apos;s policy rate against the dollar&apos;s, ranked; the next announcement day from the bank&apos;s own calendar; and the CFTC positioning in its future. <UntestedChip /></p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted">
              <th className="py-1.5 pr-3 font-medium">Rank</th>
              <th className="py-1.5 pr-3 font-medium">Currency</th>
              <th className="py-1.5 pr-3 text-right font-medium">Policy rate</th>
              <th className="py-1.5 pr-3 text-right font-medium">vs USD</th>
              <th className="py-1.5 pr-3 font-medium">Next announcement</th>
            </tr>
          </thead>
          <tbody>
            {usd && (
              <tr className="border-b border-border/60">
                <td className="py-1.5 pr-3 text-muted">–</td>
                <td className="py-1.5 pr-3"><span className="font-medium">USD</span> <span className="text-xs text-muted">{usd.bank}</span></td>
                <td className="py-1.5 pr-3 text-right font-mono" title={`${usd.label}; ${usd.source}`}>{usd.rate.toFixed(2)}%<span className="block text-[11px] text-muted">{day(usd.date)}</span></td>
                <td className="py-1.5 pr-3 text-right text-muted">base</td>
                <td className="py-1.5 pr-3 text-xs"><Meeting m={nextMeeting("USD", now)} /></td>
              </tr>
            )}
            {carry.map((c) => (
              <tr key={c.ccy} className="border-b border-border/60">
                <td className="py-1.5 pr-3 font-mono text-xs">{c.rank ?? DASH}</td>
                <td className="py-1.5 pr-3"><span className="font-medium">{c.ccy}</span> <span className="text-xs text-muted">{c.x?.bank ?? CB_MEETINGS.find((b) => b.ccy === c.ccy)?.bank ?? ""}</span></td>
                <td className="py-1.5 pr-3 text-right font-mono" title={c.x ? `${c.x.label}; ${c.x.source}` : "No policy rate read for this currency just now"}>
                  {c.x ? `${c.x.rate.toFixed(2)}%` : DASH}
                  <span className="block text-[11px] text-muted">{c.x ? day(c.x.date) : "not read"}</span>
                </td>
                <td className={`py-1.5 pr-3 text-right font-mono ${tone(c.gap)}`} title={c.stale ? `Left out of the ranking: ${c.stale}` : undefined}>
                  {c.stale ? <span className="text-xs text-down">may be out of date</span> : ptsText(c.gap)}
                </td>
                <td className="py-1.5 pr-3 text-xs"><Meeting m={nextMeeting(c.ccy, now)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Fold summary="How this is worked out" hint="where each rate comes from and which are left out" className="mt-2" inset>
      <p className="text-xs text-muted">
        Policy rates: the Fed&apos;s target range from the New York Fed (middle used), the ECB deposit facility rate, Bank Rate, the Bank of Canada&apos;s target, the SNB policy rate, Norges Bank&apos;s key policy rate, the Riksbank&apos;s policy rate and the RBA cash rate target, each from the bank&apos;s own data service; the yen and the New Zealand dollar from the Bank for International Settlements&apos; weekly table <ReadAt at={rates?.at} every="1 day" />. A rate dated before the bank&apos;s latest announcement day is shown but left out of the ranking.
      </p>
      </Fold>
      <p className="mt-1 text-xs text-muted">Earning the rate gap (carry) has historically come with sharp reversals; the gap has not been tested here as a signal.</p>

      <h3 className="mt-4 text-sm font-medium">CFTC positioning in the currency futures</h3>
      {v === undefined && <p className="mt-1 text-sm text-muted">Reading the CFTC report…</p>}
      {v && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted">
                <th className="py-1.5 pr-3 font-medium">Future</th>
                <th className="py-1.5 pr-3 font-medium text-right">Leveraged funds, net</th>
                <th className="py-1.5 pr-3 font-medium text-right">Place in about three years</th>
                <th className="py-1.5 pr-3 font-medium text-right">Asset managers, net</th>
              </tr>
            </thead>
            <tbody>
              {posCcys.map((ccy) => {
                const p = tffRow(ccy);
                const root = CCY_FUTURE[ccy];
                const code = root ? finFuture(root)?.cftc : FX_ONLY_TFF.find((f) => f.ccy === ccy)?.cftc;
                const t = v.tff.data?.find((x) => x.code === code);
                return (
                  <tr key={ccy} className="border-b border-border/60">
                    <td className="py-1.5 pr-3"><span className="font-medium">{ccy}</span> <span className="text-xs text-muted">{root ? finFuture(root)?.plain : FX_ONLY_TFF.find((f) => f.ccy === ccy)?.plain}</span></td>
                    <td className="py-1.5 pr-3 text-right">
                      {p ? (
                        <>
                          <span className={`font-mono ${tone(p.net)}`}>{signedCount(p.net)}</span> <span className="font-mono text-xs text-muted">({signedCount(p.change)} wk)</span>
                          <span className="block text-[11px] text-muted">{day(p.date)}</span>
                        </>
                      ) : (
                        <span className="text-muted">{DASH}</span>
                      )}
                    </td>
                    <td className="py-1.5 pr-3 text-xs text-right">{p ? percentileText(p.percentile, p.weeks) : DASH}</td>
                    <td className="py-1.5 pr-3 font-mono text-xs text-right">{t && p ? `${signedCount(t.amNet)} (${signedCount(t.amChange)} wk)` : DASH}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-muted">
            CFTC Traders in Financial Futures report, futures only <ReadAt at={v.tff.readAt} every="12 hours" />. Each currency future is priced in dollars per unit of that currency, so a net long is a position for that currency against the dollar (for the dollar index, for the dollar). Counted on Tuesday, published on Friday. <a href={CFTC_TFF_PAGE} {...ext}>cftc.gov</a>. {v.tff.note ?? ""}
          </p>
        </div>
      )}

      <Fold summary="Central-bank calendars" hint="the announcement days as each bank published them" className="mt-4 rounded-lg border border-border">
        <div className="overflow-x-auto p-3">
          <table className="w-full min-w-[560px] text-xs">
            <tbody>
              {CB_MEETINGS.map((b) => (
                <tr key={b.ccy} className="border-b border-border/60 align-top">
                  <th scope="row" className="text-left font-normal py-1.5 pr-3" style={{ verticalAlign: "top" }}><span className="font-medium">{b.ccy}</span> <span className="text-muted">{b.bank}</span></th>
                  <td className="py-1.5 pr-3">{b.decisions.length ? b.decisions.filter((d) => d >= nyToday(now)).map((d) => day(d)).join(", ") || DASH : `${DASH} (${b.missing ?? "none published"})`}</td>
                  <td className="py-1.5 pr-3 text-muted"><a href={b.source} {...ext}>source</a>, read {day(b.checked)}{b.through ? `; covers to ${day(b.through)}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">Copied by hand from each bank&apos;s own calendar page on the date shown; past the last date covered the table says “–”. Banks can add or move meetings: the bank&apos;s page is the authority.</p>
        </div>
      </Fold>
    </section>
  );
}

function Meeting({ m }: { m: ReturnType<typeof nextMeeting> }) {
  if (!m) return <span className="text-muted">{DASH}</span>;
  if (!m.date) return <span className="text-muted" title={m.note ?? undefined}>{DASH} <span className="text-[11px]">({m.note})</span></span>;
  return (
    <a href={m.source} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline" title={`${m.bank}, from its own calendar`}>
      {day(m.date)}
    </a>
  );
}

// ------------------------------------------------------------------ commodities: the seasonal path

/** Twelve bars, the average change in each calendar month over the years of free history; the current month marked. */
export function SeasonChart({ seasons, now }: { seasons: Season[] | null | undefined; now: number }) {
  const data = (seasons ?? []).map((s) => ({ m: FULL_MONTH[s.month].slice(0, 3), avg: ok(s.avg) ? s.avg * 100 : null, years: s.years, up: s.upShare }));
  const cur = new Date(now).getUTCMonth();
  if (!data.some((d) => d.avg != null)) return null;
  return (
    <div className="mt-2 h-28" role="img" aria-label={`Average change by calendar month: ${data.filter((d) => d.avg != null).map((d) => `${d.m} ${(d.avg as number) >= 0 ? "+" : ""}${(d.avg as number).toFixed(1)}%`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <XAxis dataKey="m" tick={{ fontSize: 9, fill: "var(--color-muted)" }} interval={0} />
          <YAxis width={30} tick={{ fontSize: 9, fill: "var(--color-muted)" }} tickFormatter={(x: number) => `${x.toFixed(0)}%`} />
          <Tooltip formatter={(x: number, _k: string, p: { payload?: { years?: number; up?: number | null } }) => [`${signedFixed(x, 2)}% average; higher in ${Math.round((p.payload?.up ?? 0) * (p.payload?.years ?? 0))} of ${p.payload?.years ?? 0} years`, "Calendar month"]} contentStyle={{ fontSize: 11 }} />
          <ReferenceLine y={0} stroke="var(--color-border)" />
          <Bar dataKey="avg" isAnimationActive={false}>
            {data.map((d, i) => (
              <Cell key={i} fill={i === cur ? "var(--color-primary)" : (d.avg ?? 0) >= 0 ? "var(--color-up)" : "var(--color-down)"} fillOpacity={i === cur ? 1 : 0.55} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ------------------------------------------------------------------ market pages

function Line2({ label, children, source }: { label: string; children: ReactNode; source?: ReactNode }) {
  return (
    <li className="text-sm">
      <span className="text-muted">{label}: </span>
      {children}
      {source && <span className="block text-[11px] text-muted">{source}</span>}
    </li>
  );
}

/** "What moves this": the readings above for one future, index, yield or currency pair. Display only. */
export function WhatMoves({ id, kind, feed }: { id: string; kind: Quote["kind"]; feed?: string | null }) {
  const v = useMacro();
  const now = useMinute();
  const askFx = useServerFn(loadFxExtraView);
  const fxFeed = kind === "fx" ? feed ?? (/^[A-Z]{6}$/.test(id) ? `${id}=X` : null) : null;
  const [fx, setFx] = useState<FxExtra | null | undefined>(undefined);
  useEffect(() => {
    if (!fxFeed) return;
    let alive = true;
    askFx({ data: { items: [{ id, symbol: id, name: id, feed: fxFeed }] } })
      .then((x) => alive && setFx(x))
      .catch(() => alive && setFx(null));
    return () => {
      alive = false;
    };
  }, [askFx, id, fxFeed]);
  if (kind !== "futures" && kind !== "fx") return null;
  const s = sessionState(kind, id, now);
  const root = rootOf(id);
  const def = root ? commodityById(root) : undefined;
  const fin = root ? finFuture(root) : undefined;
  const pos = kind === "futures" ? positioningFor(id, v, now) : null;
  const curve = kind === "futures" ? curveFor(id, v) : null;
  const month = new Date(now).getUTCMonth();
  const seasons = def ? v?.commodities?.seasons.data?.[def.id] : undefined;
  const season = seasons?.[month];
  const pair = kind === "fx" && fxFeed ? pairOf(fxFeed) : null;
  const row = fx?.rows?.[0];
  const t = v?.treasury.data;
  const rateish = fin && ["ZT", "ZF", "ZN", "ZB", "UB", "ZQ", "SR3"].includes(fin.root);
  const yieldIdx = ["^IRX", "^FVX", "^TNX", "^TYX"].includes(id);
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="font-semibold">What moves this</h3>
      <p className="text-xs text-muted">The readings the site has for this market, each with its source and date. <UntestedChip /></p>
      {v === undefined && <p className="mt-2 text-sm text-muted">Reading…</p>}
      <ul className="mt-2 space-y-2">
        <Line2 label="Session" source="New York time; exchange holidays are not known here">{s.text}</Line2>
        {kind === "futures" && (
          <Line2 label="Next contract vs front" source={curve ? `Yahoo Finance contract-month closes of ${day(curve.date)}${root ? `. ${curveNote(root)}` : ""}` : root ? "no second contract answered on an allowed host" : "an index or yield has no contract months"}>
            {curve ? (
              <>
                <span className={`font-mono ${tone(curve.spread)}`}>{pctText(curve.spread, 2)}</span> ({curve.shape}; {curve.front} → {curve.next})
              </>
            ) : (
              DASH
            )}
          </Line2>
        )}
        {kind === "futures" && (
          <Line2 label="Positioning (CFTC)" source={pos ? `${pos.report} report, positions as of ${day(pos.date)} (counted Tuesday, published Friday)` : "the CFTC has no matching contract here, or its report is over five weeks old"}>
            {pos ? (
              <>
                {pos.who} net <span className={`font-mono ${tone(pos.net)}`}>{signedCount(pos.net)}</span> contracts, <span className="font-mono">{signedCount(pos.change)}</span> on the week; {percentileText(pos.percentile, pos.weeks)}
              </>
            ) : (
              DASH
            )}
          </Line2>
        )}
        {def && (
          <Line2 label={`${FULL_MONTH[month]} in past years`} source={`Yahoo Finance month-end closes over up to ten years; the Commodities tab has the full card for ${def.name}`}>
            {season && season.years ? (
              <>
                average <span className={`font-mono ${tone(season.avg)}`}>{pctText(season.avg)}</span>, higher in {Math.round((season.upShare ?? 0) * season.years)} of {season.years} years
              </>
            ) : (
              DASH
            )}
          </Line2>
        )}
        {def && seasons && <SeasonChart seasons={seasons} now={now} />}
        {(rateish || yieldIdx || (fin && ["ES", "NQ", "YM", "RTY"].includes(fin.root))) && (
          <Line2 label="Treasury curve" source={t ? `US Treasury par yield curve, ${day(t.date)}` : v?.treasury.note ?? "not read yet"}>
            {t ? (
              <>
                10-year {ok(t.y10) ? `${t.y10.toFixed(2)}%` : DASH}; 10y less 2y <span className="font-mono">{ptsText(t.s2s10)}</span>; 10y less 3m <span className="font-mono">{ptsText(t.s3m10)}</span>
              </>
            ) : (
              DASH
            )}
          </Line2>
        )}
        {(rateish || yieldIdx) && (
          <Line2 label="Next Fed announcement" source="Federal Reserve FOMC calendar, read 2026-12-06">
            {(() => {
              const m = nextMeeting("USD", now);
              return m?.date ? day(m.date) : `${DASH} (${m?.note ?? "not known"})`;
            })()}
          </Line2>
        )}
        {pair && (
          <>
            <Line2 label="Policy rates" source={fx?.rates ? "each bank's own data service; the Fed's from the New York Fed" : fx === undefined ? "reading" : "not read just now"}>
              {[pair.base, pair.quote].map((c, i) => {
                const r = fx?.rates?.value?.[c];
                return (
                  <span key={c}>
                    {i ? "; " : ""}
                    {c} {r ? `${r.rate.toFixed(2)}% (${day(r.date)})` : DASH}
                  </span>
                );
              })}
              {row?.gap?.gap != null && (
                <>
                  ; gap <span className="font-mono">{ptsText(row.gap.gap)}</span> {pair.base} over {pair.quote}
                </>
              )}
            </Line2>
            <Line2 label="Next announcements" source="each bank's own calendar, read 2026-12-06">
              {[pair.base, pair.quote].map((c, i) => {
                const m = nextMeeting(c, now);
                return (
                  <span key={c}>
                    {i ? "; " : ""}
                    {c} {m ? (m.date ? day(m.date) : `${DASH} (${m.note})`) : DASH}
                  </span>
                );
              })}
            </Line2>
            <Line2 label="Moves and realized volatility" source="Yahoo Finance daily closes; volatility is the annualised spread of the last 20 and 60 daily changes, a description of past moves">
              {row ? (
                <>
                  week <span className={`font-mono ${tone(row.changes.w1)}`}>{pctText(row.changes.w1)}</span>, month <span className={`font-mono ${tone(row.changes.m1)}`}>{pctText(row.changes.m1)}</span>; {(() => {
                    // dataaudit7 B4: on full days when today's bar is unfinished (tab-extras.server.ts `closed`), as the Currencies table.
                    const v20 = row.closed && ok(row.closedVol20) ? row.closedVol20 : row.vol20;
                    const v60 = row.closed && ok(row.closedVol60) ? row.closedVol60 : row.vol60;
                    return `20-day ${ok(v20) ? `${(v20 * 100).toFixed(1)}%` : DASH}, 60-day ${ok(v60) ? `${(v60 * 100).toFixed(1)}%` : DASH}${row.closed ? " (full days)" : ""}`;
                  })()}
                </>
              ) : (
                DASH
              )}
            </Line2>
            <Line2 label="Positioning (CFTC)" source="Traders in Financial Futures report, leveraged funds; each future is the currency against the dollar">
              {[pair.base, pair.quote]
                .filter((c) => c !== "USD")
                .map((c, i) => {
                  const r = CCY_FUTURE[c];
                  const p = r ? fromTff(v?.tff.data?.find((x) => x.code === finFuture(r)?.cftc), now) : null;
                  return (
                    <span key={c}>
                      {i ? "; " : ""}
                      {c} future {p ? <>net <span className={`font-mono ${tone(p.net)}`}>{signedCount(p.net)}</span> ({day(p.date)}, {percentileText(p.percentile, p.weeks)})</> : DASH}
                    </span>
                  );
                })}
            </Line2>
          </>
        )}
      </ul>
      <p className="mt-2 text-[11px] text-muted">Nothing here says which way the price will go; none of these readings has been shown here to predict moves.</p>
    </section>
  );
}
