import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadMarketstackCoverage, loadMarketstackFacts, loadMarketstackReference } from "@/lib/marketstack.functions";
import { Fold } from "@/components/ui/fold";

// Every Marketstack figure on the site (stocks6; owner 2026-12-14, verbatim: "make sure we're including all market
// stack data on the site. I'm paying for it."). Three views, all read from the store (the ticker information is asked
// once per listing a month): a stock or fund page's facts, the index and futures pages' reference lists, and the Sources
// page's Marketstack view (every endpoint, its last read, its row count and where it is shown).

type Facts = NonNullable<Awaited<ReturnType<typeof loadMarketstackFacts>>>;
type Coverage = NonNullable<Awaited<ReturnType<typeof loadMarketstackCoverage>>>;
type Reference = NonNullable<Awaited<ReturnType<typeof loadMarketstackReference>>>;
type Row = Record<string, string>;

function useLoad<T>(load: () => Promise<T>, key: string): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    setV(undefined);
    load()
      .then((r) => on && setV(r))
      .catch(() => on && setV(null));
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return v;
}

/** A row's fields, already made plain on the server (flatRow), at most `max`. */
const flatFields = (row: Row | null | undefined, max = 16): Array<[string, string]> => Object.entries(row ?? {}).slice(0, max);

function KeyTable({ rows, cols, max = 50 }: { rows: Row[]; cols?: string[]; max?: number }) {
  if (!rows.length) return <p className="text-xs text-muted">Nothing stored yet.</p>;
  const keys = cols ?? [...new Set(rows.slice(0, 20).flatMap((r) => flatFields(r, 8).map(([k]) => k)))].slice(0, 8);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-muted">{keys.map((k) => <th key={k} className="py-1 pr-3 font-normal">{k}</th>)}</tr>
        </thead>
        <tbody>
          {rows.slice(0, max).map((r, i) => {
            const f = Object.fromEntries(flatFields(r, 30));
            return <tr key={i} className="border-t border-border">{keys.map((k) => <td key={k} className="py-1 pr-3 font-mono">{f[k] ?? "–"}</td>)}</tr>;
          })}
        </tbody>
      </table>
      {rows.length > max && <p className="mt-1 text-[11px] text-muted">{max} of {rows.length.toLocaleString("en-US")} shown.</p>}
    </div>
  );
}

/** A stock or fund page: everything Marketstack holds for the listing, each part with its source line. */
export function MarketstackFacts({ symbol }: { symbol: string }) {
  const fetchFacts = useServerFn(loadMarketstackFacts);
  const f = useLoad<Facts | null>(() => fetchFacts({ data: { symbol } }), symbol);
  if (f === undefined) return <p className="mt-2 text-xs text-muted">Reading Marketstack's figures for {symbol}…</p>;
  if (!f) return null;
  const info = flatFields(f.info.info, 16);
  return (
    <Fold summary="Marketstack facts" hint={`${f.history.stored.toLocaleString("en-US")} daily rows${f.splits.rows.length ? `, ${f.splits.rows.length} splits` : ""}${f.dividends.rows.length ? `, ${f.dividends.rows.length} dividends` : ""}${f.holdings ? `, ${f.holdings.rows.length} holdings` : ""}`} className="mt-3 rounded-xl border border-border bg-surface" lazy>
      <div className="space-y-3 px-4 py-3 text-sm" data-ms-facts={f.symbol}>
        <p className="text-xs text-muted">Source: {f.source}. Daily history stored: {f.history.stored.toLocaleString("en-US")} sessions{f.history.first ? `, ${f.history.first} to ${f.history.last}` : ""}{f.history.status && f.history.status !== "stored" ? ` (15-year history: ${f.history.status === "todo" ? "waiting its turn" : f.history.status})` : ""}.</p>
        <div>
          <h3 className="text-xs font-semibold">Company</h3>
          {info.length ? (
            <dl className="mt-1 grid grid-cols-1 gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2">{info.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-muted">{k}</dt><dd className="truncate">{v}</dd></div>)}</dl>
          ) : (
            <p className="text-xs text-muted">{f.info.why ?? "No ticker information stored."}</p>
          )}
          {f.info.day && <p className="mt-1 text-[11px] text-muted">Marketstack ticker information, read {f.info.day}.</p>}
        </div>
        <div>
          <h3 className="text-xs font-semibold">Splits ({f.splits.source})</h3>
          <KeyTable rows={f.splits.rows.map((r) => ({ day: r.day, ratio: r.ratio, factor: String(r.factor) }))} cols={["day", "ratio", "factor"]} />
        </div>
        <div>
          <h3 className="text-xs font-semibold">Dividends ({f.dividends.source})</h3>
          <KeyTable rows={f.dividends.rows.map((r) => ({ "ex day": r.exDay, amount: String(r.amount), "pay day": r.payDay ?? "–", "record day": r.recordDay ?? "–", "declared day": r.declaredDay ?? "–", frequency: r.frequency ?? "–" }))} cols={["ex day", "amount", "pay day", "record day", "declared day", "frequency"]} />
        </div>
        {f.holdings && (
          <div>
            <h3 className="text-xs font-semibold">Fund holdings (Marketstack, not yet cross-checked; read {f.holdings.day})</h3>
            <KeyTable rows={f.holdings.rows} max={25} />
          </div>
        )}
      </div>
    </Fold>
  );
}

/** The Commodities tab (and the Sources view): Marketstack's index levels, government bond yields and commodity prices. */
export function MarketstackMarkets({ compact = false }: { compact?: boolean }) {
  const fetchRef = useServerFn(loadMarketstackReference);
  const r = useLoad<Reference | null>(() => fetchRef(), "ref");
  if (r === undefined) return <p className="mt-2 text-xs text-muted">Reading Marketstack's indexes, bonds and commodities…</p>;
  if (!r) return null;
  const rows = (list: Reference["indexes"]) => list.flatMap((x) => x.rows.slice(0, 1).map((row) => ({ ...row, read: x.day })));
  return (
    <Fold summary="Marketstack: indexes, government bonds, commodities" hint={`${r.indexes.length} indexes, ${r.bonds.length} bond markets, ${r.commodities.length} commodities`} className="mt-3 rounded-xl border border-border bg-surface" lazy open={!compact ? true : undefined}>
      <div className="space-y-3 px-4 py-3" data-ms-markets>
        <p className="text-xs text-muted">Source: {r.source}. Each row is the newest stored read, with its day.</p>
        <div><h3 className="text-xs font-semibold">Indexes</h3><KeyTable rows={rows(r.indexes)} /></div>
        <div><h3 className="text-xs font-semibold">Government bonds</h3><KeyTable rows={rows(r.bonds)} /></div>
        <div><h3 className="text-xs font-semibold">Commodities</h3><KeyTable rows={rows(r.commodities)} /></div>
      </div>
    </Fold>
  );
}

/** The Sources page's Marketstack view: every endpoint, its last read, its stored rows and where it is shown. */
export function MarketstackSourcesView() {
  const fetchCov = useServerFn(loadMarketstackCoverage);
  const fetchRef = useServerFn(loadMarketstackReference);
  const c = useLoad<Coverage | null>(() => fetchCov(), "cov");
  const r = useLoad<Reference | null>(() => fetchRef(), "ref");
  return (
    <section id="marketstack" className="scroll-mt-28 rounded-xl border border-border bg-surface px-5 py-4">
      <h2 className="text-lg font-semibold">Marketstack</h2>
      <p className="mt-1 text-sm text-muted">Every part of the Marketstack Professional plan the site reads, when it was last read, how many rows are stored, and where each is shown. Figures not yet compared with Yahoo are labelled "Marketstack, not yet cross-checked".</p>
      {c === undefined ? (
        <p className="mt-2 text-xs text-muted">Reading…</p>
      ) : !c ? (
        <p className="mt-2 text-xs text-muted">The store could not be read just now.</p>
      ) : (
        <>
          <p className="mt-2 text-xs text-muted">Closes: {c.gates.close}. Splits: {c.gates.split}. Dividends: {c.gates.dividend}.</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted"><th className="py-1 pr-3 font-normal">Endpoint</th><th className="py-1 pr-3 font-normal">What</th><th className="py-1 pr-3 font-normal">Read</th><th className="py-1 pr-3 text-right font-normal">Rows</th><th className="py-1 pr-3 font-normal">Last read</th><th className="py-1 pr-3 font-normal">Shown on</th></tr>
              </thead>
              <tbody>
                {c.rows.map((x) => (
                  <tr key={x.endpoint} className="border-t border-border align-top" data-ms-endpoint={x.endpoint}>
                    <td className="py-1 pr-3 font-mono">{x.endpoint}</td>
                    <td className="py-1 pr-3">{x.what}</td>
                    <td className="py-1 pr-3 text-muted">{x.notOnPlan ? "not on this plan" : x.how}</td>
                    <td className="py-1 pr-3 text-right font-mono">{x.stored.toLocaleString("en-US")}</td>
                    <td className="py-1 pr-3 font-mono">{x.lastRead ? x.lastRead.slice(0, 16).replace("T", " ") : "–"}</td>
                    <td className="py-1 pr-3"><a className="text-primary hover:underline" href={x.href}>{x.shown}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {r && (
        <div className="mt-3 space-y-2">
          <MarketstackMarkets compact />
          <Fold summary="Exchanges" hint={`${r.exchanges.length.toLocaleString("en-US")} stored`} className="rounded-xl border border-border" lazy>
            <div className="px-4 py-3"><KeyTable rows={r.exchanges} cols={["mic", "name", "acronym", "country", "city", "website"]} max={200} /></div>
          </Fold>
          <Fold summary="Currencies" hint={r.currencies ? `${r.currencies.rows.length} stored, read ${r.currencies.day}` : "not read yet"} className="rounded-xl border border-border" lazy>
            <div className="px-4 py-3"><KeyTable rows={r.currencies?.rows ?? []} max={200} /></div>
          </Fold>
          <Fold summary="Time zones" hint={r.timezones ? `${r.timezones.rows.length} stored, read ${r.timezones.day}` : "not read yet"} className="rounded-xl border border-border" lazy>
            <div className="px-4 py-3"><KeyTable rows={r.timezones?.rows ?? []} max={200} /></div>
          </Fold>
          <Fold summary="Funds" hint={r.funds ? `${r.funds.n.toLocaleString("en-US")} in Marketstack's fund list, read ${r.funds.day}` : "not read yet"} className="rounded-xl border border-border" lazy>
            <div className="px-4 py-3"><KeyTable rows={r.funds?.rows ?? []} max={300} /></div>
          </Fold>
        </div>
      )}
    </section>
  );
}
