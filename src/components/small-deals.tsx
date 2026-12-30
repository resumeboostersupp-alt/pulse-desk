// The Small-company deals tab, its deal drawer and the company page's Deals block (smalldeals stage C, 2026-12-13;
// owner: "a tab that analyzes strategic investments in small companies ... the cons and perks of each deal ... stocks
// between 0.01 cents and 5 bucks"). Store only: the rows are what the "small deals" step stored from SEC filings.
// Lists sort only by date, size and dilution (no ranking until a registered test passes); every card is "Not tested
// yet"; any gain to the business is worded as the company's claim. Rules: src/lib/smalldeals/deals-view.ts.
import { useShowFirst } from "@/components/ui/show-first";
import { FIRST_ROWS } from "@/lib/show-first";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSmallDeals, loadSmallDealsFor, type CompanyDeals, type DealRow, type SmallDealsLoad } from "@/lib/smalldeals/deals.functions";
import {
  BAND_WORDS, CLASS_WORDS, CLAIM_WORDS, DEAL_SORTS, DILUTION_MAXES, FORM_WORDS, NO_DEAL_FILTERS, PRICE_BANDS, SIZE_MINS,
  companyLine, dealTrust, emptyListWhy, leadCountsLine, leadSourceWords, statusWords, passesDeal, pctWords, plainDeal, sortDeals, usdWords,
  type DealFilters, type DealList, type DealSort, type FormKind, type PartnerFilter, type PriceBand,
} from "@/lib/smalldeals/deals-view";
import { View } from "@/components/ui/page-views";
import { DetailDrawer } from "@/components/ui/detail-drawer";
import { Pill } from "@/components/ui/pill";
import { Plain, TrustLine } from "@/components/plain/plain";
import { Term } from "@/components/plain/term";
import { marketHref } from "@/lib/market-address";
import { StockSignal, useSignalCells } from "@/components/signals-today";
import { TabBuyLine } from "@/components/tab-buy-line";

type SignalRead = ReturnType<typeof useSignalCells>;
import { LABEL_RULE, MIN_LABELLED, PRECISION_BAR } from "@/lib/smalldeals/labels";
import { DEALS_NOTE } from "@/lib/filings/clock-notes";
import { COST_WORDS, HORIZONS, N_FLOOR, STATUS_WORDS } from "@/lib/smalldeals/forward";
import { lineageNote } from "@/lib/lineage";

const n0 = (x: number) => x.toLocaleString("en-US");
const SOURCE_WORDS: Record<string, string> = { paper: "the filing", "company figures": "the company's SEC figures", "site flag": "an Under $10 warning", "site price": "the stored close" };

const LISTS: ReadonlyArray<{ k: DealList; title: string; what: string }> = [
  { k: "strategic", title: "Strategic deals", what: "A company or other strategic buyer takes shares in the company. Newest first." },
  { k: "partnership", title: "Partnership / new market", what: "Agreements that take the company to new markets, places or buyers: distribution, licensing, joint ventures, supply and government contracts." },
  { k: "financing", title: "Financing, not strategic", what: "Money raised from financing houses and other investors. These are kept apart from strategic deals." },
  { k: "other", title: "Insiders and other filings", what: "Large holders, insiders and filings the reader could not place." },
];

function money(r: DealRow) {
  return r.size == null ? "–" : `${r.sizeUpTo ? "up to " : ""}${usdWords(r.size)}`;
}

/** One line per deal: press it for the drawer. */
function DealLine({ r, onOpen, read }: { r: DealRow; onOpen: () => void; read?: SignalRead }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 border-t border-border first:border-t-0">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-left hover:bg-primary/5" aria-label={`${r.symbol}, ${CLASS_WORDS[r.cls]}, filed ${r.filed}: open the deal`}>
        <span className="font-mono font-semibold">{r.symbol}</span>
        <span className="text-xs text-muted">{r.filed}</span>
        <span className="text-sm">{CLASS_WORDS[r.cls]}</span>
        <span className="text-sm">{r.counterparty ?? "buyer not named"}</span>
        {r.phrase && <span className="text-xs text-muted" title="The deal phrase that found this filing" data-deal-phrase>&ldquo;{r.phrase}&rdquo;</span>}
        <span className="ml-auto flex flex-wrap items-baseline gap-x-3 text-xs">
          <span title={r.sizeFrom === "Form D, sold so far" ? "From the Form D: the amount sold so far" : "Money in, as the filing states it"}>{money(r)}</span>
          <span title="New shares as a share of the shares there were before">{r.dilution == null ? "–" : `+${pctWords(r.dilution)} shares`}</span>
          <Pill tone={r.confidence === "firm" ? "accent" : "muted"} title="How sure the reader is of the kind of deal">{r.confidence}</Pill>
        </span>
      </button>
      {/* tabs10: the stock's BUY / NOT A BUY, the same reading as its Screener row and market page (not on its own page). */}
      {read && <StockSignal symbol={r.symbol} read={read} />}
    </li>
  );
}

function Lines({ title, items }: { title: string; items: DealRow["perks"] }) {
  return (
    <div>
      <h4 className="t-label text-muted">{title}</h4>
      {items.length === 0 ? <p className="text-sm text-muted">None found in the filing.</p> : (
        <ul className="mt-1 space-y-1.5 text-sm">
          {items.map((l) => (
            <li key={l.key}>
              {l.text}
              <span className="text-xs text-muted" title={`Source: ${SOURCE_WORDS[l.source] ?? l.source}`}> ({SOURCE_WORDS[l.source] ?? l.source})</span>
              {l.quote && <blockquote className="mt-0.5 border-l-2 border-border pl-2 text-xs text-muted">{l.quote}</blockquote>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The drawer: the plain line, pluses and minuses with their sentences, every term read, and the filing on EDGAR. */
export function DealDetail({ r }: { r: DealRow }) {
  const line = plainDeal(r);
  return (
    <div className="space-y-4" data-deal-detail>
      <Plain line={line} />
      <div className="grid gap-4 md:grid-cols-2">
        <Lines title="Pluses for the company" items={r.perks} />
        <Lines title="Minuses for the company" items={r.cons} />
      </div>
      {r.claim && <p className="text-sm"><span className="font-medium">The company&apos;s claim. </span>{CLAIM_WORDS}</p>}
      {r.notStated.length > 0 && (
        <div>
          <h4 className="t-label text-muted">Not stated in the filing</h4>
          <p className="text-sm text-muted">{r.notStated.join("; ")}.</p>
        </div>
      )}
      <div>
        <h4 className="t-label text-muted">Every term the reader found</h4>
        {r.terms.length === 0 ? <p className="text-sm text-muted">No terms were read from this filing.</p> : (
          <dl className="mt-1 space-y-2 text-sm">
            {r.terms.map((t) => (
              <div key={t.key}>
                <dt className="font-medium">{t.label}: <span className="font-normal">{t.value}</span></dt>
                {t.quote && <dd className="border-l-2 border-border pl-2 text-xs text-muted">{t.quote}</dd>}
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className="text-sm">
        <h4 className="t-label text-muted">Why it is in this list</h4>
        <p>{CLASS_WORDS[r.cls]}, {r.confidence === "firm" ? "a firm reading" : "a possible reading"}.</p>
        <ul className="mt-1 list-disc pl-5 text-xs text-muted">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
      </div>
      <div className="text-xs text-muted">
        <p>
          Filed {r.filed} as {r.kind ? FORM_WORDS[r.kind] : r.form}{r.items.length ? `, items ${r.items.join(", ")}` : ""}.
          {r.phrase && <> Found by the SEC&apos;s full-text search for &ldquo;{r.phrase}&rdquo;; the class is the reader&apos;s own reading of the papers, not the phrase.</>}
          {r.priorClose != null && <> Last close before it: ${r.priorClose}{r.priorCloseDay ? ` on ${r.priorCloseDay}` : ""}.</>}
          {" "}Compared later with {r.benchmark}{r.sector ? ` (${r.sector})` : " (no sector on file)"}.
        </p>
        <p className="mt-1">
          {r.url && <a href={r.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 hover:text-fg">Open the filing on the SEC&apos;s site</a>}
          {" · "}
          <a href={marketHref(r.symbol)} className="underline underline-offset-2 hover:text-fg">Open {r.symbol}&apos;s page</a>
        </p>
      </div>
    </div>
  );
}

function useDrawer(list: readonly DealRow[]) {
  const [open, setOpen] = useState<string | null>(null);
  const at = open ? list.findIndex((r) => r.accession === open) : -1;
  const row = at >= 0 ? list[at] : null;
  const drawer = row ? (
    <DetailDrawer
      title={`${row.symbol} · ${CLASS_WORDS[row.cls]}`}
      eyebrow={`Small-company deals · filed ${row.filed}`}
      position={`${at + 1} of ${list.length}`}
      onClose={() => setOpen(null)}
      onStep={(by) => setOpen(list[Math.min(list.length - 1, Math.max(0, at + by))].accession)}
    >
      <DealDetail key={row.accession} r={row} />
    </DetailDrawer>
  ) : null;
  return { setOpen, drawer };
}

function DealSection({ def, rows, sort, empty, read }: { def: (typeof LISTS)[number]; rows: readonly DealRow[]; sort: DealSort; empty: string; read: SignalRead }) {
  const shown = useMemo(() => sortDeals(rows.filter((r) => r.list === def.k), sort), [rows, def.k, sort]);
  const { setOpen, drawer } = useDrawer(shown);
  // tabs15: the first 25 deals and "Show all" (the Deals page was 145,574 px tall on a phone with every list open).
  const { shown: first, more } = useShowFirst(shown, FIRST_ROWS, "deals");
  return (
    <section className="rounded-xl border border-border bg-surface p-4" data-testid={`deals-${def.k}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{def.title}</h2>
        <span className="text-xs text-muted">{n0(shown.length)} shown</span>
      </div>
      <p className="mt-1 text-sm text-muted">{def.what}</p>
      <p className="mt-1 text-xs"><TrustLine trust={dealTrust()} compact /></p>
      {shown.length === 0 ? <p className="mt-2 text-sm text-muted" data-deals-empty-why>{empty}</p> : <><ul className="mt-2">{first.map((r) => <DealLine key={r.accession} r={r} onOpen={() => setOpen(r.accession)} read={read} />)}</ul>{more}</>}
      {drawer}
    </section>
  );
}

/** What the reader has done so far: shown above the lists, and in place of them while nothing is stored. */
function Status({ load }: { load: NonNullable<SmallDealsLoad["load"]> }) {
  const e = statusWords(load.counts.status);
  const empty = load.stored === 0;
  return (
    <section className={`rounded-xl border border-border bg-surface ${empty ? "p-4" : "px-4 py-3"}`} data-testid={empty ? "deals-empty" : "deals-status"}>
      <h2 className={empty ? "text-lg font-semibold" : "t-label text-muted"}>{e.title}</h2>
      {empty && load.leads && <p className="mt-1 text-sm" data-deals-empty-counts>{leadCountsLine(load.leads.counts)}</p>}
      <ul className={`mt-2 list-disc space-y-1 pl-5 text-muted ${empty ? "text-sm" : "text-xs"}`}>{e.lines.map((x) => <li key={x}>{x}</li>)}</ul>
      {load.counts.status.lastNote && <p className="mt-1 text-xs text-muted" title="The reader's own note from its last run">Last note: {load.counts.status.lastNote}</p>}
      {empty && <p className="mt-2 text-xs"><TrustLine trust={dealTrust()} /></p>}
    </section>
  );
}

/**
 * Deal phrases (owneryes, owner 2026-12-14: "There must be deals use strategic investments and partnerships as example
 * key words"): the counts, band filings the SEC's full-text search found that the reader has not read yet, and stored
 * headlines waiting for their filing. A news row leaves this list once a filing of the same company turns up.
 */
/** tabs23: the headlines awaiting a filing sat above every Deals sub-tab at full length (about 13,000 px on a phone). */
const AWAITING_FIRST = 10;

function Leads({ load }: { load: NonNullable<SmallDealsLoad["load"]> }) {
  const l = load.leads;
  const awaiting = useShowFirst(l?.awaiting ?? [], AWAITING_FIRST, "headlines");
  if (!l) return null;
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3 text-sm" data-testid="deals-leads">
      <h2 className="t-label text-muted">Found by deal phrases</h2>
      <p className="mt-1" data-deals-lead-counts>{leadCountsLine(l.counts)}</p>
      <p className="mt-1 text-xs text-muted">
        Phrases such as &ldquo;strategic investment&rdquo;, &ldquo;strategic partnership&rdquo; and &ldquo;joint venture&rdquo; find a filing; the reader then reads it and decides whether it is a deal, and which kind. {l.lastRunAt ? `Last search ${l.lastRunAt.slice(0, 16).replace("T", " ")} UTC.` : "The search has not run yet."}
      </p>
      {l.filingHits.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-muted hover:text-fg">{n0(l.counts.waitingForReader)} found filings not read yet (newest first)</summary>
          <ul className="mt-1 space-y-0.5 text-xs" data-deals-filing-hits>
            {l.filingHits.map((h) => (
              <li key={h.id} className="flex flex-wrap gap-x-2">
                <span className="font-mono font-semibold">{h.symbol}</span>
                <span className="text-muted">{h.day}</span>
                <span>{h.form ?? "filing"}</span>
                <span className="text-muted">&ldquo;{h.phrase}&rdquo;</span>
                <a href={h.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 hover:text-fg">filing</a>
                {h.form && /^(S-1|424B)/.test(h.form) && <span className="text-muted">(a registration paper or prospectus: shown, not read as a deal)</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <h3 className="mt-3 t-label text-muted">From the news, awaiting the filing</h3>
      {l.newsrooms && l.newsrooms.sites > 0 && (
        <p className="mt-1 text-xs text-muted" data-deals-newsrooms>
          Companies&apos; own newsrooms: {n0(l.newsrooms.found)} found of {n0(l.newsrooms.sites)} company sites known. {l.newsrooms.robots + l.newsrooms.refused > 0 ? `${n0(l.newsrooms.robots + l.newsrooms.refused)} are not read because the site said no.` : ""}
        </p>
      )}
      {l.awaiting.length === 0 ? (
        <p className="mt-1 text-xs text-muted">No stored headline is waiting: {l.counts.newsHits ? `all ${n0(l.counts.newsHits)} news hits have a filing of the same company` : "no headline of the last 30 days names a deal phrase and a company in the band"}.</p>
      ) : (
        <ul className="mt-1 space-y-1 text-xs" data-deals-news-awaiting>
          {awaiting.shown.map((h) => (
            <li key={h.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-mono font-semibold">{h.symbol}</span>
              <span className="text-muted">{h.day}</span>
              <a href={h.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 hover:text-fg">{h.title ?? "headline"}</a>
              <span className="text-muted">{leadSourceWords(h.source)}, &ldquo;{h.phrase}&rdquo;</span>
            </li>
          ))}
        </ul>
      )}
      {awaiting.more}
      <p className="mt-1 text-xs text-muted">A headline is not a filing, so these rows are not read or classed. Each leaves this list once a filing by the same company is found, from a day before to 30 days after.</p>
    </section>
  );
}

function Accuracy({ load }: { load: NonNullable<SmallDealsLoad["load"]> }) {
  const rows = load.precision.filter((p) => p.labelled > 0);
  return (
    <div className="mt-3" data-testid="deals-accuracy">
      <h3 className="font-semibold text-fg">How often the reader is right</h3>
      <p className="mt-1">{LABEL_RULE}</p>
      <p className="mt-1">A kind of deal is shown as firm only when at least {MIN_LABELLED} labelled filings put its share right at {Math.round(PRECISION_BAR * 100)}% or more. Until then every card of that kind says possible.</p>
      {rows.length === 0 ? <p className="mt-1">No filing has been labelled yet, so every card says possible.</p> : (
        <ul className="mt-1 list-disc pl-5">{rows.map((p) => <li key={p.cls}>{CLASS_WORDS[p.cls]}: {p.right} right of {p.labelled} labelled ({Math.round((p.precision ?? 0) * 100)}%{p.bySource?.machine ? `; ${p.bySource.hand} by hand, ${p.bySource.machine} by machine` : ""}){p.earned ? (p.bySource?.machine ? ", firm allowed (earned on machine labels: agreement between two sets of rules, not a person's check)" : ", firm allowed") : ", shown as possible"}.</li>)}</ul>
      )}
    </div>
  );
}

const H_WORDS: Record<number, string> = { 20: "20 trading days", 60: "60 trading days", 120: "120 trading days" };

/** The registered forward test (smalldeals-4): how many deals have entered and been graded; returns only once judged. */
function ForwardTest({ load }: { load: NonNullable<SmallDealsLoad["load"]> }) {
  const f = load.forward;
  return (
    <div className="mt-3" data-testid="deals-forward">
      <h3 className="font-semibold text-fg">The forward test</h3>
      <p className="mt-1">
        Written down on 14 December 2026, before any deal entered. Deals filed from 15 December 2026 are followed from the first close after the filing.
        Strategic deals (firm readings only) are compared with financing deals over {HORIZONS.join(", ")} trading days, each against its sector fund (or the Russell 2000 fund, IWM, when the sector is not known), after costs.
        It is judged once, when {N_FLOOR} of each are graded at 120 trading days, or on 31 December 2027.
      </p>
      <p className="mt-1">{COST_WORDS}</p>
      <p className="mt-1">{DEALS_NOTE}</p>
      {!f ? <p className="mt-1">The test&apos;s store is not set up yet, so no deal has entered.</p> : f.verdict ? (
        <div className="mt-1" data-testid="deals-forward-verdict"><p><span className="font-medium text-fg">Judged {f.verdict.judgedOn}: {f.verdict.verdict}.</span> {f.verdict.note}</p>
          {f.verdict.also && [f.verdict.also.beforeMachineLabels, f.verdict.also.ownWalk].map((x) => <p key={x.what} className="mt-1">Only {x.what} ({x.entries}): {x.verdict}. {x.note}</p>)}
          {f.verdict.also && <p className="mt-1">Entries by how the deal was found: {Object.entries(f.verdict.also.byFoundBy).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}. Readings checked: {f.verdict.also.precision.map((x) => `${x.cls} ${x.right} of ${x.labelled} right on ${x.source} labels`).join("; ") || "none"}.</p>}
        </div>
      ) : (
        <>
          <p className="mt-1 font-medium text-fg">Not tested yet. Only counts are shown until it is judged.</p>
          <ul className="mt-1 list-disc pl-5">
            <li>Entered: {f.progress.entered.S} strategic (firm), {f.progress.entered.F} financing, and {f.progress.entered["S-possible"]} strategic with a possible reading (reported beside, not judged){f.progress.firstEntry ? `; the first entered on ${f.progress.firstEntry}` : ""}.</li>
            {f.progress.graded.map((g) => <li key={g.h}>Graded at {H_WORDS[g.h]}: {g.S} strategic, {g.F} financing{g.excluded ? `; ${g.excluded} left out (a split-like jump, or no close)` : ""}.</li>)}
            {Object.entries(f.progress.notEntered).map(([k, v]) => <li key={k}>Not entered, {STATUS_WORDS[k as keyof typeof STATUS_WORDS]}: {v}.</li>)}
          </ul>
        </>
      )}
    </div>
  );
}

export function SmallDealsTab() {
  const get = useServerFn(loadSmallDeals);
  const [data, setData] = useState<SmallDealsLoad | null | undefined>(undefined);
  const [filters, setFilters] = useState<DealFilters>(NO_DEAL_FILTERS);
  const [sort, setSort] = useState<DealSort>("date");
  useEffect(() => {
    let live = true;
    get().then((d) => live && setData(d)).catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, [get]);
  const load = data?.load ?? null;
  const rows = useMemo(() => (load ? load.rows.filter((r) => passesDeal(r, filters)) : []), [load, filters]);
  const listed = useMemo(() => (load ? load.rows.map((r) => r.symbol) : []), [load]);
  const read = useSignalCells(listed);
  const set = (p: Partial<DealFilters>) => setFilters((f) => ({ ...f, ...p }));
  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_DEAL_FILTERS);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted" data-testid="deals-band" data-lineage="sec-filing" title={lineageNote("sec-filing")}>Companies priced {BAND_WORDS}. Read from their own SEC filings.</p>
      {/* tabs21: the lists hold a screen while they are read: "How this tab works" sat under this line in view and was
          pushed off the screen when the lists landed above it (0.39-0.45 of layout shift on deals/all, live check of 3b3698d7). */}
      {data === undefined && <p className="min-h-[100dvh] text-sm text-muted" data-deals-loading="">Loading…</p>}
      {data === null && <p className="text-sm text-muted">The deals did not load.</p>}
      {data && !load && <p className="rounded-xl border border-border bg-surface p-4 text-sm text-muted">The deals are not available right now: {data.unavailable}</p>}
      {load && <Status load={load} />}
      {load && <Leads load={load} />}
      {/* tabs12: which deal stocks read BUY today, the same reading as their Screener rows and pages. */}
      {load && listed.length > 0 && <TabBuyLine items={listed} what="deal stocks" stocks />}
      {load && load.stored > 0 && (
        <>
          <p className="text-xs text-muted" data-testid="deals-asof">
            {n0(load.stored)} deals stored{load.stored > load.rows.length ? `; the newest ${n0(load.rows.length)} are loaded` : ""}. Newest read {load.counts.at?.slice(0, 16).replace("T", " ") ?? "–"} UTC.
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Filters for every deal list">
            <input type="search" value={filters.search} onChange={(e) => set({ search: e.target.value })} placeholder="Search symbol or buyer" aria-label="Search the deals" className="min-h-8 w-full rounded-md border border-border bg-surface px-2 sm:w-52" />
            <select value={filters.price} onChange={(e) => set({ price: e.target.value as PriceBand })} aria-label="Price before the deal" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              {PRICE_BANDS.map(([k, label]) => (<option key={k} value={k}>{label}</option>))}
            </select>
            <select value={filters.kind} onChange={(e) => set({ kind: e.target.value as "" | FormKind })} aria-label="Kind of filing" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              <option value="">Every kind of filing</option>
              <option value="8-K">8-K news filings</option>
              <option value="6-K">6-K foreign filings</option>
              <option value="D">Form D private sales</option>
              <option value="13D">13D large holders</option>
            </select>
            <select value={filters.sizeMin} onChange={(e) => set({ sizeMin: Number(e.target.value) })} aria-label="Money in" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              {SIZE_MINS.map(([k, label]) => (<option key={k} value={k}>{label}</option>))}
            </select>
            <select value={filters.dilutionMax ?? ""} onChange={(e) => set({ dilutionMax: e.target.value === "" ? null : Number(e.target.value) })} aria-label="New shares" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              {DILUTION_MAXES.map(([k, label]) => (<option key={label} value={k ?? ""}>{label}</option>))}
            </select>
            <select value={filters.partner} onChange={(e) => set({ partner: e.target.value as PartnerFilter })} aria-label="Partner" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              <option value="any">Any partner</option>
              <option value="listed">Partner is a listed company</option>
              <option value="unlisted">Partner is not listed</option>
              <option value="unnamed">Partner not named</option>
            </select>
            <label className="inline-flex min-h-8 items-center gap-1"><input type="checkbox" checked={filters.firmOnly} onChange={(e) => set({ firmOnly: e.target.checked })} />Firm readings only</label>
            <select value={sort} onChange={(e) => setSort(e.target.value as DealSort)} aria-label="Order" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              {DEAL_SORTS.map(([k, label]) => (<option key={k} value={k}>{label}</option>))}
            </select>
            {filtered && <button type="button" onClick={() => setFilters(NO_DEAL_FILTERS)} className="min-h-8 text-muted underline decoration-border underline-offset-2 hover:text-fg">Clear filters</button>}
            <span className="ml-auto text-muted">{n0(rows.length)} of {n0(load.rows.length)} deals</span>
          </div>
        </>
      )}
      {/* tabs3 leftover (12-14): every list keeps its heading and says why it is empty, even before any deal is stored. */}
      {load && LISTS.map((def, i) => (
        <View key={def.k} k={def.k} lazy={i > 0}>
          <DealSection def={def} rows={rows} sort={sort} read={read} empty={emptyListWhy(def.k, load.counts.status, load.rows.filter((r) => r.list === def.k).length, filtered)} />
        </View>
      ))}
      <View k="method" lazy>
        <section className="rounded-xl border border-border bg-surface p-4 text-sm" data-testid="deals-method">
          <h2 className="text-lg font-semibold">How this tab works</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted">
            <li><span className="text-fg">Which companies.</span> US-listed companies priced {BAND_WORDS}, from the site&apos;s Under $10 list.</li>
            <li><span className="text-fg">Which filings.</span> Each day the server reads the SEC&apos;s list of new filings, and works back through the year. It reads 8-K and 6-K news filings about agreements, share sales and partnerships. It also keeps Form D private sales and 13D large-holder reports.</li>
            <li><span className="text-fg">Deal phrases.</span> The server also asks the SEC&apos;s full-text search for phrases such as strategic investment, strategic partnership, joint venture and license agreement in the last 12 months of filings, and reads the band companies&apos; hits first. The phrase only finds a filing; the reader decides what it is. Stored headlines with the same phrases wait in their own list until the filing is found. A test written down on 14 December 2026 keeps deals found this way marked apart.</li>
            <li><span className="text-fg">Strategic or financing.</span> A deal is strategic when an operating company buys shares. It is a partnership when the company signs an agreement with no shares sold. It is financing when the money comes from a financing house or another pure investor. Each reading is marked firm or possible.</li>
            <li><span className="text-fg">Pluses and minuses.</span> Each one comes from the filing, with its sentence, or from the company&apos;s own SEC figures. The company&apos;s warnings from the Under $10 tab are added as they are. Anything missing is listed as not stated.</li>
            <li><span className="text-fg"><Term id="dilution">Dilution</Term>.</span> New shares, and shares the warrants can buy, as a share of the shares there were before.</li>
            <li><span className="text-fg">No ranking.</span> The lists sort only by date, money in and new shares. No order says which deal is better.</li>
            <li><span className="text-fg">Partnerships and new markets.</span> Agreements and press releases that name a distribution, licensing, joint venture, supply or government deal, or a new market, place or buyer. The new market is shown in the company&apos;s own words.</li>
            <li><span className="text-fg">The last year.</span> The reader works back through each company&apos;s own list of filings for the last 12 months, newest first. Agreements and share sales come before press releases.</li>
            <li><span className="text-fg">Not tested yet.</span> A test written down on 14 December 2026 follows these stocks after each deal (below). Until it is judged, nothing here is a signal.</li>
          </ul>
          {load && <Accuracy load={load} />}
          {load && <ForwardTest load={load} />}
        </section>
      </View>
    </div>
  );
}

/**
 * The company page's Deals block: the company's stored deals; for a company priced in the band with none, the heading and
 * one sentence saying why (smalldeals-4); nothing at all for a company outside the band.
 */
export function SmallDealsBlock({ symbol }: { symbol: string }) {
  const get = useServerFn(loadSmallDealsFor);
  const [data, setData] = useState<CompanyDeals | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    get({ data: { symbol } }).then((d) => live && setData(d ?? { rows: [], empty: null })).catch(() => live && setData({ rows: [], empty: null }));
    return () => {
      live = false;
    };
  }, [get, symbol]);
  const list = data?.rows ?? [];
  const { setOpen, drawer } = useDrawer(list);
  const summary = companyLine(list);
  if (!summary && !data?.empty) return null;
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3" data-deals-block aria-label={`Deals filed by ${symbol}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="t-label text-muted">Deals</h3>
        <span className="text-xs"><TrustLine trust={dealTrust()} compact /></span>
      </div>
      {summary ? (
        <>
          <p className="mt-1 text-sm">{summary}</p>
          <ul className="mt-1">{list.slice(0, 5).map((r) => <DealLine key={r.accession} r={r} onOpen={() => setOpen(r.accession)} />)}</ul>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted" data-deals-block-empty>{data?.empty}</p>
      )}
      {drawer}
    </section>
  );
}
