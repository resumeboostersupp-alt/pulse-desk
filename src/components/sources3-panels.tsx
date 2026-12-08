import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Table, day, num, pct, tone, useFeed, when } from "@/components/feed-panel";
import { loadBitfinexOiView, loadBlsDatesView, loadCgCommunityView, loadCratesView, loadDeribitOiView, loadMptView, loadNbmView, loadNhsnView } from "@/lib/sources3.functions";
import { changeOver, DERIBIT_PAGE } from "@/lib/outside/deribit-oi";
import { NHSN_PAGE } from "@/lib/outside/nhsn-resp";
import { FRED_NOTICE } from "@/lib/outside/bls-dates-fred";
import { MPT_CREDIT, MPT_PAGE, topRanges } from "@/lib/outside/atlanta-mpt";
import { NBM_PAGE } from "@/lib/outside/nbm-text";
import { CRATES_POLICY, RUST_KITS, weekDownloads } from "@/lib/outside/crates-io";
import { hasFigures } from "@/lib/outside/coingecko-community";

// Sources round 3 (2026-12-08): one small block per new source, each mounted inside the panel of the tab it belongs to
// (one line each). Every block reads the kept copy only; the collector's "more keyless feeds" step reads the hosts.
// Context only: nothing here is in any score, and no block says which way anything will go.

const note = "Context only, in no score.";
const bn = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : Math.abs(x) >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : `$${(x / 1e6).toFixed(0)}M`);
const signed = (x: number | null | undefined) => <span className={tone(x)}>{pct(x)}</span>;

/** Crypto tab, derivatives panel: Deribit futures and perpetual open interest and Bitfinex's perpetual, in place of Bybit. */
export function OpenInterestBlocks() {
  const d = useFeed(useServerFn(loadDeribitOiView), 30 * 60_000);
  const b = useFeed(useServerFn(loadBitfinexOiView), 30 * 60_000);
  return (
    <>
      <FeedBlock title="Open interest at Deribit (in place of Bybit)" feed={d} href={DERIBIT_PAGE} extra={<p className="mt-1 text-xs text-muted">Bybit refuses this site's country, so it is not asked; Deribit's public figures are read twice a day and one snapshot a day is kept. Deribit states open interest in US dollars for these contracts; the coin figure uses its index price. {note}</p>}>
        {(rows) => {
          const latest = (["BTC", "ETH"] as const).map((c) => ({ c, days: rows.filter((r) => r.coin === c) })).filter((x) => x.days.length);
          return (
            <Table
              head={["Coin", "Day (UTC)", "Perpetual", "Dated futures", "Total", "In coins", "Change on 7 days before"]}
              min={680}
              rows={latest.map(({ c, days }) => [c, day(days[0].day), bn(days[0].perpUsd), bn(days[0].futuresUsd), bn(days[0].totalUsd), num(days[0].totalCoins), changeOver(days, 7, (r) => r.totalUsd) ? signed(changeOver(days, 7, (r) => r.totalUsd)!.change) : "needs a week of days"])}
            />
          );
        }}
      </FeedBlock>
      <div className="mt-3" />
      <FeedBlock title="Bitfinex perpetual open interest, close of each UTC day" feed={b} href="https://trading.bitfinex.com/t/BTCF0:USTF0" extra={<p className="mt-1 text-xs text-muted">Bitfinex keeps one value a minute; the site keeps the last one before each UTC midnight, back to 90 days. In coins. {note}</p>}>
        {(s) => (
          <Table
            head={["Coin", "Newest day", "Open interest (coins)", "7 days before", "30 days before", "Days kept"]}
            min={600}
            rows={(["BTC", "ETH"] as const).filter((c) => s[c].length).map((c) => {
              const days = s[c];
              const ch = (n: number) => changeOver(days, n, (r) => r.coins);
              return [c, day(days[0].day), num(days[0].coins), ch(7) ? signed(ch(7)!.change) : "–", ch(30) ? signed(ch(30)!.change) : "–", num(days.length)];
            })}
          />
        )}
      </FeedBlock>
    </>
  );
}

/** Health tab: CDC NHSN weekly hospital admissions, in place of Delphi FluView. */
export function RespHospitalBlock() {
  const v = useFeed(useServerFn(loadNhsnView), 30 * 60_000);
  return (
    <div className="mt-4">
      <FeedBlock title="Hospital admissions for flu, COVID-19 and RSV (CDC NHSN)" feed={v} href={NHSN_PAGE} extra={<p className="mt-1 text-xs text-muted">CDC's weekly national count of new admissions with a confirmed case, from hospitals reporting to the National Healthcare Safety Network (public domain). The newest weeks are incomplete: fewer hospitals have reported and the count is usually revised up, so the share reporting is shown. Replaces Delphi FluView, which serves nothing after 2026-09-22. {note}</p>}>
        {(weeks) => (
          <Table
            head={["Week ending", "Flu", "COVID-19", "RSV", "Hospitals reporting"]}
            rows={weeks.slice(0, 8).map((w) => [day(w.week), num(w.flu), num(w.covid), num(w.rsv), w.reportingPct == null ? "–" : `${w.reportingPct.toFixed(0)}%`])}
          />
        )}
      </FeedBlock>
    </div>
  );
}

/** Macro tab, "Next scheduled releases": BLS release dates from FRED, in place of www.bls.gov (which refused the site). */
export function BlsDatesLines({ fallback }: { fallback: string }) {
  const v = useFeed(useServerFn(loadBlsDatesView), 30 * 60_000);
  if (!v || !v.next.length) return <li className="py-1.5 text-xs text-muted">{v?.view.off ?? v?.view.note ?? fallback}</li>;
  return (
    <>
      {v.next.map((r) => (
        <li key={r.key} className="py-1.5">
          <p className="text-xs text-muted">{r.name} (Bureau of Labor Statistics)</p>
          <p className="font-mono text-sm">{new Date(r.at).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} ET</p>
        </li>
      ))}
      <li className="py-1.5 text-xs text-muted">BLS dates come from FRED's copy of the schedule (the BLS's own pages refused this site), read {when(v.view.readAt)}; the time is the release's standing time (8:30 a.m. Eastern, JOLTS 10:00 a.m.). {FRED_NOTICE}</li>
    </>
  );
}

/** Economy tab, beside the fed funds futures path: the Atlanta Fed's Market Probability Tracker. */
export function MptBlock() {
  const v = useFeed(useServerFn(loadMptView), 60 * 60_000);
  const p = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${x > 0 && x < 1 ? x.toFixed(1) : x.toFixed(0)}%`);
  const rate = (bp: number | null | undefined) => (bp == null || !Number.isFinite(bp) ? "–" : `${(bp / 100).toFixed(2)}%`);
  return (
    <div className="mt-4">
      <FeedBlock title="Rate path implied by SOFR options (Atlanta Fed Market Probability Tracker)" feed={v} href={MPT_PAGE} extra={<p className="mt-1 text-xs text-muted">{MPT_CREDIT} Read once a day. It is about the three-month average SOFR over each quarter, not one meeting's decision, so it is a second view beside the fed funds futures above, not the same question. {note}</p>}>
        {(m) => (
          <>
            <p className="text-sm">Estimates of {day(m.asOf)}{m.targetRange ? `; target range then ${m.targetRange} basis points` : ""}.</p>
            <Table
              head={["Quarter from", "Chance of a 25 bp cut", "Chance of a 25 bp hike", "Likeliest ranges (bp)"]}
              min={640}
              rows={m.contracts.map((c) => [day(c.start), p(c.cut), p(c.hike), topRanges(c).map((r) => `${r.bucket} ${p(r.pct)}`).join(", ") || "–"])}
            />
            <Table
              head={["Quarter from", "Expected 3-month average SOFR", "25th to 75th percentile"]}
              rows={m.path.slice(0, 8).map((q) => [day(q.start), rate(q.median), `${rate(q.p25)} to ${rate(q.p75)}`])}
            />
          </>
        )}
      </FeedBlock>
    </div>
  );
}

/** Weather tab: the National Blend of Models' station high and low with its spread (NBM text bulletins). */
export function NbmBlock() {
  const v = useFeed(useServerFn(loadNbmView), 30 * 60_000);
  return (
    <div className="mt-4">
      <FeedBlock title="National Blend of Models: station highs and lows with their spread" feed={v} href={NBM_PAGE} extra={<p className="mt-1 text-xs text-muted">NOAA's blend of weather models, from its station text bulletin (NBS) in NOAA's open-data copy on AWS, read every 6 hours. ± is the blend's own standard deviation. The high covers the daytime hours to 00 UTC and the low the night to 12 UTC, which can differ from a calendar-day reading. NOAA data. {note}</p>}>
        {(s) => (
          <Table
            head={["Station", "Run (UTC)", "Highs (°F)", "Lows (°F)"]}
            min={640}
            rows={s.stations.map((st) => [
              st.id,
              st.cycle.slice(0, 16).replace("T", " "),
              st.temps.filter((t) => t.kind === "high").map((t) => `${day(t.date)} ${t.f}${t.sd != null ? `±${t.sd}` : ""}`).join(", "),
              st.temps.filter((t) => t.kind === "low").map((t) => `${day(t.date)} ${t.f}${t.sd != null ? `±${t.sd}` : ""}`).join(", "),
            ])}
          />
        )}
      </FeedBlock>
    </div>
  );
}

/** Crypto tab, developer activity: Rust kit downloads on crates.io and CoinGecko's community figures (Demo key). */
export function DevAdoptionBlocks() {
  const c = useFeed(useServerFn(loadCratesView), 60 * 60_000);
  const g = useFeed(useServerFn(loadCgCommunityView), 60 * 60_000);
  return (
    <div className="mt-4 space-y-3">
      <FeedBlock title="Rust developer kits: downloads on crates.io" feed={c} href={CRATES_POLICY} extra={<p className="mt-1 text-xs text-muted">From crates.io's public API once a day, with the site's name and address in the request as crates.io asks. Downloads include automated builds, so they track tooling use, not people. {note}</p>}>
        {(days) => (
          <Table
            head={["Kit", "Chain", "Last 90 days", "Last 7 days", "All time", "Newest version"]}
            min={640}
            rows={RUST_KITS.map((k) => ({ k, r: days[0]?.rows.find((x) => x.crate === k.crate) })).filter((x) => x.r).map(({ k, r }) => {
              const w = weekDownloads(days, k.crate);
              return [k.crate, k.chain, num(r!.last90), w ? num(w.count) : "needs a week of days", num(r!.total), r!.version ?? "–"];
            })}
          />
        )}
      </FeedBlock>
      <FeedBlock title="Community and developer figures (CoinGecko)" feed={g} href="https://www.coingecko.com/" extra={<p className="mt-1 text-xs text-muted">Data provided by CoinGecko, three coins a day with the site's Demo key. {note}</p>}>
        {(s) => {
          const rows = s.rows.filter(hasFigures);
          if (!rows.length) return <p className="text-sm text-muted">{s.stopped ? `CoinGecko returned no community or developer figures on ${s.emptyRuns} reads in a row with the Demo key, so the site stopped asking; the column is dropped.` : "CoinGecko has returned no community or developer figures yet."}</p>;
          return (
            <Table
              head={["Coin", "Telegram", "Reddit", "X followers", "GitHub stars", "Commits, 4 weeks", "Read"]}
              min={640}
              rows={rows.map((r) => [r.coin, num(r.telegram), num(r.reddit), num(r.twitter), num(r.stars), num(r.commits4w), day(r.readDay)])}
            />
          );
        }}
      </FeedBlock>
    </div>
  );
}
