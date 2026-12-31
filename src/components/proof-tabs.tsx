// The "proof" tab group's upgrade (2026-12-07): the answer lines and small panels added to Economy, Macro tests,
// Holdings, What works, the $1K challenge, Model and Tests. The words and rankings come from src/lib/proof-tabs.ts
// (tested); a direction is shown only where a registered test passed (AnswerLine enforces it). Display only.
import { TestLink } from "@/components/ui/site-link";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AnswerLine } from "@/components/ui/answer-line";
import { WideTable } from "@/components/ui/wide-table";
import { loadRegister, type RegisteredTest } from "@/lib/model.functions";
import { loadPortfolio, type PortfolioNow } from "@/lib/portfolio.functions";
import { econGlance, econLeadSentence, fundsLeadSentence, holdingsAgainstRule, ledgerCounts, ledgerSentence, macroLead, matchBoard, parsePrice, type GlanceEvent, type MacroLeadInput } from "@/lib/proof-tabs";
import { fundTrendResults } from "@/lib/fund-trend-results";

/** A clock that ticks once a minute: enough for "in 44 h" countdowns. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** "Dec 7, 5:33 PM EST" in the visitor's zone; "–" when missing. */
export function whenWords(iso: string | number | null | undefined): string {
  const t = typeof iso === "number" ? iso : iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "–";
}
/** "Dec 4, 2026" for a YYYY-MM-DD day; "–" when missing. */
const dayWords = (day: string | null | undefined) => {
  if (!day || !/^\d{4}-\d{2}-\d{2}/.test(day)) return "–";
  return new Date(`${day.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};

// ------------------------------------------------------------------ Economy

/** The Economy tab's answer line and the next releases in one short table, above the long cards. */
export function EconLead({ events }: { events: GlanceEvent[] | null }) {
  const now = useMinute();
  const rows = useMemo(() => econGlance(events, now, 8), [events, now]);
  if (!events) return <p className="min-h-[100dvh] text-sm text-muted" data-econ-lead-hold="">Reading the next releases…</p>;
  return (
    <div className="space-y-3">
      <AnswerLine
        trust="untested"
        sentence={econLeadSentence(rows)}
        source="Kalshi prices; outside sources named on each card"
        asOf={whenWords(events[0]?.readAt)}
        extra="The crowd's and our picks are written down every day; neither has a scored record on economic releases yet, so this says what is expected, not what will happen."
      />
      {rows.length > 0 && (
        <section className="rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-medium">Next releases at a glance</h2>
            <p className="text-xs text-muted">Soonest first. A pick in the last column is a named outside source's own call; "no outside call" means none states one and the card shows the crowd's.</p>
          </div>
          <WideTable className="overflow-x-auto px-4 py-2" ariaLabel="Next economic releases">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-1 pr-3 font-medium">Release</th>
                  <th className="py-1 pr-3 font-medium">When</th>
                  <th className="py-1 pr-3 font-medium">Crowd's pick</th>
                  <th className="py-1 pr-3 font-medium">Outside source</th>
                  <th className="py-1 text-right font-medium">Contracts traded</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    <td className="py-1.5 pr-3">{r.title}</td>
                    <td className="py-1.5 pr-3 text-xs" suppressHydrationWarning>
                      <span className="text-primary">{r.countdown}</span>
                      <span className="block text-muted">{whenWords(r.when)}</span>
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-xs">{r.crowd ?? "–"}</td>
                    <td className="py-1.5 pr-3 text-xs">
                      {r.source ? (
                        <>
                          <span className={`font-mono ${r.differs ? "text-primary" : ""}`}>{r.source}</span>
                          <span className="block text-muted">{r.differs ? "differs from the crowd · " : "agrees · "}{r.sourceName ?? "–"}</span>
                        </>
                      ) : (
                        // tabs14: 5 of 8 rows showed a bare dash; the cell now says what the dash meant.
                        <span className="text-muted" title="None of the outside sources the site reads states its own figure for this release, so the card shows the crowd's.">no outside call</span>
                      )}
                    </td>
                    <td className="py-1.5 text-right font-mono text-xs">{r.volume > 0 ? Math.round(r.volume).toLocaleString("en-US") : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </WideTable>
        </section>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Macro tests

export function MacroLead(props: MacroLeadInput) {
  const lead = macroLead(props);
  // tabs30: the loading line was one line and the answer two or more, so everything under it moved down 23 px when the
  // readings landed (0.128 of layout shift on macro/all, tabs29b live check). Both keep the answer's usual height.
  const sentence = <span className="block min-h-[5.75rem] sm:min-h-[2.875rem]" data-macro-lead-hold="">{lead.sentence}</span>;
  return <AnswerLine trust={lead.trust} sentence={sentence} source="FRED (St. Louis Fed) and Yahoo Finance daily closes, each with its publication delay" asOf={lead.asOf ? `newest reading ${dayWords(lead.asOf)}` : null} />;
}

// ------------------------------------------------------------------ Holdings: add one from the page

type AddMarket = { id: string; symbol: string; name: string; kind: "equity" | "crypto" | "fx" | "futures"; price: number; asOf?: number };

/**
 * A box to add a holding without leaving the page: find a market on the board by symbol or name, then add it at the
 * price paid (filled with the board's latest price and its time, which the visitor can change). Kept in this browser
 * only, the same as every other holding.
 */
export function HoldingAdd({ board, held, onAdd }: { board: AddMarket[]; held: string[]; onAdd: (market: AddMarket, paid: number) => void }) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<AddMarket | null>(null);
  const [paid, setPaid] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const matches = useMemo(() => (chosen ? [] : matchBoard(board, query, 8)), [board, query, chosen]);
  const pick = (m: AddMarket) => {
    setChosen(m);
    setPaid(m.price > 0 ? String(m.price) : "");
    setNote(null);
  };
  const price = parsePrice(paid);
  const already = chosen ? held.includes(chosen.id) : false;
  return (
    <div className="border-t border-border px-4 py-3 sm:px-5">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">Add a holding</p>
      {!chosen ? (
        <>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Symbol or name, e.g. AAPL, bitcoin, gold"
            aria-label="Find a market to add to your holdings"
            className="mt-1 min-h-11 w-full rounded-lg border border-border bg-bg px-3 text-sm sm:w-80"
          />
          {query.trim() && (
            <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
              {matches.length === 0 && <li className="px-3 py-2 text-xs text-muted">Nothing on the board matches. For any other market, search at the top of the page, open it and press I hold this.</li>}
              {matches.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => pick(m)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-sm hover:bg-surface-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono font-medium">{m.symbol}</span> <span className="text-muted">{m.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-xs text-muted">{m.price > 0 ? m.price.toLocaleString("en-US", { maximumFractionDigits: m.price < 20 ? 4 : 2 }) : "–"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <form
          className="mt-1 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (price == null || already) return;
            onAdd(chosen, price);
            setNote(`${chosen.symbol} added at ${price}. You can change the price paid and the quantity on its card.`);
            setChosen(null);
            setQuery("");
            setPaid("");
          }}
        >
          <span className="min-w-0 text-sm">
            <span className="font-mono font-medium">{chosen.symbol}</span> <span className="text-muted">{chosen.name}</span>
            <span className="block text-xs text-muted" suppressHydrationWarning>Board price {chosen.price > 0 ? chosen.price : "–"}, as of {whenWords(chosen.asOf ?? null)}</span>
          </span>
          <label className="text-xs text-muted">
            Price paid
            <input value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" aria-label="Price paid" className="mt-0.5 block min-h-11 w-32 rounded-lg border border-border bg-bg px-3 font-mono text-sm text-fg" />
          </label>
          <button type="submit" disabled={price == null || already} className="min-h-11 rounded-lg border border-primary px-3 text-sm text-primary hover:bg-surface-2 disabled:opacity-50">
            {already ? "Already held" : "Add"}
          </button>
          <button type="button" onClick={() => setChosen(null)} className="min-h-11 rounded-lg border border-border px-3 text-sm text-muted hover:bg-surface-2">
            Back
          </button>
        </form>
      )}
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ What works

export function WorksLead({ now }: { now: PortfolioNow | null | undefined }) {
  if (now === undefined) return null;
  const rule = fundTrendResults.rows.find((r) => r.id === "ma10");
  const always = fundTrendResults.rows.find((r) => r.id === "always");
  const fall = (x: number | undefined) => (x == null ? "–" : `−${Math.abs(x * 100).toFixed(0)}%`);
  const robust = fundTrendResults.robust;
  const trend = now?.rules.find((r) => r.id === "trend");
  const funds = now?.funds ?? [];
  return (
    <AnswerLine
      trust={robust ? "passed" : "no edge"}
      sentence={now ? fundsLeadSentence(funds, trend?.cash ?? null, funds[0]?.checkOn ?? null) : "The fund prices did not load."}
      extra={`What passed is smaller falls, not higher returns: from ${fundTrendResults.from} to ${fundTrendResults.to} the rule fell ${fall(rule?.all.worstFall)} at its worst against ${fall(always?.all.worstFall)} for always holding all nine, and earned less. In its registered test (2026-12-01-derisking-matched-risk) the smaller falls could not be told apart from simply holding less stock, so it is a way to swing less, not an edge. It says which funds to hold, not which way any price goes.`}
      source="Yahoo Finance daily closes (dividend-adjusted)"
      asOf={now ? `the ${dayWords(now.asOf)} close` : null}
    />
  );
}

// ------------------------------------------------------------------ $1K challenge: the account against the rule today

/** Says plainly when the account holds a fund the rule's reading now puts in cash (or misses one it holds). */
export function ChallengeAgainstRule({ held }: { held: string[] | null }) {
  const fetchFunds = useServerFn(loadPortfolio);
  const [now, setNow] = useState<PortfolioNow | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchFunds()
      .then((p) => alive && setNow(p ?? null))
      .catch(() => alive && setNow(null));
    return () => {
      alive = false;
    };
  }, [fetchFunds]);
  if (!held || !now) return null;
  const { extra, missing } = holdingsAgainstRule(held, now.funds);
  const checkOn = now.funds[0]?.checkOn ?? null;
  if (!extra.length && !missing.length)
    return <p className="mt-3 text-xs text-muted">Checked against the rule's reading at the {dayWords(now.asOf)} close: the account holds the same funds the rule does.</p>;
  return (
    <p className="mt-3 rounded-xl border border-down/40 bg-bg px-4 py-3 text-sm">
      <span className="text-[11px] uppercase tracking-wider text-down">Out of step with the rule</span>
      <span className="mt-1 block">
        {extra.length ? `The account holds ${extra.join(", ")}, which the rule's reading at the ${dayWords(now.asOf)} close puts in cash (each fell below its line at the last month-end check). ` : ""}
        {missing.length ? `The rule holds ${missing.join(", ")}, which the account does not. ` : ""}
        The account re-sets only when a month has ended{checkOn ? ` (next check ${dayWords(checkOn)})` : ""}, so until then its result is not a clean record of the rule.
      </span>
    </p>
  );
}

// ------------------------------------------------------------------ Model and Tests: the register counted

/** The register of tests, read once per page however many panels ask. */
let registerRead: Promise<RegisteredTest[] | null> | null = null;
function useRegister(skip = false): RegisteredTest[] | null | undefined {
  const fetchRegister = useServerFn(loadRegister);
  const [tests, setTests] = useState<RegisteredTest[] | null | undefined>(undefined);
  useEffect(() => {
    if (skip) return;
    let alive = true;
    registerRead ??= fetchRegister().catch(() => null);
    const mine = registerRead;
    mine.then((t) => {
      if (!alive) return;
      if (!Array.isArray(t)) registerRead = null;
      setTests(Array.isArray(t) ? t : null);
    });
    return () => {
      alive = false;
    };
  }, [fetchRegister, skip]);
  return tests;
}

/**
 * The Model and Tests tabs' lead: how many registered tests passed and which. A plain lead, not an answer line: a count
 * of verdicts is not a reading with a direction.
 */
export function RegisterLead({ forModel = false, given }: { forModel?: boolean; /** The register when the page has read it already. */ given?: RegisteredTest[] | null | "failed" }) {
  const read = useRegister(given !== undefined);
  const tests = given === undefined ? read : given === "failed" ? null : given;
  if (tests === undefined) return <p className="min-h-[50rem] text-sm text-muted sm:min-h-[28rem]" data-register-lead-hold="">Reading the register of tests…</p>;
  if (tests === null) return <p className="text-sm text-muted">The register of tests could not be read just now.</p>;
  const c = ledgerCounts(tests);
  const passed = tests.filter((t) => t.verdict === "passed").sort((a, b) => b.date.localeCompare(a.date));
  const part = c.part;
  const newest = tests.map((t) => t.date).filter(Boolean).sort().at(-1) ?? null;
  const SHOW = 5;
  return (
    <section className="rounded-xl border border-border bg-bg px-4 py-3" data-register-lead="">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">The register at a glance</p>
      <p className="mt-1 max-w-[70ch] text-sm leading-relaxed">
        {ledgerSentence(c)}
        {forModel ? " Every chance the site states is the exchange's own price unless a correction passed its test." : ""}
      </p>
      {passed.length > 0 ? (
        <div className="mt-1 max-w-[70ch] text-xs text-muted">
          Passed outright on past days, newest first (most show a better chance or the size of a move, not a gain after costs):
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {passed.slice(0, SHOW).map((t) => (
              <li key={t.id}>
                <TestLink id={t.id}>{t.name ?? t.claim.replace(/\.$/, "")}</TestLink> <span className="font-mono">({t.date || "–"})</span>
              </li>
            ))}
          </ul>
          {passed.length > SHOW ? `And ${passed.length - SHOW} more. ` : ""}
          {part ? `${part} passed only in part; the Tests section lists which parts. ` : ""}Past results do not promise future ones.
        </div>
      ) : (
        <p className="mt-1 text-xs text-muted">No registered test has passed outright, so nothing on this site is presented as a call.</p>
      )}
      <p className="mt-1 text-xs text-muted">Source: research/register.json, each verdict read from its results file · as of {newest ? `newest test registered ${dayWords(newest)}` : "–"}</p>
    </section>
  );
}
