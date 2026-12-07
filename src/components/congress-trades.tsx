// Politicians' trades (House): the Markets tab, the Today card, the asset panel's line and the chip on stock rows.
// Every row is a disclosed fact; nothing here is a signal until the registered history test passes a part, and even
// then buying windows, picks and scores do not read these rows. Non-commercial (5 U.S.C. 13107(c)).
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { loadCongressBuys, loadCongressForward, loadCongressTrades, type CongressBuy, type CongressFilters, type CongressLoad, type TradeView } from "@/lib/congress-trades.functions";
import { LAW_LINE, SENATE_LINE, UNTESTED_LINE, changeSince, tallyBuys } from "@/lib/congress-trades";
import { JURISDICTION } from "@/lib/congress-committees";
import { congressTradesResults } from "@/lib/congress-trades-results";
import { useLivePrices } from "@/lib/use-live-prices";

const DASH = "–";
const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number | null | undefined) => (ok(x) ? `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%` : DASH);
const tone = (x: number | null | undefined) => (ok(x) ? (x > 0 ? "text-up" : x < 0 ? "text-down" : "") : "text-muted");
const day = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : DASH);
const TX_WORD: Record<string, string> = { buy: "Buy", sell: "Sale", "partial sale": "Partial sale", exchange: "Exchange" };
const OWNER_WORD: Record<string, string> = { self: "", spouse: "spouse", joint: "joint", dependent: "child" };

/** Whether the history test passed any part; the page's label follows it. */
export function congressTested(): { passed: boolean; line: string } {
  const r = congressTradesResults as { verdict?: string; headline?: string; status?: string };
  if (r.status !== "scored") return { passed: false, line: UNTESTED_LINE };
  if (r.verdict === "did not pass") return { passed: false, line: `Tested on 2022-2026 history and did not beat SPY: ${r.headline ?? ""} Shown as context only; not used in any score, pick or buying window.` };
  return { passed: true, line: `${r.headline ?? ""} History only; not used in any score, pick or buying window.` };
}

/** The one-line label for small blocks (Today, the stock page). */
function shortLabel(): string {
  const r = congressTradesResults as { verdict?: string; status?: string };
  if (r.status !== "scored") return UNTESTED_LINE;
  return r.verdict === "did not pass" ? "Tested on 2022-2026: copying these buys did not beat SPY. Context only; not used in any score, pick or buying window." : congressTested().line;
}

function SeatChips({ v }: { v: TradeView }) {
  const shown = v.seats.filter((s) => s.code.length === 4 || s.overlap);
  if (!v.bioguide) return <span className="text-xs text-muted">member not matched: committees not shown</span>;
  if (!v.seatsAsOf) return <span className="text-xs text-muted">no stored committee list for this date</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((s) => (
        <span
          key={s.code}
          className={`rounded border px-1.5 py-0.5 text-[11px] ${s.overlap ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted"}`}
          title={`${s.name}${s.title ? ` (${s.title})` : ""}${s.overlap ? ": the site's map puts this stock's sector under this committee" : s.broad ? ": broad jurisdiction, never flagged" : ""}. Seats as of ${v.seatsAsOf}${v.seatsExact ? "" : " (the earliest stored list; earlier changes are not tracked)"}.`}
        >
          {s.overlap ? "overlap: " : ""}
          {s.name.replace(/^(House|Joint)\s+/, "")}
          {s.lead ? ` · ${s.title}` : ""}
        </span>
      ))}
      {!shown.length && <span className="text-xs text-muted">no committee seats</span>}
    </span>
  );
}

function Row({ v, live, onMember, onOpen }: { v: TradeView; live: number | null; onMember: (b: string) => void; onOpen?: (symbol: string) => void }) {
  const sinceTrade = changeSince(v.pxTrade, live);
  const sinceDisclosed = changeSince(v.pxDisclosed, live);
  return (
    <tr className="border-t border-border align-top">
      <td className="py-1.5 pr-2">
        {v.bioguide ? (
          <button type="button" className="text-left font-medium underline decoration-dotted" onClick={() => onMember(v.bioguide!)}>
            {v.member}
          </button>
        ) : (
          <span className="font-medium">{v.member}</span>
        )}
        <span className="block text-xs text-muted">
          {v.party} · {v.district} · House{v.owner !== "self" ? ` · ${OWNER_WORD[v.owner] ?? v.owner}` : ""}
          {v.leadership ? ` · ${v.leadership}` : ""}
        </span>
        <span className="mt-1 block">
          <SeatChips v={v} />
        </span>
      </td>
      <td className="py-1.5 pr-2">
        {v.ticker ? (
          <button type="button" className="font-mono font-medium underline decoration-dotted" onClick={() => onOpen?.(v.ticker!)}>
            {v.ticker}
          </button>
        ) : (
          <span className="font-mono text-muted">{DASH}</span>
        )}
        <span className="block max-w-[16rem] text-xs text-muted">
          {v.asset}
          {v.assetType !== "stock" ? ` (${v.assetType})` : ""}
          {v.tickerFrom === "name" ? " · ticker matched by exact name" : ""}
        </span>
        {v.description && <span className="block max-w-[16rem] text-xs text-muted">“{v.description}”</span>}
      </td>
      <td className="py-1.5 pr-2">
        <span className={v.tx === "buy" ? "font-medium text-up" : v.tx === "exchange" ? "" : "font-medium text-down"}>{TX_WORD[v.tx] ?? v.tx}</span>
        <span className="block whitespace-nowrap text-xs text-muted">{v.amount}</span>
      </td>
      <td className="whitespace-nowrap py-1.5 pr-2 text-xs">
        traded {day(v.txDate)}
        <span className="block">disclosed {day(v.disclosed)}</span>
        <span className="block text-muted">{ok(v.lagDays) ? `${v.lagDays} days later` : DASH}</span>
      </td>
      <td className="whitespace-nowrap py-1.5 pr-2 text-right font-mono text-xs">
        {ok(live) ? `$${live.toFixed(2)}` : DASH}
        <span className={`block ${tone(sinceTrade)}`} title="Since the close on the trade date (not knowable then)">
          {pct(sinceTrade)} since trade
        </span>
        <span className={`block ${tone(sinceDisclosed)}`} title={`Since the first close after the disclosure${v.pxDisclosedDay ? ` (${v.pxDisclosedDay})` : ""}: what a reader could have caught`}>
          {pct(sinceDisclosed)} since disclosed
        </span>
      </td>
      <td className="py-1.5 text-xs">
        <a className="underline" href={v.pdf} target="_blank" rel="noreferrer noopener">
          report
        </a>
      </td>
    </tr>
  );
}

function MemberFold({ bioguide, onOpen, onClose }: { bioguide: string; onOpen?: (symbol: string) => void; onClose: () => void }) {
  const fetchTrades = useServerFn(loadCongressTrades);
  const [load, setLoad] = useState<CongressLoad | null>(null);
  useEffect(() => {
    let alive = true;
    fetchTrades({ data: { member: bioguide, limit: 200 } })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad({ page: null, unavailable: "did not load" }));
    return () => {
      alive = false;
    };
  }, [fetchTrades, bioguide]);
  const rows = load?.page?.rows ?? [];
  const tickers = useMemo(() => [...new Set(rows.filter((r) => r.tx === "buy" && r.ticker).map((r) => r.ticker!)), "SPY"], [rows]);
  const live = useLivePrices(tickers, []);
  const price = (t: string) => live.prices.get(t)?.price ?? null;
  const tally = tallyBuys(rows, price, price("SPY"));
  const first = rows[0];
  return (
    <section className="mt-3 rounded-xl border border-primary/40 bg-bg p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">{first ? `${first.member} (${first.party}, ${first.district})` : "Member"}</h3>
        <button type="button" className="text-xs underline" onClick={onClose}>
          close
        </button>
      </div>
      {!load && <p className="mt-2 text-sm text-muted">Loading the member's trades…</p>}
      {load?.unavailable && <p className="mt-2 text-sm text-muted">The member's trades did not load ({load.unavailable}).</p>}
      {first && (
        <>
          <p className="mt-1 text-xs text-muted">Committees{first.seatsAsOf ? ` (as of ${first.seatsAsOf})` : ""}:</p>
          <div className="mt-1">
            <SeatChips v={first} />
          </div>
          <p className="mt-3 text-sm">
            Disclosed buys: {tally.buys}. With a price at disclosure and now: {tally.priced}
            {tally.priced > 0 && (
              <>
                ; {tally.beatSpy} of {tally.priced} did better than SPY since the first close after disclosure, mean difference{" "}
                <span className={tone(tally.meanExcess)}>{pct(tally.meanExcess)}</span>
              </>
            )}
            .
          </p>
          <p className="text-xs text-muted">No costs taken off; spans differ by trade; amounts are ranges, so this counts trades, not dollars. {congressTested().line}</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <tbody>
                {rows.map((v) => (
                  <Row key={v.key} v={v} live={v.ticker ? price(v.ticker) : null} onMember={() => undefined} onOpen={onOpen} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

const AMOUNTS: Array<[string, number | null]> = [["any amount", null], ["$15,001 and up", 15001], ["$50,001 and up", 50001], ["$100,001 and up", 100001], ["$250,001 and up", 250001], ["$1,000,001 and up", 1000001]];

/** The Markets tab: newest disclosures first, with filters, a member fold, the method and the law. */
export function CongressTradesTab({ onOpen }: { onOpen?: (symbol: string) => void }) {
  const fetchTrades = useServerFn(loadCongressTrades);
  const fetchForward = useServerFn(loadCongressForward);
  const [f, setF] = useState<CongressFilters>({ limit: 60, offset: 0 });
  const [qText, setQText] = useState("");
  const [load, setLoad] = useState<CongressLoad | null>(null);
  const [member, setMember] = useState<string | null>(null);
  const [fwd, setFwd] = useState<Awaited<ReturnType<typeof fetchForward>> | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchTrades({ data: f })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad({ page: null, unavailable: "did not load" }));
    return () => {
      alive = false;
    };
  }, [fetchTrades, f]);
  useEffect(() => {
    fetchForward()
      .then(setFwd)
      .catch(() => setFwd(null));
  }, [fetchForward]);
  const page = load?.page ?? null;
  const tickers = useMemo(() => [...new Set((page?.rows ?? []).map((r) => r.ticker).filter((t): t is string => !!t))], [page]);
  const live = useLivePrices(tickers, []);
  const set = (patch: Partial<CongressFilters>) => setF((cur) => ({ ...cur, ...patch, offset: 0 }));
  const tested = congressTested();
  const c = page?.meta.counts;
  const results = congressTradesResults as { status?: string; counts?: { bioguideRate?: number | null; stockTickerRate?: number | null } };
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Politicians' trades</h2>
        <Pill tone={tested.passed ? "accent" : "muted"}>{tested.passed ? "History: see the test" : "Untested — shown as context"}</Pill>
      </div>
      <p className="mt-1 text-sm text-muted">
        Stock trades that members of the House disclosed in their Periodic Transaction Reports, newest disclosure first, with the committees each member sat on at the trade date. A highlighted committee means the site's own map puts the stock's sector under that committee's jurisdiction.
      </p>
      <p className="mt-1 text-xs text-muted">{tested.line}</p>

      <div className="mt-3 flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col text-xs text-muted">
          Chamber
          <select className="rounded border border-border bg-bg px-2 py-1 text-sm text-fg" value="house" disabled>
            <option value="house">House (Senate needs the owner's OK)</option>
          </select>
        </label>
        <label className="flex flex-col text-xs text-muted">
          Party
          <select className="rounded border border-border bg-bg px-2 py-1 text-sm text-fg" value={f.party ?? ""} onChange={(e) => set({ party: e.target.value || null })}>
            <option value="">any</option>
            <option value="D">Democrat</option>
            <option value="R">Republican</option>
            <option value="I">Independent</option>
          </select>
        </label>
        <label className="flex flex-col text-xs text-muted">
          Committee
          <select className="max-w-[14rem] rounded border border-border bg-bg px-2 py-1 text-sm text-fg" value={f.committee ?? ""} onChange={(e) => set({ committee: e.target.value || null })}>
            <option value="">any</option>
            {(page?.committees ?? []).map((k) => (
              <option key={k.code} value={k.code}>
                {k.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs text-muted">
          Member
          <select className="max-w-[14rem] rounded border border-border bg-bg px-2 py-1 text-sm text-fg" value={f.member ?? ""} onChange={(e) => set({ member: e.target.value || null })}>
            <option value="">any</option>
            {(page?.members ?? []).map((m) => (
              <option key={m.bioguide} value={m.bioguide}>
                {m.name} ({m.party}, {m.state})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs text-muted">
          Ticker
          <input className="w-24 rounded border border-border bg-bg px-2 py-1 font-mono text-sm text-fg" value={f.ticker ?? ""} onChange={(e) => set({ ticker: e.target.value.toUpperCase() || null })} placeholder="NVDA" />
        </label>
        <label className="flex flex-col text-xs text-muted">
          Amount
          <select className="rounded border border-border bg-bg px-2 py-1 text-sm text-fg" value={String(f.amountMin ?? "")} onChange={(e) => set({ amountMin: e.target.value ? Number(e.target.value) : null })}>
            {AMOUNTS.map(([label, v]) => (
              <option key={label} value={v == null ? "" : String(v)}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs text-muted">
          Disclosed from
          <input type="date" className="rounded border border-border bg-bg px-2 py-1 text-sm text-fg" value={f.from ?? ""} onChange={(e) => set({ from: e.target.value || null })} />
        </label>
        <label className="flex flex-col text-xs text-muted">
          to
          <input type="date" className="rounded border border-border bg-bg px-2 py-1 text-sm text-fg" value={f.to ?? ""} onChange={(e) => set({ to: e.target.value || null })} />
        </label>
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={!!f.buysOnly} onChange={(e) => set({ buysOnly: e.target.checked })} /> buys only
        </label>
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={!!f.overlapOnly} onChange={(e) => set({ overlapOnly: e.target.checked })} /> committee overlap only
        </label>
        <form
          className="flex items-end gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: qText.trim() || null });
          }}
        >
          <label className="flex flex-col text-xs text-muted">
            Search
            <input className="w-40 rounded border border-border bg-bg px-2 py-1 text-sm text-fg" value={qText} onChange={(e) => setQText(e.target.value)} placeholder="name, company…" />
          </label>
          <button type="submit" className="rounded border border-border px-2 py-1 text-xs">
            Go
          </button>
        </form>
      </div>

      {member && <MemberFold bioguide={member} onOpen={onOpen} onClose={() => setMember(null)} />}

      {!load && <p className="mt-3 text-sm text-muted">Loading the disclosures…</p>}
      {load?.unavailable && <p className="mt-3 text-sm text-muted">The disclosures did not load ({load.unavailable}).</p>}
      {page && page.total === 0 && <p className="mt-3 text-sm text-muted">{c && c.rows === 0 ? "No report has been read yet: the collector reads the House index once a day and at most six new reports a run, newest first." : "No disclosed trade matches these filters."}</p>}
      {page && page.total > 0 && (
        <>
          <p className="mt-3 text-xs text-muted">
            {page.total.toLocaleString("en-US")} {page.total === 1 ? "trade matches" : "trades match"}; showing {(f.offset ?? 0) + 1}–{Math.min(page.total, (f.offset ?? 0) + page.rows.length)}. Prices stream live; changes since the trade date could not have been caught, changes since the first close after the disclosure could.
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Member and committees</th>
                  <th className="py-1 pr-2 font-normal">Stock</th>
                  <th className="py-1 pr-2 font-normal">Trade</th>
                  <th className="py-1 pr-2 font-normal">Dates</th>
                  <th className="py-1 pr-2 text-right font-normal">Price and change</th>
                  <th className="py-1 font-normal">PDF</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map((v) => (
                  <Row key={v.key} v={v} live={v.ticker ? live.prices.get(v.ticker)?.price ?? null : null} onMember={setMember} onOpen={onOpen} />
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex gap-2 text-xs">
            <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-40" disabled={(f.offset ?? 0) === 0} onClick={() => setF((cur) => ({ ...cur, offset: Math.max(0, (cur.offset ?? 0) - (cur.limit ?? 60)) }))}>
              Newer
            </button>
            <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-40" disabled={(f.offset ?? 0) + page.rows.length >= page.total} onClick={() => setF((cur) => ({ ...cur, offset: (cur.offset ?? 0) + (cur.limit ?? 60) }))}>
              Older
            </button>
          </div>
        </>
      )}

      {page && page.scanned.length > 0 && (
        <Fold summary={`Scanned paper filings, not read (${c?.scanned ?? page.scanned.length})`} hint="a scan has no text; open the PDF to read it" className="mt-3" inset>
          <ul className="space-y-1 text-xs">
            {page.scanned.map((s) => (
              <li key={s.docId}>
                {s.member} ({s.state}), disclosed {day(s.disclosed)}:{" "}
                <a className="underline" href={s.pdf} target="_blank" rel="noreferrer noopener">
                  report {s.docId}
                </a>
                {s.status !== "scanned" ? ` (${s.status})` : ""}
              </li>
            ))}
          </ul>
        </Fold>
      )}

      <Fold summary="How this is built, and the law" hint="sources, map, counts, test" className="mt-3" inset>
        <div className="space-y-2 text-xs text-muted">
          <p className="text-fg">{LAW_LINE}</p>
          <p>{SENATE_LINE}</p>
          <p>
            Source: the House Clerk's financial-disclosure index (disclosures-clerk.house.gov), read once a day, and each Periodic Transaction Report PDF, read once and kept. E-filed reports are text and are parsed here; paper filings are scans and are listed above with their links, unread. Most e-filed PDFs carry
            a permission flag but no password; they are opened the way any PDF viewer opens them. Members, parties and committee seats: the public-domain congress-legislators project, read once a day; seats are kept as a dated copy whenever they change, so a trade
            is shown with the seats stored on or before its trade date (before the first stored copy, the earliest one in the same Congress, marked as such).
          </p>
          {c && (
            <p>
              Reports listed {c.reports.toLocaleString("en-US")}; read {c.read.toLocaleString("en-US")} (text {c.text}, scanned {c.scanned}, unreadable {c.unreadable}, missing {c.missing}); waiting {c.pending}. Rows {c.rows.toLocaleString("en-US")}. Reports matched to a member {c.matchedReports} of {c.read - c.missing}; stock rows with a ticker {c.stockWithTicker} of {c.stockRows}. Index last read {page?.meta.indexRead ? day(page.meta.indexRead) : DASH}; members last read {page?.meta.membersRead ? day(page.meta.membersRead) : DASH}.
              {Object.keys(page?.meta.refusal ?? {}).length ? ` Paused today after a refusal: ${Object.keys(page!.meta.refusal).join(", ")}.` : ""}
            </p>
          )}
          <p>
            A member is matched by name, state and district against the legislators file; an unmatched filer is shown by the name on the report, never guessed. A ticker comes from the report's own "(TICKER)"; an asset without one is matched to the site's listing file only on its exact name, else shown as {DASH}. Amounts are the
            ranges the law asks for, not exact sums. "Spouse", "joint" and "child" are the report's owner codes.
          </p>
          <p className="text-fg">The committee-to-sector map (the site's own, not an official list):</p>
          <ul className="list-disc space-y-0.5 pl-4">
            {JURISDICTION.map((r) => (
              <li key={r.code}>
                <span className="text-fg">{r.name}</span> ({r.code}): {r.broad ? "broad, never flagged" : r.tags.length ? r.tags.join(", ") : "no sector"}. {r.why}
              </li>
            ))}
          </ul>
          <p>
            The test (register 2026-12-07-congress-trades-history): from the disclosure date only, do disclosed House stock buys beat SPY and their sector fund over 20, 60 and 120 sessions after a 0.2% round-trip cost, walk-forward by year, with sub-tests for committee overlap, larger amounts and leadership.
            Published research is mixed: early studies found excess returns, later ones on STOCK Act-era disclosures mostly did not. {results.status === "scored" ? congressTradesResults.headline : "Not yet scored."}
          </p>
          <p>
            Forward record (register 2026-12-07-congress-trades-forward): every disclosed stock buy in a report first read from 2026-12-08, entered at the first close after the site stored it, graded against SPY 60 sessions later.{" "}
            {fwd ? `${fwd.events} events so far, ${fwd.entered} entered, ${fwd.graded} graded${ok(fwd.meanExcess) ? `, mean ${pct(fwd.meanExcess)} against SPY` : ""}.` : fwd === null ? "Not available here." : "Loading…"}
          </p>
          <p>Not advice. Nothing here is used by buying windows, picks or any score.</p>
        </div>
      </Fold>
    </section>
  );
}

/** Today: the five newest disclosed buys, linking to the tab. */
export function CongressToday({ onGo }: { onGo: () => void }) {
  const fetchTrades = useServerFn(loadCongressTrades);
  const [load, setLoad] = useState<CongressLoad | null>(null);
  useEffect(() => {
    let alive = true;
    fetchTrades({ data: { buysOnly: true, limit: 5 } })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchTrades]);
  const rows = load?.page?.rows ?? [];
  if (!rows.length) return null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">Politicians' newest disclosed buys</h2>
        <button type="button" className="text-xs underline" onClick={onGo}>
          All politicians' trades
        </button>
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((v) => (
          <li key={v.key}>
            <span className="font-mono">{v.ticker ?? DASH}</span> · {v.member} ({v.party}, {v.district}) · {v.amount} · disclosed {day(v.disclosed)}
            {v.overlap ? <span className="ml-1 rounded border border-primary px-1 text-[11px] text-primary">committee overlap</span> : null}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-muted">{shortLabel()}</p>
    </section>
  );
}

/** The asset panel's "politicians" line: this stock's disclosed House trades, newest first. */
export function CongressLine({ symbol }: { symbol: string }) {
  const fetchTrades = useServerFn(loadCongressTrades);
  const [load, setLoad] = useState<{ symbol: string; l: CongressLoad | null } | null>(null);
  useEffect(() => {
    let alive = true;
    fetchTrades({ data: { ticker: symbol, limit: 6 } })
      .then((l) => alive && setLoad({ symbol, l }))
      .catch(() => alive && setLoad({ symbol, l: null }));
    return () => {
      alive = false;
    };
  }, [fetchTrades, symbol]);
  const page = load?.symbol === symbol ? load.l?.page : null;
  if (!page) return null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-sm font-medium">Politicians</h2>
      {page.total === 0 ? (
        <p className="mt-1 text-sm text-muted">No House member has disclosed a trade in {symbol} in the reports read so far.</p>
      ) : (
        <ul className="mt-1 space-y-1 text-sm">
          {page.rows.map((v) => (
            <li key={v.key}>
              {TX_WORD[v.tx] ?? v.tx} {v.amount} · {v.member} ({v.party}, {v.district}) · traded {day(v.txDate)}, disclosed {day(v.disclosed)}
              {v.overlap ? <span className="ml-1 rounded border border-primary px-1 text-[11px] text-primary">committee overlap</span> : null}
            </li>
          ))}
          {page.total > page.rows.length && <li className="text-xs text-muted">and {page.total - page.rows.length} more on the Politicians' trades tab.</li>}
        </ul>
      )}
      <p className="mt-1 text-xs text-muted">{shortLabel()} House only.</p>
    </section>
  );
}

// ------------------------------------------------------------------ the chip on stock rows

type Got = CongressBuy | null;
const cache = new Map<string, { at: number; got: Got }>();
const waiting = new Map<string, Array<(g: Got) => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;

function ask(symbol: string, fetchBuys: (o: { data: { symbols: string[] } }) => Promise<Record<string, CongressBuy | null>>, done: (g: Got) => void) {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < 600_000) return done(hit.got);
  waiting.set(symbol, [...(waiting.get(symbol) ?? []), done]);
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const batch = new Map(waiting);
    waiting.clear();
    const symbols = [...batch.keys()];
    fetchBuys({ data: { symbols } })
      .then((res) =>
        symbols.forEach((s) => {
          const got = res?.[s] ?? null;
          cache.set(s, { at: Date.now(), got });
          batch.get(s)?.forEach((f) => f(got));
        }),
      )
      .catch(() => symbols.forEach((s) => batch.get(s)?.forEach((f) => f(null))));
  }, 80);
}

/** "House buy" chip when a member disclosed buying the stock in the last 90 days; nothing otherwise. Context only. */
export function CongressChip({ symbol, className = "" }: { symbol: string; className?: string }) {
  const fetchBuys = useServerFn(loadCongressBuys);
  const sym = symbol.toUpperCase();
  const [got, setGot] = useState<Got>(() => cache.get(sym)?.got ?? null);
  useEffect(() => {
    let alive = true;
    ask(sym, fetchBuys, (g) => alive && setGot(g));
    return () => {
      alive = false;
    };
  }, [fetchBuys, sym]);
  if (!got) return null;
  const title = `${got.count} House ${got.count === 1 ? "buy" : "buys"} disclosed in the last 90 days; newest: ${got.last.member} (${got.last.party}), ${got.last.amount}, disclosed ${got.last.disclosed}${got.last.overlap ? ", committee overlap" : ""}. Untested — context only.`;
  return (
    <span className={`inline-flex items-center rounded border border-border px-1.5 py-0.5 text-[11px] text-muted ${className}`} title={title} aria-label={title}>
      House buy {got.last.disclosed.slice(5)}
      {got.count > 1 ? ` ×${got.count}` : ""}
    </span>
  );
}
