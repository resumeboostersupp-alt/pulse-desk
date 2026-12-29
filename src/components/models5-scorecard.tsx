// models5 stage A on "How our calls are doing": coverage of every recorded range (said 80, held x of N, history and
// live kept apart) and reliability of every chance read through its registered history table. Every figure is read
// from the kept records (range-record.server.ts, chance-record.server.ts) or the generated results files; nothing is
// scored here. New copy is in the says / means / trust shape.
import type { Models5Card } from "@/lib/call-scorecard.server";
import { CHAMPION_DECISIONS, CHAMPION_RULE, skillText, type Board } from "@/lib/leaderboard";
import { exchangeWords, type ChanceRead } from "@/lib/chance-record";
import type { TableRow } from "@/lib/chance-table";
import { tableMap } from "@/lib/chance-table";
import { TestLink } from "@/components/ui/site-link";
import { WideTable } from "@/components/ui/wide-table";
import { Fold } from "@/components/ui/fold";
import { PhoneList, usePhoneRows } from "@/components/ui/phone-list";
import { RECORD_RULE } from "@/lib/range-record";

const in100 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(0)}`);
const int = (n: number) => n.toLocaleString("en-US");

/** The three-part line: what it says, what that means, how far to trust it. */
export function SaysMeansTrust({ says, means, trust, className = "" }: { says: string; means: string; trust: string; className?: string }) {
  return (
    <dl className={`grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm ${className}`} data-three-part>
      <dt className="text-muted">Says</dt>
      <dd>{says}</dd>
      <dt className="text-muted">Means</dt>
      <dd>{means}</dd>
      <dt className="text-muted">Trust</dt>
      <dd className="text-muted">{trust}</dd>
    </dl>
  );
}

/** A said-versus-happened chart as bars: one row per band, the said mark and the happened bar on a 0 to 100 scale. */
export function Reliability({ rows, label }: { rows: ReadonlyArray<{ said: number | null; happened: number | null; n: number }>; label: string }) {
  const shown = rows.filter((r) => r.said != null && r.happened != null && r.n > 0);
  if (!shown.length) return null;
  return (
    <figure className="mt-2" aria-label={label}>
      <ul className="space-y-0.5 text-xs">
        {shown.map((r, i) => (
          <li key={i} className="grid grid-cols-[5.5rem_1fr_5rem] items-center gap-2">
            <span className="font-mono text-muted">said {in100(r.said)}</span>
            <span className="relative h-3 rounded bg-border/40">
              <span className="absolute inset-y-0 left-0 rounded bg-info/60" style={{ width: `${Math.min(100, Math.max(0, (r.happened as number) * 100))}%` }} />
              <span className="absolute inset-y-[-2px] w-0.5 bg-fg" style={{ left: `${Math.min(100, Math.max(0, (r.said as number) * 100))}%` }} />
            </span>
            <span className="font-mono">saw {in100(r.happened)} <span className="text-muted">({int(r.n)})</span></span>
          </li>
        ))}
      </ul>
      <figcaption className="mt-1 text-xs text-muted">The bar is how often it happened; the line is what was said. On a well-set chance the bar ends at the line.</figcaption>
    </figure>
  );
}

function chanceLine(c: ChanceRead): { says: string; means: string; trust: string } {
  const map = tableMap(c.table as TableRow[]);
  const f = c.forward;
  return {
    says: c.flat
      ? `On history every group it formed saw between ${in100(map?.low)} and ${in100(map?.high)} in 100: no tested direction reading. The group's rate is ${in100(c.groupRate)} in 100.`
      : `On history, what it said and what happened by tenth are in the chart below (${int(map?.n ?? 0)} cases).`,
    means: c.flat ? "The number as issued carries no information beyond the group's rate, so Simple view shows the group's rate; the issued number stays in Detailed view with this record." : "Read through this table, the chance is corrected for the way it was off on history. Whether that reads better live is the forward test.",
    trust: `Live: ${f.line}`,
  };
}

/**
 * charts-b, "forward record against its bar": each range's live held share as a dot on a 50-100 scale, with the
 * registered holding band (RECORD_RULE.holding) shaded and the said 80 marked. A range still short of its read count is
 * drawn as a count only, never as a reading (the record's own rule).
 */
export function RangeRecordBars({ models }: { models: ReadonlyArray<{ id: string; name: string; graded: number; held: number | null; state: string }> }) {
  const shown = models.filter((r) => r.graded > 0);
  if (!shown.length) return null;
  const lo = 0.5;
  const at = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / (1 - lo)) * 100))}%`;
  const [bandLo, bandHi] = RECORD_RULE.holding;
  const readable = (r: (typeof shown)[number]) => r.state !== "too few to read" && r.held != null;
  return (
    <figure className="px-4 pt-2" aria-label="Ranges: live held share against the holding band">
      <ul className="space-y-1.5 text-xs">
        {shown.map((r) => (
          <li key={r.id} className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(10rem,16rem)_1fr_7rem] sm:items-center sm:gap-3">
            <span className="truncate" title={r.name}>{r.name}</span>
            <span className="relative h-4 rounded bg-surface-2" aria-hidden="true">
              <span className="absolute inset-y-0 rounded bg-up/15" style={{ left: at(bandLo), width: `calc(${at(bandHi)} - ${at(bandLo)})` }} />
              <span className="absolute inset-y-[-2px] w-px bg-fg/60" style={{ left: at(0.8) }} />
              {readable(r) && <span className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${r.state === "holding" ? "bg-up" : r.state === "not holding" ? "bg-down" : "bg-info"}`} style={{ left: at(r.held as number) }} />}
            </span>
            <span className="font-mono">{readable(r) ? `held ${in100(r.held)} in 100` : `${int(r.graded)} graded: too few`}</span>
          </li>
        ))}
      </ul>
      <figcaption className="mt-1 text-xs text-muted">
        Scale 50 to 100 in 100. Shaded: the holding band of the registered record ({in100(bandLo)} to {in100(bandHi)}); the thin line: the 80 each range says. A dot appears only once a range has its registered count; before that the row is a count.
      </figcaption>
    </figure>
  );
}

export function Models5Scorecard({ m }: { m: Models5Card }) {
  const models = m.ranges?.models ?? [];
  return (
    <div className="border-t border-border" data-models5-scorecard>
      <p className="px-4 pt-3 text-sm font-medium">Ranges: said 80 in 100, held how often?</p>
      <p className="px-4 text-xs text-muted">History and live are kept apart. A live figure is read only once its registered count is reached; before that it is a count.</p>
      <RangeRecordBars models={models} />
      <WideTable className="mt-2 overflow-x-auto px-4" ariaLabel="Ranges: said versus held">
        <table className="w-full text-left text-xs">
          <thead className="uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Range</th>
              <th className="py-1 pr-3 font-medium">On history</th>
              <th className="py-1 pr-3 text-right font-medium">Live: held</th>
              <th className="py-1 pr-3 text-right font-medium">Below / above</th>
              <th className="py-1 font-medium">Live state</th>
            </tr>
          </thead>
          <tbody>
            {models.length ? (
              models.map((r) => (
                <tr key={r.id} className="border-t border-border align-top" data-range-model={r.id}>
                  <td className="py-1.5 pr-3">{r.name} <span className="text-muted">· <TestLink id={r.registerId}>test</TestLink></span></td>
                  <td className="py-1.5 pr-3 text-muted">{r.history}</td>
                  <td className="py-1.5 pr-3 text-right font-mono">{r.graded ? `${int(Math.round((r.held ?? 0) * r.graded))} of ${int(r.graded)}` : `${int(r.written)} written`}</td>
                  <td className="py-1.5 pr-3 text-right font-mono">{r.graded ? `${in100(r.below)} / ${in100(r.above)}` : <span className="font-sans text-muted">none graded yet</span>}</td>
                  <td className="py-1.5">{r.line}</td>
                </tr>
              ))
            ) : (
              <tr className="border-t border-border"><td colSpan={5} className="py-1.5 text-muted">The range record has not run yet: no range has been written down.</td></tr>
            )}
          </tbody>
        </table>
      </WideTable>
      {m.ranges?.challenger && <p className="px-4 pt-1 text-xs text-muted">{m.ranges.challenger.line} The drawer's interval stays on screen: replacing it is the owner's decision.</p>}

      <PhoneList first={1} total={m.history.length} noun="range tests" className="mt-2">
        {m.history.map((h) => (
          <li key={h.id} className="border-t border-border px-4 py-3" data-models5-history={h.id}>
            <p className="text-sm font-medium">{h.name} <span className="font-normal text-muted">· <TestLink id={h.registerId}>its test</TestLink></span></p>
            <SaysMeansTrust className="mt-1" says={h.says} means={h.means} trust={h.trust} />
            <Fold summary="Every group it was cut into">
              <WideTable className="mt-1 overflow-x-auto" ariaLabel={`${h.name}: held by group`}>
                <table className="w-full text-left text-xs">
                  <thead className="uppercase tracking-wider text-muted">
                    <tr><th className="py-1 pr-3 font-medium">Ahead</th><th className="py-1 pr-3 font-medium">Group</th><th className="py-1 pr-3 text-right font-medium">Cases</th><th className="py-1 pr-3 text-right font-medium">Held</th><th className="py-1 text-right font-medium">Older table</th></tr>
                  </thead>
                  <tbody className="font-mono">
                    {h.horizons.flatMap((z) => z.cells.map((c) => (
                      <tr key={`${z.h}${c.label}`} className="border-t border-border">
                        <td className="py-1 pr-3">{z.h}</td><td className="py-1 pr-3 font-sans">{c.label}</td><td className="py-1 pr-3 text-right">{int(c.n)}</td><td className="py-1 pr-3 text-right">{in100(c.held)}</td><td className="py-1 text-right">{in100(c.older)}</td>
                      </tr>
                    )))}
                  </tbody>
                </table>
              </WideTable>
            </Fold>
          </li>
        ))}
      </PhoneList>
      {m.stageB && m.stageB.history.length > 0 && (
        <div data-models5-stage-b>
          <p className="border-t border-border px-4 pt-3 text-sm font-medium">Where prices are heading: what was tried (stage B)</p>
          <PhoneList first={1} total={m.stageB.history.length} noun="tries" className="mt-1">
            {m.stageB.history.map((h) => (
              <li key={h.id} className="border-t border-border px-4 py-3" data-models5-stage-b-item={h.id}>
                <p className="text-sm font-medium">{h.name} <span className="font-normal text-muted">· {h.verdict} · <TestLink id={h.registerId}>its test</TestLink></span></p>
                <SaysMeansTrust className="mt-1" says={h.says} means={h.means} trust={h.trust} />
              </li>
            ))}
          </PhoneList>
          {m.stageB.record && (
            <p className="px-4 pb-3 text-xs text-muted">Live: {[...m.stageB.record.vol.map((v) => v.line), m.stageB.record.regime.line].join(" ")}</p>
          )}
        </div>
      )}

      <p className="border-t border-border px-4 pt-3 text-sm font-medium">Chances read through their own record</p>
      <p className="px-4 text-xs text-muted">"When it said 70 in 100, it happened x in 100 of N": each chance's registered history table, and the live test of reading the chance through it.</p>
      <PhoneList first={2} total={(m.chances?.chances.length ?? 1) + (m.chances?.notRunnable.length ?? 0)} noun="chances" className="mt-1">
        {(m.chances?.chances ?? []).map((c) => {
          const l = chanceLine(c);
          return (
            <li key={c.id} className="border-t border-border px-4 py-3" data-models5-chance={c.id}>
              <p className="text-sm font-medium">{c.name} <span className="font-normal text-muted">· <TestLink id={c.history}>history</TestLink> · <TestLink id={c.registerId}>live test</TestLink></span></p>
              <SaysMeansTrust className="mt-1" says={l.says} means={l.means} trust={l.trust} />
              <Reliability label={`${c.name}: said versus happened on history`} rows={c.table.map((r) => ({ said: r.said, happened: r.happened, n: r.n }))} />
            </li>
          );
        })}
        {!m.chances && <li className="border-t border-border px-4 py-3 text-xs text-muted">The chance record has not run yet.</li>}
        {(m.chances?.notRunnable ?? []).map((x) => <li key={x.part} className="border-t border-border px-4 py-2 text-xs text-muted">Not run as written: <TestLink id={x.registerId}>{x.registerId}</TestLink>, part {x.part}. {x.why}</li>)}
      </PhoneList>

      {m.chances && (
        <div className="border-t border-border px-4 py-3" data-models5-btc>
          <p className="text-sm font-medium">Bitcoin 15-minute chance <span className="font-normal text-muted">· <TestLink id="2026-12-12-m5-btc15-forward">test</TestLink> · <TestLink id={exchangeWords(m.chances).registerId}>against the exchange</TestLink></span></p>
          <SaysMeansTrust
            className="mt-1"
            says={m.chances.btc.line}
            means="The estimate is written during the window, when the price so far already decides most windows; the fair comparison is with the side the price is on, not with the overall rate."
            trust={`${exchangeWords(m.chances).line}${m.chances.btc.inRange.n ? ` Its 80-in-100 range held ${in100(m.chances.btc.inRange.held / m.chances.btc.inRange.n)} in 100 of ${int(m.chances.btc.inRange.n)} live.` : ""}`}
          />
          <Reliability label="Bitcoin 15-minute: said versus happened, live" rows={m.chances.btc.bands} />
        </div>
      )}

      {m.weather && (
        <div className="border-t border-border px-4 py-3" data-models5-weather>
          <p className="text-sm font-medium">Weather chance with a calibration layer <span className="font-normal text-muted">· <TestLink id={m.weather.registerId}>its test</TestLink></span></p>
          <SaysMeansTrust className="mt-1" says={m.weather.says} means={m.weather.means} trust={m.weather.trust} />
          <Reliability label="Weather chance as issued: said versus happened" rows={m.weather.deciles} />
        </div>
      )}
    </div>
  );
}

/** Stage C: the model leaderboard, the champion / challenger rule and every decision so far. */
export function ModelLeaderboard({ rows }: { rows: Board[] }) {
  const { rowClass, more } = usePhoneRows(5, rows.length, "models");
  const below = rows.filter((r) => r.status === "below its baseline");
  return (
    <section id="leaderboard" className="border-t border-border" data-model-leaderboard>
      <p className="px-4 pt-3 text-sm font-medium">Model leaderboard</p>
      <p className="px-4 text-xs text-muted">Every forecasting model, its version, what it is measured against, its history verdict and its live record. A live skill figure appears only once the record reaches its registered read.{below.length ? ` ${below.length} below its baseline live.` : " None is below its baseline live."}</p>
      <WideTable className="mt-2 overflow-x-auto px-4" ariaLabel="Model leaderboard">
        <table className="w-full text-left text-xs">
          <thead className="uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Model</th>
              <th className="py-1 pr-3 font-medium">Version</th>
              <th className="py-1 pr-3 font-medium">On screen</th>
              <th className="py-1 pr-3 font-medium">Baseline</th>
              <th className="py-1 pr-3 font-medium">History</th>
              <th className="py-1 pr-3 text-right font-medium">Live N</th>
              <th className="py-1 pr-3 font-medium">Live skill</th>
              <th className="py-1 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className={`border-t border-border align-top ${rowClass(i)}`} data-leader={r.id} data-status={r.status}>
                <td className="py-1.5 pr-3">{r.name}<span className="block text-muted">{r.where}</span></td>
                <td className="py-1.5 pr-3 text-muted">{r.version}</td>
                <td className="py-1.5 pr-3">{r.role}</td>
                <td className="py-1.5 pr-3 text-muted">{r.baseline}{r.historyBaseline ? <span className="block">Past test: {r.historyBaseline}</span> : null}</td>
                <td className="py-1.5 pr-3">{r.history ? <TestLink id={r.history}>{r.historyVerdict}</TestLink> : r.historyVerdict}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{r.forward && !r.judged ? int(r.forwardN) : "–"}</td>
                <td className={`py-1.5 pr-3 ${r.skill ? "" : "text-muted"}`}>{skillText(r)}</td>
                <td className={`py-1.5 ${r.status === "below its baseline" ? "text-warn" : ""}`}>{r.status}{r.demotion && <span className="block text-muted">{r.demotion}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </WideTable>
      {more && <div className="px-4">{more}</div>}
      <Fold summary="The champion and challenger rule, and every decision so far" className="px-4 pb-3">
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
          {CHAMPION_RULE.map((line) => <li key={line}>{line}</li>)}
        </ol>
        <ul className="mt-2 space-y-2 text-sm">
          {CHAMPION_DECISIONS.map((d) => (
            <li key={`${d.date}${d.model}`} data-decision={d.model}>
              <span className="font-mono text-xs text-muted">{d.date}</span> <span className="font-medium">{d.champion}</span>{d.challenger ? <span className="text-muted"> against {d.challenger}</span> : null}: {d.decided} <span className="text-muted">({d.by === "owner" ? "owner's decision" : "by the rule"}; {d.note})</span>
            </li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}
