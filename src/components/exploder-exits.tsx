import type { ReactNode } from "react";
import { exploderExitsResults, type ExitArm, type ExitHalf, type ExitSplitHalf, type ExploderExitsResults } from "@/lib/exploder-exits-results";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { againLine } from "@/lib/sig25/said";
import { EXITS_TRADED } from "@/lib/tests3/round3e";
import { fmtPct } from "@/components/ui/format";

// A section for the sharp-rise study page: register entry 2026-12-02-exploder-exit-rules. Every figure is
// read from src/lib/exploder-exits-results.ts (written by scripts/backtest-exploder-exits.mjs); none is typed
// in. No arm here is a way to trade, and nothing here is advice.

const x: ExploderExitsResults = exploderExitsResults;
const ARMS: ExitArm[] = ["HOLD", "TRAIL", "STOP", "TARGET", "HALF"];
const TESTED = ["TRAIL", "STOP", "TARGET", "HALF"] as const;
const NAME: Record<ExitArm, string> = { HOLD: "Hold 60 sessions", TRAIL: "Trailing 20%", STOP: "Stop 15% under entry", TARGET: "+50% or -20%", HALF: "Half at +30%, rest trailing" };

const pc = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "n/a" : `${(v * 100).toFixed(1)}%`);
const signed = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "n/a" : fmtPct(v, 1));
const one = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "n/a" : v.toFixed(1));
const count = (v: number) => v.toLocaleString("en-US");

const Th = ({ children, right = false }: { children: ReactNode; right?: boolean }) => <th className={`py-1 pr-3 font-medium ${right ? "text-right" : ""}`}>{children}</th>;
const Td = ({ children, right = false, mono = false, muted = false }: { children: ReactNode; right?: boolean; mono?: boolean; muted?: boolean }) => (
  <td className={`py-1.5 pr-3 align-top ${right ? "text-right" : ""} ${mono ? "font-mono" : ""} ${muted ? "text-muted" : ""}`}>{children}</td>
);

function HalfTable({ h }: { h: ExitHalf }) {
  return (
    <div>
      <p className="font-medium">
        {h.label}: {h.from} to {h.to}, {count(h.picks)} picks
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[46rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-muted">
              <Th>Exit</Th>
              <Th right>Average</Th>
              <Th right>Middle</Th>
              <Th right>Ended 30%+ down</Th>
              <Th right>Ended 50%+ up</Th>
              <Th right>Sessions held</Th>
              <Th right>Against holding</Th>
              <Th right>Random timing beaten</Th>
              <Th right>All stocks, same exit</Th>
            </tr>
          </thead>
          <tbody>
            {ARMS.map((a) => {
              const s = h.arms[a];
              const b = h.base[a];
              const t = a === "HOLD" ? null : h.tests[a];
              return (
                <tr key={a} className="border-t border-border">
                  <Td>
                    {NAME[a]}
                    <div className="text-xs text-muted">{x.rules[a]}</div>
                  </Td>
                  <Td right mono>{signed(s.mean)}</Td>
                  <Td right mono>{signed(s.median)}</Td>
                  <Td right mono>{pc(s.down30)}</Td>
                  <Td right mono>{pc(s.up50)}</Td>
                  <Td right mono>{one(s.held)}</Td>
                  <Td right mono>
                    {t ? (
                      <>
                        {signed(t.diff)} <span className="text-xs text-muted">{t.z == null ? "no SE" : `${one(t.z)} SE`}</span>
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </Td>
                  <Td right mono>{t ? pc(t.placeboShare) : <span className="text-muted">—</span>}</Td>
                  <Td right mono muted>
                    {signed(b.mean)} <span className="text-xs">mid {signed(b.median)}</span>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        Net of a 0.5% round-trip cost. "Against holding" is the average difference per pick and how many standard errors it is (whole months resampled). "Random timing beaten" is the share of 200 draws, each selling every pick at a random session from the same exit's own spread of sessions, that the exit's average beat (95% needed). All stocks: the same exit on every one of the half's {count(h.baseN)} stock-days.
      </p>
    </div>
  );
}

function SplitTable({ name, s }: { name: string; s: ExitSplitHalf }) {
  return (
    <div>
      <p className="font-medium">
        {name}: {count(s.picks)} picks kept, {count(s.leftOut)} left out for a later split{s.unknown ? `, ${count(s.unknown)} left out because the split history could not be read` : ""}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-muted">
              <Th>Exit</Th>
              <Th right>Average</Th>
              <Th right>Middle</Th>
              <Th right>Ended 30%+ down</Th>
              <Th right>Ended 50%+ up</Th>
              <Th right>Sessions held</Th>
              <Th right>Against holding</Th>
            </tr>
          </thead>
          <tbody>
            {ARMS.map((a) => {
              const st = s.arms[a];
              const d = a === "HOLD" ? null : s.diffs[a];
              return (
                <tr key={a} className="border-t border-border">
                  <Td>{NAME[a]}</Td>
                  <Td right mono>{signed(st.mean)}</Td>
                  <Td right mono>{signed(st.median)}</Td>
                  <Td right mono>{pc(st.down30)}</Td>
                  <Td right mono>{pc(st.up50)}</Td>
                  <Td right mono>{one(st.held)}</Td>
                  <Td right mono>{d ? `${signed(d.diff)} (${d.z == null ? "no SE" : `${one(d.z)} SE`})` : "—"}</Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The exit-rule test, for the sharp-rise study page. */
export function ExploderExits() {
  const passed = TESTED.filter((a) => x.verdicts[a] === "PASSES");
  const sp = x.splits;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">Would a rule for selling have kept the rises and cut the collapses?</h3>
        <Pill tone={passed.length ? "accent" : "muted"} dot>
          {passed.length ? `${passed.length} of ${TESTED.length} passed` : "No better than holding"}
        </Pill>
      </div>
      <div className="mt-2 space-y-3 text-sm">
        <p>{x.findings[0]}</p>
        <p className="text-muted">{x.findings[1]}</p>
        <p>{EXITS_TRADED}</p>
        <p>{againLine("STOP")}</p>
        <p>
          Four selling rules, fixed before any was computed, were run on the score's picks and compared with simply holding each for 60 sessions. A rule passed only if, in both halves, it beat holding by at least 2.5 standard errors, its middle result was no worse, its average beat all stocks held, and its timing beat random timing.
        </p>
        <HalfTable h={x.halves.check} />
        <HalfTable h={x.halves.search} />
        <div className="flex flex-wrap gap-2">
          {TESTED.map((a) => (
            <Pill key={a} tone={x.verdicts[a] === "PASSES" ? "accent" : "muted"} dot>
              {`${NAME[a]}: ${x.verdicts[a].toLowerCase()}`}
            </Pill>
          ))}
        </div>
        <Fold summary="What each rule did, in words" hint={`${TESTED.length} rules`} inset>
          <ul className="list-disc space-y-1 pl-5">
            {x.findings.slice(2).map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </Fold>
        <Fold summary="The same, leaving out picks whose stock later split" hint={sp.available ? `${count(sp.withLaterSplit)} stocks` : "not available"} inset>
          {sp.available && sp.search && sp.check && sp.lift ? (
            <div className="space-y-3">
              <p>
                Prices here are adjusted for splits made later. A correct adjustment leaves each pick's percentage path unchanged, but it can change which stocks counted as eligible (a stock that later did a reverse split, often one whose price had collapsed, can look as if it traded above the $1 floor when it did not), and a wrongly adjusted split would show as a false jump or fall. Split histories were read for {count(sp.read)} of {count(sp.stocks)} picked stocks.
              </p>
              <SplitTable name="Later half" s={sp.check} />
              <SplitTable name="Earlier half (flattered)" s={sp.search} />
              <p>
                The score itself on the later half: with every pick, {pc(sp.lift.all.explodeRate)} had a close 50% higher within 60 sessions ({one(sp.lift.all.explodeLift)}x all stocks' {pc(sp.lift.all.baseExplodeRate)}) and {pc(sp.lift.all.collapseRate)} had a close 40% lower ({one(sp.lift.all.collapseLift)}x all stocks' {pc(sp.lift.all.baseCollapseRate)}). With later-split picks left out: {pc(sp.lift.leftOut.explodeRate)} ({one(sp.lift.leftOut.explodeLift)}x) and {pc(sp.lift.leftOut.collapseRate)} ({one(sp.lift.leftOut.collapseLift)}x). All stocks are not filtered here.
              </p>
            </div>
          ) : (
            <p className="text-muted">Not available: {sp.reason ?? "the split histories were not read"}. Everything else above stands.</p>
          )}
        </Fold>
        <Fold summary="Caveats" hint={`${x.flaws.length}`} inset>
          <ul className="list-disc space-y-1 pl-5">
            {x.flaws.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </Fold>
        <div className="flex flex-wrap gap-2">
          <Pill tone="muted" dot>
            History only
          </Pill>
          <Pill tone="muted" dot>
            Not a way to trade
          </Pill>
        </div>
        <p className="text-xs text-muted">
          Test registered {x.registerId.slice(0, 10)} before any exit was computed. {x.cost} {x.source} Run {x.generatedAt.slice(0, 10)}. This section gives no advice and places no trades.
        </p>
      </div>
    </section>
  );
}
