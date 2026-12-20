import { signedMinus } from "@/lib/signed-text";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useFeed, when, day, dash } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { UntestedChip } from "@/components/ui/untested-chip";
import { loadCommodityCompaniesFn, loadExposureFn, type CompaniesView, type CompanyRow, type ExposureView, type GroupView } from "@/lib/shortages.functions";
import { PURITY_WEIGHT, PURITY_WORD, ROLE_HEADING, ROLE_WORD, sensSentence, type Sens } from "@/lib/commodity-companies";
import { LEVELS, type Level } from "@/lib/shortages";
import { marketHref } from "@/lib/market-address";
import { StockSignal, useSignalCells } from "@/components/signals-today";

type SignalRead = ReturnType<typeof useSignalCells>;
import { fmtSigned } from "@/components/ui/format";

// The Commodities tab's "Who has moved with it" (2026-12-13; owner: "which companies stand to benefit"). For each
// commodity, the listed companies tied to it by what they do (producers, services, royalty holders, shippers,
// substitutes, funds) and the heavy buyers a higher price hurts, each with its basis, how much of the business it is,
// and how its shares HAVE moved with the commodity (a measured description of a past window, with N and dates). No
// test of what happens to these shares after a shortage reading has passed, so nothing here says "will benefit".

const STANDING = "Has moved with, not will benefit: the figures describe how the shares moved with the commodity over a past window. Whether producers gain after a Tight reading is a registered test that has not been judged.";

const LEVEL_CLASS: Record<Level, string> = {
  Normal: "bg-surface-2 text-muted",
  Tightening: "bg-primary/15 text-fg",
  Tight: "bg-warn/20 text-fg",
  "Shortage signals": "bg-down/20 text-down",
};

function LevelWord({ level }: { level: Level | null }) {
  if (!level) return <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">no level</span>;
  return <span className={`rounded-full px-2 py-0.5 text-[11px] ${LEVEL_CLASS[level]}`}>{level}</span>;
}

export const capWords = (capM: number | null) =>
  capM == null || !Number.isFinite(capM) ? dash : capM >= 1000 ? `$${capM >= 100_000 ? Math.round(capM / 1000) : (capM / 1000).toFixed(1)} bn` : `$${Math.round(capM)} m`;

const corrText = (s: Sens | null) => (s ? signedMinus(s.corr, 2, { plus: false }) : dash);

function Flags({ r }: { r: CompanyRow }) {
  const f: string[] = [];
  if (r.foreign) f.push("ADR or foreign listing");
  if (r.fundOf) f.push(`fund: holds ${r.fundOf}`);
  return f.length ? <span className="ml-1 text-[11px] text-muted">({f.join("; ")})</span> : null;
}

// uiux7 (owner 2026-12-13: "make it enterprise grade"): each side is one compact table (rank, company, role, last
// close, value, how it moved with the commodity), every figure right-aligned and tabular; the company's basis, filing
// check and the measured sentences open under its row. Same figures and words as the cards they replace.
function CompanyRows({ r, g, rank, read }: { r: CompanyRow; g: GroupView; rank: number; read: SignalRead }) {
  const s = r.sens;
  const [open, setOpen] = useState(false);
  const detailId = `co-${g.id}-${r.ticker}-${r.role}`.replace(/[^A-Za-z0-9_-]/g, "_");
  return (
    <>
      <tr className="border-t border-border align-baseline">
        <td className="py-1.5 pr-2 text-right font-mono tabular-nums text-muted">{rank}</td>
        <td className="truncate py-1.5 pr-2" title={`${r.ticker} ${r.name}`}>
          <a href={marketHref(r.ticker)} className="font-mono font-medium">{r.ticker}</a> <span>{r.name}</span>
          <Flags r={r} />
          {/* tabs10: its BUY / NOT A BUY (the same reading as its Screener row and page) and its Screener row. */}
          {!r.fundOf && <span className="block"><StockSignal symbol={r.ticker} read={read} page={false} /></span>}
        </td>
        <td className="hidden truncate py-1.5 pr-2 text-muted sm:table-cell">{ROLE_WORD[r.role]}, {PURITY_WORD[r.purity]}</td>
        <td className="whitespace-nowrap py-1.5 pl-2 text-right font-mono tabular-nums" title={s?.lastDay ? `Last close ${s.lastDay}` : "Last close kept"}>{r.sens?.last != null ? `$${r.sens.last.toFixed(2)}` : dash}</td>
        <td className="hidden whitespace-nowrap py-1.5 pl-2 text-right font-mono tabular-nums text-muted sm:table-cell" title="Market value from the site's stock list (date in the method note)">{r.fundOf ? "fund" : capWords(r.capM)}</td>
        <td className="whitespace-nowrap py-1.5 pl-2 text-right font-mono tabular-nums" title={`Correlation of daily moves with the ${g.series.label}, last ${s?.long?.n ?? 0} sessions`}>{corrText(s?.long ?? null)}</td>
        <td className="hidden whitespace-nowrap py-1.5 pl-2 text-right font-mono tabular-nums text-muted md:table-cell" title={s?.short ? `Last ${s.short.n} sessions: correlation ${s.short.corr.toFixed(2)}, ${fmtSigned(s.short.beta, 2, "%")} on a 1% day.` : undefined}>{s?.short ? signedMinus(s.short.corr, 2, { plus: false }) : dash}</td>
        <td className="py-1 pl-1 text-right">
          <button type="button" aria-expanded={open} aria-controls={detailId} onClick={() => setOpen((o) => !o)} className="inline-grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg" aria-label={`${open ? "Hide" : "Show"} the basis and figures for ${r.ticker}`}>
            <span aria-hidden="true" className={`transition-transform ${open ? "rotate-90" : ""}`}>›</span>
          </button>
        </td>
      </tr>
      {open && (
        <tr id={detailId}>
          <td />
          <td colSpan={7} className="pb-2 pr-2 text-muted">
            <p className="sm:hidden">{ROLE_WORD[r.role]}, {PURITY_WORD[r.purity]} · {r.fundOf ? "fund" : capWords(r.capM)}</p>
            <p>
              <span>{ROLE_WORD[r.role]}, {PURITY_WORD[r.purity]}:</span> <span className="text-fg">{r.basis}.</span>{" "}
              {r.filing ? `Checked against its ${r.filing.form} on ${day(r.filing.checked)}.` : "Listed by hand; the company's own filing has not been checked yet."}
              {r.industry ? <> Stock list industry: {r.industry}.</> : null}
            </p>
            <p className="mt-1">{s?.self ? `This is the series the group is measured against (${g.series.symbol}), so it is not measured against itself.` : sensSentence(g.series.label, s?.long ?? null, r.role)}</p>
            {s?.short && <p>Last {s.short.n} sessions: correlation {s.short.corr.toFixed(2)}, {fmtSigned(s.short.beta, 2, "%")} on a 1% day.</p>}
          </td>
        </tr>
      )}
    </>
  );
}

function Side({ title, rows, g, empty, read }: { title: string; rows: CompanyRow[]; g: GroupView; empty: string; read: SignalRead }) {
  const n = rows[0]?.sens?.long?.n ?? null;
  const n2 = rows.find((r) => r.sens?.short)?.sens?.short?.n ?? null;
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-medium">{title}</h4>
      {rows.length ? (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full table-fixed text-xs">
            <caption className="sr-only">{title}</caption>
            <thead className="bg-surface-2 text-[11px] text-muted">
              <tr>
                <th scope="col" className="w-8 py-1.5 pl-2 pr-2 text-right font-normal">#</th>
                <th scope="col" className="w-[45%] py-1.5 pr-2 text-left font-normal sm:w-[34%]">Company</th>
                <th scope="col" className="hidden py-1.5 pr-2 text-left font-normal sm:table-cell">Role</th>
                <th scope="col" className="w-20 py-1.5 pl-2 text-right font-normal sm:w-24">Last close</th>
                <th scope="col" className="hidden w-24 py-1.5 pl-2 text-right font-normal sm:table-cell">Value</th>
                <th scope="col" className="w-24 py-1.5 pl-2 text-right font-normal sm:w-28" title={`Correlation of daily moves with the ${g.series.label}${n ? `, last ${n} sessions` : ""}`}>Moved with it{n ? ` (${n})` : ""}</th>
                <th scope="col" className="hidden w-28 py-1.5 pl-2 text-right font-normal md:table-cell">{n2 ? `Last ${n2} sessions` : "Recent"}</th>
                <th scope="col" className="w-9 py-1.5 pr-1"><span className="sr-only">Details</span></th>
              </tr>
            </thead>
            <tbody className="[&>tr>td:first-child]:pl-2">
              {rows.map((r, i) => (
                <CompanyRows key={`${r.ticker}-${r.role}`} r={r} g={g} rank={i + 1} read={read} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-muted">{empty}</p>
      )}
    </div>
  );
}

function GroupBody({ g, read }: { g: GroupView; read: SignalRead }) {
  const roles = [...new Set(g.benefit.map((r) => r.role))];
  return (
    <div id={`companies-${g.id}`} className="scroll-mt-24 space-y-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-base font-semibold">{g.name}</h3>
        <LevelWord level={g.level} />
        <span className="text-[11px] text-muted">measured against the {g.series.label} ({g.series.symbol})</span>
      </div>
      {g.note && <p className="text-xs text-muted">{g.note}</p>}
      <Side
        title={`Tied to it by what they do: ${roles.map((r) => ROLE_HEADING[r].toLowerCase()).join(", ") || "none listed"}`}
        rows={g.benefit}
        g={g}
        empty="No listed company is tied to it in the list."
        read={read}
      />
      <Side title={ROLE_HEADING.hurt} rows={g.hurt} g={g} empty="No heavy buyer is listed for it." read={read} />
    </div>
  );
}

const levelRank = (l: Level | null) => (l ? LEVELS.indexOf(l) : -1);

export function CommodityCompanies() {
  const v = useFeed(useServerFn(loadCommodityCompaniesFn), 10 * 60_000);
  if (v === undefined) return <section className="rounded-xl border border-border bg-surface p-4 text-sm text-muted">Reading the companies tied to each commodity…</section>;
  if (v === null) return <section className="rounded-xl border border-border bg-surface p-4 text-sm text-muted">The company lists could not be read just now.</section>;
  return <CommodityCompaniesBody v={v} />;
}

/** The section from a loaded view (split out so it can be drawn without a server). */
export function CommodityCompaniesBody({ v }: { v: CompaniesView }) {
  const groups = useMemo(() => [...v.groups].sort((a, b) => levelRank(b.level) - levelRank(a.level) || a.name.localeCompare(b.name)), [v.groups]);
  const [pick, setPick] = useState<string>(groups[0]?.id ?? "");
  const listed = useMemo(() => v.groups.flatMap((x) => [...x.benefit, ...x.hurt].filter((r) => !r.fundOf).map((r) => r.ticker)), [v.groups]);
  const read = useSignalCells(listed);
  useEffect(() => {
    const fromHash = () => {
      const h = decodeURIComponent(window.location.hash.slice(1));
      if (h.startsWith("companies-") && groups.some((g) => g.id === h.slice(10))) setPick(h.slice(10));
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [groups]);
  const g = groups.find((x) => x.id === pick) ?? groups[0];
  const t20 = v.test.tallies.find((t) => t.h === 20);
  const measured = v.groups.reduce((n, x) => n + [...x.benefit, ...x.hurt].filter((r) => r.sens?.long).length, 0);
  const links = v.groups.reduce((n, x) => n + x.benefit.length + x.hurt.length, 0);
  return (
    <section id="companies" className="scroll-mt-20 space-y-3 rounded-xl border border-border bg-surface p-4">
      <div>
        <h2 className="text-base font-semibold">Who has moved with each commodity, and who is hurt</h2>
        <p className="text-xs text-muted">
          The companies tied to each commodity: the listed companies tied to each commodity by what they do, and the heavy buyers a higher price costs. Each shows its basis, how much of the business the commodity is, and how its shares have moved with the commodity&apos;s price over the last {v.windows.long} and {v.windows.short} sessions. Moving with a commodity in the past is not a test that a company gains from a shortage: that test (producers after a tight reading) has not been judged yet. The commodity series are front-month futures, not adjusted at each contract roll; the day the series moves to its next contract (found as the one move that stands out in the weeks a roll can fall in) is left out of these figures, so the gap between two contract months is not counted as a move.
        </p>
      </div>
      <p className="text-sm">
        <UntestedChip note="Untested: no test of what these shares do after a shortage reading has passed." /> <span className="text-muted">{STANDING}</span>
      </p>
      <p className="text-xs text-muted">
        The record: test {v.test.registerId}. {v.test.events === 0 ? "No commodity has crossed into Tight on a recorded day yet, so no event is written." : `${v.test.events} event${v.test.events === 1 ? "" : "s"} written${t20 && t20.events ? `, ${t20.events} with a 20-session outcome` : ", none with an outcome yet"}.`} Judged at {v.test.judgeEvents} events with a 60-session outcome or on {day(v.test.judgeBy)}; nothing has been judged.
      </p>
      <div role="tablist" aria-label="Commodity" className="flex flex-wrap gap-1.5">
        {groups.map((x) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={x.id === g?.id}
            onClick={() => setPick(x.id)}
            className={`rounded-full border px-2.5 py-1 text-xs ${x.id === g?.id ? "border-primary bg-primary/15 text-fg" : "border-border text-muted hover:text-fg"}`}
          >
            {x.name}
            {x.level && x.level !== "Normal" ? ` · ${x.level}` : ""}
          </button>
        ))}
      </div>
      {g ? <GroupBody g={g} read={read} /> : <p className="text-sm text-muted">No list is on file.</p>}
      <Fold summary="How the list is made and ranked, and how far to trust it" className="rounded-lg border border-border bg-bg">
        <div className="space-y-2 text-xs text-muted">
          <p>
            The list is made by hand ({day(v.checked)}): each company is placed by its principal business as producer or miner, equipment and services, royalty or streaming, shipping, storage and processing, substitute, fund (flagged; a fund that holds the commodity or its futures is the direct holding), or heavy buyer. US listings first; ADRs and foreign listings are flagged. Each link&apos;s basis is one line on what the company does. It has not yet been checked against the company&apos;s own annual report, no SIC code is filled in, and no revenue share is given, because none has been read from a filing; a link says so until it is.
          </p>
          <p>
            How much of the business the commodity is: nearly all (weight {PURITY_WEIGHT.pure}), the largest part ({PURITY_WEIGHT.mostly}) or one part of a wider business ({PURITY_WEIGHT.diversified}). Within each side the rank is that weight times the correlation of the shares&apos; daily moves with the commodity&apos;s over the last {v.windows.long} sessions (for a heavy buyer, times the correlation the other way round), counting a negative figure as zero. A company without enough shared sessions ranks after every measured one.
          </p>
          <p>
            The figures: on the days both traded, the slope of the share&apos;s daily move on the commodity&apos;s (with twice its standard error), the correlation, and the correlation after the S&amp;P 500&apos;s move is taken out of both (a share can move with oil just because both move with the market). At least 120 shared sessions for the long window and 40 for the short one, or no figure. Closes from Yahoo Finance, split-adjusted, dividends not included, read once a day ({v.answered} of {v.asked} symbols answered{v.readAt ? `, read ${when(v.readAt)}` : ", not read yet"}){v.note ? `; ${v.note}` : ""}. {measured} of {links} links have a measured figure. Market value from the site&apos;s stock list, built {day(v.universeBuilt)}.
          </p>
          <p>
            What it is not: a forecast, or advice. Producers&apos; shares already carry the commodity&apos;s price, refiners, packers and pipelines earn on margins and volumes, and hedges, costs and the whole market move shares too. The test written down before any result: when a commodity first reads Tight, does an equal-weight basket of its producers (pure and mostly, at least three) beat its sector fund over the next 20 and 60 sessions after 0.4% costs? Until that passes, these companies are described as having moved with the commodity, never as set to gain.
          </p>
        </div>
      </Fold>
    </section>
  );
}

/** A company page's "Exposed to" card: the commodities a ticker is listed under, with how its shares have moved. */
export function CommodityExposure({ symbol }: { symbol: string }) {
  const load = useServerFn(loadExposureFn);
  const [v, setV] = useState<ExposureView | null>(null);
  useEffect(() => {
    let live = true;
    setV(null);
    load({ data: { symbol } }).then((x) => live && setV(x)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [symbol, load]);
  if (!v || !v.items.length) return null;
  return <CommodityExposureBody v={v} />;
}

export function CommodityExposureBody({ v }: { v: ExposureView }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-sm font-semibold">Exposed to commodities</h3>
      <ul className="mt-2 space-y-2 text-xs">
        {v.items.map((x) => (
          <li key={`${x.group}-${x.role}`}>
            <span className="font-medium">{x.name}</span> <span className="text-muted">({ROLE_WORD[x.role]}, {PURITY_WORD[x.purity]})</span>
            {x.level ? <> · <LevelWord level={x.level} /></> : null}
            {x.foreign ? <span className="text-muted"> · ADR or foreign listing</span> : null}
            <span className="block">
              {x.sens?.long
                ? `Has moved with it: correlation ${x.sens.long.corr.toFixed(2)} over ${x.sens.long.n} sessions (${x.sens.long.from} to ${x.sens.long.to}), ${fmtSigned(x.sens.long.beta, 2)}% on a day the ${x.seriesLabel} moved 1%.`
                : "Too few shared sessions are stored to measure how the shares have moved with it."}
            </span>
            <span className="block text-muted">
              {x.basis}. Listed by hand; the filing has not been checked.{" "}
              <a href={`/?tab=commodities#companies-${x.group}`} className="underline">
                The list for {x.name.toLowerCase()}
              </a>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted">
        <UntestedChip note="Untested: a description of a past window, not a forecast." /> Has moved with, not will benefit: no test of what these shares do after a shortage reading has passed.
      </p>
    </section>
  );
}
