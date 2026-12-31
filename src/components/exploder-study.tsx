import type { ReactNode } from "react";
import { exploderResults, type ExploderCandidate, type ExploderCompare, type ExploderResults, type ExploderSide } from "@/lib/exploder-results";
import { ExploderExits } from "@/components/exploder-exits";
import { ExploderForward } from "@/components/exploder-forward";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { fmtPct, fmtSigned } from "@/components/ui/format";
import { sureWords } from "@/lib/buys13/sure";
import { SCORE_TRADED } from "@/lib/tests3/round3e";

// The study page for register entry 2026-12-02-exploder-anatomy. Every figure on it is read from
// src/lib/exploder-results.ts; none is typed in. The only fixed values here are the registered DEFINITIONS of the
// two outcomes (EXPLODE and COLLAPSE), which are words of the rule, not results. No list here is a list to buy.

/** The registered definitions (register entry 2026-12-02-exploder-anatomy, "sample"). Words of the rule, not results. */
const UP = "50%";
const DOWN = "40%";
const RISE = `rose ${UP}`;
const FALL = `fell ${DOWN}`;
const WINDOW = "60 sessions";
const SAMPLE = "Every 10th session, each US stock worth $100 million or more today, priced $1 or more and trading at least $1 million a day over the prior 20 sessions, gave one stock-day.";

const r: ExploderResults = exploderResults;

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(digits)}%`);
const signed = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "n/a" : fmtPct(x, 1));
const times = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "n/a" : `${x.toFixed(1)}x`);
const zed = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "none" : x.toFixed(1));
const count = (x: number) => x.toLocaleString("en-US");
const bigRise = (x: number) => `+${Math.round(x * 100).toLocaleString("en-US")}%`;
const money = (x: number) => `$${x.toFixed(2)}`;

/** Plain words for the low end (group 1) and high end (last group) of each condition. */
const PLAIN: Record<number, { lo: string; hi: string; any: string }> = {
  1: { lo: "Fell the most over the last 20 sessions", hi: "Rose the most over the last 20 sessions", any: "Change over the last 20 sessions" },
  2: { lo: "Fell the most over the last 60 sessions", hi: "Rose the most over the last 60 sessions", any: "Change over the last 60 sessions" },
  3: { lo: "Weakest over the past year (last month left out)", hi: "Strongest over the past year (last month left out)", any: "Change over the past year, last month left out" },
  4: { lo: "Closest to its high of the past year", hi: "Furthest below its high of the past year", any: "Distance below the year's high" },
  5: { lo: "Closest to its low of the past year", hi: "Furthest above its low of the past year", any: "Distance above the year's low" },
  6: { lo: "Shallowest fall from the year's high", hi: "Deepest fall from the year's high to the low since", any: "Depth of the fall from the year's high" },
  7: { lo: "Calmest day-to-day moves over 20 sessions", hi: "Wildest day-to-day moves over 20 sessions", any: "Size of daily moves over 20 sessions" },
  8: { lo: "Moves shrinking (20 sessions against 120)", hi: "Moves growing (20 sessions against 120)", any: "Recent moves against older moves" },
  9: { lo: "Traded far less than usual in the last 5 sessions", hi: "Traded far more than usual in the last 5 sessions", any: "Trading in the last 5 sessions against usual" },
  10: { lo: "Smallest best day in the last 20 sessions", hi: "Biggest one-day jump in the last 20 sessions", any: "Best single day in the last 20 sessions" },
  11: { lo: "Fewest up days in the last 20", hi: "Most up days in the last 20", any: "Up days in the last 20" },
  12: { lo: "Lowest share price", hi: "Highest share price", any: "Share price" },
  13: { lo: "Fell the most against its own sector (20 sessions)", hi: "Rose the most against its own sector (20 sessions)", any: "Change against its own sector" },
  14: { lo: "Moves least with the whole market (lowest beta)", hi: "Moves most with the whole market, magnified (highest beta)", any: "How much it moves with the market" },
  15: { lo: "Narrowest price range over 20 sessions", hi: "Widest price range over 20 sessions", any: "Width of the 20-session price range" },
  16: { lo: "Most recent high of the past year", hi: "Longest since its high of the past year", any: "Time since the year's high" },
  17: { lo: "Market below its 200-session average", hi: "Market well above its 200-session average", any: "Market (SPY) against its 200-session average" },
  18: { lo: "Market fell over 60 sessions", hi: "Market rose most over 60 sessions", any: "Market's 60-session change" },
  19: { lo: "Fear gauge (VIX) low", hi: "Fear gauge (VIX) high", any: "Fear gauge (VIX) level" },
  20: { lo: "Fear gauge falling", hi: "Fear gauge rising over 20 sessions", any: "Change in the fear gauge" },
  21: { lo: "10-year yield falling over 60 sessions", hi: "10-year yield rising over 60 sessions", any: "Change in the 10-year yield" },
  22: { lo: "Long rates low against short rates", hi: "Long rates high against short rates", any: "10-year minus 3-month yield" },
  23: { lo: "Dollar falling over 60 sessions", hi: "Dollar rising over 60 sessions", any: "Change in the dollar" },
  24: { lo: "Oil falling over 60 sessions", hi: "Oil rising over 60 sessions", any: "Change in oil" },
  25: { lo: "Less appetite for risky bonds", hi: "More appetite for risky bonds", any: "Risky bonds against safe bonds (HYG/IEF)" },
  26: { lo: "Small stocks lagging large ones", hi: "Small stocks beating large ones", any: "Small against large stocks (IWM/SPY)" },
  27: { lo: "Own sector fell over 60 sessions", hi: "Own sector rose most over 60 sessions", any: "Own sector's 60-session change" },
  28: { lo: "Few stocks above their 50-session average", hi: "Most stocks above their 50-session average", any: "Share of stocks above their 50-session average" },
  29: { lo: "Bitcoin fell over 60 sessions", hi: "Bitcoin rose most over 60 sessions", any: "Bitcoin's 60-session change" },
  30: { lo: "", hi: "", any: "Calendar month" },
};

/** The condition in plain words, for the group the earlier half picked. */
function plain(c: ExploderCandidate): string {
  const p = PLAIN[c.id];
  if (!p) return `${c.label}${c.bestLabel ? `, ${c.bestLabel}` : ""}`;
  if (c.id === 30) return `${p.any}: ${c.bestLabel ?? "none"}`;
  const last = c.groups.length ? Math.max(...c.groups.map((g) => g.group)) : null;
  if (c.bestGroup === 1 && p.lo) return p.lo;
  if (c.bestGroup != null && c.bestGroup === last && p.hi) return p.hi;
  return `${p.any}: ${c.bestLabel ?? "no group"}`;
}

const best = (c: ExploderCandidate) => c.groups.find((g) => g.group === c.bestGroup) ?? null;
const confirmed = r.candidates.filter((c) => c.verdict === "CONFIRMED");
const notRepeated = r.candidates.filter((c) => c.verdict === "NOT REPEATED");
const notCarried = r.candidates.filter((c) => c.verdict === "NOT CARRIED");
const lost = r.candidates.filter((c) => c.verdict === "VOID" || c.verdict === "DROPPED");
const marketCands = r.candidates.filter((c) => c.kind === "market");
const marketThirds = r.marketMonths.filter((m) => m.groups.length === 3).flatMap((m) => m.groups);
const thirdMonths = marketThirds.flatMap((g) => [g.searchMonths, g.checkMonths]);
const calendar = r.marketMonths.find((m) => m.groups.length > 3) ?? null;
const calendarMonths = calendar ? calendar.groups.flatMap((g) => [g.searchMonths, g.checkMonths]) : [];
const emptyThirds = r.marketMonths.filter((m) => m.groups.length === 3 && m.groups.some((g) => g.searchMonths === 0 || g.checkMonths === 0));
const marketPlaceboMax = r.placebo.market.perCandidate.reduce((m, p) => Math.max(m, p.share), 0);

/** The short answer, built from the results as they stand. */
export function exploderShortAnswer(res: ExploderResults = r): string[] {
  if (res.void) return [`The study gave no valid result: ${res.void}`];
  const conf = res.candidates.filter((c) => c.verdict === "CONFIRMED");
  const s = res.score;
  const marketConf = conf.filter((c) => c.kind === "market").length;
  const out: string[] = [];
  if (!conf.length) {
    out.push(`Nothing repeated: of ${res.searched} conditions searched, none that looked promising on the earlier years held on the later years.`);
  } else {
    out.push(
      `Of ${res.searched} conditions searched, ${conf.length} repeated on later years, but they mostly say one thing: the stock already swings hard, has fallen far, or trades at a low price. ${marketConf ? `${marketConf} market-wide condition${marketConf === 1 ? "" : "s"} repeated.` : "No market-wide condition repeated."}`,
    );
  }
  if (s && s.verdict === "PASS") {
    out.push(
      `A score built from them on the earlier years picked stocks that ${RISE} within ${WINDOW} ${pc(s.top.explodeRate)} of the time on later years, against ${pc(s.base.explodeRate)} for any stock (${sureWords(s.check?.z)}), and that ${FALL} ${pc(s.top.collapseRate)} of the time, against ${pc(s.base.collapseRate)}.`,
    );
    const noBetter = s.top.medianRet60 != null && s.base.medianRet60 != null && s.top.medianRet60 <= s.base.medianRet60;
    out.push(
      noBetter
        ? `The typical pick ended the ${WINDOW} at ${signed(s.top.medianRet60)}, against ${signed(s.base.medianRet60)} for any stock: these conditions find wider outcomes, both ways, not better ones.`
        : `The typical pick ended the ${WINDOW} at ${signed(s.top.medianRet60)}, against ${signed(s.base.medianRet60)} for any stock, while falling hard far more often.`,
    );
  } else if (s) {
    out.push(`A score built from them on the earlier years did not pick sharp risers on later years by the registered bar (${s.verdict === "VOID" ? "no valid result" : "no edge"}).`);
  }
  out.push("This is history only, with failed companies missing, and none of it has been tested forward yet.");
  return out;
}

function Card({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        {right}
      </div>
      <div className="mt-2 space-y-2 text-sm">{children}</div>
    </section>
  );
}

const Th = ({ children, right = false }: { children: ReactNode; right?: boolean }) => <th className={`py-1 pr-3 font-medium ${right ? "text-right" : ""}`}>{children}</th>;
const Td = ({ children, right = false, mono = false, muted = false }: { children: ReactNode; right?: boolean; mono?: boolean; muted?: boolean }) => (
  <td className={`py-1.5 pr-3 align-top ${right ? "text-right" : ""} ${mono ? "font-mono" : ""} ${muted ? "text-muted" : ""}`}>{children}</td>
);

/** "x% vs y%" with the group figure in mono and the any-stock figure muted. */
function Versus({ a, b }: { a: number | null | undefined; b: number | null | undefined }) {
  return (
    <span className="whitespace-nowrap font-mono">
      {pc(a)} <span className="text-xs text-muted">vs {pc(b)}</span>
    </span>
  );
}

function BaseRates() {
  const { search, check } = r.base;
  const wilder = (check.explodeRate ?? 0) > (search.explodeRate ?? 0) && (check.collapseRate ?? 0) > (search.collapseRate ?? 0);
  const row = (name: string, h: { from: string; to: string; dates: number }, s: ExploderSide) => (
    <tr className="border-t border-border">
      <Td>
        {name}
        <div className="text-xs text-muted">
          {h.from} to {h.to}, {h.dates} dates
        </div>
      </Td>
      <Td right mono>{pc(s.explodeRate)}</Td>
      <Td right mono>{pc(s.collapseRate)}</Td>
      <Td right mono>{signed(s.medianRet60)}</Td>
      <Td right mono muted>
        {count(s.n)} / {count(s.stocks)} / {s.months}
      </Td>
    </tr>
  );
  return (
    <Card title="How often sharp rises happen at all">
      <p>
        {SAMPLE} The question for each: within the next {WINDOW}, did it ever close {UP} higher (a sharp rise), or {DOWN} lower (a collapse)? The years were split in two: an earlier half to search, a later half to check, with a gap between them so no outcome straddles both.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-muted">
              <Th>Half</Th>
              <Th right>{RISE}</Th>
              <Th right>{FALL}</Th>
              <Th right>Typical change over {WINDOW}</Th>
              <Th right>Stock-days / stocks / months</Th>
            </tr>
          </thead>
          <tbody>
            {row("Earlier half (search)", r.halves.search, search)}
            {row("Later half (check)", r.halves.check, check)}
          </tbody>
        </table>
      </div>
      <p className="text-muted">
        So a sharp rise is uncommon, and a collapse is not much rarer: for any stock on any day, the odds were well against either.
        {wilder ? " The later years were wilder both ways, which is why every condition below is compared with all stocks on the same dates, never with the earlier years." : ""} In all, {count(r.stockDays)} stock-days from {count(r.stocksInSample)} stocks; the {r.halves.gap.dates} dates from {r.halves.gap.from ?? "n/a"} to {r.halves.gap.to ?? "n/a"} were left out as the gap. The typical change is the middle one, not the average.
      </p>
    </Card>
  );
}

function Repeated() {
  return (
    <Card title="What repeated on later years" right={<Pill tone="accent" dot>{`${confirmed.length} of ${r.searched}`}</Pill>}>
      <p>
        A condition counted only if its group stood out on the earlier half and then the same group stood out again on the later half, which it never saw. Figures are from the later half, against any stock on the same dates.
      </p>
      {confirmed.length === 0 ? (
        <p className="text-muted">Nothing repeated.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted">
                <Th>Condition the day before</Th>
                <Th right>{RISE}</Th>
                <Th right>{FALL}</Th>
                <Th right>Typical change</Th>
                <Th right>Stock-days</Th>
                <Th right>Stocks</Th>
                <Th right>Months</Th>
              </tr>
            </thead>
            <tbody>
              {confirmed.map((c) => (
                <tr key={c.id} className="border-t border-border">
                  <Td>
                    {plain(c)} {c.notNew && <Pill tone="muted">not new</Pill>}
                    <div className="text-xs text-muted">
                      #{c.id} {c.label}, {c.bestLabel}
                    </div>
                  </Td>
                  <Td right>
                    <Versus a={c.checkSides?.group.explodeRate} b={c.checkSides?.base.explodeRate} />
                  </Td>
                  <Td right>
                    <Versus a={c.checkSides?.group.collapseRate} b={c.checkSides?.base.collapseRate} />
                  </Td>
                  <Td right mono>
                    {signed(c.checkSides?.group.medianRet60)} <span className="text-xs text-muted">vs {signed(c.checkSides?.base.medianRet60)}</span>
                  </Td>
                  <Td right mono>{c.check ? count(c.check.n) : "n/a"}</Td>
                  <Td right mono>{c.checkSides ? count(c.checkSides.group.stocks) : "n/a"}</Td>
                  <Td right mono>{c.check?.months ?? "n/a"}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ul className="list-disc space-y-1 pl-4 text-muted">
        <li>Every group that rose sharply more often also collapsed more often, and none ended the {WINDOW} clearly higher in the typical case. These conditions mark stocks whose outcomes are wider, not stocks that go up.</li>
        <li>They overlap heavily: a stock that swings hard has usually fallen far and is usually cheap. So this is close to one finding seen from several sides, not {confirmed.length} separate ones.</li>
        <li>"Not new" marks a condition the earlier cheap-stock study already flagged.</li>
        <li>The share-price row is the least trustworthy: prices here are adjusted for splits made later, which makes past winners look cheaper than they were (see the last section).</li>
      </ul>
      <Fold summary="The same table with stocks under $5 left out" inset>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[30rem] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted">
                <Th>Condition</Th>
                <Th right>{RISE}</Th>
                <Th right>{FALL}</Th>
                <Th right>Still clears the bar</Th>
              </tr>
            </thead>
            <tbody>
              {confirmed.map((c) => (
                <tr key={c.id} className="border-t border-border">
                  <Td>{plain(c)}</Td>
                  <Td right>
                    <Versus a={c.under5Sides?.group.explodeRate} b={c.under5Sides?.base.explodeRate} />
                  </Td>
                  <Td right>
                    <Versus a={c.under5Sides?.group.collapseRate} b={c.under5Sides?.base.collapseRate} />
                  </Td>
                  <Td right>{c.under5Clears == null ? "n/a" : c.under5Clears ? "yes" : "no"}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Fold>
    </Card>
  );
}

function CompareLine({ label, cmp }: { label: string; cmp: ExploderCompare | null | undefined }) {
  if (!cmp) return <span className="text-muted">{label}: not tested.</span>;
  return (
    <span>
      <span className="text-muted">{label}: </span>
      <span className="font-mono">{pc(cmp.rate)}</span> {RISE} against <span className="font-mono">{pc(cmp.baseRate)}</span> for any stock ({times(cmp.lift)} as often, {cmp.z == null ? "too few months for a standard error" : `${zed(cmp.z)} standard errors`}, {cmp.months} month{cmp.months === 1 ? "" : "s"}).
    </span>
  );
}

function DidNotRepeat() {
  const companyNotCarried = notCarried.filter((c) => c.kind === "company");
  return (
    <Card title="What looked promising and did not repeat" right={<Pill tone="muted" dot>{`${notRepeated.length} fell away`}</Pill>}>
      <p>
        These stood out on the earlier years, enough to clear the bar, and then failed on the later years. A search over {r.searched} conditions always turns something up; this is what that looks like.
      </p>
      {notRepeated.length === 0 ? (
        <p className="text-muted">Every condition that cleared the bar on the earlier half held on the later half.</p>
      ) : (
        <ul className="space-y-3">
          {notRepeated.map((c) => {
            const g = best(c);
            const untestable = c.check != null && c.check.z == null;
            return (
              <li key={c.id} className="rounded-lg border border-border p-3">
                <div className="font-medium">
                  {plain(c)} <span className="text-xs text-muted">#{c.id} {c.label}, {c.bestLabel}</span>
                </div>
                <div className="mt-1 space-y-1">
                  <div>
                    <CompareLine label="Earlier half" cmp={g?.search} />
                  </div>
                  <div>
                    <CompareLine label="Later half" cmp={c.check} />
                    {c.checkSides && (
                      <span className="text-muted">
                        {" "}
                        Fell {DOWN}: {pc(c.checkSides.group.collapseRate)} against {pc(c.checkSides.base.collapseRate)}.
                      </span>
                    )}
                  </div>
                  {untestable && <div className="text-muted">It could not really be tested: the later half holds it in too few months to measure. It counts as not repeated.</div>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {companyNotCarried.length > 0 && (
        <p className="text-muted">
          Never cleared the bar on the earlier half: {companyNotCarried.map((c) => plain(c).toLowerCase()).join("; ")}
          {marketCands.filter((c) => !c.carried).length ? `; and ${marketCands.filter((c) => !c.carried).length} of the ${marketCands.length} market-wide conditions (next section).` : "."}
        </p>
      )}
      {lost.length > 0 && <p className="text-muted">Dropped or void: {lost.map((c) => `${c.label} (${c.dropped ?? c.verdict})`).join("; ")}.</p>}
    </Card>
  );
}

function MarketWide() {
  const carriedMarket = marketCands.filter((c) => c.carried);
  const confirmedMarket = marketCands.filter((c) => c.confirmed);
  return (
    <Card title="Market-wide conditions" right={<Pill tone="muted" dot>{`${confirmedMarket.length} of ${marketCands.length} repeated`}</Pill>}>
      <p>
        {confirmedMarket.length
          ? `${confirmedMarket.length} market-wide condition${confirmedMarket.length === 1 ? "" : "s"} repeated.`
          : `None of the ${marketCands.length} market-wide conditions repeated.`}{" "}
        {carriedMarket.length
          ? `${carriedMarket.length} cleared the bar on the earlier half (${carriedMarket.map((c) => plain(c)).join("; ")}); ${carriedMarket.length - confirmedMarket.length} of ${carriedMarket.length} did not hold on the later half.`
          : ""}
      </p>
      <p>
        The deeper problem is how little there is to go on. A market-wide reading is the same for every stock on a date, so the real number of separate readings is the number of months, not stock-days. Each third of a market-wide condition rested on {thirdMonths.length ? `${Math.min(...thirdMonths)} to ${Math.max(...thirdMonths)}` : "n/a"} months in a half
        {calendarMonths.length ? `, and each calendar month on ${Math.min(...calendarMonths)} or ${Math.max(...calendarMonths)}` : ""}.
        {emptyThirds.length ? ` ${emptyThirds.map((m) => r.candidates.find((c) => c.id === m.id)?.label ?? `#${m.id}`).join(", ")} had a third with no month at all in one half, so it could not be fairly compared.` : ""} No market-wide result here can be called settled, either way.
      </p>
      <Fold summary="Each market-wide condition on the earlier half" hint="best third, with months behind it" inset>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted">
                <Th>Condition (best group)</Th>
                <Th right>{RISE}</Th>
                <Th right>As often</Th>
                <Th right>Std. errors</Th>
                <Th right>Months, earlier / later</Th>
                <Th>Result</Th>
              </tr>
            </thead>
            <tbody>
              {marketCands.map((c) => {
                const g = best(c);
                const months = r.marketMonths.find((m) => m.id === c.id)?.groups.find((x) => x.label === c.bestLabel) ?? null;
                return (
                  <tr key={c.id} className="border-t border-border">
                    <Td>
                      {PLAIN[c.id]?.any ?? c.label}
                      <div className="text-xs text-muted">{c.bestLabel ?? "none"}</div>
                    </Td>
                    <Td right>{g ? <Versus a={g.search.rate} b={g.search.baseRate} /> : "n/a"}</Td>
                    <Td right mono>{times(g?.search.lift)}</Td>
                    <Td right mono>{zed(g?.search.z)}</Td>
                    <Td right mono>{months ? `${months.searchMonths} / ${months.checkMonths}` : "n/a"}</Td>
                    <Td>{c.verdict.toLowerCase()}</Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Fold>
      <p className="text-xs text-muted">
        Check on the method: each market-wide series was shifted in time {count(r.placebo.market.shifts)} times by {r.placebo.market.shiftSteps[0]} to {r.placebo.market.shiftSteps[1]} grid steps, so it no longer lined up with what stocks did; at most {pc(marketPlaceboMax)} of shifts confirmed anything for any condition.
      </p>
    </Card>
  );
}

const candidateName = (id: number) => {
  const c = r.candidates.find((x) => x.id === id);
  return c ? (PLAIN[id]?.any ?? c.label) : `condition ${id}`;
};

/** The frozen score's own numbers: one weight for each group of each condition it uses. */
function ScoreWeights() {
  const s = r.score;
  if (!s) return null;
  // The first stored number is the starting point; the rest line up with the columns, in order.
  const hasStart = s.coefficients.length === s.columns.length + 1;
  const weight = (k: number) => s.coefficients[hasStart ? k + 1 : k];
  const w = (x: number | undefined) => (x == null || !Number.isFinite(x) ? "–" : fmtSigned(x, 3));
  return (
    <Fold summary="The score's weights" hint={`${s.columns.length} weights, fitted on the earlier half and frozen`} className="mt-3" inset>
      <p className="text-xs text-muted">
        The score adds up one weight for each group a stock falls in. A positive weight means stocks in that group rose sharply more often in the earlier half; a negative one, less often. Each condition's first group is the reference the others are measured against, so it has no weight of its own. {hasStart ? `The starting point before any weight is ${w(s.coefficients[0])}. ` : ""}The fit took {s.iterations} rounds and {s.converged ? "settled" : "did not settle, so the weights may be unstable"}.
      </p>
      <div className="mt-2 max-h-96 overflow-auto">
        <table className="w-full text-xs">
          {/* tabs38: the header stays over the rows while the 24rem box scrolls. */}
          <thead className="sticky top-0 z-10 bg-bg">
            <tr className="text-left uppercase tracking-wider text-muted">
              <Th>Condition</Th>
              <Th>Group</Th>
              <Th right>Weight</Th>
            </tr>
          </thead>
          <tbody>
            {s.columns.map((c, k) => (
              <tr key={`${c.id}-${c.group}`} className="border-t border-border">
                <Td>{candidateName(c.id)}</Td>
                <Td muted>{c.label.replace(/^\d+:\s*/, "")}</Td>
                <Td right mono>{w(weight(k))}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">These weights are how the score ranks stocks. They are not a forecast for any one stock, and the score's picks fell hard far more often than stocks overall too.</p>
    </Fold>
  );
}

/** The chance checks in full: how often shuffled or shifted data produced a "finding" for each condition. */
function ChanceChecks() {
  const company = r.placebo.company;
  const market = r.placebo.market;
  const share = (id: number) => r.candidates.find((c) => c.id === id)?.placeboShare ?? null;
  return (
    <Fold summary="The chance checks in full" hint="how often scrambled data produced a finding, condition by condition" className="mt-3" inset>
      <p className="text-xs text-muted">
        A method that finds patterns in scrambled data cannot be trusted. Company conditions: the outcomes were shuffled among stocks {count(company.shuffles)} times. In {pc(company.anyCarriedShare)} of those runs some condition cleared the earlier-half bar, and in {pc(company.anyConfirmedShare)} some condition went on to repeat on the later half{company.broken ? ", which is too many: the check failed" : ""}. Market-wide conditions: each series was shifted in time {count(market.shifts)} times.
      </p>
      <div className="mt-2 max-h-96 overflow-auto">
        <table className="w-full text-xs">
          {/* tabs38: the header stays over the rows while the 24rem box scrolls. */}
          <thead className="sticky top-0 z-10 bg-bg">
            <tr className="text-left uppercase tracking-wider text-muted">
              <Th>Condition</Th>
              <Th>Kind</Th>
              <Th right>Scrambled runs that cleared the first bar</Th>
              <Th right>Scrambled runs that also repeated</Th>
              <Th right>Share that repeated</Th>
            </tr>
          </thead>
          <tbody>
            {company.perCandidate.map((p) => (
              <tr key={`c-${p.id}`} className="border-t border-border">
                <Td>{candidateName(p.id)}</Td>
                <Td muted>company</Td>
                <Td right mono>{count(p.carried)} of {count(company.shuffles)}</Td>
                <Td right mono>{count(p.confirmed)} of {count(company.shuffles)}</Td>
                <Td right mono>{share(p.id) == null ? "–" : pc(share(p.id))}</Td>
              </tr>
            ))}
            {market.perCandidate.map((p) => (
              <tr key={`m-${p.id}`} className="border-t border-border">
                <Td>{candidateName(p.id)}</Td>
                <Td muted>market-wide</Td>
                <Td right mono>{count(p.carried)} of {count(market.shifts)}</Td>
                <Td right mono>{count(p.confirmed)} of {count(market.shifts)}</Td>
                <Td right mono>{pc(p.share)}{p.broken ? " (check failed)" : ""}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        Random seed {r.seed}, fixed before the run. {r.marketNotes.length ? `Notes on the market-wide data: ${r.marketNotes.join(" ")}` : "No problems were noted with the market-wide data."} {count(r.marketRequests)} requests were made for market-wide data in this run{r.marketRequests === 0 ? " (it was read from the saved copy)" : ""}.
      </p>
    </Fold>
  );
}

/** Every finding the run wrote down, in its own words. */
function Findings() {
  if (!r.findings.length) return null;
  return (
    <div className="rounded-xl border border-border bg-surface">
      <Fold summary="Every finding, as the run wrote it" hint={`${r.findings.length} lines`}>
        <ul className="list-disc space-y-1.5 pl-4 text-xs">
          {r.findings.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">
          These lines are written by the study's own script. "Carried" means a condition cleared the bar on the earlier half; "repeated" means it also did on the later half; a "placebo" is a run on scrambled data, to check the method; a "standard error" is the margin of error of a figure. History only: nothing here has been tested on days that had not happened yet, and no list here is a list of stocks to buy.
        </p>
      </Fold>
    </div>
  );
}

function Score() {
  const s = r.score;
  if (!s) return <Card title="The score">{<p className="text-muted">No score was built: nothing carried from the earlier half.</p>}</Card>;
  const status = s.verdict === "PASS" ? "Held on later history; not yet tested forward" : s.verdict === "NO EDGE" ? "No edge" : "No valid result";
  return (
    <Card title="The score" right={<Pill tone={s.verdict === "PASS" ? "accent" : "muted"} dot>{status}</Pill>}>
      <p>
        One score was built from the {r.carriedIds.length} conditions that cleared the bar on the earlier half: a plain fit of which stocks rose sharply on which groups they were in, made on the earlier half only and then frozen. On the later half, the stock-days in its top tenth were compared with all stock-days.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-muted">
              <Th>Top tenth by score, later half</Th>
              <Th right>Score's picks</Th>
              <Th right>Any stock</Th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-border">
              <Td>{RISE} within {WINDOW}</Td>
              <Td right mono>{pc(s.top.explodeRate)}</Td>
              <Td right mono muted>{pc(s.base.explodeRate)}</Td>
            </tr>
            <tr className="border-t border-border">
              <Td>{FALL} within {WINDOW}</Td>
              <Td right mono>{pc(s.top.collapseRate)}</Td>
              <Td right mono muted>{pc(s.base.collapseRate)}</Td>
            </tr>
            <tr className="border-t border-border">
              <Td>Typical change over {WINDOW}</Td>
              <Td right mono>{signed(s.top.medianRet60)}</Td>
              <Td right mono muted>{signed(s.base.medianRet60)}</Td>
            </tr>
            <tr className="border-t border-border">
              <Td>With stocks under $5 left out: {RISE}</Td>
              <Td right mono>{pc(s.under5Sides.group.explodeRate)}</Td>
              <Td right mono muted>{pc(s.under5Sides.base.explodeRate)}</Td>
            </tr>
            <tr className="border-t border-border">
              <Td>With stocks under $5 left out: {FALL}</Td>
              <Td right mono>{pc(s.under5Sides.group.collapseRate)}</Td>
              <Td right mono muted>{pc(s.under5Sides.base.collapseRate)}</Td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        By the registered bar the score {s.verdict === "PASS" ? "passed" : "did not pass"}: {times(s.check.lift)} as often as any stock, {zed(s.check.z)} standard errors, over {count(s.check.n)} stock-days, {count(s.top.stocks)} stocks and {s.check.months} months. On the earlier half it was fitted to, it looked better still ({pc(s.searchInSample.rate)} against {pc(s.searchInSample.baseRate)}), which is why only the later half counts.
      </p>
      <p className="text-muted">
        Read it with its other side: its picks also {FALL} {times(s.top.collapseRate != null && s.base.collapseRate ? s.top.collapseRate / s.base.collapseRate : null)} as often as any stock, and the typical pick ended {s.top.medianRet60 != null && s.base.medianRet60 != null && s.top.medianRet60 <= s.base.medianRet60 ? "no higher than" : "about level with"} the rest. It finds stocks that swing hard both ways. It is not a buy list, and it has not been tested on days that had not happened yet when it was frozen.
      </p>
      <p className="text-xs text-muted">
        Check on the method: with outcomes shuffled among stocks {count(r.placebo.company.shuffles)} times, {pc(r.placebo.company.anyConfirmedShare)} of runs confirmed any company condition. The score itself was not re-fitted inside that check. Part of the score's weight sits on share price, which carries the split problem described below.
      </p>
      <ScoreWeights />
      <ChanceChecks />
    </Card>
  );
}

type Source = { text: string; links: Array<{ label: string; href: string }> };
/** Drawn from research/exploder-evidence-2026-12-02.md; published figures, not this study's. */
const RESEARCH: Source[] = [
  {
    text: "Most stocks lose to cash. Across US stocks since 1926, about the best 4% of companies made the whole net gain of the market over Treasury bills; a majority of single stocks did worse than bills over their lives.",
    links: [{ label: "Bessembinder 2018", href: "https://econpapers.repec.org/RePEc:eee:jfinec:v:129:y:2018:i:3:p:440-457" }],
  },
  {
    text: "Lottery-like stocks have low average returns. Stocks with a huge best day last month, high stock-specific swings or a low price are where the rare jackpots come from, and they earn less on average afterward. Firms with a high predicted chance of a jackpot also carry a high chance of failure.",
    links: [
      { label: "Bali, Cakici, Whitelaw 2011", href: "https://www.nber.org/papers/w14804.pdf" },
      { label: "Ang, Hodrick, Xing, Zhang 2006", href: "https://www.nber.org/papers/w10852" },
      { label: "Conrad, Kapadia, Xing 2014 (summary)", href: "https://business.rice.edu/wisdom/peer-reviewed-research/why-do-retail-investors-hold-high-risk-stocks" },
    ],
  },
  {
    text: "The few signals that tilt the average up are small. Momentum and nearness to the 52-week high lean upward by a modest amount across many stocks, are largely eaten by trading costs, and crash in sharp rebounds, when the beaten-down stocks rise fastest. That rebound is the same pattern this study found.",
    links: [
      { label: "George and Hwang 2004", href: "https://www.bauer.uh.edu/tgeorge/papers/gh5-paper.pdf" },
      { label: "Daniel and Moskowitz 2016", href: "https://www.nber.org/papers/w20439" },
    ],
  },
  {
    text: "Heavy short interest predicts lower returns on average, not squeezes. Squeezes happen, but no tested way to see them coming was found.",
    links: [{ label: "Asquith, Pathak, Ritter 2005", href: "https://site.warrington.ufl.edu/ritter/files/2015/04/Short-interest-institutional-ownership-and-stock-returns-2005-08.pdf" }],
  },
  {
    text: "'Quiet before the breakout' has no tested support. Calm periods tend to be followed by bigger moves, but in either direction.",
    links: [{ label: "Lo, Mamaysky, Wang 2000", href: "https://www.nber.org/papers/w7613" }],
  },
  {
    text: "Published effects shrink. Across 97 published predictors, returns were about 58% lower after publication; most published patterns fail once tiny stocks are not allowed to dominate.",
    links: [
      { label: "McLean and Pontiff 2016 (summary)", href: "https://rpc.cfainstitute.org/research/cfa-digest/2016/06/does-academic-research-destroy-stock-return-predictability-digest-summary" },
      { label: "Hou, Xue, Zhang 2020", href: "https://www.nber.org/papers/w23394" },
    ],
  },
];

function Research() {
  return (
    <Card title="What published research says">
      <ul className="list-disc space-y-2 pl-4">
        {RESEARCH.map((s) => (
          <li key={s.text}>
            {s.text}{" "}
            <span className="text-xs text-muted">
              {s.links.map((l, i) => (
                <span key={l.href}>
                  {i > 0 ? "; " : ""}
                  <a className="underline" href={l.href} target="_blank" rel="noreferrer">
                    {l.label}
                  </a>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">These figures are the papers' own, not this study's. Some were read only in summaries.</p>
    </Card>
  );
}

function Limits() {
  return (
    <Card title="What this study cannot see">
      <ul className="list-disc space-y-1 pl-4">
        {r.flaws.map((f) => (
          <li key={f}>{f}</li>
        ))}
        <li>{SCORE_TRADED}</li>
        <li>Prices are adjusted for splits made later, so the share price, the $1 floor and the under-$5 check partly use later information: a stock that later split after a rise looks cheaper than it was, and one that later reverse-split looks dearer. Both make "cheap stocks rise" look stronger than it was.</li>
        <li>The market-breadth condition was built from the same surviving stocks, so it carries the missing-companies problem too.</li>
        <li>Some companies have two share classes in the sample; their rows move together, so the evidence is a little thinner than the counts suggest.</li>
        <li>No company figures (sales, profits, cash), no news and no options are in the history: none has a free record going back far enough.</li>
      </ul>
      <p>
        <span className="font-medium">Tested forward instead.</span> The score is to be frozen as built and its top tenth written down each day before anything is known, then judged under a later entry; until then this page's label stands. Company figures, unusual options trading and news-driven signals each have their own forward records, written down before outcomes: the growing-cheap-company record, the unusual-options record and the short-horizon signals test.
      </p>
    </Card>
  );
}

function Strongest() {
  const rows = r.strongest;
  if (!rows.length) return null;
  return (
    <Fold summary={`The ${rows.length} sharpest past rises, and how the conditions read the day before`} hint="hindsight, not a list" inset>
      <p className="mb-2 text-muted">
        Picked after the fact, one per stock, by the size of the rise. This shows what the repeated conditions looked like before real explosions; it says nothing about the many stocks that looked the same and fell. Prices are split-adjusted, so an old price can be far from what traded that day.
      </p>
      {/* tabs40: 30 two-line rows, 1,618 px at 1440 (local): the table scrolls in its own box with its header kept in view. */}
      <div className="max-h-[70vh] overflow-auto" tabIndex={0} aria-label="The sharpest past rises, scrolls">
        <table className="w-full min-w-[36rem] text-sm">
          <thead className="sticky top-0 z-10 bg-bg">
            <tr className="text-left text-xs uppercase tracking-wider text-muted">
              <Th>Stock</Th>
              <Th>Day before</Th>
              <Th right>Adjusted close</Th>
              <Th right>Highest close within {WINDOW}</Th>
              <Th right>{WINDOW} later</Th>
              <Th right>In repeated groups</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const hits = confirmed.filter((c) => s.conditions.find((x) => x.id === c.id)?.group === c.bestLabel);
              return (
                <tr key={`${s.symbol}-${s.date}`} className="border-t border-border">
                  <Td>
                    <span className="font-mono">{s.symbol}</span>
                    <div className="max-w-[12rem] truncate text-xs text-muted" title={s.name}>
                      {s.name}
                    </div>
                  </Td>
                  <Td mono>{s.date}</Td>
                  <Td right mono>{money(s.close)}</Td>
                  <Td right mono>{bigRise(s.maxRise)}</Td>
                  <Td right mono>{`${s.ret60 > 0 ? "+" : ""}${(s.ret60 * 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}%`}</Td>
                  <Td right>
                    <span className="font-mono" title={hits.map((c) => plain(c)).join("; ")}>
                      {hits.length} of {confirmed.length}
                    </span>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-muted">No glitch filter was set in advance; the very largest rises may include bad prints.</p>
    </Fold>
  );
}

/** The study page: what comes before a stock's sharp rise, searched on earlier years and checked on later ones. */
export function ExploderStudy() {
  const answer = exploderShortAnswer();
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-lg font-semibold">What comes before a sharp rise</h2>
        <p className="mt-1 text-sm text-muted">This week's list from the study's frozen score, then the full study behind it.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Pill tone="muted" dot>
            History only
          </Pill>
          <Pill tone="muted" dot>
            Not a buy list
          </Pill>
        </div>
      </div>
      <ExploderForward />
      <Fold summary="The full study" hint="what it found, how it was run, and its limits" inset>
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {r.searched} conditions a reader could see the day before, searched on earlier years and checked on later ones, to learn what picking winners is up against.
          </p>
          <div className="space-y-2 text-sm">
            {answer.map((s) => (
              <p key={s}>{s}</p>
            ))}
          </div>
          <BaseRates />
          <Repeated />
          <DidNotRepeat />
          <MarketWide />
          <Score />
          <ExploderExits />
          <Research />
          <Limits />
          <Strongest />
          <Findings />
          <p className="text-xs text-muted">
            Test registered {r.registerId.slice(0, 10)} before any condition was computed. {count(r.stocksRead)} of {count(r.listed)} listed stocks read. {r.source} Run {r.generatedAt.slice(0, 10)}. This page gives no advice and places no trades.
          </p>
        </div>
      </Fold>
    </div>
  );
}
