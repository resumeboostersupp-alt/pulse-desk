import { PhoneList, PhoneFold } from "@/components/ui/phone-list";
import { LazyDetails } from "@/components/ui/lazy-details";
import { newYorkNow } from "@/lib/nyse-calendar";
// The "Under $10" page's breakout checklist: each listed stock's fuel, spark and confirmation gates and the chart rules
// it trips, each with its own test status, under the owner's base-rate warnings. Display only: none of it feeds any
// list, rule, grade or verdict.
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadCheapBreakoutBoard, type BreakoutLoad, type CheapBreakoutView, type RuleWord } from "@/lib/cheap-breakout.functions";
import { cheapGates, explodeSince, GATE, maxWords, SHORT_DAYS, WARNINGS, EXPLODE, type ExplodeSoFar, type Gate, type GateItem } from "@/lib/cheap-breakout";
import { STAGE_WORDS } from "@/lib/breakout-rules";
import type { CheapContextView } from "@/lib/cheap-context.functions";
import type { ContextKit } from "@/components/cheap-context";
import { Pill } from "@/components/ui/pill";
import { passWord } from "@/lib/sig1/correction";
import { BREAKOUT_HISTORY_ID } from "@/lib/cheap-breakout";

/** sig3: a chart rule's history pass in the site's words, with the whole-register correction (sig1/correction.ts). */
const BREAKOUT_PASS = `${passWord(BREAKOUT_HISTORY_ID)} (on history)`;
import { Fold } from "@/components/ui/fold";
import { fmtPct } from "@/components/ui/format";

/** Fetch the checklist's stored figures once. */
export function useCheapBreakout(): BreakoutLoad | null | undefined {
  const fetchView = useServerFn(loadCheapBreakoutBoard);
  const [load, setLoad] = useState<BreakoutLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  return load;
}

const signed = (x: number, digits = 1) => fmtPct(x, digits);

/** Days to cover for a table cell: "3.2" with the report's date on hover, "–" when none. */
export function DtcCell({ view, symbol }: { view: CheapBreakoutView | null | undefined; symbol: string }) {
  const d = view?.rows[symbol]?.dtc ?? null;
  if (d?.daysToCover == null) return <span className="text-muted" title={d ? "FINRA lists no usual daily volume for it" : "No FINRA short-interest report read for this stock yet"}>–</span>;
  return (
    <span title={`FINRA short interest settled ${d.date} (first read here ${d.firstSeen.slice(0, 10)}): shares short ÷ usual daily volume. Not tested here; heavily shorted stocks have usually done worse afterwards.`}>
      {d.daysToCover.toFixed(1)}
    </span>
  );
}

/** EXPLODE_1D / EXPLODE_RUN so far for one running flag, from its stock's stored daily bars. */
export function explodeFor(view: CheapBreakoutView | null | undefined, symbol: string, day: string): ExplodeSoFar | null {
  if (!view) return null;
  return explodeSince(view.rows[symbol]?.digest?.daily, day);
}

/** The outcome words for a running flag's cell. */
export function ExplodeCell({ o }: { o: ExplodeSoFar | null }) {
  if (!o) return <span className="text-muted">–</span>;
  if (o.status !== "read") return <span className="text-muted" title={o.status === "no chart" ? "No chart read for this stock yet" : `The stored daily bars (to ${o.through ?? "–"}) do not reach back to the flag day`}>–</span>;
  if (!o.oneDay && !o.run) return <span className="text-xs text-muted" title={`Daily bars to ${o.through}`}>neither, {o.sessions} session{o.sessions === 1 ? "" : "s"}</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {o.oneDay && (
        <span title={`${o.oneDay.day}: ${signed(o.oneDay.ret)} in one day, at or above its bar of ${signed(o.oneDay.bar)} (mean + 3 SD of the 60 daily returns before)`}>
          <Pill tone="accent">EXPLODE_1D {o.oneDay.day.slice(5)}</Pill>
        </span>
      )}
      {o.run && (
        <span title={`${signed(o.run.ret)} from the ${o.run.from} close to the ${o.run.to} close (within ${EXPLODE.runSessions} sessions)`}>
          <Pill tone="accent">EXPLODE_RUN {o.run.to.slice(5)}</Pill>
        </span>
      )}
    </span>
  );
}

export const EXPLODE_NOTE = `EXPLODE_1D: a day's rise at or above the mean + ${EXPLODE.sdMultiple} standard deviations of the ${EXPLODE.sdLookback} daily returns before it. EXPLODE_RUN: a close ${Math.round(EXPLODE.run * 100)}% or more above a close at most ${EXPLODE.runSessions} sessions earlier (on or after the flag day). The owner's research doc's labels, shown as outcomes so far from Yahoo's split-adjusted daily bars; they are not the list's grade and change nothing in it.`;

const GRADE_WORDS: Record<GateItem["grade"], string> = {
  A: "Grade A: peer-reviewed work on a large sample",
  B: "Grade B: a working paper or vendor study with data and method",
  C: "Grade C: a practitioner convention, untested here",
};

function ItemLine({ item }: { item: GateItem }) {
  const mark = item.lit === true ? "●" : item.lit === false ? "○" : "–";
  return (
    <li className="flex gap-2 text-xs">
      <span className={`w-3 shrink-0 text-center ${item.lit ? "text-primary" : "text-muted"}`} aria-label={item.lit === true ? "past its line" : item.lit === false ? "not past its line" : "not read"}>
        {mark}
      </span>
      <span className="min-w-0">
        <span className="font-medium">{item.label}</span>: <span className="font-mono">{item.value}</span>{" "}
        <span className="text-muted" title={GRADE_WORDS[item.grade]}>
          [{item.grade}]
        </span>
        <span className="block text-[11px] text-muted">{item.test} {item.source}</span>
      </span>
    </li>
  );
}

function GateBlock({ gate }: { gate: Gate }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-semibold">
        {gate.title}: {gate.read ? `${gate.lit} of ${gate.read} lit` : "nothing read"}
        {gate.read < gate.items.length && gate.read > 0 ? <span className="font-normal text-muted"> ({gate.items.length - gate.read} not read)</span> : null}
      </p>
      <p className="text-[11px] text-muted">{gate.blurb}</p>
      <ul className="mt-1 space-y-1">
        {gate.items.map((i) => (
          <ItemLine key={i.key} item={i} />
        ))}
      </ul>
    </div>
  );
}

const summaryOf = (g: Gate) => (g.read ? `${g.lit}/${g.read}` : "–");

type Entry = { symbol: string; where: string; order: number };

/** The stocks to show: today's two price lists in list order, then the growth lists, then older flags still running. */
function entries(view: CheapContextView): Entry[] {
  const out = new Map<string, Entry>();
  for (const m of view.moves) {
    const e = out.get(m.symbol);
    const where = `List ${m.arm} #${m.rank}`;
    if (e) e.where += `, ${where}`;
    else out.set(m.symbol, { symbol: m.symbol, where, order: (m.arm === "A" ? 0 : 1000) + m.rank });
  }
  const running = new Set(view.running.map((r) => r.symbol));
  for (const s of Object.keys(view.rows).sort()) {
    if (out.has(s)) continue;
    out.set(s, running.has(s) ? { symbol: s, where: `Flag from ${view.running.find((r) => r.symbol === s)!.day}`, order: 3000 } : { symbol: s, where: "Growth list", order: 2000 });
  }
  return [...out.values()].sort((a, b) => a.order - b.order || a.symbol.localeCompare(b.symbol));
}

function RuleLines({ fired, setups, rules }: { fired: Record<string, string>; setups: Record<string, boolean>; rules: RuleWord[] }) {
  const firedIds = rules.filter((r) => fired[r.id]);
  const forming = rules.filter((r) => setups[r.id]);
  if (!firedIds.length && !forming.length) return <p className="text-xs text-muted">No chart rule fired in the last 5 sessions.</p>;
  return (
    <ul className="space-y-1 text-xs">
      {firedIds.map((r) => (
        <li key={r.id}>
          <span className="font-medium">{r.label}</span> <span className="font-mono text-muted">{fired[r.id] === "now" ? "" : fired[r.id]}</span>{" "}
          <span title={r.statusText}>
            <Pill tone={r.state === "pass" ? "accent" : "muted"}>{r.state === "pass" ? (r.beatAverage ? BREAKOUT_PASS : `${BREAKOUT_PASS}; did not beat the average`) : r.state === "no-edge" ? "tested: no edge" : r.state === "too-few" ? "too few to judge" : r.state === "void" ? "test void" : "untested"}</Pill>
          </span>
        </li>
      ))}
      {forming.map((r) => (
        <li key={`setup-${r.id}`} className="text-muted">
          Forming: {r.label.replace(/ breakout.*$/i, "")} (no breakout yet)
        </li>
      ))}
    </ul>
  );
}

/** The checklist section. */
export function CheapBreakoutChecklist({ view, kit, load }: { view: CheapContextView; kit: ContextKit; load: BreakoutLoad | null | undefined }) {
  const bv = load?.view ?? null;
  const today = newYorkNow(Date.now()).day; // the New York day: a UTC day turns over at 7-8 p.m. ET
  const list = useMemo(() => entries(view), [view]);
  const rules = bv?.rules ?? [];
  const rule = (id: string) => rules.find((r) => r.id === id);
  const leanTest = kit.evidence
    ? kit.evidence.callsPassed
      ? "A registered test of the call lean has passed (see the Options tab)."
      : `Not passed any test yet. ${kit.evidence.history ? kit.evidence.history.siteSentence : "The options-lean history test is written down and not yet scored."}`
    : "Being tested (options-lean history, registered 2026-12-05); not passed any test yet.";
  const tests = {
    lean: leanTest,
    rvol2: rule("rvol2") ? `${rule("rvol2")!.statusText} (the 2x relative volume rule, 2026-12-05-breakout-rules-history)` : "–",
    gapOnVolume: rule("gapOnVolume") ? `${rule("gapOnVolume")!.statusText} (tested as a 10% gap on 3x volume)` : "–",
  };
  return (
    <section className="rounded-xl border border-border bg-surface p-4" aria-label="Breakout checklist">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">Breakout checklist: fuel, spark, confirmation</h3>
        <Pill tone="muted">Display only, not a forecast</Pill>
      </div>
      <p className="mt-1 text-sm text-muted">
        For every stock on the lists above: the three gates from the owner's research ("forced buying into thin supply" needs fuel, a dated spark, then the tape to confirm), and the breakout chart rules it tripped in the last 5 sessions. Each item shows its own test status and an evidence grade (A, B, C); our own test status outranks the grade. None of this changes the lists, their rules, grades or verdicts.
      </p>
      <div className="mt-3 rounded-lg border border-down/40 bg-bg p-3">
        <p className="text-xs font-semibold text-down">Read these first</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
          {WARNINGS.map((w) => (
            <li key={w}>{w}</li>
          ))}
          {bv?.setupsLine && <li>{bv.setupsLine}</li>}
        </ul>
      </div>
      {load === undefined && <p className="mt-3 text-sm text-muted">Loading…</p>}
      {load === null && <p className="mt-3 text-sm text-muted">The checklist did not load.</p>}
      {load && !bv && <p className="mt-3 text-sm text-muted">The checklist did not load: {load.unavailable}</p>}
      {bv && !list.length && <p className="mt-3 text-sm text-muted">No stock is on the lists yet.</p>}
      {/* uiux9 item 5 (Under $10 › Price flags was 12,847 to 13,959 px on a phone): the per-stock checklist is one line a
          phone opens, under the warnings, which stay in view; a computer draws it as before. */}
      {bv && list.length > 0 && (
        <PhoneFold holds={`the checklist for ${list.length} ${list.length === 1 ? "stock" : "stocks"}`} className="mt-3">
        <PhoneList first={8} total={list.length} noun="stocks" className="divide-y divide-border rounded-lg border border-border sm:mt-0">
          {list.map((e) => {
            const ctx = view.rows[e.symbol] ?? null;
            const row = bv.rows[e.symbol] ?? null;
            const l = kit.leans?.[e.symbol] ?? null;
            const lean = l ? { day: l.day, callShare: l.callShare, word: l.word } : ctx?.lean ? { day: ctx.lean.day, callShare: ctx.lean.lean === "thin" ? null : ctx.lean.callShare, word: ctx.lean.lean } : null;
            const gates = cheapGates({ ctx, dtc: row?.dtc ?? null, short5: row?.short5 ?? null, digest: row?.digest ?? null, lean, tests, today });
            const d = row?.digest ?? null;
            const fired: Record<string, string> = { ...(d?.fired ?? {}) };
            if (d?.flags.accumulation) fired.accumulation = "now";
            const max = maxWords(d);
            return (
              <li key={e.symbol}>
                <LazyDetails className="group" summary={<>
                  <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
                    <span aria-hidden="true" className="fold-chev text-muted">›</span>
                    <span className="font-mono font-medium">{e.symbol}</span>
                    <span className="text-xs text-muted">{e.where}</span>
                    <span className="ml-auto flex flex-wrap gap-x-3 font-mono text-xs">
                      {gates.map((g) => (
                        <span key={g.id} title={`${g.title}: ${g.read ? `${g.lit} of ${g.read} read items past their lines` : "nothing read"}`}>
                          <span className="font-sans text-muted">{g.title === "Confirmation" ? "Confirm" : g.title} </span>
                          <span className={g.lit ? "text-primary" : ""}>{summaryOf(g)}</span>
                        </span>
                      ))}
                    </span>
                  </summary></>}>
                  <div className="space-y-3 border-t border-border px-3 py-3">
                    <div className="grid gap-3 md:grid-cols-3">
                      {gates.map((g) => (
                        <GateBlock key={g.id} gate={g} />
                      ))}
                    </div>
                    <div>
                      <p className="text-xs font-semibold">Chart rules, last 5 sessions{d ? ` to ${d.day}` : ""}</p>
                      {d ? (
                        <>
                          {d.stage && <p className="text-xs text-muted">{STAGE_WORDS[d.stage]}</p>}
                          <RuleLines fired={fired} setups={d.setups as Record<string, boolean>} rules={rules} />
                          {max && <p className="mt-1 text-xs text-down">{max}</p>}
                        </>
                      ) : (
                        <p className="text-xs text-muted">– (no chart read for this stock yet; the collector reads up to 24 a run)</p>
                      )}
                    </div>
                  </div>
                </LazyDetails>
              </li>
            );
          })}
        </PhoneList>
        </PhoneFold>
      )}
      {bv && (
        <Fold summary="How the checklist is read" hint="sources, lines and what is not built" className="mt-3" inset lazy>
          <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
            <li>
              Fuel: days to cover from FINRA's twice-monthly short-interest report{bv.siDate ? ` (newest read: settled ${bv.siDate})` : " (none read yet)"}, used only from the day this site first read it, so no figure is shown before it was public; short-sale share over the last {SHORT_DAYS} FINRA daily files ({bv.finraDays.filter((f) => f.read).length} of {SHORT_DAYS} stored{bv.finraDays.length ? `: ${bv.finraDays.map((f) => (f.read ? f.day : `${f.day} none`)).join(", ")}` : ""}; one file a run, read once each); calls against puts on the newest stored OCC day; market value from shares on file. Float (shares free to trade) is not read: market value stands in for it.
            </li>
            <li>Spark: the newest 8-K, offering paper and listing notice on the company's SEC filing list, counted when filed in the last {GATE.catalystDays} days. No earnings calendar or index-change list is read here.</li>
            <li>Confirmation: the newest daily bar's volume against its 50-session average, and its open against the close before (Yahoo's daily chart). The first-five-minute version in the owner's doc needs minute bars, which are not stored: that version is forward-only and not built.</li>
            <li>Chart rules: the same functions the breakout history test ran (2026-12-05-breakout-rules-history), on the stock's two-year daily chart. The trend template and the breakout watchlist need the day's whole list to rank and are not read here (see the Breakout tab); the episodic pivot needs an earnings calendar and is not read.</li>
            <li>Lines: days to cover {GATE.dtc}+, short-sale share {Math.round(GATE.shortShare * 100)}%+, calls {Math.round(GATE.callShare * 100)}%+, market value under $300M, a filing in {GATE.catalystDays} days, volume {GATE.rvol}x, a {Math.round(GATE.gap * 100)}% gap. They were set for display on 2026-12-05 and are not tested thresholds. "–" means not read.</li>
          </ul>
        </Fold>
      )}
    </section>
  );
}
