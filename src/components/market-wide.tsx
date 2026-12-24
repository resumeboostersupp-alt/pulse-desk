// Market-wide context on the Macro tab (feeds round 2, 2026-12-08): the OFR Financial Stress Index, money market fund
// holdings and central bank policy rates. Kept copies only; the collector reads the sources. Context, in no score.
import { useServerFn } from "@tanstack/react-start";
import { Block, Empty, FeedCard, SourceLine, day, fixed, ok, pctOf, signed, useFeed } from "@/components/feed-bits";
import { loadMarketWideView, type MarketWideView } from "@/lib/market-wide.functions";
import { BIS_PAGE, FSI_PAGE, FSI_PARTS, fsiWords, MMF_PAGE, policyTally } from "@/lib/outside/market-wide";
import { expectedCadenceMs } from "@/lib/feed-classes";

const trillions = (x: number | null | undefined) => (ok(x) ? `$${(x / 1e12).toFixed(2)} trillion` : "–");
const monthName = (iso: string | null | undefined) => {
  const t = iso && /^\d{4}-\d\d/.test(iso) ? Date.parse(`${iso.slice(0, 7)}-15T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : "–";
};

function Stress({ v }: { v: MarketWideView }) {
  const f = v.fsi;
  return (
    <Block title="Financial stress (OFR Financial Stress Index)">
      {!f ? (
        <p className="text-sm text-muted">No reading kept yet.</p>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-mono">{fixed(f.value, 2)}</span> on {day(f.date)}: {fsiWords(f.value)}. Zero is the average level since {f.since?.slice(0, 4) ?? "2000"}.
            {f.weekAgo ? ` A week earlier: ${fixed(f.weekAgo.value, 2)}.` : ""}
            {f.yearAgo ? ` A year earlier: ${fixed(f.yearAgo.value, 2)}.` : ""}
            {ok(f.rank) ? ` ${pctOf(f.rank)} of the ${f.days.toLocaleString("en-US")} earlier trading days read lower.` : ""}
          </p>
          <table className="mt-1 w-full text-left text-sm">
            <tbody>
              {FSI_PARTS.map((p) => (
                <tr key={p} className="border-t border-border">
                  <th scope="row" className="text-left font-normal py-1 pr-2">{p}</th>
                  <td className="py-1 text-right font-mono">{ok(f.parts[p]) ? signed(f.parts[p], 2) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-muted">The five parts add up to the index: how much of the reading comes from credit spreads, stock valuations, demand for safe assets, funding markets and volatility.</p>
        </>
      )}
      <SourceLine source="Office of Financial Research, Financial Stress Index" href={FSI_PAGE} readAt={v.meta.fsi.readAt} every={expectedCadenceMs("market-wide:ofr-fsi")} note={v.meta.fsi.note} extra="US government work. Updated each trading day; the newest day is usually the one before." />
    </Block>
  );
}

function Funds({ v }: { v: MarketWideView }) {
  const m = v.mmf;
  return (
    <Block title="Money market funds (OFR, from SEC Form N-MFP)">
      {!m ? (
        <p className="text-sm text-muted">No reading kept yet.</p>
      ) : (
        <p className="text-sm">
          US money market funds held <span className="font-mono">{trillions(m.latest.value)}</span> at the end of {monthName(m.latest.month)}
          {m.monthAgo ? `, a change of ${signed((m.latest.value - m.monthAgo.value) / 1e9, 0)} billion dollars on the month` : ""}
          {m.yearAgo ? ` and ${signed((m.latest.value - m.yearAgo.value) / 1e9, 0)} billion dollars on the year` : ""}.
          {m.treasury ? ` ${trillions(m.treasury.value)} of it (${pctOf(m.treasuryShare)}) was in US Treasury securities.` : ""}
        </p>
      )}
      <SourceLine source="Office of Financial Research, Short-term Funding Monitor" href={MMF_PAGE} readAt={v.meta.mmf.readAt} every={expectedCadenceMs("market-wide:ofr-mmf")} note={v.meta.mmf.note} extra="Monthly, from the funds' own SEC filings; published several weeks after the month ends." />
    </Block>
  );
}

function Rates({ v }: { v: MarketWideView }) {
  const rows = v.rates ?? [];
  const t = policyTally(rows);
  return (
    <Block title="Central bank policy rates (BIS)">
      {!rows.length ? (
        <p className="text-sm text-muted">No reading kept yet.</p>
      ) : (
        <>
          {t.counted > 0 && <p className="text-sm">Over the last twelve months, of {t.counted} central banks: {t.down} lowered their rate, {t.up} raised it and {t.same} left it where it was.</p>}
          <div className="mt-1 max-h-80 overflow-auto">
            <table className="w-full text-left text-sm">
              {/* tabs38: the header stays over the rows while the 20rem box scrolls. */}
              <thead className="sticky top-0 z-10 bg-surface">
                <tr className="text-xs text-muted">
                  <th className="py-1 pr-2 font-normal">Central bank</th>
                  <th className="py-1 pr-2 text-right font-normal">Rate</th>
                  <th className="py-1 pr-2 text-right font-normal">12-month change</th>
                  <th className="py-1 text-right font-normal">Last move</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.area} className="border-t border-border">
                    <td className="py-1 pr-2">{r.name}</td>
                    <td className="py-1 pr-2 text-right font-mono">{fixed(r.rate, 2)}%</td>
                    <td className="py-1 pr-2 text-right font-mono">{ok(r.change12m) ? `${signed(r.change12m, 2)} pts` : "–"}</td>
                    <td className="py-1 text-right text-xs text-muted">{r.lastMove ? `${monthName(r.lastMove.month)}: ${fixed(r.lastMove.from, 2)}% to ${fixed(r.lastMove.to, 2)}%` : "none in two years"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-muted">Each rate as of the BIS's newest daily figure (dates differ by a few days); moves are read from month-end values, so two moves in one month show as one.</p>
        </>
      )}
      <SourceLine source="Bank for International Settlements, central bank policy rates" href={BIS_PAGE} readAt={v.meta.rates.readAt} every={expectedCadenceMs("market-wide:bis-cbpol")} note={v.meta.rates.note} extra="Reused with the BIS named as the source. The US figure is the middle of the Fed's target range." />
    </Block>
  );
}

export function MarketWide() {
  const read = useServerFn(loadMarketWideView);
  const view = useFeed<MarketWideView>(read, 30 * 60_000);
  return (
    <FeedCard title="Market-wide stress, money funds and world policy rates" blurb="Published figures from the Office of Financial Research and the Bank for International Settlements: how strained markets are overall, how much cash sits in money market funds, and where the world's central banks have set their rates.">
      {!view ? (
        <div className={view === undefined ? "min-h-[100dvh]" : undefined}><Empty view={view} what="the market-wide figures" /></div>
      ) : (
        <>
          <Stress v={view} />
          <Funds v={view} />
          <Rates v={view} />
        </>
      )}
    </FeedCard>
  );
}
