// The Screener's "Every stock" view (screener2, 2026-12-20; owner: "can you add all the stocks we have in the stock
// screener"). Every US listing the site holds a close for, a page at a time from the server (screener_rows), each row
// with the day of its close, so an OTC name priced weeks ago says so. Store only; the rules are in screener-every.ts.
import { LaggardMark } from "@/components/laggard-mark";
import { useEffect, useRef, useState } from "react";
import { PhoneList } from "@/components/ui/phone-list";
import { useServerFn } from "@tanstack/react-start";
import { loadEveryCsv, loadEveryStock } from "@/lib/screener-every.functions";
import { ADDRESS_PARAM, BAND_LABEL, EARNINGS_SOON_DAYS, EVERY_START as START, EXCHANGE_NAME, KIND_LABEL, LIQUIDITY_LABEL, PRESETS, UNUSUAL_VOLUME, decodeEveryFilters as decodeFilters, encodeEveryFilters as encodeFilters, presetOn, ratingStatus, topReasons, type EveryFilters as Filters, type EveryQuery, type FlagId, type SortId } from "@/lib/screener-every";
import type { EveryPage, EveryRow } from "@/lib/screener-every.server";
import { REASON_WORDS, INDICATOR_JUDGED_BY } from "@/lib/signals/asset-signal";
import { VerdictBadge } from "@/components/signal-card";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";
import { Fold } from "@/components/ui/fold";
import { verdictWord } from "@/lib/rating-words";
import { TRUST_MARK, TRUST_MARK_WHY, trustMarked } from "@/lib/sig13/trust-band";
import { learn8Bases } from "@/lib/learn/learn8-arms";
import { ruleHistoryShort } from "@/lib/learn/learn8-words";
import { ReadFailed } from "@/components/ui/states";

/** buys6: an empty list of BUYs says why, plainly. */
const emptyWords = (p: EveryPage) => (p.strict.buys ? "No stock matches these filters." : p.strict.note.startsWith("No stock") || p.strict.note.startsWith("The ") ? p.strict.note.split(". ")[0] + "." : `No stock met the stricter rule at the ${p.last} close.`);

/** ratings3: the rule's past record beside any stock's (learn8's stored run), in place of "not tested yet". */
const RULE_PAST = ruleHistoryShort(learn8Bases);

const DASH = "–";
const n = (x: number | null | undefined) => (x == null ? DASH : x.toLocaleString("en-US"));
const SORTS: ReadonlyArray<[SortId, string]> = [["size", "Largest"], ["signal", `${verdictWord("stocks-wide", true)} first`], ["z", "× usual move"], ["d1", "Day move"], ["d5", "5 days"], ["d20", "20 days"], ["volume", "Volume × usual"], ["dollars", "Most traded"], ["range52", "Nearest 52-week high"], ["earnings", "Next earnings"]];
const price = (x: number | null) => (x == null ? DASH : x >= 1 ? `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${x.toPrecision(3)}`);
const dollars = (x: number | null) => (x == null ? null : x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(0)}k` : `$${x.toFixed(0)}`);
const capText = (cap: number | null) => (cap == null ? null : cap >= 1000 ? `$${(cap / 1000).toFixed(cap >= 10_000 ? 0 : 1)}B` : `$${cap.toFixed(0)}M`);
const SOURCE_WORDS: Record<string, string> = {
  scan: "nightly scan", "yahoo-scan": "nightly scan", "yahoo-wide": "Yahoo daily read", marketstack: "Marketstack",
  // stage B: rows the completeness check added from another store, named by that store.
  "store:universe": "every-stock store", "store:scan": "nightly scan", "store:closesDaily": "daily closes", "store:dayQuotes": "nightly scan",
  "store:wideScan": "wider scan", "store:marketstackEod": "Marketstack", "store:marketstackHistory": "Marketstack history", "store:marketstackTickers": "Marketstack", "store:pricePoints": "board price",
};

const shortDay = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "");

function Select<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: ReadonlyArray<[T, string]> }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={label} className="min-h-11 w-full min-w-0 rounded-md border border-border bg-bg px-2 text-sm">
      {options.map(([id, text]) => (
        <option key={id || "all"} value={id}>
          {text}
        </option>
      ))}
    </select>
  );
}

function Row({ row, last, onOpen }: { row: EveryRow; last: string; onOpen: (symbol: string, name: string) => void }) {
  const buy = row.verdict === 1 || row.verdict === 2;
  const thin = row.liquidity === "thin" || row.liquidity === "very-thin";
  const trust = trustMarked({ buy, name: row.name, close: row.close });
  const stale = row.day != null && row.day < last;
  const dv = dollars(row.dollarVol);
  const status = ratingStatus(row);
  return (
    <li>
      <button type="button" onClick={() => onOpen(row.symbol, row.name)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 px-4 py-2 text-left hover:bg-surface-2" data-every-row={row.symbol}>
        <span className="min-w-0">
          <span className="font-mono text-sm">{row.symbol}</span>
          <span className="ml-2 inline-block max-w-full truncate align-bottom text-xs text-muted">{row.name}</span>
          <LaggardMark symbol={row.symbol} />
          <span className="block text-xs text-muted">
            {EXCHANGE_NAME[row.exchange] ?? row.exchange}
            {capText(row.cap) ? ` · ${capText(row.cap)}` : ""}
            {row.kind !== "stock" ? ` · ${KIND_LABEL[row.kind]}` : ""}
            {stale ? (
              <span className="text-down">{` · close of ${row.day}, ${row.behind ?? "?"} session${row.behind === 1 ? "" : "s"} old`}</span>
            ) : (
              ` · ${SOURCE_WORDS[row.source ?? ""] ?? "stored"}`
            )}
          </span>
          {row.sector && <span className="block text-[11px] text-muted">{row.sector}{row.industry ? ` · ${row.industry}` : ""}</span>}
          {/* signals1: the rating's top three reasons and where it is recorded (tested / under a forward test / described only). */}
          <span className={`block text-[11px] ${buy ? "text-fg" : "text-muted"}`} data-every-reading>
            {topReasons(row, REASON_WORDS).join(" · ")}
            <span className={`ml-1 rounded border px-1 ${status.id === "forward" ? "border-border" : "border-down/40 text-down"}`} title={status.registerId ?? "No registered record holds this reading."} data-every-status={status.id}>
              {status.label}
            </span>
          </span>
          {/* ratings2: a rated row whose move is empty says why (an unrated row's reason is already in the line above). */}
          {row.verdict != null && row.why && (row.ret1 == null || row.ret5 == null || row.ret20 == null) && <span className="block text-[11px] text-muted" data-every-why>{row.why}</span>}
        </span>
        <span className="max-w-[12rem] text-right font-mono text-xs sm:max-w-[22rem]">
          <span className="text-sm">{price(row.close)}</span> <span className={toneOfText(fmtSignedPct(row.ret1, 1))}>{fmtSignedPct(row.ret1, 1)}</span>
          <span className="mt-0.5 flex flex-wrap justify-end gap-1 text-[11px] text-muted">
            {row.z != null && <span className="rounded border border-border px-1">{Math.abs(row.z).toFixed(1)}× move</span>}
            {row.relVol != null && <span className="rounded border border-primary/40 px-1 text-primary">{row.relVol.toFixed(1)}× volume</span>}
            {row.ret5 != null && <span className="rounded border border-border px-1">5d {fmtSignedPct(row.ret5, 0)}</span>}
            {row.ret20 != null && <span className="rounded border border-border px-1">20d {fmtSignedPct(row.ret20, 0)}</span>}
            {row.high63 && <span className="rounded border border-border px-1">3-month high</span>}
            {row.low63 && <span className="rounded border border-border px-1">3-month low</span>}
            {row.high52 ? (
              <span className="rounded border border-primary/40 px-1 text-primary" title="The close is the highest daily close of the last 52 weeks.">52-week high</span>
            ) : row.range52 != null ? (
              <span className="rounded border border-border px-1" title="Where the close sits between the lowest (0%) and highest (100%) daily close of the last 52 weeks.">52w {Math.round(row.range52 * 100)}%</span>
            ) : null}
            {row.earnings_day && (
              <span className="rounded border border-border px-1" title={`Expected earnings day (Alpha Vantage's calendar, read ${row.earnings_asof ?? "?"}).`}>
                earnings {shortDay(row.earnings_day)}
              </span>
            )}
            {row.si_dtc != null && (
              <span className="rounded border border-border px-1" title={`Short interest, days to cover, FINRA report settled ${row.si_day}.`}>
                short {row.si_dtc.toFixed(1)}d · {shortDay(row.si_day)}
              </span>
            )}
            {row.insider_buys != null && row.insider_buys > 0 && (
              <span className="rounded border border-primary/40 px-1 text-primary" title={`Insiders who bought shares on the open market (Form 4) in the 90 days to the close; the newest on ${row.insider_day}.`}>
                {row.insider_buys} insider{row.insider_buys === 1 ? "" : "s"} bought
              </span>
            )}
            {dv && (
              <span className={`rounded border px-1 ${thin ? "border-down/50 text-down" : "border-border"}`} title={row.liquidity ? `${LIQUIDITY_LABEL[row.liquidity]} (${row.dvBasis === "usual" ? "median of the stored sessions" : row.dvBasis === "marketstack" || row.dvBasis === "marketstack-scan" ? "Marketstack's last session" : "one stored session"})` : undefined}>
                {dv}/day{thin ? " · thin" : ""}
              </span>
            )}
            {row.verdict != null && (
              <span className={buy && (thin || trust) ? "grayscale" : ""} title={trust ? TRUST_MARK_WHY : buy && thin ? "A BUY on a thinly traded stock: a small order can move its price a long way, so it is shown muted and ranked under every BUY on a liquid stock." : undefined}>
                <VerdictBadge size="sm" board="stocks-wide" older={row.kind !== "stock" && row.kind !== "adr"} buy={buy} strength={buy ? (row.verdict === 2 ? "strong" : "weak") : null} reason={buy ? "" : REASON_WORDS[row.verdict] ?? ""} sell={row.verdict === -1} />
              </span>
            )}
            {trust && <span className="rounded border border-warn/50 px-1 text-warn" title={TRUST_MARK_WHY} data-trust-mark="">{TRUST_MARK}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

export function EveryStock({ onOpen }: { onOpen: (symbol: string, name: string) => void }) {
  const fetchPage = useServerFn(loadEveryStock);
  const fetchCsv = useServerFn(loadEveryCsv);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [f, setF] = useState<Filters>(START);
  const [page, setPage] = useState(1);
  const [csvNote, setCsvNote] = useState<string | null>(null);
  const read = useRef(false);
  // Written after the address has been read (this effect runs before the reading one on the first open).
  useEffect(() => {
    if (!read.current) return;
    try {
      const u = new URL(window.location.href);
      const enc = encodeFilters(f, q, page);
      if (enc) u.searchParams.set(ADDRESS_PARAM, enc);
      else u.searchParams.delete(ADDRESS_PARAM);
      if (u.href !== window.location.href) window.history.replaceState(window.history.state, "", u.toString());
    } catch {
      /* the address stays as it was */
    }
  }, [f, q, page]);
  // The address's screen, on first open only (a linked screen opens as it was sent).
  useEffect(() => {
    try {
      // Only a linked screen (?ef=) sets the filters here, so tabs10's ?q= link (read just below) is kept as it asks.
      const sent = new URLSearchParams(window.location.search).get(ADDRESS_PARAM);
      if (sent) {
        const got = decodeFilters(sent);
        setF(got.f);
        setText(got.q);
        setQ(got.q);
        setPage(got.page);
      }
    } catch {
      /* no address: the default view */
    }
    read.current = true;
  }, []);
  // signals1: the screen's address (?ef=, written above) as a saved view anyone can open.
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const copyLink = () => {
    const done = (t: string) => {
      setLinkNote(t);
      window.setTimeout(() => setLinkNote(null), 2_500);
    };
    if (!navigator.clipboard) return done("Copy the address bar");
    navigator.clipboard.writeText(window.location.href).then(() => done("Link copied"), () => done("Copy the address bar"));
  };
  const download = () => {
    setCsvNote("Preparing the file…");
    fetchCsv({ data: { ...f, q, minPrice: f.minPrice || null, maxPrice: f.maxPrice || null } })
      .then((got) => {
        if ("unavailable" in got) return setCsvNote(`The file could not be made: ${got.unavailable}`);
        const url = URL.createObjectURL(new Blob([got.csv], { type: "text/csv;charset=utf-8" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = got.file;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
        setCsvNote(got.total > got.rows ? `Downloaded the first ${n(got.rows)} of ${n(got.total)} in this order.` : `Downloaded ${n(got.rows)} rows.`);
      })
      .catch(() => setCsvNote("The file could not be made just now."));
  };
  const [view, setView] = useState<EveryPage | { unavailable: string } | null>(null);
  const [loading, setLoading] = useState(false);
  // tabs10: a list's "screener" link (/?tab=screener&v=every&q=SYMBOL&fresh=any) opens this view on that stock's row.
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const asked = (u.get("q") ?? "").trim().slice(0, 40);
    if (!asked) return;
    setText(asked);
    setQ(asked);
    const fresh = u.get("fresh");
    if (fresh === "any" || fresh === "week" || fresh === "older" || fresh === "today") setF((x) => ({ ...x, fresh }));
  }, []);
  const set = (patch: Partial<Filters>) => {
    setF((x) => ({ ...x, ...patch }));
    setPage(1);
  };
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (text.trim() === q) return;
      setQ(text.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    let stale = false;
    setLoading(true);
    fetchPage({ data: { ...f, q, page, pageSize: 50, minPrice: f.minPrice || null, maxPrice: f.maxPrice || null } })
      .then((next) => !stale && setView(next))
      .catch(() => !stale && setView({ unavailable: "The list could not be reached just now." }))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, f, page]);
  const ok = view && "rows" in view ? view : null;
  const c = ok?.counts ?? null;
  return (
    <section className="rounded-xl border border-border bg-surface" data-every-stock>
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">
          {c ? `${n(c.rows)} US stocks and listings with a price · ${n(c.today)} closed ${c.day} · ${n(c.measuredToday)} measured that day` : "Every US stock with a stored price"}
        </h2>
        {c && (
          <p className="mt-1 text-xs text-muted">
            {ok?.strict ? <span data-strict-note="">{n(ok.strict.buys)} stocks read {verdictWord("stocks-wide", true)} at the {ok.last} close ({n(ok.strict.older)} under the older rule). {ok.strict.note}{ok.strict.other ? ` ${n(ok.strict.other)} funds and other listings read up under the older rule, which they keep.` : ""} </span> : null}{n(c.week - c.today)} more closed earlier this week and {n(c.older)} longer ago: they are under &quot;This week&quot; and &quot;Older&quot;, never mixed into the last session.
          </p>
        )}
        {ok?.record && (
          <p className="mt-1 text-xs text-muted" data-every-record>
            {ok.record}
          </p>
        )}
        <Fold summary="How this list works" hint="what is in it, how each figure is measured, what BUY means here" className="mt-2" inset>
          <p className="text-xs text-muted">
            Every US listing (US exchanges and US OTC markets) the site holds a close for: the $1B+ nightly scan, the wider scan of every other listed common stock and ADR, and every listing the whole-universe step prices each session (Yahoo&apos;s daily read; Marketstack in rotation for what Yahoo does not carry{ok?.everySessions ? `, about every ${ok.everySessions} sessions` : ""}). Each row is measured on its own stored closes only, as of its own close: the day move, 5 and 20 sessions, × usual move and 3-month highs and lows with the nightly scan&apos;s arithmetic (64 closes needed), volume × usual (20 sessions of stored volume), and BUY / NOT A BUY with the Signal card&apos;s rule (210 closes and SPY&apos;s 3 months needed). A stock or ADR that rule reads up is called {verdictWord("stocks-wide", true)} only when it also meets the stricter rule above; the others say which condition they miss. The older rule&apos;s live record keeps running and is judged by {INDICATOR_JUDGED_BY}{RULE_PAST ? `; ${RULE_PAST}` : ""}. A row that cannot be measured says why. Dollars a day is the median of the stored sessions&apos; close × volume (one session until five are stored); under $1M a day is marked thin, and a BUY there is shown muted and ranked below every BUY on a liquid stock: a small order can move such a price a long way. Size is the company value from the site&apos;s two stock lists ($1B+ and $100M+) when they were built; a listing on neither is under &quot;Under $100M or not known&quot;. Not advice.
          </p>
          {c?.columns && (
            <p className="mt-2 text-xs text-muted" data-every-columns>
              Columns and how many rows carry them: sector and industry {n(c.columns.sector)} (the two stock lists, built {c.columns.asof.sector ?? "?"}); 52-week range {n(c.columns.range52)} (needs 52 weeks of stored closes); next earnings {n(c.columns.earnings)} (Alpha Vantage&apos;s calendar, read {c.columns.asof.earnings ?? "?"}); short interest {n(c.columns.shorts)} (FINRA, newest settled {c.columns.asof.shorts ?? "?"}); insider buying {n(c.columns.insiders)} with an open-market purchase in 90 days (SEC Form 4, newest {c.columns.asof.insiders ?? "?"}). Analyst ratings are not shown: their only source (Nasdaq) refused the site, so no rating could be current. Each row&apos;s reading line is the rule&apos;s own words where the rule was read here ({n(c.columns.reason)} rows); the $1B+ scan&apos;s rows give the Signal card&apos;s short reason.
            </p>
          )}
        </Fold>
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Ready-made screens">
          {PRESETS.map(([id, label, patch]) => {
            const on = presetOn(f, patch);
            return (
              <button key={id} type="button" onClick={() => set(on ? START : { ...START, ...patch })} aria-pressed={on} data-every-preset={id} className={`min-h-9 rounded-md border px-3 text-xs ${on ? "border-primary bg-primary/10 text-primary" : "border-border"}`}>
                {label}
              </button>
            );
          })}
          <button type="button" onClick={copyLink} className="ml-auto min-h-9 rounded-md border border-border px-3 text-xs" data-every-link>
            {linkNote ?? "Copy a link to this screen"}
          </button>
          <button type="button" onClick={download} className="min-h-9 rounded-md border border-border px-3 text-xs" data-every-csv>
            Download this screen (CSV)
          </button>
        </div>
        {csvNote && <p className="mt-1 text-right text-[11px] text-muted">{csvNote}</p>}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-[minmax(0,1fr)_repeat(8,minmax(0,auto))_5rem_5rem]">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Symbol or name" aria-label="Search every stock" className="col-span-2 min-h-11 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm sm:col-span-4 lg:col-span-1" />
          <Select label="Close" value={f.fresh} onChange={(v) => set({ fresh: v })} options={[["today", ok ? `Closed ${ok.last}` : "Last session"], ["week", "This week"], ["older", "Older closes"], ["any", "Any close"]]} />
          <Select label="Size" value={f.band} onChange={(v) => set({ band: v })} options={[["", "Every size"], ...(Object.entries(BAND_LABEL) as Array<[EveryQuery["band"], string]>)]} />
          <Select label="Exchange" value={f.exchange} onChange={(v) => set({ exchange: v })} options={[["", "Every exchange"], ["nyse", "NYSE"], ["nasdaq", "Nasdaq"], ["american", "NYSE American"], ["arca", "NYSE Arca"], ["cboe", "Cboe"], ["otc", "OTC"], ["other", "Other US"]]} />
          <Select label="Type" value={f.kind} onChange={(v) => set({ kind: v })} options={[["", "Stocks and ADRs"], ["stock", "Stocks"], ["adr", "ADRs"], ["fund", "Funds"], ["other", "Preferreds, warrants, units"], ["all", "Everything listed"]]} />
          <Select label="Rating" value={f.reading} onChange={(v) => set({ reading: v })} options={[["", "Any rating"], ["yes", "Has a rating"], ["buy", `${verdictWord("stocks-wide", true)} only`], ["watch", "Watch"], ["notbuy", "NOT A BUY"], ["sell", "Sell reading"]]} />
          <Select label="Record" value={f.record} onChange={(v) => set({ record: v })} options={[["", "Any record"], ["record", "Under a forward test"], ["outside", "Not judged by a test"]]} />
          <Select label="Sector" value={f.sector} onChange={(v) => set({ sector: v })} options={[["", "Every sector"], ...Object.entries(c?.bySector ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${k} (${n(v)})`] as [string, string])]} />
          <Select<FlagId> label="Shows" value={f.flag} onChange={(v) => set({ flag: v })} options={[["", "Anything"], ["high52", "New 52-week high"], ["volume", `Volume ${UNUSUAL_VOLUME}× usual or more`], ["earnings", `Earnings in ${EARNINGS_SOON_DAYS} days`], ["insider", "Insider buying (90 days)"]]} />
          <Select label="Trading" value={f.liquidity} onChange={(v) => set({ liquidity: v })} options={[["", "Any trading"], ["liquid", "$1M or more a day"], ["thin", "Thin (under $1M)"], ["very-thin", "Very thin (under $100k)"]]} />
          <input value={f.minPrice} onChange={(e) => set({ minPrice: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" placeholder="Min $" aria-label="Lowest price" className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm" />
          <input value={f.maxPrice} onChange={(e) => set({ maxPrice: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" placeholder="Max $" aria-label="Highest price" className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm" />
        </div>
        <div className="mt-2 flex gap-1.5 overflow-x-auto" role="group" aria-label="Order the list by">
          {SORTS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => set({ sort: id })} aria-pressed={f.sort === id} className={`min-h-9 shrink-0 rounded-full border px-3 text-xs ${f.sort === id ? "border-primary text-primary" : "border-border text-muted"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {view && "unavailable" in view && <ReadFailed what="The list" detail={view.unavailable} className="px-4 py-4" />}
      {!view && <p className="px-4 py-4 text-sm text-muted">Loading every stock…</p>}
      {ok && ok.total === 0 && <p className="px-4 py-4 text-sm text-muted">{c ? (f.reading === "buy" && ok.strict ? emptyWords(ok) : "No stock matches these filters.") : "The list is not built yet: it is built after the next whole-universe pass."}</p>}
      {ok && ok.rows.length > 0 && (
        <>
          <p className="px-4 pt-2 text-xs text-muted">
            {n(ok.total)} match · page {ok.page} of {n(ok.pages)}
          </p>
          {/* uiux3: a phone starts each page of 50 with its first ten rows and "Show all"; the 50 rows were 11,259 px of
              Screener › Screen everything (13,619 px, live check after tabs31). The pager follows once the rows are open,
              so a phone never shows two "more" buttons at once. A computer is unchanged. */}
          <PhoneList key={ok.page} first={10} total={ok.rows.length} noun="on this page" className={`divide-y divide-border ${loading ? "opacity-60" : ""}`}
            after={
              <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2">
                <button type="button" disabled={ok.page <= 1} onClick={() => setPage(ok.page - 1)} className="min-h-11 rounded-md border border-border px-3 text-xs disabled:opacity-40 sm:min-h-9">
                  Previous
                </button>
                <span className="text-xs text-muted">
                  Page {ok.page} of {n(ok.pages)}
                </span>
                <button type="button" disabled={ok.page >= ok.pages} onClick={() => setPage(ok.page + 1)} className="min-h-11 rounded-md border border-border px-3 text-xs disabled:opacity-40 sm:min-h-9">
                  Next
                </button>
              </div>
            }
          >
            {ok.rows.map((row) => (
              <Row key={row.symbol} row={row} last={ok.last} onOpen={onOpen} />
            ))}
          </PhoneList>
        </>
      )}
    </section>
  );
}
